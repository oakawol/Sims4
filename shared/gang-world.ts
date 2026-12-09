import type { Actor, Building, Point, Prop, WorldState } from './types';

export type GangId = 'malwa' | 'sarafa';
export type GangDuty = 'leader' | 'lab' | 'runner' | 'enforcer';
export interface GangDefinition {
  id: GangId; name: string; roomId: string; entrance: Point; recruiterId: string; leaderId: string; color: number;
}
export const GANGS: Readonly<Record<GangId, GangDefinition>> = {
  malwa: { id:'malwa', name:'Malwa Riders', roomId:'gang_malwa', entrance:{x:98.8,y:42.8}, recruiterId:'malwa_recruiter', leaderId:'malwa_recruiter', color:0xcc765c },
  sarafa: { id:'sarafa', name:'Sarafa Crew', roomId:'gang_sarafa', entrance:{x:66.8,y:49}, recruiterId:'sarafa_recruiter', leaderId:'sarafa_recruiter', color:0x77a9b3 },
};
export function gangDefinition(id: unknown): GangDefinition | undefined {
  return typeof id==='string' && Object.hasOwn(GANGS,id) ? GANGS[id as GangId] : undefined;
}

function undergroundRoom(gang: GangDefinition): Building {
  const prop = (id:string,kind:string,name:string,x:number,y:number,w=1,h=1):Prop => ({id:`${gang.roomId}:${id}`,kind,name,x,y,w,h});
  const props:Prop[] = [
    // Three rooms have open doors onto the central aisle. Every bed and work
    // station has a clear approach, including after a large co-op group enters.
    ...[[3,3],[6,3],[9,3],[3,8],[6,8],[9,8],[3,12],[6,12]].map(([x,y],i)=>prop(`bed${i+1}`,'bed',`${gang.name} bunk ${i+1}`,x,y,2,3)),
    prop('sleep-wall','wall','Sleeping quarters partition',12,2,.35,8),
    prop('sleep-wall-lower','wall','Sleeping quarters partition',12,12.5,.35,2),
    prop('lab','workbench','Drug lab workstation',21,4,4,2),
    prop('lab2','workbench','Packing workstation',26,4,3,2),
    prop('stash','counter','Gang supply and job counter',21,9,5,1),
    prop('shelf','shelf','Sealed supply crates',28,8,2,3),
    prop('meeting','table','Crew meeting table',14,11,4,2),
    prop('meeting-chair1','chair','Crew seat',14.3,13.4),
    prop('meeting-chair2','chair','Crew seat',16.3,13.4),
    prop('sofa','sofa','Crew lounge',4,15,5,1),
    prop('stove','stove','Cook a meal',4,19,2),
    prop('fridge','fridge','Household food storage',2,18,1,2),
    prop('sink','sink','Drinking water',7,19),
    prop('bath-top','wall','Bathroom wall',26,15,5,.35),
    prop('bath-outer','wall','Bathroom wall',30.65,15,.35,7.5),
    prop('bath-side','wall','Bathroom wall',26,15,.35,2.4),
    prop('bath-side-lower','wall','Bathroom wall',26,19.6,.35,2.9),
    prop('bath-bottom','wall','Bathroom wall',26,22.15,5,.35),
    prop('bath-door','door','Bathroom door',26,17.4,.35,2.2),
    prop('shower','shower','Shower',28.2,16.2,1,2),
    prop('toilet','toilet','Toilet',28.2,20),
    prop('stairs','gangStairs','Stairs to the concealed street hatch',15,21.5,2,1),
  ];
  return {id:gang.roomId,name:`${gang.name} · Underground`,kind:'gangHideout',x:gang.entrance.x,y:gang.entrance.y,w:0,h:0,
    door:{...gang.entrance},interior:{width:32,height:41,spawn:{x:16,y:22},props}};
}

/** Interior-only rooms never become exterior plots or town collision boxes. */
export const UNDERGROUND_ROOMS: readonly Building[] = Object.values(GANGS).map(undergroundRoom);

const CREWS: Record<GangId, {id:string;name:string;gender:Actor['gender'];duty:GangDuty}[]> = {
  malwa:[
    {id:'malwa_recruiter',name:'Vikrant Sen',gender:'male',duty:'leader'},
    {id:'malwa_lab',name:'Maya Bedi',gender:'female',duty:'lab'},
    {id:'malwa_runner1',name:'Nakul Bedi',gender:'male',duty:'runner'},
    {id:'malwa_runner2',name:'Zoya Sethi',gender:'female',duty:'runner'},
    {id:'malwa_enforcer1',name:'Karan Rana',gender:'male',duty:'lab'},
    {id:'malwa_enforcer2',name:'Tara Sen',gender:'female',duty:'lab'},
     {id:'malwa_lab3',name:'Ritu Malwa',gender:'female',duty:'lab'},
 {id:'malwa_runner3',name:'Dev Malwa',gender:'male',duty:'runner'},
 ],
 sarafa:[
 {id:'sarafa_recruiter',name:'Rehan Mirza',gender:'male',duty:'leader'},
    {id:'sarafa_lab',name:'Naina Roy',gender:'female',duty:'lab'},
    {id:'sarafa_runner1',name:'Armaan Roy',gender:'male',duty:'runner'},
    {id:'sarafa_runner2',name:'Kiara Bose',gender:'female',duty:'runner'},
    {id:'sarafa_enforcer1',name:'Dhruv Bose',gender:'male',duty:'lab'},
    {id:'sarafa_enforcer2',name:'Saira Mirza',gender:'female',duty:'lab'},
 {id:'sarafa_lab3',name:'Ira Sarafa',gender:'female',duty:'lab'},
 {id:'sarafa_runner3',name:'Om Sarafa',gender:'male',duty:'runner'},
  ],
};

/** Additions only: never replenish saved resources, move associates, or erase progress. */
export function ensureGangWorld(state: WorldState): boolean {
  let changed=false;
  state.npcs||={};state.furniture||={};state.stock||={};
  for(const gang of Object.values(GANGS)) {
    const room=UNDERGROUND_ROOMS.find(room=>room.id===gang.roomId)!;
    if(!state.furniture[room.id]){state.furniture[room.id]=structuredClone(room.interior.props);changed=true;}else{const have=new Set(state.furniture[room.id].map((f:any)=>f.id));for(const prop of room.interior.props)if(!have.has(prop.id)){state.furniture[room.id].push(structuredClone(prop));changed=true;}}
    if(!state.stock[room.id]){state.stock[room.id]={groceries:24,water:80,ingredients:30,cash:8000};changed=true;}
    CREWS[gang.id].forEach((member,index)=>{
      const existing=state.npcs[member.id];if(existing){const bed=room.interior.props.find(prop=>prop.id===`${room.id}:bed${index+1}`);if(existing.gang!==gang.id||existing.home!==room.id||existing.workplace!==room.id||existing.sleepBedId!==bed?.id){existing.gang=gang.id;existing.gangResident={gang:gang.id,duty:member.duty};existing.home=room.id;existing.workplace=room.id;existing.sleepBedId=bed?.id;changed=true;}return;}
      const bed=room.interior.props.find(prop=>prop.id===`${room.id}:bed${index+1}`);
      const actor:Actor={id:member.id,name:member.name,gender:member.gender,job:`Gang ${member.duty==='lab'?'lab worker':member.duty}`,
        gang:gang.id,gangResident:{gang:gang.id,duty:member.duty},home:room.id,workplace:room.id,zone:room.id,
        x:bed?.x??room.interior.spawn.x,y:(bed?.y??room.interior.spawn.y)+3.7,shift:[1200,1800],workdays:7,salary:1400,
        color:gang.color,skin:[0xb77852,0xcb946d,0xd9ae87][index%3],hair:index%3===0?0x514139:0x252129,
        facing:'down',activity:'Resting in the underground quarters',cash:1000,bank:0,
        needs:{hunger:85,water:85,energy:90,hygiene:85,health:100,social:75},inventory:{pistol:1,ammo:20,groceries:5},relationships:{},contacts:[],
        wanted:0,jailUntil:0,hospitalUntil:0,sleepBedId:bed?.id,lastPaidDay:-1};
      state.npcs[actor.id]=actor;changed=true;
    });
  }
  return changed;
}
