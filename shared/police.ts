import type { Actor, Point, WorldState } from './types';
import { building } from './world';
import { npcNeedsRecovery } from './npc-needs';

type PatrolStop = Point & { name: string };
type PatrolBeat = { id: string; name: string; stops: PatrolStop[] };
const outside = (id: string): PatrolStop => {
  const place = building(id)!;
  return { x: place.door.x, y: place.door.y + .8, name: place.name };
};

/** Short, connected neighborhood rounds, rather than waiting at road endpoints. */
export const POLICE_BEATS: PatrolBeat[] = [
  { id: 'civic', name: 'Civic quarter', stops: ['hospital', 'rajwada', 'office', 'police', 'bank'].map(outside) },
  { id: 'market', name: 'Market streets', stops: ['cafe', 'grocer', 'gunshop', 'garage', 'sarafa', 'tailor', 'poha'].map(outside) },
  { id: 'residential', name: 'Apartment neighborhoods', stops: ['home_market', 'home_garden', 'cleaner', 'playerhome', 'home_craft', 'home_courier', 'home_lake', 'home_station'].map(outside) },
];

/** Stable rank per officer: mostly constables, some head constables, few SIs. */
export function policeRankFor(officer: Actor): NonNullable<Actor['policeRank']> {
  if (officer.policeRank) return officer.policeRank;
  const hash = [...officer.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 7;
  return hash === 0 ? 'Sub-Inspector' : hash <= 2 ? 'Head Constable' : 'Constable';
}

/** Interior station-duty spots (police zone coordinates, beside real props). */
export const STATION_DESK = { x: 3.5, y: 5.4, facing: 'up', activity: 'Constable duty · FIR/case work — duty desk computer' };
export const STATION_ROAM_SPOTS = [
  { x: 6, y: 11.1, facing: 'down', activity: 'Station duty · Public counter — report sunna' },
  { x: 4.5, y: 3.4, facing: 'up', activity: 'Station duty · Case records check karna' },
  { x: 15.8, y: 5.5, facing: 'right', activity: 'Station duty · Holding cell check' },
  { x: 8.4, y: 9.4, facing: 'up', activity: 'Station duty · Interview desk par case baat-cheet' },
  { x: 15, y: 11.1, facing: 'down', activity: 'Station duty · Chai break — station ke andar' },
] as const;

export interface StationAssignment { desk?: Actor; roamers: Actor[]; patrol: Actor[] }

/**
 * Split the on-duty crew between the station interior and street patrol.
 * With a real roster (4-5 on duty) one constable always holds the duty
 * desk and 2-3 officers roam inside; the rest patrol. The crew rotates
 * every two game-hours so nobody is desk-bound all shift and the station
 * is never empty, day or night. Tiny test crews (<4) all patrol, as before.
 */
export function stationAssignment(officers: Actor[], minutes: number, crewSize = officers.length): StationAssignment {
  if (crewSize < 4 || !officers.length) return { roamers: [], patrol: [...officers] };
  // If part of the crew is out on a raid/pursuit, whoever remains still
  // holds the station (desk first) instead of it emptying.
  const stationCount = Math.min(officers.length, crewSize >= 6 ? 4 : 3);
  const start = Math.floor(minutes / 120) % officers.length;
  const rotated = officers.map((_, i) => officers[(start + i) % officers.length]);
  const desk = rotated.find(officer => policeRankFor(officer) === 'Constable') || rotated[0];
  const rest = rotated.filter(officer => officer.id !== desk.id);
  return { desk, roamers: rest.slice(0, stationCount - 1), patrol: rest.slice(stationCount - 1) };
}

interface PatrolHooks {
  onDuty(actor: Actor): boolean;
  goal(actor: Actor, zone: string, point: Point, activity: string): void;
  stop(id: string): void;
}
type Round = { beat: string; stop: number; checkingUntil?: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export class PolicePatrols {
  private rounds = new Map<string, Round>();
  constructor(private state: WorldState, private hooks: PatrolHooks) {}

  /** Interior duty: constable at the desk computer, officers roaming inside. */
  private stationDuty(officer: Actor, assignment: StationAssignment): boolean {
    const isDesk = assignment.desk?.id === officer.id;
    const roamIndex = assignment.roamers.findIndex(actor => actor.id === officer.id);
    if (!isDesk && roamIndex < 0) return false;
    officer.policeRank = policeRankFor(officer);
    this.rounds.delete(officer.id);
    // Roamers move between counter/records/cell/interview/chai every
    // ~12 game-minutes, offset so they never bunch on one spot.
    const spot = isDesk ? STATION_DESK
      : STATION_ROAM_SPOTS[(Math.floor(this.state.minutes / 12) + roamIndex * 2) % STATION_ROAM_SPOTS.length];
    const activity = isDesk ? spot.activity : `${officer.policeRank} · ${spot.activity}`;
    if (officer.zone === 'police' && distance(officer, spot) < .9) {
      if (officer.vehicle) { const car = this.state.vehicles.find(v => v.id === officer.vehicle); if (car?.driver === officer.id) delete car.driver; delete officer.vehicle; }
      this.hooks.stop(officer.id);
      officer.activity = activity;
      officer.facing = spot.facing;
      return true;
    }
    this.hooks.goal(officer, 'police', { x: spot.x, y: spot.y }, activity);
    return true;
  }

  /** Duty officers spread across beats; calls and personal needs take priority. */
  patrol(officer: Actor): boolean {
    if (officer.job !== 'Police officer' || !this.hooks.onDuty(officer)) {
      this.rounds.delete(officer.id); return false;
    }
    // A saved patrol round can resume after the personal need is complete;
    // never let its checking animation or next checkpoint replace that break.
    if (npcNeedsRecovery(officer)) return false;
    // Officers already answering an incident/pursuit are out of the pool,
    // so a replacement rotates into the station instead of it emptying.
    const busy = new Set<string>([
      ...(this.state.policeTeams || []).flatMap(team => team.officerIds),
      ...this.state.incidents.filter(i => i.responderId && !['resolved', 'treated', 'extinguished'].includes(i.status)).map(i => i.responderId!),
    ]);
    const crew = Object.values(this.state.npcs).filter(actor => actor.job === 'Police officer' &&
      actor.needs.health > 30 && !actor.hospitalUntil && !actor.jailUntil && !npcNeedsRecovery(actor) && this.hooks.onDuty(actor));
    const officers = crew.filter(actor => !busy.has(actor.id) &&
      !/Searching gang|gang hideout|Raid|Pursuing|Arresting|Roadblock/i.test(actor.activity))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (!officers.some(actor => actor.id === officer.id)) return false;
    const assignment = stationAssignment(officers, this.state.minutes, crew.length);
    if (this.stationDuty(officer, assignment)) return true;
    const rank = assignment.patrol.findIndex(actor => actor.id === officer.id);
    if (rank < 0) return false;
    officer.policeRank = policeRankFor(officer);
    const cars = this.state.vehicles.filter(v => v.kind === 'police').slice(0, 3);
    for (const [index, car] of cars.entries()) {
      if (this.state.policeTeams?.some(t => t.vehicleIds.includes(car.id))) continue;
      if (!car.driver) car.assignedTo = assignment.patrol[index]?.id;
    }
    // Rotate sparse overnight crews too, so no neighborhood is permanently skipped.
    const rotation = Math.floor(this.state.minutes / 180);
    const beat = POLICE_BEATS[(rank + rotation) % POLICE_BEATS.length];
    let round = this.rounds.get(officer.id);
    if (!round || round.beat !== beat.id) {
      const origin = officer.zone === 'town' ? officer : building(officer.zone)?.door || building(officer.home)!.door;
      const nearest = beat.stops.reduce((best, stop, index) => distance(origin, stop) < distance(origin, beat.stops[best]) ? index : best, 0);
      round = { beat: beat.id, stop: (nearest + Math.floor(rank / POLICE_BEATS.length)) % beat.stops.length };
      this.rounds.set(officer.id, round);
    }
    let stop = beat.stops[round.stop];
    if (officer.zone === 'town' && distance(officer, stop) < .9) {
      round.checkingUntil ??= this.state.minutes + 3;
      if (this.state.minutes < round.checkingUntil) {
        if (officer.vehicle) { const car = this.state.vehicles.find(v => v.id === officer.vehicle); if (car?.driver === officer.id) delete car.driver; delete officer.vehicle; }
        this.hooks.stop(officer.id);
        officer.activity = `Patrolling ${beat.name} · Checking ${stop.name}`;
        // Check both sides of the street instead of staring in the direction of arrival.
        officer.facing = ['up', 'right', 'down', 'left'][Math.floor(this.state.minutes) % 4];
        return true;
      }
      round.stop = (round.stop + 1) % beat.stops.length;
      delete round.checkingUntil;
      stop = beat.stops[round.stop];
    } else delete round.checkingUntil;
    this.hooks.goal(officer, 'town', stop, `Patrolling ${beat.name} · ${stop.name}`);
    return true;
  }
}
