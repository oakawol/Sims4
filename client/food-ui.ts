import type { Actor, FoodOrder, WorldState } from '../shared/types';
import { estimateDeliveryMinutes, FOOD_CATEGORIES, FOOD_MENU, filterFoodMenu, foodCartTotals, getActiveOrderTracking } from '../shared/restaurant';
import { building } from '../shared/world';
import { electionFoodPrice } from '../shared/elections';
import { productArt } from './item-art';
import { renderNpcDeliveryStatus } from './delivery-status';

/** Ephemeral Food app UI state: survives the ~900ms phone re-render. */
export const foodUiState = {
  searchQuery: '', category: 'All', kitchenId: 'cafe',
  cartOpen: false, trackExpanded: true, tip: 0,
  ratingDismissedFor: '',
};
export function resetFoodUiState() {
  Object.assign(foodUiState, { searchQuery: '', category: 'All', kitchenId: 'cafe', cartOpen: false, trackExpanded: true, tip: 0, ratingDismissedFor: '' });
}

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const money = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const DISH_ICON: Record<string, string> = { poha: '🍚', jalebi: '🧡', thali: '🍛', dosa: '🥞', idli: '🍥', noodles: '🍜', friedrice: '🍚', pizza: '🍕', pasta: '🍝', samosa: '🥟', paneer_tikka: '🍢', biryani: '🍲', gulab_jamun: '🍮', chai: '☕', coffee: '☕', water: '💧', nimbupani: '🍋', lassi: '🥛' };

export interface FoodAppContext {
  quote: { distance: number; fee: number };
  problem: string;
  cart: Map<string, number>;
  submitting: boolean;
  icon: (name: string) => string;
}

function trackingCard(state: WorldState, player: Actor): string {
  const track = state.foodOrderTracking?.orderId && (state.foodOrders || []).some(o => o.id === state.foodOrderTracking!.orderId && !['delivered', 'cancelled'].includes(o.status))
    ? state.foodOrderTracking : getActiveOrderTracking(state, player);
  if (!track || track.stage === 'delivered') return '';
  const pts = [
    { x: track.restaurantX, y: track.restaurantY }, { x: track.riderX, y: track.riderY }, { x: track.playerX, y: track.playerY },
  ];
  const minX = Math.min(...pts.map(p => p.x)) - 8, maxX = Math.max(...pts.map(p => p.x)) + 8;
  const minY = Math.min(...pts.map(p => p.y)) - 8, maxY = Math.max(...pts.map(p => p.y)) + 8;
  const sx = (x: number) => 16 + (x - minX) / Math.max(1, maxX - minX) * 288;
  const sy = (y: number) => 14 + (y - minY) / Math.max(1, maxY - minY) * 112;
  const grid = Array.from({ length: 7 }, (_, i) => `<line x1="${16 + i * 48}" y1="8" x2="${16 + i * 48}" y2="132" stroke="#22304a" stroke-width="5"/><line x1="8" y1="${14 + i * 19}" x2="312" y2="${14 + i * 19}" stroke="#22304a" stroke-width="4"/>`).join('');
  const stages = ['Placed', 'Preparing', 'On the Way', 'Arriving'];
  const stageIndex = track.stage === 'queued' ? 0 : track.stage === 'preparing' ? 1 : track.stage === 'out_for_delivery' ? 2 : 3;
  const riderFirst = track.riderName?.split(' ')[0] || 'Rider';
  return `<section class="food-track" aria-label="Live order tracking">
    <header><span class="food-live-dot"></span><strong>${esc(track.headline)}</strong>
      <button type="button" data-action="food-track-toggle" aria-expanded="${foodUiState.trackExpanded}">${foodUiState.trackExpanded ? '▾' : '▴'}</button></header>
    ${foodUiState.trackExpanded ? `<svg class="food-radar" viewBox="0 0 320 140" role="img" aria-label="Live rider map">
      <rect width="320" height="140" fill="#101a2c"/>${grid}
      <polyline points="${pts.map(p => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')}" fill="none" stroke="#fc8019" stroke-width="3" stroke-dasharray="7 5" stroke-linecap="round"/>
      <circle cx="${sx(track.restaurantX)}" cy="${sy(track.restaurantY)}" r="13" fill="#e23744"/><text x="${sx(track.restaurantX)}" y="${sy(track.restaurantY) + 5}" text-anchor="middle" font-size="14">🍴</text>
      <circle cx="${sx(track.playerX)}" cy="${sy(track.playerY)}" r="11" fill="#1a73e8" class="food-you-pulse"/><text x="${sx(track.playerX)}" y="${sy(track.playerY) + 4}" text-anchor="middle" font-size="11">📍</text>
      <circle cx="${sx(track.riderX)}" cy="${sy(track.riderY)}" r="16" fill="#fc8019" opacity=".35" class="food-rider-halo"/>
      <circle cx="${sx(track.riderX)}" cy="${sy(track.riderY)}" r="13" fill="#fff"/><text x="${sx(track.riderX)}" y="${sy(track.riderY) + 5}" text-anchor="middle" font-size="15">🛵</text>
    </svg>` : ''}
    <ol class="food-steps">${stages.map((label, i) => `<li class="${i <= stageIndex ? 'done' : ''}"><i></i><span>${label}</span></li>`).join('')}</ol>
    <div class="food-rider-row">
      ${track.riderId ? `<img data-actor-portrait="${esc(track.riderId)}" alt="" hidden>` : '<span class="food-rider-emoji">🛵</span>'}
      <div><strong>${esc(track.riderName || 'Rider assign ho raha hai')}</strong><small>Delivery Partner · 4.8 ★</small></div>
      <span class="food-eta-pill">${track.stepsRemaining} steps away · ~${track.etaMinutes} mins</span>
    </div>
    <div class="food-track-actions">
      <button type="button" data-action="food-ping-rider">📣 Ping ${esc(riderFirst)}</button>
      <button type="button" data-action="food-tip-rider">Tip ₹15</button>
    </div></section>`;
}

function ratingCard(state: WorldState, player: Actor): string {
  const order = [...(state.foodOrders || [])].reverse().find(o => o.customerId === player.id && o.status === 'delivered' && !o.rating);
  if (!order || foodUiState.ratingDismissedFor === order.id) return '';
  return `<section class="food-rating" aria-label="Rate your order">
    <button type="button" class="food-rating-x" data-action="food-rate-dismiss" data-id="${esc(order.id)}" aria-label="Dismiss rating">✕</button>
    <strong>Rate your order from Aangan</strong>
    <div>${[1, 2, 3, 4, 5].map(n => `<button type="button" data-action="food-rate" data-stars="${n}" aria-label="${n} star">★</button>`).join('')}</div>
  </section>`;
}

export function foodAppHtml(state: WorldState, player: Actor, ctx: FoodAppContext): string {
  const ui = foodUiState, quote = ctx.quote;
  const reachable = Number.isFinite(quote.distance) && Number.isFinite(quote.fee);
  const orders = (state.foodOrders || []).filter(o => o.customerId === player.id).slice(-6).reverse();
  const cartEntries = [...ctx.cart].filter(([id, q]) => q > 0 && FOOD_MENU.some(d => d.id === id));
  const totals = foodCartTotals(cartEntries, id => electionFoodPrice(state, FOOD_MENU.find(d => d.id === id)?.price || 0), reachable ? quote.fee : 0, ui.tip);
  const available = !ctx.problem;
  const location = player.zone === 'town' ? 'Rajwada · Sarafa' : building(player.zone)?.name || 'Rajwada · Sarafa';
  const menu = filterFoodMenu(ui.searchQuery, ui.category);
  const dish = (item: typeof FOOD_MENU[number]) => {
    const inCart = ctx.cart.get(item.id) || 0, stock = state.stock.cafe?.[item.id] || 0;
    const price = electionFoodPrice(state, item.price);
    const benefits = [item.hunger ? `+${item.hunger} Hunger` : '', item.water ? `+${item.water} Water` : ''].filter(Boolean).join(' · ');
    const stepper = inCart
      ? `<span class="food-stepper"><button type="button" data-action="food-dec" data-item="${esc(item.id)}" aria-label="Remove one ${esc(item.name)}" ${ctx.submitting ? 'disabled' : ''}>−</button><b>${inCart}</b><button type="button" data-action="food-add" data-item="${esc(item.id)}" aria-label="Add one ${esc(item.name)}" ${!available || stock <= inCart || totals.portions >= 5 ? 'disabled' : ''}>+</button></span>`
      : `<button type="button" class="food-add" data-action="food-add" data-item="${esc(item.id)}" aria-label="Add ${esc(item.name)}" ${!available || stock <= 0 || totals.portions >= 5 ? 'disabled' : ''}>ADD</button>`;
    return `<article class="food-dish" data-food-item="${esc(item.id)}">
      <span class="food-dish-art">${productArt(item.id, DISH_ICON[item.id] || '🍽️')}</span>
      <div class="food-dish-main"><strong><i class="food-veg" title="Pure Veg"></i>${esc(item.name)}</strong>
      <small>${money(price)}${inCart ? ` · subtotal ${money(price * inCart)}` : ''}</small>
      <small class="food-benefits">${esc(benefits)}${stock ? '' : ' · Sold out'}</small></div>${stepper}</article>`;
  };
  const history = orders.filter(o => ['delivered', 'cancelled'].includes(o.status)).map((order: FoodOrder) => {
    const lines = order.items?.length ? order.items : [{ item: order.item, quantity: order.quantity }];
    return `<article class="food-history" data-food-order="${esc(order.id)}"><div><strong>${lines.map(l => `${esc(FOOD_MENU.find(d => d.id === l.item)?.name || l.item)} × ${l.quantity}`).join(' + ')}</strong>
      <small>${esc(order.status)} · ${money(order.total)} paid${order.rating ? ` · ${order.rating}★` : ''}</small></div></article>`;
  }).join('');
  const checkout = ui.cartOpen && cartEntries.length ? `<section class="food-checkout food-cart" aria-label="Cart review">
    <h3>Your cart (${totals.portions}/5)</h3>
    ${cartEntries.map(([id, q]) => `<div class="food-line"><span>${esc(FOOD_MENU.find(d => d.id === id)?.name || id)} × ${q}</span><b>${money(electionFoodPrice(state, FOOD_MENU.find(d => d.id === id)?.price || 0) * q)}</b></div>`).join('')}
    <div class="food-line"><span>Delivery fee</span><b>${money(totals.deliveryFee)}</b></div>
    <div class="food-tip-toggle" role="group" aria-label="Rider tip"><span>Rider tip</span>${[0, 10, 20].map(t =>
      `<button type="button" data-action="food-tip-toggle" data-tip="${t}" class="${ui.tip === t ? 'active' : ''}" aria-pressed="${ui.tip === t}">${t ? `₹${t}` : 'No tip'}</button>`).join('')}</div>
    <button type="button" class="food-place" data-action="checkout-food" ${!available || player.cash < totals.total || cartEntries.some(([id, q]) => (state.stock.cafe?.[id] || 0) < q) ? 'disabled' : ''}>
      ${ctx.submitting ? 'Confirming order…' : `Place order · ${money(totals.total)}`}</button>
    <p class="muted small-text">One rider delivers everything together · up to five portions.</p></section>` : '';
  const cartBar = cartEntries.length ? `<button type="button" class="food-cart-bar" data-action="food-cart-open" aria-expanded="${ui.cartOpen}">
    <span>${totals.portions} Item${totals.portions > 1 ? 's' : ''} · ${money(totals.foodTotal)} (+${money(totals.deliveryFee)} delivery${ui.tip ? ` + ₹${ui.tip} tip` : ''})</span><strong>${ui.cartOpen ? 'Hide cart' : 'View cart →'}</strong></button>` : '';

  return `<div class="food-app">
    <header class="food-head">
      <div><small>Delivering to</small><strong>📍 ${esc(location)}</strong></div>
      <span class="food-brand">INDORE <b>EATS</b></span>
    </header>
    <p class="food-sub">Aangan Family Restaurant · ${reachable ? `${money(quote.fee)} delivery · ${quote.distance.toFixed(0)} steps · ~${estimateDeliveryMinutes(quote.distance)} mins (batched)` : 'delivery unavailable here'}</p>
    ${trackingCard(state, player)}${ratingCard(state, player)}
    ${ctx.problem ? `<p class="food-problem" role="status" data-food-order-status>${esc(ctx.problem)}</p>` : ''}
    <form class="food-search" data-form="food-search" role="search"><span aria-hidden="true">⌕</span>
      <input name="query" type="search" value="${esc(ui.searchQuery)}" placeholder="Search Poha, Dal Bafla, Masala Dosa, Chai..." aria-label="Search dishes" autocomplete="off" data-input="food-search">
      ${ui.searchQuery ? '<button type="button" data-action="food-clear-search" aria-label="Clear search">✕</button>' : ''}</form>
    <div class="food-chips" role="group" aria-label="Food categories">${FOOD_CATEGORIES.map(c =>
      `<button type="button" data-action="food-category" data-category="${esc(c)}" class="${ui.category === c ? 'active' : ''}" aria-pressed="${ui.category === c}">${c === 'Pure Veg' ? '🟢 ' : c === 'Quick Bites' ? '⚡ ' : ''}${esc(c)}</button>`).join('')}</div>
    <div class="food-menu">${menu.map(dish).join('') || '<p class="muted">Is search me koi dish nahi mili.</p>'}</div>
    ${player.zone === 'cafe' ? '<button type="button" class="btn btn-full" data-action="restaurant-menu">Sit and open dine-in menu</button>' : ''}
    <button type="button" class="btn btn-full" data-action="waypoint" data-id="cafe">${ctx.icon('pin')} Visit Aangan Restaurant</button>
    <details class="food-pulse"><summary>Live Kitchen Pulse · neighbour deliveries</summary>${renderNpcDeliveryStatus(state)}</details>
    ${history ? `<div class="section-heading"><h3>Your deliveries</h3></div>${history}` : ''}
    ${checkout}${cartBar}
  </div>`;
}
