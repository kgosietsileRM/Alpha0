import { test, expect, type Page, type Locator } from '@playwright/test';
import { canvasState, downloadProject, go, inspect, openStudio, sceneFile, pickOption, setChecked, checkboxOf, comboValue } from './studio';
import type { Point } from '@/model/types';
import { submitNewProject } from './project-wizard';

openStudio();
test.setTimeout(50000);
const rows = (p: Page) => p.locator('#layer-list [data-act=select-layer]');
const row = (p: Page, name: string) => rows(p).filter({ hasText: name }).first();
const tool = (p: Page, v: string) => p.locator(`#canvas-tools [data-v="${v}"]`);
const rail = (p: Page, v: string) => p.locator(`[data-act=dock-panel][data-v="${v}"]`);
const action = (p: Page, k: string) => p.locator(`#controls [data-act="${k}"]`);
const modal = (p: Page) => p.locator('#modal');
const ok = (p: Page) => modal(p).locator('[type=submit]').click();
const preview = (p: Page) => p.locator('#preview');
const pixels = async (p: Page) => (await canvasState(preview(p))).hash;
const layers = async (p: Page) => {
  const { file } = await downloadProject(p);
  return file.project.scenes[file.scene].layers;
};
const cursor = (el: Locator) => el.evaluate((e) => getComputedStyle(e).cursor);
const number = async (el: Locator, n: number) => {
  await el.fill(String(n));
  await el.blur();
};
async function blank(p: Page) {
  await p.keyboard.press('Control+n');
  await submitNewProject(p);
  await expect(rows(p)).toHaveCount(0);
  await p.locator('#topbar [data-act=new-layer][data-v=drawing]').click();
  await expect(rows(p)).toHaveCount(1);
  await expect(p.locator('[data-art-bar]')).toBeVisible();
}
async function stroke(p: Page, a: Point, b: Point, steps = 6) {
  const r = (await preview(p).boundingBox())!;
  const at = ([x, y]: Point): Point => [r.x + x * r.width, r.y + y * r.height];
  await p.mouse.move(...at(a));
  await p.mouse.down();
  await p.mouse.move(...at(b), { steps });
  await p.mouse.up();
}
async function restore(p: Page, buffer: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'Cast.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#toast')).toContainText('Opened');
}
async function groupToSource(p: Page) {
  await p.locator('.lane [data-act=asset-create]').first().click();
  await modal(p).locator('[name=name]').fill('Miso');
  await ok(p);
  await expect(p.locator('#controls')).toContainText('1 linked');
}
async function pals(p: Page) {
  await p.locator('[data-act=brand]').click();
  await p.locator('#popover [data-act=pocket-pals]').click();
  await expect(p.locator('#viewbar')).toContainText('Pocket pals');
}

test('2D docks: use one section at a time, reclaim monitor width, change the local profile and switch cursors', async ({
  page: p,
}) => {
  const size = () => p.locator('#monitor').evaluate((el) => el.clientWidth);
  const width = await size();
  await expect(p.locator('#topbar [data-act=export]')).toHaveCount(0);
  await p.locator('[data-act=shelf][data-v=assets]').click();
  await expect(p.locator('#library')).toBeHidden();
  await rail(p, 'transform').click();
  await expect(p.locator('#inspector')).toBeHidden();
  await expect.poll(size).toBeGreaterThan(width + 480);
  await inspect(p, 'easing');
  await expect(p.locator('#controls [data-section]')).toHaveCount(1);
  await inspect(p, 'masks');
  await expect(p.locator('#ease')).toHaveCount(0);
  await inspect(p, 'transform');
  await p.locator('[data-act=shelf][data-v=fx]').click();
  await expect.poll(size).toBe(width);
  await p.locator('[data-act=profile]').click();
  await p.locator('#popover [data-act=edit-profile]').click();
  await modal(p).locator('[name=val]').fill('Art desk');
  await ok(p);
  await expect(p.locator('[data-act=profile]')).toHaveAttribute('aria-label', /Art desk/);
  const lane = p.locator('#tracks .lane[data-l=r]').first();
  const normal = await cursor(lane);
  await p.keyboard.press('c');
  await expect(p.locator('#timeline')).toHaveAttribute('data-clip', 'razor');
  await expect.poll(() => cursor(lane)).toContain('data:image/svg+xml');
  expect(await cursor(lane)).not.toEqual(normal);
  await p.keyboard.press('v');
  await expect(p.locator('#timeline')).toHaveAttribute('data-clip', 'select');
  await p.getByLabel('Open 3D views').click();
  const view = p.locator('#space-panel canvas').last();
  await p.getByLabel('Rotate in 3D').click();
  const turn = await cursor(view);
  expect(turn).toContain('data:image/svg+xml');
  await p.getByLabel('Scale in 3D').click();
  expect(await cursor(view)).not.toEqual(turn);
});

test('Drawing: two ink paths and two shapes stay separate; pixels accumulate, erase and undo on the active paint plane', async ({
  page: p,
}) => {
  await blank(p);
  const paper = p.locator('#paper');
  const brush = await cursor(paper);
  expect(brush).toContain('svg+xml');
  await stroke(p, [0.32, 0.5], [0.54, 0.46]);
  await stroke(p, [0.37, 0.39], [0.58, 0.56]);
  await tool(p, 'vector').click();
  expect(await cursor(paper)).not.toEqual(brush);
  await stroke(p, [0.11, 0.21], [0.24, 0.78]);
  await stroke(p, [0.36, 0.23], [0.56, 0.33]);
  await p.getByLabel('Vector color', { exact: true }).fill('#22e299');
  await number(p.getByLabel('Vector width', { exact: true }), 26);
  await tool(p, 'shape').click();
  await stroke(p, [0.64, 0.4], [0.73, 0.57]);
  await stroke(p, [0.78, 0.24], [0.86, 0.55]);
  await tool(p, 'pixel').click();
  await stroke(p, [0.4, 0.75], [0.6, 0.75]);
  const before = await pixels(p);
  await expect(rows(p)).toHaveCount(6);
  const stage = await layers(p),
    g = stage[0],
    paths = stage.filter((l) => l.inkPath),
    paint = stage.find((l) => l.pixelPlane)!;
  expect(stage.slice(1).every((l) => l.folder === g.id)).toBe(true);
  expect(g.drawGroup?.paint).toBe(paint.id);
  expect(stage.filter((l) => l.type === 'shape')).toHaveLength(2);
  expect(paths).toHaveLength(2);
  expect(paths.map((l) => l.drawings![1].strokes.length)).toEqual([1, 1]);
  expect(paths[0].drawings![1].strokes[0]).toMatchObject({ w: 26, color: '#22e299' });
  expect(paint.drawings![1].strokes).toHaveLength(3);
  await p.keyboard.press('e');
  await stroke(p, [0.4, 0.75], [0.6, 0.75]);
  expect(await pixels(p)).not.toBe(before);
  expect((await layers(p)).find((l) => l.pixelPlane)?.drawings?.[1].strokes.at(-1)?.eraser).toBe(true);
  await p.keyboard.press('Control+z');
  await expect.poll(() => pixels(p)).toBe(before);
  await p.locator('#canvas-tools [data-act=paint-layer]').click();
  await stroke(p, [0.3, 0.38], [0.24, 0.7]);
  const next = await layers(p);
  expect(next.filter((l) => l.pixelPlane).map((l) => l.drawings![1].strokes.length)).toEqual([1, 3]);
  await row(p, 'Draw 01').click();
  await p.keyboard.press('Control+d');
  await expect(rows(p)).toHaveCount(14);
  const duplicate = await layers(p);
  expect(duplicate[0].drawGroup?.paint).not.toBe(next[0].drawGroup?.paint);
  expect(duplicate[1].folder).toBe(duplicate[0].id);
  expect(duplicate[0].drawGroup?.paint).toBe(duplicate[1].id);
});

test('Drawing: copy and start blank pixel exposures, block locked changes and restore a project without sharing edits', async ({
  page: p,
}) => {
  await blank(p);
  await stroke(p, [0.32, 0.33], [0.48, 0.55]);
  const base = await pixels(p);
  await go(p, 12);
  await p.keyboard.press('F6');
  await stroke(p, [0.58, 0.42], [0.61, 0.48]);
  const both = await pixels(p);
  expect(both).not.toEqual(base);
  await go(p, 24);
  await p.keyboard.press('F7');
  await expect.poll(async () => (await canvasState(preview(p))).visible).toBe(0);
  await stroke(p, [0.53, 0.3], [0.7, 0.6]);
  const frame = await pixels(p);
  const paint = row(p, 'Paint 01');
  await paint.getByRole('button', { name: 'Lock Paint 01', exact: true }).click();
  await stroke(p, [0.2, 0.3], [0.55, 0.41]);
  await expect(p.locator('#toast')).toContainText('Unlock');
  expect(await pixels(p)).toEqual(frame);
  const saved = await downloadProject(p);
  const l = saved.file.project.scenes.main.layers[1];
  expect(l.cels?.map((x) => x.f)).toEqual([0, 12, 24]);
  expect(Object.values(l.drawings!).map((d) => d.strokes.length)).toEqual([1, 2, 1]);
  await restore(p, saved.content);
  await expect.poll(() => pixels(p)).toBe(frame);
  await go(p, 0);
  await expect.poll(() => pixels(p)).toBe(base);
  await go(p, 12);
  await expect.poll(() => pixels(p)).toBe(both);
});

test('Timeline: append frames at the footer, preserve all keys and audio, undo once, and extend only the clock', async ({
  page: p,
}) => {
  const extend = p.locator('[data-act=extend-time]');
  const before = (await downloadProject(p)).file.project.scenes.main;
  await extend.click();
  await p.getByLabel('Frames to add').fill('35999');
  await ok(p);
  await expect(modal(p).locator('[name=add]')).toBeVisible();
  await p.getByLabel('Frames to add').fill('96');
  await expect(checkboxOf(modal(p).locator('[name=art]'))).not.toBeChecked();
  await setChecked(modal(p).locator('[name=art]'), true);
  await ok(p);
  await expect(extend).toContainText('240 frames');
  const next = (await downloadProject(p)).file.project.scenes.main;
  expect(next.work).toEqual([0, 240]);
  expect(next.layers.map((l) => l.props)).toEqual(before.layers.map((l) => l.props));
  expect(next.markers).toEqual(before.markers);
  expect(next.layers.filter((l) => l.out === 144).map((l) => l.id)).toEqual(['c', 'a']);
  await p.keyboard.press('Control+z');
  await expect(extend).toContainText('144 frames');
  await extend.click();
  await modal(p).getByRole('button', { name: '+1 s', exact: true }).click();
  await setChecked(modal(p).locator('[name=art]'), false);
  await setChecked(modal(p).locator('[name=work]'), false);
  await ok(p);
  const clock = (await downloadProject(p)).file.project.scenes.main;
  expect(clock.n).toBe(168);
  expect(clock.work).toEqual(before.work);
  expect(clock.layers).toEqual(before.layers);
});

test('2D bones: draw a chain, rotate a keyed pose, paint and remove weights, hide rig tracks, restore identical PNGs', async ({
  page: p,
}) => {
  await blank(p);
  await tool(p, 'shape').click();
  await stroke(p, [0.25, 0.38], [0.76, 0.65]);
  const rest = await pixels(p);
  await inspect(p, 'bone2');
  await action(p, 'rig-enable').first().click();
  await stroke(p, [0.3, 0.5], [0.5, 0.5]);
  await stroke(p, [0.5, 0.5], [0.73, 0.5]);
  await expect(p.locator('[data-bone-pick]')).toHaveCount(2);
  await tool(p, 'pose').click();
  await p.locator('[data-rig-bar] [data-act=rig-key]').click();
  await go(p, 24);
  await stroke(p, [0.68, 0.5], [0.6, 0.22]);
  const bend = await pixels(p);
  expect(bend).not.toBe(rest);
  await expect(p.locator('#layer-list [data-p^=j2_]')).toHaveCount(6);
  await tool(p, 'weights').click();
  await stroke(p, [0.36, 0.64], [0.42, 0.64], 3);
  const saved = await downloadProject(p),
    l = saved.file.project.scenes.main.layers[1],
    bones = l.skeleton!.bones;
  expect(bones[1].parent).toBe(bones[0].id);
  expect(l.skeleton!.weights!.length).toBeGreaterThan(1);
  expect(l.props[`j2_${bones[1].id}_turn`].keys.map((k) => k.f)).toEqual([0, 24]);
  const weighted = await pixels(p);
  expect(weighted).not.toEqual(bend);
  const png = await sceneFile(p, 'png');
  await p.keyboard.down('Shift');
  await stroke(p, [0.36, 0.64], [0.42, 0.64]);
  await p.keyboard.up('Shift');
  await expect.poll(() => pixels(p)).toBe(bend);
  await p.keyboard.press('Control+z');
  await expect.poll(() => pixels(p)).toBe(weighted);
  await p.locator('#layer-list [data-act=rig-toggle]').click();
  await expect(p.locator('[data-rig-bar]')).toHaveCount(0);
  await expect(p.locator('#layer-list [data-p^=j2_]')).toHaveCount(0);
  await expect(p.locator('#layer-list [data-p=x]')).toHaveCount(1);
  expect((await sceneFile(p, 'png')).equals(png)).toBe(true);
  await go(p, 0);
  await expect.poll(() => pixels(p)).toBe(rest);
  await restore(p, saved.content);
  await expect.poll(() => pixels(p)).toBe(weighted);
  expect((await sceneFile(p, 'png')).equals(png)).toBe(true);
});

test('2D bones: reach with two joints, seed a rest pose with auto-key, then undo the entire gesture', async ({
  page: p,
}) => {
  await blank(p);
  await tool(p, 'shape').click();
  await stroke(p, [0.25, 0.4], [0.75, 0.65]);
  await inspect(p, 'bone2');
  await p.locator('#controls [data-act=rig-enable][data-v=chain]').click();
  await tool(p, 'reach').click();
  expect(await comboValue(p.getByLabel('IK bend', { exact: true }))).toBe('Auto');
  await go(p, 18);
  await p.keyboard.press('a');
  const rest = await pixels(p);
  await stroke(p, [0.66, 0.525], [0.55, 0.28]);
  const pose = await pixels(p);
  expect(pose).not.toBe(rest);
  const layer = (await layers(p))[1];
  const turns = Object.entries(layer.props).filter(([k]) => k.endsWith('_turn'));
  expect(turns).toHaveLength(2);
  for (const [, track] of turns) {
    expect(track.keys.map((k) => k.f)).toEqual([0, 18]);
    expect(track.keys[0].v).toBe(0);
    expect(Math.abs(track.keys[1].v)).toBeGreaterThan(5);
  }
  await p.keyboard.press('Control+z');
  await expect.poll(() => pixels(p)).toBe(rest);
  await p.keyboard.press('Control+Shift+z');
  await expect.poll(() => pixels(p)).toBe(pose);
  await go(p, 0);
  await expect.poll(() => pixels(p)).toBe(rest);
  await tool(p, 'weights').click();
  await preview(p).hover();
  await expect(p.locator('[data-brush-footprint] path')).toHaveAttribute('d', /^M/);
});

test('2D bones: bend a tilted depth card without rendering the rig or weight guides', async ({ page: p }) => {
  await blank(p);
  await tool(p, 'shape').click();
  await stroke(p, [0.3, 0.43], [0.7, 0.59]);
  await inspect(p, 'spatial');
  await action(p, 'space-card').click();
  await inspect(p, 'transform3');
  await number(p.locator('#controls [data-num=ry]'), 20);
  await inspect(p, 'bone2');
  await p.locator('#controls [data-act=rig-enable][data-v=chain]').click();
  await expect(p.locator('#space-panel')).toHaveCount(0);
  const before = await sceneFile(p, 'png');
  await p.locator('[data-rig-bar] [data-act=rig-key]').click();
  await go(p, 20);
  await tool(p, 'reach').click();
  await stroke(p, [0.6, 0.51], [0.54, 0.36]);
  const after = await sceneFile(p, 'png');
  expect(after.equals(before)).toBe(false);
  await tool(p, 'weights').click();
  expect((await sceneFile(p, 'png')).equals(after)).toBe(true);
  await p.keyboard.press('Escape');
  await inspect(p, 'spatial');
  await action(p, 'space-flat').click();
  const flat = (await layers(p))[1];
  expect(flat.skeleton?.bones.length).toBe(2);
  expect(flat.space).toBeUndefined();
});

test('2D bones: rigid cutout binding does not jump and survives conversion, editing and unique copies', async ({
  page: p,
}) => {
  await blank(p);
  await tool(p, 'shape').click();
  await stroke(p, [0.29, 0.42], [0.46, 0.51]);
  await stroke(p, [0.46, 0.41], [0.63, 0.52]);
  await row(p, 'Draw 01').click();
  await inspect(p, 'bone2');
  await action(p, 'rig-enable').first().click();
  await stroke(p, [0.29, 0.47], [0.46, 0.47]);
  await stroke(p, [0.46, 0.47], [0.62, 0.47]);
  await tool(p, 'bind').click();
  const rest = await pixels(p);
  await stroke(p, [0.54, 0.48], [0.54, 0.48]);
  await expect(action(p, 'rig-unbind')).toBeVisible();
  expect(await pixels(p)).toBe(rest);
  await tool(p, 'pose').click();
  await p.locator('[data-rig-bar] [data-act=rig-key]').click();
  await go(p, 24);
  await stroke(p, [0.58, 0.47], [0.54, 0.27]);
  const posed = await pixels(p);
  expect(posed).not.toBe(rest);
  await tool(p, 'bind').click();
  await action(p, 'rig-unbind').click();
  expect(await pixels(p)).toEqual(posed);
  await p.keyboard.press('Control+z');
  await expect(action(p, 'rig-unbind')).toBeVisible();
  await p.keyboard.press('Escape');
  const png = await sceneFile(p, 'png');
  await groupToSource(p);
  const file = (await downloadProject(p)).file;
  const inst = file.project.scenes.main.layers[0],
    source = file.project.scenes[inst.child!];
  expect(source.layers[1].parent).toBe(source.layers[0].id);
  expect(source.layers[1].socket2).toBe(source.layers[0].skeleton?.bones[1].id);
  expect((await sceneFile(p, 'png')).equals(png)).toBe(true);
  await action(p, 'asset-copy').click();
  await inspect(p, 'instance');
  await action(p, 'unique-comp').click();
  const final = (await downloadProject(p)).file;
  const [copy, original] = final.project.scenes.main.layers;
  expect(copy.child).not.toBe(original.child);
  expect(copy.src).not.toBe(original.src);
  expect(final.project.scenes[copy.child!].layers[0].skeleton).toEqual(source.layers[0].skeleton);
});

test('Characters: define states, a static accessory and a slider, then animate, edit the shared source and reopen both instances', async ({
  page: p,
}) => {
  await blank(p);
  await tool(p, 'shape').click();
  await stroke(p, [0.32, 0.38], [0.43, 0.55]);
  await stroke(p, [0.52, 0.38], [0.63, 0.55]);
  await stroke(p, [0.46, 0.62], [0.48, 0.68]);
  await groupToSource(p);
  const design = async (kind: string, name: string) => {
    await p.locator('#controls').getByRole('button', { name: 'Add property', exact: true }).click();
    await modal(p).getByRole('button', { name: kind, exact: true }).click();
    await modal(p).getByLabel('Property name').fill(name);
  };
  await design('Variants', 'Pose');
  await modal(p).getByLabel('State name').fill('Happy');
  await p.locator('[data-choice="1"]').click();
  await modal(p).getByLabel('State name').fill('Sad');
  await ok(p);
  await design('Switch', 'Hat');
  const checks = modal(p).locator('[data-designer] [role="checkbox"]');
  await setChecked(checks.nth(0), false);
  await setChecked(checks.nth(2), true);
  await setChecked(checks.last(), false);
  await ok(p);
  await design('Slider', 'Tilt');
  await pickOption(modal(p).getByLabel('Child layer'), { label: 'Shape 01' });
  await ok(p);
  const hat = p.locator('#controls input[aria-label=Hat]'),
    pose = p.locator('#controls [aria-label="Pose"]'),
    tilt = p.locator('#controls [data-num][aria-label=Tilt]');
  await p.locator('[data-control]').first().locator('[data-act=key]').click();
  await go(p, 18);
  await pickOption(pose, { label: 'Sad' });
  await setChecked(hat, false);
  await number(tilt, 33);
  await action(p, 'asset-copy').click();
  await expect(hat).toBeChecked();
  expect(await comboValue(pose)).toBe('0');
  await number(tilt, -60);
  const before = await pixels(p);
  await action(p, 'open-comp').click();
  await row(p, 'Shape 01').click();
  await inspect(p, 'content');
  await p.getByLabel('Fill color', { exact: true }).fill('#00ff99');
  await p.locator('#monitor [data-act=scene-back]').click();
  await expect.poll(() => pixels(p)).not.toBe(before);
  await expect(tilt).toHaveValue('-60');
  await expect(p.locator('#controls')).toContainText('2 linked');
  const saved = await downloadProject(p),
    [a, b] = saved.file.project.scenes.main.layers,
    source = saved.file.project.scenes[a.child!],
    defs = source.character!.controls;
  expect(b.child).toBe(a.child);
  expect(a.props[defs[0].key].keys).toEqual([]);
  expect(b.props[defs[0].key].keys.map((k) => [k.f, k.v, k.e])).toEqual([
    [0, 0, 'Hold'],
    [18, 1, 'Hold'],
  ]);
  expect(a.props[defs[1].key]).toMatchObject({ control: 'fixed', v: 1, keys: [] });
  expect(b.props[defs[1].key].v).toBe(0);
  expect(b.props[defs[2].key].v).toBe(33);
  expect(source.layers.find((l) => l.name === 'Shape 01')!.fill).toBe('#00ff99');
  const png = await sceneFile(p, 'png');
  await restore(p, saved.content);
  await expect(tilt).toHaveValue('-60');
  await p.locator(`#layer-list [data-act=select-layer][data-l="${b.id}"]`).click();
  await expect(tilt).toHaveValue('33');
  await expect(hat).not.toBeChecked();
  expect(await comboValue(pose)).toBe('1');
  expect((await sceneFile(p, 'png')).equals(png)).toBe(true);
  await go(p, 17);
  expect(await comboValue(pose)).toBe('0');
});

test('Characters: keep an off-center pivot and pick either copy through the transparent source margin', async ({
  page: p,
}) => {
  await blank(p);
  await tool(p, 'shape').click();
  await stroke(p, [0.16, 0.34], [0.24, 0.58]);
  const before = await sceneFile(p, 'png');
  await groupToSource(p);
  expect((await sceneFile(p, 'png')).equals(before)).toBe(true);
  const first = (await layers(p))[0];
  expect(first.props.x.v).toBeGreaterThan(375);
  expect(first.props.x.v).toBeLessThan(395);
  expect(first.props.x.v - first.props.ax.v).toBe(960);
  await action(p, 'asset-copy').click();
  await p.keyboard.press('v');
  await stroke(p, [0.2, 0.47], [0.2, 0.33]);
  const [second, lead] = await layers(p);
  expect(lead.id).toEqual(first.id);
  expect(second.props.y.v).toBe(first.props.y.v);
  expect(lead.props.y.v).toBeLessThan(first.props.y.v - 80);
});

test('Pocket pals: animate a real wrist, freeze it separately on each copy and return to the original project', async ({
  page: p,
}) => {
  const start = await pixels(p);
  await pals(p);
  const frame = await pixels(p);
  expect(frame).not.toBe(start);
  await expect(p.locator('#controls [data-control]')).toHaveCount(5);
  const wave = p.locator('[data-num][aria-label=Wave]');
  await expect(wave).toHaveValue('-14');
  await number(wave, -40);
  await expect.poll(() => pixels(p)).not.toBe(frame);
  await p.keyboard.press('Control+z');
  await expect.poll(() => pixels(p)).toBe(frame);
  await p.getByRole('button', { name: 'Edit Wave', exact: true }).click();
  await setChecked(modal(p).getByLabel('Allow animation'), false);
  await ok(p);
  const [lead, echo] = await layers(p);
  const k = Object.keys(lead.props).find((k) => lead.props[k].label === 'Wave')!;
  expect(lead.props[k]).toMatchObject({ v: -14, control: 'fixed', keys: [] });
  expect(echo.props[k]).toMatchObject({ v: -30, control: 'fixed', keys: [] });
  await p.locator('#monitor [data-act=scene-back]').click();
  await expect.poll(() => pixels(p)).toBe(start);
});

test.describe('touch 2D rails', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('uses narrow drawers for a rig and shared property design while retaining access to the time extension', async ({
    page: p,
  }) => {
    await pals(p);
    await rail(p, 'character').tap();
    await expect(p.locator('#inspector')).toBeVisible();
    await p.getByRole('button', { name: 'Edit Expression', exact: true }).tap();
    const popup = modal(p).locator('[role=dialog]');
    expect(await popup.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(popup.locator('[type=submit]')).toBeInViewport();
    await p.keyboard.press('Escape');
    await action(p, 'open-comp').tap();
    await expect(p.locator('#inspector')).toBeHidden();
    await row(p, 'Waving arm').locator('[data-act=rig-toggle]').tap();
    await expect(p.locator('[data-rig-bar]')).toBeVisible();
    await rail(p, 'bone2').tap();
    await expect(p.locator('#controls')).toContainText('Wrist');
    await p.locator('#inspector [data-act=dock-close]').tap();
    await p.keyboard.press('Escape');
    await p.setViewportSize({ width: 320, height: 640 });
    await p.locator('[data-act=extend-time]').tap();
    await expect(popup.locator('[name=add]')).toBeVisible();
    await expect(popup.locator('[type=submit]')).toBeInViewport();
  });
});

test('SVG files import as editable vectors, including beside other media', async ({ page }) => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<g transform="translate(10 10) scale(2)"><rect x="0" y="0" width="20" height="10" fill="#ff0000" stroke="#00ff00" stroke-width="3"/></g>' +
    '<path d="M0 50 L40 50" stroke="#0000ff" stroke-width="2" fill="none"/></svg>';
  const badge = { name: 'Badge.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) };
  await page.locator('#fileInput').setInputFiles(badge);
  await expect(page.locator('#toast')).toContainText('editable');
  await expect(row(page, 'SVG fill')).toBeVisible();
  await expect(row(page, 'SVG stroke')).toHaveCount(2);
  const strokes = (await layers(page)).flatMap((l) => l.drawings?.[1]?.strokes ?? []);
  // The rect stroke doubles with its group scale; the path stroke is untouched.
  expect(strokes.some((s) => Math.abs(s.w - 6) < 1e-9)).toBe(true);
  expect(strokes.some((s) => Math.abs(s.w - 2) < 1e-9)).toBe(true);
  // A sibling raster imports as media beside the vectorized SVG.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64'
  );
  await page.locator('#fileInput').setInputFiles([
    { name: 'Shapes.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) },
    { name: 'dot.png', mimeType: 'image/png', buffer: png },
  ]);
  await expect(page.locator('#toast')).toContainText('editable');
  const { file } = await downloadProject(page);
  expect(file.project.media.some((m) => m.name === 'dot.png')).toBe(true);
  expect(file.project.media.some((m) => /\.svg$/i.test(m.name))).toBe(false);
});
