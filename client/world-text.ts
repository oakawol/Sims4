import Phaser from 'phaser';

/** Rasterize labels at the camera's display resolution instead of enlarging 6px text. */
export function worldText(scene: Phaser.Scene, x: number, y: number, text: string, style: Phaser.Types.GameObjects.Text.TextStyle = {}) {
  const label = scene.add.text(x, y, text, {
    fontFamily: 'Consolas, "Courier New", monospace',
    fontStyle: 'bold', fontSize: '8px', color: '#fff0cf', ...style,
    resolution: 4,
  });
  // Sprite art keeps nearest-neighbour sampling; text has its own high-resolution
  // texture so fractional camera zoom does not destroy the letter shapes.
  label.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
  return label;
}
