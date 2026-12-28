import { expect, test, type Locator, type Page } from '@playwright/test';
import { openStudio, newGraph, changeNumber, addNode, card, socket, connectSockets, canvasState, sceneFile, saveFile, graphMenu, preset, downloadProject, drag, go, pickSettingValue, pickOption, comboValue } from './studio';
import type { GraphNode, NodeGraph, Wire } from '@/nodes/types';

openStudio();
const setting = (el: Locator, key: string) => el.locator(`[data-setting="${key}"]`);
const inspector = (p: Page) => p.locator('#node-properties');
const screen = (p: Page) => inspector(p).locator('canvas[data-drawing-preview]');
async function reopen(p: Page, buffer: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'drawing-nodes.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#timeline')).toHaveAttribute('data-mode', 'timeline');
  await p.keyboard.press('6');
  await expect(p.locator('#node-canvas')).toBeVisible();
}
async function empty(p: Page, nodes: GraphNode[] = [], links: Wire[] = [], alpha = 100) {
  await newGraph(p);
  const { file } = await downloadProject(p);
  const sc = file.project.scenes.main,
    group = sc.layers.find((l) => l.nodeGraph)!;
  sc.w = 480;
  sc.h = 360;
  group.props.x.v = 240;
  group.props.y.v = 180;
  group.props.opacity = { v: alpha, keys: [] };
  group.nodeGraph = { version: 1, nodes, links };
  sc.layers = [group];
  file.project.media = [];
  await reopen(p, Buffer.from(JSON.stringify(file)));
}
const choose = (p: Page, kind: string) => card(p, kind).locator('header strong').click();
async function pixels(p: Page, coords: number[][]) {
  const png = await sceneFile(p, 'png');
  return p.evaluate(
    async ({ coords, data }) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const c = document.createElement('canvas');
      c.width = image.width;
      c.height = image.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return coords.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data));
    },
    { coords, data: png.toString('base64') }
  );
}
const node = (
  id: string,
  kind: GraphNode['kind'],
  x = 0,
  y = 0,
  values: GraphNode['values'] = {}
): GraphNode => ({ id, kind, x, y, values });
const wire = (from: string, output: string, to: string, input: string): Wire => ({ from, output, to, input });
function savedGraph(g: NodeGraph | undefined) {
  if (!g) throw Error('Graph lost');
  return g;
}

test('Drawing nodes: all 130 individual tools are searchable, with one identity for shared tools', async ({
  page: p,
}) => {
  test.setTimeout(60000);
  await newGraph(p);
  await p.keyboard.press('Tab');
  await p.keyboard.press('Shift+a');
  const menu = p.locator('#popover'),
    search = menu.locator('[type=search]'),
    items = menu.locator('[data-family][data-kind^=draw]');
  await menu.getByRole('button', { name: 'Drawing', exact: true }).click();
  await expect(items).toHaveCount(130);
  const ids = await items.evaluateAll((els) =>
    els.map((el) => [el.getAttribute('data-kind')!, el.getAttribute('aria-label')!])
  );
  expect(new Set(ids.map((a) => a[0])).size).toBe(130);
  expect(new Set(ids.map((a) => a[1])).size).toBe(130);
  await menu.getByRole('button', { name: /^Vector/ }).click();
  await expect(items).toHaveCount(95);
  await menu.getByRole('button', { name: /^Pixel/ }).click();
  await expect(items).toHaveCount(63);
  await pickOption(menu.locator('[role="combobox"]'), 'Retouching');
  await expect(items).toHaveCount(5);
  for (const [kind, title] of ids) {
    await search.fill(title);
    await expect(menu.locator('[data-kind]').first(), title).toHaveAttribute('data-kind', kind);
  }
  await search.fill('Freeform Pen');
  await expect(menu.locator('[data-kind=drawPencil]')).toHaveCount(1);
  await search.fill('Ruler');
  await expect(menu.locator('[data-kind=drawMeasure]')).toHaveCount(1);
  await search.fill('Rectangle');
  await expect(menu.locator('[data-kind=drawRectangle]')).toHaveCount(1);
  await expect(menu.locator('[data-kind=rectangle]')).toHaveCount(1);
  await search.fill('Rectangle Tool');
  await search.press('Enter');
  await expect(card(p, 'drawRectangle')).toBeVisible();
  await expect(p.locator('#node-canvas [data-node-kind^=draw]')).toHaveCount(1);
});

test('Drawing nodes: edit in preview, undo, save and reopen without routing any pixels until explicitly connected', async ({
  page: p,
}) => {
  await empty(p);
  const blank = await sceneFile(p, 'png');
  await addNode(p, 'Star Tool', 'drawStar');
  const star = card(p, 'drawStar'),
    ins = inspector(p);
  await expect.poll(async () => (await canvasState(screen(p))).visible).toBeGreaterThan(3000);
  const initial = await canvasState(screen(p));
  await changeNumber(setting(ins, 'tips'), 7);
  await expect(star.locator('[data-result=geometry] small')).toHaveText('14 pts');
  expect((await canvasState(screen(p))).hash).not.toBe(initial.hash);
  await p.keyboard.press('Control+z');
  await expect(setting(ins, 'tips')).toHaveValue('5');
  await p.keyboard.press('Control+y');
  await expect(setting(ins, 'tips')).toHaveValue('7');
  await ins.getByRole('button', { name: 'Expand drawing preview' }).click();
  await expect(ins.locator('dialog')).toBeVisible();
  await drag(p, ins.locator('[data-grip=Position]'), 80, 6);
  await ins.getByRole('button', { name: 'Close expanded drawing' }).click();
  await expect(ins.locator('dialog')).toHaveCount(0);
  expect(+(await setting(ins, 'x').inputValue())).toBeGreaterThan(12);
  const hex = ins.locator('[data-hex=color]');
  await hex.fill('#18bcfa');
  await hex.press('Enter');
  expect(await sceneFile(p, 'png')).toEqual(blank);
  const { content, file } = await downloadProject(p),
    sc = file.project.scenes.main;
  expect(sc.layers).toHaveLength(1);
  const graph = savedGraph(sc.layers[0].nodeGraph);
  expect(graph.nodes.map((n) => n.kind)).toEqual(['drawStar']);
  expect(graph.links).toEqual([]);
  await reopen(p, content);
  expect(await sceneFile(p, 'png')).toEqual(blank);
  await choose(p, 'drawStar');
  await pickOption(ins.locator('[aria-label="Preview socket"]'), 'geometry');
  await ins.getByRole('button', { name: 'Connect Geometry Output' }).click();
  await expect(socket(p, 'geometryOut', 'in', 'geometry')).toHaveAttribute('data-wired', 'true');
  const final = await sceneFile(p, 'png');
  expect(final).not.toEqual(blank);
  await socket(p, 'geometryOut', 'in', 'geometry').click();
  expect(await sceneFile(p, 'png')).toEqual(blank);
  await p.keyboard.press('Control+z');
  expect(await sceneFile(p, 'png')).toEqual(final);
});

test('Drawing nodes: cable from a time source drives a property on a hidden tab and the finished image animates', async ({
  page: p,
}) => {
  await empty(p);
  await p.keyboard.press('Tab');
  await addNode(p, 'Rectangle Tool', 'drawRectangle');
  const a = card(p, 'drawRectangle');
  await changeNumber(setting(a, 'width'), 95);
  await changeNumber(setting(a, 'height'), 82);
  await addNode(p, 'Scene Time', 'time');
  await a.getByRole('tab', { name: 'Transform' }).click();
  await connectSockets(p, 'time', 'frame', 'drawRectangle', 'x');
  await a.getByRole('tab', { name: 'Paint' }).click();
  await expect(a.getByRole('tab', { name: 'Transform' }).locator('i')).toHaveCount(1);
  await choose(p, 'drawRectangle');
  await expect(inspector(p).locator('[data-node-input=x] small')).toHaveText('48');
  await inspector(p).locator('[data-drawing-route=image]').click();
  await expect(socket(p, 'imageOut', 'in', 'image')).toHaveAttribute('data-wired', 'true');
  await p.keyboard.press('Tab');
  await go(p, 8);
  const coords = [
    [248, 180],
    [348, 180],
  ];
  expect(await pixels(p, coords)).toEqual([
    [255, 128, 83, 255],
    [0, 0, 0, 0],
  ]);
  await go(p, 108);
  expect(await pixels(p, coords)).toEqual([
    [0, 0, 0, 0],
    [255, 128, 83, 255],
  ]);
  const saved = await downloadProject(p);
  await reopen(p, saved.content);
  expect(await pixels(p, coords)).toEqual([
    [0, 0, 0, 0],
    [255, 128, 83, 255],
  ]);
});

test('Drawing nodes: brush, mask, eraser and sampler share the source without changing its alpha or opacity twice', async ({
  page: p,
}) => {
  const nodes = [
    node('src', 'drawPxBrush', 0, 0, {
      color: '#21cc87',
      size: 120,
      hard: 100,
      x: -180,
      y: 0,
      endX: 180,
      endY: 0,
    }),
    node('oval', 'drawOvalSelect', 0, 410, { width: 104, height: 120 }),
    node('erase', 'drawEraser', 296, 0, { size: 96, hard: 100, x: 0, y: -180, endX: 0, endY: 180 }),
    node('test', 'drawSample', 600, 390),
    node('final', 'imageOut', 600, 0),
  ];
  await empty(
    p,
    nodes,
    [
      wire('src', 'image', 'erase', 'image'),
      wire('oval', 'mask', 'erase', 'mask'),
      wire('src', 'image', 'test', 'image'),
      wire('erase', 'image', 'final', 'image'),
    ],
    50
  );
  await p.keyboard.press('Tab');
  await p.keyboard.press('f');
  await expect(card(p, 'drawSample').locator('[data-result=color] small')).toHaveText('#21cc87');
  await expect(card(p, 'drawSample').locator('[data-result=alpha] small')).toHaveText('100');
  const values = await pixels(p, [
    [240, 180],
    [150, 180],
    [240, 60],
  ]);
  expect(values[0][3]).toBe(0);
  expect(values[1][3]).toBeGreaterThanOrEqual(127);
  expect(values[1][3]).toBeLessThanOrEqual(128);
  expect(values[2][3]).toBe(0);
  const saved = await downloadProject(p);
  await socket(p, 'drawEraser', 'in', 'image').click();
  await expect(card(p, 'drawSample').locator('[data-result=alpha] small')).toHaveText('100');
  await reopen(p, saved.content);
  expect(
    await pixels(p, [
      [240, 180],
      [150, 180],
      [240, 60],
    ])
  ).toEqual(values);
});

test('Drawing nodes: gradient geometry, type mask and a second image pass have distinct exported pixels', async ({
  page: p,
}) => {
  const nodes = [
    node('src', 'drawEllipse', 0, 0, { width: 400, height: 300 }),
    node('fill', 'drawGradient', 300, 0, {
      x: -150,
      y: 0,
      endX: 150,
      endY: 0,
      color: '#ff0000',
      secondary: '#0000ff',
    }),
    node('label', 'drawTextMask', 600, 0, { text: 'I', size: 130 }),
    node('out', 'imageOut', 900, 0),
  ];
  const links = [
    wire('src', 'geometry', 'fill', 'geometry'),
    wire('fill', 'image', 'label', 'image'),
    wire('label', 'image', 'out', 'image'),
  ];
  await empty(p, nodes, links);
  await p.keyboard.press('Tab');
  await p.keyboard.press('f');
  const masked = await pixels(p, [
    [240, 180],
    [102, 180],
    [375, 180],
  ]);
  expect(masked[0][3]).toBe(255);
  expect(masked[1][3]).toBe(0);
  expect(masked[2][3]).toBe(0);
  await socket(p, 'imageOut', 'in', 'image').click();
  await connectSockets(p, 'drawGradient', 'image', 'imageOut', 'image');
  const gradient = await pixels(p, [
    [240, 180],
    [102, 180],
    [375, 180],
    [1, 1],
  ]);
  expect(gradient[0]).toEqual(masked[0]);
  expect(gradient[1][0]).toBeGreaterThan(238);
  expect(gradient[2][2]).toBeGreaterThan(235);
  expect(gradient[3][3]).toBe(0);
});

test('Drawing nodes: sketch coordinates in an expanded pencil, edit text sockets and cancel a handle drag', async ({
  page: p,
}) => {
  await empty(p);
  await p.keyboard.press('Tab');
  await addNode(p, 'Pencil Tool', 'drawPencil');
  const ins = inspector(p),
    points = setting(ins, 'points');
  const original = await points.inputValue();
  await ins.locator('[aria-label="Expand drawing preview"]').click();
  await ins.locator('dialog [aria-label="Sketch path in preview"]').click();
  const stage = await ins.locator('dialog [data-drawing-stage]').boundingBox();
  if (!stage) throw Error('no preview');
  const x = stage.x + stage.width / 2,
    y = stage.y + stage.height / 2;
  await p.mouse.move(x - 100, y + 75);
  await p.mouse.down();
  await p.mouse.move(x - 50, y - 64, { steps: 4 });
  await p.mouse.move(x + 156, y + 73, { steps: 6 });
  await p.mouse.up();
  await expect(ins.locator('[data-grip="Point 2"]')).toBeVisible();
  await p.keyboard.press('Escape');
  await expect(ins.locator('dialog')).toHaveCount(0);
  const edited = await points.inputValue();
  expect(edited).not.toBe(original);
  await p.keyboard.press('Control+z');
  await expect(points).toHaveValue(original);
  await points.fill('-100,-68 -50,90 50,-90 100,68');
  await points.press('Enter');
  await expect(setting(card(p, 'drawPencil'), 'points')).toHaveValue('-100,-68 -50,90 50,-90 100,68');
  const grip = ins.locator('[data-grip="Point 1"]');
  await grip.hover();
  await p.mouse.down();
  const spot = (await grip.boundingBox())!;
  await p.mouse.move(spot.x + 32, spot.y + 46, { steps: 3 });
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await expect(points).toHaveValue('-100,-68 -50,90 50,-90 100,68');
  await addNode(p, 'Note Tool', 'drawNote');
  await setting(ins, 'text').fill('Testing 1 2 3');
  await setting(ins, 'text').press('Enter');
  await addNode(p, 'Touch Type Tool', 'drawTouchText');
  await p.keyboard.press('f');
  await connectSockets(p, 'drawNote', 'text', 'drawTouchText', 'text');
  await expect(card(p, 'drawTouchText').locator('[data-result=text] small')).toHaveText('Testing 1 2 3');
});

test('Drawing nodes: compact cards open properties on a phone and an explicit output returns to the graph', async ({
  page: p,
}) => {
  await newGraph(p);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.keyboard.press('Tab');
  await addNode(p, 'Flare Tool', 'drawFlare');
  const flare = card(p, 'drawFlare');
  if (await flare.evaluate((n) => n.tagName === 'BUTTON')) await flare.click();
  await flare.locator('[aria-label="Inspect Flare drawing"]').click();
  await expect(inspector(p)).toBeVisible();
  expect((await canvasState(screen(p))).visible).toBeGreaterThan(30);
  await changeNumber(setting(inspector(p), 'rays'), 52);
  await inspector(p).locator('[data-drawing-route=image]').click();
  await expect(inspector(p)).toBeHidden();
  await expect(card(p, 'imageOut')).toBeAttached();
  const saved = await downloadProject(p),
    graph = savedGraph(saved.file.project.scenes.main.layers.find((l) => l.nodeGraph)?.nodeGraph);
  const item = graph.nodes.find((n) => n.kind === 'drawFlare')!;
  expect(item.values.rays).toBe(52);
  expect(graph.links.some((w) => w.from === item.id && w.output === 'image')).toBe(true);
});

test('Drawing nodes: transformed member is replaced once, bypassed and preserved by graph-only export/import', async ({
  page: p,
}) => {
  await newGraph(p, 'r');
  const { file } = await downloadProject(p);
  const sc = file.project.scenes.main,
    layer = sc.layers.find((l) => l.id === 'r')!,
    group = sc.layers.find((l) => l.nodeGraph)!;
  sc.w = 480;
  sc.h = 360;
  sc.layers = [group, layer];
  group.props = {
    x: { v: 290, keys: [] },
    y: { v: 180, keys: [] },
    rot: { v: 90, keys: [] },
    opacity: { v: 50, keys: [] },
  };
  layer.props = { x: { v: 240, keys: [] }, y: { v: 180, keys: [] } };
  layer.src = 'tile';
  layer.name = 'Tile';
  file.project.media = [{ id: layer.src, name: 'Tile', type: 'image', w: 100, h: 50 }];
  file.files.tile = await p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 100;
    c.height = 50;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#00ffff';
    ctx.fillRect(0, 0, 100, 50);
    return c.toDataURL();
  });
  const nodes = [
    node('source', 'ref', 0, 0, { layer: 'r', key: '' }),
    node('pan', 'drawHand', 300, 0, { dx: 90, dy: 0 }),
    node('out', 'imageOut', 600, 0, { route: 'Replace sources', blend: 'Normal' }),
  ];
  const links = [wire('source', 'image', 'pan', 'image'), wire('pan', 'image', 'out', 'image')];
  group.nodeGraph = { version: 1, nodes, links };
  await reopen(p, Buffer.from(JSON.stringify(file)));
  await p.keyboard.press('Tab');
  await p.keyboard.press('f');
  const coords = [
    [290, 180],
    [290, 270],
    [380, 180],
    [325, 270],
  ];
  const a = await pixels(p, coords);
  expect(a[0][3]).toBe(0);
  expect(a[1].slice(0, 3)).toEqual([0, 255, 255]);
  expect(a[1][3]).toBeGreaterThanOrEqual(127);
  expect(a[1][3]).toBeLessThanOrEqual(128);
  expect(a[2][3] + a[3][3]).toBe(0);
  const saved = await saveFile(p, () => graphMenu(p, 'Export node graph'));
  expect(JSON.parse(saved.buffer.toString()).graph.nodes[1].values.dx).toBe(90);
  await pickSettingValue(setting(card(p, 'imageOut'), 'route'), 'Add to scene');
  const both = await pixels(p, coords);
  expect(both[0]).toEqual(a[1]);
  expect(both[1]).toEqual(a[1]);
  await p.getByLabel('Bypass graph').click();
  const source = await pixels(p, coords);
  expect(source[0]).toEqual(a[1]);
  expect(source[1][3]).toBe(0);
  await graphMenu(p, 'Import node graph');
  await p
    .getByLabel('Load graph file')
    .setInputFiles({ name: saved.name, mimeType: 'application/json', buffer: saved.buffer });
  await p.locator('#modal [type=submit]').click();
  await expect(setting(card(p, 'imageOut'), 'route')).toHaveAttribute('data-value', 'Replace sources');
  await expect(setting(card(p, 'ref'), 'layer')).toHaveAttribute('data-value', 'r');
  expect(await pixels(p, coords)).toEqual(a);
});

test('Drawing nodes: a shared gradient is clipped to both its mask and its geometry before composition', async ({
  page: p,
}) => {
  const nodes = [
    node('paper', 'drawBucket', 0, 0, { color: '#00ff00' }),
    node('oval', 'drawOvalSelect', 0, 400, { width: 120, height: 180 }),
    node('strip', 'drawRectangle', 0, 800, { width: 320, height: 48 }),
    node('paint', 'drawGradient', 300, 380, {
      color: '#ff0000',
      secondary: '#0000ff',
      x: -40,
      y: 0,
      endX: 40,
      endY: 0,
    }),
    node('done', 'imageOut', 600, 420),
  ];
  await empty(p, nodes, [
    wire('paper', 'image', 'paint', 'image'),
    wire('oval', 'mask', 'paint', 'mask'),
    wire('strip', 'geometry', 'paint', 'geometry'),
    wire('paint', 'image', 'done', 'image'),
  ]);
  const pixelsInScene = await pixels(p, [
    [189, 180],
    [291, 180],
    [240, 217],
    [324, 180],
    [33, 23],
  ]);
  expect(pixelsInScene).toEqual([
    [255, 0, 0, 255],
    [0, 0, 255, 255],
    [0, 255, 0, 255],
    [0, 255, 0, 255],
    [0, 255, 0, 255],
  ]);
});

test('Drawing nodes: Comet trail is made of individual tools and inspecting a routed branch cannot double it', async ({
  page: p,
}) => {
  await newGraph(p);
  const stage = p.locator('#preview');
  const underlying = await canvasState(stage);
  await preset(p, 'Comet trail');
  await expect(p.locator('[data-node-kind^=draw]')).toHaveCount(5);
  await expect(p.locator('[data-wire]')).toHaveCount(8);
  // Preset fit starts with several cards outside the previous viewport.
  // After the fit all five thumbnails should have painted real pixels.
  const thumbnails = p.locator('[data-drawing-preview=card]');
  await expect(thumbnails).toHaveCount(5);
  await expect
    .poll(async () => {
      const art = await Promise.all((await thumbnails.all()).map(canvasState));
      return art.filter((img) => img.visible > 0).length;
    })
    .toBe(5);
  const view = await canvasState(stage);
  expect(view.hash).not.toEqual(underlying.hash);
  await p.keyboard.press('Tab');
  await p.keyboard.press('f');
  const opts = inspector(p);
  await opts.getByLabel('Inspect Star', { exact: true }).click();
  expect(await comboValue(opts.getByLabel('Preview socket'))).toBe('geometry');
  await opts.getByRole('button', { name: 'Inspect Image Output' }).click();
  await expect(opts.locator('[data-setting=route]')).toHaveAttribute('data-value', 'Replace sources');
  await expect(p.locator('[data-node-kind=imageOut]')).toHaveCount(1);
  await socket(p, 'imageOut', 'in', 'image').click();
  await choose(p, 'drawStar');
  await expect(opts).toContainText('Socket not routed to scene');
  // A maximized timeline intentionally suspends the hidden scene monitor.
  await p.keyboard.press('Tab');
  await expect.poll(() => canvasState(stage)).toEqual(underlying);
  await p.keyboard.press('Control+z');
  await expect.poll(() => canvasState(stage)).toEqual(view);
  const { file } = await downloadProject(p);
  const g = savedGraph(file.project.scenes.main.layers.find((l) => l.nodeGraph)?.nodeGraph);
  const pen = g.nodes.find((n) => n.kind === 'drawPen')!;
  await pickOption(opts.getByLabel('Inspect node', { exact: true }), pen.id);
  const first = await canvasState(screen(p));
  await go(p, 8);
  await expect.poll(async () => (await canvasState(screen(p))).hash).not.toBe(first.hash);
});
