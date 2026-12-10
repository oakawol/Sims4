import type { BusStop, Prop } from './types';
const p=(id:string,kind:string,name:string,x:number,y:number,w=1,h=1):Prop=>({id,kind,name,x,y,w,h});
export const EDUCATION_IDS=['multiplex','school','college'] as const;
// Each stop sits several tiles RIGHT of its building gate, clear of the
// doorway path, so waiting students never block house entry.
export const BUS_STOPS:BusStop[]=[
 {id:'stop_playerhome',name:'Aangan Apartments Bus Stop',x:16,y:48,buildingId:'playerhome'},
 {id:'stop_sukh_sagar',name:'Sukh Sagar Apartments Bus Stop',x:49,y:48,buildingId:'home_market'},
 {id:'stop_gulmohar',name:'Gulmohar Apartments Bus Stop',x:15,y:74,buildingId:'home_garden'},
 {id:'stop_neelam',name:'Neelam Apartments Bus Stop',x:51,y:168,buildingId:'home_lake'},
 {id:'stop_surya',name:'Surya Residency Bus Stop',x:51,y:74,buildingId:'home_station'},
 {id:'stop_sharma',name:'Sharma House Bus Stop',x:51,y:22,buildingId:'home_police'},
 {id:'stop_gupta',name:'Gupta House Bus Stop',x:82,y:152,buildingId:'home_shop'},
 {id:'stop_khan',name:'Khan House Bus Stop',x:83,y:168,buildingId:'home_river'},
 {id:'stop_school',name:'Indore Public School Bus Stop',x:226,y:152,buildingId:'school'},
 {id:'stop_college',name:'Holkar College Bus Stop',x:157,y:152,buildingId:'college'},
 {id:'stop_multiplex',name:'Indore Multiplex Bus Stop',x:190,y:152,buildingId:'multiplex'},
];
export function educationFurniture(id:string):Prop[]|undefined{
 if(!EDUCATION_IDS.includes(id as any))return undefined;
 const a:Prop[]=[p('exit','door','Exit to street',16,23)];
 if(id==='multiplex'){
  a.push(p('ticket-counter','counter','Movie ticket counter ₹180',3,18,7),p('snack-counter','counter','Popcorn and cold drinks counter',22,18,7),p('poster1','sign','Now showing poster',3,15,3),p('poster2','sign','Coming soon poster',26,15,3),p('screen','television','Cinema screen',8,2,16,2),p('stage','dancefloor','Auditorium stage',8,4.2,16,1));
  for(let r=0;r<4;r++)for(let c=0;c<8;c++)a.push(p(`seat${r*8+c+1}`,'chair',`Cinema seat R${r+1}-${c+1}`,7+c*2.3,7+r*2,.9,.9));
  a.push(p('plant1','plant','Lobby plant',2,21),p('plant2','plant','Lobby plant',29,21),p('sofa','sofa','Lobby seating',13,20,6));
 }else{
  const college=id==='college';
  a.push(p('office-desk','desk',college?"Dean's office desk":"Principal's office desk",3,18,3),p('office-chair','chair',college?'Dean chair':'Principal chair',3.5,19.5),p('notice','sign',college?'College notice board':'School notice board',9,18,4),p('canteen','counter',college?'Student canteen counter':'School canteen counter',22,18,7),p('books','shelf',college?'College library shelf':'School library shelf',27,15,3));
  // Two real classrooms: board, podium, rows of desks+chairs
  for(const [room,ox] of [['a',3],['b',18]] as const){
   a.push(p(`board-${room}`,'sign',college?`Lecture whiteboard ${room.toUpperCase()}`:`Classroom blackboard ${room.toUpperCase()}`,ox,2,10,1),p(`podium-${room}`,'counter',college?'Lecture podium':'Teacher podium',ox+4,3.5,2));
   for(let r=0;r<3;r++)for(let c=0;c<4;c++){a.push(p(`desk-${room}${r*4+c+1}`,'desk',college?'Lecture bench desk':'Student desk',ox+c*2.6,6+r*3,1.6,1));a.push(p(`chair-${room}${r*4+c+1}`,'chair',college?'College bench seat':'Student chair',ox+c*2.6+.4,7.2+r*3,.8,.8));}
  }
  a.push(p('plant1','plant','Campus plant',2,21),p('plant2','plant','Campus plant',29,21),p('bench','sofa',college?'Student quad bench':'School corridor bench',13,20,6));
 }
 return a.map(prop=>({...prop,id:`${id}:${prop.id}`}));
}
