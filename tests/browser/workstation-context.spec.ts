import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('E and touch interactions select a real workstation for every career', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await openNewSave(page); await page.getByRole('button', { name: 'Start a new life' }).click();
  await expect(page.locator('.game-ui')).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors.has(app.api.getPlayerId());
  });
  await page.evaluate(() => (window as any).__INDORE__.api.send({ type: 'time', speed: 0 }));
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 0);
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const [{ Simulation }, { CAREERS }, { workstationApproach }] = await Promise.all([
      load('/shared/sim.ts'), load('/shared/world.ts'), load('/shared/workplace.ts'),
    ]);
    const app = (window as any).__INDORE__, api = app.api;
    // All test movement and work affect a private clone, never the connected town.
    api.socket.onmessage = () => {};
    const sim = new Simulation(structuredClone(api.getState()));
    sim.state.speed = 1; sim.state.eventsEnabled = false; sim.state.minutes = 800;
    api.state = sim.state;
    const player = sim.state.players[api.getPlayerId()];
    const fixture: any = {
      sim, player, result: '',
      emit: () => {
        const scene = app.game.scene.getScene('town');
        scene.state = sim.state; scene.zone = player.zone;
      },
      prepare: (role: string) => {
        sim.command(player.id, { type: 'job', role }); sim.state.minutes = 800;
        Object.assign(player.needs, { energy: 90, hunger: 90, health: 100 });
        const zone = CAREERS[role].buildingId, props = sim.state.furniture[zone];
        const station = props.find((prop: any) => prop.kind === (role === 'courier' ? 'desk' : CAREERS[role].prop));
        const approach = workstationApproach(sim.state, player, station, zone);
        if (!approach) throw new Error(`No approach to ${station.id}`);
        Object.assign(player, { zone, ...approach }); fixture.emit();
        return station.id;
      },
    };
    api.send = (command: any) => {
      if (command.type === 'move') return;
      fixture.result = sim.command(player.id, command); fixture.emit();
    };
    (window as any).__WORKSTATION_CONTEXT__ = fixture; fixture.emit();
  });
  for (const role of ['coder','barista','shop','mechanic','police','paramedic','firefighter','courier']) {
    const stationId = await page.evaluate(value => (window as any).__WORKSTATION_CONTEXT__.prepare(value), role);
    await page.waitForFunction(() => {
      const app = (window as any).__INDORE__, scene = app.game.scene.getScene('town');
      return scene.zone === app.api.state.players[app.api.getPlayerId()].zone;
    });
    const context = await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').context());
    // A closer chair, customer counter, or neighbour must not intercept the work action.
    expect(context.propId, `${role}: ${context.text}`).toBe(stationId);
    expect(context.text).toMatch(role === 'courier' ? /Collect parcel/ : /Work/);
    if (role === 'coder') {
      const position = await page.evaluate(() => {
        const player = (window as any).__WORKSTATION_CONTEXT__.player;
        const start = { x: player.x, y: player.y };
        Object.assign(player, { x: 0.2, y: 0.2 });
        return start;
      });
      const farContext = await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').context());
      expect(farContext.propId, farContext.text).not.toBe(stationId);
      expect(farContext.text).not.toMatch(/Work|Collect parcel/);
      await page.evaluate(position => Object.assign((window as any).__WORKSTATION_CONTEXT__.player, position), position);
    }
    if (test.info().project.name === 'mobile') await page.getByRole('button', { name: 'Interact', exact: true }).tap();
    else await page.keyboard.press('e');
    expect(await page.evaluate(() => (window as any).__WORKSTATION_CONTEXT__.result)).toMatch(role === 'courier' ? /Parcel collected/ : /Task started/);
  }
  expect(errors).toEqual([]);
});
