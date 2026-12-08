import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('vehicles use distinct model shapes and saved paint colours in the world and phone', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await openNewSave(page); await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors.has(app.api.getPlayerId());
  });
  await page.evaluate(() => (window as any).__INDORE__.api.send({ type: 'time', speed: 0 }));
  await page.waitForFunction(() => (window as any).__INDORE__.api.getState().speed === 0);
  const fleet = await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const { vehicleTexture, vehicleInfo } = await load('/client/vehicle-art.ts');
    const { chooseParkingSpot } = await load('/shared/parking.ts');
    const app = (window as any).__INDORE__, api = app.api, scene = app.game.scene.getScene('town');
    // The visual fixture keeps all test changes in a private cloned town.
    api.socket.onmessage = () => {}; api.send = () => {}; api.state = structuredClone(api.getState());
    const player = api.state.players[api.getPlayerId()];
    Object.assign(player, { zone: 'town', x: 27, y: 41, facing: 'right' });
    const kinds = ['car','hatchback','sedan','suv','van','pickup','auto','motorcycle','scooter','police','ambulance','fireengine'];
    // Exercise every renderer without granting the starting town free private vehicles.
    kinds.forEach((kind, i) => {
      const id = 'visual-fixture-' + kind;
      const parking = chooseParkingSpot(api.state, ['playerhome','home_office','garage','sarafa'][i % 4], id);
      if (!parking) throw new Error('No private visual fixture parking for ' + kind);
      api.state.vehicles.push({ id, kind, name: vehicleInfo(kind).label, ...parking, parking, color: 0x518b96, zone: 'town', fuel: 100, health: 100 });
    });
    api.listeners.forEach((listener: Function) => listener({ state: api.state, playerId: player.id }));
    const fingerprints = kinds.map(kind => {
      const key = vehicleTexture(scene, { kind, color: 0x518b96 });
      const source = scene.textures.get(key).getSourceImage() as HTMLCanvasElement;
      return source.toDataURL();
    });
    const red = vehicleTexture(scene, { kind: 'sedan', color: 0xba5844 });
    const blue = vehicleTexture(scene, { kind: 'sedan', color: 0x427aaf });
    (window as any).__VEHICLE_PREVIEW__ = { kinds, vehicleTexture, vehicleInfo, red, blue };
    return { models: [...new Set(api.state.vehicles.map((v: any) => v.kind))], uniqueShapes: new Set(fingerprints).size, differentPaint: scene.textures.get(red).getSourceImage().toDataURL() !== scene.textures.get(blue).getSourceImage().toDataURL() };
  });
  expect(fleet.uniqueShapes).toBe(12); expect(fleet.differentPaint).toBe(true);
  for (const kind of ['hatchback','sedan','suv','van','pickup','auto','motorcycle','scooter']) expect(fleet.models).toContain(kind);
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__, scene = app.game.scene.getScene('town');
    return app.api.state.vehicles.every((vehicle: any) => scene.vehicles.get(vehicle.id)?.texture.key === (window as any).__VEHICLE_PREVIEW__.vehicleTexture(scene, vehicle));
  });
  await page.screenshot({ path: `artifacts/vehicles-parking-${test.info().project.name}.png` });
  const repaint = await page.evaluate(() => {
    const app = (window as any).__INDORE__, scene = app.game.scene.getScene('town');
    const car = app.api.state.vehicles.find((v: any) => v.kind === 'hatchback');
    const before = scene.vehicles.get(car.id).texture.key; car.color = 0xbf4c36;
    return { id: car.id, before };
  });
  await page.waitForFunction(({ id, before }) => (window as any).__INDORE__.game.scene.getScene('town').vehicles.get(id).texture.key !== before, repaint);
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Car', exact: true }).click();
  for (const name of ['Hatchback','Sedan','SUV','Van','Pickup','Auto rickshaw','Motorcycle','Scooter']) await expect(page.locator('#phone-content')).toContainText(name);
  await page.getByRole('button', { name: 'Close phone', exact: true }).click();

  // Review the exact generated world textures at an enlarged pixel scale.
  await page.evaluate(() => {
    const app = (window as any).__INDORE__, scene = app.game.scene.getScene('town'), preview = (window as any).__VEHICLE_PREVIEW__;
    const gallery = document.createElement('canvas'); gallery.id = 'vehicle-art-review'; gallery.width = 600; gallery.height = 570;
    gallery.style.cssText = 'position:fixed;inset:0;z-index:100;background:#172b31;max-width:100vw;height:auto;image-rendering:pixelated;'; document.body.append(gallery);
    const ctx = gallery.getContext('2d')!; ctx.imageSmoothingEnabled = false; ctx.fillStyle = '#172b31'; ctx.fillRect(0, 0, 600, 570);
    preview.kinds.forEach((kind: string, i: number) => {
      const x = (i % 4) * 150 + 27, y = Math.floor(i / 4) * 190 + 12;
      const color = kind === 'fireengine' ? 0xba5146 : ['police','ambulance'].includes(kind) ? 0xe3e3d5 : [0x518b96,0xb76245,0xd1b15c,0x719466][i % 4];
      ctx.drawImage(scene.textures.get(preview.vehicleTexture(scene, { kind, color })).getSourceImage(), x, y, 96, 144);
      ctx.fillStyle = '#ffe0a5'; ctx.font = '12px monospace'; ctx.textAlign = 'center'; ctx.fillText(preview.vehicleInfo(kind).label, x + 48, y + 164);
    });
  });
  await page.locator('#vehicle-art-review').screenshot({ path: `artifacts/vehicle-variety-${test.info().project.name}.png` });
  expect(errors).toEqual([]);
});
