import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('readable labels, enclosed bathroom and sleeping on the selected mattress', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await openNewSave(page);
  await page.getByLabel('Your name').fill('Bed tester');
  await page.getByLabel('Town name').fill('Room polish');
  await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => {
    const { api, game } = (window as any).__INDORE__ || {};
    return api?.getState() && game.scene.getScene('town').actors.has(api.getPlayerId());
  });
  const architecture = await page.evaluate(() => {
    const { api, game } = (window as any).__INDORE__, scene = game.scene.getScene('town');
    return {
      resolution: scene.labels.get(api.getPlayerId()).style.resolution,
      walls: api.getState().furniture.playerhome.filter((p: any) => p.kind === 'wall' && p.id.startsWith('playerhome:bath-')).length,
      door: api.getState().furniture.playerhome.find((p: any) => p.id === 'playerhome:bath-door')?.kind,
    };
  });
  expect(architecture).toEqual({ resolution: 4, walls: 5, door: 'door' });

  // Walk through the real room with real outgoing commands, then use its bed.
  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => {
    const { api } = (window as any).__INDORE__; return api.getState().players[api.getPlayerId()].x < 3.3;
  });
  await page.keyboard.up('ArrowLeft');
  await page.waitForTimeout(320);
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => {
    const { api } = (window as any).__INDORE__; return api.getState().players[api.getPlayerId()].y < 7.4;
  });
  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(320);
  await page.evaluate(() => (window as any).__INDORE__.api.send({ type: 'interact', propId: 'playerhome:bed1' }));
  await page.waitForFunction(() => {
    const { api, game } = (window as any).__INDORE__;
    return api.getState().players[api.getPlayerId()].activity === 'Sleeping' && game.scene.getScene('town').actors.get(api.getPlayerId()).texture.key.startsWith('sleep-in-bed-');
  });
  const sleeping = await page.evaluate(() => {
    const { api, game } = (window as any).__INDORE__, scene = game.scene.getScene('town');
    const actor = api.getState().players[api.getPlayerId()], sprite = scene.actors.get(actor.id);
    const bed = api.getState().furniture.playerhome.find((p: any) => p.id === actor.sleepBedId);
    return { x: sprite.x, expectedX: (bed.x + bed.w / 2) * 16, angle: sprite.angle, origin: sprite.originY, depth: sprite.depth, bedDepth: (bed.y + bed.h) * 16 };
  });
  expect(sleeping.x).toBeCloseTo(sleeping.expectedX, 1);
  expect(sleeping.angle).toBe(0);
  expect(sleeping.origin).toBe(1);
  expect(sleeping.depth).toBeGreaterThan(sleeping.bedDepth);
  await page.screenshot({ path: `test-results/sleep-${test.info().project.name}.png` });
  await page.keyboard.down('ArrowDown');
  await page.waitForFunction(() => {
    const { api, game } = (window as any).__INDORE__;
    return !game.scene.getScene('town').actors.get(api.getPlayerId()).texture.key.startsWith('sleep-in-bed-');
  });
  await page.keyboard.up('ArrowDown');
  expect(errors).toEqual([]);
});
