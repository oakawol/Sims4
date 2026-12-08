import { openNewSave } from './startup';
import { expect, test, type Page } from '@playwright/test';
import { TOWN } from '../../shared/world';

type TilePoint = { x: number; y: number };

async function readableMapLabels(page: Page) {
  const labels = await page.evaluate(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return scene.overviewLabels.map((label: any) => ({
      buildingId: label.getData('buildingId'), text: label.text, lines: label.getWrappedText(label.text),
      screenFontSize: Number.parseFloat(label.style.fontSize) * label.scaleX * scene.cameras.main.zoom,
      screenHeight: label.height * label.scaleY * scene.cameras.main.zoom,
    }));
  });
  expect(new Set(labels.map((label: any) => label.buildingId)).size).toBe(TOWN.buildings.length);
  for (const label of labels) {
    expect(label.text, label.buildingId).not.toMatch(/\.\.\.|…/);
    expect(label.text.trim().length, label.buildingId).toBeGreaterThan(2);
    expect(label.screenFontSize, label.buildingId).toBeGreaterThanOrEqual(11.99);
    expect(label.screenHeight, label.buildingId).toBeGreaterThanOrEqual(16);
    for (const word of label.text.split(/\s+/)) expect(label.lines.some((line: string) => line.includes(word)), `${label.buildingId}: ${word} is kept whole`).toBe(true);
  }
}

async function clickMapPoint(page: Page, point: TilePoint) {
  // Mobile uses a pannable map at a readable zoom. Reframe its camera only;
  // the click below still goes through the actual browser pointer and Phaser
  // coordinate conversion, without moving the authoritative resident.
  const reframed = await page.evaluate(({ x, y }) => {
    const { game } = (window as any).__INDORE__, camera = game.scene.getScene('town').cameras.main;
    const sx = camera.x + (x * 16 - camera.worldView.x) * camera.zoom, sy = camera.y + (y * 16 - camera.worldView.y) * camera.zoom;
    if (sx < 40 || sx > game.scale.width - 40 || sy < 140 || sy > game.scale.height - 110) {
      camera.centerOn(x * 16, y * 16);
      return true;
    }
    return false;
  }, point);
  if (reframed) await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const screen = await page.evaluate(({ x, y }) => {
    const { game } = (window as any).__INDORE__;
    const camera = game.scene.getScene('town').cameras.main;
    const canvas = game.canvas.getBoundingClientRect();
    return {
      x: canvas.left + (camera.x + (x * 16 - camera.worldView.x) * camera.zoom) * canvas.width / game.scale.width,
      y: canvas.top + (camera.y + (y * 16 - camera.worldView.y) * camera.zoom) * canvas.height / game.scale.height,
    };
  }, point);
  const viewport = page.viewportSize()!;
  expect(screen.x).toBeGreaterThan(0);
  expect(screen.x).toBeLessThan(viewport.width);
  expect(screen.y).toBeGreaterThan(0);
  expect(screen.y).toBeLessThan(viewport.height);
  if (test.info().project.name === 'mobile') await page.touchscreen.tap(screen.x, screen.y);
  else await page.mouse.click(screen.x, screen.y);
}

test('town map keeps place names readable and pins clicked terrain or building entrances', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  // Keep concurrent source edits from reloading this session; the game uses /ws.
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/, () => {});
  expect({ width: TOWN.width, height: TOWN.height }).toEqual({ width: 128, height: 104 });
  await page.goto('/'); await openNewSave(page);
  await page.getByLabel('Your name').fill('Map tester');
  await page.getByLabel('Town name').fill('Map navigation');
  await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => {
    const runtime = (window as any).__INDORE__;
    return runtime?.api.getState() && runtime.game.scene.getScene('town').actors.has(runtime.api.getPlayerId());
  });
  // Ordinary room clicks must not start navigation, even before a map is opened.
  await clickMapPoint(page, { x: 12, y: 8 });
  expect(await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').waypoint)).toBeUndefined();
  const overview = page.locator('.town-view-toggle');
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction(count => (window as any).__INDORE__.game.scene.getScene('town').overviewLabels.length === count, TOWN.buildings.length);
  await readableMapLabels(page);
  const framing = await page.evaluate(({ width, height }) => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return { zoom: scene.cameras.main.zoom,
      wholeTownFit: Math.min((scene.scale.width - 40) / (width * 16), (scene.scale.height - (window.innerWidth < 700 ? 196 : 170)) / (height * 16)) };
  }, { width: TOWN.width, height: TOWN.height });
  const initialZoom = framing.zoom;
  expect(initialZoom).toBeGreaterThan(framing.wholeTownFit);
  await page.screenshot({ path: `artifacts/map-default-${test.info().project.name}.png`, animations: 'disabled', scale: 'css' });
  await page.getByRole('button', { name: 'Fit whole town', exact: true }).click();
  await page.waitForFunction(zoom => (window as any).__INDORE__.game.scene.getScene('town').cameras.main.zoom < zoom, initialZoom);
  expect(await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').cameras.main.zoom)).toBeCloseTo(framing.wholeTownFit, 3);
  await readableMapLabels(page);
  await page.getByRole('button', { name: 'Reset map view', exact: true }).click();
  await page.waitForFunction(zoom => Math.abs((window as any).__INDORE__.game.scene.getScene('town').cameras.main.zoom - zoom) < .001, initialZoom);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.waitForFunction(zoom => (window as any).__INDORE__.game.scene.getScene('town').cameras.main.zoom > zoom, initialZoom);
  await readableMapLabels(page);
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await page.waitForFunction(zoom => (window as any).__INDORE__.game.scene.getScene('town').cameras.main.zoom <= zoom + .001, initialZoom);
  await readableMapLabels(page);
  const start = await page.evaluate(() => {
    const { api } = (window as any).__INDORE__, player = api.getState().players[api.getPlayerId()];
    return { x: player.x, y: player.y, zone: player.zone };
  });
  const point = { x: 89, y: 79 };
  await clickMapPoint(page, point);
  await page.waitForFunction(() => Boolean((window as any).__INDORE__.game.scene.getScene('town').waypoint));
  const pin = await page.evaluate(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return { waypoint: scene.waypoint, marker: { x: scene.marker?.x, y: scene.marker?.y, visible: scene.marker?.visible }, overview: scene.overview };
  });
  expect(pin.overview).toBe(true);
  expect(pin.waypoint.x).toBeCloseTo(point.x, 0);
  expect(pin.waypoint.y).toBeCloseTo(point.y, 0);
  expect(pin.waypoint.buildingId || '').toBe('');
  expect(pin.marker.visible).toBe(true);
  expect(pin.marker.x).toBeCloseTo(pin.waypoint.x * 16, 1);
  expect(pin.marker.y).toBeCloseTo(pin.waypoint.y * 16, 1);
  await page.evaluate(() => (window as any).__INDORE__.game.loop.sleep());
  try { await page.screenshot({ path: `test-results/map-${test.info().project.name}.png`, animations: 'disabled', scale: 'css' }); }
  finally { await page.evaluate(() => (window as any).__INDORE__.game.loop.wake()); }

  // The full-window canvas extends beyond the map camera into HUD gutters.
  // A click there must not use an off-viewport world coordinate as a new pin.
  const gutter = await page.evaluate(() => {
    const app = (window as any).__INDORE__, camera = app.game.scene.getScene('town').cameras.main;
    const canvas = app.game.canvas.getBoundingClientRect();
    for (const y of [camera.y - 2, camera.y + camera.height + 2]) {
      for (const fraction of [.5, .25, .75]) {
        const x = canvas.left + canvas.width * fraction, sy = canvas.top + y * canvas.height / app.game.scale.height;
        if (document.elementFromPoint(x, sy) === app.game.canvas) return { x, y: sy };
      }
    }
    return undefined;
  });
  expect(gutter).toBeDefined();
  if (test.info().project.name === 'mobile') await page.touchscreen.tap(gutter!.x, gutter!.y);
  else await page.mouse.click(gutter!.x, gutter!.y);
  expect(await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').waypoint)).toEqual(pin.waypoint);

  const beforePan = await page.evaluate(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return { x: scene.cameras.main.scrollX, y: scene.cameras.main.scrollY, waypoint: scene.waypoint };
  });
  const viewport = page.viewportSize()!;
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  await page.mouse.down();
  await page.mouse.move(viewport.width / 2 + 64, viewport.height / 2 + 32, { steps: 6 });
  await page.mouse.up();
  const afterPan = await page.evaluate(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return { x: scene.cameras.main.scrollX, y: scene.cameras.main.scrollY, waypoint: scene.waypoint };
  });
  expect(Math.hypot(afterPan.x - beforePan.x, afterPan.y - beforePan.y)).toBeGreaterThan(10);
  expect(afterPan.waypoint).toEqual(beforePan.waypoint);

  // Click the café roof, away from its doorway. The destination must be its
  // usable entrance rather than an inaccessible point inside the building.
  await clickMapPoint(page, { x: 56.5, y: 37.5 });
  await page.waitForFunction(() => (window as any).__INDORE__.game.scene.getScene('town').waypoint?.buildingId === 'cafe');
  const buildingPin = await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').waypoint);
  expect(buildingPin.x).toBeCloseTo(56.5, 1);
  expect(buildingPin.y).toBeCloseTo(42.8, 1);
  await overview.click();
  await expect(overview).toHaveAttribute('aria-pressed', 'false');
  const returned = await page.evaluate(() => {
    const { api, game } = (window as any).__INDORE__, player = api.getState().players[api.getPlayerId()];
    return { player: { x: player.x, y: player.y, zone: player.zone }, waypoint: game.scene.getScene('town').waypoint };
  });
  expect(returned.player).toEqual(start);
  expect(returned.waypoint.buildingId).toBe('cafe');
  // Returning to the room must retain the deliberate street destination;
  // clicking the ordinary floor must never replace it with a room pin.
  expect(await page.evaluate(() => Boolean((window as any).__INDORE__.game.scene.getScene('town').marker))).toBe(false);
  await clickMapPoint(page, { x: 12, y: 8 });
  const roomPin = await page.evaluate(() => {
    const { api, game } = (window as any).__INDORE__, scene = game.scene.getScene('town'), p = api.getState().players[api.getPlayerId()];
    return { waypoint: scene.waypoint, visible: scene.marker?.visible, player: { x: p.x, y: p.y, zone: p.zone } };
  });
  expect(roomPin.waypoint).toEqual(returned.waypoint);
  expect(roomPin.visible).not.toBe(true);
  expect(roomPin.player).toEqual(start);
  expect(errors).toEqual([]);
});
