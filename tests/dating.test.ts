import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  createMatch, datingAvailability, datingBlock, datingCandidates, datingChat,
  datingProposeDate, datingRead, datingSwipe, datingTick, ensureDating,
  isNpcPhoneFree, updateProfile,
} from '../shared/dating';
import { createSnapshot } from '../server/snapshot';
import type { Actor, WorldState } from '../shared/types';

function setup() {
  const sim = new Simulation();
  sim.addPlayer('p1', 'Aviral', 'male');
  const state = sim.state;
  const player = state.players.p1;
  updateProfile(state, player, { bio: 'Chai aur Rajwada walks.', interests: ['Chai', 'Poha-jalebi'], lookingFor: 'vibe', preference: 'everyone' });
  return { sim, state, player };
}

/** A single adult female NPC who is not the player's landlord. */
function pickNpc(state: WorldState, player: Actor): Actor {
  const landlordId = (player as any).rental?.landlordId;
  const npc = Object.values(state.npcs).find(n =>
    n.gender === 'female' && (n.age ?? 0) >= 18 && n.id !== landlordId && !n.marriedTo);
  expect(npc).toBeTruthy();
  // Make her single + warm toward the player so decisions are reliable.
  for (const rel of Object.values(npc!.relationships)) if (rel.status === 'dating' || rel.status === 'married') rel.status = 'acquaintance';
  delete npc!.marriedTo;
  npc!.relationships[player.id] = { trust: 80, affection: 60, attraction: 80, status: 'friend', memories: [] };
  npc!.jailUntil = 0; npc!.hospitalUntil = 0;
  return npc!;
}

/** Find a game minute (next 3 days) where the NPC has the wanted availability. */
function minuteWhen(state: WorldState, npc: Actor, want: string, from = 0): number {
  const saved = state.minutes;
  for (let at = from; at < from + 3 * 1440; at += 15) {
    state.minutes = at;
    if (datingAvailability(state, npc) === want) { state.minutes = saved; return at; }
  }
  state.minutes = saved;
  throw new Error(`NPC never ${want}`);
}

describe('DilSe dating app', () => {
  it('queues a like while the NPC is at work and resolves it after the shift', () => {
    const { state, player } = setup();
    const npc = pickNpc(state, player);
    state.minutes = minuteWhen(state, npc, 'work');
    expect(isNpcPhoneFree(npc, state)).toBe(false);

    const result = datingSwipe(state, player, npc.id, 'like');
    expect(result.ok).toBe(true);
    expect(result.pending).toBe(true);
    expect(result.match).toBeUndefined(); // no instant fake match
    const swipe = ensureDating(state).swipes.find(s => s.fromId === player.id && s.toId === npc.id)!;
    expect(swipe.status).toBe('pending');
    expect(swipe.reviewAfter!).toBeGreaterThanOrEqual(state.minutes + 12);
    expect(swipe.reviewAfter!).toBeLessThanOrEqual(state.minutes + 35);

    // Still at work past reviewAfter: stays queued.
    state.minutes = swipe.reviewAfter! + 1;
    if (!isNpcPhoneFree(npc, state)) {
      datingTick(state);
      expect(swipe.status).toBe('pending');
    }

    // After the shift, when she checks her phone, it resolves to a match.
    state.minutes = Math.max(swipe.reviewAfter! + 1, minuteWhen(state, npc, 'free', swipe.reviewAfter!));
    const events = datingTick(state);
    expect(swipe.status).toBe('matched');
    const match = ensureDating(state).matches.find(m => m.participantIds.includes(player.id) && m.participantIds.includes(npc.id));
    expect(match).toBeTruthy();
    expect(match!.messages[0].fromId).toBe(npc.id); // she says hi first
    expect(events.some(e => e.playerId === player.id && e.kind === 'match')).toBe(true);
  });

  it('delivers chat to a busy NPC and sends a late catch-up reply when free', () => {
    const { state, player } = setup();
    const npc = pickNpc(state, player);
    const match = createMatch(state, player.id, npc.id);
    state.minutes = minuteWhen(state, npc, 'work');

    const sent = datingChat(state, player, match.id, 'Hi! Kaam kaisa chal raha hai?');
    expect(sent.ok).toBe(true);
    expect(sent.queued).toBe(true);
    expect(sent.text).toContain('Delivered');
    expect(match.messages).toHaveLength(1);
    expect(match.messages[0].status).toBe('delivered');
    expect(match.pendingReply?.forId).toBe(player.id);

    // No reply while still busy.
    datingTick(state);
    expect(match.messages).toHaveLength(1);

    state.minutes = minuteWhen(state, npc, 'free', state.minutes + 15);
    const events = datingTick(state);
    expect(match.pendingReply).toBeUndefined();
    expect(match.messages).toHaveLength(2);
    expect(match.messages[1].fromId).toBe(npc.id);
    expect(match.messages[0].status).toBe('seen');
    expect(events.some(e => e.kind === 'message')).toBe(true);

    // Free NPC replies immediately.
    const again = datingChat(state, player, match.id, 'Ab free ho? Chai peene chalein?');
    expect(again.queued).toBeFalsy();
    expect(match.messages[match.messages.length - 1].fromId).toBe(npc.id);
  });

  it('searches NPCs and players by name, job and area with filters', () => {
    const { sim, state, player } = setup();
    sim.addPlayer('p2', 'Meera', 'female');
    updateProfile(state, state.players.p2, { bio: 'Sarafa nights pasand hain.', interests: ['Chai'], lookingFor: 'serious', preference: 'everyone' });
    state.minutes = 600;

    const byName = datingCandidates(state, player, { query: 'Meera' });
    expect(byName.some(c => c.actor.id === 'p2' && c.isPlayer)).toBe(true);

    const playersOnly = datingCandidates(state, player, { filter: 'players' });
    expect(playersOnly.length).toBeGreaterThan(0);
    expect(playersOnly.every(c => c.isPlayer)).toBe(true);

    const rajwada = datingCandidates(state, player, { filter: 'rajwada' });
    expect(rajwada.every(c => c.area === 'Rajwada')).toBe(true);

    const free = datingCandidates(state, player, { filter: 'free' });
    expect(free.every(c => c.availability === 'free')).toBe(true);

    // A player who never opted in never appears.
    sim.addPlayer('p3', 'Hidden', 'female');
    expect(datingCandidates(state, player, { query: 'Hidden' })).toHaveLength(0);
  });

  it('matches players instantly on mutual swipe and exchanges real messages', () => {
    const { sim, state, player } = setup();
    sim.addPlayer('p2', 'Meera', 'female');
    const other = state.players.p2;
    updateProfile(state, other, { bio: 'Hello Indore!', interests: ['Music'], lookingFor: 'vibe', preference: 'everyone' });

    const first = datingSwipe(state, player, 'p2', 'like');
    expect(first.pending).toBe(true);
    expect(first.match).toBeUndefined();

    const second = datingSwipe(state, other, 'p1', 'super');
    expect(second.match).toBeTruthy();
    const match = second.match!;

    expect(datingChat(state, player, match.id, 'Hi Meera!').ok).toBe(true);
    expect(match.unreadBy.p2).toBe(1);
    expect(datingChat(state, other, match.id, 'Hi Aviral, kya haal hai?').ok).toBe(true);
    expect(match.messages).toHaveLength(2);
    expect(match.stage).toBe('talking');

    datingRead(state, other, match.id);
    expect(match.unreadBy.p2).toBe(0);
    expect(match.messages[0].status).toBe('seen');
  });

  it('never leaks another player\'s matches, messages or swipes in snapshots', () => {
    const { sim, state, player } = setup();
    sim.addPlayer('p2', 'Meera', 'female');
    const other = state.players.p2;
    updateProfile(state, other, { bio: 'Private person.', interests: ['Books'], lookingFor: 'serious', preference: 'everyone' });
    const npc = pickNpc(state, other);
    const secretMatch = createMatch(state, 'p2', npc.id);
    state.minutes = minuteWhen(state, npc, 'free');
    datingChat(state, other, secretMatch.id, 'Ye hamari private baat hai');
    datingSwipe(state, other, pickNpc(state, player).id === npc.id
      ? Object.values(state.npcs).find(n => n.gender === 'male' && n.id !== npc.id)!.id : npc.id, 'pass');

    const snapshot = createSnapshot(state, 'p1', undefined);
    const dating = snapshot.state.dating!;
    expect(dating.matches.every(m => m.participantIds.includes('p1'))).toBe(true);
    expect(JSON.stringify(dating)).not.toContain('private baat');
    expect(dating.swipes.every(s => s.fromId === 'p1' || s.toId === 'p1')).toBe(true);
    // Public profile is fine, but her block/report lists stay server-side.
    expect(dating.profiles.p2.blockedIds).toEqual([]);
    expect(dating.profiles.p2.reportedIds).toEqual([]);
  });

  it('enforces super-like limits, block, and meetup sync into social plans', () => {
    const { state, player } = setup();
    state.minutes = 600;
    const candidates = datingCandidates(state, player).filter(c => !c.isPlayer);
    expect(candidates.length).toBeGreaterThan(4);
    for (let i = 0; i < 3; i++) expect(datingSwipe(state, player, candidates[i].actor.id, 'super').ok).toBe(true);
    const fourth = datingSwipe(state, player, candidates[3].actor.id, 'super');
    expect(fourth.ok).toBe(false);
    expect(fourth.text).toContain('Super Likes khatam');

    const blockedId = candidates[4].actor.id;
    datingBlock(state, player, blockedId, true);
    expect(datingCandidates(state, player).some(c => c.actor.id === blockedId)).toBe(false);

    // Meetup: accepted plan walks the NPC via a real social plan.
    const npc = pickNpc(state, player);
    const match = createMatch(state, player.id, npc.id);
    let accepted = false;
    for (let day = 0; day < 14 && !accepted; day++) {
      state.minutes = minuteWhen(state, npc, 'free', day * 1440 + 540);
      if (state.minutes % 1440 < 420 || state.minutes % 1440 >= 1320) continue; // cafe hours
      const result = datingProposeDate(state, player, match.id, 'cafe');
      if (result.accepted) accepted = true;
      else if (match.meetup?.status === 'proposed') { // queued: resolve when free
        state.minutes = minuteWhen(state, npc, 'free', (match.meetup.reviewAfter || state.minutes) + 1);
        datingTick(state);
        accepted = (match.meetup?.status as string) === 'accepted';
      }
    }
    expect(accepted).toBe(true);
    const plan = (state.socialPlans || []).find(p => p.id.startsWith(`dilse-${match.id}-`));
    expect(plan?.buildingId).toBe('cafe');
    expect(plan?.guestId).toBe(npc.id);
    expect(match.meetupsDone).toBeGreaterThanOrEqual(1);
  });

  it('excludes married/committed and jailed NPCs from the deck', () => {
    const { state, player } = setup();
    state.minutes = 600;
    const npc = pickNpc(state, player);
    expect(datingCandidates(state, player).some(c => c.actor.id === npc.id)).toBe(true);
    npc.marriedTo = 'someone-else';
    expect(datingCandidates(state, player).some(c => c.actor.id === npc.id)).toBe(false);
    delete npc.marriedTo;
    npc.jailUntil = state.minutes + 600;
    expect(datingCandidates(state, player).some(c => c.actor.id === npc.id)).toBe(false);
  });
});
