import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasState, changeNumber, downloadProject, drag, inspect, openStudio, sceneFile, pickOption, setChecked, sliderNow, comboValue } from './studio';
import type { Point } from '@/model/types';
import { submitNewProject } from './project-wizard';

openStudio();
const bar = (p: Page) => p.locator('#viewbar [data-quick-tool]');
const field = (p: Page, name: string) => bar(p).locator(`[data-quick="${name}"]`);
const q = (p: Page, name: string) => bar(p).getByLabel(name, { exact: true });
const palette = (p: Page, name: string) => p.locator('#tool-palette').getByLabel(name, { exact: true });
const setting = (p: Page) => bar(p).locator('[aria-controls=tool-palette]');
const pointer = (p: Page, i: number) => p.locator(`[data-transform-handle="${i}"]`);
const frames = (p: Page) => p.locator('[data-transform-box]');
const row = (p: Page, id: string) => p.locator(`#layer-list [data-act=select-layer][data-l="${id}"]`);
const saved = async (p: Page) => (await downloadProject(p)).file.project.scenes.main.layers;
const last = async (p: Page) => (await saved(p))[1].drawings![1].strokes[0];
const key = (p: Page, k: string) => p.keyboard.press(k);
const center = async (el: Locator): Promise<Point> => {
  const r = (await el.boundingBox())!;
  return [r.x + r.width / 2, r.y + r.height / 2];
};
const at = async (p: Page) => {
  const r = (await p.locator('#preview').boundingBox())!;
  return ([x, y]: Point): Point => [r.x + (x * r.width) / 480, r.y + (y * r.height) / 320];
};
async function draw(p: Page, ...pts: Point[]) {
  const point = await at(p);
  await p.mouse.move(...point(pts[0]));
  await p.mouse.down();
  for (const pt of pts.slice(1)) await p.mouse.move(...point(pt), { steps: 5 });
  await p.mouse.up();
}
async function pick(p: Page, id: string) {
  const tool = p.locator(`[data-toolbox] [data-v="${id}"]`);
  if (!(await p.locator('[data-toolbox]').isVisible())) await bar(p).locator('[data-act=ink-shelf]').click();
  if (!(await tool.count()))
    await p.locator('[data-toolbox] [data-act=art-mode][aria-pressed=false]').click();
  await tool.first().click();
  await expect(bar(p)).toHaveAttribute('data-quick-tool', id);
}
async function blank(p: Page) {
  await key(p, 'Control+n');
  await submitNewProject(p, { w: 480, h: 320 });
  await expect(frames(p)).toHaveCount(0);
}
async function focus(item: Locator) {
  // The property strip retains normal focus order, even on its later pages.
  await item.focus();
  await expect(item).toBeFocused();
}
async function undo(p: Page) {
  await key(p, 'Control+z');
  await expect(p.locator('#toast')).toContainText('Undone');
}

test('Canvas header: changes from either panel, drag, keyboard, reset and presets drive the same brush', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'paintbrush');
  await expect(p.locator('#viewbar [data-mode-switch=vector]+[data-quick-tool=paintbrush]')).toBeVisible();
  const diameter = q(p, 'Brush diameter');
  await expect(diameter).toHaveCount(1);
  await changeNumber(diameter, 27);
  await pickOption(q(p, 'Brush profile'), 'Bristle');
  await setting(p).click();
  await expect(palette(p, 'Brush size')).toHaveValue('27');
  await expect(palette(p, 'Bristle brush')).toHaveAttribute('aria-pressed', 'true');
  await changeNumber(palette(p, 'Brush size'), 29);
  await expect(diameter).toHaveValue('29');
  await drag(p, field(p, 'pen').locator('[data-tip]'), 12, 0);
  await expect(diameter).toHaveValue('35');
  await expect(palette(p, 'Brush size')).toHaveValue('35');
  await diameter.fill('700');
  await diameter.press('Escape');
  await expect(diameter).toHaveValue('35');
  await diameter.press('ArrowUp');
  await expect(palette(p, 'Brush size')).toHaveValue('36');
  await pickOption(palette(p, 'Response curve'), 'Firm');
  expect(await comboValue(q(p, 'Response curve'))).toBe('Firm');
  await q(p, 'Tool presets & reset').click();
  await p.locator('#popover [data-act=tool-preset][data-v=save]').click();
  await expect(palette(p, 'Load preset 1')).toBeEnabled();
  await palette(p, 'Reset tool settings').click();
  await expect(diameter).toHaveValue('12');
  expect(await comboValue(q(p, 'Response curve'))).toBe('Linear');
  await q(p, 'Tool presets & reset').click();
  await p.locator('#popover [data-act=tool-preset][data-v="0"]').click();
  await expect(palette(p, 'Brush size')).toHaveValue('36');
  expect(await comboValue(palette(p, 'Response curve'))).toBe('Firm');
  await p.locator('#tool-palette').getByText('Done', { exact: true }).click();
  await expect(p.locator('#appbuttons [data-act=undo]')).toBeDisabled();
  const straight = field(p, 'shift');
  await focus(straight);
  await straight.click();
  await expect(straight).toHaveAttribute('aria-pressed', 'true');
  await draw(p, [80, 110], [190, 212], [315, 114]);
  const ink = await last(p);
  expect(ink).toMatchObject({ w: 36, art: { kind: 'paintbrush', profile: 'Bristle' } });
  expect(ink.art!.paths[0].knots).toHaveLength(2);
  await pick(p, 'star');
  await expect(field(p, 'shift')).toHaveAttribute('aria-pressed', 'false');
  await expect(q(p, 'Points')).toHaveValue('5');
  await expect(field(p, 'profile')).toHaveCount(0);
  await p.locator('#viewbar [data-act=art-mode][data-v=pixel]').click();
  await expect(bar(p)).toHaveAttribute('data-mode', 'pixel');
  await pick(p, 'pxBrush');
  await expect(q(p, 'Hardness')).toBeVisible();
  await expect(q(p, 'Blend mode')).toHaveCount(1);
  await p.locator('#viewbar [data-act=art-mode][data-v=vector]').click();
  await expect(bar(p)).toHaveAttribute('data-quick-tool', 'star');
});

test('Canvas header: pages of complete controls at phone widths, including return, later settings and Finish', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'paintbrush');
  for (const width of [1440, 845, 390, 320]) {
    await p.setViewportSize({ width, height: 730 });
    await expect(setting(p)).toBeInViewport({ ratio: 0.98 });
    expect(await p.locator('#viewbar').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
    const next = q(p, 'More quick properties'),
      prev = q(p, 'Previous quick properties');
    for (let i = 0; i < 24 && (await next.isVisible()); i++) await next.click();
    await expect(next).toHaveCount(0);
    const feedback = q(p, 'Live measurements');
    await feedback.click();
    await expect(feedback).toHaveAttribute('aria-pressed', 'false');
    await feedback.click();
    for (let i = 0; i < 24 && (await prev.isVisible()); i++) await prev.click();
    await expect(prev).toHaveCount(0);
    await changeNumber(q(p, 'Brush diameter'), 24);
  }
  await key(p, 'p');
  await draw(p, [54, 80]);
  await draw(p, [195, 190]);
  await expect(q(p, 'Finish path')).toBeInViewport({ ratio: 0.97 });
  await q(p, 'Finish path').click();
  await expect(q(p, 'Finish path')).toHaveCount(0);
  await expect(frames(p)).toHaveCount(1);
});

test('Canvas selection: corner, edge, rotation, pivot, cancel, live transforms and undo', async ({
  page: p,
}) => {
  const r = frames(p);
  await expect(r).toHaveAttribute('data-transform-box', 'r');
  await expect(r.locator('[data-grip]')).toHaveCount(10);
  const before = await center(pointer(p, 0)),
    fix = async () => {
      const a = await center(pointer(p, 0));
      expect(Math.hypot(a[0] - before[0], a[1] - before[1])).toBeLessThan(0.1);
    };
  const initial = (await saved(p)).find((l) => l.id === 'r')!;
  await drag(p, pointer(p, 2), 42, 28);
  await fix();
  const resized = (await saved(p)).find((l) => l.id === 'r')!;
  expect(resized.props.sx.v).toBeGreaterThan(105);
  expect(resized.props.sx.v).toBe(resized.props.sy.v);
  await undo(p);
  await fix();
  const [x, y] = await center(pointer(p, 5));
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + 41, y, { steps: 5 });
  await expect(p.locator('#draw-meter')).toContainText('Scale');
  await fix();
  expect((await center(pointer(p, 5)))[0]).toBeCloseTo(x + 41, 0);
  await key(p, 'Escape');
  await p.mouse.up();
  expect((await center(pointer(p, 5)))[0]).toBeCloseTo(x, 1);
  await p.keyboard.down('Shift');
  await drag(p, pointer(p, 8), 56, 8);
  await p.keyboard.up('Shift');
  const angle = await sliderNow(q(p, 'Rotation'));
  expect(angle).not.toBe(0);
  expect(angle % 15).toBe(0);
  await undo(p);
  await focus(field(p, 'handles'));
  await field(p, 'handles').click();
  await expect(pointer(p, 9)).toBeVisible();
  await drag(p, pointer(p, 9), 14, -8);
  await fix();
  const edited = (await saved(p)).find((l) => l.id === 'r')!;
  expect(edited.props.ax.v).not.toBe(initial.props.ax?.v || 0);
  await undo(p);
  await fix();
  await changeNumber(q(p, 'Position X'), 991);
  await expect(q(p, 'Position X')).toHaveValue('991');
  await undo(p);
  expect((await saved(p)).find((l) => l.id === 'r')!.props).toEqual(initial.props);
});

test('Canvas selection: holds the opposite corner under a skewed animated parent and represents multi, locked and hidden layers', async ({
  page: p,
}) => {
  await inspect(p, 'transform');
  const more = p.locator('#controls').getByRole('button', { name: 'Anchor & skew', exact: true });
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
  await changeNumber(p.locator('#controls [data-num="skew"]').first(), 19);
  const parent = (await saved(p)).find((l) => l.id === 'r')!;
  await row(p, 's').click();
  await expect(frames(p)).toHaveAttribute('data-transform-box', 's');
  const before = await center(pointer(p, 0));
  await drag(p, pointer(p, 2), 22, 10);
  const after = await center(pointer(p, 0));
  expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeLessThan(0.1);
  const layers = await saved(p);
  expect(layers.find((l) => l.id === 's')!.props.sx.v).toBeGreaterThan(100);
  expect(layers.find((l) => l.id === 'r')!.props).toEqual(parent.props);
  await undo(p);
  await row(p, 'r').click({ modifiers: ['Control'] });
  await expect(frames(p)).toHaveCount(2);
  await expect(p.locator('[data-transform-box][data-primary=false]')).toHaveCount(1);
  await row(p, 'h').click();
  await row(p, 'r').click();
  await p.locator('#layer-list [data-v="r:lock"]').click();
  await expect(frames(p)).toHaveAttribute('data-locked', 'true');
  await expect(pointer(p, 2)).toHaveCount(0);
  await p.locator('#layer-list [data-v="r:hidden"]').click();
  await expect(frames(p)).toHaveCount(0);
});

test('Canvas selection: handles stay visible during drawing without intercepting strokes or leaking to exports', async ({
  page: p,
}) => {
  const original = await sceneFile(p, 'png');
  const selected = (await saved(p)).find((l) => l.id === 'r')!;
  for (const k of ['p', 'h', 'b']) {
    await key(p, k);
    await expect(frames(p).locator('[data-grip=rotate]')).toHaveCount(1);
    await expect(pointer(p, 2)).toHaveCount(0);
  }
  const start = frames(p).locator('[data-grip=nw]');
  const pos = await center(start);
  expect(
    await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-grip]') === null, pos)
  ).toBe(true);
  expect((await sceneFile(p, 'png')).equals(original)).toBe(true);
  await drag(p, start, 97, 34);
  const result = await saved(p);
  expect(result.some((l) => l.drawings?.[1]?.strokes.some((o) => o.art?.kind === 'paintbrush'))).toBe(true);
  expect(result.find((l) => l.id === 'r')!.props).toEqual(selected.props);
  await expect(frames(p)).toHaveCount(1);
  await key(p, 'v');
  await expect(pointer(p, 2)).toBeVisible();
  await undo(p);
  expect((await sceneFile(p, 'png')).equals(original)).toBe(true);
});

test('Canvas drawing: exact grid preview, anchor-over-grid priority, Ctrl bypass, anchor coordinates and undo', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'rectangle');
  await setting(p).click();
  await setChecked(palette(p, 'Snap to drawing grid'), true);
  await changeNumber(palette(p, 'Grid spacing'), 20);
  await setChecked(palette(p, 'Snap to artwork'), true);
  await p.locator('#tool-palette').getByText('Done', { exact: true }).click();
  const point = await at(p);
  const cue = p.locator('[data-snap-to]');
  await p.mouse.move(...point([83, 64]));
  await expect(cue).toHaveAttribute('data-snap-to', 'Grid');
  await p.mouse.down();
  await p.mouse.move(...point([216, 143]), { steps: 6 });
  await expect(p.locator('#draw-meter')).toHaveText('140 × 80 px');
  await p.mouse.up();
  await expect(cue).toHaveCount(0);
  await expect(p.locator('#draw-meter')).toBeHidden();
  expect((await last(p)).art?.live).toMatchObject({ width: 140, height: 80 });
  await pick(p, 'direct');
  await p.mouse.move(...point([82, 63]));
  await p.mouse.down();
  await p.mouse.move(...point([128, 101]), { steps: 4 });
  await expect(cue).toHaveAttribute('data-snap-to', 'Grid');
  await expect(p.locator('#draw-meter')).toContainText('X 120');
  await p.mouse.up();
  await expect(q(p, 'Canvas X')).toHaveValue('120');
  await expect(q(p, 'Canvas Y')).toHaveValue('100');
  await focus(q(p, 'Canvas X'));
  await changeNumber(q(p, 'Canvas X'), 113);
  await expect(q(p, 'Canvas X')).toHaveValue('113');
  await pick(p, 'line');
  await p.mouse.move(...point([115, 102]));
  await expect(cue).toHaveAttribute('data-snap-to', 'Anchor');
  await draw(p, [115, 102], [276, 104]);
  const line = await last(p);
  expect(line.art?.live?.width).toBeCloseTo(167, 1);
  await undo(p);
  await p.keyboard.down('Control');
  await p.mouse.move(...point([116, 102]));
  await expect(cue).toHaveCount(0);
  await draw(p, [116, 102], [203, 102]);
  await p.keyboard.up('Control');
  expect((await last(p)).art?.live?.width).toBeCloseTo(87, 0);
});

test('Canvas drawing: constrained shape and straight stroke previews stay separate until release, Shaper predicts and cancels', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'rounded');
  await pickOption(q(p, 'Aspect ratio'), '3 : 2');
  const point = await at(p),
    sample = async (id: string) => canvasState(p.locator(id));
  await p.mouse.move(...point([64, 40]));
  await p.mouse.down();
  await p.mouse.move(...point([274, 88]), { steps: 5 });
  await expect(p.locator('#draw-meter')).toContainText('140');
  const ghost = await sample('#overlay');
  expect(ghost.visible).toBeGreaterThan(8000);
  expect((await sample('#preview')).visible).toBe(0);
  await p.mouse.up();
  const r = (await last(p)).art!.live!;
  expect(r.width / r.height).toBeCloseTo(1.5, 3);
  // The guide canvas may use a higher pixel density than the preview.
  const area = (id: string) => p.locator(id).evaluate((e: HTMLCanvasElement) => e.width * e.height);
  const coverage = ghost.visible / (await area('#overlay'));
  expect(Math.abs((await sample('#preview')).visible / (await area('#preview')) - coverage)).toBeLessThan(
    0.003
  );
  await pick(p, 'shaper');
  const before = await sample('#preview');
  await p.mouse.move(...point([304, 190]));
  await p.mouse.down();
  await p.mouse.move(...point([414, 210]), { steps: 8 });
  await expect(p.locator('#draw-meter')).toContainText('line');
  await key(p, 'Escape');
  await p.mouse.up();
  expect(await sample('#preview')).toEqual(before);
  expect((await saved(p)).length).toBe(2);
  await pick(p, 'pencil');
  await p.keyboard.down('Shift');
  await p.mouse.move(...point([52, 227]));
  await p.mouse.down();
  await p.mouse.move(...point([215, 292]), { steps: 6 });
  await p.mouse.move(...point([400, 221]), { steps: 6 });
  await expect(p.locator('#draw-meter')).toContainText('Straight');
  await p.mouse.up();
  await p.keyboard.up('Shift');
  expect((await last(p)).art!.paths[0].knots).toHaveLength(2);
});

test('Canvas header: Touch Type skips line breaks, edits one letter and navigates its group without changing tools', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'text');
  await changeNumber(q(p, 'Font size'), 42);
  await draw(p, [235, 148]);
  await expect(p.locator('#modal [name=size]')).toHaveValue('42');
  await p.locator('#modal [name=val]').fill('A\nBC');
  await p.locator('#modal [type=submit]').click();
  const [group, text] = await saved(p);
  expect(text.folder).toBe(group.id);
  await pick(p, 'touchText');
  await expect(q(p, 'Font size')).toHaveCount(0);
  const letter = q(p, 'Selected letter');
  await expect(letter).toHaveAttribute('aria-valuemax', '3');
  await changeNumber(letter, 2);
  await setting(p).click();
  await expect(palette(p, 'Selected letter')).toHaveValue('2');
  await changeNumber(palette(p, 'Selected letter'), 3);
  await expect(letter).toHaveValue('3');
  await p.locator('#tool-palette').getByText('Done', { exact: true }).click();
  await q(p, 'Rotate letter +15°').click();
  const letters = (await saved(p))[1].layout!.letters!;
  expect(Object.keys(letters)).toEqual(['3']);
  expect(letters[3].r).toBeCloseTo(Math.PI / 12, 4);
  await undo(p);
  expect((await saved(p))[1].layout?.letters).toBeUndefined();
  await pick(p, 'groupPick');
  await q(p, 'Select enclosing group').click();
  await expect(frames(p)).toHaveAttribute('data-transform-box', group.id);
  await expect(q(p, 'Select enclosing group')).toBeDisabled();
  await q(p, 'Select first child').click();
  await expect(frames(p)).toHaveAttribute('data-transform-box', text.id);
  await expect(bar(p)).toHaveAttribute('data-quick-tool', 'groupPick');
  await expect(p.locator('#modal')).toBeHidden();
  await pick(p, 'pathText');
  await changeNumber(q(p, 'Pick radius'), 17);
  await setting(p).click();
  await expect(palette(p, 'Pick radius')).toHaveValue('17');
});

test('Canvas selection: snap the pivot rather than the pointer, moving a parent and child only once', async ({
  page: p,
}) => {
  await row(p, 's').click();
  await row(p, 'r').click({ modifiers: ['Control'] });
  await expect(frames(p)).toHaveCount(2);
  const layers = await saved(p);
  const child = layers.find((l) => l.id === 's')!;
  const snap = q(p, 'Snap to drawing grid');
  await focus(snap);
  await snap.click();
  const step = q(p, 'Grid spacing');
  await focus(step);
  await changeNumber(step, 50);
  const paper = (await p.locator('#preview').boundingBox())!;
  const scale = paper.width / 1920;
  const pivot = p.locator('[data-transform-box=r] [data-grip=pivot]');
  const [x, y] = await center(pivot);
  const grid = (v: number, min: number) => min + 50 * scale * Math.round((v - min) / (50 * scale));
  await p.mouse.move(x + 12, y + 9);
  await p.mouse.down();
  await p.mouse.move(x + 12 + 61 * scale, y + 9 + 38 * scale, { steps: 6 });
  await expect(p.locator('[data-snap-to]')).toHaveAttribute('data-snap-to', 'Grid');
  await p.mouse.up();
  const [a, b] = await center(pivot);
  expect(a).toBeCloseTo(grid(x + 61 * scale, paper.x), 1);
  expect(b).toBeCloseTo(grid(y + 38 * scale, paper.y), 1);
  await expect(p.locator('[data-snap-to]')).toHaveCount(0);
  const result = (await saved(p)).find((l) => l.id === 's')!;
  expect(result.props).toEqual(child.props);
  await undo(p);
  expect((await center(pivot))[0]).toBeCloseTo(x, 1);
});
