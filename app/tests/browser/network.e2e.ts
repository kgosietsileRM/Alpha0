import { expect, test, type Page, type Locator } from '@playwright/test';
import {
  addNode,
  canvasState,
  card,
  changeNumber,
  connectSockets,
  downloadProject,
  graphMenu,
  newGraph,
  inspect,
  preset,
  openStudio,
  saveFile,
  socket,
} from './studio';

openStudio();
const button = (p: Page, name: string) => p.locator(`[aria-label="${name}"]:visible`).first();
const command = (p: Page, part: string) =>
  p.locator('#popover button').filter({ hasText: part }).first().click();
const accept = (p: Page) => p.locator('#modal [type=submit]').click();
const active = (p: Page) => p.locator('[data-node][data-selected]');
const menu = (p: Page, part: string) =>
  p.locator('#modal button, [data-material-studio] button').filter({ hasText: part }).first();
const canvas = (p: Page) => p.locator('#node-canvas');
async function empty(p: Page) {
  await newGraph(p);
  await graphMenu(p, 'Clear nodes');
  await accept(p);
  await expect(p.locator('[data-node]')).toHaveCount(0);
}
async function bounds(el: Locator) {
  const b = await el.boundingBox();
  if (!b) throw Error('Expected a visible control');
  return b;
}
async function center(el: Locator) {
  const b = await bounds(el);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function stroke(
  p: Page,
  x: number,
  y: number,
  u: number,
  v: number,
  keys: string[] = [],
  button: 'right' | 'left' = 'right'
) {
  for (const k of keys) await p.keyboard.down(k);
  await p.mouse.move(x, y);
  await p.mouse.down({ button });
  await p.mouse.move(u, v, { steps: 12 });
  await p.mouse.up({ button });
  for (const k of keys.reverse()) await p.keyboard.up(k);
}
async function reopen(p: Page, buffer: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'Network.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#timeline')).toHaveAttribute('data-mode', 'timeline');
  await p.keyboard.press('6');
  await expect(canvas(p)).toBeVisible();
}
async function chooseMode(p: Page, mode: string) {
  const b = p.locator(`[data-lens=${mode}]:visible`);
  await b.click();
  await expect(b).toHaveAttribute('aria-pressed', 'true');
}

test('Network: directional secondary selection, groups, edge guides and annotation strokes survive a round trip', async ({
  page: p,
}) => {
  await newGraph(p);
  await graphMenu(p, 'Node preferences');
  const prefs = p.locator('[data-preferences]');
  await prefs.getByLabel('Box selection button', { exact: true }).selectOption('Right');
  await prefs.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(canvas(p)).toHaveAttribute('data-select-button', 'Right');
  const { x, y, width: w, height: h } = await bounds(card(p, 'math'));
  await stroke(p, x - 17, y - 15, x + 62, y + h + 8);
  await expect(active(p)).toHaveCount(0);
  await stroke(p, x + w + 21, y - 15, x + 54, y + h + 8);
  await expect(active(p)).toHaveCount(1);
  await expect(active(p)).toHaveAttribute('data-node-kind', 'math');
  await stroke(p, x - 17, y - 15, x + w + 14, y + h + 8);
  await expect(active(p)).toHaveCount(1);
  await p.mouse.click(x - 17, y - 15, { button: 'right' });
  await expect(p.locator('#popover [type=search]')).toBeVisible();
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+a');
  await p.keyboard.press('Control+j');
  await p.locator('#modal [name=name]').fill('Sync');
  await accept(p);
  const frame = p.locator('[data-frame-group]');
  await expect(frame).toContainText('Sync');
  await p.keyboard.press('Shift+m');
  await p.locator('#modal [name=name]').fill('Verse');
  await accept(p);
  for (const a of ['X', 'Y']) await expect(button(p, `${a} marker · Verse`)).toBeInViewport();
  await p.keyboard.press('Shift+n');
  await p.locator('#modal textarea').fill('Review timing');
  await accept(p);
  await expect(p.locator('[data-annotation]')).toContainText('Review timing');
  await p.keyboard.press('d');
  const a = await bounds(canvas(p));
  const u = a.x + a.width * 0.2,
    v = a.y + a.height * 0.63;
  await stroke(p, u, v, u + 116, v + 42, [], 'left');
  await p.keyboard.press('Escape');
  await expect(p.locator('[data-sketch]')).toHaveCount(1);
  await button(p, 'Collapse group').click();
  await expect(frame).toHaveAttribute('data-folded', 'true');
  await expect(p.locator('[data-node]')).toHaveCount(0);
  await button(p, 'Expand group').click();
  await expect(p.locator('[data-node]')).toHaveCount(3);
  const { content } = await downloadProject(p);
  await reopen(p, content);
  await expect(p.locator('[data-edge-marker]')).toHaveCount(2);
  await expect(frame).toContainText('Sync');
  await expect(p.locator('[data-sketch]')).toHaveCount(1);
  await expect(p.locator('[data-annotation]')).toContainText('Review timing');
});

async function text(p: Page, name: string, value: string) {
  const field = button(p, name);
  await field.fill(value);
  await field.press('Enter');
}
async function cableDrag(p: Page, a: Locator, b: Locator) {
  const from = await center(a),
    to = await center(b);
  await stroke(p, from.x, from.y, to.x, to.y, [], 'left');
}
async function makeType(p: Page) {
  await empty(p);
  await addNode(p, 'Value', 'value');
  await addNode(p, 'Math', 'math');
  await p.keyboard.press('f');
  await connectSockets(p, 'value', 'value', 'math', 'a');
  await changeNumber(card(p, 'math').locator('[data-setting=b]'), 5);
  await p.keyboard.press('Control+a');
  await p.keyboard.press('Control+g');
  await expect(p.locator('[data-definition]')).toBeVisible();
  await expect(p.locator('#modal [aria-modal]')).toHaveCount(0);
  await expect(active(p)).toHaveCount(0);
  await expect(p.locator('[data-group-slot]')).toHaveCount(0);
  await expect(p.locator('[data-slot-new]')).toHaveCount(2);
  await expect(p.locator('[data-wire]')).toHaveCount(1);
  await text(p, 'Node name', 'Phase shift');
  await button(p, 'Add Node category').selectOption('');
  await text(p, 'Category name', 'Choreography');
  await text(p, 'Node description', 'Offset the signal.');
  await cableDrag(p, socket(p, 'value', 'in', 'number'), socket(p, 'groupInput', 'out', ''));
  await text(p, 'Public input 1 name', 'Start');
  await cableDrag(p, socket(p, 'math', 'out', 'value'), socket(p, 'groupOutput', 'in', ''));
  await text(p, 'Public output 1 name', 'Adjusted');
  await expect(p.locator('[data-wire]')).toHaveCount(3);
  await button(p, 'Back to parent graph').click();
  await expect(card(p, 'component').locator('header strong')).toHaveText('Phase shift');
  await expect(card(p, 'component').locator('[data-result] small')).toHaveText('6');
}

test('Network: edit a definition once, rename an interface, make a unique copy and unpack with its cables intact', async ({
  page: p,
}) => {
  await makeType(p);
  await p.keyboard.press('Shift+a');
  await command(p, 'Choreography');
  const custom = p.locator('#popover [data-custom]');
  const icon = custom.locator('[data-custom-icon]');
  await expect(icon).toBeVisible();
  const b = await bounds(custom);
  expect((await bounds(icon)).x).toBeGreaterThan(b.x + b.width * 0.65);
  await custom.click();
  await p.keyboard.press('f');
  const placements = p.locator('[data-instance]'),
    values = placements.locator('[data-result] small');
  await expect(values).toHaveText(['6', '6']);
  await button(p, 'Edit custom network').click();
  await expect(p.locator('[data-definition]')).toBeVisible();
  await changeNumber(card(p, 'math').locator('[data-setting=b]'), 15);
  await button(p, 'Back to parent graph').click();
  await expect(values).toHaveText(['16', '16']);
  await placements.first().locator('header strong').click();
  await button(p, 'Custom nodes').click();
  await command(p, 'Group properties');
  await expect(active(p)).toHaveCount(0);
  await text(p, 'Node name', 'Phase trim');
  await text(p, 'Public output 1 name', 'New time');
  await button(p, 'Back to parent graph').click();
  await expect(placements.locator('header strong')).toHaveText(['Phase trim', 'Phase trim']);
  await expect(placements.locator('[data-result] span')).toHaveText(['New time', 'New time']);
  await p.locator('#node-properties button').filter({ hasText: 'Make unique' }).click();
  await expect(placements.first().locator('header strong')).toContainText('Copy');
  await placements.last().locator('[aria-label="Edit custom network"]').click();
  await card(p, 'groupInput').locator('[data-group-slot] button').last().click();
  await changeNumber(button(p, 'Default for Start'), 7);
  await button(p, 'Back to parent graph').click();
  await expect(values).toHaveText(['16', '22']);
  await p.keyboard.press('Control+z');
  await expect(values).toHaveText(['16', '16']);
  await p.keyboard.press('Control+Shift+z');
  await expect(values).toHaveText(['16', '22']);
  const { file, content } = await downloadProject(p);
  expect(file.project.nodeTypes).toHaveLength(2);
  await reopen(p, content);
  await expect(values).toHaveText(['16', '22']);
  await placements.first().locator('header strong').click();
  await button(p, 'Custom nodes').click();
  await command(p, 'Unpack nodes');
  await expect(placements).toHaveCount(1);
  await expect(card(p, 'math').locator('[data-result] small')).toHaveText('16');
  await expect(p.locator('[data-wire]')).toHaveCount(1);
});

test('Network: export a node and a graph, install from library and import a file into an unrelated document', async ({
  page: p,
}) => {
  const original = await downloadProject(p);
  await makeType(p);
  const graph = await saveFile(p, () => graphMenu(p, 'Export node graph'));
  expect(JSON.parse(graph.buffer.toString()).definitions).toHaveLength(1);
  await graphMenu(p, 'Custom node library');
  await button(p, 'Save to library').click();
  const bundle = await saveFile(p, () => button(p, 'Export custom node').click());
  expect(bundle.name).toMatch(/\.and$/);
  await p.keyboard.press('Escape');
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'New.kinetic.json', mimeType: 'application/json', buffer: original.content });
  await expect(p.locator('#timeline')).toHaveAttribute('data-mode', 'timeline');
  await newGraph(p);
  await graphMenu(p, 'Custom node library');
  await menu(p, 'Library').click();
  await menu(p, 'Add to project').click();
  const section = p.locator('[data-custom-library] section');
  await expect(section).toContainText('Phase shift');
  await p
    .locator('#modal [aria-label="Import custom nodes"]')
    .setInputFiles({ name: bundle.name, mimeType: 'application/json', buffer: bundle.buffer });
  await expect(section).toHaveCount(2);
  await expect(section.last()).toContainText('Phase shift · 2');
  await section.last().getByRole('button', { name: 'Insert' }).click();
  await expect(card(p, 'component').locator('[data-result] small')).toHaveText('6');
  await p
    .locator('[aria-label="Load graph file"]')
    .setInputFiles({ name: graph.name, mimeType: 'application/json', buffer: graph.buffer });
  await accept(p);
  await expect(p.locator('[data-node]')).toHaveCount(1);
  await expect(card(p, 'component').locator('[data-result] small')).toHaveText('6');
  expect((await downloadProject(p)).file.project.nodeTypes).toHaveLength(3);
});

test('Network: Wrangler strokes reroute and cut a real curved wire; lazy connect, mix and preview work', async ({
  page: p,
}) => {
  await empty(p);
  await addNode(p, 'Value', 'value');
  await addNode(p, 'Math', 'math');
  await p.keyboard.press('f');
  const a = card(p, 'value'),
    b = card(p, 'math'),
    wires = p.locator('[data-wire]');
  const left = await center(a.locator('header')),
    right = await center(b.locator('header'));
  await stroke(p, left.x, left.y, right.x, right.y, ['Alt']);
  await expect(wires).toHaveCount(1);
  await p.keyboard.press('Control+a');
  await p.keyboard.press('Shift+l');
  await p.keyboard.press('f');
  const midpoint = async () =>
    wires
      .first()
      .locator('path')
      .first()
      .evaluate((el: SVGPathElement) => {
        const pt = el.getPointAtLength(el.getTotalLength() * 0.5).matrixTransform(el.getScreenCTM()!);
        return [pt.x, pt.y];
      });
  const [x, y] = await midpoint();
  await stroke(p, x, y - 24, x, y + 25, ['Control']);
  await expect(wires).toHaveCount(0);
  await p.keyboard.press('Control+z');
  await expect(wires).toHaveCount(1);
  // Start on either edge of the wire hit area and drag away from the
  // centerline. These must still reroute, never start an additive marquee.
  for (const offset of [0, 3, -3]) {
    const [u, v] = await midpoint();
    const onWire = await p.evaluate(
      ([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-wire]'),
      [u, v + offset]
    );
    expect(onWire).toBe(true);
    await stroke(p, u, v + offset, u, v + (offset < 0 ? -30 : 30), ['Shift']);
    await expect(p.locator('[data-junction]')).toHaveCount(1);
    await expect(wires).toHaveCount(2);
    await card(p, 'relay').click();
    await p.keyboard.press('Control+Backspace');
    await expect(wires).toHaveCount(1);
    await expect(p.locator('[data-junction]')).toHaveCount(0);
  }
  await b.locator('header').click({ modifiers: ['Control', 'Shift'] });
  await expect(canvas(p).locator('[data-signal-proof]')).toBeVisible();
  await p.keyboard.press('Escape');
  const from = await center(a.locator('header')),
    to = await center(b.locator('header'));
  await stroke(p, from.x, from.y, to.x, to.y, ['Control', 'Shift']);
  await expect(card(p, 'mix')).toBeVisible();
  await expect(wires).toHaveCount(3);
});

test('Network: one field crosses Geometry, Material and Audio lenses without duplication or loss', async ({
  page: p,
}) => {
  await empty(p);
  await chooseMode(p, 'Geometry');
  await addNode(p, 'Texture Coordinate', 'uvField');
  await chooseMode(p, 'Material');
  await addNode(p, 'Evaluate at Position', 'evaluateField');
  await p.keyboard.press('f');
  await connectSockets(p, 'uvField', 'u', 'evaluateField', 'field');
  await chooseMode(p, 'Audio');
  await addNode(p, 'Tone Generator', 'tone');
  await p.keyboard.press('f');
  await connectSockets(p, 'evaluateField', 'value', 'tone', 'pan');
  await chooseMode(p, 'Complete');
  await expect(p.locator('[data-wire]')).toHaveCount(2);
  await expect(p.locator('[data-node]')).toHaveCount(3);
  await changeNumber(card(p, 'evaluateField').locator('[data-setting=u]'), 0.72);
  await expect(card(p, 'evaluateField').locator('[data-result=value] small')).toHaveText('0.72');
  await expect(card(p, 'tone')).toContainText('0.72');
});

test('Network: 2D material entry preserves appearance, procedural maps change pixels and reopening reuses the path', async ({
  page: p,
}) => {
  const preview = p.locator('#preview');
  await button(p, 'Materials & maps').click();
  await button(p, 'New fabric sample').click();
  await p.locator('#topbar [data-act=brand]').click();
  await p.locator('#popover [data-act=map-studio]').click();
  const original = await canvasState(preview);
  await p.locator('[data-material-studio] [data-open-material-graph]').click();
  await expect(card(p, 'materialMaps')).toHaveAttribute('data-selected', 'true');
  await expect(p.locator('[data-lens=Material]:visible')).toHaveAttribute('aria-pressed', 'true');
  expect(await canvasState(preview)).toEqual(original);
  await button(p, 'Node Wrangler').click();
  await command(p, 'Texture setup');
  await expect(card(p, 'tileField')).toBeVisible();
  await expect.poll(async () => (await canvasState(preview)).hash).not.toBe(original.hash);
  const edited = await canvasState(preview);
  await p.locator('[data-material-panel] [data-open-material-graph]').click();
  await expect(p.locator('[data-node-kind=materialMaps]')).toHaveCount(1);
  expect(await canvasState(preview)).toEqual(edited);
});

test('Network: cancel or commit the 3D finish, compare geometry, open live shader and restore the exact render', async ({
  page: p,
}) => {
  test.setTimeout(120000);
  for (const q of [
    '#column-head [data-act=add-menu]',
    '#popover [data-act=space-menu]',
    '#popover [data-act=space-new]',
  ])
    await p.locator(q).click();
  await p.locator('#modal [name=start]').selectOption('Studio');
  await accept(p);
  for (const q of [
    '#space-panel [data-act=space-menu]',
    '#popover [data-act=block-menu]',
    '#popover [data-act=space-block][data-v=Sphere]',
  ])
    await p.locator(q).click();
  const dock = p.locator('[data-act=dock-panel][data-v=material3]');
  if ((await dock.getAttribute('aria-pressed')) !== 'true') await dock.click();
  await button(p, '3D renderer').selectOption('Lit');
  const preview = p.locator('#preview'),
    proof = p.locator('[data-material-studio] [data-studio-proof] canvas');
  const start = p.locator('#controls [data-open-finish]');
  await start.click();
  await expect.poll(async () => (await canvasState(proof)).visible).toBeGreaterThan(6000);
  const base = await canvasState(preview),
    first = await canvasState(proof);
  await p.locator('[data-grade=Brass]').click();
  await expect.poll(async () => (await canvasState(proof)).hash).not.toBe(first.hash);
  await button(p, 'Compare original surface').click();
  await expect.poll(() => canvasState(proof)).toEqual(first);
  await menu(p, 'Cancel').click();
  expect(await canvasState(preview)).toEqual(base);
  await start.click();
  await p.locator('[data-finish-map=base]').click();
  await button(p, 'Choose texture source').selectOption('make:Marble');
  await expect(p.locator('[data-finish-map=normal]')).toContainText('Marble');
  await expect.poll(async () => (await canvasState(proof)).hash).not.toBe(first.hash);
  await button(p, 'Preview geometry').selectOption('Cube');
  await expect.poll(async () => (await canvasState(proof)).visible).not.toBe(first.visible);
  await menu(p, 'Apply material').click();
  await expect.poll(async () => (await canvasState(preview)).hash).not.toBe(base.hash);
  const painted = await canvasState(preview);
  await p.locator('#controls [data-open-material-graph]').click();
  await expect(card(p, 'pbrSurface')).toHaveAttribute('data-selected', 'true');
  await expect(p.locator('[data-node-kind=surfaceOut]')).toHaveCount(1);
  await expect(card(p, 'normalMap')).toBeVisible();
  await card(p, 'pbrSurface').getByRole('tab', { name: 'Maps', exact: true }).click();
  await expect(card(p, 'pbrSurface').locator('[data-port=normal]')).toHaveAttribute('data-wired', 'true');
  await p.locator('#node-properties [data-open-finish]').click();
  await expect(p.locator('[data-finish-map=base]')).toContainText('Marble');
  await menu(p, 'Cancel').click();
  const { content } = await downloadProject(p);
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'Object.kinetic.json', mimeType: 'application/json', buffer: content });
  await expect(p.locator('#timeline')).toHaveAttribute('data-mode', 'timeline');
  await expect.poll(() => canvasState(preview)).toEqual(painted);
});

test('Network: an imported PBR set fills vacant sockets, recognizes DirectX and packed ORM, and undoes as one edit', async ({
  page: p,
}) => {
  await empty(p);
  await addNode(p, 'Principled Surface', 'pbrSurface');
  const data = await p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#118bc5';
    ctx.fillRect(0, 0, 16, 16);
    return c.toDataURL().split(',')[1];
  });
  const chooser = p.waitForEvent('filechooser');
  await p.keyboard.press('Shift+w');
  await command(p, 'Import PBR textures');
  const files = ['stone_BaseColor.png', 'stone_ORM.png', 'stone_Normal-DX.png'];
  await (
    await chooser
  ).setFiles(files.map((name) => ({ name, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') })));
  const imgs = p.locator('[data-node-kind=imageMap]');
  await expect(imgs).toHaveCount(5);
  const proj = (await downloadProject(p)).file.project;
  const graph = proj.scenes.main.layers.find((t) => t.nodeGraph)!.nodeGraph!;
  const mat = graph.nodes.find((t) => t.kind === 'pbrSurface')!;
  const reads = Object.fromEntries(
    graph.links
      .filter((w) => w.to === mat.id)
      .map((w) => [w.input, graph.nodes.find((n) => n.id === w.from)!.values.channel])
  );
  expect(reads).toEqual({ base: 'RGBA', normal: 'Normal flip Y', ao: 'Red', rough: 'Green', metal: 'Blue' });
  await p.keyboard.press('Control+z');
  await expect(imgs).toHaveCount(0);
  await p.keyboard.press('Control+Shift+z');
  await expect(imgs).toHaveCount(5);
  await expect(p.locator('[data-node-kind=mappingField]')).toHaveCount(1);
});

test('Network: the Material lens opens the built-in Opal study without creating layers or changing its source', async ({
  page: p,
}) => {
  await newGraph(p);
  await preset(p, 'Opal study');
  await chooseMode(p, 'Material');
  const initial = await canvasState(p.locator('#preview'));
  await p.locator('[data-network-toolbar] [aria-label="Material Studio"]:visible').click();
  await expect(p.locator('[data-finish-map=base]')).toContainText('Marble');
  await p.locator('[data-grade=Jade]').click();
  await menu(p, 'Cancel').click();
  expect(await canvasState(p.locator('#preview'))).toEqual(initial);
  await expect(p.locator('[data-node]')).toHaveCount(11);
  await expect(p.locator('[data-frame-group]')).toHaveCount(3);
});

test('Network: opening a textured card targets the linked definition, preserving the artwork bounds and the single material output', async ({
  page: p,
}) => {
  test.setTimeout(120000);
  for (const q of [
    '#column-head [data-act=add-menu]',
    '#popover [data-act=space-menu]',
    '#popover [data-act=space-new]',
  ])
    await p.locator(q).click();
  await p.locator('#modal [name=start]').selectOption('Camera only');
  await accept(p);
  await button(p, 'Materials & maps').click();
  await button(p, 'New fabric sample').click();
  await button(p, 'Inspector').click();
  await inspect(p, 'spatial');
  await p.locator('#controls [data-act=space-card]').click();
  const canvas = p.locator('#preview');
  await p.locator('#controls [data-open-finish]').click();
  const initial = await canvasState(canvas);
  await p.locator('[data-finish-map=base]').click();
  await button(p, 'Choose texture source').selectOption('make:Marble');
  await menu(p, 'Apply material').click();
  await expect.poll(async () => (await canvasState(canvas)).hash).not.toBe(initial.hash);
  const painted = await canvasState(canvas);
  expect(painted.visible).toBeLessThanOrEqual(initial.visible * 1.01);
  await inspect(p, 'spatial');
  await p.locator('#controls [data-open-material-graph]').click();
  await expect(card(p, 'pbrSurface')).toHaveAttribute('data-selected', 'true');
  await expect(p.locator('[data-node]')).toHaveCount(6);
  await p.locator('#node-canvas').focus();
  await p.keyboard.press('Control+a');
  await expect(active(p)).toHaveCount(6);
  await p.keyboard.press('Control+g');
  await expect(p.locator('[data-definition]')).toBeVisible();
  await expect(p.locator('[data-node]')).toHaveCount(8);
  await expect(p.locator('[data-group-slot]')).toHaveCount(0);
  await expect(active(p)).toHaveCount(0);
  await button(p, 'Back to parent graph').click();
  await expect(p.locator('[data-instance]')).toHaveCount(1);
  expect(await canvasState(canvas)).toEqual(painted);
  await p.locator('#controls [data-open-material-graph]').click();
  await expect(p.locator('[data-definition]')).toBeVisible();
  await expect(card(p, 'pbrSurface')).toHaveAttribute('data-selected', 'true');
  await p.locator('#node-properties [data-open-finish]').click();
  await p.locator('[data-grade=Velvet]').click();
  await p.locator('[data-material-studio] [data-open-material-graph]').click();
  await expect.poll(async () => (await canvasState(canvas)).hash).not.toBe(painted.hash);
  await button(p, 'Back to parent graph').click();
  await expect(p.locator('[data-node]')).toHaveCount(1);
  const project = (await downloadProject(p)).file.project;
  expect(project.nodeTypes).toHaveLength(1);
  expect(project.nodeTypes![0].body.nodes.filter((n) => n.kind === 'surfaceOut')).toHaveLength(1);
});
