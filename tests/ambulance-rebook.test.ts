import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { freshNeeds } from '../shared/world';

function fixture(zone='town',x=50,y=58){
  const sim=new Simulation(),player=sim.addPlayer('caller','Caller','male');
  sim.state.minutes=600;sim.state.eventsEnabled=false;
  Object.assign(player,{zone,x,y,rentDue:1e9,needs:freshNeeds()});
  player.needs.health=29;
  for(const n of Object.values(sim.state.npcs))n.lastMeal=1e9;
  return {sim,player};
}
describe('108 rebook after ambulance leaves without pickup',()=>{
  it('stale treated call + cooldown does not block rebooking injured player',()=>{
    const {sim,player}=fixture();
    // First ambulance came, treated/left, call still marked responding, cooldown active.
    sim.state.incidents.push({id:'old-inc',kind:'injury',zone:player.zone,x:player.x,y:player.y,actorId:player.id,status:'treated',identified:false,progress:0,at:590} as any);
    sim.state.emergencyCalls=[{id:'old-call',callerId:player.id,service:'ambulance',actorId:player.id,zone:player.zone,point:{x:player.x,y:player.y},at:590,status:'responding',incidentId:'old-inc',severity:71} as any];
    player.emergencyCooldowns={ambulance:sim.state.minutes+30};
    const msg=sim.command(player.id,{type:'emergencyCall',service:'ambulance'});
    expect(msg).toMatch(/dispatch|queue/i);
    expect(sim.state.emergencyCalls.find(c=>c.id==='old-call')!.status).toBe('resolved');
    const active=sim.state.emergencyCalls.filter(c=>c.status!=='resolved');
    expect(active).toHaveLength(1);
    const inc=sim.state.incidents.find(i=>i.id===active[0].incidentId)!;
    expect(inc.hospitalTransport).toBe(true);
    expect(inc.actorId).toBe(player.id);
  });
  it('cooldown alone never blocks an injured patient, healthy still refused',()=>{
    const {sim,player}=fixture();
    player.emergencyCooldowns={ambulance:sim.state.minutes+30};
    expect(sim.command(player.id,{type:'emergencyCall',service:'ambulance'})).toMatch(/dispatch|queue/i);
    const f2=fixture();f2.player.needs.health=95;f2.player.emergencyCooldowns={ambulance:f2.sim.state.minutes+30};
    expect(f2.sim.command(f2.player.id,{type:'emergencyCall',service:'ambulance'})).toMatch(/No medical/i);
    expect(f2.sim.state.emergencyCalls||[]).toHaveLength(0);
  });
  it('injured player inside Malwa gang base gets picked up to ambulance',()=>{
    const room=Object.values(new Simulation().state.npcs).find(n=>n.gangResident?.gang==='malwa')?.zone||'malwa_underground';
    const {sim,player}=fixture(room,10,10);
    player.needs.health=20;
    expect(sim.command(player.id,{type:'emergencyCall',service:'ambulance'})).toMatch(/dispatch|queue|respond/i);
    (sim as any).incidents(.25);
    const inc=sim.state.incidents.find(i=>i.actorId===player.id&&i.status!=='treated')!;
    expect(inc).toBeTruthy();expect(inc.hospitalTransport).toBe(true);
    const medic=sim.state.npcs[inc.responderId!],van=sim.state.vehicles.find(v=>v.id===inc.vehicleId)!;
    expect(medic).toBeTruthy();expect(van.kind).toBe('ambulance');
    // Medic reaches patient inside base; loading then carry-out to van.
    Object.assign(medic,{zone:player.zone,x:player.x+1,y:player.y});delete medic.vehicle;
    Object.assign(van,{zone:'town',x:50,y:58});delete van.driver;
    inc.status='arrived';inc.progress=0;
    (sim as any).incidents(7);
    expect(inc.status).toBe('returning');
    expect(player.medicalIncidentId).toBe(inc.id);
    Object.assign(medic,{zone:'town',x:van.x+1,y:van.y});
    (sim as any).incidents(.25);
    expect(inc.status).toBe('transporting');
    expect(player.ridingVehicleId).toBe(van.id);
  });
});
