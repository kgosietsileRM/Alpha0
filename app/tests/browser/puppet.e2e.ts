import { expect, test, type Page } from '@playwright/test';
import { canvasState, downloadProject, sceneFile, openStudio, go, card, newGraph, addNode, connectSockets, preset, changeNumber, inspect, drag, pickSettingValue, pickOption, setChecked, sliderNow, comboValue, comboboxOf } from './studio';
import type { Point, ProjectFile } from '@/model/types';
import type { GraphNode, Wire } from '@/nodes/types';
import { submitNewProject } from './project-wizard';

openStudio();
test.setTimeout(65000);
const controls = (p: Page) => p.locator('#controls');
const btn = (p: Page, name: string) => controls(p).getByRole('button', { name, exact: true }).first();
const field = (p: Page, name: string) => controls(p).getByLabel(name, { exact: true }).first();
const pageOf = (p: Page, name: string) => p.locator(`[data-rig-page=${name}]`).click();
const ok = (p: Page) => p.locator('#modal [type=submit]').click();
const tab = (p: Page, tool: string) => p.locator(`#canvas-tools [data-v=${tool}]`).click();
const pixels = async (p: Page) => (await canvasState(p.locator('#preview'))).hash;
const scene = (file: ProjectFile) => file.project.scenes[file.scene];
const readRig = async (p: Page) => scene((await downloadProject(p)).file).layers.find((l) => l.skeleton)!;
const mesh = async (p: Page) => (await readRig(p)).skeleton!.surfaces![0];
async function open(p: Page, id: 'walk' | 'fish' | 'arm') {
  await p.locator('[data-act=brand]').click();
  await p.locator('#popover [data-act=rig-examples]').click();
  await p.locator(`#popover [data-act=rig-example][data-v=${id}]`).click();
  await expect(controls(p)).toContainText('Bone rig');
  await expect(p.locator('[data-rig-page]')).toHaveCount(6);
}
async function stroke(p: Page, a: Point, b: Point, cancel = false) {
  const r = (await p.locator('#preview').boundingBox())!;
  const at = ([x, y]: Point): Point => [r.x + (r.width * x) / 960, r.y + (r.height * y) / 600];
  await p.mouse.move(...at(a));
  await p.mouse.down();
  await p.mouse.move(...at(b), { steps: 5 });
  if (cancel)
    await p.evaluate(() =>
      window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1 }))
    );
  await p.mouse.up();
}
async function restore(p: Page, buffer: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'Puppet.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#toast')).toContainText('Opened');
}
async function choose(p: Page, name: string) {
  await p.locator('#modal [name=val]').fill(name);
  await ok(p);
}

test('Painted puppet: proof is not a save or export, brush commit is sparse, pose time and undo are stable', async ({
  page: p,
}) => {
  await open(p, 'fish');
  await go(p, 7);
  const data = await mesh(p);
  expect(data.pins.length).toBe(1);
  expect(data.keys.length).toBe(3);
  const png = await sceneFile(p, 'png');
  await pickOption(field(p, 'Weight operation'), 'Subtract');
  const preview = p.locator('[data-weight-draft]');
  const paint = () => stroke(p, [376, 283], [322, 255]);
  await stroke(p, [376, 283], [322, 255], true);
  await expect(preview).toHaveCount(0);
  expect(await mesh(p)).toEqual(data);
  await paint();
  await expect(preview).toBeVisible();
  expect(await mesh(p)).toEqual(data);
  expect(await sceneFile(p, 'png')).toEqual(png);
  await btn(p, 'Discard strokes').click();
  await expect(preview).toHaveCount(0);
  expect(await mesh(p)).toEqual(data);
  await paint();
  await btn(p, 'Key frame 7').click();
  const after = await mesh(p);
  expect(after.weights).toEqual(data.weights);
  expect(after.keys.length).toBe(4);
  expect(after.keys.find((k) => k.f === 7)!.samples.length).toBeLessThan(data.weights.length);
  expect(await sceneFile(p, 'png')).not.toEqual(png);
  await p.keyboard.press('Control+z');
  expect(await mesh(p)).toEqual(data);
  await p.keyboard.press('Control+y');
  expect(await mesh(p)).toEqual(after);
  await go(p, 9);
  await paint();
  await expect(preview).toBeVisible();
  await go(p, 10);
  await expect(preview).toHaveCount(0);
  expect(await mesh(p)).toEqual(after);
  await paint();
  await btn(p, 'Rest weights').click();
  const base = await mesh(p);
  expect(base.weights).not.toEqual(after.weights);
  expect(base.keys).toEqual(after.keys);
  await p.locator('[data-rig-marker="7"][data-kind=weight]').click();
  await expect(p.locator('#timecode')).toHaveText('00:00:00:07');
  const saved = await downloadProject(p),
    image = await sceneFile(p, 'png');
  await restore(p, saved.content);
  expect(await sceneFile(p, 'png')).toEqual(image);
});

test('Painted puppet: pins, subdivision, silhouette and factor preview are reversible without edits to the original cel', async ({
  page: p,
}) => {
  await open(p, 'fish');
  const original = await readRig(p),
    initial = original.skeleton!.surfaces![0];
  expect(initial.pins.length).toBe(1);
  await btn(p, 'Pin').click();
  await stroke(p, [450, 320], [451, 320]);
  const pinned = await mesh(p);
  expect(pinned.pins).toHaveLength(2);
  await changeNumber(field(p, 'Mesh density'), 22);
  await btn(p, 'Subdivide').click();
  const more = await mesh(p);
  expect(more.steps).toBe(22);
  expect(more.rest.slice(0, pinned.rest.length)).toEqual(pinned.rest);
  expect(more.weights.slice(0, pinned.weights.length)).toEqual(pinned.weights);
  expect(more.pins).toEqual(pinned.pins);
  await p.keyboard.press('Control+z');
  expect(await mesh(p)).toEqual(pinned);
  await pickOption(field(p, 'Factor shape'), 'Sine');
  expect((await mesh(p)).factor).toBeUndefined();
  await btn(p, 'Apply factor').click();
  expect((await mesh(p)).factor?.shape).toBe('Sine');
  await p.keyboard.press('Control+z');
  expect(await mesh(p)).toEqual(pinned);
  await btn(p, 'Silhouette').click();
  await btn(p, 'Regenerate').click();
  const changed = await readRig(p),
    shape = changed.skeleton!.surfaces![0];
  expect(shape.kind).toBe('Silhouette');
  expect(shape.pins.map((pin) => shape.rest[pin.index])).toEqual(
    pinned.pins.map((pin) => pinned.rest[pin.index])
  );
  expect(changed.drawings).toEqual(original.drawings);
});

test('Mechanical arm: locked release, cancelled drags, planted reach, contact body and edge drag, rig-only transport', async ({
  page: p,
}) => {
  await open(p, 'arm');
  const original = await readRig(p),
    first = await pixels(p);
  const arm = () => stroke(p, [627, 205], [561, 141]);
  await setChecked(field(p, 'Locked'), true);
  const frozen = await pixels(p);
  await arm();
  expect(await pixels(p)).toBe(frozen);
  await setChecked(field(p, 'Locked'), false);
  await field(p, 'Locked').blur();
  expect(await pixels(p)).toBe(first);
  await stroke(p, [627, 205], [561, 141], true);
  expect((await readRig(p)).props).toEqual(original.props);
  expect(await pixels(p)).toBe(first);
  await arm();
  expect((await readRig(p)).props).not.toEqual(original.props);
  expect(await pixels(p)).not.toBe(first);
  await p.keyboard.press('Control+z');
  expect(await pixels(p)).toBe(first);
  const bar = p.locator('[data-magnet-bar]').first();
  await expect(bar).toBeVisible();
  await drag(p, bar, 44, 0);
  const timing = (await readRig(p)).skeleton!.magnets![0].span!;
  expect(timing.start).toBeGreaterThan(0);
  expect(timing.end - timing.start).toBe(59);
  await drag(p, bar.locator('[data-contact-edge=end]'), -46, 0);
  expect((await readRig(p)).skeleton!.magnets![0].span!.end).toBeLessThan(timing.end);
  await pageOf(p, 'Motion');
  await btn(p, 'Rig only').click();
  const proof = p.locator('canvas[data-rig-monitor]');
  await expect(proof).toBeVisible();
  const preview = await canvasState(proof);
  expect(preview.visible).toBeGreaterThan(10);
  await btn(p, 'Next pose').click();
  await expect.poll(async () => (await canvasState(proof)).hash).not.toBe(preview.hash);
  await expect(p.locator('#timecode')).toHaveText('00:00:00:00');
  await btn(p, 'Scene').click();
});

test('Walking character: independent face keys, partial holds, turnaround art, named poses and arc changes', async ({
  page: p,
}) => {
  await open(p, 'walk');
  await go(p, 4);
  await pageOf(p, 'Face');
  const before = await pixels(p);
  await btn(p, 'Surprised').click();
  await btn(p, 'Key face & blink').click();
  expect(await pixels(p)).not.toBe(before);
  await btn(p, 'Capture view').click();
  await choose(p, 'Close up');
  await expect(comboboxOf(field(p, 'Turnaround view'))).toHaveText('Close up');
  await setChecked(field(p, 'Pack'), false);
  await pageOf(p, 'Parts');
  await btn(p, 'Capture symbol').click();
  await choose(p, 'Swap');
  await pickOption(field(p, 'Part symbol'), { label: 'Swap' });
  const design = (await readRig(p)).skeleton!;
  const view = design.views!.at(-1)!;
  expect(view.hidden).toHaveLength(1);
  expect(Object.values(view.swaps)).toEqual([design.symbols![0].id]);
  expect(design.parts!.some((t) => t.symbol)).toBe(false);
  await go(p, 6);
  await pageOf(p, 'Motion');
  await btn(p, 'Capture pose').click();
  await choose(p, 'Passing');
  await expect(btn(p, 'Passing')).toBeVisible();
  await btn(p, 'Delete Passing').click();
  await expect(btn(p, 'Passing')).toHaveCount(0);
  await go(p, 8);
  await setChecked(field(p, 'Hold new keys'), true);
  await btn(p, 'Key selected').click();
  const rig = await readRig(p),
    entries = Object.entries(rig.props).flatMap(([k, t]) =>
      t.keys.filter((q) => q.f === 8).map((q) => [k, q.e])
    );
  expect(entries.length).toBeGreaterThan(1);
  expect(entries.length).toBeLessThan(15);
  expect(entries.every(([k, e]) => k !== 'j2_face' && e === 'Hold')).toBe(true);
  await expect(p.locator('[data-arc-preview]')).toBeVisible();
  await setChecked(field(p, 'Preview on rig'), true);
  const compare = p.locator('canvas[data-arc-monitor]');
  expect((await canvasState(compare)).visible).toBeGreaterThan(10);
  await btn(p, 'Before').click();
  await expect(compare).toHaveAttribute('aria-label', /Before/);
  await btn(p, 'After').click();
  expect((await readRig(p)).props).toEqual(rig.props);
  await btn(p, 'Apply Clean Up').click();
  const clean = await readRig(p);
  expect(Object.values(clean.props).some((t) => t.keys.some((k) => k.arc))).toBe(true);
  await p.keyboard.press('Control+z');
  expect((await readRig(p)).props).toEqual(rig.props);
});

test('Character asset: local scene keys on a second instance share the master artwork and relink cleanly', async ({
  page: p,
}) => {
  await open(p, 'arm');
  await p.keyboard.press('Escape');
  await p.locator('.lane [data-act=asset-create]').first().click();
  await ok(p);
  await expect(p.locator('[data-instance-motion]')).toBeVisible();
  await p.locator('#controls [data-act=asset-copy]').click();
  const shared = await sceneFile(p, 'png');
  await btn(p, 'Make motion independent').click();
  await expect(field(p, 'Instance pose channel')).toBeVisible();
  expect((await sceneFile(p, 'png')).equals(shared)).toBe(true);
  await go(p, 18);
  await btn(p, 'Key instance pose').click();
  const { file, content } = await downloadProject(p),
    sc = scene(file),
    copies = sc.layers.filter((l) => l.child),
    local = copies.find((l) => l.localMotion)!;
  expect(copies.length).toBe(2);
  expect(copies[0].child).toBe(copies[1].child);
  expect(local.skeleton).toBeUndefined();
  expect(
    Object.values(local.localMotion![0].channels).every((k) => local.props[k].keys.some((t) => t.f === 18))
  ).toBe(true);
  expect(copies.filter((l) => l.localMotion)).toHaveLength(1);
  await btn(p, 'Relink motion').click();
  await ok(p);
  expect(scene((await downloadProject(p)).file).layers.every((l) => !l.localMotion)).toBe(true);
  await restore(p, content);
  expect(scene((await downloadProject(p)).file).layers.filter((l) => l.localMotion)).toHaveLength(1);
});

test('2D Rig nodes: library, indexed inputs, isolated joint preview, explicit artwork output and preset', async ({
  page: p,
}) => {
  await newGraph(p);
  const before = await sceneFile(p, 'png');
  await p.keyboard.press('Shift+a');
  await p.locator('#popover').getByRole('button', { name: '2D Rig', exact: true }).click();
  await expect(p.locator('#popover [data-kind^=rig][data-kind$="2"]')).toHaveCount(22);
  await p.locator('#popover [data-kind=rigPreset2]').click();
  const box = p.locator('#node-properties');
  await expect(box.locator('[data-rig-probe]')).toContainText('5 bones');
  await addNode(p, 'FK pose', 'rigTurn2');
  await p.keyboard.press('f');
  await connectSockets(p, 'rigPreset2', 'rig', 'rigTurn2', 'rig');
  await card(p, 'rigTurn2').locator('header strong').click();
  await pickSettingValue(box.locator('[data-setting=joint]'), '2');
  await changeNumber(box.locator('[data-setting=rotation]'), 42);
  await expect(box.locator('[data-rig-probe]')).toContainText('Link 3');
  expect((await sceneFile(p, 'png')).equals(before)).toBe(true);
  await preset(p, 'Drawing arm');
  await expect(card(p, 'rigIK2')).toBeVisible();
  const after = await sceneFile(p, 'png');
  expect(after.equals(before)).toBe(false);
  await card(p, 'geometryOut').locator('header strong').click();
  await p.keyboard.press('m');
  expect((await sceneFile(p, 'png')).equals(before)).toBe(true);
});

test('2D Rig nodes: Rig Output drives editable native bone limits, Protect and Offset without overwriting the source', async ({
  page: p,
}) => {
  await open(p, 'fish');
  await p.keyboard.press('Escape');
  const data = await downloadProject(p),
    sc = scene(data.file),
    fish = sc.layers[0];
  const before = await sceneFile(p, 'png');
  // Get a real graph container through the public command, then reopen the project with its member branch.
  await newGraph(p);
  const modern = (await downloadProject(p)).file,
    group = scene(modern).layers.find((l) => l.nodeGraph)!;
  fish.folder = group.id;
  sc.layers.unshift(group);
  const nodes: GraphNode[] = [
    { id: 'input', kind: 'rigSource2', x: 0, y: 0, values: { layer: fish.id } },
    { id: 'turn', kind: 'rigTurn2', x: 280, y: 0, values: { joint: 2, rotation: -35, mode: 'Set' } },
    { id: 'out', kind: 'rigOut2', x: 560, y: 0, values: { layer: fish.id } },
  ];
  const links: Wire[] = [
    { from: 'input', output: 'rig', to: 'turn', input: 'rig' },
    { from: 'turn', output: 'rig', to: 'out', input: 'rig' },
  ];
  group.nodeGraph = { version: 1, nodes, links };
  await restore(p, Buffer.from(JSON.stringify(data.file)));
  const driven = await sceneFile(p, 'png');
  expect(driven.equals(before)).toBe(false);
  await p.locator(`#layer-list [data-act=select-layer][data-l="${fish.id}"]`).click();
  await inspect(p, 'bone2');
  await pickOption(field(p, 'Active bone'), { label: 'Tail' });
  await expect(controls(p)).toContainText('turn is protected');
  await pickOption(field(p, 'Joint driver'), 'Offset');
  await expect(controls(p)).toContainText('drag to add a correction');
  const trim = controls(p).locator('[data-num$=_trim]');
  await changeNumber(trim, 18);
  expect((await sceneFile(p, 'png')).equals(driven)).toBe(false);
  await btn(p, 'Reset offset').click();
  const saved = await readRig(p);
  expect(saved.skeleton!.bones[2].driver).toBe('Offset');
  expect(saved.props['j2_' + fish.skeleton!.bones[2].id + '_turn']).toEqual(
    fish.props['j2_' + fish.skeleton!.bones[2].id + '_turn']
  );
  expect((await sceneFile(p, 'png')).equals(driven)).toBe(true);
});
test('Bone authoring: fit the humanoid, set limits, place pivot and centre, then undo the complete edit', async ({
  page: p,
}) => {
  await p.keyboard.press('Control+n');
  await submitNewProject(p);
  await p.locator('#topbar [data-act=new-layer][data-v=drawing]').click();
  await tab(p, 'shape');
  await stroke(p, [322, 83], [653, 537]);
  await inspect(p, 'bone2');
  await btn(p, 'Humanoid').click();
  await field(p, 'Active bone').click();
  await expect(p.getByRole('option')).toHaveCount(15);
  await p.keyboard.press('Escape');
  await changeNumber(field(p, 'Minimum angle'), -15);
  await changeNumber(field(p, 'Maximum angle'), 20);
  await changeNumber(controls(p).locator('[data-num$=_turn]').first(), 79);
  await pickOption(field(p, 'Rotation swing'), 'Soft');
  await changeNumber(field(p, 'Joint softness'), 0.33);
  await controls(p).locator('summary').filter({ hasText: 'Pivot, centre' }).click();
  await btn(p, 'Set pivot').click();
  await stroke(p, [489, 351], [489, 351]);
  await btn(p, 'Set centre').click();
  await stroke(p, [481, 282], [481, 282]);
  const l = await readRig(p),
    root = l.skeleton!.bones[0];
  expect(root.limits).toEqual([-15, 20]);
  expect(root.pivot).toBeDefined();
  expect(root.centre).toBeDefined();
  expect(root.swing).toBe('Soft');
  expect(l.props[`j2_${root.id}_turn`].v).toBe(20);
  await p.keyboard.press('Control+z');
  expect((await readRig(p)).skeleton!.bones[0].centre).toBeUndefined();
});

test('Mechanical arm: drag an unreachable diamond back, release a free tip and hold only its contacts', async ({
  page: p,
}) => {
  await open(p, 'arm');
  const original = await readRig(p),
    base = original.skeleton!.bones[0],
    elbow = original.skeleton!.bones[1],
    magnet = original.skeleton!.magnets![0];
  const x = `j2_m_${magnet.id}_x`,
    shoulder = `j2_${base.id}_turn`,
    arm = `j2_${elbow.id}_turn`;
  await stroke(p, [677, 221], [901, 64]);
  const far = await readRig(p);
  expect(far.props[x].keys[0].v).toBeGreaterThan(385);
  await stroke(p, [901, 64], [610, 290]);
  const close = await readRig(p);
  expect(close.props[x].keys[0].v).toBeLessThan(159);
  await p.keyboard.press('Control+z');
  await p.keyboard.press('Control+z');
  await setChecked(field(p, 'Free on mouse-up'), true);
  await stroke(p, [622, 206], [529, 257]);
  const free = await readRig(p);
  expect(free.props[arm]).not.toEqual(original.props[arm]);
  expect(free.props[shoulder]).not.toEqual(original.props[shoulder]);
  expect(free.props[x]).toEqual(original.props[x]);
  await p.keyboard.press('Control+z');
  const reset = await readRig(p);
  expect(reset.props).toEqual(original.props);
  await setChecked(field(p, 'Free on mouse-up'), false);
  await go(p, 6);
  await pageOf(p, 'Motion');
  await setChecked(field(p, 'Hold new keys'), true);
  await btn(p, 'Key selected contacts').click();
  const keyed = await readRig(p);
  const keys = Object.entries(keyed.props).flatMap(([k, t]) =>
    t.keys.filter((a) => a.f === 6).map((a) => [k, a.e])
  );
  expect(keys.length).toBe(4);
  expect(keys.every(([k, e]) => k.startsWith(`j2_m_${magnet.id}_`) && e === 'Hold')).toBe(true);
  await btn(p, 'Toggle hold · selected').click();
  const toggled = await readRig(p);
  expect(toggled.props[x].keys.find((k) => k.f === 6)!.e).toBe('Linear');
  expect(toggled.props[arm]).toEqual(original.props[arm]);
  expect(toggled.props[`j2_m_${magnet.id}_on`].keys[0].e).toBe('Hold');
});

test('Character art: bitmap alpha, silhouette binding and view-specific replacements keep independent pins and registration', async ({
  page: p,
}) => {
  const data = await p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 360;
    c.height = 200;
    const g = c.getContext('2d')!;
    g.fillStyle = '#91ead7';
    g.fillRect(10, 21, 147, 158);
    g.fillRect(205, 21, 145, 158);
    g.clearRect(70, 69, 48, 60);
    return c.toDataURL().split(',')[1];
  });
  await p
    .locator('#mediaInput')
    .setInputFiles({ name: 'Split.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') });
  await expect(p.getByText(/Split/).first()).toBeVisible();
  await open(p, 'arm');
  await pageOf(p, 'Parts');
  await controls(p).locator('[data-act=rig-unbind]').first().click();
  await btn(p, 'Add part').click();
  await expect(comboboxOf(field(p, 'Design part'))).toContainText('Forearm · Mesh');
  await controls(p).locator('summary').filter({ hasText: 'Style & texture' }).click();
  await pickOption(field(p, 'Part texture'), { index: 1 });
  await changeNumber(field(p, 'Texture angle'), 14);
  await changeNumber(field(p, 'Part opacity'), 87);
  const design = await sceneFile(p, 'png');
  await btn(p, 'Edit skin').click();
  await expect(comboboxOf(field(p, 'Mesh target'))).toHaveText('Forearm');
  await btn(p, 'Silhouette').click();
  await btn(p, 'Bind mesh').click();
  await btn(p, 'Pin').click();
  await stroke(p, [451, 349], [451, 349]);
  const rig = (await readRig(p)).skeleton!,
    part = rig.parts!.find((t) => t.kind === 'Mesh')!,
    s = rig.surfaces![0];
  expect(part.texture?.rotation).toBe(14);
  expect(part.opacity).toBeCloseTo(0.87);
  expect(s.pins.length).toBe(1);
  expect(s.mask!.runs.length).toBeGreaterThan(400);
  expect(s.layer).toBe(part.layer);
  expect(s.kind).toBe('Silhouette');
  await pageOf(p, 'Face');
  await btn(p, 'Capture view').click();
  await choose(p, 'Inspect');
  await pageOf(p, 'Parts');
  await pickOption(field(p, 'Design part'), part.layer);
  await pickOption(field(p, 'Symbol source'), { label: 'Lift column' });
  await btn(p, 'Capture symbol').click();
  await choose(p, 'Spare');
  await pickOption(field(p, 'Part symbol'), { label: 'Spare' });
  await btn(p, 'Edit skin').click();
  await btn(p, 'Bind mesh').click();
  await btn(p, 'Pin').click();
  await stroke(p, [320, 249], [320, 249]);
  const alt = await readRig(p),
    skins = alt.skeleton!.surfaces!;
  expect(skins).toHaveLength(2);
  expect(skins[0]).toEqual(s);
  expect(skins[1].symbol).toEqual(alt.skeleton!.symbols![0].id);
  expect(skins[1].pins.length).toBe(1);
  expect(skins[1].box).not.toEqual(s.box);
  expect(alt.skeleton!.parts!.find((t) => t.layer === part.layer)!.registration).toEqual(part.registration);
  const last = await sceneFile(p, 'png');
  expect(last.equals(design)).toBe(false);
  await pageOf(p, 'Face');
  await pickOption(field(p, 'Turnaround view'), '');
  await pageOf(p, 'Skin');
  await expect(controls(p)).toContainText('Silhouette skin');
  const stored = await downloadProject(p),
    image = await sceneFile(p, 'png');
  await restore(p, stored.content);
  expect((await sceneFile(p, 'png')).equals(image)).toBe(true);
});

test('2D Rig nodes: silhouette reads actual drawing alpha and bends pixels only through Image Output', async ({
  page: p,
}) => {
  await newGraph(p);
  const { file } = await downloadProject(p),
    sc = scene(file),
    g = sc.layers.find((l) => l.nodeGraph)!;
  sc.layers = [g];
  sc.w = 480;
  sc.h = 360;
  g.props.x.v = 240;
  g.props.y.v = 180;
  file.project.media = [];
  const node = (
    id: string,
    kind: GraphNode['kind'],
    x: number,
    y: number,
    values: GraphNode['values'] = {}
  ): GraphNode => ({ id, kind, x, y, values });
  const wire = (from: string, output: string, to: string, input = output): Wire => ({
    from,
    output,
    to,
    input,
  });
  const nodes = [
    node('src', 'drawEllipse', 0, 400, { width: 320, height: 190 }),
    node('fill', 'drawGradient', 300, 400, {
      x: -130,
      y: 0,
      endX: 130,
      endY: 0,
      color: '#ff0000',
      secondary: '#0000ff',
    }),
    node('base', 'rigPreset2', 0, 0, { preset: 'Chain', count: 2, w: 320, h: 190 }),
    node('bind', 'rigMesh2', 600, 0, { mode: 'Silhouette', w: 350, h: 220, steps: 12 }),
    node('turn', 'rigTurn2', 900, 0, { joint: 1, rotation: 48, mode: 'Set' }),
    node('bend', 'rigSkin2', 1200, 80),
    node('finish', 'imageOut', 1500, 80),
  ];
  const links = [
    wire('src', 'geometry', 'fill'),
    wire('fill', 'image', 'bind'),
    wire('base', 'rig', 'bind'),
    wire('bind', 'rig', 'turn'),
    wire('turn', 'rig', 'bend'),
    wire('fill', 'image', 'bend'),
  ];
  g.nodeGraph = { version: 1, nodes, links };
  async function coverage() {
    await restore(p, Buffer.from(JSON.stringify(file)));
    const png = await sceneFile(p, 'png');
    return p.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const q = c.getContext('2d')!;
      q.drawImage(img, 0, 0);
      const px = q.getImageData(0, 0, c.width, c.height).data;
      let area = 0,
        y = 0;
      for (let i = 0; i < px.length; i += 4)
        if (px[i + 3] > 110) {
          area++;
          y += Math.floor(i / 4 / c.width);
        }
      return { area, centre: y / (area || 1) };
    }, png.toString('base64'));
  }
  expect((await coverage()).area).toBe(0);
  links.push(wire('bend', 'image', 'finish'));
  const curled = await coverage();
  expect(curled.area).toBeGreaterThan(24500);
  expect(curled.centre).toBeGreaterThan(187);
  nodes[4].values.rotation = 0;
  const rest = await coverage();
  expect(rest.area).toBeGreaterThan(40900);
  expect(Math.abs(rest.centre - 180)).toBeLessThan(3);
});

async function screenPoint(p: Page, [x, y]: Point): Promise<Point> {
  const r = (await p.locator('#preview').boundingBox())!;
  return [r.x + (x * r.width) / 960, r.y + (y * r.height) / 600];
}
const overlay = async (p: Page) => (await canvasState(p.locator('#overlay'))).hash;

test('Bone authoring: rest handles move a connected hinge without rewriting pose tracks and cancel as one edit', async ({
  page: p,
}) => {
  await open(p, 'arm');
  await tab(p, 'rest');
  const old = await readRig(p);
  await p.mouse.move(...(await screenPoint(p, [411, 140])));
  await expect(p.locator('#rig-hint')).toContainText('Start');
  await expect(p.locator('#rig-halo')).toBeVisible();
  await stroke(p, [411, 140], [455, 195], true);
  expect((await readRig(p)).skeleton).toEqual(old.skeleton);
  await stroke(p, [411, 140], [455, 195]);
  const edited = await readRig(p),
    bones = edited.skeleton!.bones;
  expect(bones[0].b).toEqual(bones[1].a);
  expect(bones[1].a[0]).toBeCloseTo(-25, 0);
  expect(edited.props).toEqual(old.props);
  await p.keyboard.press('Control+z');
  expect((await readRig(p)).skeleton).toEqual(old.skeleton);
  await setChecked(field(p, 'Link touching joints'), false);
  await stroke(p, [411, 140], [455, 195]);
  const loose = (await readRig(p)).skeleton!.bones;
  expect(loose[0].b).toEqual(old.skeleton!.bones[0].b);
  expect(loose[1].a).not.toEqual(loose[0].b);
});

test('Painted puppet: weight sampler, movable pins, isolated volume previews and heatmap are reversible', async ({
  page: p,
}) => {
  await open(p, 'fish');
  const old = await mesh(p);
  const png = await sceneFile(p, 'png');
  const pos = await screenPoint(p, [306, 236]);
  await p.mouse.move(...pos);
  await expect(p.locator('#rig-hint')).toContainText(/Tail.*Add · \d+%/);
  await p.keyboard.down('Alt');
  await expect(p.locator('#rig-hint')).toContainText('Sample');
  await p.mouse.click(...pos);
  await p.keyboard.up('Alt');
  expect(await comboValue(field(p, 'Weight operation'))).toBe('Replace');
  expect(await sliderNow(field(p, 'Replace weight'))).toBeGreaterThan(0.5);
  await expect(p.locator('[data-weight-draft]')).toHaveCount(0);
  const heat = await overlay(p);
  await setChecked(field(p, 'Heatmap'), false);
  expect(await overlay(p)).not.toBe(heat);
  await btn(p, 'Pin').click();
  await p.mouse.move(...(await screenPoint(p, [650, 271])));
  await expect(p.locator('#rig-hint')).toContainText('Drag to move');
  await stroke(p, [650, 271], [524, 327], true);
  expect(await mesh(p)).toEqual(old);
  await stroke(p, [650, 271], [524, 327]);
  const moved = await mesh(p);
  expect(moved.pins.length).toBe(1);
  expect(moved.pins[0].index).not.toBe(old.pins[0].index);
  expect(moved.pins[0].strength).toBe(1);
  await btn(p, 'Unpin').click();
  await stroke(p, [40, 40], [40, 40]);
  expect((await mesh(p)).pins).toEqual(moved.pins);
  await p.keyboard.press('Control+z');
  expect(await mesh(p)).toEqual(old);
  expect((await sceneFile(p, 'png')).equals(png)).toBe(true);
  await go(p, 16);
  const frame = await sceneFile(p, 'png'),
    before = await pixels(p);
  const volume = field(p, 'Preserve volume');
  await volume.focus();
  await volume.press('Home');
  await volume.blur();
  expect(await sliderNow(volume)).toBe(0);
  await expect(p.locator('#timecode')).toHaveText('00:00:00:16');
  expect(await pixels(p)).not.toBe(before);
  expect((await sceneFile(p, 'png')).equals(frame)).toBe(true);
  expect(await mesh(p)).toEqual(old);
  await btn(p, 'Apply factor').click();
  expect((await mesh(p)).volume).toBe(0);
  expect((await sceneFile(p, 'png')).equals(frame)).toBe(false);
  await p.keyboard.press('Control+z');
  expect(await mesh(p)).toEqual(old);
});

test('Mechanical arm: solved trails seek a key, never enter export, and scene plants keep the target tracks', async ({
  page: p,
}) => {
  await open(p, 'arm');
  const before = await readRig(p),
    clean = await sceneFile(p, 'png');
  const old = await overlay(p);
  await p.locator('[data-act=rig-trails]').click();
  expect(await overlay(p)).not.toBe(old);
  expect((await sceneFile(p, 'png')).equals(clean)).toBe(true);
  await pageOf(p, 'Motion');
  await expect(field(p, 'Motion trails')).toBeChecked();
  await changeNumber(field(p, 'Frames on either side'), 20);
  await changeNumber(field(p, 'Trail step'), 4);
  const where = await screenPoint(p, [711, 281]); // frame 16: solved target (231,-19) relative to the arm
  await p.keyboard.down('Control');
  await p.mouse.move(...where);
  await expect(p.locator('#rig-hint')).toContainText('Frame 16');
  await p.mouse.click(...where);
  await p.keyboard.up('Control');
  await expect(p.locator('#timecode')).toHaveText('00:00:00:16');
  await pageOf(p, 'Magnets');
  await btn(p, 'Plant in scene').click();
  await changeNumber(field(p, 'Smooth landing frames'), 4);
  await expect(p.locator('[data-contact-in]')).toHaveCount(1);
  const planted = await readRig(p),
    m = planted.skeleton!.magnets![0];
  expect(m.plant![0]).toBeCloseTo(711, 3);
  expect(m.plant![1]).toBeCloseTo(281, 3);
  expect(m.span!.attack).toBe(4);
  expect(planted.props).toEqual(before.props);
  await go(p, 28);
  await p.mouse.move(...where);
  await expect(p.locator('#rig-hint')).toContainText('Plant · On target');
  await p.keyboard.down('Shift');
  await stroke(p, [711, 281], [670, 273]);
  await p.keyboard.up('Shift');
  const changed = await readRig(p),
    pin = changed.skeleton!.magnets![0].plant!;
  expect(pin[1]).toBeCloseTo(281, 3);
  expect(pin[0]).toBeCloseTo(670, 0);
  expect(changed.props).toEqual(before.props);
  await btn(p, 'Release plant').click();
  const free = await readRig(p);
  expect(free.skeleton!.magnets![0].plant).toBeUndefined();
  expect(free.props).toEqual(before.props);
});

test('Painted puppet: choose pose transition and close a loop seam without baking or modifying the source keys', async ({
  page: p,
}) => {
  await open(p, 'fish');
  await pageOf(p, 'Motion');
  await pickOption(field(p, 'Selected pose transition'), { label: 'Linear' });
  await changeNumber(field(p, 'Loop end'), 33);
  await setChecked(field(p, 'Motion trails'), true);
  await field(p, 'Motion trails').blur();
  const meter = p.locator('[data-seam-gap]');
  expect(parseFloat((await meter.textContent())!)).toBeGreaterThan(1);
  const before = await readRig(p),
    tail = before.skeleton!.bones[2];
  expect(before.props[`j2_${tail.id}_turn`].keys[0].e).toBe('Linear');
  await changeNumber(field(p, 'Loop blend frames'), 6);
  await expect(meter).toHaveText('0.0 px');
  const saved = await downloadProject(p),
    l = scene(saved.file).layers.find((t) => t.skeleton)!;
  expect(l.skeleton!.loop?.blend).toBe(6);
  expect(l.props).toEqual(before.props);
  await go(p, 30);
  const after = await sceneFile(p, 'png');
  await restore(p, saved.content);
  await go(p, 30);
  expect((await sceneFile(p, 'png')).equals(after)).toBe(true);
});

test('2D Rig nodes: pick a named link, drag FK, cancel, then connect one explicit Rig Output', async ({
  page: p,
}) => {
  await newGraph(p, 'r');
  const before = await sceneFile(p, 'png');
  await addNode(p, 'Skeleton', 'rigPreset2');
  const box = p.locator('#node-properties');
  await box.locator('[data-probe-bone="2"]').click();
  await expect(box.locator('[data-rig-reading]')).toContainText('Link 3');
  await addNode(p, 'FK pose', 'rigTurn2');
  await expect(box).toContainText('Choose rig source');
  await p.keyboard.press('f');
  await connectSockets(p, 'rigPreset2', 'rig', 'rigTurn2', 'rig');
  await card(p, 'rigTurn2').locator('header strong').click();
  await expect(box.locator('[data-rig-route]')).toContainText('Preview only');
  await box.locator('[data-probe-bone="2"]').click();
  expect(await comboValue(box.locator('[data-setting=joint]'))).toBe('2');
  expect(await comboValue(box.getByLabel('Preview bone'))).toBe('2');
  const handle = box.locator('[data-probe-grip=angle]');
  await handle.scrollIntoViewIfNeeded();
  const q = (await handle.boundingBox())!;
  const x = q.x + q.width / 2,
    y = q.y + q.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x - 11, y + 34, { steps: 4 });
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await expect(box.locator('[data-setting=rotation]')).toHaveValue('0');
  await drag(p, handle, -11, 34);
  expect(Math.abs(Number(await box.locator('[data-setting=rotation]').inputValue()))).toBeGreaterThan(10);
  expect((await sceneFile(p, 'png')).equals(before)).toBe(true);
  await box.locator('[data-add-rig-output]').click();
  await expect(card(p, 'rigOut2')).toBeVisible();
  const graph = scene((await downloadProject(p)).file).layers.find((l) => l.nodeGraph)!.nodeGraph!;
  const out = graph.nodes.find((n) => n.kind === 'rigOut2')!;
  expect(out.values.layer).toBe('r');
  expect(graph.links.some((w) => w.to === out.id && w.input === 'rig')).toBe(true);
  await expect(box.locator('[data-rig-route]')).toContainText('Connected');
  await p.keyboard.press('Control+z');
  await expect(card(p, 'rigOut2')).toHaveCount(0);
  expect((await sceneFile(p, 'png')).equals(before)).toBe(true);
});

test('2D Rig nodes: IK grip edits the open axis only, protects the wire and finds a muted downstream output', async ({
  page: p,
}) => {
  await newGraph(p);
  await preset(p, 'Drawing arm');
  await p.keyboard.press('Tab');
  const box = p.locator('#node-properties');
  await card(p, 'rigIK2').locator('header strong').click();
  const grip = box.locator('[data-probe-grip=goal]');
  await grip.scrollIntoViewIfNeeded();
  await expect(box.locator('[data-probe-bone="0"]')).toHaveAttribute('aria-disabled', 'true');
  await expect(box).toContainText('Y wired');
  await box.locator('[data-setting=joint]').locator('[role="combobox"]').click();
  await expect(box.locator('[role="option"][data-value="0"]')).toBeDisabled();
  await p.keyboard.press('Escape');
  const value = () => box.locator('[data-setting=x]').inputValue();
  const q = await value();
  await drag(p, grip, -24, 21);
  expect(await value()).not.toBe(q);
  await expect(card(p, 'rigIK2').locator('[data-port=y][data-socket=in]')).toHaveAttribute(
    'data-wired',
    'true'
  );
  await expect(box.locator('[data-rig-route=connected]')).toContainText('Geometry Output');
  await box.locator('[data-rig-route] button').click();
  await box.getByLabel('Mute selected node').click();
  await card(p, 'rigIK2').locator('header strong').click();
  await expect(box.locator('[data-rig-route=blocked]')).toContainText('Muted');
  await box.locator('[data-rig-route] button').click();
  await box.getByLabel('Enable selected node').click();
  await card(p, 'rigIK2').locator('header strong').click();
  await expect(box.locator('[data-rig-route=connected]')).toContainText('Geometry Output');
});

test('Walking character: find the planted step, keep a shin in place on the next cycle, then release to its old track', async ({
  page: p,
}) => {
  await open(p, 'walk');
  const prev = await readRig(p);
  await btn(p, 'Go to full contact · 16').click();
  await expect(p.locator('#timecode')).toHaveText('00:00:00:16');
  await btn(p, 'Plant in scene').click();
  const byAxis = (name: string) => field(p, `Plant position ${name}`);
  const here: Point = [Number(await byAxis('X').inputValue()), Number(await byAxis('Y').inputValue())];
  expect(here[0]).toBeCloseTo(470.818, 2);
  expect(here[1]).toBeCloseTo(498, 2);
  await expect(p.locator('[data-magnet-bar]').filter({ hasText: 'Plant' })).toHaveCount(1);
  await setChecked(field(p, 'Locked'), true);
  await expect(byAxis('X')).toBeDisabled();
  await expect(btn(p, 'Release plant')).toBeDisabled();
  await field(p, 'Locked').blur();
  await p.keyboard.press('Control+z');
  await expect(byAxis('X')).toBeEnabled();
  for (const f of [19, 42]) {
    await go(p, f);
    await p.mouse.move(...(await screenPoint(p, here)));
    await expect(p.locator('#rig-hint')).toContainText(/Near shin.*Plant · On target/);
    await expect(p.locator('[data-contact-envelope]')).toContainText('100%');
  }
  await go(p, 47);
  await expect(p.locator('[data-contact-envelope]')).toContainText('26%');
  await btn(p, 'Release plant').click();
  const released = await readRig(p);
  expect(released.skeleton).toEqual(prev.skeleton);
  expect(released.props).toEqual(prev.props);
});

test('2D Rig nodes: drag a pin and brush in the mesh plane, and preview contact timing without an output', async ({
  page: p,
}) => {
  await newGraph(p);
  await p.keyboard.press('Tab');
  const box = p.locator('#node-properties');
  await addNode(p, 'Skeleton', 'rigPreset2');
  let from = 'rigPreset2';
  for (const [title, id] of [
    ['Skin mesh', 'rigMesh2'],
    ['Mesh pin', 'rigPin2'],
    ['Weight brush', 'rigWeight2'],
  ]) {
    await addNode(p, title, id);
    await p.keyboard.press('f');
    await connectSockets(p, from, 'rig', id, 'rig');
    await card(p, id).locator('header strong').click();
    await expect(box.locator('[data-rig-route=preview]')).toBeVisible();
    if (id === 'rigMesh2') await changeNumber(box.locator('[data-setting=volume]'), 0.72);
    else {
      const grip = box.locator('[data-probe-grip=point]');
      await grip.scrollIntoViewIfNeeded();
      if (id === 'rigWeight2') await pickOption(box.getByLabel('Preview bone'), '2');
      await p.keyboard.down('Shift');
      await drag(p, grip, id === 'rigPin2' ? 34 : -22, 18);
      await p.keyboard.up('Shift');
      const n = Number(await box.locator('[data-setting=x]').inputValue());
      expect(Math.abs(n)).toBeGreaterThan(5);
      expect(Math.abs(n) % 10).toBe(0);
    }
    from = id;
  }
  await addNode(p, 'Contact timing', 'rigContact2');
  await changeNumber(box.locator('[data-setting=attack]'), 3);
  await expect(box.locator('[data-contact-probe]')).toContainText('Contact ·');
  await expect(box.getByLabel('Contact envelope')).toBeVisible();
  const g = scene((await downloadProject(p)).file).layers.find((l) => l.nodeGraph)!.nodeGraph!;
  expect(g.nodes.some((t) => t.kind === 'rigOut2')).toBe(false);
  expect(g.nodes.find((t) => t.kind === 'rigMesh2')!.values.volume).toBe(0.72);
  expect(g.nodes.find((t) => t.kind === 'rigWeight2')!.values.joint).toBe(2);
});
