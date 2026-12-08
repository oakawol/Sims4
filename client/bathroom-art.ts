import Phaser from 'phaser';
import type { Building, Point, Prop } from '../shared/types';

const TILE = 16;
export interface BathroomView { update(player?: Point): void }
export function isBathroomArchitecture(prop: Prop): boolean {
  return /:bath-(?:top|outer|bottom|side|side-lower|door)$/.test(prop.id);
}

/** Enclosed tiled walls and a visibly open hinged door, separate from fixtures. */
export function drawBathroomArt(scene: Phaser.Scene, building: Building, props: Prop[], addStatic: (object: Phaser.GameObjects.GameObject) => unknown): BathroomView {
  const top = props.find(prop => prop.id === `${building.id}:bath-top`);
  const door = props.find(prop => prop.id === `${building.id}:bath-door`);
  if (!top || !door) return { update() {} };
  const bottom = props.find(prop => prop.id === `${building.id}:bath-bottom`);
  const height = bottom ? bottom.y + (bottom.h || .35) - top.y : 7;
  const left = top.x < 10, medical = /hospital|pharmacy/.test(building.id);
  const nearWalls: Phaser.GameObjects.Image[] = [];
  const floor = scene.add.graphics().setDepth(-9996); addStatic(floor);
  for (let row = 0; row < height * 2; row++) for (let col = 0; col < 8; col++) {
    const px = (top.x + col * .5) * TILE, py = (top.y + row * .5) * TILE;
    floor.fillStyle((row + col) % 2 ? 0xc8dcd1 : 0xb7cec5); floor.fillRect(px, py, 8, 8);
    floor.lineStyle(.5, 0x8faea3, .45); floor.strokeRect(px, py, 8, 8);
  }
  floor.fillStyle(0x557e77, .22); floor.fillRect(top.x * TILE + 4, (top.y + height) * TILE - 6, 56, 4);

  for (const prop of props.filter(p => p.kind === 'wall' && isBathroomArchitecture(p))) {
    const w = Math.max(5, Math.round((prop.w || 1) * TILE)), h = Math.max(5, Math.round((prop.h || 1) * TILE));
    const key = `bath-wall-${w}-${h}-${medical ? 'medical' : 'home'}`;
    if (!scene.textures.exists(key)) {
      const tex = scene.textures.createCanvas(key, w + 4, h + 29)!;
      const ctx = tex.getContext();
      const r = (x: number, y: number, rw: number, rh: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(x, y, rw, rh); };
      r(2, 24, w, h + 3, '#536d65');
      r(2, 2, w, h + 22, medical ? '#c6dfd3' : '#e6dfc6');
      r(2, h + 12, w, 11, medical ? '#77a59c' : '#8eb8a6');
      // Offset ceramic courses are drawn at native pixel size, then uploaded once.
      for (let y = 5; y < h + 21; y += 7) {
        r(2, y, w, 1, '#b8c2ac');
        for (let x = 3 + (Math.floor(y / 7) % 2) * 6; x < w + 1; x += 12) r(x, y - 6, 1, 6, '#c3ccb6');
      }
      r(0, 0, w + 4, 4, '#f4edd5'); r(1, 4, w + 2, 2, '#a0b2a1');
      r(2, h + 24, w, 3, '#4b6b62');
      if (w <= 6) { r(2, 5, 2, h + 19, '#f4ead0'); r(w + 1, 5, 2, h + 19, '#98ad9c'); }
      tex.refresh();
    }
    const image = scene.add.image(prop.x * TILE - 2, (prop.y + (prop.h || 1)) * TILE + 3, key).setOrigin(0, 1).setDepth((prop.y + (prop.h || 1)) * TILE + .5);
    addStatic(image);
    if (/:bath-(?:bottom|side|side-lower)$/.test(prop.id)) nearWalls.push(image);
  }

  // Open wooden leaf, two jambs and a threshold identify the deliberate opening.
  const frame = scene.add.graphics().setDepth((door.y + (door.h || 1)) * TILE + 2); addStatic(frame);
  const x = door.x * TILE, y = door.y * TILE, end = (door.y + (door.h || 1)) * TILE;
  const panel = left ? -1 : 1;
  frame.fillStyle(0x5d7065, .18); frame.fillRect(x - 1, y, 8, end - y);
  frame.fillStyle(0xd5c8a4); frame.fillRect(x - 2, y - 2, 9, 4); frame.fillRect(x - 2, end - 2, 9, 4);
  frame.fillStyle(0x71513b); frame.fillRect(x - 1, y - 22, 6, 23); frame.fillRect(x - 1, end - 23, 6, 23);
  frame.fillStyle(0xd0ac76); frame.fillRect(x, y - 21, 3, 21); frame.fillRect(x, end - 22, 3, 21);
  frame.fillStyle(0x8e6747); frame.beginPath(); frame.moveTo(x+2,end-21); frame.lineTo(x+2+panel*20,end-14); frame.lineTo(x+2+panel*20,end+4); frame.lineTo(x+2,end-3); frame.closePath(); frame.fillPath();
  frame.lineStyle(1, 0xc39b67); frame.lineBetween(x + 2, end - 20, x + 2 + panel * 19, end - 13); frame.lineBetween(x + 2 + panel * 18, end - 12, x + 2 + panel * 18, end + 1);
  frame.fillStyle(0xe1c882); frame.fillRect(x + 2 + panel * 15, end - 6, 2, 2);
  // Small restroom plaque by the top jamb; no tiny blurred canvas text.
  frame.fillStyle(0x427e79); frame.fillRect(x + (left ? 7 : -9), y - 18, 7, 9);
  frame.fillStyle(0xe5efdf); frame.fillRect(x + (left ? 10 : -6), y - 16, 2, 2); frame.fillRect(x + (left ? 9 : -7), y - 13, 4, 2); frame.fillRect(x + (left ? 10 : -6), y - 11, 2, 1);

  let faded = false;
  return {
    update(player) {
      const inside = !!player && player.x > top.x + .25 && player.x < top.x + 3.8 && player.y > top.y + .3 && player.y < top.y + height;
      const nearDoor = !!player && Math.abs(player.x - door.x) < 1.2 && player.y > door.y - .6 && player.y < door.y + (door.h || 1) + .6;
      const next = inside || nearDoor;
      if (next === faded) return;
      faded = next;
      for (const image of nearWalls) image.setAlpha(next ? .3 : 1);
      frame.setAlpha(next ? .65 : 1);
    },
  };
}
