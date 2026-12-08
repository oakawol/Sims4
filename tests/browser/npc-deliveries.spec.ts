import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('Food shows real NPC online delivery activity while individual orders stay private', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  // Keep concurrent source edits from reloading this session; the game uses /ws.
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/, () => {});
  await page.goto('/'); await openNewSave(page);
  await page.getByLabel('Your name').fill('Restaurant observer');
  await page.getByRole('button', { name: 'Start a new life', exact: true }).click();
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors.has(app.api.getPlayerId()) && app.api.getState().restaurantDeliverySummary;
  });
  await page.evaluate(() => (window as any).__INDORE__.api.send({ type: 'time', speed: 20 }));
  await page.waitForFunction(() => {
    const counts = (window as any).__INDORE__.api.getState().restaurantDeliverySummary;
    return counts.orderedToday > 0 && counts.delivering > 0;
  }, null, { timeout: 25000 });
  await page.evaluate(() => (window as any).__INDORE__.api.send({ type: 'time', speed: 0 }));
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 0);
  const snapshot = await page.evaluate(() => {
    const api = (window as any).__INDORE__.api, state = api.getState();
    return { counts: state.restaurantDeliverySummary,
      onlyMyOrders: state.foodOrders.every((order: any) => order.customerId === api.getPlayerId()),
      privateOrderCount: state.foodOrders.length };
  });
  expect(snapshot.onlyMyOrders).toBe(true); expect(snapshot.privateOrderCount).toBe(0);
  expect(snapshot.counts.orderedToday).toBeGreaterThan(0); expect(snapshot.counts.delivering).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Food', exact: true }).click();
  const board = page.getByRole('region', { name: 'Neighbour online deliveries', exact: true });
  await expect(board).toBeVisible();
  const orderLabel = snapshot.counts.orderedToday === 1 ? 'order' : 'orders';
  await expect(board).toContainText(`${snapshot.counts.orderedToday} online ${orderLabel} placed today`);
  for (const key of ['queued', 'preparing', 'delivering', 'deliveredToday']) {
    await expect(board.locator(`[data-delivery-stat="${key}"]`)).toHaveText(String(snapshot.counts[key]));
  }
  await board.scrollIntoViewIfNeeded();
  await page.locator('#phone-wrap').screenshot({ path: `artifacts/npc-delivery-status-${test.info().project.name}.png`, animations: 'disabled' });
  expect(errors).toEqual([]);
});
