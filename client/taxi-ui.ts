import type { Actor, WorldState } from '../shared/types';
import { TOWN, building } from '../shared/world';
import { activeTaxiRide, taxiQuote } from '../shared/taxis';
import { taxiStats } from '../shared/taxi-stats';
import { medicalJourney, medicalJourneyStatus } from './emergency-ui';

const escape = (text: string) => text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
const money = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`;
const button = (text: string, action: string, attrs = '') => `<button type="button" class="btn btn-full" data-action="${action}" ${attrs}>${text}</button>`;


function renderTaxiStats(state: WorldState): string {
  const stats = taxiStats(state), t = stats.today;
  const max = Math.max(1, ...stats.last7Days.map(d => d.rides));
  return `<section class="taxi-stats" data-taxi-stats aria-label="Taxi statistics today">
    <div class="section-heading"><h3>📊 Aaj ki taxi report</h3><span>Day ${t.day + 1}</span></div>
    <div class="taxi-stat-grid">
      <div><strong data-taxi-passengers>${t.passengers}</strong><small>logon ne taxi li</small></div>
      <div><strong data-taxi-rides>${t.rides}</strong><small>rides complete</small></div>
      <div><strong>${money(t.earnings)}</strong><small>kamai</small></div>
      <div><strong>${money(t.avgFare)}</strong><small>avg fare</small></div>
      <div><strong>${t.avgWait} min</strong><small>avg wait</small></div>
      <div><strong data-taxi-cancelled>${t.cancelled}</strong><small>cancelled</small></div>
    </div>
    ${stats.cancelReasons.length ? `<p class="muted small-text">Cancel wajah: ${stats.cancelReasons.map(r => `${escape(r.reason)} ×${r.count}`).join(' · ')}</p>` : ''}
    <h4>Driver leaderboard (aaj)</h4>
    ${stats.drivers.length ? stats.drivers.map((d, i) => `<p class="taxi-row"><span>${i + 1}. ${escape(d.name)}</span><b>${d.rides} rides · ${money(d.earnings)}</b></p>`).join('') : '<p class="muted small-text">Aaj abhi koi ride complete nahi hui.</p>'}
    <h4>Pichhle 7 din</h4>
    <div class="taxi-chart" role="img" aria-label="Last 7 days taxi rides">${stats.last7Days.map(d => `<div class="taxi-bar"><i style="height:${Math.max(4, Math.round(d.rides / max * 100))}%"></i><b>${d.rides}</b><small>D${d.day + 1}</small></div>`).join('')}</div>
    <h4>Live taxis ${stats.queued ? `· ${stats.queued} queue me` : ''}</h4>
    ${stats.live.length ? stats.live.map(l => `<p class="taxi-row"><span>🚕 ${escape(l.vehicle)} · ${escape(l.driver)}</span><b>${escape(l.stage)}</b></p><p class="muted small-text">${escape(l.passenger)} → ${escape(building(l.destinationId)?.name || l.destinationId)}</p>`).join('') : '<p class="muted small-text">Abhi koi taxi ride chal nahi rahi.</p>'}
  </section>`;
}

/** Taxi app owns the controls; all payments, boarding and routes are server validated. */
export function renderTaxi(state: WorldState, player: Actor, connected = true): string {
  const medical = medicalJourney(state, player);
  if (medical || player.medicalIncidentId) {
    const medic = state.npcs[medical?.responderId || ''];
    const ambulance = state.vehicles.find(vehicle => vehicle.id === medical?.vehicleId);
    return `<section class="taxi-panel" data-medical-journey aria-label="Your ambulance">
      <div class="section-heading"><h3>🚑 Your ambulance</h3><span>Hospital transport</span></div>
      <p role="status" data-medical-status>${escape(medical ? medicalJourneyStatus(medical) : 'Medical assistance is in progress')}</p>
      <p>${escape(building('hospital')?.name || 'Hospital')}${medic ? `<br><small>Medic: ${escape(medic.name)}</small>` : ''}${ambulance ? `<br><small>${escape(ambulance.name)}</small>` : ''}</p>
      <p class="muted small-text">The medic handles pickup, the ambulance journey and admission for treatment.</p>
      ${!connected ? '<p role="status">Reconnecting to your medical crew…</p>' : state.speed <= 0 ? '<p role="status">Resume the town to continue medical transport.</p>' : ''}
    </section>`;
  }
  const unavailable = !connected || player.online === false || state.speed <= 0 || (player.intoxication?.blackoutUntil || 0) > state.minutes;
  const ride = state.taxiRides?.find(item => item.passengerId === player.id && activeTaxiRide(item));
  if (ride) {
    const driver = state.npcs[ride.driverId || ''];
    const onboard = ride.boardedAt !== undefined;
    const statuses = {
      queued: 'Waiting for a free taxi and a rested driver',
      collecting_driver: 'Your driver is walking to the taxi',
      to_pickup: 'Your taxi is driving to the pickup bay',
      waiting_pickup: 'Your taxi has arrived. Walk beside the yellow car to board.',
      to_destination: ride.stopRequested ? 'Your driver is finding a safe place to stop' : 'You are on the way',
      dropping_off: 'Parking safely for drop-off',
      completed: 'Arrived', cancelled: 'Cancelled', failed: 'Trip ended',
    };
    const eta = Math.max(0, Math.ceil(ride.deadline - state.minutes)); const arrivalEta = ride.etaMinutes ?? eta;
    const vehicle = state.vehicles.find(vehicle => vehicle.id === ride.vehicleId);
    const canBoard = !unavailable && (ride.stage === 'waiting_pickup' || ride.stage === 'to_pickup') && !!vehicle && ((player.zone === 'town' && (Math.hypot(player.x-vehicle.x,player.y-vehicle.y) <= 8 || Math.hypot(player.x-ride.pickup.x,player.y-ride.pickup.y) <= 8)) || player.zone === ride.pickup.buildingId)
      && !player.vehicle && player.needs.health >= 30 && player.jailUntil <= state.minutes && player.hospitalUntil <= state.minutes;
    return `<section class="taxi-panel" data-taxi-ride="${escape(ride.id)}" aria-label="Your taxi">
      <div class="section-heading"><h3>🚕 Your taxi</h3><span>${money(ride.fare)} reserved</span></div>
      <p role="status" data-taxi-status>${statuses[ride.stage]}</p>
      <p>${escape(building(ride.destinationId)?.name || ride.destinationId)}${driver ? `<br><small>Driver: ${escape(driver.name)}</small>` : ''}</p>
      ${onboard ? `<p class="muted small-text">Your driver handles the journey. The car stops safely before you get out.</p>${ride.stopRequested ? '' : button('Request a safe stop', 'taxi-stop', unavailable ? 'disabled' : '')}`
        : `<p class="muted small-text">${ride.stage === 'waiting_pickup' ? `Board within ${eta} game minutes. Walk beside the stopped taxi and press E / F, or use Board below.` : 'Taxi arriving in about ' + arrivalEta + ' game minutes. Walk to the pickup marker; your car will stop in a safe bay.'} Cancellation before boarding returns your full fare.</p>${button('Show pickup bay', 'taxi-pickup-waypoint')}${ride.stage === 'waiting_pickup' ? button('Board taxi', 'taxi-board', canBoard ? '' : 'disabled') : ''}${button('Cancel taxi · full refund', 'taxi-cancel', unavailable ? 'disabled' : '')}`}
      </section>${renderTaxiStats(state)}`;
  }
  const last = (state.taxiRides || []).filter(item => item.passengerId === player.id && !activeTaxiRide(item) && item.stage !== 'completed')
    .sort((a, b) => b.stageAt - a.stageAt)[0];
  const lastOutcome = last && state.minutes - last.stageAt < 240
    ? `<p role="status" data-taxi-outcome>${escape(last.failure || 'Your last taxi booking ended.')}${last.refundedAt !== undefined ? ` ${money(last.fare)} refunded.` : ''}</p>` : '';
  const destinations = TOWN.buildings.filter(place => place.id === player.home || !['home', 'playerhome'].includes(place.kind));
  destinations.sort((a, b) => a.id === player.home ? -1 : b.id === player.home ? 1 : a.name.localeCompare(b.name));
  return `<section class="taxi-panel" aria-label="Book a taxi" data-taxi-booking>
    <div class="section-heading"><h3>🚕 Book a taxi</h3><span>Two real town cabs</span></div>
    ${lastOutcome}
    <p class="muted small-text">A driver collects you from a marked bay and drives you to your destination. ${money(25)} plus ${money(3)} per started 10 road steps. Drivers can be busy or taking a break.</p>
    ${destinations.map(place => {
      const quote = taxiQuote(state, player, place.id), affordable = quote.ready && player.cash + player.bank >= quote.fare;
      return `<article class="product-card" data-taxi-destination="${escape(place.id)}"><span class="product-icon" aria-hidden="true">${place.id === player.home ? '🏠' : '📍'}</span><div><strong>${escape(place.id === player.home ? `${place.name} · Home` : place.name)}</strong><small>${quote.ready ? `${money(quote.fare)} · ${Math.ceil(quote.distance)} road steps` : escape(quote.reason)}</small></div><button type="button" class="btn buy-button" data-action="book-taxi" data-destination-id="${escape(place.id)}" ${affordable && !unavailable ? '' : 'disabled'} aria-label="Book taxi to ${escape(place.name)}">Book</button></article>`;
    }).join('')}
    <p class="muted small-text">Your fare is reserved from cash, then bank. Cancel before boarding for a full refund. A missed pickup also refunds automatically.</p>
    </section>${renderTaxiStats(state)}`;
}
