import Phaser from 'phaser';
import { worldText } from './world-text';

/**
 * Shri Ganesh murti — original procedural pixel-art drawn with Phaser
 * shapes (no downloaded/copyrighted image). Sits on the mandir altar:
 * golden mukut, big ears, curved trunk holding a modak, four arms,
 * marigold garland, red-gold dhoti, lotus pedestal, mouse vahana and
 * two lit diyas either side.
 */
export const GANESH_LABEL = '🪔 SHRI GANESH 🪔';
export const GANESH_FEATURES = ['mukut', 'big-ears', 'curved-trunk', 'modak', 'four-arms', 'marigold-garland', 'lotus-pedestal', 'mouse-vahana', 'diyas'] as const;

const SKIN = 0xe8a87c, SKIN_DARK = 0xc97e52, EAR_INNER = 0xf2b8a0;
const GOLD = 0xf5b921, GOLD_DARK = 0xc47f12, RED = 0xb91c1c, CREAM = 0xfff3d6;
const MARIGOLD = [0xf97316, 0xfacc15, 0xfb923c, 0xeab308];

export function drawGaneshMurti(scene: Phaser.Scene, addStatic: (o: Phaser.GameObjects.GameObject) => unknown, cx: number, topY: number): void {
  const labelY = topY + 76;
  const g = scene.add.graphics().setDepth(-8996).setPosition(cx, topY).setScale(.66);
  addStatic(g);
  cx = 0; topY = 0; // draw in local sprite coordinates, scaled to altar size
  const px = (x: number, y: number, w: number, h: number, c: number, a = 1) => { g.fillStyle(c, a); g.fillRect(cx + x, topY + y, w, h); };
  const dot = (x: number, y: number, r: number, c: number, a = 1) => { g.fillStyle(c, a); g.fillCircle(cx + x, topY + y, r); };
  const ell = (x: number, y: number, w: number, h: number, c: number, a = 1) => { g.fillStyle(c, a); g.fillEllipse(cx + x, topY + y, w, h); };

  // Toran arch of marigold over the altar
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, x = -46 + t * 92, y = -6 + Math.sin(t * Math.PI) * -10 + Math.abs(t - .5) * 14;
    dot(x, y, 3.2, MARIGOLD[i % 4]); dot(x, y, 1.4, 0xfff7cc);
    if (i % 2 === 0) dot(x, y + 5, 2.2, 0x4d7c0f);
  }
  // Halo behind head
  dot(0, 22, 27, 0xfde68a, .55); dot(0, 22, 23, 0xfef3c7, .7);

  // Big ears (fan shaped) with pink inner ear
  for (const s of [-1, 1]) {
    ell(s * 21, 26, 26, 34, SKIN_DARK);
    ell(s * 21, 26, 20, 27, SKIN);
    ell(s * 20, 27, 12, 19, EAR_INNER);
    dot(s * 30, 40, 2.4, GOLD); // earring
  }
  // Head
  ell(0, 24, 30, 32, SKIN);
  ell(0, 15, 24, 16, SKIN);
  // Mukut (golden crown) with jewel + peacock feather hint
  g.fillStyle(GOLD); g.fillTriangle(cx - 13, topY + 12, cx + 13, topY + 12, cx, topY - 12);
  g.fillStyle(GOLD_DARK); g.fillTriangle(cx - 8, topY + 12, cx + 8, topY + 12, cx, topY - 6);
  px(-14, 11, 28, 4, GOLD); px(-14, 14, 28, 1.6, GOLD_DARK);
  dot(0, 6, 3, RED); dot(-8, 9, 2, 0x16a34a); dot(8, 9, 2, 0x2563eb); dot(0, -11, 2.6, GOLD);
  ell(7, -8, 5, 10, 0x0e7490); dot(7, -10, 1.8, 0x22d3ee);
  // Tilak + eyes + brows
  px(-1.2, 15, 2.4, 7, CREAM); px(-.6, 16, 1.2, 5, RED);
  for (const s of [-1, 1]) {
    px(s * 8 - 3, 20, 6, 1.6, 0x5b3418); // brow
    ell(s * 8, 24, 5.5, 4, 0xffffff); dot(s * 8, 24, 1.7, 0x2b1608); dot(s * 8 - .6, 23.2, .6, 0xffffff);
    ell(s * 13, 31, 6, 4, 0xf0a184, .8); // cheek blush
  }
  // Tusks (one full, one broken — Ekdant)
  g.fillStyle(CREAM); g.fillTriangle(cx - 12, topY + 36, cx - 7, topY + 37, cx - 13, topY + 46);
  g.fillTriangle(cx + 12, topY + 36, cx + 7, topY + 37, cx + 11, topY + 42);
  // Curved trunk sweeping to his left, tip holding a modak
  const trunk: Array<[number, number, number]> = [[0, 32, 9], [-1, 39, 8.4], [-3, 46, 7.6], [-6, 52, 6.8], [-10, 57, 6], [-15, 60, 5.2], [-20, 61, 4.6]];
  for (const [x, y, r] of trunk) dot(x, y, r, SKIN);
  for (const [x, y, r] of trunk.slice(1)) { g.lineStyle(1.1, SKIN_DARK, .55); g.beginPath(); g.arc(cx + x, topY + y, r - 1, .4, 2.4); g.strokePath(); }
  dot(-23, 60, 4.6, 0xf3c969); dot(-23, 56.5, 2.6, 0xf3c969); dot(-23, 54.5, 1.3, 0xd9a441); // modak

  // Four arms: upper pair raised (ankush + lotus), lower pair blessing + modak bowl
  g.lineStyle(7, SKIN, 1);
  g.lineBetween(cx - 14, topY + 48, cx - 30, topY + 36); g.lineBetween(cx + 14, topY + 48, cx + 30, topY + 36);
  g.lineBetween(cx - 15, topY + 56, cx - 29, topY + 62); g.lineBetween(cx + 15, topY + 56, cx + 29, topY + 62);
  for (const [x, y] of [[-31, 35], [31, 35], [-30, 63], [30, 63]] as const) dot(x, y, 4.4, SKIN);
  for (const s of [-1, 1]) { px(s * 22 - 3, 40, 6, 3, GOLD); px(s * 23 - 3, 57, 6, 3, GOLD); } // armlets
  // Ankush (goad) top-left, lotus top-right
  g.lineStyle(2, GOLD_DARK); g.lineBetween(cx - 31, topY + 35, cx - 36, topY + 20);
  g.lineStyle(2, GOLD); g.beginPath(); g.arc(cx - 33, topY + 19, 3.4, 3.4, 6); g.strokePath();
  ell(34, 27, 6, 10, 0xf472b6); ell(30, 29, 5, 8, 0xf9a8d4); ell(38, 29, 5, 8, 0xf9a8d4); dot(34, 31, 2, GOLD);
  // Blessing palm mark + modak bowl
  dot(-30, 63, 1.8, RED);
  ell(30, 68, 15, 6, GOLD_DARK); ell(30, 66, 13, 4.6, GOLD);
  for (const [x, y] of [[25, 63], [30, 61.5], [35, 63]] as const) { dot(x, y, 3, 0xf3c969); dot(x, y - 2.6, 1.5, 0xd9a441); }

  // Round belly + sacred thread (janeu)
  ell(0, 60, 34, 30, SKIN); ell(0, 63, 26, 22, 0xf0b98d);
  dot(0, 66, 1.6, SKIN_DARK);
  g.lineStyle(2.2, CREAM); g.lineBetween(cx - 11, topY + 45, cx + 12, topY + 68);
  // Marigold garland in a deep V over the belly
  for (let i = 0; i <= 14; i++) {
    const t = i / 14, x = -15 + t * 30, y = 44 + Math.sin(t * Math.PI) * 30;
    dot(x, y, 3.4, MARIGOLD[i % 4]); dot(x, y, 1.5, 0xfff7cc);
  }
  dot(0, 77, 4, RED); dot(0, 77, 1.8, GOLD);
  // Red-gold dhoti + seated legs/feet
  ell(0, 80, 40, 17, RED); px(-20, 84, 40, 3, GOLD);
  for (const s of [-1, 1]) { ell(s * 17, 86, 15, 8, SKIN); dot(s * 23, 87, 1.6, RED); }
  // Lotus pedestal
  for (let i = -3; i <= 3; i++) ell(i * 11, 93, 13, 9, i % 2 ? 0xf472b6 : 0xec4899);
  px(-42, 96, 84, 5, 0x9a3412); px(-46, 101, 92, 5, 0x7c2d12); px(-46, 101, 92, 1.6, GOLD);
  // Mouse vahana at his feet with a modak
  ell(33, 97, 13, 7, 0x9ca3af); dot(39, 94, 3.6, 0x9ca3af); dot(37, 91, 2.2, 0xf2b8a0);
  dot(40.5, 94, .9, 0x111827); g.lineStyle(1.4, 0xf2b8a0); g.beginPath(); g.arc(cx + 24, topY + 97, 5, 2.6, 5.4); g.strokePath();
  dot(43, 99, 2.4, 0xf3c969);
  // Lit diyas either side of the pedestal
  for (const s of [-1, 1]) {
    ell(s * 52, 102, 15, 6, 0x92400e); ell(s * 52, 100, 12, 4.4, 0xb45309);
    ell(s * 52, 94, 5, 10, 0xf97316, .9); ell(s * 52, 95.5, 2.8, 6.4, 0xfacc15); dot(s * 52, 94, 9, 0xfbbf24, .18);
  }
  addStatic(worldText(scene, g.x, labelY, GANESH_LABEL, { fontSize: '7px', color: '#92400e', letterSpacing: .4 }).setOrigin(.5).setDepth(-8995));
}
