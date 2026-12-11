import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { BUSINESS_REVENUE_SOURCES, businessDailyRevenue, settleBusinessRevenue } from '../shared/business-revenue';

describe('business daily revenue', () => {
  it('Narmada Tech earns real client revenue, not zero', () => {
    const sim = new Simulation();
    const rev = businessDailyRevenue(sim.state, 'office', 3);
    const bill = Object.values(sim.state.npcs).filter(n => n.workplace === 'office')
      .reduce((t, n) => t + (n.salary || 0), 0);
    expect(bill).toBeGreaterThan(0);
    expect(rev).toBeGreaterThan(bill); // margin above salary bill
  });

  it('every private business earns; public departments do not', () => {
    const sim = new Simulation();
    for (const biz of Object.keys(BUSINESS_REVENUE_SOURCES)) {
      expect(businessDailyRevenue(sim.state, biz, 3), biz).toBeGreaterThan(0);
    }
    for (const dept of ['police', 'firestation', 'cleaner', 'road_depot', 'utility', 'election_bhavan', 'mayor_house', 'community_aid', 'mandir', 'masjid']) {
      expect(businessDailyRevenue(sim.state, dept, 3), dept).toBe(0);
    }
  });

  it('settlement credits tills, records tax base, and is idempotent', () => {
    const sim = new Simulation();
    const before = sim.state.stock.office.cash || 0;
    const settled = settleBusinessRevenue(sim.state, 1);
    expect(settled.office).toBeGreaterThan(0);
    expect(sim.state.stock.office.cash).toBe(before + settled.office);
    expect(sim.state.businessRevenue['0:office']).toBe(settled.office);
    expect(settleBusinessRevenue(sim.state, 1)).toEqual({});
    const total = Object.values(settled).reduce((t, x) => t + x, 0);
    expect(total).toBeGreaterThan(50000);
  });
});
