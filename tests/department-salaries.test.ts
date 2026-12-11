import { describe, expect, it } from 'vitest';
import { isPublicWorkplace, departmentLabel } from '../shared/community-aid';
import { Simulation } from '../shared/sim';

describe('department salaries from Community Aid', () => {
  it('police, hospital, fire, school, utility are public; shops are not', () => {
    for (const wp of ['police','hospital','firestation','mayor_house','school','college','cleaner','road_depot','utility','election_bhavan'])
      expect(isPublicWorkplace(wp), wp).toBe(true);
    for (const wp of ['cafe','grocer','garage','office','bank','gang_malwa',''])
      expect(isPublicWorkplace(wp), wp).toBe(false);
    expect(departmentLabel('police')).toContain('Police');
  });

  it('3 game-days: dept salaries in Aid ledger, dept tills not wage-drained', () => {
    const sim = new Simulation(); sim.addPlayer('p1', 'Probe', 'male');
    sim.fastForward(2 * 1440, 15);
    const aid = sim.state.communityAid!;
    const dept = (aid.ledger || []).filter((e: any) => /Department salary \(Community Aid\)/.test(e.reason || ''));
    const deptTotal = dept.reduce((t: number, e: any) => t + e.amount, 0)
      + Object.entries(aid.ledgerTotals || {}).filter(([r]) => /Department salary/.test(r)).reduce((t, [, v]) => t + (v as number), 0);
    expect(deptTotal).toBeGreaterThan(40000); // ~60k/day sarkari tankhwah
    const labels = new Set<string>([...dept.map((e: any) => e.reason), ...Object.keys(aid.ledgerTotals || {})]);
    expect([...labels].some(r => /Police/.test(r))).toBe(true);
    expect([...labels].some(r => /Hospital/.test(r))).toBe(true);
    // department tills were never charged wages: they cannot be deep negative
    for (const wp of ['police','hospital','firestation'])
      expect(sim.state.stock[wp].cash, wp).toBeGreaterThan(-5000);
    expect(Number.isFinite(aid.balance)).toBe(true);
    expect(aid.balance).toBeGreaterThanOrEqual(0); // shortfall = explicit bank loan, never negative thin air
  }, 180000);
});
