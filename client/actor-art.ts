import type { Actor } from '../shared/types';
import { characterAppearanceKey, paintCharacterSheet } from './character-sprites';
import { externalSpriteSheets, loadExternalSpriteSheets, paintExternalSheet } from './sprite-sheet';
import { currentOutfit } from '../shared/clothing';

// Keep UI portraits and world sprites on the same character and clothing palette.
export function actorVariant(actor: Pick<Actor, 'id' | 'gender'>): string {
  return actor.gender === 'female' ? 'amelia' : ['adam', 'alex', 'bob'][Array.from(actor.id).reduce((sum, c) => sum + c.charCodeAt(0), 0) % 3];
}

// The curated characters have large heads ending around row 22. Match the
// original fabric palette so clothing never recolours hair, skin or outlines.
const shirtPalette = new Set([0x805e8e, 0x9f74a8, 0x5a444a, 0xa2394b, 0x6f494d, 0xae4a52,
  0x8b8bab, 0x9da3b7, 0x565972, 0x6c6e85, 0xc2b8d5, 0xd8d0e0, 0xa85377, 0xb95d72]);
export function tintActorShirt(ctx: CanvasRenderingContext2D, width: number, height: number, color: number, pose: 'run' | 'sit' | 'sit-front' = 'run'): Uint8Array {
  const pixels = ctx.getImageData(0, 0, width, height);
  const fabric = new Uint8Array(width * height);
  for (let y = pose === 'run' ? 22 : 24; y < Math.min(28, height); y++) for (let x = 0; x < width; x++) {
    const index = (y * width + x) * 4, r = pixels.data[index], g = pixels.data[index + 1], b = pixels.data[index + 2];
    if (!pixels.data[index + 3] || !shirtPalette.has((r << 16) | (g << 8) | b)) continue;
    fabric[y * width + x] = 1;
    const lighting = (r + g + b) / 360;
    pixels.data[index] = Math.min(255, (color >> 16) * lighting);
    pixels.data[index + 1] = Math.min(255, ((color >> 8) & 255) * lighting);
    pixels.data[index + 2] = Math.min(255, (color & 255) * lighting);
  }
  ctx.putImageData(pixels, 0, 0);
  return fabric;
}

/** Stitch clothing details over the same base character, keeping their identity. */
export function paintActorOutfit(ctx: CanvasRenderingContext2D, actor: Actor, pose: 'run' | 'sit' | 'sit-front', fabric: Uint8Array): void {
  const outfit = currentOutfit(actor);
  const student = actor.ageGroup === 'kid' || actor.ageGroup === 'teen';
  if (!outfit && !student) return;
  const frameWidth = pose === 'sit' ? 32 : 16;
  const original = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.save();
  for (let frame = 0; frame < ctx.canvas.width / frameWidth; frame++) {
    const x = frame * frameWidth + (frameWidth - 16) / 2;
    const direction = pose === 'run' ? Math.floor(frame / 6) : pose === 'sit-front' ? frame < 6 ? 3 : 1 : frame < 6 ? 0 : 2;
    const front = direction === 3, back = direction === 1;
    // Each animation shifts the small torso. Fit stitching to its fabric bounds
    // instead of the face; the original fabric mask clips out hands and hair.
    let top = 32, bottom = 0;
    for (let y = 22; y < 28; y++) for (let dx = 0; dx < frameWidth; dx++) {
      if (fabric[y * ctx.canvas.width + frame * frameWidth + dx]) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
    }
    const rect = (dx: number, y: number, w: number, h: number, color: string) => {
      if (top > bottom) return;
      const y1 = top + Math.floor((y - 14) / 10 * (bottom - top + 1));
      const y2 = top + Math.max(1, Math.ceil((y + h - 14) / 10 * (bottom - top + 1)));
      ctx.fillStyle = color; ctx.fillRect(x + dx, y1, w, Math.max(1, y2 - y1));
    };
    if (student) { // school/college backpack straps + bag on the back
      const bag = actor.ageGroup === 'kid' ? '#c0392b' : '#2e6b8a';
      if (back) { rect(4, 14, 8, 9, bag); rect(6, 17, 4, 3, '#f2d154'); }
      else { rect(4, 14, 2, 7, bag); rect(10, 14, 2, 7, bag); if (front) rect(7, 20, 2, 2, '#f2d154'); }
    } else if (outfit?.gang === 'malwa') { rect(3, 14, 11, 2, '#f59e0b'); if (front) { rect(7, 15, 2, 8, '#fbbf24'); rect(8, 17, 1, 1, '#7c2d12'); } }
    else if (outfit?.gang === 'sarafa') { if (front) { rect(6, 15, 5, 1, '#e5e7eb'); rect(7, 16, 3, 1, '#cbd5e1'); rect(8, 17, 1, 2, '#f8fafc'); } rect(4, 14, 2, 5, '#172554'); rect(11, 14, 2, 5, '#172554'); }
    else if (outfit?.id.includes('kurta')) {
      if (front) { rect(7, 15, 2, 8, '#d7bc91'); rect(8, 17, 1, 1, '#665a5b'); rect(8, 20, 1, 1, '#665a5b'); }
    } else if (outfit?.id === 'denim-shirt') {
      if (front) { rect(4, 17, 3, 2, '#8eafc6'); rect(10, 17, 3, 2, '#8eafc6'); rect(8, 15, 1, 9, '#b7c8ce'); }
    } else if (outfit?.role === 'coder') {
      if (front) { rect(6, 14, 4, 2, '#e7ede9'); rect(8, 16, 1, 6, '#354b75'); rect(11, 19, 2, 3, '#eef0d8'); }
    } else if (outfit?.role === 'barista' || outfit?.role === 'bartender') {
      rect(4, 14, 2, 4, '#e1d4bc'); rect(11, 14, 2, 4, '#e1d4bc');
      if (front) { rect(6, 17, 5, 6, '#543e3d'); rect(7, 21, 3, 1, '#c59d76'); }
    } else if (outfit?.role === 'shop') {
      if (front) { rect(7, 14, 3, 8, '#ede4c9'); rect(11, 18, 2, 2, '#f2d89b'); }
    } else if (outfit?.role === 'courier' || outfit?.role === 'firefighter') {
      rect(3, 19, 11, 1, '#eee9ae'); rect(4, 23, 9, 1, '#eee9ae');
      if (front) rect(8, 15, 1, 9, '#38444c');
    } else if (outfit?.role === 'mechanic') {
      rect(4, 15, 2, 6, '#283d5b'); rect(11, 15, 2, 6, '#283d5b'); rect(4, 23, 9, 1, '#293747');
      if (front) rect(7, 18, 3, 2, '#aebdbe');
    } else if (outfit?.role === 'police') {
      rect(3, 14, 3, 1, '#e1d1a3'); rect(11, 14, 3, 1, '#e1d1a3'); rect(4, 23, 9, 1, '#3c3438');
      if (front) { rect(5, 17, 2, 2, '#efd87a'); rect(10, 18, 3, 1, '#725e49'); }
    } else if (outfit?.role === 'paramedic') {
      rect(4, 23, 9, 1, '#398c8b');
      if (front || back) { rect(7, 17, 3, 1, '#ba4d57'); rect(8, 16, 1, 3, '#ba4d57'); }
      else { rect(direction === 0 ? 11 : 4, 17, 2, 2, '#ba4d57'); }
    }
  }
  ctx.restore();
  const painted = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let pixel = 0; pixel < fabric.length; pixel++) if (!fabric[pixel]) {
    const i = pixel * 4;
    painted.data[i] = original.data[i]; painted.data[i + 1] = original.data[i + 1];
    painted.data[i + 2] = original.data[i + 2]; painted.data[i + 3] = original.data[i + 3];
  }
  ctx.putImageData(painted, 0, 0);
}

const portraits = new Map<string, Promise<string>>();
export const actorAppearance = (actor: Actor) => characterAppearanceKey(actor);

/** Portrait bust painted by the same procedural character renderer as the
 * world sprite, so DilSe/IndoreGram/Contacts/Messages/WorkPlace/HUD match. */
export function actorPortrait(actor: Actor): Promise<string> {
  const key = actorAppearance(actor);
  const cached = portraits.get(key); if (cached) return cached;
  const portrait = loadExternalSpriteSheets().then(() => {
    const sheet = document.createElement('canvas'); sheet.width = 384; sheet.height = 32;
    const sctx = sheet.getContext('2d')!; sctx.imageSmoothingEnabled = false;
    if (!externalSpriteSheets() || !paintExternalSheet(sctx, actor, 'run')) paintCharacterSheet(sctx, actor, 'run');
    const crop = document.createElement('canvas'); crop.width = 16; crop.height = 32;
    crop.getContext('2d')!.drawImage(sheet, 18 * 16, 0, 16, 32, 0, 0, 16, 32);
    return crop.toDataURL('image/png');
  }).catch(error => { portraits.delete(key); throw error; });
  portraits.set(key, portrait); return portrait;
}
