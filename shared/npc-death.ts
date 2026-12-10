import type { Actor, Obituary, WorldState } from './types';
import { building } from './world';
import { createJobVacancy } from './job-openings';

/** Unified NPC death pipeline, shared by natural old-age death and the rare
 *  gang-violence fatality. Archives a capped obituary, settles spouse /
 *  household / PF, frees the job into the hiring board, and purges every
 *  dangling reference so WorldState stays lean and error-free. */
export type DeathCause = 'old_age' | 'gang_violence';
export interface DeathDetails { killerId?: string; location?: string; urgentVacancy?: boolean }

const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 9)}`;

/** Actors who must never die from gang violence: players, kids/teens, and the
 *  singleton civic officials core loops depend on (Mayor, Poojari). */
export function isProtectedFromGangDeath(state: WorldState, npc: Actor): boolean {
  if (state.players[npc.id]) return true;
  if (npc.ageGroup === 'kid' || npc.ageGroup === 'teen') return true;
  if (npc.age !== undefined && npc.age < 18) return true;
  if (npc.job === 'Mayor' || npc.job === 'Mandir Pujari' || npc.id === 'civic_mayor' || npc.id === 'civic_pujari') return true;
  return false;
}

export function processNpcDeath(state: WorldState, npc: Actor, cause: DeathCause, details: DeathDetails = {}): Obituary | undefined {
  if (!state.npcs[npc.id] || state.players[npc.id]) return undefined;
  if (cause === 'gang_violence' && isProtectedFromGangDeath(state, npc)) return undefined;
  const id = npc.id;
  const killer = details.killerId ? (state.npcs[details.killerId] || state.players[details.killerId]) : undefined;
  const location = details.location || (npc.zone === 'town' ? 'Indore streets' : building(npc.zone)?.name || npc.zone);

  // 1) Obituary archive (capped 30).
  const obituary: Obituary = {
    id, name: npc.name, age: npc.age, job: npc.job, cause, location,
    killerId: details.killerId, killerName: killer?.name, at: state.minutes,
  };
  state.obituaries = [...(state.obituaries || []), obituary].slice(-30);

  // 2) Spouse / household settlement: cash + bank + PF to the survivor.
  const spouse = npc.marriedTo ? (state.npcs[npc.marriedTo] || state.players[npc.marriedTo]) : undefined;
  const household = npc.householdId ? state.households?.[npc.householdId] : undefined;
  const heir = spouse || household?.memberIds.map(m => state.npcs[m] || state.players[m]).find(a => a && a.id !== id);
  const estate = Math.max(0, npc.cash || 0) + Math.max(0, npc.bank || 0) + Math.max(0, npc.pfBalance || 0);
  if (heir) {
    heir.bank = (heir.bank || 0) + estate;
    if (spouse) {
      delete spouse.marriedTo;
      const rel = spouse.relationships?.[id];
      if (rel) rel.status = 'widowed';
      spouse.griefUntil = state.minutes + 2880;
      spouse.needs.social = Math.max(0, spouse.needs.social - 25);
      spouse.activity = 'Grieving';
    }
  } else if (npc.pfBalance) {
    // No family: PF returns to the city pension pool (Community Aid fallback).
    if (state.pensionFund !== undefined) state.pensionFund += npc.pfBalance;
    else if (state.communityAid) state.communityAid.balance = (state.communityAid.balance || 0) + npc.pfBalance;
    else state.pensionFund = npc.pfBalance;
  }
  if (household) {
    household.memberIds = household.memberIds.filter(m => m !== id);
    if (!household.memberIds.length && state.households) delete state.households[household.id];
  }
  for (const account of Object.values(state.jointAccounts || {})) {
    if (!account.memberIds.includes(id)) continue;
    const survivorId = account.memberIds.find(m => m !== id);
    const survivor = survivorId ? (state.npcs[survivorId] || state.players[survivorId]) : undefined;
    if (survivor && account.active) survivor.bank = (survivor.bank || 0) + account.balance;
    account.balance = 0; account.active = false;
  }

  // 3) Free the job into the hiring board (+ Indore Post hiring headline).
  createJobVacancy(state, npc, { urgent: details.urgentVacancy ?? cause === 'gang_violence' });

  // 4) Purge dangling references everywhere.
  if (state.dating) {
    delete state.dating.profiles[id];
    state.dating.swipes = state.dating.swipes.filter(s => s.fromId !== id && s.toId !== id);
    state.dating.matches = state.dating.matches.filter(m => !m.participantIds.includes(id));
  }
  state.socialPlans = (state.socialPlans || []).filter(p => p.hostId !== id && p.guestId !== id);
  state.dates = (state.dates || []).filter(d => !d.participantIds.includes(id));
  state.invitations = (state.invitations || []).filter(i => i.fromId !== id && i.toId !== id);
  state.weddings = (state.weddings || []).filter(w => !w.spouseIds.includes(id));
  for (const w of state.weddings) w.guestIds = w.guestIds.filter(g => g !== id);
  state.appointments = state.appointments.filter(a => a.npcId !== id);
  state.emergencyCalls = (state.emergencyCalls || []).filter(c => c.actorId !== id && c.callerId !== id);
  for (const clash of state.gangs?.clashes || []) {
    clash.actorIds = clash.actorIds.filter(a => a !== id);
    delete clash.participants[id];
  }
  for (const faction of Object.values(state.gangs?.factions || {})) {
    if (faction.patrolOfficerId === id) { delete faction.patrolOfficerId; delete faction.patrolUntil; }
    if (faction.raid) faction.raid.officerIds = faction.raid.officerIds.filter(o => o !== id);
  }
  for (const team of state.policeTeams || []) {
    team.officerIds = team.officerIds.filter(o => o !== id);
    if (team.roadblocks) team.roadblocks = team.roadblocks.filter(r => r.officerId !== id);
  }
  state.policeTeams = (state.policeTeams || []).filter(t => t.suspectId !== id);
  for (const vehicle of state.vehicles) {
    if (vehicle.driver === id) delete vehicle.driver;
    if (vehicle.occupants) vehicle.occupants = vehicle.occupants.filter(o => o !== id);
    if (vehicle.assignedTo === id) delete vehicle.assignedTo;
    if (vehicle.ownerId === id && heir) vehicle.ownerId = heir.id;
  }
  state.taxiRides = (state.taxiRides || []).filter(r => r.passengerId !== id && r.driverId !== id);
  state.foodOrders = (state.foodOrders || []).filter(o => o.customerId !== id && o.courierId !== id);
  state.dineInOrders = (state.dineInOrders || []).filter(o => o.customerId !== id && o.waiterId !== id && o.chefId !== id);
  state.vehicleTheftCases = (state.vehicleTheftCases || []).filter(c => c.ownerId !== id && c.thiefId !== id);
  state.patelRepairs = (state.patelRepairs || []).filter(r => r.customerId !== id && r.mechanicId !== id);
  for (const props of Object.values(state.furniture || {}))
    for (const prop of props) if (prop.bedReservedFor === id) delete prop.bedReservedFor;
  for (const actor of [...Object.values(state.npcs), ...Object.values(state.players)]) {
    if (actor.id === id) continue;
    actor.contacts = (actor.contacts || []).filter(c => c !== id);
    if (actor.contactSources) delete actor.contactSources[id];
    if (actor.following === id) { delete actor.following; delete actor.followUntil; }
    if (actor.marriedTo === id) delete actor.marriedTo;
    if (actor.workplaceMessages) actor.workplaceMessages.coworkerIds = actor.workplaceMessages.coworkerIds.filter(c => c !== id);
  }
  for (const incident of state.incidents) {
    if (incident.actorId === id && incident.kind === 'injury') incident.status = 'resolved';
    if (incident.responderId === id) delete incident.responderId;
  }

  // 5) Remove from the active world.
  delete state.npcs[id];
  return obituary;
}

/** Indore Post crime/obituary headline for a gang fatality. */
export function publishGangDeathNews(state: WorldState, obituary: Obituary) {
  state.news.unshift({
    id: uid('news'),
    title: `GANG VIOLENCE TRAGEDY: ${obituary.name} killed`,
    body: `${obituary.name} (${obituary.job || 'resident'}) killed in ${obituary.location || 'a gang clash'} clash; Police launch 5-star manhunt${obituary.killerName ? ` for ${obituary.killerName}` : ''}.`,
    at: state.minutes, suspect: obituary.killerId,
  });
  state.news = state.news.slice(0, 80);
}
