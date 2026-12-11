import type { Actor, EmploymentRewards, EmploymentState, Role } from './types';
import { CAREERS } from './world';

export const UNIFORM_BONUS_RATE = .05;
export const PERFECT_DAY_BONUS_RATE = .15;
export const PERFECT_WEEK_BONUS_RATE = .5;
export const MANAGER_REPLY_POINTS = .15;
export const MANAGER_POINTS_CAP = 3;
export const PROMOTION_REQUIREMENTS = [
  {points:100,shifts:14,perfect:8},
  {points:140,shifts:21,perfect:12},
  {points:180,shifts:28,perfect:16},
] as const;
const TITLES: Record<Role,readonly string[]> = {
  coder:['Software developer','Senior developer','Technical lead','Engineering manager'],
  barista:['Barista','Senior barista','Café shift lead','Café manager'],
  shop:['Shop assistant','Senior shop assistant','Store supervisor','Store manager'],
  courier:['Delivery rider','Senior delivery rider','Dispatch lead','Delivery operations manager'],
  mechanic:['Mechanic','Senior mechanic','Workshop supervisor','Workshop manager'],
  police:['Police officer','Senior police officer','Sergeant','Inspector'],
  paramedic:['Paramedic','Senior paramedic','Medical team lead','Emergency services supervisor'],
  firefighter:['Firefighter','Senior firefighter','Fire crew leader','Station officer'],
  bartender:['Bartender','Senior bartender','Bar shift lead','Bar manager'],
  teacher:['Teacher','Senior teacher','Head of department','Principal'],
};
const round = (n:number) => Math.round(n*100)/100;
/** Cumulative rounding preserves the contracted daily total across six receipts. */
export function workUnitPay(dailyRate:number,completed:number):number {
  const count=Math.floor(completed);
  return count<1||count>6||!Number.isFinite(dailyRate)?0:Math.floor(count*dailyRate/6)-Math.floor((count-1)*dailyRate/6);
}
export function workPerformance(input:{length:number;scheduledMinutes:number;attendanceMinutes:number;tasks:number;uniformMinutes:number;failedTasks:number;uniformFined:boolean;reviewEligible:boolean;excusedMinutes?:number}) {
  const length=Math.max(1,input.length),attendance=Math.max(0,Math.min(1,input.attendanceMinutes/length));
  const uniform=input.attendanceMinutes>0?Math.min(1,input.uniformMinutes/input.attendanceMinutes):0;
  const qualifies=input.reviewEligible&&input.scheduledMinutes>=length*.95&&attendance>=.8&&input.tasks>=4;
  const perfect=qualifies&&!input.excusedMinutes&&attendance>=.95&&input.tasks>=6&&uniform>=.95&&!input.failedTasks&&!input.uniformFined;
  const points=qualifies?round(attendance*2+Math.min(6,input.tasks)/6*3+(uniform>=.95?.5:0)+(perfect?.5:0)):0;
  return {attendance:round(attendance*100),qualifies,perfect,points};
}
export function careerTitle(role:Role,level=0):string { return TITLES[role][Math.max(0,Math.min(3,level))]; }
/** Design daily salary per role (gross, before 5% Community Aid tax and
 *  2% PF). Every job carries the permanent +₹900/day raise — the corporate
 *  coder rate is ₹430 + ₹900 = ₹1,330/day — and the gaps between roles keep
 *  the CAREERS ordering. Player contract pay and NPC career pay both read
 *  this one table, so WorkPlace, the payslip and actual pay always match. */
export const DESIGN_DAILY_PAY: Record<Role,number> = {
  coder:1330, teacher:1230, police:1080, bartender:1080, paramedic:1030,
  firefighter:1030, mechanic:980, courier:910, barista:850, shop:830,
};
export function careerDailyPay(role:Role,level=0):number { return Math.floor(DESIGN_DAILY_PAY[role]*(1+.12*Math.max(0,Math.min(3,level)))); }
/** Payslip breakup for a gross daily rate: 5% salary tax to Community Aid
 *  (rate may move with Mayor tax reviews) and 2% PF, leaving net pay. */
export function payslipBreakup(gross:number,taxRate=0.05){taxRate=Math.min(0.10,Math.max(0.03,Number.isFinite(taxRate)?taxRate:0.05));const tax=Math.round(gross*taxRate);const pf=Math.round(gross*0.02);return{gross,tax,pf,net:gross-tax-pf,taxRate};}
export function contractShiftLength(e:EmploymentState):number { const start=CAREERS[e.role].shift[0];const base=e.role==='teacher'?360:e.role==='bartender'?480:600;return Math.min(1440,start+base+(e.role==='bartender'||e.role==='teacher'?0:e.extraShift))-start; }
export function newEmploymentRewards(day:number):EmploymentRewards {
  return {level:0,points:0,qualifyingShifts:0,perfectShifts:0,managerPoints:0,
    day:{day,uniformTasks:0,uniformBonus:0,uniformMinutes:0,failedTasks:0},
    week:{week:Math.floor(day/7),perfectDays:[],reviewedDays:[],paid:false}};
}
export function ensureWorkRewards(p:Actor,e:EmploymentState):EmploymentRewards {
  p.careerProgress ||= {};
  const rewards=e.rewards ||= p.careerProgress[e.role] || newEmploymentRewards(e.day);
  p.careerProgress[e.role]=rewards;
  if (rewards.day.day!==e.day) rewards.day={day:e.day,uniformTasks:0,uniformBonus:0,uniformMinutes:0,failedTasks:0};
  return rewards;
}
export function shiftPerformance(e:EmploymentState) {
  return workPerformance({length:contractShiftLength(e),scheduledMinutes:e.scheduledMinutes,attendanceMinutes:e.attendanceMinutes,tasks:e.tasks,uniformMinutes:e.rewards?.day.uniformMinutes||0,failedTasks:e.rewards?.day.failedTasks||0,uniformFined:!!(e.uniformCheck?.day===e.day&&e.uniformCheck.fined),reviewEligible:e.reviewEligible});
}
/** Committed career points plus the current shift's earned preview; promotions settle at review. */
export function promotionStatus(actor:Actor) {
  const e=actor.employment, role=e?.role || actor.role || 'coder', r=e?.rewards;
  const level=r?.level || 0, gate=PROMOTION_REQUIREMENTS[level];
  const performance=e?shiftPerformance(e):undefined;
  const preview=e && r && r.lastReviewedDay!==e.day && e.reviewEligible
    ? Math.round(((performance?.attendance || 0)/100*2+Math.min(6,e.tasks)/6*3+(e.attendanceMinutes>0&&r.day.uniformMinutes>=e.attendanceMinutes*.95?.5:0)+(performance?.perfect?.5:0))*100)/100 : 0;
  const target=gate?.points || 0, points=round((r?.points || 0)+preview);
  return {level,title:careerTitle(role,level),nextTitle:gate?careerTitle(role,level+1):undefined,
    points:gate?Math.min(target,points):points,target,percent:gate?Math.min(100,points/target*100):100,
    qualifyingShifts:r?.qualifyingShifts || 0,requiredShifts:gate?.shifts || 0,
    perfectShifts:r?.perfectShifts || 0,requiredPerfectShifts:gate?.perfect || 0,
    managerPoints:r?.managerPoints || 0,managerCap:MANAGER_POINTS_CAP};
}
export function workRewardStatus(actor:Actor,minutes:number) {
  const e=actor.employment, r=e?.rewards, day=Math.floor(minutes/1440), week=Math.floor(day/7);
  return {uniformRate:UNIFORM_BONUS_RATE,perfectDayRate:PERFECT_DAY_BONUS_RATE,perfectWeekRate:PERFECT_WEEK_BONUS_RATE,
    uniformBonusToday:r?.day.day===day?r.day.uniformBonus:0,
    perfectDaysThisWeek:r?.week.week===week?r.week.perfectDays.length:0,
    scheduledDaysPerWeek:e?.role==='bartender'?5:Math.min(7,6+(e?.extraWorkdays || 0)),weekNumber:week+1,lastReview:r?.lastReview};
}
