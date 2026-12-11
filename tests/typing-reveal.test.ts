import { describe, expect, it } from 'vitest';
import { TYPING_BUBBLE_DELAY_MS, revealAtMs, typingBubbleVisible, typingMsForLength } from '../shared/typing-reveal';
import { Simulation } from '../shared/sim';
import { createMatch, datingChat, datingAvailability, updateProfile } from '../shared/dating';
import { createSnapshot } from '../server/snapshot';
import { replyWorkEmail } from '../shared/employment';

describe('typing reveal timing', () => {
  it('typing lasts 1-3s, longer reply types longer', () => {
    expect(typingMsForLength(0)).toBe(1000);
    expect(typingMsForLength(50)).toBeGreaterThan(1000);
    expect(typingMsForLength(10000)).toBe(3000);
  });
  it('bubble appears only after a short delay, not instantly', () => {
    expect(typingBubbleVisible(1000, 1000)).toBe(false);
    expect(typingBubbleVisible(1000, 1000 + TYPING_BUBBLE_DELAY_MS - 1)).toBe(false);
    expect(typingBubbleVisible(1000, 1000 + TYPING_BUBBLE_DELAY_MS)).toBe(true);
  });
  it('reveal waits for AI, then gives typing its full 1-3s', () => {
    // AI instant: bubble delay + typing.
    expect(revealAtMs(0, 0, 10)).toBe(TYPING_BUBBLE_DELAY_MS + typingMsForLength(10));
    // AI slow (5s): typing starts when words are ready.
    expect(revealAtMs(0, 5000, 10)).toBe(5000 + typingMsForLength(10));
  });
  it('DilSe NPC reply is held: snapshot redacts text, no unread until reveal', () => {
    const sim = new Simulation(); sim.addPlayer('p1', 'Aviral', 'male');
    const state = sim.state, player = state.players.p1;
    updateProfile(state, player, { bio: 'Chai', interests: ['Chai'], lookingFor: 'vibe', preference: 'everyone' });
    const npc = Object.values(state.npcs).find(n => n.gender === 'female' && (n.age ?? 0) >= 18 && !n.marriedTo)!;
    for (const rel of Object.values(npc.relationships)) if (rel.status === 'dating' || rel.status === 'married') rel.status = 'acquaintance';
    delete npc.marriedTo; npc.jailUntil = 0; npc.hospitalUntil = 0;
    const match = createMatch(state, player.id, npc.id);
    // Find a free minute so she replies now (held behind typing).
    for (let at = 0; at < 3 * 1440; at += 15) { state.minutes = at; if (datingAvailability(state, npc) === 'free') break; }
    const before = Date.now();
    datingChat(state, player, match.id, 'Hi! Chai peene chalein?');
    const reply = match.messages[match.messages.length - 1];
    expect(reply.fromId).toBe(npc.id);
    expect(reply.aiPending).toBe(true);
    expect(reply.pendingSince!).toBeGreaterThanOrEqual(before);
    expect(match.unreadBy[player.id] || 0).toBe(0);
    const snap = createSnapshot(state, player.id, { enabled: false } as any);
    const sent = snap.state.dating!.matches[0].messages.find(m => m.id === reply.id)!;
    expect(sent.text).toBe(''); // placeholder words never reach the client
    expect(sent.aiPending).toBe(true);
  });
});

describe('manager mail typing reveal', () => {
  it('boss reply is held with no placeholder leak, while leave is already applied', () => {
    const sim = new Simulation(); const player = sim.addPlayer('worker', 'Worker', 'male');
    sim.state.minutes = 500; sim.command(player.id, { type: 'job', role: 'coder' }); player.employment!.hiredAt -= 7*1440;
    const mail = sim.state.workEmails![0];
    const before = Date.now();
    expect(replyWorkEmail(sim.state, player, mail.id, 'can i take leave today')).toContain('sent');
    const boss = mail.replies!.at(-1)!;
    expect(boss.pending).toBe(true);
    expect(boss.text).toBe('');
    expect(boss.pendingSince!).toBeGreaterThanOrEqual(before);
    expect(boss.fallback).toContain('approved');
    expect(player.workLeave).toMatchObject({ kind: 'holiday', day: 0, paid: true });
    const snap = createSnapshot(sim.state, player.id, { enabled: false } as any);
    const sent = snap.state.workEmails!.find(email => email.id === mail.id)!.replies!.at(-1)!;
    expect(sent.text).toBe('');
    expect(sent.fallback).toBeUndefined();
    expect(sent.decision).toBeUndefined();
    expect(sent.pending).toBe(true);
  });
});
