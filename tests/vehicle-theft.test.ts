import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { migrateParking, rememberParkedVehicle } from '../shared/parking';
import { hasVehiclePermission, shouldNpcStealVehicle } from '../shared/vehicle-theft';
import { freshNeeds } from '../shared/world';

function fixture() {
  const sim = new Simulation();
  const player = sim.addPlayer('p1', 'Aviral', 'male');
  sim.state.minutes = 600; sim.state.eventsEnabled = false;
  const owner = sim.state.npcs.rahul;
  const car = sim.state.vehicles.find(v => v.ownerId === owner.id && !v.companyId)!;
  // Owner parked it in a proper spot and remembers exactly where.
  Object.assign(car, { x: 59, y: 21.8, zone: 'town', facing: 'up', fuel: 90, health: 95 });
  delete car.driver; delete car.parkingTarget; delete car.parking;
  rememberParkedVehicle(sim.state, car);
  Object.assign(owner, { zone: owner.home, x: 10, y: 10, needs: freshNeeds(), lastMeal: 1e9 });
  delete owner.vehicle;
  Object.assign(player, { zone: 'town', x: car.x + 1, y: car.y, needs: freshNeeds(), cash: 5000, rentDue: 1e9 });
  delete player.vehicle;
  for (const n of Object.values(sim.state.npcs)) n.lastMeal = 1e9;
  return { sim, player, owner, car };
}

describe('vehicle theft + parked persistence', () => {
  it('stolen vehicle parked on grass persists exactly there; owner does not silently retrieve it', () => {
    const { sim, player, owner, car } = fixture();
    const ownerMemory = { ...owner.parkedVehicle! };
    const reply = sim.command(player.id, { type: 'vehicle', vehicleId: car.id });
    expect(reply).toMatch(/bina permission|report karega/);
    expect(sim.state.vehicleTheftCases?.[0]).toMatchObject({ vehicleId: car.id, ownerId: owner.id, thiefId: player.id, status: 'undiscovered' });
    // Drive it to the Aangan grass and park there (screenshot case).
    Object.assign(car, { x: 66, y: 58, facing: 'down' });
    Object.assign(player, { x: 66, y: 58 });
    expect(sim.command(player.id, { type: 'vehicle', vehicleId: car.id })).toMatch(/parked/i);
    expect(car.parking).toMatchObject({ x: 66, y: 58, manual: true, parkedBy: player.id });
    // Owner memory still points at where the owner left it.
    expect(owner.parkedVehicle).toMatchObject(ownerMemory);
    // Owner out in town must not collect/move it; migration must not move it.
    Object.assign(owner, { zone: 'town', x: 60, y: 58 });
    for (let i = 0; i < 20; i++) sim.tick(0.25);
    expect(car).toMatchObject({ x: 66, y: 58 });
    migrateParking(sim.state);
    expect(car).toMatchObject({ x: 66, y: 58 });
    // Save/reload: still exactly there, player can re-enter.
    const reloaded = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    const restored = reloaded.state.vehicles.find(v => v.id === car.id)!;
    expect(restored).toMatchObject({ x: 66, y: 58, parking: { manual: true, parkedBy: player.id } });
    const rp = reloaded.state.players[player.id];
    Object.assign(rp, { zone: 'town', x: 67, y: 58 }); delete rp.vehicle;
    expect(reloaded.command(player.id, { type: 'vehicle', vehicleId: car.id })).toMatch(/Driving/);
    expect(restored.driver).toBe(player.id);
  });

  it('owner discovers missing vehicle, walks to police station, report gives wanted stars + pursuit', () => {
    const { sim, player, owner, car } = fixture();
    sim.command(player.id, { type: 'vehicle', vehicleId: car.id });
    Object.assign(car, { x: 66, y: 58 }); Object.assign(player, { x: 66, y: 58 });
    sim.command(player.id, { type: 'vehicle', vehicleId: car.id }); // park stolen car
    expect(player.wanted).toBe(0);
    // Owner comes to where he parked it: gaadi gayab.
    Object.assign(owner, { zone: 'town', x: 59, y: 22.5, needs: freshNeeds() });
    sim.tick(0.25);
    const theftCase = sim.state.vehicleTheftCases![0];
    expect(theftCase.status).toBe('owner-reporting');
    // Owner heads to the station (visible trip), report not instant.
    for (let i = 0; i < 8; i++) sim.tick(0.25);
    expect(owner.activity).toMatch(/Reporting stolen vehicle|Filing vehicle theft/);
    expect(player.wanted).toBe(0);
    // Arrival at station + filing time registers the case.
    Object.assign(owner, { zone: 'police', x: 12, y: 8 });
    sim.state.minutes += 6;
    sim.tick(0.25);
    expect(theftCase.status).toBe('reported');
    expect(player.wanted).toBeGreaterThanOrEqual(2);
    expect(sim.state.incidents.some(i => i.crimeKind === 'vehicle theft' && i.suspectId === player.id && i.identified)).toBe(true);
    for (let i = 0; i < 12; i++) sim.tick(0.25);
    expect(sim.state.policeTeams?.some(t => t.suspectId === player.id && t.officerIds.length > 0)).toBe(true);
    // Arrest: fine + jail, vehicle recovered in place, owner memory updated.
    const cashBefore = player.cash;
    Object.assign(player, { zone: 'police', x: 12, y: 9 }); delete player.vehicle;
    expect(sim.command(player.id, { type: 'surrender' })).toMatch(/surrendered/i);
    expect(player.jailUntil).toBeGreaterThan(sim.state.minutes);
    expect(player.activeCourtCase?.charges).toContain('Vehicle Theft');
    expect(sim.command(player.id, { type: 'courtChoice', choice: 'guilty' })).toMatch(/Convicted/);
    expect(player.cash).toBeLessThan(cashBefore);
    expect(theftCase.status).toBe('recovered');
    expect(car).toMatchObject({ x: 66, y: 58 });
    expect(owner.parkedVehicle).toMatchObject({ vehicleId: car.id, x: 66, y: 58 });
    // Owner collects it: case returned.
    (sim as any).beginVehicleUse(owner, car);
    expect(theftCase.status).toBe('returned');
  });

  it('owner seeing the theft shouts and reports faster', () => {
    const { sim, player, owner, car } = fixture();
    Object.assign(owner, { zone: 'town', x: car.x + 3, y: car.y, facing: 'left', needs: freshNeeds() });
    sim.command(player.id, { type: 'vehicle', vehicleId: car.id });
    const theftCase = sim.state.vehicleTheftCases![0];
    expect(theftCase.status).toBe('owner-reporting');
    expect(theftCase.seenByOwner).toBe(true);
    expect(theftCase.reportAt! - theftCase.stolenAt).toBeLessThanOrEqual(2);
    expect(owner.speech?.text).toMatch(/Chor|gaadi/i);
  });

  it('family and borrowed permission are not theft', () => {
    const { sim, player, owner, car } = fixture();
    owner.householdId = 'home-1'; player.householdId = 'home-1';
    expect(hasVehiclePermission(sim.state, player, car)).toBe(true);
    expect(sim.command(player.id, { type: 'vehicle', vehicleId: car.id })).toMatch(/Driving/);
    expect(sim.state.vehicleTheftCases?.length || 0).toBe(0);
    sim.command(player.id, { type: 'vehicle', vehicleId: car.id }); // park
    delete player.householdId; delete owner.householdId;
    car.permission = { actorId: player.id, grantedBy: owner.id, until: sim.state.minutes + 1440 };
    Object.assign(player, { x: car.x + 1, y: car.y });
    expect(sim.command(player.id, { type: 'vehicle', vehicleId: car.id })).toMatch(/Driving/);
    expect(sim.state.vehicleTheftCases?.length || 0).toBe(0);
    car.permission.until = sim.state.minutes - 1; // expired permission = theft again
    expect(hasVehiclePermission(sim.state, player, car)).toBe(false);
  });

  it('NPC gang theft at night follows the same owner-report flow', () => {
    const { sim, owner, car } = fixture();
    sim.state.minutes = 1410; // 23:30
    const thief = Object.values(sim.state.npcs).find(n =>
      n.id !== owner.id && shouldNpcStealVehicle(sim.state, { ...n, gangResident: n.gangResident || { gang: 'malwa', duty: 'runner' } } as any, car));
    expect(thief).toBeTruthy();
    thief!.gangResident = thief!.gangResident || { gang: 'malwa', duty: 'runner' };
    Object.assign(thief!, { zone: 'town', x: car.x + 1, y: car.y, needs: freshNeeds(), wanted: 0 });
    delete thief!.vehicle; delete thief!.following;
    sim.tick(0.25);
    const theftCase = sim.state.vehicleTheftCases?.find(c => c.thiefId === thief!.id);
    expect(theftCase).toMatchObject({ vehicleId: car.id, ownerId: owner.id, status: 'undiscovered' });
    // Owner discovers + reports: NPC thief gets wanted stars.
    Object.assign(owner, { zone: 'town', x: theftCase!.lastParked.x, y: theftCase!.lastParked.y + 1 });
    sim.tick(0.25);
    expect(theftCase!.status).toBe('owner-reporting');
    Object.assign(owner, { zone: 'police', x: 12, y: 8 });
    sim.state.minutes += 6; sim.tick(0.25);
    expect(theftCase!.status).toBe('reported');
    expect(thief!.wanted).toBeGreaterThanOrEqual(2);
  });
});
