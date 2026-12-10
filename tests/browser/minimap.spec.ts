import { openNewSave } from './startup';
import { expect, test, type Page } from '@playwright/test';

async function privateNavigationFixture(page: Page) {
  await page.goto('/'); await openNewSave(page);
  await page.getByLabel('Your name').fill('Navigation tester');
  await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors.has(app.api.getPlayerId());
  });
  await page.evaluate(() => (window as any).__INDORE__.api.send({ type: 'time', speed: 0 }));
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 0);
  await page.evaluate(() => {
    const app = (window as any).__INDORE__, api = app.api;
    // Local rendering fixture: preserve the server town and never transmit preview positions.
    api.socket.onmessage = () => {}; api.send = () => {};
    api.state = structuredClone(api.getState());
    const state = api.state, player = state.players[api.getPlayerId()];
    Object.assign(player, { zone: 'town', x: 80, y: 27, facing: 'left', role: 'courier', job: 'Delivery rider', workplace: 'garage', activity: 'Planning a delivery route' });
    for (const actor of Object.values(state.npcs) as any[]) actor.zone = actor.home;
    (window as any).__NAVIGATION_SNAPSHOT__ = () => {
      for (const listener of api.listeners) listener({ state: api.state, playerId: api.getPlayerId() });
    };
    (window as any).__NAVIGATION_SNAPSHOT__();
    document.querySelector('#world-notices')!.replaceChildren();
  });
  await expect(page.locator('#hud-minimap')).toHaveAttribute('data-zone', 'town');
}

async function openPhoneHome(page: Page) {
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  const home = page.locator('.phone-app-header [data-action="phone-home"]');
  if (await home.isVisible()) await home.click();
}

async function openTownMap(page: Page) {
  await openPhoneHome(page);
  await page.getByRole('button', { name: 'Indore Maps', exact: true }).click();
}

test('HUD minimap shares home, work, delivery and cleared pins with the phone and town map', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await privateNavigationFixture(page);
  const minimap = page.locator('#hud-minimap');
  await expect(minimap).toBeVisible();
  await expect(minimap.locator('.minimap-actions')).toHaveCount(0);
  await expect(minimap.getByRole('button', { name: 'Navigate to work', exact: true })).toHaveCount(0);
  const placement = await page.evaluate(() => {
    const mini = document.querySelector('#hud-minimap')!.getBoundingClientRect();
    const overlapping = ['.time-pill','.balance-pill','.town-ribbon','.life-card','.touchpad','.touch-actions','.game-footer'].filter(selector => {
      const rect = document.querySelector(selector)!.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.x < mini.right && rect.right > mini.x && rect.y < mini.bottom && rect.bottom > mini.y;
    });
    const canvas = document.querySelector<HTMLCanvasElement>('#hud-minimap canvas')!;
    return { overlapping, width: canvas.width, height: canvas.height };
  });
  if (test.info().project.name === 'mobile') expect(placement.overlapping).toEqual([]);
  expect(placement.width).toBeGreaterThan(0); expect(placement.height).toBeGreaterThan(0);

  await openTownMap(page);
  const shortcuts = page.locator('#phone-content .map-shortcuts');
  await expect(shortcuts).toBeVisible();
  await shortcuts.getByRole('button', { name: 'Work', exact: true }).click();
  await expect(page.locator('#phone-wrap')).toBeHidden();
  await expect(minimap.locator('.minimap-destination')).toContainText('Patel Motors');
  await openTownMap(page);
  await page.locator('#phone-content .map-shortcuts').getByRole('button', { name: 'Home', exact: true }).click();
  await expect(minimap.locator('.minimap-destination')).toContainText('Aangan Rental Apartments');
  await page.waitForFunction(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return scene.waypoint?.buildingId === 'playerhome' && scene.minimap.view.route.length > 1;
  });
  await expect(minimap.locator('.minimap-distance')).toContainText('steps');

  await openTownMap(page);
  await page.locator('#phone-content .map-shortcuts').getByRole('button', { name: 'Work', exact: true }).click();
  await expect(minimap.locator('.minimap-destination')).toContainText('Patel Motors');
  const workplace = await page.evaluate(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return { waypoint: scene.waypoint, route: scene.minimap.view.route.length, position: scene.minimap.view.player };
  });
  expect(workplace.waypoint).toMatchObject({ buildingId: 'garage', followJob: true, kind: 'work' });
  expect(workplace.route).toBeGreaterThan(1); expect(workplace.position).toMatchObject({ x: 80, y: 27, facing: 'left' });
  await page.screenshot({ path: `artifacts/minimap-town-${test.info().project.name}.png`, animations: 'disabled' });

  await page.evaluate(() => {
    const app = (window as any).__INDORE__;
    app.api.state.players[app.api.getPlayerId()].delivery = 'grocer';
    (window as any).__NAVIGATION_SNAPSHOT__();
  });
  await expect(minimap.locator('.minimap-destination')).toContainText('Delivery · Gupta Kirana');
  await openPhoneHome(page);
  await page.getByRole('button', { name: 'WorkPlace', exact: true }).click();
  await page.locator('#phone-content .current-job [data-action="waypoint"][data-follow-job="true"]').click();
  await expect(minimap.locator('.minimap-destination')).toContainText('Delivery · Gupta Kirana');
  await page.waitForFunction(() => (window as any).__INDORE__.game.scene.getScene('town').waypoint?.buildingId === 'grocer');

  await openTownMap(page);
  await expect(minimap).toBeHidden();
  await expect(page.locator('[data-map-destination]')).toContainText('Gupta Kirana');
  await expect(page.locator('[data-map-waypoint]')).toHaveCount(1);
  const agreement = await page.evaluate(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town'), marker = document.querySelector('[data-map-waypoint]')!;
    return { x: Number(marker.getAttribute('cx')), y: Number(marker.getAttribute('cy')), waypoint: scene.waypoint };
  });
  expect(agreement.x).toBe(agreement.waypoint.x); expect(agreement.y).toBe(agreement.waypoint.y);
  await page.locator('.place-row[data-id="cafe"]').click();
  await expect(page.locator('#phone-wrap')).toBeHidden();
  await expect(minimap.locator('.minimap-destination')).toContainText('Aangan Family Restaurant');
  await page.waitForFunction(() => (window as any).__INDORE__.game.scene.getScene('town').waypoint?.buildingId === 'cafe');

  await page.evaluate(() => {
    const app = (window as any).__INDORE__;
    delete app.api.state.players[app.api.getPlayerId()].delivery;
    (window as any).__NAVIGATION_SNAPSHOT__();
  });
  await expect(minimap.locator('.minimap-destination')).toContainText('Aangan Family Restaurant');
  await page.getByRole('button', { name: 'Clear navigation destination', exact: true }).click();
  await expect(minimap).not.toHaveClass(/has-destination/);
  await page.waitForFunction(() => !(window as any).__INDORE__.game.scene.getScene('town').waypoint);

  await page.getByRole('button', { name: 'Expand minimap to town map', exact: true }).click();
  await expect(minimap).toBeHidden();
  const returnToStreet = page.getByRole('button', { name: 'Return to street', exact: true });
  await expect(returnToStreet).toHaveAttribute('aria-pressed','true');
  await returnToStreet.click();
  await expect(minimap).toBeVisible();
  expect(errors).toEqual([]);
});

test('minimap switches to the saved local floor plan and follows the player and indoor pin', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await privateNavigationFixture(page);
  await page.evaluate(() => {
    const app = (window as any).__INDORE__, player = app.api.state.players[app.api.getPlayerId()];
    Object.assign(player, { zone: 'cafe', x: 16, y: 24, facing: 'up' });
    app.api.state.furniture.cafe.push({ id:'preview-nav-table',kind:'table',name:'Private test table',x:27,y:12,w:2,h:2 });
    (window as any).__NAVIGATION_SNAPSHOT__();
    window.dispatchEvent(new CustomEvent('waypoint',{detail:{x:9,y:12,zone:'cafe',kind:'pin',label:'Meet at the aisle'}}));
  });
  const minimap = page.locator('#hud-minimap');
  await expect(minimap).toHaveAttribute('data-zone','cafe');
  await expect(minimap.locator('.minimap-title')).toHaveText('Aangan Family Restaurant');
  await expect(minimap.locator('.minimap-destination')).toContainText('Meet at the aisle');
  await page.waitForFunction(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town'), view = scene.minimap.view;
    return view?.zone === 'cafe' && view.route.length > 1;
  });
  const local = await page.evaluate(() => {
    const app = (window as any).__INDORE__, view = app.game.scene.getScene('town').minimap.view;
    return { width:view.width,height:view.height,player:view.player,pin:view.waypoint,last:view.route.at(-1),props:view.props.map((p:any)=>p.id) };
  });
  expect(local).toMatchObject({width:32,height:26,player:{x:16,y:24,facing:'up'},pin:{x:9,y:12},last:{x:9,y:12}});
  expect(local.props).toContain('preview-nav-table');
  await page.screenshot({path:`artifacts/minimap-interior-${test.info().project.name}.png`,animations:'disabled'});
  await page.evaluate(() => {
    const app = (window as any).__INDORE__, player = app.api.state.players[app.api.getPlayerId()];
    Object.assign(player,{x:18,y:24,facing:'right'});
    (window as any).__NAVIGATION_SNAPSHOT__();
  });
  await page.waitForFunction(() => {
    const view = (window as any).__INDORE__.game.scene.getScene('town').minimap.view;
    return Math.abs(view.player.x-18)<.05 && view.player.facing === 'right';
  });
  expect(errors).toEqual([]);
});


test('ordinary street and HUD clicks preserve empty or deliberately selected map destinations', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await privateNavigationFixture(page);
  const waypoint = () => page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').waypoint);
  const tapStreet = async () => {
    const point = await page.evaluate(() => {
      for (const fy of [.55, .65, .45]) for (const fx of [.8, .5, .3]) {
        const x = innerWidth * fx, y = innerHeight * fy;
        if (document.elementFromPoint(x, y)?.closest('#game')) return { x, y };
      }
      return undefined;
    });
    expect(point).toBeDefined();
    const { x, y } = point!;
    if (test.info().project.name === 'mobile') await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  await tapStreet();
  expect(await waypoint()).toBeUndefined();
  await openTownMap(page);
  await page.locator('#phone-content .map-shortcuts').getByRole('button', { name: 'Home', exact: true }).click();
  const selected = await waypoint();
  expect(selected).toMatchObject({ buildingId: 'playerhome' });
  await tapStreet();
  expect(await waypoint()).toEqual(selected);
  await page.locator('.life-card').click();
  expect(await waypoint()).toEqual(selected);
  await page.getByRole('button', { name: 'Clear navigation destination', exact: true }).click();
  await tapStreet();
  expect(await waypoint()).toBeUndefined();
  expect(errors).toEqual([]);
});

test('minimizes the HUD to a right-side minimap and expands it again', async ({ page }) => {
  await privateNavigationFixture(page);
  const hud = page.locator('.player-hud');
  const minimap = page.locator('#hud-minimap');
  await expect(minimap).toBeVisible();
  await expect(page.locator('.life-card')).toBeVisible();
  await page.getByRole('button', { name: 'Minimize HUD', exact: true }).click();
  await expect(hud).toHaveClass(/minimized/);
  await expect(page.locator('.life-card')).toBeHidden();
  await expect(minimap.locator('.minimap-info')).toBeHidden();
  const collapsed = await minimap.boundingBox();
  const viewport = page.viewportSize()!;
  expect(collapsed).toBeTruthy();
  expect(collapsed!.x + collapsed!.width).toBeGreaterThan(viewport.width * 0.75);
  await page.screenshot({ path: `artifacts/minimap-minimized-${test.info().project.name}.png`, animations: 'disabled' });
  await page.getByRole('button', { name: 'Expand HUD', exact: true }).click();
  await expect(hud).not.toHaveClass(/minimized/);
  await expect(page.locator('.life-card')).toBeVisible();
  await expect(minimap.locator('.minimap-info')).toBeVisible();
  const expanded = await minimap.boundingBox();
  expect(expanded!.x).toBeLessThan(viewport.width * 0.5);
});
