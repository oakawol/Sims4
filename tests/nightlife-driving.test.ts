import { expect, it } from 'vitest';
import { playerBills } from '../shared/bills';
import { clothingKey, uniformForRole } from '../shared/clothing';
import { Simulation } from '../shared/sim';
import { onShift } from '../shared/work';
import { workplaceStatus } from '../shared/workplace';

it('requires witnessed moving drink-driving, charges one saved traffic bill, and supports the five-day bartender career', () => {
  let sim = new Simulation();
  let player = sim.addPlayer('nightlife-driver', 'Evening resident', 'male');
  sim.state.eventsEnabled = false; sim.state.minutes = 1000;
  for (const actor of Object.values(sim.state.npcs)) actor.zone = actor.home;
  player.cash = 250; player.bank = 2000;
  Object.assign(player, { zone: 'town', x: 50, y: 58, intoxication: { level: 80, lastUpdatedAt: sim.state.minutes } });
  sim.state.vehicles.push({ id: 'nightlife-test-car', kind: 'sedan', name: 'Resident sedan', color: 0x758ea0,
    zone: 'town', x: 50, y: 58, facing: 'right', fuel: 100, health: 100, ownerId: player.id });
  expect(sim.command(player.id, { type: 'vehicle', vehicleId: 'nightlife-test-car' })).toContain('Driving');
  sim.tick(.1);
  expect(player.wanted).toBe(0); // Sitting in a parked car is not an offence.
  sim.command(player.id, { type: 'move', dx: 1, dy: 0 }); sim.tick(.1);
  expect(player.x).toBeGreaterThan(50);
  expect(player.wanted).toBe(0); // No omniscient police identification.
  expect(sim.state.incidents.filter(incident => incident.crimeKind === 'drink-driving')).toHaveLength(0);

  const officer = Object.values(sim.state.npcs).find(actor => actor.job === 'Police officer' && onShift(actor, sim.state.minutes))!;
  Object.assign(officer, { zone: 'town', x: player.x, y: player.y + 4, facing: 'up' });
  sim.command(player.id, { type: 'move', dx: 1, dy: 0 }); sim.tick(.1);
  expect(player.wanted).toBeGreaterThan(0);
  const cases = sim.state.incidents.filter(incident => incident.crimeKind === 'drink-driving');
  expect(cases).toHaveLength(1); expect(cases[0].identified).toBe(true);
  expect(player.crimeMemory?.find(record => record.kind === 'drink-driving')?.witnessIds).toContain(officer.id);
  sim.command(player.id, { type: 'move', dx: 1, dy: 0 }); sim.tick(.1);
  expect(sim.state.incidents.filter(incident => incident.crimeKind === 'drink-driving')).toHaveLength(1);

  player.zone = 'police';
  const arrestedAt = sim.state.minutes;
  expect(sim.command(player.id, { type: 'surrender' })).toContain('surrendered');
  expect(player.jailUntil - arrestedAt).toBe(720);
  expect(player.cash).toBe(0); expect(player.debt).toBe(750);
  expect(player.vehicle).toBeUndefined();
  const car = sim.state.vehicles.find(vehicle => vehicle.id === 'nightlife-test-car')!;
  expect(car.driver).toBeUndefined(); expect(car.zone).toBe('town');
  const fine = playerBills(sim.state, player).find(bill => bill.category === 'traffic_fine')!;
  expect(fine).toMatchObject({ amount: 1000, paidAmount: 250, outstanding: 750, status: 'unpaid', debtBacked: true });
  expect(sim.state.ledger.filter(entry => entry.actor === player.id && entry.reason === 'Court fine')).toHaveLength(0);

  const paidLedger = sim.state.ledger.filter(entry => entry.actor === player.id);
  sim = new Simulation(JSON.parse(JSON.stringify(sim.state))); player = sim.state.players[player.id];
  expect(player.bills?.filter(bill => bill.category === 'traffic_fine')).toHaveLength(1);
  expect(sim.state.ledger.filter(entry => entry.actor === player.id)).toEqual(paidLedger);
  expect(sim.command(player.id, { type: 'payBill', billId: fine.id, source: 'bank' })).toContain('Paid ₹750');
  expect(player.bank).toBe(1250); expect(player.debt).toBe(0);
  expect(player.bills?.find(bill => bill.id === fine.id)).toMatchObject({ paidAmount: 1000, outstanding: 0, status: 'paid' });
  sim.command(player.id, { type: 'payBill', billId: fine.id, source: 'bank' });
  expect(player.bank).toBe(1250);

  // A new intoxication episode after release carries the repeat-offence sentence and bill.
  sim.state.minutes = player.jailUntil; sim.tick(.1);
  expect(player.jailUntil).toBe(0); expect(player.dui?.episode).toBeUndefined();
  for (const actor of Object.values(sim.state.npcs)) actor.zone = actor.home;
  Object.assign(player, { zone: 'town', x: 50, y: 58, intoxication: { level: 80, lastUpdatedAt: sim.state.minutes } });
  const repeatCar = sim.state.vehicles.find(vehicle => vehicle.id === 'nightlife-test-car')!;
  Object.assign(repeatCar, { zone: 'town', x: 50, y: 58 });
  const repeatOfficer = Object.values(sim.state.npcs).find(actor => actor.job === 'Police officer' && onShift(actor, sim.state.minutes))!;
  Object.assign(repeatOfficer, { zone: 'town', x: 50, y: 62, facing: 'up' });
  expect(sim.command(player.id, { type: 'vehicle', vehicleId: repeatCar.id })).toContain('Driving');
  sim.command(player.id, { type: 'move', dx: 1, dy: 0 }); sim.tick(.1);
  expect(sim.state.incidents.filter(incident => incident.crimeKind === 'drink-driving')).toHaveLength(2);
  player.zone = 'police'; const repeatArrestedAt = sim.state.minutes;
  expect(sim.command(player.id, { type: 'surrender' })).toContain('surrendered');
  expect(player.jailUntil - repeatArrestedAt).toBe(1440);expect(player.dui?.offences).toBe(2);
  expect(playerBills(sim.state, player).filter(bill => bill.category === 'traffic_fine')).toHaveLength(2);
  expect(playerBills(sim.state, player).find(bill => bill.amount === 2000)).toMatchObject({outstanding:2000,status:'unpaid',debtBacked:true});
  const repeatCustody = player.jailUntil;
  sim = new Simulation(JSON.parse(JSON.stringify(sim.state))); player = sim.state.players[player.id];
  expect(player.jailUntil).toBe(repeatCustody);expect(player.debt).toBe(2000);expect(player.bank).toBe(1250);
  expect(player.bills?.filter(bill => bill.category === 'traffic_fine')).toHaveLength(2);

  const workerSim = new Simulation();
  workerSim.state.minutes = 960; workerSim.state.eventsEnabled = false;
  const worker = workerSim.addPlayer('bartender-test', 'Bar worker', 'female');
  expect(workerSim.command(worker.id, { type: 'job', role: 'bartender' })).toContain('Hired as Bartender');
  expect(worker).toMatchObject({ workplace: 'bar', shift: [960, 1440], workdays: 5, salary: 1080 });
  const uniform = uniformForRole('bartender')!; worker.inventory[clothingKey(uniform.id)] = 1;
  const counter = workerSim.state.furniture.bar.find(prop => prop.kind === 'counter')!;
  Object.assign(worker, { zone: 'bar', x: counter.x + 2, y: counter.y + (counter.h || 1) + .8 });
  expect(workplaceStatus(worker, workerSim.state).ready).toBe(true);
  const cash = worker.cash;
  expect(workerSim.command(worker.id, { type: 'work' })).toContain('Task started');
  workerSim.tick(13);
  expect(worker.cash).toBeGreaterThan(cash); expect(worker.workCount).toBe(1);
  expect(worker.outfitId).toBe(uniform.id);
  expect(workerSim.state.workEmails?.some(email => email.playerId === worker.id && email.kind === 'welcome')).toBe(true);
  workerSim.state.minutes = 5 * 1440 + 1000;
  expect(onShift(worker, workerSim.state.minutes)).toBe(false);
  expect(workplaceStatus(worker, workerSim.state).ready).toBe(false);
});
