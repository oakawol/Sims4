/**
 * AI quota policy shared by the server provider router and background jobs.
 *
 * The important invariant is that expensive provider calls are deliberate:
 * Cloudflare is reserved for a player who is actively waiting for a reply,
 * background NPC life is batched, and a provider that reports quota/rate
 * exhaustion is not hammered again after a process restart.
 */

export type AiProvider = 'cloudflare' | 'kilo' | 'zai' | 'google' | 'google-image';

export const CLOUDFLARE_DAILY_NEURON_LIMIT = 10_000;
export const CLOUDFLARE_PLAYER_RESERVE_NEURONS = 8_500;
export const AI_PROVIDER_PACING_MS = 2_500;
export const AI_BACKGROUND_BATCH_INTERVAL_MS = 5 * 60_000;
export const AI_BACKGROUND_BATCHES_PER_GAME_DAY = 20;
export const AI_PROXIMITY_TILES = 25;
export const AI_CHAT_HISTORY_MESSAGES = 6;

export interface AiProviderDailyUsage {
  provider: string;
  day: string;
  calls: number;
  tokens: number;
  neurons: number;
}

export interface AiCircuitState {
  scope: string;
  disabledUntil: number;
  reason: string;
}

export interface BackgroundBatchState {
  lastBackgroundBatchAt: number;
  gameDay: number;
  batchesToday: number;
  nextKindIndex: number;
}

export const BACKGROUND_BATCH_KINDS = ['ambient', 'gram', 'social', 'dating', 'event'] as const;
export type BackgroundBatchKind = typeof BACKGROUND_BATCH_KINDS[number];

export function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function nextUtcReset(now = Date.now()): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

export interface ProviderFailureClass {
  status: number;
  daily: boolean;
  quotaExceeded: boolean;
  transientRateLimit: boolean;
  authentication: boolean;
  disabledUntil: number;
  /** Daily/quota failures disable the whole provider scope; a transient
   *  429 only disables the model that was just tried. */
  providerWide: boolean;
}

export function classifyProviderFailure(
  status: number,
  detail = '',
  now = Date.now(),
  retryAfterSeconds = 0,
): ProviderFailureClass {
  const daily = status === 429 && /per.?day|requests per day|daily|PerDay|RPD|neurons?.*(?:exhaust|limit|quota)|quota.*(?:day|daily|exhaust)/i.test(detail);
  const quotaExceeded = daily || /quota|insufficient.*(?:balance|credit|neurons?)|billing|exhausted|RESOURCE_EXHAUSTED/i.test(detail)
    && (status === 429 || status === 402 || status === 403);
  const authentication = status === 401 || /API_KEY_INVALID|API key not valid/i.test(detail);
  const transientRateLimit = status === 429 && !daily && !quotaExceeded;
  const providerWide = daily || quotaExceeded || authentication;
  const disabledUntil = daily || quotaExceeded
    ? nextUtcReset(now)
    : transientRateLimit || authentication
      ? now + Math.max(15 * 60_000, retryAfterSeconds * 1000)
      : 0;
  return { status, daily, quotaExceeded, transientRateLimit, authentication, disabledUntil, providerWide };
}

export function cloudflareAllowedForPlayer(
  neuronsUsed: number,
  dailyLimit = CLOUDFLARE_DAILY_NEURON_LIMIT,
): boolean {
  // Keep the same 85% reserve when a deployment configures a smaller cap.
  const reserve = dailyLimit === CLOUDFLARE_DAILY_NEURON_LIMIT
    ? CLOUDFLARE_PLAYER_RESERVE_NEURONS
    : Math.floor(dailyLimit * 0.85);
  return neuronsUsed < reserve;
}

export function shouldUseCloudflare(input: {
  playerTriggered: boolean;
  neuronsUsed: number;
  dailyLimit?: number;
}): boolean {
  return input.playerTriggered
    && cloudflareAllowedForPlayer(input.neuronsUsed, input.dailyLimit);
}

/** Realistic neuron estimate: Cloudflare output is far more expensive than
 *  input, especially on the 70B model. The provider-reported value replaces
 *  this estimate in the persisted counter when it is available. */
export function estimateCloudflareNeurons(modelId: string, inputChars: number, maxOutputTokens: number): number {
  const inputTokens = Math.max(1, Math.ceil(inputChars / 4));
  const expectedOutput = Math.min(maxOutputTokens, 160);
  const is70b = /70b/i.test(modelId);
  const inputRate = is70b ? 26_668 / 1_000_000 : 2_457 / 1_000_000;
  const outputRate = is70b ? 204_805 / 1_000_000 : 18_252 / 1_000_000;
  return Math.max(1, Math.ceil(inputTokens * inputRate + expectedOutput * outputRate));
}

const HISTORY_KEYS = new Set([
  'history', 'messages', 'recentChat', 'recentDms', 'recentDialogue', 'transcript',
]);

/**
 * Compact a chat/social context before it reaches a provider: only the last
 * 4-6 turns, bounded arrays, and no multi-kilobyte persona prose. Facts and
 * ids are preserved; long free-text summaries are shortened, not dropped.
 */
export function compactAiContext<T>(value: T, maxHistory = AI_CHAT_HISTORY_MESSAGES): T {
  const seen = new WeakSet<object>();
  const walk = (input: unknown, key = '', depth = 0): unknown => {
    if (typeof input === 'string') {
      const limit = /persona|summary|bio|memory|description/i.test(key) ? 420 : 900;
      return input.length > limit ? input.slice(0, limit) : input;
    }
    if (!input || typeof input !== 'object') return input;
    if (seen.has(input)) return undefined;
    seen.add(input);
    if (Array.isArray(input)) {
      const limit = HISTORY_KEYS.has(key) ? maxHistory : 12;
      const items = HISTORY_KEYS.has(key) ? input.slice(-limit) : input.slice(0, limit);
      return items.map(item => walk(item, '', depth + 1));
    }
    if (depth > 7) return undefined;
    const out: Record<string, unknown> = {};
    for (const [childKey, child] of Object.entries(input as Record<string, unknown>)) {
      if (child === undefined) continue;
      out[childKey] = walk(child, childKey, depth + 1);
    }
    return out;
  };
  return walk(value) as T;
}

export function compactAiContextJson(value: unknown, maxChars = 5_400): string {
  return JSON.stringify(compactAiContext(value)).slice(0, maxChars);
}

export interface ProximityActor { id: string; zone?: string; x: number; y: number; online?: boolean }

export function isNearOnlinePlayer(
  actor: ProximityActor,
  players: Iterable<ProximityActor>,
  maxTiles = AI_PROXIMITY_TILES,
): boolean {
  for (const player of players) {
    if (player.online === false) continue;
    if (actor.zone && player.zone && actor.zone !== player.zone) continue;
    if (Math.hypot(actor.x - player.x, actor.y - player.y) <= maxTiles) return true;
  }
  return false;
}

/**
 * Phase 3 AI proximity: provider tokens only for residents within
 * AI_PROXIMITY_TILES of an online player, or with an active IndoreGram
 * DM / DilSe thread with a player (pending or recent). Everyone else
 * uses authored templates (authoredAmbientLines) at zero token cost,
 * which keeps a 450-NPC town inside the same AI budget as before.
 */
export function aiEligibleNpcIds(state: {
  minutes: number;
  npcs: Record<string, ProximityActor>;
  players: Record<string, ProximityActor>;
  indoreGram?: { dms?: { fromId: string; toId: string; at: number; aiPending?: boolean }[] };
  dating?: { matches?: { participantIds: [string, string]; updatedAt: number; pendingReply?: unknown; endedReason?: string }[] };
}): Set<string> {
  const players = Object.values(state.players);
  const playerIds = new Set(players.filter(p => p.online !== false).map(p => p.id));
  const eligible = new Set<string>();
  for (const npc of Object.values(state.npcs)) {
    if (isNearOnlinePlayer(npc, players)) eligible.add(npc.id);
  }
  for (const dm of state.indoreGram?.dms || []) {
    const recent = state.minutes - dm.at <= 2 * 1440;
    if (!dm.aiPending && !recent) continue;
    if (playerIds.has(dm.fromId) && state.npcs[dm.toId]) eligible.add(dm.toId);
    if (playerIds.has(dm.toId) && state.npcs[dm.fromId]) eligible.add(dm.fromId);
  }
  for (const match of state.dating?.matches || []) {
    if (match.endedReason) continue;
    const recent = state.minutes - match.updatedAt <= 2 * 1440;
    if (!match.pendingReply && !recent) continue;
    const [a, b] = match.participantIds;
    if (playerIds.has(a) && state.npcs[b]) eligible.add(b);
    if (playerIds.has(b) && state.npcs[a]) eligible.add(a);
  }
  return eligible;
}

export function backgroundBatchDue(
  state: BackgroundBatchState | undefined,
  now: number,
  gameDay: number,
  intervalMs = AI_BACKGROUND_BATCH_INTERVAL_MS,
  maxPerGameDay = AI_BACKGROUND_BATCHES_PER_GAME_DAY,
): boolean {
  if (!state) return true;
  if (now - state.lastBackgroundBatchAt < intervalMs) return false;
  if (state.gameDay === gameDay && state.batchesToday >= maxPerGameDay) return false;
  return true;
}

export function claimBackgroundBatchState(
  state: BackgroundBatchState | undefined,
  now: number,
  gameDay: number,
): { state: BackgroundBatchState; kind: BackgroundBatchKind } | undefined {
  if (!backgroundBatchDue(state, now, gameDay)) return undefined;
  const sameDay = state?.gameDay === gameDay;
  const nextKindIndex = state?.nextKindIndex || 0;
  return {
    kind: BACKGROUND_BATCH_KINDS[nextKindIndex % BACKGROUND_BATCH_KINDS.length],
    state: {
      lastBackgroundBatchAt: now,
      gameDay,
      batchesToday: sameDay ? (state?.batchesToday || 0) + 1 : 1,
      nextKindIndex: nextKindIndex + 1,
    },
  };
}

/** Per-provider pacing. Slots are reserved in call order, so a burst is
 *  spread out instead of all hitting Z.ai/Cloudflare in the same second. */
export class ProviderPacer {
  private readonly nextSlot = new Map<string, number>();

  constructor(
    private readonly spacingMs = AI_PROVIDER_PACING_MS,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void> = defaultSleep,
  ) {}

  seed(provider: string, lastCallAt: number): void {
    if (!lastCallAt) return;
    const next = lastCallAt + this.spacingMs;
    if (next > (this.nextSlot.get(provider) || 0)) this.nextSlot.set(provider, next);
  }

  async wait(provider: string, signal?: AbortSignal): Promise<number> {
    if (this.spacingMs <= 0) return this.now();
    const now = this.now();
    const slot = Math.max(now, this.nextSlot.get(provider) || 0);
    this.nextSlot.set(provider, slot + this.spacingMs);
    if (slot > now) await this.sleep(slot - now, signal);
    if (signal?.aborted) throw new Error('AI request cancelled');
    return slot;
  }
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('AI request cancelled')); return; }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', cancelled); resolve(); }, ms);
    const cancelled = () => { clearTimeout(timer); reject(new Error('AI request cancelled')); };
    signal?.addEventListener('abort', cancelled, { once: true });
  });
}

const AMBIENT_TEMPLATES: [string, string][] = [
  ['Aaj Indore ki hawa mast hai, chai ho jaye?', 'Bilkul, kaam ke baad pakka.'],
  ['Rajwada side bheed zyada hai aaj.', 'Haan, shaam ko aur badh jayegi.'],
  ['Poha-jalebi ka mood ban raha hai.', 'Mera bhi! Sarafa chalte hain.'],
  ['Kaam kaisa chal raha hai tumhara?', 'Theek hai, bas din lamba ho gaya.'],
  ['Ghar jaakar aaram karna hai aaj.', 'Sahi baat, kal phir jaldi uthna hai.'],
  ['Mohalle me sab theek hai na?', 'Haan, sab apne kaam me lage hain.'],
  ['Baarish aaye to maza aa jayega.', 'Chhata saath rakhna, bheeg mat jana.'],
  ['Aaj khana ghar par hi banega.', 'Achha hai, bahar ka roz nahi chalta.'],
];

/** Deterministic Hinglish lines for distant NPCs: town life continues with
 *  zero provider calls when nobody is near enough to hear the conversation. */
export function authoredAmbientLines(
  actors: { id: string; gender?: string }[],
  seed = 0,
): { actorId: string; text: string }[] {
  if (actors.length < 2) return [];
  const pair = AMBIENT_TEMPLATES[Math.abs(seed) % AMBIENT_TEMPLATES.length];
  return [
    { actorId: actors[0].id, text: pair[0] },
    { actorId: actors[1].id, text: pair[1] },
  ];
}
