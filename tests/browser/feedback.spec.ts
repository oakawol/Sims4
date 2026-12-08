import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('parcel feedback, downloaded item art, phone fonts and daytime lighting render correctly', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await openNewSave(page);
  await page.getByLabel('Your name').fill('Feedback tester');
  await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors.has(app.api.getPlayerId());
  });
  await page.waitForFunction(() => {
    const audio = (window as any).__INDORE__.audio.getDiagnostics();
    return audio.musicPlaying && audio.loaded.length >= 14;
  });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('audio-settings', { detail: { mute: true } })));
  await page.waitForFunction(() => (window as any).__INDORE__.audio.getDiagnostics().contextState === 'suspended');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('audio-settings', { detail: { mute: false } })));
  await page.waitForFunction(() => (window as any).__INDORE__.audio.getDiagnostics().musicPlaying);

  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Food', exact: true }).click();
  await page.locator('.product-sprite').last().evaluate(element => element.scrollIntoView({ block: 'nearest' }));
  await page.waitForFunction(() => Array.from(document.querySelectorAll<HTMLImageElement>('.product-sprite')).every(image => image.complete && image.naturalWidth > 0));
  expect(await page.locator('.product-sprite').count()).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(async () => {
    await document.fonts.load('400 14px "Noto Sans"', 'Phone');
    await document.fonts.load('400 14px "Noto Sans Devanagari"', '\u0928\u092e\u0938\u094d\u0924\u0947');
    return document.fonts.check('400 14px "Noto Sans"') && document.fonts.check('400 14px "Noto Sans Devanagari"');
  })).toBe(true);
  await page.getByRole('button', { name: 'Close phone', exact: true }).click();

  await page.evaluate(() => (window as any).__INDORE__.api.send({ type: 'time', speed: 0 }));
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 0);
  await page.evaluate(() => {
    const api = (window as any).__INDORE__.api;
    // Rendering fixture only: the authoritative timer/cancellation are covered in unit tests.
    api.socket.onmessage = () => {}; api.send = () => {}; api.getConnection = () => 'connected';
    api.state = structuredClone(api.getState());
    const state = api.state, player = state.players[api.getPlayerId()];
    const station = state.furniture.pharmacy.find((p: any) => p.kind === 'counter');
    Object.assign(player, { role: 'courier', workplace: 'garage', delivery: 'pharmacy', zone: 'pharmacy',
      x: station.x + (station.w || 1) / 2, y: station.y + (station.h || 1) + .8,
      taskZone: 'pharmacy', taskStationId: station.id, workStarted: state.minutes,
      taskUntil: state.minutes + 12, activity: 'Handing over parcel', online: true });
    state.minutes += 3;
    (window as any).__FEEDBACK_SNAPSHOT__ = () => {
      for (const listener of api.listeners) listener({ state: api.state, playerId: api.getPlayerId() });
    };
    (window as any).__FEEDBACK_SNAPSHOT__();
  });
  const hud = page.locator('#work-progress-hud');
  await expect(hud).toBeVisible();
  await expect(hud).toHaveAttribute('data-operation', 'handoff');
  await expect(hud.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
  await expect(hud).toContainText('Handing over parcel');
  await expect(hud).toContainText('Town paused');
  await page.evaluate(() => {
    (window as any).__INDORE__.api.state.minutes += 3;
    (window as any).__FEEDBACK_SNAPSHOT__();
  });
  await expect(hud.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
  await page.evaluate(() => (window as any).__INDORE__.game.loop.sleep());
  try { await page.screenshot({ path: 'test-results/feedback-progress-' + test.info().project.name + '.png', animations: 'disabled', scale: 'css' }); }
  finally { await page.evaluate(() => (window as any).__INDORE__.game.loop.wake()); }
  await page.evaluate(() => {
    const api = (window as any).__INDORE__.api, player = api.state.players[api.getPlayerId()];
    delete player.taskUntil;
    Object.assign(player, { zone: 'town', x: 80, y: 27 });
    api.state.minutes = 23 * 60;
    (window as any).__FEEDBACK_SNAPSHOT__();
  });
  await expect(hud).toBeHidden();
  await page.waitForFunction(() => (window as any).__INDORE__.game.scene.getScene('town').night.alpha >= .45);
  await page.evaluate(() => {
    (window as any).__INDORE__.api.state.minutes = 12 * 60;
    (window as any).__FEEDBACK_SNAPSHOT__();
  });
  await page.waitForFunction(() => (window as any).__INDORE__.game.scene.getScene('town').night.alpha === 0);
  expect(errors).toEqual([]);
});
