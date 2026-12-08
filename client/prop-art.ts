import Phaser from 'phaser';
import type { Prop } from '../shared/types';
import { vehicleTexture } from './vehicle-art';

type AddStatic = (object: Phaser.GameObjects.GameObject) => unknown;
const TILE = 16;
const nativeKinds = new Set(['desk', 'computer', 'laptop', 'counter', 'register', 'workstation', 'espresso', 'coffee', 'stove', 'kitchen', 'fridge', 'sink', 'toilet', 'shower', 'table', 'workbench', 'equipment', 'cell', 'vehicle', 'fountain', 'atm', 'sign', 'wall']);

/** Draws a prop against its occupied floor rectangle, with elevation above it. */
export function drawPropArt(scene: Phaser.Scene, p: Prop, zone: string, addStatic: AddStatic): boolean {
  if (p.kind === 'door') return true; // The room renderer supplies the actual portal.
  if (zone === 'showroom' && p.kind === 'vehicle') {
    const car = p.id.endsWith('display-car');
    const kind = car ? 'hatchback' : p.id.endsWith('display-bike') ? 'motorcycle' : 'scooter';
    const color = car ? 0x6e93bb : kind === 'motorcycle' ? 0xa34d43 : 0xd5b365;
    const texture = vehicleTexture(scene,{kind,color});
    const width = (p.w || 1) * TILE, height = (p.h || 1) * TILE;
    const group = scene.add.container((p.x + (p.w || 1)/2)*TILE,(p.y + (p.h || 1)/2)*TILE).setDepth((p.y + (p.h || 1))*TILE);
    const shadow = scene.add.ellipse(2, height*.35, width*.85, height*.25, 0x243932, .22);
    const vehicle = scene.add.image(0,0,texture).setDisplaySize(width*.8,height*.86);
    vehicle.setName(p.id);
    group.add([shadow,vehicle]); addStatic(group);
    return true;
  }
  if (zone === 'cafe' && p.kind === 'chair') { drawDiningChair(scene, p, addStatic); return true; }
  const rotation = ((p.rotation || 0) % 360 + 360) % 360;
  const quarterTurn = rotation === 90 || rotation === 270;
  const occupiedWidth = (p.w || 1) * TILE, occupiedHeight = (p.h || 1) * TILE;
  const w = Math.max(5, Math.round(quarterTurn ? occupiedHeight : occupiedWidth));
  const h = Math.max(5, Math.round(quarterTurn ? occupiedWidth : occupiedHeight));
  const medical = /hospital|pharmacy/.test(zone);
  let frame = '';
  if (p.kind === 'bed') frame = 'bed-teal';
  if (['medical', 'hospital_bed', 'stretcher'].includes(p.kind)) frame = 'bed-hospital';
  if (p.kind === 'sofa' && zone !== 'town') frame = ['sofa-blue', 'sofa-tan', 'sofa-rose'][p.id.length % 3];
  if (p.kind === 'chair') frame = /office|police|hospital|bank/.test(zone) ? 'chair-office' : 'chair-wood';
  if (p.kind === 'wardrobe' || p.kind === 'cabinet') frame = /police|firestation/.test(zone) ? 'locker' : 'wardrobe-wood';
  if (p.kind === 'plant') frame = w > 20 ? 'plant-palm' : 'plant-small';
  if (['shelf', 'shelves'].includes(p.kind) && !medical) frame = zone === 'grocer' ? 'grocery-shelf' : 'bookshelf-gold';
  if (!nativeKinds.has(p.kind) && !frame && !(medical && ['shelf', 'shelves'].includes(p.kind)) && !(zone === 'town' && p.kind === 'sofa')) return false;

  const group = scene.add.container(p.x * TILE + occupiedWidth / 2, p.y * TILE + occupiedHeight / 2)
    .setDepth((p.y * TILE) + occupiedHeight).setAngle(rotation);
  addStatic(group);
  const shadow = scene.add.graphics();
  shadow.fillStyle(0x263d38, .18); shadow.fillRect(-w / 2 + 1, h / 2 - 5, w + 2, 7);
  shadow.fillStyle(0x263d38, .1); shadow.fillRect(-w / 2 + 3, h / 2 + 2, w - 1, 2);
  group.add(shadow);

  if (frame && scene.textures.get('interiors').has(frame)) {
    const source = scene.textures.getFrame('interiors', frame);
    // Beds occupy their whole mattress footprint; upright objects rise above theirs.
    const bed = ['bed', 'medical', 'hospital_bed', 'stretcher'].includes(p.kind);
    if (bed) group.add(scene.add.image(0, h / 2 + 1, 'interiors', frame).setOrigin(.5, 1).setScale(Math.min(w / 32, h / 48)));
    else {
      // Wide shelving is made from adjacent units. Scaling one tall bookcase to
      // a five-tile width used to put its top outside the room entirely.
      const shelf = ['shelf', 'shelves'].includes(p.kind);
      const count = shelf ? Math.max(1, Math.ceil(w / 34)) : 1;
      const unitWidth = w / count;
      const displayHeight = Math.min(source.realHeight * unitWidth / source.realWidth, h + (p.kind === 'sofa' ? 18 : 24));
      for (let i = 0; i < count; i++) group.add(scene.add.image(-w / 2 + unitWidth * (i + .5), h / 2 + 1, 'interiors', frame).setOrigin(.5, 1).setDisplaySize(unitWidth, displayHeight));
    }
    return true;
  }

  const kind = medical && ['shelf', 'shelves'].includes(p.kind) ? 'medical-shelf' : zone === 'town' && p.kind === 'sofa' ? 'bench' : p.kind === 'vehicle' && zone === 'cleaner' ? 'cleaning-cart' : p.kind === 'vehicle' && zone === 'utility' ? 'electrical-bay' : p.kind === 'vehicle' && zone === 'firestation' ? 'fire-bay' : p.kind;
  const service = zone === 'cafe' ? 'restaurant' : /poha|sarafa/.test(zone) ? 'food' : /hospital|pharmacy/.test(zone) ? 'medical' : /police|bank|office/.test(zone) ? 'office' : /garage|utility|firestation|cleaner/.test(zone) ? 'workshop' : 'home';
  const key = `prop-art-${kind}-${w}-${h}-${service}`;
  if (!scene.textures.exists(key)) makePropTexture(scene, key, kind, w, h, service);
  group.add(scene.add.image(0, h / 2 + 2, key).setOrigin(.5, 1));
  return true;
}

/** Direction changes the chair back; vertical furniture never rotates onto its side. */
function drawDiningChair(scene: Phaser.Scene, p: Prop, addStatic: AddStatic) {
  const rotation = ((p.rotation || 0) % 360 + 360) % 360;
  const facing = ({ 0: 'down', 90: 'left', 180: 'up', 270: 'right' } as Record<number, string>)[rotation] || 'down';
  const key = `dining-chair-${facing}`;
  if (!scene.textures.exists(key)) {
    const tex = scene.textures.createCanvas(key, 24, 34)!, ctx = tex.getContext();
    const r = (x: number, y: number, w: number, h: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
    r(5, 26, 14, 3, '#6d604335');
    r(6, 21, 2, 7, '#634d38'); r(16, 21, 2, 7, '#634d38');
    r(5, 17, 14, 7, '#76543c'); r(6, 17, 12, 4, '#be9867'); r(7, 17, 10, 1, '#e5bf84');
    if (facing === 'down') {
      r(5, 7, 3, 15, '#73513b'); r(16, 7, 3, 15, '#73513b');
      r(5, 7, 14, 8, '#aa7d52'); r(6, 7, 12, 2, '#dfb578'); r(8, 11, 8, 1, '#8b633f');
    } else if (facing === 'up') {
      r(5, 18, 3, 11, '#76523a'); r(16, 18, 3, 11, '#76523a');
      r(5, 17, 14, 8, '#ab7d50'); r(6, 17, 12, 2, '#ddb378'); r(8, 21, 8, 1, '#8b633f');
    } else {
      const x = facing === 'right' ? 4 : 16;
      r(x, 8, 4, 19, '#77543b'); r(x, 7, 4, 12, '#ba8e59'); r(x, 7, 4, 2, '#e0b477'); r(x + 1, 10, 1, 7, '#8c653e');
    }
    tex.refresh();
  }
  const x = (p.x + (p.w || 1) / 2) * TILE, y = (p.y + (p.h || 1) / 2) * TILE;
  const chair = scene.add.image(x, y + 7, key).setOrigin(.5, 1).setDepth(y + (facing === 'up' ? 6 : -2));
  chair.setData({ propId: p.id, kind: 'dining-chair', facing }); addStatic(chair);
}

/** Native pixel equipment is shared between identical props, with one GPU upload. */
function makePropTexture(scene: Phaser.Scene, key: string, kind: string, w: number, h: number, service: string) {
  const food = service === 'food' || service === 'restaurant';
  const rise = ['fridge', 'medical-shelf', 'shower', 'atm'].includes(kind) ? 28 : ['wall', 'sign', 'espresso', 'coffee'].includes(kind) ? 20 : 18;
  const texture = scene.textures.createCanvas(key, w + 4, h + rise + 4)!;
  const ctx = texture.getContext();
  const r = (x: number, y: number, width: number, height: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(Math.round(x) + 2, Math.round(y) + rise + 2, Math.max(1, Math.round(width)), Math.max(1, Math.round(height))); };
  const e = (x: number, y: number, width: number, height: number, color: string) => { ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x + width / 2 + 2, y + height / 2 + rise + 2, width / 2, height / 2, 0, 0, Math.PI * 2); ctx.fill(); };
  const wood = '#af7c50', woodDark = '#70503b', edge = '#e3c99e', white = '#eeeeda', steel = '#adc0ba', dark = '#344d51';
  const cabinet = (top = '#d7c9ab', body = wood) => {
    r(0, 1, w, h - 2, woodDark); r(1, 1, w - 2, h - 4, body);
    for (let x = 2; x < w - 3; x += 20) { r(x, 5, Math.min(17, w - x - 2), h - 10, '#956741'); r(x + 2, 6, Math.min(13, w - x - 5), h - 13, body); r(x + 5, 7, 5, 1, edge); }
    r(-1, -8, w + 2, h * .55 + 4, top); r(0, -8, w, 2, '#f1e0b9'); r(-1, h * .55 - 5, w + 2, 3, '#b09b79');
  };
  const cup = (x: number, y: number) => { r(x, y, 5, 6, '#e9e2c7'); r(x + 1, y, 3, 1, '#826044'); r(x + 5, y + 1, 2, 3, '#d4c7a5'); };
  switch (kind) {
    case 'desk': case 'computer': case 'laptop': {
      r(1, -4, w - 2, h + 1, woodDark); r(0, -7, w, h, '#b78a60'); r(1, -7, w - 2, 2, '#d2ab78');
      r(2, h - 5, 3, 5, woodDark); r(w - 5, h - 5, 3, 5, woodDark);
      const mx = Math.max(2, Math.floor(w / 2 - 8));
      r(mx, -17, 16, 11, '#2b414c'); r(mx + 1, -16, 14, 8, '#608a93'); r(mx + 2, -15, 7, 1, '#b9d8c2'); r(mx + 2, -12, 10, 1, '#a7ccb5');
      r(mx - 1, -6, 18, 4, '#b7bbb2'); for (let x = 0; x < 15; x += 3) r(mx + x, -5, 1, 1, '#697e7b');
      r(mx + 18, -2, 3, 4, '#e3e0ce'); if (w >= 40) cup(w - 9, -7);
      break;
    }
    case 'counter': case 'register': case 'workstation': {
      cabinet(service === 'medical' ? '#cee0d5' : '#dfd0af', service === 'medical' ? '#83a99c' : wood);
      const tx = Math.max(4, w - 25);
      r(tx, -16, 16, 9, '#39595c'); r(tx + 2, -15, 12, 5, '#8db7aa'); r(tx + 1, -7, 17, 4, '#5b7471'); r(tx + 3, -6, 9, 1, '#d4d3bb');
      if (food) { cup(7, -11); cup(17, -11); if (w > 65) { r(31, -9, 24, 4, '#a78e6a'); for (let x = 34; x < 53; x += 6) e(x, -12, 5, 5, '#e8b260'); } }
      if (service === 'medical') { r(8, -13, 10, 10, '#ececdb'); r(12, -12, 2, 7, '#b75b50'); r(10, -10, 6, 2, '#b75b50'); }
      break;
    }
    case 'espresso': case 'coffee': {
      cabinet('#bab8a1', '#7b9489');
      const mw = Math.min(25, w - 4); r(2, -19, mw, 17, '#465d60'); r(3, -18, mw - 2, 10, '#bccbc2'); r(5, -16, 6, 5, '#364e54'); r(mw - 4, -16, 3, 3, '#ac5145'); r(6, -8, mw - 6, 3, '#2d4249'); cup(7, -7);
      break;
    }
    case 'stove': case 'kitchen': {
      r(0, -7, w, h + 6, '#667e7c'); r(1, -6, w - 2, h + 3, '#b7c4b8'); r(1, -8, w - 2, Math.max(10, h * .55), '#d6d6bf');
      const count = w < 26 ? 1 : 2; for (let n = 0; n < count; n++) { const x = 4 + n * (w - 14); e(x, -6, 9, 7, '#374b4e'); e(x + 2, -5, 5, 4, '#6c7770'); }
      r(3, 6, w - 6, h - 10, '#344d51'); r(5, 8, w - 10, Math.max(3, h - 15), '#577572'); r(6, 6, w - 12, 2, '#d2d6c2');
      for (let x = 4; x < w - 3; x += 7) r(x, 2, 3, 2, '#536b67');
      r(w - 11, -13, 8, 8, '#918c72'); r(w - 12, -12, 10, 2, '#d4c6a4');
      break;
    }
    case 'fridge': {
      r(0, -25, w, h + 24, '#687f7d'); r(1, -26, w - 2, h + 23, '#d5dfce'); r(2, -25, w - 4, 4, '#f1f0db');
      r(2, -19, w - 4, 12, '#e8e9d6'); r(2, -5, w - 4, h + 1, '#bdcec0'); r(w - 6, -17, 2, 6, '#627f7a'); r(w - 6, -1, 2, 9, '#627f7a');
      r(3, -6, w - 6, 1, '#76938a'); r(3, h - 3, w - 6, 2, '#536e69');
      if (food) { r(4, -17, w - 11, h + 11, '#6d9393'); for (let y = -13; y < h - 7; y += 12) { r(4, y + 7, w - 11, 1, '#b5d0bf'); for (let x = 6; x < w - 9; x += 6) { r(x, y, 3, 7, x % 3 ? '#c89364' : '#9ab873'); r(x, y - 1, 3, 2, '#e8dcc0'); } } }
      break;
    }
    case 'sink': {
      cabinet('#e9e6cf', '#a6b6a2'); e(2, -7, w - 4, 11, '#a4bcb3'); e(4, -6, w - 8, 8, '#677f7c'); r(w / 2 - 1, -15, 2, 10, '#708a87'); r(w / 2 - 1, -15, 7, 2, '#ccd9cd'); r(w / 2 + 4, -14, 2, 3, '#adc8bf');
      break;
    }
    case 'toilet': {
      r(1, -10, w - 2, 10, '#c1d0bf'); r(2, -10, w - 4, 7, white); r(w - 5, -8, 3, 1, '#88aaa0');
      e(1, -3, w - 2, h + 2, '#b6c9bd'); e(2, -4, w - 4, h, '#f2f0dc'); e(4, -2, w - 8, h - 5, '#8aa8a0'); e(5, -1, w - 10, h - 7, '#4f7777'); r(4, h - 3, w - 8, 3, '#c9d3c0');
      break;
    }
    case 'shower': {
      r(0, 0, w, h, '#779b99'); r(1, 1, w - 2, h - 2, '#bdd5c7'); r(3, 3, w - 6, h - 6, '#d9e4d1');
      for (let x = 4; x < w - 2; x += 8) r(x, 3, 1, h - 6, '#adc9bd');
      for (let y = 4; y < h - 2; y += 8) r(3, y, w - 6, 1, '#adc9bd');
      r(0, -24, 2, h + 24, '#7b9e9b'); r(w - 2, -24, 2, h + 24, '#7b9e9b'); r(2, -24, w - 4, 2, '#dbe7d8');
      r(w - 7, -22, 2, 29, '#7b9690'); r(w - 12, -23, 7, 2, '#e0e5d0'); r(w - 13, -21, 8, 2, '#9bb8ad'); r(3, -20, 1, h + 16, '#e4eee2'); r(w - 4, -7, 2, 9, '#557d79');
      r(w / 2 - 2, h - 8, 4, 3, '#6e918a');
      break;
    }
    case 'table': {
      r(2, h - 6, 4, 6, woodDark); r(w - 6, h - 6, 4, 6, woodDark); r(0, -8, w, h + 2, '#795638'); r(0, -10, w, h, '#bd8e59'); r(1, -10, w - 2, 2, '#e1b477');
      for (let y = 0; y < h - 8; y += 9) r(1, y, w - 2, 1, '#b18351');
      if (service === 'food' || service === 'home') { e(w / 2 - 6, h / 2 - 9, 11, 7, '#ece1c4'); e(w / 2 - 3, h / 2 - 8, 5, 4, '#d1a059'); cup(w - 9, -6); }
      break;
    }
    case 'workbench': case 'equipment': {
      cabinet('#a4a383', '#6e8071'); r(1, -18, w - 2, 10, '#687b72');
      for (let x = 4; x < w - 4; x += 11) { r(x, -16, 2, 10, '#c1bd99'); r(x - 2, -17, 6, 3, '#a4b6ac'); }
      r(6, -7, 11, 8, '#3f6872'); r(8, -10, 7, 4, '#7c9b94'); r(8, -1, 9, 2, '#223f4b'); if (w > 35) { r(w - 17, -9, 12, 6, '#bb9b55'); r(w - 13, -4, 5, 5, '#4f6059'); }
      break;
    }
    case 'medical-shelf': {
      r(0, -27, w, h + 26, '#6d8b82'); r(2, -25, w - 4, h + 21, '#e0e4d2');
      for (let y = -20; y < h - 5; y += 13) { r(2, y + 8, w - 4, 2, '#a2b7a8'); for (let x = 5; x < w - 6; x += 8) { r(x, y, 5, 8, '#c4dcd1'); r(x + 1, y - 1, 3, 2, '#5b8b81'); r(x + 1, y + 3, 3, 3, '#b96858'); } }
      break;
    }
    case 'bench': {
      r(2, h - 7, 3, 7, '#5b5949'); r(w - 5, h - 7, 3, 7, '#5b5949'); for (let y = -12; y < -2; y += 4) r(0, y, w, 3, '#bb925c'); r(0, -1, w, 6, '#8c714f'); r(0, -1, w, 2, '#d0ac74'); r(0, -4, 3, 12, '#555b4c'); r(w - 3, -4, 3, 12, '#555b4c');
      break;
    }
    case 'cell': {
      r(0, 0, w, h, '#667a78'); r(2, 2, w - 4, h - 4, '#88968a');
      r(0, -14, w, 4, '#a5b4aa'); r(0, h - 16, w, 4, '#a5b4aa');
      for (let x = 1; x < w; x += 7) { r(x, -11, 2, 23, '#445e62'); if (x < w * .42 || x > w * .68) r(x, h - 12, 2, 22, '#445e62'); }
      r(0, -13, 3, h + 13, '#a7b5a8'); r(w - 3, -13, 3, h + 13, '#a7b5a8');
      break;
    }
    case 'vehicle': case 'fire-bay': case 'cleaning-cart': case 'electrical-bay': {
      r(1, 1, w - 2, h - 2, '#5a6b65'); for (let y = 4; y < h - 3; y += 10) { r(2, y, 3, 6, '#d2b16c'); r(w - 5, y, 3, 6, '#d2b16c'); }
      if (kind === 'cleaning-cart') {
        r(12, 14, w - 24, h - 31, '#788b75'); r(13, 15, w - 26, 3, '#c6d1b2');
        r(11, 19, 3, h - 28, '#c2c6a1'); r(w - 14, 19, 3, h - 28, '#c2c6a1');
        e(17, 24, 15, 20, '#769f97'); e(19, 26, 11, 14, '#b4ccc0');
        r(35, 12, 3, 36, '#ba9b63'); r(30, 44, 13, 9, '#bdac6d');
        r(45, 10, 2, 40, '#b9c6ba'); r(40, 48, 12, 3, '#86a195');
        for (const x of [13, w - 19]) { e(x, h - 20, 7, 9, '#2e4547'); r(x + 2, h - 18, 3, 4, '#a9b6a3'); }
        r(13, 7, w - 26, 3, '#c5cdb1'); r(13, 7, 2, 10, '#97aaa0'); r(w - 15, 7, 2, 10, '#97aaa0');
        break;
      }
      if (kind === 'electrical-bay') {
        r(13, 9, w - 26, 38, '#4b6469'); r(15, 11, w - 30, 33, '#adbcb0');
        for (let x = 19; x < w - 19; x += 9) { r(x, 15, 5, 11, '#3c555c'); r(x + 1, 17, 3, 2, '#bd7456'); r(x + 1, 30, 3, 3, '#d6c770'); }
        r(17, 40, w - 34, 2, '#6f8d83'); e(17, 55, 22, 16, '#ad8c55'); e(20, 57, 16, 11, '#4b655f'); e(24, 59, 8, 6, '#c8ac74');
        r(w - 21, 53, 3, 20, '#c3bd83'); r(w - 28, 59, 17, 3, '#c3bd83');
        break;
      }
      if (kind === 'fire-bay') {
        const x = 15, width = w - 30;
        r(x - 3, 12, width + 6, h - 23, '#263d42'); r(x, 6, width, h - 19, '#ad5042'); r(x + 2, 8, width - 4, 4, '#d47b57');
        r(x + 4, 16, width - 8, 15, '#416a73'); r(x + 6, 17, width - 12, 3, '#8eb9ba');
        r(x + 2, 35, width - 4, h - 52, '#c7c6a8'); r(x + 6, 38, 3, h - 59, '#6c7e77'); r(x + width - 9, 38, 3, h - 59, '#6c7e77');
        for (let y = 40; y < h - 20; y += 6) r(x + 8, y, width - 16, 2, '#7f9185');
        r(x + 3, 4, 7, 3, '#90c0ca'); r(x + width - 10, 4, 7, 3, '#db9a64');
        break;
      }
      const cw = Math.min(34, w - 16), cx = (w - cw) / 2; r(cx - 3, h * .22, cw + 6, h * .5, '#293b40'); r(cx, h * .1, cw, h * .74, service === 'workshop' ? '#b8664e' : '#558b91'); r(cx + 3, h * .23, cw - 6, h * .22, '#355865'); r(cx + 4, h * .24, cw - 8, 3, '#90b4b1'); r(cx + 4, h * .67, cw - 8, 7, '#42636b');
      break;
    }
    case 'fountain': {
      e(0, 0, w, h, '#777f74'); e(1, -4, w - 2, h, '#d8c5a0'); e(4, -3, w - 8, h - 5, '#679eab'); e(7, 0, w - 14, h - 11, '#87bdc0'); r(w / 2 - 3, -16, 6, h / 2 + 8, '#c5b99a'); e(w / 2 - 9, -17, 18, 8, '#e2d2ae'); e(w / 2 - 6, -17, 12, 4, '#84bdc3'); r(w / 2 - 1, -18, 2, 12, '#b9e0d8');
      break;
    }
    case 'atm': {
      r(0, -25, w, h + 24, '#3d6769'); r(1, -24, w - 2, h + 20, '#638b84'); r(3, -19, w - 6, 10, '#263f4d'); r(4, -18, w - 8, 7, '#a0c9a9'); r(4, -5, w - 8, 2, '#233f45'); r(5, 0, w - 10, 4, '#bdc8b0'); r(3, h - 5, w - 6, 2, '#37595b');
      break;
    }
    case 'sign': {
      r(w / 2 - 1, -10, 3, h + 8, '#69513b'); r(-1, -19, w + 2, 16, '#795d3e'); r(1, -17, w - 2, 12, '#3e6967'); r(3, -14, w - 6, 2, '#dfd5b0'); r(3, -10, w - 8, 1, '#c4cba6');
      break;
    }
    case 'wall': {
      const top = service === 'medical' ? '#dce5d8' : '#f2dec0';
      r(0, -12, w, h + 12, service === 'medical' ? '#79a197' : '#b59b7c'); r(0, -14, w, h, top); r(0, h - 14, w, 2, '#fff0cf'); r(0, h - 3, w, 3, '#6e7667');
      break;
    }
  }
  texture.refresh();
}
