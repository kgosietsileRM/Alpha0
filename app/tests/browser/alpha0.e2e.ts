import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { setChecked, pickOption, comboValue } from './studio';

test('Alpha0: home, Writer, project and template round trip', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await expect(page.getByRole('heading', { name: 'Alpha0' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'New project', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open project', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open project', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Shape the story/ }).click();
  await page.locator('#alpha-script').click();
  await page.keyboard.type('INT. STUDIO — DAY\nA story begins.');
  await page.getByRole('button', { name: 'Storyboard', exact: true }).click();
  await page.getByRole('button', { name: '+ Add shot' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Opening');
  await pickOption(page.getByLabel('Linked scene'), { index: 1 });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-act=save]').first().click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/\.a0$/);
  const path = await file.path();
  const project = JSON.parse(await readFile(path!, 'utf8'));
  expect(project.project.story.script).toContain('A story begins');
  expect(project.project.story.shots[0]).toMatchObject({ title: 'Opening', sceneId: expect.any(String) });
  await page.getByRole('button', { name: 'Open linked scene in Artist →' }).click();
  await expect(page.locator('#studio')).toBeVisible();
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  const [template] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save current project as template' }).click(),
  ]);
  expect(template.suggestedFilename()).toMatch(/\.a0t$/);
  await page.locator('#fileInput').setInputFiles((await template.path()) as string);
  await expect(page.locator('#studio')).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Writer');
  await expect(page.locator('#alpha-script')).toContainText('INT. STUDIO — DAY');
  await expect(page.locator('#alpha-script')).toContainText('A story begins.');
});

test('Alpha0: local content persists without executing packages', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Your content library/ }).click();
  await page
    .locator('label')
    .filter({ hasText: '+ Add local files' })
    .locator('input')
    .setInputFiles({
      name: 'tool.a0x',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('not executable'),
    });
  await expect(page.getByText('tool.a0x')).toBeVisible();
  await expect(page.getByText(/does not execute or install/)).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /Your content library/ }).click();
  await expect(page.getByText('tool.a0x')).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('tool.a0x')).toHaveCount(0);
});

test('Alpha0: Compositing lens and grouped graph presets', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Animate, edit and compose/ }).click();
  await page.locator('#column-head [data-act=add-menu]').click();
  await page.locator('#popover [data-act=new-layer][data-v=nodes]').click();
  await page.locator('#tabs [data-v=nodes]').click();
  await expect(page.locator('#node-canvas')).toBeVisible();
  await page.locator('[data-lens=Compositing]:visible').click();
  await expect(page.locator('#node-editor')).toHaveAttribute('data-mode', 'Compositing');
  await page.locator('#modebar [aria-label="Graph presets"]').click();
  await page.getByRole('menuitem', { name: /Animation & image/ }).click();
  await expect(page.getByRole('menuitem', { name: /Comet trail/ })).toBeVisible();
});

test('Alpha0: shared theme follows Artist colours across modes', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  const root = page.locator('html');
  await root.evaluate((el) => {
    el.style.setProperty('--deep', '#172031');
    el.style.setProperty('--dock', '#293a4b');
    el.style.setProperty('--accent', '#aa4488');
    el.style.setProperty('--well', '#1f2f3f');
  });
  await page.getByRole('button', { name: /Shape the story/ }).click();
  await expect(page.locator('#app > main').filter({ has: page.locator('#alpha-script') })).toHaveCSS(
    'background-color',
    'rgb(23, 32, 49)'
  );
  await expect(page.locator('#alpha-script').locator('..')).toHaveCSS('background-color', 'rgb(34, 36, 42)');
  await pickOption(page.getByLabel('Application mode'), 'Developer');
  await expect(page.getByLabel('Developer node graph')).toHaveCSS('background-color', 'rgb(31, 47, 63)');
  await expect(page.getByLabel('Plugin name')).toBeVisible();
});

test('Alpha0: build, review, install and open a constrained plugin', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('My test panel');
  await page.getByLabel('Plugin author').fill('A creator');
  await page.getByLabel('button label').fill('Save from panel');
  await pickOption(page.getByLabel('Action command'), 'save');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Action', exact: true }).click();
  const cards = page
    .getByLabel('Developer node graph')
    .locator('article')
    .filter({ has: page.getByLabel('Action command') });
  await cards.nth(0).getByLabel('action next output').click();
  await cards
    .nth(1)
    .getByRole('button', { name: /Connect to action/ })
    .click();
  await page.reload();
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await expect(page.getByLabel('Plugin name')).toHaveValue('My test panel');
  const [pkg] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  await page
    .locator('label')
    .filter({ hasText: '+ Add local files' })
    .locator('input')
    .setInputFiles({
      name: pkg.suggestedFilename(),
      mimeType: 'application/json',
      buffer: await readFile((await pkg.path())!),
    });
  await page.getByRole('button', { name: 'Review & install' }).click();
  const review = page.getByRole('dialog', { name: 'Install My test panel' });
  await expect(review).toContainText('Save project, Open export');
  await review.getByRole('button', { name: 'Install', exact: true }).click();
  await page.getByRole('button', { name: 'Open panel' }).click();
  const panel = page.getByRole('dialog', { name: 'My test panel' });
  await expect(panel.getByText('My tools')).toBeVisible();
  const [project] = await Promise.all([
    page.waitForEvent('download'),
    panel.getByRole('button', { name: 'Save from panel' }).click(),
  ]);
  expect(project.suggestedFilename()).toMatch(/\.a0$/);
  await expect(page.getByRole('dialog', { name: 'Export', exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /Your content library/ }).click();
  await page.getByRole('button', { name: 'Uninstall' }).click();
  await expect(page.getByRole('button', { name: 'Review & install' })).toBeVisible();
});

test('Alpha0: export still JPEG and Writer script', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Shape the story/ }).click();
  await page.locator('#alpha-script').click();
  await page.keyboard.type('A short script.');
  await page.getByRole('button', { name: 'Export project media ↗' }).click();
  let dialog = page.getByRole('dialog', { name: 'Export', exact: true });
  await pickOption(dialog.locator('[name=format]'), 'script');
  const [script] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  expect(script.suggestedFilename()).toMatch(/-script\.txt$/);
  expect(await readFile((await script.path())!, 'utf8')).toBe('A short script.');
  await page.getByRole('button', { name: 'Export project media ↗' }).click();
  dialog = page.getByRole('dialog', { name: 'Export', exact: true });
  await pickOption(dialog.locator('[name=format]'), 'jpeg');
  const [jpg] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  expect(jpg.suggestedFilename()).toMatch(/\.jpg$/);
  const bytes = await readFile((await jpg.path())!);
  expect([...bytes.subarray(0, 3)]).toEqual([255, 216, 255]);
});

test('Alpha0: export window stays open while Artist plays and edits', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Animate, edit and compose/ }).click();
  await page.locator('#transport [data-act=play]').click();
  await expect(page.locator('#transport [data-act=play]')).toHaveAttribute('aria-label', 'Pause');
  await page.keyboard.press('Control+m');
  const panel = page.getByRole('dialog', { name: 'Export', exact: true });
  await expect(panel).toHaveAttribute('aria-modal', 'false');
  await expect(page.locator('#transport [data-act=play]')).toHaveAttribute('aria-label', 'Pause');
  const before = await page.locator('#timecode').innerText();
  await expect(page.locator('#timecode')).not.toHaveText(before, { timeout: 6000 });
  // Move the panel out of the way, then use the underlying transport.
  const header = panel.locator('header');
  const bounds = await header.boundingBox();
  expect(bounds).toBeTruthy();
  await page.mouse.move(bounds!.x + 80, bounds!.y + 15);
  await page.mouse.down();
  await page.mouse.move(1320, 65, { steps: 8 });
  await page.mouse.up();
  await page.locator('#transport [data-act=play]').click();
  await expect(page.locator('#transport [data-act=play]')).toHaveAttribute(
    'aria-label',
    'Play • right-click for reverse'
  );
  await expect(panel).toBeVisible();
  await pickOption(panel.locator('[name=format]'), 'png');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    panel.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  expect([...(await readFile((await download.path())!)).subarray(0, 4)]).toEqual([137, 80, 78, 71]);
  await expect(panel).toHaveCount(0);
});

test('Alpha0: export panel works in the scripts-only viewer', async ({ page }) => {
  const { fileURLToPath } = await import('node:url');
  const html = await readFile(fileURLToPath(process.env.KINETIC_PORTABLE!), 'utf8');
  await page.setContent(
    '<iframe sandbox="allow-scripts" style="position:fixed;inset:0;width:100%;height:100%;border:none"></iframe>'
  );
  await page.locator('iframe').evaluate((el: HTMLIFrameElement, source) => {
    el.srcdoc = source;
  }, html);
  const app = page.frameLocator('iframe');
  await app.getByRole('button', { name: /Shape the story/ }).click();
  await app.getByRole('button', { name: 'Export project media ↗' }).click();
  const panel = app.getByRole('dialog', { name: 'Export', exact: true });
  await pickOption(panel.locator('[name=format]'), 'script');
  await panel.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(panel).toHaveCount(0);
});

test('Alpha0: open legacy packages in the visual graph', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  const legacy = {
    alpha0Plugin: 1,
    name: 'Old panel',
    author: 'Example',
    version: '1',
    description: '',
    nodes: [{ id: 'b', kind: 'button', text: 'Save copy', action: 'save' }],
  };
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByLabel('Choose plugin graph').setInputFiles({
    name: 'old.a0x',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(legacy)),
  });
  await expect(page.getByLabel('Plugin name')).toHaveValue('Old panel');
  expect(await comboValue(page.getByLabel('Action command'))).toBe('save');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const result = JSON.parse(await readFile((await download.path())!, 'utf8'));
  expect(result.alpha0Plugin).toBe(3);
  expect(result.links).toHaveLength(1);
});

test('Alpha0: a toggle branch runs the selected safe path', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('Branching panel');
  const board = page.getByLabel('Developer node graph');
  async function add(name: string) {
    await page.getByRole('button', { name: 'Add Node', exact: true }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  }
  await add('Toggle');
  await page.getByLabel('toggle label').fill('Export instead');
  await add('Branch');
  await add('Action');
  const actions = board.locator('article').filter({ has: page.getByLabel('Action command') });
  await pickOption(actions.nth(1).getByLabel('Action command'), 'save');
  const button = board.locator('article').filter({ has: page.getByLabel('button label') });
  const branch = board.locator('article').filter({ has: page.getByLabel('Branch toggle') });
  await button.getByLabel('button button output').click();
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
  const [pkg] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  await pickOption(page.getByLabel('Application mode'), 'Marketplace');
  await page
    .locator('label')
    .filter({ hasText: '+ Add local files' })
    .locator('input')
    .setInputFiles({
      name: pkg.suggestedFilename(),
      mimeType: 'application/json',
      buffer: await readFile((await pkg.path())!),
    });
  await page.getByRole('button', { name: 'Review & install' }).click();
  const review = page.getByRole('dialog', { name: 'Install Branching panel' });
  await expect(review).toContainText('Save project');
  await expect(review).toContainText('Open export');
  await review.getByRole('button', { name: 'Install', exact: true }).click();
  await page.getByRole('button', { name: 'Open panel' }).click();
  let panel = page.getByRole('dialog', { name: 'Branching panel' });
  await expect(panel.getByLabel('Export instead')).not.toBeChecked();
  const [project] = await Promise.all([
    page.waitForEvent('download'),
    panel.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  expect(project.suggestedFilename()).toMatch(/\.a0$/);
  await page.getByRole('button', { name: 'Open panel' }).click();
  panel = page.getByRole('dialog', { name: 'Branching panel' });
  await setChecked(panel.getByLabel('Export instead'), true);
  await panel.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Export', exact: true })).toBeVisible();
});
