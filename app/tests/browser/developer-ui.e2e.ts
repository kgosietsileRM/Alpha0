import { test, expect } from '@playwright/test';

test('panel graph palette and properties follow Artist keyboard controls', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  const board = page.getByLabel('Developer node graph');
  await board.focus();
  await page.keyboard.press('Shift+A');
  const search = page.getByRole('searchbox', { name: 'Search panel nodes' });
  await expect(search).toBeFocused();
  await search.fill('sequence');
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await search.press('Enter');
  await expect(board.getByLabel('sequence next output')).toBeVisible();
  await expect(board).toBeFocused();
  await page.keyboard.press('n');
  await expect(page.getByLabel('Plugin name')).toHaveCount(0);
  await page.keyboard.press('n');
  await expect(page.getByRole('tabpanel', { name: 'Selected node properties' })).toBeVisible();
  await page.keyboard.press('Shift+A');
  await page.getByRole('searchbox', { name: 'Search panel nodes' }).press('Escape');
  await expect(board).toBeFocused();
});

test('creative graph has matching palette, inspector and zoom controls', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  const board = page.getByLabel('Creative developer graph');
  await board.focus();
  await page.keyboard.press('Shift+A');
  const search = page.getByRole('searchbox', { name: 'Search creative nodes' });
  await search.fill('Scene Time');
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await search.press('Enter');
  await expect(board).toBeFocused();
  await page.keyboard.press('n');
  await expect(page.getByLabel('Creative graph properties')).toHaveCount(0);
  await page.keyboard.press('n');
  await expect(page.getByLabel('Creative graph properties')).toBeVisible();
  const zoom = page.getByTitle('Frame all nodes');
  const before = await zoom.innerText();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(zoom).not.toHaveText(before);
});

test('both Developer graph modes expose an Artist-style node navigator', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  const navigator = page.getByRole('complementary', { name: 'Graph nodes' });
  await expect(navigator).toBeVisible();
  const action = navigator.getByRole('button', { name: 'Action Action' });
  await action.click();
  await expect(action).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Hide graph nodes' }).click();
  await expect(navigator).toHaveCount(0);
  await page.getByRole('button', { name: 'Show graph nodes' }).click();
  await expect(navigator).toBeVisible();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  await expect(navigator).toBeVisible();
  const first = navigator.locator('button[aria-pressed]').first();
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Hide graph nodes' }).click();
  await expect(navigator).toHaveCount(0);
  await page.getByRole('button', { name: 'Show graph nodes' }).click();
  await expect(navigator).toBeVisible();
});

test('node palette uses Artist category browsing, descriptions and keyboard navigation', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  const palette = page.getByRole('menu', { name: 'Add nodes' });
  await expect(palette.getByRole('button', { name: 'Interface', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(palette.getByRole('menuitem', { name: 'Heading' })).toBeVisible();
  await palette.getByRole('button', { name: 'Flow', exact: true }).click();
  await expect(palette.getByRole('menuitem', { name: 'Sequence' })).toBeVisible();
  await expect(palette.getByRole('menuitem', { name: 'Heading' })).toHaveCount(0);
  const search = palette.getByRole('searchbox', { name: 'Search panel nodes' });
  await search.fill('compare');
  await expect(palette.getByRole('menuitem', { name: 'Compare' })).toBeVisible();
  await expect(palette.getByText('Pure typed data evaluated when a connected input is read.')).toBeVisible();
  await search.press('Enter');
  await expect(page.getByLabel('Developer node graph').getByLabel('compare operation')).toBeVisible();
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('button', { name: 'Hide properties' }).click();
  await expect(page.getByRole('menu', { name: 'Add nodes' })).toHaveCount(0);
  await expect(page.getByLabel('Plugin name')).toHaveCount(0);
});
