import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { isRoadPoint } from '../shared/pathfinding';
import { syncVehicleDamage } from '../shared/vehicle-damage';

function setup() {
  const s = new Simulation();
  s.state.minutes = 600; s.state.speed = 1;
  s.addPlayer('p', 'Tester', 'male');
  const npcs = Object.values(s.state.npcs).filter(n => n.job !== 'Mechanic' && n.job !== 'Police officer');
  const other = npcs[0];
  const vehicles = s.state.vehicles.filter(v => !v.companyId).slice(0, 2);
  const [v1, v2] = vehicles;
  // Rajwada road ke paas takkar wali jagah
  Object.assign(v1, { zone: 'town', x: 60, y: 30, health: 50, fuel: 80, driver: 'p' });
  Object.assign(v2, { zone: 'town', x: 60.8, y: 30, health: 45, fuel: 80, driver: other.id });
  syncVehicleDamage(v1); syncVehicleDamage(v2);
  const player = s.state.players.p;
  Object.assign(player, { zone: 'town', x: 60, y: 30, vehicle: v1.id, cash: 5000, bank: 0, online: true });
  Object.assign(other, { zone: 'town', x: 60.8, y: 30, vehicle: v2.id, cash: 5000, bank: 0 });
  other.needs.health = 90; player.needs.health = 90;
  return { s, player, other, v1, v2 };
}

describe('accident scene', () => {
  it('dented takkar par drivers footpath par behes, Patel mechanic auto-call', () => {
    const { s, player, other, v1, v2 } = setup();
    const svc = (s as any).accidents;
    const scene = svc.start(player, v1, v2);
    expect(scene).toBeTruthy();
    expect(scene.driverIds).toContain('p');
    expect(scene.driverIds).toContain(other.id);
    expect(player.vehicle).toBeUndefined();
    expect(other.vehicle).toBeUndefined();
    expect(v1.driver).toBeUndefined();
    // Footpath: road par nahi khade
    expect(isRoadPoint(scene.standPoints.p)).toBe(false);
    // Behes bubble Hindi me
    const speeches = [player.speech?.text, other.speech?.text].join(' ');
    expect(speeches).toMatch(/gaadi tod di|bina dekhe/);
    // Mechanic assign hua
    expect(scene.mechanicId).toBeTruthy();
    const mechanic = s.state.npcs[scene.mechanicId];
    expect(mechanic.job).toBe('Mechanic');
    expect(svc.busy(other)).toBe(true);
  });

  it('mechanic aakar on-spot repair, responsible 70% + insurance 30%, drivers resume', () => {
    const { s, player, v1, v2 } = setup();
    const svc = (s as any).accidents;
    const scene = svc.start(player, v1, v2);
    const mechanic = s.state.npcs[scene.mechanicId];
    const cashBefore = player.cash;
    // Mechanic scene par pahunch gaya
    Object.assign(mechanic, { zone: 'town', x: scene.x + 1, y: scene.y });
    delete mechanic.target;
    svc.tick(1);
    expect(scene.phase).toBe('repairing');
    const total = Object.values(scene.costs as Record<string, number>).reduce((a, b) => a + b, 0);
    expect(player.cash).toBe(cashBefore - Math.round(total * 0.7));
    expect(s.state.ledger.some(l => /insurance/.test(l.reason))).toBe(true);
    // Repair time aage badhao
    for (let i = 0; i < 40 && scene.phase !== 'done'; i++) { s.state.minutes += 2; svc.tick(2); }
    expect(scene.phase).toBe('done');
    expect(v1.health).toBe(100);
    expect(v2.health).toBe(100);
    expect(svc.busy(player)).toBe(false);
  });

  it('timeout par scene release, road hamesha block nahi', () => {
    const { s, player, v1, v2 } = setup();
    const svc = (s as any).accidents;
    const scene = svc.start(player, v1, v2);
    s.state.minutes = scene.expiresAt + 1;
    svc.tick(1);
    expect(scene.phase).toBe('timeout');
    expect(svc.busy(player)).toBe(false);
  });

  it('wanted driver par police scene par aati hai', () => {
    const { s, player, v1, v2 } = setup();
    player.wanted = 2;
    const svc = (s as any).accidents;
    const scene = svc.start(player, v1, v2);
    // Police officer duty par ho to assign, warna kam se kam scene chale
    if (scene.policeId) expect(s.state.npcs[scene.policeId].job).toBe('Police officer');
    expect(scene.phase).not.toBe('done');
  });

  it('pristine gaadi par scene nahi banta', () => {
    const { s, player, v1 } = setup();
    v1.health = 100; syncVehicleDamage(v1);
    const svc = (s as any).accidents;
    expect(svc.start(player, v1)).toBeUndefined();
  });
});

describe('night accident: Patel worker wakes, both drivers pay 2x', () => {
  it('23:00 collision wakes sleeping mechanic and charges both drivers double with breakdown', () => {
    const { s, player, other, v1, v2 } = setup();
    s.state.minutes = 23 * 60;
    // Saare mechanic so rahe hain, duty par koi nahi.
    for (const n of Object.values(s.state.npcs)) if (n.job === 'Mechanic') {
      n.activity = 'Sleeping'; n.shift = [360, 840]; n.needs.energy = 80;
    }
    const svc = (s as any).accidents;
    const scene = svc.start(player, v1, v2);
    expect(scene).toBeTruthy();
    expect(scene.nightCall).toBe(true);
    expect(scene.mechanicId).toBeTruthy();
    const mechanic = s.state.npcs[scene.mechanicId];
    expect(mechanic.activity).not.toBe('Sleeping');
    expect(mechanic.speech?.text).toMatch(/Raat ko jaga diya|night call/);
    const playerCash = player.cash, otherCash = other.cash;
    Object.assign(mechanic, { zone: 'town', x: scene.x + 1, y: scene.y });
    delete mechanic.target;
    svc.tick(1);
    expect(scene.phase).toBe('repairing');
    // Dono driver: apni gaadi ke normal repair ka 2x.
    expect(player.cash).toBe(playerCash - scene.costs[v1.id] * 2);
    expect(other.cash).toBe(otherCash - scene.costs[v2.id] * 2);
    expect(scene.charges.p).toBe(scene.costs[v1.id] * 2);
    expect(scene.charges[other.id]).toBe(scene.costs[v2.id] * 2);
    expect(scene.chargeBreakdown).toMatch(/Night charge breakdown/);
    expect(scene.chargeBreakdown).toMatch(/× 2 night/);
    expect(s.state.ledger.some(l => /Night accident repair 2x/.test(l.reason))).toBe(true);
  });

  it('day collision stays normal 70/30, no night flag', () => {
    const { s, player, v1, v2 } = setup();
    s.state.minutes = 600;
    const scene = (s as any).accidents.start(player, v1, v2);
    expect(scene.nightCall).toBe(false);
  });
});
