import type { Actor, Role, WorldState } from '../shared/types';
import { CAREERS } from '../shared/world';
import { OUTFITS, currentOutfit, ownedOutfits, tailorPurchaseProblem, uniformForRole } from '../shared/clothing';
import './clothing.css';

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
const money = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`;

/** Small garment illustrations use the colours and details of the worn outfit. */
export function clothingArt(outfit: { color: number; role?: Role }): string {
  const color = `#${outfit.color.toString(16).padStart(6, '0')}`;
  const role = outfit.role;
  const detail = role === 'police' ? '<path d="M24 22h7v8l-3.5 3-3.5-3z" fill="#edc76e"/><path d="M18 37h28v4H18z" fill="#263541"/>'
    : role === 'paramedic' ? '<path d="M27 21h5v13h-5zM23 25h13v5H23z" fill="#d95665"/>'
    : role === 'firefighter' ? '<path d="M18 28h28v5H18zm0 10h28v4H18z" fill="#eadb8a"/>'
    : role === 'barista' || role === 'bartender' || role === 'shop' ? '<path d="m25 18 2 7h10l2-7 3 28H22z" fill="#f0d7b4"/><path d="M27 33h10v7H27z" fill="#c09878"/>'
    : role === 'mechanic' ? '<path d="M22 18h4v11h12V18h4v28H22z" fill="#30475a"/><path d="M27 31h10v9H27z" fill="#607b8b"/>'
    : role === 'coder' ? '<path d="m25 17 7 6 7-6-4 14h-6z" fill="#e9e4dc"/><path d="m31 24 3 2-1 14h-3l1-14z" fill="#a07096"/>'
    : role === 'courier' ? '<path d="M18 26h28v5H18z" fill="#f1dec0"/><path d="M35 21h7v3h-7z" fill="#ffe3a2"/>'
    : '<path d="M35 23h7v7h-7z" fill="#ffffff" opacity=".15"/>';
  return `<svg class="clothing-art" viewBox="0 0 64 64" aria-hidden="true" shape-rendering="crispEdges"><ellipse cx="32" cy="57" rx="23" ry="3" fill="#100c20" opacity=".25"/><path d="M20 14h7l5 4 5-4h7l12 11-8 9-5-5v21H21V29l-5 5-8-9z" fill="${color}"/><path d="m20 14 7-2 5 6-5 5zm24 0-7-2-5 6 5 5z" fill="#fff2db" opacity=".22"/><path d="M21 45h22v6H21zM12 24l5 5-3 3-6-7zm40 0-5 5 3 3 6-7z" fill="#071220" opacity=".2"/>${detail}<path d="M23 50h8v6h-8zm10 0h8v6h-8z" fill="#34465c"/></svg>`;
}

function wearButton(outfit: { id: string; name: string }, player: Actor): string {
  const selected = currentOutfit(player)?.id === outfit.id;
  return `<button type="button" class="btn ${selected ? 'btn-quiet' : 'btn-primary'}" data-action="clothing-wear" data-outfit-id="${esc(outfit.id)}" aria-label="Wear ${esc(outfit.name)}" aria-pressed="${selected}">${selected ? 'Wearing' : 'Wear'}</button>`;
}

export function renderTailorCatalogue(state: WorldState, player: Actor, connected: boolean): string {
  const owned = new Set(ownedOutfits(player).map(outfit => outfit.id));
  const required = uniformForRole(player.role);
  const problem = connected ? tailorPurchaseProblem(state, player) : 'Reconnect to buy clothing.';
  const group = (uniforms: boolean) => OUTFITS.filter(outfit => !outfit.gang && !!outfit.role === uniforms)
    .sort((a, b) => Number(b.id === required?.id) - Number(a.id === required?.id)).map(outfit => {
    const purchased = owned.has(outfit.id), shortfall = Math.max(0, outfit.price - player.cash);
    const unavailable = purchased || !!problem || shortfall > 0;
    return `<article class="clothing-card${outfit.id === required?.id ? ' required-uniform' : ''}" data-outfit-id="${esc(outfit.id)}"><div class="clothing-swatch" style="--garment:#${outfit.color.toString(16).padStart(6, '0')}">${clothingArt(outfit)}<span>${outfit.role ? esc(CAREERS[outfit.role].name) : 'EVERYDAY'}</span></div><div class="clothing-copy">${outfit.id === required?.id ? '<span class="clothing-required">FOR YOUR SHIFT</span>' : ''}<h3>${esc(outfit.name)}</h3><p>${esc(outfit.description)}</p><div class="clothing-price"><strong>${money(outfit.price)}</strong><button type="button" class="btn ${purchased ? 'btn-quiet' : 'btn-primary'}" data-action="clothing-buy" data-outfit-id="${esc(outfit.id)}" aria-label="${purchased ? 'Owned' : 'Buy'} ${esc(outfit.name)}" ${unavailable ? 'disabled' : ''}>${purchased ? 'Owned' : 'Buy'}</button></div>${shortfall && !purchased ? `<small>Save ${money(shortfall)} more.</small>` : ''}</div></article>`;
  }).join('');
  return `<section class="tailor-catalogue" aria-label="Rang Tailors clothing catalogue"><div class="tailor-hero"><span class="eyebrow">RANG TAILORS · EST. INDORE</span><h2>Clothes &amp; uniforms.</h2><p>Buy once. Keep it in your bag and Wardrobe.</p></div><div class="clothing-funds"><span>Your cash<strong>${money(player.cash)}</strong></span><button type="button" class="btn btn-quiet" data-action="waypoint" data-id="tailor">Find the shop</button></div><p class="clothing-shop-status" role="status">${esc(problem || 'At the front counter · choose an outfit to buy.')}</p><div class="section-heading"><h3>Work uniforms</h3><span>All ${Object.keys(CAREERS).length} careers</span></div><p class="clothing-note">Your uniform is worn automatically during your shift.</p><div class="clothing-collection" data-clothing-collection="work">${group(true)}</div><div class="section-heading"><h3>Everyday collection</h3><span>${OUTFITS.filter(outfit => !outfit.role && !outfit.gang).length} outfits</span></div><div class="clothing-collection" data-clothing-collection="everyday">${group(false)}</div></section>`;
}

export function renderWardrobeCollection(player: Actor): string {
  const owned = ownedOutfits(player), current = currentOutfit(player), uniform = player.role && uniformForRole(player.role);
  return `<div class="section-heading"><h3>Your collection</h3><span>${owned.length} purchased</span></div>${owned.length ? `<div class="wardrobe-collection">${owned.map(outfit => `<article class="owned-outfit" data-owned-outfit="${esc(outfit.id)}"><span class="clothing-swatch">${clothingArt(outfit)}</span><div><strong>${esc(outfit.name)}</strong><small>${outfit.role ? `${esc(CAREERS[outfit.role].name)} uniform` : 'Everyday outfit'}</small></div>${wearButton(outfit, player)}</article>`).join('')}</div>` : '<div class="clothing-empty"><span aria-hidden="true">＋</span><h3>Your wardrobe starts here.</h3><p>No purchased clothes yet. Visit Rang Tailors to find your first outfit.</p></div>'}${current ? `<button type="button" class="btn btn-quiet btn-full" data-action="clothing-wear" data-outfit-id="">Wear arrival outfit</button>` : ''}${uniform ? `<p class="clothing-note">${esc(uniform.name)} ${owned.some(outfit => outfit.id === uniform.id) ? 'is ready for your shift. Your everyday outfit returns afterwards.' : 'is required for your job. Buy it before your next shift to avoid a dress-code warning and deduction.'}</p>` : ''}<button type="button" class="btn btn-primary btn-full" data-action="app" data-app="tailor">Browse Rang Tailors</button><button type="button" class="btn btn-quiet btn-full" data-action="waypoint" data-id="tailor">Find Rang Tailors</button>`;
}

export function renderInventoryClothing(player: Actor): string {
  const owned = ownedOutfits(player);
  return `<div class="section-heading"><h3>Clothing</h3><span>${owned.length} owned</span></div>${owned.length ? owned.map(outfit => `<article class="product-card inventory-item clothing-inventory-item" data-inventory-item="${esc(outfit.id)}"><span class="clothing-swatch">${clothingArt(outfit)}</span><div><strong>${esc(outfit.name)}</strong><small>1 owned · also in Wardrobe</small></div>${wearButton(outfit, player)}</article>`).join('') : '<p class="muted clothing-note">No purchased clothing. Find everyday clothes and work uniforms at Rang Tailors.</p>'}`;
}

export function renderWorkClothingStatus(player: Actor): string {
  const uniform = uniformForRole(player.role); if (!uniform) return '';
  const owned = ownedOutfits(player).some(outfit => outfit.id === uniform.id);
  return `<div class="work-clothing-status"><span class="clothing-swatch">${clothingArt(uniform)}</span><div><strong>${esc(uniform.name)}</strong><small>${owned ? 'Owned · automatically worn during your shift' : `Required for work · ${money(uniform.price)} at Rang Tailors`}</small>${!owned ? '<button type="button" class="btn btn-quiet" data-action="app" data-app="tailor">Find work clothes</button>' : ''}</div></div>`;
}
