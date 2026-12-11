import type { Actor, FoodOrder, WorldState } from '../shared/types';
import { ALL_FOOD_MENU, estimateDeliveryMinutes, FOOD_CATEGORIES, FOOD_MENU, filterFoodMenu, foodCartTotals, getActiveOrderTracking, venueMenu } from '../shared/restaurant';
import { FOOD_VENUES, foodVenue } from '../shared/town-phase2';
import { building, TOWN } from '../shared/world';
import { closestOnRoad, findPath } from '../shared/pathfinding';
import { electionFoodPrice } from '../shared/elections';
import { productArt } from './item-art';
import { renderNpcDeliveryStatus } from './delivery-status';
import { gigPanelHtml } from './gig-ui';

/** Ephemeral Food app UI state: survives the ~900ms phone re-render. */
export const foodUiState = {
  searchQuery: '', category: 'All', kitchenId: 'cafe', pureVegOnly: false,
  cartOpen: false, trackExpanded: true, tip: 0,
  ratingDismissedFor: '',
};
export function resetFoodUiState() {
  Object.assign(foodUiState, { searchQuery: '', category: 'All', kitchenId: 'cafe', pureVegOnly: false, cartOpen: false, trackExpanded: true, tip: 0, ratingDismissedFor: '' });
}

/** Live tracking card markup, or '' when no order is active. */
export function foodTrackingMarkup(markup: string): string {
  return markup.match(/<section class="food-track"[\s\S]*?<\/section>/)?.[0] || '';
}
/** Food app markup with the volatile tracking card removed. When this is
 * unchanged, an ETA/rider-position tick must patch only the tracking card
 * instead of replacing the whole app (which closed expanded sections and
 * reset scroll/focus every minute). */
export function foodMarkupWithoutTracking(markup: string): string {
  return markup.replace(/<section class="food-track"[\s\S]*?<\/section>/, '');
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

let routeCache: { key: string; pts: { x: number; y: number }[] } = { key: '', pts: [] };
/** Rider→player route along real roads; cached per rounded tile pair so the
 *  900ms phone re-render never re-runs pathfinding. */
function cachedRoute(rx: number, ry: number, px: number, py: number) {
  const key = `${Math.round(rx)},${Math.round(ry)}>${Math.round(px)},${Math.round(py)}`;
  if (routeCache.key === key) return routeCache.pts;
  let pts: { x: number; y: number }[] = [];
  try {
    const from = closestOnRoad({ x: rx, y: ry }), to = closestOnRoad({ x: px, y: py });
    pts = findPath('town', from, to, undefined, true);
    if (pts.length < 2) pts = [from, to];
  } catch { pts = [{ x: rx, y: ry }, { x: px, y: py }]; }
  routeCache = { key, pts };
  return pts;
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
  // Google-Maps-style vector layer: the town's real road centrelines,
  // clipped to the viewport, plus the rider's actual road route.
  const scaleX = 288 / Math.max(1, maxX - minX);
  const roadsSvg = TOWN.roads.map(road => {
    const pts2 = road.points.filter(p => p.x > minX - 30 && p.x < maxX + 30 && p.y > minY - 30 && p.y < maxY + 30);
    if (pts2.length < 2) return '';
    const d = road.points.map(p => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
    return `<polyline points="${d}" fill="none" stroke="#ffffff" stroke-width="${Math.max(3, road.width * scaleX).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/><polyline points="${d}" fill="none" stroke="#f6c453" stroke-width="1" stroke-dasharray="5 5" opacity=".55"/>`;
  }).join('');
  const routePts = cachedRoute(track.riderX, track.riderY, track.playerX, track.playerY);
  const routeSvg = routePts.length > 1
    ? `<polyline points="${routePts.map(p => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')}" fill="none" stroke="#1a73e8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity=".92"/>`
    : '';
  const stages = ['Placed', 'Preparing', 'On the Way', 'Arriving'];
  const stageIndex = track.stage === 'queued' ? 0 : track.stage === 'preparing' ? 1 : track.stage === 'out_for_delivery' ? 2 : 3;
  const riderFirst = track.riderName?.split(' ')[0] || 'Rider';
  return `<section class="food-track" aria-label="Live order tracking">
    <header><span class="food-live-dot"></span><strong>${esc(track.headline)}</strong>
      <button type="button" data-action="food-track-toggle" aria-expanded="${foodUiState.trackExpanded}">${foodUiState.trackExpanded ? '▾' : '▴'}</button></header>
    ${foodUiState.trackExpanded ? `<svg class="food-radar" viewBox="0 0 320 140" role="img" aria-label="Live rider map">
      <rect width="320" height="140" fill="#e8f0e4"/>${roadsSvg}${routeSvg}
      <circle cx="${sx(track.restaurantX)}" cy="${sy(track.restaurantY)}" r="13" fill="#e23744"/><text x="${sx(track.restaurantX)}" y="${sy(track.restaurantY) + 5}" text-anchor="middle" font-size="14">🍴</text>
      <circle cx="${sx(track.playerX)}" cy="${sy(track.playerY)}" r="11" fill="#1a73e8" class="food-you-pulse"/><text x="${sx(track.playerX)}" y="${sy(track.playerY) + 4}" text-anchor="middle" font-size="11">📍</text>
      <circle cx="${sx(track.riderX)}" cy="${sy(track.riderY)}" r="16" fill="#fc8019" opacity=".35" class="food-rider-halo"/>
      <circle cx="${sx(track.riderX)}" cy="${sy(track.riderY)}" r="13" fill="#fff"/><text x="${sx(track.riderX)}" y="${sy(track.riderY) + 5}" text-anchor="middle" font-size="15">🛵</text>
    </svg>` : ''}
    <ol class="food-steps">${stages.map((label, i) => `<li class="${i <= stageIndex ? 'done' : ''}"><i></i><span>${label}</span></li>`).join('')}</ol>
    <div class="food-rider-row">
      <span class="food-rider-portrait" role="img" aria-label="${esc(track.riderName || 'Delivery rider')}"><span aria-hidden="true">${esc((track.riderName || 'R').trim().charAt(0).toUpperCase())}</span>${track.riderId ? `<img data-actor-portrait="${esc(track.riderId)}" alt="" hidden>` : ''}</span>
      <div><strong>${esc(track.riderName || 'Rider assign ho raha hai')}</strong><small>Delivery Partner · 4.8 ★</small></div>
      <span class="food-eta-pill">${track.stepsRemaining} steps · ~${track.etaMinutes} min</span>
    </div>
    <div class="food-track-actions">
      <button type="button" data-action="food-ping-rider">📣 Ping ${esc(riderFirst)}</button>
      ${(track.tipAmount ?? 0) > 0
        ? `<span class="food-tip-done">✓ Tip ₹${track.tipAmount} added · 95% rider · 5% restaurant</span>`
        : '<button type="button" data-action="food-tip-rider">Tip ₹15 · 95% rider</button>'}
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
  const kitchen = foodVenue(ui.kitchenId) || FOOD_VENUES[0];
  const cartEntries = [...ctx.cart].filter(([id, q]) => q > 0 && venueMenu(kitchen.id).some(d => d.id === id));
  const totals = foodCartTotals(cartEntries, id => electionFoodPrice(state, ALL_FOOD_MENU.find(d => d.id === id)?.price || 0), reachable ? quote.fee : 0, ui.tip);
  const available = !ctx.problem;
  const location = player.zone === 'town' ? 'Rajwada · Sarafa' : building(player.zone)?.name || 'Rajwada · Sarafa';
  const menu = filterFoodMenu(ui.searchQuery, ui.category, kitchen.id, ui.pureVegOnly);
  const dish = (item: typeof ALL_FOOD_MENU[number]) => {
    const inCart = ctx.cart.get(item.id) || 0, stock = state.stock[kitchen.id]?.[item.id] || 0;
    const price = electionFoodPrice(state, item.price);
    const benefits = [item.hunger ? `+${item.hunger} Hunger` : '', item.water ? `+${item.water} Water` : ''].filter(Boolean).join(' · ');
    const stepper = inCart
      ? `<span class="food-stepper"><button type="button" data-action="food-dec" data-item="${esc(item.id)}" aria-label="Remove one ${esc(item.name)}" ${ctx.submitting ? 'disabled' : ''}>−</button><b>${inCart}</b><button type="button" data-action="food-add" data-item="${esc(item.id)}" aria-label="Add one ${esc(item.name)}" ${!available || stock <= inCart || totals.portions >= 5 ? 'disabled' : ''}>+</button></span>`
      : `<button type="button" class="food-add" data-action="food-add" data-item="${esc(item.id)}" aria-label="Add ${esc(item.name)}" ${!available || stock <= 0 || totals.portions >= 5 ? 'disabled' : ''}>ADD</button>`;
    return `<article class="food-dish" data-food-item="${esc(item.id)}">
      <span class="food-dish-art">${productArt(item.id, DISH_ICON[item.id] || '🍽️')}</span>
      <div class="food-dish-main"><strong><i class="food-veg${item.veg ? '' : ' food-nonveg'}" title="${item.veg ? 'Pure Veg' : 'Non-veg'}"></i>${esc(item.name)}</strong>
      <small>${money(price)}${inCart ? ` · subtotal ${money(price * inCart)}` : ''}</small>
      <small class="food-benefits">${esc(benefits)}${stock ? '' : ' · Sold out'}</small></div>${stepper}</article>`;
  };
  const history = orders.filter(o => ['delivered', 'cancelled'].includes(o.status)).map((order: FoodOrder) => {
    const lines = order.items?.length ? order.items : [{ item: order.item, quantity: order.quantity }];
    return `<article class="food-history" data-food-order="${esc(order.id)}"><div><strong>${lines.map(l => `${esc(ALL_FOOD_MENU.find(d => d.id === l.item)?.name || l.item)} × ${l.quantity}`).join(' + ')}</strong>
      <small>${esc(order.status)} · ${money(order.total)} paid${order.rating ? ` · ${order.rating}★` : ''}</small></div></article>`;
  }).join('');
  const checkout = ui.cartOpen && cartEntries.length ? `<section class="food-checkout food-cart" aria-label="Cart review">
    <h3>Your cart (${totals.portions}/5)</h3>
    ${cartEntries.map(([id, q]) => `<div class="food-line"><span>${esc(ALL_FOOD_MENU.find(d => d.id === id)?.name || id)} × ${q}</span><b>${money(electionFoodPrice(state, ALL_FOOD_MENU.find(d => d.id === id)?.price || 0) * q)}</b></div>`).join('')}
    <div class="food-line"><span>Delivery fee</span><b>${money(totals.deliveryFee)}</b></div>
    <div class="food-tip-toggle" role="group" aria-label="Rider tip"><span>Rider tip <small>(95% rider · 5% restaurant)</small></span>${[0, 10, 20].map(t =>
      `<button type="button" data-action="food-tip-toggle" data-tip="${t}" class="${ui.tip === t ? 'active' : ''}" aria-pressed="${ui.tip === t}">${t ? `₹${t}` : 'No tip'}</button>`).join('')}</div>
    <button type="button" class="food-place" data-action="checkout-food" ${!available || player.cash + player.bank < totals.total || cartEntries.some(([id, q]) => (state.stock[kitchen.id]?.[id] || 0) < q) ? 'disabled' : ''}>
      ${ctx.submitting ? 'Confirming order…' : `Place order · ${money(totals.total)}`}</button>
    <p class="muted small-text">One rider delivers everything together · up to five portions · cash first, then bank/UPI.</p></section>` : '';
  const cartBar = cartEntries.length ? `<button type="button" class="food-cart-bar" data-action="food-cart-open" aria-expanded="${ui.cartOpen}">
    <span>${totals.portions} Item${totals.portions > 1 ? 's' : ''} · ${money(totals.foodTotal)} (+${money(totals.deliveryFee)} delivery${ui.tip ? ` + ₹${ui.tip} tip` : ''})</span><strong>${ui.cartOpen ? 'Hide cart' : 'View cart →'}</strong></button>` : '';

  return `<div class="food-app">
    <header class="food-head">
      <div><small>Delivering to</small><strong>📍 ${esc(location)}</strong></div>
      <span class="food-brand">INDORE <b>EATS</b></span>
    </header>
    <div class="food-venues" role="tablist" aria-label="Restaurants">${FOOD_VENUES.map(v =>
      `<button type="button" role="tab" data-action="food-venue" data-id="${esc(v.id)}" aria-selected="${v.id === kitchen.id}" class="food-venue${v.id === kitchen.id ? ' active' : ''}"><strong>${esc(v.name)}</strong><small>${esc(v.tagline)}${v.pureVeg ? ' · Pure Veg' : ''}</small></button>`).join('')}</div>
    <p class="food-sub">${esc(kitchen.name)} · ${reachable ? `${money(quote.fee)} delivery · ${quote.distance.toFixed(0)} steps · ~${estimateDeliveryMinutes(quote.distance)} mins (batched)` : 'delivery unavailable here'}
      <button type="button" data-action="food-pureveg" aria-pressed="${ui.pureVegOnly}" class="food-pureveg${ui.pureVegOnly ? ' active' : ''}">🟢 Pure Veg only</button></p>
    ${gigPanelHtml(state, player, 'food')}${trackingCard(state, player)}${ratingCard(state, player)}
    ${ctx.problem ? `<p class="food-problem" role="status" data-food-order-status>${esc(ctx.problem)}</p>` : ''}
    <form class="food-search" data-form="food-search" role="search"><span aria-hidden="true">⌕</span>
      <input name="query" type="search" value="${esc(ui.searchQuery)}" placeholder="Search Poha, Dal Bafla, Masala Dosa, Chai..." aria-label="Search dishes" autocomplete="off" data-input="food-search">
      ${ui.searchQuery ? '<button type="button" data-action="food-clear-search" aria-label="Clear search">✕</button>' : ''}</form>
    <div class="food-chips" role="group" aria-label="Food categories">${FOOD_CATEGORIES.map(c =>
      `<button type="button" data-action="food-category" data-category="${esc(c)}" class="${ui.category === c ? 'active' : ''}" aria-pressed="${ui.category === c}">${c === 'Pure Veg' ? '🟢 ' : c === 'Quick Bites' ? '⚡ ' : ''}${esc(c)}</button>`).join('')}</div>
    <div class="food-menu">${menu.map(dish).join('') || '<p class="muted">Is search me koi dish nahi mili.</p>'}</div>
    ${player.zone === 'cafe' ? '<button type="button" class="btn btn-full" data-action="restaurant-menu">Sit and open dine-in menu</button>' : ''}
    ${player.zone === kitchen.id ? `<button type="button" class="btn btn-full" data-action="counter-service">Order at the ${esc(kitchen.name)} counter</button>` : ''}
    <button type="button" class="btn btn-full" data-action="waypoint" data-id="${esc(kitchen.id)}">${ctx.icon('pin')} Visit ${esc(kitchen.name)}</button>
    <details class="food-pulse"><summary>Live Kitchen Pulse · neighbour deliveries</summary>${renderNpcDeliveryStatus(state)}</details>
    ${history ? `<div class="section-heading"><h3>Your deliveries</h3></div>${history}` : ''}
    ${checkout}${cartBar}
  </div>`;
}
