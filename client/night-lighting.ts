import Phaser from 'phaser';
import type { Point } from '../shared/types';

export type TownLamp = Point & { street?: boolean };
export type AccentLight = Point & { color: number; width: number };

/** Soft light reveals the original pixel art through a cool ambient grade. */
export class NightLighting {
  readonly overlay: Phaser.GameObjects.RenderTexture;
  readonly bloom: Phaser.GameObjects.RenderTexture;
  color = 0;
  private readonly keys: string[] = [];
  private readonly radial: string;
  private readonly warm: string;

  constructor(private readonly scene: Phaser.Scene) {
    this.radial = this.gradient('night-falloff', '#ffffff');
    this.warm = this.gradient('night-amber', '#ffc28a');
    this.overlay = scene.add.renderTexture(0, 0, 32, 32).setOrigin(0).setDepth(8000);
    this.bloom = scene.add.renderTexture(0, 0, 32, 32).setOrigin(0).setDepth(8001).setBlendMode(Phaser.BlendModes.ADD);
    this.overlay.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.bloom.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const key of this.keys) scene.textures.remove(key);
    });
  }

  private gradient(key: string, color: string): string {
    const texture = this.scene.textures.createCanvas(key, 128, 128)!;
    const ctx = texture.getContext(), gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, color);
    gradient.addColorStop(.16, `${color}e0`);
    gradient.addColorStop(.42, `${color}82`);
    gradient.addColorStop(.72, `${color}22`);
    gradient.addColorStop(1, `${color}00`);
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128);
    texture.setFilter(Phaser.Textures.FilterMode.LINEAR); texture.refresh();
    this.keys.push(key); return key;
  }

  update(darkness: number, color: number, outdoors: boolean, lamps: TownLamp[], windows: Point[], accents: AccentLight[], player?: Point): void {
    this.color = color;
    const overlay = this.overlay;
    overlay.setVisible(darkness > .001).setAlpha(darkness * (outdoors ? .72 : .20));
    this.bloom.setVisible(darkness > .001).setAlpha(darkness * (outdoors ? 1 : .45));
    if (darkness <= .001) return;
    // The camera has just followed the player. Refresh its view before placing
    // the light texture so panning and entering rooms never expose an edge.
    const camera = this.scene.cameras.main;
    camera.preRender();
    const view = camera.worldView, x = Math.floor(view.x) - 8, y = Math.floor(view.y) - 8;
    const width = Math.ceil(view.width) + 16, height = Math.ceil(view.height) + 16;
    if (overlay.width !== width || overlay.height !== height) overlay.resize(width, height);
    if (this.bloom.width !== width || this.bloom.height !== height) this.bloom.resize(width, height);
    overlay.setPosition(x, y).clear().fill(color, 1);
    this.bloom.setPosition(x, y).clear();
    const visible = (p: Point, radius = 100) => p.x > x - radius && p.x < x + width + radius && p.y > y - radius && p.y < y + height + radius;
    const reveal = (p: Point, rx: number, ry: number, strength: number) => {
      if (visible(p)) overlay.stamp(this.radial, undefined, p.x - x, p.y - y, {
        scaleX: rx / 64, scaleY: ry / 64, alpha: strength, blendMode: Phaser.BlendModes.ERASE,
      });
    };
    const glow = (p: Point, rx: number, ry: number, strength: number, tint?: number) => {
      if (visible(p)) this.bloom.stamp(tint ? this.radial : this.warm, undefined, p.x - x, p.y - y, {
        scaleX: rx / 64, scaleY: ry / 64, alpha: strength, tint,
      });
    };
    for (const p of lamps) {
      const ground = { x: p.x, y: p.y + 24 };
      reveal(ground, p.street ? 77 : 52, p.street ? 57 : 38, .84);
    }
    for (const p of windows) reveal({ x: p.x + 5, y: p.y + 12 }, 24, 30, .5);
    for (const p of accents) reveal({ x: p.x, y: p.y + 17 }, p.width * .7, 38, .7);
    // Moonlight around the active character preserves their face and outfit
    // without giving them a visible spotlight or changing their sprite.
    if (player && outdoors) reveal({ x: player.x, y: player.y - 11 }, 35, 43, .55);
    for (const p of lamps) {
      glow({ x: p.x, y: p.y + 27 }, p.street ? 65 : 39, p.street ? 40 : 30, .17);
      glow(p, p.street ? 16 : 12, p.street ? 13 : 10, .27);
    }
    for (const p of windows) glow({ x: p.x + 5, y: p.y + 8 }, 13, 19, .17);
    for (const p of accents) glow({ x: p.x, y: p.y + 12 }, p.width * .65, 31, .16, p.color);
    overlay.render();
    this.bloom.render();
  }
}
