import { expect, test, type Page } from '@playwright/test';
import { openNewSave } from './startup';

async function mountUI(page: Page) {
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const [{ GameUI }, { Simulation }, { HudMinimap }, { navigationView }] = await Promise.all([load('/client/ui.ts'), load('/shared/sim.ts'), load('/client/minimap.ts'), load('/client/navigation.ts')]);
    const sim = new Simulation(), player = sim.addPlayer('mobile-mail', 'Mobile resident', 'female');
    sim.state.minutes = 600; sim.state.eventsEnabled = false;
    sim.state.workEmails = [
      { id: 'older-mail', playerId: player.id, subject: 'Older contract', body: 'The earlier message.', at: 500, source: 'authored', replies: [] },
      { id: 'newer-mail', playerId: player.id, subject: 'New shift', body: 'The latest manager instructions.', at: 600, source: 'authored', replies: [] },
    ] as any;
    const listeners: Function[] = [];
    const api = {
      getState: () => sim.state, getPlayerId: () => player.id, getConnection: () => 'connected',
      onSnapshot: (fn: Function) => listeners.push(fn), onNotice: () => {}, send: () => {},
    };
    new GameUI(api as any);
    const mini = new HudMinimap(() => {}); mini.update(navigationView(sim.state as any, player as any));
    listeners.forEach(fn => fn({ state: sim.state, playerId: player.id }));
    (window as any).__MOBILE_FIXTURE__ = { sim, player, listeners, mini };
  });
}

test('mobile HUD combines the readable map and status panel and keeps the header clear', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await mountUI(page);
  const panel = page.locator('.player-hud, .mobile-player-hud').first();
  await expect(panel).toBeVisible();
  const layout = await page.evaluate(() => {
    const wrapper = document.querySelector('.player-hud, .mobile-player-hud')!;
    const map = wrapper.querySelector('#hud-minimap')!, life = wrapper.querySelector('.life-card')!;
    const canvas = map.querySelector('canvas')!;
    const a = map.getBoundingClientRect(), b = life.getBoundingClientRect(), outer = wrapper.getBoundingClientRect();
    const clock = document.querySelector('.time-pill')!.getBoundingClientRect();
    const ribbon = document.querySelector('.town-ribbon')!.getBoundingClientRect();
    return { mapHeight: a.height, lifeTop: b.top, mapBottom: a.bottom, outer: [outer.left,outer.top,outer.right,outer.bottom], reservedBottom: Math.max(clock.bottom, ribbon.bottom), canvasHeight: canvas.height };
  });
  expect(layout.mapHeight).toBeGreaterThan(100);
  expect(layout.lifeTop).toBeGreaterThanOrEqual(layout.mapBottom - 1);
  expect(layout.outer[1]).toBeGreaterThanOrEqual(layout.reservedBottom - 1);
  expect(layout.outer[2]).toBeLessThanOrEqual(413);
  await page.locator('.more-needs summary').tap();
  await expect(page.locator('.more-needs')).toHaveAttribute('open', '');

  await page.locator('#cash').evaluate(node => { node.textContent = '₹987,654,321'; });
  const headerOverlap = () => page.evaluate(() => {
    const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const brand = rect('.district-brand'), clock = rect('.time-pill'), balance = rect('.balance-pill');
    return Math.max(0, Math.min(brand.right, clock.right) - Math.max(brand.left, clock.left), Math.min(balance.right, clock.right) - Math.max(balance.left, clock.left));
  });
  expect(await headerOverlap()).toBeLessThan(1);
  await page.setViewportSize({ width: 320, height: 740 });
  expect(await headerOverlap()).toBeLessThan(1);
});

test('mobile work email is legible, newest first, discoverable, and app navigation resets scroll', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await mountUI(page);
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  const tile = page.locator('.app-tile[data-app="mail"]');
  await expect(tile.locator('.app-badge')).toBeVisible();
  await tile.click();
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await expect(tile.locator('.app-badge')).toHaveCount(0);
  await tile.click();
  const cards = page.locator('.work-email');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText('New shift');
  await expect(cards.first()).toHaveAttribute('open', '');
  const contrast = await page.locator('.work-email summary strong, .work-email .email-body').first().evaluate(node => {
    const parse = (color: string) => color.match(/[\d.]+/g)!.map(Number);
    const composite = (fg: number[], bg: number[]) => fg.slice(0,3).map((channel, i) => channel * ((fg[3] ?? 1)) + bg[i] * (1 - (fg[3] ?? 1)));
    const luminance = (color: number[]) => color.map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2).reduce((sum, value, i) => sum + value * [.2126,.7152,.0722][i], 0);
    const parent = node.parentElement!, rawBg = parse(getComputedStyle(parent).backgroundColor);
    const bg = composite(rawBg, [34,52,46]);
    const fg = luminance(composite(parse(getComputedStyle(node).color), bg)), back = luminance(bg);
    return (Math.max(fg,back)+.05)/(Math.min(fg,back)+.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await page.locator('#phone-content').evaluate(node => { node.scrollTop = node.scrollHeight; });
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await expect(page.locator('#phone-content')).toHaveJSProperty('scrollTop', 0);
});
