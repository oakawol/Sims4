import type { Actor } from '../shared/types';
import { characterDescriptor } from './character-sprites';

/** Real PNG sprite-sheet support.
 *
 * Drop files into `public/sprites/` (served at `/sprites/…`; Vite's public
 * dir is the repo-root `public/`, so this is the folder the spec calls
 * `client/public/sprites/`):
 *   character_base.png  (required to activate)
 *   hair_sheet.png      (optional overlay layer)
 *   outfit_sheet.png    (optional overlay layer)
 *
 * Layout: 4 columns (walk frames: idle, step-left, idle, step-right) x
 * 4 rows (Down, Right, Up, Left). Frame size 16x32 (sheet 64x128) or
 * 32x32 (sheet 128x128); other even multiples of a 4x4 grid are accepted
 * and scaled nearest-neighbour into the game's 16x32 frame.
 *
 * Per-NPC palette tinting: paint template areas with these sentinel
 * colours (any shade of them — luminance shading is preserved):
 *   skin #00FFFF · hair #FF00FF · shirt/top #FFFF00 · pants #00FF00 ·
 *   accent #FF8000
 * Every other colour (outlines, shoes, eyes) is kept exactly as drawn.
 * When no PNG is present the procedural pixel-art fallback is used.
 */
export const SPRITE_SHEET_PATHS = {
  base: 'sprites/character_base.png',
  hair: 'sprites/hair_sheet.png',
  outfit: 'sprites/outfit_sheet.png',
} as const;
export const SPRITE_DIRECTIONS = ['down', 'right', 'up', 'left'] as const;
export type SpriteDirection = typeof SPRITE_DIRECTIONS[number];
/** Internal sheet order used by the game: right, up, left, down. */
export const INTERNAL_DIR_ROW: Record<number, number> = { 0: 1, 1: 3, 2: 2, 3: 0 };
/** Internal 6-frame cycle -> external 4-frame cycle (idle/stepL/idle/stepR). */
export const INTERNAL_FRAME_TO_EXTERNAL = [0, 1, 2, 3, 0, 0] as const;

export interface SpriteSheetLayout { frameWidth: number; frameHeight: number; cols: 4; rows: 4 }
export function parseSpriteSheetLayout(width: number, height: number): SpriteSheetLayout | null {
  if (!width || !height || width % 4 || height % 4) return null;
  const frameWidth = width / 4, frameHeight = height / 4;
  if (frameWidth < 8 || frameHeight < 16 || frameWidth > 128 || frameHeight > 128) return null;
  return { frameWidth, frameHeight, cols: 4, rows: 4 };
}
export function spriteFrameRect(layout: SpriteSheetLayout, dir: SpriteDirection, frame: number) {
  return { x: (frame % 4) * layout.frameWidth, y: SPRITE_DIRECTIONS.indexOf(dir) * layout.frameHeight, w: layout.frameWidth, h: layout.frameHeight };
}

const SENTINELS: Record<string, 'skin' | 'hair' | 'top' | 'bottom' | 'accent'> = {
  '0,255,255': 'skin', '255,0,255': 'hair', '255,255,0': 'top', '0,255,0': 'bottom', '255,128,0': 'accent',
};
const rgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] as const;
/** Recolour sentinel areas of an RGBA buffer to the actor palette,
 * preserving the template's shading via luminance ratio. Pure/testable. */
export function tintSpritePixels(data: Uint8ClampedArray, palette: Record<'skin' | 'hair' | 'top' | 'bottom' | 'accent', string>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  for (let i = 0; i < out.length; i += 4) {
    if (!out[i + 3]) continue;
    // Match a sentinel hue family: dominant channels identify the marker,
    // so shaded variants (e.g. dark cyan) still tint.
    const [r, g, b] = [out[i], out[i + 1], out[i + 2]];
    const key = `${r > 110 ? 255 : 0},${g > 110 ? 255 : 0},${b > 110 ? 255 : 0}`;
    const slot = SENTINELS[key] || (r > 160 && g > 70 && g < 180 && b < 70 ? 'accent' : undefined);
    if (!slot) continue;
    // Only near-pure sentinel hues count, so real art colours survive.
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max - min < 90) continue;
    const lum = Math.min(1.25, Math.max(.25, (0.299 * r + 0.587 * g + 0.114 * b) / 150));
    const [tr, tg, tb] = rgb(palette[slot]);
    out[i] = Math.min(255, tr * lum); out[i + 1] = Math.min(255, tg * lum); out[i + 2] = Math.min(255, tb * lum);
  }
  return out;
}

export interface ExternalSpriteSheets { base: HTMLImageElement; hair?: HTMLImageElement; outfit?: HTMLImageElement; layout: SpriteSheetLayout }
let external: ExternalSpriteSheets | null = null;
let loadPromise: Promise<ExternalSpriteSheets | null> | null = null;
export const externalSpriteSheets = () => external;
export const spriteSheetMode = () => external ? 'png' : 'procedural';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth ? img : null);
    img.onerror = () => resolve(null);
    img.src = `${import.meta.env?.BASE_URL || './'}${src}`;
  });
}
/** Probe public/sprites once; missing files silently keep the fallback. */
export function loadExternalSpriteSheets(): Promise<ExternalSpriteSheets | null> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    if (typeof Image === 'undefined') return null;
    const base = await loadImage(SPRITE_SHEET_PATHS.base);
    if (!base) return null;
    const layout = parseSpriteSheetLayout(base.naturalWidth, base.naturalHeight);
    if (!layout) return null;
    const [hair, outfit] = await Promise.all([loadImage(SPRITE_SHEET_PATHS.hair), loadImage(SPRITE_SHEET_PATHS.outfit)]);
    external = { base, layout, ...(hair && parseSpriteSheetLayout(hair.naturalWidth, hair.naturalHeight) ? { hair } : {}),
      ...(outfit && parseSpriteSheetLayout(outfit.naturalWidth, outfit.naturalHeight) ? { outfit } : {}) };
    return external;
  })().catch(() => null);
  return loadPromise;
}

/** Bake one actor's internal sheet (run 24 / sit 12 frames) from the PNG
 * layers with palette tinting, nearest-neighbour, into a canvas context. */
export function paintExternalSheet(ctx: CanvasRenderingContext2D, actor: Actor, pose: 'run' | 'sit' | 'sit-front'): boolean {
  if (!external) return false;
  const { layout } = external, palette = characterDescriptor(actor).palette;
  const layers = [external.base, external.hair, external.outfit].filter(Boolean) as HTMLImageElement[];
  const frameWidth = pose === 'sit' ? 32 : 16, frames = pose === 'run' ? 24 : 12;
  const tmp = document.createElement('canvas'); tmp.width = layout.frameWidth; tmp.height = layout.frameHeight;
  const tctx = tmp.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = false;
  for (let f = 0; f < frames; f++) {
    const internalDir = pose === 'run' ? Math.floor(f / 6) : pose === 'sit-front' ? (f < 6 ? 3 : 1) : (f < 6 ? 0 : 2);
    const row = INTERNAL_DIR_ROW[internalDir];
    const extFrame = pose === 'run' ? INTERNAL_FRAME_TO_EXTERNAL[f % 6] : 0;
    const sx = extFrame * layout.frameWidth, sy = row * layout.frameHeight;
    const dx = f * frameWidth + (frameWidth - 16) / 2;
    for (const layer of layers) {
      tctx.clearRect(0, 0, tmp.width, tmp.height);
      tctx.imageSmoothingEnabled = false;
      tctx.drawImage(layer, sx, sy, layout.frameWidth, layout.frameHeight, 0, 0, tmp.width, tmp.height);
      const img = tctx.getImageData(0, 0, tmp.width, tmp.height);
      img.data.set(tintSpritePixels(img.data, palette));
      tctx.putImageData(img, 0, 0);
      ctx.drawImage(tmp, dx, 0, 16, 32);
    }
  }
  return true;
}
