import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { freshNeeds } from '../shared/world';

/** Screenshot regression: Wed Day 3, 06:49, one officer standing in the
 *  Malwa lab while the crew queued for the bathroom. Daytime, no raid
 *  mobilised - entry alone must start the base gunfight. */
function fixture() {
  const sim = new Simulation();
  const player = sim.addPlayer('base-player', 'Aviral', 'male');
  sim.state.minutes = 2 * 1440 + 409; // Day 3, 06:49
  sim.state.eventsEnabled = false;
  sim.state.animals = [];
  sim.state.gangs!.nextClashAt = 1e9;
  Object.assign(player, {
    gang: 'malwa', gangCareer: { gang: 'malwa', joinedAt: 1200 },
    job: 'Malwa Riders member', workplace: 'gang_malwa', rentDue: 1e9,
    zone: 'gang_malwa', x: 23, y: 8.6, wanted: 3, needs: freshNeeds(),
  });
  const crew = Object.values(sim.state.npcs).filter(n => n.gangResident?.gang === 'malwa');
  const spots: Array<[number, number]> = [[14, 11], [16, 14], [18, 8], [20, 12], [17, 18], [22, 14], [19, 20], [15, 6]];
  crew.forEach((member, i) => Object.assign(member, {
    zone: 'gang_malwa', x: spots[i][0], y: spots[i][1], needs: freshNeeds(),
    activity: i === 0 ? 'Waiting for the bathroom' : 'Resting at the gang base',
    inventory: { ...member.inventory, pistol: 0, ammo: 0 },
  }));
  const officer = Object.values(sim.state.npcs).find(n => n.job === 'Police officer')!;
  Object.assign(officer, {
    zone: 'gang_malwa', x: 24, y: 7.6, needs: freshNeeds(),
    shift: [0, 1440], workdays: 7, npcRoster: Array.from({ length: 7 }, () => [0, 1440]),
    activity: 'Searching gang hideout', inventory: { ...officer.inventory, pistol: 1, ammo: 30 },
  });
  // Nobody else may wander in and change the fixture.
  sim.state.npcs = Object.fromEntries([...crew, officer].map(n => [n.id, n]));
  return { sim, player, crew, officer, combat: (sim as any).gangCombat };
}

describe('police entry into a gang base', () => {
  it('whole crew opens fire and police shoot back, daytime with no raid or heat', () => {
    const { sim, crew, officer, combat } = fixture();
    expect(sim.state.gangs!.factions.malwa.heat).toBe(0);
    expect(sim.state.gangs!.factions.malwa.raid).toBeUndefined();
    combat.tick(0.25);
    const faction = sim.state.gangs!.factions.malwa;
    expect(faction.baseDefense).toBeDefined();
    expect(faction.discovered).toBe(true);
    const shots = sim.state.gunfire!.shots.filter(s => s.zone === 'gang_malwa');
    const gangShooters = new Set(shots.filter(s => s.side === 'gang').map(s => s.shooterId));
    // Every crew member with line of sight fired together, not one suspect.
    expect(gangShooters.size).toBeGreaterThanOrEqual(6);
    expect(shots.some(s => s.side === 'police' && s.shooterId === officer.id)).toBe(true);
    expect(officer.needs.health).toBeLessThan(100);
    expect(crew.some(m => m.needs.health < 100)).toBe(true);
    expect(crew.every(m => m.inventory.pistol > 0)).toBe(true);
    expect(crew.filter(m => m.activity.includes('defending base')).length).toBeGreaterThanOrEqual(6);
    expect(officer.activity).toContain('firing back inside gang base');
    expect(combat.busy(officer)).toBe(true);
    expect(crew.every(m => combat.busy(m))).toBe(true);
  });

  it('never handcuffs or arrests through the base gunfight', () => {
    const { sim, player, crew } = fixture();
    // Wanted player standing right beside the officer inside the base:
    // ordinary handcuffing would finish in 2 game-minutes.
    for (let i = 0; i < 6; i++) sim.tick(1);
    expect(player.jailUntil).toBe(0);
    expect(player.zone).toBe('gang_malwa');
    expect(player.handcuffProgress || 0).toBe(0);
    expect(crew.every(m => m.jailUntil <= sim.state.minutes)).toBe(true);
    expect(sim.state.gangs!.factions.malwa.baseDefense).toBeDefined();
  });

  it('keeps firing in volleys and stops when the officer leaves the base', () => {
    const { sim, officer, combat } = fixture();
    combat.tick(0.25);
    const firstHealth = officer.needs.health;
    sim.state.minutes += 2;
    combat.tick(0.25);
    expect(officer.needs.health).toBeLessThan(firstHealth);
    Object.assign(officer, { zone: 'town', x: 190, y: 94 });
    combat.tick(0.25);
    expect(sim.state.gangs!.factions.malwa.baseDefense).toBeUndefined();
  });

  it('raid search/arrest still works against an empty base (lone suspect)', () => {
    const { sim, player, officer, combat } = fixture();
    sim.state.npcs = { [officer.id]: officer };
    player.wanted = 0;
    player.inventory.gang_drugs = 1;
    Object.assign(player, { x: 23, y: 8.6 });
    const faction = sim.state.gangs!.factions.malwa;
    Object.assign(faction, {
      heat: 60, discovered: true, lastRaidNight: 0,
      raid: { id: 'empty-base-raid', night: 0, officerIds: [officer.id], startedAt: sim.state.minutes, status: 'searching' },
    });
    for (let i = 0; i < 10 && player.jailUntil <= sim.state.minutes; i++) {
      sim.state.minutes += 1;
      combat.tick(1);
    }
    expect(player.jailUntil).toBeGreaterThan(sim.state.minutes);
    expect(player.zone).toBe('police');
  });
});
