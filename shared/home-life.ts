import type { Actor, Point, Prop, WorldState } from './types';
import { assignedBed } from './beds';
import { flatAssignment, isApartmentBuilding } from './flats';

/**
 * Home living-room layout + distributed home activities.
 *
 * The television used to be dropped on the nearest free tile to the sofa,
 * which put it beside the sofa, and every resident "relaxed" standing at
 * the same sofa anchor. This module instead:
 *  - places the TV directly in front of the sofa (north side preferred,
 *    south side when the north side is occupied) with viewing distance,
 *  - adds dining chairs, a reading chair, a bookshelf and bedside tables
 *    where they fit without overlapping or blocking the exit aisle,
 *  - derives distinct activity spots (sofa/TV seats, PC desk, reading
 *    chair, kitchen counter, dining chairs, plants, bed) that residents
 *    reserve individually, so housemates spread around the home.
 */

export type HomeSpotKind = 'tv' | 'pc' | 'book' | 'kitchen' | 'dining' | 'plant' | 'nap';
export interface HomeSpot {
  id: string;
  kind: HomeSpotKind;
  activity: string;
  point: Point;
  facing: 'up' | 'down' | 'left' | 'right';
  propId: string;
  seated: boolean;
  /** Prop the actor physically sits on (sofa/chair), for seatedAt. */
  seatPropId?: string;
  /** Apartment flat this spot belongs to; only that household may use it. */
  flatId?: string;
}

const NON_SOLID = ['door', 'plant', 'cell', 'loot', 'secretGate', 'gangStairs', 'dancefloor'];
export const propOverlap = (a: Prop, b: Prop) =>
  a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;
const solidOverlap = (candidate: Prop, props: Prop[]) =>
  props.some(p => p.id !== candidate.id && !NON_SOLID.includes(p.kind) && propOverlap(candidate, p));

const hash = (text: string) => [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Decor names vary per household so homes do not read identically. */
const TV_NAMES = ['Living room television', 'Family television', 'Wall television', 'Drawing room television'];
const SHELF_NAMES = ['Family bookshelf', 'Books and photographs', 'Reading shelf', 'Household library'];

/**
 * Canonical living-room additions for a home's existing props.
 * Pure: returns only the props to add (TV, dining chairs, reading chair,
 * bookshelf, bedside tables), each checked against overlap and bounds.
 */
export function homeLivingProps(id: string, props: Prop[], width = 24, height = 18): Prop[] {
  const additions: Prop[] = [];
  const all = () => [...props, ...additions];
  const bathTop = props.find(p => p.id.endsWith(':bath-top'));
  const fits = (candidate: Prop) =>
    candidate.x >= 1 && candidate.y >= 0.5 &&
    candidate.x + (candidate.w || 1) <= width - 1 &&
    candidate.y + (candidate.h || 1) <= height - 0.5 &&
    // Never block the washroom or the south exit aisle.
    !(bathTop && candidate.x < bathTop.x + 4.6 && candidate.x + (candidate.w || 1) > bathTop.x - 0.6 &&
      candidate.y < bathTop.y + 7.6 && candidate.y + (candidate.h || 1) > bathTop.y - 0.6) &&
    !(candidate.y >= 14.5 && candidate.x + (candidate.w || 1) > 10.5 && candidate.x < 13.5) &&
    // Doorway markers are non-solid for walking, but furniture placed in
    // one still blocks the opening visually and physically (Yadav House
    // TV sat in the bedroom doorway, north of its sofa).
    !all().some(p => p.kind === 'door' && propOverlap(candidate, p)) &&
    !solidOverlap(candidate, all());
  const add = (candidate: Prop) => { if (fits(candidate) && !all().some(p => p.id === candidate.id)) additions.push(candidate); };

  const sofa = props.find(p => p.id.endsWith(':sofa')) || props.find(p => p.kind === 'sofa' && /sofa/i.test(p.name)) || props.find(p => p.kind === 'sofa');
  if (sofa && !props.some(p => p.kind === 'television')) {
    // TV in front of the sofa: centred on the sofa, one clear tile of
    // viewing distance. North first; south when north is occupied
    // (e.g. Khan House, where the family shelf sits north of the sofa).
    const tv: Prop = {
      id: `${id}:television`, kind: 'television',
      name: TV_NAMES[hash(id) % TV_NAMES.length],
      x: sofa.x + 0.5, y: sofa.y - 2, w: 2, h: 1,
    };
    const candidates: Prop[] = [];
    for (const dy of [-2, (sofa.h || 1) + 1]) {
      for (const dx of [0.5, 0, 1, -0.5, 1.5, -1, 2]) candidates.push({ ...tv, x: sofa.x + dx, y: sofa.y + dy });
    }
    const placed = candidates.find(c => fits(c));
    if (placed) additions.push(placed);
  }

  // Dining chairs around the dining table (south pair + north pair).
  const table = props.find(p => p.kind === 'table' && /dining/i.test(p.name));
  if (table && props.filter(p => /dining-chair/.test(p.id)).length < 4) {
    const seats: [string, number, number][] = [
      ['dining-chair1', table.x + 0.3, table.y + (table.h || 2) + 0.3],
      ['dining-chair2', table.x + 1.3, table.y + (table.h || 2) + 0.3],
      ['dining-chair3', table.x + 0.3, table.y - 1.1],
      ['dining-chair4', table.x + 1.3, table.y - 1.1],
    ];
    for (const [name, x, y] of seats) {
      add({ id: `${id}:${name}`, kind: 'chair', name: 'Dining chair', x, y, w: 0.8, h: 0.8 });
    }
    if (all().filter(p => /dining-chair/.test(p.id)).length < 4) {
      const sides: [string, number, number][] = [
        ['dining-chair5', table.x - 1.1, table.y + 0.6],
        ['dining-chair6', table.x + (table.w || 2) + 0.3, table.y + 0.6],
      ];
      for (const [name, x, y] of sides) {
        if (all().filter(p => /dining-chair/.test(p.id)).length >= 4) break;
        add({ id: `${id}:${name}`, kind: 'chair', name: 'Dining chair', x, y, w: 0.8, h: 0.8 });
      }
    }
  }

  // Bookshelf where a home has none, near the desk wall.
  if (!props.some(p => p.kind === 'shelf')) {
    const desk = props.find(p => p.kind === 'desk');
    const shelf: Prop = {
      id: `${id}:bookshelf`, kind: 'shelf', name: SHELF_NAMES[hash(id) % SHELF_NAMES.length],
      x: desk ? desk.x + 3 : 10, y: desk ? desk.y : 2, w: 3, h: 1,
    };
    const candidates = [shelf, { ...shelf, x: shelf.x - 6 }, { ...shelf, x: 2, y: 1.5 }, { ...shelf, x: width - 6, y: 1.5 }];
    const placed = candidates.find(c => fits(c));
    if (placed) additions.push(placed);
  }

  // Reading armchair beside the bookshelf / family shelf.
  const shelf = all().find(p => p.kind === 'shelf');
  if (shelf && !props.some(p => /armchair|reading-chair/.test(p.id))) {
    const chair: Prop = { id: `${id}:reading-chair`, kind: 'chair', name: 'Reading armchair', x: shelf.x + 0.4, y: shelf.y + 1.4, w: 1, h: 1 };
    const candidates = [chair, { ...chair, x: shelf.x + (shelf.w || 3) + 0.4, y: shelf.y }, { ...chair, x: shelf.x - 1.6, y: shelf.y + 0.2 }];
    const placed = candidates.find(c => fits(c) && !all().some(p => p.kind === 'chair' && Math.hypot(p.x - c.x, p.y - c.y) < 1.2));
    if (placed) additions.push(placed);
  }

  // Bedside table beside the first bed.
  if (!props.some(p => /bedside/.test(p.id))) {
    const candidates: Prop[] = [];
    for (const bed of props.filter(p => p.kind === 'bed')) {
      for (const [x, y] of [[bed.x + (bed.w || 2) + 0.3, bed.y], [bed.x - 1.3, bed.y], [bed.x + (bed.w || 2) + 0.3, bed.y + 1], [bed.x - 1.3, bed.y + 1]] as const) {
        candidates.push({ id: `${id}:bedside`, kind: 'table', name: 'Bedside table', x, y, w: 1, h: 1 });
      }
    }
    const placed = candidates.find(c => fits(c));
    if (placed) additions.push(placed);
  }
  return additions;
}

/**
 * Repair an existing home in place: move a generated TV that sits beside
 * the sofa to in front of it, and add any missing living props.
 * Returns true when something changed. Player-bought/moved custom items
 * (non-generated ids) are never touched.
 */
export function ensureHomeLiving(state: WorldState, id: string, width = 24, height = 18): boolean {
  const props = state.furniture[id];
  if (!props) return false;
  // Apartment flats are already fully furnished per household.
  if (props.some(p => p.flatId)) return false;
  let changed = false;
  const sofa = props.find(p => p.id.endsWith(':sofa')) || props.find(p => p.kind === 'sofa' && /sofa/i.test(p.name)) || props.find(p => p.kind === 'sofa');
  const tv = props.find(p => p.id === `${id}:television`);
  if (sofa && tv) {
    const inFront = Math.abs(tv.x + (tv.w || 1) / 2 - (sofa.x + (sofa.w || 3) / 2)) <= 1.6 &&
      (Math.abs(tv.y + (tv.h || 1) - (sofa.y - 1)) < 0.6 || Math.abs(tv.y - (sofa.y + (sofa.h || 1) + 1)) < 0.6);
    // Also repair a generated TV overlapping anything (e.g. saved in a
    // doorway), even when it is nominally in front of the sofa.
    if (!inFront || props.some(p => p !== tv && propOverlap(tv, p))) {
      const rest = props.filter(p => p !== tv);
      const candidate = homeLivingProps(id, rest, width, height).find(p => p.kind === 'television');
      if (candidate) { Object.assign(tv, { x: candidate.x, y: candidate.y, w: 2, h: 1 }); changed = true; }
    }
  }
  const bedside = props.find(p => p.id === `${id}:bedside`);
  if (bedside && (bedside.x < 1 || bedside.x + (bedside.w || 1) > width - 1)) {
    const rest = props.filter(p => p !== bedside);
    const candidate = homeLivingProps(id, rest, width, height).find(p => /bedside/.test(p.id));
    if (candidate) { Object.assign(bedside, { x: candidate.x, y: candidate.y }); changed = true; }
    else { props.splice(props.indexOf(bedside), 1); changed = true; }
  }
  for (const prop of homeLivingProps(id, props, width, height)) { props.push(prop); changed = true; }
  return changed;
}

/** Spots for one furnished unit (a house, or one apartment flat). */
function unitSpots(id: string, props: Prop[], flatId?: string): HomeSpot[] {
  const spots: HomeSpot[] = [];
  const prefix = flatId ? `${id}:${flatId}` : id;
  const sofa = props.find(p => p.kind === 'sofa' && /sofa/i.test(p.name)) || props.find(p => p.kind === 'sofa');
  const tv = props.find(p => p.kind === 'television');
  if (sofa) {
    const tvNorth = !tv || tv.y < sofa.y;
    // One reserved seat slot per cushion: housemates spread along the
    // sofa instead of converging on its centre tile.
    const slots = Math.max(1, Math.round(sofa.w || 3));
    for (let i = 0; i < slots; i++) {
      spots.push({
        id: `${prefix}:spot-tv-${i}`, kind: 'tv',
        activity: tv ? 'Watching TV on sofa' : 'Relaxing on sofa',
        point: { x: sofa.x + 0.5 + i, y: sofa.y + 0.55 },
        facing: tvNorth ? 'up' : 'down', propId: tv?.id || sofa.id, seated: true, seatPropId: sofa.id, flatId,
      });
    }
  }
  const desk = props.find(p => p.kind === 'desk');
  if (desk) {
    const chair = props.find(p => p.kind === 'chair' && /desk-chair/.test(p.id))
      || props.find(p => p.kind === 'chair' && Math.hypot(p.x - desk.x, p.y - desk.y) < 2.2);
    spots.push({
      id: `${prefix}:spot-pc`, kind: 'pc', activity: 'Using PC at desk',
      point: chair ? { x: chair.x + 0.4, y: chair.y + 0.4 } : { x: desk.x + 0.9, y: desk.y + 1.7 },
      facing: 'up', propId: desk.id, seated: true, seatPropId: chair?.id || desk.id, flatId,
    });
  }
  const readingChair = props.find(p => /reading-chair|armchair/.test(p.id));
  const shelf = props.find(p => p.kind === 'shelf');
  if (readingChair || shelf) {
    const anchor = readingChair || shelf!;
    spots.push({
      id: `${prefix}:spot-book`, kind: 'book', activity: 'Reading a book',
      point: readingChair ? { x: anchor.x + 0.4, y: anchor.y + 0.4 } : { x: anchor.x + 1, y: anchor.y + 1.8 },
      facing: 'down', propId: anchor.id, seated: !!readingChair, seatPropId: readingChair?.id, flatId,
    });
  }
  const counter = props.find(p => /kitchen-counter/.test(p.id)) || props.find(p => p.kind === 'stove');
  if (counter) {
    // Stand on the open side of the counter: south in a house kitchen,
    // north in a flat kitchenette (counter against the south-east wall).
    const south = { x: counter.x + Math.min(1.5, (counter.w || 1) / 2), y: counter.y + (counter.h || 1) + 0.8 };
    const north = { x: south.x, y: counter.y - 0.8 };
    const blocked = (point: Point) => props.some(p => p.id !== counter.id
      && !NON_SOLID.includes(p.kind)
      && point.x >= p.x - .3 && point.x < p.x + (p.w || 1) - .1
      && point.y >= p.y - .3 && point.y < p.y + (p.h || 1) - .1);
    const useNorth = flatId ? !blocked(north) : blocked(south) && !blocked(north);
    spots.push({
      id: `${prefix}:spot-kitchen`, kind: 'kitchen', activity: 'Making chai in kitchen',
      point: useNorth ? north : south,
      facing: useNorth ? 'down' : 'up', propId: counter.id, seated: false, flatId,
    });
  }
  const table = props.find(p => p.kind === 'table' && /dining/i.test(p.name));
  if (table) {
    const chairs = props.filter(p => /dining-chair/.test(p.id));
    const seats = chairs.length ? chairs.map(c => ({
      seatPropId: c.id as string|undefined,
      x: c.x + 0.4, y: c.y + 0.4,
      facing: (Math.abs(c.x - table.x) > Math.abs(c.y - table.y)
        ? (c.x < table.x ? 'right' : 'left')
        : (c.y < table.y ? 'down' : 'up')) as HomeSpot['facing'],
    }))
      : [{ seatPropId: undefined as string|undefined, x: table.x + 0.7, y: table.y + (table.h || 2) + 0.7, facing: 'up' as const },
         { seatPropId: undefined as string|undefined, x: table.x + 1.7, y: table.y + (table.h || 2) + 0.7, facing: 'up' as const }];
    seats.forEach((seat, i) => spots.push({
      id: `${prefix}:spot-dining-${i}`, kind: 'dining', activity: 'Having chai at dining table',
      point: { x: seat.x, y: seat.y }, facing: seat.facing, propId: table.id, seated: true, seatPropId: seat.seatPropId, flatId,
    }));
  }
  const plant = props.find(p => p.kind === 'plant');
  if (plant) {
    const insideSolid = (x: number, y: number) => props.some(p => !NON_SOLID.includes(p.kind) && p.kind !== 'chair' &&
      x >= p.x && x < p.x + (p.w || 1) && y >= p.y && y < p.y + (p.h || 1));
    const offsets: [number, number, HomeSpot['facing']][] = [
      [0.5, 1.3, 'up'], [0.5, -0.8, 'down'], [-0.8, 0.5, 'right'], [1.3, 0.5, 'left'],
      [1.3, 1.3, 'up'], [-0.8, 1.3, 'up'], [1.3, -0.8, 'down'], [-0.8, -0.8, 'down'],
    ];
    const spot = offsets.map(([dx, dy, facing]) => ({ x: plant.x + dx, y: plant.y + dy, facing }))
      .find(c => c.x >= 1 && c.y >= 1 && !insideSolid(c.x, c.y));
    if (spot) spots.push({
      id: `${prefix}:spot-plant`, kind: 'plant', activity: 'Watering the plants',
      point: { x: spot.x, y: spot.y }, facing: spot.facing, propId: plant.id, seated: false, flatId,
    });
  }
  // A nap spot on each bed; chooseHomeSpot narrows it to the resident's
  // own assigned bed so nobody naps in a housemate's bed.
  for (const bed of props.filter(p => p.kind === 'bed')) {
    spots.push({
      id: `${prefix}:spot-nap-${bed.id.split('-').pop()}`, kind: 'nap', activity: 'Napping on bed',
      point: { x: bed.x + (bed.w || 2) / 2, y: bed.y + (bed.h || 3) / 2 },
      facing: 'down', propId: bed.id, seated: true, seatPropId: bed.id, flatId,
    });
  }
  return spots;
}

/**
 * Every distinct home-activity spot a home offers, from its furniture.
 * Apartment blocks offer the full set inside EACH flat (tagged with its
 * flatId); a resident may only ever be sent to their own flat's spots.
 */
// Spots are a pure function of the furniture list, but deriving them
// scans every flat's props, and home think asks per resident per step -
// a top tick hotspot in apartment blocks. Cache per props array, keyed
// by a fingerprint so moved/bought/removed furniture is picked up.
// Callers never mutate the returned spots (seats are copied out).
const propIdentity = new WeakMap<Prop, number>();
const spotsCache = new WeakMap<Prop[], { id: string; fingerprint: number; spots: HomeSpot[] }>();
function spotsFingerprint(props: Prop[]): number {
  let fingerprint = props.length * 7919;
  for (const prop of props) {
    let identity = propIdentity.get(prop);
    if (identity === undefined) {
      identity = hash(`${prop.id}|${prop.kind}|${prop.name}|${prop.flatId || ''}`);
      propIdentity.set(prop, identity);
    }
    fingerprint = (fingerprint * 31 + identity + ((prop.x * 31 + prop.y * 17 + (prop.w || 1) * 7 + (prop.h || 1) * 3) * 1000 | 0)) | 0;
  }
  return fingerprint;
}
export function homeActivitySpots(id: string, props: Prop[]): HomeSpot[] {
  const fingerprint = spotsFingerprint(props);
  const cached = spotsCache.get(props);
  if (cached && cached.id === id && cached.fingerprint === fingerprint) return cached.spots;
  const flatIds = [...new Set(props.map(p => p.flatId).filter(Boolean))] as string[];
  const spots = !flatIds.length ? unitSpots(id, props)
    : flatIds.flatMap(flatId => unitSpots(id, props.filter(p => p.flatId === flatId), flatId));
  spotsCache.set(props, { id, fingerprint, spots });
  return spots;
}

const JOB_WEIGHTS: [RegExp, Partial<Record<HomeSpotKind, number>>][] = [
  [/software|office manager|banker/i, { pc: 5, book: 2 }],
  [/doctor|nurse|paramedic|pharmacist/i, { book: 5, pc: 2 }],
  [/chef|barista|bartender|server/i, { kitchen: 5, dining: 2 }],
  [/tailor|mechanic|electrician|cleaner/i, { plant: 3, tv: 3 }],
  [/police|firefighter|bouncer/i, { tv: 4, dining: 2 }],
  [/grocer|shop|salesperson|arms/i, { dining: 3, tv: 3 }],
  [/courier|rider|taxi driver/i, { tv: 4, kitchen: 2 }],
];

/**
 * Pick a free home spot for a resident: weighted by job, time of day and
 * needs, deterministic per resident per time-block so housemates spread
 * out and nobody stacks on the same seat. Reservation is enforced across
 * every home activity: a spot is taken when another resident has it
 * reserved (homeActivity), is seated there, is physically doing that
 * activity on the tile, or is already heading to that exact point.
 * Apartment residents only ever get spots inside their own flat, and a
 * nap spot only on their own assigned bed.
 */
const jobWeightsCache = new Map<string, Record<HomeSpotKind, number>>();
export function chooseHomeSpot(state: WorldState, actor: Actor, spots: HomeSpot[]): HomeSpot | undefined {
  if (!spots.length) return undefined;
  // flatAssignment/assignedBed only consider this home's residents and
  // the taken-spot scan only people in the home, so pass that subset
  // instead of building signatures over the whole town each choice.
  const everyone = [...Object.values(state.npcs), ...Object.values(state.players)]
    .filter(o => o.home === actor.home || o.zone === actor.home);
  let pool0 = spots;
  if (isApartmentBuilding(actor.home) && spots.some(s => s.flatId)) {
    const flatId = flatAssignment(actor.home, state.furniture[actor.home] || [], everyone).get(actor.id);
    pool0 = spots.filter(s => s.flatId === flatId);
  }
  if (pool0.some(s => s.kind === 'nap')) {
    const ownBed = assignedBed(actor, state.furniture[actor.home] || [], everyone);
    pool0 = pool0.filter(s => s.kind !== 'nap' || (ownBed && s.propId === ownBed.id));
  }
  if (!pool0.length) return undefined;
  const minute = ((state.minutes % 1440) + 1440) % 1440;
  const others = everyone.filter(o => o.id !== actor.id && o.zone === actor.home);
  const takenIds = new Set<string>();
  const takenPoints: Point[] = [];
  for (const other of others) {
    if (other.homeActivity?.spotId
      && ((other.homeActivity.until || 0) > state.minutes || HOME_ACTIVITY_LABELS.test(other.activity))) {
      takenIds.add(other.homeActivity.spotId);
      if (other.homeActivity.seat) takenPoints.push(other.homeActivity.seat);
    }
    if (other.seatedAt?.zone === actor.home) takenPoints.push({ x: other.seatedAt.x, y: other.seatedAt.y });
    if (other.target && other.targetZone === actor.home) takenPoints.push(other.target);
    if (HOME_ACTIVITY_LABELS.test(other.activity) || /Waiting for the bathroom/.test(other.activity))
      takenPoints.push({ x: other.x, y: other.y });
  }
  const free = pool0.filter(s => !takenIds.has(s.id)
    && !takenPoints.some(point => Math.hypot(point.x - s.point.x, point.y - s.point.y) < 0.9));
  // Never fall back to a taken spot: if every spot in the flat is
  // reserved, the resident waits for another routine instead of
  // converging on someone else's tile.
  if (!free.length) return undefined;
  let base = jobWeightsCache.get(actor.job);
  if (!base) {
    base = { tv: 3, pc: 2, book: 2, kitchen: 2, dining: 2, plant: 1, nap: 1 };
    for (const [pattern, bonus] of JOB_WEIGHTS) {
      if (pattern.test(actor.job)) for (const [kind, value] of Object.entries(bonus)) base[kind as HomeSpotKind] += value || 0;
    }
    jobWeightsCache.set(actor.job, base);
  }
  const weights = { ...base };
  if (minute >= 1020) weights.tv += 5;        // evening TV
  if (minute >= 360 && minute < 600) { weights.kitchen += 4; weights.plant += 3; }
  if (minute >= 1260) weights.book += 3;      // late reading
  if (actor.needs.social < 45) weights.tv += 3; // family sofa time
  if (actor.needs.energy < 55) { weights.tv += 2; weights.nap += 4; }
  const block = Math.floor(state.minutes / 75);
  let best: HomeSpot | undefined, bestScore = -Infinity;
  for (const spot of free) {
    const score = (weights[spot.kind] || 1) * (0.35 + (hash(`${actor.id}:${block}:${spot.id}`) % 100) / 100);
    if (score > bestScore) { bestScore = score; best = spot; }
  }
  return best;
}

export const HOME_ACTIVITY_LABELS = /Watching television|Watching TV on sofa|Relaxing on sofa|Using PC at desk|Reading a book|Making chai in kitchen|Having chai at dining table|Watering the plants|Napping on bed/;
