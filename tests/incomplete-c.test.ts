import { describe, expect, it } from 'vitest';
import { weatherEffects, weatherForDay } from '../shared/town-life';
import { movementSpeed } from '../shared/movement';
import { appNeedsRecharge } from '../shared/play-store';
import { Simulation } from '../shared/sim';
import { gangInvitationCode } from '../shared/gang-apps';
import { planHeist } from '../shared/gang-heist';
import { building } from '../shared/world';

describe('weather gameplay effects', () => {
  it('rain slows walking, umbrella helps, fog cuts visibility, heat raises thirst', () => {
    expect(weatherEffects('rain').walkSpeed).toBeLessThan(1);
    expect(weatherEffects('rain').taxiDemand).toBeGreaterThan(1);
    expect(weatherEffects('fog').visibility).toBeLessThan(0.6);
    expect(weatherEffects('fog').vehicleSpeed).toBeLessThan(weatherEffects('sunny').vehicleSpeed);
    expect(weatherEffects('heat').thirstRate).toBeGreaterThan(2);
    const sim = new Simulation(); sim.addPlayer('p1', 'Test', 'male' as any);
    const p: any = (sim as any).state.players.p1; p.zone = 'town';
    const dry = movementSpeed(p, undefined, false, 'sunny');
    const wet = movementSpeed(p, undefined, false, 'rain');
    p.inventory.umbrella = 1;
    const withUmbrella = movementSpeed(p, undefined, false, 'rain');
    expect(wet).toBeLessThan(dry);
    expect(withUmbrella).toBeGreaterThan(wet);
    expect(weatherForDay(3).kind).toBeTruthy();
  });
});

describe('recharge gating downloads sensibly', () => {
  it('essential apps free, social/underworld need recharge', () => {
    for (const id of ['bank', 'work', 'bills', 'mail', 'food', 'travel', 'aid']) expect(appNeedsRecharge(id)).toBe(false);
    for (const id of ['dating', 'indoregram', 'underworld', 'nightlife']) expect(appNeedsRecharge(id)).toBe(true);
  });
});

describe('gang app server checks + role', () => {
  it('download/unlock/role require joined gang, recharge, parcel and code', () => {
    const sim = new Simulation(); sim.addPlayer('p1', 'Test', 'male' as any);
    const st: any = (sim as any).state; const p: any = st.players.p1;
    // Not joined: download refused even with recharge.
    p.cash = 5000;
    expect(sim.command('p1', { type: 'rechargeBuy' } as any)).toBe('OK');
    expect(sim.command('p1', { type: 'appDownload', gang: 'malwa' } as any)).toContain('join');
    // Joined but wrong gang app refused.
    p.gangCareer = { gang: 'malwa', joinedAt: st.minutes };
    expect(sim.command('p1', { type: 'appDownload', gang: 'sarafa' } as any)).toContain('join');
    expect(sim.command('p1', { type: 'appDownload', gang: 'malwa' } as any)).toBe('OK');
    // Role locked until unlock; wrong code refused; right code unlocks.
    expect(sim.command('p1', { type: 'gangRole', role: 'sell' } as any)).toContain('locked');
    expect(sim.command('p1', { type: 'gangAppUnlock', gang: 'malwa', code: 'WRONG' } as any)).toContain('Invalid');
    expect(sim.command('p1', { type: 'gangAppUnlock', gang: 'malwa', code: gangInvitationCode('malwa', 'p1') } as any)).toBe('OK');
    expect(sim.command('p1', { type: 'gangRole', role: 'produce' } as any)).toContain('Produce');
    expect(p.gangApp.role).toBe('produce');
  });
  it('recharge extends instead of shortening', () => {
    const sim = new Simulation(); sim.addPlayer('p1', 'Test', 'male' as any);
    const p: any = (sim as any).state.players.p1; p.cash = 5000;
    sim.command('p1', { type: 'rechargeBuy', pack: 2 } as any);
    const until = p.gangApp.rechargeUntil;
    sim.command('p1', { type: 'rechargeBuy', pack: 0 } as any);
    expect(p.gangApp.rechargeUntil).toBe(until + 28);
  });
});

describe('physical heist, no double-dip', () => {
  it('accepting does not instantly pay; settlement takes loot from fund once', () => {
    // Find a malwa heist day that gang wins with a rich fund.
    let day = -1;
    for (let d = 3; d < 400; d += 8) { const h = planHeist('malwa', d, 200000); if (h?.gangWins) { day = d; break; } }
    expect(day).toBeGreaterThan(0);
    const sim = new Simulation(); sim.addPlayer('p1', 'Test', 'male' as any);
    const st: any = (sim as any).state; const p: any = st.players.p1;
    st.minutes = day * 1440 + 1200; // 20:00 heist day
    st.communityAid = { ...(st.communityAid || {}), balance: 200000 };
    p.gangCareer = { gang: 'malwa', joinedAt: st.minutes };
    p.gangApp = { installed: ['malwa_app'], unlocked: ['malwa'], codes: {}, rechargeUntil: day + 30, role: 'sell' };
    const cashBefore = p.cash;
    const reply = sim.command('p1', { type: 'gangHeistRespond', accept: true } as any);
    expect(reply).toContain('Community Aid Bhavan');
    expect(p.cash).toBe(cashBefore); // no instant loot
    expect(st.communityAid.balance).toBe(200000); // fund untouched until raid
    // Player shows up at the bhavan door and time passes past 21:00 raid.
    const door = building('community_aid')!.door;
    Object.assign(p, { zone: 'town', x: door.x, y: door.y + 2 });
    const loot = planHeist('malwa', day, 200000)!.loot;
    sim.tick(90);
    // Loot left the fund exactly once (not loot + player share again).
    expect(st.heistRuns['malwa:' + day].lootPaid).toBe(loot);
    expect(st.communityAid.balance).toBeGreaterThanOrEqual(200000 - loot - 10000); // other aid payouts may also run
    expect(p.cash).toBeGreaterThan(cashBefore); // share paid from gang budget
    expect(st.heistRuns['malwa:' + day].settled).toBe(true);
  });
});
