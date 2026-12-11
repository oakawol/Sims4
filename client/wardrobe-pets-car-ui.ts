import type { Actor, Animal, Vehicle, WorldState } from '../shared/types';
import { CAREERS, building } from '../shared/world';
import { currentOutfit, ownedOutfits, uniformForRole, type Outfit } from '../shared/clothing';
import { canDriveVehicle } from '../shared/vehicle-economy';
import { vehicleRepairCost } from '../shared/vehicle-damage';
import { FUEL_LOW_PERCENT, REPAIR_LOW_PERCENT } from '../shared/vehicle-service';
import { clothingArt } from './clothing-ui';
import { petFoodCount, petHunger, petInteractionProblem } from './pet-ui';
import { renderShowroomCatalogue, showroomVehicleArt } from './showroom';
import './wardrobe-pets-car.css';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const money = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const clampPct = (v: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(v) ? v : 0)));
const VEHICLE_LABELS: Record<string,string> = { car:'Compact car', hatchback:'Hatchback', sedan:'Sedan', suv:'SUV', van:'Van', pickup:'Pickup', auto:'Auto rickshaw', motorcycle:'Motorcycle', bike:'Motorcycle', scooter:'Scooter', police:'Police car', sports:'Performance coupe', school_bus:'School bus', muscle:'V8 muscle car', supercar:'Supercar', ambulance:'Ambulance', fireengine:'Fire engine', fire:'Fire engine' };
const vehicleLabel = (kind: string) => VEHICLE_LABELS[kind] || 'Compact car';
const hex = (n: number) => `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;

/** SVG progress ring; value is a real 0-100 stat, never decorative data. */
export function healthRing(value: number, label: string, tone: 'good' | 'warn' | 'bad', center: string): string {
  const pct = clampPct(value), r = 30, c = 2 * Math.PI * r;
  return `<span class="wpc-ring wpc-ring-${tone}" role="meter" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><svg viewBox="0 0 72 72" aria-hidden="true"><circle class="wpc-ring-track" cx="36" cy="36" r="${r}"/><circle class="wpc-ring-fill" cx="36" cy="36" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - pct / 100)).toFixed(1)}"/></svg><span class="wpc-ring-center">${center}</span></span>`;
}
const toneFor = (pct: number, warnAt: number): 'good' | 'warn' | 'bad' => pct <= warnAt / 2 ? 'bad' : pct <= warnAt ? 'warn' : 'good';

/* ---------------- Wardrobe: fashion-store outfit preview ---------------- */

function outfitCard(outfit: Outfit, player: Actor): string {
  const wearing = currentOutfit(player)?.id === outfit.id;
  const tag = outfit.role ? `${CAREERS[outfit.role].name} uniform` : outfit.gang ? 'Gang colours' : 'Everyday';
  return `<article class="wpc-outfit${wearing ? ' is-wearing' : ''}" data-owned-outfit="${esc(outfit.id)}">
    <div class="wpc-outfit-art" style="--garment:${hex(outfit.color)}">${clothingArt(outfit)}<span class="wpc-outfit-tag">${esc(tag)}</span>${wearing ? '<span class="wpc-wearing-badge">Wearing</span>' : ''}</div>
    <div class="wpc-outfit-copy"><strong>${esc(outfit.name)}</strong><small>${esc(outfit.description)}</small>
    <div class="wpc-outfit-actions"><button type="button" class="btn ${wearing ? 'btn-quiet' : 'btn-primary'}" data-action="clothing-wear" data-outfit-id="${esc(outfit.id)}" aria-label="Wear ${esc(outfit.name)}" aria-pressed="${wearing}">${wearing ? 'Wearing' : 'Wear'}</button>
    <button type="button" class="btn btn-quiet" data-action="app" data-app="contacts" aria-label="Gift ${esc(outfit.name)} to a contact" title="Open a contact chat, then use Gift — they decide whether to accept and wear it">Gift</button></div></div></article>`;
}

export function wardrobeAppHtml(player: Actor, avatarHtml: string): string {
  const owned = ownedOutfits(player), current = currentOutfit(player);
  const uniform = player.role ? uniformForRole(player.role) : undefined;
  const uniformOwned = !!uniform && owned.some(o => o.id === uniform.id);
  const everyday = owned.filter(o => !o.role), uniforms = owned.filter(o => o.role);
  const previewArt = current ? clothingArt(current) : '';
  return `<section class="wpc wpc-wardrobe" aria-label="Wardrobe">
    <header class="wpc-store-head"><span class="eyebrow">WARDROBE · RANG TAILORS</span><h2>Your look, sorted.</h2>
    <div class="wpc-chips"><span>${owned.length} owned</span><span>${uniforms.length} uniform${uniforms.length === 1 ? '' : 's'}</span><span>Cash ${money(player.cash)}</span></div></header>
    <div class="wardrobe-preview wpc-preview" style="--garment:${current ? hex(current.color) : '#8a7a5c'}">
      <div class="wpc-preview-stage">${avatarHtml}${previewArt ? `<span class="wpc-preview-garment" aria-hidden="true">${previewArt}</span>` : ''}</div>
      <div class="wpc-preview-copy"><small>${player.autoWorkOutfit ? 'ON DUTY · UNIFORM ON' : 'NOW WEARING'}</small><strong>${esc(player.name)}</strong>
      <span>${esc(current?.name || 'Arrival outfit')}${player.autoWorkOutfit ? ' · on duty' : ''}${current ? ` · ${esc(current.description)}` : ''}</span>
      ${current ? '<button type="button" class="btn btn-quiet" data-action="clothing-wear" data-outfit-id="">Wear arrival outfit</button>' : ''}</div>
    </div>
    ${uniform ? `<div class="wpc-uniform ${uniformOwned ? 'is-ready' : 'is-missing'}" data-uniform="${esc(uniform.id)}">
      <span class="wpc-uniform-art">${clothingArt(uniform)}</span>
      <div><small>WORK UNIFORM · ${esc(CAREERS[uniform.role!].name).toUpperCase()}</small><strong>${esc(uniform.name)}</strong>
      <span>${uniformOwned ? 'Ready for your shift — worn automatically on duty, everyday outfit returns after.' : `Required for your job · ${money(uniform.price)} at Rang Tailors. Buy it before your next shift to avoid a dress-code warning.`}</span></div>
      ${uniformOwned ? `<button type="button" class="btn btn-quiet" data-action="clothing-wear" data-outfit-id="${esc(uniform.id)}">Preview</button>` : '<button type="button" class="btn btn-primary" data-action="app" data-app="tailor">Buy uniform</button>'}
    </div>` : ''}
    <div class="section-heading"><h3>Your collection</h3><span>${owned.length} purchased</span></div>
    ${owned.length ? `${everyday.length ? `<h4 class="wpc-group">Everyday</h4><div class="wpc-outfit-grid">${everyday.map(o => outfitCard(o, player)).join('')}</div>` : ''}${uniforms.length ? `<h4 class="wpc-group">Uniforms</h4><div class="wpc-outfit-grid">${uniforms.map(o => outfitCard(o, player)).join('')}</div>` : ''}`
      : '<div class="clothing-empty"><span aria-hidden="true">＋</span><h3>Your wardrobe starts here.</h3><p>No purchased clothes yet. Visit Rang Tailors to find your first outfit.</p></div>'}
    <p class="wpc-note">Gift a look: open a contact chat and tap Gift — clothes from your bag can be gifted, and they decide whether to wear them.</p>
    <button type="button" class="btn btn-primary btn-full" data-action="app" data-app="tailor">Browse Rang Tailors</button>
    <button type="button" class="btn btn-quiet btn-full" data-action="waypoint" data-id="tailor">Find Rang Tailors</button>
  </section>`;
}

/* ---------------- Pets: health rings, feed / play / vet ---------------- */

export const VET_FEE = 200;
export function petWellbeing(pet: Animal): { pct: number; label: string } {
  const pct = petHunger(pet);
  return { pct, label: pct >= 70 ? 'Thriving' : pct >= 40 ? 'Doing fine' : pct >= 20 ? 'Hungry' : 'Needs care' };
}

function petCard(state: WorldState, player: Actor, pet: Animal, connected: boolean): string {
  const mine = pet.owner === player.id, food = petFoodCount(player);
  const problem = petInteractionProblem(state, player, pet, connected);
  const { pct, label } = petWellbeing(pet);
  const location = pet.zone === 'town' ? 'Town streets' : building(pet.zone)?.name || 'Indoors';
  const nearHospital = player.zone === 'hospital' || (player.zone === 'town' && (() => { const d = building('hospital')?.door; return !!d && Math.hypot(player.x - d.x, player.y - d.y) <= 6; })());
  const actions = !pet.owner
    ? `<button type="button" class="btn btn-primary wpc-pet-main" data-action="pet" data-id="${esc(pet.id)}" data-mode="adopt" ${problem ? 'disabled' : ''} aria-label="Adopt ${esc(pet.name)}">Adopt</button>`
    : mine ? `<div class="wpc-pet-actions">
        <button type="button" class="btn btn-primary" data-action="pet" data-id="${esc(pet.id)}" data-mode="feed" ${problem || food < 1 ? 'disabled' : ''} aria-label="Feed ${esc(pet.name)}" title="${food < 1 ? 'No pet food in your bag — buy some at Gupta Kirana' : 'Uses one portion of pet food'}">Feed${food ? ` · ${food}` : ''}</button>
        <button type="button" class="btn btn-quiet" data-action="pet" data-id="${esc(pet.id)}" data-mode="play" ${problem ? 'disabled' : ''} aria-label="Play ${esc(pet.name)}">Play</button>
        <button type="button" class="btn btn-quiet" data-action="pet" data-id="${esc(pet.id)}" data-mode="vet" ${problem || !nearHospital ? 'disabled' : ''} aria-label="Vet checkup for ${esc(pet.name)}" title="${nearHospital ? `Vet checkup at Community Hospital · ${money(VET_FEE)}` : 'Bring your companion beside Community Hospital for a vet checkup'}">Vet · ${money(VET_FEE)}</button>
      </div>` : '';
  return `<article class="animal-card wpc-pet" data-pet-id="${esc(pet.id)}">
    ${healthRing(pct, `${pet.name} hunger`, toneFor(pct, 40), `<span aria-hidden="true">${pet.kind === 'dog' ? '🐕' : '🐈'}</span><b>${pct}</b>`)}
    <div class="wpc-pet-copy"><strong>${esc(pet.name)}</strong>
    <small>${mine ? 'Your companion' : pet.owner ? 'Has a home' : 'Looking for a home'} · ${esc(location)}</small>
    <p>${esc(pet.activity)}</p>
    <span class="wpc-pet-status wpc-status-${toneFor(pct, 40)}">${label} · fullness ${pct}/100</span>
    ${(!pet.owner || mine) && problem ? `<small class="pet-interaction-status" role="status">${esc(problem)}</small>` : ''}
    ${mine && !nearHospital ? '<small class="wpc-pet-hint">Vet checkups happen beside Community Hospital.</small>' : ''}</div>
    <div class="animal-actions wpc-pet-side"><button type="button" class="icon-button" data-action="locate-pet" data-id="${esc(pet.id)}" aria-label="Locate ${esc(pet.name)}" title="GPS pin">📍</button>${actions}</div>
  </article>`;
}

export function petsAppHtml(state: WorldState, player: Actor, connected: boolean): string {
  const animals = [...state.animals].sort((a, b) => Number(b.owner === player.id) - Number(a.owner === player.id));
  const mine = animals.filter(a => a.owner === player.id);
  return `<section class="wpc wpc-pets" aria-label="Pets">
    <header class="wpc-store-head"><span class="eyebrow">LITTLE COMPANIONS</span><h2>Who's a good friend?</h2>
    <div class="wpc-chips"><span>${mine.length} yours</span><span>Pet food × ${petFoodCount(player)}</span><span>Vet ${money(VET_FEE)}</span></div>
    <p class="wpc-note">Walk beside a companion to adopt, feed or play. Rings show fullness — feed before it runs low, and take them beside Community Hospital for a vet checkup.</p></header>
    ${animals.map(pet => petCard(state, player, pet, connected)).join('') || '<p class="muted">No companions are currently in this town.</p>'}
    <button type="button" class="btn btn-full" data-action="waypoint" data-id="grocer">Find pet food · Gupta Kirana</button>
    <button type="button" class="btn btn-quiet btn-full" data-action="waypoint" data-id="hospital">Vet · Community Hospital</button>
  </section>`;
}

/* ---------------- Car: Tesla-style vehicle hero ---------------- */

function meter(label: string, pct: number, warnAt: number, hint: string): string {
  const v = clampPct(pct);
  return `<div class="wpc-meter wpc-meter-${toneFor(v, warnAt)}"><div><span>${label}</span><strong>${v}%</strong></div>
  <span class="wpc-meter-track" role="meter" aria-label="${label} ${v} percent" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v}"><i style="width:${v}%"></i></span><small>${esc(hint)}</small></div>`;
}

function vehicleCard(state: WorldState, player: Actor, v: Vehicle, connected: boolean): string {
  const near = player.zone === v.zone && Math.hypot(v.x - player.x, v.y - player.y) <= 3;
  const assigned = canDriveVehicle(state, player, v);
  const ownership = v.ownerId === player.id ? 'Owned by you' : v.assignedTo === player.id ? 'Your assigned workplace vehicle' : v.companyId ? 'Workplace vehicle' : v.ownerId ? 'Privately owned' : 'Town vehicle';
  const job = (state.patelRepairs || []).find(j => j.vehicleId === v.id && ['queued', 'mechanic-coming', 'repairing'].includes(j.status));
  const repairCost = vehicleRepairCost(v);
  const garageDoor = building('garage')?.door;
  const atPatel = v.zone === 'town' && !!garageDoor && Math.hypot(v.x - garageDoor.x, v.y - garageDoor.y) <= 9
    && player.zone === 'town' && (player.vehicle === v.id || Math.hypot(player.x - v.x, player.y - v.y) <= 4.5);
  const mine = v.ownerId === player.id || v.assignedTo === player.id;
  return `<article class="vehicle-card wpc-vehicle" data-vehicle-id="${esc(v.id)}">
    <div class="vehicle-card-title">${showroomVehicleArt(v.kind, v.color)}<div><strong>${esc(v.name)}</strong>
    <small>${esc(vehicleLabel(v.kind))} · ${v.driver ? v.driver === player.id ? 'You are driving' : 'Occupied' : 'Parked'}${v.zone !== 'town' ? ` · ${esc(building(v.zone)?.name || 'Indoors')}` : ''}</small>
    <span class="vehicle-ownership">${ownership}</span></div>
    <button type="button" class="icon-button wpc-gps" data-action="locate-vehicle" data-id="${esc(v.id)}" aria-label="Locate ${esc(v.name)}" title="GPS pin">📍</button></div>
    <div class="wpc-meters">${meter('Fuel', v.fuel, FUEL_LOW_PERCENT, v.fuel <= FUEL_LOW_PERCENT ? 'Low — refuel at Indore Petrol Pump' : `Refill before ${FUEL_LOW_PERCENT}%`)}
    ${meter('Condition', v.health, REPAIR_LOW_PERCENT, v.health < REPAIR_LOW_PERCENT ? `Dented — Patel Motors full repair ${money(repairCost)}` : 'Road-ready')}</div>
    ${job ? `<p class="wpc-repair-status" role="status">🔧 Patel Motors: ${job.status === 'repairing' ? 'repairing now' : job.status === 'mechanic-coming' ? 'mechanic coming out' : 'in the repair queue'} · ${money(job.cost)} reserved</p>` : ''}
    <div class="wpc-vehicle-actions">
    ${!player.vehicle && !v.driver ? `<button type="button" class="btn btn-primary" data-action="enter-vehicle" data-id="${esc(v.id)}" ${near && assigned && connected && !player.ridingVehicleId ? '' : 'disabled'} title="${v.companyId === 'taxi' ? 'Book a passenger ride in Taxi.' : assigned ? 'Walk beside this vehicle to drive.' : 'This workplace vehicle is assigned to another employee.'}">Get in</button>` : ''}
    ${mine && !job && repairCost > 0 ? `<button type="button" class="btn btn-quiet" data-action="vehicle-service" data-service="repair" data-id="${esc(v.id)}" ${atPatel && connected ? '' : 'disabled'} title="${atPatel ? `Full repair at Patel Motors · ${money(repairCost)}` : 'Bring this vehicle to the Patel Motors repair bay first'}">Patel repair · ${money(repairCost)}</button>` : ''}
    ${mine && v.fuel < 99.5 ? '<button type="button" class="btn btn-quiet" data-action="waypoint" data-id="petrol">Petrol pump</button>' : ''}
    </div></article>`;
}

export function carAppHtml(state: WorldState, player: Actor, connected: boolean): string {
  const current = state.vehicles.find(v => v.id === player.vehicle);
  const vehicles = [...state.vehicles].sort((a, b) => Number(b.ownerId === player.id || b.assignedTo === player.id) - Number(a.ownerId === player.id || a.assignedTo === player.id));
  const hero = current || vehicles.find(v => v.ownerId === player.id || v.assignedTo === player.id);
  const heroJob = hero && (state.patelRepairs || []).find(j => j.vehicleId === hero.id && ['queued', 'mechanic-coming', 'repairing'].includes(j.status));
  return `<section class="wpc wpc-car" aria-label="Car">
    ${hero ? `<div class="wpc-car-hero" data-hero-vehicle="${esc(hero.id)}">
      <div class="wpc-car-hero-top"><span class="eyebrow">${current ? 'NOW DRIVING' : 'YOUR VEHICLE'}</span>
      <button type="button" class="icon-button wpc-gps" data-action="locate-vehicle" data-id="${esc(hero.id)}" aria-label="Locate ${esc(hero.name)}" title="GPS pin">📍</button></div>
      <div class="wpc-car-hero-art">${showroomVehicleArt(hero.kind, hero.color)}</div>
      <h2>${esc(hero.name)}</h2><p>${esc(vehicleLabel(hero.kind))} · ${hero.driver ? hero.driver === player.id ? 'You are driving' : 'Occupied' : 'Parked'}${hero.power ? ` · ${hero.power} hp` : ''}${hero.topSpeed ? ` · ${hero.topSpeed} km/h` : ''}</p>
      <div class="wpc-car-rings">${healthRing(hero.fuel, `Fuel ${clampPct(hero.fuel)} percent`, toneFor(hero.fuel, FUEL_LOW_PERCENT), `<b>${clampPct(hero.fuel)}%</b><small>Fuel</small>`)}
      ${healthRing(hero.health, `Condition ${clampPct(hero.health)} percent`, toneFor(hero.health, REPAIR_LOW_PERCENT), `<b>${clampPct(hero.health)}%</b><small>Health</small>`)}</div>
      ${heroJob ? `<p class="wpc-repair-status" role="status">🔧 Patel Motors repair ${heroJob.status === 'repairing' ? 'in progress' : heroJob.status} · ${money(heroJob.cost)}</p>`
        : hero.health < REPAIR_LOW_PERCENT ? `<p class="wpc-repair-status" role="status">Condition low — Patel Motors full repair ${money(vehicleRepairCost(hero))}.</p>`
        : hero.fuel <= FUEL_LOW_PERCENT ? '<p class="wpc-repair-status" role="status">Fuel low — head to Indore Petrol Pump.</p>' : '<p class="wpc-repair-status">All systems road-ready.</p>'}
      <div class="wpc-vehicle-actions">
      ${current ? '<button type="button" class="btn btn-primary" data-action="vehicle">Park and get out</button>' : ''}
      <button type="button" class="btn btn-quiet" data-action="waypoint" data-id="garage">Patel Motors</button>
      <button type="button" class="btn btn-quiet" data-action="waypoint" data-id="petrol">Petrol pump</button></div>
    </div>` : `<div class="wpc-car-hero"><span class="eyebrow">YOUR VEHICLE</span><h2>No ride yet.</h2><p>Browse the showroom below — your first car or bike will live here with fuel, health and a GPS pin.</p></div>`}
    ${renderShowroomCatalogue(state, player)}
    <div class="section-heading"><h3>Your vehicles &amp; town rides</h3><span>${vehicles.length}</span></div>
    <p class="muted small-text">Walk beside a parked vehicle to get in. Workplace vehicles stay assigned to their employee. Tap 📍 for a GPS pin to any vehicle.</p>
    ${vehicles.map(v => vehicleCard(state, player, v, connected)).join('')}
    <button type="button" class="btn btn-full" data-action="waypoint" data-id="garage">Find repair garage · Patel Motors</button>
  </section>`;
}
