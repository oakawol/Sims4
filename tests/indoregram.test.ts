import { afterEach, describe, expect, it, vi } from 'vitest';
import { Simulation } from '../shared/sim';
import { createState } from '../shared/world';
import {
  addGramComment, applyAiGramBatch, applyGramAutonomousActions, createGramPost, createGramStory,
  ensureIndoreGram, fallbackGramAutonomous, getGramSocialContext, pruneIndoreGram,
  resolveGramDmReply, sanitizeGramAiArt, sendGramDm, tickNpcIndoreGram, toggleGramFollow, toggleGramLike,
  GRAM_MAX_POSTS, GRAM_MAX_STORIES,
} from '../shared/indoregram';
import { gramPhotoCacheKey, renderGramPhotoDataUrl } from '../client/indoregram-photo';
import { createSnapshot } from '../server/snapshot';

describe('IndoreGram', () => {
  it('lazily migrates legacy saves and seeds a lively feed', () => {
    const state: any = createState();
    delete state.indoreGram;
    const gram = ensureIndoreGram(state);
    expect(gram.posts.length).toBeGreaterThanOrEqual(4);
    expect(gram.stories.length).toBeGreaterThanOrEqual(2);
    expect(gram.posts.every(p => p.isNpc && p.handle && p.photo && !JSON.stringify(p).includes('data:image'))).toBe(true);
    // Idempotent: second ensure does not reseed.
    const count = gram.posts.length;
    expect(ensureIndoreGram(state).posts.length).toBe(count);
    // Simulation constructor also backfills old saves.
    const legacy: any = structuredClone(state); delete legacy.indoreGram;
    expect(new Simulation(legacy).state.indoreGram!.posts.length).toBeGreaterThanOrEqual(4);
  });

  it('clamps captions/comments and caps posts/stories', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    const post = createGramPost(sim.state, player, { caption: 'x'.repeat(400) });
    expect(post.caption.length).toBeLessThanOrEqual(220);
    for (let i = 0; i < 30; i++) addGramComment(sim.state, post.id, player, 'y'.repeat(300));
    expect(post.comments.length).toBeLessThanOrEqual(20);
    expect(post.comments[0].text.length).toBeLessThanOrEqual(140);
    for (let i = 0; i < 60; i++) createGramPost(sim.state, player, { caption: `post ${i}` });
    expect(sim.state.indoreGram!.posts.length).toBeLessThanOrEqual(GRAM_MAX_POSTS);
    for (let i = 0; i < 30; i++) createGramStory(sim.state, player, { caption: `story ${i}` });
    expect(sim.state.indoreGram!.stories.length).toBeLessThanOrEqual(GRAM_MAX_STORIES);
  });

  it('toggles likes and expires stories after 24 game-hours', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    const post = sim.state.indoreGram!.posts[0];
    const before = post.likes.includes(player.id);
    expect(toggleGramLike(sim.state, post.id, player.id)).toBe(true);
    expect(post.likes.includes(player.id)).toBe(!before);
    expect(toggleGramLike(sim.state, post.id, player.id)).toBe(true);
    expect(post.likes.includes(player.id)).toBe(before);
    const story = createGramStory(sim.state, player, { caption: 'hello' });
    expect(story.expiresAt - story.at).toBe(1440);
    sim.state.minutes = story.expiresAt + 1;
    pruneIndoreGram(sim.state);
    expect(sim.state.indoreGram!.stories.some(s => s.id === story.id)).toBe(false);
  });

  it('player commands post, like, comment with NPC reply, and view stories', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    player.online = true;
    expect(sim.command('p', { type: 'gramPost', caption: 'Rajwada vibes #IndoreGram', filter: 'warm' })).toContain('Posted');
    const mine = sim.state.indoreGram!.posts.find(p => p.authorId === 'p')!;
    expect(mine.caption).toContain('Rajwada');
    expect(mine.photo.filter).toBe('warm');
    expect(sim.command('p', { type: 'gramStory', caption: 'live', filter: 'retro' })).toContain('Story');
    const npcPost = sim.state.indoreGram!.posts.find(p => p.isNpc)!;
    const commentsBefore = npcPost.comments.length;
    expect(sim.command('p', { type: 'gramComment', postId: npcPost.id, text: 'Poha mast lag raha hai!' })).toBe('OK');
    // Player comment + automatic NPC author reply.
    expect(npcPost.comments.length).toBeGreaterThanOrEqual(commentsBefore + 2);
    expect(npcPost.comments.at(-1)!.authorId).toBe(npcPost.authorId);
    expect(sim.command('p', { type: 'gramLike', postId: npcPost.id })).toBe('OK');
    const story = sim.state.indoreGram!.stories[0];
    expect(sim.command('p', { type: 'gramStoryView', storyId: story.id })).toBe('OK');
    expect(story.viewedBy).toContain('p');
  });

  it('NPC posting is throttled and reacts to fresh incidents', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male');
    const state = sim.state;
    state.indoreGram!.lastNpcPostAt = state.minutes;
    const before = state.indoreGram!.posts.length;
    expect(tickNpcIndoreGram(state)).toBe(false);
    expect(state.indoreGram!.posts.length).toBe(before);
    // Fresh incident, throttle window passed -> reactive crime post.
    state.minutes += 30;
    state.incidents.push({
      id: 'inc-test', kind: 'crime', x: 55, y: 20, zone: 'town', status: 'reported',
      identified: false, progress: 0, at: state.minutes,
    } as any);
    expect(tickNpcIndoreGram(state)).toBe(true);
    const reactive = state.indoreGram!.posts.find(p => p.photo.propTag === 'incident:inc-test');
    expect(reactive?.category).toBe('crime');
    // Same incident never posts twice.
    state.minutes += 30;
    tickNpcIndoreGram(state);
    expect(state.indoreGram!.posts.filter(p => p.photo.propTag === 'incident:inc-test').length).toBe(1);
  });

  it('snapshot trims feed to 30 posts and 15 stories, no base64', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    for (let i = 0; i < 40; i++) createGramPost(sim.state, player, { caption: `snap ${i}` });
    for (let i = 0; i < 20; i++) createGramStory(sim.state, player, { caption: `snap story ${i}` });
    const snapshot = createSnapshot(sim.state, 'p', undefined);
    expect(snapshot.state.indoreGram!.posts.length).toBeLessThanOrEqual(30);
    expect(snapshot.state.indoreGram!.stories.length).toBeLessThanOrEqual(15);
    expect(JSON.stringify(snapshot.state.indoreGram)).not.toContain('data:image');
  });

  it('AI batch applies only valid NPC authors with clamped text', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs)[0];
    const created = applyAiGramBatch(sim.state, {
      posts: [
        { authorId: npc.id, caption: 'Sarafa night! '.repeat(40), comments: [{ authorId: 'nobody', text: 'hi' }] },
        { authorId: 'ghost', caption: 'invalid', comments: [] },
      ],
    });
    expect(created).toBe(1);
    expect(sim.state.indoreGram!.posts[0].caption.length).toBeLessThanOrEqual(220);
    expect(applyAiGramBatch(sim.state, null)).toBe(0);
  });
});

describe('IndoreGram photo uniqueness + AI art', () => {
  afterEach(() => vi.unstubAllGlobals());

  function fakeCanvasDocument() {
    const makeCtx = (ops: string[]) => new Proxy({} as any, {
      get: (_t, prop) => {
        if (prop === 'measureText') return (text: string) => ({ width: text.length * 7 });
        if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(320 * 320 * 4) });
        return (...args: any[]) => { ops.push(`${String(prop)}:${args.map(a => typeof a === 'number' ? a.toFixed(1) : 'x').join(',')}`); };
      },
      set: (_t, prop, value) => { ops.push(`set:${String(prop)}=${String(value)}`); return true; },
    });
    vi.stubGlobal('document', {
      createElement: () => {
        const ops: string[] = [];
        return {
          width: 0, height: 0, ops,
          getContext: () => makeCtx(ops),
          toDataURL: () => `data:fake,${ops.length}:${ops.join('|')}`,
        };
      },
    });
  }

  it('every post/story gets a unique seed; old posts backfill from id', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    const a = createGramPost(sim.state, player, { caption: 'same place' });
    const b = createGramPost(sim.state, player, { caption: 'same place' });
    expect(a.photo.seed).toBeTruthy();
    expect(b.photo.seed).toBeTruthy();
    expect(a.photo.seed).not.toBe(b.photo.seed);
    const story = createGramStory(sim.state, player, { caption: 'hi' });
    expect(story.photo.seed).toBeTruthy();
    delete (a.photo as any).seed;
    pruneIndoreGram(sim.state);
    expect(a.photo.seed).toBe(a.id);
  });

  it('same descriptor, different seed renders differently; same seed is deterministic', () => {
    fakeCanvasDocument();
    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male');
    const base = { ...sim.state.indoreGram!.posts[0].photo };
    const one = renderGramPhotoDataUrl({ ...base, seed: 'seed-one' }, sim.state);
    const two = renderGramPhotoDataUrl({ ...base, seed: 'seed-two' }, sim.state);
    const again = renderGramPhotoDataUrl({ ...base, seed: 'seed-one' }, sim.state);
    expect(one).toBeTruthy();
    expect(one).not.toBe(two);
    expect(again).toBe(one);
    expect(gramPhotoCacheKey({ ...base, seed: 'seed-one' }, sim.state))
      .not.toBe(gramPhotoCacheKey({ ...base, seed: 'seed-two' }, sim.state));
    // Old photo without any seed still renders (fallback seed from post id).
    const legacy = { ...base }; delete (legacy as any).seed;
    expect(renderGramPhotoDataUrl(legacy, sim.state, 'legacy-post-id')).toBeTruthy();
  });

  it('sanitizes AI art: hex, clamp, 18-shape cap, byte reject', () => {
    const art = sanitizeGramAiArt({
      bg: '#87CEEB',
      shapes: [
        { t: 'r', coords: [-5, 60, 120, 40], fill: '#2e7d46' },
        { t: 'c', coords: [80, 20, 10], fill: 'red' },
        { t: 'c', coords: [80, 20, 10], fill: '#ffd166' },
        { t: 'p', coords: [10, 60, 30, 30, 50, 60], fill: '#c99a63' },
        { t: 'x', coords: [0, 0, 1, 1], fill: '#000000' },
      ],
    });
    expect(art?.bg).toBe('#87ceeb');
    expect(art?.shapes).toHaveLength(3);
    expect(art?.shapes[0].coords).toEqual([0, 60, 100, 40]);
    const many = sanitizeGramAiArt({
      bg: '#000000',
      shapes: Array.from({ length: 40 }, (_, i) => ({ t: 'r', coords: [i, i, 5, 5], fill: '#ffffff' })),
    });
    expect(many?.shapes).toHaveLength(18);
    expect(sanitizeGramAiArt({ bg: 'blue', shapes: [] })).toBeUndefined();
    expect(sanitizeGramAiArt({
      bg: '#000000',
      shapes: [{ t: 'p', coords: Array.from({ length: 12 }, () => 123456789), fill: '#ffffff' }],
      pad: 'x'.repeat(2000),
    })).toBeUndefined();
  });

  it('AI art post applies with sanitized art and renders deterministically', () => {
    fakeCanvasDocument();
    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs)[0];
    const other = Object.values(sim.state.npcs)[1];
    const created = applyAiGramBatch(sim.state, {
      posts: [{
        authorId: npc.id, mode: 'art', location: 'Sarafa Bazaar', filter: 'warm',
        caption: 'Meri drawing, Sarafa ki raat! #IndoreGram',
        aiArt: {
          bg: '#1a2340',
          shapes: [
            { t: 'c', coords: [82, 18, 9], fill: '#eef3ff' },
            { t: 'r', coords: [0, 62, 100, 38], fill: '#3a3340' },
            { t: 'r', coords: [12, 40, 30, 24], fill: '#ffdf9e' },
            { t: 'p', coords: [46, 64, 56, 44, 66, 64], fill: '#c0392b' },
          ],
        },
        comments: [{ authorId: other.id, text: 'Kya drawing hai!' }],
      }],
    });
    expect(created).toBe(1);
    const post = sim.state.indoreGram!.posts[0];
    expect(post.photo.aiArt?.shapes).toHaveLength(4);
    expect(post.location).toBe('Sarafa Bazaar');
    expect(post.photo.seed).toBeTruthy();
    const url1 = renderGramPhotoDataUrl(post.photo, sim.state);
    const url2 = renderGramPhotoDataUrl(post.photo, sim.state);
    expect(url1).toBeTruthy();
    expect(url2).toBe(url1);
    expect(JSON.stringify(post)).not.toContain('data:image');
  });
});
describe('IndoreGram social graph, DMs and AI autonomy', () => {
  it('social context detects 10/10 likes, streak and mutual follows', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs).find(n => (n.age ?? 30) >= 18)!;
    sim.state.indoreGram!.posts = [];
    for (let i = 0; i < 10; i++) {
      const post = createGramPost(sim.state, npc, { caption: `post ${i}` });
      post.likes = [];
      toggleGramLike(sim.state, post.id, player.id);
    }
    toggleGramFollow(sim.state, player.id, npc.id);
    toggleGramFollow(sim.state, npc.id, player.id);
    const ctx = getGramSocialContext(sim.state, npc.id, player.id);
    expect(ctx.likesByTargetOnObserver).toBe(10);
    expect(ctx.observerPostsCount).toBe(10);
    expect(ctx.likeRatio).toBe(1);
    expect(ctx.recentLikeStreak).toBe(10);
    expect(ctx.mutualFollow).toBe(true);
    expect(ctx.hints.join(' ')).toContain('10/10');
    expect(ctx.hints.join(' ')).toContain('Stalker');
  });

  it('gramFollow/gramDm/gramMarkDmSeen commands and snapshot DM privacy', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male');
    sim.addPlayer('q', 'Other', 'female');
    const npc = Object.values(sim.state.npcs).find(n => (n.age ?? 30) >= 18)!;
    expect(sim.command('p', { type: 'gramFollow', targetId: npc.id })).toContain('Following');
    expect(sim.state.indoreGram!.profiles![npc.id].followers).toContain('p');
    expect(sim.command('p', { type: 'gramDm', toId: npc.id, text: 'Hii, profile mast hai!' })).toBe('OK');
    const reply = sim.state.indoreGram!.dms!.find(dm => dm.fromId === npc.id)!;
    expect(reply.aiPending).toBe(true);
    // Held reply text is redacted for the recipient, thread hidden from others.
    const mine = createSnapshot(sim.state, 'p', undefined);
    expect(mine.state.indoreGram!.dms!.find(dm => dm.id === reply.id)!.text).toBe('');
    const theirs = createSnapshot(sim.state, 'q', undefined);
    expect(theirs.state.indoreGram!.dms!.some(dm => dm.fromId === 'p' || dm.toId === 'p')).toBe(false);
    // AI result applies clamped deltas + follow-back, then seen works.
    resolveGramDmReply(sim.state, reply, { reply: 'Arre dekha maine, saari posts like kar di 😉', affectionDelta: 99, attractionDelta: 3, trustDelta: 2, shouldFollowBack: true });
    expect(reply.aiPending).toBe(false);
    expect(sim.state.indoreGram!.profiles![npc.id].following).toContain('p');
    expect(npc.relationships['p'].affection).toBeLessThanOrEqual(100);
    expect(sim.command('p', { type: 'gramMarkDmSeen', partnerId: npc.id })).toBe('OK');
    expect(reply.seen).toBe(true);
  });

  it('autonomous actions validate ids and fallback notices mass-liking', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs).find(n => (n.age ?? 30) >= 18)!;
    const other = Object.values(sim.state.npcs).find(n => n.id !== npc.id && (n.age ?? 30) >= 18)!;
    sim.state.indoreGram!.posts = sim.state.indoreGram!.posts.filter(post => post.authorId !== player.id);
    for (let i = 0; i < 4; i++) { const post = createGramPost(sim.state, player, { caption: `mine ${i}` }); post.likes = []; }
    const applied = applyGramAutonomousActions(sim.state, { actions: [
      { kind: 'mass_like', actorId: npc.id, targetId: player.id, count: 3 },
      { kind: 'follow', actorId: npc.id, targetId: player.id },
      { kind: 'initiate_dm', actorId: npc.id, targetId: player.id, text: 'Tumhari posts mast hain 😉' },
      { kind: 'follow', actorId: 'ghost', targetId: player.id },
      { kind: 'comment', actorId: other.id, postId: 'nope', text: 'hi' },
    ] });
    expect(applied).toBe(3);
    expect(sim.state.indoreGram!.posts.filter(post => post.authorId === 'p' && post.likes.includes(npc.id)).length).toBe(3);
    expect(sim.state.indoreGram!.dms!.some(dm => dm.fromId === npc.id && dm.toId === 'p')).toBe(true);
    expect(applyGramAutonomousActions(sim.state, undefined)).toBe(0);
    // Fallback: player mass-likes another NPC, who follows back + DMs.
    sim.state.indoreGram!.posts = [];
    for (let i = 0; i < 4; i++) {
      const post = createGramPost(sim.state, other, { caption: `other ${i}` });
      post.likes = []; toggleGramLike(sim.state, post.id, player.id);
    }
    sim.state.indoreGram!.profiles![other.id].following =
      sim.state.indoreGram!.profiles![other.id].following.filter(id => id !== 'p');
    expect(fallbackGramAutonomous(sim.state)).toBeGreaterThan(0);
    expect(sim.state.indoreGram!.profiles![other.id].following).toContain('p');
    expect(sim.state.indoreGram!.dms!.some(dm => dm.fromId === other.id && dm.toId === 'p')).toBe(true);
  });

  it('authored DM reply notices all-posts-liked without AI', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs).find(n => (n.age ?? 30) >= 18)!;
    sim.state.indoreGram!.posts = [];
    for (let i = 0; i < 4; i++) {
      const post = createGramPost(sim.state, npc, { caption: `n ${i}` });
      post.likes = []; toggleGramLike(sim.state, post.id, player.id);
    }
    const result = sendGramDm(sim.state, 'p', npc.id, 'Hii!');
    expect(result!.ok).toBe(true);
    expect(result!.reply!.text).toContain('like kar di');
  });
});
