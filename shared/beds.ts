import type { Actor, Prop } from './types';
import { bedProps, flatAssignment, flatZones, isApartmentBuilding } from './flats';

/** Player rooms and assigned roommate beds cannot be claimed by another resident.
 * Married couples share one bed, so a spouse may use a bed reserved for
 * their partner (flats reserve a bed per household member). */
export function canUseBed(actor: Actor, bed: Prop): boolean {
  return bed.kind === 'bed' && (!bed.bedReservedFor || bed.bedReservedFor === actor.id
    || actor.marriedTo === bed.bedReservedFor
    || actor.relationships?.[bed.bedReservedFor]?.status === 'married'
    // Family beds (king cap 3 / bunk cap 2) are shared by the household:
    // a spouse, sibling or parent/child of the reserved sleeper may use it.
    || (bed.bedCapacity || 1) > 1 && ['siblings', 'family', 'parent', 'child'].includes(actor.relationships?.[bed.bedReservedFor]?.status || '')
    || bed.bedReservedFor === 'players' && typeof actor.online === 'boolean');
}

/** Sleepers a bed holds: King Family Double Bed 3, Kids Bunk 2, else 1. */
export const bedCapacityOf = (bed: Prop): number => Math.max(1, bed.bedCapacity || 1);
/** Total sleep capacity of a prop list (family home target: 5). */
export const sleepCapacity = (props: Prop[]): number =>
  props.filter(prop => prop.kind === 'bed').reduce((total, bed) => total + bedCapacityOf(bed), 0);

/** Married partner in the same household, if any; couples share one double bed. */
function partnerOf(member: Actor, household: Actor[]): Actor | undefined {
  if (member.marriedTo) {
    const partner = household.find(a => a.id === member.marriedTo);
    if (partner) return partner;
  }
  const rels = member.relationships || {};
  for (const id in rels) if (rels[id].status === 'married') return household.find(a => a.id === id);
  return undefined;
}

/** Stable household assignment; explicit player choices survive a save/reload. Couples share a bed, children and singles get their own. */
const bedCache=new WeakMap<Actor,{sig:string,bedId?:string}>();
export function assignedBed(actor: Actor, props: Prop[], residents: Actor[]): Prop | undefined {
  const beds = bedProps(props);
  const household = residents.filter(a => a.home === actor.home);
  if (!household.some(a => a.id === actor.id)) household.push(actor);
  household.sort((a, b) => a.id.localeCompare(b.id));
  // Allocation-light signature (see flatAssignment): assignedBed is on
  // the think hot path via anchor('bed')/setGoal('Sleeping').
  let sig = actor.home + '|';
  for (const b of beds) sig += b.id + ':' + (b.w || 0) + 'x' + (b.h || 0) + ':' + (b.bedReservedFor || '') + ':' + (b.flatId || '') + ':' + (b.bedCapacity || 1) + ',';
  sig += '|';
  for (const m of household) sig += m.id + ':' + (m.sleepBedId || '') + ':' + (m.householdId || '') + ':' + (m.online ? 1 : 0) + ':' + (partnerOf(m, household)?.id || m.marriedTo || '') + ':' + (m.age || 0) + ',';
  const cached=bedCache.get(actor); if(cached&&cached.sig===sig)return beds.find(b=>b.id===cached.bedId);
  // In an apartment block a resident's bed must be inside their own
  // household's flat; a spare bed in a neighbour's/spare flat does not
  // count (cohabiting partners need a bed in the shared flat).
  const flats = isApartmentBuilding(actor.home) && beds.some(b => b.flatId)
    ? flatAssignment(actor.home, props, residents.some(a => a.id === actor.id) ? residents : [...residents, actor])
    : undefined;
  // A bed with no flatId (custom/lifecycle bed) only counts when it
  // physically stands inside the member's own flat — a stray bed placed
  // in a neighbour's flat must never pull a resident in there to sleep.
  const inOwnFlat = (member: Actor, bed: Prop) => {
    if (!flats) return true;
    const flatId = flats.get(member.id);
    if (!flatId) return false;
    if (bed.flatId) return bed.flatId === flatId;
    const flat = flatZones(actor.home).find(f => f.id === flatId);
    return !!flat && bed.x >= flat.x && bed.x < flat.x + flat.w
      && bed.y >= flat.y && bed.y < flat.y + flat.h;
  };
  // Capacity-aware claiming (Phase 1): a king bed takes 3 sleepers and
  // a kids bunk 2, so a family of five fits king + bunk. Married
  // partners still share the same bed through assign().
  // A multi-sleeper family bed reserved for one household member is
  // usable by the rest of that household (same home / same flat).
  const usable = (member: Actor, bed: Prop) => canUseBed(member, bed)
    || bedCapacityOf(bed) > 1 && !!bed.bedReservedFor
      && household.some(m => m.id === bed.bedReservedFor || canUseBed(m, bed));
  const claimedCount = new Map<string, number>(), assignments = new Map<string, Prop>();
  const hasRoom = (bed: Prop) => (claimedCount.get(bed.id) || 0) < bedCapacityOf(bed);
  const claim = (bed: Prop) => claimedCount.set(bed.id, (claimedCount.get(bed.id) || 0) + 1);
  const assign = (member: Actor, bed: Prop) => {
    assignments.set(member.id, bed);
    claim(bed);
    const partner = partnerOf(member, household);
    if (partner && !assignments.has(partner.id) && hasRoom(bed)) {
      assignments.set(partner.id, bed);
      claim(bed);
    }
  };
  for (const member of household) {
    if (assignments.has(member.id)) continue;
    const chosen = beds.find(p => p.id === member.sleepBedId && hasRoom(p) && usable(member, p) && inOwnFlat(member, p));
    if (chosen) assign(member, chosen);
  }
  for (const member of household) {
    if (assignments.has(member.id)) continue;
    const available = beds.find(p => hasRoom(p) && usable(member, p) && inOwnFlat(member, p));
    if (available) assign(member, available);
  }
  const result=assignments.get(actor.id); bedCache.set(actor,{sig,bedId:result?.id}); return result;
}

export function bedFoot(bed: Prop) { return { x: bed.x, y: bed.y + (bed.h || 1) + .7 }; }

/** A sleeping resident is rendered on a mattress only after reaching its approach. */
export function sleepingBed(actor: Actor, props: Prop[], residents: Actor[]): Prop | undefined {
  if (actor.activity !== 'Sleeping' || actor.vehicle) return;
  const bed = assignedBed(actor, props, residents);
  if (!bed) return;
  const foot = bedFoot(bed);
  return Math.hypot(actor.x - foot.x, actor.y - foot.y) <= 2 ? bed : undefined;
}
