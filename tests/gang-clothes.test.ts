import {describe,expect,it} from 'vitest';
import {Simulation} from '../shared/sim';
import {gangOutfit,buyClothing} from '../shared/clothing';
describe('gang clothes',()=>{
 it('malwa and sarafa wear distinct issued outfits',()=>{
  const sim=new Simulation();
  const malwa=Object.values(sim.state.npcs).filter(a=>a.gangResident?.gang==='malwa');
  const sarafa=Object.values(sim.state.npcs).filter(a=>a.gangResident?.gang==='sarafa');
  expect(malwa.length).toBeGreaterThan(0);expect(sarafa.length).toBeGreaterThan(0);
  for(const a of malwa){expect(a.outfitId).toBe('gang-malwa');expect(a.color).toBe(0xb91c1c);}
  for(const a of sarafa){expect(a.outfitId).toBe('gang-sarafa');expect(a.color).toBe(0x1e3a8a);}
  expect(gangOutfit('malwa')!.name).toContain('gamcha');
  expect(gangOutfit('sarafa')!.name).toContain('silver chain');
 });
 it('gang colours are not sold at the tailor',()=>{
  const sim=new Simulation();const p=sim.addPlayer('p1','Tester','male');p.zone='tailor';
  expect(buyClothing(sim.state,p,'gang-malwa',{transaction:()=>{}})).toContain('issued by the gang');
 });
});
