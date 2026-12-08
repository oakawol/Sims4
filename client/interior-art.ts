import Phaser from 'phaser';
import type { Building } from '../shared/types';
import { worldText } from './world-text';
import { GANGS } from '../shared/gang-world';

const TILE = 16;
const HOME_COLORS = [0x6b937c, 0xa57556, 0x8e7198, 0x6b95a5, 0x9a8051, 0xad726b, 0x587e79, 0x7e8d5b, 0xc38d58, 0x7587a5, 0x8c7860, 0x8f9c77];
const HOMES = ['playerhome', 'home_office', 'home_cafe', 'home_medical', 'home_police', 'home_shop', 'home_craft', 'home_river', 'home_vendor', 'home_elite', 'home_courier', 'home_sale'];

/** Fixed room finishes and architectural details. Furniture is rendered separately. */
export function drawInteriorArt(scene: Phaser.Scene, b: Building, addStatic: (object: Phaser.GameObjects.GameObject) => unknown): void {
  if(b.kind==='gangHideout'){drawUndergroundArt(scene,b,addStatic);return;}
  const w = b.interior.width * TILE, h = b.interior.height * TILE;
  const floor = scene.add.graphics().setDepth(-9998), wall = scene.add.graphics().setDepth(-8998);
  addStatic(floor); addStatic(wall);
  const rect = (x: number, y: number, width: number, height: number, color: number, alpha = 1) => { floor.fillStyle(color, alpha); floor.fillRect(x * TILE, y * TILE, width * TILE, height * TILE); };
  const wood = (x: number, y: number, width: number, height: number, tone = 0xb38b61) => {
    rect(x, y, width, height, tone);
    for (let row = 0; row < height * 2; row++) {
      floor.lineStyle(.6, 0x594738, .28); floor.lineBetween(x * TILE, (y + row / 2) * TILE, (x + width) * TILE, (y + row / 2) * TILE);
      for (let col = 0; col < width / 2; col++) { const px = (x + col * 2 + row % 2) * TILE; if (px < (x + width) * TILE) floor.lineBetween(px, (y + row / 2) * TILE, px, (y + row / 2 + .5) * TILE); }
      floor.lineStyle(.4, 0xe7c491, .24); floor.lineBetween((x + .1) * TILE, (y + row / 2 + .15) * TILE, (x + width - .1) * TILE, (y + row / 2 + .15) * TILE);
    }
  };
  const tile = (x: number, y: number, width: number, height: number, a: number, c: number) => {
    rect(x, y, width, height, a);
    for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
      if ((row + col) % 2) rect(x + col, y + row, 1, 1, c);
      floor.lineStyle(.5, 0x6e7c71, .15); floor.strokeRect((x + col) * TILE, (y + row) * TILE, TILE, TILE);
    }
  };
  const rug = (x: number, y: number, width: number, height: number, color: number) => {
    rect(x, y, width, height, 0x554a3d, .15); rect(x + .08, y, width - .16, height - .14, color);
    floor.lineStyle(1, 0xf3d9a0, .75); floor.strokeRect((x + .28) * TILE, (y + .22) * TILE, (width - .56) * TILE, (height - .58) * TILE);
    for (let n = 0; n < width * 3; n++) { floor.lineStyle(.5, 0xf3d9a0, .65); const px = (x + .2 + n / 3) * TILE; floor.lineBetween(px, (y + height - .18) * TILE, px, (y + height + .08) * TILE); }
  };
  const label = (text: string, x: number, y: number, color = '#5b6b64') => addStatic(worldText(scene, x * TILE, y * TILE, text, { fontSize: '6px', color, letterSpacing: .3 }).setOrigin(.5).setDepth(-8997));
  const home = b.kind === 'home' || b.kind === 'playerhome', index = Math.max(0, HOMES.indexOf(b.id)), mirrored = index % 3 === 2;
  let wallColor = home ? [0xe7d4b4, 0xddcfb9, 0xdfd2ca, 0xc9d8cf][index % 4] : 0xd7ddd3;
  if (home) {
    type RoomRect = [number, number, number, number];
    const zones: Record<string, { sleep: RoomRect[]; living: RoomRect; study: RoomRect }> = {
      playerhome: { sleep: [[1,2,8,7]], living: [3,9,8,5], study: [11,2,4,5] },
      home_office: { sleep: [[14,2,9,9]], living: [8,11,9,4.5], study: [7,2,6,5] },
      home_cafe: { sleep: [[1,2,6,11]], living: [8,8,8,7], study: [5,6,3,4] },
      home_medical: { sleep: [[1,8.5,8,6]], living: [12,9,6,6], study: [9,2,5,6] },
      home_police: { sleep: [[14,9,9,5.5]], living: [3,9,9,5], study: [10,2,5,5] },
      home_shop: { sleep: [[1,2,8,6]], living: [4,9,8,6], study: [15,3,4,5] },
      home_craft: { sleep: [[1,2,7,10]], living: [9,10.5,9,4], study: [9,2,6,4] },
      home_river: { sleep: [[15,2,8,9]], living: [9,3,6,5], study: [9,7,5,4] },
      home_vendor: { sleep: [[16,2,7,12]], living: [7,9,8,6], study: [10,2,5,5] },
      home_elite: { sleep: [[1,2,7,10]], living: [10,5,9,5], study: [10,2,5,3] },
      home_courier: { sleep: [[1,2,20,5.5]], living: [9,8,10,7], study: [14,11,4,4] },
      home_sale: { sleep: [[1,2,6,6],[16,2,7,6]], living: [3,10,10,5], study: [3,6,4,4] },
    };
    const plan = zones[b.id] || zones.playerhome;
    wood(0, 0, b.interior.width, b.interior.height, [0xb79268, 0xa98765, 0xb39178, 0xc1a078][index % 4]);
    for (const area of plan.sleep) wood(...area, [0x96765b,0xa78665,0xb39072][index % 3]);
    wood(...plan.study, index % 2 ? 0xb9a17d : 0xab926d);
    const fridge = b.interior.props.find(prop => prop.kind === 'fridge')!;
    const bath = b.interior.props.find(prop => prop.id.endsWith(':bath-top'))!;
    tile(Math.max(0,fridge.x-1),Math.max(1.6,fridge.y-1),7,5.5,0xd4cab1,0xcac1ac);
    tile(bath.x === 0 ? 0 : 19,bath.y,5,Math.min(7.6,18-bath.y),0xb8ceca,0xc4d7d0);
    rug(...plan.living,HOME_COLORS[index]);
    rug(10.7,15.5,2.6,.85,index % 2 ? 0x8b6a59 : 0x6a8073);
    const table = b.interior.props.find(prop => prop.kind === 'table')!;
    floor.lineStyle(1,0xe8d1a0,.45); floor.strokeRect((table.x-.4)*TILE,(table.y-.4)*TILE,2.8*TILE,2.8*TILE);
    label('KITCHEN',fridge.x+2.5,fridge.y-.6,'#82735e');
    label('BATH',bath.x+2.2,bath.y+.45,'#597a72');
    if (b.id === 'home_elite') { rug(16,6,4,3.5,0x6b637f); wallColor=0xdfd6c0; label('READING ROOM',18,5.7,'#7c6b81'); }
    if (b.id === 'home_craft') label('WORKSHOP',11.5,2.2,'#70664e');
    if (b.id === 'home_courier') label('SHARED BEDROOMS',10,2,'#756550');
    if (b.id === 'home_sale') { tile(13.8,8.5,4.5,4.3,0xa1b08b,0xaab794); label('COURTYARD',16,8.2,'#607557'); }
    if (b.id === 'playerhome') label('AANGAN · 04',5.3,1.2,'#7d6952');
  } else if (b.kind === 'office') {
    tile(0, 0, 24, 18, 0xcbd1c5, 0xc4ccbf); rect(1.8, 2.8, 14.6, 7, 0x728786); rug(9.3, 9.4, 5.5, 3.6, 0x8c9a98);
    wood(15.5, 10.5, 3.8, 4.6, 0xab916e); label('NARMADA TECH', 11.8, 1.2); label('MEETING', 12, 9.6);
  } else if (b.id === 'cafe') {
    wood(0, 0, b.interior.width, b.interior.height, 0xb9946e);
    // Each table has its own dining island; the wood between them stays an aisle.
    tile(1, 1.7, b.interior.width - 7, 5.2, 0xd8ddcc, 0xcbd3c1);
    rect(1, 6.9, b.interior.width - 7, .12, 0x765c46);
    for (const table of b.interior.props.filter(p => p.kind === 'table')) {
      const x = table.x - 1.5, y = table.y - 1.4;
      rug(x, y, 5.3, 4.6, 0x7b8b72);
      rect(x + .4, y + .4, 4.5, 3.8, 0x88977c, .55);
    }
    label('AANGAN FAMILY RESTAURANT', (b.interior.width - 2) / 2, 1.2, '#67745b');
    label('KITCHEN', 13.6, 4.7, '#6a7865');
    label('COLLECTION', 5.8, 6.9, '#eee1bd');
    label('BILL COUNTER', 18.3, 6.9, '#eee1bd');
    // A small entry mat preserves the route from the doorway to every table.
    rug(b.interior.spawn.x - 1.2, b.interior.height - 1.3, 2.7, .75, 0x8c6e50);
    wallColor = 0xe2d9ba;
  } else if (b.kind === 'cafe' || b.kind === 'food') {
    wood(0, 0, 24, 18, b.id === 'sarafa' ? 0x947350 : b.id === 'poha' ? 0xb39c74 : 0xc09a6e);
    tile(2, 2, 20, 5.2, 0xd7ccb1, 0xc8c2aa); rect(2, 7.2, 20, .18, 0x77553c);
    for (let i = 0; i < 3; i++) rug(2.5 + i * 5, 9.5, 3, 4.8, b.id === 'cafe' ? 0x799184 : b.id === 'poha' ? 0xbb9360 : 0x9e6b57);
    label(b.id === 'cafe' ? 'CHAI + CODE' : b.id === 'poha' ? 'POHA · JALEBI · CHAI' : 'SARAFA NIGHT KITCHEN', 12, 1.3);
    label('ORDER HERE', 8, 7.6, '#e4c6a0');
  } else if (b.kind === 'hospital') {
    tile(0, 0, 24, 18, 0xd5e3df, 0xc8d8d2); tile(7.6, 2, 12, 6, 0xe4e8df, 0xdce4dc); rect(7.6, 8, 12, .16, 0x7ca6a0);
    rect(9.6, 9.2, 1.1, 6.4, 0x88b7ad, .32); rug(2.5, 11.5, 6.4, 2.4, 0x94b3a8);
    label('CONSULTATION', 4.7, 2); label('TREATMENT WARD', 13.4, 2); label('RECEPTION', 5.3, 14.2); wallColor = 0xdcebe4;
  } else if (b.kind === 'police') {
    tile(0, 0, 24, 18, 0xbdc6c3, 0xb4bfb9); wood(2, 2, 12.6, 6.5, 0xa38b6c); tile(16.6, 2, 5, 7.5, 0x899997, 0x98a6a1);
    rug(3.5, 11.6, 7, 2.3, 0x6a7a8a); label('RAJWADA POLICE', 7.7, 1.3); label('HOLDING', 19, 2.4); wallColor = 0xd4dfdf;
  } else if (b.kind === 'showroom') {
    tile(0, 0, 24, 18, 0xd2d9d0, 0xc5cfc6);
    for (const [x,width] of [[3.2,4.6],[9.2,3.6],[13.2,3.6]]) {
      rect(x, 3, width, 6.1, 0x738d88);
      floor.lineStyle(1, 0xf0d399); floor.strokeRect(x*TILE, 3*TILE, width*TILE, 6.1*TILE);
    }
    wood(2.5, 11.5, 7.3, 2.3, 0x9c846b);
    label('NAGAR AUTO + BIKE',12,1.3,'#536f67');
    label('CARS',5.5,9.6,'#536f67'); label('BIKES',11,9.6,'#536f67'); label('SCOOTERS',15,9.6,'#536f67');
    label('SALES + REGISTRATION',6,13.8,'#536f67'); wallColor=0xdbe2d8;
  } else if (b.kind === 'garage' || b.kind === 'firestation' || b.kind === 'utility') {
    tile(0, 0, 24, 18, 0xa5aaa4, 0x9da49f);
    rect(8, 2.7, 6, 7.6, 0x767d79); floor.lineStyle(1.5, 0xd9bd62, .9); floor.strokeRect(8 * TILE, 2.7 * TILE, 6 * TILE, 7.6 * TILE);
    for (let i = 0; i < 10; i++) { const y = (3 + i * .68) * TILE; floor.lineStyle(1, 0xd9bd62, .8); floor.lineBetween(8.1 * TILE, y, 8.65 * TILE, y - 5); floor.lineBetween(13.3 * TILE, y, 13.85 * TILE, y - 5); }
    wood(2, 11.4, 6.8, 2.4, 0x96826b); label(b.kind === 'firestation' ? 'RESCUE BAY' : b.id === 'cleaner' ? 'SWACHH NAGAR' : b.id === 'utility' ? 'ELECTRICAL WORKS' : 'PATEL MOTORS', 11, 1.4);
    label('KEEP CLEAR', 11, 10.5, '#e9d38e'); wallColor = b.kind === 'firestation' ? 0xc8b8a4 : 0xc4c9c0;
  } else if (b.kind === 'landmark') {
    tile(0, 0, 24, 18, 0xd4b998, 0xc8ad8a);
    rect(9.5, 5.5, 4, 4, 0x947c61); floor.lineStyle(1, 0xf0d8b2); floor.strokeRect(9.1 * TILE, 5.1 * TILE, 4.8 * TILE, 4.8 * TILE);
    for (const x of [1, 21]) { rect(x, 2, 2, 5, 0x7c9670); rect(x, 11, 2, 4, 0x7c9670); }
    label('RAJWADA', 12, 1.3, '#76513c'); wallColor = 0xe2b78c;
  } else if (b.kind === 'bank') {
    tile(0, 0, 24, 18, 0xdbd8c9, 0xd0d1c6); floor.lineStyle(2, 0x9aa68f); floor.strokeRect(1.5 * TILE, 2 * TILE, 21 * TILE, 13.7 * TILE);
    rect(2.5, 2.5, 12, 4, 0xc0b69f); rug(3.5, 9.6, 9, 2.4, 0x738d81); label('NAGAR BANK', 10, 1.3); wallColor = 0xe4e1d2;
  } else {
    const pharmacy = b.id === 'pharmacy', tailor = b.id === 'tailor';
    if (tailor) wood(0, 0, 24, 18, 0xb09275); else tile(0, 0, 24, 18, pharmacy ? 0xd9e3d8 : 0xc7bea6, pharmacy ? 0xced9cd : 0xbcb59f);
    rug(3.5, 9.5, 8.8, 2.6, pharmacy ? 0x8cb9a7 : tailor ? 0x9c728b : b.kind === 'gunshop' ? 0x757d79 : 0xb38f56);
    rect(2, 2, 20, .18, pharmacy ? 0x729c88 : 0x8d785a);
    label(pharmacy ? 'SEHAT PHARMACY' : tailor ? 'RANG TAILORS' : b.kind === 'gunshop' ? 'MALWA SPORTING ARMS' : 'GUPTA KIRANA', 12, 1.3);
    label(pharmacy ? 'PRESCRIPTIONS' : tailor ? 'ALTERATIONS / COLLECTION' : 'CHECKOUT', 8, 11.8);
    wallColor = tailor ? 0xdfc7ce : pharmacy ? 0xe0eee3 : b.kind === 'gunshop' ? 0xc4cec9 : 0xe1d4b3;
  }
  // Finishes stay behind actors and the floor-anchored prop artwork.
  wall.fillStyle(wallColor); wall.fillRect(0, 0, w, 24);
  wall.fillStyle(0x493f38, .35); wall.fillRect(0, 22, w, 4);
  const doorX = b.interior.spawn.x;
  wall.fillStyle(0x655c50); wall.fillRect(0, 0, 5, h); wall.fillRect(w - 5, 0, 5, h); wall.fillRect(0, h - 5, (doorX - 1) * TILE, 5); wall.fillRect((doorX + 1) * TILE, h - 5, w - (doorX + 1) * TILE, 5);
  for (const x of [2.2, b.interior.width - 4.3]) {
    wall.fillStyle(0x6b736a); wall.fillRect(x * TILE, 4, 34, 17); wall.fillStyle(0x96b9b3); wall.fillRect(x * TILE + 2, 6, 30, 12);
    wall.fillStyle(0xd7e9dc); wall.fillRect(x * TILE + 4, 7, 11, 9); wall.fillRect(x * TILE + 18, 7, 10, 9);
    wall.fillStyle(0xeee5cf); wall.fillRect(x * TILE - 2, 20, 38, 3);
  }
  floor.fillStyle(0x0c1822, .17); floor.fillRect(5, 25, w - 10, 4); floor.fillRect(5, 25, 4, h - 30);
  floor.fillStyle(0xe8dec4); floor.fillRect((doorX - 1) * TILE, h - 7, 2 * TILE, 7);
  floor.fillStyle(0x796c5c); floor.fillRect((doorX - 1) * TILE, h - 1, 2 * TILE, 2);
}

/** Concrete, exposed utilities, and low colored lighting distinguish the lower city. */
function drawUndergroundArt(scene:Phaser.Scene,b:Building,addStatic:(object:Phaser.GameObjects.GameObject)=>unknown):void {
  const gang=Object.values(GANGS).find(gang=>gang.roomId===b.id)!,w=b.interior.width*TILE,h=b.interior.height*TILE;
  const floor=scene.add.graphics().setDepth(-9998),walls=scene.add.graphics().setDepth(-8998);
  addStatic(floor);addStatic(walls);
  floor.fillStyle(0x3d484d);floor.fillRect(0,0,w,h);
  // Large offset concrete slabs, with hairline joins and sparse weathering.
  for(let row=0;row<12;row++)for(let col=0;col<9;col++){
    const rawX=col*64-(row%2)*32,x=Math.max(0,rawX),right=Math.min(w,rawX+64),y=row*32;
    if(right<=x)continue;
    floor.fillStyle((row*5+col)%3===0?0x455057:0x3d484d);floor.fillRect(x+1,y+1,right-x-2,30);
    floor.lineStyle(1,0x26333b,.55);floor.strokeRect(x,y,right-x,32);
    if((row+col)%4===0&&rawX+19>=0&&rawX+26<w){floor.lineStyle(1,0x29383e,.6);floor.lineBetween(rawX+19,y+8,rawX+26,y+14);floor.lineBetween(rawX+26,y+14,rawX+24,y+20);}
  }
  floor.fillStyle(0x46514e);floor.fillRect(24,32,170,190);
  floor.fillStyle(gang.color,.10);floor.fillRect(24,32,170,190);
  floor.fillStyle(0x34464a);floor.fillRect(320,38,165,148);
  floor.lineStyle(1,gang.color,.45);floor.strokeRect(321,39,163,147);
  // Hazard edging marks the fictional packaging station without adding collision.
  for(let x=325;x<482;x+=12){floor.fillStyle(0xc3a65f,.65);floor.fillRect(x,184,7,3);}
  floor.fillStyle(0x34483f);floor.fillRoundedRect(211,165,100,73,5);
  floor.lineStyle(1,gang.color,.5);floor.strokeRoundedRect(214,168,94,67,4);
  // A route stripe runs from the entrance to the common room and lab.
  floor.lineStyle(1,0x8c9a83,.28);floor.lineBetween(256,339,256,249);floor.lineBetween(256,249,316,249);
  walls.fillStyle(0x263339);walls.fillRect(0,0,w,25);walls.fillRect(0,0,6,h);walls.fillRect(w-6,0,6,h);
  walls.fillStyle(0x6e7977);walls.fillRect(0,23,w,2);
  // Steel cable trays and copper pipes replace street-facing windows.
  for(const y of [6,12]){walls.fillStyle(y===6?0x867b69:0x526c6e);walls.fillRect(12,y,w-24,3);}
  for(let x=28;x<w-20;x+=48){walls.fillStyle(0x242c33);walls.fillRect(x,4,3,14);walls.fillStyle(0x919381);walls.fillRect(x+1,5,1,2);}
  for(const x of [16,202,480]){walls.fillStyle(0x576664);walls.fillRect(x,18,4,32);walls.fillStyle(0x9b8b69);walls.fillRect(x-1,31,6,3);}
  walls.fillStyle(0x202a30);walls.fillRect(210,2,99,19);walls.lineStyle(1,gang.color,.7);walls.strokeRect(210,2,99,19);
  addStatic(worldText(scene,w/2,12,gang.name.toUpperCase(),{fontSize:'7px',color:`#${gang.color.toString(16).padStart(6,'0')}`}).setOrigin(.5).setDepth(-8997));
  const label=(text:string,x:number,y:number,color='#a4b4ad')=>addStatic(worldText(scene,x*TILE,y*TILE,text,{fontSize:'6px',color}).setOrigin(.5).setDepth(-8997));
  label('QUARTERS',6.5,1.8);label('LAB / PACKING',25.2,2);label('NIGHT OPERATIONS',16,10.1);
  label('KITCHEN',5.8,17.6);label('STAIRS TO STREET',16,20.6,'#c4ba92');
  floor.fillStyle(0x101e26,.14);floor.fillRect(6,25,w-12,4);floor.fillRect(6,25,4,h-25);
  for(const [x,y]of[[300,90],[428,232],[80,280]]){floor.fillStyle(0x141e28,.22);floor.fillEllipse(x,y,22,5);}
}
