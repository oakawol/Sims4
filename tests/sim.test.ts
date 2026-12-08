import { describe, it, expect } from 'vitest';
import { Simulation } from '../shared/sim';
import { building, createState, TOWN } from '../shared/world';
import { findPath, isOpen, isOpenHoldingCell, townWalkCost } from '../shared/pathfinding';
import { clothingKey, OUTFITS } from '../shared/clothing';

function sim(){const s=new Simulation();s.addPlayer('p1','Aviral','male');return s;}
function advance(s:Simulation,minutes:number){const old=s.state.speed;s.state.speed=20;let left=minutes;while(left>0){const m=Math.min(200,left);s.tick(m/20);left-=m;}s.state.speed=old;}
function outside(s:Simulation,x=50,y=30){const p=s.state.players.p1;p.zone='town';p.x=x;p.y=y;return p;}

describe('persistent Indore simulation',()=>{
  it('validates and persists purchased outfit colours and bounds emotes until movement or expiry',()=>{
    const s=sim(),p=s.state.players.p1;
    const outfit=OUTFITS.find(item=>item.id==='lilac-shirt')!;
    expect(s.command(p.id,{type:'appearance',color:outfit.color})).toContain('Buy');
    p.inventory[clothingKey(outfit.id)]=1;
    expect(s.command(p.id,{type:'appearance',color:outfit.color})).toContain('Wearing');
    const restored=new Simulation(JSON.parse(JSON.stringify(s.state))).state.players.p1;
    expect(restored.color).toBe(outfit.color);expect(restored.outfitId).toBe(outfit.id);
    expect(s.command(p.id,{type:'appearance',color:NaN})).toContain('valid');
    expect(s.command(p.id,{type:'appearance',color:0x1000000})).toContain('valid');
    expect(p.color).toBe(outfit.color);
    s.command(p.id,{type:'emote',emote:'dance'});expect(p.activity).toBe('emote:dance');
    s.command(p.id,{type:'move',dx:1,dy:0});expect(p.activity).not.toContain('emote:');
    s.command(p.id,{type:'emote',emote:'wave'});advance(s,13);expect(p.activity).not.toContain('emote:');
    expect(s.command(p.id,{type:'emote',emote:'unknown'})).toContain('listed');
    p.jailUntil=s.state.minutes+100;expect(s.command(p.id,{type:'emote',emote:'dance'})).toContain('sentence');
  });
  it('assigns residents to furnished homes and employed residents to valid workplaces',()=>{
    const state=createState();expect(Object.keys(state.npcs).length).toBeGreaterThan(0);expect(TOWN.buildings.length).toBeGreaterThanOrEqual(32);
    for(const n of Object.values(state.npcs)){
      expect(building(n.home),n.id).toBeTruthy();
      if(n.job==='Unemployed'){expect(n.workplace,n.id).toBe('');expect(n.shift,n.id).toBeUndefined();expect(n.salary,n.id).toBeUndefined();}
      else expect(building(n.workplace),n.id).toBeTruthy();
      expect(building(n.home)!.interior.props.some(p=>p.kind==='bed'),n.id).toBe(true);expect(isOpen('town',building(n.home)!.door.x,building(n.home)!.door.y),n.id).toBe(true);
    }
  });
  it('physically commutes office employees into their workplace',()=>{
    const s=sim();advance(s,230); // Allow breakfast service and the short delivery meal break before checking work.
    for(const id of ['rahul','ananya','vikram']){expect(s.state.npcs[id].zone).toBe('office');expect(s.state.npcs[id].activity).toMatch(/Coding|Reviewing|Walking/);}
  });
  it('runs a complete workweek without stranded residents or exhausted shop stock',()=>{
    const s=sim();s.state.eventsEnabled=false;advance(s,7*1440);
    for(const n of Object.values(s.state.npcs)){expect(Number.isFinite(n.x)).toBe(true);expect(Number.isFinite(n.needs.health)).toBe(true);expect(n.cash).toBeGreaterThanOrEqual(0);expect(n.zone==='town'||!!building(n.zone)).toBe(true);}
    expect(s.state.stock.grocer.groceries).toBeGreaterThan(0);expect(s.state.ledger.some(l=>l.reason==='Daily wages')).toBe(true);
  },30000);
  it('requires proximity for doors and prevents moving through building walls',()=>{
    const s=sim(),p=outside(s,50,30);expect(s.command('p1',{type:'enter',buildingId:'hospital'})).toMatch(/entrance/);
    p.x=50.6;p.y=34;s.command('p1',{type:'move',dx:1,dy:0});s.tick(.2);expect(p.x).toBeLessThan(51.3);expect(p.zone).toBe('town');
  });
  it('settles a real food purchase and consumes the purchased food',()=>{
    const s=sim(),p=s.state.players.p1;s.state.minutes=840;p.zone='cafe';p.x=7;p.y=8;const worker=s.state.npcs.sunita;worker.zone='cafe';worker.x=6;worker.y=5;
    const cash=p.cash,stock=s.state.stock.cafe.coffee;expect(s.command('p1',{type:'buy',item:'coffee',quantity:2})).toMatch(/Bought/);expect(p.cash).toBe(cash-120);expect(s.state.stock.cafe.coffee).toBe(stock-2);p.needs.hunger=20;s.command('p1',{type:'eat',item:'coffee'});expect(p.inventory.coffee).toBe(1);expect(p.needs.hunger).toBeGreaterThan(20);
  });
  it('only identifies a crime when police personally witness the act',()=>{
    const unseen=sim(),p=outside(unseen),victim=unseen.state.npcs.sunita;victim.zone='town';victim.x=51;victim.y=30;
    unseen.command('p1',{type:'crime',kind:'robbery',targetId:victim.id});expect(p.wanted).toBe(0);expect(unseen.state.news.every(n=>n.suspect!==p.id)).toBe(true);
    const seen=sim(),criminal=outside(seen),v=seen.state.npcs.sunita,cop=seen.state.npcs.rajesh;v.zone='town';v.x=51;v.y=30;cop.zone='town';cop.x=48;cop.y=30;cop.facing='right';seen.command('p1',{type:'crime',kind:'robbery',targetId:v.id});expect(criminal.wanted).toBeGreaterThan(0);expect(seen.state.news.some(n=>n.suspect===criminal.id)).toBe(true);
  });
  it('reduces police recognition range at night',()=>{
    const scenario=(at:number)=>{const s=sim();s.state.minutes=at;const p=outside(s,58,30),v=s.state.npcs.sunita,c=s.state.npcs.rajesh;v.zone='town';v.x=59;v.y=30;c.zone='town';c.x=50;c.y=30;c.facing='right';s.command(p.id,{type:'crime',kind:'robbery',targetId:v.id});return p.wanted;};
    expect(scenario(720)).toBeGreaterThan(0);expect(scenario(1320)).toBe(0);
  });
  it('saves accepted appointments, rejects conflicts and physically brings the NPC',()=>{
    let s=sim();s.state.minutes=1250;const p=s.state.players.p1,n=s.state.npcs.sunita;p.contacts.push(n.id);n.contacts.push(p.id);n.relationships[p.id]={trust:75,affection:35,attraction:30,status:'friends',memories:[]};
    expect(s.command(p.id,{type:'appointment',npcId:n.id,buildingId:'cafe',at:1350})).toMatch(/saved/);expect(s.command(p.id,{type:'appointment',npcId:n.id,buildingId:'rajwada',at:1360})).toMatch(/commitment/);
    s=new Simulation(JSON.parse(JSON.stringify(s.state)));advance(s,120);expect(s.state.appointments[0].status).toBe('arrived');expect(s.state.npcs.sunita.zone).toBe('cafe');
  });
  it('preserves remembered abuse and reduced trust across restart',()=>{
    const s=sim(),p=s.state.players.p1,n=s.state.npcs.rahul;p.zone=n.zone;p.x=n.x;p.y=n.y;const before=35;
    s.applyAI(p.id,n.id,{reply:'Please do not speak to me like that.',trustDelta:-10,memory:'They abused me in person.'},'nearby');const restored=new Simulation(JSON.parse(JSON.stringify(s.state)));expect(restored.state.npcs.rahul.relationships.p1.trust).toBeLessThan(before);expect(restored.state.npcs.rahul.relationships.p1.memories.join(' ')).toContain('abused');
  });
  it('restores an in-progress ambulance incident and transports the patient',()=>{
    let s=sim();s.state.eventsEnabled=false;s.proposeEvent({kind:'injury',targetId:'rohan',buildingId:'garage'});advance(s,25);s=new Simulation(JSON.parse(JSON.stringify(s.state)));advance(s,260);
    expect(s.state.incidents.some(i=>i.kind==='injury'&&i.actorId==='rohan'&&i.status==='treated')).toBe(true);expect(s.state.ledger.some(l=>l.actor==='rohan'&&l.reason.includes('ambulance'))).toBe(true);expect(s.state.vehicles.find(v=>v.id==='ambulance')!.zone).toBe('town');
  },30000);
  it('freezes absent players while friends keep the world alive',()=>{
    const s=sim();s.addPlayer('p2','Priya','female');const p=s.state.players.p1,needs={...p.needs},due=p.rentDue!;s.setOnline(p.id,false);advance(s,90);expect(p.needs).toEqual(needs);s.setOnline(p.id,true);expect(p.rentDue).toBeCloseTo(due+90);s.setOnline('p1',false);s.setOnline('p2',false);const at=s.state.minutes;s.tick(5);expect(s.state.minutes).toBe(at);
  });
  it('requires explicit mutual consent for player-player romance',()=>{
    const s=sim();s.addPlayer('p2','Priya','female');expect(s.command('p1',{type:'relationship',npcId:'p2',action:'kiss'})).toMatch(/Invitation sent/);expect(s.state.players.p1.activity).not.toContain('kiss');const invitation=s.state.invitations!.find(i=>i.fromId==='p1'&&i.toId==='p2')!;expect(s.command('p2',{type:'invitationRespond',invitationId:invitation.id,accept:true,requestId:'mutual-kiss'})).toContain('accepted kiss');expect(s.state.players.p1.activity).toContain('consensual kiss');
  });
  it('rejects furniture blocking exits without taking money',()=>{
    const s=sim(),p=s.state.players.p1,cash=p.cash;expect(s.command(p.id,{type:'furniture',action:'buy',kind:'bed',x:11,y:14})).toMatch(/beyond/);expect(p.cash).toBe(cash);expect(s.command(p.id,{type:'furniture',action:'buy',kind:'chair',x:11,y:8})).toMatch(/purchased/);expect(p.cash).toBe(cash-100);
  });
  it('pays a completed hands-on job once and rejects stacking tasks',()=>{
    const s=sim(),p=s.state.players.p1;s.state.minutes=600;s.command(p.id,{type:'job',role:'coder'});p.zone='office';p.x=3;p.y=6;const cash=p.cash;expect(s.command(p.id,{type:'work'})).toMatch(/started/);expect(s.command(p.id,{type:'work'})).toMatch(/current/);advance(s,13);expect(p.cash).toBe(cash+Math.floor(p.salary!/6));expect(s.state.ledger.filter(l=>l.actor===p.id&&l.reason.includes('Completed'))).toHaveLength(1);
  });
  it('dispatches a fire engine and physically extinguishes a real fire',()=>{
    let s=sim();s.state.eventsEnabled=false;expect(s.proposeEvent({kind:'fire',buildingId:'utility'})).toContain('physical fire');advance(s,25);s=new Simulation(JSON.parse(JSON.stringify(s.state)));advance(s,200);expect(s.state.incidents.some(i=>i.kind==='fire'&&i.zone==='utility'&&i.status==='extinguished')).toBe(true);expect(s.state.vehicles.find(v=>v.id==='fireengine')!.zone).toBe('town');
  });
  it('pursues a witnessed criminal, arrests them and releases them after the sentence',()=>{
    const s=sim(),p=outside(s),victim=s.state.npcs.sunita,cop=s.state.npcs.rajesh;victim.zone='town';victim.x=51;victim.y=30;cop.zone='town';cop.x=48;cop.y=30;cop.facing='right';s.command(p.id,{type:'crime',kind:'robbery',targetId:victim.id});advance(s,15);expect(p.zone).toBe('police');expect(p.jailUntil).toBeGreaterThan(s.state.minutes);advance(s,160);expect(p.jailUntil).toBe(0);expect(p.wanted).toBe(0);expect(p.zone).toBe('town');
  });
  it('allows walking inside the holding cell but keeps jailed players inside until release',()=>{
    const s=sim(),p=s.state.players.p1,cell=building('police')!.interior.props.find(prop=>prop.kind==='cell')!;
    p.zone='police';p.wanted=1;p.x=12;p.y=16;
    expect(s.command(p.id,{type:'surrender'})).toContain('surrendered');
    expect(p.zone).toBe('police');expect(p.jailUntil).toBeGreaterThan(s.state.minutes);
    expect(p.x).toBeGreaterThanOrEqual(cell.x);expect(p.x).toBeLessThan(cell.x+(cell.w||1));expect(p.y).toBeGreaterThanOrEqual(cell.y);expect(p.y).toBeLessThan(cell.y+(cell.h||1));
    const startY=p.y;s.command(p.id,{type:'move',dx:0,dy:1});s.tick(.2);expect(p.y).toBeGreaterThan(startY);
    for(let i=0;i<30;i++){if(i%2===0)s.command(p.id,{type:'move',dx:0,dy:1});s.tick(.1);}
    expect(p.y).toBeLessThanOrEqual(cell.y+(cell.h||1)-.25);expect(isOpenHoldingCell(p.x,p.y,s.state.furniture.police));
    expect(p.zone).toBe('police');
    s.state.minutes=p.jailUntil;s.tick(.1);expect(p.jailUntil).toBe(0);expect(p.zone).toBe('town');
  });
  it('does not let an AI acceptance fabricate an unavailable meeting',()=>{
    const s=sim(),p=s.state.players.p1,n=s.state.npcs.sunita;p.contacts.push(n.id);const reply=s.applyAI(p.id,n.id,{reply:'Yes I will be there.',action:'appointment',buildingId:'rajwada',at:900},'phone');expect(reply).toContain('working');expect(s.state.appointments).toHaveLength(0);
  });
  it('moves actual gang members to a confrontation rather than announcing an imaginary event',()=>{
    const s=sim();s.state.eventsEnabled=false;
    expect(s.proposeEvent({kind:'gang',buildingId:'sarafa'})).toContain('require nighttime');
    s.state.minutes=1200;
    expect(s.proposeEvent({kind:'gang',buildingId:'sarafa'})).toContain('travelling');
    const clash=s.state.gangs!.clashes![0];
    expect(clash.actorIds.every(id=>s.state.npcs[id].gangResident?.duty==='enforcer')).toBe(true);
    expect(clash.actorIds.every(id=>s.state.npcs[id].targetZone==='town')).toBe(true);
    advance(s,80);
    expect(clash.status).toBe('resolved');
    expect(clash.actorIds.some(id=>s.state.npcs[id].needs.health<100)).toBe(true);
    expect(s.state.npcs.dev.workplace).toBe('gunshop');expect(s.state.npcs.deepak.workplace).toBe('garage');
  });
  it('keeps thirty days of hardship recoverable and all residents simulated',()=>{
    const s=sim(),residentIds=Object.keys(s.state.npcs).sort();s.state.eventsEnabled=false;s.command('p1',{type:'time',speed:20});advance(s,30*1440);
    expect(Object.keys(s.state.npcs).sort()).toEqual(residentIds);expect(s.state.players.p1.debt).toBeGreaterThan(0);expect(s.state.stock.grocer.groceries).toBeGreaterThan(0);
    for(const n of Object.values(s.state.npcs)){
      expect(n.needs.health,n.id).toBeGreaterThan(0);
      if(n.job==='Unemployed'){expect(n.cash+n.bank,n.id).toBeGreaterThanOrEqual(0);expect(s.state.ledger.some(l=>l.actor===n.id&&l.reason==='Daily wages'),n.id).toBe(false);}
      else expect(n.cash+n.bank,n.id).toBeGreaterThan(0);
    }
    const p=s.state.players.p1;p.zone='playerhome';p.cash=0;p.bank=0;p.needs.hunger=1;p.needs.health=5;expect(s.command(p.id,{type:'aid'})).toContain('support');expect(p.needs.hunger).toBeGreaterThan(50);
  // Accelerated time now executes every quarter game minute, including NPC
  // travel and service. This month-long correctness test is not an FPS budget.
  },180000);
  it('never teleports or completes a remote prop action when its route is blocked',()=>{
    const s=sim(),n=s.state.npcs.rahul;n.zone=n.home;n.x=3;n.y=7;n.needs.hygiene=10;
    s.state.furniture[n.home].push({id:'test-top',kind:'wall',name:'Blocked wall',x:2,y:6,w:3,h:1},{id:'test-left',kind:'wall',name:'Blocked wall',x:2,y:6,w:1,h:3},{id:'test-right',kind:'wall',name:'Blocked wall',x:4,y:6,w:1,h:3},{id:'test-bottom',kind:'wall',name:'Blocked wall',x:2,y:8,w:3,h:1});
    advance(s,30);expect(n.zone).toBe(n.home);expect(n.x).toBe(3);expect(n.y).toBe(7);expect(n.needs.hygiene).toBeLessThan(20);expect(n.activity).toContain('clear route');
    n.needs.hygiene=85;s.state.minutes=600;advance(s,30);expect(n.zone).toBe(n.home);expect(n.x).toBe(3);expect(n.activity).toContain('clear route');
    s.state.furniture[n.home]=s.state.furniture[n.home].filter(p=>!p.id.startsWith('test-'));
    // The hygiene emergency lasted past breakfast. Do not invent a completed
    // meal; once the route opens the resident must physically commute to work.
    let reachedWork=false;
    for(let i=0;i<16&&!reachedWork;i++){advance(s,10);reachedWork=n.zone==='office';}
    expect(n.lastMeal).toBeUndefined();expect(reachedWork).toBe(true);
  });
  it('prefers the town street and sidewalk network over cutting across grass',()=>{
    const path=findPath('town',{x:8,y:27},{x:89,y:79});expect(path.length).toBeGreaterThan(0);const paved=path.filter(p=>townWalkCost(p)<1.2);expect(paved.length/path.length).toBeGreaterThan(.75);for(const point of path)expect(isOpen('town',point.x,point.y)).toBe(true);
  });
  it('preserves a saved meeting when the last player disconnects and the empty world pauses',()=>{
    let s=sim();const p=s.state.players.p1,n=s.state.npcs.sunita;p.contacts.push(n.id);s.command(p.id,{type:'appointment',npcId:n.id,buildingId:'cafe',at:1350});expect(s.state.appointments).toHaveLength(1);s.setOnline(p.id,false);s.tick(60);expect(s.state.appointments[0].status).toBe('scheduled');
    s=new Simulation(JSON.parse(JSON.stringify(s.state)));s.setOnline(p.id,true);advance(s,890);expect(s.state.appointments[0].status).toBe('arrived');
  });
  it('cancels an absent friend’s approaching meeting without penalising trust while others play',()=>{
    const s=sim();s.addPlayer('p2','Priya','female');const p=s.state.players.p1,n=s.state.npcs.sunita;p.contacts.push(n.id);s.command(p.id,{type:'appointment',npcId:n.id,buildingId:'cafe',at:1350});const trust=n.relationships[p.id].trust;s.setOnline(p.id,false);advance(s,820);expect(s.state.appointments[0].status).toBe('cancelled');expect(n.relationships[p.id].trust).toBe(trust);
  });
});
