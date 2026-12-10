import { expect, test, type Page } from '@playwright/test';
import { openNewSave } from './startup';

async function mountUI(page: Page, history = false) {
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/, () => {});
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async history => {
    const load = new Function('path', 'return import(path)');
    const [{ GameUI }, { Simulation }] = await Promise.all([load('/client/ui.ts'), load('/shared/sim.ts')]);
    const sim = new Simulation(); sim.addPlayer('dirty-ui', 'Aviral', 'male');
    const state = sim.state, player = state.players['dirty-ui'], npc = state.npcs.rahul;
    state.minutes = 600; state.speed = 1; state.hostId = player.id;
    Object.assign(npc, { zone: player.zone, x: player.x + 1, y: player.y });
    player.contacts.push(npc.id);
    if (history) for (let index = 0; index < 36; index++) state.messages.push({
      id: `history-${index}`, from: npc.id, to: player.id,
      text: `Neighbourhood conversation ${index}. Let us catch up after work and share the news from around town.`,
      at: 500 + index, channel: 'phone', source: 'ai',
    });
    const listeners: Function[] = [], commands: unknown[] = [];
    let pending: { resolve: () => void; reject: (reason: Error) => void } | undefined;
    const control: any = {
      state, player, npc, commands, connection: 'connected',
      ai: { enabled: true, queued: 0, models: [], status: 'connected' },
      emit: () => listeners.forEach(fn => fn({ state, playerId: player.id, ai: control.ai })),
      resolve: () => {
        state.messages.push({ id: 'new-reply', from: npc.id, to: player.id, text: 'Yes, see you after work.', at: state.minutes, channel: 'phone', source: 'ai' });
        control.emit(); pending?.resolve(); pending = undefined;
      },
    };
    const api = {
      getState: () => state, getPlayerId: () => player.id, getConnection: () => control.connection,
      onSnapshot: (fn: Function) => listeners.push(fn), onNotice: () => {}, send: (command: unknown) => commands.push(command),
      request: async (command: unknown) => {
        commands.push(command);
        return { type: 'commandResult', requestId: 'fixture-command', ok: true, text: 'confirmed' };
      },
      chat: (id: string, text: string, channel: string) => {
        state.messages.push({ id: 'new-outgoing', from: player.id, to: id, text, channel, at: state.minutes }); control.emit();
        return new Promise<void>((resolve, reject) => { pending = { resolve, reject }; });
      },
    };
    new GameUI(api); control.emit(); (window as any).__DIRTY_UI__ = control;
  }, history);
}

async function refreshPanels(page: Page) {
  await page.waitForTimeout(950);
  await page.evaluate(() => (window as any).__DIRTY_UI__.emit());
}

test('HUD portraits stay visible across snapshots and update appearance, time and needs', async ({ page }) => {
  await mountUI(page);
  const portrait = page.locator('#player-avatar img'); await expect(portrait).toBeVisible();
  const original = await portrait.getAttribute('src');
  await page.evaluate(() => {
    const t = (window as any).__DIRTY_UI__;
    t.portrait = document.querySelector('#player-avatar img'); t.sun = document.querySelector('#time-icon svg');
    t.avatarChanges = 0;
    t.observer = new MutationObserver((records: MutationRecord[]) => { t.avatarChanges += records.filter(record => record.type === 'childList').length; });
    t.observer.observe(document.querySelector('#player-avatar'), { childList: true, subtree: true });
    for (let i = 0; i < 25; i++) { t.player.x += .01; t.state.revision++; t.emit(); }
  });
  await refreshPanels(page);
  expect(await page.evaluate(() => {
    const t = (window as any).__DIRTY_UI__;
    return { portrait: t.portrait === document.querySelector('#player-avatar img'), sun: t.sun === document.querySelector('#time-icon svg'), changes: t.avatarChanges };
  })).toEqual({ portrait: true, sun: true, changes: 0 });
  await page.evaluate(() => {
    const t = (window as any).__DIRTY_UI__;
    t.player.color = 0xd1a644; t.player.name = 'Aviral Sharma'; t.player.cash = 1234;
    t.player.needs.water = 12; t.player.job = 'Senior developer'; t.state.minutes = 1200; t.state.speed = 5; t.emit();
  });
  await expect(portrait).toBeVisible(); await expect(portrait).not.toHaveAttribute('src', original!);
  await expect(page.locator('#player-avatar .avatar')).toHaveAttribute('aria-label', 'Aviral Sharma');
  await expect(page.locator('#cash')).toHaveText('₹1,234'); await expect(page.locator('#world-time')).toHaveText('20:00');
  await expect(page.locator('#world-speed .time-speed')).toHaveText(['1×', '3×', '5×']); await expect(page.locator('#world-speed [data-speed="5"]')).toHaveClass(/active/); await expect(page.locator('#player-role')).toHaveText('Senior developer');
  await expect(page.locator('[data-need=water]')).toHaveClass(/need-critical/);
  await expect(page.locator('[data-need=water] small')).toHaveText('12');
  expect(await page.evaluate(() => {
    const t = (window as any).__DIRTY_UI__;
    return { samePortrait: t.portrait === document.querySelector('#player-avatar img'), changedSun: t.sun !== document.querySelector('#time-icon svg') };
  })).toEqual({ samePortrait: true, changedSun: true });
});

test('chat refreshes preserve drafts, selection and history position while delivering corrected and pending replies', async ({ page }) => {
  await mountUI(page, true);
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Messages', exact: true }).click();
  await page.locator('.contact-row[data-id=rahul]').click();
  const input = page.getByRole('textbox', { name: 'Message to Rahul Mehta' }), log = page.locator('#message-list');
  await input.fill('Keep this draft while the world changes.');
  await input.evaluate((node: HTMLInputElement) => node.setSelectionRange(5, 15));
  await log.evaluate(node => { node.scrollTop = 120; });
  const scroll = await log.evaluate(node => node.scrollTop);
  await page.evaluate(() => {
    const t = (window as any).__DIRTY_UI__;
    t.input = document.querySelector('input[aria-label="Message to Rahul Mehta"]'); t.article = document.querySelector('#message-list article');
    t.messageChanges = 0; t.logObserver = new MutationObserver((records: MutationRecord[]) => t.messageChanges += records.length);
    t.logObserver.observe(document.querySelector('#message-list'), { subtree: true, childList: true });
  });
  await refreshPanels(page);
  expect(await page.evaluate(() => {
    const t = (window as any).__DIRTY_UI__;
    return { sameInput: t.input === document.activeElement, sameMessage: t.article === document.querySelector('#message-list article'), changes: t.messageChanges };
  })).toEqual({ sameInput: true, sameMessage: true, changes: 0 });
  await expect(input).toHaveValue('Keep this draft while the world changes.');
  expect(await input.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd])).toEqual([5, 15]);
  expect(await log.evaluate(node => node.scrollTop)).toBe(scroll);

  await page.evaluate(() => {
    const t = (window as any).__DIRTY_UI__;
    const reply = t.state.messages.find((message: any) => message.id === 'history-0');
    reply.text = 'Corrected server reply.'; reply.source = 'offline';
    t.ai.status = 'fallback'; t.ai.reason = 'Temporarily offline.';
  });
  await refreshPanels(page);
  await expect(log.locator('article').first()).toContainText('Corrected server reply.');
  await expect(log.locator('article small').first()).toContainText('Offline');
  await expect(input).toBeFocused(); await expect(input).toHaveValue('Keep this draft while the world changes.');
  expect(await input.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd])).toEqual([5, 15]);
  expect(await log.evaluate(node => node.scrollTop)).toBe(scroll);

  await input.fill('Are you there?'); await input.press('Enter');
  const waiting = page.getByRole('status', { name: 'Waiting for a reply' }); await expect(waiting).toContainText('Replying');
  await input.fill('Follow-up draft.');
  await page.evaluate(() => { const t = (window as any).__DIRTY_UI__; t.connection = 'reconnecting'; t.emit(); });
  await expect(waiting).toContainText('Reconnecting');
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeDisabled();
  await page.evaluate(() => { const t = (window as any).__DIRTY_UI__; t.connection = 'connected'; t.resolve(); });
  await expect(waiting).toBeHidden(); await expect(log.locator('.message-in').last()).toContainText('Yes, see you after work.');
  await expect(input).toHaveValue('Follow-up draft.'); await expect(input).toBeFocused();
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeEnabled();
});

test('manager mail retains an open draft and selection when new mail arrives', async ({ page }) => {
  await mountUI(page);
  await page.evaluate(() => {
    const t = (window as any).__DIRTY_UI__;
    t.state.workEmails = [{ id: 'mail-1', playerId: t.player.id, subject: 'Daily briefing', body: 'Please finish your assigned work today.', at: 600, source: 'authored', replies: [] }]; t.emit();
  });
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Work email', exact: true }).click();
  const email = page.locator('details.work-email');
  if (await email.getAttribute('open') === null) await email.locator('summary').click();
  const draft = page.getByRole('textbox', { name: 'Reply to Daily briefing' });
  await draft.fill('I will finish the work and send a clear update.');
  await draft.evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(7, 20));
  await refreshPanels(page);
  await expect(draft).toBeFocused(); await expect(page.locator('details.work-email')).toHaveAttribute('open', '');
  await page.evaluate(() => {
    const t = (window as any).__DIRTY_UI__;
    t.state.workEmails.push({ id: 'mail-2', playerId: t.player.id, subject: 'New assignment', body: 'A new assignment is available.', at: 601, source: 'authored', replies: [] });
  });
  await refreshPanels(page);
  await expect(page.locator('details.work-email')).toHaveCount(2);
  await expect(page.locator('details[data-email-id=mail-1]')).toHaveAttribute('open', '');
  await expect(draft).toBeFocused(); await expect(draft).toHaveValue('I will finish the work and send a clear update.');
  expect(await draft.evaluate((node: HTMLTextAreaElement) => [node.selectionStart, node.selectionEnd])).toEqual([7, 20]);
  await page.locator('details[data-email-id=mail-1]').getByRole('button', { name: 'Send reply', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__DIRTY_UI__.commands.at(-1))).toEqual({ type: 'workEmailReply', emailId: 'mail-1', text: 'I will finish the work and send a clear update.' });
});

test('recruitment consent survives refresh while joining follows availability changes', async ({ page }) => {
  await mountUI(page);
  await page.evaluate(() => {
    const t = (window as any).__DIRTY_UI__, recruiter = t.state.npcs.malwa_recruiter;
    t.state.minutes = 1320; Object.assign(t.player, { zone: recruiter.zone, x: recruiter.x + 1, y: recruiter.y });
    t.player.gangRecruitment = { malwa: { status: 'invited', startedAt: 1200, expiresAt: 1800, targetId: 'rahul' } }; t.emit();
  });
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.getByRole('button', { name: 'Underworld', exact: true }).click();
  const choice = page.locator('[data-gang-choice=malwa]'), consent = choice.getByRole('checkbox'), join = choice.getByRole('button', { name: 'Join Malwa Riders', exact: true });
  await expect(join).toBeDisabled(); await consent.check(); await expect(join).toBeEnabled();
  await refreshPanels(page); await expect(consent).toBeChecked(); await expect(join).toBeEnabled();
  await page.evaluate(() => { const t = (window as any).__DIRTY_UI__; t.connection = 'reconnecting'; });
  await refreshPanels(page); await expect(consent).toBeChecked(); await expect(join).toBeDisabled();
  await page.evaluate(() => { const t = (window as any).__DIRTY_UI__; t.connection = 'connected'; });
  await refreshPanels(page); await expect(consent).toBeChecked(); await expect(join).toBeEnabled();
});
