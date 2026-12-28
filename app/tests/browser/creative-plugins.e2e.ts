import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { pickOption } from './studio';

test('creative plugin installs, attaches to Artist and disables when uninstalled', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Your content library/ }).click();
  await page.getByRole('button', { name: 'Add creative starter packages' }).click();
  const item = page.locator('article').filter({ hasText: 'alpha0_sound_bed-0.2.0.a0x' });
  await expect(item).toBeVisible();
  await item.getByRole('button', { name: 'Review & install' }).click();
  const review = page.getByRole('dialog', { name: 'Install Generative Sound Bed' });
  await expect(review).toContainText('no external code');
  await review.getByRole('button', { name: 'Install', exact: true }).click();
  await expect(item.getByRole('button', { name: 'Uninstall' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Artist');
  await page.locator('#column-head [data-act=add-menu]').click();
  await page.locator('#popover [data-act=new-layer][data-v=nodes]').click();
  await page.locator('#tabs [data-v=nodes]').click();
  await page.locator('#modebar [aria-label="Graph presets"]').click();
  await page.getByRole('menuitem', { name: 'Installed plugins' }).click();
  await page.getByRole('menuitem', { name: 'Generative Sound Bed' }).click();
  await page
    .getByRole('dialog', { name: 'Generative Sound Bed' })
    .getByRole('button', { name: 'Use plugin' })
    .click();
  await expect(page.locator('[data-node-kind="tone"]')).toHaveCount(2);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-act=save]').first().click(),
  ]);
  const saved = JSON.parse(await readFile((await file.path())!, 'utf8'));
  const scene = Object.values(saved.project.scenes) as Array<{
    layers: Array<{ pluginDependency?: { id: string; version: string } }>;
  }>;
  expect(scene.flatMap((s) => s.layers).find((l) => l.pluginDependency)?.pluginDependency).toEqual({
    id: 'alpha0_sound_bed',
    version: '0.2.0',
  });
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  await item.getByRole('button', { name: 'Uninstall' }).click();
  await expect(item.getByRole('button', { name: 'Review & install' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Artist');
  await expect(page.getByRole('alert').filter({ hasText: 'Missing plugin: alpha0_sound_bed' })).toBeVisible();
});

test('Artist can package a creative graph as a validated a0x', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Animate, edit and compose/ }).click();
  await page.locator('#column-head [data-act=add-menu]').click();
  await page.locator('#popover [data-act=new-layer][data-v=nodes]').click();
  await page.locator('#tabs [data-v=nodes]').click();
  await page.locator('#modebar [aria-label="Graph presets"]').click();
  await page.getByRole('menuitem', { name: 'Creative starters' }).click();
  await page.getByRole('menuitem', { name: 'Generative sound bed' }).click();
  await page.locator('#modal [type=submit]').click();
  await page.locator('#modebar [aria-label="Node graph options"]').click();
  await page.getByRole('menuitem', { name: 'Package creative plugin…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Package creative plugin' });
  await dialog.getByLabel('Plugin name').fill('My sound graph');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Create package' }).click(),
  ]);
  const p = JSON.parse(await readFile((await download.path())!, 'utf8'));
  expect(p.name).toBe('My sound graph');
  expect(p.kind).toBe('sound');
  expect(p.graph.nodes.some((n: { kind: string }) => n.kind === 'tone')).toBe(true);
});

test('authored creative graphs can be installed locally and used without file transfer', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Animate, edit and compose/ }).click();
  await page.locator('#column-head [data-act=add-menu]').click();
  await page.locator('#popover [data-act=new-layer][data-v=nodes]').click();
  await page.locator('#tabs [data-v=nodes]').click();
  await page.locator('#modebar [aria-label="Graph presets"]').click();
  await page.getByRole('menuitem', { name: 'Creative starters' }).click();
  await page.getByRole('menuitem', { name: 'Generative sound bed' }).click();
  await page.locator('#modal [type=submit]').click();
  await page.locator('#modebar [aria-label="Node graph options"]').click();
  await page.getByRole('menuitem', { name: 'Package creative plugin…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Package creative plugin' });
  await dialog.getByLabel('Plugin name').fill('Authored Sound');
  await dialog.getByLabel('Plugin ID').fill('authored_sound');
  await pickOption(dialog.getByLabel('Destination'), 'install');
  page.once('dialog', (d) => d.accept());
  await dialog.getByRole('button', { name: 'Create package' }).click();
  await expect(page.getByText('Creative plugin installed.', { exact: false })).toBeVisible();
  await page.locator('#modebar [aria-label="Graph presets"]').click();
  await page.getByRole('menuitem', { name: 'Installed plugins' }).click();
  await expect(page.getByRole('menuitem', { name: /Authored Sound/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  const item = page.locator('article').filter({ hasText: 'Authored-Sound-0.1.0.a0x' });
  await expect(item.getByRole('button', { name: 'Uninstall' })).toBeVisible();
});

test('Marketplace rejects a conflicting installed creative plugin identity', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Your content library/ }).click();
  await page.getByRole('button', { name: 'Add creative starter packages' }).click();
  const original = page.locator('article').filter({ hasText: 'alpha0_sound_bed-0.2.0.a0x' });
  await original.getByRole('button', { name: 'Review & install' }).click();
  await page
    .getByRole('dialog', { name: 'Install Generative Sound Bed' })
    .getByRole('button', { name: 'Install', exact: true })
    .click();
  await expect(original.getByRole('button', { name: 'Uninstall' })).toBeVisible();
  const raw = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('alpha0-content', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const items = await new Promise<Array<{ name: string; file: File }>>((resolve, reject) => {
      const request = db.transaction('items').objectStore('items').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const data = JSON.parse(
      await items.find((item) => item.name === 'alpha0_sound_bed-0.2.0.a0x')!.file.text()
    );
    data.description = 'Conflicting version';
    db.close();
    return JSON.stringify(data);
  });
  await page
    .locator('label')
    .filter({ hasText: '+ Add local files' })
    .locator('input')
    .setInputFiles({
      name: 'conflict.a0x',
      mimeType: 'application/json',
      buffer: Buffer.from(raw),
    });
  const conflict = page.locator('article').filter({ hasText: 'conflict.a0x' });
  await conflict.getByRole('button', { name: 'Review & install' }).click();
  await expect(page.getByRole('alert')).toContainText('different installed plugin');
  await expect(conflict.getByRole('button', { name: 'Review & install' })).toBeVisible();
});
