import type { BusStop, Prop } from './types';
const p=(id:string,kind:string,name:string,x:number,y:number,w=1,h=1):Prop=>({id,kind,name,x,y,w,h});
export const EDUCATION_IDS=['multiplex','school','college'] as const;
// Each stop sits several tiles RIGHT of its building gate, clear of the
// doorway path, so waiting students never block house entry.
export const BUS_STOPS:BusStop[]=[
 // iBus stops (Phase 1): at least one stop in each of the three zones.
 // West Residential
 {id:'stop_playerhome',name:'iBus Stop · Aangan Apartments',x:18,y:47,buildingId:'playerhome',zone:'west'},
 {id:'stop_sukh_sagar',name:'iBus Stop · Sukh Sagar Apartments',x:49,y:47,buildingId:'home_market',zone:'west'},
 {id:'stop_gulmohar',name:'iBus Stop · Gulmohar Apartments',x:15,y:69,buildingId:'home_garden',zone:'west'},
 {id:'stop_neelam',name:'iBus Stop · Neelam Apartments',x:51,y:167,buildingId:'home_lake',zone:'west'},
 {id:'stop_surya',name:'iBus Stop · Surya Residency',x:51,y:69,buildingId:'home_station',zone:'west'},
 {id:'stop_sharma',name:'iBus Stop · Sharma House',x:51,y:21,buildingId:'home_police',zone:'west'},
 {id:'stop_gupta',name:'iBus Stop · Gupta House',x:83,y:149,buildingId:'home_shop',zone:'west'},
 {id:'stop_khan',name:'iBus Stop · Khan House',x:83,y:167,buildingId:'home_river',zone:'west'},
 {id:'stop_school',name:'iBus Stop · Indore Public School',x:20,y:97,buildingId:'school',zone:'west'},
 {id:'stop_college',name:'iBus Stop · Holkar College',x:54,y:97,buildingId:'college',zone:'west'},
 {id:'stop_aid',name:'iBus Stop · Community Aid Bhavan',x:54,y:123,buildingId:'community_aid',zone:'west'},
 // Center Commercial
 {id:'stop_cafe',name:'iBus Stop · Aangan Restaurant',x:155,y:69,buildingId:'cafe',zone:'center'},
 {id:'stop_supermart',name:'iBus Stop · Indore Supermart',x:126,y:47,buildingId:'supermart',zone:'center'},
 {id:'stop_hospital',name:'iBus Stop · Community Hospital',x:93,y:23,buildingId:'hospital',zone:'center'},
 // East Tech
 {id:'stop_multiplex',name:'iBus Stop · Indore Multiplex',x:194,y:149,buildingId:'multiplex',zone:'east'},
 {id:'stop_tech',name:'iBus Stop · Narmada Tech Park',x:209.5,y:83,buildingId:'office',zone:'east'},
 {id:'stop_taxi_bay',name:'iBus Stop · East Tech Taxi Bay',x:189,y:97,buildingId:'east_taxi_bay',zone:'east'},
];
/** Seat capacity of school and college (Phase 1): 50 desks each. */
export const EDUCATION_SEAT_CAPACITY = 50;
function washroom(a:Prop[],x:number){
 a.push(p('toilet','toilet','Toilet',x+1,10),p('sink','sink','Wash hands',x+2.4,10),p('shower','shower','Shower',x+1,13,2,2));
 a.push(p('bath-top','wall','Washroom partition',x,9,4,.35),p('bath-outer','wall','Washroom partition',x+3.65,9,.35,7),
  p('bath-bottom','wall','Washroom partition',x,15.65,4,.35),p('bath-side','wall','Washroom partition',x,9,.35,2.3),
  p('bath-side-lower','wall','Washroom partition',x,13.5,.35,2.5),
  {id:'bath-door',kind:'door',name:'Washroom doorway',x,y:11.3,w:.35,h:2.2} as Prop);
}
export function educationFurniture(id:string):Prop[]|undefined{
 if(!EDUCATION_IDS.includes(id as any))return undefined;
 if(id==='multiplex'){
  const a:Prop[]=[p('exit','door','Exit to street',16,23)];
  a.push(p('ticket-counter','counter','Movie ticket counter ₹180',3,18,7),p('snack-counter','counter','Popcorn and cold drinks counter',22,18,7),p('poster1','sign','Now showing poster',3,15,3),p('poster2','sign','Coming soon poster',26,16.5,3),p('screen','television','Cinema screen',8,2,16,2),p('stage','dancefloor','Auditorium stage',8,4.2,16,1));
  for(let r=0;r<4;r++)for(let c=0;c<8;c++)a.push(p(`seat${r*8+c+1}`,'chair',`Cinema seat R${r+1}-${c+1}`,7+c*2.3,7+r*2,.9,.9));
  a.push(p('plant1','plant','Lobby plant',2,21),p('plant2','plant','Lobby plant',29,21),p('sofa','sofa','Lobby seating',13,20,6));
  washroom(a,27);
  return a.map(prop=>({...prop,id:`${id}:${prop.id}`}));
 }
 // School / college: larger 48x32 interior, two classrooms of 25
 // desk+chair seats each = 50 seats, office/canteen/library south.
 const college=id==='college';
 const a:Prop[]=[p('exit','door','Exit to street',24,31)];
 a.push(p('office-desk','desk',college?"Dean's office desk":"Principal's office desk",3,27,3),p('office-chair','chair',college?'Dean chair':'Principal chair',3.5,28.5),p('notice','sign',college?'College notice board':'School notice board',10,27,4),p('canteen','counter',college?'Student canteen counter':'School canteen counter',34,27,7),p('books','shelf',college?'College library shelf':'School library shelf',42,24,3));
 for(const [room,ox] of [['a',3],['b',26]] as const){
  a.push(p(`board-${room}`,'sign',college?`Lecture whiteboard ${room.toUpperCase()}`:`Classroom blackboard ${room.toUpperCase()}`,ox,2,16,1),p(`podium-${room}`,'counter',college?'Lecture podium':'Teacher podium',ox+7,3.5,2));
  for(let r=0;r<5;r++)for(let c=0;c<5;c++){
   const n=r*5+c+1;
   a.push(p(`desk-${room}${n}`,'desk',college?'Lecture bench desk':'Student desk',ox+c*3.6,6+r*3.4,1.8,1));
   a.push(p(`chair-${room}${n}`,'chair',college?'College bench seat':'Student chair',ox+c*3.6+.5,7.3+r*3.4,.8,.8));
  }
 }
 a.push(p('plant1','plant','Campus plant',2,29),p('plant2','plant','Campus plant',45,29),p('bench','sofa',college?'Student quad bench':'School corridor bench',20,27,6));
 washroom(a,43);
 return a.map(prop=>({...prop,id:`${id}:${prop.id}`}));
}
