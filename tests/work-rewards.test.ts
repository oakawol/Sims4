import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { clothingKey, uniformForRole } from '../shared/clothing';
import { employmentDailyPay, employmentTaskCompleted, employmentTaskFailed, employmentTick, replyWorkEmail } from '../shared/employment';
import { promotionStatus, workRewardStatus } from '../shared/work-rewards';
import { CAREERS } from '../shared/world';
import type { Actor, Role } from '../shared/types';
import { standAt } from '../shared/pathfinding';

const roles = Object.keys(CAREERS) as Role[];

/** Exercise the actual employment clock without unrelated NPC simulation or rent. */
function fixture(role: Role = 'coder', uniform = true, at?: number) {
  const sim = new Simulation();
  sim.state.eventsEnabled = false;
  sim.state.minutes = at ?? CAREERS[role].shift[0] - 30;
  const player = sim.addPlayer('reward-worker', 'Reward worker', 'female');
  sim.command(player.id, { type:'job', role });
  player.zone = player.workplace;
  if (uniform) player.inventory[clothingKey(uniformForRole(role)!.id)] = 1;
  return sim;
}
function hooks(sim: Simulation) {
  return {
    transaction:(actor: Actor, amount: number, reason: string) => {
      actor.cash += amount;
      sim.state.ledger.push({ at:sim.state.minutes, actor:actor.id, amount, reason });
    },
    say:() => {},
  };
}
const worker = (sim: Simulation) => sim.state.players['reward-worker'];
function tickTo(sim: Simulation, at: number) {
  while (sim.state.minutes < at) {
    const gm = Math.min(1,at-sim.state.minutes);
    sim.state.minutes += gm;
    employmentTick(sim.state,gm,hooks(sim));
  }
}
function startShift(sim: Simulation, day: number) {
  const p = worker(sim);
  sim.state.minutes = day*1440+p.shift![0]-1;
  employmentTick(sim.state,.25,hooks(sim));
  p.zone = p.workplace;
}
function completeTask(sim: Simulation) {
  employmentTaskCompleted(sim.state,worker(sim),hooks(sim));
}
function shift(sim: Simulation, day: number, options: {tasks?:number; absentMinutes?:number; uniform?:boolean; failed?:boolean} = {}) {
  const p = worker(sim);
  startShift(sim,day);
  const begin = day*1440+p.shift![0], end = day*1440+p.shift![1];
  if (options.uniform === false) delete p.inventory[clothingKey(uniformForRole(p.role)!.id)];
  for (let task=0;task<(options.tasks ?? 6);task++) {
    tickTo(sim,begin+20+task*20);
    completeTask(sim);
  }
  if(options.failed) employmentTaskFailed(sim.state,p);
  if (options.absentMinutes) {
    p.zone = p.home;
    tickTo(sim,end);
  } else tickTo(sim,end);
  return workRewardStatus(p,sim.state.minutes);
}

const netPay = (sim: Simulation, gross: number) =>
  gross - Math.round(gross * sim.state.communityAid.salaryTaxRate) - Math.round(gross * .02);

describe('workplace bonuses and hard earned promotions', () => {
  it.each(roles)('rewards uniform work and a perfect full shift for %s', role => {
    const sim = fixture(role), p = worker(sim), salary = p.salary!, before = p.cash;
    const status = shift(sim,0);
    expect(status.lastReview).toMatchObject({day:0,tasks:6,perfect:true});
    expect(status.lastReview!.attendance).toBeGreaterThanOrEqual(95);
    expect(status.lastReview!.uniformBonus).toBe(Math.floor(salary*.05));
    expect(status.lastReview!.dayBonus).toBe(Math.floor(salary*.15));
    expect(status.lastReview!.weekBonus).toBe(0);
    expect(p.cash-before).toBe(Math.floor(salary*.05)+Math.floor(salary*.15));
    expect(promotionStatus(p)).toMatchObject({level:0,qualifyingShifts:1,perfectShifts:1});
    expect(promotionStatus(p).points).toBeLessThanOrEqual(6);
    expect(promotionStatus(p).points).toBeGreaterThan(5);
  });

  it('requires a full shift as well as six tasks, rather than paying a perfect bonus after a brief visit', () => {
    const sim = fixture(), p = worker(sim), before = p.cash;
    const status = shift(sim,0,{absentMinutes:480});
    expect(status.lastReview?.perfect).toBe(false);
    expect(status.lastReview?.dayBonus || 0).toBe(0);
    expect(promotionStatus(p).perfectShifts).toBe(0);
    expect(p.cash-before).toBeLessThan(Math.floor(p.salary!*.15));
  });

  it('does not give a perfect-day or uniform bonus for merely standing at work without completing six tasks', () => {
    const sim = fixture(), p = worker(sim), before = p.cash;
    shift(sim,0,{tasks:0});
    expect(workRewardStatus(p,sim.state.minutes).lastReview?.perfect).toBe(false);
    expect(p.cash).toBe(before);
    expect(promotionStatus(p).perfectShifts).toBe(0);
  });

  it('does not reward uniform ownership without wearing that role’s actual uniform on completed work', () => {
    const sim = fixture('coder',false), p = worker(sim);
    p.inventory[clothingKey(uniformForRole('police')!.id)] = 1;
    p.outfitId = uniformForRole('police')!.id;
    startShift(sim,0);tickTo(sim,p.shift![0]+20);
    const before = p.cash;
    completeTask(sim);
    expect(p.cash).toBe(before);
    expect(workRewardStatus(p,sim.state.minutes).uniformBonusToday).toBe(0);
  });

  it('caps a day at six completed tasks and one full uniform supplement instead of rewarding repeated completion calls', () => {
    const sim=fixture(),p=worker(sim);startShift(sim,0);tickTo(sim,p.shift![0]+20);
    const before=p.cash;
    for(let task=0;task<12;task++) completeTask(sim);
    expect(p.employment!.tasks).toBe(6);
    expect(p.cash-before).toBe(Math.floor(p.salary!*.05));
    expect(workRewardStatus(p,sim.state.minutes).uniformBonusToday).toBe(Math.floor(p.salary!*.05));
  });

  it('allows future perfect shifts after buying the correct uniform following a previous day’s uniform fine', () => {
    const sim=fixture('coder',false),p=worker(sim);
    shift(sim,0);
    expect(p.employment!.uniformCheck?.fined).toBe(true);
    expect(workRewardStatus(p,sim.state.minutes).lastReview?.perfect).toBe(false);
    p.inventory[clothingKey(uniformForRole('coder')!.id)]=1;
    shift(sim,1);
    expect(workRewardStatus(p,sim.state.minutes).lastReview?.perfect).toBe(true);
    expect(workRewardStatus(p,sim.state.minutes).lastReview?.dayBonus).toBe(Math.floor(p.salary!*.15));
  });

  it('requires six clean tasks for the perfect-day reward but clears yesterday’s task failure on the next shift', () => {
    const sim=fixture(),p=worker(sim);
    shift(sim,0,{failed:true});
    expect(workRewardStatus(p,sim.state.minutes).lastReview).toMatchObject({tasks:6,attendance:100,perfect:false,dayBonus:0});
    shift(sim,1);
    expect(workRewardStatus(p,sim.state.minutes).lastReview).toMatchObject({tasks:6,attendance:100,perfect:true,dayBonus:Math.floor(p.salary!*.15)});
  });

  it('clips fast clock intervals to the roster boundaries without inflating attendance or losing the final shift minutes', () => {
    const sim=fixture(),p=worker(sim),begin=p.shift![0],end=p.shift![1];
    sim.state.minutes=begin+10;employmentTick(sim.state,40,hooks(sim));
    expect(p.employment!.scheduledMinutes).toBe(10);expect(p.employment!.attendanceMinutes).toBe(10);
    for(let task=0;task<6;task++) completeTask(sim);
    sim.state.minutes=end+10;employmentTick(sim.state,end-begin,hooks(sim));
    expect(p.employment!.scheduledMinutes).toBe(600);expect(p.employment!.attendanceMinutes).toBe(600);
    expect(workRewardStatus(p,sim.state.minutes).lastReview).toMatchObject({attendance:100,perfect:true});
  });

  it('counts a sixth real task finishing exactly at the shift boundary before reviewing the perfect day at 20× speed', () => {
    const sim=fixture(),p=worker(sim);startShift(sim,0);
    for(let task=0;task<5;task++){tickTo(sim,p.shift![0]+20+task*20);completeTask(sim);}
    tickTo(sim,p.shift![1]-12);
    const desk=sim.state.furniture.office.find(prop=>prop.kind==='desk')!;
    Object.assign(p,{zone:'office',...standAt('office',{x:desk.x+(desk.w||1)/2,y:desk.y+(desk.h||1)+.7},sim.state.furniture.office),workDay:0,workCount:5});
    const before=p.cash;
    expect(sim.command(p.id,{type:'work'})).toContain('Task started');
    expect(p.taskUntil).toBe(p.shift![1]);
    sim.state.speed=20;sim.tick(.6);
    expect(sim.state.minutes).toBe(p.shift![1]);
    expect(p.employment!.tasks).toBe(6);expect(p.workCount).toBe(6);
    const status=workRewardStatus(p,sim.state.minutes);
    expect(status.lastReview).toMatchObject({tasks:6,attendance:100,perfect:true,uniformBonus:Math.floor(p.salary!*.05),dayBonus:Math.floor(p.salary!*.15)});
    const lastBaseTask=p.salary!-Math.floor(p.salary!*5/6);
    const lastUniform=Math.floor(p.salary!*.05)-Math.floor(5*p.salary!*.05/6);
    expect(p.cash-before).toBe(netPay(sim,lastBaseTask)+netPay(sim,lastUniform)+netPay(sim,Math.floor(p.salary!*.15)));
  });

  it('does not extend the exact-boundary allowance to a task completion after the shift has ended', () => {
    const sim=fixture(),p=worker(sim);startShift(sim,0);
    for(let task=0;task<5;task++){tickTo(sim,p.shift![0]+20+task*20);completeTask(sim);}
    tickTo(sim,p.shift![1]-1);
    const before=p.cash,uniform=workRewardStatus(p,sim.state.minutes).uniformBonusToday;
    sim.state.minutes=p.shift![1]+.25;
    completeTask(sim);
    expect(p.employment!.tasks).toBe(5);expect(p.cash).toBe(before);
    expect(workRewardStatus(p,sim.state.minutes).uniformBonusToday).toBe(uniform);
    employmentTick(sim.state,1.25,hooks(sim));
    expect(workRewardStatus(p,sim.state.minutes).lastReview).toMatchObject({tasks:5,perfect:false,dayBonus:0});
    expect(promotionStatus(p).perfectShifts).toBe(0);
  });

  it('does not award perfect attendance on a partial onboarding day', () => {
    const sim = fixture('coder',true,900), p = worker(sim);
    for(let i=0;i<6;i++) completeTask(sim);
    tickTo(sim,p.shift![1]);
    expect(workRewardStatus(p,sim.state.minutes).lastReview?.dayBonus || 0).toBe(0);
    expect(promotionStatus(p).perfectShifts).toBe(0);
    expect(promotionStatus(p).qualifyingShifts).toBe(0);
  });

  it('does not treat the last hour after reconnecting as a whole perfectly attended shift', () => {
    const sim = fixture(), p = worker(sim);
    startShift(sim,0);tickTo(sim,p.shift![0]+60);
    sim.setOnline(p.id,false);
    sim.state.minutes=p.shift![1]-70;
    employmentTick(sim.state,1,hooks(sim));
    sim.setOnline(p.id,true);
    for(let i=0;i<6;i++) completeTask(sim);
    tickTo(sim,p.shift![1]);
    expect(workRewardStatus(p,sim.state.minutes).lastReview?.perfect).toBe(false);
    expect(workRewardStatus(p,sim.state.minutes).lastReview?.dayBonus || 0).toBe(0);
    expect(promotionStatus(p).perfectShifts).toBe(0);
  });

  it.each([1,4])('settles an already earned perfect shift once when reconnecting on day %s without inventing offline absences', returnDay => {
    let sim=fixture(),p=worker(sim);startShift(sim,0);
    for(let task=0;task<6;task++){tickTo(sim,p.shift![0]+20+task*20);completeTask(sim);}
    tickTo(sim,p.shift![1]-10);
    expect(p.employment!.scheduledMinutes).toBe(590);expect(p.employment!.attendanceMinutes).toBe(590);
    expect(p.employment!.tasks).toBe(6);expect(p.employment!.rewards!.lastReview).toBeUndefined();
    const before=p.cash,bonus=Math.floor(p.salary!*.15);
    sim.setOnline(p.id,false);
    sim.state.minutes=returnDay*1440+500;
    sim.setOnline(p.id,true);
    expect(p.cash).toBe(before+netPay(sim,bonus));
    expect(p.employment!.rewards!.lastReview).toMatchObject({day:0,tasks:6,attendance:98.33,perfect:true,dayBonus:bonus});
    expect(p.employment!.rewards!.week.perfectDays).toEqual([0]);
    expect(promotionStatus(p)).toMatchObject({qualifyingShifts:1,perfectShifts:1});
    expect(promotionStatus(p).points).toBeGreaterThan(5.9);expect(promotionStatus(p).points).toBeLessThanOrEqual(6);
    expect(p.employment!.day).toBe(returnDay);expect(p.employment!.reviewEligible).toBe(false);
    expect(p.employment!.misses).toBe(0);expect(p.employment!.fines).toBe(0);
    expect(sim.state.workEmails!.filter(email=>email.kind==='warning'||email.kind==='fine')).toHaveLength(0);
    // Scope the ledger to this worker: reloading legitimately catches up
    // unrelated NPC Community Aid (₹400/day bank credit for missed
    // midnights), which this employment-clock fixture excludes.
    const after=structuredClone({cash:p.cash,promotion:promotionStatus(p),ledger:sim.state.ledger.filter(row=>row.actor===p.id),week:p.employment!.rewards!.week});
    sim=new Simulation(structuredClone(sim.state));p=worker(sim);
    sim.setOnline(p.id,false);sim.setOnline(p.id,true);employmentTick(sim.state,1,hooks(sim));
    expect(p.cash).toBe(after.cash);expect(promotionStatus(p)).toEqual(after.promotion);
    expect(sim.state.ledger.filter(row=>row.actor===p.id)).toEqual(after.ledger);expect(p.employment!.rewards!.week).toEqual(after.week);
    expect(sim.state.ledger.filter(row=>row.actor===p.id&&row.reason.startsWith('Perfect workday bonus'))).toHaveLength(1);
  });

  it('applies the uniform bonus to actual paid work and counts neither a started nor cancelled task as completion', () => {
    const sim = fixture(), p = worker(sim);
    const desk=sim.state.furniture.office.find(prop=>prop.kind==='desk')!;
    Object.assign(p,standAt('office',{x:desk.x+(desk.w||1)/2,y:desk.y+(desk.h||1)+.7},sim.state.furniture.office));
    sim.state.minutes=p.shift![0]+20;
    const before=p.cash;
    expect(sim.command(p.id,{type:'work'})).toContain('Task started');
    expect(p.employment!.tasks).toBe(0);
    p.zone=p.home;
    sim.tick(13);
    expect(p.employment!.tasks).toBe(0);expect(p.cash).toBe(before);
    Object.assign(p,{zone:'office',...standAt('office',{x:desk.x+(desk.w||1)/2,y:desk.y+(desk.h||1)+.7},sim.state.furniture.office)});
    sim.command(p.id,{type:'move',dx:0,dy:0});
    expect(sim.command(p.id,{type:'work'})).toContain('Task started');
    sim.tick(13);
    const baseTask=Math.floor(p.salary!/6), uniform=Math.floor(p.salary!*.05/6);
    expect(p.employment!.tasks).toBe(1);expect(p.cash-before).toBe(netPay(sim,baseTask)+netPay(sim,uniform));
    expect(workRewardStatus(p,sim.state.minutes).uniformBonusToday).toBe(uniform);
  });

  it('pays a perfect calendar week once, permits the scheduled rest day, and persists the award across reload', () => {
    let sim = fixture();
    for(let day=0;day<6;day++) shift(sim,day);
    let p = worker(sim), status = workRewardStatus(p,sim.state.minutes);
    expect(status.lastReview).toMatchObject({day:5,perfect:true,weekBonus:Math.floor(p.salary!*.5)});
    expect(status.perfectDaysThisWeek).toBe(6);
    const before = p.cash, ledgerCount = sim.state.ledger.filter(row=>row.actor===p.id).length; // worker only; reload aid catch-up is unrelated NPC income
    sim = new Simulation(structuredClone(sim.state));p = worker(sim);
    employmentTick(sim.state,1,hooks(sim));
    sim.state.minutes = 6*1440+p.shift![1];
    employmentTick(sim.state,1,hooks(sim));
    expect(p.cash).toBe(before);expect(sim.state.ledger.filter(row=>row.actor===p.id)).toHaveLength(ledgerCount);
    shift(sim,7);
    status = workRewardStatus(p,sim.state.minutes);
    expect(status.perfectDaysThisWeek).toBe(1);
    expect(status.lastReview?.weekBonus).toBe(0);
  });

  it('a missed scheduled shift prevents the weekly award even when the remaining five shifts are perfect', () => {
    const sim = fixture();
    for(let day=0;day<6;day++) shift(sim,day,day===2?{tasks:0,absentMinutes:600}:{});
    const p = worker(sim);
    expect(workRewardStatus(p,sim.state.minutes).lastReview?.weekBonus).toBe(0);
    expect(workRewardStatus(p,sim.state.minutes).perfectDaysThisWeek).toBe(5);
  });

  it('keeps daily cash awards and promotion progress idempotent across repeated reviews and reload', () => {
    let sim = fixture();shift(sim,0);
    const before = structuredClone({cash:worker(sim).cash,status:promotionStatus(worker(sim)),ledger:sim.state.ledger.filter(row=>row.actor===worker(sim).id)});
    employmentTick(sim.state,20,hooks(sim));
    sim = new Simulation(structuredClone(sim.state));
    employmentTick(sim.state,20,hooks(sim));
    expect(worker(sim).cash).toBe(before.cash);expect(promotionStatus(worker(sim))).toEqual(before.status);
    expect(sim.state.ledger.filter(row=>row.actor===worker(sim).id)).toEqual(before.ledger);
  });

  it('awards productive attendance and finished work far more weight than one positive email, and missed shifts lose progress', () => {
    const sim=fixture(),p=worker(sim);
    shift(sim,0);
    const workPoints=promotionStatus(p).points;
    expect(workPoints).toBe(6);
    sim.state.minutes=1440+500;
    const mail=sim.state.workEmails!.find(email=>email.needsReply)!;
    replyWorkEmail(sim.state,p,mail.id,'Thank you for the feedback. I completed the work and will keep attending each scheduled shift.');
    expect(promotionStatus(p).points-workPoints).toBeCloseTo(.15);
    shift(sim,1,{tasks:0,absentMinutes:600});
    expect(promotionStatus(p).points).toBeCloseTo(workPoints+.15-3);
  });

  it('polite manager replies have a tiny daily and tier cap, cannot substitute for attendance, and never promote alone', () => {
    const sim = fixture(), p = worker(sim);
    for(let day=0;day<25;day++) {
      sim.state.minutes = day*1440+500;
      const mail = sim.state.workEmails!.find(email=>email.playerId===p.id)!;
      for(let reply=0;reply<9;reply++) replyWorkEmail(sim.state,p,mail.id,`Thank you for the feedback, I will finish the assigned work carefully and send my progress update for day ${day+1}.`);
      // New thread is still subject to the same daily/tier cap.
      sim.state.workEmails!.unshift({...structuredClone(mail),id:'reply-thread-'+day,replies:[]});
    }
    const status = promotionStatus(p);
    expect(status.managerPoints).toBeGreaterThan(0);expect(status.managerPoints).toBeLessThanOrEqual(3);
    expect(status.level).toBe(0);expect(status.qualifyingShifts).toBe(0);expect(status.perfectShifts).toBe(0);
    expect(status.points).toBeLessThanOrEqual(3);
  });

  it('rejects another player’s email, unhelpful praise and rude work requests for promotion credit', () => {
    const sim=fixture(),p=worker(sim),mail=sim.state.workEmails![0];
    const other=sim.addPlayer('outsider','Outsider','male');
    replyWorkEmail(sim.state,other,mail.id,'Thank you, I will carefully finish all of the assigned work today.');
    for(const text of ['nice boss','Thanks thanks thanks you are the best manager ever','Give me a promotion now you useless boss!','Please finish my promotion now you useless boss.']) replyWorkEmail(sim.state,p,mail.id,text);
    expect(promotionStatus(p).managerPoints).toBe(0);
    expect(promotionStatus(p).points).toBe(0);
    replyWorkEmail(sim.state,p,mail.id,'Thank you for the feedback. I will complete the assigned tasks carefully and report my progress.');
    expect(promotionStatus(p).managerPoints).toBeCloseTo(.15);
    replyWorkEmail(sim.state,p,mail.id,'Please review my finished work; thank you for helping with the assigned tasks today.');
    expect(promotionStatus(p).managerPoints).toBeCloseTo(.15);
  });

  it('requires several weeks of real productive shifts before a promotion, raises pay, and saves the new rank', () => {
    let sim = fixture();let p = worker(sim);const base = employmentDailyPay('coder');
    for(let day=0;day<14;day++) if(day%7<6) shift(sim,day);
    expect(promotionStatus(p).level).toBe(0);
    for(let day=14;day<28 && promotionStatus(p).level===0;day++) if(day%7<6) shift(sim,day);
    expect(promotionStatus(p).level).toBe(1);
    expect(p.salary).toBe(Math.floor(base*1.12));
    expect(promotionStatus(p).target).toBe(140);
    expect(sim.state.workEmails!.some(email=>/promot/i.test(email.subject))).toBe(true);
    sim = new Simulation(structuredClone(sim.state));p = worker(sim);
    expect(promotionStatus(p).level).toBe(1);expect(p.salary).toBe(Math.floor(base*1.12));
  });

  it('stores progress by career when changing roles instead of transferring points or forgetting past work', () => {
    const sim = fixture(), p = worker(sim);shift(sim,0);
    const coder = promotionStatus(p);
    sim.state.minutes=1440+500;
    sim.command(p.id,{type:'job',role:'barista'});
    expect(promotionStatus(p)).toMatchObject({level:0,points:0,qualifyingShifts:0,perfectShifts:0});
    sim.command(p.id,{type:'job',role:'coder'});
    expect(promotionStatus(p)).toMatchObject({level:coder.level,points:coder.points,qualifyingShifts:coder.qualifyingShifts,perfectShifts:coder.perfectShifts});
  });

  it.each(roles)('promotes %s only after points, productive shifts and perfect shifts all meet the rank requirements', role => {
    const sim=fixture(role),p=worker(sim),base=p.salary!,reward=p.employment!.rewards!;
    Object.assign(reward,{points:100,qualifyingShifts:10,perfectShifts:5});
    shift(sim,0);
    expect(promotionStatus(p).level).toBe(0);expect(p.salary).toBe(base);
    Object.assign(reward,{points:100,qualifyingShifts:13,perfectShifts:7});
    shift(sim,1);
    expect(promotionStatus(p).level).toBe(1);
    expect(p.salary).toBe(Math.floor(base*1.12));
    expect(promotionStatus(p).title).not.toBe(CAREERS[role].name);
    expect(promotionStatus(p).requiredShifts).toBe(21);
    expect(promotionStatus(p).requiredPerfectShifts).toBe(12);
  });

  it('makes later promotions harder, applies each rank’s pay rise, and stops promoting after the top rank', () => {
    const sim=fixture(),p=worker(sim),base=p.salary!,reward=p.employment!.rewards!;
    for(const [level,points,shifts,perfect] of [[0,100,14,8],[1,140,21,12],[2,180,28,16]]) {
      Object.assign(reward,{level,points,qualifyingShifts:shifts,perfectShifts:perfect});
      shift(sim,level);
      expect(promotionStatus(p).level).toBe(level+1);
      expect(p.salary).toBe(Math.floor(base*(1+.12*(level+1))));
      expect(promotionStatus(p).qualifyingShifts).toBe(0);
      expect(promotionStatus(p).perfectShifts).toBe(0);
    }
    expect(promotionStatus(p).nextTitle).toBeUndefined();
    expect(promotionStatus(p).percent).toBe(100);
    shift(sim,3);
    expect(promotionStatus(p).level).toBe(3);expect(p.salary).toBe(Math.floor(base*1.36));
    expect(sim.state.workEmails!.filter(email=>email.kind==='promotion')).toHaveLength(3);
  });
});
