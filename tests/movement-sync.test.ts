import { describe, it, expect } from 'vitest';
import { Simulation } from '../shared/sim';
import { MOVEMENT_PACKET_MAX_BYTES, MovementEncoder, applyMovementPacket } from '../shared/movement-sync';
import { RemoteMovement } from '../client/movement';

function freshState() {
  const sim = new Simulation();
  sim.addPlayer('p', 'Player', 'male');
  sim.setOnline('p', true);
  return sim;
}

describe('movement sync channel', () => {
  it('sends only moved entities and stays far smaller than a full snapshot', () => {
    const sim = freshState();
    const encoder = new MovementEncoder();
    const first = encoder.encode(sim.state, true);
    expect(first.actors.length).toBeGreaterThan(100);
    expect(JSON.stringify(first).length).toBeLessThanOrEqual(12000);
    // At 450 residents the first packet hits the 12 KB cap and dropped
    // tuples stay dirty; drain them over later packets (each capped).
    for (let i = 0; i < 10; i++) {
      const drain = encoder.encode(sim.state);
      expect(JSON.stringify(drain).length).toBeLessThanOrEqual(12000);
      if (!drain.actors.length && !drain.vehicles.length) break;
    }
    // Nothing moved: packet is essentially empty.
    const idle = encoder.encode(sim.state);
    expect(idle.actors).toHaveLength(0);
    expect(idle.vehicles).toHaveLength(0);
    // One NPC walks: only that tuple travels.
    const npc = Object.values(sim.state.npcs)[0];
    npc.x += 0.4;
    const delta = encoder.encode(sim.state);
    expect(delta.actors).toHaveLength(1);
    expect(delta.actors[0][0]).toBe(npc.id);
    expect(JSON.stringify(delta).length).toBeLessThan(300);
  });

  it('a busy 20 Hz packet is a few KB, not hundreds of KB', () => {
    const sim = freshState();
    const encoder = new MovementEncoder();
    encoder.encode(sim.state, true);
    // Simulate a busy moment: half the town moving at once.
    Object.values(sim.state.npcs).forEach((npc, i) => { if (i % 2 === 0) npc.x += 0.3; });
    sim.state.vehicles.forEach(vehicle => { vehicle.x += 0.3; });
    const packet = encoder.encode(sim.state);
    const bytes = JSON.stringify(packet).length;
    expect(packet.actors.length).toBeGreaterThan(50);
    expect(bytes).toBeLessThan(12000);
    // 20 Hz of this is still less raw bandwidth than the old 2.5 Hz
    // ~350 KB full snapshots (~875 KB/s).
    expect(bytes * 20).toBeLessThan(350_000 * 2.5);
  });

  it('applying a packet patches poses and flags structural changes', () => {
    const sim = freshState();
    const client = structuredClone(sim.state);
    const encoder = new MovementEncoder();
    encoder.encode(sim.state, true);
    const npc = Object.values(sim.state.npcs)[0];
    npc.x += 1; npc.facing = 'left';
    expect(applyMovementPacket(client, encoder.encode(sim.state))).toBe(false);
    expect(client.npcs[npc.id].x).toBeCloseTo(npc.x);
    expect(client.npcs[npc.id].facing).toBe('left');
    npc.zone = 'cafe';
    expect(applyMovementPacket(client, encoder.encode(sim.state))).toBe(true);
    expect(client.npcs[npc.id].zone).toBe('cafe');
  });
});

describe('12 KB movement budget with viewport priority', () => {
  const bytes = (packet: unknown) => Buffer.byteLength(JSON.stringify(packet), 'utf8');

  /**
   * Overload fixture: ~190 same-zone filler NPCs with inflated ids make a
   * complete packet far larger than 12 KB, so admission order decides who
   * travels. Named actors probe each priority tier.
   */
  function overloaded() {
    const sim = freshState();
    const state = sim.state;
    const viewer = state.players.p;
    viewer.zone = 'town'; viewer.x = 0; viewer.y = 0;
    const npcs = Object.values(state.npcs);
    const [near, wanted, suspect, contact, farStranger, ...fillers] = npcs;
    Object.assign(near, { zone: 'town', x: 1, y: 0, wanted: 0 });
    Object.assign(wanted, { zone: 'town', x: 200, y: 200, wanted: 3 });
    Object.assign(suspect, { zone: 'elsewhere', x: 500, y: 500, wanted: 0 });
    Object.assign(contact, { zone: 'elsewhere', x: 400, y: 400, wanted: 0 });
    Object.assign(farStranger, { zone: 'elsewhere', x: 300, y: 300, wanted: 0 });
    viewer.contacts = [contact.id];
    viewer.relationships = {
      [contact.id]: { trust: 80, affection: 20, attraction: 0, status: 'friend', memories: [] },
    };
    state.incidents = [{
      id: 'inc-1', kind: 'crime', x: 500, y: 500, zone: 'elsewhere',
      status: 'pursuit', suspectId: suspect.id, identified: true, progress: 0, at: 0,
    }];
    fillers.forEach((npc, i) => {
      npc.id = `filler${i}-${'x'.repeat(70)}`;
      // Same zone as the viewer but well outside the viewport radius.
      Object.assign(npc, { zone: 'town', x: 60 + i * 0.01, y: 60, wanted: 0 });
    });
    for (const vehicle of state.vehicles) Object.assign(vehicle, { zone: 'elsewhere', x: 900, y: 900, driver: undefined, occupants: [] });
    for (const animal of state.animals || []) Object.assign(animal, { zone: 'elsewhere', x: 900, y: 900, owner: undefined });
    return { sim, state, viewer, near, wanted, suspect, contact, farStranger, fillers };
  }

  it('caps the serialized packet at 12 KB and admits self/incident/near/contact before far strangers', () => {
    const { state, near, wanted, suspect, contact, farStranger, fillers } = overloaded();
    const encoder = new MovementEncoder();
    const packet = encoder.encode(state, true, 'p');
    expect(bytes(packet)).toBeLessThanOrEqual(MOVEMENT_PACKET_MAX_BYTES);
    expect(MOVEMENT_PACKET_MAX_BYTES).toBe(12000);
    const ids = packet.actors.map(tuple => tuple[0]);
    // Self, wanted and incident suspect (tier 0/1), nearest neighbour
    // (viewport) and the off-zone key contact all survive the budget,
    // even though same-zone fillers alone overflow it.
    for (const actor of [state.players.p, wanted, suspect, near, contact]) {
      expect(ids).toContain(actor.id);
    }
    expect(ids).not.toContain(farStranger.id);
    // The budget really bit: some fillers were dropped, not just reordered.
    expect(ids.filter(id => id.startsWith('filler')).length).toBeLessThan(fillers.length);
  });

  it('keeps dropped tuples dirty: they drain over later packets, each within budget, without repeats', () => {
    const { state } = overloaded();
    const encoder = new MovementEncoder();
    const seenActors = new Set<string>();
    const seenVehicles = new Set<string>();
    let packets = 0;
    for (;;) {
      const packet = encoder.encode(state, packets === 0, 'p');
      packets++;
      expect(bytes(packet)).toBeLessThanOrEqual(MOVEMENT_PACKET_MAX_BYTES);
      if (!packet.actors.length && !packet.vehicles.length && !packet.animals.length) break;
      // Nothing moved between packets: an id reappearing would mean it was
      // wrongly left dirty; a missing id at the end would mean a dropped
      // tuple was wrongly marked sent.
      for (const [id] of packet.actors) { expect(seenActors.has(id)).toBe(false); seenActors.add(id); }
      for (const [id] of packet.vehicles) { expect(seenVehicles.has(id)).toBe(false); seenVehicles.add(id); }
      expect(packets).toBeLessThan(20);
    }
    expect(packets).toBeGreaterThan(2); // first packet could not hold everyone
    expect(seenActors.size).toBe(Object.keys(state.npcs).length + Object.keys(state.players).length);
    expect(seenVehicles.size).toBe(state.vehicles.length);
  });

  it('prioritizes per viewer: each encoder keeps its own nearest neighbour under the same overload', () => {
    const { state, near, farStranger } = overloaded();
    // Clone the viewer as a second player (addPlayer would trip over the
    // fixture's renamed NPC ids in unrelated housing code).
    state.players.q = { ...structuredClone(state.players.p), id: 'q', name: 'Other' };
    const other = state.players.q;
    Object.assign(other, { zone: 'town', x: 300, y: 300, contacts: [], relationships: {} });
    // farStranger becomes q's nearest neighbour; near is far from q.
    Object.assign(farStranger, { zone: 'town', x: 301, y: 300 });
    state.incidents = [];
    const forP = new MovementEncoder().encode(state, true, 'p');
    const forQ = new MovementEncoder().encode(state, true, 'q');
    expect(bytes(forP)).toBeLessThanOrEqual(MOVEMENT_PACKET_MAX_BYTES);
    expect(bytes(forQ)).toBeLessThanOrEqual(MOVEMENT_PACKET_MAX_BYTES);
    expect(forP.actors.map(t => t[0])).toContain(near.id);
    expect(forP.actors.map(t => t[0])).not.toContain(farStranger.id);
    expect(forQ.actors.map(t => t[0])).toContain(farStranger.id);
    expect(forQ.actors.map(t => t[0])).not.toContain(near.id);
  });

  it('still caps the packet when no viewer is given', () => {
    const { state } = overloaded();
    const packet = new MovementEncoder().encode(state, true);
    expect(bytes(packet)).toBeLessThanOrEqual(MOVEMENT_PACKET_MAX_BYTES);
    expect(packet.actors.length).toBeGreaterThan(0);
  });
});

describe('remote interpolation at 20 Hz', () => {
  const vehicle = (x: number) => ({ id: 'car', x, y: 0, zone: 'town', facing: 'right' });

  it('moves monotonically with near-constant velocity (no khat-khat pulsing)', () => {
    const m = new RemoteMovement();
    // Car at 8 tiles/s, authoritative samples every 50 ms.
    for (let i = 0; i <= 20; i++) m.receive([vehicle(i * 0.4)], i * 50, 'v:');
    const positions: number[] = [];
    for (let t = 200; t <= 1000; t += 16.7) positions.push(m.position(vehicle(8), t, 'v:').x);
    const steps = positions.slice(1).map((x, i) => x - positions[i]);
    expect(Math.min(...steps)).toBeGreaterThan(0.05); // never freezes
    const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
    const jitter = Math.max(...steps.map(step => Math.abs(step - mean))) / mean;
    expect(jitter).toBeLessThan(0.35); // near-constant speed between frames
  });

  it('extrapolates briefly through a dropped packet, then holds', () => {
    const m = new RemoteMovement();
    m.receive([vehicle(0)], 0, 'v:');
    m.receive([vehicle(0.4)], 50, 'v:');
    const during = m.position(vehicle(0.4), 220, 'v:'); // 110 ms past newest sample
    expect(during.x).toBeGreaterThan(0.4);
    const held = m.position(vehicle(0.4), 5000, 'v:');
    expect(held.x).toBeLessThan(0.4 + 8 * 0.17); // capped, no runaway
  });

  it('buffer delay is short (110 ms), not the old 480 ms', () => {
    expect(RemoteMovement.BUFFER_MS).toBeLessThanOrEqual(120);
    const m = new RemoteMovement();
    for (let i = 0; i <= 10; i++) m.receive([vehicle(i * 0.4)], i * 50, 'v:');
    // At t=500 the rendered pose lags the newest sample (x=4) by ~110 ms
    // of travel (~0.88 tiles), not by half a second.
    const pose = m.position(vehicle(4), 500, 'v:');
    expect(pose.x).toBeGreaterThan(2.8);
    expect(pose.x).toBeLessThan(3.6);
  });
});
