import { inspect, pickOption, setChecked, checkboxOf, comboValue, comboboxOf } from './studio';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { openStudio, addNode, canvasState, downloadProject, go, saveFile } from './studio';
import { ribbon } from './spaceInputs';

openStudio();
test.setTimeout(90000);
const dialog = (p: Page) => p.locator('#modal');
const prop = (p: Page, key: string) => p.locator(`#controls [data-num="${key}"]`);
const field = (p: Page, key: string) => dialog(p).locator(`[name="${key}"]`);
const proof = (p: Page) => dialog(p).locator('canvas[data-composition-preview]');
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const objects = (p: Page) => p.locator('#assets [data-object] button[aria-pressed]:not([data-act])');
const object = (p: Page, name: string) => objects(p).filter({ hasText: name }).first();
const preview = async (p: Page) => (await canvasState(p.locator('#preview'))).hash;
const confirm = (p: Page) => dialog(p).locator('[type=submit]').click();
async function open(p: Page, action: string) {
  if (!(await p.locator('#space-panel').count())) await p.locator('[data-act=space-toggle]').click();
  await p.locator('#space-panel [data-act=space-menu]').click();
  await p.locator(`#popover [data-act=${action}]`).click();
}
async function start(p: Page, type = 'Camera only') {
  await open(p, 'space-new');
  await pickOption(field(p, 'start'), type);
  await confirm(p);
  await expect(p.locator('#space-panel [data-shot]')).toHaveText('Camera 01');
}
async function block(p: Page, kind = 'Box') {
  await open(p, 'block-menu');
  await p.locator(`#popover [data-v="${kind}"]`).click();
}
async function current(p: Page) {
  const { file } = await downloadProject(p);
  return file.project.scenes[file.scene];
}
async function reload(p: Page, buffer: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'Study.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#toast')).toContainText('Opened');
}
async function input(el: Locator, v: string) {
  await el.fill(v);
  await el.blur();
}
async function scalar(el: Locator, v: string) {
  await el.evaluate((element: HTMLInputElement, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, v);
}

test('Scene tools: preview and cancel a depth stack, pin overrides, skip artwork and undo the whole shot', async ({
  page: p,
}) => {
  const initial = await current(p);
  await open(p, 'multiplane');
  await expect(proof(p)).toHaveAttribute('data-frame', '48');
  const before = await canvasState(proof(p));
  await scalar(dialog(p).getByLabel('Test move'), '100');
  await expect.poll(() => canvasState(proof(p))).not.toEqual(before);
  await p.keyboard.press('Escape');
  expect(await current(p)).toEqual(initial);
  await open(p, 'multiplane');
  await setChecked(field(p, 'use_s'), false);
  await input(field(p, 'depth_v'), '222');
  await input(field(p, 'gap'), '350');
  await pickOption(field(p, 'spread'), 'Near');
  await pickOption(field(p, 'order'), 'reverse');
  await setChecked(field(p, 'face'), true);
  await expect(field(p, 'depth_r')).toHaveValue('700');
  await expect(field(p, 'depth_v')).toHaveValue('222');
  await confirm(p);
  await expect(p.locator('[data-shot]')).toHaveText('3D Camera');
  const layers = (await current(p)).layers,
    plates = layers.filter((l) => l.space?.role === 'Card');
  expect(plates.map((l) => l.props.z.v)).toEqual([700, 222, 0]);
  expect(plates.every((l) => l.space?.billboard === 'Full')).toBe(true);
  expect(layers.find((l) => l.id === 's')!.space).toBeUndefined();
  expect(layers.find((l) => l.id === 'c')!.space).toBeUndefined();
  await p.keyboard.press('Control+z');
  expect(await current(p)).toEqual(initial);
  await expect(p.locator('#timecode')).toHaveText('00:00:02:00');
});

test('Scene tools: filters a hierarchy, snaps multiple props, isolates them and adds a common pivot without shifting the image', async ({
  page: p,
}) => {
  await start(p);
  await block(p);
  await block(p, 'Sphere');
  const filter = p.getByLabel('Filter scene objects');
  await pickOption(filter, '3D & cards');
  await expect(objects(p)).toHaveCount(2);
  const search = p.getByPlaceholder('Search objects');
  await search.fill('sph');
  await expect(objects(p)).toHaveCount(1);
  await search.fill('');
  await object(p, 'Box').click({ modifiers: ['Control'] });
  await expect(p.locator('#assets [data-object] button[aria-pressed=true]:not([data-act])')).toHaveCount(2);
  await pickOption(p.getByLabel('Viewport 2'), 'Front');
  await button(p, 'Snap 3D transforms').click();
  const sc = await current(p);
  const c = p.locator('[data-view=Front] canvas'),
    r = (await c.boundingBox())!;
  const x = r.x + r.width / 2,
    y = r.y + r.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + 36, y + 14, { steps: 4 });
  await expect(p.locator('[data-view=Front] [data-readout]')).toContainText('Snap');
  await p.mouse.up();
  const moved = await current(p);
  const delta = moved.layers
    .filter((l) => l.space?.role === 'Block')
    .map((l) => l.props.x.v - sc.layers.find((a) => a.id === l.id)!.props.x.v);
  expect(delta[0]).toBeGreaterThan(0);
  expect(delta[0]).toBeCloseTo(delta[1]);
  expect(delta[0] / 10).toBeCloseTo(Math.round(delta[0] / 10));
  await p.keyboard.press('Shift+k');
  expect(
    (await current(p)).layers
      .filter((l) => l.space?.role === 'Block')
      .every((l) => l.props.ry.keys.length === 1)
  ).toBe(true);
  const framed = await preview(p);
  await button(p, 'Object actions').click();
  await p.locator('#popover [data-act=space-isolate]').click();
  await expect(p.locator('[data-view=Front] [data-act=space-isolate]')).toBeVisible();
  expect(await preview(p)).toEqual(framed);
  await p.locator('[data-view=Front] [data-act=space-isolate]').click();
  await button(p, 'Object actions').click();
  await p.locator('#popover [data-act=space-control]').click();
  const after = await current(p),
    rig = after.layers.find((l) => l.space?.role === 'Control')!;
  expect(after.layers.filter((l) => l.parent === rig.id)).toHaveLength(2);
  await expect.poll(() => preview(p)).toBe(framed);
  await p.locator('#assets button[aria-expanded=true]').first().click();
  const sphere = p.locator(`#assets [data-object="${after.layers.find((l) => l.name === 'Sphere')!.id}"]`);
  await expect(sphere).toHaveCount(0);
  await search.fill('sphere');
  await expect(sphere).toBeVisible();
});

test('Scene tools: scrub a target orbit, lens move and truck, preserving unrelated keys and the playhead', async ({
  page: p,
}) => {
  await start(p, 'Studio');
  await block(p);
  await object(p, 'Camera 01').click();
  await inspect(p, 'spatial');
  await button(p, '35 mm lens').click();
  const orbit = p.locator('#controls [data-act=space-orbit]');
  await orbit.click();
  await pickOption(field(p, 'target'), { label: 'Box' });
  await input(field(p, 'n'), '54');
  await input(field(p, 'turn'), '110');
  await button(p, 'Start').click();
  await expect(proof(p)).toHaveAttribute('data-frame', '0');
  const initial = await canvasState(proof(p));
  await button(p, 'End').click();
  await expect(proof(p)).toHaveAttribute('data-frame', '54');
  expect(await canvasState(proof(p))).not.toEqual(initial);
  await expect(p.locator('#timecode')).toHaveText('00:00:00:00');
  await confirm(p);
  const scene = await current(p);
  const cam = scene.layers.find((l) => l.type === 'camera')!,
    box = scene.layers.find((l) => l.name === 'Box')!;
  expect(cam.space).toMatchObject({ target: box.id, focusTarget: box.id, targetMode: 'Target' });
  expect(cam.props.x.keys).toHaveLength(16);
  expect(cam.props.x.keys.at(-1)?.f).toBe(54);
  await p.locator('#controls [data-act=space-dolly]').click();
  await input(field(p, 'n'), '12');
  await input(field(p, 'lens'), '62');
  await button(p, 'Middle').click();
  await expect(proof(p)).toHaveAttribute('data-frame', '6');
  await confirm(p);
  const zoomed = await current(p),
    result = zoomed.layers.find((l) => l.type === 'camera')!;
  expect(result.props.lens.keys.map((k) => k.v)).toEqual([35, 62]);
  expect(result.props.x.keys.filter((k) => k.f > 12)).toEqual(cam.props.x.keys.filter((k) => k.f > 12));
  await p.locator('#controls [data-act=space-animate]').click();
  await input(field(p, 'x'), '460');
  await button(p, 'End').click();
  await p.keyboard.press('Escape');
  expect(await current(p)).toEqual(zoomed);
  await pickOption(p.getByLabel('Projection', { exact: true }), 'Orthographic');
  await expect(p.locator('#controls [data-act=space-dolly]')).toHaveCount(0);
  await p.locator('#assets [aria-label="Lock Camera 01"]').click();
  await expect(orbit).toHaveCSS('pointer-events', 'none');
  await expect(p.locator('#controls')).toContainText('Locked · Click to unlock');
  await expect(dialog(p)).not.toBeVisible();
});

test('Scene tools: drag a real viewport motion key, hold its other axes, undo once and toggle the guide', async ({
  page: p,
}) => {
  await start(p);
  await block(p);
  await inspect(p, 'transform3');
  await button(p, 'Key selected transforms').click();
  await go(p, 20);
  await input(prop(p, 'x'), '600');
  await go(p, 0);
  await pickOption(p.getByLabel('Viewport 2'), 'Front');
  await button(p, 'Frame selection').click();
  const c = p.locator('[data-view=Front] canvas'),
    r = (await c.boundingBox())!;
  const hud = p.locator('[data-view=Front] [data-readout]');
  const y = r.y + r.height / 2;
  let x = r.x + 10;
  for (; x < r.x + r.width / 2; x += 5) {
    await p.mouse.move(x, y);
    if ((await hud.textContent())?.includes('F 20')) break;
  }
  await expect(hud).toContainText('Click to jump');
  await p.mouse.down();
  await p.mouse.move(x + 26, y + 28, { steps: 4 });
  await p.mouse.up();
  await expect(p.locator('#timecode')).toHaveText('00:00:00:20');
  const box = (await current(p)).layers.find((l) => l.name === 'Box')!;
  expect(box.props.y.keys[0]).toMatchObject({ f: 0, v: 408 });
  expect(box.props.y.keys[1].f).toBe(20);
  expect(box.props.y.keys[1].v).toBeGreaterThan(420);
  await p.keyboard.press('Control+z');
  await expect(prop(p, 'x')).toHaveValue('600');
  await expect(prop(p, 'y')).toHaveValue('408');
  const old = await canvasState(c);
  await button(p, '3D view tools').click();
  await p.locator('#popover [data-v=paths]').click();
  await expect.poll(() => canvasState(c)).not.toEqual(old);
});

test('Scene tools: save instance materials, pose and eased clip blend; reopen and inspect named rig ports', async ({
  page: p,
}) => {
  await start(p);
  await p.locator('#mediaInput').setInputFiles(ribbon());
  const tools = p.locator('#controls');
  await expect(tools).toContainText('3 bones · 2 clips');
  await tools.getByText('Orient…').click();
  await button(p, '75% height').click();
  await confirm(p);
  await tools.getByText('Materials…').click();
  await scalar(dialog(p).getByLabel('Slot tint'), '#399afc');
  await scalar(dialog(p).getByLabel('Metalness'), '65');
  await expect(dialog(p)).toContainText('1 override');
  await confirm(p);
  await inspect(p, 'bones3');
  await p.getByLabel('Find bone').fill('elb');
  await p.getByLabel('Find bone').press('Enter');
  expect(await comboValue(p.getByLabel('FK bone', { exact: true }))).toBe('1');
  await input(prop(p, 'bone1_rot'), '39');
  await tools.getByText('Save FK…').click();
  await input(field(p, 'val'), 'Reach');
  await confirm(p);
  await button(p, 'Apply & key').click();
  await go(p, 11);
  await input(prop(p, 'bone1_rot'), '1');
  await scalar(p.getByLabel('Pose blend'), '50');
  await button(p, 'Apply & key').click();
  await expect(prop(p, 'bone1_rot')).toHaveValue('20');
  await inspect(p, 'clip3');
  await pickOption(p.getByLabel('Clip B', { exact: true }), '1');
  await button(p, 'Crossfade clips').click();
  await input(field(p, 'span'), '10');
  await confirm(p);
  await go(p, 16);
  await expect(prop(p, 'clipBlend')).toHaveValue('50');
  const saved = await downloadProject(p),
    source = saved.file.project.scenes[saved.file.scene].layers.find((l) => l.space?.role === 'Model')!;
  expect(source.props.modelSize.v).toBe(612);
  expect(source.space?.slots?.[0]).toMatchObject({ color: '#399afc', metal: 65 });
  expect(source.space?.poses?.[0]).toEqual({ name: 'Reach', offsets: { bone1_rot: 39 } });
  expect(source.props.clipBlend.keys.map((k) => [k.f, k.v])).toEqual([
    [11, 0],
    [21, 100],
  ]);
  const original = await preview(p);
  await reload(p, saved.content);
  await expect.poll(() => preview(p)).toEqual(original);
  await button(p, 'Scene outliner').click();
  await object(p, 'ribbon').click();
  await inspect(p, 'spatial');
  await expect(tools).toContainText('Materials · 1');
  await inspect(p, 'bones3');
  await expect(p.getByLabel('Saved FK pose')).toContainText('Reach');
  await open(p, 'space-graph');
  await pickOption(field(p, 'kind'), 'ring');
  await expect(proof(p)).toHaveAttribute('data-frame', '16');
  await pickOption(field(p, 'kind'), 'selection');
  await confirm(p);
  const panel = p.locator('#node-properties');
  await expect(panel).toContainText('1 visible');
  await expect.poll(async () => (await canvasState(panel.locator('canvas'))).visible).toBeGreaterThan(50);
  for (const [name, kind, setting, value] of [
    ['Animation Clips', 'clip3D', 'a', 'Rise'],
    ['Material Slot', 'slot3D', 'slot', 'Material'],
    ['Blend FK Pose', 'pose3D', 'pose', 'Reach'],
    ['FK Pose', 'fk3D', 'bone', 'Elbow'],
  ]) {
    await addNode(p, name, kind);
    await panel.locator('[data-node-input=space] button').first().click();
    await p.locator('#popover button').filter({ hasText: 'ribbon.glb · Scene' }).click();
    await expect(panel.locator(`select[data-setting=${setting}]`)).toContainText(value);
  }
  await pickOption(panel.locator('[data-setting=bone]'), '1');
  await button(p, 'Add Render 3D').click();
  await expect(p.locator('[data-node-kind=render3D]')).toHaveCount(2);
  const graph = (await current(p)).layers.find((l) => l.nodeGraph)!.nodeGraph!;
  expect(
    graph.links.some(
      (w) =>
        w.from === graph.nodes.find((n) => n.kind === 'fk3D')!.id &&
        graph.nodes.some((n) => n.id === w.to && n.kind === 'render3D')
    )
  ).toBe(true);
});

test('Scene tools: inspect a generated object from the viewport, then match a graph shot without reframing prior frames', async ({
  page: p,
}) => {
  await start(p);
  await go(p, 47);
  await open(p, 'space-graph');
  await pickOption(field(p, 'kind'), 'globe3');
  await expect(field(p, 'name')).toHaveValue('Aurora globe');
  await pickOption(field(p, 'kind'), 'rail3');
  await expect(field(p, 'name')).toHaveValue('Lantern rail');
  await input(field(p, 'name'), 'Tile study');
  await pickOption(field(p, 'kind'), 'pulse3');
  await expect(field(p, 'name')).toHaveValue('Tile study');
  await confirm(p);
  const label = p.locator('#space-panel [data-shot]');
  await expect(label).toHaveText('Tile study · Camera');
  const earlier = await preview(p);
  await go(p, 48);
  await p.locator('#tabs [data-v=timeline]').click();
  const view = p.locator('[data-view=Camera] canvas'),
    r = (await view.boundingBox())!;
  await view.dblclick({ position: { x: r.width * 0.5, y: r.height * 0.515 } });
  const panel = p.locator('#node-properties');
  await expect(comboboxOf(panel.getByLabel('Inspect node'))).toHaveText('3D Grid');
  await expect(panel).toContainText('88 visible');
  await expect.poll(async () => (await canvasState(panel.locator('canvas'))).visible).toBeGreaterThan(1000);
  await button(p, 'Go to render').click();
  expect(await comboValue(panel.locator('[data-setting=stage]'))).toBe('Independent');
  await button(p, 'Select active camera').click();
  await expect(comboboxOf(panel.getByLabel('Inspect node'))).toHaveText('Orbit Camera');
  const angle = await preview(p);
  await button(p, 'Browse camera shots').click();
  await expect(field(p, 'action')).toHaveValue('match');
  await confirm(p);
  await expect(label).toHaveText('Shot 01');
  await expect.poll(() => preview(p)).toBe(angle);
  await go(p, 47);
  await expect(label).toHaveText('Tile study · Camera');
  await expect.poll(() => preview(p)).toBe(earlier);
  await p.keyboard.press('Control+m');
  await pickOption(field(p, 'format'), 'gif');
  await pickOption(field(p, 'range'), 'shot');
  await expect(p.locator('[data-export-shot]')).toHaveText('Tile study · Camera');
  await expect(p.locator('[data-export-info]')).toContainText('F 0–47');
  await p.keyboard.press('Escape');
  await go(p, 48);
  await p.locator('#space-panel [data-act=space-lighting]').click();
  await button(p, 'Neon split').click();
  await expect(checkboxOf(field(p, 'useGraph'))).toBeChecked();
  await confirm(p);
  await expect.poll(() => preview(p)).not.toBe(angle);
  const saved = await downloadProject(p),
    sc = saved.file.project.scenes[saved.file.scene];
  const render = sc.layers.find((l) => l.nodeGraph)?.nodeGraph?.nodes.find((n) => n.kind === 'render3D');
  expect(render?.values).toMatchObject({ stage: 'Timeline rig', cameraFrom: 48 });
  const lit = await preview(p);
  await p.keyboard.press('Control+z');
  await expect.poll(() => preview(p)).toBe(angle);
  await reload(p, saved.content);
  await expect(label).toHaveText('Shot 01');
  await expect.poll(() => preview(p)).toEqual(lit);
});

test('Scene tools: assemble a member graph from artwork and link a working view as a new camera', async ({
  page: p,
}) => {
  await button(p, 'Open 3D views').click();
  await button(p, 'Scene outliner').click();
  await button(p, 'Select multiple objects').click();
  for (const name of ['Scarf', 'Speed lines', 'Highway']) await object(p, name).click();
  await open(p, 'space-graph');
  await expect(field(p, 'kind')).toHaveValue('planes');
  await expect(dialog(p)).toContainText('Moves 4 unlocked sources');
  await confirm(p);
  await expect(p.locator('[data-node-kind=card3D]')).toHaveCount(4);
  await button(p, 'Cut to working view').click();
  await expect(dialog(p)).toContainText('Link & cut');
  await confirm(p);
  const project = await current(p),
    owner = project.layers.find((l) => l.nodeGraph)!;
  expect(project.layers.filter((l) => l.folder === owner.id).map((l) => l.id)).toEqual(['r', 's', 'v', 'h']);
  expect(project.layers.filter((l) => l.folder === owner.id).every((l) => !l.space)).toBe(true);
  await expect(p.locator('[data-shot]')).toHaveText('Shot 01');
  await go(p, 47);
  await expect(p.locator('[data-shot]')).toContainText('Parallax from artwork');
});

test('Scene tools: configure a render, proof a custom range, scrub and export a transparent PNG without seeking', async ({
  page: p,
}) => {
  await start(p, 'Studio');
  await block(p, 'Sphere');
  await go(p, 25);
  await button(p, 'Cut to working view').click();
  await p.locator('#space-panel [data-act=space-render]').click();
  await pickOption(field(p, 'shadowSize'), '512');
  await pickOption(field(p, 'output'), 'Unlit');
  await expect(button(p, 'Export look')).toHaveAttribute('aria-pressed', 'true');
  await confirm(p);
  expect((await current(p)).space).toMatchObject({ shadowSize: 512, output: 'Unlit' });
  const before = await preview(p);
  await p.keyboard.press('Control+m');
  await pickOption(field(p, 'format'), 'gif');
  const info = p.locator('[data-export-info]'),
    img = p.locator('#out-pic');
  await pickOption(field(p, 'range'), 'shot');
  await expect(info).toContainText('F 25–143');
  await pickOption(field(p, 'range'), 'custom');
  await input(field(p, 'from'), '56');
  await input(field(p, 'to'), '84');
  await expect(info).toContainText('29 frames');
  await button(p, 'Preview last frame').click();
  await expect(img).toHaveAttribute('data-frame', '84');
  await pickOption(field(p, 'format'), 'png');
  await pickOption(field(p, 'scale'), '0.25');
  await setChecked(field(p, 'noSky'), true);
  await button(p, 'Preview first frame').click();
  await expect(img).toHaveAttribute('data-frame', '0');
  await expect.poll(async () => (await canvasState(img)).visible).toBeGreaterThan(200);
  expect(
    await img.evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(5, 5, 1, 1).data[3])
  ).toBe(0);
  const file = await saveFile(p, () => confirm(p));
  expect(file.name).toMatch(/-0000\.png$/);
  expect(file.buffer.readUInt32BE(16)).toBe(480);
  expect(file.buffer.readUInt32BE(20)).toBe(204);
  expect(file.buffer[25]).toBe(6);
  await expect(p.locator('#timecode')).toHaveText('00:00:01:01');
  expect(await preview(p)).toBe(before);
});

test.describe('touch-friendly scene tools', () => {
  test.use({ hasTouch: true });
  test('Scene tools: start an animated rig from a node graph on a phone and return to the same graph', async ({
    page: p,
  }) => {
    await p.setViewportSize({ width: 390, height: 844 });
    await button(p, 'Open 3D views').tap();
    await open(p, 'space-graph');
    await pickOption(field(p, 'kind'), 'globe3');
    await confirm(p);
    await expect(p.locator('[data-node-kind=sphere3D]')).toHaveCount(1);
    await open(p, 'space-new');
    await button(p, 'Signal arm').tap();
    await confirm(p);
    await expect(p.locator('#layer-list [data-act=select-layer]')).toHaveCount(40);
    await expect(p.locator('#space-panel canvas')).toHaveCount(1);
    await button(p, 'Scene objects').tap();
    await pickOption(p.getByLabel('Filter scene objects'), 'Rigs');
    await object(p, 'Signal · Pole').tap();
    await p.locator('#library [data-act=space-inspect]').tap();
    await expect(p.locator('#controls')).toContainText('Shoulder');
    await p.keyboard.press('Escape');
    await p.setViewportSize({ width: 320, height: 615 });
    await open(p, 'space-lighting');
    await button(p, 'Golden hour').tap();
    const modal = dialog(p).locator('[role=dialog]');
    expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(dialog(p).locator('[type=submit]')).toBeInViewport();
    await button(p, 'Cancel').tap();
    await p.locator('#viewbar [data-act=scenes]').tap();
    await p.locator('#popover [data-act=scene-back]').tap();
    await expect(p.locator('[data-node-kind=sphere3D]')).toHaveCount(1);
    await expect(p.locator('[data-shot]')).toHaveText('Aurora globe · Camera');
  });
});

test('Scene tools: find spatial tools by keyboard, check a clean frame and cut from the Inspector', async ({
  page: p,
}) => {
  await start(p);
  await go(p, 14);
  const query = p.locator('#hot-search');
  await p.keyboard.press('Control+k');
  await query.fill('3d');
  const choice = p.locator('#hot-list [aria-current]');
  const first = await choice.innerText();
  await query.press('ArrowDown');
  await expect(choice).not.toHaveText(first);
  await query.fill('3d node graph');
  await expect(choice).toHaveText('Build 3D node graph…');
  await query.press('Enter');
  await expect(dialog(p)).toContainText('Starting graph');
  await pickOption(field(p, 'kind'), 'globe3');
  await confirm(p);
  const label = p.locator('#space-panel [data-shot]');
  await expect(label).toHaveText('Aurora globe · Camera');
  await p.keyboard.press('Shift+h');
  await expect(label).toBeHidden();
  await button(p, 'Clean camera preview').click();
  await expect(label).toBeVisible();
  await object(p, 'Camera 01').click();
  await inspect(p, 'spatial');
  await p.locator('#controls [data-act=camera-cut]').click();
  await expect(checkboxOf(field(p, 'useGraph'))).toBeChecked();
  await confirm(p);
  await expect(label).toHaveText('Camera 01');
  await go(p, 13);
  await expect(label).toHaveText('Aurora globe · Camera');
  await go(p, 14);
  await p.keyboard.press('Control+k');
  await query.fill('dolly zoom');
  await query.press('Enter');
  await expect(dialog(p)).toContainText('Subject distance');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+z');
  await expect(label).toHaveText('Aurora globe · Camera');
});
