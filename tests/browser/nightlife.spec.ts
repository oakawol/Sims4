import { expect, test } from '@playwright/test';
import { Simulation } from '../../shared/sim';
import { openNewSave } from './startup';

test('the real bar counter serves carried drinks, Travel refunds a taxi, and Bills pays a witnessed DUI fine once', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const initial = new Simulation(), player = initial.addPlayer('nightlife-ui', 'Evening resident', 'female');
  initial.state.minutes = 1000; initial.state.speed = 0; initial.state.eventsEnabled = false;
  const counter = initial.state.furniture.bar.find(prop => prop.kind === 'counter')!;
  Object.assign(player, { zone: 'bar', x: counter.x + 3, y: counter.y + (counter.h || 1) + .8, facing: 'up' });
  Object.assign(initial.state.npcs.bar_bartender, { zone: 'bar', x: counter.x + 3, y: counter.y - .8 });
  // The real client/scene connects only to this in-memory town, never a saved room.
  await page.route('**/api/rooms', route => route.fulfill({ status: 201, json: {
    roomId: 'NIGHT', code: 'NIGHT', playerId: player.id, token: 'nightlife-ui',
  } }));
  await page.routeWebSocket('**/ws?token=nightlife-ui', socket => {
    socket.send(JSON.stringify({ type: 'snapshot', state: initial.state, playerId: player.id }));
  });
  await page.goto('/'); await openNewSave(page);
  await page.getByRole('button', { name: 'Start a new life', exact: true }).click();
  await page.waitForFunction(() => (window as any).__INDORE__?.game.scene.getScene('town')?.actors.has('nightlife-ui'));
  await page.evaluate(async () => {
    const app = (window as any).__INDORE__, load = new Function('path', 'return import(path)');
    const { Simulation } = await load('/shared/sim.ts');
    const sim = new Simulation(structuredClone(app.api.getState())); sim.state.speed = 1;
    const control = { sim, commands: [] as any[], moves: [] as any[], results: [] as any[], emit: () => {
      app.api.state = sim.state;
      app.api.listeners.forEach((listener: Function) => listener({ state: sim.state, playerId: app.api.getPlayerId() }));
    } };
    app.api.send = (command: any) => {
      if (command.type === 'move') { control.moves.push(command); return; }
      control.commands.push(command); control.results.push(sim.command(app.api.getPlayerId(), command)); control.emit();
    };
    (window as any).__NIGHTLIFE_TEST__ = control;
    control.emit(); setInterval(control.emit, 100);
  });
  expect(await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').context())).toMatchObject({ nightlifeMenu: true });
  if (test.info().project.name === 'mobile') await page.getByRole('button', { name: 'Interact', exact: true }).tap();
  else await page.keyboard.press('e');
  await expect(page.locator('#phone-app-title')).toHaveText('After hours');
  await expect(page.getByRole('button', { name: 'Buy Beer', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Buy Beer', exact: true }).click();
  await expect(page.locator('[data-inventory-item="drink:beer"]')).toContainText('1 carried');
  expect(await page.evaluate(() => {
    const t = (window as any).__NIGHTLIFE_TEST__, p = t.sim.state.players['nightlife-ui'];
    return { cash: p.cash, beer: p.inventory['drink:beer'], level: p.intoxication?.level || 0 };
  })).toEqual({ cash: 2380, beer: 1, level: 0 });
  await page.locator('.phone-home-indicator').click();
  await page.locator('.app-tile[data-app="inventory"]').click();
  await page.getByRole('button', { name: 'Drink Beer', exact: true }).click();
  await expect(page.locator('[data-inventory-item="drink:beer"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__NIGHTLIFE_TEST__.sim.state.players['nightlife-ui'].intoxication.level)).toBe(18);

  await page.locator('.phone-home-indicator').click();
  await page.locator('.app-tile[data-app="travel"]').click();
  const homeTaxi = page.locator('[data-taxi-destination="playerhome"] button');
  await expect(homeTaxi).toBeEnabled(); await homeTaxi.click();
  await expect(page.locator('[data-taxi-status]')).toContainText(/driver|taxi/i);
  expect(await page.evaluate(() => (window as any).__NIGHTLIFE_TEST__.sim.state.taxiRides.filter((ride: any) => ride.stage !== 'cancelled').length)).toBe(1);
  await page.getByRole('button', { name: 'Cancel taxi · full refund', exact: true }).click();
  await expect(page.locator('[data-taxi-booking]')).toBeVisible();
  expect(await page.evaluate(() => {
    const t = (window as any).__NIGHTLIFE_TEST__, p = t.sim.state.players['nightlife-ui'];
    return { cash: p.cash, bank: p.bank, ride: p.taxiRideId, refunds: t.sim.state.ledger.filter((entry: any) => entry.reason === 'Taxi fare refund').length };
  })).toEqual({ cash: 2380, bank: 1500, ride: undefined, refunds: 1 });

  // An occupied taxi hides the passenger and keeps the camera with the car.
  await page.evaluate(() => {
    const t = (window as any).__NIGHTLIFE_TEST__, p = t.sim.state.players['nightlife-ui'];
    const taxi = t.sim.state.vehicles.find((vehicle: any) => vehicle.companyId === 'taxi');
    Object.assign(taxi, { zone: 'town', x: 80, y: 58 });
    Object.assign(p, { zone: 'town', x: 50, y: 58, ridingVehicleId: taxi.id }); t.emit();
  });
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__, scene = app.game.scene.getScene('town');
    const p = app.api.getState().players['nightlife-ui'], taxi = scene.vehicles.get(p.ridingVehicleId);
    return taxi?.visible && [scene.actors,scene.labels,scene.thoughts,scene.speeches].every(map => map.get(p.id)?.visible === false)
      && Math.abs(scene.cameras.main.midPoint.x - taxi.x) < 2;
  });
  await page.evaluate(() => { (window as any).__NIGHTLIFE_TEST__.moves.length = 0; });
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).__NIGHTLIFE_TEST__.moves)).toEqual([]);

  // A blackout blocks both outgoing inputs and client prediction even before hospital admission.
  await page.evaluate(() => {
    const t = (window as any).__NIGHTLIFE_TEST__, p = t.sim.state.players['nightlife-ui'];
    delete p.ridingVehicleId;
    Object.assign(p, { zone: 'playerhome', x: 10, y: 15, intoxication: { level: 0, lastUpdatedAt: t.sim.state.minutes, blackoutUntil: t.sim.state.minutes + 120 } });
    p.inventory['drink:beer'] = 1; t.emit();
  });
  await page.locator('.phone-home-indicator').click();
  await page.locator('.app-tile[data-app="inventory"]').click();
  await expect(page.getByRole('button', { name: 'Drink Beer', exact: true })).toBeDisabled();
  await expect(page.locator('[data-inventory-item="drink:beer"]')).toContainText('Recover before going out or drinking.');
  await page.evaluate(() => {
    const t = (window as any).__NIGHTLIFE_TEST__, scene = (window as any).__INDORE__.game.scene.getScene('town');
    t.moves.length = 0; t.maxBlackoutMovement = 0;
    t.recordBlackoutPose = () => {
      const pose = scene.localMovement.pose;
      if (pose) t.maxBlackoutMovement = Math.max(t.maxBlackoutMovement, Math.hypot(pose.x - 10, pose.y - 15));
    };
    scene.events.on('postupdate', t.recordBlackoutPose);
  });
  await page.keyboard.down('d'); await page.waitForTimeout(400); await page.keyboard.up('d');
  expect(await page.evaluate(() => {
    const t = (window as any).__NIGHTLIFE_TEST__, scene = (window as any).__INDORE__.game.scene.getScene('town');
    scene.events.off('postupdate', t.recordBlackoutPose);
    return { moves: t.moves.length, distance: t.maxBlackoutMovement };
  })).toEqual({ moves: 0, distance: 0 });

  // Produce the traffic bill through actual witnessed movement and surrender.
  await page.evaluate(() => {
    const t = (window as any).__NIGHTLIFE_TEST__, sim = t.sim, p = sim.state.players['nightlife-ui'];
    delete p.ridingVehicleId;
    p.cash = 250; p.bank = 2000;
    Object.assign(p, { zone: 'town', x: 50, y: 58, intoxication: { level: 80, lastUpdatedAt: sim.state.minutes } });
    const officer = Object.values(sim.state.npcs).find((actor: any) => actor.job === 'Police officer' && actor.npcRoster[0]?.[0] <= 1000 && actor.npcRoster[0]?.[1] > 1000) as any;
    Object.assign(officer, { zone: 'town', x: 50, y: 62, facing: 'up' });
    sim.state.vehicles.push({ id: 'nightlife-ui-car', kind: 'sedan', name: 'Resident car', color: 0x78919e,
      zone: 'town', x: 50, y: 58, facing: 'right', fuel: 100, health: 100, ownerId: p.id });
    sim.command(p.id, { type: 'vehicle', vehicleId: 'nightlife-ui-car' });
    sim.command(p.id, { type: 'move', dx: 1, dy: 0 }); sim.tick(.1);
    p.zone = 'police'; sim.command(p.id, { type: 'surrender' }); t.emit();
  });
  await page.locator('.phone-home-indicator').click();
  await page.locator('.app-tile[data-app="bills"]').click();
  const fine = page.locator('article.bill-card').filter({ hasText: 'Drink-driving fine' });
  await expect(fine).toContainText('₹750 outstanding');
  if (test.info().project.name === 'mobile') {
    const buttonBounds = await fine.getByRole('button', { name: 'Pay with bank · ₹750', exact: true }).boundingBox();
    expect(buttonBounds!.width).toBeGreaterThanOrEqual(100);
    expect(await page.locator('#phone-content').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  }
  await page.locator('#phone-wrap').screenshot({ path: test.info().outputPath('nightlife-bills-unpaid.png'), animations: 'disabled' });
  await fine.getByRole('button', { name: 'Pay with bank · ₹750', exact: true }).click();
  await expect(fine).toContainText('₹1,000 paid');
  await expect(fine.getByRole('button')).toHaveCount(0);
  expect(await page.evaluate(() => {
    const t = (window as any).__NIGHTLIFE_TEST__, p = t.sim.state.players['nightlife-ui'];
    return { bank: p.bank, debt: p.debt, paid: t.commands.filter((command: any) => command.type === 'payBill').length };
  })).toEqual({ bank: 1250, debt: 0, paid: 1 });
  await page.locator('#phone-wrap').screenshot({ path: test.info().outputPath('nightlife-bills.png'), animations: 'disabled' });

  // Friday's day off does not hide a shift that started on Thursday night.
  await page.evaluate(() => {
    const t = (window as any).__NIGHTLIFE_TEST__, p = t.sim.state.players['nightlife-ui'];
    t.sim.state.minutes = 4 * 1440 + 60;
    t.sim.state.npcs.taxi_night1.npcRoster = [null,null,null,[1320,1800],null,null,null];
    p.contacts.push('taxi_night1'); t.emit();
  });
  await page.locator('.phone-home-indicator').click();
  await page.locator('.app-tile[data-app="contacts"]').click();
  await page.locator('.contact-row[data-id="taxi_night1"]').click();
  const roster = page.locator('#phone-content details.resident-roster[data-resident-id="taxi_night1"]');
  await expect(roster.locator('summary')).toContainText('On duty until 06:00 · overnight shift');
  await roster.locator('summary').click();
  await expect(roster.locator('.roster-days > span')).toHaveCount(7);
  await expect(roster.locator('.roster-days > span').nth(3)).toHaveText('Thu22:00–06:00');
  await expect(roster.locator('.roster-days > span').nth(4)).toHaveText('FriDay off');
  await page.evaluate(() => {
    const t = (window as any).__NIGHTLIFE_TEST__;
    t.sim.state.minutes++;t.sim.state.npcs.taxi_night1.activity = 'Finishing overnight taxi duty';t.emit();
  });
  await expect(page.locator('.conversation-head')).toContainText('Finishing overnight taxi duty');
  await expect(roster).toHaveAttribute('open', '');
  expect(errors).toEqual([]);
});
