import type { Actor, Point, WorldState } from './types';

export type GunfireSide = 'gang' | 'police' | 'player' | 'other';

/** One audible/visible shot. Compact enough to ride the 1 Hz snapshot;
 *  delayMs lets a burst replay thud-thud-thud on the client even though
 *  the whole volley arrives in one snapshot. */
export interface Gunshot {
  id: string;
  at: number; // game minutes
  zone: string;
  shooterId: string;
  targetId?: string;
  side: GunfireSide;
  x: number; y: number;   // muzzle
  tx: number; ty: number; // impact point
  hit: boolean;
  damage: number;
  delayMs: number;
}

export interface GunfireState { sequence: number; shots: Gunshot[] }

export function ensureGunfire(state: WorldState): GunfireState {
  const g = state.gunfire ??= { sequence: 0, shots: [] };
  g.sequence ??= 0; g.shots ??= [];
  return g;
}

export function gunfireSide(actor: Actor): GunfireSide {
  if (actor.job === 'Police officer') return 'police';
  if (actor.gangResident || actor.gangCareer || actor.gang) return 'gang';
  return 'other';
}

const hash = (s: string) => { let n = 0; for (const c of s) n = (n * 31 + c.charCodeAt(0)) >>> 0; return n; };

/** Record a burst of shots from shooter toward target. Returns the shots.
 *  Misses land past/beside the target so tracers and sparks read honestly. */
export function recordBurst(state: WorldState, shooter: Actor, target: Actor | Point, opts: {
  shots?: number; hits?: number; damagePerHit?: number; side?: GunfireSide; zone?: string; delayBaseMs?: number;
} = {}): Gunshot[] {
  const g = ensureGunfire(state);
  const count = Math.max(1, Math.min(6, opts.shots ?? 3));
  const hits = Math.max(0, Math.min(count, opts.hits ?? count));
  const zone = opts.zone || shooter.zone;
  const made: Gunshot[] = [];
  for (let i = 0; i < count; i++) {
    const hit = i < hits;
    const spread = hit ? 0.12 : 0.9;
    const wobble = ((hash(`${shooter.id}:${state.minutes}:${i}`) % 100) / 100 - 0.5) * 2 * spread;
    const dx = target.x - shooter.x, dy = target.y - shooter.y;
    const len = Math.hypot(dx, dy) || 1;
    const shot: Gunshot = {
      id: `shot-${++g.sequence}`,
      at: state.minutes,
      zone,
      shooterId: shooter.id,
      targetId: (target as Actor).id,
      side: opts.side || gunfireSide(shooter),
      x: shooter.x, y: shooter.y,
      tx: target.x + (-dy / len) * wobble + (hit ? 0 : (dx / len) * 0.7),
      ty: target.y + (dx / len) * wobble + (hit ? 0 : (dy / len) * 0.7),
      hit,
      damage: hit ? (opts.damagePerHit ?? 0) : 0,
      delayMs: (opts.delayBaseMs ?? 0) + i * 135,
    };
    g.shots.push(shot); made.push(shot);
  }
  pruneGunfire(state);
  return made;
}

export function pruneGunfire(state: WorldState): void {
  const g = state.gunfire; if (!g) return;
  // Keep a few game-minutes so a 1 Hz snapshot never drops a fresh volley,
  // but never let the list grow into snapshot weight.
  g.shots = g.shots.filter(s => state.minutes - s.at < 6).slice(-72);
}

/** Client loudness for a shot: punchy nearby, a dull thud far away. */
export function gunshotVolume(distanceTiles: number, indoors = false): number {
  if (!Number.isFinite(distanceTiles) || distanceTiles > 70) return 0;
  const v = Math.pow(Math.max(0, 1 - distanceTiles / 70), 1.35);
  return Math.min(1, v * 1.15) * (indoors ? 0.45 : 1);
}
