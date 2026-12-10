import { STREET_PROPS, TOWN } from './world';

/**
 * Deterministic decoration for the grass blocks between the 240x180
 * avenues: pocket parks, footpaths, benches, flowerbeds, lamps, extra
 * trees and painted parking bays. Purely visual — nothing here is added
 * to collision/pathfinding, and every item is placed clear of building
 * footprints (plus door/entrance margin), carriageways and their
 * footpaths, existing trees and street props, so no route is blocked
 * or visually obstructed. Same layout on every load (seeded, no RNG
 * state): client/static-layers.ts bakes it into the static town layer.
 */
export type GrassDecorKind =
  | 'pocket-park' | 'footpath' | 'bench' | 'flowerbed' | 'lamp' | 'tree' | 'parking-bay';

export interface GrassDecor {
  kind: GrassDecorKind;
  /** Top-left corner and size, in town tiles. */
  x: number; y: number; w: number; h: number;
  /** Stable per-item variation seed for the renderer (colours, sizes). */
  seed: number;
}

export interface GrassBlock { x: number; y: number; w: number; h: number }

const overlaps = (a: GrassBlock, b: GrassBlock, margin = 0) =>
  a.x < b.x + b.w + margin && a.x + a.w > b.x - margin &&
  a.y < b.y + b.h + margin && a.y + a.h > b.y - margin;

/** Grass rectangles between avenues, inset past carriageway + footpath. */
export function grassBlocks(): GrassBlock[] {
  const xs = [0, ...TOWN.roads.filter(r => r.points[0].x === r.points[1].x).map(r => r.points[0].x), TOWN.width]
    .sort((a, b) => a - b);
  const ys = [0, ...TOWN.roads.filter(r => r.points[0].y === r.points[1].y).map(r => r.points[0].y), TOWN.height]
    .sort((a, b) => a - b);
  const blocks: GrassBlock[] = [];
  for (let xi = 0; xi < xs.length - 1; xi++) for (let yi = 0; yi < ys.length - 1; yi++) {
    const x0 = xs[xi] + (xs[xi] === 0 ? 1.5 : 3.4), x1 = xs[xi + 1] - (xs[xi + 1] === TOWN.width ? 1.5 : 3.4);
    const y0 = ys[yi] + (ys[yi] === 0 ? 1.5 : 3.4), y1 = ys[yi + 1] - (ys[yi + 1] === TOWN.height ? 1.5 : 3.4);
    if (x1 - x0 >= 9 && y1 - y0 >= 7) blocks.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  return blocks;
}

// Building footprints with door/entrance-path margin, road+footpath strips.
const buildingRects: GrassBlock[] = TOWN.buildings.map(b =>
  ({ x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 5 }));
const roadRects: GrassBlock[] = TOWN.roads.map(r => {
  const [a, b] = r.points, half = r.width / 2 + 1;
  return a.y === b.y
    ? { x: 0, y: a.y - half, w: TOWN.width, h: half * 2 }
    : { x: a.x - half, y: 0, w: half * 2, h: TOWN.height };
});
const propRects: GrassBlock[] = STREET_PROPS.map(p =>
  ({ x: p.x - .8, y: p.y - .8, w: (p.w || 1) + 1.6, h: (p.h || 1) + 1.6 }));

const FLAT: GrassDecorKind[] = ['pocket-park', 'footpath'];
function isClear(item: GrassDecor, placed: GrassDecor[]): boolean {
  if (item.x < 1 || item.y < 1 || item.x + item.w > TOWN.width - 1 || item.y + item.h > TOWN.height - 1) return false;
  if (buildingRects.some(r => overlaps(item, r))) return false;
  if (roadRects.some(r => overlaps(item, r))) return false;
  if (!FLAT.includes(item.kind) && propRects.some(r => overlaps(item, r))) return false;
  // Existing tree sprites: flat lawns/paths may run under them, the rest may not.
  if (!FLAT.includes(item.kind) && TOWN.trees.some(t =>
    t.x > item.x - .9 && t.x < item.x + item.w + .9 && t.y > item.y - .9 && t.y < item.y + item.h + .9)) return false;
  for (const other of placed) {
    if (!overlaps(item, other, .25)) continue;
    // Paths may cross lawns/paths; small furniture may sit in a pocket park.
    if (item.kind === 'footpath' && FLAT.includes(other.kind)) continue;
    if (other.kind === 'pocket-park' && item.kind !== 'parking-bay') continue;
    if (item.kind === 'pocket-park' && other.kind === 'footpath') continue;
    return false;
  }
  return true;
}

// Small deterministic PRNG (mulberry32) seeded per block.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let cache: GrassDecor[] | undefined;

export function grassBlockDecor(): readonly GrassDecor[] {
  if (cache) return cache;
  const placed: GrassDecor[] = [];
  const tryPlace = (block: GrassBlock, rand: () => number, kind: GrassDecorKind,
    w: number, h: number, attempts = 48): boolean => {
    for (let i = 0; i < attempts; i++) {
      const item: GrassDecor = {
        kind, w, h, seed: Math.floor(rand() * 1e9),
        x: block.x + rand() * Math.max(0, block.w - w),
        y: block.y + rand() * Math.max(0, block.h - h),
      };
      if (isClear(item, placed)) { placed.push(item); return true; }
    }
    return false;
  };

  grassBlocks().forEach((block, index) => {
    const rand = rng(0x9E3779B9 ^ (index * 2654435761));
    // Pocket park lawn in most blocks.
    if (rand() < .8 && !tryPlace(block, rand, 'pocket-park', 9 + rand() * 4, 6 + rand() * 2.5))
      tryPlace(block, rand, 'pocket-park', 6.5, 4.5);
    // Paved footpaths across the grass (flat, walkable-looking).
    const paths = 1 + Math.floor(rand() * 2);
    for (let i = 0; i < paths; i++) {
      const length = 8 + rand() * 8;
      if (rand() < .5) tryPlace(block, rand, 'footpath', Math.min(length, block.w - 1), .9);
      else tryPlace(block, rand, 'footpath', .9, Math.min(length, block.h - 1));
    }
    // Painted parking bays along one block edge in about half the blocks:
    // a row of three flat bays facing the avenue, only if the whole row fits.
    if (rand() < .55) {
      const edges = ['top', 'bottom', 'left', 'right'].sort(() => rand() - .5);
      let parked = false;
      for (const edge of edges) {
        if (parked) break;
        const horizontal = edge === 'top' || edge === 'bottom';
        const bayW = horizontal ? 2.8 : 4.4, bayH = horizontal ? 4.4 : 2.8, gap = .35;
        const rowW = horizontal ? bayW * 3 + gap * 2 : bayW;
        const rowH = horizontal ? bayH : bayH * 3 + gap * 2;
        if (rowW > block.w || rowH > block.h) continue;
        for (let attempt = 0; attempt < 8 && !parked; attempt++) {
          const startX = edge === 'left' ? block.x : edge === 'right' ? block.x + block.w - rowW
            : block.x + rand() * (block.w - rowW);
          const startY = edge === 'top' ? block.y : edge === 'bottom' ? block.y + block.h - rowH
            : block.y + rand() * (block.h - rowH);
          const bays: GrassDecor[] = [0, 1, 2].map(i => ({
            kind: 'parking-bay' as const, seed: Math.floor(rand() * 1e9), w: bayW, h: bayH,
            x: startX + (horizontal ? i * (bayW + gap) : 0),
            y: startY + (horizontal ? 0 : i * (bayH + gap)),
          }));
          if (bays.every(bay => isClear(bay, placed))) { placed.push(...bays); parked = true; }
        }
      }
    }
    for (let i = 0; i < 2; i++) tryPlace(block, rand, 'bench', 1.9, .65);
    for (let i = 0; i < 2; i++) tryPlace(block, rand, 'flowerbed', 2.5, 1.25);
    for (let i = 0; i < 2; i++) tryPlace(block, rand, 'lamp', .45, .45);
    for (let i = 0; i < 3; i++) tryPlace(block, rand, 'tree', 1.7, 1.7);
  });

  cache = placed;
  return cache;
}
