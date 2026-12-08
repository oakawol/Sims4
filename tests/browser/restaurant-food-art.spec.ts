import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';
import { Simulation } from '../../shared/sim';

test('every restaurant order uses the same dish artwork as the phone and dine-in menu', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const sim = new Simulation(); sim.addPlayer('food-art-preview', 'Restaurant visitor', 'male');
  sim.state.hostId = 'food-art-preview'; sim.state.speed = 0;
  await page.route('**/api/rooms', route => route.fulfill({ status: 201, json: {
    roomId: 'FOODART', code: 'FOODART', playerId: 'food-art-preview', token: 'food-art-preview',
  } }));
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/, () => {});
  await page.routeWebSocket('**/ws?token=food-art-preview', route => {
    route.send(JSON.stringify({ type: 'snapshot', state: sim.state, playerId: 'food-art-preview' }));
  });
  await page.goto('/'); await openNewSave(page);
  await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors?.has(app.api.getPlayerId());
  });

  const menu = await page.evaluate(async (): Promise<{ id: string; path: string }[]> => {
    const load = new Function('path', 'return import(path)');
    const { FOOD_MENU } = await load('/shared/restaurant.ts');
    const app = (window as any).__INDORE__, api = app.api, scene = app.game.scene.getScene('town');
    // Keep the scene and UI on a private frozen snapshot, with no preview commands sent to the server.
    api.socket.onmessage = () => {};
    api.send = () => {};
    api.state = structuredClone(api.getState());
    const state = api.state, player = state.players[api.getPlayerId()];
    state.speed = 0; state.minutes = 500;
    for (const npc of Object.values(state.npcs) as any[]) npc.zone = npc.home;
    const seat = state.furniture.cafe.find((prop: any) => prop.kind === 'chair');
    const tableId = `cafe:table${seat.id.match(/seat(\d+)/)[1]}`;
    Object.assign(player, { zone: 'cafe', x: seat.x + (seat.w || 1) / 2, y: seat.y + (seat.h || 1) / 2 });
    Object.assign(state.npcs.sunita, { zone: 'cafe', x: 9, y: 13, facing: 'right' });
    state.dineInOrders = [{ id: 'art-preview', customerId: player.id, tableId, seatId: seat.id,
      item: '', price: 0, mealSlot: 0, status: 'choosing', createdAt: state.minutes, updatedAt: state.minutes }];
    for (const listener of api.listeners) listener({ state, playerId: player.id });
    scene.localMovement.receive(player, state, performance.now());
    scene.remoteMovement.receive([...Object.values(state.npcs), player], performance.now());
    // The menu groups dishes by category while the Food app uses its own category
    // sections. Compare the same per-item assets in stable order, not UI layout order.
    const items = [...FOOD_MENU].sort((a, b) => a.id.localeCompare(b.id));
    (window as any).__FOOD_ART_PREVIEW__ = { menu: items, tableId, seatId: seat.id };
    return items.map((item: any) => ({ id: item.id, path: `/assets/food/${item.id}.svg` }));
  });
  expect(menu).toHaveLength(18);
  await page.waitForFunction(() => (window as any).__INDORE__.game.scene.getScene('town').actors.has('sunita'));
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Food', exact: true }).click();
  const phonePaths = await page.locator('#phone-content [data-food-item] img[data-art-item]').evaluateAll(images =>
    images.map(image => ({ id: (image as HTMLElement).dataset.artItem, path: image.getAttribute('src') }))
      .sort((left, right) => left.id!.localeCompare(right.id!)));
  expect(phonePaths).toEqual(menu);
  await page.getByRole('button', { name: 'Sit and open dine-in menu', exact: true }).click();
  const dishes = page.locator('#restaurant-menu .dining-dish img[data-art-item]');
  await expect(dishes).toHaveCount(18);
  await expect.poll(() => dishes.evaluateAll(images => images.every(image => (image as HTMLImageElement).complete
    && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  expect(await dishes.evaluateAll(images => images.map(image => ({
    id: (image as HTMLElement).dataset.artItem, path: image.getAttribute('src'),
  })).sort((left, right) => left.id!.localeCompare(right.id!)))).toEqual(menu);

  // Compare actual pixels, so a correctly named texture with a generic meal inside also fails.
  const artwork = await page.evaluate(async () => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    const images = Array.from(document.querySelectorAll<HTMLImageElement>('#restaurant-menu .dining-dish img'));
    const pixels = (source: CanvasImageSource) => {
      const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 64;
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(source, 0, 0, 64, 64);
      return context.getImageData(0, 0, 64, 64).data;
    };
    return images.map(image => {
      const item = image.dataset.artItem!, key = `food-${item}`;
      if (!scene.textures.exists(key)) return { item, matches: false, visible: false };
      const actual = pixels(scene.textures.get(key).getSourceImage()), expected = pixels(image);
      return { item, matches: actual.every((channel, index) => channel === expected[index]),
        visible: actual.some((channel, index) => index % 4 === 3 && channel > 0) };
    });
  });
  expect(artwork.sort((a, b) => a.item.localeCompare(b.item))).toEqual(menu.map(({ id }) => ({ item: id, matches: true, visible: true })));
  await page.getByRole('button', { name: 'Close dine-in menu', exact: true }).click();

  const rendered = await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const { drawDiningService } = await load('/client/restaurant-art.ts');
    const app = (window as any).__INDORE__, scene = app.game.scene.getScene('town'), state = app.api.state;
    const preview = (window as any).__FOOD_ART_PREVIEW__, waiter = scene.actors.get('sunita');
    const order = state.dineInOrders[0], samples: any[] = [];
    const draw = (zone = 'cafe') => drawDiningService(scene, state, zone, scene.actors, scene.diningPlates);
    let lastPlate: any;
    for (const item of preview.menu) {
      Object.assign(order, { item: item.id, price: item.price, waiterId: 'sunita', status: 'serving' });
      delete order.servedAt;
      draw();
      const plate = scene.diningPlates.get(order.id), image = plate.getByName('meal');
      const carried = { texture: image.texture.key, state: plate.getData('serviceState'),
        atWaiter: plate.x === waiter.x + 9 && plate.y === waiter.y - 10 };
      const updatedInPlace = !lastPlate || plate === lastPlate;
      Object.assign(order, { status: 'served', servedAt: state.minutes });
      draw();
      const served = { texture: image.texture.key, state: plate.getData('serviceState'),
        samePlate: scene.diningPlates.get(order.id) === plate, sameImage: plate.getByName('meal') === image };
      order.status = 'eating'; draw();
      samples.push({ item: item.id, artPath: plate.getData('artPath'), carried, served,
        eatingTexture: image.texture.key, width: image.displayWidth, height: image.displayHeight, updatedInPlace });
      lastPlate = plate;
    }
    // A cart renders one matching image for every ordered dish, plus a badge
    // for each repeated portion, all on the same carried/table plate.
    const cartItems = [{ item: 'dosa', quantity: 2 }, { item: 'water', quantity: 1 }, { item: 'samosa', quantity: 3 }];
    Object.assign(order, { item: 'dosa', items: cartItems, waterQuantity: 0, status: 'serving', waiterId: 'sunita' });
    draw();
    const cartPlate = scene.diningPlates.get(order.id);
    const cartImages = cartPlate.list.filter((child: any) => child.name === 'meal' || child.name.startsWith('meal-'))
      .filter((child: any) => child.type === 'Image').map((child: any) => ({ name: child.name, texture: child.texture.key }));
    const quantityBadges = cartPlate.list.filter((child: any) => child.name.startsWith('meal-count-'))
      .map((child: any) => ({ name: child.name, text: child.text }));
    const multiItemCart = { itemData: cartPlate.getData('items'), artPath: cartPlate.getData('artPath'), cartImages, quantityBadges };
    delete order.items;
    Object.assign(order, { item: 'poha', waterQuantity: 1, status: 'serving', waiterId: 'sunita' });
    draw();
    const bundlePlate = scene.diningPlates.get(order.id), water = bundlePlate.getByName('water');
    const bundle = { carried: water?.visible && water.texture.key === 'food-water',
      separate: water !== bundlePlate.getByName('meal') };
    Object.assign(order, { status: 'served', servedAt: state.minutes }); draw();
    const servedWater = scene.diningPlates.get(order.id).getByName('water') === water && water.visible;
    order.waterQuantity = 0; draw();
    const legacyMealOnly = !water.visible && scene.diningPlates.get(order.id).getByName('meal').visible;
    const hidden = ['choosing', 'seated', 'ordered', 'preparing', 'ready', 'completed', 'cancelled', 'rejected', 'leaving'].map(status => {
      Object.assign(order, { status: 'served', servedAt: state.minutes }); draw();
      order.status = status; draw();
      return { status, plates: scene.diningPlates.size };
    });
    order.status = 'served'; delete order.servedAt; draw();
    const unserved = scene.diningPlates.size;
    Object.assign(order, { status: 'serving', waiterId: 'missing-waiter' }); draw();
    const missingWaiter = scene.diningPlates.size;
    Object.assign(order, { status: 'served', servedAt: state.minutes }); draw();
    const beforeExit = scene.diningPlates.size;
    draw('town');
    return { samples, multiItemCart, bundle, servedWater, legacyMealOnly, hidden, unserved, missingWaiter, beforeExit, afterExit: scene.diningPlates.size };
  });
  expect(rendered.samples).toEqual(menu.map(({ id, path }) => ({
    item: id, artPath: path,
    carried: { texture: `food-${id}`, state: 'carried', atWaiter: true },
    served: { texture: `food-${id}`, state: 'table', samePlate: true, sameImage: true },
    eatingTexture: `food-${id}`, width: 20, height: 20, updatedInPlace: true,
  })));
  expect(rendered.hidden.every((sample: any) => sample.plates === 0)).toBe(true);
  expect(rendered.multiItemCart).toEqual({
    itemData: [{ item: 'dosa', quantity: 2 }, { item: 'water', quantity: 1 }, { item: 'samosa', quantity: 3 }],
    artPath: '/assets/food/dosa.svg',
    cartImages: [{ name: 'meal', texture: 'food-dosa' }, { name: 'meal-water-1', texture: 'food-water' }, { name: 'meal-samosa-2', texture: 'food-samosa' }],
    quantityBadges: [{ name: 'meal-count-0', text: '2' }, { name: 'meal-count-2', text: '3' }],
  });
  expect(rendered.bundle).toEqual({ carried: true, separate: true });
  expect(rendered.servedWater).toBe(true); expect(rendered.legacyMealOnly).toBe(true);
  expect(rendered.unserved).toBe(0); expect(rendered.missingWaiter).toBe(0);
  expect(rendered.beforeExit).toBe(1); expect(rendered.afterExit).toBe(0);

  // Render all dishes together through the scene's normal update loop as a visual review artifact.
  await page.evaluate(() => {
    const app = (window as any).__INDORE__, scene = app.game.scene.getScene('town'), state = app.api.state;
    const preview = (window as any).__FOOD_ART_PREVIEW__, seats = state.furniture.cafe.filter((prop: any) => prop.kind === 'chair');
    const diners = Object.values(state.npcs).filter((npc: any) => npc.workplace !== 'cafe') as any[];
    state.dineInOrders = preview.menu.map((item: any, index: number) => {
      const seat = seats[index], diner = diners[index];
      Object.assign(diner, { zone: 'cafe', x: seat.x + (seat.w || 1) / 2, y: seat.y + (seat.h || 1) / 2,
        facing: ({ 0: 'down', 90: 'left', 180: 'up', 270: 'right' } as any)[seat.rotation || 0] });
      return { id: `food-art-${item.id}`, customerId: diner.id, item: item.id, price: item.price,
        waterQuantity: item.category === 'Drinks' ? 0 : 1,
        tableId: `cafe:table${seat.id.match(/seat(\d+)/)[1]}`, seatId: seat.id, mealSlot: 0,
        status: 'eating', createdAt: state.minutes, updatedAt: state.minutes, servedAt: state.minutes, paidAt: state.minutes };
    });
    app.api.listeners.forEach((listener: Function) => listener({state,playerId:app.api.getPlayerId()}));
    scene.remoteMovement.receive([...Object.values(state.npcs), ...Object.values(state.players)], performance.now());
    document.querySelector<HTMLElement>('#ui')!.style.display = 'none';
  });
  await page.waitForFunction(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return scene.diningPlates.size === 18 && [...scene.diningPlates.values()].every((plate: any) =>
      plate.getByName('meal').texture.key === `food-${plate.getData('item')}`);
  });
  if (test.info().project.name === 'desktop') await page.screenshot({ path: 'artifacts/restaurant-food-sprites-desktop.png', animations: 'disabled' });
  expect(errors).toEqual([]);
});
