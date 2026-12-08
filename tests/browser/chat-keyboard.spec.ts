import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('chat accepts gameplay letters and editing keys without moving the player or triggering shortcuts', async ({ page }) => {
  await page.goto('/'); await openNewSave(page);
  await page.getByRole('button', { name: 'Start a new life', exact: true }).click();
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors.has(app.api.getPlayerId());
  });
  await page.evaluate(() => {
    const { api } = (window as any).__INDORE__;
    // Keep the real game keyboard and UI, but use a private conversation so
    // keyboard checks neither change the saved town nor request AI replies.
    api.socket.onmessage = () => {};
    api.state = structuredClone(api.getState());
    const state = api.state, player = state.players[api.getPlayerId()], npc = state.npcs.rahul;
    Object.assign(npc, { zone: player.zone, x: player.x + 1, y: player.y });
    player.contacts.push(npc.id);
    const commands: any[] = [], messages: any[] = [];
    const emit = () => api.listeners.forEach((fn: Function) => fn({ state, playerId: player.id }));
    api.send = (command: any) => commands.push(command);
    api.chat = async (id: string, text: string, channel: string) => {
      messages.push({ id, text, channel });
      state.messages.push({ id: crypto.randomUUID(), from: player.id, to: id, text, channel, at: state.minutes });
      emit();
    };
    (window as any).__KEYBOARD_TEST__ = { commands, messages };
    emit();
    window.dispatchEvent(new CustomEvent('select-npc', { detail: npc.id }));
  });

  const nearby = page.getByRole('textbox', { name: 'Talk to Rahul Mehta' });
  const letters = 'abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ 123';
  await nearby.pressSequentially(letters);
  await expect(nearby).toHaveValue(letters);
  await nearby.press('ControlOrMeta+A');
  await nearby.pressSequentially('a wasd efvp message');
  await nearby.press('ArrowLeft');
  await nearby.press('Backspace');
  await expect(nearby).toHaveValue('a wasd efvp messae');
  await expect(page.locator('#phone-wrap')).not.toBeVisible();
  await nearby.press('Enter');
  await expect(page.locator('#person-panel .message-out').last()).toContainText('a wasd efvp messae');

  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Messages', exact: true }).click();
  await page.locator('.contact-row[data-id="rahul"]').click();
  const phone = page.getByRole('textbox', { name: 'Message to Rahul Mehta' });
  await phone.pressSequentially(letters);
  await expect(phone).toHaveValue(letters);
  await phone.press('ControlOrMeta+A');
  await phone.pressSequentially('a wasd efvp phone message');
  await phone.press('Enter');
  await expect(page.locator('#message-list .message-out').last()).toContainText('a wasd efvp phone message');
  expect(await page.evaluate(() => (window as any).__KEYBOARD_TEST__.messages)).toEqual([
    { id: 'rahul', text: 'a wasd efvp messae', channel: 'nearby' },
    { id: 'rahul', text: 'a wasd efvp phone message', channel: 'phone' },
  ]);
  expect(await page.evaluate(() => (window as any).__KEYBOARD_TEST__.commands.filter((command: any) =>
    command.type === 'move' && (command.dx || command.dy) || ['work', 'vehicle', 'enter', 'interact'].includes(command.type)))).toEqual([]);
  expect(await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').overview)).toBe(false);

  // A key released after its input loses focus must not leak into walking.
  await phone.focus();
  await page.keyboard.down('a');
  await phone.evaluate(input => (input as HTMLElement).blur());
  await page.waitForTimeout(150);
  await page.keyboard.up('a');
  expect(await page.evaluate(() => (window as any).__KEYBOARD_TEST__.commands.filter((command: any) =>
    command.type === 'move' && (command.dx || command.dy)))).toEqual([]);

  // Gameplay still receives WASD after leaving the composer.
  await page.keyboard.down('a');
  await page.waitForFunction(() => (window as any).__KEYBOARD_TEST__.commands.some((command: any) =>
    command.type === 'move' && command.dx === -1));
  await page.keyboard.up('a');
});
