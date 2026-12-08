import type { EventProposal, EventProposalContext } from '../shared/types.js';

export interface EventRoom {
  simulation: {
    state: { minutes: number; speed: number; eventsEnabled: boolean };
    eventPlanningContext(): EventProposalContext;
    applyEventProposal(proposal: EventProposal, plannedAt: number): boolean;
  };
  peers: { size: number };
  eventPending: boolean;
}

/** Room-local cadence and asynchronous validation; AI never blocks a simulation tick. */
export class EventScheduler {
  private readonly attempts = new WeakMap<EventRoom, { game: number; real: number }>();
  private readonly epochs = new WeakMap<EventRoom, number>();
  constructor(private readonly propose: (context: EventProposalContext) => Promise<EventProposal | undefined>,
    private readonly applied: (room: EventRoom) => void) {}

  /** Disconnect/pause transitions invalidate in-flight work even if resumed before completion. */
  suspend(room: EventRoom): void { this.epochs.set(room, (this.epochs.get(room) || 0) + 1); }

  tick(room: EventRoom, now = Date.now()): void {
    const state = room.simulation.state, minute = ((state.minutes % 1440) + 1440) % 1440;
    if (!room.peers.size || state.speed <= 0 || !state.eventsEnabled || minute >= 360 && minute < 1200 || room.eventPending) return;
    const last = this.attempts.get(room);
    if (last && (state.minutes - last.game < 60 || now - last.real < 60000)) return;
    const context = room.simulation.eventPlanningContext();
    if (!context.actorIds.length || !context.buildingIds.length) return;
    const plannedAt = state.minutes;
    const epoch = this.epochs.get(room) || 0;
    this.attempts.set(room, { game: plannedAt, real: now });
    room.eventPending = true;
    void this.propose(context).then(proposal => {
      const current = room.simulation.state, time = ((current.minutes % 1440) + 1440) % 1440;
      if (!proposal || epoch !== (this.epochs.get(room) || 0) || !room.peers.size || current.speed <= 0 || !current.eventsEnabled
        || time >= 360 && time < 1200 || current.minutes < plannedAt || current.minutes - plannedAt > 60) return;
      if (proposal.targetId && !context.actorIds.includes(proposal.targetId)
        || proposal.actorIds?.some(id => !context.actorIds.includes(id))
        || proposal.buildingId && !context.buildingIds.includes(proposal.buildingId)) return;
      if (room.simulation.applyEventProposal(proposal, plannedAt)) this.applied(room);
    }).catch(() => {}).finally(() => { room.eventPending = false; });
  }
}
