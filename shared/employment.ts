import type { Actor, EmploymentState, Role, WorkEmail, WorldState } from './types';
import { building, CAREERS } from './world';
import { onShift, shiftAt } from './work';
import { syncWorkOutfit, uniformForRole } from './clothing';
import { PLAYER_WEEKLY_RENT } from './economy-constants';
import { recordWorkplaceFine } from './bills';
import { atRemoteWorkstation, remoteWorkStatus, REMOTE_WORK_DAYS_PER_WEEK, REMOTE_WORK_POLICY } from './remote-work';
import { ensureLeaveBalance, leaveOnDay, onWorkBreak, requestWorkLeave } from './social-influence';
import { careerDailyPay, careerTitle, payslipBreakup, contractShiftLength, ensureWorkRewards, MANAGER_POINTS_CAP, MANAGER_REPLY_POINTS, PERFECT_DAY_BONUS_RATE, PERFECT_WEEK_BONUS_RATE, PROMOTION_REQUIREMENTS, shiftPerformance, UNIFORM_BONUS_RATE } from './work-rewards';

export { PLAYER_WEEKLY_RENT } from './economy-constants';
export const UNIFORM_FINE=60;
export const UNIFORM_GRACE_MINUTES=15;
export const SATURDAY_OVERTIME_CHANCE=0.2;
export const SATURDAY_OVERTIME_PAY_MULTIPLIER=1.5;
/** Deterministic per player+week roll in [0,1): same seed, same result,
 *  so reloads/ticks can never re-roll or duplicate a Saturday offer. */
export function saturdayOvertimeRoll(playerId:string,week:number):number{
  let h=2166136261>>>0;const seed=`overtime:${playerId}:${week}`;
  for(let i=0;i<seed.length;i++){h^=seed.charCodeAt(i);h=Math.imul(h,16777619);}
  h^=h>>>15;h=Math.imul(h,2246822519);h^=h>>>13;
  return (h>>>0)/4294967296;
}
export function saturdayOvertimeOffered(playerId:string,week:number):boolean{
  return saturdayOvertimeRoll(playerId,week)<SATURDAY_OVERTIME_CHANCE;
}
/** True while an accepted Saturday overtime shift is live today. */
export function overtimeActiveToday(state:WorldState,p:Actor):boolean{
  const ot=p.employment?.overtime;
  return !!ot&&ot.status==='accepted'&&ot.day===dayOf(state);
}
/** Player contract pay = design daily salary (coder ₹1,330/day gross).
 *  The employer/department funds the gross; 5% tax goes to Community Aid
 *  and 2% to PF before net pay is credited (see sim transaction). */
export function employmentDailyPay(role:Role,level=0):number{return careerDailyPay(role,level);}
/** Negation-aware overtime reply intent. A decline is checked BEFORE any
 *  accept word, so "Sorry, I cannot accept this overtime" declines even
 *  though it contains "accept". Genuine accepts still work, including
 *  "no problem, accept" and "sorry for the late reply, accept". */
export function overtimeReplyIntent(text:string):'accept'|'decline'|undefined{
  const lower=' '+text.toLowerCase().replace(/['’]/g,"'")+' ';
  // Friendly filler that contains a negation word but means yes.
  const cleaned=lower.replace(/\b(no|not a|not any)\s+(problem|issue|worries|worry|bother)\b/g,' ok ');
  const decline=
    /\b(decline|declining|mana|skip|nahi|nahin|unable)\b/.test(cleaned)
    ||/\b(can't|cannot|can not|couldn't|could not|won't|will not|wouldn't|don't want|do not want|not possible|not coming|not accept|not accepting|no thanks|no thank you)\b/.test(cleaned)
    ||/\b(sorry|maaf)\b[^.!?]*\b(can't|cannot|can not|no|not|nahi|nahin|unable|won't)\b/.test(cleaned)
    ||/^\s*no\b/.test(cleaned.trimStart());
  if(decline)return 'decline';
  if(/\b(accept|accepted|haan|yes|aa raha|aa rahi|karunga|karungi|ok|okay|theek hai|done|sure)\b/.test(cleaned))return 'accept';
  return undefined;
}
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
  const job=CAREERS[e.role];p.salary=employmentDailyPay(e.role,e.rewards?.level);
  if(e.venueId&&e.shiftChoice){p.workplace=e.venueId;p.job=e.jobTitle||careerTitle(e.role,e.rewards?.level);p.shift=[...e.shiftChoice];}
  else{p.job=careerTitle(e.role,e.rewards?.level);p.shift=[job.shift[0],job.shift[0]+contractShiftLength(e)];}
  p.workdays=e.role==='bartender'?5:e.role==='teacher'?6:Math.min(7,6+e.extraWorkdays);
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
  const end=e.day*1440+(e.shiftChoice?e.shiftChoice[1]:CAREERS[e.role].shift[0]+contractShiftLength(e));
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
  const requiredDays=Array.from({length:e.role==='bartender'?5:e.role==='teacher'?6:Math.min(7,6+e.extraWorkdays)},(_,i)=>week*7+i);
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
  if(leaveOnDay(p,e.day)){e.lastReviewDay=e.day;e.reviewEligible=false;return;}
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
  e.extraShift=e.role==='bartender'||e.role==='teacher'?0:Math.min(120,Math.max(0,(e.misses-1)*30));e.extraWorkdays=e.role==='bartender'||e.role==='teacher'?0:e.misses>=3?1:0;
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
  const day=dayOf(state),start=p.shift?.[0]??CAREERS[p.role].shift[0];
  const e:EmploymentState={role:p.role,day,hiredAt:state.minutes,attendanceMinutes:0,scheduledMinutes:0,tasks:0,misses:previous?.misses||0,fines:previous?.fines||0,fineDebt:previous?.fineDebt||0,extraShift:previous?.extraShift||0,extraWorkdays:previous?.extraWorkdays||0,reviewEligible:state.minutes-day*1440<=start};
  if(p.workplace&&p.shift&&(p.workplace!==CAREERS[p.role].buildingId||p.shift[0]!==CAREERS[p.role].shift[0])){e.venueId=p.workplace;e.shiftChoice=[...p.shift];e.jobTitle=p.job;}
  p.employment=e;const rw=ensureWorkRewards(p,e);if(p.hasDegree&&rw.level<1)rw.level=1;applyContract(p,e);syncWorkOutfit(p,state.minutes);
  mail(state,p,'welcome',`Your ${p.job} contract`,`${p.name}, report to ${building(p.workplace)?.name||p.workplace} at ${clock(p.shift![0])}. Your shift ends at ${clock(p.shift![1])}; you work ${p.workdays} days per week for ₹${p.salary}/day gross, paid across six completed tasks. Payslip: gross ₹${p.salary} − ${Math.round((state.communityAid?.salaryTaxRate??0.05)*100)}% salary tax ₹${payslipBreakup(p.salary||0,state.communityAid?.salaryTaxRate??0.05).tax} to Community Aid − 2% PF ₹${payslipBreakup(p.salary||0).pf} = net ₹${payslipBreakup(p.salary||0,state.communityAid?.salaryTaxRate??0.05).net}/day, funded by your employer. ${remoteRequirement(p,state)} ${uniformRequirement(p)} ${rewardRules} This is a demanding workplace: attend at least half your online scheduled minutes and finish at least three tasks to avoid an attendance warning. Further misses bring deductions and longer unpaid shifts. Your first partial onboarding day and disconnected time are excluded. Weekly rent and utilities are ₹${PLAYER_WEEKLY_RENT}. Reply to this email if you need to address your manager.`,true);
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
  if(e?.role!==p.role||e.tasks>=6||e.lastReviewDay===e.day||!p.online||leaveOnDay(p,e.day)||onWorkBreak(p,state.minutes))return false;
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
  if(overtimeActiveToday(state,p))e.overtime!.tasksDone++;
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
/**
 * Every Saturday each employed player has a 20% chance of a manager email
 * offering extra work today at 1.5x pay — even when Saturday is their
 * scheduled rest day. Rolled once per player per week (deterministic seed),
 * sent from 08:00 while there is still shift left to work.
 */
function maybeSaturdayOvertimeOffer(state:WorldState,p:Actor,hooks:EmploymentHooks):void{
  const e=p.employment;if(!p.role||!e||e.role!==p.role||!p.shift)return;
  const day=dayOf(state),minute=state.minutes-day*1440,week=Math.floor(day/7);
  if(day%7!==5||minute<480||minute>=p.shift[1]-30)return;
  if(e.lastOvertimeOfferWeek===week)return;
  e.lastOvertimeOfferWeek=week;
  if(!saturdayOvertimeOffered(p.id,week))return;
  if(state.workEmails?.some(email=>email.playerId===p.id&&email.overtime?.week===week))return;
  const dailyPay=employmentDailyPay(e.role,e.rewards?.level);
  const restDay=day%7>=(p.workdays||6);
  const email=mail(state,p,'overtime','Saturday overtime? Extra work today at 1.5x pay',
    `${p.name}, aaj Saturday ko extra kaam hai. ${restDay?'Aaj tumhari chutti hai, phir bhi agar aa sako to ':''}aaj ki shift (${clock(p.shift[0])}–${clock(p.shift[1])}) par overtime pay milega — har task par aam pay ka 1.5 guna, matlab poori shift par ₹${Math.floor(dailyPay*SATURDAY_OVERTIME_PAY_MULTIPLIER)} tak (aam ₹${dailyPay} ke badle). Accept karna hai to neeche Accept dabao ya reply me "accept" likho; mana karna hai to Decline dabao — koi penalty nahi. Offer sirf aaj ki shift ke liye hai.`,true);
  email.overtime={day,week,status:'offered',payMultiplier:SATURDAY_OVERTIME_PAY_MULTIPLIER,dailyPay};
  hooks.say(p.id,'WorkPlace: Saturday overtime offer email aaya hai — 1.5x pay. Email me Accept ya Decline karo.');
}
/** Accept/decline a Saturday overtime offer from the manager email. */
export function respondSaturdayOvertime(state:WorldState,p:Actor,emailId:string,accept:boolean):string{
  const email=state.workEmails?.find(e=>e.id===emailId&&e.playerId===p.id&&e.kind==='overtime'&&e.overtime);
  if(!email?.overtime)return 'Choose the Saturday overtime email from your own WorkPlace inbox.';
  const ot=email.overtime,day=dayOf(state);
  if(ot.status!=='offered')return `This overtime offer was already ${ot.status}.`;
  if(ot.day!==day||!p.shift||state.minutes>=day*1440+p.shift[1]){ot.status='expired';return 'This Saturday overtime offer has expired — the shift is over.';}
  const e=p.employment;
  if(!p.role||!e||e.role!==p.role)return 'You need the job this offer came from to work overtime.';
  if(accept&&leaveOnDay(p,day))return 'You are on approved leave today, so overtime cannot be added. Rest well.';
  ot.status=accept?'accepted':'declined';email.needsReply=false;
  e.overtime={day,week:ot.week,status:ot.status,payMultiplier:ot.payMultiplier,tasksDone:0};
  if(e.day!==day)resetDay(e,day);
  email.replies=[...(email.replies||[]),{text:accept?'Accept — main aaj overtime karunga/karungi.':'Decline — aaj nahi aa paunga/paungi.',at:state.minutes,from:'player'}];
  return accept
    ?`Overtime accepted. Aaj ${clock(p.shift[0])}–${clock(p.shift[1])} shift par har task ka 1.5x pay milega (poori shift ₹${Math.floor(ot.dailyPay*ot.payMultiplier)} tak). ${building(p.workplace)?.name||p.workplace} report karo.`
    :'Overtime declined. Koi penalty nahi — Saturday enjoy karo.';
}
export function employmentTick(state:WorldState,gm:number,hooks:EmploymentHooks):void{
  if(!Number.isFinite(gm)||gm<=0||state.speed<=0)return;
  state.workEmails||=[];
  for(const p of Object.values(state.players)){
    maybeSaturdayOvertimeOffer(state,p,hooks);
    if(!p.online)continue;
    const day=dayOf(state),minute=state.minutes-day*1440;
    if(p.role){
      if(!p.employment||p.employment.role!==p.role)hireEmployment(state,p,hooks);
      const e=p.employment!;
      if(e.day!==day){review(state,p,e,hooks);resetDay(e,day);}
      ensureWorkRewards(p,e);
      // Old saves may carry the pre-design contract rate; the WorkPlace
      // rate and actual pay must both be the design salary.
      p.salary=employmentDailyPay(e.role,e.rewards?.level);
      const leave=leaveOnDay(p,day);
      if(leave){
        e.reviewEligible=false;e.scheduledMinutes=0;
        if(leave.paid&&leave.paidAt===undefined){leave.paidAt=state.minutes;hooks.transaction(p,employmentDailyPay(e.role,e.rewards?.level),leave.kind==='sick'?'Paid sick leave':'Paid holiday');hooks.say(p.id,`WorkPlace: paid ${leave.kind} leave approved for today.`);}
        syncWorkOutfit(p,state.minutes);continue;
      }
      if(onWorkBreak(p,state.minutes)){syncWorkOutfit(p,state.minutes);continue;}
      const start=Math.max(state.minutes-gm,day*1440+p.shift![0]),end=Math.min(state.minutes,day*1440+p.shift![1]);
      const dutyMinutes=Math.max(0,end-start),sample=(start+end)/2;
      if(dutyMinutes>0&&onShift(p,sample)){
        if(e.lastAssignmentDay!==day){e.lastAssignmentDay=day;const home=remoteWorkStatus(p,state.minutes).today&&p.role==='coder';mail(state,p,'assignment','Today’s work is waiting',`${home?'Today’s approved work location is your home laptop.':`Report to ${building(p.workplace)?.name||p.workplace}.`} Today’s task: ${CAREERS[p.role].task}. Your roster is ${clock(p.shift![0])}–${clock(p.shift![1])}; daily pay ₹${p.salary}, with up to six paid tasks. ${remoteRequirement(p,state)} ${uniformRequirement(p)} We expect three tasks and attendance for at least half your online scheduled shift. ${overtimeActiveToday(state,p)?'Today is your accepted Saturday overtime shift: every task pays 1.5x.':'No overtime premium applies today.'} Reply with your progress or concerns.`,true);}
        if(!(p.hospitalUntil>state.minutes||p.jailUntil>state.minutes)){
          e.scheduledMinutes+=dutyMinutes;
          const atWork=p.zone===p.workplace||p.role==='teacher'&&['school','college'].includes(p.zone)||atRemoteWorkstation(p,state,sample)||['courier','police','paramedic','firefighter'].includes(p.role)&&p.zone==='town'||p.role==='courier'&&!!p.delivery&&p.zone===p.delivery;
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
  // Game logic decides first (and applies any leave); the AI only writes the
  // manager's words around this decision. The short text below is also the
  // fallback shown if every AI provider fails — never a policy dump.
  const lower=message.toLowerCase(), day=dayOf(state), minute=state.minutes-day*1440;
  const balance=p.job&&p.job!=='Unemployed'?ensureLeaveBalance(p,state):undefined;
  let fallback:string;
  const leaveAsk=/\b(leave|chhutti|holiday|day off|sick|ill|fever|bimar|unwell)\b/.test(lower)&&/\b(can i|may i|take|need|want|please|today|tomorrow|kal|off|rest|am|is)\b/.test(lower);
  const overtimeIntent=email.kind==='overtime'&&email.overtime?.status==='offered'?overtimeReplyIntent(message):undefined;
  if(overtimeIntent==='accept'){
    fallback=respondSaturdayOvertime(state,p,email.id,true);
  }else if(overtimeIntent==='decline'){
    fallback=respondSaturdayOvertime(state,p,email.id,false);
  }else if(leaveAsk&&!balance){
    fallback=`${p.name}, you do not have a regular job right now, so there is no shift to take leave from. Apply in WorkPlace first, then I can approve leave.`;
  }else if(leaveAsk&&balance){
    const kind=/\b(sick|ill|fever|bimar|unwell)\b/.test(lower)?'sick':'holiday';
    const daysAhead=/\b(tomorrow|kal)\b/.test(lower)?1:0, when=daysAhead?'tomorrow':'today';
    const existing=leaveOnDay(p,day+daysAhead);
    if(existing)fallback=`Yes, ${p.name} — your ${existing.kind} leave for ${when} is already approved (${existing.paid?'paid':'unpaid but excused'}). No need to ask again. Balance left: sick ${balance.sick}, holiday ${balance.holiday}.`;
    else if(!daysAhead&&p.shift&&minute>=p.shift[1])fallback=`${p.name}, today's shift is already over, so you do not need leave for today. If you need tomorrow off, ask me or use the holiday button in WorkPlace.`;
    else{
      const result=requestWorkLeave(state,p,kind,{daysAhead});
      const applied=leaveOnDay(p,day+daysAhead);
      fallback=applied?`Yes, ${p.name} — take ${when} off. Your ${kind} leave is approved and recorded (${applied.paid?'paid':'unpaid but excused, so no absence fine'}). Balance left: sick ${balance.sick}, holiday ${balance.holiday}. ${kind==='sick'?'Rest and get well soon.':'See you on your next shift.'}`
        :`Sorry ${p.name}, abhi nahi. ${result}`;
    }
  }else if(/\b(work from home|wfh|home laptop)\b/.test(lower)&&p.role==='coder'){
    const remote=remoteWorkStatus(p,state.minutes);
    fallback=`${p.name}, you have ${remote.remaining} of ${REMOTE_WORK_DAYS_PER_WEEK} home days left this week. Start a scheduled task at your home laptop during your shift and that day counts as work from home.`;
  }else if(/\b(salary|pay|raise|increment)\b/.test(lower)&&e){
    fallback=`${p.name}, your pay is ₹${p.salary}/day for the ${clock(p.shift![0])}–${clock(p.shift![1])} shift. A raise comes with promotion, which needs good attendance and completed tasks over time — an email alone cannot change it.`;
  }else if(/\b(shift|roster|timing|time)\b/.test(lower)&&e){
    fallback=`${p.name}, your shift is ${clock(p.shift![0])}–${clock(p.shift![1])}, ${p.workdays} days a week, at ₹${p.salary}/day. You have finished ${e.tasks}/6 tasks today.`;
  }else if(e&&leaveOnDay(p,day)&&/\b(kal|tomorrow|aaun|aaon|come|report|next shift)\b/.test(lower)){
    fallback=`No need to come today, ${p.name} — your ${leaveOnDay(p,day)!.kind} leave for today is already approved. Come for your next shift tomorrow at ${clock(p.shift![0])}, unless tomorrow is your weekly off.`;
  }else if(/\b(half day|half-day|aadha din|early leave|jaldi ja)\b/.test(lower)&&balance){
    fallback=`${p.name}, half-day / break option ab nahi hai. Poora din chahiye to sick ya holiday leave maango, ya WorkPlace ke leave buttons use karo.`;
  }else if(/\b(overtime|extra hours|extra time)\b/.test(lower)&&e){
    fallback=overtimeActiveToday(state,p)?`${p.name}, today is your accepted Saturday overtime shift — every task pays 1.5x, up to ₹${Math.floor((p.salary||0)*SATURDAY_OVERTIME_PAY_MULTIPLIER)} for the full shift. Finish your tasks inside the ${clock(p.shift![0])}–${clock(p.shift![1])} shift.`:`${p.name}, normal pay is ₹${p.salary}/day across up to six tasks, shift ${clock(p.shift![0])}–${clock(p.shift![1])}. Kuch Saturdays par main email se overtime offer bhejta/bhejti hoon — 1.5x pay, chutti wale din bhi. Offer aaye to email me Accept karna.`;
  }else if(/\b(deadline|extension|more time|late ho|delay)\b/.test(lower)&&e){
    fallback=`${p.name}, I cannot formally extend today's deadline, but you only need 3 of 6 tasks and half the shift attended to stay clear of a warning. You are at ${e.tasks}/6 — focus on the next task first.`;
  }else if(/\b(task|assignment|kaam|ticket)\b/.test(lower)&&e&&p.role){
    fallback=`${p.name}, today's work is: ${CAREERS[p.role].task}. You have finished ${e.tasks}/6 tasks. Go to your workstation at ${building(p.workplace)?.name||p.workplace} during the ${clock(p.shift![0])}–${clock(p.shift![1])} shift and start the next one; tell me exactly where you are stuck if it does not start.`;
  }else if(/\b(promotion|promote|growth)\b/.test(lower)&&e){
    const r=ensureWorkRewards(p,e),gate=PROMOTION_REQUIREMENTS[r.level];
    fallback=gate?`${p.name}, promotion needs ${gate.points} points, ${gate.shifts} qualifying shifts and ${gate.perfect} perfect shifts. You are at ${Math.round(r.points)} points, ${r.qualifyingShifts} qualifying and ${r.perfectShifts} perfect — keep attendance and tasks up and it will come.`:`${p.name}, you are already at the top level for this role. Your pay is ₹${p.salary}/day.`;
  }else if(/\b(resign|quit|job chhod|naukri chhod)\b/.test(lower)){
    fallback=`${p.name}, an email alone does not resign you, and I would rather you stay. If you really want to change jobs, apply for the new role in WorkPlace; tell me what is bothering you first and we will try to fix it.`;
  }else if(/\b(complaint|problem|issue|pareshani|shikayat)\b/.test(lower)){
    fallback=`Sorry to hear that, ${p.name}. I have noted your complaint in this thread. Tell me the exact problem — who, what and when — and I will look into it. Your shift and pay stay as recorded meanwhile.`;
  }else{
    fallback=`Thanks, ${p.name}, noted. ${e?`You have finished ${e.tasks}/6 tasks today${e.misses?` and have ${e.misses} attendance warning${e.misses===1?'':'s'}`:''}. Please finish at least 3 tasks and attend half your shift — and tell me if something is blocking you.`:'Tell me what you need help with.'}${managerCredit?` Your constructive update adds ${managerCredit} career points.`:''}`;
  }
  replies.push({text:'',at:state.minutes,from:'boss',source:'authored',pending:true,pendingSince:Date.now(),fallback,decision:fallback});
  email.needsReply=false;return 'Your reply was sent. Your manager is writing a reply in the same email thread.';
}

/**
 * Persistent manager memory for the AI reply: the full thread (capped),
 * recent decisions across threads, and live work facts. Everything comes
 * from saved state, so it survives reload/restart. Sizes are capped for
 * Kilo/Z AI cost: last 12 thread messages, last 5 decisions, 3 other threads.
 */
export function managerWorkContext(state:WorldState,p:Actor,email:WorkEmail,bossReply?:NonNullable<WorkEmail['replies']>[number]){
  const replies=email.replies||[];
  const bossIndex=bossReply?replies.indexOf(bossReply):replies.length;
  const thread=replies.slice(0,bossIndex<0?replies.length:bossIndex);
  const playerMessage=[...thread].reverse().find(entry=>entry.from==='player')?.text;
  const e=p.employment, balance=p.job&&p.job!=='Unemployed'?ensureLeaveBalance(p,state):undefined;
  const manager=Object.values(state.npcs).find(n=>/manager/i.test(n.job)&&n.workplace===p.workplace)
    ||Object.values(state.npcs).find(n=>/manager/i.test(n.job)&&n.workplace===CAREERS[p.role!]?.buildingId);
  const rewards=e?ensureWorkRewards(p,e):undefined, gate=rewards?PROMOTION_REQUIREMENTS[rewards.level]:undefined;
  const decisions=(state.workEmails||[]).filter(item=>item.playerId===p.id)
    .flatMap(item=>(item.replies||[]).filter(entry=>entry.from==='boss'&&entry.decision&&entry!==bossReply)
      .map(entry=>({day:Math.floor(entry.at/1440)+1,decision:entry.decision!.slice(0,240)})))
    .slice(-5);
  const otherThreads=(state.workEmails||[]).filter(item=>item.playerId===p.id&&item.id!==email.id&&(item.replies||[]).length)
    .slice(0,3).map(item=>({subject:item.subject.slice(0,100),
      lastExchange:(item.replies||[]).slice(-2).map(entry=>({from:entry.from,text:(entry.text||entry.decision||entry.fallback||'').slice(0,200)}))}));
  return {
    mode:bossReply?'reply':'email',
    manager:{name:manager?.name||'Your manager',gender:manager?.gender,persona:'Strict about attendance and tasks, but fair and human. Remembers past conversations and decisions. Speaks simple English, sometimes a little Hinglish.'},
    employee:{name:p.name,gender:p.gender,job:p.job,role:p.role,workplace:building(p.workplace)?.name||p.workplace,
      roster:p.shift?`${clock(p.shift[0])}–${clock(p.shift[1])}`:undefined,workdays:p.workdays,salaryPerDay:p.salary},
    today:e&&p.role?{assignedTask:CAREERS[p.role].task,tasksDone:e.tasks,tasksTotal:6,
      attendanceMinutes:Math.round(e.attendanceMinutes),scheduledMinutes:Math.round(e.scheduledMinutes),
      attendanceWarnings:e.misses,deductions:e.fines}:undefined,
    leave:balance?{sickBalance:balance.sick,holidayBalance:balance.holiday,
      currentLeave:p.workLeave&&p.workLeave.kind!=='break'?{kind:p.workLeave.kind,day:p.workLeave.day+1,paid:p.workLeave.paid}:undefined}:undefined,
    workFromHome:p.role==='coder'?remoteWorkStatus(p,state.minutes):undefined,
    promotion:rewards?{level:rewards.level,points:Math.round(rewards.points),qualifyingShifts:rewards.qualifyingShifts,
      perfectShifts:rewards.perfectShifts,nextGate:gate||undefined}:undefined,
    emailSubject:email.subject,emailKind:email.kind,
    threadSummary:thread.length>12?`${thread.length-12} earlier messages in this thread; recent decisions below carry the important outcomes.`:undefined,
    thread:thread.slice(-12).map(entry=>({from:entry.from,day:Math.floor(entry.at/1440)+1,text:(entry.text||entry.decision||entry.fallback||'').slice(0,400)})),
    recentDecisions:decisions,
    otherRecentThreads:otherThreads,
    playerMessage,
    decision:bossReply?.decision||bossReply?.fallback,
    authoredDraft:bossReply?undefined:{subject:email.subject,body:email.body.slice(0,900)},
  };
}
