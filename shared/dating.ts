import type {
  Actor, DatingLookingFor, DatingMatch, DatingMessage, DatingPreference,
  DatingMeetupKind, DatingProfile, DatingStage, DatingState, DatingSwipe, WorldState,
} from './types';
import { building } from './world';
import { onShift } from './work';
import { npcRestWindow } from './sleep-schedule';
import { nightlifeImpaired, venueOpen, venueHours } from './nightlife';
import {
  decideShare, npcPersonality, homeAreaOf, instagramHandleFor, isExplicitPhotoRequest, npcLikes,
  phoneNumberFor, salaryRangeOf, selfiePhotoFor, shareRequestKind, type ShareAction,
} from './npc-persona';
export { phoneNumberFor, instagramHandleFor };
import { fixProfileGender, fixSelfGender, genderedTemplate, gf } from './gender-grammar';
import { ADULT_AGE } from './lifecycle';

/**
 * DilSe — Tinder-style dating for Indore Life.
 * Pure logic only: no AI, no I/O. Server AI rewrites authored fallback words;
 * every decision (match/decline, stage, meetup) is decided here, deterministically
 * from relationship + personality, never from an AI coin flip.
 *
 * Core realism rule: nobody matches or replies instantly while busy. A right
 * swipe becomes a pending request reviewed only when the NPC is phone-free;
 * a chat sent to a busy NPC is "Delivered" and answered as a late catch-up.
 */

export const DATING_CAPS = { swipesPerActor: 60, matchesPerActor: 30, messagesPerMatch: 35, snapshotMessages: 30 } as const;
export const SUPER_LIKES_PER_DAY = 3;
export const REWINDS_PER_DAY = 3;
export const PASS_COOLDOWN_MINUTES = 2 * 1440;
export const DECLINE_COOLDOWN_MINUTES = 3 * 1440;

export type DatingAvailability = 'free' | 'work' | 'sleep' | 'jail' | 'hospital' | 'incident' | 'busy';

export interface DatingVenue { id: string; name: string; cost: number; blurb: string; openLabel: string }
/** Canonical meetup venues. Spec's "nightlife" is the real `nightclub` building. */
export const DATING_VENUES: DatingVenue[] = [
  { id: 'cafe', name: 'Aangan Family Restaurant', cost: 240, blurb: 'Poha, chai aur lambi baatein', openLabel: '07:00–22:00' },
  { id: 'poha', name: 'Joshi Jewellery & Craft Market', cost: 300, blurb: 'Jewellery window shopping, Sarafa side', openLabel: '08:00–22:00' },
  { id: 'rajwada', name: 'Rajwada Courtyard Garden', cost: 0, blurb: 'Shaam ki hawa, heritage view', openLabel: 'Open all day' },
  { id: 'sarafa', name: 'Sarafa Community Hall', cost: 80, blurb: 'Bazaar ke beech chhoti si mulaqat', openLabel: '08:00–22:00' },
  { id: 'bar', name: 'Sarafa Social', cost: 320, blurb: 'Evening drinks, soft music', openLabel: venueHours('bar') },
  { id: 'pub', name: 'Nagar Taproom', cost: 360, blurb: 'Late evening, relaxed vibe', openLabel: venueHours('pub') },
  { id: 'nightclub', name: 'Pulse Nightclub', cost: 500, blurb: 'Dance floor, full night scene', openLabel: venueHours('nightclub') },
  { id: 'multiplex', name: 'Indore Multiplex', cost: 360, blurb: 'Movie, popcorn aur saath mein film', openLabel: '10:00–23:00' },
];
export const datingVenue = (id: string) => DATING_VENUES.find(v => v.id === (id === 'nightlife' ? 'nightclub' : id));

export function venueIsOpen(venueId: string, at: number): boolean {
  const venue = datingVenue(venueId);
  if (!venue) return false;
  if (['bar', 'pub', 'nightclub'].includes(venue.id)) return venueOpen(venue.id, at);
  if (!building(venue.id)) return false; // e.g. multiplex before the district merge
  if (venue.id === 'rajwada') return true;
  const minute = ((at % 1440) + 1440) % 1440;
  if (venue.id === 'multiplex') return minute >= 600 && minute < 1380;
  const start = venue.id === 'cafe' ? 420 : 480;
  return minute >= start && minute < 1320;
}

// ------------------------------------------------- number + call meetups
export const STAGE_ORDER: DatingStage[] = ['matched', 'talking', 'crush', 'dating', 'partner'];
export const stageAtLeast = (stage: DatingStage, min: DatingStage) =>
  STAGE_ORDER.indexOf(stage) >= STAGE_ORDER.indexOf(min);


export const isDatingNumberRequest = (text: string) => shareRequestKind(text) === 'number';

export interface CallMeetupOption {
  id: string; label: string; blurb: string;
  /** Building id, or 'home' for the caller's home. */
  buildingId: string; venueName: string; cost: number;
  kind: DatingMeetupKind; minStage: DatingStage;
  minTrust: number; minAffection: number; minAttraction: number;
}
/** Preselect options offered on a call once the number is shared. */
export const CALL_MEETUP_OPTIONS: CallMeetupOption[] = [
  { id: 'coffee', label: 'Coffee / chai', blurb: 'Aangan par chai-coffee', buildingId: 'cafe', venueName: 'Aangan Family Restaurant', cost: 180, kind: 'meet', minStage: 'crush', minTrust: 40, minAffection: 15, minAttraction: 20 },
  { id: 'restaurant', label: 'Restaurant dinner', blurb: 'Aangan mein khana', buildingId: 'cafe', venueName: 'Aangan Family Restaurant', cost: 400, kind: 'meet', minStage: 'crush', minTrust: 45, minAffection: 20, minAttraction: 25 },
  { id: 'garden', label: 'Garden hangout', blurb: 'Rajwada Courtyard Garden', buildingId: 'rajwada', venueName: 'Rajwada Courtyard Garden', cost: 0, kind: 'meet', minStage: 'crush', minTrust: 40, minAffection: 15, minAttraction: 20 },
  { id: 'walk', label: 'Walk together', blurb: 'Rajwada side walk', buildingId: 'rajwada', venueName: 'Rajwada Courtyard Garden', cost: 0, kind: 'meet', minStage: 'crush', minTrust: 40, minAffection: 15, minAttraction: 20 },
  { id: 'movie', label: 'Movie night', blurb: 'Sarafa Community Hall screening', buildingId: 'sarafa', venueName: 'Sarafa Community Hall', cost: 200, kind: 'meet', minStage: 'crush', minTrust: 45, minAffection: 20, minAttraction: 25 },
  { id: 'bar', label: 'Bar', blurb: 'Sarafa Social drinks', buildingId: 'bar', venueName: 'Sarafa Social', cost: 320, kind: 'meet', minStage: 'crush', minTrust: 50, minAffection: 25, minAttraction: 30 },
  { id: 'pub', label: 'Pub', blurb: 'Nagar Taproom', buildingId: 'pub', venueName: 'Nagar Taproom', cost: 360, kind: 'meet', minStage: 'crush', minTrust: 50, minAffection: 25, minAttraction: 30 },
  { id: 'nightclub', label: 'Nightclub', blurb: 'Pulse Nightclub dance', buildingId: 'nightclub', venueName: 'Pulse Nightclub', cost: 500, kind: 'meet', minStage: 'crush', minTrust: 55, minAffection: 30, minAttraction: 35 },
  { id: 'home', label: 'Home hangout', blurb: 'Ghar par chai aur baatein', buildingId: 'home', venueName: 'Home', cost: 0, kind: 'meet', minStage: 'crush', minTrust: 60, minAffection: 35, minAttraction: 35 },
  { id: 'hug', label: 'Hug', blurb: 'Rajwada garden, gale milna — dono ki marzi se', buildingId: 'rajwada', venueName: 'Rajwada Courtyard Garden', cost: 0, kind: 'hug', minStage: 'talking', minTrust: 50, minAffection: 30, minAttraction: 30 },
  { id: 'kiss', label: 'Kiss', blurb: 'Rajwada garden, sirf dono ki marzi se', buildingId: 'rajwada', venueName: 'Rajwada Courtyard Garden', cost: 0, kind: 'kiss', minStage: 'crush', minTrust: 65, minAffection: 45, minAttraction: 55 },
  { id: 'makeout', label: 'Makeout', blurb: 'Ghar par private time, fade to black', buildingId: 'home', venueName: 'Home', cost: 0, kind: 'makeout', minStage: 'dating', minTrust: 70, minAffection: 55, minAttraction: 60 },
  { id: 'intimate', label: 'Intimate meeting (sex)', blurb: 'Sirf Dating/Partner, dono adult, poori marzi — fade to black', buildingId: 'home', venueName: 'Home', cost: 0, kind: 'intimate', minStage: 'dating', minTrust: 75, minAffection: 60, minAttraction: 65 },
];
export const callMeetupOption = (id: string) => CALL_MEETUP_OPTIONS.find(o => o.id === id);

/** DilSe chat location-marker (📍) menu: same plans as the call menu, plus
 *  share-location / meet-here / hangout. Tapping sends a proposal message;
 *  the NPC decides accept / refuse / counter, then physically travels. */
export interface ChatProposalOption { id: string; label: string; blurb: string; group: 'location' | 'plan' | 'close' }
export const CHAT_PROPOSAL_OPTIONS: ChatProposalOption[] = [
  { id: 'share_location', label: '📍 Share my location', blurb: 'Apni jagah bhejo', group: 'location' },
  { id: 'meet_here', label: 'Meet here', blurb: 'Main jahan hoon, wahan aao', group: 'location' },
  { id: 'hangout', label: 'Hangout', blurb: 'Aaj saath time bitate hain', group: 'location' },
  ...CALL_MEETUP_OPTIONS.map(o => ({ id: o.id, label: o.label, blurb: o.blurb, group: (o.kind === 'meet' ? 'plan' : 'close') as 'plan' | 'close' })),
];
export const chatProposalOption = (id: string) => CHAT_PROPOSAL_OPTIONS.find(o => o.id === id);

function callOptionOpen(option: CallMeetupOption, at: number): boolean {
  if (['bar', 'pub', 'nightclub'].includes(option.buildingId)) return venueOpen(option.buildingId, at);
  if (option.buildingId === 'rajwada' || option.buildingId === 'home') return true;
  const minute = ((at % 1440) + 1440) % 1440;
  return minute >= 420 && minute < 1320; // cafe / hall 07:00-22:00
}
export const callOptionIsOpen = callOptionOpen;

// ---------------------------------------------------------------- utilities
const hash = (text: string) => { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; };
const pick = <T,>(items: T[], seed: string) => items[Math.floor(hash(seed) * items.length) % items.length];
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
export const datingActor = (state: WorldState, id: string) => state.players[id] || state.npcs[id];
const isPlayer = (state: WorldState, id: string) => !!state.players[id];
const dayOf = (at: number) => Math.floor(at / 1440);

const datingBackfilled = new WeakMap<WorldState, number>();
export function ensureDating(state: WorldState): DatingState {
  const dating = state.dating ??= { profiles: {}, swipes: [], matches: [], lastTickAt: state.minutes, sequence: 0 };
  dating.profiles ??= {}; dating.swipes ??= []; dating.matches ??= [];
  dating.sequence ??= 0; dating.lastTickAt ??= state.minutes;
  // Backfill authored NPC profiles only when the roster grew. This runs
  // on every eligibility/candidate check; rescanning 450 residents (and
  // re-fixing every profile's gendered text) per call was O(n^2) in the
  // autonomous DilSe sweep.
  const npcCount = Object.keys(state.npcs).length;
  if (datingBackfilled.get(state) !== npcCount) {
    datingBackfilled.set(state, npcCount);
    for (const npc of Object.values(state.npcs)) ensureProfile(state, npc);
  }
  return dating;
}

const INTEREST_POOL = ['Poha-jalebi', 'Chai', 'Cricket', 'Old Bollywood', 'Rajwada walks', 'Sarafa nights', 'Cooking', 'Bikes', 'Books', 'Music', 'Gardening', 'Photography', 'Dancing', 'Board games', 'Monsoon drives', 'Street food'];
const BIO_LINES = [
  'Indore wala dil, simple si zindagi. Chai pehle, baatein baad mein.',
  'Sarafa ki raat aur Rajwada ki shaam — bas yahi mera weekend hai.',
  'Kaam mein serious, dil se bilkul desi. Poha khilao, dost ban jao.',
  'Thoda shy hoon, par baat shuru ho jaye to rukti nahi.',
  'Ghar ka khana, purane gaane, aur ek achha sa saathi — zyada nahi chahiye.',
  'Hasna-hasana pasand hai. Serious baatein chai ke saath hoti hain.',
  'Indore ki galiyon mein ghumna mera favourite plan hai.',
  'Seedha-saadha insaan. Jhooth aur dikhawa bilkul pasand nahi.',
];
const PROMPT_POOL: [string, string[]][] = [
  ['Meri perfect shaam', ['Rajwada pe chai aur sunset', 'Sarafa mein poha-jalebi ki plate', 'Ghar pe purane gaane aur pakode']],
  ['Log mujhe kehte hain', ['Dil ka saaf', 'Thoda pagal, par pyaara', 'Bharosemand dost']],
  ['Pehli mulaqat mein', ['Chai pakki, baatein free', 'Main zyada sunta/sunti hoon', 'Hasna guarantee hai']],
  ['Mera chhota sa sapna', ['Apna chhota sa ghar Indore mein', 'Poora Bharat ghumna', 'Ek achhi si zindagi, apno ke saath']],
];

export function authoredNpcProfile(actor: Actor): DatingProfile {
  const seed = actor.id;
  const interests: string[] = [];
  for (let i = 0; interests.length < 3 && i < 12; i++) {
    const item = INTEREST_POOL[Math.floor(hash(`${seed}:interest:${i}`) * INTEREST_POOL.length)];
    if (!interests.includes(item)) interests.push(item);
  }
  const prompts = [0, 1].map(i => {
    const [question, answers] = PROMPT_POOL[Math.floor(hash(`${seed}:prompt:${i}`) * PROMPT_POOL.length)];
    return { question, answer: fixProfileGender(pick(answers, `${seed}:answer:${i}`), actor.gender) };
  }).filter((p, i, all) => all.findIndex(q => q.question === p.question) === i);
  return {
    actorId: actor.id, isPlayer: false, optIn: true,
    bio: fixProfileGender(pick(BIO_LINES, `${seed}:bio`), actor.gender), interests,
    lookingFor: pick(['casual', 'serious', 'vibe'] as DatingLookingFor[], `${seed}:looking`),
    preference: actor.gender === 'male' ? 'women' : 'men',
    prompts, updatedAt: 0, superLikesDay: -1, superLikesUsed: 0,
    blockedIds: [], reportedIds: [], rewindsDay: -1, rewindsUsed: 0,
  };
}

// ensureDating() runs on every dating tick (and inside prune/nextId), so
// re-fixing every resident's bio/prompts each time dominated the sim tick.
// Remember the already-fixed text per profile object: any later edit to the
// bio, a prompt answer, or the actor's gender misses the cache and is fixed
// again exactly as before; a reloaded save has fresh objects and is fixed
// once on first ensure.
const fixedProfiles = new WeakMap<DatingProfile, { gender: string; bio: string; answers: string }>();

export function ensureProfile(state: WorldState, actor: Actor): DatingProfile {
  const dating = state.dating ??= { profiles: {}, swipes: [], matches: [], lastTickAt: state.minutes, sequence: 0 };
  let profile = dating.profiles[actor.id];
  if (!profile) {
    profile = isPlayer(state, actor.id)
      ? { actorId: actor.id, isPlayer: true, optIn: false, bio: '', interests: [], lookingFor: 'vibe', preference: 'everyone', prompts: [], updatedAt: 0, superLikesDay: -1, superLikesUsed: 0, blockedIds: [], reportedIds: [], rewindsDay: -1, rewindsUsed: 0 }
      : authoredNpcProfile(actor);
    dating.profiles[actor.id] = profile;
  }
  profile.blockedIds ??= []; profile.reportedIds ??= []; profile.interests ??= []; profile.prompts ??= [];
  if (!profile.isPlayer) {
    const answers = profile.prompts.map(q => q.answer).join('\0');
    const fixed = fixedProfiles.get(profile);
    if (!fixed || fixed.gender !== actor.gender || fixed.bio !== (profile.bio || '') || fixed.answers !== answers) {
      profile.bio = fixProfileGender(profile.bio || '', actor.gender);
      profile.prompts = profile.prompts.map(q => ({ ...q, answer: fixProfileGender(q.answer, actor.gender) }));
      fixedProfiles.set(profile, {
        gender: actor.gender, bio: profile.bio,
        answers: profile.prompts.map(q => q.answer).join('\0'),
      });
    }
  }
  return profile;
}

/** Player opt-in: creating/saving a profile turns DilSe on for that player. */
export function updateProfile(state: WorldState, actor: Actor, input: { bio?: string; interests?: string[]; lookingFor?: string; preference?: string }): string {
  const profile = ensureProfile(state, actor);
  if (input.bio !== undefined) profile.bio = String(input.bio).replace(/\s+/g, ' ').trim().slice(0, 220);
  if (input.interests) profile.interests = [...new Set(input.interests.map(i => String(i).replace(/\s+/g, ' ').trim().slice(0, 24)).filter(Boolean))].slice(0, 3);
  if (['casual', 'serious', 'vibe'].includes(input.lookingFor || '')) profile.lookingFor = input.lookingFor as DatingLookingFor;
  if (['everyone', 'men', 'women'].includes(input.preference || '')) profile.preference = input.preference as DatingPreference;
  profile.optIn = true; profile.updatedAt = state.minutes;
  if (!profile.bio) profile.bio = `Indore mein ${gf(actor.gender, 'naya', 'nayi')} hoon. Chai aur achhi baatein pasand hain.`;
  if (!profile.interests.length) profile.interests = ['Chai', 'Rajwada walks'];
  return 'DilSe profile live hai. Ab Discover mein log dikhenge.';
}

// ------------------------------------------------------------- availability
export function datingAvailability(state: WorldState, actor: Actor): DatingAvailability {
  const at = state.minutes;
  if (actor.jailUntil > at) return 'jail';
  if (actor.hospitalUntil > at) return 'hospital';
  if (state.incidents?.some(i => i.responderId === actor.id && !['resolved', 'treated', 'extinguished'].includes(i.status))) return 'incident';
  if (isPlayer(state, actor.id)) return actor.online === false ? 'busy' : 'free';
  if (onShift(actor, at)) return 'work';
  if (npcRestWindow(actor, at) || /sleeping/i.test(actor.activity || '')) return 'sleep';
  if (actor.urgentNeed || actor.vehicle || actor.taxiRideId) return 'busy';
  return 'free';
}
/** Spec name: true only when the NPC can actually check their phone now. */
export const isNpcPhoneFree = (npc: Actor, state: WorldState) => datingAvailability(state, npc) === 'free';

export const availabilityLabel = (a: DatingAvailability, player = false) =>
  player ? 'Real Player' : a === 'free' ? 'Free now' : a === 'work' ? 'At work' : a === 'sleep' ? 'Sleeping' : a === 'jail' ? 'Unavailable' : a === 'hospital' ? 'In hospital' : 'Busy';

// -------------------------------------------------------------- eligibility
const familyStatus = (status?: string) => /family|sibling|parent|child|brother|sister|mother|father/i.test(status || '');
export function isCommitted(actor: Actor, otherId?: string): boolean {
  if (actor.marriedTo && actor.marriedTo !== otherId) return true;
  return Object.entries(actor.relationships || {}).some(([id, r]) => id !== otherId && ['dating', 'married'].includes(r.status));
}

/** Why `viewer` may not see/swipe `candidate`; '' when eligible. */
export function datingIneligibility(state: WorldState, viewer: Actor, candidate: Actor, matchedWith?: Set<string>): string {
  if (viewer.id === candidate.id) return 'self';
  const dating = ensureDating(state);
  const mine = ensureProfile(state, viewer), theirs = ensureProfile(state, candidate);
  if (mine.blockedIds.includes(candidate.id) || theirs.blockedIds.includes(viewer.id)) return 'blocked';
  if ((candidate.age ?? 0) < 18 || (viewer.age ?? 0) < 18 || candidate.ageGroup === 'kid' || candidate.ageGroup === 'teen' || viewer.ageGroup === 'kid' || viewer.ageGroup === 'teen') return 'underage';
  if (isCommitted(candidate, viewer.id)) return 'committed';
  if (isCommitted(viewer, candidate.id)) return 'viewer-committed';
  if (familyStatus(viewer.relationships?.[candidate.id]?.status) || familyStatus(candidate.relationships?.[viewer.id]?.status)) return 'family';
  const rental = (viewer as any).rental;
  if (rental?.landlordId === candidate.id) return 'landlord';
  if (isPlayer(state, candidate.id) && !theirs.optIn) return 'not-opted-in';
  const availability = datingAvailability(state, candidate);
  if (availability === 'jail' || availability === 'hospital') return availability;
  if (matchedWith ? matchedWith.has(candidate.id) : dating.matches.some(m => !m.blockedBy && m.participantIds.includes(viewer.id) && m.participantIds.includes(candidate.id))) return 'already-matched';
  return '';
}

const preferenceAllows = (preference: DatingPreference, gender: string) =>
  preference === 'everyone' || (preference === 'men' ? gender === 'male' : gender === 'female');

export function datingArea(state: WorldState, actor: Actor): string {
  if (actor.workplace === 'office') return 'Narmada Tech';
  const work = actor.workplace ? building(actor.workplace) : undefined;
  const home = building(actor.home);
  const y = work?.y ?? home?.y ?? actor.y;
  const x = work?.x ?? home?.x ?? actor.x;
  if (x >= 80 && y <= 40) return 'Narmada Tech';
  return y < 40 ? 'Rajwada' : 'Sarafa';
}

export interface DatingCandidate {
  actor: Actor; profile: DatingProfile; isPlayer: boolean;
  availability: DatingAvailability; area: string; distanceKm: number;
}

function cooldownUntil(state: WorldState, fromId: string, toId: string): number {
  let until = 0;
  for (const swipe of state.dating?.swipes || []) {
    if (swipe.fromId !== fromId || swipe.toId !== toId) continue;
    if (swipe.status === 'passed') until = Math.max(until, swipe.at + PASS_COOLDOWN_MINUTES);
    if (swipe.status === 'declined') until = Math.max(until, swipe.at + DECLINE_COOLDOWN_MINUTES);
    if (swipe.status === 'pending') until = Math.max(until, Number.POSITIVE_INFINITY);
  }
  return until;
}

/** Discover/Search pool for a viewer, best-first (free + near + shared interests). */
export function datingCandidates(state: WorldState, viewer: Actor, opts: { query?: string; filter?: string } = {}): DatingCandidate[] {
  const dating = ensureDating(state);
  const mine = ensureProfile(state, viewer);
  const query = (opts.query || '').trim().toLowerCase();
  const filter = opts.filter || 'all';
  const out: DatingCandidate[] = [];
  // Index matches/cooldowns once: per-candidate scans made Discover
  // O(n * (matches + swipes)) at 450 residents.
  const matchedWith = new Set<string>();
  for (const m of dating.matches) if (!m.blockedBy && m.participantIds.includes(viewer.id)) for (const id of m.participantIds) matchedWith.add(id);
  const cooldowns = new Map<string, number>();
  for (const swipe of dating.swipes) {
    if (swipe.fromId !== viewer.id) continue;
    const until = swipe.status === 'passed' ? swipe.at + PASS_COOLDOWN_MINUTES
      : swipe.status === 'declined' ? swipe.at + DECLINE_COOLDOWN_MINUTES
      : swipe.status === 'pending' ? Number.POSITIVE_INFINITY : 0;
    if (until > (cooldowns.get(swipe.toId) || 0)) cooldowns.set(swipe.toId, until);
  }
  for (const candidate of [...Object.values(state.players), ...Object.values(state.npcs)]) {
    if (datingIneligibility(state, viewer, candidate, matchedWith)) continue;
    const profile = ensureProfile(state, candidate);
    if (!preferenceAllows(mine.preference, candidate.gender)) continue;
    if (!preferenceAllows(profile.preference, viewer.gender)) continue;
    if ((cooldowns.get(candidate.id) || 0) > state.minutes) continue;
    const area = datingArea(state, candidate);
    const availability = datingAvailability(state, candidate);
    const player = isPlayer(state, candidate.id);
    if (filter === 'free' && availability !== 'free') continue;
    if (filter === 'players' && !player) continue;
    if (filter === 'rajwada' && area !== 'Rajwada') continue;
    if (filter === 'sarafa' && area !== 'Sarafa') continue;
    if (query) {
      const haystack = `${candidate.name} ${candidate.job} ${area} ${profile.bio} ${profile.interests.join(' ')}`.toLowerCase();
      if (!query.split(/\s+/).every(word => haystack.includes(word))) continue;
    }
    const distanceKm = Math.max(0.2, Math.round(Math.hypot(candidate.x - viewer.x, candidate.y - viewer.y) / 10) / 10);
    out.push({ actor: candidate, profile, isPlayer: player, availability, area, distanceKm });
  }
  const shared = (c: DatingCandidate) => c.profile.interests.filter(i => mine.interests.includes(i)).length;
  return out.sort((a, b) =>
    Number(b.isPlayer) - Number(a.isPlayer) ||
    Number(b.availability === 'free') - Number(a.availability === 'free') ||
    shared(b) - shared(a) || a.distanceKm - b.distanceKm || a.actor.name.localeCompare(b.actor.name));
}

// ------------------------------------------------------------------- swipes
const nextId = (state: WorldState, prefix: string) => `${prefix}-${++ensureDating(state).sequence}`;

function pruneSwipes(state: WorldState) {
  const dating = ensureDating(state);
  const byActor = new Map<string, DatingSwipe[]>();
  for (const swipe of dating.swipes) { const list = byActor.get(swipe.fromId) || []; list.push(swipe); byActor.set(swipe.fromId, list); }
  const keep = new Set<string>();
  for (const list of byActor.values()) for (const swipe of list.slice(-DATING_CAPS.swipesPerActor)) keep.add(swipe.id);
  dating.swipes = dating.swipes.filter(s => keep.has(s.id) || s.status === 'pending');
}

function pruneMatches(state: WorldState) {
  const dating = ensureDating(state);
  dating.matches = dating.matches.filter(m => !m.blockedBy || state.minutes - m.updatedAt < 7 * 1440);
  const counts = new Map<string, number>();
  for (const match of [...dating.matches].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const over = match.participantIds.some(id => (counts.get(id) || 0) >= DATING_CAPS.matchesPerActor);
    if (over) { match.blockedBy = match.blockedBy || 'archived'; continue; }
    for (const id of match.participantIds) counts.set(id, (counts.get(id) || 0) + 1);
  }
}

export function createMatch(state: WorldState, aId: string, bId: string): DatingMatch {
  const dating = ensureDating(state);
  const existing = dating.matches.find(m => !m.blockedBy && m.participantIds.includes(aId) && m.participantIds.includes(bId));
  if (existing) return existing;
  const match: DatingMatch = {
    id: nextId(state, 'match'), participantIds: [aId, bId], stage: 'matched',
    createdAt: state.minutes, updatedAt: state.minutes, messages: [],
    unreadBy: { [aId]: 0, [bId]: 0 }, meetupsDone: 0,
  };
  dating.matches.push(match);
  pruneMatches(state);
  return match;
}

export interface DatingEvent { playerId: string; text: string; kind: 'match' | 'message' | 'meetup' | 'declined' }

/**
 * NPC swipe decision from relationship + personality. Deterministic per pair
 * per day so re-checks don't flip; strong existing bonds reliably match.
 */
export function npcSwipeScore(state: WorldState, npc: Actor, swiper: Actor, kind: 'like' | 'super'): number {
  const rel = npc.relationships?.[swiper.id];
  const mine = ensureProfile(state, npc), theirs = ensureProfile(state, swiper);
  const shared = mine.interests.filter(i => theirs.interests.includes(i)).length;
  let score = 0.34
    + clamp01((rel?.attraction ?? 15) / 100) * 0.30
    + clamp01((rel?.trust ?? 35) / 100) * 0.16
    + clamp01((rel?.affection ?? 5) / 100) * 0.14
    + shared * 0.05
    + (kind === 'super' ? 0.16 : 0)
    + (mine.lookingFor === theirs.lookingFor ? 0.05 : 0)
    + (hash(`${npc.id}:personality`) - 0.5) * 0.22;
  if ((rel?.trust ?? 35) >= 65 && (rel?.affection ?? 0) >= 35) score = Math.max(score, 0.92);
  return clamp01(score);
}
export const npcAcceptsSwipe = (state: WorldState, npc: Actor, swiper: Actor, kind: 'like' | 'super') =>
  hash(`${npc.id}:${swiper.id}:${dayOf(state.minutes)}:dilse`) < npcSwipeScore(state, npc, swiper, kind);

export interface SwipeResult { ok: boolean; text: string; match?: DatingMatch; pending?: boolean }

export function datingSwipe(state: WorldState, swiper: Actor, targetId: string, kind: 'pass' | 'like' | 'super'): SwipeResult {
  const dating = ensureDating(state);
  const mine = ensureProfile(state, swiper);
  if (!mine.optIn) return { ok: false, text: 'Pehle My Profile mein apna DilSe profile banao, phir swipe karo.' };
  const target = datingActor(state, targetId);
  if (!target) return { ok: false, text: 'Ye profile ab available nahi hai.' };
  const blocked = datingIneligibility(state, swiper, target);
  if (blocked === 'already-matched') return { ok: false, text: `Tum aur ${target.name} pehle se matched ho. Matches tab mein chat karo.` };
  if (blocked) return { ok: false, text: `${target.name} abhi DilSe par available nahi hai.` };
  if (cooldownUntil(state, swiper.id, targetId) > state.minutes)
    return { ok: false, text: `${target.name} ko thoda time do — kuch din baad phir try karna.` };

  if (kind === 'super') {
    const today = dayOf(state.minutes);
    if (mine.superLikesDay !== today) { mine.superLikesDay = today; mine.superLikesUsed = 0; }
    if (mine.superLikesUsed >= SUPER_LIKES_PER_DAY)
      return { ok: false, text: `Aaj ke ${SUPER_LIKES_PER_DAY} Super Likes khatam. Kal phir milenge.` };
    mine.superLikesUsed++;
  }

  const swipe: DatingSwipe = { id: nextId(state, 'swipe'), fromId: swiper.id, toId: targetId, kind, status: 'passed', at: state.minutes };
  dating.swipes.push(swipe);

  if (kind === 'pass') { mine.lastPassId = targetId; pruneSwipes(state); return { ok: true, text: `${target.name} ko pass kiya.` }; }

  // Player ↔ player: mutual right swipe matches instantly, one-sided waits.
  if (isPlayer(state, targetId)) {
    const mutual = dating.swipes.find(s => s.fromId === targetId && s.toId === swiper.id && s.kind !== 'pass' && s.status === 'pending');
    if (mutual) {
      mutual.status = 'matched'; swipe.status = 'matched';
      const match = createMatch(state, swiper.id, targetId);
      pruneSwipes(state);
      return { ok: true, match, text: `It's a match! Tum aur ${target.name} dono ne ek dusre ko like kiya.` };
    }
    swipe.status = 'pending';
    pruneSwipes(state);
    return { ok: true, pending: true, text: `${target.name} ko like bheja. Agar unhone bhi right swipe kiya to match ho jayega.` };
  }

  // NPC: never instant. Queue until they check their phone while free.
  swipe.status = 'pending';
  swipe.reviewAfter = state.minutes + 12 + Math.floor(hash(`${swipe.id}:review`) * 24); // 12–35 min
  pruneSwipes(state);
  const availability = datingAvailability(state, target);
  const wait = genderedTemplate(availability === 'work' ? `${target.name} abhi kaam par hai — shift ke baad phone dekhega/dekhegi.`
    : availability === 'sleep' ? `${target.name} so raha/rahi hai — uthne ke baad request dekhega/dekhegi.`
    : `${target.name} thodi der mein phone check karega/karegi.`, target.gender);
  return { ok: true, pending: true, text: `${kind === 'super' ? 'Super Like' : 'Like'} bheja. ${wait}` };
}

/** Rewind only the last pass, limited per day. */
export function datingRewind(state: WorldState, swiper: Actor): SwipeResult {
  const dating = ensureDating(state);
  const mine = ensureProfile(state, swiper);
  const today = dayOf(state.minutes);
  if (mine.rewindsDay !== today) { mine.rewindsDay = today; mine.rewindsUsed = 0; }
  if (mine.rewindsUsed >= REWINDS_PER_DAY) return { ok: false, text: `Aaj ke ${REWINDS_PER_DAY} rewinds khatam.` };
  const pass = [...dating.swipes].reverse().find(s => s.fromId === swiper.id && s.kind === 'pass' && s.status === 'passed' && s.toId === mine.lastPassId);
  if (!pass) return { ok: false, text: 'Rewind karne ke liye koi recent pass nahi hai.' };
  dating.swipes = dating.swipes.filter(s => s.id !== pass.id);
  mine.lastPassId = undefined; mine.rewindsUsed++;
  const target = datingActor(state, pass.toId);
  return { ok: true, text: genderedTemplate(`${target?.name || 'Profile'} wapas aa gaya/gayi. Ab dhyaan se swipe karo.`, target?.gender) };
}

/** Player answers an incoming like from another player. */
export function datingRespondLike(state: WorldState, player: Actor, swipeId: string, accept: boolean): SwipeResult {
  const dating = ensureDating(state);
  const swipe = dating.swipes.find(s => s.id === swipeId && s.toId === player.id && s.status === 'pending');
  if (!swipe) return { ok: false, text: 'Ye request ab available nahi hai.' };
  const from = datingActor(state, swipe.fromId);
  if (!accept) { swipe.status = 'declined'; swipe.reason = 'Declined'; return { ok: true, text: `${from?.name || 'Request'} ko politely decline kiya.` }; }
  swipe.status = 'matched';
  const match = createMatch(state, swipe.fromId, player.id);
  return { ok: true, match, text: `It's a match! Tum aur ${from?.name || 'partner'} ab chat kar sakte ho.` };
}

// --------------------------------------------------------------------- chat
const OPENERS = [
  'Hi! Match dekh ke khushi hui. Tumhara din kaisa gaya?',
  'Hello! Profile bahut achhi lagi. Chai peene chalein kabhi?',
  'Hi hi! Indore mein kahan rehte ho? Main to Sarafa side ki/guy hoon.',
  'Namaste! Tumhari interests dekh ke laga baat banegi.',
];
const REPLIES = [
  'Achha laga tumse baat karke. Aur batao, weekend pe kya plan rehta hai?',
  'Haha, sahi kaha! Mere saath bhi bilkul aisa hi hota hai.',
  'Waise tum chai wale ho ya coffee wale? Ye important sawaal hai.',
  'Tumhari baatein sun ke din ban gaya. Kaam kaisa chal raha hai?',
  'Rajwada ki shaam dekhi hai kabhi dhyaan se? Bahut sukoon milta hai.',
  'Sarafa ki poha-jalebi khayi hai? Nahi to plan banao kabhi.',
  'Main thoda shy hoon shuru mein, par tumse baat easy lag rahi hai.',
  'Ghar wale kya kehte hain, shaadi kab? Mere ghar to roz yahi sawaal hai!',
];
const CATCHUPS = [
  'Sorry sorry, kaam mein phansa/phansi tha/thi, phone dekh hi nahi paya/payi. Tumhara message abhi padha — bahut achha laga!',
  'Maaf karna der ho gayi, shift lambi thi. Ab free hoon, batao kya haal hai?',
  'So gaya/gayi tha/thi, abhi utha/uthi. Tumhara message dekh ke smile aa gayi.',
  'Busy din tha aaj. Tumne yaad kiya, yehi badi baat hai. Aur sunao?',
];
const MEETUP_YES = [
  'Pakka! Main aa jaunga/jaungi. Time pe milte hain, intezaar mat karwana.',
  'Done deal! Bahut din se aisa plan chahiye tha. Milte hain wahan.',
  'Haan bilkul, main ready hoon. Tum bas jagah pe pahunch jana.',
];
const MEETUP_NO = [
  'Aaj mushkil hai, kaam ka load zyada hai. Kuch din baad plan karein?',
  'Mann to hai, par abhi time sahi nahi. Phir kabhi pakka.',
];

export const authoredOpener = (match: DatingMatch, fromId: string, gender?: string) => fixSelfGender(pick(OPENERS, `${match.id}:${fromId}:opener`), gender);
export const authoredReply = (match: DatingMatch, fromId: string, lastText: string, gender?: string) =>
  fixSelfGender(pick(REPLIES, `${match.id}:${fromId}:${match.messages.length}:${lastText.slice(0, 24)}`), gender);
export const authoredCatchup = (match: DatingMatch, fromId: string, gender?: string) =>
  fixSelfGender(pick(CATCHUPS, `${match.id}:${fromId}:catchup:${match.messages.length}`), gender);

function pushMessage(state: WorldState, match: DatingMatch, fromId: string, text: string, status: DatingMessage['status'], aiPending = false): DatingMessage {
  const message: DatingMessage = {
    id: nextId(state, 'dmsg'), matchId: match.id, fromId,
    text: text.slice(0, 600), at: state.minutes, seenBy: [fromId], status, ...(aiPending ? { aiPending: true, pendingSince: Date.now() } : {}),
  };
  match.messages.push(message);
  match.messages = match.messages.slice(-DATING_CAPS.messagesPerMatch);
  match.updatedAt = state.minutes;
  if (!aiPending) for (const id of match.participantIds) if (id !== fromId) match.unreadBy[id] = (match.unreadBy[id] || 0) + 1; // unread counts on reveal, not while typing
  advanceStage(state, match);
  return message;
}

export function advanceStage(state: WorldState, match: DatingMatch) {
  const exchanged = match.messages.length;
  let stage: DatingStage = 'matched';
  if (exchanged >= 2) stage = 'talking';
  if (exchanged >= 8 || match.meetupsDone >= 1) stage = 'crush';
  if (match.meetupsDone >= 2 && exchanged >= 12) stage = 'dating';
  if (match.meetupsDone >= 3 && exchanged >= 20) stage = 'partner';
  const order: DatingStage[] = ['matched', 'talking', 'crush', 'dating', 'partner'];
  if (order.indexOf(stage) > order.indexOf(match.stage)) {
    match.stage = stage;
    // Dating/Partner stages sync into the real relationship system — but only
    // when neither side is committed to someone else.
    if (stage === 'dating' || stage === 'partner') {
      const [a, b] = match.participantIds.map(id => datingActor(state, id));
      if (a && b && !isCommitted(a, b.id) && !isCommitted(b, a.id)) {
        for (const [x, y] of [[a, b], [b, a]] as const) {
          const rel = x.relationships[y.id] ||= { trust: 35, affection: 5, attraction: 15, status: 'acquaintance', memories: [] };
          rel.status = 'dating';
          rel.trust = Math.min(100, rel.trust + 4); rel.affection = Math.min(100, rel.affection + 6);
          rel.memories = [...(rel.memories || []), `DilSe par baat shuru hui, ab hum ${stage === 'partner' ? 'partner' : 'dating'} hain.`].slice(-12);
        }
      }
    }
  }
}


// ------------------------------------------------------- number sharing
function addDilSeContact(state: WorldState, match: DatingMatch, from: Actor, to: Actor) {
  for (const [a, b] of [[from, to], [to, from]] as const) {
    a.contacts ||= [];
    if (!a.contacts.includes(b.id)) a.contacts.push(b.id);
    (a.contactSources ||= {})[b.id] = 'DilSe';
  }
  match.numberSharedWith ||= [];
  if (!match.numberSharedWith.includes(to.id)) match.numberSharedWith.push(to.id);
  if (!match.numberSharedWith.includes(from.id)) match.numberSharedWith.push(from.id);
}

/**
 * NPC consent decision for sharing their number. Hard gate: stage must be
 * Crush or higher; then trust/affection/attraction decide. Returns the
 * authored reply (never AI-polished, so the number/gate words stay exact).
 */
export function decideNumberShare(state: WorldState, match: DatingMatch, asker: Actor, npc: Actor): { shared: boolean; reply: string } {
  if (asker.contacts?.includes(npc.id) && match.numberSharedWith?.includes(asker.id))
    return { shared: true, reply: `Mera number pehle se tumhare Contacts mein hai: ${phoneNumberFor(npc)}. Call kar lena!` };
  // NPC ki apni marzi: personality + trust decide, koi hard stage gate nahi.
  const decision = decideShare(state, npc, asker, 'apna number do', match);
  if (!decision.share)
    return { shared: false, reply: fixSelfGender('Abhi number dene ka mann nahi hai, bura mat manna. Pehle yahin aur baat karte hain, bharosa bane to khud dunga/dungi.', npc.gender) };
  addDilSeContact(state, match, npc, asker);
  return { shared: true, reply: `Theek hai, tum par bharosa hai. Mera number hai ${phoneNumberFor(npc)} — Contacts mein add kar liya hoga. Call karke plan banate hain!` };
}

/**
 * Apply the NPC's own sharing choice to its (held) DilSe reply bubble.
 * AI chooses the action; authored fallback uses decideShare. Explicit
 * photos are always refused here, whatever the AI said.
 */
export function applyDatingShare(
  state: WorldState, match: DatingMatch, message: DatingMessage,
  npc: Actor, asker: Actor, action: ShareAction, requestText = '',
): DatingMessage {
  if (action === 'send_photo' && isExplicitPhotoRequest(requestText)) action = 'none';
  if (action === 'send_photo') {
    message.kind = 'photo';
    message.photo = selfiePhotoFor(state, npc, `${match.id}:${message.id}:${npc.id}`);
    if (!/photo|selfie|tasveer/i.test(message.text))
      message.text = `${message.text} Ye lo meri photo 📸`.trim();
  } else if (action === 'share_insta') {
    message.kind = 'insta';
    message.instaHandle = instagramHandleFor(npc);
    if (!message.text.includes(message.instaHandle))
      message.text = `${message.text} Mera IndoreGram hai @${message.instaHandle} — wahan follow kar lena!`.trim();
  } else if (action === 'share_number') {
    message.kind = 'number';
    message.phoneNumber = phoneNumberFor(npc);
    addDilSeContact(state, match, npc, asker);
    if (!message.text.includes(message.phoneNumber))
      message.text = `${message.text} Mera number hai ${message.phoneNumber} — Contacts mein add kar lo, call kar lena!`.trim();
  }
  const rel = npc.relationships?.[asker.id];
  if (rel && action !== 'none') {
    rel.memories = [...(rel.memories || []),
      action === 'send_photo' ? `DilSe par ${asker.name} ko apni photo bheji.`
        : action === 'share_insta' ? `DilSe par ${asker.name} ko apna IndoreGram @${instagramHandleFor(npc)} diya.`
        : `DilSe par ${asker.name} ko apna number diya.`].slice(-12);
  }
  return message;
}

/**
 * Finalise a held NPC reply: AI words + AI-chosen share action when given,
 * otherwise the authored personality/trust decision. Returns the message.
 */
export function resolveDatingReply(
  state: WorldState, match: DatingMatch, message: DatingMessage,
  ai?: { reply?: string; action?: ShareAction },
): DatingMessage {
  const npc = datingActor(state, message.fromId);
  const askerId = match.participantIds.find(id => id !== message.fromId)!;
  const asker = datingActor(state, askerId);
  if (!npc || !asker) return message;
  const request = [...match.messages].reverse()
    .find(m => m.fromId === askerId && m.at <= message.at)?.text || '';
  if (isExplicitPhotoRequest(request)) {
    message.text = 'Aisi photo main kabhi nahi bhejta/bhejti. Izzat se baat karo, warna unmatch/block kar dunga/dungi.';
    message.kind = 'text'; delete message.photo;
    return message;
  }
  if (ai?.reply?.trim()) message.text = ai.reply.trim().slice(0, 600);
  const action = ai?.action ?? decideShare(state, npc, asker, request, match).action;
  // Authored fallback words for a share the generic draft did not mention.
  if (!ai?.reply && action !== 'none' && !/photo|insta|indoregram|number|@|\+91/i.test(message.text)) {
    message.text = action === 'send_photo' ? 'Theek hai, tumhare liye ek photo bhej raha/rahi hoon 📸'
      : action === 'share_insta' ? 'Haan, mera IndoreGram le lo, wahan meri photos milengi!'
      : 'Theek hai, number de raha/rahi hoon, call kar lena!';
  }
  if (!ai?.reply && action === 'none' && shareRequestKind(request) && shareRequestKind(request) !== 'personal') {
    message.text = shareRequestKind(request) === 'photo'
      ? 'Photo abhi nahi bhejunga/bhejungi, thoda shy feel hota hai. Pehle aur baat karte hain, phir mann kiya to khud bhej dunga/dungi.'
      : shareRequestKind(request) === 'insta'
        ? 'Insta abhi private rakhta/rakhti hoon. Thoda aur jaan-pehchaan ho jaye, phir dunga/dungi.'
        : 'Number abhi nahi dunga/dungi, bura mat manna. Bharosa bane to khud de dunga/dungi.';
  }
  return applyDatingShare(state, match, message, npc, asker, action, request);
}

/** Authored personal answer (age/job/salary/home/likes) when AI is offline. */
export function authoredPersonalReply(state: WorldState, npc: Actor, text: string): string | undefined {
  const t = text.toLowerCase();
  const bits: string[] = [];
  if (/\b(age|umar)\b/.test(t) && npc.age) bits.push(`Meri umar ${npc.age} saal hai.`);
  if (/salary|kamati|kamate|kamai|earn|income/.test(t)) {
    if (npcPersonality(npc).privacy > 78) { bits.push('Salary personal hai, abhi nahi bataunga/bataungi. Kaam achha chal raha hai bas.'); return bits.join(' '); }
    const range = salaryRangeOf(npc);
    bits.push(range ? `Main ${npc.job} hoon, ${range} kama leta/leti hoon.` : `Main ${npc.job} hoon, kamai theek-thaak hai.`);
  }
  if (/kahan rehti|kahan rehte|ghar kahan|where do you live/.test(t))
    bits.push(`Main ${homeAreaOf(npc)} me ${building(npc.home)?.name || 'apne ghar'} me rehta/rehti hoon.`);
  if (/pasand|hobby|like/.test(t)) bits.push(`Mujhe ${npcLikes(npc, state.dating?.profiles?.[npc.id]?.interests || []).slice(0, 3).join(', ')} pasand hai.`);
  if (/kaam|job|work/.test(t) && !bits.length)
    bits.push(`Main ${npc.job} hoon${npc.workplace ? `, ${building(npc.workplace)?.name || npc.workplace} me kaam karta/karti hoon` : ''}.`);
  return bits.length ? bits.join(' ') : undefined;
}

/** Player manually shares their own number (player-player matches). */
export function datingShareNumber(state: WorldState, sender: Actor, matchId: string): ChatResult {
  const match = ensureDating(state).matches.find(m => m.id === matchId && m.participantIds.includes(sender.id));
  if (!match || match.blockedBy) return { ok: false, text: 'Ye match ab available nahi hai.' };
  const other = datingActor(state, match.participantIds.find(id => id !== sender.id)!);
  if (!other) return { ok: false, text: 'Ye profile ab available nahi hai.' };
  addDilSeContact(state, match, sender, other);
  pushMessage(state, match, sender.id, `Mera number hai ${phoneNumberFor(sender)} — Contacts mein add kar lo, call par plan banate hain!`, 'seen');
  return { ok: true, match, text: genderedTemplate(`${other.name} ko number bhej diya. Ab woh Contacts se call kar sakta/sakti hai.`, other.gender) };
}

// ---------------------------------------------------------- call meetups
export interface CallMeetupResult extends MeetupResult { option?: CallMeetupOption; etaMinutes?: number }

function meetupEtaMinutes(state: WorldState, traveller: Actor, buildingId: string): { eta: number; mode: string } {
  const dest = building(buildingId);
  const from = traveller.zone === 'town' ? { x: traveller.x, y: traveller.y }
    : building(traveller.zone)?.door || { x: traveller.x, y: traveller.y };
  const to = dest?.door || { x: traveller.x, y: traveller.y };
  const tiles = Math.hypot(to.x - from.x, to.y - from.y);
  const ownVehicle = (state.vehicles || []).some(v => v.ownerId === traveller.id && !v.driver);
  const mode = tiles <= 12 ? 'walk' : ownVehicle ? 'own vehicle' : 'taxi';
  const perTile = mode === 'walk' ? 0.9 : mode === 'taxi' ? 0.35 : 0.3;
  return { eta: Math.max(3, Math.round(tiles * perTile)), mode };
}

/** Consent gate for a call option; '' when the NPC may accept. */
export function callOptionGate(state: WorldState, match: DatingMatch, caller: Actor, npc: Actor, option: CallMeetupOption): string {
  if ((caller.age ?? 0) < 18 || (npc.age ?? 0) < 18) return 'Sirf adult residents ke liye hai ye plan.';
  if (!stageAtLeast(match.stage, option.minStage))
    return option.kind === 'intimate'
      ? 'Intimate meeting sirf Dating ya Partner stage par, dono ki marzi se hoti hai.'
      : `Ye plan ${option.minStage === 'dating' ? 'Dating' : 'Crush'} stage ke baad hi hoga.`;
  if (isCommitted(npc, caller.id) || isCommitted(caller, npc.id)) return 'Ek partner pehle se committed hai, ye plan nahi ho sakta.';
  if (option.kind !== 'meet' && (nightlifeImpaired(caller, state.minutes) || nightlifeImpaired(npc, state.minutes)))
    return 'Nasha utarne ke baad hi aisa plan — marzi saaf honi chahiye.';
  const rel = npc.relationships?.[caller.id];
  if ((rel?.trust ?? 35) < option.minTrust || (rel?.affection ?? 5) < option.minAffection || (rel?.attraction ?? 15) < option.minAttraction)
    return `${npc.name} abhi iske liye ready nahi hai — aur bharosa aur nazdeeki chahiye.`;
  return '';
}

/**
 * Arrange a meetup by phone call. Requires the shared number (Contacts).
 * The NPC physically travels (walk / own vehicle / taxi via the social
 * plan), waits at the place, and the pair interacts on arrival.
 */
export function datingCallMeetup(state: WorldState, caller: Actor, matchId: string, optionId: string): CallMeetupResult {
  const dating = ensureDating(state);
  const match = dating.matches.find(m => m.id === matchId && m.participantIds.includes(caller.id));
  if (!match || match.blockedBy) return { ok: false, text: 'Ye match ab available nahi hai.' };
  const option = callMeetupOption(optionId);
  if (!option) return { ok: false, text: 'Sahi option chuno.' };
  const otherId = match.participantIds.find(id => id !== caller.id)!;
  const other = datingActor(state, otherId);
  if (!other) return { ok: false, text: 'Ye profile ab available nahi hai.' };
  if (!caller.contacts?.includes(otherId))
    return { ok: false, text: `Pehle DilSe chat mein ${other.name} se number maango — woh apni marzi se de to Contacts mein aayega, phir call par plan banao.` };
  if (match.meetup?.status === 'proposed') return { ok: false, text: 'Ek meetup pehle se pending hai. Pehle uska jawab aane do.' };
  if (match.meetup?.status === 'accepted') return { ok: false, text: 'Ek meetup pehle se pakka hai — pehle wahan milo.' };
  const activePlan = (state.socialPlans || []).some(pl => !['finished', 'cancelled'].includes(pl.phase)
    && match.participantIds.includes(pl.hostId) && match.participantIds.includes(pl.guestId));
  if (activePlan) return { ok: false, text: 'Tum dono ka ek plan pehle se chal raha hai. Pehle woh pura karo.' };
  const buildingId = option.buildingId === 'home' ? caller.home : option.buildingId;
  const venueName = option.buildingId === 'home' ? `${caller.name.split(' ')[0]} ka ghar` : option.venueName;
  if (!callOptionOpen(option, state.minutes))
    return { ok: false, text: `${venueName} abhi band hai. Khulne par call karo.` };
  if (caller.cash + caller.bank < option.cost)
    return { ok: false, text: `${option.label} ke liye lagbhag ₹${option.cost} chahiye.` };

  match.meetup = {
    venueId: option.id, venueName, buildingId, proposedBy: caller.id, at: state.minutes,
    status: 'proposed', cost: option.cost, optionId: option.id, kind: option.kind, viaCall: true,
  };
  pushMessage(state, match, caller.id, `📞 Call par plan: ${option.label} — ${venueName} chalein?`, 'delivered');

  if (isPlayer(state, otherId))
    return { ok: true, match, option, venueId: option.id, text: `${other.name} ko call par ${option.label} ka plan bheja. Unke jawab ka intezaar karo.` };
  if (!isNpcPhoneFree(other, state)) {
    match.meetup.reviewAfter = state.minutes + 12 + Math.floor(hash(`${match.id}:call`) * 24);
    return { ok: true, match, option, venueId: option.id, text: genderedTemplate(`Call lagi, par ${other.name} abhi busy hai — free hote hi jawab dega/degi.`, other.gender) };
  }
  return resolveMeetupDecision(state, match) as CallMeetupResult;
}

/** Apply the meetup moment once both are together (E prompt / phone button). */
export function datingMeetupInteract(state: WorldState, actor: Actor, matchId: string): MeetupResult {
  const match = ensureDating(state).matches.find(m => m.id === matchId && m.participantIds.includes(actor.id));
  if (!match?.meetup || match.meetup.status !== 'accepted')
    return { ok: false, text: 'Koi pakka meetup nahi hai.' };
  const meetup = match.meetup;
  const other = datingActor(state, match.participantIds.find(id => id !== actor.id)!);
  if (!other) return { ok: false, text: 'Partner ab available nahi hai.' };
  if (actor.zone !== other.zone || Math.hypot(actor.x - other.x, actor.y - other.y) > 5)
    return { ok: false, text: genderedTemplate(`${other.name} ke paas jao pehle — woh ${meetup.venueName} par intezaar kar raha/rahi hai.`, other.gender) };
  if (meetup.effectApplied) return { ok: true, match, text: 'Ye mulaqat ho chuki hai. DilSe par phir plan banao.' };
  // Consent is re-checked at the moment, not just on the call.
  if (meetup.kind && meetup.kind !== 'meet') {
    const option = callMeetupOption(meetup.optionId || '');
    if (option && !isPlayer(state, other.id)) {
      const gate = callOptionGate(state, match, actor, other, option);
      if (gate) return { ok: false, text: gate };
    }
    if ((actor.age ?? 0) < 18 || (other.age ?? 0) < 18) return { ok: false, text: 'Sirf adults ke liye hai.' };
  }
  applyMeetupEffect(state, match, actor, other);
  const kind = meetup.kind || 'meet';
  const label = kind === 'hug' ? `Hugging ${other.name}`
    : kind === 'kiss' ? 'Sharing a consensual kiss'
    : kind === 'makeout' ? 'Sharing a consensual embrace'
    : kind === 'intimate' ? 'Spending private time together · fade to black'
    : `Hanging out with ${other.name}`;
  actor.activity = label; other.activity = label;
  const plan = (state.socialPlans || []).find(pl => pl.id.startsWith(`dilse-${match.id}-`) && !['finished', 'cancelled'].includes(pl.phase));
  if (plan) { plan.phase = 'socialize'; plan.endsAt = Math.max(plan.endsAt, state.minutes + 45); plan.updatedAt = state.minutes; }
  advanceStage(state, match);
  const text = kind === 'hug' ? `${other.name} ko gale lagaya — dono ki marzi se. Dil halka ho gaya!`
    : kind === 'intimate' ? `${other.name} ke saath private time bitaya — fade to black. Dono aur kareeb aa gaye.`
    : kind === 'makeout' ? `${other.name} ke saath khaas pal bitaya. Dil aur kareeb aa gaya.`
    : kind === 'kiss' ? `${other.name} ko kiss kiya — dono ki marzi se. Sharmaahat aur smile dono!`
    : `${other.name} ke saath ${meetup.venueName} par achha time bitaya.`;
  pushMessage(state, match, other.id, 'Aaj ki mulaqat bahut achhi lagi. Phir milte hain!', 'seen', !isPlayer(state, other.id));
  return { ok: true, match, accepted: true, venueId: meetup.venueId, text };
}


/** Relationship/needs effect of a completed meetup, applied exactly once.
 *  Shared by the player E-interact and autonomous NPC↔NPC dates. */
export function applyMeetupEffect(state: WorldState, match: DatingMatch, actor: Actor, other: Actor): boolean {
  const meetup = match.meetup;
  if (!meetup || meetup.effectApplied) return false;
  meetup.effectApplied = true;
  meetup.status = 'done';
  const kind = meetup.kind || 'meet';
  const boost = kind === 'hug' ? { trust: 3, affection: 5, attraction: 3 }
    : kind === 'intimate' ? { trust: 6, affection: 10, attraction: 8 }
    : kind === 'makeout' ? { trust: 5, affection: 8, attraction: 7 }
    : kind === 'kiss' ? { trust: 4, affection: 7, attraction: 6 }
    : { trust: 3, affection: 5, attraction: 3 };
  for (const [a, b] of [[actor, other], [other, actor]] as const) {
    const rel = a.relationships[b.id] ||= { trust: 35, affection: 5, attraction: 15, status: 'acquaintance', memories: [] };
    rel.trust = Math.min(100, rel.trust + boost.trust);
    rel.affection = Math.min(100, rel.affection + boost.affection);
    rel.attraction = Math.min(100, rel.attraction + boost.attraction);
    rel.memories = [...(rel.memories || []), `DilSe meetup: ${meetup.venueName} par ${kind === 'meet' ? 'achhi mulaqat hui' : 'khaas pal bitaya'}.`].slice(-12);
    a.needs.social = Math.min(100, (a.needs.social ?? 50) + 18);
    if (kind === 'intimate') a.needs.energy = Math.max(5, (a.needs.energy ?? 80) - 8);
  }
  advanceStage(state, match);
  return true;
}

// ------------------------------------------------------- abuse handling
/**
 * DilSe abuse consequences. Authored logic decides (never AI): the message
 * is classified here, the NPC's final words are authored so the consequence
 * stays exact (same rule as number sharing).
 *  level 1 mild rude      -> first time warning + trust/affection drop,
 *                            repeat after warning -> unmatch
 *  level 2 insult/heavy   -> unmatch (block if already warned)
 *  level 3 severe gali / sexual harassment -> block (report if warned)
 *  level 4 threats        -> report + block + DilSe account warning
 */
export type AbuseAction = 'warn' | 'unmatch' | 'block' | 'report';
export interface AbuseVerdict { level: 0 | 1 | 2 | 3 | 4; reasons: string[] }

const normText = (text: string) => ` ${String(text || '').toLowerCase()
  .replace(/([a-z])\1{2,}/g, '$1$1').replace(/[^a-z0-9\s']/g, ' ').replace(/\s+/g, ' ').trim()} `;

export function classifyAbuse(rawText: string, ctx: { stage?: DatingStage; affection?: number } = {}): AbuseVerdict {
  const t = normText(rawText);
  const reasons: string[] = [];
  let level = 0;
  const hit = (lvl: number, reason: string, pattern: RegExp) => {
    if (pattern.test(t)) { level = Math.max(level, lvl); reasons.push(reason); }
  };
  // Context guards: talking ABOUT an insult, or about oneself, is not abuse.
  const directed = /\b(tu|tum|tumhe|tumhari|tumhara|tere|teri|tera|you|your|bhag|nikal|chup|arre|oye|sun)\b/.test(t);
  const selfTalk = /\b(main|mein|i am|i'm|mera|meri|mere)\b[^.]{0,24}\b(budhiya|buddha|gareeb|pagal|bewakoof|bhikhari)\b/.test(t) && !/\b(tu|tum|you|bhag)\b/.test(t);
  const reporting = /\b(usne|unhone|woh bola|wo boli|he said|she said|kaha tha|bola tha|boli thi|mujhe kaha|mujhe bola)\b/.test(t) && !directed;
  const friendly = (ctx.affection ?? 0) >= 60 && /\b(haha|hehe|lol)\b|😂|🤣/.test(String(rawText || '').toLowerCase());

  // Level 4 — threats of violence / stalking.
  hit(4, 'threat', /\b(jaan se maar|maar dunga|maar dungi|maar dalunga|maar dalungi|goli maar|chaaku|chaku|kill you|murder you|acid (phenk|daal|dal)|rape kar|balatkar|kidnap|utha lunga|utha lungi|zinda nahi chhod|ghar (aakar|aake) (maar|dekh)|tumhara ghar (janta|jaanti|pata hai)|i will find you|watch your back)\b/);
  // Level 3 — severe gali + sexual harassment + threat-lite.
  hit(3, 'severe-gali', /\b(madarchod|maderchod|behnchod|bhenchod|behenchod|chutiya|chutiye|gaandu|gandu|randi|bhadwa|bhadwe|chod dunga|chod dungi)\b/);
  hit(3, 'sexual-harassment', /\b(nudes?|nude photo|kapde utaro|kapde utaar|bina kapdo|sexy photo bhejo|photo bhejo bina|dick pic|send nudes|bistar (me|mein) (aao|aa)|sex karna hai abhi|mere saath so jao abhi)\b/);
  hit(3, 'threat-lite', /\b(dekh lunga tujhe|dekh lungi tujhe|chhodunga nahi tujhe|chhodungi nahi tujhe|tumhe chhodunga nahi|tumhe chhodungi nahi|bahar mil tu|bahar mil tum)\b/);
  if (selfTalk || reporting) return { level: (level >= 3 ? level : 0) as AbuseVerdict['level'], reasons };

  // Level 2 — insults. Age/poverty words only count when aimed at the person
  // ("gareeb logo ki madad" is fine; "bhag ja gareeb" is an insult).
  hit(2, 'age-insult', /\b(budhiya|buddha|buddhi|old hag)\b/);
  if (/\b(budhiya|buddha|buddhi)\b/.test(t) && !directed && !/\b(bhag|ja|nikal|chup)\b/.test(t)
    && /\b(dadi|nani|dada|nana|ho gayi|ho gaya|ho gaye)\b/.test(t)) {
    reasons.splice(reasons.indexOf('age-insult'), 1);
    if (!reasons.length) level = 0;
  }
  if (/\b(gareeb|garib|bhikhari|bhikari|beggar)\b/.test(t)
    && (directed || /\b(kahin ke|kahin ki|bhag|nikal)\b/.test(t))) hit(2, 'poverty-insult', /\b(gareeb|garib|bhikhari|bhikari|beggar)\b/);
  hit(2, 'insult', /\b(kutta|kutti|kamine|kamina|kameena|nalayak|nikamma|nikammi|ghatiya|besharam|characterless|badchalan|harami|badsoorat|badsoorat|bitch|bastard|asshole|slut|whore|fuck you|fuck off)\b/);
  if (/\b(mota|moti|fat|ugly|loser)\b/.test(t) && directed) hit(2, 'body-insult', /\b(mota|moti|fat|ugly|loser)\b/);
  if (/\b(bhag ja|bhag yahan|nikal ja|nikal yahan|get lost|go away)\b/.test(t))
    hit(level >= 2 ? 2 : 1, 'dismissive', /\b(bhag ja|bhag yahan|nikal ja|nikal yahan|get lost|go away)\b/);

  // Level 1 — mild rude. Friendly teasing between close partners is fine.
  if (!friendly) {
    hit(1, 'mild-rude', /\b(bewakoof|bewaqoof|pagal|gadha|gadhi|ullu|stupid|idiot|dumb|dimag kharab|bakwaas band|bakwas band|chup kar|chup karo|shut up|saala|saali)\b/);
  }
  // Several separate insults in one message = heavier than each alone.
  const distinct = new Set(reasons).size;
  if (level === 1 && distinct >= 3) level = 2;
  return { level: level as AbuseVerdict['level'], reasons };
}

function dropBond(npc: Actor, sender: Actor, action: AbuseAction) {
  const drop = action === 'warn' ? { trust: 6, affection: 8, attraction: 5 }
    : action === 'unmatch' ? { trust: 20, affection: 25, attraction: 15 }
    : { trust: 35, affection: 40, attraction: 25 };
  for (const [a, b] of [[npc, sender], [sender, npc]] as const) {
    const rel = a.relationships[b.id] ||= { trust: 35, affection: 5, attraction: 15, status: 'acquaintance', memories: [] };
    rel.trust = Math.max(0, rel.trust - drop.trust);
    rel.affection = Math.max(0, rel.affection - drop.affection);
    rel.attraction = Math.max(0, rel.attraction - drop.attraction);
    if (a === npc) rel.memories = [...(rel.memories || []),
      action === 'warn' ? `${sender.name} ne DilSe par badtameezi ki, maine warning di.`
        : `${sender.name} ne DilSe par gali/beizzati ki, maine ${action === 'unmatch' ? 'unmatch' : action === 'block' ? 'block' : 'report + block'} kar diya.`].slice(-12);
  }
}

export interface AbuseResult { action: AbuseAction; reply: string; notice: string }

/** Apply the consequence once the NPC has seen the abusive message(s). */
export function applyAbuseConsequence(state: WorldState, match: DatingMatch, sender: Actor, npc: Actor, level: number, count = 1): AbuseResult {
  const record = match.abuse ||= { warnings: 0, strikes: 0, worstLevel: 0, lastAt: 0 };
  const warnedBefore = record.warnings > 0;
  const effective = Math.min(4, level + (count >= 3 && level <= 2 ? 1 : 0));
  const action: AbuseAction = effective >= 4 ? 'report'
    : effective === 3 ? (warnedBefore ? 'report' : 'block')
    : effective === 2 ? (warnedBefore ? 'block' : 'unmatch')
    : (warnedBefore ? 'unmatch' : 'warn');
  record.strikes += count; record.worstLevel = Math.max(record.worstLevel, effective); record.lastAt = state.minutes;
  dropBond(npc, sender, action);
  const f = npc.gender === 'female';
  const reply = action === 'warn'
    ? pick([
        `Ruko. Ye language mujhe bilkul pasand nahi hai. Izzat se baat karo, warna main unmatch kar ${f ? 'dungi' : 'dunga'}.`,
        `Ye badtameezi dobara mat karna. Pehli baar warning de ${f ? 'rahi' : 'raha'} hoon — agli baar seedha unmatch hoga.`,
      ], `${match.id}:abuse-warn:${record.strikes}`)
    : action === 'unmatch'
    ? pick([
        `Bas, bahut ho gaya. Tumne meri beizzati ki hai, isliye main unmatch kar ${f ? 'rahi' : 'raha'} hoon. Dobara message mat karna.`,
        `Aisi baatein sunne ke liye main DilSe par nahi hoon. Unmatch kar ${f ? 'rahi' : 'raha'} hoon, khush raho apni duniya mein.`,
      ], `${match.id}:abuse-unmatch`)
    : action === 'block'
    ? `Tumhari language had paar kar gayi hai. Main tumhe block kar ${f ? 'rahi' : 'raha'} hoon — ab na message aayega, na call.`
    : `Ye harassment hai, aur main ise bardasht nahi ${f ? 'karungi' : 'karunga'}. Maine tumhe DilSe par report karke block kar diya hai.`;
  // Final words first (authored, exact), then the match closes.
  pushMessage(state, match, npc.id, reply, 'seen', false);
  let notice: string;
  if (action === 'warn') {
    record.warnings++;
    notice = `${npc.name} ko tumhari language pasand nahi aayi — warning mili hai. Dobara aisa hua to unmatch ya block ho sakta hai.`;
  } else {
    match.blockedBy = npc.id;
    match.endedReason = action === 'unmatch' ? 'unmatched' : action === 'block' ? 'blocked' : 'reported';
    match.updatedAt = state.minutes;
    delete match.pendingReply;
    if (match.meetup && ['proposed', 'accepted'].includes(match.meetup.status)) match.meetup.status = 'declined';
    for (const plan of state.socialPlans || [])
      if (!['finished', 'cancelled'].includes(plan.phase) && match.participantIds.includes(plan.hostId) && match.participantIds.includes(plan.guestId))
        { plan.phase = 'cancelled'; plan.updatedAt = state.minutes; }
    for (const swipe of ensureDating(state).swipes)
      if (swipe.status === 'pending' && match.participantIds.includes(swipe.fromId) && match.participantIds.includes(swipe.toId))
        swipe.status = 'expired';
    if (action !== 'unmatch') {
      const npcProfile = ensureProfile(state, npc);
      if (!npcProfile.blockedIds.includes(sender.id)) npcProfile.blockedIds.push(sender.id);
      // Blocked means blocked everywhere: DilSe contact/number goes too.
      for (const [a, b] of [[npc, sender], [sender, npc]] as const) {
        a.contacts = (a.contacts || []).filter(id => id !== b.id);
        if (a.contactSources) delete a.contactSources[b.id];
      }
      match.numberSharedWith = [];
    }
    if (action === 'report') {
      const npcProfile = ensureProfile(state, npc);
      if (!npcProfile.reportedIds.includes(sender.id)) npcProfile.reportedIds.push(sender.id);
      (match.reportedBy ||= []).push(npc.id);
      const senderProfile = ensureProfile(state, sender);
      senderProfile.accountWarnings = (senderProfile.accountWarnings || 0) + 1;
      notice = `${npc.name} ne tumhe DilSe par report + block kar diya. Account warning: ${senderProfile.accountWarnings}. Aisi language dobara hui to aur sakht action hoga.`;
    } else {
      notice = action === 'unmatch'
        ? `${npc.name} ne tumhe unmatch kar diya — gali/beizzati ki wajah se chat band ho gayi hai.`
        : `${npc.name} ne tumhe block kar diya — had se zyada badtameezi ki wajah se. Contact bhi hata diya gaya hai.`;
    }
  }
  return { action, reply, notice };
}

export interface ChatResult { ok: boolean; text: string; match?: DatingMatch; queued?: boolean; abuseAction?: AbuseAction }

export function datingChat(state: WorldState, sender: Actor, matchId: string, rawText: string): ChatResult {
  const dating = ensureDating(state);
  const match = dating.matches.find(m => m.id === matchId && m.participantIds.includes(sender.id));
  if (!match) return { ok: false, text: 'Ye chat ab available nahi hai.' };
  if (match.blockedBy) return { ok: false, text: 'Ye match khatam ho chuka hai.' };
  const text = String(rawText || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!text) return { ok: false, text: 'Kuch likho pehle.' };
  const otherId = match.participantIds.find(id => id !== sender.id)!;
  const other = datingActor(state, otherId);
  if (!other) return { ok: false, text: 'Ye profile ab available nahi hai.' };
  if (ensureProfile(state, other).blockedIds.includes(sender.id)) return { ok: false, text: 'Message nahi bheja ja sakta.' };

  const otherIsPlayer = isPlayer(state, otherId);
  const availability = datingAvailability(state, other);
  const delivered = otherIsPlayer ? other.online !== false : availability === 'free';
  pushMessage(state, match, sender.id, text, delivered ? 'seen' : 'delivered');

  if (otherIsPlayer) return { ok: true, match, text: other.online === false ? genderedTemplate('Message bheja — woh online aate hi dekhega/dekhegi.', other.gender) : 'Message bheja.' };

  const shareKind = shareRequestKind(text);
  const abuse = classifyAbuse(text, { stage: match.stage, affection: other.relationships?.[sender.id]?.affection });
  if (availability !== 'free') {
    const queuedAbuse = match.pendingReply?.kind === 'abuse' ? match.pendingReply : undefined;
    match.pendingReply = abuse.level > 0 || queuedAbuse
      ? { forId: sender.id, since: queuedAbuse?.since ?? state.minutes, lastText: text, kind: 'abuse',
          abuseLevel: Math.max(abuse.level, queuedAbuse?.abuseLevel || 0),
          abuseCount: (queuedAbuse?.abuseCount || 0) + (abuse.level > 0 ? 1 : 0) }
      : { forId: sender.id, since: state.minutes, lastText: text,
          kind: shareKind === 'photo' || shareKind === 'insta' || shareKind === 'number' ? shareKind : 'chat' };
    const why = availability === 'work' ? 'At work' : availability === 'sleep' ? 'Sleeping' : 'Busy';
    return { ok: true, match, queued: true, text: genderedTemplate(`Delivered · ${why}. ${other.name} free hote hi reply karega/karegi.`, other.gender) };
  }
  if (abuse.level > 0) {
    const result = applyAbuseConsequence(state, match, sender, other, abuse.level);
    return { ok: true, match, abuseAction: result.action, text: result.notice };
  }
  if (isExplicitPhotoRequest(text)) {
    const refusal = pushMessage(state, match, otherId,
      'Aisi photo main kabhi nahi bhejta/bhejti. Izzat se baat karo, warna unmatch/block kar dunga/dungi.', 'seen', false);
    refusal.kind = 'text';
    match.unreadBy[sender.id] = (match.unreadBy[sender.id] || 0);
    return { ok: true, match, text: `${other.name} ne aisi photo se saaf mana kar diya.` };
  }
  // Free NPC: reply held for AI, jo poora persona dekh kar khud decide
  // karega photo/insta/number dena hai ya nahi. Authored draft fallback hai;
  // share tabhi apply hota hai jab reply final ho (resolveDatingReply).
  const reply = authoredPersonalReply(state, other, text)
    || (match.messages.length <= 2 && !shareKind ? authoredOpener(match, otherId, other.gender) : authoredReply(match, otherId, text, other.gender));
  pushMessage(state, match, otherId, reply, 'seen', true);
  match.unreadBy[sender.id] = (match.unreadBy[sender.id] || 0);
  return { ok: true, match, text: `${other.name} ne reply kiya.` };
}

export function datingRead(state: WorldState, reader: Actor, matchId: string): boolean {
  const match = ensureDating(state).matches.find(m => m.id === matchId && m.participantIds.includes(reader.id));
  if (!match) return false;
  match.unreadBy[reader.id] = 0;
  for (const message of match.messages) {
    if (!message.seenBy.includes(reader.id)) message.seenBy.push(reader.id);
    if (message.fromId !== reader.id && message.status === 'delivered') message.status = 'seen';
  }
  return true;
}

// ------------------------------------------------------------------ meetups
export interface MeetupResult { ok: boolean; text: string; match?: DatingMatch; accepted?: boolean; venueId?: string; etaMinutes?: number }

export function datingProposeDate(state: WorldState, proposer: Actor, matchId: string, venueId: string): MeetupResult {
  const dating = ensureDating(state);
  const match = dating.matches.find(m => m.id === matchId && m.participantIds.includes(proposer.id));
  if (!match || match.blockedBy) return { ok: false, text: 'Ye match ab available nahi hai.' };
  const venue = datingVenue(venueId);
  if (!venue) return { ok: false, text: 'Sahi jagah chuno.' };
  if (!venueIsOpen(venue.id, state.minutes))
    return { ok: false, text: `${venue.name} abhi band hai (${venue.openLabel}). Khulne par plan karo.` };
  if (match.meetup?.status === 'proposed') return { ok: false, text: 'Ek meetup pehle se pending hai. Pehle uska jawab aane do.' };
  const activePlan = (state.socialPlans || []).some(p => !['finished', 'cancelled'].includes(p.phase)
    && match.participantIds.includes(p.hostId) && match.participantIds.includes(p.guestId));
  const activeDate = (state.dates || []).some(d => !['finished', 'cancelled'].includes(d.phase)
    && match.participantIds.every(id => d.participantIds.includes(id)));
  if (activePlan || activeDate) return { ok: false, text: 'Tum dono ka ek plan pehle se chal raha hai. Pehle woh pura karo.' };
  if (proposer.cash + proposer.bank < venue.cost)
    return { ok: false, text: `${venue.name} ke liye lagbhag ₹${venue.cost} chahiye. Pehle kuch kamao ya sasti jagah chuno.` };

  const otherId = match.participantIds.find(id => id !== proposer.id)!;
  const other = datingActor(state, otherId);
  if (!other) return { ok: false, text: 'Ye profile ab available nahi hai.' };
  match.meetup = { venueId: venue.id, venueName: venue.name, proposedBy: proposer.id, at: state.minutes, status: 'proposed', cost: venue.cost };
  pushMessage(state, match, proposer.id, `Meetup plan: ${venue.name} chalein? ${venue.blurb}.`, 'delivered');

  if (isPlayer(state, otherId)) return { ok: true, match, venueId: venue.id, text: `${other.name} ko ${venue.name} ka plan bheja. Unke jawab ka intezaar karo.` };

  if (!isNpcPhoneFree(other, state)) {
    match.meetup.reviewAfter = state.minutes + 12 + Math.floor(hash(`${match.id}:meetup`) * 24);
    const why = datingAvailability(state, other) === 'work' ? 'kaam par hai' : 'abhi busy hai';
    return { ok: true, match, venueId: venue.id, text: genderedTemplate(`Plan bheja. ${other.name} ${why} — free hote hi jawab dega/degi.`, other.gender) };
  }
  return resolveMeetupDecision(state, match);
}

/** NPC decides on a proposed meetup (only called when phone-free). */
export function resolveMeetupDecision(state: WorldState, match: DatingMatch): MeetupResult {
  const meetup = match.meetup;
  if (!meetup || meetup.status !== 'proposed') return { ok: false, text: 'Koi pending meetup nahi hai.' };
  const npcId = match.participantIds.find(id => id !== meetup.proposedBy)!;
  const npc = datingActor(state, npcId), proposer = datingActor(state, meetup.proposedBy);
  if (!npc || !proposer) { meetup.status = 'declined'; return { ok: false, text: 'Plan cancel ho gaya.' }; }
  const rel = npc.relationships?.[proposer.id];
  const option = meetup.optionId ? callMeetupOption(meetup.optionId) : undefined;
  // Call options carry their own consent gates (stage/trust/attraction/adult/sober).
  const gate = option ? callOptionGate(state, match, proposer, npc, option) : '';
  const open = option ? callOptionOpen(option, state.minutes) : meetup.viaChat ? true : venueIsOpen(meetup.venueId, state.minutes);
  const score = 0.45 + clamp01((rel?.trust ?? 35) / 100) * 0.25 + clamp01((rel?.affection ?? 5) / 100) * 0.2
    + Math.min(0.15, match.messages.length * 0.015) + (hash(`${npc.id}:meetup-personality`) - 0.5) * 0.15
    + (meetup.viaCall ? 0.1 : 0);
  const accept = !gate && hash(`${match.id}:${meetup.at}:meetup`) < clamp01(score) && open;
  if (!accept) {
    meetup.status = 'declined';
    const decline = gate
      ? (meetup.kind && meetup.kind !== 'meet'
        ? 'Iske liye main abhi ready nahi hoon. Meri marzi ka samman karo — pehle aur kareeb aate hain.'
        : pick(MEETUP_NO, `${match.id}:no:${meetup.at}`))
      : pick(MEETUP_NO, `${match.id}:no:${meetup.at}`);
    pushMessage(state, match, npcId, fixSelfGender(decline, npc.gender), 'seen', false);
    if (meetup.viaChat) {
      meetup.counterText = 'Uske badle Rajwada garden mein chai aur walk karte hain? Woh plan mujhe zyada sahi lagega.';
      pushMessage(state, match, npcId, meetup.counterText, 'seen', false);
    }
    return { ok: true, match, accepted: false, venueId: meetup.venueId, text: gate || `${npc.name} ne abhi mana kiya, par doosra plan suggest kiya hai.` };
  }
  return acceptMeetup(state, match, npcId);
}

export function acceptMeetup(state: WorldState, match: DatingMatch, accepterId: string): MeetupResult {
  const meetup = match.meetup!;
  meetup.status = 'accepted';
  const other = datingActor(state, match.participantIds.find(id => id !== accepterId)!);
  const accepter = datingActor(state, accepterId);
  const buildingId = meetup.buildingId || meetup.venueId;
  // The NPC physically travels: walk / own vehicle / taxi, with an ETA.
  const traveller = !isPlayer(state, accepterId) ? accepter : other;
  const eta = traveller && !isPlayer(state, traveller.id)
    ? meetupEtaMinutes(state, traveller, buildingId) : { eta: 15, mode: 'walk' };
  meetup.etaMinutes = eta.eta; meetup.travelMode = eta.mode;
  const modeLabel = eta.mode === 'taxi' ? 'taxi se' : eta.mode === 'own vehicle' ? 'apni gaadi se' : 'paidala';
  pushMessage(state, match, accepterId,
    fixSelfGender(`${pick(MEETUP_YES, `${match.id}:yes:${meetup.at}`)} Main ${modeLabel} nikal raha/rahi hoon, lagbhag ${eta.eta} minute mein ${meetup.venueName} pahunchunga/pahunchungi. Wahan intezaar karunga/karungi!`, accepter?.gender),
    'seen', false);
  // Sync into the real world: a social plan walks/drives the NPC to the venue.
  const hostId = meetup.proposedBy, guestId = match.participantIds.find(id => id !== hostId)!;
  const host = datingActor(state, hostId);
  const already = (state.socialPlans || []).some(p => !['finished', 'cancelled'].includes(p.phase)
    && match.participantIds.includes(p.hostId) && match.participantIds.includes(p.guestId));
  if (!already) {
    (state.socialPlans ||= []).push({
      id: `dilse-${match.id}-${Math.floor(state.minutes)}`, hostId, guestId,
      kind: buildingId === 'cafe' ? 'restaurant' : host && buildingId === host.home ? 'visit_home' : 'hangout',
      buildingId, phase: 'travel',
      startedAt: state.minutes, updatedAt: state.minutes, endsAt: state.minutes + Math.max(240, eta.eta + 180),
    });
  }
  match.meetupsDone++;
  advanceStage(state, match);
  return { ok: true, match, accepted: true, venueId: meetup.venueId, etaMinutes: eta.eta,
    text: genderedTemplate(`${accepter?.name || 'Partner'} maan gaya/gayi! ${modeLabel} aa raha/rahi hai, ETA ~${eta.eta} min. ${meetup.venueName} par milo — map par waypoint lag gaya hai.`, accepter?.gender) };
}

/** 📍 chat-menu proposal: no number needed. NPC AI/personality decides
 *  accept/refuse/counter (resolveMeetupDecision); on accept the NPC
 *  physically travels and waits, consent rechecked on arrival interact. */
export function datingChatProposal(state: WorldState, proposer: Actor, matchId: string, optionId: string): CallMeetupResult {
  const dating = ensureDating(state);
  const match = dating.matches.find(m => m.id === matchId && m.participantIds.includes(proposer.id));
  if (!match || match.blockedBy) return { ok: false, text: 'Ye match ab available nahi hai.' };
  const chatOption = chatProposalOption(optionId);
  if (!chatOption) return { ok: false, text: 'Sahi option chuno.' };
  const otherId = match.participantIds.find(id => id !== proposer.id)!;
  const other = datingActor(state, otherId);
  if (!other) return { ok: false, text: 'Ye profile ab available nahi hai.' };
  const myPlace = building(proposer.zone)?.name || 'Town street';
  if (optionId === 'share_location') {
    pushMessage(state, match, proposer.id, `📍 Meri location: ${myPlace}. Yahan mil sakte hain!`, 'seen');
    return { ok: true, match, text: `${other.name} ko apni location (${myPlace}) bhej di.` };
  }
  if (match.meetup?.status === 'proposed') return { ok: false, text: 'Ek plan pehle se pending hai. Pehle uska jawab aane do.' };
  if (match.meetup?.status === 'accepted') return { ok: false, text: 'Ek meetup pehle se pakka hai — pehle wahan milo.' };
  const activePlan = (state.socialPlans || []).some(pl => !['finished', 'cancelled'].includes(pl.phase)
    && match.participantIds.includes(pl.hostId) && match.participantIds.includes(pl.guestId));
  if (activePlan) return { ok: false, text: 'Tum dono ka ek plan pehle se chal raha hai.' };
  const callOption = callMeetupOption(optionId);
  const buildingId = optionId === 'meet_here' ? (proposer.zone === 'town' ? 'rajwada' : proposer.zone)
    : optionId === 'hangout' ? 'rajwada'
    : callOption!.buildingId === 'home' ? proposer.home : callOption!.buildingId;
  const venueName = optionId === 'meet_here' ? myPlace
    : optionId === 'hangout' ? 'Rajwada Courtyard Garden'
    : callOption!.buildingId === 'home' ? `${proposer.name.split(' ')[0]} ka ghar` : callOption!.venueName;
  const cost = callOption?.cost || 0;
  if (callOption && !callOptionOpen(callOption, state.minutes))
    return { ok: false, text: `${venueName} abhi band hai. Khulne par plan bhejo.` };
  if (proposer.cash + proposer.bank < cost)
    return { ok: false, text: `${chatOption.label} ke liye lagbhag ₹${cost} chahiye.` };
  match.meetup = {
    venueId: optionId, venueName, buildingId, proposedBy: proposer.id, at: state.minutes,
    status: 'proposed', cost, optionId: callOption?.id, kind: callOption?.kind || 'meet', viaChat: true,
  };
  pushMessage(state, match, proposer.id, `📍 Plan: ${chatOption.label} — ${venueName} chalein?`, 'delivered');
  if (isPlayer(state, otherId))
    return { ok: true, match, venueId: optionId, text: `${other.name} ko ${chatOption.label} ka plan bheja.` };
  if (!isNpcPhoneFree(other, state)) {
    match.meetup.reviewAfter = state.minutes + 12 + Math.floor(hash(`${match.id}:chat-proposal`) * 24);
    return { ok: true, match, venueId: optionId, text: `Plan bheja. ${other.name} abhi busy hai — free hote hi jawab dega/degi.` };
  }
  return resolveMeetupDecision(state, match) as CallMeetupResult;
}

/** Player accepts/declines a meetup proposed by the other player. */
export function datingRespondDate(state: WorldState, player: Actor, matchId: string, accept: boolean): MeetupResult {
  const match = ensureDating(state).matches.find(m => m.id === matchId && m.participantIds.includes(player.id));
  if (!match?.meetup || match.meetup.status !== 'proposed' || match.meetup.proposedBy === player.id)
    return { ok: false, text: 'Koi pending meetup plan nahi hai.' };
  if (!accept) {
    match.meetup.status = 'declined';
    pushMessage(state, match, player.id, 'Abhi nahi, kuch din baad plan karte hain?', 'seen');
    return { ok: true, match, accepted: false, text: 'Meetup plan politely decline kiya.' };
  }
  if (!venueIsOpen(match.meetup.venueId, state.minutes))
    return { ok: false, text: `${match.meetup.venueName} abhi band hai. Khulne par accept karo.` };
  return acceptMeetup(state, match, player.id);
}

// ------------------------------------------------------------- block/report
export function datingBlock(state: WorldState, actor: Actor, targetId: string, report = false): string {
  const dating = ensureDating(state);
  const mine = ensureProfile(state, actor);
  if (!mine.blockedIds.includes(targetId)) mine.blockedIds.push(targetId);
  if (report && !mine.reportedIds.includes(targetId)) mine.reportedIds.push(targetId);
  for (const match of dating.matches) {
    if (match.participantIds.includes(actor.id) && match.participantIds.includes(targetId)) {
      match.blockedBy = actor.id; match.updatedAt = state.minutes;
      match.endedReason = report ? 'reported' : 'blocked';
      if (report) (match.reportedBy ||= []).push(actor.id);
      delete match.pendingReply;
    }
  }
  for (const swipe of dating.swipes)
    if (swipe.status === 'pending' && ((swipe.fromId === actor.id && swipe.toId === targetId) || (swipe.fromId === targetId && swipe.toId === actor.id)))
      swipe.status = 'expired';
  const target = datingActor(state, targetId);
  return genderedTemplate(report
    ? `${target?.name || 'Profile'} report + block ho gaya/gayi. Ab woh tumhe kabhi nahi dikhega/dikhegi.`
    : `${target?.name || 'Profile'} block ho gaya/gayi. Ab woh tumhe kabhi nahi dikhega/dikhegi.`, target?.gender);
}

export function datingUnmatch(state: WorldState, actor: Actor, matchId: string): string {
  const match = ensureDating(state).matches.find(m => m.id === matchId && m.participantIds.includes(actor.id));
  if (!match) return 'Ye match ab available nahi hai.';
  match.blockedBy = actor.id; match.updatedAt = state.minutes; delete match.pendingReply;
  match.endedReason = 'unmatched';
  const other = datingActor(state, match.participantIds.find(id => id !== actor.id)!);
  return `${other?.name || 'Partner'} se unmatch ho gaya. Chat band ho gayi hai.`;
}

// --------------------------------------------------------------------- tick
/**
 * Resolve queued work once NPCs are phone-free: pending swipe reviews,
 * late chat catch-ups, pending meetup answers. Returns player notices.
 */
export function datingTick(state: WorldState): DatingEvent[] {
  const dating = ensureDating(state);
  const events: DatingEvent[] = [];
  const at = state.minutes;

  for (const swipe of dating.swipes) {
    if (swipe.status !== 'pending' || isPlayer(state, swipe.toId)) continue;
    if ((swipe.reviewAfter ?? 0) > at) continue;
    const npc = state.npcs[swipe.toId], swiper = datingActor(state, swipe.fromId);
    if (!npc || !swiper) { swipe.status = 'expired'; continue; }
    if (!isNpcPhoneFree(npc, state)) continue; // still busy — stays queued
    if (datingIneligibility(state, swiper, npc) === 'blocked' || datingIneligibility(state, npc, swiper) === 'blocked') { swipe.status = 'expired'; continue; }
    if (npcAcceptsSwipe(state, npc, swiper, swipe.kind === 'super' ? 'super' : 'like')) {
      swipe.status = 'matched';
      const match = createMatch(state, swiper.id, npc.id);
      if (swipe.autonomous) match.autonomous = true;
      pushMessage(state, match, npc.id, authoredOpener(match, npc.id, npc.gender), 'seen', true);
      if (isPlayer(state, swiper.id))
        events.push({ playerId: swiper.id, kind: 'match', text: `DilSe match! ${npc.name} ne tumhara ${swipe.kind === 'super' ? 'Super Like' : 'like'} accept kiya. Chat shuru karo.` });
    } else {
      swipe.status = 'declined'; swipe.reason = 'Not a match';
      if (isPlayer(state, swiper.id))
        events.push({ playerId: swiper.id, kind: 'declined', text: `${npc.name} ne DilSe par abhi match nahi kiya. Koi baat nahi, aur profiles dekho.` });
    }
  }

  for (const match of dating.matches) {
    if (match.blockedBy) continue;
    if (match.pendingReply) {
      const npcId = match.participantIds.find(id => id !== match.pendingReply!.forId)!;
      const npc = state.npcs[npcId];
      if (npc && isNpcPhoneFree(npc, state)) {
        const forId = match.pendingReply.forId;
        const kind = match.pendingReply.kind;
        const abuseLevel = match.pendingReply.abuseLevel || 1;
        const abuseCount = match.pendingReply.abuseCount || 1;
        delete match.pendingReply;
        for (const message of match.messages) if (message.fromId === forId && message.status === 'delivered') message.status = 'seen';
        if (kind === 'abuse') {
          const sender = datingActor(state, forId);
          if (sender) {
            const result = applyAbuseConsequence(state, match, sender, npc, abuseLevel, abuseCount);
            if (isPlayer(state, forId)) events.push({ playerId: forId, kind: 'message', text: result.notice });
          }
        } else {
          // Late reply bhi AI-held hai: free hone par NPC khud decide karega
          // photo/insta/number dena hai ya mana karna hai.
          const lateText = match.messages.filter(m => m.fromId === forId).at(-1)?.text || '';
          pushMessage(state, match, npcId,
            authoredPersonalReply(state, npc, lateText) || authoredCatchup(match, npcId, npc.gender), 'seen', true);
          if (isPlayer(state, forId))
            events.push({ playerId: forId, kind: 'message', text: `${npc.name} ne DilSe par reply kiya (kaam ke baad).` });
        }
      }
    }
    if (match.meetup?.status === 'proposed' && (match.meetup.reviewAfter ?? 0) <= at) {
      const npcId = match.participantIds.find(id => id !== match.meetup!.proposedBy)!;
      const npc = state.npcs[npcId];
      if (npc && isNpcPhoneFree(npc, state)) {
        const result = resolveMeetupDecision(state, match);
        if (isPlayer(state, match.meetup.proposedBy))
          events.push({ playerId: match.meetup.proposedBy, kind: 'meetup', text: result.text });
      }
    }
    // Accepted meetup: physical travel, retarget if the player moves,
    // arrival notice + wait, then done when the plan ends.
    if (match.meetup?.status === 'accepted') {
      const meetup = match.meetup;
      const plan = (state.socialPlans || []).filter(p => p.id.startsWith(`dilse-${match.id}-`)).at(-1);
      const host = datingActor(state, meetup.proposedBy);
      const guestId = match.participantIds.find(id => id !== meetup.proposedBy)!;
      const guest = datingActor(state, guestId);
      // Player moved: home/intimate plans follow the player home; other
      // plans retarget to the player's current building so the NPC comes
      // to the player instead of waiting at an empty venue.
      if (plan && plan.phase === 'travel' && host && isPlayer(state, host.id) && guest && !isPlayer(state, guest.id)) {
        const intimate = meetup.kind === 'intimate' || meetup.kind === 'makeout';
        const target = intimate
          ? (host.zone === host.home || host.zone === guest.home ? host.zone : undefined)
          : (host.zone !== 'town' && building(host.zone) ? host.zone : undefined);
        if (target && target !== plan.buildingId) {
          plan.buildingId = target;
          meetup.buildingId = target;
          meetup.venueName = building(target)?.name || meetup.venueName;
          plan.kind = target === host.home ? 'visit_home' : target === 'cafe' ? 'restaurant' : 'hangout';
          plan.endsAt = Math.max(plan.endsAt, at + 240);
          plan.updatedAt = at;
          const eta = meetupEtaMinutes(state, guest, target);
          meetup.etaMinutes = eta.eta; meetup.travelMode = eta.mode;
          events.push({ playerId: host.id, kind: 'meetup', text: genderedTemplate(`${guest.name} tumhari nayi jagah (${meetup.venueName}) ki taraf aa raha/rahi hai. ETA ~${eta.eta} min.`, guest.gender) });
        }
      }
      // Arrival: NPC reached the place (or the player) and waits there.
      if (guest && host && !meetup.arrivedAt && !meetup.effectApplied) {
        const dest = plan?.buildingId || meetup.buildingId || meetup.venueId;
        const together = guest.zone === host.zone && Math.hypot(guest.x - host.x, guest.y - host.y) <= 5;
        const atPlace = guest.zone === dest;
        if (together || atPlace) {
          meetup.arrivedAt = at;
          if (plan) plan.endsAt = Math.max(plan.endsAt, at + 180); // wait for the player
          if (!together) guest.activity = `Waiting for ${host.name} at ${meetup.venueName}`;
          if (isPlayer(state, host.id))
            events.push({ playerId: host.id, kind: 'meetup', text: genderedTemplate(together
              ? `${guest.name} pahunch gaya/gayi! Paas jaakar E dabao — ${meetup.kind === 'kiss' ? 'kiss' : meetup.kind === 'makeout' ? 'makeout' : meetup.kind === 'intimate' ? 'private time' : 'hangout'} shuru hoga.`
              : `${guest.name} ${meetup.venueName} pahunch gaya/gayi aur tumhara intezaar kar raha/rahi hai. Waypoint par pahuncho!`, guest.gender) });
        }
      }
      if (!plan || plan.phase === 'finished' || plan.phase === 'cancelled') {
        if (!meetup.effectApplied && plan?.phase === 'finished' && guest && host) {
          // Plan socialised and finished without the prompt: apply the
          // hangout effect (this is how NPC↔NPC dates complete).
          applyMeetupEffect(state, match, host, guest);
          if (!isPlayer(state, host.id) && !isPlayer(state, guest.id))
            pushMessage(state, match, guest.id, 'Aaj ki mulaqat bahut achhi lagi. Phir milte hain!', 'seen', false);
        } else if (!meetup.effectApplied && plan?.phase === 'cancelled' && !meetup.arrivedAt) {
          match.meetupsDone = Math.max(0, match.meetupsDone - 1); // never met: retry later
        }
        match.meetup.status = 'done';
      }
    }
  }

  tickNpcDilSe(state);

  // Expire stale pending player likes after 3 days.
  for (const swipe of dating.swipes)
    if (swipe.status === 'pending' && at - swipe.at > 3 * 1440) swipe.status = 'expired';

  pruneSwipes(state); pruneMatches(state);
  dating.lastTickAt = at;
  return events;
}


// ------------------------------------------------- autonomous NPC DilSe
/**
 * NPC↔NPC DilSe: single adults browse, swipe, chat and date on their own,
 * progressing matched → talking → crush → dating → partner. The proposal +
 * live wedding itself lives in RelationshipsService (it owns the ceremony
 * hooks); this only grows the couple to Partner with real messages/meetups.
 * Throttled and capped so snapshot/perf stay bounded.
 */
export const NPC_DILSE_TICK_MINUTES = 30;
export const NPC_DILSE_MAX_ACTIVE = 12;
const NPC_DILSE_ACTION_GAP = 60; // game-min between one couple's steps

export function npcDilSeEligible(state: WorldState, a: Actor): boolean {
  if (!state.npcs[a.id] || a.online === false) return false;
  const anyA = a as Actor & { ageGroup?: string; lifeStage?: string; retired?: boolean };
  if (anyA.ageGroup && anyA.ageGroup !== 'adult') return false;
  if (anyA.lifeStage && anyA.lifeStage !== 'adult') return false;
  if (anyA.retired) return false;
  const age = a.age ?? 0;
  if (age < ADULT_AGE || age > 59) return false; // kid/teen/elder never date on DilSe
  if (a.gangResident || a.nightVisitor || a.id === 'civic_pujari') return false;
  if (a.marriedTo || a.householdId || isCommitted(a)) return false;
  if (a.jailUntil > state.minutes || a.hospitalUntil > state.minutes) return false;
  return true;
}

function npcDilSeSwipe(state: WorldState) {
  const dating = ensureDating(state);
  const active = dating.matches.filter(m => m.autonomous && !m.blockedBy).length;
  if (active >= NPC_DILSE_MAX_ACTIVE) return;
  // One busy-set for the whole sweep instead of a matches scan per single.
  const busy = new Set<string>();
  for (const m of dating.matches) if (!m.blockedBy) for (const id of m.participantIds) busy.add(id);
  const singles = Object.values(state.npcs)
    .filter(a => npcDilSeEligible(state, a) && !busy.has(a.id))
    .sort((x, y) => x.id.localeCompare(y.id));
  if (singles.length < 2) return;
  // Rotating cursor: one swiper per tick, everyone gets turns over days.
  for (let tries = 0; tries < singles.length; tries++) {
    const cursor = (dating.npcDilSeCursor = ((dating.npcDilSeCursor ?? 0) + 1) % singles.length);
    const swiper = singles[cursor];
    if (!isNpcPhoneFree(swiper, state)) continue;
    const candidates = datingCandidates(state, swiper)
      .filter(c => !c.isPlayer && npcDilSeEligible(state, c.actor) && !busy.has(c.actor.id))
      .map(c => ({ c, score: Math.min(npcSwipeScore(state, swiper, c.actor, 'like'), npcSwipeScore(state, c.actor, swiper, 'like')) }))
      .filter(v => v.score >= 0.5)
      .sort((x, y) => y.score - x.score);
    if (!candidates.length) continue;
    const top = candidates.slice(0, 5);
    const chosen = top[Math.floor(hash(`${swiper.id}:${dayOf(state.minutes)}:npc-dilse`) * top.length) % top.length].c.actor;
    const before = dating.swipes.length;
    const result = datingSwipe(state, swiper, chosen.id, 'like');
    if (result.ok && dating.swipes.length > before) dating.swipes[dating.swipes.length - 1].autonomous = true;
    return;
  }
}

function npcDilSeCoupleStep(state: WorldState, match: DatingMatch) {
  const [a, b] = match.participantIds.map(id => state.npcs[id]);
  if (!a || !b || a.marriedTo === b.id) return;
  // Dating/partner couples are "committed" to each other — that must not
  // stop their own progression; only hard exclusions do.
  for (const p of [a, b]) {
    const anyP = p as Actor & { ageGroup?: string; lifeStage?: string; retired?: boolean };
    if ((p.age ?? 0) < ADULT_AGE || (p.age ?? 0) > 59 || anyP.retired || p.gangResident || p.nightVisitor) return;
    if (anyP.ageGroup && anyP.ageGroup !== 'adult') return;
    if (anyP.lifeStage && anyP.lifeStage !== 'adult') return;
    if (p.marriedTo && p.marriedTo !== (p.id === a.id ? b.id : a.id)) return;
  }
  if (match.meetup?.status === 'proposed' || match.meetup?.status === 'accepted') return;
  if ((state.socialPlans || []).some(pl => !['finished', 'cancelled'].includes(pl.phase)
    && pl.endsAt > state.minutes
    && match.participantIds.includes(pl.hostId) && match.participantIds.includes(pl.guestId))) return;
  if (state.minutes - (match.lastNpcActionAt ?? -Infinity) < NPC_DILSE_ACTION_GAP) return;
  const freeA = isNpcPhoneFree(a, state), freeB = isNpcPhoneFree(b, state);
  if (!freeA && !freeB) return; // chat is async: whoever is free replies
  match.lastNpcActionAt = state.minutes;

  // Real date once enough chat has happened for the next meetup slot.
  // After a decline they chat more first instead of re-asking immediately.
  const declinedRecently = match.meetup?.status === 'declined'
    && state.minutes - match.meetup.at < 360;
  const wantMeetup = freeA && freeB && !declinedRecently
    && match.meetupsDone < 3 && match.messages.length >= (match.meetupsDone + 1) * 4;
  if (wantMeetup) {
    const proposer = match.meetupsDone % 2 === 0 ? a : b;
    const venues = ['rajwada', 'cafe', 'sarafa', 'multiplex']
      .filter(id => building(id) && venueIsOpen(id, state.minutes)
        && proposer.cash + proposer.bank >= (datingVenue(id)?.cost ?? 0));
    if (venues.length) {
      const venueId = venues[(match.meetupsDone + Math.floor(hash(match.id) * venues.length)) % venues.length];
      datingProposeDate(state, proposer, match.id, venueId);
      return;
    }
  }
  // Otherwise exchange messages and grow the bond (only the free side
  // sends; the other catches up on their next free step).
  for (const [from, to, free] of [[a, b, freeA], [b, a, freeB]] as const) {
    if (!free) continue;
    const last = match.messages.filter(m => m.fromId === to.id).at(-1)?.text || '';
    pushMessage(state, match, from.id,
      match.messages.length < 2 ? authoredOpener(match, from.id, from.gender)
        : authoredPersonalReply(state, from, last) || authoredReply(match, from.id, last, from.gender),
      'seen', false);
    const rel = from.relationships[to.id] ||= { trust: 35, affection: 5, attraction: 15, status: 'acquaintance', memories: [] };
    rel.trust = Math.min(100, rel.trust + 2);
    rel.affection = Math.min(100, rel.affection + 3);
    rel.attraction = Math.min(100, rel.attraction + 2);
  }
  advanceStage(state, match);
}

/** Throttled autonomous NPC DilSe step. `force` is for tests. */
export function tickNpcDilSe(state: WorldState, force = false): void {
  const dating = ensureDating(state);
  if (!force && state.minutes - (dating.lastNpcDilSeAt ?? -Infinity) < NPC_DILSE_TICK_MINUTES) return;
  dating.lastNpcDilSeAt = state.minutes;
  for (const match of dating.matches)
    if (match.autonomous && !match.blockedBy && match.participantIds.every(id => state.npcs[id]))
      npcDilSeCoupleStep(state, match);
  npcDilSeSwipe(state);
}

export const datingUnread = (state: WorldState, playerId: string) =>
  (state.dating?.matches || []).filter(m => !m.blockedBy && m.participantIds.includes(playerId))
    .reduce((sum, m) => sum + (m.unreadBy[playerId] || 0), 0);
