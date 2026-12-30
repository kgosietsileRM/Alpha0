import { test, expect, type Locator, type Page } from '@playwright/test';
import { canvasState, changeNumber, downloadProject, go, inspect, openStudio, pickOption, sceneFile, setChecked, sliderNow } from './studio';
import type { Layer, Point } from '@/model/types';
import type { InkTool } from '@/ink/tools';
import { submitNewProject } from './project-wizard';

openStudio();
test.setTimeout(50000);
const bar = (p: Page) => p.locator('[data-ink-bar]');
const shelf = (p: Page) => p.locator('[data-toolbox]');
const object = (p: Page) => p.locator('[data-ink-inspector]');
const settings = (p: Page) => p.locator('[data-ink-options]');
const pick = (p: Page, t: InkTool) => shelf(p).locator(`[data-v="${t}"]`);
const rows = (p: Page) => p.locator('#layer-list [data-act=select-layer]');
const pixels = async (p: Page) => (await canvasState(p.locator('#preview'))).hash;
const byName = (q: Locator, n: string) => q.getByLabel(n, { exact: true });
const set = async (p: Page, n: string, v: number, root = object(p)) => changeNumber(byName(root, n), v);
const alpha = async (p: Page, x: number, y: number) =>
  p
    .locator('#preview')
    .evaluate(
      (c: HTMLCanvasElement, [u, v]) =>
        c.getContext('2d')!.getImageData(c.width * u, c.height * v, 1, 1).data[3],
      [x, y]
    );
async function blank(p: Page) {
  await p.keyboard.press('Control+n');
  await submitNewProject(p);
  await expect(rows(p)).toHaveCount(0);
}
async function choose(p: Page, t: InkTool) {
  if (!(await shelf(p).isVisible()))
    await p.getByRole('button', { name: 'Drawing tools', exact: true }).click();
  await pick(p, t).click();
  await expect(bar(p)).toHaveAttribute('data-ink-bar', t);
}
async function key(p: Page, name: string, want?: InkTool) {
  await p.keyboard.press(name);
  if (want) await expect(bar(p)).toHaveAttribute('data-ink-bar', want);
}
async function openOptions(p: Page) {
  await bar(p).locator('[data-act=ink-options]').click();
  await expect(settings(p)).toBeVisible();
}
async function done(p: Page) {
  await settings(p).getByText('Done', { exact: true }).click();
  await expect(settings(p)).toHaveCount(0);
}
async function projector(p: Page) {
  const r = (await p.locator('#preview').boundingBox())!;
  return ([x, y]: Point): Point => [r.x + x * r.width, r.y + y * r.height];
}
async function pt(p: Page, ...q: Point) {
  const at = await projector(p);
  await p.mouse.click(...at(q));
}
async function draw(p: Page, points: Point[], steps = 5, abort = false) {
  const at = await projector(p);
  await p.mouse.move(...at(points[0]));
  await p.mouse.down();
  for (const q of points.slice(1)) await p.mouse.move(...at(q), { steps });
  if (abort) await key(p, 'Escape');
  await p.mouse.up();
}
async function restore(p: Page, buffer: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'Vectors.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#toast')).toContainText('Opened');
}
async function layers(p: Page) {
  const { file } = await downloadProject(p);
  return file.project.scenes[file.scene].layers;
}
const ink = (l: Layer) => l.drawings![1].strokes[0];
const art = (l: Layer) => ink(l).art!;
const newest = async (p: Page) => art((await layers(p))[1]);

test('Ink dock: 23 distinct tools, cursor glyphs, shortcut conflicts, rebinding and command search', async ({
  page: p,
}) => {
  await blank(p);
  await p.getByRole('button', { name: 'Drawing tools', exact: true }).click();
  const tiles = shelf(p).locator('[data-act=ink-tool]');
  await expect(tiles).toHaveCount(23);
  expect(new Set(await tiles.evaluateAll((a) => a.map((b) => b.getAttribute('aria-label')))).size).toBe(23);
  await byName(shelf(p), 'Show tool list').click();
  await expect(pick(p, 'insert')).toContainText('Add Anchor Point');
  await byName(shelf(p), 'Show tool grid').click();
  const bindings: [string, InkTool][] = [
    ['p', 'pen'],
    ['n', 'pencil'],
    ['Shift+Backquote', 'curvature'],
    ['Shift+c', 'anchor'],
    ['Shift+=', 'insert'],
    ['Minus', 'remove'],
    ['Backslash', 'line'],
    ['m', 'rectangle'],
    ['l', 'ellipse'],
    ['b', 'paintbrush'],
    ['Shift+b', 'blob'],
    ['Shift+n', 'shaper'],
  ];
  const cursors = new Set<string>();
  for (const [binding, t] of bindings) {
    await key(p, binding, t);
    await expect(pick(p, t)).toHaveAttribute('aria-pressed', 'true');
    const cursor = await p.locator('#paper').evaluate((el) => getComputedStyle(el).cursor);
    expect(cursor).toContain('svg+xml');
    cursors.add(cursor);
  }
  expect(cursors.size).toBe(bindings.length);
  const zoom = p.locator('#timezoom');
  const z0 = await sliderNow(zoom);
  await key(p, 'Equal');
  await expect.poll(async () => sliderNow(zoom)).toBeGreaterThan(z0);
  const z1 = await sliderNow(zoom);
  await key(p, 'Alt+Minus');
  await expect.poll(async () => sliderNow(zoom)).toBeLessThan(z1);
  const sound = p.locator('[data-act=mute] svg').first(),
    initial = await sound.innerHTML();
  await key(p, 'Shift+m');
  expect(await sound.innerHTML()).not.toEqual(initial);
  await key(p, 'Control+k');
  const search = p.locator('#hot-search');
  await search.fill('polar grid tool');
  await search.press('Enter');
  await expect(bar(p)).toHaveAttribute('data-ink-bar', 'polar');
  await p.locator('#topbar [data-act=shortcuts]').click();
  await p.locator('#hot-search').fill('spiral');
  await p.locator('#hot-list button').filter({ hasText: 'Spiral Tool' }).click();
  await key(p, 'Shift+j');
  await key(p, 'Escape');
  await key(p, 'Shift+j', 'spiral');
  await expect(rows(p)).toHaveCount(0);
});

test('Pen: drag tangents, close and reopen, cancel a live edit, adjust a handle and undo one gesture', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'p', 'pen');
  await pt(p, 0.18, 0.64);
  await expect(rows(p)).toHaveCount(0);
  await draw(p, [
    [0.45, 0.24],
    [0.57, 0.23],
  ]);
  await pt(p, 0.81, 0.61);
  await pt(p, 0.18, 0.64);
  await expect(rows(p)).toHaveCount(2);
  await expect(object(p)).toContainText('Closed path');
  const before = (await newest(p)).paths[0];
  expect(before.closed).toBe(true);
  expect(before.knots).toHaveLength(3);
  const k = before.knots[1];
  expect(k.smooth).toBe(true);
  expect(k.o![0]).toBeCloseTo(-k.i![0], 3);
  await object(p).getByText('Open path', { exact: true }).click();
  await key(p, 'Shift+c', 'anchor');
  const pixelsBefore = await pixels(p);
  await draw(
    p,
    [
      [0.45, 0.24],
      [0.39, 0.62],
    ],
    5,
    true
  );
  await expect.poll(() => pixels(p)).toBe(pixelsBefore);
  expect((await newest(p)).paths[0]).toEqual({ ...before, closed: false });
  await draw(p, [
    [0.57, 0.23],
    [0.6, 0.41],
  ]);
  const newK = (await newest(p)).paths[0].knots[1];
  expect(newK.p).toEqual(k.p);
  expect(newK.o![1]).toBeGreaterThan(95);
  const after = await pixels(p);
  expect(after).not.toBe(pixelsBefore);
  await key(p, 'Control+z');
  await expect.poll(() => pixels(p)).toBe(pixelsBefore);
  await key(p, 'Control+Shift+z');
  await expect.poll(() => pixels(p)).toBe(after);
  await pt(p, 0.45, 0.24);
  await expect(object(p)).toContainText('Anchor 2');
  expect((await newest(p)).paths[0].knots[1].o).toBeUndefined();
  await object(p).getByRole('button', { name: 'Smooth', exact: true }).click();
  await set(p, 'Local Y', -90);
  expect((await newest(p)).paths[0].knots[1]).toMatchObject({ smooth: true, p: [expect.any(Number), -90] });
  await choose(p, 'pen');
  await pt(p, 0.1, 0.89);
  await pt(p, 0.54, 0.85);
  await key(p, 'Enter');
  await expect(bar(p).locator('[data-act=ink-finish]')).toHaveCount(0);
  await expect(p.locator('#modal')).toBeHidden();
  await expect(rows(p)).toHaveCount(3);
});

test('Anchors: split a live primitive, preserve its silhouette, reshape, delete, undo, redo and reopen', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'm');
  await draw(p, [
    [0.15, 0.21],
    [0.76, 0.8],
  ]);
  await expect(object(p)).toHaveAttribute('data-ink-inspector', 'rectangle');
  const base = await pixels(p);
  await key(p, 'Shift+=', 'insert');
  await pt(p, 0.47, 0.21);
  await expect(object(p)).toContainText('5 anchors');
  await expect.poll(() => pixels(p)).toBe(base);
  expect((await newest(p)).live).toBeUndefined();
  await key(p, 'Shift+c');
  await draw(p, [
    [0.47, 0.21],
    [0.47, 0.43],
  ]);
  const changed = await pixels(p);
  expect(changed).not.toBe(base);
  await key(p, 'Minus', 'remove');
  await pt(p, 0.47, 0.43);
  await expect(object(p)).toContainText('4 anchors');
  await expect.poll(() => pixels(p)).toBe(base);
  await key(p, 'Control+z');
  await expect.poll(() => pixels(p)).toBe(changed);
  const saved = await downloadProject(p);
  const render = await sceneFile(p, 'png');
  await key(p, 'v');
  expect((await sceneFile(p, 'png')).equals(render)).toBe(true);
  await key(p, 'Control+Shift+z');
  await expect.poll(() => pixels(p)).toBe(base);
  await restore(p, saved.content);
  await expect.poll(() => pixels(p)).toBe(changed);
  expect((await sceneFile(p, 'png')).equals(render)).toBe(true);
});

test('Line, arc, spiral, rectangular and polar grids: aim, change dimensions, and reopen with live settings', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'Backslash', 'line');
  await p.keyboard.down('Shift');
  await draw(p, [
    [0.08, 0.15],
    [0.32, 0.18],
  ]);
  await p.keyboard.up('Shift');
  await choose(p, 'arc');
  await draw(p, [
    [0.44, 0.33],
    [0.68, 0.33],
  ]);
  await set(p, 'Bend %', -26);
  await choose(p, 'spiral');
  await draw(p, [
    [0.81, 0.31],
    [0.84, 0.1],
  ]);
  await set(p, 'Turns', 8.25);
  await set(p, 'Spacing %', 146);
  await setChecked(byName(object(p), 'Clockwise'), false);
  await choose(p, 'grid');
  await openOptions(p);
  await set(p, 'Columns', 11, settings(p));
  await set(p, 'Rows', 5, settings(p));
  await done(p);
  await draw(p, [
    [0.09, 0.42],
    [0.36, 0.9],
  ]);
  await set(p, 'Rows', 8);
  await choose(p, 'polar');
  await draw(p, [
    [0.6, 0.68],
    [0.69, 0.68],
  ]);
  await set(p, 'Rings', 7);
  await set(p, 'Radial dividers', 21);
  const { file, content } = await downloadProject(p);
  const list = file.project.scenes.main.layers.slice(1).map((l) => art(l).live!);
  expect(list).toMatchObject([
    { type: 'polar', rings: 7, spokes: 21 },
    { type: 'grid', cols: 11, rows: 8 },
    { type: 'spiral', spacing: 146, clockwise: false, turns: 8.25 },
    { type: 'arc', bend: -26 },
    { type: 'line', angle: 0 },
  ]);
  expect(list[2].angle).toBeLessThan(-60);
  const image = await pixels(p);
  await restore(p, content);
  await expect.poll(() => pixels(p)).toBe(image);
  await rows(p).filter({ hasText: 'Polar Grid' }).click();
  await inspect(p, 'drawing');
  await expect(byName(object(p), 'Radial dividers')).toHaveValue('21');
  await set(p, 'Rings', 2);
  await expect.poll(() => pixels(p)).not.toBe(image);
});

test('Shapes: square, circle, corner radius, 1,000 sides and tips, plus a configurable flare with a bright center', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'm', 'rectangle');
  await p.keyboard.down('Shift');
  await draw(p, [
    [0.06, 0.11],
    [0.13, 0.39],
  ]);
  await p.keyboard.up('Shift');
  await choose(p, 'rounded');
  await draw(p, [
    [0.06, 0.48],
    [0.23, 0.88],
  ]);
  await set(p, 'Corner radius', 42);
  await key(p, 'l', 'ellipse');
  await p.keyboard.down('Shift');
  await draw(p, [
    [0.26, 0.14],
    [0.35, 0.42],
  ]);
  await p.keyboard.up('Shift');
  await choose(p, 'polygon');
  await draw(p, [
    [0.37, 0.69],
    [0.46, 0.68],
  ]);
  await set(p, 'Sides', 1000);
  await expect(byName(object(p), 'Sides')).toHaveValue('1000');
  await choose(p, 'star');
  await draw(p, [
    [0.56, 0.7],
    [0.56, 0.48],
  ]);
  await set(p, 'Points', 2001);
  await set(p, 'Inner radius %', 59);
  await expect(byName(object(p), 'Points')).toHaveValue('1000');
  await choose(p, 'flare');
  await draw(p, [
    [0.72, 0.28],
    [0.88, 0.72],
  ]);
  await set(p, 'Rays', 34);
  await set(p, 'Halo %', 160);
  await set(p, 'Lens rings', 8);
  expect(await alpha(p, 0.72, 0.28)).toBeGreaterThan(220);
  const all = await layers(p);
  expect(all).toHaveLength(7);
  expect(all.slice(1).every((l) => l.inkPath && l.folder === all[0].id)).toBe(true);
  const shapes = all.slice(1).map((l) => art(l).live!);
  expect(shapes).toMatchObject([
    { type: 'flare', rays: 34, halo: 160, ghosts: 8 },
    { type: 'star', tips: 1000, inner: 59 },
    { type: 'polygon', sides: 1000 },
    { type: 'ellipse' },
    { type: 'rounded', round: 42 },
    { type: 'rectangle' },
  ]);
  for (const i of [3, 5]) expect(shapes[i].width).toBe(shapes[i].height);
  const saved = await downloadProject(p),
    render = await sceneFile(p, 'png');
  await restore(p, saved.content);
  expect((await sceneFile(p, 'png')).equals(render)).toBe(true);
});

test('Curvature and Pencil: auto tangents, a corner, editable freehand paths and localized smoothing', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'Shift+Backquote', 'curvature');
  await pt(p, 0.12, 0.41);
  await pt(p, 0.26, 0.17);
  await p.keyboard.down('Shift');
  await pt(p, 0.37, 0.38);
  await p.keyboard.up('Shift');
  await pt(p, 0.46, 0.33);
  await key(p, 'Enter');
  const first = (await newest(p)).paths[0];
  expect(first.knots).toHaveLength(4);
  expect(first.knots[1].o).toBeDefined();
  expect(first.knots[2].o).toBeUndefined();
  await draw(p, [
    [0.26, 0.17],
    [0.22, 0.3],
  ]);
  expect((await newest(p)).paths[0].knots[1].p).not.toEqual(first.knots[1].p);
  await key(p, 'n', 'pencil');
  await draw(p, [
    [0.08, 0.63],
    [0.25, 0.78],
    [0.41, 0.63],
    [0.62, 0.77],
    [0.75, 0.62],
    [0.91, 0.75],
  ]);
  const a = (await newest(p)).paths[0];
  await choose(p, 'smooth');
  await openOptions(p);
  await set(p, 'Strength', 90, settings(p));
  await done(p);
  await draw(p, [
    [0.21, 0.72],
    [0.32, 0.78],
  ]);
  const b = (await newest(p)).paths[0];
  expect(b.knots[1]).not.toEqual(a.knots[1]);
  expect(b.knots[0]).toEqual(a.knots[0]);
  expect(b.knots.at(-1)).toEqual(a.knots.at(-1));
  await key(p, 'Control+z');
  expect((await newest(p)).paths[0]).toEqual(a);
});

test('Path Eraser and Join cut arbitrary segments and stitch separate layers or pieces into one continuous curve', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'Backslash');
  await draw(p, [
    [0.1, 0.31],
    [0.4, 0.31],
  ]);
  await draw(p, [
    [0.9, 0.69],
    [0.6, 0.69],
  ]);
  await choose(p, 'join');
  await pt(p, 0.4, 0.31);
  await pt(p, 0.6, 0.69);
  await expect(rows(p)).toHaveCount(2);
  const joined = await newest(p);
  expect(joined.paths[0].knots).toHaveLength(4);
  expect(await alpha(p, 0.5, 0.5)).toBeGreaterThan(70);
  await key(p, 'Control+z');
  await expect(rows(p)).toHaveCount(3);
  await key(p, 'Control+Shift+z');
  await expect(rows(p)).toHaveCount(2);
  await choose(p, 'pathEraser');
  await set(p, 'Tool radius', 22, bar(p));
  await draw(p, [
    [0.25, 0.1],
    [0.25, 0.58],
  ]);
  const cut = await newest(p);
  expect(cut.paths).toHaveLength(2);
  expect(await alpha(p, 0.25, 0.31)).toBe(0);
  expect(await alpha(p, 0.15, 0.31)).toBeGreaterThan(70);
  const r = (await p.locator('#preview').boundingBox())!;
  const half = 22 / r.width;
  await choose(p, 'join');
  await draw(p, [
    [0.25 - half, 0.31],
    [0.25 + half, 0.31],
  ]);
  expect((await newest(p)).paths).toHaveLength(1);
  expect(await alpha(p, 0.25, 0.31)).toBeGreaterThan(70);
  await draw(p, [
    [0.1, 0.31],
    [0.9, 0.69],
  ]);
  expect((await newest(p)).paths[0].closed).toBe(true);
});

test('Paintbrush: dedicated brush picker profiles, independent path styles and a separate accumulating pixel journal', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'b', 'paintbrush');
  await openOptions(p);
  await set(p, 'Brush size', 62, settings(p));
  await set(p, 'Opacity', 65, settings(p));
  await byName(settings(p), 'Ink color').fill('#35ffd2');
  await done(p);
  const profiles = ['Taper', 'Round', 'Chisel', 'Bristle'];
  for (const [j, tip] of profiles.entries()) {
    if (j) {
      await openOptions(p);
      await pickOption(byName(settings(p), 'Brush style'), tip);
      await done(p);
    }
    const y = 0.14 + j * 0.2;
    await draw(p, [
      [0.1, y],
      [0.3, y + 0.07],
      [0.54, y],
    ]);
  }
  const marks = (await layers(p)).slice(1).map(ink);
  expect(marks.map((s) => s.art?.profile)).toEqual(profiles.reverse());
  expect(marks.every((s) => s.alpha === 0.65 && s.color === '#35ffd2' && s.w === 62)).toBe(true);
  await pickOption(byName(object(p), 'Brush style'), 'Round');
  await set(p, 'Vector width', 41);
  await byName(object(p), 'Vector color').fill('#ffeabe');
  await openOptions(p);
  await settings(p).getByRole('button', { name: 'Pixel paint' }).click();
  await done(p);
  await draw(p, [
    [0.66, 0.2],
    [0.77, 0.43],
  ]);
  const once = await pixels(p);
  await draw(p, [
    [0.7, 0.52],
    [0.86, 0.73],
  ]);
  const both = await pixels(p);
  expect(once).not.toBe(both);
  const saved = await downloadProject(p),
    all = saved.file.project.scenes.main.layers;
  expect(all).toHaveLength(6);
  expect(all[1].pixelPlane).toBe(true);
  expect(all[1].drawings![1].strokes).toHaveLength(2);
  expect(ink(all[2])).toMatchObject({ w: 41, color: '#ffeabe', art: { profile: 'Round' } });
  await key(p, 'Control+z');
  await expect.poll(() => pixels(p)).toBe(once);
  await restore(p, saved.content);
  await expect.poll(() => pixels(p)).toBe(both);
});

test('Blob Brush: bridge matching filled shapes, protect other colors, punch a hole and undo the union atomically', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'm');
  await draw(p, [
    [0.09, 0.28],
    [0.31, 0.71],
  ]);
  await key(p, 'l');
  await draw(p, [
    [0.47, 0.24],
    [0.68, 0.76],
  ]);
  await expect(rows(p)).toHaveCount(3);
  await key(p, 'Shift+b', 'blob');
  await set(p, 'Brush diameter', 70, bar(p));
  await draw(p, [
    [0.24, 0.48],
    [0.54, 0.48],
  ]);
  await expect(rows(p)).toHaveCount(2);
  const merged = await newest(p);
  expect(merged.kind).toBe('blob');
  expect(merged.paths).toHaveLength(1);
  expect(merged.paths[0].closed).toBe(true);
  expect(await alpha(p, 0.42, 0.48)).toBe(255);
  await key(p, 'Control+z');
  await expect(rows(p)).toHaveCount(3);
  expect(await alpha(p, 0.42, 0.48)).toBe(0);
  await key(p, 'Control+Shift+z');
  await draw(p, [
    [0.8, 0.21],
    [0.89, 0.23],
  ]);
  await byName(bar(p), 'Drawing color').fill('#20adf2');
  await draw(p, [
    [0.48, 0.45],
    [0.8, 0.24],
  ]);
  await expect(rows(p)).toHaveCount(4);
  expect((await newest(p)).fill).toBe('#20adf2');
  await choose(p, 'pathEraser');
  await pt(p, 0.19, 0.52);
  expect(await alpha(p, 0.19, 0.52)).toBe(0);
  const shapes = (await layers(p)).slice(1).map(art);
  expect(shapes.some((a) => a.paths.length === 2 && a.paths.every((q) => q.closed))).toBe(true);
});

test('Selection respects the empty middle of an outlined shape instead of blocking artwork beneath', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'm');
  await draw(p, [
    [0.37, 0.36],
    [0.62, 0.62],
  ]);
  await key(p, 'l');
  await openOptions(p);
  await setChecked(byName(settings(p), 'Fill'), false);
  await done(p);
  await draw(p, [
    [0.15, 0.12],
    [0.85, 0.88],
  ]);
  await expect(object(p)).toHaveAttribute('data-ink-inspector', 'ellipse');
  await key(p, 'v');
  await pt(p, 0.5, 0.5);
  await expect(object(p)).toHaveAttribute('data-ink-inspector', 'rectangle');
  await pt(p, 0.85, 0.5);
  await expect(object(p)).toHaveAttribute('data-ink-inspector', 'ellipse');
});

test('Shaper recognizes a rough box, an oval, a triangle and a line, not the pointer samples', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'Shift+n', 'shaper');
  await draw(p, [
    [0.08, 0.19],
    [0.33, 0.2],
    [0.32, 0.64],
    [0.08, 0.65],
    [0.08, 0.22],
  ]);
  await draw(
    p,
    Array.from({ length: 33 }, (_, j): Point => [
      0.54 + 0.13 * Math.sin(j * 0.2),
      0.38 + 0.19 * Math.cos(j * 0.2),
    ]),
    1
  );
  await draw(p, [
    [0.72, 0.66],
    [0.82, 0.2],
    [0.93, 0.65],
    [0.72, 0.66],
  ]);
  await draw(p, [
    [0.12, 0.86],
    [0.3, 0.85],
    [0.72, 0.89],
  ]);
  const result = (await layers(p)).slice(1).map(art);
  expect(result.map((a) => a.live?.type)).toEqual(['line', 'polygon', 'ellipse', 'rectangle']);
  expect(result.every((a) => a.kind === 'shaper' && a.paths.length === 0)).toBe(true);
  expect(result[1].live?.sides).toBe(3);
});

test('Transforms: draw through a rotated group, hit the rendered path and protect locked artwork', async ({
  page: p,
}) => {
  await blank(p);
  await p.locator('#topbar [data-act=new-layer][data-v=drawing]').click();
  await inspect(p, 'transform');
  await changeNumber(p.locator('#controls [data-num=rot]'), 38);
  await changeNumber(p.locator('#controls [data-num=sx]'), 78);
  await key(p, 'Backslash');
  await draw(p, [
    [0.16, 0.62],
    [0.78, 0.62],
  ]);
  expect(await alpha(p, 0.5, 0.62)).toBeGreaterThan(50);
  const path = await newest(p);
  expect(path.live!.angle).toBeCloseTo(-38, 1);
  await key(p, 'Shift+=');
  await pt(p, 0.48, 0.62);
  expect((await newest(p)).paths[0].knots).toHaveLength(3);
  await key(p, 'Shift+c');
  await draw(p, [
    [0.48, 0.62],
    [0.48, 0.31],
  ]);
  expect(await alpha(p, 0.48, 0.31)).toBeGreaterThan(50);
  expect(await alpha(p, 0.48, 0.62)).toBe(0);
  await p.getByRole('button', { name: 'Lock Draw 01', exact: true }).first().click();
  const before = await pixels(p);
  await choose(p, 'pathEraser');
  await draw(p, [
    [0.48, 0.1],
    [0.48, 0.54],
  ]);
  await expect.poll(() => pixels(p)).toBe(before);
  await key(p, 'p');
  await pt(p, 0.3, 0.2);
  await expect(p.locator('#toast')).toContainText('Unlock');
  await expect(rows(p)).toHaveCount(2);
});

test('Timing: insert positions on an exposed vector cel only; earlier drawing and original keys survive', async ({
  page: p,
}) => {
  await blank(p);
  await go(p, 6);
  await key(p, 'n');
  await draw(p, [
    [0.1, 0.35],
    [0.5, 0.35],
    [0.76, 0.35],
  ]);
  const saved = await pixels(p);
  await go(p, 20);
  await key(p, 'F6');
  await key(p, 'Shift+=');
  await pt(p, 0.4, 0.35);
  await key(p, 'Shift+c');
  await draw(p, [
    [0.4, 0.35],
    [0.4, 0.69],
  ]);
  const moved = await pixels(p);
  expect(moved).not.toBe(saved);
  const l = (await layers(p))[1];
  expect(l.in).toBe(6);
  expect(l.cels?.map((c) => c.f)).toEqual([6, 20]);
  expect(l.drawings![1].strokes[0].art?.paths[0].knots).toHaveLength(2);
  expect(l.drawings![2].strokes[0].art?.paths[0].knots).toHaveLength(3);
  await go(p, 6);
  await expect.poll(() => pixels(p)).toBe(saved);
  await go(p, 20);
  await expect.poll(() => pixels(p)).toBe(moved);
});

test('Pen: continue a line without changing its live recipe until the first edit, and keep its brush tip', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'Backslash');
  await draw(p, [
    [0.13, 0.47],
    [0.39, 0.31],
  ]);
  await pickOption(byName(object(p), 'Brush style'), 'Bristle');
  await set(p, 'Vector width', 39);
  const resume = byName(object(p), 'Continue path with Pen');
  await resume.click();
  await expect(bar(p)).toHaveAttribute('data-ink-bar', 'pen');
  expect((await newest(p)).live?.type).toBe('line');
  await draw(p, [
    [0.66, 0.68],
    [0.73, 0.58],
  ]);
  await key(p, 'Enter');
  const result = await newest(p);
  expect(result.live).toBeUndefined();
  expect(result.profile).toBe('Bristle');
  expect(result.paths[0].knots).toHaveLength(3);
  expect(result.paths[0].knots[2].i).toBeDefined();
  await expect(rows(p)).toHaveCount(2);
  await key(p, 'Control+z');
  expect((await newest(p)).live?.type).toBe('line');
});

test('Legacy shapes and projected vector cards: add and drag anchors on the visible edge', async ({
  page: p,
}) => {
  await blank(p);
  await key(p, 'q');
  await draw(p, [
    [0.13, 0.22],
    [0.45, 0.71],
  ]);
  await key(p, 'Shift+=');
  await pt(p, 0.27, 0.22);
  const converted = (await layers(p))[0];
  expect(converted.type).toBe('vector');
  expect(art(converted).paths[0].knots.length).toBe(5);
  await key(p, 'Control+z');
  expect((await layers(p))[0].type).toBe('shape');
  await key(p, 'Backslash');
  await draw(p, [
    [0.26, 0.55],
    [0.74, 0.55],
  ]);
  await set(p, 'Vector width', 18);
  await inspect(p, 'spatial');
  await p.locator('#controls [data-act=space-card]').click();
  await inspect(p, 'transform3');
  await changeNumber(p.locator('#controls [data-num=ry]'), 25);
  await key(p, 'Shift+=');
  await pt(p, 0.5, 0.55);
  const layer = (await layers(p)).find((l) => l.space?.role === 'Card')!;
  expect(art(layer).paths[0].knots).toHaveLength(3);
  await key(p, 'Shift+c');
  const before = await sceneFile(p, 'png');
  await draw(p, [
    [0.5, 0.55],
    [0.54, 0.75],
  ]);
  expect((await sceneFile(p, 'png')).equals(before)).toBe(false);
  await key(p, 'Control+z');
  expect((await sceneFile(p, 'png')).equals(before)).toBe(true);
});

test('Orbit garden opens as an extra scene with a live star, animates, and survives saving and reopening', async ({
  page: p,
}) => {
  await p.locator('[data-act=brand]').click();
  await p.locator('#popover [data-act=orbit-garden]').click();
  await expect(shelf(p)).toBeVisible();
  await expect(byName(object(p), 'Points')).toHaveValue('4');
  const a = await pixels(p);
  await set(p, 'Points', 7);
  const b = await pixels(p);
  expect(b).not.toBe(a);
  await go(p, 58);
  const c = await pixels(p);
  expect(c).not.toBe(b);
  const { file, content } = await downloadProject(p);
  expect(file.project.scenes.main.name).toBeTruthy();
  expect(file.project.scenes[file.scene].name).toBe('Orbit garden');
  await restore(p, content);
  await expect.poll(() => pixels(p)).toBe(c);
  await go(p, 0);
  await expect.poll(() => pixels(p)).toBe(b);
});

test.describe('Touch drawing', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('opens a narrow tool drawer, taps a path, closes it and edits its fill without overflow', async ({
    page: p,
  }) => {
    await blank(p);
    await p.locator('#canvas-tools [data-v=tools]').tap();
    await expect(pick(p, 'shaper')).toBeInViewport();
    await pick(p, 'pen').tap();
    await expect(shelf(p)).toBeHidden();
    const at = await projector(p);
    for (const q of [
      [0.15, 0.72],
      [0.51, 0.13],
      [0.83, 0.69],
    ] as Point[])
      await p.touchscreen.tap(...at(q));
    await bar(p).locator('[data-act=ink-close]').tap();
    await p.locator('[data-act=dock-panel][data-v=drawing]').tap();
    await expect(object(p)).toContainText('Closed path');
    await setChecked(byName(object(p), 'Fill'), true);
    await byName(object(p), 'Fill color').fill('#00b386');
    await p.locator('#inspector [data-act=dock-close]').tap();
    await p.setViewportSize({ width: 320, height: 632 });
    expect(await alpha(p, 0.5, 0.44)).toBeGreaterThan(200);
    await bar(p).locator('[data-act=ink-shelf]').tap();
    await pick(p, 'star').tap();
    await bar(p).locator('[data-act=ink-options]').tap();
    await expect(settings(p)).toBeInViewport();
    for (const s of ['#app', '#popover', '#viewbar'])
      expect(await p.locator(s).evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2);
  });
});
