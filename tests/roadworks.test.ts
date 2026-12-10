import {describe,expect,it} from 'vitest';
import {Simulation} from '../shared/sim';
import {ensureRoadworks,roadworksTick,potholeSlowdown} from '../shared/roadworks';
describe('potholes and safai',()=>{
 it('spawns potholes, safai restores cleanliness, road crew repairs from aid fund',()=>{
  const sim=new Simulation();const rw=ensureRoadworks(sim.state);
  expect(rw.potholes.length).toBeGreaterThan(0);
  expect(sim.state.vehicles.some(v=>v.id==='safai-vehicle')).toBe(true);
  const aidBefore=(sim.state.communityAid??={balance:50000,ledger:[]}).balance;
  sim.state.minutes+=1440*3;roadworksTick(sim.state,{news:()=>{}});
  expect(rw.safaiRounds).toBeGreaterThan(0);
  expect(rw.cleanliness).toBeGreaterThan(50);
  expect(rw.repairedTotal).toBeGreaterThan(0);
  expect(sim.state.communityAid.balance).toBeLessThan(aidBefore);
 });
 it('vehicles slow over a pothole',()=>{
  const sim=new Simulation();const rw=ensureRoadworks(sim.state);const p=rw.potholes[0];
  expect(potholeSlowdown(sim.state,p.x,p.y)).toBeLessThan(1);
  expect(potholeSlowdown(sim.state,1,1)).toBe(1);
 });
 it('safai vehicle does a morning round with a driver',()=>{
  const sim=new Simulation();ensureRoadworks(sim.state);
  sim.state.minutes=420;roadworksTick(sim.state,{news:()=>{}});
  const v=sim.state.vehicles.find(v=>v.id==='safai-vehicle')!;
  expect(v.driver).toBeTruthy();expect(v.x).toBeGreaterThan(8);
 });
});
