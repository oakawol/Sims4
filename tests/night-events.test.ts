import { describe, expect, it } from 'vitest';
import { createState, building } from '../shared/world';
import { ensureGangWorld, GANGS } from '../shared/gang-world';
import { ensureGangState } from '../shared/gangs';
import { NightEventsService, ensureNightEvents, isDeepNight, nightSoundVolume } from '../shared/night-events';
import { settleGangDay } from '../shared/gang-economy';

function fixture(minutes:number){
  const state=createState();ensureGangWorld(state);state.speed=1;state.minutes=minutes;state.eventsEnabled=false;
  const crimes:string[]=[],notices:{id:string;text:string}[]=[];
  const service=new NightEventsService(state,{
    goal:(actor,_zone,point,activity)=>{actor.target=point;actor.activity=activity;},
    stop:()=>{},say:(id,text)=>notices.push({id,text}),
    crime:(_a,kind)=>{crimes.push(kind);return false;},
    heat:(gang,amount)=>{ensureGangState(state).factions[gang].heat+=amount;},
    transaction:(actor,amount)=>{actor.cash+=amount;},
  });
  return {state,service,crimes,notices};
}
const advance=(h:ReturnType<typeof fixture>,minutes:number)=>{h.state.minutes+=minutes;h.service.tick(minutes);};

describe('night ambience',()=>{
  it('dogs bark at night, police patrol silent — no seeti bubble/sound, not in daytime, without spam',()=>{
    expect(isDeepNight(23*60)).toBe(true);expect(isDeepNight(12*60)).toBe(false);
    const h=fixture(22*60+5);
    const officer=Object.values(h.state.npcs).find(a=>a.job==='Police officer')!;
    Object.assign(officer,{zone:'town',x:60,y:50,activity:'Patrolling Market streets · Sarafa Community Hall',vehicle:undefined,jailUntil:0,hospitalUntil:0});
    for(let i=0;i<24;i++)advance(h,5); // 22:05 -> 00:05
    const sounds=ensureNightEvents(h.state).sounds;
    expect(h.state.nightEvents!.log.some(l=>l.kind==='bark')).toBe(true);
    expect(h.state.nightEvents!.log.some(l=>l.kind==='patrol')).toBe(false); // patrol chup-chaap, koi bubble/log spam nahi
    expect(Object.values(h.state.npcs).some(a=>/seeti/i.test(a.speech?.text||''))).toBe(false);
    expect(sounds.some(s=>(s.kind as string)==='whistle')).toBe(false);
    expect(h.state.animals.some(a=>a.kind==='dog')).toBe(true);
    // Spam nahi, lekin sunai dene layak: 2 ghante me kai baar.
    expect(h.state.nightEvents!.log.filter(l=>l.kind==='bark').length).toBeGreaterThanOrEqual(4);
    expect(h.state.nightEvents!.log.filter(l=>l.kind==='bark').length).toBeLessThanOrEqual(16);
    expect(sounds.length).toBeLessThanOrEqual(24);
    const day=fixture(12*60);for(let i=0;i<12;i++)advance(day,5);
    expect(day.state.nightEvents!.log.filter(l=>l.kind==='bark'||l.kind==='patrol')).toHaveLength(0);
  });
  it('player ke paas bhonkna hota hai, seeti ki awaaz nahi, door kone me nahi (live bug)',()=>{
    const h=fixture(22*60);
    // Player sheher ke beech me khada hai.
    const hero={...structuredClone(Object.values(h.state.npcs)[0]),id:'hero',name:'Hero',zone:'town',x:64,y:52,online:true};
    h.state.players.hero=hero as never;
    // Ek officer bahut door patrol par, ek paas investigating — dono chup, seeti bubble kisi ka nahi.
    const officers=Object.values(h.state.npcs).filter(a=>a.job==='Police officer');
    for(const o of officers)Object.assign(o,{zone:o.home,activity:'Sleeping'});
    Object.assign(officers[0],{zone:'town',x:112,y:20,activity:'Patrolling Civic quarter',vehicle:undefined,jailUntil:0,hospitalUntil:0});
    Object.assign(officers[1],{zone:'town',x:70,y:55,activity:'Investigating anonymous incident',vehicle:undefined,jailUntil:0,hospitalUntil:0});
    const heard:{kind:string;dist:number;at:number}[]=[];const seen=new Set<string>();
    for(let i=0;i<120;i++){advance(h,1);
      for(const s of h.state.nightEvents!.sounds)if(!seen.has(s.id)){seen.add(s.id);heard.push({kind:s.kind,dist:Math.hypot(s.x-64,s.y-52),at:s.at});}}
    const barks=heard.filter(s=>s.kind==='bark'),whistles=heard.filter(s=>s.kind==='whistle');
    // Pehla bhonkna raat shuru hote hi, phir 2 ghante me kai baar — sab paas.
    expect(barks.length).toBeGreaterThanOrEqual(5);
    expect(barks[0].at).toBeLessThanOrEqual(22*60+2);
    expect(barks.filter(s=>s.dist<=30).length).toBeGreaterThanOrEqual(5);
    expect(whistles).toHaveLength(0); // seeti ki awaaz poori band
    expect(Object.values(h.state.npcs).some(a=>/seeti/i.test(a.speech?.text||''))).toBe(false); // bubble bhi poora band
    // Har mohalle me kutta hai, purane save me bhi jud jata hai.
    expect(h.state.animals.filter(a=>a.kind==='dog'&&a.zone==='town').length).toBeGreaterThanOrEqual(8);
    // Awaaz 40+ tile par bhi halki sunegi, paas tez, ghar ke andar dabbi hui.
    expect(nightSoundVolume('bark',10)).toBeGreaterThan(.6);
    expect(nightSoundVolume('bark',10,true)).toBeLessThan(nightSoundVolume('bark',10));
    expect(nightSoundVolume('bark',80)).toBe(0);
  });
});

describe('unknown outsider drug buyer',()=>{
  it('arrives visibly, buys 10-15 packets at each base, pays, heat rises, leaves town',()=>{
    const h=fixture(20*60+29);
    for(const gang of ['malwa','sarafa'] as const){
      const faction=ensureGangState(h.state).factions[gang];
      faction.stock=30;faction.budget=5000;faction.heat=0;
    }
    advance(h,2); // 20:31 malwa outsider
    let visit=h.state.nightEvents!.outsiders.malwa!;
    expect(visit).toBeTruthy();
    const outsider=h.state.npcs[visit.actorId];
    expect(outsider.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/); // real name, job is separate
    expect(outsider.job).toBe('Out-of-town buyer');
    expect(outsider.activity).toContain('Out-of-town visitor');
    expect(visit.quantity).toBeGreaterThanOrEqual(10);
    expect(visit.quantity).toBeLessThanOrEqual(15);
    expect(h.service.think(outsider)).toBe(true);
    expect(outsider.activity).toContain('going to Malwa Riders base');
    // Base pahunch kar sauda.
    Object.assign(outsider,{zone:'town',...GANGS.malwa.entrance});
    advance(h,1);
    expect(visit.stage).toBe('dealing');
    const stockBefore=ensureGangState(h.state).factions.malwa.stock;
    const budgetBefore=ensureGangState(h.state).factions.malwa.budget;
    advance(h,9);
    expect(visit.stage).toBe('leaving');
    expect(visit.paid).toBe(visit.quantity*600);
    expect(ensureGangState(h.state).factions.malwa.stock).toBe(stockBefore); // packets were reserved out of stock at spawn
    expect(ensureGangState(h.state).factions.malwa.budget).toBe(budgetBefore+visit.paid!);
    expect(ensureGangState(h.state).factions.malwa.heat).toBeGreaterThanOrEqual(5); // tuned: routine export is low-heat
    expect(h.crimes).toContain('drug export sale');
    // Sheher se bahar.
    Object.assign(outsider,{x:237,y:76});advance(h,1); // current Malwa town-edge exit
    expect(visit.stage).toBe('done');
    expect(h.state.npcs[visit.actorId]).toBeUndefined();
    // Sarafa wala bhi aata hai (21:15).
    h.state.minutes=21*60+16;h.service.tick(1);
    expect(h.state.nightEvents!.outsiders.sarafa).toBeTruthy();
    expect(Object.values(h.state.npcs).some(a=>a.job==='Out-of-town buyer')).toBe(true);
  });
  it('dawn settlement does not sell the export twice',()=>{
    const faction={budget:20000,stock:30,ingredients:60,lastEconomyDay:0};
    const result=settleGangDay('malwa',faction,[],[],1,()=>{},undefined,{exportHandled:true})!;
    expect(result.exportSold).toBe(0);
  });
});

describe('gang house theft',()=>{
  it('a runner sneaks to a house, breaks in, loot goes to gang fund, victim loses, heat rises',()=>{
    // Aisi raat chuno jisme malwa chori tay hai.
    let h=fixture(0);
    for(let night=0;night<14;night++){
      h=fixture(night*1440+85); // 01:25
      advance(h,10); // 01:35, theft 01:30 ke baad
      if(h.state.nightEvents!.thefts.some(t=>t.gang==='malwa'))break;
    }
    const theft=h.state.nightEvents!.thefts.find(t=>t.gang==='malwa')!;
    expect(theft).toBeTruthy();
    const thief=h.state.npcs[theft.thiefId],place=building(theft.buildingId)!;
    expect(thief.gangResident?.gang).toBe('malwa');
    expect(['home','playerhome']).toContain(place.kind);
    expect(h.service.think(thief)).toBe(true);
    const residents=[...Object.values(h.state.npcs),...Object.values(h.state.players)].filter(a=>a.home===theft.buildingId);
    for(const r of residents){r.cash=3000;r.bank=3000;r.zone=theft.buildingId;r.activity='Sleeping';}
    const wealthBefore=residents.reduce((s,a)=>s+a.cash+a.bank,0);
    const budgetBefore=ensureGangState(h.state).factions.malwa.budget;
    const heatBefore=ensureGangState(h.state).factions.malwa.heat;
    // Police door rakho taaki chori poori ho.
    for(const a of Object.values(h.state.npcs))if(a.job==='Police officer')Object.assign(a,{zone:'police',x:5,y:5});
    Object.assign(thief,{zone:'town',x:place.door.x,y:place.door.y});
    advance(h,1);
    expect(theft.stage).toBe('breaking');
    expect(h.state.nightEvents!.sounds.some(s=>s.kind==='alarm')).toBe(true);
    advance(h,7);
    expect(theft.stage).toBe('fleeing');
    expect(theft.loot).toBeGreaterThan(0);
    expect(residents.reduce((s,a)=>s+a.cash+a.bank,0)).toBe(wealthBefore-theft.loot!);
    expect(ensureGangState(h.state).factions.malwa.budget).toBe(budgetBefore+theft.loot!);
    expect(ensureGangState(h.state).factions.malwa.heat).toBeGreaterThan(heatBefore);
    expect(h.crimes.some(c=>c.startsWith('burglary'))).toBe(true);
    // Wahi ghar agle 7 din dobara nahi.
    expect(h.state.nightEvents!.houseCooldown[theft.buildingId]).toBe(theft.night);
  });
  it('awake player at home scares the thief off with a dog-bark warning',()=>{
    let h=fixture(0);
    for(let night=0;night<14;night++){
      h=fixture(night*1440+85);advance(h,10);
      if(h.state.nightEvents!.thefts.some(t=>t.gang==='malwa'))break;
    }
    const theft=h.state.nightEvents!.thefts.find(t=>t.gang==='malwa')!;
    const thief=h.state.npcs[theft.thiefId],place=building(theft.buildingId)!;
    const player={...structuredClone(Object.values(h.state.npcs)[0]),id:'hero',name:'Hero',home:theft.buildingId,zone:theft.buildingId,online:true,activity:'Watching TV on sofa'};
    h.state.players.hero=player as never;
    Object.assign(thief,{zone:'town',x:place.door.x+10,y:place.door.y});
    advance(h,1); // warning bark
    expect(h.notices.some(n=>n.id==='hero'&&/Kutte bhonk/.test(n.text))).toBe(true);
    Object.assign(thief,{zone:'town',x:place.door.x,y:place.door.y});
    advance(h,1);
    expect(theft.stage).toBe('breaking');
    advance(h,1);
    expect(theft.stage).toBe('fleeing');
    expect(theft.loot??0).toBe(0);
  });
});
