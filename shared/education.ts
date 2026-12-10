import type { Actor, BusStop, Point, WorldState } from './types';
import { building, freshNeeds, TOWN } from './world';
import { closestOnRoad, findPath } from './pathfinding';
import { NPC_ROSTER_VERSION } from './rosters';

/**
 * Education & Multiplex district — people half (part 2).
 * Buildings `multiplex` / `school` / `college` and TOWN.busStops come from
 * the map branch; everything here degrades gracefully when they are absent
 * (old saves / standalone branch) and uses the exact same ids/coords.
 *
 * Synchronized timings: school AND college 08:30–14:30, Mon–Sat.
 * Yellow school bus: morning pickup 07:20–08:30, dismissal 14:30–15:30.
 */
export const SCHOOL_START_MIN = 510; // 08:30
export const SCHOOL_END_MIN = 870; // 14:30
export const BUS_PICKUP_START = 440; // 07:20 first stop
export const BUS_DISMISSAL_END = 930; // 15:30
export const SCHOOL_BUS_ID = 'school-bus';
export const SCHOOL_BUS_DRIVER_ID = 'school_bus_driver';
export const EDUCATION_VERSION = 1;

/** Day 0 = Monday … day 5 = Saturday, day 6 = Sunday (holiday). */
export const isSchoolDay = (day: number) => ((day % 7) + 7) % 7 < 6;
export const minuteOfDay = (minutes: number) => ((minutes % 1440) + 1440) % 1440;
export function schoolPhase(minutes: number): 'holiday' | 'pickup' | 'class' | 'dismissal' | 'off' {
  const day = Math.floor(minutes / 1440);
  if (!isSchoolDay(day)) return 'holiday';
  const m = minuteOfDay(minutes);
  if (m >= 405 && m < SCHOOL_START_MIN) return 'pickup';
  if (m >= SCHOOL_START_MIN && m < SCHOOL_END_MIN) return 'class';
  if (m >= SCHOOL_END_MIN && m < BUS_DISMISSAL_END) return 'dismissal';
  return 'off';
}

/** Child/teen safety: never gang, romance/DilSe, alcohol or jail systems. */
export const isMinor = (a?: Actor | null): boolean =>
  !!a && (a.ageGroup === 'kid' || a.ageGroup === 'teen' || (a.age !== undefined && a.age < 18));

/** Same stops/coords as the map branch (TOWN.busStops wins when present). */
export const FALLBACK_BUS_STOPS: BusStop[] = [
  { id: 'stop_playerhome', name: 'Aangan Apartments Bus Stop', x: 16, y: 48, buildingId: 'playerhome' },
  { id: 'stop_sukh_sagar', name: 'Sukh Sagar Apartments Bus Stop', x: 49, y: 48, buildingId: 'home_market' },
  { id: 'stop_gulmohar', name: 'Gulmohar Apartments Bus Stop', x: 15, y: 74, buildingId: 'home_garden' },
  { id: 'stop_neelam', name: 'Neelam Apartments Bus Stop', x: 51, y: 168, buildingId: 'home_lake' },
  { id: 'stop_surya', name: 'Surya Residency Bus Stop', x: 51, y: 74, buildingId: 'home_station' },
  { id: 'stop_sharma', name: 'Sharma House Bus Stop', x: 51, y: 22, buildingId: 'home_police' },
  { id: 'stop_gupta', name: 'Gupta House Bus Stop', x: 82, y: 152, buildingId: 'home_shop' },
  { id: 'stop_khan', name: 'Khan House Bus Stop', x: 83, y: 168, buildingId: 'home_river' },
  { id: 'stop_school', name: 'Indore Public School Bus Stop', x: 226, y: 152, buildingId: 'school' },
  { id: 'stop_college', name: 'Holkar College Bus Stop', x: 157, y: 152, buildingId: 'college' },
  { id: 'stop_multiplex', name: 'Indore Multiplex Bus Stop', x: 190, y: 152, buildingId: 'multiplex' },
];
export const busStops = (): BusStop[] => (TOWN.busStops?.length ? TOWN.busStops : FALLBACK_BUS_STOPS);
export const busStopById = (id?: string) => busStops().find(s => s.id === id);

/** Morning route: neighbourhood stops first, then school, then college. */
export const MORNING_ROUTE = ['stop_sharma', 'stop_sukh_sagar', 'stop_playerhome', 'stop_gulmohar', 'stop_surya', 'stop_neelam', 'stop_gupta', 'stop_khan', 'stop_college', 'stop_school'];
/** Afternoon: college, school, then drops back through the neighbourhoods. */
export const AFTERNOON_ROUTE = ['stop_college', 'stop_school', 'stop_khan', 'stop_gupta', 'stop_neelam', 'stop_surya', 'stop_gulmohar', 'stop_playerhome', 'stop_sukh_sagar', 'stop_sharma'];

export interface EducationState {
  version: number;
  phase: 'idle' | 'morning' | 'afternoon';
  day: number;
  stopIndex: number;
  dwellUntil?: number;
  passengers: string[];
  afternoonDay?: number;
  seeded?: boolean;
}

type Seed = [string, string, 'male' | 'female', number, string, string]; // id,name,gender,age,home,busStopId
const KIDS: Seed[] = [
  ['kid_aarav_mehta', 'Aarav Mehta', 'male', 10, 'home_office', 'stop_gupta'],
  ['kid_kiara_mehta', 'Kiara Mehta', 'female', 8, 'home_office', 'stop_gupta'],
  ['kid_vihaan_verma', 'Vihaan Verma', 'male', 11, 'home_cafe', 'stop_gupta'],
  ['kid_anaya_sharma', 'Anaya Sharma', 'female', 9, 'home_police', 'stop_sharma'],
  ['kid_ayaan_khan', 'Ayaan Khan', 'male', 12, 'home_river', 'stop_khan'],
  ['kid_zoya_khan', 'Zoya Khan', 'female', 10, 'home_river', 'stop_khan'],
  ['kid_kabir_patel', 'Kabir Patel', 'male', 13, 'home_craft', 'stop_neelam'],
  ['kid_meera_patel', 'Meera Patel', 'female', 11, 'home_craft', 'stop_neelam'],
  ['kid_ishaan_gupta', 'Ishaan Gupta', 'male', 9, 'home_shop', 'stop_gupta'],
  ['kid_sara_joshi', 'Sara Joshi', 'female', 12, 'home_vendor', 'stop_gupta'],
  ['kid_dev_yadav', 'Dev Yadav', 'male', 14, 'home_courier', 'stop_khan'],
  ['kid_ria_rao', 'Ria Rao', 'female', 13, 'home_elite', 'stop_sharma'],
];
const TEENS: Seed[] = [
  ['teen_aditya_mehta', 'Aditya Mehta', 'male', 17, 'home_office', 'stop_gupta'],
  ['teen_shreya_verma', 'Shreya Verma', 'female', 18, 'home_cafe', 'stop_gupta'],
  ['teen_rohan_sharma', 'Rohan Sharma', 'male', 19, 'home_police', 'stop_sharma'],
  ['teen_priya_khan', 'Priya Khan', 'female', 17, 'home_river', 'stop_khan'],
  ['teen_nikhil_patel', 'Nikhil Patel', 'male', 18, 'home_craft', 'stop_neelam'],
  ['teen_isha_gupta', 'Isha Gupta', 'female', 19, 'home_shop', 'stop_gupta'],
  ['teen_varun_joshi', 'Varun Joshi', 'male', 17, 'home_vendor', 'stop_gupta'],
  ['teen_kavya_rao', 'Kavya Rao', 'female', 18, 'home_elite', 'stop_sharma'],
  ['teen_aman_yadav', 'Aman Yadav', 'male', 19, 'home_courier', 'stop_khan'],
  ['teen_neha_medical', 'Neha Kulkarni', 'female', 18, 'home_medical', 'stop_neelam'],
];
const TEACHERS: [string, string, 'male' | 'female', string, string][] = [
  ['teacher_school_1', 'Sunita Deshpande', 'female', 'school', 'home_cafe'],
  ['teacher_school_2', 'Rajendra Mishra', 'male', 'school', 'home_police'],
  ['teacher_college_1', 'Dr Kavita Menon', 'female', 'college', 'home_elite'],
  ['teacher_college_2', 'Prof Arvind Saxena', 'male', 'college', 'home_office'],
];
export const EDUCATION_NPC_IDS = [...KIDS, ...TEENS].map(s => s[0]).concat(TEACHERS.map(t => t[0]), SCHOOL_BUS_DRIVER_ID);

const schoolRoster = () => Array.from({ length: 7 }, (_, d) => (d < 6 ? [SCHOOL_START_MIN, SCHOOL_END_MIN] as [number, number] : null));

function baseActor(id: string, name: string, gender: 'male' | 'female', i: number): Actor {
  return {
    id, name, gender, zone: 'playerhome', home: 'playerhome', job: 'Unemployed', workplace: '',
    color: [0x2e4a7a, 0x7a2e3a, 0x2e6b4f, 0x8a5a2b, 0x5a4a8a][i % 5],
    skin: [0xb77852, 0xcb946d, 0xd9ae87, 0xa56c46][i % 4], hair: 0x252129,
    facing: 'down', activity: 'At home', x: 12, y: 16, cash: 200, bank: 500,
    needs: freshNeeds(), inventory: { groceries: 2 }, relationships: {}, contacts: [],
    wanted: 0, jailUntil: 0, hospitalUntil: 0, lastPaidDay: -1, taskProgress: 0,
  };
}

/** Reserve a real bed in the family home so every student/teacher sleeps. */
function ensureBed(state: WorldState, actor: Actor): void {
  const props = state.furniture[actor.home] ||= structuredClone(building(actor.home)?.interior.props || []);
  const existing = props.find(p => p.kind === 'bed' && p.bedReservedFor === actor.id);
  if (existing) { actor.sleepBedId = existing.id; return; }
  const room = building(actor.home);
  const width = room?.interior.width || 24, height = room?.interior.height || 18;
  const blocked = (x: number, y: number) => props.some(p => !['chair', 'plant', 'door'].includes(p.kind)
    && x < p.x + (p.w || 1) && x + 2 > p.x && y < p.y + (p.h || 1) && y + 3 > p.y);
  for (let y = 1; y < height - 4; y++) for (let x = 1; x < width - 3; x++) {
    if (Math.abs(x - width / 2) < 3 && y > height - 7) continue; // keep entrance clear
    if (!blocked(x, y)) {
      const bed = { id: `${actor.home}:edu-bed-${actor.id}`, kind: 'bed', name: `${actor.name.split(' ')[0]} ka bed`, x, y, w: 2, h: 3, bedReservedFor: actor.id };
      props.push(bed); actor.sleepBedId = bed.id; return;
    }
  }
}

/** Seed/backfill students, teachers, bus driver, yellow school bus. Idempotent. */
export function ensureEducation(state: WorldState): boolean {
  // Fast path: tick() calls this every game minute.
  const deadIds = new Set((state.obituaries || []).map(o => o.id));
  if (state.education?.seeded && state.vehicles.some(v => v.id === SCHOOL_BUS_ID)
    && EDUCATION_NPC_IDS.every(id => state.npcs[id] || deadIds.has(id))) return false;
  let changed = false;
  state.education ||= { version: EDUCATION_VERSION, phase: 'idle', day: -1, stopIndex: 0, passengers: [] };
  const add = (actor: Actor) => { if (!state.npcs[actor.id] && !deadIds.has(actor.id)) { state.npcs[actor.id] = actor; changed = true; } return state.npcs[actor.id] || actor; };
  let i = 0;
  for (const [id, name, gender, age, home, stop] of KIDS) {
    const a = add(baseActor(id, name, gender, i++));
    Object.assign(a, { age, ageGroup: 'kid', job: 'School student', workplace: 'school', home, salary: 0, shift: [SCHOOL_START_MIN, SCHOOL_END_MIN], workdays: 6, education: { kind: 'school', seatIndex: KIDS.findIndex(k => k[0] === id), busStopId: stop, classRoom: KIDS.findIndex(k => k[0] === id) < 6 ? 'a' : 'b' } });
  }
  for (const [id, name, gender, age, home, stop] of TEENS) {
    const a = add(baseActor(id, name, gender, i++));
    Object.assign(a, { age, ageGroup: 'teen', job: 'College student', workplace: 'college', home, salary: 0, shift: [SCHOOL_START_MIN, SCHOOL_END_MIN], workdays: 6, education: { kind: 'college', seatIndex: TEENS.findIndex(t => t[0] === id), busStopId: stop, classRoom: TEENS.findIndex(t => t[0] === id) < 5 ? 'a' : 'b' } });
  }
  for (const [id, name, gender, workplace, home] of TEACHERS) {
    const a = add(baseActor(id, name, gender, i++));
    Object.assign(a, { age: 34 + (i % 4) * 5, ageGroup: 'adult', job: workplace === 'college' ? 'Professor' : 'Teacher', workplace, home, salary: 1450, shift: [SCHOOL_START_MIN, SCHOOL_END_MIN], workdays: 6, education: { kind: 'teacher', classRoom: id.endsWith('1') ? 'a' : 'b' } });
  }
  for (const a of Object.values(state.npcs)) if (EDUCATION_NPC_IDS.includes(a.id) && a.zone === 'playerhome' && a.home !== 'playerhome') {
    const spawn = building(a.home)?.interior.spawn || { x: 12, y: 16 };
    a.zone = a.home; a.x = spawn.x; a.y = spawn.y;
  }
  const driver = add(baseActor(SCHOOL_BUS_DRIVER_ID, 'Mohanlal Yadav', 'male', i++));
  Object.assign(driver, { age: 45, ageGroup: 'adult', job: 'School bus driver', workplace: 'school', home: 'home_courier', salary: 1150, shift: [420, 930], workdays: 6, education: { kind: 'driver' } });
  for (const id of EDUCATION_NPC_IDS) {
    const a = state.npcs[id]; if (!a) continue;
    a.npcRoster = a.education?.kind === 'driver' ? Array.from({ length: 7 }, (_, d) => d < 6 ? [420, 930] as [number, number] : null) : schoolRoster(); a.npcRosterVersion = NPC_ROSTER_VERSION;
    ensureBed(state, a);
    if (a.zone !== a.home && a.zone !== 'town' && a.zone !== a.workplace) { a.zone = a.home; const spawn = building(a.home)?.interior.spawn; if (spawn) { a.x = spawn.x; a.y = spawn.y; } }
    if (a.wanted) a.wanted = 0;
    if (a.jailUntil > state.minutes) a.jailUntil = 0;
  }
  // Yellow school bus (kind school_bus — the retired city-bus cleanup only
  // removes kind 'bus' / id 'city-bus', so this survives reloads).
  if (!state.vehicles.some(v => v.id === SCHOOL_BUS_ID)) {
    state.vehicles.push({ id: SCHOOL_BUS_ID, kind: 'school_bus', name: 'Indore School Bus', x: 230, y: 150.8, color: 0xf2b705, facing: 'right', zone: 'town', fuel: 100, health: 100, assignedTo: SCHOOL_BUS_DRIVER_ID, companyId: 'school', occupants: [] });
    changed = true;
  }
  state.education.seeded = true;
  return changed;
}

export const studentsOf = (state: WorldState) => Object.values(state.npcs).filter(a => a.education?.kind === 'school' || a.education?.kind === 'college');

/** Classroom seat point from real chair props, with a tidy fallback grid. */
export function classroomSeat(state: WorldState, actor: Actor): Point {
  const zone = actor.workplace;
  const chairs = (state.furniture[zone] || building(zone)?.interior.props || [])
    .filter(p => p.kind === 'chair' && /student|college bench/i.test(p.name))
    .sort((a, b) => a.id.localeCompare(b.id));
  const seat = chairs[(actor.education?.seatIndex || 0) % Math.max(1, chairs.length)];
  if (seat) return { x: seat.x + .4, y: seat.y + .4 };
  const idx = actor.education?.seatIndex || 0, room = actor.education?.classRoom === 'b' ? 18 : 3;
  return { x: room + (idx % 4) * 2.6 + .8, y: 7.6 + Math.floor(idx / 4) * 3 };
}
export function podiumPoint(state: WorldState, actor: Actor): Point {
  const zone = actor.workplace;
  const podiums = (state.furniture[zone] || building(zone)?.interior.props || [])
    .filter(p => /podium/i.test(p.name)).sort((a, b) => a.id.localeCompare(b.id));
  const podium = podiums[actor.education?.classRoom === 'b' ? 1 : 0] || podiums[0];
  if (podium) return { x: podium.x + 1, y: podium.y + 1.8 };
  return { x: actor.education?.classRoom === 'b' ? 23 : 8, y: 5.3 };
}

interface Hooks {
  goal: (a: Actor, zone: string, point: Point, activity: string) => void;
  stop: (id: string) => void;
  say: (id: string, text: string) => void;
}

export class EducationService {
  private path: Point[] = [];
  constructor(private state: WorldState, private hooks: Hooks) { ensureEducation(state); }

  private bus() { return this.state.vehicles.find(v => v.id === SCHOOL_BUS_ID); }
  private driver() { return this.state.npcs[SCHOOL_BUS_DRIVER_ID]; }
  private route() { return this.state.education!.phase === 'morning' ? MORNING_ROUTE : AFTERNOON_ROUTE; }

  /** NPC routine hook; returns true when education owns this resident now. */
  think(a: Actor): boolean {
    if (!a.education || a.jailUntil > this.state.minutes || a.hospitalUntil > this.state.minutes) return false;
    const phase = schoolPhase(this.state.minutes);
    const campus = a.workplace;
    const campusExists = !!building(campus);
    if (a.education.kind === 'teacher') {
      if (phase === 'class' && campusExists) {
        this.hooks.goal(a, campus, podiumPoint(this.state, a), a.workplace === 'college' ? 'Teaching · Lecture chal raha hai' : 'Teaching · Class ko padha rahe hain');
        return true;
      }
      if (phase === 'pickup' && campusExists) { this.hooks.goal(a, campus, podiumPoint(this.state, a), 'Classroom taiyaar kar rahe hain'); return true; }
      return false;
    }
    if (a.education.kind === 'driver') {
      if (this.state.education!.phase !== 'idle') { a.activity = 'Driving the school bus'; return true; }
      return false;
    }
    // Students
    if (a.ridingVehicleId === SCHOOL_BUS_ID) { a.activity = phase === 'dismissal' ? 'School bus se ghar ja rahe hain' : 'School bus me baithe hain'; return true; }
    if (phase === 'holiday' || phase === 'off') return false;
    if (!campusExists) { a.activity = 'School/college band hai aaj'; return phase === 'class'; }
    if (phase === 'class') {
      this.hooks.goal(a, campus, classroomSeat(this.state, a), a.education.kind === 'college' ? 'Studying · Lecture sun rahe hain' : 'Studying · Class me padhai');
      a.needs.social = Math.min(100, a.needs.social + .5);
      return true;
    }
    if (phase === 'pickup') {
      if (a.zone === campus) { this.hooks.goal(a, campus, classroomSeat(this.state, a), 'Studying · Class shuru hone wali hai'); return true; }
      const stop = busStopById(a.education.busStopId) || busStops()[0];
      const idx = a.education.seatIndex || 0;
      this.hooks.goal(a, 'town', { x: stop.x + (idx % 4) * .7 - 1, y: stop.y + 1.2 + Math.floor(idx / 4) * .6 }, `School bus ka intezaar · ${stop.name}`);
      return true;
    }
    // dismissal
    if (a.zone === campus) {
      const stop = busStopById(a.education.kind === 'college' ? 'stop_college' : 'stop_school')!;
      this.hooks.goal(a, 'town', { x: stop.x + ((a.education.seatIndex || 0) % 4) * .7 - 1, y: stop.y + 1.2 }, 'School bus ka intezaar · ghar jaana hai');
      return true;
    }
    if (a.zone === 'town') {
      const stop = busStopById(a.education.busStopId);
      if (stop && Math.hypot(a.x - stop.x, a.y - stop.y) < 5) {
        const spawn = building(a.home)?.interior.spawn || { x: 12, y: 16 };
        this.hooks.goal(a, a.home, spawn, 'Ghar pahunch gaye');
        return true;
      }
      // Still travelling to campus stop / waiting: keep current goal.
      return a.activity.includes('School bus');
    }
    return false;
  }

  /** Player (teacher / enrolled college student) boards free near the bus. */
  boardPlayer(player: Actor): string {
    const bus = this.bus();
    if (!bus || this.state.education!.phase === 'idle') return 'School bus abhi route par nahi hai. Subah 7:20–8:30 ya dopahar 2:30–3:30 try karo.';
    const enrolled = player.role === 'teacher' || (player as any).enrolledCollege || (player as any).degreeProgress !== undefined || (player as any).hasDegree;
    if (!enrolled) return 'School bus sirf students aur teachers ke liye hai. College me enroll karo ya teacher bano.';
    if (player.zone !== 'town' || Math.hypot(player.x - bus.x, player.y - bus.y) > 4) return 'School bus ke paas khade ho kar board karo.';
    if (player.vehicle) return 'Pehle apni gaadi se utro.';
    player.ridingVehicleId = SCHOOL_BUS_ID;
    player.x = bus.x; player.y = bus.y; player.activity = 'School bus me baithe hain';
    if (!this.state.education!.passengers.includes(player.id)) this.state.education!.passengers.push(player.id);
    bus.occupants = [...new Set([...(bus.occupants || []), player.id])];
    return 'School bus me baith gaye — free ride, campus par utar jaoge.';
  }
  alightPlayer(player: Actor): string {
    if (player.ridingVehicleId !== SCHOOL_BUS_ID) return 'Tum school bus me nahi ho.';
    this.alight(player);
    return 'School bus se utar gaye.';
  }
  private alight(a: Actor) {
    const bus = this.bus();
    delete a.ridingVehicleId;
    if (bus) { a.zone = 'town'; a.x = bus.x + 1.5; a.y = bus.y + 1.5; bus.occupants = (bus.occupants || []).filter(id => id !== a.id); }
    this.state.education!.passengers = this.state.education!.passengers.filter(id => id !== a.id);
    a.activity = 'School bus se utre';
  }

  tick(gm: number): void {
    if (gm <= 0) return;
    ensureEducation(this.state);
    const edu = this.state.education!, bus = this.bus(), driver = this.driver();
    if (!bus || !driver) return;
    const day = Math.floor(this.state.minutes / 1440), m = minuteOfDay(this.state.minutes);
    // Start routes on schedule (Mon–Sat only).
    if (edu.phase === 'idle' && isSchoolDay(day)) {
      if (m >= 404 && m < SCHOOL_START_MIN && edu.day !== day) this.startRoute('morning', day);
      else if (m >= SCHOOL_END_MIN && m < BUS_DISMISSAL_END && edu.day !== day) this.startRoute('afternoon', day);
      else if (m >= SCHOOL_END_MIN && m < BUS_DISMISSAL_END && edu.day === day && edu.afternoonDay !== day) this.startRoute('afternoon', day);
    }
    if (edu.phase === 'idle') {
      // Parked at school; driver free for normal routine.
      if (bus.driver) { delete bus.driver; if (driver.vehicle === SCHOOL_BUS_ID) delete driver.vehicle; }
      return;
    }
    // Driver rides with the bus.
    bus.driver = driver.id; driver.vehicle = SCHOOL_BUS_ID; driver.zone = 'town';
    driver.x = bus.x; driver.y = bus.y; driver.facing = bus.facing;
    driver.activity = 'Driving the school bus';
    // Passengers stay seated on the bus.
    for (const id of [...edu.passengers]) {
      const a = this.state.npcs[id] || this.state.players[id];
      if (!a) { edu.passengers = edu.passengers.filter(x => x !== id); continue; }
      a.zone = 'town'; a.x = bus.x; a.y = bus.y; a.ridingVehicleId = SCHOOL_BUS_ID;
    }
    if (edu.dwellUntil && this.state.minutes < edu.dwellUntil) { this.boardAlightAtStop(); return; }
    edu.dwellUntil = undefined;
    const route = this.route();
    const targetId = route[edu.stopIndex];
    if (!targetId) { this.finishRoute(); return; }
    const target = busStopById(targetId)!;
    if (Math.hypot(bus.x - target.x, bus.y - target.y) < 1.2) {
      edu.dwellUntil = this.state.minutes + 1;
      edu.stopIndex++;
      this.boardAlightAtStop(targetId);
      return;
    }
    const roadTarget = closestOnRoad(target);
    if (!this.path.length && Math.hypot(bus.x - target.x, bus.y - target.y) > 12) {
      const found = findPath('town', bus, roadTarget, undefined, true);
      // Ignore egress-only paths (bus off-road at a stop): they pull the bus
      // back to the same road point forever instead of reaching the stop.
      const last = found[found.length - 1];
      if (last && Math.hypot(last.x - roadTarget.x, last.y - roadTarget.y) < 2.5) this.path = found;
    }
    let budget = 12 * gm; // school bus speed (240-tile town), tiles per game minute
    while (budget > 0 && this.path.length) {
      const next = this.path[0], dx = next.x - bus.x, dy = next.y - bus.y, dist = Math.hypot(dx, dy);
      if (dist < .05) { this.path.shift(); continue; }
      const step = Math.min(budget, dist);
      bus.x += dx / dist * step; bus.y += dy / dist * step;
      bus.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      budget -= step;
      if (step >= dist) this.path.shift();
    }
    if (!this.path.length && Math.hypot(bus.x - target.x, bus.y - target.y) >= 1.2) {
      // Pull into the stop bay for the final stretch; further out, head for
      // the nearest road point so the route completes even before the
      // education-district roads exist (map branch not merged).
      const goal = Math.hypot(bus.x - target.x, bus.y - target.y) <= 12 || Math.hypot(bus.x - roadTarget.x, bus.y - roadTarget.y) < 2 ? target : roadTarget;
      const dx = goal.x - bus.x, dy = goal.y - bus.y;
      const step = 12 * gm;
      if (Math.abs(dx) > 1) { bus.x += Math.sign(dx) * Math.min(step, Math.abs(dx)); bus.facing = dx > 0 ? 'right' : 'left'; }
      else { bus.y += Math.sign(dy) * Math.min(step, Math.abs(dy)); bus.facing = dy > 0 ? 'down' : 'up'; }
    }
    driver.x = bus.x; driver.y = bus.y; driver.facing = bus.facing;
    for (const id of edu.passengers) { const a = this.state.npcs[id] || this.state.players[id]; if (a) { a.x = bus.x; a.y = bus.y; } }
  }

  private startRoute(phase: 'morning' | 'afternoon', day: number) {
    const edu = this.state.education!;
    edu.phase = phase; edu.day = day; if (phase === 'afternoon') edu.afternoonDay = day; edu.stopIndex = 0; edu.dwellUntil = undefined; this.path = [];
    // Afternoon starts at college: bus repositions there during class hours
    // (it parks at school after the morning run, a short hop south).
    if (phase === 'afternoon') {
      const bus = this.bus()!, college = busStopById('stop_college')!;
      if (Math.hypot(bus.x - college.x, bus.y - college.y) > 30) { bus.x = college.x; bus.y = college.y; }
    }
  }
  private finishRoute() {
    const edu = this.state.education!, bus = this.bus()!;
    for (const id of [...edu.passengers]) { const a = this.state.npcs[id] || this.state.players[id]; if (a) this.alight(a); }
    edu.passengers = []; edu.phase = 'idle'; edu.stopIndex = 0; this.path = [];
    delete bus.driver; bus.occupants = [];
    const driver = this.driver(); if (driver?.vehicle === SCHOOL_BUS_ID) delete driver.vehicle;
  }
  private boardAlightAtStop(stopId?: string) {
    const edu = this.state.education!, bus = this.bus()!;
    const route = this.route();
    const currentStopId = stopId || route[Math.max(0, edu.stopIndex - 1)];
    const stop = busStopById(currentStopId); if (!stop) return;
    // Alight: morning at own campus, afternoon at own home stop; players at campus/home stops.
    for (const id of [...edu.passengers]) {
      const a = this.state.npcs[id] || this.state.players[id]; if (!a) continue;
      const isPlayer = !!this.state.players[id];
      const morning = edu.phase === 'morning';
      const shouldAlight = isPlayer
        ? (morning ? ['stop_school', 'stop_college'].includes(currentStopId) : !['stop_school', 'stop_college'].includes(currentStopId))
        : morning
          ? (a.education?.kind === 'school' && currentStopId === 'stop_school') || (a.education?.kind === 'college' && currentStopId === 'stop_college')
          : a.education?.busStopId === currentStopId;
      if (shouldAlight) this.alight(a);
    }
    // Board waiting students at this stop.
    for (const a of studentsOf(this.state)) {
      if (a.ridingVehicleId || a.zone !== 'town') continue;
      const waitingHere = edu.phase === 'morning'
        ? a.education?.busStopId === currentStopId
        : (a.education?.kind === 'school' && currentStopId === 'stop_school') || (a.education?.kind === 'college' && currentStopId === 'stop_college');
      if (!waitingHere) continue;
      if (Math.hypot(a.x - bus.x, a.y - bus.y) > 6) continue;
      a.ridingVehicleId = SCHOOL_BUS_ID; a.x = bus.x; a.y = bus.y;
      a.activity = edu.phase === 'morning' ? 'School bus me baithe hain' : 'School bus se ghar ja rahe hain';
      this.hooks.stop(a.id);
      if (!edu.passengers.includes(a.id)) edu.passengers.push(a.id);
      bus.occupants = [...new Set([...(bus.occupants || []), a.id])];
    }
  }
}
