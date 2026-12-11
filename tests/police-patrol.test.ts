import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import { findPath, isOpen } from '../shared/pathfinding';
import { POLICE_BEATS, PolicePatrols, stationAssignment } from '../shared/police';
import { Simulation } from '../shared/sim';
import { building, createState } from '../shared/world';
import { onShift } from '../shared/work';

function town() {
  const sim = new Simulation(); sim.addPlayer('observer', 'Patrol observer', 'female');
  sim.state.eventsEnabled = false; sim.state.minutes = 630;
  for (const npc of Object.values(sim.state.npcs)) { npc.lastMeal = 999; npc.inventory.water = 5; }
  return sim;
}
function patrolOfficer(sim: Simulation) {
  const npcs = Object.values(sim.state.npcs);
  const duty = npcs.filter(n => n.job === 'Police officer' && onShift(n, sim.state.minutes, npcs.indexOf(n)))
    .sort((a, b) => a.id.localeCompare(b.id));
  return stationAssignment(duty, sim.state.minutes).patrol[0];
}
function advance(sim: Simulation, minutes: number) {
  while (minutes > 0) { const step = Math.min(30, minutes); sim.tick(step); minutes -= step; }
}

describe('neighborhood police patrols', () => {
  it('saves a lockpick report, identifies the player only after a real town officer sees them, and resumes pursuit after reload', () => {
    let sim = town(); sim.state.minutes = 1380;
    const player = sim.state.players.observer, place = building('grocer')!;
    Object.assign(player, {zone:'town', ...place.door, inventory:{lockpick:1}});
    for (const nearby of Object.values(sim.state.npcs).filter(npc=>npc.job==='Police officer')) Object.assign(nearby, {zone:nearby.home, x:12, y:16});
    const officer = sim.state.npcs.imtiyaz;
    Object.assign(officer, {zone:'town', x:player.x+4, y:player.y, facing:'right', activity:'Standing'});

    expect(sim.command(player.id, {type:'breakIn', buildingId:'grocer', tool:'lockpick'})).toContain('12 game minutes');
    let incident = sim.state.incidents.find(row=>row.suspectId===player.id)!;
    expect(incident.identified).toBe(false);
    expect(incident.responderId).toBe(officer.id);
    expect(player.wanted).toBe(0);

    // The officer checks the reported door, turns toward the player, and
    // upgrades the saved investigation only after gaining a clear view.
    advance(sim, 1);
    incident = sim.state.incidents.find(row=>row.suspectId===player.id)!;
    expect(incident.identified).toBe(true);
    expect(incident.status).toBe('pursuit');
    expect(player.wanted).toBe(1);
    expect(player.crimeMemory).toEqual([expect.objectContaining({kind:expect.stringContaining('burglary'), identified:true, witnessIds:expect.arrayContaining([officer.id])})]);

    sim = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    const savedPlayer = sim.state.players.observer, savedIncident = sim.state.incidents.find(row=>row.suspectId===savedPlayer.id)!;
    expect(savedPlayer.wanted).toBe(1);
    expect(savedPlayer.crimeMemory?.[0].identified).toBe(true);
    expect(savedIncident.responderId).toBe(officer.id);
    sim.tick(.25);
    // Pursuit resumed after reload: the officer closed to handcuff range
    // during the identification minute, so he is arresting (handcuffing
    // takes time — not instant custody) rather than still chasing.
    expect(sim.state.npcs[officer.id].activity).toMatch(/Pursuing identified suspect|Arresting wanted suspect/);
    expect(savedPlayer.zone).not.toBe('police');
    advance(sim, 5);
    expect(savedPlayer.zone).toBe('police');
    expect(savedPlayer.crimeMemory).toHaveLength(1);
  });

  it('does not let another player impersonating police create a witness or town response', () => {
    const sim = town(); sim.state.minutes = 1380;
    const player = sim.state.players.observer, place = building('grocer')!;
    Object.assign(player, {zone:'town', ...place.door, inventory:{lockpick:1}});
    for (const officer of Object.values(sim.state.npcs).filter(npc=>npc.job==='Police officer')) {
      Object.assign(officer, {zone:officer.home, x:12, y:16});
    }
    const impostor = sim.addPlayer('impostor', 'Police Player', 'male');
    Object.assign(impostor, {zone:'town', x:player.x+1, y:player.y, job:'Police officer', role:'police', facing:'left'});

    expect(sim.command(player.id, {type:'breakIn', buildingId:'grocer', tool:'lockpick'})).toContain('12 game minutes');
    const incident = sim.state.incidents.find(row=>row.suspectId===player.id);
    expect(incident).toBeUndefined();
    expect(player.wanted).toBe(0);
    expect(player.crimeMemory?.[0].witnessIds).not.toContain(impostor.id);
  });

  it('keeps an unwitnessed burglary private when no real town officer is nearby', () => {
    const sim = town(); sim.state.minutes = 1380;
    const player = sim.state.players.observer, place = building('grocer')!;
    Object.assign(player, {zone:'town', ...place.door, inventory:{lockpick:1}});
    for (const officer of Object.values(sim.state.npcs).filter(npc=>npc.job==='Police officer')) {
      Object.assign(officer, {zone:officer.home, x:12, y:16});
    }

    expect(sim.command(player.id, {type:'breakIn', buildingId:'grocer', tool:'lockpick'})).toContain('12 game minutes');
    expect(sim.state.incidents.some(row=>row.kind==='crime'&&row.suspectId===player.id)).toBe(false);
    expect(player.crimeMemory).toEqual([expect.objectContaining({identified:false,witnessIds:[]})]);

    // With no resident police in the world, elapsed time alone cannot alert them.
    sim.state.npcs = {};
    advance(sim, 13);
    expect(sim.state.underworld!.opened.grocer).toBeDefined();
    expect(sim.state.incidents.some(row=>row.kind==='crime'&&row.suspectId===player.id)).toBe(false);
    expect(player.crimeMemory).toHaveLength(1);
  });

  it('lets a real officer who reaches an active lockpick investigate the door', () => {
    const sim = town(); sim.state.minutes = 1380;
    const player = sim.state.players.observer, place = building('grocer')!;
    Object.assign(player, {zone:'town', ...place.door, inventory:{lockpick:1}});
    for (const officer of Object.values(sim.state.npcs).filter(npc=>npc.job==='Police officer')) {
      Object.assign(officer, {zone:officer.home, x:12, y:16});
    }
    expect(sim.command(player.id, {type:'breakIn', buildingId:'grocer', tool:'lockpick'})).toContain('12 game minutes');
    expect(sim.state.incidents.some(row=>row.kind==='crime'&&row.suspectId===player.id)).toBe(false);

    const officer = sim.state.npcs.imtiyaz;
    Object.assign(officer, {zone:'town', x:player.x+7, y:player.y, facing:'right', activity:'Patrolling Market streets'});
    sim.tick(.25);
    const incident = sim.state.incidents.find(row=>row.kind==='crime'&&row.suspectId===player.id)!;
    expect(incident).toBeDefined();
    expect(incident.responderId).toBe(officer.id);
    expect(incident.identified).toBe(false);
    expect(player.wanted).toBe(0);
  });

  it('lets a routine patrol naturally reach an active lockpick and investigate without identifying the player yet', () => {
    const sim = town(); sim.state.minutes = 1380;
    const player = sim.state.players.observer, place = building('garage')!;
    Object.assign(player, {zone:'town', ...place.door, inventory:{lockpick:1}});
    for (const officer of Object.values(sim.state.npcs).filter(npc=>npc.job==='Police officer')) {
      Object.assign(officer, {zone:officer.home, x:12, y:16});
    }
    sim.command(player.id, {type:'breakIn', buildingId:'garage', tool:'lockpick'});
    expect(sim.state.incidents.some(row=>row.kind==='crime'&&row.suspectId===player.id)).toBe(false);

    const officer = patrolOfficer(sim);
    // On duty since 22:00, so at 23:00 he is already out on patrol at his
    // building door, not deep inside the home_lake apartment interior
    // (12,16 is now ~126 tiles of flat corridors from the exit).
    Object.assign(officer, {zone:'town', ...building('gunshop')!.door});
    const internals = sim as unknown as {
      policePatrols:{patrol:(actor:Actor)=>boolean};
      goals:Map<string,{zone:string;point:{x:number;y:number};activity:string;path:{x:number;y:number}[];key:string}>;
      followGoal:(actor:Actor,goal:{zone:string;point:{x:number;y:number};activity:string;path:{x:number;y:number}[];key:string},gm:number)=>void;
      reportObservedBurglaryAttempts:()=>void;
    };
    expect(internals.policePatrols.patrol(officer)).toBe(true);
    for (let step=0;step<600&&Math.hypot(officer.x-player.x,officer.y-player.y)>8;step++) {
      internals.policePatrols.patrol(officer);
      const patrolGoal = internals.goals.get(officer.id);
      if (patrolGoal) internals.followGoal(officer,patrolGoal,.25);
      sim.state.minutes += .25;
    }
    expect(Math.hypot(officer.x-player.x,officer.y-player.y)).toBeLessThanOrEqual(8);
    internals.reportObservedBurglaryAttempts();

    const incident = sim.state.incidents.find(row=>row.suspectId===player.id)!;
    expect(incident.identified).toBe(false);
    expect(incident.responderId).toBe(officer.id);
    expect(player.wanted).toBe(0);
  });

  it.each([
    ['injured', (officer:Actor)=>{officer.needs.health=20;}],
    ['hospitalized', (officer:Actor)=>{officer.hospitalUntil=2000;}],
    ['jailed', (officer:Actor)=>{officer.jailUntil=2000;}],
    ['in urgent need', (officer:Actor)=>{officer.needs.hunger=5;}],
  ] as const)('does not dispatch from an incapacitated %s officer standing by the lock', (_condition, incapacitate) => {
    const sim = town(); sim.state.minutes = 1380;
    const player = sim.state.players.observer, place = building('grocer')!;
    Object.assign(player, {zone:'town', ...place.door, inventory:{lockpick:1}});
    for (const officer of Object.values(sim.state.npcs).filter(npc=>npc.job==='Police officer')) {
      Object.assign(officer, {zone:officer.home, x:12, y:16});
    }
    const officer = sim.state.npcs.imtiyaz;
    Object.assign(officer, {zone:'town', x:player.x-4, y:player.y, facing:'left', activity:'Standing'});
    incapacitate(officer);

    sim.command(player.id, {type:'breakIn', buildingId:'grocer', tool:'lockpick'});
    expect(sim.state.incidents.some(row=>row.kind==='crime'&&row.suspectId===player.id)).toBe(false);
    expect(player.wanted).toBe(0);
  });

  it('dispatches another duty officer if the nearby lockpick witness is already assigned', () => {
    const sim = town(); sim.state.minutes = 1380;
    const player = sim.state.players.observer, place = building('grocer')!;
    Object.assign(player, {zone:'town', ...place.door, inventory:{lockpick:1}});
    for (const officer of Object.values(sim.state.npcs).filter(npc=>npc.job==='Police officer')) {
      Object.assign(officer, {zone:officer.home, x:12, y:16});
    }
    const witness = sim.state.npcs.imtiyaz;
    Object.assign(witness, {zone:'town', x:player.x-4, y:player.y, facing:'right', activity:'Investigating a report'});
    sim.state.incidents.push({id:'busy-witness',kind:'crime',zone:'town',x:30,y:30,status:'investigating',identified:false,responderId:witness.id,progress:0,at:sim.state.minutes});

    sim.command(player.id, {type:'breakIn', buildingId:'grocer', tool:'lockpick'});
    const incident = sim.state.incidents.find(row=>row.kind==='crime'&&row.suspectId===player.id)!;
    expect(incident.identified).toBe(true);
    expect(incident.responderId).toBeUndefined();

    (sim as unknown as {incidents:(gm:number)=>void}).incidents(.25);
    expect(incident.responderId).toBe('police_relief');
  });

  it('searches the last seen place instead of following a hidden suspect live', () => {
    const sim = town(); sim.state.minutes = 1380;
    const player = sim.state.players.observer, place = building('grocer')!;
    Object.assign(player, {zone:'town', ...place.door, inventory:{lockpick:1}});
    for (const nearby of Object.values(sim.state.npcs).filter(npc=>npc.job==='Police officer')) Object.assign(nearby, {zone:nearby.home, x:12, y:16});
    const officer = sim.state.npcs.imtiyaz;
    Object.assign(officer, {zone:'town', x:player.x+4, y:player.y, facing:'left', activity:'Standing'});
    sim.command(player.id, {type:'breakIn', buildingId:'grocer', tool:'lockpick'});
    const incident = sim.state.incidents.find(row=>row.suspectId===player.id)!;
    expect(incident.identified).toBe(true);
    const lastSeen = {x:incident.x,y:incident.y,zone:incident.zone};

    const hidingPlace = building('home_garden')!;
    Object.assign(player, {zone:hidingPlace.id, ...hidingPlace.interior.spawn});
    const restored = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    restored.tick(.25);
    const restoredOfficer = restored.state.npcs[officer.id];
    expect(restoredOfficer.targetZone).toBe(lastSeen.zone);
    expect(restoredOfficer.target).toMatchObject({x:lastSeen.x,y:lastSeen.y});
    expect(restoredOfficer.activity).toContain('Investigating last known location');

    const oldCase = restored.state.incidents.find(row=>row.suspectId===player.id)!;
    oldCase.status = 'resolved';
    const returnedPlayer = restored.state.players.observer;
    Object.assign(returnedPlayer, {zone:'town',x:restoredOfficer.x-4,y:restoredOfficer.y});
    restoredOfficer.facing = 'left';
    restored.tick(.25);
    expect(restored.state.incidents.some(row=>row.suspectId===player.id&&row.identified&&row.status==='pursuit')).toBe(true);
    expect(restoredOfficer.activity).toContain('Pursuing identified suspect');
  });

  it('connects every checkpoint to real streets without entering a locked business', () => {
    for (const beat of POLICE_BEATS) {
      expect(beat.stops.length).toBeGreaterThanOrEqual(4);
      for (let index = 0; index < beat.stops.length; index++) {
        const from = beat.stops[index], to = beat.stops[(index + 1) % beat.stops.length];
        expect(isOpen('town', from.x, from.y), from.name).toBe(true);
        expect(findPath('town', from, to).length, `${beat.id}: ${from.name}`).toBeGreaterThan(0);
      }
    }
  });

  it('spreads three on-duty officers over distinct beats and advances after a short check', () => {
    const state = createState(); state.minutes = 630;
    const officers = Object.values(state.npcs).filter(npc => npc.job === 'Police officer').slice(0, 3);
    const onDuty = new Set(officers.map(officer => officer.id));
    const destinations = new Map<string, {x:number;y:number;activity:string}>();
    const patrols = new PolicePatrols(state, {
      onDuty: actor => onDuty.has(actor.id), stop: () => {},
      goal: (actor, zone, point, activity) => { expect(zone).toBe('town'); destinations.set(actor.id, {...point,activity}); },
    });
    for (const officer of officers) patrols.patrol(officer);
    expect(new Set([...destinations.values()].map(point => point.activity.split(' · ')[0])).size).toBe(3);
    const officer = officers[0], first = destinations.get(officer.id)!;
    Object.assign(officer, { zone:'town', x:first.x, y:first.y });
    patrols.patrol(officer); expect(officer.activity).toContain('Checking');
    state.minutes += 4; patrols.patrol(officer);
    const next = destinations.get(officer.id)!;
    expect(Math.hypot(next.x-first.x,next.y-first.y)).toBeGreaterThan(2);
    onDuty.delete(officer.id); expect(patrols.patrol(officer)).toBe(false);
  });

  it('physically patrols, earns field wages, and resumes walking after a save reload', () => {
    let sim = town(); sim.state.minutes = 480;
    const officer = patrolOfficer(sim);
    Object.assign(officer, { zone:'town', ...building('police')!.door });
    const start = {x:officer.x,y:officer.y};
    advance(sim, 12);
    expect(officer.zone).toBe('town'); expect(officer.activity).toContain('Patrolling');
    expect(Math.hypot(officer.x-start.x,officer.y-start.y)).toBeGreaterThan(2);
    const saved = JSON.parse(JSON.stringify(sim.state)), before = {...saved.npcs[officer.id]};
    sim = new Simulation(saved);
    expect(sim.state.npcs[officer.id].x).toBe(before.x); expect(sim.state.npcs[officer.id].y).toBe(before.y);
    // Daily wages land after 120 attendance minutes (about 121 minutes
    // into this scenario, at ~10:00); 170 more minutes proves resumed
    // patrolling and payday with margin. Advancing 260 made this single
    // test take ~37s alone, so it timed out at the 60s cap under
    // parallel full-suite load even though wages were already paid.
    advance(sim, 170);
    // Rotation may have moved him to station duty by now; either is duty.
    expect(sim.state.npcs[officer.id].activity).toMatch(/Patrolling|Station duty|Constable duty/);
    expect(Math.hypot(sim.state.npcs[officer.id].x-before.x,sim.state.npcs[officer.id].y-before.y)).toBeGreaterThan(2);
    const wages = sim.state.ledger.filter(entry=>entry.actor===officer.id&&entry.reason==='Daily wages');
    expect(wages).toHaveLength(1);
    const gross=sim.state.npcs[officer.id].salary!;expect(wages[0].amount).toBe(gross - Math.round(gross * 0.02)); // net of 2% PF
    expect(sim.state.npcs[officer.id].lastPaidDay).toBe(0);
  }, 180000); // full-town sim: exceeds the 60s default under parallel load

  it('rotates even a lone overnight officer through every neighborhood', () => {
    const state = createState(), officer = state.npcs.imtiyaz, beats = new Set<string>();
    const patrols = new PolicePatrols(state, {onDuty:actor=>actor.id===officer.id,stop:()=>{},goal:(_actor,_zone,_point,activity)=>beats.add(activity.split(' · ')[0])});
    for (const at of [1320,1500,1680]) { state.minutes=at; patrols.patrol(officer); }
    expect(beats.size).toBe(3);
  });

  it('keeps officers on overnight rounds and lets an assigned shift end normally', () => {
    const sim = town(); sim.state.minutes = 1500;
    const officer = patrolOfficer(sim);
    Object.assign(officer, {zone:'town',...building('police')!.door});
    advance(sim, 12); expect(officer.activity).toContain('Patrolling'); expect(officer.zone).toBe('town');
    sim.state.minutes = 1840; advance(sim, 55);
    expect(officer.activity).toBe('Sleeping'); expect(officer.zone).toBe(officer.home);
  });

  it('dispatches duty patrols to reports while an off-duty witnessing officer can intervene', () => {
    const sim = town();
    sim.state.incidents.push({id:'anonymous',kind:'crime',zone:'town',...building('cafe')!.door,status:'investigating',identified:false,progress:0,at:sim.state.minutes});
    sim.tick(.25);
    const report = sim.state.incidents[0], responder = sim.state.npcs[report.responderId!] as Actor;
    expect(responder).toBeDefined();
    expect(onShift(responder,sim.state.minutes,Object.keys(sim.state.npcs).indexOf(responder.id))).toBe(true);
    expect(responder.activity).toContain('Investigating');
    const player = sim.state.players.observer, witness = sim.state.npcs.kavita, victim = sim.state.npcs.sunita;
    Object.assign(player,{zone:'town',x:50,y:30}); Object.assign(witness,{zone:'town',x:48,y:30,facing:'right'}); Object.assign(victim,{zone:'town',x:51,y:30});
    expect(onShift(witness,sim.state.minutes,Object.keys(sim.state.npcs).indexOf(witness.id))).toBe(false);
    sim.command(player.id,{type:'crime',kind:'robbery',targetId:victim.id});
    const pursuit = sim.state.incidents.find(incident=>incident.suspectId===player.id)!;
    expect(pursuit.responderId).toBe(witness.id);
    advance(sim, 4); expect(player.zone).toBe('police');
  });
});

