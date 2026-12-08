import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';

function town() {
  const sim = new Simulation(); sim.addPlayer('host', 'Host', 'male');
  sim.state.eventsEnabled = false; sim.state.minutes = 600;
  // Isolate an actual employee commute from meal and social interruptions.
  for (const npc of Object.values(sim.state.npcs)) {
    npc.following = 'speed-fixture'; npc.lastMeal = 999;
  }
  const worker = sim.state.npcs.rahul;
  delete worker.following;
  Object.assign(worker, { zone: worker.home, ...building(worker.home)!.interior.spawn });
  worker.needs = { hunger: 100, water: 100, energy: 100, hygiene: 100, health: 100, social: 100 };
  return sim;
}

describe('shared game speed', () => {
  it('advances NPC journeys, needs and the clock identically at 1×, 5× and 20×', () => {
    const state = town().state;
    const outcomes = [1, 5, 20].map(speed => {
      const sim = new Simulation(structuredClone(state));
      sim.command('host', { type: 'time', speed });
      for (let i = 0; i < 80 / speed; i++) sim.tick(1);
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
    sim.command(player.id, { type: 'time', speed: 20 }); sim.tick(.3);
    expect(player.taskProgress).toBeCloseTo(50); expect(player.cash).toBe(cash);
    sim.command(player.id, { type: 'time', speed: 0 });
    const paused = structuredClone(sim.state); sim.tick(2);
    expect(sim.state.minutes).toBe(paused.minutes);
    expect(sim.state.npcs.rahul).toEqual(paused.npcs.rahul);
    expect(player.taskProgress).toBeCloseTo(50);
    sim.command(player.id, { type: 'time', speed: 20 }); sim.tick(.31);
    expect(player.cash).toBeGreaterThan(cash); expect(player.workCount).toBe(1);
  });

  it('allows only the host to change speed for the whole town', () => {
    const sim = town(); sim.addPlayer('friend', 'Friend', 'female');
    expect(sim.command('friend', { type: 'time', speed: 20 })).toContain('Only the host');
    expect(sim.state.speed).toBe(1);
    expect(sim.command('host', { type: 'time', speed: Infinity })).toBeUndefined();
    expect(sim.command('host', { type: 'time', speed: 100 })).toContain('Unsupported');
    sim.command('host', { type: 'time', speed: 5 });
    const at = sim.state.minutes; sim.tick(.2); expect(sim.state.minutes - at).toBeCloseTo(1);
  });
});
