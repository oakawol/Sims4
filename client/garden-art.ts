import Phaser from 'phaser';
import type { Building, Prop } from '../shared/types';
import {
  RAJWADA_GARDEN_TITLE, RAJWADA_LOUNGES, RAJWADA_PATHS,
  RAJWADA_PLAZA_CENTRE, RAJWADA_PLAZA_RADIUS,
} from '../shared/rajwada-garden';
import { worldText } from './world-text';

const TILE = 16;
type AddStatic = (object: Phaser.GameObjects.GameObject) => unknown;

/** Deterministic speckle so the baked garden never shimmers between zones. */
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/**
 * Generated crisp pixel textures for Rajwada Courtyard Garden — no external
 * downloads. Created once from makeObjects (sprites.ts) and shared by every
 * garden prop; the static ground/detail graphics bake through StaticLayers.
 */
export function makeGardenObjects(scene: Phaser.Scene): void {
  if (scene.textures.exists('garden-grass')) return;
  const canvas = (key: string, width: number, height: number,
    draw: (r: (x: number, y: number, w: number, h: number, color: string) => void, c: CanvasRenderingContext2D) => void) => {
    const tex = scene.textures.createCanvas(key, width, height)!;
    const ctx = tex.getContext();
    draw((x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }, ctx);
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return tex;
  };
  const ellipse = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) => {
    c.fillStyle = color; c.beginPath(); c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); c.fill();
  };

  // Lawn with wildflowers.
  canvas('garden-grass', 32, 32, (r) => {
    r(0, 0, 32, 32, '#6f9e52');
    for (let i = 0; i < 90; i++) {
      const x = Math.floor(hash(i + 3) * 31), y = Math.floor(hash(i + 40) * 31);
      r(x, y, 2, 1, ['#5d8a44', '#7fb25e', '#8fbf6a', '#679a4b'][i % 4]);
      if (i % 11 === 0) r(x, y, 1, 1, ['#f6e27a', '#ffffff', '#f2a7c3'][i % 3]);
    }
  });
  // Cobblestone path / plaza paving.
  const cobble = (key: string, base: string, tones: string[]) => canvas(key, 32, 32, (r, c) => {
    r(0, 0, 32, 32, base);
    for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
      const x = col * 8 + (row % 2 ? -4 : 0), y = row * 8;
      ellipse(c, x + 1, y + 1, 7, 6, tones[(row * 4 + col) % tones.length]);
      r(x + 3, y + 2, 2, 1, '#ffffff55');
    }
  });
  cobble('garden-cobble', '#8a7a63', ['#b3a284', '#a08e6f', '#bcae90', '#97835f']);
  cobble('garden-plaza', '#7d6c55', ['#c9b48c', '#b7a078', '#d3bf9c', '#ab9268']);

  // Trimmed hedge and brick-stone balustrade (tiled along their props).
  canvas('garden-hedge', 32, 18, (r) => {
    r(0, 4, 32, 14, '#2f5d38');
    for (let i = 0; i < 46; i++) {
      const x = Math.floor(hash(i + 90) * 30), y = 2 + Math.floor(hash(i + 7) * 13);
      r(x, y, 3, 2, ['#3d7347', '#4c8a52', '#5da05e', '#356b3f'][i % 4]);
    }
    r(0, 16, 32, 2, '#24492c');
  });
  canvas('garden-balustrade', 32, 22, (r) => {
    r(0, 2, 32, 3, '#d9c39a'); r(0, 0, 32, 2, '#efe0bc'); // stone cap
    r(0, 5, 32, 15, '#9c5a44'); // brick body
    for (let row = 0; row < 3; row++) {
      r(0, 9 + row * 4, 32, 1, '#7c4534');
      for (let col = 0; col < 4; col++) r(col * 8 + (row % 2 ? 4 : 0), 5 + row * 4, 1, 4, '#7c4534');
      for (let col = 0; col < 8; col++) r(col * 4 + 1, 6 + row * 4, 2, 1, '#b87355');
    }
    for (const x of [2, 14, 26]) { r(x, 5, 4, 15, '#cbb086'); r(x, 5, 4, 2, '#e6d2a8'); } // stone balusters
    r(0, 20, 32, 2, '#6e3d2d');
  });
  // Arched iron gate: stone pillars, iron arch and open bars either side.
  canvas('garden-arch', 64, 72, (r, c) => {
    for (const x of [2, 52]) {
      r(x, 18, 10, 52, '#b98a63'); r(x, 18, 10, 4, '#e2c491'); r(x - 1, 14, 12, 5, '#8a5f43');
      r(x + 2, 26, 6, 8, '#a17652'); r(x + 2, 40, 6, 8, '#a17652'); r(x + 2, 54, 6, 8, '#a17652');
      ellipse(c, x + 1, 6, 8, 9, '#d9b57e'); r(x + 4, 3, 2, 4, '#8a5f43'); // finial
    }
    c.strokeStyle = '#2e3b3a'; c.lineWidth = 4;
    c.beginPath(); c.arc(32, 34, 24, Math.PI, 0); c.stroke();
    c.strokeStyle = '#49605a'; c.lineWidth = 2;
    c.beginPath(); c.arc(32, 34, 19, Math.PI, 0); c.stroke();
    for (let i = 0; i <= 6; i++) {
      const x = 10 + i * 7.3, top = 34 - Math.sqrt(Math.max(0, 24 * 24 - (x - 32) ** 2));
      r(x, top, 2, 34 - top, '#2e3b3a');
      r(x - 1, top - 3, 4, 3, '#c9a24d'); // gilt spear tips
    }
    r(8, 32, 48, 3, '#2e3b3a');
    ellipse(c, 27, 4, 10, 10, '#c9a24d'); r(30, 7, 4, 4, '#7c4a2d'); // crest medallion
  });
  // Tiered fountain, two shimmer frames.
  const fountain = canvas('garden-fountain', 128, 76, (r, c) => {
    for (let frame = 0; frame < 2; frame++) {
      const ox = frame * 64, sparkle = frame ? 3 : 0;
      ellipse(c, ox + 4, 58, 56, 14, '#263d3833');
      ellipse(c, ox + 2, 44, 60, 26, '#8a7458');
      ellipse(c, ox + 4, 42, 56, 24, '#d9c39a');
      ellipse(c, ox + 8, 45, 48, 18, frame ? '#6fb3bd' : '#5da7b5');
      ellipse(c, ox + 13, 48, 38, 12, '#8fcbd2');
      for (let i = 0; i < 7; i++) r(ox + 12 + i * 6 + sparkle, 50 + (i % 3) * 3, 3, 1, '#eafcff');
      r(ox + 28, 26, 8, 24, '#cbb086'); r(ox + 26, 44, 12, 5, '#a98a5f');
      ellipse(c, ox + 16, 20, 32, 12, '#d9c39a');
      ellipse(c, ox + 19, 21, 26, 9, '#79bcc6');
      r(ox + 30, 8, 4, 15, '#cbb086');
      ellipse(c, ox + 24, 4, 16, 8, '#e2cfa4');
      ellipse(c, ox + 27, 5, 10, 5, '#8fcbd2');
      // Falling water threads from both tiers.
      for (const x of [20, 26, 38, 44]) r(ox + x, 29 + (frame && x % 2 ? 2 : 0), 1, 15, '#cdeef2cc');
      for (const x of [29, 32, 35]) r(ox + x, 11, 1, 10, '#cdeef2cc');
      r(ox + 31, 0, 2, 5, '#eafcff');
    }
  });
  fountain.add(0, 0, 0, 0, 64, 76);
  fountain.add(1, 0, 64, 0, 64, 76);
  if (!scene.anims.exists('garden-fountain-shimmer')) {
    scene.anims.create({
      key: 'garden-fountain-shimmer',
      frames: [{ key: 'garden-fountain', frame: 0 }, { key: 'garden-fountain', frame: 1 }],
      frameRate: 3, repeat: -1,
    });
  }
  // Outdoor patio sofa (wicker frame, teal cushions) and armchair.
  canvas('garden-sofa', 56, 34, (r) => {
    r(3, 29, 50, 4, '#263d3833');
    r(2, 8, 52, 20, '#7a5a3d'); r(4, 6, 48, 14, '#8a6a47');
    for (const x of [7, 22, 37]) { r(x, 8, 13, 11, '#3f7d74'); r(x + 1, 9, 11, 3, '#5a9a8e'); }
    for (const x of [7, 22, 37]) { r(x, 20, 13, 7, '#4c8a7e'); r(x + 1, 20, 11, 2, '#6fae9f'); }
    r(0, 13, 7, 15, '#6d4f34'); r(49, 13, 7, 15, '#6d4f34');
    r(0, 11, 7, 4, '#96754e'); r(49, 11, 7, 4, '#96754e');
    r(14, 12, 7, 7, '#e0a458'); r(35, 12, 7, 7, '#c96f5a'); // throw cushions
    r(5, 28, 4, 5, '#503a28'); r(47, 28, 4, 5, '#503a28');
  });
  canvas('garden-armchair', 28, 32, (r) => {
    r(2, 27, 24, 4, '#263d3833');
    r(3, 6, 22, 20, '#7a5a3d'); r(6, 8, 16, 11, '#3f7d74'); r(7, 9, 14, 3, '#5a9a8e');
    r(6, 19, 16, 7, '#4c8a7e'); r(7, 19, 14, 2, '#6fae9f');
    r(0, 12, 6, 15, '#6d4f34'); r(22, 12, 6, 15, '#6d4f34');
    r(0, 10, 6, 4, '#96754e'); r(22, 10, 6, 4, '#96754e');
    r(11, 12, 7, 7, '#e0a458');
    r(4, 26, 3, 5, '#503a28'); r(21, 26, 3, 5, '#503a28');
  });
  // Slatted garden bench.
  canvas('garden-bench', 48, 28, (r) => {
    r(3, 23, 42, 4, '#263d3833');
    for (let i = 0; i < 3; i++) { r(2, 3 + i * 5, 44, 3, '#a97c50'); r(2, 3 + i * 5, 44, 1, '#c99a68'); }
    r(1, 17, 46, 4, '#b98a5c'); r(1, 17, 46, 1, '#dcb57e');
    for (const x of [4, 41]) { r(x, 2, 3, 22, '#37473f'); r(x - 1, 21, 5, 3, '#2c3a33'); }
  });
  canvas('garden-coffee-table', 36, 24, (r, c) => {
    r(3, 19, 30, 4, '#263d3833');
    r(4, 12, 3, 9, '#503a28'); r(29, 12, 3, 9, '#503a28');
    r(1, 6, 34, 9, '#7a5a3d'); r(2, 4, 32, 8, '#c9a877'); r(3, 5, 30, 2, '#e6cf9e');
    ellipse(c, 8, 6, 9, 5, '#f3ead2'); r(11, 7, 3, 2, '#d98e4a'); // chai + snack plate
    r(23, 5, 5, 6, '#e9e2c7'); r(24, 5, 3, 1, '#826044'); r(28, 7, 2, 3, '#d4c7a5');
  });
  // Vintage lamp with a warm glass head; glow is a separate soft sprite.
  canvas('garden-lamp', 20, 46, (r, c) => {
    ellipse(c, 3, 41, 14, 4, '#263d3833');
    r(6, 38, 8, 5, '#2c3a33'); r(9, 14, 2, 26, '#37473f'); r(8, 24, 4, 2, '#c9a24d');
    r(4, 4, 12, 12, '#2c3a33'); r(6, 6, 8, 8, '#ffd98a'); r(7, 7, 3, 6, '#fff3c4');
    r(3, 2, 14, 3, '#37473f'); r(9, 0, 2, 3, '#c9a24d');
  });
  canvas('garden-lamp-glow', 56, 56, (r, c) => {
    for (const [d, a] of [[54, '18'], [40, '26'], [26, '38'], [14, '55']] as const)
      ellipse(c, (56 - d) / 2, (56 - d) / 2, d, d, `#ffcf87${a}`);
    void r;
  });
  // Shade tree: broad canopy, trunk and a soft ground shadow.
  canvas('garden-tree', 56, 72, (r, c) => {
    ellipse(c, 6, 63, 44, 8, '#1e3a2a40');
    r(25, 42, 6, 24, '#6d4f34'); r(28, 42, 3, 24, '#503a28');
    r(18, 34, 4, 12, '#6d4f34'); r(34, 34, 4, 12, '#6d4f34');
    ellipse(c, 2, 18, 52, 34, '#2f5d38');
    ellipse(c, 6, 8, 44, 32, '#3d7347');
    ellipse(c, 12, 2, 32, 26, '#4c8a52');
    for (let i = 0; i < 42; i++) {
      const x = 5 + Math.floor(hash(i + 21) * 45), y = 4 + Math.floor(hash(i + 63) * 40);
      r(x, y, 3, 2, ['#5da05e', '#77b25a', '#356b3f', '#8fbf6a'][i % 4]);
    }
    for (let i = 0; i < 7; i++) r(10 + Math.floor(hash(i + 5) * 36), 10 + Math.floor(hash(i + 31) * 28), 2, 2, '#f2a7c3');
  });
  canvas('garden-flowerbed', 32, 16, (r) => {
    r(0, 9, 32, 7, '#5d4630'); r(0, 13, 32, 3, '#4a3826');
    for (let i = 0; i < 26; i++) {
      const x = Math.floor(hash(i + 77) * 29), y = 3 + Math.floor(hash(i + 13) * 8);
      r(x, y + 3, 3, 3, ['#3d7347', '#4c8a52'][i % 2]);
      r(x, y, 3, 3, ['#e8873a', '#d94f6a', '#f6e27a', '#ffffff'][i % 4]);
      r(x + 1, y + 1, 1, 1, '#fff3c4');
    }
  });
  canvas('garden-pot', 20, 24, (r) => {
    r(3, 20, 14, 3, '#263d3833');
    r(5, 13, 10, 9, '#b45f41'); r(4, 11, 12, 4, '#c96f4a'); r(7, 16, 6, 2, '#8f4630');
    for (let i = 0; i < 12; i++) {
      const x = 3 + Math.floor(hash(i + 51) * 13), y = Math.floor(hash(i + 9) * 10);
      r(x, y, 4, 3, ['#3d7347', '#5da05e', '#77b25a'][i % 3]);
    }
    r(6, 3, 2, 2, '#e8873a'); r(12, 5, 2, 2, '#d94f6a');
  });
  canvas('garden-bin', 16, 22, (r) => {
    r(2, 18, 12, 3, '#263d3833');
    r(3, 5, 10, 14, '#3f6b4f'); r(2, 3, 12, 4, '#2f5240'); r(5, 1, 6, 3, '#2c3a33');
    for (const x of [5, 8, 11]) r(x, 8, 1, 9, '#2f5240');
    r(6, 10, 4, 4, '#e6d2a8');
  });
  // Flat picnic blanket with a basket and plates (walkable ground cloth).
  canvas('garden-blanket', 40, 28, (r, c) => {
    for (let row = 0; row < 4; row++) for (let col = 0; col < 6; col++)
      r(col * 7, row * 7, 7, 7, (row + col) % 2 ? '#c96f5a' : '#f3e3c2');
    r(0, 0, 40, 2, '#a8543f'); r(0, 26, 40, 2, '#a8543f');
    r(4, 5, 11, 8, '#a97c50'); r(4, 5, 11, 3, '#c99a68'); r(8, 2, 3, 4, '#7a5a3d');
    ellipse(c, 21, 8, 9, 6, '#f3ead2'); r(24, 10, 3, 2, '#d98e4a');
    ellipse(c, 26, 17, 8, 5, '#f3ead2'); r(29, 18, 2, 2, '#7fb25e');
  });
  // Indori chaat cart: striped canopy, glass case, pots, big wheels.
  canvas('garden-chaat-cart', 54, 50, (r, c) => {
    r(4, 44, 46, 4, '#263d3833');
    for (const x of [8, 40]) { ellipse(c, x, 36, 11, 11, '#2c3a33'); ellipse(c, x + 3, 39, 5, 5, '#c9a24d'); }
    r(6, 24, 42, 15, '#8a5f43'); r(8, 26, 38, 11, '#a17652');
    r(4, 21, 46, 4, '#c9a24d');
    r(10, 12, 22, 10, '#bfe0e2'); r(11, 13, 20, 8, '#e8f6f2'); // glass case
    for (let i = 0; i < 4; i++) { ellipse(c, 13 + i * 5, 16, 4, 4, ['#e8b260', '#d98e4a', '#f2d38a', '#c96f5a'][i]); }
    for (const x of [36, 43]) { ellipse(c, x, 15, 7, 7, '#9aa5a0'); ellipse(c, x + 1, 14, 5, 3, '#d7ded8'); } // steel pots
    r(8, 4, 3, 18, '#6d4f34'); r(43, 4, 3, 18, '#6d4f34');
    for (let i = 0; i < 6; i++) r(3 + i * 8, 0, 8, 7, i % 2 ? '#f3e3c2' : '#c96f5a'); // canopy stripes
    r(3, 7, 48, 2, '#a8543f');
    for (let i = 0; i < 8; i++) r(5 + i * 6, 9, 3, 3, ['#e8873a', '#f6e27a'][i % 2]); // marigold garland
    r(14, 30, 26, 7, '#f3e3c2'); r(16, 32, 22, 2, '#a8543f'); r(20, 35, 14, 1, '#8a5f43'); // menu board
  });
  canvas('garden-sign', 30, 26, (r) => {
    r(6, 22, 18, 3, '#263d3833');
    r(13, 10, 3, 14, '#6d4f34');
    r(1, 1, 28, 13, '#7a5a3d'); r(3, 3, 24, 9, '#3f6b4f');
    r(5, 5, 20, 2, '#f3e3c2'); r(8, 8, 14, 2, '#cfe3c8');
  });
}

/**
 * Open-air ground: wildflower lawn, cobblestone paths, circular plaza and
 * patio paving. Replaces the indoor checkered tile/drywall/windows for
 * rajwada only (called from interior-art). Tile sprites are single quads;
 * the plaza/edging graphics live on the static layers StaticLayers bakes.
 */
export function drawGardenGround(scene: Phaser.Scene, b: Building, addStatic: AddStatic): void {
  makeGardenObjects(scene);
  const w = b.interior.width * TILE, h = b.interior.height * TILE;
  // Lawn extends past the balustrade so the camera margin stays green.
  addStatic(scene.add.tileSprite(-96, -96, w + 192, h + 192, 'garden-grass')
    .setOrigin(0).setDepth(-9999).setName('garden-lawn'));
  for (const path of Object.values(RAJWADA_PATHS)) {
    addStatic(scene.add.tileSprite(path.x * TILE, path.y * TILE, path.w * TILE, path.h * TILE, 'garden-cobble')
      .setOrigin(0).setDepth(-9998).setName('garden-path'));
  }
  for (const lounge of RAJWADA_LOUNGES) {
    const patio = lounge.patio;
    addStatic(scene.add.tileSprite(patio.x * TILE, patio.y * TILE, patio.w * TILE, patio.h * TILE, 'garden-plaza')
      .setOrigin(0).setDepth(-9998).setName('garden-patio'));
  }
  const plaza = scene.add.graphics().setDepth(-9997).setName('garden-plaza');
  addStatic(plaza);
  const cx = RAJWADA_PLAZA_CENTRE.x * TILE, cy = RAJWADA_PLAZA_CENTRE.y * TILE, radius = RAJWADA_PLAZA_RADIUS * TILE;
  plaza.fillStyle(0x8a7458); plaza.fillCircle(cx, cy, radius + 3);
  plaza.fillStyle(0xc9b48c); plaza.fillCircle(cx, cy, radius);
  for (const ring of [radius - 9, radius - 24, radius - 40]) {
    plaza.lineStyle(2, 0x9a7f5c, .8); plaza.strokeCircle(cx, cy, ring);
  }
  // Cobble speckle + quadrant wildflowers, deterministic.
  for (let i = 0; i < 260; i++) {
    const angle = hash(i + 4) * Math.PI * 2, dist = Math.sqrt(hash(i + 60)) * (radius - 5);
    plaza.fillStyle([0xb7a078, 0xd3bf9c, 0xab9268][i % 3], .9);
    plaza.fillEllipse(cx + Math.cos(angle) * dist, cy + Math.sin(angle) * dist, 7, 5);
  }
  for (let i = 0; i < 240; i++) {
    const x = hash(i + 120) * w, y = hash(i + 240) * h;
    if (Math.hypot(x - cx, y - cy) < radius + 4) continue;
    plaza.fillStyle([0xf6e27a, 0xffffff, 0xf2a7c3, 0x5d8a44][i % 4], .9);
    plaza.fillRect(x, y, 2, 2);
  }
  // Path edging stones.
  plaza.lineStyle(2, 0xe6d2a8, .85);
  for (const path of Object.values(RAJWADA_PATHS))
    plaza.strokeRect(path.x * TILE, path.y * TILE, path.w * TILE, path.h * TILE);
  const label = (text: string, x: number, y: number, color = '#2f5240') =>
    addStatic(worldText(scene, x * TILE, y * TILE, text, { fontSize: '6px', color, letterSpacing: .3 })
      .setOrigin(.5).setDepth(-9996));
  label(RAJWADA_GARDEN_TITLE, RAJWADA_PLAZA_CENTRE.x, 1.55, '#5d4630');
}

/** Draw one garden prop; returns false for kinds the generic renderer owns. */
export function drawGardenProp(scene: Phaser.Scene, p: Prop, addStatic: AddStatic): boolean {
  makeGardenObjects(scene);
  const w = (p.w || 1) * TILE, h = (p.h || 1) * TILE;
  const cx = p.x * TILE + w / 2, bottom = p.y * TILE + h;
  const depth = bottom;
  const image = (key: string, displayW: number, displayH: number, y = bottom + 2, d = depth) => {
    const obj = scene.add.image(cx, y, key).setOrigin(.5, 1).setDepth(d).setName(p.id)
      .setDisplaySize(displayW, displayH);
    if (((p.rotation || 0) % 360 + 360) % 360 === 180) obj.setFlipY(true);
    addStatic(obj);
    return obj;
  };
  switch (p.kind) {
    case 'door': { // arched iron gate; the south one is the EXIT archway
      const exit = p.id.endsWith(':exit');
      image('garden-arch', Math.max(w + 18, 52), 66, bottom + 4, exit ? depth + 60 : depth);
      if (exit) addStatic(worldText(scene, cx, bottom - 58, 'EXIT', { fontSize: '7px', color: '#f3e0b3' })
        .setOrigin(.5).setDepth(depth + 61));
      return true;
    }
    case 'wall': case 'hedge': case 'flowerbed': {
      const key = p.kind === 'wall' ? 'garden-balustrade' : p.kind === 'hedge' ? 'garden-hedge' : 'garden-flowerbed';
      const vertical = h > w;
      const tile = scene.add.tileSprite(cx, bottom + 2, vertical ? h : w, p.kind === 'wall' ? 20 : h + 7, key)
        .setOrigin(.5, 1).setDepth(depth).setName(p.id);
      if (vertical) tile.setAngle(90);
      addStatic(tile);
      return true;
    }
    case 'fountain': {
      const sprite = scene.add.sprite(cx, bottom + 3, 'garden-fountain', 0)
        .setOrigin(.5, 1).setDepth(depth).setName(p.id).setDisplaySize(62, 74);
      sprite.play('garden-fountain-shimmer');
      addStatic(sprite);
      return true;
    }
    case 'sofa':
      image(p.id.includes('bench') ? 'garden-bench' : 'garden-sofa', w + 6, p.id.includes('bench') ? 27 : 34);
      return true;
    case 'chair': image('garden-armchair', 27, 31); return true;
    case 'table': image('garden-coffee-table', w + 4, 25); return true;
    case 'counter': { // Indori chaat cart
      image('garden-chaat-cart', w + 12, 52);
      addStatic(worldText(scene, cx, bottom - 54, 'INDORI CHAAT', { fontSize: '6px', color: '#7c3f2d' })
        .setOrigin(.5).setDepth(depth + 1));
      return true;
    }
    case 'tree': image('garden-tree', 58, 74); return true;
    case 'lamp': {
      addStatic(scene.add.image(cx, bottom - 34, 'garden-lamp-glow')
        .setOrigin(.5).setDepth(depth - 1).setAlpha(.35).setBlendMode(Phaser.BlendModes.ADD).setName(`${p.id}-glow`));
      image('garden-lamp', 19, 44);
      return true;
    }
    case 'plant': image('garden-pot', 20, 24); return true;
    case 'bin': image('garden-bin', 15, 21); return true;
    case 'sign': image('garden-sign', 30, 26); return true;
    case 'blanket': { // flat ground cloth, actors walk/sit over it
      addStatic(scene.add.image(cx, p.y * TILE + h / 2, 'garden-blanket')
        .setOrigin(.5).setDepth(1).setName(p.id).setDisplaySize(w, h));
      return true;
    }
    default: return false;
  }
}
