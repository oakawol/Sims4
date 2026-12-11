import type { Actor, WorldState } from '../shared/types';
import { building, FURNITURE_PRICES, TOWN } from '../shared/world';
import { ownsHome } from '../shared/housing';
import { PLAYER_WEEKLY_RENT } from '../shared/economy-constants';
import { assignedBed } from '../shared/beds';
import { petHunger } from './pet-ui';
import { childrenOf, childEligibility, legacyChildren, legacyReady, SCHOOL_FEE_WEEKLY, COLLEGE_FEE_WEEKLY } from '../shared/family-legacy';
import './home-app.css';

/**
 * My home — Apple Home / IKEA Interior Studio inspired residence app.
 * Pure render helpers + persistent module UI state so the ~900ms phone
 * re-render never resets the furniture filter or selection.
 * All legacy data-action hooks are preserved: home-waypoint, app
 * (inventory), waypoint (grocer), furniture, move/rotate/remove-furniture,
 * household-upgrade, social-move-out, property, aid.
 */

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const money = (n = 0) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export type HomeFurnitureFilter = 'all' | 'living' | 'kitchen' | 'bath_decor';

export const homeUiState: { homeFurnitureFilter: HomeFurnitureFilter; selectedFurnitureId: string } =
  { homeFurnitureFilter: 'all', selectedFurnitureId: '' };

export interface FurnitureMeta {
  kind: string;
  name: string;
  price: number;
  category: Exclude<HomeFurnitureFilter, 'all'>;
  perk: string;
  /** Bespoke SVG icon key — unique per item, furniture-accurate. */
  iconKey: string;
  /** Inner SVG path markup (24x24, stroke style). */
  paths: string;
  tint: string;
}

const META: Record<string, Omit<FurnitureMeta, 'kind' | 'price'>> = {
  king_bed: { name: 'King Family Double Bed', category: 'living', perk: 'Sleeps 3', iconKey: 'king_bed', tint: '#a78bfa',
    paths: '<path d="M3 18v-8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8"/><path d="M3 18h18M3 21v-3M21 21v-3"/><rect x="5" y="10" width="5" height="3" rx="1.5"/><rect x="14" y="10" width="5" height="3" rx="1.5"/>' },
  kids_bunk: { name: 'Kids Bunk Bed', category: 'living', perk: 'Sleeps 2', iconKey: 'kids_bunk', tint: '#f472b6',
    paths: '<path d="M5 3v18M19 3v18M5 8h14M5 16h14"/><rect x="7" y="5" width="5" height="3" rx="1"/><rect x="7" y="13" width="5" height="3" rx="1"/>' },
  bed: { name: 'Bed', category: 'living', perk: '+Rest', iconKey: 'bed', tint: '#818cf8',
    paths: '<path d="M3 18v-8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8"/><path d="M3 18h18M3 21v-3M21 21v-3"/><rect x="5" y="10" width="5" height="3" rx="1.5"/><path d="M12 13h7"/>' },
  desk: { name: 'Desk', category: 'living', perk: 'WFH / Study', iconKey: 'desk', tint: '#38bdf8',
    paths: '<rect x="7" y="3" width="10" height="7" rx="1"/><path d="M12 10v3M3 13h18M5 13v8M19 13v8M9 17h6"/>' },
  chair: { name: 'Chair', category: 'living', perk: '+Comfort', iconKey: 'chair', tint: '#fbbf24',
    paths: '<path d="M7 3v9h10"/><path d="M7 12h11a2 2 0 0 1 2 2v1H7z"/><path d="M8 15v6M18 15v6M8 18h10"/>' },
  sofa: { name: 'Sofa', category: 'living', perk: '+Mood', iconKey: 'sofa', tint: '#f472b6',
    paths: '<path d="M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3"/><path d="M3 13a2 2 0 0 1 4 0v1h10v-1a2 2 0 0 1 4 0v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M6 21v-3M18 21v-3"/>' },
  stove: { name: 'Stove', category: 'kitchen', perk: 'Cook Meals', iconKey: 'stove', tint: '#fb923c',
    paths: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="8.5" cy="8" r="2"/><circle cx="15.5" cy="8" r="2"/><path d="M4 13h16"/><rect x="7" y="15.5" width="10" height="3.5" rx="1"/>' },
  fridge: { name: 'Fridge', category: 'kitchen', perk: 'Store Food', iconKey: 'fridge', tint: '#22d3ee',
    paths: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M6 9h12M15 5v2M15 12v3"/>' },
  shower: { name: 'Shower', category: 'bath_decor', perk: '+Hygiene', iconKey: 'shower', tint: '#60a5fa',
    paths: '<path d="M5 21V6a4 4 0 0 1 4-4h3"/><path d="M8 6h9l-1.5 3h-6z"/><path d="M9 13v.01M12.5 13v.01M16 13v.01M9 17v.01M12.5 17v.01M16 17v.01"/>' },
  toilet: { name: 'Toilet', category: 'bath_decor', perk: '+Bladder', iconKey: 'toilet', tint: '#a5b4fc',
    paths: '<path d="M6 3h7v6H6z"/><path d="M6 9h13a1 1 0 0 1 1 1c0 3-2.5 5-6 5h-2l-1 6H7l1.5-6"/>' },
  plant: { name: 'Plant', category: 'bath_decor', perk: '+Vibe', iconKey: 'plant', tint: '#34d399',
    paths: '<path d="M12 13V8"/><path d="M12 8C12 5 9.5 3 6 3c0 3.5 2 5.5 6 5z"/><path d="M12 10c0-3 2.5-5 6-5 0 3.5-2 5.5-6 5z"/><path d="M6 13h12l-1.5 8h-9z"/>' },
  table: { name: 'Table', category: 'living', perk: 'Dining', iconKey: 'table', tint: '#facc15',
    paths: '<path d="M3 8h18"/><path d="M5 8v12M19 8v12M5 14h14"/><circle cx="12" cy="5" r="1.6"/>' },
};

export function furnitureCatalogue(): FurnitureMeta[] {
  return Object.entries(FURNITURE_PRICES)
    .filter(([kind]) => META[kind])
    .map(([kind, price]) => ({ kind, price, ...META[kind] }));
}

export function filterFurniture(items: FurnitureMeta[], filter: HomeFurnitureFilter): FurnitureMeta[] {
  return filter === 'all' ? items : items.filter(item => item.category === filter);
}

export function furnitureIconSvg(item: FurnitureMeta): string {
  return `<svg class="home-furn-svg" data-furniture-icon="${esc(item.iconKey)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${item.paths}</svg>`;
}

const FILTERS: { id: HomeFurnitureFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'living', label: '🛏️ Living & Study' },
  { id: 'kitchen', label: '🍳 Kitchen' },
  { id: 'bath_decor', label: '🚿 Bath & Decor' },
];

function districtName(homeId: string): string {
  const home = building(homeId);
  if (!home) return '';
  const district = (TOWN.districts || []).find(d => home.x >= d.x && home.x < d.x + d.w && home.y >= d.y && home.y < d.y + d.h);
  return district ? district.name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : '';
}

/** Beds in the player's home not already assigned to a resident. */
export function freeBedCount(state: WorldState, player: Actor): number {
  const props = state.furniture?.[player.home] || building(player.home)?.interior.props || [];
  const beds = props.filter(prop => prop.kind === 'bed');
  if (!beds.length) return 0;
  const residents = [...Object.values(state.players || {}), ...Object.values(state.npcs || {})]
    .filter(actor => actor.home === player.home);
  const capacity = beds.reduce((total, bed) => total + (bed.bedCapacity || 1), 0);
  return Math.max(0, capacity - residents.length);
}

function residenceHero(state: WorldState, player: Actor): string {
  const home = building(player.home);
  const name = home?.name || 'A place to call your own';
  const isApartment = /apartments/i.test(name);
  const owned = ownsHome(player, player.home);
  const lease = owned
    ? 'Owned Property'
    : Number.isFinite(player.rentDue)
      ? `${money(PLAYER_WEEKLY_RENT)}/week · Auto-pay`
      : 'No weekly rent';
  const district = districtName(player.home);
  const free = freeBedCount(state, player);
  return `<section class="home-hero-card" aria-label="Your residence">
    <span class="home-eyebrow">${isApartment ? '🏢 RENTAL APARTMENT' : '🏠 PRIMARY RESIDENCE'}</span>
    <h2 class="home-residence-name">${esc(name)}</h2>
    <div class="home-pill-row">
      <span class="home-pill home-pill-lease">${esc(lease)}</span>
      ${district ? `<span class="home-pill">📍 ${esc(district)}</span>` : ''}
      <span class="home-pill ${free > 0 ? 'home-pill-free' : ''}">🛏️ ${free} Eligible Bed${free === 1 ? '' : 's'} Free</span>
    </div>
    <button type="button" class="home-take-me" data-action="home-waypoint">📍 Take Me Home</button>
  </section>`;
}

function householdCard(state: WorldState, player: Actor): string {
  const household = player.householdId ? state.households?.[player.householdId] : undefined;
  if (!household) {
    return `<section class="home-glass-card" aria-label="Household">
      <h3 class="home-card-title">Household & Partner</h3>
      <p class="home-muted">💑 Living Solo · Ask your partner to move in via their Person Panel when a free bed is available.</p>
    </section>`;
  }
  const members = household.memberIds
    .map(id => state.players?.[id] || state.npcs?.[id])
    .filter((actor): actor is Actor => !!actor);
  const portraits = members.map(actor => `<span class="home-member">
      <span class="home-member-avatar" role="img" aria-label="${esc(actor.name)}"><span aria-hidden="true">${esc(actor.name.trim().charAt(0).toUpperCase() || '?')}</span><img data-actor-portrait="${esc(actor.id)}" alt="" hidden></span>
      <small>${esc(actor.name)}${actor.id === player.id ? ' (you)' : ''}</small>
    </span>`).join('');
  return `<section class="home-glass-card" aria-label="Household">
    <h3 class="home-card-title">Household & Partner</h3>
    <p class="home-muted">${esc(building(household.homeId)?.name || household.homeId)}</p>
    <div class="home-members">${portraits}</div>
    ${household.married
      ? `<p class="home-muted">💍 Married joint household — rent/bills aadha-aadha split hota hai${household.mealBuffUntil && household.mealBuffUntil > state.minutes ? ' · ghar ke khane ka buff active hai' : ''}.</p>
         ${household.homeId !== 'home_sale' ? '<button type="button" class="home-btn home-btn-gold" data-action="household-upgrade" data-id="home_sale">Bigger ghar lo — Tulsi Courtyard ₹25,000 (joint funds se)</button>' : ''}`
      : '<p class="home-muted">Sharing a home does not share your money. Pooling future wages requires a separate agreement in Paisa.</p>'}
    <button type="button" class="home-btn home-btn-quiet" data-action="social-move-out">Move out</button>
  </section>`;
}


function familyCard(state: WorldState, player: Actor): string {
  const kids = childrenOf(state, player);
  const elig = childEligibility(state, player);
  const heirs = legacyChildren(state, player);
  const net = Math.round(player.cash + player.bank);
  return `<section class="home-glass-card" aria-label="Family and legacy">
    <h3 class="home-card-title">👨‍👩‍👧 Family & Legacy · Generation ${player.generationNumber || 1}</h3>
    ${kids.length ? kids.map(k => `<div class="home-pet-row"><span class="home-pet-emoji">${(k.age??0)<15?'🧒':(k.age??0)<22?'🎓':'🧑'}</span><span><strong>${esc(k.name)}</strong><small>Age ${Math.floor(k.age||0)} · ${k.schoolEnrollment==='school'?`Indore Public School ₹${SCHOOL_FEE_WEEKLY}/week · grades ${Math.round(k.grades??70)}`:k.schoolEnrollment==='college'?`Holkar / DAVV College ₹${COLLEGE_FEE_WEEKLY}/week · degree ${Math.round(k.educationProgress??0)}%`:k.hasDegree?'🎓 Degree complete':esc(k.job)} · mood ${Math.round(k.needs?.social??50)}</small></span></div>`).join('') : '<p class="home-muted">Abhi bacche nahi hain. Shaadi ke baad, ghar me free bed ho to baccha ho sakta hai.</p>'}
    <div class="home-btn-pair">
      <button type="button" class="home-btn home-btn-primary" data-action="have-child" ${elig.ready?'':'disabled'} title="${esc(elig.reason)}">👶 Have a Child</button>
      <button type="button" class="home-btn home-btn-quiet" data-action="adopt-child" ${elig.ready?'':'disabled'} title="${esc(elig.reason)}">👶 Adopt a Child</button>
    </div>
    ${elig.ready?'':`<p class="home-muted">${esc(elig.reason)}</p>`}
    ${legacyReady(state, player) ? `<div class="home-property"><strong>🧬 Generational Legacy Succession</strong><p class="home-muted">${esc(player.name)} · Age ${Math.floor(player.age||0)} · Net worth ₹${net.toLocaleString('en-IN')} · Career: ${esc(player.job)} · Generation ${player.generationNumber||1}. Ghar, gaadi, family bank aur degree bacche ko milegi; aap retired senior bankar ghar me rahenge.</p>${heirs.map(k=>`<button type="button" class="home-btn home-btn-gold home-btn-full" data-action="continue-legacy" data-id="${esc(k.id)}">🧬 Continue Legacy as ${esc(k.name)}</button>`).join('')}</div>` : heirs.length?'<p class="home-muted">Legacy handover 60+ retirement par unlock hoga.</p>':''}
  </section>`;
}

function pocketsCard(player: Actor): string {
  const items = Object.entries(player.inventory || {}).filter(([, n]) => n > 0);
  return `<section class="home-glass-card" aria-label="Your pockets">
    <h3 class="home-card-title">Your pockets</h3>
    <div class="home-pocket-pills">${items.length
      ? items.map(([key, n]) => `<span class="home-pocket-pill">${esc(key.replaceAll('_', ' '))}<b>×${n}</b></span>`).join('')
      : '<p class="home-muted">Your pockets are empty. Visit the grocery or a food stall.</p>'}</div>
    <div class="home-btn-pair">
      <button type="button" class="home-btn home-btn-primary" data-action="app" data-app="inventory">🎒 Open Bag</button>
      <button type="button" class="home-btn home-btn-quiet" data-action="waypoint" data-id="grocer">🗺️ Local Shops</button>
    </div>
  </section>`;
}

function furnitureStudio(state: WorldState, player: Actor): string {
  const catalogue = furnitureCatalogue();
  const visible = filterFurniture(catalogue, homeUiState.homeFurnitureFilter);
  const funds = (player.cash || 0) + (player.bank || 0);
  const chips = FILTERS.map(filter => {
    const count = filter.id === 'all' ? catalogue.length : catalogue.filter(item => item.category === filter.id).length;
    const active = homeUiState.homeFurnitureFilter === filter.id;
    return `<button type="button" class="home-filter-chip${active ? ' active' : ''}" data-action="home-furniture-filter" data-filter="${filter.id}" aria-pressed="${active}">${esc(filter.label)} (${count})</button>`;
  }).join('');
  const cards = visible.map(item => {
    const affordable = funds >= item.price;
    const selected = homeUiState.selectedFurnitureId === item.kind;
    return `<button type="button" class="home-furn-card${affordable ? '' : ' home-furn-broke'}${selected ? ' home-furn-selected' : ''}" data-action="furniture" data-kind="${esc(item.kind)}" aria-label="Buy and place ${esc(item.name)} for ${money(item.price)}">
      <span class="home-furn-icon" style="--furn-tint:${item.tint}">${furnitureIconSvg(item)}</span>
      <strong>${esc(item.name)}</strong>
      <span class="home-perk-pill">${esc(item.perk)}</span>
      <span class="home-price-badge">${money(item.price)}</span>
      ${affordable ? '' : '<small class="home-broke-note">Paise kam hain</small>'}
    </button>`;
  }).join('');
  const placedProps = (state.furniture?.[player.home] || []).filter(prop => prop.kind !== 'door');
  const placed = placedProps.length ? `<h3 class="home-card-title home-placed-title">Placed furniture</h3>
    ${placedProps.map(prop => `<div class="home-placed-row"><span>${esc(prop.name || prop.kind)}</span><div>
      <button type="button" class="home-text-btn" data-action="move-furniture" data-id="${esc(prop.id)}">Move</button>
      <button type="button" class="home-text-btn" data-action="rotate-furniture" data-id="${esc(prop.id)}" aria-label="Rotate ${esc(prop.name || prop.kind)}">↻</button>
      <button type="button" class="home-text-btn" data-action="remove-furniture" data-id="${esc(prop.id)}">Sell</button>
    </div></div>`).join('')}` : '';
  return `<section class="home-glass-card" aria-label="Furniture studio">
    <div class="home-studio-head"><h3 class="home-card-title">🛋️ Make it yours</h3><span class="home-studio-badge">Interior Studio</span></div>
    <p class="home-muted">Tap an item while inside your home to place it · Keep doorways clear</p>
    <div class="home-filter-row" role="group" aria-label="Furniture categories">${chips}</div>
    <div class="home-furn-grid">${cards || '<p class="home-muted">Is category me kuch nahi hai.</p>'}</div>
    ${placed}
  </section>`;
}

function companionsAndRoots(state: WorldState, player: Actor): string {
  const pets = (state.animals || []).filter(animal => animal.owner === player.id);
  const forSale = building('home_sale');
  return `<section class="home-glass-card" aria-label="Companions and property">
    <h3 class="home-card-title">Little companions</h3>
    ${pets.length
      ? pets.map(animal => `<div class="home-pet-row"><span class="home-pet-emoji">${animal.kind === 'dog' ? '🐕' : '🐈'}</span><span><strong>${esc(animal.name)}</strong><small>${esc(animal.activity)} · Hunger ${petHunger(animal)}</small></span></div>`).join('')
      : '<p class="home-muted">Meet a dog or cat in town to adopt a companion.</p>'}
    <h3 class="home-card-title home-placed-title">Put down roots</h3>
    <div class="home-property">
      <strong>Own your Aangan apartment</strong>
      <p class="home-muted">Buy your rental unit and make it your permanent home.</p>
      ${ownsHome(player, 'playerhome')
        ? '<p class="home-muted" data-owned-home="playerhome">You own this apartment.</p>'
        : '<button type="button" class="home-btn home-btn-primary home-btn-full" data-action="property" data-id="playerhome">Buy unit · ₹25,000</button>'}
    </div>
    ${forSale ? `<div class="home-property">
      <strong>${esc(forSale.name)}</strong>
      <p class="home-muted">A furnished courtyard home for your next chapter.</p>
      <button type="button" class="home-btn home-btn-quiet" data-action="waypoint" data-id="home_sale">Find this home</button>
      ${ownsHome(player, 'home_sale')
        ? '<p class="home-muted" data-owned-home="home_sale">You own this home.</p>'
        : '<button type="button" class="home-btn home-btn-primary home-btn-full" data-action="property" data-id="home_sale">Buy home · ₹25,000</button>'}
    </div>` : ''}
    <button type="button" class="home-btn home-btn-quiet home-btn-full" data-action="aid">Request community aid</button>
  </section>`;
}

export function homeAppHtml(state: WorldState, player: Actor, socialActivityHtml = ''): string {
  return `<div class="home-app">
    ${residenceHero(state, player)}
    ${householdCard(state, player)}
    ${familyCard(state, player)}
    ${socialActivityHtml}
    ${pocketsCard(player)}
    ${furnitureStudio(state, player)}
    ${companionsAndRoots(state, player)}
  </div>`;
}
