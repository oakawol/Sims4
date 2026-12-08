import Phaser from 'phaser';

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
    // Its small geometry stays live so no oversized canvas is allocated or clipped.
    if (zone !== 'town' || !Number.isFinite(width) || !Number.isFinite(height)) return;
    width = Math.ceil(width); height = Math.ceil(height);
    if (width < 1 || height < 1 || width > 4096 || height > 4096) return;

    try {
      for (const [index, graphics] of [this.ground, this.detail].entries()) {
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
