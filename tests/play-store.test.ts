import { describe, expect, it } from 'vitest';
import {
  PLAY_STORE_APPS, applyPlayStoreRefresh, ensurePlayStore, localPlayStoreRefresh,
  playStoreRefreshDue, reviewStamp, formatDownloads, searchPlayStoreApps,
} from '../shared/play-store';
import { PHONE_APP_SIZES_MB, phoneAppSizeMB, phoneStorage } from '../shared/phone-storage';
import { DOWNLOADABLE_PHONE_APPS, installPhoneApp, installedPhoneApps, uninstallPhoneApp } from '../client/phone-apps';
import { playStoreCatalogueHtml } from '../client/play-store-ui';

const holder = (minutes: number) => ({ minutes } as { minutes: number; playStore?: any });

describe('play store catalogue + seed', () => {
  it('covers every downloadable app with icon/rating/downloads/reviews stamped day+time', () => {
    const h = holder(5 * 1440 + 600);
    const store = ensurePlayStore(h);
    expect(PLAY_STORE_APPS.map(a => a.id).sort()).toEqual([...DOWNLOADABLE_PHONE_APPS].sort());
    for (const app of PLAY_STORE_APPS) {
      expect(app.icon).toBeTruthy();
      expect(app.developer).toBeTruthy();
      expect(app.screenshots.length).toBeGreaterThanOrEqual(3);
      // Size shown in store == shared storage size.
      expect(app.sizeMb).toBe(PHONE_APP_SIZES_MB[app.id]);
      expect(app.sizeMb).toBe(phoneAppSizeMB(app.id));
      const st = store.apps[app.id];
      expect(st.rating).toBeGreaterThanOrEqual(1);
      expect(st.rating).toBeLessThanOrEqual(5);
      expect(st.downloads).toBeGreaterThan(0);
      expect(st.reviews.length).toBeGreaterThanOrEqual(4);
      for (const r of st.reviews) {
        expect(r.author).toBeTruthy();
        expect(r.text.length).toBeGreaterThan(10);
        expect(r.stars).toBeGreaterThanOrEqual(1);
        expect(r.stars).toBeLessThanOrEqual(5);
        expect(r.at).toBeLessThanOrEqual(h.minutes);
        expect(reviewStamp(r.at)).toMatch(/^Day \d+ · \d{2}:\d{2}$/);
      }
    }
    expect(formatDownloads(52000)).toBe('52K+');
  });

  it('seed is stable on re-open (no regenerate per open)', () => {
    const h = holder(2 * 1440);
    const first = JSON.stringify(ensurePlayStore(h).apps.bank.reviews);
    h.minutes += 300;
    expect(JSON.stringify(ensurePlayStore(h).apps.bank.reviews)).toBe(first);
  });
});

describe('play store review refresh schedule', () => {
  it('due after 3-4 days, not before; refresh reschedules 3-4 days out', () => {
    const h = holder(0);
    const store = ensurePlayStore(h);
    expect(store.nextRefreshDay).toBeGreaterThanOrEqual(3);
    expect(store.nextRefreshDay).toBeLessThanOrEqual(4);
    expect(playStoreRefreshDue(store, (store.nextRefreshDay - 1) * 1440 + 700)).toBe(false);
    expect(playStoreRefreshDue(store, store.nextRefreshDay * 1440)).toBe(true);
    const dueDay = store.nextRefreshDay;
    localPlayStoreRefresh(store, dueDay * 1440 + 500);
    expect(store.lastRefreshDay).toBe(dueDay);
    expect(store.nextRefreshDay - dueDay).toBeGreaterThanOrEqual(3);
    expect(store.nextRefreshDay - dueDay).toBeLessThanOrEqual(4);
    expect(playStoreRefreshDue(store, dueDay * 1440 + 900)).toBe(false);
  });

  it('mocked Z.ai refresh updates all apps, timestamps within period and <= now', () => {
    const h = holder(0);
    const store = ensurePlayStore(h);
    const before = Object.fromEntries(PLAY_STORE_APPS.map(a => [a.id, store.apps[a.id].downloads]));
    const generated: Record<string, unknown> = {};
    for (const app of PLAY_STORE_APPS) {
      generated[app.id] = [1, 2, 3].map(i => ({
        author: `Tester ${app.id} ${i}`, stars: 5 - (i % 3),
        text: `${app.features[0]} bahut sahi hai, roz use hota hai.`, helpful: i * 3,
      }));
    }
    const now = store.nextRefreshDay * 1440 + 800;
    const updated = applyPlayStoreRefresh(store, generated, now, 'zai');
    expect(updated).toBe(PLAY_STORE_APPS.length);
    expect(store.source).toBe('zai');
    for (const app of PLAY_STORE_APPS) {
      const st = store.apps[app.id];
      expect(st.downloads).toBeGreaterThan(before[app.id]);
      expect(st.reviews.length).toBeLessThanOrEqual(8);
      expect(st.reviews.some(r => r.author.startsWith('Tester'))).toBe(true);
      for (const r of st.reviews) {
        expect(r.at).toBeLessThanOrEqual(now);
        expect(reviewStamp(r.at)).toMatch(/^Day \d+ · \d{2}:\d{2}$/);
      }
    }
  });

  it('Z.ai garbage/failure falls back to local reviews for every app', () => {
    const h = holder(10 * 1440);
    const store = ensurePlayStore(h);
    applyPlayStoreRefresh(store, { bank: [{ author: '', stars: 9, text: '' }], mail: 'nope' } as any, h.minutes, 'zai');
    for (const app of PLAY_STORE_APPS) expect(store.apps[app.id].reviews.length).toBeGreaterThanOrEqual(4);
    const h2 = holder(10 * 1440);
    const store2 = ensurePlayStore(h2);
    localPlayStoreRefresh(store2, h2.minutes);
    expect(store2.source).toBe('local');
    for (const app of PLAY_STORE_APPS) {
      expect(store2.apps[app.id].reviews[0].at).toBeLessThanOrEqual(h2.minutes);
    }
  });
});

describe('play store install / uninstall / storage', () => {
  it('install consumes and uninstall frees exactly the shared size', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
    const before = phoneStorage(installedPhoneApps('p1', storage)).freeMB;
    installPhoneApp('p1', 'bank', storage);
    expect(installedPhoneApps('p1', storage).has('bank')).toBe(true);
    expect(before - phoneStorage(installedPhoneApps('p1', storage)).freeMB).toBe(phoneAppSizeMB('bank'));
    uninstallPhoneApp('p1', 'bank', storage);
    expect(installedPhoneApps('p1', storage).has('bank')).toBe(false);
    expect(phoneStorage(installedPhoneApps('p1', storage)).freeMB).toBe(before);
    // Core apps cannot be uninstalled.
    uninstallPhoneApp('p1', 'settings', storage);
    expect(installedPhoneApps('p1', storage).has('settings')).toBe(true);
  });

  it('store HTML: search, chips, icons, ratings; detail page has reviews with day+time', () => {
    const state = holder(6 * 1440 + 400);
    const opts = {
      state, installed: new Set(['chats', 'bank']), downloading: new Set<string>(),
      rechargeActive: true, query: '', category: 'All', detailId: '',
      storageFreeMb: 50000, downloadProgressHtml: () => '<div>downloading</div>',
    };
    const home = playStoreCatalogueHtml(opts as any);
    expect(home).toContain('Search apps');
    expect(home).toContain('Finance');
    expect(home).toContain('ps-icon');
    expect(home).toContain('Top charts');
    expect(home).toContain('data-action="download-app"');
    expect(home).toContain('Open'); // bank installed
    const searched = playStoreCatalogueHtml({ ...opts, query: 'loan' } as any);
    expect(searched).toContain('Paisa Bank');
    expect(searched).not.toContain('Wardrobe');
    const detail = playStoreCatalogueHtml({ ...opts, detailId: 'bank' } as any);
    expect(detail).toContain('About this app');
    expect(detail).toContain("What's new");
    expect(detail).toContain('Ratings and reviews');
    expect(detail).toContain('Uninstall');
    expect(detail).toMatch(/Day \d+ · \d{2}:\d{2}/);
    const full = playStoreCatalogueHtml({ ...opts, detailId: 'food', storageFreeMb: 10 } as any);
    expect(full).toContain('Not enough storage');
  });
});

describe('play store keyword search', () => {
  it('dating synonyms all return DilSe first', () => {
    for (const q of ['dating', 'tinder', 'date', 'love', 'romance', 'Dating App', 'pyaar', 'swipe', 'girlfriend', 'relationship']) {
      const results = searchPlayStoreApps(q);
      expect(results[0]?.id, `query "${q}"`).toBe('dating');
      expect(results[0]?.name).toBe('DilSe');
    }
  });

  it('every app has synonym keywords and Hinglish searches find the right app first', () => {
    for (const app of PLAY_STORE_APPS) {
      expect(app.keywords.length, app.id).toBeGreaterThanOrEqual(5);
      expect(new Set(app.keywords).size, app.id).toBe(app.keywords.length);
    }
    const cases: Record<string, string> = {
      email: 'mail', naukri: 'work', taxi: 'travel', sharab: 'nightlife',
      khana: 'food', bag: 'inventory', kirana: 'shops', kiraya: 'house',
      loan: 'bank', bijli: 'bills', khabar: 'news', gang: 'underworld',
      berozgar: 'aid', chunav: 'election', thana: 'police', kapde: 'wardrobe',
      kutta: 'pets', petrol: 'car', instagram: 'indoregram',
    };
    for (const [q, id] of Object.entries(cases)) {
      expect(searchPlayStoreApps(q)[0]?.id, `query "${q}"`).toBe(id);
    }
  });

  it('search respects category/installed filters and the store HTML shows DilSe for "dating"', () => {
    expect(searchPlayStoreApps('dating', 'Finance')).toEqual([]);
    expect(searchPlayStoreApps('dating', 'Lifestyle')[0]?.id).toBe('dating');
    expect(searchPlayStoreApps('dating', 'Installed', new Set(['dating']))[0]?.id).toBe('dating');
    expect(searchPlayStoreApps('dating', 'Installed', new Set(['bank']))).toEqual([]);
    expect(searchPlayStoreApps('zzzzqqqq')).toEqual([]);
    expect(searchPlayStoreApps('')).toHaveLength(PLAY_STORE_APPS.length);

    const state = holder(6 * 1440 + 400);
    const html = playStoreCatalogueHtml({
      state, installed: new Set<string>(), downloading: new Set<string>(),
      rechargeActive: true, query: 'dating', category: 'All', detailId: '',
      storageFreeMb: 50000, downloadProgressHtml: () => '<div>downloading</div>',
    } as any);
    expect(html).toContain('DilSe');
    expect(html.indexOf('DilSe')).toBeLessThan(html.indexOf('IndoreGram') === -1 ? Infinity : html.indexOf('IndoreGram'));
  });
});
