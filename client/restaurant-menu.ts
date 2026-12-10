import type { Actor, ClientApi, DineInOrder, WorldState } from '../shared/types';
import { dineInOrderLines, FOOD_MENU, RESTAURANT_ID } from '../shared/restaurant';
import { productArt } from './item-art';
import { electionFoodPrice } from '../shared/elections';
import './restaurant-menu.css';

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const currentOrder = (state: WorldState, id: string) => state.dineInOrders?.find(order => order.customerId === id && !['completed','cancelled','rejected','leaving'].includes(order.status));
type DiningLine = { item: string; quantity: number };
const orderLines = (order?: DineInOrder): DiningLine[] => {
  return order ? dineInOrderLines(order).filter(line => FOOD_MENU.some(item => item.id === line.item) && line.quantity > 0) : [];
};
/** Portions still on the table (served minus already eaten). */
const remainingLines = (order?: DineInOrder): DiningLine[] => orderLines(order)
  .map(line => ({ item: line.item, quantity: line.quantity - (order?.eatenItems?.find(eaten => eaten.item === line.item)?.quantity || 0) }))
  .filter(line => line.quantity > 0);

/** A local menu; every seat, bill, stock change and meal is validated by the server. */
export class RestaurantMenu {
  private element: HTMLElement;
  private state?: WorldState;
  private player?: Actor;
  private opened = false;
  private renderKey = '';
  private cartOrderId = '';
  private cart = new Map<string, number>();
  private selectionOrderId = '';
  private selection = new Map<string, number>();
  private readonly openListener = (event: Event) => this.open((event as CustomEvent<{seatId?:string}>).detail?.seatId);
  constructor(private api: ClientApi, parent: HTMLElement) {
    this.element = document.createElement('section');
    this.element.id = 'restaurant-menu';
    this.element.className = 'restaurant-menu';
    this.element.setAttribute('aria-label','Aangan dine-in menu');
    this.element.hidden = true;
    parent.append(this.element);
    this.element.addEventListener('click', event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-dining-action]');
      if (!button || button.disabled) return;
      event.stopPropagation();
      const action = button.dataset.diningAction;
      if (action === 'close') { this.opened = false; this.element.hidden = true; return; }
      if (action === 'seat') this.api.send({type:'restaurantSeat'});
      if (action === 'add' || action === 'remove') {
        const item = button.dataset.item;
        if (!item || !this.state || !this.player) return;
        const quantity = this.cart.get(item) || 0;
        if (action === 'add') {
          const total = [...this.cart.values()].reduce((sum, count) => sum + count, 0);
          const stock = this.state.stock[RESTAURANT_ID]?.[item] || 0;
          if (quantity < stock && total < 5) this.cart.set(item, quantity + 1);
        } else if (quantity > 1) this.cart.set(item, quantity - 1);
        else this.cart.delete(item);
        this.renderKey = '';
        this.update(this.state, this.player);
        return;
      }
      if (action === 'order') {
        const items = [...this.cart].map(([item, quantity]) => ({item,quantity}));
        if (items.length) this.api.send({type:'restaurantOrder',items});
      }
      if (action === 'toggle' || action === 'select-add' || action === 'select-remove') {
        const item = button.dataset.item;
        if (!item || !this.state || !this.player) return;
        const remaining = remainingLines(currentOrder(this.state,this.player.id)).find(line => line.item === item)?.quantity || 0;
        const selected = this.selection.get(item) || 0;
        if (action === 'toggle') { if (selected > 0) this.selection.delete(item); else if (remaining > 0) this.selection.set(item, remaining); }
        else if (action === 'select-add') { if (selected < remaining) this.selection.set(item, selected + 1); }
        else if (selected > 1) this.selection.set(item, selected - 1);
        else this.selection.delete(item);
        this.renderKey = '';
        this.update(this.state, this.player);
        return;
      }
      if (action === 'leave') this.api.send({type:'restaurantLeave'});
      if (action === 'eat') this.api.send({type:'restaurantEat'});
      if (action === 'eat-selected') {
        const items = [...this.selection].filter(([,quantity]) => quantity > 0).map(([item,quantity]) => ({item,quantity}));
        if (items.length) { this.selection.clear(); this.api.send({type:'restaurantEat',items}); }
      }
    });
    window.addEventListener('restaurant-menu',this.openListener);
  }
  update(state: WorldState, player: Actor): void {
    this.state = state; this.player = player;
    if (player.zone !== RESTAURANT_ID) { this.opened = false; this.cart.clear(); this.cartOrderId = ''; this.selection.clear(); this.selectionOrderId = ''; }
    this.element.hidden = !this.opened;
    if (!this.opened) return;
    const order = currentOrder(state,player.id);
    if (order?.status === 'choosing' && order.id !== this.cartOrderId) { this.cart.clear(); this.cartOrderId = order.id; }
    if (order?.status !== 'choosing' && this.cart.size) this.cart.clear();
    if (order?.status === 'served' && order.id !== this.selectionOrderId) { this.selection.clear(); this.selectionOrderId = order.id; }
    if (order?.status !== 'served' && this.selection.size) { this.selection.clear(); this.selectionOrderId = ''; }
    // Prune/clamp the selection to what is still on the table (e.g. after
    // eating part of the order or eating a portion from Inventory).
    for (const [item,quantity] of this.selection) {
      const remaining = remainingLines(order).find(line => line.item === item)?.quantity || 0;
      if (remaining <= 0) this.selection.delete(item);
      else if (quantity > remaining) this.selection.set(item, remaining);
    }
    const key = JSON.stringify([order?.id,order?.status,order?.item,orderLines(order),order?.paidAt,order?.eatenItems,player.cash,state.speed,this.api.getConnection(),[...this.cart],[...this.selection],FOOD_MENU.map(item => state.stock[RESTAURANT_ID]?.[item.id])]);
    if (key === this.renderKey) return;
    this.renderKey = key;
    this.render(order);
  }
  private open(seatId?: string) {
    if (!this.state || !this.player) return;
    if (this.player.zone !== RESTAURANT_ID) return;
    this.opened = true; this.renderKey = '';
    if (!currentOrder(this.state,this.player.id)) this.api.send({type:'restaurantSeat',seatId});
    this.update(this.state,this.player);
  }
  private render(order?: DineInOrder): void {
    const state = this.state!, player = this.player!, connected = this.api.getConnection() === 'connected';
    const scrollTop=this.element.querySelector<HTMLElement>('.dining-menu-content')?.scrollTop || 0;
    const focused=this.element.contains(document.activeElement) ? document.activeElement as HTMLButtonElement : undefined;
    const focusAction=focused?.dataset.diningAction, focusItem=focused?.dataset.item;
    const lines = orderLines(order);
    const cartLines = FOOD_MENU.filter(item => (this.cart.get(item.id) || 0) > 0)
      .map(item => ({ item, quantity: this.cart.get(item.id)! }));
    const cartTotal = cartLines.reduce((sum, line) => sum + electionFoodPrice(this.state!, line.item.price) * line.quantity, 0);
    const cartCount = cartLines.reduce((sum, line) => sum + line.quantity, 0);
    const labels: Record<string,string> = {
      seated:'Waiting for your waiter to take the order',
      ordered:'Your order is with the kitchen',
      preparing:'A chef is cooking your meal',
      ready:'Your meal is ready for collection',
      serving:'A waiter is bringing your meal to the table',
      served:'Your order is served. Tick the items you want to eat now, or eat the entire order.',
      eating:'Enjoy your meal with the neighbours',
    };
    const choosing = order?.status === 'choosing';
    const button = (label:string, action:string, attrs='') => `<button type="button" class="btn" data-dining-action="${action}" ${attrs}>${label}</button>`;
    const menu = choosing ? [...new Set(FOOD_MENU.map(item => item.category))].map(category => `<section class="dining-category"><h3>${escape(category)}</h3>${FOOD_MENU.filter(item => item.category === category).map(item => {
      const stock = state.stock[RESTAURANT_ID]?.[item.id] || 0;
      const quantity = this.cart.get(item.id) || 0;
      const orderCount = [...this.cart.values()].reduce((sum, count) => sum + count, 0);
      return `<article class="dining-dish"><span class="product-icon">${productArt(item.id,item.category === 'Drinks' ? String(item.id) === 'water' ? '💧' : String(item.id) === 'lassi' ? '🥛' : '🥤' : '🍽')}</span><div><strong>${escape(item.name)}</strong><small>Rs ${electionFoodPrice(state,item.price)}${item.hunger ? ` · Hunger +${item.hunger}` : ''}${('water' in item && item.water) ? ` · Water +${item.water}` : ''} · ${stock ? 'Available' : 'Sold out'}</small></div><div class="dining-quantity" aria-label="${escape(item.name)} quantity"><button type="button" class="btn" data-dining-action="remove" data-item="${escape(item.id)}" aria-label="Remove one ${escape(item.name)}" ${quantity <= 0 ? 'disabled' : ''}>−</button><span data-cart-quantity="${escape(item.id)}" aria-live="polite">${quantity}</span><button type="button" class="btn" data-dining-action="add" data-item="${escape(item.id)}" aria-label="Add one ${escape(item.name)}" ${!connected || state.speed === 0 || stock <= quantity || orderCount >= 5 ? 'disabled' : ''}>+</button></div></article>`;
    }).join('')}</section>`).join('') : '';
    this.element.innerHTML = `<header class="dining-menu-header"><div><small>AANGAN FAMILY RESTAURANT</small><h2>Dine-in menu</h2></div>${button('&#215;','close','aria-label="Close dine-in menu"')}</header>
      <div class="dining-menu-content">
      <p class="dining-menu-note">${order ? choosing ? 'You are seated. Add up to five portions; a waiter takes the order and you pay when it reaches your table.' : escape(labels[order.status] || 'Your table is reserved') : 'Stand next to a free dining chair, then sit to choose a meal.'}</p>
      <p class="dining-wallet">Cash: Rs ${Math.floor(player.cash)} · Table service has no delivery fee</p>
      ${state.speed === 0 ? '<p class="dining-menu-note">Town paused. Resume the shared clock to order and receive service.</p>' : ''}
      ${!connected ? '<p class="dining-menu-note">Reconnecting. Table service controls will return when connected.</p>' : ''}
      ${order && lines.length ? `<article class="dining-order-status" role="status"><strong>Your order</strong>${order.status === 'served' ? `<div class="dining-select-lines">${remainingLines(order).map(line => { const item = FOOD_MENU.find(entry => entry.id === line.item)!; const selected = this.selection.get(line.item) || 0; return `<div class="dining-select-line${selected ? ' selected' : ''}"><button type="button" class="dining-select-toggle" data-dining-action="toggle" data-item="${escape(item.id)}" role="checkbox" aria-checked="${selected > 0}" aria-label="Select ${escape(item.name)} to eat"><span class="dining-checkbox" aria-hidden="true">${selected ? '✓' : ''}</span><span class="product-icon">${productArt(item.id,item.category === 'Drinks' ? '🥤' : '🍽')}</span><span class="dining-select-name">${escape(item.name)}<small>${line.quantity} on table${selected ? ` · ${selected} selected` : ''}</small></span></button><div class="dining-quantity" aria-label="${escape(item.name)} selected quantity"><button type="button" class="btn" data-dining-action="select-remove" data-item="${escape(item.id)}" aria-label="Eat one less ${escape(item.name)}" ${selected <= 0 ? 'disabled' : ''}>−</button><span data-selected-quantity="${escape(item.id)}" aria-live="polite">${selected}</span><button type="button" class="btn" data-dining-action="select-add" data-item="${escape(item.id)}" aria-label="Eat one more ${escape(item.name)}" ${selected >= line.quantity ? 'disabled' : ''}>+</button></div></div>`; }).join('')}</div>` : `<div class="dining-order-lines">${lines.map(line => { const item = FOOD_MENU.find(entry => entry.id === line.item)!; return `<div class="dining-order-line"><span class="product-icon">${productArt(item.id,item.category === 'Drinks' ? '🥤' : '🍽')}</span><span>${escape(item.name)} × ${line.quantity}</span></div>`; }).join('')}</div>`}<span>${escape(labels[order.status] || order.status)}</span><small>Rs ${order.price} ${order.paidAt === undefined ? 'due when served' : 'paid'} · Stay at your table</small></article>` : ''}
      ${choosing && cartLines.length ? `<article class="dining-cart-status" role="status"><strong>Your order · ${cartCount}/5 portions</strong>${cartLines.map(({item,quantity}) => `<div class="dining-cart-line"><span>${escape(item.name)} × ${quantity}</span><span>Rs ${electionFoodPrice(state,item.price) * quantity}</span></div>`).join('')}<small>Total Rs ${cartTotal} · due when served</small></article>${button(`Place order · Rs ${cartTotal}`,'order',`aria-label="Place dine-in order for Rs ${cartTotal}" ${!connected || state.speed === 0 || player.cash < cartTotal ? 'disabled' : ''}`)}` : ''}
      ${menu}
      ${order?.status === 'served' ? button(`Eat selected order${this.selection.size ? ` (${[...this.selection.values()].reduce((sum,count) => sum+count,0)})` : ''}`,'eat-selected',!connected || state.speed === 0 || !this.selection.size ? 'disabled' : '') + button('Eat entire order','eat',!connected || state.speed === 0 ? 'disabled' : '') : ''}
      ${!order ? button('Sit at a nearby free chair','seat',!connected || state.speed === 0 ? 'disabled' : '') : button(order.paidAt === undefined ? 'Leave table / cancel order' : 'Leave table','leave',!connected || state.speed === 0 ? 'disabled' : '')}
      <p class="dining-menu-footnote">Close the menu to watch the kitchen. Press E to reopen it. Moving away releases your seat. Unserved food is not charged; paid meals and drinks stay in Inventory until you use them.</p>
      </div>`;
    if (focusAction) {
      const replacement=Array.from(this.element.querySelectorAll<HTMLButtonElement>('button[data-dining-action]'))
        .find(button => button.dataset.diningAction===focusAction && button.dataset.item===focusItem);
      replacement?.focus({preventScroll:true});
    }
    const content=this.element.querySelector<HTMLElement>('.dining-menu-content');
    if (content) content.scrollTop=scrollTop;
  }
  destroy(): void { window.removeEventListener('restaurant-menu',this.openListener); this.element.remove(); }
}
