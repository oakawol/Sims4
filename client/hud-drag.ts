import './hud-drag.css';

/**
 * Draggable HUD panels.
 *
 * The left player HUD card (profile + needs + minimap) can be dragged
 * anywhere on screen by its grip handle (or by the profile heading,
 * avoiding its buttons). The town connection ribbon is draggable too,
 * with a small movement threshold so a plain click still expands it.
 * Positions persist in localStorage; double-clicking the handle or the
 * reset button returns the panel to its stylesheet default position.
 * The phone is deliberately not draggable.
 */

export interface HudPosition { x: number; y: number }
export interface HudSize { width: number; height: number }
export interface HudViewport { width: number; height: number }

export const HUD_POSITION_KEY = 'indore-player-hud-position-v1';
export const RIBBON_POSITION_KEY = 'indore-town-ribbon-position-v1';
const EDGE_MARGIN = 4;
const DRAG_THRESHOLD = 4;

/** Clamp a panel's top-left corner so the whole panel stays on screen. */
export function clampHudPosition(
  pos: HudPosition,
  size: HudSize,
  viewport: HudViewport,
  margin = EDGE_MARGIN,
): HudPosition {
  const maxX = Math.max(margin, viewport.width - size.width - margin);
  const maxY = Math.max(margin, viewport.height - size.height - margin);
  return {
    x: Math.min(Math.max(pos.x, margin), maxX),
    y: Math.min(Math.max(pos.y, margin), maxY),
  };
}

export function parseStoredHudPosition(raw: string | null): HudPosition | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<HudPosition>;
    if (typeof value?.x !== 'number' || typeof value?.y !== 'number') return null;
    if (!Number.isFinite(value.x) || !Number.isFinite(value.y)) return null;
    return { x: value.x, y: value.y };
  } catch {
    return null;
  }
}

export function serializeHudPosition(pos: HudPosition): string {
  return JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) });
}

function readStored(key: string): HudPosition | null {
  try { return parseStoredHudPosition(localStorage.getItem(key)); } catch { return null; }
}

function store(key: string, pos: HudPosition | null): void {
  try {
    if (pos) localStorage.setItem(key, serializeHudPosition(pos));
    else localStorage.removeItem(key);
  } catch { /* storage unavailable: drag still works for this session */ }
}

interface DraggableOptions {
  storageKey: string;
  /** Elements (or selectors within the panel) that start a drag. */
  handles: HTMLElement[];
  /** Ignore drags starting on interactive descendants. */
  ignoreInteractive: boolean;
  /** Movement (px) before the drag engages; clicks below it pass through. */
  threshold: number;
}

function applyPosition(panel: HTMLElement, pos: HudPosition): void {
  const rect = panel.getBoundingClientRect();
  const clamped = clampHudPosition(
    pos,
    { width: rect.width, height: rect.height },
    { width: window.innerWidth, height: window.innerHeight },
  );
  panel.style.left = `${clamped.x}px`;
  panel.style.top = `${clamped.y}px`;
  panel.style.right = 'auto';
  panel.style.bottom = 'auto';
  panel.classList.add('hud-drag-positioned');
}

function resetPosition(panel: HTMLElement, storageKey: string): void {
  panel.style.left = '';
  panel.style.top = '';
  panel.style.right = '';
  panel.style.bottom = '';
  panel.classList.remove('hud-drag-positioned');
  store(storageKey, null);
}

function makeDraggable(panel: HTMLElement, options: DraggableOptions): void {
  const saved = readStored(options.storageKey);
  if (saved) {
    // Panel may still be laying out (connecting state); apply now and
    // re-clamp once it has its real size.
    applyPosition(panel, saved);
    requestAnimationFrame(() => applyPosition(panel, saved));
  }

  let drag: {
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    active: boolean;
  } | null = null;
  let suppressNextClick = false;

  const onPointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.active) {
      if (Math.hypot(dx, dy) < options.threshold) return;
      drag.active = true;
      panel.classList.add('hud-dragging');
      document.body.classList.add('hud-drag-active');
    }
    event.preventDefault();
    applyPosition(panel, { x: drag.originX + dx, y: drag.originY + dy });
  };

  const endDrag = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const wasActive = drag.active;
    drag = null;
    panel.classList.remove('hud-dragging');
    document.body.classList.remove('hud-drag-active');
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
    if (wasActive) {
      suppressNextClick = true;
      const rect = panel.getBoundingClientRect();
      store(options.storageKey, { x: rect.left, y: rect.top });
    }
  };

  for (const handle of options.handles) {
    handle.addEventListener('pointerdown', (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      const target = event.target as HTMLElement;
      if (options.ignoreInteractive
        && target.closest('button, a, input, textarea, select, summary, [contenteditable]')) return;
      const rect = panel.getBoundingClientRect();
      drag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: rect.left,
        originY: rect.top,
        active: false,
      };
      // Capture on the handle so fast pointer movement outside the panel
      // keeps dragging; move/up listeners live on window as a fallback.
      try { handle.setPointerCapture(event.pointerId); } catch { /* not fatal */ }
      window.addEventListener('pointermove', onPointerMove, { passive: false });
      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);
      if (options.threshold === 0) event.preventDefault();
    });
  }

  // A drag that ends over a button must not also click that button
  // (e.g. expanding the ribbon or opening the town map).
  panel.addEventListener('click', (event) => {
    if (!suppressNextClick) return;
    suppressNextClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  const reclamp = () => {
    if (!panel.classList.contains('hud-drag-positioned')) return;
    const rect = panel.getBoundingClientRect();
    applyPosition(panel, { x: rect.left, y: rect.top });
    const next = panel.getBoundingClientRect();
    store(options.storageKey, { x: next.left, y: next.top });
  };
  window.addEventListener('resize', reclamp);
  document.addEventListener('fullscreenchange', reclamp);
}

function enhancePlayerHud(panel: HTMLElement): void {
  if (panel.dataset.hudDrag === 'ready') return;
  panel.dataset.hudDrag = 'ready';

  const handle = document.createElement('div');
  handle.className = 'hud-drag-handle';
  handle.title = 'Drag to move · double-click to reset position';
  handle.setAttribute('role', 'button');
  handle.setAttribute('aria-label', 'Move player panel. Double-click to reset its position.');
  handle.innerHTML = `<span class="hud-drag-grip" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>
    <span class="hud-drag-label" aria-hidden="true">Move</span>
    <button type="button" class="hud-drag-reset" title="Reset panel position" aria-label="Reset panel position">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8" cy="8" r="3.2"/><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"/></svg>
    </button>`;
  panel.prepend(handle);

  handle.querySelector('.hud-drag-reset')!.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    resetPosition(panel, HUD_POSITION_KEY);
  });
  handle.addEventListener('dblclick', (event) => {
    if ((event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    resetPosition(panel, HUD_POSITION_KEY);
  });

  // The profile heading is a second, larger grab area; its help button
  // and the minimap below stay fully clickable because drags starting on
  // interactive descendants are ignored and the minimap is not a handle.
  const heading = panel.querySelector<HTMLElement>('.life-card-heading');
  const handles = heading ? [handle, heading] : [handle];
  heading?.classList.add('hud-drag-heading');
  makeDraggable(panel, {
    storageKey: HUD_POSITION_KEY,
    handles,
    ignoreInteractive: true,
    threshold: 0,
  });
}

function enhanceRibbon(ribbon: HTMLElement): void {
  if (ribbon.dataset.hudDrag === 'ready') return;
  ribbon.dataset.hudDrag = 'ready';
  ribbon.classList.add('hud-drag-ribbon');
  ribbon.title = 'Drag to move · double-click to reset position';
  ribbon.addEventListener('dblclick', () => resetPosition(ribbon, RIBBON_POSITION_KEY));
  makeDraggable(ribbon, {
    storageKey: RIBBON_POSITION_KEY,
    handles: [ribbon],
    ignoreInteractive: false,
    threshold: DRAG_THRESHOLD,
  });
}

let started = false;

/** Watch for HUD panels (they mount when a town session connects). */
export function initHudDrag(): void {
  if (started || typeof document === 'undefined') return;
  started = true;
  const scan = () => {
    document.querySelectorAll<HTMLElement>('.player-hud').forEach(enhancePlayerHud);
    document.querySelectorAll<HTMLElement>('.town-ribbon').forEach(enhanceRibbon);
  };
  scan();
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
}

initHudDrag();
