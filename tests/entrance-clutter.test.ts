import { describe, expect, it } from 'vitest';
import { TOWN, STREET_PROPS } from '../shared/world';
import { GANGS } from '../shared/gang-world';
import { appNeedsRecharge, hasActiveRecharge, PLAY_STORE_APP_IDS } from '../shared/play-store';
import { Simulation } from '../shared/sim';

describe('building entrance clutter', () => {
  it('no street prop or gang hatch stacks on a building doorway', () => {
    for (const b of TOWN.buildings) {
      for (const p of STREET_PROPS) {
        const d = Math.hypot(p.x + (p.w || 1) / 2 - b.door.x, p.y + (p.h || 1) / 2 - b.door.y);
        expect(d, `${p.id} too close to ${b.id} door`).toBeGreaterThanOrEqual(4);
      }
      for (const g of Object.values(GANGS)) {
        const d = Math.hypot(g.entrance.x - b.door.x, g.entrance.y - b.door.y);
        expect(d, `${g.id} hatch too close to ${b.id} door`).toBeGreaterThanOrEqual(6);
      }
    }
  });
  it('Sarafa entrance is clear: bench west, hatch in the east side alley', () => {
    const sarafa = TOWN.buildings.find(b => b.id === 'sarafa')!;
    const bench = STREET_PROPS.find(p => p.id === 'sarafa-bench')!;
    expect(bench.x + (bench.w || 1)).toBeLessThan(sarafa.x);
    expect(GANGS.sarafa.entrance.x).toBeGreaterThan(sarafa.x + sarafa.w);
  });
});

describe('Play Store downloads need active recharge', () => {
  it('every app needs recharge, expiry day is inactive', () => {
    for (const id of PLAY_STORE_APP_IDS) expect(appNeedsRecharge(id)).toBe(true);
    expect(hasActiveRecharge(undefined, 0)).toBe(false);
    expect(hasActiveRecharge(28, 27 * 1440)).toBe(true);
    expect(hasActiveRecharge(28, 28 * 1440)).toBe(false);
  });
  it('server refuses download without recharge, allows with it', () => {
    const sim = new Simulation(); sim.addPlayer('p1', 'Test', 'male' as any);
    const p: any = (sim as any).state.players.p1; p.cash = 5000;
    expect(sim.command('p1', { type: 'phoneAppDownload', app: 'bank' } as any)).toContain('recharge');
    expect(p.phoneApps ?? []).not.toContain('bank');
    expect(sim.command('p1', { type: 'rechargeBuy' } as any)).toBe('OK');
    expect(sim.command('p1', { type: 'phoneAppDownload', app: 'bank' } as any)).toBe('OK');
    expect(p.phoneApps).toContain('bank');
    // Expired recharge refuses again.
    p.gangApp.rechargeUntil = Math.floor((sim as any).state.minutes / 1440);
    expect(sim.command('p1', { type: 'phoneAppDownload', app: 'work' } as any)).toContain('recharge');
  });
});

import { businessParkingLot, migrateParking, vehicleInBusinessLot } from '../shared/parking';
import { escortStepFactor } from '../shared/elections';
describe('business parking lots + escort smoothing', () => {
  it('cafe lot has neat spaced bays and migration moves scattered cafe vehicles there', () => {
    const lot = businessParkingLot('cafe');
    expect(lot.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < lot.length; i++) for (let j = i + 1; j < lot.length; j++)
      expect(Math.hypot(lot[i].x - lot[j].x, lot[i].y - lot[j].y)).toBeGreaterThanOrEqual(3.2);
    const sim = new Simulation(); const st: any = (sim as any).state;
    st.vehicles.push({ id: 'cafe-scooter-x', kind: 'scooter', name: 'Cafe scooter', x: 119, y: 74, zone: 'town', facing: 'right', fuel: 90, health: 100, companyId: 'cafe', assignedTo: 'food_courier', parking: { x: 119, y: 74, road: { x: 119, y: 76 }, facing: 'right', manual: true, parkedBy: 'food_courier' } });
    migrateParking(st);
    const v = st.vehicles.find((x: any) => x.id === 'cafe-scooter-x');
    expect(vehicleInBusinessLot(v)).toBe(true);
  });
  it('escort SUV deadband holds still, approach is proportional', () => {
    expect(escortStepFactor(1)).toBe(0);
    expect(escortStepFactor(1.6)).toBe(0);
    expect(escortStepFactor(4)).toBeGreaterThan(0);
    expect(escortStepFactor(4)).toBeLessThan(escortStepFactor(8));
    expect(escortStepFactor(20)).toBe(1);
  });
});
import { tipSplit } from '../shared/restaurant';
describe('tip split', () => {
  it('95% rider, 5% restaurant treasury', () => {
    expect(tipSplit(20)).toEqual({ rider: 19, treasury: 1 });
    expect(tipSplit(15)).toEqual({ rider: 14.25, treasury: 0.75 });
    expect(tipSplit(0)).toEqual({ rider: 0, treasury: 0 });
  });
});
