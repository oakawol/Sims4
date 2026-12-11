import type { Actor } from '../shared/types';
import { currentOutfit } from '../shared/clothing';

/** Stardew-style procedural characters: 16 wide, 24 (kid) / 28 (teen) /
 * 32 (adult/elder) tall, painted into the existing 16x32 frame sheet
 * (run = right/up/left/down x 6 frames; sit poses = 12 frames) so tile
 * collision, seat rendering and animation timing stay untouched. Every
 * actor (player + NPC) uses this painter; textures/portraits cache by
 * appearance key, so 100+ NPCs cost one bake per unique look. */
export const SPRITE_VERSION = 3;
export type CharacterRole = 'poojari' | 'imam' | 'police' | 'zplus' | 'doctor' | 'nurse' | 'teacher' | 'kid' | 'teen' | 'elder' | 'gang' | 'chef' | 'firefighter' | 'mechanic' | 'office' | 'service' | 'civilian';
export interface CharacterDescriptor {
  version: number; role: CharacterRole; width: 16; height: 24 | 28 | 32;
  hairStyle: string; outfit: string; palette: { skin: string; hair: string; top: string; bottom: string; accent: string };
  frames: string[]; portrait: string;
}
const seedOf = (id: string) => Array.from(id).reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);
const hex = (c: number) => `#${(c >>> 0).toString(16).padStart(6, '0').slice(-6)}`;
export function shadeHex(color: string, amount: number): string {
  const n = parseInt(color.slice(1), 16);
  const ch = (v: number) => Math.min(255, Math.max(0, v + amount));
  return `#${((ch(n >> 16) << 16) | (ch((n >> 8) & 255) << 8) | ch(n & 255)).toString(16).padStart(6, '0')}`;
}
export function characterRole(actor: Pick<Actor, 'job' | 'ageGroup' | 'gang' | 'gangResident'> & { role?: string }): CharacterRole {
  if (actor.job === 'Mandir Pujari') return 'poojari';
  if (actor.job === 'Masjid Imam') return 'imam';
  if (/Z\+|security guard/i.test(actor.job)) return 'zplus';
  if (actor.job === 'Police officer') return 'police';
  if (actor.job === 'Doctor') return 'doctor';
  if (['Nurse', 'Paramedic', 'Pharmacist'].includes(actor.job)) return 'nurse';
  if (/teacher|professor|principal/i.test(actor.job)) return 'teacher';
  if (actor.ageGroup === 'kid') return 'kid';
  if (actor.ageGroup === 'teen') return 'teen';
  if (actor.gang || actor.gangResident) return 'gang';
  if (actor.job === 'Restaurant chef') return 'chef';
  if (actor.job === 'Firefighter') return 'firefighter';
  if (['Mechanic', 'Electrician'].includes(actor.job)) return 'mechanic';
  if (['Software developer', 'Office manager', 'Banker', 'Vehicle salesperson'].includes(actor.job)) return 'office';
  if (/barista|bartender|server|bouncer|DJ|grocer|shop|tailor|taxi|rider|courier|cleaner/i.test(actor.job)) return 'service';
  if (actor.ageGroup === 'elder') return 'elder';
  return 'civilian';
}
const HAIR_F = ['bun', 'braid', 'long', 'curly', 'sidepart'];
const HAIR_M = ['sidepart', 'messy', 'fade', 'curly', 'beard'];
export function characterDescriptor(actor: Actor): CharacterDescriptor {
  const seed = seedOf(actor.id), role = characterRole(actor);
  const outfit = currentOutfit(actor);
  const gang = actor.gangResident?.gang || actor.gang;
  const top = role === 'poojari' ? '#f59e0b' : role === 'imam' ? '#f8fafc' : role === 'police' ? '#b49a69'
    : role === 'zplus' ? '#111827' : role === 'doctor' || role === 'chef' ? '#f8fafc' : role === 'nurse' ? '#0f766e'
    : role === 'firefighter' ? '#b91c1c' : role === 'kid' ? '#2563eb' : role === 'teen' ? hex(actor.color)
    : gang === 'malwa' ? '#7c2d12' : gang === 'sarafa' ? '#172554' : hex(actor.color);
  const bottom = role === 'poojari' || role === 'imam' ? '#f8f3e3' : role === 'police' ? '#8a744e'
    : role === 'kid' ? '#334155' : ['#334155', '#1e3a5f', '#44403c', '#3b2f4a'][seed % 4];
  const height = actor.ageGroup === 'kid' ? 24 : actor.ageGroup === 'teen' ? 28 : 32;
  const hairStyle = actor.faithPlace === 'masjid' && actor.gender === 'female' && seed % 4 !== 0 ? 'hijab'
    : actor.gender === 'female' ? HAIR_F[seed % HAIR_F.length] : HAIR_M[seed % HAIR_M.length];
  const frames: string[] = [];
  for (const dir of ['right', 'up', 'left', 'down']) for (let f = 0; f < 6; f++) frames.push(`${dir}-${f}`);
  return {
    version: SPRITE_VERSION, role, width: 16, height, hairStyle,
    outfit: outfit?.id || role,
    palette: { skin: hex(actor.skin), hair: hex(actor.hair), top, bottom, accent: gang === 'malwa' ? '#f59e0b' : gang === 'sarafa' ? '#e5e7eb' : '#f2d154' },
    frames, portrait: `portrait-v${SPRITE_VERSION}-${role}-${hairStyle}-${actor.gender}-${actor.skin}-${actor.hair}-${top}`,
  };
}
export function characterAppearanceKey(actor: Actor): string {
  const d = characterDescriptor(actor);
  return `v${SPRITE_VERSION}-${d.role}-${d.hairStyle}-${actor.gender}-${actor.ageGroup || 'adult'}-${actor.skin}-${actor.hair}-${actor.color}-${actor.outfitId || ''}-${actor.gangResident?.gang || actor.gang || ''}-${actor.faithPlace || ''}-${seedOf(actor.id) % 6}`;
}

type Ctx = Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'> & Partial<Pick<CanvasRenderingContext2D, 'createImageData' | 'putImageData' | 'getImageData'>>;
export const OUTLINE = '#231712';
/** 16x32 offscreen pixel buffer: true pixel-by-pixel art (ImageData),
 * not canvas rectangles. Shapes are stamped pixel by pixel, then a 1px
 * warm-umber outline is grown around the silhouette, Stardew-style. */
export class PixelBuffer {
  readonly width = 16; readonly height = 32;
  readonly data = new Uint8ClampedArray(16 * 32 * 4);
  set(x: number, y: number, color: string) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= 16 || y >= 32) return;
    const hex6 = color.length === 4 ? '#' + [...color.slice(1)].map(c => c + c).join('') : color;
    const n = parseInt(hex6.slice(1), 16), i = (y * 16 + x) * 4;
    this.data[i] = n >> 16; this.data[i + 1] = (n >> 8) & 255; this.data[i + 2] = n & 255; this.data[i + 3] = 255;
  }
  erase(x: number, y: number, w: number, h: number) {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++)
      if (xx >= 0 && yy >= 0 && xx < 16 && yy < 32) this.data.fill(0, (yy * 16 + xx) * 4, (yy * 16 + xx) * 4 + 4);
  }
  rect(x: number, y: number, w: number, h: number, color: string) {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, color);
  }
  /** 1px dark outline on every transparent pixel touching the silhouette. */
  outline(color = OUTLINE) {
    const src = new Uint8ClampedArray(this.data);
    const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < 16 && y < 32 && src[(y * 16 + x) * 4 + 3] > 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++)
      if (!opaque(x, y) && (opaque(x - 1, y) || opaque(x + 1, y) || opaque(x, y - 1) || opaque(x, y + 1))) this.set(x, y, color);
  }
  blit(ctx: Ctx, ox: number) {
    const c = ctx as CanvasRenderingContext2D;
    if (typeof c.createImageData === 'function' && typeof c.putImageData === 'function' && typeof c.getImageData === 'function') {
      // Composite over whatever is already on the sheet (transparent-safe).
      const img = c.getImageData(ox, 0, 16, 32);
      for (let i = 0; i < this.data.length; i += 4) if (this.data[i + 3]) {
        img.data[i] = this.data[i]; img.data[i + 1] = this.data[i + 1]; img.data[i + 2] = this.data[i + 2]; img.data[i + 3] = 255;
      }
      c.putImageData(img, ox, 0);
    } else { // headless/test ctx: run-length fillRect per pixel row
      for (let y = 0; y < 32; y++) { let x = 0; while (x < 16) {
        const i = (y * 16 + x) * 4; if (!this.data[i + 3]) { x++; continue; }
        let end = x + 1; const hex = '#' + [this.data[i], this.data[i + 1], this.data[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('');
        while (end < 16) { const j = (y * 16 + end) * 4;
          if (!this.data[j + 3] || '#' + [this.data[j], this.data[j + 1], this.data[j + 2]].map(v => v.toString(16).padStart(2, '0')).join('') !== hex) break; end++; }
        ctx.fillStyle = hex; ctx.fillRect(ox + x, y, end - x, 1); x = end;
      } }
    }
  }
}

/** Paint one 16x32 frame. dir: 0 right,1 up,2 left,3 down (sheet order). */
export function paintCharacterPixels(actor: Actor, dir: number, frame: number, sitting = false): PixelBuffer {
  const buf = new PixelBuffer();
  const d = characterDescriptor(actor), seed = seedOf(actor.id);
  const { skin, hair, top, bottom, accent } = d.palette;
  const outline = '#241a20', topD = shadeHex(top, -34), topL = shadeHex(top, 26);
  const skinD = shadeHex(skin, -30), skinL = shadeHex(skin, 22), hairL = shadeHex(hair, 30);
  const h = d.height, y0 = 32 - h; // feet anchored at frame bottom
  const walk = !sitting && frame >= 1 && frame <= 4;
  const step = walk ? [0, -2, 0, 2][frame - 1] : 0;
  const breathe = !walk && frame === 5 ? 1 : 0; // idle breathing frame
  const r = (x: number, y: number, w: number, hh: number, c: string) => buf.rect(x, y0 + y, w, hh, c);
  const bob = walk && frame % 2 === 0 ? -1 : 0; // step frames lift the whole upper body
  const headY = breathe + bob, torsoY = Math.round(h * .40) + breathe + bob, hipY = Math.round(h * .68);
  // Legs + footwear (articulated swing; seated = bent forward)
  if (sitting) {
    r(3, hipY, 4, 3, bottom); r(9, hipY, 4, 3, shadeHex(bottom, -18));
    r(3, hipY + 3, 3, h - hipY - 5, skinD); r(10, hipY + 3, 3, h - hipY - 5, skinD);
    r(2, h - 2, 5, 2, outline); r(9, h - 2, 5, 2, outline);
  } else if (d.role === 'poojari' || d.role === 'imam' || (actor.gender === 'female' && seed % 3 === 0 && d.role === 'civilian')) {
    // Dhoti / saree skirt silhouette
    r(3, hipY - 2, 10, h - hipY, bottom); r(3, hipY - 2, 2, h - hipY, shadeHex(bottom, -22));
    r(12, hipY - 2, 1, h - hipY, accent);
    r(4 + Math.max(0, step), h - 2, 4, 2, outline); r(9 + Math.min(0, step), h - 2, 4, 2, outline);
  } else {
    if ((dir === 0 || dir === 2) && walk) { // reference side stride: diagonal split legs
      const fwd = dir === 0 ? 1 : -1, spread = frame % 2 === 0 ? 3 : 1;
      for (let i = 0; i < h - hipY - 2; i++) { const t = i / Math.max(1, h - hipY - 3);
        r(7 + Math.round(fwd * spread * t), hipY + i, 3, 1, bottom);
        r(7 - Math.round(fwd * spread * t), hipY + i, 3, 1, shadeHex(bottom, -20)); }
      r(7 + fwd * spread, h - 2, 4, 2, '#5b3a22'); r(5 - fwd * spread, h - 2, 4, 2, '#5b3a22');
    } else { r(4, hipY, 3, h - hipY - 2 + step, bottom); r(9, hipY, 3, h - hipY - 2 - step, shadeHex(bottom, -20)); }
    r(3 + (step > 0 ? 1 : 0), h - 2 + Math.min(0, step), 5, 2, '#5b3a22');
    r(8 + (step < 0 ? 1 : 0), h - 2 + Math.min(0, -step), 5, 2, '#5b3a22');
    if (step < 0) buf.erase(3, h + step, 5, -step);
    if (step > 0) buf.erase(8, h - step, 5, step);
  }
  // Backpack behind torso (students), visible from back/side
  if (d.role === 'kid' || d.role === 'teen') {
    const bag = d.role === 'kid' ? '#c0392b' : '#2e6b8a';
    if (dir === 1) { r(3, torsoY, 10, hipY - torsoY + 2, bag); r(5, torsoY + 3, 6, 3, accent); }
  }
  // Torso with 3-tone shading: tapered 10px shoulders -> 8px waist
  // (reference sheet); side profile narrows to a 6px torso.
  const side = dir === 0 || dir === 2;
  if (side) { const tx = dir === 0 ? 5 : 5; r(tx, torsoY, 6, hipY - torsoY + 2, topD); r(tx + 1, torsoY, 4, hipY - torsoY + 2, top); r(tx + 1, torsoY, 1, hipY - torsoY + 2, topL); }
  else { r(4, torsoY, 8, hipY - torsoY + 2, topD); r(5, torsoY, 6, hipY - torsoY + 2, top); r(5, torsoY, 2, hipY - torsoY + 2, topL);
    r(3, hipY, 1, 2, shadeHex(bottom, -10)); r(12, hipY, 1, 2, shadeHex(bottom, -10)); }
  // Arms swing opposite the legs
  const armSwing = walk ? -step : 0;
  r(3, torsoY + 1 + Math.max(0, armSwing), 2, hipY - torsoY, topD); r(3, hipY + Math.max(0, armSwing), 2, 3, skin);
  r(11, torsoY + 1 + Math.max(0, -armSwing), 2, hipY - torsoY, topD); r(11, hipY + Math.max(0, -armSwing), 2, 3, skinD);
  const front = dir === 3, back = dir === 1;
  // Role / cultural outfit detail
  if (front || back) {
    if (d.role === 'poojari') { r(4, torsoY, 8, 2, '#f97316'); if (front) { r(5, torsoY + 2, 1, hipY - torsoY, '#fff7ed'); r(6, torsoY + 3, 1, hipY - torsoY - 2, '#fff7ed'); } }
    else if (d.role === 'police') { r(3, torsoY, 3, 1, '#e1d1a3'); r(10, torsoY, 3, 1, '#e1d1a3'); r(3, hipY, 10, 2, '#3c3438'); if (front) { r(5, torsoY + 3, 2, 2, '#efd87a'); r(10, torsoY + 4, 2, 1, '#725e49'); } }
    else if (d.role === 'zplus') { r(7, torsoY, 2, hipY - torsoY, '#f8fafc'); r(7, torsoY + 2, 2, 4, '#7f1d1d'); }
    else if (d.role === 'doctor') { r(7, torsoY, 2, hipY - torsoY, '#0f766e'); if (front) { r(5, torsoY + 2, 1, 4, '#334155'); r(10, torsoY + 2, 1, 4, '#334155'); r(5, torsoY + 6, 6, 1, '#334155'); r(10, torsoY + 7, 2, 2, '#94a3b8'); } }
    else if (d.role === 'nurse' && front) { r(7, torsoY + 3, 2, 1, '#fff'); r(7, torsoY + 2, 1, 3, '#fff'); }
    else if (d.role === 'gang') { r(3, torsoY + 1, 10, 2, accent); if (front) r(7, torsoY + 3, 2, hipY - torsoY - 3, accent); }
    else if (d.role === 'kid' || d.role === 'teen') { if (front) { r(7, torsoY, 2, hipY - torsoY, '#f8fafc'); r(7, torsoY + 1, 2, 3, '#b91c1c'); } if (!back) { r(4, torsoY, 2, hipY - torsoY - 1, d.role === 'kid' ? '#c0392b' : '#2e6b8a'); r(10, torsoY, 2, hipY - torsoY - 1, d.role === 'kid' ? '#c0392b' : '#2e6b8a'); } }
    else if (actor.gender === 'female' && d.role === 'civilian' && seed % 3 === 0) { // saree pallu diagonal
      for (let i = 0; i < 6; i++) r(4 + i, torsoY + i, 2, 2, accent);
    } else if (front) { r(7, torsoY + 1, 2, hipY - torsoY - 1, shadeHex(top, -14)); r(7, torsoY + 3, 1, 1, outline); r(7, torsoY + 6, 1, 1, outline); }
    if (d.role === 'firefighter') { r(3, torsoY + 4, 10, 2, '#facc15'); r(3, hipY - 1, 10, 2, '#facc15'); }
    if (d.role === 'mechanic') { r(4, torsoY + 2, 2, hipY - torsoY - 2, '#283d5b'); r(10, torsoY + 2, 2, hipY - torsoY - 2, '#283d5b'); }
    if (d.role === 'teacher' && front) { r(9, torsoY + 4, 3, 4, '#7c2d3e'); r(9, torsoY + 4, 3, 1, '#f2d154'); }
  }
  // Head: skin shading, ears, expressive eyes with highlights
  const headH = Math.round(h * .40);
  r(3, headY + 2, 10, headH - 3, skinD); r(4, headY + 2, 8, headH - 3, skin); r(4, headY + 2, 2, headH - 3, skinL);
  r(5, headY + headH - 1, 6, 1, skinD); // rounded chin
  r(6, torsoY - 1, 4, 1, shadeHex(skin, -52)); // neck shadow
  r(2, headY + 7, 1, 3, skinD); r(13, headY + 7, 1, 3, skinD); // ears
  if (front) {
    const eyeY = headY + Math.round(headH * .55);
    if (d.role === 'zplus') { r(4, eyeY - 1, 8, 2, '#0f172a'); r(5, eyeY - 1, 2, 1, '#475569'); }
    else { r(5, eyeY, 2, 3, '#241a20'); r(9, eyeY, 2, 3, '#241a20'); r(5, eyeY, 1, 2, '#fff'); r(9, eyeY, 1, 2, '#fff'); }
    r(7, eyeY + 3, 2, 1, shadeHex(skin, -48)); // mouth
    if (actor.gender === 'female') r(7, headY + 4, 2, 1, '#b91c1c'); // bindi
    if (d.role === 'poojari') { r(7, headY + 3, 2, 3, '#dc2626'); r(7, headY + 6, 2, 1, '#facc15'); }
    if (d.hairStyle === 'beard' || d.role === 'imam' || (actor.gender === 'male' && seed % 4 === 0)) {
      r(4, eyeY + 3, 8, headH - Math.round(headH * .55) - 3, hair); r(6, eyeY + 3, 4, 1, skin);
    } else if (actor.gender === 'male' && seed % 3 === 0) r(6, eyeY + 2, 4, 1, hair); // mustache
  } else if (dir === 0 || dir === 2) {
    const ex = dir === 0 ? 10 : 4; r(ex, headY + Math.round(headH * .55), 2, 2, '#241a20'); r(ex, headY + Math.round(headH * .55), 1, 1, '#fff');
  }
  // Hair / headwear
  if (d.hairStyle === 'hijab') {
    const c = ['#0f766e', '#7c3aed', '#be185d', '#1d4ed8'][seed % 4];
    r(2, headY, 12, 5, c); r(2, headY + 4, 3, headH, c); r(11, headY + 4, 3, headH, shadeHex(c, -24));
    if (!back) r(4, headY + headH - 2, 8, 3, c);
  } else if (d.role === 'police' || d.role === 'zplus') {
    const cap = d.role === 'police' ? '#8a744e' : '#111827';
    r(3, headY, 10, 4, cap); r(3, headY, 10, 1, shadeHex(cap, 30));
    if (front) { r(3, headY + 4, 10, 1, '#241a20'); r(7, headY + 1, 2, 2, '#efd87a'); }
    if (back) r(3, headY + 4, 10, 4, hair);
  } else if (d.role === 'chef') {
    r(3, headY - 1, 10, 5, '#eee9d8'); r(4, headY - 2, 8, 3, '#fff9eb'); r(3, headY + 3, 10, 2, '#d6cdb4');
  } else if (actor.faithPlace === 'masjid' && actor.gender === 'male' && (seed % 3 !== 0 || d.role === 'imam')) {
    const cap = d.role === 'imam' ? '#f8fafc' : ['#f8fafc', '#14532d', '#111827'][seed % 3];
    r(4, headY, 8, 4, cap); r(3, headY + 4, 10, 1, shadeHex(cap, -26));
  } else {
    r(3, headY, 10, 5, hair); r(3, headY, 7, 1, hairL); r(3, headY + 4, 10, 1, shadeHex(hair, -18)); // bangs fringe
    if (d.hairStyle === 'bun') { r(6, headY - 2, 4, 3, hair); r(3, headY + 3, 2, 5, hair); r(11, headY + 3, 2, 5, hair); }
    else if (d.hairStyle === 'braid') { r(3, headY + 3, 2, 6, hair); r(11, headY + 3, 3, headH + 4, hair); r(11, headY + headH + 6, 2, 2, accent); }
    else if (d.hairStyle === 'long') { r(2, headY + 3, 3, headH + 3, hair); r(11, headY + 3, 3, headH + 3, shadeHex(hair, -16)); if (back) r(3, headY + 3, 10, headH + 2, hair); }
    else if (d.hairStyle === 'curly') { r(2, headY + 1, 12, 4, hair); r(3, headY - 1, 3, 3, hair); r(7, headY - 2, 3, 3, hairL); r(11, headY - 1, 3, 3, hair); }
    else if (d.hairStyle === 'fade') { r(3, headY, 10, 3, hair); r(3, headY + 3, 2, 3, shadeHex(hair, -10)); r(11, headY + 3, 2, 3, shadeHex(hair, -10)); }
    else if (d.hairStyle === 'messy') { r(3, headY - 1, 3, 3, hair); r(7, headY - 2, 3, 3, hair); r(11, headY - 1, 3, 3, hairL); r(3, headY + 3, 2, 4, hair); r(11, headY + 3, 2, 4, hair); }
    else { r(3, headY + 3, 2, 4, hair); r(11, headY + 3, 2, 4, hair); if (front) r(4, headY + 3, 5, 1, hairL); }
    if (back && d.hairStyle !== 'long') r(3, headY + 3, 10, headH - 4, hair);
  }
  buf.outline();
  return buf;
}
export function paintCharacterFrame(ctx: Ctx, actor: Actor, dir: number, frame: number, ox: number, sitting = false): void {
  paintCharacterPixels(actor, dir, frame, sitting).blit(ctx, ox);
}
/** Paint a full sheet: run 24 frames, sit/sit-front 12 frames. */
export function paintCharacterSheet(ctx: Ctx, actor: Actor, pose: 'run' | 'sit' | 'sit-front'): void {
  if (pose === 'run') {
    for (let dir = 0; dir < 4; dir++) for (let f = 0; f < 6; f++) paintCharacterFrame(ctx, actor, dir, f, (dir * 6 + f) * 16);
  } else {
    const dirs = pose === 'sit-front' ? [3, 1] : [0, 2];
    dirs.forEach((dir, half) => { for (let f = 0; f < 6; f++) paintCharacterFrame(ctx, actor, dir, f, (half * 6 + f) * 32 + 8, true); });
  }
}
