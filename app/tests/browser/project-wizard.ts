import { expect, type Page } from '@playwright/test';

export interface NewProjectOptions {
  name?: string;
  preset?: RegExp | string;
  w?: number;
  h?: number;
  fps?: number;
  frames?: number;
}

export async function submitNewProject(page: Page, options: NewProjectOptions = {}) {
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await expect(dialog).toBeVisible();
  const next = dialog.getByRole('button', { name: 'Next', exact: true });
  if (await next.isVisible()) {
    if (options.preset) await dialog.getByRole('button', { name: options.preset }).click();
    await next.click();
  }
  await expect(dialog.locator('#np-name')).toBeVisible();
  if (options.name !== undefined) await dialog.locator('#np-name').fill(options.name);
  if (options.w !== undefined) await dialog.locator('#np-width').fill(String(options.w));
  if (options.h !== undefined) await dialog.locator('#np-height').fill(String(options.h));
  if (options.fps !== undefined) await dialog.locator('#np-fps').fill(String(options.fps));
  if (options.frames !== undefined) {
    const fps = Number(await dialog.locator('#np-fps').inputValue());
    await dialog.locator('#np-seconds').fill(String(options.frames / fps));
  }
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}
