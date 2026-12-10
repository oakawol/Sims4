import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';
import { activePatelRepair, customerPatelRepair, PATEL_REPAIR_MINUTES } from '../shared/patel-repair';

function setup(minutes = 600) {
  const s = new Simulation();
  s.state.minutes = minutes; // 10:00 — Manoj (06:00-14:00) duty par hai
  s.addPlayer('p', 'Tester', 'male');
  const player = s.state.players.p;
  const door = building('garage')!.door;
  const vehicle = s.state.vehicles.find(v => v.kind === 'scooter') || s.state.vehicles[0];
  Object.assign(vehicle, { zone: 'town', x: door.x, y: door.y + 2, health: 40, fuel: 80 });
  delete vehicle.driver; delete vehicle.companyId;
  Object.assign(player, { zone: 'town', x: vehicle.x, y: vehicle.y, vehicle: vehicle.id, cash: 5000, bank: 0 });
  vehicle.driver = player.id;
  const mechanic = s.state.npcs.manoj;
  Object.assign(mechanic, { zone: 'garage', x: 12, y: 9, activity: 'Repairing a vehicle' });
  delete mechanic.vehicle;
  return { s, player, vehicle, mechanic, door };
}

describe('Patel Motors full repair service', () => {
  it('mechanic bahar aata hai, 20 game-minute thak-thuk, phir condition 100% aur charge', () => {
    const { s, player, vehicle, mechanic } = setup();
    const cashBefore = player.cash;
    const result = String(s.command('p', { type: 'repair', vehicleId: vehicle.id } as any));
    expect(result).toMatch(/paana-hammer|mechanic|queue/i);
    // Instant repair bilkul nahi: health wahi, gaadi bay me locked, player bahar.
    expect(vehicle.health).toBe(40);
    expect(player.vehicle).toBeUndefined();
    const job = customerPatelRepair(s.state, 'p')!;
    expect(job).toBeTruthy();
    expect(job.cost).toBe(150); // dented flat ₹150
    expect(player.cash).toBe(cashBefore - 150);
    // Mechanic assign hua aur bahar ki taraf chal pada.
    expect(job.mechanicId).toBe(mechanic.id);
    expect(['mechanic-coming', 'repairing']).toContain(job.status);
    // Gaadi locked hai: enter nahi kar sakte.
    expect(String(s.command('p', { type: 'vehicle', vehicleId: vehicle.id } as any))).toMatch(/locked/);
    // Mechanic ke pahunchne tak tick karo.
    for (let i = 0; i < 30 && job.status !== 'repairing'; i++) s.tick(1);
    expect(job.status).toBe('repairing');
    expect(mechanic.zone).toBe('town');
    expect(mechanic.activity).toMatch(/repair/i);
    const startedAt = job.startedAt!;
    expect(job.completesAt! - startedAt).toBe(PATEL_REPAIR_MINUTES);
    // 19 minute par abhi pura nahi.
    while (s.state.minutes < startedAt + 19) s.tick(1);
    expect(job.status).toBe('repairing');
    expect(vehicle.health).toBeLessThan(100);
    // 20 minute pure: condition 100, revenue record, mechanic andar wapas.
    while (s.state.minutes < startedAt + PATEL_REPAIR_MINUTES + 1) s.tick(1);
    expect(job.status).toBe('done');
    expect(vehicle.health).toBe(100);
    const day = Math.floor(s.state.minutes / 1440);
    expect(s.state.businessRevenue[`${day}:garage`]).toBeGreaterThanOrEqual(150);
    expect(s.state.ledger.some(e => e.actor === 'p' && e.amount === -150 && /Patel Motors full repair/.test(e.reason))).toBe(true);
    for (let i = 0; i < 20 && mechanic.zone !== 'garage'; i++) s.tick(1);
    expect(mechanic.zone).toBe('garage');
  });

  it('mechanic available na ho to queue, repair nahi; cancel par pura refund', () => {
    const { s, player, vehicle } = setup(180); // 03:00 — koi mechanic duty par nahi
    for (const id of ['rohan', 'manoj', 'ritu']) {
      const m = s.state.npcs[id];
      m.zone = m.home; m.activity = 'Sleeping';
    }
    const cashBefore = player.cash;
    const result = String(s.command('p', { type: 'repair', vehicleId: vehicle.id } as any));
    expect(result).toMatch(/queue/i);
    expect(result).toMatch(/mechanic available nahi/i);
    const job = customerPatelRepair(s.state, 'p')!;
    expect(job.status).toBe('queued');
    expect(job.mechanicId).toBeUndefined();
    s.tick(5);
    expect(vehicle.health).toBe(40); // queue me health nahi badhti
    const cancel = String(s.command('p', { type: 'repairCancel' } as any));
    expect(cancel).toMatch(/cancel/i);
    expect(player.cash).toBe(cashBefore);
    expect(activePatelRepair(s.state, vehicle.id)).toBeUndefined();
  });

  it('NPC ki gaadi 50% se kam ho to wo Patel Motors queue me aata hai aur paisa deta hai', () => {
    const { s, door } = setup();
    const npc = Object.values(s.state.npcs).find(n =>
      !['Mechanic', 'Taxi driver', 'Police officer', 'Paramedic', 'Firefighter'].includes(n.job)
      && !n.gang && !n.gangResident)!;
    const vehicle = s.state.vehicles.find(v => v.id !== s.state.players.p.vehicle && ['bike', 'scooter', 'car', 'hatchback', 'sedan'].includes(v.kind))!;
    Object.assign(vehicle, {
      zone: 'town', x: door.x - 3, y: door.y + 2, health: 49, fuel: 80, ownerId: npc.id,
    });
    delete vehicle.driver; delete vehicle.companyId;
    Object.assign(npc, { zone: 'town', x: vehicle.x, y: vehicle.y, cash: 5000, bank: 0, activity: 'Standing', job: 'Unemployed', workplace: '' });
    delete npc.vehicle; delete npc.urgentNeed; delete npc.shift; delete npc.npcRoster;
    npc.needs = { hunger: 90, water: 90, energy: 90, hygiene: 90, health: 100, social: 90 };
    for (const other of s.state.vehicles) if (other.id !== vehicle.id && other.ownerId === npc.id) delete other.ownerId;
    const cashBefore = npc.cash;
    // Think cycle me NPC khud queue me lagega (stagger slot ke liye kuch tick).
    for (let i = 0; i < 70 && !customerPatelRepair(s.state, npc.id); i++) s.tick(1);
    const job = customerPatelRepair(s.state, npc.id);
    expect(job).toBeTruthy();
    expect(job!.vehicleId).toBe(vehicle.id);
    expect(npc.cash).toBeLessThan(cashBefore);
    expect(vehicle.health).toBeLessThan(100); // instant nahi hua
  });

  it('66% ya usse upar (pristine) NPC gaadi repair ke liye nahi aati', () => {
    const { s, door } = setup();
    const npc = Object.values(s.state.npcs).find(n =>
      !['Mechanic', 'Taxi driver', 'Police officer', 'Paramedic', 'Firefighter'].includes(n.job)
      && !n.gang && !n.gangResident)!;
    const vehicle = s.state.vehicles.find(v => v.id !== s.state.players.p.vehicle && ['bike', 'scooter', 'car', 'hatchback', 'sedan'].includes(v.kind))!;
    Object.assign(vehicle, {
      zone: 'town', x: door.x - 3, y: door.y + 2, health: 66, fuel: 80, ownerId: npc.id,
    });
    delete vehicle.driver; delete vehicle.companyId;
    Object.assign(npc, { zone: 'town', x: vehicle.x, y: vehicle.y, cash: 5000, bank: 0, activity: 'Standing' });
    delete npc.vehicle;
    s.tick(10);
    expect(customerPatelRepair(s.state, npc.id)).toBeUndefined();
  });

  function damagedNpc(s: Simulation, door: {x:number;y:number}, health: number, cash = 5000) {
    const npc = Object.values(s.state.npcs).find(n =>
      !['Mechanic', 'Taxi driver', 'Police officer', 'Paramedic', 'Firefighter'].includes(n.job)
      && !n.gang && !n.gangResident)!;
    const vehicle = s.state.vehicles.find(v => v.id !== s.state.players.p.vehicle && ['bike', 'scooter', 'car', 'hatchback', 'sedan'].includes(v.kind))!;
    Object.assign(vehicle, { zone: 'town', x: door.x - 3, y: door.y + 2, health, fuel: 80, ownerId: npc.id });
    delete vehicle.driver; delete vehicle.companyId; delete vehicle.assignedTo;
    Object.assign(npc, { zone: 'town', x: vehicle.x, y: vehicle.y, cash, bank: 0, activity: 'Standing', job: 'Unemployed', workplace: '', salary: 0 });
    delete npc.vehicle; delete npc.urgentNeed; delete npc.shift; delete npc.npcRoster; delete npc.repairAdvance; delete npc.loan;
    npc.debt = 0;
    npc.needs = { hunger: 90, water: 90, energy: 90, hygiene: 90, health: 100, social: 90 };
    for (const other of s.state.vehicles) if (other.id !== vehicle.id && other.ownerId === npc.id) delete other.ownerId;
    return { npc, vehicle };
  }

  it('dented 60% gaadi bhi turant queue me aati hai (50% ka wait nahi)', () => {
    const { s, door } = setup();
    const { npc, vehicle } = damagedNpc(s, door, 60);
    for (let i = 0; i < 15 && !customerPatelRepair(s.state, npc.id); i++) s.tick(1);
    const job = customerPatelRepair(s.state, npc.id);
    expect(job).toBeTruthy();
    expect(job!.vehicleId).toBe(vehicle.id);
    expect(job!.cost).toBe(150);
  });

  it('gareeb NPC ki wrecked gaadi Community Aid advance se repair hoti hai, debt judta hai', () => {
    const { s, door } = setup();
    const { npc, vehicle } = damagedNpc(s, door, 10, 0);
    const aidBefore = s.state.communityAid.balance;
    for (let i = 0; i < 15 && !customerPatelRepair(s.state, npc.id); i++) s.tick(1);
    const job = customerPatelRepair(s.state, npc.id);
    expect(job).toBeTruthy();
    expect(job!.cost).toBeGreaterThanOrEqual(500);
    expect(npc.debt).toBeGreaterThan(0);
    expect(npc.repairAdvance?.source).toBe('community-aid');
    expect(s.state.communityAid.balance).toBeLessThan(aidBefore);
    // Advance dobara nahi milta.
    const debt = npc.debt;
    s.tick(5);
    expect(npc.debt).toBe(debt);
  });

  it('assigned company gaadi dented ho to driver repair karwata hai, bill employer ka', () => {
    const { s, door } = setup();
    const { npc, vehicle } = damagedNpc(s, door, 20, 0);
    delete vehicle.ownerId;
    vehicle.companyId = 'cafe'; vehicle.assignedTo = npc.id;
    s.state.stock.cafe.cash = 5000;
    for (let i = 0; i < 15 && !customerPatelRepair(s.state, npc.id); i++) s.tick(1);
    expect(customerPatelRepair(s.state, npc.id)).toBeTruthy();
    expect(npc.debt ?? 0).toBe(0);
    expect(npc.repairAdvance?.source).toBe('cafe');
  });
});
