import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('parcel handoff has a visible, authoritative HUD progress bar and clears on completion or cancellation', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const [{ GameUI }, { Simulation }, { workstationApproach }, { driveCompanyDelivery }] = await Promise.all([
      load('/client/ui.ts'), load('/shared/sim.ts'), load('/shared/workplace.ts'), load('/tests/helpers/delivery.ts'),
    ]);
    const sim = new Simulation(); sim.addPlayer('parcel-ui', 'Parcel worker', 'male');
    sim.state.minutes = 800; sim.state.eventsEnabled = false;
    const player = sim.state.players['parcel-ui'], listeners: Function[] = [];
    const test: any = { sim, player, connected: true };
    test.emit = () => listeners.forEach(fn => fn({ state: sim.state, playerId: player.id }));
    const api = {
      getState: () => sim.state, getPlayerId: () => player.id, getConnection: () => test.connected ? 'connected' : 'reconnecting',
      onSnapshot: (fn: Function) => listeners.push(fn), onNotice: () => {}, chat: async () => {},
      send: (command: any) => { test.result = sim.command(player.id, command); test.emit(); },
    };
    sim.command(player.id, { type: 'job', role: 'courier' });
    const dispatch = sim.state.furniture.garage.find((p: any) => p.kind === 'desk');
    Object.assign(player, { zone: 'garage' });
    Object.assign(player, workstationApproach(sim.state, player, dispatch, 'garage'));
    sim.command(player.id, { type: 'work' });
    const destination = player.delivery, counter = sim.state.furniture[destination].find((p: any) => p.kind === 'counter');
    driveCompanyDelivery(sim,player.id,destination);
    Object.assign(player, { zone: destination });
    Object.assign(player, workstationApproach(sim.state, player, counter, destination));
    test.initialCash = player.cash; test.prepare = () => {
      Object.assign(player,{zone:'garage'});
      Object.assign(player,workstationApproach(sim.state,player,dispatch,'garage'));
      // Return the same company vehicle on a real trip before collecting again.
      driveCompanyDelivery(sim,player.id,'garage');
      Object.assign(player,{zone:'garage'});
      Object.assign(player,workstationApproach(sim.state,player,dispatch,'garage'));
      sim.command(player.id,{type:'work'});
      driveCompanyDelivery(sim,player.id,player.delivery);
      const receiver=sim.state.furniture[player.delivery].find((p:any)=>p.kind==='counter');
      Object.assign(player,{zone:player.delivery});
      Object.assign(player,workstationApproach(sim.state,player,receiver,player.delivery));
      sim.command(player.id,{type:'work'});test.emit();
    };
    new GameUI(api); (window as any).__PARCEL_PROGRESS_TEST__ = test;
  });
  const hud = page.locator('#work-progress-hud'), bar = hud.getByRole('progressbar', { name: 'Handing over parcel' });
  await expect(hud).toBeHidden();
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'WorkPlace', exact: true }).click();
  await page.getByRole('button', { name: 'Hand over parcel', exact: true }).click();
  await page.getByRole('button', { name: 'Close phone', exact: true }).click();
  await expect(hud).toBeVisible(); await expect(bar).toHaveAttribute('aria-valuenow', '0');
  await page.evaluate(() => { const t = (window as any).__PARCEL_PROGRESS_TEST__; t.sim.tick(6); t.emit(); });
  await expect(bar).toHaveAttribute('aria-valuenow', '50'); await expect(hud).toContainText('6 town min remaining');
  expect(await page.evaluate(() => { const t = (window as any).__PARCEL_PROGRESS_TEST__; return t.player.cash === t.initialCash && !!t.player.delivery; })).toBe(true);
  await page.screenshot({ path: 'test-results/parcel-progress-' + test.info().project.name + '.png', animations: 'disabled' });
  await page.evaluate(() => { const t = (window as any).__PARCEL_PROGRESS_TEST__; t.connected = false; });
  await expect(hud).toBeHidden();
  await page.evaluate(() => { const t = (window as any).__PARCEL_PROGRESS_TEST__; t.connected = true; t.emit(); });
  await expect(hud).toBeVisible(); await expect(bar).toHaveAttribute('aria-valuenow', '50');
  await page.evaluate(() => { const t = (window as any).__PARCEL_PROGRESS_TEST__; t.sim.tick(6); t.emit(); });
  await expect(hud).toBeHidden();
  const completed = await page.evaluate(() => { const t = (window as any).__PARCEL_PROGRESS_TEST__; return { cash: t.player.cash, initial: t.initialCash, delivery: t.player.delivery, tasks: t.player.workCount }; });
  expect(completed.cash).toBeGreaterThan(completed.initial); expect(completed.delivery).toBeUndefined(); expect(completed.tasks).toBe(1);
  await page.evaluate(() => {
    const t = (window as any).__PARCEL_PROGRESS_TEST__; t.prepare(); t.sim.tick(2); t.emit();
  });
  await expect(hud).toBeVisible();
  await page.evaluate(() => { const t = (window as any).__PARCEL_PROGRESS_TEST__; t.player.x = 1; t.player.y = 1; t.sim.tick(1); t.emit(); });
  await expect(hud).toBeHidden(); expect(errors).toEqual([]);
});
