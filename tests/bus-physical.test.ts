import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { ensureBus, busStops, busStopPoint, requestBus, tickBus, BUS_ID, BUS_WORKPLACE } from '../shared/bus';

describe('physical bus workplace route', () => {
  it('creates a physical bus at the garage workplace with a bus driver', () => {
    const sim = new Simulation();
    const bus = ensureBus(sim.state);
    expect(bus.kind).toBe('bus');
    expect(bus.companyId).toBe(BUS_WORKPLACE);
    expect(busStops(sim.state)[0]).toBe(BUS_WORKPLACE);
    expect(Object.values(sim.state.npcs).some((a: any) => a.job === 'Bus driver' && a.workplace === 'garage')).toBe(true);
  });

  it('physically carries a waiting passenger to a workplace door without teleporting on request', () => {
    const sim = new Simulation();
    const player: any = sim.addPlayer('p', 'Resident', 'male');
    player.cash = 500; player.zone = 'town';
    const garageStop = busStopPoint(sim.state, 'garage');
    player.x = garageStop.x; player.y = garageStop.y;
    sim.state.minutes = 600;
    const bus = ensureBus(sim.state);
    bus.x = garageStop.x; bus.y = garageStop.y; (bus as any).busRoute = { stopIndex: 0, dwell: 0, path: [] };
    const destination = busStops(sim.state).find(s => s !== 'garage')!;
    const message = requestBus(sim.state, player, destination);
    expect(message).toContain('Wait at a workplace bus stop');
    expect(player.zone).toBe('town');
    let guard = 0;
    while (player.busDestination && guard++ < 4000) tickBus(sim.state, 0.25);
    expect(guard).toBeLessThan(4000);
    expect(player.ridingVehicleId).toBeUndefined();
    expect(player.activity).toContain('Arrived by bus');
    expect(bus.occupants).not.toContain(player.id);
    expect(player.cash).toBe(480);
  });
});
