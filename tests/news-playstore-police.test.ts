import { describe, expect, it } from 'vitest';
import { newsAppHtml, newsTrust, partitionNews } from '../client/news-app';
import { policePortalHtml, policePortalSummary, wantedLevel } from '../client/police-ui';
import { playStoreCatalogueHtml, playStoreGateState } from '../client/play-store-ui';

const news = (over: any = {}) => ({
  id: 'n1', title: 'Rajwada mein bheed', body: 'Log jama hue.', at: 1000, ...over,
});

describe('Indore Post: verified vs rumours', () => {
  it('afwah is rumour; khabar and plain town/police reports are verified', () => {
    expect(newsTrust(news({ kind: 'afwah' }))).toBe('rumour');
    expect(newsTrust(news({ kind: 'khabar' }))).toBe('verified');
    expect(newsTrust(news())).toBe('verified');
    expect(newsTrust(news({ suspect: 'p1' }))).toBe('verified');
  });

  it('breaking is only a fresh verified story, never a fresh rumour', () => {
    const freshRumour = news({ id: 'r', kind: 'afwah', at: 1190 });
    const staleVerified = news({ id: 'v', kind: 'khabar', at: 100 });
    expect(partitionNews([freshRumour, staleVerified], 1200).breaking).toBeUndefined();
    const freshVerified = news({ id: 'v2', kind: 'khabar', at: 1100 });
    expect(partitionNews([freshRumour, freshVerified], 1200).breaking?.id).toBe('v2');
  });

  it('renders masthead, breaking strip and clearly separated sections', () => {
    const html = newsAppHtml({
      minutes: 1200,
      news: [
        news({ id: 'v', kind: 'khabar', title: 'Verified <b>story</b>', sourceEventIds: ['e1'] }),
        news({ id: 'r', kind: 'afwah', title: 'Afwah wali baat', at: 1150 }),
      ],
    });
    expect(html).toContain('THE INDORE POST');
    expect(html).toContain('BREAKING');
    expect(html).toContain('data-breaking-id="v"');
    expect(html).toContain('Verified khabar');
    expect(html).toContain('Afwah · rumours');
    expect(html).toContain('data-news-trust="verified"');
    expect(html).toContain('data-news-trust="rumour"');
    expect(html).toContain('UNCONFIRMED');
    expect(html).toContain('based on 1 town record');
    expect(html).not.toContain('<b>story</b>'); // escaped
    // Verified section comes before the rumour section.
    expect(html.indexOf('Verified khabar')).toBeLessThan(html.indexOf('Afwah · rumours'));
  });

  it('empty edition still explains both sections', () => {
    const html = newsAppHtml({ minutes: 0, news: [] });
    expect(html).toContain('A quiet day in the neighbourhood.');
    expect(html).not.toContain('BREAKING');
  });
});

const player = (over: any = {}) => ({
  id: 'p1', name: 'Test', wanted: 0, jailUntil: 0, crimeMemory: [], ...over,
});
const state = (over: any = {}) => ({
  minutes: 2000, news: [], npcs: {}, policeTeams: [], ...over,
});

describe('Police citizen portal', () => {
  it('wanted: challan fine, surrender discount and preserved actions', () => {
    const p = player({
      wanted: 3,
      crimeMemory: [{ id: 'c1', kind: 'vehicle_theft', at: 1900, identified: true, witnessIds: [], wantedPoints: 2 }],
    });
    const summary = policePortalSummary(state() as any, p as any);
    expect(summary.fine).toBe(800); // wantedFine(3) = 200 + 2*300
    expect(summary.surrenderFine).toBe(560); // 70%
    expect(summary.sentence).toBe(210);
    expect(summary.surrenderSentence).toBe(147);
    expect(summary.active).toHaveLength(1);

    const html = policePortalHtml(state() as any, p as any, { shield: '<i></i>', pin: '<i></i>' });
    expect(html).toContain('CITIZEN PORTAL');
    expect(html).toContain('<h2>Wanted</h2>');
    expect(html).toContain('Challan / fine');
    expect(html).toContain('₹800');
    expect(html).toContain('₹560');
    expect(html).toContain('data-action="surrender"');
    expect(html).toContain('data-action="waypoint" data-id="police"');
    expect(html).toContain('data-police-case="c1"');
    expect(html).toContain('data-case-status="active"');
    expect(html).toContain('roadblocks ahead');
  });

  it('jailed: custody panel with release, no surrender button', () => {
    const p = player({ wanted: 2, jailUntil: 2000 + 95 });
    const html = policePortalHtml(state() as any, p as any);
    expect(html).toContain('<h2>In custody</h2>');
    expect(html).toContain('Custody / jail');
    expect(html).toContain('1h 35m');
    expect(html).not.toContain('data-action="surrender"');
    expect(html).toContain('data-action="waypoint"');
  });

  it('clear record: no fine due, no surrender, invalid wanted clamped', () => {
    expect(wantedLevel(99)).toBe(5);
    expect(wantedLevel(-2)).toBe(0);
    expect(wantedLevel('x' as any)).toBe(0);
    const html = policePortalHtml(state() as any, player() as any);
    expect(html).toContain('<h2>Record clear</h2>');
    expect(html).toContain('No challan outstanding');
    expect(html).not.toContain('data-action="surrender"');
  });

  it('settled cases and afwah reports naming the player stay labelled', () => {
    const p = player({
      crimeMemory: [{ id: 'c9', kind: 'assault', at: 100, identified: true, witnessIds: ['n1'], wantedPoints: 1, resolvedAt: 300 }],
    });
    const s = state({
      npcs: { n1: { name: 'Meera' } },
      news: [{ id: 'x', title: 'Charcha', body: 'Suna hai…', at: 400, suspect: 'p1', kind: 'afwah' }],
    });
    const html = policePortalHtml(s as any, p as any);
    expect(html).toContain('<h2>Record on file</h2>');
    expect(html).toContain('data-case-status="settled"');
    expect(html).toContain('Witnessed by Meera.');
    expect(html).toContain('AFWAH · UNCONFIRMED');
  });
});

describe('Play Store gates, charts and reviews', () => {
  const opts = (over: any = {}) => ({
    state: { minutes: 6 * 1440 + 400 }, installed: new Set(['chats']),
    downloading: new Set<string>(), rechargeActive: true, query: '', category: 'All',
    detailId: '', storageFreeMb: 50000, storageTotalMb: 65536,
    downloadProgressHtml: () => '<div>downloading</div>', ...over,
  });

  it('data gate blocks with the preserved recharge action', () => {
    const html = playStoreCatalogueHtml(opts({ rechargeActive: false }) as any);
    expect(html).toContain('data-gate="data"');
    expect(html).toContain('No mobile data');
    expect(html).toContain('data-action="recharge-buy"');
    expect(html).not.toContain('data-action="download-app"');
  });

  it('storage gate shows meter, low-storage warning and blocks install', () => {
    const gate = playStoreGateState(opts({ storageFreeMb: 100, storageTotalMb: 1000 }) as any);
    expect(gate.usedPct).toBe(90);
    expect(gate.lowStorage).toBe(true);
    const html = playStoreCatalogueHtml(opts({ detailId: 'indoregram', storageFreeMb: 10 }) as any);
    expect(html).toContain('data-gate="storage"');
    expect(html).toContain('Storage almost full');
    expect(html).toContain('Not enough storage');
    expect(html).toContain('No storage');
  });

  it('both gates ok: ranked top charts and install action preserved', () => {
    const html = playStoreCatalogueHtml(opts() as any);
    expect(html).toContain('Mobile data active');
    expect(html).toContain('Top charts');
    expect(html).toContain('data-chart-rank="1"');
    expect(html).toContain('data-chart-rank="5"');
    expect(html).toContain('data-action="download-app"');
    expect(html).toContain('data-action="store-open"');
    expect(html).toContain('data-action="store-category"');
  });

  it('detail reviews: summary, most-helpful badge, day+time stamps', () => {
    const html = playStoreCatalogueHtml(opts({ detailId: 'bank' }) as any);
    expect(html).toContain('Ratings and reviews');
    expect(html).toMatch(/\d+% of ratings are 4–5 stars/);
    expect(html).toContain('Most helpful');
    expect(html).toMatch(/Day \d+ · \d{2}:\d{2}/);
    expect(html).toContain('data-action="store-back"');
  });
});
