import { describe, expect, it } from 'vitest';
import { MORNING_STEPS, morningWakeAt } from '../shared/morning-routine';
import { Simulation } from '../shared/sim';
import { createState } from '../shared/world';

const DAY = 1440;

function smallTown(at: number) {
  const sim = new Simulation();
  sim.addPlayer('observer', 'Observer', 'male');
  sim.state.eventsEnabled = false;
  sim.state.minutes = at;
  for (const id of Object.keys(sim.state.npcs)) {
    if (sim.state.npcs[id].home !== 'home_office') delete sim.state.npcs[id];
  }
  for (const npc of Object.values(sim.state.npcs)) {
    npc.needs.hygiene = 40;
    npc.lastMeal = 999;
  }
  return sim;
}

describe('NPC morning routine', () => {
  it('staggers wake-up across the 6-9am window by resident', () => {
    const residents = Object.values(createState().npcs).filter(n => n.shift?.[0] === 540);
    const wakes = residents.map(n => morningWakeAt(n, 1) - DAY);
    expect(new Set(wakes).size).toBeGreaterThan(3);
    for (const wake of wakes) {
      expect(wake).toBeGreaterThanOrEqual(300);
      expect(wake).toBeLessThanOrEqual(540);
    }
    expect(MORNING_STEPS.map(step => step.id)).toEqual(['toilet', 'brush', 'bath', 'dress', 'chai']);
  });

  it('runs toilet, brush, bath, dress and chai at home after waking and restores hygiene', () => {
    const sim = smallTown(DAY + 355);
    const rahul = sim.state.npcs.rahul;
    const seen: string[] = [];
    for (let i = 0; i < 24 && !rahul.morningRoutine?.done; i++) {
      sim.tick(5);
      if (seen.at(-1) !== rahul.activity) seen.push(rahul.activity);
      if (!rahul.morningRoutine?.done) expect(rahul.zone).toBe(rahul.home);
    }
    expect(rahul.morningRoutine?.done).toBe(true);
    const order = ['Using the toilet', 'Brushing teeth', 'Taking a bath', 'Getting dressed', 'Morning chai and breakfast'];
    const positions = order.map(label => seen.findIndex(activity => activity.includes(label)));
    expect(positions.every(position => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(rahul.needs.hygiene).toBeGreaterThan(85);
  });

  it('queues housemates for the one shared bathroom instead of stacking', () => {
    const sim = smallTown(DAY + 400);
    const housemates = Object.values(sim.state.npcs);
    expect(housemates.length).toBeGreaterThan(1);
    for (const npc of housemates) {
      npc.zone = npc.home;
      npc.activity = 'Standing';
      npc.morningRoutine = { day: 1, step: 0 };
    }
    sim.tick(2.2);
    const inBathroom = housemates.filter(n => /Using the toilet|Brushing teeth|Taking a bath/.test(n.activity));
    const waiting = housemates.filter(n => n.activity.includes('Waiting for the bathroom'));
    expect(inBathroom.length).toBeLessThanOrEqual(1);
    expect(waiting.length).toBeGreaterThanOrEqual(1);
  });

  it('does not pull a seated diner out of the restaurant for a shower', () => {
    const sim = smallTown(660);
    const diner = sim.state.npcs.rahul;
    Object.assign(diner, { zone: 'cafe', x: 12, y: 12, activity: 'Eating breakfast with neighbours', diningUntil: 720 });
    diner.needs.hygiene = 14;
    sim.tick(2.2);
    expect(diner.activity).not.toContain('Showering');
    expect(diner.urgentNeed?.kind).not.toBe('hygiene');
  });

  it('lets the player use toilet, sink and shower with clear labels', () => {
    const sim = new Simulation();
    const player = sim.addPlayer('bather', 'Bather', 'female');
    player.needs.hygiene = 30;
    for (const [kind, label] of [['toilet', 'Using the toilet'], ['sink', 'Washing hands'], ['shower', 'Taking a bath']] as const) {
      const prop = sim.state.furniture[player.home].find(p => p.kind === kind)!;
      Object.assign(player, { zone: player.home, x: prop.x, y: prop.y + (prop.h || 1) + 0.5 });
      const before = player.needs.hygiene;
      sim.command(player.id, { type: 'interact', propId: prop.id });
      expect(player.activity).toBe(label);
      expect(player.needs.hygiene).toBeGreaterThan(before);
    }
  });
});
