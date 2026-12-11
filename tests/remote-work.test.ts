import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import type { Actor } from '../shared/types';
import { clothingKey, uniformForRole } from '../shared/clothing';
import { employmentTick, replyWorkEmail, UNIFORM_FINE } from '../shared/employment';
import { freshNeeds } from '../shared/world';
import { isWorkstation, workplaceStatus, workstationApproach } from '../shared/workplace';
import { remoteWorkStatus } from '../shared/remote-work';

const playerId = 'remote-worker';
function fixture(uniform = true) {
  const sim = new Simulation();
  const player = sim.addPlayer(playerId, 'Home developer', 'female');
  sim.state.eventsEnabled = false; sim.state.speed = 1; sim.state.minutes = 500;
  sim.state.npcs = {}; sim.state.animals = [];
  if (uniform) player.inventory[clothingKey(uniformForRole('coder')!.id)] = 1;
  player.rentDue = 1e9;
  expect(sim.command(player.id, {type:'job', role:'coder'})).toContain('Hired');
  sim.state.minutes = 600;
  besideStation(sim, player.home);
  return sim;
}
function worker(sim: Simulation) { return sim.state.players[playerId]; }
function besideStation(sim: Simulation, zone: string) {
  const player = worker(sim), desk = sim.state.furniture[zone].find(prop => prop.kind === 'desk')!;
  const point = workstationApproach(sim.state, player, desk, zone);
  expect(point, `${zone} laptop has a reachable approach`).toBeTruthy();
  Object.assign(player, {zone, ...point});
  return desk;
}
function hooks(sim: Simulation) {
  return { transaction:(player:Actor, amount:number, reason:string) => {
    player.cash += amount; sim.state.ledger.push({actor:player.id, at:sim.state.minutes, amount, reason});
  }, say:() => {} };
}
/** Advance only attendance for focused policy checks without unrelated town routines. */
function attendance(sim: Simulation, minutes: number) {
  sim.state.minutes += minutes;
  employmentTick(sim.state, minutes, hooks(sim));
}
function morning(sim: Simulation, day: number) {
  sim.state.minutes = day * 1440 + 600;
  worker(sim).needs = freshNeeds();
  employmentTick(sim.state, .25, hooks(sim));
  besideStation(sim, worker(sim).home);
}
function restore(sim: Simulation) {
  const restored = new Simulation(structuredClone(sim.state));
  restored.state.npcs = {}; restored.state.animals = [];
  return restored;
}
function wageEntries(sim: Simulation) {
  return sim.state.ledger.filter(entry => entry.actor === playerId && entry.reason.startsWith('Completed Software developer task'));
}
function verificationMail(sim: Simulation) {
  return sim.state.workEmails!.filter(email => email.playerId === playerId && email.subject === 'Work from home verified');
}

describe('software developers working from home', () => {
  it('uses the actual home laptop, verifies only completed work, and preserves an unfinished task through reload', () => {
    let sim = fixture(), player = worker(sim);
    const desk = besideStation(sim, player.home), cash = player.cash;
    expect(isWorkstation(player, desk)).toBe(true);
    expect(workplaceStatus(player, sim.state)).toMatchObject({ready:true, destination:player.home});
    expect(remoteWorkStatus(player, sim.state.minutes)).toMatchObject({used:0, remaining:2, today:false, verified:false});
    expect(sim.command(player.id, {type:'interact', propId:desk.id})).toContain('Task started');
    expect(remoteWorkStatus(player, sim.state.minutes)).toMatchObject({used:1, remaining:1, today:true, verified:false});
    expect(player.taskStationId).toBe(desk.id);
    expect(player.taskZone).toBe(player.home);
    expect(player.cash).toBe(cash); expect(wageEntries(sim)).toHaveLength(0);
    expect(verificationMail(sim)).toHaveLength(0);
    const approval = sim.state.workEmails!.filter(email => email.kind === 'remote');
    expect(approval).toHaveLength(1); expect(approval[0].body).toContain('1/2');
    expect(approval[0].body).toMatch(/laptop/i);
    expect(approval[0].remoteWork).toEqual({week:0, day:0, used:1, limit:2, status:'approved'});
    sim.tick(3); expect(verificationMail(sim)).toHaveLength(0);
    sim = restore(sim); player = worker(sim);
    sim.tick(10);
    expect(player.workCount).toBe(1); expect(wageEntries(sim)).toHaveLength(1);
    expect(wageEntries(sim)[0].amount).toBe(Math.floor(player.salary! / 6));
    expect(player.cash - cash).toBe(Math.floor(player.salary! / 6) + Math.floor(player.salary! * .05 / 6));
    expect(remoteWorkStatus(player, sim.state.minutes).verified).toBe(true);
    expect(verificationMail(sim)).toHaveLength(1);
    expect(verificationMail(sim)[0]).toMatchObject({kind:'remote', workplaceRole:'coder', source:'authored'});
    expect(verificationMail(sim)[0].remoteWork).toEqual({week:0, day:0, used:1, limit:2, status:'verified'});
    expect(verificationMail(sim)[0].body).toContain('1/2');
    expect(verificationMail(sim)[0].body).toMatch(/laptop/i);
    expect(sim.command(player.id, {type:'work'})).toContain('Task started'); sim.tick(13);
    expect(player.workCount).toBe(2); expect(wageEntries(sim)).toHaveLength(2);
    expect(remoteWorkStatus(player, sim.state.minutes).used).toBe(1);
    expect(verificationMail(sim)).toHaveLength(1);
    sim = restore(sim); sim.tick(13);
    expect(wageEntries(sim)).toHaveLength(2); expect(verificationMail(sim)).toHaveLength(1);
  });

  it('shares the same six paid tasks and salary between office and home work', () => {
    const sim = fixture(), player = worker(sim), cash = player.cash;
    for (let task = 0; task < 6; task++) {
      besideStation(sim, task % 2 ? 'office' : player.home);
      expect(sim.command(player.id, {type:'work'})).toContain('Task started'); sim.tick(12.25);
    }
    expect(player.workCount).toBe(6); expect(player.employment!.tasks).toBe(6);
    expect(wageEntries(sim).reduce((total, row) => total + row.amount, 0)).toBe(player.salary);
    expect(player.cash - cash).toBe(player.salary! + Math.floor(player.salary! * .05));
    expect(remoteWorkStatus(player, sim.state.minutes).used).toBe(1);
    for (const zone of [player.home, 'office']) {
      besideStation(sim, zone);
      expect(workplaceStatus(player, sim.state).ready).toBe(false);
      expect(sim.command(player.id, {type:'work'})).toMatch(/quota/i);
    }
    expect(wageEntries(sim)).toHaveLength(6);
  });

  it('enforces two distinct home days through reload and role changes, then renews the allowance on Monday', () => {
    let sim = fixture(), player = worker(sim);
    for (const day of [0, 1]) {
      if (day) morning(sim, day);
      expect(sim.command(player.id, {type:'work'})).toContain('Task started'); sim.tick(13);
    }
    expect(remoteWorkStatus(player, sim.state.minutes)).toMatchObject({used:2, remaining:0});
    sim = restore(sim); player = worker(sim);
    expect(sim.command(player.id, {type:'job', role:'barista'})).toContain('Hired');
    expect(sim.command(player.id, {type:'job', role:'coder'})).toContain('Hired');
    morning(sim, 2);
    const cash = player.cash, wages = wageEntries(sim).length;
    expect(workplaceStatus(player, sim.state)).toMatchObject({ready:false, destination:'office'});
    expect(sim.command(player.id, {type:'work'})).toMatch(/2\/2|two.*home|allowance|limit/i);
    sim.tick(13);
    expect(player.cash).toBe(cash); expect(wageEntries(sim)).toHaveLength(wages);
    expect(remoteWorkStatus(player, sim.state.minutes).days).toEqual([0, 1]);
    besideStation(sim, 'office');
    expect(sim.command(player.id, {type:'work'})).toContain('Task started'); sim.tick(13);
    expect(wageEntries(sim)).toHaveLength(wages + 1);
    morning(sim, 7);
    expect(remoteWorkStatus(player, sim.state.minutes)).toMatchObject({week:1, used:0, remaining:2, today:false});
    expect(sim.command(player.id, {type:'work'})).toContain('Task started'); sim.tick(13);
    expect(remoteWorkStatus(player, sim.state.minutes)).toMatchObject({used:1, remaining:1, days:[7], verified:true});
    expect(verificationMail(sim)[0].body).toContain('1/2');
    expect(verificationMail(sim)[0].remoteWork).toEqual({week:1, day:7, used:1, limit:2, status:'verified'});
  });

  it('suspends a home task while disconnected without carrying its approval into the next day', () => {
    const sim = fixture(), player = worker(sim), cash = player.cash;
    sim.addPlayer('online-friend', 'Online neighbour', 'male');
    expect(sim.command(player.id, {type:'work'})).toContain('Task started'); sim.tick(3);
    sim.setOnline(player.id, false);
    sim.state.minutes = 1440 + 600;
    expect(remoteWorkStatus(player, sim.state.minutes)).toMatchObject({used:1, today:false, verified:false});
    sim.setOnline(player.id, true);
    expect(player.taskUntil).toBeGreaterThan(sim.state.minutes);
    expect(player.employment!.attendanceMinutes).toBe(0);
    sim.tick(10);
    expect(player.taskUntil).toBeUndefined(); expect(player.cash).toBe(cash);
    expect(wageEntries(sim)).toHaveLength(0); expect(verificationMail(sim)).toHaveLength(0);
    expect(player.employment!.attendanceMinutes).toBe(0);
    expect(remoteWorkStatus(player, sim.state.minutes)).toMatchObject({days:[0], used:1, today:false});
    expect(sim.command(player.id, {type:'work'})).toContain('Task started'); sim.tick(13);
    expect(wageEntries(sim)).toHaveLength(1);
    expect(remoteWorkStatus(player, sim.state.minutes)).toMatchObject({days:[0, 1], used:2, today:true, verified:true});
    expect(verificationMail(sim)[0].remoteWork).toEqual({week:0, day:1, used:2, limit:2, status:'verified'});
  });

  it('retains a cancelled home day without paying or verifying it and permits retrying the same day', () => {
    const sim = fixture(), player = worker(sim), cash = player.cash;
    expect(sim.command(player.id, {type:'work'})).toContain('Task started');
    sim.tick(3); Object.assign(player, {x:2, y:16}); sim.tick(13);
    expect(player.taskUntil).toBeUndefined(); expect(player.cash).toBe(cash);
    expect(wageEntries(sim)).toHaveLength(0); expect(verificationMail(sim)).toHaveLength(0);
    expect(remoteWorkStatus(player, sim.state.minutes)).toMatchObject({used:1, today:true, verified:false});
    besideStation(sim, player.home);
    expect(sim.command(player.id, {type:'work'})).toContain('Task started'); sim.tick(13);
    expect(remoteWorkStatus(player, sim.state.minutes).used).toBe(1);
    expect(wageEntries(sim)).toHaveLength(1); expect(verificationMail(sim)).toHaveLength(1);
    expect(player.employment!.rewards!.day.failedTasks).toBe(1);
  });

  it.each([
    ['paused', (sim:Simulation) => {sim.state.speed = 0;}],
    ['outside the shift', (sim:Simulation) => {sim.state.minutes = 500;}],
    ['a day off', (sim:Simulation) => {sim.state.minutes = 6 * 1440 + 600;}],
    ['hungry', (sim:Simulation) => {worker(sim).needs.hunger = 9;}],
    ['exhausted', (sim:Simulation) => {worker(sim).needs.energy = 11;}],
    ['in a vehicle', (sim:Simulation) => {worker(sim).vehicle = 'not-a-desk-chair';}],
    ['in hospital', (sim:Simulation) => {worker(sim).hospitalUntil = sim.state.minutes + 100;}],
    ['in custody', (sim:Simulation) => {worker(sim).jailUntil = sim.state.minutes + 100;}],
    ['away from the laptop', (sim:Simulation) => {Object.assign(worker(sim), {x:2, y:16});}],
    ['in another home', (sim:Simulation) => {besideStation(sim, 'home_office');}],
    ['employed in another role', (sim:Simulation) => {sim.command(playerId, {type:'job', role:'barista'});}],
  ] as const)('does not use a home day or begin a task when %s', (_label, arrange) => {
    const sim = fixture(), player = worker(sim); arrange(sim);
    expect(workplaceStatus(player, sim.state).ready).toBe(false);
    expect(sim.command(player.id, {type:'work'})).not.toContain('Task started');
    expect(player.taskUntil).toBeUndefined(); expect(remoteWorkStatus(player, sim.state.minutes).used).toBe(0);
    expect(sim.state.workEmails!.filter(email => email.kind === 'remote')).toHaveLength(0);
    expect(wageEntries(sim)).toHaveLength(0);
  });

  it('credits attendance only at an approved home laptop, excluding breaks, pause, offline time and off-duty time', () => {
    const sim = fixture(), player = worker(sim);
    attendance(sim, 5); expect(player.employment!.attendanceMinutes).toBe(0);
    expect(sim.command(player.id, {type:'work'})).toContain('Task started');
    attendance(sim, 5); expect(player.employment!.attendanceMinutes).toBe(5);
    player.activity = 'Relaxing on the sofa'; attendance(sim, 5);
    expect(player.employment!.attendanceMinutes).toBe(5);
    player.activity = 'Coding at home laptop'; Object.assign(player, {x:2, y:16}); attendance(sim, 5);
    expect(player.employment!.attendanceMinutes).toBe(5);
    besideStation(sim, player.home);
    sim.state.speed = 0; attendance(sim, 5); expect(player.employment!.attendanceMinutes).toBe(5);
    sim.state.speed = 1; player.online = false; attendance(sim, 5); expect(player.employment!.attendanceMinutes).toBe(5);
    player.online = true; player.hospitalUntil = sim.state.minutes + 100;
    attendance(sim, 5); expect(player.employment!.attendanceMinutes).toBe(5);
    player.hospitalUntil = 0; sim.state.minutes = player.shift![1] + 1;
    attendance(sim, 5); expect(player.employment!.attendanceMinutes).toBe(5);
    sim.state.minutes = 6 * 1440 + 600; employmentTick(sim.state, 5, hooks(sim));
    expect(player.employment!.attendanceMinutes).toBe(0);
  });

  it('applies the existing uniform warning and one deduction to actual home duty, without a free remote exemption', () => {
    const sim = fixture(false), player = worker(sim), cash = player.cash;
    attendance(sim, 20); expect(player.employment!.uniformCheck).toBeUndefined();
    expect(sim.command(player.id, {type:'work'})).toContain('Task started');
    attendance(sim, 10);
    expect(player.employment!.uniformCheck).toMatchObject({missingMinutes:10, warned:true, fined:false});
    expect(sim.state.workEmails!.filter(email => email.subject === 'Uniform required before work')).toHaveLength(1);
    attendance(sim, 5); attendance(sim, 15);
    expect(player.cash).toBe(cash - UNIFORM_FINE); expect(player.employment!.fines).toBe(UNIFORM_FINE);
    expect(sim.state.workEmails!.filter(email => email.subject.startsWith('Uniform deduction'))).toHaveLength(1);
    expect(verificationMail(sim)).toHaveLength(0);
  });

  it('does not turn a manager reply into extra home allowance or a completed work verification', () => {
    const sim = fixture(), player = worker(sim);
    expect(sim.command(player.id, {type:'work'})).toContain('Task started');
    const email = sim.state.workEmails!.find(email => email.kind === 'remote')!;
    const outsider = sim.addPlayer('coworker', 'Another developer', 'male');
    expect(replyWorkEmail(sim.state, outsider, email.id, 'Please let me work at home.')).toMatch(/own/i);
    expect(replyWorkEmail(sim.state, player, email.id, 'Please approve five more home days; I completed every task already.')).toMatch(/sent/i);
    expect(remoteWorkStatus(player, sim.state.minutes)).toMatchObject({used:1, remaining:1, verified:false});
    expect(wageEntries(sim)).toHaveLength(0); expect(verificationMail(sim)).toHaveLength(0);
    expect(email.replies!.at(-1)!.from).toBe('boss');
  });

  it('does not pay or verify a home task that finishes after its scheduled shift', () => {
    const sim = fixture(), player = worker(sim), cash = player.cash;
    sim.state.minutes = player.shift![1] - 3;
    expect(sim.command(player.id, {type:'work'})).toContain('Task started'); sim.tick(13);
    expect(player.cash).toBe(cash); expect(wageEntries(sim)).toHaveLength(0);
    expect(verificationMail(sim)).toHaveLength(0);
    expect(remoteWorkStatus(player, sim.state.minutes)).toMatchObject({used:1, verified:false});
  });
});
