import Phaser from 'phaser';
import type { Building } from '../shared/types';
import { worldText } from './world-text';
import { GANGS } from '../shared/gang-world';
import { SHOWROOM_DISPLAYS } from '../shared/showroom-display';
import { drawGardenGround } from './garden-art';
import { flatZones, isApartmentBuilding } from '../shared/flats';
import { drawGaneshMurti } from './ganesh-art';

const TILE = 16;
const HOME_COLORS = [0x6b937c, 0xa57556, 0x8e7198, 0x6b95a5, 0x9a8051, 0xad726b, 0x587e79, 0x7e8d5b, 0xc38d58, 0x7587a5, 0x8c7860, 0x8f9c77];
const HOMES = ['playerhome', 'home_office', 'home_cafe', 'home_medical', 'home_police', 'home_shop', 'home_craft', 'home_river', 'home_vendor', 'home_elite', 'home_courier', 'home_sale', 'home_market', 'home_garden', 'home_station', 'home_lake'];

/** Fixed room finishes and architectural details. Furniture is rendered separately. */
export function drawInteriorArt(scene: Phaser.Scene, b: Building, addStatic: (object: Phaser.GameObjects.GameObject) => unknown): void {
  if(b.kind==='gangHideout'){drawUndergroundArt(scene,b,addStatic);return;}
  // Rajwada Courtyard Garden is open-air: lawn/paths/plaza, no checkered
  // tile, drywall or windows. Sarafa keeps the landmark interior below.
  if(b.id==='rajwada'){drawGardenGround(scene,b,addStatic);return;}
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
  if (home && isApartmentBuilding(b.id)) {
    // Separate flats: each quarter gets its own living rug, tiled
    // bathroom and kitchenette corner; corridors/lobby stay plain.
    wood(0, 0, b.interior.width, b.interior.height, [0xb79268, 0xa98765, 0xb39178, 0xc1a078][index % 4]);
    flatZones(b.id).forEach((flat, i) => {
      rug(flat.x + .6, flat.y + 6.2, 4.6, 3.4, HOME_COLORS[(index + i) % HOME_COLORS.length]);
      tile(flat.x + 8.4, flat.y, 3.6, 4.9, 0xb8ceca, 0xc4d7d0);
      tile(flat.x + 8.4, flat.y + 6.7, 3.6, 3.3, 0xd4cab1, 0xcac1ac);
    });
    label(b.name.toUpperCase(), b.interior.spawn.x, b.interior.height - 4.6, '#7d6952');
    label('ENTRANCE LOBBY', b.interior.spawn.x, b.interior.height - 3.6, '#7d6952');
    label('LIFT + STAIRS', b.interior.width - 2.5, b.interior.height - 3.6, '#7d6952');
  } else if (home) {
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
      home_market: { sleep: [[1,2,12,9],[24,2,22,11]], living: [2,11,10,5], study: [11,8,5,4] },
      home_garden: { sleep: [[1,1.5,12,9],[24,2,22,11]], living: [2,9.5,9,5], study: [11,9.5,5,4] },
      home_station: { sleep: [[7,2,13,9],[24,2,22,11]], living: [5,10.5,9,5], study: [13,9.5,5,4] },
      home_lake: { sleep: [[7,2,13,9],[24,2,22,11]], living: [2,10.5,9,5], study: [11,9.5,5,4] },
    };
    const plan = zones[b.id] || zones.playerhome;
    wood(0, 0, b.interior.width, b.interior.height, [0xb79268, 0xa98765, 0xb39178, 0xc1a078][index % 4]);
    for (const area of plan.sleep) wood(...area, [0x96765b,0xa78665,0xb39072][index % 3]);
    wood(...plan.study, index % 2 ? 0xb9a17d : 0xab926d);
    const fridge = b.interior.props.find(prop => prop.kind === 'fridge')!;
    const bath = b.interior.props.find(prop => prop.id.endsWith(':bath-top'))!;
    tile(Math.max(0,fridge.x-1),Math.max(1.6,fridge.y-1),7,5.5,0xd4cab1,0xcac1ac);
    tile(bath.x === 0 ? 0 : 19,bath.y,5,Math.min(7.6,18-bath.y),0xb8ceca,0xc4d7d0);
    rug(...plan.living,HOME_COLORS[index % HOME_COLORS.length]);
    rug(b.interior.spawn.x - 1.3, b.interior.height - 2.5, 2.6, .85, index % 2 ? 0x8b6a59 : 0x6a8073);
    if (b.interior.width > 30) {
      // Apartment bedroom wing: its own living/dining corner and washroom.
      rug(23.5, 13, 10, 4.5, HOME_COLORS[(index + 3) % HOME_COLORS.length]);
      tile(42.8, 13, 4.2, 5, 0xb8ceca, 0xc4d7d0);
      label('FLATS · LIFT + STAIRS', 35, 1.2, '#7d6952');
      label('WING LIVING', 28.5, 13.2, '#6a7865');
      label('BATH', 45, 13.5, '#597a72');
      label(b.name.toUpperCase(), 12, 1.2, '#7d6952');
    }
    if (b.interior.height > 18) {
      // Furnished south wing of a tall home: common bands, dormitory
      // rows and the entrance lounge at the south door.
      for (let y = 18.5; y < b.interior.height - 1; y += 12) {
        wood(0, y, b.interior.width, Math.min(12, b.interior.height - y), y % 24 < 12 ? 0xa98a68 : 0xb29472);
        tile(18.8, y + 1, 4.4, 6.4, 0xb8ceca, 0xc4d7d0);
        if (b.interior.width > 30) tile(42.8, y + 1, 4.4, 6.4, 0xb8ceca, 0xc4d7d0);
      }
      label('WING COMMON · KITCHEN + BATH', b.interior.width / 2, 19, '#6a7865');
      label('ENTRANCE', b.interior.spawn.x, b.interior.height - 3.4, '#7d6952');
      label(b.name.toUpperCase(), b.interior.spawn.x, b.interior.height - 4.2, '#7d6952');
    }
    const table = b.interior.props.find(prop => prop.kind === 'table')!;
    floor.lineStyle(1,0xe8d1a0,.45); floor.strokeRect((table.x-.4)*TILE,(table.y-.4)*TILE,2.8*TILE,2.8*TILE);
    label('KITCHEN',fridge.x+2.5,fridge.y-.6,'#82735e');
    label('BATH',bath.x+2.2,bath.y+.45,'#597a72');
    if (b.id === 'home_elite') { rug(16,6,4,3.5,0x6b637f); wallColor=0xdfd6c0; label('READING ROOM',18,5.7,'#7c6b81'); }
    if (b.id === 'home_craft') label('WORKSHOP',11.5,2.2,'#70664e');
    if (b.id === 'home_courier') label('SHARED BEDROOMS',10,2,'#756550');
    if (b.id === 'home_sale') { tile(13.8,8.5,4.5,4.3,0xa1b08b,0xaab794); label('COURTYARD',16,8.2,'#607557'); }
    if (b.id === 'playerhome') { label('AANGAN · 04',5.3,1.2,'#7d6952'); tile(33.8,7.4,4.2,6.6,0xb8ceca,0xc4d7d0); rug(24.5,9,8.5,5,0x7d9b84); label('GUEST WING',29,7.2,'#6a7865'); label('BATH',36,7.9,'#597a72'); }
  } else if (b.kind === 'mayor_house') {
    wood(0, 0, 24, 18, 0xb08a63);
    wood(1, 1.5, 7, 5, 0x96765b); wood(17, 1.5, 6.5, 9, 0xa78665); wood(9, 1.5, 7, 4, 0xb9a17d);
    rug(7, 6.5, 7, 4, 0x6b637f); rug(7, 11.5, 6, 4, 0x7d5a4f);
    tile(16.5, 11.5, 6.5, 5, 0xd4cab1, 0xcac1ac); tile(0.8, 8.8, 4.4, 7.4, 0xb8ceca, 0xc4d7d0);
    label('MAYOR HOUSE', 12, 1.2, '#6d5a3f'); label('MAYOR BEDROOM', 4.5, 1.8, '#756550');
    label('STUDY', 12.5, 1.8, '#756550'); label('GUARD DORMITORY', 20, 1.2, '#5b6b64');
    label('LIVING HALL', 10, 6.8, '#6a5a6e'); label('SECURITY LOBBY', 15.5, 11.8, '#5b6b64');
    label('KITCHEN', 19.5, 11.8, '#82735e'); label('BATH', 3, 9.4, '#597a72');
    wallColor = 0xe4d8bc;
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
  } else if (b.id === 'poha') {
    wood(0, 0, 24, 18, 0xb39c74);
    tile(2, 1.7, 17, 5.2, 0xd7ccb1, 0xc8c2aa); rect(2, 7.2, 17, .18, 0x77553c);
    for (const table of b.interior.props.filter(p => p.kind === 'table')) rug(table.x - 1.5, table.y - 1.4, 5.3, 4.6, 0xbb9360);
    label('JOSHI · POHA · JALEBI · CHAI', 10, 1.3, '#7a5c38');
    label('PICKUP HERE', 10, 7.6, '#e4c6a0');
    label('CRAFT + PACKAGED GOODS', 10, 13.2, '#8a6f4d');
    wallColor = 0xe8d9b8;
  } else if (b.id === 'sarafa') {
    tile(0, 0, 24, 18, 0xd8c39a, 0xcbb489);
    wood(6.5, 1.5, 11, 3.2, 0x8a6844); rug(3, 8.2, 14, 5.4, 0x9e6b57); rug(2.5, 13.6, 15, 1.9, 0x7d8b72);
    label('SARAFA COMMUNITY HALL', 12, 1.25, '#76513c');
    label('STAGE', 12, 4.6, '#e8d9b8');
    label('NIGHT FOOD STALL', 5.5, 7.6, '#8a5a3c');
    label('HALL BOOKING', 18, 7.9, '#76513c');
    wallColor = 0xe6cfa8;
  } else if (b.id === 'rajwada') {
    tile(0, 0, 24, 18, 0xd4b998, 0xc8ad8a);
    rect(9.5, 5.5, 4, 4, 0x947c61); floor.lineStyle(1, 0xf0d8b2); floor.strokeRect(9.1 * TILE, 5.1 * TILE, 4.8 * TILE, 4.8 * TILE);
    for (const x of [1, 21]) { rect(x, 2, 2, 5, 0x7c9670); rect(x, 11, 2, 4, 0x7c9670); }
    rug(3.5, 10.6, 14, 1.9, 0xa8895f);
    label('RAJWADA COURTYARD', 12, 1.3, '#76513c');
    label('HERITAGE INFORMATION', 5, 4.6, '#76513c');
    wallColor = 0xe2b78c;
  } else if (['bar', 'pub', 'nightclub'].includes(b.id)) {
    const club = b.id === 'nightclub', pub = b.id === 'pub';
    wood(0, 0, b.interior.width, b.interior.height, club ? 0x4a3f57 : pub ? 0x8a7355 : 0x9a7a63);
    tile(2, 1.2, club ? 19 : pub ? 12 : 14, 4.2, club ? 0x55486b : 0xcbb489, club ? 0x4c4062 : 0xbfab7e);
    for (const table of b.interior.props.filter(p => p.kind === 'table')) rug(table.x - 1.4, table.y - 1.3, (table.w || 2) + 2.8, 4.5, club ? 0x5c4a72 : pub ? 0x6f7f5e : 0x8c5f63);
    label(club ? 'PULSE NIGHTCLUB' : pub ? 'NAGAR TAPROOM' : 'SARAFA SOCIAL', club ? 12 : 9, 1.15, club ? '#d8b8e8' : '#5f4a33');
    label('ORDER DRINKS', club ? 11 : pub ? 8 : 9, 5.45, club ? '#e9c9b9' : '#e4c6a0');
    if (club) label('DANCE FLOOR', 15, 8.4, '#d8b8e8');
    wallColor = club ? 0x4e425e : pub ? 0xd9c9a8 : 0xe0c4b2;
  } else if (b.kind === 'hospital') {
    tile(0, 0, 24, 18, 0xd5e3df, 0xc8d8d2); tile(7.6, 2, 12, 6, 0xe4e8df, 0xdce4dc); rect(7.6, 8, 12, .16, 0x7ca6a0);
    rect(9.6, 9.2, 1.1, 6.4, 0x88b7ad, .32); rug(2.5, 11.5, 6.4, 2.4, 0x94b3a8);
    label('CONSULTATION', 4.7, 2); label('TREATMENT WARD', 13.4, 2); label('RECEPTION', 5.3, 14.2); wallColor = 0xdcebe4;
  } else if (b.kind === 'police') {
    tile(0, 0, 24, 18, 0xbdc6c3, 0xb4bfb9); wood(2, 2, 12.6, 6.5, 0xa38b6c); tile(16.6, 2, 5, 7.5, 0x899997, 0x98a6a1);
    rug(3.5, 11.6, 7, 2.3, 0x6a7a8a); label('RAJWADA POLICE', 7.7, 1.3); label('HOLDING', 19, 2.4); wallColor = 0xd4dfdf;
  } else if (b.kind === 'showroom') {
    tile(0, 0, 24, 18, 0xd2d9d0, 0xc5cfc6);
    for (const display of SHOWROOM_DISPLAYS) {
      rect(display.x - .25, display.y - .25, display.w + .5, display.h + .5, display.group === 'Cars' ? 0x738d88 : 0x7d8b7a);
      floor.lineStyle(1, 0xf0d399); floor.strokeRect((display.x - .25)*TILE, (display.y - .25)*TILE, (display.w + .5)*TILE, (display.h + .5)*TILE);
      const shortName = display.model.name.replace(' commuter','').replace(' motorcycle','').replace('City ','').replace('Family ','').replace('Performance ','').replace(' car','');
      label(shortName.toUpperCase(), display.x + display.w / 2, display.y + display.h + .55, '#40584f');
      label(`₹${display.model.price.toLocaleString('en-IN')}`, display.x + display.w / 2, display.y + display.h + 1.05, '#8a6a2f');
    }
    wood(2.5, 11.5, 7.3, 2.3, 0x9c846b);
    label('NAGAR AUTO + BIKE',12,1.15,'#536f67');
    // Group labels sit in the empty east floor, not on the display plinths.
    label('CARS',20.5,2.05,'#536f67'); label('BIKES + SCOOTERS',14.5,7.15,'#536f67');
    label('SALES + REGISTRATION',6,13.8,'#536f67'); wallColor=0xdbe2d8;
  } else if (b.kind === 'aid') {
    // Dormitory residence + aid office: bed rows north, common room and
    // kitchen in the middle, aid counter by the south entrance.
    tile(0, 0, 24, 48, 0xc9d2c4, 0xbfc9ba);
    wood(1, 33, 11, 8, 0xb08a63); rug(2.5, 35, 8, 3.4, 0x7d9b84);
    tile(13, 33, 10, 8, 0xd8dcc8, 0xcbd2ba);
    rect(1, 32.3, 22, .18, 0x6d8a72);
    label('COMMUNITY AID BHAVAN', 12, 1.2, '#3f6b4f');
    label('DORMITORY · HAR BEROZGAR KA BED', 10, 31.6, '#55705f');
    label('COMMON ROOM', 6, 33.8, '#6a7865');
    label('KITCHEN + DINING', 18, 33.8, '#6a7865');
    label('AID OFFICE · ₹400/DAY SUPPORT', 8, 42.2, '#3f6b4f');
    label('NOTICE BOARD', 17.5, 42.2, '#55705f');
    wallColor = 0xdfe8d8;
  } else if (b.kind === 'garage' || b.kind === 'firestation' || b.kind === 'utility') {
    tile(0, 0, 24, 18, 0xa5aaa4, 0x9da49f);
    rect(8, 2.7, 6, 7.6, 0x767d79); floor.lineStyle(1.5, 0xd9bd62, .9); floor.strokeRect(8 * TILE, 2.7 * TILE, 6 * TILE, 7.6 * TILE);
    for (let i = 0; i < 10; i++) { const y = (3 + i * .68) * TILE; floor.lineStyle(1, 0xd9bd62, .8); floor.lineBetween(8.1 * TILE, y, 8.65 * TILE, y - 5); floor.lineBetween(13.3 * TILE, y, 13.85 * TILE, y - 5); }
    wood(2, 11.4, 6.8, 2.4, 0x96826b); label(b.kind === 'firestation' ? 'NAGAR FIRE STATION · RESCUE BAY' : b.id === 'cleaner' ? 'SWACHH NAGAR DEPOT' : b.id === 'utility' ? 'NAGAR ELECTRIC WORKS · BIJLI VIBHAG' : b.id === 'road_depot' ? 'NAGAR ROAD DEPOT' : 'PATEL MOTORS', 11, 1.4);
    label('KEEP CLEAR', 11, 10.5, '#e9d38e');
    if (b.id === 'garage') { label('SERVICE DESK', 6, 11.4); label('WAITING', 5.5, 14.6); label('PARTS', 19.5, 5.6); }
    wallColor = b.kind === 'firestation' ? 0xc8b8a4 : 0xc4c9c0;
  } else if (b.kind === 'mandir' || b.kind === 'masjid') {
    const mandir = b.kind === 'mandir';
    tile(0, 0, 24, 18, mandir ? 0xe8d9bd : 0xd8e4d2, mandir ? 0xdfcda9 : 0xcbdcc4);
    rug(8.5, 2, 7, 4.5, mandir ? 0xb56a45 : 0x4f7d68);
    rug(9.5, 6.8, 5, 3.2, mandir ? 0xc08a5a : 0x5d8a72);
    label(mandir ? 'SHRI GANESH MANDIR' : 'JAMA MASJID', 12, 1.3, mandir ? '#8a5a34' : '#3f6b52');
    // Ganesh ji murti on the altar (prayer prop centre x=12), garland + diyas.
    if (mandir) drawGaneshMurti(scene, addStatic, 12 * TILE, 1.72 * TILE);
    label(mandir ? 'AARTI' : 'NAMAZ', 12, mandir ? 7.05 : 5.9, mandir ? '#8a5a34' : '#3f6b52');
    label('SHOE RACK', 4.5, 10.4, '#7a6a52');
    wallColor = mandir ? 0xf0dfc0 : 0xdfeadb;
  } else if (b.kind === 'election') {
    tile(0, 0, 24, 18, 0xd9dcd2, 0xccd2c6);
    rect(1.5, 5.4, 21, 3.4, 0xb9c4bb);
    rug(8.2, 11.4, 7.6, 4.6, 0x7d8fa3);
    label('ELECTION BHAVAN · POLLING HALL', 12, 5.1, '#4c6070');
    label('QUEUE', 12, 13.2, '#e8e2cc');
    wallColor = 0xe3e7dc;
  } else if (b.kind === 'landmark') {
    tile(0, 0, 24, 18, 0xd4b998, 0xc8ad8a);
    rect(9.5, 5.5, 4, 4, 0x947c61); floor.lineStyle(1, 0xf0d8b2); floor.strokeRect(9.1 * TILE, 5.1 * TILE, 4.8 * TILE, 4.8 * TILE);
    for (const x of [1, 21]) { rect(x, 2, 2, 5, 0x7c9670); rect(x, 11, 2, 4, 0x7c9670); }
    label(b.name.toUpperCase(), 12, 1.3, '#76513c'); wallColor = 0xe2b78c;
  } else if (b.kind === 'bank') {
    tile(0, 0, 24, 18, 0xdbd8c9, 0xd0d1c6); floor.lineStyle(2, 0x9aa68f); floor.strokeRect(1.5 * TILE, 2 * TILE, 21 * TILE, 13.7 * TILE);
    rect(2.5, 2.5, 12, 4, 0xc0b69f); rug(3.5, 9.6, 9, 2.4, 0x738d81); label('NAGAR BANK', 10, 1.3);
    label('TELLER', 8, 11.8); label('ATM', 16.5, 13.8); label('VAULT', 20, 5.6); wallColor = 0xe4e1d2;
  } else if (b.kind === 'petrol') {
    tile(0, 0, 24, 18, 0xc9cfc4, 0xbec6ba);
    rect(2, 2, 20, .18, 0xb3543f);
    rug(3.5, 9.5, 8.8, 2.6, 0x7d8b84);
    label('INDORE PETROL PUMP', 12, 1.3, '#8a4a3a');
    label('FUEL PAYMENT', 8, 11.8);
    label('OILS + ACCESSORIES', 12, 4.8);
    wallColor = 0xe6ddc8;
  } else {
    const pharmacy = b.id === 'pharmacy', tailor = b.id === 'tailor';
    if (tailor) wood(0, 0, 24, 18, 0xb09275); else tile(0, 0, 24, 18, pharmacy ? 0xd9e3d8 : 0xc7bea6, pharmacy ? 0xced9cd : 0xbcb59f);
    rug(3.5, 9.5, 8.8, 2.6, pharmacy ? 0x8cb9a7 : tailor ? 0x9c728b : b.kind === 'gunshop' ? 0x757d79 : 0xb38f56);
    rect(2, 2, 20, .18, pharmacy ? 0x729c88 : 0x8d785a);
    // Fall back to the building's own name, never another shop's: kinds
    // without a dedicated branch (mandir, masjid, election) used to be
    // labelled GUPTA KIRANA with a CHECKOUT sign.
    label(pharmacy ? 'SEHAT PHARMACY' : tailor ? 'RANG TAILORS' : b.kind === 'gunshop' ? 'MALWA SPORTING ARMS' : b.name.toUpperCase(), 12, 1.3);
    if (pharmacy || tailor || b.id === 'grocer' || b.kind === 'gunshop') label(pharmacy ? 'PRESCRIPTIONS' : tailor ? 'ALTERATIONS / COLLECTION' : b.kind === 'gunshop' ? 'LICENSED COUNTER' : 'CHECKOUT', 8, 11.8);
    if (b.id === 'grocer') label('STAPLES · SNACKS · ESSENTIALS', 10.5, 4.35);
    if (pharmacy) label('REFRIGERATED MEDICINES', 17.8, 8.6);
    if (tailor) label('FITTING', 16.5, 13.8);
    if (b.kind === 'gunshop') label('LOCKED CABINETS', 15, 5.6);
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
  label('LOUNGE',6.5,16.4);label('KITCHEN',6,21.9);label('STAIRS TO STREET',16,20.6,'#c4ba92');
  floor.fillStyle(0x101e26,.14);floor.fillRect(6,25,w-12,4);floor.fillRect(6,25,4,h-25);
  for(const [x,y]of[[300,90],[428,232],[80,280]]){floor.fillStyle(0x141e28,.22);floor.fillEllipse(x,y,22,5);}
}
