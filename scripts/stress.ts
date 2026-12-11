import { performance } from 'node:perf_hooks';
import { Simulation } from '../shared/sim.js';
import { createSnapshot } from '../server/snapshot.js';
import { serializeStateForSave } from '../shared/save-projection.js';

/**
 * Multi-day 450-resident stress harness.
 * Usage: npm run stress -- [--days 2.25] [--speed 5]
 * Advances Day 1 06:00 -> Day 3 12:00 by default (fast-forward chunks
 * for the long haul, real 0.1s ticks sampled at both ends), reporting
 * tick cost, watchdog counters, snapshot/save sizes and town health.
 */
const args = process.argv.slice(2);
const option = (name: string, fallback: number) => {
  const index = args.indexOf(name);
  const value = index >= 0 ? Number(args[index + 1]) : fallback;
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
const days = option('--days', 2.25);
const speed = option('--speed', 5);
const ai = { enabled: false, queued: 0, models: [], status: 'disabled' } as const;

const sim = new Simulation();
sim.state.eventsEnabled = false;
sim.state.minutes = 360; // Day 1 06:00
sim.addPlayer('stress-player', 'Stress', 'male');
sim.setOnline('stress-player', true);

function sampleTicks(label: string) {
  sim.state.speed = speed as 1 | 3 | 5;
  for (let i = 0; i < 10; i++) sim.tick(.1);
  const durations: number[] = [];
  for (let i = 0; i < 100; i++) {
    const start = performance.now();
    sim.tick(.1);
    durations.push(performance.now() - start);
  }
  durations.sort((a, b) => a - b);
  const avg = durations.reduce((s, v) => s + v, 0) / durations.length;
  console.log(`${label}: tick avg ${avg.toFixed(2)}ms p95 ${durations[94].toFixed(2)}ms max ${durations[99].toFixed(2)}ms at ${speed}x`);
  return avg;
}

function sizes(label: string) {
  const snapshot = JSON.stringify(createSnapshot(sim.state, 'stress-player', ai as never));
  const save = serializeStateForSave(sim.state);
  const npcs = Object.values(sim.state.npcs);
  const hunger = npcs.reduce((s, n) => s + n.needs.hunger, 0) / npcs.length;
  const health = npcs.reduce((s, n) => s + n.needs.health, 0) / npcs.length;
  console.log(`${label}: day ${(sim.state.minutes / 1440).toFixed(2)} npcs ${npcs.length} snapshot ${snapshot.length}B save ${save.length}B hungerAvg ${hunger.toFixed(1)} healthAvg ${health.toFixed(1)}`);
  console.log(`  watchdog ${JSON.stringify(sim.perfWatchdog())}`);
  return { snapshot: snapshot.length, save: save.length, hunger, health };
}

sampleTicks('start');
sizes('start');
const target = 360 + days * 1440;
while (sim.state.minutes < target) {
  sim.fastForward(Math.min(360, target - sim.state.minutes), 10);
  sizes('chunk');
}
sampleTicks('end');
const end = sizes('end');
const nan = Object.values(sim.state.npcs).filter(n => !Number.isFinite(n.x) || !Number.isFinite(n.y)).length;
console.log(`nanPositions ${nan}`);
if (nan || end.hunger < 20 || Object.keys(sim.state.npcs).length < 420) {
  console.error('STRESS FAILED');
  process.exitCode = 1;
} else console.log('STRESS OK');
