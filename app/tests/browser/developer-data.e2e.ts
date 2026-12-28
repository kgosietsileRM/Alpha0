import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { setChecked, pickOption } from './studio';

test('typed data wires pull slider values into comparison and execution branch', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('Typed flow');
  const board = page.getByLabel('Developer node graph');
  async function add(name: string) {
    await page.getByRole('button', { name: 'Add Node', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search panel nodes' }).fill(name);
    await page.getByRole('menuitem', { name, exact: true }).click();
  }
  await add('Toggle');
  await add('Slider');
  await add('Number');
  await add('Compare');
  await add('Branch');
  await add('Action');
  await page.getByRole('button', { name: 'Frame all nodes', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Number value' }).fill('0.4');
  const actions = board.locator('article').filter({ has: page.getByLabel('Action command') });
  await pickOption(actions.nth(1).getByLabel('Action command'), 'guide');
  const branch = board.locator('article').filter({ has: page.getByLabel('Branch toggle') });
  await board.getByLabel('button button output').click();
  await branch.getByRole('button', { name: /Connect to branch/ }).click();
  await branch.getByLabel('branch next output').click();
  await actions
    .nth(0)
    .getByRole('button', { name: /Connect to action/ })
    .click();
  await branch.getByLabel('branch otherwise output').click();
  await actions
    .nth(1)
    .getByRole('button', { name: /Connect to action/ })
    .click();
  await board.getByLabel('slider value data output').click();
  await board.getByLabel('compare a data input').click();
  await expect(page.getByRole('status').filter({ hasText: 'Data connected.' })).toBeVisible();
  await board.getByLabel('number value data output').click();
  await board.getByLabel('compare b data input').click();
  await board.getByLabel('compare value data output').click();
  await board.getByLabel('branch condition data input').click();
  const preview = page.locator('[data-plugin-panel]');
  await preview.getByLabel('Slider').fill('0.8');
  await preview.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Would run: Open export' })).toBeVisible();
  await preview.getByLabel('Slider').fill('0.2');
  await preview.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Would run: Open guide' })).toBeVisible();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const p = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(p.dataLinks).toHaveLength(3);
  page.once('dialog', (d) => {
    expect(d.message()).toContain('Open guide');
    return d.accept();
  });
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plugin installed' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  await page
    .locator('article')
    .filter({ hasText: 'Typed-flow.a0x' })
    .getByRole('button', { name: 'Open panel' })
    .click();
  const panel = page.getByRole('dialog', { name: 'Typed flow' });
  await panel.getByLabel('Slider').fill('0.8');
  await panel.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByRole('dialog', { name: /Export/i })).toBeVisible();
});

test('data links control widget visibility and reject incompatible sockets', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  const board = page.getByLabel('Developer node graph');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Toggle');
  await page.getByRole('menuitem', { name: 'Toggle', exact: true }).click();
  await page.getByLabel('toggle label').fill('Show title');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Number');
  await page.getByRole('menuitem', { name: 'Number', exact: true }).click();
  await page.getByRole('button', { name: 'Frame all nodes', exact: true }).click();
  await board.getByLabel('number value data output').click();
  await board.getByLabel('heading visible data input').click();
  await expect(page.getByRole('status').filter({ hasText: 'Incompatible data sockets' })).toBeVisible();
  await board.getByLabel('toggle value data output').click();
  await board.getByLabel('heading visible data input').click();
  const preview = page.locator('[data-plugin-panel]');
  await expect(preview.getByRole('heading', { name: 'My tools' })).toHaveCount(0);
  await setChecked(preview.getByLabel('Show title'), true);
  await expect(preview.getByRole('heading', { name: 'My tools' })).toBeVisible();
  await setChecked(preview.getByLabel('Show title'), false);
  await expect(preview.getByRole('heading', { name: 'My tools' })).toHaveCount(0);
});

test('data cables support drag-to-connect and reject cycles', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  const board = page.getByLabel('Developer node graph');
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Add Node', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Logic');
    await page.getByRole('menuitem', { name: 'Logic', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Frame all nodes', exact: true }).click();
  const logic = board.locator('[data-data-node="logic"]');
  const output = logic.nth(0).getByLabel('logic value data output'),
    input = logic.nth(1).getByLabel('logic a data input');
  const a = (await output.boundingBox())!,
    b = (await input.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole('status').filter({ hasText: 'Data connected.' })).toBeVisible();
  await logic.nth(1).getByLabel('logic value data output').click();
  await logic.nth(0).getByLabel('logic a data input').click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Data graph cannot contain a cycle' })
  ).toBeVisible();
});

test('number field drives typed comparisons and survives export', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  for (const name of ['Number field', 'Compare', 'Number']) {
    await page.getByRole('button', { name: 'Add Node', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search panel nodes' }).fill(name);
    await page.getByRole('menuitem', { name, exact: true }).click();
  }
  await page.getByLabel('numberField label').fill('Threshold');
  await page.getByLabel('Number field max').fill('10');
  await pickOption(page.getByLabel('compare operation'), 'less');
  await page.getByRole('spinbutton', { name: 'Number value' }).fill('3');
  await page.getByRole('button', { name: 'Frame all nodes', exact: true }).click();
  const graph = page.getByLabel('Developer node graph');
  await graph.getByLabel('numberField value data output').click();
  await graph.getByLabel('compare a data input').click();
  await graph.getByLabel('number value data output').click();
  await graph.getByLabel('compare b data input').click();
  await graph.getByLabel('compare value data output').click();
  await graph.getByLabel('heading visible data input').click();
  const preview = page.locator('[data-plugin-panel]');
  await preview.getByRole('spinbutton', { name: 'Threshold' }).fill('4');
  await expect(preview.getByRole('heading', { name: 'My tools' })).toHaveCount(0);
  await preview.getByRole('spinbutton', { name: 'Threshold' }).fill('2');
  await expect(preview.getByRole('heading', { name: 'My tools' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export .a0x' }).click();
  const saved = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
  expect(saved.nodes.find((n: { kind: string }) => n.kind === 'numberField').max).toBe(10);
  expect(saved.dataLinks).toHaveLength(3);
});

test('expanded math arity updates sockets and preserves a valid exported graph', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  for (const name of ['Math', 'Number']) {
    await page.getByRole('button', { name: 'Add Node', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search panel nodes' }).fill(name);
    await page.getByRole('menuitem', { name, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Frame all nodes', exact: true }).click();
  const board = page.getByLabel('Developer node graph');
  await board.getByLabel('number value data output').click();
  await board.getByLabel('math b data input').click();
  await pickOption(page.getByLabel('math operation'), 'negate');
  await expect(board.getByLabel('math b data input')).toHaveCount(0);
  await pickOption(page.getByLabel('math operation'), 'lerp');
  await expect(board.getByLabel('math c data input')).toBeVisible();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const p = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(p.dataLinks ?? []).toHaveLength(0);
  expect(p.dataNodes.find((n: { kind: string }) => n.kind === 'math').op).toBe('lerp');
});

test('sequence sends ordered execution pulses through both outputs', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  for (const name of ['Sequence', 'Action']) {
    await page.getByRole('button', { name: 'Add Node', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search panel nodes' }).fill(name);
    await page.getByRole('menuitem', { name, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Frame all nodes', exact: true }).click();
  const board = page.getByLabel('Developer node graph');
  const actions = board.locator('article').filter({ has: page.getByLabel('Action command') });
  await pickOption(actions.nth(0).getByLabel('Action command'), 'guide');
  await pickOption(actions.nth(1).getByLabel('Action command'), 'save');
  await board.getByLabel('button button output').click();
  await board.getByRole('button', { name: /Connect to sequence/ }).click();
  await board.getByLabel('sequence next output').click();
  await actions
    .nth(0)
    .getByRole('button', { name: /Connect to action/ })
    .click();
  await board.getByLabel('sequence otherwise output').click();
  await actions
    .nth(1)
    .getByRole('button', { name: /Connect to action/ })
    .click();
  await page.locator('[data-plugin-panel]').getByRole('button', { name: 'Export' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Would run: Open guide → Save project' })
  ).toBeVisible();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const p = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(p.actions.find((a: { kind: string }) => a.kind === 'sequence')).toBeTruthy();
});
