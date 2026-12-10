import { afterEach, describe, expect, it, vi } from 'vitest';
import { Simulation } from '../shared/sim';
import { Store } from './store';
import { TownAI } from './ai';

afterEach(() => vi.unstubAllEnvs());

describe('persistent NPC memory', () => {
  it('talks to an NPC, survives a SQLite save/reload, and recalls the chat', async () => {
    vi.stubEnv('GEMINI_API_KEY', ''); vi.stubEnv('ZAI_API_KEY', ''); vi.stubEnv('KILO_API_KEY', '');
    const store = new Store(':memory:');
    const ai = new TownAI(store);
    let sim = new Simulation();
    const player = sim.addPlayer('p1', 'Aviral', 'male');
    let npc = sim.state.npcs.rahul;
    Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });

    const said = 'Meri favourite chai adrak wali hai, yaad rakhna.';
    const first = await ai.dialogue(player, npc, sim.state, sim.getContext(player.id, npc.id), said, 'nearby');
    const reply = sim.applyAI(player.id, npc.id, first.proposal, 'nearby', said);
    expect(reply.length).toBeGreaterThan(0);
    expect(npc.relationships[player.id].history?.map(t => t.text)).toContain(said);
    expect(npc.relationships[player.id].memories.join(' ')).toContain('adrak wali');

    // Save to SQLite and reload into a brand-new Simulation, as on server restart.
    store.save(sim.state);
    const loaded = store.load(sim.state.roomId)!;
    sim = new Simulation(loaded);
    const restoredPlayer = sim.state.players.p1;
    npc = sim.state.npcs.rahul;
    Object.assign(restoredPlayer, { zone: npc.zone, x: npc.x, y: npc.y, online: true });

    const relation = npc.relationships[restoredPlayer.id];
    expect(relation.history?.some(t => t.from === 'player' && t.text === said)).toBe(true);
    expect(relation.history?.some(t => t.from === 'npc')).toBe(true);
    const context = sim.getContext(restoredPlayer.id, npc.id) as any;
    expect(JSON.stringify(context.recentConversation)).toContain('adrak wali');
    expect(JSON.stringify(context.knownMemories)).toContain('adrak wali');

    const asked = 'Tumhe yaad hai meri favourite chai kaunsi hai?';
    const second = await ai.dialogue(restoredPlayer, npc, sim.state, context, asked, 'nearby');
    const recall = sim.applyAI(restoredPlayer.id, npc.id, second.proposal, 'nearby', asked);
    expect(recall).toContain('adrak wali');
    store.close();
  });

  it('repairs old saves whose relationships have no memory fields', () => {
    const sim = new Simulation();
    const player = sim.addPlayer('p1', 'Aviral', 'male');
    const npc = sim.state.npcs.rahul;
    npc.relationships[player.id] = { trust: 50, affection: 10, attraction: 0, status: 'friend' } as any;
    const restored = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    expect(restored.state.npcs.rahul.relationships.p1.memories).toEqual([]);
    expect(restored.state.npcs.rahul.relationships.p1.history).toEqual([]);
  });
});
