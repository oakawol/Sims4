import { describe, expect, it } from 'vitest';
import { electionAppHtml, electionCountdown } from '../client/election-app';
import { counterHint, isVotingBoothProp, nearVotingBooth, votingPrompt } from '../shared/counter-hint';

const election = (over: Record<string, unknown> = {}) => ({
  electionDay: 14, phase: 'polling', votedBy: [] as string[],
  votedActorIds: {} as Record<string, string>, ...over,
});
const at = (day: number, minute: number, over: Record<string, unknown> = {}, nearBooth = true) =>
  votingPrompt({ minutes: day * 1440 + minute, election: election(over), playerId: 'p1', zone: 'election_bhavan', nearBooth });

describe('voting HUD prompt', () => {
  it('polling day at a booth offers BJP on 1 and Congress on 2', () => {
    for (const minute of [480, 600, 1079]) {
      const prompt = at(14, minute)!;
      expect(prompt.canVote).toBe(true);
      expect(prompt.text).toBe('Press [1] to vote for BJP | Press [2] to vote for Congress');
      expect(prompt.text).not.toMatch(/WorkPlace|Shops/);
    }
  });

  it('outside polling hours it says when polls open, with day and time', () => {
    for (const [day, minute] of [[13, 600], [14, 479]] as const) {
      const prompt = at(day, minute)!;
      expect(prompt.canVote).toBe(false);
      expect(prompt.text).toContain('Agla polling day: Day 15');
      expect(prompt.text).toContain('har 15 din me — Day 15, 30, 45');
      expect(prompt.text).toContain('8:00 AM–6:00 PM');
    }
    expect(at(14, 1080)!.text).toMatch(/Polls are closed · Counting/);
  });

  it('already voted (votedActorIds or legacy votedBy) shows recorded status', () => {
    const byMap = at(14, 600, { votedActorIds: { p1: 'congress' }, votedBy: ['p1'] })!;
    expect(byMap).toMatchObject({ status: 'voted', canVote: false, votedParty: 'congress' });
    expect(byMap.text).toBe('Vote recorded · Results tomorrow morning');
    const legacy = at(14, 600, { votedBy: ['p1'], votedActorIds: undefined })!;
    expect(legacy.text).toBe('Vote recorded · Results tomorrow morning');
    expect(at(14, 1140, { votedActorIds: { p1: 'bjp' } })!.text).toMatch(/Counting under way/);
  });

  it('inside the bhavan but away from a booth it guides to the booth; outside it is silent', () => {
    expect(at(14, 600, {}, false)!.text).toMatch(/walk to a voting booth/);
    expect(at(14, 600, {}, false)!.canVote).toBe(false);
    expect(votingPrompt({ minutes: 14 * 1440 + 600, election: election(), playerId: 'p1', zone: 'office', nearBooth: true })).toBeNull();
    expect(votingPrompt({ minutes: 0, election: null, playerId: 'p1', zone: 'town', nearBooth: false })).toBeNull();
  });

  it('recognises booth props by kind or desk name, and only nearby ones', () => {
    expect(isVotingBoothProp({ kind: 'voting_booth', name: 'Booth' } as any)).toBe(true);
    expect(isVotingBoothProp({ kind: 'desk', name: 'Voting booth 2' } as any)).toBe(true);
    expect(isVotingBoothProp({ kind: 'desk', name: 'Orders and dispatch' } as any)).toBe(false);
    const props = [{ id: 'b1', kind: 'voting_booth', name: 'Voting booth 1', x: 3, y: 5, w: 2, h: 1 }] as any[];
    expect(nearVotingBooth({ x: 4, y: 6.8 }, props)).toBe(true);
    expect(nearVotingBooth({ x: 4, y: 10 }, props)).toBe(false);
    expect(nearVotingBooth(undefined, props)).toBe(false);
  });

  it('booth/counter hint in Election Bhavan is never Shops or WorkPlace', () => {
    const state: any = {
      minutes: 14 * 1440 + 600,
      election: {
        electionDay: 14, mayorParty: 'bjp', votedBy: [], votedActorIds: {},
        candidates: { bjp: { name: 'Rakesh Malviya' }, congress: { name: 'Meera Chauhan' } },
      },
      npcs: {},
    };
    for (const [kind, name] of [['voting_booth', 'Voting booth 1'], ['desk', 'Voting booth 2'], ['counter', 'Ballot paper counter']] as const) {
      const hint = counterHint('election_bhavan', kind, name, state, 'p1');
      expect(hint).not.toMatch(/Shops|WorkPlace/);
      expect(hint).toMatch(/Press \[1\] to vote for BJP.*Press \[2\] to vote for Congress/);
    }
    state.election.votedActorIds = { p1: 'bjp' };
    expect(counterHint('election_bhavan', 'voting_booth', 'Voting booth 1', state, 'p1'))
      .toBe('Vote recorded · Results tomorrow morning');
  });
});

describe('election phone app', () => {
  const state = (over: Record<string, unknown> = {}) => ({
    minutes: 14 * 1440 + 600, npcs: {}, players: {}, news: [
      { id: 'n1', title: 'Polling day: Mayor election', body: 'Queues at Election Bhavan.', at: 14 * 1440 + 500 },
      { id: 'n2', title: 'Weather', body: 'Sunny.', at: 14 * 1440 + 500 },
    ],
    election: {
      term: 2, mayorParty: 'bjp', mayorId: 'civic_mayor', electionDay: 14, phase: 'polling',
      candidates: {
        bjp: { party: 'bjp', name: 'Rakesh Malviya', policy: { salaryTaxRate: 0.04, businessTaxRate: 0.25, petrolMultiplier: 0.95, foodMultiplier: 1, slogan: 'Kam tax!' } },
        congress: { party: 'congress', name: 'Meera Chauhan', policy: { salaryTaxRate: 0.07, businessTaxRate: 0.38, petrolMultiplier: 1.2, foodMultiplier: 0.85, slogan: 'Sasta khana!' } },
        aap: { party: 'aap', name: 'Extra Party', policy: {} },
      },
      votes: { bjp: 30, congress: 25 }, votedBy: ['p1', 'a', 'b'],
      votedActorIds: { p1: 'congress', a: 'bjp', b: 'bjp' }, eligibleVoters: 101,
      policeDeployedIds: ['cop1', 'cop2'], incidents: [], manifestoSource: 'authored',
      securityGuardIds: ['g1', 'g2', 'g3', 'g4'],
      lastResult: { day: 0, winner: 'bjp', votes: { bjp: 55, congress: 40 }, turnout: 95 },
      ...over,
    },
  });

  it('shows only BJP/Congress, mayor, rates, voted party, turnout, result, news, security', () => {
    const html = electionAppHtml(state(), { id: 'p1' });
    expect(html).toContain('Rakesh Malviya · BJP (Mayor)');
    expect(html).toContain('Meera Chauhan · Congress');
    expect(html).not.toContain('Extra Party');
    expect(html).toContain('Salary tax 4%');
    expect(html).toContain('Vote recorded for Congress · Results tomorrow morning');
    expect(html).toContain('Turnout 3/101');
    expect(html).toContain('BJP won 55–40');
    expect(html).toContain('Polling day: Mayor election');
    expect(html).not.toContain('Weather');
    expect(html).toContain('Z+ security · 4 guards at Mayor House');
    expect(html).not.toContain('data-action="vote-party"'); // already voted
  });

  it('offers vote-party buttons for both parties before voting on polling day', () => {
    const html = electionAppHtml(state({ votedBy: [], votedActorIds: {} }), { id: 'p1' });
    expect(html).toContain('data-action="vote-party" data-party="bjp"');
    expect(html).toContain('data-action="vote-party" data-party="congress"');
    expect(html).toContain('Press [1] for BJP, Press [2] for Congress');
  });
});

describe('election dashboard redesign', () => {
  it('countdown covers term, campaign, polling and counting', () => {
    expect(electionCountdown(0, 14).label).toContain('Polling me');
    expect(electionCountdown(12 * 1440, 14).phase).toBe('campaign');
    expect(electionCountdown(14 * 1440 + 600, 14).label).toContain('Polling chal rahi hai');
    expect(electionCountdown(14 * 1440 + 1140, 14).label).toContain('Counting');
  });
  it('renders incumbent hero, countdown and policy compare with better marks', () => {
    const html = electionAppHtml({
      minutes: 10 * 1440, npcs: {}, players: {}, news: [],
      election: { term: 2, mayorParty: 'bjp', mayorId: 'civic_mayor', electionDay: 14, phase: 'term',
        candidates: {
          bjp: { name: 'Rakesh Malviya', policy: { salaryTaxRate: .04, businessTaxRate: .25, petrolMultiplier: .95, foodMultiplier: 1 } },
          congress: { name: 'Meera Chauhan', policy: { salaryTaxRate: .07, businessTaxRate: .38, petrolMultiplier: 1.2, foodMultiplier: .85 } },
        }, votedBy: [], votedActorIds: {}, incidents: [] },
    }, { id: 'p1' });
    expect(html).toContain('Incumbent Mayor');
    expect(html).toContain('Polling me');
    expect(html).toContain('Policy Compare');
    expect(html).toContain('election-better');
    expect(html).toContain('data-action="waypoint" data-id="election_bhavan"');
  });
});
