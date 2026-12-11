import { describe,it,expect } from 'vitest';
import { activePrayerWindow, shouldPlayAarti, faithPlaceFor, worshipDue, aartiAudioPlan, aartiTrackForWindow, aartiTrackUrl } from '../shared/prayer';
import { createCommunityAid, payPujariSalary, PUJARI_DAILY_PAY } from '../shared/community-aid';
import { Simulation } from '../shared/sim';

describe('prayer windows',()=>{
 it('3 windows 3 hours each: 6:30-9:30, 12:30-15:30, 19-22',()=>{
  expect(activePrayerWindow(390)?.id).toBe('morning');expect(activePrayerWindow(569)?.id).toBe('morning');expect(activePrayerWindow(570)).toBeNull();
  expect(activePrayerWindow(750)?.id).toBe('afternoon');expect(activePrayerWindow(929)?.id).toBe('afternoon');expect(activePrayerWindow(930)).toBeNull();
  expect(activePrayerWindow(1140)?.id).toBe('evening');expect(activePrayerWindow(1319)?.id).toBe('evening');expect(activePrayerWindow(1320)).toBeNull();
  expect(activePrayerWindow(600)).toBeNull();expect(activePrayerWindow(1440+400)?.id).toBe('morning');
 });
 it('aarti ONLY mandir + window',()=>{
  expect(shouldPlayAarti('mandir',400)).toBe(true);
  expect(shouldPlayAarti('town',400)).toBe(false);
  expect(shouldPlayAarti('masjid',400)).toBe(false);
  expect(shouldPlayAarti('mandir',600)).toBe(false);expect(shouldPlayAarti('mandir',560)).toBe(true);expect(shouldPlayAarti('mandir',920)).toBe(true);expect(shouldPlayAarti('mandir',1310)).toBe(true);
 });
 it('aarti par background music pause, alag subah/shaam track',()=>{
  expect(aartiAudioPlan('mandir',400)).toEqual({play:true,pauseBackgroundMusic:true,windowId:'morning',track:'morning',trackUrl:'/audio/aarti-morning.mp3'});
  expect(aartiAudioPlan('mandir',1150)).toEqual({play:true,pauseBackgroundMusic:true,windowId:'evening',track:'evening',trackUrl:'/audio/aarti-evening.mp3'});
  // dopahar bhi Ambe aarti file chalegi + music pause
  expect(aartiAudioPlan('mandir',760)).toEqual({play:true,pauseBackgroundMusic:true,windowId:'afternoon',track:'evening',trackUrl:'/audio/aarti-evening.mp3'});
  // bahar nikle / window khatm: aarti band, music resume
  expect(aartiAudioPlan('town',400).pauseBackgroundMusic).toBe(false);
  expect(aartiAudioPlan('mandir',600)).toEqual({play:false,pauseBackgroundMusic:false,windowId:null,track:null,trackUrl:null});
  expect(aartiTrackForWindow('morning')).not.toBe(aartiTrackForWindow('evening'));
  expect(aartiTrackUrl('morning')).not.toBe(aartiTrackUrl('evening'));
 });
 it('religion separation by name, old stored place corrected',()=>{
  expect(faithPlaceFor({id:'x',name:'Imran Ansari',faithPlace:'mandir'} as any)).toBe('masjid');
  expect(faithPlaceFor({id:'y',name:'Ramesh Sharma',faithPlace:'masjid'} as any)).toBe('mandir');
  expect(faithPlaceFor({id:'civic_pujari',name:'Pandit Ramesh Shastri'} as any)).toBe('mandir');
  expect(faithPlaceFor({id:'civic_imam',name:'Maulana Abdul Rahman'} as any)).toBe('masjid');
 });
 it('~15% Muslim residents, imam at masjid, Hindu mandir only',()=>{
  const sim=new Simulation();const npcs=Object.values(sim.state.npcs);
  const muslims=npcs.filter(n=>n.faithPlace==='masjid');
  expect(muslims.length/npcs.length).toBeGreaterThan(.12);
  expect(muslims.length/npcs.length).toBeLessThan(.18);
  expect(sim.state.npcs.civic_imam.job).toBe('Masjid Imam');
  expect(sim.state.npcs.civic_imam.workplace).toBe('masjid');
  expect(sim.state.npcs.civic_pujari.faithPlace).toBe('mandir');
  for(const n of npcs)expect(n.faithPlace).toBe(faithPlaceFor(n));
 });
});
describe('poojari stipend',()=>{
 it('1000/day from Community Aid with visible transaction',()=>{
  const sim=new Simulation();const p=sim.state.npcs.civic_pujari;
  expect(p).toBeTruthy();expect(p.salary).toBe(1000);expect(PUJARI_DAILY_PAY).toBe(1000);
  const aid=createCommunityAid();const before=aid.balance,cash=p.cash;
  expect(payPujariSalary(aid,1,p)).toBe(1000);
  expect(aid.balance).toBe(before-950);expect(p.cash).toBe(cash+950); // gross 1000, 5% salary tax retained
  expect(aid.ledger.some(e=>e.reason==='Poojari Daily Stipend — Mandir'&&e.amount===1000)).toBe(true);
 });
});
describe('worship routine + player pray',()=>{
 it('due NPC routes to faith place in window',()=>{
  const sim=new Simulation();sim.state.minutes=1145; // evening window
  const npc=Object.values(sim.state.npcs).find(n=>n.id!=='civic_pujari'&&!n.gang)!;
  npc.name='Ramesh Sharma';npc.faithPlace='mandir';npc.lastWorshipDay=-10;npc.urgentNeed=undefined;npc.shift=[0,60];npc.workdays=0;
  expect(worshipDue(npc,sim.state.minutes)).toBe(true);
  (sim as any).worshipThink(npc);
  expect(npc.activity).toMatch(/Sandhya Aarti|Praying/);
 });
 it('player pray only in window, prasad+karma',()=>{
  const sim=new Simulation();const p=sim.addPlayer('p1','Tester','male');p.zone='mandir';
  sim.state.minutes=600;expect(sim.command('p1',{type:'pray'})).toMatch(/nahi hai/);
  sim.state.minutes=1150;const s=p.needs.social;
  expect(sim.command('p1',{type:'pray'})).toMatch(/Prasad/);
  expect(p.karma).toBe(1);expect(p.needs.social).toBeGreaterThanOrEqual(s);
 });
});
