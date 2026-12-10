/**
 * Real AI view photos for IndoreGram NPC scenery posts/stories.
 * Image bytes live as files under data/gram-photos/ — WorldState and WS
 * snapshots only ever carry the compact imageId. Kilo stays text/caption;
 * Gemini image models generate the actual photograph (server/ai.ts).
 */
import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { WorldState } from '../shared/types.js';
import { GRAM_IMAGE_ID_RE, type GramViewCandidate } from '../shared/indoregram.js';

export const GRAM_IMAGE_DAILY_CAP = 8;
export const GRAM_IMAGE_MIN_INTERVAL_MIN = 30;
export const GRAM_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const GRAM_PHOTO_FILES_MAX = 60;

export function gramPhotoDir(): string {
  if (process.env.GRAM_PHOTO_DIR) return resolve(process.env.GRAM_PHOTO_DIR);
  const dataFile = process.env.DATA_FILE || 'data/indore.sqlite';
  return resolve(dirname(dataFile), 'gram-photos');
}

const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
export const gramImageExt = (mime: string) =>
  mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/jpeg' ? 'jpg' : undefined;

/** Reserve one generation against the per-room daily cap. Mutates state. */
export function reserveGramImage(state: WorldState): boolean {
  const gram = state.indoreGram;
  if (!gram) return false;
  const day = Math.floor(state.minutes / 1440);
  gram.imageGen ??= { day, count: 0, lastAt: -Infinity };
  if (gram.imageGen.day !== day) gram.imageGen = { day, count: 0, lastAt: gram.imageGen.lastAt };
  if (gram.imageGen.count >= GRAM_IMAGE_DAILY_CAP) return false;
  if (state.minutes - gram.imageGen.lastAt < GRAM_IMAGE_MIN_INTERVAL_MIN) return false;
  gram.imageGen.count++;
  gram.imageGen.lastAt = state.minutes;
  return true;
}

const SCENE: Record<string, string> = {
  rajwada: 'Rajwada palace courtyard in Indore, historic Maratha palace facade with arches and dome, stone chowk, pigeons, auto-rickshaws at the edge',
  sarafa: 'Sarafa Bazaar night food street in Indore, glowing food stalls, string lights, steam from poha and jalebi counters, crowd enjoying street food',
  poha: 'a small Indore poha-jalebi breakfast stall, steel counter with poha trays, sev and jeeravan, jalebi kadhai, chai glasses, morning customers',
  cafe: 'Aangan Family Restaurant in Indore, warm family restaurant interior, thali and chai on tables, ceiling fans, evening families dining',
  bar: 'a cosy Indore neighbourhood bar interior at night, warm neon, wooden tables, bottles shelf glow',
  pub: 'a lively Indore pub interior at night, string lights, live-music corner, friends at tables seen from behind',
  nightclub: 'an Indore nightclub dance floor, colourful neon and disco lights, crowd silhouettes from behind',
  police: 'an Indore street corner with a police jeep, barricade and traffic cones, officers seen from a distance, bystanders watching',
  office: 'Narmada Tech office street in Indore, modern glass office building, scooters parked, chai stall outside',
  bank: 'Nagar Bank street in Indore, bank facade, ATM queue, scooters and a chai cart',
  garage: 'Patel Motors garage in Indore, open workshop shutter, scooters and a car on a lift, mechanic tools',
  hospital: 'a hospital street in Indore, ambulance bay and people waiting outside',
  mandir: 'a small Indore temple street, marigold garlands, diya lamps, devotees from behind',
  masjid: 'a mosque street in Indore at dusk, minaret silhouette, market stalls nearby',
};

function timeOfDay(minutes: number): string {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  return m < 360 ? 'late night, streetlights and deep blue sky'
    : m < 600 ? 'early morning golden light'
    : m < 1020 ? 'bright afternoon daylight'
    : m < 1200 ? 'golden-hour sunset light'
    : 'night, warm streetlights and neon glow';
}

/** Photorealistic view prompt; scenery only, no identifiable faces. */
export function gramViewPrompt(state: WorldState, candidate: GramViewCandidate): string {
  const photo = candidate.photo;
  const scene = SCENE[photo.buildingId || ''] || SCENE[photo.zone]
    || (photo.kind === 'food' ? SCENE.sarafa
      : photo.kind === 'nightlife' ? SCENE.pub
      : photo.kind === 'incident' ? SCENE.police
      : 'a lively Indore neighbourhood street, colourful houses, scooters, chai stall, trees');
  const weather = (state.townLife as any)?.weather?.kind;
  const weatherText = weather === 'rain' ? 'light monsoon rain, wet reflective street, umbrellas'
    : weather === 'fog' ? 'soft morning fog'
    : weather === 'heat' ? 'hot bright day, harsh sun and dust haze'
    : weather === 'cold' ? 'cool winter morning, people in jackets'
    : 'clear pleasant weather';
  const filterText = photo.filter === 'warm' ? 'warm nostalgic colour grade'
    : photo.filter === 'sarafa_neon' ? 'vivid neon night colour grade'
    : photo.filter === 'retro' ? 'retro film colour grade with gentle grain'
    : photo.filter === 'noir' ? 'moody black-and-white photography'
    : 'natural smartphone colours';
  return [
    `Photorealistic smartphone photo, ${candidate.aspect} composition, of ${scene}.`,
    `Location: ${candidate.location}, Indore, Madhya Pradesh, India. ${timeOfDay(state.minutes)}, ${weatherText}, ${filterText}.`,
    'People only distant, small in frame, side or back view — no identifiable faces, no close-up portraits, no selfie.',
    'No text, no watermark, no logo, no readable signboards or number plates.',
    `Unique candid moment, variation seed ${photo.seed || candidate.id}: vary camera angle, crowd positions and small details.`,
  ].join(' ');
}

export async function saveGramPhoto(
  id: string, mime: string, bytes: Buffer, dir = gramPhotoDir(),
): Promise<string | undefined> {
  const ext = gramImageExt(mime);
  if (!ext || !bytes.length || bytes.length > GRAM_IMAGE_MAX_BYTES) return undefined;
  const safeId = id.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  if (safeId.length < 8) return undefined;
  const imageId = `${safeId}.${ext}`;
  if (!GRAM_IMAGE_ID_RE.test(imageId)) return undefined;
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, imageId), bytes);
  return imageId;
}

/** Keep at most GRAM_PHOTO_FILES_MAX files; referenced ids are protected. */
export async function pruneGramPhotoFiles(
  referenced: ReadonlySet<string>, dir = gramPhotoDir(), max = GRAM_PHOTO_FILES_MAX,
): Promise<void> {
  let names: string[];
  try { names = (await readdir(dir)).filter(name => GRAM_IMAGE_ID_RE.test(name)); }
  catch { return; }
  if (names.length <= max) return;
  const withTime = await Promise.all(names.map(async name => {
    try { return { name, mtime: (await stat(join(dir, name))).mtimeMs }; }
    catch { return { name, mtime: 0 }; }
  }));
  withTime.sort((a, b) => b.mtime - a.mtime);
  let kept = 0;
  for (const file of withTime) {
    if (referenced.has(file.name) || kept < max) { kept++; continue; }
    await unlink(join(dir, file.name)).catch(() => {});
  }
}

/** GET /gram-photos/<imageId> — strict id whitelist, no traversal. */
export async function serveGramPhoto(
  req: IncomingMessage, res: ServerResponse, pathname: string, dir = gramPhotoDir(),
): Promise<boolean> {
  if (!pathname.startsWith('/gram-photos/')) return false;
  const imageId = pathname.slice('/gram-photos/'.length);
  if (!GRAM_IMAGE_ID_RE.test(imageId)) {
    res.writeHead(404, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify({ error: 'Photo not found.' }));
    return true;
  }
  const filename = resolve(dir, imageId);
  if (!filename.startsWith(resolve(dir) + sep)) {
    res.writeHead(403, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify({ error: 'Invalid path' }));
    return true;
  }
  try {
    const bytes = await readFile(filename);
    res.writeHead(200, {
      'Content-Type': MIME[extname(filename)] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch {
    res.writeHead(404, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify({ error: 'Photo not found.' }));
  }
  return true;
}
