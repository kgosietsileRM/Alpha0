import { expect, test, type Page, type Locator } from '@playwright/test';
import type { NodeGraph } from '@/nodes/types';
import {
  openStudio,
  addNode,
  canvasState,
  card,
  changeNumber,
  connectSockets,
  downloadProject,
  graphMenu,
  go,
  newGraph,
  preset,
  saveFile,
  sceneFile,
  socket,
  pickSettingValue,
} from './studio';

openStudio();
const setting = (el: Locator, name: string) => el.locator(`[data-setting="${name}"]`);
const tab = (el: Locator, name: string) => el.getByRole('tab', { name, exact: true });
async function color(el: Locator, name: string, value: string) {
  const hex = el.locator(`[data-hex="${name}"]`);
  await hex.fill(value);
  await hex.press('Enter');
}
async function reopen(page: Page, buffer: Buffer) {
  await page
    .locator('#fileInput')
    .setInputFiles({ name: 'geometry.kinetic.json', mimeType: 'application/json', buffer });
  await expect(page.locator('#timeline')).toHaveAttribute('data-mode', 'timeline');
  await page.keyboard.press('6');
  await expect(page.locator('#node-canvas')).toBeVisible();
}
// Put only the graph on a small transparent stage. Exercise the project loader,
// then read real exported PNG pixels rather than a canvas composited by the UI.
async function isolated(page: Page, graph: NodeGraph = { version: 1, nodes: [], links: [] }) {
  await newGraph(page);
  const { file } = await downloadProject(page);
  const scene = file.project.scenes.main;
  const group = scene.layers.find((l) => l.nodeGraph)!;
  scene.w = 320;
  scene.h = 240;
  group.props.x.v = 160;
  group.props.y.v = 120;
  group.nodeGraph = graph;
  scene.layers = [group];
  file.project.media = [];
  await reopen(page, Buffer.from(JSON.stringify(file)));
}
async function pixels(page: Page, coords: number[][]) {
  const png = await sceneFile(page, 'png');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 240]);
  return page.evaluate(
    async ({ base64, coords }) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + base64;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return coords.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data));
    },
    { base64: png.toString('base64'), coords }
  );
}
function rgba(actual: number[], target: number[]) {
  for (const [i, channel] of target.entries())
    expect(Math.abs(actual[i] - channel), `${actual} vs ${target}`).toBeLessThanOrEqual(3);
}

test('geometry: restores As is exactly, preserves live wires across tabs and saves both output colors', async ({
  page,
}) => {
  await newGraph(page);
  await preset(page, 'Styled geometry');
  const props = card(page, 'geometryProperties'),
    out = card(page, 'geometryOut');
  const style = setting(out, 'style'),
    preview = page.locator('#preview');
  await expect(style).toHaveValue('As is');
  await expect(out.locator('[data-color-field]')).toHaveCount(0);
  await expect(out.locator('[data-source-paint]')).toContainText('10 px');
  await expect(props.locator('[data-result=geometry] small')).toHaveText('84 pts');
  const base = await canvasState(preview),
    first = await sceneFile(page, 'png');
  await pickSettingValue(style, 'Fill & stroke');
  await expect(out.locator('[data-color-field]')).toHaveCount(2);
  await expect(setting(out, 'width')).toHaveValue('2');
  await color(out, 'color', '#11F');
  await color(out, 'stroke', 'fe8765');
  await expect(setting(out, 'color')).toContainText('#1111FF');
  await expect(setting(out, 'stroke')).toContainText('#FE8765');
  await changeNumber(setting(out, 'width'), 13);
  await changeNumber(setting(out, 'fillOpacity'), 70);
  await changeNumber(setting(out, 'strokeOpacity'), 45);
  await changeNumber(setting(out, 'opacity'), 85);
  await connectSockets(page, 'time', 'frame', 'geometryOut', 'strokeOpacity');
  const overridden = await canvasState(preview);
  expect(overridden).not.toEqual(base);
  await tab(out, 'Details').click();
  await expect(tab(out, 'Quick').locator('i')).toHaveCount(1);
  await expect(page.locator('[data-parked]')).toHaveCount(0);
  expect(await canvasState(preview)).toEqual(overridden);
  await pickSettingValue(setting(out, 'join'), 'Miter');
  await changeNumber(setting(out, 'miter'), 5);
  await changeNumber(setting(out, 'dash'), 16);
  await changeNumber(setting(out, 'gap'), 7);
  await changeNumber(setting(out, 'dashOffset'), -3);
  const dashed = await canvasState(preview);
  expect(dashed).not.toEqual(overridden);
  await pickSettingValue(style, 'As is');
  await expect(page.locator('[data-parked]')).toHaveCount(1);
  expect(await canvasState(preview)).toEqual(base);
  expect((await sceneFile(page, 'png')).equals(first)).toBe(true);
  const { content } = await downloadProject(page);
  await reopen(page, content);
  await expect(style).toHaveValue('As is');
  await expect(page.locator('[data-parked]')).toHaveCount(1);
  await pickSettingValue(style, 'Fill & stroke');
  await expect(setting(out, 'color')).toContainText('#1111FF');
  await expect(setting(out, 'stroke')).toContainText('#FE8765');
  await expect(socket(page, 'geometryOut', 'in', 'strokeOpacity')).toHaveAttribute('data-wired', 'true');
  expect(await canvasState(preview)).toEqual(dashed);
  await socket(page, 'geometryOut', 'in', 'strokeOpacity').click();
  await expect(setting(out, 'strokeOpacity')).toHaveValue('45');
  await page.keyboard.press('Control+z');
  await expect(socket(page, 'geometryOut', 'in', 'strokeOpacity')).toHaveAttribute('data-wired', 'true');
  await pickSettingValue(style, 'As is');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#timecode')).toHaveText('00:00:02:01');
  expect(await canvasState(preview)).not.toEqual(base);
});

test('geometry: builds an editable shape and verifies fill, stroke, order, alpha and dash pixels in PNGs', async ({
  page,
}) => {
  await isolated(page);
  await addNode(page, 'Rectangle', 'rectangle');
  await addNode(page, 'Geometry Properties', 'geometryProperties');
  await addNode(page, 'Geometry Output', 'geometryOut');
  await page.keyboard.press('f');
  await connectSockets(page, 'rectangle', 'geometry', 'geometryProperties', 'geometry');
  await connectSockets(page, 'geometryProperties', 'geometry', 'geometryOut', 'geometry');
  const props = card(page, 'geometryProperties');
  await expect(setting(props, 'width')).toHaveValue('2');
  await color(props, 'color', '#ff0000');
  await color(props, 'stroke', '#0000ff');
  for (const [key, value] of Object.entries({ width: 20, fillOpacity: 50, strokeOpacity: 50, opacity: 50 }))
    await changeNumber(setting(props, key), value);
  const [fill, stroke, edge, empty] = await pixels(page, [
    [160, 120],
    [285, 120],
    [275, 120],
    [293, 120],
  ]);
  rgba(fill, [255, 0, 0, 64]);
  rgba(stroke, [0, 0, 255, 64]);
  rgba(edge, [85, 0, 170, 96]);
  rgba(empty, [0, 0, 0, 0]);
  await tab(props, 'Details').click();
  await pickSettingValue(setting(props, 'order'), 'Stroke first');
  rgba((await pixels(page, [[275, 120]]))[0], [170, 0, 85, 96]);
  await pickSettingValue(setting(props, 'cap'), 'Butt');
  await changeNumber(setting(props, 'dash'), 24);
  await changeNumber(setting(props, 'gap'), 24);
  const [mark, gap] = await pixels(page, [
    [48, 55],
    [76, 55],
  ]);
  rgba(mark, [0, 0, 255, 64]);
  rgba(gap, [0, 0, 0, 0]);
  await changeNumber(setting(props, 'dashOffset'), 24);
  const [newGap, newMark] = await pixels(page, [
    [48, 55],
    [76, 55],
  ]);
  rgba(newGap, gap);
  rgba(newMark, mark);
  await tab(props, 'Quick').click();
  await changeNumber(setting(props, 'width'), 0);
  rgba((await pixels(page, [[48, 55]]))[0], [0, 0, 0, 0]);
  await changeNumber(setting(props, 'fillOpacity'), 0);
  expect((await canvasState(page.locator('#preview'))).visible).toBe(0);
  await changeNumber(setting(props, 'fillOpacity'), 50);
  await tab(props, 'Transform').click();
  await changeNumber(setting(props, 'sizeX'), 80);
  await changeNumber(setting(props, 'x'), 60);
  const [left, right] = await pixels(page, [
    [160, 120],
    [220, 120],
  ]);
  rgba(left, [0, 0, 0, 0]);
  rgba(right, [255, 0, 0, 64]);
  await tab(props, 'Path').click();
  await changeNumber(setting(props, 'round'), 14);
  await changeNumber(setting(props, 'resample'), 32);
  await expect(props.locator('[data-result=geometry] small')).toHaveText('32 pts');
  await changeNumber(setting(props, 'end'), 60);
  expect((await canvasState(page.locator('#preview'))).visible).toBe(0);
  await page.keyboard.press('Control+z');
  expect((await canvasState(page.locator('#preview'))).visible).toBeGreaterThan(0);
});

test('geometry: joined paths keep independent colors and group alpha, and support compound fill rules', async ({
  page,
}) => {
  await isolated(page, {
    version: 1,
    nodes: [
      { id: 'a', kind: 'rectangle', x: 0, y: 0, values: { width: 220, height: 160 } },
      { id: 'b', kind: 'rectangle', x: 0, y: 350, values: { width: 120, height: 80 } },
      {
        id: 'a1',
        kind: 'geometryProperties',
        x: 270,
        y: 0,
        values: { style: 'Fill & stroke', color: '#ff0000', stroke: '#0000ff', width: 20, opacity: 50 },
      },
      {
        id: 'b1',
        kind: 'geometryProperties',
        x: 270,
        y: 350,
        values: { style: 'Fill', color: '#00ff00', opacity: 50 },
      },
      { id: 'join', kind: 'join', x: 540, y: 160, values: {} },
      { id: 'out', kind: 'geometryOut', x: 810, y: 150, values: { style: 'As is', stroke: '#c0ffee' } },
    ],
    links: [
      { from: 'a', output: 'geometry', to: 'a1', input: 'geometry' },
      { from: 'b', output: 'geometry', to: 'b1', input: 'geometry' },
      { from: 'a1', output: 'geometry', to: 'join', input: 'a' },
      { from: 'b1', output: 'geometry', to: 'join', input: 'b' },
      { from: 'join', output: 'geometry', to: 'out', input: 'geometry' },
    ],
  });
  const out = card(page, 'geometryOut');
  await expect(out.locator('[data-source-paint]')).toContainText('Mixed styles');
  const [inside, edge, outside, center] = await pixels(page, [
    [70, 120],
    [56, 120],
    [46, 120],
    [160, 120],
  ]);
  rgba(inside, [255, 0, 0, 128]);
  rgba(edge, [0, 0, 255, 128]);
  rgba(outside, edge);
  rgba(center, [85, 170, 0, 192]);
  await pickSettingValue(setting(out, 'style'), 'Fill');
  await tab(out, 'Details').click();
  await pickSettingValue(setting(out, 'rule'), 'Even-odd');
  rgba((await pixels(page, [[160, 120]]))[0], [0, 0, 0, 0]);
  await pickSettingValue(setting(out, 'rule'), 'Nonzero');
  expect((await pixels(page, [[160, 120]]))[0][3]).toBe(255);
  const inner = page.locator('[data-node=b1]');
  await tab(inner, 'Path').click();
  await pickSettingValue(setting(inner, 'direction'), 'Reverse');
  rgba((await pixels(page, [[160, 120]]))[0], [0, 0, 0, 0]);
  await pickSettingValue(setting(out, 'style'), 'As is');
  rgba((await pixels(page, [[160, 120]]))[0], center);
});

test('geometry: opens v1 single-swatch projects and presets and keeps the old animated color wire', async ({
  page,
}) => {
  const graph: NodeGraph = {
    version: 1,
    nodes: [
      { id: 'r', kind: 'rectangle', x: 0, y: 0, values: { width: 180, height: 100 } },
      { id: 'c', kind: 'combine', x: 0, y: 175, values: { r: 0, g: 0, b: 0 } },
      {
        id: 'o',
        kind: 'geometryOut',
        x: 300,
        y: 0,
        values: { style: 'Fill & stroke', color: '#d98c56', width: 12, opacity: 75 },
      },
      { id: 'clock', kind: 'time', x: -270, y: 155, values: {} },
    ],
    links: [
      { from: 'clock', output: 'frame', to: 'c', input: 'g' },
      { from: 'r', output: 'geometry', to: 'o', input: 'geometry' },
      { from: 'c', output: 'color', to: 'o', input: 'color' },
    ],
  };
  await isolated(page, graph);
  await expect(page.locator('[data-wire]')).toHaveCount(4);
  const [middle, edge] = await pixels(page, [
    [160, 120],
    [253, 120],
  ]);
  rgba(middle, [0, 48, 0, 191]);
  rgba(edge, middle);
  await go(page, 96);
  const [brighter, outer] = await pixels(page, [
    [160, 120],
    [253, 120],
  ]);
  rgba(brighter, [0, 96, 0, 191]);
  rgba(outer, brighter);
  graph.nodes[2].values.style = 'Stroke';
  await graphMenu(page, 'Import node graph');
  await page.locator('[aria-label="Load graph file"]').setInputFiles({
    name: 'old.nodes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ kineticNodes: 1, graph })),
  });
  await page.locator('#modal [type=submit]').click();
  await expect(setting(card(page, 'geometryOut'), 'style')).toHaveAttribute('data-value', 'Stroke');
  await expect(socket(page, 'geometryOut', 'in', 'stroke')).toHaveAttribute('data-wired', 'true');
  const [clear, ring] = await pixels(page, [
    [160, 120],
    [253, 120],
  ]);
  rgba(clear, [0, 0, 0, 0]);
  rgba(ring, brighter);
  const preset = await saveFile(page, () => graphMenu(page, 'Export node graph'));
  expect(JSON.parse(preset.buffer.toString()).graph.nodes[2].values).toMatchObject({
    width: 12,
    opacity: 75,
    stroke: '#d98c56',
  });
});

test('geometry: keeps every control reachable on a short phone while the stage remains visible', async ({
  page,
}) => {
  await newGraph(page);
  await preset(page, 'Styled geometry');
  await page.setViewportSize({ width: 320, height: 595 });
  await page.locator('[aria-label="Fit all nodes"]').click();
  await page.getByRole('button', { name: 'Zoom to Geometry Properties' }).click();
  const props = card(page, 'geometryProperties');
  const lower = page.getByRole('button', { name: 'Show lower controls' }),
    upper = page.getByRole('button', { name: 'Show upper controls' });
  await lower.click();
  await expect(setting(props, 'width')).toBeInViewport({ ratio: 0.95 });
  await changeNumber(setting(props, 'width'), 18);
  await upper.click();
  await tab(props, 'Transform').click();
  await lower.click();
  await lower.click();
  await expect(setting(props, 'pivotY')).toBeInViewport({ ratio: 0.95 });
  await changeNumber(setting(props, 'pivotY'), 80);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(props).toBeInViewport({ ratio: 0.99 });
  await expect(setting(props, 'pivotY')).toHaveValue('80');
  await tab(props, 'Quick').click();
  await expect(setting(props, 'width')).toHaveValue('18');
  await expect(page.locator('#stage')).toBeVisible();
});
