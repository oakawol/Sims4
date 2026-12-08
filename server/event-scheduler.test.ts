import { describe, expect, it, vi } from 'vitest';
import { EventScheduler, type EventRoom } from './event-scheduler';
import type { EventProposal } from '../shared/types';

function fixture() {
  const apply = vi.fn(() => true), changed = vi.fn();
  const room: EventRoom = { peers: { size: 1 }, eventPending: false, simulation: {
    state: { minutes: 1200, speed: 1, eventsEnabled: true },
    eventPlanningContext: () => ({ minutes: room.simulation.state.minutes, actorIds: ['a'], buildingIds: ['home'] }),
    applyEventProposal: apply,
  } };
  return { room, apply, changed };
}
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

describe('nighttime event scheduler', () => {
  it('requires both room-local cadences and permits only one pending request', async () => {
    const { room, apply, changed } = fixture();
    let finish!: (value: EventProposal) => void;
    const propose = vi.fn(() => new Promise<EventProposal>(resolve => { finish = resolve; }));
    const scheduler = new EventScheduler(propose, changed);
    scheduler.tick(room, 0); scheduler.tick(room, 1);
    expect(propose).toHaveBeenCalledTimes(1);
    finish({kind:'gathering',targetId:'a',buildingId:'home'}); await flush();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledTimes(1);
    room.simulation.state.minutes += 60;
    scheduler.tick(room, 59999); expect(propose).toHaveBeenCalledTimes(1);
    scheduler.tick(room, 60000); expect(propose).toHaveBeenCalledTimes(2);
  });

  it('discards stale, suspended, disabled, daytime and disconnected completions', async () => {
    for (const mutate of [
      (r:EventRoom) => { r.simulation.state.minutes += 61; },
      (r:EventRoom) => { r.simulation.state.speed = 0; },
      (r:EventRoom) => { r.simulation.state.eventsEnabled = false; },
      (r:EventRoom) => { r.simulation.state.minutes = 1800; },
      (r:EventRoom) => { r.peers.size = 0; },
    ]) {
      const {room,apply,changed} = fixture();
      let finish!: (value:EventProposal) => void;
      const scheduler = new EventScheduler(() => new Promise(resolve => { finish = resolve; }), changed);
      scheduler.tick(room, 0); mutate(room);
      finish({kind:'injury',targetId:'a'}); await flush();
      expect(apply).not.toHaveBeenCalled(); expect(room.eventPending).toBe(false);
    }
  });

  it('rejects IDs outside supplied eligibility and respects simulation revalidation', async () => {
    const {room,apply,changed} = fixture();
    const propose = vi.fn().mockResolvedValueOnce({kind:'injury',targetId:'hidden'}).mockResolvedValue({kind:'injury',targetId:'a'});
    const scheduler = new EventScheduler(propose, changed);
    scheduler.tick(room, 0); await flush(); expect(apply).not.toHaveBeenCalled();
    room.simulation.state.minutes += 60; apply.mockReturnValue(false);
    scheduler.tick(room, 60000); await flush();
    expect(apply).toHaveBeenCalledTimes(1); expect(changed).not.toHaveBeenCalled();
  });

  it('invalidates a request across suspension and resumption', async () => {
    const {room,apply,changed} = fixture();
    let finish!: (value:EventProposal) => void;
    const scheduler = new EventScheduler(() => new Promise(resolve => { finish = resolve; }), changed);
    scheduler.tick(room, 0);
    room.peers.size = 0; scheduler.suspend(room); room.peers.size = 1;
    finish({kind:'gathering'}); await flush();
    expect(apply).not.toHaveBeenCalled(); expect(room.eventPending).toBe(false);
  });
});
