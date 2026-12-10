import { displayDay, electionPhaseAt, electionScheduleText, PARTY_LABEL, type Party } from './elections';
import { SHOP_LOCATIONS } from './restaurant';
import type { Prop, WorldState } from './types';
import { building } from './world';

/**
 * Zones whose counter/shelf really sells through the phone Shops app.
 * Derived from SHOP_LOCATIONS (cafe, grocer, pharmacy, gunshop), plus the
 * tailor (clothing) and poha craft market (food pickup). Hospital is
 * deliberately excluded: medicine is stocked there, but its counter is
 * reception/treatment, not a shop. Every building carries stock/cash, so
 * stock alone must never mark a counter as a shop — that is how the
 * Election Bhavan ballot counter ended up telling players to open Shops.
 */
export const SHOP_COUNTER_ZONES: ReadonlySet<string> = new Set([
  ...Object.values(SHOP_LOCATIONS).flat().filter(zone => zone !== 'hospital'),
  'tailor',
  'poha',
]);

export const isShopCounterZone = (zone: string | undefined): boolean =>
  !!zone && SHOP_COUNTER_ZONES.has(zone);


export type VotingParty = Party;
export interface VotingPrompt {
  status: 'vote' | 'voted' | 'guide' | 'closed' | 'counting';
  text: string;
  canVote: boolean;
  votedParty?: VotingParty;
  nearBooth: boolean;
}

/** A voting booth prop, however the world builder named/kinded it. */
export const isVotingBoothProp = (prop: Pick<Prop, 'kind' | 'name'> | undefined): boolean =>
  !!prop && (prop.kind === 'voting_booth' || (prop.kind === 'desk' && /^Voting booth\b/i.test(prop.name || '')));

/** Same reach as scene prop interaction (< 1.5 tiles from the prop rect). */
export function nearVotingBooth(
  player: { x: number; y: number } | undefined,
  props: readonly Prop[] | undefined,
): boolean {
  if (!player || !props) return false;
  return props.some(prop => isVotingBoothProp(prop)
    && Math.hypot(
      Math.max(prop.x - player.x, 0, player.x - prop.x - (prop.w || 1)),
      Math.max(prop.y - player.y, 0, player.y - prop.y - (prop.h || 1)),
    ) < 1.5);
}

const isParty = (v: unknown): v is VotingParty => v === 'bjp' || v === 'congress';

/**
 * Pure voting HUD prompt for inside Election Bhavan. Returns null outside
 * it, so the HUD never replaces prompts elsewhere. Polling is electionDay
 * 08:00-18:00 (minutes 480-1080); voted state comes from the new
 * votedActorIds map, falling back to the legacy votedBy list.
 */
export function votingPrompt(input: {
  minutes: number;
  election?: {
    electionDay: number;
    phase?: string;
    votedBy?: string[];
    votedActorIds?: Record<string, string>;
  } | null;
  playerId?: string;
  zone?: string;
  nearBooth: boolean;
}): VotingPrompt | null {
  if (input.zone !== 'election_bhavan') return null;
  const e = input.election;
  const day = Math.floor(input.minutes / 1440);
  const minute = ((input.minutes % 1440) + 1440) % 1440;
  const nearBooth = input.nearBooth;
  if (!e || !Number.isFinite(e.electionDay)) {
    return { status: 'closed', canVote: false, nearBooth,
      text: 'Election har 15 din me hota hai (Day 15, 30, 45, 60...), 8:00 AM–6:00 PM at Election Bhavan. See the Election app for candidates and rates.' };
  }
  const recorded = input.playerId ? e.votedActorIds?.[input.playerId] : undefined;
  const votedParty = isParty(recorded) ? recorded : undefined;
  const voted = !!input.playerId && (votedParty !== undefined || (e.votedBy || []).includes(input.playerId));
  const polling = day === e.electionDay && minute >= 480 && minute < 1080;
  const counting = day === e.electionDay && minute >= 1080;
  if (voted) {
    return { status: counting ? 'counting' : 'voted', canVote: false, nearBooth, votedParty,
      text: counting
        ? 'Vote recorded · Counting under way — results tomorrow morning'
        : 'Vote recorded · Results tomorrow morning' };
  }
  if (!nearBooth) {
    return { status: 'guide', canVote: false, nearBooth,
      text: polling
        ? 'Polling is open — walk to a voting booth to cast your vote.'
        : counting
          ? 'Polls are closed · Counting under way — results tomorrow morning'
          : `${electionScheduleText(e.electionDay, day)}, 8:00 AM–6:00 PM — voting booths are inside Election Bhavan.` };
  }
  if (polling) {
    return { status: 'vote', canVote: true, nearBooth,
      text: 'Press [1] to vote for BJP | Press [2] to vote for Congress' };
  }
  if (counting) {
    return { status: 'counting', canVote: false, nearBooth,
      text: 'Polls are closed · Counting under way — results tomorrow morning' };
  }
  return { status: 'closed', canVote: false, nearBooth,
    text: `${electionScheduleText(e.electionDay, day)}, 8:00 AM–6:00 PM` };
}

function electionHint(state?: WorldState): string {
  if (!state?.election) {
    return 'Election Bhavan: open the Election app in your phone for candidates, rates and polling day.';
  }
  const e = state.election;
  const phase = electionPhaseAt(state);
  const day = Math.floor(state.minutes / 1440);
  const bjp = e.candidates.bjp.name, congress = e.candidates.congress.name;
  if (phase === 'polling') {
    return `Polling day today (Day ${displayDay(e.electionDay)}) at Election Bhavan (08:00–18:00), agla election Day ${displayDay(e.electionDay) + 15}: at a voting booth, Press [1] to vote for BJP (${bjp}) | Press [2] to vote for Congress (${congress}).`;
  }
  if (phase === 'counting') {
    return 'Counting is under way at Election Bhavan — results tomorrow morning. Open the Election app for turnout and the Mayor’s rates.';
  }
  if (phase === 'campaign') {
    return `Election campaign: ${bjp} (${PARTY_LABEL.bjp}) vs ${congress} (${PARTY_LABEL.congress}). ${electionScheduleText(e.electionDay, day)}. Compare tax, petrol and food rates in the Election app before polling day.`;
  }
  const days = Math.max(0, e.electionDay - day);
  return `Election Bhavan: ${e.candidates[e.mayorParty].name} (${PARTY_LABEL[e.mayorParty]}) is Mayor. ${electionScheduleText(e.electionDay, day)}, 8:00 AM–6:00 PM (${days} day${days === 1 ? '' : 's'} away) — candidates and rates are in the Election app.`;
}

/**
 * Contextual hint for interacting with a counter/shelf, routed by where
 * the player is standing. Only real shop counters mention Shops; every
 * other service counter gets its own correct hint (or its prop name).
 */
export function counterHint(
  zone: string | undefined,
  propKind: string | undefined,
  propName?: string,
  state?: WorldState,
  playerId?: string,
): string {
  // Election Bhavan first: its booth/officer desk is voting, never Shops/WorkPlace,
  // whatever kind the booth prop carries.
  if (zone === 'election_bhavan'
    && (['counter', 'shelf', 'officer_desk', 'evm', 'ballot_box', 'voter_roll', 'ink_bottle'].includes(propKind || '')
      || isVotingBoothProp({ kind: propKind || '', name: propName || '' }))) {
    const prompt = state && votingPrompt({
      minutes: state.minutes, election: state.election as any, playerId,
      zone, nearBooth: true,
    });
    if (prompt && (prompt.status === 'voted' || prompt.status === 'counting'
      || (prompt.status === 'closed' && Math.floor(state!.minutes / 1440) >= (state!.election as any)?.electionDay))) return prompt.text;
    return electionHint(state);
  }
  if (!zone || !propKind || !['counter', 'shelf'].includes(propKind)) {
    return propName ? `${propName}.` : 'Nothing to do here.';
  }
  if (isShopCounterZone(zone)) {
    return 'Open Shops in your phone to buy from this counter. Staff, opening hours and stock apply.';
  }
  switch (zone) {
    case 'bank':
      return propKind === 'counter'
        ? 'Use Banking to deposit or withdraw cash.'
        : 'Bank records and forms. Use Banking at the teller counter or ATM.';
    case 'police':
      return 'Rajwada Police Station: report a crime, check your wanted status or surrender here. The Police app has incident updates.';
    case 'hospital':
      return 'Hospital reception: treatment and medicine are handled here, not through Shops.';
    case 'petrol':
      return 'Indore Petrol Pump is open-air — drive into a forecourt lane and press E to fill petrol.';
    case 'garage':
      return 'Patel Motors service desk: vehicle repair and condition work is handled here. Check the Car app for your vehicle.';
    case 'showroom':
      return 'Nagar Auto & Bike Showroom: browse vehicles here or in the Car app.';
    case 'community_aid':
      return 'Community Aid Bhavan service desk: press E here to apply for ₹400/day support, check the fund and ledger, get a dormitory bed and job help in person.';
    case 'mandir':
      return 'Mandir office: aarti and quiet prayer are at the front. Please keep the courtyard peaceful.';
    case 'masjid':
      return 'Masjid office: namaz and quiet prayer are at the front. Please keep the courtyard peaceful.';
    case 'office':
      return 'Narmada Tech office: your job tasks are in WorkPlace, at your assigned workstation.';
    case 'firestation':
      return 'Nagar Fire Station watch room: call the fire brigade from your phone in an emergency.';
    case 'utility':
      return 'Nagar Electric Works: electricity bills and recharge are in the Bills app.';
    case 'cleaner':
    case 'road_depot':
      return 'Nagar civic depot: safai and road repair crews sign in here. Civic updates are in the Community Aid app.';
    case 'bar':
    case 'pub':
    case 'nightclub':
      return 'Open Nightlife in your phone for drinks, entry and tonight’s crowd.';
    case 'rajwada':
      return 'Indori chaat cart at Rajwada Courtyard Garden: poha, jalebi, samosa and chai by the fountain.';
    case 'sarafa':
      return 'Sarafa Community Hall: night food stalls and town events gather here after dark.';
    default: {
      const name = building(zone)?.name;
      return propName ? `${propName}.` : name ? `${name}.` : 'Nothing to buy here.';
    }
  }
}
