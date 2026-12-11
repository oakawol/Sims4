import Phaser from 'phaser';
import type { Actor } from '../shared/types';
import { characterAppearanceKey, paintCharacterSheet } from './character-sprites';
import { externalSpriteSheets, paintExternalSheet, spriteSheetMode } from './sprite-sheet';
import { makeGardenObjects } from './garden-art';
const rgba = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const shade = (color: number, amount: number) => rgba((((Math.min(255, Math.max(0, (color >> 16) + amount))) << 16) | ((Math.min(255, Math.max(0, ((color >> 8) & 255) + amount))) << 8) | Math.min(255, Math.max(0, (color & 255) + amount))));

export function makeLimeActor(scene: Phaser.Scene, actor: Actor, pose: 'run' | 'sit' | 'sit-front') {
  // Procedural Stardew-style sheet for every actor, cached per appearance.
  const key = `char-${pose}-${spriteSheetMode()}-${characterAppearanceKey(actor)}`;
  if (scene.textures.exists(key)) return key;
  const frameWidth = pose === 'sit' ? 32 : 16, frames = pose === 'run' ? 24 : 12;
  const tex = scene.textures.createCanvas(key, frameWidth * frames, 32)!;
  const ctx = tex.getContext(); ctx.imageSmoothingEnabled = false;
  if (!externalSpriteSheets() || !paintExternalSheet(ctx, actor, pose)) paintCharacterSheet(ctx, actor, pose);
  for (let frame = 0; frame < frames; frame++) tex.add(frame, 0, frame * frameWidth, 0, frameWidth, 32);
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  tex.refresh(); return key;
}

export function makeActor(scene: Phaser.Scene, key: string, shirt: number, skin: number, hair: number) {
  if (scene.textures.exists(key)) return;
  const texture = scene.textures.createCanvas(key, 24 * 8, 32 * 4)!;
  const ctx = texture.getContext();
  const rect = (x: number, y: number, w: number, h: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  ['down', 'left', 'right', 'up'].forEach((dir, row) => {
    for (let frame = 0; frame < 8; frame++) {
      const x = frame * 24, y = row * 32;
      const walk = frame < 4, step = frame === 1 ? -2 : frame === 3 ? 2 : 0;
      const work = frame === 4 || frame === 5, sleep = frame === 6, hurt = frame === 7;
      ctx.save(); ctx.translate(x, y);
      if (sleep || hurt) { ctx.translate(12, 20); ctx.rotate(Math.PI / 2); ctx.translate(-12, -20); }
      rect(6, 26, 5, 3, '#253139'); rect(13, 26 + (walk ? step : 0), 5, 3, '#253139');
      rect(7, 19, 4, 8 + (walk ? step : 0), '#405368'); rect(13, 19, 4, 8 - (walk ? step : 0), '#344556');
      rect(6, 10, 12, 11, shade(shirt, -18)); rect(8, 10, 8, 10, rgba(shirt));
      rect(7, 12, 2, 7, shade(shirt, 16)); rect(15, 12, 2, 7, shade(shirt, -28));
      rect(5, 12 + (walk ? -step : 0), 3, 8, rgba(skin)); rect(17, 12 + (walk ? step : 0), 3, 8, rgba(skin));
      if (work) { rect(3 + (frame % 2), 15, 6, 3, rgba(skin)); rect(16, 15 + frame % 2, 6, 3, rgba(skin)); rect(4, 20, 17, 2, '#263c44'); }
      rect(8, 3, 9, 9, shade(skin, -20)); rect(9, 3, 8, 8, rgba(skin));
      rect(7, 2, 11, 4, rgba(hair)); rect(7, 5, 2, 3, rgba(hair));
      if (dir === 'up') { rect(8, 4, 10, 6, rgba(hair)); rect(9, 9, 7, 2, shade(hair, 14)); }
      else if (dir === 'left') { rect(7, 6, 1, 2, '#26343a'); rect(7, 8, 3, 1, shade(skin, -35)); rect(15, 4, 3, 6, rgba(hair)); }
      else if (dir === 'right') { rect(16, 6, 1, 2, '#26343a'); rect(15, 8, 3, 1, shade(skin, -35)); rect(7, 4, 3, 6, rgba(hair)); }
      else { rect(10, 6, 1, 2, '#26343a'); rect(15, 6, 1, 2, '#26343a'); rect(12, 9, 3, 1, shade(skin, -42)); rect(9, 4, 7, 1, shade(hair, 20)); }
      if (work && shirt === 0x355c91) { rect(10, 13, 4, 2, '#d7c17c'); }
      ctx.restore(); texture.add(`${dir}-${frame}`, 0, x, y, 24, 32);
    }
  });
  texture.refresh();
}

export function makeObjects(scene: Phaser.Scene) {
  const canvas = (key: string, width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) => { const tex = scene.textures.createCanvas(key, width, height)!; draw(tex.getContext()); tex.refresh(); };
  canvas('tree', 48, 64, c => {
    const r = (x: number, y: number, w: number, h: number, color: string) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
    r(21, 38, 7, 24, '#805537'); r(25, 39, 3, 23, '#503e32'); r(11, 29, 26, 15, '#285f3f'); r(5, 17, 38, 18, '#367a47'); r(10, 8, 28, 20, '#52964c'); r(16, 3, 15, 22, '#77b25a'); r(9, 21, 8, 5, '#7bad58'); r(25, 14, 9, 5, '#99bf64'); r(17, 36, 5, 4, '#244c38');
  });
  for (const kind of ['dog', 'cat']) {
    const tex = scene.textures.createCanvas(kind, 24 * 4, 24)!; const c = tex.getContext();
    for (let f = 0; f < 4; f++) {
      const x = f * 24; c.fillStyle = kind === 'dog' ? '#c69661' : '#c5c2b8'; c.fillRect(x + 5, 9, 13, 8); c.fillRect(x + 14, 5, 7, 8); c.fillRect(x + 15, 3, 2, 4); c.fillRect(x + 19, 3, 2, 4); c.fillRect(x + 3, 7 + f % 2, 3, 7); c.fillStyle = '#7e654c'; c.fillRect(x + 6, 16, 3, 3 + f % 2); c.fillRect(x + 15, 16, 3, 4 - f % 2); c.fillStyle = '#253534'; c.fillRect(x + 19, 7, 1, 2); c.fillRect(x + 20, 10, 2, 2); tex.add(f, 0, x, 0, 24, 24);
    } tex.refresh();
  }
  canvas('fire', 16 * 4, 24, c => { for (let f = 0; f < 4; f++) { c.fillStyle = '#d75b33'; c.fillRect(f * 16 + 3, 8 - f % 2 * 3, 11, 15); c.fillStyle = '#efae48'; c.fillRect(f * 16 + 5, 5 + f % 3, 6, 18); c.fillStyle = '#f4df83'; c.fillRect(f * 16 + 7, 13, 3, 10); } });
  for (let f = 0; f < 4; f++) scene.textures.get('fire').add(f, 0, f * 16, 0, 16, 24);
  makeElectionObjects(scene, canvas);
  makeGardenObjects(scene);
}

/** Election Bhavan polling-hall props: generated pixel-art canvas textures,
 * baked once and shared by every booth/desk (no external assets). */
function makeElectionObjects(scene: Phaser.Scene, canvas: (key: string, width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) => void) {
  const art = (key: string, width: number, height: number, draw: (r: (x: number, y: number, w: number, h: number, color: string) => void, c: CanvasRenderingContext2D) => void) => {
    canvas(key, width, height, c => draw((x, y, w, h, color) => { c.fillStyle = color; c.fillRect(x, y, w, h); }, c));
    scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
  };
  // Privacy booth: three pale shields around a small shelf, open at front.
  art('election-voting_booth', 48, 64, r => {
    r(3, 58, 42, 4, '#26343a33'); r(2, 6, 6, 54, '#8fa3ad'); r(40, 6, 6, 54, '#8fa3ad');
    r(2, 2, 44, 8, '#dfe7ea'); r(2, 2, 44, 3, '#f59e0b'); r(2, 7, 44, 2, '#138808');
    r(8, 10, 32, 34, '#c3d2d9'); r(11, 13, 26, 28, '#e8eff2');
    r(4, 8, 2, 50, '#eef4f6'); r(42, 8, 2, 50, '#6d828c');
    r(10, 44, 28, 4, '#7a5a3d'); r(10, 48, 3, 12, '#5d4630'); r(35, 48, 3, 12, '#5d4630');
    r(19, 14, 10, 6, '#1d4ed8'); r(22, 15, 4, 4, '#ffffff');
  });
  // EVM: ballot unit with candidate rows, blue vote buttons and a lamp.
  art('election-evm', 28, 38, r => {
    r(2, 34, 24, 3, '#26343a33'); r(3, 4, 22, 31, '#374151'); r(5, 6, 18, 27, '#e5e7eb');
    r(5, 6, 18, 5, '#1d4ed8'); r(7, 8, 8, 2, '#ffffff'); r(20, 7, 2, 2, '#22c55e');
    for (let i = 0; i < 4; i++) { const y = 13 + i * 5; r(7, y, 9, 3, i % 2 ? '#fbbf24' : '#93c5fd'); r(18, y, 4, 3, '#2563eb'); r(19, y + 1, 2, 1, '#dbeafe'); }
  });
  art('election-ballot_box', 26, 38, r => {
    r(2, 34, 22, 3, '#26343a33'); r(4, 10, 18, 25, '#4b5563'); r(6, 12, 14, 21, '#6b7280');
    r(3, 6, 20, 6, '#374151'); r(8, 8, 10, 2, '#111827'); r(10, 2, 7, 5, '#f8fafc'); r(11, 4, 5, 1, '#94a3b8');
    r(9, 18, 8, 8, '#f8fafc'); r(11, 20, 4, 4, '#1d4ed8'); r(6, 30, 14, 2, '#f59e0b');
  });
  art('election-ink_bottle', 16, 20, r => {
    r(2, 17, 12, 2, '#26343a33'); r(6, 2, 5, 4, '#111827'); r(4, 6, 9, 11, '#312e81');
    r(5, 8, 7, 6, '#4f46e5'); r(6, 9, 2, 4, '#a5b4fc'); r(5, 15, 7, 1, '#f8fafc');
  });
  art('election-voter_roll', 30, 18, r => {
    r(2, 15, 26, 2, '#26343a33'); r(3, 3, 24, 12, '#f8fafc'); r(3, 3, 24, 3, '#1d4ed8');
    for (let i = 0; i < 3; i++) { r(6, 8 + i * 3, 12, 1, '#94a3b8'); r(21, 8 + i * 3, 4, 1, '#cbd5e1'); }
    r(14, 3, 2, 12, '#e2e8f0');
  });
  art('election-stanchion', 18, 36, r => {
    r(2, 32, 14, 3, '#26343a33'); r(3, 30, 12, 3, '#374151'); r(8, 8, 3, 23, '#9ca3af');
    r(8, 8, 1, 23, '#e5e7eb'); r(6, 4, 7, 6, '#d1d5db'); r(7, 5, 5, 2, '#f9fafb'); r(5, 11, 9, 3, '#b91c1c');
  });
  // Tricolour banner with chakra.
  art('election-banner', 72, 28, r => {
    r(1, 1, 70, 3, '#7a5a3d'); r(3, 4, 66, 7, '#f59e0b'); r(3, 11, 66, 7, '#f8fafc'); r(3, 18, 66, 7, '#138808');
    r(33, 12, 6, 6, '#1d4ed8'); r(35, 13, 2, 4, '#f8fafc'); r(34, 14, 4, 2, '#f8fafc');
    for (const x of [8, 20, 50, 62]) { r(x, 6, 3, 3, '#fff7ed'); r(x, 20, 3, 3, '#dcfce7'); }
  });
  art('election-election_backdrop', 176, 36, (r, c) => {
    r(0, 0, 176, 36, '#1e3a5f'); r(0, 0, 176, 5, '#f59e0b'); r(0, 31, 176, 5, '#138808');
    r(4, 8, 168, 20, '#f8fafc'); r(8, 11, 14, 14, '#1d4ed8'); r(12, 14, 6, 8, '#ffffff'); r(14, 12, 2, 12, '#f59e0b');
    c.fillStyle = '#1e3a5f'; c.font = 'bold 13px monospace'; c.textBaseline = 'middle';
    c.fillText('ELECTION COMMISSION', 30, 19);
    for (let x = 30; x < 168; x += 12) r(x, 27, 7, 2, '#cbd5e1');
  });
  // Presiding officer desk: name plate, papers, tricolour desk strip.
  art('election-officer_desk', 72, 40, r => {
    r(3, 36, 66, 3, '#26343a33'); r(4, 14, 64, 22, '#6d4c33'); r(7, 17, 58, 16, '#8a6544');
    r(2, 8, 68, 8, '#a97c50'); r(2, 8, 68, 3, '#c99a68');
    r(2, 8, 22, 3, '#f59e0b'); r(24, 8, 24, 3, '#f8fafc'); r(48, 8, 22, 3, '#138808');
    r(24, 20, 24, 8, '#f8fafc'); r(27, 22, 18, 2, '#1d4ed8'); r(30, 25, 12, 1, '#94a3b8');
    r(9, 19, 10, 12, '#5d4630'); r(53, 19, 10, 12, '#5d4630'); r(12, 24, 4, 2, '#e3c99e'); r(56, 24, 4, 2, '#e3c99e');
  });
}
