import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { pickOption, comboValue } from './studio';

const startUrl = process.env.KINETIC_URL || process.env.KINETIC_PORTABLE || '/';

async function createFromWizard(page: Page, name: string, preset: RegExp) {
  const dialog = page.getByRole('region', { name: 'New project' });
  await expect(dialog).toBeVisible();
  const format = dialog.locator('#np-home-format');
  await format.locator('[role="combobox"]').click();
  const options = await dialog.getByRole('option').evaluateAll((els) =>
    els.map((el) => ({
      value: el.getAttribute('data-value') ?? '',
      label: el.textContent ?? '',
    }))
  );
  const matchIndex = options.findIndex((option) => preset.test(option.label));
  if (matchIndex < 0) throw new Error(`No format matching ${preset}`);
  await dialog.getByRole('option').nth(matchIndex).click();
  await dialog.getByLabel('Project name', { exact: true }).fill(name);
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#studio')).toBeVisible();
}

test('Start screen: hero, setup panel, profile and recent projects', async ({ page }) => {
  await page.goto(startUrl);
  await expect(page.locator('h1')).toBeHidden();
  await expect(page.getByRole('button', { name: 'New project', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open project', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'New project' })).toBeVisible();
  await expect(page.getByText(/Alpha0 v\d+\.\d+\.\d+/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open project', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Continue / })).toHaveCount(0);
  await expect(page.getByText(/Projects: \.a0|Templates: \.a0t/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Profile · / })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save current project as template' })).toBeVisible();

  const workspaces = page.getByRole('navigation', { name: 'Workspaces' });
  for (const name of [
    /Animate, edit and compose/,
    /Shape the story/,
    /Your content library/,
    /Build with nodes/,
  ])
    await expect(workspaces.getByRole('button', { name })).toBeVisible();

  await expect(page.getByRole('heading', { name: 'Recent projects' })).toBeVisible();
  await expect(page.getByText('No recent projects yet')).toBeVisible();
  await expect(
    page.getByText('Projects you create, open or save will appear here on this device.')
  ).toBeVisible();
});

test('Mobile start screen prioritizes creating and reopening projects', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(startUrl);

  await expect(page.getByRole('heading', { name: 'What will you create today?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New project', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open project', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'New project' })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Recent projects' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Project templates' })).toHaveCSS('white-space', 'nowrap');
  await expect(page.getByText('Projects you open or create will appear here.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Library view' })).toBeHidden();

  const resources = page.getByRole('button', { name: 'More options' });
  await expect(resources).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Explore the guide' })).toBeHidden();
  await resources.click();
  await expect(resources).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Explore the guide' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch profile', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change start screen image' })).toBeVisible();
  const expandedDocumentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(expandedDocumentWidth).toBeLessThanOrEqual(391);
  await resources.click();
  await expect(page.getByRole('button', { name: 'Explore the guide' })).toBeHidden();

  const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(documentWidth).toBeLessThanOrEqual(391);

  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const wizard = page.getByRole('dialog', { name: 'New project' });
  await expect(wizard).toBeVisible();
  await expect(wizard.getByLabel('Project name', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(wizard).toBeHidden();
});

test('Mobile start header hides command search and keyboard shortcut controls', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 844 });
  await page.goto(startUrl);

  await expect(page.locator('#topbar [data-act="palette"]')).toBeHidden();
  await expect(page.locator('#topbar [data-act="shortcuts"]')).toBeHidden();

  await page.locator('#topbar [data-act="brand"]').click();
  await page.getByRole('menuitem', { name: 'Help' }).click();
  const shortcuts = page.locator('#popover [data-act="shortcuts"]');
  await expect(shortcuts).toHaveCount(1);
  await expect(shortcuts).toBeHidden();
});

test('Mobile workspace headers use the Alpha0 logo for Home navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(startUrl);
  await page
    .getByRole('navigation', { name: 'Workspaces' })
    .getByRole('button', { name: /Shape the story/ })
    .click();

  const home = page.locator('#projectbar').getByRole('button', { name: 'Home', exact: true });
  await expect(home).toBeVisible();
  await expect(home.locator('svg[class*="logo"]')).toBeVisible();
  await expect(home.locator('svg[class*="projectHomeIcon"]')).toBeHidden();
});

test('Start screen: workspace names remain visible in the phone header', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(startUrl);
  const workspaces = page.getByRole('navigation', { name: 'Workspaces' });
  for (const name of ['Artist', 'Writer', 'Marketplace', 'Developer']) {
    const button = workspaces.getByRole('button', { name: new RegExp(name) });
    await expect(button).toBeVisible();
    await expect(button.locator('span')).toBeVisible();
  }
  const dimensions = await workspaces.evaluate((el) => ({
    width: el.clientWidth,
    content: el.scrollWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.width + 1);
});

test('New project wizard validates details and creates the configured project', async ({ page }) => {
  await page.goto(startUrl);
  const dialog = page.getByRole('region', { name: 'New project' });
  await expect(dialog).toBeVisible();

  await pickOption(dialog.locator('#np-home-format'), { label: 'Full HD · 1920 × 1080 · 16:9' });
  await expect(dialog.getByLabel('Project name', { exact: true })).toHaveValue('Untitled');
  await expect(dialog.getByLabel(/^Width/)).toHaveValue('1920');
  await expect(dialog.getByLabel(/^Height/)).toHaveValue('1080');

  await dialog.getByLabel('Project name', { exact: true }).fill('');
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Enter a project name');
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Project name', { exact: true }).fill('Wizard Piece');
  await dialog.getByRole('button', { name: '30', exact: true }).click();
  await dialog.getByLabel(/^Duration/).fill('2.5');
  await expect(dialog.getByText('75 frames', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#studio')).toBeVisible();
  expect(await comboValue(page.getByLabel('Application mode'))).toBe('Artist');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-act=save]').first().click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.a0$/);
  const saved = JSON.parse(await readFile((await download.path())!, 'utf8'));
  expect(saved.project.name).toBe('Wizard Piece');
  expect(saved.project.scenes.main).toMatchObject({ w: 1920, h: 1080, fps: 30, n: 75, start: 0 });
  expect(saved.project.scenes.main.work).toEqual([0, 75]);
});

test('Recent projects persist across reloads, reopen, remove and clear', async ({ page }) => {
  await page.goto(startUrl);
  await createFromWizard(page, 'Morning Board', /^Full HD/);
  await page.getByRole('button', { name: 'Home', exact: true }).click();

  const morning = page.getByRole('button', { name: 'Open recent project Morning Board' });
  await expect(morning).toBeVisible();
  await expect(morning).toContainText('1920 × 1080');
  await expect(page.getByText('No recent projects yet')).toHaveCount(0);

  await createFromWizard(page, 'Night Cut', /^Widescreen/);
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open recent project Night Cut' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Open recent project Night Cut' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open recent project Morning Board' })).toBeVisible();

  await page.getByRole('button', { name: 'Open recent project Morning Board' }).click();
  await expect(page.locator('#studio')).toBeVisible();
  expect(await comboValue(page.getByLabel('Application mode'))).toBe('Artist');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-act=save]').first().click(),
  ]);
  const restored = JSON.parse(await readFile((await download.path())!, 'utf8'));
  expect(restored.project.name).toBe('Morning Board');
  expect(restored.project.scenes.main).toMatchObject({ w: 1920, h: 1080, fps: 24, n: 144 });

  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Night Cut from recent projects' }).click();
  await expect(page.getByRole('button', { name: 'Open recent project Night Cut' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open recent project Morning Board' })).toBeVisible();

  await page.getByRole('button', { name: 'Clear list', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Clear recent projects' });
  await confirm.getByRole('button', { name: 'Clear list', exact: true }).click();
  await expect(page.getByText('No recent projects yet')).toBeVisible();

  await page.reload();
  await expect(page.getByText('No recent projects yet')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open recent project / })).toHaveCount(0);
});
