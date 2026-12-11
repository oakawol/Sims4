import type { Point } from './types';

/**
 * Perf-budget primitives for the 450-resident town.
 *
 * - SpatialGrid: per-step neighbour index so separation / pedestrian
 *   avoidance / vehicle scans touch only nearby actors instead of the
 *   whole roster (the old filters were O(n^2) per step).
 * - PathBudget: strict per-step cap on fresh route computations with a
 *   FIFO queue. Urgent work (emergency, delivery, chase, player) bypasses
 *   the queue; routine shift-change bursts drain over the next steps
 *   instead of stalling one tick.
 * - staggerSlot / departureStaggerMinutes: deterministic per-resident
 *   offsets so departures and social sweeps spread across minutes
 *   instead of firing for the whole town in the same step.
 * - PerfWatchdog: rolling tick-cost + queue metrics for the stress
 *   harness and server diagnostics. Pure counters, no behaviour change.
 */

export const hashId = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};

/** Deterministic slot in [0, slots) for spreading work across steps. */
export const staggerSlot = (id: string, slots: number): number =>
  slots <= 1 ? 0 : hashId(id) % slots;

/** 0..window-1 game-minute departure offset, stable per resident+day. */
export const departureStaggerMinutes = (id: string, day: number, window = 6): number =>
  window <= 1 ? 0 : hashId(`${id}:${day}:depart`) % window;

export class SpatialGrid<T extends Point & { id: string }> {
  private cells = new Map<number, T[]>();
  constructor(private cellSize = 4) {}
  private key(x: number, y: number): number {
    return (Math.floor(y / this.cellSize) + 512) * 4096 + (Math.floor(x / this.cellSize) + 512);
  }
  rebuild(items: Iterable<T>): void {
    this.cells.clear();
    for (const item of items) {
      const k = this.key(item.x, item.y);
      const cell = this.cells.get(k);
      if (cell) cell.push(item); else this.cells.set(k, [item]);
    }
  }
  /** Items within `radius` tiles of `point` (exact distance check). */
  near(point: Point, radius: number, out: T[] = []): T[] {
    out.length = 0;
    const minCx = Math.floor((point.x - radius) / this.cellSize);
    const maxCx = Math.floor((point.x + radius) / this.cellSize);
    const minCy = Math.floor((point.y - radius) / this.cellSize);
    const maxCy = Math.floor((point.y + radius) / this.cellSize);
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cell = this.cells.get((cy + 512) * 4096 + (cx + 512));
        if (!cell) continue;
        for (const item of cell) {
          if (Math.abs(item.x - point.x) <= radius && Math.abs(item.y - point.y) <= radius) out.push(item);
        }
      }
    }
    return out;
  }
  get size(): number { return this.cells.size; }
}

export interface PathRequest<T> {
  key: string;
  urgent: boolean;
  payload: T;
  queuedAt: number;
  /** Departure stagger: not drained before this game minute. */
  readyAt?: number;
}

/**
 * Strict per-step route budget. `tryAcquire(urgent)` returns true when a
 * fresh path may be computed now; otherwise the caller enqueues the goal
 * and `drain` hands back up to the next step's budget worth of requests.
 */
export class PathBudget<T> {
  private queue: PathRequest<T>[] = [];
  private queuedKeys = new Set<string>();
  private usedThisStep = 0;
  computed = 0;
  deferred = 0;
  bypassed = 0;
  maxQueueDepth = 0;
  constructor(readonly perStep = 28) {}
  beginStep(): void { this.usedThisStep = 0; }
  tryAcquire(urgent: boolean, limit = this.perStep): boolean {
    if (urgent) { this.bypassed++; this.computed++; return true; }
    if (this.usedThisStep < limit) { this.usedThisStep++; this.computed++; return true; }
    return false;
  }
  /** Returns false when an identical request is already queued. */
  enqueue(request: PathRequest<T>): boolean {
    if (this.queuedKeys.has(request.key)) return false;
    this.queuedKeys.add(request.key);
    this.queue.push(request);
    this.deferred++;
    this.maxQueueDepth = Math.max(this.maxQueueDepth, this.queue.length);
    return true;
  }
  /** Pop up to `limit` ready queued requests (urgent first, then FIFO). */
  drain(limit = this.perStep, now = Infinity): PathRequest<T>[] {
    if (!this.queue.length) return [];
    const out: PathRequest<T>[] = [];
    // Urgent requests should never sit behind a routine burst.
    this.queue.sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.queuedAt - b.queuedAt);
    const waiting: PathRequest<T>[] = [];
    for (const request of this.queue) {
      if (out.length < limit && (request.urgent || (request.readyAt ?? 0) <= now)) {
        this.queuedKeys.delete(request.key);
        out.push(request);
      } else waiting.push(request);
    }
    this.queue = waiting;
    this.usedThisStep += out.length;
    return out;
  }
  reserve(count: number): void { this.usedThisStep += count; }
  get queueDepth(): number { return this.queue.length; }
  get used(): number { return this.usedThisStep; }
}

export interface WatchdogSnapshot {
  ticks: number;
  tickMsAvg: number;
  tickMsP95: number;
  tickMsMax: number;
  overBudgetTicks: number;
  pathsComputed: number;
  pathsDeferred: number;
  pathsBypassed: number;
  pathQueueDepth: number;
  pathQueueMax: number;
  abstractActors: number;
  separationChecks: number;
  stuckRecovered: number;
}

/** Rolling watchdog: last 240 tick durations + path/abstract counters. */
export class PerfWatchdog {
  private durations: number[] = [];
  private cursor = 0;
  ticks = 0;
  overBudgetTicks = 0;
  abstractActors = 0;
  separationChecks = 0;
  stuckRecovered = 0;
  constructor(readonly budgetMs = 50) {}
  recordTick(ms: number): void {
    this.ticks++;
    if (ms > this.budgetMs) this.overBudgetTicks++;
    if (this.durations.length < 240) this.durations.push(ms);
    else { this.durations[this.cursor] = ms; this.cursor = (this.cursor + 1) % 240; }
  }
  snapshot(path?: { computed: number; deferred: number; bypassed: number; queueDepth: number; maxQueueDepth: number }): WatchdogSnapshot {
    const sorted = [...this.durations].sort((a, b) => a - b);
    const avg = sorted.length ? sorted.reduce((s, v) => s + v, 0) / sorted.length : 0;
    return {
      ticks: this.ticks,
      tickMsAvg: Number(avg.toFixed(2)),
      tickMsP95: Number((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * .95))] || 0).toFixed(2)),
      tickMsMax: Number((sorted[sorted.length - 1] || 0).toFixed(2)),
      overBudgetTicks: this.overBudgetTicks,
      pathsComputed: path?.computed || 0,
      pathsDeferred: path?.deferred || 0,
      pathsBypassed: path?.bypassed || 0,
      pathQueueDepth: path?.queueDepth || 0,
      pathQueueMax: path?.maxQueueDepth || 0,
      abstractActors: this.abstractActors,
      separationChecks: this.separationChecks,
      stuckRecovered: this.stuckRecovered,
    };
  }
}
