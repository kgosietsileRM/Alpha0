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
  if (options.preset) {
    const format = dialog.locator('#np-format');
    await format.locator('[role="combobox"]').click();
    const values = await dialog.getByRole('option').evaluateAll((els) =>
      els.map((el) => ({
        value: el.getAttribute('data-value') ?? '',
        label: el.textContent ?? '',
      }))
    );
    const matchIndex = values.findIndex((v) =>
      options.preset instanceof RegExp
        ? options.preset.test(v.label)
        : v.label.includes(String(options.preset))
    );
    if (matchIndex >= 0) await dialog.getByRole('option').nth(matchIndex).click();
    else await page.keyboard.press('Escape');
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
