import { inspect } from './studio';
import { test, expect, type Page } from '@playwright/test';
import {
  addNode,
  changeNumber,
  canvasState,
  downloadProject,
  go,
  newGraph,
  openStudio,
  preset,
  saveFile,
  sceneFile,
} from './studio';
import { fbx, obj, ribbon, texture } from './spaceInputs';
openStudio();
test.setTimeout(90000);
async function menu(page: Page, action: string, value?: string) {
  if (await page.locator('#space-panel').count())
    await page.locator('#space-panel [data-act=space-menu]').click();
  else {
    await page.locator('#column-head [data-act=add-menu]').click();
    await page.locator('#popover [data-act=space-menu]').click();
  }
  await page.locator(`#popover [data-act=${action}]${value ? `[data-v="${value}"]` : ''}`).click();
}
const ok = (p: Page) => p.locator('#modal [type=submit]').click();
async function shot(p: Page, kind = 'Camera only') {
  await menu(p, 'space-new');
  await p.locator('#modal [name=start]').selectOption(kind);
  await ok(p);
  await expect(p.locator('#space-panel')).toBeVisible();
}
async function block(p: Page, kind: string) {
  await menu(p, 'block-menu');
  await p.locator(`#popover [data-act=space-block][data-v=${kind}]`).click();
}
const rows = (p: Page) => p.locator('#layer-list [data-act=select-layer]');
const hash = async (p: Page) => (await canvasState(p.locator('#preview'))).hash;
const field = (p: Page, k: string) => p.locator(`#controls [data-num="${k}"]`);
async function set(p: Page, k: string, n: number) {
  const el = field(p, k);
  await el.fill(String(n));
  await el.blur();
  await expect(el).toHaveValue(String(n));
}
async function reload(p: Page, content: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'Scene.kinetic.json', mimeType: 'application/json', buffer: content });
  await expect(p.locator('#toast')).toContainText('Opened');
}
async function drag(p: Page, view: string, dx: number, dy: number, x = 0.5, y = 0.5) {
  const r = (await p.locator(`[data-view=${view}] canvas`).first().boundingBox())!;
  await p.mouse.move(r.x + x * r.width, r.y + y * r.height);
  await p.mouse.down();
  await p.mouse.move(r.x + x * r.width + dx, r.y + y * r.height + dy, { steps: 3 });
  await p.mouse.up();
}
test('3D: nests editable blocking scenes, uses independent working cameras and transforms a real prop', async ({
  page,
}) => {
  await shot(page);
  await block(page, 'Box');
  const preview = page.locator('#preview');
  await expect.poll(async () => (await canvasState(preview)).visible).toBeGreaterThan(500);
  const initial = await hash(page),
    work = page.locator('[data-view=Perspective] canvas');
  const first = await canvasState(work);
  await drag(page, 'Perspective', 48, 23, 0.24, 0.5);
  await expect.poll(() => canvasState(work)).not.toEqual(first);
  expect(await hash(page)).toBe(initial);
  await page.getByLabel('Quad view').click();
  await expect(page.locator('#space-panel canvas')).toHaveCount(4);
  await page.getByLabel('Viewport 3').selectOption('Front');
  await drag(page, 'Front', 36, -7);
  await inspect(page, 'transform3');
  await expect(field(page, 'x')).not.toHaveValue('960');
  await expect.poll(() => hash(page)).not.toBe(initial);
  await page.keyboard.press('Control+z');
  await expect(field(page, 'x')).toHaveValue('960');
  await expect.poll(() => hash(page)).toBe(initial);
  await page.getByLabel('Split view').click();
  await page.getByLabel('Rotate in 3D').click();
  await drag(page, 'Camera', 28, -11);
  await expect(field(page, 'rot')).not.toHaveValue('0');
  await page.getByLabel('Scale in 3D').click();
  await drag(page, 'Camera', 32, 0);
  await expect(field(page, 'sz')).not.toHaveValue('100');
  await page.getByLabel('Single view').click();
  await expect(page.locator('#space-panel canvas')).toHaveCount(1);
  await page.locator('#viewbar [data-act=scenes]').click();
  await page.locator('#popover [data-act=scene-back]').click();
  await expect(page.locator('#space-panel')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(8);
  const outer = await downloadProject(page);
  expect(Object.keys(outer.file.project.scenes)).toHaveLength(2);
  const nested = outer.file.project.scenes.main.layers.find((l) => l.child)!;
  expect(
    outer.file.project.scenes[nested.child!].layers.find((l) => l.space?.shape === 'Box')?.props.sz.v
  ).toBeGreaterThan(100);
  await rows(page).filter({ hasText: nested.name }).dblclick();
  await expect(page.locator('#space-panel')).toBeVisible();
});
test('3D: sets up a multiplane shot while leaving locked and legacy layers intact, keys motion and cuts cameras', async ({
  page,
}) => {
  await menu(page, 'multiplane');
  await page.locator('#modal [name=gap]').fill('350');
  await ok(page);
  await expect(page.locator('#space-panel [data-shot]')).toHaveText('3D Camera');
  const saved = await downloadProject(page),
    list = saved.file.project.scenes.main.layers;
  expect(list.find((l) => l.id === 'c')?.space).toBeUndefined();
  expect(list.find((l) => l.id === 'cam')?.space).toBeUndefined();
  expect(list.filter((l) => l.space?.role === 'Card').map((l) => l.props.z.v)).toEqual([0, 350, 700, 1050]);
  expect(list[0].props.z.keys).toHaveLength(2);
  await rows(page).filter({ hasText: 'Rider' }).click();
  await inspect(page, 'spatial');
  await page.getByLabel('Billboard', { exact: true }).selectOption('Full');
  await set(page, 'z', 120);
  await menu(page, 'space-add', 'Camera');
  await page.getByLabel('Projection', { exact: true }).selectOption('Orthographic');
  await page.locator('#controls [data-act=camera-cut]').click();
  await expect(page.locator('#space-panel [data-shot]')).toContainText('02');
  await go(page, 47);
  await expect(page.locator('#space-panel [data-shot]')).toHaveText('3D Camera');
  await go(page, 48);
  await expect(page.locator('#space-panel [data-shot]')).toContainText('02');
  await page.getByLabel('Aim mode', { exact: true }).selectOption('Target');
  await page.getByLabel('Look at', { exact: true }).selectOption('r');
  const replay = await downloadProject(page);
  expect(replay.file.project.scenes.main.layers[0]).toMatchObject({
    in: 48,
    space: { projection: 'Orthographic', target: 'r', targetMode: 'Target' },
  });
  const before = await hash(page);
  await reload(page, replay.content);
  await expect.poll(() => hash(page)).toBe(before);
});
test('3D: chooses all render modes, environment controls, lens blur, output override and deterministic PNGs', async ({
  page,
}) => {
  await shot(page, 'Studio');
  await block(page, 'Sphere');
  await inspect(page, 'material3');
  await set(page, 'metal', 70);
  await set(page, 'glow', 80);
  const renderer = page.getByLabel('3D renderer', { exact: true });
  const images = new Set<number>();
  for (const mode of ['Wireframe', 'Solid', 'Unlit', 'Lit', 'Cinematic']) {
    await renderer.selectOption(mode);
    await expect.poll(() => hash(page)).not.toBe([...images].at(-1));
    images.add(await hash(page));
  }
  expect(images.size).toBe(5);
  await rows(page).filter({ hasText: 'Environment' }).click();
  await set(page, 'bloom3', 170);
  await set(page, 'fog3', 38);
  await rows(page).filter({ hasText: 'Camera 01' }).click();
  await inspect(page, 'spatial');
  await set(page, 'focus', 210);
  await set(page, 'dof', 43);
  await page.locator('#space-panel [data-act=space-render]').click();
  await page.locator('#modal [name=output]').selectOption('Unlit');
  await page.locator('#modal [name=quality]').selectOption('0.5');
  await ok(page);
  const raw = await sceneFile(page, 'png');
  await page.keyboard.press('Control+m');
  await page.locator('#modal [name=renderer3]').selectOption('Cinematic');
  const final = await saveFile(page, () => ok(page));
  expect(final.buffer.equals(raw)).toBe(false);
  expect(final.buffer.readUInt32BE(16)).toBe(1920);
  expect((await sceneFile(page, 'png')).equals(raw)).toBe(true);
});
test('3D: imports a textured skinned GLB, blends clips, keys FK, solves IK, attaches a prop and reopens offline', async ({
  page,
}) => {
  await shot(page);
  await page.locator('#mediaInput').setInputFiles(ribbon());
  await expect(page.locator('#controls')).toContainText('3 bones · 2 clips');
  const input = page.locator('#preview');
  const start = await canvasState(input);
  expect(start.visible).toBeGreaterThan(1000);
  await go(page, 12);
  const rise = await hash(page);
  expect(rise).not.toBe(start.hash);
  await inspect(page, 'clip3');
  await page.getByLabel('Clip B', { exact: true }).selectOption('1');
  await set(page, 'clipBlend', 100);
  await expect.poll(() => hash(page)).not.toBe(rise);
  await set(page, 'clipBlend', 50);
  await expect.poll(() => hash(page)).toBe(start.hash);
  await inspect(page, 'bones3');
  await page.getByLabel('FK bone', { exact: true }).selectOption('1');
  await set(page, 'bone1_rot', 30);
  await page.getByRole('button', { name: 'Key pose' }).click();
  const fk = await hash(page);
  expect(fk).not.toBe(start.hash);
  await page.getByLabel('FK bone', { exact: true }).selectOption('2');
  await page.getByRole('button', { name: 'Add IK & pole' }).click();
  await expect(page.locator('#inspector-head')).toContainText('Hand · IK');
  await inspect(page, 'transform3');
  await set(page, 'y', 310);
  await block(page, 'Box');
  await set(page, 'wide3', 48);
  await set(page, 'high3', 48);
  await set(page, 'deep3', 48);
  await inspect(page, 'rig3');
  await page.getByLabel('3D parent', { exact: true }).selectOption({ label: 'ribbon.glb' });
  await page.getByLabel('Attach bone', { exact: true }).selectOption('2');
  await page.locator('#controls [data-act=space-snap]').click();
  await inspect(page, 'transform3');
  await expect(field(page, 'x')).toHaveValue('0');
  const saved = await downloadProject(page),
    layers = saved.file.project.scenes[saved.file.scene].layers;
  const model = layers.find((l) => l.space?.role === 'Model')!;
  expect(model.props.bone1_rot.keys).toHaveLength(1);
  expect(model.space?.chains?.[0].end).toBe(2);
  expect(layers.find((l) => l.space?.shape === 'Box')).toMatchObject({
    parent: model.id,
    space: { socket: 2 },
  });
  expect(saved.file.files[model.src]).toContain('ribbon.glb');
  const png = await sceneFile(page, 'png');
  await reload(page, saved.content);
  expect((await sceneFile(page, 'png')).equals(png)).toBe(true);
});
test('3D: resolves local glTF buffers and OBJ material textures, loads FBX and never fetches a remote dependency', async ({
  page,
}) => {
  const network: string[] = [];
  await page.route('https://unavailable.invalid/**', (route) => {
    network.push(route.request().url());
    return route.abort();
  });
  await shot(page);
  const upload = page.locator('#mediaInput');
  await upload.setInputFiles(ribbon(false));
  await expect(page.locator('#controls')).toContainText('band.gltf · 4 triangles · 3 bones');
  await upload.setInputFiles(obj);
  await expect(page.locator('#controls')).toContainText('prop.obj · 2 triangles');
  await page.getByLabel('3D renderer', { exact: true }).selectOption('Unlit');
  const colors = await page.locator('#preview').evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!;
    return [0.47, 0.53].map((x) => [...d.getImageData(c.width * x, c.height * 0.4, 1, 1).data]);
  });
  expect(colors[0][0]).toBeGreaterThan(200);
  expect(colors[1][2]).toBeGreaterThan(165);
  await upload.setInputFiles(fbx);
  await expect(page.locator('#controls')).toContainText('triangle.fbx · 1 triangles');
  const saved = await downloadProject(page);
  expect(Object.keys(saved.file.files)).toHaveLength(3);
  await reload(page, saved.content);
  await expect(rows(page)).toHaveCount(4);
  const external = {
    ...obj[1],
    buffer: Buffer.from('newmtl Paint\nmap_Kd https://unavailable.invalid/absent.png\n'),
  };
  await upload.setInputFiles([obj[0], external]);
  await expect(page.locator('#toast')).toContainText('Missing:');
  expect(network).toHaveLength(0);
});
test('3D: builds a joint rig, moves the target, follows a controller, and restores a keyed pole', async ({
  page,
}) => {
  await shot(page);
  await menu(page, 'space-chain');
  await ok(page);
  const initial = await downloadProject(page);
  const layers = initial.file.project.scenes[initial.file.scene].layers;
  const a = layers.find((l) => l.space?.ikTarget)!,
    b = layers.find((l) => l.parent === a.id)!;
  expect(b.name).toContain('02');
  expect(a.space?.pole).toBeTruthy();
  await block(page, 'Cylinder');
  await inspect(page, 'rig3');
  await page.getByLabel('3D parent', { exact: true }).selectOption(b.id);
  await page.locator('#controls [data-act=space-snap]').click();
  const before = await hash(page);
  await rows(page).filter({ hasText: 'Arm · Target' }).click();
  await inspect(page, 'transform3');
  await set(page, 'y', 245);
  await expect.poll(() => hash(page)).not.toBe(before);
  await rows(page).filter({ hasText: 'Arm · Pole' }).click();
  await set(page, 'z', 165);
  await page.locator('#controls [data-field=z] [data-act=key]').click();
  await rows(page).filter({ hasText: 'Cylinder' }).click();
  await inspect(page, 'rig3');
  await page.getByLabel('Constraint', { exact: true }).selectOption('Follow');
  await page.getByLabel('Target', { exact: true }).selectOption(a.space!.ikTarget!);
  const saved = await downloadProject(page);
  const final = saved.file.project.scenes[saved.file.scene].layers;
  expect(final.find((l) => l.id === a.space!.pole)!.props.z.keys[0].v).toBe(165);
  expect(final.find((l) => l.space?.shape === 'Cylinder')?.space?.constraint).toBe('Follow');
});
test('3D: builds procedural rigs and instanced graphs, replays and exports their moving image output', async ({
  page,
}) => {
  await newGraph(page);
  await preset(page, 'Orbital array');
  await expect(page.locator('[data-node-kind=render3D]')).toHaveCount(1);
  await page.locator('[data-act=space-toggle]').click();
  await expect(page.locator('#space-panel canvas')).toHaveCount(2);
  const view = page.locator('[data-view=Perspective] canvas');
  await expect.poll(async () => (await canvasState(view)).visible).toBeGreaterThan(1500);
  const still = await sceneFile(page, 'png');
  await go(page, 60);
  expect((await sceneFile(page, 'png')).equals(still)).toBe(false);
  await go(page, 48);
  expect((await sceneFile(page, 'png')).equals(still)).toBe(true);
  for (const [name, kind] of [
    ['Wave grid', 'grid3D'],
    ['IK crane', 'ik3D'],
    ['Seeded grove', 'scatter3D'],
    ['Path lights', 'path3D'],
  ]) {
    await preset(page, name);
    await expect(page.locator(`[data-node-kind=${kind}]`)).toHaveCount(1);
    expect((await canvasState(view)).visible).toBeGreaterThan(1200);
  }
  const saved = await downloadProject(page);
  const graph = saved.file.project.scenes.main.layers.find((l) => l.nodeGraph)!.nodeGraph!;
  expect(graph.nodes.some((n) => n.kind === 'path3D')).toBe(true);
});
test('3D: collapses the working layout on a narrow screen without losing its camera controls', async ({
  page,
}) => {
  await shot(page);
  await page.getByLabel('Quad view').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#space-panel canvas')).toHaveCount(1);
  await page.getByLabel('Viewport 1').selectOption('Top');
  await block(page, 'Wall');
  await expect(page.locator('#space-panel [data-view=Top]')).toBeVisible();
  const viewport = await page.locator('#space-panel').boundingBox();
  expect(viewport!.width).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('#space-panel canvas')).toHaveCount(4);
});
test('3D: drives and bakes an actual block transform from Node Properties', async ({ page }) => {
  await shot(page);
  await block(page, 'Box');
  const row = rows(page).filter({ hasText: 'Box' }),
    id = (await row.getAttribute('data-l'))!;
  await newGraph(page, id);
  await addNode(page, 'Set 3D Property', 'set3D');
  const panel = page.locator('#node-properties');
  await panel.locator('select[data-setting=layer]').selectOption(id);
  await panel.locator('select[data-setting=key]').selectOption('ry');
  await changeNumber(panel.locator('input[data-setting=value]'), 32);
  await page.locator(`[data-member="${id}"] button`).first().click();
  await inspect(page, 'transform3');
  await expect(field(page, 'ry')).toHaveValue('32');
  await expect(field(page, 'ry')).not.toBeEditable();
  await page.getByLabel('Bake to keyframes', { exact: true }).click();
  const modal = page.locator('#modal');
  const option = modal.locator('[name=target] option').filter({ hasText: 'Yaw Y' });
  await modal.locator('[name=target]').selectOption((await option.getAttribute('value'))!);
  await modal.locator('[name=start]').fill('0');
  await modal.locator('[name=end]').fill('4');
  await ok(page);
  await expect(field(page, 'ry')).toBeEditable();
  const saved = await downloadProject(page);
  const member = saved.file.project.scenes[saved.file.scene].layers.find((l) => l.id === id)!;
  expect(member.props.ry.keys.map((k) => k.v)).toEqual([32, 32, 32, 32, 32]);
  expect(member.props.ry.bake?.original?.v).toBe(0);
});

test('3D: projects a brush stroke onto an animated depth card and restores its flat artwork', async ({
  page,
}) => {
  await shot(page);
  await page.locator('#column-head [data-act=add-menu]').click();
  await page.locator('#popover [data-act=new-layer][data-v=drawing]').click();
  await expect(page.locator('#space-panel')).toHaveCount(0);
  await page.locator('#canvas-tools [data-act=paint-layer]').click();
  await inspect(page, 'spatial');
  await page.locator('#controls [data-act=space-card]').click();
  await set(page, 'z', 620);
  await inspect(page, 'transform3');
  await set(page, 'ry', 33);
  await page.keyboard.press('b');
  await expect(page.locator('#space-panel')).toHaveCount(0);
  const before = await hash(page),
    r = (await page.locator('#preview').boundingBox())!;
  await page.mouse.move(r.x + 0.45 * r.width, r.y + 0.47 * r.height);
  await page.mouse.down();
  await page.mouse.move(r.x + 0.56 * r.width, r.y + 0.54 * r.height, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => hash(page)).not.toBe(before);
  const saved = await downloadProject(page),
    card = saved.file.project.scenes[saved.file.scene].layers.find((i) => i.space?.role === 'Card')!;
  expect(card.drawings?.[1].strokes[0].pts.length).toBeGreaterThan(4);
  await inspect(page, 'spatial');
  await page.locator('#controls [data-act=space-flat]').click();
  const flat = await downloadProject(page),
    drawing = flat.file.project.scenes[flat.file.scene].layers.find((i) => i.id === card.id)!;
  expect(drawing.space).toBeUndefined();
  expect(drawing.props.z?.v ?? 0).toBe(0);
  expect(drawing.drawings).toEqual(card.drawings);
});

test('3D: adds an angled light and applies local textures to a primitive and an environment', async ({
  page,
}) => {
  await page.getByLabel('Open 3D views').click();
  await page.getByRole('button', { name: 'Add a box' }).click();
  const before = await hash(page);
  await page.locator('#mediaInput').setInputFiles(texture);
  await inspect(page, 'material3');
  const picker = page.getByLabel('Color texture', { exact: true });
  await picker.selectOption({ label: 'colors.png' });
  await expect.poll(() => hash(page)).not.toBe(before);
  await menu(page, 'light-menu');
  await page.locator('#popover [data-act=space-light][data-v=Directional]').click();
  await inspect(page, 'transform3');
  await expect(field(page, 'y')).toHaveValue('-204');
  const lit = await hash(page);
  await inspect(page, 'spatial');
  await set(page, 'power3', 0);
  await expect.poll(() => hash(page)).not.toBe(lit);
  await menu(page, 'space-add', 'World');
  await page.getByLabel('Panorama', { exact: true }).selectOption({ label: 'colors.png' });
  const saved = await downloadProject(page),
    base = await hash(page);
  const media = saved.file.project.media.find((m) => m.name === 'colors.png')!;
  expect(
    saved.file.project.scenes.main.layers.filter((l) => l.src === media.id).map((l) => l.space?.role)
  ).toEqual(['World', 'Block']);
  await reload(page, saved.content);
  await expect.poll(() => hash(page)).toBe(base);
});

test.describe('touchscreen working views', () => {
  test.use({ hasTouch: true });
  test('3D: pinches and pans a narrow working viewport without editing the shot, then moves an object', async ({
    page,
  }) => {
    await shot(page);
    await block(page, 'Box');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#space-panel canvas')).toHaveCount(1);
    await page.getByLabel('Viewport 1').selectOption('Front');
    const work = page.locator('[data-view=Front] canvas');
    const original = await hash(page),
      initial = await canvasState(work);
    const r = (await work.boundingBox())!,
      x = r.x + r.width / 2,
      y = r.y + r.height / 2;
    const device = await page.context().newCDPSession(page);
    const send = (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      touchPoints: { id: number; x: number; y: number }[]
    ) => device.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', [
      { id: 1, x: x - 42, y },
      { id: 2, x: x + 42, y },
    ]);
    await send('touchMove', [
      { id: 1, x: x - 92, y: y - 12 },
      { id: 2, x: x + 92, y: y - 12 },
    ]);
    await send('touchEnd', []);
    await expect.poll(() => canvasState(work)).not.toEqual(initial);
    expect(await hash(page)).toEqual(original);
    await send('touchStart', [{ id: 3, x, y: y - 12 }]);
    await send('touchMove', [{ id: 3, x: x + 26, y: y - 12 }]);
    await send('touchEnd', []);
    await expect.poll(() => hash(page)).not.toBe(original);
    await page.keyboard.press('Control+z');
    await expect.poll(() => hash(page)).toBe(original);
  });
});
