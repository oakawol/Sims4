import { openNewSave } from './startup';
import { expect, test, type Page } from '@playwright/test';

async function mountClothing(page: Page) {
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const [{ GameUI }, { Simulation }, { workstationApproach }, clothing] = await Promise.all([
      load('/client/ui.ts'), load('/shared/sim.ts'), load('/shared/workplace.ts'), load('/shared/clothing.ts'),
    ]);
    const sim = new Simulation(); sim.addPlayer('clothing-ui', 'Clothing resident', 'female', 0x397e82);
    sim.state.minutes = 800; sim.state.eventsEnabled = false;
    const player = sim.state.players['clothing-ui'], listeners: Function[] = [];
    let ui: any;
    const fixture: any = {
      sim, player, clothing, commands: [], result: '', connection: 'connected',
      emit: () => { listeners.forEach(fn => fn({ state: sim.state, playerId: player.id })); ui?.renderPhone(true); },
      visit: () => {
        const desk = sim.state.furniture.tailor.find((prop: any) => prop.kind === 'desk');
        Object.assign(player, { zone: 'tailor', underworldAccess: false });
        Object.assign(player, workstationApproach(sim.state, player, desk, 'tailor'));
        const tailor: any = Object.values(sim.state.npcs).find((npc: any) => npc.workplace === 'tailor');
        Object.assign(tailor, { zone: 'tailor', shift: [0, 1440], workdays: 7 });
        fixture.emit();
      },
    };
    const api = {
      getState: () => sim.state, getPlayerId: () => player.id, getConnection: () => fixture.connection,
      onSnapshot: (fn: Function) => listeners.push(fn), onNotice: () => {}, chat: async () => {},
      send: (command: any) => { fixture.commands.push(command); fixture.result = sim.command(player.id, command); fixture.emit(); },
    };
    ui = new GameUI(api); fixture.ui = ui; (window as any).__CLOTHING_TEST__ = fixture;
  });
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Wardrobe', exact: true }).click();
}

test('Supplies at Rang Tailors opens all shift uniforms with the current job first', async ({ page }) => {
  await mountClothing(page);
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.locator('.app-tile[data-app="shops"]').click();
  await expect(page.locator('#phone-app-title')).toHaveText('Local shops');
  await page.locator('#phone-content').evaluate(node => { node.scrollTop = node.scrollHeight; });
  await page.evaluate(() => {
    const t = (window as any).__CLOTHING_TEST__;
    t.sim.command(t.player.id, { type: 'job', role: 'barista' }); t.visit();
  });
  await expect(page.locator('#phone-app-title')).toHaveText('Rang Tailors');
  await expect(page.locator('.product-card')).toHaveCount(0);
  const uniforms = page.locator('[data-clothing-collection="work"] .clothing-card');
  await expect(uniforms).toHaveCount(8);
  await expect(uniforms.first()).toHaveAttribute('data-outfit-id', 'uniform-barista');
  await expect(uniforms.first()).toContainText('FOR YOUR SHIFT');
  await expect(uniforms.first()).toContainText('₹250');
  await expect(uniforms.locator('[data-action="clothing-buy"]:enabled')).toHaveCount(8);
  expect(await page.locator('#phone-content').evaluate(node => node.scrollTop)).toBe(0);
  await expect(page.locator('[data-clothing-collection="everyday"] .clothing-card')).toHaveCount(5);
  await page.screenshot({ path: `artifacts/clothing/shift-uniforms-${test.info().project.name}.png`, animations: 'disabled' });
  await page.getByRole('button', { name: 'Buy Barista apron', exact: true }).click();
  expect(await page.evaluate(() => {
    const t = (window as any).__CLOTHING_TEST__;
    return { cash: t.player.cash, owned: t.player.inventory['clothing:uniform-barista'], wearing: t.player.outfitId };
  })).toEqual({ cash: 2250, owned: 1, wearing: 'uniform-barista' });
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.locator('.app-tile[data-app="shops"]').click();
  await expect(page.locator('#phone-app-title')).toHaveText('Rang Tailors');
  await expect(page.getByRole('button', { name: 'Owned Barista apron', exact: true })).toBeDisabled();
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.getByRole('button', { name: 'Wardrobe', exact: true }).click();
  await expect(page.locator('[data-owned-outfit]')).toHaveCount(1);
  await expect(page.locator('.wardrobe-preview')).toContainText('Barista apron · on duty');
});

test('buying at Rang Tailors builds the wardrobe and inventory, with no free outfit changes', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await mountClothing(page);
  await expect(page.locator('.clothing-empty')).toContainText('No purchased clothes yet.');
  await expect(page.locator('[data-action="appearance"], [data-owned-outfit]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Browse Rang Tailors', exact: true }).click();
  await expect(page.locator('#phone-app-title')).toHaveText('Rang Tailors');
  await expect(page.locator('.clothing-card')).toHaveCount(13);
  await expect(page.locator('.clothing-card .clothing-art')).toHaveCount(13);
  const buy = page.getByRole('button', { name: 'Buy Denim overshirt', exact: true });
  await expect(buy).toBeDisabled();
  await expect(page.locator('.clothing-shop-status')).toContainText('Visit the public shop');
  await page.evaluate(() => (window as any).__CLOTHING_TEST__.visit());
  await expect(buy).toBeEnabled(); await buy.click();
  const purchased = await page.evaluate(() => {
    const t = (window as any).__CLOTHING_TEST__;
    return { cash: t.player.cash, clothing: t.player.inventory['clothing:denim-shirt'], result: t.result, commands: t.commands };
  });
  expect(purchased).toMatchObject({ cash: 2240, clothing: 1, commands: [{ type: 'clothingBuy', outfitId: 'denim-shirt' }] });
  expect(purchased.result).toContain('Bought Denim overshirt');
  await expect(page.getByRole('button', { name: 'Owned Denim overshirt', exact: true })).toBeDisabled();
  await page.screenshot({ path: `artifacts/clothing/tailor-${test.info().project.name}.png`, animations: 'disabled' });
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.getByRole('button', { name: 'Wardrobe', exact: true }).click();
  await expect(page.locator('[data-owned-outfit]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Wear Denim overshirt', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Wear Denim overshirt', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => (window as any).__CLOTHING_TEST__.player.color)).toBe(0x557eab);
  await page.getByRole('button', { name: 'Wear arrival outfit', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__CLOTHING_TEST__.player.color)).toBe(0x397e82);
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.getByRole('button', { name: 'Inventory', exact: true }).click();
  const inventoryOutfit = page.locator('[data-inventory-item="denim-shirt"]');
  await expect(inventoryOutfit).toContainText('Denim overshirt');
  await expect(inventoryOutfit).not.toContainText('Not edible');
  await inventoryOutfit.getByRole('button', { name: 'Wear Denim overshirt', exact: true }).click();
  await expect(inventoryOutfit.getByRole('button', { name: 'Wear Denim overshirt', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const restored = await page.evaluate(async () => {
    const t = (window as any).__CLOTHING_TEST__, load = new Function('path', 'return import(path)');
    const { Simulation } = await load('/shared/sim.ts'), restored = new Simulation(structuredClone(t.sim.state));
    return restored.state.players[t.player.id];
  });
  expect(restored.outfitId).toBe('denim-shirt'); expect(restored.inventory['clothing:denim-shirt']).toBe(1);
  expect(errors).toEqual([]);
});

test('catalogue enforces physical purchases and owned work uniforms change for the shift', async ({ page }) => {
  await mountClothing(page);
  await page.evaluate(() => { const t = (window as any).__CLOTHING_TEST__; t.visit(); window.dispatchEvent(new Event('open-tailor')); });
  const buy = page.getByRole('button', { name: 'Buy Office shirt and ID', exact: true });
  for (const state of ['backroom', 'paused', 'poor', 'disconnected', 'closed']) {
    await page.evaluate(state => {
      const t = (window as any).__CLOTHING_TEST__;
      t.player.cash = state === 'poor' ? 1 : 2500; t.player.underworldAccess = state === 'backroom';
      t.sim.state.speed = state === 'paused' ? 0 : 1; t.connection = state === 'disconnected' ? 'reconnecting' : 'connected';
      for (const npc of Object.values(t.sim.state.npcs) as any[]) if (npc.workplace === 'tailor') npc.zone = state === 'closed' ? npc.home : 'tailor';
      t.emit();
    }, state);
    await expect(buy).toBeDisabled();
  }
  await page.evaluate(() => {
    const t = (window as any).__CLOTHING_TEST__; t.connection = 'connected'; t.visit();
    t.sim.command(t.player.id, { type: 'job', role: 'coder' }); t.emit();
  });
  await expect(buy).toBeEnabled(); await buy.click();
  expect(await page.evaluate(() => (window as any).__CLOTHING_TEST__.player.outfitId)).toBe('uniform-coder');
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.getByRole('button', { name: 'Wardrobe', exact: true }).click();
  await expect(page.locator('.wardrobe-preview')).toContainText('Office shirt and ID · on duty');
  await expect(page.locator('[data-owned-outfit]')).toHaveCount(1);
  await page.evaluate(() => { const t = (window as any).__CLOTHING_TEST__; t.sim.state.minutes = t.player.shift[1] + 1; t.clothing.syncWorkOutfit(t.player, t.sim.state.minutes); t.emit(); });
  await expect(page.locator('.wardrobe-preview')).toContainText('Arrival outfit');
  await page.getByRole('button', { name: 'Wear Office shirt and ID', exact: true }).click();
  await expect(page.locator('.wardrobe-preview')).toContainText('Office shirt and ID');
});
