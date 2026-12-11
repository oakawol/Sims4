import type { Actor, WorldState } from '../shared/types';
import { building } from '../shared/world';
import { gigEligibility, gigOnMainShift } from '../shared/gig-economy';
import { activeTaxiRide } from '../shared/taxis';

/** Ephemeral gig UI state: OTP draft survives the ~900ms phone re-render. */
export const gigUiState = { otp: '' };
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function gigPanelHtml(state: WorldState, player: Actor, mode: 'taxi' | 'food'): string {
  const elig = gigEligibility(state, player);
  const online = player.playerGigMode === mode;
  const onShift = gigOnMainShift(state, player);
  const offer = (state.gigOffers || []).find(o => o.playerId === player.id && o.kind === mode && o.status === 'pending');
  const ride = mode === 'taxi' ? (state.taxiRides || []).find(r => r.driverId === player.id && activeTaxiRide(r)) : undefined;
  const orders = mode === 'food' ? (state.foodOrders || []).filter(o => o.courierId === player.id && !['delivered', 'cancelled'].includes(o.status)) : [];
  const passenger = ride ? state.npcs[ride.passengerId] : offer?.passengerId ? state.npcs[offer.passengerId] : undefined;
  return `<section class="gig-panel" data-gig-panel="${mode}" aria-label="Earn Mode">
    <header><strong>${mode === 'taxi' ? '🚕 Taxi Captain · Earn Mode' : '🛵 Food Rider · Earn Mode'}</strong>
    <span>${online ? '🟢 Online' : '⚪ Offline'} · Aaj ₹${player.gigEarningsToday || 0}</span></header>
    ${!elig.vehicle ? `<p>Apni bike/scooter/car chahiye gig ke liye.</p>
      <button type="button" data-action="gig-buy-vehicle">Patel Motors / Car app — starter scooter dekho</button>`
    : onShift && !online ? `<p>Main job ki shift chal rahi hai — Earn Mode shift ke baad chalega.</p>
      <button type="button" disabled>Go Online (Earn Mode)</button>`
    : online ? `<p>${esc(elig.vehicle.name)} · ${mode === 'taxi' ? elig.tiers.join('/').toUpperCase() + ' duty' : 'Delivery duty (max 3 batched)'}</p>
      <button type="button" data-action="gig-offline">Go Offline</button>`
    : `<p>${esc(elig.vehicle.name)} ready hai. Off-shift side hustle shuru karo.</p>
      <button type="button" data-action="gig-online" data-mode="${mode}">Go Online (Earn Mode)</button>`}
    ${offer ? `<div class="gig-offer" data-gig-offer="${esc(offer.id)}">
      <strong>${mode === 'taxi' ? `Ride: ${esc(passenger?.name || 'Passenger')} → ${esc(building(offer.destinationId || '')?.name || 'Destination')}` : `Food order: ${esc(passenger?.name || 'Customer')}`}</strong>
      <span>₹${offer.fare || 0} · 15 second me decide karo</span>
      <button type="button" data-action="gig-accept" data-id="${esc(offer.id)}">Accept</button>
      <button type="button" data-action="gig-skip" data-id="${esc(offer.id)}">Skip</button></div>` : ''}
    ${ride ? `<div class="gig-active"><strong>${esc(passenger?.name || 'Passenger')} → ${esc(building(ride.destinationId)?.name || '')}</strong>
      <span>${ride.boardedAt !== undefined ? 'Passenger baitha hai — drop point par le jao (map pin laga hai)' : ride.stage === 'waiting_pickup' ? 'Passenger paas hai — uska OTP verify karo' : 'Pickup bay par jao (map pin laga hai)'}</span>
      ${ride.boardedAt === undefined ? `<label>Passenger OTP <input name="gig-otp" data-input="gig-otp" inputmode="numeric" maxlength="4" value="${esc(gigUiState.otp)}" placeholder="4-digit PIN"></label>
      <button type="button" data-action="gig-verify-otp">Verify OTP</button>` : ''}</div>` : ''}
    ${orders.length ? `<div class="gig-active"><strong>${orders.length} batched order${orders.length > 1 ? 's' : ''}</strong>
      <span>${orders.some(o => o.status === 'preparing') ? 'Aangan se parcel uthao' : 'Customer ko deliver karo'} · ${orders.map(o => esc(state.npcs[o.customerId]?.name || 'Customer')).join(', ')}</span></div>` : ''}
  </section>`;
}
