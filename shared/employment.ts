import type { Actor, EmploymentState, Role, WorkEmail, WorldState } from './types';
import { building, CAREERS } from './world';
import { onShift, shiftAt } from './work';
import { syncWorkOutfit, uniformForRole } from './clothing';
import { PLAYER_WEEKLY_RENT } from './economy-constants';
import { recordWorkplaceFine } from './bills';
import { atRemoteWorkstation, remoteWorkStatus, REMOTE_WORK_DAYS_PER_WEEK, REMOTE_WORK_POLICY } from './remote-work';
import { careerDailyPay, careerTitle, contractShiftLength, ensureWorkRewards, MANAGER_POINTS_CAP, MANAGER_REPLY_POINTS, PERFECT_DAY_BONUS_RATE, PERFECT_WEEK_BONUS_RATE, PROMOTION_REQUIREMENTS, shiftPerformance, UNIFORM_BONUS_RATE } from './work-rewards';

export { PLAYER_WEEKLY_RENT } from './economy-constants';
export const UNIFORM_FINE=60;
export const UNIFORM_GRACE_MINUTES=15;
export function employmentDailyPay(role:Role,level=0):number{return Math.floor((CAREERS[role].salary-900)*0.65*(1+0.12*Math.max(0,Math.min(3,level))));}
export interface EmploymentHooks { transaction:(actor:Actor,amount:number,reason:string)=>void; say:(id:string,text:string)=>void }
let sequence=0;
const clock=(minute:number)=>`${String(Math.floor(minute/60)).padStart(2,'0')}:${String(Math.floor(minute%60)).padStart(2,'0')}`;
const dayOf=(state:WorldState)=>Math.floor(state.minutes/1440);
function mail(state:WorldState,p:Actor,kind:WorkEmail['kind'],subject:string,body:string,needsReply=false){
  const email:WorkEmail={id:`work-${p.id}-${Math.floor(state.minutes)}-${++sequence}`,playerId:p.id,kind,subject,body,at:state.minutes,workplaceRole:p.role,source:'authored',needsReply,replies:[]};
  const inbox=state.workEmails||=[];inbox.unshift(email);
  // Retain a practical inbox without allowing one player's messages to evict another's entire history.
  const own=inbox.filter(e=>e.playerId===p.id);if(own.length>80){const remove=new Set(own.slice(80).map(e=>e.id));state.workEmails=inbox.filter(e=>!remove.has(e.id));}
  return email;
}
function applyContract(p:Actor,e:EmploymentState){
  const job=CAREERS[e.role];p.salary=employmentDailyPay(e.role,e.rewards?.level);p.job=careerTitle(e.role,e.rewards?.level);p.shift=[job.shift[0],job.shift[0]+contractShiftLength(e)];p.workdays=e.role==='bartender'?5:Math.min(7,6+e.extraWorkdays);
}
function resetDay(e:EmploymentState,day:number,eligible=true){e.day=day;e.attendanceMinutes=0;e.scheduledMinutes=0;e.tasks=0;e.reviewEligible=eligible;if(e.rewards)e.rewards.day={day,uniformTasks:0,uniformBonus:0,uniformMinutes:0,failedTasks:0};}
const rewardRules='The correct uniform earns a 5% supplement on each completed task. A perfect shift earns another 15% of daily pay: finish all six tasks, attend at least 95% of the full shift, wear the uniform for at least 95% of duty time, and finish without a cancelled task or uniform deduction. Complete every scheduled shift perfectly in a calendar week for a 50% daily-pay bonus. Promotions require sustained attendance and productive shifts over several weeks; constructive manager replies have only a small, capped effect.';
function uniformRequirement(p:Actor):string{
  const outfit=uniformForRole(p.role);
  return outfit?`Your required uniform is ${outfit.name} (₹${outfit.price}), sold in the public shop at Rang Tailors. Buy it once; it is worn automatically during every scheduled shift and your casual outfit returns after work. Reporting for duty without it brings one warning, then a ₹${UNIFORM_FINE} deduction after ${UNIFORM_GRACE_MINUTES} minutes on duty without the uniform, at most once per shift.`:'';
}
function remoteRequirement(p:Actor,state:WorldState):string {
  if(p.role!=='coder')return '';
  const remote=remoteWorkStatus(p,state.minutes);
  return `${REMOTE_WORK_POLICY} Your current weekly record is ${remote.used}/${REMOTE_WORK_DAYS_PER_WEEK} home days used (${remote.remaining} remaining).${remote.today?remote.verified?' Today’s home laptop work is verified.':' Today’s home day is approved; finish a laptop task to verify it.':''}`;
}
/** Verification records keep their exact server-authored dates and allowance. */
export function remoteWorkEmail(state:WorldState,p:Actor,status:'approved'|'verified'):void {
  const remote=remoteWorkStatus(p,state.minutes),day=dayOf(state);
  if(state.workEmails?.some(email=>email.playerId===p.id&&email.remoteWork?.day===day&&email.remoteWork.status===status))return;
  const email=mail(state,p,'remote',status==='verified'?'Work from home verified':'Work from home approved',status==='verified'
    ?`Your completed development ticket at your own home laptop verifies work from home on Day ${day+1}. The task earned your normal pay and counts toward the shared six-task daily limit. Worked from home: ${remote.used}/${REMOTE_WORK_DAYS_PER_WEEK} days this week; ${remote.remaining} remaining. ${remoteRequirement(p,state)}`
    :`Your home shift on Day ${day+1} is approved after starting a scheduled task at your own home laptop. This uses one weekly home day, including if you cancel the task. Home days used: ${remote.used}/${REMOTE_WORK_DAYS_PER_WEEK}; ${remote.remaining} remaining. Complete your laptop task for verification. ${remoteRequirement(p,state)}`);
  email.remoteWork={week:remote.week,day,used:remote.used,limit:REMOTE_WORK_DAYS_PER_WEEK,status};
}
function checkUniform(state:WorldState,p:Actor,e:EmploymentState,gm:number,hooks:EmploymentHooks,at=state.minutes){
  if(syncWorkOutfit(p,at)){ensureWorkRewards(p,e).day.uniformMinutes+=gm;return;}
  const outfit=uniformForRole(p.role);if(!outfit)return;
  const day=dayOf(state);
  if(e.uniformCheck?.day!==day)e.uniformCheck={day,missingMinutes:0,warned:false,fined:false};
  const check=e.uniformCheck;
  if(!check.warned){
    check.warned=true;
    mail(state,p,'warning','Uniform required before work',`You reported for duty without ${outfit.name}. ${uniformRequirement(p)} The grace period counts only time on duty, and you can leave to buy it before the deduction.`,true);
    hooks.say(p.id,'WorkPlace: your manager sent a uniform warning. Buy the required outfit at Rang Tailors.');
  }
  check.missingMinutes+=gm;
  if(check.fined||check.missingMinutes<UNIFORM_GRACE_MINUTES)return;
  check.fined=true;
  const paid=Math.min(Math.max(0,p.cash),UNIFORM_FINE);
  if(paid)hooks.transaction(p,-paid,'Workplace uniform fine');
  p.debt=(p.debt||0)+UNIFORM_FINE-paid;e.fines+=UNIFORM_FINE;
  recordWorkplaceFine(state,p,`workplace-uniform-${day}`,'Work uniform fine',UNIFORM_FINE,paid);
  mail(state,p,'fine',`Uniform deduction: ₹${UNIFORM_FINE}`,`You worked ${Math.floor(check.missingMinutes)} minutes without ${outfit.name} after the warning. ₹${paid} was deducted from cash${paid<UNIFORM_FINE?` and ₹${UNIFORM_FINE-paid} was added to debt`:''}. This is the only uniform deduction for this shift. ${uniformRequirement(p)}`,true);
  hooks.say(p.id,`WorkPlace: ₹${UNIFORM_FINE} uniform deduction. Check your manager's email.`);
}
function rewardReview(state:WorldState,p:Actor,e:EmploymentState,hooks:EmploymentHooks){
  const r=ensureWorkRewards(p,e);
  if(r.lastReviewedDay===e.day)return;
  r.lastReviewedDay=e.day;
  const week=Math.floor(e.day/7);
  if(r.week.week!==week)r.week={week,perfectDays:[],reviewedDays:[],paid:false};
  if(!r.week.reviewedDays.includes(e.day))r.week.reviewedDays.push(e.day);
  const end=e.day*1440+CAREERS[e.role].shift[0]+contractShiftLength(e);
  const performance=shiftPerformance(e);
  // Leaving a job, onboarding mid-shift, or reconnecting late cannot manufacture a full shift.
  const settled=state.minutes>=end && e.reviewEligible && e.scheduledMinutes>=60;
  const qualifies=settled&&performance.qualifies, perfect=settled&&performance.perfect;
  const adequate=e.attendanceMinutes>=e.scheduledMinutes*.5&&e.tasks>=3;
  const points=qualifies?performance.points:settled&&!adequate?-3:0;
  r.points=Math.max(0,Math.round((r.points+points)*100)/100);
  if(qualifies)r.qualifyingShifts++;
  if(perfect){r.perfectShifts++;if(!r.week.perfectDays.includes(e.day))r.week.perfectDays.push(e.day);}
  const salary=employmentDailyPay(e.role,r.level);
  const dayBonus=perfect?Math.floor(salary*PERFECT_DAY_BONUS_RATE):0;
  if(dayBonus)hooks.transaction(p,dayBonus,'Perfect workday bonus');
  const requiredDays=Array.from({length:e.role==='bartender'?5:Math.min(7,6+e.extraWorkdays)},(_,i)=>week*7+i);
  const weekBonus=!r.week.paid&&requiredDays.every(day=>r.week.perfectDays.includes(day))?Math.floor(salary*PERFECT_WEEK_BONUS_RATE):0;
  if(weekBonus){r.week.paid=true;hooks.transaction(p,weekBonus,'Perfect workweek bonus');}
  r.lastReview={day:e.day,attendance:performance.attendance,tasks:e.tasks,perfect,uniformBonus:r.day.uniformBonus,dayBonus,weekBonus,points};
  if(dayBonus||weekBonus){
    const email=mail(state,p,'bonus',weekBonus?'Perfect week: bonus earned':'Perfect shift: bonus earned',`Your ${careerTitle(e.role,r.level)} shift is complete: ${performance.attendance}% full-shift attendance, ${e.tasks}/6 completed tasks, and no task failures. Uniform supplements paid today: ₹${r.day.uniformBonus}. Perfect-day bonus: ₹${dayBonus}.${weekBonus?` Every scheduled shift this week was perfect. Perfect-week bonus: ₹${weekBonus}.`:''} Career progress gained: ${Math.max(0,points)} points. ${rewardRules}`);
    email.workplaceRole=e.role;
    hooks.say(p.id,`WorkPlace: earned ₹${dayBonus}${weekBonus?` + ₹${weekBonus} for a perfect week`:''} in performance bonuses.`);
  }
  const gate=PROMOTION_REQUIREMENTS[r.level];
  if(gate&&r.points>=gate.points&&r.qualifyingShifts>=gate.shifts&&r.perfectShifts>=gate.perfect){
    r.level++;r.points=0;r.qualifyingShifts=0;r.perfectShifts=0;r.managerPoints=0;
    const pay=employmentDailyPay(e.role,r.level),title=careerTitle(e.role,r.level);
    const email=mail(state,p,'promotion',`Promotion: ${title}`,`Your sustained work has earned promotion to ${title}. Your contracted daily pay rises from ₹${salary} to ₹${pay}, starting with the next shift. Attendance and completed tasks earned this promotion; email replies could contribute at most ${MANAGER_POINTS_CAP} points. The next promotion requires a fresh, longer performance record. Uniform and perfect-shift bonuses continue at the new rate.`);
    email.workplaceRole=e.role;
    hooks.say(p.id,`Promoted to ${title}. New daily pay: ₹${pay}.`);
  }
}
function review(state:WorldState,p:Actor,e:EmploymentState,hooks:EmploymentHooks){
  if(e.lastReviewDay===e.day)return;e.lastReviewDay=e.day;
  rewardReview(state,p,e,hooks);
  if(!e.reviewEligible||e.scheduledMinutes<60)return;
  if(e.attendanceMinutes>=e.scheduledMinutes*.5&&e.tasks>=3){
    e.misses=Math.max(0,e.misses-1);e.extraShift=Math.max(0,e.extraShift-30);if(e.misses<3)e.extraWorkdays=0;
    applyContract(p,e);
    mail(state,p,'assignment','Shift review: maintain this pace',`You completed ${e.tasks} paid tasks and attended ${Math.round(e.attendanceMinutes)} of ${Math.round(e.scheduledMinutes)} online scheduled minutes. Adequate for today. Tomorrow we expect at least three completed tasks and attendance for half your online shift. Your contracted pay remains ₹${p.salary}/day; extra time carries no overtime premium. ${remoteRequirement(p,state)}`);
    return;
  }
  e.misses++;
  const fine=e.misses<2?0:Math.min(240,(e.misses-1)*80);
  const oldExtra=e.extraShift,oldDays=e.extraWorkdays;
  e.extraShift=e.role==='bartender'?0:Math.min(120,Math.max(0,(e.misses-1)*30));e.extraWorkdays=e.role==='bartender'?0:e.misses>=3?1:0;
  if(fine){const paid=Math.min(Math.max(0,p.cash),fine);if(paid)hooks.transaction(p,-paid,'Workplace absence fine');p.debt=(p.debt||0)+fine-paid;e.fines+=fine;
    recordWorkplaceFine(state,p,`workplace-absence-${dayOf(state)}-${e.misses}`,'Workplace absence fine',fine,paid);
    mail(state,p,'fine',`Attendance deduction: ₹${fine}`,`Your ${e.misses}th attendance failure has triggered a ₹${fine} deduction. ₹${paid} was taken from cash${paid<fine?` and ₹${fine-paid} was added to debt`:''}. Your record shows ${Math.round(e.attendanceMinutes)}/${Math.round(e.scheduledMinutes)} online scheduled minutes and ${e.tasks} completed tasks. These penalties are limited to one review per online shift. Reply if you need to discuss the record.`,true);
  }else mail(state,p,'warning','Formal attendance warning',`You completed ${e.tasks} tasks and attended ${Math.round(e.attendanceMinutes)} of ${Math.round(e.scheduledMinutes)} online scheduled minutes. We expect at least three completed tasks and attendance for half your online shift. This first warning carries no fine. Further missed shifts will cost ₹80, then ₹160, up to ₹240 per shift.`,true);
  applyContract(p,e);
  if(oldExtra!==e.extraShift||oldDays!==e.extraWorkdays)mail(state,p,'schedule','Revised roster: additional hours',`Following repeated attendance failures, your roster is now ${clock(p.shift![0])}–${clock(p.shift![1])}, ${p.workdays} days per week. That includes ${e.extraShift} additional unpaid minutes per shift. Your daily contract remains ₹${p.salary}. Complete productive shifts to reduce the extra hours.`,true);
  if(e.misses>=3&&e.misses%3===0)mail(state,p,'legal','Company legal notice: repeated non-attendance',`Formal company notice for ${p.name}: the recorded attendance failure count is ${e.misses}. This shift's deduction is ₹${fine}; total recorded workplace fines are ₹${e.fines}, and your current debt is ₹${Math.round(p.debt||0)}. Your binding in-game roster is ${clock(p.shift![0])}–${clock(p.shift![1])}, ${p.workdays} days per week, for ₹${p.salary}/day. Attend your next shift and complete the required tasks. Reply to this notice with your explanation. This notice records the existing consequences and adds no separate fee.`,true);
  hooks.say(p.id,fine?`WorkPlace: ₹${fine} absence penalty. Check your manager's email.`:'WorkPlace: a formal attendance warning arrived. Check your email.');
}
export function hireEmployment(state:WorldState,p:Actor,hooks:EmploymentHooks):void{
  if(!p.role)return;
  const previous=p.employment;
  if(previous&&previous.role!==p.role)review(state,p,previous,hooks);
  const day=dayOf(state),start=CAREERS[p.role].shift[0];
  const e:EmploymentState={role:p.role,day,hiredAt:state.minutes,attendanceMinutes:0,scheduledMinutes:0,tasks:0,misses:previous?.misses||0,fines:previous?.fines||0,fineDebt:previous?.fineDebt||0,extraShift:previous?.extraShift||0,extraWorkdays:previous?.extraWorkdays||0,reviewEligible:state.minutes-day*1440<=start};
  p.employment=e;ensureWorkRewards(p,e);applyContract(p,e);syncWorkOutfit(p,state.minutes);
  mail(state,p,'welcome',`Your ${p.job} contract`,`${p.name}, report to ${building(p.workplace)?.name||p.workplace} at ${clock(p.shift![0])}. Your shift ends at ${clock(p.shift![1])}; you work ${p.workdays} days per week for ₹${p.salary}/day, paid across six completed tasks. ${remoteRequirement(p,state)} ${uniformRequirement(p)} ${rewardRules} This is a demanding workplace: attend at least half your online scheduled minutes and finish at least three tasks to avoid an attendance warning. Further misses bring deductions and longer unpaid shifts. Your first partial onboarding day and disconnected time are excluded. Weekly rent and utilities are ₹${PLAYER_WEEKLY_RENT}. Reply to this email if you need to address your manager.`,true);
}
/** Reconnecting never invents attendance failures during suspended days. */
export function employmentResumed(state:WorldState,p:Actor,hooks?:EmploymentHooks):void{
  const e=p.employment;
  if(e&&e.day!==dayOf(state)){
    // Settle work already earned before disconnecting; skipped offline days add no failures.
    if(hooks&&shiftPerformance(e).qualifies){rewardReview(state,p,e,hooks);applyContract(p,e);}
    resetDay(e,dayOf(state),false);
  }
}
export function employmentTaskCanComplete(state:WorldState,p:Actor):boolean{
  if(!p.role)return false;
  const e=p.employment;
  if(e?.role!==p.role||e.tasks>=6||e.lastReviewDay===e.day||!p.online)return false;
  const shiftEnd=e.day*1440+CAREERS[e.role].shift[0]+contractShiftLength(e);
  const completedAt=Math.abs(state.minutes-shiftEnd)<1e-6?shiftEnd-1e-6:state.minutes;
  return shiftAt(p,completedAt)?.day===e.day;
}
export function employmentTaskCompleted(state:WorldState,p:Actor,hooks?:EmploymentHooks):number{
  if(!employmentTaskCanComplete(state,p))return 0;
  const e=p.employment!;
  const shiftEnd=e.day*1440+CAREERS[e.role].shift[0]+contractShiftLength(e);
  const completedAt=Math.abs(state.minutes-shiftEnd)<1e-6?shiftEnd-1e-6:state.minutes;
  e.tasks++;
  const r=ensureWorkRewards(p,e);
  if(r.lastReviewedDay===e.day||!syncWorkOutfit(p,completedAt))return 0;
  r.day.uniformTasks++;
  if(!hooks)return 0;
  const total=Math.floor(r.day.uniformTasks*employmentDailyPay(e.role,r.level)*UNIFORM_BONUS_RATE/6);
  const bonus=Math.max(0,total-r.day.uniformBonus);
  if(bonus){r.day.uniformBonus+=bonus;hooks.transaction(p,bonus,'Workplace uniform bonus');}
  return bonus;
}
export function employmentTaskFailed(state:WorldState,p:Actor):void{
  const e=p.employment;if(e&&e.day===dayOf(state)&&e.lastReviewDay!==e.day)ensureWorkRewards(p,e).day.failedTasks++;
}
export function employmentTick(state:WorldState,gm:number,hooks:EmploymentHooks):void{
  if(!Number.isFinite(gm)||gm<=0||state.speed<=0)return;
  state.workEmails||=[];
  for(const p of Object.values(state.players)){
    if(!p.online)continue;
    const day=dayOf(state),minute=state.minutes-day*1440;
    if(p.role){
      if(!p.employment||p.employment.role!==p.role)hireEmployment(state,p,hooks);
      const e=p.employment!;
      if(e.day!==day){review(state,p,e,hooks);resetDay(e,day);}
      ensureWorkRewards(p,e);
      const start=Math.max(state.minutes-gm,day*1440+p.shift![0]),end=Math.min(state.minutes,day*1440+p.shift![1]);
      const dutyMinutes=Math.max(0,end-start),sample=(start+end)/2;
      if(dutyMinutes>0&&onShift(p,sample)){
        if(e.lastAssignmentDay!==day){e.lastAssignmentDay=day;const home=remoteWorkStatus(p,state.minutes).today&&p.role==='coder';mail(state,p,'assignment','Today’s work is waiting',`${home?'Today’s approved work location is your home laptop.':`Report to ${building(p.workplace)?.name||p.workplace}.`} Today’s task: ${CAREERS[p.role].task}. Your roster is ${clock(p.shift![0])}–${clock(p.shift![1])}; daily pay ₹${p.salary}, with up to six paid tasks. ${remoteRequirement(p,state)} ${uniformRequirement(p)} We expect three tasks and attendance for at least half your online scheduled shift. No overtime premium applies. Reply with your progress or concerns.`,true);}
        if(!(p.hospitalUntil>state.minutes||p.jailUntil>state.minutes)){
          e.scheduledMinutes+=dutyMinutes;
          const atWork=p.zone===p.workplace||atRemoteWorkstation(p,state,sample)||['courier','police','paramedic','firefighter'].includes(p.role)&&p.zone==='town'||p.role==='courier'&&!!p.delivery&&p.zone===p.delivery;
          if(atWork){e.attendanceMinutes+=dutyMinutes;checkUniform(state,p,e,dutyMinutes,hooks,sample);}
        }
      }
      if(p.shift&&minute>=p.shift[1]&&day%7<(p.workdays||6))review(state,p,e,hooks);
    }
    syncWorkOutfit(p,state.minutes);
    if(p.rentDue&&p.rentDue-state.minutes<=1440&&p.rentDue>state.minutes){
      const e=p.employment;
      if(e&&e.lastRentNoticeDay!==day){e.lastRentNoticeDay=day;mail(state,p,'rent','Rent reminder: your wages will need to stretch',`₹${PLAYER_WEEKLY_RENT} rent and utilities are due at game minute ${Math.round(p.rentDue)}. Your cash is ₹${Math.round(p.cash)} and bank balance ₹${Math.round(p.bank)}${p.debt?`, with ₹${Math.round(p.debt)} outstanding debt`:''}. Missing payment adds debt; interest still applies while you are playing. Plan food, travel and paid tasks before the bill arrives.`);}
    }
  }
}
export function replyWorkEmail(state:WorldState,p:Actor,emailId:string,text:string):string{
  const email=state.workEmails?.find(e=>e.id===emailId&&e.playerId===p.id);
  if(!email)return 'Choose an email from your own WorkPlace inbox.';
  const message=text.trim().slice(0,1500);if(!message)return 'Write a reply to your manager first.';
  const replies=email.replies||=[];if(replies.length>=20)return 'This email thread is full. Reply to a newer manager email.';
  replies.push({text:message,at:state.minutes,from:'player'});
  const e=p.employment;
  let managerCredit=0;
  if(e&&e.role===p.role&&(email.workplaceRole===e.role||!email.workplaceRole&&email.at>=e.hiredAt)&&email.kind!=='rent'){
    const r=ensureWorkRewards(p,e),day=dayOf(state),normalized=message.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const polite=/\b(thank|thanks|please|appreciate|understand|respect|shukriya|dhanyavad)\b/.test(normalized);
    const work=/\b(work|shift|task|tasks|report|progress|completed|finish|finished|feedback|improve|assignment|duty|kaam)\b/.test(normalized);
    const hostile=/\b(stupid|idiot|useless|hate|shut up|stfu|fuck|fucking|shit|bastard|moron)\b/.test(normalized);
    if(PROMOTION_REQUIREMENTS[r.level]&&polite&&work&&!hostile&&normalized.split(/\s+/).length>=6&&r.lastManagerDay!==day&&r.lastManagerText!==normalized&&r.managerPoints<MANAGER_POINTS_CAP){
      managerCredit=Math.round(Math.min(MANAGER_REPLY_POINTS,MANAGER_POINTS_CAP-r.managerPoints)*100)/100;
      r.managerPoints=Math.round((r.managerPoints+managerCredit)*100)/100;r.points=Math.round((r.points+managerCredit)*100)/100;r.lastManagerDay=day;r.lastManagerText=normalized;
    }
  }
  replies.push({text:`Your message has been received, ${p.name}. ${e?`The record shows ${e.tasks} tasks today, ${e.misses} attendance warnings and ₹${e.fines} in deductions. Your current roster is ${clock(p.shift![0])}–${clock(p.shift![1])} for ₹${p.salary}/day. `:''}${remoteRequirement(p,state)} ${managerCredit?`Thank you for the constructive update. It adds ${managerCredit} career points; manager correspondence is capped at ${MANAGER_POINTS_CAP} points per promotion. `:''}Attendance and completed work carry most of the weight in promotions. The recorded schedule and any existing deductions remain in force. Keep your next shift productive.`,at:state.minutes,from:'boss',source:'authored'});
  email.needsReply=false;return 'Your reply was sent. Your manager has answered in the same email thread.';
}
