import { npcPurchaseFunds } from './joint-funds';
import type { Actor, Command, Point, Prop, WorldState } from './types';
import { building } from './world';
import { propDistance, nextShift, onShift } from './work';
import { isOpen } from './pathfinding';

export interface Intoxication {
  level: number;
  lastUpdatedAt: number;
  peak?: number;
  hangoverUntil?: number;
  blackoutUntil?: number;
}
export interface LeisureVisit {
  venueId: string;
  night: number;
  startedAt: number;
  leaveAt: number;
  seatId?: string;
  socialPoint?: Point;
  nextDrinkAt: number;
  drinks: number;
}
export const NIGHTLIFE_VENUES = {
  bar: { name: 'Sarafa Social', start: 960, end: 1440 },
  pub: { name: 'Nagar Taproom', start: 1080, end: 1560 },
  nightclub: { name: 'Pulse Nightclub', start: 1200, end: 1680 },
} as const;
export type NightlifeVenueId = keyof typeof NIGHTLIFE_VENUES;
export const DRINKS: Record<string, { name: string; price: number; alcohol: number; water: number; social: number; emoji: string }> = {
  beer: { name: 'Beer', price: 120, alcohol: 18, water: 0, social: 8, emoji: '🍺' },
  wine: { name: 'Wine', price: 180, alcohol: 24, water: 0, social: 9, emoji: '🍷' },
  spirits: { name: 'Whisky', price: 160, alcohol: 32, water: 0, social: 8, emoji: '🥃' },
  cocktail: { name: 'House cocktail', price: 220, alcohol: 28, water: 0, social: 10, emoji: '🍸' },
  water: { name: 'Drinking water', price: 20, alcohol: 0, water: 55, social: 0, emoji: '💧' },
  lime_soda: { name: 'Lime soda', price: 60, alcohol: 0, water: 40, social: 5, emoji: '🍋' },
};
const mod = (n: number, d: number) => ((n % d) + d) % d;
const clamp = (n: number, max = 100) => Math.max(0, Math.min(max, n));
const hash = (id: string) => Array.from(id).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const drinkInventoryKey = (id: string) => `drink:${id}`;
export const nightlifeVenue = (id: string) => Object.hasOwn(NIGHTLIFE_VENUES, id) ? NIGHTLIFE_VENUES[id as NightlifeVenueId] : undefined;
export function venueOpen(id: string, at: number): boolean {
  const venue = nightlifeVenue(id), minute = mod(at, 1440);
  return !!venue && (minute >= venue.start && minute < Math.min(1440, venue.end) || venue.end > 1440 && minute < venue.end - 1440);
}
export function venueHours(id: string): string {
  const venue = nightlifeVenue(id);
  if (!venue) return '';
  const clock = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  return `${clock(venue.start)}–${venue.end === 1440 ? '24:00' : clock(venue.end)}`;
}
/** The displayed and authoritative level use the same game clock. */
export function alcoholLevel(actor: Actor, at?: number): number {
  const saved = actor.intoxication;
  if (!saved || !Number.isFinite(saved.level)) return 0;
  const elapsed = at === undefined || actor.online === false ? 0 : Math.max(0, at - saved.lastUpdatedAt);
  return clamp(saved.level - elapsed * .2);
}
export function intoxicationLabel(actor: Actor, at: number): string {
  const level = alcoholLevel(actor, at);
  if ((actor.intoxication?.blackoutUntil || 0) > at) return 'Blackout · recovering';
  if (level >= 75) return 'Heavily drunk';
  if (level >= 45) return 'Drunk';
  if (level >= 20) return 'Tipsy';
  if (level > 0) return 'Alcohol in system';
  return (actor.intoxication?.hangoverUntil || 0) > at ? 'Hungover' : 'Sober';
}
export const nightlifeImpaired = (actor: Actor, at: number) => alcoholLevel(actor, at) >= 45 || (actor.intoxication?.blackoutUntil || 0) > at;
/** A small, stable minority take the bad decision; police and collisions still apply. */
export const riskyNightlifeDriver = (actor: Actor) => hash(actor.id) % 10 === 0;
/** Trained floor servers can cover the counter during a bartender's break. */
export function canServeDrinks(actor: Actor, venueId: string, at: number, onDuty = onShift(actor, at)): boolean {
  return actor.workplace === venueId && actor.zone === venueId
    && (['Bartender', 'Bar server', 'Pub server', 'Club server'].includes(actor.job) || actor.role === 'bartender')
    && actor.online !== false && actor.needs.health >= 30 && !actor.urgentNeed
    && actor.jailUntil <= at && actor.hospitalUntil <= at && alcoholLevel(actor, at) < 20 && onDuty
    && (actor.diningUntil || 0) <= at && !/Sleeping|Eating|Cooking a meal|Drinking|Showering|Dancing|Socialising/i.test(actor.activity);
}

export interface NightlifeHooks {
  goal(actor: Actor, zone: string, point: Point, activity: string): void;
  stop(id: string): void;
  transaction(actor: Actor, amount: number, reason: string, businessId?: string): void;
  say(id: string, text: string): unknown;
  props(zone: string): Prop[];
  activeShift(actor: Actor, at?: number, lead?: number): boolean;
  restWindow(actor: Actor, at?: number): boolean;
  requestRide?(actor: Actor, destination: string): boolean;
  blackout?(actor: Actor): void;
}

/** Drinks, intoxication and outings persist with the resident; paths remain rebuildable. */
export class NightlifeService {
  constructor(private state: WorldState, private hooks: NightlifeHooks) {
    for (const id of Object.keys(NIGHTLIFE_VENUES)) {
      const stock = state.stock[id] ||= {};
      for (const drink of Object.keys(DRINKS)) stock[drinkInventoryKey(drink)] ??= 60;
    }
    for (const actor of [...Object.values(state.players), ...Object.values(state.npcs)]) {
      if (actor.intoxication) {
        actor.intoxication.level = alcoholLevel(actor);
        if (!Number.isFinite(actor.intoxication.lastUpdatedAt)) actor.intoxication.lastUpdatedAt = state.minutes;
      }
      if (actor.leisure && !nightlifeVenue(actor.leisure.venueId)) delete actor.leisure;
    }
  }
  private unavailable(actor: Actor, allowTransit = false): string | undefined {
    if (this.state.speed <= 0) return 'Resume the town clock first.';
    if (actor.online === false) return 'Reconnect before using this action.';
    if (actor.jailUntil > this.state.minutes || actor.hospitalUntil > this.state.minutes || actor.needs.health < 15 || (actor.intoxication?.blackoutUntil || 0) > this.state.minutes) return 'Recover before going out or drinking.';
    if (!allowTransit && (actor.vehicle || actor.taskUntil)) return 'Park and leave your vehicle, or finish your task first.';
  }
  servingBartender(venueId: string): Actor | undefined {
    return [...Object.values(this.state.npcs), ...Object.values(this.state.players)].find(actor => canServeDrinks(actor, venueId, this.state.minutes, this.hooks.activeShift(actor)));
  }
  command(actor: Actor, command: Command): string | undefined {
    if (!['buyDrink', 'drink', 'dance', 'leaveVenue'].includes(command.type)) return;
    const unavailable = this.unavailable(actor); if (unavailable) return unavailable;
    if (command.type === 'drink') return this.drink(actor, String(command.item || command.drinkId || ''));
    if (command.type === 'buyDrink') return this.buyDrink(actor, String(command.item || command.drinkId || ''), command.quantity ?? 1);
    if (command.type === 'leaveVenue') {
      if (!actor.leisure && !nightlifeVenue(actor.zone)) return 'You are not visiting a nightlife venue.';
      this.leave(actor); return 'Heading home. Use Travel to book a taxi if you want a ride.';
    }
    if (actor.zone !== 'nightclub' || !venueOpen(actor.zone, this.state.minutes)) return 'Visit the nightclub during opening hours to dance.';
    const floor = this.hooks.props(actor.zone).find(prop => prop.kind === 'dancefloor');
    if (floor && propDistance(actor, floor) > 3) return 'Walk onto the dance floor first.';
    actor.needs.social = clamp(actor.needs.social + 8); actor.needs.energy = clamp(actor.needs.energy - 3);
    actor.activity = 'Dancing at Pulse Nightclub'; return 'Enjoying the dance floor.';
  }
  private buyDrink(actor: Actor, id: string, quantity: unknown): string {
    const drink = Object.hasOwn(DRINKS,id) ? DRINKS[id] : undefined; if (!drink) return 'Choose a drink from the bar menu.';
    if (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 5) return 'Buy between one and five drinks.';
    if (!nightlifeVenue(actor.zone)) return 'Visit a bar, pub or nightclub to order drinks.';
    if (!venueOpen(actor.zone, this.state.minutes)) return `The venue is closed. Opening hours: ${venueHours(actor.zone)}.`;
    const counter = this.hooks.props(actor.zone).find(prop => prop.kind === 'counter');
    if (!counter || propDistance(actor, counter) > 3) return 'Walk up to the bar counter to order.';
    const bartender = this.servingBartender(actor.zone);
    if (!bartender) return 'A sober bartender must be on duty at the bar. Staff may still be arriving.';
    if (drink.alcohol && alcoholLevel(actor, this.state.minutes) >= 75) return 'The bartender refuses more alcohol. Water and soft drinks are available.';
    const key = drinkInventoryKey(id), stock = this.state.stock[actor.zone];
    if (!stock || (stock[key] || 0) < quantity) return 'That drink has sold out for tonight.';
    const total = drink.price * quantity; if (npcPurchaseFunds(this.state,actor) < total) return 'Not enough cash for that order.';
    stock[key] -= quantity; this.hooks.transaction(actor, -total, `Bar order: ${quantity} ${drink.name}`);
    actor.inventory[key] = (actor.inventory[key] || 0) + quantity;
    bartender.activity = `Serving drinks to ${actor.name}`;
    return `Bought ${quantity} ${drink.name} for ₹${total}. Choose Drink in Inventory when ready.`;
  }
  private drink(actor: Actor, requested: string): string {
    const id = requested.startsWith('drink:') ? requested.slice(6) : requested, drink = Object.hasOwn(DRINKS,id) ? DRINKS[id] : undefined, key = drinkInventoryKey(id);
    if (!drink || !Number.isFinite(actor.inventory[key]) || actor.inventory[key] < 1) return 'That drink is not in your inventory.';
    if (drink.alcohol && this.hooks.activeShift(actor)) return 'Finish your shift before drinking alcohol.';
    if (actor.zone === 'town' && drink.alcohol) return 'Take your drink inside a venue or home first.';
    actor.inventory[key]--; actor.needs.water = clamp(actor.needs.water + drink.water); actor.needs.social = clamp(actor.needs.social + drink.social);
    const now = this.state.minutes, level = alcoholLevel(actor, now), saved = actor.intoxication;
    if (drink.alcohol) {
      const next = clamp(level + drink.alcohol);
      actor.intoxication = { ...saved, level: next, lastUpdatedAt: now, peak: Math.max(saved?.peak || 0, next) };
      actor.needs.water = clamp(actor.needs.water - Math.round(drink.alcohol / 6));
      if (next >= 75) actor.intoxication.hangoverUntil = Math.max(saved?.hangoverUntil || 0, now + next * 5 + 240);
      if (next >= 100) this.blackout(actor);
    }
    actor.activity = (actor.intoxication?.blackoutUntil || 0) > now ? 'Recovering from an alcohol blackout' : `Drinking ${drink.name}`;
    return drink.alcohol ? `${drink.name} finished. ${intoxicationLabel(actor, now)}. Alcohol wears off with game time; water and coffee do not sober you up.` : `${drink.name} finished. Water restored.`;
  }
  private blackout(actor: Actor) {
    const intox = actor.intoxication!;
    if ((intox.blackoutUntil || 0) > this.state.minutes) return;
    intox.blackoutUntil = this.state.minutes + 120;
    this.cancel(actor); this.hooks.stop(actor.id);
    if (this.hooks.blackout) this.hooks.blackout(actor);
    else {
      const paid = Math.min(250, Math.max(0, actor.cash));
      if (paid) this.hooks.transaction(actor, -paid, 'Alcohol blackout medical treatment');
      actor.debt = (actor.debt || 0) + 250 - paid;
      actor.zone = 'hospital'; Object.assign(actor, building('hospital')!.interior.spawn);
      actor.hospitalUntil = Math.max(actor.hospitalUntil, this.state.minutes + 120);
    }
    actor.needs.health = Math.max(15, actor.needs.health - 15);
    this.hooks.say(actor.id, 'You blacked out and needed medical care. Treatment costs ₹250.');
  }
  cancel(actor: Actor) { delete actor.leisure; }
  private leave(actor: Actor) {
    this.cancel(actor); this.hooks.stop(actor.id);
    actor.leisureReturnUntil=this.state.minutes+120;
    if (this.state.npcs[actor.id] && alcoholLevel(actor, this.state.minutes) >= 20 && !riskyNightlifeDriver(actor) && this.hooks.requestRide?.(actor, actor.home)) return;
    const home = building(actor.home); if (home) this.hooks.goal(actor, actor.home, home.interior.spawn, alcoholLevel(actor, this.state.minutes) >= 20 ? 'Walking home after drinks' : 'Heading home after a night out');
  }
  /** A night is counted from noon so after-midnight visits cannot repeat. */
  think(actor: Actor): boolean {
    if (!this.state.npcs[actor.id]) return false;
    const now = this.state.minutes;
    if (actor.leisure) {
      if (this.unavailable(actor,true) || actor.urgentNeed || this.hooks.activeShift(actor, now, 60) || this.hooks.restWindow(actor, now + 30)) { this.cancel(actor); return false; }
      if (now >= actor.leisure.leaveAt || !venueOpen(actor.leisure.venueId, now)) { this.leave(actor); return true; }
      this.visit(actor); return true;
    }
    if ((actor.age??21)<18 || npcPurchaseFunds(this.state,actor)<60 || this.unavailable(actor) || actor.urgentNeed || actor.following) return false;
    if (this.hooks.activeShift(actor, now, 90) || this.hooks.restWindow(actor, now)) return false;
    if (actor.needs.energy < 40 || actor.needs.hunger < 35 || actor.needs.water < 35 || actor.needs.hygiene < 30 || nightlifeImpaired(actor, now)) return false;
    const night = Math.floor((now - 720) / 1440), seed = hash(actor.id);
    if (actor.lastNightlifeVisitAt !== undefined && Math.floor((actor.lastNightlifeVisitAt - 720) / 1440) >= night) return false;
    const household = Object.values(this.state.npcs).filter(member => member.home === actor.home).map(member => member.id).sort();
    const group = hash(`${actor.home}:${Math.floor(household.indexOf(actor.id) / 3)}`);
    const busy=[4,5].includes(mod(night,7));
    if (busy?mod(seed+night,10)>=7:mod(group + night, 3) !== 0) return false;
    // Household groups of up to three choose the same place and evening window.
    const choices = Object.keys(NIGHTLIFE_VENUES), venueId = choices[mod(Math.floor(group / 3) + night, choices.length)];
    const venue = nightlifeVenue(venueId)!;
    const opensAt = night * 1440 + venue.start + (busy?seed%180:group%25);
    if (now < opensAt || now > opensAt + (busy?240:120) || venueId === actor.workplace || !venueOpen(venueId, now) || !this.servingBartender(venueId)) return false;
    const leaveAt = Math.min(now + 65 + group % 20, night * 1440 + venue.end - 5);
    const duty=nextShift(actor,now);
    if (this.hooks.activeShift(actor, leaveAt, 90) || duty && duty.start<leaveAt+540) return false;
    const props = this.hooks.props(venueId), occupied = new Set(Object.values(this.state.npcs).map(npc => npc.leisure?.seatId).filter(Boolean));
    const seats = props.filter(prop => prop.kind === 'chair' && !occupied.has(prop.id) && isOpen(venueId, prop.x + .4, prop.y + .4, props));
    const seat = seats[seed % Math.max(1, seats.length)];
    const dancers = Object.values(this.state.npcs).filter(npc => npc.leisure?.venueId === venueId && !npc.leisure.seatId).length;
    const capacity=venueId==='nightclub'?28:18;
    if(Object.values(this.state.npcs).filter(n=>n.leisure?.venueId===venueId).length>=capacity)return false;
    const occupiedPoints=Object.values(this.state.npcs).filter(n=>n.leisure?.venueId===venueId).map(n=>n.leisure?.socialPoint).filter((p):p is Point=>!!p);
    const room=building(venueId)!.interior;let socialPoint:Point|undefined;
    if(!seat){for(let y=3;y<room.height-3&&!socialPoint;y+=2)for(let x=3;x<room.width-3;x+=2){const point={x:x+.4,y:y+.4};if(isOpen(venueId,point.x,point.y,props)&&occupiedPoints.every(p=>distance(p,point)>=1.8)){socialPoint=point;break;}}if(!socialPoint)return false;}
    void dancers;
    actor.leisure = { venueId, night, startedAt: now, leaveAt, seatId: seat?.id, socialPoint, nextDrinkAt: now + 15, drinks: 0 };
    actor.lastNightlifeVisitAt = now; this.visit(actor); return true;
  }
  private visit(actor: Actor) {
    const visit = actor.leisure!, props = this.hooks.props(visit.venueId), seat = props.find(prop => prop.id === visit.seatId);
    const floor = props.find(prop => prop.kind === 'dancefloor');
    const dancing = visit.venueId === 'nightclub' && (!seat || visit.drinks > 0 && hash(actor.id) % 3 === 0);
    const target = visit.socialPoint || (dancing && floor ? {x:floor.x+2+hash(actor.id)%5,y:floor.y+2+Math.floor(hash(actor.id)/5)%4} : seat ? { x: seat.x + .4, y: seat.y + .4 } : building(visit.venueId)!.interior.spawn);
    this.hooks.goal(actor, visit.venueId, target, dancing ? 'Dancing at Pulse Nightclub' : `Socialising at ${building(visit.venueId)?.name || 'the bar'}`);
    if (actor.zone !== visit.venueId || distance(actor, target) > 2 || this.state.minutes < visit.nextDrinkAt) return;
    const seed = hash(actor.id), heavier = seed % 8 === 0;
    if (visit.drinks >= (heavier ? 3 : 2)) { actor.needs.social = clamp(actor.needs.social + 1); return; }
    const bartender = this.servingBartender(visit.venueId); if (!bartender) return;
    const drinkId = heavier ? 'spirits' : seed % 4 === 0 || alcoholLevel(actor, this.state.minutes) >= 45 ? 'lime_soda' : seed % 3 === 0 ? 'wine' : 'beer';
    const drink = DRINKS[drinkId], key = drinkInventoryKey(drinkId), stock = this.state.stock[visit.venueId];
    const rentSoon = actor.rentDue !== undefined && actor.rentDue - this.state.minutes < 1440 ? 1100 : 0;
    const reserve = 500 + Math.max(0, rentSoon - actor.bank);
    if ((stock?.[key] || 0) < 1 || npcPurchaseFunds(this.state,actor) < drink.price + reserve) { visit.drinks = 3; return; }
    stock[key]--; this.hooks.transaction(actor, -drink.price, `Evening drink: ${drink.name}`);
    actor.inventory[key] = (actor.inventory[key] || 0) + 1; this.drink(actor, drinkId);
    visit.drinks++; visit.nextDrinkAt = this.state.minutes + (heavier ? 20 : 30);
  }
  tick(_minutes: number) {
    const now = this.state.minutes;
    for (const actor of [...Object.values(this.state.players), ...Object.values(this.state.npcs)]) {
      const intox = actor.intoxication; if (!intox) continue;
      if (actor.online === false) {
        const offline = Math.max(0, now - intox.lastUpdatedAt);
        if ((intox.hangoverUntil || 0) > intox.lastUpdatedAt) intox.hangoverUntil! += offline;
        if ((intox.blackoutUntil || 0) > intox.lastUpdatedAt) intox.blackoutUntil! += offline;
        intox.lastUpdatedAt = now; continue;
      }
      const elapsed = Math.max(0, now - intox.lastUpdatedAt);
      intox.level = alcoholLevel(actor, now); intox.lastUpdatedAt = now;
      if (intox.level >= 75) { actor.needs.water = clamp(actor.needs.water - elapsed * .07); actor.needs.energy = clamp(actor.needs.energy - elapsed * .04); }
      if ((intox.hangoverUntil || 0) > now && intox.level < 20) { actor.needs.energy = clamp(actor.needs.energy - elapsed * .025); actor.needs.water = clamp(actor.needs.water - elapsed * .025); }
      if (intox.level >= 100) this.blackout(actor);
      if ((intox.blackoutUntil || 0) <= now) delete intox.blackoutUntil;
      if (intox.level === 0 && (intox.hangoverUntil || 0) <= now) delete actor.intoxication;
    }
  }
}
