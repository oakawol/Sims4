import { npcPurchaseFunds } from './joint-funds';
import { assignedCompanyVehicle, beginDeliveryTrip, ensureCompanyVehicle } from './vehicle-economy';
import type { Actor, ActiveOrderTracking, DineInOrder, FoodOrder, FoodOrderLine, Point, Prop, WorldState } from './types';
import { building } from './world';
import { findPath, isOpen, isRoadPoint, standAt } from './pathfinding';
import { SECRET_ENTRANCE } from './underworld';
import { npcNeedKind, npcNeedsRecovery } from './npc-needs';
import { nextShift, shiftAt } from './work';
import { npcRestWindow, npcSleepPeriod } from './sleep-schedule';
import { flatForActor, flatPropStandPoint, isApartmentBuilding } from './flats';
import { electionFoodPrice } from './elections';
import { rememberParkedVehicle } from './parking';
import { PHASE2_MENU, filterVenueMenu, foodVenue, isFoodVenueId } from './town-phase2';

export const RESTAURANT_ID = 'cafe';
export interface FoodMenuItem { id: string; name: string; category: string; price: number; hunger: number; water?: number; venueId: string; veg: boolean }
export const FOOD_MENU: readonly FoodMenuItem[] = [
  { id: 'poha', name: 'Poha', category: 'Indian', price: 25, hunger: 32 , venueId: 'cafe', veg: true },
  { id: 'jalebi', name: 'Jalebi', category: 'Indian', price: 20, hunger: 20 , venueId: 'cafe', veg: true },
  { id: 'thali', name: 'Dal bafla thali', category: 'Indian', price: 90, hunger: 65 , venueId: 'cafe', veg: true },
  { id: 'dosa', name: 'Masala dosa', category: 'South Indian', price: 55, hunger: 45 , venueId: 'cafe', veg: true },
  { id: 'idli', name: 'Idli sambar', category: 'South Indian', price: 40, hunger: 40 , venueId: 'cafe', veg: true },
  { id: 'noodles', name: 'Vegetable noodles', category: 'Chinese', price: 85, hunger: 55 , venueId: 'cafe', veg: true },
  { id: 'friedrice', name: 'Vegetable fried rice', category: 'Chinese', price: 90, hunger: 60 , venueId: 'cafe', veg: true },
  { id: 'pizza', name: 'Margherita pizza', category: 'Italian', price: 140, hunger: 65 , venueId: 'cafe', veg: true },
  { id: 'pasta', name: 'Tomato pasta', category: 'Italian', price: 120, hunger: 60 , venueId: 'cafe', veg: true },
  { id: 'samosa', name: 'Punjabi samosa', category: 'Indian', price: 35, hunger: 28 , venueId: 'cafe', veg: true },
  { id: 'paneer_tikka', name: 'Paneer tikka', category: 'Indian', price: 110, hunger: 58 , venueId: 'cafe', veg: true },
  { id: 'biryani', name: 'Indore dum biryani', category: 'Indian', price: 130, hunger: 72 , venueId: 'cafe', veg: false },
  { id: 'gulab_jamun', name: 'Gulab jamun', category: 'Indian', price: 45, hunger: 25 , venueId: 'cafe', veg: true },
  { id: 'chai', name: 'Chai', category: 'Drinks', price: 15, hunger: 8, water: 18 , venueId: 'cafe', veg: true },
  { id: 'coffee', name: 'Coffee', category: 'Drinks', price: 60, hunger: 12, water: 12 , venueId: 'cafe', veg: true },
  { id: 'water', name: 'Water bottle', category: 'Drinks', price: 12, hunger: 0, water: 55 , venueId: 'cafe', veg: true },
  { id: 'nimbupani', name: 'Nimbu pani', category: 'Drinks', price: 35, hunger: 8, water: 40 , venueId: 'cafe', veg: true },
  { id: 'lassi', name: 'Sweet lassi', category: 'Drinks', price: 50, hunger: 20, water: 30 , venueId: 'cafe', veg: true },
];
/** Every Indore Eats dish across Aangan, Domino's and Wendy's. FOOD_MENU
 * stays the Aangan dine-in/NPC menu; venue menus slice ALL_FOOD_MENU. */
export const ALL_FOOD_MENU: readonly FoodMenuItem[] = [...FOOD_MENU, ...PHASE2_MENU];
export const foodMenuItem = (id: string) => ALL_FOOD_MENU.find(item => item.id === id);
export const venueMenu = (venueId: string) => ALL_FOOD_MENU.filter(item => item.venueId === venueId);
const WATER_PRICE = FOOD_MENU.find(item => item.id === 'water')!.price;
const BASIC_MEAL_PRICE = FOOD_MENU.find(item => item.id === 'poha')!.price + WATER_PRICE;
/** One fee per order follows the actual street route, never interior coordinates. */
export function foodDeliveryQuote(customer: Pick<Actor,'zone'|'x'|'y'> & Partial<Pick<Actor,'underworldAccess'>>, kitchenId: string = RESTAURANT_ID): { distance: number; fee: number } {
  // Phase 2 kitchens dispatch from their own lot once Phase 1 adds it;
  // until then the Aangan dispatch point is the honest origin.
  const restaurant=building(kitchenId) || building(RESTAURANT_ID)!;
  const target=customer.zone==='town' ? {x:customer.x,y:customer.y}
    : customer.zone==='tailor'&&customer.underworldAccess ? SECRET_ENTRANCE : building(customer.zone)?.door;
  if(!target||!isOpen('town',target.x,target.y))return{distance:Infinity,fee:Infinity};
  const path=findPath('town',restaurant.door,target);
  if(!path.length)return{distance:Infinity,fee:Infinity};
  let from=restaurant.door,total=0;
  for(const point of path){total+=Math.hypot(point.x-from.x,point.y-from.y);from=point;}
  return{distance:Math.round(total*10)/10,fee:10+3*Math.ceil(Math.max(0,total-1e-6)/10)};
}

/** Intentional batched delivery: riders club 3-4 nearby orders into one
 *  route instead of sprinting out per order. Kitchen prep (10-12 min) runs
 *  inside a ~20 min clubbing window, then the scooter rides at normal
 *  street speed (~13 steps/min) stop to stop. Quoted ETA therefore lands
 *  in a 30-45 min band for typical distances and never exceeds 60. */
export const DELIVERY_PREP_MINUTES=10;
export const DELIVERY_NPC_PREP_MINUTES=12;
export const DELIVERY_CLUB_MINUTES=20;
export const DELIVERY_TARGET_MIN_MINUTES=30;
export const DELIVERY_TARGET_MAX_MINUTES=45;
export const DELIVERY_MAX_MINUTES=90;
/** Scooter top speed is ~13 steps/min, but traffic braking, parking,
 *  pull-out and the walk to the door make the honest door-to-door pace
 *  ~8 steps/min. ETAs quoted at 13 were fake: a 133-step order showed
 *  ~31 min and took over an hour. Quote the real pace. */
export const DELIVERY_STEPS_PER_MINUTE=8;
export const DELIVERY_HANDOFF_MINUTES=6;
/** Honest door-to-door pace for feasibility/ETA: traffic braking, parking
 *  pull-out/in and the walk to the door made a 162-step playerhome run take
 *  26-47 min, and a rider walking 102 steps home->cafe took ~41 min.
 *  Quoting the 8 steps/min street pace (or a 5/min run) produced a fake
 *  ~73 min ETA that grew and then cancelled at the 90-minute cap. */
export const DELIVERY_REAL_STEPS_PER_MINUTE=5;
export const RIDER_COLLECT_STEPS_PER_MINUTE=3.4;
export const deliveryTravelMinutes=(distance:number)=>Math.ceil(Math.max(0,distance)/DELIVERY_REAL_STEPS_PER_MINUTE)+DELIVERY_HANDOFF_MINUTES;
export function estimateDeliveryMinutes(distance:number,queueAhead=0,prepMinutes=DELIVERY_PREP_MINUTES):number{
  if(!Number.isFinite(distance))return Infinity;
  const prep=Math.max(8,Math.min(14,prepMinutes));
  const clubAndPrep=Math.max(DELIVERY_CLUB_MINUTES,prep);
  const raw=clubAndPrep+Math.ceil(Math.max(0,distance)/DELIVERY_STEPS_PER_MINUTE)
    +DELIVERY_HANDOFF_MINUTES
    +Math.min(15,Math.max(0,queueAhead)*5);
  return Math.min(DELIVERY_MAX_MINUTES,Math.max(DELIVERY_TARGET_MIN_MINUTES,raw));
}
export const FOOD_CATEGORIES=['All','Pure Veg','Quick Bites','Indian','South Indian','Chinese','Italian','Pizza','Burgers','Chicken','Sides','Thick Shakes','Frosty','Salads','Drinks'] as const;
export function filterFoodMenu(query='',category='All',venueId: string=RESTAURANT_ID,pureVegOnly=false){
  return filterVenueMenu(venueMenu(isFoodVenueId(venueId)?venueId:RESTAURANT_ID),query,category,pureVegOnly);
}
/** Tip split: 95% delivery rider, 5% restaurant treasury. */
export function tipSplit(amount:number){const rider=Math.round(amount*95)/100;return{rider,treasury:Math.round((amount-rider)*100)/100};}
export function foodCartTotals(cart:Iterable<[string,number]>,price:(id:string)=>number,deliveryFee=0,tip=0){
  let portions=0,foodTotal=0;for(const[id,qty]of cart){if(qty>0){portions+=qty;foodTotal+=price(id)*qty;}}
  return{portions,foodTotal,deliveryFee:portions?deliveryFee:0,tip:portions?tip:0,total:foodTotal+(portions?deliveryFee+tip:0)};
}
const townCoords=(actor:Actor|undefined,fallback:Point):Point&{zone:string}=>{
  if(!actor)return{...fallback,zone:'town'};
  if(actor.zone==='town')return{x:actor.x,y:actor.y,zone:'town'};
  const door=building(actor.zone)?.door;return door?{x:door.x,y:door.y,zone:actor.zone}:{x:actor.x,y:actor.y,zone:actor.zone};
};
/** Live tracking for the player's active (or just-delivered) order. */
export function getActiveOrderTracking(state:WorldState,player:Actor):ActiveOrderTracking|undefined{
  const mine=(state.foodOrders||[]).filter(o=>o.customerId===player.id&&o.status!=='cancelled');
  const order=[...mine].reverse().find(o=>!['delivered','cancelled'].includes(o.status))||[...mine].reverse().find(o=>o.status==='delivered');
  if(!order)return undefined;
  const kitchenId=order.kitchenId||RESTAURANT_ID,restaurant=building(kitchenId)||building(RESTAURANT_ID)!,rider=order.courierId?state.npcs[order.courierId]:undefined;
  const riderPos=townCoords(rider,restaurant.door),playerPos=townCoords(player,restaurant.door);
  const manhattan=Math.abs(riderPos.x-playerPos.x)+Math.abs(riderPos.y-playerPos.y);
  const stepsRemaining=order.status==='delivered'?0:Math.round(order.status==='delivering'?manhattan:(order.deliveryDistance??manhattan));
  const stage:ActiveOrderTracking['stage']=order.status==='delivered'?'delivered':order.status==='queued'?'queued':order.status==='preparing'?'preparing':stepsRemaining<=8?'arriving':'out_for_delivery';
  // Real ETA, recomputed from where things physically are — never the
  // stale quote clamped to "1 min" while the order sits queued 133 steps
  // away, and never capped to look smaller than the truth.
  const travel=deliveryTravelMinutes(stepsRemaining);
  const age=state.minutes-order.createdAt;
  // Player batches depart after prep (clubbing only orders that arrive in
  // that window); NPC batches keep the full clubbing window.
  const clubLeft=Math.max(0,DELIVERY_PREP_MINUTES-age);
  const riderToPickup=!rider?15:rider.zone===RESTAURANT_ID?Math.ceil(Math.hypot(rider.x-6,rider.y-8)/3)+4
    :Math.ceil(Math.hypot(riderPos.x-restaurant.door.x,riderPos.y-restaurant.door.y)*1.15/(rider.vehicle?6.5:RIDER_COLLECT_STEPS_PER_MINUTE))+6;
  const recomputed=stage==='delivered'?0:stage==='arriving'?Math.max(1,Math.ceil(stepsRemaining/DELIVERY_REAL_STEPS_PER_MINUTE))
    :stage==='out_for_delivery'?Math.max(1,travel)
    :stage==='preparing'?Math.max(1,Math.max(clubLeft,riderToPickup)+travel)
    :Math.max(1,Math.max(clubLeft,8)+travel);
  // Never show less than the dispatch prediction still outstanding.
  const etaMinutes=stage==='delivered'?0:Math.max(recomputed,Math.ceil((order.eta??0)-state.minutes));
  const first=rider?.name.split(' ')[0];
  const headline=stage==='delivered'?`Delivered by ${first||'your rider'} · enjoy your meal!`
    :stage==='arriving'?`${first||'Your rider'} is arriving at your location!`
    :stage==='out_for_delivery'?`${first||'Your rider'} picked up your order · ${stepsRemaining} steps away`
    :stage==='preparing'?`Chef is preparing your order at ${foodVenue(kitchenId)?.name||'Aangan'} · rider nearby orders club karke layega${first?` (${first})`:''}`
    :'Order placed · Aangan kitchen queue me hai';
  return{orderId:order.id,stage,status:order.status,riderId:rider?.id,riderName:rider?.name,
    riderX:Math.round(riderPos.x*10)/10,riderY:Math.round(riderPos.y*10)/10,riderZone:riderPos.zone,
    restaurantId:kitchenId,restaurantName:foodVenue(kitchenId)?.name||restaurant.name,restaurantX:restaurant.door.x,restaurantY:restaurant.door.y,
    playerX:Math.round(playerPos.x*10)/10,playerY:Math.round(playerPos.y*10)/10,stepsRemaining,etaMinutes,headline,tipAmount:order.tipAmount??order.tip??0};
}

export const SHOP_LOCATIONS: Record<string, string[]> = {
  ...Object.fromEntries(ALL_FOOD_MENU.map(item => [item.id, [item.venueId]])),
  groceries: ['grocer', 'supermart'], petfood: ['grocer', 'supermart'], wedding_ring: ['poha'], gold_ring: ['poha'], mangalsutra: ['poha'], necklace: ['poha'], earrings: ['poha'], bangles: ['poha'], bracelet: ['poha'], medicine: ['pharmacy', 'pharmacy2', 'hospital'], pistol: ['gunshop'], revolver: ['gunshop'], shotgun: ['gunshop'], rifle: ['gunshop'], smg: ['gunshop'], ammo: ['gunshop'], riot_shield: ['gunshop'], kevlar_vest: ['gunshop'], smoke_grenade: ['gunshop'], night_goggles: ['gunshop'],
  // Joshi Jewellery & Craft Market sells jewellery + craft only.
  // Khana sirf Aangan Restaurant (cafe) me milta hai.
  craft: ['poha'],
  umbrella: ['grocer', 'supermart'],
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
  { name: 'breakfast', start: 540, end: 780 },
  { name: 'lunch', start: 720, end: 900 },
  { name: 'dinner', start: 1020, end: 1260 },
] as const;
/** Deterministic meal-wave stagger: residents due in the same window are
 * spread over twelve 10-minute waves (0-110 min) instead of arriving at
 * the kitchen/door in one 450-person clump. The wave rotates per meal
 * slot so nobody is last every meal. */
export function mealWaveOffset(id: string, slot: number): number {
  let h = 2166136261;
  const seed = `${id}:${slot}`;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16;
  return ((h >>> 0) % 12) * 10;
}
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
/** Delivery cohort = 40% of eligible residents every meal; the other 60% dine at the restaurant. */
const cohortCache = new WeakMap<WorldState, Map<number, { at: number; count: number; ids: string[] }>>();
export function mealDeliveryResidents(state: WorldState, mealSlot = Math.floor(state.minutes / 1440) * 3): string[] {
  // Every resident checks cohort membership on every tick of a meal
  // window; sorting the whole town each time was a measurable hot spot.
  // The roster only changes on hiring/firing, so a short cache is safe.
  let bySlot = cohortCache.get(state);
  if (!bySlot) { bySlot = new Map(); cohortCache.set(state, bySlot); }
  const npcCount = Object.keys(state.npcs).length;
  const cached = bySlot.get(mealSlot);
  if (cached && cached.count === npcCount && state.minutes - cached.at < 15) return cached.ids;
  const eligible = Object.values(state.npcs).filter(a => a.workplace !== RESTAURANT_ID && (a.shift?.[1] || 0) <= 1440).map(a => a.id).sort();
  // User design: har meal me 60% restaurant jaakar khaate hain, 40%
  // order karte hain. Ghar par free meal wala route nahi hai — capacity
  // na mile to bhi paid packed meal hi milega, muft khana kabhi nahi.
  const count = Math.min(eligible.length, Math.round(eligible.length * .4));
  const offset = (mealSlot * Math.max(1,count)) % Math.max(1,eligible.length);
  const ids = Array.from({length:count}, (_,i) => eligible[(offset+i) % eligible.length]);
  bySlot.set(mealSlot, { at: state.minutes, count: npcCount, ids });
  return ids;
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
  transaction: (actor: Actor, amount: number, reason: string, incomeKind?:'tip', businessId?: string) => void; recordFoodSpend?:(actor:any,amount:number)=>void;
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
    const freshSupply = state.restaurantSupplyDay === undefined;
    state.restaurantSupplyDay ??= Math.floor(state.minutes / 1440);
    const stock = state.stock[RESTAURANT_ID] ||= {};
    // Opening kitchen stock scales with the town: 120 portions per dish
    // fed 191 residents, but 450 eat ~110 of each lunch/dinner dish a
    // day, so the shelf emptied before dinner on day 1.
    const opening = Math.max(120, Math.round(Object.keys(state.npcs).length * 0.6));
    for (const item of FOOD_MENU) stock[item.id] ??= item.id === 'water' ? Math.max(120,Object.keys(state.npcs).length * 3) : opening;
    if (freshSupply) for (const item of FOOD_MENU) if (item.id !== 'water') stock[item.id] = Math.max(stock[item.id], opening);
    // A fresh town's generic shelf stock (150 bottles) cannot cover three
    // meals for every resident: water ran out before dinner on day one
    // and seated diners were cancelled. Start with a full day's supply,
    // matching the daily restock quantity; reloads keep their real stock.
    if (freshSupply) stock.water = Math.max(stock.water, Object.keys(state.npcs).length * 3);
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
  // Only critical needs are medical recovery here. Hygiene (<20) and
  // thirst (<30) thresholds are routine-break triggers: by day two most
  // riders and kitchen staff dip under them, and treating that as unfit
  // stalled every paid order with the rider standing beside the customer.
  // Shower/drink breaks still happen between trips via think().
  private recovering(actor: Actor | undefined) {
    // Critical needs, or an active urgent-need break (waiter drinking,
    // courier recovering): routine low hygiene/thirst alone must not
    // stall service, but a break already under way keeps its goal and
    // pauses the delivery clock instead of expiring the order.
    return !!actor && actor.id in this.state.npcs
      && (!!actor.urgentNeed || actor.needs.hunger < 15 || actor.needs.energy < 15 || actor.needs.water < 8);
  }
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
  /** Absolute minute a meal slot's window closes (breakfast 13:00, lunch 15:00, dinner 21:00). */
  private mealWindowEnd(slot: number): number {
    return Math.floor(slot / 3) * 1440 + MEAL_WINDOWS[((slot % 3) + 3) % 3].end;
  }
  /**
   * A meal goal/order whose window has closed is stale: nobody walks to a
   * lunch table at 23:51. Walking/seated diners get a short grace to arrive
   * and order, the kitchen a longer one to finish a dish already ordered;
   * eating/served meals always finish. Early starts (hunger arrival before
   * the window, a work lunch break) are not stale, only closed windows are.
   */
  private mealExpired(slot: number, grace = 0): boolean {
    return this.state.minutes >= this.mealWindowEnd(slot) + grace;
  }
  private diningExpired(order: DineInOrder): boolean {
    if (order.customerId in this.state.players) return false; // players dine while the restaurant is open
    if (['walking', 'choosing', 'seated'].includes(order.status)) return this.mealExpired(order.mealSlot, 30);
    if (['ordered', 'preparing'].includes(order.status)) return this.mealExpired(order.mealSlot, 60);
    // Plated food is already cooked and a waiter is carrying/queueing it:
    // cancelling at window+60 wasted the dish and marked the diner's meal
    // done hungry when the waiter queue ran long (integrated lunch rush).
    if (['ready', 'serving'].includes(order.status)) return this.mealExpired(order.mealSlot, 120);
    return false;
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
  private price(item: FoodMenuItem): number { return electionFoodPrice(this.state, item.price); }
  private waterPrice(): number { return electionFoodPrice(this.state, WATER_PRICE); }
  private itemFor(actor: Actor, slot: number, deliveryFee = 0, current?: DineInOrder): string | undefined {
    const options = slot % 3 === 0 ? ['poha', 'dosa', 'idli', 'samosa'] : ['thali', 'noodles', 'friedrice', 'pizza', 'pasta', 'paneer_tikka', 'biryani', 'gulab_jamun'];
    const offset = (this.index(actor) + Math.floor(slot / 3)) % options.length;
    const ordered = [...options.slice(offset), ...options.slice(0, offset), 'poha', 'idli', 'samosa'];
    const allowance = this.mealAllowance(actor,slot,current);
    return ordered.find(id => {
      const item=FOOD_MENU.find(m => m.id === id)!, waterQuantity=this.mealWaterQuantity(actor,item);
      return this.state.stock[RESTAURANT_ID][id] > 0 && this.state.stock[RESTAURANT_ID].water >= waterQuantity
        && this.price(item) + waterQuantity * this.waterPrice() + deliveryFee <= allowance;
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
  /** Physically sit the diner on their reserved chair: seatedAt drives the
   * seated sprite/depth on the client and marks the cushion occupied, so a
   * diner waiting for the kitchen or eating never renders standing beside
   * the table or gets separation-pushed into the aisle. */
  private pinDiner(diner: Actor, seat: Seat) {
    const target = restaurantSeatPoint(seat.table), dx = target.x - seat.point.x, dy = target.y - seat.point.y;
    const facing = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up';
    Object.assign(diner, seat.point); diner.facing = facing;
    if (diner.seatedAt?.zone !== RESTAURANT_ID || diner.seatedAt.propId !== seat.seat.id)
      diner.seatedAt = { zone: RESTAURANT_ID, propId: seat.seat.id, slot: 0, x: seat.point.x, y: seat.point.y, facing, since: this.state.minutes };
    else Object.assign(diner.seatedAt, { x: seat.point.x, y: seat.point.y, facing });
    if (!(diner.id in this.state.players)) this.hooks.stop(diner.id);
  }
  private unpinDiner(diner: Actor | undefined) {
    if (diner?.seatedAt?.zone === RESTAURANT_ID) delete diner.seatedAt;
  }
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
    // A staged rider is only owned by dispatch while on shift. Counting the
    // bay activity forever kept off-shift riders standing at Aangan for
    // 12h instead of going home/sleeping (think() returns on manages()).
    const staged=/Waiting at Aangan delivery bay/.test(actor?.activity||'')&&!!actor&&this.hooks.activeShift(actor);
    return !!actor?.deliveryReturn || staged || this.activeOrders().managed.has(id);
  }
  /** Release cafe staff whose shift ended while staged/stationed with no
   *  live order, so the normal home/sleep/needs routine takes over. */
  private releaseOffShiftStaff() {
    for (const actor of this.roster().staff) {
      if (this.hooks.activeShift(actor) || this.activeOrders().managed.has(actor.id) || actor.deliveryReturn || actor.urgentNeed) continue;
      if (/Waiting at Aangan delivery bay|Waiting to serve tables|Preparing coffee orders|Ready for restaurant service|Restaurant scooter returned to dispatch/.test(actor.activity)) {
        this.hooks.stop(actor.id); delete actor.target; delete actor.targetZone; actor.activity='Heading home';
      }
    }
  }
  /** Keep 2 idle riders staged at the cafe bay so a clubbed batch can depart as soon as its window closes. */
  private stageIdleRiders() {
    this.releaseOffShiftStaff();
    if(!this.canOrder())return;
    for(const courier of this.roster().couriers)ensureCompanyVehicle(this.state,courier);
    // Stage the NEAREST idle riders, not the first two in roster order:
    // a far rider staged by roster order walked home->cafe for ~41 min
    // while a nearer rider was never called to the bay.
    const cafeDoor=building(RESTAURANT_ID)!.door;
    // A low-fuel rider is not staged at the bay: staging owns their
    // routine, so they would never leave to refuel the company scooter.
    const idle=this.roster().couriers.filter(a=>this.fitCourier(a)&&(assignedCompanyVehicle(this.state,a)?.fuel??0)>32&&!this.activeOrders().managed.has(a.id)&&!a.deliveryReturn&&!this.recovering(a))
      .sort((a,b)=>(a.zone===RESTAURANT_ID?0:distance(a.zone==='town'?a:building(a.zone)?.door||a,cafeDoor))-(b.zone===RESTAURANT_ID?0:distance(b.zone==='town'?b:building(b.zone)?.door||b,cafeDoor))||a.id.localeCompare(b.id)).slice(0,2);
    idle.forEach((rider,i)=>{
      const bay={x:this.pickup().x+i*2.2,y:this.pickup().y};
      if(rider.zone===RESTAURANT_ID&&distance(rider,bay)<=1.6){this.hooks.stop(rider.id);rider.activity='Waiting at Aangan delivery bay';}
      else this.hooks.goal(rider,RESTAURANT_ID,bay,'Waiting at Aangan delivery bay');
    });
  }
  hasPending(id: string) { return this.activeOrders().pending.has(id); }
  private startDining(actor: Actor, slot: number): boolean {
    if (this.diningFor(actor.id)) return true;
    // Never start table service for a meal whose window already closed
    // (a stale lunch slot must not seat anyone at night).
    if (this.mealExpired(slot)) { delete actor.mealSlot; return false; }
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
      waterQuantity:waterQuantity || undefined, price:this.price(menu) + waterQuantity * this.waterPrice(), mealSlot:slot, status:'walking', createdAt:now, updatedAt:now });
    this.unpinDiner(actor);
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
    return {start,end:Math.min(start+90,duty.end-30)};
  }
  /** Own a resident's routine throughout travel, seated service, eating and departure. */
  schedule(actor: Actor, restWindow: boolean, cohortOnly = false): boolean {
    if (this.dinerRecovering(actor)) return false;
    const dining=this.diningFor(actor.id);
    // A table order whose meal window has closed (still walking to a lunch
    // table at night) must not own the resident: cancel it, send them
    // home, and let the current routine (home/sleep) run.
    if (dining && this.diningExpired(dining)) this.finishDining(dining,'cancelled');
    else if (dining) return true;
    if ((actor.diningUntil || 0) > this.state.minutes) return true;
    delete actor.diningUntil;
    // A leftover mealSlot with no order (waiting outside for a table that
    // never freed) expires with its window instead of starting that meal
    // hours later; clear the stale goal so home/sleep can take over.
    if (actor.mealSlot !== undefined && this.mealExpired(actor.mealSlot, 30)) {
      delete actor.mealSlot;
      if (/meal|restaurant table/i.test(actor.activity)) { this.hooks.stop(actor.id); actor.activity = 'Heading home'; }
    }
    if (this.hasPending(actor.id)) {
      if (this.hooks.activeShift(actor)) return false;
      actor.activity = 'Waiting for a restaurant meal delivery'; return true;
    }
    if (actor.workplace === RESTAURANT_ID && this.hooks.activeShift(actor)) return false;
    if (restWindow || actor.needs.energy < 15) return false;
    const day = Math.floor(this.state.minutes / 1440), minute = this.state.minutes % 1440;
    const duty=shiftAt(actor,this.state.minutes,40), breakWindow=this.workMealWindow(actor);
    // Breakfast cannot consume the morning commute or continue through clock-in.
    const coming=nextShift(actor,this.state.minutes);
    if(!duty&&coming&&coming.start-this.state.minutes<75)return false;
    if (actor.mealSlot !== undefined && actor.mealSlot < day * 3) delete actor.mealSlot;
    // Meal waves: stagger due times across the window (a starving
    // resident does not wait for their wave).
    const due = MEAL_WINDOWS.map((window, slot) => ({ ...window, slot: day * 3 + slot })).find(window =>
      minute >= window.start + (actor.needs.hunger < 25 ? 0 : mealWaveOffset(actor.id, window.slot))
      && minute < window.end && (actor.lastMeal ?? -1) < window.slot);
    // A mealSlot left over from an earlier window today (waiting outside
    // for a lunch table that never freed, patrolling through lunch) must
    // not block the next meal: the resident missed that slot, move on.
    if (due && actor.mealSlot !== undefined && actor.mealSlot < due.slot) delete actor.mealSlot;
    const inBreak=!!duty&&!!breakWindow&&minute>=breakWindow.start&&minute<breakWindow.end;
    // A work break that starts before the resident's breakfast offset is
    // still breakfast time: assigning the lunch slot at 09:00 made early
    // shifts eat "lunch", skip breakfast entirely, and starved the
    // breakfast table-service counts. Only a break inside the lunch
    // window itself may claim the lunch slot ahead of its due offset.
    const slot = actor.mealSlot ?? (due?due.slot:inBreak&&minute>=MEAL_WINDOWS[1].start?day*3+1:undefined);
    if (slot === undefined || (actor.lastMeal ?? -1) >= slot || !this.canOrder()) return false;
    // One delivery order per resident per meal slot: a cancelled/refunded
    // order must not be silently re-placed again and again in the same
    // window. Those residents fall through to table service instead.
    if (cohortOnly && !mealDeliveryResidents(this.state,slot).includes(actor.id)) return false;
    const alreadyOrdered=(this.state.foodOrders||[]).some(o=>o.customerId===actor.id&&o.mealSlot===slot);
    // A delivery-cohort member who is out in town (leisure, or waiting
    // outside the cafe for a table that never frees) has no fixed address
    // to order to, so they never placed their cohort order at all. Send
    // them to their fixed address first; ordering happens on arrival.
    // Dinner only: the four-person dinner cohort can be absorbed by the
    // evening riders, while sending the whole breakfast cohort home
    // would overload the morning fleet and expire paid orders.
    if (!alreadyOrdered && due && slot%3!==0 && actor.zone!==RESTAURANT_ID && ![actor.home,actor.workplace].includes(actor.zone)
      && mealDeliveryResidents(this.state,slot).includes(actor.id)) {
      const destination=duty&&actor.workplace?actor.workplace:actor.home;
      if(destination&&building(destination)&&this.itemFor(actor,slot,foodDeliveryQuote({...actor,zone:destination}).fee)){
        this.hooks.goal(actor,destination,building(destination)!.interior.spawn,`Going ${destination===actor.home?'home':'to work'} for a restaurant ${MEAL_WINDOWS[slot%3].name} delivery`);
        return true;
      }
    }
    if (!alreadyOrdered && due && actor.zone !== RESTAURANT_ID && [actor.home,actor.workplace].includes(actor.zone) && mealDeliveryResidents(this.state,slot).includes(actor.id)) {
      const kind=actor.zone===actor.home?'home':'work';
      const orders=(this.state.foodOrders||[]).filter(o=>o.createdAt>=day*1440&&o.address);
      const own=orders.filter(o=>o.address!.kind===kind).length,other=orders.length-own;
      const opposite=mealDeliveryResidents(this.state,slot).some(id=>{const n=this.state.npcs[id];return n&&n.id!==actor.id&&!this.hasPending(id)&&(kind==='home'?n.zone===n.workplace&&n.zone!=='town':n.zone===n.home);});
      const item = this.itemFor(actor,slot,foodDeliveryQuote(actor).fee);
      if (item) { // cohort members order; home/work balancing starved the cohort
        const response = this.order(actor,item,1,slot);
        if (response.startsWith('Order placed')) {
          if(kind==='work')return false;
          this.hooks.stop(actor.id); actor.activity = `Waiting for a restaurant ${MEAL_WINDOWS[slot % 3].name} delivery`; return true;
        }
        if(/capacity|unavailable/.test(response)){
          // Capacity frees up as riders finish earlier stops. Eating a
          // fallback meal here permanently consumed this cohort member's
          // slot, so only a fraction of the breakfast round ever ordered.
          // Wait at the fixed address and retry while the meal window
          // still leaves time for a delivery; at work, keep working and
          // let the next routine pass retry.
          if(minute<MEAL_WINDOWS[slot%3].end-45&&actor.needs.hunger>=15){
            if(kind==='work')return false;
            this.hooks.stop(actor.id);actor.activity=`Waiting for a restaurant ${MEAL_WINDOWS[slot%3].name} delivery slot`;return true;
          }
          this.paidPackedMeal(actor);actor.lastMeal=slot;return true;
        }
      }
    }
    if(duty&&!inBreak)return false; // on a work break, leave work for table service (any meal)
    if(cohortOnly)return false; // table service keeps its normal priority
    return this.startDining(actor,slot);
  }
  /** Older hunger-driven arrivals join the same table service, with no instant doorway meal. */
  serve(actor: Actor) {
    if (actor.zone !== RESTAURANT_ID || this.manages(actor.id) || this.dinerRecovering(actor)) return;
    if (actor.mealSlot !== undefined && this.mealExpired(actor.mealSlot)) delete actor.mealSlot;
    // Closed kitchen (no staff on shift) seats nobody; a stale slot whose
    // window closed is refused inside startDining.
    if (!this.canOrder()) return;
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
    this.hooks.stop(player.id); this.pinDiner(player,seat);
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
    const total = items.reduce((sum,line) => sum+this.price(FOOD_MENU.find(dish => dish.id === line.item)!)*line.quantity,0);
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
  eatAtTable(player: Actor, selection?: string | unknown): string {
    const order = this.diningFor(player.id);
    const seat = order && this.seatFor(order);
    if (!order || order.status !== 'served' || order.paidAt === undefined || !seat
      || player.zone !== RESTAURANT_ID || distance(player,seat.point)>1.5) return 'Wait for your meal to be served, then choose Eat. Carried food is available in Inventory.';
    const remaining = dineInOrderLines(order).map(line => ({item:line.item,quantity:line.quantity-(order.eatenItems?.find(eaten => eaten.item === line.item)?.quantity || 0)})).filter(line => line.quantity > 0);
    // No selection = eat the entire remaining order. A selection (the
    // dine-in menu checkboxes/steppers, or a legacy single item) eats only
    // those portions; the rest stays on the table / in Inventory.
    let portions = remaining;
    if (selection !== undefined) {
      const requested = typeof selection === 'string' ? [{item:selection,quantity:1}] : selection;
      if (!Array.isArray(requested) || !requested.length) return 'Select at least one served item to eat, or choose Eat entire order.';
      const quantities = new Map<string,number>();
      for (const line of requested) {
        if (!line || typeof line !== 'object' || typeof line.item !== 'string'
          || !Number.isInteger(line.quantity) || line.quantity < 1) return 'Select a valid quantity of a served item to eat.';
        quantities.set(line.item,(quantities.get(line.item) || 0)+line.quantity);
      }
      portions = [...quantities].map(([item,quantity]) => ({item,quantity}));
      if (portions.some(line => line.quantity > (remaining.find(entry => entry.item === line.item)?.quantity || 0)))
        return 'That portion is not on your table any more. Select from the served items shown.';
    }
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
    if (remaining.some(line => line.quantity > (portions.find(portion => portion.item === line.item)?.quantity || 0))) {
      const left = remaining.map(line => ({item:line.item,quantity:line.quantity-(portions.find(portion => portion.item === line.item)?.quantity || 0)})).filter(line => line.quantity > 0);
      const names = left.map(line => (FOOD_MENU.find(dish => dish.id === line.item)?.name || line.item)+(line.quantity > 1 ? ' × '+line.quantity : '')).join(', ');
      return 'Selected items eaten. Still on your table: '+names+'. Eat more, or leave and keep them in Inventory.';
    }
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
    this.pinDiner(player,seat);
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
  /**
   * A cancelled/refunded meal must not consume the resident's meal
   * slot and leave them hungry until the next window: finishDining
   * marks lastMeal even on cancellation, and a cancelled delivery
   * blocks re-ordering that slot, so without a fallback the resident
   * simply skipped the meal (and, repeated daily, starved). Send a
   * hungry resident to a real fallback instead — a packed lunch at
   * work, or cooking at home (groceries on the same ₹25 community
   * credit the emergency-meal routine already uses when the shelf is
   * empty). Staff pulled off their own table to serve/deliver, players,
   * and residents owned by an urgent need or custody are untouched.
   */
  /** Paid packed meal: capacity na mile tab bhi khana muft nahi.
   * ₹25 cafe ko jaata hai; cash kam ho to utna debt, paisa hawa se nahi. */
  private paidPackedMeal(actor: Actor) {
    if (actor.cash < 25) { actor.debt = (actor.debt || 0) + (25 - Math.max(0, actor.cash)); actor.cash = Math.max(actor.cash, 25); }
    this.hooks.transaction(actor, -25, 'Packed meal (paid)');
    actor.needs.hunger = Math.min(100, actor.needs.hunger + 45);
    actor.activity = 'Eating a packed meal';
  }
  private fallbackMeal(actor: Actor | undefined, exceptOrderId?: string) {
    if (!actor || actor.id in this.state.players) return;
    if (actor.needs.hunger >= 55 || actor.needs.health < 20) return;
    if (actor.jailUntil > this.state.minutes || actor.hospitalUntil > this.state.minutes) return;
    if (actor.urgentNeed && actor.urgentNeed.kind !== 'food') return;
    if (actor.workplace === RESTAURANT_ID && this.hooks.activeShift(actor)) return;
    if (this.hasPending(actor.id) || (this.activeOrders().diners.get(actor.id) || []).some(o => o.id !== exceptOrderId && o.status !== 'leaving')) return;
    if (actor.urgentNeed?.kind === 'food') delete actor.urgentNeed;
    this.paidPackedMeal(actor);
  }
  private finishDining(order: DineInOrder, result: 'completed' | 'rejected' | 'cancelled') {
    if (!activeDineIn(order) || order.status === 'leaving') return;
    if (order.stockReserved) {
      for (const line of dineInOrderLines(order)) this.state.stock[RESTAURANT_ID][line.item] += line.quantity;
      order.stockReserved = false;
    }
    if (result !== 'completed' && order.paidAt !== undefined && order.foodGivenAt === undefined && order.refundedAt === undefined) { order.refundedAt = this.state.minutes; const diner = this.actor(order.customerId); if (diner) { this.hooks.transaction(diner, order.price, 'Restaurant meal refund'); this.hooks.recordFoodSpend?.(diner, -order.price); } const till = this.state.stock[RESTAURANT_ID]; if (till) till.cash = (till.cash || 0) - order.price; }
    this.releaseStaff(order);
    const diner = this.actor(order.customerId); this.unpinDiner(diner); order.result = result; order.updatedAt = this.state.minutes;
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
    if (result !== 'completed' && order.eatenAt === undefined) this.fallbackMeal(diner, order.id);
  }
  private depart(order: DineInOrder, diner: Actor | undefined) {
    // A diner cancelled while still walking through town also gets a real
    // home/work goal, so the stale meal activity label is replaced instead
    // of lingering on a resident standing in the street at night.
    if (!diner || diner.id in this.state.players
      || diner.jailUntil > this.state.minutes || diner.hospitalUntil > this.state.minutes || diner.needs.health < 6) {
      this.setDiningStatus(order,order.result || 'completed'); order.updatedAt = this.state.minutes;
      return;
    }
    if (this.dinerRecovering(diner)) return;
    const destination = diner.workplace && diner.workplace !== RESTAURANT_ID && this.hooks.activeShift(diner) ? diner.workplace : diner.home;
    // Physically out of the restaurant (on the street or already inside
    // home/work): the departure itself is done, so the order completes
    // here instead of staying 'leaving' for the whole journey home — a
    // shift starting mid-route or a vehicle collect could otherwise hold
    // the finished order (and the diner) for over an hour. The existing
    // home/work goal keeps running; normal routine owns the resident now.
    if (diner.zone !== RESTAURANT_ID || this.state.minutes - order.updatedAt > 30) {
      this.setDiningStatus(order,order.result || 'completed'); order.updatedAt = this.state.minutes;
      if (/meal|restaurant table/i.test(diner.activity)) diner.activity = 'Heading home';
      return;
    }
    this.hooks.goal(diner,destination === RESTAURANT_ID ? 'town' : destination, destination === RESTAURANT_ID ? building(RESTAURANT_ID)!.door : building(destination)?.interior.spawn || {x:12,y:14},order.result === 'completed' ? 'Returning after a restaurant meal' : 'Leaving the restaurant');
  }
  private reject(order: DineInOrder, reason: string) {
    this.speech(this.actor(order.waiterId || '') || this.vendor(),reason);
    this.hooks.say(order.customerId,reason);
    this.finishDining(order,'rejected');
  }
  /**
   * A service leg inside the restaurant that fits inside this tick's
   * elapsed time completes within the tick: at coarse headless steps
   * (fastForward 10 game-minutes) a waiter crossing the dining room
   * otherwise took a whole extra step per leg (take order, kitchen,
   * collect plate, serve), so every table meal aged past its window
   * and cancelled even though the staff were present. The leg must be
   * a real reachable interior path no longer than the meal-journey run
   * speed covers in the elapsed minutes; at live 0.25-minute steps
   * this only settles a worker already beside the table.
   */
  private arriveWithinStep(actor: Actor, point: Point, gameMinutes: number): boolean {
    // Only coarse headless steps need this compensation; at live
    // resolution the physical walk itself is the service.
    if (gameMinutes < 10) return false;
    if (actor.zone !== RESTAURANT_ID || distance(actor, point) <= .6) return distance(actor, point) <= .6;
    const budget = Math.min(40, 5.2 * Math.max(0, gameMinutes));
    if (distance(actor, point) > budget) return false;
    const path = findPath(RESTAURANT_ID, actor, point, this.hooks.props(RESTAURANT_ID));
    if (!path.length) return false;
    let length = 0, from: Point = actor;
    for (const step of path) { length += distance(from, step); from = step; }
    if (length > budget) return false;
    actor.x = point.x; actor.y = point.y;
    this.hooks.stop(actor.id);
    return true;
  }
  private tickDining(gameMinutes = 0) {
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
      // 'ordered' belongs with preparing/ready/serving: the kitchen has
      // the ticket, so a lunch break ending while no chef is free yet
      // must not cancel a taken order the diner waited an hour for.
      const workExpired=!['eating','seated','reserved','ordered','preparing','ready','serving'].includes(order.status)&&order.foodGivenAt===undefined&&Boolean(duty)&&(!window||now>=window.end);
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
      if (order.status !== 'walking') {
        // A seated diner nudged into the aisle (separation steering, a
        // waiter squeezing past) is reseated on their chair, not cancelled
        // into a walk home; only leaving the restaurant ends the meal.
        if (diner.zone !== RESTAURANT_ID || distance(diner,seat.point) > 4) { this.finishDining(order,'cancelled'); continue; }
        this.pinDiner(diner,seat);
      }
      // Meal window closed long ago: cancel instead of re-issuing the
      // walk-to-table goal forever (this tick, not think(), owns diners,
      // so a stale lunch order otherwise runs all night).
      if (this.diningExpired(order)) { this.finishDining(order,'cancelled'); continue; }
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
        if (diner.zone !== RESTAURANT_ID || distance(diner,seat.point) > .7 && !this.arriveWithinStep(diner,seat.point,gameMinutes)) continue;
        this.hooks.stop(diner.id); this.pinDiner(diner,seat);
        diner.activity = 'Sitting at table · Waiting to order'; this.setDiningStatus(order,'seated'); order.updatedAt = now;
      }
      if (order.status === 'seated') {
        // A saved reservation may predate budgeting, or household bills may
        // have reduced the wallet during the walk. The chosen dish may also
        // have sold out to earlier tables while this diner waited for a
        // waiter: substitute an available dish instead of rejecting a
        // seated diner (rejection also marks the meal slot as done, so
        // they would skip the meal entirely). Choose before cooking.
        if (!(diner.id in this.state.players) && (order.price > this.mealAllowance(diner,order.mealSlot,order)
          || !(this.state.stock[RESTAURANT_ID][order.item] > 0)
          || this.state.stock[RESTAURANT_ID].water < (order.waterQuantity || 0))) {
          const item = this.itemFor(diner,order.mealSlot,0,order);
          if (!item) { this.finishDining(order,'cancelled'); continue; }
          const menu=FOOD_MENU.find(dish => dish.id === item)!, waterQuantity=this.mealWaterQuantity(diner,menu);
          order.item = item; order.waterQuantity = waterQuantity || undefined; order.price = this.price(menu) + waterQuantity * this.waterPrice();
        }
        let waiter = this.actor(order.waiterId || '');
        if (waiter && (!this.healthy(waiter) || !this.hooks.activeShift(waiter))) { this.hooks.stop(waiter.id); if(!this.hooks.activeShift(waiter))waiter.activity='Heading home'; delete order.waiterId; this.orderIndexesDirty = true; waiter = undefined; }
        // Ready plates go out before new orders are taken: pinning every
        // waiter to a seated diner left cooked food queueing at the pass
        // until its meal window expired. A waiter already walking to
        // this table keeps the job; only fresh assignment is deferred
        // while an unserved ready plate has no waiter.
        if (!waiter && orders.some(other => other !== order && other.status === 'ready' && !other.waiterId)) continue;
        waiter ||= this.worker('waiter',order);
        if (!waiter) continue;
        order.waiterId = waiter.id;
        this.orderIndexesDirty = true;
        const point = this.servicePoint(order,waiter); if (!point) continue;
        this.hooks.goal(waiter,RESTAURANT_ID,point,'Taking a table food order');
        if (waiter.zone !== RESTAURANT_ID || distance(waiter,point) > .6 && !this.arriveWithinStep(waiter,point,gameMinutes)) continue;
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
        // Order round: a waiter already in the dining room takes the
        // neighbouring seated tables' orders on the same round (phase
        // through the table queue) instead of one trip per diner, which
        // capped 450-town dine-in at a few tables an hour per waiter.
        let round = 0;
        for (const mate of orders) {
          if (round >= 3) break;
          if (mate === order || mate.status !== 'seated' || mate.waiterId || mate.customerId in this.state.players) continue;
          const mateDiner = this.actor(mate.customerId);
          if (!mateDiner || mateDiner.zone !== RESTAURANT_ID || !this.healthy(mateDiner)) continue;
          const mateLines = dineInOrderLines(mate);
          if (npcPurchaseFunds(this.state,mateDiner) < mate.price) continue;
          if (mateLines.some(line => !(this.state.stock[RESTAURANT_ID][line.item] >= line.quantity))) continue;
          for (const line of mateLines) this.state.stock[RESTAURANT_ID][line.item] -= line.quantity;
          mate.stockReserved = true; mate.takenBy = waiter.id; mate.orderedAt = now;
          this.setDiningStatus(mate,'ordered'); mate.updatedAt = now;
          mateDiner.activity = 'Sitting at table · Waiting for the kitchen';
          round++;
        }
      }
      if (order.status === 'ordered') {
        const chef = this.worker('chef',order); if (!chef) continue;
        order.chefId = chef.id; this.setDiningStatus(order,'preparing'); order.updatedAt = now;
        // Kitchen batch: one stove round cooks up to six tickets in
        // ~6 minutes (thali/dosa line), not one dish per chef per
        // 4 minutes. Without this two chefs capped dine-in at
        // ~30 meals/hour against ~270 diners per meal window.
        order.prepareUntil = now + 6;
        let batch = 0;
        for (const mate of orders) {
          if (batch >= 5) break;
          if (mate === order || mate.status !== 'ordered') continue;
          mate.chefId = chef.id; mate.prepareUntil = now + 6;
          this.setDiningStatus(mate,'preparing'); mate.updatedAt = now;
          batch++;
        }
      }
      if (order.status === 'preparing') {
        const chef = this.actor(order.chefId || '');
        if (!chef || !this.healthy(chef) || !this.hooks.activeShift(chef)) { this.releaseStaff(order); if(chef&&!this.hooks.activeShift(chef))chef.activity='Heading home'; delete order.prepareUntil; this.setDiningStatus(order,'ordered'); continue; }
        const point = this.chefPoint(chef);
        this.hooks.goal(chef,RESTAURANT_ID,point,'Preparing a restaurant dish');
        if (chef.zone !== RESTAURANT_ID || distance(chef,point) > .7 && !this.arriveWithinStep(chef,point,gameMinutes)) continue;
        order.prepareUntil ??= now+2;
        if (now < order.prepareUntil) continue;
        this.hooks.stop(chef.id); chef.activity = 'Restaurant dish ready for collection'; delete order.chefId;
        this.setDiningStatus(order,'ready'); order.updatedAt = now;
      }
      if (order.status === 'ready') {
        let waiter = this.actor(order.waiterId || '');
        if (waiter && (!this.healthy(waiter) || !this.hooks.activeShift(waiter))) { this.hooks.stop(waiter.id); if(!this.hooks.activeShift(waiter))waiter.activity='Heading home'; delete order.waiterId; this.orderIndexesDirty = true; waiter = undefined; }
        waiter ||= this.worker('waiter',order); if (!waiter) continue;
        order.waiterId = waiter.id;
        this.orderIndexesDirty = true;
        const pickup = this.pickup(); this.hooks.goal(waiter,RESTAURANT_ID,pickup,'Collecting a plated restaurant meal');
        if (waiter.zone !== RESTAURANT_ID || distance(waiter,pickup) > .7 && !this.arriveWithinStep(waiter,pickup,gameMinutes)) continue;
        this.setDiningStatus(order,'serving'); order.updatedAt = now;
        // Tray round: collect up to three more plated meals on the same
        // trip to the pass instead of one pickup per table.
        let tray = 0;
        for (const mate of orders) {
          if (tray >= 3) break;
          if (mate === order || mate.status !== 'ready' || mate.waiterId) continue;
          mate.waiterId = waiter.id; this.setDiningStatus(mate,'serving'); mate.updatedAt = now;
          tray++;
        }
        this.orderIndexesDirty = true;
      }
      if (order.status === 'serving') {
        const waiter = this.actor(order.waiterId || '');
        if (!waiter || !this.healthy(waiter)) { this.releaseStaff(order); this.setDiningStatus(order,'ready'); continue; }
        const point = this.servicePoint(order,waiter); if (!point) continue;
        // Shift ended mid-serve: hand the plate back to the ready queue for
        // an on-shift waiter instead of serving for hours after shift.
        // A waiter already at the table finishes the handoff.
        if (!this.hooks.activeShift(waiter) && distance(waiter,point) > .6) {
          this.hooks.stop(waiter.id); waiter.activity='Heading home'; delete order.waiterId; this.orderIndexesDirty=true;
          this.setDiningStatus(order,'ready'); order.updatedAt=now; continue;
        }
        this.hooks.goal(waiter,RESTAURANT_ID,point,`Serving ${FOOD_MENU.find(m=>m.id===order.item)!.name} at the table`);
        if (waiter.zone !== RESTAURANT_ID || distance(waiter,point) > .6 && !this.arriveWithinStep(waiter,point,gameMinutes)) continue;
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
          diner.diningUntil = order.eatUntil; diner.activity = 'Eating '+MEAL_WINDOWS[order.mealSlot % 3].name+' at table with neighbours';
        }
        this.speech(waiter,'Your meal is served. Rs '+order.price+' paid. Enjoy!'); this.releaseStaff(order);
      }
      if (order.status === 'eating') {
        diner.activity = `Eating ${MEAL_WINDOWS[order.mealSlot % 3].name} at table with neighbours`;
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
    if(a.zone===RESTAURANT_ID)return 4;
    if(distance(v,pickup)<=28)return route(location,pickup)/(a.vehicle?6.5:RIDER_COLLECT_STEPS_PER_MINUTE)+6+(a.deliveryReturn?4:0);
    const fetch=distance(location,v)>3?route(location,v)/RIDER_COLLECT_STEPS_PER_MINUTE:0;
    return fetch+route(fetch?v:location,pickup)/6.5+(a.deliveryReturn?4:0)+6;
  }
  order(customer: Actor, item: string | FoodOrderLine[], quantity = 1, mealSlot?: number, tip = 0, kitchenId: string = RESTAURANT_ID): string {
    const kitchen=isFoodVenueId(kitchenId)?kitchenId:RESTAURANT_ID, menuOf=venueMenu(kitchen);
    const requested = typeof item === 'string' ? [{item,quantity}] : item;
    if (!Array.isArray(requested) || !requested.length || requested.length > menuOf.length) return `Choose one or more dishes from the ${foodVenue(kitchen)?.name||'restaurant'} menu.`;
    const counts = new Map<string,number>(); let portions = 0;
    for (const line of requested) {
      if (!line || typeof line.item !== 'string' || !menuOf.some(menu => menu.id === line.item))
        return `Choose dishes from the ${foodVenue(kitchen)?.name||'restaurant'} menu for this kitchen.`;
      if (!Number.isInteger(line.quantity) || line.quantity < 1 || (portions += line.quantity) > 5) return 'Order between one and five valid portions.';
      counts.set(line.item,(counts.get(line.item) || 0)+line.quantity);
    }
    const items = [...counts].map(([id,count])=>({item:id,quantity:count}));
    const primary=items[0],menu=menuOf.find(m=>m.id===primary.item)!;
    if (this.hasPending(customer.id)) return 'Your restaurant order is already on its way.';
    if (!this.canOrder()) return 'The restaurant is closed. Order between 06:00 and midnight.';
    if (!this.roster().couriers.length) return 'Restaurant delivery is unavailable.';
    const npc=!!this.state.npcs[customer.id];
    // NPC delivery needs a fixed address where the rider can hand over:
    // the customer's home or workplace. A resident out on the road has no
    // such address for this order and is rejected. A resident inside
    // another building (e.g. ordering from the restaurant itself) orders
    // to their home address and heads home to meet the rider, instead of
    // being refused before stock/budget checks could even report.
    // Players may still order to wherever they are standing.
    const deliveryZone=npc?(customer.zone===customer.home||customer.zone===customer.workplace&&customer.workplace?customer.zone
      :customer.zone!=='town'&&customer.home&&building(customer.home)?customer.home:undefined):customer.zone;
    if(npc&&!deliveryZone)return 'NPC orders need a home or workplace address.';
    const zone=deliveryZone??customer.zone;
    const quote=foodDeliveryQuote(npc?{...customer,zone}:customer,kitchen);
    // The restaurant owns its dispatch fleet; a town loaded without the
    // life-expansion pass must still give its riders their scooters.
    for(const courier of this.roster().couriers)ensureCompanyVehicle(this.state,courier);
    const fit=this.roster().couriers.filter(a=>this.fitCourier(a));
    const queued=this.state.foodOrders!.filter(o=>activeOrder(o)&&!!this.state.npcs[o.customerId]).length;
    const nowAt=this.state.minutes;
    // Honest prediction, same shape as dispatch: collection, club/prep and
    // any batch already on the rider run in PARALLEL (the old formula added
    // club+travel+collection sequentially yet still under-quoted because
    // both paces were too fast), then real-pace travel + extra stops.
    // Player batches depart after prep; NPC batches club for 20 min.
    const clubWindow=npc?DELIVERY_CLUB_MINUTES:DELIVERY_PREP_MINUTES;
    const estimateFor=(a:Actor,penalty=0)=>{
      const own=this.state.foodOrders!.filter(o=>activeOrder(o)&&o.courierId===a.id);
      const batchWait=own.some(o=>o.status==='delivering')?Math.max(...own.map(o=>Math.max(0,(o.eta||nowAt+30)-nowAt))):0;
      const wait=Math.max(clubWindow,this.collectionMinutes(a),batchWait);
      return {a,at:nowAt+penalty+wait+deliveryTravelMinutes(quote.distance)+own.filter(o=>o.status==='preparing').length*DELIVERY_HANDOFF_MINUTES};
    };
    let estimates=fit.map(a=>estimateFor(a)).filter(v=>npc?v.at<(shiftAt(v.a,nowAt)?.end??nowAt):Number.isFinite(v.at));
    if(!npc&&(!estimates.length||Math.min(...estimates.map(v=>v.at))>nowAt+DELIVERY_MAX_MINUTES)){
      // Player priority call-in pool: a rider at the cafe on a meal break or
      // just off shift can still beat a far on-shift rider. Duty lock keeps
      // them on the job once assigned; health/vehicle/needs stay hard gates.
      const callIn=this.roster().couriers.filter(a=>!fit.includes(a)&&!this.recovering(a)&&!a.urgentNeed
        &&a.needs.health>=20&&a.needs.energy>=15&&a.needs.hunger>=15&&a.jailUntil<=nowAt&&a.hospitalUntil<=nowAt
        &&(()=>{const v=assignedCompanyVehicle(this.state,a);return !!v&&v.health>=5&&v.fuel>0&&(!v.driver||v.driver===a.id);})()
        &&this.state.foodOrders!.filter(o=>activeOrder(o)&&o.courierId===a.id).length<DELIVERY_BATCH_MAX);
      estimates=[...estimates,...callIn.map(a=>estimateFor(a,this.diningFor(a.id)?6:10))].filter(v=>Number.isFinite(v.at));
    }
    const predicted=estimates.length?Math.min(...estimates.map(v=>v.at)):Infinity;
    const next=nextShift(customer,nowAt),restAt=npcRestWindow(customer,nowAt)?nowAt:npcSleepPeriod(customer,Math.floor(nowAt/1440)).bedtime;
    // A batched round across town routinely takes over two hours for the
    // last stop; a 120-minute address window expired paid orders with the
    // rider already en route. The customer waits at the fixed address
    // (or retargets home<->work), so allow the full meal window.
    const availableUntil=zone===customer.workplace&&customer.workplace?shiftAt(customer,nowAt)?.end??Math.min(nowAt+240,restAt):Math.min(nowAt+240,next?next.start-40:Infinity,restAt);
    if(!Number.isFinite(quote.fee))return 'The restaurant cannot reach this delivery address. Move to an accessible street or building.';
    const waterQuantity = items.reduce((sum,line)=>sum+this.mealWaterQuantity(customer,menuOf.find(m=>m.id===line.item)!,line.quantity),0);
    const stock = this.state.stock[kitchen] ||= { cash: 30000, water: 150, ingredients: 250 };
    for(const line of items) stock[line.item] ??= 80;
    const foodTotal=items.reduce((sum,line)=>sum+this.price(menuOf.find(m=>m.id===line.item)!)*line.quantity,0);
    const riderTip=[0,10,15,20].includes(tip)?tip:0;const total=foodTotal+waterQuantity*this.waterPrice()+quote.fee+riderTip;
    const soldOut=items.find(line=>(stock[line.item]||0)<line.quantity);
    if (soldOut) return `${menuOf.find(m=>m.id===soldOut.item)!.name} has sold out or does not have enough portions.`;
    if (stock.water < waterQuantity) return 'Water bottles have sold out for now. Try again after the restaurant restocks.';
    // Players pay cash first, then bank/UPI (like taxi); NPCs keep cash/joint funds.
    const funds=npc?customer.cash:Math.max(0,customer.cash)+Math.max(0,customer.bank);
    if (funds < total) return `You need ₹${total} including ₹${quote.fee} delivery (${quote.distance} street steps) — cash ya bank/UPI dono mila kar bhi kam hai.`;
    if (!(customer.id in this.state.players) && total > this.mealAllowance(customer,mealSlot ?? this.mealSlot())) return 'This delivery is outside today’s food budget. Choose a cheaper meal or eat at home.';
    // Admission is capped at one full clubbed batch (4) of outstanding NPC
    // orders per fit scheduled rider, so peak demand falls back to
    // home/packed food instead of queueing meals that cannot arrive
    // inside their address window / the 90-minute delivery ceiling.
    // Never accept a paid NPC order whose own predicted arrival is
    // already close to the 90-minute hard cap: prediction is optimistic
    // (parking, handoffs and batch stops add real minutes), so those
    // orders were accepted, charged, and then cancelled at the cap
    // instead of the resident eating a fallback meal in the window.
    if(npc&&(!fit.length||queued>=fit.length*DELIVERY_BATCH_MAX||predicted>=availableUntil||predicted>nowAt+75))return 'No feasible delivery capacity; use a home meal or packed food.';
    // Player feasibility, like NPC admission: never accept+charge an order
    // that cannot land inside the 90-minute cap and then cancel/refund it.
    if(!npc&&predicted>nowAt+DELIVERY_MAX_MINUTES)return 'Abhi koi rider 90 minute ke andar delivery nahi kar payega, isliye order nahi liya — koi charge nahi hua. Thodi der baad phir try karo.';
    for(const line of items)stock[line.item]-=line.quantity;
    stock.water -= waterQuantity;
    const description=items.map(line=>`${menuOf.find(m=>m.id===line.item)!.name}${line.quantity>1?` ×${line.quantity}`:''}`).join(', ');
    const paidCash=npc?total:Math.min(Math.max(0,customer.cash),total), paidBank=total-paidCash;
    if(paidCash)this.hooks.transaction(customer, -paidCash, `Restaurant delivery order: ${description}${waterQuantity ? ` + ${waterQuantity} water bottle${waterQuantity > 1 ? 's' : ''}` : ''}`,undefined,kitchen);
    if(paidBank){customer.bank-=paidBank;this.state.ledger.push({at:nowAt,actor:customer.id,amount:-paidBank,reason:`Restaurant delivery order (bank/UPI): ${description}`});
      // Bank/UPI share is still kitchen revenue: till + tax base, no thin air.
      this.state.businessRevenue??={};const revKey=Math.floor(nowAt/1440)+':'+kitchen;
      this.state.businessRevenue[revKey]=(this.state.businessRevenue[revKey]||0)+paidBank;stock.cash=(stock.cash||0)+paidBank;}
    this.recordFoodSpend(customer,total);
    const now = this.state.minutes;
    this.state.foodOrders!.push({ id: `meal-${Date.now().toString(36)}-${(++sequence).toString(36)}`, customerId: customer.id, playerId: customer.id, item:primary.item,
      quantity:primary.quantity,kitchenId:kitchen,...(typeof item==='string'?{}:{items}),waterQuantity:waterQuantity || undefined,total,tip:riderTip||undefined,tipAmount:riderTip||undefined,deliveryFee:quote.fee,
      deliveryDistance:quote.distance,paidCash,paidBank:paidBank||undefined,status: 'queued',createdAt: now,updatedAt: now,expiresAt: npc?availableUntil:now + DELIVERY_MAX_MINUTES,mealSlot,eta:predicted,...(npc?{address:{kind:zone===customer.home?'home' as const:'work' as const,zone,point:standAt(zone,customer.zone===zone?{x:customer.x,y:customer.y}:(building(zone)?.interior.spawn||{x:customer.x,y:customer.y}),this.hooks.props(zone)),availableUntil,...(customer.zone!==zone?{orderedAway:true}:{})}}:{}) });
    if(npc&&customer.zone!==zone)this.hooks.goal(customer,zone,building(zone)!.interior.spawn,'Going home for a restaurant meal delivery');
    const pending = this.state.foodOrders!.filter(activeOrder), history = this.state.foodOrders!.filter(o=>!activeOrder(o) && now-o.updatedAt<1440).slice(-120);
    this.state.foodOrders = [...history,...pending];
    return `Order placed at ${foodVenue(kitchen)?.name||'Aangan'}: ${description}${waterQuantity ? ` + ${waterQuantity} water bottle${waterQuantity > 1 ? 's' : ''}` : ''}. A restaurant rider will bring it to you in ~${Math.max(1,Math.ceil(predicted-now))} min. ₹${total} paid${paidBank?` (₹${paidCash} cash + ₹${paidBank} bank/UPI)`:''}, including ₹${quote.fee} delivery (${quote.distance} street steps).`;
  }
  private cancel(order: FoodOrder, reason: string) {
    if(order.status==='cancelled'||order.status==='delivered'||order.refundedAt!==undefined)return;
    order.refundedAt=this.state.minutes;
    const customer = this.actor(order.customerId), courier = this.actor(order.courierId || '');
    if (customer) { const refundCash=order.paidCash??order.total, refundBank=order.paidBank??0;
      if(refundCash)this.hooks.transaction(customer, refundCash, 'Restaurant delivery refund');
      if(refundBank){customer.bank+=refundBank;this.state.ledger.push({at:this.state.minutes,actor:customer.id,amount:refundBank,reason:'Restaurant delivery refund (bank/UPI)'});}
      this.recordFoodSpend(customer,-order.total,order.createdAt); }
    for(const line of foodOrderLines(order)){const till=this.state.stock[order.kitchenId||RESTAURANT_ID]||this.state.stock[RESTAURANT_ID];till[line.item]=(till[line.item]||0)+line.quantity;}
    if (courier&&!(this.state.foodOrders??[]).some(other=>other.id!==order.id&&other.courierId===courier!.id&&['preparing','delivering'].includes(other.status))) { if (!this.recovering(courier as any)) this.hooks.stop(courier!.id); delete courier!.deliveryTrip; delete courier!.deliveryVehicleId; this.returnScooter(courier!); }
    this.setFoodStatus(order,'cancelled'); order.updatedAt = this.state.minutes;
    this.hooks.say(order.customerId, reason + ' Your order was refunded.');
    if (customer && order.mealSlot !== undefined) customer.lastMeal = Math.max(customer.lastMeal ?? -1, order.mealSlot);
    this.fallbackMeal(customer);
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
      // Returned to dispatch also when the scooter had to stop roadside
      // near the restaurant (full bays) and the rider walked in: the batch
      // must not stall on a fetch/return ping-pong.
      const cafeDoor=building(RESTAURANT_ID)?.door;
      if(actor.zone===RESTAURANT_ID&&!actor.vehicle&&!vehicle.driver&&(vehicle.parking?.buildingId===RESTAURANT_ID||!!cafeDoor&&vehicle.zone==='town'&&distance(vehicle,cafeDoor)<=16)){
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
  /** Idle on-shift staff wait at a fixed service station (waiters/baristas
   * by the collection counter)
   * instead of wandering the dining room between orders. */
  private tickIdleStaff() {
    const staff = this.roster().staff;
    staff.forEach((actor, index) => {
      if (actor.zone !== RESTAURANT_ID || !this.healthy(actor) || this.recovering(actor)
        || !this.hooks.activeShift(actor) || this.manages(actor.id) || actor.urgentNeed) return;
      // Chefs hold their stove and riders their pickup via the generic
      // workplace routine; stationing them here blocked delivery routes.
      if (actor.job !== 'Restaurant server' && actor.job !== 'Barista') return;
      const pickup = this.pickup();
      const slot = index % 4;
      // Station in the north aisle gap between the first tables, never on
      // the seat row (pickup.y + .4 is exactly the north chairs) where idle
      // staff blocked serving waiters and sat on diners.
      const point = standAt(RESTAURANT_ID, { x: pickup.x + 2.2 + slot * .9, y: pickup.y - .2 }, this.hooks.props(RESTAURANT_ID));
      const activity = actor.job === 'Barista' ? 'Preparing coffee orders' : 'Waiting to serve tables';
      if (distance(actor, point) <= .6) { this.hooks.stop(actor.id); actor.activity = activity; }
      else this.hooks.goal(actor, RESTAURANT_ID, point, activity);
    });
  }
  pingRider(customer:Actor):string{
    const order=(this.state.foodOrders||[]).find(o=>o.customerId===customer.id&&activeOrder(o));
    if(!order)return 'No active food order to ping.';
    if(order.pingedAt!==undefined&&this.state.minutes-order.pingedAt<5)return 'Rider ko abhi ping kiya tha — thoda ruko.';
    // Ping notifies and waives the remaining club wait at departure (a real
    // speed-up); it must never fake-reduce the ETA by subtracting minutes.
    order.pingedAt=this.state.minutes;
    const rider=order.courierId?this.actor(order.courierId):undefined;
    if(rider)this.hooks.say(rider.id,`Ping mila ${customer.name.split(' ')[0]}! Bas aa raha hoon 🛵`);
    const etaText=order.eta&&order.eta>this.state.minutes?` ETA ~${Math.ceil(order.eta-this.state.minutes)} min (real time).`:'';
    return rider?`${rider.name.split(' ')[0]} ko ping bhej diya.${etaText}`:`Kitchen ko ping bhej diya.${etaText}`;
  }
  private creditTipTreasury(amount:number){
    if(amount<=0)return;
    const day=Math.floor(this.state.minutes/1440);
    this.state.businessRevenue??={};
    const key=day+':cafe';this.state.businessRevenue[key]=(this.state.businessRevenue[key]||0)+amount;
    const stock=this.state.stock?.cafe;if(stock)stock.cash=(stock.cash||0)+amount;
    this.state.ledger.push({at:this.state.minutes,actor:'cafe',amount,reason:'Restaurant treasury tip share (5%)'});
  }
  tipRider(customer:Actor,amount=15):string{
    const order=[...(this.state.foodOrders||[])].reverse().find(o=>o.customerId===customer.id&&o.courierId&&o.status!=='cancelled');
    const rider=order?.courierId?this.actor(order.courierId):undefined;
    if(!order||!rider)return 'Tip ke liye rider assign hona chahiye.';
    if((order.tipAmount??order.tip??0)>0)return `Is order par tip already diya hai (₹${order.tipAmount??order.tip}). Duplicate tip nahi lagega.`;
    if(![10,15,20,50].includes(amount))return 'Choose a ₹10, ₹15, ₹20 or ₹50 tip.';
    if(customer.cash+customer.bank<amount)return `Tip ke liye ₹${amount} chahiye.`;
    const fromCash=Math.min(customer.cash,amount);customer.bank-=amount-fromCash;
    this.hooks.transaction(customer,-fromCash,`Food rider tip for ${rider.name}`);
    order.tipAmount=(order.tipAmount??order.tip??0)+amount;order.tip=order.tipAmount;
    const split=tipSplit(amount);
    this.hooks.transaction(rider,split.rider,'Customer food delivery tip (95% rider share)','tip');
    this.creditTipTreasury(split.treasury);
    const rel=rider.relationships[customer.id]??={trust:30,affection:20,attraction:0,status:'acquaintance',memories:[]};
    rel.affection=Math.min(100,rel.affection+3);rel.trust=Math.min(100,rel.trust+2);
    this.hooks.say(rider.id,`Dhanyavaad ${customer.name.split(' ')[0]}! ₹${amount} tip mil gaya 🙏`);
    return `${rider.name.split(' ')[0]} ko ₹${amount} tip bhej diya.`;
  }
  rateOrder(customer:Actor,stars:number):string{
    const order=[...(this.state.foodOrders||[])].reverse().find(o=>o.customerId===customer.id&&o.status==='delivered'&&!o.rating);
    if(!order)return 'Rate karne ke liye delivered order nahi hai.';
    if(!Number.isInteger(stars)||stars<1||stars>5)return '1 se 5 star choose karo.';
    order.rating=stars;order.ratedAt=this.state.minutes;
    const rider=order.courierId?this.actor(order.courierId):undefined;
    if(rider&&stars>=4){const rel=rider.relationships[customer.id]??={trust:30,affection:20,attraction:0,status:'acquaintance',memories:[]};rel.affection=Math.min(100,rel.affection+2);}
    return `Aangan ko ${stars}★ rating di. Dhanyavaad!`;
  }

  tick(gameMinutes: number) {
    const now = this.state.minutes, day = Math.floor(now / 1440);
    if (day > this.state.restaurantSupplyDay!) {
      // Daily kitchen supply scales with population (70/dish/day starved
      // a 450 town by day 2) and is paid wholesale from the cafe till;
      // any shortfall is supplier credit on the books, never thin air.
      const pop = Object.keys(this.state.npcs).length;
      const stock = this.state.stock[RESTAURANT_ID];
      let bill = 0;
      for (const item of FOOD_MENU) {
        const supply = item.id === 'water' ? Math.max(70,pop * 3) : Math.max(70, Math.round(pop * 0.35));
        const before = stock[item.id] || 0;
        stock[item.id] = Math.min(Math.max(240,supply * 2), before + supply);
        bill += (stock[item.id] - before) * Math.max(1, Math.ceil(item.price / 2));
      }
      const paid = Math.min(Math.max(0, stock.cash || 0), bill + (stock.supplyDebt || 0));
      stock.cash = (stock.cash || 0) - paid;
      stock.supplyDebt = bill + (stock.supplyDebt || 0) - paid;
      if (bill > 0) this.state.ledger.push({ at: now, actor: RESTAURANT_ID, amount: -bill, reason: 'Restaurant daily kitchen supply (wholesale)' });
      this.state.restaurantSupplyDay = day;
    }
    this.tickDining(gameMinutes);
    this.tickIdleStaff();
    this.tickScooterReturns();
    this.stageIdleRiders();
    const activeFood=this.activeOrders().food;
    // Assign a rider immediately so tracking/prep/fetching start at once;
    // clubbing happens at departure: later orders join the same rider's
    // preparing batch (up to 4) and the batch only leaves once the
    // clubbing window closes or the batch is full.
    for (const order of [...activeFood].sort((a,b)=>Number(b.customerId in this.state.players)-Number(a.customerId in this.state.players)||a.createdAt-b.createdAt)) {
      if (!activeOrder(order)) continue;
      if (order.courierId && order.courierId in this.state.players) continue; // player gig rider delivers manually
      const customer = this.actor(order.customerId);
      if (!customer) { this.cancel(order, 'The recipient is unavailable.'); continue; }
      if(order.address&&(customer.zone!==order.address.zone||now>order.address.availableUntil||npcNeedsRecovery(customer)||npcRestWindow(customer,now)||customer.jailUntil>now||customer.hospitalUntil>now)){
        // Retarget to the customer's other fixed address (home<->work) instead
        // of cancelling a paid order just because they commuted. Only a real
        // move counts: expiry at the same address must cancel, otherwise
        // retargeting there extends expiresAt forever and never refunds.
        const altZone=customer.zone===customer.home?customer.home:customer.zone===customer.workplace?customer.workplace:undefined;
        if(altZone&&altZone!==order.address.zone&&customer.jailUntil<=now&&customer.hospitalUntil<=now){
          const duty=altZone===customer.workplace?shiftAt(customer,now):undefined;
          order.address={kind:altZone===customer.home?'home':'work',zone:altZone,point:standAt(altZone,{x:customer.x,y:customer.y},this.hooks.props(altZone)),availableUntil:duty?duty.end:now+240};
          order.expiresAt=Math.max(order.expiresAt,order.address.availableUntil);delete order.routedAt;
        }else if(order.status==='delivering'&&order.courierId&&this.actor(order.courierId)?.zone===customer.zone
          &&distance(this.actor(order.courierId)!,customer)<=4){
          // Rider is physically beside the customer: fall through to the
          // handoff below instead of cancelling/pausing on expiry.
        }else if(customer.jailUntil<=now&&customer.hospitalUntil<=now&&now-order.createdAt<300
          &&(customer.zone===order.address.zone
            ||(order.status!=='queued'||order.address.orderedAway)
              &&(customer.targetZone===customer.home
                ||!!customer.workplace&&customer.targetZone===customer.workplace||!!customer.urgentNeed))){
          // Customer is still physically at the address (even past the
          // nominal window / shift end), or travelling to it with the
          // rider already dispatched (or having ordered from another
          // building and heading home): extend the window and fall
          // through so dispatch and the handoff keep progressing instead
          // of refunding a paid meal with the rider en route. A merely
          // queued order whose customer abandons the address for the
          // street is cancelled and refunded below instead. The age cap
          // stops a stale order living forever.
          order.expiresAt+=gameMinutes;order.address.availableUntil+=gameMinutes;
        }else{this.cancel(order,'The fixed delivery address is no longer available.');continue;}
      }
      if(order.address?.kind==='home'&&customer.zone===order.address.zone){
        // The customer must physically meet the rider at the delivery
        // point. Freezing them wherever they stood left the rider waiting
        // at the address point, out of handoff range, until expiry.
        if(distance(customer,order.address.point)>1.2)this.hooks.goal(customer,customer.zone,order.address.point,'Waiting at home for meal delivery');
        else{this.hooks.stop(customer.id);delete customer.target;delete customer.targetZone;customer.activity='Waiting at home for meal delivery';}
      }
      if (customer.id in this.state.players && customer.online === false) { order.expiresAt += gameMinutes; continue; }
      if(customer.id in this.state.npcs&&npcNeedKind(customer)==='food'
        &&(customer.needs.hunger<5||now-order.createdAt>DELIVERY_MAX_MINUTES+15)) {
        this.cancel(order,'The recipient needs an immediate meal instead of waiting for delivery.');continue;
      }
      let courier: Actor | undefined = this.actor(order.courierId || '');
      if (this.recovering(courier as any)) {
        // No rider detour home on a player order: hand it to another rider
        // instead of pausing the clock while this one recovers, when one exists.
        const alternative=order.status==='preparing'&&customer.id in this.state.players&&this.roster().couriers.some(a=>a.id!==courier!.id&&!this.recovering(a)&&!a.urgentNeed&&a.needs.health>=20&&a.jailUntil<=now&&a.hospitalUntil<=now
          &&!activeFood.some(o=>o.courierId===a.id&&o.status==='delivering'));
        if(!alternative){order.expiresAt += gameMinutes; continue;}
        delete courier!.deliveryTrip; delete courier!.deliveryVehicleId; delete order.courierId; this.setFoodStatus(order,'queued'); courier=undefined;
      }
      // A rider who has physically reached the customer must hand over, even
      // if the long expiry passed while parking beside them. Cancelling here
      // refunded orders while the rider stood next to the player.
      const riderBesideCustomer = !!courier && order.status === 'delivering'
        && courier.zone === customer.zone && distance(courier, customer) <= 4;
      // Hard cap: no order may sit 2-3 hours. At created+90 it is either
      // about to be handed over or cancelled with a full refund.
      const nearHandoff=order.status==='delivering'&&!!courier&&courier.zone===customer.zone&&distance(courier,customer)<=24;
      if (now > order.createdAt + DELIVERY_MAX_MINUTES && !riderBesideCustomer && !nearHandoff) { this.cancel(order, '90 minute se zyada ho gaya, order cancel kar diya.'); continue; }
      if (now > order.expiresAt && !riderBesideCustomer && !nearHandoff) { this.cancel(order, 'The rider could not reach you.'); continue; }
      if (courier && (courier.needs.health < 20 || courier.hospitalUntil > now || courier.jailUntil > now)) {
        this.hooks.stop(courier!.id); delete courier!.deliveryTrip; delete courier!.deliveryVehicleId;this.returnScooter(courier!);delete order.courierId; this.setFoodStatus(order,'queued'); courier = undefined;
      }
      if (!courier) {
        const batchLoad=new Map<string,typeof activeFood>();
        for(const other of activeFood)if(other.id!==order.id&&other.courierId&&['preparing','delivering'].includes(other.status)){const load=batchLoad.get(other.courierId)||[];load.push(other);batchLoad.set(other.courierId,load);}
        const travel=deliveryTravelMinutes(order.deliveryDistance||30);
        const isPlayer=customer.id in this.state.players;
        const clubLeft=Math.max(0,order.createdAt+(isPlayer?DELIVERY_PREP_MINUTES:DELIVERY_CLUB_MINUTES)-now);
        const score=(a:Actor,penalty=0)=>{
          const load=batchLoad.get(a.id)||[];
          // Predicted real completion: collection + club/prep wait + travel.
          // A busy rider only wins by actually finishing sooner — the old
          // sort preferred any loaded rider, so player orders clubbed onto
          // a far-away batch and sat queued/preparing for hours.
          const batchWait=load.length?Math.max(...load.map(o=>Math.max(0,(o.eta||now+30)-now))):0;
          const collect=load.length&&load.every(o=>o.status==='preparing')?Math.max(clubLeft,Math.min(this.collectionMinutes(a),clubLeft+10)):Math.max(clubLeft,this.collectionMinutes(a));
          // Club by geography, not just arrival order: a batch whose
          // stops are scattered across the 240-tile town cannot finish
          // inside the 90-minute cap, however early it departs. Charge
          // the detour from the batch's nearest stop to this customer.
          const stopOf=(o:FoodOrder)=>building(o.address?.zone||this.actor(o.customerId)?.zone||'')?.door;
          const here=stopOf(order);
          const detour=load.length&&here?Math.min(...load.map(o=>{const stop=stopOf(o);return stop?distance(stop,here)/DELIVERY_REAL_STEPS_PER_MINUTE:0;})):0;
          // Clubbing bonus: joining a preparing batch wins ties/near-ties
          // (3-4 orders, one route) but never beats a rider who would
          // finish >12 min sooner.
          return {a,eta:now+penalty+Math.max(collect,batchWait)+travel+detour-(load.length?12:0),load:load.length};
        };
        const usable=(a:Actor)=>{const v=assignedCompanyVehicle(this.state,a);return a.needs.health>=20&&a.jailUntil<=now&&a.hospitalUntil<=now&&!!v&&v.health>=5&&v.fuel>0&&(!v.driver||v.driver===a.id);};
        let candidates=this.roster().couriers
          .filter(a=>this.fitCourier(a)&&(!this.manages(a.id)||a.activity==='Waiting at Aangan delivery bay'&&!(batchLoad.get(a.id)?.length)||((batchLoad.get(a.id)?.length||0)<DELIVERY_BATCH_MAX&&batchLoad.get(a.id)?.every(o=>o.status==='preparing'))))
          .map(score).filter(c=>Number.isFinite(c.eta)&&(!order.address||c.eta<order.address.availableUntil+30))
          .sort((a,b)=>a.eta-b.eta);
        if(isPlayer){
          // Player priority pool: a rider eating at Aangan or just off shift
          // at the cafe beats an on-shift rider still walking in from home.
          // Penalty keeps on-shift idle riders preferred on near-ties.
          const extra=this.roster().couriers.filter(a=>!candidates.some(c=>c.a.id===a.id)&&usable(a)&&!this.recovering(a)&&!a.urgentNeed
            &&a.needs.energy>=15&&a.needs.hunger>=15&&!(batchLoad.get(a.id)?.some(o=>o.status==='delivering'))&&(batchLoad.get(a.id)?.length||0)<DELIVERY_BATCH_MAX)
            .map(a=>score(a,this.diningFor(a.id)?6:this.hooks.activeShift(a)?0:10)).filter(c=>Number.isFinite(c.eta));
          candidates=[...candidates,...extra].sort((a,b)=>a.eta-b.eta);
        }
        if(!candidates.length){
          // Call-in fallback: an order must never sit rider-less. Relax
          // shift/needs/batch gates (duty lock keeps the rider on the job);
          // only health/jail/hospital/vehicle stay hard.
          candidates=this.roster().couriers.filter(a=>usable(a)&&!(batchLoad.get(a.id)?.some(o=>o.status==='delivering'))&&(batchLoad.get(a.id)?.length||0)<DELIVERY_BATCH_MAX)
            .map(a=>score(a)).filter(c=>Number.isFinite(c.eta)).sort((a,b)=>a.eta-b.eta);
        }
        courier=candidates[0]?.a;
        if (!courier) continue;
        const ownDining=this.diningFor(courier.id); if(ownDining)this.finishDining(ownDining,'cancelled');
        order.eta=candidates[0].eta;
        order.courierId = courier!.id; this.setFoodStatus(order,'preparing'); order.updatedAt = now;
      }
      // Reassign a preparing order whose rider is still far from pickup
      // when a staged rider is already at Aangan — collection travel was
      // eating 30+ minutes while idle riders waited at the bay.
      if(order.status==='preparing'&&courier&&courier.zone!==RESTAURANT_ID&&now-order.createdAt>=5&&this.collectionMinutes(courier)>12){
        const isPlayer=customer.id in this.state.players;
        const staged=this.roster().couriers.find(a=>a.id!==courier!.id&&a.zone===RESTAURANT_ID&&!this.recovering(a)&&!a.urgentNeed
          &&(this.fitCourier(a)||isPlayer&&a.needs.health>=20&&a.needs.energy>=15&&a.needs.hunger>=15&&a.jailUntil<=now&&a.hospitalUntil<=now)
          &&!activeFood.some(o=>o.courierId===a.id&&['preparing','delivering'].includes(o.status)));
        if(staged){const ownDining=this.diningFor(staged.id);if(ownDining)this.finishDining(ownDining,'cancelled');
          delete courier.deliveryTrip;delete courier.deliveryVehicleId;order.courierId=staged.id;courier=staged;
          order.eta=now+Math.max(4,order.createdAt+DELIVERY_PREP_MINUTES-now)+deliveryTravelMinutes(order.deliveryDistance||30);}
      }
      const batchMates=activeFood.filter(other=>other.courierId===order.courierId&&['preparing','delivering'].includes(other.status));
      // Player order is the batch lead / first stop; NPC mates ride along
      // after it instead of the player waiting behind a far NPC stop.
      const leadRank=(o:FoodOrder)=>o.customerId in this.state.players?0:1;
      const batchLead=[...batchMates].sort((a,b)=>leadRank(a)-leadRank(b)||(order.status==='delivering'?(a.eta??a.createdAt)-(b.eta??b.createdAt):a.createdAt-b.createdAt)||a.createdAt-b.createdAt||a.id.localeCompare(b.id))[0]===order;
      // Delivery watchdog (NPC orders): a rider stuck in 450-town traffic
      // or a door queue must not age a paid order into the 90-minute
      // cancel. Preparing >25 min phase-throughs the collect leg to the
      // pickup; delivering far/>35 min finishes the far leg abstractly at
      // the real quoted pace, arriving inside the cap for the handoff.
      if (batchLead && customer.id in this.state.npcs && order.status === 'preparing'
        && now - order.createdAt > 25 && courier.zone !== RESTAURANT_ID) {
        const vehicle = assignedCompanyVehicle(this.state,courier);
        if (vehicle && vehicle.zone === 'town' && (!vehicle.driver || vehicle.driver === courier.id)) {
          const door = building(RESTAURANT_ID)!.door;
          vehicle.x = door.x; vehicle.y = door.y; delete vehicle.driver; delete vehicle.parkingTarget;
          rememberParkedVehicle(this.state, vehicle);
        }
        delete courier.vehicle; delete courier.deliveryReturn;
        courier.zone = RESTAURANT_ID; Object.assign(courier, this.pickup());
        courier.activity = 'Collecting a restaurant meal delivery';
      }
      if (batchLead && customer.id in this.state.npcs && order.status === 'delivering') {
        const door = building(customer.zone)?.door;
        const riderTown = courier.zone === 'town' ? courier : building(courier.zone)?.door;
        const far = door && riderTown ? distance(riderTown, door) : 0;
        const abstractUntil = (order as any).abstractUntil as number | undefined;
        if (abstractUntil === undefined && ((now - order.createdAt > 35 && far > 20) || far > 60)) {
          (order as any).abstractUntil = Math.min(order.createdAt + DELIVERY_MAX_MINUTES - 2,
            now + Math.ceil(far / DELIVERY_REAL_STEPS_PER_MINUTE) + 2);
          order.eta = (order as any).abstractUntil;
        } else if (abstractUntil !== undefined && now < abstractUntil) {
          courier.activity = 'Delivering a restaurant meal';
          continue;
        } else if (abstractUntil !== undefined && door) {
          delete (order as any).abstractUntil;
          const vehicle = assignedCompanyVehicle(this.state,courier);
          courier.zone = 'town'; courier.x = door.x; courier.y = door.y;
          if (vehicle && vehicle.zone === 'town' && (!vehicle.driver || vehicle.driver === courier.id)) {
            vehicle.x = door.x; vehicle.y = door.y; vehicle.driver = courier.id;
            vehicle.parkingTarget = { ...door, road: { ...door }, facing: vehicle.facing }; courier.vehicle = vehicle.id;
            courier.deliveryTrip = courier.deliveryTrip || { vehicleId: vehicle.id, distance: far, collectedAt: order.createdAt };
            if ((courier.deliveryTrip.distance || 0) < 2) courier.deliveryTrip.distance = far;
          }
        }
      }
      if (order.status === 'preparing') {
        // A rider returning their scooter finishes that first — unless the
        // order is ageing, then collection wins over the return.
        if (courier.deliveryReturn&&now-order.createdAt<25) continue;
        if (courier.deliveryReturn) delete courier.deliveryReturn;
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
        const prepReadyAt=(o:FoodOrder)=>o.createdAt+(o.customerId in this.state.players?DELIVERY_PREP_MINUTES:DELIVERY_NPC_PREP_MINUTES);
        // Clubbing waits for mates only while unassigned orders are
        // actually waiting to join a batch; with an empty queue the
        // full club window just ages paid food toward the 90-minute cap.
        const clubWaiting=activeFood.some(o=>!o.courierId&&activeOrder(o));
        const clubUntil=batchMates.length>=DELIVERY_BATCH_MAX||!clubWaiting?0:Math.min(...batchMates.map(o=>o.createdAt))
          +(batchMates.some(o=>o.customerId in this.state.players||o.pingedAt!==undefined)?DELIVERY_PREP_MINUTES:DELIVERY_CLUB_MINUTES);
        // Depart-by: clubbing/prep/vendor waits may never push delivery
        // past the 90-minute cap. Past depart-by, leave with what is ready.
        const departBy=Math.min(...batchMates.map(o=>o.createdAt+DELIVERY_MAX_MINUTES-deliveryTravelMinutes(o.deliveryDistance||30)-5));
        const urgent=now>=departBy;
        if (courier.zone !== RESTAURANT_ID || distance(courier, pickup) > 1.5 || (!urgent&&(!this.vendor() || batchMates.some(o=>now<prepReadyAt(o)) || now<clubUntil))) { if(courier.zone===RESTAURANT_ID&&distance(courier,pickup)<=1.5)courier.activity='Waiting at Aangan delivery bay'; continue; }
        if ((batchLead||!courier.deliveryTrip)&&beginDeliveryTrip(this.state,courier)) continue;
        this.setFoodStatus(order,'delivering'); order.updatedAt = now;
        if(batchLead){const cafeDoor=building(RESTAURANT_ID)!.door;const stopPoint=(o:FoodOrder)=>{const c=this.actor(o.customerId);return building(o.address?.zone||o.destinationZone||c?.zone||'')?.door||o.destination||(c?{x:c.x,y:c.y}:cafeDoor);};
          let prev:Point=cafeDoor,cumulative=0;
          for(const stop of [...batchMates].sort((a,b)=>leadRank(a)-leadRank(b)||distance(cafeDoor,stopPoint(a))-distance(cafeDoor,stopPoint(b))||a.createdAt-b.createdAt)){
            cumulative+=deliveryTravelMinutes(distance(prev,stopPoint(stop)));
            stop.eta=now+Math.max(2,cumulative);prev=stopPoint(stop);}}
        delete order.routedAt;
        // Batched mates were collected in the same pickup: they ride along
        // as delivering orders. Leaving them 'preparing' made each mate run
        // its own fetch/collect route and hijack the courier mid-handoff.
        if(batchLead)for(const mate of activeFood)if(mate!==order&&mate.courierId===courier.id&&mate.status==='preparing'){this.setFoodStatus(mate,'delivering');mate.updatedAt=now;delete mate.routedAt;}
      }
      if (order.status === 'delivering') {
        // A walking recipient pauses for the rider to park and hand over the meal.
        // A moving patrol otherwise keeps changing the destination during every manoeuvre.
        if (batchLead && customer.id in this.state.npcs && !customer.vehicle && courier.zone === customer.zone
          && !this.state.incidents.some(i => !['resolved','treated','extinguished','complete'].includes(i.status)
            && (i.responderId === customer.id || i.actorId === customer.id || i.suspectId === customer.id))) {
          this.hooks.stop(customer.id);delete customer.target;delete customer.targetZone;
          if(order.address?.kind==='work'&&distance(customer,order.address.point)>1.2)this.hooks.goal(customer,customer.zone,order.address.point,'Meeting the meal delivery rider');
          else customer.activity='Waiting for a food handoff';
          customer.diningUntil = now + 2;
        }
        // Talk range is 2.5 and a parked rider often stops a little farther
        // away, sometimes still mounted or behind a signpost. Physical
        // presence beside the customer is the handoff proof: park/dismount
        // and hand over instead of idling until the order expires.
        // A customer standing beside the parked scooter must not receive the
        // meal from a rider who merely walked past on the way to collect it:
        // the assigned scooter must actually have been driven first.
        const drivenTrip=!courier.deliveryTrip||(courier.deliveryTrip.distance||0)>=2;
        const mountedVehicle=courier.vehicle?this.state.vehicles.find(v=>v.id===courier.vehicle):undefined;
        const parkedForHandoff=!mountedVehicle||!isRoadPoint(mountedVehicle)||!!mountedVehicle.parkingTarget&&distance(mountedVehicle,mountedVehicle.parkingTarget)<.8;
        const doorwayHandoff=drivenTrip&&courier.zone==='town'&&customer.zone!=='town'&&!!building(customer.zone)&&distance(courier,building(customer.zone)!.door)<=4;
        if (drivenTrip && parkedForHandoff && (courier.zone === customer.zone && distance(courier, customer) <= 4 || doorwayHandoff)) {
          if (courier.vehicle) {
            const vehicle = this.state.vehicles.find(item => item.id === courier!.vehicle);
            if (vehicle && vehicle.driver === courier.id) { delete vehicle.driver; delete vehicle.parkingTarget; if (vehicle.zone === 'town') rememberParkedVehicle(this.state, vehicle); }
            delete courier.vehicle;
          }
          for(const line of foodOrderLines(order))customer.inventory[line.item]=(customer.inventory[line.item]||0)+line.quantity;
          this.setFoodStatus(order,'delivered'); order.updatedAt = now; order.eta = now;
        const batchRemaining=activeFood.some(other=>other.id!==order.id&&other.courierId===courier!.id&&['preparing','delivering'].includes(other.status)); if(!batchRemaining){this.hooks.stop(courier!.id); delete courier!.deliveryTrip; delete courier!.deliveryVehicleId;} const tipPart=tipSplit(order.tip||0);this.hooks.transaction(courier, 7+tipPart.rider, order.tip?'Restaurant delivery completed + customer tip (95% rider share)':'Restaurant delivery completed', 'tip');this.creditTipTreasury(tipPart.treasury); if(!batchRemaining)this.returnScooter(courier!);
          if (customer.id in this.state.npcs) {
            for(const line of foodOrderLines(order))for(let portion=0;portion<line.quantity;portion++)this.hooks.eat(customer,line.item);
            if (order.mealSlot !== undefined) customer.lastMeal = order.mealSlot;
            customer.diningUntil = now + 8;
          }
          this.hooks.say(customer.id, `${foodOrderLines(order).map(line=>`${FOOD_MENU.find(m=>m.id===line.item)?.name||line.item}${line.quantity>1?` ×${line.quantity}`:''}`).join(', ')} delivered! Bag (I) kholo aur Eat dabao — khana wahi hai.`);
        } else if (!batchLead) { /* Batched order rides along; lead order drives courier. */ } else if (order.routedAt === undefined || now - order.routedAt >= 4 || order.destinationZone !== customer.zone
          || (courier.zone === customer.zone && (!order.destination || distance(order.destination, customer) > 1))) {
          // Inside the customer's building, walk to the customer, not the
          // static address point: that point can be unreachable behind a
          // counter, leaving rider and customer frozen apart for hours.
          order.destinationZone = order.address?.zone||customer.zone;
          order.destination = courier.zone===customer.zone ? { x: customer.x, y: customer.y } : order.address?.point||{ x: customer.x, y: customer.y };
          order.routedAt = now;
          this.hooks.goal(courier, order.destinationZone, order.destination, 'Delivering a restaurant meal');
        }
      }
    }
  }
}

export function mealChoice(id:string,day:number){let h=0;for(const c of id)h=(h*31+c.charCodeAt(0))%100;return (h+day)%100<60?'dine':'delivery'}
export const DELIVERY_BATCH_MIN=3;
export const DELIVERY_BATCH_MAX=4;
export const DELIVERY_BATCH_WINDOWS = [{ start: 540, end: 780 }, { start: 1020, end: 1260 }] as const;
export function isDeliveryBatchWindow(now: number) { const minute = ((now % 1440) + 1440) % 1440; return DELIVERY_BATCH_WINDOWS.some(window => minute >= window.start && minute < window.end); }export const DELIVERY_BATCH_MAX_WAIT=DELIVERY_CLUB_MINUTES;export function shouldDispatchDelivery(n:number,w:number){return n>=DELIVERY_BATCH_MIN||w>=DELIVERY_BATCH_MAX_WAIT}
export function canSeatDiner(s:number,c:number){return s<c}
