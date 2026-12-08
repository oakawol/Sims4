import { openNewSave } from './startup';
import { expect, test, type Page } from '@playwright/test';

async function mountInventory(page: Page) {
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const [{ GameUI }, { Simulation }] = await Promise.all([load('/client/ui.ts'), load('/shared/sim.ts')]);
    const sim = new Simulation(); sim.addPlayer('inventory-ui', 'Inventory resident', 'female');
    sim.state.minutes = 500; sim.state.eventsEnabled = false;
    const player = sim.state.players['inventory-ui'], listeners: Function[] = [];
    Object.assign(player, { inventory: { poha: 2, coffee: 1, groceries: 3, medicine: 2, petfood: 4, unknown_supply: 1, pizza: 0 } });
    Object.assign(player.needs, { hunger: 20, energy: 30 });
    let ui: any;
    const control: any = { sim, player, connection: 'connected', commands: [], result: '', emit: () => {
      listeners.forEach(fn => fn({ state: sim.state, playerId: player.id })); ui?.renderPhone(true);
    } };
    const api = {
      getState: () => sim.state, getPlayerId: () => player.id, getConnection: () => control.connection,
      onSnapshot: (fn: Function) => listeners.push(fn), onNotice: () => {}, chat: async () => {},
      send: (command: any) => { control.commands.push(command); control.result = sim.command(player.id, command); control.emit(); },
    };
    ui = new GameUI(api); (window as any).__INVENTORY_TEST__ = control;
  });
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Inventory', exact: true }).click();
}

test('Inventory lists carried quantities and eats only the selected food', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await mountInventory(page);
  await expect(page.locator('#phone-app-title')).toHaveText('Inventory');
  await expect(page.locator('[data-inventory-item]')).toHaveCount(6);
  await expect(page.locator('[data-inventory-item="poha"]')).toContainText('2 carried');
  await expect(page.locator('[data-inventory-item="groceries"]')).toContainText('3 meals');
  await expect(page.locator('[data-inventory-item="coffee"] .product-sprite')).toBeVisible();
  await expect(page.locator('[data-inventory-item="pizza"]')).toHaveCount(0);
  await expect(page.locator('[data-inventory-item="medicine"]')).toContainText('Not edible');
  await expect(page.locator('[data-inventory-item="unknown_supply"]')).toContainText('Not edible');
  await expect(page.locator('[data-inventory-item="petfood"]')).toContainText('Use Pets to feed');
  await expect(page.locator('[data-inventory-item="medicine"] [data-action="eat"], [data-inventory-item="unknown_supply"] [data-action="eat"], [data-inventory-item="petfood"] [data-action="eat"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__INVENTORY_TEST__.commands)).toEqual([]);
  await page.screenshot({ path: 'test-results/inventory-' + test.info().project.name + '.png', animations: 'disabled', scale: 'css' });
  await page.getByRole('button', { name: 'Drink Coffee', exact: true }).click();
  const coffee = await page.evaluate(() => {
    const t = (window as any).__INVENTORY_TEST__;
    return { commands: t.commands, inventory: t.player.inventory, hunger: t.player.needs.hunger, energy: t.player.needs.energy };
  });
  expect(coffee.commands).toEqual([{ type: 'eat', item: 'coffee' }]);
  expect(coffee.inventory).toMatchObject({ poha: 2, coffee: 0, groceries: 3, medicine: 2, petfood: 4, unknown_supply: 1 });
  expect(coffee.hunger).toBe(32); expect(coffee.energy).toBe(40);
  await expect(page.locator('[data-inventory-item="coffee"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Eat Home-cooked meal', exact: true }).click();
  await expect(page.locator('[data-inventory-item="groceries"]')).toContainText('2 meals');
  expect(await page.evaluate(() => (window as any).__INVENTORY_TEST__.player.inventory.poha)).toBe(2);
  expect(errors).toEqual([]);
});

test('Inventory shows eating availability and still allows coffee at full hunger', async ({ page }) => {
  await mountInventory(page);
  for (const [setting, message] of [
    ['paused', 'Resume time to eat carried food.'], ['disconnected', 'Reconnect to eat carried food.'],
    ['custody', 'Food is unavailable while in custody.'], ['hospital', 'Finish hospital treatment before eating.'],
    ['emergency', 'Finish hospital treatment before eating.'],
  ]) {
    await page.evaluate(key => {
      const t = (window as any).__INVENTORY_TEST__;
      t.connection = key === 'disconnected' ? 'reconnecting' : 'connected';
      t.sim.state.speed = key === 'paused' ? 0 : 1;
      t.player.jailUntil = key === 'custody' ? t.sim.state.minutes + 60 : 0;
      t.player.hospitalUntil = key === 'hospital' ? t.sim.state.minutes + 60 : 0;
      t.player.needs.health = key === 'emergency' ? 5 : 100;
      t.emit();
    }, setting);
    await expect(page.locator('#phone-content [role="status"]')).toHaveText(message);
    await expect(page.getByRole('button', { name: 'Drink Coffee', exact: true })).toBeDisabled();
  }
  expect(await page.evaluate(() => (window as any).__INVENTORY_TEST__.commands)).toEqual([]);
  await page.evaluate(() => {
    const t = (window as any).__INVENTORY_TEST__;
    t.connection = 'connected'; t.sim.state.speed = 1; t.player.jailUntil = 0; t.player.hospitalUntil = 0;
    t.player.needs.hunger = 100; t.player.needs.health = 100; t.emit();
  });
  await expect(page.getByRole('button', { name: 'Drink Coffee', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Drink Coffee', exact: true }).click();
  expect(await page.evaluate(() => {
    const t = (window as any).__INVENTORY_TEST__;
    return { hunger: t.player.needs.hunger, energy: t.player.needs.energy, coffee: t.player.inventory.coffee };
  })).toEqual({ hunger: 100, energy: 40, coffee: 0 });
});

test('empty Inventory offers food and supply routes without an Eat action', async ({ page }) => {
  await mountInventory(page);
  await page.evaluate(() => {
    const t = (window as any).__INVENTORY_TEST__; t.player.inventory = {}; t.emit();
  });
  await expect(page.getByRole('heading', { name: 'No carried food.', exact: true })).toBeVisible();
  await expect(page.locator('#phone-content [data-action="eat"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Order food', exact: true }).click();
  await expect(page.locator('#phone-app-title')).toHaveText('Food');
});


test('delivered food remains in Inventory after movement until its own Eat button is used', async ({ page }) => {
  await mountInventory(page);
  const delivered = await page.evaluate(async () => {
    const t = (window as any).__INVENTORY_TEST__;
    for (const n of Object.values(t.sim.state.npcs) as any[]) n.lastMeal = 999;
    Object.assign(t.sim.state.npcs.sunita, { zone: 'cafe', x: 5, y: 5 });
    Object.assign(t.sim.state.npcs.food_courier, { zone: 'cafe', x: 6, y: 8 });
    const load = new Function('path', 'return import(path)'), {foodDeliveryQuote} = await load('/shared/restaurant.ts');
    const cash = t.player.cash, quotedFee = foodDeliveryQuote(t.player).fee;
    t.sim.command(t.player.id, { type: 'foodOrder', item: 'pizza', quantity: 2 });
    const order = t.sim.state.foodOrders.find((o: any) => o.customerId === t.player.id);
    for (let i = 0; i < 720 && order.status !== 'delivered'; i++) t.sim.tick(.25);
    t.emit();
    return { status: order.status, pizza: t.player.inventory.pizza, cash: t.player.cash, expectedCash: cash - 280 - quotedFee };
  });
  expect(delivered.status).toBe('delivered'); expect(delivered.pizza).toBe(2);
  expect(delivered.cash).toBe(delivered.expectedCash);
  await expect(page.locator('[data-inventory-item="pizza"]')).toContainText('2 carried');
  await page.getByRole('button', { name: 'Close phone', exact: true }).click();
  const afterMovement = await page.evaluate(() => {
    const t = (window as any).__INVENTORY_TEST__, poha = t.player.inventory.poha;
    // These are the same non-zero movement commands sent by the WASD input path.
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      t.sim.command(t.player.id, { type: 'move', dx, dy }); t.sim.tick(.2);
    }
    t.sim.command(t.player.id, { type: 'move', dx: 0, dy: 0 }); t.emit();
    return { pizza: t.player.inventory.pizza, poha: t.player.inventory.poha, expectedPoha: poha };
  });
  expect(afterMovement.pizza).toBe(2); expect(afterMovement.poha).toBe(afterMovement.expectedPoha);
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await expect(page.locator('[data-inventory-item="pizza"]')).toContainText('2 carried');
  await page.getByRole('button', { name: 'Eat Margherita pizza', exact: true }).click();
  await expect(page.locator('[data-inventory-item="pizza"]')).toContainText('1 carried');
  expect(await page.evaluate(() => (window as any).__INVENTORY_TEST__.player.cash)).toBe(delivered.cash);
});
