import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { createState } from '../../shared/world';
import { ensureGangWorld, GANGS } from '../../shared/gang-world';
import { openNewSave } from './startup';

async function residentTown(page: Page) {
  const state = createState(); ensureGangWorld(state);
  state.speed = 0; state.minutes = 281; state.eventsEnabled = false;
  const player = { ...structuredClone(state.npcs.rahul), id: 'resident-navigation', name: 'Navigation tester',
    zone: 'town', home: 'playerhome', x: 80, y: 27, online: true, contacts: [], discoveredGangs: [] as ('malwa' | 'sarafa')[] };
  state.players = { [player.id]: player }; state.hostId = player.id;
  const recruiter = state.npcs.malwa_recruiter;
  Object.assign(recruiter, { zone: GANGS.malwa.roomId, x: 16, y: 20 });
  let socket: WebSocketRoute;
  await page.route('**/api/rooms', route => route.fulfill({ json: { roomId: 'RESIDENT', code: 'RESIDENT', playerId: player.id, token: 'resident-navigation' } }));
  await page.routeWebSocket(/\/ws\?token=resident-navigation$/, route => {
    socket = route; route.send(JSON.stringify({ type: 'snapshot', state, playerId: player.id }));
  });
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/, () => {});
  await page.goto('/'); await openNewSave(page);
  await page.getByRole('button', { name: 'Start a new life', exact: true }).click();
  await expect(page.locator('#hud-minimap')).toHaveAttribute('data-zone', 'town');
  await page.evaluate(() => document.querySelector('#world-notices')?.replaceChildren());
  return { state, player, recruiter, emit: async () => {
    state.revision++; socket.send(JSON.stringify({ type: 'snapshot', state, playerId: player.id }));
    await page.waitForFunction(revision => (window as any).__INDORE__.api.getState().revision === revision, state.revision);
  } };
}

async function contacts(page: Page) {
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Phone home', exact: true }).click();
  await page.getByRole('button', { name: 'Contacts', exact: true }).click();
}

test('finding an underground recruiter marks their public meeting point and follows them on every map', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const town = await residentTown(page), entrance = GANGS.malwa.entrance;
  await contacts(page);
  await page.getByRole('button', { name: 'Find Vikrant Sen', exact: true }).click();
  await expect(page.locator('#phone-wrap')).toBeHidden();
  await expect(page.locator('#world-notices')).toContainText(/street meeting point/i);
  const minimap = page.locator('#hud-minimap');
  await expect(minimap).toHaveClass(/has-destination/);
  await expect(minimap.locator('.minimap-destination strong')).toHaveText('Vikrant Sen · street meeting point');
  await page.waitForFunction(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return scene.waypoint?.targetId === 'malwa_recruiter' && scene.minimap.view.route.length > 1 && scene.marker?.visible;
  });
  expect(await page.evaluate(() => {
    const app = (window as any).__INDORE__, scene = app.game.scene.getScene('town');
    return { pin: scene.waypoint, minimap: scene.minimap.view.waypoint, discovered: app.api.getState().players[app.api.getPlayerId()].discoveredGangs };
  })).toMatchObject({ pin: { ...entrance, zone: 'town', targetId: 'malwa_recruiter', meetingPoint: true }, minimap: entrance, discovered: [] });

  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Phone home', exact: true }).click();
  await page.getByRole('button', { name: 'Indore Maps', exact: true }).click();
  const marker = page.locator('[data-map-waypoint]');
  await expect(marker).toHaveAttribute('cx', String(entrance.x));
  await expect(marker).toHaveAttribute('cy', String(entrance.y));
  await expect(page.locator('[data-map-destination]')).toContainText('street meeting point');

  Object.assign(town.recruiter, { zone: 'town', x: 74, y: 58 }); await town.emit();
  await expect(marker).toHaveAttribute('cx', '74'); await expect(marker).toHaveAttribute('cy', '58');
  await expect(page.locator('[data-map-destination]')).not.toContainText('street meeting point');
  await page.getByRole('button', { name: 'Close phone', exact: true }).click();
  await expect(minimap.locator('.minimap-destination strong')).toHaveText('Vikrant Sen');
  await page.waitForFunction(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return scene.marker?.x === 74 * 16 && scene.marker?.y === 58 * 16 && scene.minimap.view.waypoint?.x === 74;
  });

  town.player.discoveredGangs = ['malwa'];
  Object.assign(town.recruiter, { zone: GANGS.malwa.roomId, x: 16, y: 20 }); await town.emit();
  await page.waitForFunction(() => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town');
    return scene.waypoint?.zone === 'gang_malwa' && !scene.waypoint.meetingPoint;
  });
  expect(await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').minimap.view.waypoint)).toEqual(entrance);
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await expect(marker).toHaveAttribute('cx', String(entrance.x));
  await expect(page.locator('[data-map-destination]')).toContainText('Underground');
  await page.getByRole('button', { name: 'Close phone', exact: true }).click();
  await page.screenshot({ path: `artifacts/resident-route-${test.info().project.name}.png` });
  expect(errors).toEqual([]);
});

test('an unavailable private resident never confirms a mark or replaces an existing route', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const town = await residentTown(page);
  await page.getByRole('button', { name: 'Navigate home', exact: true }).click();
  const previous = await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').waypoint);
  await contacts(page);
  await page.getByRole('button', { name: 'Find Maya Bedi', exact: true }).click();
  await expect(page.locator('#phone-wrap')).toBeVisible();
  await expect(page.locator('#world-notices')).not.toContainText('Maya Bedi marked');
  await expect(page.locator('#world-notices')).toContainText(/unavailable|not available|cannot.*locat|can't.*locat/i);
  expect(await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').waypoint)).toEqual(previous);
  expect(town.player.discoveredGangs).toEqual([]);
  await page.getByRole('button', { name: 'Back to phone home', exact: true }).click();
  await page.getByRole('button', { name: 'Indore Maps', exact: true }).click();
  await expect(page.locator('[data-map-waypoint]')).toHaveAttribute('cx', String(previous.x));
  await expect(page.locator('[data-map-waypoint]')).toHaveAttribute('cy', String(previous.y));
  await expect(page.locator('[data-map-destination]')).toContainText('Aangan Rental Apartments');
  expect(errors).toEqual([]);
});
