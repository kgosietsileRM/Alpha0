import { expect, test, type Locator, type Page } from '@playwright/test';
import type { NodeGraph } from '@/nodes/types';
import { openStudio, canvasState, card, changeNumber, downloadProject, go, graphMenu, newGraph, preset, saveFile, sceneFile, socket, pickSettingValue, pickOption, comboValue } from './studio';

openStudio();
const panel = (page: Page) => page.locator('#node-properties');
const field = (el: Locator, id: string) => el.locator(`[data-setting="${id}"]`);
const inlet = (page: Page, id: string) => panel(page).locator(`[data-node-input="${id}"]`);
const pins = (page: Page) => page.locator('#cloth-picker [data-cloth-pin]');
const contour = (page: Page) => page.locator('[data-cloth-contour]');
async function at(el: Locator, u = 0.5, v = 0.5) {
  const b = (await el.boundingBox())!;
  return { x: b.x + b.width * u, y: b.y + b.height * v };
}
async function point(page: Page, u: number, v: number, move?: number) {
  const end = await at(contour(page), u, v);
  if (move === undefined) await page.mouse.click(end.x, end.y);
  else {
    const start = await at(pins(page).nth(move));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await page.mouse.up();
  }
  return end;
}
async function reopen(page: Page, buffer: Buffer) {
  await page
    .locator('#fileInput')
    .setInputFiles({ name: 'cloth.kinetic.json', mimeType: 'application/json', buffer });
  await expect(page.locator('#timeline')).toHaveAttribute('data-mode', 'timeline');
  await page.keyboard.press('6');
  await expect(page.locator('#node-canvas')).toBeVisible();
}
async function inspect(page: Page, kind: string) {
  await card(page, kind).locator('header strong').click();
  await expect(panel(page)).toHaveAttribute(
    'data-property-for',
    (await card(page, kind).getAttribute('data-node'))!
  );
}
async function unlink(page: Page, id: string) {
  await inlet(page, id).locator('button[aria-label^="Disconnect"]').click();
}
async function connect(page: Page, id: string, name: string) {
  await inlet(page, id).locator('button').first().click();
  await page.locator('#popover').getByRole('menuitem', { name, exact: true }).click();
}

test('node properties: edits, mutes and connects selected nodes and retains every field on collapsed cards', async ({
  page,
}) => {
  await newGraph(page, 'r');
  const p = panel(page),
    button = page.locator('[data-node-properties]');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  expect((await at(p)).x).toBeGreaterThan((await at(page.locator('#node-canvas'), 1)).x);
  await inspect(page, 'math');
  await changeNumber(field(p, 'b'), 34);
  await expect(field(card(page, 'math'), 'b')).toHaveValue('34');
  const x = page.locator('#controls [data-num=x]');
  await expect(x).toHaveValue('964');
  await changeNumber(field(card(page, 'math'), 'b'), 11);
  await expect(field(p, 'b')).toHaveValue('11');
  await page.keyboard.press('Control+z');
  await expect(field(p, 'b')).toHaveValue('34');
  await p.getByLabel('Mute selected node').click();
  await expect(x).toHaveValue('930');
  await p.getByLabel('Enable selected node').click();
  await expect(x).toHaveValue('964');
  await card(page, 'math').getByLabel('Collapse node').click();
  await expect(field(card(page, 'math'), 'b')).toHaveCount(0);
  await connect(page, 'b', 'Add compatible node…');
  await page.locator('#popover input[type=text]').fill('Scene Time');
  await page.locator('#popover [data-kind=time]').click();
  await expect(x).toHaveValue('978');
  await pickOption(p.getByLabel('Inspect node'), { label: 'Math' });
  await expect(inlet(page, 'b')).toContainText('48');
  await go(page, 38);
  await expect(inlet(page, 'b')).toContainText('38');
  await unlink(page, 'b');
  await expect(field(p, 'b')).toHaveValue('34');
  await connect(page, 'b', 'Scene Time · Frame');
  await expect(inlet(page, 'b')).toContainText('38');
  await page.keyboard.press('n');
  await expect(p).toHaveCount(0);
  await button.click();
  await expect(inlet(page, 'b')).toContainText('38');
  await preset(page, 'Styled geometry');
  await p.getByText('Geometry Properties', { exact: true }).click();
  await changeNumber(field(p, 'round'), 30);
  await changeNumber(field(p, 'width'), 8);
  await expect(field(card(page, 'geometryProperties'), 'width')).toHaveValue('8');
  await pickSettingValue(field(p, 'style'), 'As is');
  await expect(field(p, 'width')).toHaveCount(0);
  await expect(field(p, 'round')).toHaveValue('30');
  await pickOption(p.getByLabel('Inspect node'), { label: 'Geometry Output' });
  await expect(p.locator('[data-source-paint]')).toBeVisible();
});

test('cloth: edits mesh controls, picks only inside the rest contour, drags atomically, deletes and undoes', async ({
  page,
}) => {
  await newGraph(page);
  await preset(page, 'Contour cloth');
  const p = panel(page),
    cloth = card(page, 'cloth'),
    tool = page.locator('#cloth-picker');
  await inspect(page, 'cloth');
  for (const id of ['width', 'height']) {
    await expect(field(cloth, id)).toHaveCount(0);
    await expect(field(p, id)).toHaveCount(0);
  }
  for (const id of [
    'geometry',
    'layer',
    'image',
    'force',
    'collider',
    'rows',
    'columns',
    'iterations',
    'shear',
    'stiffness',
  ]) {
    await expect(inlet(page, id)).toHaveCount(1);
    await expect(socket(page, 'cloth', 'in', id)).toHaveCount(1);
  }
  const count = p.getByText(/vertices ·/),
    before = await count.textContent();
  await changeNumber(field(p, 'columns'), 18);
  await changeNumber(field(p, 'rows'), 13);
  expect(await count.textContent()).not.toBe(before);
  await changeNumber(field(p, 'iterations'), 100);
  await expect(field(cloth, 'iterations')).toHaveValue('10');
  await changeNumber(field(p, 'iterations'), 3);
  await page.keyboard.press('Tab');
  await expect(page.locator('#stage')).toBeHidden();
  await p.locator('[data-pick-pins]').click();
  await expect(contour(page)).toBeVisible();
  await expect(page.locator('#stage')).toBeVisible();
  await point(page, 0.04, 0.06);
  await expect(tool.getByRole('status')).toHaveText('Outside cloth contour');
  await expect(pins(page)).toHaveCount(0);
  expect(await comboValue(field(p, 'pin'))).toBe('Top corners');
  await point(page, 0.41, 0.29);
  await point(page, 0.65, 0.3);
  expect(await comboValue(field(cloth, 'pin'))).toBe('Custom');
  await expect(pins(page)).toHaveCount(2);
  const rows = p.locator('[data-pin-row]'),
    original = await rows.allInnerTexts();
  const preview = page.locator('#preview'),
    oldWidth = (await preview.boundingBox())!.width;
  await tool.getByLabel('Fit cloth').click();
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeGreaterThan(oldWidth);
  const target = await point(page, 0.73, 0.47, 0);
  const pos = await at(pins(page).first());
  expect(pos.x).toBeCloseTo(target.x, 0);
  expect(pos.y).toBeCloseTo(target.y, 0);
  const moved = await rows.allInnerTexts();
  expect(moved[0]).not.toBe(original[0]);
  expect(moved[1]).toBe(original[1]);
  await point(page, 0.94, 0.1, 0);
  await expect(tool.getByRole('status')).toHaveText('Outside cloth contour');
  expect(await rows.allInnerTexts()).toEqual(moved);
  await page.keyboard.press('Control+z');
  expect(await rows.allInnerTexts()).toEqual(original);
  await page.keyboard.press('Control+Shift+z');
  expect(await rows.allInnerTexts()).toEqual(moved);
  await pins(page).last().click({ button: 'right' });
  await expect(pins(page)).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await pins(page).first().click();
  await page.keyboard.press('Delete');
  await expect(pins(page)).toHaveCount(1);
  await expect(cloth).toBeVisible();
  await rows.first().getByLabel('Remove pin 1').click();
  await expect(pins(page)).toHaveCount(0);
  await expect(p).toContainText('No pins');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Escape');
  await expect(tool).toHaveCount(0);
  expect((await preview.boundingBox())!.width).toBeCloseTo(oldWidth, 0);
  await cloth.locator('[data-pick-pins]').click();
  await expect(pins(page)).toHaveCount(1);
  await page.keyboard.press('Space');
  await expect(tool).toHaveCount(0);
  await expect(page.locator('#timecode')).not.toHaveText('00:00:02:00');
  await page.keyboard.press('Space');
});

test('cloth: uses the rotated, panned contour and rejects holes when editing or changing shape', async ({
  page,
}) => {
  await newGraph(page);
  const { file } = await downloadProject(page),
    sc = file.project.scenes.main;
  const group = sc.layers.find((l) => l.nodeGraph)!;
  sc.layers = [group];
  file.project.media = [];
  file.frame = 14;
  group.props.x.v += 160;
  group.props.y.v -= 48;
  group.props.rot = { v: 32, keys: [] };
  group.props.sx = { v: 127, keys: [] };
  group.props.sy = { v: 84, keys: [] };
  group.nodeGraph = {
    version: 1,
    nodes: [
      { id: 'cut', kind: 'rectangle', x: 0, y: 0, values: { width: 520, height: 380 } },
      { id: 'hole', label: 'Hole', kind: 'rectangle', x: 0, y: 200, values: { width: 140, height: 150 } },
      { id: 'join', kind: 'join', x: 270, y: 0, values: {} },
      { id: 'paint', kind: 'paint', x: 540, y: 0, values: { rule: 'Even-odd', style: 'Fill' } },
      { id: 'cloth', kind: 'cloth', x: 810, y: 0, values: { pin: 'Custom' } },
      { id: 'draw', kind: 'imageOut', x: 1080, y: 0, values: { route: 'Replace sources' } },
    ],
    links: [
      { from: 'cut', output: 'geometry', to: 'join', input: 'a' },
      { from: 'hole', output: 'geometry', to: 'join', input: 'b' },
      { from: 'join', output: 'geometry', to: 'paint', input: 'geometry' },
      { from: 'paint', output: 'geometry', to: 'cloth', input: 'geometry' },
      { from: 'cloth', output: 'image', to: 'draw', input: 'image' },
    ],
  };
  await reopen(page, Buffer.from(JSON.stringify(file)));
  await inspect(page, 'cloth');
  const p = panel(page),
    pick = p.locator('[data-pick-pins]');
  await pick.click();
  await page.getByLabel('Fit cloth').click();
  const screen = (x: number, y: number) =>
    contour(page).evaluate(
      (el: SVGPathElement, [x, y]) => {
        const pt = new DOMPoint(x, y).matrixTransform(el.getScreenCTM()!);
        return { x: pt.x, y: pt.y };
      },
      [x, y]
    );
  const center = await screen(0, 0);
  await page.mouse.click(center.x, center.y);
  await expect(page.locator('#cloth-picker [role=status]')).toHaveText('Outside cloth contour');
  await expect(pins(page)).toHaveCount(0);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(center.x - 28, center.y - 9, { steps: 5 });
  await page.mouse.up({ button: 'middle' });
  await expect.poll(async () => (await screen(0, 0)).x).toBeCloseTo(center.x - 28, 0);
  const width = (await contour(page).boundingBox())!.width;
  await page.mouse.wheel(0, -80);
  await expect.poll(async () => (await contour(page).boundingBox())!.width).toBeGreaterThan(width);
  const where = await screen(120, 0);
  await page.mouse.click(where.x, where.y);
  await expect(pins(page)).toHaveCount(1);
  const row = p.locator('[data-pin-row] small');
  await expect(row).toHaveText('120, 0');
  await pick.click();
  await pickOption(p.getByLabel('Inspect node'), { label: 'Hole' });
  await changeNumber(field(p, 'width'), 340);
  await pickOption(p.getByLabel('Inspect node'), { label: 'Cloth' });
  await expect(row).toHaveText('Outside');
  await expect(p).toContainText('outside the current contour');
  await pick.click();
  const from = await at(pins(page).first()),
    to = await screen(210, 10);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await expect(row).toHaveText('210, 10');
  await expect(p).not.toContainText('outside the current contour');
});

test('cloth: replays a pinned, textured cut after saving project and exchanging presets', async ({
  page,
}) => {
  await newGraph(page, 'r');
  await preset(page, 'Contour cloth');
  const p = panel(page),
    preview = page.locator('#preview');
  await inspect(page, 'cloth');
  await expect(inlet(page, 'layer')).toContainText('Rider');
  await p.locator('[data-pick-pins]').click();
  await point(page, 0.38, 0.26);
  await point(page, 0.6, 0.25);
  await point(page, 0.6, 0.55);
  await page.getByLabel('Finish pin editing').click();
  await expect(p.locator('[data-pin-row]')).toHaveCount(3);
  const rendered = await canvasState(preview),
    png = await sceneFile(page, 'png');
  const { file, content } = await downloadProject(page);
  const g = file.project.scenes.main.layers.find((l) => l.nodeGraph)!.nodeGraph!;
  const cloth = g.nodes.find((n) => n.kind === 'cloth')!;
  expect(cloth.pins).toHaveLength(3);
  expect(cloth.values).toMatchObject({ pin: 'Custom' });
  expect(cloth.values).not.toHaveProperty('width');
  expect(JSON.stringify(g)).not.toMatch(/"(?:faces|vertices|warps|rest)"/);
  const data = await saveFile(page, () => graphMenu(page, 'Export node graph'));
  await go(page, 5);
  expect(await canvasState(preview)).not.toEqual(rendered);
  await go(page, 48);
  expect(await canvasState(preview)).toEqual(rendered);
  await reopen(page, content);
  await inspect(page, 'cloth');
  await expect(p.locator('[data-pin-row]')).toHaveCount(3);
  expect(await canvasState(preview)).toEqual(rendered);
  expect((await sceneFile(page, 'png')).equals(png)).toBe(true);
  await preset(page, 'Bouncing body');
  await graphMenu(page, 'Import node graph');
  await page
    .getByLabel('Load graph file')
    .setInputFiles({ name: 'pinned.nodes.json', mimeType: 'application/json', buffer: data.buffer });
  await page.locator('#modal [type=submit]').click();
  await inspect(page, 'cloth');
  await p.locator('[data-pick-pins]').click();
  await expect(pins(page)).toHaveCount(3);
  await page.keyboard.press('Escape');
  expect(await canvasState(preview)).toEqual(rendered);
});

// A two-color texture on an otherwise transparent stage. Check the stripe in
// the exported PNG: the center must sag further than the same row at the edge.
test('cloth: migrates v1 sizes, replaces a member once and bends its actual exported pixels', async ({
  page,
}) => {
  await newGraph(page, 'r');
  const { file } = await downloadProject(page);
  const sc = file.project.scenes.main,
    layer = sc.layers.find((l) => l.id === 'r')!,
    group = sc.layers.find((l) => l.nodeGraph)!;
  sc.w = 320;
  sc.h = 240;
  sc.layers = [group, layer];
  file.frame = 0;
  group.props.x.v = 160;
  group.props.y.v = 120;
  layer.props = { x: { v: 160, keys: [] }, y: { v: 120, keys: [] } };
  layer.src = 'stripes';
  layer.name = 'Stripes';
  file.project.media = [{ id: layer.src, name: 'Stripes', type: 'image', w: 200, h: 140 }];
  file.files.stripes = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = 140;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ff4411';
    ctx.fillRect(0, 0, 200, 70);
    ctx.fillStyle = '#1166ee';
    ctx.fillRect(0, 70, 200, 70);
    return c.toDataURL();
  });
  const graph: NodeGraph = {
    version: 1,
    nodes: [
      {
        id: 'cloth',
        kind: 'cloth',
        x: 0,
        y: 0,
        values: { width: 160, height: 100, gravity: 500, damping: 1.7, stiffness: 0.28, pin: 'Top corners' },
      },
      { id: 'draw', kind: 'imageOut', x: 280, y: 0, values: { route: 'Replace sources', blend: 'Normal' } },
    ],
    links: [{ from: 'cloth', output: 'image', to: 'draw', input: 'image' }],
  };
  group.nodeGraph = graph;
  await reopen(page, Buffer.from(JSON.stringify(file)));
  await expect(field(card(page, 'rectangle'), 'width')).toHaveValue('160');
  await inspect(page, 'cloth');
  await expect(field(panel(page), 'width')).toHaveCount(0);
  await pickSettingValue(field(panel(page), 'layer'), 'r');
  async function stripe() {
    const png = await sceneFile(page, 'png');
    return page.evaluate(async (data) => {
      const im = new Image();
      im.src = `data:image/png;base64,${data}`;
      await im.decode();
      const c = document.createElement('canvas');
      c.width = im.width;
      c.height = im.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(im, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      const blueAt = (x: number) => {
        for (let y = 0; y < c.height; y++) {
          const offset = 4 * (y * c.width + x);
          if (d[offset + 2] > 170 && d[offset + 3] > 230) return y;
        }
        return -1;
      };
      let count = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 240) count++;
      return {
        count,
        top: [...ctx.getImageData(160, 100, 1, 1).data],
        bottom: [...ctx.getImageData(160, 156, 1, 1).data],
        edge: blueAt(95),
        center: blueAt(160),
      };
    }, png.toString('base64'));
  }
  const rest = await stripe();
  expect(rest).toEqual({
    count: 16000,
    top: [255, 68, 17, 255],
    bottom: [17, 102, 238, 255],
    edge: 120,
    center: 120,
  });
  await go(page, 12);
  const fall = await stripe();
  expect(fall.edge).toBeGreaterThanOrEqual(120);
  expect(fall.center).toBeGreaterThan(fall.edge + 3);
  await go(page, 0);
  expect(await stripe()).toEqual(rest);
  await unlink(page, 'geometry');
  expect((await stripe()).count).toBe(28000);
});

test('simulation inputs: wires a member as a collider, changes sources, and redirects smoke and dye', async ({
  page,
}) => {
  await newGraph(page, 'r');
  const p = panel(page),
    preview = page.locator('#preview');
  await preset(page, 'Firefly enclosure');
  await inspect(page, 'particles');
  const original = await canvasState(preview);
  expect(await comboValue(field(p, 'collision'))).toBe('Boundary');
  expect(await comboValue(field(p, 'emitFrom'))).toBe('Outline');
  await unlink(page, 'geometry');
  await pickSettingValue(field(p, 'layer'), 'r');
  await pickSettingValue(field(p, 'emitFrom'), 'Interior');
  expect(await canvasState(preview)).not.toEqual(original);
  await connect(page, 'collider', 'Rider');
  await expect(inlet(page, 'collider')).toContainText('Rider');
  await unlink(page, 'collider');
  await connect(page, 'collider', 'Rider');
  await expect(page.locator('[data-node-kind=ref]')).toHaveCount(1);
  await expect(field(card(page, 'ref'), 'layer')).toHaveAttribute('data-value', 'r');
  await pickSettingValue(field(p, 'collision'), 'Obstacle');
  await unlink(page, 'collider');
  await connect(page, 'collider', 'Polygon / Star · Geometry');
  await expect(inlet(page, 'collider')).toContainText('6 pts');
  await preset(page, 'Shaped smoke');
  await inspect(page, 'cloud');
  const smoke = page.locator('[data-field-preview]');
  const blocked = await canvasState(smoke);
  expect(blocked.visible).toBeGreaterThan(500);
  await unlink(page, 'collider');
  expect(await canvasState(smoke)).not.toEqual(blocked);
  await connect(page, 'collider', 'Polygon / Star · Geometry');
  expect(await canvasState(smoke)).toEqual(blocked);
  await preset(page, 'Ink vortex');
  await inspect(page, 'inflow');
  const dye = await canvasState(smoke);
  await pickSettingValue(field(p, 'layer'), 'r');
  expect(await canvasState(smoke)).not.toEqual(dye);
  await pickSettingValue(field(p, 'layer'), '');
  expect(await canvasState(smoke)).toEqual(dye);
  await connect(page, 'geometry', 'Add compatible node…');
  await page.locator('#popover input').fill('Ellipse');
  await page.locator('#popover [data-kind=ellipse]').click();
  await expect(socket(page, 'inflow', 'in', 'geometry')).toHaveAttribute('data-wired', 'true');
  expect(await canvasState(smoke)).not.toEqual(dye);
  await pickOption(p.getByLabel('Inspect node'), { label: 'Fluid Solver' });
  await connect(page, 'collider', 'Ellipse · Geometry');
  await pickSettingValue(field(p, 'collision'), 'Boundary');
  await expect(inlet(page, 'collider')).toContainText('64 pts');
  const reduced = await canvasState(smoke);
  expect(reduced.visible).toBeGreaterThan(0);
  const { content } = await downloadProject(page);
  await reopen(page, content);
  expect(await canvasState(smoke)).toEqual(reduced);
});

test.describe('touchscreen cloth editor', () => {
  test.use({ hasTouch: true });
  test('picks, drags, rejects and removes using the narrow drawer without hiding the stage', async ({
    page,
  }) => {
    await newGraph(page);
    await preset(page, 'Contour cloth');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(panel(page)).toBeHidden();
    await page.locator('[data-node-properties]').tap();
    await panel(page).getByText('Cloth', { exact: true }).tap();
    await panel(page).locator('[data-pick-pins]').tap();
    const tool = page.locator('#cloth-picker');
    await tool.getByLabel('Fit cloth').tap();
    await expect(contour(page)).toBeInViewport({ ratio: 0.95 });
    const pick = async (u: number, v: number) => {
      const a = await at(contour(page), u, v);
      await page.touchscreen.tap(a.x, a.y);
    };
    await pick(0.05, 0.07);
    await expect(pins(page)).toHaveCount(0);
    await pick(0.39, 0.32);
    await pick(0.63, 0.3);
    await expect(pins(page)).toHaveCount(2);
    const start = await at(pins(page).first()),
      end = await at(contour(page), 0.45, 0.55);
    const device = await page.context().newCDPSession(page);
    await device.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    await device.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
    await device.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const updated = await at(pins(page).first());
    expect(updated.y).toBeCloseTo(end.y, 0);
    await tool.getByLabel('Remove selected pin').tap();
    await expect(pins(page)).toHaveCount(1);
    await tool.getByLabel('Finish pin editing').tap();
    await expect(tool).toBeHidden();
    await page.setViewportSize({ width: 320, height: 595 });
    await panel(page).locator('[data-pick-pins]').tap();
    await expect(contour(page)).toBeVisible();
    await expect(tool.getByLabel('Finish pin editing')).toBeInViewport();
    await expect(pins(page)).toHaveCount(1);
    await tool.getByLabel('Finish pin editing').tap();
    await panel(page).getByLabel('Close node properties').tap();
    await expect(page.locator('#node-canvas')).toBeVisible();
  });
});
