import { describe, expect, it } from 'vitest';
import { createState } from '../shared/world';
import { Simulation } from '../shared/sim';
import { onShift, nextShift } from '../shared/work';
import { npcRestWindow } from '../shared/sleep-schedule';
import { isOpen } from '../shared/pathfinding';
import {
  activeGardenVisitors, buyGardenChaat, gardenSpots, gardenVisitPlan,
  GARDEN_CHAAT_PRICE, GARDEN_MAX_VISITORS, isWeekendGardenTime,
  weekdayIndex, weekendGardenThink, type GardenPay,
} from '../shared/weekend-garden';
import type { Actor, Point, WorldState } from '../shared/types';

const SAT = 5, SUN = 6, FRI = 4; // Monday-first: Mon=0 … Sat=5, Sun=6
const at = (day: number, minute: number) => day * 1440 + minute;

function ready(actor: Actor, day: number) {
  actor.needs = { hunger: 60, water: 90, energy: 90, hygiene: 90, health: 95, social: 50 };
  actor.cash = 2000; actor.bank = 2000;
  actor.jailUntil = 0; actor.hospitalUntil = 0;
  actor.lastMeal = day * 3 + 2;
  delete actor.leisure; delete actor.urgentNeed; delete actor.following;
  delete actor.vehicle; delete actor.taxiRideId; delete actor.weekendGarden;
  delete actor.seatedAt;
  actor.zone = actor.home; actor.x = 12; actor.y = 16;
  actor.activity = 'Relaxing at home';
  return actor;
}

/** An off-shift resident who wants a garden visit by `minute` that day. */
function candidate(state: WorldState, day: number, minute: number): Actor {
  const now = at(day, minute);
  const found = Object.values(state.npcs).sort((a, b) => a.id.localeCompare(b.id)).find(actor => {
    const plan = gardenVisitPlan(actor, day);
    if (!plan.wants || plan.slotMinute > minute) return false;
    if (actor.gangResident || actor.workplace === 'rajwada') return false;
    if (['Taxi driver'].includes(actor.job)) return false;
    if (onShift(actor, now, -1, 40) || npcRestWindow(actor, now)) return false;
    const next = nextShift(actor, now);
    return !next || next.start - now >= 120;
  });
  expect(found, `garden candidate on day ${day}`).toBeTruthy();
  return ready(found!, day);
}

function recorder() {
  const goals: { zone: string; point: Point; activity: string }[] = [];
  const payments: { actor: string; amount: number; reason: string; businessId?: string }[] = [];
  const goal = (_a: Actor, zone: string, point: Point, activity: string) =>
    goals.push({ zone, point, activity });
  const pay: GardenPay = (actor, amount, reason, _kind, businessId) =>
    payments.push({ actor: actor.id, amount, reason, businessId });
  return { goals, payments, goal, pay };
}

describe('weekend Rajwada Garden hangouts', () => {
  it('matches the Monday-first HUD weekday and the 08:00-21:30 window', () => {
    expect(weekdayIndex(at(0, 600))).toBe(0); // Monday
    expect(weekdayIndex(at(FRI, 600))).toBe(4);
    expect(weekdayIndex(at(SAT, 600))).toBe(5);
    expect(weekdayIndex(at(SUN, 600))).toBe(6);
    expect(weekdayIndex(at(7, 600))).toBe(0); // next Monday
    expect(isWeekendGardenTime(at(SAT, 479))).toBe(false);
    expect(isWeekendGardenTime(at(SAT, 480))).toBe(true);
    expect(isWeekendGardenTime(at(SUN, 1289))).toBe(true);
    expect(isWeekendGardenTime(at(SUN, 1290))).toBe(false);
    expect(isWeekendGardenTime(at(FRI, 600))).toBe(false);
  });

  it('routes off-shift residents to rajwada on Saturday and Sunday', () => {
    for (const day of [SAT, SUN]) {
      const state = createState();
      state.minutes = at(day, 600);
      const actor = candidate(state, day, 600);
      const { goals, goal, pay } = recorder();
      expect(weekendGardenThink(state, actor, goal, pay)).toBe(true);
      expect(actor.weekendGarden!.day).toBe(day);
      expect(actor.weekendGarden!.done).toBeFalsy();
      expect(actor.weekendGarden!.leaveAt).toBeLessThanOrEqual(at(day, 1290));
      expect(goals.at(-1)!.zone).toBe('rajwada');
      expect(goals.at(-1)!.activity).toMatch(/Rajwada/);
    }
  });

  it('leaves weekday behaviour unchanged (no bias, no visit)', () => {
    const state = createState();
    state.minutes = at(FRI, 600);
    const actor = candidate(state, SAT, 600); // would visit on Saturday
    ready(actor, FRI);
    const { goals, goal, pay } = recorder();
    expect(weekendGardenThink(state, actor, goal, pay)).toBe(false);
    expect(actor.weekendGarden).toBeUndefined();
    expect(goals).toHaveLength(0);
  });

  it('only admits off-shift, rested residents with time before work', () => {
    const state = createState();
    state.minutes = at(SAT, 600);
    const { goal, pay } = recorder();
    for (const opts of [
      { dutySoon: true },
      { restSoon: true },
      { nextShiftStart: state.minutes + 30 },
    ]) {
      const actor = candidate(state, SAT, 600);
      expect(weekendGardenThink(state, actor, goal, pay, opts)).toBe(false);
      expect(actor.weekendGarden).toBeUndefined();
    }
    // Gang residents keep to their base by day; garden staff are working.
    const gang = candidate(state, SAT, 600);
    gang.gangResident = { gang: 'malwa', duty: 'lab' };
    expect(weekendGardenThink(state, gang, goal, pay,
      { dutySoon: false, restSoon: false })).toBe(false);
  });

  it('staggers arrivals by slot and caps the crowd and doorway', () => {
    const state = createState();
    state.minutes = at(SAT, 600);
    const plans = Object.values(state.npcs).map(a => gardenVisitPlan(a, SAT));
    const wanting = plans.filter(p => p.wants);
    expect(wanting.length).toBeGreaterThan(30);
    expect(wanting.length).toBeLessThan(plans.length); // not everybody
    expect(Math.min(...wanting.map(p => p.slotMinute))).toBeGreaterThanOrEqual(480);
    expect(Math.max(...wanting.map(p => p.slotMinute))).toBeLessThan(1020);
    expect(new Set(wanting.map(p => p.slotMinute)).size).toBeGreaterThan(20);

    const { goal, pay } = recorder();
    // Before their slot, even a keen resident is not pulled in early.
    const early = Object.values(state.npcs).find(a => {
      const plan = gardenVisitPlan(a, SAT);
      return plan.wants && plan.slotMinute > 700 && !a.gangResident;
    })!;
    ready(early, SAT);
    expect(weekendGardenThink(state, early, goal, pay,
      { dutySoon: false, restSoon: false })).toBe(false);

    // Crowd cap: 16 already admitted, nobody else joins.
    const actor = candidate(state, SAT, 600);
    const others = Object.values(state.npcs).filter(a => a.id !== actor.id);
    others.slice(0, GARDEN_MAX_VISITORS).forEach(other => {
      other.weekendGarden = { day: SAT, admittedAt: state.minutes - 30,
        leaveAt: state.minutes + 120, until: state.minutes + 30, step: 0,
        mode: 'stroll', x: 12, y: 9 };
    });
    expect(activeGardenVisitors(state)).toHaveLength(GARDEN_MAX_VISITORS);
    expect(weekendGardenThink(state, actor, goal, pay)).toBe(false);
    expect(actor.weekendGarden).toBeUndefined();

    // Doorway throttle: three admissions in the last 10 minutes pause more.
    others.forEach(other => delete other.weekendGarden);
    others.slice(0, 3).forEach(other => {
      other.weekendGarden = { day: SAT, admittedAt: state.minutes - 5,
        leaveAt: state.minutes + 120, until: state.minutes + 30, step: 0,
        mode: 'stroll', x: 12, y: 9 };
    });
    expect(weekendGardenThink(state, actor, goal, pay)).toBe(false);
    state.minutes += 11; // throttle window passes
    expect(weekendGardenThink(state, actor, goal, pay)).toBe(true);
  });

  it('discovers seats, fountain and cart from the live layout defensively', () => {
    const state = createState();
    const spots = gardenSpots(state);
    expect(spots.seats.length).toBeGreaterThan(0);
    expect(spots.strollPoints.length).toBeGreaterThan(3);
    for (const point of [...spots.strollPoints, spots.cartPoint]) {
      expect(isOpen('rajwada', point.x, point.y, spots.props)).toBe(true);
      expect(Math.hypot(point.x - spots.spawn.x, point.y - spots.spawn.y)).toBeGreaterThan(2);
    }
    // A stripped layout still yields usable points instead of crashing.
    state.furniture.rajwada = [];
    const bare = gardenSpots(state);
    expect(bare.seats).toHaveLength(0);
    expect(bare.strollPoints.length).toBeGreaterThan(0);
    expect(bare.cartPoint).toBeTruthy();
  });

  it('rotates stroll/sit/fountain/chat/snack, reserving a real seat', () => {
    const state = createState();
    state.minutes = at(SAT, 600);
    const actor = candidate(state, SAT, 600);
    const { goals, payments, goal, pay } = recorder();
    expect(weekendGardenThink(state, actor, goal, pay)).toBe(true);
    const modes = new Set<string>();
    for (let i = 0; i < 14 && modes.size < 5; i++) {
      const visit = actor.weekendGarden!;
      actor.zone = 'rajwada'; actor.x = visit.x; actor.y = visit.y;
      visit.until = state.minutes + 30;
      expect(weekendGardenThink(state, actor, goal, pay)).toBe(true);
      modes.add(visit.mode);
      if (visit.mode === 'sit') {
        expect(actor.seatedAt).toMatchObject({ zone: 'rajwada', propId: visit.seatPropId, slot: visit.seatSlot });
        expect(actor.x).toBeCloseTo(visit.x);
        expect(actor.y).toBeCloseTo(visit.y);
      }
      visit.until = state.minutes; // rotate on the next think
      expect(weekendGardenThink(state, actor, goal, pay)).toBe(true);
    }
    expect(modes).toEqual(new Set(['stroll', 'sit', 'fountain', 'chat', 'snack']));
    expect(actor.weekendGarden!.snackDone).toBe(true);
    expect(payments.some(p => p.amount === -GARDEN_CHAAT_PRICE && p.businessId === 'rajwada')).toBe(true);
    expect(goals.every(g => g.zone === 'rajwada')).toBe(true);
  });

  it('chaat purchase pays the cart/vendor and boosts needs, never on debt', () => {
    const state = createState();
    state.minutes = at(SAT, 700);
    const actor = candidate(state, SAT, 600);
    const spots = gardenSpots(state);
    actor.zone = 'rajwada'; actor.x = spots.cartPoint.x; actor.y = spots.cartPoint.y;
    const vendor = Object.values(state.npcs).find(a => a.id !== actor.id && !a.gangResident)!;
    Object.assign(vendor, { job: 'Chaat vendor', workplace: 'rajwada', zone: 'rajwada', x: spots.cartPoint.x - 2, y: spots.cartPoint.y });
    state.stock.rajwada = { cash: 100 };
    const { payments, pay } = recorder();
    const before = { ...actor.needs };
    expect(buyGardenChaat(state, actor, pay)).toBe(true);
    expect(payments).toContainEqual(expect.objectContaining(
      { actor: actor.id, amount: -GARDEN_CHAAT_PRICE, businessId: 'rajwada' }));
    expect(payments).toContainEqual(expect.objectContaining(
      { actor: vendor.id, amount: 5, reason: expect.stringMatching(/commission/) }));
    expect(actor.needs.hunger).toBe(before.hunger + 22);
    expect(actor.needs.social).toBe(before.social + 8);
    expect(actor.needs.energy).toBe(before.energy + 6);

    actor.cash = 60; actor.bank = 0; delete actor.jointAccountId;
    const count = payments.length;
    expect(buyGardenChaat(state, actor, pay)).toBe(false); // cannot comfortably afford
    actor.cash = 2000; actor.zone = actor.home;
    expect(buyGardenChaat(state, actor, pay)).toBe(false); // not at the cart
    expect(payments).toHaveLength(count);
  });

  it('sends visitors home by evening and frees their seat', () => {
    const state = createState();
    state.minutes = at(SAT, 1200);
    const actor = candidate(state, SAT, 600);
    actor.zone = 'rajwada'; actor.x = 8; actor.y = 9;
    actor.seatedAt = { zone: 'rajwada', propId: 'rajwada:bench', slot: 0, x: 8, y: 9, facing: 'down', since: state.minutes };
    actor.activity = 'Sitting on a bench at Rajwada Garden';
    actor.weekendGarden = { day: SAT, admittedAt: state.minutes - 120,
      leaveAt: state.minutes, until: state.minutes, step: 3, mode: 'sit',
      x: 8, y: 9, seatPropId: 'rajwada:bench', seatSlot: 0 };
    const { goals, goal, pay } = recorder();
    expect(weekendGardenThink(state, actor, goal, pay,
      { dutySoon: false, restSoon: false })).toBe(true);
    expect(actor.weekendGarden!.done).toBe(true);
    expect(actor.seatedAt).toBeUndefined();
    expect(goals.at(-1)).toMatchObject({ zone: actor.home, activity: expect.stringMatching(/Heading home/) });
    // And they do not drift back in the same day.
    expect(weekendGardenThink(state, actor, goal, pay,
      { dutySoon: false, restSoon: false })).toBe(false);
  });

  it('sim think routes a Saturday resident in and ignores Friday', () => {
    for (const [day, expected] of [[SAT, true], [FRI, false]] as const) {
      const sim = new Simulation(createState());
      sim.addPlayer('garden-player', 'Resident', 'male');
      sim.state.minutes = at(day, 600);
      const actor = candidate(sim.state, SAT, 600);
      ready(actor, day);
      actor.zone = 'town'; actor.x = 59; actor.y = 24; // outside Rajwada
      sim.tick(2);
      if (expected) {
        expect(actor.weekendGarden?.day).toBe(SAT);
        expect(actor.targetZone).toBe('rajwada');
      } else {
        expect(actor.weekendGarden).toBeUndefined();
      }
    }
  });
});
