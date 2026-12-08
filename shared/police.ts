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

  /** Duty officers spread across beats; calls and personal needs take priority. */
  patrol(officer: Actor): boolean {
    if (officer.job !== 'Police officer' || !this.hooks.onDuty(officer)) {
      this.rounds.delete(officer.id); return false;
    }
    // A saved patrol round can resume after the personal need is complete;
    // never let its checking animation or next checkpoint replace that break.
    if (npcNeedsRecovery(officer)) return false;
    const officers = Object.values(this.state.npcs).filter(actor => actor.job === 'Police officer' &&
      actor.needs.health > 30 && !actor.hospitalUntil && !actor.jailUntil && !npcNeedsRecovery(actor) && this.hooks.onDuty(actor)).sort((a, b) => a.id.localeCompare(b.id));
    const rank = officers.findIndex(actor => actor.id === officer.id);
    if (rank < 0) return false;
    const cars=this.state.vehicles.filter(v=>v.kind==='police').slice(0,3);
    for(const [index,car] of cars.entries()){
      if(this.state.policeTeams?.some(t=>t.vehicleIds.includes(car.id)))continue;
      if(!car.driver)car.assignedTo=officers[index]?.id;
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
        if(officer.vehicle){const car=this.state.vehicles.find(v=>v.id===officer.vehicle);if(car?.driver===officer.id)delete car.driver;delete officer.vehicle;}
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
