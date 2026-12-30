import { expect, test, type Page } from '@playwright/test';
import { canvasState, changeNumber, downloadProject, drag, openStudio, sceneFile, pickOption, setChecked, comboValue } from './studio';
import type { Point } from '@/model/types';
import { submitNewProject } from './project-wizard';

openStudio();
test.setTimeout(42000);
const panel = (p: Page) => p.locator('#tool-palette');
const named = (p: Page, v: string) => panel(p).getByLabel(v, { exact: true });
const shelf = (p: Page) => p.locator('[data-toolbox]');
const preview = (p: Page) => p.locator('#preview');
const rows = (p: Page) => p.locator('#layer-list [data-act=select-layer]');
const overlay = (p: Page) => canvasState(p.locator('#overlay'));
const press = (p: Page, k: string) => p.keyboard.press(k);
const open = (p: Page) => p.locator('#viewbar :is([data-act=ink-options],[data-act=art-options])').click();
const pick = async (p: Page, id: string) => {
  if (!(await shelf(p).isVisible())) await p.locator('#canvas-tools [data-v=tools]').click();
  await shelf(p).locator(`[data-v=${id}]`).click();
};
async function blank(p: Page) {
  await press(p, 'Control+n');
  await submitNewProject(p, { w: 480, h: 320 });
  await expect(rows(p)).toHaveCount(0);
  await p.locator('#canvas-tools [data-v=tools]').click();
  await expect(shelf(p)).toBeVisible();
}
async function xy(p: Page) {
  const r = (await preview(p).boundingBox())!;
  return ([x, y]: Point): Point => [r.x + (x * r.width) / 480, r.y + (y * r.height) / 320];
}
async function mark(p: Page, ...points: Point[]) {
  const project = await xy(p);
  await p.mouse.move(...project(points[0]));
  await p.mouse.down();
  for (const pt of points.slice(1)) await p.mouse.move(...project(pt), { steps: 6 });
  await p.mouse.up();
}
async function pixel(p: Page, x: number, y: number) {
  return preview(p).evaluate(
    (c: HTMLCanvasElement, [x, y]) => [
      ...c.getContext('2d')!.getImageData((x * c.width) / 480, (y * c.height) / 320, 1, 1).data,
    ],
    [x, y]
  );
}
const last = async (p: Page) =>
  (await downloadProject(p)).file.project.scenes.main.layers[1].drawings![1].strokes[0];
const box = async (p: Page) => (await panel(p).boundingBox())!;
const mode = (p: Page, id: string) => shelf(p).locator(`[data-act=art-mode][data-v=${id}]`).click();
const byText = (p: Page, v: string) => panel(p).getByText(v, { exact: true });
const choose = async (p: Page, name: string, v: string) => {
  await pickOption(named(p, name), v);
  await named(p, name).blur();
};

// A real canvas interaction must not either dismiss the options or use those
// options as the origin of an accidental mark. Position is workspace state.
test('Floating tools: persistent, keyboard-positionable, collapsible and responsive across workspaces', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'pencil');
  await open(p);
  await expect(panel(p)).toHaveAttribute('data-floating-tools', 'pencil');
  const before = await box(p),
    grip = named(p, 'Move tool panel');
  await drag(p, grip, -685, 26);
  await expect(rows(p)).toHaveCount(0);
  const moved = await box(p);
  expect(moved.x).toBeCloseTo(before.x - 685, 0);
  await grip.press('ArrowRight');
  expect((await box(p)).x).toBeCloseTo(moved.x + 8, 0);
  await named(p, 'Collapse tool settings').click();
  expect((await box(p)).height).toBeLessThan(60);
  await mark(p, [245, 66], [300, 106], [400, 243]);
  await expect(rows(p)).toHaveCount(2);
  await expect(panel(p)).toHaveAttribute('data-folded', 'true');
  await press(p, 'b');
  await expect(panel(p)).toHaveAttribute('data-floating-tools', 'paintbrush');
  await named(p, 'Expand tool settings').click();
  await expect(named(p, 'Smoothing')).toBeVisible();
  await mode(p, 'pixel');
  await expect(panel(p)).toHaveAttribute('data-mode', 'pixel');
  await expect(named(p, 'Hardness')).toBeVisible();
  await p.locator('#appbuttons [data-act=toggle-timeline]').click();
  await expect(p.locator('#timeline')).toBeHidden();
  for (const [width, height] of [
    [930, 665],
    [390, 844],
    [320, 605],
    [685, 340],
  ]) {
    await p.setViewportSize({ width, height });
    await expect
      .poll(async () => {
        const { x, y, width: w, height: h } = await box(p);
        return x > 0 && y > 0 && x + w <= width && y + h <= height;
      })
      .toBe(true);
    expect(await panel(p).evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThan(2);
  }
  await byText(p, 'Done').click();
  await expect(panel(p)).toHaveCount(0);
  await p.setViewportSize({ width: 1440, height: 900 });
  await open(p);
  expect((await box(p)).x).toBeCloseTo(moved.x + 8, 0);
  await grip.press('Home');
  expect((await box(p)).x).toBeCloseTo(before.x, 0);
});

test('Floating tools: slider sample, hex input and three local preset slots work without modifying the project', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'paintbrush');
  await open(p);
  const proof = p.locator('[data-tool-preview=paintbrush]'),
    sample = await canvasState(proof);
  await named(p, 'Ink color hex').fill('#13b');
  await named(p, 'Ink color hex').press('Enter');
  await expect(named(p, 'Ink color')).toContainText('#1133BB');
  await changeNumber(named(p, 'Brush size'), 24);
  const slider = named(p, 'Brush size slider');
  await slider.press('ArrowRight');
  await expect(named(p, 'Brush size')).toHaveValue('25');
  expect((await canvasState(proof)).hash).not.toBe(sample.hash);
  await pickOption(named(p, 'Brush style'), 'Round');
  await choose(p, 'Width input', 'Fixed');
  await named(p, 'Save tool preset').click();
  await named(p, 'Reset tool settings').click();
  await expect(named(p, 'Brush size')).toHaveValue('12');
  await named(p, 'Load preset 1').click();
  await expect(named(p, 'Brush size')).toHaveValue('25');
  expect(await comboValue(named(p, 'Width input'))).toBe('Fixed');
  await pick(p, 'rectangle');
  await expect(named(p, 'Empty preset 1')).toBeDisabled();
  await pick(p, 'paintbrush');
  await expect(named(p, 'Load preset 1')).toBeEnabled();
  await expect(rows(p)).toHaveCount(0);
  await mark(p, [70, 90], [310, 220]);
  const q = await last(p);
  expect(q).toMatchObject({ w: 25, color: '#1133bb', art: { profile: 'Round' } });
  expect(q.art?.widths).toBeUndefined();
  await p.reload();
  await expect(p.locator('#stage')).toHaveAttribute('aria-busy', 'false');
  await press(p, 'b');
  await open(p);
  await named(p, 'Load preset 1').click();
  await expect(named(p, 'Brush size')).toHaveValue('25');
  await expect(named(p, 'Ink color')).toContainText('#1133BB');
});

test('Floating tools: precise figure size, constrained drawing, snap, style transfer and exclusions from PNG', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'rectangle');
  await open(p);
  await changeNumber(named(p, 'Tap width'), 120);
  await changeNumber(named(p, 'Tap height'), 60);
  await setChecked(named(p, 'Snap to drawing grid'), true);
  await changeNumber(named(p, 'Grid spacing'), 20);
  await mark(p, [214, 126]);
  expect((await last(p)).art?.live).toMatchObject({ width: 120, height: 60 });
  expect((await pixel(p, 165, 94))[3]).toBe(255);
  expect((await pixel(p, 151, 101))[3]).toBe(0);
  await named(p, 'Use #65d2a6').click();
  await byText(p, 'Apply style & settings to selected shape').click();
  expect((await last(p)).art?.fill).toBe('#65d2a6');
  const file = await sceneFile(p, 'png');
  await setChecked(named(p, 'Snap to drawing grid'), false);
  await p.locator('#stage').focus();
  expect((await sceneFile(p, 'png')).equals(file)).toBe(true);
  await panel(p).getByRole('button', { name: 'Shift Constrain' }).click();
  await panel(p).getByRole('button', { name: 'Alt From center' }).click();
  const map = await xy(p);
  await p.mouse.move(...map([340, 210]));
  await p.mouse.down();
  await p.mouse.move(...map([390, 230]), { steps: 4 });
  await expect(p.locator('#draw-meter')).toContainText('×');
  await p.mouse.up();
  const f = (await last(p)).art!.live!;
  expect(f.width).toBe(f.height);
  expect(f.width).toBeGreaterThan(96);
  await expect(p.locator('#draw-meter')).toBeHidden();
});

test('Floating tools: reversible path editing in scene coordinates, split, reverse and precise transforms', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'star');
  await mark(p, [210, 143], [310, 138]);
  const first = (await canvasState(preview(p))).hash;
  await pick(p, 'anchor');
  await open(p);
  await byText(p, 'Select first anchor').click();
  const before = Number(await named(p, 'Canvas X').inputValue());
  await named(p, 'Nudge right').click();
  expect(Number(await named(p, 'Canvas X').inputValue())).toBeCloseTo(before + 1, 2);
  await changeNumber(named(p, 'Canvas Y'), 180);
  await expect(named(p, 'Canvas Y')).toHaveValue('180');
  await byText(p, 'Make smooth').click();
  const path = (await last(p)).art!;
  expect(path.live).toBeUndefined();
  expect(path.paths[0].knots[0].smooth).toBe(true);
  await named(p, 'Next anchor').click();
  await byText(p, 'Split here').click();
  expect((await last(p)).art!.paths[0].closed).toBe(false);
  await byText(p, 'Reverse path').click();
  await byText(p, 'Close contour').click();
  const closed = (await last(p)).art!.paths[0];
  expect(closed.closed).toBe(true);
  expect(closed.knots.length).toBe(path.paths[0].knots.length);
  await pick(p, 'free');
  await changeNumber(named(p, 'Scale X'), 122);
  await expect(named(p, 'Scale X')).toHaveValue('122');
  await changeNumber(named(p, 'Rotation'), 35);
  await byText(p, 'Flip X').click();
  expect((await canvasState(preview(p))).hash).not.toBe(first);
  await press(p, 'Control+z');
  await press(p, 'Control+z');
  await expect(named(p, 'Rotation')).toHaveValue('0');
});

test('Floating tools: adjust vector gradient endpoints in place, preview on drag, cancel cleanly and reverse stops', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'rectangle');
  await mark(p, [40, 60], [400, 260]);
  await pick(p, 'gradient');
  await open(p);
  await mark(p, [80, 104], [310, 170]);
  const first = (await last(p)).art!.paint!,
    fill = (await canvasState(preview(p))).hash;
  const map = await xy(p);
  await p.mouse.move(...map([310, 170]));
  await p.mouse.down();
  await p.mouse.move(...map([250, 213]), { steps: 4 });
  expect((await canvasState(preview(p))).hash).not.toBe(fill);
  await press(p, 'Escape');
  await p.mouse.up();
  expect((await last(p)).art!.paint).toEqual(first);
  expect((await canvasState(preview(p))).hash).toBe(fill);
  await mark(p, [310, 170], [250, 213]);
  const next = (await last(p)).art!.paint!;
  expect(next.a).toEqual(first.a);
  expect(next.b).not.toEqual(first.b);
  await byText(p, 'Reverse gradient').click();
  const swapped = (await last(p)).art!.paint!;
  expect(swapped.first).toBe(first.last);
  expect(swapped.last).toBe(first.first);
  await changeNumber(named(p, 'Gradient angle'), 90);
  await changeNumber(named(p, 'Gradient length'), 115);
  const vertical = (await last(p)).art!.paint!;
  expect(vertical.a).toEqual(first.a);
  expect(vertical.b[0]).toBeCloseTo(first.a[0]);
  expect(vertical.b[1]).toBeCloseTo(first.a[1] + 115);
});

test('Floating tools: mirrored pen strokes use pressure, coalesced positions and one journal step, ignoring palm touches', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'paintbrush');
  await open(p);
  await pickOption(named(p, 'Brush style'), 'Round');
  await changeNumber(named(p, 'Brush size'), 28);
  await choose(p, 'Mirror across canvas', 'Left / right');
  const map = await xy(p),
    x = [map([45, 45]), map([80, 105]), map([158, 190]), map([170, 260])];
  await p.locator('#preview').evaluate((el, pts) => {
    const event = (type: string, [clientX, clientY]: Point, pressure: number, pointerType = 'pen', id = 67) =>
      new PointerEvent(type, {
        clientX,
        clientY,
        pressure,
        pointerType,
        pointerId: id,
        isPrimary: pointerType === 'pen',
        button: 0,
        buttons: 1,
        bubbles: true,
        cancelable: true,
      });
    el.dispatchEvent(event('pointerdown', pts[0], 0.15));
    el.dispatchEvent(event('pointerdown', pts[2], 0.5, 'touch', 78));
    el.dispatchEvent(event('pointerup', pts[2], 0, 'touch', 78));
    const e = event('pointermove', pts[2], 0.94);
    Object.defineProperty(e, 'getCoalescedEvents', { value: () => [event('pointermove', pts[1], 0.58), e] });
    el.dispatchEvent(e);
    el.dispatchEvent(event('pointerup', pts[3], 0));
  }, x);
  await expect(rows(p)).toHaveCount(2);
  const ink = await last(p);
  expect(ink.art!.paths).toHaveLength(2);
  expect(ink.art!.paths[0].knots.length).toBeGreaterThanOrEqual(3);
  const widths = ink.art!.widths!;
  expect(widths[0].scale).toBeLessThan(0.45);
  expect(widths.at(-1)!.scale).toBeGreaterThan(0.85);
  expect((await pixel(p, 80, 105))[3]).toBeGreaterThan(130);
  expect((await pixel(p, 400, 105))[3]).toBeGreaterThan(130);
  expect((await pixel(p, 240, 105))[3]).toBe(0);
  await press(p, 'Control+z');
  await expect(rows(p)).toHaveCount(0);
  await press(p, 'Control+Shift+z');
  await expect(rows(p)).toHaveCount(2);
  const saved = await downloadProject(p),
    png = await sceneFile(p, 'png');
  await p
    .locator('#fileInput')
    .setInputFiles({ buffer: saved.content, name: 'Pressure.kinetic.json', mimeType: 'application/json' });
  await expect(p.locator('#toast')).toContainText('Opened');
  expect((await sceneFile(p, 'png')).equals(png)).toBe(true);
});

test('Floating tools: real paint preview stays on the guide plane, cancel, blend, lock alpha and retouch', async ({
  page: p,
}) => {
  await blank(p);
  await mode(p, 'pixel');
  await pick(p, 'pxBrush');
  await open(p);
  await changeNumber(named(p, 'Brush diameter'), 36);
  await choose(p, 'Mirror across canvas', 'Both');
  const map = await xy(p),
    clean = await overlay(p);
  await p.mouse.move(...map([60, 70]));
  await p.mouse.down();
  await p.mouse.move(...map([196, 70]), { steps: 7 });
  expect((await overlay(p)).visible).toBeGreaterThan(clean.visible + 3000);
  expect((await canvasState(preview(p))).visible).toBe(0);
  await press(p, 'Escape');
  await p.mouse.up();
  await expect(rows(p)).toHaveCount(0);
  expect((await canvasState(preview(p))).visible).toBe(0);
  await mark(p, [60, 70], [196, 70]);
  for (const x of [100, 380]) for (const y of [70, 250]) expect((await pixel(p, x, y))[3]).toBe(255);
  await choose(p, 'Mirror across canvas', 'Off');
  await choose(p, 'Blend mode', 'Multiply');
  await setChecked(named(p, 'Lock transparency'), true);
  await named(p, 'Use #5478ec').click();
  await mark(p, [100, 60], [100, 170]);
  expect((await pixel(p, 100, 130))[3]).toBe(0);
  expect((await pixel(p, 100, 70))[0]).toBeLessThan(100);
  const before = (await canvasState(preview(p))).hash;
  await pick(p, 'dodge');
  await choose(p, 'Tonal range', 'Shadows');
  await mark(p, [65, 70], [158, 70]);
  expect((await canvasState(preview(p))).hash).not.toBe(before);
  await press(p, 'Control+z');
  expect((await canvasState(preview(p))).hash).toBe(before);
});

test('Floating tools: touch-friendly selection combine, edge operations and mask-only overlays', async ({
  page: p,
}) => {
  await blank(p);
  await mode(p, 'pixel');
  await pick(p, 'rectSelect');
  await open(p);
  await mark(p, [40, 40], [200, 140]);
  await choose(p, 'Selection mode', 'Intersect');
  await mark(p, [120, 40], [280, 160]);
  await expect(panel(p)).toContainText('80 × 100 px');
  await changeNumber(named(p, 'Edge radius'), 6);
  await byText(p, 'Expand').click();
  await expect(panel(p)).toContainText('92 × 112 px');
  await byText(p, 'Contract').click();
  await expect(panel(p)).toContainText('80 × 100 px');
  await byText(p, 'Feather').click();
  const before = await overlay(p);
  await setChecked(named(p, 'Show selection tint'), true);
  expect((await overlay(p)).visible).toBeGreaterThan(before.visible);
  await expect(rows(p)).toHaveCount(0);
  await pick(p, 'bucket');
  await mark(p, [145, 100]);
  const edge = (await pixel(p, 120, 80))[3];
  expect(edge).toBeGreaterThan(20);
  expect(edge).toBeLessThan(230);
  expect((await pixel(p, 140, 80))[3]).toBe(255);
  expect((await pixel(p, 70, 80))[3]).toBe(0);
  const png = await sceneFile(p, 'png');
  await byText(p, 'Deselect').click();
  await p.locator('#stage').focus();
  expect((await sceneFile(p, 'png')).equals(png)).toBe(true);
});

test('Floating tools: width envelope editing, exact mirrored taps and a single-step restore', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'paintbrush');
  await open(p);
  await choose(p, 'Mirror across canvas', 'Left / right');
  await pickOption(named(p, 'Brush style'), 'Round');
  await changeNumber(named(p, 'Brush size'), 24);
  await mark(p, [80, 235]);
  for (const x of [80, 400]) {
    expect((await pixel(p, x, 235))[3]).toBe(255);
    expect((await pixel(p, x, 251))[3]).toBe(0);
  }
  await choose(p, 'Mirror across canvas', 'Off');
  await mark(p, [50, 88], [430, 88]);
  await pick(p, 'width');
  await byText(p, 'Add width point').click();
  await expect(named(p, 'Along path')).toHaveValue('50');
  await changeNumber(named(p, 'Along path'), 30);
  await changeNumber(named(p, 'Relative width'), 240);
  const stroke = await last(p);
  expect(stroke.art!.widths).toEqual([{ t: 0.3, scale: 2.4 }]);
  expect((await pixel(p, 164, 110))[3]).toBeGreaterThan(225);
  await byText(p, 'Restore uniform width').click();
  expect((await pixel(p, 164, 110))[3]).toBe(0);
  await press(p, 'Control+z');
  expect((await last(p)).art!.widths).toEqual(stroke.art!.widths);
});
test('Floating tools: centered fixed-ratio masks constrain the live and final gradient bucket', async ({
  page: p,
}) => {
  await blank(p);
  await mode(p, 'pixel');
  await pick(p, 'rectSelect');
  await open(p);
  await choose(p, 'Aspect ratio', '1 : 1');
  await setChecked(named(p, 'Draw selection from center'), true);
  await mark(p, [230, 145], [290, 175]);
  await expect(panel(p)).toContainText('120 × 120 px');
  await pick(p, 'bucket');
  await choose(p, 'Fill with', 'Gradient');
  const map = await xy(p),
    before = await overlay(p);
  await p.mouse.move(...map([195, 143]));
  await p.mouse.down();
  await p.mouse.move(...map([290, 143]), { steps: 5 });
  expect((await overlay(p)).visible).toBeGreaterThan(before.visible + 5600);
  await p.mouse.up();
  expect((await pixel(p, 169, 130))[3]).toBe(0);
  expect((await pixel(p, 187, 150))[3]).toBe(255);
  expect((await pixel(p, 261, 130))[1]).toBeGreaterThan((await pixel(p, 187, 150))[1]);
  expect((await pixel(p, 270, 220))[3]).toBe(0);
  await press(p, 'Control+z');
  await expect(rows(p)).toHaveCount(0);
});

test.describe('Touch interaction', () => {
  test.use({ hasTouch: true });
  test('Floating tools: a two-finger gesture cannot activate a one-tap fill or mark; the next real tap still works', async ({
    page: p,
  }) => {
    await blank(p);
    await mode(p, 'pixel');
    await pick(p, 'bucket');
    const session = await p.context().newCDPSession(p);
    const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: Point[]) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map(([x, y], id) => ({ id, x, y })),
      });
    const map = await xy(p),
      a = map([184, 145]),
      b = map([288, 147]);
    await touch('touchStart', [a]);
    await touch('touchStart', [a, b]);
    await touch('touchMove', [map([149, 140]), map([338, 140])]);
    await touch('touchEnd', []);
    await expect(rows(p)).toHaveCount(0);
    await touch('touchStart', [a]);
    await touch('touchCancel', []);
    await expect(rows(p)).toHaveCount(0);
    await touch('touchStart', [a]);
    await touch('touchEnd', []);
    await expect(rows(p)).toHaveCount(2);
    await expect(p.locator('#modal')).toBeHidden();
    await press(p, 'Control+z');
    await expect(rows(p)).toHaveCount(0);
    await mode(p, 'vector');
    await pick(p, 'rectangle');
    const after = await xy(p);
    await touch('touchStart', [after([145, 136])]);
    await touch('touchMove', [after([288, 206])]);
    await touch('touchEnd', []);
    await expect(rows(p)).toHaveCount(2);
    const form = (await last(p)).art!.live!;
    expect(form.width).toBeCloseTo(143, 0);
    expect(form.height).toBeCloseTo(70, 0);
  });
  test('Floating tools: phone drag, rotation and two-finger pan/zoom never leave a phantom stroke', async ({
    page: p,
  }) => {
    await blank(p);
    await pick(p, 'paintbrush');
    await p.setViewportSize({ width: 390, height: 844 });
    await open(p);
    const session = await p.context().newCDPSession(p);
    const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: Point[]) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: pts.map(([x, y], id) => ({ id, x, y })),
      });
    const grip = (await named(p, 'Move tool panel').boundingBox())!,
      g: Point = [grip.x + 65, grip.y + 22];
    await touch('touchStart', [g]);
    await touch('touchMove', [[g[0] - 32, g[1] - 99]]);
    await touch('touchEnd', []);
    await expect.poll(async () => (await box(p)).y).toBeLessThan(grip.y - 55);
    await named(p, 'Collapse tool settings').tap();
    await expect(panel(p)).toHaveAttribute('data-folded', 'true');
    await p.setViewportSize({ width: 980, height: 860 });
    await expect(preview(p)).toBeVisible();
    const r = (await preview(p).boundingBox())!,
      x = r.x + r.width * 0.48,
      y = r.y + r.height * 0.37;
    await touch('touchStart', [[x - 40, y]]);
    await touch('touchStart', [
      [x - 40, y],
      [x + 40, y],
    ]);
    await touch('touchMove', [
      [x - 60, y + 15],
      [x + 74, y + 15],
    ]);
    await touch('touchEnd', []);
    await expect.poll(async () => (await preview(p).boundingBox())!.width).toBeGreaterThan(r.width * 1.25);
    await expect(rows(p)).toHaveCount(0);
    await touch('touchStart', [[x - 32, y]]);
    await touch('touchMove', [[x + 31, y + 26]]);
    await touch('touchEnd', []);
    await expect(rows(p)).toHaveCount(2);
  });
});

test('Floating tools: quick access for hand and selection, exact pixel zoom and cancellable pan', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'hand');
  const start = (await preview(p).boundingBox())!;
  await open(p);
  await byText(p, '100%').click();
  const centered = (await preview(p).boundingBox())!;
  expect(centered.width).toBeCloseTo(480, 0);
  await changeNumber(named(p, 'View zoom'), 125);
  const view = (await preview(p).boundingBox())!;
  expect(view.width).toBeCloseTo(600, 0);
  await p.mouse.move(view.x + 190, view.y + 120);
  await p.mouse.down();
  await p.mouse.move(view.x + 230, view.y + 152, { steps: 4 });
  await expect(p.locator('#draw-meter')).toContainText('Pan X 40');
  await press(p, 'Escape');
  await p.mouse.up();
  await expect(p.locator('#draw-meter')).toBeHidden();
  expect((await preview(p).boundingBox())!.x).toBeCloseTo(view.x, 1);
  await byText(p, 'Fit & reset view').click();
  expect((await preview(p).boundingBox())!.width).toBeCloseTo(start.width, 1);
  await byText(p, 'Done').click();
  await pick(p, 'select');
  await open(p);
  await expect(panel(p)).toHaveAttribute('data-floating-tools', 'select');
  await expect(rows(p)).toHaveCount(0);
});

test('Floating tools: latched distortion works on a single corner and is released on tool change', async ({
  page: p,
}) => {
  await blank(p);
  await pick(p, 'rectangle');
  await mark(p, [60, 60], [320, 250]);
  const before = (await canvasState(preview(p))).hash;
  await pick(p, 'free');
  await open(p);
  const latch = panel(p).getByRole('button', { name: 'Ctrl Distort' });
  await latch.click();
  await expect(latch).toHaveAttribute('aria-pressed', 'true');
  await mark(p, [60, 60], [115, 89]);
  expect((await downloadProject(p)).file.project.scenes.main.layers[1].plane?.corners).toHaveLength(4);
  expect((await canvasState(preview(p))).hash).not.toBe(before);
  await press(p, 'Control+z');
  expect((await canvasState(preview(p))).hash).toBe(before);
  await pick(p, 'select');
  await pick(p, 'free');
  await expect(latch).toHaveAttribute('aria-pressed', 'false');
});
