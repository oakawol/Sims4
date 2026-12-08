import type { Actor, Prop } from './types';

/** Player rooms and assigned roommate beds cannot be claimed by another resident. */
export function canUseBed(actor: Actor, bed: Prop): boolean {
  return bed.kind === 'bed' && (!bed.bedReservedFor || bed.bedReservedFor === actor.id
    || bed.bedReservedFor === 'players' && typeof actor.online === 'boolean');
}

/** Stable household assignment; explicit player choices survive a save/reload. */
export function assignedBed(actor: Actor, props: Prop[], residents: Actor[]): Prop | undefined {
  const beds = props.filter(p => p.kind === 'bed');
  const household = residents.filter(a => a.home === actor.home);
  if (!household.some(a => a.id === actor.id)) household.push(actor);
  household.sort((a,b) => a.id.localeCompare(b.id));
  const claimed = new Set<string>(), assignments = new Map<string,Prop>();
  for (const member of household) {
    const chosen = beds.find(p => p.id === member.sleepBedId && !claimed.has(p.id) && canUseBed(member,p));
    if (chosen) {claimed.add(chosen.id);assignments.set(member.id,chosen);}
  }
  for (const member of household) {
    if (assignments.has(member.id)) continue;
    const available = beds.find(p => !claimed.has(p.id) && canUseBed(member,p));
    if (available) {claimed.add(available.id);assignments.set(member.id,available);}
  }
  return assignments.get(actor.id);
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
