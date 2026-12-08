import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { workstationApproach } from '../shared/workplace';
import { workProgressView } from '../client/work-progress';
import { driveCompanyDelivery } from './helpers/delivery';
import { clothingKey, uniformForRole } from '../shared/clothing';

function handoff() {
  const sim = new Simulation(); sim.addPlayer('parcel-worker', 'Parcel worker', 'male');
  sim.state.minutes = 800; sim.state.eventsEnabled = false;
  const player = sim.state.players['parcel-worker'];
  player.inventory[clothingKey(uniformForRole('courier')!.id)] = 1;
  sim.command(player.id, { type: 'job', role: 'courier' });
  const dispatch = sim.state.furniture.garage.find(p => p.kind === 'desk')!;
  Object.assign(player, { zone: 'garage' });
  Object.assign(player, workstationApproach(sim.state, player, dispatch, 'garage'));
  expect(sim.command(player.id, { type: 'work' })).toContain('Parcel collected');
  const destination = player.delivery!, counter = sim.state.furniture[destination].find(p => p.kind === 'counter')!;
  driveCompanyDelivery(sim,player.id,destination);
  Object.assign(player, { zone: destination });
  Object.assign(player, workstationApproach(sim.state, player, counter, destination));
  expect(sim.command(player.id, { type: 'work' })).toContain('Task started');
  return { sim, player, counter, destination };
}
describe('parcel handoff progress', () => {
  it('shows the real in-progress handoff, keeps the parcel until accepted, and pays once', () => {
    const { sim, player, destination } = handoff(), cash = player.cash, until = player.taskUntil!;
    expect(workProgressView(sim.state, player, true)).toMatchObject({ title: 'Handing over parcel', percent: 0, remaining: 12, handoff: true });
    sim.tick(6);
    expect(workProgressView(sim.state, player, true)).toMatchObject({ percent: 50, remaining: 6 });
    expect(player.cash).toBe(cash); expect(player.delivery).toBe(destination);
    expect(sim.command(player.id, { type: 'work' })).toMatch(/in progress|finish your current task/i);
    expect(player.taskUntil).toBe(until);
    sim.tick(6);
    expect(player.delivery).toBeUndefined(); expect(player.cash).toBeGreaterThan(cash);
    expect(player.workCount).toBe(1); expect(workProgressView(sim.state, player, true)).toBeUndefined();
    const paid = player.cash; sim.tick(20); expect(player.cash).toBe(paid); expect(player.workCount).toBe(1);
  });
  it('clears after leaving the counter and does not pay or discard a cancelled parcel', () => {
    const { sim, player, destination } = handoff(), cash = player.cash;
    sim.tick(3); Object.assign(player, { x: 1, y: 1 });
    expect(workProgressView(sim.state, player, true)).toBeUndefined();
    sim.tick(15); expect(player.cash).toBe(cash); expect(player.delivery).toBe(destination);
    expect(player.taskUntil).toBeUndefined(); expect(player.activity).toBe('Work task cancelled');
  });
  it('clears on room changes or a removed counter, without claiming completion', () => {
    const { sim, player } = handoff();
    const zone = player.zone; player.zone = 'town';
    expect(workProgressView(sim.state, player, true)).toBeUndefined();
    player.zone = zone; sim.state.furniture[zone] = sim.state.furniture[zone].filter(p => p.id !== player.taskStationId);
    expect(workProgressView(sim.state, player, true)).toBeUndefined();
    const cash = player.cash; sim.tick(13); expect(player.cash).toBe(cash);
  });
  it('hides when disconnected or offline, and reports paused progress without using wall time', () => {
    const { sim, player } = handoff(); sim.tick(4);
    const progress = workProgressView(sim.state, player, true)!;
    expect(workProgressView(sim.state, player, false)).toBeUndefined();
    player.online = false; expect(workProgressView(sim.state, player, true)).toBeUndefined();
    player.online = true; sim.state.speed = 0;
    expect(workProgressView(sim.state, player, true)).toMatchObject({ percent: progress.percent, remaining: progress.remaining, paused: true });
  });
  it('uses the actual timer duration and never shows idle or expired tasks', () => {
    const { sim, player } = handoff(); player.workStarted = sim.state.minutes-10; player.taskUntil = sim.state.minutes+10;
    expect(workProgressView(sim.state, player, true)).toMatchObject({ percent: 50, remaining: 10 });
    sim.state.minutes = player.taskUntil!; expect(workProgressView(sim.state, player, true)).toBeUndefined();
    delete player.taskUntil; expect(workProgressView(sim.state, player, true)).toBeUndefined();
  });
});
