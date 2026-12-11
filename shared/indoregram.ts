/**
 * IndoreGram: pure shared logic (no DOM/Phaser/SQLite).
 * State stores compact GramPhoto descriptors only — never base64 images.
 * Authored Hinglish templates always work without AI keys; the server may
 * enrich captions/comments in the background via Kilo Auto.
 */
import type { Actor, GramActivityEvent, GramAiArt, GramArtShape, GramComment, GramDmMessage, GramFilter, GramPhoto, GramPost, GramProfileMeta, GramStory, IndoreGramState, WorldState } from './types';
import { building } from './world';
import { fixSelfGender, siblingAddress } from './gender-grammar';

export const GRAM_MAX_POSTS = 45;
export const GRAM_MAX_STORIES = 20;
export const GRAM_MAX_COMMENTS = 20;
export const GRAM_CAPTION_MAX = 220;
export const GRAM_COMMENT_MAX = 140;
export const GRAM_MAX_DMS = 120;
export const GRAM_MAX_DM_PER_THREAD = 30;
export const GRAM_MAX_ACTIVITY = 50;
export const GRAM_DM_MAX = 500;
export const GRAM_FILTERS: GramFilter[] = ['normal', 'warm', 'sarafa_neon', 'retro', 'noir'];
export const GRAM_MAX_DMS_PER_THREAD = GRAM_MAX_DM_PER_THREAD;

let seq = 0;
const uid = (prefix: string, at: number) => `${prefix}-${Math.floor(at).toString(36)}-${(++seq).toString(36)}-${Math.abs(hash(prefix + at + seq)) % 9973}`;
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h | 0;
}
const pick = <T,>(items: T[], seed: string): T => items[Math.abs(hash(seed)) % items.length];
const clampText = (text: unknown, max: number) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const normalizeGramFilter = (value: unknown): GramFilter =>
  GRAM_FILTERS.includes(value as GramFilter) ? value as GramFilter : 'normal';

export const GRAM_AI_ART_MAX_SHAPES = 18;
export const GRAM_AI_ART_MAX_BYTES = 1100;
const HEX = /^#[0-9a-fA-F]{6}$/;
const clampCoord = (v: unknown) => Math.round(Math.max(0, Math.min(100, Number(v) || 0)) * 10) / 10;

/** Validate AI vector art: hex fills, 0..100 grid, max 18 shapes, <=1100 bytes. */
export function sanitizeGramAiArt(input: unknown): GramAiArt | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  let bytes = 0;
  try { bytes = new TextEncoder().encode(JSON.stringify(input)).length; } catch { return undefined; }
  const raw = input as { bg?: unknown; shapes?: unknown };
  // Oversized payloads are rejected, except extra shapes beyond the cap
  // are simply truncated (normalized art is byte-checked again below).
  if (bytes > GRAM_AI_ART_MAX_BYTES && !(Array.isArray(raw.shapes) && raw.shapes.length > GRAM_AI_ART_MAX_SHAPES && bytes <= 5000)) return undefined;
  if (typeof raw.bg !== 'string' || !HEX.test(raw.bg) || !Array.isArray(raw.shapes)) return undefined;
  const shapes: GramArtShape[] = [];
  for (const item of raw.shapes.slice(0, GRAM_AI_ART_MAX_SHAPES)) {
    const shape = item as { t?: unknown; coords?: unknown; fill?: unknown };
    if (!shape || !['r', 'c', 'p'].includes(String(shape.t))) continue;
    if (typeof shape.fill !== 'string' || !HEX.test(shape.fill)) continue;
    if (!Array.isArray(shape.coords) || !shape.coords.every(c => Number.isFinite(Number(c)))) continue;
    const coords = shape.coords.slice(0, 12).map(clampCoord);
    if (shape.t === 'r' && coords.length < 4) continue;
    if (shape.t === 'c' && coords.length < 3) continue;
    if (shape.t === 'p' && (coords.length < 6 || coords.length % 2)) continue;
    shapes.push({ t: shape.t as GramArtShape['t'], coords: shape.t === 'r' ? coords.slice(0, 4) : shape.t === 'c' ? coords.slice(0, 3) : coords, fill: shape.fill.toLowerCase() });
  }
  if (!shapes.length) return undefined;
  const art: GramAiArt = { bg: raw.bg.toLowerCase(), shapes };
  try { if (new TextEncoder().encode(JSON.stringify(art)).length > GRAM_AI_ART_MAX_BYTES) return undefined; } catch { return undefined; }
  return art;
}

export function gramHandle(actor: Pick<Actor, 'id' | 'name'>): string {
  const base = actor.name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '') || 'indori';
  return `${base}.${Math.abs(hash(actor.id)) % 90 + 10}`;
}

export function gramRoleTag(actor: Actor): string | undefined {
  const gang = (actor as any).gangResident?.gang || (actor as any).gangCareer?.gang || actor.gang;
  if (gang) return gang === 'malwa' ? 'Malwa' : gang === 'sarafa' ? 'Sarafa Gang' : 'Gang';
  if (actor.job === 'Police officer') return 'Police';
  if (['cafe', 'poha', 'sarafa'].includes(actor.workplace) || /barista|bartender|chef|vendor/i.test(actor.job)) return 'Sarafa Vendor';
  if (actor.job && actor.job !== 'Unemployed') return actor.job;
  return 'Local';
}

/** Real building name, or Rajwada (north) / Sarafa (south) area fallback. */
export function gramLocation(actor: Pick<Actor, 'zone' | 'y'>): { location: string; buildingId?: string } {
  if (actor.zone && actor.zone !== 'town') {
    const found = building(actor.zone);
    if (found) return { location: found.name, buildingId: found.id };
  }
  return actor.y < 40 ? { location: 'Rajwada Courtyard Garden', buildingId: 'rajwada' } : { location: 'Sarafa Bazaar', buildingId: 'sarafa' };
}

export function nearbyActorIds(state: WorldState, actor: Actor, radius = 10, limit = 5): string[] {
  return [...Object.values(state.npcs), ...Object.values(state.players)]
    .filter(other => other.id !== actor.id && other.zone === actor.zone && Math.hypot(other.x - actor.x, other.y - actor.y) <= radius)
    .sort((a, b) => Math.hypot(a.x - actor.x, a.y - actor.y) - Math.hypot(b.x - actor.x, b.y - actor.y))
    .slice(0, limit).map(other => other.id);
}

export function gramPhotoForActor(state: WorldState, actor: Actor, filter: GramFilter = 'normal',
  kind?: GramPhoto['kind'], propTag?: string, seed?: string): GramPhoto {
  const { buildingId } = gramLocation(actor);
  const zoneKind: GramPhoto['kind'] = kind || (
    ['cafe', 'poha', 'sarafa'].includes(actor.zone) ? 'food'
    : ['bar', 'pub', 'nightclub'].includes(actor.zone) ? 'nightlife'
    : actor.zone === 'police' ? 'incident' : 'moment');
  return {
    kind: zoneKind, zone: actor.zone, buildingId,
    x: Math.round(actor.x * 10) / 10, y: Math.round(actor.y * 10) / 10,
    actorIds: [actor.id, ...nearbyActorIds(state, actor, 10, 3)],
    filter: normalizeGramFilter(filter), ...(propTag ? { propTag } : {}), ...(seed ? { seed: String(seed).slice(0, 64) } : {}),
  };
}

const FOOD_CAPTIONS = [
  'Sarafa ki raat aur garma-garam poha-jalebi. Indore walo, yehi asli sukh hai! #Sarafa #PohaJalebi #IndoreFood',
  'Aaj ka nashta sorted. Poha upar se jeeravan, saath me jalebi. #IndoreGram #Foodie',
  'Bhaiya ne extra sev daal diya, dil khush ho gaya. #SarafaBazaar #IndoreEats',
  'Chai, poha aur mohalle ki baatein. Aur kya chahiye zindagi me? #Rajwada #Indore',
];
const BUZZ_CAPTIONS = [
  'Rajwada ke saamne shaam kuch aur hi lagti hai. Apna Indore, apni shaan. #Rajwada #IndoreGram',
  'Mohalle me aaj badi raunak hai, sab bahar nikle hue hain. #IndoreLife #Buzz',
  'Indore ki hawa me hi kuch baat hai, roz naya scene. #MP09 #Indore',
  'Town me aaj kuch khaas chal raha hai, nazar rakho sab. #IndoreBuzz',
];
const LIFESTYLE_CAPTIONS = [
  'Slow morning, strong chai, full Indori mood. #IndoreGram #Lifestyle',
  'Kaam ke baad ki walk aur ye nazara. Din ban gaya. #IndoreLife',
  'Naya din, nayi energy. Rajwada side se sabko salaam. #MorningVibes',
  'Doston ke saath gappe aur thandi hawa. Bas yehi life hai. #Mohalla',
];
const CRIME_CAPTIONS = [
  'Rajwada side abhi police ki gaadi gayi hai, sab sambhal ke. #IndoreBuzz #StaySafe',
  'Mohalle me kuch hua hai, bheed jama hai. Police aa gayi hai. #IndoreNews',
  'Raat ko Sarafa side shor hua, sab apne ghar dhyaan se jao. #StaySafe #Indore',
];
const NIGHT_CAPTIONS = [
  'Sarafa ki raat, neon light aur doston ki toli. #Nightlife #Sarafa',
  'Aaj ki raat Indore ke naam. Music, khana aur full masti. #IndoreNights',
];
const COMMENTS = [
  'Kya baat hai bhai! 🔥', 'Indore ki shaan! ❤️', 'Mujhe bhi bula lena agli baar 😄',
  'Ye to roz ka scene hai apne mohalle ka', 'Photo ekdum mast aayi hai!',
  'Poha-jalebi dekh ke bhookh lag gayi 😋', 'Rajwada vibes hi alag hain',
  'Sambhal ke rehna sab, dhyaan rakho', 'Full Indori mood! #MP09', 'Agli baar chai meri taraf se ☕',
];
const STORY_CAPTIONS = [
  'Abhi yahin hoon, aa jao! 📍', 'Live from Indore ✨', 'Aaj ka scene kuch aisa hai',
  'Chai break ☕', 'Sarafa nights 🌙', 'Rajwada mornings ☀️',
];

function categoryFor(actor: Actor, kind: GramPhoto['kind']): GramPost['category'] {
  if (kind === 'food') return 'food';
  if (kind === 'incident' || kind === 'gang') return 'crime';
  if (kind === 'nightlife') return 'lifestyle';
  if (['cafe', 'poha', 'sarafa'].includes(actor.zone)) return 'food';
  return 'buzz';
}
function captionFor(category: GramPost['category'], kind: GramPhoto['kind'], seed: string): string {
  if (category === 'food') return pick(FOOD_CAPTIONS, seed);
  if (category === 'crime') return pick(CRIME_CAPTIONS, seed);
  if (kind === 'nightlife') return pick(NIGHT_CAPTIONS, seed);
  if (category === 'lifestyle') return pick(LIFESTYLE_CAPTIONS, seed);
  return pick(BUZZ_CAPTIONS, seed);
}

export interface GramPostInput { caption?: string; filter?: GramFilter; kind?: GramPhoto['kind']; photo?: GramPhoto; category?: GramPost['category']; at?: number; seed?: string }
export interface GramStoryInput { caption?: string; filter?: GramFilter; kind?: GramPhoto['kind']; photo?: GramPhoto; at?: number; seed?: string }

export function createGramPost(state: WorldState, author: Actor, input: GramPostInput = {}): GramPost {
  const gram = ensureIndoreGram(state, false);
  const at = input.at ?? state.minutes;
  const id = uid('gram', at);
  const basePhoto = input.photo || gramPhotoForActor(state, author, input.filter || 'normal', input.kind);
  const photo: GramPhoto = { ...basePhoto, actorIds: [...(basePhoto.actorIds || [])], seed: String(input.seed || basePhoto.seed || id).slice(0, 64) };
  const category = input.category || categoryFor(author, photo.kind);
  const { location, buildingId } = gramLocation(author);
  const npcIds = Object.keys(state.npcs).filter(id => id !== author.id);
  const fest = (state.townLife as any)?.festival;
  const festivalActive = !!fest?.active;
  const festivalTag = fest?.kind === 'garba' ? '#GarbaNight' : fest?.kind === 'diwali' ? '#IndoreDiwali' : fest?.kind === 'rangpanchami' ? '#RangpanchamiIndore' : fest?.kind ? `#${fest.kind}Indore` : '';
  const outfitCharm = festivalActive && /festival-/.test(author.outfitId || '') ? 4 : 0;
  const likeCount = (state.players[author.id] ? 2 + Math.abs(hash(author.id + at)) % 5 : 3 + Math.abs(hash(author.id + at)) % 9) + (festivalActive ? 6 + outfitCharm : 0);
  const likes = npcIds.filter((_, i) => (i + Math.abs(hash(author.id)) ) % (festivalActive ? 3 : 7) === 0).slice(0, likeCount);
  const post: GramPost = {
    id, authorId: author.id, authorName: author.name,
    isNpc: !!state.npcs[author.id], handle: gramHandle(author), roleTag: gramRoleTag(author),
    location, buildingId: photo.buildingId || buildingId, photo,
    caption: fixSelfGender(clampText((clampText(input.caption, GRAM_CAPTION_MAX) || captionFor(category, photo.kind, author.id + at)) + (festivalActive && festivalTag && !(input.caption || '').includes(festivalTag) ? ` ${festivalTag}` : ''), GRAM_CAPTION_MAX), state.npcs[author.id] ? author.gender : undefined),
    likes, comments: [], at, category,
  };
  gram.posts.unshift(post);
  if (festivalActive) {
    const profile = gram.profiles?.[author.id];
    if (profile) for (const id of npcIds.filter((_, i) => i % 9 === 0).slice(0, 3 + outfitCharm)) if (!profile.followers.includes(id)) profile.followers.push(id);
  }
  pruneIndoreGram(state);
  return post;
}

export function createGramStory(state: WorldState, author: Actor, input: GramStoryInput = {}): GramStory {
  const gram = ensureIndoreGram(state, false);
  const at = input.at ?? state.minutes;
  const { location } = gramLocation(author);
  const storyId = uid('story', at);
  const basePhoto = input.photo || gramPhotoForActor(state, author, input.filter || 'warm', input.kind);
  const story: GramStory = {
    id: storyId, authorId: author.id, authorName: author.name, handle: gramHandle(author),
    location, photo: { ...basePhoto, actorIds: [...(basePhoto.actorIds || [])], seed: String(input.seed || basePhoto.seed || storyId).slice(0, 64) },
    caption: fixSelfGender(clampText(input.caption, 120) || pick(STORY_CAPTIONS, author.id + at), state.npcs[author.id] ? author.gender : undefined),
    viewedBy: [], at, expiresAt: at + 1440,
  };
  gram.stories.unshift(story);
  pruneIndoreGram(state);
  return story;
}

export function toggleGramLike(state: WorldState, postId: string, actorId: string): boolean {
  const gram = ensureIndoreGram(state, false);
  const post = gram.posts.find(p => p.id === postId);
  if (!post || !actorId) return false;
  const index = post.likes.indexOf(actorId);
  if (index >= 0) post.likes.splice(index, 1);
  else {
    post.likes.push(actorId);
    if (actorId !== post.authorId) {
      const liker = gramActor(state, actorId);
      logGramActivity(state, { kind: 'like', actorId, targetId: post.authorId, postId: post.id, text: `${liker?.name || actorId} liked your photo` });
    }
    // Occasional NPC auto-likes when a player engages with the feed.
    if (state.players[actorId] && post.isNpc) {
      const extra = Object.keys(state.npcs).filter(id => id !== post.authorId && !post.likes.includes(id)
        && Math.abs(hash(post.id + id)) % 11 === 0).slice(0, 2);
      post.likes.push(...extra);
    }
  }
  return true;
}

export function addGramComment(state: WorldState, postId: string, author: Actor, text: string): GramComment | undefined {
  const gram = ensureIndoreGram(state, false);
  const post = gram.posts.find(p => p.id === postId);
  const clean = clampText(text, GRAM_COMMENT_MAX);
  if (!post || !clean) return undefined;
  const comment: GramComment = { id: uid('gc', state.minutes), authorId: author.id, authorName: author.name, text: clean, at: state.minutes };
  post.comments.push(comment);
  if (post.comments.length > GRAM_MAX_COMMENTS) post.comments.splice(0, post.comments.length - GRAM_MAX_COMMENTS);
  if (author.id !== post.authorId) logGramActivity(state, { kind: 'comment', actorId: author.id, targetId: post.authorId, postId: post.id, text: `${author.name} commented: ${clean.slice(0, 80)}` });
  return comment;
}

/** Short authored NPC reply when a player comments on an NPC post. */
export function gramNpcReplyText(post: GramPost, playerText: string): string {
  const seed = post.id + playerText;
  if (/poha|jalebi|khana|food|chai/i.test(playerText)) return pick(['Aa jao, poha-jalebi meri taraf se! 😋', 'Sarafa me milo, chai pakki ☕', 'Bhaiya ki dukaan ka swaad hi alag hai!'], seed);
  if (/police|crime|kya hua|safe/i.test(playerText)) return pick(['Police aa gayi hai, sab theek hai ab. Dhyaan rakho 🙏', 'Zyada tension nahi, mohalla sambhal gaya hai.'], seed);
  if (/mast|nice|badhiya|great|super/i.test(playerText)) return pick(['Dhanyavaad dost! ❤️', 'Tum bhi ek photo daalo IndoreGram par!', 'Indore hai hi aisa, har din mast!'], seed);
  return pick(['Sahi bola! 😄', 'Milte hain mohalle me, chai piyenge ☕', 'IndoreGram par bane raho, roz naya scene milega!'], seed);
}

export function pruneIndoreGram(state: WorldState): void {
  const gram = state.indoreGram;
  if (!gram) return;
  gram.posts = (gram.posts || []).slice(0, GRAM_MAX_POSTS);
  for (const post of gram.posts) {
    post.likes = [...new Set(post.likes || [])].slice(0, 60);
    post.comments = (post.comments || []).slice(-GRAM_MAX_COMMENTS);
    if (post.photo) {
      post.photo.actorIds = (post.photo.actorIds || []).slice(0, 6);
      if (!post.photo.seed) post.photo.seed = post.id; // old saves: unique per post
      if (post.photo.aiArt) post.photo.aiArt = sanitizeGramAiArt(post.photo.aiArt);
      if (post.photo.imageId && !GRAM_IMAGE_ID_RE.test(post.photo.imageId)) delete post.photo.imageId;
    }
  }
  gram.profiles ??= {}; gram.dms = (gram.dms || []).slice(-120); gram.activityLog = (gram.activityLog || []).slice(-50);
  for (const prof of Object.values(gram.profiles)) { prof.followers=[...new Set(prof.followers||[])].slice(0,80); prof.following=[...new Set(prof.following||[])].slice(0,80); }
  gram.stories = (gram.stories || []).filter(s => state.minutes < s.expiresAt).slice(0, GRAM_MAX_STORIES);
  for (const story of gram.stories) { if (story.photo && !story.photo.seed) story.photo.seed = story.id; if (story.photo?.imageId && !GRAM_IMAGE_ID_RE.test(story.photo.imageId)) delete story.photo.imageId; }
  pruneGramSocial(state);
}

/** Lazy init for old SQLite saves; seeds a lively feed on fresh worlds. */
const gramEnsuredFor = new WeakMap<WorldState, number>();
export function ensureIndoreGram(state: WorldState, seed = true): IndoreGramState {
  if (state.indoreGram && Array.isArray(state.indoreGram.posts) && Array.isArray(state.indoreGram.stories)) {
    state.indoreGram.lastNpcPostAt ??= state.minutes;
    state.indoreGram.lastNpcStoryAt ??= state.minutes;
    // Profile backfill + prune scan every resident/profile; only redo
    // them when the roster changed (load, join, birth, death). Post/story
    // creation prunes explicitly at the mutation site.
    const actorCount = Object.keys(state.npcs).length + Object.keys(state.players).length;
    if (gramEnsuredFor.get(state) !== actorCount) {
      gramEnsuredFor.set(state, actorCount);
      ensureGramSocial(state);
      pruneIndoreGram(state);
    }
    return state.indoreGram;
  }
  state.indoreGram = { posts: [], stories: [], lastNpcPostAt: state.minutes, lastNpcStoryAt: state.minutes, profiles: {}, dms: [], activityLog: [] };
  ensureGramSocial(state);
  if (!seed) return state.indoreGram;
  const npcs = Object.values(state.npcs);
  if (!npcs.length) return state.indoreGram;
  const prefer = (zones: string[], jobs: RegExp) =>
    npcs.find(n => zones.includes(n.zone) || zones.includes(n.workplace)) || npcs.find(n => jobs.test(n.job)) || pick(npcs, zones.join());
  const seeds: { author: Actor; kind: GramPhoto['kind']; filter: GramFilter; ago: number }[] = [
    { author: prefer(['sarafa', 'poha'], /vendor|barista/i), kind: 'food', filter: 'sarafa_neon', ago: 35 },
    { author: prefer(['rajwada'], /teacher|shop/i), kind: 'moment', filter: 'warm', ago: 95 },
    { author: prefer(['cafe'], /barista/i), kind: 'food', filter: 'normal', ago: 180 },
    { author: prefer(['police'], /police/i), kind: 'incident', filter: 'noir', ago: 260 },
    { author: prefer(['bar', 'pub', 'nightclub'], /bartender/i), kind: 'nightlife', filter: 'sarafa_neon', ago: 420 },
    { author: pick(npcs, 'seed-lifestyle'), kind: 'selfie', filter: 'retro', ago: 560 },
  ];
  const seen = new Set<string>();
  for (const item of seeds) {
    if (!item.author || seen.has(item.author.id + item.kind)) continue;
    seen.add(item.author.id + item.kind);
    const at = Math.max(0, state.minutes - item.ago);
    const post = createGramPost(state, item.author, { kind: item.kind, filter: item.filter, at });
    addSeedComments(state, post, 1 + Math.abs(hash(post.id)) % 2);
  }
  gramSort(state);
  for (const item of seeds.slice(0, 4)) {
    if (item.author) createGramStory(state, item.author, { filter: item.filter, kind: item.kind, at: Math.max(0, state.minutes - item.ago / 2) });
  }
  state.indoreGram.lastNpcPostAt = state.minutes;
  state.indoreGram.lastNpcStoryAt = state.minutes;
  return state.indoreGram;
}

function gramSort(state: WorldState) {
  state.indoreGram?.posts.sort((a, b) => b.at - a.at);
  state.indoreGram?.stories.sort((a, b) => b.at - a.at);
}
function addSeedComments(state: WorldState, post: GramPost, count: number) {
  const commenters = Object.values(state.npcs).filter(n => n.id !== post.authorId);
  for (let i = 0; i < count && commenters.length; i++) {
    const author = commenters[Math.abs(hash(post.id + i)) % commenters.length];
    post.comments.push({
      id: uid('gc', post.at + i), authorId: author.id, authorName: author.name,
      text: fixSelfGender(pick(COMMENTS, post.id + author.id), author.gender).replace(/\bbhai\b/i, siblingAddress((state.npcs[post.authorId] || state.players[post.authorId])?.gender)), at: Math.min(state.minutes, post.at + 12 + i * 17),
    });
  }
}

function npcPost(state: WorldState, author: Actor, kind: GramPhoto['kind'], filter: GramFilter,
  caption?: string, propTag?: string, category?: GramPost['category']): GramPost {
  const photo = gramPhotoForActor(state, author, filter, kind, propTag);
  const post = createGramPost(state, author, { photo, caption, category });
  addSeedComments(state, post, 1 + Math.abs(hash(post.id)) % 2);
  state.indoreGram!.lastNpcPostAt = state.minutes;
  return post;
}

/**
 * Throttled NPC uploader. Reactive posts for fresh incidents/clashes/news,
 * otherwise a routine post every ~50-80 game-minutes and a story every
 * ~3 game-hours. Returns true when state changed.
 */
export function tickNpcIndoreGram(state: WorldState): boolean {
  const gram = ensureIndoreGram(state);
  pruneIndoreGram(state);
  const now = state.minutes;
  const npcs = Object.values(state.npcs).filter(n => !n.jailUntil || n.jailUntil <= now);
  if (!npcs.length) return false;
  const sincePost = now - gram.lastNpcPostAt;
  const alreadyPosted = (tag: string) => gram.posts.some(p => p.photo?.propTag === tag);

  // Reactive: fresh incident -> police / witness post.
  const incident = [...(state.incidents || [])].reverse()
    .find(i => now - i.at <= 180 && !alreadyPosted(`incident:${i.id}`));
  if (incident && sincePost >= 15) {
    const author = npcs.find(n => n.job === 'Police officer' && n.zone === incident.zone)
      || npcs.filter(n => n.zone === incident.zone).sort((a, b) => Math.hypot(a.x - incident.x, a.y - incident.y) - Math.hypot(b.x - incident.x, b.y - incident.y))[0]
      || npcs.find(n => n.job === 'Police officer') || pick(npcs, incident.id);
    const photo = gramPhotoForActor(state, author, 'noir', 'incident', `incident:${incident.id}`);
    photo.zone = incident.zone; photo.x = incident.x; photo.y = incident.y;
    photo.buildingId = building(incident.zone)?.id || photo.buildingId;
    const post = createGramPost(state, author, { photo, category: 'crime' });
    post.location = building(incident.zone)?.name || post.location;
    addSeedComments(state, post, 2);
    gram.lastNpcPostAt = now;
    return true;
  }
  // Reactive: gang clash.
  const clash = [...((state.gangs as any)?.clashes || [])].reverse()
    .find((c: any) => now - c.startedAt <= 240 && !alreadyPosted(`clash:${c.id}`));
  if (clash && sincePost >= 15) {
    const member = npcs.find(n => clash.actorIds?.includes(n.id)) || npcs.find(n => (n as any).gangResident);
    if (member) {
      npcPost(state, member, 'gang', 'noir',
        pick(['Sarafa side aaj mahaul garam hai. Apna ilaaka, apni shaan. #Sarafa #IndoreGram',
          'Raat ko mohalle me halchal hai, sab apna dhyaan rakho. #IndoreBuzz'], clash.id),
        `clash:${clash.id}`, 'crime');
      return true;
    }
  }
  // Reactive: fresh town news.
  const news = (state.news || []).find(n => now - n.at <= 120 && !alreadyPosted(`news:${n.id}`));
  if (news && sincePost >= 20) {
    const author = pick(npcs, news.id);
    npcPost(state, author, 'moment', 'warm',
      `${news.title} — mohalle me yahi charcha hai! #IndoreBuzz #IndoreGram`.slice(0, GRAM_CAPTION_MAX),
      `news:${news.id}`, 'buzz');
    return true;
  }
  // Routine post every ~50-80 game-minutes (deterministic interval).
  const interval = 50 + Math.abs(hash(`gram:${Math.floor(now / 1440)}:${Math.floor(gram.lastNpcPostAt)}`)) % 31;
  if (sincePost >= interval) {
    const slot = Math.floor(now / 65);
    const foodies = npcs.filter(n => ['cafe', 'poha', 'sarafa'].includes(n.zone) || ['cafe', 'poha', 'sarafa'].includes(n.workplace));
    const night = ((now % 1440) + 1440) % 1440 >= 1140 || ((now % 1440) + 1440) % 1440 < 300;
    const nightlife = npcs.filter(n => ['bar', 'pub', 'nightclub'].includes(n.zone));
    const pool = night && nightlife.length && slot % 3 === 0 ? nightlife
      : foodies.length && slot % 2 === 0 ? foodies : npcs;
    const author = pool[Math.abs(hash(`author:${slot}`)) % pool.length];
    const kind: GramPhoto['kind'] = ['bar', 'pub', 'nightclub'].includes(author.zone) ? 'nightlife'
      : ['cafe', 'poha', 'sarafa'].includes(author.zone) ? 'food' : slot % 4 === 3 ? 'selfie' : 'moment';
    const filter = pick(GRAM_FILTERS, `filter:${slot}`);
    const weather = (state.townLife as any)?.weather?.kind;
    const caption = weather === 'rain' && slot % 3 === 1
      ? 'Indore ki baarish aur garma-garam chai. Mausam ekdum mast hai! #Baarish #IndoreGram' : undefined;
    npcPost(state, author, weather === 'rain' && caption ? 'weather' : kind, filter, caption);
    return true;
  }
  // Routine story every ~3 game-hours.
  if (now - gram.lastNpcStoryAt >= 180) {
    const author = npcs[Math.abs(hash(`story:${Math.floor(now / 180)}`)) % npcs.length];
    createGramStory(state, author, { filter: pick(GRAM_FILTERS, `story-filter:${now}`) });
    gram.lastNpcStoryAt = now;
    return true;
  }
  return false;
}

/** Compact context for optional background AI enrichment (Kilo Auto). */
export function gramAiContext(state: WorldState, nearNpcIds?: Set<string>) {
  return {
    minutes: state.minutes,
    weather: (state.townLife as any)?.weather || null,
    event: (state.townLife as any)?.event || null,
    news: (state.news || []).slice(0, 4).map(n => ({ title: n.title, at: n.at })),
    incidents: (state.incidents || []).slice(-4).map(i => ({ kind: i.kind, zone: i.zone, status: i.status, at: i.at })),
    npcs: Object.values(state.npcs).filter(n => !nearNpcIds || nearNpcIds.has(n.id)).slice(0, 12).map(n => ({
      id: n.id, name: n.name, gender: n.gender, job: n.job, zone: n.zone, location: gramLocation(n).location, activity: n.activity,
    })),
    recentCaptions: (state.indoreGram?.posts || []).slice(0, 5).map(p => p.caption),
  };
}

/** Validate + apply an AI batch; returns posts actually created. */
export function applyAiGramBatch(state: WorldState, batch: unknown): number {
  const posts = (batch as any)?.posts;
  if (!Array.isArray(posts)) return 0;
  let created = 0;
  for (const item of posts.slice(0, 3)) {
    const author = state.npcs[String(item?.authorId || '')];
    const caption = clampText(item?.caption, GRAM_CAPTION_MAX);
    if (!author || !caption) continue;
    const mode = item?.mode === 'art' ? 'art' : 'scene';
    const aiArt = mode === 'art' ? sanitizeGramAiArt(item?.aiArt) : undefined;
    const photo = gramPhotoForActor(state, author, normalizeGramFilter(item?.filter));
    if (aiArt) photo.aiArt = aiArt;
    const post = createGramPost(state, author, { caption, photo });
    const location = clampText(item?.location, 60);
    if (location) post.location = location;
    if (Array.isArray(item.comments)) {
      for (const c of item.comments.slice(0, 2)) {
        const commenter = state.npcs[String(c?.authorId || '')];
        if (commenter && commenter.id !== author.id) addGramComment(state, post.id, commenter, fixSelfGender(String(c?.text || ''), commenter.gender));
      }
    }
    created++;
  }
  if (created && state.indoreGram) state.indoreGram.lastNpcPostAt = state.minutes;
  return created;
}

/* ---------- real AI view photos (NPC scenery only) ---------- */
/** Scene/view kinds eligible for a real Gemini photo. Selfie/gang/person
 *  closeups and player camera posts always stay pixel-art. */
export const GRAM_VIEW_KINDS: GramPhoto['kind'][] = ['moment', 'food', 'weather', 'nightlife', 'incident'];
export const GRAM_IMAGE_ID_RE = /^[a-z0-9][a-z0-9-]{7,63}\.(jpg|png|webp)$/;

export interface GramViewCandidate {
  type: 'post' | 'story'; id: string; authorId: string; location: string;
  caption: string; photo: GramPhoto; at: number; aspect: '1:1' | '9:16';
}

/** Newest NPC view post/story still lacking a real photo (and not AI-art mode). */
export function gramViewCandidate(state: WorldState, attempted?: ReadonlySet<string>): GramViewCandidate | undefined {
  const gram = state.indoreGram;
  if (!gram) return undefined;
  const eligible = (authorId: string, photo?: GramPhoto) =>
    !!state.npcs[authorId] && !!photo && GRAM_VIEW_KINDS.includes(photo.kind)
    && !photo.imageId && !photo.aiArt;
  const candidates: GramViewCandidate[] = [
    ...(gram.stories || []).filter(s => state.minutes < s.expiresAt && eligible(s.authorId, s.photo) && !attempted?.has(s.id))
      .map(s => ({ type: 'story' as const, id: s.id, authorId: s.authorId, location: s.location, caption: s.caption, photo: s.photo, at: s.at, aspect: '9:16' as const })),
    ...(gram.posts || []).filter(p => p.isNpc && eligible(p.authorId, p.photo) && !attempted?.has(p.id))
      .map(p => ({ type: 'post' as const, id: p.id, authorId: p.authorId, location: p.location, caption: p.caption, photo: p.photo, at: p.at, aspect: '1:1' as const })),
  ];
  return candidates.sort((a, b) => b.at - a.at)[0];
}

/** Attach a generated image id to its post/story; false if it vanished. */
export function attachGramImage(state: WorldState, type: 'post' | 'story', id: string, imageId: string): boolean {
  if (!GRAM_IMAGE_ID_RE.test(imageId)) return false;
  const item = type === 'post'
    ? state.indoreGram?.posts.find(p => p.id === id)
    : state.indoreGram?.stories.find(s => s.id === id);
  if (!item?.photo) return false;
  item.photo.imageId = imageId;
  return true;
}

/* ---------- social graph, DMs, AI autonomy ---------- */
const GRAM_BIOS = [
  'Indore wala dil, chai pehle baatein baad mein ☕ #MP09',
  'Rajwada vibes, Sarafa nights ✨ Apna Indore, apni shaan',
  'Poha-jalebi enthusiast 😋 Mohalle ki har khabar yahin',
  'Kaam, dost aur Indore ki hawa. Bas yehi life hai 🌿',
  'Slow mornings, strong chai, full Indori mood ☀️',
  'Sarafa se Rajwada tak, har gali apni lagti hai 🏠',
];
export function gramBioFor(actor: Actor): string {
  const role = gramRoleTag(actor);
  const base = pick(GRAM_BIOS, actor.id + actor.name);
  return fixSelfGender(role && role !== 'Local' ? `${role} · ${base}` : base, actor.gender).slice(0, 160);
}

/** Lazy backfill profiles/dms/activity for old saves; sparse deterministic
 *  seed follows (colleagues/neighbours) so follower counts feel alive. */
export function ensureGramSocial(state: WorldState): IndoreGramState {
  const gram = state.indoreGram!;
  gram.profiles ??= {};
  gram.dms ??= [];
  gram.activityLog ??= [];
  const actors = [...Object.values(state.npcs), ...Object.values(state.players)];
  const fresh: Actor[] = [];
  for (const actor of actors) {
    const existing = gram.profiles[actor.id];
    if (!existing) {
      gram.profiles[actor.id] = {
        actorId: actor.id, handle: gramHandle(actor), bio: gramBioFor(actor),
        verified: /mayor/i.test(actor.job) || undefined,
        followers: [], following: [],
      };
      fresh.push(actor);
    } else {
      existing.handle ||= gramHandle(actor);
      existing.bio ||= gramBioFor(actor);
      existing.followers ??= []; existing.following ??= [];
    }
  }
  // Deterministic sparse seed follows for newly-created NPC profiles only,
  // so unfollows by real users are never resurrected on reload.
  const ids = actors.map(a => a.id);
  for (const actor of fresh) {
    if (!state.npcs[actor.id] || ids.length < 2) continue;
    const want = 4 + Math.abs(hash(`follow-count:${actor.id}`)) % 6;
    // Deterministic stride picks instead of sorting the whole town by
    // hash per new profile: at 450 residents the sort was O(n^2 log n)
    // with a hash in the comparator and stalled the first gram tick.
    const start = Math.abs(hash(`follow:${actor.id}`)) % ids.length;
    const stride = 37 + Math.abs(hash(`follow-stride:${actor.id}`)) % 61;
    const ranked: string[] = [];
    for (let i = 0; ranked.length < want && i < ids.length; i++) {
      const targetId = ids[(start + i * stride) % ids.length];
      if (targetId !== actor.id && !ranked.includes(targetId)) ranked.push(targetId);
    }
    for (const targetId of ranked) {
      const mine = gram.profiles[actor.id], theirs = gram.profiles[targetId];
      if (!mine.following.includes(targetId)) mine.following.push(targetId);
      if (theirs && !theirs.followers.includes(actor.id)) theirs.followers.push(actor.id);
    }
  }
  pruneGramSocial(state);
  return gram;
}

export function pruneGramSocial(state: WorldState): void {
  const gram = state.indoreGram;
  if (!gram) return;
  const valid = new Set([...Object.keys(state.npcs), ...Object.keys(state.players)]);
  if (gram.profiles) {
    for (const [id, profile] of Object.entries(gram.profiles)) {
      if (!valid.has(id)) { delete gram.profiles[id]; continue; }
      profile.followers = [...new Set(profile.followers || [])].filter(x => valid.has(x) && x !== id).slice(0, 80);
      profile.following = [...new Set(profile.following || [])].filter(x => valid.has(x) && x !== id).slice(0, 80);
      profile.bio = clampText(profile.bio, 150);
    }
  }
  if (gram.dms) {
    gram.dms = gram.dms.filter(m => valid.has(m.fromId) && valid.has(m.toId));
    // Latest 30 per thread, then global cap 120 (newest kept).
    const perThread = new Map<string, number>();
    const kept: GramDmMessage[] = [];
    for (const m of [...gram.dms].reverse()) {
      const key = [m.fromId, m.toId].sort().join('|');
      const n = perThread.get(key) || 0;
      if (n >= GRAM_MAX_DM_PER_THREAD) continue;
      perThread.set(key, n + 1); kept.push(m);
    }
    gram.dms = kept.reverse().slice(-GRAM_MAX_DMS);
  }
  if (gram.activityLog) gram.activityLog = gram.activityLog.slice(-GRAM_MAX_ACTIVITY);
}

export function logGramActivity(state: WorldState, event: Omit<GramActivityEvent, 'id' | 'at'> & { at?: number }): GramActivityEvent | undefined;
export function logGramActivity(state: WorldState, kind: GramActivityEvent['kind'], actorId: string, targetId: string, postId?: string, text?: string): GramActivityEvent | undefined;
export function logGramActivity(state: WorldState, eventOrKind: (Omit<GramActivityEvent, 'id' | 'at'> & { at?: number }) | GramActivityEvent['kind'], actorId?: string, targetId?: string, postId?: string, text?: string): GramActivityEvent | undefined {
  const gram = ensureIndoreGram(state, false);
  const event: Omit<GramActivityEvent, 'id' | 'at'> & { at?: number } = typeof eventOrKind === 'string'
    ? (() => { const name = gramActor(state, actorId!)?.name || 'Someone';
        const fallback = eventOrKind === 'like' ? `${name} liked your photo` : eventOrKind === 'comment' ? `${name} commented on your photo`
          : eventOrKind === 'follow' ? `${name} started following you` : eventOrKind === 'dm' ? `${name} sent you a DM` : `${name} viewed your story`;
        return { kind: eventOrKind, actorId: actorId!, targetId: targetId!, postId, text: text ? clampText(text, 140) : fallback }; })()
    : eventOrKind;
  if (!event.actorId || !event.targetId || event.actorId === event.targetId) return undefined;
  const entry: GramActivityEvent = { ...event, actorName: event.actorName || gramActor(state, event.actorId)?.name || 'Someone', id: uid('ga', event.at ?? state.minutes), at: event.at ?? state.minutes };
  gram.activityLog!.push(entry);
  gram.activityLog = gram.activityLog!.slice(-GRAM_MAX_ACTIVITY);
  return entry;
}
export function gramActor(state: WorldState, id: string): Actor | undefined {
  return state.npcs[id] || state.players[id];
}
const isMinor = (actor?: Actor) => !!actor && ((actor as any).ageGroup === 'kid' || (actor as any).ageGroup === 'teen' || (typeof actor.age === 'number' && actor.age < 18));
function relationOf(state: WorldState, a: Actor, b: Actor) {
  return a.relationships[b.id] ||= { trust: 35, affection: 5, attraction: 15, status: 'acquaintance', memories: [] };
}
function nudgeRelation(state: WorldState, from: Actor, to: Actor, trust = 0, affection = 0, attraction = 0) {
  if (isMinor(from) || isMinor(to)) { trust = Math.min(trust, 1); affection = 0; attraction = 0; }
  const rel = relationOf(state, from, to);
  rel.trust = Math.max(0, Math.min(100, rel.trust + trust));
  rel.affection = Math.max(0, Math.min(100, rel.affection + affection));
  rel.attraction = Math.max(0, Math.min(100, rel.attraction + attraction));
  return rel;
}
/** Toggle follow; returns new following state, undefined if invalid. */
export function toggleGramFollow(state: WorldState, followerArg: Actor | string, targetId: string): boolean | undefined {
  const followerId = typeof followerArg === 'string' ? followerArg : followerArg.id;
  const gram = ensureIndoreGram(state, false); ensureGramSocial(state);
  const follower = gramActor(state, followerId), target = gramActor(state, targetId);
  if (!follower || !target || followerId === targetId) return undefined;
  const mine = gram.profiles![followerId], theirs = gram.profiles![targetId];
  if (!mine || !theirs) return undefined;
  if (mine.following.includes(targetId)) {
    mine.following = mine.following.filter(id => id !== targetId);
    theirs.followers = theirs.followers.filter(id => id !== followerId);
    return false;
  }
  mine.following.push(targetId);
  if (!theirs.followers.includes(followerId)) theirs.followers.push(followerId);
  logGramActivity(state, { kind: 'follow', actorId: followerId, targetId, text: `${follower.name} started following you` });
  const reciprocated = theirs.following.includes(followerId);
  nudgeRelation(state, target, follower, reciprocated ? 2 : 1, reciprocated ? 2 : 1, reciprocated ? 1 : 0);
  if (reciprocated) nudgeRelation(state, follower, target, 0, 2, 1);
  return true;
}
export function setGramFollow(state: WorldState, followerId: string, targetId: string): boolean {
  const gram = ensureIndoreGram(state, false);
  if (gram.profiles?.[followerId]?.following.includes(targetId)) return false;
  return toggleGramFollow(state, followerId, targetId) === true;
}
export interface GramDmInput { sharedPostId?: string; storyReplyText?: string }
export function viewGramStory(state: WorldState, storyId: string, viewerId: string): boolean {
  const gram = ensureIndoreGram(state, false);
  const story = gram.stories.find(s => s.id === storyId);
  if (!story || !gramActor(state, viewerId)) return false;
  if (!story.viewedBy.includes(viewerId)) {
    story.viewedBy.push(viewerId);
    if (viewerId !== story.authorId) {
      const viewer = gramActor(state, viewerId)!;
      logGramActivity(state, { kind: 'story_view', actorId: viewerId, targetId: story.authorId, storyId, text: `${viewer.name} viewed your story` });
    }
  }
  return true;
}

export interface GramSocialContext {
  observerId: string; targetId: string;
  targetPostsCount: number; observerPostsCount: number;
  likesByTargetOnObserver: number; likeRatio: number; recentLikeStreak: number;
  commentsByTargetOnObserver: number; latestComments: string[];
  storyViewsByTarget: number;
  targetFollowsObserver: boolean; observerFollowsTarget: boolean; mutualFollow: boolean;
  relationship: { trust: number; affection: number; attraction: number; status: string };
  hints: string[];
}
/** Behavioural signals of target toward observer, for AI social awareness.
 *  targetPostsCount = observer's post count (posts target could like). */
export function getGramSocialContext(state: WorldState, observerId: string, targetId: string): GramSocialContext {
  const gram = ensureIndoreGram(state, false);
  const observer = gramActor(state, observerId), target = gramActor(state, targetId);
  const observerPosts = gram.posts.filter(p => p.authorId === observerId);
  const liked = observerPosts.filter(p => p.likes.includes(targetId));
  const likeRatio = observerPosts.length ? liked.length / observerPosts.length : 0;
  // Mass-like streak: like events by target on observer within 180 game-min
  // of the most recent such event (activity log is the timestamp source).
  const likeEvents = (gram.activityLog || []).filter(e => e.kind === 'like' && e.actorId === targetId && e.targetId === observerId);
  const latestLikeAt = likeEvents.length ? Math.max(...likeEvents.map(e => e.at)) : -Infinity;
  const recentLikeStreak = likeEvents.filter(e => latestLikeAt - e.at <= 180).length;
  const comments = observerPosts.flatMap(p => p.comments.filter(c => c.authorId === targetId));
  const storyViewsByTarget = gram.stories.filter(s => s.authorId === observerId && s.viewedBy.includes(targetId)).length;
  const targetFollowsObserver = !!gram.profiles?.[targetId]?.following.includes(observerId);
  const observerFollowsTarget = !!gram.profiles?.[observerId]?.following.includes(targetId);
  const rel = observer?.relationships[targetId];
  const relationship = {
    trust: rel?.trust ?? 35, affection: rel?.affection ?? 5,
    attraction: rel?.attraction ?? 0, status: rel?.status ?? 'acquaintance',
  };
  const targetName = target?.name || targetId;
  const hints: string[] = [];
  if (observerPosts.length >= 3 && likeRatio >= 0.8) {
    hints.push(`High Interest Signal: ${targetName} liked ${liked.length}/${observerPosts.length} of your posts${storyViewsByTarget ? ' and viewed your stories' : ''} — they are clearly into you or trying to get your attention!`);
  }
  if (recentLikeStreak >= 3) hints.push(`Profile Stalker Alert: ${targetName} just liked ${recentLikeStreak} of your posts back-to-back.`);
  if (targetFollowsObserver && observerFollowsTarget) hints.push(`Mutuals: You both follow each other${liked.length || comments.length ? " and regularly hype each other's posts" : ''}.`);
  else if (targetFollowsObserver) hints.push(`${targetName} follows you, but you do not follow them back yet.`);
  if (comments.length >= 2) hints.push(`${targetName} comments on your posts often (${comments.length} comments).`);
  if (!liked.length && !comments.length && !storyViewsByTarget && !targetFollowsObserver) {
    hints.push(`Cold / Stranger: ${targetName} rarely interacts with your profile.`);
  }
  return {
    observerId, targetId,
    targetPostsCount: observerPosts.length, observerPostsCount: observerPosts.length,
    likesByTargetOnObserver: liked.length, likeRatio,
    recentLikeStreak,
    commentsByTargetOnObserver: comments.length,
    latestComments: comments.slice(-3).map(c => c.text),
    storyViewsByTarget,
    targetFollowsObserver, observerFollowsTarget,
    mutualFollow: targetFollowsObserver && observerFollowsTarget,
    relationship, hints,
  };
}

/** Send a DM. NPC recipients get a held authored reply (aiPending) that the
 *  server finalises with AI or authored fallback; players receive directly. */
export function sendGramDm(state: WorldState, fromArg: Actor | string, toId: string, text: string,
  opts: GramDmInput = {}): { ok: true; text: string; message: GramDmMessage; reply?: GramDmMessage } | undefined {
  const fromId = typeof fromArg === 'string' ? fromArg : fromArg.id;
  const gram = ensureIndoreGram(state, false);
  const from = gramActor(state, fromId), to = gramActor(state, toId);
  const clean = clampText(text, GRAM_DM_MAX);
  if (!from || !to || fromId === toId) return undefined;
  if (!clean && !opts.sharedPostId && !opts.storyReplyText) return undefined;
  if (isMinor(from) || isMinor(to)) return undefined;
  const sharedPostId = opts.sharedPostId && gram.posts.some(p => p.id === opts.sharedPostId) ? opts.sharedPostId : undefined;
  const message: GramDmMessage = {
    id: uid('dm', state.minutes), fromId, toId, text: clean || '📷 Shared a post',
    ...(sharedPostId ? { sharedPostId } : {}),
    ...(opts.storyReplyText ? { storyReplyText: clampText(opts.storyReplyText, 140) } : {}),
    at: state.minutes, seen: false,
  };
  const dup = gram.dms!.some(d => d.fromId===fromId && d.toId===toId && d.text===message.text && Math.abs(d.at-state.minutes)<=2);
  if (dup) return { ok: true, text: '', message: gram.dms!.find(d=>d.fromId===fromId&&d.toId===toId&&d.text===message.text)!, reply: undefined };
  gram.dms!.push(message);
  logGramActivity(state, 'dm', fromId, toId, sharedPostId, clean);
  let reply: GramDmMessage | undefined;
  if (state.npcs[toId]) {
    reply = {
      id: uid('dm', state.minutes), fromId: toId, toId: fromId,
      text: authoredGramDmReply(state, to, from, clean, opts),
      at: state.minutes, seen: false, aiPending: true, pendingSince: Date.now(),
    };
    gram.dms!.push(reply);
  }
  pruneIndoreGram(state);
  return { ok: true, text: 'OK', message, reply };
}

export function markGramDmSeen(state: WorldState, playerId: string, partnerId: string): number {
  const gram = ensureIndoreGram(state, false);
  let marked = 0;
  for (const dm of gram.dms || []) if (dm.toId === playerId && dm.fromId === partnerId && !dm.seen) { dm.seen = true; marked++; }
  return marked;
}

/** Authored DM reply that already "notices" likes/stalking/mutuals — the
 *  always-on fallback when AI is off, slow, or rate-limited. */
export function authoredGramDmReply(state: WorldState, npc: Actor, other: Actor, text: string,
  opts: { sharedPostId?: string; storyReplyText?: string } = {}): string {
  const ctx = getGramSocialContext(state, npc.id, other.id);
  const fem = npc.gender === 'female';
  const busy = /work|duty|shift|sleep|so raha|so rahi/i.test(npc.activity || '');
  let reply: string;
  if (opts.storyReplyText) reply = pick([
    'Story dekh li tumne? 😄 Wahi wala scene tha, mast laga mujhe bhi!',
    'Arre story reply! Haan, abhi wahi hoon, aa jao chai peene ☕',
  ], npc.id + text);
  else if (ctx.recentLikeStreak >= 3 || (ctx.observerPostsCount >= 3 && ctx.likesByTargetOnObserver === ctx.observerPostsCount))
    reply = `Arre dekha maine, meri saari ${ctx.likesByTargetOnObserver} posts like kar di tumne 😉 Kya baat hai, itna interest?`;
  else if (/rajwada|sarafa|chai|poha|jalebi|khana|food/i.test(text))
    reply = pick(['Rajwada/Sarafa ka plan banta hai, chai meri taraf se ☕ Kab milein?',
      'Poha-jalebi ki baat kar di, ab bhookh lag gayi 😋 Sarafa chalte hain kabhi!'], npc.id + text);
  else if (/hangout|milte|milna|meet|ghoom|walk/i.test(text))
    reply = ctx.mutualFollow || (ctx.relationship?.trust ?? 0) >= 50
      ? 'Pakka, milte hain! Rajwada side shaam ko? Time bata do, main aa jaungi/jaunga.'
      : 'Pehle yahin thodi baat kar lete hain, phir milne ka plan pakka karenge 😊';
  else if (/photo|pic|mast|nice|beautiful|sundar|cute/i.test(text))
    reply = pick(['Thank you! ❤️ Tumhari profile bhi mast hai, follow kar liya maine.',
      'Arre shukriya 😊 Indore hai hi itna sundar, photo khud achhi aa jati hai.'], npc.id + text);
  else if (ctx.mutualFollow)
    reply = pick(['Mutuals wali baat hi alag hai 😄 Batao, aaj ka kya scene hai?',
      'Tumhari posts roz dekhta/dekhti hoon. Aaj mohalle me kya chal raha hai?'], npc.id + text);
  else
    reply = pick(['Hii! Profile dekhi tumhari, Indore wale lagte ho 😊 Kahan se ho?',
      'Hello! Batao, Rajwada side ke ho ya Sarafa side ke?'], npc.id + text);
  if (busy) reply = `Abhi kaam par hoon, free hote hi detail me baat ${fem ? 'karungi' : 'karunga'}. ${reply}`;
  return fixSelfGender(reply.replace('jaungi/jaunga', fem ? 'jaungi' : 'jaunga').replace('dekhta/dekhti', fem ? 'dekhti' : 'dekhta'), npc.gender).slice(0, GRAM_DM_MAX);
}

export interface GramDmAiResult {
  reply: string; affectionDelta?: number; attractionDelta?: number; trustDelta?: number; shouldFollowBack?: boolean;
}
/** Finalise a held NPC DM reply with AI result (or authored when undefined):
 *  clamps deltas, applies follow-back, relationship memory. */
export function resolveGramDmReply(state: WorldState, reply: GramDmMessage, result?: GramDmAiResult): GramDmMessage {
  const npc = state.npcs[reply.fromId], other = gramActor(state, reply.toId);
  if (!npc || !other) { reply.aiPending = false; return reply; }
  const clampDelta = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : 0;
  if (result?.reply?.trim()) reply.text = fixSelfGender(clampText(result.reply, GRAM_DM_MAX), npc.gender);
  const trust = result ? clampDelta(result.trustDelta, -2, 4) : 1;
  const affection = result ? clampDelta(result.affectionDelta, -3, 5) : 1;
  const attraction = result ? clampDelta(result.attractionDelta, -3, 5) : 0;
  const rel = nudgeRelation(state, npc, other, trust, affection, attraction);
  if (result?.shouldFollowBack) setGramFollow(state, npc.id, other.id);
  const ctx = getGramSocialContext(state, npc.id, other.id);
  if (ctx.likesByTargetOnObserver >= 3 && !rel.memories.some(m => m.includes('IndoreGram posts')))
    rel.memories.push(`${other.name} liked ${ctx.likesByTargetOnObserver}/${ctx.observerPostsCount} of my IndoreGram posts and DM'd me.`);
  rel.memories = rel.memories.slice(-12);
  reply.aiPending = false;
  return reply;
}

/** Compact context for Kilo autonomous tick + DM replies. */
export function gramAutonomousContext(state: WorldState, nearNpcIds?: Set<string>) {
  const gram = ensureIndoreGram(state, false);
  const actors = [...Object.values(state.players), ...Object.values(state.npcs).filter(n => !nearNpcIds || nearNpcIds.has(n.id)).slice(0, 12)];
  return {
    minutes: state.minutes,
    weather: (state.townLife as any)?.weather || null,
    news: (state.news || []).slice(0, 3).map(n => n.title),
    posts: gram.posts.slice(0, 12).map(p => ({
      id: p.id, authorId: p.authorId, authorName: p.authorName, caption: p.caption.slice(0, 120),
      likes: p.likes.length, comments: p.comments.length, at: p.at,
    })),
    actors: actors.map(a => ({
      id: a.id, name: a.name, gender: a.gender, age: a.age, job: a.job, zone: a.zone,
      activity: a.activity, isPlayer: !!state.players[a.id],
      handle: gram.profiles?.[a.id]?.handle, followers: gram.profiles?.[a.id]?.followers.length || 0,
    })),
    socialSignals: Object.values(state.players).flatMap(player =>
      gram.posts.filter(p => p.isNpc && p.likes.includes(player.id)).slice(0, 4)
        .map(p => getGramSocialContext(state, p.authorId, player.id))
        .filter(ctx => ctx.likesByTargetOnObserver >= 2)
        .map(ctx => ({ observerId: ctx.observerId, targetId: ctx.targetId, hints: ctx.hints }))),
    recentActivity: (gram.activityLog || []).slice(-12),
  };
}

export type GramAutonomousAction =
  | { kind: 'new_post'; actorId: string; caption: string }
  | { kind: 'new_story'; actorId: string; caption: string }
  | { kind: 'mass_like'; actorId: string; targetId: string; count?: number }
  | { kind: 'follow'; actorId: string; targetId: string }
  | { kind: 'initiate_dm'; actorId: string; targetId: string; text: string }
  | { kind: 'comment'; actorId: string; postId: string; text: string };

/** Validate + apply up to 3 AI autonomous actions. Invalid ids, minors,
 *  self-actions and duplicates are dropped; strings clamped. */
export function applyGramAutonomousActions(state: WorldState, input: unknown): number {
  const gram = ensureIndoreGram(state, false);
  const actions = (input as any)?.actions;
  if (!Array.isArray(actions)) return 0;
  let applied = 0;
  for (const raw of actions.slice(0, 3)) {
    const actor = state.npcs[String(raw?.actorId || '')];
    if (!actor || isMinor(actor)) continue;
    const kind = String(raw?.kind || '');
    if (kind === 'new_post' || kind === 'new_story') {
      const caption = clampText(raw.caption, kind === 'new_post' ? GRAM_CAPTION_MAX : 120);
      if (!caption) continue;
      if (kind === 'new_post') { createGramPost(state, actor, { caption }); gram.lastNpcPostAt = state.minutes; }
      else { createGramStory(state, actor, { caption }); gram.lastNpcStoryAt = state.minutes; }
      applied++;
    } else if (kind === 'mass_like') {
      const target = gramActor(state, String(raw.targetId || ''));
      if (!target || target.id === actor.id || isMinor(target)) continue;
      const count = Math.max(2, Math.min(5, Math.round(Number(raw.count) || 3)));
      const posts = gram.posts.filter(p => p.authorId === target.id && !p.likes.includes(actor.id)).slice(0, count);
      if (!posts.length) continue;
      for (const post of posts) { post.likes.push(actor.id); logGramActivity(state, 'like', actor.id, target.id, post.id); }
      nudgeRelation(state, actor, target, 1, 2, 2);
      applied++;
    } else if (kind === 'follow') {
      const target = gramActor(state, String(raw.targetId || ''));
      if (!target || target.id === actor.id || isMinor(target)) continue;
      if (setGramFollow(state, actor.id, target.id)) applied++;
    } else if (kind === 'initiate_dm') {
      const target = gramActor(state, String(raw.targetId || ''));
      const text = clampText(raw.text, GRAM_DM_MAX);
      if (!target || target.id === actor.id || isMinor(target) || !text) continue;
      // Don't spam: one initiated DM per pair per game day.
      const recent = (gram.dms || []).some(dm => dm.fromId === actor.id && dm.toId === target.id && state.minutes - dm.at < 1440);
      if (recent) continue;
      gram.dms!.push({ id: uid('dm', state.minutes), fromId: actor.id, toId: target.id, text: fixSelfGender(text, actor.gender), at: state.minutes, seen: false });
      logGramActivity(state, 'dm', actor.id, target.id, undefined, text);
      nudgeRelation(state, actor, target, 1, 2, 1);
      applied++;
    } else if (kind === 'comment') {
      const post = gram.posts.find(p => p.id === String(raw.postId || ''));
      const text = clampText(raw.text, GRAM_COMMENT_MAX);
      if (!post || post.authorId === actor.id || !text) continue;
      if (addGramComment(state, post.id, actor, fixSelfGender(text, actor.gender))) applied++;
    }
  }
  if (applied) { gram.lastAutonomousAt = state.minutes; pruneIndoreGram(state); }
  return applied;
}

/** Authored autonomous behaviour when Kilo is off/busy: an NPC who noticed
 *  a player's mass-liking follows back / DMs; otherwise a comment or post. */
export function fallbackGramAutonomous(state: WorldState): number {
  const gram = ensureIndoreGram(state, false);
  const slot = Math.floor(state.minutes / 45);
  // Player mass-liked an NPC -> that NPC notices.
  for (const player of Object.values(state.players)) {
    const likedAuthors = [...new Set(gram.posts.filter(p => p.isNpc && p.likes.includes(player.id)).map(p => p.authorId))];
    for (const authorId of likedAuthors) {
      const ctx = getGramSocialContext(state, authorId, player.id);
      if (ctx.likesByTargetOnObserver >= 3 && !ctx.observerFollowsTarget) {
        return applyGramAutonomousActions(state, { actions: [
          { kind: 'follow', actorId: authorId, targetId: player.id },
          { kind: 'initiate_dm', actorId: authorId, targetId: player.id,
            text: `Arre, meri ${ctx.likesByTargetOnObserver} posts like kar di tumne 😉 Follow back kar liya maine. Batao, kya scene hai?` },
        ] });
      }
    }
  }
  const npcs = Object.values(state.npcs).filter(n => !isMinor(n) && (!n.jailUntil || n.jailUntil <= state.minutes));
  if (!npcs.length) return 0;
  const actor = npcs[Math.abs(hash(`gram-auto:${slot}`)) % npcs.length];
  const targetPost = gram.posts.find(p => p.authorId !== actor.id && !p.comments.some(c => c.authorId === actor.id));
  if (targetPost && slot % 2 === 0)
    return applyGramAutonomousActions(state, { actions: [{ kind: 'comment', actorId: actor.id, postId: targetPost.id, text: pick(COMMENTS, actor.id + slot) }] });
  const other = npcs[Math.abs(hash(`gram-auto-peer:${slot}`)) % npcs.length];
  if (other.id !== actor.id)
    return applyGramAutonomousActions(state, { actions: [
      { kind: 'mass_like', actorId: actor.id, targetId: other.id, count: 3 },
      { kind: 'follow', actorId: actor.id, targetId: other.id },
    ] });
  return 0;
}

/** Authored DM reply aware of Instagram history (AI lane may replace). */
export function gramDmReplyText(state: WorldState, npc: Actor, player: Actor, playerText: string): string {
  const ctx = getGramSocialContext(state, npc.id, player.id);
  const seed = npc.id + player.id + playerText;
  if (ctx.targetPostsCount >= 3 && ctx.likeRatio >= 0.8) {
    return pick([
      `Arre dekha maine, meri saari ${ctx.likesByTargetOnObserver} posts like kar di tumne 😉 kya baat hai?`,
      `Tum to meri har post par sabse pehle like karte ho, notice kiya maine 😄`,
    ], seed);
  }
  if (/story/i.test(playerText)) return pick(['Story pasand aayi? Wahi scene tha aaj ka ✨', 'Haan, abhi wahi hoon, aa jao milne! 📍'], seed);
  if (/mil|meet|chai|coffee|hangout/i.test(playerText)) return pick(['Milte hain Rajwada side, chai meri taraf se ☕', 'Sarafa chalein kya shaam ko? Poha-jalebi pakka 😋'], seed);
  if (/photo|pic|mast|nice|badhiya/i.test(playerText)) return fixSelfGender(pick(['Thank you! Indore hai hi itna mast 📸', 'Tum bhi ek photo daalo, like karungi pakka ❤️'], seed), npc.gender);
  return fixSelfGender(pick(['Haan bolo, kya scene hai aaj Indore me? 😄', 'DM me aa gaye, ab baat to karni padegi 😉', 'Mohalle ki khabar sunao, kya chal raha hai?'], seed), npc.gender);
}

/* ---------- UI profile helpers (from IndoreGram UI branch) ---------- */
export function gramProfileFor(state: WorldState, actor: Actor): GramProfileMeta {
  const stored = state.indoreGram?.profiles?.[actor.id];
  if (stored) return stored;
  return { actorId: actor.id, handle: gramHandle(actor), bio: gramBioFor(actor),
    verified: /mayor|police|doctor/i.test(actor.job || '') || undefined, followers: [], following: [] };
}
export function gramFollowerCount(state: WorldState, actor: Actor): number {
  const prof:any = state.indoreGram?.profiles?.[actor.id];
  return 18 + Math.abs(hash(actor.id + 'followers')) % 420 + (prof?.followerCount ?? prof?.followers.length ?? 0);
}
export function gramFollowingCount(state: WorldState, actor: Actor): number {
  const prof:any = state.indoreGram?.profiles?.[actor.id];
  const real = prof?.followingCount ?? prof?.following.length ?? 0;
  return state.players[actor.id] ? real : 12 + Math.abs(hash(actor.id + 'following')) % 180 + real;
}
export function gramIsFollowing(state: WorldState, followerId: string, targetId: string): boolean {
  return !!state.indoreGram?.profiles?.[followerId]?.following.includes(targetId);
}
export const markGramDmsSeen = markGramDmSeen;
/** Busy-aware authored NPC DM reply; sends the reply, or undefined if busy. */
export function gramDmNpcReply(state: WorldState, npc: Actor, player: Actor, text: string): GramDmMessage | undefined {
  const busy = /sleep|work|shift|duty|jail|hospital|teaching|studying/i.test(npc.activity || '')
    || (npc.jailUntil ?? 0) > state.minutes || (npc.hospitalUntil ?? 0) > state.minutes;
  if (busy) return undefined;
  const rel = npc.relationships?.[player.id];
  if (rel) { rel.affection = Math.min(100, rel.affection + 1); rel.trust = Math.min(100, rel.trust + 1); }
  return sendGramDm(state, npc.id, player.id, gramDmReplyText(state, npc, player, text))?.message;
}
