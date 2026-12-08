import { openNewSave } from './startup';
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { Simulation } from '../../shared/sim';
import { CAREERS } from '../../shared/world';
import { workstationApproach } from '../../shared/workplace';
import type { Role } from '../../shared/types';
import { driveCompanyDelivery } from '../helpers/delivery';
import { uniformForRole } from '../../shared/clothing';

const playerIds = ['appearance-local', 'appearance-friend'];

function town() {
  const sim = new Simulation();
  sim.addPlayer(playerIds[0], 'Local worker', 'male', 0x397e82);
  sim.addPlayer(playerIds[1], 'Visiting worker', 'female', 0xb85170);
  sim.state.hostId = playerIds[0];
  sim.state.minutes = 800;
  sim.state.eventsEnabled = false;
  return sim;
}

async function renderTown(page: Page) {
  const initial = town(); initial.state.speed = 0;
  let socket: WebSocketRoute;
  let revision = 0;
  // Exercise the real Connection and Phaser scene without creating saved towns.
  await page.route('**/api/rooms', route => route.fulfill({ status: 201, json: {
    roomId: 'SPRITE', code: 'SPRITE', playerId: playerIds[0], token: 'workplace-appearance',
  } }));
  await page.routeWebSocket(/\/\?token=/, () => {});
  await page.routeWebSocket('**/ws?token=workplace-appearance', route => {
    socket = route;
    route.send(JSON.stringify({ type: 'snapshot', state: initial.state, playerId: playerIds[0] }));
  });
  await page.goto('/');
  const start = page.getByRole('button', { name: 'Start a new life', exact: true });
  await expect(start.or(page.getByRole('button', { name: 'Skip intro', exact: true })).or(page.getByRole('button', { name: 'New Save', exact: true })).first()).toBeVisible();
  if (!await start.isVisible()) await openNewSave(page);
  await page.getByRole('button', { name: 'Start a new life', exact: true }).click();
  await page.waitForFunction(id => (window as any).__INDORE__?.game.scene.getScene('town')?.actors.has(id), playerIds[0]);
  return async (sim: Simulation) => {
    sim.state.speed = 0;
    sim.state.revision = ++revision;
    socket.send(JSON.stringify({ type: 'snapshot', state: sim.state, playerId: playerIds[0] }));
    await page.waitForFunction(value => (window as any).__INDORE__.api.getState().revision === value, revision);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  };
}

async function appearance(page: Page) {
  return page.evaluate(ids => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return ids.map(id => {
      const sprite = scene.actors.get(id), frame = sprite.frame;
      const canvas = document.createElement('canvas'); canvas.width = frame.cutWidth; canvas.height = frame.cutHeight;
      canvas.getContext('2d')!.drawImage(sprite.texture.getSourceImage(), frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, 0, 0, canvas.width, canvas.height);
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      const pixelHash = pixels.reduce((hash, value) => Math.imul(hash ^ value, 16777619) >>> 0, 2166136261);
      return { texture: sprite.texture.key, scaleX: sprite.scaleX, scaleY: sprite.scaleY, pixelHash };
    });
  }, playerIds);
}

async function outfitPixels(page: Page) {
  return page.evaluate(async ids => {
    const load = new Function('path', 'return import(path)');
    const { actorPortrait, actorVariant } = await load('/client/actor-art.ts');
    const { makeLimeActor } = await load('/client/sprites.ts');
    const app = (window as any).__INDORE__, scene = app.game.scene.getScene('town');
    const pixels = (source: CanvasImageSource, x: number, width: number) => {
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = 32;
      canvas.getContext('2d')!.drawImage(source, x, 0, width, 32, 0, 0, width, 32);
      return canvas.getContext('2d')!.getImageData(0, 0, width, 32).data;
    };
    const protectedColors = new Set([0xffcbb0, 0xf6ae9f, 0xf69784, 0xffb893, 0xe19b9b,
      0xbba386, 0xc9a495, 0xbf8b78, 0xa77a67, 0xb57972, 0xaa5e56, 0xb58472, 0xb2736d,
      0x5d6043, 0x5f694a, 0x687253, 0x957350, 0x8d7051, 0x8a6552, 0x555157, 0x5d585f]);
    return Promise.all(ids.map(async id => {
      const actor = app.api.getState().players[id], sprite = scene.actors.get(id);
      const pose = sprite.texture.key.startsWith('lime-sit-front-') ? 'sit-front' : sprite.texture.key.startsWith('lime-sit-') ? 'sit' : 'run';
      const source = scene.textures.get(`lime-${actorVariant(actor)}-${pose}`).getSourceImage();
      // Check every animation frame and facing, including the remote avatar.
      const width = source.width;
      const original = pixels(source, 0, width), drawn = pixels(sprite.texture.getSourceImage(), 0, width);
      const plain = { ...actor, outfitId: undefined };
      const tinted = pixels(scene.textures.get(makeLimeActor(scene, plain, pose)).getSourceImage(), 0, width);
      let identityChanges = 0, alphaChanges = 0, changedFabric = 0, stitching = 0;
      for (let index = 0; index < original.length; index += 4) {
        const row = Math.floor(index / 4 / width), color = original[index] << 16 | original[index + 1] << 8 | original[index + 2];
        const changed = [0, 1, 2, 3].some(channel => original[index + channel] !== drawn[index + channel]);
        if (changed && (row < (pose === 'run' ? 22 : 24) || protectedColors.has(color))) identityChanges++;
        if (original[index + 3] !== drawn[index + 3]) alphaChanges++;
        if (changed) changedFabric++;
        if ([0, 1, 2, 3].some(channel => tinted[index + channel] !== drawn[index + channel])) stitching++;
      }
      const portrait = new Image(); portrait.src = await actorPortrait(actor); await portrait.decode();
      const portraitPixels = pixels(portrait, 0, 16);
      const worldDown = pixels(scene.textures.get(makeLimeActor(scene, actor, 'run')).getSourceImage(), 18 * 16, 16);
      return { identityChanges, alphaChanges, changedFabric, stitching, portraitMatches: portraitPixels.every((value, i) => value === worldDown[i]), pose };
    }));
  }, playerIds);
}

function purchaseUniforms(sim: Simulation, role: Role) {
  const tailor = Object.values(town().state.npcs).find(actor => actor.workplace === 'tailor')!;
  Object.assign(tailor, { zone: 'tailor', shift: [0, 1440], workdays: 7 });
  sim.state.npcs[tailor.id] = tailor;
  for (const id of playerIds) {
    const actor = sim.state.players[id], place = { zone: actor.zone, x: actor.x, y: actor.y };
    const desk = sim.state.furniture.tailor.find(prop => prop.kind === 'desk')!;
    Object.assign(actor, { zone: 'tailor', ...workstationApproach(sim.state, actor, desk, 'tailor') });
    expect(sim.command(id, { type: 'clothingBuy', outfitId: 'denim-shirt' })).toContain('Bought');
    expect(sim.command(id, { type: 'clothingWear', outfitId: 'denim-shirt' })).toContain('Wearing');
    expect(sim.command(id, { type: 'clothingBuy', outfitId: uniformForRole(role)!.id })).toContain('Bought');
    Object.assign(actor, place);
  }
  sim.state.npcs = {};
}

function prepare(role: Role) {
  const sim = town();
  for (const id of playerIds) sim.command(id, { type: 'job', role });
  // Keep this fixture focused on player work, without unrelated resident routines.
  sim.state.npcs = {};
  for (const id of playerIds) {
    const actor = sim.state.players[id], zone = CAREERS[role].buildingId;
    const station = sim.state.furniture[zone].find(prop => prop.kind === (role === 'courier' ? 'desk' : CAREERS[role].prop))!;
    Object.assign(actor, { zone });
    Object.assign(actor, workstationApproach(sim.state, actor, station, zone));
    if (role === 'courier') {
      expect(sim.command(id, { type: 'work' })).toContain('Parcel collected');
      driveCompanyDelivery(sim, id, actor.delivery!);
      const counter = sim.state.furniture[actor.delivery!].find(prop => prop.kind === 'counter')!;
      Object.assign(actor, workstationApproach(sim.state, actor, counter, actor.delivery!));
    }
    actor.activity = 'Standing'; actor.facing = 'down';
  }
  return sim;
}

test('work start, completion and cancellation preserve both players and their chosen clothes in every career', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const render = await renderTown(page);
  for (const role of Object.keys(CAREERS) as Role[]) {
    const sim = prepare(role);
    await render(sim);
    const idle = await appearance(page);
    for (let i = 0; i < playerIds.length; i++) {
      expect(idle[i].texture).toBe(`lime-run-${playerIds[i]}-${sim.state.players[playerIds[i]].color}`);
      expect(idle[i].scaleX).toBe(.9);
    }
    sim.state.speed = 1;
    for (const id of playerIds) expect(sim.command(id, { type: 'work' }), role).toContain('Task started');
    await render(sim);
    expect(await appearance(page), `${role}: starting work`).toEqual(idle);
    sim.state.speed = 1; sim.tick(6);
    await render(sim);
    expect(await appearance(page), `${role}: ongoing work`).toEqual(idle);
    sim.state.speed = 1; sim.tick(7);
    for (const id of playerIds) expect(sim.state.players[id].activity).toBe('Task completed');
    await render(sim);
    expect(await appearance(page), `${role}: completed work`).toEqual(idle);

    if (role === 'courier') continue;
    sim.state.speed = 1;
    for (const id of playerIds) {
      expect(sim.command(id, { type: 'work' })).toContain('Task started');
      Object.assign(sim.state.players[id], { x: 20, y: 16 });
    }
    sim.tick(.1);
    for (const id of playerIds) expect(sim.state.players[id].activity).toBe('Work task cancelled');
    await render(sim);
    expect(await appearance(page), `${role}: cancelled work`).toEqual(idle);
  }
  // A genuinely hurt worker still uses the injury pose; a healthy paramedic
  // assisting an injured resident retains their own normal avatar.
  const injury = prepare('paramedic');
  for (const id of playerIds) expect(injury.command(id, { type: 'work' })).toContain('Task started');
  injury.state.players[playerIds[0]].needs.health = 10;
  await render(injury);
  const injured = await appearance(page);
  expect(injured[0].texture).toContain(`person-${playerIds[0]}-`);
  expect(injured[1].texture).toContain(`lime-run-${playerIds[1]}-`);
  expect(errors).toEqual([]);
});

test('seated office work retains each avatar and outfit', async ({ page }) => {
  const render = await renderTown(page), sim = prepare('coder');
  for (const id of playerIds) sim.state.players[id].activity = 'emote:sit';
  await render(sim);
  const sitting = await appearance(page);
  for (const activity of ['Coding', 'Reviewing project', 'Consulting', 'Accounts']) {
    for (const id of playerIds) sim.state.players[id].activity = activity;
    await render(sim);
    const working = await appearance(page);
    for (let i = 0; i < playerIds.length; i++) {
      expect(working[i].texture, activity).toBe(sitting[i].texture);
      expect(working[i].texture).toContain('lime-sit-front-');
      expect(working[i].scaleX).toBe(sitting[i].scaleX);
      expect(working[i].scaleY).toBe(sitting[i].scaleY);
    }
  }
});

test('office residents sit in their chairs facing the laptop like the local player', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const render = await renderTown(page), sim = town();
  const workers = Object.values(sim.state.npcs).filter(actor => actor.workplace === 'office').slice(0, 3);
  for (const actor of workers) Object.assign(actor, {
    zone: 'office', ...(sim as any).anchor(actor, 'desk', 'office'), facing: 'up',
    activity: actor.job === 'Office manager' ? 'Reviewing project tasks' : 'Coding at laptop',
  });
  const local = sim.state.players[playerIds[0]], chair = sim.state.furniture.office.find(prop => prop.id === 'office:chair3')!;
  Object.assign(local, { zone: 'office', x: chair.x + .5, y: chair.y + .5, facing: 'up', activity: 'Coding at laptop' });
  sim.state.players[playerIds[1]].zone = 'town';
  await render(sim);
  const ids = [local.id, ...workers.map(actor => actor.id)];
  await page.waitForFunction(ids => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return ids.every(id => scene.actors.get(id)?.texture.key.startsWith('lime-sit-front-'));
  }, ids);
  const seated = await page.evaluate(ids => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return ids.map(id => {
      const actor = scene.state.players[id] || scene.state.npcs[id], sprite = scene.actors.get(id), frame = sprite.frame;
      const chair = scene.staticObjects.find((object: any) => object.list?.some((child: any) => child.frame?.name === 'chair-office')
        && Math.abs(object.x - actor.x * 16) < .1 && Math.abs(object.y - actor.y * 16) < .1);
      const canvas = document.createElement('canvas'); canvas.width = frame.cutWidth; canvas.height = frame.cutHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(sprite.texture.getSourceImage(), frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let first = canvas.height, last = 0;
      for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) if (pixels[(y * canvas.width + x) * 4 + 3]) {
        first = Math.min(first, y); last = Math.max(last, y + 1);
      }
      const chairArt = chair?.list.find((child: any) => child.frame?.name === 'chair-office');
      return { id, frame: Number(frame.name), texture: sprite.texture.key, chair: !!chair,
        offsetX: sprite.x - actor.x * 16, offsetY: sprite.y - actor.y * 16,
        depth: sprite.depth, chairDepth: chair?.depth,
        head: sprite.y + (first - sprite.displayOriginY) * sprite.scaleY,
        feet: sprite.y + (last - sprite.displayOriginY) * sprite.scaleY,
        chairTop: chair && chair.y + chairArt.y - chairArt.displayHeight,
        chairBottom: chair && chair.y + chairArt.y };
    });
  }, ids);
  for (const actor of seated) {
    expect(actor.chair, actor.id).toBe(true);
    expect(actor.texture).toContain('lime-sit-front-');
    expect(actor.frame, `${actor.id}: facing laptop`).toBeGreaterThanOrEqual(6);
    expect(actor.frame).toBeLessThan(12);
    expect(actor.offsetX).toBeCloseTo(0, 1); expect(actor.offsetY).toBeCloseTo(0, 1);
    expect(actor.depth, `${actor.id}: body behind chair back`).toBeLessThan(actor.chairDepth);
    expect(actor.head, `${actor.id}: head above chair`).toBeLessThan(actor.chairTop);
    expect(actor.feet, `${actor.id}: sitting on seat`).toBeLessThanOrEqual(actor.chairBottom + 1);
  }
  await page.evaluate(() => { document.querySelector<HTMLElement>('#ui')!.style.display = 'none'; });
  await page.screenshot({ path: `test-results/office-seating-${testInfo.project.name}.png`, animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('Narmada Tech has a distinct reachable workstation for every employee', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'Office overview artifact uses the desktop camera.');
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const render = await renderTown(page), sim = town();
  const workers = Object.values(sim.state.npcs).filter(actor => actor.workplace === 'office');
  const destinations = workers.map(actor => {
    const point = (sim as any).anchor(actor, 'desk', 'office');
    Object.assign(actor, { zone: 'office', ...point, facing: 'up',
      activity: actor.job === 'Office manager' ? 'Reviewing project tasks' : 'Coding at laptop' });
    return point;
  });
  expect(new Set(destinations.map(point => `${point.x},${point.y}`)).size).toBe(workers.length);
  await render(sim);
  await page.evaluate(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    scene.setZone('office'); scene.overview = false;
    document.querySelector<HTMLElement>('#ui')!.style.display = 'none';
  });
  await page.waitForFunction(ids => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return ids.every((id: string) => scene.actors.get(id)?.texture.key.startsWith('lime-sit-'));
  }, workers.map(actor => actor.id));
  const rendered = await page.evaluate(ids => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return {
      desks: scene.state.furniture.office.filter((prop: any) => prop.kind === 'desk').length,
      workers: ids.map((id: string) => {
        const sprite = scene.actors.get(id), actor = scene.state.npcs[id];
        return { id, pose: sprite.texture.key, x: Math.round(sprite.x / 16 * 10) / 10,
          y: Math.round(sprite.y / 16 * 10) / 10, facing: actor.facing };
      }),
    };
  }, workers.map(actor => actor.id));
  expect(rendered.desks).toBe(10);
  expect(rendered.workers.every((worker: any) => worker.pose.startsWith('lime-sit-') && worker.facing === 'up')).toBe(true);
  expect(new Set(rendered.workers.map((worker: any) => `${worker.x},${worker.y}`)).size).toBe(workers.length);
  await page.screenshot({ path: 'artifacts/narmada-tech-workplaces-desktop.png', animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('purchased uniforms preserve faces and hair during every career and restore casual clothes after work', async ({ page }) => {
  const render = await renderTown(page);
  for (const role of Object.keys(CAREERS) as Role[]) {
    const sim = prepare(role); purchaseUniforms(sim, role);
    await render(sim);
    const idle = await appearance(page), uniform = uniformForRole(role)!;
    for (let i = 0; i < playerIds.length; i++) {
      expect(idle[i].texture).toBe(`lime-run-${playerIds[i]}-${uniform.color}-${uniform.id}`);
      expect(idle[i].scaleX).toBe(.9); expect(idle[i].scaleY).toBe(.9);
    }
    for (const pixels of await outfitPixels(page)) {
      expect(pixels.identityChanges, `${role}: identity`).toBe(0);
      expect(pixels.alphaChanges, `${role}: silhouette`).toBe(0);
      expect(pixels.changedFabric, `${role}: visible clothes`).toBeGreaterThan(0);
      expect(pixels.stitching, `${role}: uniform detail`).toBeGreaterThan(0);
      expect(pixels.portraitMatches, `${role}: portrait`).toBe(true);
    }
    sim.state.speed = 1;
    for (const id of playerIds) expect(sim.command(id, { type: 'work' }), role).toContain('Task started');
    await render(sim); expect(await appearance(page), `${role}: task begins`).toEqual(idle);
    sim.state.speed = 1; sim.tick(6);
    await render(sim); expect(await appearance(page), `${role}: task underway`).toEqual(idle);
    sim.state.speed = 1; sim.tick(7);
    await render(sim); expect(await appearance(page), `${role}: task ends`).toEqual(idle);
    for (const id of playerIds) sim.state.players[id].activity = 'emote:sit';
    await render(sim);
    for (const seated of await appearance(page)) { expect(seated.texture).toContain(`-${uniform.color}-${uniform.id}`); expect(seated.scaleX).toBe(.9); }
    for (const pixels of await outfitPixels(page)) {
      expect(pixels.pose).toBe('sit-front'); expect(pixels.identityChanges, `${role}: seated identity`).toBe(0);
      expect(pixels.alphaChanges).toBe(0); expect(pixels.changedFabric).toBeGreaterThan(0);
      expect(pixels.portraitMatches).toBe(true);
    }
    sim.state.speed = 1; sim.state.minutes = Math.max(...playerIds.map(id => sim.state.players[id].shift![1])) + 1; sim.tick(.1);
    for (const id of playerIds) { expect(sim.state.players[id].outfitId).toBe('denim-shirt'); sim.state.players[id].activity = 'Standing'; }
    await render(sim);
    for (const casual of await appearance(page)) expect(casual.texture).toContain(`-${0x557eab}-denim-shirt`);
  }
});

test('the real Rang Tailors counter opens shift clothing and equips a purchased apron', async ({ page }) => {
  const render = await renderTown(page), sim = town(); sim.command(playerIds[0], { type: 'job', role: 'barista' });
  const actor = sim.state.players[playerIds[0]], counter = sim.state.furniture.tailor.find(prop => prop.kind === 'counter')!;
  Object.assign(actor, { zone: 'tailor', x: counter.x + (counter.w || 1) / 2, y: counter.y + (counter.h || 1) + .7, facing: 'up' });
  const tailor = Object.values(sim.state.npcs).find(resident => resident.workplace === 'tailor')!;
  Object.assign(tailor, { zone: 'tailor', shift: [0, 1440], workdays: 7 });
  await render(sim);
  await page.evaluate(async () => {
    const app = (window as any).__INDORE__, load = new Function('path', 'return import(path)');
    const { Simulation } = await load('/shared/sim.ts');
    const fixture = new Simulation(structuredClone(app.api.getState())); fixture.state.speed = 1;
    app.api.send = (command: any) => {
      if (command.type === 'move') return;
      fixture.command(app.api.getPlayerId(), command);
      app.api.state = fixture.state;
      app.api.listeners.forEach((listener: Function) => listener({ state: fixture.state, playerId: app.api.getPlayerId() }));
    };
    app.api.state = fixture.state;
    app.api.listeners.forEach((listener: Function) => listener({ state: fixture.state, playerId: app.api.getPlayerId() }));
    (window as any).__TAILOR_RENDER__ = fixture;
  });
  expect(await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').context())).toMatchObject({ tailorCatalogue: true });
  if (test.info().project.name === 'mobile') await page.getByRole('button', { name: 'Interact', exact: true }).tap();
  else await page.keyboard.press('e');
  await expect(page.locator('#phone-app-title')).toHaveText('Rang Tailors');
  await expect(page.locator('[data-clothing-collection="work"] .clothing-card')).toHaveCount(8);
  await expect(page.getByRole('button', { name: 'Buy Barista apron', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Buy Barista apron', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Owned Barista apron', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => {
    const fixture = (window as any).__TAILOR_RENDER__, player = fixture.state.players['appearance-local'];
    return { cash: player.cash, quantity: player.inventory['clothing:uniform-barista'] };
  })).toEqual({ cash: 2250, quantity: 1 });
  await page.waitForFunction(id => (window as any).__INDORE__.game.scene.getScene('town').actors.get(id).texture.key.endsWith('-uniform-barista'), playerIds[0]);
  await page.screenshot({ path: `artifacts/clothing/tailor-world-${test.info().project.name}.png`, animations: 'disabled' });
});
