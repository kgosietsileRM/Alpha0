import { test, expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { openStudio, go, drag, canvasState, sceneFile, downloadProject, connectSockets, card, pickOption, pickRadio, comboValue, sliderNow } from './studio';
openStudio();
const ui = (p: Page, name: string) => p.locator(`[aria-label="${name}"]:visible`);
const pane = (p: Page, name: string) => p.locator(`[data-pane=${name}]`);
const room = async (p: Page, name = 'Cut') => {
  if (!(await p.locator('#reel').isVisible())) {
    const editTab = p.locator('#tabs [data-v=edit]');
    if (await editTab.isVisible()) await editTab.click();
    else {
      await p.locator('#tabs [data-timeline-view-select]').click();
      await p.locator('#popover [data-act=mode][data-v=edit]').click();
    }
  }
  const mobileTab = p.locator(`[data-edit-room-tabs] [data-room=${name}]`);
  if (await mobileTab.isVisible()) await mobileTab.click();
  else await p.getByRole('navigation', { name: 'Edit workspace' }).locator(`[data-room=${name}]`).click();
  await expect(p.locator('#reel')).toHaveAttribute('data-view', name);
};
const modal = (p: Page) => p.locator('#modal');
async function clip(p: Page, linked = false) {
  await room(p);
  await ui(p, 'Add video').click();
  const w = modal(p);
  await w.locator('[type=file]').setInputFiles(fileURLToPath(new URL('../media/park.webm', import.meta.url)));
  await pickRadio(w.locator('[name=mode]'), linked ? 'Linked rows' : 'Combined');
  await w.locator('[name=frame]').fill('0');
  await w.locator('[type=submit]').click();
  await expect(w).toBeHidden();
  await go(p, 12);
}
const current = async (p: Page) => (await downloadProject(p)).file.project.scenes.main;

test('Desk: resize, float, tab and recall named layouts without touching project history', async ({
  page: p,
}) => {
  await room(p);
  const media = pane(p, 'media');
  const width = async () => (await media.boundingBox())!.width;
  const start = await width();
  await drag(p, p.locator('[data-split=left]'), 61, 0);
  expect(await width()).toBeGreaterThan(start + 50);
  await drag(p, p.locator('[data-drag-panel=media]'), 415, 121);
  await expect(media).toHaveAttribute('data-place', 'float');
  const old = await width();
  await drag(p, p.locator('[data-resize-panel=media]'), 46, 38);
  expect(await width()).toBeGreaterThan(old + 32);
  await ui(p, 'Maximize Assets').click();
  await expect(pane(p, 'timeline')).toBeHidden();
  await p.keyboard.press('Escape');
  await expect(pane(p, 'timeline')).toBeVisible();
  await ui(p, 'Edit layouts').click();
  await ui(p, 'Layout name').fill('Dual bins');
  await ui(p, 'Layout name').press('Enter');
  await p.locator('[data-dock-menu=media]').click();
  await ui(p, 'Dock right').click();
  await expect(media).toHaveAttribute('data-place', 'right');
  await p.locator('[data-tab-panel=clip]:visible').click();
  await expect(media).toBeHidden();
  await expect(pane(p, 'clip')).toBeVisible();
  await room(p, 'Effects');
  await ui(p, 'Edit layouts').click();
  await ui(p, 'Load layout Dual bins').click();
  await expect(media).toHaveAttribute('data-place', 'float');
  await expect(p.locator('#appbuttons [data-act=undo]')).toBeDisabled();
  await p.reload();
  await expect(p.locator('#stage')).toHaveAttribute('aria-busy', 'false');
  await room(p);
  await expect(media).toHaveAttribute('data-place', 'float');
  await ui(p, 'Edit layouts').click();
  await ui(p, 'Reset current layout').click();
  await expect(media).toHaveAttribute('data-place', 'left');
  expect(await width()).toEqual(start);
});

test('Desk: stage, wipe and channel proofs change only the monitor and disappear in Animate', async ({
  page: p,
}) => {
  await clip(p);
  await room(p, 'Effects');
  await p.locator('[data-add-fx=avTint]').click();
  const original = await sceneFile(p, 'png');
  const canvas = p.locator('#preview');
  const final = await canvasState(canvas);
  await p.locator('[data-viewer-mode=Stage]').click();
  await expect.poll(() => canvasState(canvas)).not.toEqual(final);
  await p.locator('[data-viewer-mode=Wipe]').click();
  await drag(p, p.locator('[data-wipe]'), 92, 0);
  expect(Number(await p.locator('[data-wipe]').getAttribute('aria-valuenow'))).toBeGreaterThan(55);
  await p.locator('[data-viewer-mode="Side by side"]').click();
  await pickOption(ui(p, 'Viewer channel'), 'G');
  expect(
    await canvas.evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 704) if (d[i] !== d[i + 1] || d[i] !== d[i + 2]) return false;
      return true;
    })
  ).toBe(true);
  await ui(p, 'Composition guides').click();
  await ui(p, 'Maximize edit viewer').click();
  await expect(pane(p, 'rack')).toBeHidden();
  await p.keyboard.press('Escape');
  expect((await sceneFile(p, 'png')).equals(original)).toBe(true);
  await pickOption(ui(p, 'Viewer channel'), 'RGB');
  await p.locator('[data-viewer-mode=Final]').click();
  await expect.poll(() => canvasState(canvas)).toEqual(final);
  await p.locator('[data-viewer-mode=Wipe]').click();
  await ui(p, 'Back to animation editor').click();
  await expect(p.locator('[data-compare]')).toHaveCount(0);
  await expect(p.locator('#tracks')).toBeVisible();
  expect((await sceneFile(p, 'png')).equals(original)).toBe(true);
});

test('Desk: reorder a clip stack, key the parameter and edit graph sockets in place', async ({ page: p }) => {
  await clip(p);
  await room(p, 'Effects');
  const id = await comboValue(ui(p, 'Effect target'));
  await ui(p, 'Pin Color grade').click();
  await ui(p, 'Favorite effects only').click();
  await expect(p.locator('[data-add-fx]')).toHaveCount(1);
  await p.locator('[data-add-fx=avGrade]').dragTo(p.locator('[data-stack]'));
  await expect(p.locator('[data-insert=avGrade]')).toBeVisible();
  await ui(p, 'Favorite effects only').click();
  await p.locator('[data-add-fx=avGrain]').click();
  await drag(p, p.locator('[data-move-unit]').first(), 0, 44);
  await expect(p.locator('[data-unit-kind]').first()).toHaveAttribute('data-unit-kind', 'avGrain');
  await ui(p, 'Inspect Color grade').click();
  await ui(p, 'Insert Exposure automation key').click();
  await pickOption(ui(p, 'Key interpolation'), 'Hold');
  await expect(p.locator('[data-automation] [data-point="12"]')).toBeVisible();
  const stamp = await p.locator('#timecode').textContent();
  await p.locator('[data-rack-view=nodes]').click();
  const graph = p.locator('#reel #node-editor');
  await expect(graph.locator('[data-node-kind]')).toHaveCount(4);
  await expect(graph.locator('[data-wire]')).toHaveCount(2);
  await connectSockets(p, 'avGrade', 'image', 'imageOut', 'image');
  await expect(p.locator('[data-live-path=true]')).toBeVisible();
  await ui(p, 'Node inspector').click();
  await expect(p.locator('[data-sockets]')).toBeVisible();
  await p.locator('[data-rack-view=stack]').click();
  expect(await comboValue(ui(p, 'Effect target'))).toBe(id);
  await expect(p.locator('#timecode')).toHaveText(stamp!);
  const layer = (await current(p)).layers.find((l) => l.id === id)!;
  const u = layer.reel!.rack![1];
  expect(layer.props[`av_${u.id}_exposure`].keys).toMatchObject([{ f: 12, e: 'Hold' }]);
  await p.locator('[data-rack-view=nodes]').click();
  await expect(card(p, 'avGrade')).toBeVisible();
  await expect(graph.locator('[data-wire]')).toHaveCount(3);
});

test('Desk: opening an empty graph is undoable and changes no playhead or selection', async ({ page: p }) => {
  await clip(p);
  await room(p, 'Effects');
  const id = await comboValue(ui(p, 'Effect target'));
  await p.locator('[data-rack-view=nodes]').click();
  await expect(p.locator('#node-editor [data-node-kind]')).toHaveCount(2);
  await expect(p.locator('[data-live-path=false]')).toBeVisible();
  await p.keyboard.press('Control+z');
  await expect(p.locator('#node-editor')).toHaveCount(0);
  expect(await comboValue(ui(p, 'Effect target'))).toBe(id);
  await expect(p.locator('#timecode')).toHaveText('00:00:00:12');
  await room(p);
  await ui(p, 'Lock clip').click();
  await room(p, 'Effects');
  await expect(p.locator('[data-add-fx=avGrade]')).toBeDisabled();
  await p.locator('[data-rack-view=nodes]').click();
  await expect(p.locator('#node-editor')).toHaveCount(0);
});

test('Desk: a context trim keeps linked media aligned, respects locks and undoes as one edit', async ({
  page: p,
}) => {
  await clip(p, true);
  const v = p.locator('[data-lane][data-kind=video] [data-clip-id]');
  const trim = p.getByRole('menuitem', { name: 'Trim start to playhead' });
  await v.click({ button: 'right' });
  await trim.click();
  const layers = (await current(p)).layers.filter((l) => l.reel?.pair);
  expect(layers).toHaveLength(2);
  expect(layers.map((l) => l.in)).toEqual([12, 12]);
  await p.keyboard.press('Control+z');
  await expect(ui(p, 'Start')).toHaveValue('0');
  await ui(p, 'Lock clip').click();
  await v.click({ button: 'right' });
  await expect(trim).toBeDisabled();
  await p.keyboard.press('Escape');
});

test('Desk: frame-aligned beat snapping and two automation lanes use real project keys', async ({
  page: p,
}) => {
  await room(p);
  await ui(p, 'Beat guides').click();
  await p.getByRole('button', { name: 'Grid from frame 0' }).click();
  await expect(p.locator('[data-beat]')).toHaveCount(12);
  await p.locator('[data-auto-toggle]').first().click();
  const lane = p.locator('[data-automation=level]');
  await expect(lane).toBeVisible();
  const w = (await lane.boundingBox())!.width;
  await lane.click({ position: { x: (w * 24) / 144 + 3, y: 51 } });
  const point = lane.locator('[data-point="24"]');
  await expect(point).toBeVisible();
  await p.keyboard.down('Shift');
  await drag(p, point, 32, 17);
  await p.keyboard.up('Shift');
  await expect(point).toBeVisible();
  await ui(p, 'Add automation lane').click();
  await ui(p, 'Insert Pan automation key').click();
  await expect(p.locator('[data-automation=pan] [data-point="24"]')).toBeAttached();
  const audio = (await current(p)).layers.find((l) => l.id === 'a')!;
  expect(audio.props.pan.keys.map((k) => k.f)).toContain(24);
  expect(audio.props.level.keys.find((k) => k.f === 24)?.v).toBeLessThan(-27);
  await p.keyboard.press('Control+z');
  await expect(p.locator('[data-automation=pan] [data-point="24"]')).toHaveCount(0);
  await expect(point).toBeVisible();
  const scroll = p.locator('[data-edit-scroll]');
  const px = Number(await scroll.getAttribute('data-step-pixels'));
  await scroll.hover();
  await p.keyboard.down('Control');
  await p.mouse.wheel(0, -80);
  await p.keyboard.up('Control');
  await expect.poll(async () => Number(await scroll.getAttribute('data-step-pixels'))).toBeGreaterThan(px);
});

test('Desk: mixer patch points, a relative pan gesture and compact strips agree with channel settings', async ({
  page: p,
}) => {
  await room(p, 'Mixer');
  await ui(p, 'Inspect Night drive').click();
  await ui(p, 'Route Night drive to Music').click();
  expect(await comboValue(ui(p, 'Route to group'))).toBe('music');
  await ui(p, 'Enable send Night drive to Room').click();
  expect(await sliderNow(ui(p, 'Room'))).toBe(25);
  await expect(p.locator('[data-route]')).toHaveCount(2);
  await drag(p, ui(p, 'Pan Night drive'), 0, -35);
  await expect(ui(p, 'Pan')).toHaveValue('42');
  await p.keyboard.press('Control+z');
  await expect(ui(p, 'Pan')).toHaveValue('0');
  await ui(p, 'Compact mixer strips').click();
  await expect(p.locator('[data-route]')).toHaveCount(2);
  await ui(p, 'Disable send Night drive to Room').click();
  expect(await sliderNow(ui(p, 'Room'))).toBe(0);
  await ui(p, 'Expand edit timeline').click();
  await expect(p.locator('[data-edit-scroll]')).toBeVisible();
  await ui(p, 'Compact edit timeline').click();
  await expect(p.locator('[data-edit-scroll]')).toHaveCount(0);
});

test('Desk: audition favorites, set a punch window without arming the mic, and edit sync cues', async ({
  page: p,
}) => {
  await room(p);
  await p.locator('[data-asset-tab="audio"]').click();
  await p.locator('[data-sound-group="Ambience"] > summary').click();
  await ui(p, 'Pin Low tide').click();
  await p.locator('[data-sound-group="Ambience"] > summary').click();
  await expect(p.locator('[data-sound-group="Favorites"] [draggable=true]')).toHaveCount(1);
  await ui(p, 'Loop preview').click();
  await ui(p, 'Preview Low tide').click();
  await ui(p, 'Stop Low tide').click();
  await room(p, 'Record');
  await drag(p, p.locator('[data-punch-ruler]'), 121, 0);
  expect(await comboValue(ui(p, 'Record mode'))).toBe('Punch range');
  expect(+(await ui(p, 'Last frame').inputValue())).toBeGreaterThan(
    +(await ui(p, 'First frame').inputValue())
  );
  await expect(p.locator('[data-state=Idle]')).toBeVisible();
  await room(p, 'Sync');
  await ui(p, 'Detect beats').click();
  const flag = p.locator('[data-trace=sheet] [data-point]').nth(1);
  const before = await p.locator('[data-cue]').nth(1).getAttribute('data-cue');
  await drag(p, flag, 23, 1);
  await expect(p.locator('[data-cue]').nth(1)).not.toHaveAttribute('data-cue', before!);
  await p.keyboard.press('Control+z');
  await expect(p.locator('[data-cue]').nth(1)).toHaveAttribute('data-cue', before!);
  await ui(p, 'Rename Beat 1').click();
  await modal(p).locator('[name=val]').fill('Downbeat');
  await modal(p).locator('[type=submit]').click();
  await expect(ui(p, 'Remove Downbeat')).toBeVisible();
});

test('Desk: on a narrow screen each room keeps the viewer and every relevant panel reachable', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 355, height: 783 });
  for (const [name, tabs] of Object.entries({
    Cut: ['clip', 'layers', 'media', 'timeline'],
    Effects: ['catalog', 'media', 'rack'],
    Mixer: ['meters', 'strip', 'mixer'],
    Record: ['input', 'takes', 'recording'],
    Sync: ['detect', 'response', 'cues'],
  })) {
    await room(p, name);
    await expect(p.locator('#preview')).toBeVisible();
    await expect(p.locator('[data-pane]:visible')).toHaveCount(1);
    for (const tab of tabs) {
      await p.locator(`[data-tab-panel=${tab}]:visible`).click();
      await expect(pane(p, tab)).toBeVisible();
      expect(await p.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(355);
    }
  }
});

test('Desk: drag an effect to a clip on the compact timeline and take a detected grid back to Cut', async ({
  page: p,
}) => {
  await clip(p, true);
  await room(p, 'Effects');
  await p.locator('[data-add-fx=avGrade]').dragTo(p.locator('[data-mini-clip][data-kind=video]'));
  await expect(p.locator('[data-unit-kind=avGrade]')).toHaveCount(1);
  await ui(p, 'Expand edit timeline').click();
  const target = p.locator('[data-lane][data-kind=video] [data-clip-id]');
  await p.locator('[data-add-fx=avGrain]').dragTo(target);
  await expect(p.locator('[data-unit-kind=avGrain]')).toHaveCount(1);
  await room(p, 'Sync');
  await pickOption(ui(p, 'Signal source'), 'a');
  await ui(p, 'Detect beats').click();
  await ui(p, 'Use detected tempo in Cut').click();
  await expect(p.locator('#reel')).toHaveAttribute('data-view', 'Cut');
  await expect(p.locator('[data-beat]')).toHaveCount(12);
  await expect(ui(p, 'Beat guides')).toHaveAttribute('aria-pressed', 'true');
});

test('Desk: a shallow wide workspace uses compact room navigation and keeps the active panel beside the picture', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1024, height: 360 });
  await room(p);
  const roomTabs = p.locator('[data-edit-room-tabs]');
  await expect(roomTabs).toBeVisible();
  await expect(roomTabs.getByRole('tab')).toHaveCount(5);
  for (const tab of await roomTabs.getByRole('tab').all()) await expect(tab).toHaveText('');
  await expect(p.locator('#reel')).toHaveAttribute('data-landscape', 'true');
  await expect(p.locator('#modebar [data-cut-timeline-options]')).toBeVisible();

  const picture = (await p.locator('#preview').boundingBox())!,
    panel = (await pane(p, 'timeline').boundingBox())!;
  expect(picture.width).toBeGreaterThan(264);
  expect(panel.height).toBeGreaterThan(180);
  expect(picture.x + picture.width).toBeLessThan(panel.x);

  await room(p, 'Mixer');
  await expect(roomTabs.getByRole('tab', { name: 'Mixer' })).toHaveAttribute('aria-selected', 'true');
});

test('Desk: a short landscape phone has a usable picture next to the active panel', async ({ page: p }) => {
  await p.setViewportSize({ width: 620, height: 334 });
  await room(p);
  const picture = (await p.locator('#preview').boundingBox())!,
    panel = (await pane(p, 'timeline').boundingBox())!;
  expect(picture.width).toBeGreaterThan(175);
  expect(panel.height).toBeGreaterThan(220);
  expect(picture.x + picture.width).toBeLessThan(panel.x);
  await expect(ui(p, 'Show clip settings')).toBeInViewport();
  await expect(ui(p, 'Fit tracks to time')).toBeInViewport();
  await room(p, 'Mixer');
  await expect(ui(p, 'Select mixer channel')).toBeInViewport();
  await p.setViewportSize({ width: 355, height: 710 });
  await room(p);
  await expect(ui(p, 'Beat guides')).toBeInViewport();
  await expect(ui(p, 'Fit tracks to time')).toBeInViewport();
});
