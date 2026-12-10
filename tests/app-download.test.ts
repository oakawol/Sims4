import { describe, expect, it } from 'vitest';
import { DownloadManager, estimatedDownloadMs, DOWNLOAD_INSTALL_MS } from '../shared/app-download';
import { getAppSizeMb } from '../shared/phone-storage';
import { DOWNLOADABLE_PHONE_APPS, appDownloadMs } from '../client/phone-apps';

/** Run a manager to completion in 100ms ticks; returns elapsed ms. */
function runToDone(m: DownloadManager, maxMs = 120_000): number {
  let elapsed = 0;
  while (m.size && elapsed < maxMs) { m.tick(100); elapsed += 100; }
  return elapsed;
}

describe('realistic app downloads', () => {
  it('every downloadable app has a distinct sizeMb in its tier', () => {
    const sizes = DOWNLOADABLE_PHONE_APPS.map(a => getAppSizeMb(a));
    expect(new Set(sizes).size).toBe(sizes.length);
    expect(getAppSizeMb('bills')).toBe(9);
    expect(getAppSizeMb('aid')).toBe(11);
    expect(getAppSizeMb('work')).toBe(36);
    expect(getAppSizeMb('dating')).toBe(96);
    expect(getAppSizeMb('indoregram')).toBe(110);
    expect(getAppSizeMb('gangapp')).toBe(88);
    for (const app of DOWNLOADABLE_PHONE_APPS) {
      expect(getAppSizeMb(app)).toBeGreaterThanOrEqual(8);
      expect(getAppSizeMb(app)).toBeLessThanOrEqual(115);
    }
  });

  it('heavier apps take strictly longer: ~1.3s light, ~11s IndoreGram', () => {
    expect(appDownloadMs('bills')).toBeGreaterThan(1000);
    expect(appDownloadMs('bills')).toBeLessThan(1800);
    expect(appDownloadMs('work')).toBeGreaterThan(3000);
    expect(appDownloadMs('work')).toBeLessThan(5000);
    expect(appDownloadMs('indoregram')).toBeGreaterThan(10_000);
    expect(appDownloadMs('indoregram')).toBeLessThan(12_500);
    expect(appDownloadMs('indoregram')).toBeGreaterThan(appDownloadMs('dating'));
    expect(appDownloadMs('dating')).toBeGreaterThan(appDownloadMs('bills'));
    expect(appDownloadMs('aid')).toBeGreaterThan(appDownloadMs('bills'));
    // Premium recharge is faster; concurrency is slower.
    expect(estimatedDownloadMs('indoregram', 1, true)).toBeLessThan(estimatedDownloadMs('indoregram', 1, false));
    expect(estimatedDownloadMs('indoregram', 2)).toBeGreaterThan(estimatedDownloadMs('indoregram', 1));
  });

  it('engine: MB progress, jittered speed, installing phase, completion', () => {
    const m = new DownloadManager({ rng: () => 0.5 }); // jitter = 1.0
    const d = m.start('bills')!;
    expect(d.totalMb).toBe(9);
    expect(d.phase).toBe('downloading');
    m.tick(100);
    expect(d.downloadedMb).toBeCloseTo(1.05, 2);
    expect(d.currentSpeedMbPs).toBeCloseTo(10.5, 5);
    // Finish downloading -> installing for ~450ms -> completed.
    let sawInstalling = false;
    let elapsed = 100;
    while (m.size && elapsed < 10_000) {
      const done = m.tick(100); elapsed += 100;
      if (d.phase === 'installing') { sawInstalling = true; expect(d.downloadedMb).toBe(9); }
      if (done.length) expect(done).toEqual(['bills']);
    }
    expect(sawInstalling).toBe(true);
    expect(elapsed).toBeGreaterThanOrEqual(1200);
    expect(elapsed).toBeLessThanOrEqual(1800);
    expect(m.size).toBe(0);
    expect(DOWNLOAD_INSTALL_MS).toBe(450);
  });

  it('concurrent downloads share bandwidth and both complete', () => {
    const solo = new DownloadManager({ rng: () => 0.5 });
    solo.start('indoregram');
    const soloMs = runToDone(solo);

    const duo = new DownloadManager({ rng: () => 0.5 });
    duo.start('indoregram'); duo.start('dating');
    duo.tick(100);
    // Each gets half of 10.5 MB/s.
    expect(duo.state('indoregram')!.currentSpeedMbPs).toBeCloseTo(5.25, 5);
    expect(duo.state('dating')!.currentSpeedMbPs).toBeCloseTo(5.25, 5);
    const duoMs = 100 + runToDone(duo);
    expect(duo.size).toBe(0);
    expect(duoMs).toBeGreaterThan(soloMs * 1.5);
  });

  it('speed jitters within ±20% of the shared rate', () => {
    let flip = false;
    const m = new DownloadManager({ rng: () => (flip = !flip) ? 0 : 1 });
    const d = m.start('indoregram')!;
    const speeds = new Set<number>();
    for (let i = 0; i < 40; i++) { m.tick(100); speeds.add(Math.round(d.currentSpeedMbPs * 100) / 100); }
    for (const s of speeds) {
      expect(s).toBeGreaterThanOrEqual(10.5 * 0.8 - 0.01);
      expect(s).toBeLessThanOrEqual(10.5 * 1.2 + 0.01);
    }
    expect(speeds.size).toBeGreaterThan(1);
  });

  it('cancel resets state without completing; duplicate start is ignored', () => {
    const m = new DownloadManager({ rng: () => 0.5 });
    expect(m.start('dating')).toBeTruthy();
    expect(m.start('dating')).toBeUndefined();
    m.tick(100); m.tick(100);
    expect(m.reservedMb()).toBe(96);
    expect(m.cancel('dating')).toBe(true);
    expect(m.has('dating')).toBe(false);
    expect(m.size).toBe(0);
    expect(m.reservedMb()).toBe(0);
    expect(m.tick(100)).toEqual([]);
    expect(m.cancel('dating')).toBe(false);
    // Can start again cleanly after cancel.
    const again = m.start('dating')!;
    expect(again.downloadedMb).toBe(0);
    expect(again.phase).toBe('downloading');
  });
});
