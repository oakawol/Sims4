import { describe, expect, it } from 'vitest';
import { INTERNAL_DIR_ROW, INTERNAL_FRAME_TO_EXTERNAL, parseSpriteSheetLayout, spriteFrameRect, tintSpritePixels } from '../client/sprite-sheet';
import { OUTLINE, paintCharacterPixels } from '../client/character-sprites';
import type { Actor } from '../shared/types';

const actor = (patch: Partial<Actor> = {}): Actor => ({
  id: 'npc_test', name: 'Test Person', gender: 'male', zone: 'town', home: 'home', job: 'Unemployed',
  workplace: '', color: 0x0e7c86, skin: 0xc68863, hair: 0x201510, facing: 'down', activity: 'Idle',
  cash: 0, bank: 0, needs: {} as Actor['needs'], inventory: {}, relationships: {}, contacts: [],
  wanted: 0, jailUntil: 0, hospitalUntil: 0, x: 0, y: 0, ...patch,
} as Actor);
const px = (buf: { data: Uint8ClampedArray }, x: number, y: number) => {
  const i = (y * 16 + x) * 4; return [buf.data[i], buf.data[i + 1], buf.data[i + 2], buf.data[i + 3]];
};
const hexRgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];

describe('PNG sprite sheet layout', () => {
  it('accepts 16x32 and 32x32 frames, rejects bad grids', () => {
    expect(parseSpriteSheetLayout(64, 128)).toEqual({ frameWidth: 16, frameHeight: 32, cols: 4, rows: 4 });
    expect(parseSpriteSheetLayout(128, 128)).toEqual({ frameWidth: 32, frameHeight: 32, cols: 4, rows: 4 });
    expect(parseSpriteSheetLayout(63, 128)).toBeNull();
    expect(parseSpriteSheetLayout(0, 0)).toBeNull();
  });
  it('rows are Down/Right/Up/Left and internal cycle maps idle-step-idle-step', () => {
    const l = parseSpriteSheetLayout(64, 128)!;
    expect(spriteFrameRect(l, 'down', 0)).toEqual({ x: 0, y: 0, w: 16, h: 32 });
    expect(spriteFrameRect(l, 'right', 1).y).toBe(32);
    expect(spriteFrameRect(l, 'up', 2).y).toBe(64);
    expect(spriteFrameRect(l, 'left', 3)).toEqual({ x: 48, y: 96, w: 16, h: 32 });
    expect(INTERNAL_FRAME_TO_EXTERNAL).toEqual([0, 1, 2, 3, 0, 0]);
    expect(INTERNAL_DIR_ROW).toEqual({ 0: 1, 1: 3, 2: 2, 3: 0 }); // right,up,left,down -> rows
  });
  it('tints sentinel skin/hair/shirt/pants, keeps outline colours', () => {
    const data = new Uint8ClampedArray([
      0, 255, 255, 255, 255, 0, 255, 255, 255, 255, 0, 255, 0, 255, 0, 255, 35, 23, 18, 255, 0, 0, 0, 0,
    ]);
    const out = tintSpritePixels(data, { skin: '#c68863', hair: '#201510', top: '#b49a69', bottom: '#334155', accent: '#f2d154' });
    const at = (n: number) => [...out.slice(n * 4, n * 4 + 4)];
    expect(at(0)).not.toEqual([0, 255, 255, 255]); // skin tinted (police khaki top below)
    expect(at(2)[0]).toBeGreaterThan(at(2)[2]); // khaki-ish, not yellow sentinel
    expect(at(4)).toEqual([35, 23, 18, 255]); // outline untouched
    expect(at(5)).toEqual([0, 0, 0, 0]); // transparent untouched
  });
});

describe('Stardew pixel-buffer fallback (reference proportions)', () => {
  it('paints a 16x32 buffer with 1px umber outline around silhouette', () => {
    const buf = paintCharacterPixels(actor(), 3, 0);
    expect(buf.width).toBe(16); expect(buf.height).toBe(32);
    const outline = hexRgb(OUTLINE);
    let outlinePx = 0, opaque = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) {
      const p = px(buf, x, y); if (p[3]) opaque++;
      if (p.join() === outline.join()) outlinePx++;
    }
    expect(opaque).toBeGreaterThan(220); expect(outlinePx).toBeGreaterThan(30);
  });
  it('big hair cap, 2px eyes with catchlights, brown shoes', () => {
    const buf = paintCharacterPixels(actor(), 3, 0);
    // hair occupies top rows across most of the width
    let hairTop = 0; for (let x = 0; x < 16; x++) if (px(buf, x, 1)[3]) hairTop++;
    expect(hairTop).toBeGreaterThanOrEqual(10);
    // white catchlight pixels exist in face area
    let whites = 0; for (let y = 4; y < 14; y++) for (let x = 0; x < 16; x++)
      if (px(buf, x, y).join() === '255,255,255,255') whites++;
    expect(whites).toBeGreaterThanOrEqual(2);
    // shoes at feet row are brown, not black blocks
    const shoe = px(buf, 5, 31); expect(shoe[3]).toBe(255); expect(shoe[0]).toBeGreaterThan(shoe[2]);
  });
  it('walk cycle bobs and side stride differs from idle', () => {
    const idle = paintCharacterPixels(actor(), 0, 0);
    const step = paintCharacterPixels(actor(), 0, 2);
    expect(Buffer.from(step.data).equals(Buffer.from(idle.data))).toBe(false);
    const downIdle = paintCharacterPixels(actor(), 3, 0);
    const downStep = paintCharacterPixels(actor(), 3, 2);
    expect(Buffer.from(downStep.data).equals(Buffer.from(downIdle.data))).toBe(false);
  });
  it('role palettes differ in buffer (police khaki vs doctor white)', () => {
    const police = paintCharacterPixels(actor({ job: 'Police officer' }), 3, 0);
    const doctor = paintCharacterPixels(actor({ job: 'Doctor' }), 3, 0);
    expect(Buffer.from(police.data).equals(Buffer.from(doctor.data))).toBe(false);
  });
});
