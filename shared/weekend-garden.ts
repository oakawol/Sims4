import type { Actor, Point, Prop, WorldState } from './types';
import { building } from './world';
import { isOpen, standAt } from './pathfinding';
import { freeSeatSlot, isSeatProp } from './seating';
import { nextShift, onShift } from './work';
import { npcRestWindow } from './sleep-schedule';
import { npcPurchaseFunds } from './joint-funds';
import { boostSocial } from './social-influence';

/**
 * Weekend hangouts at Rajwada Courtyard Garden.
 *
 * On Saturday/Sunday (Monday-first weekday index 5/6, matching the HUD
 * calendar and sim.ts) between 08:00 and 21:30, a deterministic majority
 * of off-shift residents are biased to spend a couple of hours in the
 * garden: strolling, sitting on benches/sofas, gathering at the
 * fountain, chatting in small groups and buying a chaat-cart snack.
 *
 * The garden layout is being rebuilt in parallel, so nothing here
 * depends on exact prop ids or coordinates: seats, fountain and cart
 * are discovered from whatever props the `rajwada` interior currently
 * has (sofa/chair, kind/name matching fountain, chaat/cart/stall),
 * with open-floor garden-area points as fallbacks. Weekday behaviour
 * is untouched: outside the weekend window this module only cleans up
 * a stale visit/seat and returns false.
 */

export const RAJWADA_GARDEN_ID = 'rajwada';
export const GARDEN_START_MINUTE = 480; // 08:00
export const GARDEN_END_MINUTE = 1290; // 21:30
/** Hard crowd cap: admitted visitors (inside + on their way). */
export const GARDEN_MAX_VISITORS = 16;
/** Doorway throttle: at most this many admissions in any 10 minutes. */
export const GARDEN_ADMISSIONS_PER_10_MIN = 3;
export const GARDEN_CHAAT_PRICE = 50;
export const GARDEN_CHAAT_COMMISSION = 5;

export type GardenMode = 'stroll' | 'sit' | 'fountain' | 'chat' | 'snack';
export type GardenGoal = (actor: Actor, zone: string, point: Point, activity: string) => void;
export type GardenPay = (actor: Actor, amount: number, reason: string,
  incomeKind?: 'work' | 'freelance' | 'tip' | 'commission' | 'mission', businessId?: string) => void;
export interface GardenThinkOptions {
  /** On shift now or within the commute lead (sim passes its exact check). */
  dutySoon?: boolean;
  /** Absolute minute the next shift starts, if any. */
  nextShiftStart?: number;
  /** In (or about to enter) the sleep window. */
  restSoon?: boolean;
}

const DAY = 1440;
const clampNeed = (v: number) => Math.max(0, Math.min(100, v));
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Monday-first weekday index (Mon=0 … Sat=5, Sun=6), as in sim/HUD. */
export function weekdayIndex(minutes: number): number {
  const day = Math.floor(minutes / DAY);
  return ((day % 7) + 7) % 7;
}
export function isWeekendDay(minutes: number): boolean {
  return weekdayIndex(minutes) >= 5;
}
export function isWeekendGardenTime(minutes: number): boolean {
  const minute = ((minutes % DAY) + DAY) % DAY;
  return isWeekendDay(minutes) && minute >= GARDEN_START_MINUTE && minute < GARDEN_END_MINUTE;
}

/** Stable per-resident, per-day hash so plans survive reloads. */
export function gardenHash(id: string, day: number): number {
  let hash = 2166136261 ^ (day * 16777619);
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

export interface GardenPlan { wants: boolean; slotMinute: number; duration: number }
/**
 * Who wants to come today, their staggered arrival slot (08:00–17:59)
 * and how long they stay (slots 08:00–16:59, later arrivals are
 * post-shift residents whose slot passed while working). ~62% of
 * residents want a visit on a given weekend day; the rest keep their
 * normal routine.
 */
export function gardenVisitPlan(actor: Pick<Actor, 'id'>, day: number): GardenPlan {
  const hash = gardenHash(actor.id, day);
  return {
    wants: hash % 100 < 62,
    slotMinute: GARDEN_START_MINUTE + ((hash >>> 4) % 540),
    duration: 100 + ((hash >>> 14) % 61),
  };
}

export interface GardenSpots {
  props: Prop[];
  seats: Prop[];
  fountain?: Prop;
  cart?: Prop;
  spawn: Point;
  width: number;
  height: number;
  strollPoints: Point[];
  chatAnchors: Point[];
  cartPoint: Point;
}

/**
 * Discover garden spots from the current interior, whatever layout is
 * live. Resilient by design: missing fountain/cart/benches degrade to
 * open-floor points instead of breaking the routine.
 */
let spotsCache: { props: Prop[]; length: number; spots: GardenSpots } | undefined;

export function gardenSpots(state: WorldState): GardenSpots {
  const room = building(RAJWADA_GARDEN_ID)!;
  const props = state.furniture[RAJWADA_GARDEN_ID] || room.interior.props;
  // Think runs for every resident every 2 game minutes; spots only
  // change when the garden furniture itself does.
  if (spotsCache && spotsCache.props === props && spotsCache.length === props.length) {
    return spotsCache.spots;
  }
  const { width, height, spawn } = room.interior;
  const label = (p: Prop) => `${p.id} ${p.kind} ${p.name}`.toLowerCase();
  const seats = props.filter(isSeatProp);
  const fountain = props.find(p => p.kind === 'fountain' || /fountain/.test(label(p)));
  const cart = props.find(p => /chaat|thela|stall|cart|vendor|snack/.test(label(p)))
    || props.find(p => p.kind === 'counter' && /food|chaat|snack/.test(label(p)));
  const open = (point: Point) => standAt(RAJWADA_GARDEN_ID, point, props);
  // Stroll loop over garden-area fractions, kept clear of the doorway
  // spawn so arrivals never pile up at the entrance.
  const strollPoints: Point[] = [];
  for (const fy of [0.22, 0.45, 0.68]) for (const fx of [0.18, 0.38, 0.62, 0.82]) {
    const point = open({ x: width * fx, y: height * fy });
    if (dist(point, spawn) < 3 || point.y > height - 2.5) continue;
    if (!strollPoints.some(p => dist(p, point) < 1.5)) strollPoints.push(point);
  }
  if (!strollPoints.length) strollPoints.push(open({ x: width / 2, y: height / 2 }));
  const centre = fountain
    ? { x: fountain.x + (fountain.w || 1) / 2, y: fountain.y + (fountain.h || 1) / 2 }
    : { x: width / 2, y: height * 0.42 };
  const chatAnchors = [
    { x: centre.x - 3.4, y: centre.y + 2.2 }, { x: centre.x + 3.4, y: centre.y + 2.2 },
    { x: centre.x - 3.4, y: centre.y - 2.6 }, { x: centre.x + 3.4, y: centre.y - 2.6 },
  ].map(open).filter(point => dist(point, spawn) >= 2.5);
  // Queue on the garden-facing side of the cart (east for a west-lawn
  // cart, west for an east-lawn one), falling back to its south side.
  const cartPoint = cart
    ? open(cart.x + (cart.w || 1) / 2 < width / 2
      ? { x: cart.x + (cart.w || 1) + 1.0, y: cart.y + (cart.h || 1) / 2 }
      : { x: cart.x - 1.0, y: cart.y + (cart.h || 1) / 2 })
    : open({ x: width * 0.24, y: height * 0.34 });
  const spots = { props, seats, fountain, cart, spawn, width, height, strollPoints, chatAnchors, cartPoint };
  spotsCache = { props, length: props.length, spots };
  return spots;
}

type Visit = NonNullable<Actor['weekendGarden']>;

function visitActive(actor: Actor, now: number): boolean {
  const visit = actor.weekendGarden;
  return !!visit && !visit.done && visit.day === Math.floor(now / DAY) && visit.leaveAt > now;
}

/** Residents currently admitted to the garden (inside or travelling). */
export function activeGardenVisitors(state: WorldState, now = state.minutes): Actor[] {
  return Object.values(state.npcs).filter(actor => visitActive(actor, now));
}

/** Free bench reservations left behind by interrupted/expired visits. */
export function cleanupGardenSeats(state: WorldState, now = state.minutes): void {
  for (const actor of Object.values(state.npcs)) {
    if (actor.seatedAt?.zone !== RAJWADA_GARDEN_ID) continue;
    const visit = actor.weekendGarden;
    const legit = visitActive(actor, now) && visit!.mode === 'sit'
      && visit!.seatPropId === actor.seatedAt.propId && visit!.seatSlot === actor.seatedAt.slot;
    // Weekday bench-rest reservations (garden-rest.ts) are not stale
    // weekend seats; their own cleanup releases them when preempted.
    const weekdayRest = /Resting on a (bench|sofa|armchair) in the Rajwada gardens/.test(actor.activity);
    if (!legit && !weekdayRest && /Rajwada Garden/.test(actor.activity)) delete actor.seatedAt;
  }
}

function endVisit(actor: Actor): void {
  const visit = actor.weekendGarden;
  if (visit) { visit.done = true; delete visit.seatPropId; delete visit.seatSlot; }
  if (actor.seatedAt?.zone === RAJWADA_GARDEN_ID && /Rajwada Garden/.test(actor.activity)) {
    delete actor.seatedAt;
  }
}

/**
 * Buy one chaat-cart snack: pays the cart (business revenue recorded
 * against `rajwada` through the transaction hook, which also credits
 * the till), pays a present vendor a small commission out of the till,
 * and boosts hunger/social/energy/water. No debt: residents who cannot
 * comfortably afford it simply skip the snack.
 */
export function buyGardenChaat(state: WorldState, actor: Actor, pay: GardenPay, reserve = 50): boolean {
  if (actor.zone !== RAJWADA_GARDEN_ID) return false;
  if (npcPurchaseFunds(state, actor) < GARDEN_CHAAT_PRICE + reserve) return false;
  pay(actor, -GARDEN_CHAAT_PRICE, 'Rajwada chaat cart snack', undefined, RAJWADA_GARDEN_ID);
  actor.needs.hunger = clampNeed(actor.needs.hunger + 22);
  actor.needs.social = clampNeed(actor.needs.social + 8);
  actor.needs.energy = clampNeed(actor.needs.energy + 6);
  actor.needs.water = clampNeed(actor.needs.water + 5);
  const vendor = Object.values(state.npcs).find(other => other.id !== actor.id
    && other.workplace === RAJWADA_GARDEN_ID && other.zone === RAJWADA_GARDEN_ID
    && other.jailUntil <= state.minutes && other.hospitalUntil <= state.minutes);
  if (vendor) {
    pay(vendor, GARDEN_CHAAT_COMMISSION, 'Rajwada chaat cart commission', 'commission');
    const stock = state.stock?.[RAJWADA_GARDEN_ID];
    if (stock && Number.isFinite(stock.cash)) stock.cash = Math.max(0, stock.cash - GARDEN_CHAAT_COMMISSION);
    if (/chaat|vendor|stall|cart/i.test(vendor.job)) vendor.activity = 'Serving chaat at Rajwada Garden';
  }
  return true;
}

const MEAL_WINDOWS = [[540, 780], [720, 900], [1020, 1260]] as const;
/** A restaurant meal is due; let the meal routine claim them first. */
function mealDue(actor: Actor, now: number): boolean {
  const day = Math.floor(now / DAY), minute = now - day * DAY;
  return MEAL_WINDOWS.some(([start, end], slot) =>
    minute >= start && minute < end && (actor.lastMeal ?? -1) < day * 3 + slot);
}

function admissionBlocked(state: WorldState, actor: Actor, now: number, opts: GardenThinkOptions): boolean {
  const day = Math.floor(now / DAY), minute = now - day * DAY;
  const plan = gardenVisitPlan(actor, day);
  if (!plan.wants || minute < plan.slotMinute || minute >= 1200) return true; // latest arrival 20:00
  if (actor.weekendGarden?.day === day) return true; // one visit per day
  if (actor.gangResident || actor.workplace === RAJWADA_GARDEN_ID) return true;
  if (actor.vehicle || actor.taxiRideId || actor.ridingVehicleId || actor.following
    || actor.leisure || actor.urgentNeed || actor.medicalIncidentId) return true;
  if (actor.jailUntil > now || actor.hospitalUntil > now || actor.needs.health <= 25) return true;
  if (actor.needs.energy < 25 || actor.needs.water < 20 || actor.needs.hygiene < 15) return true;
  if (opts.dutySoon || opts.restSoon) return true;
  if (opts.nextShiftStart !== undefined && opts.nextShiftStart - now < 75) return true;
  // A due meal only defers residents who actually need it soon; the
  // chaat snack covers the rest and they eat after the visit. (Deferring
  // everyone emptied the garden all morning: meal windows run 09:00-15:00.)
  if (actor.zone !== RAJWADA_GARDEN_ID && actor.needs.hunger < 35 && mealDue(actor, now)) return true;
  const visitors = activeGardenVisitors(state, now);
  if (visitors.length >= GARDEN_MAX_VISITORS) return true;
  // Doorway throttle + no admission while the entrance itself is crowded.
  if (visitors.filter(v => now - v.weekendGarden!.admittedAt < 10).length >= GARDEN_ADMISSIONS_PER_10_MIN) return true;
  const spots = gardenSpots(state);
  const atDoor = Object.values(state.npcs).filter(other =>
    other.zone === RAJWADA_GARDEN_ID && dist(other, spots.spawn) < 2.5).length;
  if (actor.zone !== RAJWADA_GARDEN_ID && atDoor >= 4) return true;
  return false;
}

const MODE_SEQUENCE: GardenMode[] = ['stroll', 'sit', 'fountain', 'chat', 'snack', 'stroll', 'chat', 'sit', 'fountain', 'chat'];

function activityFor(visit: Visit): string {
  switch (visit.mode) {
    case 'sit': return 'Sitting on a bench at Rajwada Garden';
    case 'fountain': return 'Gathering by the Rajwada fountain';
    case 'chat': return 'Chatting with neighbours at Rajwada Garden';
    case 'snack': return visit.snackDone ? 'Eating chaat at Rajwada Garden' : 'Buying chaat at Rajwada Garden';
    default: return 'Strolling in Rajwada Courtyard Garden';
  }
}

/** Pick the next garden activity and its (layout-resilient) point. */
function chooseMode(state: WorldState, actor: Actor, visit: Visit, now: number): void {
  const spots = gardenSpots(state);
  const hash = gardenHash(actor.id, visit.day);
  const actors = [...Object.values(state.npcs), ...Object.values(state.players)];
  // Release the previous bench before choosing again.
  if (actor.seatedAt?.zone === RAJWADA_GARDEN_ID) delete actor.seatedAt;
  delete visit.seatPropId; delete visit.seatSlot; delete visit.facing; delete visit.group;
  visit.boosted = false;
  visit.until = Math.min(visit.leaveAt, now + 25 + ((hash >>> (visit.step % 16)) % 20));

  const stroll = () => {
    visit.mode = 'stroll';
    const points = spots.strollPoints;
    let point = points[(hash + visit.step * 3) % points.length];
    if (actor.zone === RAJWADA_GARDEN_ID && dist(actor, point) < 1.5 && points.length > 1) {
      point = points[(hash + visit.step * 3 + 1) % points.length];
    }
    visit.x = point.x; visit.y = point.y;
  };
  const fountain = () => {
    if (!spots.fountain) { stroll(); return; }
    visit.mode = 'fountain';
    const f = spots.fountain;
    const centre = { x: f.x + (f.w || 1) / 2, y: f.y + (f.h || 1) / 2 };
    const radius = Math.max(f.w || 1, f.h || 1) / 2 + 1.9;
    const angle = ((hash % 8) + visit.step) * Math.PI / 4;
    const point = standAt(RAJWADA_GARDEN_ID,
      { x: centre.x + Math.cos(angle) * radius, y: centre.y + Math.sin(angle) * radius }, spots.props);
    visit.x = point.x; visit.y = point.y;
  };
  const chat = () => {
    const anchors = spots.chatAnchors.length ? spots.chatAnchors : spots.strollPoints;
    // Small groups only: at most four chatting at one anchor.
    for (let tries = 0; tries < anchors.length; tries++) {
      const group = (hash + visit.step + tries) % anchors.length;
      const groupSize = activeGardenVisitors(state, now).filter(other => other.id !== actor.id
        && other.weekendGarden!.mode === 'chat' && other.weekendGarden!.group === group).length;
      if (groupSize >= 4) continue;
      visit.mode = 'chat'; visit.group = group;
      const anchor = anchors[group];
      const angle = (hash % 6) * Math.PI / 3;
      const point = standAt(RAJWADA_GARDEN_ID,
        { x: anchor.x + Math.cos(angle) * 0.85, y: anchor.y + Math.sin(angle) * 0.85 }, spots.props);
      visit.x = point.x; visit.y = point.y;
      return;
    }
    stroll();
  };
  const sit = () => {
    const from = actor.zone === RAJWADA_GARDEN_ID ? actor : spots.spawn;
    const ordered = [...spots.seats].sort((a, b) =>
      ((gardenHash(a.id, visit.day + visit.step) % 97) - (gardenHash(b.id, visit.day + visit.step) % 97)));
    for (const prop of ordered) {
      const slot = freeSeatSlot(actors, RAJWADA_GARDEN_ID, prop, spots.props, from, actor.id);
      if (!slot) continue;
      visit.mode = 'sit'; visit.seatPropId = prop.id; visit.seatSlot = slot.slot;
      visit.facing = slot.facing; visit.x = slot.point.x; visit.y = slot.point.y;
      // Existing seating reservation: nobody else takes this cushion.
      actor.seatedAt = { zone: RAJWADA_GARDEN_ID, propId: prop.id, slot: slot.slot,
        x: slot.point.x, y: slot.point.y, facing: slot.facing, since: now };
      return;
    }
    fountain();
  };
  const snack = () => {
    if (visit.snackDone || actor.needs.hunger > 88
      || npcPurchaseFunds(state, actor) < GARDEN_CHAAT_PRICE + 50) { chat(); return; }
    visit.mode = 'snack';
    const lane = (hash % 3) - 1;
    // Spread the queue along the cart front instead of stacking.
    const sideQueue = spots.cart && Math.abs(spots.cartPoint.x - (spots.cart.x + (spots.cart.w || 1) / 2)) > (spots.cart.w || 1) / 2;
    const point = standAt(RAJWADA_GARDEN_ID, sideQueue
      ? { x: spots.cartPoint.x, y: spots.cartPoint.y + lane * 1.1 }
      : { x: spots.cartPoint.x + lane * 0.9, y: spots.cartPoint.y }, spots.props);
    visit.x = point.x; visit.y = point.y;
  };

  const wanted = MODE_SEQUENCE[(hash % 4 + visit.step) % MODE_SEQUENCE.length];
  ({ stroll, sit, fountain, chat, snack })[wanted]();
}

/**
 * Weekend garden routine for one NPC. Returns true when it owns the
 * resident's goal. Call after urgent needs / social plans / dates and
 * before home-activity/nightlife routines; duty/rest/shift facts come
 * from the caller when available so they match the sim exactly.
 */
export function weekendGardenThink(state: WorldState, actor: Actor,
  goal: GardenGoal, pay: GardenPay, opts: GardenThinkOptions = {}): boolean {
  const now = state.minutes, day = Math.floor(now / DAY);
  const dutySoon = opts.dutySoon ?? onShift(actor, now, -1, 40);
  const restSoon = opts.restSoon ?? (npcRestWindow(actor, now) || npcRestWindow(actor, now + 45));
  const nextShiftStart = opts.nextShiftStart ?? nextShift(actor, now)?.start;
  const resolved = { dutySoon, restSoon, nextShiftStart };

  if (!isWeekendGardenTime(now)) {
    if (actor.weekendGarden && !actor.weekendGarden.done) endVisit(actor);
    return false;
  }
  if (actor.weekendGarden || actor.seatedAt?.zone === RAJWADA_GARDEN_ID) {
    cleanupGardenSeats(state, now);
  }

  let visit = actor.weekendGarden;
  if (visit && visit.day !== day) { delete actor.weekendGarden; visit = undefined; }

  if (!visit || visit.done) {
    if (visit?.done) return false;
    if (admissionBlocked(state, actor, now, resolved)) return false;
    const plan = gardenVisitPlan(actor, day);
    const leaveAt = Math.min(day * DAY + GARDEN_END_MINUTE, now + plan.duration,
      nextShiftStart !== undefined ? nextShiftStart - 45 : Infinity);
    if (leaveAt - now < 60) return false;
    visit = actor.weekendGarden = { day, admittedAt: now, leaveAt, until: now, step: 0,
      mode: 'stroll', x: actor.x, y: actor.y };
    chooseMode(state, actor, visit, now);
  }

  // Leave by evening, work or sleep; emergencies own the resident.
  const mustLeave = now >= visit.leaveAt || dutySoon || restSoon
    || actor.urgentNeed || actor.jailUntil > now || actor.hospitalUntil > now
    || actor.needs.health <= 25 || actor.vehicle || actor.taxiRideId
    || actor.ridingVehicleId || actor.following || actor.leisure;
  if (mustLeave) {
    const evening = now >= visit.leaveAt && !dutySoon && !restSoon && !actor.urgentNeed;
    endVisit(actor);
    if (evening && actor.zone === RAJWADA_GARDEN_ID) {
      const home = building(actor.home);
      if (home) { goal(actor, actor.home, home.interior.spawn, 'Heading home from Rajwada Garden'); return true; }
    }
    return false;
  }

  const point = { x: visit.x, y: visit.y };
  const arrived = actor.zone === RAJWADA_GARDEN_ID && dist(actor, point) < 1.3;

  // Rotate activities, but let travel finish first (bounded grace).
  if (now >= visit.until && (arrived || now >= visit.until + 20 || actor.zone === RAJWADA_GARDEN_ID && dist(actor, point) < 2.5)) {
    visit.step++;
    chooseMode(state, actor, visit, now);
  } else if (now >= visit.until) {
    visit.until = now + 10; // still travelling in; check again shortly
  }

  // Arrival effects, once per activity session.
  if (actor.zone === RAJWADA_GARDEN_ID) {
    if (visit.mode === 'sit' && dist(actor, point) < 1.3) {
      actor.x = visit.x; actor.y = visit.y;
      if (visit.facing) actor.facing = visit.facing;
      if (!visit.boosted) {
        visit.boosted = true;
        actor.needs.social = clampNeed(actor.needs.social + 4);
        actor.needs.energy = clampNeed(actor.needs.energy + 3);
      }
    } else if ((visit.mode === 'chat' || visit.mode === 'fountain') && !visit.boosted) {
      const neighbour = activeGardenVisitors(state, now).find(other => other.id !== actor.id
        && other.zone === RAJWADA_GARDEN_ID && dist(actor, other) < 3.5);
      if (neighbour) {
        visit.boosted = true;
        boostSocial(actor, neighbour, 6);
        actor.facing = Math.abs(neighbour.x - actor.x) > Math.abs(neighbour.y - actor.y)
          ? (neighbour.x > actor.x ? 'right' : 'left') : (neighbour.y > actor.y ? 'down' : 'up');
      }
    } else if (visit.mode === 'snack' && !visit.snackDone && dist(actor, point) < 1.8) {
      visit.snackDone = true;
      buyGardenChaat(state, actor, pay);
    }
  }

  goal(actor, RAJWADA_GARDEN_ID, { x: visit.x, y: visit.y }, activityFor(visit));
  return true;
}
