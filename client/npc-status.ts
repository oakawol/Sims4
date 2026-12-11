import type { Actor } from '../shared/types';

const clean = (text: string) => text.replace(/^emote:/, '').replace(/\s+/g, ' ').trim();
const short = (text: string, max = 36) => text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
const clock = (minutes: number) => {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Places where rows of seated customers would bury the room in status boxes. */
const DINING_ZONES = new Set(['cafe', 'poha', 'bar', 'pub', 'nightclub']);
const DINING_STAFF_JOB = /chef|cook|waiter|waitress|server|barista|bartender|vendor|kitchen|dishwasher|host/i;
const SERVING_ACTIVITY = /serving|taking .*order|preparing .*dish|collecting .*meal|cooking|pouring|bartending/i;
const DINING_CUSTOMER_ACTIVITY = /sitting at (?:a )?table|seated at|waiting (?:to order|for (?:a waiter|the kitchen))|choosing from the menu|meal served|eating\b|drinking\b/i;

/**
 * Dining customers get no activity box above their head — a full restaurant
 * otherwise disappears behind "Sitting at table · Waiting to order" boxes.
 * Staff serving there keep theirs, name labels at the feet are untouched,
 * and selecting a customer still reveals their box (one box, no clutter).
 */
export function hideDiningCustomerBubble(
  actor: Actor,
  options: { selected?: boolean; hasDiningOrder?: boolean } = {},
): boolean {
  if (options.selected || !DINING_ZONES.has(actor.zone)) return false;
  const activity = clean(actor.activity);
  if (SERVING_ACTIVITY.test(activity)) return false;
  const hasCustomerSeat = !!options.hasDiningOrder
    || (!!actor.leisure?.seatId && actor.leisure.venueId === actor.zone && !/^Dancing\b/i.test(activity));
  // Staff working this venue keep their box; only a staff member who is
  // actually seated as a customer (order/seat of their own) counts as one.
  if (!hasCustomerSeat && actor.workplace === actor.zone && DINING_STAFF_JOB.test(actor.job || '')) return false;
  const seatedCustomer = hasCustomerSeat || DINING_CUSTOMER_ACTIVITY.test(activity);
  // Anyone else here (staff on duty, passers-by) keeps the normal bubble.
  return seatedCustomer;
}

/** Two compact lines for the box above an NPC: what they are doing, then next. */
export function npcStatusBox(actor: Actor, minutes: number, buildingName: (id?: string) => string | undefined): string {
  const doing = short(clean(actor.activity) || 'Standing');
  const minuteOfDay = ((minutes % 1440) + 1440) % 1440;
  let next = '';

  if (actor.jailUntil > minutes) next = `Next: released at ${clock(actor.jailUntil)}`;
  else if (actor.hospitalUntil > minutes) next = `Next: discharged at ${clock(actor.hospitalUntil)}`;
  else if (actor.targetZone && actor.targetZone !== actor.zone) {
    const place = buildingName(actor.targetZone);
    next = place ? `Next: reach ${place}` : 'Next: reach destination';
  } else if (actor.target && Math.hypot(actor.target.x - actor.x, actor.target.y - actor.y) > 1) {
    const errand = doing.split('·')[1]?.trim();
    if (errand && /^(walking|running|going|heading)$/i.test(doing.split('·')[0].trim())) {
      // "Walking · Using the toilet" reads as one errand, not two lines
      // saying the same thing; the next line then shows the shift.
      const shiftNext = actor.shift
        ? (minuteOfDay < actor.shift[0] ? `Next: work${buildingName(actor.workplace) ? ` at ${buildingName(actor.workplace)}` : ''} ${clock(actor.shift[0])}`
          : minuteOfDay < actor.shift[1] ? `Next: finish shift ${clock(actor.shift[1])}` : 'Next: head home and rest')
        : 'Next: continue routine';
      return `${short(errand)}\n${short(shiftNext)}`;
    }
    next = errand ? `Next: ${errand.charAt(0).toLowerCase()}${errand.slice(1)}` : 'Next: head to destination';
  } else if (actor.needs.water < 25) next = 'Next: drink water';
  else if (actor.needs.hunger < 25) next = 'Next: eat food';
  else if (actor.needs.energy < 20) next = 'Next: sleep';
  else if (actor.shift) {
    const [start, end] = actor.shift;
    const work = buildingName(actor.workplace);
    if (minuteOfDay < start) next = `Next: work${work ? ` at ${work}` : ''} ${clock(start)}`;
    else if (minuteOfDay < end) next = `Next: finish shift ${clock(end)}`;
    else next = 'Next: head home and rest';
  } else if (minuteOfDay >= 22 * 60 || minuteOfDay < 5 * 60) next = 'Next: sleep at home';
  else next = 'Next: continue routine';

  return `${doing}\n${short(next)}`;
}
