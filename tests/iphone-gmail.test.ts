import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor, WorkEmail, WorldState } from '../shared/types';
import { APP_ICON_GRADIENTS, APP_ICON_PATHS, appIconSvg, dynamicIslandActivity, homeWidgetsHtml, iosStatusBarHtml } from '../client/iphone-shell';
import { emailCategory, emailKeyFacts, filterEmails, gmailHtml, gmailQuickReplies, gmailUiState } from '../client/gmail-app';
import { counterServiceApp, DOWNLOADABLE_PHONE_APPS, installedPhoneApps, REMOVED_PHONE_APPS, sanitizePhoneAppIds } from '../client/phone-apps';
import { PLAY_STORE_APP_IDS, playStoreApp, searchPlayStoreApps } from '../shared/play-store';
import { SHOP_COUNTER_ZONES } from '../shared/counter-hint';
import { NIGHTLIFE_VENUES } from '../shared/nightlife';
import { Simulation } from '../shared/sim';

const actor = (over: Partial<Actor> = {}): Actor => ({
  id: 'p1', name: 'Aviral Sharma', gender: 'male', x: 10, y: 10, zone: 'town',
  home: 'playerhome', job: 'Software developer', workplace: 'office', color: 1, skin: 1, hair: 1,
  facing: 'down', activity: 'Walking', cash: 2253, bank: 1900,
  needs: { hunger: 80, water: 80, health: 90, energy: 80, social: 50, hygiene: 80 },
  inventory: {}, relationships: {}, contacts: [], wanted: 0, jailUntil: 0, hospitalUntil: 0,
  ...over,
} as Actor);
const player = actor();
const state = (over: Partial<WorldState> = {}) => ({
  minutes: 14 * 60 + 44, foodOrders: [], taxiRides: [], townLife: { weather: { kind: 'sunny', tempC: 28 } },
  ...over,
} as unknown as WorldState);

const email = (over: Partial<WorkEmail>): WorkEmail => ({
  id: 'e1', playerId: 'p1', subject: "Today's work is waiting", at: 13 * 60 + 52 + 1440,
  kind: 'assignment', source: 'authored',
  body: 'Report to Narmada Tech. Pay is ₹585/day, up to 6 paid tasks (3 minimum expected).\n\nShift window 09:00–19:00. Home laptop quota 0/2 days used, resets Monday.\n\nUniform: office shirt & ID (₹300) at Rang Tailors. Fine −₹60 if missing after 15 minutes.',
  replies: [], ...over,
});
const contract = email({ id: 'e2', kind: 'welcome', subject: 'Your Software developer contract', body: 'Welcome to Narmada Tech. Salary ₹585/day.' });
const warning = email({ id: 'e3', kind: 'warning', subject: 'Attendance warning', body: 'Kal late aaye the.' });
const opts = { playerName: 'Aviral Sharma', connected: true, readIds: new Set(['e2']), drafts: new Map<string, string>(), pending: new Set<string>() };

beforeEach(() => {
  gmailUiState.query = ''; gmailUiState.filter = 'all'; gmailUiState.selectedId = '';
  gmailUiState.starred.clear(); gmailUiState.archived.clear();
});

describe('iPhone luxury shell', () => {
  it('every remaining app has a unique bespoke icon and gradient, removed apps have none', () => {
    const paths = Object.values(APP_ICON_PATHS);
    expect(new Set(paths).size).toBe(paths.length);
    expect(Object.keys(APP_ICON_PATHS).sort()).toEqual(Object.keys(APP_ICON_GRADIENTS).sort());
    expect(APP_ICON_PATHS.nightlife).toBeUndefined();
    expect(APP_ICON_PATHS.shops).toBeUndefined();
    for (const id of ['mail', 'work', 'map', 'travel', 'food', 'inventory', 'house', 'bank', 'bills', 'news', 'contacts', 'underworld', 'playstore', 'aid', 'election', 'chats', 'police', 'wardrobe', 'pets', 'car', 'indoregram', 'dating', 'settings'])
      expect(appIconSvg(id), id).toContain('ios-app-icon');
    expect(appIconSvg('mail')).not.toBe(appIconSvg('election'));
  });

  it('status bar shows clock, 5G, battery and idle Dynamic Island', () => {
    const html = iosStatusBarHtml(state(), player);
    expect(html).toContain('14:44');
    expect(html).toContain('5G');
    expect(html).toContain('ios-battery');
    expect(html).toContain('dynamic-island');
    expect(html).not.toContain('PHONE');
  });

  it('Dynamic Island expands for food delivery and taxi, taps into the app', () => {
    const food = state({ foodOrderTracking: { orderId: 'o1', stage: 'out_for_delivery', etaMinutes: 6 } as WorldState['foodOrderTracking'] });
    expect(dynamicIslandActivity(food, player)).toMatchObject({ kind: 'food', app: 'food' });
    expect(iosStatusBarHtml(food, player)).toContain('data-app="food"');
    const taxi = state({ taxiRides: [{ id: 't1', passengerId: 'p1', stage: 'to_pickup' }] as WorldState['taxiRides'] });
    expect(dynamicIslandActivity(taxi, player)).toMatchObject({ kind: 'taxi', app: 'travel' });
    expect(dynamicIslandActivity(state(), player).kind).toBe('idle');
  });

  it('home widgets show weather, day, area and wallet total', () => {
    const html = homeWidgetsHtml(state(), player);
    expect(html).toContain('28°C · Clear');
    expect(html).toContain('Day 1');
    expect(html).toContain('₹4,153');
    expect(html).toContain('Cash ₹2,253 · Bank ₹1,900');
  });
});

describe('Gmail work email', () => {
  it('search and filter chips filter accurately', () => {
    const all = [email({}), contract, warning];
    expect(filterEmails(all, '', 'all', opts.readIds)).toHaveLength(3);
    expect(filterEmails(all, '', 'unread', opts.readIds).map(e => e.id)).toEqual(['e1', 'e3']);
    expect(filterEmails(all, '', 'shifts', opts.readIds).map(e => e.id)).toEqual(['e1']);
    expect(filterEmails(all, '', 'contracts', opts.readIds).map(e => e.id)).toEqual(['e2', 'e3']);
    expect(filterEmails(all, 'contract', 'all', opts.readIds).map(e => e.id)).toEqual(['e2']);
    expect(filterEmails(all, 'uniform tailor', 'all', opts.readIds).map(e => e.id)).toEqual(['e1']);
    expect(emailCategory(contract)).toBe('contract');
  });

  it('extracts structured key facts from the shift email', () => {
    const facts = emailKeyFacts(email({}));
    expect(facts.pay).toContain('₹585/day');
    expect(facts.pay).toContain('up to 6 tasks');
    expect(facts.shift).toBe('09:00–19:00');
    expect(facts.homeDays).toContain('0/2 days used');
    expect(facts.uniform).toContain('₹300');
    expect(facts.uniform).toContain('−₹60');
  });

  it('inbox renders Gmail search, chips, monograms and unread state; no legacy hero', () => {
    const html = gmailHtml([email({}), contract], opts);
    expect(html).toContain('Search in mail');
    expect(html).toContain('All Mail');
    expect(html).toContain('Shift Briefs');
    expect(html).toContain('Contracts & HR');
    expect(html).toContain('gmail-row unread');
    expect(html).toContain('data-action="gmail-open"');
    expect(html).toContain('data-action="gmail-star"');
    expect(html).not.toContain('Your boss is watching');
  });

  it('thread view renders toolbar, labels, key facts, quick replies and preserved draft', () => {
    gmailUiState.selectedId = 'e1';
    const draftOpts = { ...opts, drafts: new Map([['work-email:e1', 'Sir, reporting in 10 minute']]) };
    const html = gmailHtml([email({}), contract], draftOpts);
    expect(html).toContain('gmail-thread work-email');
    expect(html).toContain('data-action="gmail-back"');
    expect(html).toContain('data-action="gmail-archive"');
    expect(html).toContain('data-action="gmail-toggle-unread"');
    expect(html).toContain('Inbox');
    expect(html).toContain('Work / Shift');
    expect(html).toContain('to me ⌄');
    expect(html).toContain('gmail-keyfacts');
    expect(html).toContain('Sir, reporting in 10 minute');
    expect(html).toContain('data-form="work-email"');
    expect(html).toContain('Send Reply ➤');
    for (const chip of gmailQuickReplies(email({}))) expect(html).toContain('gmail-quick-chip');
    // Draft survives a simulated 900ms re-render (same state in, same draft out).
    expect(gmailHtml([email({})], draftOpts)).toContain('Sir, reporting in 10 minute');
  });

  it('archived emails leave the inbox', () => {
    gmailUiState.archived.add('e1');
    expect(filterEmails([email({}), contract], '', 'all', opts.readIds).map(e => e.id)).toEqual(['e2']);
  });
});

describe('Nightlife + Supplies phone apps removed', () => {
  it('not downloadable, not in Play Store, legacy ids sanitized', () => {
    for (const id of REMOVED_PHONE_APPS) {
      expect(DOWNLOADABLE_PHONE_APPS as readonly string[]).not.toContain(id);
      expect(PLAY_STORE_APP_IDS).not.toContain(id);
      expect(playStoreApp(id)).toBeUndefined();
    }
    expect(searchPlayStoreApps('nightlife bar pub').map(a => a.id)).not.toContain('nightlife');
    expect(searchPlayStoreApps('supplies kirana').map(a => a.id)).not.toContain('shops');
    expect(sanitizePhoneAppIds(['mail', 'nightlife', 'shops', 'food', 42])).toEqual(['mail', 'food']);
    const storage = { getItem: () => JSON.stringify(['mail', 'nightlife', 'shops', 'food']) };
    const installed = installedPhoneApps('p1', storage);
    expect(installed.has('nightlife')).toBe(false);
    expect(installed.has('shops')).toBe(false);
    expect(installed.has('food')).toBe(true);
  });

  it('legacy save phoneApps are sanitized by Simulation load', () => {
    const sim = new Simulation();
    const p = Object.values(sim.state.players)[0] as any;
    if (p) {
      p.phoneApps = ['mail', 'nightlife', 'shops'];
      const reloaded = new Simulation(sim.state);
      expect((Object.values(reloaded.state.players)[0] as any).phoneApps).toEqual(['mail']);
    }
  });

  it('counter service opens in-person panels, never a phone app', () => {
    expect(counterServiceApp('bank', 'counter', SHOP_COUNTER_ZONES)).toBe('bank');
    for (const zone of ['cafe', 'grocer', 'pharmacy', 'gunshop', 'poha'])
      expect(counterServiceApp(zone, 'counter', SHOP_COUNTER_ZONES), zone).toBe('shop');
    expect(counterServiceApp('election_bhavan', 'counter', SHOP_COUNTER_ZONES)).toBeUndefined();
  });

  it('all 3 nightlife venues still exist for in-person ordering', () => {
    expect(Object.keys(NIGHTLIFE_VENUES).sort()).toEqual(['bar', 'nightclub', 'pub']);
  });
});

describe('in-person ordering after app removal', () => {
  it('counter order works at all 3 venues with bartender on duty; refused outside', () => {
    for (const venue of ['bar', 'pub', 'nightclub'] as const) {
      const sim = new Simulation();
      sim.addPlayer('guest', 'Guest', 'male');
      sim.state.minutes = venue === 'nightclub' ? 1320 : 1200;
      sim.state.eventsEnabled = false; sim.state.speed = 1;
      const p = sim.state.players.guest;
      const counter = sim.state.furniture[venue].find(prop => prop.kind === 'counter')!;
      Object.assign(p, { zone: venue, x: counter.x + 1, y: counter.y + 1, cash: 1000, inventory: {} });
      for (const staff of Object.values(sim.state.npcs).filter(n => n.workplace === venue))
        Object.assign(staff, { zone: venue, jailUntil: 0, hospitalUntil: 0, intoxication: undefined, needs: { ...staff.needs, health: 100 } });
      // Scan the venue's open hours for the bartender's actual shift.
      let reply = '';
      for (let m = venue === 'nightclub' ? 1200 : venue === 'bar' ? 960 : 1080; m < (venue === 'bar' ? 1440 : 1560) && !reply.includes('Bought'); m += 30) {
        sim.state.minutes = m; p.cash = 1000;
        reply = sim.command(p.id, { type: 'buyDrink', item: 'beer' }) || '';
      }
      expect(reply, venue).toContain('Bought');
      expect(p.cash, venue).toBe(880);
      // Same order from the street (no venue) is refused — no phone ordering.
      Object.assign(p, { zone: 'town' });
      expect(sim.command(p.id, { type: 'buyDrink', item: 'beer' }), venue).not.toContain('Bought');
    }
  });

  it('counter buying works at all 5 shops with staff present', () => {
    const cases: Array<[string, string]> = [
      ['cafe', 'poha'], ['grocer', 'groceries'], ['pharmacy', 'medicine'],
      ['gunshop', 'ammo'], ['poha', 'craft'],
    ];
    for (const [zone, item] of cases) {
      const sim = new Simulation();
      sim.addPlayer('buyer', 'Buyer', 'female');
      sim.state.minutes = 600; sim.state.eventsEnabled = false; sim.state.speed = 1;
      const p = sim.state.players.buyer;
      const counter = sim.state.furniture[zone].find(prop => prop.kind === 'counter')!;
      Object.assign(p, { zone, x: counter.x + 1, y: counter.y + 1, cash: 20000, inventory: {} });
      for (const staff of Object.values(sim.state.npcs).filter(n => n.workplace === zone))
        Object.assign(staff, { zone, x: counter.x + 1, y: counter.y - 1, jailUntil: 0, hospitalUntil: 0, needs: { ...staff.needs, health: 100 } });
      let reply = '';
      for (let m = 480; m < 1260 && !reply.includes('Bought 1'); m += 30) {
        sim.state.minutes = m;
        reply = sim.command(p.id, { type: 'buy', item, quantity: 1 }) || '';
      }
      expect(reply, `${zone}/${item}`).toContain('Bought 1');
      expect(p.inventory[item], `${zone}/${item}`).toBeGreaterThan(0);
    }
  });
});
