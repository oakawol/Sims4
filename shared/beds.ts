import type { Actor, Prop } from './types';

/** Player rooms and assigned roommate beds cannot be claimed by another resident. */
export function canUseBed(actor: Actor, bed: Prop): boolean {
  return bed.kind === 'bed' && (!bed.bedReservedFor || bed.bedReservedFor === actor.id
    || bed.bedReservedFor === 'players' && typeof actor.online === 'boolean');
}

/** Married partner in the same household, if any; couples share one double bed. */
function partnerOf(member: Actor, household: Actor[]): Actor | undefined {
  const rels = member.relationships || {};
  for (const id in rels) if (rels[id].status === 'married') return household.find(a => a.id === id);
  return undefined;
}

/** Stable household assignment; explicit player choices survive a save/reload. Couples share a bed, children and singles get their own. */
const bedCache=new WeakMap<Actor,{sig:string,bedId?:string}>();
export function assignedBed(actor: Actor, props: Prop[], residents: Actor[]): Prop | undefined {
  const beds = props.filter(p => p.kind === 'bed');
  const household = residents.filter(a => a.home === actor.home);
  if (!household.some(a => a.id === actor.id)) household.push(actor);
  household.sort((a, b) => a.id.localeCompare(b.id));
  const sig=actor.home+'|'+beds.map(b=>b.id+':'+(b.w||0)+'x'+(b.h||0)+':'+(b.bedReservedFor||'')).join(',')+'|'+household.map(m=>m.id+':'+(m.sleepBedId||'')+':'+(m.online?1:0)+':'+(partnerOf(m,household)?.id||'')+':'+(m.age||0)).join(',');
  const cached=bedCache.get(actor); if(cached&&cached.sig===sig)return beds.find(b=>b.id===cached.bedId);
  const claimed = new Set<string>(), assignments = new Map<string, Prop>();
  const assign = (member: Actor, bed: Prop) => {
    assignments.set(member.id, bed);
    const partner = partnerOf(member, household);
    if (partner && !assignments.has(partner.id)) assignments.set(partner.id, bed);
  };
  for (const member of household) {
    if (assignments.has(member.id)) continue;
    const chosen = beds.find(p => p.id === member.sleepBedId && !claimed.has(p.id) && canUseBed(member, p));
    if (chosen) { claimed.add(chosen.id); assign(member, chosen); }
  }
  for (const member of household) {
    if (assignments.has(member.id)) continue;
    const available = beds.find(p => !claimed.has(p.id) && canUseBed(member, p));
    if (available) { claimed.add(available.id); assign(member, available); }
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
