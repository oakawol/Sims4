import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';
import { GAME_SPEEDS, isGameSpeed, nextGameSpeed, normalizeGameSpeed } from '../shared/game-speed';

function town() {
  const sim = new Simulation(); sim.addPlayer('host', 'Host', 'male');
  sim.state.eventsEnabled = false; sim.state.minutes = 600;
  // Isolate an actual employee commute from meal and social interruptions.
  for (const npc of Object.values(sim.state.npcs)) {
    npc.following = 'speed-fixture'; npc.lastMeal = 999;
  }
  const worker = sim.state.npcs.rahul;
  delete worker.following;
  worker.remoteWork={week:0,days:[2,3],verifiedDays:[2,3]}; // Monday is an office day in this fixture
  Object.assign(worker, { zone: worker.home, ...building(worker.home)!.interior.spawn });
  worker.needs = { hunger: 100, water: 100, energy: 100, hygiene: 100, health: 100, social: 100 };
  return sim;
}

describe('shared game speed', () => {
  it('offers exactly 1x, 3x and 5x and clamps legacy speeds', () => {
    expect([...GAME_SPEEDS]).toEqual([1, 3, 5]);
    expect(GAME_SPEEDS.every(isGameSpeed)).toBe(true);
    expect(isGameSpeed(20)).toBe(false);
    expect(normalizeGameSpeed(20)).toBe(5);
    expect(normalizeGameSpeed(10)).toBe(5);
    expect(normalizeGameSpeed(2)).toBe(3);
    expect(normalizeGameSpeed(0.25)).toBe(1);
    expect(normalizeGameSpeed(0)).toBe(0); // pause is preserved
    expect(normalizeGameSpeed(Number.NaN)).toBe(1);
    expect([1, 3, 5, 0].map(nextGameSpeed)).toEqual([3, 5, 1, 1]);

    // A save left at 20x loads at 5x; a paused save stays paused.
    const legacy = town().state; legacy.speed = 20;
    expect(new Simulation(structuredClone(legacy)).state.speed).toBe(5);
    legacy.speed = 0;
    expect(new Simulation(structuredClone(legacy)).state.speed).toBe(0);
  });

  it('advances game minutes and needs proportionally over the same real ticks', () => {
    const state = town().state;
    const deltas = GAME_SPEEDS.map(speed => {
      const sim = new Simulation(structuredClone(state));
      sim.command('host', { type: 'time', speed });
      const at = sim.state.minutes, hunger = sim.state.players.host.needs.hunger;
      for (let i = 0; i < 10; i++) sim.tick(0.1); // 1 real second total
      return { minutes: sim.state.minutes - at, hunger: hunger - sim.state.players.host.needs.hunger };
    });
    deltas.forEach((d, i) => expect(d.minutes).toBeCloseTo(GAME_SPEEDS[i], 9));
    // Needs decay per game minute, so 3x/5x decay 3x/5x as much per real second.
    expect(deltas[1].hunger).toBeCloseTo(deltas[0].hunger * 3, 6);
    expect(deltas[2].hunger).toBeCloseTo(deltas[0].hunger * 5, 6);
  });

  it('advances NPC journeys, needs and the clock identically at 1×, 3× and 5×', () => {
    const state = town().state;
    const outcomes = GAME_SPEEDS.map(speed => {
      const sim = new Simulation(structuredClone(state));
      sim.command('host', { type: 'time', speed });
      // Same 90 game minutes at every speed, in different real time.
      for (let i = 0; i < 3; i++) sim.tick(30 / speed);
      const npc = sim.state.npcs.rahul;
      return { at: sim.state.minutes, zone: npc.zone, x: npc.x, y: npc.y,
        activity: npc.activity, needs: npc.needs, vehicle: npc.vehicle,
        car: sim.state.vehicles.find(v => v.id === 'commute-rahul') };
    });
    expect(outcomes[0].zone).toBe('office');
    expect(outcomes[1]).toEqual(outcomes[0]);
    expect(outcomes[2]).toEqual(outcomes[0]);
  });

  it('finishes paid work on the accelerated game clock and keeps pause authoritative', () => {
    const sim = town(), player = sim.state.players.host;
    sim.command(player.id, { type: 'job', role: 'coder' });
    Object.assign(player, { zone: 'office', x: 3, y: 5.7 });
    const cash = player.cash;
    expect(sim.command(player.id, { type: 'work' })).toContain('Task started');
    sim.command(player.id, { type: 'time', speed: 5 }); sim.tick(1.2);
    expect(player.taskProgress).toBeCloseTo(50); expect(player.cash).toBe(cash);
    sim.command(player.id, { type: 'time', speed: 0 });
    const paused = structuredClone(sim.state); sim.tick(2);
    expect(sim.state.minutes).toBe(paused.minutes);
    expect(sim.state.npcs.rahul).toEqual(paused.npcs.rahul);
    expect(player.taskProgress).toBeCloseTo(50);
    sim.command(player.id, { type: 'time', speed: 5 }); sim.tick(1.24);
    expect(player.cash).toBeGreaterThan(cash); expect(player.workCount).toBe(1);
  });

  it('allows only the host to change speed for the whole town', () => {
    const sim = town(); sim.addPlayer('friend', 'Friend', 'female');
    expect(sim.command('friend', { type: 'time', speed: 5 })).toContain('Only the host');
    expect(sim.state.speed).toBe(1);
    expect(sim.command('host', { type: 'time', speed: Infinity })).toBeUndefined();
    expect(sim.state.speed).toBe(1);
    // Legacy clients asking for 20x/10x are clamped to 5x, never faster.
    sim.command('host', { type: 'time', speed: 20 }); expect(sim.state.speed).toBe(5);
    sim.command('host', { type: 'time', speed: 10 }); expect(sim.state.speed).toBe(5);
    sim.command('host', { type: 'time', speed: 3 });
    const at = sim.state.minutes; sim.tick(1); expect(sim.state.minutes - at).toBeCloseTo(3);
    sim.command('host', { type: 'time', speed: 5 });
    const at5 = sim.state.minutes; sim.tick(.2); expect(sim.state.minutes - at5).toBeCloseTo(1);
  });
});
