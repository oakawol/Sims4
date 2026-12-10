import type { Actor, WorldState } from '../shared/types';
import { building } from '../shared/world';
import { onShift, propDistance, shiftAt } from '../shared/work';
import { activeTaxiRide, taxiQuote } from '../shared/taxis';
import { alcoholLevel, canServeDrinks, DRINKS, drinkInventoryKey, intoxicationLabel, NIGHTLIFE_VENUES, nightlifeVenue, venueHours, venueOpen } from '../shared/nightlife';
import './nightlife.css';

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]!));
const money = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const clock = (n: number) => n > 0 && n % 1440 === 0 ? '24:00' : `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
function actionProblem(state: WorldState, actor: Actor, connected: boolean): string {
  if (!connected || actor.online === false) return 'Reconnect to use nightlife services.';
  if (state.speed <= 0) return 'Resume the town clock first.';
  if (actor.ridingVehicleId) return 'Your taxi controls are in Taxi.';
  if (actor.jailUntil > state.minutes || actor.hospitalUntil > state.minutes || actor.needs.health < 15 || (actor.intoxication?.blackoutUntil || 0) > state.minutes) return 'Recover before going out or drinking.';
  if (actor.vehicle || actor.taskUntil) return 'Park and leave your vehicle, or finish your task first.';
  return '';
}
export function renderAlcoholStatus(actor: Actor, at: number): string {
  const level = Math.ceil(alcoholLevel(actor, at));
  if (!level && (actor.intoxication?.hangoverUntil || 0) <= at && (actor.intoxication?.blackoutUntil || 0) <= at) return '';
  return `<div class="intoxication-card" data-alcohol-level="${level}"><strong>${esc(intoxicationLabel(actor, at))}${level ? ` · ${level}/100` : ''}</strong><span class="intoxication-track"><i style="width:${level}%"></i></span><small>${level >= 45 ? 'Driving risks arrest and crashes. Book a taxi in Taxi.' : 'Alcohol fades slowly with game time. Water and lime soda sober you a little.'}</small></div>`;
}
export function renderDrinkInventory(state: WorldState, actor: Actor, connected: boolean): string {
  const drinks = Object.entries(DRINKS).filter(([id]) => (actor.inventory[drinkInventoryKey(id)] || 0) > 0);
  if (!drinks.length) return '';
  const unavailable = actionProblem(state, actor, connected);
  const onDuty = onShift(actor, state.minutes, Object.keys(state.npcs).indexOf(actor.id));
  return `<div class="section-heading"><h3>Bar drinks</h3><span>Carried · drink when ready</span></div>${drinks.map(([id, drink]) => {
    const problem = unavailable || (drink.alcohol && onDuty ? 'Finish your shift before drinking alcohol.' : drink.alcohol && actor.zone === 'town' ? 'Take your drink inside a venue or home first.' : '');
    return `<article class="product-card inventory-item" data-inventory-item="${drinkInventoryKey(id)}"><span class="product-icon drink-symbol">${drink.emoji}</span><div><strong>${esc(drink.name)}</strong><small>${actor.inventory[drinkInventoryKey(id)]} carried · ${drink.alcohol ? `Tipsy +${drink.alcohol} when drunk` : `Water +${drink.water} · Tipsy −${drink.sober}`}</small>${problem ? `<small>${esc(problem)}</small>` : ''}</div><button type="button" class="btn buy-button" data-action="drink" data-item="${id}" aria-label="Drink ${esc(drink.name)}" ${problem ? 'disabled' : ''}>${drink.alcohol ? `Drink +${drink.alcohol}` : 'Drink'}</button></article>`;
  }).join('')}`;
}
export function renderNightlife(state: WorldState, actor: Actor, connected: boolean): string {
  const local = nightlifeVenue(actor.zone), open = venueOpen(actor.zone, state.minutes), index = Object.keys(state.npcs);
  const bartender = [...Object.values(state.npcs), ...Object.values(state.players)].find(staff => canServeDrinks(staff,actor.zone,state.minutes,onShift(staff,state.minutes,index.indexOf(staff.id))));
  const unavailable = actionProblem(state, actor, connected);
  const props = state.furniture[actor.zone] || building(actor.zone)?.interior.props || [];
  const counter = props.find(prop => prop.kind === 'counter'), floor = props.find(prop => prop.kind === 'dancefloor');
  const seated = !!actor.leisure?.seated && actor.leisure.venueId === actor.zone;
  const orderProblem = unavailable || (!open ? 'The venue is closed.' : !bartender ? 'A sober bartender must be on duty.' : !seated && (!counter || propDistance(actor, counter) > 3) ? 'Walk up to the bar counter, or sit at a table, to order.' : '');
  const danceProblem = unavailable || !open || !floor || propDistance(actor, floor) > 3;
  const ride = state.taxiRides?.find(ride => ride.passengerId === actor.id && activeTaxiRide(ride));
  const quote = taxiQuote(state, actor, actor.home);
  const canBook = connected && actor.online !== false && state.speed > 0 && (actor.intoxication?.blackoutUntil || 0) <= state.minutes && quote.ready && actor.cash + actor.bank >= quote.fare;
  const menu = local ? `<section class="nightlife-menu" aria-label="Bar drinks menu"><div class="section-heading"><h3>${esc(building(actor.zone)?.name || local.name)}</h3><span>${open ? bartender ? `${esc(bartender.name.split(' ')[0])} on duty` : 'Waiting for bartender' : 'Closed'}</span></div><p class="muted small-text">${venueHours(actor.zone)} · ${seated ? 'You are seated — staff will serve drinks at your table.' : 'Order beside the bar counter, or sit at a table (E on a chair) for table service.'} Tap Buy & drink and staff serve it straight away — Tipsy rises at once.</p>${orderProblem ? `<p role="status" class="muted small-text" data-nightlife-status>${esc(orderProblem)}</p>` : ''}${Object.entries(DRINKS).map(([id, drink]) => {
    const stock = state.stock[actor.zone]?.[drinkInventoryKey(id)] || 0, refused = drink.alcohol > 0 && alcoholLevel(actor, state.minutes) >= 75;
    return `<article class="product-card drink-product" data-drink="${id}"><span class="product-icon drink-symbol">${drink.emoji}</span><div><strong>${esc(drink.name)}</strong><small>${drink.alcohol ? `Tipsy +${drink.alcohol}` : `Alcohol free · Water +${drink.water} · Tipsy −${drink.sober}`} · ${stock} available</small></div><button type="button" class="btn buy-button" data-action="buy-drink" data-consume="1" data-item="${id}" aria-label="Buy and drink ${esc(drink.name)}" ${orderProblem || stock < 1 || refused || actor.cash < drink.price ? 'disabled' : ''}>Buy &amp; drink ${money(drink.price)}</button></article>`;
  }).join('')}${actor.zone === 'nightclub' ? `<button type="button" class="btn btn-full" data-action="dance" ${danceProblem ? 'disabled' : ''}>Dance on the club floor</button>${open && !unavailable && danceProblem ? '<p class="muted small-text">Walk onto the dance floor to dance.</p>' : ''}` : ''}${seated ? '<button type="button" class="btn btn-quiet btn-full" data-action="nightlife-stand">Stand up from table</button>' : ''}<button type="button" class="btn btn-quiet btn-full" data-action="leave-venue" ${unavailable ? 'disabled' : ''}>Walk home</button>${ride ? '<button type="button" class="btn btn-full" data-action="app" data-app="travel">View your taxi in Taxi</button>' : `<button type="button" class="btn btn-full" data-action="book-taxi-home" ${canBook ? '' : 'disabled'}>Book a taxi home</button>`}</section>` : '';
  return `<div class="nightlife-hero"><span class="eyebrow">AFTER HOURS</span><h2>Your evening starts here.</h2><p>Meet neighbours after work, choose a drink, or dance until closing. Soft drinks are always an option.</p></div>${renderAlcoholStatus(actor, state.minutes)}${menu}${renderDrinkInventory(state, actor, connected)}<div class="section-heading"><h3>Tonight in town</h3><span>Bar · pub · club</span></div>${Object.entries(NIGHTLIFE_VENUES).map(([id, venue]) => `<button type="button" class="place-row nightlife-place" data-action="waypoint" data-id="${id}"><span class="nightlife-place-icon">${id === 'nightclub' ? '♫' : id === 'pub' ? '🍻' : '🍸'}</span><span><strong>${esc(building(id)?.name || venue.name)}</strong><small>${venueHours(id)} · ${venueOpen(id, state.minutes) ? 'Open' : 'Closed'}</small></span><span aria-hidden="true">→</span></button>`).join('')}<div class="tip-card nightlife-note"><p>Tipsy at 20 · drunk at 45 · heavily drunk at 75. Alcohol fades by 8 points per game hour; water (−6) and lime soda (−8) sober you a little. Heavy drinking can cause a hangover or medical blackout. Use Taxi app.</p></div>`;
}
export function residentScheduleSummary(actor: Actor, at: number): string {
  if (actor.online !== undefined) return actor.online ? 'Online in your town' : 'Away';
  const active = shiftAt(actor, at);
  if (active) return `On duty until ${clock(active.end - active.day * 1440)}${active.day < Math.floor(at / 1440) ? ' · overnight shift' : ''}`;
  const roster = actor.npcRoster, day = Math.floor(at / 1440), shift = roster?.[((day % 7) + 7) % 7];
  if (roster) return shift ? `${clock(shift[0])}–${clock(shift[1])} duty · free outside work and rest` : 'Day off · free time around meals and rest';
  return actor.shift ? `${clock(actor.shift[0])}–${clock(actor.shift[1])} duty · ${actor.workdays ?? 6} days/week` : 'Free today';
}
export function renderResidentRoster(actor: Actor, at: number): string {
  if (actor.online !== undefined) return '';
  const names = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  return `<details class="resident-roster" data-resident-id="${esc(actor.id)}"><summary>Weekly routine · ${esc(residentScheduleSummary(actor, at))}</summary>${actor.npcRoster ? `<div class="roster-days">${names.map((name, i) => `<span><b>${name}</b>${actor.npcRoster![i] ? `${clock(actor.npcRoster![i]![0])}–${clock(actor.npcRoster![i]![1])}` : 'Day off'}</span>`).join('')}</div>` : ''}<p>Meals, travel and eight hours of sleep fit around duty. Overnight shifts belong to the day they start. Off-duty neighbours may visit the bar, pub, club or gardens.</p></details>`;
}
