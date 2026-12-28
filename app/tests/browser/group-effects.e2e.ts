import { test, expect } from '@playwright/test';
import { canvasState, inspect, openStudio } from './studio';

openStudio();

test('group effects apply to its composite and can be bypassed and undone', async ({ page }) => {
  await page.locator('#mediaInput').setInputFiles({
    name: 'Grouped shapes.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
      <rect x="20" y="30" width="110" height="120" fill="#ff0000"/>
      <circle cx="120" cy="110" r="60" fill="#0000ff"/>
    </svg>`),
  });
  const group = page.locator('#layer-list [data-act=select-layer]').filter({ hasText: 'Grouped shapes' });
  await expect(group).toBeVisible();
  await group.click();
  await inspect(page, 'fx');
  const canvas = page.locator('#preview');
  const original = await canvasState(canvas);
  const pixels = () =>
    canvas.evaluate((element: HTMLCanvasElement) => {
      const ctx = element.getContext('2d')!;
      const get = (x: number, y: number) => [
        ...ctx.getImageData(Math.floor(element.width * x), Math.floor(element.height * y), 1, 1).data,
      ];
      return { shape: get(900 / 1920, 350 / 816), outside: get(100 / 1920, 100 / 816) };
    });
  const originalPixels = await pixels();
  expect(originalPixels.shape[0]).toBeGreaterThan(originalPixels.shape[1]);
  await page.locator('#controls [data-act=add-effect]').click();
  await page.locator('#popover [data-act=fx-add][data-v=invert]').click();
  await expect.poll(() => canvasState(canvas)).not.toEqual(original);
  await expect(page.locator('#controls [data-section=fx]')).toContainText('Invert');
  const effect = await canvasState(canvas);
  const effectedPixels = await pixels();
  expect(effectedPixels.shape[1]).toBeGreaterThan(effectedPixels.shape[0]);
  expect(effectedPixels.outside).toEqual(originalPixels.outside);
  await page.locator('#controls [data-section=fx] [data-act=effect-edit][data-v^="toggle:"]').click();
  await expect.poll(() => canvasState(canvas)).toEqual(original);
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvasState(canvas)).toEqual(effect);
});

test('group effect editor previews the child composite', async ({ page }) => {
  await page.locator('#mediaInput').setInputFiles({
    name: 'Preview group.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="80" fill="#ff0000"/></svg>'
    ),
  });
  await page.locator('#layer-list [data-act=select-layer]').filter({ hasText: 'Preview group' }).click();
  await inspect(page, 'fx');
  await page.locator('#controls [data-act=add-effect]').click();
  await page.locator('#popover [data-act=fx-add][data-v=directionalBlur]').click();
  await page.locator('[data-open-effect=avDirectionalBlur]:visible').first().click();
  const panel = page.locator('[data-effect-editor]');
  await expect
    .poll(async () => (await canvasState(panel.locator('canvas[aria-label="Effect input"]'))).visible)
    .toBeGreaterThan(0);
  expect(await canvasState(panel.locator('canvas[aria-label="Effect output"]'))).not.toEqual(
    await canvasState(panel.locator('canvas[aria-label="Effect input"]'))
  );
});

test('group blend mode affects the flattened children even with no group effect', async ({ page }) => {
  await page.locator('#mediaInput').setInputFiles({
    name: 'Blend group.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="#ff0000"/></svg>'
    ),
  });
  await page.locator('#layer-list [data-act=select-layer]').filter({ hasText: 'Blend group' }).click();
  await inspect(page, 'composite');
  const preview = page.locator('#preview');
  const normal = await canvasState(preview);
  await page.locator('#controls [data-section=composite]').getByLabel('Blend mode').click();
  await page.getByRole('option', { name: 'Multiply', exact: true }).click();
  await expect.poll(() => canvasState(preview)).not.toEqual(normal);
  if (!(await page.getByRole('option', { name: 'Normal', exact: true }).isVisible()))
    await page.getByRole('button', { name: 'Blend mode' }).click();
  await page.getByRole('option', { name: 'Normal', exact: true }).click();
  await expect.poll(() => canvasState(preview)).toEqual(normal);
});

test('nested group effects apply in child-to-parent order', async ({ page }) => {
  const importSvg = async (name: string, color: string) =>
    page.locator('#mediaInput').setInputFiles({
      name: `${name}.svg`,
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${color}"/></svg>`
      ),
    });
  await importSvg('Inner group', '#ff0000');
  const inner = page.locator('#layer-list [data-act=select-layer]').filter({ hasText: 'Inner group' });
  await expect(inner).toBeVisible();
  await inner.click();
  await inspect(page, 'fx');
  await page.locator('#controls [data-act=add-effect]').click();
  await page.locator('#popover [data-act=fx-add][data-v=invert]').click();
  await importSvg('Outer group', '#00ff00');
  const outer = page.locator('#layer-list [data-act=select-layer]').filter({ hasText: 'Outer group' });
  await expect(outer).toBeVisible();
  await inner.dragTo(outer);
  await expect(inner).toHaveAttribute('data-folder', (await outer.getAttribute('data-l'))!);
  await outer.click();
  await inspect(page, 'fx');
  const preview = page.locator('#preview');
  const innerInverted = await canvasState(preview);
  await page.locator('#controls [data-act=add-effect]').click();
  await page.locator('#popover [data-act=fx-add][data-v=invert]').click();
  await expect.poll(() => canvasState(preview)).not.toEqual(innerInverted);
  await page.locator('#controls [data-section=fx] [data-act=effect-edit][data-v^="toggle:"]').click();
  await expect.poll(() => canvasState(preview)).toEqual(innerInverted);
});

test('group opacity is applied once to overlapping children', async ({ page }) => {
  const preview = page.locator('#preview');
  const sample = () =>
    preview.evaluate((el: HTMLCanvasElement) => {
      const x = Math.floor((el.width * 960) / 1920),
        y = Math.floor((el.height * 408) / 816);
      return [...el.getContext('2d')!.getImageData(x, y, 1, 1).data];
    });
  const background = await sample();
  await page.locator('#mediaInput').setInputFiles({
    name: 'Opacity group.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#ff0000"/><rect x="40" y="40" width="120" height="120" fill="#0000ff"/></svg>'
    ),
  });
  await page.locator('#layer-list [data-act=select-layer]').filter({ hasText: 'Opacity group' }).click();
  await inspect(page, 'transform');
  const input = page.locator('#controls [data-section=transform] [data-num=opacity]');
  await input.fill('50');
  await input.press('Enter');
  await expect.poll(async () => (await sample())[2]).toBeGreaterThan(background[2]);
  const actual = await sample();
  for (let i = 0; i < 3; i++) expect(actual[i]).toBeCloseTo((background[i] + (i === 2 ? 255 : 0)) / 2, -0.5);
});
