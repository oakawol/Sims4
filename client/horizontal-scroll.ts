/**
 * Horizontal chip/story rows inside the phone.
 *
 * The rows already use overflow-x:auto, but a normal mouse wheel only sends
 * vertical deltaY, so on desktop the last chips were unreachable and the
 * phone page scrolled instead. This maps wheel/trackpad input onto the row,
 * adds mouse drag-to-scroll, and lets the phone preserve each row's
 * scrollLeft across its ~900ms innerHTML re-renders.
 */
export const HORIZONTAL_SCROLL_SELECTOR =
  '[data-hscroll],.ps-categories,.ps-featured,.ps-shots,.gram-stories,.gram-chips';

export interface WheelDeltaLike {
  deltaX: number;
  deltaY: number;
  /** 0 = pixels, 1 = lines, 2 = pages (WheelEvent.deltaMode). */
  deltaMode: number;
}

export interface HorizontalScrollable {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
}

/** Pixels to move horizontally for one wheel event (trackpad deltaX wins). */
export function horizontalWheelDelta(event: WheelDeltaLike, pageSize: number): number {
  const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? Math.max(1, pageSize) : 1;
  const dx = event.deltaX * scale;
  const dy = event.deltaY * scale;
  return Math.abs(dx) > Math.abs(dy) ? dx : dy;
}

/**
 * Apply a wheel event to a horizontal row. Returns true when the row moved,
 * so the caller can preventDefault and stop the phone page scrolling behind
 * it. At either end it returns false and the page scrolls as normal.
 */
export function applyHorizontalWheel(row: HorizontalScrollable, event: WheelDeltaLike): boolean {
  const max = row.scrollWidth - row.clientWidth;
  if (max <= 0) return false;
  const delta = horizontalWheelDelta(event, row.clientWidth);
  if (!delta) return false;
  const next = Math.min(max, Math.max(0, row.scrollLeft + delta));
  if (next === row.scrollLeft) return false;
  row.scrollLeft = next;
  return true;
}

const rowKey = (row: HTMLElement) => row.dataset.hscroll || row.className;

/** Snapshot scrollLeft per row so a re-render can put it back. */
export function captureHorizontalScroll(container: ParentNode): Map<string, number> {
  const saved = new Map<string, number>();
  container.querySelectorAll<HTMLElement>(HORIZONTAL_SCROLL_SELECTOR)
    .forEach(row => { if (row.scrollLeft) saved.set(rowKey(row), row.scrollLeft); });
  return saved;
}

export function restoreHorizontalScroll(container: ParentNode, saved: Map<string, number>): void {
  if (!saved.size) return;
  container.querySelectorAll<HTMLElement>(HORIZONTAL_SCROLL_SELECTOR)
    .forEach(row => {
      const left = saved.get(rowKey(row));
      if (left) row.scrollLeft = left;
    });
}

/**
 * Delegated wheel + drag handling for every horizontal row under root.
 * Touch keeps native swipe scrolling; drag is mouse/pen only and a real
 * drag suppresses the click that would otherwise select a chip.
 */
export function attachHorizontalScroll(root: HTMLElement, signal: AbortSignal): void {
  root.addEventListener('wheel', event => {
    const row = (event.target as HTMLElement)?.closest?.<HTMLElement>(HORIZONTAL_SCROLL_SELECTOR);
    if (row && applyHorizontalWheel(row, event)) event.preventDefault();
  }, { passive: false, signal });

  let drag: { row: HTMLElement; pointerId: number; startX: number; startLeft: number; moved: boolean } | null = null;
  let suppressClickUntil = 0;

  root.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    const row = (event.target as HTMLElement)?.closest?.<HTMLElement>(HORIZONTAL_SCROLL_SELECTOR);
    if (!row || row.scrollWidth <= row.clientWidth) return;
    drag = { row, pointerId: event.pointerId, startX: event.clientX, startLeft: row.scrollLeft, moved: false };
  }, { signal });

  root.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) < 5) return;
    drag.moved = true;
    drag.row.scrollLeft = drag.startLeft - dx;
    drag.row.classList.add('hscroll-dragging');
    event.preventDefault();
  }, { signal });

  const endDrag = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.moved) suppressClickUntil = performance.now() + 250;
    drag.row.classList.remove('hscroll-dragging');
    drag = null;
  };
  root.addEventListener('pointerup', endDrag, { signal });
  root.addEventListener('pointercancel', endDrag, { signal });

  // Capture phase so a drag ending on a chip does not also select it.
  root.addEventListener('click', event => {
    if (performance.now() < suppressClickUntil
      && (event.target as HTMLElement)?.closest?.(HORIZONTAL_SCROLL_SELECTOR)) {
      event.preventDefault();
      event.stopPropagation();
      suppressClickUntil = 0;
    }
  }, { capture: true, signal });
}
