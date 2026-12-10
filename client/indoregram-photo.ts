/**
 * IndoreGram photo renderer (client only).
 *
 * The world state stores only a compact GramPhoto descriptor — never an
 * image. This module turns that descriptor into a 320x320 pixel-art photo,
 * drawn procedurally with rects on an offscreen 2D canvas (no external
 * assets, no emoji). Rendering is synchronous and cached (bounded LRU), so
 * the feed can hydrate many <img> tags without jank. actor-art's portrait
 * is async, so characters here are drawn from the actor's appearance
 * colours (skin / hair / color) instead — that is the contract.
 *
 * Hydration contract for the phone UI:
 *   <img data-gram-photo-json="<encodeURIComponent(JSON.stringify(photo))>">
 * then call hydrateGramPhotos(rootElement, state) after rendering the feed.
 * As a convenience, <img data-gram-photo="<postId>"> is also resolved
 * against state.indoreGram posts/stories (and a JSON value there works too).
 * src is only assigned when it actually changes.
 */
import type { Actor, GramFilter, GramPhoto, WorldState } from '../shared/types';
import { gramLocation, gramPhotoForActor, nearbyActorIds, normalizeGramFilter, sanitizeGramAiArt } from '../shared/indoregram';

const SIZE = 320;
const CACHE_MAX = 80;
const cache = new Map<string, string>();

type Ctx = CanvasRenderingContext2D;
type Rng = () => number;
type Bucket = 'morning' | 'afternoon' | 'evening' | 'night';
type Scene = 'rajwada' | 'food' | 'nightlife' | 'incident' | 'gang' | 'garage' | 'street';

/* ------------------------------------------------------------------ utils */

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Deterministic PRNG: same descriptor always renders the same photo. */
function makeRng(seed: string): Rng {
  let a = hashSeed(seed) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function hexColor(value: number | undefined, fallback: string): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return `#${(value & 0xffffff).toString(16).padStart(6, '0')}`;
}

function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = rgbOf(a); const [r2, g2, b2] = rgbOf(b);
  const k = clamp01(t);
  return `rgb(${Math.round(r1 + (r2 - r1) * k)},${Math.round(g1 + (g2 - g1) * k)},${Math.round(b1 + (b2 - b1) * k)})`;
}

function shade(hex: string, factor: number): string {
  const [r, g, b] = rgbOf(hex);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function alpha(hex: string, a: number): string {
  const [r, g, b] = rgbOf(hex);
  return `rgba(${r},${g},${b},${clamp01(a)})`;
}

/** Every shape in the photo is built from these axis-aligned rects. */
function rect(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

/** Stepped disc (sun, moon, glow, disco ball) made of horizontal rect rows. */
function disc(ctx: Ctx, cx: number, cy: number, r: number, color: string): void {
  const step = Math.max(2, Math.round(r / 8));
  for (let y = -r; y < r; y += step) {
    const half = Math.sqrt(Math.max(0, r * r - (y + step / 2) * (y + step / 2)));
    rect(ctx, cx - half, cy + y, half * 2, step, color);
  }
}

function ellipse(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, color: string): void {
  const step = Math.max(2, Math.round(ry / 5));
  for (let y = -ry; y < ry; y += step) {
    const t = (y + step / 2) / ry;
    const half = rx * Math.sqrt(Math.max(0, 1 - t * t));
    rect(ctx, cx - half, cy + y, half * 2, step, color);
  }
}

function glow(ctx: Ctx, cx: number, cy: number, r: number, hex: string): void {
  disc(ctx, cx, cy, r, alpha(hex, 0.10));
  disc(ctx, cx, cy, r * 0.62, alpha(hex, 0.14));
  disc(ctx, cx, cy, r * 0.34, alpha(hex, 0.20));
}

/** Diagonal run of small rects (rain, beams, strings, arms). */
function steppedLine(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, w: number, color: string): void {
  const steps = Math.max(1, Math.round(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) / 4));
  for (let i = 0; i <= steps; i++) {
    rect(ctx, x1 + ((x2 - x1) * i) / steps - w / 2, y1 + ((y2 - y1) * i) / steps - w / 2, w, w, color);
  }
}

function bucketOf(minutes: number): Bucket {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  if (m >= 300 && m < 660) return 'morning';
  if (m >= 660 && m < 1020) return 'afternoon';
  if (m >= 1020 && m < 1200) return 'evening';
  return 'night';
}

function weatherOf(state: WorldState): string {
  const kind = state.townLife?.weather?.kind;
  return typeof kind === 'string' && kind ? kind : 'sunny';
}

const LOCATION_NAMES: Record<string, string> = {
  rajwada: 'Rajwada Courtyard Garden', sarafa: 'Sarafa Bazaar', poha: 'Joshi Craft Market',
  cafe: 'Aangan Family Restaurant', bar: 'Sarafa Social', pub: 'Nagar Taproom',
  nightclub: 'Pulse Nightclub', police: 'Rajwada Police Station', garage: 'Patel Motors',
  petrol: 'Indore Petrol Pump', showroom: 'Nagar Auto & Bike Showroom',
  hospital: 'Indore Community Hospital', firestation: 'Nagar Fire Station',
  office: 'Narmada Tech', bank: 'Nagar Bank & ATM', grocer: 'Gupta Kirana',
  gunshop: 'Malwa Sporting Arms', pharmacy: 'Sehat Pharmacy', tailor: 'Rang Tailors',
  mandir: 'Shri Ganesh Mandir', masjid: 'Jama Masjid', community_aid: 'Community Aid Bhavan',
  election_bhavan: 'Election Bhavan', playerhome: 'Aangan Rental Apartments',
  gang_malwa: 'Malwa Hideout', gang_sarafa: 'Sarafa Hideout',
};

function locationLabel(photo: GramPhoto): string {
  const known = (photo.buildingId && LOCATION_NAMES[photo.buildingId])
    || LOCATION_NAMES[photo.zone];
  if (known) return known;
  if (!photo.zone || photo.zone === 'town') return photo.y < 40 ? 'Rajwada Courtyard Garden' : 'Sarafa Bazaar';
  const pretty = photo.zone.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  return pretty.length > 26 ? `${pretty.slice(0, 25)}…` : pretty;
}

function sceneOf(photo: GramPhoto): Scene {
  const place = photo.buildingId || photo.zone;
  if (photo.kind === 'gang' || /gang/.test(photo.zone)) return 'gang';
  if (photo.kind === 'nightlife' || ['bar', 'pub', 'nightclub'].includes(place)) return 'nightlife';
  if (photo.kind === 'incident' || ['police', 'firestation'].includes(place)) return 'incident';
  if (photo.kind === 'food' || ['sarafa', 'poha', 'cafe'].includes(place)) return 'food';
  if (['garage', 'showroom', 'petrol'].includes(place)) return 'garage';
  if (['rajwada', 'mandir', 'masjid'].includes(place)) return 'rajwada';
  return 'street';
}

/* --------------------------------------------------------------- backdrop */

const SKY: Record<Bucket, [string, string]> = {
  morning: ['#7db8dd', '#ffd9a0'],
  afternoon: ['#3f9fd8', '#c4eaf7'],
  evening: ['#38356b', '#ff9a5c'],
  night: ['#0a0f26', '#22335c'],
};

function drawSky(ctx: Ctx, bucket: Bucket, rng: Rng, horizon = 238): void {
  const [top, low] = SKY[bucket];
  const bands = 12;
  for (let i = 0; i < bands; i++) {
    rect(ctx, 0, (horizon * i) / bands, SIZE, horizon / bands + 1, mix(top, low, i / (bands - 1)));
  }
  if (bucket === 'night') {
    const starCount = 46 + Math.floor(rng() * 48);
    for (let i = 0; i < starCount; i++) {
      const s = rng() < 0.18 ? 3 : 2;
      rect(ctx, rng() * SIZE, rng() * 150, s, s, alpha('#ffffff', 0.35 + rng() * 0.6));
    }
    const moonX = 228 + rng() * 62; const moonY = 30 + rng() * 34;
    glow(ctx, moonX, moonY, 30, '#dbe7ff');
    disc(ctx, moonX, moonY, 15, '#eef3ff');
    disc(ctx, moonX - 7, moonY - 5, 13, mix(top, low, 0.25)); // crescent bite
  } else {
    const sun = bucket === 'morning' ? { x: 34 + rng() * 52, y: 104 + rng() * 42, r: 17 + rng() * 6, c: '#ffcf7d' }
      : bucket === 'evening' ? { x: 226 + rng() * 62, y: 126 + rng() * 42, r: 20 + rng() * 7, c: '#ff8f4d' }
        : { x: 228 + rng() * 62, y: 32 + rng() * 36, r: 16 + rng() * 6, c: '#fff3b0' };
    glow(ctx, sun.x, sun.y, sun.r * 2.1, sun.c);
    disc(ctx, sun.x, sun.y, sun.r, sun.c);
    disc(ctx, sun.x, sun.y, sun.r * 0.72, mix(sun.c, '#ffffff', 0.45));
    // Pixel clouds.
    const cloudCount = 2 + Math.floor(rng() * 5);
    for (let i = 0; i < cloudCount; i++) {
      const cx = 30 + rng() * 260; const cy = 26 + rng() * 74; const cw = 0.75 + rng() * 0.7;
      const c = alpha('#ffffff', bucket === 'evening' ? 0.35 : 0.75);
      rect(ctx, cx - 26 * cw, cy, 52 * cw, 8, c); rect(ctx, cx - 16 * cw, cy - 8, 34 * cw, 8, c); rect(ctx, cx - 6 * cw, cy - 14, 20 * cw, 7, c);
    }
  }
}

function drawGround(ctx: Ctx, bucket: Bucket, pavement: string, road = '#33383f'): void {
  rect(ctx, 0, 238, SIZE, 30, pavement);
  for (let x = 0; x < SIZE; x += 32) rect(ctx, x, 238, 2, 30, alpha('#000000', 0.14));
  rect(ctx, 0, 266, SIZE, 4, '#c9c2b4');
  rect(ctx, 0, 270, SIZE, SIZE - 270, road);
  for (let x = 8; x < SIZE; x += 44) rect(ctx, x, 293, 24, 4, alpha('#f5d76e', bucket === 'night' ? 0.55 : 0.85));
  if (bucket === 'night' || bucket === 'evening') rect(ctx, 0, 238, SIZE, SIZE - 238, alpha('#101a38', 0.28));
}

function streetlight(ctx: Ctx, x: number, bucket: Bucket): void {
  rect(ctx, x, 150, 5, 92, '#2b2f36');
  rect(ctx, x, 146, 22, 5, '#2b2f36');
  if (bucket === 'night' || bucket === 'evening') {
    glow(ctx, x + 20, 158, 34, '#ffd98a');
    rect(ctx, x + 15, 150, 10, 7, '#ffe9b0');
    ellipse(ctx, x + 20, 252, 34, 7, alpha('#ffd98a', 0.16));
  } else {
    rect(ctx, x + 15, 150, 10, 7, '#9aa3ad');
  }
}

function tree(ctx: Ctx, x: number, ground: number, rng: Rng, bucket: Bucket): void {
  rect(ctx, x - 3, ground - 34, 7, 34, '#5d4030');
  const greens = bucket === 'night' ? ['#173d28', '#1e5233', '#276b40'] : ['#2e7d46', '#3a9a58', '#57b96e'];
  for (let i = 0; i < 26; i++) {
    const s = 10 + rng() * 14;
    rect(ctx, x - 26 + rng() * 44, ground - 88 + rng() * 48, s, s * 0.8, greens[i % greens.length]);
  }
}

function windows(ctx: Ctx, x: number, y: number, cols: number, rows: number, rng: Rng, bucket: Bucket): void {
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const lit = (bucket === 'night' || bucket === 'evening') && rng() < 0.55;
    rect(ctx, x + c * 22, y + r * 26, 12, 16, lit ? '#ffd98a' : alpha('#1c2b3a', 0.75));
    rect(ctx, x + c * 22, y + r * 26, 12, 3, alpha('#ffffff', lit ? 0.35 : 0.18));
  }
}

function drawRajwada(ctx: Ctx, bucket: Bucket, rng: Rng): void {
  drawSky(ctx, bucket, rng);
  const stone = bucket === 'night' ? '#8a6a4a' : '#c99a63';
  const stoneDark = shade(stone, 0.72); const stoneLight = mix(stone, '#ffe6bd', 0.35);
  // Palace facade: two tiers, central dome, side chhatris.
  rect(ctx, 28, 118, 264, 122, stone);
  rect(ctx, 28, 118, 264, 10, stoneLight);
  rect(ctx, 62, 78, 196, 44, mix(stone, '#ffffff', 0.08));
  rect(ctx, 62, 78, 196, 8, stoneLight);
  for (let i = 0; i < 7; i++) { // stepped dome
    const w = 84 - i * 11;
    rect(ctx, 160 - w / 2, 72 - i * 8, w, 9, i % 2 ? stoneDark : stone);
  }
  rect(ctx, 157, 6, 6, 18, stoneDark);
  disc(ctx, 160, 8, 5, '#e8b64c');
  steppedLine(ctx, 160, 6, 188, 14, 3, '#e07b39'); // saffron flag
  rect(ctx, 160, 4, 26, 9, '#e07b39'); rect(ctx, 160, 4, 26, 3, '#f4a259');
  for (const cx of [48, 272]) { // chhatris
    rect(ctx, cx - 14, 92, 28, 28, stone);
    for (let i = 0; i < 4; i++) rect(ctx, cx - 16 + i * 4, 84 - i * 6, 32 - i * 8, 7, stoneDark);
    rect(ctx, cx - 7, 98, 14, 22, '#3a2a1c');
  }
  // Arched openings, two rows; warm light inside at dusk/night.
  const archGlow = bucket === 'night' || bucket === 'evening';
  for (let row = 0; row < 2; row++) {
    const y = row === 0 ? 92 : 150; const h = row === 0 ? 30 : 62; const n = row === 0 ? 6 : 7;
    for (let i = 0; i < n; i++) {
      const x = 44 + i * ((SIZE - 88) / (n - 1)) - 11;
      rect(ctx, x + 3, y - 6, 16, 7, stoneLight);
      rect(ctx, x, y, 22, h, archGlow && rng() < 0.8 ? '#5a3a1e' : '#3a2a1c');
      if (archGlow) rect(ctx, x + 4, y + 6, 14, h - 10, alpha('#ffb85c', 0.55));
      rect(ctx, x, y, 3, h, stoneDark); rect(ctx, x + 19, y, 3, h, stoneDark);
    }
  }
  rect(ctx, 28, 136, 264, 6, stoneDark);
  rect(ctx, 20, 232, 280, 10, stoneDark); // plinth steps
  // Chowk paving.
  rect(ctx, 0, 242, SIZE, SIZE - 242, bucket === 'night' ? '#4a4238' : '#b8a888');
  for (let y = 250; y < SIZE; y += 16) rect(ctx, 0, y, SIZE, 2, alpha('#000000', 0.16));
  for (let x = 0; x < SIZE; x += 40) rect(ctx, x + ((x / 40) % 2) * 12, 242, 2, SIZE - 242, alpha('#000000', 0.10));
  streetlight(ctx, 8, bucket); streetlight(ctx, 288, bucket);
  // Pigeons on the chowk.
  for (let i = 0; i < 7; i++) {
    const x = 24 + rng() * 270; const y = 248 + rng() * 22;
    rect(ctx, x, y, 8, 5, '#8b93a1'); rect(ctx, x + 6, y - 3, 4, 4, '#6d7684'); rect(ctx, x - 4, y + 1, 5, 3, '#767f8d');
  }
}

function stringLights(ctx: Ctx, y: number, rng: Rng, sag = 26): void {
  const bulbs = ['#ffd166', '#ff8fab', '#7bf1d3', '#ffb85c', '#cdb4ff'];
  for (let x = 0; x <= SIZE; x += 8) {
    const t = x / SIZE;
    const yy = y + Math.sin(t * Math.PI) * sag;
    rect(ctx, x, yy, 3, 3, alpha('#10131c', 0.8));
    if (x % 24 === 0) {
      const c = bulbs[Math.floor(rng() * bulbs.length)];
      glow(ctx, x + 2, yy + 8, 13, c);
      rect(ctx, x - 1, yy + 4, 6, 7, c);
    }
  }
}

function drawFoodStreet(ctx: Ctx, bucket: Bucket, rng: Rng): void {
  // Sarafa at its best is a night food street; keep it dusky even by day.
  drawSky(ctx, bucket === 'afternoon' || bucket === 'morning' ? 'evening' : bucket, rng, 210);
  rect(ctx, 0, 196, SIZE, 46, '#2c2333'); // shopfront wall behind stalls
  const awnings: [string, string][] = [['#d64545', '#f6e7d8'], ['#1f9d8f', '#f6e7d8'], ['#e8930c', '#7a2d12']];
  const awningShift = Math.floor(rng() * awnings.length);
  for (let s = 0; s < 3; s++) {
    const x = 8 + s * 106;
    // Glowing stall interior + counter.
    glow(ctx, x + 48, 196, 52, '#ffb85c');
    rect(ctx, x + 6, 168, 88, 66, '#4a2f1d');
    rect(ctx, x + 12, 176, 76, 34, '#ffdf9e');
    for (let i = 0; i < 6; i++) rect(ctx, x + 16 + i * 12, 188 + (i % 2) * 8, 8, 8, ['#e07b39', '#c0392b', '#f1c40f', '#27ae60'][i % 4]);
    rect(ctx, x + 2, 212, 96, 24, '#6b4226');
    rect(ctx, x + 2, 212, 96, 5, '#8a5a33');
    for (let i = 0; i < 5; i++) { // steel dabbas / plates on counter
      rect(ctx, x + 10 + i * 18, 200, 12, 12, '#cfd6dd'); rect(ctx, x + 10 + i * 18, 200, 12, 3, '#f2f5f8');
    }
    // Striped awning.
    const [a, b] = awnings[(s + awningShift) % awnings.length];
    for (let i = 0; i < 8; i++) rect(ctx, x - 2 + i * 13, 146 + (i % 2) * 2, 13, 22, i % 2 ? b : a);
    rect(ctx, x - 2, 166, 104, 5, shade(a, 0.7));
    // Sign board with letter-bars.
    rect(ctx, x + 14, 122, 72, 18, s === 1 ? '#123c3a' : '#3d1428');
    for (let i = 0; i < 6; i++) rect(ctx, x + 20 + i * 11, 128, 7, 6, ['#ffd166', '#ff8fab', '#7bf1d3'][s]);
    // Steam curls.
    for (let i = 0; i < 3; i++) {
      const sx = x + 26 + i * 24;
      steppedLine(ctx, sx, 196, sx - 5, 176, 3, alpha('#ffffff', 0.5));
      steppedLine(ctx, sx - 5, 176, sx + 3, 160, 3, alpha('#ffffff', 0.32));
    }
  }
  stringLights(ctx, 58, rng, 30);
  stringLights(ctx, 96, rng, 22);
  rect(ctx, 0, 236, SIZE, SIZE - 236, '#3a3340');
  for (let x = 0; x < SIZE; x += 36) rect(ctx, x, 236, 2, SIZE - 236, alpha('#000000', 0.2));
  for (let i = 0; i < 10; i++) ellipse(ctx, rng() * SIZE, 250 + rng() * 56, 16 + rng() * 22, 4, alpha('#ffb85c', 0.10));
}

function drawNightlife(ctx: Ctx, rng: Rng): void {
  rect(ctx, 0, 0, SIZE, SIZE, '#171126');
  for (let x = 0; x < SIZE; x += 40) rect(ctx, x, 0, 3, 238, alpha('#3d2b63', 0.8)); // wall panels
  // Neon sign frame.
  glow(ctx, 160, 58, 86, '#ff2e9a');
  rect(ctx, 66, 30, 188, 6, '#ff2e9a'); rect(ctx, 66, 82, 188, 6, '#ff2e9a');
  rect(ctx, 66, 30, 6, 58, '#ff2e9a'); rect(ctx, 248, 30, 6, 58, '#ff2e9a');
  for (let i = 0; i < 7; i++) rect(ctx, 88 + i * 22, 50, 14, 16, i % 2 ? '#22d3ee' : '#ff8fab');
  glow(ctx, 160, 58, 46, '#22d3ee');
  // Bottle shelves.
  for (const shelfY of [112, 142]) {
    rect(ctx, 24, shelfY + 22, 272, 5, '#4a3566');
    for (let i = 0; i < 14; i++) {
      const bx = 32 + i * 19; const bh = 16 + (i % 3) * 4;
      rect(ctx, bx, shelfY + 22 - bh, 9, bh, ['#1f9d8f', '#e8930c', '#c0392b', '#7c5cd6', '#d4b106'][i % 5]);
      rect(ctx, bx + 3, shelfY + 16 - bh, 3, 7, '#e8e2d0');
    }
  }
  // Disco ball + beams.
  steppedLine(ctx, 160, 0, 160, 96, 3, '#8b93a1');
  disc(ctx, 160, 112, 17, '#c9d4e8');
  for (let i = 0; i < 22; i++) rect(ctx, 146 + rng() * 28, 98 + rng() * 28, 4, 4, ['#ffffff', '#ff8fab', '#7bf1d3', '#ffd166'][i % 4]);
  steppedLine(ctx, 150, 120, 40, 250, 9, alpha('#ff2e9a', 0.13));
  steppedLine(ctx, 170, 120, 282, 250, 9, alpha('#22d3ee', 0.13));
  steppedLine(ctx, 160, 126, 160, 262, 11, alpha('#ffd166', 0.10));
  // Counter + stools.
  rect(ctx, 18, 196, 284, 16, '#5a3a63'); rect(ctx, 18, 196, 284, 5, '#c9a0dc');
  rect(ctx, 28, 212, 264, 34, '#2a1c3d');
  for (let i = 0; i < 5; i++) {
    const sx = 52 + i * 54;
    rect(ctx, sx - 13, 250, 26, 8, '#8e2f5c'); rect(ctx, sx - 3, 258, 6, 22, '#3a3f47');
    rect(ctx, sx + 8, 182, 6, 14, alpha('#ffd166', 0.9)); // glasses on counter
  }
  // Checker dance floor.
  for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) {
    rect(ctx, c * 40, 282 + r * 13, 40, 13, (r + c) % 2 ? '#241738' : '#37245c');
  }
}

function drawIncident(ctx: Ctx, bucket: Bucket, rng: Rng): void {
  drawSky(ctx, bucket, rng);
  const wall = bucket === 'night' ? '#4c4653' : '#9a8d7d';
  rect(ctx, 0, 84, 118, 156, wall); rect(ctx, 206, 66, 114, 174, shade(wall, 0.88));
  windows(ctx, 14, 100, 4, 4, rng, bucket);
  windows(ctx, 220, 84, 4, 5, rng, bucket);
  rect(ctx, 0, 84, 118, 8, shade(wall, 0.7)); rect(ctx, 206, 66, 114, 8, shade(wall, 0.62));
  drawGround(ctx, bucket, bucket === 'night' ? '#4c4a4c' : '#a89c8c');
  // Siren glow washing the street red / blue.
  glow(ctx, 54, 208, 92, '#ff3b30');
  glow(ctx, 268, 208, 92, '#2e7bff');
  rect(ctx, 0, 150, 110, 120, alpha('#ff3b30', 0.10));
  rect(ctx, 210, 150, 110, 120, alpha('#2e7bff', 0.10));
  // Barricade tape.
  for (let x = 0; x < SIZE; x += 16) rect(ctx, x, 232 + Math.round(Math.sin(x / 40) * 3), 16, 7, (x / 16) % 2 ? '#f5d76e' : '#22252b');
  // Traffic cones.
  for (const cx of [38, 96, 238, 292]) {
    rect(ctx, cx - 10, 262, 20, 5, '#c7501f');
    rect(ctx, cx - 7, 248, 14, 14, '#e8641f'); rect(ctx, cx - 5, 238, 10, 10, '#e8641f');
    rect(ctx, cx - 6, 252, 12, 4, '#f6e7d8');
  }
  streetlight(ctx, 138, bucket);
}

function drawGangAlley(ctx: Ctx, rng: Rng): void {
  rect(ctx, 0, 0, SIZE, SIZE, '#0d0f16');
  rect(ctx, 128, 0, 64, 120, '#1a2340'); // slit of night sky
  for (let i = 0; i < 18; i++) rect(ctx, 132 + rng() * 56, rng() * 90, 2, 2, alpha('#ffffff', 0.7));
  disc(ctx, 172, 30, 10, '#e8eefc');
  // Brick walls converging into the alley.
  const brick = (x0: number, w: number, base: string) => {
    rect(ctx, x0, 40, w, 222, base);
    for (let y = 52; y < 262; y += 14) {
      rect(ctx, x0, y, w, 2, alpha('#000000', 0.35));
      for (let x = x0 + ((y / 14) % 2) * 14; x < x0 + w; x += 28) rect(ctx, x, y - 12, 2, 12, alpha('#000000', 0.3));
    }
  };
  brick(0, 122, '#523a38'); brick(198, 122, '#46333f');
  rect(ctx, 122, 96, 76, 166, '#232838'); // alley mouth
  // Closed shutter with graffiti bars.
  rect(ctx, 16, 150, 84, 112, '#4a5058');
  for (let y = 158; y < 262; y += 10) rect(ctx, 16, y, 84, 3, '#33383f');
  for (let i = 0; i < 5; i++) rect(ctx, 26 + i * 14, 196 + (i % 2) * 12, 10, 22, ['#ff2e9a', '#22d3ee', '#ffd166'][i % 3]);
  // Single caged bulb.
  steppedLine(ctx, 160, 60, 160, 104, 3, '#22252b');
  glow(ctx, 160, 118, 58, '#ffb85c');
  rect(ctx, 152, 106, 16, 20, '#ffe0a3'); rect(ctx, 150, 104, 20, 4, '#22252b'); rect(ctx, 150, 124, 20, 4, '#22252b');
  // Crates, drums, puddle.
  rect(ctx, 222, 222, 42, 40, '#5d4630'); rect(ctx, 222, 222, 42, 6, '#7a5c3e');
  rect(ctx, 232, 190, 34, 34, '#4c3a28'); rect(ctx, 232, 190, 34, 5, '#66502f');
  rect(ctx, 272, 206, 30, 56, '#31556b'); rect(ctx, 272, 218, 30, 5, '#22404f'); rect(ctx, 272, 240, 30, 5, '#22404f');
  rect(ctx, 0, 262, SIZE, SIZE - 262, '#23262e');
  ellipse(ctx, 160, 292, 74, 10, alpha('#ffb85c', 0.20));
  ellipse(ctx, 160, 292, 40, 6, alpha('#ffe0a3', 0.22));
}

function drawVehicle(ctx: Ctx, x: number, y: number, body: string, scooter: boolean): void {
  if (scooter) {
    disc(ctx, x + 14, y + 44, 13, '#1c1f24'); disc(ctx, x + 78, y + 44, 13, '#1c1f24');
    disc(ctx, x + 14, y + 44, 6, '#9aa3ad'); disc(ctx, x + 78, y + 44, 6, '#9aa3ad');
    rect(ctx, x + 4, y + 24, 58, 18, body); rect(ctx, x + 10, y + 28, 40, 6, alpha('#ffffff', 0.25));
    rect(ctx, x + 40, y + 14, 38, 11, '#22252b'); // seat
    steppedLine(ctx, x + 82, y + 42, x + 72, y + 8, 8, body);
    rect(ctx, x + 62, y, 22, 7, '#22252b'); // handlebar
    disc(ctx, x + 80, y + 16, 6, '#ffe9b0');
    rect(ctx, x + 20, y + 42, 34, 5, '#33383f');
  } else {
    rect(ctx, x, y + 26, 132, 30, body);
    rect(ctx, x + 22, y + 4, 78, 26, body);
    rect(ctx, x + 30, y + 9, 28, 17, '#bfe3f2'); rect(ctx, x + 64, y + 9, 28, 17, '#a8d4ea');
    rect(ctx, x, y + 44, 132, 6, shade(body, 0.7));
    disc(ctx, x + 28, y + 58, 15, '#1c1f24'); disc(ctx, x + 104, y + 58, 15, '#1c1f24');
    disc(ctx, x + 28, y + 58, 7, '#c9d1d9'); disc(ctx, x + 104, y + 58, 7, '#c9d1d9');
    rect(ctx, x + 122, y + 34, 10, 8, '#ffe9b0'); rect(ctx, x, y + 34, 7, 8, '#ff5a4d');
    rect(ctx, x + 58, y + 32, 14, 4, '#22252b');
  }
}

function drawGarage(ctx: Ctx, bucket: Bucket, rng: Rng): void {
  drawSky(ctx, bucket, rng, 120);
  rect(ctx, 0, 96, SIZE, 150, bucket === 'night' ? '#565049' : '#a79b8a');
  rect(ctx, 0, 96, SIZE, 30, '#7a2d12'); // sign band
  for (let i = 0; i < 9; i++) rect(ctx, 26 + i * 30, 106, 20, 11, '#ffd98a');
  // Open shutter bay.
  rect(ctx, 36, 134, 168, 112, '#241f1c');
  for (let y = 134; y < 158; y += 8) rect(ctx, 36, y, 168, 4, '#6d7684');
  glow(ctx, 120, 190, 66, '#ffd98a');
  drawVehicle(ctx, 58, 176, '#c0392b', false);
  // Tyre stack, tool board, oil drums.
  for (let i = 0; i < 3; i++) { disc(ctx, 240, 232 - i * 22, 17, '#1c1f24'); disc(ctx, 240, 232 - i * 22, 8, '#4a5058'); }
  rect(ctx, 272, 140, 40, 54, '#5d4630');
  for (let i = 0; i < 6; i++) rect(ctx, 278 + (i % 3) * 12, 148 + Math.floor(i / 3) * 24, 4, 16, '#c9d1d9');
  rect(ctx, 278, 210, 26, 42, '#31556b'); rect(ctx, 278, 222, 26, 5, '#22404f');
  drawGround(ctx, bucket, bucket === 'night' ? '#4c4a4c' : '#9c9484');
  drawVehicle(ctx, 196, 238, '#1f9d8f', true);
  void rng;
}

function drawStreet(ctx: Ctx, bucket: Bucket, rng: Rng): void {
  drawSky(ctx, bucket, rng);
  const walls = ['#c98a5e', '#a8b8c4', '#d9c39a', '#b57e7e', '#8fae94', '#c4a8c8'];
  let x = -6;
  while (x < SIZE) {
    const w = 58 + Math.floor(rng() * 34);
    const h = 104 + Math.floor(rng() * 66);
    const wall = walls[Math.floor(rng() * walls.length)];
    const dim = bucket === 'night' ? shade(wall, 0.55) : bucket === 'evening' ? shade(wall, 0.8) : wall;
    rect(ctx, x, 242 - h, w, h, dim);
    rect(ctx, x - 2, 238 - h, w + 4, 7, shade(wall, 0.62));
    windows(ctx, x + 10, 254 - h, Math.max(1, Math.floor((w - 16) / 22)), Math.max(1, Math.floor((h - 44) / 26)), rng, bucket);
    // Shopfront + awning at street level.
    rect(ctx, x + 6, 208, w - 12, 34, bucket === 'night' ? '#5a4632' : '#7a6a58');
    rect(ctx, x + 10, 214, w - 20, 20, (bucket === 'night' || bucket === 'evening') ? '#ffdf9e' : '#bfe3f2');
    const awn = ['#d64545', '#1f9d8f', '#e8930c', '#3a6ea8'][Math.floor(rng() * 4)];
    for (let i = 0; i < Math.floor(w / 12); i++) rect(ctx, x + 4 + i * 12, 198, 12, 11, i % 2 ? '#f6e7d8' : awn);
    x += w + 4;
  }
  drawGround(ctx, bucket, bucket === 'night' ? '#55504c' : '#b0a696');
  tree(ctx, 34, 248, rng, bucket);
  tree(ctx, 292, 248, rng, bucket);
  streetlight(ctx, 96, bucket);
  streetlight(ctx, 216, bucket);
  // Parked auto-rickshaw silhouette at the kerb.
  rect(ctx, 238, 238, 58, 26, '#1e7a46'); rect(ctx, 248, 218, 38, 24, '#14532d');
  rect(ctx, 254, 223, 26, 14, '#bfe3f2');
  rect(ctx, 238, 252, 58, 5, '#f5d76e');
  disc(ctx, 250, 266, 9, '#1c1f24'); disc(ctx, 286, 266, 9, '#1c1f24');
}

function drawBackdrop(ctx: Ctx, scene: Scene, bucket: Bucket, rng: Rng): void {
  switch (scene) {
    case 'rajwada': drawRajwada(ctx, bucket, rng); break;
    case 'food': drawFoodStreet(ctx, bucket, rng); break;
    case 'nightlife': drawNightlife(ctx, rng); break;
    case 'incident': drawIncident(ctx, bucket, rng); break;
    case 'gang': drawGangAlley(ctx, rng); break;
    case 'garage': drawGarage(ctx, bucket, rng); break;
    default: drawStreet(ctx, bucket, rng);
  }
  if (bucket === 'morning') rect(ctx, 0, 0, SIZE, SIZE, alpha('#ffb85c', 0.08));
  if (bucket === 'evening' && scene !== 'nightlife') rect(ctx, 0, 120, SIZE, 200, alpha('#ff7b4d', 0.08));
}

/* ----------------------------------------------------------------- actors */

const FALLBACK_SKINS = ['#8d5524', '#a9713f', '#c68642', '#e0ac69'];
const FALLBACK_SHIRTS = ['#c0392b', '#2471a3', '#1e8449', '#7d3c98', '#d4820a', '#148f77'];

interface Look { skin: string; hair: string; shirt: string; female: boolean; job: string; gang: boolean }

function lookOf(actor: Actor | undefined, id: string): Look {
  const rng = makeRng(`look:${id}`);
  if (!actor) {
    return {
      skin: FALLBACK_SKINS[Math.floor(rng() * FALLBACK_SKINS.length)],
      hair: '#1c1410',
      shirt: FALLBACK_SHIRTS[Math.floor(rng() * FALLBACK_SHIRTS.length)],
      female: rng() < 0.5, job: '', gang: false,
    };
  }
  return {
    skin: hexColor(actor.skin, '#c68642'),
    hair: hexColor(actor.hair, '#1c1410'),
    shirt: hexColor(actor.color, '#2471a3'),
    female: actor.gender === 'female',
    job: actor.job || '',
    gang: Boolean(actor.gang || actor.gangResident || actor.gangCareer),
  };
}

/** Pixel character, front-facing, feet at `ground`, total height `h`. */
function drawCharacter(ctx: Ctx, actor: Actor | undefined, id: string, cx: number, ground: number, h: number, selfieArm = false, poseSeed = ''): void {
  const look = lookOf(actor, id);
  const rng = makeRng(`pose:${id}:${poseSeed}`);
  const u = h / 96; // design units
  const top = ground - h;
  const headW = 26 * u; const headH = 27 * u;
  const torsoW = 34 * u; const torsoY = top + headH + 3 * u; const torsoH = 34 * u;
  const hipY = torsoY + torsoH;
  const pants = look.gang ? '#22252b' : ['#2e4057', '#3a3f47', '#5d4630', '#33475b'][Math.floor(rng() * 4)];

  ellipse(ctx, cx, ground - 2 * u, 24 * u, 5 * u, alpha('#000000', 0.28));
  // Legs + shoes.
  rect(ctx, cx - 13 * u, hipY, 11 * u, ground - hipY - 5 * u, pants);
  rect(ctx, cx + 2 * u, hipY, 11 * u, ground - hipY - 5 * u, shade(pants, 0.85));
  rect(ctx, cx - 15 * u, ground - 6 * u, 15 * u, 6 * u, '#22252b');
  rect(ctx, cx + 1 * u, ground - 6 * u, 15 * u, 6 * u, '#22252b');
  rect(ctx, cx - 15 * u, ground - 2 * u, 15 * u, 2 * u, '#e8e2d0');
  rect(ctx, cx + 1 * u, ground - 2 * u, 15 * u, 2 * u, '#e8e2d0');
  // Long hair behind shoulders.
  if (look.female) {
    rect(ctx, cx - headW / 2 - 4 * u, top + 6 * u, 8 * u, 44 * u, look.hair);
    rect(ctx, cx + headW / 2 - 4 * u, top + 6 * u, 8 * u, 44 * u, shade(look.hair, 0.85));
  }
  // Arms: one may wave; selfie arm reaches toward the camera corner.
  const wave = !selfieArm && rng() < 0.34;
  steppedLine(ctx, cx - torsoW / 2, torsoY + 6 * u, cx - torsoW / 2 - 9 * u, hipY + 4 * u, 9 * u, shade(look.shirt, 0.88));
  disc(ctx, cx - torsoW / 2 - 10 * u, hipY + 7 * u, 5 * u, look.skin);
  if (selfieArm) {
    steppedLine(ctx, cx + torsoW / 2, torsoY + 8 * u, cx + 54 * u, ground - 22 * u, 10 * u, look.shirt);
    disc(ctx, cx + 57 * u, ground - 20 * u, 6 * u, look.skin);
    rect(ctx, cx + 56 * u, ground - 42 * u, 17 * u, 30 * u, '#14161c'); // phone
    rect(ctx, cx + 59 * u, ground - 39 * u, 11 * u, 20 * u, '#2e4057');
    disc(ctx, cx + 64 * u, ground - 16 * u, 2.4 * u, '#9fd8ff');
  } else if (wave) {
    steppedLine(ctx, cx + torsoW / 2, torsoY + 6 * u, cx + torsoW / 2 + 13 * u, torsoY - 22 * u, 9 * u, look.shirt);
    disc(ctx, cx + torsoW / 2 + 14 * u, torsoY - 26 * u, 5.5 * u, look.skin);
  } else {
    steppedLine(ctx, cx + torsoW / 2, torsoY + 6 * u, cx + torsoW / 2 + 9 * u, hipY + 4 * u, 9 * u, look.shirt);
    disc(ctx, cx + torsoW / 2 + 10 * u, hipY + 7 * u, 5 * u, look.skin);
  }
  // Torso with shading, collar, buttons / apron / gang stripe.
  rect(ctx, cx - torsoW / 2, torsoY, torsoW, torsoH, look.shirt);
  rect(ctx, cx + torsoW / 2 - 7 * u, torsoY, 7 * u, torsoH, alpha('#000000', 0.18));
  rect(ctx, cx - torsoW / 2, torsoY, 4 * u, torsoH, alpha('#ffffff', 0.14));
  rect(ctx, cx - 6 * u, torsoY, 12 * u, 6 * u, shade(look.shirt, 0.72));
  if (/vendor|barista|chef|bartender/i.test(look.job)) {
    rect(ctx, cx - 11 * u, torsoY + 8 * u, 22 * u, torsoH - 8 * u, '#f2ead8');
    rect(ctx, cx - 11 * u, torsoY + 8 * u, 22 * u, 4 * u, '#d8cdb2');
  } else if (look.gang) {
    rect(ctx, cx - torsoW / 2, torsoY + 10 * u, torsoW, 6 * u, '#e8b64c');
    rect(ctx, cx - 3 * u, torsoY + 18 * u, 6 * u, 10 * u, '#e8e2d0');
  } else {
    for (let i = 0; i < 3; i++) rect(ctx, cx - 1.5 * u, torsoY + (10 + i * 8) * u, 3 * u, 3 * u, alpha('#000000', 0.4));
  }
  rect(ctx, cx - torsoW / 2, hipY - 5 * u, torsoW, 5 * u, '#2b2118'); // belt
  rect(ctx, cx - 4 * u, hipY - 5 * u, 8 * u, 5 * u, '#c9a227');
  if (/police/i.test(look.job)) rect(ctx, cx + 8 * u, torsoY + 9 * u, 7 * u, 7 * u, '#e8b64c'); // badge
  // Neck + head (corners cut for a pixel-rounded face).
  rect(ctx, cx - 5 * u, top + headH - 2 * u, 10 * u, 7 * u, shade(look.skin, 0.85));
  rect(ctx, cx - headW / 2 + 3 * u, top, headW - 6 * u, headH, look.skin);
  rect(ctx, cx - headW / 2, top + 4 * u, headW, headH - 8 * u, look.skin);
  rect(ctx, cx - headW / 2 - 3 * u, top + 12 * u, 4 * u, 7 * u, look.skin);
  rect(ctx, cx + headW / 2 - 1 * u, top + 12 * u, 4 * u, 7 * u, look.skin);
  // Hair cap + fringe; police cap instead.
  if (/police/i.test(look.job)) {
    rect(ctx, cx - headW / 2 - 2 * u, top - 3 * u, headW + 4 * u, 10 * u, '#1d3557');
    rect(ctx, cx - headW / 2 - 5 * u, top + 6 * u, headW + 10 * u, 4 * u, '#14263f');
    rect(ctx, cx - 3 * u, top, 6 * u, 6 * u, '#e8b64c');
  } else {
    rect(ctx, cx - headW / 2 - 1 * u, top - 2 * u, headW + 2 * u, 10 * u, look.hair);
    rect(ctx, cx - headW / 2 - 1 * u, top + 6 * u, 5 * u, 10 * u, look.hair);
    rect(ctx, cx + headW / 2 - 4 * u, top + 6 * u, 5 * u, 10 * u, look.hair);
    if (rng() < 0.5) rect(ctx, cx - 8 * u, top + 7 * u, 16 * u, 4 * u, look.hair); // fringe
    if (look.gang) rect(ctx, cx - headW / 2 - 1 * u, top + 4 * u, headW + 2 * u, 5 * u, '#8e2323'); // bandana
  }
  // Face.
  const eyeY = top + 15 * u;
  rect(ctx, cx - 8 * u, eyeY, 4 * u, 4 * u, '#1c1410');
  rect(ctx, cx + 4 * u, eyeY, 4 * u, 4 * u, '#1c1410');
  rect(ctx, cx - 9 * u, eyeY - 4 * u, 6 * u, 2 * u, shade(look.hair, 0.9));
  rect(ctx, cx + 3 * u, eyeY - 4 * u, 6 * u, 2 * u, shade(look.hair, 0.9));
  if (rng() < 0.22) { // glasses
    rect(ctx, cx - 11 * u, eyeY - 2 * u, 9 * u, 8 * u, alpha('#14161c', 0.0));
    rect(ctx, cx - 11 * u, eyeY - 2 * u, 9 * u, 2 * u, '#22252b');
    rect(ctx, cx + 2 * u, eyeY - 2 * u, 9 * u, 2 * u, '#22252b');
    rect(ctx, cx - 2 * u, eyeY, 4 * u, 2 * u, '#22252b');
  }
  rect(ctx, cx - 1 * u, eyeY + 4 * u, 3 * u, 5 * u, shade(look.skin, 0.82)); // nose
  rect(ctx, cx - 5 * u, top + 23 * u, 10 * u, 2.5 * u, '#7a3b2e'); // smile
  rect(ctx, cx - 6 * u, top + 21.5 * u, 3 * u, 2.5 * u, '#7a3b2e');
  rect(ctx, cx + 3 * u, top + 21.5 * u, 3 * u, 2.5 * u, '#7a3b2e');
  rect(ctx, cx - 12 * u, top + 20 * u, 5 * u, 3 * u, alpha('#e88ca0', 0.45));
  rect(ctx, cx + 7 * u, top + 20 * u, 5 * u, 3 * u, alpha('#e88ca0', 0.45));
  if (!look.female && rng() < 0.4) rect(ctx, cx - 7 * u, top + 25 * u, 14 * u, 3 * u, alpha(look.hair, 0.75)); // stubble/beard line
}

function drawActors(ctx: Ctx, photo: GramPhoto, state: WorldState, rng: Rng): void {
  const ids = (photo.actorIds || []).slice(0, 4);
  const seed = photo.seed || '';
  if (!ids.length) {
    if (photo.kind === 'selfie') drawCharacter(ctx, undefined, 'selfie', 112 + rng() * 32, 326, 198 + rng() * 22, true, seed);
    return;
  }
  const actorOf = (id: string) => state.npcs[id] || state.players[id];
  if (photo.kind === 'selfie') {
    // Friends behind at seed-varied spots, big foreground selfie character.
    ids.slice(1).forEach((id, i) => drawCharacter(ctx, actorOf(id), id,
      222 + i * 42 + (rng() - 0.5) * 22, 288 + rng() * 14, (84 + rng() * 18) - i * 6, false, seed));
    drawCharacter(ctx, actorOf(ids[0]), ids[0], 106 + rng() * 34, 326 + rng() * 6, 198 + rng() * 26, true, seed);
    return;
  }
  const spacing = ids.length === 1 ? 0 : ids.length === 2 ? 66 : ids.length === 3 ? 62 : 56;
  const centre = (photo.kind === 'food' || photo.kind === 'incident' ? 178 : 160) + (rng() - 0.5) * 26;
  // Seed-varied positions/scales; draw back-to-front so overlaps look natural.
  const placed = ids.map((id, i) => ({
    id,
    cx: centre + (i - (ids.length - 1) / 2) * spacing + (rng() - 0.5) * 24,
    ground: 288 + rng() * 14,
    h: (90 + (hashSeed(id) % 9)) * (0.92 + rng() * 0.2),
  })).sort((a, b) => a.ground - b.ground);
  for (const spot of placed) drawCharacter(ctx, actorOf(spot.id), spot.id, spot.cx, spot.ground, spot.h, false, seed);
}

/* ------------------------------------------------------------------ props */

function drawFoodPlate(ctx: Ctx, rng: Rng): void {
  const cx = 62 + rng() * 34; const cy = 274 + rng() * 16;
  ellipse(ctx, cx, cy + 8, 66, 15, alpha('#000000', 0.3));
  ellipse(ctx, cx, cy, 64, 20, '#e8e2d0'); // steel plate
  ellipse(ctx, cx, cy - 2, 56, 16, '#cfd6dd');
  // Poha mound: stepped yellow heap with sev, peanuts, coriander.
  for (let i = 0; i < 6; i++) {
    const w = 76 - i * 12;
    rect(ctx, cx - 14 - w / 2, cy - 8 - i * 7, w, 8, i % 2 ? '#f2c230' : '#f7d154');
  }
  for (let i = 0; i < 42; i++) {
    rect(ctx, cx - 48 + rng() * 62, cy - 34 + rng() * 24, 5, 2, ['#e8930c', '#fff3b0', '#d4820a'][i % 3]);
  }
  for (let i = 0; i < 9; i++) rect(ctx, cx - 44 + rng() * 56, cy - 30 + rng() * 20, 4, 3, '#8a5a33'); // peanuts
  for (let i = 0; i < 12; i++) rect(ctx, cx - 46 + rng() * 60, cy - 32 + rng() * 22, 3, 3, '#2e7d46'); // coriander
  rect(ctx, cx - 16, cy - 40, 12, 6, '#f6e7d8'); // lemon wedge
  rect(ctx, cx - 14, cy - 39, 8, 4, '#f7d154');
  // Jalebi: orange stepped square spirals.
  for (const [jx, jy] of [[cx + 34, cy - 14], [cx + 48, cy - 4], [cx + 26, cy - 2]] as const) {
    for (let r = 11; r >= 3; r -= 4) {
      rect(ctx, jx - r, jy - r * 0.62, r * 2, 3, '#e8641f');
      rect(ctx, jx - r, jy + r * 0.62 - 3, r * 2, 3, '#d35400');
      rect(ctx, jx - r, jy - r * 0.62, 3, r * 1.24, '#e8641f');
      rect(ctx, jx + r - 3, jy - r * 0.62, 3, r * 1.24, '#f07d2a');
    }
    rect(ctx, jx - 2, jy - 2, 4, 4, '#ffb85c');
  }
  // Chai glass + steam.
  rect(ctx, cx + 62, cy - 26, 18, 26, alpha('#cfe8f5', 0.75));
  rect(ctx, cx + 64, cy - 20, 14, 18, '#b06a28');
  rect(ctx, cx + 64, cy - 20, 14, 4, '#d99a4e');
  steppedLine(ctx, cx + 70, cy - 30, cx + 64, cy - 48, 3, alpha('#ffffff', 0.55));
  steppedLine(ctx, cx + 64, cy - 48, cx + 72, cy - 62, 3, alpha('#ffffff', 0.35));
}

function drawIncidentProp(ctx: Ctx, photo: GramPhoto, rng: Rng): void {
  ctx.save(); ctx.translate(Math.round((rng() - 0.5) * 26), Math.round((rng() - 0.5) * 10));
  try { drawIncidentPropInner(ctx, photo, rng); } finally { ctx.restore(); }
}
function drawIncidentPropInner(ctx: Ctx, photo: GramPhoto, rng: Rng): void {
  if (/fire|aag/i.test(photo.propTag || '')) {
    glow(ctx, 52, 252, 74, '#ff7b2e');
    for (let i = 0; i < 9; i++) { // stepped flames
      const fx = 18 + i * 9; const fh = 34 + rng() * 52;
      rect(ctx, fx, 296 - fh, 10, fh, '#e8641f');
      rect(ctx, fx + 2, 296 - fh * 0.72, 6, fh * 0.72, '#f39c2c');
      rect(ctx, fx + 3, 296 - fh * 0.42, 4, fh * 0.42, '#ffd166');
    }
    for (let i = 0; i < 12; i++) { // smoke
      const s = 12 + rng() * 22;
      rect(ctx, 16 + rng() * 84, 128 + rng() * 84, s, s * 0.7, alpha('#3a3f47', 0.35 + rng() * 0.3));
    }
    rect(ctx, 8, 290, 104, 10, '#22252b'); // charred base
    return;
  }
  // Police vehicle with red/blue light bar, behind the actor row.
  glow(ctx, 62, 196, 56, '#ff3b30'); glow(ctx, 112, 196, 56, '#2e7bff');
  rect(ctx, 14, 224, 132, 34, '#eef1f4');
  rect(ctx, 38, 198, 76, 28, '#eef1f4');
  rect(ctx, 46, 203, 28, 18, '#9fc6de'); rect(ctx, 80, 203, 28, 18, '#9fc6de');
  rect(ctx, 14, 240, 132, 9, '#1d3557');
  for (let i = 0; i < 6; i++) rect(ctx, 24 + i * 20, 242, 11, 5, '#ffd98a');
  rect(ctx, 52, 188, 26, 11, '#ff3b30'); rect(ctx, 78, 188, 26, 11, '#2e7bff');
  rect(ctx, 52, 188, 52, 3, '#ffffff');
  disc(ctx, 42, 260, 14, '#1c1f24'); disc(ctx, 118, 260, 14, '#1c1f24');
  disc(ctx, 42, 260, 6, '#c9d1d9'); disc(ctx, 118, 260, 6, '#c9d1d9');
}

function drawUmbrella(ctx: Ctx, photo: GramPhoto): void {
  const big = photo.kind === 'selfie';
  const cx = big ? 128 : 166; const topY = big ? 62 : 150; const half = big ? 112 : 98;
  const colours = ['#c0392b', '#f6e7d8', '#2471a3', '#f6e7d8'];
  for (let row = 0; row < 6; row++) {
    const w = half * 2 * Math.sqrt(1 - Math.pow(1 - row / 6, 2)) || 24;
    const seg = Math.max(1, Math.floor(w / 26));
    for (let i = 0; i < seg; i++) {
      rect(ctx, cx - w / 2 + (w / seg) * i, topY + row * 7, w / seg + 1, 8, colours[i % colours.length]);
    }
  }
  for (let i = 0; i < 7; i++) rect(ctx, cx - half + i * (half / 3), topY + 42, 4, 7, '#7a2d12'); // scalloped edge tips
  rect(ctx, cx - 2, topY - 12, 4, 14, '#33383f');
  rect(ctx, cx - 2, topY + 40, 4, big ? 92 : 66, '#33383f');
  steppedLine(ctx, cx, topY + (big ? 132 : 106), cx + 12, topY + (big ? 142 : 116), 4, '#33383f'); // crook handle
}

function drawPropsBehind(ctx: Ctx, photo: GramPhoto, weather: string, rng: Rng): void {
  if (photo.kind === 'incident') drawIncidentProp(ctx, photo, rng);
  if (photo.kind === 'gang') {
    const bikeX = 196 + rng() * 34;
    glow(ctx, bikeX + 68, 252, 40, '#ffe9b0'); // bike headlight in the alley
    drawVehicle(ctx, bikeX, 226 + rng() * 14, ['#31556b', '#7a2d12', '#1e7a46', '#5b2a86'][Math.floor(rng() * 4)], true);
  }
  if (photo.kind === 'nightlife') {
    for (let i = 0; i < 46; i++) { // disco sparkle dots
      rect(ctx, rng() * SIZE, 90 + rng() * 190, 4, 4,
        alpha(['#ff8fab', '#7bf1d3', '#ffd166', '#cdb4ff'][i % 4], 0.5 + rng() * 0.5));
    }
  }
  if (photo.kind === 'weather' && weather === 'sunny') {
    // Kite over the rooftops.
    const kx = 196 + rng() * 82; const ky = 52 + rng() * 52;
    for (let i = 0; i < 5; i++) rect(ctx, kx - 6 - i * 6, ky + i * 7, 12 + i * 12, 7, i % 2 ? '#e8641f' : '#c0392b');
    for (let i = 0; i < 4; i++) rect(ctx, kx - 24 + i * 6, ky + 35 + i * 7, 48 - i * 12, 7, i % 2 ? '#f5d76e' : '#e8930c');
    steppedLine(ctx, kx, ky + 62, kx - 44, ky + 150, 2, alpha('#ffffff', 0.7));
  }
  if (photo.kind === 'moment') { // chai glass on a ledge, bottom-left
    rect(ctx, 22, 268, 20, 28, alpha('#cfe8f5', 0.8));
    rect(ctx, 24, 275, 16, 19, '#b06a28'); rect(ctx, 24, 275, 16, 4, '#d99a4e');
    steppedLine(ctx, 32, 264, 26, 246, 3, alpha('#ffffff', 0.55));
    steppedLine(ctx, 26, 246, 34, 232, 3, alpha('#ffffff', 0.35));
  }
}

/** Seed-only set dressing: crowd, birds, bunting, extra tree/vehicle. */
function drawSeedDetails(ctx: Ctx, scene: Scene, bucket: Bucket, rng: Rng): void {
  if (scene !== 'nightlife' && scene !== 'gang') {
    // Birds / distant kites.
    const birds = Math.floor(rng() * 6);
    for (let i = 0; i < birds; i++) {
      const bx = 20 + rng() * 280; const by = 24 + rng() * 86; const w = 5 + rng() * 5;
      steppedLine(ctx, bx - w, by, bx, by - 3, 2, alpha('#1c2430', 0.65));
      steppedLine(ctx, bx, by - 3, bx + w, by, 2, alpha('#1c2430', 0.65));
    }
    // Bunting across the top on some shots.
    if (rng() < 0.55) {
      const y = 18 + rng() * 42; const sag = 16 + rng() * 22;
      const colours = ['#e8641f', '#f5d76e', '#1f9d8f', '#ff8fab', '#3a6ea8'];
      for (let x = 6; x < SIZE; x += 18) {
        const yy = y + Math.sin((x / SIZE) * Math.PI) * sag;
        rect(ctx, x, yy, 9, 11, alpha(colours[Math.floor(rng() * colours.length)], 0.9));
      }
    }
    if (rng() < 0.6) tree(ctx, rng() < 0.5 ? 18 + rng() * 26 : 278 + rng() * 26, 250, rng, bucket);
    if (scene === 'street' && rng() < 0.7) {
      drawVehicle(ctx, rng() < 0.5 ? -18 + rng() * 30 : 218 + rng() * 30, 232 + rng() * 10,
        ['#2471a3', '#c0392b', '#d4820a', '#148f77', '#7d3c98'][Math.floor(rng() * 5)], rng() < 0.5);
    }
  }
  // Crowd silhouettes at the edges (never centre-frame).
  const crowd = Math.floor(rng() * 6);
  for (let i = 0; i < crowd; i++) {
    const left = rng() < 0.5;
    const cx = left ? 8 + rng() * 52 : 262 + rng() * 52;
    const ground = 282 + rng() * 24; const h = 44 + rng() * 30;
    const tone = alpha(bucket === 'night' ? '#0b0e18' : '#26303c', 0.42 + rng() * 0.3);
    disc(ctx, cx, ground - h, h * 0.14, tone);
    rect(ctx, cx - h * 0.16, ground - h * 0.86, h * 0.32, h * 0.86, tone);
  }
}

/* ---------------------------------------------------------------- weather */

function drawWeatherBack(ctx: Ctx, weather: string, scene: Scene): void {
  if (scene === 'nightlife') return;
  if (weather === 'rain') rect(ctx, 0, 0, SIZE, SIZE, alpha('#33455c', 0.16));
  if (weather === 'heat') rect(ctx, 0, 0, SIZE, SIZE, alpha('#ff9a3c', 0.12));
  if (weather === 'cold') rect(ctx, 0, 0, SIZE, SIZE, alpha('#cfe4f5', 0.16));
  if (weather === 'fog') {
    for (let i = 0; i < 6; i++) rect(ctx, 0, 40 + i * 34, SIZE, 26, alpha('#e8eef2', 0.10 + i * 0.035));
  }
}

function drawWeatherFront(ctx: Ctx, weather: string, scene: Scene, rng: Rng): void {
  if (scene === 'nightlife') return;
  if (weather === 'rain') {
    for (let i = 0; i < 110; i++) {
      const x = rng() * (SIZE + 30) - 15; const y = rng() * SIZE;
      steppedLine(ctx, x, y, x - 6, y + 17, 2, alpha('#cfe8ff', 0.35 + rng() * 0.4));
    }
    for (let i = 0; i < 8; i++) ellipse(ctx, 30 + rng() * 260, 272 + rng() * 36, 18 + rng() * 26, 4, alpha('#9fc6de', 0.35));
  } else if (weather === 'fog') {
    rect(ctx, 0, 238, SIZE, 82, alpha('#e8eef2', 0.20));
    rect(ctx, 0, 282, SIZE, 38, alpha('#e8eef2', 0.22));
  } else if (weather === 'heat') {
    for (let r = 0; r < 4; r++) { // shimmer lines near the ground
      for (let x = 0; x < SIZE; x += 16) {
        rect(ctx, x, 246 + r * 16 + Math.round(Math.sin(x / 22 + r) * 3), 11, 3, alpha('#fff3b0', 0.20));
      }
    }
    glow(ctx, 292, 34, 52, '#fff3b0');
  } else if (weather === 'cold') {
    for (const [x, y] of [[0, 0], [SIZE - 44, 0], [0, SIZE - 30], [SIZE - 44, SIZE - 30]] as const) {
      rect(ctx, x, y, 44, 30, alpha('#ffffff', 0.20)); // frosted corners
    }
    for (let i = 0; i < 26; i++) rect(ctx, rng() * SIZE, rng() * 190, 3, 3, alpha('#ffffff', 0.5));
  }
}

/* ----------------------------------------------------------------- filter */

function vignette(ctx: Ctx, hex: string, strength: number): void {
  for (let i = 0; i < 5; i++) {
    const a = strength * (1 - i / 5);
    rect(ctx, 0, i * 7, SIZE, 7, alpha(hex, a));
    rect(ctx, 0, SIZE - (i + 1) * 7, SIZE, 7, alpha(hex, a));
    rect(ctx, i * 7, 0, 7, SIZE, alpha(hex, a));
    rect(ctx, SIZE - (i + 1) * 7, 0, 7, SIZE, alpha(hex, a));
  }
}

function applyFilter(ctx: Ctx, filter: GramFilter, rng: Rng): void {
  // Seed-varied light leak + grain on every filter, so no two shots match.
  glow(ctx, rng() * SIZE, rng() * 150, 46 + rng() * 60, filter === 'noir' ? '#ffffff' : '#ffd9a0');
  const grain = 90 + Math.floor(rng() * 220);
  for (let i = 0; i < grain; i++) {
    rect(ctx, rng() * SIZE, rng() * SIZE, 2, 2, alpha(rng() < 0.5 ? '#000000' : '#ffffff', 0.05 + rng() * 0.1));
  }
  switch (filter) {
    case 'warm':
      rect(ctx, 0, 0, SIZE, SIZE, alpha('#ff8c2e', 0.16));
      rect(ctx, 0, 0, SIZE, 120, alpha('#ffd166', 0.10));
      vignette(ctx, '#7a2d12', 0.16);
      break;
    case 'sarafa_neon':
      rect(ctx, 0, 0, SIZE, SIZE, alpha('#1a0f38', 0.18));
      rect(ctx, 0, 0, 150, SIZE, alpha('#ff2e9a', 0.14));
      rect(ctx, 170, 0, 150, SIZE, alpha('#22d3ee', 0.14));
      for (let i = 0; i < 30; i++) {
        rect(ctx, rng() * SIZE, rng() * SIZE, 4, 4, alpha(i % 2 ? '#ff8fab' : '#7bf1d3', 0.5));
      }
      vignette(ctx, '#0d0524', 0.30);
      break;
    case 'retro':
      rect(ctx, 0, 0, SIZE, SIZE, alpha('#b07a3c', 0.22));
      rect(ctx, 0, 0, SIZE, 90, alpha('#ffe6bd', 0.16)); // faded top
      for (let i = 0; i < 260; i++) { // film grain
        rect(ctx, rng() * SIZE, rng() * SIZE, 2, 2, alpha(rng() < 0.5 ? '#3a2a1c' : '#ffe6bd', 0.16));
      }
      vignette(ctx, '#3a2410', 0.34);
      break;
    case 'noir': {
      // True grayscale + contrast once per cached 320x320 render is cheap.
      try {
        const img = ctx.getImageData(0, 0, SIZE, SIZE);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const v = Math.max(0, Math.min(255, (lum - 128) * 1.22 + 118));
          d[i] = v; d[i + 1] = v; d[i + 2] = v;
        }
        ctx.putImageData(img, 0, 0);
      } catch {
        rect(ctx, 0, 0, SIZE, SIZE, alpha('#101216', 0.42));
      }
      vignette(ctx, '#000000', 0.36);
      break;
    }
    default:
      vignette(ctx, '#10131c', 0.10);
  }
}

function drawStamp(ctx: Ctx, photo: GramPhoto): void {
  const text = `MP-09 · ${locationLabel(photo)}`;
  ctx.font = 'bold 11px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const w = Math.ceil(ctx.measureText(text).width) + 14;
  rect(ctx, SIZE - w - 8, SIZE - 26, w, 18, alpha('#0b0e14', 0.62));
  rect(ctx, SIZE - w - 8, SIZE - 26, 3, 18, '#e8b64c');
  ctx.fillStyle = '#f6e7d8';
  ctx.fillText(text, SIZE - 15, SIZE - 16);
}

/** AI vector art: primitives only (never raw SVG), 0..100 grid at 3.2x. */
function drawAiArt(ctx: Ctx, photo: GramPhoto): boolean {
  const art = sanitizeGramAiArt(photo.aiArt);
  if (!art) return false;
  const k = SIZE / 100;
  rect(ctx, 0, 0, SIZE, SIZE, art.bg);
  for (const shape of art.shapes) {
    const c = shape.coords;
    ctx.fillStyle = shape.fill;
    if (shape.t === 'r') {
      rect(ctx, c[0] * k, c[1] * k, Math.max(2, c[2] * k), Math.max(2, c[3] * k), shape.fill);
      rect(ctx, c[0] * k, c[1] * k, Math.max(2, c[2] * k), 3, alpha('#ffffff', 0.18)); // pixel shading
      rect(ctx, c[0] * k, (c[1] + c[3]) * k - 3, Math.max(2, c[2] * k), 3, alpha('#000000', 0.18));
    } else if (shape.t === 'c') {
      ctx.beginPath(); ctx.arc(c[0] * k, c[1] * k, Math.max(2, c[2] * k), 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc((c[0] - c[2] * 0.3) * k, (c[1] - c[2] * 0.3) * k, Math.max(1.5, c[2] * k * 0.45), 0, Math.PI * 2);
      ctx.fillStyle = alpha('#ffffff', 0.16); ctx.fill();
    } else {
      ctx.beginPath(); ctx.moveTo(c[0] * k, c[1] * k);
      for (let i = 2; i + 1 < c.length; i += 2) ctx.lineTo(c[i] * k, c[i + 1] * k);
      ctx.closePath(); ctx.fill();
    }
  }
  // Pixel-grid texture so flat AI shapes sit in the game's art style.
  for (let x = 0; x < SIZE; x += 8) rect(ctx, x, 0, 1, SIZE, alpha('#000000', 0.05));
  for (let y = 0; y < SIZE; y += 8) rect(ctx, 0, y, SIZE, 1, alpha('#000000', 0.05));
  return true;
}

/* ----------------------------------------------------------------- public */

export const gramPhotoSeed = (photo: GramPhoto, fallback = ''): string =>
  String(photo?.seed || fallback || '').slice(0, 64);

function cacheKey(photo: GramPhoto, state: WorldState, bucket: Bucket, weather: string): string {
  const appearances = (photo.actorIds || []).slice(0, 4).map(id => {
    const a = state.npcs[id] || state.players[id];
    return a ? `${id}:${a.color}:${a.skin}:${a.hair}:${a.gender}:${a.job}` : `${id}:missing`;
  }).join('|');
  const art = photo.aiArt ? JSON.stringify(sanitizeGramAiArt(photo.aiArt) || '') : '';
  return [photo.kind, photo.zone, photo.buildingId || '', photo.x, photo.y,
    photo.filter, photo.propTag || '', gramPhotoSeed(photo), art, bucket, weather, appearances].join('~');
}

/** Exported for tests: different seeds must produce different cache keys. */
export function gramPhotoCacheKey(photo: GramPhoto, state: WorldState): string {
  return cacheKey(photo, state, bucketOf(state.minutes || 0), weatherOf(state));
}

/**
 * Render a GramPhoto descriptor to a 320x320 PNG data URL, synchronously.
 * Cached in a bounded LRU (max 80); the key covers the descriptor,
 * time-of-day bucket, weather kind and actor appearances, so the same
 * photo re-renders when the light or the people change. Returns '' when
 * there is no DOM canvas (tests / node).
 */
export function renderGramPhotoDataUrl(photo: GramPhoto, state: WorldState, seedOverride?: string): string {
  if (typeof document === 'undefined' || !photo || !state) return '';
  const safe: GramPhoto = {
    kind: photo.kind || 'moment',
    zone: photo.zone || 'town',
    buildingId: photo.buildingId,
    x: Number.isFinite(photo.x) ? photo.x : 0,
    y: Number.isFinite(photo.y) ? photo.y : 0,
    actorIds: Array.isArray(photo.actorIds) ? photo.actorIds : [],
    filter: normalizeGramFilter(photo.filter),
    propTag: photo.propTag,
    seed: gramPhotoSeed(photo, seedOverride),
    aiArt: sanitizeGramAiArt(photo.aiArt),
  };
  const bucket = bucketOf(state.minutes || 0);
  const weather = weatherOf(state);
  const key = cacheKey(safe, state, bucket, weather);
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }

  const canvas = document.createElement('canvas');
  canvas.width = SIZE; canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = false;

  const seed = gramPhotoSeed(safe);
  const rng = makeRng(`${safe.kind}:${safe.zone}:${safe.buildingId || ''}:${safe.x}:${safe.y}:${safe.propTag || ''}:${safe.actorIds.join(',')}:seed:${seed}`);
  const scene = sceneOf(safe);
  // Draw the scene offscreen, then apply seed-varied camera framing
  // (zoom + crop offset) so same-place shots never frame identically.
  const sceneCanvas = document.createElement('canvas');
  sceneCanvas.width = SIZE; sceneCanvas.height = SIZE;
  const sctx = sceneCanvas.getContext('2d');
  if (!sctx) return '';
  sctx.imageSmoothingEnabled = false;
  if (!drawAiArt(sctx, safe)) {
    drawBackdrop(sctx, scene, bucket, rng);
    drawSeedDetails(sctx, scene, bucket, rng);
    drawWeatherBack(sctx, weather, scene);
    drawPropsBehind(sctx, safe, weather, rng);
    drawActors(sctx, safe, state, rng);
    if (safe.kind === 'food') drawFoodPlate(sctx, rng);
    if (weather === 'rain' && scene !== 'nightlife') drawUmbrella(sctx, safe);
    drawWeatherFront(sctx, weather, scene, rng);
  }
  const frame = makeRng(`frame:${seed}:${safe.kind}:${safe.zone}`);
  const zoom = 1 + frame() * 0.15;
  const dx = -(zoom - 1) * SIZE * (0.2 + frame() * 0.6);
  const dy = -(zoom - 1) * SIZE * (0.15 + frame() * 0.55);
  ctx.drawImage(sceneCanvas, dx, dy, SIZE * zoom, SIZE * zoom);
  applyFilter(ctx, safe.filter, rng);
  drawStamp(ctx, safe);

  let url = '';
  try { url = canvas.toDataURL('image/png'); } catch { return ''; }
  if (url) {
    cache.set(key, url);
    while (cache.size > CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }
  return url;
}

/**
 * Capture what the player's viewfinder sees right now: current zone/x/y,
 * building via gramLocation, nearby actors within 10 tiles, and a kind
 * picked from a nearby incident, the zone, or the weather.
 */
export function captureLiveViewfinderPhoto(state: WorldState, player: Actor, filter: GramFilter, seed?: string): GramPhoto {
  const weather = weatherOf(state);
  const incident = [...(state.incidents || [])].reverse().find(i =>
    i.zone === player.zone
    && Math.hypot(i.x - player.x, i.y - player.y) <= 12
    && state.minutes - i.at <= 240
    && !/resolved|closed|done/i.test(i.status || ''));
  const outdoor = player.zone === 'town' || ['rajwada', 'sarafa'].includes(player.zone);
  let kind: GramPhoto['kind'] = 'moment';
  let propTag: string | undefined;
  if (incident) {
    kind = 'incident';
    propTag = incident.kind === 'fire' ? `incident:fire:${incident.id}` : `incident:${incident.id}`;
  } else if (/gang/.test(player.zone)) {
    kind = 'gang';
  } else if (['bar', 'pub', 'nightclub'].includes(player.zone)) {
    kind = 'nightlife';
  } else if (['cafe', 'poha', 'sarafa'].includes(player.zone)) {
    kind = 'food';
  } else if (outdoor && weather !== 'sunny') {
    kind = 'weather';
    propTag = `weather:${weather}`;
  }
  const photo = gramPhotoForActor(state, player, normalizeGramFilter(filter), kind, propTag, seed);
  photo.buildingId = gramLocation(player).buildingId;
  photo.zone = player.zone;
  photo.x = Math.round(player.x * 10) / 10;
  photo.y = Math.round(player.y * 10) / 10;
  photo.actorIds = [player.id, ...nearbyActorIds(state, player, 10, 3)];
  return photo;
}

function parsePhotoJson(raw: string | undefined): GramPhoto | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(decodeURIComponent(raw)) as Partial<GramPhoto>;
    if (!parsed || typeof parsed !== 'object') return undefined;
    return {
      kind: parsed.kind || 'moment',
      zone: typeof parsed.zone === 'string' ? parsed.zone : 'town',
      buildingId: typeof parsed.buildingId === 'string' ? parsed.buildingId : undefined,
      x: Number.isFinite(parsed.x) ? Number(parsed.x) : 0,
      y: Number.isFinite(parsed.y) ? Number(parsed.y) : 0,
      actorIds: Array.isArray(parsed.actorIds) ? parsed.actorIds.map(String) : [],
      filter: normalizeGramFilter(parsed.filter),
      propTag: typeof parsed.propTag === 'string' ? parsed.propTag : undefined,
      seed: typeof parsed.seed === 'string' ? parsed.seed.slice(0, 64) : undefined,
      aiArt: sanitizeGramAiArt((parsed as GramPhoto).aiArt),
    };
  } catch {
    return undefined;
  }
}

/**
 * Fill in every IndoreGram <img> under `root`. Contract:
 *   <img data-gram-photo-json="<encodeURIComponent(JSON.stringify(photo))>">
 * Also accepts <img data-gram-photo="<postId>"> (looked up in
 * state.indoreGram posts/stories) or a JSON value in data-gram-photo.
 * src is assigned only when the rendered URL changed.
 */
export function hydrateGramPhotos(root: ParentNode, state: WorldState): void {
  if (!root || typeof root.querySelectorAll !== 'function' || !state) return;
  const imgs = new Set<HTMLImageElement>([
    ...root.querySelectorAll<HTMLImageElement>('img[data-gram-photo-json]'),
    ...root.querySelectorAll<HTMLImageElement>('img[data-gram-photo]'),
  ]);
  for (const img of imgs) {
    let photo = parsePhotoJson(img.dataset.gramPhotoJson);
    if (!photo && img.dataset.gramPhoto) {
      const ref = img.dataset.gramPhoto;
      photo = state.indoreGram?.posts.find(p => p.id === ref)?.photo
        || state.indoreGram?.stories.find(s => s.id === ref)?.photo
        || parsePhotoJson(ref);
    }
    if (!photo) continue;
    const ref = img.dataset.gramPhoto || '';
    // Real AI view photo (NPC scenery): keep the server file URL; only
    // fall back to the pixel-art render if the file fails to load.
    if (photo.imageId && img.dataset.gramRealFailed !== '1') {
      const realUrl = `/gram-photos/${photo.imageId}`;
      img.onerror = () => {
        img.dataset.gramRealFailed = '1';
        img.onerror = null;
        const fallback = renderGramPhotoDataUrl(photo, state, ref && !ref.startsWith('%') ? ref : undefined);
        if (fallback) img.src = fallback;
      };
      if (img.getAttribute('src') !== realUrl) img.src = realUrl;
      continue;
    }
    const url = renderGramPhotoDataUrl(photo, state, ref && !ref.startsWith('%') ? ref : undefined);
    if (url && img.getAttribute('src') !== url) img.src = url;
  }
}
