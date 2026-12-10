import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { freshNeeds } from '../shared/world';

describe('concurrent nighttime gang rivalry', () => {
  it('starts visible rival encounters at the participants actual location', () => {
    const sim = new Simulation(); sim.state.minutes = 1230; sim.state.eventsEnabled = true;
    sim.state.gangs!.nextClashAt = 1e9;
    const left = sim.state.npcs.malwa_enforcer1, right = sim.state.npcs.sarafa_enforcer1;
    sim.state.npcs = { [left.id]: left, [right.id]: right };
    for (const [index, a] of [left, right].entries()) Object.assign(a, { zone: 'town', x: 50 + index, y: 58,
      needs: freshNeeds(), wanted: 0, facing: index ? 'left' : 'right', npcRoster: Array.from({ length: 7 }, () => [1200, 1800]) });
    (sim as any).gangCombat.tick(.25);
    const clash = sim.state.gangs!.clashes![0];
    expect(clash).toBeDefined(); expect(clash.actorIds.slice().sort()).toEqual([left.id, right.id].sort());
    expect(Math.hypot(clash.point.x - left.x, clash.point.y - left.y)).toBeLessThan(3);
    left.inventory.pistol = 1; left.inventory.ammo = 1; right.inventory.pistol = 0; right.inventory.ammo = 0;
    sim.state.minutes += 4; (sim as any).gangCombat.tick(4);
    expect(left.inventory.ammo).toBe(0); expect(clash.lastGunfireAt).toBe(sim.state.minutes);
    expect((sim as any).activeGunfire(left)).toBe(true);
    expect(sim.state.news.filter(n => n.title === 'Nighttime gang clash starts')).toHaveLength(1);
    expect(sim.state.news.filter(n => n.title === 'Gang clash gunfire')).toHaveLength(1);
    sim.state.minutes += 4; (sim as any).gangCombat.tick(4);
    expect(sim.state.news.filter(n => n.title === 'Gang clash gunfire')).toHaveLength(1);
  });
  it('limits ambient clashes to two exclusive crews and persists recovery and pair cooldowns', () => {
    const sim = new Simulation(); sim.state.minutes = 1230; sim.state.eventsEnabled = true;
    const combat = (sim as any).gangCombat;
    for (const a of Object.values(sim.state.npcs)) if (a.gangResident && a.gangResident.duty !== 'leader') {
      Object.assign(a, { needs: freshNeeds(), wanted: 0, npcRoster: Array.from({ length: 7 }, () => [1200, 1800]) });
    }
    combat.startClash(); combat.startClash(); combat.startClash();
    const clashes = sim.state.gangs!.clashes!;
    expect(clashes).toHaveLength(2);
    const ids = clashes.flatMap(c => c.actorIds);
    expect(new Set(ids).size).toBe(ids.length);
    expect(clashes.every(c => c.expiresAt - c.startedAt === 35)).toBe(true);
    const player = sim.addPlayer('gang-contract', 'Contract resident', 'female');
    player.gangCareer = { gang: 'malwa', joinedAt: sim.state.minutes };
    sim.state.eventsEnabled = false;
    const joined = combat.startClash(player);
    expect(clashes.some(c => c.id === joined?.id)).toBe(true); expect(clashes).toHaveLength(2);
    sim.state.minutes += 36; combat.tick(.25);
    expect(clashes.every(c => c.status === 'resolved')).toBe(true);
    for (const c of clashes) {
      expect(sim.state.clashCooldowns?.[c.actorIds.slice().sort().join(':')]).toBe(sim.state.minutes + 60);
      for (const id of c.actorIds) expect(sim.state.clashCooldowns?.[id]).toBe(sim.state.minutes + 30);
    }
    const restored = new Simulation(structuredClone(sim.state));
    expect(restored.state.clashCooldowns).toEqual(sim.state.clashCooldowns);
  });

  it('respects disabled ambient events while allowing explicit missions and never replenishes ammunition on reload', () => {
    const sim = new Simulation(); sim.state.minutes = 1230; sim.state.eventsEnabled = false;
    const combat = (sim as any).gangCombat;
    combat.startClash(); expect(sim.state.gangs!.clashes || []).toHaveLength(0);
    // Intentional design: every gang member carries a gun (former enforcers
    // are lab makers in the 5-make/3-sell split), so all 16 are armed.
    const armed = Object.values(sim.state.npcs).filter(a => a.gangResident && a.inventory.pistol);
    expect(armed).toHaveLength(16);
    expect(Object.values(sim.state.npcs).filter(a => a.gangResident)).toHaveLength(16);
    armed.forEach(a => { a.inventory.ammo = 0; });
    const restored = new Simulation(structuredClone(sim.state));
    expect(armed.every(a => restored.state.npcs[a.id].inventory.ammo === 0)).toBe(true);
  });
});
