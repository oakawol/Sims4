import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { createState, STREET_PROPS, TOWN } from '../shared/world';
import { isSeatProp, seatSlots } from '../shared/seating';

function fixture() {
  const sim = new Simulation(createState());
  const player = sim.addPlayer('seat-player', 'Aviral', 'male', 0x5583bc);
  return { sim, player };
}

describe('public seating (waiting sofa / bench / chair)', () => {
  it('E sits the player on the red hospital waiting sofa, E again stands up', () => {
    const { sim, player } = fixture();
    const bench = sim.state.furniture.hospital.find(p => p.id === 'hospital:bench')!;
    expect(bench.name).toBe('Waiting seats');
    player.zone = 'hospital'; player.x = bench.x + 1.5; player.y = bench.y + 1.8;
    const energy = player.needs.energy;
    expect(sim.command(player.id, { type: 'interact', propId: bench.id })).toMatch(/sit on the Waiting seats/i);
    expect(player.seatedAt).toMatchObject({ zone: 'hospital', propId: bench.id });
    expect(player.activity).toBe('Sitting on Waiting seats');
    expect(player.facing).toBe('down');
    // Physically on the sofa cushion, not standing beside it.
    expect(player.x).toBeGreaterThanOrEqual(bench.x);
    expect(player.x).toBeLessThanOrEqual(bench.x + (bench.w || 3));
    expect(player.y).toBeCloseTo(bench.y + 0.55, 5);
    expect(player.needs.energy).toBeGreaterThan(energy);
    // E again stands up in front of the sofa and frees the slot.
    expect(sim.command(player.id, { type: 'interact', propId: bench.id })).toMatch(/stand up/i);
    expect(player.seatedAt).toBeUndefined();
    expect(player.activity).toBe('Standing');
    expect(player.y).toBeGreaterThan(bench.y + 1);
  });

  it('moving stands the player up and frees the reserved slot', () => {
    const { sim, player } = fixture();
    const bench = sim.state.furniture.police.find(p => p.kind === 'sofa')!;
    player.zone = 'police'; player.x = bench.x + 1.5; player.y = bench.y + 1.8;
    expect(sim.command(player.id, { type: 'interact', propId: bench.id })).toMatch(/sit/i);
    expect(player.seatedAt).toBeTruthy();
    sim.command(player.id, { type: 'move', dx: 0, dy: 1 });
    expect(player.seatedAt).toBeUndefined();
    expect(player.activity).toBe('Standing');
  });

  it('never double-books a cushion: players and NPCs take different slots', () => {
    const { sim, player } = fixture();
    const bench = sim.state.furniture.hospital.find(p => p.id === 'hospital:bench')!;
    const slots = seatSlots(bench, sim.state.furniture.hospital);
    expect(slots.length).toBe(3);
    // An NPC already sitting on the middle cushion.
    const npc = Object.values(sim.state.npcs)[0];
    Object.assign(npc, {
      zone: 'hospital', x: slots[1].point.x, y: slots[1].point.y, activity: 'Sitting on Waiting seats',
      seatedAt: { zone: 'hospital', propId: bench.id, slot: 1, x: slots[1].point.x, y: slots[1].point.y, facing: 'down', since: 0 },
    });
    player.zone = 'hospital'; player.x = bench.x + 1.5; player.y = bench.y + 1.8;
    expect(sim.command(player.id, { type: 'interact', propId: bench.id })).toMatch(/sit/i);
    expect(player.seatedAt!.slot).not.toBe(1);
    const second = sim.addPlayer('seat-player-2', 'Meera', 'female', 0xbc5583);
    second.zone = 'hospital'; second.x = bench.x + 1.5; second.y = bench.y + 1.8;
    expect(sim.command(second.id, { type: 'interact', propId: bench.id })).toMatch(/sit/i);
    expect(new Set([1, player.seatedAt!.slot, second.seatedAt!.slot]).size).toBe(3);
    // Sofa full now.
    const third = sim.addPlayer('seat-player-3', 'Rohan', 'male', 0x83bc55);
    third.zone = 'hospital'; third.x = bench.x + 1.5; third.y = bench.y + 1.8;
    expect(sim.command(third.id, { type: 'interact', propId: bench.id })).toMatch(/taken/i);
    expect(third.seatedAt).toBeUndefined();
  });

  it('sits on office break sofa, loose chairs and the garden bench', () => {
    const { sim, player } = fixture();
    const sofa = sim.state.furniture.office.find(p => p.kind === 'sofa')!;
    player.zone = 'office'; player.x = sofa.x + 1.5; player.y = sofa.y + 1.8;
    expect(sim.command(player.id, { type: 'interact', propId: sofa.id })).toMatch(/sit on the Break sofa/i);
    expect(player.seatedAt?.propId).toBe(sofa.id);

    const chair = sim.state.furniture.tailor.find(p => p.kind === 'chair')!;
    player.zone = 'tailor'; player.x = chair.x + 0.5; player.y = chair.y + 1.6;
    expect(sim.command(player.id, { type: 'interact', propId: chair.id })).toMatch(/sit on the Fitting seat/i);
    expect(player.seatedAt?.propId).toBe(chair.id);
    expect(player.x).toBeCloseTo(chair.x + 0.5, 5);

    const bench = STREET_PROPS.find(p => p.id === 'rajwada-bench')!;
    player.zone = 'town'; player.x = bench.x + 1.5; player.y = bench.y + 1.8;
    expect(sim.command(player.id, { type: 'interact', propId: bench.id })).toMatch(/sit on the Rajwada garden bench/i);
    expect(player.seatedAt).toMatchObject({ zone: 'town', propId: bench.id });
    expect(sim.command(player.id, { type: 'interact', propId: bench.id })).toMatch(/stand up/i);
  });

  it('every seat prop in town offers at least one slot, sofas one per tile', () => {
    let seats = 0;
    for (const building of TOWN.buildings) {
      for (const prop of building.interior.props.filter(isSeatProp)) {
        seats++;
        const slots = seatSlots(prop, building.interior.props);
        expect(slots.length, `${building.id}:${prop.id}`).toBeGreaterThanOrEqual(1);
        if (prop.kind === 'sofa') expect(slots.length, `${building.id}:${prop.id}`).toBe(Math.max(1, Math.round(prop.w || 1)));
        for (const slot of slots) {
          expect(slot.point.x).toBeGreaterThanOrEqual(prop.x);
          expect(slot.point.x).toBeLessThanOrEqual(prop.x + (prop.w || 1));
        }
      }
    }
    for (const prop of STREET_PROPS.filter(isSeatProp)) expect(seatSlots(prop).length).toBe(3);
    expect(seats).toBeGreaterThan(30);
  });
});
