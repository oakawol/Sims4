import { describe, expect, it } from 'vitest';
import { PolicePatrols, policeRankFor, stationAssignment, STATION_DESK, STATION_ROAM_SPOTS } from '../shared/police';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';
import { onShift } from '../shared/work';

function town(minutes: number) {
  const sim = new Simulation(); sim.addPlayer('observer', 'Station observer', 'female');
  sim.state.eventsEnabled = false; sim.state.minutes = minutes;
  for (const npc of Object.values(sim.state.npcs)) { npc.lastMeal = 999; npc.inventory.water = 5; }
  return sim;
}
function dutyOfficers(sim: Simulation) {
  const npcs = Object.values(sim.state.npcs);
  return npcs.filter(n => n.job === 'Police officer' && onShift(n, sim.state.minutes, npcs.indexOf(n)));
}

describe('police station interior duty', () => {
  it('assigns a constable desk + roaming officers, rest patrol, rotating every 2 hours', () => {
    const sim = town(630);
    const officers = dutyOfficers(sim);
    expect(officers.length).toBeGreaterThanOrEqual(4);
    const first = stationAssignment(officers, 630);
    expect(first.desk).toBeDefined();
    expect(policeRankFor(first.desk!)).toBe('Constable');
    expect(first.desk!.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/); // real name, not "Police Officer 6"
    expect(first.roamers.length).toBeGreaterThanOrEqual(2);
    expect(first.patrol.length).toBeGreaterThanOrEqual(1);
    expect(first.roamers.length + first.patrol.length + 1).toBe(officers.length);
    // Rotation: a later block puts a different constable on the desk.
    const desks = new Set([0, 120, 240, 360, 480].map(t => stationAssignment(officers, t).desk!.id));
    expect(desks.size).toBeGreaterThan(1);
    // Tiny crews keep the old all-patrol behaviour.
    expect(stationAssignment(officers.slice(0, 3), 630).desk).toBeUndefined();
  });

  it('station is never empty day or night: desk + roamers physically inside', () => {
    for (const minutes of [630, 900, 1380, 1500, 120]) {
      const sim = town(minutes);
      const officers = dutyOfficers(sim);
      if (officers.length < 4) continue;
      // Station crew starts inside (as in the live game), patrol at the door.
      const assignment = stationAssignment([...officers].sort((a, b) => a.id.localeCompare(b.id)), minutes);
      if (assignment.desk) Object.assign(assignment.desk, { zone: 'police', x: STATION_DESK.x, y: STATION_DESK.y, vehicle: undefined, activity: STATION_DESK.activity });
      assignment.roamers.forEach((officer, i) => Object.assign(officer, { zone: 'police', x: STATION_ROAM_SPOTS[i].x, y: STATION_ROAM_SPOTS[i].y, vehicle: undefined, activity: STATION_ROAM_SPOTS[i].activity }));
      for (const officer of assignment.patrol) Object.assign(officer, { zone: 'town', ...building('police')!.door, vehicle: undefined });
      let elapsed = 0;
      while (elapsed < 40) { sim.tick(2); elapsed += 2; }
      const inside = officers.filter(o => o.zone === 'police');
      // A gang raid can pull part of the night crew out; whoever remains
      // still holds the desk + at least one roaming spot.
      expect(inside.length, `minutes ${minutes}`).toBeGreaterThanOrEqual(2);
      expect(inside.some(o => o.activity.includes('Constable duty')), `desk at ${minutes}`).toBe(true);
      expect(inside.filter(o => o.activity.includes('Station duty')).length, `roamers at ${minutes}`).toBeGreaterThanOrEqual(1);
      expect(officers.some(o => /Patrolling|Returning police car|Investigating|Searching last known/.test(o.activity)), `patrol at ${minutes}`).toBe(true);
    }
  }, 180000);

  it('roamers cycle counter/records/cell/interview/chai spots inside the station', () => {
    const sim = town(630);
    const officers = dutyOfficers(sim);
    const goals = new Map<string, { zone: string; x: number; y: number; activity: string }>();
    const patrols = new PolicePatrols(sim.state, {
      onDuty: actor => officers.some(o => o.id === actor.id),
      stop: () => {},
      goal: (actor, zone, point, activity) => goals.set(actor.id, { zone, ...point, activity }),
    });
    const seen = new Set<string>();
    for (let t = 630; t < 630 + 12 * STATION_ROAM_SPOTS.length; t += 12) {
      sim.state.minutes = t; goals.clear();
      for (const officer of officers) patrols.patrol(officer);
      const stationGoals = [...goals.values()].filter(g => g.zone === 'police');
      expect(stationGoals.length).toBeGreaterThanOrEqual(3);
      for (const goal of stationGoals) seen.add(goal.activity);
    }
    expect([...seen].some(a => a.includes('FIR/case work'))).toBe(true);
    expect([...seen].some(a => a.includes('Public counter'))).toBe(true);
    expect([...seen].some(a => a.includes('Holding cell'))).toBe(true);
    expect([...seen].some(a => a.includes('Chai break'))).toBe(true);
    expect(STATION_DESK.activity).toContain('duty desk computer');
  });
});
