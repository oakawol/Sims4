import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import { createState } from '../shared/world';
import { assignedBed, sleepingBed } from '../shared/beds';
import { Simulation } from '../shared/sim';
import { npcRestWindow, npcSleepPeriod } from '../shared/sleep-schedule';
import { onShift } from '../shared/work';

const DAY = 1440;
function actor(values: Partial<Actor> = {}): Actor {
  return { ...structuredClone(createState().npcs.rahul), id: 'sleep-tester', workdays: 7, npcRoster: undefined, ...values };
}
function advance(sim: Simulation, minutes: number) {
  while (minutes > 0) { const step = Math.min(minutes, 30); sim.tick(step); minutes -= step; }
}
function eveningTown() {
  const sim = new Simulation(); sim.addPlayer('observer', 'Observer', 'male');
  sim.state.eventsEnabled = false; sim.state.minutes = 1260;
  return sim;
}

describe('day and night resident routines', () => {
  it('stagger bedtimes while retaining eight hours of scheduled sleep across midnight', () => {
    const state = createState();
    const residents = Object.values(state.npcs).filter(n => n.shift?.[0] === 540);
    const periods = residents.map(n => npcSleepPeriod({ ...n, workdays: 7, npcRoster: undefined }, 0));
    expect(new Set(periods.map(p => p.bedtime)).size).toBeGreaterThan(1);
    for (let i = 0; i < residents.length; i++) {
      const resident = { ...residents[i], workdays: 7, npcRoster: undefined }, period = periods[i];
      expect(period.bedtime).toBeGreaterThanOrEqual(22 * 60);
      expect(period.bedtime).toBeLessThan(23 * 60);
      expect(period.wakeAt - period.bedtime).toBe(8 * 60);
      expect(npcRestWindow(resident, period.bedtime)).toBe(true);
      expect(npcRestWindow(resident, DAY + 180)).toBe(true);
      expect(npcRestWindow(resident, period.wakeAt)).toBe(false);
      expect(npcSleepPeriod(resident, 0)).toEqual(period);
    }
  });

  it('wakes early shift workers before the commute and starts their rest early enough', () => {
    const resident = actor({ shift: [360, 960] }), period = npcSleepPeriod(resident, 0);
    expect(period.wakeAt).toBe(DAY + 320);
    expect(period.wakeAt - period.bedtime).toBeGreaterThanOrEqual(360);
    expect(npcRestWindow(resident, DAY + 319)).toBe(true);
    expect(npcRestWindow(resident, DAY + 320)).toBe(false);
  });

  it('lets the midnight restaurant closing staff sleep after work instead of waking them at 06:00', () => {
    const resident = actor({ shift: [840, 1440] }), period = npcSleepPeriod(resident, 0);
    expect(period.bedtime).toBeGreaterThanOrEqual(DAY + 20);
    expect(period.bedtime).toBeLessThanOrEqual(DAY + 40);
    expect(period.wakeAt - period.bedtime).toBeGreaterThanOrEqual(360);
    expect(npcRestWindow(resident, 1380)).toBe(false);
    expect(npcRestWindow(resident, DAY + 7 * 60)).toBe(true);
    expect(npcRestWindow(resident, DAY + 10 * 60)).toBe(false);
  });

  it('keeps overnight staff awake on shift and gives them a daytime sleep block', () => {
    const resident = actor({ shift: [1320, 1800] }), period = npcSleepPeriod(resident, 0);
    expect(period.bedtime).toBeGreaterThanOrEqual(DAY + 380);
    expect(period.bedtime).toBeLessThanOrEqual(DAY + 400);
    expect(npcRestWindow(resident, DAY + 180)).toBe(false);
    expect(npcRestWindow(resident, DAY + 7 * 60)).toBe(true);
    expect(npcRestWindow(resident, DAY + 13 * 60)).toBe(true);
    expect(npcRestWindow(resident, DAY + 16 * 60)).toBe(false);
  });

  it('does not shorten sleep for a shift that falls on a real day off', () => {
    const resident = actor({ shift: [360, 960], workdays: 5 });
    expect(npcSleepPeriod(resident, 3).wakeAt).toBe(4 * DAY + 320);
    const weekend = npcSleepPeriod(resident, 4);
    expect(weekend.wakeAt).toBeGreaterThanOrEqual(5 * DAY + 360);
    expect(weekend.wakeAt - weekend.bedtime).toBeGreaterThanOrEqual(360);
  });

  it('physically puts nighttime residents into separate assigned household beds while night staff work', () => {
    const sim = eveningTown();
    advance(sim, 300); // 02:00: late commuters and real dinner orders may still be finishing.
    const residents = Object.values(sim.state.npcs);
    for (const [index, resident] of residents.entries()) {
      if (onShift(resident, sim.state.minutes, index) || resident.activity === 'Sleeping') continue;
      const dinner = sim.state.foodOrders?.find(order => order.customerId === resident.id && ['queued', 'preparing', 'delivering'].includes(order.status));
      if (dinner) {
        expect(resident.activity, resident.id).toBe('Waiting for a restaurant meal delivery');
        expect(resident.zone, resident.id).toBe(resident.home);
      } else {
        expect(resident.activity, resident.id).toBe('Walking · Sleeping');
        expect(resident.targetZone, resident.id).toBe(resident.home);
      }
    }
    advance(sim, 120); // 04:00: every off-duty resident has reached their bed.
    const sleepers = residents.filter(n => n.activity === 'Sleeping');
    const workingOvernight = residents.filter((resident,index)=>onShift(resident,sim.state.minutes,index));
    expect(sleepers.length).toBe(residents.length - workingOvernight.length);
    const beds = new Set<string>();
    for (const resident of sleepers) {
      expect(resident.zone, resident.id).toBe(resident.home);
      const bed = sleepingBed(resident, sim.state.furniture[resident.home], residents);
      expect(bed, resident.id).toBeDefined();
      expect(assignedBed(resident, sim.state.furniture[resident.home], residents)?.id).toBe(bed!.id);
      const key = resident.home + ':' + bed!.id;
      expect(beds.has(key), key).toBe(false); beds.add(key);
    }
    for (const id of ['arjun', 'pooja', 'meena', 'simran', 'geeta', 'imtiyaz']) {
      expect(sim.state.npcs[id].activity).not.toBe('Sleeping');
    }
  });

  it('wakes day staff for their shift and sends overnight staff home to real beds after dawn', () => {
    const sim = eveningTown();
    advance(sim, 11 * 60); // 08:00 next morning.
    const residents = Object.values(sim.state.npcs);
    for (const id of ['sunita', 'priya', 'rajesh', 'imran', 'suresh']) {
      expect(sim.state.npcs[id].activity, id).not.toBe('Sleeping');
    }
    for (const id of ['arjun', 'pooja', 'meena', 'simran', 'geeta', 'imtiyaz']) {
      const resident = sim.state.npcs[id];
      expect(resident.activity, id).toBe('Sleeping');
      expect(resident.zone, id).toBe(resident.home);
      expect(sleepingBed(resident, sim.state.furniture[resident.home], residents), id).toBeDefined();
    }
  });
});
