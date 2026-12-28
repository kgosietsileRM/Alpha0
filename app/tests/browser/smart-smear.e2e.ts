import { test, expect } from '@playwright/test';
import { addNode, canvasState, connectSockets, inspect, newGraph, openStudio, pickOption } from './studio';

openStudio();

test('Smart Smear is available as a layer effect with automatic and manual controls', async ({ page }) => {
  await inspect(page, 'fx');
  const before = await canvasState(page.locator('#preview'));
  await page.locator('#controls [data-act=add-effect]').click();
  await page.locator('#popover [data-act=fx-add][data-v=smartSmear]').click();
  await expect.poll(() => canvasState(page.locator('#preview'))).not.toEqual(before);
  await page.locator('[data-open-effect=avSmartSmear]:visible').first().click();
  const panel = page.locator('[data-effect-editor]');
  await expect(panel.getByLabel('Manual distance value')).toBeVisible();
  await expect(panel.getByLabel('Manual direction value')).toBeVisible();
  await expect(panel.getByLabel('Motion following value')).toBeVisible();
  await expect(panel.getByLabel('Trail opacity value')).toBeVisible();
  await pickOption(panel.getByLabel('Effect preset'), 'Motion only');
  await expect(panel.getByLabel('Manual distance value')).toHaveValue('0');
  await expect(panel.getByLabel('Motion following value')).toHaveValue('150');
  const preview = page.locator('#preview');
  const moving = await canvasState(preview);
  const proof = panel.locator('canvas[aria-label="Effect output"]');
  const movingProof = await canvasState(proof);
  await panel.getByLabel('Motion following value').fill('0');
  await panel.getByLabel('Motion following value').press('Enter');
  await expect.poll(() => canvasState(preview)).not.toEqual(moving);
  await expect.poll(() => canvasState(proof)).not.toEqual(movingProof);
});

test('Smart Smear is exposed as an editable image node', async ({ page }) => {
  await newGraph(page);
  await addNode(page, 'Smart Smear', 'avSmartSmear');
  const node = page.locator('[data-node-kind=avSmartSmear]');
  await expect(node.locator('[data-socket=in][data-port=image]')).toBeVisible();
  await expect(node.locator('[data-socket=out][data-port=image]')).toBeVisible();
  await page.locator('#node-properties [data-open-effect=avSmartSmear]').click();
  await expect(page.locator('[data-effect-editor]').getByLabel('Motion following value')).toBeVisible();
});

test('a connected Smart Smear node processes a moving source', async ({ page }) => {
  await newGraph(page, 'r');
  await addNode(page, 'Smart Smear', 'avSmartSmear');
  await addNode(page, 'Layer Ref', 'ref');
  await addNode(page, 'Image Output', 'imageOut');
  const ref = page.locator('[data-node-kind=ref]').last();
  await pickOption(ref.locator('[role="combobox"]').first(), 'r');
  await ref.locator('[data-socket=out][data-port=image]').click();
  await page.locator('[data-node-kind=avSmartSmear] [data-socket=in][data-port=image]').click();
  await connectSockets(page, 'avSmartSmear', 'image', 'imageOut', 'image');
  await expect(page.locator('[data-node-kind=imageOut] [data-socket=in][data-port=image]')).toHaveAttribute(
    'data-wired',
    'true'
  );
  await page.locator('[data-node-kind=avSmartSmear] header strong').click();
  await page.locator('#node-properties [data-open-effect=avSmartSmear]').click();
  const panel = page.locator('[data-effect-editor]');
  await pickOption(panel.getByLabel('Effect preset'), 'Motion only');
  const preview = page.locator('#preview');
  const moving = await canvasState(preview);
  const proof = panel.locator('canvas[aria-label="Effect output"]');
  const movingProof = await canvasState(proof);
  await panel.getByLabel('Motion following value').fill('0');
  await panel.getByLabel('Motion following value').press('Enter');
  await expect.poll(() => canvasState(preview)).not.toEqual(moving);
  await expect.poll(() => canvasState(proof)).not.toEqual(movingProof);
});

test('Radial Smear is available as a layer effect with centre controls', async ({ page }) => {
  await inspect(page, 'fx');
  const before = await canvasState(page.locator('#preview'));
  await page.locator('#controls [data-act=add-effect]').click();
  await page.locator('#popover [data-act=fx-add][data-v=radialSmear]').click();
  await expect.poll(() => canvasState(page.locator('#preview'))).not.toEqual(before);
  await page.locator('[data-open-effect=avRadialSmear]:visible').first().click();
  const panel = page.locator('[data-effect-editor]');
  await expect(panel.getByLabel('Distance value')).toBeVisible();
  await expect(panel.getByLabel('Centre X value')).toBeVisible();
  await expect(panel.getByLabel('Centre Y value')).toBeVisible();
  await expect(panel.getByLabel('Trail opacity value')).toBeVisible();
  await pickOption(panel.getByLabel('Effect preset'), 'Collapse');
  await expect(panel.getByLabel('Distance value')).toHaveValue('-110');
});

test('Smart Smear presets cover whip pans and cartoons', async ({ page }) => {
  await inspect(page, 'fx');
  await page.locator('#controls [data-act=add-effect]').click();
  await page.locator('#popover [data-act=fx-add][data-v=smartSmear]').click();
  await page.locator('[data-open-effect=avSmartSmear]:visible').first().click();
  const panel = page.locator('[data-effect-editor]');
  await pickOption(panel.getByLabel('Effect preset'), 'Whip pan');
  await expect(panel.getByLabel('Motion following value')).toHaveValue('240');
  await pickOption(panel.getByLabel('Effect preset'), 'Cartoon smear');
  await expect(panel.getByLabel('Manual distance value')).toHaveValue('120');
  await expect(panel.getByLabel('Trail opacity value')).toHaveValue('100');
});
