import { expect, test, type Page, type Locator } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { canvasState, changeNumber, downloadProject, go, inspect, openStudio, sceneFile, pickOption, setChecked, pickRadio, comboValue, comboboxOf } from './studio';
import type { ProjectFile } from '@/model/types';

openStudio();
test.setTimeout(65000);
const pane = (p: Page) => p.locator('#controls');
const button = (p: Page, name: string) => pane(p).getByRole('button', { name, exact: true });
const control = (p: Page, name: string) => pane(p).getByLabel(name, { exact: true });
const value = (p: Page, k: string) => pane(p).locator(`[data-num="${k}"]`).first();
const act = (p: Page, n: string) => button(p, n).first().click();
const select = (p: Page, n: string, v: string) => pickOption(control(p, n).first(), v);
const enter = (p: Page, k: string, n: number) => changeNumber(value(p, k), n);
const key = (p: Page, k: string) => pane(p).locator(`[data-diamond="r:${k}"]`).first().click();
const hash = async (p: Page) => (await canvasState(p.locator('#preview'))).hash;
const rider = (file: ProjectFile) => file.project.scenes.main.layers.find((l) => l.id === 'r')!;
const saved = async (p: Page) => rider((await downloadProject(p)).file);
const at = (file: ProjectFile, k: string, frame = 48) => rider(file).props[k].keys.find((q) => q.f === frame);
async function more(p: Page, label: string) {
  const b = button(p, label).first();
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click();
  await expect(b).toHaveAttribute('aria-expanded', 'true');
}
async function reload(p: Page, buffer: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'Studio.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#toast')).toContainText('Opened');
  await expect(p.locator('#appbuttons [data-act=undo]')).toBeDisabled();
}
async function undo(p: Page) {
  await p.keyboard.press('Control+z');
  await expect(p.locator('#toast')).toContainText('Undone');
}
const scalar = (p: Page, n: string, v: number) => changeNumber(control(p, n).first(), v);
const byEnd = (p: Page, suffix: string) => pane(p).locator(`[data-num$="${suffix}"]`).first();
const numberKey = async (q: Locator) => (await q.getAttribute('data-num'))!;

test('Inspector: transform pivots compensate at the current frame; skew, fit, flips and undo stay editable', async ({
  page: p,
}) => {
  await inspect(p, 'transform');
  await more(p, 'Anchor & skew');
  const source = await saved(p);
  await act(p, 'Anchor top left');
  await expect(button(p, 'Anchor top left')).toHaveAttribute('aria-pressed', 'true');
  const pinned = await saved(p);
  expect(pinned.props.ax.v).not.toBe(0);
  expect(pinned.props.ay.v).not.toBe(0);
  const xy = (l: typeof source, k: string) => l.props[k].keys.find((t) => t.f === 48)!.v;
  // Undo the transformed local origin analytically; the visual center must not move.
  const a = xy(pinned, 'x') - xy(source, 'x'),
    b = xy(pinned, 'y') - xy(source, 'y');
  expect(Math.hypot(a, b)).toBeCloseTo(Math.hypot(pinned.props.ax.v, pinned.props.ay.v), 2);
  await undo(p);
  // The Rider origin is not exactly at the center of its asymmetric bounding box.
  expect((await saved(p)).props).toEqual(source.props);
  const plain = await hash(p);
  await enter(p, 'skewY', 13);
  await expect.poll(() => hash(p)).not.toBe(plain);
  await act(p, 'Clear skew');
  await expect.poll(() => hash(p)).toBe(plain);
  await more(p, 'Align, fit & flip');
  await act(p, 'Fit');
  await act(p, 'Flip X');
  const mirrored = await saved(p);
  expect(mirrored.props.sx.v).toBeLessThan(-100);
  expect(mirrored.props.sy.v).toBeGreaterThan(100);
  await undo(p);
  expect((await saved(p)).props.sx.v).toBeCloseTo(mirrored.props.sy.v, 2);
});

test('Inspector: 2.5D card depth, tilt presets and one-step keying round-trip at the playhead', async ({
  page: p,
}) => {
  await inspect(p, 'spatial');
  await more(p, 'Start at depth');
  await act(p, 'Near');
  await more(p, 'Depth & tilt');
  await expect(pane(p)).toContainText('Effective depth');
  expect((await saved(p)).props.z.v).toBeLessThan(0);
  await act(p, 'Far');
  await act(p, 'Right');
  await act(p, 'Key depth & tilt');
  const { file, content } = await downloadProject(p);
  expect(rider(file).space?.role).toBe('Card');
  expect(at(file, 'z')?.v).toBeGreaterThan(0);
  expect(at(file, 'ry')?.v).toBe(25);
  expect(at(file, 'rx')?.v).toBe(0);
  expect(at(file, 'parallax')?.v).toBe(100);
  await undo(p);
  expect((await saved(p)).props.ry.keys).toHaveLength(0);
  await reload(p, content);
  const card = await saved(p);
  expect(card.props.ry).toEqual(rider(file).props.ry);
  expect(card.space).toEqual(rider(file).space);
});

test('Inspector: custom bone chains, linked endpoints, pivots and branch keys survive a reload', async ({
  page: p,
}) => {
  await inspect(p, 'bone2');
  await more(p, 'Custom chain');
  await scalar(p, 'Segments', 3);
  await select(p, 'Direction', 'Down');
  await act(p, 'Create 3-bone chain');
  await control(p, 'Active bone').click();
  await expect(p.getByRole('option')).toHaveCount(3);
  await p.keyboard.press('Escape');
  await pickOption(control(p, 'Active bone'), { index: 0 });
  await more(p, 'Rest geometry');
  await setChecked(control(p, 'Move connected endpoints'), true);
  await scalar(p, 'Rest length', 72);
  await scalar(p, 'Rest angle', 20);
  await act(p, 'Midpoint');
  await more(p, 'Joint & branch pose');
  await act(p, 'Key branch');
  const { file, content } = await downloadProject(p),
    l = rider(file),
    bones = l.skeleton!.bones;
  const [first, child] = bones;
  expect(first.b).toEqual(child.a);
  expect(Math.hypot(first.b[0] - first.a[0], first.b[1] - first.a[1])).toBeCloseTo(72, 2);
  expect(first.pivot![0]).toBeCloseTo((first.a[0] + first.b[0]) / 2, 2);
  for (const bone of bones) expect(at(file, `j2_${bone.id}_turn`)).toBeDefined();
  await undo(p);
  expect((await saved(p)).props[`j2_${first.id}_turn`].keys).toHaveLength(0);
  await reload(p, content);
  expect((await saved(p)).skeleton!.bones).toEqual(bones);
});

test('Inspector: easing mirrors handles and sets extrapolation without altering other times', async ({
  page: p,
}) => {
  await inspect(p, 'easing');
  await select(p, 'Channel', 'x');
  await more(p, 'Bézier handles');
  await act(p, 'Wind up');
  await setChecked(control(p, 'Mirror numeric edits'), true);
  await scalar(p, 'X2', 0.78);
  await expect(control(p, 'X1')).toHaveValue('0.22');
  await more(p, 'Outside keyframes');
  await select(p, 'After last', 'Ping-pong');
  await select(p, 'Before first', 'Continue');
  const { file } = await downloadProject(p);
  const x = rider(file).props.x;
  expect(at(file, 'x')).toMatchObject({ e: 'Custom', b: [0.22, -0.41, 0.78, 1] });
  expect(at(file, 'x', 22)?.e).toBe('Ease In Out');
  expect(x).toMatchObject({ before: 'Continue', after: 'Ping-pong' });
  await act(p, 'Previous');
  await expect(p.locator('#timecode')).toHaveText('00:00:00:22');
  await act(p, 'Loop both');
  expect((await saved(p)).props.x).toMatchObject({ before: 'Cycle', after: 'Cycle' });
  await undo(p);
  expect((await saved(p)).props.x).toEqual(x);
});

test('Inspector: effects render, bypass, preserve keyed mix on duplication, and undo as a stack', async ({
  page: p,
}) => {
  await inspect(p, 'fx');
  const base = await hash(p);
  await more(p, 'Quick looks');
  await act(p, 'Two-tone');
  await expect.poll(() => hash(p)).not.toBe(base);
  const preview = await hash(p);
  await undo(p);
  await expect.poll(() => hash(p)).toBe(base);
  await p.keyboard.press('Control+Shift+z');
  await expect.poll(() => hash(p)).toBe(preview);
  await setChecked(control(p, 'Bypass effect stack'), true);
  await expect.poll(() => hash(p)).toBe(base);
  await setChecked(control(p, 'Bypass effect stack'), false);
  await more(p, 'Mix & options');
  const row = byEnd(p, '__mix'),
    mix = await numberKey(row);
  await changeNumber(row, 58);
  await key(p, mix);
  await select(p, 'Effect blend', 'Overlay');
  await act(p, 'Duplicate');
  const result = await saved(p);
  expect(result.fx.map((t) => t.type)).toEqual(['poster', 'duo', 'poster']);
  const copy = result.fx[2];
  expect(copy.blend).toBe('Overlay');
  expect(result.props[copy.id + '__mix'].keys).toEqual([{ ...result.props[mix].keys[0], v: 58 }]);
  await changeNumber(row, 20);
  const { file, content } = await downloadProject(p);
  expect(at(file, mix)?.v).toBe(20);
  expect(at(file, copy.id + '__mix')?.v).toBe(58);
  const output = await sceneFile(p, 'png');
  await reload(p, content);
  expect((await saved(p)).fx).toEqual(rider(file).fx);
  expect((await sceneFile(p, 'png')).equals(output)).toBe(true);
});

test('Inspector: masks retain independent corner keys, change outline, reorder and render after save', async ({
  page: p,
}) => {
  await inspect(p, 'masks');
  await more(p, 'Mask presets');
  await act(p, 'Frame');
  await more(p, 'Shape & order');
  const corners = byEnd(p, 'round'),
    k = await numberKey(corners);
  await changeNumber(corners, 50);
  await key(p, k);
  const picture = await hash(p);
  await act(p, 'Duplicate');
  const ops = pane(p).locator('[data-mask]');
  await expect(ops).toHaveCount(2);
  await pickOption(ops.last(), 'Difference');
  await button(p, 'Shape & order').last().click();
  await button(p, 'Move up').last().click();
  expect(await comboValue(ops.first())).toBe('Difference');
  await changeNumber(byEnd(p, 'round'), 19);
  await pickOption(control(p, 'Outline').first(), 'Ellipse');
  await act(p, '1 : 1');
  const { file, content } = await downloadProject(p);
  const [a, b] = rider(file).masks;
  expect(a).toMatchObject({ kind: 'Ellipse', mode: 'Difference' });
  expect(b).toMatchObject({ kind: 'Rectangle', mode: 'Add' });
  expect(at(file, a.id + 'round')?.v).toBe(19);
  expect(at(file, b.id + 'round')?.v).toBe(50);
  await act(p, 'Disable all');
  expect((await saved(p)).masks.every((m) => m.off)).toBe(true);
  await reload(p, content);
  expect((await saved(p)).masks).toEqual(rider(file).masks);
  await inspect(p, 'masks');
  await pane(p).getByLabel('Delete mask', { exact: true }).first().click();
  await expect.poll(() => hash(p)).toBe(picture);
});

test('Inspector: compositing samples motion and blends matte levels before inversion', async ({
  page: p,
}) => {
  await inspect(p, 'composite');
  const base = await hash(p);
  await more(p, 'Matte refinement');
  await select(p, 'Track matte', 'v');
  await enter(p, 'matteMix', 0);
  await expect.poll(() => hash(p)).toBe(base);
  await enter(p, 'matteMix', 88);
  await expect.poll(() => hash(p)).not.toBe(base);
  const covered = await hash(p);
  await act(p, 'Invert matte');
  await expect.poll(() => hash(p)).not.toBe(covered);
  await enter(p, 'matteBlack', 10);
  await enter(p, 'matteWhite', 90);
  await enter(p, 'matteSoft', 12);
  await more(p, 'Motion shutter');
  await setChecked(control(p, 'Sample motion'), true);
  await select(p, 'Samples', '6');
  await enter(p, 'shutter', 240);
  await enter(p, 'phaseBlur', -90);
  const { file, content } = await downloadProject(p);
  const l = rider(file);
  expect(l).toMatchObject({ motionSamples: 6, blur: true, matte: 'v', matteMode: 'Alpha Inverted' });
  expect(l.props).toMatchObject({
    shutter: { v: 240 },
    phaseBlur: { v: -90 },
    matteSoft: { v: 12 },
    matteBlack: { v: 10 },
    matteWhite: { v: 90 },
    matteMix: { v: 88 },
  });
  const png = await sceneFile(p, 'png');
  await reload(p, content);
  expect((await sceneFile(p, 'png')).equals(png)).toBe(true);
});

test('Inspector: parent and rig constraint mix, keyed offsets and reset affect the preview', async ({
  page: p,
}) => {
  await inspect(p, 'rig');
  const start = await hash(p);
  await select(p, 'Constraint', 'Position');
  await select(p, 'Target', 'h');
  await more(p, 'Constraint tuning');
  await expect.poll(() => hash(p)).not.toBe(start);
  const full = await hash(p);
  await enter(p, 'follow', 0);
  await expect.poll(() => hash(p)).toBe(start);
  await enter(p, 'follow', 31);
  await enter(p, 'followX', 60);
  await key(p, 'follow');
  const l = await saved(p);
  expect(l.props.follow.keys[0]).toMatchObject({ f: 48, v: 31 });
  expect(l.props.followX.v).toBe(60);
  expect(await hash(p)).not.toEqual(full);
  await act(p, 'Reset tuning');
  await expect.poll(() => hash(p)).toBe(full);
  await act(p, 'Clear target');
  await expect.poll(() => hash(p)).toBe(start);
});

test('Inspector: timing moves and stretches existing keys once and freezes the slipping source, not transforms', async ({
  page: p,
}) => {
  await inspect(p, 'timing');
  await more(p, 'Range & stretch');
  await scalar(p, 'Start frame', 3);
  await scalar(p, 'Duration', 156);
  let l = await saved(p);
  expect(l).toMatchObject({ in: 3, out: 159 });
  expect(l.props.x.keys[1].f).toBe(25);
  await setChecked(control(p, 'Stretch keys with duration'), true);
  await scalar(p, 'Duration', 78);
  l = await saved(p);
  expect(l).toMatchObject({ in: 3, out: 81, rate: 2 });
  expect(l.props.x.keys[1].f).toBe(14);
  await undo(p);
  await more(p, 'Source playback');
  await scalar(p, 'Source speed', 150);
  await scalar(p, 'Source slip', 7);
  await pane(p).locator('[data-act=time-remap]').click();
  await expect(value(p, 'source')).toHaveValue('74.5');
  const mapped = await saved(p);
  expect(mapped.props.source.keys.map((t) => [t.f, t.v])).toEqual([
    [3, 7],
    [158, 239.5],
  ]);
  await act(p, 'Freeze here');
  await expect(control(p, 'Hold frame')).toHaveValue('74.5');
  await go(p, 64);
  await expect(control(p, 'Hold frame')).toHaveValue('74.5');
  await act(p, 'Release freeze');
  await pane(p).locator('[data-act=time-remap]').click();
  expect((await saved(p)).props.source).toEqual(mapped.props.source);
  await act(p, 'Reset source');
  l = await saved(p);
  expect(l).toMatchObject({ in: 3, out: 159, cycle: 'None', rate: 1, offset: 0, freeze: null });
  await act(p, 'Trim in here');
  l = await saved(p);
  expect(l.in).toBe(64);
  expect(l.offset).toBe(61);
  expect(l.props.x.keys[1].f).toBe(25);
});

test('Inspector: expressions validate drafts, edit links, disable, copy, bake and undo without changing the source', async ({
  page: p,
}) => {
  await inspect(p, 'expressions');
  await select(p, 'Channel', 'rot');
  await more(p, 'Inline editor');
  const text = control(p, 'Inline expression');
  await text.fill('1 / 0');
  await expect(pane(p)).toContainText('Not a finite number');
  await expect(button(p, 'Apply formula')).toBeDisabled();
  await text.press('Escape');
  await expect(text).toHaveValue('');
  await select(p, 'Starter', 'Pulse');
  await expect(text).toHaveValue(/sin/);
  await text.fill('frame * 2 + 1');
  await text.press('Control+Enter');
  await expect(pane(p)).toContainText('97');
  await act(p, 'Copy');
  await select(p, 'Channel', 'opacity');
  await more(p, 'Inline editor');
  await act(p, 'Paste');
  await expect(text).toHaveValue('frame * 2 + 1');
  await act(p, 'Revert');
  await act(p, 'Link');
  await pickOption(p.locator('#modal [name=from]'), 'r:rot');
  await p.locator('#modal [type=submit]').click();
  await more(p, 'Link controls');
  await scalar(p, 'Multiplier', 0.5);
  await scalar(p, 'Delay', 2);
  await scalar(p, 'Offset', 4);
  await expect(pane(p)).toContainText('50.5');
  await select(p, 'Channel', 'rot');
  await more(p, 'Bake to keys');
  await scalar(p, 'Every', 7);
  const original = await saved(p);
  expect(original.props.opacity.link).toMatchObject({ id: 'r', k: 'rot', delay: 2, mul: 0.5, offset: 4 });
  await act(p, 'Bake 22 keys');
  const { file, content } = await downloadProject(p);
  const baked = rider(file).props.rot;
  expect(baked.off).toBe(true);
  expect(baked.keys).toHaveLength(22);
  expect(baked.keys.at(-1)).toEqual({ f: 143, v: 287, e: 'Linear' });
  await undo(p);
  expect((await saved(p)).props.rot).toEqual(original.props.rot);
  await reload(p, content);
  expect((await saved(p)).props.rot).toEqual(baked);
});

test('Inspector: linked picture and sound stay aligned, detach explicitly, and relink only when matched', async ({
  page: p,
}) => {
  await p.locator('#tabs [data-v=edit]').click();
  await p.locator('[data-room=Cut]').click();
  await p.locator('#reel [aria-label="Add video"]').click();
  const modal = p.locator('#modal');
  await modal
    .locator('[type=file]')
    .setInputFiles(fileURLToPath(new URL('../media/park.webm', import.meta.url)));
  await expect(comboboxOf(modal.locator('[name=asset]'))).toHaveText('park.webm');
  await pickRadio(modal.locator('[name=mode]'), '"Linked rows"');
  await modal.locator('[name=frame]').fill('24');
  await modal.locator('[type=submit]').click();
  await expect(modal).toBeHidden();
  await p.locator('#topbar [data-v=timeline]').click();
  const paired = async () =>
    (await downloadProject(p)).file.project.scenes.main.layers.filter((l) => l.name.includes('park.webm'));
  const pair = await paired();
  expect(pair).toHaveLength(2);
  const video = pair.find((l) => l.type === 'video')!;
  await p.locator(`#layer-list [data-act=select-layer][data-l="${video.id}"]`).click();
  await inspect(p, 'timing');
  await more(p, 'Range & stretch');
  await scalar(p, 'Start frame', 12);
  await more(p, 'Source playback');
  await scalar(p, 'Source speed', 125);
  for (const l of await paired()) expect(l).toMatchObject({ in: 12, rate: 1.25 });
  await act(p, 'Unlink picture and sound');
  await expect(button(p, 'Relink picture and sound')).toBeVisible();
  await act(p, 'Relink picture and sound');
  expect((await paired()).every((l) => !!l.reel?.pair)).toBe(true);
  await act(p, 'Unlink picture and sound');
  await scalar(p, 'Source slip', 5);
  await expect(button(p, 'Relink picture and sound')).toHaveCount(0);
  const final = await paired();
  expect(final.find((l) => l.type === 'video')!.offset).toBe(5);
  expect(final.find((l) => l.type === 'audio')!.offset || 0).toBe(0);
});

test('Inspector: expanding advanced tools is read-only, locked layers also block keyboard edits', async ({
  page: p,
}) => {
  const original = await saved(p);
  await inspect(p, 'expressions');
  await more(p, 'Inline editor');
  await control(p, 'Inline expression').fill('frame + 9');
  await inspect(p, 'timing');
  await more(p, 'Source playback');
  await inspect(p, 'fx');
  await more(p, 'Quick looks');
  await expect(p.locator('#appbuttons [data-act=undo]')).toBeDisabled();
  expect(await saved(p)).toEqual(original);
  await p.locator('#layer-list [data-v="r:lock"]').click();
  await expect(pane(p).locator('[data-section=fx] [inert]')).toBeAttached();
  await pane(p)
    .locator('[data-tools="Quick looks"] button')
    .last()
    .evaluate((el: HTMLButtonElement) => el.focus());
  await expect(pane(p).locator('[data-tools] button:focus')).toHaveCount(0);
  await pane(p).locator('[data-v="r:lock"]').click();
  await act(p, 'Neon glow');
  expect((await saved(p)).fx).toHaveLength(3);
});
test.describe('Small inspector', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 760 } });
  test('Inspector: all ten panels fit the phone drawer with expanded controls', async ({ page: p }) => {
    for (const [id, details] of [
      ['transform', 'Anchor & skew'],
      ['spatial', 'Start at depth'],
      ['bone2', 'Custom chain'],
      ['easing', 'Bézier handles'],
      ['composite', 'Motion shutter'],
      ['fx', 'Quick looks'],
      ['masks', 'Mask presets'],
      ['rig', 'Constraint tuning'],
      ['timing', 'Range & stretch'],
      ['expressions', 'Inline editor'],
    ]) {
      await p.locator(`[data-act=dock-panel][data-v="${id}"]`).tap();
      await expect(pane(p).locator(`[data-section="${id}"]`)).toBeVisible();
      const b = button(p, details).first();
      await b.tap();
      await expect(b).toHaveAttribute('aria-expanded', 'true');
      const panel = pane(p).locator(`[data-tools="${details}"]`);
      await expect(panel).toBeInViewport();
      expect(await pane(p).evaluate((e) => e.scrollWidth - e.clientWidth), id).toBeLessThan(2);
      await p.locator('#inspector [data-act=dock-close]').tap();
      await expect(p.locator('#inspector')).toBeHidden();
    }
  });
});
