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

test('HUD minimap shares home, work, delivery and cleared pins with the phone and town map', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await privateNavigationFixture(page);
  const minimap = page.locator('#hud-minimap');
  await expect(minimap).toBeVisible();
  await expect(page.getByRole('button', { name: 'Navigate to work', exact: true })).toBeEnabled();
  const placement = await page.evaluate(() => {
    const mini = document.querySelector('#hud-minimap')!.getBoundingClientRect();
    const overlapping = ['.time-pill','.balance-pill','.town-ribbon','.life-card','.touchpad','.touch-actions','.game-footer'].filter(selector => {
      const rect = document.querySelector(selector)!.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.x < mini.right && rect.right > mini.x && rect.y < mini.bottom && rect.bottom > mini.y;
    });
    const canvas = document.querySelector<HTMLCanvasElement>('#hud-minimap canvas')!;
    return { overlapping, width: canvas.width, height: canvas.height };
  });
  expect(placement.overlapping).toEqual([]); expect(placement.width).toBeGreaterThan(0); expect(placement.height).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Navigate home', exact: true }).click();
  await expect(minimap.locator('.minimap-destination')).toContainText('Aangan Rental Apartments');
  await page.waitForFunction(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return scene.waypoint?.buildingId === 'playerhome' && scene.minimap.view.route.length > 1;
  });
  await expect(minimap.locator('.minimap-distance')).toContainText('steps');

  await page.getByRole('button', { name: 'Navigate to work', exact: true }).click();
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
  await expect(page.getByRole('button', { name: 'Navigate to delivery destination', exact: true })).toBeVisible();
  await expect(minimap.locator('.minimap-destination')).toContainText('Delivery · Gupta Kirana');
  await page.waitForFunction(() => (window as any).__INDORE__.game.scene.getScene('town').waypoint?.buildingId === 'grocer');

  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Town map', exact: true }).click();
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

  await page.getByRole('button', { name: 'Navigate to delivery destination', exact: true }).click();
  await page.evaluate(() => {
    const app = (window as any).__INDORE__;
    delete app.api.state.players[app.api.getPlayerId()].delivery;
    (window as any).__NAVIGATION_SNAPSHOT__();
  });
  await expect(minimap.locator('.minimap-destination')).toContainText('Work · Patel Motors');
  await expect(page.getByRole('button', { name: 'Navigate to work', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear navigation destination', exact: true }).click();
  await expect(minimap).not.toHaveClass(/has-destination/);
  await page.waitForFunction(() => !(window as any).__INDORE__.game.scene.getScene('town').waypoint);

  await page.getByRole('button', { name: 'Expand minimap to town map', exact: true }).click();
  await expect(minimap).toBeHidden();
  await expect(page.getByRole('button', { name: 'Town overview', exact: true })).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button', { name: 'Town overview', exact: true }).click();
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
