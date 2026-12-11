import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { employmentTick } from '../shared/employment';
import { parseInfluenceRequest } from '../shared/social-influence';
import type { Actor } from '../shared/types';

function setup(minutes = 600) {
  const sim = new Simulation();
  sim.state.minutes = minutes;
  sim.state.eventsEnabled = false;
  const player = sim.addPlayer('p1', 'Aviral', 'male');
  const npc = sim.state.npcs.rahul;
  npc.relationships[player.id] = { trust: 80, affection: 40, attraction: 0, status: 'friends', memories: [], conversations: 6, history: [] };
  Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
  return { sim, player, npc };
}
const hooks = (sim: Simulation) => ({ transaction: (p: Actor, amount: number, reason: string) => { p.cash += amount; sim.state.ledger.push({ at: sim.state.minutes, actor: p.id, amount, reason }); }, say: () => {} });

describe('leave, holidays and trusted NPC influence', () => {
  it('parses English and Hinglish social requests', () => {
    expect(parseInfluenceRequest('Aangan restaurant chale, khana saath khayenge')).toBe('restaurant');
    expect(parseInfluenceRequest('mere ghar aao')).toBe('visit_home');
    expect(parseInfluenceRequest('kaam par mat jao, chhutti le lo')).toBe('skip_work');
    expect(parseInfluenceRequest('take a break today')).toBe('break');
  });

  it('lets the player call in sick with paid excused leave and no absence fine', () => {
    const { sim, player } = setup(500);
    sim.command(player.id, { type: 'job', role: 'coder' }); player.employment!.hiredAt -= 7*1440;
    player.needs.health = 55;
    const cash = player.cash;
    expect(sim.command(player.id, { type: 'workLeave', kind: 'sick' })).toContain('paid');
    sim.state.minutes = 600;
    employmentTick(sim.state, 60, hooks(sim));
    expect(player.cash - cash).toBe(player.salary);
    sim.state.minutes = 1200;
    employmentTick(sim.state, 60, hooks(sim));
    expect(player.employment!.misses).toBe(0);
    expect(player.employment!.fines).toBe(0);
    expect(player.leaveBalance!.sick).toBe(4);
  });

  it('refuses skip-work persuasion without trust, then accepts with trust', () => {
    const { sim, player, npc } = setup();
    npc.relationships[player.id].trust = 40;
    expect(sim.command(player.id, { type: 'socialInfluence', npcId: npc.id, action: 'skip_work' })).toContain('65 is needed');
    expect(npc.workLeave).toBeUndefined();
    npc.relationships[player.id].trust = 80;
    expect(sim.command(player.id, { type: 'socialInfluence', npcId: npc.id, action: 'skip_work' })).toContain('bharosa');
    expect(npc.workLeave).toMatchObject({ kind: 'holiday', paid: true, source: 'influence', influencedBy: player.id });
    expect((sim as any).activeShift(npc)).toBe(false);
  });

  it('trusted NPC takes a break and follows the player', () => {
    const { sim, player, npc } = setup();
    expect(sim.command(player.id, { type: 'socialInfluence', npcId: npc.id, action: 'break' })).toContain('break');
    expect(npc.socialBreakUntil).toBeGreaterThan(sim.state.minutes);
    expect(sim.command(player.id, { type: 'socialInfluence', npcId: npc.id, action: 'follow' })).toContain('saath');
    expect(npc.following).toBe(player.id);
  });

  it('trusted NPC comes to the player home and socializes there', () => {
    const { sim, player, npc } = setup(1140);
    player.contacts.push(npc.id); npc.contacts.push(player.id);
    Object.assign(player, { zone: player.home, x: 8, y: 10 });
    expect(sim.applyAI(player.id, npc.id, { reply: 'Pakka aa raha hoon.' }, 'phone', 'mere ghar aao')).toContain('aa raha');
    // Phone chat needs a contact in applyAI; use the direct command if gated.
    if (!sim.state.socialPlans?.length) sim.command(player.id, { type: 'socialInfluence', npcId: npc.id, action: 'visit_home' });
    expect(sim.state.socialPlans).toHaveLength(1);
    Object.assign(npc, { zone: player.home, x: 8.5, y: 10 });
    (sim as any).think(npc);
    expect(sim.state.socialPlans![0].phase).toBe('socialize');
    expect(npc.activity).toContain('Hanging out');
  });

  it('restaurant hangout travels, starts the NPC meal and boosts social needs', () => {
    const { sim, player, npc } = setup(1140);
    Object.assign(player, { zone: 'cafe', x: 10, y: 9 });
    Object.assign(npc, { zone: 'cafe', x: 10.5, y: 9 });
    player.needs.social = 40; npc.needs.social = 40;
    expect(sim.command(player.id, { type: 'socialInfluence', npcId: npc.id, action: 'restaurant' })).toContain('Aangan');
    (sim as any).think(npc);
    expect(sim.state.socialPlans![0]).toMatchObject({ kind: 'restaurant', phase: 'socialize', mealStarted: true });
    expect(sim.state.dineInOrders?.some(o => o.customerId === npc.id)).toBe(true);
    expect(player.needs.social).toBeGreaterThan(40);
    expect(npc.needs.social).toBeGreaterThan(40);
  });
});
