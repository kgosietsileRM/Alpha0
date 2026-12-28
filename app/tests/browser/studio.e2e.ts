import { inspect, pickOption, checkboxOf, comboboxOf } from './studio';
import { submitNewProject } from './project-wizard';
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import {
  openStudio,
  go,
  drag,
  downloadProject,
  card,
  socket,
  connectSockets,
  newGraph,
  changeNumber,
  addNode,
  graphMenu,
  preset,
  saveFile,
  canvasState,
  sceneFile,
} from './studio';

openStudio();

test('plays, pauses, steps and shares a frame across all seven views', async ({ page }) => {
  await expect(page.locator('#tabs button')).toHaveCount(7);
  await expect(page.locator('#tabs button')).toHaveText(Array(7).fill(''));
  await expect(page.locator('#tabs [data-v=nodes]')).toHaveAttribute('aria-label', 'Node Graph Editor');
  await expect(page.locator('#layer-list [data-act=select-layer]')).toHaveCount(7);
  await page.keyboard.press('Space');
  await expect(page.locator('#timecode')).not.toHaveText('00:00:02:00');
  await page.keyboard.press('Space');
  await expect(page.locator('#transport [data-act=play]')).toHaveAttribute('aria-label', /^Play/);
  await go(page, 60);
  await page.keyboard.press('k');
  const key = page.locator('.lane[data-l=r][data-p=x] [data-key="60"]');
  await expect(key).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(key).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(key).toHaveCount(1);
  for (const mode of ['comp', 'dope', 'graph', 'sheet', 'nodes', 'timeline']) {
    await page.locator(`#tabs [data-v=${mode}]`).click();
    await expect(page.locator('#timeline')).toHaveAttribute('data-mode', mode);
    await expect(page.locator('#timecode')).toHaveText('00:00:02:12');
    if (mode === 'graph') await expect(page.locator('#graph [data-key="60"][data-props=x]')).toBeVisible();
    if (mode === 'nodes') await expect(page.locator('#node-editor [data-v=nodes]')).toBeVisible();
    if (mode === 'sheet') await expect(page.locator('.xs-row.on')).toHaveAttribute('data-xf', '60');
  }
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#timecode')).toHaveText('00:00:02:13');
});

test('keeps numeric fields, drags, easing and graph editing in sync', async ({ page }) => {
  const x = page.locator('#controls [data-num=x]');
  await expect(x).toHaveValue('930');
  await x.fill('880');
  await x.press('Enter');
  await expect(x).toHaveValue('880');
  await page.keyboard.press('Control+z');
  await expect(x).toHaveValue('930');
  await inspect(page, 'easing');
  await drag(page, page.locator('[data-ease-point="1"]'), 10, 18);
  await expect(page.locator('#ename')).toHaveText('Custom');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#ename')).toHaveText('Ease In Out');
  const key = page.locator('.lane[data-l=r][data-p=x] [data-key="22"]');
  await drag(page, key, 39, 0);
  await expect(key).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(key).toBeVisible();
  await page.keyboard.press('4');
  const tangent = page.locator('[data-tangent="x:1:0"]');
  const start = await tangent.getAttribute('cy');
  await drag(page, tangent, 0, -15);
  await expect(tangent).not.toHaveAttribute('cy', start!);
  await page.keyboard.press('Control+z');
  await expect(tangent).toHaveAttribute('cy', start!);
});

test('edits a drawing exposure, adds sheet notes and round-trips an editable project', async ({ page }) => {
  await page.locator('.lane[data-l=s] [data-cel="24"]').click();
  await page.keyboard.press('F7');
  await expect(page.locator('#stage')).toHaveAttribute('data-tool', 'brush');
  await drag(page, page.locator('#paper'), 72, 27);
  await page.keyboard.press('v');
  await page.keyboard.press('5');
  const note = page.locator('.xs-row.on [data-note=dialogue]');
  await note.fill('Go!');
  await note.press('Tab');
  await page.locator('#tabs [data-v=timeline]').click();
  const { content, file } = await downloadProject(page);
  const sc = file.project.scenes.main;
  expect(file.frame).toBe(24);
  expect(sc.notes[24].dialogue).toBe('Go!');
  const scarf = sc.layers.find((l) => l.id === 's')!;
  const drawing = scarf.cels!.find((c) => c.f === 24)!.d;
  expect(drawing).toBeGreaterThan(8);
  expect(scarf.drawings![drawing].strokes.length).toBeGreaterThan(0);
  await page.locator('[data-act=brand]').click();
  await page.locator('#popover [data-v=File]').click();
  await page.locator('#popover [data-act=new]').click();
  await submitNewProject(page, { name: 'Blank scene' });
  await expect(page.locator('#projectbar')).toContainText('Blank scene');
  await expect(page.locator('#tracks [data-l]')).toHaveCount(0);
  await page
    .locator('#fileInput')
    .setInputFiles({ name: 'copy.kinetic.json', mimeType: 'application/json', buffer: content });
  await expect(page.locator('#projectbar')).toContainText('Sunset Run');
  await expect(page.locator('#appbuttons [data-act=undo]')).toBeDisabled();
  await page.keyboard.press('5');
  await expect(note).toHaveValue('Go!');
});

test('applies effects, filters layers and runs commands through the palette', async ({ page }) => {
  await page.locator('[data-rail=left] [data-act=shelf][data-v=fx]').click();
  await page.locator('#a-query').fill('Gaussian');
  await page.locator('#assets [data-effect=blur]').click();
  await expect(page.locator('[data-section=fx]')).toContainText('Gaussian Blur');
  await page.keyboard.press('Control+k');
  await page.locator('#hot-search').fill('beat markers');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-marker]')).toHaveCount(15);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-marker]')).toHaveCount(3);
  await page.keyboard.press('4');
  await page.keyboard.press('Control+f');
  await page.locator('#l-query').fill('Highway');
  await expect(page.locator('#layer-list [data-act=select-layer]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#layer-list [data-act=select-layer]')).toHaveCount(7);
});

test('renders a full-size PNG and imports it as editable media', async ({ page }) => {
  await page.locator('[data-act=brand]').click();
  await page.locator('#popover [data-act=export]').click();
  await pickOption(page.locator('[data-export-panel] [name=format]'), 'png');
  const ready = page.waitForEvent('download');
  await page.locator('[data-export-panel] [type=submit]').click();
  const buffer = await readFile(await (await ready).path());
  expect(buffer.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect([buffer.readUInt32BE(16), buffer.readUInt32BE(20)]).toEqual([1920, 816]);
  await page.locator('#mediaInput').setInputFiles({ name: 'Still.png', mimeType: 'image/png', buffer });
  await page.locator('#assets [data-act=asset]').filter({ hasText: 'Still.png' }).dblclick();
  await expect(page.locator('#inspector-head')).toContainText('Still.png');
});

test('resizes to phone drawers and restores the workspace', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const panel of ['library', 'inspector']) {
    await expect(page.locator(`#${panel}`)).toBeHidden();
    await page
      .locator(
        panel === 'library' ? '[data-act=shelf][data-v=assets]' : '[data-act=dock-panel][data-v=transform]'
      )
      .click();
    await expect(page.locator(`#${panel}`)).toBeVisible();
    await page.locator(`#${panel} [data-act=dock-close]`).click();
    await expect(page.locator(`#${panel}`)).toBeHidden();
  }
  await page.keyboard.press('Tab');
  await expect(page.locator('#workbench')).toBeHidden();
  await page.keyboard.press('Tab');
  await expect(page.locator('#workbench')).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator('#inspector')).toBeVisible();
});

test('exports precisely the chosen work area with mixed audio', async ({ page }) => {
  await page.keyboard.press('[');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press(']');
  await page.keyboard.press('Control+m');
  const form = page.locator('[data-export-panel]');
  await pickOption(form.locator('[name=format]'), 'seq');
  await pickOption(form.locator('[name=scale]'), '0.25');
  await expect(form.locator('[name=range]')).toHaveValue('work');
  await expect(checkboxOf(form.locator('[name=sound]'))).toBeChecked();
  const done = page.waitForEvent('download');
  await form.locator('[type=submit]').click();
  const zip = unzipSync(await readFile(await (await done).path()));
  expect(Object.keys(zip).sort()).toEqual([
    'Sunset-Run.wav',
    'frames/Sunset-Run-00048.png',
    'frames/Sunset-Run-00049.png',
  ]);
  const image = Buffer.from(zip['frames/Sunset-Run-00048.png']);
  expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([480, 204]);
  const wav = Buffer.from(zip['Sunset-Run.wav']);
  expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
  expect(wav.readUInt16LE(22)).toBe(2);
  expect(wav.readUInt32LE(24)).toBe(32000);
});

test('copies both position channels, undoing and redoing the paste together', async ({ page }) => {
  await page.locator('.lane[data-l=r][data-p=x] [data-key="22"]').click();
  await page.keyboard.press('Control+c');
  await go(page, 60);
  await page.keyboard.press('Control+v');
  const pair = page.locator('.lane[data-l=r][data-p=x] [data-key="60"]');
  await expect(pair).toHaveAttribute('data-props', 'x,y');
  await expect(page.locator('[data-num=x]')).toHaveValue('784');
  await expect(page.locator('[data-num=y]')).toHaveValue('452');
  await page.keyboard.press('Control+z');
  await expect(pair).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(pair).toHaveCount(1);
});

test('wires a shared-clock property graph, undoes edits, disconnects and restores source animation', async ({
  page,
}) => {
  await newGraph(page, 'r', 'a', 's');
  const ref = card(page, 'ref'),
    set = card(page, 'set'),
    math = card(page, 'math');
  await expect(ref.locator('[data-setting=layer] option')).toHaveText(['Scarf', 'Night drive', 'Rider']);
  await expect(ref.locator('[data-setting=layer]')).toHaveValue('r');
  await pickOption(ref.locator('[data-setting=layer]'), 'a');
  await expect(ref.locator('[data-setting=key] option[value=level]')).toHaveText('Volume');
  await pickOption(ref.locator('[data-setting=layer]'), 'r');
  await page.locator('[data-member=r] button').first().click();
  const x = page.locator('#controls [data-num=x]');
  await expect(x).toHaveValue('930');
  await changeNumber(math.locator('[data-setting=b]'), 120);
  await expect(x).toHaveValue('1050');
  await expect(set.locator('[data-result=value] small')).toHaveText('1050');
  await page.keyboard.press('Control+z');
  await expect(x).toHaveValue('930');
  await page.keyboard.press('Control+Shift+z');
  await expect(x).toHaveValue('1050');
  await page.locator('#modebar [aria-label="Bypass graph"]').click();
  await expect(x).toHaveValue('930');
  await page.locator('#modebar [aria-label="Enable graph"]').click();
  await expect(x).toHaveValue('1050');
  await socket(page, 'set', 'in', 'value').click();
  await expect(x).toHaveValue('930');
  await expect(page.locator('[data-wire]')).toHaveCount(2);
  await socket(page, 'math', 'out', 'value').dragTo(socket(page, 'set', 'in', 'value'));
  await expect(x).toHaveValue('1050');
  await addNode(page, 'Scene Time', 'time');
  await connectSockets(page, 'time', 'frame', 'math', 'b');
  await expect(x).toHaveValue('978');
  await socket(page, 'set', 'out', 'value').dragTo(socket(page, 'math', 'in', 'b'));
  await expect(page.locator('#toast')).toContainText('cycle');
  await expect(page.locator('[data-wire]')).toHaveCount(4);
  await page.keyboard.press('ArrowRight');
  await expect(card(page, 'time').locator('[data-result=frame] small')).toHaveText('49');
  await expect(page.locator('#timecode')).toHaveText('00:00:02:01');
  await page.keyboard.press('Tab');
  await expect(page.locator('#workbench')).toBeHidden();
  const h = card(page, 'time').locator('header strong');
  const start = await h.boundingBox();
  await drag(page, h, 30, 14);
  await expect.poll(async () => Math.round((await h.boundingBox())!.x - start!.x)).toBeGreaterThan(26);
  await page.keyboard.press('Control+d');
  await expect(page.locator('[data-node-kind=time]')).toHaveCount(2);
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-node-kind=time]')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(page.locator('#workbench')).toBeVisible();
  await page.keyboard.press('4');
  await expect(page.locator('#graph [data-key="48"][data-props=x]')).toBeVisible();
  await page.keyboard.press('1');
  await expect(page.locator('#layer-list [data-folder]')).toHaveCount(3);
  const { file } = await downloadProject(page);
  const rider = file.project.scenes.main.layers.find((l) => l.id === 'r')!;
  expect(rider.props.x.keys.find((k) => k.f === 48)?.v).toBe(930);
  expect(rider.props.x.keys).toHaveLength(7);
});

test('bakes an inclusive range into editable keys, persists the graph, and restores the original curve', async ({
  page,
}) => {
  await newGraph(page, 'r');
  await changeNumber(card(page, 'math').locator('[data-setting=b]'), 100);
  const x = page.locator('#controls [data-num=x]');
  await expect(x).toHaveValue('1030');
  await expect(x).not.toBeEditable();
  await page.locator('[aria-label="Bake to keyframes"]').click();
  await page.locator('#modal [name=start]').fill('48');
  await page.locator('#modal [name=end]').fill('51');
  await page.locator('#modal [type=submit]').click();
  await expect(page.locator('#toast')).toContainText('Baked 4 keyframes');
  await expect(x).toBeEditable();
  await changeNumber(x, 1023);
  await page.keyboard.press('1');
  await expect(page.locator('.lane[data-l=r][data-p=x] [data-key="49"]')).toBeVisible();
  await page.locator('#tracks [data-act=open-nodes]').click();
  await page.locator('[data-member=r] button').first().click();
  await changeNumber(card(page, 'math').locator('[data-setting=b]'), 40);
  await expect(x).toHaveValue('1023');
  const { file, content } = await downloadProject(page);
  const track = file.project.scenes.main.layers.find((l) => l.id === 'r')!.props.x;
  expect(track.bake?.ranges).toEqual([[48, 51]]);
  expect(track.bake?.original?.keys.find((k) => k.f === 48)?.v).toBe(930);
  await page
    .locator('#fileInput')
    .setInputFiles({ name: 'graph.kinetic.json', mimeType: 'application/json', buffer: content });
  await expect(page.locator('#timeline')).toHaveAttribute('data-mode', 'timeline');
  await page.keyboard.press('6');
  await expect(page.locator('[data-wire]')).toHaveCount(3);
  await expect(x).toHaveValue('1023');
  await graphMenu(page, 'Restore baked channels');
  await page.locator('#modal [type=submit]').click();
  await expect(x).toHaveValue('970');
  await socket(page, 'set', 'in', 'value').click();
  await expect(x).toHaveValue('930');
  await page.keyboard.press('1');
  await expect(page.locator('.lane[data-l=r][data-p=x] [data-key="49"]')).toHaveCount(0);
});

test('routes generated geometry and processed images to preview and render, then exchanges a graph preset', async ({
  page,
}) => {
  await newGraph(page, 'r');
  const preview = () => page.locator('#preview').evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const render = async () => {
    await page.keyboard.press('Control+m');
    await pickOption(page.locator('[data-export-panel] [name=format]'), 'png');
    return (await saveFile(page, () => page.locator('[data-export-panel] [type=submit]').click())).buffer;
  };
  const before = await preview(),
    original = await render();
  await preset(page, 'Image treatment');
  await expect(card(page, 'imageOut')).toBeVisible();
  expect((await preview()) === before).toBe(false);
  expect((await render()).equals(original)).toBe(false);
  const file = await saveFile(page, () => graphMenu(page, 'Export node graph'));
  expect(file.name).toMatch(/\.nodes\.json$/);
  await preset(page, 'Orbiting stars');
  await expect(card(page, 'array').locator('[data-result=geometry] small')).toHaveText('120 pts');
  expect((await render()).equals(original)).toBe(false);
  await page.locator('[aria-label="Bypass graph"]').click();
  expect((await render()).equals(original)).toBe(true);
  await graphMenu(page, 'Import node graph');
  await page
    .locator('[aria-label="Load graph file"]')
    .setInputFiles({ name: file.name, mimeType: 'application/json', buffer: file.buffer });
  await page.locator('#modal [type=submit]').click();
  await expect(card(page, 'filter')).toBeVisible();
  await expect(page.locator('[data-wire]')).toHaveCount(2);
  await expect(card(page, 'ref').locator('[data-setting=layer]')).toHaveValue('r');
  await page.locator('[data-act=node-detach]').click();
  await expect(page.locator('[data-member]')).toHaveCount(0);
  await expect(card(page, 'ref').locator('[data-setting=layer]')).toBeDisabled();
  await page.keyboard.press('1');
  await expect(page.locator('#layer-list [data-l=r][data-act=select-layer]')).toBeVisible();
});

test('imports data and media and writes CSV, PNG and WAV only on an explicit File Output action', async ({
  page,
}) => {
  await newGraph(page);
  await graphMenu(page, 'Clear nodes');
  await page.locator('#modal [type=submit]').click();
  await page.keyboard.press('Tab');
  await addNode(page, 'Import Data', 'data');
  await card(page, 'data')
    .locator('[type=file]')
    .setInputFiles({ name: 'test.csv', mimeType: 'text/csv', buffer: Buffer.from('f,value\n0,7\n1,9') });
  await expect(card(page, 'data').locator('[data-result=value] small')).toHaveText('9');
  await addNode(page, 'File Output', 'file');
  const output = card(page, 'file');
  const format = output.locator('[data-setting=format]');
  await pickOption(format, 'CSV values');
  await connectSockets(page, 'data', 'value', 'file', 'value');
  const downloads: string[] = [];
  page.on('download', (d) => {
    downloads.push(d.suggestedFilename());
  });
  await page.locator('[aria-label="Node timeline playhead"]').click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(page.locator('#timeline-footer [data-act=play]')).toHaveAttribute('aria-label', 'Pause');
  await page.keyboard.press('Space');
  expect(downloads).toEqual([]);
  const save = () => saveFile(page, () => output.getByText('Export file').click());
  const csv = await save();
  expect(csv.buffer.toString().split('\n')).toHaveLength(145);
  expect(csv.buffer.toString()).toMatch(/^frame,value\n0,7\n1,9/);
  await addNode(page, 'Import Media', 'media');
  await card(page, 'media').getByText('Assets').click();
  await page.locator('#popover button').filter({ hasText: 'Rider' }).click();
  await expect(page.locator('[data-member]')).toHaveCount(1);
  await pickOption(format, 'PNG frame');
  await connectSockets(page, 'media', 'image', 'file', 'image');
  const png = await save();
  expect(png.buffer.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  await card(page, 'media')
    .locator('[type=file]')
    .setInputFiles({ name: 'Socket.png', mimeType: 'image/png', buffer: png.buffer });
  await expect(page.locator('[data-member]')).toHaveCount(2);
  await expect(comboboxOf(card(page, 'media').locator('[data-setting=layer]'))).toHaveText('Socket.png');
  await addNode(page, 'Tone Generator', 'tone');
  await page.keyboard.press('f');
  await pickOption(format, 'WAV work area');
  await connectSockets(page, 'tone', 'audio', 'file', 'audio');
  const wav = await save();
  expect(wav.buffer.toString('ascii', 0, 4)).toBe('RIFF');
  expect(wav.buffer.readInt16LE(44 + 4 * 20)).not.toBe(0);
  expect(downloads).toHaveLength(3);
  await pickOption(format, 'Scene export…');
  await output.getByText('Export scene').click();
  await expect(page.locator('[data-export-panel] [name=format]')).toBeVisible();
});

test('keeps the node workspace usable in a phone timeline, including adding members without drag and drop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#tabs [data-v=nodes]').click();
  await page.locator('#node-editor [data-v=nodes]').click();
  await page.locator('[aria-label="Show member layers"]').click();
  await page.locator('[data-add-member]').click();
  await page.locator('#popover [data-act=node-attach][data-v$=":r"]').click();
  await expect(page.locator('[data-member=r]')).toBeVisible();
  await page.locator('[aria-label="Close layer panel"]').click();
  await page.locator('[aria-label="Fit all nodes"]').click();
  await expect(card(page, 'ref')).toBeInViewport({ ratio: 0.99 });
  await expect(card(page, 'math')).toBeInViewport({ ratio: 0.99 });
  await expect(card(page, 'set')).toBeInViewport({ ratio: 0.99 });
  await page.locator('[data-node-add]').click();
  await expect(page.locator('#popover [data-kind=ref]')).toBeVisible();
  await page.locator('#popover [aria-label=Volume]').click();
  await expect(page.locator('#popover [data-kind=volumeOut]')).toBeInViewport();
  await page.keyboard.press('Escape');
  await graphMenu(page, 'Graph presets');
  await page.locator('#popover button').filter({ hasText: 'Ink vortex' }).click();
  await page.locator('#modal [type=submit]').click();
  await expect(card(page, 'fluidOut')).toBeInViewport({ ratio: 0.99 });
  const swatch = page.locator('[data-field-preview]');
  const ink = await canvasState(swatch);
  await page.getByRole('button', { name: 'Zoom to Fluid Output' }).click();
  const style = card(page, 'fluidOut').locator('[data-setting=style]');
  await expect(style).toBeInViewport();
  await pickOption(style, 'Water');
  await page.locator('[aria-label="Fit all nodes"]').click();
  await expect(page.getByRole('button', { name: 'Zoom to Fluid Output' })).toBeInViewport();
  const water = await canvasState(swatch);
  expect(water).not.toEqual(ink);
  // A pending connection should survive a trip through the compact overview.
  const zoom = (title: string) => page.getByRole('button', { name: `Zoom to ${title}` }).click();
  const fit = () => page.locator('[aria-label="Fit all nodes"]').click();
  await zoom('Fluid Output');
  await socket(page, 'fluidOut', 'in', 'fluid').click();
  await expect(swatch).toHaveCount(0);
  await fit();
  await zoom('Fluid Solver');
  await socket(page, 'fluidSolver', 'out', 'fluid').click();
  await fit();
  await zoom('Fluid Output');
  await socket(page, 'fluidOut', 'in', 'fluid').click();
  expect(await canvasState(swatch)).toEqual(water);
  await fit();
  await page.locator('#modebar [data-act=maximize]').click();
  await expect(page.locator('#workbench')).toBeHidden();
  await expect(page.locator('#timeline-footer [data-act=play]')).toBeVisible();
  await page.locator('#modebar [data-act=maximize]').click();
  await page.keyboard.press('1');
  await expect(page.locator('#layer-list [data-folder]')).toHaveCount(1);
});

test('remembers the node view and keeps bindings when cutting and pasting the graph group', async ({
  page,
}) => {
  await newGraph(page, 'r', 'a');
  const math = card(page, 'math');
  await changeNumber(math.locator('[data-setting=b]'), 70);
  const zoom = page.locator('#timeline-footer [aria-label="Actual size"]');
  const auto = await zoom.innerText();
  await page.getByLabel('Zoom graph out', { exact: true }).click();
  await expect(zoom).not.toHaveText(auto);
  const manual = await zoom.innerText();
  await math.locator('header strong').click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('1');
  await expect(page.locator('#layer-list [data-folder]')).toHaveCount(2);
  await page.keyboard.press('6');
  await expect(zoom).toHaveText(manual);
  await page.keyboard.press('Control+v');
  await expect(page.locator('[data-node-kind=math]')).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-node-kind=math]')).toHaveCount(1);
  await page.keyboard.press('1');
  const row = page.locator('#layer-list [data-graph-layer]');
  await row.click();
  await page.keyboard.press('Control+x');
  await expect(row).toHaveCount(0);
  await expect(page.locator('#layer-list [data-act=select-layer]')).toHaveCount(5);
  await page.keyboard.press('Control+v');
  await expect(row).toHaveCount(1);
  await expect(page.locator('#layer-list [data-folder]')).toHaveCount(2);
  await page.keyboard.press('6');
  await expect(comboboxOf(card(page, 'ref').locator('[data-setting=layer]'))).toHaveText('Rider copy');
  await expect(card(page, 'set').locator('[data-result=value] small')).toHaveText('1000');
  await expect(page.locator('[data-member]')).toHaveCount(2);
});

test('dynamics: searches typed categories, scrubs a fluid, switches destinations and replays the same PNG', async ({
  page,
}) => {
  await newGraph(page);
  const preview = page.locator('#preview'),
    base = await canvasState(preview);
  await page.keyboard.press('Shift+a');
  const menu = page.locator('#popover');
  for (const [category, count] of [
    ['Physics', 19],
    ['Fluids', 16],
    ['Volume', 17],
    ['Audio', 8],
  ] as const) {
    await menu.getByRole('button', { name: category, exact: true }).click();
    await expect(menu.locator('[data-kind]')).toHaveCount(count);
  }
  await menu.getByRole('textbox').fill('volume fog');
  await expect(menu.locator('[data-kind=cloud]')).toBeVisible();
  await page.keyboard.press('Escape');
  await preset(page, 'Ink vortex');
  const output = card(page, 'fluidOut'),
    route = output.locator('[data-setting=route]');
  await expect(card(page, 'fluidSolver').locator('[data-result=fluid] small')).toContainText('88 × 53');
  const field = output.locator('[data-field-preview]');
  const start = await canvasState(field);
  expect(start.visible).toBeGreaterThan(500);
  expect(await canvasState(preview)).not.toEqual(base);
  const still = await sceneFile(page, 'png');
  await pickOption(route, 'Image only');
  expect(await canvasState(preview)).toEqual(base);
  expect(await canvasState(field)).toEqual(start);
  expect((await sceneFile(page, 'png')).equals(still)).toBe(false);
  await pickOption(route, 'Timeline + image');
  await go(page, 131);
  await go(page, 8);
  expect(await canvasState(field)).not.toEqual(start);
  await page.locator('#timeline-footer [data-act=play]').click();
  await expect(page.getByLabel('Node timeline playhead')).not.toHaveAttribute('aria-valuenow', '8');
  await page.locator('#timeline-footer [data-act=play]').click();
  await go(page, 48);
  expect(await canvasState(field)).toEqual(start);
  expect((await sceneFile(page, 'png')).equals(still)).toBe(true);
  await changeNumber(card(page, 'fluidVortex').locator('[data-setting=spin]'), -720);
  expect(await canvasState(field)).not.toEqual(start);
  await page.keyboard.press('Control+z');
  expect(await canvasState(field)).toEqual(start);
});

test('dynamics: wires a wind-driven fluid and a volume renderer by hand, then reverses the wind', async ({
  page,
}) => {
  await newGraph(page);
  const stage = page.locator('#preview'),
    original = await canvasState(stage);
  await graphMenu(page, 'Clear nodes');
  await page.locator('#modal [type=submit]').click();
  await page.keyboard.press('Tab');
  for (const [title, kind] of [
    ['Wind', 'wind'],
    ['Fluid Inflow', 'inflow'],
    ['Fluid Forces', 'flowForce'],
    ['Fluid to Volume', 'fluidVolume'],
    ['Volume Output', 'volumeOut'],
  ]) {
    await addNode(page, title, kind);
    await page.keyboard.press('f');
  }
  await connectSockets(page, 'wind', 'force', 'flowForce', 'force');
  await connectSockets(page, 'inflow', 'fluid', 'flowForce', 'fluid');
  await connectSockets(page, 'flowForce', 'fluid', 'fluidVolume', 'fluid');
  await connectSockets(page, 'fluidVolume', 'volume', 'volumeOut', 'volume');
  await expect(page.locator('[data-wire]')).toHaveCount(4);
  await page.keyboard.press('Tab');
  await expect(page.locator('#workbench')).toBeVisible();
  const forward = await canvasState(stage);
  expect(forward).not.toEqual(original);
  const wind = card(page, 'wind');
  await wind.locator('header strong').dblclick();
  await expect(wind).toBeInViewport({ ratio: 0.99 });
  await changeNumber(wind.locator('[data-setting=strength]'), -180);
  expect(await canvasState(stage)).not.toEqual(forward);
  await page.keyboard.press('Control+z');
  expect(await canvasState(stage)).toEqual(forward);
});

test('dynamics: exports a transparent fluid-to-volume image and reopens a project without voxel buffers', async ({
  page,
}) => {
  await newGraph(page);
  const stage = page.locator('#preview');
  const clean = await canvasState(stage);
  await preset(page, 'Ember plume');
  await expect(card(page, 'fluidVolume').locator('[data-result=volume] small')).toHaveText('44³ voxels');
  const swatch = card(page, 'volumeOut').locator('[data-field-preview]');
  const lit = await canvasState(swatch);
  const plume = await canvasState(stage);
  expect(lit.visible).toBeGreaterThan(60);
  expect(plume).not.toEqual(clean);
  await changeNumber(card(page, 'volumeOut').locator('[data-setting=opacity]'), 0);
  expect((await canvasState(swatch)).visible).toBe(0);
  expect(await canvasState(stage)).toEqual(clean);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Tab');
  await addNode(page, 'File Output', 'file');
  await page.keyboard.press('f');
  await connectSockets(page, 'volumeOut', 'image', 'file', 'image');
  const saved = await saveFile(page, () => card(page, 'file').getByText('Export file').click());
  expect(saved.name).toMatch(/-48\.png$/);
  const stats = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let painted = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 10) painted++;
    return { w: img.width, h: img.height, corner: data[3], painted };
  }, saved.buffer.toString('base64'));
  expect(stats).toMatchObject({ w: 1920, h: 816, corner: 0 });
  expect(stats.painted).toBeGreaterThan(2500);
  await page.keyboard.press('Tab');
  const { file, content } = await downloadProject(page);
  const graph = file.project.scenes.main.layers.find((l) => l.nodeGraph)?.nodeGraph;
  expect(graph?.links).toHaveLength(5);
  expect(JSON.stringify(graph).length).toBeLessThan(3600);
  await preset(page, 'Drifting clouds');
  await pickOption(card(page, 'cloud').locator('[data-setting=mode]'), 'Fog bank');
  expect(await canvasState(swatch)).not.toEqual(lit);
  await page
    .locator('#fileInput')
    .setInputFiles({ name: 'volume.kinetic.json', mimeType: 'application/json', buffer: content });
  await expect(page.locator('#timeline')).toHaveAttribute('data-mode', 'timeline');
  await page.keyboard.press('6');
  await expect(card(page, 'fluidVolume')).toBeVisible();
  expect(await canvasState(swatch)).toEqual(lit);
  expect(await canvasState(stage)).toEqual(plume);
});

test('dynamics: bakes a bouncing member, renders cloth and particles, and warps a picture', async ({
  page,
}) => {
  await newGraph(page, 'r');
  const stage = page.locator('#preview'),
    original = await canvasState(stage);
  const x = page.locator('#controls [data-num=x]');
  await preset(page, 'Bouncing body');
  await expect(x).not.toBeEditable();
  await expect(x).not.toHaveValue('930');
  await expect(card(page, 'collider').locator('[data-result=force] small')).toHaveText('1 field');
  await page.getByLabel('Bake to keyframes').click();
  await page.locator('#modal [name=start]').fill('48');
  await page.locator('#modal [name=end]').fill('51');
  await page.locator('#modal [type=submit]').click();
  await expect(page.locator('#toast')).toContainText('Baked 8 keyframes');
  await expect(x).toBeEditable();
  await graphMenu(page, 'Restore baked channels');
  await page.locator('#modal [type=submit]').click();
  await preset(page, 'Wind-blown cloth');
  await expect(card(page, 'cloth').locator('[data-result=geometry] small')).toHaveText('208 pts');
  expect(await canvasState(stage)).not.toEqual(original);
  await preset(page, 'Spark fountain');
  await expect(card(page, 'particles').locator('[data-result=count] small')).toHaveText('106');
  const sparks = await canvasState(stage);
  expect(sparks).not.toEqual(original);
  await socket(page, 'particles', 'in', 'force').click();
  expect(await canvasState(stage)).not.toEqual(sparks);
  await connectSockets(page, 'turbulence', 'force', 'particles', 'force');
  expect(await canvasState(stage)).toEqual(sparks);
  await preset(page, 'Liquid lens');
  expect(await canvasState(stage)).not.toEqual(original);
  const twisted = await sceneFile(page, 'png');
  await changeNumber(card(page, 'fluidWarp').locator('[data-setting=amount]'), 0);
  expect(await canvasState(stage)).toEqual(original);
  expect((await sceneFile(page, 'png')).equals(twisted)).toBe(false);
});

test('dynamics: applies the audio volume nodes to the WAV mix and mutes without duplicating the input', async ({
  page,
}) => {
  await newGraph(page, 'a');
  await preset(page, 'Volume fade');
  const gain = card(page, 'fadeAudio').locator('[data-result=gain] small');
  await expect(gain).toHaveText('1');
  await go(page, 0);
  await expect(gain).toHaveText('0');
  await go(page, 6);
  await expect(gain).toHaveText('0.5');
  const wav = await sceneFile(page, 'wav');
  expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
  expect(wav.subarray(44).some((value) => value !== 0)).toBe(true);
  await changeNumber(card(page, 'fader').locator('[data-setting=level]'), 0);
  expect((await sceneFile(page, 'wav')).subarray(44).every((value) => value === 0)).toBe(true);
});
