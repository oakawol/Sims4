import { expect, test, type Page } from '@playwright/test';
import { openNewSave } from './startup';

async function mountRemoteWork(page: Page) {
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/, () => {});
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const [{ GameUI }, { Simulation }, { workstationApproach }, clothing, navigation] = await Promise.all([
      load('/client/ui.ts'), load('/shared/sim.ts'), load('/shared/workplace.ts'), load('/shared/clothing.ts'), load('/client/navigation.ts'),
    ]);
    let sim = new Simulation(); sim.addPlayer('remote-ui', 'Home developer', 'female');
    sim.state.minutes = 500; sim.state.eventsEnabled = false; sim.state.npcs = {};
    let player = sim.state.players['remote-ui'];
    player.inventory[clothing.clothingKey(clothing.uniformForRole('coder').id)] = 1;
    sim.command(player.id, { type: 'job', role: 'coder' });
    const listeners: Function[] = [];
    let ui: any;
    const control: any = { sim, player, result: '', waypoint: undefined };
    control.emit = () => { listeners.forEach(fn => fn({ state: sim.state, playerId: player.id })); ui?.renderPhone(true); };
    control.visit = (day: number, zone = player.home, near = true, minute = 600) => {
      // Jump between isolated shifts without inventing attendance during skipped hours.
      sim.setOnline(player.id, false); sim.state.minutes = day * 1440 + minute; sim.setOnline(player.id, true);
      const desk = sim.state.furniture[zone].find((prop: any) => ['desk', 'laptop', 'computer'].includes(prop.kind));
      Object.assign(player, { zone, activity: 'Ready for work', ...workstationApproach(sim.state, player, desk, zone) });
      if (!near) Object.assign(player, { x: 20, y: 15 });
      Object.assign(player.needs, { hunger: 90, water: 90, energy: 90, hygiene: 90, health: 100 });
      control.emit();
    };
    control.finish = () => { sim.tick(13); control.emit(); };
    control.restore = () => {
      sim = new Simulation(structuredClone(sim.state)); player = sim.state.players['remote-ui'];
      control.sim = sim; control.player = player; control.emit();
    };
    control.route = () => navigation.resolveWaypoint(control.waypoint, sim.state, player);
    window.addEventListener('waypoint', ((event: CustomEvent) => { control.waypoint = event.detail; }) as EventListener);
    const api = {
      getState: () => sim.state, getPlayerId: () => player.id, getConnection: () => 'connected',
      onSnapshot: (fn: Function) => listeners.push(fn), onNotice: () => {}, chat: async () => {},
      send: (command: any) => { control.result = sim.command(player.id, command); control.emit(); },
    };
    ui = new GameUI(api); (window as any).__REMOTE_WORK_TEST__ = control; control.visit(0);
  });
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'WorkPlace', exact: true }).click();
}

async function openWork(page: Page) {
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.getByRole('button', { name: 'WorkPlace', exact: true }).click();
}

test('WorkPlace tracks two verified home days, persists them, blocks a third, and resets Monday', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await mountRemoteWork(page);
  const remote = page.getByRole('region', { name: 'Work from home', exact: true });
  const work = page.locator('.current-job [data-action="work"]');
  await expect(remote).toContainText('Worked from home 0/2 days this week');
  await expect(remote).toContainText('2 home days available');
  await expect(page.locator('[data-work-stations]')).toContainText('Home laptop');
  await expect(work).toHaveText('Start work from home'); await expect(work).toBeEnabled();
  await work.click();
  await expect(remote).toContainText('Worked from home 1/2 days this week');
  await expect(remote.locator('[data-remote-today]')).toContainText('reserved');
  await expect(work).toBeDisabled();
  await page.evaluate(() => (window as any).__REMOTE_WORK_TEST__.finish());
  await expect(remote.locator('[data-remote-today]')).toContainText('verified by email');
  await expect(work).toHaveText('Do home work task'); await expect(work).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__REMOTE_WORK_TEST__.player.workCount)).toBe(1);
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.getByRole('button', { name: 'Work email', exact: true }).click();
  const verified = page.locator('.work-email').filter({ has: page.locator('summary strong', { hasText: /^Work from home verified$/ }) });
  await expect(verified).toHaveCount(1); await verified.locator('summary').click();
  await expect(verified).toContainText('Worked from home: 1/2 days this week; 1 remaining');
  await openWork(page);
  await page.evaluate(() => (window as any).__REMOTE_WORK_TEST__.restore());
  await expect(remote).toContainText('Worked from home 1/2 days this week');
  await expect(remote.locator('[data-remote-today]')).toContainText('verified by email');
  await page.evaluate(() => (window as any).__REMOTE_WORK_TEST__.visit(1));
  await work.click(); await page.evaluate(() => (window as any).__REMOTE_WORK_TEST__.finish());
  await expect(remote).toContainText('Worked from home 2/2 days this week');
  await expect(remote.locator('[data-remote-today]')).toContainText('verified by email');
  await page.evaluate(() => (window as any).__REMOTE_WORK_TEST__.visit(2));
  await expect(remote.locator('[data-remote-today]')).toContainText('Weekly home allowance used');
  await expect(remote.getByRole('button', { name: 'Find home laptop', exact: true })).toHaveCount(0);
  await expect(work).toBeDisabled();
  await expect(page.locator('[data-work-status]')).toContainText('used both work-from-home days');
  await page.evaluate(() => (window as any).__REMOTE_WORK_TEST__.visit(2, 'office'));
  await expect(work).toBeEnabled();
  await page.evaluate(() => (window as any).__REMOTE_WORK_TEST__.visit(7));
  await expect(remote).toContainText('Worked from home 0/2 days this week');
  await expect(work).toHaveText('Start work from home'); await expect(work).toBeEnabled();
  await remote.getByText('How home working counts', { exact: true }).click();
  await expect(remote).toContainText('Monday–Sunday');
  await expect(remote).toContainText('six paid tasks shared across home and office');
  expect(await page.locator('#phone-content').evaluate(element => element.scrollWidth > element.clientWidth + 1)).toBe(false);
  await remote.scrollIntoViewIfNeeded();
  await page.locator('#phone-wrap').screenshot({ path: `artifacts/remote-work-${test.info().project.name}.png`, animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('home laptop actions explain location and shift requirements and keep the route at home', async ({ page }) => {
  await mountRemoteWork(page);
  const work = page.locator('.current-job [data-action="work"]');
  const status = page.locator('[data-work-status]');
  await page.evaluate(() => (window as any).__REMOTE_WORK_TEST__.visit(0, undefined, false));
  await expect(work).toBeDisabled(); await expect(status).toContainText('Move next to Home laptop');
  await page.evaluate(() => (window as any).__REMOTE_WORK_TEST__.visit(0, undefined, true, 500));
  await expect(work).toBeDisabled(); await expect(status).toContainText('Your shift');
  await expect(page.locator('[data-remote-count]')).toContainText('0/2');
  await page.getByRole('button', { name: 'Find home laptop', exact: true }).click();
  expect(await page.evaluate(() => {
    const t = (window as any).__REMOTE_WORK_TEST__, route = t.route();
    return { buildingId: route.buildingId, home: t.player.home, kind: route.kind };
  })).toMatchObject({ buildingId: expect.any(String), home: expect.any(String), kind: 'work' });
  expect(await page.evaluate(() => {
    const t = (window as any).__REMOTE_WORK_TEST__; return t.route().buildingId === t.player.home;
  })).toBe(true);
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.evaluate(() => (window as any).__REMOTE_WORK_TEST__.visit(0));
  await expect(work).toBeEnabled();
  await page.locator('.current-job [data-follow-job]').click();
  expect(await page.evaluate(() => {
    const t = (window as any).__REMOTE_WORK_TEST__; return { buildingId: t.route().buildingId, home: t.player.home };
  }).then(result => result.buildingId === result.home)).toBe(true);
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Apply as Barista', exact: true }).click();
  await expect(page.locator('[data-remote-work]')).toHaveCount(0);
});
