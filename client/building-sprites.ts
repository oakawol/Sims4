import type Phaser from 'phaser';
import type { Building, Point } from '../shared/types';

/**
 * Bespoke pixel-art building exteriors (2.5D).
 *
 * Every building id maps to its own architectural preset: distinct wall /
 * roof / accent palette, story count and facade style. Ground footprints
 * (x, y, w, h in shared/world.ts) never change — tall buildings only grow
 * *upward* visually: the lower floor + entrance bake into the static
 * ground/detail layers, while upper stories + roofline render on a
 * depth-sorted overhang layer above actors walking behind the building
 * (scene.ts fades it to ~45% when the player is behind it).
 */

export const TILE = 16;
/** Pixels per visual story on a facade. */
export const STORY_PX = 22;

export type BuildingStyle =
  | 'apartment' | 'house' | 'mansion' | 'restaurant' | 'market' | 'garden'
  | 'mandir' | 'masjid' | 'hospital' | 'police' | 'firestation' | 'civic'
  | 'aid' | 'school' | 'college' | 'multiplex' | 'tower' | 'bank' | 'kirana'
  | 'pharmacy' | 'tailor' | 'arms' | 'nightclub' | 'pub' | 'bar' | 'garage'
  | 'showroom' | 'petrol' | 'depot' | 'electric' | 'recycle' | 'gang';

export interface BuildingPreset {
  /** Building id this preset belongs to (unique per building). */
  id: string;
  style: BuildingStyle;
  /** Visual stories (1-2 houses, 3-4 apartments / towers). */
  stories: number;
  wall: number;
  wallShade: number;
  roof: number;
  accent: number;
  trim: number;
  /** Sign board text drawn on the facade ('' = name only). */
  sign: string;
  /** Night accent-light colour for signage / windows. */
  night: number;
  /** True when upper stories render on the fading overhang layer. */
  tall: boolean;
}

type PresetSeed = Omit<BuildingPreset, 'id' | 'tall'>;
const seed = (style: BuildingStyle, stories: number, wall: number, wallShade: number,
  roof: number, accent: number, trim: number, sign: string, night: number): PresetSeed =>
  ({ style, stories, wall, wallShade, roof, accent, trim, sign, night });

/** One bespoke preset per building id — no two buildings share a look. */
const PRESETS: Record<string, PresetSeed> = {
  // Tall multi-story apartments — each complex its own colour theme.
  playerhome: seed('apartment', 4, 0xf3e2c2, 0xd9b98c, 0x8a6a52, 0xb85c38, 0xfff6e0, 'AANGAN APARTMENTS', 0xffc98a), // terracotta-cream
  home_market: seed('apartment', 4, 0xd7e3ee, 0xa9bfd4, 0x54687e, 0x3d6e9e, 0xf2f8ff, 'SUKH SAGAR', 0xa8d4ff), // slate-blue
  home_garden: seed('apartment', 3, 0xf0d9a8, 0xd9b877, 0x9c7434, 0xc98a2d, 0xfff3d6, 'GULMOHAR', 0xffd98a), // sandstone-ochre
  home_lake: seed('apartment', 4, 0xdfe8d2, 0xb3c49b, 0x66785a, 0x5d8a4e, 0xf6fbef, 'NEELAM', 0xc4e8a8), // sage-cream
  // Cozy 1-2 story independent houses / residencies, all unique palettes.
  home_police: seed('house', 2, 0xe8e2d0, 0xcac0a4, 0x64768c, 0x51637e, 0xfdfaf0, 'SHARMA HOUSE', 0xffe2ae),
  home_elite: seed('house', 2, 0xf7ead0, 0xe2cfa4, 0x718274, 0x8a6d3b, 0xfffaf0, 'RAO HOUSE', 0xffe9bb),
  home_cafe: seed('house', 2, 0xf6c79b, 0xe0a878, 0xb86d50, 0x9c5638, 0xfff1de, 'VERMA HOUSE', 0xffd2a0),
  home_office: seed('house', 2, 0xe7d9bd, 0xcbb894, 0x637f7f, 0x4e6a6a, 0xfbf4e2, 'MEHTA HOUSE', 0xffe6b8),
};
Object.assign(PRESETS, {
  home_river: seed('house', 2, 0xc4dde2, 0x9dbfc7, 0x627f93, 0x4d6a7d, 0xf2fafc, 'KHAN HOUSE', 0xbfe6f2),
  home_courier: seed('house', 1, 0xdccfe8, 0xbda9d4, 0x7f708b, 0x6a5a78, 0xf8f2ff, 'YADAV HOUSE', 0xe2ccff),
  home_craft: seed('house', 2, 0xd3dcc4, 0xaebc97, 0x8e6958, 0x75543e, 0xf6f9ec, 'PATEL HOUSE', 0xe8f0c8),
  home_shop: seed('house', 2, 0xf2d492, 0xdcb468, 0xa77e50, 0x8a6535, 0xfff6dc, 'GUPTA HOUSE', 0xffe9a8),
  home_vendor: seed('house', 1, 0xf0c4ac, 0xdba284, 0xb66e5e, 0x96584a, 0xfff2e8, 'JOSHI HOUSE', 0xffd8bc),
  home_station: seed('house', 2, 0xe2d8c8, 0xc4b498, 0x7a6a58, 0x5f8a72, 0xfbf6ea, 'SURYA RESIDENCY', 0xffe4b0),
  home_medical: seed('house', 2, 0xd2e4d6, 0xaac6b2, 0x679688, 0x4e7d6e, 0xf2faf4, 'SEHAT RESIDENCY', 0xc8ecd8),
  home_sale: seed('house', 1, 0xe6dfba, 0xccc294, 0x857b5d, 0xb03a2e, 0xfbf8e6, 'TULSI · FOR SALE', 0xfff0b8),
  mayor_house: seed('mansion', 2, 0xfaf3e0, 0xe6d7b4, 0x7c2d3e, 0xd4af37, 0xffffff, 'MAYOR HOUSE', 0xffe9b8),
  cafe: seed('restaurant', 2, 0xf8e0bc, 0xecc794, 0xb66b4f, 0xa34d2e, 0xfff6e6, 'AANGAN RESTAURANT', 0xffbe78),
} as Record<string, PresetSeed>);
Object.assign(PRESETS, {
  sarafa: seed('market', 2, 0xf0c8a0, 0xdba878, 0x9b5441, 0xc0392b, 0xfff2dc, 'SARAFA BAZAAR', 0xffc478),
  poha: seed('market', 2, 0xf6e3b8, 0xe4c98e, 0xa9713f, 0x8a5a1e, 0xfff8e2, 'JOSHI CRAFT MARKET', 0xffe2a0),
  rajwada: seed('garden', 1, 0xe8c9a0, 0xcaa878, 0x9b5441, 0x7c4a2d, 0xfff2dc, 'RAJWADA GARDEN', 0xffd9a0),
  mandir: seed('mandir', 3, 0xf9e8c8, 0xeccfa0, 0xd97706, 0xf59e0b, 0xfff8ea, 'SHRI GANESH MANDIR', 0xffb84d),
  masjid: seed('masjid', 3, 0xf2f7f2, 0xd2e2d8, 0x059669, 0x047857, 0xffffff, 'JAMA MASJID', 0xa8e6c8),
  hospital: seed('hospital', 4, 0xf4f7f5, 0xd8e2de, 0x2e7d74, 0xdc2626, 0xffffff, 'INDORE HOSPITAL', 0xbfe8e2),
  police: seed('police', 3, 0xd8dcc8, 0xb8bda2, 0x344e71, 0x1d4ed8, 0xf6f8ec, 'POLICE STATION', 0xa8c8ff),
  firestation: seed('firestation', 3, 0xe8c4a8, 0xcf9e7e, 0xb03a2e, 0xc0392b, 0xfff0e2, 'FIRE STATION', 0xffa888),
  election_bhavan: seed('civic', 3, 0xfdf3d8, 0xe8d8ae, 0x8a6d3b, 0x1d4ed8, 0xffffff, 'ELECTION BHAVAN', 0xd8e6ff),
  community_aid: seed('aid', 3, 0xf6e0c4, 0xe2c298, 0xa85f3d, 0x2e7d4f, 0xfff6e8, 'COMMUNITY AID', 0xc8ecc8),
  school: seed('school', 3, 0xf3d9b8, 0xdfba8e, 0xa34d2e, 0x8a3b22, 0xfff6e6, 'INDORE PUBLIC SCHOOL', 0xffe2ae),
  college: seed('college', 4, 0xe8dfc8, 0xccbfa0, 0x5a6e8a, 0x2d4a73, 0xfdfaf0, 'HOLKAR / DAVV COLLEGE', 0xc8dcff),
  multiplex: seed('multiplex', 4, 0x2c2c44, 0x1e1e30, 0x14141f, 0xf59e0b, 0xffe9b8, 'INDORE MULTIPLEX', 0xffc94d),
  office: seed('tower', 4, 0x9fc4d4, 0x74a2b8, 0x33566b, 0x2dd4bf, 0xeaf7fc, 'NARMADA TECH', 0x9fe8ff),
  bank: seed('bank', 3, 0xefe4c4, 0xd6c69c, 0x758b79, 0xb8860b, 0xfffaf0, 'NAGAR BANK · ATM', 0xffe9a8),
  grocer: seed('kirana', 2, 0xf2e4bc, 0xdec894, 0x4e7d4e, 0x2e7d32, 0xfff8e2, 'GUPTA KIRANA', 0xd8f0b8),
  pharmacy: seed('pharmacy', 2, 0xeaf4ee, 0xc8ddd2, 0x2e8a6e, 0x16a34a, 0xffffff, 'SEHAT PHARMACY', 0xa8f0c8),
  tailor: seed('tailor', 2, 0xf6d8e2, 0xe4b4c6, 0x9c4a6e, 0xc2185b, 0xfff2f6, 'RANG TAILORS', 0xffb8d4),
  gunshop: seed('arms', 2, 0xc9cdd2, 0xa4aab2, 0x334155, 0xb91c1c, 0xf2f4f6, 'MALWA SPORTING ARMS', 0xffc8a8),
  nightclub: seed('nightclub', 3, 0x2a2438, 0x1c1828, 0x14101e, 0xd946ef, 0xf5d0fe, 'PULSE', 0xf0abfc),
  pub: seed('pub', 2, 0xc8a878, 0xa8885c, 0x4c3a28, 0xd98a2d, 0xfff2dc, 'NAGAR TAPROOM', 0xffbe6e),
  bar: seed('bar', 2, 0xd8b8c0, 0xbc94a2, 0x664955, 0xe08a4d, 0xfff0f2, 'SARAFA SOCIAL', 0xffc9a8),
  garage: seed('garage', 2, 0xd8d2c4, 0xb8b09c, 0x5a6570, 0xe06a1e, 0xfbf8f0, 'PATEL MOTORS', 0xffd2a0),
  showroom: seed('showroom', 3, 0xbcd4de, 0x94b4c4, 0x3d5a6e, 0x0ea5e9, 0xf0f9fc, 'NAGAR AUTO SHOWROOM', 0xa8e2ff),
  petrol: seed('petrol', 1, 0xf8f4e8, 0xe7dfc9, 0xb91c1c, 0x0f766e, 0xffffff, 'INDORE PETROL PUMP', 0xffd98a),
  utility: seed('electric', 2, 0xe4dcc0, 0xc6bc9c, 0x8a7a3a, 0xeab308, 0xfdfae8, 'NAGAR ELECTRIC WORKS', 0xfff0a0),
  cleaner: seed('recycle', 2, 0xd4e4dc, 0xaec6ba, 0x4e7d6e, 0x0891b2, 0xf2faf6, 'SWACHH NAGAR DEPOT', 0xb8ecdc),
  indoregram_hq: seed('tower', 4, 0xa8c8e0, 0x7aa4c4, 0x2e4a66, 0x38bdf8, 0xeaf6fc, 'INDOREGRAM HQ', 0xa8e2ff),
  dilse_labs: seed('tower', 4, 0xb8d4c8, 0x8ab4a4, 0x2e5a4a, 0x34d399, 0xeafcf4, 'DILSE LABS', 0xa8f0d4),
  indore_maps_hq: seed('tower', 4, 0xd4c4e8, 0xb09cd0, 0x4a3670, 0xa78bfa, 0xf4eefc, 'INDORE MAPS OFFICE', 0xd4c4ff),
  east_taxi_bay: seed('depot', 1, 0xf0e0b0, 0xd8c488, 0x8a6d2a, 0xf59e0b, 0xfff8e0, 'EAST TECH TAXI BAY', 0xffe2a0),
  supermart: seed('kirana', 2, 0xd8ecc8, 0xb8d4a4, 0x3e7d3e, 0x16a34a, 0xf4fce8, 'INDORE SUPERMART', 0xc8f0b0),
  pharmacy2: seed('pharmacy', 2, 0xe4f0e8, 0xc0d8cc, 0x2a7d64, 0x059669, 0xffffff, 'AROGYA PHARMACY', 0xa8ecc8),
  dominos: seed('kirana', 1, 0xe8d8c8, 0xd0b8a0, 0x8a5a3a, 0x2563eb, 0xfff4e8, "DOMINO'S PIZZA", 0xbcd4ff),
  wendys: seed('kirana', 1, 0xe8d0d0, 0xd0a8a8, 0x8a3a3a, 0xdc2626, 0xfff0f0, "WENDY'S", 0xffc4c4),
  kamal_apartments: seed('apartment', 4, 0xf0dcc0, 0xd8bc94, 0x9c6b3a, 0xd97706, 0xfff6e8, 'KAMAL APARTMENTS', 0xffe0b0),
  saraswati_apartments: seed('apartment', 4, 0xdce8f0, 0xb4c8d8, 0x4a6d8a, 0x0284c7, 0xf0f8fc, 'SARASWATI APARTMENTS', 0xbce0f8),
  road_depot: seed('depot', 2, 0xdccbb4, 0xbea888, 0x7a5a3a, 0xd97706, 0xfdf6e8, 'NAGAR ROAD DEPOT', 0xffd9a0),
} as Record<string, PresetSeed>);

/** Gang hideouts are street hatches, not TOWN.buildings — preset for the
    gritty shuttered-concrete surround drawn around each hatch. */
export const GANG_BASE_PRESET: BuildingPreset = {
  id: 'gang_base', style: 'gang', stories: 1, wall: 0x8a8d90, wallShade: 0x6a6d70,
  roof: 0x4a4d50, accent: 0xb91c1c, trim: 0xd8d8d8, sign: '', night: 0xff9a7a, tall: false,
};

const FALLBACK: PresetSeed = seed('house', 2, 0xe7c48e, 0xcda878, 0x99715b, 0x7a5a3a, 0xfff6e0, '', 0xffe2ae);

/** Resolve the bespoke preset for a building (never shared between ids). */
export function buildingPreset(b: Pick<Building, 'id' | 'kind'>): BuildingPreset {
  const s = PRESETS[b.id] || FALLBACK;
  return { ...s, id: b.id, tall: s.stories >= 3 };
}

/** Every preset id that has a hand-authored design. */
export const BUILDING_PRESET_IDS = Object.keys(PRESETS);

/** Visual height in tiles: stories rise above the footprint, roof on top. */
export function visualHeightTiles(p: BuildingPreset): number {
  return (p.stories * STORY_PX + 14) / TILE;
}

/** Tiles the facade rises above the footprint's north edge. */
export function overhangTiles(p: BuildingPreset): number {
  return p.tall ? Math.max(0, visualHeightTiles(p) - 2.2) : 0;
}

/** Full visual bounds in town tiles (footprint + upward overhang). */
export function buildingVisualBounds(b: Building) {
  const p = buildingPreset(b);
  const over = overhangTiles(p);
  return { x: b.x, y: b.y - over, w: b.w, h: b.h + over, overhang: over, preset: p };
}

/** Deterministic per-building hash so windows/plants never flicker. */
export const buildingHash = (id: string) =>
  [...id].reduce((n, c, i) => n + c.charCodeAt(0) * (i + 1), 0);

/** Night-light anchor points (world px) for a building's lit windows/sign. */
export function nightLightAnchors(b: Building): Point[] {
  const p = buildingPreset(b);
  const x = b.x * TILE, w = b.w * TILE, fy = (b.y + b.h) * TILE;
  const anchors: Point[] = [{ x: x + w / 2, y: fy - 30 }];
  const cols = Math.max(2, Math.floor(w / 26));
  for (let s = 0; s < p.stories; s++)
    for (let c = 0; c < cols; c++)
      if ((buildingHash(b.id) + s * 7 + c * 3) % 5 < 3)
        anchors.push({ x: x + (c + .5) * w / cols, y: fy - 34 - s * STORY_PX });
  return anchors;
}

type G = Phaser.GameObjects.Graphics;
const rect = (g: G, color: number, x: number, y: number, w: number, h: number, a = 1) => {
  g.fillStyle(color, a); g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};

/** One facade window: frame, glass (some warm-lit), sill, optional curtain. */
function drawWindow(g: G, x: number, y: number, lit: boolean, curtain: boolean, trim: number) {
  rect(g, 0x3a3f45, x - 1, y - 1, 13, 15);
  rect(g, lit ? 0xffd98a : 0x7fa8b8, x, y, 11, 13);
  if (curtain) { rect(g, 0xf3e6d8, x, y, 4, 13); rect(g, 0xe8d5c0, x + 7, y, 4, 13); }
  else { rect(g, 0xffffff, x + 2, y + 1, 2, 6, .55); }
  g.lineStyle(1, 0x3a3f45, .8); g.lineBetween(x + 5.5, y, x + 5.5, y + 13);
  rect(g, trim, x - 2, y + 14, 15, 2);
}

/** Balcony slab + iron railing + potted plant in front of a window. */
function drawBalcony(g: G, cx: number, y: number, p: BuildingPreset, plant: boolean) {
  rect(g, p.wallShade, cx - 13, y + 15, 26, 3);
  g.lineStyle(1, 0x2f353b, .95);
  g.lineBetween(cx - 13, y + 6, cx + 13, y + 6);
  for (let rx = cx - 12; rx <= cx + 12; rx += 4) g.lineBetween(rx, y + 6, rx, y + 15);
  if (plant) {
    rect(g, 0xa85f3d, cx + 6, y + 10, 6, 5);
    rect(g, 0x3e7f4e, cx + 4, y + 4, 10, 6);
    rect(g, 0x63a355, cx + 6, y + 1, 5, 4);
  }
}

/** Striped shop awning with scalloped edge. */
function drawAwning(g: G, x: number, y: number, w: number, a: number, bcol: number) {
  for (let n = 0; n < w; n += 8) rect(g, (n / 8) % 2 ? a : bcol, x + n, y, Math.min(8, w - n), 7);
  for (let n = 0; n < w; n += 8) { g.fillStyle((n / 8) % 2 ? a : bcol); g.fillCircle(x + n + 4, y + 7, 4); }
  rect(g, 0x000000, x, y + 9, w, 2, .18);
}

/** Window/balcony rows for stories [from, to) counting up from the street. */
function drawStories(g: G, b: Building, p: BuildingPreset, from: number, to: number) {
  const x = b.x * TILE, w = b.w * TILE, fy = (b.y + b.h) * TILE;
  const hash = buildingHash(b.id);
  const glassTower = p.style === 'tower' || p.style === 'showroom' || p.style === 'multiplex';
  for (let s = from; s < to; s++) {
    const top = fy - 30 - (s + 1) * STORY_PX;
    // Floor slab line + side shading give the facade its vertical rhythm.
    rect(g, p.wallShade, x, top + STORY_PX - 2, w, 2, .8);
    rect(g, 0x000000, x + w - 5, top, 5, STORY_PX, .14);
    rect(g, 0xffffff, x, top, 3, STORY_PX, .18);
    if (glassTower) {
      rect(g, s % 2 ? 0x5f96b4 : 0x6fa8c4, x + 4, top + 3, w - 8, STORY_PX - 7);
      for (let mx = x + 4; mx < x + w - 4; mx += 14) rect(g, 0x2c4a5e, mx, top + 3, 2, STORY_PX - 7);
      for (let n = 0; n < 4; n++)
        if ((hash + s * 5 + n * 3) % 4 === 0)
          rect(g, 0xffe9b8, x + 8 + ((hash + n * 29 + s * 17) % Math.max(8, w - 24)), top + 5, 9, STORY_PX - 11, .9);
      rect(g, 0xffffff, x + 10 + (s % 3) * 18, top + 4, 3, STORY_PX - 9, .35);
      continue;
    }
    const cols = Math.max(2, Math.floor(w / 30));
    for (let c = 0; c < cols; c++) {
      const cx = x + (c + .5) * w / cols;
      if (p.style === 'apartment' && c === Math.floor(cols / 2)) {
        // Vertical glass stairwell strip down the middle of the block.
        rect(g, 0x87b5c4, cx - 6, top + 2, 12, STORY_PX - 4);
        rect(g, 0xdff2f8, cx - 4, top + 3, 3, STORY_PX - 6, .7);
        continue;
      }
      const lit = (hash + s * 7 + c * 3) % 5 < 3;
      drawWindow(g, cx - 5, top + 4, lit, (hash + c + s) % 3 === 0, p.trim);
      if (p.style === 'apartment' && s > 0) drawBalcony(g, cx, top + 4, p, (hash + c * 2 + s) % 3 !== 0);
      if (p.style === 'house' && s === 1 && c % 2 === 0) {
        // Flower box under upper house windows.
        rect(g, 0x8a5a3b, cx - 8, top + 19, 16, 3);
        for (let f = 0; f < 4; f++) rect(g, [0xe91e63, 0xffb300, 0xf3a49b][f % 3], cx - 7 + f * 4, top + 17, 3, 3);
      }
    }
    if (p.style === 'apartment' && s > 0 && s % 2 === 1) {
      // AC outdoor unit bolted to the facade.
      const ax = x + 8 + (hash + s * 13) % Math.max(10, w - 30);
      rect(g, 0xd8dde2, ax, top + 12, 12, 9);
      g.lineStyle(1, 0x8a929c); g.strokeCircle(ax + 6, top + 16, 3);
    }
  }
}

/** Roofline per style: terrace+tanks, khaprel slope, shikhara, dome, marquee… */
function drawRoof(g: G, b: Building, p: BuildingPreset) {
  const x = b.x * TILE, w = b.w * TILE, fy = (b.y + b.h) * TILE;
  const top = fy - 30 - p.stories * STORY_PX;
  const hash = buildingHash(b.id);
  switch (p.style) {
    case 'mandir': {
      // Tiered carved shikhara + golden kalash + saffron dhwaja.
      for (let t = 0; t < 5; t++) {
        const tw = w * (.62 - t * .11), ty = top + 6 - t * 11;
        rect(g, t % 2 ? 0xe8a54d : 0xf2bc6e, x + w / 2 - tw / 2, ty - 11, tw, 11);
        rect(g, 0xb45309, x + w / 2 - tw / 2, ty - 2, tw, 2);
      }
      g.fillStyle(0xf59e0b); g.fillTriangle(x + w / 2 - 9, top - 49, x + w / 2 + 9, top - 49, x + w / 2, top - 64);
      rect(g, 0xfacc15, x + w / 2 - 2, top - 70, 4, 7);
      g.fillStyle(0xfacc15); g.fillCircle(x + w / 2, top - 72, 3.5);
      g.lineStyle(1.5, 0x8a5a1e); g.lineBetween(x + w / 2, top - 72, x + w / 2, top - 86);
      g.fillStyle(0xf97316); g.fillTriangle(x + w / 2, top - 86, x + w / 2 + 15, top - 82, x + w / 2, top - 78);
      break;
    }
    case 'masjid': {
      // Central onion dome + twin minarets with crescent finials.
      for (const mx of [x + 7, x + w - 7]) {
        rect(g, 0xf2f7f2, mx - 4, top - 44, 8, 52);
        rect(g, 0x059669, mx - 6, top - 30, 12, 4);
        g.fillStyle(0x047857); g.fillTriangle(mx - 6, top - 44, mx + 6, top - 44, mx, top - 58);
        g.fillStyle(0xfacc15); g.fillCircle(mx, top - 60, 2.5);
      }
      g.fillStyle(0x10b981); g.fillEllipse(x + w / 2, top + 2, w * .56, 44);
      g.fillStyle(0x34c48d); g.fillEllipse(x + w / 2 - w * .1, top - 4, w * .3, 30);
      g.fillStyle(0x047857); g.fillTriangle(x + w / 2 - 7, top - 18, x + w / 2 + 7, top - 18, x + w / 2, top - 34);
      rect(g, 0xfacc15, x + w / 2 - 1, top - 42, 2, 9);
      g.lineStyle(2, 0xfacc15); g.beginPath(); g.arc(x + w / 2, top - 45, 4, .6, 5.4); g.strokePath();
      break;
    }
    case 'house': case 'mansion': {
      // Sloped khaprel tile roof (flat bordered terrace for a few houses).
      if (hash % 3 === 2 && p.style === 'house') {
        rect(g, p.roof, x - 3, top - 4, w + 6, 8);
        rect(g, p.trim, x - 3, top - 4, w + 6, 2);
        rect(g, 0x2b2f36, x + w - 26, top - 16, 13, 12); // Sintex tank
        rect(g, 0x454b54, x + w - 27, top - 18, 15, 3);
      } else {
        g.fillStyle(p.roof);
        g.fillTriangle(x - 5, top + 4, x + w + 5, top + 4, x + w / 2, top - 20);
        g.fillStyle(0x000000, .16);
        g.fillTriangle(x + w / 2, top - 20, x + w + 5, top + 4, x + w / 2, top + 4);
        for (let ry = 0; ry < 4; ry++) {
          const rw = w * (1 - ry * .22);
          g.lineStyle(1, 0x000000, .18);
          g.lineBetween(x + w / 2 - rw / 2, top - ry * 6, x + w / 2 + rw / 2, top - ry * 6);
        }
        rect(g, p.trim, x + w / 2 - 14, top - 22, 28, 3);
      }
      break;
    }
    case 'multiplex': {
      rect(g, 0x14141f, x - 3, top - 8, w + 6, 12);
      for (let n = 0; n < w; n += 12) { g.fillStyle(n % 24 ? 0xf59e0b : 0xec4899); g.fillCircle(x + 6 + n, top - 2, 2.4); }
      break;
    }
    case 'school': {
      rect(g, p.roof, x - 3, top - 5, w + 6, 9);
      // Central clock / bell gable.
      rect(g, p.wall, x + w / 2 - 13, top - 26, 26, 22);
      g.fillStyle(p.roof); g.fillTriangle(x + w / 2 - 16, top - 26, x + w / 2 + 16, top - 26, x + w / 2, top - 38);
      g.fillStyle(0xfffaf0); g.fillCircle(x + w / 2, top - 15, 7);
      g.lineStyle(1.5, 0x334155); g.lineBetween(x + w / 2, top - 15, x + w / 2, top - 20);
      g.lineBetween(x + w / 2, top - 15, x + w / 2 + 4, top - 13);
      break;
    }
    case 'college': case 'civic': case 'bank': {
      rect(g, p.roof, x - 3, top - 5, w + 6, 9);
      g.fillStyle(p.roof); g.fillTriangle(x + w * .3, top - 5, x + w * .7, top - 5, x + w / 2, top - 20);
      g.fillStyle(p.accent); g.fillCircle(x + w / 2, top - 11, 4.5);
      break;
    }
    case 'hospital': {
      rect(g, p.roof, x - 3, top - 5, w + 6, 9);
      // Bold red cross on the roof + facade.
      rect(g, 0xffffff, x + w / 2 - 11, top - 26, 22, 22);
      rect(g, 0xdc2626, x + w / 2 - 3, top - 23, 6, 16);
      rect(g, 0xdc2626, x + w / 2 - 8, top - 18, 16, 6);
      break;
    }
    case 'garden': break; // open-air courtyard, no roof
    default: {
      // Flat concrete terrace: parapet, Sintex tanks, AC units.
      rect(g, p.roof, x - 3, top - 5, w + 6, 9);
      rect(g, p.trim, x - 3, top - 5, w + 6, 2);
      const tanks = p.style === 'apartment' ? 3 : 2;
      for (let t = 0; t < tanks; t++) {
        const tx = x + 10 + t * (w - 34) / Math.max(1, tanks - 1 || 1);
        rect(g, t % 2 ? 0x1e4a8a : 0x2b2f36, tx, top - 18, 14, 13);
        rect(g, 0x454b54, tx - 1, top - 20, 16, 3);
        rect(g, 0xffffff, tx + 3, top - 15, 3, 8, .25);
      }
      rect(g, 0xd8dde2, x + w - 24, top - 14, 13, 9);
      g.lineStyle(1, 0x8a929c); g.strokeCircle(x + w - 17, top - 9, 3.4);
    }
  }
}

export interface ExteriorHooks {
  windowLights: Point[];
  accentLights: { x: number; y: number; width: number; color: number }[];
  overview: boolean;
}

/**
 * Ground / wall / entrance layer — baked into StaticLayers below actors.
 * Draws plot, shadow, full facade for low buildings, and only the street
 * floor for tall ones (upper stories live on the overhang layer).
 */
export function drawBuildingGround(g: G, d: G, b: Building, hooks: ExteriorHooks): BuildingPreset {
  const p = buildingPreset(b);
  const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE, h = b.h * TILE, fy = y + h;
  const hash = buildingHash(b.id);
  // Plot apron + soft shadow (footprint itself untouched).
  rect(g, 0xddc395, x - 7, y - 5, w + 14, h + 20);
  rect(g, 0x293f3c, x + 8, fy - 26, w + 3, 34, .22);
  if (p.style === 'garden') { drawGardenFront(g, d, b, p); return p; }
  // Facade body: from roofline (low) or street floor (tall) down to fy.
  const facadeTop = p.tall ? fy - 30 - STORY_PX : fy - 30 - p.stories * STORY_PX;
  rect(g, p.wall, x, facadeTop, w, fy - facadeTop);
  rect(g, p.wallShade, x, fy - 6, w, 6);
  // Brick / stone coursing on masonry styles.
  if (['school', 'firestation', 'pub', 'market', 'mandir'].includes(p.style)) {
    g.lineStyle(1, 0x000000, .1);
    for (let ry = facadeTop + 6; ry < fy - 8; ry += 7) g.lineBetween(x + 2, ry, x + w - 2, ry);
  }
  drawStories(g, b, p, 0, p.tall ? 1 : p.stories);
  if (!p.tall) drawRoof(g, b, p);
  // Sign band above the street floor.
  const signY = fy - 30;
  rect(d, p.accent, x + 4, signY, w - 8, 13);
  rect(d, 0xffffff, x + 4, signY, w - 8, 2, .35);
  rect(d, 0x000000, x + 4, signY + 11, w - 8, 2, .25);
  // Entrance: door at the real doorway, steps, porch/lobby dressing.
  const dx = b.door.x * TILE;
  rect(g, 0xc8bda2, dx - 13, fy, 26, Math.max(8, b.door.y * TILE - fy + 8));
  rect(d, 0x2f3a3a, dx - 9, fy - 17, 18, 17);
  const doorColor = p.style === 'house' || p.style === 'mansion'
    ? [0x725043, 0x477675, 0x66618a, 0x9b733e][hash % 4] : p.accent;
  rect(d, doorColor, dx - 7, fy - 15, 14, 15);
  rect(d, 0xffffff, dx - 5, fy - 13, 4, 8, .3);
  rect(d, 0xf2d38a, dx + 3, fy - 8, 2, 2);
  rect(d, 0xe8dcc0, dx - 12, fy, 24, 3);
  drawStyleFront(d, b, p, hooks);
  // Night anchors: lit windows + glowing sign.
  for (const a of nightLightAnchors(b)) hooks.windowLights.push(a);
  hooks.accentLights.push({ x: x + w / 2, y: signY + 6, width: w - 10, color: p.night });
  return p;
}

/** Upper stories + roofline for tall buildings (depth-sorted, fades). */
export function drawBuildingOverhang(g: G, b: Building): BuildingPreset {
  const p = buildingPreset(b);
  if (!p.tall) return p;
  const x = b.x * TILE, w = b.w * TILE, fy = (b.y + b.h) * TILE;
  const top = fy - 30 - p.stories * STORY_PX;
  rect(g, p.wall, x, top, w, fy - 30 - STORY_PX - top + 2);
  drawStories(g, b, p, 1, p.stories);
  drawRoof(g, b, p);
  if (p.style === 'tower') {
    // Glowing rooftop sign letters band.
    rect(g, 0x14324a, x + w * .18, top - 16, w * .64, 11);
    for (let n = 0; n < 9; n++) rect(g, 0x9fe8ff, x + w * .22 + n * w * .062, top - 13, 4, 5);
  }
  if (p.style === 'police' || p.style === 'firestation') {
    // Roof beacon bar (red/blue) — night accent anchor covers the glow.
    rect(g, 0xdc2626, x + w / 2 - 12, top - 12, 11, 6);
    rect(g, 0x2563eb, x + w / 2 + 1, top - 12, 11, 6);
    rect(g, 0x2f353b, x + w / 2 - 13, top - 6, 26, 2);
  }
  return p;
}

/** Rajwada open-air garden front: arcade arches, balustrade, gate. */
function drawGardenFront(g: G, d: G, b: Building, p: BuildingPreset) {
  const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE, h = b.h * TILE;
  rect(g, 0x8fbc67, x, y, w, h);
  rect(g, 0xd9c491, x + 8, y + h - 26, w - 16, 18);
  for (let a = 0; a < 7; a++) {
    const ax = x + (a + .5) * w / 7;
    rect(d, 0x693c32, ax - 8, y + h - 52, 16, 26);
    g.fillStyle(0xf0c180); g.fillEllipse(ax, y + h - 52, 18, 10);
    rect(d, 0xf0c180, ax - 10, y + h - 28, 20, 3);
  }
  rect(d, p.accent, x + 4, y + h - 16, w - 8, 12);
}

/** Style-specific street-front dressing: awnings, bays, props, emblems. */
function drawStyleFront(d: G, b: Building, p: BuildingPreset, hooks: ExteriorHooks) {
  const x = b.x * TILE, w = b.w * TILE, fy = (b.y + b.h) * TILE, dx = b.door.x * TILE;
  const hash = buildingHash(b.id);
  switch (p.style) {
    case 'apartment': {
      // Lobby canopy + nameplate + hedge planters.
      rect(d, p.accent, dx - 20, fy - 24, 40, 5);
      rect(d, p.trim, dx - 20, fy - 20, 40, 2);
      rect(d, 0x2f4a3a, x + 4, fy - 4, w - 8, 4);
      for (let n = 0; n < 5; n++) rect(d, 0x4e8547, x + 8 + n * (w - 20) / 4, fy - 8, 9, 5);
      break;
    }
    case 'house': case 'mansion': {
      // Pillared verandah porch + compound hedge + doorstep pots.
      for (const cx of [dx - 24, dx + 20]) { rect(d, p.trim, cx, fy - 26, 5, 26); rect(d, p.wallShade, cx, fy - 26, 2, 26); }
      rect(d, p.roof, dx - 30, fy - 31, 62, 6);
      rect(d, p.trim, dx - 30, fy - 26, 62, 2);
      rect(d, 0x2f5d3a, x - 4, fy + 2, w + 8, 5);
      rect(d, 0x47824f, x - 4, fy + 2, w + 8, 2);
      for (const px of [dx - 18, dx + 14]) {
        rect(d, 0xad5941, px, fy - 5, 7, 6);
        rect(d, 0x3e7f4e, px - 2, fy - 11, 11, 6);
      }
      if (p.style === 'mansion') {
        // Security cabin + tricolour crest by the gate.
        rect(d, 0xf1e3c2, x + w - 24, fy + 6, 18, 16);
        rect(d, 0x7c2d3e, x + w - 26, fy + 2, 22, 5);
        rect(d, 0x87b5c4, x + w - 20, fy + 10, 10, 7);
        rect(d, 0xf59e0b, dx - 9, fy - 44, 18, 3);
        rect(d, 0xffffff, dx - 9, fy - 41, 18, 3);
        rect(d, 0x138808, dx - 9, fy - 38, 18, 3);
      }
      break;
    }
    case 'restaurant': {
      drawAwning(d, x + 6, fy - 44, w - 12, 0xb85c38, 0xfff1de);
      // Glowing dining glass + patio umbrella tables + menu board.
      rect(d, 0xffd98a, x + 10, fy - 34, w - 20, 16, .9);
      for (let mx = x + 10; mx < x + w - 10; mx += 18) rect(d, 0x6b4a33, mx, fy - 34, 2, 16);
      for (const tx of [x + 18, x + w - 30]) {
        rect(d, 0x8a5a3b, tx, fy + 8, 14, 3);
        d.fillStyle(0xc0392b); d.fillTriangle(tx - 4, fy + 6, tx + 18, fy + 6, tx + 7, fy - 6);
        rect(d, 0x5d3d27, tx + 6, fy + 2, 2, 8);
      }
      rect(d, 0x294b43, x + w - 22, fy + 2, 12, 15);
      rect(d, 0xe8db9c, x + w - 20, fy + 5, 8, 2); rect(d, 0xe8db9c, x + w - 20, fy + 9, 6, 2);
      break;
    }
    case 'market': {
      // Open-front arcade: striped stall canopies + hanging bulbs + counters.
      for (let s = 0; s < 3; s++) {
        const sx = x + 6 + s * (w - 12) / 3, sw = (w - 12) / 3 - 4;
        drawAwning(d, sx, fy - 42, sw, [0xc0392b, 0xe67e22, 0x2e7d6e][s], 0xfff3d6);
        rect(d, 0x8a5a3b, sx, fy - 14, sw, 12);
        for (let n = 0; n < 4; n++) rect(d, [0xf4cb61, 0xe3894c, 0xba68c8, 0x8baf5d][n], sx + 3 + n * sw / 4, fy - 20, 6, 6);
      }
      d.lineStyle(1, 0x634f40); d.lineBetween(x + 4, fy - 48, x + w - 4, fy - 44);
      for (let n = 0; n < 8; n++) { d.fillStyle(0xffd98a); d.fillCircle(x + 10 + n * (w - 20) / 7, fy - 46 + Math.sin(n) * 2, 2.2); }
      break;
    }
    case 'mandir': {
      // Pillared mandap steps, brass bell, diyas.
      for (const cx of [dx - 26, dx - 10, dx + 6, dx + 22]) rect(d, 0xe8cfa0, cx, fy - 30, 5, 30);
      rect(d, 0xd97706, dx - 32, fy - 36, 68, 6);
      rect(d, 0xe8dcc0, dx - 16, fy, 32, 3); rect(d, 0xd8c9a3, dx - 20, fy + 3, 40, 3);
      d.fillStyle(0xd4af37); d.fillEllipse(dx + 16, fy - 22, 8, 10);
      for (let n = 0; n < 5; n++) { d.fillStyle(0xffb84d); d.fillCircle(x + 12 + n * (w - 24) / 4, fy + 6, 2.4); }
      break;
    }
    case 'masjid': {
      // Scalloped archways + courtyard lanterns.
      for (let a = 0; a < 4; a++) {
        const ax = x + (a + .5) * w / 4;
        rect(d, 0x0f5132, ax - 8, fy - 26, 16, 26);
        d.fillStyle(0x0f5132); d.fillEllipse(ax, fy - 26, 16, 12);
        rect(d, 0xf2f7f2, ax - 9, fy - 28, 2, 28); rect(d, 0xf2f7f2, ax + 7, fy - 28, 2, 28);
      }
      for (const lx of [x + 10, x + w - 14]) {
        rect(d, 0x2f353b, lx, fy - 20, 3, 22);
        rect(d, 0xffd98a, lx - 2, fy - 26, 7, 7);
      }
      break;
    }
    case 'hospital': {
      // Glass ER doors + covered ambulance bay canopy + facade cross.
      rect(d, 0x9fd8d2, dx - 16, fy - 16, 32, 16);
      rect(d, 0x2e7d74, dx - 20, fy - 22, 40, 5);
      rect(d, 0xffffff, x + 10, fy - 52, 16, 16);
      rect(d, 0xdc2626, x + 16, fy - 50, 4, 12); rect(d, 0xdc2626, x + 12, fy - 46, 12, 4);
      break;
    }
    case 'police': {
      // Shield crest + arched entry + patrol bay markings.
      d.fillStyle(0x1d4ed8); d.fillTriangle(dx - 8, fy - 52, dx + 8, fy - 52, dx, fy - 38);
      rect(d, 0xfacc15, dx - 2, fy - 50, 4, 7);
      d.lineStyle(1.5, 0xf8f4e8, .8); d.strokeRect(x + 6, fy + 6, 30, 12);
      d.strokeRect(x + w - 36, fy + 6, 30, 12);
      break;
    }
    case 'firestation': {
      // Two tall red roll-up truck bays + hose tower.
      for (const bx of [x + 10, x + w / 2 + 4]) {
        rect(d, 0xb03a2e, bx, fy - 34, w / 2 - 16, 34);
        for (let ry = fy - 30; ry < fy - 2; ry += 5) rect(d, 0x8e2f24, bx + 2, ry, w / 2 - 20, 2);
        rect(d, 0xf8f4e8, bx + 4, fy - 32, w / 2 - 24, 3, .7);
      }
      rect(d, 0xcf9e7e, x + w - 16, fy - 62, 12, 62);
      rect(d, 0xb03a2e, x + w - 18, fy - 66, 16, 5);
      break;
    }
    case 'civic': case 'aid': {
      for (let cx = x + 10; cx < x + w - 8; cx += 26) { rect(d, p.trim, cx, fy - 28, 6, 28); rect(d, p.wallShade, cx, fy - 28, 2, 28); }
      if (p.style === 'civic') {
        rect(d, 0xf59e0b, x + 6, fy - 46, w - 12, 4);
        rect(d, 0xffffff, x + 6, fy - 42, w - 12, 4);
        rect(d, 0x138808, x + 6, fy - 38, w - 12, 4);
        d.fillStyle(0x1d4ed8); d.fillCircle(x + w / 2, fy - 40, 3.5);
      } else {
        rect(d, 0xfff6e8, x + w - 30, fy - 24, 20, 16); // noticeboard
        for (let n = 0; n < 3; n++) rect(d, [0xf4cb61, 0xa8d4ff, 0xf3a49b][n], x + w - 27 + n * 6, fy - 21, 5, 7);
      }
      break;
    }
    case 'school': case 'college': {
      for (let cx = x + 12; cx < x + w - 8; cx += 30) { rect(d, p.trim, cx, fy - 30, 6, 30); rect(d, p.wallShade, cx, fy - 30, 2, 30); }
      rect(d, 0xe8dcc0, dx - 22, fy, 44, 3); rect(d, 0xd8c9a3, dx - 26, fy + 3, 52, 3);
      // Courtyard flagpole with tricolour.
      const fx = x + 16;
      rect(d, 0x374151, fx, fy - 52, 2, 54);
      rect(d, 0xf59e0b, fx + 2, fy - 52, 18, 4); rect(d, 0xffffff, fx + 2, fy - 48, 18, 4);
      rect(d, 0x138808, fx + 2, fy - 44, 18, 4);
      if (p.style === 'college') rect(d, p.accent, x + w - 52, fy - 44, 40, 9);
      break;
    }
    case 'multiplex': {
      // Illuminated marquee canopy + poster lightboxes + red carpet.
      rect(d, 0x1e1e30, x + 6, fy - 46, w - 12, 14);
      for (let n = 0; n < w - 12; n += 11) { d.fillStyle(n % 22 ? 0xf59e0b : 0xec4899); d.fillCircle(x + 12 + n, fy - 34, 2.2); }
      for (let s = 0; s < 4; s++) {
        const px = x + 12 + s * (w - 24) / 4;
        rect(d, 0xffe9b8, px, fy - 28, 20, 24);
        rect(d, [0xc0392b, 0x2d6a9e, 0x7c3aed, 0x0f766e][s], px + 2, fy - 26, 16, 15);
        rect(d, 0xffffff, px + 4, fy - 9, 12, 2, .8);
      }
      rect(d, 0xb91c1c, dx - 14, fy, 28, 14);
      break;
    }
    case 'tower': case 'showroom': {
      // Glass lobby / showroom front with vehicles silhouetted inside.
      rect(d, 0x9fd0e2, x + 8, fy - 26, w - 16, 26);
      for (let mx = x + 8; mx < x + w - 8; mx += 20) rect(d, 0x2c4a5e, mx, fy - 26, 2, 26);
      if (p.style === 'showroom') {
        for (const vx of [x + 22, x + w - 52]) {
          rect(d, 0x334155, vx, fy - 12, 30, 8);
          rect(d, 0x64748b, vx + 6, fy - 17, 16, 6);
          d.fillStyle(0x14181d); d.fillCircle(vx + 7, fy - 3, 4); d.fillCircle(vx + 23, fy - 3, 4);
        }
      }
      break;
    }
    case 'bank': {
      for (let cx = x + 12; cx < x + w - 8; cx += 30) { rect(d, p.trim, cx, fy - 30, 7, 30); rect(d, p.wallShade, cx, fy - 30, 2, 30); }
      // Gold rupee emblem + glowing 24/7 ATM alcove.
      d.fillStyle(0xd4af37); d.fillCircle(x + w / 2, fy - 44, 8);
      rect(d, 0x7a5a10, x + w / 2 - 3, fy - 48, 6, 2); rect(d, 0x7a5a10, x + w / 2 - 3, fy - 44, 5, 2);
      rect(d, 0x14532d, x + w - 30, fy - 26, 22, 26);
      rect(d, 0xa8f0c8, x + w - 26, fy - 22, 14, 10);
      rect(d, 0xffffff, x + w - 24, fy - 9, 10, 2);
      break;
    }
    case 'kirana': {
      drawAwning(d, x + 6, fy - 42, w - 12, 0x2e7d32, 0xfff3d6);
      for (let n = 0; n < 4; n++) { // produce crates
        const cx = x + 10 + n * 20;
        rect(d, 0x8a5a3b, cx, fy - 8, 16, 8);
        for (let f = 0; f < 3; f++) rect(d, [0xe67e22, 0xc0392b, 0x63a355][(n + f) % 3], cx + 2 + f * 5, fy - 12, 4, 4);
      }
      break;
    }
    case 'pharmacy': {
      rect(d, 0xffffff, dx - 9, fy - 52, 18, 18);
      rect(d, 0x16a34a, dx - 3, fy - 50, 6, 14); rect(d, 0x16a34a, dx - 7, fy - 46, 14, 6);
      rect(d, 0xc8ecd8, x + 10, fy - 30, w - 20, 14, .85); // glass shelves
      for (let n = 0; n < 6; n++) rect(d, [0xffffff, 0xa8d4ff, 0xf3a49b][n % 3], x + 14 + n * (w - 28) / 6, fy - 26, 5, 8);
      break;
    }
    case 'tailor': {
      drawAwning(d, x + 6, fy - 42, w - 12, 0xc2185b, 0xfff0f6);
      for (let n = 0; n < 5; n++) // colourful fabric rolls
        rect(d, [0xe91e63, 0x7c3aed, 0x0ea5e9, 0xf59e0b, 0x2e7d6e][n], x + 12 + n * 13, fy - 24, 8, 22);
      break;
    }
    case 'arms': {
      // Reinforced steel shutter + target crest.
      rect(d, 0x5a6570, x + 12, fy - 30, w - 24, 30);
      for (let ry = fy - 26; ry < fy - 2; ry += 5) rect(d, 0x454f59, x + 14, ry, w - 28, 2);
      d.fillStyle(0xffffff); d.fillCircle(dx, fy - 46, 8);
      d.fillStyle(0xb91c1c); d.fillCircle(dx, fy - 46, 5.5);
      d.fillStyle(0xffffff); d.fillCircle(dx, fy - 46, 2.5);
      break;
    }
    case 'nightclub': {
      // Magenta/cyan neon frame + velvet rope entrance.
      d.lineStyle(2, 0xd946ef, .95); d.strokeRoundedRect(x + 6, fy - 50, w - 12, 20, 4);
      d.lineStyle(1.5, 0x22d3ee, .9); d.strokeRoundedRect(x + 10, fy - 46, w - 20, 12, 3);
      for (const rx of [dx - 22, dx + 20]) { rect(d, 0xd4af37, rx, fy - 12, 3, 14); d.fillStyle(0xd4af37); d.fillCircle(rx + 1, fy - 13, 3); }
      d.lineStyle(2.5, 0x8e1e3f); d.lineBetween(dx - 20, fy - 10, dx, fy - 5); d.lineBetween(dx, fy - 5, dx + 21, fy - 10);
      break;
    }
    case 'pub': case 'bar': {
      // Barrels + amber lanterns (+ brick front for the taproom).
      for (const bx of [x + 10, x + w - 24]) {
        rect(d, 0x8a5a3b, bx, fy - 14, 13, 14);
        rect(d, 0x5d3d27, bx, fy - 10, 13, 2); rect(d, 0x5d3d27, bx, fy - 4, 13, 2);
      }
      for (const lx of [dx - 26, dx + 22]) { rect(d, 0x2f353b, lx, fy - 30, 2, 8); rect(d, 0xffbe6e, lx - 3, fy - 24, 8, 9); }
      if (p.style === 'pub') drawAwning(d, x + 8, fy - 44, w - 16, 0x4c3a28, 0xd9b98c);
      break;
    }
    case 'garage': {
      // Open service bays with tire stacks + tool cabinet.
      for (const bx of [x + 10, x + w / 2 + 4]) {
        rect(d, 0x2c343c, bx, fy - 32, w / 2 - 16, 32);
        rect(d, 0xe06a1e, bx, fy - 32, w / 2 - 16, 4);
        rect(d, 0x64748b, bx + 8, fy - 14, 26, 7);
        d.fillStyle(0x14181d); d.fillCircle(bx + 14, fy - 6, 4); d.fillCircle(bx + 28, fy - 6, 4);
      }
      for (let t = 0; t < 3; t++) { d.fillStyle(0x1c2126); d.fillEllipse(x + w - 16, fy - 4 - t * 7, 15, 7); }
      break;
    }
    case 'electric': case 'recycle': case 'depot': {
      // Utility yard: transformer coils / recycling bays / cones+barricades.
      if (p.style === 'electric') {
        for (let n = 0; n < 3; n++) {
          const tx = x + 16 + n * 26;
          rect(d, 0x5a6570, tx, fy - 26, 16, 26);
          for (let ry = fy - 22; ry < fy - 4; ry += 5) rect(d, 0xb87333, tx + 2, ry, 12, 2);
        }
        rect(d, 0xfacc15, dx - 4, fy - 46, 8, 12);
      } else if (p.style === 'recycle') {
        for (let n = 0; n < 3; n++) {
          const bx = x + 12 + n * (w - 24) / 3;
          rect(d, [0x2e7d32, 0x1565c0, 0xe67e22][n], bx, fy - 18, (w - 24) / 3 - 6, 18);
          rect(d, 0xffffff, bx + 6, fy - 13, 10, 3, .8);
        }
      } else {
        for (let n = 0; n < 4; n++) {
          const cx = x + 14 + n * (w - 28) / 3;
          d.fillStyle(0xe06a1e); d.fillTriangle(cx - 5, fy, cx + 5, fy, cx, fy - 13);
          rect(d, 0xffffff, cx - 3, fy - 7, 6, 3);
        }
        rect(d, 0xf8f4e8, x + 8, fy - 24, w - 16, 5);
        for (let n = 0; n < 5; n++) rect(d, 0xe06a1e, x + 12 + n * (w - 24) / 5, fy - 24, 8, 5);
      }
      break;
    }
    case 'petrol': break; // bespoke forecourt in scene.drawPetrolPump
    default: break;
  }
  void hash; void hooks;
}

/** Gritty shuttered-concrete surround for a gang street hatch. */
export function drawGangBaseSurround(g: G, cx: number, cy: number, color: number) {
  rect(g, 0x6a6d70, cx - 26, cy - 18, 52, 30, .9);
  for (let ry = cy - 14; ry < cy + 10; ry += 5) rect(g, 0x55585c, cx - 24, ry, 48, 2);
  rect(g, color, cx - 26, cy - 18, 52, 3, .8);
  rect(g, 0xffd98a, cx + 18, cy - 14, 5, 6); // alley light
}
