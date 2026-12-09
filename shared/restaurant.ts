import { npcPurchaseFunds } from './joint-funds';
import { assignedCompanyVehicle, beginDeliveryTrip, deliveryVehicleProblem } from './vehicle-economy';
import type { Actor, DineInOrder, FoodOrder, FoodOrderLine, Point, Prop, WorldState } from './types';
import { building } from './world';
import { findPath, isOpen, lineOfSight, standAt } from './pathfinding';
import { SECRET_ENTRANCE } from './underworld';
import { npcNeedKind, npcNeedsRecovery } from './npc-needs';
import { nextShift, shiftAt } from './work';
import { npcRestWindow, npcSleepPeriod } from './sleep-schedule';

export const RESTAURANT_ID = 'cafe';
export interface FoodMenuItem { id: string; name: string; category: string; price: number; hunger: number; water?: number }
export const FOOD_MENU: readonly FoodMenuItem[] = [
  { id: 'poha', name: 'Poha', category: 'Indian', price: 25, hunger: 32 },
  { id: 'jalebi', name: 'Jalebi', category: 'Indian', price: 20, hunger: 20 },
  { id: 'thali', name: 'Dal bafla thali', category: 'Indian', price: 90, hunger: 65 },
  { id: 'dosa', name: 'Masala dosa', category: 'South Indian', price: 55, hunger: 45 },
  { id: 'idli', name: 'Idli sambar', category: 'South Indian', price: 40, hunger: 40 },
  { id: 'noodles', name: 'Vegetable noodles', category: 'Chinese', price: 85, hunger: 55 },
  { id: 'friedrice', name: 'Vegetable fried rice', category: 'Chinese', price: 90, hunger: 60 },
  { id: 'pizza', name: 'Margherita pizza', category: 'Italian', price: 140, hunger: 65 },
  { id: 'pasta', name: 'Tomato pasta', category: 'Italian', price: 120, hunger: 60 },
  { id: 'samosa', name: 'Punjabi samosa', category: 'Indian', price: 35, hunger: 28 },
  { id: 'paneer_tikka', name: 'Paneer tikka', category: 'Indian', price: 110, hunger: 58 },
  { id: 'biryani', name: 'Indore dum biryani', category: 'Indian', price: 130, hunger: 72 },
  { id: 'gulab_jamun', name: 'Gulab jamun', category: 'Indian', price: 45, hunger: 25 },
  { id: 'chai', name: 'Chai', category: 'Drinks', price: 15, hunger: 8, water: 18 },
  { id: 'coffee', name: 'Coffee', category: 'Drinks', price: 60, hunger: 12, water: 12 },
  { id: 'water', name: 'Water bottle', category: 'Drinks', price: 12, hunger: 0, water: 55 },
  { id: 'nimbupani', name: 'Nimbu pani', category: 'Drinks', price: 35, hunger: 8, water: 40 },
  { id: 'lassi', name: 'Sweet lassi', category: 'Drinks', price: 50, hunger: 20, water: 30 },
];
const WATER_PRICE = FOOD_MENU.find(item => item.id === 'water')!.price;
const BASIC_MEAL_PRICE = FOOD_MENU.find(item => item.id === 'poha')!.price + WATER_PRICE;
/** One fee per order follows the actual street route, never interior coordinates. */
export function foodDeliveryQuote(customer: Pick<Actor,'zone'|'x'|'y'> & Partial<Pick<Actor,'underworldAccess'>>): { distance: number; fee: number } {
  const restaurant=building(RESTAURANT_ID)!;
  const target=customer.zone==='town' ? {x:customer.x,y:customer.y}
    : customer.zone==='tailor'&&customer.underworldAccess ? SECRET_ENTRANCE : building(customer.zone)?.door;
  if(!target||!isOpen('town',target.x,target.y))return{distance:Infinity,fee:Infinity};
  const path=findPath('town',restaurant.door,target);
  if(!path.length)return{distance:Infinity,fee:Infinity};
  let from=restaurant.door,total=0;
  for(const point of path){total+=Math.hypot(point.x-from.x,point.y-from.y);from=point;}
  return{distance:Math.round(total*10)/10,fee:10+3*Math.ceil(Math.max(0,total-1e-6)/10)};
}
export const SHOP_LOCATIONS: Record<string, string[]> = {
  ...Object.fromEntries(FOOD_MENU.map(item => [item.id, [RESTAURANT_ID]])),
  groceries: ['grocer'], petfood: ['grocer'], medicine: ['pharmacy', 'hospital'], pistol: ['gunshop'], revolver: ['gunshop'], shotgun: ['gunshop'], rifle: ['gunshop'], smg: ['gunshop'], ammo: ['gunshop'], riot_shield: ['gunshop'], kevlar_vest: ['gunshop'], smoke_grenade: ['gunshop'], night_goggles: ['gunshop'],
};
export const FOOD_STAFF: Record<string, { job: string; shift: [number, number]; delivery?: boolean }> = {
  sunita: { job: 'Barista', shift: [360, 960] },
  priya: { job: 'Restaurant chef', shift: [360, 960] },
  kabir: { job: 'Barista', shift: [840, 1440] },
  mohan: { job: 'Restaurant chef', shift: [840, 1440] },
  food_courier: { job: 'Food delivery rider', shift: [360, 960], delivery: true },
  food_courier2: { job: 'Food delivery rider', shift: [840, 1440], delivery: true },
  food_courier3: { job: 'Food delivery rider', shift: [360, 960], delivery: true },
  food_courier4: { job: 'Food delivery rider', shift: [420, 1020], delivery: true },
  aarav: { job: 'Restaurant chef', shift: [360, 960] },
  diya: { job: 'Restaurant server', shift: [840, 1440] },
  restaurant_server_day: { job: 'Restaurant server', shift: [360, 960] },
  restaurant_server_day2: { job: 'Restaurant server', shift: [360, 960] },
  restaurant_server_evening: { job: 'Restaurant server', shift: [840, 1440] },
  restaurant_chef_evening: { job: 'Restaurant chef', shift: [840, 1440] },
  restaurant_chef_relief: { job: 'Restaurant chef', shift: [960, 1440] },
  food_courier_relief: { job: 'Food delivery rider', shift: [960, 1440], delivery: true },
};
export const MEAL_WINDOWS = [
  { name: 'breakfast', start: 450, end: 600 },
  { name: 'lunch', start: 720, end: 900 },
  { name: 'dinner', start: 1140, end: 1320 },
] as const;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const activeOrder = (order: FoodOrder) => !['delivered', 'cancelled'].includes(order.status);
const activeDineIn = (order: DineInOrder) => !['completed', 'rejected', 'cancelled'].includes(order.status);
const holdsSeat = (order: DineInOrder) => activeDineIn(order) && order.status !== 'leaving';
const servicePriority: Record<DineInOrder['status'],number> = { serving:0,ready:1,preparing:2,ordered:3,seated:4,choosing:5,walking:5,served:6,eating:6,leaving:7,completed:8,rejected:8,cancelled:8 };
export const restaurantSeatPoint = (seat: Prop): Point => ({ x: seat.x + (seat.w || 1) / 2, y: seat.y + (seat.h || 1) / 2 });
/** Cart lines are authoritative; older NPC/player saves still use item and bundled water. */
export function dineInOrderLines(order: Pick<DineInOrder,'item'|'items'|'waterQuantity'>): FoodOrderLine[] {
  if (order.items?.length) return order.items;
  return [
    ...(order.item ? [{item:order.item,quantity:1}] : []),
    ...(order.waterQuantity ? [{item:'water',quantity:order.waterQuantity}] : []),
  ];
}
/** Normalize current carts and old single-item deliveries. */
export function foodOrderLines(order: Pick<FoodOrder,'item'|'quantity'|'items'|'waterQuantity'>): FoodOrderLine[] {
  return [...(order.items?.length ? order.items : [{item:order.item,quantity:order.quantity}]),
    ...(order.waterQuantity ? [{item:'water',quantity:order.waterQuantity}] : [])];
}
/** Breakfast keeps its 27% cohort; quieter lunch/dinner rounds serve four customers. */
export function mealDeliveryResidents(state: WorldState, mealSlot = Math.floor(state.minutes / 1440) * 3): string[] {
  const eligible = Object.values(state.npcs).filter(a => a.workplace !== RESTAURANT_ID && (a.shift?.[1] || 0) <= 1440).map(a => a.id).sort();
  const day = Math.floor(mealSlot / 3), meal = mealSlot % 3;
  const breakfastCount = Math.round(Object.keys(state.npcs).length * .27);
  const count = Math.min(eligible.length, meal === 0 ? breakfastCount : 4);
  const offset = (day * Math.max(1,breakfastCount) + meal * 7) % Math.max(1,eligible.length);
  return Array.from({length:count}, (_,i) => eligible[(offset+i) % eligible.length]);
}
/** Preserve the established breakfast selection and its save-compatible day argument. */
export function breakfastDeliveryResidents(state: WorldState, day = Math.floor(state.minutes / 1440)): string[] {
  return mealDeliveryResidents(state,day * 3);
}
let sequence = 0;
type Hooks = {
  goal: (actor: Actor, zone: string, point: Point, activity: string) => void;
  stop: (id: string) => void;
  activeShift: (actor: Actor) => boolean;
  transaction: (actor: Actor, amount: number, reason: string, incomeKind?:'tip') => void; recordFoodSpend?:(actor:any,amount:number)=>void;
  eat: (actor: Actor, item: string) => string;
  say: (id: string, text: string) => unknown;
  props: (zone: string) => Prop[];
};
type Seat = { seat: Prop; table: Prop; point: Point };
type OrderIndex = {
  at: number; foodSource: FoodOrder[]; diningSource: DineInOrder[]; foodLength: number; diningLength: number;
  food: FoodOrder[]; dining: DineInOrder[]; managed: Set<string>; pending: Set<string>;
  diners: Map<string, DineInOrder[]>; claimedSeats: Set<string>; statuses: Map<DineInOrder, DineInOrder['status']>;
};

/** Persisted table service and deliveries both use the town's stock, money and physical staff. */
export class RestaurantService {
  private seatingCache?: { props: Prop[]; seats: Seat[]; byId: Map<string, Seat> };
  private servicePoints = new Map<string, Point[]>();
  private residentIndices?: { count: number; indices: Map<string, number> };
  private rosterCache?: { at: number; source: WorldState['npcs']; ids: string[]; all: Actor[]; staff: Actor[]; chefs: Actor[]; waiters: Actor[]; couriers: Actor[] };
  private fixtureCache?: { props: Prop[]; pickup: Point; stoves: Prop[]; chefPoints: Map<number, Point> };
  private orderCache?: OrderIndex;
  private orderIndexesDirty = false;
  private diningQueue?: DineInOrder[];
  private diningQueueDirty = true;
  private diningHistoryDirty = true;
  private diningHistorySource?: DineInOrder[];
  private diningHistoryLength = 0;
  private nextDiningExpiry = Infinity;
  constructor(private state: WorldState, private hooks: Hooks) {
    state.foodOrders ||= [];
    state.dineInOrders ||= [];
    state.restaurantSupplyDay ??= Math.floor(state.minutes / 1440);
    const stock = state.stock[RESTAURANT_ID] ||= {};
    for (const item of FOOD_MENU) stock[item.id] ??= item.id === 'water' ? Math.max(120,Object.keys(state.npcs).length * 3) : 120;
    // Older saves released the rider at the customer's door. Recover that same
    // parked company scooter instead of abandoning it or creating a replacement.
    for (const actor of Object.values(state.npcs)) {
      if (!FOOD_STAFF[actor.id]?.delivery || actor.deliveryReturn || (state.foodOrders??[]).some(order=>order.courierId===actor.id&&activeOrder(order))) continue;
      const vehicle=assignedCompanyVehicle(state,actor);
      if (vehicle && (state.foodOrders??[]).some(order=>order.courierId===actor.id&&!activeOrder(order))
        && (vehicle.parking?.buildingId && vehicle.parking.buildingId!==RESTAURANT_ID || distance(vehicle,building(RESTAURANT_ID)!.door)>28)) this.returnScooter(actor);
    }
    const claimed = new Set<string>();
    for (const order of state.dineInOrders) {
      if (!holdsSeat(order)) continue;
      // Old saves started a player meal automatically. Keep its paid portion until the player chooses Eat.
      if (order.customerId in state.players && order.status === 'eating' && order.eatenAt === undefined) {
        this.setDiningStatus(order,'served'); delete order.eatUntil;
        delete state.players[order.customerId].diningUntil;
      }
      if (!this.seatFor(order) || claimed.has(order.seatId)) this.finishDining(order, 'cancelled');
      else claimed.add(order.seatId);
    }
  }
  private actor(id: string): Actor | undefined { return this.state.players[id] || this.state.npcs[id]; }
  private roster() {
    if (this.rosterCache?.at === this.state.minutes && this.rosterCache.source === this.state.npcs) return this.rosterCache;
    const all = Object.values(this.state.npcs), staff = all.filter(actor => actor.workplace === RESTAURANT_ID);
    return this.rosterCache = { at:this.state.minutes,source:this.state.npcs,ids:all.map(actor=>actor.id),all,staff,
      chefs:staff.filter(actor => actor.job === 'Restaurant chef'),
      waiters:staff.filter(actor => actor.job === 'Restaurant server' || actor.job === 'Barista'),
      couriers:all.filter(actor => actor.job==='Food delivery rider') };
  }
  private index(actor: Actor) {
    const ids = this.roster().ids;
    if (!this.residentIndices || this.residentIndices.count !== ids.length) {
      this.residentIndices = { count: ids.length, indices: new Map(ids.sort().map((id, index) => [id, index])) };
    }
    return this.residentIndices.indices.get(actor.id) || 0;
  }
  private activeOrders() {
    const foodSource = this.state.foodOrders!, diningSource = this.state.dineInOrders!, cache = this.orderCache;
    const sourceChanged = !cache || cache.foodSource !== foodSource || cache.diningSource !== diningSource
      || cache.foodLength !== foodSource.length || cache.diningLength !== diningSource.length;
    if (!sourceChanged && cache.at === this.state.minutes && !this.orderIndexesDirty) return cache;
    // Archived receipts do not need scanning at every movement step. Reconcile
    // the small active subset instead, keeping mutable eligibility checks live.
    const food = (sourceChanged ? foodSource : cache.food).filter(activeOrder);
    const dining = (sourceChanged ? diningSource : cache.dining).filter(activeDineIn);
    const managed = new Set<string>(), pending = new Set<string>(), diners = new Map<string,DineInOrder[]>(), claimedSeats = new Set<string>();
    const statuses = new Map<DineInOrder,DineInOrder['status']>();
    for (const order of food) { pending.add(order.customerId); if (order.courierId) managed.add(order.courierId); }
    for (const order of dining) {
      managed.add(order.customerId);
      const meals = diners.get(order.customerId); if (meals) meals.push(order); else diners.set(order.customerId,[order]);
      if (holdsSeat(order)) claimedSeats.add(order.seatId);
      if (order.waiterId && ['seated','ready','serving'].includes(order.status)) managed.add(order.waiterId);
      if (order.chefId && order.status === 'preparing') managed.add(order.chefId);
      if (cache?.statuses.get(order) !== order.status) this.diningQueueDirty = true;
      statuses.set(order,order.status);
    }
    if (sourceChanged || cache?.dining.length !== dining.length) this.diningQueueDirty = true;
    this.orderIndexesDirty = false;
    return this.orderCache = { at:this.state.minutes,foodSource,diningSource,foodLength:foodSource.length,diningLength:diningSource.length,
      food,dining,managed,pending,diners,claimedSeats,statuses };
  }
  private setDiningStatus(order: DineInOrder, status: DineInOrder['status']) {
    if (order.status !== status) this.diningQueueDirty = true;
    order.status = status; this.orderIndexesDirty = true;
    if (!activeDineIn(order)) this.diningHistoryDirty = true;
  }
  private setFoodStatus(order: FoodOrder, status: FoodOrder['status']) {
    order.status = status; this.orderIndexesDirty = true;
  }
  private diningFor(id: string) { return this.activeOrders().diners.get(id)?.[0]; }
  private sortedDining() {
    const orders = this.activeOrders();
    if (!this.diningQueue || this.diningQueueDirty) {
      this.diningQueue = [...orders.dining].sort((a,b)=>servicePriority[a.status]-servicePriority[b.status] || a.createdAt-b.createdAt);
      this.diningQueueDirty = false;
    }
    return this.diningQueue;
  }
  private compactDiningHistory() {
    const source = this.state.dineInOrders!, now = this.state.minutes;
    if (!this.diningHistoryDirty && this.diningHistorySource === source && this.diningHistoryLength === source.length && now < this.nextDiningExpiry) return;
    const active = source.filter(activeDineIn), history = source.filter(order=>!activeDineIn(order) && now-order.updatedAt<2880).slice(-240);
    const result = [...history,...active];
    if (result.length !== source.length || result.some((order,index)=>order !== source[index])) this.state.dineInOrders = result;
    this.diningHistorySource = this.state.dineInOrders; this.diningHistoryLength = result.length; this.diningHistoryDirty = false;
    this.nextDiningExpiry = history.reduce((at,order)=>Math.min(at,order.updatedAt+2880),Infinity);
  }
  private healthy(actor: Actor) { return actor.needs.health >= 20 && !actor.hospitalUntil && !actor.jailUntil; }
  private recovering(actor: Actor | undefined) { return !!actor && actor.id in this.state.npcs && npcNeedsRecovery(actor); }
  private dinerRecovering(actor: Actor) { return this.recovering(actor) && npcNeedKind(actor) !== 'food'; }
  private vendor() {
    return this.roster().staff.find(a => !FOOD_STAFF[a.id]?.delivery && a.zone === RESTAURANT_ID && this.healthy(a) && !this.recovering(a) && this.hooks.activeShift(a));
  }
  private canOrder() {
    return this.roster().staff.some(a => !FOOD_STAFF[a.id]?.delivery && this.healthy(a) && this.hooks.activeShift(a));
  }
  private mealSlot(): number {
    const minute = this.state.minutes % 1440;
    return Math.floor(this.state.minutes / 1440) * 3 + (minute < 660 ? 0 : minute < 1020 ? 1 : 2);
  }
  private foodBudget(actor: Actor) {
    const day = Math.floor(this.state.minutes / 1440);
    if (actor.npcFoodBudget?.day !== day) {
      // Recover today's existing receipts when loading a town from before budgets.
      const delivery = this.state.foodOrders!.filter(o => o.customerId === actor.id && o.status !== 'cancelled' && Math.floor(o.createdAt / 1440) === day).reduce((sum,o) => sum + o.total,0);
      const tables = this.state.dineInOrders!.filter(o => o.customerId === actor.id && o.paidAt !== undefined && Math.floor(o.paidAt / 1440) === day).reduce((sum,o) => sum + o.price,0);
      actor.npcFoodBudget = { day, spent: delivery + tables };
    }
    return actor.npcFoodBudget;
  }
  private mealAllowance(actor: Actor, slot: number, current?: DineInOrder): number {
    const budget = this.foodBudget(actor);
    const income = actor.job === 'Unemployed' ? 400 : actor.salary && actor.salary > 0 ? actor.salary : 1330;
    // Keep 40% of daily income for the household, and a basic meal for each
    // remaining meal window. An unpaid table bill is already committed money.
    const reserved = (this.activeOrders().diners.get(actor.id) || []).filter(o => o !== current && o.paidAt === undefined).reduce((sum,o) => sum + o.price,0);
    const available = Math.min(npcPurchaseFunds(this.state,actor) - reserved, Math.floor(income * .6) - budget.spent - reserved);
    return Math.max(0, available - Math.max(0, 2 - slot % 3) * BASIC_MEAL_PRICE);
  }
  private recordFoodSpend(actor: Actor, amount: number, purchasedAt = this.state.minutes) {
    if (actor.id in this.state.players) return;
    const budget = this.foodBudget(actor);
    if (Math.floor(purchasedAt / 1440) === budget.day) budget.spent = Math.max(0,budget.spent + amount);
  }
  private mealWaterQuantity(actor: Actor, item: FoodMenuItem, quantity = 1): number {
    return !(actor.id in this.state.players) && item.category !== 'Drinks' ? quantity : 0;
  }
  private itemFor(actor: Actor, slot: number, deliveryFee = 0, current?: DineInOrder): string | undefined {
    const options = slot % 3 === 0 ? ['poha', 'dosa', 'idli', 'samosa'] : ['thali', 'noodles', 'friedrice', 'pizza', 'pasta', 'paneer_tikka', 'biryani', 'gulab_jamun'];
    const offset = (this.index(actor) + Math.floor(slot / 3)) % options.length;
    const ordered = [...options.slice(offset), ...options.slice(0, offset), 'poha', 'idli', 'samosa'];
    const allowance = this.mealAllowance(actor,slot,current);
    return ordered.find(id => {
      const item=FOOD_MENU.find(m => m.id === id)!, waterQuantity=this.mealWaterQuantity(actor,item);
      return this.state.stock[RESTAURANT_ID][id] > 0 && this.state.stock[RESTAURANT_ID].water >= waterQuantity
        && item.price + waterQuantity * WATER_PRICE + deliveryFee <= allowance;
    });
  }
  canAffordMeal(actor: Actor): boolean { return !!this.itemFor(actor,this.mealSlot()); }
  private seats() {
    const props = this.hooks.props(RESTAURANT_ID);
    if (this.seatingCache?.props === props) return this.seatingCache.seats;
    const tables = props.filter(p => p.kind === 'table');
    const seats = props.filter(p => p.kind === 'chair').flatMap(seat => {
      const point = restaurantSeatPoint(seat);
      const table = [...tables].sort((a,b) => distance(point, restaurantSeatPoint(a)) - distance(point, restaurantSeatPoint(b)))[0];
      return table && distance(point, restaurantSeatPoint(table)) < 3.5 && isOpen(RESTAURANT_ID, point.x, point.y, props) ? [{ seat, table, point }] : [];
    });
    this.servicePoints.clear();
    this.seatingCache = { props, seats, byId:new Map(seats.map(seat=>[seat.seat.id,seat])) }; return seats;
  }
  private seatFor(order: DineInOrder) { this.seats(); const seat = this.seatingCache!.byId.get(order.seatId); return seat?.table.id === order.tableId ? seat : undefined; }
  private speech(actor: Actor | undefined, text: string) { if (actor) actor.speech = { text, until: this.state.minutes + 6 }; }
  private fixtures() {
    const props = this.hooks.props(RESTAURANT_ID);
    if (this.fixtureCache?.props === props) return this.fixtureCache;
    const counter = props.find(p => p.kind === 'counter' && /order|collection|pickup/i.test(p.name));
    const pickup = counter ? standAt(RESTAURANT_ID, { x: counter.x + Math.min(2, (counter.w || 1) / 2), y: counter.y + (counter.h || 1) + .8 }, props) : { x: 6, y: 8 };
    return this.fixtureCache = { props,pickup,stoves:props.filter(p=>p.kind === 'stove'),chefPoints:new Map<number,Point>() };
  }
  private pickup(): Point { return this.fixtures().pickup; }
  private chefPoint(chef: Actor): Point {
    const fixtures = this.fixtures(), index = Math.max(0,this.roster().chefs.findIndex(actor=>actor.id === chef.id)) % Math.max(1,fixtures.stoves.length);
    let point = fixtures.chefPoints.get(index);
    if (!point) {
      const stove = fixtures.stoves[index];
      point = stove ? standAt(RESTAURANT_ID,{x:stove.x+(stove.w||1)/2,y:stove.y+(stove.h||1)+1.5},fixtures.props) : {x:7,y:4.5};
      fixtures.chefPoints.set(index,point);
    }
    return point;
  }
  private worker(kind: 'waiter' | 'chef', order: DineInOrder): Actor | undefined {
    const target = this.actor(order.customerId) || this.pickup();
    let nearest: Actor | undefined, best = Infinity;
    for (const actor of kind === 'chef' ? this.roster().chefs : this.roster().waiters) {
      if (actor.workplace !== RESTAURANT_ID || actor.zone !== RESTAURANT_ID || !this.healthy(actor)
        || this.recovering(actor)
        || (kind === 'chef' ? actor.job !== 'Restaurant chef' : actor.job !== 'Restaurant server' && actor.job !== 'Barista')
        || !this.hooks.activeShift(actor) || this.manages(actor.id)) continue;
      const score = distance(actor, target);
      if (score < best) { nearest = actor; best = score; }
    }
    return nearest;
  }
  private servicePoint(order: DineInOrder, worker: Actor): Point | undefined {
    const seat = this.seatFor(order); if (!seat) return undefined;
    let points = this.servicePoints.get(seat.seat.id);
    if (!points) {
      const { x, y } = seat.point;
      points = [{ x:x-1.2, y },{ x:x+1.2, y },{ x, y:y-1.2 },{ x, y:y+1.2 }]
        .filter(p => isOpen(RESTAURANT_ID,p.x,p.y,this.hooks.props(RESTAURANT_ID)));
      this.servicePoints.set(seat.seat.id, points);
    }
    // Keep an approach for the whole order. Choosing the nearest side again
    // while walking can alternate between two sides and restart every route.
    if (order.servicePoint && points.some(point => distance(point,order.servicePoint!) < .01)) return order.servicePoint;
    let nearest: Point | undefined, best = Infinity;
    for (const point of points) { const score = distance(worker, point); if (score < best) { nearest = point; best = score; } }
    order.servicePoint = nearest && { ...nearest };
    return nearest;
  }
  manages(id: string) {
    const actor=this.actor(id);
    return !!actor?.deliveryReturn || this.activeOrders().managed.has(id);
  }
  hasPending(id: string) { return this.activeOrders().pending.has(id); }
  private startDining(actor: Actor, slot: number): boolean {
    if (this.diningFor(actor.id)) return true;
    const item = this.itemFor(actor,slot);
    if (!item) { delete actor.mealSlot; return false; }
    const claimed = this.activeOrders().claimedSeats;
    const seat = this.seats().find(s => !claimed.has(s.seat.id));
    actor.mealSlot = slot;
    if (!seat) {
      const cafe = building(RESTAURANT_ID)!;
      this.hooks.goal(actor,'town',{ x:cafe.door.x + 1.5 + this.index(actor) % 3, y:cafe.door.y + 2 + Math.floor(this.index(actor) % 9 / 3) },'Waiting outside for a restaurant table');
      return true;
    }
    const now = this.state.minutes, menu = FOOD_MENU.find(m => m.id === item)!, waterQuantity = this.mealWaterQuantity(actor,menu);
    this.state.dineInOrders!.push({ id:`table-meal-${Date.now().toString(36)}-${(++sequence).toString(36)}`, customerId:actor.id, seatId:seat.seat.id, tableId:seat.table.id, item,
      waterQuantity:waterQuantity || undefined, price:menu.price + waterQuantity * WATER_PRICE, mealSlot:slot, status:'walking', createdAt:now, updatedAt:now });
    this.hooks.goal(actor,RESTAURANT_ID,seat.point,`Going to a table for ${MEAL_WINDOWS[slot % 3].name} meal`);
    return true;
  }
  /** Office lunches rotate; a work break includes travel, waiting and eating. */
  private workMealWindow(actor: Actor): { start: number; end: number } | undefined {
    const duty=shiftAt(actor,this.state.minutes);
    if(!duty)return;
    const peers=this.roster().all.filter(peer=>peer.workplace===actor.workplace).sort((a,b)=>a.id.localeCompare(b.id));
    const rank=Math.max(0,peers.findIndex(peer=>peer.id===actor.id));
    const offset=actor.workplace==='office'?(rank%3)*15+Math.floor(rank/3)*60:(rank%4)*10;
    const start=duty.start+180+offset;
    return {start,end:Math.min(start+45,duty.end-30)};
  }
  /** Own a resident's routine throughout travel, seated service, eating and departure. */
  schedule(actor: Actor, restWindow: boolean): boolean {
    if (this.dinerRecovering(actor)) return false;
    if (this.diningFor(actor.id)) return true;
    if ((actor.diningUntil || 0) > this.state.minutes) return true;
    delete actor.diningUntil;
    if (this.hasPending(actor.id)) {
      if (this.hooks.activeShift(actor)) return false;
      actor.activity = 'Waiting for a restaurant meal delivery'; return true;
    }
    if (actor.workplace === RESTAURANT_ID && this.hooks.activeShift(actor)) return false;
    if (restWindow || actor.needs.energy < 15) return false;
    const day = Math.floor(this.state.minutes / 1440), minute = this.state.minutes % 1440, offset = (this.index(actor) % 8) * 9;
    const duty=shiftAt(actor,this.state.minutes,40), breakWindow=this.workMealWindow(actor);
    // Breakfast cannot consume the morning commute or continue through clock-in.
    const coming=nextShift(actor,this.state.minutes);
    if(!duty&&coming&&coming.start-this.state.minutes<75)return false;
    if (actor.mealSlot !== undefined && actor.mealSlot < day * 3) delete actor.mealSlot;
    const due = MEAL_WINDOWS.map((window, slot) => ({ ...window, slot: day * 3 + slot })).find(window => minute >= window.start + offset && minute < window.end && (actor.lastMeal ?? -1) < window.slot);
    const slot = actor.mealSlot ?? (duty&&breakWindow?day*3+1:due?.slot);
    if (slot === undefined || (actor.lastMeal ?? -1) >= slot || !this.canOrder()) return false;
    if (due && actor.zone !== RESTAURANT_ID && [actor.home,actor.workplace].includes(actor.zone) && mealDeliveryResidents(this.state,slot).includes(actor.id)) {
      const kind=actor.zone===actor.home?'home':'work';
      const orders=(this.state.foodOrders||[]).filter(o=>o.createdAt>=day*1440&&o.address);
      const own=orders.filter(o=>o.address!.kind===kind).length,other=orders.length-own;
      const opposite=mealDeliveryResidents(this.state,slot).some(id=>{const n=this.state.npcs[id];return n&&n.id!==actor.id&&!this.hasPending(id)&&(kind==='home'?n.zone===n.workplace&&n.zone!=='town':n.zone===n.home);});
      const item = this.itemFor(actor,slot,foodDeliveryQuote(actor).fee);
      if (item && (own<=other||!opposite)) {
        const response = this.order(actor,item,1,slot);
        if (response.startsWith('Order placed')) {
          if(kind==='work')return false;
          this.hooks.stop(actor.id); actor.activity = `Waiting for a restaurant ${MEAL_WINDOWS[slot % 3].name} delivery`; return true;
        }
        if(/capacity|unavailable/.test(response)){
          if(actor.inventory.groceries>0){this.hooks.eat(actor,'groceries');actor.lastMeal=slot;return true;}
          if(actor.zone===actor.home){
            actor.inventory.groceries=(actor.inventory.groceries||0)+1;actor.debt=(actor.debt||0)+25;actor.lastMeal=slot;
            const props=this.hooks.props(actor.home),stove=props.find(p=>p.kind==='stove');
            this.hooks.goal(actor,actor.home,standAt(actor.home,stove?{x:stove.x+.5,y:stove.y+(stove.h||1)+.7}:building(actor.home)!.interior.spawn,props),'Cooking a meal');return true;
          }
          if(actor.cash>=25){this.hooks.transaction(actor,-25,'Packed workplace lunch');actor.needs.hunger=Math.min(100,actor.needs.hunger+45);actor.lastMeal=slot;return true;}
        }
      }
    }
    if(duty)return false;
    return this.startDining(actor,slot);
  }
  /** Older hunger-driven arrivals join the same table service, with no instant doorway meal. */
  serve(actor: Actor) {
    if (actor.zone !== RESTAURANT_ID || this.manages(actor.id) || this.dinerRecovering(actor)) return;
    const slot = actor.mealSlot ?? this.mealSlot();
    this.startDining(actor,slot);
  }
  /** Player table reservations are explicit, local and never assigned by NPC routines. */
  seatPlayer(player: Actor, seatId?: string): string {
    if (!(player.id in this.state.players)) return 'Only a resident player can use this menu.';
    if (player.zone !== RESTAURANT_ID) return 'Visit Aangan Family Restaurant and stand next to a dining chair.';
    if (player.vehicle || player.taskUntil) return 'Finish your work task or leave your vehicle before sitting.';
    if (!this.healthy(player)) return 'Recover before dining at the restaurant.';
    if (!this.canOrder()) return 'The restaurant is closed. Visit between 06:00 and midnight.';
    const current = this.diningFor(player.id);
    if (current) return 'You already have a table. Open the restaurant menu.';
    const claimed = this.activeOrders().claimedSeats;
    const nearby = this.seats().filter(s => (!seatId || s.seat.id === seatId) && distance(player,s.point) <= 2.5)
      .sort((a,b) => distance(player,a.point)-distance(player,b.point));
    const seat = nearby.find(s => !claimed.has(s.seat.id));
    if (!seat) return nearby.length ? 'This table seat is occupied. Choose another free chair.' : 'Move next to a free dining chair to sit and view the menu.';
    this.hooks.stop(player.id); Object.assign(player,seat.point);
    const target = restaurantSeatPoint(seat.table), dx = target.x-seat.point.x, dy = target.y-seat.point.y;
    player.facing = Math.abs(dx)>Math.abs(dy) ? dx>0?'right':'left' : dy>0?'down':'up';
    player.activity = 'Sitting at table - Choosing from the menu';
    const now = this.state.minutes;
    this.state.dineInOrders!.push({id:'player-table-'+Date.now().toString(36)+'-'+(++sequence).toString(36),
      customerId:player.id,seatId:seat.seat.id,tableId:seat.table.id,item:'',price:0,mealSlot:Math.floor(now/1440)*3+(now%1440<660?0:now%1440<1020?1:2),
      status:'choosing',createdAt:now,updatedAt:now});
    return 'Seated at Aangan. Choose a dish from the dine-in menu.';
  }
  orderAtTable(player: Actor, selection: unknown): string {
    const order = this.diningFor(player.id);
    const seat = order && this.seatFor(order);
    if (!order || !seat || player.zone !== RESTAURANT_ID || distance(player,seat.point)>1.5) return 'Sit at a free restaurant table before ordering from the menu.';
    if (order.status !== 'choosing') return 'Your table order is already being served. Finish it before ordering again.';
    const requested = typeof selection === 'string' ? [{item:selection,quantity:1}] : selection;
    if (!Array.isArray(requested) || !requested.length) return 'Choose a dish from the restaurant menu.';
    if (requested.length > 5) return 'Order between one and five portions.';
    const quantities = new Map<string,number>();
    let count = 0;
    for (const line of requested) {
      if (!line || typeof line !== 'object' || !FOOD_MENU.some(dish => dish.id === line.item)) return 'Choose a dish from the restaurant menu.';
      if (!Number.isInteger(line.quantity) || line.quantity < 1 || (count += line.quantity) > 5) return 'Order between one and five portions.';
      quantities.set(line.item,(quantities.get(line.item) || 0)+line.quantity);
    }
    const items = [...quantities].map(([item,quantity]) => ({item,quantity}));
    const total = items.reduce((sum,line) => sum+FOOD_MENU.find(dish => dish.id === line.item)!.price*line.quantity,0);
    if (!this.canOrder()) return 'The restaurant kitchen is closed.';
    if (items.some(line => !(this.state.stock[RESTAURANT_ID][line.item] >= line.quantity))) return 'Sorry, that dish has sold out or there are not enough portions available.';
    if (player.cash < total) return 'You need '+total+' rupees for this order.';
    order.items = items;
    order.item = items.find(line => FOOD_MENU.find(dish => dish.id === line.item)!.category !== 'Drinks')?.item || items[0].item;
    delete order.waterQuantity;
    order.price = total; this.setDiningStatus(order,'seated');
    order.createdAt = this.state.minutes; order.updatedAt = this.state.minutes;
    player.activity = 'Sitting at table - Waiting for a waiter';
    return items.map(line => FOOD_MENU.find(dish => dish.id === line.item)!.name+(line.quantity > 1 ? ' × '+line.quantity : '')).join(', ')+' ordered. A waiter will take your order; pay '+total+' rupees when it is served.';
  }
  eatAtTable(player: Actor, item?: string): string {
    const order = this.diningFor(player.id);
    const seat = order && this.seatFor(order);
    if (!order || order.status !== 'served' || order.paidAt === undefined || !seat
      || player.zone !== RESTAURANT_ID || distance(player,seat.point)>1.5) return 'Wait for your meal to be served, then choose Eat. Carried food is available in Inventory.';
    const remaining = dineInOrderLines(order).map(line => ({item:line.item,quantity:line.quantity-(order.eatenItems?.find(eaten => eaten.item === line.item)?.quantity || 0)})).filter(line => line.quantity > 0);
    const portions = item ? remaining.some(line => line.item === item) ? [{item,quantity:1}] : [] : remaining;
    if (order.eatenAt !== undefined || !portions.length) return 'This portion has already been eaten. Check Inventory for another meal.';
    if (portions.some(line => (player.inventory[line.item] || 0)<line.quantity)) return 'Some portions are no longer in Inventory. Choose an available item in Inventory to eat it.';
    let result = '';
    for (const line of portions) {
      for (let portion=0; portion<line.quantity; portion++) result = this.hooks.eat(player,line.item);
      order.eatenItems ||= [];
      const eaten = order.eatenItems.find(eaten => eaten.item === line.item);
      if (eaten) eaten.quantity += line.quantity;
      else order.eatenItems.push({...line});
    }
    if (remaining.some(line => line.quantity > (portions.find(portion => portion.item === line.item)?.quantity || 0))) return result;
    order.eatenAt = this.state.minutes;
    player.needs.social = Math.min(100,player.needs.social+10);
    this.finishDining(order,'completed');
    // Keep the chair reserved while the guest is still physically sitting here.
    const now=this.state.minutes;
    this.state.dineInOrders!.push({
      id:'player-table-'+Date.now().toString(36)+'-'+(++sequence).toString(36),
      customerId:player.id,seatId:order.seatId,tableId:order.tableId,item:'',price:0,
      mealSlot:order.mealSlot,status:'choosing',createdAt:now,updatedAt:now,
    });
    return result;
  }
  leaveTable(player: Actor): string {
    const order = this.diningFor(player.id);
    if (!order) return 'You are not seated at a restaurant table.';
    this.finishDining(order,'cancelled');
    return order.paidAt === undefined ? 'You left the table. Your unserved order was cancelled without a charge.' : 'You left the table. Your paid meal is in Inventory; choose Eat whenever you are ready.';
  }
  private releaseStaff(order: DineInOrder) {
    for (const id of [order.waiterId,order.chefId]) {
      if (!id) continue;
      const worker = this.actor(id);
      if (this.recovering(worker)) continue;
      this.hooks.stop(id);
      if (worker) worker.activity = 'Ready for restaurant service';
    }
    delete order.waiterId; delete order.chefId;
    this.orderIndexesDirty = true;
  }
  private finishDining(order: DineInOrder, result: 'completed' | 'rejected' | 'cancelled') {
    if (!activeDineIn(order) || order.status === 'leaving') return;
    if (order.stockReserved) {
      for (const line of dineInOrderLines(order)) this.state.stock[RESTAURANT_ID][line.item] += line.quantity;
      order.stockReserved = false;
    }
    if (result !== 'completed' && order.paidAt !== undefined && order.foodGivenAt === undefined && order.refundedAt === undefined) { order.refundedAt = this.state.minutes; const diner = this.actor(order.customerId); if (diner) { this.hooks.transaction(diner, order.price, 'Restaurant meal refund'); this.hooks.recordFoodSpend?.(diner, -order.price); } const restaurant = this.state.businesses?.[RESTAURANT_ID]; if (restaurant) restaurant.cash -= order.price; }
    this.releaseStaff(order);
    const diner = this.actor(order.customerId); order.result = result; order.updatedAt = this.state.minutes;
    if (!diner) { this.setDiningStatus(order,result); return; }
    delete diner.diningUntil; delete diner.mealSlot;
    diner.lastMeal = Math.max(diner.lastMeal ?? -1, order.mealSlot);
    if (!this.dinerRecovering(diner)) this.hooks.stop(diner.id);
    if (diner.jailUntil > this.state.minutes || diner.hospitalUntil > this.state.minutes || diner.needs.health < 6) { this.setDiningStatus(order,result); return; }
    if (diner.id in this.state.players) {
      this.setDiningStatus(order,result);
      diner.activity = result === 'completed' ? 'emote:sit' : 'Standing';
      if (result === 'completed') this.hooks.say(diner.id,'Meal finished. You can order again from the menu, or move to leave your table.');
      return;
    }
    // An urgent need may have taken the diner away from their chair. Cancelling
    // table service must not cancel that higher-priority recovery route too.
    if (this.dinerRecovering(diner)) { this.setDiningStatus(order,result); return; }
    this.setDiningStatus(order,'leaving');
    this.depart(order,diner);
  }
  private depart(order: DineInOrder, diner: Actor | undefined) {
    if (!diner || diner.zone !== RESTAURANT_ID || diner.id in this.state.players
      || diner.jailUntil > this.state.minutes || diner.hospitalUntil > this.state.minutes || diner.needs.health < 6) {
      this.setDiningStatus(order,order.result || 'completed'); order.updatedAt = this.state.minutes;
      return;
    }
    if (this.dinerRecovering(diner)) return;
    const destination = diner.workplace && diner.workplace !== RESTAURANT_ID && this.hooks.activeShift(diner) ? diner.workplace : diner.home;
    this.hooks.goal(diner,destination === RESTAURANT_ID ? 'town' : destination, destination === RESTAURANT_ID ? building(RESTAURANT_ID)!.door : building(destination)?.interior.spawn || {x:12,y:14},order.result === 'completed' ? 'Returning after a restaurant meal' : 'Leaving the restaurant');
  }
  private reject(order: DineInOrder, reason: string) {
    this.speech(this.actor(order.waiterId || '') || this.vendor(),reason);
    this.hooks.say(order.customerId,reason);
    this.finishDining(order,'rejected');
  }
  private tickDining() {
    const now = this.state.minutes;
    // Bring already prepared food out before seating/order-taking claims every waiter.
    // Keep this pass's array stable even when an order changes priority mid-pass.
    const orders = this.sortedDining();
    for (const order of orders) {
      if (!activeDineIn(order)) continue;
      const diner = this.actor(order.customerId), seat = this.seatFor(order);
      // Routes are transient. Reissue the departure after a reload or a failed route;
      // the goal hook keeps an existing route when its destination is unchanged.
      if (order.status === 'leaving') { this.depart(order,diner); continue; }
      if (!diner || !seat || !this.healthy(diner) || diner.id in this.state.players && diner.online === false) { this.finishDining(order,'cancelled'); continue; }
      if(diner.id in this.state.npcs) {
        const duty=shiftAt(diner,now), window=this.workMealWindow(diner);
        const foodUrgent=npcNeedKind(diner)==='food';
      const workExpired=!['eating','seated','reserved','preparing'].includes(order.status)&&order.foodGivenAt===undefined&&Boolean(duty)&&(!window||now>=window.end||now<window.start);
        if(workExpired||foodUrgent&&(diner.needs.hunger<8||now-order.createdAt>=30)) {
          if(order.foodGivenAt!==undefined&&order.eatenAt===undefined) {
            for(const line of dineInOrderLines(order))for(let portion=0;portion<line.quantity;portion++)this.hooks.eat(diner,line.item);
            order.eatenAt=now;
          }
          this.finishDining(order,order.eatenAt!==undefined?'completed':'cancelled');
          // Release the reservation immediately so work or urgent recovery owns
          // the return journey; a saved restaurant queue cannot hold the actor.
          this.setDiningStatus(order,order.result||'cancelled');
          continue;
        }
      }
      if (order.status !== 'walking' && (diner.zone !== RESTAURANT_ID || distance(diner,seat.point) > 1.5)) { this.finishDining(order,'cancelled'); continue; }
      if (this.dinerRecovering(diner)) continue;
      // Staff keep their current order while a need break owns their route.
      // Pause both the service timeout and actual cooking time across reloads.
      if (this.recovering(this.actor(order.waiterId || '')) || this.recovering(this.actor(order.chefId || ''))) {
        order.needPausedAt ??= now;
        continue;
      }
      if (order.needPausedAt !== undefined) {
        const paused = Math.max(0,now-order.needPausedAt);
        order.needPauseMinutes = (order.needPauseMinutes || 0)+paused;
        if (order.prepareUntil !== undefined) order.prepareUntil += paused;
        delete order.needPausedAt;
      }
      if (!['eating','served','choosing'].includes(order.status) && now-order.createdAt-(order.needPauseMinutes || 0) > 180) { this.finishDining(order,'cancelled'); continue; }
      if (order.status === 'walking') {
        this.hooks.goal(diner,RESTAURANT_ID,seat.point,`Going to a table for ${MEAL_WINDOWS[order.mealSlot % 3].name} meal`);
        if (diner.zone !== RESTAURANT_ID || distance(diner,seat.point) > .7) continue;
        this.hooks.stop(diner.id); Object.assign(diner,seat.point);
        const target = restaurantSeatPoint(seat.table), dx = target.x-seat.point.x, dy = target.y-seat.point.y;
        diner.facing = Math.abs(dx)>Math.abs(dy) ? dx>0?'right':'left' : dy>0?'down':'up';
        diner.activity = 'Sitting at table · Waiting to order'; this.setDiningStatus(order,'seated'); order.updatedAt = now;
      }
      if (order.status === 'seated') {
        // A saved reservation may predate budgeting, or household bills may
        // have reduced the wallet during the walk. Choose before cooking.
        if (!(diner.id in this.state.players) && order.price > this.mealAllowance(diner,order.mealSlot,order)) {
          const item = this.itemFor(diner,order.mealSlot,0,order);
          if (!item) { this.finishDining(order,'cancelled'); continue; }
          const menu=FOOD_MENU.find(dish => dish.id === item)!, waterQuantity=this.mealWaterQuantity(diner,menu);
          order.item = item; order.waterQuantity = waterQuantity || undefined; order.price = menu.price + waterQuantity * WATER_PRICE;
        }
        let waiter = this.actor(order.waiterId || '');
        if (waiter && (!this.healthy(waiter) || !this.hooks.activeShift(waiter))) { this.hooks.stop(waiter.id); delete order.waiterId; this.orderIndexesDirty = true; waiter = undefined; }
        waiter ||= this.worker('waiter',order);
        if (!waiter) continue;
        order.waiterId = waiter.id;
        this.orderIndexesDirty = true;
        const point = this.servicePoint(order,waiter); if (!point) continue;
        this.hooks.goal(waiter,RESTAURANT_ID,point,'Taking a table food order');
        if (waiter.zone !== RESTAURANT_ID || distance(waiter,point) > .6) continue;
        if (npcPurchaseFunds(this.state,diner) < order.price) { this.reject(order,'There is not enough cash for this meal. The order has been cancelled.'); continue; }
        const lines = dineInOrderLines(order);
        if (lines.some(line => !(this.state.stock[RESTAURANT_ID][line.item] >= line.quantity))) { this.reject(order,'Sorry, that dish has sold out.'); continue; }
        for (const line of lines) this.state.stock[RESTAURANT_ID][line.item] -= line.quantity;
        order.stockReserved = true;
        order.takenBy = waiter.id; order.orderedAt = now; this.setDiningStatus(order,'ordered'); order.updatedAt = now;
        this.speech(waiter,`${FOOD_MENU.find(m=>m.id===order.item)!.name}${order.waterQuantity ? ' and water' : ''}, ₹${order.price}. I’ll bring it to your table.`);
        this.hooks.stop(waiter.id); waiter.activity = 'Table order sent to the kitchen'; delete order.waiterId;
        this.orderIndexesDirty = true;
        diner.activity = 'Sitting at table · Waiting for the kitchen';
      }
      if (order.status === 'ordered') {
        const chef = this.worker('chef',order); if (!chef) continue;
        order.chefId = chef.id; this.setDiningStatus(order,'preparing'); order.updatedAt = now;
      }
      if (order.status === 'preparing') {
        const chef = this.actor(order.chefId || '');
        if (!chef || !this.healthy(chef) || !this.hooks.activeShift(chef)) { this.releaseStaff(order); delete order.prepareUntil; this.setDiningStatus(order,'ordered'); continue; }
        const point = this.chefPoint(chef);
        this.hooks.goal(chef,RESTAURANT_ID,point,'Preparing a restaurant dish');
        if (chef.zone !== RESTAURANT_ID || distance(chef,point) > .7) continue;
        order.prepareUntil ??= now+4;
        if (now < order.prepareUntil) continue;
        this.hooks.stop(chef.id); chef.activity = 'Restaurant dish ready for collection'; delete order.chefId;
        this.setDiningStatus(order,'ready'); order.updatedAt = now;
      }
      if (order.status === 'ready') {
        let waiter = this.actor(order.waiterId || '');
        if (waiter && (!this.healthy(waiter) || !this.hooks.activeShift(waiter))) { this.hooks.stop(waiter.id); delete order.waiterId; this.orderIndexesDirty = true; waiter = undefined; }
        waiter ||= this.worker('waiter',order); if (!waiter) continue;
        order.waiterId = waiter.id;
        this.orderIndexesDirty = true;
        const pickup = this.pickup(); this.hooks.goal(waiter,RESTAURANT_ID,pickup,'Collecting a plated restaurant meal');
        if (waiter.zone !== RESTAURANT_ID || distance(waiter,pickup) > .7) continue;
        this.setDiningStatus(order,'serving'); order.updatedAt = now;
      }
      if (order.status === 'serving') {
        const waiter = this.actor(order.waiterId || '');
        if (!waiter || !this.healthy(waiter)) { this.releaseStaff(order); this.setDiningStatus(order,'ready'); continue; }
        const point = this.servicePoint(order,waiter); if (!point) continue;
        this.hooks.goal(waiter,RESTAURANT_ID,point,`Serving ${FOOD_MENU.find(m=>m.id===order.item)!.name} at the table`);
        if (waiter.zone !== RESTAURANT_ID || distance(waiter,point) > .6) continue;
        if (order.paidAt === undefined) {
          if (npcPurchaseFunds(this.state,diner) < order.price) { this.reject(order,'There is not enough cash for this meal. The order has been cancelled.'); continue; }
          if (!(diner.id in this.state.players) && order.price > this.mealAllowance(diner,order.mealSlot,order)) { this.reject(order,'This meal is outside today’s food budget. The order has been cancelled.'); continue; }
          this.hooks.transaction(diner,-order.price,'Meal at Aangan Family Restaurant');
          this.recordFoodSpend(diner,order.price);
          this.state.stock[RESTAURANT_ID].cash = (this.state.stock[RESTAURANT_ID].cash || 0)+order.price;
          order.paidAt = now;
        }
        if (order.foodGivenAt === undefined) {
          for (const line of dineInOrderLines(order)) diner.inventory[line.item] = (diner.inventory[line.item] || 0)+line.quantity;
          order.foodGivenAt = now;
        }
        order.stockReserved = false; order.servedAt = now; order.updatedAt = now;
        if (diner.id in this.state.players) {
          this.setDiningStatus(order,'served'); delete order.eatUntil; delete diner.diningUntil;
          diner.activity = 'Sitting at table - Meal served; choose Eat';
          this.hooks.say(diner.id,'Your meal is served. Choose Eat in the restaurant menu, or keep it in Inventory when you leave.');
        } else {
          this.setDiningStatus(order,'eating'); order.eatUntil = now+24;
          diner.diningUntil = order.eatUntil; diner.activity = 'Eating '+MEAL_WINDOWS[order.mealSlot % 3].name+' with neighbours';
        }
        this.speech(waiter,'Your meal is served. Rs '+order.price+' paid. Enjoy!'); this.releaseStaff(order);
      }
      if (order.status === 'eating') {
        diner.activity = `Eating ${MEAL_WINDOWS[order.mealSlot % 3].name} with neighbours`;
        if (now < (order.eatUntil ?? now)) continue;
        if (order.eatenAt === undefined) {
          for (const line of dineInOrderLines(order)) for (let portion=0; portion<line.quantity; portion++) this.hooks.eat(diner,line.item);
          order.eatenAt = now; diner.needs.social = Math.min(100,diner.needs.social+10);
        }
        this.finishDining(order,'completed');
      }
    }
    this.compactDiningHistory();
  }
  private fitCourier(a:Actor):boolean {
    const v=assignedCompanyVehicle(this.state,a),now=this.state.minutes;
    return !!(this.hooks.activeShift(a)&&!this.recovering(a)&&a.needs.health>=20&&a.needs.energy>=15&&a.needs.hunger>=15&&a.jailUntil<=now&&a.hospitalUntil<=now&&v&&v.health>=5&&v.fuel>0&&(!v.driver||v.driver===a.id));
  }
  private collectionMinutes(a:Actor):number {
    const v=assignedCompanyVehicle(this.state,a);if(!v)return Infinity;
    const location=a.zone==='town'?a:building(a.zone)?.door||a,pickup=building(RESTAURANT_ID)!.door;
    const route=(from:Point,to:Point)=>{const path=findPath('town',from,to);if(!path.length&&distance(from,to)>2)return Infinity;let d=0,last=from;for(const p of path){d+=distance(last,p);last=p;}return d;};
    const fetch=distance(location,v)>3?route(location,v)*.5:0;
    return fetch+route(fetch?v:location,pickup)*.45+(a.deliveryReturn?10:0)+(a.zone==='town'?0:4);
  }
  order(customer: Actor, item: string | FoodOrderLine[], quantity = 1, mealSlot?: number): string {
    const requested = typeof item === 'string' ? [{item,quantity}] : item;
    if (!Array.isArray(requested) || !requested.length || requested.length > FOOD_MENU.length) return 'Choose one or more dishes from the restaurant menu.';
    const counts = new Map<string,number>(); let portions = 0;
    for (const line of requested) {
      if (!line || typeof line.item !== 'string' || !FOOD_MENU.some(menu => menu.id === line.item)
        || !Number.isInteger(line.quantity) || line.quantity < 1 || (portions += line.quantity) > 5) return 'Order between one and five valid portions.';
      counts.set(line.item,(counts.get(line.item) || 0)+line.quantity);
    }
    const items = [...counts].map(([id,count])=>({item:id,quantity:count}));
    const primary=items[0],menu=FOOD_MENU.find(m=>m.id===primary.item)!;
    if (this.hasPending(customer.id)) return 'Your restaurant order is already on its way.';
    if (!this.canOrder()) return 'The restaurant is closed. Order between 06:00 and midnight.';
    if (!this.roster().couriers.length) return 'Restaurant delivery is unavailable.';
    const npc=!!this.state.npcs[customer.id];
    if(npc&&customer.zone!==customer.home&&customer.zone!==customer.workplace||npc&&customer.zone==='town')return 'NPC orders need a home or workplace address.';
    const quote=foodDeliveryQuote(customer);
    const fit=this.roster().couriers.filter(a=>this.fitCourier(a));
    const queued=this.state.foodOrders!.filter(o=>activeOrder(o)&&!!this.state.npcs[o.customerId]).length;
    const backlog=this.state.foodOrders!.filter(activeOrder).length;
    const nowAt=this.state.minutes;
    const estimates=fit.map(a=>{const ownOrders=this.state.foodOrders!.filter(o=>activeOrder(o)&&o.courierId===a.id);return {a,at:nowAt+8+this.collectionMinutes(a)+quote.distance*.45+ownOrders.reduce((sum,o)=>sum+Math.max(8,(o.eta||nowAt+20)-nowAt)+Math.max(8,(o.deliveryDistance||20)*.45),0)+Math.floor(Math.max(0,backlog-ownOrders.length)/Math.max(1,fit.length))*20};}).filter(v=>v.at<(shiftAt(v.a,nowAt)?.end??nowAt));
    const predicted=estimates.length?Math.min(...estimates.map(v=>v.at)):Infinity;
    const next=nextShift(customer,nowAt),restAt=npcRestWindow(customer,nowAt)?nowAt:npcSleepPeriod(customer,Math.floor(nowAt/1440)).bedtime;
    const availableUntil=customer.zone===customer.workplace?shiftAt(customer,nowAt)?.end??nowAt:Math.min(nowAt+120,next?next.start-40:Infinity,restAt);
    if(npc&&(!fit.length||queued>=fit.length*2||predicted>=availableUntil))return 'No feasible delivery capacity; use a home meal or packed food.';
    if(!Number.isFinite(quote.fee))return 'The restaurant cannot reach this delivery address. Move to an accessible street or building.';
    const waterQuantity = items.reduce((sum,line)=>sum+this.mealWaterQuantity(customer,FOOD_MENU.find(m=>m.id===line.item)!,line.quantity),0);
    const stock = this.state.stock[RESTAURANT_ID];
    const foodTotal=items.reduce((sum,line)=>sum+FOOD_MENU.find(m=>m.id===line.item)!.price*line.quantity,0);
    const total=foodTotal+waterQuantity*WATER_PRICE+quote.fee;
    const soldOut=items.find(line=>(stock[line.item]||0)<line.quantity);
    if (soldOut) return `${FOOD_MENU.find(m=>m.id===soldOut.item)!.name} has sold out or does not have enough portions.`;
    if (stock.water < waterQuantity) return 'Water bottles have sold out for now. Try again after the restaurant restocks.';
    if (customer.cash < total) return `You need ₹${total} including ₹${quote.fee} delivery (${quote.distance} street steps).`;
    if (!(customer.id in this.state.players) && total > this.mealAllowance(customer,mealSlot ?? this.mealSlot())) return 'This delivery is outside today’s food budget. Choose a cheaper meal or eat at home.';
    for(const line of items)stock[line.item]-=line.quantity;
    stock.water -= waterQuantity;
    const description=items.map(line=>`${FOOD_MENU.find(m=>m.id===line.item)!.name}${line.quantity>1?` ×${line.quantity}`:''}`).join(', ');
    this.hooks.transaction(customer, -total, `Restaurant delivery order: ${description}${waterQuantity ? ` + ${waterQuantity} water bottle${waterQuantity > 1 ? 's' : ''}` : ''}`);
    this.recordFoodSpend(customer,total);
    const now = this.state.minutes;
    this.state.foodOrders!.push({ id: `meal-${Date.now().toString(36)}-${(++sequence).toString(36)}`, customerId: customer.id, playerId: customer.id, item:primary.item,
      quantity:primary.quantity,...(typeof item==='string'?{}:{items}),waterQuantity:waterQuantity || undefined,total,deliveryFee:quote.fee,
      deliveryDistance:quote.distance,status: 'queued',createdAt: now,updatedAt: now,expiresAt: npc?availableUntil:now + 360,mealSlot,eta:predicted,...(npc?{address:{kind:customer.zone===customer.home?'home' as const:'work' as const,zone:customer.zone,point:standAt(customer.zone,{x:customer.x,y:customer.y},this.hooks.props(customer.zone)),availableUntil}}:{}) });
    const pending = this.state.foodOrders!.filter(activeOrder), history = this.state.foodOrders!.filter(o=>!activeOrder(o) && now-o.updatedAt<1440).slice(-120);
    this.state.foodOrders = [...history,...pending];
    return `Order placed: ${description}${waterQuantity ? ` + ${waterQuantity} water bottle${waterQuantity > 1 ? 's' : ''}` : ''}. A restaurant rider will bring it to you. ₹${total} paid, including ₹${quote.fee} delivery (${quote.distance} street steps).`;
  }
  private cancel(order: FoodOrder, reason: string) {
    if(order.status==='cancelled'||order.status==='delivered'||order.refundedAt!==undefined)return;
    order.refundedAt=this.state.minutes;
    const customer = this.actor(order.customerId), courier = this.actor(order.courierId || '');
    if (customer) { this.hooks.transaction(customer, order.total, 'Restaurant delivery refund'); this.recordFoodSpend(customer,-order.total,order.createdAt); }
    for(const line of foodOrderLines(order))this.state.stock[RESTAURANT_ID][line.item]+=line.quantity;
    if (courier&&!(this.state.foodOrders??[]).some(other=>other.id!==order.id&&other.courierId===courier!.id&&['preparing','delivering'].includes(other.status))) { if (!this.recovering(courier as any)) this.hooks.stop(courier!.id); delete courier!.deliveryTrip; delete courier!.deliveryVehicleId; this.returnScooter(courier!); }
    this.setFoodStatus(order,'cancelled'); order.updatedAt = this.state.minutes;
    this.hooks.say(order.customerId, reason + ' Your order was refunded.');
  }
  private canReturnScooter(actor: Actor) {
    return !this.recovering(actor) && actor.needs.health>=20 && actor.needs.hunger>=8 && actor.needs.energy>=5 && !actor.deliveryReturn?.resting
      && actor.jailUntil<=this.state.minutes && actor.hospitalUntil<=this.state.minutes
      && !this.state.incidents.some(incident=>!['resolved','treated','extinguished','complete'].includes(incident.status)
        && (incident.responderId===actor.id || incident.actorId===actor.id || incident.suspectId===actor.id));
  }
  private returnScooter(actor: Actor) {
    const vehicle=assignedCompanyVehicle(this.state,actor);
    if (!vehicle || vehicle.companyId!==RESTAURANT_ID) return;
    actor.deliveryReturn ||= {vehicleId:vehicle.id,companyId:RESTAURANT_ID,startedAt:this.state.minutes};
    if(this.canReturnScooter(actor)){this.hooks.stop(actor.id);actor.activity='Returning restaurant delivery scooter';}
  }
  private pauseScooterReturn(actor: Actor) {
    // Keep the persisted return intent, but let a real need or emergency take
    // over the current route. Once it is safe, tickScooterReturns resumes it.
    if(!/Returning restaurant delivery scooter|Fetching (?:the )?restaurant (?:delivery )?scooter/i.test(actor.activity))return;
    this.hooks.stop(actor.id);delete actor.target;delete actor.targetZone;
  }
  private tickScooterReturns() {
    for (const actor of this.roster().all) {
      const intent=actor.deliveryReturn;if(!intent||intent.companyId!==RESTAURANT_ID)continue;
      const vehicle=assignedCompanyVehicle(this.state,actor);
      if(!vehicle||vehicle.id!==intent.vehicleId){delete actor.deliveryReturn;continue;}
      // A single nap must restore a useful reserve. Resuming at the same low
      // threshold as exhaustion makes the next step flip straight back to bed.
      if(actor.needs.energy<5)intent.resting=true;
      if(intent.resting&&actor.needs.energy>=45)delete intent.resting;
      if(!this.canReturnScooter(actor)) { this.pauseScooterReturn(actor); continue; }
      if(this.diningFor(actor.id))continue;
      if(actor.zone===RESTAURANT_ID&&!actor.vehicle&&!vehicle.driver&&vehicle.parking?.buildingId===RESTAURANT_ID){
        delete actor.deliveryReturn;this.hooks.stop(actor.id);actor.activity='Restaurant scooter returned to dispatch';continue;
      }
      if(vehicle.fuel<=0||vehicle.health<5||vehicle.driver&&vehicle.driver!==actor.id)continue;
      // An old save may already have walked the rider back inside dispatch,
      // leaving its scooter at the customer. A cafe-to-cafe goal is satisfied
      // without ever reaching the street, so explicitly leave to retrieve it.
      if(actor.zone===RESTAURANT_ID)this.hooks.goal(actor,'town',vehicle,'Fetching restaurant delivery scooter for return');
      else this.hooks.goal(actor,RESTAURANT_ID,this.pickup(),'Returning restaurant delivery scooter');
    }
  }
  tick(gameMinutes: number) {
    const now = this.state.minutes, day = Math.floor(now / 1440);
    if (day > this.state.restaurantSupplyDay!) {
      for (const item of FOOD_MENU) {
        const supply = item.id === 'water' ? Math.max(70,Object.keys(this.state.npcs).length * 3) : 70;
        this.state.stock[RESTAURANT_ID][item.id] = Math.min(Math.max(240,supply * 2), this.state.stock[RESTAURANT_ID][item.id] + supply);
      }
      this.state.restaurantSupplyDay = day;
    }
    this.tickDining();
    this.tickScooterReturns();
    const activeFood=this.activeOrders().food;
    const queuedFood=activeFood.filter(o=>o.status==='queued'&&!o.courierId);
    const batchWindow=isDeliveryBatchWindow(now); const dispatchWave=batchWindow===false||shouldDispatchDelivery(queuedFood.length,queuedFood.length?now-Math.min(...queuedFood.map(o=>o.createdAt)):0);
    for (const order of activeFood) {
      if (!activeOrder(order)) continue;
      const customer = this.actor(order.customerId);
      if (!customer) { this.cancel(order, 'The recipient is unavailable.'); continue; }
      if(order.address&&(customer.zone!==order.address.zone||now>order.address.availableUntil||npcNeedsRecovery(customer)||npcRestWindow(customer,now)||customer.jailUntil>now||customer.hospitalUntil>now)){this.cancel(order,'The fixed delivery address is no longer available.');continue;}
      if(order.address?.kind==='home'){this.hooks.stop(customer.id);delete customer.target;delete customer.targetZone;customer.activity='Waiting at home for meal delivery';}
      if (customer.id in this.state.players && customer.online === false) { order.expiresAt += gameMinutes; continue; }
      if(customer.id in this.state.npcs&&npcNeedKind(customer)==='food'
        &&(customer.needs.hunger<8||now-order.createdAt>=30)) {
        this.cancel(order,'The recipient needs an immediate meal instead of waiting for delivery.');continue;
      }
      let courier: Actor | undefined = this.actor(order.courierId || '');
      if (this.recovering(courier as any)) { order.expiresAt += gameMinutes; continue; }
      if (now > order.expiresAt) { this.cancel(order, 'The rider could not reach you.'); continue; }
      if (courier && (courier.needs.health < 20 || courier.hospitalUntil > now || courier.jailUntil > now)) {
        this.hooks.stop(courier!.id); delete courier!.deliveryTrip; delete courier!.deliveryVehicleId;this.returnScooter(courier!);delete order.courierId; this.setFoodStatus(order,'queued'); courier = undefined;
      }
      if (!courier) {
        const batchLoad=new Map<string,typeof activeFood>();
        for(const other of activeFood)if(other.id!==order.id&&other.courierId&&['preparing','delivering'].includes(other.status)){const load=batchLoad.get(other.courierId)||[];load.push(other);batchLoad.set(other.courierId,load);}
        const candidates=this.roster().couriers.filter(a=>!a.deliveryReturn&&this.fitCourier(a)&&(!this.manages(a.id)||((batchLoad.get(a.id)?.length||0)<2&&batchLoad.get(a.id)?.every(o=>o.status==='preparing')))).map(a=>{const load=batchLoad.get(a.id)||[];const first=load[0];const eta=first?Math.max(now+8,(first.eta||now+8)+Math.ceil(distance(first.address?.point||first.destination||{x:0,y:0},order.address?.point||order.destination||{x:0,y:0})*.45)+2):now+8+this.collectionMinutes(a)+(order.deliveryDistance||30)*.45;const sameDestination=!!first&&(first.address?.zone||first.destinationZone)===(order.address?.zone||order.destinationZone)&&distance(first.address?.point||first.destination||{x:0,y:0},order.address?.point||order.destination||{x:0,y:0})<=2.4;return {a,eta,load:load.length,sameDestination};}).filter(c=>(batchWindow||c.load===0)&&(dispatchWave||customer.id in this.state.players||c.load>0)&&c.eta<(shiftAt(c.a,now)?.end??now)&&(!order.address||c.eta<order.address.availableUntil)).sort((a,b)=>Number(b.sameDestination)-Number(a.sameDestination)||a.load-b.load||a.eta-b.eta);
        courier=candidates[0]?.a;
        if (!courier) continue;
        order.eta=candidates[0].eta;
        order.courierId = courier!.id; if(candidates[0].load>0&&order.deliveryFee){const fee=order.deliveryFee;order.deliveryFee=0;order.total-=fee;this.hooks.transaction(customer,fee,'Batched delivery fee credit');this.hooks.recordFoodSpend?.(customer,-fee);} this.setFoodStatus(order,'preparing'); order.updatedAt = now;
      }
      const batchLead=!activeFood.some(other=>other.id!==order.id&&other.courierId===order.courierId&&['preparing','delivering'].includes(other.status)&&(other.createdAt<order.createdAt||(other.createdAt===order.createdAt&&other.id<order.id)));
      if (order.status === 'preparing') {
        const pickup = this.pickup();
        const vehicle = assignedCompanyVehicle(this.state,courier);
        // A rider may have walked back for food/rest, leaving the scooter at the
        // previous customer. Fetch it physically before attempting a new pickup.
        if (vehicle && !courier.vehicle && vehicle.zone === 'town' && distance(vehicle,building(RESTAURANT_ID)!.door) > 28
          && (courier.zone !== 'town' || distance(courier,vehicle) > 1.4)) {
          this.hooks.goal(courier,'town',vehicle,'Fetching the restaurant scooter');
          continue;
        }
        this.hooks.goal(courier, RESTAURANT_ID, pickup, 'Collecting a restaurant meal delivery');
        const batchMate=activeFood.find(other=>other.id!==order.id&&other.courierId===order.courierId&&other.status==='preparing'); if (courier.zone !== RESTAURANT_ID || distance(courier, pickup) > 1.5 || !this.vendor() || now < order.createdAt + 4 || (batchLead&&batchMate&&now<batchMate.createdAt+4&&batchMate.createdAt-order.createdAt<=6)) continue;
        if ((batchLead||!courier.deliveryTrip)&&beginDeliveryTrip(this.state,courier)) continue;
        this.setFoodStatus(order,'delivering'); order.updatedAt = now; if(batchLead)order.eta = now + Math.max(5,(order.deliveryDistance||30)*.45);
        delete order.routedAt;
      }
      if (order.status === 'delivering') {
        // A walking recipient pauses for the rider to park and hand over the meal.
        // A moving patrol otherwise keeps changing the destination during every manoeuvre.
        if (batchLead && customer.id in this.state.npcs && !customer.vehicle && courier.zone === customer.zone && distance(courier,customer) < 8
          && !this.state.incidents.some(i => !['resolved','treated','extinguished','complete'].includes(i.status)
            && (i.responderId === customer.id || i.actorId === customer.id || i.suspectId === customer.id))) {
          this.hooks.stop(customer.id);delete customer.target;delete customer.targetZone;
          if(order.address?.kind==='work'&&distance(customer,order.address.point)>1.2)this.hooks.goal(customer,customer.zone,order.address.point,'Meeting the meal delivery rider');
          else customer.activity='Waiting for a food handoff';
          customer.diningUntil = now + 2;
        }
        const deliveryDestination=customer.zone==='town'?customer:customer.zone;
        if (!courier.vehicle && courier.zone === customer.zone && distance(courier, customer) < 2.4 && lineOfSight(customer.zone,courier,customer,this.hooks.props(customer.zone)) && !deliveryVehicleProblem(this.state,courier,deliveryDestination)) {
          for(const line of foodOrderLines(order))customer.inventory[line.item]=(customer.inventory[line.item]||0)+line.quantity;
          this.setFoodStatus(order,'delivered'); order.updatedAt = now; order.eta = now;
        const batchRemaining=activeFood.some(other=>other.id!==order.id&&other.courierId===courier!.id&&['preparing','delivering'].includes(other.status)); if(!batchRemaining){this.hooks.stop(courier!.id); delete courier!.deliveryTrip; delete courier!.deliveryVehicleId;} this.hooks.transaction(courier, 7, 'Restaurant delivery completed', 'tip'); if(!batchRemaining)this.returnScooter(courier!);
          if (customer.id in this.state.npcs) {
            for(const line of foodOrderLines(order))for(let portion=0;portion<line.quantity;portion++)this.hooks.eat(customer,line.item);
            if (order.mealSlot !== undefined) customer.lastMeal = order.mealSlot;
            customer.diningUntil = now + 8;
          }
          this.hooks.say(customer.id, `${foodOrderLines(order).map(line=>`${FOOD_MENU.find(m=>m.id===line.item)?.name||line.item}${line.quantity>1?` ×${line.quantity}`:''}`).join(', ')} delivered! Find it in your food inventory.`);
        } else if (!batchLead) { /* Batched order rides along; lead order drives courier. */ } else if (order.routedAt === undefined || now - order.routedAt >= 4 || order.destinationZone !== customer.zone) {
          order.destinationZone = order.address?.zone||customer.zone; order.destination = order.address?.point||{ x: customer.x, y: customer.y }; order.routedAt = now;
          if(order.address?.kind==='work'&&courier.zone===customer.zone&&distance(courier,order.destination)<5)this.hooks.goal(customer,order.address.zone,order.address.point,'Meeting food delivery rider');
          this.hooks.goal(courier, order.destinationZone, order.destination, 'Delivering a restaurant meal');
        }
      }
    }
  }
}

export function mealChoice(id:string,day:number){let h=0;for(const c of id)h=(h*31+c.charCodeAt(0))%100;return (h+day)%100<60?'dine':'delivery'}
export const DELIVERY_BATCH_MIN=3;
export const DELIVERY_BATCH_WINDOWS = [{ start: 540, end: 780 }, { start: 1020, end: 1260 }] as const;
export function isDeliveryBatchWindow(now: number) { const minute = ((now % 1440) + 1440) % 1440; return DELIVERY_BATCH_WINDOWS.some(window => minute >= window.start && minute < window.end); }export const DELIVERY_BATCH_MAX_WAIT=15;export function shouldDispatchDelivery(n:number,w:number){return n>=3||w>=15}
export function canSeatDiner(s:number,c:number){return s<c}
