import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { createMatch, ensureProfile, updateProfile } from '../shared/dating';
import { datingHtml, datingUiState, handleDatingAction, stageMeterHtml } from '../client/dating-ui';
import type { Actor, WorldState } from '../shared/types';

function setup() {
  const sim = new Simulation();
  sim.addPlayer('p1', 'Aviral', 'male');
  const state = sim.state;
  const player = state.players.p1;
  updateProfile(state, player, { bio: 'Chai aur Rajwada walks.', interests: ['Chai', 'Poha-jalebi'], lookingFor: 'vibe', preference: 'everyone' });
  return { sim, state, player };
}

function pickNpc(state: WorldState, player: Actor): Actor {
  const landlordId = (player as any).rental?.landlordId;
  const npc = Object.values(state.npcs).find(n =>
    n.gender === 'female' && (n.age ?? 0) >= 18 && n.id !== landlordId && !n.marriedTo)!;
  expect(npc).toBeTruthy();
  for (const rel of Object.values(npc.relationships)) if (rel.status === 'dating' || rel.status === 'married') rel.status = 'acquaintance';
  delete npc.marriedTo;
  npc.jailUntil = 0; npc.hospitalUntil = 0;
  return npc;
}

beforeEach(() => {
  Object.assign(datingUiState, {
    tab: 'discover', searchQuery: '', searchFilter: 'all', matchId: '',
    meetupOpen: false, callOpen: false, giftOpen: false, promptIndex: {}, confirmBlockId: '',
  });
});

describe('DilSe flagship redesign', () => {
  it('renders a swipe deck with peek cards, stamps and labelled rewind/pass/super/like actions in order', () => {
    const { state, player } = setup();
    const html = datingHtml(state, player);
    expect(html).toContain('dilse-deck-stack');
    expect(html).toContain('dilse-stamp-like');
    expect(html).toContain('dilse-stamp-nope');
    expect(html).toContain('SUPER LIKE');
    const order = ['data-action="dating-rewind"', 'data-kind="pass"', 'data-kind="super"', 'data-kind="like"']
      .map(hook => html.indexOf(hook));
    expect(order.every(i => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const label of ['>Rewind<', '>Pass<', '>Super Like<', '>Like<']) expect(html).toContain(label);
    // safety + prompt hooks preserved on the card
    expect(html).toContain('data-action="dating-block"');
    expect(html).toContain('data-action="dating-report"');
    expect(html).toContain('data-action="dating-prompt"');
  });

  it('escapes profile text instead of injecting markup', () => {
    const { state, player } = setup();
    const npc = pickNpc(state, player);
    const profile = ensureProfile(state, npc);
    profile.bio = '<script>alert(1)</script>';
    datingUiState.tab = 'search';
    datingUiState.searchQuery = npc.name.split(' ')[0];
    const html = datingHtml(state, player);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    // search form + filters preserved
    expect(html).toContain('data-form="dating-search"');
    expect(html).toContain('data-action="dating-filter"');
  });

  it('stage meter shows percent, all five stages and the next-step requirement', () => {
    const { state, player } = setup();
    const npc = pickNpc(state, player);
    const match = createMatch(state, player.id, npc.id);
    match.stage = 'crush'; match.meetupsDone = 1;
    const meter = stageMeterHtml(match);
    expect(meter).toContain('role="progressbar"');
    expect(meter).toContain('aria-valuenow="50"');
    for (const label of ['Matched', 'Talking', 'Crush', 'Dating', 'Partner']) expect(meter).toContain(label);
    expect(meter).toContain('Dating ke liye 1 aur meetup');
    match.stage = 'partner'; match.meetupsDone = 3;
    expect(stageMeterHtml(match)).toContain('aria-valuenow="100"');
  });

  it('chat keeps every hook: typing, meetup menu, number/photo/insta, date spots, gift, call, block/report/unmatch', () => {
    const { state, player } = setup();
    const npc = pickNpc(state, player);
    const match = createMatch(state, player.id, npc.id);
    match.stage = 'partner'; match.meetupsDone = 3;
    match.messages.push({
      id: 'm1', matchId: match.id, fromId: npc.id, text: 'Namaste!', at: state.minutes,
      seenBy: [npc.id], status: 'seen', aiPending: true, pendingSince: Date.now() - 60_000,
    } as any);
    datingUiState.matchId = match.id;
    datingUiState.meetupOpen = true;
    datingUiState.giftOpen = true;
    player.inventory = { ...(player.inventory || {}), chai: 2 };
    const html = datingHtml(state, player);
    // stage meter + proposal/ring panel
    expect(html).toContain('dilse-stage-meter');
    expect(html).toContain('data-action="dating-propose-marriage"');
    expect(html).toContain('₹2,500');
    // date-spot chips use the existing propose-date hook
    expect(html).toContain('dilse-date-spots');
    expect(html).toContain('data-action="dating-propose-date"');
    expect(html).toContain('data-venue="rajwada"');
    // meetup menu + gift drawer
    expect(html).toContain('data-action="dating-chat-proposal"');
    expect(html).toContain('data-action="dating-gift-toggle"');
    // ask hooks (no number yet) + safety hooks
    for (const hook of ['dating-ask-number', 'dating-ask-insta', 'dating-ask-photo', 'dating-unmatch', 'dating-block', 'dating-report', 'dating-meetup-toggle', 'dating-close-chat'])
      expect(html).toContain(`data-action="${hook}"`);
    // composer draft is keyed per match so 900ms rerenders restore it
    expect(html).toContain('data-form="dating-chat"');
    expect(html).toContain(`data-recipient="${match.id}"`);
    // typing bubble hook
    expect(html).toContain('dilse-typing');
    // module UI state survives a rerender (same markup state, drawers stay open)
    const again = datingHtml(state, player);
    expect(again).toContain('data-action="dating-chat-proposal"');
    expect(datingUiState.meetupOpen).toBe(true);
    expect(datingUiState.giftOpen).toBe(true);
  });

  it('gift and proposal actions send the real sim commands', () => {
    const { state, player } = setup();
    const npc = pickNpc(state, player);
    const sent: any[] = [];
    const ctx = {
      state, player, send: (cmd: any) => sent.push(cmd),
      toast: () => {}, rerender: () => {}, waypoint: () => {},
    };
    handleDatingAction('dating-give-gift', { id: npc.id, item: 'chai' } as DOMStringMap, ctx);
    handleDatingAction('dating-propose-marriage', { id: npc.id } as DOMStringMap, ctx);
    handleDatingAction('dating-swipe', { id: npc.id, kind: 'super' } as DOMStringMap, ctx);
    handleDatingAction('dating-rewind', {} as DOMStringMap, ctx);
    expect(sent).toEqual([
      { type: 'giveGift', targetId: npc.id, item: 'chai', quantity: 1, via: 'phone' },
      { type: 'proposeMarriage', targetId: npc.id, venueId: 'rajwada' },
      { type: 'datingSwipe', targetId: npc.id, kind: 'super' },
      { type: 'datingRewind' },
    ]);
  });

  it('matches list shows carousel, stage tags and mini meter', () => {
    const { state, player } = setup();
    const npc = pickNpc(state, player);
    const match = createMatch(state, player.id, npc.id);
    match.stage = 'dating';
    datingUiState.tab = 'matches';
    const html = datingHtml(state, player);
    expect(html).toContain('New matches');
    expect(html).toContain('Messages');
    expect(html).toContain('dilse-mini-meter');
    expect(html).toContain('width:75%');
    expect(html).toContain(`data-action="dating-open-chat" data-id="${match.id}"`);
  });
});
