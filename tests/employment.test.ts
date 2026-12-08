import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { employmentDailyPay, employmentTaskCompleted, employmentTick, hireEmployment, PLAYER_WEEKLY_RENT, replyWorkEmail } from '../shared/employment';
import type { Actor } from '../shared/types';
import { clothingKey, uniformForRole } from '../shared/clothing';

function employed(at=500){const sim=new Simulation();const p=sim.addPlayer('worker','Worker','male');sim.state.minutes=at;sim.state.eventsEnabled=false;sim.command(p.id,{type:'job',role:'coder'});p.inventory[clothingKey(uniformForRole('coder')!.id)]=1;return sim;}
function hooks(sim:Simulation){return {transaction:(p:Actor,amount:number,reason:string)=>{p.cash+=amount;sim.state.ledger.push({at:sim.state.minutes,actor:p.id,amount,reason});},say:()=>{}};}
function finishDay(sim:Simulation){const end=Math.floor(sim.state.minutes/1440)*1440+sim.state.players.worker.shift![1];while(sim.state.minutes<end){const gm=Math.min(1,end-sim.state.minutes);sim.state.minutes+=gm;employmentTick(sim.state,gm,hooks(sim));}}
function nextMorning(sim:Simulation){sim.state.minutes=(Math.floor(sim.state.minutes/1440)+1)*1440+500;employmentTick(sim.state,.25,hooks(sim));}

describe('demanding workplace contracts and manager emails',()=>{
 it('contracts lower wages, ten-hour shifts and six workdays with an actionable welcome email',()=>{
  const sim=employed(),p=sim.state.players.worker;
  expect(p.salary).toBe(employmentDailyPay('coder'));expect(p.salary).toBe(585);expect(p.shift).toEqual([540,1140]);expect(p.workdays).toBe(6);
  const welcome=sim.state.workEmails!.find(e=>e.kind==='welcome')!;expect(welcome.body).toContain('₹585');expect(welcome.body).toContain('09:00');expect(welcome.body).toContain('19:00');expect(welcome.body).toContain(`₹${PLAYER_WEEKLY_RENT}`);expect(welcome.source).toBe('authored');
 });
 it('reviews two online missed shifts once each, persists warnings, deducts only available cash and adds the remainder to debt',()=>{
  let sim=employed();sim.state.players.worker.cash=25;finishDay(sim);
  expect(sim.state.players.worker.employment!.misses).toBe(1);expect(sim.state.players.worker.employment!.fines).toBe(0);expect(sim.state.players.worker.cash).toBe(25);
  sim=new Simulation(JSON.parse(JSON.stringify(sim.state)));nextMorning(sim);finishDay(sim);
  const p=sim.state.players.worker;expect(p.employment!.misses).toBe(2);expect(p.employment!.fines).toBe(80);expect(p.cash).toBe(0);expect(p.debt).toBe(55);expect(p.shift).toEqual([540,1170]);
  const count=sim.state.workEmails!.filter(e=>e.kind==='fine').length;employmentTick(sim.state,30,hooks(sim));expect(p.employment!.fines).toBe(80);expect(sim.state.workEmails!.filter(e=>e.kind==='fine')).toHaveLength(count);
 });
 it('does not penalize partial onboarding or disconnected days',()=>{
  const partial=employed(900);finishDay(partial);expect(partial.state.players.worker.employment!.misses).toBe(0);
  const sim=employed();sim.addPlayer('friend','Friend','female');const p=sim.state.players.worker;sim.setOnline(p.id,false);sim.state.minutes=3*1440+600;
  employmentTick(sim.state,3*1440,hooks(sim));expect(p.employment!.misses).toBe(0);expect(p.employment!.scheduledMinutes).toBe(0);
  sim.setOnline(p.id,true);employmentTick(sim.state,.25,hooks(sim));expect(p.employment!.misses).toBe(0);expect(p.employment!.day).toBe(3);expect(p.employment!.reviewEligible).toBe(false);
 });
 it('keeps employment sanctions across job changes and sends a legal notice after repeated failures',()=>{
  const sim=employed();for(let i=0;i<3;i++){if(i)nextMorning(sim);finishDay(sim);}
  const p=sim.state.players.worker;expect(p.employment!.misses).toBe(3);expect(p.workdays).toBe(7);expect(p.shift![1]).toBe(1200);
  const legal=sim.state.workEmails!.find(e=>e.kind==='legal')!;expect(legal.body).toContain('₹160');expect(legal.body).toContain('20:00');expect(legal.body).toContain('7 days');
  const fines=p.employment!.fines;p.role='barista';p.workplace='cafe';hireEmployment(sim.state,p,hooks(sim));expect(p.employment!.misses).toBe(3);expect(p.employment!.fines).toBe(fines);expect(p.salary).toBe(employmentDailyPay('barista'));
 });
 it('records successful attendance and completed tasks, reduces extra hours and still sends regular manager feedback',()=>{
  const sim=employed(),p=sim.state.players.worker;p.employment!.misses=2;p.employment!.extraShift=30;p.shift![1]+=30;p.zone=p.workplace;
  sim.state.minutes=540;for(let i=0;i<3;i++)employmentTaskCompleted(sim.state,p);finishDay(sim);
  expect(p.employment!.misses).toBe(1);expect(p.employment!.extraShift).toBe(0);expect(p.shift).toEqual([540,1140]);expect(sim.state.workEmails!.some(e=>e.subject==='Shift review: maintain this pace')).toBe(true);
 });
 it('keeps email replies private and available while paused with authored boss replies ready for AI enrichment',()=>{
  const sim=employed(),p=sim.state.players.worker,mail=sim.state.workEmails![0];const outsider=sim.addPlayer('friend','Friend','female');
  expect(replyWorkEmail(sim.state,outsider,mail.id,'hello')).toContain('own');expect(mail.replies).toHaveLength(0);
  sim.state.speed=0;expect(sim.command(p.id,{type:'workEmailReply',emailId:mail.id,text:'I need to discuss the shift.'})).toContain('sent');
  expect(mail.replies).toHaveLength(2);expect(mail.replies![0]).toMatchObject({from:'player',text:'I need to discuss the shift.'});expect(mail.replies![1]).toMatchObject({from:'boss',source:'authored'});expect(mail.needsReply).toBe(false);
 });
 it('pays six tasks exactly the contracted daily wage',()=>{
  const sim=employed(600),p=sim.state.players.worker;Object.assign(p,{zone:'office',x:3,y:5.7});const cash=p.cash;
  for(let i=0;i<6;i++){expect(sim.command(p.id,{type:'work'})).toContain('Task started');sim.tick(12.25);}
  expect(p.cash-cash).toBe(p.salary!+Math.floor(p.salary!*.05));expect(p.employment!.tasks).toBe(6);expect(sim.command(p.id,{type:'work'})).toContain('quota');
 });
});
