import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  classifyAbuse, createMatch, datingAvailability, datingChat, datingTick,
  ensureDating, ensureProfile, updateProfile,
} from '../shared/dating';
import type { Actor, WorldState } from '../shared/types';

function setup() {
  const sim = new Simulation();
  sim.addPlayer('p1', 'Aviral', 'male');
  const state = sim.state;
  const player = state.players.p1;
  updateProfile(state, player, { bio: 'Chai aur Rajwada walks.', interests: ['Chai'], lookingFor: 'vibe', preference: 'everyone' });
  const landlordId = (player as any).rental?.landlordId;
  const npc = Object.values(state.npcs).find(n =>
    n.gender === 'female' && (n.age ?? 0) >= 18 && n.id !== landlordId && !n.marriedTo)!;
  for (const rel of Object.values(npc.relationships)) if (rel.status === 'dating' || rel.status === 'married') rel.status = 'acquaintance';
  delete npc.marriedTo;
  npc.relationships[player.id] = { trust: 80, affection: 60, attraction: 80, status: 'friend', memories: [] };
  player.relationships[npc.id] = { trust: 80, affection: 60, attraction: 80, status: 'friend', memories: [] };
  npc.jailUntil = 0; npc.hospitalUntil = 0;
  return { state, player, npc };
}

function minuteWhen(state: WorldState, npc: Actor, want: string, from = 0): number {
  const saved = state.minutes;
  for (let at = from; at < from + 3 * 1440; at += 15) {
    state.minutes = at;
    if (datingAvailability(state, npc) === want) { state.minutes = saved; return at; }
  }
  state.minutes = saved;
  throw new Error(`NPC never ${want}`);
}

const freeMatch = (state: WorldState, player: Actor, npc: Actor) => {
  state.minutes = minuteWhen(state, npc, 'free');
  return createMatch(state, player.id, npc.id);
};

describe('DilSe abuse classification (context-aware)', () => {
  it('screenshot case is a heavy insult, normal money talk is not abuse', () => {
    expect(classifyAbuse('unmatch karde mujhe budhiya bhag ja gareeb').level).toBe(2);
    expect(classifyAbuse('kitna kamati ho yaar').level).toBe(0);
    expect(classifyAbuse('I only want to date rich ladies').level).toBe(0);
    expect(classifyAbuse('Rajwada kabhi gaye ho ya nahi?').level).toBe(0);
  });

  it('poverty/age words only count when aimed at the person', () => {
    expect(classifyAbuse('gareeb logo ki madad karni chahiye').level).toBe(0);
    expect(classifyAbuse('meri dadi budhiya ho gayi hai, unka dhyaan rakhta hoon').level).toBe(0);
    expect(classifyAbuse('main to gareeb hoon yaar, paisa nahi hai').level).toBe(0);
    expect(classifyAbuse('usne mujhe budhiya kaha tha, bura laga').level).toBe(0);
    expect(classifyAbuse('tu gareeb hai, bhag yahan se').level).toBe(2);
    expect(classifyAbuse('arre budhiya, chup kar').level).toBe(2);
  });

  it('levels: mild, severe gali, sexual harassment, threats', () => {
    expect(classifyAbuse('tum bewakoof ho kya').level).toBe(1);
    expect(classifyAbuse('chup kar, bakwaas band karo').level).toBe(1);
    expect(classifyAbuse('madarchod').level).toBe(3);
    expect(classifyAbuse('nude photo bhejo abhi').level).toBe(3);
    expect(classifyAbuse('send nudes').level).toBe(3);
    expect(classifyAbuse('dekh lunga tujhe').level).toBe(3);
    expect(classifyAbuse('tumhe jaan se maar dunga').level).toBe(4);
    expect(classifyAbuse('tumhara ghar janta hoon, ghar aake dekh lunga').level).toBe(4);
  });

  it('friendly teasing between close partners is not abuse', () => {
    expect(classifyAbuse('pagal ho tum haha', { affection: 80 }).level).toBe(0);
    expect(classifyAbuse('pagal ho tum', { affection: 10 }).level).toBe(1);
  });
});

describe('DilSe abuse consequences', () => {
  it('screenshot message: NPC unmatches with a final message', () => {
    const { state, player, npc } = setup();
    const match = freeMatch(state, player, npc);
    const result = datingChat(state, player, match.id, 'unmatch karde mujhe budhiya bhag ja gareeb');
    expect(result.abuseAction).toBe('unmatch');
    expect(match.blockedBy).toBe(npc.id);
    expect(match.endedReason).toBe('unmatched');
    const last = match.messages[match.messages.length - 1];
    expect(last.fromId).toBe(npc.id);
    expect(last.text).toMatch(/unmatch/i);
    expect(last.aiPending).toBeFalsy();
    expect(npc.relationships[player.id].affection).toBeLessThan(60);
    expect(npc.relationships[player.id].trust).toBeLessThan(80);
    // Chat is closed now.
    expect(datingChat(state, player, match.id, 'sorry yaar').ok).toBe(false);
  });

  it('first mild rude = warning, repeat after warning = unmatch', () => {
    const { state, player, npc } = setup();
    const match = freeMatch(state, player, npc);
    const first = datingChat(state, player, match.id, 'tum bewakoof ho kya');
    expect(first.abuseAction).toBe('warn');
    expect(match.blockedBy).toBeUndefined();
    expect(match.abuse?.warnings).toBe(1);
    expect(match.messages[match.messages.length - 1].text).toMatch(/warning|izzat/i);
    expect(npc.relationships[player.id].affection).toBe(52);

    const second = datingChat(state, player, match.id, 'chup kar pagal');
    expect(second.abuseAction).toBe('unmatch');
    expect(match.blockedBy).toBe(npc.id);
    expect(match.endedReason).toBe('unmatched');
  });

  it('heavy insult after a warning = block, contact removed', () => {
    const { state, player, npc } = setup();
    const match = freeMatch(state, player, npc);
    player.contacts = [npc.id]; npc.contacts = [player.id];
    (player.contactSources ||= {})[npc.id] = 'DilSe';
    datingChat(state, player, match.id, 'tum bewakoof ho');
    const result = datingChat(state, player, match.id, 'bhag ja gareeb kahin ki');
    expect(result.abuseAction).toBe('block');
    expect(match.endedReason).toBe('blocked');
    expect(ensureProfile(state, npc).blockedIds).toContain(player.id);
    expect(player.contacts).not.toContain(npc.id);
    expect(npc.contacts).not.toContain(player.id);
  });

  it('severe gali / sexual harassment = block straight away', () => {
    const { state, player, npc } = setup();
    const match = freeMatch(state, player, npc);
    const result = datingChat(state, player, match.id, 'nude photo bhejo abhi');
    expect(result.abuseAction).toBe('block');
    expect(ensureProfile(state, npc).blockedIds).toContain(player.id);
  });

  it('threat = report + block + account warning', () => {
    const { state, player, npc } = setup();
    const match = freeMatch(state, player, npc);
    const result = datingChat(state, player, match.id, 'tumhe jaan se maar dunga');
    expect(result.abuseAction).toBe('report');
    expect(match.endedReason).toBe('reported');
    expect(match.reportedBy).toContain(npc.id);
    expect(ensureProfile(state, npc).reportedIds).toContain(player.id);
    expect(ensureProfile(state, npc).blockedIds).toContain(player.id);
    expect(ensureProfile(state, player).accountWarnings).toBe(1);
    expect(result.text).toMatch(/account warning/i);
  });

  it('busy NPC reacts only after reading; queued abuse counts together', () => {
    const { state, player, npc } = setup();
    state.minutes = minuteWhen(state, npc, 'work');
    const match = createMatch(state, player.id, npc.id);
    const queued = datingChat(state, player, match.id, 'unmatch karde mujhe budhiya bhag ja gareeb');
    expect(queued.queued).toBe(true);
    expect(match.blockedBy).toBeUndefined(); // she has not read it yet
    expect(match.pendingReply?.kind).toBe('abuse');

    state.minutes = minuteWhen(state, npc, 'free', state.minutes + 1);
    const events = datingTick(state);
    expect(match.blockedBy).toBe(npc.id);
    expect(match.endedReason).toBe('unmatched');
    expect(events.some(e => e.playerId === player.id && /unmatch/i.test(e.text))).toBe(true);
    expect(ensureDating(state).matches.find(m => m.id === match.id)).toBeTruthy();
  });

  it('normal chat still works and gets a reply', () => {
    const { state, player, npc } = setup();
    const match = freeMatch(state, player, npc);
    const result = datingChat(state, player, match.id, 'Hi! Chai peene chalein kabhi?');
    expect(result.ok).toBe(true);
    expect(result.abuseAction).toBeUndefined();
    expect(match.blockedBy).toBeUndefined();
    expect(match.messages[match.messages.length - 1].fromId).toBe(npc.id);
  });
});
