import { expect, test, type Page, type Locator } from '@playwright/test';
import { unzipSync } from 'fflate';
import { canvasState, drag, downloadProject, openStudio, saveFile, changeNumber, pickOption, comboValue, sliderNow } from './studio';
openStudio();
const panel = (p: Page) => p.locator('[data-material-studio]');
const named = (p: Page, name: string) => panel(p).locator(`[aria-label="${name}"]`);
const btn = (p: Page, name: string) => panel(p).getByRole('button', { name, exact: true });
const press = (p: Page, name: string) => btn(p, name).click();
const proof = (p: Page) =>
  panel(p).locator('[data-map-proof],[data-studio-proof] canvas:not([data-preview-before])');
const row = (p: Page, name: string) =>
  p.locator('#layer-list [data-act=select-layer]').filter({ hasText: name }).first();
const hash = async (el: Locator) => (await canvasState(el)).hash;
const bounds = async (loc: Locator) => (await loc.boundingBox())!;
async function launch(p: Page) {
  await p.locator('#topbar [data-act=brand]').click();
  await p.locator('#popover [data-act=map-studio]').click();
  await expect(panel(p)).toBeVisible();
  await expect(p.locator('#modal')).toBeHidden();
  await expect(p.locator('#app')).not.toHaveAttribute('inert');
}
async function sphere(p: Page) {
  for (const selector of [
    '#column-head [data-act=add-menu]',
    '#popover [data-act=space-menu]',
    '#popover [data-act=space-new]',
  ])
    await p.locator(selector).click();
  await pickOption(p.locator('#modal [name=start]'), 'Studio');
  await p.locator('#modal [type=submit]').click();
  for (const selector of [
    '#space-panel [data-act=space-menu]',
    '#popover [data-act=block-menu]',
    '#popover [data-act=space-block][data-v=Sphere]',
  ])
    await p.locator(selector).click();
  await expect(row(p, 'Sphere')).toBeVisible();
}
async function snapshot(p: Page) {
  await p.locator('#topbar [data-act=brand]').focus();
  return downloadProject(p);
}
async function reopen(p: Page, buffer: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'surface.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#toast')).toContainText('Opened');
}
async function ready(p: Page) {
  await expect.poll(async () => (await canvasState(proof(p))).visible).toBeGreaterThan(5000);
}
async function pixels(el: Locator) {
  return el.evaluate((c: HTMLCanvasElement) =>
    Array.from(c.getContext('2d')!.getImageData(c.width >> 1, c.height >> 1, 1, 1).data)
  );
}
async function texture(p: Page, name: string, color: string) {
  const base64 = await p.evaluate((fill) => {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d')!;
    g.fillStyle = fill;
    g.fillRect(0, 0, 16, 16);
    return c.toDataURL().split(',')[1];
  }, color);
  return { name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

test('Floating materials: move, resize, minimize, use the timeline and a true modal, and remember geometry', async ({
  page: p,
}) => {
  await launch(p);
  const win = panel(p),
    title = win.locator('[data-material-title]');
  await expect(win).not.toHaveAttribute('aria-modal');
  await expect(win.locator('[data-resize-edge]')).toHaveCount(8);
  const a = await bounds(win);
  await drag(p, title, -140, 45);
  await expect.poll(() => bounds(win)).toEqual({ ...a, x: a.x - 140, y: a.y + 45 });
  await drag(p, win.locator('[data-resize-edge=se]'), -80, -65);
  const b = await bounds(win);
  expect(b).toEqual({ x: a.x - 140, y: a.y + 45, width: a.width - 80, height: a.height - 65 });
  await win.press('Alt+ArrowLeft');
  await win.press('Alt+Shift+ArrowRight');
  const free = { ...b, x: b.x - 16, width: b.width + 16 };
  await expect.poll(() => bounds(win)).toEqual(free);
  await title.dblclick();
  await expect(win).toHaveAttribute('data-maximized', 'true');
  await win.press('Alt+Enter');
  await expect.poll(() => bounds(win)).toEqual(free);
  await press(p, 'Create Denim material');
  await press(p, 'Compact panel');
  await expect.poll(async () => (await bounds(win)).width).toBeLessThan(435);
  await p.locator('#timecode').click();
  await expect(p.locator('#modal [role=dialog]')).toBeVisible();
  await expect(win).toHaveAttribute('inert');
  await p.locator('#modal [name=val]').fill('55');
  await p.locator('#modal [type=submit]').click();
  await expect(win).not.toHaveAttribute('inert');
  await expect(named(p, 'Preview frame')).toHaveValue('55');
  await press(p, 'Minimize Material Studio');
  await expect(win).toHaveAttribute('data-folded', 'true');
  await expect(win.locator('[data-map-studio]')).toBeHidden();
  const small = await bounds(win);
  await drag(p, title, -110, 34);
  expect((await bounds(win)).x).toEqual(small.x - 110);
  await press(p, 'Restore Material Studio');
  await press(p, 'Restore panel size');
  await expect.poll(() => bounds(win)).toEqual(free);
  await press(p, 'Close Material Studio');
  await expect(win).toHaveCount(0);
  await launch(p);
  await expect.poll(() => bounds(win)).toEqual(free);
  await press(p, 'Reset window position & size');
  await expect.poll(() => bounds(win)).toEqual(a);
  await p.keyboard.press('Escape');
  await expect(win).toHaveCount(0);
});
test('Floating materials: browse and star 2D recipes, save a copy, pin or follow timeline selection', async ({
  page: p,
}) => {
  await launch(p);
  const lib = p.locator('[data-material-library=Project]');
  await expect(lib.locator('[data-recipe]')).toHaveCount(16);
  await pickOption(named(p, 'Material category'), 'Natural');
  const search = named(p, 'Search materials');
  await search.fill('rose');
  await expect(lib.locator('[data-recipe]')).toHaveCount(1);
  await expect(lib.locator('[data-recipe] canvas')).toHaveAttribute('data-ready', 'true');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await press(p, 'Star Rosewood');
  await press(p, 'Starred');
  await expect(lib.locator('[data-recipe]')).toHaveCount(1);
  await press(p, 'Create Rosewood material');
  await expect(named(p, 'Material name')).toHaveValue('Rosewood');
  await press(p, 'Browse material library');
  await named(p, 'Material copy name').fill('Spare varnish');
  await press(p, 'Save copy to project');
  await press(p, 'Project');
  await expect(lib.locator('[data-project-swatch]')).toHaveCount(2);
  await press(p, 'Back to editor');
  await expect(named(p, 'Material name')).toHaveValue('Rosewood');
  await press(p, 'Pin material target');
  await row(p, 'Scarf').click();
  expect(await comboValue(named(p, 'Material target'))).toBe('r');
  await pickOption(named(p, 'Map resolution'), '128');
  await press(p, 'Follow layer selection');
  expect(await comboValue(named(p, 'Material target'))).toBe('s');
  await press(p, 'Project');
  await press(p, 'Assign Spare varnish');
  await expect(named(p, 'Material name')).toHaveValue('Spare varnish');
  expect(await comboValue(named(p, 'Map resolution'))).toBe('256');
  await row(p, 'Rider').click();
  expect(await comboValue(named(p, 'Map resolution'))).toBe('128');
  await named(p, 'Map resolution').press('Control+z');
  expect(await comboValue(named(p, 'Material target'))).toBe('s');
  await expect(lib).toBeVisible();
  await press(p, 'Redo project edit');
  await press(p, 'Done');
  const { file } = await downloadProject(p);
  const materials = file.project.materials!;
  expect(materials.map((m) => m.name)).toEqual(['Rosewood', 'Spare varnish']);
  const layers = file.project.scenes[file.scene].layers;
  expect(layers.find((t) => t.id === 's')?.surface?.id).toBe(materials[1].id);
  expect(layers.find((t) => t.id === 'r')?.surface?.id).toBe(materials[0].id);
  await p.reload();
  await expect(p.locator('#stage')).toHaveAttribute('aria-busy', 'false');
  await launch(p);
  if (!(await lib.isVisible())) await press(p, 'Browse material library');
  await press(p, 'Starred');
  await expect(btn(p, 'Unstar Rosewood')).toBeVisible();
});
test('Floating materials: light rig, exposure, wipe and proof export stay separate from mapped tiles and scene pixels', async ({
  page: p,
}) => {
  await launch(p);
  await press(p, 'Create Patina material');
  await pickOption(named(p, 'Map resolution'), '128');
  const step = p.locator('[data-map-view=Sphere]');
  await step.click();
  await ready(p);
  const preview = p.locator('#preview');
  const before = await hash(preview);
  const first = await hash(proof(p));
  const image = () => saveFile(p, () => press(p, 'Export composited tile as PNG'));
  const tile = await image();
  await pickOption(named(p, 'Preview lighting'), 'Dusk');
  await expect.poll(() => hash(proof(p))).not.toEqual(first);
  const start = await hash(proof(p));
  await drag(p, proof(p), 90, -19);
  await expect.poll(() => hash(proof(p))).not.toEqual(start);
  const at = await hash(proof(p));
  await named(p, 'Preview exposure').press('End');
  await expect.poll(() => hash(proof(p))).not.toEqual(at);
  await press(p, 'Reset preview lighting');
  await expect.poll(() => hash(proof(p))).toBe(first);
  expect((await image()).buffer.equals(tile.buffer)).toBe(true);
  expect(await hash(preview)).toEqual(before);
  await changeNumber(named(p, 'Map strength'), 12);
  await press(p, 'Compare to opening state');
  await expect(named(p, 'Before edits')).toBeVisible();
  await drag(p, proof(p), 60, 0);
  expect(await sliderNow(named(p, 'Before and after split'))).toBeGreaterThan(55);
  const png = await saveFile(p, () => press(p, 'Save preview PNG'));
  expect(png.buffer.readUInt32BE(16)).toBe(556);
  expect(png.name).toMatch(/-proof.png$/);
});
test('Floating materials: inspect channels, switch normal conventions, check seams and export a square tile set without changing the project', async ({
  page: p,
}) => {
  await launch(p);
  await press(p, 'Create Rosewood material');
  await pickOption(named(p, 'Map resolution'), '128');
  const before = (await snapshot(p)).file.project;
  await press(p, 'Open map tools');
  const out = named(p, 'Map tool output');
  await expect(named(p, 'Luminance histogram')).toBeVisible();
  await pickOption(out, 'Alpha');
  await expect.poll(() => pixels(proof(p))).toEqual([255, 255, 255, 255]);
  await pickOption(out, 'Normal');
  await expect.poll(async () => (await pixels(proof(p)))[0]).toBeLessThan(255);
  const gl = await hash(proof(p));
  await pickOption(named(p, 'Normal convention'), 'DX');
  await expect.poll(() => hash(proof(p))).not.toEqual(gl);
  await press(p, 'Repeat tile 3 × 3');
  await expect.poll(() => proof(p).evaluate((c: HTMLCanvasElement) => c.width)).toBe(384);
  const png = await saveFile(p, () => press(p, 'Export map tool output as PNG'));
  expect(png.name).toMatch(/_Normal-DX.png$/);
  expect(png.buffer.readUInt32BE(16)).toBe(128);
  await pickOption(out, 'ORM');
  await expect.poll(async () => (await pixels(proof(p))).slice(0, 1)).toEqual([255]);
  const orm = await saveFile(p, () => press(p, 'Export map tool output as PNG'));
  expect(orm.name).toMatch(/_ORM.png$/);
  const zip = unzipSync((await saveFile(p, () => press(p, 'Export enabled tile set as ZIP'))).buffer);
  const info = JSON.parse(Buffer.from(zip['tiles.json']).toString());
  expect(info).toMatchObject({ resolution: 128, frame: 48, name: 'Rosewood' });
  expect(Object.keys(info.channels).sort()).toEqual(['base', 'height', 'metal', 'rough']);
  for (const name of Object.values<string>(info.channels))
    expect(Buffer.from(zip[name]).readUInt32BE(16)).toBe(128);
  await press(p, 'Done');
  expect((await downloadProject(p)).file.project).toEqual(before);
});
test('Floating materials: PBR set fills free sockets only, stages files through undo and saves one embedded project edit', async ({
  page: p,
}) => {
  test.setTimeout(115000);
  await sphere(p);
  const original = (await snapshot(p)).file;
  const set = [
    await texture(p, 'Slate_BaseColor.png', '#cdaf93'),
    await texture(p, 'Slate_ORM.png', '#cd6751'),
    await texture(p, 'Slate_NormalDX.png', '#6087de'),
  ];
  await launch(p);
  const maps = (n: string) => panel(p).locator(`[data-finish-map=${n}]`);
  const bulk = named(p, 'Load PBR texture set files');
  await bulk.setInputFiles(set);
  await expect(maps('base')).toContainText('Slate_BaseColor');
  await expect(maps('ao')).toContainText('Slate_ORM');
  await expect(panel(p)).toContainText('3 new images');
  expect((await snapshot(p)).file.project).toEqual(original.project);
  await press(p, 'Close Material Studio');
  await expect(panel(p).getByRole('alert')).toHaveText(/Discard draft/);
  await press(p, 'Keep editing');
  await press(p, 'Undo draft edit');
  await expect(maps('base')).toContainText('Empty');
  await press(p, 'Redo draft edit');
  await maps('rough').click();
  expect(await comboValue(named(p, 'Read'))).toBe('Green');
  await press(p, 'Roughness');
  await expect.poll(() => pixels(proof(p))).toEqual([103, 103, 103, 255]);
  await press(p, 'Cancel');
  expect((await snapshot(p)).file.project).toEqual(original.project);
  await launch(p);
  await maps('base').click();
  await pickOption(named(p, 'Choose texture source'), 'make:Marble');
  await bulk.setInputFiles(set);
  await expect(maps('rough')).toContainText('Slate_ORM');
  await expect(maps('base')).toContainText('Marble');
  await expect(maps('normal')).toContainText('Marble');
  await maps('normal').click();
  await named(p, 'Load Normal image files').setInputFiles(set[2]);
  expect(await comboValue(named(p, 'Read'))).toBe('Normal flip Y');
  await expect(panel(p)).toContainText('2 new images');
  await press(p, 'Apply material');
  await expect(panel(p)).toHaveCount(0);
  const data = await snapshot(p);
  const { file } = data;
  const images = file.project.media.filter((t) => t.name.startsWith('Slate_'));
  expect(images.map((t) => t.name)).toEqual(['Slate_ORM.png', 'Slate_NormalDX.png']);
  for (const item of images) expect(file.files[item.id]).toContain('data:image/png;base64,');
  const host = file.project.scenes[file.scene].layers.find((t) => t.nodeGraph);
  const nodes = host!.nodeGraph!.nodes.filter((t) => t.kind === 'imageMap');
  expect(nodes.map((t) => t.values.channel)).toEqual(['Red', 'Green', 'Blue', 'Normal flip Y']);
  expect(nodes[0].values.asset).toEqual(nodes[1].values.asset);
  await p.keyboard.press('Control+z');
  expect((await snapshot(p)).file.project).toEqual(original.project);
  await p.keyboard.press('Control+Shift+z');
  expect((await snapshot(p)).file.files).toEqual(file.files);
  await reopen(p, data.content);
  await p
    .locator('#layer-list [data-act=select-layer]:not([data-graph-layer])')
    .filter({ hasText: 'Sphere' })
    .click();
  await launch(p);
  await expect(maps('normal')).toContainText('Slate_NormalDX');
  await expect(maps('ao')).toContainText('Slate_ORM');
  await press(p, 'Cancel');
});
test('Floating materials: personal finishes and favourites survive reload, preview rigs and model orbit do not edit the scene', async ({
  page: p,
}) => {
  test.setTimeout(115000);
  await sphere(p);
  const original = (await snapshot(p)).file.project;
  await launch(p);
  const layer = panel(p);
  await press(p, 'Browse finish library');
  const lib = layer.locator('[data-material-library=Personal]');
  await expect(lib.locator('[data-grade]')).toHaveCount(16);
  await named(p, 'Search materials').fill('rose gold');
  await press(p, 'Star Rose gold');
  await press(p, 'Use Rose gold finish');
  await expect(named(p, 'Metallic')).toHaveValue('93');
  await changeNumber(named(p, 'Roughness'), 39);
  await press(p, 'Browse finish library');
  await named(p, 'Finish preset name').fill('My satin gold');
  await press(p, 'Save finish');
  await press(p, 'Personal');
  await expect(lib.locator('[data-grade]')).toHaveCount(1);
  await press(p, 'Back to editor');
  await pickOption(named(p, 'Preview geometry'), 'Torus');
  await ready(p);
  const canvas = proof(p);
  const home = await hash(canvas);
  await drag(p, canvas, 73, -26);
  await expect.poll(() => hash(canvas)).not.toEqual(home);
  await expect(named(p, 'Rotate surface preview')).not.toHaveValue('0');
  await canvas.dblclick();
  await expect.poll(() => hash(canvas)).toBe(home);
  await p.keyboard.down('Shift');
  try {
    await drag(p, canvas, 67, 4);
  } finally {
    await p.keyboard.up('Shift');
  }
  await expect.poll(() => hash(canvas)).not.toEqual(home);
  await expect(named(p, 'Rotate surface preview')).toHaveValue('0');
  const turned = await hash(canvas);
  await pickOption(named(p, 'Preview lighting'), 'Neon');
  await expect.poll(() => hash(canvas)).not.toEqual(turned);
  await press(p, 'Compare original surface');
  expect(await comboValue(named(p, 'Preview lighting'))).toBe('Neon');
  await press(p, 'Compare original surface');
  await press(p, 'Reset preview lighting');
  await expect.poll(() => hash(canvas)).toBe(home);
  await pickOption(named(p, 'Preview geometry'), 'Cylinder');
  await expect.poll(() => hash(canvas)).not.toEqual(home);
  const png = await saveFile(p, () => press(p, 'Save preview PNG'));
  expect(png.buffer.readUInt32BE(16)).toBe(568);
  await press(p, 'Close Material Studio');
  await press(p, 'Discard');
  await expect(layer).toHaveCount(0);
  expect((await snapshot(p)).file.project).toEqual(original);
  await p.reload();
  await expect(p.locator('#stage')).toHaveAttribute('aria-busy', 'false');
  await sphere(p);
  await launch(p);
  await press(p, 'Browse finish library');
  await press(p, 'Starred');
  await expect(lib.locator('[data-grade]')).toHaveCount(1);
  await press(p, 'Personal');
  await press(p, 'Use My satin gold finish');
  await expect(named(p, 'Roughness')).toHaveValue('39');
  await expect(named(p, 'Metallic')).toHaveValue('93');
  await press(p, 'Browse finish library');
  await press(p, 'Personal');
  await press(p, 'Delete finish My satin gold');
  await press(p, 'Keep');
  await press(p, 'Delete finish My satin gold');
  await press(p, 'Delete');
  await expect(lib.locator('[data-grade]')).toHaveCount(0);
  await press(p, 'Back to editor');
  await press(p, 'Cancel');
});
test('Floating materials: guard a live 3D draft against locks, material graph creation, deletion and document changes', async ({
  page: p,
}) => {
  test.setTimeout(100000);
  await sphere(p);
  const baseline = await snapshot(p);
  await launch(p);
  const win = panel(p),
    apply = btn(p, 'Apply material');
  await win.locator('[data-grade=Jade]').click();
  await row(p, 'Sphere').getByLabel('Lock Sphere', { exact: true }).click();
  await expect(apply).toBeDisabled();
  await expect(win).toContainText('Unlock the original target');
  await row(p, 'Sphere').getByLabel('Unlock Sphere', { exact: true }).click();
  await expect(apply).toBeEnabled();
  await row(p, 'Floor').click();
  await launch(p);
  await expect(win.getByRole('alert')).toContainText('Switch and discard');
  await press(p, 'Keep editing');
  await expect(named(p, 'Roughness')).toHaveValue('30');
  await row(p, 'Sphere').click();
  await p.keyboard.press('Delete');
  await expect(win).toContainText('The target changed');
  await expect(apply).toBeDisabled();
  await p.locator('#topbar [data-act=brand]').focus();
  await p.keyboard.press('Control+z');
  await expect(apply).toBeEnabled();
  await press(p, 'Minimize Material Studio');
  const dock = p.locator('[data-act=dock-panel][data-v=material3]');
  if ((await dock.getAttribute('aria-pressed')) !== 'true') await dock.click();
  await p.locator('#controls [data-open-material-graph]').click();
  await expect(p.locator('[data-node-kind=pbrSurface]')).toHaveCount(1);
  await press(p, 'Restore Material Studio');
  await expect(win).toContainText('The material graph changed');
  await expect(apply).toBeDisabled();
  await expect(btn(p, 'Open in Node Graph')).toBeDisabled();
  await reopen(p, baseline.content);
  await expect(win).toHaveCount(0);
  expect((await snapshot(p)).file.project).toEqual(baseline.file.project);
});
test('Floating materials: the selected object can move in a viewport during a draft; apply stays on the original object', async ({
  page: p,
}) => {
  test.setTimeout(100000);
  await p.getByLabel('Open 3D views').click();
  await p.locator('#space-panel [data-act=space-block][data-v=Box]').click();
  await p.getByLabel('Quad view').click();
  await pickOption(p.getByLabel('Viewport 3'), 'Front');
  await launch(p);
  const win = panel(p);
  await win.locator('[data-grade=Brass]').click();
  await drag(p, named(p, 'Roughness slider'), 26, 0);
  await expect(named(p, 'Roughness')).not.toHaveValue('25');
  await named(p, 'Roughness slider').press('Control+z');
  await expect(named(p, 'Roughness')).toHaveValue('25');
  await press(p, 'Compact panel');
  const original = await snapshot(p);
  const obj = original.file.project.scenes[original.file.scene].layers.find((t) => t.space?.shape === 'Box')!;
  await drag(p, p.locator('[data-viewport-divider=xy]'), 18, -10);
  await drag(p, p.getByLabel('Front viewport'), 35, -18);
  const after = await snapshot(p);
  const altered = after.file.project.scenes[after.file.scene].layers.find((t) => t.id === obj.id)!;
  expect(altered.props).not.toEqual(obj.props);
  await row(p, 'Rider').click();
  await expect(win).toBeVisible();
  await press(p, 'Apply material');
  await expect(win).toHaveCount(0);
  const applied = await snapshot(p);
  const list = applied.file.project.scenes[applied.file.scene].layers;
  expect(list.find((t) => t.id === obj.id)?.props).toEqual(altered.props);
  const graph = list.find((t) => t.nodeGraph)?.nodeGraph!;
  expect(graph.nodes.find((t) => t.kind === 'surfaceOut')?.values.layer).toEqual(obj.id);
  expect(graph.nodes.find((t) => t.kind === 'pbrSurface')?.values.metallic).toEqual(95);
  await p.keyboard.press('Control+z');
  expect((await snapshot(p)).file.project).toEqual(after.file.project);
});
test('Floating materials: 3D split compares both sides at one orbit, exports the wipe and switches targets deliberately', async ({
  page: p,
}) => {
  await sphere(p);
  await launch(p);
  await ready(p);
  const first = await hash(proof(p));
  await panel(p).locator('[data-grade=Brass]').click();
  await expect.poll(() => hash(proof(p))).not.toEqual(first);
  const target = named(p, '3D material target'),
    original = await comboValue(target);
  await pickOption(target, { label: 'Floor' });
  await expect(panel(p).getByRole('alert')).toContainText('Switch and discard draft?');
  await press(p, 'Keep editing');
  expect(await comboValue(target)).toBe(original);
  const right = await hash(proof(p));
  await press(p, 'Split surface comparison');
  const before = named(p, 'Original surface preview');
  await expect.poll(() => hash(before)).toBe(first);
  expect(await hash(proof(p))).toBe(right);
  await drag(p, proof(p), -63, 12);
  const split = named(p, 'Surface comparison');
  expect(await sliderNow(split)).toBeLessThan(40);
  const download = () => saveFile(p, () => press(p, 'Save preview PNG'));
  const compare = await download();
  await split.press('Home');
  const current = await download();
  expect(compare.buffer.equals(current.buffer)).toBe(false);
  await split.press('End');
  const baseline = await download();
  expect(baseline.buffer.equals(current.buffer)).toBe(false);
  await press(p, 'Split surface comparison');
  await expect(before).toHaveCount(0);
  expect((await download()).buffer.equals(current.buffer)).toBe(true);
  await btn(p, 'Compare original surface').click();
  await expect.poll(() => hash(proof(p))).toBe(first);
  expect((await download()).buffer.equals(baseline.buffer)).toBe(true);
  await pickOption(target, { label: 'Floor' });
  await press(p, 'Discard');
  expect(await comboValue(target)).not.toBe(original);
  await expect(btn(p, 'Undo draft edit')).toBeDisabled();
  await press(p, 'Cancel');
});
