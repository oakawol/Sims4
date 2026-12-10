import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { freshNeeds } from '../shared/world';
import { crimeSeverity, desiredOfficers } from '../shared/wanted';

function fixture() {
  const sim = new Simulation();
  const player = sim.addPlayer('p1', 'Suspect', 'male');
  sim.state.minutes = 600; sim.state.eventsEnabled = false;
  Object.assign(player, { zone: 'town', x: 50, y: 58, rentDue: 1e9, needs: freshNeeds() });
  const officers = Object.values(sim.state.npcs).filter(n => n.job === 'Police officer');
  officers.forEach((n, i) => Object.assign(n, {
    zone: 'town', x: 20 + i * 0.5, y: 40, needs: freshNeeds(),
    npcRoster: Array.from({ length: 7 }, () => [0, 1440]),
  }));
  for (const n of Object.values(sim.state.npcs)) n.lastMeal = 1e9;
  return { sim, player, officers };
}

describe('bus removed completely', () => {
  it('fresh town has no bus vehicle, driver job or bus command', () => {
    const { sim, player } = fixture();
    expect(sim.state.vehicles.some(v => v.kind === 'bus' || v.id === 'city-bus')).toBe(false);
    expect(Object.values(sim.state.npcs).some(a => a.job === 'Bus driver')).toBe(false);
    expect(sim.command(player.id, { type: 'bus', destination: 'cafe' })).toMatch(/ended|taxi/i);
  });

  it('migration removes a saved bus, its passengers and the driver job safely', () => {
    const { sim, player } = fixture();
    const state = structuredClone(sim.state);
    state.vehicles.push({ id: 'city-bus', kind: 'bus', name: 'City Bus', color: 0, x: 50, y: 58, zone: 'town', facing: 'right', fuel: 100, health: 100, occupants: [player.id], busRoute: { stopIndex: 0, dwell: 0, path: [] } } as any);
    const savedPlayer = state.players[player.id] as any;
    savedPlayer.ridingVehicleId = 'city-bus'; savedPlayer.busDestination = 'cafe'; savedPlayer.activity = 'Riding bus to cafe';
    const driver = Object.values(state.npcs).find(a => a.job === 'Taxi driver')!;
    driver.job = 'Bus driver'; driver.activity = 'Driving city bus route';
    const restored = new Simulation(state);
    expect(restored.state.vehicles.some(v => v.kind === 'bus' || v.id === 'city-bus')).toBe(false);
    expect(restored.state.players[player.id].ridingVehicleId).toBeUndefined();
    expect((restored.state.players[player.id] as any).busDestination).toBeUndefined();
    expect(restored.state.npcs[driver.id].job).toBe('Taxi driver');
  });
});

describe('wanted system', () => {
  it('severity and backup scale with stars', () => {
    expect(crimeSeverity('theft')).toBe(1);
    expect(crimeSeverity('robbery')).toBe(1);expect(crimeSeverity('assault')).toBe(2);
    expect(crimeSeverity('gun assault')).toBe(3);
    expect([1, 2, 3, 4, 5].map(w => desiredOfficers(w))).toEqual([1, 1, 2, 4, 6]);
  });

  it('officer patrolling beside a 3-star player sees them, shouts stop and chases with backup + roadblock', () => {
    const { sim, player, officers } = fixture();
    player.wanted = 3;
    // Adjacent officer facing AWAY (the screenshot bug) must still react.
    Object.assign(officers[0], { x: player.x + 1.5, y: player.y, facing: 'right' });
    sim.tick(0.25);
    const team = sim.state.policeTeams!.find(t => t.suspectId === player.id)!;
    expect(team).toBeTruthy();
    expect(team.desiredOfficers).toBe(2);
    expect(team.officerIds).toContain(officers[0].id);
    expect(team.officerIds.length).toBe(2);
    expect(team.roadblocks?.length).toBe(1);
    expect(officers[0].speech?.text).toMatch(/Stop! Police/);
    expect(sim.notices.some(n => /Stop/.test(n.text))).toBe(true);
  });

  it('3-star wanted on a scooter spawns pursuing police within minutes even with no officer in sight', () => {
    const { sim, player } = fixture();
    const scooter = sim.state.vehicles.find(v => v.kind === 'scooter')!;
    Object.assign(scooter, { x: player.x, y: player.y, zone: 'town' }); delete scooter.driver;
    player.vehicle = scooter.id; scooter.driver = player.id;
    player.wanted = 3; // no crime memory, no incident: legacy/screenshot state
    for (let i = 0; i < 12; i++) sim.tick(0.25); // 3 game minutes
    const team = sim.state.policeTeams!.find(t => t.suspectId === player.id)!;
    expect(team).toBeTruthy();
    // Unseen 3-star suspect: last-known search sends 5-6 officers.
    expect(team.officerIds.length).toBe(6);
    const pursuing = team.officerIds.map(id => sim.state.npcs[id]);
    expect(pursuing.some(o => /Pursuing|roadblock|patrol car|Searching/i.test(o.activity))).toBe(true);
    expect(team.vehicleIds.length).toBeGreaterThan(0);
  });

  it('handcuff timer arrests a stopped suspect; jail + scaled fine apply', () => {
    const { sim, player, officers } = fixture();
    player.wanted = 2; player.cash = 5000;
    Object.assign(officers[0], { x: player.x + 1, y: player.y });
    sim.tick(0.5);
    expect(player.handcuffProgress || 0).toBeGreaterThan(0);
    expect(player.jailUntil || 0).toBeLessThanOrEqual(sim.state.minutes);
    for (let i = 0; i < 10 && (player.jailUntil || 0) <= sim.state.minutes; i++) {
      Object.assign(officers[0], { zone: 'town', x: 50, y: 58 }); delete officers[0].vehicle;
      Object.assign(player, { zone: 'town', x: 51, y: 58 });
      sim.tick(0.25);
    }
    expect(player.jailUntil).toBeGreaterThan(sim.state.minutes);
    expect(player.wanted).toBe(0);
    expect(player.zone).toBe('police');
    expect(player.cash).toBeLessThan(5000);
  });

  it('hiding unseen decays stars and clears the warrant', () => {
    const { sim, player, officers } = fixture();
    officers.forEach(o => Object.assign(o, { zone: 'police', x: 10, y: 10 }));
    player.wanted = 1;
    player.zone = player.home; // hiding indoors counts double
    for (let i = 0; i < 60 && player.wanted > 0; i++) sim.tick(0.5);
    expect(player.wanted).toBe(0);
  });

  it('civilian witness report identifies the suspect after a delay', () => {
    const { sim, player } = fixture();
    const victim = sim.state.npcs.sunita;
    Object.assign(victim, { zone: 'town', x: player.x + 1, y: player.y, needs: freshNeeds() });
    // Move every officer far away so only the civilian sees the robbery.
    Object.values(sim.state.npcs).filter(n => n.job === 'Police officer')
      .forEach(o => Object.assign(o, { zone: 'police', x: 10, y: 10 }));
    sim.command(player.id, { type: 'crime', kind: 'robbery', targetId: victim.id });
    expect(player.wanted).toBe(0);
    for (let i = 0; i < 20 && player.wanted === 0; i++) sim.tick(0.5);
    expect(player.wanted).toBeGreaterThan(0);
  });

  it('surrender near an officer works without going to the station', () => {
    const { sim, player, officers } = fixture();
    player.wanted = 2; player.cash = 5000;
    Object.assign(officers[0], { x: player.x + 3, y: player.y });
    expect(sim.command(player.id, { type: 'surrender' })).toMatch(/surrendered/i);
    expect(player.wanted).toBe(0);
    expect(player.jailUntil).toBeGreaterThan(sim.state.minutes);
  });
});
