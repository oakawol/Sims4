import { describe, expect, it } from 'vitest';
import { counterServiceApp } from '../client/phone-apps';
import { counterHint, isShopCounterZone, SHOP_COUNTER_ZONES } from '../shared/counter-hint';
import { ensureElection } from '../shared/elections';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';

function simAtCounter(zone: string, day = 0, minute = 600) {
  const sim = new Simulation();
  sim.state.minutes = day * 1440 + minute;
  sim.state.speed = 1;
  const props = sim.state.furniture[zone] || building(zone)!.interior.props;
  // Election Bhavan redesign: presiding officer desk + voting booths, no counter.
  const counter = (props.find(p => p.kind === 'counter')
    || props.find(p => p.kind === 'officer_desk')
    || props.find(p => p.kind === 'voting_booth'))!;
  sim.state.players.p1 = {
    ...sim.state.npcs.rahul, id: 'p1', online: true, zone,
    x: counter.x + 1, y: counter.y + (counter.h || 1) + 0.7,
  } as any;
  sim.state.hostId = 'p1';
  return { sim, counter };
}

describe('counter hint routing', () => {
  it('Election Bhavan officer desk / booth never says Shops', () => {
    const { sim, counter } = simAtCounter('election_bhavan');
    ensureElection(sim.state);
    const hint = sim.command('p1', { type: 'interact', propId: counter.id });
    expect(hint).not.toMatch(/Shops|buy from this counter/);
    expect(hint).toMatch(/Election|Mayor|candidate/i);
    // Voter-list shelf is election records, not shop stock either.
    expect(counterHint('election_bhavan', 'shelf', 'Voter list records', sim.state))
      .not.toMatch(/Shops/);
    expect(counterServiceApp('election_bhavan', 'counter', SHOP_COUNTER_ZONES)).toBeUndefined();
    for (const [kind, name] of [['officer_desk', 'Presiding officer desk'], ['voting_booth', 'Voting booth 1'], ['evm', 'EVM 1'], ['ballot_box', 'Ballot box']] as const) {
      const electionHint = counterHint('election_bhavan', kind, name, sim.state);
      expect(electionHint, kind).not.toMatch(/Shops|WorkPlace/);
      expect(electionHint, kind).toMatch(/Election|Mayor|Polls|vote/i);
    }
  });

  it('election hint follows the phase: campaign, polling, counting', () => {
    const campaign = simAtCounter('election_bhavan', 11).sim;
    expect(counterHint('election_bhavan', 'officer_desk', 'Presiding officer desk', campaign.state))
      .toMatch(/campaign.*Rakesh Malviya.*Meera Chauhan|Rakesh Malviya.*Meera Chauhan/i);
    const polling = simAtCounter('election_bhavan', 14, 600).sim;
    expect(counterHint('election_bhavan', 'voting_booth', 'Voting booth 1', polling.state))
      .toMatch(/Polling day.*vote/i);
    const counting = simAtCounter('election_bhavan', 14, 1140).sim;
    expect(counterHint('election_bhavan', 'officer_desk', 'Presiding officer desk', counting.state))
      .toMatch(/Counting/);
  });

  it('real shop counters still get the Shops hint', () => {
    for (const zone of ['grocer', 'pharmacy', 'gunshop', 'tailor', 'cafe', 'poha']) {
      expect(isShopCounterZone(zone)).toBe(true);
      expect(counterHint(zone, 'counter')).toMatch(/Open Shops in your phone/);
      expect(counterServiceApp(zone, 'counter', SHOP_COUNTER_ZONES)).toBe('shops');
    }
    const { sim, counter } = simAtCounter('grocer');
    expect(sim.command('p1', { type: 'interact', propId: counter.id }))
      .toMatch(/Open Shops in your phone to buy from this counter/);
  });

  it('bank counter is banking, never shops', () => {
    const { sim, counter } = simAtCounter('bank');
    const hint = sim.command('p1', { type: 'interact', propId: counter.id });
    expect(hint).toMatch(/Banking/);
    expect(hint).not.toMatch(/Shops/);
    expect(counterServiceApp('bank', 'counter', SHOP_COUNTER_ZONES)).toBe('bank');
  });

  it('non-shop service counters get their own hint, never Shops', () => {
    const cases: Record<string, RegExp> = {
      police: /Police/,
      hospital: /Hospital|treatment/i,
      petrol: /Petrol Pump|fill petrol/i,
      garage: /Patel Motors|repair/i,
      community_aid: /Community Aid/,
      mandir: /Mandir|aarti/i,
      masjid: /Masjid|namaz/i,
      office: /WorkPlace/,
      firestation: /Fire Station|fire brigade/i,
      utility: /Electric|Bills/,
      bar: /Nightlife/,
      rajwada: /Rajwada/,
    };
    for (const [zone, pattern] of Object.entries(cases)) {
      const hint = counterHint(zone, 'counter');
      expect(hint, zone).toMatch(pattern);
      expect(hint, zone).not.toMatch(/Open Shops/);
      expect(counterServiceApp(zone, 'counter', SHOP_COUNTER_ZONES), zone).toBeUndefined();
    }
    // Hospital stocks medicine but is not a shop counter.
    expect(isShopCounterZone('hospital')).toBe(false);
  });
});
