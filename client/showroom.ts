import type { Actor, WorldState } from '../shared/types';
import { vehiclePurchaseStatus } from '../shared/vehicle-economy';
import { SHOWROOM_ID, VEHICLE_CATALOGUE, vehicleGroup } from '../shared/vehicle-catalogue';
import './showroom.css';

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
const money = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`;

/** Compact model silhouettes keep the same paint and body types as the world. */
export function showroomVehicleArt(kind: string, color: number): string {
  const paint = `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
  const bike = kind === 'motorcycle' || kind === 'scooter';
  const body = bike
    ? `<circle cx="28" cy="56" r="12"/><circle cx="96" cy="56" r="12"/><g fill="none" stroke="#c2d1c9" stroke-width="4"><path d="m28 56 22-25 24 25H28l24-20 13 20m31 0L84 23h-9"/></g>${kind === 'scooter' ? `<path d="M35 43h26v13H46l-9-6zm35-2 7-24h10l-5 32H65z" fill="${paint}"/><path d="M42 31h22v7H42z" fill="#344349"/>` : `<path d="m46 29 9-7 20 9-7 11H48z" fill="${paint}"/><path d="M38 28h21v7H38z" fill="#344349"/><path d="m84 25 11 4-7 8" fill="${paint}"/>`}`
    : `<circle cx="30" cy="55" r="11"/><circle cx="96" cy="55" r="11"/><path d="M11 38 29 31l13-17h${kind === 'sedan' ? '36l18 17 21 7' : kind === 'supercar' ? '40l14 17 22 7' : kind === 'muscle' ? '34l16 17 22 7' : '32l15 17 21 7'}v18H11z" fill="${paint}"/><path d="m44 19-9 14h23V19zm20 0v14h20L72 19z" fill="#385966"/><path d="M15 40h9v6h-9m80-7h10v6H95" fill="#ffe4a4"/><path d="M13 54h94" stroke="#b9cac2" stroke-width="4"/><circle cx="30" cy="55" r="5" fill="#b9cac2"/><circle cx="96" cy="55" r="5" fill="#b9cac2"/>`;
  return `<svg class="showroom-vehicle-art" viewBox="0 0 124 76" aria-hidden="true"><ellipse cx="62" cy="67" rx="53" ry="4" fill="#12252b" opacity=".23"/><g fill="#23323a">${body}</g></svg>`;
}

export function renderShowroomCatalogue(state: WorldState, player: Actor, inPerson = false): string {
  const funds = player.cash + player.bank;
  return `<section class="showroom-catalogue" aria-label="Car and bike showroom"><div class="app-intro"><span class="eyebrow">NAGAR AUTO &amp; BIKE</span><h2>Your next ride.</h2><p>One showroom for cars, motorcycles and scooters. Every model is on the showroom floor. Stand beside a display model or visit the sales counter to buy.</p></div>${inPerson ? '' : `<button type="button" class="btn btn-primary btn-full" data-action="waypoint" data-id="${SHOWROOM_ID}">Find the showroom</button>`}<div class="showroom-funds"><span>Available funds<strong>${money(funds)}</strong></span><small>${money(player.cash)} cash<br>${money(player.bank)} bank</small></div><p class="showroom-payment-note">Pay from cash first, then bank savings. Your purchase is registered to you and parked outside.</p><div class="showroom-models">${(['Cars','Bikes','Scooters'] as const).map(group => `<h3 class="showroom-group">${group}</h3>` + VEHICLE_CATALOGUE.filter(model => vehicleGroup(model) === group).map(model => {
    const owned = state.vehicles.some(vehicle => vehicle.ownerId === player.id && vehicle.modelId === model.id);
    const status = vehiclePurchaseStatus(state, player, model.id);
    const shortfall = Math.max(0, model.price-funds);
    const explanation = owned ? 'Registered to you. Locate it in your vehicles below.' : shortfall ? `Save ${money(shortfall)} more. ${player.zone === SHOWROOM_ID ? 'Complete your purchase at the sales counter.' : 'Visit the showroom when you are ready.'}` : status.reason;
    return `<article class="showroom-model" data-model-id="${model.id}"><div class="showroom-model-art">${showroomVehicleArt(model.kind,model.color)}<span>${owned ? 'OWNED' : esc(model.kind === 'hatchback' ? 'COMPACT CAR' : model.kind.toUpperCase())}</span></div><div class="showroom-model-copy"><h3>${esc(model.name)}</h3><p>${esc(model.description)}</p><p class="showroom-specs">${model.power} hp · ${model.topSpeed} km/h top speed</p><strong class="showroom-price">${money(model.price)}</strong><button type="button" class="btn btn-full ${status.ready ? 'btn-primary' : ''}" data-action="vehicle-purchase" data-model-id="${model.id}" aria-label="${owned ? 'Owned' : 'Buy'} ${esc(model.name)}" ${status.ready ? '' : 'disabled'}>${owned ? 'Owned' : `Buy for ${money(model.price)}`}</button><small class="showroom-model-status" role="status">${esc(explanation)}</small></div></article>`;
  }).join('')).join('')}</div></section>`;
}
