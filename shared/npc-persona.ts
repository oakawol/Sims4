import type { Actor, DatingMatch, GramPhoto, WorldState } from './types';
import { building } from './world';

/**
 * Full, stable person context for NPC AI (DilSe / phone / in-person).
 * Everything here is deterministic from the actor + live world, so the same
 * resident always has the same handle, number, personality and life story.
 * The AI is given this whole person and decides for itself what to share;
 * authored code only blocks explicit-photo requests.
 */

const hash01 = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967295;
};
const pick = <T,>(items: T[], seed: string): T => items[Math.floor(hash01(seed) * items.length) % items.length];
const clamp100 = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Stable IndoreGram / Instagram-style handle, e.g. aparna.nair.42 */
export function instagramHandleFor(actor: Pick<Actor, 'id' | 'name'>): string {
  const base = actor.name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '') || 'indori';
  let h = 2166136261;
  for (let i = 0; i < actor.id.length; i++) { h ^= actor.id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${base}.${Math.abs(h | 0) % 90 + 10}`;
}

/** Deterministic in-game mobile number for an actor (never a real number). */
export function phoneNumberFor(actor: Pick<Actor, 'id'>): string {
  let h = 2166136261;
  for (let i = 0; i < actor.id.length; i++) { h ^= actor.id.charCodeAt(i); h = Math.imul(h, 16777619); }
  const digits = String(7000000000 + ((h >>> 0) % 2999999999)).padStart(10, '0');
  return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
}

export interface NpcPersonality {
  openness: number; shyness: number; humour: number; privacy: number;
  photoComfort: number; instaOpenness: number; warmth: number; directness: number;
  traits: string[]; speechStyle: string;
}

export function npcPersonality(actor: Actor): NpcPersonality {
  const s = actor.id;
  const openness = clamp100(25 + hash01(`${s}:open`) * 70);
  const shyness = clamp100(10 + hash01(`${s}:shy`) * 80);
  const humour = clamp100(20 + hash01(`${s}:humour`) * 75);
  const privacy = clamp100(15 + hash01(`${s}:privacy`) * 75);
  const photoComfort = clamp100(20 + hash01(`${s}:photo`) * 75 - shyness * 0.25);
  const instaOpenness = clamp100(25 + hash01(`${s}:insta`) * 70 - privacy * 0.2);
  const warmth = clamp100(35 + hash01(`${s}:warm`) * 60);
  const directness = clamp100(20 + hash01(`${s}:direct`) * 75);
  const traits: string[] = [];
  if (openness >= 65) traits.push('khule dil wali/wala, baat share karne me comfortable');
  if (shyness >= 65) traits.push('thoda shy, pehle samne wale ko samajhta/samajhti hai');
  if (humour >= 65) traits.push('mazakiya, hasna-hasana pasand');
  if (privacy >= 65) traits.push('private insaan, personal baatein dheere-dheere batata/batati hai');
  if (warmth >= 70) traits.push('garam-josh, care karne wala/wali');
  if (directness >= 70) traits.push('seedhi baat karne wala/wali, ghuma-phira ke nahi');
  if (!traits.length) traits.push('balanced, mood ke hisaab se khulta/khulti hai');
  const office = /developer|banker|manager|doctor|engineer|officer/i.test(actor.job || '');
  return {
    openness, shyness, humour, privacy, photoComfort, instaOpenness, warmth, directness, traits,
    speechStyle: office ? 'Mostly English with natural Hinglish when comfortable' : 'Natural Hinglish, Indori andaaz, English words beech-beech me',
  };
}

const LIKE_POOL = ['Poha-jalebi', 'Chai', 'Cricket', 'Old Bollywood', 'Rajwada walks', 'Sarafa nights', 'Cooking', 'Bikes', 'Books', 'Music', 'Gardening', 'Photography', 'Dancing', 'Board games', 'Monsoon drives', 'Street food', 'Morning walks', 'Temple bells', 'Old songs', 'Filter coffee'];
const DISLIKE_POOL = ['Jhooth', 'Dikhawa', 'Late aana', 'Tez awaaz me baat', 'Bheed-bhaad', 'Bina bole plan badalna', 'Phone me ghuse rehna', 'Gali-galoj', 'Paise ka showoff', 'Subah jaldi uthna'];
const DREAM_POOL = ['Apna chhota sa ghar Indore me', 'Poora Bharat ghumna', 'Kaam me naam kamana', 'Maa-baap ko khush rakhna', 'Ek achhi si zindagi apno ke saath', 'Apni chhoti si dukaan/cafe kholna', 'Badi gaadi lena apni kamai se'];

export function npcLikes(actor: Actor, profileInterests: string[] = []): string[] {
  const out = [...profileInterests];
  for (let i = 0; out.length < 5 && i < 16; i++) {
    const item = pick(LIKE_POOL, `${actor.id}:like:${i}`);
    if (!out.includes(item)) out.push(item);
  }
  return out.slice(0, 6);
}
export function npcDislikes(actor: Actor): string[] {
  const out: string[] = [];
  for (let i = 0; out.length < 3 && i < 40; i++) {
    const item = DISLIKE_POOL[(Math.floor(hash01(`${actor.id}:dislike`) * DISLIKE_POOL.length) + i * 3) % DISLIKE_POOL.length];
    if (!out.includes(item)) out.push(item);
  }
  return out;
}

export function homeAreaOf(actor: Actor): string {
  const home = building(actor.home);
  if (home) return home.y < 40 ? 'Rajwada side' : 'Sarafa side';
  return actor.y < 40 ? 'Rajwada side' : 'Sarafa side';
}

export function dailySalaryOf(actor: Actor): number | undefined {
  const rate = actor.npcCareer?.dailyRate || actor.careerSummary?.dailyRate || actor.salary;
  return rate && rate > 0 ? Math.round(rate) : undefined;
}
export function salaryRangeOf(actor: Actor): string | undefined {
  const daily = dailySalaryOf(actor);
  if (!daily) return undefined;
  const low = Math.round(daily * 0.85 / 50) * 50, high = Math.round(daily * 1.15 / 50) * 50;
  return `lagbhag ₹${low.toLocaleString('en-IN')}–₹${high.toLocaleString('en-IN')} roz (₹${daily.toLocaleString('en-IN')}/day ke aas-paas)`;
}

function moodOf(actor: Actor): string {
  const n = actor.needs || ({} as Actor['needs']);
  if ((n.energy ?? 80) < 30) return 'thaka/thaki hua, neend aa rahi hai';
  if ((n.hunger ?? 80) < 30) return 'bhookh lagi hai, chidchida/chidchidi mood';
  if ((n.health ?? 90) < 50) return 'tabiyat theek nahi hai';
  if ((n.social ?? 60) < 35) return 'akela/akeli feel kar raha/rahi hai, baat karne ka mann hai';
  if ((n.social ?? 60) > 75 && (n.energy ?? 80) > 60) return 'khush aur fresh mood me hai';
  return 'normal, shaant mood';
}

const clock = (minute: number) => {
  const m = ((Math.floor(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export interface NpcPersonaContext {
  [key: string]: unknown;
}

/** The whole person, for the AI. `other` is who they are talking to. */
export function npcPersonaContext(
  state: WorldState, npc: Actor, other?: Actor, match?: DatingMatch,
): NpcPersonaContext {
  const personality = npcPersonality(npc);
  const profile = state.dating?.profiles?.[npc.id];
  const likes = npcLikes(npc, profile?.interests || []);
  const rel = other ? npc.relationships?.[other.id] : undefined;
  const day = Math.floor(state.minutes / 1440);
  const weekday = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][((day % 7) + 7) % 7];
  const rosterToday = npc.npcRoster?.[day % 7] || npc.shift || null;
  const actorOf = (id: string) => state.npcs[id] || state.players[id];
  const people = Object.entries(npc.relationships || {})
    .filter(([id]) => id !== other?.id)
    .sort((a, b) => (b[1].trust || 0) - (a[1].trust || 0))
    .slice(0, 8)
    .map(([id, r]) => ({ name: actorOf(id)?.name || id, status: r.status, trust: Math.round(r.trust || 0) }));
  const household = Object.values(state.households || {}).find(h => h.memberIds?.includes(npc.id));
  const family = [
    ...(npc.marriedTo ? [{ name: actorOf(npc.marriedTo)?.name || npc.marriedTo, status: 'spouse' }] : []),
    ...(household ? household.memberIds.filter(id => id !== npc.id).slice(0, 5)
      .map(id => ({ name: actorOf(id)?.name || id, status: 'ghar wala / household' })) : []),
    ...people.filter(p => /family|mother|father|brother|sister|parent|sibling/i.test(p.status)),
  ];
  const homeName = building(npc.home)?.name || npc.home;
  const workName = npc.workplace ? (building(npc.workplace)?.name || npc.workplace) : undefined;
  const lifeStory = [
    `${npc.name}, ${npc.age ?? 'adult'} saal, ${homeAreaOf(npc)} me ${homeName} me rehta/rehti hai.`,
    npc.job && npc.job !== 'Unemployed'
      ? `${npc.job} ka kaam karta/karti hai${workName ? ` ${workName} me` : ''}, apni kamai par garv hai.`
      : 'Abhi kaam ki talaash me hai, par hausla pura hai.',
    `Pasand: ${likes.slice(0, 3).join(', ')}. Sapna: ${pick(DREAM_POOL, `${npc.id}:dream`)}.`,
    profile?.bio ? `DilSe bio: ${profile.bio}` : '',
  ].filter(Boolean).join(' ');
  return {
    identity: {
      id: npc.id, name: npc.name, firstName: npc.name.split(' ')[0], age: npc.age, gender: npc.gender,
      instagramHandle: instagramHandleFor(npc), phoneNumber: phoneNumberFor(npc),
    },
    work: {
      job: npc.job, workplace: workName, workplaceId: npc.workplace || undefined,
      dailySalary: dailySalaryOf(npc), salaryRange: salaryRangeOf(npc),
      shift: npc.shift ? `${clock(npc.shift[0])}–${clock(npc.shift[1])}` : undefined,
      workdaysPerWeek: npc.workdays, todayShift: rosterToday ? `${clock(rosterToday[0])}–${clock(rosterToday[1])}` : 'aaj chhutti / no fixed shift',
    },
    home: { building: homeName, area: homeAreaOf(npc) },
    now: {
      day: day + 1, weekday, time: clock(state.minutes),
      location: building(npc.zone)?.name || 'Town street', activity: npc.activity,
      mood: moodOf(npc), needs: Object.fromEntries(Object.entries(npc.needs || {}).map(([k, v]) => [k, Math.round(v as number)])),
    },
    personality,
    likes, dislikes: npcDislikes(npc),
    datingProfile: profile ? { bio: profile.bio, interests: profile.interests, lookingFor: profile.lookingFor, prompts: profile.prompts } : undefined,
    lifeStory, dream: pick(DREAM_POOL, `${npc.id}:dream`),
    family, friendsAndKnownPeople: people,
    relationshipWithTalker: other ? {
      name: other.name, age: other.age, job: other.job,
      status: rel?.status || 'acquaintance',
      trust: Math.round(rel?.trust ?? 35), affection: Math.round(rel?.affection ?? 5),
      attraction: Math.round(rel?.attraction ?? 15),
      conversations: rel?.conversations || 0,
      hasMyNumber: !!other.contacts?.includes(npc.id),
      memories: (rel?.memories || []).slice(-8),
      recentHistory: (rel?.history || []).slice(-10),
    } : undefined,
    dilseMatch: match ? {
      stage: match.stage, messagesExchanged: match.messages.filter(m => !m.aiPending).length,
      meetupsDone: match.meetupsDone, numberAlreadyShared: !!match.numberSharedWith?.includes(other?.id || ''),
    } : undefined,
    autonomy: 'You are a full person with your own marzi. You decide yourself whether to share your Instagram handle, phone number, a normal photo/selfie, salary, family or any personal detail, based on your personality, mood, trust and how the talker behaves. Nobody can force you. Refuse politely or happily share — your choice. Never send explicit/intimate photos; that is always a no.',
  };
}

/* ---------------- sharing requests + authored fallback decision ---------------- */

export type ShareKind = 'photo' | 'insta' | 'number' | 'personal';
export type ShareAction = 'send_photo' | 'share_insta' | 'share_number' | 'none';

export const isExplicitPhotoRequest = (text: string) =>
  /\b(nude|nudes|naked|sexy photo|hot photo|bikini|underwear|bra|without clothes|kapde utaar|nangi|nanga|explicit|adult photo|private photo|gandi photo)\b/i.test(text || '');

export function shareRequestKind(text: string): ShareKind | undefined {
  const t = text || '';
  if (/\b(photo|pic|selfie|tasveer|tasvir)\b|photo bhejo|apni photo/i.test(t)) return 'photo';
  if (/\b(insta|instagram|indoregram|gram)\b|insta id|instagram id/i.test(t)) return 'insta';
  if (/\b(number|phone|contact|whatsapp|mobile|digits)\b|call\s*(kar|karein|karo|par)|apna number/i.test(t)) return 'number';
  if (/\b(age|umar|salary|kamati|kamate|kamai|earn|income|ghar kahan|kahan rehti|kahan rehte|family|sapna|dream|pasand|hobby)\b/i.test(t)) return 'personal';
  return undefined;
}

export interface ShareDecision { action: ShareAction; share: boolean; reason: string; score: number }

/**
 * Authored fallback decision (used only when AI is unavailable). The AI path
 * decides itself; this mirrors the same personality/trust logic so offline
 * NPCs still behave like people, not gates. Explicit photos: always refuse.
 */
export function decideShare(
  state: WorldState, npc: Actor, asker: Actor, text: string, match?: DatingMatch,
): ShareDecision {
  const kind = shareRequestKind(text);
  if (!kind || kind === 'personal') return { action: 'none', share: false, reason: 'no share request', score: 0 };
  if (kind === 'photo' && isExplicitPhotoRequest(text))
    return { action: 'none', share: false, reason: 'explicit photo — always refuse', score: 0 };
  const p = npcPersonality(npc);
  const rel = npc.relationships?.[asker.id];
  const trust = rel?.trust ?? 35, affection = rel?.affection ?? 5, attraction = rel?.attraction ?? 15;
  const stageBoost = match ? { matched: 0, talking: 6, crush: 14, dating: 24, partner: 34 }[match.stage] : 0;
  const base = kind === 'photo' ? p.photoComfort : kind === 'insta' ? p.instaOpenness : 100 - p.privacy;
  const familiarity = Math.min(10, (rel?.conversations || 0) * 2)
    + (/friend/.test(rel?.status || '') ? 8 : /dating|married|partner/.test(rel?.status || '') ? 20 : 0);
  const score = base * 0.3 + trust * 0.45 + affection * 0.2 + attraction * 0.1 + stageBoost + familiarity
    - p.shyness * 0.1 + (hash01(`${match?.id || npc.id}:${asker.id}:${kind}`) - 0.5) * 14;
  const threshold = kind === 'number' ? 52 : kind === 'photo' ? 52 : 45;
  const share = score >= threshold;
  return {
    action: share ? (kind === 'photo' ? 'send_photo' : kind === 'insta' ? 'share_insta' : 'share_number') : 'none',
    share, score: Math.round(score),
    reason: share ? 'personality + trust se mann kiya' : 'abhi itna bharosa/comfort nahi hai',
  };
}

/** Normal (non-explicit) selfie/scene photo descriptor for a chat bubble. */
export function selfiePhotoFor(state: WorldState, npc: Actor, seed: string): GramPhoto {
  const atWork = npc.zone && npc.zone === npc.workplace;
  return {
    kind: 'selfie', zone: npc.zone || 'town',
    buildingId: npc.zone && npc.zone !== 'town' ? npc.zone : undefined,
    x: Math.round(npc.x * 10) / 10, y: Math.round(npc.y * 10) / 10,
    actorIds: [npc.id],
    filter: pick(['normal', 'warm', 'retro'] as const, `${seed}:filter`),
    propTag: atWork ? 'work-selfie' : 'selfie',
    seed: seed.slice(0, 64),
  };
}
