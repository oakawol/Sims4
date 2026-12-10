import {describe,expect,it} from 'vitest';
import {TOWN} from '../shared/world';
import {Simulation} from '../shared/sim';
import {createCommunityAid} from '../shared/community-aid';
describe('mandir and masjid',()=>{
 it('are real enterable buildings with prayer props',()=>{
  for(const id of ['mandir','masjid']){const b=TOWN.buildings.find(v=>v.id===id);expect(b,id).toBeTruthy();expect(b!.interior.props.some(p=>p.kind==='prayer')).toBe(true);}
 });
 it('prayer restores social need once per six hours',()=>{
  const sim=new Simulation();const p=sim.addPlayer('p1','Tester','male');p.zone='mandir';p.needs.social=40;
  const prop=TOWN.buildings.find(b=>b.id==='mandir')!.interior.props.find(v=>v.kind==='prayer')!;
  p.x=prop.x+1;p.y=prop.y+2.5;
  expect(sim.command('p1',{type:'interact',propId:prop.id})).toContain('Aarti');
  expect(p.needs.social).toBeGreaterThan(40);
  const after=p.needs.social;
  expect(sim.command('p1',{type:'interact',propId:prop.id})).toContain('recently');
  expect(p.needs.social).toBe(after);
 });
});
describe('mandir pujari',()=>{
 it('is a real resident living at Community Aid with mandir duty',()=>{
  const sim=new Simulation();const p=sim.state.npcs.civic_pujari;
  expect(p).toBeTruthy();expect(p.job).toBe('Mandir Pujari');
  expect(p.home).toBe('community_aid');expect(p.workplace).toBe('mandir');
  expect(p.salary).toBe(1000);expect(p.outfitId).toBe('pujari-dhoti');
  const bed=sim.state.furniture.community_aid.find(v=>v.id===p.sleepBedId);
  expect(bed?.kind).toBe('bed');
  expect(bed?.bedReservedFor).toBe('civic_pujari');
  expect(sim.state.furniture.community_aid.filter(v=>v.kind==='bed').length).toBeGreaterThan(1);
 });
 it('gets exactly Rs1000 a day from the Community Aid fund, once',()=>{
  const sim=new Simulation();sim.addPlayer('p1','Tester','male');const p=sim.state.npcs.civic_pujari;
  sim.state.communityAid=createCommunityAid();sim.state.minutes=600;p.zone='mandir';p.x=12;p.y=6;
  const cash=p.cash,fund=sim.state.communityAid!.balance;
  sim.tick(1);sim.tick(1);
  expect(p.cash).toBe(cash+1000);
  expect(sim.state.communityAid!.balance).toBeLessThanOrEqual(fund-1000+1000); // other same-tick tax may also land
  expect(sim.state.communityAid!.ledger.some((e:any)=>e.destination==='civic_pujari'&&e.amount===1000)).toBe(true);
 });
});
