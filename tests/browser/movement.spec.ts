import { openNewSave } from './startup';
import { test, expect, type Page } from '@playwright/test';

type MovementSample = { at: number; x: number; y: number; serverX: number; serverY: number };

// Observe rendered game updates rather than imposing a hardware FPS target.
async function sampleMovement(page: Page, duration: number): Promise<MovementSample[]> {
  return page.evaluate(milliseconds => new Promise<MovementSample[]>(resolve => {
    const { api, game } = (window as any).__INDORE__;
    const scene = game.scene.getScene('town');
    const samples: MovementSample[] = [];
    const record = () => {
      const sprite = scene.actors.get(api.getPlayerId());
      const player = api.getState().players[api.getPlayerId()];
      samples.push({ at: performance.now(), x: sprite.x, y: sprite.y, serverX: player.x, serverY: player.y });
    };
    record();
    scene.events.on('postupdate', record);
    setTimeout(() => { scene.events.off('postupdate', record); resolve(samples); }, milliseconds);
  }), duration);
}

test('walking responds before snapshots, stays continuous and respects stops, walls and overview', async ({ page }) => {
  await page.goto('/'); await openNewSave(page);
  await page.getByLabel('Your name').fill('Movement tester');
  await page.getByLabel('Town name').fill('Movement regression');
  await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => {
    const runtime = (window as any).__INDORE__;
    return runtime?.api.getState() && runtime.game.scene.getScene('town').actors.has(runtime.api.getPlayerId());
  });
  // The initial home has a clear corridor from the spawn to the west wall.
  // Keep the real socket and outgoing movement commands, but delay snapshots.
  const initial = await page.evaluate(() => {
    const { api, game } = (window as any).__INDORE__;
    const socket = api.socket as WebSocket, original = socket.onmessage;
    const buffered: MessageEvent[] = [];
    socket.onmessage = event => {
      if (JSON.parse(String(event.data)).type === 'snapshot') buffered.push(event);
      else original?.call(socket, event);
    };
    (window as any).__movementSnapshots = {
      count: () => buffered.length,
      release: () => { socket.onmessage = original; for (const event of buffered) original?.call(socket, event); },
    };
    const player = api.getState().players[api.getPlayerId()];
    const sprite = game.scene.getScene('town').actors.get(api.getPlayerId());
    return { x: sprite.x, y: sprite.y, serverX: player.x, revision: api.getState().revision };
  });
  try {
    await page.keyboard.down('ArrowLeft');
    const immediate = await sampleMovement(page, 320);
    expect(immediate.length).toBeGreaterThan(4);
    // Local visuals must respond within the first few rendered updates even
    // though the authoritative position remains unchanged on this client.
    expect(immediate.slice(0, 4).some(sample => sample.x < initial.x - .1)).toBe(true);
    expect(immediate.at(-1)!.x).toBeLessThan(initial.x - 4);
    expect(await page.evaluate(() => {
      const api = (window as any).__INDORE__.api;
      return { revision: api.getState().revision, x: api.getState().players[api.getPlayerId()].x, buffered: (window as any).__movementSnapshots.count() };
    })).toEqual({ revision: initial.revision, x: initial.serverX, buffered: expect.any(Number) });
    expect(await page.evaluate(() => (window as any).__movementSnapshots.count())).toBeGreaterThan(0);
  } finally {
    await page.evaluate(() => (window as any).__movementSnapshots.release());
  }

  const sustained = await sampleMovement(page, 1200);
  expect(sustained[0].x - sustained.at(-1)!.x).toBeGreaterThan(25);
  const frames = sustained.slice(1).map((sample, i) => ({ dt: sample.at - sustained[i].at, distance: sustained[i].x - sample.x }));
  const observedFrames = frames.filter(frame => frame.dt >= 5 && frame.dt <= 80);
  expect(observedFrames.length).toBeGreaterThan(5);
  // A frame may reconcile against a server update; repeated near-zero steps
  // during an uninterrupted key hold are the original stop/start regression.
  const progressing = observedFrames.filter(frame => frame.distance > frame.dt * .0496 * .15);
  expect(progressing.length / observedFrames.length).toBeGreaterThan(.85);

  await page.keyboard.up('ArrowLeft');
  await page.waitForTimeout(700);
  const stopped = await sampleMovement(page, 250);
  const lastStopped = stopped.at(-1)!;
  expect(Math.hypot(lastStopped.x / 16 - lastStopped.serverX, lastStopped.y / 16 - lastStopped.serverY)).toBeLessThan(.2);
  expect(Math.hypot(lastStopped.x - stopped[0].x, lastStopped.y - stopped[0].y)).toBeLessThan(2);

  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => {
    const api = (window as any).__INDORE__.api;
    return api.getState().players[api.getPlayerId()].x < 1.35;
  }, null, { timeout: 10000 });
  const wall = await sampleMovement(page, 400);
  await page.keyboard.up('ArrowLeft');
  expect(Math.min(...wall.map(sample => sample.x / 16))).toBeGreaterThanOrEqual(.99);
  expect(Math.min(...wall.map(sample => sample.serverX))).toBeGreaterThanOrEqual(1);
  expect(wall.at(-1)!.x / 16).toBeLessThan(1.35);

  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Town overview', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Town overview', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const overviewStart = await page.evaluate(() => {
    const api = (window as any).__INDORE__.api, player = api.getState().players[api.getPlayerId()];
    return { x: player.x, y: player.y, zone: player.zone };
  });
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(500);
  await page.keyboard.up('ArrowRight');
  const overviewEnd = await page.evaluate(() => {
    const api = (window as any).__INDORE__.api, player = api.getState().players[api.getPlayerId()];
    return { x: player.x, y: player.y, zone: player.zone };
  });
  expect(overviewEnd).toEqual(overviewStart);
});
