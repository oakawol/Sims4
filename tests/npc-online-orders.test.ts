import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { breakfastDeliveryResidents, FOOD_MENU, mealDeliveryResidents } from '../shared/restaurant';
import { assignedCompanyVehicle } from '../shared/vehicle-economy';
import { chooseParkingSpot } from '../shared/parking';
import { building } from '../shared/world';
import type { FoodOrder } from '../shared/types';

function observerTown() {
  const sim = new Simulation(); sim.addPlayer('observer', 'Observer', 'male');
  sim.state.eventsEnabled = false;
  return sim;
}

describe('NPC restaurant online ordering', () => {
  it('delivers the paid water with the food, restores both needs and never repeats a handoff after reload',()=>{
    let sim=observerTown();sim.state.minutes=800;
    for(const actor of Object.values(sim.state.npcs)){actor.lastMeal=999;actor.following='food-water-test';}
    const id='rahul';let customer=sim.state.npcs[id];Object.assign(customer,{zone:customer.home,x:12,y:14,cash:1000,inventory:{}});
    customer.needs.hunger=40;customer.needs.water=50;
    Object.assign(sim.state.npcs.food_courier,{zone:'cafe',x:6,y:7.8});Object.assign(sim.state.npcs.sunita,{zone:'cafe',x:5,y:5});
    const cash=customer.cash,foodStock=sim.state.stock.cafe.poha,waterStock=sim.state.stock.cafe.water;
    expect((sim as any).restaurant.order(customer,'poha',1,1)).toContain('water bottle');
    const order=sim.state.foodOrders![0],total=25+12+order.deliveryFee!;
    expect(order.total).toBe(total);expect(order.waterQuantity).toBe(1);
    expect(customer.cash).toBe(cash-total);expect(sim.state.stock.cafe.poha).toBe(foodStock-1);expect(sim.state.stock.cafe.water).toBe(waterStock-1);
    const orderId=order.id;sim=new Simulation(JSON.parse(JSON.stringify(sim.state)));customer=sim.state.npcs[id];
    while(sim.state.minutes<1100&&sim.state.foodOrders![0].status!=='delivered')sim.tick(.25);
    expect(sim.state.foodOrders![0].status).toBe('delivered');expect(sim.state.foodOrders![0].id).toBe(orderId);
    expect(customer.inventory.poha).toBe(0);expect(customer.inventory.water).toBe(0);
    expect(customer.needs.hunger).toBeGreaterThan(40);expect(customer.needs.water).toBeGreaterThan(50);
    expect(customer.cash).toBe(cash-total);expect(customer.npcFoodBudget?.spent).toBe(total);
    const paid=sim.state.ledger.filter(row=>row.actor===id&&row.reason.startsWith('Restaurant delivery order:'));
    expect(paid).toHaveLength(1);expect(paid[0].amount).toBe(-total);
    sim=new Simulation(JSON.parse(JSON.stringify(sim.state)));customer=sim.state.npcs[id];sim.tick(1);
    expect(customer.inventory.poha).toBe(0);expect(customer.inventory.water).toBe(0);expect(customer.cash).toBe(cash-total);
    expect(sim.state.stock.cafe.poha).toBe(foodStock-1);expect(sim.state.stock.cafe.water).toBe(waterStock-1);
    expect(sim.state.ledger.filter(row=>row.actor===id&&row.reason.startsWith('Restaurant delivery order:'))).toHaveLength(1);
  }, 180000);
  it('keeps the morning cohort at 25–30% and rotates smaller lunch and dinner groups', () => {
    const sim = observerTown(), state = sim.state;
    expect(breakfastDeliveryResidents(state, 0)).toEqual(mealDeliveryResidents(state, 0));
    const breakfastCount=mealDeliveryResidents(state, 0).length;
    expect(breakfastCount).toBe(Math.round(Object.keys(state.npcs).length*.27));
    expect(breakfastCount / Object.keys(state.npcs).length).toBeGreaterThanOrEqual(.25);
    expect(breakfastCount / Object.keys(state.npcs).length).toBeLessThanOrEqual(.3);
    for (const slot of [1, 2, 4, 5]) {
      const cohort = mealDeliveryResidents(state, slot);
      expect(cohort).toHaveLength(4);
      expect(new Set(cohort).size).toBe(4);
      expect(cohort.every(id => state.npcs[id].workplace !== 'cafe')).toBe(true);
    }
    expect(mealDeliveryResidents(state, 1)).not.toEqual(mealDeliveryResidents(state, 2));
    expect(mealDeliveryResidents(state, 1)).not.toEqual(mealDeliveryResidents(state, 4));
  });

  it('takes affordable breakfast, lunch and dinner orders across three saved days and delivers or refunds every paid meal', () => {
    let sim = observerTown();
    const orders = new Map<string, FoodOrder>(), driving = new Set<string>(), charged = new Set<string>(), refunded = new Set<string>();
    const mealCohorts = Array.from({length:9}, (_, slot) => mealDeliveryResidents(sim.state, slot));
    const expectedOrders = mealCohorts.reduce((count, cohort) => count + cohort.length, 0);
    let reloadedLunch = false, reloadedDinner = false;
    // Stop after three complete meal days; an intentionally skipped unaffordable
    // order must not keep the observer running into a fourth breakfast queue.
    while (sim.state.minutes < 4400) {
      const before = new Map((sim.state.foodOrders || []).map(order => [order.id, order.status]));
      sim.tick(.25);
      for (const order of sim.state.foodOrders || []) {
        if (!orders.has(order.id)) {
          const entry = sim.state.ledger.filter(row => row.actor === order.customerId && row.at === order.createdAt && row.reason.startsWith('Restaurant delivery order:'));
          expect(entry).toHaveLength(1); expect(entry[0].amount).toBe(-order.total);
          expect(order.deliveryFee).toBeGreaterThanOrEqual(10);
          expect((order.deliveryFee!-10)%3).toBe(0);
          expect(order.waterQuantity).toBe(order.quantity);
          expect(order.total).toBe(FOOD_MENU.find(dish => dish.id === order.item)!.price * order.quantity + 12 * order.waterQuantity! + order.deliveryFee!);
          charged.add(order.id);
        }
        const courier = sim.state.npcs[order.courierId || ''];
        if (courier?.vehicle && (courier.deliveryTrip?.distance || 0) > 0) driving.add(order.id);
        if (order.status === 'delivered' && before.get(order.id) !== 'delivered') {
          const customer = sim.state.npcs[order.customerId];
          expect(courier.vehicle).toBeUndefined();
          expect(courier.zone).toBe(customer.zone);
          expect(Math.hypot(courier.x - customer.x, courier.y - customer.y)).toBeLessThanOrEqual(3.5); // physical handoff radius
          expect(customer.lastMeal).toBe(order.mealSlot);
          expect(customer.inventory[order.item]).toBe(0); // NPCs eat the delivered portion.
          expect(assignedCompanyVehicle(sim.state, courier)?.driver).toBeUndefined();
        }
        if (order.status === 'cancelled' && before.get(order.id) !== 'cancelled') {
          const refund=sim.state.ledger.filter(row=>row.actor===order.customerId&&row.reason==='Restaurant delivery refund'&&row.amount===order.total&&row.at===order.updatedAt);
          expect(refund).toHaveLength(1);refunded.add(order.id);
        }
        orders.set(order.id, structuredClone(order));
      }
      if (!reloadedLunch && sim.state.minutes >= 765 || !reloadedDinner && sim.state.minutes >= 2670) {
        if (sim.state.minutes >= 2670) reloadedDinner = true; else reloadedLunch = true;
        sim = new Simulation(JSON.parse(JSON.stringify(sim.state)));
      }
    }
    const all = [...orders.values()];
    const threeDays = all.filter(order => order.mealSlot !== undefined && order.mealSlot < 9);
    // Every selected resident may fall back to a table when the complete meal,
    // water and delivery fee would spend the reserve for a later meal.
    expect(threeDays.length).toBeGreaterThanOrEqual(Math.floor(expectedOrders/2)); // rest/commuting/on-duty cohort members dine in or eat packed food
    expect(threeDays.length).toBeLessThanOrEqual(expectedOrders);
    expect(threeDays.filter(order=>order.status==='delivered').length).toBeGreaterThanOrEqual(threeDays.length-3); // rest refunded
    expect(new Set(threeDays.map(order => `${order.customerId}:${order.mealSlot}`)).size).toBe(threeDays.length);
    for (let slot = 0; slot < 9; slot++) {
      const meal = threeDays.filter(order => order.mealSlot === slot);
      expect(meal.every(order=>mealCohorts[slot].includes(order.customerId))).toBe(true);
      expect(meal.length).toBeGreaterThanOrEqual(slot%3===0?20:2);
      expect(meal.every(order => order.status === 'delivered' || order.status === 'cancelled')).toBe(true);
      expect(meal.filter(order=>order.status==='delivered').every(order => order.updatedAt <= order.expiresAt)).toBe(true);
      for(const order of meal.filter(order=>order.status==='cancelled')) {
        expect(refunded.has(order.id)).toBe(true);
      }
    }
    expect(charged.size).toBe(all.length);
    expect(threeDays.filter(order=>order.status==='delivered').every(order=>driving.has(order.id))).toBe(true);
    expect(Object.values(sim.state.npcs).every(actor=>actor.cash>=0)).toBe(true);
  }, 900000); // ~15.7k full-town ticks; synchronous loop, timeout only marks after completion

  it('retrieves a scooter left at a previous address before collecting the next food order', () => {
    const sim = observerTown(); sim.state.minutes = 800;
    for (const resident of Object.values(sim.state.npcs)) {
      resident.lastMeal = 999; resident.following = 'delivery-retrieval-fixture';
    }
    const courier = sim.state.npcs.food_courier, vehicle = assignedCompanyVehicle(sim.state, courier)!;
    courier.npcRoster = Array.from({length:7},()=>[360,960]);
    // Isolate this driver's retrieval; the expanded fleet may otherwise assign
    // an available rider whose scooter is already beside the restaurant.
    for (const resident of Object.values(sim.state.npcs)) if (resident.job === 'Food delivery rider' && resident.id !== courier.id) resident.jailUntil = 1e9;
    Object.assign(courier, { zone: 'cafe', x: 6, y: 7.8 });
    Object.assign(sim.state.npcs.sunita, { zone: 'cafe', x: 5, y: 5 });
    const remote = chooseParkingSpot(sim.state, 'home_police', vehicle.id)!;
    Object.assign(vehicle, { ...remote, parking: remote });
    expect(Math.hypot(vehicle.x - building('cafe')!.door.x, vehicle.y - building('cafe')!.door.y)).toBeGreaterThan(28);
    const customer = sim.state.npcs.rahul, cash = customer.cash;
    // Use the real restaurant order entry point; the simulation owns the entire trip.
    expect((sim as any).restaurant.order(customer, 'poha', 1, 1)).toContain('Order placed');
    let fetching = false, drove = false;
    while (sim.state.minutes < 1100 && sim.state.foodOrders![0].status !== 'delivered') {
      sim.tick(.25); fetching ||= courier.activity.includes('Fetching the restaurant scooter'); drove ||= !!courier.vehicle;
    }
    expect(fetching).toBe(true); expect(drove).toBe(true);
    expect(sim.state.foodOrders![0].status).toBe('delivered');
    expect(sim.state.ledger.filter(row => row.actor === customer.id && row.reason.startsWith('Restaurant delivery order:'))).toHaveLength(1);
    expect(customer.cash).toBe(cash - sim.state.foodOrders![0].total);
    expect(customer.lastMeal).toBe(1);
  }, 180000);

  it('drives a real collection trip even when a nearby player customer shares the scooter parking bay', () => {
    const sim = observerTown(); sim.state.minutes = 800;
    for (const resident of Object.values(sim.state.npcs)) {
      resident.lastMeal = 999; resident.following = 'nearby-delivery-fixture';
    }
    const courier = sim.state.npcs.food_courier, vehicle = assignedCompanyVehicle(sim.state,courier)!;
    courier.npcRoster = Array.from({length:7},()=>[360,960]);
    for (const resident of Object.values(sim.state.npcs)) if (resident.job === 'Food delivery rider' && resident.id !== courier.id) resident.jailUntil = 1e9;
    Object.assign(courier,{zone:'cafe',x:6,y:7.8});
    Object.assign(sim.state.npcs.sunita,{zone:'cafe',x:5,y:5});
    const customer = sim.state.players.observer;
    const food = customer.inventory.poha || 0;
    Object.assign(customer,{zone:'town',x:vehicle.x,y:vehicle.y+.7});
    const bay=chooseParkingSpot(sim.state,customer,vehicle.id)!;expect(bay).toBeTruthy(); // fleet row is dense; nearest free bay may be farther
    expect((sim as any).restaurant.order(customer,'poha',1,1)).toContain('Order placed');
    let drove = false, distance = 0;
    while (sim.state.minutes < 980 && sim.state.foodOrders![0].status !== 'delivered') {
      sim.tick(.25); drove ||= courier.vehicle === vehicle.id;
      distance = Math.max(distance,courier.deliveryTrip?.distance || 0);
    }
    expect(drove).toBe(true); expect(distance).toBeGreaterThan(1); // sampled between ticks; final leg completes before handoff
    expect(sim.state.foodOrders![0].status).toBe('delivered');
    expect(courier.vehicle).toBeUndefined(); expect(vehicle.driver).toBeUndefined();
    expect(customer.inventory.poha).toBe(food + 1);
  }, 180000);
});
