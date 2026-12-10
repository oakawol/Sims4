import { describe, expect, it } from 'vitest';
import { createState } from '../shared/world';
import { DOG_PACKS, ensureDogPacks, packCentroid } from '../shared/dog-packs';
import { NightEventsService, ensureNightEvents, nightSoundVolume } from '../shared/night-events';
import { PetService } from '../shared/pets';
import { dogBarkVoices } from '../client/dog-audio';

function fixture(minutes:number){
  const state=createState();state.speed=1;state.minutes=minutes;state.eventsEnabled=false;
  const service=new NightEventsService(state,{goal:()=>{},stop:()=>{},say:()=>{},
    crime:()=>false,heat:()=>{},transaction:()=>{}});
  return {state,service};
}
const streetDogs=(state:ReturnType<typeof createState>)=>state.animals.filter(a=>a.kind==='dog'&&!a.owner);

describe('dog packs (jhund)',()=>{
  it('har mohalle me 2-3 kutte ek jhund me, purana bikhra save regroup ho jata hai',()=>{
    const state=createState();
    // Purana save: kutte sheher bhar me bikhre, sir par Bhow bubble.
    for(const dog of streetDogs(state))Object.assign(dog,{x:5,y:95,speech:{text:'Bhow! Bhow!',until:9999}});
    ensureDogPacks(state.animals);
    const packs=new Map<string,typeof state.animals>();
    for(const dog of streetDogs(state)){
      expect(dog.packId).toBeTruthy();
      expect(dog.speech).toBeUndefined(); // bubble poora band
      packs.set(dog.packId!,[...(packs.get(dog.packId!)||[]),dog]);
    }
    expect(packs.size).toBe(DOG_PACKS.length);
    for(const pack of packs.values()){
      expect(pack.length).toBeGreaterThanOrEqual(2);
      expect(pack.length).toBeLessThanOrEqual(3);
      const centre=packCentroid(pack);
      for(const dog of pack)expect(Math.hypot(dog.x-centre.x,dog.y-centre.y)).toBeLessThan(4);
    }
  });
  it('jhund saath ghoomta hai aur saath sota hai, bikhar nahi sakta',()=>{
    const state=createState();state.speed=1;state.minutes=10*60;
    const pets=new PetService(state);
    for(let i=0;i<24;i++){state.minutes+=10;pets.tick(10);} // 4 ghante ghoomna
    const byPack=new Map<string,typeof state.animals>();
    for(const dog of streetDogs(state))byPack.set(dog.packId!,[...(byPack.get(dog.packId!)||[]),dog]);
    for(const pack of byPack.values()){
      const centre=packCentroid(pack);
      for(const dog of pack)expect(Math.hypot(dog.x-centre.x,dog.y-centre.y)).toBeLessThan(6);
    }
    state.minutes=2*60; // raat: sab apne jhund ke paas soyein
    for(let i=0;i<12;i++){state.minutes+=10;pets.tick(10);}
    for(const pack of byPack.values()){
      const centre=packCentroid(pack);
      for(const dog of pack){
        expect(dog.activity).toContain('pack');
        expect(Math.hypot(dog.x-centre.x,dog.y-centre.y)).toBeLessThan(4);
      }
    }
  });
  it('bhonkna poore jhund ka chorus hai, bubble nahi, awaaz sirf paas',()=>{
    const h=fixture(23*60);
    const hero={...structuredClone(Object.values(h.state.npcs)[0]),id:'hero',name:'Hero',zone:'town',x:44,y:58,online:true};
    h.state.players.hero=hero as never; // central jhund ke bilkul paas
    expect(h.service.bark({x:44,y:58},'stranger')).toBe(true);
    const sounds=ensureNightEvents(h.state).sounds.filter(s=>s.kind==='bark');
    expect(sounds).toHaveLength(1); // ek chorus event, teen alag spam nahi
    expect(sounds[0].dogs).toBe(3);
    const barking=h.state.animals.filter(a=>a.activity.startsWith('Barking'));
    expect(barking).toHaveLength(3);
    expect(barking.every(d=>d.packId==='central'&&!d.speech)).toBe(true);
    // Awaaz paas tez, door bilkul band — far spam nahi.
    expect(nightSoundVolume('bark',5)).toBeGreaterThan(.7);
    expect(nightSoundVolume('bark',31)).toBe(0);
    expect(nightSoundVolume('bark',25,true)).toBe(0);
    expect(nightSoundVolume('alarm',50)).toBeGreaterThan(0); // alarm alag hai
  });
  it('player jhund se door ho to raat ka bhonkna hota hi nahi',()=>{
    const h=fixture(22*60);
    const hero={...structuredClone(Object.values(h.state.npcs)[0]),id:'hero',name:'Hero',zone:'town',x:64,y:10,online:true};
    h.state.players.hero=hero as never; // kisi jhund ke paas nahi
    for(let i=0;i<60;i++){h.state.minutes+=1;h.service.tick(1);}
    expect(ensureNightEvents(h.state).sounds.filter(s=>s.kind==='bark')).toHaveLength(0);
  });
  it('woof voices: 2-3 kutte, har ek do baar, alag pitch, staggered',()=>{
    for(const dogs of [2,3]){
      const voices=dogBarkVoices(dogs,42);
      expect(voices).toHaveLength(dogs*2);
      expect(new Set(voices.map(v=>v.pitch.toFixed(2))).size).toBeGreaterThan(1);
      for(let i=1;i<voices.length;i++)expect(voices[i].delay).toBeGreaterThanOrEqual(voices[i-1].delay);
      expect(voices[voices.length-1].delay).toBeLessThan(1); // chhota chorus, lamba shor nahi
    }
    expect(dogBarkVoices(9,1)).toHaveLength(6); // cap 3 kutte
  });
});
