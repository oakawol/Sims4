import { expect, test } from '@playwright/test';
import { openNewSave } from './startup';

test('notification stack stays compact on the right and inside the viewport', async ({ page }) => {
  await page.goto('/');
  await openNewSave(page);
  await page.getByLabel('Your name').fill('Aviral Notifications');
  await page.getByLabel('Town name').fill('Notification layout town');
  await page.getByRole('combobox', { name: 'Character', exact: true }).selectOption('male');
  await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => Boolean((window as any).__INDORE__?.api.getState()));

  const stack = page.locator('#world-notices');
  await page.evaluate(() => {
    const stack = document.querySelector('#world-notices')!;
    stack.replaceChildren(...[
      'Meal eaten. Hunger restored.',
      'Task started: Resolve a development ticket at your laptop.',
    ].map(message => {
      const toast = document.createElement('div');
      toast.className = 'toast';
      toast.setAttribute('role', 'status');
      const text = document.createElement('p');
      text.textContent = message;
      toast.append(text);
      return toast;
    }));
  });

  const geometry = await stack.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom, width: bounds.width };
  });
  const viewport = page.viewportSize()!;
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(viewport.width);
  expect(geometry.right).toBeGreaterThanOrEqual(viewport.width - 48);
  expect(geometry.width).toBeLessThanOrEqual(page.viewportSize()!.width < 700 ? 280 : 300);
  expect(geometry.top).toBeGreaterThanOrEqual(0);
  expect(geometry.bottom).toBeLessThanOrEqual(viewport.height);
  await expect(stack.locator('.toast')).toHaveCount(2);
  const entry = await stack.locator('.toast').last().evaluate(node => getComputedStyle(node).animationName);
  expect(entry).toBe('toast-slide-in');
});

test('notifications stay visible for five seconds before their exit animation', async ({ page }) => {
  await page.goto('/');
  await openNewSave(page);
  await page.getByLabel('Your name').fill('Notification timer');
  await page.getByLabel('Town name').fill('Notification timer town');
  await page.getByRole('combobox', { name: 'Character', exact: true }).selectOption('male');
  await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => Boolean((window as any).__INDORE__?.api.getState()));
  const lifecycle = await page.evaluate(() => {
    const app = (window as any).__INDORE__, api = app.api;
    document.querySelector('#world-notices')?.replaceChildren();
    const scheduled: Array<{ callback: Function; delay: number; args: unknown[] }> = [];
    const realSetTimeout = window.setTimeout;
    window.setTimeout = ((callback: TimerHandler, delay?: number, ...args: unknown[]) => {
      scheduled.push({ callback: callback as Function, delay: Number(delay) || 0, args });
      return scheduled.length as any;
    }) as typeof window.setTimeout;
    try {
      api.notices.at(-1)('A tiny test notification.');
      const toast = document.querySelector('#world-notices .toast')!;
      const visibleDelay = scheduled[0].delay, first = scheduled.shift()!;
      first.callback(...first.args);
      const entersExit = toast.classList.contains('toast-leave');
      const exitDelay = scheduled[0].delay, second = scheduled.shift()!;
      second.callback(...second.args);
      return { visibleDelay, exitDelay, entersExit, removedAfterExit: !toast.isConnected };
    } finally { window.setTimeout = realSetTimeout; }
  });
  expect(lifecycle).toEqual({ visibleDelay: 5000, exitDelay: 220, entersExit: true, removedAfterExit: true });
});
