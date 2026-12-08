import { openNewSave } from './startup';
import { expect, test, type Page } from '@playwright/test';

async function mountWorkplace(page: Page) {
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const [{ GameUI }, { Simulation }, { CAREERS }, { standAt }] = await Promise.all([
      load('/client/ui.ts'), load('/shared/sim.ts'), load('/shared/world.ts'), load('/shared/pathfinding.ts'),
    ]);
    const sim = new Simulation(); sim.addPlayer('worker-ui', 'Worker', 'male');
    sim.state.minutes = 800; sim.state.eventsEnabled = false;
    const player = sim.state.players['worker-ui'], listeners: Function[] = [];
    let ui: any;
    const control: any = {
      sim, player, result: '', emit: () => {
        listeners.forEach(fn => fn({ state: sim.state, playerId: player.id })); ui?.renderPhone();
      },
      station: (kind?: string) => {
        const zone = player.delivery || CAREERS[player.role].buildingId;
        const props = sim.state.furniture[zone];
        const prop = props.find((p: any) => p.kind === (kind || CAREERS[player.role].prop));
        Object.assign(player, { zone, ...standAt(zone, { x: prop.x + (prop.w || 1) / 2, y: prop.y + (prop.h || 1) + .7 }, props) });
        sim.state.minutes = 800; sim.state.speed = 1; player.workDay = 0; player.workCount = 0;
        Object.assign(player.needs, { hunger: 90, energy: 90, health: 100 });
        delete player.taskUntil; control.emit(); return prop.name;
      },
    };
    const api = {
      getState: () => sim.state, getPlayerId: () => player.id, getConnection: () => 'connected',
      onSnapshot: (fn: Function) => listeners.push(fn), onNotice: () => {}, chat: async () => {},
      send: (command: any) => { control.result = sim.command(player.id, command); control.emit(); },
    };
    ui = new GameUI(api); (window as any).__WORKPLACE_TEST__ = control;
  });
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'WorkPlace', exact: true }).click();
}

test('every career can start work from its actual workplace station', async ({ page }) => {
  await mountWorkplace(page);
  const roles = [
    ['coder', 'Software developer', 'desk'], ['barista', 'Barista', 'counter'],
    ['shop', 'Shop assistant', 'counter'], ['mechanic', 'Mechanic', 'workbench'],
    ['police', 'Police officer', 'desk'], ['paramedic', 'Paramedic', 'medical'],
    ['firefighter', 'Firefighter', 'workbench'], ['courier', 'Delivery rider', 'desk'],
  ];
  for (const [role, name, kind] of roles) {
    await page.getByRole('button', { name: `Apply as ${name}`, exact: true }).click();
    const stationName = await page.evaluate(k => (window as any).__WORKPLACE_TEST__.station(k), kind);
    await expect(page.locator('.current-job')).toContainText(stationName);
    const work = page.locator('.current-job [data-action="work"]');
    await expect(work, `${role} should be ready beside ${stationName}`).toBeEnabled();
    const cash = await page.evaluate(() => (window as any).__WORKPLACE_TEST__.player.cash);
    await work.click();
    const result = await page.evaluate(() => {
      const test = (window as any).__WORKPLACE_TEST__;
      return { text: test.result, task: test.player.taskUntil, delivery: test.player.delivery, cash: test.player.cash };
    });
    expect(result.text).toMatch(role === 'courier' ? /Parcel collected/ : /Task started/);
    if (role === 'courier') { expect(result.delivery).toBeTruthy(); expect(result.cash).toBe(cash); }
    else expect(result.task).toBeGreaterThan(800);
  }
});

test('courier dispatch desk, disabled reasons and paid destination handoff agree with the simulation', async ({ page }) => {
  await mountWorkplace(page);
  await page.getByRole('button', { name: 'Apply as Delivery rider', exact: true }).click();
  await page.evaluate(() => (window as any).__WORKPLACE_TEST__.station('desk'));
  const status = page.locator('[data-work-status]'), work = page.locator('.current-job [data-action="work"]');
  await expect(page.locator('[data-work-stations]')).toContainText('Orders and dispatch');
  await expect(work).toBeEnabled();
  for (const [setting, expected] of [['paused', /paused|resume/i], ['energy', /eat|rest|energy/i], ['shift', /shift|13:00|working/i], ['quota', /quota|six|6|full day/i]] as const) {
    await page.evaluate(key => {
      const t = (window as any).__WORKPLACE_TEST__; t.station('desk');
      if (key === 'paused') t.sim.state.speed = 0;
      if (key === 'energy') t.player.needs.energy = 3;
      if (key === 'shift') t.sim.state.minutes = 600;
      if (key === 'quota') t.player.workCount = 6;
      t.emit();
    }, setting);
    await expect(work).toBeDisabled(); await expect(status).toHaveText(expected);
  }
  await page.evaluate(() => (window as any).__WORKPLACE_TEST__.station('desk'));
  await work.click();
  await expect(work).toBeDisabled();
  await expect(page.locator('.current-job')).toContainText('hand it over at the counter');
  const destination = await page.evaluate(() => (window as any).__WORKPLACE_TEST__.player.delivery);
  await expect(page.locator('.current-job [data-follow-job]')).toHaveAttribute('data-id', destination);
  const before = await page.evaluate(() => (window as any).__WORKPLACE_TEST__.player.cash);
  await page.evaluate(() => (window as any).__WORKPLACE_TEST__.station('counter'));
  await expect(work).toBeEnabled(); await work.click();
  await page.evaluate(() => {
    const t = (window as any).__WORKPLACE_TEST__; t.sim.tick(13); t.emit();
  });
  const paid = await page.evaluate(() => {
    const t = (window as any).__WORKPLACE_TEST__; return { cash: t.player.cash, salary: t.player.salary, tasks: t.player.workCount };
  });
  expect(paid.cash).toBe(before + Math.floor(paid.salary / 6)); expect(paid.tasks).toBe(1);
});

test('field task buttons require an actual injured resident or active fire', async ({ page }) => {
  await mountWorkplace(page);
  const work = page.locator('.current-job [data-action="work"]');
  for (const role of ['paramedic', 'firefighter']) {
    await page.getByRole('button', { name: `Apply as ${role === 'paramedic' ? 'Paramedic' : 'Firefighter'}`, exact: true }).click();
    await page.evaluate(() => {
      const t = (window as any).__WORKPLACE_TEST__; t.station();
      Object.assign(t.player, { zone: 'town', x: 5, y: 27 }); t.sim.state.incidents = [];
      for (const npc of Object.values(t.sim.state.npcs) as any[]) npc.zone = npc.home;
      t.emit();
    });
    await expect(work).toBeDisabled();
    await page.evaluate(job => {
      const t = (window as any).__WORKPLACE_TEST__;
      if (job === 'paramedic') Object.assign(t.sim.state.npcs.rahul, { zone: 'town', x: 6, y: 27, needs: { ...t.sim.state.npcs.rahul.needs, health: 20 } });
      else t.sim.state.incidents.push({ id: 'ui-fire', kind: 'fire', zone: 'town', x: 6, y: 27, status: 'active', identified: true, progress: 0, at: 800 });
      t.emit();
    }, role);
    await expect(work).toBeEnabled(); await work.click();
    expect(await page.evaluate(() => (window as any).__WORKPLACE_TEST__.result)).toContain('Task started');
  }
});
