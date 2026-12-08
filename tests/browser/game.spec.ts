import { openNewSave, continueSave } from './startup';
import { test, expect, type Page } from '@playwright/test';

// Capture a stable canvas frame rather than racing Chromium's mobile compositor.
async function capture(page: Page, path: string) {
  await page.evaluate(() => (window as any).__INDORE__?.game.loop.sleep());
  try { await page.screenshot({ path, animations: 'disabled', scale: 'css', timeout: 10000 }); }
  finally { await page.evaluate(() => (window as any).__INDORE__?.game.loop.wake()); }
}

test('town creation, real Phaser rendering, phone and authoritative co-op reconnect', async ({ page, browser, request }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await openNewSave(page);
  await expect(page.locator('body')).toContainText(/Indore/i);
  await page.screenshot({ path: `test-results/${test.info().project.name}-lobby.png`, animations: 'disabled', scale: 'css' });
  const response = await request.post('/api/rooms', { data: { name: 'Browser test town', playerName: 'Aviral', gender: 'male', color: 0x397e82 } });
  expect(response.status()).toBe(201);
  const session = await response.json();
  await page.evaluate(value => localStorage.setItem('indore-session', JSON.stringify(value)), session);
  await page.reload();
  await continueSave(page);
  await page.waitForFunction(() => !!(window as any).__INDORE__?.api.getState(), null, { timeout: 20000 });
  await expect(page.locator('#game canvas')).toBeVisible();
  const initial = await page.evaluate(() => { const api = (window as any).__INDORE__.api; return { count: Object.keys(api.getState().npcs).length, player: api.getState().players[api.getPlayerId()], minutes: api.getState().minutes }; });
  expect(initial.count).toBe(101);
  expect(initial.player.zone).toBe('playerhome');
  await capture(page, `test-results/${test.info().project.name}-interior.png`);
  await page.evaluate(() => (window as any).__INDORE__.api.send({ type: 'exit' }));
  await page.waitForFunction(() => { const api = (window as any).__INDORE__.api; return api.getState().players[api.getPlayerId()].zone === 'town'; });
  await page.waitForTimeout(800);
  await capture(page, `test-results/${test.info().project.name}-town.png`);
  const streetZoom = await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').cameras.main.zoom);
  const overview = page.getByRole('button', { name: 'Town overview', exact: true });
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction(zoom => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return scene.overview && scene.cameras.main.zoom < zoom;
  }, streetZoom);
  await capture(page, `test-results/${test.info().project.name}-overview.png`);
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'false');
  await page.waitForFunction(zoom => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return !scene.overview && scene.cameras.main.zoom === zoom;
  }, streetZoom);
  await page.evaluate(() => window.dispatchEvent(new Event('toggle-phone')));
  await expect(page.getByRole('button', { name: 'WorkPlace', exact: true })).toBeVisible();
  await capture(page, `test-results/${test.info().project.name}-phone.png`);
  const second = await browser.newContext();
  const friendResponse = await second.request.post(new URL('/api/rooms/join', page.url()).href, { data: { code: session.code, playerName: 'Ananya', gender: 'female' } });
  expect(friendResponse.status()).toBe(201);
  const friend = await friendResponse.json();
  const friendPage = await second.newPage();
  friendPage.on('pageerror', error => errors.push(`Friend: ${error.message}`));
  await friendPage.goto('/');
  await friendPage.evaluate(value => localStorage.setItem('indore-session', JSON.stringify(value)), friend);
  await friendPage.reload();
  await continueSave(friendPage);
  await friendPage.waitForFunction(() => !!(window as any).__INDORE__?.api.getState());
  await page.waitForFunction(() => Object.keys((window as any).__INDORE__.api.getState().players).length === 2);
  await page.evaluate(() => (window as any).__INDORE__.api.send({ type: 'time', speed: 0 }));
  await friendPage.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 0);
  const before = await friendPage.evaluate(() => (window as any).__INDORE__.api.getPlayerId());
  await friendPage.reload();
  await continueSave(friendPage);
  await friendPage.waitForFunction(() => !!(window as any).__INDORE__?.api.getState());
  expect(await friendPage.evaluate(() => (window as any).__INDORE__.api.getPlayerId())).toBe(before);
  const otherTab = await second.newPage();
  otherTab.on('pageerror', error => errors.push(`Other tab: ${error.message}`));
  await otherTab.goto('/');
  await continueSave(otherTab);
  await otherTab.waitForFunction(() => (window as any).__INDORE__?.api.getConnection() === 'connected');
  await friendPage.waitForFunction(() => (window as any).__INDORE__.api.getConnection() === 'open in another tab');
  // Outlast the reconnect delay to ensure two tabs cannot repeatedly take over.
  await friendPage.waitForTimeout(2200);
  expect(await friendPage.evaluate(() => (window as any).__INDORE__.api.getConnection())).toBe('open in another tab');
  expect(await otherTab.evaluate(() => (window as any).__INDORE__.api.getConnection())).toBe('connected');
  expect(await otherTab.evaluate(() => (window as any).__INDORE__.api.getPlayerId())).toBe(before);
  await second.close();
  expect(errors).toEqual([]);
});

test('API rejects invalid joins and unauthenticated sessions', async ({ request }) => {
  expect((await request.get('/api/session')).status()).toBe(401);
  expect((await request.post('/api/rooms/join', { data: { code: '!', playerName: 'Tester' } })).status()).toBe(400);
  const health = await (await request.get('/api/health')).json();
  expect(health.ok).toBe(true);
  expect(typeof health.aiEnabled).toBe('boolean');
  expect(health.ai.models).toHaveLength(4);
});
