import { openNewSave } from './startup';
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { Simulation } from '../../shared/sim';

async function pausedTown(page: Page) {
  const sim = new Simulation(); sim.addPlayer('daylight-player', 'Night visitor', 'male', 0x397e82);
  sim.state.hostId = 'daylight-player'; sim.state.speed = 0; sim.state.minutes = 720;
  Object.assign(sim.state.players['daylight-player'], { zone: 'town', x: 57, y: 27, facing: 'down', activity: 'Enjoying the neighbourhood' });
  let socket: WebSocketRoute, revision = 0;
  // All clock snapshots are private; this visual audit never creates a saved town.
  await page.route('**/api/rooms', route => route.fulfill({ status: 201, json: {
    roomId: 'LIGHTS', code: 'LIGHTS', playerId: 'daylight-player', token: 'day-night-preview',
  } }));
  await page.routeWebSocket(/\/\?token=/, () => {});
  await page.routeWebSocket('**/ws?token=day-night-preview', route => {
    socket = route; route.send(JSON.stringify({ type: 'snapshot', state: sim.state, playerId: 'daylight-player' }));
  });
  await page.goto('/'); await openNewSave(page); await page.getByRole('button', { name: 'Start a new life', exact: true }).click();
  await page.waitForFunction(() => (window as any).__INDORE__?.game.scene.getScene('town')?.actors.has('daylight-player'));
  return async (minutes: number, zone = 'town', position?: { x: number; y: number }) => {
    sim.state.minutes = minutes; sim.state.revision = ++revision;
    Object.assign(sim.state.players['daylight-player'], { zone, x: zone === 'town' ? 57 : 12, y: zone === 'town' ? 27 : 10, ...position });
    socket.send(JSON.stringify({ type: 'snapshot', state: sim.state, playerId: 'daylight-player' }));
    await page.waitForFunction(value => (window as any).__INDORE__.api.getState().revision === value, revision);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  };
}

async function lighting(page: Page) {
  return page.evaluate(async () => {
    const app = (window as any).__INDORE__, scene = app.game.scene.getScene('town');
    const luminance = await new Promise<number>(resolve => app.game.renderer.snapshot((image: HTMLImageElement) => {
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
      // Compare the same central world area, without DOM HUD or frame edges.
      const pixels = ctx.getImageData(Math.floor(canvas.width * .25), Math.floor(canvas.height * .2), Math.floor(canvas.width * .5), Math.floor(canvas.height * .6)).data;
      let total = 0;
      for (let i = 0; i < pixels.length; i += 4) total += pixels[i] * .2126 + pixels[i + 1] * .7152 + pixels[i + 2] * .0722;
      resolve(total / (pixels.length / 4));
    }));
    return { luminance, alpha: scene.night.alpha, color: scene.nightLighting.color,
      lights: scene.lighting.commandBuffer.length, windows: scene.windowLights.length,
      minutes: app.api.getState().minutes, speed: app.api.getState().speed, ambientTime: scene.ambientTime };
  });
}

async function capture(page: Page, phase: string) {
  await page.evaluate(() => (window as any).__INDORE__.game.loop.sleep());
  try { await page.screenshot({ path: `artifacts/day-night/${phase}-${test.info().project.name}.png`, animations: 'disabled', scale: 'css' }); }
  finally { await page.evaluate(() => (window as any).__INDORE__.game.loop.wake()); }
}

test('shared clock renders distinct day, dusk, night and dawn while preserving lit interiors', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const setTime = await pausedTown(page);
  await setTime(720); const day = await lighting(page); await capture(page, 'day');
  expect(day.speed).toBe(0); expect(day.alpha).toBe(0); expect(day.luminance).toBeGreaterThan(60);
  expect(day.lights).toBe(0); expect(day.windows).toBeGreaterThan(0);

  await setTime(1140); const dusk = await lighting(page); await capture(page, 'dusk');
  expect(dusk.alpha).toBeGreaterThan(0); expect(dusk.alpha).toBeLessThan(.7);
  expect(dusk.luminance).toBeLessThan(day.luminance - 10);
  expect(dusk.lights).toBeGreaterThan(day.lights);

  await setTime(1440); const night = await lighting(page); await capture(page, 'night');
  expect(night.alpha).toBeGreaterThan(.6); expect(night.alpha).toBeLessThan(.8);
  expect(night.luminance).toBeLessThan(day.luminance * .75);
  expect(night.luminance).toBeGreaterThan(day.luminance * .3);
  expect(night.luminance).toBeLessThan(dusk.luminance - 10);
  expect(night.lights).toBeGreaterThan(0); expect(night.color).not.toBe(dusk.color);
  // Wall time cannot advance a paused simulation or its night lighting.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const paused = await lighting(page);
  expect(paused.minutes).toBe(night.minutes); expect(paused.alpha).toBe(night.alpha); expect(paused.ambientTime).toBe(night.ambientTime);

  await setTime(1800); const dawn = await lighting(page); await capture(page, 'dawn');
  expect(dawn.alpha).toBeLessThan(night.alpha); expect(dawn.alpha).toBeGreaterThan(day.alpha);
  expect(dawn.luminance).toBeGreaterThan(night.luminance + 10); expect(dawn.color).not.toBe(night.color);
  await setTime(1860); const morning = await lighting(page);
  expect(morning.alpha).toBe(0); expect(morning.lights).toBe(0);
  expect(morning.luminance).toBeGreaterThan(dawn.luminance + 10);

  await setTime(2160, 'playerhome'); const indoorDay = await lighting(page);
  await setTime(2880, 'playerhome'); const indoorNight = await lighting(page); await capture(page, 'interior-night');
  expect(indoorNight.alpha).toBeGreaterThan(0); expect(indoorNight.alpha).toBeLessThan(.4);
  expect(indoorNight.luminance).toBeGreaterThan(indoorDay.luminance * .65);
  expect(indoorNight.luminance).toBeGreaterThan(night.luminance);
  await setTime(1440, 'town', { x: 56, y: 45 }); await capture(page, 'market-night');
  expect(errors).toEqual([]);
  await testInfo.attach('lighting-measurements', { body: JSON.stringify({ day, dusk, night, dawn, morning, indoorDay, indoorNight }, null, 2), contentType: 'application/json' });
});

test('night light follows the character without trails and covers resized and panned views', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const setTime = await pausedTown(page);
  const alphaAt = (point: { x: number; y: number }) => page.evaluate(point => {
    const overlay = (window as any).__INDORE__.game.scene.getScene('town').night;
    return new Promise<number>(resolve => overlay.snapshotPixel(Math.round(point.x - overlay.x), Math.round(point.y - overlay.y), (color: any) => resolve(color.alpha / 255)));
  }, point);
  const coversView = () => page.evaluate(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    const view = scene.cameras.main.worldView, overlay = scene.night;
    return overlay.x <= view.x && overlay.y <= view.y && overlay.x + overlay.displayWidth >= view.right && overlay.y + overlay.displayHeight >= view.bottom;
  });
  await setTime(1440);
  const originalPoint = { x: 57 * 16, y: 27 * 16 - 11 }, revealed = await alphaAt(originalPoint);
  expect(revealed).toBeLessThan(.9);
  await setTime(1440, 'town', { x: 65, y: 27 });
  expect(await alphaAt(originalPoint)).toBeGreaterThan(revealed + .08);
  expect(await coversView()).toBe(true);

  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: viewport.width + 137, height: viewport.height + 89 });
  await expect.poll(coversView).toBe(true);
  await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').toggleTownView(true));
  for (const factor of [1.35, .8]) {
    await page.evaluate(factor => {
      const scene = (window as any).__INDORE__.game.scene.getScene('town');
      scene.zoomOverview(factor); scene.cameras.main.scrollX -= 260; scene.cameras.main.scrollY += 170;
    }, factor);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(await coversView()).toBe(true);
  }
  await capture(page, 'overview-night');
  await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').toggleTownView(false));
  await setTime(1440, 'playerhome');
  expect(await coversView()).toBe(true);
  expect(await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').windowLights.length)).toBe(0);
  expect(errors).toEqual([]);
});
