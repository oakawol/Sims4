import type { WorldState } from './types';
import { furnitureDelta } from './furniture-delta';
import { pruneStateArrays } from './state-pruning';

/**
 * Save projection: what actually needs to reach SQLite.
 *
 * - Furniture: only zones differing from authored defaults (the
 *   Simulation constructor backfills the rest on load).
 * - DilSe profiles: authored NPC profiles are deterministic from the
 *   resident id and are rebuilt by ensureDating on load; only player
 *   profiles and NPC profiles that were edited/AI-refreshed or carry
 *   blocks/reports/usage are stored (~200 KB saved at 450 residents).
 * - IndoreGram profiles: handle/bio are deterministic and backfilled
 *   by ensureGramSocial; follower/following edges are real state and
 *   stay.
 * Pruning runs first so finished history cannot grow the save between
 * the hourly in-sim prune and a save.
 */
export function projectStateForSave(state: WorldState): WorldState {
  pruneStateArrays(state);
  const view: WorldState = { ...state, furniture: furnitureDelta(state.furniture) };
  if (state.dating?.profiles) {
    const profiles = Object.fromEntries(Object.entries(state.dating.profiles).filter(([, profile]) =>
      profile.isPlayer || (profile.updatedAt || 0) > 0
      || (profile.blockedIds?.length || 0) > 0 || (profile.reportedIds?.length || 0) > 0
      || (profile.superLikesUsed || 0) > 0 || (profile.rewindsUsed || 0) > 0
      || !!(profile as { accountWarnings?: unknown }).accountWarnings));
    view.dating = { ...state.dating, profiles };
  }
  if (state.indoreGram?.profiles) {
    const profiles = Object.fromEntries(Object.entries(state.indoreGram.profiles).map(([id, profile]) => {
      const { handle, bio, ...rest } = profile as typeof profile & { handle?: string; bio?: string };
      return [id, rest];
    }));
    view.indoreGram = { ...state.indoreGram, profiles: profiles as typeof state.indoreGram.profiles };
  }
  return view;
}

export function serializeStateForSave(state: WorldState): string {
  return JSON.stringify(projectStateForSave(state));
}
