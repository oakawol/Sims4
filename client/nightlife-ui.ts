import type { Actor, WorldState } from '../shared/types';
import { building } from '../shared/world';
import { onShift } from '../shared/work';
import { alcoholLevel, DRINKS, drinkInventoryKey, intoxicationLabel, NIGHTLIFE_VENUES, nightlifeVenue, venueHours, venueOpen } from '../shared/nightlife';
import './nightlife.css';

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]!));
const money = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const clock = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export function renderAlcoholStatus(actor: Actor, at: number): string {
  const level = Math.ceil(alcoholLevel(actor, at));
  if (!level && (actor.intoxication?.hangoverUntil || 0) <= at && (actor.intoxication?.blackoutUntil || 0) <= at) return '';
  return `<div class="intoxication-card" data-alcohol-level="${level}"><strong>${esc(intoxicationLabel(actor, at))}${level ? ` · ${level}/100` : ''}</strong><span class="intoxication-track"><i style="width:${level}%"></i></span><small>${level >= 45 ? 'Driving risks arrest and crashes. Book a taxi in Travel.' : 'Alcohol clears with game time. Water and coffee restore needs.'}</small></div>`;
}
export function renderDrinkInventory(state: WorldState, actor: Actor, connected: boolean): string {
  const drinks = Object.entries(DRINKS).filter(([id]) => (actor.inventory[drinkInventoryKey(id)] || 0) > 0);
  if (!drinks.length) return '';
  const unavailable = !connected || state.speed <= 0 || actor.vehicle || actor.taskUntil || actor.jailUntil > state.minutes || actor.hospitalUntil > state.minutes || actor.needs.health < 15;
  return `<div class="section-heading"><h3>Bar drinks</h3><span>Carried · drink when ready</span></div>${drinks.map(([id, drink]) => `<article class="product-card inventory-item" data-inventory-item="${drinkInventoryKey(id)}"><span class="product-icon drink-symbol">${drink.emoji}</span><div><strong>${esc(drink.name)}</strong><small>${actor.inventory[drinkInventoryKey(id)]} carried · ${drink.alcohol ? `Alcohol +${drink.alcohol}` : `Water +${drink.water}`}</small></div><button type="button" class="btn buy-button" data-action="drink" data-item="${id}" aria-label="Drink ${esc(drink.name)}" ${unavailable ? 'disabled' : ''}>Drink</button></article>`).join('')}`;
}
export function renderNightlife(state: WorldState, actor: Actor, connected: boolean): string {
  const local = nightlifeVenue(actor.zone), open = venueOpen(actor.zone, state.minutes), index = Object.keys(state.npcs);
  const bartender = [...Object.values(state.npcs), ...Object.values(state.players)].find(staff => staff.workplace === actor.zone && staff.zone === actor.zone
    && (staff.job === 'Bartender' || staff.role === 'bartender') && staff.online !== false && staff.needs.health >= 30 && staff.jailUntil <= state.minutes
    && staff.hospitalUntil <= state.minutes && alcoholLevel(staff, state.minutes) < 20 && onShift(staff, state.minutes, index.indexOf(staff.id)));
  const unavailable = !connected || state.speed <= 0 || !open || !bartender || actor.vehicle || actor.taskUntil || actor.jailUntil > state.minutes || actor.hospitalUntil > state.minutes || actor.needs.health < 15;
  const menu = local ? `<section class="nightlife-menu" aria-label="Bar drinks menu"><div class="section-heading"><h3>${esc(building(actor.zone)?.name || local.name)}</h3><span>${open ? bartender ? `${esc(bartender.name.split(' ')[0])} on duty` : 'Waiting for bartender' : 'Closed'}</span></div><p class="muted small-text">${venueHours(actor.zone)} · Order beside the bar counter. Purchased drinks go into your bag.</p>${Object.entries(DRINKS).map(([id, drink]) => {
    const stock = state.stock[actor.zone]?.[drinkInventoryKey(id)] || 0, refused = drink.alcohol > 0 && alcoholLevel(actor, state.minutes) >= 75;
    return `<article class="product-card drink-product" data-drink="${id}"><span class="product-icon drink-symbol">${drink.emoji}</span><div><strong>${esc(drink.name)}</strong><small>${drink.alcohol ? `Alcohol +${drink.alcohol}` : `Alcohol free · Water +${drink.water}`} · ${stock} available</small></div><button type="button" class="btn buy-button" data-action="buy-drink" data-item="${id}" aria-label="Buy ${esc(drink.name)}" ${unavailable || stock < 1 || refused || actor.cash < drink.price ? 'disabled' : ''}>${money(drink.price)}</button></article>`;
  }).join('')}${actor.zone === 'nightclub' ? '<button type="button" class="btn btn-full" data-action="dance">Dance on the club floor</button>' : ''}<button type="button" class="btn btn-quiet btn-full" data-action="leave-venue">Walk home</button><button type="button" class="btn btn-full" data-action="book-taxi-home">Book a taxi home</button></section>` : '';
  return `<div class="nightlife-hero"><span class="eyebrow">AFTER HOURS</span><h2>Your evening starts here.</h2><p>Meet neighbours after work, choose a drink, or dance until closing. Soft drinks are always an option.</p></div>${renderAlcoholStatus(actor, state.minutes)}${menu}${renderDrinkInventory(state, actor, connected)}<div class="section-heading"><h3>Tonight in town</h3><span>Bar · pub · club</span></div>${Object.entries(NIGHTLIFE_VENUES).map(([id, venue]) => `<button type="button" class="place-row nightlife-place" data-action="waypoint" data-id="${id}"><span class="nightlife-place-icon">${id === 'nightclub' ? '♫' : id === 'pub' ? '🍻' : '🍸'}</span><span><strong>${esc(building(id)?.name || venue.name)}</strong><small>${venueHours(id)} · ${venueOpen(id, state.minutes) ? 'Open' : 'Closed'}</small></span><span aria-hidden="true">→</span></button>`).join('')}<div class="tip-card nightlife-note"><p>Tipsy at 20 · drunk at 45 · heavily drunk at 75. Alcohol fades by 12 points per game hour. Heavy drinking can cause a hangover or medical blackout. Use Travel for a taxi.</p></div>`;
}
export function residentScheduleSummary(actor: Actor, at: number): string {
  if (actor.online !== undefined) return actor.online ? 'Online in your town' : 'Away';
  const roster = actor.npcRoster, day = Math.floor(at / 1440), shift = roster?.[((day % 7) + 7) % 7];
  if (roster) return shift ? `${clock(shift[0])}–${clock(shift[1])} duty · free outside work and rest` : 'Day off · free time around meals and rest';
  return actor.shift ? `${clock(actor.shift[0])}–${clock(actor.shift[1])} duty · ${actor.workdays ?? 6} days/week` : 'Free today';
}
export function renderResidentRoster(actor: Actor, at: number): string {
  if (actor.online !== undefined) return '';
  const names = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  return `<details class="resident-roster"><summary>Weekly routine · ${esc(residentScheduleSummary(actor, at))}</summary>${actor.npcRoster ? `<div class="roster-days">${names.map((name, i) => `<span><b>${name}</b>${actor.npcRoster![i] ? `${clock(actor.npcRoster![i]![0])}–${clock(actor.npcRoster![i]![1])}` : 'Day off'}</span>`).join('')}</div>` : ''}<p>Meals, travel and eight hours of sleep fit around duty. Off-duty neighbours may visit the bar, pub, club or gardens.</p></details>`;
}
