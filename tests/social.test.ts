import { afterEach, describe, expect, it, vi } from 'vitest';
import { Simulation } from '../shared/sim';
import { CONVERSATION_INTERVAL } from '../shared/social';

function neighbours() {
  const sim = new Simulation();
  const player = sim.addPlayer('p1', 'Aviral', 'male');
  const npc = sim.state.npcs.rahul;
  Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
  return { sim, player, npc };
}

afterEach(() => vi.useRealTimers());

describe('NPC autonomy contact sharing', () => {
  it('stranger ko button se number nahi milta, repeated maangne se trust nahi banta', () => {
    const { sim, player, npc } = neighbours();
    expect(sim.command(player.id, { type: 'contact', npcId: npc.id })).toContain('mann nahi');
    for (let i = 0; i < 30; i++) {
      sim.command(player.id, { type: 'contact', npcId: npc.id });
      sim.state.minutes += CONVERSATION_INTERVAL;
    }
    expect(player.contacts).not.toContain(npc.id);
    expect(npc.relationships[player.id]?.trust ?? 35).toBe(35);
    expect((sim.getContext(player.id, npc.id) as any).contactSharing.autonomy).toContain('marzi');
    // AI NPC khud haan bole to woh uski marzi hai — number milta hai.
    expect(sim.applyAI(player.id, npc.id, { reply: 'Theek hai, le lo.', share: 'share_number' }, 'nearby', 'Can I have your number?')).toContain('+91');
    expect(player.contacts).toContain(npc.id);
  });

  it('shares one persistent progress window across greetings and AI messages', () => {
    let { sim, player, npc } = neighbours();
    sim.command(player.id, { type: 'relationship', npcId: npc.id, action: 'greet' });
    for (let i = 0; i < 15; i++) sim.applyAI(player.id, npc.id, { reply: 'Nice to meet you', trustDelta: 4 }, 'nearby', `Friendly message ${i}`);
    expect(npc.relationships[player.id].trust).toBe(38);
    expect(npc.relationships[player.id].conversations).toBe(1);

    sim = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    player = sim.state.players.p1; npc = sim.state.npcs.rahul;
    sim.state.minutes += CONVERSATION_INTERVAL - 1;
    sim.applyAI(player.id, npc.id, { reply: 'Hello again', trustDelta: 4 }, 'nearby', 'How is your work going?');
    expect(npc.relationships[player.id].conversations).toBe(1);
    sim.state.minutes++;
    sim.applyAI(player.id, npc.id, { reply: 'Good, thanks', trustDelta: 4 }, 'nearby', 'How is your work going?');
    expect(npc.relationships[player.id].conversations).toBe(2);
    expect(npc.relationships[player.id].trust).toBe(42);
    sim.state.minutes += CONVERSATION_INTERVAL;
    sim.applyAI(player.id, npc.id, { reply: 'Still good', trustDelta: 4 }, 'nearby', 'How is your work going?');
    expect(npc.relationships[player.id].conversations).toBe(2);
  });

  it('allows numbers only after enough spaced friendly exchanges and preserves the contact on reload', () => {
    const { sim, player, npc } = neighbours();
    for (const topic of ['I just moved here.', 'What do you like about this neighbourhood?', 'I enjoy programming too.', 'How was your day at work?']) {
      sim.applyAI(player.id, npc.id, { reply: 'It’s nice getting to know you.', trustDelta: 4 }, 'nearby', topic);
      sim.state.minutes += CONVERSATION_INTERVAL;
    }
    expect(npc.relationships[player.id].trust).toBe(51);
    expect(npc.relationships[player.id].conversations).toBe(4);
    expect(sim.applyAI(player.id, npc.id, { reply: 'Let’s exchange numbers.', action: 'contact' }, 'nearby', 'Could we exchange numbers?')).toContain('+91');
    const restored = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    expect(restored.state.players[player.id].contacts).toContain(npc.id);
    expect(restored.state.npcs[npc.id].contacts).toContain(player.id);
    expect(restored.command(player.id, { type: 'contact', npcId: npc.id })).toContain('already have');
  });

  it('high trust par NPC apni marzi se number de sakta hai, disrespect par trust girta hai', () => {
    const { sim, player, npc } = neighbours();
    sim.applyAI(player.id, npc.id, { reply: 'Nice chat.', trustDelta: 4 }, 'nearby', 'Nice to meet you.');
    npc.relationships[player.id].trust = 100;
    expect(sim.command(player.id, { type: 'contact', npcId: npc.id })).toContain('added to Contacts');
    sim.applyAI(player.id, npc.id, { reply: 'Please be respectful.', trustDelta: -4 }, 'nearby', 'You are an idiot');
    expect(npc.relationships[player.id].trust).toBe(96);
    expect(npc.relationships[player.id].conversations).toBe(1);
  });

  it('preserves old contacts and established friendships, and leaves player contact exchange available', () => {
    const { sim, player, npc } = neighbours();
    npc.relationships[player.id] = { trust: 65, affection: 15, attraction: 0, status: 'friends', memories: ['We have been friends for a while.'] };
    expect(sim.command(player.id, { type: 'contact', npcId: npc.id })).toContain('added to Contacts');
    delete npc.relationships[player.id].conversations;
    npc.relationships[player.id].trust = 10;
    const friend = sim.addPlayer('p2', 'Priya', 'female');
    Object.assign(friend, { zone: player.zone, x: player.x, y: player.y });
    expect(sim.command(player.id, { type: 'contact', npcId: friend.id })).toContain('added to Contacts');
  });
});

describe('nearby conversation presence', () => {
  it('holds an off-duty resident’s leisure routine through the network reply and eight seconds of wall-clock grace', () => {
    vi.useFakeTimers();
    const { sim, player, npc } = neighbours();
    sim.state.minutes = 5 * 1440 + 960; // Saturday afternoon: off duty and past morning meal errands.
    Object.assign(npc, { x: 12, y: 15 });
    sim.tick(2);
    Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
    expect(sim.conversationAvailability(player.id, npc.id).busy).toBe(false);
    const release = sim.beginConversation(player.id, npc.id);
    const start = { zone: npc.zone, x: npc.x, y: npc.y };
    sim.tick(5);
    expect({ zone: npc.zone, x: npc.x, y: npc.y }).toEqual(start);
    expect(npc.activity).toContain('Talking with');
    release();
    vi.advanceTimersByTime(7999);
    sim.tick(2);
    expect({ zone: npc.zone, x: npc.x, y: npc.y }).toEqual(start);
    vi.advanceTimersByTime(2);
    sim.tick(2);
    expect({ zone: npc.zone, x: npc.x, y: npc.y }).not.toEqual(start);
  });

  it('lets routines resume immediately when the player walks away', () => {
    const { sim, player, npc } = neighbours();
    sim.state.minutes = 600;
    sim.tick(3);
    Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
    sim.beginConversation(player.id, npc.id);
    const start = { zone: npc.zone, x: npc.x, y: npc.y };
    player.zone = 'playerhome';
    sim.tick(3);
    expect({ zone: npc.zone, x: npc.x, y: npc.y }).not.toEqual(start);
  });

  it('does not hold drivers or responders during an emergency', () => {
    const { sim, player, npc } = neighbours();
    sim.state.minutes = 600;
    sim.tick(3);
    Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
    sim.state.incidents.push({ id: 'urgent-call', kind: 'crime', zone: 'town', x: 60, y: 30, status: 'investigating', responderId: npc.id, identified: false, at: sim.state.minutes, progress: 0 });
    sim.beginConversation(player.id, npc.id);
    expect(npc.activity).not.toContain('Talking with');
    sim.state.incidents = [];
    npc.vehicle = `commute-${npc.id}`;
    sim.beginConversation(player.id, npc.id);
    expect(npc.activity).not.toContain('Talking with');
  });

  it('keeps on-duty small talk brief, returns to the original task after two replies, and enforces a cooldown', () => {
    vi.useFakeTimers();
    const { sim, player, npc } = neighbours();
    sim.state.minutes = 600;
    sim.tick(3);
    Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
    const initial = sim.conversationAvailability(player.id, npc.id);
    expect(initial.busy).toBe(true);
    expect(initial.activity).toContain('Coding');
    expect(initial.remainingReplies).toBe(2);
    const firstRelease = sim.beginConversation(player.id, npc.id);
    const start = { zone: npc.zone, x: npc.x, y: npc.y };
    const firstReply = sim.applyAI(player.id, npc.id, { reply: 'A long chat. '.repeat(80), trustDelta: 3 }, 'nearby', 'How is work?');
    expect(firstReply.length).toBeLessThanOrEqual(240);
    expect((sim.getContext(player.id, npc.id) as any).conversation.briefReply).toBe(true);
    firstRelease();
    vi.advanceTimersByTime(3001);
    const secondRelease = sim.beginConversation(player.id, npc.id);
    const secondReply = sim.applyAI(player.id, npc.id, { reply: 'Good, thanks.', trustDelta: 3 }, 'nearby', 'I hope the rest of your shift goes well.');
    expect(secondReply).toContain('get back to coding');
    secondRelease();
    expect(sim.conversationAvailability(player.id, npc.id).available).toBe(false);
    expect(sim.conversationAvailability(player.id, npc.id).reason).toContain('catch up later');
    sim.tick(2);
    expect({ zone: npc.zone, x: npc.x, y: npc.y }).not.toEqual(start);
    Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
    vi.advanceTimersByTime(29999);
    expect(sim.conversationAvailability(player.id, npc.id).available).toBe(false);
    vi.advanceTimersByTime(1);
    expect(sim.conversationAvailability(player.id, npc.id).available).toBe(true);
  });

  it('treats an off-duty meal errand as busy while leaving leisure conversation open', () => {
    const { sim, player, npc } = neighbours();
    sim.state.minutes = 420;
    npc.needs.hunger = 20;
    sim.tick(2);
    Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
    expect(sim.conversationAvailability(player.id, npc.id).busy).toBe(true);
    expect(sim.conversationAvailability(player.id, npc.id).activity).toContain('Cooking');
  });

  it('stops for an opened profile before a message, preserves the reply budget, and prevents repeated busy-panel pauses', () => {
    vi.useFakeTimers();
    const { sim, player, npc } = neighbours();
    sim.state.minutes = 600;
    sim.tick(3);
    Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
    expect(sim.command(player.id, { type: 'conversation', npcId: npc.id, active: true })).toBeUndefined();
    const start = { zone: npc.zone, x: npc.x, y: npc.y };
    sim.tick(3);
    expect({ zone: npc.zone, x: npc.x, y: npc.y }).toEqual(start);
    expect(npc.activity).toContain('Talking with');
    expect(sim.conversationAvailability(player.id, npc.id).remainingReplies).toBe(2);
    sim.command(player.id, { type: 'conversation', npcId: npc.id, active: false });
    expect(sim.command(player.id, { type: 'conversation', npcId: npc.id, active: true })).toContain('keep moving');
    sim.tick(2);
    expect({ zone: npc.zone, x: npc.x, y: npc.y }).not.toEqual(start);
  });

  it('lets a busy profile pause expire even if the panel stays open and does not persist holds in saves', () => {
    vi.useFakeTimers();
    const { sim, player, npc } = neighbours();
    sim.state.minutes = 600;
    sim.tick(3);
    Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
    sim.command(player.id, { type: 'conversation', npcId: npc.id, active: true });
    const start = { zone: npc.zone, x: npc.x, y: npc.y };
    vi.advanceTimersByTime(20001);
    sim.tick(2);
    expect({ zone: npc.zone, x: npc.x, y: npc.y }).not.toEqual(start);
    const restored = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    expect(restored.conversationAvailability(player.id, npc.id).remainingReplies).toBe(2);
  });
});

describe('AI breakup and meet actions', () => {
  it('AI breakup ends a real relationship, no-op otherwise', () => {
    const { sim, player, npc } = neighbours();
    const female = Object.values(sim.state.npcs).find(n => n.gender === 'female')!;
    Object.assign(player, { zone: female.zone, x: female.x, y: female.y });
    expect(sim.applyAI(player.id, female.id, { reply: 'Alag ho jate hain', action: 'breakup' }, 'nearby', 'breakup')).toContain('relationship me hain hi nahi');
    female.relationships[player.id] = { trust: 80, affection: 80, attraction: 80, status: 'dating', memories: [] } as any;
    player.relationships[female.id] = { trust: 80, affection: 80, attraction: 80, status: 'dating', memories: [] } as any;
    const out = sim.applyAI(player.id, female.id, { reply: 'Mujhe khatam karna hai', action: 'breakup' }, 'nearby', 'kya hua');
    expect(out).toContain('relationship has ended');
    expect(female.relationships[player.id].status).toBe('ex-partner');
  });
  it('AI meet/schedule creates appointment', () => {
    const { sim, player, npc } = neighbours();
    const out = sim.applyAI(player.id, npc.id, { reply: 'Milte hain', action: 'meet', buildingId: 'cafe', at: Math.floor(sim.state.minutes/1440)*1440 + 1440 + 1140 } as any, 'nearby', 'cafe par milo');
    expect(out).toContain('meet at');
    expect(sim.state.appointments.length).toBeGreaterThan(0);
  });
});
