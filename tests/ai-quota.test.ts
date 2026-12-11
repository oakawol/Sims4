import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ProviderPacer, authoredAmbientLines, classifyProviderFailure, compactAiContext,
  isNearOnlinePlayer, nextUtcReset, shouldUseCloudflare,
} from '../shared/ai-quota';
import { TownAI } from '../server/ai';
import { Store } from '../server/store';

const folders: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe('AI quota policy', () => {
  it('daily/quota 429 trips a provider-wide circuit until UTC reset; transient 429 is 15 minutes', () => {
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    const daily = classifyProviderFailure(429, 'neurons quota exhausted for today', now);
    expect(daily.providerWide).toBe(true);
    expect(daily.disabledUntil).toBe(nextUtcReset(now));
    const transient = classifyProviderFailure(429, 'rate limited, slow down', now);
    expect(transient.providerWide).toBe(false);
    expect(transient.disabledUntil).toBe(now + 15 * 60_000);
  });

  it('Cloudflare is player-only and stops at the 8,500 neuron reserve', () => {
    expect(shouldUseCloudflare({ playerTriggered: true, neuronsUsed: 8_499 })).toBe(true);
    expect(shouldUseCloudflare({ playerTriggered: true, neuronsUsed: 8_500 })).toBe(false);
    expect(shouldUseCloudflare({ playerTriggered: false, neuronsUsed: 0 })).toBe(false);
  });

  it('trims chat context to the last 6 messages and compacts persona prose', () => {
    const context = compactAiContext({
      persona: 'x'.repeat(2_000),
      recentChat: Array.from({ length: 12 }, (_, i) => ({ from: 'them', text: `m${i}` })),
      recentDms: Array.from({ length: 9 }, (_, i) => ({ text: `d${i}` })),
    }) as any;
    expect(context.recentChat).toHaveLength(6);
    expect(context.recentChat[0].text).toBe('m6');
    expect(context.recentDms).toHaveLength(6);
    expect(context.persona.length).toBeLessThanOrEqual(420);
  });

  it('proximity gate only passes NPCs within 25 tiles of an online player', () => {
    const player = { id: 'p', zone: 'town', x: 50, y: 50, online: true };
    expect(isNearOnlinePlayer({ id: 'a', zone: 'town', x: 60, y: 55 }, [player])).toBe(true);
    expect(isNearOnlinePlayer({ id: 'b', zone: 'town', x: 90, y: 50 }, [player])).toBe(false);
    expect(isNearOnlinePlayer({ id: 'c', zone: 'cafe', x: 50, y: 50 }, [player])).toBe(false);
    expect(authoredAmbientLines([{ id: 'a' }, { id: 'b' }], 3)).toHaveLength(2);
  });

  it('pacer spaces same-provider calls by 2.5s in reservation order', async () => {
    let now = 1_000;
    const sleeps: number[] = [];
    const pacer = new ProviderPacer(2_500, () => now, async ms => { sleeps.push(ms); now += ms; });
    await pacer.wait('zai');
    await pacer.wait('zai');
    await pacer.wait('kilo');
    expect(sleeps).toEqual([2_500]);
  });
});

describe('persisted AI quota state (SQLite)', () => {
  it('counters, circuits and background batch survive a restart', () => {
    const folder = mkdtempSync(join(tmpdir(), 'indore-ai-quota-')); folders.push(folder);
    const filename = join(folder, 'world.sqlite');
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    const first = new Store(filename);
    first.addAiProviderUsage('cloudflare', '2026-12-10', { calls: 3, tokens: 900, neurons: 8_600 });
    first.setAiCircuit({ scope: 'zai', disabledUntil: nextUtcReset(now), reason: 'daily quota' });
    expect(first.claimBackgroundBatch(now, 4)).toBe('ambient');
    // Same 5-minute window: no second batch, even for another kind.
    expect(first.claimBackgroundBatch(now + 60_000, 4)).toBeUndefined();
    first.close();

    const second = new Store(filename);
    expect(second.aiProviderUsage('cloudflare', '2026-12-10')).toMatchObject({ calls: 3, neurons: 8_600 });
    expect(second.aiCircuits(now).map(c => c.scope)).toEqual(['zai']);
    // Restart does not re-fire the background batch.
    expect(second.claimBackgroundBatch(now + 120_000, 4)).toBeUndefined();
    // After 5 minutes the next rotating kind is claimed.
    expect(second.claimBackgroundBatch(now + 5 * 60_000, 4)).toBe('gram');
    second.close();
  });

  it('background batches cap at 20 per game day', () => {
    const store = new Store(':memory:');
    let now = Date.UTC(2026, 11, 10, 0, 0, 0);
    for (let i = 0; i < 20; i++) {
      expect(store.claimBackgroundBatch(now, 7)).toBeDefined();
      now += 5 * 60_000;
    }
    expect(store.claimBackgroundBatch(now, 7)).toBeUndefined();
    expect(store.claimBackgroundBatch(now, 8)).toBeDefined(); // next game day
    store.close();
  });
});

describe('provider routing under quota rules', () => {
  const cfEnv = () => {
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct-test');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token-test');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('ZAI_API_KEY', '');
    vi.stubEnv('KILO_API_KEY', 'kilo-test');
    vi.stubEnv('AI_PROVIDER_PACING_MS', '0');
  };

  it('NPC-NPC DilSe chat never touches Cloudflare', async () => {
    cfEnv();
    const fetchMock = vi.fn(async (..._args: any[]) => ({
      ok: true, headers: new Headers(),
      json: async () => ({ choices: [{ message: { content: JSON.stringify({ reply: 'Kilo se jawab' }) } }] }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const store = new Store(':memory:'), ai = new TownAI(store);
    const result = await ai.datingReply({ playerTriggered: false, message: 'hi' });
    expect(result?.reply).toContain('Kilo');
    expect(fetchMock.mock.calls.every(c => !String(c[0]).includes('cloudflare'))).toBe(true);
    store.close();
  });

  it('a persisted Cloudflare circuit blocks calls after restart', async () => {
    cfEnv();
    const fetchMock = vi.fn(async (..._args: any[]) => ({
      ok: true, headers: new Headers(),
      json: async () => ({ choices: [{ message: { content: JSON.stringify({ reply: 'Kilo fallback' }) } }] }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const store = new Store(':memory:');
    store.setAiCircuit({ scope: 'cloudflare', disabledUntil: Date.now() + 3_600_000, reason: 'daily quota' });
    const ai = new TownAI(store); // "restarted" process reads the circuit
    const result = await ai.datingReply({ playerTriggered: true, message: 'hi' });
    expect(fetchMock.mock.calls.every(c => !String(c[0]).includes('cloudflare'))).toBe(true);
    expect(result).toBeUndefined(); // Gemini/Z off, Kilo not in player DilSe chain head
    store.close();
  });

  it('Gemini image quota trips once and never tries the other image models', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'gemini-test');
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', ''); vi.stubEnv('CLOUDFLARE_API_TOKEN', '');
    vi.stubEnv('ZAI_API_KEY', ''); vi.stubEnv('KILO_API_KEY', '');
    vi.stubEnv('AI_PROVIDER_PACING_MS', '0');
    const fetchMock = vi.fn(async (..._args: any[]) => ({
      ok: false, status: 429, headers: new Headers(),
      text: async () => 'RESOURCE_EXHAUSTED daily quota',
    }));
    vi.stubGlobal('fetch', fetchMock);
    const store = new Store(':memory:'), ai = new TownAI(store);
    expect(await ai.gramViewImage('Sarafa night', '9:16')).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Circuit persisted: a restarted process makes zero image calls.
    const restarted = new TownAI(store);
    expect(await restarted.gramViewImage('Sarafa night', '9:16')).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    store.close();
  });

  it('ambient batch writes 6-8 lines in one Kilo call', async () => {
    cfEnv();
    const lines = Array.from({ length: 8 }, (_, i) => ({ actorId: `n${i}`, text: `line ${i}` }));
    const fetchMock = vi.fn(async (..._args: any[]) => ({
      ok: true, headers: new Headers(),
      json: async () => ({ choices: [{ message: { content: JSON.stringify({ lines }) } }] }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const store = new Store(':memory:'), ai = new TownAI(store);
    const pairs = [0, 1, 2, 3].map(i => [{ id: `n${i * 2}` }, { id: `n${i * 2 + 1}` }]);
    expect(await ai.ambientTalk({ pairs })).toHaveLength(8);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Short output cap, not the old 2048-token floor.
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).max_tokens).toBeLessThanOrEqual(700);
    store.close();
  });
});
