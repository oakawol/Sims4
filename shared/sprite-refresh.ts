import type { WorldState } from './types';
export const SPRITE_VERSION = 2;
/** Legacy saves: stamp every actor onto the refreshed sprite set. */
export function refreshAllNpcSprites(state: WorldState): number {
  let changed = 0;
  for (const actor of [...Object.values(state.npcs || {}), ...Object.values(state.players || {})]) {
    if (actor.spriteVersion !== SPRITE_VERSION) { actor.spriteVersion = SPRITE_VERSION; changed++; }
  }
  return changed;
}
