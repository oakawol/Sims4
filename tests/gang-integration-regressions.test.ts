import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { freshNeeds } from '../shared/world';
import { GANGS } from '../shared/gang-world';
import { gangNightId } from '../shared/gangs';
import { lineOfSight } from '../shared/pathfinding';
import type { Actor } from '../shared/types';

function town() {
  const sim = new Simulation(), player = sim.addPlayer('gang-regression', 'Night worker', 'female');
  sim.state.minutes = 1220; sim.state.speed = 1; sim.state.eventsEnabled = false;
  sim.state.animals = []; sim.state.vehicles = []; sim.state.gangs!.nextClashAt = 1e9;
  Object.assign(player, { gang: 'malwa', gangCareer: { gang: 'malwa', joinedAt: 1200 },
    discoveredGangs: ['malwa'], job: 'Malwa Riders member', workplace: 'gang_malwa', rentDue: 1e9 });
  return { sim, player };
}

function raidOfficer(sim: Simulation): Actor {
  const officer = sim.state.npcs.rajesh;
  Object.assign(officer, { zone: 'town', x: 100.7, y: 42.8, facing: 'left', needs: freshNeeds(),
    npcRoster: Array.from({ length: 7 }, () => [0, 1440]), npcRosterVersion: 1 });
  const faction = sim.state.gangs!.factions.malwa;
  faction.discovered = true; faction.heat = 60; faction.lastRaidNight = gangNightId(sim.state.minutes);
  faction.raid = { id: 'physical-raid', night: faction.lastRaidNight, officerIds: [officer.id],
    startedAt: sim.state.minutes, status: 'approaching' };
  return officer;
}

function supply(sim: Simulation, actor: Actor) {
  Object.assign(actor, { zone: 'gang_malwa', x: 23, y: 11, needs: freshNeeds() });
}

describe('gang integration regressions', () => {
  it('advances a physical lab shift and ordinary movement without interrupting the simulation tick', () => {
    const { sim, player } = town(); sim.state.npcs = {};
    Object.assign(player, { zone: 'gang_malwa', x: 22, y: 6.7 });
    const cash = player.cash;
    expect(sim.command(player.id, { type: 'gangJob', action: 'accept', kind: 'lab' })).toContain('Lab task started');
    expect(() => sim.tick(19)).not.toThrow();
    expect(player.cash).toBe(cash); expect(player.gangMission?.progress).toBeCloseTo(19);
    expect(() => sim.tick(1)).not.toThrow();
    expect(player.cash).toBe(cash + 300); expect(player.gangMission).toBeUndefined();
    const y = player.y;
    sim.command(player.id, { type: 'move', dx: 0, dy: 1 });
    expect(() => sim.tick(.1)).not.toThrow(); expect(player.y).toBeGreaterThan(y);
  });

  it('records a raid officer witnessing a crime without stealing that officer for an ordinary pursuit', () => {
    const { sim, player } = town(), officer = raidOfficer(sim), victim = sim.state.npcs.rahul;
    Object.assign(player, { zone: 'town', ...GANGS.malwa.entrance });
    Object.assign(victim, { zone: 'town', x: player.x, y: player.y + 1.5, needs: freshNeeds() });
    sim.state.npcs = { [officer.id]: officer, [victim.id]: victim };
    expect(sim.command(player.id, { type: 'crime', kind: 'assault', targetId: victim.id })).toContain('was injured');
    const incident = sim.state.incidents.find(row => row.suspectId === player.id)!;
    expect(incident.identified).toBe(true); expect(player.wanted).toBeGreaterThan(0);
    expect(player.crimeMemory?.at(-1)?.witnessIds).toContain(officer.id);
    expect(incident.responderId).toBeUndefined();
    sim.tick(.25);
    expect(incident.responderId).toBeUndefined();
    expect(officer.targetZone).toBe('gang_malwa'); expect(officer.activity).toContain('raid');
  });

  it('detaches an overlapping saved crime responder while preserving the physical raid after reload', () => {
    const { sim, player } = town(), officer = raidOfficer(sim);
    Object.assign(player, { zone: 'town', ...GANGS.malwa.entrance, wanted: 1 });
    sim.state.incidents.push({ id: 'old-pursuit', kind: 'crime', status: 'pursuit', suspectId: player.id,
      responderId: officer.id, identified: true, crimeKind: 'assault', progress: 0, at: sim.state.minutes,
      zone: player.zone, x: player.x, y: player.y });
    const restored = new Simulation(structuredClone(sim.state));
    restored.state.npcs = { [officer.id]: restored.state.npcs[officer.id] }; restored.state.vehicles = [];
    restored.tick(.25);
    expect(restored.state.incidents.find(row => row.id === 'old-pursuit')?.responderId).toBeUndefined();
    const responding = restored.state.npcs[officer.id];
    expect(responding.targetZone).toBe('gang_malwa'); expect(responding.activity).toContain('raid');
    expect(restored.state.gangs!.factions.malwa.raid?.status).toBe('approaching');
  });

  it('blocks taxi passenger hatch travel while permitting cancellation and leaving the gang', () => {
    const { sim, player } = town(), buyer = sim.state.npcs.rahul;
    Object.assign(buyer, { zone: 'town', x: 98, y: 44, cash: 1000, needs: freshNeeds() });
    sim.state.npcs = { [buyer.id]: buyer }; supply(sim, player);
    expect(sim.command(player.id, { type: 'gangJob', action: 'accept', kind: 'sale' })).toContain('Package collected');
    expect(buyer.cash).toBe(400);
    Object.assign(player, { zone: 'town', ...GANGS.malwa.entrance, ridingVehicleId: 'taxi', taxiRideId: 'active-trip' });
    expect(sim.command(player.id, { type: 'gangGate', gangId: 'malwa', action: 'enter' })).toContain('passenger');
    expect(player.zone).toBe('town');
    expect(sim.command(player.id, { type: 'gangJob', action: 'cancel' })).toContain('cancelled');
    expect(buyer.cash).toBe(1000); expect(player.gangMission).toBeUndefined();
    expect(sim.command(player.id, { type: 'gangLeave' })).toContain('left the gang');
    expect(player.gangCareer).toBeUndefined(); expect(player.ridingVehicleId).toBe('taxi');
  });

  it('requires a clear physical handoff rather than paying a buyer through a concrete partition', () => {
    const { sim, player } = town(), buyer = sim.state.npcs.rahul;
    Object.assign(buyer, { zone: 'town', x: 98, y: 44, cash: 1000, needs: freshNeeds() });
    sim.state.npcs = { [buyer.id]: buyer }; supply(sim, player);
    sim.command(player.id, { type: 'gangJob', action: 'accept', kind: 'sale' });
    // East of the sleeping-quarters partition (x=12) on clear floor:
    // x=13,y=6 is inside the crew wardrobe, so use x=16.
    Object.assign(player, { zone: 'gang_malwa', x: 11.3, y: 6 });
    Object.assign(buyer, { zone: 'gang_malwa', x: 16, y: 6 });
    expect(lineOfSight(player.zone, player, buyer, sim.state.furniture[player.zone])).toBe(false);
    const cash = player.cash;
    expect(sim.command(player.id, { type: 'gangJob', action: 'complete' })).toContain('Meet your marked buyer');
    expect(player.cash).toBe(cash); expect(player.inventory.gang_drugs).toBe(1);
    player.x = 16; player.y = 7.5;
    expect(sim.command(player.id, { type: 'gangJob', action: 'complete' })).toContain('Earned ₹450');
    expect(player.cash).toBe(cash + 450); expect(player.inventory.gang_drugs).toBe(0);
  });
});
