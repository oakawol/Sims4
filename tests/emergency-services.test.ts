import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building, freshNeeds } from '../shared/world';
import { chooseParkingSpot } from '../shared/parking';
import { closestOnRoad, isRoadPoint } from '../shared/pathfinding';

function fixture() {
  const sim = new Simulation(), player = sim.addPlayer('caller', 'Caller', 'female');
  sim.state.minutes = 600; sim.state.eventsEnabled = false;
  Object.assign(player, { zone: 'town', x: 50, y: 58, rentDue: 1e9, needs: freshNeeds() });
  for (const n of Object.values(sim.state.npcs)) n.lastMeal = 1e9;
  return { sim, player };
}

describe('emergency contacts and physical dispatch', () => {
  it('upgrades an existing automatic stable-injury call to hospital transport without another crew or cooldown', () => {
    const {sim,player}=fixture();
    (sim as any).injure(player,40,'accident');
    const incident=sim.state.incidents.find(i=>i.actorId===player.id)!;
    expect(incident.hospitalTransport).not.toBe(true);
    expect(sim.command(player.id,{type:'emergencyCall',service:'ambulance'})).toMatch(/respond|queue|dispatch/i);
    expect(incident.hospitalTransport).toBe(true);
    expect(sim.state.emergencyCalls).toHaveLength(1);
    const restored=new Simulation(structuredClone(sim.state));
    expect(restored.state.incidents.find(i=>i.id===incident.id)?.hospitalTransport).toBe(true);
  });

  it('carries a stable caller into a real ambulance, survives reload and drives to hospital before billing once', () => {
    let {sim,player}=fixture();player.needs.health=60;
    sim.state.gangs!.nextClashAt=1e9;
    sim.command(player.id,{type:'emergencyCall',service:'ambulance'});
    (sim as any).incidents(.25);
    let incident=sim.state.incidents.find(i=>i.actorId===player.id)!;
    let medic=sim.state.npcs[incident.responderId!],van=sim.state.vehicles.find(v=>v.id===incident.vehicleId)!;
    const hospital=building('hospital')!;
    // Arrange physical arrival; the complete drive and hospital escort run through normal ticks.
    Object.assign(van,{zone:'town',x:50,y:58});delete van.driver;
    Object.assign(medic,{zone:'town',x:51,y:58});delete medic.vehicle;
    incident.status='arrived';incident.progress=0;
    (sim as any).incidents(7);
    expect(incident.status).toBe('returning');
    expect(player.medicalIncidentId).toBe(incident.id);
    const held={zone:player.zone,x:player.x,y:player.y};
    for(const command of [{type:'move',dx:1,dy:0},{type:'enter',buildingId:'cafe'},{type:'vehicle'},{type:'taxiStop'}]){
      sim.command(player.id,command);expect(player).toMatchObject(held);
    }
    (sim as any).incidents(.25);
    expect(incident.status).toBe('transporting');expect(player.ridingVehicleId).toBe(van.id);
    const cash=player.cash;
    sim=new Simulation(structuredClone(sim.state));player=sim.state.players[player.id];
    incident=sim.state.incidents.find(i=>i.id===incident.id)!;
    medic=sim.state.npcs[incident.responderId!];van=sim.state.vehicles.find(v=>v.id===incident.vehicleId)!;
    sim.state.npcs={ [medic.id]:medic,neha:sim.state.npcs.neha };
    expect(player.ridingVehicleId).toBe(van.id);expect(player.medicalIncidentId).toBe(incident.id);
    const stages=new Set<string>(),origin={x:van.x,y:van.y};
    for(let tick=0;tick<1600&&incident.status!=='treated';tick++){
      sim.tick(.25);stages.add(incident.status);
      expect(van.zone).toBe('town');
      if(incident.status==='transporting'){
        expect(player.zone).toBe('town');expect(player.ridingVehicleId).toBe(van.id);
        expect(Math.hypot(player.x-van.x,player.y-van.y)).toBeLessThan(.1);
        expect(player.cash).toBe(cash);
      }
      if(incident.status==='escorting')expect(player.ridingVehicleId).toBeUndefined();
    }
    expect(Math.hypot(van.x-origin.x,van.y-origin.y)).toBeGreaterThan(2);
    expect(stages.has('escorting')).toBe(true);expect(incident.status).toBe('treated');
    expect(player.zone).toBe('hospital');expect(player.hospitalUntil).toBeGreaterThan(sim.state.minutes);
    expect(player.ridingVehicleId).toBeUndefined();expect(player.medicalIncidentId).toBeUndefined();
    expect(Math.hypot(van.x-hospital.door.x,van.y-hospital.door.y)).toBeLessThan(6);
    expect(player.cash).toBe(cash-250);
    const restored=new Simulation(structuredClone(sim.state));restored.tick(.25);
    expect(restored.state.ledger.filter(r=>r.actor===player.id&&r.reason==='Emergency ambulance and treatment')).toHaveLength(1);
  });

  it('deduplicates before cooldown, retains cooldown after reload, and allows low-health callers riding vehicles', () => {
    const { sim, player } = fixture(); player.needs.health = 20;
    const vehicle = sim.state.vehicles.find(v => v.kind === 'scooter')!;
    player.vehicle = vehicle.id; vehicle.driver = player.id;
    Object.assign(vehicle, { zone: player.zone, x: player.x, y: player.y });
    expect(sim.command(player.id, { type: 'emergencyCall', service: 'ambulance' })).toMatch(/dispatch|queue|respond/i);
    expect(sim.state.emergencyCalls).toHaveLength(1);
    const cooldown = player.emergencyCooldowns?.ambulance;
    expect(cooldown).toBeGreaterThanOrEqual(sim.state.minutes + 30);
    expect(sim.command(player.id, { type: 'emergencyCall', service: 'ambulance' })).toMatch(/already|respond/i);
    expect(sim.state.emergencyCalls).toHaveLength(1);
    expect(player.emergencyCooldowns?.ambulance).toBe(cooldown);
    const saved = new Simulation(structuredClone(sim.state));
    expect(saved.state.players[player.id].emergencyCooldowns?.ambulance).toBe(cooldown);
    expect(saved.command(player.id, { type: 'emergencyCall', service: 'ambulance' })).toMatch(/already|respond/i);
    expect(saved.state.emergencyCalls).toHaveLength(1);
  });

  it('rejects unseen and distant selected people and reports care in progress without another dispatch', () => {
    const { sim, player } = fixture(), target = sim.state.npcs.rahul;
    Object.assign(target, { zone: 'office', x: player.x, y: player.y });
    expect(sim.command(player.id, { type: 'emergencyCall', service: 'ambulance', targetId: target.id })).toMatch(/near|sight|zone|see/i);
    expect(sim.state.emergencyCalls || []).toHaveLength(0);
    Object.assign(target, { zone: 'town', x: player.x + 20, y: player.y });
    expect(sim.command(player.id, { type: 'emergencyCall', service: 'ambulance', targetId: target.id })).toMatch(/near|12|reach|see/i);
    player.hospitalUntil = sim.state.minutes + 60;
    expect(sim.command(player.id, { type: 'emergencyCall', service: 'ambulance' })).toMatch(/hospital|care|treatment/i);
    expect(sim.state.emergencyCalls || []).toHaveLength(0);
  });

  it('police reports create investigations without assigning guilt or wanted stars', () => {
    const { sim, player } = fixture();
    const target = sim.state.npcs.rahul;
    Object.assign(target, { zone: player.zone, x: player.x + 2, y: player.y });
    expect(sim.command(player.id, { type: 'emergencyCall', service: 'police', targetId: target.id })).toMatch(/dispatch|queue|respond/i);
    expect(sim.state.emergencyCalls).toHaveLength(1);
    expect(target.wanted || 0).toBe(0); expect(player.wanted || 0).toBe(0);
    expect(sim.state.incidents.some(i => i.kind === 'crime' && !i.identified)).toBe(true);
  });

  it('scales one pursuit team with wanted stars and retains arrest-first behavior', () => {
    const { sim, player } = fixture();
    const officers = Object.values(sim.state.npcs).filter(n => n.job === 'Police officer');
    officers.forEach((n, index) => Object.assign(n, { zone: 'town', x: 42 + index * .15, y: 58,
      npcRoster: Array.from({ length: 7 }, () => [0, 1440]), needs: freshNeeds() }));
    player.crimeMemory = [{ id: 'known-warrant', kind: 'robbery', at: 590, identified: true, witnessIds: [officers[0].id], wantedPoints: 1 }];
    sim.state.incidents.push({ id: 'warrant-case', kind: 'crime', zone: 'town', x: 50, y: 58, suspectId: player.id,
      identified: true, crimeMemoryId: 'known-warrant', crimeKind: 'robbery', status: 'pursuit', progress: 0, at: 590 });
    for (const [stars, desired] of [[1, 1], [3, 2], [4, 4], [5, 6]]) {
      player.wanted = stars; (sim as any).incidents(.25);
      const teams = sim.state.policeTeams!.filter(t => t.suspectId === player.id);
      expect(teams).toHaveLength(1); expect(teams[0].desiredOfficers).toBe(desired);
      expect(new Set(teams[0].officerIds).size).toBe(teams[0].officerIds.length);
      expect(teams[0].officerIds.length).toBeLessThanOrEqual(desired);
      expect(teams[0].vehicleIds.length).toBeLessThanOrEqual(stars >= 5 ? 3 : stars >= 4 ? 2 : 1);
      expect(teams[0].armedAggression || false).toBe(false);
    }
    expect(player.needs.health).toBe(100);
  });

  it('assigns distinct crews and ambulances and treats stable casualties only after five physical minutes', () => {
    const { sim } = fixture(), patients = [sim.state.npcs.rahul, sim.state.npcs.sunita];
    patients.forEach((a, index) => {
      Object.assign(a, { zone: 'town', x: 50 + index * 4, y: 58, needs: freshNeeds(), engagedUntil: 1e9 });
      (sim as any).injure(a, 40, 'combat');
    });
    (sim as any).incidents(.25);
    const cases = patients.map(a => sim.state.incidents.find(i => i.kind === 'injury' && i.actorId === a.id)!);
    expect(cases.every(Boolean)).toBe(true);
    expect(new Set(cases.map(i => i.responderId)).size).toBe(2);
    expect(cases.every(i => !!i.responderId && !!i.vehicleId)).toBe(true);
    expect(new Set(cases.map(i => i.vehicleId)).size).toBe(2);
    const incident = cases[0], patient = patients[0], medic = sim.state.npcs[incident.responderId!], cash = patient.cash;
    Object.assign(medic, { zone: 'town', x: 90, y: 58 });
    incident.status = 'arrived'; (sim as any).incidents(6);
    expect(patient.needs.health).toBe(60); expect(incident.progress).toBe(0);
    Object.assign(medic, { zone: patient.zone, x: patient.x + 1, y: patient.y }); delete medic.vehicle;
    (sim as any).incidents(1); (sim as any).incidents(3);
    expect(patient.needs.health).toBe(60);
    (sim as any).incidents(1);
    expect(patient.needs.health).toBeGreaterThanOrEqual(80); expect(patient.cash).toBe(cash);
    expect(sim.state.ledger.filter(r => r.actor === patient.id && /ambulance|treatment/i.test(r.reason))).toHaveLength(0);
    // The second patient deteriorates while their original ambulance is coming.
    const critical = patients[1], trip = cases[1], crew = sim.state.npcs[trip.responderId!];
    (sim as any).injure(critical, 40, 'crash');
    expect(sim.state.incidents.filter(i => i.kind === 'injury' && i.actorId === critical.id)).toHaveLength(1);
    trip.status = 'arrived'; trip.progress = 0;
    Object.assign(crew, { zone: 'town', x: critical.x + 1, y: critical.y }); delete crew.vehicle;
    critical.x += 8; (sim as any).incidents(7);
    expect(trip.status).toBe('responding'); expect(trip.x).toBe(critical.x); expect(trip.progress).toBe(0);
    Object.assign(crew, { zone: critical.zone, x: critical.x + 1, y: critical.y }); trip.status = 'arrived';
    (sim as any).incidents(7); expect(trip.status).toBe('returning');
    Object.assign(crew, { zone: 'hospital', x: 10, y: 9 }); trip.status = 'escorting';
    critical.cash = 70; const debt = critical.debt || 0;
    const criticalCash = critical.cash; (sim as any).incidents(.25);
    expect(trip.status).toBe('treated'); expect(critical.cash).toBe(0); expect(critical.debt).toBe(debt + 250 - criticalCash);
    const restored = new Simulation(structuredClone(sim.state)); (restored as any).incidents(.25);
    expect(restored.state.npcs[critical.id].cash).toBe(0); expect(restored.state.npcs[critical.id].debt).toBe(debt + 250 - criticalCash);
    expect(restored.state.ledger.filter(r => r.actor === critical.id && r.reason === 'Emergency ambulance and treatment')).toHaveLength(1);
  });

  it('clears ambulance passenger locks and recollects at the current location when the crew becomes incapacitated',()=>{
    const {sim,player}=fixture();player.needs.health=60;
    sim.command(player.id,{type:'emergencyCall',service:'ambulance'});(sim as any).incidents(.25);
    const incident=sim.state.incidents.find(i=>i.actorId===player.id)!;
    const medic=sim.state.npcs[incident.responderId!],van=sim.state.vehicles.find(v=>v.id===incident.vehicleId)!;
    Object.assign(van,{zone:'town',x:75,y:58,driver:medic.id});
    Object.assign(medic,{zone:'town',x:75,y:58,vehicle:van.id});
    Object.assign(player,{zone:'town',x:75,y:58,ridingVehicleId:van.id,medicalIncidentId:incident.id});
    incident.status='transporting';medic.needs.health=5;
    (sim as any).incidents(.25);
    expect(incident.responderId).not.toBe(medic.id);
    expect(player.ridingVehicleId).toBeUndefined();expect(player.medicalIncidentId).toBeUndefined();
    expect(player).toMatchObject({zone:'town',x:75,y:58});
    expect(incident).toMatchObject({zone:player.zone,x:player.x,y:player.y});
    expect(player.hospitalUntil).toBe(0);
  });

  it('refunds a reserved taxi once before the medic takes custody',()=>{
    const {sim,player}=fixture(),funds=player.cash+player.bank;
    expect(sim.command(player.id,{type:'bookTaxi',destinationId:'office'})).toContain('Taxi booked');
    const ride=sim.state.taxiRides![0];expect(player.cash+player.bank).toBeLessThan(funds);
    player.needs.health=60;sim.command(player.id,{type:'emergencyCall',service:'ambulance'});
    (sim as any).incidents(.25);
    const incident=sim.state.incidents.find(i=>i.actorId===player.id)!;
    const medic=sim.state.npcs[incident.responderId!];
    Object.assign(medic,{zone:player.zone,x:player.x+1,y:player.y});delete medic.vehicle;
    incident.status='arrived';(sim as any).incidents(7);
    expect(ride.stage).toBe('failed');expect(ride.refundedAt).toBeDefined();
    expect(player.cash+player.bank).toBe(funds);expect(player.taxiRideId).toBeUndefined();
    expect(player.medicalIncidentId).toBe(incident.id);
    const saved=new Simulation(structuredClone(sim.state));(saved as any).incidents(.25);
    expect(saved.state.players[player.id].cash+saved.state.players[player.id].bank).toBe(funds);
  });

  it('releases saved passenger locks if the assigned ambulance was removed',()=>{
    const {sim,player}=fixture();player.needs.health=60;
    sim.command(player.id,{type:'emergencyCall',service:'ambulance'});(sim as any).incidents(.25);
    const incident=sim.state.incidents.find(i=>i.actorId===player.id)!,vanId=incident.vehicleId!;
    Object.assign(player,{medicalIncidentId:incident.id,ridingVehicleId:vanId});
    incident.status='transporting';sim.state.vehicles=sim.state.vehicles.filter(v=>v.id!==vanId);
    const restored=new Simulation(structuredClone(sim.state)),patient=restored.state.players[player.id];
    expect(patient.ridingVehicleId).toBeUndefined();
    (restored as any).incidents(.25);
    expect(patient.ridingVehicleId).toBeUndefined();expect(patient.medicalIncidentId).toBeUndefined();
    expect(restored.state.incidents.find(i=>i.id===incident.id)?.vehicleId).not.toBe(vanId);
  });

  it('dispatches from the real crew and van positions and completes pickup and admission through normal ticks',()=>{
    const {sim,player}=fixture();player.needs.health=60;sim.state.gangs!.nextClashAt=1e9;
    const medic=sim.state.npcs.simran;
    Object.assign(medic,{needs:freshNeeds(),lastMeal:1e9,npcRoster:Array.from({length:7},()=>[0,1440])});
    sim.state.npcs={[medic.id]:medic};
    sim.command(player.id,{type:'emergencyCall',service:'ambulance'});
    const incident=sim.state.incidents.find(i=>i.actorId===player.id)!;
    const stages=new Set<string>();let pickupVanMoved=false,aboard=false;
    const starts=new Map(sim.state.vehicles.map(v=>[v.id,{x:v.x,y:v.y}]));
    for(let count=0;count<3000&&incident.status!=='treated';count++){
      sim.tick(.25);stages.add(incident.status);
      const van=sim.state.vehicles.find(v=>v.id===incident.vehicleId);
      if(van&&!aboard&&Math.hypot(van.x-starts.get(van.id)!.x,van.y-starts.get(van.id)!.y)>2)pickupVanMoved=true;
      if(player.ridingVehicleId){aboard=true;expect(player.ridingVehicleId).toBe(van?.id);}
    }
    expect(pickupVanMoved).toBe(true);expect(aboard).toBe(true);
    expect(stages.has('responding')).toBe(true);expect(stages.has('returning')).toBe(true);
    expect(stages.has('escorting')).toBe(true);expect(incident.status).toBe('treated');
    expect(player.zone).toBe('hospital');expect(player.medicalIncidentId).toBeUndefined();
  });

  it('stops the ambulance at the nearest accessible point instead of a distant bay', () => {
    const { sim } = fixture();
    sim.state.gangs!.nextClashAt = 1e9;
    const patient = sim.state.npcs.rahul;
    Object.assign(patient, { zone: 'town', x: 125, y: 27, needs: freshNeeds(), engagedUntil: 1e9 });
    patient.needs.health = 60;
    const medic = sim.state.npcs.simran;
    Object.assign(medic, { needs: freshNeeds(), lastMeal: 1e9, npcRoster: Array.from({ length: 7 }, () => [0, 1440]) });
    sim.state.npcs = { [medic.id]: medic, [patient.id]: patient };
    (sim as any).injure(patient, 40, 'test');
    const incident = sim.state.incidents.find(i => i.kind === 'injury' && i.actorId === patient.id)!;
    for (let k = 0; k < 200 && !incident.vehicleId; k++) sim.tick(0.25);
    const van = sim.state.vehicles.find(v => v.id === incident.vehicleId)!;

    let stopDistance = Infinity;
    let stopOnRoad = false;
    let stopTarget = { x: patient.x, y: patient.y };
    let recorded = false;
    for (let tick = 0; tick < 2400; tick++) {
      sim.tick(0.25);
      if (!recorded && ['arrived', 'loading', 'firstaid'].includes(incident.status)) {
        stopTarget = { x: incident.x, y: incident.y };
        stopDistance = Math.hypot(van.x - stopTarget.x, van.y - stopTarget.y);
        stopOnRoad = isRoadPoint(van);
        recorded = true;
      }
      if (incident.status === 'treated') break;
    }
    expect(incident.status).toBe('treated');
    expect(recorded).toBe(true);
    expect(stopOnRoad).toBe(true);
    const nearestRoad = closestOnRoad(stopTarget)!;
    const nearestBay = chooseParkingSpot(sim.state, stopTarget, van.id)!;
    expect(Math.hypot(nearestRoad.x - stopTarget.x, nearestRoad.y - stopTarget.y))
      .toBeLessThan(Math.hypot(nearestBay.x - stopTarget.x, nearestBay.y - stopTarget.y));
    expect(stopDistance).toBeLessThanOrEqual(Math.hypot(nearestRoad.x - stopTarget.x, nearestRoad.y - stopTarget.y) + 3);
    expect(stopDistance).toBeLessThan(Math.hypot(nearestBay.x - stopTarget.x, nearestBay.y - stopTarget.y) - 5);
  });
});
