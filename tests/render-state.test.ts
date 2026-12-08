import { describe, expect, it } from 'vitest';
import { RenderState, inRenderView } from '../client/render-state';
import { Simulation } from '../shared/sim';
import { assignedBed, bedFoot } from '../shared/beds';
import type { DineInOrder } from '../shared/types';

describe('snapshot render indexes', () => {
  it('keeps offline household bed assignments while excluding offline players from rendering', () => {
    const sim=new Simulation(), awake=sim.addPlayer('awake','Awake','male'), offline=sim.addPlayer('offline','Offline','female');
    offline.online=false;
    const props=sim.state.furniture.playerhome, residents=[...Object.values(sim.state.npcs),awake,offline];
    const bed=assignedBed(awake,props,residents)!;
    Object.assign(awake,{zone:awake.home,activity:'Sleeping',...bedFoot(bed)});
    const index=new RenderState(sim.state);
    expect(index.actors).toContain(offline);
    expect(index.byZone.get(awake.home)).not.toContain(offline);
    expect(index.beds.get(awake.id)?.id).toBe(bed.id);
    Object.assign(awake,{activity:'Walking'});
    expect(new RenderState(sim.state).beds.has(awake.id)).toBe(false);
  });

  it('uses the current order and furniture after completion or a new snapshot', () => {
    const sim=new Simulation(), player=sim.addPlayer('guest','Guest','male');
    const history={id:'old',customerId:player.id,seatId:'seat',tableId:'table',item:'poha',price:25,mealSlot:0,status:'completed',createdAt:0,updatedAt:0} as DineInOrder;
    const active={...history,id:'meal',status:'serving',waiterId:'sunita'} as DineInOrder;
    sim.state.dineInOrders=[history,active];
    const index=new RenderState(sim.state);
    expect(index.dining.get(player.id)).toBe(active);
    expect(index.meals).toEqual([active]);
    active.status='completed';
    sim.state.furniture.cafe.push({id:'preview',kind:'table',name:'New table',x:2,y:3});
    const next=new RenderState(sim.state);
    expect(next.dining.has(player.id)).toBe(false); expect(next.meals).toEqual([]);
    expect(next.props.get('cafe')?.get('preview')).toMatchObject({x:2,y:3});
  });

  it('chooses the same treatment bed and clears it after discharge', () => {
    const sim=new Simulation(), patient=sim.addPlayer('patient','Patient','female');
    const beds=sim.state.furniture.hospital.filter(prop=>prop.kind==='medical'), bed=beds[1];
    Object.assign(patient,{zone:'hospital',x:bed.x+(bed.w||1)/2,y:bed.y+(bed.h||1)+.7,hospitalUntil:sim.state.minutes+60});
    expect(new RenderState(sim.state).treatmentBeds.get(patient.id)).toBe(bed);
    patient.hospitalUntil=0;
    expect(new RenderState(sim.state).treatmentBeds.has(patient.id)).toBe(false);
  });

  it('includes speech outside the screen edge and rejects distant characters', () => {
    const view={x:100,y:200,width:640,height:400};
    expect(inRenderView({x:40,y:180},view)).toBe(true);
    expect(inRenderView({x:868,y:728},view)).toBe(true);
    expect(inRenderView({x:900,y:400},view)).toBe(false);
    expect(inRenderView({x:300,y:1000},view)).toBe(false);
  });
});
