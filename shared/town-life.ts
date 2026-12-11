import type { Actor, Point, WorldState } from './types';
import { createGramPost } from './indoregram';

export type Weather = 'sunny' | 'rain' | 'heat' | 'cold' | 'fog';
export interface WeatherEffects{walkSpeed:number;vehicleSpeed:number;thirstRate:number;visibility:number;taxiDemand:number;taxiFareMultiplier:number;deliveryBoost:number;indoorPreference:number;umbrellaUseful:boolean}
export function weatherEffects(kind:Weather|string|undefined):WeatherEffects{
 switch(kind){
  case 'rain':return{walkSpeed:.78,vehicleSpeed:.88,thirstRate:.9,visibility:.72,taxiDemand:1.6,taxiFareMultiplier:1.25,deliveryBoost:.35,indoorPreference:.85,umbrellaUseful:true};
  case 'heat':return{walkSpeed:.94,vehicleSpeed:1,thirstRate:2.4,visibility:1,taxiDemand:1.25,taxiFareMultiplier:1.1,deliveryBoost:.1,indoorPreference:.6,umbrellaUseful:true};
  case 'fog':return{walkSpeed:.92,vehicleSpeed:.8,thirstRate:1,visibility:.45,taxiDemand:1.3,taxiFareMultiplier:1.15,deliveryBoost:.05,indoorPreference:.7,umbrellaUseful:false};
  case 'cold':return{walkSpeed:.96,vehicleSpeed:.97,thirstRate:.85,visibility:.95,taxiDemand:1.1,taxiFareMultiplier:1.05,deliveryBoost:.05,indoorPreference:.75,umbrellaUseful:false};
  default:return{walkSpeed:1,vehicleSpeed:1,thirstRate:1,visibility:1,taxiDemand:1,taxiFareMultiplier:1,deliveryBoost:0,indoorPreference:.2,umbrellaUseful:false};
 }}
/** Season a weather kind belongs to (rain=monsoon/baaris h, heat=garmi,
    cold/fog=sardi). weatherForDay reports the calendar season instead,
    so a sunny break inside monsoon week is still monsoon. */
export type Season = 'monsoon' | 'summer' | 'winter' | 'pleasant';
export function seasonForWeather(kind: Weather|string|undefined): Season {
  return kind === 'rain' ? 'monsoon' : kind === 'heat' ? 'summer' : kind === 'cold' || kind === 'fog' ? 'winter' : 'pleasant';
}
export const isMonsoonDay = (day: number) => weatherForDay(day).kind === 'rain';
/** Season-length weather spells (QA B6): weather is NOT a fixed 5-day
 *  sunny/rain/heat/cold/fog rotation. The year is four 7-day seasons
 *  (28-day cycle, matching the festival calendar so every season is
 *  reachable in a normal playthrough): pleasant -> summer (garmi) ->
 *  monsoon (baarish) -> winter (sardi). Inside a season the sky is
 *  decided in 2-day spells, hashed deterministically from the spell,
 *  so monsoon brings multi-day rain spells with sunny breaks, summer
 *  is mostly heat, winter mostly cold/fog. Pure function of the day:
 *  same day always gives same weather, no RNG state to save. */
export const SEASON_LENGTH_DAYS = 7;
export const SEASON_CYCLE_DAYS = SEASON_LENGTH_DAYS * 4;
const SEASON_ORDER: Season[] = ['pleasant', 'summer', 'monsoon', 'winter'];
export function seasonForDay(day: number): Season {
  const d = ((Math.floor(day) % SEASON_CYCLE_DAYS) + SEASON_CYCLE_DAYS) % SEASON_CYCLE_DAYS;
  return SEASON_ORDER[Math.floor(d / SEASON_LENGTH_DAYS)];
}
const SEASON_WEATHER: Record<Season, [Weather, number][]> = {
  pleasant: [['sunny', .85], ['heat', 1]],
  summer: [['heat', .75], ['sunny', .95], ['rain', 1]],
  monsoon: [['rain', .65], ['sunny', .9], ['fog', 1]],
  winter: [['cold', .55], ['fog', .8], ['sunny', 1]],
};
function spellHash(cycle: number, seasonIdx: number, spell: number): number {
  let h = 2166136261 ^ Math.imul(cycle + 1, 16777619) ^ Math.imul(seasonIdx + 3, 2654435761) ^ Math.imul(spell + 7, 40503);
  h ^= h >>> 16; h = Math.imul(h, 2246822519); h ^= h >>> 13; h = Math.imul(h, 3266489917); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const weatherCache = new Map<number, { kind: Weather; tempC: number; season: Season } & WeatherEffects>();
export function weatherForDay(day: number): { kind: Weather; tempC: number; season: Season } & WeatherEffects {
  // Pure function of the day, called per resident per step in needs().
  // Return a copy so callers storing/mutating the result cannot poison it.
  let cached = weatherCache.get(day);
  if (!cached) {
    const d = Math.floor(day);
    const season = seasonForDay(d);
    const cycle = Math.floor(d / SEASON_CYCLE_DAYS);
    const dayInSeason = ((d % SEASON_LENGTH_DAYS) + SEASON_LENGTH_DAYS) % SEASON_LENGTH_DAYS;
    const spell = Math.floor(dayInSeason / 2); // 2-day spells: rain/heat/cold runs, not daily flips
    const r = spellHash(cycle, SEASON_ORDER.indexOf(season), spell);
    const kind = SEASON_WEATHER[season].find(([, upto]) => r < upto)![0];
    const base = kind === 'heat' ? 42 : kind === 'cold' ? 12 : kind === 'rain' ? 26 : kind === 'fog' ? 18 : 31;
    const tempC = base + Math.floor(spellHash(cycle, spell, SEASON_ORDER.indexOf(season)) * 5) - 2;
    cached = { kind, tempC, season, ...weatherEffects(kind) };
    if (weatherCache.size > 64) weatherCache.clear();
    weatherCache.set(day, cached);
  }
  return { ...cached };
}

/** Rain sickness (baarish me bheegne se sardi-bukhar): walking outdoors
    in monsoon rain without an umbrella or vehicle soaks a resident.
    After RAIN_SICK_WET_MINUTES cumulative wet minutes in a spell they
    fall sick for ~12 game-hours (health/energy drain, slower recovery);
    drying off indoors/under cover/umbrella decays the soak, so short
    dashes through rain are safe. Deterministic, no RNG. */
export const RAIN_SICK_WET_MINUTES = 60;
export const RAIN_SICK_DURATION_MINUTES = 720;
export function tickRainExposure(actor: Actor, gm: number, kind: Weather|string|undefined, now: number): boolean {
  actor.hasUmbrella = (actor.inventory?.umbrella || 0) > 0;
  if (!(gm > 0)) return false;
  if (actor.rainSickness && now >= actor.rainSickness.until) delete actor.rainSickness;
  actor.hasFever = !!actor.rainSickness;
  const exposed = kind === 'rain' && actor.zone === 'town' && !actor.vehicle && !actor.ridingVehicleId
    && !(actor.inventory?.umbrella > 0) && actor.activity !== 'Sleeping';
  const soak = actor.rainExposure ??= { wetMinutes: 0 };
  if (exposed) {
    soak.wetMinutes += gm;
    actor.needs.hygiene = clampNeed(actor.needs.hygiene - gm * .06);
  } else {
    soak.wetMinutes = Math.max(0, soak.wetMinutes - gm * .5);
  }
  if (actor.rainSickness) {
    actor.needs.health = clampNeed(actor.needs.health - gm * .015);
    actor.needs.energy = clampNeed(actor.needs.energy - gm * .02);
    return false;
  }
  if (exposed && soak.wetMinutes >= RAIN_SICK_WET_MINUTES) {
    soak.wetMinutes = 0;
    actor.rainSickness = { kind: 'sardi-bukhar', since: now, until: now + RAIN_SICK_DURATION_MINUTES };
    actor.hasFever = true;
    actor.needs.health = clampNeed(actor.needs.health - 12);
    actor.needs.energy = clampNeed(actor.needs.energy - 10);
    actor.needs.hygiene = clampNeed(actor.needs.hygiene - 10);
    return true;
  }
  return false;
}

/* Dynamic Indian festivals: 28-day rotating calendar so every festival is
   reachable in a normal playthrough. Compact state in
   state.townLife.festival (optional, lazy-backfilled, capped). */
export type FestivalKind = 'rangpanchami' | 'garba' | 'diwali' | 'makar_sankranti' | 'anant_chaudas';
export interface FestivalDef {
  kind: FestivalKind; name: string; cycleDay: number;
  start: number; end: number; place: string; revenueBoost: number;
  headline: string; body: string; caption: string; activity: string;
  hashtag: string; outfitId: string;
}
export const FESTIVAL_CYCLE_DAYS = 28;
export const FESTIVALS: FestivalDef[] = [
  { kind: 'rangpanchami', name: 'Rangpanchami Gair', cycleDay: 5, start: 540, end: 840, place: 'rajwada', revenueBoost: 1.35,
    headline: 'Rangpanchami Gair: Rajwada-Sarafa gulal se rang gaya',
    body: 'Indore ki mashhoor Rangpanchami Gair Rajwada aur Sarafa ki galiyon me nikal rahi hai. Gulal ke baadal, dhol ki thaap aur bheed ka josh!',
    caption: 'Rangpanchami Gair! Rajwada pe gulal hi gulal. Bura na mano, Rangpanchami hai! #RangpanchamiIndore #Indore',
    activity: 'Playing Rangpanchami Gair with gulal', hashtag: '#RangpanchamiIndore', outfitId: 'festival-rangpanchami-kurta' },
  { kind: 'garba', name: 'Navratri Garba', cycleDay: 9, start: 1140, end: 1380, place: 'rajwada', revenueBoost: 1.4,
    headline: 'Navratri Garba: Rajwada par dandiya ki raat',
    body: 'Navratri ki shaam Rajwada ke aangan me garba ka gol ghum raha hai. Chaniya choli, dandiya ki takkar aur dhol ki thaap par pura mohalla naach raha hai!',
    caption: 'Navratri Garba night Rajwada pe! Dandiya aur dhol full josh me. #GarbaNight #Navratri #Indore',
    activity: 'Playing dandiya garba at Rajwada', hashtag: '#GarbaNight', outfitId: 'festival-chaniya-choli' },
  { kind: 'diwali', name: 'Diwali', cycleDay: 12, start: 1020, end: 1380, place: 'sarafa', revenueBoost: 1.5,
    headline: 'Diwali: Rajwada-Sarafa diye aur roshni se jagmag',
    body: 'Diwali ki shaam Rajwada, Sarafa aur mohallon ke darwazon par diye jal uthe hain. Sarafa aur cafe par jalebi-ladoo ki mithaas, aasmaan me aatishbaazi.',
    caption: 'Diwali ki roshni Rajwada pe. Diye, mithaas aur aatishbaazi! #IndoreDiwali #Indore',
    activity: 'Celebrating Diwali among the diyas', hashtag: '#IndoreDiwali', outfitId: 'festival-sherwani' },
  { kind: 'makar_sankranti', name: 'Makar Sankranti', cycleDay: 19, start: 600, end: 1020, place: 'rajwada', revenueBoost: 1.2,
    headline: 'Makar Sankranti: Rajwada ke upar patangon ka aasmaan',
    body: 'Makar Sankranti par Rajwada garden aur chhaton se patangein ud rahi hain. Til-gud ke laddoo aur kai po che ki goonj pure mohalle me hai.',
    caption: 'Makar Sankranti patangbaazi Rajwada garden se. Kai po che! #MakarSankranti #Indore',
    activity: 'Flying kites for Makar Sankranti', hashtag: '#MakarSankrantiIndore', outfitId: 'festival-kurta-pajama' },
  { kind: 'anant_chaudas', name: 'Anant Chaudas Jhanki', cycleDay: 26, start: 1140, end: 1410, place: 'sarafa', revenueBoost: 1.4,
    headline: 'Anant Chaudas Jhanki: roshan jhanki Rajwada se Sarafa ki ore',
    body: 'Ganesh Utsav ki Anant Chaudas jhanki roshniyon ke saath Rajwada se Sarafa ki taraf badh rahi hai. Bheed sadak kinare hai, police bandobast bhi tainaat hai.',
    caption: 'Anant Chaudas jhanki ki roshni. Ganpati Bappa Morya! #AnantChaudas #Indore',
    activity: 'Watching the Anant Chaudas jhanki', hashtag: '#AnantChaudasIndore', outfitId: 'festival-kurta-pajama' },
];
export function festivalForDay(day: number): FestivalDef | null {
  if (!Number.isFinite(day) || day < 1) return null;
  const cycle = ((Math.floor(day) % FESTIVAL_CYCLE_DAYS) + FESTIVAL_CYCLE_DAYS) % FESTIVAL_CYCLE_DAYS;
  return FESTIVALS.find(f => f.cycleDay === cycle) || null;
}
export function nextFestival(day: number): { def: FestivalDef; inDays: number } {
  for (let i = 1; i <= FESTIVAL_CYCLE_DAYS; i++) {
    const def = festivalForDay(day + i);
    if (def) return { def, inDays: i };
  }
  return { def: FESTIVALS[0], inDays: FESTIVAL_CYCLE_DAYS };
}
export interface FestivalState {
  kind: FestivalKind; name: string; day: number; active: boolean;
  participants: string[]; announced?: boolean; gramPosted?: boolean;
  boosted?: boolean; sweetsAt?: number;
  procession?: { x: number; y: number; progress: number };
  policePatrols?: number; venueFootfall?: number; venueRevenueBoost?: number;
}
export const GULAL_ZONES: { x: number; y: number; r: number; color: number }[] = [
  { x: 87, y: 74, r: 7, color: 0xe91e63 }, { x: 80, y: 76, r: 6, color: 0xff9800 },
  { x: 94, y: 76, r: 6, color: 0x9c27b0 }, { x: 102, y: 76, r: 6, color: 0x00bcd4 },
  { x: 119, y: 74, r: 7, color: 0x4caf50 },
];
export const GULAL_TINTS = [0xffb3d9, 0xffd9a0, 0xd9b3ff, 0xa0e8ff, 0xb3ffc9, 0xfff3a0];
export const JHANKI_ROUTE: Point[] = [{ x: 87, y: 74 }, { x: 102, y: 76 }, { x: 112, y: 76 }, { x: 119, y: 74 }];
export const FESTIVAL_GATHER_POINTS: Record<FestivalKind, { zone: string; point: Point }[]> = {
  rangpanchami: GULAL_ZONES.map(z => ({ zone: 'town', point: { x: z.x, y: z.y } })),
  garba: [{ zone: 'town', point: { x: 87, y: 74 } }, { zone: 'town', point: { x: 119, y: 74 } },
    { zone: 'rajwada', point: { x: 12, y: 10 } }, { zone: 'town', point: { x: 102, y: 76 } }],
  diwali: [{ zone: 'town', point: { x: 87, y: 74 } }, { zone: 'town', point: { x: 119, y: 74 } },
    { zone: 'sarafa', point: { x: 12, y: 14 } }, { zone: 'cafe', point: { x: 16, y: 20 } }],
  makar_sankranti: [{ zone: 'rajwada', point: { x: 12, y: 10 } }, { zone: 'town', point: { x: 59, y: 20 } },
    { zone: 'town', point: { x: 80, y: 76 } }, { zone: 'town', point: { x: 94, y: 76 } }],
  anant_chaudas: [{ zone: 'town', point: { x: 87, y: 76 } }, { zone: 'town', point: { x: 102, y: 76 } },
    { zone: 'town', point: { x: 119, y: 76 } }, { zone: 'town', point: { x: 102, y: 74 } }],
};
const hashId = (id: string, day: number) => {
  let h = 2166136261 ^ (day * 16777619);
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
};
const clampNeed = (v: number) => Math.max(0, Math.min(100, v));
export const minuteOfDay = (minutes: number) => ((minutes % 1440) + 1440) % 1440;
export function festivalActiveAt(def: FestivalDef, minutes: number): boolean {
  const m = minuteOfDay(minutes);
  return m >= def.start && m < def.end;
}
function processionAt(progress: number): Point {
  const clamped = Math.max(0, Math.min(1, progress));
  const segments = JHANKI_ROUTE.length - 1;
  const pos = clamped * segments;
  const i = Math.min(segments - 1, Math.floor(pos));
  const t = pos - i;
  const a = JHANKI_ROUTE[i], b = JHANKI_ROUTE[i + 1];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
export interface FestivalHooks { news: (title: string, body: string) => void }

/** Per-tick festival director. Cheap with no festival. Announces once
    (news + IndoreGram), boosts participants once, moves the jhanki,
    hands out Diwali sweets, tints gulal participants and anyone standing
    in a gulal zone. Never deletes or harms any NPC. */
export function tickFestivals(state: WorldState, hooks: FestivalHooks): FestivalState | null {
  state.townLife ??= {};
  const day = Math.floor(state.minutes / 1440);
  const def = festivalForDay(day);
  const tomorrow = festivalForDay(day + 1);
  if (tomorrow && state.townLife.festivalAdvanceDay !== day + 1) {
    state.townLife.festivalAdvanceDay = day + 1;
    hooks.news(`Kal hai ${tomorrow.name}!`, `${tomorrow.body} Community Aid Bhavan par notice lag gaya hai — Rang Tailors par tyohar ke kapde mil rahe hain, IndoreGram par ${tomorrow.hashtag} trending rahega.`);
  }
  if (!def) {
    if (state.townLife.festival) delete state.townLife.festival;
    state.townLife.activeFestival = null;
    return null;
  }
  state.townLife.activeFestival = def.kind;
  let fest = state.townLife.festival as FestivalState | undefined;
  if (!fest || fest.day !== day || fest.kind !== def.kind) {
    fest = state.townLife.festival = { kind: def.kind, name: def.name, day, active: false, participants: [] };
  }
  fest.active = festivalActiveAt(def, state.minutes);
  if (!fest.active) return fest;
  if (!fest.announced) { fest.announced = true; hooks.news(def.headline, def.body); }
  if (!fest.participants.length) {
    fest.participants = Object.values(state.npcs)
      .filter(n => n.needs.health > 25 && !n.jailUntil && !n.hospitalUntil && hashId(n.id, day) % 100 < 45)
      .slice(0, 24).map(n => n.id);
  }
  if (!fest.boosted) {
    fest.boosted = true;
    fest.venueRevenueBoost = def.revenueBoost;
    fest.venueFootfall = Object.values(state.npcs).filter(n => ['bar', 'pub', 'nightclub'].includes(n.zone)).length + Math.ceil(fest.participants.length / 2);
    for (const id of fest.participants) {
      const npc = state.npcs[id];
      if (!npc) continue;
      npc.needs.social = clampNeed(npc.needs.social + 18 + (npc.outfitId === def.outfitId ? 8 : 0));
      npc.needs.energy = clampNeed(npc.needs.energy + 6);
      if (def.kind === 'rangpanchami') {
        npc.festival = { day, kind: def.kind, until: day * 1440 + def.end, tint: GULAL_TINTS[hashId(id, day) % GULAL_TINTS.length] };
      }
    }
  }
  if (!fest.gramPosted && state.indoreGram) {
    fest.gramPosted = true;
    for (const author of fest.participants.map(id => state.npcs[id]).filter(Boolean).slice(0, 3)) {
      createGramPost(state, author, { caption: def.caption, category: 'buzz', kind: 'moment' });
    }
  }
  if (def.kind === 'anant_chaudas') {
    const progress = (minuteOfDay(state.minutes) - def.start) / Math.max(1, def.end - def.start);
    const pos = processionAt(progress);
    fest.procession = { x: Math.round(pos.x * 10) / 10, y: Math.round(pos.y * 10) / 10, progress: Math.round(progress * 1000) / 1000 };
    fest.policePatrols = Object.values(state.npcs)
      .filter(n => n.role === 'police' && n.zone === 'town' && Math.hypot(n.x - pos.x, n.y - pos.y) < 18).length;
  }
  if (def.kind === 'diwali' && (fest.sweetsAt == null || state.minutes - fest.sweetsAt >= 60)) {
    fest.sweetsAt = state.minutes;
    for (const actor of [...Object.values(state.npcs), ...Object.values(state.players)]) {
      if (actor.zone === 'sarafa' || actor.zone === 'cafe') {
        actor.inventory.jalebi = (actor.inventory.jalebi || 0) + 1;
        actor.inventory.ladoo = (actor.inventory.ladoo || 0) + 1;
        actor.needs.hunger = clampNeed(actor.needs.hunger + 8);
        actor.needs.social = clampNeed(actor.needs.social + 5);
      }
    }
  }
  if (def.kind === 'rangpanchami') {
    for (const actor of [...Object.values(state.players), ...Object.values(state.npcs)]) {
      if (actor.zone !== 'town' || actor.festival?.day === day) continue;
      if (GULAL_ZONES.some(z => Math.hypot(actor.x - z.x, actor.y - z.y) <= z.r)) {
        actor.festival = { day, kind: def.kind, until: day * 1440 + def.end, tint: GULAL_TINTS[hashId(actor.id, day) % GULAL_TINTS.length] };
        actor.needs.social = clampNeed(actor.needs.social + 10);
      }
    }
  }
  return fest;
}
export type FestivalGoal = (actor: Actor, zone: string, point: Point, activity: string) => void;
/** NPC brain hook: off-shift participants walk to gathering points and
    celebrate. On-shift/jailed/hospitalised/unwell NPCs are never pulled. */
export function festivalThink(state: WorldState, actor: Actor, setGoal: FestivalGoal, onShift: boolean): boolean {
  const day = Math.floor(state.minutes / 1440);
  const def = festivalForDay(day);
  if (!def || !festivalActiveAt(def, state.minutes)) return false;
  if (onShift || actor.jailUntil || actor.hospitalUntil || actor.needs.health <= 25) return false;
  if (actor.vehicle || actor.ridingVehicleId || actor.urgentNeed) return false;
  const fest = state.townLife?.festival as FestivalState | undefined;
  if (!(fest?.participants.includes(actor.id) || hashId(actor.id, day) % 100 < 45)) return false;
  const spots = FESTIVAL_GATHER_POINTS[def.kind];
  const spot = spots[hashId(actor.id, day) % spots.length];
  const point = { x: spot.point.x + (hashId(actor.id + 'j', day) % 5) - 2, y: spot.point.y + (hashId(actor.id + 'k', day) % 5) - 2 };
  if (actor.zone === spot.zone && Math.hypot(actor.x - point.x, actor.y - point.y) < 2.5) {
    actor.activity = def.activity;
    actor.needs.social = clampNeed(actor.needs.social + 2);
    return true;
  }
  setGoal(actor, spot.zone, point, def.activity);
  return true;
}
export function townEventForDay(day: number) {
  const festival = festivalForDay(day);
  if (festival) return { name: festival.name, revenueBoost: festival.revenueBoost, place: festival.place, festival: festival.kind };
  const events = ['Market Day', 'Festival Evening', 'Cricket Gathering', 'Food Street Night'];
  return day % 3 === 0 ? { name: events[Math.abs(day) % events.length], revenueBoost: 1.25, place: 'sarafa' } : null;
}
export interface Animal { id: string; kind: string; x: number; y: number; zone: string }
export function createAnimals(): Animal[] {
  return Array.from({ length: 12 }, (_, i) => ({ id: 'animal' + i, kind: i % 3 === 0 ? 'cow' : i % 3 === 1 ? 'dog' : 'bird', x: 20 + i * 5, y: 30 + (i % 4) * 8, zone: 'town' }));
}
export function tickAnimals(animals: Animal[] | undefined, tick: number) {
  if(!animals)return; animals.forEach((a, i) => {
    if ((tick + i) % 4 !== 0) return;
    a.x = Math.max(2, Math.min(158, a.x + ((i % 3) - 1)));
    a.y = Math.max(2, Math.min(102, a.y + ((i % 2) ? 1 : -1)));
  });
}
export function townNews(day: number, items: string[]) {
  const w = weatherForDay(day);
  const e = townEventForDay(day);
  const upcoming = nextFestival(day);
  return ['Weather: ' + w.kind + ' ' + w.tempC + 'C (' + w.season + ')', ...(e ? ['Event: ' + e.name] : []),
    'Agla tyohar: ' + upcoming.def.name + ' (' + upcoming.inDays + ' din me)', ...items];
}
