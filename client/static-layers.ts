import Phaser from 'phaser';
import { grassBlockDecor, type GrassDecor } from '../shared/grass-blocks';
import { ROAD_NAME_LABELS, TOWN_DISTRICTS } from '../shared/world';

export { grassBlockDecor, type GrassDecor } from '../shared/grass-blocks';
export { ROAD_NAME_LABELS, TOWN_DISTRICTS } from '../shared/world';

let nextCache = 0;

/** Bakes static outdoor geometry once; animated objects remain ordinary sprites. */
export class StaticLayers {
  private readonly prefix = `town-static-${nextCache++}`;
  private images: Phaser.GameObjects.Image[] = [];
  private textureKeys: string[] = [];
  private destroyed = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly ground: Phaser.GameObjects.Graphics,
    private readonly detail: Phaser.GameObjects.Graphics,
  ) {}

  /** Dimensions are world pixels, not tile counts. Call after drawing a zone. */
  bake(zone: string, width: number, height: number): void {
    if (this.destroyed) return;
    this.clear();
    // The interior backdrop intentionally extends far beyond room bounds.
    // Its small geometry stays live so no oversized canvas is allocated or
    // clipped. The open-air Rajwada garden is the exception: it bakes at
    // its interior size like the town does.
    if ((zone !== 'town' && zone !== 'rajwada') || !Number.isFinite(width) || !Number.isFinite(height)) return;
    width = Math.ceil(width); height = Math.ceil(height);
    if (width < 1 || height < 1 || width > 4096 || height > 4096) return;

    // Grass-block enrichment (pocket parks, footpaths, benches, flowerbeds,
    // lamps, trees, parking bays) bakes as its own layer between ground and
    // detail, so scene.ts needs no extra draw call and nothing is repainted
    // over buildings/roads (placement is clear of both; see grass-blocks).
    let decor: Phaser.GameObjects.Graphics | undefined;
    try {
      const layers = [this.ground, this.detail];
      if (zone === 'town') {
        decor = this.scene.add.graphics().setDepth((this.ground.depth + this.detail.depth) / 2);
        drawGrassBlockDecor(decor);
        layers.splice(1, 0, decor);
      }
      for (const [index, graphics] of layers.entries()) {
        const key = `${this.prefix}-${index}`;
        this.textureKeys.push(key);
        // generateTexture renders through Canvas once and refreshes the GPU texture
        // once. Keeping the resulting Image avoids replaying the Graphics buffer.
        graphics.generateTexture(key, width, height);
        const texture = this.scene.textures.get(key);
        texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
        this.images.push(this.scene.add.image(graphics.x, graphics.y, key)
          .setOrigin(0).setDepth(graphics.depth));
        graphics.setVisible(false);
      }
    } catch {
      // A canvas allocation failure must leave the playable vector world intact.
      this.clear();
    } finally {
      decor?.destroy();
    }
  }

  /** Restore the source layers before their next clear()/redraw. */
  clear(): void {
    for (const image of this.images) image.destroy();
    this.images = [];
    for (const key of this.textureKeys) if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
    this.textureKeys = [];
    if (this.ground.scene) this.ground.setVisible(true);
    if (this.detail.scene) this.detail.setVisible(true);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.clear();
    this.destroyed = true;
  }
}

/** Festival decoration anchors (town tiles), shared by scene rendering.
    Diyas line Rajwada/Sarafa fronts and residential doorways on Diwali;
    kite anchors sit over Rajwada garden on Makar Sankranti. */
export const FESTIVAL_DIYA_POINTS: { x: number; y: number }[] = [
  ...Array.from({ length: 9 }, (_, i) => ({ x: 79 + i * 2, y: 74.6 })),
  ...Array.from({ length: 8 }, (_, i) => ({ x: 112 + i * 2, y: 74.6 })),
  ...Array.from({ length: 7 }, (_, i) => ({ x: 6 + i * 6, y: 48.6 })),
  ...Array.from({ length: 7 }, (_, i) => ({ x: 40 + i * 6, y: 74.6 })),
];
export const FESTIVAL_KITE_POINTS: { x: number; y: number; color: number }[] = [
  { x: 82, y: 64, color: 0xe91e63 }, { x: 87, y: 61, color: 0xff9800 },
  { x: 92, y: 65, color: 0x2196f3 }, { x: 85, y: 68, color: 0x4caf50 },
  { x: 90, y: 59, color: 0x9c27b0 }, { x: 80, y: 60, color: 0xffeb3b },
];

const hash01 = (seed: number, n: number) => {
  let h = Math.imul(seed ^ (n * 2654435761), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Draws the deterministic grass-block decor (town tiles -> pixels). */
export function drawGrassBlockDecor(g: Phaser.GameObjects.Graphics, tile = 16): void {
  const px = (v: number) => v * tile;
  // Flat items first so furniture/trees sit on top of lawns and paths.
  const order: GrassDecor['kind'][] = ['pocket-park', 'parking-bay', 'footpath', 'flowerbed', 'bench', 'lamp', 'tree'];
  const items = [...grassBlockDecor()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  for (const item of items) {
    const x = px(item.x), y = px(item.y), w = px(item.w), h = px(item.h);
    switch (item.kind) {
      case 'pocket-park': {
        g.fillStyle(0x8fbc67, .5); g.fillRoundedRect(x, y, w, h, 14);
        g.lineStyle(3, 0x5d8a48, .55); g.strokeRoundedRect(x + 2, y + 2, w - 4, h - 4, 12);
        g.fillStyle(0xd9c491, .8);
        g.fillRect(x + 6, y + h / 2 - 4, w - 12, 8);
        g.fillRect(x + w / 2 - 4, y + 6, 8, h - 12);
        g.fillCircle(x + w / 2, y + h / 2, Math.min(w, h) * .16);
        break;
      }
      case 'parking-bay': {
        g.fillStyle(0x5b666d, .45); g.fillRect(x, y, w, h);
        g.lineStyle(2, 0xf5f2e4, .75); g.strokeRect(x + 1, y + 1, w - 2, h - 2);
        g.fillStyle(0xf5f2e4, .8);
        if (w > h) g.fillRect(x + 5, y + h / 2 - 1, 12, 2); else g.fillRect(x + w / 2 - 1, y + 5, 2, 12);
        break;
      }
      case 'footpath': {
        g.fillStyle(0xdcc79c, .85); g.fillRect(x, y, w, h);
        g.lineStyle(1, 0xb49b6d, .8);
        if (w > h) for (let sx = x + tile; sx < x + w - 2; sx += tile) g.lineBetween(sx, y + 1, sx, y + h - 1);
        else for (let sy = y + tile; sy < y + h - 2; sy += tile) g.lineBetween(x + 1, sy, x + w - 1, sy);
        break;
      }
      case 'flowerbed': {
        g.fillStyle(0x6b4a33, .9); g.fillEllipse(x + w / 2, y + h / 2, w, h);
        g.fillStyle(0x4e7d3c, .95); g.fillEllipse(x + w / 2, y + h / 2, w - 8, h - 6);
        const colours = [0xe91e63, 0xffb300, 0xf3a49b, 0xba68c8, 0xfff176];
        for (let n = 0; n < 14; n++) {
          g.fillStyle(colours[Math.floor(hash01(item.seed, n) * colours.length)], .95);
          g.fillCircle(x + 5 + hash01(item.seed, n + 40) * (w - 10), y + 4 + hash01(item.seed, n + 80) * (h - 8), 2.2);
        }
        break;
      }
      case 'bench': {
        g.fillStyle(0x2e4a2c, .3); g.fillEllipse(x + w / 2, y + h + 2, w, 6);
        g.fillStyle(0x8a5a3b); g.fillRect(x, y, w, 4); g.fillRect(x, y + 6, w, 4);
        g.fillStyle(0x5d3d27); g.fillRect(x + 3, y + h - 2, 3, 3); g.fillRect(x + w - 6, y + h - 2, 3, 3);
        break;
      }
      case 'lamp': {
        g.fillStyle(0xffe9a8, .16); g.fillCircle(x + w / 2, y + h / 2 - 12, 20);
        g.fillStyle(0x364b60); g.fillRect(x + w / 2 - 1, y - 18, 2, 22);
        g.fillStyle(0xf7d6a3); g.fillRect(x + w / 2 - 4, y - 21, 8, 4);
        break;
      }
      case 'tree': {
        const cx = x + w / 2, cy = y + h / 2, r = w * (.42 + hash01(item.seed, 1) * .14);
        g.fillStyle(0x2e4a2c, .3); g.fillEllipse(cx + 5, y + h - 2, w * .9, 8);
        g.fillStyle(0x6b4a33); g.fillRect(cx - 2, cy + r * .3, 4, h * .42);
        g.fillStyle(0x3d6b3a); g.fillCircle(cx, cy, r);
        g.fillStyle(0x4e8547); g.fillCircle(cx - r * .35, cy - r * .3, r * .62);
        g.fillStyle(0x63a355); g.fillCircle(cx + r * .3, cy - r * .42, r * .45);
        break;
      }
    }
  }
}

/**
 * Road-name labels for the full-town map (data: ROAD_NAME_LABELS).
 * Render hook for scene/map-labels: caller owns and destroys the texts.
 */
export function createRoadNameLabels(scene: Phaser.Scene,
  opts: { depth?: number; fontSize?: number; alpha?: number; tile?: number } = {}): Phaser.GameObjects.Text[] {
  const tile = opts.tile ?? 16;
  return ROAD_NAME_LABELS.map(label => scene.add.text(label.x * tile, label.y * tile, label.name, {
    fontFamily: 'Arial, sans-serif', fontSize: `${opts.fontSize ?? 11}px`, fontStyle: 'bold',
    color: '#fff7dd', backgroundColor: '#33424acc', padding: { x: 5, y: 2 },
  }).setOrigin(.5).setAngle(label.angle).setAlpha(opts.alpha ?? .92)
    .setDepth(opts.depth ?? 8450).setName(`road-label-${label.roadId}`));
}

/**
 * District watermark texts for the full-town map (data: TOWN_DISTRICTS /
 * TOWN.districts). Render hook for scene/map-labels: caller owns/destroys.
 */
export function createDistrictWatermarks(scene: Phaser.Scene,
  opts: { depth?: number; fontSize?: number; tile?: number } = {}): Phaser.GameObjects.Text[] {
  const tile = opts.tile ?? 16;
  return TOWN_DISTRICTS.map(district => scene.add.text(district.label.x * tile, district.label.y * tile, district.name, {
    fontFamily: 'Arial, sans-serif', fontSize: `${opts.fontSize ?? 30}px`, fontStyle: 'bold', color: '#ffffff',
  }).setOrigin(.5).setAlpha(district.alpha).setDepth(opts.depth ?? 8400)
    .setName(`district-watermark-${district.id}`));
}
