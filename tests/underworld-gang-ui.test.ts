import { describe, expect, it } from 'vitest';
import { gangAppHtml, playStoreHtml, rangdariHtml } from '../client/gang-phone';
import { Simulation } from '../shared/sim';
import { createSnapshot } from '../server/snapshot';

const button = (label: string, action: string, cls = '', attrs = '') =>
  `<button type="button" data-action="${action}" class="${cls}" ${attrs}>${label}</button>`;

const rangdari = {
  controlled: [{ id: 'garage' }], collectedToday: 900, totalCollected: 2700, heat: 65,
  targets: [{ id: 'garage', buildingId: 'garage', name: 'Patel Motors garage', territory: 'malwa', overdue: true, amount: 600, collections: 3, totalCollected: 2700 }],
  live: [{ id: 'inc-1', gang: 'sarafa', amount: 800, name: 'Rajwada chaat', expiresAt: 1300 }],
};

describe('gang cartel dashboard', () => {
  it('shows funds, quota, export, heat, heist and rangdari with preserved actions', () => {
    const html = gangAppHtml(
      { gangCareer: { gang: 'malwa' }, gangApp: { unlocked: ['malwa'], role: 'produce', heistResponse: 'pending' } },
      { minutes: 1200, ownGang: { budget: 42500, stock: 7, ingredients: 12, heat: 65, members: 8, productionTarget: 9, aiExportTarget: 13, lastExport: 11, lastSales: 10, lastRevenue: 12600, marketLog: 'Kilo Auto market review day 4: export 13, make 9', rangdari } },
      button,
    );
    expect(html).toContain('CARTEL DASHBOARD');
    expect(html).toContain('Gang funds: ₹42,500');
    expect(html).toContain('Daily production target: 9 packets');
    expect(html).toContain('OUTSIDER EXPORT');
    expect(html).toContain('13 packets/day');
    expect(html).toContain('LAST EXPORT');
    expect(html).toContain('11 packets');
    expect(html).toContain('Police heat');
    expect(html).toContain('65/100');
    expect(html).toContain('Raid risk');
    expect(html).toContain('Plan Heist');
    expect(html).toContain('Rangdari / Hafta');
    expect(html).toContain('Controlled spots: 1');
    for (const action of ['gang-role-produce', 'gang-role-sell', 'gang-heist-yes', 'gang-heist-no', 'rangdari-collect', 'rangdari-live-waypoint', 'rangdari-respond']) {
      expect(html).toContain(`data-action="${action}"`);
    }
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('data-rangdari-action="defend"');
    expect(html).toContain('data-rangdari-action="join"');
    expect(html).toContain('data-rangdari-action="tip"');
  });

  it('locked gang app keeps the invitation-code unlock flow', () => {
    (globalThis as any).sessionStorage = { getItem: () => 'MAL-12345', setItem: () => {} };
    const html = gangAppHtml(
      { gangCareer: { gang: 'sarafa' }, gangApp: { unlocked: [] } },
      { minutes: 0, ownGang: {} },
      button,
    );
    expect(html).toContain('Enter the invitation code shown in Underworld.');
    expect(html).toContain('id="gang-code"');
    expect(html).toContain('value="MAL-12345"');
    expect(html).toContain('data-action="gang-unlock"');
  });

  it('rangdari empty state and play store gang rows keep their actions', () => {
    expect(rangdariHtml({}, { minutes: 0 }, button)).toContain('No hafta ledger yet');
    const store = playStoreHtml(
      { gangCareer: { gang: 'malwa' }, gangApp: { installed: [], unlocked: [], rechargeUntil: 99 } },
      { minutes: 0 },
      button,
    );
    expect(store).toContain('Download Malwa app');
    expect(store).toContain('data-action="gang-download"');
    expect(store).toContain('Not joined — join in Underworld first');
  });

  it('snapshot exposes export fields only to the unlocked own gang', () => {
    const sim = new Simulation();
    sim.addPlayer('p', 'Crew member', 'male');
    sim.addPlayer('q', 'Outsider', 'female');
    const p: any = sim.state.players.p;
    p.gangCareer = { gang: 'malwa', joinedAt: 0 };
    p.gangApp = { installed: ['malwa_app'], unlocked: ['malwa'], codes: {}, role: 'sell' };
    const faction: any = (sim.state as any).gangs.factions.malwa;
    Object.assign(faction, { aiExportTarget: 13, lastExport: 11, lastSales: 10, lastRevenue: 12600, productionTarget: 9 });
    const mine: any = createSnapshot(sim.state, 'p', undefined).state;
    expect(mine.ownGang).toMatchObject({ gang: 'malwa', aiExportTarget: 13, lastExport: 11, lastSales: 10, lastRevenue: 12600, productionTarget: 9 });
    const theirs: any = createSnapshot(sim.state, 'q', undefined).state;
    expect(theirs.ownGang).toBeUndefined();
  });
});
