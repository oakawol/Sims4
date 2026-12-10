/**
 * Realistic Play Store download engine.
 *
 * Duration is driven by the app's actual size (shared/phone-storage.ts
 * getAppSizeMb) and a simulated mobile-data throughput, never by a flat
 * hash timer: a 9 MB app lands in ~1.3 s, a 110 MB app takes ~11 s.
 * Concurrent downloads share the same bandwidth, speed jitters ±20%
 * every few ticks, and every download ends with a short Installing phase.
 */
import { getAppSizeMb } from './phone-storage';

export const DOWNLOAD_BASE_SPEED_MBPS = 10.5; // MB/s on Indore Mobile data
export const DOWNLOAD_PREMIUM_BOOST = 1.25; // active premium recharge plan
export const DOWNLOAD_TICK_MS = 100;
export const DOWNLOAD_INSTALL_MS = 450;

export type DownloadPhase = 'downloading' | 'installing';

export interface AppDownloadState {
  appId: string;
  totalMb: number;
  downloadedMb: number;
  currentSpeedMbPs: number;
  phase: DownloadPhase;
  startedAt: number;
  /** ms spent in the installing phase so far. */
  installElapsedMs: number;
  /** Current ±20% network jitter factor, re-rolled every few ticks. */
  jitter: number;
  ticksSinceJitter: number;
}

export const downloadSpeedMbPs = (concurrent = 1, premium = false): number =>
  (DOWNLOAD_BASE_SPEED_MBPS * (premium ? DOWNLOAD_PREMIUM_BOOST : 1)) / Math.max(1, concurrent);

/** Estimated wall-clock ms for one app at the given concurrency. */
export const estimatedDownloadMs = (appId: string, concurrent = 1, premium = false): number =>
  Math.round((getAppSizeMb(appId) / downloadSpeedMbPs(concurrent, premium)) * 1000) + DOWNLOAD_INSTALL_MS;

export const downloadPercent = (d: AppDownloadState): number =>
  d.phase === 'installing' ? 100 : Math.max(0, Math.min(100, (d.downloadedMb / d.totalMb) * 100));

export interface DownloadManagerOpts {
  premium?: boolean | (() => boolean);
  /** Injectable for deterministic tests; defaults to Math.random. */
  rng?: () => number;
  now?: () => number;
}

/**
 * Owns every in-flight download. The UI drives it with one 100 ms
 * interval and renders targeted progress updates from `state(appId)`.
 */
export class DownloadManager {
  private downloads = new Map<string, AppDownloadState>();
  private readonly rng: () => number;
  private readonly now: () => number;
  private readonly premiumOpt: boolean | (() => boolean);

  constructor(opts: DownloadManagerOpts = {}) {
    this.rng = opts.rng ?? Math.random;
    this.now = opts.now ?? (() => Date.now());
    this.premiumOpt = opts.premium ?? false;
  }

  private get premium(): boolean {
    return typeof this.premiumOpt === 'function' ? this.premiumOpt() : this.premiumOpt;
  }

  has(appId: string): boolean { return this.downloads.has(appId); }
  state(appId: string): AppDownloadState | undefined { return this.downloads.get(appId); }
  get size(): number { return this.downloads.size; }
  ids(): string[] { return [...this.downloads.keys()]; }
  /** MB reserved by in-flight downloads (for the storage check). */
  reservedMb(): number {
    let sum = 0;
    for (const d of this.downloads.values()) sum += d.totalMb;
    return sum;
  }

  start(appId: string): AppDownloadState | undefined {
    if (this.downloads.has(appId)) return undefined;
    const totalMb = getAppSizeMb(appId);
    const state: AppDownloadState = {
      appId, totalMb, downloadedMb: 0, currentSpeedMbPs: 0,
      phase: 'downloading', startedAt: this.now(),
      installElapsedMs: 0, jitter: 1, ticksSinceJitter: 99,
    };
    this.downloads.set(appId, state);
    return state;
  }

  /** Abort a download. Returns true if one was in flight. */
  cancel(appId: string): boolean { return this.downloads.delete(appId); }
  clear(): void { this.downloads.clear(); }

  /**
   * Advance every download by dtMs. Bandwidth is shared only between
   * apps still in the downloading phase. Returns ids that finished
   * installing this tick (already removed from the manager).
   */
  tick(dtMs = DOWNLOAD_TICK_MS): string[] {
    const active = [...this.downloads.values()].filter(d => d.phase === 'downloading');
    const share = downloadSpeedMbPs(active.length, this.premium);
    const completed: string[] = [];
    for (const d of [...this.downloads.values()]) {
      if (d.phase === 'installing') {
        d.currentSpeedMbPs = 0;
        d.installElapsedMs += dtMs;
        if (d.installElapsedMs >= DOWNLOAD_INSTALL_MS) {
          this.downloads.delete(d.appId);
          completed.push(d.appId);
        }
        continue;
      }
      // Re-roll jitter every 3-5 ticks so speed feels organic.
      if (++d.ticksSinceJitter >= 3) {
        d.ticksSinceJitter = 0;
        d.jitter = 0.8 + this.rng() * 0.4; // 0.8 .. 1.2
      }
      d.currentSpeedMbPs = share * d.jitter;
      d.downloadedMb = Math.min(d.totalMb, d.downloadedMb + d.currentSpeedMbPs * (dtMs / 1000));
      if (d.downloadedMb >= d.totalMb) {
        d.phase = 'installing';
        d.installElapsedMs = 0;
        d.currentSpeedMbPs = 0;
      }
    }
    return completed;
  }
}
