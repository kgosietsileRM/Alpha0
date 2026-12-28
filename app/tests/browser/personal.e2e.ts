import { expect, test, type Page, type Locator } from '@playwright/test';
import { unzipSync } from 'fflate';
import { openStudio, canvasState, drag, saveFile, changeNumber, sceneFile, downloadProject, pickOption, comboValue } from './studio';
openStudio();
const btn = (a: Locator, name: string) => a.getByRole('button', { name, exact: true });
const header = (p: Page) => p.locator('#topbar');
const dlg = (p: Page) => p.locator('#modal [role=dialog], [data-material-studio]');
const label = (p: Page, name: string) => dlg(p).locator(`[aria-label="${name}"]`);
const setting = (p: Page, key: string) => p.locator(`[data-preferences] [data-setting=${key}]`);
const dock = (p: Page, side: string) => header(p).locator(`[data-header-dock=${side}]`);
const menu = async (p: Page, id: string, v?: string) => {
  await header(p).locator('[data-layout]').click();
  await p.locator(`#popover [data-act=${id}]${v ? `[data-v="${v}"]` : ''}`).click();
};
const mapStudio = async (p: Page) => {
  await header(p).locator('[data-act=brand]').click();
  await p.locator('#popover [data-act=map-studio]').click();
  await expect(p.locator('[data-map-studio]')).toBeVisible();
  await expect(p.locator('#modal')).toBeHidden();
  await expect(p.locator('#app')).not.toHaveAttribute('inert');
};
const press = (p: Page, t: string) => btn(dlg(p), t).click();
const proof = (p: Page) => p.locator('[data-map-proof]');
const view = (p: Page, x: string) => dlg(p).locator(`[data-map-view=${x}]`).click();
const tab = (p: Page, x: string) => dlg(p).locator(`[data-inspector-tab=${x}]`).click();
const rgba = (p: Page) =>
  proof(p).evaluate((el: HTMLCanvasElement) =>
    Array.from(el.getContext('2d')!.getImageData(el.width / 2, el.height / 2, 1, 1).data)
  );
const color = async (p: Page, hex: string) => {
  const input = label(p, 'First color hex');
  await input.fill(hex);
  await input.press('Enter');
};
const move = async (p: Page, source: Locator, target: Locator, edge = 0.25) => {
  await source.scrollIntoViewIfNeeded();
  await target.scrollIntoViewIfNeeded();
  const a = (await source.boundingBox())!,
    b = (await target.boundingBox())!;
  await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width * edge, b.y + b.height / 2, { steps: 8 });
  await p.mouse.up();
};
const reopen = async (p: Page, buffer: Buffer) => {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'surface.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#toast')).toContainText('Opened');
};

test('Header: all seven tasks own their switches, restore tabs and recall a named fold', async ({
  page: p,
}) => {
  await dock(p, 'left').focus();
  for (const target of [dock(p, 'right'), dock(p, 'bottom'), header(p).locator('[data-layout]')]) {
    await p.keyboard.press('Tab');
    await expect(target).toBeFocused();
  }
  await expect(p.locator('#workbench')).toBeVisible();
  for (const mode of ['comp', 'dope', 'graph', 'sheet', 'nodes', 'timeline', 'edit']) {
    await p.locator(`#tabs [data-v=${mode}]`).click();
    await expect(header(p).locator('[data-header-dock]:visible')).toHaveCount(3);
    await expect(header(p).locator('[data-layout]')).toBeVisible();
    for (const side of ['left', 'right', 'bottom']) {
      const b = dock(p, side);
      const saved = await b.getAttribute('aria-pressed');
      await b.click();
      await expect(b).toHaveAttribute('aria-pressed', String(saved !== 'true'));
      await b.click();
      await expect(b).toHaveAttribute('aria-pressed', saved!);
    }
  }
  await header(p).locator('[data-layout]').click();
  await expect(header(p).locator('[data-layout-manager]')).toBeVisible();
  await p.keyboard.press('Escape');
  await p.locator('#tabs [data-v=timeline]').click();
  await menu(p, 'preset-layout', 'Paint');
  await expect(p.locator('[data-material-panel]')).toBeVisible();
  await expect(p.locator('#timeline')).not.toBeVisible();
  await dock(p, 'right').click();
  await expect(p.locator('[data-material-panel]')).not.toBeVisible();
  await dock(p, 'right').click();
  await expect(p.locator('[data-material-panel]')).toBeVisible();
  await dock(p, 'left').click();
  await menu(p, 'manager');
  await label(p, 'Workspace name').fill('Illustrating');
  await label(p, 'Workspace name').press('Enter');
  await expect(btn(dlg(p), 'Illustrating')).toBeVisible();
  await p.keyboard.press('Escape');
  await menu(p, 'preset-layout', 'Standard');
  await expect(dock(p, 'bottom')).toHaveAttribute('aria-pressed', 'true');
  await menu(p, 'named-layout', 'Illustrating');
  await expect(p.locator('[data-material-panel]')).toBeVisible();
  await expect(dock(p, 'left')).toHaveAttribute('aria-pressed', 'false');
  await expect(p.locator('#timeline')).not.toBeVisible();
  await expect(header(p).locator('[data-act=undo]')).toBeDisabled();
});
test('Header: phone controls are tappable, including the Edit room selector in landscape', async ({
  page: p,
}) => {
  for (const viewport of [
    { width: 320, height: 635 },
    { width: 638, height: 340 },
  ]) {
    await p.setViewportSize(viewport);
    for (const side of ['left', 'right']) {
      await dock(p, side).click();
      await expect(p.locator('#app')).toHaveAttribute(
        'data-drawer',
        side === 'left' ? 'library' : 'inspector'
      );
      await dock(p, side).click();
      await expect(p.locator('#app')).not.toHaveAttribute('data-drawer', /.+/);
    }
    await p.locator('#tabs [data-v=edit]').click();
    await expect(header(p).locator('[data-header-dock]')).toHaveCount(3);
    await dock(p, 'bottom').click();
    await expect(dock(p, 'bottom')).toHaveAttribute('aria-pressed', 'false');
    await dock(p, 'left').click();
    await expect(dock(p, 'left')).toHaveAttribute('aria-pressed', 'true');
    await header(p).locator('[data-layout]').click();
    await expect(header(p).locator('[data-layout-manager]')).toBeVisible();
    await p.keyboard.press('Escape');
    await p.locator('#tabs [data-v=timeline]').click();
  }
});

test('Window manager: focus, keyboard submit, movement, remembered size, validation and discard confirmation', async ({
  page: p,
}) => {
  await p.keyboard.press('Control+,');
  await press(p, 'Windows');
  await setting(p, 'discardGuard').click();
  await press(p, 'OK');
  const time = p.locator('#timecode');
  await time.focus();
  await time.click();
  const input = dlg(p).locator('[name=val]');
  await expect(input).toBeFocused();
  const initial = (await dlg(p).boundingBox())!;
  await drag(p, p.locator('[data-dialog-title]'), -75, -47);
  const moved = (await dlg(p).boundingBox())!;
  expect(moved.x).toBeCloseTo(initial.x - 75, 0);
  const r = (await p.locator('[data-dialog-resize]').boundingBox())!;
  await p.mouse.move(r.x + r.width - 5, r.y + r.height - 5);
  await p.mouse.down();
  await p.mouse.move(r.x + r.width + 61, r.y + r.height + 66, { steps: 4 });
  await p.mouse.up();
  const large = (await dlg(p).boundingBox())!;
  expect(large.width).toBeGreaterThan(moved.width + 60);
  await input.fill('36');
  await p.keyboard.press('Alt+Enter');
  await expect(dlg(p)).toHaveAttribute('data-maximized', 'true');
  await expect(input).toHaveValue('36');
  await press(p, 'Restore window');
  await p.keyboard.press('Escape');
  await expect(dlg(p).getByRole('alert')).toContainText('Discard');
  await press(p, 'Keep editing');
  await input.fill('');
  await dlg(p).locator('[type=submit]').click();
  await expect(dlg(p).getByRole('alert')).toBeVisible();
  await expect(input).toBeFocused();
  await input.fill('36');
  await input.press('Enter');
  await expect(time).toHaveText('00:00:01:12');
  await expect(time).toBeFocused();
  await time.click();
  expect(await dlg(p).boundingBox()).toEqual(large);
  await input.fill('10');
  await press(p, 'Cancel');
  await press(p, 'Discard');
  await expect(time).toHaveText('00:00:01:12');
  await p.setViewportSize({ width: 334, height: 618 });
  await time.click();
  await expect(dlg(p)).toBeInViewport({ ratio: 0.99 });
  await press(p, 'Reset window position & size');
  await p.keyboard.press('Escape');
});

test('Profiles: preview, rollback, star, export, apply, import and restore the saved workspace', async ({
  page: p,
}) => {
  const prefs = () => p.keyboard.press('Control+,');
  const pageRoot = p.locator('html');
  const theme = (t: string) => expect(pageRoot).toHaveAttribute('data-theme', t);
  await prefs();
  await press(p, 'Appearance');
  await press(p, 'Preview Forest theme');
  await theme('Forest');
  await press(p, 'Pin UI font');
  await pickOption(setting(p, 'font'), 'Serif');
  await press(p, 'Starred');
  expect(await comboValue(setting(p, 'font'))).toBe('Serif');
  await press(p, 'Changed');
  expect(await comboValue(setting(p, 'theme'))).toBe('Forest');
  await press(p, 'Live preview');
  await theme('Graphite');
  await press(p, 'Live preview');
  await theme('Forest');
  await press(p, 'Cancel');
  await theme('Graphite');
  await prefs();
  await press(p, 'Starred');
  expect(await comboValue(setting(p, 'font'))).toBe('Inter');
  await press(p, 'Profiles');
  await press(p, 'Motion');
  await theme('Midnight');
  await expect(header(p).locator('[data-command-tool=graph]')).toBeVisible();
  await press(p, 'Color studio');
  await label(p, 'Custom accent hex').fill('#b9ca60');
  await label(p, 'Custom accent hex').press('Enter');
  await expect(header(p)).toHaveCSS('--accent', '#b9ca60');
  await press(p, 'Workspace');
  await press(p, 'left');
  await pickOption(label(p, 'Materials placement'), 'right');
  await press(p, 'Profiles');
  await label(p, 'Profile name').fill('Ink room');
  await label(p, 'Profile name').press('Enter');
  const { buffer } = await saveFile(p, () => press(p, 'Export profile Ink room'));
  const json = JSON.parse(buffer.toString());
  expect(json).toMatchObject({
    format: 'kinetic-preferences-1',
    name: 'Ink room',
    panels: { book: { shared: { folded: { left: true } } } },
    settings: { mic: '', midi: 'Off', customAccent: '#b9ca60' },
  });
  await press(p, 'Cancel');
  await theme('Graphite');
  await expect(header(p).locator('[data-command-tool=graph]')).toHaveCount(0);
  await prefs();
  await press(p, 'Profiles');
  await press(p, 'Rename profile Ink room');
  await label(p, 'Profile name').fill('Ink');
  await press(p, 'Rename');
  await press(p, 'Load profile Ink');
  await press(p, 'OK');
  await theme('Midnight');
  await expect(dock(p, 'left')).toHaveAttribute('aria-pressed', 'false');
  await expect(p.locator('[data-material-panel]')).toBeVisible();
  await p.reload();
  await expect(p.locator('#stage')).toHaveAttribute('aria-busy', 'false');
  await theme('Midnight');
  await expect(header(p).locator('[data-command-tool=graph]')).toBeVisible();
  await prefs();
  await press(p, 'Profiles');
  await press(p, 'Delete profile Ink');
  await press(p, 'Delete');
  await press(p, 'Reset all');
  await press(p, 'Apply');
  await theme('Graphite');
  await expect(dock(p, 'left')).toHaveAttribute('aria-pressed', 'true');
  await dlg(p).locator('[type=file]').setInputFiles({ name: 'm.json', mimeType: 'application/json', buffer });
  await expect(dlg(p)).toContainText('Imported');
  await press(p, 'OK');
  await theme('Midnight');
  await expect(dock(p, 'left')).toHaveAttribute('aria-pressed', 'false');
  await expect(header(p).locator('[data-act=undo]')).toBeDisabled();
});

test('Tools: drag commands to live surfaces, rename and execute menu commands, reorder views, cancel a draft', async ({
  page: p,
}) => {
  const editor = p.locator('[data-personalize]');
  const quick = header(p).locator('[data-place-tools=Header]');
  const toolbox = p.locator('[data-quick-tools]');
  await header(p).locator('[data-act=brand]').click({ button: 'right' });
  await p.locator('#popover [data-act=personalize]').click();
  await expect(editor).toBeVisible();
  const find = editor.locator('[type=search]');
  await find.fill('Material Studio');
  await move(p, editor.locator('[data-supply=studio]'), quick.locator('[data-command-tool=new]'));
  await expect(quick.locator('button').first()).toHaveAttribute('data-command-tool', 'studio');
  await btn(editor, 'Rename command Material Studio').click();
  const input = editor.locator('[aria-label="Command label"]');
  await input.fill('Finish lab');
  await input.press('Enter');
  await find.fill('Next frame');
  await move(p, editor.locator('[data-supply=next]'), toolbox.locator('[data-command-tool=select]'));
  await expect(toolbox.locator('[data-command-tool=next]')).toBeVisible();
  await btn(editor, 'Views').click();
  await btn(editor, 'Move Compositing up').click();
  await expect(p.locator('#tabs button').first()).toHaveAttribute('data-v', 'comp');
  await btn(editor, 'Rooms').click();
  await btn(editor, 'Move Mixer up').click();
  await btn(editor, 'Menus').click();
  await pickOption(editor.locator('[aria-label="Menu to customize"]'), 'Project');
  await editor.locator('[data-supply=next]').click();
  await btn(editor, 'Rename command Next frame').click();
  await input.fill('Step one');
  await input.press('Enter');
  await editor.locator('[data-row-id="#new:"] [aria-label^="Hide "]').click();
  await btn(editor, 'Done').click();
  await btn(header(p), 'Finish lab').click();
  await expect(p.locator('[data-map-studio]')).toBeVisible();
  await p.keyboard.press('Escape');
  await btn(toolbox, 'Next frame').click();
  await expect(p.locator('#timecode')).toHaveText('00:00:02:01');
  await p.reload();
  await expect(p.locator('#stage')).toHaveAttribute('aria-busy', 'false');
  await btn(header(p), 'Project menu').click();
  await expect(p.locator('#popover [data-act=new]')).toHaveCount(0);
  await p.locator('#popover [data-act=step]').filter({ hasText: 'Step one' }).click();
  await expect(p.locator('#timecode')).toHaveText('00:00:02:01');
  await menu(p, 'personalize');
  await btn(editor, 'Remove Finish lab').click();
  await expect(quick.locator('[data-command-tool=studio]')).toHaveCount(0);
  await btn(editor, 'Cancel').click();
  await expect(btn(header(p), 'Finish lab')).toBeVisible();
  await p.locator('#tabs [data-v=edit]').click();
  await expect(p.locator('[data-room]').nth(1)).toHaveAttribute('data-room', 'Mixer');
});

test('Material Studio: channel blends and masks match known pixel values, undo, export and reopen', async ({
  page: p,
}) => {
  await mapStudio(p);
  await press(p, 'Create fabric sample');
  await pickOption(label(p, 'Map resolution'), '128');
  await view(p, 'Tile');
  await pickOption(label(p, 'Texture source'), 'Color');
  await color(p, '#808040');
  await expect.poll(() => rgba(p)).toEqual([128, 128, 64, 255]);
  await pickOption(label(p, 'New layer source'), 'Color');
  await press(p, 'Add texture layer');
  await changeNumber(label(p, 'Layer opacity'), 100);
  await color(p, '#8000FF');
  await pickOption(label(p, 'Blend mode'), 'Multiply');
  await expect.poll(() => rgba(p)).toEqual([64, 0, 64, 255]);
  await press(p, 'Add layer mask');
  await press(p, 'Add hide mask');
  await expect.poll(() => rgba(p)).toEqual([128, 128, 64, 255]);
  await press(p, 'Invert mask');
  await expect.poll(() => rgba(p)).toEqual([64, 0, 64, 255]);
  await press(p, 'Undo project edit');
  await expect.poll(() => rgba(p)).toEqual([128, 128, 64, 255]);
  await press(p, 'Redo project edit');
  await expect.poll(() => rgba(p)).toEqual([64, 0, 64, 255]);
  await press(p, 'Compare to opening state');
  await expect(label(p, 'Before and after split')).toBeVisible();
  expect((await canvasState(label(p, 'Before edits'))).hash).not.toEqual((await canvasState(proof(p))).hash);
  await press(p, 'Compare to opening state');
  const { buffer: png } = await saveFile(p, () => press(p, 'Export composited tile as PNG'));
  expect(png.readUInt32BE(16)).toBe(128);
  const zip = unzipSync((await saveFile(p, () => press(p, 'Bake lit-card maps to ZIP'))).buffer);
  expect(Object.keys(zip)).toEqual(['albedo.png', 'normal.png', 'orm.png', 'emit.png', 'material.json']);
  expect(JSON.parse(Buffer.from(zip['material.json']).toString())).toMatchObject({
    name: 'Denim',
    frame: 48,
  });
  await press(p, 'Done');
  const { file, content } = await downloadProject(p);
  expect(file.project.materials![0].maps.base.layers![0]).toMatchObject({
    blend: 'Multiply',
    mask: { invert: true, color: '#000000' },
  });
  const frame = await sceneFile(p, 'png');
  await reopen(p, content);
  expect((await sceneFile(p, 'png')).equals(frame)).toBe(true);
});
test('Material Studio: isolated mask paint, softness, UV, new finish, copy and layer order survive reload', async ({
  page: p,
}) => {
  await mapStudio(p);
  await press(p, 'Create Patina material');
  await pickOption(label(p, 'Map resolution'), '128');
  await press(p, 'Add texture layer');
  await press(p, 'Add layer mask');
  await press(p, 'Add radial mask');
  await press(p, 'Paint mask');
  await press(p, 'Paint #000000');
  const cursor = () => proof(p).evaluate((el) => getComputedStyle(el).cursor);
  await expect.poll(cursor).toContain('5 24, crosshair');
  await press(p, 'Sample brush color');
  await expect.poll(cursor).toContain('5 26, crosshair');
  await press(p, 'Sample brush color');
  await changeNumber(label(p, 'Softness'), 31);
  await pickOption(label(p, 'Symmetry'), 'Both');
  await expect.poll(async () => (await rgba(p))[0]).toBeGreaterThan(240);
  await drag(p, proof(p), 82, -34);
  await expect.poll(() => rgba(p)).toEqual([0, 0, 0, 255]);
  await tab(p, 'UV');
  await expect(p.locator('[data-proof=Tile]')).toBeVisible();
  await drag(p, proof(p), 33, -17);
  await changeNumber(label(p, 'UV scale'), 115);
  await press(p, 'Flip U');
  await tab(p, 'Layer');
  await press(p, 'Duplicate texture layer');
  await press(p, 'Move texture layer down');
  await press(p, 'Delete texture layer');
  await press(p, 'Copy map stack');
  await press(p, 'Emission channel');
  await press(p, 'Paste map stack');
  await tab(p, 'Finish');
  await pickOption(label(p, 'Shading'), 'Cel');
  await changeNumber(label(p, 'Cel bands'), 5);
  await view(p, 'Sphere');
  const hash = (await canvasState(proof(p))).hash;
  await drag(p, proof(p), 51, 0);
  await expect.poll(async () => (await canvasState(proof(p))).hash).not.toBe(hash);
  await press(p, 'Done');
  const data = await downloadProject(p);
  const mat = data.file.project.materials![0];
  const stack = mat.maps.base.layers!;
  expect(stack).toHaveLength(3);
  expect(stack[2]).not.toHaveProperty('paint');
  expect(stack[2].mask).toMatchObject({
    scale: 115,
    flipX: true,
    paint: [{ color: '#000000', softness: 31, mirror: 'Both' }],
  });
  expect(stack[2].mask!.u).toBeGreaterThan(0);
  expect(stack[2].mask!.v).toBeLessThan(0);
  expect(mat.maps.emit.layers).toEqual(stack);
  expect(mat.bands).toBe(5);
  await reopen(p, data.content);
  await mapStudio(p);
  await expect(dlg(p).locator('[data-studio-channel]')).toHaveCount(8);
  await press(p, 'Base color channel');
  await expect(dlg(p).locator('[data-coat-index]')).toHaveCount(3);
});

test('Material Studio: an imported image in a mask and a live layer are part of the project', async ({
  page: p,
}) => {
  await mapStudio(p);
  await press(p, 'Create fabric sample');
  await pickOption(label(p, 'Map resolution'), '128');
  const { buffer } = await saveFile(p, () => press(p, 'Export composited tile as PNG'));
  await pickOption(label(p, 'New layer source'), 'Layer');
  await press(p, 'Add texture layer');
  await pickOption(label(p, 'Live Layer source'), { label: 'Rider' });
  await press(p, 'Add layer mask');
  await press(p, 'Add reveal mask');
  await pickOption(label(p, 'Mask source'), 'Image');
  await label(p, 'Import texture file').setInputFiles({ name: 'weave.png', mimeType: 'image/png', buffer });
  expect(await comboValue(label(p, 'Texture image'))).not.toBe('');
  await view(p, 'Source');
  await expect.poll(async () => (await canvasState(proof(p))).visible).toBe(128 * 128);
  await press(p, 'Done');
  const file = await downloadProject(p);
  const layer = file.file.project.materials![0].maps.base.layers![0];
  expect(layer).toMatchObject({ src: 'Layer', ref: 'r', mask: { src: 'Image' } });
  expect(file.file.files[layer.mask!.ref!]).toContain('data:image');
  await reopen(p, file.content);
  await mapStudio(p);
  await pickOption(label(p, 'Material target'), { label: 'Fabric sample' });
  await press(p, 'Mask for Layer 1');
  expect(await comboValue(label(p, 'Texture image'))).toBe(layer.mask!.ref!);
});

test('Material Studio: paint on a phone, use the large proof and finish in landscape', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 365, height: 792 });
  await mapStudio(p);
  await press(p, 'Create Denim material');
  await press(p, 'Add paint layer');
  await expect(p.locator('[data-proof=Source]')).toBeVisible();
  await drag(p, proof(p), 31, -31);
  await expect(dlg(p)).toContainText('Strokes · 1');
  await press(p, 'Preview');
  await view(p, 'Sphere');
  await expect(proof(p)).toBeInViewport({ ratio: 0.95 });
  await p.setViewportSize({ width: 628, height: 345 });
  await press(p, 'Layers');
  await expect(dlg(p).locator('[data-map-layers]')).toBeVisible();
  await press(p, 'Controls');
  await tab(p, 'UV');
  await press(p, 'Flip V');
  await expect(btn(dlg(p), 'Done')).toBeInViewport({ ratio: 1 });
  await press(p, 'Done');
  const d = await downloadProject(p);
  expect(d.file.project.materials![0].maps.base.layers![0]).toMatchObject({
    flipY: true,
    paint: [{ tip: 'Round' }],
  });
});

test('Material Studio: partial alpha is preserved by clipping, and flipped tangent normals point back', async ({
  page: p,
}) => {
  await mapStudio(p);
  await press(p, 'Create Denim material');
  await pickOption(label(p, 'Map resolution'), '128');
  await view(p, 'Tile');
  await pickOption(label(p, 'Texture source'), 'Color');
  await color(p, '#ff0000');
  await press(p, 'Add layer mask');
  await press(p, 'Add reveal mask');
  await color(p, '#808080');
  await expect.poll(() => rgba(p)).toEqual([255, 0, 0, 128]);
  await pickOption(label(p, 'New layer source'), 'Color');
  await press(p, 'Add texture layer');
  await color(p, '#0000ff');
  await changeNumber(label(p, 'Layer opacity'), 100);
  await press(p, 'Clip to below');
  await expect.poll(() => rgba(p)).toEqual([0, 0, 255, 128]);
  await pickOption(label(p, 'Blend mode'), 'Multiply');
  await expect.poll(() => rgba(p)).toEqual([0, 0, 0, 128]);
  await press(p, 'Normal channel');
  await press(p, 'Add texture layer');
  await color(p, '#ff80ff');
  await changeNumber(label(p, 'Layer opacity'), 100);
  await expect.poll(() => rgba(p)).toEqual([255, 128, 255, 255]);
  await tab(p, 'UV');
  await press(p, 'Flip U');
  await expect.poll(() => rgba(p)).toEqual([1, 128, 255, 255]);
  await press(p, 'Done');
});

test('Material Studio: a live layer reference cycle stops, seeks and reopens without dropping the project', async ({
  page: p,
}) => {
  await mapStudio(p);
  await press(p, 'Create fabric sample');
  await pickOption(label(p, 'Map resolution'), '128');
  await pickOption(label(p, 'Texture source'), 'Layer');
  await pickOption(label(p, 'Live Layer source'), { label: 'Rider' });
  await pickOption(label(p, 'Material target'), { label: 'Rider' });
  await press(p, 'Create Ink material');
  await pickOption(label(p, 'Map resolution'), '128');
  await pickOption(label(p, 'Texture source'), 'Layer');
  await pickOption(label(p, 'Live Layer source'), { label: 'Fabric sample' });
  await press(p, 'Preview next frame');
  await expect(label(p, 'Preview frame')).toHaveValue('49');
  await view(p, 'Tile');
  await expect.poll(async () => (await canvasState(proof(p))).visible).toBeGreaterThan(0);
  await press(p, 'Done');
  const { file, content } = await downloadProject(p);
  const sample = file.project.scenes.main.layers.find((l) => l.name === 'Fabric sample')!;
  expect(file.project.materials![1].maps.base.ref).toBe(sample.id);
  const original = await sceneFile(p, 'png');
  await reopen(p, content);
  expect((await sceneFile(p, 'png')).equals(original)).toBe(true);
});

test('Material Studio: the mapped tile and baked normals agree on reflected repeats as a UV track animates', async ({
  page: p,
}) => {
  test.setTimeout(60000);
  const red = async (data: Uint8Array) =>
    p.evaluate(async (source) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + source;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      return [0.125, 0.5, 0.875].map((u) => g.getImageData(u * c.width, c.height / 2, 1, 1).data[0]);
    }, Buffer.from(data).toString('base64'));
  const tile = async () => red((await saveFile(p, () => press(p, 'Export composited tile as PNG'))).buffer);
  const baked = async () =>
    red(unzipSync((await saveFile(p, () => press(p, 'Bake lit-card maps to ZIP'))).buffer)['normal.png']);
  await mapStudio(p);
  await press(p, 'Create fabric sample');
  await pickOption(label(p, 'Map resolution'), '128');
  await tab(p, 'Finish');
  await changeNumber(label(p, 'Roundness'), 0);
  await changeNumber(label(p, 'Bump'), 0);
  await press(p, 'Normal channel');
  await pickOption(label(p, 'New layer source'), 'Color');
  await press(p, 'Add texture layer');
  await changeNumber(label(p, 'Layer opacity'), 100);
  await color(p, '#ff80ff');
  await dlg(p).getByText('Foundation', { exact: true }).first().click();
  await tab(p, 'UV');
  await pickOption(label(p, 'Tiling'), 'Mirror');
  await changeNumber(label(p, 'UV scale'), 50);
  await expect.poll(() => rgba(p)).toEqual([255, 128, 255, 255]);
  expect(await tile()).toEqual([1, 255, 1]);
  expect((await baked()).map((t) => t > 128)).toEqual([false, true, false]);
  await press(p, 'Done');
  const dock = p.locator('[data-material-panel]');
  await btn(dock, 'Mapping').click();
  await dock.locator('[data-diamond$=":mt_u"]').click();
  await p.locator('#timecode').click();
  await changeNumber(dlg(p).locator('[name=val]'), 57);
  await changeNumber(dock.locator('[aria-label="Set Offset U precisely"]'), 50);
  await mapStudio(p);
  await press(p, 'Normal channel');
  await view(p, 'Tile');
  await expect.poll(() => rgba(p)).toEqual([1, 128, 255, 255]);
  expect(await tile()).toEqual([255, 1, 255]);
  expect((await baked()).map((t) => t > 128)).toEqual([true, false, true]);
  await label(p, 'Preview frame').fill('48');
  await expect.poll(() => rgba(p)).toEqual([255, 128, 255, 255]);
  await press(p, 'Done');
});

test('Preferences: large type and spacing keep the clocks, fields and narrow action row usable', async ({
  page: p,
}) => {
  await p.keyboard.press('Control+,');
  await label(p, 'Search settings').press('Alt+Enter');
  await expect(dlg(p)).toHaveAttribute('data-maximized', 'true');
  await press(p, 'Restore window');
  await press(p, 'Appearance');
  await setting(p, 'scale').fill('125');
  await setting(p, 'tracking').fill('30');
  await press(p, 'Interface');
  await setting(p, 'topAdjust').fill('20');
  await setting(p, 'toolGap').fill('12');
  await setting(p, 'iconSize').fill('21');
  await press(p, 'OK');
  const end = (await p.locator('#endtime').boundingBox())!;
  expect(end.x + end.width).toBeLessThan((await p.locator('#transport [data-act=loop]').boundingBox())!.x);
  const scale = p.locator('#inspector [data-num=sx]');
  await expect(scale).toHaveValue('100');
  expect(await scale.evaluate((a) => a.scrollWidth <= a.clientWidth + 1)).toBe(true);
  await p.setViewportSize({ width: 320, height: 644 });
  await p.keyboard.press('Control+,');
  await press(p, 'Toolbars & menus');
  const y = [];
  for (const name of ['Cancel', 'Apply', 'OK']) {
    const a = btn(dlg(p), name);
    await expect(a).toBeInViewport({ ratio: 1 });
    y.push(Math.floor((await a.boundingBox())!.y));
  }
  expect(new Set(y).size).toBe(1);
  await press(p, 'Cancel');
});
