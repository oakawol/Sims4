/**
 * Activity-box clutter control.
 *
 * A town full of permanent "Walking · Next: …" boxes buries the scene when
 * everyone gathers in one place. Default behaviour: a box pops up briefly
 * (~4s, fading at the end) only when that NPC's activity actually changes,
 * then disappears. Clicking/selecting an NPC always shows theirs, speech
 * bubbles are a separate channel and are never touched by this, and the
 * player can switch to always-on or fully hidden in phone Settings.
 */
export type ActivityLabelMode = 'change' | 'always' | 'hidden';
export const ACTIVITY_LABEL_STORAGE_KEY = 'indore-activity-labels';
export const ACTIVITY_LABEL_SHOW_MS = 4000;
export const ACTIVITY_LABEL_FADE_MS = 600;
/** Hard cap on activity boxes on screen at once, however busy the mohalla. */
export const ACTIVITY_LABEL_MAX_VISIBLE = 6;

export function parseActivityLabelMode(value: unknown): ActivityLabelMode {
  return value === 'always' || value === 'hidden' ? value : 'change';
}
export function readActivityLabelMode(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): ActivityLabelMode {
  try { return parseActivityLabelMode(storage?.getItem(ACTIVITY_LABEL_STORAGE_KEY)); } catch { return 'change'; }
}
export function writeActivityLabelMode(mode: ActivityLabelMode, storage: Pick<Storage, 'setItem'> | undefined = safeStorage()): void {
  try { storage?.setItem(ACTIVITY_LABEL_STORAGE_KEY, mode); } catch { /* storage unavailable */ }
}
function safeStorage(): Storage | undefined {
  try { return typeof localStorage === 'undefined' ? undefined : localStorage; } catch { return undefined; }
}

export interface ActivityLabelState { visible: boolean; alpha: number; changedAt: number }

interface Entry { text: string; changedAt: number; seen: boolean }

/**
 * Tracks each NPC's last activity text. The first sighting is a silent
 * baseline (a crowd appearing must not flash twenty boxes at once); every
 * later change re-shows the box for ACTIVITY_LABEL_SHOW_MS.
 */
export class ActivityLabelTracker {
  private entries = new Map<string, Entry>();

  observe(id: string, text: string, now: number, mode: ActivityLabelMode, selected = false): ActivityLabelState {
    let entry = this.entries.get(id);
    if (!entry) {
      entry = { text, changedAt: -Infinity, seen: true };
      this.entries.set(id, entry);
    } else if (entry.text !== text) {
      entry.text = text;
      entry.changedAt = now;
    }
    if (selected) return { visible: true, alpha: 1, changedAt: entry.changedAt };
    if (mode === 'hidden') return { visible: false, alpha: 0, changedAt: entry.changedAt };
    if (mode === 'always') return { visible: true, alpha: 1, changedAt: entry.changedAt };
    const age = now - entry.changedAt;
    if (age < 0 || age >= ACTIVITY_LABEL_SHOW_MS) return { visible: false, alpha: 0, changedAt: entry.changedAt };
    const fadeStart = ACTIVITY_LABEL_SHOW_MS - ACTIVITY_LABEL_FADE_MS;
    const alpha = age <= fadeStart ? 1 : Math.max(0, 1 - (age - fadeStart) / ACTIVITY_LABEL_FADE_MS);
    return { visible: alpha > 0, alpha, changedAt: entry.changedAt };
  }

  forget(id: string): void { this.entries.delete(id); }
  clear(): void { this.entries.clear(); }
}

export interface ActivityLabelCandidate {
  id: string;
  selected?: boolean;
  changedAt: number;
  /** Tiles from the player; nearer wins when slots are scarce. */
  distance: number;
  /** Screen position + estimated box width, for overlap declutter. */
  x?: number; y?: number; width?: number;
}

/**
 * Pick at most `max` boxes: the selected NPC always gets a slot, then the
 * most recently changed, then the nearest. Everyone else stays clean.
 */
export function pickVisibleActivityLabels(
  candidates: ActivityLabelCandidate[],
  max = ACTIVITY_LABEL_MAX_VISIBLE,
): Set<string> {
  const sorted = [...candidates].sort((a, b) =>
    Number(!!b.selected) - Number(!!a.selected)
    || b.changedAt - a.changedAt
    || a.distance - b.distance
    || a.id.localeCompare(b.id));
  // Declutter: skip a box that would paint over an already-picked box
  // (crowd outside Patel Motors was a wall of overlapping text).
  const picked: ActivityLabelCandidate[] = [];
  for (const c of sorted) {
    if (picked.length >= Math.max(0, max)) break;
    if (!c.selected && c.x !== undefined && c.y !== undefined && picked.some(o =>
      o.x !== undefined && o.y !== undefined
      && Math.abs(o.x - (c.x as number)) < ((o.width || 120) + (c.width || 120)) / 2
      && Math.abs(o.y - (c.y as number)) < 34)) continue;
    picked.push(c);
  }
  return new Set(picked.map(c => c.id));
}

export interface NameLabelPoint { id: string; x: number; y: number }

/**
 * Name labels stay small at the feet; when people stand shoulder to
 * shoulder, stack overlapping names into rows instead of painting them
 * on top of each other. Returns a downward pixel offset per actor id.
 */
export function staggerNameLabels(points: NameLabelPoint[], rowPx = 11, overlapXPx = 72, overlapYPx = 11): Map<string, number> {
  const offsets = new Map<string, number>();
  const placed: { x: number; y: number }[] = [];
  // Deterministic order so labels do not swap rows between frames.
  for (const point of [...points].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id))) {
    let row = 0;
    while (placed.some(p => Math.abs(p.x - point.x) < overlapXPx && Math.abs(p.y - (point.y + row * rowPx)) < overlapYPx)) row++;
    offsets.set(point.id, row * rowPx);
    placed.push({ x: point.x, y: point.y + row * rowPx });
  }
  return offsets;
}
