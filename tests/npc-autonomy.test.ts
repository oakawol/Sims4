import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { TOWN, building } from '../shared/world';
import { parseAutonomyRequest, resolvePlace, sanitiseIntent } from '../shared/npc-autonomy';

function setup(minutes = 1140, trust = 90) {
  const sim = new Simulation();
  sim.state.minutes = minutes;
  sim.state.eventsEnabled = false;
  const player = sim.addPlayer('p1', 'Aviral', 'male');
  const npc = sim.state.npcs.rahul;
  npc.relationships[player.id] = { trust, affection: 50, attraction: 0, status: 'friends', memories: [], conversations: 8, history: [] };
  player.contacts.push(npc.id); npc.contacts.push(player.id);
  Object.assign(player, { zone: npc.zone, x: npc.x, y: npc.y });
  return { sim, player, npc };
}

describe('general NPC autonomy actions', () => {
  it('resolves any town place from natural language', () => {
    expect(resolvePlace('walk to Sharma House', TOWN.buildings)?.name).toBe('Sharma House');
    expect(resolvePlace('nagar bank jao', TOWN.buildings)?.name).toContain('Bank');
    expect(resolvePlace('meet me at the police station', TOWN.buildings)?.id).toBe('police');
  });

  it('parses uncoded requests generically (place + verb)', () => {
    const intent = parseAutonomyRequest("walk to Sharma House and stand there, I'll meet you there", TOWN.buildings);
    expect(intent).toMatchObject({ kind: 'go_to_place_and_wait', buildingId: 'home_police' });
    expect(parseAutonomyRequest('taxi lekar Rajwada jao', TOWN.buildings)?.kind).toBe('call_taxi');
    expect(parseAutonomyRequest('wahan 20 minute ruko', TOWN.buildings)).toMatchObject({ kind: 'wait_minutes', waitMinutes: 20 });
    expect(parseAutonomyRequest('kaam par wapas jao', TOWN.buildings)?.kind).toBe('return_to_work');
    expect(parseAutonomyRequest('aaj mausam kaisa hai', TOWN.buildings)).toBeUndefined();
  });

  it('sanitises AI structured intent and rejects junk', () => {
    expect(sanitiseIntent({ kind: 'go_to_place_and_wait', placeText: 'Sharma House', waitMinutes: 9999 }, TOWN.buildings))
      .toMatchObject({ kind: 'go_to_place_and_wait', buildingId: 'home_police', waitMinutes: 480 });
    expect(sanitiseIntent({ kind: 'teleport' }, TOWN.buildings)).toBeUndefined();
  });

  it('high-trust NPC physically goes to Sharma House and waits there', () => {
    const { sim, player, npc } = setup();
    const reply = sim.applyAI(player.id, npc.id, { reply: 'Theek hai, nikal raha hoon.' }, 'nearby',
      "walk to Sharma House and stand there, I'll meet you there");
    expect(reply).toContain('Sharma House');
    expect(npc.autonomy).toMatchObject({ kind: 'go_to_place_and_wait', buildingId: 'home_police', phase: 'travel', requestedBy: player.id });
    // Simulate arrival: NPC reaches the house interior, then waits in place.
    const spawn = building('home_police')!.interior.spawn;
    Object.assign(npc, { zone: 'home_police', x: spawn.x, y: spawn.y });
    (sim as any).think(npc);
    expect(npc.autonomy?.phase).toBe('waiting');
    expect(npc.activity).toContain('Waiting at Sharma House');
    expect(sim.notices.some(n => n.text.includes('pahunch gaya'))).toBe(true);
    // Player arrives -> met, autonomy clears, routine resumes.
    Object.assign(player, { zone: 'home_police', x: spawn.x + 1, y: spawn.y });
    sim.state.minutes += 3;
    (sim as any).think(npc);
    expect(npc.autonomy).toBeUndefined();
  });

  it('low-trust NPC refuses the same unusual request', () => {
    const { sim, player, npc } = setup(1140, 30);
    const reply = sim.applyAI(player.id, npc.id, { reply: 'Hmm.' }, 'nearby',
      'walk to Sharma House and stand there');
    expect(reply).toContain('bharosa');
    expect(npc.autonomy).toBeUndefined();
  });

  it('AI structured intent executes even when phrasing is novel', () => {
    const { sim, player, npc } = setup();
    const reply = sim.applyAI(player.id, npc.id,
      { reply: 'Done, wahan milta hoon.', intent: { kind: 'meet_at', buildingId: 'cafe', waitMinutes: 60 } },
      'phone', 'that place with chai, you know the one');
    expect(reply).toContain('Aangan');
    expect(npc.autonomy).toMatchObject({ kind: 'meet_at', buildingId: 'cafe' });
  });

  it('AI refusal is respected — parser does not override the NPC', () => {
    const { sim, player, npc } = setup();
    sim.applyAI(player.id, npc.id,
      { reply: 'Nahi, aaj nahi ho payega.', intent: { kind: 'refuse' } },
      'nearby', 'walk to Sharma House and stand there');
    expect(npc.autonomy).toBeUndefined();
  });

  it('wait timeout ends the plan and resumes routine', () => {
    const { sim, player, npc } = setup();
    sim.applyAI(player.id, npc.id, { reply: 'Rukta hoon.' }, 'nearby', 'yahan 10 minute ruko');
    expect(npc.autonomy?.phase).toBe('waiting');
    sim.state.minutes += 11;
    Object.assign(player, { zone: 'town', x: 1, y: 1 });
    (sim as any).think(npc);
    expect(npc.autonomy).toBeUndefined();
  });

  it('context gives the AI places, money, vehicle, schedule and trust gates', () => {
    const { sim, player, npc } = setup();
    const ctx = sim.getContext(player.id, npc.id) as any;
    expect(ctx.places.some((p: any) => p.name === 'Sharma House')).toBe(true);
    expect(ctx.autonomy.trust).toBe(90);
    expect(ctx.autonomy.requiredTrust.go_to_place_and_wait).toBe(65);
    expect(ctx.autonomy.npcMoney.cash).toBeGreaterThanOrEqual(0);
    expect(ctx.autonomy.actions).toContain('call_taxi');
  });
});
