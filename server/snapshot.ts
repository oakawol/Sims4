import { WebSocket } from 'ws';
import { npcDeliverySummary } from '../shared/delivery-status.js';
import type { Actor, RestaurantDeliverySummary, WorldSnapshot, WorldState } from '../shared/types.js';

type SnapshotSocket = Pick<WebSocket, 'readyState' | 'bufferedAmount' | 'send'>;
type AIStatus = WorldSnapshot['ai'];

export function canSendSnapshot(socket: Pick<SnapshotSocket, 'readyState' | 'bufferedAmount'>): boolean {
  return socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 1024 * 1024;
}

/**
 * A read-only view for immediate serialization. Unchanged branches share live data;
 * copy every branch that needs redaction instead of cloning private server memories.
 */
export function createSnapshot(state: WorldState, playerId: string, ai: AIStatus, summary = npcDeliverySummary(state)) {
  const view = { ...state };
  view.invitations = state.invitations?.filter(v=>v.fromId===playerId||v.toId===playerId);
  view.dates = state.dates?.filter(v=>v.participantIds.includes(playerId));
  view.households = Object.fromEntries(Object.entries(state.households||{}).filter(([,v])=>v.memberIds.includes(playerId)));
  view.jointAccounts = Object.fromEntries(Object.entries(state.jointAccounts||{}).filter(([,v])=>v.memberIds.includes(playerId)));
  view.socialCommandReceipts = state.socialCommandReceipts?.filter(v=>v.actorId===playerId);
  view.appointments = state.appointments.filter(v=>v.playerId===playerId);
  view.ledger = state.ledger.filter(v=>v.actor===playerId).slice(-60); if((view as any).communityAid)(view as any).communityAid={...(view as any).communityAid,ledger:((view as any).communityAid.ledger||[]).slice(-20)};
  const redact = (actor:Actor) => {
    const {crimeMemory,approachNights,jointAccountId,householdId,rental,rentDue,ownedHomes,bills,employment,previousEmployment,careerProgress,npcCareer,careerSummary,workplaceMessages,...publicActor}=actor;
    return {...publicActor,x:Math.round(publicActor.x*100)/100,y:Math.round(publicActor.y*100)/100,cash:0,bank:0,debt:0,earnedIncome:0,contacts:[],inventory:{}};
  };
  view.messages = state.messages.filter(message => message.from === playerId || message.to === playerId || message.to === '*').slice(-60);
  view.workEmails = state.workEmails?.filter(email => email.playerId === playerId);
  view.restaurantDeliverySummary = summary;
  view.foodOrders = state.foodOrders?.filter(order => order.customerId === playerId);
  view.taxiRides = state.taxiRides?.map(ride => ride.passengerId === playerId ? ride : { ...ride, paidCash: 0, paidBank: 0 });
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
  if((view as any).gangs){const g=(view as any).gangs;const factions:any={};for(const [id,f] of Object.entries<any>(g.factions??{}))factions[id]={heat:f.heat??0};(view as any).gangs={factions,clashes:g.clashes??[]};}delete (view as any).businessRevenue;if((view as any).stock){(view as any).stock=Object.fromEntries(Object.entries<any>((view as any).stock).map(([k,st])=>{const c={...st};delete c.cash;return [k,c];}));}const og=(view.players?.[playerId] as any)?.gangCareer?.gang; const ou=((view.players?.[playerId] as any)?.gangApp?.unlocked??[]).length>0; if(og&&ou){const f=(state as any).gangs?.factions?.[og]??{}; (view as any).ownGang={gang:og,budget:f.budget??0,stock:f.stock??0,ingredients:f.ingredients??0,heat:f.heat??0,members:8,productionTarget:f.productionTarget??null};}
return { type: 'snapshot' as const, state: view, playerId, ai };
}

/** Do not construct or encode a world that this socket cannot accept. */
export function sendSnapshot(socket: SnapshotSocket, state: WorldState, playerId: string, ai: AIStatus, summary?: RestaurantDeliverySummary): boolean {
  if (!canSendSnapshot(socket)) return false;
  socket.send(JSON.stringify(createSnapshot(state, playerId, ai, summary)));
  return true;
}
