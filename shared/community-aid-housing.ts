import type { Actor, Prop, WorldState } from './types';
import { building } from './world';
import { assignedBed } from './beds';

export const AID_HOME = 'community_aid';

/**
 * Community Aid Bhavan is the home of every unemployed resident (plus the
 * mandir pujari). It is a dormitory residence with an aid office, not an
 * office that unemployed people merely visit: each resident gets a reserved
 * dormitory bed, moves in when they lose work and moves back out to a
 * house/apartment bed when they get a legitimate job. Gang residents keep
 * living at their gang base and the Mayor lives at Mayor House.
 */
export function isAidResident(state: WorldState, actor: Actor): boolean {
  if (actor.id === 'civic_pujari') return true;
  if (actor.gangResident) return false;
  if (state.players[actor.id]) return !!actor.aidResident && actor.job === 'Unemployed';
  return actor.job === 'Unemployed';
}

export function aidResidents(state: WorldState): Actor[] {
  return [...Object.values(state.npcs), ...Object.values(state.players)]
    .filter(actor => isAidResident(state, actor))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function aidBeds(state: WorldState): Prop[] {
  return (state.furniture[AID_HOME] || []).filter(prop => prop.kind === 'bed');
}

function moveIn(state: WorldState, actor: Actor): void {
  if (actor.home !== AID_HOME) {
    actor.aidPreviousHome = actor.home;
    actor.aidPreviousBedId = actor.sleepBedId;
    actor.home = AID_HOME;
    delete actor.sleepBedId;
    delete actor.rental;
    delete actor.rentDue; // Aid residents pay no rent.
    if (actor.zone === actor.aidPreviousHome) {
      const spawn = building(AID_HOME)!.interior.spawn;
      actor.zone = AID_HOME; actor.x = spawn.x; actor.y = spawn.y;
      actor.activity = 'Settling into Community Aid Bhavan';
    }
  }
}

function moveOut(state: WorldState, actor: Actor): void {
  if (actor.home !== AID_HOME) return;
  const everyone = [...Object.values(state.npcs), ...Object.values(state.players)];
  const candidates = [actor.job === 'Mayor' ? 'mayor_house' : actor.aidPreviousHome,
    'home_market', 'home_garden', 'home_station', 'home_lake', 'playerhome']
    .filter((id, index, list): id is string => !!id && id !== AID_HOME && list.indexOf(id) === index);
  for (const home of candidates) {
    const room = building(home);
    if (!room || !['home', 'playerhome', 'mayor_house'].includes(room.kind)) continue;
    const props = state.furniture[home] || room.interior.props;
    const trial = everyone.map(a => a.id === actor.id ? { ...a, home, sleepBedId: undefined } : a);
    const bed = assignedBed(trial.find(a => a.id === actor.id)!, props, trial);
    if (!bed) continue;
    actor.home = home;
    actor.sleepBedId = bed.id;
    actor.rentDue = state.minutes + 7 * 1440;
    delete actor.aidResident;
    delete actor.aidPreviousHome;
    delete actor.aidPreviousBedId;
    if (actor.zone === AID_HOME) actor.activity = 'Moving to a home of their own';
    return;
  }
}

/**
 * Reconcile who lives at Community Aid Bhavan with who is unemployed, and
 * reserve one dormitory bed per resident. Safe to call repeatedly (load,
 * daily economy tick, aid application): it only changes actors whose job
 * status no longer matches where they live.
 */
export function ensureAidHousing(state: WorldState): boolean {
  let changed = false;
  state.furniture[AID_HOME] ||= structuredClone(building(AID_HOME)!.interior.props);
  for (const actor of [...Object.values(state.npcs), ...Object.values(state.players)]) {
    // NPC residents are enrolled for daily support automatically; players
    // enrol by applying once. An official job clears enrolment either way.
    if (state.npcs[actor.id] && actor.job === 'Unemployed' && !actor.gangResident && !actor.aidEnrolled) {
      actor.aidEnrolled = true; actor.aidEnrolledDay = Math.floor(state.minutes / 1440); changed = true;
    }
    if (actor.job && actor.job !== 'Unemployed' && !/gang|underworld/i.test(actor.job) && actor.aidEnrolled) {
      actor.aidEnrolled = false; changed = true;
    }
    if (isAidResident(state, actor)) {
      if (actor.home !== AID_HOME) { moveIn(state, actor); changed = true; }
    } else if (actor.home === AID_HOME) {
      moveOut(state, actor); changed = true;
    } else if (actor.sleepBedId?.startsWith(`${AID_HOME}:`)) {
      // Employed again (e.g. Opposition Leader) but still holding a dorm
      // bed: release it and point sleep at a bed in their actual home.
      const homeProps = state.furniture[actor.home] || [];
      const own = homeProps.find(prop => prop.kind === 'bed' && prop.bedReservedFor === actor.id)
        || assignedBed(actor, homeProps, [...Object.values(state.npcs), ...Object.values(state.players)]);
      if (own) actor.sleepBedId = own.id; else delete actor.sleepBedId;
      if (actor.zone === AID_HOME) {
        const spawn = building(actor.home)?.interior.spawn;
        if (spawn) { actor.zone = actor.home; actor.x = spawn.x; actor.y = spawn.y; }
      }
      changed = true;
    }
  }
  const residents = aidResidents(state);
  // Dormitory must always sleep every resident: if the unemployed share
  // outgrows the 36 canonical beds, add upper bunk beds over existing
  // dormitory beds until there is one bed per resident.
  let beds = aidBeds(state);
  if (beds.length < residents.length && beds.length) {
    const props = state.furniture[AID_HOME];
    let n = 0;
    while (beds.length < residents.length) {
      const base = beds[n % beds.length];
      n++;
      const id = `${AID_HOME}:bunk-bed${n}`;
      if (props.some(p => p.id === id)) continue;
      props.push({ id, kind: 'bed', name: `Dormitory upper bunk ${n}`, x: base.x, y: base.y, w: 2, h: 3 });
      beds = aidBeds(state);
      changed = true;
    }
  }
  const residentIds = new Set(residents.map(a => a.id));
  // Release beds of people who moved out, then reserve one bed each.
  for (const bed of beds) {
    if (bed.bedReservedFor && !residentIds.has(bed.bedReservedFor)) {
      delete bed.bedReservedFor; changed = true;
    }
  }
  const claimed = new Set(beds.map(b => b.bedReservedFor).filter(Boolean));
  for (const resident of residents) {
    let bed = beds.find(b => b.bedReservedFor === resident.id);
    if (!bed) {
      bed = beds.find(b => !b.bedReservedFor && !claimed.has(b.id));
      if (bed) { bed.bedReservedFor = resident.id; claimed.add(bed.id); changed = true; }
    }
    if (bed && resident.sleepBedId !== bed.id) { resident.sleepBedId = bed.id; changed = true; }
  }
  const civic = state.townLife?.civic;
  if (civic?.buildings) {
    const entry = civic.buildings.find((b: any) => b.id === AID_HOME);
    const toilets = (state.furniture[AID_HOME] || []).filter(p => p.kind === 'toilet').length;
    if (entry && (entry.beds !== beds.length || entry.toilets !== toilets || entry.residents !== residents.length)) {
      entry.beds = beds.length; entry.toilets = toilets; entry.residents = residents.length;
      changed = true;
    }
  }
  return changed;
}
