import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  FESTIVALS, festivalForDay, festivalThink, nextFestival, tickFestivals, townEventForDay,
} from '../shared/town-life';

const news: { title: string; body: string }[] = [];
const hooks = { news: (title: string, body: string) => news.push({ title, body }) };

function stateAt(day: number, minute: number) {
  const sim = new Simulation();
  sim.state.minutes = day * 1440 + minute;
  return sim.state;
}

describe('dynamic Indian festivals', () => {
  it('rotates all five festivals on a 28-day calendar', () => {
    expect(festivalForDay(5)?.kind).toBe('rangpanchami');
    expect(festivalForDay(9)?.kind).toBe('garba');
    expect(festivalForDay(12)?.kind).toBe('diwali');
    expect(festivalForDay(19)?.kind).toBe('makar_sankranti');
    expect(festivalForDay(26)?.kind).toBe('anant_chaudas');
    expect(festivalForDay(33)?.kind).toBe('rangpanchami');
    expect(festivalForDay(6)).toBeNull();
    expect(FESTIVALS).toHaveLength(5);
    expect(nextFestival(5)).toMatchObject({ inDays: 4 });
    expect(townEventForDay(12)).toMatchObject({ name: 'Diwali', festival: 'diwali' });
  });

  it('Rangpanchami announces, posts to IndoreGram, tints and boosts participants', () => {
    news.length = 0;
    const state = stateAt(5, 600);
    const player = Object.values(state.players)[0];
    if (player) { player.zone = 'town'; player.x = 59; player.y = 20; delete player.festival; }
    const fest = tickFestivals(state, hooks);
    expect(fest?.active).toBe(true);
    expect(fest!.participants.length).toBeGreaterThan(0);
    expect(fest!.participants.length).toBeLessThanOrEqual(24);
    expect(news[0].title).toContain('Rangpanchami');
    const tinted = fest!.participants.map(id => state.npcs[id]).filter(n => n.festival?.tint);
    expect(tinted.length).toBe(fest!.participants.length);
    if (player) expect(player.festival?.tint).toBeTruthy();
    expect(state.indoreGram?.posts.some(p => p.caption.includes('Rangpanchami'))).toBe(true);
    // Idempotent: no duplicate announcement or posts.
    const posts = state.indoreGram!.posts.length;
    tickFestivals(state, hooks);
    expect(news).toHaveLength(1);
    expect(state.indoreGram!.posts.length).toBe(posts);
  });

  it('Diwali gives jalebi/ladoo sweets at sarafa and cafe', () => {
    const state = stateAt(12, 1140);
    const npc = Object.values(state.npcs)[0];
    npc.zone = 'sarafa'; npc.inventory = {};
    const fest = tickFestivals(state, hooks);
    expect(fest?.kind).toBe('diwali');
    expect(npc.inventory.jalebi).toBe(1);
    expect(npc.inventory.ladoo).toBe(1);
  });

  it('Anant Chaudas jhanki moves Rajwada to Sarafa with police patrol count', () => {
    const early = stateAt(26, 1200);
    const a = tickFestivals(early, hooks);
    const late = stateAt(26, 1380);
    const b = tickFestivals(late, hooks);
    expect(a?.procession).toBeTruthy();
    expect(b!.procession!.x).toBeGreaterThan(a!.procession!.x);
    expect(b!.procession!.progress).toBeGreaterThan(a!.procession!.progress);
    expect(typeof b!.policePatrols).toBe('number');
  });

  it('festivalThink gathers off-shift participants, never on-shift NPCs', () => {
    const state = stateAt(19, 700);
    tickFestivals(state, hooks);
    const participant = state.townLife.festival.participants
      .map((id: string) => state.npcs[id]).find(Boolean);
    expect(participant).toBeTruthy();
    participant.zone = 'town'; participant.x = 10; participant.y = 90;
    const goals: string[] = [];
    const goal = (_a: any, zone: string, _p: any, activity: string) => goals.push(zone + ':' + activity);
    expect(festivalThink(state, participant, goal, false)).toBe(true);
    expect(goals[0]).toContain('Makar Sankranti');
    expect(festivalThink(state, participant, goal, true)).toBe(false);
  });

  it('no festival on ordinary days and stale state clears', () => {
    const state = stateAt(6, 600);
    state.townLife ??= {};
    state.townLife.festival = { kind: 'rangpanchami', name: 'x', day: 5, active: true, participants: [] };
    expect(tickFestivals(state, hooks)).toBeNull();
    expect(state.townLife.festival).toBeUndefined();
  });
});
