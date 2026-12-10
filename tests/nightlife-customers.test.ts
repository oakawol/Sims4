import { expect, it } from 'vitest';
import { NightlifeService, drinkInventoryKey, type NightlifeHooks } from '../shared/nightlife';
import { createState, freshNeeds } from '../shared/world';
import { Simulation } from '../shared/sim';

function fixture(minutes = 1200) {
  const state = createState(), template = structuredClone(state.npcs.rahul);
  state.npcs = {}; state.minutes = minutes; state.eventsEnabled = false;
  for (const venue of ['bar', 'pub', 'nightclub']) {
    const staff = structuredClone(template);
    Object.assign(staff, { id: `staff-${venue}`, job: 'Bartender', workplace: venue, zone: venue, activity: 'Serving customers', needs: freshNeeds(), jailUntil: 0, hospitalUntil: 0 });
    state.npcs[staff.id] = staff;
  }
  const guests = Array.from({ length: 60 }, (_, index) => {
    const actor = structuredClone(template);
    Object.assign(actor, { id: `guest-${index}`, age: 25, job: 'Unemployed', role: undefined, shift: undefined, npcRoster: [], workplace: '', home: `home-${index % 20}`, zone: `home-${index % 20}`, activity: 'Relaxing', cash: 5000, bank: 5000, inventory: {}, needs: freshNeeds(), rentDue: undefined, jailUntil: 0, hospitalUntil: 0 });
    state.npcs[actor.id] = actor; return actor;
  });
  const payments: { actor: string; amount: number; businessId?: string }[] = [];
  const hooks: NightlifeHooks = {
    goal(actor, zone, point, activity) { Object.assign(actor, { zone, x: point.x, y: point.y, activity }); },
    stop() {}, say() {},
    transaction(actor, amount, _reason, businessId) { actor.cash += amount; payments.push({ actor: actor.id, amount, businessId }); },
    props: zone => state.furniture[zone] || [],
    activeShift: actor => actor.id.startsWith('staff-'), restWindow: () => false,
  };
  return { state, guests, payments, service: new NightlifeService(state, hooks) };
}

it('normal evening: every venue gets seated NPC customers who order and pay the venue', () => {
  const { state, guests, payments, service } = fixture(1080);
  // Monday evening, think every 5 game-minutes like the live sim.
  for (let minute = 1080; minute <= 1380; minute += 5) {
    state.minutes = minute;
    for (const guest of guests) service.think(guest);
  }
  for (const venue of ['bar', 'pub', 'nightclub']) {
    const customers = guests.filter(g => g.leisure?.venueId === venue || g.lastNightlifeVisitAt !== undefined && payments.some(p => p.actor === g.id && p.businessId === venue));
    expect(customers.length, venue).toBeGreaterThanOrEqual(3);
  }
  const seated = guests.filter(g => g.leisure?.seatId);
  expect(seated.length).toBeGreaterThanOrEqual(6);
  const seatIds = seated.map(g => `${g.leisure!.venueId}:${g.leisure!.seatId}`);
  expect(new Set(seatIds).size).toBe(seatIds.length); // no double-booked chairs
  expect(payments.length).toBeGreaterThanOrEqual(6);
  expect(payments.every(p => p.amount < 0 && ['bar', 'pub', 'nightclub'].includes(p.businessId!))).toBe(true);
  for (const venue of ['bar', 'pub', 'nightclub']) {
    const inside = guests.filter(g => g.leisure?.venueId === venue).length;
    expect(inside).toBeLessThanOrEqual(venue === 'nightclub' ? 28 : 18);
  }
});

it('player sits at a pub table, orders seated, is served, and stands up', () => {
  const sim = new Simulation();
  sim.addPlayer('guest', 'Table guest', 'female');
  sim.state.minutes = 1200; sim.state.eventsEnabled = false; sim.state.speed = 1;
  const player = sim.state.players.guest;
  const chair = sim.state.furniture.pub.find(prop => prop.kind === 'chair')!;
  Object.assign(player, { zone: 'pub', x: chair.x + .4, y: chair.y + .4, cash: 1000, inventory: {} });
  const staff = Object.values(sim.state.npcs).find(n => n.workplace === 'pub' && ['Bartender', 'Pub server'].includes(n.job))!;
  Object.assign(staff, { zone: 'pub', jailUntil: 0, hospitalUntil: 0, needs: { ...staff.needs, health: 100 } });

  // Ordering from a table without sitting or reaching the counter is refused.
  expect(sim.command(player.id, { type: 'buyDrink', item: 'lime_soda' })).toContain('sit at a table');
  expect(sim.command(player.id, { type: 'interact', propId: chair.id })).toContain('Seated');
  expect(player.leisure).toMatchObject({ venueId: 'pub', seatId: chair.id, seated: true });
  expect(player.activity).toBe('emote:sit');

  const served = sim.command(player.id, { type: 'buyDrink', item: 'lime_soda' });
  expect(served).toContain('served');
  expect(served).toContain('at your table');
  expect(player.cash).toBe(940);
  expect(player.inventory[drinkInventoryKey('lime_soda')]).toBe(1);
  expect(sim.state.businessRevenue?.['0:pub']).toBe(60); // revenue recorded for 30% tax
  expect(sim.command(player.id, { type: 'drink', item: 'lime_soda' })).toContain('finished');

  // Occupied chair cannot be taken by another player.
  sim.addPlayer('second', 'Second guest', 'male');
  const second = sim.state.players.second;
  Object.assign(second, { zone: 'pub', x: chair.x + .4, y: chair.y + .4 });
  expect(sim.command(second.id, { type: 'interact', propId: chair.id })).toContain('occupied');

  // Standing frees the seat; moving also stands the player up.
  expect(sim.command(player.id, { type: 'nightlifeStand' })).toContain('stood up');
  expect(player.leisure).toBeUndefined();
  expect(sim.command(second.id, { type: 'interact', propId: chair.id })).toContain('Seated');
  sim.command(second.id, { type: 'move', dx: 1, dy: 0 });
  expect(second.leisure).toBeUndefined();
});

it('standing counter order still works and credits the venue', () => {
  const sim = new Simulation();
  sim.addPlayer('counter-guest', 'Counter guest', 'male');
  sim.state.minutes = 1200; sim.state.eventsEnabled = false; sim.state.speed = 1;
  const player = sim.state.players['counter-guest'];
  const counter = sim.state.furniture.pub.find(prop => prop.kind === 'counter')!;
  Object.assign(player, { zone: 'pub', x: counter.x + 1, y: counter.y + 1, cash: 1000, inventory: {} });
  const staff = Object.values(sim.state.npcs).find(n => n.workplace === 'pub' && ['Bartender', 'Pub server'].includes(n.job))!;
  Object.assign(staff, { zone: 'pub', jailUntil: 0, hospitalUntil: 0, needs: { ...staff.needs, health: 100 } });
  expect(sim.command(player.id, { type: 'buyDrink', item: 'beer' })).toContain('Bought');
  expect(sim.state.businessRevenue?.['0:pub']).toBe(120);
});
