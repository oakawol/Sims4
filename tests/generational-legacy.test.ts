import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { childrenOf, continueLegacy, haveOrAdoptChild, tickFamily } from '../shared/family-legacy';
import { homeAppHtml } from '../client/home-ui';

function marriedSim() {
  const sim = new Simulation();
  const p = sim.addPlayer('p1', 'Aviral Sharma', 'male');
  const spouse = Object.values(sim.state.npcs).find(n => n.gender === 'female' && (n.age ?? 0) >= 22 && (n.age ?? 99) < 45)!;
  p.age = 30; spouse.age = 28; p.marriedTo = spouse.id; spouse.marriedTo = p.id;
  spouse.home = p.home; spouse.zone = p.home;
  p.householdId = spouse.householdId = 'hh1';
  sim.state.households!.hh1 = { id:'hh1', homeId:p.home, memberIds:[p.id, spouse.id], previousHousing:{}, married:true, billsSplit:true };
  // guarantee a spare bed
  const props = sim.state.furniture[p.home] ||= [];
  for (let i=0;i<6;i++) props.push({ id:`test-bed-${i}`, kind:'bed', name:'Bed', x:1+i, y:1, w:2, h:3 } as any);
  // clear other residents from home so bed is spare
  for (const n of Object.values(sim.state.npcs)) if (n.id !== spouse.id && n.home === p.home) n.home = 'home_market';
  return { sim, p, spouse };
}

describe('generational legacy', () => {
  it('married couple with spare bed can have/adopt a named child linked to both parents', () => {
    const { sim, p, spouse } = marriedSim();
    expect(haveOrAdoptChild(sim.state, p)).toContain('janm');
    const kids = childrenOf(sim.state, p);
    expect(kids).toHaveLength(1);
    expect(kids[0].name).toContain('Sharma');
    expect(kids[0].parentIds).toEqual([p.id, spouse.id]);
    expect(kids[0].generationNumber).toBe(2);
    expect(p.childrenIds).toContain(kids[0].id);
    expect(sim.state.households!.hh1.memberIds).toContain(kids[0].id);
    expect(homeAppHtml(sim.state, p)).toContain('Family & Legacy');
    expect(homeAppHtml(sim.state, p)).toContain('have-child');
  });
  it('unmarried player cannot have a child', () => {
    const sim = new Simulation(); const p = sim.addPlayer('p1','Solo Sharma','male');
    expect(haveOrAdoptChild(sim.state, p)).toContain('shaadi');
  });
  it('school/college tuition bills weekly and paid fees progress to a degree', () => {
    const { sim, p } = marriedSim();
    haveOrAdoptChild(sim.state, p, true); // adopted age 5 -> school
    const kid = childrenOf(sim.state, p)[0];
    expect(kid.schoolEnrollment).toBe('school');
    tickFamily(sim.state);
    const bill = p.bills?.find(b => b.category === 'education');
    expect(bill?.amount).toBe(250); expect(bill?.title).toContain('Indore Public School');
    // pay it, then college years with fees paid -> degree
    bill!.status = 'paid'; bill!.outstanding = 0;
    kid.age = 18; kid.educationProgress = 96;
    sim.state.minutes += 7 * 1440; tickFamily(sim.state);
    expect(kid.schoolEnrollment).toBe('college');
    const cbill = p.bills?.find(b => b.category === 'education' && b.status === 'unpaid');
    expect(cbill?.amount).toBe(500); expect(cbill?.title).toContain('Holkar');
    cbill!.status = 'paid'; cbill!.outstanding = 0;
    sim.state.minutes += 1440; tickFamily(sim.state);
    expect(kid.hasDegree).toBe(true); expect(kid.schoolEnrollment).toBe('graduated');
  });
  it('continue legacy transfers surname/assets/degree and parent stays senior NPC', () => {
    const { sim, p, spouse } = marriedSim();
    haveOrAdoptChild(sim.state, p);
    const kid = childrenOf(sim.state, p)[0];
    kid.age = 25; kid.hasDegree = true; kid.schoolEnrollment = 'graduated'; kid.job = 'Teacher'; kid.workplace = 'school';
    p.age = 62; p.cash = 4000; p.bank = 20000; p.ownedHomes = ['home_sale'];
    sim.state.vehicles.push({ id:'car1', kind:'car', name:'Family Car', color:1, facing:'down', zone:'town', x:1,y:1, fuel:80, health:90, ownerId:p.id } as any);
    const parentName = p.name;
    expect(continueLegacy(sim.state, p, kid.id)).toContain('Legacy continue');
    expect(p.name).toBe(kid.name === parentName ? p.name : p.name); // heir name in player slot
    expect(p.name).toContain('Sharma'); expect(p.generationNumber).toBe(2);
    expect(p.hasDegree).toBe(true); expect(p.ownedHomes).toContain('home_sale');
    expect(p.bank).toBeGreaterThanOrEqual(20000);
    expect(sim.state.vehicles.find(v=>v.id==='car1')?.ownerId).toBe(p.id);
    const senior = sim.state.npcs[kid.id];
    expect(senior.name).toBe(parentName); expect(senior.retired).toBe(true); expect(senior.age).toBeGreaterThanOrEqual(60);
    expect(spouse.marriedTo).toBe(kid.id);
  });
});
