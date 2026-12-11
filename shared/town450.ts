import type { Actor, Building, Point, Prop, WorldState } from './types';
import { building, freshNeeds, TOWN } from './world';
import { chooseParkingSpot, rememberParkedVehicle } from './parking';
import { ensureFaithPlace } from './prayer';
import { isApartmentBuilding } from './flats';
import { scheduleOffsetFor } from './crowd';
import { findPath, isOpen } from './pathfinding';

/**
 * Phase 3 of the 450-NPC town blueprint.
 *
 * Seeding is deliberately venue-agnostic so it merges cleanly with the
 * parallel Phase 1/2 map work: homes and workplaces are discovered from
 * TOWN.buildings at seed time (new east housing / new venues are picked
 * up automatically, weighted by interior size), and the town is topped
 * up to the target only once (town450Version). Established residents,
 * jobs, beds and money are never rewritten; the only change to existing
 * people is marrying some single working housemates into couples so the
 * family-household share can reach the blueprint ratio without moving
 * anyone out of their home.
 *
 * Assumptions (reported to the parent orchestrator):
 * - "East" is the east commercial strip: building door x >= 170 (the
 *   AB Road line in the current masterplan). "Center" is 68 <= x < 170.
 *   West of that is the residential colony, where walking stays normal.
 * - Family-household share is measured over residents: a resident is in
 *   a family household when a spouse / parent / child / sibling lives in
 *   the same home building.
 * - Married dual income is measured over married couples: both partners
 *   hold a paid job (not Unemployed/Retired/student).
 * - Working adults are employed residents aged 18+ (gang, taxi, riders
 *   and civic roles included); vehicle ownership counts a personally
 *   owned vehicle (ownerId, no companyId), not a company vehicle.
 */

export const TOWN450_TARGET = 450;
export const TOWN450_MIN = 420;
export const TOWN450_MAX = 480;
// v2: spawn de-stacking pass also runs on v1 saves (245/450 residents
// spawned in exact stacks of 3-12 on the shared home spawn tiles).
export const TOWN450_VERSION = 2;
export const SCHOOL_TARGET = 50;
export const COLLEGE_TARGET = 50;
export const TAXI_DRIVER_TARGET = 18;
export const IBUS_DRIVER_TARGET = 4;
export const VEHICLE_OWNERSHIP_TARGET = 0.60;
export const FULL_SIM_RADIUS = 35;
export const EAST_X = 170;
export const CENTER_X = 68;

export type TownZone = 'east' | 'center' | 'west';
export const zoneOfX = (x: number): TownZone => x >= EAST_X ? 'east' : x >= CENTER_X ? 'center' : 'west';
export const buildingZone = (id: string): TownZone => {
  const place = building(id);
  return place ? zoneOfX(place.door.x) : 'center';
};
export const actorTownPoint = (a: Actor): Point =>
  a.zone === 'town' ? a : building(a.zone)?.door || a;

/** Full simulation (sprite/anim/collision/brain) near a player; light far away. */
export function fullSimActor(actor: Actor, players: Iterable<Actor>): boolean {
  for (const player of players) {
    if (player.online === false) continue;
    if (actor.zone !== 'town' && actor.zone === player.zone) return true;
    if (actor.zone === 'town' && player.zone === 'town'
      && Math.hypot(actor.x - player.x, actor.y - player.y) <= FULL_SIM_RADIUS) return true;
    // A player indoors still fully simulates the street outside their door.
    if (actor.zone === 'town' && player.zone !== 'town') {
      const door = building(player.zone)?.door;
      if (door && Math.hypot(actor.x - door.x, actor.y - door.y) <= FULL_SIM_RADIUS) return true;
    }
  }
  return false;
}

/** Actors that must never be put on the lightweight brain, wherever they are. */
export function criticalActor(state: WorldState, a: Actor): boolean {
  if (a.wanted > 0 || a.urgentNeed || a.taxiRideId || a.ridingVehicleId || a.vehicle
    || a.delivery || a.deliveryTrip || a.deliveryReturn || a.following || a.autonomy
    || a.medicalIncidentId || a.assignedIncident || a.gangResident) return true;
  // An active morning routine is a timed multi-step sequence sharing
  // one bathroom per household: on the 10-minute light brain each
  // step's timer starts/completes up to 10 minutes late and the queue
  // behind it stalls for hours.
  if (a.morningRoutine && !a.morningRoutine.done
    && a.morningRoutine.day === Math.floor(state.minutes / 1440)) return true;
  if (['Police officer', 'Paramedic', 'Firefighter', 'Taxi driver', 'Food delivery rider', 'iBus driver', 'School bus driver'].includes(a.job)) return true;
  // Food/medical chain staff are critical too: a chef, waiter, doctor or
  // nurse on the light brain meant the kitchen/hospital never opened at
  // 450 scale (0 chefs reached Aangan on QA day 1), so every diner and
  // patient queued behind staff who were never thinking.
  if (['Police officer', 'Paramedic', 'Firefighter', 'Taxi driver', 'Food delivery rider', 'iBus driver', 'School bus driver',
    'Restaurant chef', 'Restaurant server', 'Barista', 'Doctor', 'Nurse'].includes(a.job)) return true;
  // Anyone starving or critically hurt must think (eat / call for help)
  // at full rate wherever they are; the light cycle must not strand them.
  if (a.needs.health <= 40 || a.needs.hunger < 20) return true;
  return state.incidents.some(i => !['resolved', 'treated', 'extinguished'].includes(i.status)
    && (i.responderId === a.id || i.actorId === a.id || i.suspectId === a.id));
}

/**
 * Light-brain cadence for distant residents: think once per 10 game
 * minutes, phase-spread by id. This must be a per-actor bucket, never a
 * residue of the absolute clock: the old gate compared
 * `hash(id) % 5 === floor(minutes / 2) % 5`, which aliases whenever the
 * sim step is a multiple of 10 game minutes (fastForward's default
 * coarse step, offline catch-up). The cycle residue then never changes,
 * so 4/5 of distant residents never thought at all — on a fresh save
 * 235 stayed 'Getting ready at home' and 278 never moved in 12 hours.
 * A bucket comparison is step-size proof: at a 10-minute step every
 * distant resident is due each step (exactly the 10-minute cadence),
 * at live 0.25-minute steps each is due once per 10 minutes, spread by
 * phase, and a never-thought resident (no bucket yet) activates on the
 * first brain visit instead of waiting for its residue to come round.
 */
export const LIGHT_BRAIN_PERIOD = 10;
export function lightBrainBucket(id: string, minutes: number): number {
  const phase = (hash(id) % 100) / 10; // 0-9.9 game minutes
  return Math.floor((minutes + phase) / LIGHT_BRAIN_PERIOD);
}
export function lightBrainDue(id: string, minutes: number, lastBucket: number | undefined): boolean {
  return lastBucket === undefined || lightBrainBucket(id, minutes) !== lastBucket;
}

/**
 * Pathfinding budget for one sim step: at most 18 new routine routes
 * per live tick (0.25 game minutes), scaled by step size so coarse
 * fastForward steps keep the same routes-per-game-minute fairness
 * instead of starving activation. Overflow routine goals queue
 * (work/school first) and drain on later steps; urgent/critical
 * goals bypass the budget.
 */
export function pathBudgetForStep(gameMinutes: number): number {
  return Math.max(18, Math.min(450, Math.ceil(72 * Math.max(0, gameMinutes))));
}

/** Deterministic 0-25 game-minute departure stagger for abstract commutes. */
export function departureStaggerMinutes(id: string): number {
  return hash(`depart:${id}`) % 26;
}

/** Abstract walking commute duration at ordinary walk speed (3.1/min). */
export function abstractTravelMinutes(distanceTiles: number): number {
  return Math.max(2, distanceTiles / 3.1);
}

/**
 * Activation watchdog thresholds: how long a resident may sit in a
 * spawn/waiting label with no goal before the watchdog force-thinks
 * them (bypassing light-brain cadence and the think memo).
 */
export function watchdogStaleMinutes(activity: string): number | undefined {
  if (activity === 'Getting ready at home') return 20;
  if (activity === 'Waiting for a clear route' || activity === 'Finding a clear route'
    || activity === 'Finding another way') return 15;
  return undefined;
}

/**
 * An open, reachable indoor tile near `preferred` that nobody else in
 * the zone is standing on (or within 0.9 tiles of). Spawn points used
 * to be `spawn.x + (i % 5) - 2, spawn.y` for every new resident of a
 * home, so a 30-resident house stacked 6-deep on five tiles.
 */
export function spreadSpawnPoint(state: WorldState, zone: string, preferred: Point, seed: string): Point {
  const room = building(zone);
  if (!room) return { ...preferred };
  const props = state.furniture[zone] || room.interior.props;
  const occupied = Object.values(state.npcs).filter(a => a.zone === zone);
  const nearestOccupied = (p: Point) => occupied.reduce(
    (best, other) => Math.min(best, Math.hypot(p.x - other.x, p.y - other.y)), Infinity);
  if (isOpen(zone, preferred.x, preferred.y, props) && nearestOccupied(preferred) >= 0.9) {
    return { ...preferred };
  }
  const candidates: { point: Point; score: number }[] = [];
  for (let y = 1; y <= room.interior.height - 2; y++) {
    for (let x = 1; x <= room.interior.width - 2; x++) {
      if (!isOpen(zone, x, y, props)) continue;
      const point = { x, y };
      const clear = nearestOccupied(point);
      if (clear < 0.9) continue;
      // Near the preferred spot, but not shoulder-to-shoulder with the
      // neighbours already placed; hash jitter breaks ring symmetry.
      const score = Math.hypot(x - preferred.x, y - preferred.y)
        + Math.max(0, 2 - clear) * 0.6
        + (hash(`${seed}:${x},${y}`) % 100) / 400;
      candidates.push({ point, score });
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  for (const { point } of candidates.slice(0, 24)) {
    if (findPath(zone, room.interior.spawn, point, props).length) return point;
  }
  return candidates[0]?.point || { ...preferred };
}

/**
 * One-time de-stacking of residents who spawned on the exact same tile
 * at home (established cast included: they shared `x = 10 + i % 3,
 * y = 14`, expansion residents shared a bunk bed's foot). Only idle
 * at-home residents move, a few tiles to clear floor in the same room;
 * sleepers (couples share a bed), seated, jailed, hospitalised and
 * vehicle/medical actors are never teleported. Returns how many moved.
 */
export function destackSpawnPositions(state: WorldState): number {
  const groups = new Map<string, Actor[]>();
  for (const a of Object.values(state.npcs)) {
    if (a.zone !== a.home || a.zone === 'town') continue;
    if (a.vehicle || a.ridingVehicleId || a.medicalIncidentId
      || a.jailUntil > state.minutes || a.hospitalUntil > state.minutes) continue;
    const key = `${a.zone}:${a.x.toFixed(2)},${a.y.toFixed(2)}`;
    groups.set(key, [...(groups.get(key) || []), a]);
  }
  let moved = 0;
  for (const stack of groups.values()) {
    if (stack.length < 2) continue;
    // Sleepers/seated residents anchor the tile and never move; awake
    // stack-mates spread. With no anchor, the first resident (stable
    // id order) keeps the tile and the rest spread.
    const anchored = stack.some(a => a.activity === 'Sleeping' || a.seatedAt);
    const movable = stack.filter(a => a.activity !== 'Sleeping' && !a.seatedAt)
      .sort((a, b) => a.id.localeCompare(b.id));
    const rest = anchored ? movable : movable.slice(1);
    for (const actor of rest) {
      const point = spreadSpawnPoint(state, actor.zone, actor, actor.id);
      if (point.x === actor.x && point.y === actor.y) continue;
      actor.x = point.x; actor.y = point.y;
      moved++;
    }
  }
  return moved;
}

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};
const pick = <T,>(items: T[], seed: string): T => items[hash(seed) % items.length];

const MALE_FIRST = ['Aarav', 'Vihaan', 'Arjun', 'Kabir', 'Rohan', 'Aditya', 'Karan', 'Nikhil', 'Varun', 'Rahul', 'Amit', 'Sanjay', 'Rajesh', 'Manoj', 'Deepak', 'Anil', 'Sunil', 'Vijay', 'Ajay', 'Ramesh', 'Suresh', 'Mahesh', 'Naresh', 'Dinesh', 'Prakash', 'Ashok', 'Kishore', 'Harish', 'Satish', 'Girish', 'Yogesh', 'Lokesh', 'Mukesh', 'Rakesh', 'Umesh', 'Jitendra', 'Narendra', 'Surendra', 'Devendra', 'Bhupendra', 'Chandresh', 'Imran', 'Arman', 'Faizan', 'Danish', 'Salman', 'Shahrukh', 'Aamir', 'Zaid', 'Rehan', 'Adnan', 'Faisal', 'Bilal', 'Hamid', 'Yusuf', 'Tariq', 'Wasim', 'Nadeem', 'Shahid', 'Rizwan', 'Kamran'];
const FEMALE_FIRST = ['Aanya', 'Diya', 'Myra', 'Ananya', 'Priya', 'Sneha', 'Pooja', 'Neha', 'Kavita', 'Sunita', 'Anita', 'Rekha', 'Meena', 'Geeta', 'Seeta', 'Radha', 'Lata', 'Asha', 'Usha', 'Nisha', 'Ritu', 'Shilpa', 'Kajal', 'Payal', 'Komolika', 'Divya', 'Shweta', 'Preeti', 'Jyoti', 'Mamta', 'Sarita', 'Babita', 'Kavya', 'Ishita', 'Tanvi', 'Riya', 'Sanya', 'Kiara', 'Anvi', 'Saanvi', 'Aadhya', 'Meera', 'Gauri', 'Lakshmi', 'Durga', 'Parvati', 'Saraswati', 'Ayesha', 'Fatima', 'Zoya', 'Sana', 'Amina', 'Reshma', 'Shabana', 'Nazia', 'Heena', 'Rubina', 'Nasreen', 'Farida', 'Ruksana', 'Shahnaz'];
const SURNAMES = ['Sharma', 'Verma', 'Gupta', 'Patel', 'Yadav', 'Singh', 'Kumar', 'Mishra', 'Tiwari', 'Dubey', 'Pandey', 'Shukla', 'Tripathi', 'Chaturvedi', 'Agrawal', 'Jain', 'Mehta', 'Shah', 'Desai', 'Patil', 'Joshi', 'Kulkarni', 'Deshpande', 'Chauhan', 'Rathore', 'Solanki', 'Parmar', 'Chouhan', 'Baghel', 'Malviya', 'Kushwah', 'Soni', 'Saxena', 'Bansal', 'Kapoor', 'Malhotra', 'Khanna', 'Arora', 'Bhatt', 'Nair', 'Menon', 'Iyer', 'Reddy', 'Naidu', 'Khan', 'Sheikh', 'Ansari', 'Qureshi', 'Pathan', 'Siddiqui', 'Mansuri', 'Raza', 'Akhtar', 'Choudhary', 'Tomar', 'Rajput', 'Thakur', 'Pawar', 'Rane', 'Bhosale', 'Kadam', 'Holkar', 'Scindia', 'Bais', 'Nagar', 'Bairagi', 'Ahirwar', 'Gond', 'Maravi', 'Uikey', 'Kanesh', 'Mujalda', 'Alawa', 'Ninama', 'Barde', 'Rawat', 'Bisht', 'Negi', 'Kaur', 'Gill', 'Dhillon', 'Sandhu', 'Brar'];

function uniqueName(state: WorldState, taken: Set<string>, gender: 'male' | 'female', seed: string, surname?: string): string {
  const firsts = gender === 'female' ? FEMALE_FIRST : MALE_FIRST;
  for (let attempt = 0; attempt < 400; attempt++) {
    const first = firsts[(hash(seed + ':first') + attempt * 7) % firsts.length];
    const last = surname || SURNAMES[(hash(seed + ':last') + attempt * 13) % SURNAMES.length];
    const name = `${first} ${last}`;
    if (!taken.has(name)) { taken.add(name); return name; }
  }
  const name = `${firsts[hash(seed) % firsts.length]} ${surname || 'Indore'} ${taken.size}`;
  taken.add(name);
  return name;
}

const isStudent = (a: Actor) => a.job === 'School student' || a.job === 'College student';
export const isWorkingAdult = (a: Actor) =>
  (a.age ?? 25) >= 18 && !['Unemployed', 'Retired', 'School student', 'College student', 'Newborn'].includes(a.job);
export const ownVehicleOf = (state: WorldState, a: Actor) =>
  state.vehicles.find(v => v.ownerId === a.id && !v.companyId);

export interface Town450Stats {
  population: number; familyShare: number; marriedCouples: number;
  dualIncomeShare: number; school: number; college: number;
  schoolAge: number; collegeAge: number; workingAdults: number;
  vehicleOwnership: number; taxiDrivers: number; taxiFleet: number;
  deliveryRiders: number; unemployed: number; beds: number; bedCapacity: number;
}

export function town450Stats(state: WorldState): Town450Stats {
  const npcs = Object.values(state.npcs);
  const byId = new Map(npcs.map(a => [a.id, a]));
  const family = new Set<string>();
  for (const a of npcs) {
    const kin = [a.marriedTo, ...(a.parents || []), ...(a.parentIds || []), ...(a.childrenIds || []),
      ...Object.entries(a.relationships || {}).filter(([, r]) => ['married', 'siblings'].includes(r.status)).map(([id]) => id)];
    for (const id of kin) {
      const other = id ? byId.get(id) : undefined;
      if (other && other.home === a.home) { family.add(a.id); family.add(other.id); }
    }
  }
  const couples: [Actor, Actor][] = [];
  const seen = new Set<string>();
  for (const a of npcs) {
    const spouse = a.marriedTo ? byId.get(a.marriedTo) : undefined;
    if (!spouse || seen.has(a.id)) continue;
    seen.add(a.id); seen.add(spouse.id);
    couples.push([a, spouse]);
  }
  const working = npcs.filter(isWorkingAdult);
  const beds = Object.values(state.furniture || {}).flat().filter(p => p.kind === 'bed').length;
  return {
    population: npcs.length,
    familyShare: npcs.length ? family.size / npcs.length : 0,
    marriedCouples: couples.length,
    dualIncomeShare: couples.length
      ? couples.filter(([a, b]) => isWorkingAdult(a) && isWorkingAdult(b)).length / couples.length : 0,
    school: npcs.filter(a => a.job === 'School student').length,
    college: npcs.filter(a => a.job === 'College student').length,
    schoolAge: npcs.filter(a => (a.age ?? 99) >= 5 && (a.age ?? 99) <= 17).length,
    collegeAge: npcs.filter(a => (a.age ?? 0) >= 18 && (a.age ?? 0) <= 22).length,
    workingAdults: working.length,
    vehicleOwnership: working.length
      ? working.filter(a => ownVehicleOf(state, a)).length / working.length : 0,
    taxiDrivers: npcs.filter(a => a.job === 'Taxi driver').length,
    taxiFleet: state.vehicles.filter(v => v.companyId === 'taxi').length,
    deliveryRiders: npcs.filter(a => a.job === 'Food delivery rider').length,
    unemployed: npcs.filter(a => a.job === 'Unemployed' && !a.gangResident).length,
    beds,
    // A married couple shares one bed, so sleeping capacity is beds +
    // couples (each couple frees one physical bed for a child/newcomer).
    bedCapacity: beds + couples.length,
  };
}

/** Homes the seeder may use: discovered, so Phase 1 east housing joins
 *  in. Apartment blocks are excluded: their flats are finite and a
 *  household without its own flat has no assignable bed, so new families
 *  go to open houses (and any Phase 1 non-apartment housing). */
export function seedHomes(): Building[] {
  return TOWN.buildings.filter(b =>
    (['home', 'playerhome', 'residential', 'housing'].includes(b.kind)
    || /^home[_-]/.test(b.id)) && !isApartmentBuilding(b.id));
}

interface VenuePlan { building: Building; jobs: string[]; weight: number; cap: number; shift: [number, number]; salary: number }

/** Workplaces discovered from the map; unknown Phase 2 venues get generic staff. */
export function venuePlans(): VenuePlan[] {
  const plans: VenuePlan[] = [];
  for (const b of TOWN.buildings) {
    const id = b.id, kind = b.kind;
    const add = (jobs: string[], weight: number, cap: number, shift: [number, number], salary: number) =>
      plans.push({ building: b, jobs, weight, cap, shift, salary });
    if (id === 'office' || kind === 'office') add(['Software developer', 'Software developer', 'Office executive'], 10, 34, [540, 1020], 1750);
    else if (id === 'cafe' || kind === 'cafe' || kind === 'food' || kind === 'restaurant') add(['Restaurant server', 'Restaurant chef', 'Barista'], 3, 8, [720, 1200], 1380);
    else if (kind === 'hospital') add(['Nurse', 'Ward assistant', 'Pharmacist'], 5, 14, [540, 1020], 1520);
    else if (kind === 'school') add(['Teacher'], 3, 8, [510, 870], 1580);
    else if (kind === 'college') add(['Professor', 'Lecturer'], 3, 8, [510, 870], 1680);
    else if (kind === 'multiplex' || kind === 'cinema') add(['Multiplex staff', 'Multiplex staff', 'Shop assistant'], 4, 12, [720, 1320], 1320);
    else if (kind === 'bank') add(['Banker', 'Bill Clerk'], 3, 8, [540, 1020], 1580);
    else if (kind === 'garage') add(['Mechanic'], 3, 8, [600, 1080], 1480);
    else if (kind === 'showroom') add(['Vehicle salesperson'], 2, 6, [600, 1080], 1460);
    else if (kind === 'petrol') add(['Petrol pump attendant'], 2, 5, [360, 840], 1300);
    else if (kind === 'gunshop') add(['Arms shop assistant'], 1, 3, [600, 1080], 1400);
    else if (id === 'pharmacy') add(['Pharmacist', 'Shop assistant'], 2, 5, [600, 1080], 1420);
    else if (id === 'tailor') add(['Tailor'], 2, 5, [600, 1080], 1360);
    else if (id === 'poha') add(['Jeweller', 'Shop assistant'], 2, 5, [600, 1080], 1440);
    else if (kind === 'shop' || kind === 'market' || kind === 'mall') add(['Shop assistant', 'Grocer'], 4, 10, [600, 1080], 1340);
    else if (kind === 'bar') add(['Bartender', 'Bar server'], 2, 6, [960, 1440], 1480);
    else if (kind === 'pub') add(['Bartender', 'Pub server', 'Bouncer'], 3, 8, [1080, 1560], 1480);
    else if (kind === 'nightclub' || kind === 'club') add(['Bartender', 'Club server', 'Bouncer'], 3, 8, [1200, 1680], 1500);
    else if (id === 'cleaner') add(['Safai Karmachari'], 2, 6, [360, 840], 1280);
    else if (id === 'road_depot') add(['Road Repair Worker'], 2, 6, [480, 960], 1320);
    else if (kind === 'utility') add(['Electrician', 'Bill Clerk', 'Bijli Lineman'], 3, 8, [480, 960], 1420);
    else if (['home', 'playerhome', 'apartment', 'residential', 'housing', 'mayor_house', 'aid', 'mandir', 'masjid',
      'police', 'firestation', 'election', 'landmark'].includes(kind)) continue;
    else if (/^home[_-]/.test(id) || id.startsWith('gang_')) continue;
    // Any other Phase 2 venue (mall, gym, hotel, warehouse, ...): staff it
    // generically instead of ignoring it, sized by its footprint.
    else add(['Shop assistant', 'Office executive', 'Serving customers'], 3, Math.max(4, Math.round(b.w * b.h / 18)), [600, 1080], 1380);
  }
  return plans;
}

function addBed(state: WorldState, actor: Actor): void {
  const props = state.furniture[actor.home] ||= structuredClone(building(actor.home)?.interior.props || []);
  const id = `${actor.home}:town450-bed-${actor.id}`;
  if (props.some(p => p.id === id)) { actor.sleepBedId = id; return; }
  // Bunk over an existing bed first (Community Aid precedent): the foot
  // approach and path stay exactly as reachable as the base bed's, and no
  // new floor tile is sealed off in an already furnished home. Rotate the
  // base bed so bunks do not all stack on one mattress visually.
  const beds = props.filter(p => p.kind === 'bed');
  // Pick a base bed whose foot approach stays open and whose bunk does
  // not cover another bed's foot (household-capacity invariant).
  const inside = (px: number, py: number, p: Prop) =>
    px >= p.x - 0.3 && px < p.x + (p.w || 1) - 0.1 && py >= p.y - 0.3 && py < p.y + (p.h || 1) - 0.1;
  const footOf = (p: Prop) => ({ x: p.x, y: p.y + (p.h || 1) + 0.7 });
  const rotated = beds.map((_, i) => beds[(hash(actor.id) + i) % Math.max(1, beds.length)]);
  const base = rotated.find(candidate => {
    const foot = footOf(candidate);
    if (props.some(p => p !== candidate && inside(foot.x, foot.y, p))) return false;
    return !beds.some(other => other !== candidate && inside(footOf(other).x, footOf(other).y, candidate));
  }) || rotated[0];
  const room = building(actor.home);
  const bed: Prop = base
    ? { id, kind: 'bed', name: `${actor.name.split(' ')[0]} ka bed`, x: base.x, y: base.y, w: base.w || 2, h: base.h || 3, bedReservedFor: actor.id, ...(base.flatId ? { flatId: base.flatId } : {}) }
    : { id, kind: 'bed', name: `${actor.name.split(' ')[0]} ka bed`, x: 2, y: 2, w: 2, h: 3, bedReservedFor: actor.id };
  if (!base && room) { bed.x = Math.max(1, room.interior.width - 4); bed.y = 2; }
  props.push(bed);
  actor.sleepBedId = id;
}

function baseActor(state: WorldState, id: string, name: string, gender: 'male' | 'female', age: number, home: string, i: number): Actor {
  const rawSpawn = building(home)?.interior.spawn || { x: 12, y: 16 };
  // Spread around the door spawn instead of stacking every household
  // member on the same five tiles (see spreadSpawnPoint).
  const spawn = spreadSpawnPoint(state, home,
    { x: rawSpawn.x + (i % 5) - 2, y: rawSpawn.y }, id);
  const actor: Actor = {
    id, name, gender, age,
    ageGroup: age < 15 ? 'kid' : age < 21 ? 'teen' : age >= 60 ? 'elder' : 'adult',
    lifeStage: age < 15 ? 'kid' : age < 21 ? 'teen' : age >= 60 ? 'elder' : 'adult',
    zone: home, home, job: 'Unemployed', workplace: '',
    x: spawn.x, y: spawn.y,
    color: pick([0x5583bc, 0xbd6c79, 0x6b9775, 0xd49a4f, 0x8d78ac, 0x4f7cac, 0xc1666b, 0x5b8e7d], id),
    skin: pick([0xb77852, 0xcb946d, 0xd9ae87, 0xa56c46], id + ':skin'),
    hair: hash(id) % 6 === 0 ? 0x514139 : 0x252129,
    facing: 'down', activity: 'Getting ready at home',
    cash: 900 + hash(id) % 900, bank: 3500 + hash(id + ':bank') % 6500,
    needs: freshNeeds(), inventory: { groceries: 5 }, relationships: {}, contacts: [],
    wanted: 0, jailUntil: 0, hospitalUntil: 0, lastPaidDay: -1, taskProgress: 0,
    rentDue: state.minutes + 7 * 1440, scheduleOffset: scheduleOffsetFor(id),
    familySurname: name.split(' ').at(-1),
  };
  ensureFaithPlace(actor);
  return actor;
}

function marry(state: WorldState, a: Actor, b: Actor, householdId: string): void {
  a.marriedTo = b.id; b.marriedTo = a.id;
  a.marriedAt = state.minutes - (hash(a.id + b.id) % 4000) * 1440 / 12;
  b.marriedAt = a.marriedAt;
  a.householdId = householdId; b.householdId = householdId;
  a.childrenEligible = true; b.childrenEligible = true;
  const rel = { trust: 88, affection: 86, attraction: 78, status: 'married', memories: ['We are married and live in Indore.'] };
  a.relationships[b.id] = { ...rel, memories: [...rel.memories] };
  b.relationships[a.id] = { ...rel, memories: [...rel.memories] };
  if (!a.contacts.includes(b.id)) a.contacts.push(b.id);
  if (!b.contacts.includes(a.id)) b.contacts.push(a.id);
  state.households ||= {};
  const members = state.households[householdId]?.memberIds || [];
  state.households[householdId] = {
    id: householdId, homeId: a.home,
    memberIds: [...new Set([...members, a.id, b.id])],
    previousHousing: state.households[householdId]?.previousHousing || {},
    married: true, billsSplit: true,
  };
}

function linkParentChild(parent: Actor, child: Actor, householdId: string): void {
  child.householdId = householdId;
  child.parents = [...new Set([...(child.parents || []), parent.id])].slice(0, 2);
  child.parentIds = [...child.parents];
  parent.childrenIds = [...new Set([...(parent.childrenIds || []), child.id])];
  child.relationships[parent.id] = { trust: 92, affection: 88, attraction: 0, status: 'family', memories: ['Family. We live together in Indore.'] };
  parent.relationships[child.id] = { trust: 92, affection: 88, attraction: 0, status: 'family', memories: ['Family. We live together in Indore.'] };
  if (!child.contacts.includes(parent.id)) child.contacts.push(parent.id);
  if (!parent.contacts.includes(child.id)) parent.contacts.push(child.id);
}

/**
 * Marry single working housemates (same home building, both employed
 * adults, no gang/civic-protected roles) until the family share target
 * is reachable. Nobody moves home; couples share a bed via assignedBed.
 */
function marryExistingSingles(state: WorldState, neededFamily: number): number {
  const npcs = Object.values(state.npcs);
  const eligible = (a: Actor) => isWorkingAdult(a) && !a.marriedTo && !a.gang && !a.gangResident
    && !['Mayor', 'Mandir Pujari', 'Masjid Imam', 'Opposition Leader', 'Z+ Security Guard'].includes(a.job)
    && (a.age ?? 30) >= 22 && (a.age ?? 30) <= 52
    && !Object.values(a.relationships || {}).some(r => ['dating', 'married'].includes(r.status));
  let married = 0;
  const byHome = new Map<string, Actor[]>();
  for (const a of npcs.filter(eligible)) byHome.set(a.home, [...(byHome.get(a.home) || []), a]);
  // Deterministic order; expansion residents first so named leads keep
  // their established single storylines where possible.
  const rank = (a: Actor) => /^(police_officer|paramedic|delivery_rider|civic_|freelancer|teacher_|elder_)/.test(a.id) ? 0 : 1;
  for (const [home, list] of [...byHome.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (married >= neededFamily) break;
    // Apartment housemates live in different flats; marrying across
    // flats breaks bed assignment. Open houses only here.
    if (isApartmentBuilding(home)) continue;
    const men = list.filter(a => a.gender === 'male').sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
    const women = list.filter(a => a.gender === 'female').sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
    while (men.length && women.length && married < neededFamily) {
      const a = men.shift()!, b = women.shift()!;
      // Skip close kin already linked as siblings/family.
      if (['siblings', 'family'].includes(a.relationships[b.id]?.status || '')) continue;
      marry(state, a, b, `town450-household-${home}-${a.id}`);
      married += 2;
    }
  }
  return married;
}

const VEHICLE_KINDS: [string, string][] = [
  ['scooter', 'scooter'], ['motorcycle', 'motorcycle'], ['scooter', 'scooter'],
  ['hatchback', 'hatchback'], ['motorcycle', 'motorcycle'], ['sedan', 'sedan'],
  ['scooter', 'scooter'], ['hatchback', 'hatchback'], ['auto', 'auto-rickshaw'],
  ['suv', 'SUV'],
];

/** Top vehicle ownership up to the blueprint share of working adults. */
export function ensureVehicleOwnership(state: WorldState): number {
  const working = Object.values(state.npcs).filter(isWorkingAdult)
    .sort((a, b) => hash('vehicle:' + a.id) - hash('vehicle:' + b.id));
  const target = Math.round(working.length * VEHICLE_OWNERSHIP_TARGET);
  let owners = working.filter(a => ownVehicleOf(state, a)).length;
  let added = 0;
  for (const actor of working) {
    if (owners >= target) break;
    if (ownVehicleOf(state, actor)) continue;
    const id = `town450-vehicle-${actor.id}`;
    if (state.vehicles.some(v => v.id === id)) { owners++; continue; }
    const spot = chooseParkingSpot(state, actor.home, id, 45)
      || chooseParkingSpot(state, actor.workplace || actor.home, id, 70);
    if (!spot) continue;
    const [kind, label] = VEHICLE_KINDS[hash(actor.id) % VEHICLE_KINDS.length];
    const vehicle = {
      id, kind, name: `${actor.name.split(' ')[0]}'s ${label}`,
      x: spot.x, y: spot.y, zone: 'town', color: actor.color, facing: spot.facing,
      fuel: 55 + hash(id) % 45, health: 88 + hash(id + ':health') % 13,
      parking: spot, ownerId: actor.id,
    };
    state.vehicles.push(vehicle);
    rememberParkedVehicle(state, vehicle, spot);
    owners++; added++;
  }
  return added;
}

/**
 * One-time top-up to ~450 named residents. Safe on old saves (adds the
 * missing people around the established town) and idempotent afterwards.
 * If Phase 1/2 already grew the town past the target, nobody is removed.
 */
export function ensureTown450(state: WorldState): boolean {
  if ((state.town450Version || 0) >= TOWN450_VERSION) return false;
  state.town450Version = TOWN450_VERSION;
  const npcs = () => Object.values(state.npcs);
  if (npcs().length >= TOWN450_TARGET) {
    destackSpawnPositions(state);
    ensureVehicleOwnership(state);
    return true;
  }

  const taken = new Set(npcs().map(a => a.name));
  const dead = new Set((state.obituaries || []).map(o => o.id));
  let seq = 0;
  const nextId = (prefix: string) => {
    let id = '';
    do { id = `town450_${prefix}_${++seq}`; } while (state.npcs[id] || dead.has(id));
    return id;
  };

  // Homes weighted by interior area; apartment blocks only take a few
  // households (their flats are finite), open houses and any Phase 1
  // housing take the rest. Community Aid is reserved for the unemployed.
  const homes = seedHomes().filter(b => b.id !== 'community_aid');
  const homeWeight = (b: Building) => isApartmentBuilding(b.id)
    ? 1 : Math.max(1, Math.round(b.interior.width * b.interior.height / 220));
  const homeBag: string[] = [];
  for (const home of homes) for (let i = 0; i < homeWeight(home); i++) homeBag.push(home.id);
  let homeCursor = 0;
  const nextHome = () => homeBag[homeCursor++ % Math.max(1, homeBag.length)] || 'home_market';

  const plans = venuePlans();
  const planUse = new Map<string, number>();
  let planCursor = 0;
  const nextJob = (): { job: string; workplace: string; shift: [number, number]; salary: number } => {
    // Weighted round-robin over venues under their cap; overflow goes to
    // the largest venues so every worker still gets a real workplace.
    for (let tries = 0; tries < plans.length * 3; tries++) {
      const plan = plans[planCursor++ % plans.length];
      const used = planUse.get(plan.building.id) || 0;
      if (used >= plan.cap) continue;
      if (hash(`venue:${plan.building.id}:${used}`) % 10 >= plan.weight && tries < plans.length) continue;
      planUse.set(plan.building.id, used + 1);
      return {
        job: plan.jobs[used % plan.jobs.length], workplace: plan.building.id,
        shift: plan.shift, salary: plan.salary,
      };
    }
    const plan = plans[0];
    return { job: plan.jobs[0], workplace: plan.building.id, shift: plan.shift, salary: plan.salary };
  };

  const schoolNow = npcs().filter(a => a.job === 'School student').length;
  const collegeNow = npcs().filter(a => a.job === 'College student').length;
  const unemployedNow = npcs().filter(a => a.job === 'Unemployed' && !a.gangResident).length;
  const taxiNow = npcs().filter(a => a.job === 'Taxi driver').length;
  const ibusNow = npcs().filter(a => a.job === 'iBus driver').length;

  const toAdd = TOWN450_TARGET - npcs().length;
  const schoolAdd = Math.max(0, Math.min(SCHOOL_TARGET - schoolNow, toAdd));
  const collegeAdd = Math.max(0, Math.min(COLLEGE_TARGET - collegeNow, toAdd - schoolAdd));
  const unemployedAdd = Math.max(0, Math.min(
    Math.round(TOWN450_TARGET * 0.05) - unemployedNow, toAdd - schoolAdd - collegeAdd));
  const taxiAdd = Math.max(0, Math.min(TAXI_DRIVER_TARGET - taxiNow,
    toAdd - schoolAdd - collegeAdd - unemployedAdd));
  const ibusAdd = Math.max(0, Math.min(IBUS_DRIVER_TARGET - ibusNow,
    toAdd - schoolAdd - collegeAdd - unemployedAdd - taxiAdd));
  const workerAdd = toAdd - schoolAdd - collegeAdd - unemployedAdd - taxiAdd - ibusAdd;

  // Households first: couples (dual income), then students attached as
  // their children, so family share is built in rather than patched on.
  interface Household { id: string; home: string; adults: Actor[]; surname: string }
  const households: Household[] = [];
  const couples = Math.floor((workerAdd + taxiAdd + ibusAdd) / 2);
  // Food/medical chain staffing scales with the town: the generic venue
  // round-robin gave Aangan/Domino's/Wendy's and the hospital no new
  // staff at all (big tech venues absorbed every worker), leaving the
  // 191-town crew of 15 riders / 5 chefs / 15 paramedics to feed and
  // rescue 450. Top the chain up to 450-scale rosters first.
  const countJob = (job: string) => npcs().filter(a => a.job === job).length;
  const riderAdd = Math.max(0, Math.min(20 - countJob('Food delivery rider'), workerAdd));
  const chefAdd = Math.max(0, Math.min(9 - countJob('Restaurant chef'), workerAdd - riderAdd));
  const serverAdd = Math.max(0, Math.min(9 - countJob('Restaurant server') - countJob('Barista'), workerAdd - riderAdd - chefAdd));
  const paramedicAdd = Math.max(0, Math.min(19 - countJob('Paramedic'), workerAdd - riderAdd - chefAdd - serverAdd));
  const foodShifts: [number, number][] = [[360, 840], [720, 1200], [960, 1440]];
  const specialJobs: { job: string; workplace: string; shift: [number, number]; salary: number }[] = [
    ...Array.from({ length: taxiAdd }, (_, i) => ({
      job: 'Taxi driver', workplace: 'garage',
      shift: ([[360, 840], [840, 1320], [1320, 1800]] as [number, number][])[i % 3], salary: 1450,
    })),
    ...Array.from({ length: ibusAdd }, (_, i) => ({
      job: 'iBus driver', workplace: 'garage',
      shift: ([[360, 840], [840, 1320], [1320, 1800], [480, 960]] as [number, number][])[i % 4], salary: 1420,
    })),
    ...Array.from({ length: riderAdd }, (_, i) => ({
      job: 'Food delivery rider', workplace: 'cafe',
      shift: ([[360, 840], [600, 1080], [960, 1440]] as [number, number][])[i % 3], salary: 1380,
    })),
    ...Array.from({ length: chefAdd }, (_, i) => ({
      job: 'Restaurant chef', workplace: 'cafe', shift: foodShifts[i % 3], salary: 1420,
    })),
    ...Array.from({ length: serverAdd }, (_, i) => ({
      job: 'Restaurant server', workplace: 'cafe', shift: foodShifts[i % 3], salary: 1360,
    })),
    ...Array.from({ length: paramedicAdd }, (_, i) => ({
      job: 'Paramedic', workplace: 'hospital',
      shift: ([[360, 840], [840, 1320], [1320, 1800]] as [number, number][])[i % 3], salary: 1500,
    })),
  ];

  let adultIndex = 0;
  const makeWorker = (gender: 'male' | 'female', home: string, surname: string): Actor => {
    const id = nextId('resident');
    const age = 23 + hash(id + ':age') % 32;
    const actor = baseActor(state, id, uniqueName(state, taken, gender, id, surname), gender, age, home, adultIndex++);
    const spec = specialJobs.shift() || nextJob();
    actor.job = spec.job; actor.workplace = spec.workplace;
    actor.shift = [...spec.shift]; actor.workdays = 5; actor.salary = spec.salary;
    if (spec.job === 'Taxi driver' || spec.job === 'iBus driver') {
      // Pin the roster so the generic roster pass does not cap a night
      // shift at 20:00; 24/7 coverage needs real night drivers.
      const off = hash(id) % 7;
      actor.npcRoster = Array.from({ length: 7 }, (_, day) =>
        day === off || day === (off + 1) % 7 ? null : [...spec.shift] as [number, number]);
      actor.npcRosterVersion = 4;
    }
    state.npcs[id] = actor;
    addBed(state, actor);
    return actor;
  };

  for (let i = 0; i < couples; i++) {
    const home = nextHome();
    const surname = SURNAMES[hash(`household:${i}:${home}`) % SURNAMES.length];
    const husband = makeWorker('male', home, surname);
    const wife = makeWorker('female', home, surname);
    const householdId = `town450-household-${i + 1}`;
    marry(state, husband, wife, householdId);
    households.push({ id: householdId, home, adults: [husband, wife], surname });
  }
  // Odd worker out joins the last household as an adult sibling.
  if ((workerAdd + taxiAdd + ibusAdd) % 2 === 1 && households.length) {
    const household = households[households.length - 1];
    const sibling = makeWorker(hash('sibling') % 2 ? 'male' : 'female', household.home, household.surname);
    sibling.householdId = household.id;
    const anchor = household.adults[0];
    sibling.relationships[anchor.id] = { trust: 85, affection: 70, attraction: 0, status: 'siblings', memories: ['Family. We live together in Indore.'] };
    anchor.relationships[sibling.id] = { trust: 85, affection: 70, attraction: 0, status: 'siblings', memories: ['Family. We live together in Indore.'] };
    household.adults.push(sibling);
    state.households![household.id].memberIds.push(sibling.id);
  }

  const busStops = TOWN.busStops?.length ? TOWN.busStops : [];
  const nearestStop = (home: string) => {
    const door = building(home)?.door;
    if (!door || !busStops.length) return 'stop_playerhome';
    return [...busStops].sort((a, b) =>
      Math.hypot(a.x - door.x, a.y - door.y) - Math.hypot(b.x - door.x, b.y - door.y))[0].id;
  };
  const makeStudent = (kind: 'school' | 'college', index: number): void => {
    const household = households[index % Math.max(1, households.length)];
    const home = household?.home || nextHome();
    const surname = household?.surname || SURNAMES[hash(`student:${kind}:${index}`) % SURNAMES.length];
    const gender = index % 2 ? 'female' : 'male';
    const id = nextId(kind);
    const age = kind === 'school' ? 5 + (index * 7) % 13 : 18 + index % 5;
    const actor = baseActor(state, id, uniqueName(state, taken, gender, id, surname), gender, age, home, index);
    actor.job = kind === 'school' ? 'School student' : 'College student';
    actor.workplace = kind === 'school' ? 'school' : 'college';
    actor.salary = 0; actor.cash = 150; actor.bank = 400;
    actor.shift = [510, 870]; actor.workdays = 6;
    actor.schoolEnrollment = kind;
    actor.education = {
      kind, seatIndex: (kind === 'school' ? schoolNow : collegeNow) + index,
      busStopId: nearestStop(home), classRoom: index % 2 ? 'b' : 'a',
    };
    state.npcs[id] = actor;
    addBed(state, actor);
    if (household) {
      for (const parent of household.adults.slice(0, 2)) linkParentChild(parent, actor, household.id);
      state.households![household.id].memberIds.push(id);
    }
  };
  for (let i = 0; i < schoolAdd; i++) makeStudent('school', i);
  for (let i = 0; i < collegeAdd; i++) makeStudent('college', i);

  for (let i = 0; i < unemployedAdd; i++) {
    const gender = i % 2 ? 'female' : 'male';
    const id = nextId('unemployed');
    const actor = baseActor(state, id, uniqueName(state, taken, gender, id), gender,
      22 + hash(id + ':age') % 24, 'community_aid', i);
    actor.job = 'Unemployed'; actor.workplace = ''; actor.salary = 0; actor.workdays = 0;
    actor.cash = 400; actor.bank = 900;
    actor.activity = 'Looking for work at Community Aid Bhavan';
    actor.aidResident = true; actor.aidEnrolled = true;
    actor.aidEnrolledDay = Math.floor(state.minutes / 1440);
    state.npcs[id] = actor;
    addBed(state, actor);
  }

  // Existing singles: marry enough housemate pairs for the 75% family
  // share. New family residents are already counted in the stats.
  const stats = town450Stats(state);
  const familyNow = Math.round(stats.familyShare * stats.population);
  const needed = Math.max(0, Math.ceil(TOWN450_TARGET * 0.75) - familyNow);
  if (needed > 0) marryExistingSingles(state, needed);
  // Same-home pairs can run out (gender balance per house). Marry the
  // last few single workers across homes and move one spouse in, with
  // a reserved bed, until the 75% family share is actually reached.
  for (let guard = 0; guard < 30; guard++) {
    const now = town450Stats(state);
    if (now.familyShare >= 0.75) break;
    const blockCount = (home: string) => Object.values(state.npcs).filter(n => n.home === home).length;
    const singles = Object.values(state.npcs).filter(a => isWorkingAdult(a) && !a.marriedTo
      && !(isApartmentBuilding(a.home) && blockCount(a.home) <= 6)
      && !a.gang && !a.gangResident && (a.age ?? 30) >= 22 && (a.age ?? 30) <= 52
      && !['Mayor', 'Mandir Pujari', 'Masjid Imam', 'Opposition Leader', 'Z+ Security Guard'].includes(a.job)
      && !Object.values(a.relationships || {}).some(r => ['dating', 'married'].includes(r.status)))
      .sort((a, b) => a.id.localeCompare(b.id));
    // At least one partner must live outside an apartment block, so the
    // couple's home is an open house and no flat is stolen.
    const man = singles.find(a => a.gender === 'male'
      && singles.some(b => b.gender === 'female'
        && !(isApartmentBuilding(a.home) && isApartmentBuilding(b.home))));
    const woman = singles.find(a => a.gender === 'female' && a.id !== man?.id
      && !(man && isApartmentBuilding(man.home) && isApartmentBuilding(a.home))
      && !['siblings', 'family'].includes(a.relationships[man?.id || '']?.status || ''));
    if (!man || !woman) break;
    if (woman.home !== man.home) {
      // Move into whichever home is not an apartment block (flats are
      // finite; a spouse without a flat has no assignable bed).
      const target = !isApartmentBuilding(man.home) ? man : woman;
      const mover = target === man ? woman : man;
      mover.home = target.home;
      mover.zone = target.home;
      const spawn = spreadSpawnPoint(state, target.home,
        building(target.home)?.interior.spawn || { x: 12, y: 16 }, mover.id);
      mover.x = spawn.x; mover.y = spawn.y;
      addBed(state, mover);
    }
    marry(state, man, woman, `town450-household-move-${man.id}`);
  }

  // Established cast spawned stacked on shared home tiles long before
  // the 450 top-up; spread them too so a fresh save starts de-stacked.
  destackSpawnPositions(state);
  ensureVehicleOwnership(state);
  return true;
}

/**
 * Daily population stability: marriages first, then a newcomer family
 * only when the town falls below the band and beds allow it. Births are
 * handled by the lifecycle with the same 420-480 band and bed cap.
 * Returns a news line when a family arrives.
 */
export function tickTown450(state: WorldState): string | undefined {
  const day = Math.floor(state.minutes / 1440);
  const marker = state as WorldState & { town450Day?: number };
  if (marker.town450Day === day) return undefined;
  marker.town450Day = day;
  const population = Object.keys(state.npcs).length;
  if (population >= TOWN450_MIN && population < 440) {
    // Replacement marriages keep future births possible without adding
    // anyone: pair single working housemates, a few per day at most.
    marryExistingSingles(state, 4);
    return undefined;
  }
  if (population >= TOWN450_MIN) return undefined;
  const stats = town450Stats(state);
  if (stats.bedCapacity <= population + 2) return undefined;
  // A dual-income couple (plus a school child when there is room) moves
  // into the least crowded seed home and takes real local jobs.
  const taken = new Set(Object.values(state.npcs).map(a => a.name));
  const homes = seedHomes().filter(b => !isApartmentBuilding(b.id));
  const home = homes.sort((a, b) =>
    Object.values(state.npcs).filter(n => n.home === a.id).length
    - Object.values(state.npcs).filter(n => n.home === b.id).length)[0];
  if (!home) return undefined;
  const seq = (state.lifecycle?.sequence || 0) + 1000 + day;
  const surname = SURNAMES[hash(`newcomer:${day}`) % SURNAMES.length];
  const plans = venuePlans();
  const make = (gender: 'male' | 'female', suffix: string): Actor => {
    const id = `town450_newcomer_${day}_${suffix}`;
    const actor = baseActor(state, id, uniqueName(state, taken, gender, id, surname), gender,
      26 + hash(id) % 18, home.id, seq);
    const plan = plans[hash(id) % plans.length];
    actor.job = plan.jobs[0]; actor.workplace = plan.building.id;
    actor.shift = [...plan.shift]; actor.workdays = 5; actor.salary = plan.salary;
    state.npcs[id] = actor;
    addBed(state, actor);
    return actor;
  };
  const husband = make('male', 'a');
  const wife = make('female', 'b');
  const householdId = `town450-household-newcomer-${day}`;
  marry(state, husband, wife, householdId);
  ensureVehicleOwnership(state);
  return `${husband.name} aur ${wife.name} Indore shift ho gaye hain — ${building(husband.workplace)?.name || husband.workplace} aur ${building(wife.workplace)?.name || wife.workplace} me kaam shuru kar diya hai.`;
}

