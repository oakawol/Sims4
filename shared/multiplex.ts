import type { Actor, WorldState } from './types';
import { recordBusinessRevenue } from './community-aid';
export const MOVIE_TICKET_PRICE=180, POPCORN_PRICE=80, COLD_DRINK_PRICE=60;
export const MOVIE_TITLES=['Indore Nights','Rajwada Romance','Sarafa Street','Monsoon in Malwa'];
export const movieTitleForDay=(day:number)=>MOVIE_TITLES[Math.abs(day)%MOVIE_TITLES.length];
const clamp=(n:number)=>Math.max(0,Math.min(100,n));
export function buyMovieTicket(state:WorldState,p:Actor,opts:{companionId?:string;popcorn?:boolean;drink?:boolean}={}):string{
  if(p.zone!=='multiplex')return 'Indore Multiplex jaakar ticket lo.';
  const companion=opts.companionId?(state.npcs[opts.companionId]||state.players[opts.companionId]):undefined;
  if(opts.companionId&&!companion)return 'Companion nahi mila.';
  if(companion&&(companion as any).ageGroup&& (companion as any).ageGroup!=='adult')return 'Companion adult hona chahiye.';
  const cost=MOVIE_TICKET_PRICE*(companion?2:1)+(opts.popcorn?POPCORN_PRICE:0)+(opts.drink?COLD_DRINK_PRICE:0);
  if(p.cash+Math.max(0,p.bank)<cost)return `Ticket ke liye ₹${cost} chahiye.`;
  const fromCash=Math.min(p.cash,cost);p.cash-=fromCash;p.bank-=cost-fromCash;
  recordBusinessRevenue(state,'multiplex',cost);
  const day=Math.floor(state.minutes/1440);
  p.movieTicket={day,title:movieTitleForDay(day),companionId:companion?.id,popcorn:!!opts.popcorn,drink:!!opts.drink,boughtAt:state.minutes};
  if(opts.popcorn)p.inventory.popcorn=(p.inventory.popcorn||0)+1;
  if(opts.drink)p.inventory.cold_drink=(p.inventory.cold_drink||0)+1;
  return `🎬 ${p.movieTicket.title} ke ${companion?2:1} ticket mil gaye (₹${cost}). Auditorium me baitho.`;
}
export function watchMovie(state:WorldState,p:Actor):string{
  if(p.zone!=='multiplex')return 'Pehle Indore Multiplex jao.';
  const t=p.movieTicket;if(!t||t.day!==Math.floor(state.minutes/1440))return 'Aaj ka ticket pehle kharido (₹180).';
  if(t.watched)return 'Ye movie dekh chuke ho, naya ticket lo.';
  t.watched=true;p.activity='Watching movie';
  p.needs.social=clamp(p.needs.social+25);p.needs.energy=clamp(p.needs.energy+10);p.needs.hunger=clamp(p.needs.hunger+(t.popcorn?12:0));p.needs.water=clamp(p.needs.water+(t.drink?15:0));
  const c=t.companionId?(state.npcs[t.companionId]||state.players[t.companionId]):undefined;
  if(c){c.needs.social=clamp(c.needs.social+25);c.activity='Watching movie';
    const rel=p.relationships[c.id]??={trust:30,affection:20,attraction:20,status:'acquaintance',memories:[]};
    rel.affection=clamp(rel.affection+8);rel.attraction=clamp(rel.attraction+6);rel.trust=clamp(rel.trust+4);
    rel.memories=[`Movie date: ${t.title}`,...rel.memories].slice(0,20);
    const back=c.relationships[p.id]??={trust:30,affection:20,attraction:20,status:'acquaintance',memories:[]};
    back.affection=clamp(back.affection+8);back.attraction=clamp(back.attraction+6);c.relationships[p.id]=back;
    return `🎬 ${t.title} ${c.name} ke saath dekhi. Mood fresh, affection badha!`;}
  return `🎬 ${t.title} dekhi. Mood fresh ho gaya!`;
}
/** Evening NPC cinema visitors: off-duty adults + weekend teens (never kids). */
export function multiplexVisitors(state:WorldState,limit=8):Actor[]{
  const minute=Math.floor(state.minutes%1440),day=Math.floor(state.minutes/1440);
  if(minute<16*60||minute>22*60)return [];
  return Object.values(state.npcs).filter(n=>{
    const g=(n as any).ageGroup;if(g==='kid')return false;
    if(g==='teen'&&day%7!==5&&day%7!==6)return false;
    if(n.jailUntil>state.minutes||n.hospitalUntil>state.minutes)return false;
    const shift=n.shift;const onDuty=shift&&minute>=shift[0]&&minute<shift[1];
    return !onDuty&&n.needs.energy>25;
  }).slice(0,limit);
}
