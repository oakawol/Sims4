/** The only player-selectable clock speeds. 0 is pause, not a speed. */
export const GAME_SPEEDS = [1, 3, 5] as const;
export type GameSpeed = typeof GAME_SPEEDS[number];

/**
 * Map any saved / legacy / client-sent value onto an allowed speed.
 * Pause (0) is preserved; old 10x/20x saves clamp to 5x, old 2x becomes 3x,
 * and old slow-motion values (0.1-0.5x) become normal 1x.
 */
export function normalizeGameSpeed(value: unknown): 0 | GameSpeed {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1;
  if (value === 0) return 0;
  if (value < 2) return 1;
  if (value < 4) return 3;
  return 5;
}

export function isGameSpeed(value: unknown): value is GameSpeed {
  return value === 1 || value === 3 || value === 5;
}

/** Next speed when cycling 1x -> 3x -> 5x -> 1x (pause resumes at 1x). */
export function nextGameSpeed(value: unknown): GameSpeed {
  const current = normalizeGameSpeed(value);
  if (current === 1) return 3;
  if (current === 3) return 5;
  return 1;
}
