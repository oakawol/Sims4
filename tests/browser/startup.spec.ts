import { expect, test, type Page } from '@playwright/test';
import { openTitle as showTitle } from './startup';

async function openTitle(page: Page) {
  await page.goto('/');
  await showTitle(page);
  await expect(page.locator('.title-screen')).toBeVisible();
}

async function savedProgress(page: Page) {
  return page.evaluate(() => {
    const api = (window as any).__INDORE__.api, state = api.getState(), player = state.players[api.getPlayerId()];
    return {
      playerId: api.getPlayerId(), roomId: state.roomId, town: state.name, minutes: state.minutes, speed: state.speed,
      player: {
        name: player.name, gender: player.gender, color: player.color, zone: player.zone, x: player.x, y: player.y,
        cash: player.cash, bank: player.bank, inventory: player.inventory, needs: player.needs,
      },
    };
  });
}

test('studio intro advances to Life Sim with exactly Continue, New Save and Quit', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url()); });
  await page.goto('/');
  await expect(page.locator('.studio-intro')).toBeVisible();
  await expect(page.locator('.studio-intro')).toContainText(/Oakawol\s*Studios/i);
  await expect(page.getByRole('button', { name: 'Skip intro', exact: true })).toBeVisible();
  await expect(page.locator('.title-screen')).toBeVisible({ timeout: 7000 });
  await expect(page.locator('.studio-intro')).toHaveCount(0);
  const title = page.locator('.title-screen');
  await expect(title).toContainText(/Life Sim/i);
  await expect(title.getByRole('button')).toHaveCount(3);
  await expect(title.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  await expect(title.getByRole('button', { name: 'New Save', exact: true })).toBeEnabled();
  await expect(title.getByRole('button', { name: 'Quit', exact: true })).toBeEnabled();
  await expect(page.locator('#lobby-form')).toHaveCount(0);
  expect(requests).toEqual([]);

  await title.getByRole('button', { name: 'New Save', exact: true }).click();
  await expect(page.locator('#lobby-form')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start a new life', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Join town', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Back to title$/ }).click();
  await expect(page.locator('.title-screen')).toBeVisible();
  await expect(page.locator('.title-screen').getByRole('button')).toHaveCount(3);
  expect(requests).toEqual([]);
});

test('Continue opens the existing save and preserves progress when the game is loaded again', async ({ page, request }) => {
  const response = await request.post('/api/rooms', { data: { name: 'Startup saved town', playerName: 'Returning resident', gender: 'female' } });
  expect(response.status()).toBe(201);
  const session = await response.json();
  await page.addInitScript(value => localStorage.setItem('indore-session', JSON.stringify(value)), session);
  let resumeRequests = 0;
  const newSaveRequests: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/session') resumeRequests++;
    if (path.startsWith('/api/rooms') && request.method() === 'POST') newSaveRequests.push(path);
  });
  await openTitle(page);
  expect(resumeRequests).toBe(0);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.waitForFunction(() => !!(window as any).__INDORE__?.api.getState());
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.locator('#lobby-form')).toHaveCount(0);
  expect(resumeRequests).toBe(1);
  await page.evaluate(() => {
    const api = (window as any).__INDORE__.api;
    api.send({ type: 'eat', item: 'poha' });
    api.send({ type: 'exit' });
    api.send({ type: 'time', speed: 0 });
  });
  await page.waitForFunction(() => {
    const api = (window as any).__INDORE__.api, state = api.getState(), player = state.players[api.getPlayerId()];
    return state.speed === 0 && player.zone === 'town' && !player.inventory.poha;
  });
  const before = await savedProgress(page);
  expect(before.playerId).toBe(session.playerId);
  expect(before.roomId).toBe(session.roomId);

  await page.reload();
  await showTitle(page);
  await expect(page.locator('.title-screen')).toBeVisible();
  expect(resumeRequests).toBe(1);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.waitForFunction(() => !!(window as any).__INDORE__?.api.getState());
  expect(await savedProgress(page)).toEqual(before);
  expect(resumeRequests).toBe(2);
  expect(newSaveRequests).toEqual([]);
});

test('malformed saved session leaves New Save usable', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('indore-session', '{invalid-json'));
  await openTitle(page);
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'New Save', exact: true }).click();
  await page.getByLabel('Your name').fill('Fresh resident');
  await page.getByLabel('Town name').fill('Fresh startup save');
  await page.getByRole('button', { name: 'Start a new life', exact: true }).click();
  await page.waitForFunction(() => !!(window as any).__INDORE__?.api.getState());
  const progress = await savedProgress(page);
  expect(progress.town).toBe('Fresh startup save');
  expect(progress.player.name).toBe('Fresh resident');
  expect(await page.evaluate(() => typeof JSON.parse(localStorage.getItem('indore-session')!).token)).toBe('string');
  expect(errors).toEqual([]);
});

test('an expired save reports its error on the title screen without creating a town', async ({ page }) => {
  const session = { token: 'expired-token', roomId: 'OLD123', playerId: 'old-player', code: 'OLD123' };
  await page.addInitScript(value => localStorage.setItem('indore-session', JSON.stringify(value)), session);
  await page.route('**/api/session', route => route.fulfill({ status: 401, json: { error: 'This saved town session has expired.' } }));
  const writes: string[] = [];
  page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/api/rooms')) writes.push(request.url()); });
  await openTitle(page);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.locator('#startup-error')).toHaveText('This saved town session has expired.');
  await expect(page.locator('.title-screen')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'New Save', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Quit', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('indore-session')!))).toEqual(session);
  expect(writes).toEqual([]);
});

test('a temporary resume failure preserves the save and Continue can retry', async ({ page, request }) => {
  const response = await request.post('/api/rooms', { data: { name: 'Retry startup save', playerName: 'Retry resident' } });
  expect(response.status()).toBe(201);
  const session = await response.json();
  await page.addInitScript(value => localStorage.setItem('indore-session', JSON.stringify(value)), session);
  await page.route('**/api/session', route => route.abort('failed'));
  await openTitle(page);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.locator('#startup-error')).not.toBeEmpty();
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('indore-session')!))).toEqual(session);
  await page.unroute('**/api/session');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.waitForFunction(() => !!(window as any).__INDORE__?.api.getState());
  const progress = await savedProgress(page);
  expect(progress.playerId).toBe(session.playerId);
  expect(progress.roomId).toBe(session.roomId);
});

test('Quit offers a return to title when the browser keeps the tab open', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__quitCalls = 0;
    window.close = () => { (window as any).__quitCalls++; };
  });
  await openTitle(page);
  await page.getByRole('button', { name: 'Quit', exact: true }).click();
  await expect(page.locator('.quit-screen')).toBeVisible();
  await expect(page.locator('.quit-screen')).toContainText('Thanks for playing.');
  await expect(page.locator('.quit-screen')).toContainText('You can close this tab.');
  expect(await page.evaluate(() => (window as any).__quitCalls)).toBe(1);
  await page.getByRole('button', { name: 'Return to title', exact: true }).click();
  await expect(page.locator('.title-screen')).toBeVisible();
  await expect(page.locator('.title-screen').getByRole('button')).toHaveCount(3);
});
