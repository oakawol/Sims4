import { describe, expect, it } from 'vitest';
import {
  clampHudPosition,
  parseStoredHudPosition,
  serializeHudPosition,
} from '../client/hud-drag';

const viewport = { width: 1280, height: 800 };
const panel = { width: 210, height: 320 };

describe('draggable player HUD position', () => {
  it('keeps a position already inside the viewport untouched', () => {
    expect(clampHudPosition({ x: 500, y: 300 }, panel, viewport)).toEqual({ x: 500, y: 300 });
  });

  it('clamps the panel inside every viewport edge', () => {
    expect(clampHudPosition({ x: -400, y: -90 }, panel, viewport)).toEqual({ x: 4, y: 4 });
    expect(clampHudPosition({ x: 5000, y: 5000 }, panel, viewport))
      .toEqual({ x: 1280 - 210 - 4, y: 800 - 320 - 4 });
  });

  it('pins an oversized panel to the margin instead of pushing it off screen', () => {
    const small = { width: 300, height: 400 };
    expect(clampHudPosition({ x: 120, y: 120 }, panel, small)).toEqual({ x: 86, y: 76 });
    expect(clampHudPosition({ x: 120, y: 120 }, { width: 400, height: 500 }, small))
      .toEqual({ x: 4, y: 4 });
  });

  it('re-clamps a remembered position after the window shrinks', () => {
    const saved = { x: 1000, y: 420 };
    expect(clampHudPosition(saved, panel, { width: 800, height: 600 }))
      .toEqual({ x: 800 - 210 - 4, y: 600 - 320 - 4 });
  });

  it('round-trips the persisted position through localStorage format', () => {
    const raw = serializeHudPosition({ x: 123.6, y: 45.2 });
    expect(parseStoredHudPosition(raw)).toEqual({ x: 124, y: 45 });
  });

  it('rejects missing or corrupt stored positions', () => {
    expect(parseStoredHudPosition(null)).toBeNull();
    expect(parseStoredHudPosition('')).toBeNull();
    expect(parseStoredHudPosition('not json')).toBeNull();
    expect(parseStoredHudPosition('{"x":"left","y":10}')).toBeNull();
    expect(parseStoredHudPosition('{"x":10}')).toBeNull();
  });
});
