import { describe, expect, it } from 'vitest';
import {
  applyHorizontalWheel, captureHorizontalScroll, horizontalWheelDelta,
  restoreHorizontalScroll,
} from '../client/horizontal-scroll';
import { playStoreCatalogueHtml } from '../client/play-store-ui';

const row = (scrollLeft = 0) => ({ scrollLeft, scrollWidth: 900, clientWidth: 360 });

describe('horizontal chip rows (Play Store categories)', () => {
  it('maps a vertical mouse wheel onto horizontal scrolling', () => {
    const chips = row();
    expect(applyHorizontalWheel(chips, { deltaX: 0, deltaY: 120, deltaMode: 0 })).toBe(true);
    expect(chips.scrollLeft).toBe(120);
    expect(applyHorizontalWheel(chips, { deltaX: 0, deltaY: -50, deltaMode: 0 })).toBe(true);
    expect(chips.scrollLeft).toBe(70);
  });

  it('prefers trackpad horizontal delta and normalises line/page modes', () => {
    expect(horizontalWheelDelta({ deltaX: 80, deltaY: 10, deltaMode: 0 }, 360)).toBe(80);
    expect(horizontalWheelDelta({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 360)).toBe(48);
    expect(horizontalWheelDelta({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 360)).toBe(360);
  });

  it('clamps at the last chip and then lets the phone page scroll', () => {
    const chips = row(500);
    expect(applyHorizontalWheel(chips, { deltaX: 0, deltaY: 400, deltaMode: 0 })).toBe(true);
    expect(chips.scrollLeft).toBe(540); // scrollWidth - clientWidth: last chip reachable
    // Already at the end: no move, caller must not preventDefault.
    expect(applyHorizontalWheel(chips, { deltaX: 0, deltaY: 400, deltaMode: 0 })).toBe(false);
    expect(applyHorizontalWheel(row(0), { deltaX: 0, deltaY: -10, deltaMode: 0 })).toBe(false);
    expect(applyHorizontalWheel({ scrollLeft: 0, scrollWidth: 300, clientWidth: 360 },
      { deltaX: 0, deltaY: 100, deltaMode: 0 })).toBe(false);
  });

  it('preserves row scroll across phone re-renders', () => {
    const fakeRow = (hscroll: string, scrollLeft: number) =>
      ({ dataset: { hscroll }, className: 'ps-categories', scrollLeft }) as any;
    const before = fakeRow('ps-categories', 260);
    const saved = captureHorizontalScroll({ querySelectorAll: () => [before] } as any);
    const after = fakeRow('ps-categories', 0);
    restoreHorizontalScroll({ querySelectorAll: () => [after] } as any, saved);
    expect(after.scrollLeft).toBe(260);
  });

  it('marks Play Store rows as wheel-scrollable', () => {
    const html = playStoreCatalogueHtml({
      state: { minutes: 0 }, installed: new Set(), downloading: new Set(),
      rechargeActive: true, query: '', category: 'All', detailId: '',
      storageFreeMb: 9999, downloadProgressHtml: () => '',
    } as any);
    expect(html).toContain('data-hscroll="ps-categories"');
    expect(html).toContain('data-hscroll="ps-featured"');
    const detail = playStoreCatalogueHtml({
      state: { minutes: 0 }, installed: new Set(), downloading: new Set(),
      rechargeActive: true, query: '', category: 'All', detailId: 'bank',
      storageFreeMb: 9999, downloadProgressHtml: () => '',
    } as any);
    expect(detail).toContain('data-hscroll="ps-shots"');
  });
});
