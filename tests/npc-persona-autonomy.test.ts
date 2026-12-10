import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  createMatch, datingAvailability, datingChat, datingTick, resolveDatingReply, updateProfile,
} from '../shared/dating';
import {
  decideShare, instagramHandleFor, npcPersonaContext, phoneNumberFor,
} from '../shared/npc-persona';
import { createSnapshot } from '../server/snapshot';
import type { Actor, WorldState } from '../shared/types';

function setup(trust = 100) {
  const sim = new Simulation();
  sim.addPlayer('p1', 'Aviral', 'male');
  const state = sim.state;
  const player = state.players.p1;
  updateProfile(state, player, { bio: 'Chai aur Rajwada walks.', interests: ['Chai'], lookingFor: 'vibe', preference: 'everyone' });
  const npc = Object.values(state.npcs).find(n => n.gender === 'female' && (n.age ?? 0) >= 18 && !n.marriedTo)!;
  for (const rel of Object.values(npc.relationships)) if (rel.status === 'dating' || rel.status === 'married') rel.status = 'acquaintance';
  delete npc.marriedTo;
  npc.relationships[player.id] = { trust, affection: trust, attraction: trust, status: 'friend', memories: ['Chai pi thi saath me'], history: [{ at: 1, from: 'player', text: 'Hi' }] };
  player.relationships[npc.id] = { trust: 90, affection: 80, attraction: 80, status: 'friend', memories: [] };
  npc.jailUntil = 0; npc.hospitalUntil = 0;
  const match = createMatch(state, player.id, npc.id);
  return { sim, state, player, npc, match };
}

function freeMinute(state: WorldState, npc: Actor, from = 600): number {
  const saved = state.minutes;
  for (let at = from; at < from + 3 * 1440; at += 15) {
    state.minutes = at;
    if (datingAvailability(state, npc) === 'free' && at % 1440 >= 600 && at % 1440 < 1200) { state.minutes = saved; return at; }
  }
  state.minutes = saved;
  throw new Error('NPC never free');
}
function workMinute(state: WorldState, npc: Actor): number {
  const saved = state.minutes;
  for (let at = 0; at < 7 * 1440; at += 15) {
    state.minutes = at;
    if (datingAvailability(state, npc) === 'work') { state.minutes = saved; return at; }
  }
  state.minutes = saved;
  throw new Error('NPC never at work');
}
const resolveLast = (state: WorldState, match: ReturnType<typeof createMatch>, ai?: any) => {
  const message = match.messages.at(-1)!;
  resolveDatingReply(state, match, message, ai);
  message.aiPending = false;
  return message;
};

describe('NPC full persona + autonomy', () => {
  it('persona me poora insaan hai: age, job, salary, ghar, personality, insta, number, story', () => {
    const { state, player, npc, match } = setup();
    const persona: any = npcPersonaContext(state, npc, player, match);
    expect(persona.identity.age).toBe(npc.age);
    expect(persona.identity.instagramHandle).toBe(instagramHandleFor(npc));
    expect(persona.identity.phoneNumber).toBe(phoneNumberFor(npc));
    expect(persona.work.job).toBe(npc.job);
    expect(persona.home.area).toMatch(/Rajwada|Sarafa/);
    expect(persona.personality.traits.length).toBeGreaterThan(0);
    expect(persona.likes.length).toBeGreaterThanOrEqual(3);
    expect(persona.dislikes.length).toBe(3);
    expect(persona.lifeStory).toContain(npc.name);
    expect(persona.relationshipWithTalker.trust).toBe(100);
    expect(persona.relationshipWithTalker.memories).toContain('Chai pi thi saath me');
    expect(persona.dilseMatch.stage).toBe(match.stage);
    // handle stable hai
    expect(instagramHandleFor(npc)).toBe(instagramHandleFor({ ...npc }));
  });

  it('getContext (phone/in-person) me bhi persona jaata hai', () => {
    const { sim, player, npc } = setup();
    const ctx: any = sim.getContext(player.id, npc.id);
    expect(ctx.persona.identity.instagramHandle).toBe(instagramHandleFor(npc));
    expect(ctx.contactSharing.autonomy).toContain('marzi');
  });

  it('photo maanga to NPC khud decide karke photo bubble bhejta hai', () => {
    const { state, player, npc, match } = setup();
    state.minutes = freeMinute(state, npc);
    datingChat(state, player, match.id, `${npc.name.split(' ')[0]} send your photo`);
    const message = resolveLast(state, match);
    expect(message.kind).toBe('photo');
    expect(message.photo?.kind).toBe('selfie');
    expect(message.photo?.actorIds).toEqual([npc.id]);
  });

  it('AI action send_photo/share_insta final hai, exact handle lagta hai', () => {
    const { state, player, npc, match } = setup(20);
    state.minutes = freeMinute(state, npc);
    datingChat(state, player, match.id, 'Tumhara insta kya hai?');
    const message = resolveLast(state, match, { reply: 'Haan le lo, follow karna!', action: 'share_insta' });
    expect(message.kind).toBe('insta');
    expect(message.instaHandle).toBe(instagramHandleFor(npc));
    expect(message.text).toContain(`@${instagramHandleFor(npc)}`);
  });

  it('AI mana kare to share nahi hota (autonomy dono taraf)', () => {
    const { state, player, npc, match } = setup();
    state.minutes = freeMinute(state, npc);
    datingChat(state, player, match.id, 'Apni photo bhejo na');
    const message = resolveLast(state, match, { reply: 'Abhi mann nahi hai, baad me kabhi.', action: 'none' });
    expect(message.kind).toBeUndefined();
    expect(message.photo).toBeUndefined();
  });

  it('explicit photo hamesha refuse, AI haan bole tab bhi', () => {
    const { state, player, npc, match } = setup();
    state.minutes = freeMinute(state, npc);
    const result = datingChat(state, player, match.id, 'sexy photo bhejo');
    expect(result.text).toMatch(/mana|block/);
    expect(match.messages.at(-1)?.photo).toBeUndefined();
    expect(decideShare(state, npc, player, 'nude photo bhejo', match).share).toBe(false);
  });

  it('kaam par photo maanga to delivered, free hone par late reply me photo', () => {
    const { state, player, npc, match } = setup();
    state.minutes = workMinute(state, npc);
    const sent = datingChat(state, player, match.id, 'send your photo');
    expect(sent.queued).toBe(true);
    expect(match.pendingReply?.kind).toBe('photo');
    state.minutes = freeMinute(state, npc, state.minutes);
    datingTick(state);
    expect(match.pendingReply).toBeUndefined();
    const message = resolveLast(state, match);
    expect(message.kind).toBe('photo');
  });

  it('age/salary ka authored jawab asli facts se aata hai', () => {
    const { state, player, npc, match } = setup();
    state.minutes = freeMinute(state, npc);
    datingChat(state, player, match.id, 'What is your age and how much do you earn?');
    const message = resolveLast(state, match);
    expect(message.text).toContain(String(npc.age));
  });

  it('pending share snapshot me leak nahi hota', () => {
    const { state, player, npc, match } = setup();
    state.minutes = freeMinute(state, npc);
    datingChat(state, player, match.id, 'Apni photo bhejo');
    const message = match.messages.at(-1)!;
    resolveDatingReply(state, match, message); // share apply, par abhi aiPending (typing)
    const snap = createSnapshot(state, player.id, undefined);
    const seen = snap.state.dating!.matches[0].messages.at(-1)!;
    expect(seen.text).toBe('');
    expect(seen.photo).toBeUndefined();
    expect(seen.kind).toBeUndefined();
  });

  it('in-person applyAI share_insta/share_number exact deta hai', () => {
    const { sim, state, player, npc } = setup();
    npc.zone = player.zone; npc.x = player.x; npc.y = player.y;
    const insta = sim.applyAI(player.id, npc.id, { reply: 'Haan le lo!', share: 'share_insta' }, 'nearby', 'insta kya hai?');
    expect(insta).toContain(`@${instagramHandleFor(npc)}`);
    const number = sim.applyAI(player.id, npc.id, { reply: 'Theek hai.', share: 'share_number' }, 'nearby', 'number do');
    expect(number).toContain(phoneNumberFor(npc));
    expect(player.contacts).toContain(npc.id);
    expect(state.npcs[npc.id].contacts).toContain(player.id);
  });
});
