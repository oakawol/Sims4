import Database from 'better-sqlite3';
import { performance } from 'node:perf_hooks';
import { Simulation } from '../shared/sim.js';
import { npcDeliverySummary } from '../shared/delivery-status.js';
import type { WorldSnapshot, WorldState } from '../shared/types.js';
import { createSnapshot } from '../server/snapshot.js';
import { expandFurniturePropDelta } from '../shared/furniture-delta.js';

const TICK_SECONDS = .1;
const TICK_SAMPLES = 600;
const TICK_WARMUP = 50;
const SNAPSHOT_SAMPLES = 200;
const SNAPSHOT_WARMUP = 200;
const ai: WorldSnapshot['ai'] = { enabled: false, queued: 0, models: [], status: 'disabled' };

class BenchmarkError extends Error {}

function options(args: string[]) {
  let save: string | undefined, peers: 1 | 4 = 1, help = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--help' || args[i] === '-h') help = true;
    else if (args[i] === '--save') {
      const filename = args[++i];
      if (!filename || filename.startsWith('--')) throw new BenchmarkError('--save needs a SQLite filename. Quote paths containing spaces.');
      save = filename;
    } else if (args[i] === '--peers') {
      const count = args[++i];
      if (count !== '1' && count !== '4') throw new BenchmarkError('--peers must be 1 or 4.');
      peers = Number(count) as 1 | 4;
    } else throw new BenchmarkError('Unknown benchmark option. Use npm run perf -- --help.');
  }
  return { save, peers, help };
}

function loadLargestSave(filename: string): WorldState {
  let db: Database.Database;
  try { db = new Database(filename, { readonly: true, fileMustExist: true }); }
  catch { throw new BenchmarkError('Cannot open --save in read-only mode. Check that the SQLite file exists.'); }
  try {
    const row = db.prepare('SELECT state FROM rooms ORDER BY length(CAST(state AS BLOB)) DESC LIMIT 1').get() as { state: string } | undefined;
    if (!row) throw new BenchmarkError('The SQLite file has no saved rooms to benchmark.');
    const state = JSON.parse(row.state) as WorldState;
    if (!state.players || !state.npcs || !Number.isFinite(state.minutes)) throw new Error('Invalid world');
    return state;
  } catch (error) {
    if (error instanceof BenchmarkError) throw error;
    throw new BenchmarkError('Cannot read a supported room from --save. Supply the game’s SQLite save file.');
  } finally { db.close(); }
}

/** Only detached in-memory copies are migrated, resumed or advanced. */
function prepare(source: WorldState, peers: number, speed = 1) {
  const state = structuredClone(source);
  state.eventsEnabled = false;
  const simulation = new Simulation(state);
  for (let index = 1; Object.keys(state.players).length < peers; index++) {
    const id = `benchmark-player-${index}`;
    if (!state.players[id]) simulation.addPlayer(id, `Benchmark player ${index}`, index % 2 ? 'male' : 'female');
  }
  const playerIds = Object.keys(state.players).slice(0, peers);
  for (const id of Object.keys(state.players)) simulation.setOnline(id, playerIds.includes(id));
  state.speed = speed;
  return { simulation, playerIds };
}

function measure(run: () => unknown, samples: number) {
  const durations: number[] = [];
  const heapStart = process.memoryUsage().heapUsed;
  let heapHigh = heapStart;
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    run();
    durations.push(performance.now() - start);
    if (i % 25 === 0) heapHigh = Math.max(heapHigh, process.memoryUsage().heapUsed);
  }
  durations.sort((a, b) => a - b);
  const percentile = (fraction: number) => Number(durations[Math.ceil(durations.length * fraction) - 1].toFixed(3));
  const heapEnd = process.memoryUsage().heapUsed;
  const mb = (bytes: number) => Number((bytes / 1024 / 1024).toFixed(1));
  return {
    p50_ms: percentile(.5), p95_ms: percentile(.95), p99_ms: percentile(.99), max_ms: percentile(1),
    over_100ms: durations.filter(duration => duration > 100).length,
    heap_start_mb: mb(heapStart), heap_end_mb: mb(heapEnd), heap_high_mb: mb(Math.max(heapHigh, heapEnd)),
  };
}

/** Clone and redact independently to verify the optimized projection's wire format. */
function legacySnapshot(source: WorldState, playerId: string) {
  const state = JSON.parse(JSON.stringify(source)) as WorldState;
  state.messages = state.messages.filter(message => message.from === playerId || message.to === playerId || message.to === '*').slice(-180);
  state.workEmails = state.workEmails?.filter(email => email.playerId === playerId);
  state.restaurantDeliverySummary = npcDeliverySummary(state);
  state.foodOrders = state.foodOrders?.filter(order => order.customerId === playerId);
  state.invitations = state.invitations?.filter(value => value.fromId === playerId || value.toId === playerId);
  state.dates = state.dates?.filter(value => value.participantIds.includes(playerId));
  state.households = Object.fromEntries(Object.entries(state.households || {}).filter(([, value]) => value.memberIds.includes(playerId)));
  state.jointAccounts = Object.fromEntries(Object.entries(state.jointAccounts || {}).filter(([, value]) => value.memberIds.includes(playerId)));
  state.socialCommandReceipts = state.socialCommandReceipts?.filter(value => value.actorId === playerId);
  state.appointments = state.appointments.filter(value => value.playerId === playerId);
  state.ledger = state.ledger.filter(value => value.actor === playerId);
  state.taxiRides = state.taxiRides?.map(ride => ride.passengerId === playerId ? ride : { ...ride, paidCash: 0, paidBank: 0 });
  const redact = (actor: WorldState['players'][string]) => {
    for (const key of ['crimeMemory','approachNights','jointAccountId','householdId','rental','rentDue','ownedHomes','bills','employment','previousEmployment','careerProgress','workplaceMessages','npcCareer','careerSummary'] as const) delete actor[key];
    actor.cash = 0; actor.bank = 0; actor.debt = 0; actor.earnedIncome = 0;
    actor.contacts = []; actor.inventory = {};
  };
  for (const npc of Object.values(state.npcs)) {
    const career=npc.npcCareer?{title:npc.npcCareer.title,dailyRate:npc.npcCareer.dailyRate,recentPay:npc.npcCareer.recentPay}:undefined;
    redact(npc);
    if(career)npc.careerSummary=career;
    npc.relationships = npc.relationships[playerId] ? { [playerId]: npc.relationships[playerId] } : {};
  }
  for (const player of Object.values(state.players)) if (player.id !== playerId) { redact(player); player.relationships = {}; }
  for (const incident of state.incidents) if (!incident.identified) { delete incident.suspectId; delete incident.crimeMemoryId; }
  if (state.underworld) {
    state.underworld.attempts = state.underworld.attempts[playerId] ? { [playerId]: state.underworld.attempts[playerId] } : {};
    state.underworld.deliveries = state.underworld.deliveries.filter(value => value.playerId === playerId);
  }
  return { type: 'snapshot', state, playerId, ai };
}

function snapshots(source: WorldState, peers: number) {
  const { simulation, playerIds } = prepare(source, peers), state = simulation.state;
  const previous = () => playerIds.map(playerId => JSON.stringify(legacySnapshot(state, playerId)));
  const projected = () => {
    const summary = npcDeliverySummary(state);
    return playerIds.map(playerId => JSON.stringify(createSnapshot(state, playerId, ai, summary)));
  };
  const expected = previous(), current = projected();
  // Semantic equivalence: the projection intentionally omits authored
  // furniture defaults, other residents' follower lists and far-away
  // shop stock, so byte equality with the legacy clone no longer
  // applies. Verify everything the client actually renders matches the
  // authoritative state (and the legacy packet) instead.
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([key,item]) => [key,canonical(item)])) : value;
  const fail = (reason: string) => { throw new BenchmarkError(`Snapshot equivalence failed: ${reason}. Do not use timings to accept a behavior change.`); };
  current.forEach((packet, index) => {
    const view = JSON.parse(packet).state, legacy = JSON.parse(expected[index]).state, playerId = playerIds[index];
    if (view.minutes !== state.minutes) fail('minutes');
    if (Object.keys(view.npcs).length !== Object.keys(state.npcs).length) fail('npc count');
    for (const [id, npc] of Object.entries<any>(view.npcs)) {
      const truth = state.npcs[id];
      if (!truth || npc.zone !== truth.zone || npc.activity !== truth.activity
        || Math.abs(npc.x - truth.x) > .01 || Math.abs(npc.y - truth.y) > .01) fail(`npc ${id} pose/activity`);
      if (Object.keys(npc.relationships || {}).some(other => other !== playerId)) fail(`npc ${id} relationship leak`);
      if (npc.cash || npc.bank) fail(`npc ${id} finance leak`);
    }
    const expanded = expandFurniturePropDelta(view.furniture);
    if (JSON.stringify(canonical(expanded)) !== JSON.stringify(canonical(state.furniture))) fail('furniture delta does not expand to authoritative furniture');
    for (const [id, profile] of Object.entries<any>(view.indoreGram?.profiles || {})) {
      const truth = state.indoreGram?.profiles?.[id];
      if (truth && (profile.followerCount !== (truth.followers || []).length
        || profile.followingCount !== (truth.following || []).length)) fail(`gram counts ${id}`);
    }
    for (const [zone, stock] of Object.entries<any>(view.stock || {})) {
      if ('cash' in stock) fail(`stock cash leak ${zone}`);
      for (const [item, qty] of Object.entries(stock)) if (state.stock[zone]?.[item] !== qty) fail(`stock ${zone}/${item}`);
    }
    if ((view.messages || []).some((m: any) => m.from !== playerId && m.to !== playerId && m.to !== '*')) fail('message leak');
    if (legacy.minutes !== view.minutes) fail('legacy minutes mismatch');
  });
  const rows = [];
  for (const [algorithm, run] of [['legacy', previous], ['projection', projected]] as const) {
    for (let i = 0; i < SNAPSHOT_WARMUP; i++) run();
    rows.push({ algorithm, ...measure(run, SNAPSHOT_SAMPLES) });
  }
  const bytes = current.reduce((total, packet) => total + Buffer.byteLength(packet), 0);
  console.log(`Snapshot semantically equivalent: yes; ${peers} peer(s); raw bytes/broadcast: ${bytes}; raw bytes/second at 5 Hz: ${bytes * 5}`);
  console.table(rows);
}

function benchmark(label: string, source: WorldState, peers: number) {
  const { simulation } = prepare(source, peers), state = simulation.state;
  console.log(`\n${label}: ${Object.keys(state.npcs).length} NPCs, ${state.vehicles.length} vehicles, ${Object.values(state.furniture).reduce((sum, props) => sum + props.length, 0)} props; ${peers} online peer(s).`);
  const rows = [];
  for (const speed of [1, 3, 5]) {
    // Warm a separate clone so every recorded speed starts from the same game state.
    const warm = prepare(source, peers, speed).simulation;
    for (let i = 0; i < TICK_WARMUP; i++) warm.tick(TICK_SECONDS);
    const current = prepare(source, peers, speed).simulation, start = current.state.minutes;
    const stats = measure(() => current.tick(TICK_SECONDS), TICK_SAMPLES);
    rows.push({ speed: `${speed}x`, ...stats, game_minutes: Number((current.state.minutes - start).toFixed(2)) });
    console.log(`Finished ${label} at ${speed}x.`);
  }
  console.table(rows);
  snapshots(source, peers);
}

function main() {
  const config = options(process.argv.slice(2));
  if (config.help) {
    console.log('Usage: npm run perf -- [--save "data/indore.sqlite"] [--peers 1|4]');
    console.log('Always benchmarks a fresh town; --save also benchmarks the largest saved room, opened read-only.');
    console.log('Does not connect to a live server, modify saves, make API calls, or read credentials.');
    return;
  }
  // Validate the optional file before spending time on the fresh-world benchmark.
  const saved = config.save ? loadLargestSave(config.save) : undefined;
  console.log(`Headless CPU benchmark · ${process.version} · ${process.platform}/${process.arch}`);
  console.log(`Ticks: ${TICK_SAMPLES} × ${TICK_SECONDS}s at each speed; ${TICK_WARMUP} warm-up ticks on a separate clone.`);
  console.log(`Snapshots: ${SNAPSHOT_WARMUP} warm-up + ${SNAPSHOT_SAMPLES} recorded iterations per algorithm; AI and generated town events disabled.`);
  console.log('Times exclude rendering, DOM, networking, compression, SQLite writes and provider latency.');
  console.log('Heap columns sample process memory; garbage collection affects these readings, which are not allocation totals.');
  benchmark('Fresh town', new Simulation().state, config.peers);
  if (saved) benchmark('Largest saved town', saved, config.peers);
}

try { main(); }
catch (error) {
  console.error(error instanceof BenchmarkError ? error.message : 'Benchmark failed while simulating or encoding an in-memory fixture.');
  process.exitCode = 1;
}
