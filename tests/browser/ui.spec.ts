import { openNewSave, continueSave } from './startup';
import { expect, test, type Page } from '@playwright/test';
import { SHOP_ITEMS } from '../../shared/world';

async function capture(page: Page, path: string) {
  await page.evaluate(() => (window as any).__INDORE__?.game.loop.sleep());
  try { await page.screenshot({ path, animations: 'disabled', scale: 'css', timeout: 10000 }); }
  finally { await page.evaluate(() => (window as any).__INDORE__?.game.loop.wake()); }
}

test('phone stays inside the viewport, omits Emotes and starts with an empty wardrobe', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await openNewSave(page);
  await page.getByLabel('Your name').fill('Priya UI');
  await page.getByLabel('Town name').fill('Phone regression town');
  await page.getByRole('combobox', { name: 'Character', exact: true }).selectOption('female');
  await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => Boolean((window as any).__INDORE__?.api.getState()));
  const profile = await page.evaluate(() => {
    const api = (window as any).__INDORE__.api;
    return { town: api.getState().name, player: api.getState().players[api.getPlayerId()] };
  });
  expect(profile.town).toBe('Phone regression town');
  expect(profile.player.name).toBe('Priya UI');
  expect(profile.player.gender).toBe('female');

  await page.getByRole('button', { name: 'Open phone' }).click();
  const handset = page.locator('.phone-shell');
  await expect(handset).toBeVisible();
  await page.locator('#phone-wrap').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  const bounds = await handset.boundingBox();
  const viewport = page.viewportSize()!;
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height + 1);
  expect(bounds!.height).toBeGreaterThan(bounds!.width);
  expect(await handset.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('linear-gradient');
  const appTitles = {
    work: 'WorkPlace', contacts: 'Contacts', chats: 'Messages', map: 'Town map',
    news: 'Indore Post', underworld: 'Underworld', house: 'My home', bank: 'Paisa',
    settings: 'Town controls', shops: 'Local shops', travel: 'Travel', food: 'Food', inventory: 'Inventory',
    mail: 'Work email', bills: 'Bills', police: 'Police', wardrobe: 'Wardrobe', pets: 'Pets', car: 'Car',
  };
  const tiles = page.locator('.app-grid > .app-tile');
  await expect(tiles).toHaveCount(Object.keys(appTitles).length);
  await expect(page.getByRole('button', { name: 'Emotes', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-app="emotes"]')).toHaveCount(0);
  const tilePositions = await tiles.evaluateAll(elements => elements.slice(0, 5).map(el => ({ x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y })));
  for (let i = 1; i < 4; i++) {
    expect(Math.abs(tilePositions[i].y - tilePositions[0].y)).toBeLessThan(2);
    expect(tilePositions[i].x).toBeGreaterThan(tilePositions[i - 1].x);
  }
  expect(tilePositions[4].y).toBeGreaterThan(tilePositions[0].y);
  await capture(page, `test-results/ui-${test.info().project.name}-phone.png`);

  for (const [id, title] of Object.entries(appTitles)) {
    await page.locator(`.app-tile[data-app="${id}"]`).click();
    await expect(page.locator('#phone-app-title')).toHaveText(title);
    await expect(page.locator('#phone-content')).toBeVisible();
    expect(await page.locator('#phone-content').innerText()).not.toHaveLength(0);
    await page.locator('.phone-app-header [data-action="phone-home"]').click();
  }

  await page.locator('.app-tile[data-app="work"]').click();
  await expect(page.locator('.job-card')).toHaveCount(8);
  await page.getByRole('button', { name: 'Apply as Software developer' }).click();
  await page.waitForFunction(() => {
    const api = (window as any).__INDORE__.api;
    return api.getState().players[api.getPlayerId()].role === 'coder';
  });
  await expect(page.locator('.current-job')).toContainText('Software developer');
  await expect(page.locator('#player-role')).toHaveText('Software developer');

  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.locator('.app-tile[data-app="house"]').click();
  const beforeMeal = await page.evaluate(() => {
    const api = (window as any).__INDORE__.api, p = api.getState().players[api.getPlayerId()];
    return { count: Object.values(p.inventory).reduce((total: number, n) => total + Number(n), 0), hunger: p.needs.hunger };
  });
  await page.getByRole('button', { name: 'Open inventory', exact: true }).click();
  await expect(page.locator('#phone-app-title')).toHaveText('Inventory');
  await page.locator('[data-inventory-item="groceries"] [data-action="eat"]').click();
  await page.waitForFunction(before => {
    const api = (window as any).__INDORE__.api, p = api.getState().players[api.getPlayerId()];
    return Object.values(p.inventory).reduce((total: number, n) => total + Number(n), 0) < before.count && p.needs.hunger > before.hunger;
  }, beforeMeal);

  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.locator('.app-tile[data-app="shops"]').click();
  await expect(page.locator('.product-card')).toHaveCount(Object.keys(SHOP_ITEMS).length);
  await page.locator('.phone-app-header [data-action="phone-home"]').click();

  await page.locator('.app-tile[data-app="wardrobe"]').click();
  await expect(page.locator('.clothing-empty')).toContainText('No purchased clothes yet.');
  await expect(page.locator('[data-action="appearance"]')).toHaveCount(0);
  await expect(page.locator('[data-owned-outfit]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Find Rang Tailors', exact: true })).toBeVisible();
  await capture(page, `test-results/ui-${test.info().project.name}-wardrobe.png`);
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await expect(page.locator('[data-app="emotes"]')).toHaveCount(0);
  await page.reload();
  await continueSave(page);
  await page.waitForFunction(() => Boolean((window as any).__INDORE__?.api.getState()));
  expect(await page.evaluate(() => {
    const api = (window as any).__INDORE__.api;
    return api.getState().players[api.getPlayerId()].color;
  })).toBe(profile.player.color);
  expect(errors).toEqual([]);
});
