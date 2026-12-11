import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { aidBeds, aidResidents, ensureAidHousing } from '../shared/community-aid-housing';
import { unemployedCount, unemployedTarget } from '../shared/unemployed-residents';
import { createCommunityAid, payUnemployedSupport, AID_DAILY_SUPPORT } from '../shared/community-aid';

describe('unemployed = 5% of population', () => {
  it('fresh town: round(5%) unemployed, all at Community Aid with beds', () => {
    const { state } = new Simulation();
    const total = Object.keys(state.npcs).length;
    expect(unemployedCount(state)).toBe(unemployedTarget(total));
    expect(total).toBe(450);
    expect(unemployedCount(state)).toBe(23);
    const unemployed = Object.values(state.npcs).filter(a => a.job === 'Unemployed');
    for (const a of unemployed) {
      expect(a.home).toBe('community_aid');
      expect(a.aidEnrolled).toBe(true);
      expect(a.sleepBedId).toBeTruthy();
      expect(a.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    }
    expect(aidBeds(state).length).toBeGreaterThanOrEqual(aidResidents(state).length);
  });

  it('old save backfill: removing the new residents re-adds them on load', () => {
    const sim = new Simulation();
    const saved = structuredClone(sim.state);
    for (const id of Object.keys(saved.npcs)) if (id.startsWith('unemployed_')) delete saved.npcs[id];
    expect(Object.keys(saved.npcs)).toHaveLength(443);
    const restored = new Simulation(saved);
    expect(Object.keys(restored.state.npcs)).toHaveLength(449);
    expect(unemployedCount(restored.state)).toBe(22);
  });

  it('₹400/day aid lands for each unemployed resident', () => {
    const { state } = new Simulation();
    const aid = createCommunityAid();
    for (const a of Object.values(state.npcs).filter(x => x.job === 'Unemployed')) {
      const before = a.bank;
      expect(payUnemployedSupport(aid, 3, a)).toBe(AID_DAILY_SUPPORT);
      expect(a.bank).toBe(before + 400);
      expect(payUnemployedSupport(aid, 3, a)).toBe(0); // no double pay
    }
  });

  it('job gain moves resident out of Community Aid', () => {
    const { state } = new Simulation();
    const a = state.npcs.unemployed_1;
    expect(a.home).toBe('community_aid');
    a.job = 'Shop assistant'; a.workplace = 'grocer';
    ensureAidHousing(state);
    expect(a.home).not.toBe('community_aid');
    expect(a.aidEnrolled).toBe(false);
  });

  it('beds expand if residents outgrow the dormitory', () => {
    const { state } = new Simulation();
    state.furniture.community_aid = state.furniture.community_aid.filter(p => p.kind !== 'bed').slice(0, 20);
    const canonical = new Simulation().state.furniture.community_aid.filter(p => p.kind === 'bed').slice(0, 3);
    state.furniture.community_aid.push(...structuredClone(canonical));
    ensureAidHousing(state);
    expect(aidBeds(state).length).toBeGreaterThanOrEqual(aidResidents(state).length);
    for (const r of aidResidents(state)) expect(r.sleepBedId).toBeTruthy();
  });
});
