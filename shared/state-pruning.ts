import type { WorldState } from './types';

/**
 * Long-horizon save hygiene.
 *
 * A 100-day town accumulated 306 incidents (most of them active injury
 * calls that could never dispatch — see the ambulance fuel fix), an
 * emergency-call list that was never pruned at all, one heist-run record
 * per gang per day forever, and per-resident relationship/crime history
 * that grew every day without bound. The save grew by hundreds of KB a
 * day and every incident scan got slower.
 *
 * Rules: active work is never dropped (an unresolved incident, a queued
 * emergency call, an unpaid bill, a spouse/partner/player relationship
 * all stay); only finished history is capped, keeping the most recent
 * entries. Community Aid ledger entries that roll off are folded into
 * `ledgerTotals` first so the app's lifetime totals stay exact.
 */
export const PRUNE_CAPS = {
  resolvedIncidents: 30,
  resolvedEmergencyCalls: 30,
  ledger: 400,
  messages: 400,
  news: 80,
  aidLedger: 600,
  aidReviews: 24,
  appointmentsHistory: 50,
  socialHistory: 30,
  gigHistory: 30,
  relationshipsPerActor: 48,
  relationshipMemories: 16,
  relationshipHistory: 12,
  crimeMemoryPerActor: 80,
  crimeWitnesses: 16,
  paidBillsPerActor: 20,
  contactsPerActor: 80,
  orderHistory: 60,
  taxiStats: 300,
} as const;

/** Identified crime evidence older than this with no arrest is a cold
 *  case: it stops counting as active evidence so a gang member who is
 *  never caught cannot accumulate unbounded active records. */
export const COLD_CASE_MINUTES = 21 * 1440;

const DONE_INCIDENT = ['resolved', 'treated', 'extinguished'];

function keepActivePlusRecent<T>(items: T[], isActive: (item: T) => boolean, recentCap: number): T[] {
  const active = items.filter(isActive);
  const done = items.filter(item => !isActive(item));
  if (done.length <= recentCap) return items;
  const keep = new Set<T>([...active, ...done.slice(-recentCap)]);
  return items.filter(item => keep.has(item));
}

/** Cheap per-tick cap for the two lists the incident loop touches.
 *  The full prune (relationships, ledgers...) runs hourly. */
export function pruneIncidentsAndCalls(state: WorldState): void {
  if (Array.isArray(state.incidents) && state.incidents.length > PRUNE_CAPS.resolvedIncidents) {
    state.incidents = keepActivePlusRecent(
      state.incidents,
      incident => !DONE_INCIDENT.includes(incident.status),
      PRUNE_CAPS.resolvedIncidents,
    );
  }
  if (Array.isArray(state.emergencyCalls) && state.emergencyCalls.length > PRUNE_CAPS.resolvedEmergencyCalls) {
    state.emergencyCalls = keepActivePlusRecent(
      state.emergencyCalls,
      call => call.status !== 'resolved',
      PRUNE_CAPS.resolvedEmergencyCalls,
    );
  }
}

export function pruneStateArrays(state: WorldState): void {
  const now = state.minutes;
  const today = Math.floor(now / 1440);

  pruneIncidentsAndCalls(state);
  if (Array.isArray(state.ledger) && state.ledger.length > PRUNE_CAPS.ledger) {
    state.ledger = state.ledger.slice(-PRUNE_CAPS.ledger);
  }
  if (Array.isArray(state.messages) && state.messages.length > PRUNE_CAPS.messages) {
    state.messages = state.messages.slice(-PRUNE_CAPS.messages);
  }
  if (Array.isArray(state.news) && state.news.length > PRUNE_CAPS.news) {
    state.news = state.news.slice(0, PRUNE_CAPS.news); // newest first
  }
  if (Array.isArray(state.appointments)) {
    state.appointments = keepActivePlusRecent(
      state.appointments,
      appointment => ['scheduled', 'arrived'].includes(appointment.status),
      PRUNE_CAPS.appointmentsHistory,
    );
  }
  if (Array.isArray(state.socialPlans)) {
    state.socialPlans = keepActivePlusRecent(
      state.socialPlans,
      plan => !['finished', 'cancelled'].includes(plan.phase),
      PRUNE_CAPS.socialHistory,
    );
  }
  if (Array.isArray(state.invitations)) {
    state.invitations = keepActivePlusRecent(
      state.invitations,
      invitation => invitation.status === 'pending',
      PRUNE_CAPS.socialHistory,
    );
  }
  if (Array.isArray(state.dates)) {
    state.dates = keepActivePlusRecent(
      state.dates,
      date => !['finished', 'cancelled', 'done'].includes((date as { phase?: string; status?: string }).phase || (date as { status?: string }).status || ''),
      PRUNE_CAPS.socialHistory,
    );
  }
  if (Array.isArray(state.gigOffers)) {
    state.gigOffers = keepActivePlusRecent(
      state.gigOffers,
      offer => ['pending', 'accepted'].includes(offer.status),
      PRUNE_CAPS.gigHistory,
    );
  }
  // Finished food/taxi history: active work stays, recent history caps.
  if (Array.isArray(state.foodOrders)) {
    state.foodOrders = keepActivePlusRecent(state.foodOrders,
      order => !['delivered', 'cancelled'].includes(order.status), PRUNE_CAPS.orderHistory);
  }
  if (Array.isArray(state.dineInOrders)) {
    state.dineInOrders = keepActivePlusRecent(state.dineInOrders,
      order => !['completed', 'rejected', 'cancelled'].includes(order.status), PRUNE_CAPS.orderHistory);
  }
  if (Array.isArray(state.taxiRides)) {
    state.taxiRides = keepActivePlusRecent(state.taxiRides,
      ride => !['completed', 'cancelled', 'failed'].includes(ride.stage), PRUNE_CAPS.orderHistory);
  }
  if (Array.isArray(state.taxiStats) && state.taxiStats.length > PRUNE_CAPS.taxiStats) {
    state.taxiStats = state.taxiStats.slice(-PRUNE_CAPS.taxiStats);
  }
  if (Array.isArray(state.socialCommandReceipts) && state.socialCommandReceipts.length > PRUNE_CAPS.socialHistory * 2) {
    state.socialCommandReceipts = state.socialCommandReceipts.slice(-PRUNE_CAPS.socialHistory * 2);
  }

  // One heist run per gang per day was kept forever.
  const heistRuns = (state as { heistRuns?: Record<string, { day?: number; settled?: boolean }> }).heistRuns;
  if (heistRuns) {
    for (const [key, run] of Object.entries(heistRuns)) {
      if (run?.settled && (run.day ?? today) < today - 1) delete heistRuns[key];
    }
  }

  // Community Aid ledger: fold rolled-off entries into lifetime totals
  // before dropping them. Today's entries always stay (the unemployed
  // support duplicate-payment guard scans today's ledger).
  const aid = state.communityAid as {
    ledger?: { day?: number; amount?: number; reason?: string }[];
    ledgerTotals?: Record<string, number>;
    reviews?: unknown[];
  } | undefined;
  if (aid && Array.isArray(aid.ledger) && aid.ledger.length > PRUNE_CAPS.aidLedger) {
    const keepFrom = aid.ledger.length - PRUNE_CAPS.aidLedger;
    const dropped = aid.ledger.filter((entry, index) => index < keepFrom && (entry.day ?? today) < today);
    if (dropped.length) {
      const totals = aid.ledgerTotals ??= {};
      for (const entry of dropped) {
        if (entry.reason && Number.isFinite(entry.amount)) {
          totals[entry.reason] = (totals[entry.reason] || 0) + (entry.amount as number);
        }
      }
      const drop = new Set(dropped);
      aid.ledger = aid.ledger.filter(entry => !drop.has(entry));
    }
  }
  if (aid && Array.isArray(aid.reviews) && aid.reviews.length > PRUNE_CAPS.aidReviews) {
    aid.reviews = aid.reviews.slice(-PRUNE_CAPS.aidReviews);
  }

  // Per-resident growth: relationships, crime history, bills, contacts.
  const playerIds = new Set(Object.keys(state.players || {}));
  for (const actor of [...Object.values(state.players || {}), ...Object.values(state.npcs || {})]) {
    if (actor.relationships) {
      const entries = Object.entries(actor.relationships);
      for (const [, relation] of entries) {
        if (Array.isArray(relation.memories) && relation.memories.length > PRUNE_CAPS.relationshipMemories) {
          relation.memories = relation.memories.slice(-PRUNE_CAPS.relationshipMemories);
        }
        if (Array.isArray(relation.history) && relation.history.length > PRUNE_CAPS.relationshipHistory) {
          relation.history = relation.history.slice(-PRUNE_CAPS.relationshipHistory);
        }
      }
      if (entries.length > PRUNE_CAPS.relationshipsPerActor) {
        const protectedStatus = ['married', 'dating', 'partner', 'family', 'engaged'];
        const score = ([id, relation]: [string, (typeof entries)[number][1]]) =>
          (playerIds.has(id) || protectedStatus.includes(relation.status) ? 1e9 : 0)
          + Math.abs((relation.trust ?? 35) - 35)
          + Math.abs(relation.affection ?? 0)
          + (relation.memories?.length || 0)
          + (relation.conversations || 0);
        const keep = new Set([...entries].sort((a, b) => score(b) - score(a)).slice(0, PRUNE_CAPS.relationshipsPerActor).map(([id]) => id));
        for (const [id] of entries) if (!keep.has(id)) delete actor.relationships[id];
      }
    }
    if (Array.isArray(actor.crimeMemory) && actor.crimeMemory.length) {
      for (const memory of actor.crimeMemory) {
        if (Array.isArray(memory.witnessIds) && memory.witnessIds.length > PRUNE_CAPS.crimeWitnesses) {
          memory.witnessIds = memory.witnessIds.slice(-PRUNE_CAPS.crimeWitnesses);
        }
        if (memory.resolvedAt === undefined && now - memory.at > COLD_CASE_MINUTES) {
          memory.resolvedAt = now; // cold case: no longer active evidence
        }
      }
      if (actor.crimeMemory.length > PRUNE_CAPS.crimeMemoryPerActor) {
        actor.crimeMemory = keepActivePlusRecent(
          actor.crimeMemory,
          memory => memory.identified && memory.resolvedAt === undefined,
          Math.max(0, PRUNE_CAPS.crimeMemoryPerActor - actor.crimeMemory.filter(m => m.identified && m.resolvedAt === undefined).length),
        );
      }
    }
    if (Array.isArray(actor.bills) && actor.bills.length > PRUNE_CAPS.paidBillsPerActor) {
      actor.bills = keepActivePlusRecent(
        actor.bills,
        bill => bill.status !== 'paid',
        PRUNE_CAPS.paidBillsPerActor,
      );
    }
    if (Array.isArray(actor.contacts) && actor.contacts.length > PRUNE_CAPS.contactsPerActor) {
      actor.contacts = [...new Set(actor.contacts)].slice(-PRUNE_CAPS.contactsPerActor);
    }
  }
}
