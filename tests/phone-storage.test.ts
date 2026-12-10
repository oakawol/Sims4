import { describe, expect, it } from 'vitest';
import { DEFAULT_PHONE_APPS, DOWNLOADABLE_PHONE_APPS, installPhoneApp, uninstallPhoneApp, installedPhoneApps, playerPhoneStorage, canDownloadApp, phoneAppSizeMB } from '../client/phone-apps';
import { phoneStorage, storageCheck, PHONE_STORAGE_TOTAL_MB, PHONE_APP_SIZES_MB } from '../shared/phone-storage';

const fakeStorage = (seed: Record<string, string> = {}) => {
  const data = new Map(Object.entries(seed));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
};

describe('phone storage', () => {
  it('every app has one shared size', () => {
    for (const app of [...DEFAULT_PHONE_APPS, ...DOWNLOADABLE_PHONE_APPS, 'malwa_app', 'sarafa_app'])
      expect(PHONE_APP_SIZES_MB[app], app).toBeGreaterThan(0);
  });

  it('downloading uses storage, deleting frees exactly the app size', () => {
    const storage = fakeStorage();
    const before = playerPhoneStorage('p1', [], storage);
    installPhoneApp('p1', 'bank', storage);
    const after = playerPhoneStorage('p1', [], storage);
    expect(after.usedMB - before.usedMB).toBe(phoneAppSizeMB('bank'));
    expect(before.freeMB - after.freeMB).toBe(phoneAppSizeMB('bank'));
    expect(after.perApp.find(x => x.app === 'bank')?.sizeMB).toBe(phoneAppSizeMB('bank'));
    uninstallPhoneApp('p1', 'bank', storage);
    const freed = playerPhoneStorage('p1', [], storage);
    expect(freed.usedMB).toBe(before.usedMB);
    expect(freed.freeMB).toBe(before.freeMB);
    expect(installedPhoneApps('p1', storage).has('bank')).toBe(false);
  });

  it('core apps count toward storage but cannot be deleted', () => {
    const storage = fakeStorage();
    const st = playerPhoneStorage('p1', [], storage);
    for (const app of DEFAULT_PHONE_APPS) expect(st.perApp.some(x => x.app === app)).toBe(true);
    uninstallPhoneApp('p1', 'settings', storage);
    expect(installedPhoneApps('p1', storage).has('settings')).toBe(true);
    expect(playerPhoneStorage('p1', [], storage).usedMB).toBe(st.usedMB);
  });

  it('old save backfills sizes for already-installed apps', () => {
    // Old save format: just a list of downloaded app ids, no sizes stored.
    const storage = fakeStorage({ 'indore-phone-apps:p1': JSON.stringify(['bank', 'news']) });
    const st = playerPhoneStorage('p1', ['malwa_app'], storage);
    expect(st.perApp.find(x => x.app === 'bank')?.sizeMB).toBe(phoneAppSizeMB('bank'));
    expect(st.perApp.find(x => x.app === 'malwa_app')?.sizeMB).toBe(phoneAppSizeMB('malwa_app'));
    expect(st.appsMB).toBe([...DEFAULT_PHONE_APPS, 'bank', 'news', 'malwa_app'].reduce((n, a) => n + phoneAppSizeMB(a), 0));
    // Largest first.
    expect(st.perApp.map(x => x.sizeMB)).toEqual([...st.perApp.map(x => x.sizeMB)].sort((a, b) => b - a));
  });

  it('storage full blocks download and never exceeds capacity', () => {
    const all = [...DEFAULT_PHONE_APPS, ...DOWNLOADABLE_PHONE_APPS];
    const tinyTotal = phoneStorage(all).usedMB; // exactly full
    const check = storageCheck(all.filter(a => a !== 'bank'), 'bank', tinyTotal - phoneAppSizeMB('bank') + 10);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.shortMB).toBe(phoneAppSizeMB('bank') - 10);
    // Even absurd installed lists clamp to capacity, free never negative.
    const over = phoneStorage([...all, 'malwa_app', 'sarafa_app', 'unknown_app'], 1024);
    expect(over.usedMB).toBeLessThanOrEqual(1024);
    expect(over.freeMB).toBeGreaterThanOrEqual(0);
    expect(phoneStorage(all).totalMB).toBe(PHONE_STORAGE_TOTAL_MB);
    expect(canDownloadApp('p1', 'bank', [], fakeStorage()).ok).toBe(true);
  });
});
