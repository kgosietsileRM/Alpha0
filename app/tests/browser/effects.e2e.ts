import { test, expect, type Page, type Locator } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { openStudio, drag, canvasState, changeNumber, sceneFile, downloadProject, go, inspect, card, newGraph, addNode, pickOption, pickRadio, comboValue } from './studio';

openStudio();
test.setTimeout(85000);
const label = (root: Page | Locator, name: string) => root.getByLabel(name, { exact: true });
const click = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true }).click();
const editor = (p: Page) => p.locator('[data-effect-editor]');
const open = (p: Page, kind: string) => p.locator(`[data-open-effect=${kind}]:visible`).first().click();
const close = (p: Page) => click(editor(p), 'Close effect editor');
const preset = (p: Page, name: string) => pickOption(label(editor(p), 'Effect preset'), name);
const rack = (p: Page) => p.locator('#reel');
const phase = (p: Page, t: string) => p.locator(`[data-room=${t}]`).click();
const wet = (p: Page) => canvasState(editor(p).locator('canvas[aria-label="Effect output"]'));
const dry = (p: Page) => canvasState(editor(p).locator('canvas[aria-label="Effect input"]'));
async function layer(p: Page, id: string) {
  await inspect(p, 'fx');
  await p.locator('#controls [data-act=add-effect]').click();
  await expect(p.locator('#popover [data-act=fx-add]')).toHaveCount(35);
  await p.locator(`#popover [data-act=fx-add][data-v=${id}]`).click();
}
async function clip(p: Page) {
  await p.locator('#tabs [data-v=edit]').click();
  await phase(p, 'Cut');
  await click(rack(p), 'Add video');
  const modal = p.locator('#modal');
  await modal
    .locator('[type=file]')
    .setInputFiles(fileURLToPath(new URL('../media/park.webm', import.meta.url)));
  await pickRadio(modal.locator('[name=mode]'), 'Combined');
  await modal.locator('[name=frame]').fill('0');
  await modal.locator('button[type=submit]').click();
  await expect(modal).toBeHidden();
  await go(p, 12);
  await phase(p, 'Effects');
}
async function restore(p: Page, buffer: Buffer) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'take.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#toast')).toContainText('Opened');
}
const ride = async (p: Page) =>
  (await downloadProject(p)).file.project.scenes.main.layers.find((l) => l.id === 'r')!;

test('FX: comparison, window movement and the test card do not mutate a project or leak into a PNG', async ({
  page: p,
}) => {
  const original = await sceneFile(p, 'png');
  await layer(p, 'bulge');
  const added = await ride(p),
    id = added.fx[0].id,
    processed = await sceneFile(p, 'png');
  expect(processed.equals(original)).toBe(false);
  await open(p, 'avBulge');
  const panel = editor(p);
  await expect(panel).toHaveAttribute('data-effect-scope', 'layer');
  expect((await dry(p)).visible).toBeGreaterThan(5000);
  expect(await wet(p)).not.toEqual(await dry(p));
  await click(panel, 'Wipe');
  const handle = label(panel, 'Comparison wipe');
  await drag(p, handle, 94, 0);
  expect(Number(await handle.getAttribute('aria-valuenow'))).toBeGreaterThan(57);
  const rect = (await panel.boundingBox())!;
  await drag(p, panel.locator('header'), -121, 40);
  expect((await panel.boundingBox())!.x).toBeCloseTo(rect.x - 121, 0);
  await drag(p, panel.locator('[data-dialog-resize]'), 60, 30);
  expect((await panel.boundingBox())!.width).toBeGreaterThan(rect.width + 52);
  const d = await dry(p);
  await click(panel, 'Use a test card instead of the current image');
  expect(await dry(p)).not.toEqual(d);
  await click(panel, 'Before');
  expect((await sceneFile(p, 'png')).equals(processed)).toBe(true);
  expect((await ride(p)).props).toEqual(added.props);
  await click(panel, 'Use a test card instead of the current image');
  await click(panel, 'After');
  await preset(p, 'Pinch');
  await expect(label(panel, 'Strength value')).toHaveValue('-76');
  const pinched = await ride(p);
  expect(pinched.props[id].v).toBe(-76);
  expect(pinched.props[id + '__size'].v).toBe(48);
  await p.keyboard.press('Control+z');
  await expect(label(panel, 'Strength value')).toHaveValue('53');
  expect((await ride(p)).props).toEqual(added.props);
  await p.keyboard.press('Control+Shift+z');
  await drag(p, panel.locator('canvas').last(), 82, -30);
  const moved = await ride(p);
  expect(moved.props[id + '__centerX'].v).toBeGreaterThan(58);
  expect(moved.props[id + '__centerY'].v).toBeLessThan(44);
  await changeNumber(label(panel, 'Mix value'), 0);
  expect((await sceneFile(p, 'png')).equals(original)).toBe(true);
  await p.keyboard.press('Control+z');
  await close(p);
  const { content } = await downloadProject(p);
  const result = await sceneFile(p, 'png');
  await restore(p, content);
  expect((await sceneFile(p, 'png')).equals(result)).toBe(true);
});

test('FX: inline picture settings, keyframes and connected node edits survive an embedded graph round trip', async ({
  page: p,
}) => {
  await clip(p);
  await click(rack(p), 'Picture effects');
  await expect(p.locator('[data-add-fx]')).toHaveCount(24);
  const original = await sceneFile(p, 'png');
  await p.locator('[data-add-fx=avTwirl]').click();
  await open(p, 'avTwirl');
  await preset(p, 'Reverse eddy');
  await expect.poll(async () => (await dry(p)).visible).toBeGreaterThan(5000);
  await close(p);
  await click(rack(p), 'Insert Twist automation key');
  const processed = await sceneFile(p, 'png');
  expect(processed.equals(original)).toBe(false);
  await click(rack(p), 'Link to nodes');
  await click(rack(p), 'Connect Image Output');
  expect((await sceneFile(p, 'png')).equals(processed)).toBe(true);
  await p.locator('[data-rack-view=nodes]').click();
  await card(p, 'avTwirl').locator('header strong').click();
  if (!(await p.locator('#node-properties [data-open-effect=avTwirl]').isVisible()))
    await click(rack(p), 'Node inspector');
  await p.locator('#node-properties [data-open-effect=avTwirl]').click();
  await expect(editor(p)).toHaveAttribute('data-effect-scope', 'node');
  await expect(label(editor(p), 'Twist value')).toHaveValue('-205');
  await changeNumber(label(editor(p), 'Twist value'), 145);
  await close(p);
  await p.locator('[data-rack-view=stack]').click();
  const { file, content } = await downloadProject(p);
  const clipLayer = file.project.scenes.main.layers.find((l) => l.reel?.rack?.[0]?.kind === 'avTwirl')!;
  expect(clipLayer.props[`av_${clipLayer.reel!.rack![0].id}_twist`].keys).toMatchObject([{ f: 12, v: 145 }]);
  const output = await sceneFile(p, 'png');
  expect(output.equals(processed)).toBe(false);
  await restore(p, content);
  await go(p, 12);
  expect((await sceneFile(p, 'png')).equals(output)).toBe(true);
});

test('FX: audio clip proof switches live, respects undo and keeps WAV output identical through a linked node', async ({
  page: p,
}) => {
  await clip(p);
  await click(rack(p), 'Audio effects');
  await expect(p.locator('[data-add-fx]')).toHaveCount(24);
  const drySound = await sceneFile(p, 'wav');
  await p.locator('[data-add-fx=avPitch]').click();
  await open(p, 'avPitch');
  const panel = editor(p);
  await expect(label(panel, 'After stereo waveform')).toBeVisible();
  await preset(p, 'Deep voice');
  await click(panel, 'Listen');
  await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await click(panel, 'Before');
  await expect(label(panel, 'Before stereo waveform')).toBeVisible();
  await click(panel, 'Stop');
  await close(p);
  const mixed = await sceneFile(p, 'wav');
  expect(mixed.equals(drySound)).toBe(false);
  await click(rack(p), 'Link to nodes');
  await click(rack(p), 'Connect Audio Output');
  expect((await sceneFile(p, 'wav')).equals(mixed)).toBe(true);
  await open(p, 'avPitch');
  await preset(p, 'Octave up');
  await p.keyboard.press('Control+z');
  await expect(label(panel, 'Semitones value')).toHaveValue('-5');
  await close(p);
  await click(rack(p), 'Bypass Pitch shifter');
  expect((await sceneFile(p, 'wav')).equals(drySound)).toBe(true);
  await click(rack(p), 'Bypass Pitch shifter');
  const { content } = await downloadProject(p);
  await restore(p, content);
  expect((await sceneFile(p, 'wav')).equals(mixed)).toBe(true);
});

test('FX: audio Inspector, live Mixer slot knobs, processor presets and the master proof share the same signal', async ({
  page: p,
}) => {
  const original = await sceneFile(p, 'wav');
  await p.locator('#layer-list [data-act=select-layer][data-l=a]').click();
  await inspect(p, 'sound');
  const pool = p.locator('#controls');
  await expect(label(pool, 'Add audio effect').locator('optgroup[label=Modulation] option')).toHaveCount(5);
  await pickOption(label(pool, 'Add audio effect'), 'avChorus');
  await open(p, 'avChorus');
  await preset(p, 'Silk doubles');
  await close(p);
  const chorused = await sceneFile(p, 'wav');
  expect(chorused.equals(original)).toBe(false);
  await p.locator('#tabs [data-v=edit]').click();
  await phase(p, 'Mixer');
  await click(rack(p), 'Inspect Master');
  await click(rack(p), 'Add effect to slot 2');
  await expect(p.locator('[data-add-insert]')).toHaveCount(24);
  await label(p.locator('#popover'), 'Search effects and presets').fill('Creative');
  await expect(p.locator('[data-add-insert]')).toHaveCount(4);
  await p.locator('[data-add-insert=avCrush]').click();
  const face = p.locator('[data-plugin=avCrush]');
  await expect(label(face, 'After stereo waveform')).toBeVisible();
  await click(face, 'Processor presets');
  await click(p.locator('#popover'), 'Handheld');
  await expect(label(face, 'Bit depth value')).toHaveValue('5');
  await label(rack(p), 'Slot 2 Bit depth').press('ArrowUp');
  await expect(label(face, 'Bit depth value')).toHaveValue('6');
  await click(face, 'Before');
  await expect(label(face, 'Before stereo waveform')).toBeVisible();
  await click(face, 'Dock processor');
  await click(face, 'Float processor');
  await click(face, 'Close processor');
  const crushed = await sceneFile(p, 'wav');
  expect(crushed.equals(chorused)).toBe(false);
  await click(rack(p), 'Bypass slot 2');
  expect((await sceneFile(p, 'wav')).equals(chorused)).toBe(true);
});

test('FX: an independent node exposes adjustable controls and a test signal even before wiring', async ({
  page: p,
}) => {
  await newGraph(p);
  await addNode(p, 'De-esser', 'avDeEsser');
  await p.locator('#node-properties [data-open-effect=avDeEsser]').click();
  const panel = editor(p);
  await expect(panel).toContainText('No input');
  await label(panel, 'Use test signal').click();
  await expect(label(panel, 'After stereo waveform')).toBeVisible();
  await preset(p, 'Soft esses');
  await close(p);
  const { file } = await downloadProject(p);
  const group = file.project.scenes.main.layers.find((t) => t.nodeGraph)!;
  const node = group.nodeGraph!.nodes.find((t) => t.kind === 'avDeEsser')!;
  expect(node.values).toMatchObject({ threshold: -32, hz: 6900, range: 6, release: 55 });
});

test('FX: the long picture editor stays usable in portrait and landscape and clamps on resize', async ({
  page: p,
}) => {
  await layer(p, 'innerShadow');
  await open(p, 'avInnerShadow');
  const panel = editor(p);
  for (const [width, height] of [
    [360, 715],
    [670, 355],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height });
    await expect
      .poll(async () =>
        panel.evaluate((e) => {
          const b = e.getBoundingClientRect();
          return (
            b.left >= 0 &&
            b.top >= 0 &&
            b.bottom <= innerHeight &&
            b.right <= innerWidth &&
            e.scrollWidth === e.clientWidth
          );
        })
      )
      .toBe(true);
    await preset(p, 'Paper cut');
    await changeNumber(label(panel, 'Mix value'), 82);
    await expect(label(panel, 'Mix value')).toHaveValue('82');
    await click(panel, 'Reset effect parameters');
  }
  await p.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});

test('FX: spectrum edits, cancellation and a saved clip setting transfer to the Mixer without copying automation', async ({
  page: p,
}) => {
  await p.locator('#layer-list [data-act=select-layer][data-l=a]').click();
  await inspect(p, 'sound');
  await pickOption(label(p.locator('#controls'), 'Add audio effect'), 'avPresence');
  await open(p, 'avPresence');
  const panel = editor(p),
    hz = label(panel, 'Focus value');
  await click(panel, 'Show frequency spectrum');
  const display = label(panel, 'After frequency spectrum');
  await expect(display).toBeVisible();
  await drag(p, display, 136, 0);
  const value = await hz.inputValue();
  expect(value).not.toBe('3100');
  const b = (await display.boundingBox())!;
  await p.mouse.move(b.x + 25, b.y + 30);
  await p.mouse.down();
  await p.mouse.move(b.x + 125, b.y + 30, { steps: 5 });
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await expect(hz).toHaveValue(value);
  await changeNumber(label(panel, 'Air value'), 5);
  const initial = await downloadProject(p);
  await click(panel, 'Save effect settings');
  await p.locator('#modal [name=val]').fill('Studio lead');
  await p.locator('#modal [type=submit]').click();
  expect(await comboValue(label(panel, 'Effect preset'))).toBe('saved:Studio lead');
  expect((await downloadProject(p)).file.project.scenes.main).toEqual(initial.file.project.scenes.main);
  await click(panel, 'Reset effect parameters');
  await preset(p, 'saved:Studio lead');
  await expect(hz).toHaveValue(value);
  await close(p);
  await p.locator('#tabs [data-v=edit]').click();
  await phase(p, 'Mixer');
  await click(rack(p), 'Inspect Master');
  await pickOption(label(rack(p), 'Add audio effect'), 'avPresence');
  const face = p.locator('[data-plugin=avPresence]');
  await click(face, 'Processor presets');
  await click(p.locator('#popover'), 'Studio lead');
  await expect(label(face, 'Focus value')).toHaveValue(value);
  await expect(label(face, 'Air value')).toHaveValue('5');
  await click(face, 'Processor presets');
  await click(p.locator('#popover'), 'Delete processor preset Studio lead');
  await expect(p.locator('#popover')).not.toContainText('Studio lead');
});

test('FX: device picture presets share across artwork and video, with the output still independent of comparison', async ({
  page: p,
}) => {
  await layer(p, 'halftone');
  await open(p, 'avHalftone');
  const panel = editor(p);
  await changeNumber(label(panel, 'Dot pitch value'), 17);
  await click(panel, 'Save effect settings');
  await p.locator('#modal [name=val]').fill('Paperback');
  await p.locator('#modal [type=submit]').click();
  await close(p);
  await clip(p);
  await p.locator('[data-add-fx=avHalftone]').click();
  await open(p, 'avHalftone');
  await preset(p, 'saved:Paperback');
  await expect(label(panel, 'Dot pitch value')).toHaveValue('17');
  await click(panel, 'Delete saved preset');
  await p.locator('#modal [type=submit]').click();
  expect(await comboValue(label(panel, 'Effect preset'))).toBe('');
  await expect(label(panel, 'Dot pitch value')).toHaveValue('17');
});

test('FX: searchable layer menu handles categories, keyboard selection, project presets and paste', async ({
  page: p,
}) => {
  await inspect(p, 'fx');
  const panel = p.locator('#controls'),
    menu = p.locator('#popover'),
    find = label(menu, 'Find a layer effect or preset'),
    rows = menu.locator('[data-act=fx-add]');
  const add = () => panel.locator('[data-act=add-effect]').click();
  await add();
  await find.fill('illustration');
  await expect(rows).toHaveCount(5);
  await find.press('Escape');
  await expect(rows).toHaveCount(35);
  await find.fill('Bulge and pinch');
  await expect(rows).toHaveCount(1);
  await find.press('ArrowDown');
  await expect(rows).toBeFocused();
  await p.keyboard.press('Enter');
  await open(p, 'avBulge');
  await preset(p, 'Pinch');
  await close(p);
  await click(panel, 'Effect menu');
  await menu.locator('[data-act=effect-edit][data-v^="save:"]').click();
  await p.locator('#modal [name=val]').fill('Concave 25');
  await p.locator('#modal [type=submit]').click();
  await add();
  await find.fill('Concave 25');
  await expect(rows).toHaveCount(0);
  await find.press('Enter');
  const modules = panel.locator('[data-open-effect=avBulge]');
  await expect(modules).toHaveCount(2);
  await label(panel, 'Effect menu').first().click();
  await menu.locator('[data-act=effect-edit][data-v^="copy:"]').click();
  await add();
  await menu.locator('[data-act=fx-preset][data-v=paste]').click();
  await expect(modules).toHaveCount(3);
  const rider = await ride(p);
  for (const fx of rider.fx) expect(rider.props[fx.id].v).toBe(-76);
  await add();
  await menu.locator('[data-act=fx-bypass]').click();
  expect((await ride(p)).bypass).toBe(true);
  await p.keyboard.press('Control+z');
  expect((await ride(p)).bypass).toBeFalsy();
});
