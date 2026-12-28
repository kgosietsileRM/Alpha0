import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { setChecked, pickOption } from './studio';
test('panel repository pages and scoped variables persist in an exported plugin', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  const repo = page.getByRole('region', { name: 'Codebase local repository' });
  await expect(repo.getByRole('button', { name: 'Main Main' })).toBeVisible();
  await page.getByRole('button', { name: 'Add graph page', exact: true }).click();
  await expect(repo.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('tab', { name: 'Pages & variables' }).click();
  await page.getByLabel('Graph page name').fill('Tools');
  await page.getByRole('button', { name: 'Add variable' }).click();
  await page.getByLabel('Variable name').fill('strength');
  await pickOption(page.getByLabel('Scope for strength'), { label: 'Tools · page' });
  await page.getByLabel('Value for strength').fill('0.8');
  await repo.getByRole('button', { name: 'Main Main' }).click();
  await expect(page.getByLabel('Graph page name')).toHaveValue('Main');
  await repo.getByRole('button', { name: 'Tools' }).click();
  await expect(page.getByLabel('Graph page name')).toHaveValue('Tools');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const pkg = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(pkg.nodes.find((n: { id: string }) => n.id === 'button')).toBeTruthy();
  expect(pkg.workspace.pages[0].name).toBe('Tools');
  expect(pkg.workspace.variables[0]).toMatchObject({
    name: 'strength',
    scope: pkg.workspace.pages[0].id,
    value: 0.8,
  });
  page.once('dialog', (d) => d.accept());
  await page.getByLabel('Choose plugin graph').setInputFiles((await file.path())!);
  await expect(repo.getByRole('button', { name: 'Main Main' })).toHaveAttribute('aria-current', 'page');
  await repo.getByRole('button', { name: 'Tools' }).click();
  await expect(page.getByLabel('Variable name')).toHaveValue('strength');
  await page.reload();
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await expect(
    page.getByRole('region', { name: 'Codebase local repository' }).getByRole('button', { name: 'Tools' })
  ).toHaveAttribute('aria-current', 'page');
});

test('inspector follows node selection and falls back to plugin properties', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await expect(page.getByRole('tabpanel', { name: 'Plugin properties' })).toBeVisible();
  await page
    .getByRole('complementary', { name: 'Graph nodes' })
    .getByRole('button', { name: 'My tools Heading' })
    .click();
  await expect(page.getByRole('tabpanel', { name: 'Selected node properties' })).toBeVisible();
  await page.getByLabel('Selected node label').fill('New heading');
  await expect(page.getByLabel('heading label')).toHaveValue('New heading');
  await page.getByLabel('Developer node graph').click({ position: { x: 10, y: 10 } });
  await expect(page.getByRole('tabpanel', { name: 'Plugin properties' })).toBeVisible();
});

test('creative inspector follows the selected node and exposes its current repository page', async ({
  page,
}) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  await expect(page.getByRole('tabpanel', { name: 'Creative plugin properties' })).toBeVisible();
  const repo = page.getByRole('region', { name: 'Codebase local repository' });
  await expect(repo.getByRole('button', { name: 'Main Creative graph' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  await page
    .getByLabel('Creative developer graph')
    .locator('[data-creative-node="tone"]')
    .first()
    .locator('header')
    .click();
  await expect(page.getByRole('tabpanel', { name: 'Selected creative node properties' })).toBeVisible();
  await expect(page.getByLabel('Creative plugin name')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Pages & variables' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Creative pages and variables' })).toContainText(
    'evaluates only Main'
  );
  await repo.getByRole('button', { name: 'Main Creative graph' }).click();
  await expect(page.getByLabel('Creative plugin name')).toBeVisible();
});

test('page invocation executes its entry and reviews its host action on install', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  const repo = page.getByRole('region', { name: 'Codebase local repository' });
  await page.getByRole('button', { name: 'Add graph page', exact: true }).click();
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Action');
  await page.getByRole('menuitem', { name: 'Action', exact: true }).click();
  await pickOption(page.getByLabel('Action command'), 'guide');
  await page.getByRole('tab', { name: 'Pages & variables' }).click();
  await pickOption(page.getByLabel('Page entry'), { index: 1 });
  await repo.getByRole('button', { name: 'Main Main' }).click();
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Invoke page');
  await page.getByRole('menuitem', { name: 'Invoke page', exact: true }).click();
  await page.getByRole('button', { name: 'Frame all nodes' }).click();
  const board = page.getByLabel('Developer node graph');
  await board.getByLabel('button button output').click();
  await board.getByRole('button', { name: /Connect to invoke/ }).click();
  await board.getByLabel('invoke next output').click();
  await board.getByRole('button', { name: /Connect to action/ }).click();
  await page.locator('[data-plugin-panel]').getByRole('button', { name: 'Export' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Would run: Open guide → Open export' })
  ).toBeVisible();
  let message = '';
  page.once('dialog', (d) => {
    message = d.message();
    return d.accept();
  });
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plugin installed' })).toBeVisible();
  expect(message).toContain('Open guide');
  expect(message).toContain('Open export');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const pkg = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(pkg.workspace.pages[0].entry).toBe(pkg.workspace.pages[0].graph.actions[0].id);
});

test('variable nodes update panel visibility in preview and after installation', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('Variable demo');
  await page.getByRole('tab', { name: 'Pages & variables' }).click();
  await page.getByRole('button', { name: 'Add variable' }).click();
  await page.getByLabel('Variable name').fill('Show title');
  await pickOption(page.getByLabel('Type for Show title'), 'boolean');
  async function add(name: string) {
    await page.getByRole('button', { name: 'Add Node', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search panel nodes' }).fill(name);
    await page.getByRole('menuitem', { name, exact: true }).click();
  }
  await add('Toggle');
  await page.getByLabel('toggle label').fill('Show heading');
  await add('Set variable');
  await add('Get variable');
  await page.getByRole('button', { name: 'Frame all nodes', exact: true }).click();
  const board = page.getByLabel('Developer node graph');
  await board.getByLabel('toggle change output').click();
  await board.getByRole('button', { name: /Connect to setVariable/ }).click();
  await board.getByLabel('toggle value data output').click();
  await board.getByLabel('setVariable value data input').click();
  await board.getByLabel('getVariable value data output').click();
  await board.getByLabel('heading visible data input').click();
  const preview = page.locator('[data-plugin-panel]');
  await expect(preview.getByRole('heading', { name: 'My tools' })).toHaveCount(0);
  await setChecked(preview.getByLabel('Show heading'), true);
  await expect(preview.getByRole('heading', { name: 'My tools' })).toBeVisible();
  await setChecked(preview.getByLabel('Show heading'), false);
  await expect(preview.getByRole('heading', { name: 'My tools' })).toHaveCount(0);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plugin installed' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  await page
    .locator('article')
    .filter({ hasText: 'Variable-demo.a0x' })
    .getByRole('button', { name: 'Open panel' })
    .click();
  const panel = page.getByRole('dialog', { name: 'Variable demo' });
  await expect(panel.getByRole('heading', { name: 'My tools' })).toHaveCount(0);
  await setChecked(panel.getByLabel('Show heading'), true);
  await expect(panel.getByRole('heading', { name: 'My tools' })).toBeVisible();
  await setChecked(panel.getByLabel('Show heading'), false);
  await expect(panel.getByRole('heading', { name: 'My tools' })).toHaveCount(0);
});

test('variable nodes require a compatible declaration', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Set variable');
  await page.getByRole('menuitem', { name: 'Set variable', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Create a number, boolean or text variable' })
  ).toBeVisible();
  await expect(page.getByLabel('Developer node graph')).toBeVisible();
});

test('text variables drive a panel label in preview and installed plugin', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('Text variable demo');
  await page.getByRole('tab', { name: 'Pages & variables' }).click();
  await page.getByRole('button', { name: 'Add variable' }).click();
  await page.getByLabel('Variable name').fill('Greeting');
  await pickOption(page.getByLabel('Type for Greeting'), 'string');
  await page.getByLabel('Value for Greeting').fill('Before');
  async function add(name: string) {
    await page.getByRole('button', { name: 'Add Node', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search panel nodes' }).fill(name);
    await page.getByRole('menuitem', { name, exact: true }).click();
  }
  await add('Set variable');
  await add('Get variable');
  await add('Text constant');
  await page.getByLabel('Text constant value').fill('Hello world');
  await page.getByRole('button', { name: 'Frame all nodes', exact: true }).click();
  const board = page.getByLabel('Developer node graph');
  await board.getByLabel('button button output').click();
  await board.getByRole('button', { name: /Connect to setVariable/ }).click();
  await board.getByLabel('string value data output').click();
  await board.getByLabel('setVariable value data input').click();
  await board.getByLabel('getVariable value data output').click();
  await board.getByLabel('heading text data input').click();
  const preview = page.locator('[data-plugin-panel]');
  await expect(preview.getByRole('heading', { name: 'Before' })).toBeVisible();
  await preview.getByRole('button', { name: 'Export' }).click();
  await expect(preview.getByRole('heading', { name: 'Hello world' })).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plugin installed' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  await page
    .locator('article')
    .filter({ hasText: 'Text-variable-demo.a0x' })
    .getByRole('button', { name: 'Open panel' })
    .click();
  const panel = page.getByRole('dialog', { name: 'Text variable demo' });
  await expect(panel.getByRole('heading', { name: 'Before' })).toBeVisible();
  await panel.getByRole('button', { name: 'Export' }).click();
  await expect(panel.getByRole('heading', { name: 'Hello world' })).toBeVisible();
});

test('creative pages and scoped variable defaults survive export and reopening', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  const repo = page.getByRole('region', { name: 'Codebase local repository' });
  await page.getByRole('button', { name: 'Add creative graph page' }).click();
  await expect(repo.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page');
  await page.getByLabel('Creative page name').fill('Processing');
  await page.getByRole('button', { name: 'Add creative variable' }).click();
  await page.getByLabel('Creative variable name').fill('Strength');
  await pickOption(page.getByLabel('Creative scope for Strength'), { label: 'Processing · page' });
  await page.getByLabel('Creative value for Strength').fill('0.8');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search creative nodes' }).fill('Scene Time');
  await page.getByRole('menuitem', { name: 'Scene Time', exact: true }).click();
  await expect(
    page.getByLabel('Creative developer graph').locator('[data-creative-node="time"]')
  ).toHaveCount(1);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const pkg = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(pkg.graph.nodes.some((n: { kind: string }) => n.kind === 'audioOut')).toBe(true);
  expect(pkg.workspace.pages[0].graph.nodes[0].kind).toBe('time');
  expect(pkg.workspace.variables[0]).toMatchObject({
    name: 'Strength',
    scope: pkg.workspace.pages[0].id,
    value: 0.8,
  });
  page.once('dialog', (d) => d.accept());
  await page.getByLabel('Open creative plugin file').setInputFiles((await file.path())!);
  await repo.getByRole('button', { name: 'Processing' }).click();
  await expect(
    page.getByLabel('Creative developer graph').locator('[data-creative-node="time"]')
  ).toHaveCount(1);
  await page.getByRole('tab', { name: 'Pages & variables' }).click();
  await expect(page.getByLabel('Creative variable name')).toHaveValue('Strength');
});

test('creative pages can be duplicated and reordered with independent scoped defaults', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  await page.getByRole('tab', { name: 'Pages & variables' }).click();
  await page.getByRole('button', { name: 'Add creative page', exact: true }).click();
  await page.getByLabel('Creative page name').fill('Effects');
  await page.getByRole('button', { name: 'Add creative variable' }).click();
  await page.getByLabel('Creative variable name').fill('Amount');
  await pickOption(page.getByLabel('Creative scope for Amount'), { label: 'Effects · page' });
  await page.getByRole('button', { name: 'Duplicate creative page' }).click();
  await expect(page.getByLabel('Creative page name')).toHaveValue('Effects copy');
  await page.getByRole('button', { name: 'Move page up' }).click();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const pkg = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(pkg.workspace.pages.map((p: { name: string }) => p.name)).toEqual(['Effects copy', 'Effects']);
  expect(pkg.workspace.variables).toHaveLength(2);
  expect(pkg.workspace.variables[0].id).not.toBe(pkg.workspace.variables[1].id);
  expect(pkg.workspace.variables[0].scope).toBe(pkg.workspace.pages[1].id);
  expect(pkg.workspace.variables[1].scope).toBe(pkg.workspace.pages[0].id);
});
