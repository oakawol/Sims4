import Phaser from 'phaser';
import type { Actor } from '../shared/types';
import { actorVariant, tintActorShirt, paintActorOutfit } from './actor-art';
import { currentOutfit } from '../shared/clothing';
import { npcAppearance, NPC_SPRITE_SOURCES, paintNpcSheet, type NpcSpriteSources } from './npc-art';
const rgba = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const shade = (color: number, amount: number) => rgba((((Math.min(255, Math.max(0, (color >> 16) + amount))) << 16) | ((Math.min(255, Math.max(0, ((color >> 8) & 255) + amount))) << 8) | Math.min(255, Math.max(0, (color & 255) + amount))));

export function makeLimeActor(scene: Phaser.Scene, actor: Actor, pose: 'run' | 'sit' | 'sit-front') {
  const appearance = npcAppearance(actor);
  const key = `lime-${pose}-${actor.id}-${actor.color}${appearance ? '-' + appearance : currentOutfit(actor) ? '-' + actor.outfitId : ''}`;
  if (scene.textures.exists(key)) return key;
  if (appearance) {
    const frameWidth = pose === 'sit' ? 32 : 16, frames = pose === 'run' ? 24 : 12;
    const tex = scene.textures.createCanvas(key, frameWidth * frames, 32)!;
    const sources = Object.fromEntries(Object.keys(NPC_SPRITE_SOURCES).map(name => [name, scene.textures.get(`metro-${name}`).getSourceImage()])) as NpcSpriteSources;
    paintNpcSheet(tex.getContext(), sources, actor, pose);
    for (let frame = 0; frame < frames; frame++) tex.add(frame, 0, frame * frameWidth, 0, frameWidth, 32);
    tex.refresh(); return key;
  }
  const variant = actorVariant(actor);
  const source = scene.textures.get(`lime-${variant}-${pose}`).getSourceImage() as HTMLImageElement;
  const tex = scene.textures.createCanvas(key, source.width, source.height)!;
  const ctx = tex.getContext(); ctx.drawImage(source, 0, 0);
  const fabric = tintActorShirt(ctx, source.width, source.height, actor.color, pose);
  paintActorOutfit(ctx, actor, pose, fabric);
  const frameWidth = pose === 'sit' ? 32 : 16;
  for (let f = 0; f < source.width / frameWidth; f++) tex.add(f, 0, f * frameWidth, 0, frameWidth, 32);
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
}
