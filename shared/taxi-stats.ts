import type { WorldState } from './types';
import { activeTaxiRide } from './taxis';

export interface TaxiDayStats {
  day: number; rides: number; passengers: number; earnings: number;
  avgFare: number; avgWait: number; cancelled: number;
}
export interface TaxiStats {
  today: TaxiDayStats;
  cancelReasons: { reason: string; count: number }[];
  drivers: { id: string; name: string; rides: number; earnings: number }[];
  last7Days: TaxiDayStats[];
  live: { vehicle: string; driver: string; passenger: string; stage: string; destinationId: string }[];
  queued: number;
}

/** Real ledger only: completed/cancelled entries recorded when a ride ends,
 * plus currently active rides for the live list. Nothing is estimated. */
export function taxiStats(state: WorldState): TaxiStats {
  const today = Math.floor(state.minutes / 1440);
  const entries = state.taxiStats || [];
  const dayStats = (day: number): TaxiDayStats => {
    const done = entries.filter(e => e.day === day && e.outcome === 'completed');
    const cancelled = entries.filter(e => e.day === day && e.outcome !== 'completed').length;
    const earnings = done.reduce((sum, e) => sum + e.fare, 0);
    return {
      day, rides: done.length,
      passengers: new Set(done.map(e => e.passengerId)).size,
      earnings,
      avgFare: done.length ? Math.round(earnings / done.length) : 0,
      avgWait: done.length ? Math.round(done.reduce((s, e) => s + e.waitMinutes, 0) / done.length) : 0,
      cancelled,
    };
  };
  const reasons = new Map<string, number>();
  for (const e of entries) if (e.day === today && e.outcome !== 'completed')
    reasons.set(e.category || 'Other', (reasons.get(e.category || 'Other') || 0) + 1);
  const byDriver = new Map<string, { rides: number; earnings: number }>();
  for (const e of entries) if (e.day === today && e.outcome === 'completed' && e.driverId) {
    const row = byDriver.get(e.driverId) || { rides: 0, earnings: 0 };
    row.rides++; row.earnings += e.fare; byDriver.set(e.driverId, row);
  }
  const name = (id?: string) => (id && (state.npcs[id]?.name || state.players[id]?.name)) || '—';
  const active = (state.taxiRides || []).filter(activeTaxiRide);
  return {
    today: dayStats(today),
    cancelReasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    drivers: [...byDriver].map(([id, row]) => ({ id, name: name(id), ...row }))
      .sort((a, b) => b.rides - a.rides || b.earnings - a.earnings),
    last7Days: Array.from({ length: 7 }, (_, i) => dayStats(today - 6 + i)),
    live: active.map(ride => ({
      vehicle: state.vehicles.find(v => v.id === ride.vehicleId)?.name || 'Waiting for cab',
      driver: name(ride.driverId), passenger: name(ride.passengerId),
      stage: ride.stage.replaceAll('_', ' '), destinationId: ride.destinationId,
    })),
    queued: active.filter(r => r.stage === 'queued').length,
  };
}
