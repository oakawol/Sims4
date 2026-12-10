import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import { building, createState } from '../shared/world';
import { Simulation } from '../shared/sim';
import { onShift } from '../shared/work';
import { npcRestWindow, npcSleepPeriod } from '../shared/sleep-schedule';
import { assignedBed, bedFoot, sleepingBed } from '../shared/beds';

const DAY = 1440;
function resident(values: Partial<Actor> = {}): Actor {
  return { ...structuredClone(createState().npcs.rahul), ...values };
}
function unemployedTown(at: number) {
  const state = createState();
  state.minutes = at;
  state.eventsEnabled = false;
  Object.assign(state.npcs.rahul, { job: 'Unemployed', workplace: '', salary: 0, workdays: 0 });
  delete state.npcs.rahul.shift;
  const sim = new Simulation(state);
  sim.addPlayer('observer', 'Observer', 'male');
  return sim;
}

describe('unemployed resident routines', () => {
  it('never invents a shift for unemployed residents, missing workplaces or zero workdays', () => {
    const residents = [
      resident({ job: 'Unemployed', workplace: '', shift: undefined, workdays: 0 }),
      resident({ job: 'Unemployed', workplace: 'office', shift: [1320, 1800], workdays: 7 }),
      resident({ workplace: '', shift: [540, 1020] }),
      resident({ workdays: 0 }),
    ];
    for (const actor of residents) for (let minute = 0; minute < 7 * DAY; minute += 30) {
      expect(onShift(actor, minute, 1), actor.job).toBe(false);
      expect(onShift(actor, minute, 1, 40), actor.job).toBe(false);
    }
  });

  it('retains employed day, overnight and staggered day-off schedules', () => {
    const worker = resident({ shift: [540, 1020], workdays: 6, npcRoster: undefined });
    expect(onShift(worker, 540, 1)).toBe(true);
    expect(onShift(worker, 500, 1, 40)).toBe(true);
    expect(onShift(worker, 1020, 1)).toBe(false);
    expect(onShift(worker, DAY + 600, 1)).toBe(false);
    expect(onShift(worker, 2 * DAY + 600, 1)).toBe(true);
    const night = resident({ shift: [1320, 1800], workdays: 6, npcRoster: undefined });
    expect(onShift(night, 1380, 1)).toBe(true);
    expect(onShift(night, DAY + 120, 1)).toBe(true);
    expect(onShift(night, DAY + 360, 1)).toBe(false);
    expect(onShift(night, DAY + 1380, 1)).toBe(false);
  });

  it('gives unemployed residents eight hours of normal nighttime rest even with a stale night shift', () => {
    const actor = resident({ job: 'Unemployed', workplace: '', shift: [1320, 1800], workdays: 0 });
    const period = npcSleepPeriod(actor, 0, 1);
    expect(period.bedtime).toBeGreaterThanOrEqual(1320);
    expect(period.bedtime).toBeLessThan(1380);
    expect(period.wakeAt - period.bedtime).toBe(480);
    expect(npcRestWindow(actor, DAY + 120, 1)).toBe(true);
    expect(npcRestWindow(actor, DAY + 600, 1)).toBe(false);
  });

  it('spends daytime in real town locations without wages, completed work or an empty workplace journey', () => {
    const sim = unemployedTown(850), actor = sim.state.npcs.rahul;
    actor.lastMeal = Math.floor(sim.state.minutes / DAY) * 3 + 1;
    for (let elapsed = 0; elapsed < 270; elapsed += 15) {
      sim.tick(15);
      expect(actor.zone === 'town' || !!building(actor.zone)).toBe(true);
      expect(actor.targetZone).not.toBe('');
      expect(actor.activity).not.toMatch(/Serving customers|Coding at laptop|Reviewing project tasks/);
    }
    expect(actor.inventory.completedOrders || 0).toBe(0);
    expect(actor.lastPaidDay).toBe(-1);
    expect(sim.state.ledger.filter(entry => entry.actor === actor.id && entry.reason === 'Daily wages')).toHaveLength(0);
  });

  it('sleeps in an assigned household bed at night and wakes for daytime without a job', () => {
    const sim = unemployedTown(1440 + 120), actor = sim.state.npcs.rahul;
    const actors = [...Object.values(sim.state.npcs), ...Object.values(sim.state.players)];
    const bed = assignedBed(actor, sim.state.furniture[actor.home], actors)!;
    Object.assign(actor, { zone: actor.home, ...bedFoot(bed) });
    sim.tick(3);
    expect(actor.activity).toBe('Sleeping');
    expect(sleepingBed(actor, sim.state.furniture[actor.home], actors)?.id).toBe(bed.id);
    sim.state.minutes = 1440 + 600;
    actor.lastMeal = Math.floor(sim.state.minutes / DAY) * 3;
    sim.tick(3);
    expect(actor.activity).not.toBe('Sleeping');
    expect(actor.zone === 'town' || !!building(actor.zone)).toBe(true);
    expect(onShift(actor, sim.state.minutes)).toBe(false);
  });
});
