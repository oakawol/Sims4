import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { Simulation } from '../shared/sim';
import * as delivery from '../shared/delivery-status';
import { getActiveOrderTracking } from '../shared/restaurant';
import type { FoodOrder, WorldSnapshot, WorldState } from '../shared/types';
import { canSendSnapshot, createSnapshot, sendSnapshot } from './snapshot';
import { furniturePropDelta } from '../shared/furniture-delta';

const ai: WorldSnapshot['ai'] = { enabled: true, queued: 1, models: ['gemini-3.1-flash-lite'], status: 'connected' };

function fixture() {
  const sim = new Simulation();
  for (let i = 1; i <= 4; i++) sim.addPlayer(`p${i}`, `Player ${i}`, i % 2 ? 'male' : 'female');
  const state = sim.state;
  state.roomId = 'SNAP22'; state.minutes = 2240;
  const resident = Object.values(state.npcs)[0];
  resident.relationships.p1 = { trust: 55, affection: 10, attraction: 5, status: 'friend', memories: ['A memory shared with player one.'] };
  resident.relationships.p2 = { trust: 70, affection: 20, attraction: 5, status: 'friend', memories: ['A private memory for player two.'] };
  state.players.p1.relationships[resident.id] = structuredClone(resident.relationships.p1);
  state.players.p2.relationships[resident.id] = structuredClone(resident.relationships.p2);
  state.messages = Array.from({ length: 210 }, (_, i) => ({ id: `public-${i}`, from: resident.id, to: '*', text: `Town message ${i}`, at: i, channel: 'system' }));
  state.messages.push(
    { id: 'mine-out', from: 'p1', to: resident.id, text: 'My greeting', at: 2220, channel: 'nearby', requestId: 'chat-1' },
    { id: 'mine-in', from: resident.id, to: 'p1', text: 'My reply', at: 2221, channel: 'nearby', source: 'ai', requestId: 'chat-1' },
    { id: 'private-chat', from: resident.id, to: 'p2', text: 'Private conversation', at: 2222, channel: 'phone' },
  );
  state.workEmails = ['p1', 'p2'].map(playerId => ({ id: `mail-${playerId}`, playerId, subject: 'Your shift', body: 'Private manager email', at: 2200, kind: 'assignment', source: 'authored' }));
  const order = (id: string, customerId: string, status: FoodOrder['status']): FoodOrder => ({
    id, customerId, playerId: customerId, item: 'poha', quantity: 1, total: 35, status, createdAt: 2100, updatedAt: 2200,
    expiresAt: 2500, destination: { x: 15, y: 20 }, destinationZone: 'playerhome',
  });
  state.foodOrders = [order('mine', 'p1', 'preparing'), order('private-order', 'p2', 'delivered'), order('npc-order', resident.id, 'delivering')];
  state.incidents = [
    { id: 'unknown-suspect', kind: 'crime', x: 2, y: 3, zone: 'town', status: 'investigating', suspectId: 'p2', identified: false, progress: 0, at: 2100 },
    { id: 'known-suspect', kind: 'crime', x: 4, y: 5, zone: 'town', status: 'pursuit', suspectId: 'p3', identified: true, progress: 1, at: 2101 },
  ];
  Object.assign(state, { interiorLayoutVersion: 9, legacyExtension: { retained: true } });
  // Private per-player data that must never reach another player's client.
  Object.assign(state.players.p1, { gangApp: { installed: [], unlocked: [], codes: { malwa: 'OWN-CODE' } }, contactSources: { [resident.id]: 'DilSe' } });
  resident.contactSources = { p2: 'DilSe' };
  Object.assign(state.players.p2, {
    loan: { balance: 7777, emi: 111, paidCount: 1, missedCount: 0 }, creditScore: 512, electricityDue: 9999,
    underworldAccess: true, discoveredGangs: ['malwa'],
    gangApp: { installed: ['malwa_app'], unlocked: ['malwa'], codes: { malwa: 'SECRET-CODE' } }, contactSources: { [resident.id]: 'DilSe' },
  });
  return { state, resident };
}

/** Preserve the wire format with the intended private case-history redaction. */
function previousSnapshot(source: WorldState, playerId: string) {
  const state = JSON.parse(JSON.stringify(source)) as WorldState;
  state.furniture = furniturePropDelta(source.furniture);
  state.invitations=state.invitations?.filter(v=>v.fromId===playerId||v.toId===playerId);
  state.dates=state.dates?.filter(v=>v.participantIds.includes(playerId));
  state.households=Object.fromEntries(Object.entries(state.households||{}).filter(([,v])=>v.memberIds.includes(playerId)));
  state.jointAccounts=Object.fromEntries(Object.entries(state.jointAccounts||{}).filter(([,v])=>v.memberIds.includes(playerId)));
  state.socialCommandReceipts=state.socialCommandReceipts?.filter(v=>v.actorId===playerId);
  state.appointments=state.appointments.filter(v=>v.playerId===playerId);
  state.ledger=state.ledger.filter(v=>v.actor===playerId);
  for(const npc of Object.values(state.npcs))if(npc.npcCareer)npc.careerSummary={title:npc.npcCareer.title,dailyRate:npc.npcCareer.dailyRate,recentPay:npc.npcCareer.recentPay};
  for(const player of Object.values(state.players))if(player.id!==playerId)delete player.careerSummary;
  for(const actor of [...Object.values(state.npcs),...Object.values(state.players).filter(v=>v.id!==playerId)]) {
    for(const key of ['crimeMemory','approachNights','leaveBalance','jointAccountId','householdId','rental','rentDue','ownedHomes','bills','employment','previousEmployment','careerProgress','npcCareer','workplaceMessages','loan','creditScore','electricityDue','workplaceFinesAccounted','underworldAccess','gangRecruitment','discoveredGangs','gangQuota','gangMission','gangFleeUntil','dui','remoteWork','workLeave','emergencyCooldowns','lastSupportDay','npcFoodBudget','freelance','gangApp','lastHeistDay','lastHeistInviteDay','lastPrayerAt','lastCrime','parkedVehicle','rainExposure','childrenIds','parentIds','parents','familySurname','rechargeUntilDay','npcRosterVersion','contactSources','hasUmbrella','spriteVersion','lastPaidDay','hasFever','earnedIncome']) delete (actor as unknown as Record<string,unknown>)[key];
    Object.assign(actor,{cash:0,bank:0,debt:0,contacts:[],inventory:{},x:Math.round(actor.x*100)/100,y:Math.round(actor.y*100)/100,needs:Object.fromEntries(Object.entries(actor.needs).map(([k,v])=>[k,Math.round((v as number)*10)/10]))});
  }
  // Gang finances/stock and shop cash are robbery intel, not public state.
  if(state.gangs) state.gangs={factions:Object.fromEntries(Object.entries(state.gangs.factions??{}).map(([id,f]:[string,any])=>[id,{heat:f.heat??0}])),clashes:state.gangs.clashes??[]} as typeof state.gangs;
  if(state.stock) { const keep=new Set([source.players[playerId]?.zone,'cafe','dominos','wendys','restaurant']);
    state.stock=Object.fromEntries(Object.entries(state.stock).filter(([k])=>keep.has(k)).map(([k,st])=>{const c={...st};delete c.cash;return [k,c];})); }
  state.vehicles=state.vehicles.map(v=>({...v,x:Math.round(v.x*100)/100,y:Math.round(v.y*100)/100,fuel:Math.round(v.fuel*10)/10,health:Math.round(v.health*10)/10,...(v.parking?{parking:{...v.parking,x:Math.round(v.parking.x*100)/100,y:Math.round(v.parking.y*100)/100,road:v.parking.road?{x:Math.round(v.parking.road.x*100)/100,y:Math.round(v.parking.road.y*100)/100}:v.parking.road}}:{})}));
  delete state.businessRevenue;
  // IndoreGram: newest posts only, expired stories never leave the server.
  if (state.indoreGram) state.indoreGram = { ...state.indoreGram, posts: state.indoreGram.posts.slice(0, 30), stories: state.indoreGram.stories.filter(story => state.minutes < story.expiresAt).slice(0, 15),
    profiles: Object.fromEntries(Object.entries(state.indoreGram.profiles || {}).map(([id, profile]) => [id, {
      actorId: profile.actorId, handle: profile.handle, bio: '', verified: profile.verified,
      followers: (profile.followers || []).includes(playerId) ? [playerId] : [],
      following: id === playerId ? (profile.following || []).slice(0, 80) : (profile.following || []).includes(playerId) ? [playerId] : [],
      followerCount: (profile.followers || []).length, followingCount: (profile.following || []).length,
    }])),
    dms: (state.indoreGram.dms || []).filter(m => m.fromId === playerId || m.toId === playerId),
    activityLog: (state.indoreGram.activityLog || []).filter(e => e.targetId === playerId).slice(-20) };
  // DilSe: deterministic NPC profiles are regenerated by the client, so
  // only relevant/opted-in/AI-refreshed profiles are sent, with other
  // players' blocks, reports and counters redacted; swipes/matches are
  // the viewer's own, and pending AI match text is held back.
  if (state.dating) {
    const relevant = new Set<string>([playerId]);
    for (const match of state.dating.matches) if (match.participantIds.includes(playerId)) match.participantIds.forEach(id => relevant.add(id));
    for (const swipe of state.dating.swipes) if (swipe.fromId === playerId || swipe.toId === playerId) { relevant.add(swipe.fromId); relevant.add(swipe.toId); }
    state.dating = {
      ...state.dating,
      profiles: Object.fromEntries(Object.entries(state.dating.profiles)
        .filter(([id, profile]) => relevant.has(id) || (profile.isPlayer && profile.optIn) || profile.updatedAt > 0)
        .map(([id, profile]) => [id, id === playerId ? profile
          : { ...profile, blockedIds: [], reportedIds: [], accountWarnings: undefined, lastPassId: undefined, superLikesUsed: 0, rewindsUsed: 0 }])),
      swipes: state.dating.swipes.filter(swipe => swipe.fromId === playerId || swipe.toId === playerId).slice(-60),
      matches: state.dating.matches
        .filter(match => match.participantIds.includes(playerId))
        .map(match => ({ ...match, messages: match.messages.slice(-30).map(m => m.aiPending ? { ...m, text: '', kind: undefined, photo: undefined, instaHandle: undefined, phoneNumber: undefined } : m) })),
    };
  }
  state.messages = state.messages.filter(message => message.from === playerId || message.to === playerId || message.to === '*').slice(-60);
  state.workEmails = state.workEmails?.filter(email => email.playerId === playerId);
  state.restaurantDeliverySummary = delivery.npcDeliverySummary(state);
  state.foodOrderTracking = state.players[playerId] ? getActiveOrderTracking(state, state.players[playerId]) : undefined;
  state.foodOrders = state.foodOrders?.filter(order => order.customerId === playerId);
  for (const npc of Object.values(state.npcs)) { npc.relationships = npc.relationships[playerId] ? { [playerId]: npc.relationships[playerId] } : {}; delete npc.crimeMemory; }
  for (const player of Object.values(state.players)) if (player.id !== playerId) { player.relationships = {}; delete player.crimeMemory; }
  for (const incident of state.incidents) if (!incident.identified) delete incident.suspectId;
  return { type: 'snapshot', state, playerId, ai };
}

function freeze(value: unknown) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const child of Object.values(value)) freeze(child);
}

afterEach(() => vi.restoreAllMocks());

describe('player snapshot projection', () => {
  it('preserves the complete wire JSON for each of four players, including legacy extension fields', () => {
    const { state } = fixture();
    for (const playerId of Object.keys(state.players)) {
      expect(JSON.parse(JSON.stringify(createSnapshot(state, playerId, ai)))).toEqual(JSON.parse(JSON.stringify(previousSnapshot(state, playerId))));
    }
  });

  it('retains only the viewer’s private conversations, relationships, emails and deliveries', () => {
    const { state, resident } = fixture();
    const packet = createSnapshot(state, 'p1', ai), view = packet.state;
    expect(view.messages).toHaveLength(60);
    expect(view.messages.some(message => message.id === 'public-0')).toBe(false);
    expect(view.messages.slice(-2).map(message => message.id)).toEqual(['mine-out', 'mine-in']);
    expect(view.messages.at(-1)).toMatchObject({ requestId: 'chat-1', source: 'ai' });
    expect(view.messages.some(message => message.id === 'private-chat')).toBe(false);
    expect(view.workEmails?.map(email => email.id)).toEqual(['mail-p1']);
    expect(view.foodOrders?.map(order => order.id)).toEqual(['mine']);
    expect(view.npcs[resident.id].relationships).toEqual({ p1: state.npcs[resident.id].relationships.p1 });
    expect(view.players.p1.relationships).toEqual(state.players.p1.relationships);
    expect(view.players.p2.relationships).toEqual({});
    expect(view.incidents[0]).not.toHaveProperty('suspectId');
    expect(view.incidents[1].suspectId).toBe('p3');
    expect(view.restaurantDeliverySummary).toEqual({ day: 1, queued: 0, preparing: 0, delivering: 1, deliveredToday: 0, orderedToday: 1 });
    // Another player's finances and gang-app invitation code never leak;
    // the viewer still receives their own.
    for (const key of ['loan', 'creditScore', 'electricityDue', 'underworldAccess', 'discoveredGangs', 'gangApp']) {
      expect(view.players.p2).not.toHaveProperty(key);
    }
    expect(JSON.stringify(view)).not.toContain('SECRET-CODE');
    expect(JSON.stringify(view)).not.toContain('7777');
    expect((view.players.p1 as any).gangApp.codes.malwa).toBe('OWN-CODE');
    expect(Object.values(view.stock).every(stock => !('cash' in stock))).toBe(true);
    // Contact provenance is private: only the viewer's own is sent whole.
    expect(view.players.p1.contactSources).toEqual({ [resident.id]: 'DilSe' });
    expect(view.players.p2).not.toHaveProperty('contactSources');
    expect(view.npcs[resident.id]).not.toHaveProperty('contactSources');
    // Deterministic NPC DilSe profiles are regenerated client-side, not
    // shipped in every snapshot; expired IndoreGram stories are dropped.
    expect(Object.keys(view.dating?.profiles || {})).not.toContain(resident.id);
    expect(view.indoreGram?.stories.every(story => state.minutes < story.expiresAt)).toBe(true);
    expect(view.indoreGram?.posts.length).toBeLessThanOrEqual(30);
  });

  it('projects frozen live state for multiple viewers without deleting private server data', () => {
    const { state, resident } = fixture(), before = JSON.stringify(state);
    freeze(state);
    for (const playerId of Object.keys(state.players)) createSnapshot(state, playerId, ai);
    expect(JSON.stringify(state)).toBe(before);
    expect(state.npcs[resident.id].relationships.p2.memories).toEqual(['A private memory for player two.']);
    expect(state.incidents[0].suspectId).toBe('p2');
  });

  it('keeps the viewer’s saved cases private while retaining public wanted levels and identified reports', () => {
    const { state, resident } = fixture();
    state.players.p1.crimeMemory = [{ id:'own-case', kind:'robbery', at:2100, identified:true, witnessIds:[resident.id], wantedPoints:1, resolvedAt:2200 }];
    state.players.p2.crimeMemory = [{ id:'hidden-player-case', kind:'drug sale', at:2110, identified:false, witnessIds:[resident.id], wantedPoints:1 }];
    resident.crimeMemory = [{ id:'hidden-resident-case', kind:'robbery', at:2115, identified:false, witnessIds:[], wantedPoints:1 }];
    state.players.p2.wanted = 2;
    const before = JSON.stringify(state); freeze(state);
    const view = createSnapshot(state,'p1',ai).state;
    expect(view.players.p1.crimeMemory).toEqual(state.players.p1.crimeMemory);
    expect(view.players.p2).not.toHaveProperty('crimeMemory');
    expect(view.npcs[resident.id]).not.toHaveProperty('crimeMemory');
    expect(view.players.p2.wanted).toBe(2);
    expect(view.incidents[1].suspectId).toBe('p3');
    expect(JSON.stringify(view)).not.toContain('hidden-player-case');
    expect(JSON.stringify(view)).not.toContain('hidden-resident-case');
    expect(JSON.stringify(state)).toBe(before);
  });

  it('keeps old saves with missing optional inbox/order fields wire-compatible', () => {
    const { state } = fixture();
    delete state.workEmails; delete state.foodOrders; delete state.restaurantDeliverySummary;
    expect(JSON.parse(JSON.stringify(createSnapshot(state, 'p1', ai)))).toEqual(JSON.parse(JSON.stringify(previousSnapshot(state, 'p1'))));
  });

  it('reuses the room’s precomputed delivery summary when sending multiple player views', () => {
    const { state } = fixture(), summary = delivery.npcDeliverySummary(state);
    const derive = vi.spyOn(delivery, 'npcDeliverySummary');
    for (const playerId of ['p1', 'p2']) {
      const socket = { readyState: WebSocket.OPEN, bufferedAmount: 0, send: vi.fn() };
      expect(sendSnapshot(socket, state, playerId, ai, summary)).toBe(true);
      const packet = JSON.parse(socket.send.mock.calls[0][0]);
      expect(packet).toMatchObject({ type: 'snapshot', playerId, ai });
      expect(packet.state.restaurantDeliverySummary).toEqual(summary);
      expect(packet.state.foodOrders.every((order: FoodOrder) => order.customerId === playerId)).toBe(true);
    }
    expect(derive).not.toHaveBeenCalled();
  });

  it.each([
    ['connecting', WebSocket.CONNECTING, 0],
    ['closing', WebSocket.CLOSING, 0],
    ['closed', WebSocket.CLOSED, 0],
    ['backpressured', WebSocket.OPEN, 1024 * 1024],
  ] as const)('skips %s sockets before reading or encoding the world', (_, readyState, bufferedAmount) => {
    const state = new Proxy({} as WorldState, { get() { throw new Error('Snapshot construction must not run'); } });
    const socket = { readyState, bufferedAmount, send: vi.fn() };
    expect(canSendSnapshot(socket)).toBe(false);
    expect(sendSnapshot(socket, state, 'p1', ai)).toBe(false);
    expect(socket.send).not.toHaveBeenCalled();
  });
});

it('isolates relationship milestones and shared money to their participants',()=>{
 const {state,resident}=fixture();
 state.invitations=[{id:'secret',fromId:resident.id,toId:'p2',kind:'dating',createdAt:1,expiresAt:31,night:0,status:'pending'}];
 state.jointAccounts={secret:{id:'secret',memberIds:['p2',resident.id],balance:1234,active:true,createdAt:1,transactions:[]}};
 state.households={secret:{id:'secret',homeId:'home_elite',memberIds:['p2',resident.id],previousHousing:{}}};
 state.dates=[{id:'secret',participantIds:['p2',resident.id],buildingId:'cafe',phase:'travel',startedAt:1,updatedAt:1,endsAt:100}];
 state.socialCommandReceipts=[{actorId:'p2',requestId:'secret',text:'Accepted'}];
 const view=createSnapshot(state,'p1',ai).state;
 expect(JSON.stringify({invitations:view.invitations,accounts:view.jointAccounts,households:view.households,dates:view.dates,receipts:view.socialCommandReceipts})).not.toContain('secret');
 expect(createSnapshot(state,'p2',ai).state.jointAccounts?.secret.balance).toBe(1234);
 expect(view.npcs[resident.id].bank).toBe(0);
 expect(state.jointAccounts.secret.balance).toBe(1234);
});

it('publishes the NPC career display summary while keeping detailed history and other player finances private',()=>{
 const {state,resident}=fixture();
 const career={level:1,points:10,qualifyingShifts:2,perfectShifts:1,title:'Senior',dailyRate:9876,recentPay:5432,day:1,tasks:6,productiveMinutes:100,attendance:120,uniformMinutes:100,missingUniform:0,uniformFined:false,misses:0,perfectDays:[1]};
 resident.npcCareer={...career};state.players.p2.npcCareer={...career};state.players.p2.careerSummary={title:'Hidden player',dailyRate:4567,recentPay:7654};state.players.p1.npcCareer={...career,dailyRate:100,recentPay:50};
 const before=JSON.stringify(state);freeze(state);
 const view=createSnapshot(state,'p1',ai).state;
 expect(view.npcs[resident.id]).not.toHaveProperty('npcCareer');
 expect(view.npcs[resident.id].careerSummary).toEqual({title:'Senior',dailyRate:9876,recentPay:5432});
 expect(view.players.p2).not.toHaveProperty('npcCareer');
 expect(view.players.p2).not.toHaveProperty('careerSummary');
 expect(view.players.p1.npcCareer).toEqual(state.players.p1.npcCareer);
 expect(view.npcs[resident.id].careerSummary).not.toHaveProperty('perfectDays');
 expect(JSON.stringify(view)).not.toContain('7654');
 expect(JSON.stringify(state)).toBe(before);
});
