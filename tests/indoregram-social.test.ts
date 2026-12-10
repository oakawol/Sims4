import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  createGramPost, ensureIndoreGram, getGramSocialContext, markGramDmSeen,
  sendGramDm, toggleGramFollow, toggleGramLike,
  GRAM_MAX_ACTIVITY, GRAM_MAX_DMS,
} from '../shared/indoregram';
import { createSnapshot } from '../server/snapshot';

describe('IndoreGram profiles, follows, DMs, social context', () => {
  it('backfills profiles with handles, bios and seeded follows for old saves', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male');
    delete (sim.state.indoreGram as any).profiles;
    delete (sim.state.indoreGram as any).dms;
    delete (sim.state.indoreGram as any).activityLog;
    const gram = ensureIndoreGram(sim.state);
    const npc = Object.values(sim.state.npcs)[0];
    expect(gram.profiles![npc.id].handle).toContain('.');
    expect(gram.profiles![npc.id].bio.length).toBeGreaterThan(5);
    expect(gram.profiles!['p']).toBeTruthy();
    expect(gram.dms).toEqual([]);
    // Seeded NPC follows are symmetric.
    const follower = Object.values(gram.profiles!).find(p => p.following.length > 0)!;
    const targetId = follower.following[0];
    expect(gram.profiles![targetId].followers).toContain(follower.actorId);
    // Idempotent: unfollow is not resurrected by ensure.
    toggleGramFollow(sim.state, follower.actorId, targetId);
    ensureIndoreGram(sim.state);
    expect(gram.profiles![follower.actorId].following).not.toContain(targetId);
  });

  it('gramFollow toggles, logs activity and warms reciprocated follows', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs).find(n => !sim.state.indoreGram!.profiles![n.id].following.includes('p'))!;
    expect(sim.command('p', { type: 'gramFollow', targetId: npc.id })).toContain('Following');
    expect(sim.state.indoreGram!.profiles![npc.id].followers).toContain('p');
    expect(sim.state.indoreGram!.activityLog!.some(e => e.kind === 'follow' && e.targetId === npc.id)).toBe(true);
    const affectionBefore = npc.relationships['p']?.affection ?? 5;
    toggleGramFollow(sim.state, npc.id, 'p');
    expect(npc.relationships['p'].affection).toBeGreaterThan(affectionBefore);
    expect(sim.command('p', { type: 'gramFollow', targetId: npc.id })).toContain('Unfollowed');
    expect(sim.command('p', { type: 'gramFollow', targetId: 'ghost' })).toContain('no longer available');
    expect(toggleGramFollow(sim.state, 'p', 'p')).toBeUndefined();
  });

  it('getGramSocialContext detects 10/10 likes, streak and mutual follow', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs)[0];
    sim.state.indoreGram!.posts = sim.state.indoreGram!.posts.filter(post => post.authorId !== npc.id);
    for (let i = 0; i < 10; i++) {
      const post = createGramPost(sim.state, npc, { caption: `post ${i}` });
      post.likes = post.likes.filter(id => id !== 'p');
      toggleGramLike(sim.state, post.id, 'p');
    }
    toggleGramFollow(sim.state, 'p', npc.id);
    if (!sim.state.indoreGram!.profiles![npc.id].following.includes('p')) toggleGramFollow(sim.state, npc.id, 'p');
    const ctx = getGramSocialContext(sim.state, npc.id, 'p');
    expect(ctx.targetPostsCount).toBe(10);
    expect(ctx.likesByTargetOnObserver).toBe(10);
    expect(ctx.likeRatio).toBe(1);
    expect(ctx.recentLikeStreak).toBeGreaterThanOrEqual(3);
    expect(ctx.mutualFollow).toBe(true);
    expect(ctx.hints.join(' ')).toContain('10/10');
    expect(ctx.hints.join(' ')).toContain('Mutuals');
    const cold = getGramSocialContext(sim.state, npc.id, Object.values(sim.state.npcs)[5].id);
    expect(cold.relationship.status).toBeTruthy();
  });

  it('gramDm delivers, NPC replies when free, seen marking works', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male');
    // Find a free NPC by trying availability through command result.
    let replied = false;
    for (const npc of Object.values(sim.state.npcs).slice(0, 40)) {
      const result = sim.command('p', { type: 'gramDm', toId: npc.id, text: 'Hi! Photo mast thi' });
      if (result === 'OK' && sim.state.indoreGram!.dms!.some(m => m.fromId === npc.id && m.toId === 'p')) { replied = true; break; }
    }
    expect(replied).toBe(true);
    const thread = sim.state.indoreGram!.dms!.filter(m => m.fromId === 'p' || m.toId === 'p');
    expect(thread.length).toBeGreaterThanOrEqual(2);
    const partnerId = thread.find(m => m.toId === 'p')!.fromId;
    expect(sim.command('p', { type: 'gramMarkDmSeen', partnerId })).toBe('OK');
    expect(sim.state.indoreGram!.dms!.filter(m => m.toId === 'p' && m.fromId === partnerId).every(m => m.seen)).toBe(true);
    expect(markGramDmSeen(sim.state, 'p', partnerId)).toBe(0);
    expect(sendGramDm(sim.state, 'p', 'ghost', 'hi')).toBeUndefined();
    expect(sendGramDm(sim.state, 'p', partnerId, '   ')).toBeUndefined();
  });

  it('DM caps hold and snapshot redacts other players DMs', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male'); sim.addPlayer('q', 'Riya', 'female');
    const npc = Object.values(sim.state.npcs)[0];
    for (let i = 0; i < 40; i++) sendGramDm(sim.state, 'p', npc.id, `msg ${i}`);
    for (let i = 0; i < 40; i++) sendGramDm(sim.state, 'q', npc.id, `secret ${i}`);
    expect(sim.state.indoreGram!.dms!.length).toBeLessThanOrEqual(GRAM_MAX_DMS);
    const snapshot = createSnapshot(sim.state, 'p', undefined);
    const dms = snapshot.state.indoreGram!.dms!;
    expect(dms.length).toBeLessThanOrEqual(25);
    expect(dms.every(m => m.fromId === 'p' || m.toId === 'p')).toBe(true);
    expect(JSON.stringify(dms)).not.toContain('secret');
    expect(snapshot.state.indoreGram!.profiles![npc.id]).toBeTruthy();
    expect((snapshot.state.indoreGram!.activityLog || []).length).toBeLessThanOrEqual(20);
    expect(sim.state.indoreGram!.activityLog!.length).toBeLessThanOrEqual(GRAM_MAX_ACTIVITY);
  });
});
