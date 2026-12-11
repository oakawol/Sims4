import type { Actor, Point, Prop } from './types';

/**
 * Separate flats/quarters ONLY for buildings whose name says Apartments
 * (Aangan Rental, Sukh Sagar, Gulmohar, Neelam). Every House/Residency/
 * Rental-named home is one open-plan house with no flat compartments
 * (see openHouseProps in world.ts) — user rule, 2026-12-10.
 *
 * Before this, every apartment block was one shared interior: four beds in
 * one room, one shared kitchen and one bathroom, so every resident queued
 * for the same toilet and converged on the same sofa ("abhi bhi wahi ja
 * rahe hai sab log"). Each household now gets its own enclosed flat —
 * bed(s), enclosed bathroom (toilet/sink/shower), kitchenette
 * (stove/fridge/counter), living area (sofa/TV/table), desk, wardrobe and
 * a numbered door onto a shared corridor, with a lift/stair core and an
 * entrance lobby. Residents only use their own flat's bathroom, kitchen,
 * bed and living spots; queues only form inside a household that shares a
 * flat (couples/siblings), never across households.
 *
 * Geometry: a flat is 12x10. A floor band is north flats (10) + corridor
 * (3) + south flats (10); bands stack with the ground floor just north of
 * the south entrance lobby, and an east core (passage + lift + stairs)
 * connects every corridor to the lobby.
 */

export const FLAT_W = 12;
export const FLAT_H = 10;
const CORRIDOR_H = 3;
const BAND_H = FLAT_H * 2 + CORRIDOR_H;
const LOBBY_H = 6;
const CORE_W = 5;

type HouseholdSpec = string[] | 'players';
interface ApartmentSpec { cols: number; households: HouseholdSpec[]; spare: number }

/** Canonical households per block, in flat order. 'players' is one private
 *  flat per co-op player (bed reserved for players); spare flats are
 *  furnished 2-bed quarters for residents who move in later. */
export const APARTMENT_SPECS: Record<string, ApartmentSpec> = {
  // Aangan Rental Apartments: the player's own flat first (101-104 for up
  // to four players), then each NPC neighbour in their own flat.
  playerhome: {
    cols: 4, spare: 1,
    households: ['players', 'players', 'players', 'players',
      ['aangan_grocer'], ['aangan_server'], ['aangan_taxi']],
  },
  // Sukh Sagar Apartments.
  home_market: {
    cols: 4, spare: 2,
    households: [
      ['food_courier'], ['food_courier2'], ['aarav'], ['diya'],
      ['restaurant_server_day'], ['restaurant_server_day2'], ['restaurant_server_evening'],
      ['pihu'], ['kushal'], ['sonal'], ['ajay'],
      ['bar_bartender'], ['bar_server1'], ['bar_server2'],
      ['pub_bartender'], ['pub_server1'], ['pub_bouncer'],
      ['delivery_rider_1'], ['delivery_rider_2'], ['delivery_rider_3'], ['delivery_rider_4'],
      ['delivery_rider_5'], ['delivery_rider_6'], ['delivery_rider_7'], ['delivery_rider_8'],
      ['delivery_rider_9'], ['delivery_rider_10'],
      ['civic_safai_1'], ['civic_road_2'], ['civic_clerk_1'],
    ],
  },
  // Gulmohar Apartments (Pushpa and Chetan are siblings: one family flat).
  home_garden: {
    cols: 3, spare: 2,
    households: [
      ['alok'], ['sneha'], ['yash'], ['tanya'], ['food_courier3'],
      ['manav'], ['aditi'], ['pushpa', 'chetan'],
      ['club_bartender'], ['club_server'], ['club_bouncer'], ['club_dj'],
      ['petrol_day1'], ['bus_day1'], ['taxi_day1'], ['taxi_day2'],
    ],
  },
  // Kamal Apartments (Phase 1 west block): furnished spare flats ready
  // for the 450-NPC population phases; no canonical households yet.
  kamal_apartments: { cols: 3, spare: 12, households: [] },
  // Saraswati Apartments (Phase 1 west block): same spare-flat pattern.
  saraswati_apartments: { cols: 4, spare: 12, households: [] },
  // Neelam Apartments (Rhea and Varun are siblings: one family flat).
  home_lake: {
    cols: 4, spare: 3,
    households: [
      ['vinod'], ['geeta'], ['om'], ['restaurant_chef_evening'],
      ['imtiyaz'], ['bhavna'], ['rhea', 'varun'],
      ['paramedic_relief'], ['fire_relief'], ['ward_nurse_day'], ['ward_nurse_night'],
      ['arms_assistant'], ['showroom_relief'],
    ],
  },
};

export const APARTMENT_BUILDING_IDS = Object.keys(APARTMENT_SPECS);
export const isApartmentBuilding = (id: string) => id in APARTMENT_SPECS;

export interface FlatZone {
  /** e.g. 'flat101' (unique within the building). */
  id: string;
  number: number;
  floor: number;
  x: number; y: number; w: number; h: number;
  /** Doorway centre in the corridor wall. */
  door: Point;
  /** Just inside the flat door. */
  entrance: Point;
  /** Just outside the flat's own bathroom door, inside the flat. */
  bathroomDoor: Point;
  beds: number;
  /** Canonical household member ids, 'players', or [] for a spare flat. */
  household: HouseholdSpec | [];
}

export interface ApartmentLayout {
  width: number; height: number; spawn: Point; flats: FlatZone[];
}

const layoutCache = new Map<string, ApartmentLayout>();

export function apartmentLayout(id: string): ApartmentLayout {
  const cached = layoutCache.get(id);
  if (cached) return cached;
  const spec = APARTMENT_SPECS[id];
  if (!spec) throw new Error(`Not an apartment building: ${id}`);
  const households: (HouseholdSpec | [])[] = [
    ...spec.households,
    ...Array.from({ length: spec.spare }, () => [] as []),
  ];
  const perFloor = spec.cols * 2;
  const floors = Math.ceil(households.length / perFloor);
  const width = spec.cols * FLAT_W + CORE_W;
  const height = floors * BAND_H + LOBBY_H;
  const flats: FlatZone[] = households.map((household, index) => {
    const floor = Math.floor(index / perFloor);
    const slot = index % perFloor;
    const north = slot < spec.cols;
    const col = slot % spec.cols;
    // Ground floor sits just north of the lobby; higher floors stack north.
    const bandY = (floors - 1 - floor) * BAND_H;
    const x = col * FLAT_W;
    const y = bandY + (north ? 0 : FLAT_H + CORRIDOR_H);
    const number = (floor + 1) * 100 + slot + 1;
    const doorX = x + 5.4;
    return {
      id: `flat${number}`, number, floor, x, y, w: FLAT_W, h: FLAT_H,
      door: { x: doorX, y: north ? y + FLAT_H : y },
      entrance: { x: doorX, y: north ? y + FLAT_H - 1 : y + 1 },
      bathroomDoor: { x: x + 10, y: y + 5.7 },
      beds: 3, // King Family Double Bed capacity in every flat (Phase 1)
      household,
    };
  });
  const layout: ApartmentLayout = {
    width, height,
    spawn: { x: Math.floor(spec.cols * FLAT_W / 2), y: height - 2 },
    flats,
  };
  layoutCache.set(id, layout);
  return layout;
}

export const flatZones = (id: string): FlatZone[] =>
  isApartmentBuilding(id) ? apartmentLayout(id).flats : [];

/** Canonical flat props for an apartment building (see module comment). */
export function apartmentProps(id: string): Prop[] {
  const spec = APARTMENT_SPECS[id];
  const layout = apartmentLayout(id);
  const props: Prop[] = [];
  const add = (flat: FlatZone | undefined, name: string, kind: string, label: string,
    x: number, y: number, w = 1, h = 1, extra?: Partial<Prop>) => {
    props.push({
      id: flat ? `${id}:${flat.id}-${name}` : `${id}:${name}`,
      kind, name: label, x: Math.max(0, x), y: Math.max(0, y), w, h,
      ...(flat ? { flatId: flat.id } : {}), ...extra,
    });
  };

  for (const flat of layout.flats) {
    const { x, y } = flat;
    const north = flat.door.y > y + FLAT_H / 2;
    const label = `Flat ${flat.number}`;
    // Partition walls: west wall, divider wall opposite the corridor, and
    // the corridor wall in two segments around the flat's own door.
    add(flat, 'wall-west', 'wall', `${label} partition wall`, x - .175, y, .35, FLAT_H);
    if (x + FLAT_W >= spec.cols * FLAT_W)
      add(flat, 'wall-east', 'wall', `${label} partition wall`, x + FLAT_W - .175, y, .35, FLAT_H);
    const dividerY = north ? y - .175 : y + FLAT_H - .175;
    add(flat, 'wall-divider', 'wall', `${label} partition wall`, x, dividerY, FLAT_W, .35);
    const corridorY = north ? y + FLAT_H - .175 : y - .175;
    const doorLeft = flat.door.x - .8, doorRight = flat.door.x + .8;
    add(flat, 'wall-corridor-w', 'wall', `${label} partition wall`, x, corridorY, doorLeft - x, .35);
    add(flat, 'wall-corridor-e', 'wall', `${label} partition wall`, doorRight, corridorY, x + FLAT_W - doorRight, .35);
    add(flat, 'door', 'door', `${label} door`, doorLeft, corridorY, 1.6, .35);
    // Number plate in the corridor beside the door.
    add(flat, 'sign', 'sign', label, doorRight + .25,
      north ? y + FLAT_H + .45 : y - .95, 1.2, .5);

    // Bedroom corner (north-west): a bed per household member (couples
    // share one and keep the second as a guest bed), wardrobe below.
    const members = Array.isArray(flat.household) ? flat.household : [];
    // Phase 1: every flat gets one 2-tile King Family Double Bed that
    // sleeps 3 (couple + child), reserved for the household.
    const reserved = flat.household === 'players' ? 'players' : members[0];
    add(flat, 'bed1', 'bed', `${label} King Family Double Bed`, x + 1.1, y + .7, 2, 3,
      { bedCapacity: 3, bedVariant: 'king', ...(reserved ? { bedReservedFor: reserved } : {}) });
    add(flat, 'wardrobe', 'wardrobe', `${label} wardrobe`,
      flat.beds > 1 ? x + 1.1 : x + 5.8, flat.beds > 1 ? y + 4.9 : y + 3.4, 2, flat.beds > 1 ? .9 : 1);
    // Study corner: desk + chair, bookshelf, reading chair.
    const deskX = flat.beds > 1 ? x + 5.8 : x + 3;
    add(flat, 'desk', 'desk', `${label} desk`, deskX, y + .7, 2, 1);
    add(flat, 'desk-chair', 'chair', `${label} desk chair`, deskX + .4, y + 2, .8, .8);
    if (flat.beds > 1) {
      add(flat, 'shelf', 'shelf', `${label} bookshelf`, x + 5.8, y + 3.2, 2, 1);
      add(flat, 'reading-chair', 'chair', `${label} reading chair`, x + 6.1, y + 4.5, .8, .8);
    } else {
      add(flat, 'shelf', 'shelf', `${label} bookshelf`, x + 5.8, y + .7, 2, 1);
      add(flat, 'reading-chair', 'chair', `${label} reading chair`, x + 6.1, y + 2, .8, .8);
    }

    // Enclosed bathroom (north-east): toilet, sink and shower behind
    // tiled walls with one doorway into the flat.
    add(flat, 'bath-wall-west', 'wall', `${label} bathroom wall`, x + 8.225, y, .35, 4.9);
    add(flat, 'bath-wall-south-w', 'wall', `${label} bathroom wall`, x + 8.4, y + 4.725, .8, .35);
    add(flat, 'bath-wall-south-e', 'wall', `${label} bathroom wall`, x + 10.8, y + 4.725, 1.2, .35);
    add(flat, 'bath-door', 'door', `${label} bathroom doorway`, x + 9.2, y + 4.725, 1.6, .35);
    add(flat, 'toilet', 'toilet', `${label} toilet`, x + 8.9, y + .7, 1, 1);
    add(flat, 'sink', 'sink', `${label} wash basin`, x + 10.5, y + .7, .9, 1);
    add(flat, 'shower', 'shower', `${label} shower`, x + 9.9, y + 2.6, 1.8, 2);

    // Kitchenette (south-east): counter, stove and fridge. The counter
    // stops short of the east wall: at full width it sealed the fridge /
    // stove pocket behind counter + bathroom wall + corridor wall, so no
    // path could reach the fridge approach south of it.
    add(flat, 'kitchen-counter', 'counter', `${label} kitchen counter`, x + 8.6, y + 6.9, 1.4, .9);
    add(flat, 'stove', 'stove', `${label} stove`, x + 8.6, y + 8.2, 1.5, 1);
    add(flat, 'fridge', 'fridge', `${label} fridge`, x + 10.5, y + 5.1, 1.2, 1.7);

    // Living area (south-west/centre): TV in front of the sofa, dining
    // table with chairs, and a plant.
    add(flat, 'television', 'television', `${label} television`, x + 1.3, y + 6.6, 2, 1);
    add(flat, 'sofa', 'sofa', `${label} sofa`, x + .8, y + 8.6, 3, 1);
    add(flat, 'plant', 'plant', `${label} plant`, x + 4.3, y + 8.6, 1, 1);
    add(flat, 'dining-table', 'table', `${label} dining table`, x + 6.6, y + 6.2, 2, 2);
    add(flat, 'dining-chair1', 'chair', `${label} dining chair`, x + 6.9, y + 5.1, .8, .8);
    add(flat, 'dining-chair2', 'chair', `${label} dining chair`, x + 5.5, y + 6.9, .8, .8);
  }

  // Lift/stair core on every floor plus the entrance lobby.
  const flatsWidth = spec.cols * FLAT_W;
  const floors = Math.ceil(layout.flats.length / (spec.cols * 2));
  for (let floor = 0; floor < floors; floor++) {
    const bandY = (floors - 1 - floor) * BAND_H;
    const corridorY = bandY + FLAT_H;
    props.push(
      { id: `${id}:core-stairs-${floor + 1}`, kind: 'stairs', name: `Stairs to flats · floor ${floor + 1}`, x: flatsWidth + 2.9, y: bandY + .7, w: 1.9, h: 5 },
      { id: `${id}:core-lift-${floor + 1}`, kind: 'lift', name: `Lift to flats · floor ${floor + 1}`, x: flatsWidth + 2.9, y: corridorY + .3, w: 1.9, h: 2.4 },
      { id: `${id}:core-sign-${floor + 1}`, kind: 'sign', name: `Floor ${floor + 1} · lift and stairs`, x: flatsWidth + 2.9, y: bandY + FLAT_H + CORRIDOR_H + 1, w: 1.9, h: .6 },
    );
  }
  const lobbyY = layout.height - LOBBY_H;
  props.push(
    { id: `${id}:exit`, kind: 'door', name: 'Exit to street', x: layout.spawn.x, y: layout.height - 1, w: 1, h: 1 },
    { id: `${id}:lift`, kind: 'lift', name: 'Lift to flats', x: flatsWidth + 2.9, y: lobbyY + .6, w: 1.9, h: 2.4 },
    { id: `${id}:stairs`, kind: 'stairs', name: 'Stairs to flats', x: flatsWidth + 2.9, y: lobbyY + 3.4, w: 1.9, h: 2.2 },
    { id: `${id}:lobby-bench`, kind: 'sofa', name: 'Lobby bench', x: 2, y: lobbyY + 1.2, w: 3, h: 1 },
    { id: `${id}:lobby-plant`, kind: 'plant', name: 'Lobby plant', x: 2, y: lobbyY + 3.6, w: 1, h: 1 },
    { id: `${id}:lobby-sign`, kind: 'sign', name: 'Flats directory · lift and stairs to your flat', x: 6, y: lobbyY + 1.2, w: 3, h: .6 },
  );
  return props;
}

/** Households among a building's residents: explicit household id, a
 *  spouse, siblings, or a parent/child link inside the same building.
 *  A generic 'family' relationship is NOT a household: the lifecycle
 *  system links each block's elder to every neighbour as family, and
 *  unioning that transitively collapsed whole apartment blocks into one
 *  household sharing one flat/bathroom (screenshot bug, 2026-12-10).
 *  Everyone else is a one-person household with a flat of their own. */
export function householdGroups(residents: Actor[]): Actor[][] {
  const parent = new Map(residents.map(a => [a.id, a.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  const byId = new Map(residents.map(a => [a.id, a]));
  for (const actor of residents) {
    for (const other of residents) {
      if (other.id <= actor.id) continue;
      if (actor.householdId && actor.householdId === other.householdId) union(actor.id, other.id);
    }
    if (actor.marriedTo && byId.has(actor.marriedTo)) union(actor.id, actor.marriedTo);
    for (const parentId of actor.parents || [])
      if (byId.has(parentId)) union(actor.id, parentId);
    for (const [otherId, rel] of Object.entries(actor.relationships || {})) {
      if (byId.has(otherId) && ['married', 'siblings'].includes(rel.status))
        union(actor.id, otherId);
    }
  }
  const groups = new Map<string, Actor[]>();
  for (const actor of residents) {
    const root = find(actor.id);
    groups.set(root, [...(groups.get(root) || []), actor]);
  }
  return [...groups.values()].map(group => group.sort((a, b) => a.id.localeCompare(b.id)));
}

const assignmentCache = new Map<string, Map<string, string>>();

/**
 * Deterministic household -> flat assignment for an apartment building.
 * A household keeps the flat its beds are reserved in (or its saved
 * sleepBedId points at); players take the player flats in id order; a
 * household that moved in later takes a spare flat with enough beds.
 */
const EMPTY_ASSIGNMENT = new Map<string, string>();
// Bed props per furniture array, cached by identity + length (buy/move/
// remove replaces the array; push/splice changes length). bedReservedFor
// is still read fresh from each bed object when building the signature.
const bedListCache = new WeakMap<Prop[], { length: number; beds: Prop[] }>();
export function bedProps(props: Prop[]): Prop[] {
  const cached = bedListCache.get(props);
  if (cached && cached.length === props.length) return cached.beds;
  const beds = props.filter(p => p.kind === 'bed');
  bedListCache.set(props, { length: props.length, beds });
  return beds;
}
export function flatAssignment(buildingId: string, props: Prop[], residents: Actor[]): Map<string, string> {
  if (!isApartmentBuilding(buildingId)) return EMPTY_ASSIGNMENT;
  const here = residents.filter(a => a.home === buildingId);
  // Signature without map/sort/join allocations: this runs on the think
  // hot path for every apartment resident. Resident order only affects
  // which cache entry is used, never the assignment itself (household
  // groups are sorted inside), so no sort is needed here.
  let sig = buildingId + '|';
  for (const a of here) sig += a.id + ':' + (a.sleepBedId || '') + ':' + (a.householdId || '') + ':' + (a.marriedTo || '') + ':' + (a.parents || []).join('+') + ':' + (a.online === undefined ? '' : 'p') + ',';
  sig += '|';
  for (const p of bedProps(props)) sig += p.id + ':' + (p.bedReservedFor || '') + ',';
  const cached = assignmentCache.get(sig);
  if (cached) return cached;

  const flats = flatZones(buildingId);
  const result = new Map<string, string>();
  if (flats.length) {
    const bedFlat = new Map(props.filter(p => p.kind === 'bed' && p.flatId).map(p => [p.id, p.flatId!]));
    const reservedFlat = new Map<string, string>();
    for (const prop of props) {
      if (prop.kind === 'bed' && prop.flatId && prop.bedReservedFor && prop.bedReservedFor !== 'players')
        reservedFlat.set(prop.bedReservedFor, prop.flatId);
    }
    const claimed = new Set<string>();
    const groups = householdGroups(here).sort((a, b) =>
      a[0].id.localeCompare(b[0].id));
    const assign = (group: Actor[], flatId: string) => {
      claimed.add(flatId);
      for (const member of group) result.set(member.id, flatId);
    };
    // 1. Saved bed / reserved bed pins the household to its flat.
    for (const group of groups) {
      const pinned = group.map(m => (m.sleepBedId && bedFlat.get(m.sleepBedId)) || reservedFlat.get(m.id))
        .find(flatId => flatId && !claimed.has(flatId));
      if (pinned) assign(group, pinned);
    }
    // 2. Canonical household order (covers residents whose beds were
    //    recreated by migration before sleepBedId was remapped).
    for (const group of groups) {
      if (result.has(group[0].id)) continue;
      const ids = group.map(m => m.id).sort().join(',');
      const flat = flats.find(f => Array.isArray(f.household)
        && [...f.household].sort().join(',') === ids && !claimed.has(f.id));
      if (flat) assign(group, flat.id);
    }
    // 3. Players take the remaining player flats in id order.
    const playerFlats = flats.filter(f => f.household === 'players' && !claimed.has(f.id));
    for (const group of groups) {
      if (result.has(group[0].id)) continue;
      if (!group.some(m => m.online !== undefined)) continue;
      const flat = playerFlats.find(f => !claimed.has(f.id));
      if (flat) assign(group, flat.id);
    }
    // 4. Anyone else (moved in later) takes a spare flat with enough
    //    beds, never a flat reserved for another household or players.
    for (const group of groups) {
      if (result.has(group[0].id)) continue;
      const isPlayer = group.some(m => m.online !== undefined);
      const flat = flats.find(f => !claimed.has(f.id) && f.beds >= group.length
        && (isPlayer || f.household !== 'players')
        && (Array.isArray(f.household) ? f.household.length === 0 : isPlayer))
        || flats.find(f => !claimed.has(f.id));
      if (flat) assign(group, flat.id);
    }
  }
  if (assignmentCache.size > 256) { let evict = 128; for (const k of assignmentCache.keys()) { assignmentCache.delete(k); if (--evict <= 0) break; } }
  assignmentCache.set(sig, result);
  return result;
}

export function flatForActor(actor: Actor, props: Prop[], residents: Actor[]): FlatZone | undefined {
  if (!isApartmentBuilding(actor.home)) return undefined;
  const flatId = flatAssignment(actor.home, props, residents).get(actor.id);
  return flatZones(actor.home).find(f => f.id === flatId);
}

/** Props that belong to one flat (empty for common areas). */
export const flatProps = (props: Prop[], flatId: string) => props.filter(p => p.flatId === flatId);

const NON_SOLID = ['door', 'chair', 'plant', 'cell', 'loot', 'secretGate', 'gangStairs', 'dancefloor', 'blanket'];
const pointOpen = (point: Point, props: Prop[]) => !props.some(p =>
  !NON_SOLID.includes(p.kind)
  && point.x >= p.x - .3 && point.x < p.x + (p.w || 1) - .1
  && point.y >= p.y - .3 && point.y < p.y + (p.h || 1) - .1);

/**
 * Where to stand to use a flat prop: on the side facing the flat centre,
 * so bathroom fixtures are used from inside the bathroom and kitchen /
 * wardrobe / stove from inside the flat, never through a partition wall.
 */
export function flatPropStandPoint(prop: Prop, props: Prop[], flat: FlatZone): Point {
  const centre = { x: flat.x + flat.w / 2, y: flat.y + flat.h / 2 };
  const cx = prop.x + (prop.w || 1) / 2, cy = prop.y + (prop.h || 1) / 2;
  const candidates: Point[] = [
    { x: cx, y: prop.y + (prop.h || 1) + .7 },
    { x: cx, y: prop.y - .7 },
    { x: prop.x - .7, y: cy },
    { x: prop.x + (prop.w || 1) + .7, y: cy },
    { x: prop.x - .7, y: prop.y + (prop.h || 1) + .7 },
    { x: prop.x + (prop.w || 1) + .7, y: prop.y + (prop.h || 1) + .7 },
    { x: prop.x - .7, y: prop.y - .7 },
    { x: prop.x + (prop.w || 1) + .7, y: prop.y - .7 },
  ].filter(point =>
    point.x > flat.x + .3 && point.x < flat.x + flat.w - .3
    && point.y > flat.y + .3 && point.y < flat.y + flat.h - .3
    && pointOpen(point, props));
  candidates.sort((a, b) =>
    Math.hypot(a.x - centre.x, a.y - centre.y) - Math.hypot(b.x - centre.x, b.y - centre.y));
  return candidates[0] || { ...flat.entrance };
}

/**
 * Where a household member waits for their own flat's bathroom: just
 * outside the bathroom door inside the flat (never on the sofa / living
 * spot), with a distinct offset per waiter so two people do not stack.
 */
export function bathroomWaitPoint(flat: FlatZone, waiterIndex: number, props: Prop[]): Point {
  const offsets: Point[] = [
    { x: 0, y: 0 }, { x: -1.1, y: .4 }, { x: 1.1, y: .4 },
    { x: -1.1, y: 1.3 }, { x: 1.1, y: 1.3 }, { x: 0, y: 1.6 },
  ];
  for (let i = 0; i < offsets.length; i++) {
    const offset = offsets[(waiterIndex + i) % offsets.length];
    const point = { x: flat.bathroomDoor.x + offset.x, y: flat.bathroomDoor.y + offset.y };
    if (pointOpen(point, props)) return point;
  }
  return { ...flat.bathroomDoor };
}
