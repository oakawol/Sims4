import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  createMatch, datingAvailability, datingCallMeetup, datingChat, datingMeetupInteract,
  datingTick, ensureDating, phoneNumberFor, resolveDatingReply, updateProfile,
} from '../shared/dating';
import type { Actor, WorldState } from '../shared/types';

function setup() {
  const sim = new Simulation();
  sim.addPlayer('p1', 'Aviral', 'male');
  const state = sim.state;
  const player = state.players.p1;
  updateProfile(state, player, { bio: 'Chai aur Rajwada walks.', interests: ['Chai'], lookingFor: 'vibe', preference: 'everyone' });
  player.cash = 5000; player.bank = 5000;
  const npc = Object.values(state.npcs).find(n => n.gender === 'female' && (n.age ?? 0) >= 18 && !n.marriedTo)!;
  for (const rel of Object.values(npc.relationships)) if (rel.status === 'dating' || rel.status === 'married') rel.status = 'acquaintance';
  delete npc.marriedTo;
  npc.relationships[player.id] = { trust: 100, affection: 100, attraction: 100, status: 'friend', memories: [] };
  player.relationships[npc.id] = { trust: 90, affection: 80, attraction: 80, status: 'friend', memories: [] };
  npc.jailUntil = 0; npc.hospitalUntil = 0;
  const match = createMatch(state, player.id, npc.id);
  return { sim, state, player, npc, match };
}

function freeMinute(state: WorldState, npc: Actor, from = 600): number {
  const saved = state.minutes;
  for (let at = from; at < from + 3 * 1440; at += 15) {
    state.minutes = at;
    const minute = at % 1440;
    if (datingAvailability(state, npc) === 'free' && minute >= 600 && minute < 1200) { state.minutes = saved; return at; }
  }
  state.minutes = saved;
  throw new Error('NPC never free in daytime');
}

function resolveLast(state: WorldState, match: ReturnType<typeof createMatch>) {
  const message = match.messages.at(-1)!;
  if (message.aiPending) { resolveDatingReply(state, match, message); message.aiPending = false; }
  return message;
}

describe('DilSe number sharing + call meetups', () => {
  it('NPC apni marzi se number deta hai (koi Crush gate nahi) aur DilSe contact banta hai', () => {
    const { state, player, npc, match } = setup();
    state.minutes = freeMinute(state, npc);
    match.stage = 'talking'; // high trust: autonomy se share, stage gate nahi
    datingChat(state, player, match.id, 'Kya tum apna number dogi? Call karenge.'); resolveLast(state, match);
    const reply = resolveLast(state, match);
    expect(player.contacts).toContain(npc.id);
    expect(npc.contacts).toContain(player.id);
    expect(player.contactSources?.[npc.id]).toBe('DilSe');
    expect(match.numberSharedWith).toContain(player.id);
    expect(reply.kind).toBe('number');
    expect(reply.text).toContain(phoneNumberFor(npc));
  });

  it('NPC can still refuse at Crush when trust is low', () => {
    const { state, player, npc, match } = setup();
    state.minutes = freeMinute(state, npc);
    match.stage = 'crush';
    npc.relationships[player.id] = { trust: 10, affection: 5, attraction: 10, status: 'acquaintance', memories: [] };
    datingChat(state, player, match.id, 'Apna number do na.'); resolveLast(state, match);
    const reply = resolveLast(state, match);
    expect(reply.text).toContain('nahi');
    expect(player.contacts).not.toContain(npc.id);
  });

  it('call meetup needs the number, then NPC travels with ETA and waits', () => {
    const { state, player, npc, match } = setup();
    state.minutes = freeMinute(state, npc);
    match.stage = 'crush';
    expect(datingCallMeetup(state, player, match.id, 'coffee').ok).toBe(false); // no number yet
    datingChat(state, player, match.id, 'Number do, call karna hai.'); resolveLast(state, match);
    expect(player.contacts).toContain(npc.id);

    const result = datingCallMeetup(state, player, match.id, 'coffee');
    expect(result.ok).toBe(true);
    expect(result.accepted).toBe(true);
    expect(result.etaMinutes).toBeGreaterThan(0);
    expect(match.meetup?.viaCall).toBe(true);
    expect(match.meetup?.travelMode).toBeTruthy();
    const plan = state.socialPlans!.find(p => p.id.startsWith(`dilse-${match.id}-`))!;
    expect(plan.buildingId).toBe('cafe');
    expect(plan.guestId).toBe(npc.id);

    // NPC physically arrives at the venue and waits; player gets a notice.
    npc.zone = 'cafe'; npc.x = 12; npc.y = 13;
    player.zone = 'town';
    const events = datingTick(state);
    expect(match.meetup?.arrivedAt).toBe(state.minutes);
    expect(events.some(e => e.playerId === player.id && /intezaar/.test(e.text))).toBe(true);
    expect(npc.activity).toContain('Waiting for');
  });

  it('retargets travel when the player moves to another building', () => {
    const { state, player, npc, match } = setup();
    state.minutes = freeMinute(state, npc);
    match.stage = 'crush';
    datingChat(state, player, match.id, 'Number do please.'); resolveLast(state, match);
    const result = datingCallMeetup(state, player, match.id, 'garden');
    expect(result.accepted).toBe(true);
    const plan = state.socialPlans!.find(p => p.id.startsWith(`dilse-${match.id}-`))!;
    expect(plan.buildingId).toBe('rajwada');
    player.zone = 'cafe'; // player moved
    const events = datingTick(state);
    expect(plan.buildingId).toBe('cafe');
    expect(events.some(e => /nayi jagah/.test(e.text))).toBe(true);
  });

  it('intimate option is gated to Dating/Partner, then fade-to-black on arrival interact', () => {
    const { state, player, npc, match } = setup();
    state.minutes = freeMinute(state, npc);
    match.stage = 'crush';
    datingChat(state, player, match.id, 'Number do, call par baat karte hain.'); resolveLast(state, match);
    const early = datingCallMeetup(state, player, match.id, 'intimate');
    expect(early.accepted).toBeFalsy();
    expect(early.text).toContain('Dating');
    expect(state.socialPlans!.some(p => p.id.startsWith(`dilse-${match.id}-`))).toBe(false);

    match.stage = 'dating';
    const result = datingCallMeetup(state, player, match.id, 'intimate');
    expect(result.accepted).toBe(true);
    const plan = state.socialPlans!.find(p => p.id.startsWith(`dilse-${match.id}-`))!;
    expect(plan.buildingId).toBe(player.home);

    // Not together yet: interact refuses.
    npc.zone = 'town'; player.zone = player.home;
    expect(datingMeetupInteract(state, player, match.id).ok).toBe(false);
    // NPC arrives at the player's home; E/interact applies the moment.
    npc.zone = player.home; npc.x = player.x; npc.y = player.y;
    const before = npc.relationships[player.id].affection;
    const done = datingMeetupInteract(state, player, match.id);
    expect(done.ok).toBe(true);
    expect(done.text).toContain('fade to black');
    expect(match.meetup?.status).toBe('done');
    expect(match.meetup?.effectApplied).toBe(true);
    expect(npc.activity).toContain('fade to black');
    expect(npc.relationships[player.id].affection).toBeGreaterThanOrEqual(before);
  });

  it('kiss option needs Crush plus high trust/attraction consent', () => {
    const { state, player, npc, match } = setup();
    state.minutes = freeMinute(state, npc);
    match.stage = 'crush';
    datingChat(state, player, match.id, 'Number milega?'); resolveLast(state, match);
    npc.relationships[player.id] = { trust: 50, affection: 30, attraction: 30, status: 'friend', memories: [] };
    const refused = datingCallMeetup(state, player, match.id, 'kiss');
    expect(refused.accepted).toBeFalsy();
    expect(ensureDating(state).matches[0].meetup?.status).toBe('declined');
  });
});
