import { describe, expect, it } from 'vitest';
import { RelationshipsService, hasSocialHomeAccess, socialEligibility, socialNight } from '../shared/relationships';
import { npcCareerTick } from '../shared/resident-life';
import { clothingKey, uniformForRole } from '../shared/clothing';
import { assignedBed } from '../shared/beds';
import { Simulation } from '../shared/sim';
import type { InvitationKind, JointAccount } from '../shared/types';
import { npcPurchaseFunds } from '../shared/joint-funds';

function pair() {
  const sim = new Simulation(), a = sim.addPlayer('a', 'Alex', 'male'), b = sim.addPlayer('b', 'Bea', 'female');
  sim.state.minutes = 5 * 1440 + 960; sim.state.eventsEnabled = false;
  for (const p of [a,b]) Object.assign(p, {age:25,zone:'playerhome',x:10,y:15,job:'Unemployed',workplace:'',activity:'Relaxing',shift:undefined,relationships:{}});
  b.home='home_lake';
  const goals:string[]=[];
  const service = new RelationshipsService(sim.state, {goal(p,z,point){goals.push(p.id);Object.assign(p,{zone:z,x:point.x,y:point.y});},props:z=>sim.state.furniture[z]||[],say(){},stop(){}});
  const propose = (kind:InvitationKind) => { service.propose(a,b,kind); return sim.state.invitations!.at(-1)!; };
  const accept = (kind:InvitationKind) => {const offer=propose(kind);return service.command(b,{type:'invitationRespond',invitationId:offer.id,accept:true,requestId:`accept-${offer.id}`});};
  return {sim,a,b,service,goals,propose,accept};
}

describe('explicit relationship agreements',()=>{
  it('cannot break up with a stranger',()=>{const {a,b,service}=pair();expect(service.breakup(a,b)).toContain('not in a relationship');expect(a.relationships[b.id]?.status).not.toBe('ex-partner');});
  it('requires the named recipient to accept; retries after restart do not repeat the milestone',()=>{
    const {sim,a,b,service,propose}=pair(), offer=propose('dating');
    expect(a.relationships[b.id]?.status).not.toBe('dating');
    expect(service.command(a,{type:'invitationRespond',invitationId:offer.id,accept:true})).toContain('not addressed');
    const command={type:'invitationRespond',invitationId:offer.id,accept:true,requestId:'consent-1'};
    const result=service.command(b,command), affection=b.relationships[a.id].affection;
    expect(a.relationships[b.id].status).toBe('dating');expect(b.relationships[a.id].status).toBe('dating');
    const restored=new Simulation(JSON.parse(JSON.stringify(sim.state)));
    expect(restored.command(b.id,command)).toBe(result);
    expect(restored.state.players[b.id].relationships[a.id].affection).toBe(affection);
  });
  it('expires an unanswered approach after 30 game minutes and permits only one pending recipient offer',()=>{
    const {sim,a,b,service,propose}=pair(), offer=propose('dating');
    expect(service.propose(a,b,'kiss')).toContain('pending');expect(sim.state.invitations).toHaveLength(1);
    sim.state.minutes+=30;service.tick();expect(offer.status).toBe('expired');
    expect(service.command(b,{type:'invitationRespond',invitationId:offer.id,accept:true})).toContain('expired');
    expect(a.relationships[b.id]?.status).not.toBe('dating');
  });
  it('rechecks sobriety and proximity at acceptance, and casual intimacy preserves commitment status',()=>{
    const {sim,a,b,service,propose,accept}=pair();accept('dating');
    const offer=propose('kiss');b.intoxication={level:80,lastUpdatedAt:sim.state.minutes};
    expect(service.command(b,{type:'invitationRespond',invitationId:offer.id,accept:true})).toContain('sober');
    delete b.intoxication;
    for(const n of Object.values(sim.state.npcs))if(n.zone===a.zone)n.zone='town';
    expect(accept('casual')).toContain('accepted');expect(a.relationships[b.id].status).toBe('dating');
    const distant=propose('makeout');b.x+=10;
    expect(service.command(b,{type:'invitationRespond',invitationId:distant.id,accept:true})).toContain('closer');
  });
  it('centralizes adult, family, opposite-gender and exclusivity checks',()=>{
    const {sim,a,b,accept}=pair();
    b.age=17;expect(socialEligibility(sim.state,a,b,'dating').ready).toBe(false);b.age=25;
    b.gender='male';expect(socialEligibility(sim.state,a,b,'dating').ready).toBe(false);b.gender='female';
    a.relationships[b.id]={trust:100,affection:100,attraction:100,status:'sibling',memories:[]};
    expect(socialEligibility(sim.state,a,b,'dating').ready).toBe(false);delete a.relationships[b.id];
    accept('dating');const c=sim.addPlayer('c','Cara','female');Object.assign(c,{age:25,zone:a.zone,x:a.x,y:a.y});
    expect(socialEligibility(sim.state,a,c,'dating').reason).toContain('committed');
  });
  it('keeps overnight approaches in the preceding evening',()=>{
    expect(socialNight(5*1440+60)).toBe(socialNight(4*1440+1300));
    expect(socialNight(5*1440+1200)).toBeGreaterThan(socialNight(5*1440+60));
  });
});

describe('shared homes and money conservation',()=>{
  it('requires an eligible bed and separate wage-pooling consent, preserving existing savings',()=>{
    const {sim,a,b,service,accept}=pair();accept('dating');
    expect(service.propose(a,b,'shareFinances')).toContain('Move in');
    sim.state.furniture[a.home].push({id:'couple-bed',kind:'bed',name:'Guest bed',x:20,y:12});
    const savings=[a.bank,b.bank],oldHome=b.home;
    expect(accept('cohabit')).toContain('accepted');expect(b.home).toBe(a.home);
    expect(b.jointAccountId).toBeUndefined();expect(sim.state.households![a.householdId!].previousHousing[b.id].home).toBe(oldHome);
    expect(accept('shareFinances')).toContain('pooled');expect([a.bank,b.bank]).toEqual(savings);
    expect(a.jointAccountId).toBe(b.jointAccountId);
  });
  it('credits both wages, validates owners and overdrafts, and splits odd cents consistently exactly once',()=>{
    const {sim,a,b,service,accept}=pair();accept('dating');
    sim.state.furniture[a.home].push({id:'couple-bed',kind:'bed',name:'Guest bed',x:20,y:12});accept('cohabit');accept('shareFinances');
    const account=sim.state.jointAccounts![a.jointAccountId!], personalBefore=a.cash+a.bank+b.cash+b.bank;
    expect(service.payroll(a,101,'Employment wages')).toBe(true);expect(service.payroll(b,100.01,'Employment wages')).toBe(true);
    expect(service.payroll(a,50,'Gift')).toBe(false);
    const cmd={type:'jointTransfer',accountId:account.id,action:'withdraw',amount:20,requestId:'withdraw-1'};
    service.command(b,cmd);service.command(b,cmd);expect(account.balance).toBeCloseTo(181.01);
    expect(account.transactions.filter(t=>t.actorId===b.id&&t.amount===-20)).toHaveLength(1);
    expect(service.command(b,{...cmd,amount:1000,requestId:'overdraft'})).toContain('Insufficient');
    const outsider=sim.addPlayer('outsider','Other','male');
    expect(service.command(outsider,{...cmd,requestId:'not-owner'})).toContain('not own');
    const bankBefore=[a.bank,b.bank];service.command(a,{type:'financialSharing',action:'end',requestId:'separate'});
    expect(a.bank-bankBefore[0]).toBeCloseTo(90.51);expect(b.bank-bankBefore[1]).toBeCloseTo(90.5);
    expect(a.cash+a.bank+b.cash+b.bank).toBeCloseTo(personalBefore+201.01);
    expect(account.active).toBe(false);expect(account.balance).toBe(0);expect(service.payroll(a,50,'Employment wages')).toBe(false);
  });
  it('returns a moved-in partner to eligible housing and ends sharing on breakup',()=>{
    const {sim,a,b,service,accept}=pair();accept('dating');sim.state.furniture[a.home].push({id:'couple-bed',kind:'bed',name:'Guest bed',x:20,y:12});
    accept('cohabit');accept('shareFinances');service.payroll(a,200,'Employment wages');
    expect(service.breakup(a,b)).toContain('ended');expect(b.home).not.toBe(a.home);
    const residents=[...Object.values(sim.state.players),...Object.values(sim.state.npcs)];
    expect(assignedBed(b,sim.state.furniture[b.home],residents)).toBeDefined();expect(b.rentDue).toBeGreaterThanOrEqual(sim.state.minutes);
    expect(a.householdId).toBeUndefined();expect(b.householdId).toBeUndefined();expect(a.jointAccountId).toBeUndefined();
    expect(a.relationships[b.id].status).toBe('ex-partner');
  });
});

describe('persistent dates',()=>{
  it.each(['vehicle','taxiRideId'] as const)('keeps accepted date travel active while using %s, while new consent still requires availability',transport=>{
    const {sim,a,b,service,accept}=pair();accept('date');const date=sim.state.dates![0];
    b[transport]='date-transport';
    expect(socialEligibility(sim.state,a,b,'dating').ready).toBe(false);
    service.tick();expect(date.phase).toBe('travel');
    b.age=17;sim.state.minutes+=2;service.tick();expect(date.phase).toBe('cancelled');
  });
  it('requires travelers to finish their ride before the meeting can socialize',()=>{
    const {sim,a,b,service,accept}=pair();accept('date');const date=sim.state.dates![0];
    Object.assign(a,{zone:date.buildingId,x:10,y:10});Object.assign(b,{zone:date.buildingId,x:11,y:10});
    service.tick();expect(date.phase).toBe('meet');b.taxiRideId='late-ride';sim.state.minutes+=2;
    service.tick();expect(date.phase).toBe('cancelled');
  });
  it('waits for player travel, meets and socializes physically, and allows either participant to cancel',()=>{
    const {sim,a,b,service,goals,propose}=pair();const offer=propose('date');offer.buildingId='cafe';
    service.command(b,{type:'invitationRespond',invitationId:offer.id,accept:true});const date=sim.state.dates![0];
    service.tick();expect(date.phase).toBe('travel');expect(goals).toEqual([]);
    Object.assign(a,{zone:'cafe',x:10,y:10});Object.assign(b,{zone:'cafe',x:11,y:10});sim.state.minutes+=2;service.tick();expect(date.phase).toBe('meet');
    sim.state.minutes+=2;service.tick();expect(date.phase).toBe('socialize');
    expect(service.command(a,{type:'dateCancel',dateId:date.id,requestId:'cancel-date'})).toContain('cancelled');
    expect(date.phase).toBe('cancelled');
  });
  it('migrates legacy adults deterministically without resetting their balances or lives',()=>{
    const {sim,a,b}=pair();delete a.age;delete b.age; a.cash=731;a.bank=1982;a.inventory.keepsake=1;
    a.relationships[b.id]={trust:90,affection:80,attraction:60,status:'dating',memories:['Established couple']};
    const restored=new Simulation(JSON.parse(JSON.stringify(sim.state))),again=new Simulation(JSON.parse(JSON.stringify(sim.state)));
    expect(restored.state.players.a.age).toBeGreaterThanOrEqual(18);expect(restored.state.players.a.age).toBe(again.state.players.a.age);
    expect(restored.state.players.a).toMatchObject({cash:731,bank:1982,home:a.home,inventory:{keepsake:1},relationships:{b:{status:'dating'}}});
  });
});

describe('autonomous social routines and interrupted consent',()=>{
  it('physically approaches once per night, never stacking pending player offers',()=>{
    const {sim,a,b,service,goals}=pair();b.online=false;
    const n=sim.state.npcs.ananya;
    Object.assign(n,{age:25,gender:'female',zone:a.zone,x:a.x+7,y:a.y,job:'Unemployed',workplace:'',shift:undefined,npcRoster:[],activity:'Relaxing',leisure:{venueId:'bar',night:5,startedAt:sim.state.minutes,leaveAt:sim.state.minutes+120,nextDrinkAt:sim.state.minutes+60,drinks:0}});
    service.tick();expect(goals).toContain(n.id);expect(sim.state.invitations).toHaveLength(0);
    sim.state.minutes+=2;service.tick();expect(sim.state.invitations).toHaveLength(1);
    const offer=sim.state.invitations![0];expect(offer.fromId).toBe(n.id);expect(offer.toId).toBe(a.id);
    service.command(a,{type:'invitationRespond',invitationId:offer.id,accept:false});
    sim.state.minutes+=2;service.tick();expect(sim.state.invitations).toHaveLength(1);
    sim.state.minutes+=1440;service.tick();expect(sim.state.invitations).toHaveLength(2);
  });
  it('lets available adult NPCs mutually establish an exclusive relationship without player commands',()=>{
    const {sim,a,b,service}=pair();a.online=b.online=false;
    const left=sim.state.npcs.ananya,right=sim.state.npcs.rahul;
    for(const n of [left,right])Object.assign(n,{age:25,zone:'bar',x:6,y:8,shift:undefined,npcRoster:[],workplace:'',job:'Unemployed',activity:'Socialising',leisure:{venueId:'bar',night:5,startedAt:sim.state.minutes,leaveAt:sim.state.minutes+120,nextDrinkAt:sim.state.minutes+60,drinks:0}});
    left.relationships[right.id]=right.relationships[left.id]={trust:75,affection:70,attraction:70,status:'friends',memories:[]};
    service.tick();expect(left.relationships[right.id].status).toBe('dating');expect(right.relationships[left.id].status).toBe('dating');
    expect(sim.state.invitations!.some(i=>i.fromId===left.id&&i.toId===right.id&&i.status==='accepted')).toBe(true);
    const count=sim.state.invitations!.length,affection=left.relationships[right.id].affection;
    sim.state.minutes+=15;service.tick();expect(sim.state.invitations).toHaveLength(count);expect(left.relationships[right.id].affection).toBe(affection);
  });
  it('revalidates sobriety at the private encounter start after venue consent and physical travel',()=>{
    const {sim,a,b,service,accept}=pair();a.zone=b.zone='bar';expect(accept('casual')).toContain('accepted');
    const date=sim.state.dates![0];expect(date).toMatchObject({encounterKind:'casual',phase:'travel',buildingId:b.home});
    expect(a.activity).not.toContain('fade to black');
    for(const n of Object.values(sim.state.npcs))if(n.zone===b.home)n.zone='town';
    Object.assign(a,{zone:b.home,x:12,y:12});Object.assign(b,{zone:b.home,x:13,y:12});
    service.tick();expect(date.phase).toBe('meet');
    b.intoxication={level:80,lastUpdatedAt:sim.state.minutes};sim.state.minutes+=2;service.tick();
    expect(date.phase).toBe('cancelled');expect(a.activity).not.toContain('fade to black');
    expect(a.relationships[b.id].status).not.toBe('dating');
  });
  it('preserves a previous owned home without inventing rent when moving out',()=>{
    const {sim,a,b,service,accept}=pair();
    b.home='home_sale';b.ownedHomes=['home_sale'];delete b.rentDue;delete b.rental;
    sim.state.furniture.home_sale.push({id:'owner-bed',kind:'bed',name:'Owned bed',x:8,y:12});
    sim.state.furniture[a.home].push({id:'couple-bed',kind:'bed',name:'Guest bed',x:20,y:12});accept('dating');accept('cohabit');
    expect(service.command(b,{type:'moveOut',requestId:'owner-move'})).toContain('restored');
    expect(b.home).toBe('home_sale');expect(b.rentDue).toBeUndefined();expect(b.rental).toBeUndefined();expect(b.ownedHomes).toContain('home_sale');
  });
  it('cancels a date when emergency duty takes priority over the shared activity',()=>{
    const {sim,a,b,service,accept}=pair();accept('date');const date=sim.state.dates![0];
    sim.state.incidents.push({id:'priority-call',kind:'fire',zone:'town',x:40,y:40,status:'responding',responderId:b.id,identified:false,at:sim.state.minutes,progress:0});
    service.tick();expect(date.phase).toBe('cancelled');
  });
});


describe('ending and retrying social plans',()=>{
  it('cancels active pair dates and pending invitations on breakup',()=>{
    const {sim,a,b,service,accept,propose}=pair();accept('dating');accept('date');const pending=propose('kiss');
    expect(service.breakup(a,b)).toContain('ended');expect(sim.state.dates![0].phase).toBe('cancelled');expect(pending.status).not.toBe('pending');
    expect(service.command(b,{type:'invitationRespond',invitationId:pending.id,accept:true})).not.toContain('Both participants accepted');
  });
  it('discards stale proposals and prevents the planner repeating an approach after decline that night',()=>{
    const {sim,a,b}=pair();b.online=false;const n=sim.state.npcs.ananya;
    Object.assign(n,{age:25,zone:a.zone,x:a.x+1,y:a.y,job:'Unemployed',workplace:'',shift:undefined,npcRoster:[],activity:'Relaxing'});
    const proposal={fromId:n.id,toId:a.id,kind:'dating'};
    expect(sim.applySocialPlan(proposal,sim.state.minutes-16)).toBe(false);
    expect(sim.applySocialPlan(proposal,sim.state.minutes)).toBe(true);
    const offer=sim.state.invitations!.at(-1)!;sim.command(a.id,{type:'invitationRespond',invitationId:offer.id,accept:false});
    expect(sim.applySocialPlan(proposal,sim.state.minutes)).toBe(false);
    sim.state.minutes+=1440;expect(sim.applySocialPlan(proposal,sim.state.minutes)).toBe(true);
  });
  it('grants only the invited participant temporary nighttime home access and revokes it on cancellation',()=>{
    const {sim,a,b,service,accept}=pair();sim.state.minutes=5*1440+1380;accept('private');const encounter=sim.state.dates![0];
    expect(hasSocialHomeAccess(sim.state,a,b.home)).toBe(true);expect(hasSocialHomeAccess(sim.state,a,'home_office')).toBe(false);
    const stranger=sim.addPlayer('stranger','Stranger','male');expect(hasSocialHomeAccess(sim.state,stranger,b.home)).toBe(false);
    service.command(a,{type:'dateCancel',dateId:encounter.id});expect(hasSocialHomeAccess(sim.state,a,b.home)).toBe(false);
  });
});


describe('expanded productive NPC payroll',()=>{
  it('spends pooled funds on household essentials with attributed debits, conserving cash and avoiding overdrafts',()=>{
    const {sim,a}=pair(),worker=sim.state.npcs.rahul;
    Object.assign(worker,{zone:'grocer',cash:0,debt:0,inventory:{groceries:0},jointAccountId:'shopping-joint'});
    const account:JointAccount={id:'shopping-joint',memberIds:[worker.id,a.id],balance:200,active:true,createdAt:sim.state.minutes,transactions:[]};
    sim.state.jointAccounts![account.id]=account;a.jointAccountId=account.id;
    const stock=sim.state.stock.grocer.groceries;
    expect(npcPurchaseFunds(sim.state,worker)).toBe(200);
    (sim as any).npcGroceries(worker);
    expect(worker.cash).toBe(0);expect(worker.debt).toBe(0);expect(worker.inventory.groceries).toBe(4);
    expect(sim.state.stock.grocer.groceries).toBe(stock-1);expect(account.balance).toBe(90);
    expect(account.transactions).toHaveLength(1);
    expect(account.transactions[0]).toMatchObject({actorId:worker.id,amount:-110,reason:'Household grocery shopping'});
    (sim as any).npcGroceries(worker);
    expect(account.balance).toBe(90);expect(account.transactions).toHaveLength(1);expect(worker.cash).toBe(0);
    expect(worker.debt).toBe(110);expect(sim.state.stock.grocer.groceries).toBe(stock-1);
    worker.cash=25;account.balance=200;
    (sim as any).npcGroceries(worker);
    expect(account.balance).toBe(115);expect(worker.cash).toBe(0);
    expect(account.transactions.at(-1)).toMatchObject({actorId:worker.id,amount:-85});
  });
  it('limits autonomous spending to an active owned NPC account and keeps player purchases explicit',()=>{
    const {sim,a,b}=pair(),worker=sim.state.npcs.rahul;
    const account:JointAccount={id:'ownership-joint',memberIds:[a.id,b.id],balance:500,active:true,createdAt:sim.state.minutes,transactions:[]};
    sim.state.jointAccounts![account.id]=account;worker.jointAccountId=a.jointAccountId=account.id;worker.cash=0;a.cash=23;
    expect(npcPurchaseFunds(sim.state,worker)).toBe(0);expect(npcPurchaseFunds(sim.state,a)).toBe(23);
    account.memberIds=[a.id,worker.id];expect(npcPurchaseFunds(sim.state,worker)).toBe(500);
    account.active=false;expect(npcPurchaseFunds(sim.state,worker)).toBe(0);
  });
  it('pools daily wages into the joint account, preserving personal cash and independent earnings',()=>{
    const {sim,a,service}=pair(),worker=sim.state.npcs.rahul;
    sim.state.minutes=600;
    Object.assign(worker,{job:'Software developer',role:'coder',workplace:'office',zone:'office',npcRoster:Array.from({length:7},()=>[540,1020]),cash:700,lastPaidDay:-1});
    delete worker.npcCareer;
    const uniform=uniformForRole('coder')!;worker.inventory[clothingKey(uniform.id)]=1;worker.outfitId=uniform.id;
    const account:JointAccount={id:'career-joint',memberIds:[worker.id,a.id] as [string,string],balance:0,active:true,createdAt:sim.state.minutes,transactions:[]};
    sim.state.jointAccounts![account.id]=account;worker.jointAccountId=a.jointAccountId=account.id;
    const pay=(actor:typeof worker,amount:number,reason:string)=>{if(!service.payroll(actor,amount,reason))actor.cash+=amount;sim.state.ledger.push({actor:actor.id,amount,reason,at:sim.state.minutes});};
    npcCareerTick(sim.state,worker,12,true,pay);
    // Payroll now settles as daily wages once attendance reaches 120 minutes,
    // instead of crediting each work unit immediately.
    sim.state.minutes=720;npcCareerTick(sim.state,worker,120,true,pay);
    expect(account.transactions.some(t=>t.reason==='Daily wages'&&t.amount>0)).toBe(true);
    expect(account.balance).toBe(account.transactions.reduce((sum,t)=>sum+t.amount,0));expect(worker.cash).toBe(700);
    expect(service.payroll(worker,50,'Completed home freelance task')).toBe(false);
    service.command(a,{type:'financialSharing',action:'end'});
    sim.state.minutes=1440+720;npcCareerTick(sim.state,worker,120,true,pay);expect(worker.cash).toBeGreaterThan(700);
  });
});
