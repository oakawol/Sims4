import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('hospital recovery renders the patient fully on a treatment bed', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  // Ignore Vite's root HMR socket during concurrent edits; keep the game /ws connected.
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/, () => {});
  await page.goto('/'); await openNewSave(page);
  await page.getByLabel('Your name').fill('Recovery patient');
  await page.getByRole('button', { name: 'Start a new life', exact: true }).click();
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.api.getState() && app.game.scene.getScene('town').actors.has(app.api.getPlayerId());
  });
  await page.evaluate(async () => {
    const app = (window as any).__INDORE__, api = app.api;
    api.send({ type: 'time', speed: 0 });
    await new Promise<void>(resolve => { const id = setInterval(() => { if (api.getState().speed === 0) { clearInterval(id); resolve(); } }, 20); });
    api.socket.onmessage = () => {};
    api.state = structuredClone(api.getState());
    const state = api.state, player = state.players[api.getPlayerId()], scene = app.game.scene.getScene('town');
    Object.assign(player, { zone: 'hospital', x: 9, y: 8, activity: 'Hospital recovery', hospitalUntil: state.minutes + 60 });
    player.needs.health = 10;
    for (const npc of Object.values(state.npcs) as any[]) npc.zone = npc.home;
    for (const listener of api.listeners) listener({ state, playerId: player.id });
    scene.state = state; scene.overview = false;
    scene.setZone('hospital');
    document.querySelector<HTMLElement>('#world-notices')!.style.display = 'none';
  });
  await page.waitForFunction(() => {
    const { api, game } = (window as any).__INDORE__, player = api.getState().players[api.getPlayerId()];
    return game.scene.getScene('town').actors.get(player.id)?.texture.key.startsWith('sleep-in-bed-');
  });
  const patient = await page.evaluate(() => {
    const { api, game } = (window as any).__INDORE__, player = api.getState().players[api.getPlayerId()], scene = game.scene.getScene('town');
    const sprite = scene.actors.get(player.id), source = game.textures.get(sprite.texture.key).getSourceImage();
    const beds = api.getState().furniture.hospital.filter((prop: any) => prop.kind === 'medical');
    const bed = beds.sort((a: any, b: any) => Math.hypot(player.x-(a.x+(a.w||1)/2), player.y-(a.y+(a.h||1)+.7)) - Math.hypot(player.x-(b.x+(b.w||1)/2), player.y-(b.y+(b.h||1)+.7)))[0];
    return { texture: sprite.texture.key, frameWidth: source.width, frameHeight: source.height, angle: sprite.angle,
      originY: sprite.originY, depth: sprite.depth, bedDepth: (bed.y+bed.h)*16,
      spriteX: sprite.x, expectedX: (bed.x+bed.w/2)*16, spriteY: sprite.y, expectedY: (bed.y+bed.h/2)*16+(bed.h*16/2)+1 };
  });
  expect(patient.texture).toContain('sleep-in-bed-'); expect(patient.frameWidth).toBe(32); expect(patient.frameHeight).toBe(56);
  expect(patient.angle).toBe(0); expect(patient.originY).toBe(1); expect(patient.depth).toBeGreaterThan(patient.bedDepth);
  expect(patient.spriteX).toBeCloseTo(patient.expectedX, 1); expect(patient.spriteY).toBeCloseTo(patient.expectedY, 1);
  await page.screenshot({ path: `artifacts/hospital-treatment-${test.info().project.name}.png`, animations: 'disabled' });
  expect(errors).toEqual([]);
});

