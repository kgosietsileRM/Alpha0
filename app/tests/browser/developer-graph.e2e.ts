import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { setChecked, pickOption } from './studio';

test('visual developer graph connects, rejects cycles and exports an installable panel', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  const board = page.getByLabel('Developer node graph');
  await expect(board).toBeVisible();
  const button = board.locator('article').filter({ has: page.getByLabel('button label') });
  const head = button.locator('header');
  const before = await button.boundingBox();
  const h = (await head.boundingBox())!;
  await page.mouse.move(h.x + 40, h.y + 15);
  await page.mouse.down();
  await page.mouse.move(h.x + 90, h.y + 45, { steps: 5 });
  await page.mouse.up();
  const after = await button.boundingBox();
  expect(after!.x).toBeGreaterThan(before!.x + 30);
  await page.getByLabel('Plugin name').fill('Graph tools');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Action');
  await page.getByRole('menuitem', { name: 'Action', exact: true }).click();
  const actions = board.locator('article').filter({ has: page.getByLabel('Action command') });
  await pickOption(actions.nth(1).getByLabel('Action command'), 'save');
  await actions.nth(0).getByLabel('action next output').click();
  await actions
    .nth(1)
    .getByRole('button', { name: /Connect to action/ })
    .click();
  await expect(board.locator('svg[width="1"] path')).toHaveCount(2);
  await actions.nth(1).getByLabel('action next output').click();
  await actions
    .nth(0)
    .getByRole('button', { name: /Connect to action/ })
    .click();
  await expect(page.getByRole('status').filter({ hasText: 'cycle' })).toContainText('cycle');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const content = await readFile((await file.path())!);
  const payload = JSON.parse(content.toString());
  expect(payload.actions[0].next).toBe(payload.actions[1].id);
  const moved = payload.layout.find((p: { id: string }) => p.id === 'button');
  expect(moved.x).toBeGreaterThan(70);
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .getByLabel('Choose plugin graph')
    .setInputFiles({ name: 'graph.a0x', mimeType: 'application/json', buffer: content });
  await expect(page.getByRole('status').filter({ hasText: 'Opened plugin graph.' })).toBeVisible();
  await expect(board.locator('article').filter({ has: page.getByLabel('button label') })).toHaveCSS(
    'left',
    `${moved.x}px`
  );

  await page.reload();
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await expect(page.getByLabel('Plugin name')).toHaveValue('Graph tools');
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  await page
    .locator('label')
    .filter({ hasText: '+ Add local files' })
    .locator('input')
    .setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer: content });
  await page.getByRole('button', { name: 'Review & install' }).click();
  const review = page.getByRole('dialog', { name: 'Install Graph tools' });
  await expect(review).toContainText('Open export');
  await expect(review).toContainText('Save project');
  await review.getByRole('button', { name: 'Install', exact: true }).click();
  await page.getByRole('button', { name: 'Open panel' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Graph tools' }).getByRole('button', { name: 'Export' })
  ).toBeVisible();
});

test('Developer canvas supports zoom, panning, framing and drag-to-connect', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  const board = page.getByLabel('Developer node graph');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Action');
  await page.getByRole('menuitem', { name: 'Action', exact: true }).click();
  const actions = board.locator('article').filter({ has: page.getByLabel('Action command') });
  const from = actions.nth(0).getByLabel('action next output');
  const to = actions.nth(1).getByRole('button', { name: /Connect to action/ });
  const a = (await from.boundingBox())!,
    b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(board.locator('svg[width="1"] path')).toHaveCount(2);
  const node = actions.first();
  const initial = (await node.boundingBox())!;
  const r = (await board.boundingBox())!;
  await page.mouse.move(r.x + r.width - 40, r.y + r.height - 40);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(r.x + r.width - 10, r.y + r.height - 20);
  await page.mouse.up({ button: 'middle' });
  expect((await node.boundingBox())!.x).toBeGreaterThan(initial.x + 20);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page.getByTitle('Frame all nodes')).toHaveText('125%');
  await page.getByRole('button', { name: 'Frame all nodes', exact: true }).click();
  await expect(node).toBeInViewport();
});

test('Developer installs a reviewed graph directly into the local plugin manager', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('Direct local plugin');
  page.once('dialog', async (dialog) => {
    expect(dialog.message()).toContain('Open export');
    await dialog.accept();
  });
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plugin installed' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  const item = page.locator('article').filter({ hasText: 'Direct-local-plugin.a0x' });
  await expect(item.getByRole('button', { name: 'Uninstall' })).toBeVisible();
  await item.getByRole('button', { name: 'Open panel' }).click();
  await expect(page.getByRole('dialog', { name: 'Direct local plugin' })).toBeVisible();
});

test('Developer reopens and updates a local panel without duplicate packages', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('Revision test');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plugin installed' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  await pickOption(page.getByLabel('Application mode'), 'Developer');
  await page.getByRole('button', { name: 'Local plugins' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('menuitem', { name: 'Revision-test.a0x · Installed' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Opened plugin graph' })).toBeVisible();
  await page.getByLabel('button label').fill('Updated control');
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Local plugin updated' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  const items = page.locator('article').filter({ hasText: 'Revision-test.a0x' });
  await expect(items).toHaveCount(1);
  await items.getByRole('button', { name: 'Open panel' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Revision test' }).getByRole('button', { name: 'Updated control' })
  ).toBeVisible();
});

test('Developer refuses to overwrite a local plugin changed since it was opened', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('Concurrent edit');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plugin installed' })).toBeVisible();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('alpha0-content', 1);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const item = await new Promise<any>((resolve, reject) => {
      const r = db.transaction('items').objectStore('items').getAll();
      r.onsuccess = () => resolve(r.result.find((x: { name: string }) => x.name === 'Concurrent-edit.a0x'));
      r.onerror = () => reject(r.error);
    });
    const plugin = JSON.parse(await item.file.text());
    plugin.description = 'Changed elsewhere';
    item.file = new File([JSON.stringify(plugin)], item.name, { type: 'application/json' });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('items', 'readwrite');
      tx.objectStore('items').put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.getByLabel('button label').fill('My local revision');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'changed since it was opened' })).toBeVisible();
});

test('Developer panel graph has grouped undo and redo for node moves and edits', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  const board = page.getByLabel('Developer node graph');
  const input = page.getByLabel('Plugin name');
  const initial = await input.inputValue();
  await input.fill('Renamed');
  await input.blur();
  await page.getByRole('button', { name: 'Undo graph edit' }).click();
  await expect(input).toHaveValue(initial);
  await page.getByRole('button', { name: 'Redo graph edit' }).click();
  await expect(input).toHaveValue('Renamed');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Slider');
  await page.getByRole('menuitem', { name: 'Slider', exact: true }).click();
  await expect(board.locator('article').filter({ has: page.getByLabel('slider label') })).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo graph edit' }).click();
  await expect(board.locator('article').filter({ has: page.getByLabel('slider label') })).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo graph edit' }).click();
  const slider = board.locator('article').filter({ has: page.getByLabel('slider label') });
  const before = await slider.evaluate((e) => ({ left: e.style.left, top: e.style.top }));
  const h = (await slider.locator('header').boundingBox())!;
  await page.mouse.move(h.x + 40, h.y + 15);
  await page.mouse.down();
  await page.mouse.move(h.x + 80, h.y + 45, { steps: 10 });
  await page.mouse.up();
  await expect(slider).not.toHaveCSS('left', before.left);
  await page.getByRole('button', { name: 'Undo graph edit' }).click();
  await expect(slider).toHaveCSS('left', before.left);
  await expect(slider).toHaveCSS('top', before.top);
});

test('Developer wires nested panel layout containers, rejects cycles, and installs the layout', async ({
  page,
}) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('Nested layout');
  const board = page.getByLabel('Developer node graph');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Row');
  await page.getByRole('menuitem', { name: 'Row', exact: true }).click();
  const row = board.locator('article').filter({ has: page.getByLabel('row label') });
  await board.getByLabel('heading layout output').click();
  await row.getByRole('button', { name: /Connect to row/ }).click();
  const preview = page.locator('[data-plugin-panel]');
  await expect(preview.locator('[data-panel-container="row"]')).toContainText('My tools');
  await board.getByLabel('button layout output').click();
  await row.getByRole('button', { name: /Connect to row/ }).click();
  await expect(
    preview.locator('[data-panel-container="row"]').getByRole('button', { name: 'Export' })
  ).toBeVisible();
  await board.getByRole('button', { name: 'Move button earlier' }).click();
  await expect(preview.locator('[data-panel-container="row"]').locator(':scope > *').first()).toHaveText(
    'Export'
  );
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Column');
  await page.getByRole('menuitem', { name: 'Column', exact: true }).click();
  const column = board.locator('article').filter({ has: page.getByLabel('column label') });
  await row.getByLabel('row layout output').click();
  await column.getByRole('button', { name: /Connect to column/ }).click();
  await expect(preview.locator('[data-panel-container="column"] [data-panel-container="row"]')).toHaveCount(
    1
  );
  await column.getByLabel('column layout output').click();
  await row.getByRole('button', { name: /Connect to row/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'cycle' })).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plugin installed' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  const item = page.locator('article').filter({ hasText: 'Nested-layout.a0x' });
  await item.getByRole('button', { name: 'Open panel' }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Nested layout' })
      .locator('[data-panel-container="column"] [data-panel-container="row"]')
      .getByRole('button', { name: 'Export' })
  ).toBeVisible();
});

test('panel preview simulates button actions without running them', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.locator('[data-plugin-panel]').getByRole('button', { name: 'Export' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Would run: Open export' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: /Export/ })).toHaveCount(0);
});

test('toggle change events push execution through a branch in preview and installed panel', async ({
  page,
}) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('Change event');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Toggle');
  await page.getByRole('menuitem', { name: 'Toggle', exact: true }).click();
  await page.getByLabel('toggle label').fill('Fire export');
  const board = page.getByLabel('Developer node graph');
  await board.getByLabel('toggle change output').click();
  await board
    .locator('article')
    .filter({ has: page.getByLabel('Action command') })
    .getByRole('button', { name: /Connect to action/ })
    .click();
  const preview = page.locator('[data-plugin-panel]');
  await setChecked(preview.getByLabel('Fire export'), true);
  await expect(page.getByRole('status').filter({ hasText: 'Would run: Open export' })).toBeVisible();
  page.once('dialog', (d) => {
    expect(d.message()).toContain('Open export');
    return d.accept();
  });
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plugin installed' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  await page
    .locator('article')
    .filter({ hasText: 'Change-event.a0x' })
    .getByRole('button', { name: 'Open panel' })
    .click();
  await setChecked(page.getByRole('dialog', { name: 'Change event' }).getByLabel('Fire export'), true);
  await expect(page.getByRole('dialog', { name: /Export/i })).toBeVisible();
});
