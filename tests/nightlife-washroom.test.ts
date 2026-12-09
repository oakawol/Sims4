import {describe,it,expect} from 'vitest';
import {building,createState} from '../shared/world';
import {findPath,isOpen,standAt} from '../shared/pathfinding';
describe('nightlife washroom',()=>{
 it('toilet is reachable from the entrance in every nightlife venue',()=>{
  const s=createState();
  for(const id of ['bar','pub','nightclub']){const room=building(id) as any;const props=s.furniture[id];const toilet=props.find((p:any)=>p.kind==='toilet') as any;expect(toilet,id).toBeTruthy();const stand=standAt(id,{x:toilet.x,y:toilet.y+1},props);expect(isOpen(id,stand.x,stand.y,props),id+' stand').toBe(true);expect(findPath(id,room.interior.spawn,stand,props).length,id+' path').toBeGreaterThan(0);}
 });
});
