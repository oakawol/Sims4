import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { buildSmartAiContext, resolvePlace } from '../shared/ai-context';
import { parseAutonomyRequest } from '../shared/social-influence';
import { CHAT_PROPOSAL_OPTIONS, createMatch, datingAvailability, datingChatProposal, datingMeetupInteract, updateProfile } from '../shared/dating';

function setup() {
  const sim = new Simulation();
  sim.state.minutes = 600; sim.state.eventsEnabled = false;
  const player = sim.addPlayer('p1', 'Aviral', 'male');
  player.cash = 5000; player.bank = 5000;
  const npc = Object.values(sim.state.npcs).find(n => n.gender === 'female' && (n.age ?? 0) >= 18 && !n.marriedTo)!;
  npc.relationships[player.id] = { trust: 90, affection: 80, attraction: 80, status: 'friend', memories: [], conversations: 6, history: [] };
  player.relationships[npc.id] = { trust: 90, affection: 80, attraction: 80, status: 'friend', memories: [] };
  Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
  player.contacts.push(npc.id);
  npc.shift = undefined; npc.npcRoster = Array(7).fill(null);
  return { sim, player, npc };
}

describe('smart context retrieval', () => {
  it('sends speaking NPC full profile + mentioned person/place, compact', () => {
    const { sim, player, npc } = setup();
    const other = Object.values(sim.state.npcs).find(n => n.id !== npc.id)!;
    const result = buildSmartAiContext(sim.state, player, npc,
      `${other.name} kahan rehta hai? Sharma House ke paas milte hain`, { channel: 'dilse', stage: 'crush' });
    const me = (result.context as any).me;
    expect(me.age).toBe(npc.age); expect(me.job).toBe(npc.job); expect(me.insta).toContain('@');
    expect(result.mentioned).toContain(other.name);
    expect(result.places[0]).toContain('Sharma');
    expect(result.approxTokens).toBeLessThan(1100);
    expect(JSON.stringify(result.context).length).toBeLessThan(4000);
  });
  it('resolves places from natural language', () => {
    expect(resolvePlace('walk to Sharma House and stand there')?.name).toContain('Sharma');
    expect(resolvePlace('coffee chalein cafe par')?.id).toBe('cafe');
  });
});

describe('full autonomy actions', () => {
  it('parses generic requests not coded one-by-one', () => {
    expect(parseAutonomyRequest('Sharma House jaakar khade ho jao, main aa raha hoon')).toEqual({ kind: 'go_to_wait', waitOnly: true });
    expect(parseAutonomyRequest('aaj hangout karte hain')?.kind).toBe('hangout');
    expect(parseAutonomyRequest('yahan aao mere paas')?.kind).toBe('meet_here');
    expect(parseAutonomyRequest('movie dekhne chalein')?.kind).toBe('movie');
  });
  it('trusted NPC agrees to go to Sharma House and wait there', () => {
    const { sim, player, npc } = setup();
    const reply = sim.applyAI(player.id, npc.id, { reply: 'Theek hai, aa rahi hoon.' }, 'phone',
      'Sharma House jaakar khade ho jao, main wahan milunga');
    expect(reply).toMatch(/wait|intezaar/);
    const plan = sim.state.socialPlans?.find(p => p.guestId === npc.id && !['finished', 'cancelled'].includes(p.phase));
    if (plan) { expect(plan.kind).toBe('go_to_wait'); expect(plan.buildingId).toBe(resolvePlace('Sharma House')?.id); }
    else { expect(npc.autonomy?.buildingId).toBe(resolvePlace('Sharma House')?.id); expect(npc.autonomy?.kind).toBeTruthy(); }
  });
  it('hangout request makes NPC come hang out; low trust refuses', () => {
    const { sim, player, npc } = setup();
    npc.relationships[player.id].trust = 20;
    expect(sim.applyAI(player.id, npc.id, { reply: 'Hmm.' }, 'phone', 'aaj hangout karte hain')).toContain('45 is needed');
    npc.relationships[player.id].trust = 90;
    const reply = sim.applyAI(player.id, npc.id, { reply: 'Pakka!' }, 'phone', 'aaj hangout karte hain');
    expect(reply).toContain('Pakka');
    expect(sim.state.socialPlans?.some(p => p.guestId === npc.id && p.kind === 'hangout')).toBe(true);
  });
});

describe('DilSe chat location-marker menu', () => {
  it('menu has location, plans and close options incl hug/kiss/makeout/intimate', () => {
    const ids = CHAT_PROPOSAL_OPTIONS.map(o => o.id);
    for (const id of ['share_location', 'meet_here', 'hangout', 'coffee', 'restaurant', 'garden', 'walk', 'movie', 'bar', 'pub', 'nightclub', 'home', 'hug', 'kiss', 'makeout', 'intimate'])
      expect(ids).toContain(id);
  });
  it('share location + hangout proposal: NPC decides, travels, interact works', () => {
    const { sim, player, npc } = setup();
    updateProfile(sim.state, player, { bio: 'Chai.', interests: ['Chai'], lookingFor: 'vibe', preference: 'everyone' });
    const match = createMatch(sim.state, player.id, npc.id);
    match.stage = 'dating';
    for (let at = 600; at < 600 + 3 * 1440; at += 15) {
      sim.state.minutes = at;
      if (datingAvailability(sim.state, npc) === 'free' && at % 1440 >= 600 && at % 1440 < 1200) break;
    }
    const shared = datingChatProposal(sim.state, player, match.id, 'share_location');
    expect(shared.ok).toBe(true);
    expect(match.messages.at(-1)?.text).toContain('📍');
    let accepted = false;
    for (let i = 0; i < 12 && !accepted; i++) {
      sim.state.minutes += 37;
      const result = datingChatProposal(sim.state, player, match.id, 'hangout');
      accepted = !!result.accepted;
      if (!accepted) expect(match.messages.some(m => m.text.includes('Rajwada garden mein chai'))).toBe(true);
    }
    expect(accepted).toBe(true);
    expect(match.meetup?.viaChat).toBe(true);
    expect(sim.state.socialPlans?.some(p => p.id.startsWith(`dilse-${match.id}`))).toBe(true);
    Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
    expect(datingMeetupInteract(sim.state, player, match.id).ok).toBe(true);
  });
  it('intimate proposal refused below Dating stage with counter', () => {
    const { sim, player, npc } = setup();
    updateProfile(sim.state, player, { bio: 'Chai.', interests: ['Chai'], lookingFor: 'vibe', preference: 'everyone' });
    const match = createMatch(sim.state, player.id, npc.id);
    match.stage = 'crush';
    for (let at = 600; at < 600 + 3 * 1440; at += 15) {
      sim.state.minutes = at;
      if (datingAvailability(sim.state, npc) === 'free' && at % 1440 >= 600 && at % 1440 < 1200) break;
    }
    const result = datingChatProposal(sim.state, player, match.id, 'intimate');
    expect(result.accepted).toBe(false);
    expect(match.meetup?.counterText).toBeTruthy();
  });
});
