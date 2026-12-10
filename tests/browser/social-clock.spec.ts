import { openNewSave } from './startup';
import { expect, test, type Page } from '@playwright/test';

async function startLife(page: Page) {
  await page.goto('/'); await openNewSave(page);
  await page.getByLabel('Your name').fill('Messages tester');
  await page.getByRole('button', { name: 'Start a new life', exact: true }).click();
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors.has(app.api.getPlayerId());
  });
}

async function phoneApp(page: Page, app: string) {
  if (!await page.locator('#phone-wrap').isVisible()) {
    await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  } else {
    await page.locator('.phone-home-indicator').click();
  }
  await page.locator(`.app-tile[data-app="${app}"]`).click();
}

test('the HUD speed button advances the authoritative clock and NPCs together', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await startLife(page);
  const speed = page.locator('#world-speed');
  await expect(speed.locator('.time-speed')).toHaveText(['1×', '3×', '5×']);
  await expect(speed.locator('[data-speed="1"]')).toHaveClass(/active/);
  await speed.locator('[data-speed="3"]').click();
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 3);
  await expect(speed.locator('[data-speed="3"]')).toHaveClass(/active/);
  await speed.locator('[data-speed="5"]').click();
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 5);
  await expect(speed.locator('[data-speed="5"]')).toHaveClass(/active/);
  const before = await page.evaluate(() => {
    const state = (window as any).__INDORE__.api.getState();
    return { at: state.minutes, npcs: Object.values(state.npcs).map((npc: any) => ({ id: npc.id, x: npc.x, y: npc.y, zone: npc.zone })) };
  });
  await page.waitForFunction(at => (window as any).__INDORE__.api.getState().minutes >= at + 12, before.at);
  const moving = await page.evaluate(old => {
    const state = (window as any).__INDORE__.api.getState();
    return old.filter(npc => {
      const current = state.npcs[npc.id];
      return current.zone !== npc.zone || Math.hypot(current.x - npc.x, current.y - npc.y) > .5;
    }).length;
  }, before.npcs);
  expect(moving).toBeGreaterThan(0);
  await speed.locator('[data-speed="1"]').click();
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 1);
  await expect(speed.locator('[data-speed="1"]')).toHaveClass(/active/);

  await phoneApp(page, 'settings');
  await page.locator('[data-action="speed"][data-speed="0"]').click();
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 0);
  const paused = await page.evaluate(() => {
    const state = (window as any).__INDORE__.api.getState();
    return { at: state.minutes, npc: { ...state.npcs.rahul } };
  });
  // Observe several actual server broadcasts while paused.
  await page.waitForTimeout(450);
  expect(await page.evaluate(() => (window as any).__INDORE__.api.getState().minutes)).toBe(paused.at);
  expect(await page.evaluate(() => (window as any).__INDORE__.api.getState().npcs.rahul)).toEqual(paused.npc);
  await expect(speed.locator('.time-speed.paused')).toHaveCount(3);
  await page.locator('[data-action="speed"][data-speed="5"]').click();
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 5);
  await page.getByRole('button', { name: 'Close phone', exact: true }).click();
  await speed.locator('[data-speed="1"]').click();
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 1);
  await page.screenshot({ path: `artifacts/social-clock-${test.info().project.name}.png`, animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('landlords and new coworkers appear as real Messages conversations', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await startLife(page);
  await page.evaluate(() => (window as any).__INDORE__.api.send({ type: 'time', speed: 0 }));
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 0);
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const { Simulation } = await load('/shared/sim.ts');
    const api = (window as any).__INDORE__.api;
    // The UI uses the real simulation on a private copy; no test positions,
    // hiring, bills or messages are sent to the live server town.
    api.socket.onmessage = () => {};
    const sim = new Simulation(structuredClone(api.getState()));
    sim.state.speed = 1; sim.state.eventsEnabled = false;
    const player = sim.state.players[api.getPlayerId()];
    const emit = () => {
      api.state = sim.state;
      api.listeners.forEach((listener: Function) => listener({ state: sim.state, playerId: player.id }));
    };
    api.send = (command: any) => { sim.command(player.id, command); emit(); };
    (window as any).__SOCIAL_CLOCK_TEST__ = { sim, player, emit };
    emit();
  });
  await phoneApp(page, 'chats');
  const landlord = page.locator('.contact-row[data-id="isha"]');
  await expect(landlord).toContainText('Landlord');
  await expect(landlord).toContainText('your landlord');
  await landlord.click();
  await expect(page.locator('#message-list')).toContainText('₹1800 per week');
  await expect(page.locator('#message-list')).toContainText('automatic payment');
  await expect(page.locator('#message-list')).toContainText('Day 1');
  const first = await page.evaluate(() => {
    const t = (window as any).__SOCIAL_CLOCK_TEST__;
    return t.sim.state.messages.filter((m: any) => m.from === 'isha' && m.to === t.player.id).length;
  });
  await page.evaluate(() => {
    const t = (window as any).__SOCIAL_CLOCK_TEST__;
    t.sim.state.minutes = 1440 + 480; t.sim.tick(.25); t.emit();
  });
  await expect(page.locator('#message-list')).toContainText('Day 2');
  expect(await page.evaluate(() => {
    const t = (window as any).__SOCIAL_CLOCK_TEST__;
    return t.sim.state.messages.filter((m: any) => m.from === 'isha' && m.to === t.player.id).length;
  })).toBe(first + 1);
  await page.locator('#phone-wrap').screenshot({ path: `artifacts/landlord-messages-${test.info().project.name}.png`, animations: 'disabled' });
  await page.getByRole('button', { name: 'Back to conversations', exact: true }).click();
  await expect(page.locator('.contact-row[data-id="isha"]')).toContainText('a rent reminder');

  await phoneApp(page, 'work');
  await page.getByRole('button', { name: 'Apply as Software developer', exact: true }).click();
  const hired = await page.evaluate(() => {
    const t = (window as any).__SOCIAL_CLOCK_TEST__;
    return { role: t.player.role, coworkers: t.player.workplaceMessages.coworkerIds,
      messages: t.sim.state.messages.filter((m: any) => m.to === t.player.id && ['vikram', 'rahul'].includes(m.from)).length };
  });
  expect(hired.role).toBe('coder'); expect(hired.coworkers).toEqual(['vikram', 'rahul']); expect(hired.messages).toBe(2);
  await phoneApp(page, 'chats');
  await expect(page.locator('.contact-row[data-id="vikram"]')).toContainText('Coworker');
  await expect(page.locator('.contact-row[data-id="vikram"]')).toContainText('Welcome to the team');
  await expect(page.locator('.contact-row[data-id="rahul"]')).toContainText('Coworker');
  await page.locator('.contact-row[data-id="rahul"]').click();
  await expect(page.locator('#message-list')).toContainText('our office manager');
  await expect(page.locator('#message-list')).toContainText('three completed tasks');
  await expect(page.getByRole('textbox', { name: 'Message to Rahul Mehta', exact: true })).toBeEnabled();
  await page.locator('#phone-wrap').screenshot({ path: `artifacts/coworker-messages-${test.info().project.name}.png`, animations: 'disabled' });
  expect(errors).toEqual([]);
});
