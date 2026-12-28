import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { openStudio } from './studio';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
});
openStudio();

test('SVG geometry imports as editable vector layers and survives save and undo', async ({ page }) => {
  await page.locator('#mediaInput').setInputFiles({
    name: 'editable.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <rect x="10" y="20" width="80" height="50" fill="#ff0000"/>
      <path d="M10 90 C20 10 80 10 90 90" fill="none" stroke="#0000ff" stroke-width="3"/>
    </svg>`),
  });
  await expect(page.locator('#layer-list')).toContainText('editable');
  const pending = page.waitForEvent('download');
  await page.locator('[data-act=save]').first().click();
  const bytes = await readFile(await (await pending).path());
  const project = JSON.parse(strFromU8(unzipSync(bytes)['project.json'])).document.project;
  const layers = project.scenes[project.root].layers;
  const group = layers.find((l: { name: string }) => l.name === 'editable');
  const vectors = layers.filter((l: { folder?: string }) => l.folder === group.id);
  expect(vectors).toHaveLength(2);
  expect(vectors.every((l: { type: string }) => l.type === 'vector')).toBe(true);
  const strokes = vectors.map(
    (l: { drawings: Record<string, { strokes: unknown[] }> }) => l.drawings['1'].strokes[0]
  );
  expect(strokes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ color: '#ff0000', art: expect.objectContaining({ fill: '#ff0000' }) }),
      expect.objectContaining({ color: '#0000ff', w: 3, art: expect.objectContaining({ kind: 'pen' }) }),
    ])
  );
  const curve = strokes.find((stroke: { color: string }) => stroke.color === '#0000ff') as {
    art: { paths: { knots: { p: number[]; i?: number[]; o?: number[] }[] }[] };
  };
  expect(curve.art.paths[0].knots).toHaveLength(2);
  expect(curve.art.paths[0].knots[0].o).toEqual([10, -80]);
  expect(curve.art.paths[0].knots[1].i).toEqual([-10, -80]);
  await page.locator('#appbuttons [data-act=undo]').click();
  await expect(page.locator('#layer-list')).not.toContainText('editable');
});

test('unsupported SVG is rejected instead of silently rasterized', async ({ page }) => {
  await page.locator('#mediaInput').setInputFiles({
    name: 'unsupported.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.test/image.png"/></svg>'
    ),
  });
  await expect(page.locator('#toast')).toContainText('not supported');
  await expect(page.locator('#layer-list')).not.toContainText('unsupported');
});
