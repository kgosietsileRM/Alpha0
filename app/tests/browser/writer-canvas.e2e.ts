import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { openStudio, pickOption } from './studio';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
});
openStudio();

test('Writer drafts survive tab changes and support immediate undo and redo', async ({ page }) => {
  await pickOption(page.getByLabel('Application mode'), 'Writer');
  const script = page.locator('#alpha-script');
  await script.click();
  await page.keyboard.type('An immediate draft');
  await script.press('Control+z');
  await expect(script).toHaveText('');
  await script.press('Control+y');
  await expect(script).toContainText('An immediate draft');
  await page.getByRole('button', { name: 'Storyboard', exact: true }).click();
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(script).toContainText('An immediate draft');
});

test('saving immediately includes the current Writer draft', async ({ page }) => {
  await pickOption(page.getByLabel('Application mode'), 'Writer');
  const script = page.locator('#alpha-script');
  await script.click();
  await page.keyboard.type('Saved without waiting for the idle timer');
  const download = page.waitForEvent('download');
  await script.press('Control+s');
  const bytes = await readFile(await (await download).path());
  const manifest = JSON.parse(strFromU8(unzipSync(bytes)['project.json']));
  expect(manifest.document.project.story.script).toBe('Saved without waiting for the idle timer');
});

test('docks overlay the canvas and ruler guides can be created and removed', async ({ page }) => {
  const canvas = page.locator('#preview');
  const before = await canvas.boundingBox();
  expect(before).not.toBeNull();
  const bonePanel = page.locator('[data-rail=right] [data-v=bone2]');
  await bonePanel.click();
  expect(await canvas.boundingBox()).toEqual(before);
  await bonePanel.click();
  expect(await canvas.boundingBox()).toEqual(before);

  await page.locator('#viewbar [data-act=view-options]').click();
  await page.locator('#popover [data-act=toggle][data-v=rulers]').click();
  const ruler = await page.locator('[data-ruler=horizontal]').boundingBox();
  expect(ruler).not.toBeNull();
  const x = ruler!.x + ruler!.width / 2;
  await page.keyboard.down('Control');
  await page.mouse.move(x, ruler!.y + 8);
  await page.mouse.down();
  await page.mouse.move(x, ruler!.y + 100, { steps: 5 });
  await page.mouse.up();
  const guide = page.locator('[data-canvas-guide=y]');
  await expect(guide).toHaveCount(1);
  await page.mouse.dblclick(x, ruler!.y + 100);
  await page.keyboard.up('Control');
  await expect(guide).toHaveCount(0);
});
