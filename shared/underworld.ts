import { hasSocialHomeAccess } from './relationships';
import type { Actor, BreakInAttempt, Command, Point, Prop, UnderworldDelivery, UnderworldState, WorldState } from './types';
import { building, TOWN } from './world';
import { findPath, isOpen, lineOfSight } from './pathfinding';
import { propDistance } from './work';
import { nightlifeVenue, venueOpen, venueHours } from './nightlife';

export const NIGHT_LOCK_START = 22 * 60;
export const NIGHT_LOCK_END = 6 * 60;
export const SECRET_ENTRANCE: Point = { x: 14.8, y: 48 };
export const FENCE_POINT: Point = { x: 20, y: 7 };
export const UNDERWORLD_ITEMS: Record<string, { name: string; price: number; description: string; emoji: string }> = {
  lockpick: { name: 'Lockpick set', price: 75, description: 'One quiet entry. Stay at the locked door for 12 minutes. The set is used up even if you leave.', emoji: '🗝️' },
  crowbar: { name: 'Worn crowbar', price: 160, description: 'One forced entry in 5 minutes. Costs more energy and makes noise. Used up when the attempt starts.', emoji: '🔧' },
};
export const LOOT_ITEMS: Record<string, { name: string; sellPrice: number; emoji: string }> = {
  stolen_watch: { name: 'Second-hand watch', sellPrice: 55, emoji: '⌚' },
  stolen_phone: { name: 'Old handset', sellPrice: 90, emoji: '📱' },
  stolen_ornament: { name: 'Small silver ornament', sellPrice: 125, emoji: '💍' },
};
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const validQuantity = (value: unknown, max = 5): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;
let sequence = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(++sequence).toString(36)}`;

export function isNight(minutes: number): boolean {
  const minute = ((minutes % 1440) + 1440) % 1440;
  return minute >= NIGHT_LOCK_START || minute < NIGHT_LOCK_END;
}
/** Midnight belongs to the preceding evening, so a lock cannot reset at 00:00. */
export function nightId(minutes: number): number { return Math.floor((minutes - NIGHT_LOCK_END) / 1440); }
export function hasBuildingKey(state: WorldState, actor: Actor, buildingId: string): boolean {
  return actor.home === buildingId || actor.workplace === buildingId || state.businesses?.[buildingId]?.ownerId === actor.id;
}
export function nightLockState(state: WorldState, buildingId: string, actor?: Actor) {
  const minute = ((state.minutes % 1440) + 1440) % 1440;
  const secured = !!building(buildingId) && (nightlifeVenue(buildingId) ? !venueOpen(buildingId, state.minutes) : buildingId === 'cafe' ? minute < 360 : isNight(state.minutes)), night = nightId(state.minutes);
  const broken = secured && state.underworld?.opened[buildingId]?.night === night;
  const hasKey = !!actor && hasBuildingKey(state, actor, buildingId);
  const guestAccess=!!actor&&hasSocialHomeAccess(state,actor,buildingId);
  return { locked: secured && !broken && !hasKey && !guestAccess, secured, broken, hasKey, guestAccess, night };
}
export function lootContainer(state: WorldState, buildingId: string): Prop | undefined {
  return (state.furniture[buildingId] || building(buildingId)?.interior.props || []).find(prop => prop.kind === 'loot');
}
/** Search the actual stash from any clear side, without routing to another side of furniture. */
export function canReachLoot(actor: Point & { zone: string }, container: Prop, props: Prop[]): boolean {
  const center = { x: container.x + (container.w || 1) / 2, y: container.y + (container.h || 1) / 2 };
  return container.kind === 'loot' && propDistance(actor, container) <= 2.5
    && isOpen(actor.zone, center.x, center.y, props) && lineOfSight(actor.zone, actor, center, props);
}
export function canSellLoot(_state: WorldState, actor: Actor): boolean {
  return actor.zone === 'tailor' && actor.underworldAccess === true && distance(actor, FENCE_POINT) <= 2.5;
}

export interface UnderworldHooks {
  transaction(actor: Actor, amount: number, reason: string): void;
  alert(actor: Actor, buildingId: string): void;
  say(playerId: string, text: string): void;
  stop(actorId: string): void;
}

/** Persistent state owns orders/locks; only rebuildable walking paths stay in memory. */
export class UnderworldService {
  private routes = new Map<string, { target: Point; path: Point[] }>();
  constructor(private state: WorldState, private hooks: UnderworldHooks) {
    const saved = state.underworld;
    state.underworld = { opened: saved?.opened || {}, loot: saved?.loot || {}, attempts: saved?.attempts || {}, deliveries: saved?.deliveries || [] };
  }
  private get data(): UnderworldState { return this.state.underworld!; }
  private unavailable(actor: Actor, allowTask = false): string | undefined {
    if (!(actor.id in this.state.players) || actor.online === false) return 'Reconnect to your own player before using the underworld.';
    if (this.state.speed <= 0) return 'The town is paused. Resume time first.';
    if (actor.jailUntil > this.state.minutes || actor.hospitalUntil > this.state.minutes || actor.needs.health < 6) return 'Recover or finish your sentence before using the underworld.';
    if (actor.vehicle) return 'Leave your vehicle first.';
    if (!allowTask && actor.taskUntil) return 'Finish your current work task first.';
  }
  entryDenied(actor: Actor, buildingId: string): string | undefined {
    const place = building(buildingId);
    if (!place) return 'That place is unavailable.';
    if (nightLockState(this.state, buildingId, actor).locked) return nightlifeVenue(buildingId)
      ? `${place.name} is closed. Opening hours: ${venueHours(buildingId)}.`
      : buildingId === 'cafe' ? 'Aangan opens at 06:00 and closes at midnight.'
      : `${place.name} is locked for the night (22:00–06:00). Buy a lockpick in the Underworld app, then attempt a break-in at its door.`;
  }
  command(actor: Actor, command: Command): string | undefined {
    const recognized = ['underworldOrder', 'breakIn', 'cancelBreakIn', 'searchLoot', 'underworldGate', 'underworldSell'].includes(command.type);
    if (!recognized) return;
    const problem = this.unavailable(actor);
    if (problem) return problem;
    switch (command.type) {
      case 'underworldOrder': return this.order(actor, String(command.item || ''), command.quantity ?? 1);
      case 'breakIn': return this.breakIn(actor, String(command.buildingId || ''), String(command.tool || ''));
      case 'cancelBreakIn': this.cancelAttempt(actor.id); return 'Break-in cancelled. The used tool is not returned.';
      case 'searchLoot': return this.search(actor, typeof command.propId === 'string' ? command.propId : undefined);
      case 'underworldGate': return this.gate(actor, String(command.action || 'enter'));
      case 'underworldSell': return this.sell(actor, String(command.item || ''), command.quantity ?? 1);
    }
  }
  cancelAttempt(actorId: string) {
    if (!this.data.attempts[actorId]) return;
    delete this.data.attempts[actorId];
    const actor = this.state.players[actorId];
    if (actor && /^(Picking a night lock|Forcing a night lock)/.test(actor.activity)) actor.activity = 'Break-in interrupted';
  }
  private breakIn(actor: Actor, buildingId: string, requestedTool: string): string {
    const place = building(buildingId);
    if (!place || actor.zone !== 'town' || distance(actor, place.door) > 2.5) return 'Stand beside the locked entrance before attempting a break-in.';
    if (!isNight(this.state.minutes)) return 'Night locks are secured from 22:00 until 06:00.';
    if (hasBuildingKey(this.state, actor, buildingId)) return 'You have a key to this place. Enter normally.';
    if (!nightLockState(this.state, buildingId, actor).locked) return 'This entrance is already open for this night.';
    if (this.data.attempts[actor.id]) return 'A break-in is already in progress. Stay at the door or cancel it.';
    const tool = requestedTool || ((actor.inventory.lockpick || 0) > 0 ? 'lockpick' : 'crowbar');
    if (!['lockpick','crowbar'].includes(tool) || (actor.inventory[tool] || 0) < 1) return 'Carry a lockpick or crowbar. Order one in the Underworld phone app.';
    const energy = tool === 'crowbar' ? 14 : 7, duration = tool === 'crowbar' ? 5 : 12;
    if (actor.needs.energy < energy + 5 || actor.needs.hunger < 10) return 'Eat and rest before trying a break-in.';
    actor.inventory[tool]--; actor.needs.energy -= energy;
    this.hooks.stop(actor.id);
    const attempt: BreakInAttempt = { buildingId, tool: tool as 'lockpick' | 'crowbar', startedAt: this.state.minutes, completeAt: this.state.minutes + duration, origin: { x: actor.x, y: actor.y }, night: nightId(this.state.minutes) };
    this.data.attempts[actor.id] = attempt;
    actor.activity = tool === 'crowbar' ? 'Forcing a night lock' : 'Picking a night lock';
    // Keep a persistent personal record, but police only learn about the
    // attempt if a real officer is physically close enough to notice it.
    this.hooks.alert(actor, buildingId);
    attempt.crimeMemoryId = actor.crimeMemory?.[actor.crimeMemory.length-1]?.id;
    return `${UNDERWORLD_ITEMS[tool].name} used. Stay at the door for ${duration} game minutes. Leaving interrupts the attempt.`;
  }
  private search(actor: Actor, propId?: string): string {
    const place = building(actor.zone), night = nightId(this.state.minutes);
    if (!place || !isNight(this.state.minutes) || this.data.opened[place.id]?.night !== night || hasBuildingKey(this.state, actor, place.id)) return 'Loot is only available inside a place broken into during this night.';
    const props = this.state.furniture[place.id] || place.interior.props;
    const containers = props.filter(prop => prop.kind === 'loot' && (!propId || prop.id === propId)).sort((a,b) => propDistance(actor,a)-propDistance(actor,b));
    const container = containers[0];
    if (!container || propDistance(actor, container) > 2.5) return 'Move beside the small valuables cache to search for loot.';
    if (!canReachLoot(actor, container, props)) return 'Move around the furniture to reach the valuables cache.';
    const loot = this.data.loot[place.id] ||= { night, remaining: this.lootCount(place.id, night) };
    if (loot.night !== night) { loot.night = night; loot.remaining = this.lootCount(place.id, night); }
    if (loot.remaining <= 0) return 'The cache is empty. There is no more loot here tonight.';
    const ids = Object.keys(LOOT_ITEMS), index = Math.abs(this.hash(place.id) + night + loot.remaining) % ids.length;
    const item = ids[index]; loot.remaining--; actor.inventory[item] = (actor.inventory[item] || 0) + 1;
    actor.activity = 'Searching a small valuables cache';
    return `Found ${LOOT_ITEMS[item].name}. ${loot.remaining ? 'One small item may remain.' : 'The cache is empty for this night.'} Sell it through the secret gate at Rang Tailors.`;
  }
  private hash(value: string) { return [...value].reduce((sum,c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 0); }
  private lootCount(buildingId: string, night: number) { return 1 + Math.abs(this.hash(buildingId) + night) % 2; }
  private gate(actor: Actor, action: string): string {
    if (action === 'leave' || action === 'exit') {
      if (actor.zone !== 'tailor' || !actor.underworldAccess || distance(actor, {x:21,y:7.8}) > 3) return 'Move beside the hidden back-room gate to leave.';
      this.hooks.stop(actor.id); actor.zone = 'town'; Object.assign(actor, SECRET_ENTRANCE); delete actor.underworldAccess;
      actor.activity = 'Leaving the secret dealing room'; return 'You slipped back into the alley beside Rang Tailors.';
    }
    if (action !== 'enter') return 'Choose enter or leave for the secret gate.';
    if (actor.zone !== 'town' || distance(actor, SECRET_ENTRANCE) > 2) return 'Find the secret side gate beside Rang Tailors. Follow the skull on the minimap.';
    this.cancelAttempt(actor.id); this.hooks.stop(actor.id);
    actor.zone = 'tailor'; Object.assign(actor, FENCE_POINT); actor.underworldAccess = true; actor.activity = 'Inside the secret dealing room';
    return 'You slipped through the secret gate. Sell carried loot at the back-room counter.';
  }
  private sell(actor: Actor, item: string, quantity: unknown): string {
    if (!canSellLoot(this.state, actor)) return 'Enter through Rang Tailors’ secret side gate and stand at the back-room counter to sell loot.';
    const loot = Object.hasOwn(LOOT_ITEMS,item) ? LOOT_ITEMS[item] : undefined;
    if (!loot || !validQuantity(quantity, 99)) return 'Choose carried loot and a whole quantity between 1 and 99.';
    if ((actor.inventory[item] || 0) < quantity) return 'You do not have that much loot to sell.';
    actor.inventory[item] -= quantity;
    this.hooks.transaction(actor, loot.sellPrice * quantity, `Underworld sale: ${quantity} ${loot.name}`);
    return `Sold ${quantity} ${loot.name} for ₹${loot.sellPrice * quantity}.`;
  }
  private exterior(actor: Actor): Point | undefined {
    if (actor.zone === 'town') return isOpen('town', actor.x, actor.y) ? { x: actor.x, y: actor.y } : undefined;
    return actor.underworldAccess && actor.zone === 'tailor' ? { ...SECRET_ENTRANCE } : building(actor.zone)?.door;
  }
  private edge(target: Point): Point {
    return [{x:1,y:Math.max(1,Math.min(TOWN.height-1,target.y))},{x:TOWN.width-1,y:Math.max(1,Math.min(TOWN.height-1,target.y))},
      {x:Math.max(1,Math.min(TOWN.width-1,target.x)),y:1},{x:Math.max(1,Math.min(TOWN.width-1,target.x)),y:TOWN.height-1}]
      .filter(p => isOpen('town', p.x, p.y)).sort((a,b) => distance(a,target)-distance(b,target))[0] || {x:1,y:58};
  }
  private order(actor: Actor, item: string, quantity: unknown): string {
    const product = Object.hasOwn(UNDERWORLD_ITEMS,item) ? UNDERWORLD_ITEMS[item] : undefined;
    if (!product || !validQuantity(quantity)) return 'Choose an underworld tool and between one and five units.';
    if (this.data.deliveries.some(order => order.playerId === actor.id && order.status === 'outbound')) return 'Your underworld courier is already on the way. Meet them outside.';
    const total = product.price * quantity;
    if (actor.cash < total) return `You need ₹${total} for this order.`;
    const target = this.exterior(actor);
    if (!target) return 'The courier cannot reach this location. Move to a street or a real building.';
    const start = this.edge(target), id = uid('underworld');
    if (!findPath('town', start, target).length) return 'No courier can reach this entrance. Move somewhere accessible.';
    this.hooks.transaction(actor, -total, `Underworld order: ${quantity} ${product.name}`);
    this.data.deliveries.push({id,playerId:actor.id,item,quantity,total,status:'outbound',createdAt:this.state.minutes,updatedAt:this.state.minutes,expiresAt:this.state.minutes+240,
      meetingPoint:{...target},returnPoint:{...start},courier:{id:`visitor-${id}`,name:'Unknown courier',zone:'town',...start,facing:'down'}});
    return `Underworld order placed. ₹${total} paid. A visiting courier will meet you outside, hand over the package, then leave town.`;
  }
  private refund(order: UnderworldDelivery, reason: string) {
    if (order.status !== 'outbound') return;
    const actor = this.state.players[order.playerId];
    if (actor) this.hooks.transaction(actor, order.total, 'Underworld order refund');
    order.status = 'cancelled'; order.updatedAt = this.state.minutes;
    this.hooks.say(order.playerId, `${reason} Your underworld order was refunded.`);
    this.routes.delete(order.id);
  }
  private walk(order: UnderworldDelivery, target: Point, gameMinutes: number): boolean {
    const courier = order.courier; if (!courier) return false;
    let route = this.routes.get(order.id);
    if (!route || distance(route.target, target) > 1.5 || !route.path.length && distance(courier,target) > .5) {
      route = {target:{...target},path:findPath('town',courier,target)}; this.routes.set(order.id,route);
    }
    let remaining = gameMinutes * 3.6;
    while (remaining > 0 && route.path.length) {
      const next = route.path[0], d = distance(courier,next);
      if (d < .001) {route.path.shift();continue;}
      const step = Math.min(d,remaining), dx = (next.x-courier.x)/d, dy = (next.y-courier.y)/d;
      courier.x += dx*step; courier.y += dy*step;
      courier.facing = Math.abs(dx)>Math.abs(dy) ? dx>0?'right':'left' : dy>0?'down':'up';
      remaining -= step; if (step >= d-.001) route.path.shift();
    }
    return distance(courier,target) <= 1;
  }
  tick(gameMinutes: number) {
    if (this.state.speed <= 0 || !Number.isFinite(gameMinutes) || gameMinutes <= 0) return;
    const now = this.state.minutes, night = nightId(now);
    for (const [id,attempt] of Object.entries(this.data.attempts)) {
      const actor = this.state.players[id], place = building(attempt.buildingId);
      if (!actor || this.unavailable(actor) || !place || actor.zone !== 'town' || distance(actor,attempt.origin) > .35 || distance(actor,place.door) > 2.5 || !isNight(now) || attempt.night !== night) {this.cancelAttempt(id);continue;}
      if (now < attempt.completeAt) continue;
      const opened = this.data.opened[place.id];
      this.data.opened[place.id] = {night,by:[...new Set([...(opened?.night===night ? opened.by : []),id])]};
      delete this.data.attempts[id];
      actor.activity = 'Night lock opened';
      this.hooks.say(id, `${place.name} is open until 06:00. Enter and find the small valuables cache. Police may investigate.`);
    }
    for (const order of this.data.deliveries) {
      if (!order.courier) continue;
      if (order.status === 'outbound') {
        const actor = this.state.players[order.playerId];
        if (!actor) {this.refund(order,'The recipient is unavailable.');continue;}
        if (actor.online === false) {order.expiresAt+=gameMinutes;continue;}
        if (now > order.expiresAt) {this.refund(order,'The visiting courier could not complete the handoff.');continue;}
        const target = this.exterior(actor);
        if (!target) continue;
        order.meetingPoint = {...target};
        const reached = this.walk(order,target,gameMinutes);
        if (reached && actor.zone === 'town' && !actor.vehicle && !this.unavailable(actor,true) && distance(actor,order.courier) <= 2.4) {
          actor.inventory[order.item] = (actor.inventory[order.item] || 0)+order.quantity;
          order.deliveredAt=now;order.status='leaving';order.updatedAt=now;this.routes.delete(order.id);
          this.hooks.say(actor.id, `${UNDERWORLD_ITEMS[order.item].name} delivered to Inventory (I). The visiting courier is leaving town.`);
        }
      } else {
        const edge = order.returnPoint || this.edge(order.courier);
        if (this.walk(order,edge,gameMinutes) || now-order.updatedAt > 120) {
          delete order.courier;this.routes.delete(order.id);
          if(order.status==='leaving')order.status='delivered';
          order.updatedAt=now;
        }
      }
    }
    const live=this.data.deliveries.filter(order=>!!order.courier || order.status==='outbound');
    const history=this.data.deliveries.filter(order=>!order.courier&&order.status!=='outbound'&&now-order.updatedAt<1440).slice(-80);
    this.data.deliveries=[...history,...live];
    for(const [id,opened] of Object.entries(this.data.opened)) if(opened.night<night-1)delete this.data.opened[id];
    for(const [id,loot] of Object.entries(this.data.loot)) if(loot.night<night-1)delete this.data.loot[id];
  }
}
