import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Simulation } from '../shared/sim.js';
import { attachGramImage, createGramPost, createGramStory, gramViewCandidate } from '../shared/indoregram.js';
import { createSnapshot } from './snapshot.js';
import { Store } from './store.js';
import { TownAI } from './ai.js';
import {
  GRAM_IMAGE_DAILY_CAP, gramViewPrompt, pruneGramPhotoFiles, reserveGramImage,
  saveGramPhoto, serveGramPhoto,
} from './gram-photos.js';

const dirs: string[] = [];
const tempDir = () => { const dir = mkdtempSync(join(tmpdir(), 'gram-photos-')); dirs.push(dir); return dir; };
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  delete process.env.GEMINI_API_KEY;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function mockRes() {
  const res: any = { status: 0, headers: {}, body: undefined,
    writeHead(status: number, headers: object) { res.status = status; res.headers = headers; },
    end(body?: unknown) { res.body = body; } };
  return res;
}

describe('IndoreGram real NPC view photos', () => {
  it('candidate is NPC view only: story 9:16, feed 1:1, never selfie/player/aiArt', () => {
    const sim = new Simulation(); const player = sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs)[0];
    // Clear seeded feed so only our fixtures compete.
    sim.state.indoreGram!.posts = []; sim.state.indoreGram!.stories = [];
    createGramPost(sim.state, player, { kind: 'moment', caption: 'player view' });
    createGramPost(sim.state, npc, { kind: 'selfie', caption: 'npc selfie' });
    const art = createGramPost(sim.state, npc, { kind: 'food', caption: 'ai art' });
    art.photo.aiArt = { bg: '#112233', shapes: [{ t: 'r', coords: [0, 0, 100, 50], fill: '#445566' }] };
    expect(gramViewCandidate(sim.state)).toBeUndefined();
    const feed = createGramPost(sim.state, npc, { kind: 'food', caption: 'sarafa view' });
    expect(gramViewCandidate(sim.state)).toMatchObject({ type: 'post', id: feed.id, aspect: '1:1' });
    const story = createGramStory(sim.state, npc, { kind: 'moment', caption: 'rajwada view' });
    story.at = sim.state.minutes + 5; // newest wins
    expect(gramViewCandidate(sim.state)).toMatchObject({ type: 'story', id: story.id, aspect: '9:16' });
    const selfieStory = createGramStory(sim.state, npc, { kind: 'selfie', caption: 'selfie story' });
    selfieStory.at = sim.state.minutes + 50;
    expect(gramViewCandidate(sim.state)?.id).toBe(story.id);
  });

  it('daily cap + interval reserve, prompt is scenery with no faces/text', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs)[0];
    sim.state.indoreGram!.posts = []; sim.state.indoreGram!.stories = [];
    const post = createGramPost(sim.state, npc, { kind: 'food', caption: 'view' });
    const candidate = gramViewCandidate(sim.state)!;
    const prompt = gramViewPrompt(sim.state, candidate);
    expect(prompt).toMatch(/Photorealistic smartphone photo/);
    expect(prompt).toMatch(/no identifiable faces/i);
    expect(prompt).toMatch(/No text, no watermark/i);
    expect(reserveGramImage(sim.state)).toBe(true);
    expect(reserveGramImage(sim.state)).toBe(false); // 30 game-min interval
    for (let i = 1; i < GRAM_IMAGE_DAILY_CAP; i++) {
      sim.state.minutes += 31;
      expect(reserveGramImage(sim.state)).toBe(true);
    }
    sim.state.minutes += 31;
    expect(reserveGramImage(sim.state)).toBe(false); // daily cap
    sim.state.minutes += 1440;
    expect(reserveGramImage(sim.state)).toBe(true); // next game day
    expect(post.photo.imageId).toBeUndefined();
  });

  it('mock Gemini image: file saved, route serves it, snapshot has no base64', async () => {
    process.env.GEMINI_API_KEY = 'test-key-not-real';
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    const fetchMock = vi.fn(async (url: string, init: any) => {
      expect(url).toContain('gemini-3.1-flash-lite-image:generateContent');
      const body = JSON.parse(init.body);
      expect(body.generationConfig.responseModalities).toEqual(['IMAGE']);
      expect(body.generationConfig.imageConfig).toMatchObject({ aspectRatio: '9:16', imageSize: '1K' });
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/jpeg', data: jpeg.toString('base64') } }] } }] }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    const ai = new TownAI(new Store(':memory:'));
    const image = await ai.gramViewImage('Sarafa night view', '9:16');
    expect(image?.mime).toBe('image/jpeg');
    expect(image?.bytes.equals(jpeg)).toBe(true);

    const sim = new Simulation(); sim.addPlayer('p', 'Aviral', 'male');
    const npc = Object.values(sim.state.npcs)[0];
    sim.state.indoreGram!.posts = []; sim.state.indoreGram!.stories = [];
    const story = createGramStory(sim.state, npc, { kind: 'moment', caption: 'view story' });
    const dir = tempDir();
    const imageId = await saveGramPhoto(story.id, image!.mime, image!.bytes, dir);
    expect(imageId).toMatch(/\.jpg$/);
    expect(attachGramImage(sim.state, 'story', story.id, imageId!)).toBe(true);
    const res = mockRes();
    expect(await serveGramPhoto({ method: 'GET' } as any, res, `/gram-photos/${imageId}`, dir)).toBe(true);
    expect(res.status).toBe(200);
    expect(res.headers['Content-Type']).toBe('image/jpeg');
    expect(Buffer.from(res.body).equals(jpeg)).toBe(true);
    // Traversal / junk ids never serve files.
    const bad = mockRes();
    await serveGramPhoto({ method: 'GET' } as any, bad, '/gram-photos/../indore.sqlite', dir);
    expect(bad.status).toBe(404);
    const snapshot = createSnapshot(sim.state, 'p', undefined);
    expect(JSON.stringify(snapshot.state.indoreGram)).toContain(imageId!);
    expect(JSON.stringify(snapshot.state.indoreGram)).not.toContain('data:image');
    expect(JSON.stringify(snapshot.state.indoreGram)).not.toContain(jpeg.toString('base64'));
  });

  it('Gemini failure falls back to undefined (pixel-art stays)', async () => {
    process.env.GEMINI_API_KEY = 'test-key-not-real';
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false, status: 429, headers: { get: () => null },
      text: async () => JSON.stringify({ error: { message: 'quota per day' } }),
    })));
    const ai = new TownAI(new Store(':memory:'));
    expect(await ai.gramViewImage('view', '1:1')).toBeUndefined();
    delete process.env.GEMINI_API_KEY;
    const noKey = new TownAI(new Store(':memory:'));
    expect(await noKey.gramViewImage('view', '1:1')).toBeUndefined();
  });

  it('prune keeps referenced + newest files within cap', async () => {
    const dir = tempDir();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      ids.push((await saveGramPhoto(`gram-post-${i}-abcdefgh`, 'image/png', Buffer.from([i]), dir))!);
    }
    await pruneGramPhotoFiles(new Set([ids[0]]), dir, 3);
    const res = mockRes();
    await serveGramPhoto({ method: 'GET' } as any, res, `/gram-photos/${ids[0]}`, dir);
    expect(res.status).toBe(200); // referenced survives
  });

  it('story viewer CSS is contained inside the phone, photo 9:16 cover', () => {
    const css = readFileSync(new URL('../client/indoregram.css', import.meta.url), 'utf8');
    const viewer = css.match(/\.gram-story-viewer \{([^}]+)\}/)?.[1] || '';
    expect(viewer).toContain('position: fixed');
    expect(viewer).toContain('right: 34px');
    expect(viewer).toContain('overflow: hidden');
    expect(viewer).not.toContain('inset: 0');
    expect(css).toMatch(/\.gram-story-photo \{[^}]*aspect-ratio: 9 \/ 16[^}]*object-fit: cover/);
  });
});
