import type { Actor, WorldState } from './types';
import { TOWN, building } from './world';

/**
 * Smart context retrieval: the full town bible (every NPC + place) stays on
 * the server; each AI call only receives the speaking NPC's full profile,
 * profiles of people/places actually mentioned, and recent messages.
 * Compact JSON target ~700-1000 tokens instead of pelting the whole town.
 */
export const AI_CONTEXT_CHAR_BUDGET = 3600;
export const approxTokens = (text: string) => Math.ceil(text.length / 3.6);

export function instaHandleFor(actor: Actor): string {
  const base = actor.name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '');
  let h = 0; for (const c of actor.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `@${base}.${h % 90 + 10}`;
}

const clock = (at: number) => {
  const m = ((Math.floor(at) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const moodOf = (a: Actor) => a.needs.energy < 35 ? 'thaka hua' : a.needs.hunger < 35 ? 'bhookha'
  : a.needs.social < 35 ? 'akeela feel kar raha' : a.needs.health < 60 ? 'tabiyat theek nahi' : 'theek-thaak mood';

export function compactProfile(state: WorldState, a: Actor, full = false) {
  const vehicle = (state.vehicles || []).find(v => v.ownerId === a.id);
  const base: Record<string, unknown> = {
    id: a.id, name: a.name, age: a.age, gender: a.gender, job: a.job,
    workplace: building(a.workplace)?.name, home: building(a.home)?.name,
    nowAt: building(a.zone)?.name || 'Town street', doing: a.activity,
  };
  if (!full) return base;
  return {
    ...base,
    salaryPerDay: a.salary ?? a.npcCareer?.dailyRate ?? a.careerSummary?.dailyRate,
    funds: Math.round((a.cash || 0) + (a.bank || 0)),
    vehicle: vehicle ? vehicle.name : 'none (walk/taxi)',
    shift: a.shift ? `${clock(a.shift[0])}-${clock(a.shift[1])}` : undefined,
    mood: moodOf(a),
    needs: Object.fromEntries(Object.entries(a.needs).map(([k, v]) => [k, Math.round(v)])),
    insta: instaHandleFor(a),
    marriedTo: a.marriedTo ? (state.npcs[a.marriedTo]?.name || state.players[a.marriedTo]?.name) : undefined,
  };
}

const PLACE_SYNONYMS: Record<string, string[]> = {
  cafe: ['cafe', 'coffee', 'aangan', 'restaurant', 'chai'],
  rajwada: ['rajwada', 'garden', 'courtyard'],
  sarafa: ['sarafa', 'bazaar', 'hall', 'movie'],
  bar: ['bar', 'drinks'],
  pub: ['pub', 'taproom'],
  nightclub: ['nightclub', 'club', 'pulse', 'dance'],
};
export function resolvePlace(text: string): { id: string; name: string } | undefined {
  const t = ` ${text.toLowerCase()} `;
  let best: { id: string; name: string; score: number } | undefined;
  for (const b of TOWN.buildings) {
    let score = 0;
    if (t.includes(b.name.toLowerCase())) score += 10;
    if (t.includes(` ${b.id.replace(/_/g, ' ')} `) || t.includes(` ${b.id} `)) score += 8;
    for (const word of b.name.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3 && !['house', 'apartments', 'residency', 'building'].includes(w)))
      if (t.includes(word)) score += 3;
    for (const syn of PLACE_SYNONYMS[b.id] || []) if (t.includes(syn)) score += 2;
    if (score && (!best || score > best.score)) best = { id: b.id, name: b.name, score };
  }
  return best && best.score >= 3 ? { id: best.id, name: best.name } : undefined;
}

export function mentionedPeople(state: WorldState, text: string, excludeId: string, limit = 3): Actor[] {
  const t = ` ${text.toLowerCase()} `;
  const scored: { a: Actor; score: number }[] = [];
  for (const a of [...Object.values(state.npcs), ...Object.values(state.players)]) {
    if (a.id === excludeId) continue;
    const [first, ...rest] = a.name.toLowerCase().split(/\s+/);
    let score = 0;
    if (t.includes(a.name.toLowerCase())) score += 10;
    else if (first.length > 2 && new RegExp(`\\b${first}\\b`).test(t)) score += rest.some(w => t.includes(w)) ? 8 : 4;
    if (score) scored.push({ a, score });
  }
  return scored.sort((x, y) => y.score - x.score).slice(0, limit).map(x => x.a);
}

export interface SmartContextResult { context: Record<string, unknown>; approxTokens: number; mentioned: string[]; places: string[] }

export function buildSmartAiContext(
  state: WorldState, player: Actor, npc: Actor, text: string,
  opts: { channel?: string; stage?: string; history?: { from: string; text: string }[] } = {},
): SmartContextResult {
  const rel = npc.relationships[player.id];
  const people = mentionedPeople(state, text, npc.id).filter(a => a.id !== player.id);
  const place = resolvePlace(text);
  const history = (opts.history || []).slice(-8).map(m => `${m.from}: ${m.text.slice(0, 160)}`);
  const context: Record<string, unknown> = {
    clock: `Day ${Math.floor(state.minutes / 1440) + 1} ${clock(state.minutes)}`,
    channel: opts.channel || 'nearby',
    me: compactProfile(state, npc, true),
    player: { name: player.name, age: player.age, job: player.job, nowAt: building(player.zone)?.name || 'Town street', home: building(player.home)?.name },
    bond: rel ? { trust: Math.round(rel.trust), affection: Math.round(rel.affection), attraction: Math.round(rel.attraction), status: rel.status, stage: opts.stage, memories: (rel.memories || []).slice(-4) } : { trust: 35, status: 'acquaintance', stage: opts.stage },
    mentionedPeople: people.map(a => compactProfile(state, a)),
    mentionedPlace: place,
    knownPlaces: ['cafe:Aangan', 'rajwada:Rajwada Garden', 'sarafa:Sarafa Hall', 'bar:Sarafa Social', 'pub:Nagar Taproom', 'nightclub:Pulse', `${npc.home}:my home`, `${player.home}:player home`],
    recentChat: history,
    autonomy: 'You decide yourself: agree/refuse/counter any request by trust/stage/mood/schedule. Actions: hangout, meet_here, go_to_wait (buildingId), follow, restaurant, coffee, garden, walk, movie, bar, pub, nightclub, visit_home, hug, kiss, makeout, intimate, share_insta, share_number, send_photo, break, skip_work, none. Intimate only Dating/Partner adult sober consent. Never explicit photo.',
  };
  // Trim to budget: drop history/memories first, never identity facts.
  let json = JSON.stringify(context);
  while (json.length > AI_CONTEXT_CHAR_BUDGET && history.length) { history.shift(); json = JSON.stringify(context); }
  const bond = context.bond as { memories?: string[] };
  while (json.length > AI_CONTEXT_CHAR_BUDGET && bond.memories?.length) { bond.memories.shift(); json = JSON.stringify(context); }
  while (json.length > AI_CONTEXT_CHAR_BUDGET && (context.mentionedPeople as unknown[]).length) { (context.mentionedPeople as unknown[]).pop(); json = JSON.stringify(context); }
  return { context, approxTokens: approxTokens(json), mentioned: people.map(a => a.name), places: place ? [place.name] : [] };
}
