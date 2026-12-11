import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { LocalMovement } from '../client/movement';
import { building, CAREERS } from '../shared/world';
import { isWorkstation, workplaceStatus, workstationApproach } from '../shared/workplace';
import type { Role } from '../shared/types';
import { findPath, isOpen } from '../shared/pathfinding';
import { driveCompanyDelivery } from './helpers/delivery';
import { clothingKey, uniformForRole } from '../shared/clothing';

function sim() { const s=new Simulation();s.addPlayer('p','Worker','male');s.state.minutes=600;s.state.eventsEnabled=false;return s; }
// Station and payout tests assume the worker already owns the required uniform.
function hire(s: Simulation, role: Role) {
 s.state.players.p.inventory[clothingKey(uniformForRole(role)!.id)]=1;
 return s.command('p',{type:'job',role});
}
// Net of salary tax (fresh town BJP rate 4%) and 2% PF, per payslip.
const netPay = (gross:number) => gross-Math.round(gross*.04)-Math.round(gross*.02);
const firstTaskPay = (salary:number) => netPay(Math.floor(salary/6))+netPay(Math.floor(salary*.05/6));
describe('workplace interactions and sprinting',()=>{
 it.each(Object.keys(CAREERS) as Role[])('reaches every %s station and completes paid work exactly once',role=>{
  const plan=sim(),job=CAREERS[role];plan.state.minutes=800;hire(plan,role);
  const stations=plan.state.furniture[job.buildingId].filter(prop=>isWorkstation(plan.state.players.p,prop,job.buildingId));
  expect(stations.length).toBeGreaterThan(0);
  for(const station of stations){
   const s=sim();s.state.minutes=Math.max(800,job.shift[0]+20);hire(s,role);const p=s.state.players.p;
   const point=workstationApproach(s.state,p,station,job.buildingId);expect(point,station.id).toBeTruthy();
   expect(isOpen(job.buildingId,point!.x,point!.y,s.state.furniture[job.buildingId])).toBe(true);
   Object.assign(p,{zone:job.buildingId,...point});const cash=p.cash;
   expect(workplaceStatus(p,s.state).ready,station.id).toBe(true);
   expect(s.command('p',{type:'interact',propId:station.id})).toMatch(role==='courier'?/Parcel collected/:/Task started/);
   if(role==='courier'){expect(p.delivery).toBeTruthy();expect(p.cash).toBe(cash);continue;}
   expect(s.command('p',{type:'work'})).toMatch(/current task/);
   s.tick(13);expect(p.cash,station.id).toBe(cash+firstTaskPay(p.salary!));expect(p.workCount).toBe(1);
   s.tick(13);expect(p.cash).toBe(cash+firstTaskPay(p.salary!));
   expect(s.state.ledger.filter(row=>row.actor===p.id&&row.reason.startsWith('Completed'))).toHaveLength(1);
   expect(s.state.ledger.find(row=>row.actor===p.id&&row.reason.startsWith('Completed'))?.amount).toBe(netPay(Math.floor(p.salary!/6)));
   expect(s.state.ledger.find(row=>row.actor===p.id&&row.reason.startsWith('Workplace uniform bonus'))?.amount).toBe(netPay(Math.floor(p.salary!*.05/6)));
  }
 });

 it('keeps a cancelled parcel through reload and credits its receiver only after a completed handoff',()=>{
  let s=sim();s.state.minutes=800;hire(s,'courier');
  let p=s.state.players.p;const desk=s.state.furniture.garage.find(prop=>prop.kind==='desk')!;
  Object.assign(p,{zone:'garage',...workstationApproach(s.state,p,desk,'garage')});
  expect(s.command('p',{type:'interact',propId:desk.id})).toContain('Parcel collected');
  p.delivery='pharmacy';s.state.stock.pharmacy={medicine:20};
  driveCompanyDelivery(s,p.id,'pharmacy');
  const counter=s.state.furniture.pharmacy.find(prop=>prop.kind==='counter')!;
  Object.assign(p,{zone:'pharmacy',...workstationApproach(s.state,p,counter,'pharmacy')});const cash=p.cash;
  expect(s.command('p',{type:'work'})).toContain('Task started');expect(p.taskStationId).toBe(counter.id);
  expect(p.delivery).toBe('pharmacy');expect(s.state.stock.pharmacy).toEqual({medicine:20});
  Object.assign(p,{x:20,y:16});s.tick(.1);
  expect(p.taskUntil).toBeUndefined();expect(p.delivery).toBe('pharmacy');expect(p.cash).toBe(cash);
  expect(s.state.stock.pharmacy.ingredients).toBeUndefined();
  s=new Simulation(structuredClone(s.state));p=s.state.players.p;
  Object.assign(p,{zone:'pharmacy',...workstationApproach(s.state,p,counter,'pharmacy')});
  expect(s.command('p',{type:'work'})).toContain('Task started');
  s=new Simulation(structuredClone(s.state));p=s.state.players.p;s.tick(13);
  expect(p.delivery).toBeUndefined();expect(p.cash).toBe(cash+firstTaskPay(p.salary!));
  expect(s.state.stock.pharmacy).toMatchObject({ingredients:15,groceries:5});
  s.tick(13);expect(s.state.stock.pharmacy).toMatchObject({ingredients:15,groceries:5});expect(p.workCount).toBe(1);
 });

 it.each(['paramedic','firefighter'] as const)('applies %s field effects only after finishing beside its target',role=>{
  const s=sim();s.state.minutes=800;hire(s,role);const p=s.state.players.p;
  Object.assign(p,{zone:'town',x:5,y:27});
  for(const npc of Object.values(s.state.npcs))npc.zone=npc.home;
  const victim=s.state.npcs.rahul;Object.assign(victim,{zone:'town',x:6,y:27});victim.needs.health=20;
  const fire={id:'work-test-fire',kind:'fire' as const,zone:'town',x:6,y:27,status:'active',identified:true,progress:0,at:s.state.minutes};s.state.incidents=[fire];
  expect(s.command('p',{type:'work'})).toContain('Task started');
  expect(victim.needs.health).toBe(20);expect(fire.progress).toBe(0);
  Object.assign(p,{x:15,y:27});s.tick(.1);expect(p.taskUntil).toBeUndefined();expect(p.workCount||0).toBe(0);
  expect(victim.needs.health).toBeLessThanOrEqual(20);expect(victim.needs.health).toBeGreaterThan(19);expect(fire.progress).toBe(0);
  // Freeze unrelated responders and routines to isolate the player's field task.
  s.state.npcs={};if(role==='paramedic')s.state.npcs.rahul=victim;
  Object.assign(p,{x:5,y:27});Object.assign(victim,{zone:'town',x:6,y:27});
  expect(s.command('p',{type:'work'})).toContain('Task started');
  Object.assign(p,{taskUntil:s.state.minutes+.001});s.tick(.002);
  expect(p.workCount).toBe(1);
  if(role==='paramedic')expect(victim.needs.health).toBeGreaterThan(20);else expect(fire.progress).toBeGreaterThanOrEqual(20);
 });
 it('runs faster with matching prediction and stops at walls',()=>{
  const walk=sim(),run=sim();
  for(const s of [walk,run])Object.assign(s.state.players.p,{zone:'town',x:5,y:27});
  const local=new LocalMovement();local.receive(run.state.players.p,run.state,0);
  local.update(run.state,1,0,100,100,true,true);
  run.command('p',{type:'move',dx:1,dy:0,run:true});run.tick(.1);
  expect(local.pose!.x).toBeCloseTo(run.state.players.p.x,5);
  for(let i=0;i<12;i++){walk.command('p',{type:'move',dx:1,dy:0});walk.tick(.1);run.command('p',{type:'move',dx:1,dy:0,run:true});run.tick(.1);}
  expect(run.state.players.p.x-5).toBeGreaterThan((walk.state.players.p.x-5)*1.5);
  const p=run.state.players.p;Object.assign(p,{zone:'playerhome',x:1.05,y:15});run.command('p',{type:'move',dx:-1,dy:0,run:true});run.tick(.2);expect(p.x).toBeGreaterThanOrEqual(1);
 });
 it('lets a coder work at the second desk and cancels a task after leaving its station',()=>{
  const s=sim(),p=s.state.players.p;hire(s,'coder');
  const desk=s.state.furniture.office.filter(prop=>prop.kind==='desk')[1];Object.assign(p,{zone:'office',x:desk.x,y:desk.y+(desk.h||1)+.7});
  expect(s.command(p.id,{type:'interact',propId:desk.id})).toContain('Task started');const cash=p.cash;
  Object.assign(p,{x:20,y:16});s.tick(13);expect(p.cash).toBe(cash);expect(p.taskUntil).toBeUndefined();
 });
 it('gives every Narmada Tech worker a reachable, distinct chair facing their own laptop',()=>{
  const s=sim(),office=s.state.furniture.office;
  const workers=Object.values(s.state.npcs).filter(actor=>actor.workplace==='office');
  const desks=office.filter(prop=>prop.kind==='desk');
  expect(desks).toHaveLength(10);
  const destinations=workers.map(actor=>{
   const chairPoint=(s as any).anchor(actor,'desk','office') as {x:number;y:number};
   const chair=office.find(prop=>prop.kind==='chair'&&Math.abs(chairPoint.x-(prop.x+(prop.w||1)/2))<.01&&Math.abs(chairPoint.y-(prop.y+(prop.h||1)/2))<.01);
   expect(chair,actor.id+' has a matching desk chair').toBeTruthy();
   expect(findPath('office',building('office')!.interior.spawn,chairPoint,office).length,actor.id+' can reach their chair').toBeGreaterThan(0);
   return `${chairPoint.x},${chairPoint.y}`;
  });
  expect(new Set(destinations).size).toBe(workers.length);
 });
 it('uses the far treatment bed as a paramedic workstation without hospitalizing the worker',()=>{
  const s=sim(),p=s.state.players.p;hire(s,'paramedic');
  const bed=s.state.furniture.hospital.filter(prop=>prop.kind==='medical').at(-1)!;Object.assign(p,{zone:'hospital',x:bed.x,y:bed.y+(bed.h||1)+.7});p.needs.health=80;
  const cash=p.cash;expect(s.command(p.id,{type:'interact',propId:bed.id})).toContain('Task started');expect(p.hospitalUntil).toBe(0);expect(p.cash).toBe(cash);
  s.tick(13);expect(p.cash).toBeGreaterThan(cash);
 });
 it('requires collecting and physically handing over a courier parcel before earning',()=>{
  const s=sim(),p=s.state.players.p;s.state.minutes=800;hire(s,'courier');Object.assign(p,{zone:'town',x:50,y:27});const cash=p.cash;
  expect(s.command(p.id,{type:'work'})).toContain('Clock in');s.tick(13);expect(p.cash).toBe(cash);
  const bench=s.state.furniture.garage.find(prop=>prop.kind==='workbench')!;Object.assign(p,{zone:'garage',x:bench.x,y:bench.y+(bench.h||1)+.7});
  expect(s.command(p.id,{type:'work'})).toContain('Parcel collected');const dest=p.delivery!,counter=s.state.furniture[dest].find(prop=>prop.kind==='counter')!;
  driveCompanyDelivery(s,p.id,dest);
  Object.assign(p,{zone:dest,x:counter.x+1,y:counter.y+(counter.h||1)+.7});expect(s.command(p.id,{type:'interact',propId:counter.id})).toContain('Task started');s.tick(13);
  expect(p.cash).toBe(cash+firstTaskPay(p.salary!));
 });
 it('preserves tasks on repeated applications and suspends their timers while offline',()=>{
  const s=sim(),p=s.state.players.p;s.addPlayer('friend','Friend','female');hire(s,'coder');Object.assign(p,{zone:'office',x:3,y:5.7});s.command(p.id,{type:'work'});s.tick(3);
  const until=p.taskUntil!,cash=p.cash;expect(s.command(p.id,{type:'job',role:'coder'})).toContain('already');expect(p.taskUntil).toBe(until);
  s.setOnline(p.id,false);s.tick(30);s.setOnline(p.id,true);expect(p.taskUntil).toBeCloseTo(until+30);
  s.tick(8);expect(p.cash).toBe(cash);s.tick(2);expect(p.cash).toBeGreaterThan(cash);
 });
});
