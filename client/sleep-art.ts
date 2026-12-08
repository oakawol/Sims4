import Phaser from 'phaser';
import type { Actor, Prop } from '../shared/types';
import { makeLimeActor } from './sprites';
import { actorAppearance } from './actor-art';

/** A head on the pillow, with the body covered by a matching blanket. */
export function drawSleepingActor(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, actor: Actor, bed: Prop) {
  const key = `sleep-in-bed-${actor.id}-${actorAppearance(actor)}`;
  if (!scene.textures.exists(key)) {
    const texture = scene.textures.createCanvas(key, 32, 56)!;
    const ctx = texture.getContext();
    const source = scene.textures.get(makeLimeActor(scene, actor, 'run')).getSourceImage() as HTMLCanvasElement;
    ctx.drawImage(source, 18 * 16, 8, 16, 15, 8, 9, 16, 15);
    // Closed eyelids replace the standing sprite's eyes.
    ctx.fillStyle = '#574b48'; ctx.fillRect(12, 20, 3, 1); ctx.fillRect(18, 20, 3, 1);
    ctx.fillStyle = '#639c94'; ctx.fillRect(8, 24, 16, 24);
    ctx.fillStyle = '#82b9aa'; ctx.fillRect(9, 24, 14, 2); ctx.fillRect(10, 27, 2, 17);
    ctx.fillStyle = '#6aa69d'; ctx.fillRect(13, 27, 9, 19);
    ctx.fillStyle = '#a7cbb8'; ctx.fillRect(11, 27, 3, 2);
    texture.refresh();
  }
  const angle = ((bed.rotation || 0) % 360 + 360) % 360;
  const quarterTurn = angle === 90 || angle === 270;
  const width = (quarterTurn ? bed.h || 1 : bed.w || 1) * 16;
  const height = (quarterTurn ? bed.w || 1 : bed.h || 1) * 16;
  const radians = angle * Math.PI / 180, offset = height / 2 + 1;
  sprite.setTexture(key).setOrigin(.5, 1).setScale(Math.min(width / 32, height / 48)).setAngle(angle);
  sprite.setPosition((bed.x + (bed.w || 1) / 2) * 16 - Math.sin(radians) * offset, (bed.y + (bed.h || 1) / 2) * 16 + Math.cos(radians) * offset);
  sprite.setDepth((bed.y + (bed.h || 1)) * 16 + 2);
}
