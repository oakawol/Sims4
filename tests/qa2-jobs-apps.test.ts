import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { employmentDailyPay, overtimeReplyIntent, replyWorkEmail } from '../shared/employment';
import { careerDailyPay, payslipBreakup } from '../shared/work-rewards';
import { placeHours } from '../shared/place-hours';
import { TOWN } from '../shared/world';
import { mapCategoryOf, placeOpenStatus } from '../client/indore-maps-ui';
import { fullMapCategoryOf, openStatus, buildMapPlaces } from '../client/full-map-logic';
import { installedPhoneApps, isPhoneAppInstalled } from '../client/phone-apps';
import { playerBills } from '../shared/bills';

const emptyStorage = { getItem: () => null, setItem: () => {} };

describe('QA2 bug 11: design salary', () => {
  it('coder ₹1,330/day gross, police above old ₹422, NPC career pay matches', () => {
    expect(employmentDailyPay('coder')).toBe(1330);
    expect(employmentDailyPay('police')).toBe(1080);
    expect(employmentDailyPay('police')).toBeGreaterThan(422);
    expect(careerDailyPay('coder')).toBe(1330);
    expect(payslipBreakup(1330)).toEqual({ gross: 1330, tax: 67, pf: 27, net: 1236, taxRate: 0.05 });
  });

  it('fresh coder contract, employer funds gross, tax+PF breakup in ledger', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('worker', 'Worker', 'male');
    sim.state.minutes = 600; sim.state.eventsEnabled = false;
    expect(sim.command(p.id, { type: 'job', role: 'coder' })).toContain('Hired');
    expect(p.salary).toBe(1330);
    const employerBefore = sim.state.stock.office.cash;
    const cashBefore = p.cash;
    Object.assign(p, { zone: 'office', x: 3, y: 5.7 });
    expect(sim.command(p.id, { type: 'work' })).toContain('Task started');
    sim.tick(12.25);
    const entry = sim.state.ledger.find(e => e.actor === p.id && e.reason.includes('gross ₹'))!;
    expect(entry).toBeTruthy();
    expect(entry.reason).toMatch(/salary tax \d+% ₹\d+ to Community Aid · PF 2% ₹\d+ · net ₹\d+/);
    const gross = Number(entry.reason.match(/gross ₹(\d+)/)![1]);
    // Employer paid the gross (plus any uniform bonus gross), aid got tax.
    expect(employerBefore - sim.state.stock.office.cash).toBeGreaterThanOrEqual(gross);
expect(sim.state.communityAid.ledger.some((e: never) => (e as {kind?:string,actor?:string}).kind === 'salary-tax' && (e as {actor?:string}).actor === p.id)).toBe(true);
    expect(p.cash - cashBefore).toBeGreaterThan(0);
    expect(p.cash - cashBefore).toBeLessThan(gross + 20); // net, not gross+tax minted
    expect(p.pfBalance || 0).toBeGreaterThan(0);
  });
});

describe('QA2 bug 12: overtime negation', () => {
  it('decline detection beats accept words; genuine accepts still work', () => {
    expect(overtimeReplyIntent('Sorry, I cannot accept this overtime')).toBe('decline');
    expect(overtimeReplyIntent("I can't accept today")).toBe('decline');
    expect(overtimeReplyIntent('nahi, aaj nahi aa paunga')).toBe('decline');
    expect(overtimeReplyIntent('Sorry, not possible today')).toBe('decline');
    expect(overtimeReplyIntent('no thanks')).toBe('decline');
    expect(overtimeReplyIntent('accept')).toBe('accept');
    expect(overtimeReplyIntent('haan, karunga')).toBe('accept');
    expect(overtimeReplyIntent('no problem, accept')).toBe('accept');
    expect(overtimeReplyIntent('sorry for the late reply, accept')).toBe('accept');
  });

  it('replying cannot-accept to a live offer declines it', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('worker', 'Worker', 'male');
    sim.state.minutes = 5 * 1440 + 600; // Saturday 10:00
    sim.state.eventsEnabled = false;
    sim.command(p.id, { type: 'job', role: 'coder' });
    const email = {
      id: 'ot-1', playerId: p.id, kind: 'overtime' as const, subject: 'Saturday overtime?',
      body: 'offer', at: sim.state.minutes, workplaceRole: 'coder' as const,
      source: 'authored' as const, needsReply: true, replies: [],
      overtime: { day: 5, week: 0, status: 'offered' as const, payMultiplier: 1.5, dailyPay: 1330 },
    };
    sim.state.workEmails = [email as never];
    replyWorkEmail(sim.state, p, 'ot-1', 'Sorry, I cannot accept this overtime');
    expect(email.overtime.status).toBe('declined');
  });
});

describe('QA2 bug 14: map hours and Joshi category', () => {
  const building = (id: string) => TOWN.buildings.find(b => b.id === id)!;

  it('real hours per place, no generic 06:00–22:00', () => {
    expect(placeHours('cafe', 'cafe', 23 * 60)).toMatchObject({ open: true });
    expect(placeHours('cafe', 'cafe', 23 * 60).label).toContain('06:00–24:00');
    expect(placeHours('cafe', 'cafe', 5 * 60).open).toBe(false);
    expect(placeHours('school', 'school', 10 * 60).label).toContain('08:30–14:30');
    expect(placeHours('school', 'school', 10 * 60).label).toContain('Mon–Sat');
    expect(placeHours('school', 'school', 6 * 1440 + 10 * 60).open).toBe(false); // Sunday
    expect(placeHours('bank', 'bank', 12 * 60).label).toContain('09:00–17:00');
    expect(placeHours('bank', 'bank', 20 * 60).open).toBe(false);
    expect(placeHours('petrol', 'petrol', 3 * 60).open).toBe(true);
    expect(placeHours('hospital', 'hospital', 3 * 60).label).toContain('24 hours');
    expect(placeHours('police', 'police', 3 * 60).open).toBe(true);
    expect(placeHours('bar', 'bar', 17 * 60).label).toContain('16:00–24:00');
    expect(placeHours('nightclub', 'nightclub', 23 * 60).label).toContain('20:00–04:00');
    expect(placeHours('mandir', 'mandir', 7 * 60).open).toBe(true);
    expect(placeHours('mandir', 'mandir', 11 * 60).open).toBe(false);
    expect(placeHours('masjid', 'masjid', 20 * 60).label).toContain('19:00–22:00');
    for (const b of TOWN.buildings) {
      expect(placeOpenStatus(b, 12 * 60).label).not.toContain('06:00–22:00');
    }
  });

  it('Joshi Jewellery is shopping, food is only Aangan', () => {
    expect(mapCategoryOf(building('poha'))).toBe('shops');
    expect(mapCategoryOf(building('cafe'))).toBe('food');
    const food = TOWN.buildings.filter(b => mapCategoryOf(b) === 'food').map(b => b.id);
    expect(food).toEqual(['cafe']);
    expect(fullMapCategoryOf(building('poha'))).not.toBe('food');
    const places = buildMapPlaces(TOWN.buildings, TOWN.busStops, TOWN.roads, {});
    expect(openStatus(places.find(p => p.id === 'cafe')!, 23 * 60).open).toBe(true);
    expect(openStatus(places.find(p => p.id === 'bank')!, 20 * 60).label).toContain('09:00–17:00');
  });
});

describe('QA2 bug 15: recharge validation and server apps', () => {
  it('invalid pack:99 / price errors with no charge; valid packs still work', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('p1', 'Resident', 'male');
    p.cash = 5000;
    expect(sim.command(p.id, { type: 'rechargeBuy', pack: 99 } as never)).toContain('Invalid recharge pack');
    expect(p.cash).toBe(5000);
    expect(sim.command(p.id, { type: 'rechargeBuy', pack: 1.5 } as never)).toContain('Invalid');
    expect(sim.command(p.id, { type: 'rechargeBuy', price: 999 } as never)).toContain('Invalid');
    expect(p.cash).toBe(5000);
    expect(sim.command(p.id, { type: 'rechargeBuy', pack: 0 } as never)).toBe('OK');
    expect(p.cash).toBe(5000 - 149);
  });

  it('downloaded apps render from server phoneApps on a fresh browser', () => {
    // Empty localStorage (another browser) + server list => installed.
    expect(isPhoneAppInstalled('p1', 'bank', emptyStorage, ['bank', 'work'])).toBe(true);
    expect(isPhoneAppInstalled('p1', 'news', emptyStorage, ['bank'])).toBe(false);
    expect([...installedPhoneApps('p1', emptyStorage, ['bank'])]).toContain('bank');
    // Removed apps in a legacy server list never render.
    expect(isPhoneAppInstalled('p1', 'nightlife', emptyStorage, ['nightlife'])).toBe(false);
  });

  it('server download checks storage-full and uninstall removes server app', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('p1', 'Resident', 'male');
    p.cash = 5000;
    expect(sim.command(p.id, { type: 'rechargeBuy', pack: 2 } as never)).toBe('OK');
    // A bloated legacy server list fills the 64 GB phone: the server must
    // refuse the download whatever the client claims.
    (p as never as { phoneApps: string[] }).phoneApps =
      Array.from({ length: 650 }, (_, i) => `legacy-app-${i}`);
    expect(sim.command(p.id, { type: 'phoneAppDownload', app: 'indoregram' } as never))
      .toContain('Not enough phone storage');
    expect((p as never as { phoneApps: string[] }).phoneApps).not.toContain('indoregram');
    (p as never as { phoneApps: string[] }).phoneApps = ['bank'];
    expect(sim.command(p.id, { type: 'phoneAppDownload', app: 'indoregram' } as never)).toBe('OK');
    expect((p as never as { phoneApps: string[] }).phoneApps).toContain('indoregram');
    expect(sim.command(p.id, { type: 'phoneAppUninstall', app: 'indoregram' } as never)).toBe('OK');
    expect((p as never as { phoneApps: string[] }).phoneApps).not.toContain('indoregram');
  });
});

describe('QA2 bug 16: advance bill cap', () => {
  it('rent can be advanced one period only; second advance is refused, no drain', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('p1', 'Resident', 'male');
    p.cash = 20000; p.bank = 20000;
    const rentBill = () => playerBills(sim.state, p).find(b => b.source === 'rent_due')!;
    expect(sim.command(p.id, { type: 'payBill', billId: rentBill().id, source: 'cash' })).toContain('Paid');
    const cashAfterOne = p.cash;
    const second = sim.command(p.id, { type: 'payBill', billId: rentBill().id, source: 'cash' });
    expect(second).toContain('Advance limit');
    expect(p.cash).toBe(cashAfterOne);
    // Once inside the next period window, advance works again.
    sim.state.minutes += 7 * 1440;
    expect(sim.command(p.id, { type: 'payBill', billId: rentBill().id, source: 'cash' })).toContain('Paid');
  });

  it('electricity advance is capped at one period too', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('p1', 'Resident', 'male');
    p.cash = 20000;
    const bijliBill = () => playerBills(sim.state, p).find(b => b.source === 'electricity_due')!;
    expect(sim.command(p.id, { type: 'payBill', billId: bijliBill().id, source: 'cash' })).toContain('Paid');
    const cashAfterOne = p.cash;
    expect(sim.command(p.id, { type: 'payBill', billId: bijliBill().id, source: 'cash' })).toContain('Advance limit');
    expect(p.cash).toBe(cashAfterOne);
  });
});
