import type { Actor, Role } from './types';
export const COLLEGE_TUITION=1500, SCHOOL_START_MIN=510, SCHOOL_END_MIN=870;
export const DEGREE_BADGE='🎓 Degree Promotion Unlocked';
export const RANK_TITLES:Record<string,string[]>={coder:['Software developer','Senior developer','Technical lead'],barista:['Barista','Senior barista','Café shift lead'],shop:['Shop assistant','Senior shop assistant','Store supervisor'],courier:['Delivery rider','Senior delivery rider','Dispatch lead'],mechanic:['Mechanic','Senior mechanic','Workshop supervisor'],police:['Police officer','Senior police officer','Sergeant'],paramedic:['Paramedic','Senior paramedic','Medical team lead'],firefighter:['Firefighter','Senior firefighter','Fire crew leader'],bartender:['Bartender','Senior bartender','Bar shift lead'],teacher:['Teacher','Senior teacher','Head of department']};
export const rankTitle=(role:string,rank:number)=>(RANK_TITLES[role]||[role, 'Senior '+role,'Lead '+role])[Math.max(0,Math.min(2,rank))];
export const degreeStartingLevel=(a:Actor)=>a.hasDegree?1:0;
export function enrollCollege(p:Actor):string{
  if(p.hasDegree)return 'Degree pehle se hai 🎓';
  if(p.collegeEnrolled)return 'College me pehle se enrolled ho.';
  if(p.zone!=='college')return 'Holkar / DAVV College jaakar enroll karo.';
  if(p.cash+Math.max(0,p.bank)<COLLEGE_TUITION)return `Tuition ₹${COLLEGE_TUITION} chahiye.`;
  const fromCash=Math.min(p.cash,COLLEGE_TUITION);p.cash-=fromCash;p.bank-=COLLEGE_TUITION-fromCash;
  p.collegeEnrolled=true;p.degreeProgress=p.degreeProgress||0;
  return `College enrollment ho gaya (₹${COLLEGE_TUITION}). 08:30–14:30 class me baitho, progress ${Math.floor(p.degreeProgress)}%.`;
}
export function studyClass(p:Actor,minutes:number):string{
  if(!p.collegeEnrolled)return 'Pehle college me enroll karo.';
  if(p.zone!=='college')return 'Class ke liye college jao.';
  const day=Math.floor(minutes/1440),minute=Math.floor(minutes%1440);
  if(day%7===6)return 'Sunday holiday hai.';
  if(minute<SCHOOL_START_MIN||minute>=SCHOOL_END_MIN)return 'Class 08:30–14:30 hoti hai.';
  p.degreeProgress=Math.min(100,(p.degreeProgress||0)+10);p.activity='Studying in class';
  return p.degreeProgress>=100?'Padhai poori! Ab exam do (takeExam).':`Class attend ki. Degree progress ${Math.floor(p.degreeProgress)}%.`;
}
export function takeExam(p:Actor):string{
  if(p.hasDegree)return 'Degree pehle se hai 🎓';
  if((p.degreeProgress||0)<100)return `Exam ke liye progress 100% chahiye (abhi ${Math.floor(p.degreeProgress||0)}%).`;
  if(p.zone!=='college')return 'Exam college me hoga.';
  p.hasDegree=true;p.collegeEnrolled=false;
  return `${DEGREE_BADGE}! Har job me entry post skip — seedha promoted post (rank 1) milega.`;
}
/** Apply universal degree perk to current employment level. */
export function applyDegreePerk(p:Actor):boolean{
  if(!p.hasDegree||!p.employment?.rewards)return false;
  if(p.employment.rewards.level>=1)return false;
  p.employment.rewards.level=1;return true;
}
