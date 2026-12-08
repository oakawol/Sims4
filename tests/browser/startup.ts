import { expect, type Page } from '@playwright/test';

export async function openTitle(page: Page) {
  const skip = page.getByRole('button', { name: 'Skip intro', exact: true });
  const newSave = page.getByRole('button', { name: 'New Save', exact: true });
  await expect(skip.or(newSave).first()).toBeVisible();
  // Keyboard skipping stays valid if the timed intro ends between actions.
  await page.keyboard.press('Escape');
  await expect(newSave).toBeVisible();
}

export async function openNewSave(page: Page) {
  await openTitle(page);
  await page.getByRole('button', { name: 'New Save', exact: true }).click();
}

export async function continueSave(page: Page) {
  await openTitle(page);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}
