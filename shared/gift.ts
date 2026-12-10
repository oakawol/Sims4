import type { Actor } from './types';
import { SHOP_ITEMS } from './world';
import { JEWELLERY_ITEMS } from './jewellery';
import { OUTFITS, clothingKey } from './clothing';
import { DRINKS } from './nightlife';
import { npcPersonality } from './npc-persona';
import { gf } from './gender-grammar';

export type GiftCategory='food'|'drink'|'medicine'|'jewellery'|'clothing'|'groceries'|'petfood'|'weapon'|'alcohol'|'useful'|'other'|'illegal';
export interface GiftInfo{key:string;name:string;price:number;category:GiftCategory;hunger:number;water:number;emoji:string}
export type GiftAction='eat'|'drink'|'use'|'wear'|'keep'|'sell'|'refuse';
export interface GiftDecision{accept:boolean;action:GiftAction;reason:string;reply:string;affection:number;trust:number}

const WEAPONS=new Set(['pistol','revolver','shotgun','rifle','smg','ammo','riot_shield','kevlar_vest','smoke_grenade','night_goggles']);
const ILLEGAL=new Set(['gang_drugs','gang_intro','lockpick','crowbar']);
export function giftItemInfo(key:string):GiftInfo{
  if(key.startsWith('clothing:')){const o=OUTFITS.find(x=>clothingKey(x.id)===key);return{key,name:o?.name||'Kapde',price:o?.price||200,category:'clothing',hunger:0,water:0,emoji:'👕'};}
  if(key.startsWith('drink:')){const d=DRINKS[key.slice(6)];return{key,name:d?.name||'Drink',price:d?.price||100,category:(d?.alcohol||0)>0?'alcohol':'drink',hunger:0,water:d?.water||20,emoji:d?.emoji||'🥤'};}
  const s=SHOP_ITEMS[key];
  if(s){const category:GiftCategory=ILLEGAL.has(key)?'illegal':WEAPONS.has(key)?'weapon':key in JEWELLERY_ITEMS?'jewellery':key==='medicine'?'medicine':key==='petfood'?'petfood':key==='groceries'?'groceries':s.hunger>0?'food':(s.water||0)>0?'drink':'useful';
    return{key,name:s.name,price:s.price,category,hunger:s.hunger,water:s.water||0,emoji:category==='food'?'🍽️':category==='drink'?'🥤':category==='jewellery'?'💍':category==='medicine'?'💊':category==='petfood'?'🐾':category==='weapon'?'🔫':category==='groceries'?'🛒':'🎁'};}
  const name=key.replace(/[:_]/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
  return{key,name,price:100,category:ILLEGAL.has(key)?'illegal':'other',hunger:0,water:0,emoji:'🎁'};
}
/** NPC autonomy: personality + needs + relationship decide. Authored effects applied by sim. */
export function decideGift(giver:Actor,target:Actor,info:GiftInfo,quantity:number,hasPet=false):GiftDecision{
  const rel=target.relationships[giver.id];const trust=rel?.trust??35,affection=rel?.affection??5,status=rel?.status||'acquaintance';
  const p=npcPersonality(target);const close=['partner','dating','crush','friend','married'].includes(status)||affection>=40;
  const first=target.name.split(' ')[0];const total=info.price*quantity;
  const refuse=(reply:string,aff=0,tr=0):GiftDecision=>({accept:false,action:'refuse',reason:reply,reply,affection:aff,trust:tr});
  if(info.category==='illegal')return refuse(`Ye main nahi ${gf(target.gender,'lunga','lungi')}, ${giver.name}. Isse door rakho mujhe.`,-2,-3);
  if(info.category==='weapon'&&!(target.gang||target.job.toLowerCase().includes('police'))&&trust<80)
    return refuse(`Arre! Ye ${info.name} mujhe kyu de rahe ho? Main darr ${gf(target.gender,'gaya','gayi')} — ye wapas rakho.`,-3,-4);
  if(info.key==='wedding_ring'&&!['partner','dating','married'].includes(status))
    return refuse(`Wedding ring? Abhi hum uss stage par nahi hain, ${giver.name}. Ye main nahi ${gf(target.gender,'lunga','lungi')}.`,-1,0);
  if(info.category==='alcohol'&&((target as any).ageGroup==='kid'||(target as any).ageGroup==='teen'||(target.age||30)<18))
    return refuse(`Main ye nahi peeta/peeti. Kuch aur le aao.`.replace('peeta/peeti',gf(target.gender,'peeta','peeti')),-2,-2);
  if(info.category==='petfood'&&!hasPet&&trust<50)return refuse(`Mere paas pet nahi hai, ${giver.name}. Ye kisi pet wale ko do.`,0,0);
  if(total>=1500&&!close&&trust<60)return refuse(`Itni mehengi cheez? Abhi hum itne close nahi hain, ${giver.name}. Main ye nahi ${gf(target.gender,'lunga','lungi')}, bura mat manna.`,0,1);
  if(trust<25&&total>=300)return refuse(`Abhi main tumhe theek se janta/janti bhi nahi. Ye rehne do.`.replace('janta/janti',gf(target.gender,'janta','janti')),0,0);
  // score
  let score=35+p.warmth*.25+p.openness*.2-p.privacy*.15+trust*.35+affection*.25;
  if(info.category==='food')score+=(100-target.needs.hunger)*.7;
  if(info.category==='drink')score+=(100-(target.needs.water??85))*.7;
  if(info.category==='medicine')score+=(100-target.needs.health)*.8;
  if(info.category==='groceries')score+=target.cash<500?30:12;
  if(info.category==='petfood'&&hasPet)score+=35;
  if(info.category==='jewellery')score+=close?25:-5;
  if(score<45)return refuse(`Shukriya, par abhi iski zarurat nahi hai mujhe. Tum rakho.`,0,0);
  let action:GiftAction='keep';
  if(info.category==='food'||info.category==='groceries')action=target.needs.hunger<75?'eat':'keep';
  else if(info.category==='drink'||info.category==='alcohol')action=(target.needs.water??85)<80||info.category==='alcohol'?'drink':'keep';
  else if(info.category==='medicine')action=target.needs.health<85?'use':'keep';
  else if(info.category==='clothing')action=p.openness>45?'wear':'keep';
  else if(info.category==='jewellery'&&target.cash<400&&affection<25&&total>=1500)action='sell';
  else if(info.category==='other'&&total>=800&&target.cash<400)action='sell';
  const aff=Math.max(1,Math.min(14,Math.round(2+Math.log10(total+10)*3+(action==='eat'||action==='drink'||action==='use'?3:0))));
  const replies:Record<GiftAction,string>={
    eat:`Wah ${giver.name}! Bhookh lagi thi, abhi kha ${gf(target.gender,'leta','leti')} hoon. Shukriya!`,
    drink:`Thank you ${giver.name}! Pyaas bujh ${gf(target.gender,'gayi','gayi')}. Dil khush kar diya.`,
    use:`Shukriya ${giver.name}, tabiyat theek nahi thi. Dawai kaam aayegi.`,
    wear:`Arre wah! ${info.name} mujhe bohot pasand aaya. Abhi pehen kar dikha ${gf(target.gender,'deta','deti')} hoon!`,
    keep:`Shukriya ${giver.name}! ${info.name} sambhal kar rakh ${gf(target.gender,'lunga','lungi')}. Dil khush kar diya.`,
    sell:`Shukriya ${giver.name}. Sach bolu to abhi paison ki zyada zarurat hai, ye bech kar kaam chala ${gf(target.gender,'lunga','lungi')}. Bura mat manna.`,
    refuse:''};
  return{accept:true,action,reason:`${first} ne khud decide kiya: ${action}`,reply:replies[action],affection:aff,trust:Math.round(aff/2)};
}
