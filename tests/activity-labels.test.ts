import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_LABEL_FADE_MS, ACTIVITY_LABEL_MAX_VISIBLE, ACTIVITY_LABEL_SHOW_MS,
  ActivityLabelTracker, parseActivityLabelMode, pickVisibleActivityLabels,
  readActivityLabelMode, staggerNameLabels, writeActivityLabelMode,
} from '../client/activity-labels';

describe('activity label timing', () => {
  it('first sighting is a silent baseline, change shows ~4s then fades out', () => {
    const tracker = new ActivityLabelTracker();
    // Crowd appears: no flash of twenty boxes.
    expect(tracker.observe('a', 'Walking\nNext: home', 0, 'change').visible).toBe(false);
    expect(tracker.observe('a', 'Walking\nNext: home', 10_000, 'change').visible).toBe(false);
    // Activity updates: box pops up.
    const shown = tracker.observe('a', 'Eating\nNext: work', 10_000, 'change');
    expect(shown.visible).toBe(true);
    expect(shown.alpha).toBe(1);
    expect(tracker.observe('a', 'Eating\nNext: work', 10_000 + ACTIVITY_LABEL_SHOW_MS - ACTIVITY_LABEL_FADE_MS - 1, 'change').alpha).toBe(1);
    const fading = tracker.observe('a', 'Eating\nNext: work', 10_000 + ACTIVITY_LABEL_SHOW_MS - ACTIVITY_LABEL_FADE_MS / 2, 'change');
    expect(fading.visible).toBe(true);
    expect(fading.alpha).toBeGreaterThan(0);
    expect(fading.alpha).toBeLessThan(1);
    // Then gayab.
    expect(tracker.observe('a', 'Eating\nNext: work', 10_000 + ACTIVITY_LABEL_SHOW_MS, 'change').visible).toBe(false);
    // Next update re-shows it.
    expect(tracker.observe('a', 'Sleeping\nNext: wake', 20_000, 'change').visible).toBe(true);
  });

  it('selected NPC always shows, even in hidden mode and long after change', () => {
    const tracker = new ActivityLabelTracker();
    tracker.observe('a', 'Walking', 0, 'hidden');
    expect(tracker.observe('a', 'Walking', 999_999, 'hidden').visible).toBe(false);
    expect(tracker.observe('a', 'Walking', 999_999, 'hidden', true)).toEqual(
      expect.objectContaining({ visible: true, alpha: 1 }));
    expect(tracker.observe('a', 'Walking', 999_999, 'change', true).visible).toBe(true);
  });

  it('always mode shows without a change; hidden mode never does', () => {
    const tracker = new ActivityLabelTracker();
    expect(tracker.observe('a', 'Walking', 0, 'always').visible).toBe(true);
    expect(tracker.observe('b', 'Walking', 0, 'hidden').visible).toBe(false);
    expect(tracker.observe('b', 'Running', 1000, 'hidden').visible).toBe(false);
  });

  it('mode setting parses and persists, defaulting to change', () => {
    expect(parseActivityLabelMode('always')).toBe('always');
    expect(parseActivityLabelMode('hidden')).toBe('hidden');
    expect(parseActivityLabelMode('junk')).toBe('change');
    expect(parseActivityLabelMode(undefined)).toBe('change');
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    expect(readActivityLabelMode(storage)).toBe('change');
    writeActivityLabelMode('hidden', storage);
    expect(readActivityLabelMode(storage)).toBe('hidden');
  });
});

describe('activity label cap and name stagger', () => {
  it('at most max boxes nearby: selected first, then newest change, then nearest', () => {
    const candidates = Array.from({ length: 20 }, (_, i) => ({
      id: `npc-${i}`, changedAt: i * 100, distance: 20 - i,
    }));
    candidates.push({ id: 'chosen', changedAt: -Infinity, distance: 99, selected: true } as never);
    const picked = pickVisibleActivityLabels(candidates);
    expect(picked.size).toBe(ACTIVITY_LABEL_MAX_VISIBLE);
    expect(picked.has('chosen')).toBe(true);
    expect(picked.has('npc-19')).toBe(true); // sabse naya change
    expect(picked.has('npc-0')).toBe(false);
  });

  it('overlapping name labels stack into rows, distant ones stay put', () => {
    const offsets = staggerNameLabels([
      { id: 'a', x: 100, y: 100 },
      { id: 'b', x: 104, y: 101 },
      { id: 'c', x: 98, y: 99 },
      { id: 'far', x: 400, y: 100 },
    ]);
    expect(new Set([offsets.get('a'), offsets.get('b'), offsets.get('c')]).size).toBe(3);
    expect(offsets.get('far')).toBe(0);
    // Stable across frames for the same crowd.
    expect(staggerNameLabels([{ id: 'b', x: 104, y: 101 }, { id: 'a', x: 100, y: 100 }]).get('a'))
      .toBe(staggerNameLabels([{ id: 'a', x: 100, y: 100 }, { id: 'b', x: 104, y: 101 }]).get('a'));
  });
});
