import { test, expect, type Page } from '@playwright/test';
import { canvasState, changeNumber, downloadProject, go, openStudio, saveFile, sceneFile, pickOption } from './studio';
import { graphs, symbols, liquids, type ArtTool } from '@/art/catalog';
import type { InkTool } from '@/ink/tools';
import type { Point, Layer } from '@/model/types';
import { unzipSync } from 'fflate';
import { submitNewProject } from './project-wizard';

openStudio();
test.setTimeout(48000);
const shelf = (p: Page) => p.locator('[data-toolbox]');
const modal = (p: Page) => p.locator('#modal');
const row = (p: Page) => p.locator('#layer-list [data-act=select-layer]');
const ok = (p: Page) => modal(p).locator('[type=submit]').click();
const tool = (p: Page) => p.locator('#stage').getAttribute('data-tool');
const key = (p: Page, name: string) => p.keyboard.press(name);
const preview = (p: Page) => p.locator('#preview');
const state = (p: Page) => canvasState(preview(p));
const hash = async (p: Page) => (await state(p)).hash;
const project = async (p: Page) => (await downloadProject(p)).file.project.scenes.main;
const current = async (p: Page) => (await project(p)).layers[1];
const drawing = (l: Layer) => l.drawings![1];
const opt = (p: Page) => p.locator('[data-art-options]');
const options = async (p: Page) => {
  await p.locator('#viewbar [data-act=art-options]').click();
  await expect(opt(p)).toBeVisible();
};
const done = (p: Page) => opt(p).getByText('Done', { exact: true }).click();
const color = async (p: Page, v: string) => {
  await p.locator('#viewbar [data-color-field]').click();
  await p.getByLabel('Hex color', { exact: true }).fill(v);
  await p.locator('#viewbar [data-color-field]').click();
};
async function library(p: Page) {
  if (!(await shelf(p).isVisible())) await p.locator('#canvas-tools [data-v=tools]').click();
  await expect(shelf(p)).toBeVisible();
}
async function mode(p: Page, v: 'pixel' | 'vector') {
  await library(p);
  await shelf(p).locator(`[data-act=art-mode][data-v=${v}]`).click();
  await expect(shelf(p).locator('[data-mode-switch]')).toHaveAttribute('data-mode-switch', v);
}
async function pick(p: Page, t: ArtTool | InkTool) {
  await library(p);
  await shelf(p).locator(`[data-v=${t}]`).click();
  await expect(p.locator('#stage')).toHaveAttribute('data-tool', t);
}
async function blank(p: Page) {
  await key(p, 'Control+n');
  await submitNewProject(p, { w: 480, h: 320, frames: 24 });
  await expect(row(p)).toHaveCount(0);
  await library(p);
}
async function restore(p: Page, buffer: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'Art.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#toast')).toContainText('Opened');
}
async function point(p: Page) {
  const r = (await preview(p).boundingBox())!;
  return ([x, y]: Point): Point => [r.x + (x * r.width) / 480, r.y + (y * r.height) / 320];
}
async function click(p: Page, ...q: Point) {
  const screen = await point(p);
  await p.mouse.click(...screen(q));
}
async function drag(p: Page, ...pts: Point[]) {
  const screen = await point(p);
  await p.mouse.move(...screen(pts[0]));
  await p.mouse.down();
  for (const q of pts.slice(1)) await p.mouse.move(...screen(q), { steps: 6 });
  await p.mouse.up();
}
async function mark(p: Page, t: ArtTool | InkTool, a: Point, b?: Point) {
  await pick(p, t);
  if (b) await drag(p, a, b);
  else await click(p, ...a);
}
async function rgba(p: Page, x: number, y: number) {
  return preview(p).evaluate(
    (c: HTMLCanvasElement, [x, y]) => [
      ...c.getContext('2d')!.getImageData((x * c.width) / 480, (y * c.height) / 320, 1, 1).data,
    ],
    [x, y]
  );
}
async function styled(p: Page) {
  await blank(p);
  await mark(p, 'rectangle', [80, 62], [320, 242]);
  await color(p, '#384fd9');
}
async function savedPixels(p: Page) {
  const file = await downloadProject(p);
  const result = await sceneFile(p, 'png');
  await restore(p, file.content);
  expect((await sceneFile(p, 'png')).equals(result)).toBeTruthy();
}

test('Drawing workspace: remembers modes and flyouts independently, searches aliases and keeps global shortcuts', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'mesh');
  await mode(p, 'pixel');
  expect(await tool(p)).toBe('pxBrush');
  const group = p.locator('[data-art-group="repair"]');
  await group.scrollIntoViewIfNeeded();
  const r = (await group.boundingBox())!;
  await p.mouse.move(r.x + 10, r.y + 10);
  await p.mouse.down();
  const menu = p.locator('[data-ink-menu=repair]');
  await expect(menu).toBeVisible();
  await p.mouse.up();
  await menu.locator('[data-v=redEye]').click();
  await expect(group).toHaveAttribute('data-v', 'redEye');
  await mode(p, 'vector');
  expect(await tool(p)).toBe('mesh');
  await mode(p, 'pixel');
  expect(await tool(p)).toBe('redEye');
  await key(p, 'v');
  await group.click();
  expect(await tool(p)).toBe('redEye');
  await key(p, 'p');
  expect(await tool(p)).toBe('pen');
  const search = shelf(p).getByRole('textbox');
  await search.fill('freeform pen');
  await search.press('Enter');
  expect(await tool(p)).toBe('pencil');
  await search.fill('content-aware');
  await search.press('Enter');
  expect(await tool(p)).toBe('aware');
  await key(p, 'c');
  await expect(p.locator('#timeline')).toHaveAttribute('data-clip', 'razor');
  await key(p, 'Shift+o');
  expect(await tool(p)).toBe('artboard');
});

test('Pixel conversion: selection is nondestructive; cancel, copy, undo, redo and in-place conversion of a vector', async ({
  page: p,
}) => {
  await styled(p);
  const before = await hash(p);
  await mode(p, 'pixel');
  await mark(p, 'ovalSelect', [120, 90], [260, 220]);
  await expect(modal(p)).toBeHidden();
  await pick(p, 'bucket');
  await color(p, '#02aac8');
  await click(p, 170, 130);
  await expect(modal(p)).toContainText('Convert to pixels?');
  await key(p, 'Escape');
  expect(await hash(p)).toBe(before);
  await expect(row(p)).toHaveCount(2);
  await click(p, 170, 130);
  await ok(p);
  await expect(row(p)).toHaveCount(3);
  const after = await hash(p);
  expect(after).not.toBe(before);
  expect(await rgba(p, 170, 130)).toEqual([2, 170, 200, 255]);
  expect(await rgba(p, 103, 131)).not.toEqual([2, 170, 200, 255]);
  const { layers } = await project(p);
  expect(layers[1].type).toBe('drawing');
  expect(drawing(layers[1]).pixels?.data.length).toBeGreaterThan(20);
  expect(layers[2].hidden).toBeTruthy();
  await key(p, 'Control+z');
  expect(await hash(p)).toBe(before);
  await key(p, 'Control+Shift+z');
  expect(await hash(p)).toBe(after);
  await key(p, 'Control+z');
  await click(p, 170, 130);
  await modal(p).locator('[data-pixel-convert]').click();
  await expect(row(p)).toHaveCount(2);
  expect((await current(p)).type).toBe('drawing');
  await savedPixels(p);
});

test('Pixel paint, masked fill, one-pixel selections, gradient variants and cel isolation survive a project round trip', async ({
  page: p,
}) => {
  await blank(p);
  await mode(p, 'pixel');
  await mark(p, 'rectSelect', [40, 40], [220, 210]);
  await mark(p, 'bucket', [100, 90]);
  await expect(row(p)).toHaveCount(2);
  expect((await rgba(p, 50, 50))[3]).toBe(255);
  expect((await rgba(p, 300, 180))[3]).toBe(0);
  await key(p, 'Escape');
  const original = await hash(p);
  await go(p, 7);
  await key(p, 'F6');
  for (const t of ['rowSelect', 'colSelect'] as const) {
    await mark(p, t, [135, 82]);
    await options(p);
    await expect(opt(p)).toContainText(t === 'rowSelect' ? '480 × 1 px' : '1 × 320 px');
    await done(p);
    await key(p, 'Escape');
  }
  await pick(p, 'gradient');
  const hashes = new Set<number>();
  for (const shape of ['Linear', 'Angular', 'Diamond', 'Radial', 'Reflected']) {
    await options(p);
    await pickOption(opt(p).getByLabel('Gradient shape'), shape);
    await done(p);
    await drag(p, [230, 150], [380, 190]);
    hashes.add(await hash(p));
  }
  expect(hashes.size).toBe(5);
  const last = await hash(p);
  await go(p, 0);
  expect(await hash(p)).toBe(original);
  await go(p, 7);
  expect(await hash(p)).toBe(last);
  const l = await current(p);
  expect(l.cels).toHaveLength(2);
  expect(l.drawings![1].pixels?.data).not.toEqual(l.drawings![2].pixels?.data);
  await savedPixels(p);
});

test('Offline object selection, content-aware move, brush source, repair, history, type masks and crops operate on one paint layer', async ({
  page: p,
}) => {
  await blank(p);
  await mode(p, 'pixel');
  await mark(p, 'rectSelect', [45, 55], [135, 175]);
  await mark(p, 'bucket', [76, 80]);
  await key(p, 'Escape');
  const initial = await hash(p);
  await mark(p, 'objectSelect', [20, 25], [185, 220]);
  await options(p);
  await expect(opt(p)).toContainText('Selection ·');
  await done(p);
  await mark(p, 'aware', [80, 90], [330, 90]);
  expect(await hash(p)).not.toBe(initial);
  expect((await rgba(p, 70, 85))[3]).toBe(0);
  expect((await rgba(p, 320, 85))[3]).toBe(255);
  await key(p, 'Escape');
  await pick(p, 'clone');
  await p.keyboard.down('Alt');
  await click(p, 330, 120);
  await p.keyboard.up('Alt');
  await drag(p, [170, 145], [210, 145]);
  expect((await rgba(p, 190, 145))[3]).toBeGreaterThan(245);
  await pick(p, 'history');
  await options(p);
  await opt(p).locator('[data-v=snapshot]').click();
  await pick(p, 'pxPencil');
  await color(p, '#070af3');
  await drag(p, [320, 110], [350, 130]);
  expect((await rgba(p, 334, 119))[2]).toBe(243);
  await mark(p, 'history', [320, 110], [350, 130]);
  expect((await rgba(p, 334, 119))[2]).not.toBe(243);
  await mark(p, 'textMask', [245, 160]);
  await modal(p).locator('[name=text]').fill('A');
  await ok(p);
  await mark(p, 'bucket', [245, 120]);
  await key(p, 'Escape');
  await mark(p, 'cropPlane', [120, 40], [425, 230]);
  await drag(p, [120, 40], [224, 98]);
  const before = await hash(p);
  await key(p, 'Enter');
  expect(await hash(p)).not.toBe(before);
  await mark(p, 'crop', [310, 92], [356, 156]);
  expect((await rgba(p, 216, 160))[3]).toBe(0);
  await savedPixels(p);
});

test('Symbol sets: brush settings change individual instance locations, spacing, color, size, angle, opacity and graphic styles', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'spray');
  await options(p);
  await opt(p).getByRole('button', { name: 'Flower' }).click();
  await done(p);
  await click(p, 202, 148);
  const first = async () => drawing(await current(p)).strokes[0];
  expect((await first()).art?.symbol?.name).toBe('Flower');
  const before = await hash(p);
  for (const t of symbols.slice(1)) {
    await pick(p, t);
    if (t === 'stain') await color(p, '#215cff');
    const prev = await first();
    await drag(p, [205, 155], [218, 144]);
    const next = await first();
    expect(next, t).not.toEqual(prev);
  }
  const last = await first();
  expect(last.art!.symbol!.style).toBe('Sticker');
  expect(last.alpha).toBeLessThan(1);
  expect(last.art!.symbol!.turn).not.toBe(0);
  expect(await hash(p)).not.toBe(before);
  await savedPixels(p);
});

test('Graph tools: all nine chart types create editable geometry, update data and reopen without losing labels', async ({
  page: p,
}) => {
  await blank(p);
  const hashes = new Set<number>();
  for (const t of graphs) {
    await mark(p, t, [54, 48], [422, 256]);
    await expect(modal(p)).toContainText('Create graph');
    await ok(p);
    const l = await current(p);
    expect(drawing(l).chart?.kind).toBe(t);
    expect(drawing(l).strokes.length).toBeGreaterThan(1);
    hashes.add(await hash(p));
  }
  expect(hashes.size).toBe(graphs.length);
  await options(p);
  await opt(p).locator('[data-act=art-chart]').click();
  await modal(p).locator('[name=table]').fill('North, 35\nWest, 24\nEast, 46');
  await ok(p);
  expect(drawing(await current(p)).chart?.table).toContain('West');
  await savedPixels(p);
});

test('Drawing colors: gradient, mesh, region fill, selection and Shape Builder use path boundaries', async ({
  page: p,
}) => {
  await styled(p);
  await mark(p, 'gradient', [95, 110], [265, 160]);
  expect(drawing(await current(p)).strokes[0].art?.paint?.type).toBe('Linear');
  const a = await hash(p);
  await pick(p, 'mesh');
  await color(p, '#ff2091');
  await click(p, 145, 120);
  await drag(p, [145, 120], [222, 163]);
  const b = await hash(p);
  expect(a).not.toBe(b);
  expect(drawing(await current(p)).strokes[0].art?.paint?.nodes).toHaveLength(1);
  await mark(p, 'rectangle', [200, 92], [400, 264]);
  await pick(p, 'builder');
  await drag(p, [100, 115], [345, 140]);
  await expect(row(p)).toHaveCount(2);
  await mark(p, 'line', [165, 30], [165, 295]);
  await pick(p, 'liveFill');
  await color(p, '#12ee3d');
  await click(p, 129, 181);
  expect((await current(p)).name).toContain('Paint face');
  expect(await rgba(p, 120, 116)).toEqual([18, 238, 61, 255]);
  expect(await rgba(p, 208, 116)).not.toEqual([18, 238, 61, 255]);
  await savedPixels(p);
});

test('Liquify and puppet: every topology edit is undoable; perspective, distortion and animated pins render in PNG', async ({
  page: p,
}) => {
  await styled(p);
  const a = await hash(p);
  for (const t of liquids) {
    await pick(p, t);
    await drag(p, [175, 62], [195, 82]);
    expect(await hash(p), t).not.toBe(a);
    await key(p, 'Control+z');
    expect(await hash(p)).toBe(a);
  }
  await mark(p, 'puppet', [140, 65], [140, 105]);
  expect((await current(p)).pins).toHaveLength(1);
  expect(await hash(p)).not.toBe(a);
  await key(p, 'Control+z');
  await pick(p, 'free');
  await p.keyboard.down('Control');
  await drag(p, [80, 62], [126, 94]);
  await p.keyboard.up('Control');
  expect((await current(p)).plane?.corners).toHaveLength(4);
  await key(p, 'Control+z');
  await mark(p, 'perspGrid', [240, 260], [256, 248]);
  await mark(p, 'perspSelect', [160, 179], [139, 157]);
  expect((await current(p)).plane).toBeTruthy();
  expect(await hash(p)).not.toBe(a);
  await savedPixels(p);
});

test('Slice, artboard, print, samples, note, count and rotate view: guides never leak into image exports', async ({
  page: p,
}) => {
  await styled(p);
  const before = await sceneFile(p, 'png');
  await mark(p, 'slice', [40, 20], [140, 180]);
  await mark(p, 'sliceSelect', [100, 120], [150, 130]);
  const data = (await project(p)).desk!.areas![0];
  expect(data.box[0]).toBeCloseTo(90, -1);
  await mark(p, 'artboard', [185, 23], [365, 180]);
  await mark(p, 'printTile', [10, 210], [250, 300]);
  await options(p);
  const { buffer } = await saveFile(p, () => opt(p).locator('[data-v=all]').click());
  const images = Object.values(unzipSync(buffer));
  expect(images).toHaveLength(3);
  expect(Buffer.from(images[0]).readUInt32BE(16)).toBe(data.box[2]);
  await pick(p, 'sample');
  for (let i = 0; i < 5; i++) await click(p, 50 + 45 * i, 122);
  await mark(p, 'count', [123, 185]);
  await click(p, 265, 172);
  await mark(p, 'note', [140, 112]);
  await modal(p).locator('[name=text]').fill('Accent goes here');
  await ok(p);
  await mark(p, 'measure', [40, 60], [240, 60]);
  await expect(p.locator('#toast')).toContainText('px');
  await mark(p, 'viewRotate', [140, 75], [204, 75]);
  expect(await p.locator('#paper').evaluate((el) => el.style.transform)).not.toContain('rotate(0deg)');
  expect((await sceneFile(p, 'png')).equals(before)).toBeTruthy();
  const desk = (await project(p)).desk!;
  expect(desk.marks).toHaveLength(7);
  expect(desk.areas).toHaveLength(3);
  await savedPixels(p);
});

test('Text: point, area and path in both directions, per-character changes and masks, and an editable knife cut', async ({
  page: p,
}) => {
  await blank(p);
  await mark(p, 'ellipse', [53, 58], [421, 251]);
  for (const t of ['areaText', 'verticalArea', 'pathText', 'verticalPath', 'verticalText', 'text'] as const) {
    await mark(p, t, [t === 'pathText' || t === 'verticalPath' ? 53 : 238, 154]);
    await modal(p).locator('[name=val]').fill('Art');
    await modal(p).locator('[name=size]').fill('45');
    await ok(p);
    const l = await current(p);
    expect(l.type).toBe('text');
    expect(!!l.layout?.vertical).toBe(t.startsWith('vertical'));
    if (t.endsWith('Path') || t === 'pathText') expect(l.layout?.path).toBeDefined();
  }
  await mark(p, 'touchText', [239, 154], [255, 188]);
  expect(Object.values((await current(p)).layout!.letters!)).toHaveLength(1);
  await mark(p, 'knife', [240, 43], [240, 265]);
  expect((await project(p)).layers.filter((l) => l.cut)).toHaveLength(2);
  await savedPixels(p);
});

test('Path edits: direct, width, scissors, blend intermediates and live attachments to an existing path', async ({
  page: p,
}) => {
  await blank(p);
  await mark(p, 'line', [55, 160], [425, 160]);
  await mark(p, 'direct', [55, 160], [50, 122]);
  await mark(p, 'width', [250, 142], [250, 170]);
  expect(drawing(await current(p)).strokes[0].art?.widths).toHaveLength(1);
  await mark(p, 'scissors', [250, 142]);
  await expect(row(p)).toHaveCount(3);
  await key(p, 'Control+z');
  await mark(p, 'custom', [44, 184], [99, 238]);
  await mark(p, 'ellipse', [355, 57], [411, 117]);
  await pick(p, 'along');
  await click(p, 382, 90);
  await click(p, 249, 141);
  const l = (await project(p)).layers;
  expect(l.filter((a) => a.placement)).toHaveLength(5);
  await pick(p, 'blendArt');
  await click(p, 70, 204);
  await click(p, 385, 90);
  expect(drawing(await current(p)).strokes).toHaveLength(5);
  await savedPixels(p);
});

test('Photo and text conversion asks first, keeps the embedded source and honors transparent frame clipping', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'frame');
  await options(p);
  await pickOption(opt(p).getByLabel('Shape'), 'Ellipse');
  await done(p);
  await drag(p, [77, 45], [302, 230]);
  const data = await p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 32;
    const a = c.getContext('2d')!;
    a.fillStyle = '#1177ee';
    a.fillRect(0, 0, 48, 32);
    a.fillStyle = '#f22020';
    a.fillRect(18, 9, 10, 10);
    return c.toDataURL().split(',')[1];
  });
  await modal(p)
    .locator('[type=file]')
    .setInputFiles({ name: 'Image.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') });
  await expect(modal(p)).toBeHidden();
  expect((await rgba(p, 87, 54))[3]).toBe(0);
  expect((await rgba(p, 190, 137))[0]).toBeGreaterThan(230);
  await mode(p, 'pixel');
  await mark(p, 'redEye', [190, 137]);
  await expect(modal(p)).toContainText('Convert');
  await ok(p);
  expect((await rgba(p, 190, 137))[0]).toBeLessThan(70);
  await savedPixels(p);
  await mode(p, 'vector');
  await mark(p, 'text', [205, 154]);
  await ok(p);
  await mode(p, 'pixel');
  await mark(p, 'pxPencil', [212, 166], [230, 127]);
  await expect(modal(p)).toContainText('text artwork');
  await ok(p);
  await savedPixels(p);
});

test('Pixel tools: polygonal and magnetic lasso, quick selection, clone source, erasers and retouch options', async ({
  page: p,
}) => {
  await blank(p);
  await mode(p, 'pixel');
  await mark(p, 'gradient', [10, 10], [440, 305]);
  const full = await hash(p);
  await pick(p, 'polyLasso');
  await click(p, 108, 77);
  await click(p, 310, 82);
  await click(p, 225, 245);
  await key(p, 'Enter');
  await mark(p, 'magicErase', [227, 135]);
  expect(await hash(p)).not.toBe(full);
  await key(p, 'Escape');
  await pick(p, 'magnet');
  await drag(p, [122, 78], [294, 81], [220, 240], [122, 78]);
  await options(p);
  await expect(opt(p)).toContainText('Selection ·');
  await done(p);
  await key(p, 'Escape');
  await mark(p, 'quick', [100, 155], [100, 176]);
  await pick(p, 'patch');
  await drag(p, [67, 120], [300, 180]);
  await key(p, 'Escape');
  await pick(p, 'pxBrush');
  await changeNumber(p.locator('[data-art-tool] [type=number]'), 36);
  await color(p, '#1a6dde');
  await drag(p, [58, 160], [409, 160]);
  for (const t of [
    'blurBrush',
    'sharpen',
    'smudge',
    'burn',
    'dodge',
    'sponge',
    'replaceColor',
    'mixer',
    'pattern',
    'spot',
    'artHistory',
    'bgErase',
  ] as const) {
    await pick(p, t);
    await options(p);
    await done(p);
    await drag(p, [190, 171], [244, 162]);
  }
  await savedPixels(p);
});

// Regression checks for gestures that span two coordinate spaces, or switch context mid-edit.
test('Marquee: follows the cursor on an empty scene, then moves exactly the selected pixels; Backspace never deletes the layer', async ({
  page: p,
}) => {
  await blank(p);
  await mode(p, 'pixel');
  await mark(p, 'rectSelect', [80, 55], [240, 145]);
  const border = await p.locator('#overlay').evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let minX = c.width,
      maxX = -1,
      minY = c.height,
      maxY = -1;
    for (let i = 0; i < d.length; i += 4)
      if (d[i + 3] > 16) {
        const x = (i / 4) % c.width,
          y = Math.floor(i / 4 / c.width);
        minX = Math.min(x, minX);
        minY = Math.min(y, minY);
        maxX = Math.max(x, maxX);
        maxY = Math.max(y, maxY);
      }
    return [(minX * 480) / c.width, (minY * 320) / c.height, (maxX * 480) / c.width, (maxY * 320) / c.height];
  });
  [80, 55, 240, 145].forEach((v, i) => expect(Math.abs(v - border[i])).toBeLessThan(6));
  await pick(p, 'bucket');
  await color(p, '#2dff80');
  await click(p, 120, 98);
  await key(p, 'v');
  await drag(p, [120, 79], [230, 169]);
  expect((await rgba(p, 120, 85))[3]).toBe(0);
  expect(await rgba(p, 230, 175)).toEqual([45, 255, 128, 255]);
  await key(p, 'Backspace');
  await expect(row(p)).toHaveCount(2);
  expect((await rgba(p, 230, 175))[3]).toBe(0);
  await key(p, 'Control+z');
  expect((await rgba(p, 230, 175))[3]).toBe(255);
  await key(p, 'Escape');
  await savedPixels(p);
});

test('Crops, polygonal masks and transforms: Escape discards pending changes, tool switching releases Enter, locks are honored', async ({
  page: p,
}) => {
  await styled(p);
  const before = await hash(p);
  await mark(p, 'rotateArt', [255, 150], [200, 215]);
  expect(await hash(p)).not.toEqual(before);
  await key(p, 'Control+z');
  await pick(p, 'free');
  const screen = await point(p);
  await p.mouse.move(...screen([150, 120]));
  await p.mouse.down();
  await p.mouse.move(...screen([252, 152]), { steps: 4 });
  expect(await hash(p)).not.toBe(before);
  await key(p, 'Escape');
  await p.mouse.up();
  expect(await hash(p)).toBe(before);
  await key(p, 'e');
  expect(await tool(p)).toBe('eraser');
  await drag(p, [150, 125], [190, 129]);
  await expect(modal(p)).toContainText('Convert to pixels?');
  await key(p, 'Escape');
  expect(await hash(p)).toBe(before);
  await mark(p, 'cropPlane', [113, 110], [311, 207]);
  await expect(p.locator('#viewbar [data-v=apply]')).toBeVisible();
  await key(p, 'p');
  await click(p, 44, 130);
  await click(p, 286, 250);
  await key(p, 'Enter');
  await expect(modal(p)).toBeHidden();
  await expect(row(p)).toHaveCount(3);
  await key(p, 'Control+z');
  await expect(row(p)).toHaveCount(2);
  await mode(p, 'pixel');
  await mark(p, 'polyLasso', [115, 110]);
  await click(p, 200, 132);
  await click(p, 220, 190);
  await key(p, 'Escape');
  await expect(p.locator('#viewbar [data-v=finish]')).toHaveCount(0);
  await row(p).first().getByRole('button', { name: 'Lock Draw 01', exact: true }).click();
  await pick(p, 'pxBrush');
  await click(p, 130, 150);
  await expect(p.locator('#toast')).toContainText('Unlock');
  await expect(modal(p)).toBeHidden();
  expect(await hash(p)).toBe(before);
});

test('Move and matching: select by fill or lasso; select the Draw group, shift it and paint in the moved parent’s coordinates', async ({
  page: p,
}) => {
  await blank(p);
  await mark(p, 'rectangle', [38, 58], [153, 151]);
  await drag(p, [187, 82], [279, 151]);
  await color(p, '#3145dc');
  await drag(p, [315, 110], [398, 197]);
  await mark(p, 'wand', [75, 97]);
  await expect(row(p).and(p.locator('.selected'))).toHaveCount(2);
  await pick(p, 'lasso');
  await drag(p, [286, 77], [413, 62], [447, 227], [295, 231], [286, 77]);
  await expect(row(p).and(p.locator('.selected'))).toHaveCount(1);
  await mark(p, 'groupPick', [212, 115]);
  await click(p, 212, 115);
  await expect(row(p).first()).toHaveClass(/selected/);
  await key(p, 'v');
  await drag(p, [150, 95], [171, 146]);
  const group = (await project(p)).layers[0];
  expect(group.props.x.v).toBeCloseTo(261, -1);
  expect(group.props.y.v).toBeCloseTo(211, -1);
  await key(p, 'v');
  await click(p, 123, 151);
  await mode(p, 'pixel');
  await pick(p, 'pxPencil');
  await color(p, '#16f065');
  await drag(p, [82, 160], [143, 160]);
  await expect(modal(p)).toContainText('Convert');
  await ok(p);
  expect(await rgba(p, 101, 160)).toEqual([22, 240, 101, 255]);
  expect((await rgba(p, 101, 95))[3]).toBe(0);
  await savedPixels(p);
});

test('Vector geometry: direct anchor Delete, whole contour, reference transforms, localized reshape, vector erase and a multi-cel knife cut', async ({
  page: p,
}) => {
  await styled(p);
  const a = await hash(p);
  await mark(p, 'direct', [80, 62]);
  await key(p, 'Delete');
  const path = () => current(p).then((l) => drawing(l).strokes[0].art!);
  expect((await path()).paths[0].knots).toHaveLength(3);
  await key(p, 'Control+z');
  expect(await hash(p)).toBe(a);
  await mark(p, 'pathSelect', [118, 150], [131, 180]);
  expect((await path()).live).toBeFalsy();
  expect(await hash(p)).not.toBe(a);
  await key(p, 'Control+z');
  for (const [t, k, from, to] of [
    ['shear', 'skew', [180, 62], [228, 62]],
    ['scaleArt', 'sx', [320, 242], [370, 255]],
    ['rotateArt', 'rot', [297, 151], [200, 217]],
    ['reflect', 'sx', [202, 70], [202, 235]],
  ] as const) {
    await mark(p, t, [from[0], from[1]], [to[0], to[1]]);
    const l = await current(p);
    expect(l.props[k]?.v, t).not.toBe(k === 'sx' ? 100 : 0);
    await key(p, 'Control+z');
    expect(await hash(p)).toBe(a);
  }
  await mark(p, 'reshape', [80, 62], [63, 78]);
  expect((await path()).paths[0].knots[0].p[0]).toBeLessThan(-123);
  await key(p, 'Control+z');
  await mark(p, 'subtract', [164, 32], [164, 266]);
  expect((await rgba(p, 164, 129))[3]).toBe(0);
  await key(p, 'Control+z');
  await go(p, 9);
  await key(p, 'F6');
  await mark(p, 'knife', [190, 22], [193, 276]);
  const l = await current(p);
  expect(l.drawings![2].strokes[0].art?.paths).toHaveLength(2);
  expect(l.drawings![1].strokes[0].art?.live?.type).toBe('rectangle');
  await expect(row(p)).toHaveCount(2);
  await go(p, 0);
  expect(await hash(p)).toBe(a);
  await savedPixels(p);
});

test('Live fill inspector: vector gradient endpoints, solid and patterned fill, face recoloring, eyedropper and dimensions', async ({
  page: p,
}) => {
  await styled(p);
  await mark(p, 'gradient', [92, 100], [299, 212]);
  const props = p.locator('[data-ink-inspector]');
  await props.getByLabel('End color', { exact: true }).fill('#ff0068');
  await props.getByLabel('End color', { exact: true }).blur();
  expect(drawing(await current(p)).strokes[0].art?.paint?.last).toBe('#ff0068');
  await props.getByText('Solid fill').click();
  expect(drawing(await current(p)).strokes[0].art?.paint).toBeFalsy();
  await mark(p, 'directColor', [132, 122]);
  await expect(p.locator('#viewbar [data-color-field]')).toContainText('#384FD9');
  await pick(p, 'liveFill');
  await options(p);
  await pickOption(opt(p).getByLabel('Fill with'), 'Pattern');
  await pickOption(opt(p).getByLabel('Pattern', { exact: true }), 'Checks');
  await done(p);
  await click(p, 248, 135);
  expect(drawing(await current(p)).strokes[0].art?.paint?.type).toBe('Checks');
  await options(p);
  await pickOption(opt(p).getByLabel('Fill with'), 'Color');
  await done(p);
  await color(p, '#58a9f3');
  await click(p, 226, 149);
  await expect(row(p)).toHaveCount(3);
  await mark(p, 'livePick', [217, 126]);
  await expect(p.locator('#viewbar [data-color-field]')).toContainText('#58A9F3');
  await mark(p, 'measure', [211, 111]);
  await expect(p.locator('#toast')).toContainText('px²');
  for (const type of ['Distance', 'Angle', 'Radius']) {
    await pick(p, 'dimension');
    await options(p);
    await pickOption(opt(p).getByLabel('Dimension', { exact: true }), type);
    await done(p);
    await drag(p, [102, 252], [191, 204]);
    expect((await current(p)).text).toContain(type === 'Angle' ? '°' : type === 'Radius' ? 'R ' : 'px');
  }
  await savedPixels(p);
});

test('History, samples and pattern stamp respect alpha; a different exposure cannot use a stale snapshot', async ({
  page: p,
}) => {
  await blank(p);
  await mode(p, 'pixel');
  await mark(p, 'pxPencil', [185, 160], [280, 160]);
  const original = await rgba(p, 210, 160);
  await color(p, '#1342fd');
  await drag(p, [185, 160], [280, 160]);
  expect(await rgba(p, 210, 160)).not.toEqual(original);
  await mark(p, 'history', [190, 160], [270, 160]);
  expect(await rgba(p, 210, 160)).toEqual(original);
  await mark(p, 'rectSelect', [199, 125], [230, 185]);
  await pick(p, 'pattern');
  await options(p);
  await opt(p).locator('[data-v=define]').click();
  await key(p, 'Escape');
  await changeNumber(p.locator('#viewbar [data-art-tool] [type=number]'), 75);
  await drag(p, [75, 32], [89, 275]);
  expect((await rgba(p, 83, 72))[3]).toBe(0);
  expect((await rgba(p, 83, 95))[3]).toBe(255);
  await mark(p, 'healing', [205, 160]);
  await expect(p.locator('#toast')).toContainText('Source set');
  await drag(p, [330, 117], [382, 118]);
  expect((await rgba(p, 351, 118))[3]).toBeGreaterThan(220);
  await go(p, 8);
  await key(p, 'F7');
  await mark(p, 'history', [206, 160]);
  await expect(p.locator('#toast')).toContainText('snapshot');
  expect((await state(p)).visible).toBe(0);
  await savedPixels(p);
});

test('Graphs, symbols and non-square frames: specialized controls, pixel copy on one exposure, chart labels on another and save/load', async ({
  page: p,
}) => {
  await blank(p);
  await mark(p, 'custom', [48, 45], [141, 153]);
  await pick(p, 'spray');
  await options(p);
  await opt(p).locator('[data-act=art-symbol]').click();
  await modal(p).locator('[name=name]').fill('Petal');
  await ok(p);
  await click(p, 180, 158);
  await expect(p.locator('[data-graphic=symbols]')).toBeVisible();
  expect(drawing(await current(p)).strokes[0].art?.symbol?.name).toBe('Petal');
  await mark(p, 'columns', [134, 60], [395, 248]);
  await ok(p);
  await expect(p.locator('[data-graphic=graph]')).toBeVisible();
  const graph = await hash(p);
  await go(p, 10);
  await key(p, 'F6');
  await mode(p, 'pixel');
  await mark(p, 'pxPencil', [134, 134], [297, 145]);
  await ok(p);
  expect((await current(p)).drawings![2].pixels).toBeDefined();
  await go(p, 0);
  expect(await hash(p)).toBe(graph);
  await savedPixels(p);
  await library(p);
  await mark(p, 'frame', [40, 46], [272, 241]);
  await modal(p).locator('[name=width]').fill('315');
  await pickOption(modal(p).locator('[name=fit]'), 'Contain');
  await ok(p);
  await expect(p.locator('#controls')).toContainText('Contain');
  expect((await current(p)).props.width.v).toBe(315);
});

test('Canvas navigation: box zoom, fit, a 90° view and drawing coordinates do not rotate the file', async ({
  page: p,
}) => {
  await styled(p);
  const a = await hash(p);
  const w = (await preview(p).boundingBox())!.width;
  await mark(p, 'zoomTool', [85, 97], [326, 226]);
  expect((await preview(p).boundingBox())!.width).toBeGreaterThan(w * 1.6);
  await options(p);
  await opt(p).locator('[data-act=view-fit]').click();
  await pick(p, 'viewRotate');
  await options(p);
  await changeNumber(opt(p).getByLabel('View angle'), 90);
  await done(p);
  expect(await hash(p)).toBe(a);
  const r = (await preview(p).boundingBox())!;
  expect(r.height).toBeCloseTo(w, 0);
  await pick(p, 'custom');
  await p.mouse.click(r.x + r.width * 0.3, r.y + r.height * 0.62);
  const l = await current(p);
  expect(l.props.x.v).toBeCloseTo(480 * 0.62, -1);
  expect(l.props.y.v).toBeCloseTo(320 * 0.7, -1);
  await savedPixels(p);
});

async function png(p: Page, name: string, color: string) {
  const data = await p.evaluate((color) => {
    const c = document.createElement('canvas');
    c.width = 120;
    c.height = 80;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, c.width, c.height);
    return c.toDataURL().split(',')[1];
  }, color);
  return { name: name + '.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}

test('Standalone image layer: visible mode switch, sample first, confirm a pixel edit, preserve the source, undo and reopen', async ({
  page: p,
}) => {
  await blank(p);
  const photo = await png(p, 'Painting', '#22bb33');
  await p.locator('#mediaInput').setInputFiles(photo);
  await expect(row(p)).toHaveCount(1);
  await row(p).first().click();
  await key(p, 'v');
  const before = await hash(p);
  expect(await rgba(p, 240, 160)).toEqual([34, 187, 51, 255]);
  await p.locator('#viewbar [data-mode-switch] [data-v=pixel]').click();
  expect(await tool(p)).toBe('pxBrush');
  await mark(p, 'wand', [225, 165]);
  await expect(modal(p)).toBeHidden();
  await options(p);
  await expect(opt(p)).toContainText('120 × 80 px');
  await done(p);
  await pick(p, 'bucket');
  await color(p, '#2042f6');
  await click(p, 240, 160);
  await expect(modal(p)).toContainText('is an image');
  await ok(p);
  expect(await rgba(p, 240, 160)).toEqual([32, 66, 246, 255]);
  expect((await rgba(p, 56, 96))[3]).toBe(0);
  const file = (await downloadProject(p)).file;
  const [copy, original] = file.project.scenes.main.layers;
  expect(original.type).toBe('image');
  expect(original.hidden).toBe(true);
  expect(file.files[original.src]).toBe('data:image/png;base64,' + photo.buffer.toString('base64'));
  expect(drawing(copy).pixels).toMatchObject({ w: 120, h: 80 });
  await key(p, 'Control+z');
  expect(await hash(p)).toBe(before);
  await key(p, 'Control+Shift+z');
  await savedPixels(p);
});

test('Image frames: file placement uses the form, in-use and wrong-type checks protect the source, relinking updates the render and saved files', async ({
  page: p,
}) => {
  await blank(p);
  await mark(p, 'frame', [132, 84], [348, 236]);
  const first = await png(p, 'Lake', '#22bb33'),
    second = await png(p, 'Stone', '#aa3344');
  await pickOption(modal(p).locator('[name=shape]'), 'Ellipse');
  await modal(p).locator('[name=width]').fill('210');
  await modal(p).locator('[name=height]').fill('140');
  await pickOption(modal(p).locator('[name=fit]'), 'Contain');
  await modal(p).locator('[type=file]').setInputFiles(first);
  await expect(modal(p)).toBeHidden();
  const original = await current(p);
  expect(original.photo).toMatchObject({ shape: 'Ellipse', fit: 'Contain', w: 210, h: 140 });
  expect(original.props.width.v).toEqual(210);
  expect((await rgba(p, 144, 105))[3]).toBe(0);
  expect(await rgba(p, 240, 160)).toEqual([34, 187, 51, 255]);
  const art = await hash(p);
  await p.locator('[data-act=shelf][data-v=assets]').click();
  const item = p.locator('#assets [data-asset]').filter({ hasText: 'Lake.png' });
  await item.click({ button: 'right' });
  await p.locator('#popover [data-act=asset-remove]').click();
  await expect(p.locator('#toast')).toContainText('layers first');
  const relink = async (file: typeof first) => {
    await item.click({ button: 'right' });
    const ready = p.waitForEvent('filechooser');
    await p.locator('#popover [data-act=relink]').click();
    await (await ready).setFiles(file);
  };
  // One second of valid PCM should decode but cannot stand in for the frame's image.
  const samples = Buffer.alloc(16044);
  Buffer.from(
    '52494646a43e000057415645666d74201000000001000100401f0000803e00000200100064617461803e0000',
    'hex'
  ).copy(samples);
  await relink({ name: 'Sound.wav', mimeType: 'audio/wav', buffer: samples });
  await expect(p.locator('#toast')).toContainText('same kind');
  expect(await hash(p)).toEqual(art);
  await relink(second);
  await expect(p.locator('#toast')).toContainText('Source replaced');
  expect(await rgba(p, 240, 160)).toEqual([170, 51, 68, 255]);
  const saved = (await downloadProject(p)).file;
  const frame = saved.project.scenes.main.layers[1];
  expect(frame.photo!.asset).not.toBe(original.photo!.asset);
  expect(saved.files[original.photo!.asset!]).toBeUndefined();
  expect(saved.files[frame.photo!.asset!]).toBe('data:image/png;base64,' + second.buffer.toString('base64'));
  await key(p, 'Control+z');
  expect(await hash(p)).toBe(art);
  await key(p, 'Control+Shift+z');
  await savedPixels(p);
});

test('Tool keyboard: custom key, resized active tile, flyout navigation and independent rail memory', async ({
  page: p,
}) => {
  await blank(p);
  await p.locator('#topbar [data-act=shortcuts]').click();
  await p.locator('#hot-search').fill('color replacement');
  await p.locator('#hot-list button').filter({ hasText: 'Color Replacement Tool' }).click();
  await key(p, 'Shift+j');
  await key(p, 'Escape');
  await key(p, 'Shift+j');
  expect(await tool(p)).toBe('replaceColor');
  const brush = p.locator('[data-art-group=pixels]');
  await expect(brush).toHaveAttribute('data-v', 'replaceColor');
  await brush.focus();
  await brush.press('ArrowDown');
  const chosen = p.locator('[data-ink-menu=pixels] [data-v=replaceColor]');
  await expect(chosen).toBeFocused();
  await expect(chosen.locator('kbd')).toHaveText('Shift+J');
  await key(p, 'ArrowDown');
  await key(p, 'Enter');
  expect(await tool(p)).toBe('mixer');
  await mode(p, 'vector');
  await pick(p, 'spray');
  await p.setViewportSize({ width: 1070, height: 680 });
  await expect(shelf(p).locator('[data-v=spray]')).toBeInViewport({ ratio: 0.99 });
  await mode(p, 'pixel');
  expect(await tool(p)).toBe('mixer');
  await key(p, 'v');
  await brush.click();
  expect(await tool(p)).toBe('mixer');
  await key(p, 'j');
  expect(await tool(p)).toBe('columns');
  await expect(shelf(p).locator('[data-v=columns]')).toBeInViewport({ ratio: 0.99 });
});

test('Attachments: placing copies on a secondary contour and duplicating its group keeps separate, live guides', async ({
  page: p,
}) => {
  await blank(p);
  await mark(p, 'custom', [51, 118], [83, 150]);
  await mark(p, 'grid', [144, 60], [386, 250]);
  const original = await current(p);
  await pick(p, 'along');
  await click(p, 68, 133);
  await click(p, 265, 130);
  const info = (await project(p)).layers;
  const copies = info.filter((l) => l.placement);
  expect(copies).toHaveLength(5);
  expect(copies.every((l) => l.placement?.guide === original.id)).toBe(true);
  expect(copies[0].placement?.path).toBeGreaterThan(0);
  await row(p).first().click();
  await key(p, 'Control+d');
  const layers = (await project(p)).layers;
  const groups = layers.filter((l) => l.drawGroup);
  expect(groups).toHaveLength(2);
  for (const g of groups) {
    const members = layers.filter((l) => l.folder === g.id);
    const guide = members.find((l) => drawing(l).strokes[0]?.art?.kind === 'grid');
    expect(guide).toBeDefined();
    expect(members.filter((l) => l.placement?.guide === guide?.id)).toHaveLength(5);
  }
  await savedPixels(p);
});

test.describe('Touch workspace', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('browses the other mode without dismissing the drawer; selecting a tool closes it, and adding a paint layer keeps the current brush', async ({
    page: p,
  }) => {
    await blank(p);
    const panel = shelf(p);
    await panel.locator('[data-act=art-mode][data-v=pixel]').tap();
    await expect(panel).toBeVisible();
    await panel.locator('[data-v=pxPencil]').tap();
    await expect(panel).toBeHidden();
    const pt = await point(p);
    await p.touchscreen.tap(...pt([186, 164]));
    expect((await state(p)).visible).toBeGreaterThan(0);
    await p.locator('#viewbar [data-act=art-options]').tap();
    await opt(p).locator('[data-act=paint-layer]').tap();
    await expect(row(p)).toHaveCount(3);
    expect(await tool(p)).toBe('pxPencil');
    await p.locator('#viewbar [data-act=ink-shelf]').tap();
    await panel.locator('[data-act=art-mode][data-v=vector]').tap();
    await expect(panel).toBeVisible();
    await panel.locator('[data-v=star]').tap();
    await expect(panel).toBeHidden();
    await p.locator('#viewbar [data-act=art-mode][data-v=pixel]').tap();
    expect(await tool(p)).toBe('pxPencil');
    await expect(panel).toBeHidden();
    for (const sel of ['#app', '#viewbar'])
      expect(await p.locator(sel).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
  });
});

test('F7 uses the track type, not the previous toolbox: grouped vector and paint drawings stay on their original layers', async ({
  page: p,
}) => {
  await styled(p);
  const original = await hash(p),
    obj = await current(p);
  await go(p, 4);
  await mode(p, 'pixel');
  await key(p, 'F7');
  await expect(shelf(p).locator('[data-mode-switch]')).toHaveAttribute('data-mode-switch', 'vector');
  await drag(p, [100, 128], [281, 161]);
  expect((await state(p)).visible).toBeGreaterThan(0);
  let scene = await project(p);
  expect(scene.layers).toHaveLength(2);
  const vector = scene.layers[1];
  expect(vector.id).toBe(obj.id);
  expect(vector.drawings![2].strokes).toHaveLength(1);
  expect(vector.props.x).toEqual(obj.props.x);
  expect(vector.drawings![1]).toEqual(obj.drawings![1]);
  await go(p, 0);
  expect(await hash(p)).toBe(original);
  await p.locator('#canvas-tools [data-act=paint-layer]').click();
  await drag(p, [15, 64], [62, 244]);
  const paint = await current(p);
  expect(paint.type).toBe('drawing');
  await go(p, 7);
  await mode(p, 'vector');
  await key(p, 'F7');
  await expect(shelf(p).locator('[data-mode-switch]')).toHaveAttribute('data-mode-switch', 'pixel');
  await drag(p, [414, 63], [422, 233]);
  scene = await project(p);
  expect(scene.layers).toHaveLength(3);
  expect(scene.layers[1].id).toBe(paint.id);
  expect(scene.layers[1].drawings![2].strokes).toHaveLength(1);
  expect(scene.layers[1].drawings![1]).toEqual(paint.drawings![1]);
  await savedPixels(p);
});
