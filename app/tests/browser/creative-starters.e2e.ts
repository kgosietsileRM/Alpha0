import { expect, test } from '@playwright/test';
import { openStudio, newGraph } from './studio';
openStudio();
test('creative starter graphs are available and load into Artist', async ({ page }) => {
  await newGraph(page);
  for (const [name, kinds] of [
    ['Generative sound bed', ['tone', 'wave', 'audioOut']],
    ['Photo develop', ['ref', 'filter', 'imageOut']],
    ['Vector motion', ['array', 'geometryProperties', 'geometryOut']],
  ] as const) {
    await page.locator('#modebar [aria-label="Graph presets"]').click();
    await page.getByRole('menuitem', { name: 'Creative starters' }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
    await page.locator('#modal [type=submit]').click();
    for (const kind of kinds) await expect(page.locator(`[data-node-kind="${kind}"]`).first()).toBeVisible();
  }
});

test('photo develop applies its adjustment only inside the editable mask', async ({ page }) => {
  const { downloadProject, sceneFile } = await import('./studio');
  await newGraph(page, 'r');
  await page.locator('#modebar [aria-label="Graph presets"]').click();
  await page.getByRole('menuitem', { name: 'Creative starters' }).click();
  await page.getByRole('menuitem', { name: 'Photo develop' }).click();
  await page.locator('#modal [type=submit]').click();
  const { file } = await downloadProject(page);
  const sc = file.project.scenes.main,
    layer = sc.layers.find((l) => l.id === 'r')!,
    group = sc.layers.find((l) => l.nodeGraph)!;
  sc.w = 480;
  sc.h = 360;
  sc.layers = [group, layer];
  group.props = {
    x: { v: 240, keys: [] },
    y: { v: 180, keys: [] },
    rot: { v: 0, keys: [] },
    opacity: { v: 100, keys: [] },
  };
  layer.props = { x: { v: 240, keys: [] }, y: { v: 180, keys: [] } };
  layer.src = 'tile';
  file.project.media = [{ id: 'tile', name: 'Tile', type: 'image', w: 480, h: 360 }];
  file.files.tile = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 360;
    const g = c.getContext('2d')!;
    g.fillStyle = '#646464';
    g.fillRect(0, 0, 480, 360);
    return c.toDataURL();
  });
  group.nodeGraph!.nodes.find((n) => n.label === 'Light')!.values.amount = 200;
  await page
    .locator('#fileInput')
    .setInputFiles({
      name: 'photo.a0',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(file)),
    });
  const png = await sceneFile(page, 'png');
  const px = await page.evaluate(async (data) => {
    const im = new Image();
    im.src = 'data:image/png;base64,' + data;
    await im.decode();
    const c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    const g = c.getContext('2d')!;
    g.drawImage(im, 0, 0);
    return [
      [240, 180],
      [10, 10],
    ].map(([x, y]) => Array.from(g.getImageData(x, y, 1, 1).data));
  }, png.toString('base64'));
  expect(px[0][0]).toBeGreaterThan(180);
  expect(px[1][0]).toBeGreaterThan(90);
  expect(px[1][0]).toBeLessThan(110);
});
