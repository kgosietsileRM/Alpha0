import { test, expect, type Locator, type Page } from '@playwright/test';
import { openStudio, go, drag, addNode, downloadProject, canvasState, saveFile, pickOption, setChecked, comboValue, sliderNow, comboboxOf } from './studio';

openStudio();
test.setTimeout(90000);
const modal = (p: Page) => p.locator('#modal');
const director = (p: Page) => p.locator('[data-director]');
const act = (p: Page, name: string) => director(p).getByRole('button', { name, exact: true });
const apply = (p: Page) => director(p).locator('[data-director-apply]');
const monitor = (p: Page) => director(p).locator('[data-proof=monitor]');
const poster = (p: Page, i: number) => director(p).locator(`[data-shot-index="${i}"]`);
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const camera = (p: Page) => p.locator('#space-panel [data-shot]');
const field = (p: Page, name: string) => modal(p).locator(`[name="${name}"]`);
const scene = (p: Page) => downloadProject(p).then(({ file }) => file.project.scenes[file.scene]);
const confirm = (p: Page) => modal(p).locator('[type=submit]').click();
const canvas = (p: Page) => p.locator('[data-view=Camera] canvas');
const optic = (p: Page) => p.locator('[data-lens-tools]').getByLabel('Focus and depth tool');
const hash = (p: Page) => canvasState(p.locator('#preview')).then((c) => c.hash);
async function open(p: Page, action: string) {
  if (!(await p.locator('#space-panel').count())) await button(p, 'Open 3D views').click();
  await p.locator('#space-panel [data-act=space-menu]').click();
  await p.locator(`#popover [data-act=${action}]`).click();
}
async function courier(p: Page) {
  await button(p, 'Open 3D views').click();
  await button(p, 'Try Sky courier').click();
  await expect(field(p, 'start')).toHaveValue('Sky courier');
  await confirm(p);
  await expect(camera(p)).toHaveText('Departure');
}
async function relay(p: Page) {
  await open(p, 'space-graph');
  await pickOption(field(p, 'kind'), 'relay3');
  await confirm(p);
  await expect(camera(p)).toHaveText('Low angle');
}
async function studio(p: Page) {
  await open(p, 'space-new');
  await pickOption(field(p, 'start'), 'Studio');
  await confirm(p);
  await open(p, 'block-menu');
  await p.locator('#popover [data-v=Box]').click();
  await expect(camera(p)).toHaveText('Camera 01');
}
async function input(el: Locator, v: string | number) {
  await el.fill(String(v));
  await el.blur();
}
const set = (p: Page, name: string, v: string | number) =>
  input(director(p).getByLabel(name, { exact: true }), v);
async function review(p: Page, f: number) {
  await expect(monitor(p)).toHaveAttribute('data-frame', String(f), { timeout: 10000 });
  await expect(monitor(p)).not.toHaveAttribute('data-failed', 'true');
}
async function show(p: Page) {
  await p.keyboard.press('Shift+d');
  await expect(director(p)).toHaveAttribute('data-editor-tab', 'Shots');
}
async function reload(p: Page, buffer: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'Shots.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#toast')).toContainText('Opened');
}

test('Director: compare both frames of an edit, trim locally, apply once, undo and reopen', async ({
  page: p,
}) => {
  await courier(p);
  await p.keyboard.press('Alt+]');
  await expect(camera(p)).toHaveText('Alongside');
  await p.keyboard.press('Alt+[');
  await expect(camera(p)).toHaveText('Departure');
  await show(p);
  await review(p, 0);
  await expect(director(p).locator('[data-reel=shots] canvas[data-frame]')).toHaveCount(3, {
    timeout: 10000,
  });
  await expect(poster(p, 1)).toContainText('F 48–95');
  await act(p, 'Trim out').click();
  await set(p, 'Cut frame', 36);
  await expect(director(p).getByLabel('Outgoing frame')).toHaveAttribute('data-frame', '35');
  await expect(director(p).getByLabel('Incoming frame')).toHaveAttribute('data-frame', '36');
  expect((await canvasState(monitor(p).nth(0))).hash).not.toEqual(
    (await canvasState(monitor(p).nth(1))).hash
  );
  await apply(p).click();
  await review(p, 36);
  await expect(poster(p, 1)).toContainText('F 36–95');
  await p.keyboard.press('Control+z');
  await expect(poster(p, 1)).toContainText('F 48–95');
  await p.keyboard.press('Control+Shift+z');
  await act(p, 'Set work area to shot').click();
  await expect(apply(p)).toHaveText('Apply edits');
  await apply(p).click();
  await expect(camera(p)).toHaveText('Alongside');
  const saved = await downloadProject(p),
    s = saved.file.project.scenes[saved.file.scene];
  expect(s.work).toEqual([36, 96]);
  expect(s.layers.slice(0, 2).map((l) => [l.in, l.out])).toEqual([
    [0, 36],
    [36, 96],
  ]);
  await p.keyboard.press('Control+z');
  const old = await scene(p);
  expect(old.work).toEqual([0, 144]);
  expect(old.layers[0].out).toBe(48);
  await reload(p, saved.content);
  await expect(camera(p)).toHaveText('Alongside');
  await show(p);
  await review(p, 36);
  await expect(poster(p, 0)).toContainText('F 0–35');
});

test('Director: playing and cancelling a draft preserves the scene, original frame and composition', async ({
  page: p,
}) => {
  await courier(p);
  await go(p, 67);
  const original = await scene(p),
    before = await hash(p);
  await show(p);
  await review(p, 67);
  await act(p, 'Split shot here').click();
  await expect(director(p).locator('[data-shot-index]')).toHaveCount(4);
  await act(p, 'Save camera view').click();
  await set(p, 'View name', 'Extra angle');
  await act(p, 'Move view left').click();
  await expect(poster(p, 2)).toContainText('Extra angle');
  await act(p, 'Sequence').click();
  await act(p, 'Play review').click();
  await expect.poll(async () => Number(await monitor(p).getAttribute('data-frame'))).toBeGreaterThan(67);
  await act(p, 'Pause review').click();
  await apply(p).click();
  await expect(director(p)).toContainText('Camera path 01');
  await p.keyboard.press('Escape');
  await expect(director(p)).toHaveCount(0);
  await expect(p.locator('#timecode')).toHaveText('00:00:02:19');
  expect(await scene(p)).toEqual(original);
  expect(await hash(p)).toBe(before);
});

test('Director: generate an aimed path, sample stops even with coarse keys and reopen tracked focus', async ({
  page: p,
}) => {
  await courier(p);
  await p.locator('#space-panel [data-act=space-director]').click();
  await act(p, 'Sequence').click();
  await pickOption(director(p).getByLabel('Aim at'), { label: 'Courier · Flight' });
  await expect(director(p).getByLabel('Track focus')).toBeChecked();
  await set(p, 'Blur (px)', 26);
  await set(p, 'First frame', 12);
  await set(p, 'Last frame', 92);
  await set(p, 'Key step', 7);
  await expect(poster(p, 1)).toContainText('F 52');
  await poster(p, 1).click();
  await review(p, 52);
  await expect(poster(p, 1)).toHaveAttribute('aria-pressed', 'true');
  await apply(p).click();
  await review(p, 12);
  await apply(p).click();
  await expect(camera(p)).toHaveText('Camera path 01');
  const { file, content } = await downloadProject(p),
    sc = file.project.scenes[file.scene],
    take = sc.layers[0];
  const target = sc.layers.find((l) => l.name === 'Courier · Flight')!.id;
  expect(take.space).toMatchObject({ targetMode: 'Target', target, focusTarget: target });
  expect(take.props.dof.v).toBe(26);
  expect(take.props.x.keys.map((k) => k.f)).toEqual([12, 19, 26, 33, 40, 47, 52, 54, 61, 68, 75, 82, 89, 92]);
  expect(take.props.ry.keys).toHaveLength(0);
  await go(p, 52);
  const before = await hash(p);
  await go(p, 93);
  await expect(camera(p)).toHaveText('Alongside');
  await reload(p, content);
  await go(p, 52);
  await expect.poll(() => hash(p)).toEqual(before);
});

test('Director: bookmark the camera and an orthographic working view, reverse cuts and keep all angles editable', async ({
  page: p,
}) => {
  await studio(p);
  await button(p, 'Save camera view').click();
  await pickOption(p.getByLabel('Viewport 2', { exact: true }), 'Front');
  await expect(p.locator('[data-view=Front] canvas')).toBeVisible();
  await button(p, 'Save working view').click();
  await pickOption(p.getByLabel('Viewport 2', { exact: true }), 'Perspective');
  await button(p, 'Frame selection').first().click();
  await p.keyboard.press('Shift+v');
  await show(p);
  await act(p, 'Saved views').click();
  await expect(poster(p, 1)).toContainText('Ortho');
  await expect(poster(p, 2)).toContainText('Perspective');
  await set(p, 'View name', 'Hero');
  await act(p, 'Build sequence').click();
  await expect(apply(p)).toBeDisabled();
  await expect(director(p).getByRole('alert')).toContainText('Use Cuts');
  await pickOption(director(p).getByLabel('Path', { exact: true }), 'Cuts');
  await setChecked(director(p).getByLabel('Reverse order'), true);
  await expect(poster(p, 0)).toContainText('Hero');
  await apply(p).click();
  await apply(p).click();
  await go(p, 57);
  await expect(camera(p)).toContainText('Front');
  const sc = await scene(p);
  expect(sc.views?.map((v) => v.projection)).toEqual(['Perspective', 'Orthographic', 'Perspective']);
  expect(sc.layers.slice(0, 3).map((l) => [l.in, l.out])).toEqual([
    [0, 48],
    [48, 96],
    [96, 144],
  ]);
  expect(sc.layers[1].space!.projection).toBe('Orthographic');
});

test('Director: roll a graph cut, record two takes, leave both ends live, and export the current shot', async ({
  page: p,
}) => {
  await relay(p);
  await show(p);
  await review(p, 48);
  await expect(poster(p, 1)).toContainText('Overhead');
  await act(p, 'Trim out').click();
  await set(p, 'Cut frame', 62);
  await apply(p).click();
  await act(p, 'Record').click();
  await set(p, 'First frame', 54);
  await set(p, 'Last frame', 69);
  await expect(director(p)).toContainText('2 cameras · 16 samples');
  await set(p, 'Review frame number', 61);
  await review(p, 61);
  const original = await canvasState(monitor(p));
  await apply(p).click();
  await expect(apply(p)).toHaveText('Apply edits', { timeout: 15000 });
  await expect(poster(p, 1)).toContainText('Take 01 · Low angle');
  await expect(poster(p, 2)).toContainText('Take 02 · Overhead');
  await set(p, 'Review frame number', 61);
  await review(p, 61);
  expect(await canvasState(monitor(p))).toEqual(original);
  await apply(p).click();
  await expect(camera(p)).toHaveText('Take 01 · Low angle');
  const { file, content } = await downloadProject(p),
    sc = file.project.scenes[file.scene],
    graph = sc.layers.find((l) => l.nodeGraph)!.nodeGraph!;
  expect(graph.nodes.find((n) => n.kind === 'cut3D')!.values.cut).toBe(62);
  expect(graph.nodes.find((n) => n.kind === 'render3D')!.values).toMatchObject({
    cameraFrom: 54,
    cameraThrough: 69,
    stage: 'Timeline camera',
  });
  expect(sc.layers[0].props.x.keys).toHaveLength(8);
  expect(sc.layers[1].props.focus.keys).toHaveLength(8);
  await go(p, 53);
  await expect(camera(p)).toHaveText('Low angle');
  await go(p, 70);
  await expect(camera(p)).toHaveText('Overhead');
  await reload(p, content);
  await go(p, 62);
  await expect(camera(p)).toHaveText('Take 02 · Overhead');
  await p.keyboard.press('Control+m');
  await pickOption(field(p, 'format'), 'gif');
  await pickOption(field(p, 'range'), 'shot');
  await expect(p.locator('[data-export-shot]')).toHaveText('Take 02 · Overhead');
  await expect(p.locator('[data-export-info]')).toContainText('F 62–69');
  await pickOption(field(p, 'scale'), '0.25');
  const exp = await saveFile(p, () => confirm(p));
  expect(exp.name).toMatch(/\.gif$/);
  expect(exp.buffer.subarray(0, 6).toString()).toMatch(/^GIF8/);
  expect(exp.buffer.readUInt16LE(6)).toBe(480);
  expect(exp.buffer.readUInt16LE(8)).toBe(204);
});

test('Director nodes: named rack subjects, live meter and a saved camera open from Node Properties', async ({
  page: p,
}) => {
  await relay(p);
  const panel = p.locator('#node-properties'),
    select = panel.getByLabel('Inspect node');
  await pickOption(select, { label: 'Rack Focus' });
  await expect(comboboxOf(panel.locator('[data-setting=a]'))).toContainText('Solar ring');
  await expect(comboboxOf(panel.locator('[data-setting=b]'))).toContainText('Blue planet');
  await pickOption(select, { label: 'Lens Meter' });
  await expect(panel).toContainText('Screen X');
  await expect(panel).toContainText('Focus delta');
  await expect(panel).toContainText('True');
  await pickOption(select, { label: 'Handheld Camera' });
  await expect(panel.locator('[data-setting=seed]')).toBeVisible();
  await button(p, 'Save camera view').click();
  await go(p, 88);
  await button(p, 'Save camera view').click();
  await addNode(p, 'Saved Views Camera', 'savedCam3D');
  await pickOption(panel.locator('[data-setting=path]'), 'Cuts');
  await panel.getByRole('button', { name: 'Manage saved views' }).click();
  await expect(director(p)).toHaveAttribute('data-editor-tab', 'Saved views');
  await expect(director(p).locator('[data-reel=views] [data-shot-index]')).toHaveCount(2);
  await set(p, 'View name', 'Crane');
  await apply(p).click();
  expect(await comboValue(panel.locator('[data-setting=path]'))).toBe('Cuts');
  const sc = await scene(p);
  expect(sc.views?.[1].name).toBe('Crane');
});

test('Optics: focus on a surface, track bias, key a rack and push a prop without baking guides into output', async ({
  page: p,
}) => {
  await studio(p);
  await p.keyboard.press('Shift+p');
  expect(await comboValue(optic(p))).toBe('Pick focus');
  await canvas(p).hover();
  await expect(p.locator('[data-view=Camera] [data-readout]')).toContainText('Box');
  await canvas(p).click();
  const findCamera = async () => (await scene(p)).layers.find((l) => l.type === 'camera')!;
  const picked = await findCamera();
  expect(picked.props.focus.v).toBeCloseTo(1600.66667, 4);
  expect(picked.props.dof.v).toBe(18);
  await button(p, 'Enable Cinematic to see depth of field').click();
  await expect(button(p, 'Enable Cinematic to see depth of field')).toHaveCount(0);
  const original = await hash(p),
    paint = await canvasState(canvas(p));
  await button(p, 'Depth scope · 3D surfaces only').click();
  await expect.poll(() => canvasState(canvas(p))).not.toEqual(paint);
  expect(await hash(p)).toBe(original);
  await pickOption(optic(p), 'Track focus');
  await canvas(p).click();
  const track = await findCamera();
  expect(track.space?.focusTarget).toBe((await scene(p)).layers.find((l) => l.name === 'Box')?.id);
  expect(track.props.focusBias.v).toBe(-106);
  await go(p, 10);
  await pickOption(optic(p), 'Rack focus');
  await input(p.locator('[data-lens-tools]').getByLabel('Frames'), 20);
  const r = (await canvas(p).boundingBox())!;
  await canvas(p).click({ position: { x: r.width * 0.5, y: r.height * 0.7 } });
  const rack = await findCamera();
  expect(rack.props.focusBias.keys.map((k) => k.f)).toEqual([10, 30]);
  expect(rack.props.focusBias.keys[1].v).toBeLessThan(-200);
  await pickOption(optic(p), 'Push / pull');
  await expect(button(p, 'Keep screen size')).toHaveAttribute('aria-pressed', 'true');
  await drag(p, canvas(p), 0, -55);
  const box = (await scene(p)).layers.find((l) => l.name === 'Box')!;
  expect(box.props.z.v).toBeGreaterThan(500);
  expect(box.props.sx.v).toBeGreaterThan(130);
  expect(box.props.sz.v).toBe(box.props.sx.v);
  await p.keyboard.press('Escape');
  await expect(optic(p)).toHaveCount(0);
  await p.keyboard.press('Control+z');
  const back = (await scene(p)).layers.find((l) => l.id === box.id)!;
  expect(back.props.z.v).toBe(0);
  expect(back.props.sx.v).toBe(100);
  expect((await findCamera()).props.focusBias.keys).toHaveLength(2);
});

test('Optics: confirm or decline a scoped takeover of a generated surface', async ({ page: p }) => {
  await relay(p);
  await p.locator('#space-panel [data-act=space-lens]').click();
  const r = (await canvas(p).boundingBox())!,
    position = { x: r.width * 0.6, y: r.height * 0.448 };
  await canvas(p).click({ position });
  await expect(modal(p)).toContainText('Focus on Blue planet');
  await expect(modal(p)).toContainText('48–71');
  await modal(p).getByRole('button', { name: 'Cancel' }).click();
  await expect(camera(p)).toHaveText('Low angle');
  await canvas(p).click({ position });
  await confirm(p);
  await expect(camera(p)).toHaveText('Focus · F 48');
  await go(p, 47);
  await expect(camera(p)).toHaveText('Low angle');
  await go(p, 71);
  await expect(camera(p)).toHaveText('Focus · F 48');
  await go(p, 72);
  await expect(camera(p)).toHaveText('Overhead');
});

test.describe('mobile camera workflow', () => {
  test.use({ hasTouch: true });
  test('Director touch: save an angle, trim and check focus on a narrow phone', async ({ page: p }) => {
    await p.setViewportSize({ width: 390, height: 844 });
    await button(p, 'Open 3D views').tap();
    await open(p, 'space-new');
    await modal(p).getByRole('button', { name: 'Sky courier', exact: true }).tap();
    await confirm(p);
    await expect(camera(p)).toHaveText('Departure');
    await button(p, 'Save camera view').tap();
    await p.locator('#space-panel [data-act=space-director]').tap();
    await review(p, 0);
    await act(p, 'Saved views').tap();
    await expect(poster(p, 3)).toContainText('Camera');
    await act(p, 'Shots').tap();
    await poster(p, 1).tap();
    await review(p, 48);
    await act(p, 'Trim in').tap();
    await act(p, 'One frame later').tap();
    await expect(director(p).getByLabel('Incoming frame')).toHaveAttribute('data-frame', '49');
    await p.setViewportSize({ width: 320, height: 622 });
    expect(await director(p).evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await expect(apply(p)).toBeInViewport();
    await apply(p).tap();
    await apply(p).tap();
    await expect(p.locator('#timecode')).toHaveText('00:00:02:01');
    await p.locator('#space-panel [data-act=space-lens]').tap();
    await pickOption(optic(p), 'Measure');
    const tools = p.locator('[data-lens-tools]');
    expect(await tools.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await canvas(p).tap();
    await expect(p.locator('#toast')).toContainText('Scene XYZ');
    await button(p, 'Close focus tools').tap();
    await expect(tools).not.toBeVisible();
  });
});

test('Director: loop the current shot and wipe against the original at exactly the same frame', async ({
  page: p,
}) => {
  await courier(p);
  await go(p, 46);
  await show(p);
  await review(p, 46);
  await act(p, 'Loop this shot').click();
  await act(p, 'Play review').click();
  await expect
    .poll(async () => Number(await monitor(p).getAttribute('data-frame')), { timeout: 10000 })
    .toBeLessThan(46);
  await act(p, 'Pause review').click();
  await act(p, 'Loop this shot').click();
  await set(p, 'Review frame number', 45);
  await review(p, 45);
  const original = await canvasState(monitor(p));
  await act(p, 'Trim out').click();
  await set(p, 'Cut frame', 42);
  await apply(p).click();
  await set(p, 'Review frame number', 45);
  await review(p, 45);
  await act(p, 'Compare with original').click();
  const ref = director(p).getByLabel('Original frame'),
    wipe = director(p).getByLabel('Comparison divider');
  await expect(ref).toHaveAttribute('data-frame', '45');
  expect(await canvasState(ref)).toEqual(original);
  expect(await canvasState(monitor(p))).not.toEqual(original);
  await wipe.press('End');
  expect(await sliderNow(wipe)).toBe(100);
  await act(p, 'Next frame').click();
  await expect(ref).toHaveAttribute('data-frame', '46');
  await review(p, 46);
  await act(p, 'Cancel').click();
  await expect(camera(p)).toHaveText('Departure');
});

test('Optics: the Cinematic shortcut respects explicit graph render settings and undo', async ({
  page: p,
}) => {
  await open(p, 'space-graph');
  await pickOption(field(p, 'kind'), 'relay3');
  await pickOption(field(p, 'mode'), 'Lit');
  await confirm(p);
  await expect(camera(p)).toHaveText('Low angle');
  await p.locator('#space-panel [data-act=space-lens]').click();
  const cinema = button(p, 'Enable Cinematic to see depth of field');
  await cinema.click();
  await expect(modal(p)).toContainText('this Render 3D');
  await confirm(p);
  await expect(cinema).toHaveCount(0);
  const read = async () =>
    (await scene(p)).layers.find((l) => l.nodeGraph)!.nodeGraph!.nodes.find((n) => n.kind === 'render3D')!
      .values.mode;
  expect(await read()).toBe('Cinematic');
  await p.keyboard.press('Control+z');
  await expect(cinema).toBeVisible();
  expect(await read()).toBe('Lit');
});
