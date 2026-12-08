import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('restaurant has upright seats, seated diners, physical meals and quiet activity labels', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'Full-room visual audit uses the desktop camera.');
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await openNewSave(page); await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors?.has(app.api.getPlayerId());
  });
  await page.evaluate(() => (window as any).__INDORE__.api.send({ type: 'time', speed: 0 }));
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 0);
  const expected = await page.evaluate(() => {
    const app = (window as any).__INDORE__, api = app.api, scene = app.game.scene.getScene('town');
    // Render a private cloned snapshot: no preview positions are sent to the server.
    api.socket.onmessage = () => {}; api.state = structuredClone(api.getState());
    const state = api.state, props = state.furniture.cafe, player = state.players[api.getPlayerId()];
    const seats = props.filter((p: any) => p.kind === 'chair'), tables = props.filter((p: any) => p.kind === 'table');
    Object.assign(player, { zone: 'cafe', x: 16, y: 24, activity: 'Restaurant visitor' });
    for (const actor of Object.values(state.npcs) as any[]) actor.zone = actor.home;
    const diners = Object.values(state.npcs).filter((actor: any) => actor.workplace !== 'cafe') as any[];
    state.dineInOrders = [];
    for (let i = 0; i < 12; i++) {
      const seat = seats[i < 4 ? i : (i - 3) * 4], diner = diners[i];
      const table = tables.find((p: any) => p.id === `cafe:table${seat.id.match(/seat(\d+)/)[1]}`);
      const facing = ({ 0: 'down', 90: 'left', 180: 'up', 270: 'right' } as any)[seat.rotation || 0];
      Object.assign(diner, { zone: 'cafe', x: seat.x + (seat.w || 1) / 2, y: seat.y + (seat.h || 1) / 2, facing, activity: 'Sitting at table · Waiting for service' });
      const status = i % 3 === 0 ? 'eating' : i % 3 === 1 ? 'preparing' : 'seated';
      state.dineInOrders.push({ id: `preview-${i}`, customerId: diner.id, seatId: seat.id, tableId: table.id, item: 'poha', price: 25, mealSlot: 0, status, createdAt: state.minutes, updatedAt: state.minutes, ...(status === 'eating' ? { servedAt: state.minutes, paidAt: state.minutes } : {}) });
    }
    const waiter = state.npcs.sunita, chef = state.npcs.priya;
    Object.assign(waiter, { zone: 'cafe', x: 9, y: 13, facing: 'right', activity: 'Carrying a freshly prepared meal to a table', speech: { text: 'Go away, poor!', until: state.minutes + 3 } });
    Object.assign(chef, { zone: 'cafe', x: 7, y: 4, facing: 'up', activity: 'Preparing a restaurant meal at the stove' });
    const carry = state.dineInOrders.find((o: any) => o.status === 'preparing'); carry.status = 'serving'; carry.waiterId = waiter.id;
    scene.state = state; scene.overview = false; scene.selected = diners[0].id;
    scene.localMovement.receive(player, state, performance.now());
    scene.remoteMovement.receive([...Object.values(state.npcs), player], performance.now());
    scene.setZone('cafe'); document.querySelector<HTMLElement>('#ui')!.style.display = 'none';
    (window as any).__RESTAURANT_PREVIEW__ = { diners: diners.slice(0, 12).map(a => a.id), carryId: carry.id, first: diners[0].id };
    return { plates: state.dineInOrders.filter((o: any) => o.status === 'eating').length + 1, carryId: carry.id, chairs: seats.length, tables: tables.length };
  });
  expect(expected.tables).toBe(9); expect(expected.chairs).toBe(36);
  await page.waitForFunction(count => (window as any).__INDORE__.game.scene.getScene('town').diningPlates.size === count, expected.plates);
  const rendered = await page.evaluate(() => {
    const app = (window as any).__INDORE__, scene = app.game.scene.getScene('town'), preview = (window as any).__RESTAURANT_PREVIEW__;
    const chairs = scene.staticObjects.filter((object: any) => object.getData?.('kind') === 'dining-chair');
    return {
      chairAngles: chairs.map((chair: any) => chair.angle), facings: [...new Set(chairs.map((chair: any) => chair.getData('facing')))].sort(),
      seated: preview.diners.every((id: string) => scene.actors.get(id).texture.key.startsWith('lime-sit')),
      thoughts: [...scene.thoughts.values()].filter((thought: any) => thought.visible).length,
      speech: scene.speeches.get('sunita').visible && scene.speeches.get('sunita').text,
      carried: scene.diningPlates.get(preview.carryId).getData('serviceState'),
    };
  });
  expect(rendered.chairAngles).toEqual(Array(36).fill(0));
  expect(rendered.facings).toEqual(['down', 'left', 'right', 'up']);
  expect(rendered.seated).toBe(true); expect(rendered.thoughts).toBe(0);
  expect(rendered.carried).toBe('carried'); expect(rendered.speech).toBe('Go away, poor!');
  await page.screenshot({ path: 'test-results/restaurant-dining-desktop.png', animations: 'disabled' });
  await page.evaluate(() => {
    const app = (window as any).__INDORE__;
    app.api.state.minutes += 4; app.api.state.dineInOrders.forEach((order: any) => order.status = 'completed');
  });
  await page.waitForFunction(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return scene.diningPlates.size === 0 && !scene.speeches.get('sunita').visible;
  });
  // The restaurant exception must leave normal activity labels in other buildings.
  await page.evaluate(() => {
    const app = (window as any).__INDORE__, state = app.api.state, scene = app.game.scene.getScene('town');
    const player = state.players[app.api.getPlayerId()], id = (window as any).__RESTAURANT_PREVIEW__.first, npc = state.npcs[id];
    Object.assign(player, { zone: 'home_office', x: 12, y: 14 });
    Object.assign(npc, { zone: 'home_office', x: 12, y: 13, activity: 'Waiting for a friend at home' });
    scene.localMovement.receive(player, state, performance.now());
    scene.remoteMovement.receive([...Object.values(state.npcs), player], performance.now()); scene.setZone('home_office');
  });
  await page.waitForFunction(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return scene.thoughts.get((window as any).__RESTAURANT_PREVIEW__.first)?.visible;
  });
  expect(errors).toEqual([]);
});
