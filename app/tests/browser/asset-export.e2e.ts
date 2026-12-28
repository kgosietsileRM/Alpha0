import { test, expect } from '@playwright/test';
import { openStudio } from './studio';
import { readFile } from 'node:fs/promises';

openStudio();
test('exports an editable SVG group as an Alpha0 asset and imports it again', async ({ page }) => {
  await page.evaluate(() =>
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })
  );
  await page.locator('#mediaInput').setInputFiles({
    name: 'Asset.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="red"/></svg>'
    ),
  });
  await page.locator('#layer-list [data-act=select-layer]').filter({ hasText: 'Asset' }).first().click();
  const download = page.waitForEvent('download', { timeout: 10000 });
  await page.getByRole('button', { name: 'Project menu' }).click();
  await page.locator('#popover [data-act=export-asset]').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.aa0$/);
  const path = await file.path();
  await page.locator('#mediaInput').setInputFiles({
    name: file.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: await readFile(path!),
  });
  await expect(page.locator('#library [data-asset]').filter({ hasText: 'Asset' })).toBeVisible();
});

test('property picker reaches all layers in a large asset and searches the full list', async ({ page }) => {
  await page.locator('#mediaInput').setInputFiles({
    name: 'Large.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40"/></svg>'
    ),
  });
  await page.locator('#layer-list [data-act=select-layer]').filter({ hasText: 'Large' }).first().click();
  await page.locator('#controls [data-act=asset-create]').first().click();
  await page.locator('#modal [type=submit]').click();
  await expect(page.locator('#controls')).toContainText('1 linked');
  await page.evaluate(async () => {
    const storePath = '/src/state/editor.ts',
      factoryPath = '/src/model/factory.ts';
    const store = await import(/* @vite-ignore */ storePath);
    const factory = await import(/* @vite-ignore */ factoryPath);
    const project = store.workingProject();
    const scene = project.scenes[store.readUI().scene];
    const instance = scene.layers.find((layer: { id: string }) => layer.id === store.readUI().sel[0]);
    const source = project.scenes[instance.child];
    for (let i = 0; i < 600; i++) {
      const layer = factory.makeLayer('shape', `Part ${String(i).padStart(3, '0')}`, '', source);
      layer.folder = source.layers[0].id;
      source.layers.push(layer);
    }
    store.useEditor.setState({ project: { ...project } });
  });
  await page.locator('#controls [data-act=asset-control]').first().click();
  const dialog = page.locator('#modal');
  const pages = dialog.getByRole('group', { name: 'layers pages' });
  await expect(pages).toContainText('Page 1 of 5');
  await pages.getByRole('button', { name: 'Next' }).click();
  await expect(pages).toContainText('Page 2 of 5');
  await dialog.getByLabel('Search layers').fill('Part 599');
  await expect(dialog.getByLabel('Part 599')).toBeVisible();
  await dialog.getByLabel('Part 599').check();
  await expect(dialog.getByLabel('Part 599')).toBeChecked();
});
