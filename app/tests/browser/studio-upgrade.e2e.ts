import { test, expect, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import {
  openStudio,
  drag,
  changeNumber,
  canvasState,
  saveFile,
  sceneFile,
  downloadProject,
  card,
  socket,
  newGraph,
  go,
} from './studio';
openStudio();
const ui = (p: Page, n: string) => p.locator(`[aria-label="${n}"]:visible`);
const cmd = (p: Page, t: string) => p.locator('#popover button').filter({ hasText: t }).first().click();
const openTab = async (p: Page, t: string) =>
  p.locator('[data-material-panel]').getByRole('button', { name: t, exact: true }).click();
const sample = async (p: Page) => {
  await ui(p, 'Materials & maps').click();
  await ui(p, 'New fabric sample').click();
  await expect(p.locator('[data-map]')).toHaveCount(8);
};
const restore = async (p: Page, buffer: Buffer) => {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'restore.kinetic.json', mimeType: 'application/json', buffer });
  await expect(p.locator('#toast')).toContainText('Opened');
};
const wave = (p: Page) => sceneFile(p, 'wav');
const hash = async (p: Page) => (await canvasState(p.locator('#preview'))).hash;
const chooseRoom = async (p: Page, name: string) => {
  const mobileTab = p.locator(`[data-edit-room-tabs] [data-room=${name}]`);
  if (await mobileTab.isVisible()) await mobileTab.click();
  else await p.getByRole('navigation', { name: 'Edit workspace' }).locator(`[data-room=${name}]`).click();
};
const enterEditRoom = async (p: Page) => {
  const editTab = p.locator('#tabs [data-v=edit]');
  if (await editTab.isVisible()) await editTab.click();
  else {
    await p.locator('#tabs [data-timeline-view-select]').click();
    await p.locator('#popover [data-act=mode][data-v=edit]').click();
  }
};
const mixer = async (p: Page) => {
  await enterEditRoom(p);
  await chooseRoom(p, 'Mixer');
  if (p.viewportSize()!.width < 500) await p.locator('[data-tab-panel=strip]:visible').click();
  await expect(p.locator('[data-channel-rack]')).toBeVisible();
};
const pref = (p: Page, id: string) => p.locator(`[data-setting=${id}]`);

test('Preferences: filter, cancel, export, reset, import and apply general, theme and audio defaults', async ({
  page: p,
}) => {
  await p.keyboard.press('Control+,');
  const dlg = p.locator('[data-preferences]');
  const button = (name: string) => dlg.getByRole('button', { name, exact: true });
  await pref(p, 'newW').fill('1584');
  await button('Cancel').click();
  await ui(p, 'Studio preferences').click();
  await expect(pref(p, 'newW')).toHaveValue('1920');
  await pref(p, 'newW').fill('1280');
  await pref(p, 'newH').fill('720');
  await button('Lighting & 3D').click();
  await pref(p, 'quality3').selectOption('0.75');
  await button('Appearance').click();
  await pref(p, 'accent').selectOption('Mint');
  await pref(p, 'theme').selectOption('Midnight');
  await ui(p, 'Search settings').fill('initial insert');
  await expect(pref(p, 'slots')).toBeVisible();
  await pref(p, 'slots').fill('16');
  await button('Keyboard Shortcuts').click();
  await ui(p, 'Assign Next frame').click();
  await p.keyboard.press('Shift+F9');
  const { buffer } = await saveFile(p, () => button('Export').click());
  const json = JSON.parse(buffer.toString());
  expect(json.settings).toMatchObject({
    newW: 1280,
    newH: 720,
    quality3: 0.75,
    accent: 'Mint',
    theme: 'Midnight',
    slots: 16,
  });
  expect(json.keys['Next frame']).toBe('Shift+F9');
  await button('Reset all').click();
  await dlg
    .locator('[type=file]')
    .setInputFiles({ name: 'prefs.json', mimeType: 'application/json', buffer });
  await expect(dlg).toContainText('Imported');
  await button('OK').click();
  await expect(p.locator('html')).toHaveAttribute('data-theme', 'Midnight');
  await p.keyboard.press('Shift+F9');
  await expect(p.locator('#timecode')).toHaveText('00:00:02:01');
  await p.reload();
  await p.getByRole('button', { name: /Animate, edit and compose/ }).click();
  await expect(p.locator('#stage')).toHaveAttribute('aria-busy', 'false');
  await expect(p.locator('html')).toHaveAttribute('data-theme', 'Midnight');
  await p.keyboard.press('Control+,');
  await button('Lighting & 3D').click();
  await expect(pref(p, 'quality3')).toHaveValue('0.75');
  await button('Cancel').click();
  await p.keyboard.press('Control+n');
  const dialog = p.getByRole('dialog', { name: 'New project' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#np-width')).toHaveValue('1280');
  await expect(dialog.locator('#np-height')).toHaveValue('720');
  await p.keyboard.press('Escape');
  await mixer(p);
  await expect(p.locator('[data-slot]')).toHaveCount(16);
});

test('Panel layouts: move, resize, restore named workspaces, float graph members and restore the graph', async ({
  page: p,
}) => {
  const pane = p.locator('[data-studio-pane=library]');
  await p.locator('[data-place-studio=library]').click();
  await cmd(p, 'Float panel');
  const old = (await pane.boundingBox())!;
  await drag(p, ui(p, 'Resize Library'), 73, 20);
  expect((await pane.boundingBox())!.width).toBeGreaterThan(old.width + 60);
  await drag(p, p.locator('[data-move-studio=library]'), -287, 37);
  expect((await pane.boundingBox())!.x).toBeLessThan(old.x - 260);
  await p.locator('[data-place-studio=library]').click();
  await cmd(p, 'Manage layouts');
  const dialog = p.locator('#modal');
  await ui(p, 'Workspace name').fill('Arrange');
  await ui(p, 'Workspace name').press('Enter');
  const exported = await saveFile(p, () => ui(p, 'Export current workspace').click());
  expect(JSON.parse(exported.buffer.toString()).layout.book.shared.pos.library).toBe('float');
  await dialog.getByText('Reset all panels').click();
  await expect(pane).toHaveAttribute('data-position', 'left');
  await ui(p, 'Workspaces').click();
  await cmd(p, 'Manage layouts');
  await ui(p, 'Duplicate Arrange').click();
  await ui(p, 'Rename Arrange 2').click();
  await ui(p, 'Workspace name').fill('Painting');
  await ui(p, 'Workspace name').press('Enter');
  await dialog.getByText('Painting', { exact: true }).click();
  await expect(pane).toHaveAttribute('data-position', 'float');
  await p.locator('[data-place-studio=library]').click();
  await cmd(p, 'Reset panel');
  await newGraph(p, 'r');
  await p.locator('[data-node-dock=members]').click();
  await cmd(p, 'Float panel');
  await expect(p.locator('[data-studio-pane=members] [data-member=r]')).toBeVisible();
  await p.locator('[data-place-studio=members]').click();
  await cmd(p, 'Return to graph');
  await expect(p.locator('#node-editor [data-member=r]')).toBeVisible();
  await expect(p.locator('[data-wire]')).toHaveCount(3);
});

test('Mixer inserts: response, individual preset, sparse order, paste, wet control, bypass, undo and PCM round trip', async ({
  page: p,
}) => {
  test.setTimeout(90000);
  const dry = await wave(p);
  await mixer(p);
  await ui(p, 'Add effect to slot 3').click();
  await ui(p, 'Search effects and presets').fill('param');
  await p.locator('[data-add-insert=avEQ]').click();
  await expect(p.locator('[data-spectrum]')).toBeAttached();
  await drag(p, p.locator('[data-eq-point=center]'), 25, -32);
  const gain = await ui(p, 'Mid value').inputValue();
  expect(+gain).toBeGreaterThan(4);
  await ui(p, 'Processor presets').click();
  await ui(p, 'New processor preset').fill('Stage lift');
  await ui(p, 'New processor preset').press('Enter');
  await p.keyboard.press('Escape');
  await ui(p, 'Reset processor parameters').click();
  await expect(ui(p, 'Mid value')).toHaveValue('0');
  await ui(p, 'Processor presets').click();
  await cmd(p, 'Stage lift');
  await expect(ui(p, 'Mid value')).toHaveValue(gain);
  await ui(p, 'Dock processor').click();
  await expect(p.locator('[data-plugin]')).toHaveAttribute('data-docked', 'true');
  await ui(p, 'Float processor').click();
  await ui(p, 'Slot 3 menu').click();
  await cmd(p, 'Copy insert');
  await ui(p, 'Slot 6 menu').click();
  await cmd(p, 'Paste insert');
  await ui(p, 'Move slot 6').focus();
  await p.keyboard.press('ArrowUp');
  await expect(p.locator('[data-slot="5"]')).toHaveAttribute('data-insert', 'avEQ');
  await ui(p, 'Slot 5 menu').click();
  await cmd(p, 'Replace');
  await p.locator('[data-add-insert=avDelay]').click();
  await ui(p, 'Delay division').selectOption('0.5');
  await ui(p, 'Insert wet mix').fill('65');
  await ui(p, 'Bypass slot 3').click();
  const wet = await wave(p);
  expect(wet.equals(dry)).toBe(false);
  await ui(p, 'Bypass all inserts').click();
  expect((await wave(p)).equals(dry)).toBe(true);
  await p.keyboard.press('Control+z');
  expect((await wave(p)).equals(wet)).toBe(true);
  await ui(p, 'Expand to 32 slots').click();
  await expect(p.locator('[data-slot]')).toHaveCount(32);
  const { content, file } = await downloadProject(p);
  expect(file.project.scenes.main.mix?.find((t) => t.id === 'a')).toMatchObject({
    capacity: 32,
    rack: [
      { kind: 'avEQ', slot: 2, off: true },
      { kind: 'avDelay', slot: 4, wet: 65, sync: 0.5 },
    ],
  });
  await restore(p, content);
  expect((await wave(p)).equals(wet)).toBe(true);
});

test('Materials: stamp, UV drag, undo/redo, light and cut inherit the same texture and export exactly', async ({
  page: p,
}) => {
  test.setTimeout(85000);
  await sample(p);
  const original = await hash(p);
  await openTab(p, 'Paint');
  await ui(p, 'Tip').selectOption('Star');
  await ui(p, 'Paint on artwork').click();
  await drag(p, p.locator('[data-paint-on=Paint]'), 77, -24);
  await ui(p, 'Paint on artwork').click();
  const painted = await hash(p);
  expect(painted).not.toBe(original);
  await openTab(p, 'Mapping');
  await ui(p, 'Edit UV mesh').click();
  const pin = p.locator('[data-uv-handle="144"]');
  await drag(p, pin, 18, 8);
  const bent = await hash(p);
  expect(bent).not.toBe(painted);
  await ui(p, 'Edit UV mesh').click();
  await p.keyboard.press('Control+z');
  await expect.poll(() => hash(p)).toBe(painted);
  await p.keyboard.press('Control+Shift+z');
  await expect.poll(() => hash(p)).toBe(bent);
  await openTab(p, 'Light');
  await ui(p, 'Shading').selectOption('Cel');
  await ui(p, 'Add 2D light').click();
  const lit = await hash(p);
  await drag(p, p.locator('[data-light-handle] > button'), 107, 0);
  expect(await hash(p)).not.toBe(lit);
  await ui(p, 'Light type').selectOption('Directional');
  await drag(p, ui(p, 'Aim 2D light'), 16, 35);
  await ui(p, 'Surface target').selectOption({ label: 'Fabric sample' });
  await openTab(p, 'Mapping');
  await ui(p, 'Cut textured object').click();
  const r = (await p.locator('#paper').boundingBox())!,
    x = r.x + r.width / 2;
  await p.mouse.move(x - 25, r.y + 25);
  await p.mouse.down();
  await p.mouse.move(x + 14, r.y + r.height - 25, { steps: 8 });
  await p.mouse.up();
  await expect(p.locator('#toast')).toContainText('Artwork cut');
  const { file, content } = await downloadProject(p);
  const parts = file.project.scenes.main.layers.filter((l) => l.surface);
  expect(parts).toHaveLength(2);
  expect(parts[0].surface!.box).toEqual(parts[1].surface!.box);
  expect(parts[0].surface!.warp).toEqual(parts[1].surface!.warp);
  expect(parts[0].surface!.warp?.length).toBe(289);
  expect(file.project.materials![0].maps.base.paint![0].tip).toBe('Star');
  expect(file.project.scenes.main.layers[0].props.lt_angle.v).not.toBe(-133);
  const final = await sceneFile(p, 'png');
  await restore(p, content);
  expect((await sceneFile(p, 'png')).equals(final)).toBe(true);
});

test('Materials: image file, map paint, animated transform, independent copies and 3D card passes', async ({
  page: p,
}) => {
  test.setTimeout(80000);
  await sample(p);
  const control = await hash(p);
  const base = await p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 36;
    c.height = 36;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1aa983';
    g.fillRect(0, 0, 36, 36);
    g.fillStyle = '#ffe27a';
    g.fillRect(0, 0, 12, 36);
    return c.toDataURL().split(',')[1];
  });
  await ui(p, 'Map source').selectOption('Image');
  await p
    .locator('[aria-label="Texture file"]')
    .setInputFiles({ name: 'Inlay.png', mimeType: 'image/png', buffer: Buffer.from(base, 'base64') });
  await expect(ui(p, 'Map image')).toContainText('Inlay');
  await expect.poll(() => hash(p)).not.toBe(control);
  await openTab(p, 'Paint');
  await p.locator('[data-map=emit]').click();
  await ui(p, 'Tip').selectOption('Ring');
  await ui(p, 'Ink').fill('#b1ff22');
  await p.locator('[data-paint-map=emit]').click();
  await openTab(p, 'Mapping');
  await p.locator('[data-diamond$=":mt_u"]').click();
  await go(p, 57);
  await changeNumber(ui(p, 'Set Offset U precisely'), 33);
  await openTab(p, 'Maps');
  await ui(p, 'Make unique material').click();
  await ui(p, 'Material actions').click();
  const zip = await saveFile(p, () => cmd(p, 'Export card maps'));
  const files = unzipSync(zip.buffer);
  expect(Object.keys(files)).toEqual(['albedo.png', 'normal.png', 'orm.png', 'emit.png', 'material.json']);
  expect(files['albedo.png'].length).toBeGreaterThan(300);
  const { file, content } = await downloadProject(p);
  expect(file.project.materials).toHaveLength(2);
  const part = file.project.scenes.main.layers.find((l) => l.surface)!;
  expect(part.props.mt_u.keys.map((k) => k.f)).toEqual([48, 57]);
  expect(file.project.materials![1].maps.emit.paint![0]).toMatchObject({ tip: 'Ring', color: '#b1ff22' });
  const png = await sceneFile(p, 'png');
  await restore(p, content);
  expect((await sceneFile(p, 'png')).equals(png)).toBe(true);
});

test('Materials: build a live cloth path, edit tear behavior and replay the result from file', async ({
  page: p,
}) => {
  test.setTimeout(75000);
  await sample(p);
  await ui(p, 'Material actions').click();
  await cmd(p, 'Build cloth');
  await expect(socket(p, 'materialMaps', 'in', 'layer')).toHaveAttribute('data-wired', 'true');
  await expect(socket(p, 'cloth', 'in', 'image')).toHaveAttribute('data-wired', 'true');
  await expect(socket(p, 'imageOut', 'in', 'image')).toHaveAttribute('data-wired', 'true');
  await card(p, 'cloth').locator('header strong').first().click();
  const settings = p.locator('#node-properties');
  const tear = settings.locator('[data-setting=tearing]');
  await tear.selectOption('Tear');
  await changeNumber(settings.locator('[data-setting=strength]'), 2);
  await go(p, 15);
  const image = await hash(p);
  await go(p, 34);
  expect(await hash(p)).not.toBe(image);
  await go(p, 15);
  expect(await hash(p)).toBe(image);
  const final = await sceneFile(p, 'png'),
    { content } = await downloadProject(p);
  await restore(p, content);
  expect((await sceneFile(p, 'png')).equals(final)).toBe(true);
});

test('Phone: texture handles remain reachable and floating processors cross the timeline header', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 385, height: 716 });
  await sample(p);
  await openTab(p, 'Paint');
  await ui(p, 'Paint on artwork').click();
  await p.locator('[data-paint-on]').click();
  await p.locator('[data-paint-drawer] header').getByText('Done').click();
  await p.locator('[data-studio-pane=materials] [aria-label="Close panel"]').click();
  expect((await downloadProject(p)).file.project.materials![0].maps.base.paint!.length).toBe(1);
  await mixer(p);
  await ui(p, 'Add audio effect').selectOption('avEQ');
  const hit = await p.locator('[data-plugin]').evaluate((el) => {
    const nav = document.querySelector('#modebar')!.getBoundingClientRect();
    return el.contains(document.elementFromPoint(184, nav.top + 15));
  });
  expect(hit).toBe(true);
  await ui(p, 'Close processor').click();
  await chooseRoom(p, 'Cut');
  await expect(p.locator('#reel')).toHaveAttribute('data-view', 'Cut');
});

test('Preferences: existing swatches, Edit rows and focus rings respond to Apply without changing the project', async ({
  page: p,
}) => {
  const before = (await downloadProject(p)).file.project;
  await ui(p, 'Materials & maps').click();
  await p.keyboard.press('Control+,');
  const dlg = p.locator('[data-preferences]');
  const button = (s: string) => dlg.getByRole('button', { name: s, exact: true });
  await button('Timeline').click();
  await pref(p, 'editRow').selectOption('119');
  await pref(p, 'showWave').click();
  await button('General').click();
  await pref(p, 'units').selectOption('seconds');
  await button('Materials').click();
  await pref(p, 'mapSize').selectOption('128');
  await pref(p, 'meshQuality').selectOption('Coarse');
  await pref(p, 'mapMode').selectOption('Mirror');
  await button('Accessibility').click();
  await pref(p, 'focusRing').click();
  await button('Apply').click();
  await button('Cancel').click();
  await expect(p.locator('html')).toHaveAttribute('data-focus-ring', 'true');
  expect((await downloadProject(p)).file.project).toEqual(before);
  await ui(p, 'Assign Denim').click();
  const { file } = await downloadProject(p);
  expect(file.project.materials![0]).toMatchObject({
    size: 128,
    maps: { height: { tiling: 'Mirror' }, base: { tiling: 'Mirror' } },
  });
  expect(file.project.scenes.main.layers.find((t) => t.id === 'r')?.surface?.n).toBe(8);
  await p.keyboard.press('Control+z');
  await p.locator('#tabs [data-v=edit]').click();
  await expect(ui(p, 'Edit time ruler')).toContainText('0s');
  await expect(ui(p, 'Clip waveform')).toHaveAttribute('data-peaks', 'false');
  expect((await p.locator('[data-clip-id=a]').first().boundingBox())!.height).toBe(112);
  await p.keyboard.press('Control+,');
  await button('Accessibility').click();
  await expect(pref(p, 'focusRing')).toHaveAttribute('aria-checked', 'true');
  await button('Timeline').click();
  await pref(p, 'showWave').click();
  await button('OK').click();
  await expect(ui(p, 'Clip waveform')).toHaveAttribute('data-peaks', 'true');
});

test('Tideglass: add or undo all four scenes, edit the linked print, render and restore its stereo score', async ({
  page: p,
}) => {
  test.setTimeout(110000);
  const original = await hash(p);
  await p.locator('[data-act=brand]').click();
  await p.locator('#popover [data-act=tideglass]').click();
  await expect(ui(p, 'Scene navigator')).toContainText('Night sail');
  const print = p.locator('[data-asset][aria-label="Tideglass · Block print"]');
  await print.hover();
  await print.locator('[data-act=asset-more]').click();
  await p.locator('#popover [data-act=asset-remove]').click();
  await expect(p.locator('#toast')).toContainText('Still used by material');
  await expect(print).toBeAttached();
  const first = await sceneFile(p, 'png');
  await p.keyboard.press('Control+z');
  await expect.poll(() => hash(p)).toBe(original);
  await expect(ui(p, 'Scene navigator')).toContainText('Scene 01');
  await p.keyboard.press('Control+Shift+z');
  const { file, content } = await downloadProject(p);
  const scenes = Object.values(file.project.scenes);
  expect(scenes.filter((s) => s.name.startsWith('Tideglass'))).toHaveLength(4);
  expect(file.project.scenes.main.layers.some((l) => l.id === 'r')).toBe(true);
  const shot = file.project.scenes[file.scene];
  expect([shot.n, shot.fps]).toEqual([144, 24]);
  expect(shot.layers.filter((l) => l.type === 'audio')).toHaveLength(2);
  expect(shot.mix?.find((t) => t.name === 'Glass keys')?.rack?.map((u) => u.slot)).toEqual([0, 2]);
  expect(file.project.materials).toHaveLength(3);
  const open = async (name: string) => {
    await ui(p, 'Scene navigator').click();
    await p
      .locator('#popover [data-act=scene]')
      .filter({ hasText: 'Tideglass · ' + name })
      .click();
  };
  const mix = await wave(p);
  expect(mix.length).toBe(44 + 6 * 32000 * 4);
  let energy = 0,
    side = 0;
  for (let i = 44; i < mix.length; i += 4) {
    const a = mix.readInt16LE(i),
      b = mix.readInt16LE(i + 2);
    energy += a * a + b * b;
    side += (a - b) ** 2;
  }
  expect(energy).toBeGreaterThan(32000 * 6 * 100 ** 2);
  expect(side).toBeGreaterThan(32000 * 6 * 10 ** 2);
  await open('Block print');
  await ui(p, 'Hide 04 · Overlapping waves').click();
  await open('Night sail');
  expect((await sceneFile(p, 'png')).equals(first)).toBe(false);
  await restore(p, content);
  expect((await sceneFile(p, 'png')).equals(first)).toBe(true);
  expect((await wave(p)).equals(mix)).toBe(true);
  await open('Under strain');
  await go(p, 28);
  const pulled = await hash(p);
  await go(p, 45);
  expect(await hash(p)).not.toBe(pulled);
  await go(p, 28);
  expect(await hash(p)).toBe(pulled);
  await open('Enamel');
  const enamel = await sceneFile(p, 'png');
  await go(p, 38);
  expect((await sceneFile(p, 'png')).equals(enamel)).toBe(false);
});

test('Advanced preferences expose a local runtime support report', async ({ page: p }) => {
  await p.keyboard.press('Control+,');
  const dlg = p.locator('[data-preferences]');
  await dlg.getByRole('button', { name: 'Advanced', exact: true }).click();
  const panel = dlg.locator('[data-runtime-ops]');
  await expect(panel).toBeVisible();

  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as unknown as { runtimeSupportReport?: string }).runtimeSupportReport = text;
        },
      },
    });
    window.dispatchEvent(
      new ErrorEvent('error', {
        message: 'Runtime ops test error',
        error: new Error('Runtime ops test error'),
      })
    );
  });
  await expect(panel).toContainText('Runtime ops test error');
  await panel.getByRole('button', { name: 'Copy support report' }).click();
  await expect(panel).toContainText('Support report copied to clipboard.');

  const reportText = await p.evaluate(
    () => (window as unknown as { runtimeSupportReport?: string }).runtimeSupportReport ?? ''
  );
  const report = JSON.parse(reportText);
  expect(report.format).toBe('alpha0-runtime-support-v1');
  expect(
    report.recentIssues.some((issue: { message: string }) => issue.message === 'Runtime ops test error')
  ).toBe(true);
  expect(report.storage).toHaveProperty('estimate');

  await panel.getByRole('button', { name: 'Clear session log' }).click();
  await expect(panel).toContainText('No uncaught runtime issues');
  await dlg.getByRole('button', { name: 'Cancel', exact: true }).click();
});
