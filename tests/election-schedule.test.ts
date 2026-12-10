import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  ELECTION_INTERVAL_DAYS, displayDay, electionAppData, electionPhaseAt,
  electionScheduleText, ensureElection, isPollingDay, nextPollingDay,
} from '../shared/elections';
import { counterHint, votingPrompt } from '../shared/counter-hint';
import { electionAppHtml } from '../client/election-app';

function simAt(day: number, minute = 600) {
  const sim = new Simulation();
  sim.state.minutes = day * 1440 + minute;
  sim.state.players.p1 = { ...sim.state.npcs.rahul, id: 'p1', online: true, zone: 'town', x: 10, y: 27 } as any;
  sim.state.hostId = 'p1';
  return sim;
}

describe('election schedule har 15 din (Day 15, 30, 45, 60)', () => {
  it('polling grid is exactly Day 15/30/45/60 as shown to players', () => {
    expect(ELECTION_INTERVAL_DAYS).toBe(15);
    expect([14, 29, 44, 59].map(displayDay)).toEqual([15, 30, 45, 60]);
    for (const d of [14, 29, 44, 59, 74]) expect(isPollingDay(d)).toBe(true);
    for (const d of [0, 13, 15, 28, 30, 43, 45]) expect(isPollingDay(d)).toBe(false);
    expect(nextPollingDay(0)).toBe(14);
    expect(nextPollingDay(14)).toBe(14);
    expect(nextPollingDay(15)).toBe(29);
    expect(nextPollingDay(29, true)).toBe(44);
    expect(nextPollingDay(44, true)).toBe(59);
    expect(electionScheduleText(29)).toBe('Agla polling day: Day 30 (har 15 din me — Day 30, 45, 60...)');
  });

  it('fresh state and phases follow the grid, campaign 3 days before', () => {
    const freshAt = (day: number, minute = 600) => {
      const sim = simAt(day, minute); delete (sim.state as any).election; return sim;
    };
    expect(ensureElection(freshAt(0).state).electionDay).toBe(14); // Day 15
    expect(ensureElection(freshAt(20).state).electionDay).toBe(29); // Day 30
    expect(electionPhaseAt(freshAt(25).state)).toBe('term');
    expect(electionPhaseAt(freshAt(26).state)).toBe('campaign'); // Day 27-29 campaign
    expect(electionPhaseAt(freshAt(29, 600).state)).toBe('polling'); // Day 30
    expect(electionPhaseAt(freshAt(29, 1140).state)).toBe('counting');
    expect(electionPhaseAt(freshAt(44, 600).state)).toBe('polling'); // Day 45
  });

  it('result on Day 30 schedules Day 45, announcement next morning', () => {
    const sim = simAt(29, 1140);
    const e = ensureElection(sim.state);
    e.electionDay = 29;
    e.eligibleNpcIds = []; e.votes = { bjp: 40, congress: 10 };
    e.votedBy = Array.from({ length: 50 }, (_, i) => `v${i}`);
    sim.state.minutes = 29 * 1440 + 1199;
    sim.tick(2);
    expect(e.lastResult?.day).toBe(29);
    expect(e.electionDay).toBe(44); // Day 45
    expect(e.pendingAnnouncement?.day).toBe(29);
    sim.state.minutes = 30 * 1440 + 500; // Day 31 morning
    sim.tick(1);
    const news = sim.state.news.find(n => n.title.includes('wins Mayor election'));
    expect(news?.body).toContain('Agla polling day: Day 45 (har 15 din me');
  });

  it('old 14-day-cycle save migrates to the grid, preserving mayor/votes/term', () => {
    const sim = simAt(20); // Day 21, old cycle had polling internal 28 (Day 29)
    const e = ensureElection(sim.state);
    e.electionDay = 28; e.term = 3; e.mayorParty = 'congress';
    e.votes = { bjp: 5, congress: 7 }; e.votedBy = ['a', 'b'];
    const migrated = ensureElection(sim.state);
    expect(migrated.electionDay).toBe(29); // Day 30
    expect(migrated.term).toBe(3);
    expect(migrated.mayorParty).toBe('congress');
    expect(migrated.votes).toEqual({ bjp: 5, congress: 7 });
    expect(migrated.votedBy).toEqual(['a', 'b']);
    // A past polling day is not skipped: tick settles it, then Day 45.
    const sim2 = simAt(30, 600);
    const e2 = ensureElection(sim2.state);
    e2.electionDay = 28; e2.eligibleNpcIds = [];
    expect(ensureElection(sim2.state).electionDay).toBe(28);
    sim2.tick(1);
    expect(e2.electionDay).toBe(44);
  });

  it('booth, counter hint and phone app wording shows next day dynamically', () => {
    // Day 21, next polling Day 30 — never implies only Day 15.
    const prompt = votingPrompt({
      minutes: 20 * 1440 + 600, election: { electionDay: 29, votedBy: [] },
      playerId: 'p1', zone: 'election_bhavan', nearBooth: true,
    })!;
    expect(prompt.text).toContain('Agla polling day: Day 30 (har 15 din me — Day 30, 45, 60...)');
    const sim = simAt(20);
    ensureElection(sim.state).electionDay = 29;
    expect(counterHint('election_bhavan', 'voting_booth', 'Voting booth 2', sim.state, 'p1'))
      .toContain('Agla polling day: Day 30 (har 15 din me');
    const data = electionAppData(sim.state, 'p1');
    expect(data.pollingDisplayDay).toBe(30);
    expect(data.scheduleText).toContain('Day 30, 45, 60');
    const html = electionAppHtml(sim.state, { id: 'p1' });
    expect(html).toContain('Agla polling day: Day 30 (har 15 din me — Day 30, 45, 60...)');
    expect(html).toContain('Election har 15 din me hota hai — Day 15, 30, 45, 60');
    expect(html).not.toContain('Har 2 hafte');
    // Interacting with the booth itself (the screenshot notification).
    const booth = sim.state.furniture.election_bhavan.find(p => p.kind === 'voting_booth')!;
    Object.assign(sim.state.players.p1, { zone: 'election_bhavan', x: booth.x + 1, y: booth.y + (booth.h || 1) + 0.8 });
    const msg = sim.command('p1', { type: 'interact', propId: booth.id }) as string;
    expect(msg).toContain('Agla polling day: Day 30 (har 15 din me — Day 30, 45, 60...)');
    expect(msg).not.toMatch(/\(day 15,/);
  });
});
