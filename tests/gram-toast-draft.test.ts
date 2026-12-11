import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { createGramPost, sendGramDm } from '../shared/indoregram';
import { gramUiState, indoreGramHtml } from '../client/indoregram-ui';

describe('gram OK toast / empty bubble / draft / duplicates', () => {
  it('like/follow/dm commands return silent notice', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs).find(n=>(n.age??25)>=22)!;
    const post = createGramPost(sim.state, npc, { caption: 'hi' });
    expect(sim.command('p', { type: 'gramLike', postId: post.id } as any)).toBe('');
    expect(sim.command('p', { type: 'gramFollow', targetId: npc.id } as any)).toBe('');
    expect(sim.command('p', { type: 'gramDm', toId: npc.id, text: 'Yes aap kaise ho ?' } as any)).toBe('');
    expect(sim.command('p', { type: 'gramMarkDmSeen', partnerId: npc.id } as any)).toBe('');
  });
  it('pending reply shows typing dots, no empty ago bubble, clock time, dedupe', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs).find(n=>(n.age??25)>=22)!;
    sendGramDm(sim.state, player.id, npc.id, 'Hey!');
    // simulate snapshot blanking pending text
    for (const dm of sim.state.indoreGram!.dms!) if (dm.aiPending) dm.text = '';
    Object.assign(gramUiState, { view: 'dm_thread', dmPartnerId: npc.id, dmDrafts: {} });
    const html = indoreGramHtml(sim.state, player);
    expect(html).toContain('gram-typing');
    expect(html).not.toMatch(/ago<\/small>/);
    expect(html).toMatch(/\d{2}:\d{2}/);
    expect((html.match(/Hey!/g) || []).length).toBe(1);
  });
  it('identical DM within 2 game-min is not duplicated', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs).find(n=>(n.age??25)>=22)!;
    sendGramDm(sim.state, player.id, npc.id, 'same');
    sendGramDm(sim.state, player.id, npc.id, 'same');
    expect(sim.state.indoreGram!.dms!.filter(d => d.fromId === player.id && d.text === 'same')).toHaveLength(1);
  });
});
