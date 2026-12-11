import { WebSocket } from 'ws';
import { npcDeliverySummary } from '../shared/delivery-status.js';
import type { Actor, RestaurantDeliverySummary, WorldSnapshot, WorldState } from '../shared/types.js';
import { rangdariSummary } from '../shared/rangdari.js';
import { getActiveOrderTracking } from '../shared/restaurant.js';
import { getActiveTaxiTracking } from '../shared/taxis.js';
import { furniturePropDelta } from '../shared/furniture-delta.js';

type SnapshotSocket = Pick<WebSocket, 'readyState' | 'bufferedAmount' | 'send'>;
type AIStatus = WorldSnapshot['ai'];

export function canSendSnapshot(socket: Pick<SnapshotSocket, 'readyState' | 'bufferedAmount'>): boolean {
  return socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 1024 * 1024;
}

/**
 * A read-only view for immediate serialization. Unchanged branches share live data;
 * copy every branch that needs redaction instead of cloning private server memories.
 *
 * Deliberately NOT held to the 12 KB WebSocket budget: that cap applies to
 * the 20 Hz movement channel only (MOVEMENT_PACKET_MAX_BYTES in
 * shared/movement-sync.ts, viewport-prioritized per viewer). This full
 * snapshot carries furniture, phone, economy and every resident record —
 * hundreds of KB that cannot fit 12 KB without dropping state the client
 * needs — so it stays complete (with the privacy redactions and list
 * trims below) and drops to ~1 Hz instead, while movement tuples keep
 * positions smooth between snapshots.
 */
export function createSnapshot(state: WorldState, playerId: string, ai: AIStatus, summary = npcDeliverySummary(state)) {
  const view = { ...state };
  // Authored-default interiors (~700 KB) are rebuilt client-side from
  // the same building data; only edited/reserved zones travel.
  view.furniture = furniturePropDelta(state.furniture);
  view.invitations = state.invitations?.filter(v=>v.fromId===playerId||v.toId===playerId);
  view.dates = state.dates?.filter(v=>v.participantIds.includes(playerId));
  view.obituaries = (state.obituaries||[]).slice(-30);
  view.jobOpenings = (state.jobOpenings||[]).filter(o=>!o.status||o.status==='open'||state.minutes-o.closesAt<1440).slice(-12).map(o=>({...o,applicants:o.applicants.slice(0,25)}));
  view.weddings = (state.weddings||[]).filter(v=>v.phase!=='finished'||state.minutes-v.endsAt<1440).slice(-5);
  view.activeWedding = view.weddings.find(v=>v.phase!=='finished');
  view.socialPlans = state.socialPlans?.filter(v=>v.hostId===playerId||v.guestId===playerId);
  view.households = Object.fromEntries(Object.entries(state.households||{}).filter(([,v])=>v.memberIds.includes(playerId)));
  view.jointAccounts = Object.fromEntries(Object.entries(state.jointAccounts||{}).filter(([,v])=>v.memberIds.includes(playerId)));
  view.socialCommandReceipts = state.socialCommandReceipts?.filter(v=>v.actorId===playerId);
  view.appointments = state.appointments.filter(v=>v.playerId===playerId);
  view.ledger = state.ledger.filter(v=>v.actor===playerId).slice(-60); if((view as any).communityAid)(view as any).communityAid={...(view as any).communityAid,ledger:((view as any).communityAid.ledger||[]).slice(-20)};
  const redact = (actor:Actor) => {
    // Everything personal stays server-side: finances (loan, credit
    // score, bills), gang/underworld involvement and app invitation
    // codes, driving offences, leave and remote-work records. Only the
    // viewer's own actor is sent whole (below).
    const {pfBalance,crimeMemory,activeCourtCase,criminalConvictions,onBail,felonyDisqualified,lastConvictionAt,crimeFreeSince,approachNights,leaveBalance,jointAccountId,householdId,rental,rentDue,ownedHomes,bills,employment,previousEmployment,careerProgress,npcCareer,careerSummary,workplaceMessages,loan,creditScore,electricityDue,workplaceFinesAccounted,underworldAccess,gangRecruitment,discoveredGangs,gangQuota,gangMission,gangFleeUntil,dui,remoteWork,workLeave,emergencyCooldowns,lastSupportDay,npcFoodBudget,freelance,parkedVehicle,rainExposure,childrenIds,parentIds,parents,familySurname,rechargeUntilDay,npcRosterVersion,contactSources,hasUmbrella,spriteVersion,lastPaidDay,hasFever,earnedIncome,...publicActor}=actor as Actor & Record<string,unknown>;
    for (const key of ['gangApp','lastHeistDay','lastHeistInviteDay','lastPrayerAt','lastCrime']) delete (publicActor as unknown as Record<string,unknown>)[key];
    const needs=publicActor.needs?Object.fromEntries(Object.entries(publicActor.needs as Record<string,number>).map(([k,v])=>[k,Math.round(v*10)/10])) as Actor['needs']:publicActor.needs;
    return {...publicActor,needs,x:Math.round((publicActor.x as number)*100)/100,y:Math.round((publicActor.y as number)*100)/100,cash:0,bank:0,debt:0,contacts:[],inventory:{}};
  };
  view.messages = state.messages.filter(message => message.from === playerId || message.to === playerId || message.to === '*').slice(-60);
  view.workEmails = state.workEmails?.filter(email => email.playerId === playerId)
    .map(email => ({ ...email, replies: email.replies?.map(reply => reply.from === 'boss' && reply.pending
      ? { ...reply, text: '', fallback: undefined, decision: undefined }
      : { ...reply, fallback: undefined, decision: undefined }) }));
  if (state.indoreGram) {
    const gram = state.indoreGram;
    // DM privacy: a player only ever receives their own threads,
    // latest 25 messages per thread. Activity is viewer-scoped.
    const perThread = new Map<string, number>();
    const dms = [...(gram.dms || [])].reverse().filter(m => {
      if (m.fromId !== playerId && m.toId !== playerId) return false;
      const key = [m.fromId, m.toId].sort().join('|');
      const n = perThread.get(key) || 0;
      if (n >= 25) return false;
      perThread.set(key, n + 1);
      return true;
    }).reverse().map(dm => dm.aiPending ? { ...dm, text: '' } : dm);
    view.indoreGram = {
      ...gram,
      posts: gram.posts.slice(0, 30),
      stories: gram.stories.filter(story => state.minutes < story.expiresAt).slice(0, 15),
      // 450 full follower lists were ~185 KB/snapshot. The client only
      // needs counts, whether the viewer follows / is followed by each
      // profile, and the viewer's own following list.
      profiles: Object.fromEntries(Object.entries(gram.profiles || {}).map(([id, profile]) => [id, {
        actorId: profile.actorId, handle: profile.handle, bio: '', verified: profile.verified,
        followers: (profile.followers || []).includes(playerId) ? [playerId] : [],
        following: id === playerId ? (profile.following || []).slice(0, 80)
          : (profile.following || []).includes(playerId) ? [playerId] : [],
        followerCount: (profile.followers || []).length,
        followingCount: (profile.following || []).length,
      }])),
      dms,
      activityLog: (gram.activityLog || []).filter(e => e.targetId === playerId).slice(-20),
    };
  }
  if (state.dating) {
    // DilSe privacy: public opted-in profiles only; own swipes/matches only.
    // Other players' matches, messages, swipes, blocks and reports never leave the server.
    // NPC authored profiles are deterministic, so the client regenerates
    // them locally; only send profiles that differ (AI-refreshed), opted-in
    // players, and people matched/pending with the viewer. Keeps snapshots lean.
    const relevant = new Set<string>([playerId]);
    for (const match of state.dating.matches) if (match.participantIds.includes(playerId)) match.participantIds.forEach(id => relevant.add(id));
    for (const swipe of state.dating.swipes) if (swipe.fromId === playerId || swipe.toId === playerId) { relevant.add(swipe.fromId); relevant.add(swipe.toId); }
    const publicProfiles = Object.fromEntries(Object.entries(state.dating.profiles)
      .filter(([id, profile]) => relevant.has(id) || (profile.isPlayer && profile.optIn) || profile.updatedAt > 0)
      .map(([id, profile]) => [id, id === playerId ? profile
        : { ...profile, blockedIds: [], reportedIds: [], accountWarnings: undefined, lastPassId: undefined, superLikesUsed: 0, rewindsUsed: 0 }]));
    view.dating = {
      ...state.dating,
      profiles: publicProfiles,
      swipes: state.dating.swipes.filter(swipe => swipe.fromId === playerId || swipe.toId === playerId).slice(-60),
      matches: state.dating.matches
        .filter(match => match.participantIds.includes(playerId))
        .map(match => ({ ...match, messages: match.messages.slice(-30).map(m => m.aiPending ? { ...m, text: '', kind: undefined, photo: undefined, instaHandle: undefined, phoneNumber: undefined } : m) })),
    };
  }
  if ((view as any).townLife?.festival) (view as any).townLife = { ...(view as any).townLife, festival: { ...(view as any).townLife.festival, participants: ((view as any).townLife.festival.participants || []).slice(0, 24) } };
  view.jobOpenings = (state.jobOpenings || []).slice(-30);
  view.restaurantDeliverySummary = summary;
  view.foodOrders = state.foodOrders?.filter(order => order.customerId === playerId);
  // Compact rider telemetry rides along even when the rider is far
  // outside the player's viewport culling radius.
  view.foodOrderTracking = state.players[playerId] ? getActiveOrderTracking(state, state.players[playerId]) : undefined;
  // Other passengers' fares and OTPs never leave the server.
  view.taxiRides = state.taxiRides?.map(ride => ride.passengerId === playerId ? ride : { ...ride, paidCash: 0, paidBank: 0, otp: undefined });
  // Active taxi/driver coordinates in every snapshot, viewport or not.
  view.taxiTracking = getActiveTaxiTracking(state, playerId);
  view.npcs = Object.fromEntries(Object.entries(state.npcs).map(([id, npc]) => {
    const publicNpc = redact(npc);
    const careerSummary=npc.npcCareer?{title:npc.npcCareer.title,dailyRate:npc.npcCareer.dailyRate,recentPay:npc.npcCareer.recentPay}:undefined;
    return [id, { ...publicNpc,...(careerSummary?{careerSummary}:{}), relationships: npc.relationships[playerId] ? { [playerId]: npc.relationships[playerId] } : {} }];
  }));
  view.players = Object.fromEntries(Object.entries(state.players).map(([id, player]) => {
    if (id === playerId) return [id, player];
    const publicPlayer = redact(player);
    return [id, { ...publicPlayer, relationships: {} }];
  }));
  // Undiscovered/reporting theft: only owner and thief see the case;
  // once reported it is public police record.
  view.vehicleTheftCases = state.vehicleTheftCases?.filter(c =>
    c.status === 'reported' || c.status === 'recovered' || c.status === 'returned'
    || c.ownerId === playerId || c.thiefId === playerId);
  view.incidents = state.incidents.map(incident => {
    if (incident.identified) return incident;
    const { suspectId, crimeMemoryId, ...anonymous } = incident;
    return anonymous;
  });
  if (state.underworld) {
    // Break-in attempts and courier deliveries are player-private. Keeping
    // another player's attempt here would let clients join it to an
    // otherwise anonymous crime incident.
    view.underworld = {
      ...state.underworld,
      attempts: state.underworld.attempts[playerId]
        ? { [playerId]: state.underworld.attempts[playerId] }
        : {},
      deliveries: state.underworld.deliveries.filter(delivery => delivery.playerId === playerId),
    };
  }
  if((view as any).gangs){const g=(view as any).gangs;const factions:any={};for(const [id,f] of Object.entries<any>(g.factions??{}))factions[id]={heat:f.heat??0};(view as any).gangs={factions,clashes:g.clashes??[]};}delete (view as any).businessRevenue;
  // Shop stock is only read for the viewer's zone and the food venues;
  // the other ~65 buildings' item tables were ~70 KB/snapshot.
  if((view as any).stock){const keep=new Set([state.players[playerId]?.zone,'cafe','dominos','wendys','restaurant']);(view as any).stock=Object.fromEntries(Object.entries<any>((view as any).stock).filter(([k])=>keep.has(k)).map(([k,st])=>{const c={...st};delete c.cash;return [k,c];}));}
  view.vehicles=state.vehicles.map(v=>({...v,x:Math.round(v.x*100)/100,y:Math.round(v.y*100)/100,fuel:Math.round(v.fuel*10)/10,health:Math.round(v.health*10)/10,...(v.parking?{parking:{...v.parking,x:Math.round(v.parking.x*100)/100,y:Math.round(v.parking.y*100)/100,road:v.parking.road?{x:Math.round(v.parking.road.x*100)/100,y:Math.round(v.parking.road.y*100)/100}:v.parking.road}}:{})}));const og=(view.players?.[playerId] as any)?.gangCareer?.gang; const ou=((view.players?.[playerId] as any)?.gangApp?.unlocked??[]).length>0; if(og&&ou){const f=(state as any).gangs?.factions?.[og]??{}; (view as any).ownGang={gang:og,budget:f.budget??0,stock:f.stock??0,ingredients:f.ingredients??0,heat:f.heat??0,members:8,productionTarget:f.productionTarget??null,aiExportTarget:f.aiExportTarget??null,lastExport:f.lastExport??null,lastSales:f.lastSales??null,lastRevenue:f.lastRevenue??null,marketLog:f.marketLog??null,rangdari:rangdariSummary(state,og)};}
return { type: 'snapshot' as const, state: view, playerId, ai };
}

/** Do not construct or encode a world that this socket cannot accept. */
export function sendSnapshot(socket: SnapshotSocket, state: WorldState, playerId: string, ai: AIStatus, summary?: RestaurantDeliverySummary): boolean {
  if (!canSendSnapshot(socket)) return false;
  socket.send(JSON.stringify(createSnapshot(state, playerId, ai, summary)));
  return true;
}
