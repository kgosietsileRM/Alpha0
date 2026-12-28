import { test, expect, type Page } from '@playwright/test';
import { copyFile, readFile, stat, truncate } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { openStudio, go, drag, changeNumber, canvasState, downloadProject, sceneFile, saveFile, card, pickOption, setChecked, pickRadio, comboboxOf, comboValue } from './studio';
import type { Placement } from '@/reel/types';

openStudio();
const path = (name: string) => fileURLToPath(new URL('../media/' + name, import.meta.url));
const ui = (page: Page, label: string) => page.locator(`#reel [aria-label="${label}"]`);
const clips = (p: Page) => p.locator('[data-clip-id]');
const video = (p: Page) => p.locator('[data-kind=video] [data-clip-id]');
const park = (p: Page) => p.locator('[data-clip-id]').filter({ hasText: 'park.webm' });
async function room(p: Page, name = 'Cut') {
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
}
async function place(
  p: Page,
  mode: Placement = 'Linked rows',
  frame = 0,
  opts: { file?: string; append?: boolean; ref?: boolean; start?: number; end?: number } = {}
) {
  await ui(p, opts.append ? 'Append to Video 01' : 'Add video').click();
  const form = p.locator('#modal');
  const name = opts.file ?? 'park.webm';
  await form.locator('[type=file]').setInputFiles(path(name));
  await expect(comboboxOf(form.locator('[name=asset]'))).toHaveText(name);
  await pickRadio(form.locator('[name=mode]'), mode);
  if (opts.append) await expect(form.locator('[name=frame]')).toHaveValue(String(frame));
  else await form.locator('[name=frame]').fill(String(frame));
  if (opts.start !== undefined) await form.locator('[name=start]').fill(String(opts.start));
  if (opts.end !== undefined) await form.locator('[name=end]').fill(String(opts.end));
  if (opts.ref) await setChecked(form.locator('[name=ref]'), true);
  await form.locator('[type=submit]').click();
  await expect(form).toBeHidden();
  await expect(ui(p, 'Start')).toHaveValue(String(frame));
}
const project = async (p: Page) => (await downloadProject(p)).file.project.scenes.main;
async function reopen(p: Page, content: Buffer, offline = false) {
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'edit.kinetic.json', mimeType: 'application/json', buffer: content });
  if (offline) await expect(p.locator('#modal')).toContainText('Relink local media');
  else await expect(p.locator('#appbuttons [data-act=undo]')).toBeDisabled();
}
async function px(p: Page, x = 0.42, y = 0.24) {
  return p
    .locator('#preview')
    .evaluate(
      (el: HTMLCanvasElement, [x, y]) =>
        Array.from(el.getContext('2d')!.getImageData(el.width * x, el.height * y, 1, 1).data),
      [x, y]
    );
}
const waveform = (p: Page) =>
  p.locator('[data-kind=audio] [data-clip-id]').filter({ hasText: 'park.webm' }).locator('canvas');
const step = async (p: Page) =>
  Number(await p.locator('[data-edit-scroll]').getAttribute('data-step-pixels'));
const rms = (wav: Buffer, channel = 0, start = 0, frames = 24) => {
  const first = 44 + 2 * channel + 4 * Math.round((start * wav.readUInt32LE(24)) / 24),
    end = Math.min(first + Math.round((frames * wav.readUInt32LE(24)) / 24) * 4, wav.length);
  let power = 0,
    count = 0;
  for (let i = first; i < end; i += 4) {
    power += (wav.readInt16LE(i) / 32768) ** 2;
    count++;
  }
  return Math.sqrt(power / count);
};

test('Media: linked filmstrip, paired edits, volume strokes, blade, delete and undo use real layers', async ({
  page: p,
}) => {
  await p.keyboard.press('7');
  await expect(p.getByRole('navigation', { name: 'Edit workspace' }).locator('[data-room]')).toHaveCount(5);
  await place(p, 'Linked rows', 12, { end: 44 });
  await expect(park(p)).toHaveCount(2);
  await expect(clips(p)).toHaveCount(3);
  await expect.poll(async () => (await canvasState(ui(p, 'Video filmstrip'))).visible).toBeGreaterThan(2000);
  await expect.poll(async () => (await canvasState(waveform(p))).visible).toBeGreaterThan(120);
  const scale = await step(p);
  await p.keyboard.down('Alt');
  await drag(p, video(p), 8 * scale, 0);
  await expect(ui(p, 'Start')).toHaveValue('20');
  await drag(p, video(p).locator('[data-trim=in]'), 5 * scale, 0);
  await expect(ui(p, 'Trim in')).toHaveValue('25');
  await drag(p, video(p).locator('[data-trim=out]'), -4 * scale, 0);
  await p.keyboard.up('Alt');
  await expect(ui(p, 'Trim out')).toHaveValue('60');
  const cut = (await project(p)).layers.filter((l) => l.name.startsWith('park.webm'));
  expect(cut.map((l) => [l.in, l.out, l.offset])).toEqual([
    [25, 60, 5],
    [25, 60, 5],
  ]);
  await p.locator('[data-edit-tool=Volume]').click();
  await drag(p, waveform(p), 12 * scale, 16);
  const a = (await project(p)).layers.find((l) => l.id === cut.find((t) => t.type === 'audio')!.id)!;
  expect(a.props.level.keys.length).toBeGreaterThan(4);
  expect(Math.min(...a.props.level.keys.map((t) => t.v))).toBeLessThan(-5);
  await p.locator('[data-edit-tool=Blade]').click();
  await video(p).click({ position: { x: Math.round(10.4 * scale), y: 40 }, modifiers: ['Alt'] });
  await expect(park(p)).toHaveCount(4);
  await expect(ui(p, 'Trim in')).toHaveValue('35');
  await ui(p, 'Delete selected clip').click();
  await expect(park(p)).toHaveCount(2);
  await p.keyboard.press('Control+z');
  await expect(park(p)).toHaveCount(4);
  await p.locator('[data-edit-tool=Move]').click();
  await video(p).last().click();
  await ui(p, 'Unlink picture and sound').click();
  await ui(p, 'Link picture and sound').click();
  await ui(p, 'Select linked sound').click();
  await ui(p, 'Select linked picture').click();
  await ui(p, 'Unlink picture and sound').click();
  await ui(p, 'Delete selected clip').click();
  await expect(park(p)).toHaveCount(3);
  await p.keyboard.press('1');
  await expect(p.locator('#layer-list [data-act=select-layer]').filter({ hasText: 'park.webm' })).toHaveCount(
    3
  );
});

test('Media: combined layer plays consecutive visible frames, splits its sound and saves without external URLs', async ({
  page: p,
}) => {
  await p.locator('#column-head [data-act=add-menu]').click();
  await p.locator('#popover [data-act=new-layer][data-v=video]').click();
  const form = p.locator('#modal');
  await form.locator('[type=file]').setInputFiles(path('park.webm'));
  await pickRadio(form.locator('[name=mode]'), 'Combined');
  await form.locator('[name=frame]').fill('0');
  await form.locator('[type=submit]').click();
  await room(p);
  await expect(park(p)).toHaveCount(1);
  await expect(video(p).locator('canvas')).toHaveCount(2);
  await expect.poll(async () => (await px(p))[1]).toBeGreaterThan(180);
  const watch = p.evaluate(
    () =>
      new Promise<{ clock: string; green: number; x: number }[]>((resolve) => {
        const timeline = document.querySelector('#timecode')!,
          el = document.querySelector<HTMLCanvasElement>('#preview')!;
        const list: { clock: string; green: number; x: number }[] = [];
        const sample = () => {
          const clock = timeline.textContent!;
          if (list.at(-1)?.clock !== clock) {
            const d = el.getContext('2d')!.getImageData(0, 0.5 * el.height, el.width, 1).data;
            let green = 0,
              x = -1;
            for (let i = Math.floor(0.15 * el.width); i < 0.85 * el.width; i++) {
              if (d[i * 4] < 60 && d[i * 4 + 1] > 180) green++;
              if (x === -1 && d[i * 4] > 205 && d[i * 4 + 1] > 80 && d[i * 4 + 1] < 180 && d[i * 4 + 2] < 100)
                x = i;
            }
            list.push({ clock, green, x });
          }
          if (list.length >= 22 || Number(clock.split(':')[2]) >= 1) resolve(list);
          else requestAnimationFrame(sample);
        };
        sample();
      })
  );
  await p.keyboard.press('Space');
  const rows = await watch;
  await p.keyboard.press('Space');
  expect(rows.length).toBeGreaterThan(4);
  expect(Math.min(...rows.map((o) => o.green))).toBeGreaterThan(180);
  expect(new Set(rows.map((r) => r.x).filter((x) => x >= 0)).size).toBeGreaterThan(2);
  await ui(p, 'Detach audio').click();
  await expect(park(p)).toHaveCount(2);
  await expect(video(p).locator('canvas')).toHaveCount(1);
  const { file, content } = await downloadProject(p);
  const m = file.project.media.find((m) => m.type === 'video')!;
  expect(file.files[m.id]).toMatch(/^data:video\/webm;base64,/);
  expect(content.includes('blob:')).toBe(false);
  await reopen(p, content);
  await room(p);
  await expect(park(p)).toHaveCount(2);
  await expect.poll(async () => (await px(p, 0.165, 0.15))[1]).toBeGreaterThan(175);
});

test('Media: reference, asset drop, video replacement, picture-only and isolated sound export', async ({
  page: p,
}) => {
  await room(p);
  await ui(p, 'Mute track Night drive').click();
  const base = await sceneFile(p, 'png');
  await place(p, 'Linked rows', 48, { ref: true });
  await expect.poll(async () => (await px(p))[1]).toBeGreaterThan(185);
  expect((await sceneFile(p, 'png')).equals(base)).toBe(true);
  expect(rms(await sceneFile(p, 'wav'), 0, 48)).toBe(0);
  await ui(p, 'Reference only · not in export').click();
  expect((await sceneFile(p, 'png')).equals(base)).toBe(false);
  expect(rms(await sceneFile(p, 'wav'), 0, 48)).toBeGreaterThan(0.03);
  await ui(p, 'Replace video').click();
  const modal = p.locator('#modal');
  await modal.locator('[type=file]').setInputFiles(path('lake.webm'));
  await expect(comboboxOf(modal.locator('[name=asset]'))).toHaveText('lake.webm');
  await modal.locator('[type=submit]').click();
  const { file } = await downloadProject(p);
  const id = file.project.media.find((m) => m.name === 'lake.webm')!.id;
  expect(
    file.project.scenes.main.layers
      .filter((l) => l.src === id)
      .map((l) => l.type)
      .sort()
  ).toEqual(['audio', 'video']);
  await expect.poll(async () => (await px(p))[2]).toBeGreaterThan(150);
  const asset = p.locator('#assets [data-act=asset]').filter({ hasText: 'park.webm' });
  const lane = p.locator('[data-lane][data-kind=video]');
  await asset.dragTo(lane, { targetPosition: { x: Math.round(7.4 * (await step(p))), y: 40 } });
  await expect(modal.locator('[name=frame]')).toHaveValue('7');
  await pickRadio(modal.locator('[name=mode]'), '"Picture only"');
  await modal.locator('[name=end]').fill('31');
  await modal.locator('[type=submit]').click();
  await expect(video(p)).toHaveCount(2);
  expect(rms(await sceneFile(p, 'wav'), 0, 8)).toBe(0);
  await asset.dblclick();
  await pickRadio(modal.locator('[name=mode]'), '"Sound only"');
  await modal.locator('[name=frame]').fill('8');
  await modal.locator('[type=submit]').click();
  await expect(video(p)).toHaveCount(2);
  expect(rms(await sceneFile(p, 'wav'), 0, 8)).toBeGreaterThan(0.03);
});

test('Media: overlap, independent picture and sound durations, fixed cut and reopened transition', async ({
  page: p,
}) => {
  await room(p);
  await place(p, 'Linked rows', 0, { end: 36 });
  await place(p, 'Linked rows', 36, { append: true, file: 'lake.webm', end: 36 });
  await expect(video(p)).toHaveCount(2);
  await changeNumber(ui(p, 'Start'), 24);
  expect(await comboValue(ui(p, 'Transition placement'))).toBe('Overlap');
  await ui(p, 'Picture frames').fill('8');
  await ui(p, 'Audio frames').fill('10');
  await pickOption(ui(p, 'Transition placement'), 'Handles');
  await expect(ui(p, 'Trim in')).toHaveValue('30');
  const { file, content } = await downloadProject(p),
    layers = file.project.scenes.main.layers.filter((l) => l.reel);
  const cut = layers.find((l) => l.reel?.cut)!.reel!.cut!;
  expect(cut).toMatchObject({ via: 'Handles', picture: 8, sound: 10 });
  expect(layers.map((l) => [l.in, l.out].join('-')).sort()).toEqual(['0-30', '0-30', '30-60', '30-60']);
  await go(p, 30);
  const mixed = await sceneFile(p, 'png');
  await pickOption(ui(p, 'Picture transition'), 'Dip to black');
  await expect.poll(async () => (await px(p)).slice(0, 3)).toEqual([0, 0, 0]);
  expect((await sceneFile(p, 'png')).equals(mixed)).toBe(false);
  await reopen(p, content);
  await go(p, 30);
  expect((await sceneFile(p, 'png')).equals(mixed)).toBe(true);
  await room(p);
  await video(p).last().click();
  await pickOption(ui(p, 'Transition placement'), 'Overlap');
  await expect(ui(p, 'Trim in')).toHaveValue('25');
  await expect(ui(p, 'Picture frames')).toHaveValue('8');
  await expect(ui(p, 'Audio frames')).toHaveValue('10');
});

test('Media: chroma key, grading, bypass, connected and copied branches survive project round trip', async ({
  page: p,
}) => {
  await room(p);
  await place(p, 'Combined');
  await room(p, 'Effects');
  await ui(p, 'Picture effects').click();
  const raw = await sceneFile(p, 'png');
  await p.locator('#reel [data-add-fx=avKey]').click();
  await expect.poll(async () => (await px(p))[0]).toBeGreaterThan(150);
  const keyed = await sceneFile(p, 'png');
  expect(keyed.equals(raw)).toBe(false);
  const foreground = await px(p, 0.224, 0.52);
  await p.locator('#reel [data-add-fx=avGrade]').click();
  await expect.poll(() => px(p, 0.224, 0.52)).not.toEqual(foreground);
  const graded = await sceneFile(p, 'png');
  expect(graded.equals(keyed)).toBe(false);
  await ui(p, 'Bypass Color grade').click();
  expect((await sceneFile(p, 'png')).equals(keyed)).toBe(true);
  await ui(p, 'Bypass Color grade').click();
  await ui(p, 'Link to nodes').click();
  await expect(p.locator('[data-live=false]')).toHaveCount(1);
  await ui(p, 'Connect Image Output').click();
  await expect(p.locator('[data-live=true]')).toHaveCount(1);
  expect((await sceneFile(p, 'png')).equals(graded)).toBe(true);
  await ui(p, 'Copy as separate branch').click();
  await expect(p.locator('[data-branches="2"]')).toBeVisible();
  await ui(p, 'Exposure').fill('-1');
  const changed = await sceneFile(p, 'png');
  expect(changed.equals(graded)).toBe(false);
  await ui(p, 'Connect Image Output').click();
  expect((await sceneFile(p, 'png')).equals(graded)).toBe(true);
  await ui(p, 'Open effect graph').click();
  await expect(card(p, 'avGrade')).toBeVisible();
  await expect(p.locator('[data-node-kind=clipInput]')).toHaveCount(2);
  const { content, file } = await downloadProject(p);
  const g = file.project.scenes.main.layers.find((l) => l.nodeGraph)!.nodeGraph!;
  expect(g.nodes.filter((n) => n.clipFx)).toHaveLength(2);
  expect(g.links.filter((w) => g.nodes.some((n) => n.id === w.to && n.kind === 'imageOut'))).toHaveLength(1);
  await reopen(p, content);
  expect((await sceneFile(p, 'png')).equals(graded)).toBe(true);
});

test('Media: audio sends, metering, node routing, pan, mute and groups affect the exported mix', async ({
  page: p,
}) => {
  await room(p);
  await ui(p, 'Mute track Night drive').click();
  await place(p, 'Combined', 0, { end: 24 });
  const first = await sceneFile(p, 'wav');
  expect(rms(first)).toBeGreaterThan(0.04);
  expect(rms(first, 0, 25)).toBe(0);
  await room(p, 'Effects');
  await ui(p, 'Audio effects').click();
  await p.locator('#reel [data-add-fx=avDelay]').click();
  const echo = await sceneFile(p, 'wav');
  expect(rms(echo, 0, 25, 5)).toBeGreaterThan(0.003);
  await ui(p, 'Link to nodes').click();
  await ui(p, 'Connect Audio Output').click();
  expect((await sceneFile(p, 'wav')).equals(echo)).toBe(true);
  await room(p, 'Mixer');
  await ui(p, 'Inspect Video 01').click();
  await pickOption(ui(p, 'Route to group'), 'music');
  await ui(p, 'Fader Video 01').fill('-6');
  await ui(p, 'Pan Video 01').fill('100');
  await ui(p, 'Inspect Music').click();
  await pickOption(ui(p, 'Duck when active'), 'dialogue');
  await p.keyboard.press('Space');
  await expect
    .poll(async () => Number(await ui(p, 'Stereo meter Music').getAttribute('data-peak')))
    .toBeGreaterThan(-45);
  await p.keyboard.press('Space');
  const right = await sceneFile(p, 'wav');
  expect(rms(right)).toBe(0);
  expect(rms(right, 1) / rms(echo, 1)).toBeCloseTo(10 ** (-6 / 20), 3);
  await ui(p, 'Mute Music').click();
  expect(rms(await sceneFile(p, 'wav'), 1)).toBe(0);
  await ui(p, 'Mute Music').click();
  await ui(p, 'Room').fill('35');
  await pickOption(ui(p, 'Add audio effect'), 'avCompressor');
  const mixed = await sceneFile(p, 'wav');
  expect(mixed.equals(right)).toBe(false);
  const { file, content } = await downloadProject(p);
  expect(file.project.scenes.main.mix?.find((row) => row.id === 'music')).toMatchObject({
    duck: { source: 'dialogue' },
    sends: { room: 0.35 },
    rack: [{ kind: 'avCompressor' }],
  });
  await reopen(p, content);
  expect((await sceneFile(p, 'wav')).equals(mixed)).toBe(true);
});

test('Media: sound search, preview, custom offline SFX recipe, scene placement and import', async ({
  page: p,
}) => {
  await room(p);
  await p.locator('[data-asset-tab="audio"]').click();
  await expect(p.locator('[data-sound-group="Studio"] [draggable=true]')).toHaveCount(18);
  await ui(p, 'Search assets').fill('sweep');
  await ui(p, 'Preview Power down').click();
  await ui(p, 'Edit sound Power down').click();
  await ui(p, 'Pitch').fill('-5');
  await ui(p, 'Duration').fill('0.75');
  await ui(p, 'Sound label').fill('Exit sweep');
  await ui(p, 'Sound label').blur();
  await ui(p, 'Sound tags').fill('panel close');
  await ui(p, 'Sound tags').blur();
  await ui(p, 'Save sound variation').click();
  await ui(p, 'Search assets').fill('panel close');
  await expect(ui(p, 'Exit sweep')).toBeVisible();
  await ui(p, 'Add sound at playhead').click();
  await expect(p.locator('#reel')).toHaveAttribute('data-view', 'Cut');
  await expect(ui(p, 'Trim out')).toHaveValue('66');
  const { file, content } = await downloadProject(p);
  const id = file.project.media.find((m) => m.name === 'Exit sweep')!.id;
  expect(file.files[id]).toMatch(/^data:audio\/wav;base64,/);
  expect(file.project.media.find((m) => m.id === id)?.tone).toMatchObject({ pitch: -5, seconds: 0.75 });
  const generated = await sceneFile(p, 'wav');
  await reopen(p, content);
  expect((await sceneFile(p, 'wav')).equals(generated)).toBe(true);
  await room(p);
  await p.locator('[data-asset-tab="audio"]').click();
  await ui(p, 'Search assets').fill('panel close');
  await ui(p, 'Edit sound Exit sweep').click();
  await expect(ui(p, 'Pitch')).toHaveValue('-5');
  await ui(p, 'Import audio files').setInputFiles(path('voice.wav'));
  await expect(ui(p, 'voice.wav')).toBeVisible();
  await ui(p, 'Add sound at playhead').click();
  await expect(ui(p, 'Trim out')).toHaveValue('144');
});

test('Media: detect a pulse, stamp taps while playing, apply a bass driver, bake exact values and undo', async ({
  page: p,
}) => {
  await room(p, 'Sync');
  await ui(p, 'Detect beats').click();
  const beats = await p.locator('[data-cue]').count();
  expect(beats).toBeGreaterThan(8);
  await expect(p.locator('#reel')).toContainText('120 BPM');
  await ui(p, 'Cue label').fill('Entrance');
  await ui(p, 'Cue label').blur();
  await ui(p, 'Place manual cue').click();
  await expect(p.locator('[data-cue]').filter({ hasText: 'Entrance' })).toHaveCount(1);
  await pickOption(ui(p, 'Response band'), 'Bass');
  await ui(p, 'Live response').click();
  await p.keyboard.press('Space');
  await expect(p.locator('#timecode')).not.toHaveText('00:00:02:00');
  await p.keyboard.press('t');
  const first = await p.locator('#timecode').textContent();
  await expect(p.locator('#timecode')).not.toHaveText(first!);
  await p.keyboard.press('t');
  await p.keyboard.press('Space');
  await expect(p.locator('[data-cue]')).toHaveCount(beats + 3);
  await ui(p, 'Detect beats').click();
  await expect(p.locator('[data-cue]')).toHaveCount(beats + 3);
  const live = await sceneFile(p, 'png');
  await ui(p, 'Bake editable keys').click();
  const sc = await project(p);
  const rider = sc.layers.find((l) => l.id === 'r')!;
  expect(rider.reel?.react).toMatchObject({ band: 'Bass', key: 'opacity', off: true });
  expect(rider.props.opacity.keys.length).toBe(144);
  expect(new Set(rider.props.opacity.keys.map((k) => k.v)).size).toBeGreaterThan(20);
  expect((await sceneFile(p, 'png')).equals(live)).toBe(true);
  await p.keyboard.press('Control+z');
  expect((await project(p)).layers.find((l) => l.id === 'r')?.reel?.react?.off).not.toBe(true);
  await ui(p, 'Clear sync cues').click();
  await expect(p.locator('[data-cue]')).toHaveCount(0);
  await p.keyboard.press('4');
  await expect(p.locator('[data-marker]')).toHaveCount(3);
});

test('Media: large local footage saves by reference, reopens offline, then relinks the pair', async ({
  page: p,
}) => {
  // Use a real user-picked file: injecting this twice as a base64 Buffer
  // through Chromium's debugging protocol can exhaust a small renderer.
  const film = test.info().outputPath('rush.webm');
  const fileSize = (await stat(path('park.webm'))).size + 12 * 1024 * 1024;
  await copyFile(path('park.webm'), film);
  await truncate(film, fileSize);
  await room(p);
  await ui(p, 'Add video').click();
  const form = p.locator('#modal');
  await form.locator('[type=file]').setInputFiles(film);
  await expect(form).toContainText('Linked · relink on open');
  await pickRadio(form.locator('[name=mode]'), '"Linked rows"');
  await form.locator('[type=submit]').click();
  await expect(p.locator('[data-clip-id]').filter({ hasText: 'rush.webm' })).toHaveCount(2);
  const { content, file } = await downloadProject(p);
  const original = file.project.media.find((m) => m.name === 'rush.webm')!;
  expect(original.linked).toEqual({ bytes: fileSize, mime: 'video/webm' });
  expect(file.files[original.id]).toBeUndefined();
  expect(content.length).toBeLessThan(400000);
  await reopen(p, content, true);
  await form.locator('[type=file]').setInputFiles(path('voice.wav'));
  await expect(form).toContainText('rush.webm');
  await form.locator('[type=file]').setInputFiles(film);
  await expect(form).toBeHidden();
  await room(p);
  await expect.poll(async () => (await px(p))[1]).toBeGreaterThan(180);
  const reopened = (await downloadProject(p)).file;
  const copy = reopened.project.media.find((m) => m.name === 'rush.webm')!;
  expect(
    reopened.project.scenes.main.layers
      .filter((l) => l.src === copy.id)
      .map((l) => l.type)
      .sort()
  ).toEqual(['audio', 'video']);
  expect(reopened.files[copy.id]).toBeUndefined();
});

test('Desktop Video & Audio keeps its room tabs, pane tabs and full editing toolbar', async ({ page: p }) => {
  await room(p);
  await expect(p.locator('#tabs [data-timeline-view-select]')).toBeHidden();
  await expect(p.locator('#tabs [data-v=edit]')).toBeVisible();
  const roomButtons = p.getByRole('navigation', { name: 'Edit workspace' }).locator('[data-room]');
  await expect(roomButtons).toHaveCount(5);
  await expect(roomButtons.first()).toBeVisible();
  await expect(p.locator('#modebar [data-edit-room-tabs]')).toHaveCount(0);
  await expect(p.locator('#modebar [data-cut-timeline-options]')).toHaveCount(0);
  await expect(p.locator('#timeline #modebar [data-timeline-options]')).toBeHidden();

  const timelinePane = p.locator('#reel [data-pane=timeline]');
  await expect(timelinePane).toBeVisible();
  await expect(timelinePane.getByRole('group', { name: 'Panel tabs' })).toBeVisible();
  await expect(timelinePane.locator('[data-cut-timeline-header]')).toHaveCount(0);
  await expect(timelinePane.locator('[data-timeline-dropdown]')).toHaveCount(0);
  await expect(timelinePane.locator('[data-quick-action]')).toHaveCount(0);
  await expect(timelinePane.getByRole('button', { name: 'Add video' })).toBeVisible();
  await expect(timelinePane.getByRole('button', { name: 'Add audio file' })).toBeVisible();
  for (const tool of ['Move', 'Blade', 'Volume', 'Range'])
    await expect(timelinePane.locator(`[data-edit-tool=${tool}]`)).toBeVisible();
  await expect(timelinePane.getByRole('button', { name: 'Jump to previous edit or cue' })).toBeVisible();
  await expect(p.locator('#transport [data-act=play]')).toBeVisible();

  const before = (await timelinePane.boundingBox())!.height;
  await drag(p, p.locator('#reel [data-split=lower]'), 0, -52);
  expect((await timelinePane.boundingBox())!.height).toBeGreaterThan(before + 40);
});

test('Media: narrow timeline exposes every editing room, picture and audio controls, and timeline toggle', async ({
  page: p,
}) => {
  await room(p);
  await place(p, 'Combined');
  await p.setViewportSize({ width: 355, height: 783 });
  for (const tab of ['Mixer', 'Sync', 'Record', 'Effects']) await room(p, tab);
  await ui(p, 'Audio effects').click();
  await pickOption(ui(p, 'Add audio effect'), 'avGate');
  await expect(p.locator('#reel [data-insert=avGate]')).toBeVisible();
  await ui(p, 'Picture effects').click();
  await pickOption(ui(p, 'Add picture effect'), 'avTint');
  await expect(p.locator('#reel [data-insert=avTint]')).toBeVisible();
  await p.locator('[data-act=toggle-timeline]').first().click();
  await expect(p.locator('#reel')).toBeHidden();
  await p.locator('[data-act=toggle-timeline]').first().click();
  await expect(p.locator('#reel')).toHaveAttribute('data-view', 'Effects');
  await room(p);
  await ui(p, 'Show clip settings').click();
  await expect(ui(p, 'Trim out')).toBeVisible();
  expect(await p.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(355);
});

test('Media: a denied microphone leaves the project unchanged and offers a recovery path', async ({
  page: p,
}) => {
  await room(p, 'Record');
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia() {
          return Promise.reject(new DOMException('Denied', 'NotAllowedError'));
        },
      },
    })
  );
  await ui(p, 'Start recording').click();
  await expect(p.locator('#reel [role=alert]')).toContainText('blocked');
  await expect(ui(p, 'Start recording')).toBeEnabled();
  expect((await project(p)).layers.filter((l) => l.reel?.takes)).toHaveLength(0);
});

test.use({
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--use-file-for-fake-audio-capture=' + path('voice.wav'),
    ],
  },
});
test('Media: cancel, punch to picture, audition alternate takes and export the chosen file', async ({
  page: p,
}) => {
  await room(p);
  await ui(p, 'Mute track Night drive').click();
  await room(p, 'Record');
  await ui(p, 'Start recording').click();
  await expect(p.locator('#reel [data-state="Count in"]')).toBeVisible();
  await p.keyboard.press('Escape');
  await expect(p.locator('#reel [data-take]')).toHaveCount(0);
  await pickOption(ui(p, 'Record mode'), 'Punch range');
  await changeNumber(ui(p, 'First frame'), 12);
  await changeNumber(ui(p, 'Last frame'), 35);
  await changeNumber(ui(p, 'Lead-in'), 4);
  await pickOption(ui(p, 'Count-in'), '0');
  await ui(p, 'Start recording').click();
  await expect(p.locator('[data-take="1"]')).toBeVisible();
  await ui(p, 'Add alternate take').click();
  await expect(p.locator('[data-take="2"]')).toHaveAttribute('data-chosen', 'true');
  await ui(p, 'Audition take 1').click();
  await ui(p, 'Choose take 1').click();
  await expect(p.locator('[data-take="1"]')).toHaveAttribute('data-chosen', 'true');
  const { content, file } = await downloadProject(p);
  const stack = file.project.scenes.main.layers.filter((l) => l.reel?.takes);
  expect(stack).toHaveLength(1);
  const l = stack[0];
  expect([l.in, l.out]).toEqual([12, 36]);
  expect(l.src).toBe(l.reel!.takes![0]);
  for (const id of l.reel!.takes!) {
    const wav = Buffer.from(file.files[id].split(',')[1], 'base64');
    expect(wav.readUInt32LE(24) * 2 + 44).toBe(wav.length);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.subarray(44).some((v) => v > 4)).toBe(true);
  }
  const original = await sceneFile(p, 'wav');
  await reopen(p, content);
  await room(p, 'Record');
  await expect(p.locator('[data-take="1"]')).toHaveAttribute('data-chosen', 'true');
  const mix = await sceneFile(p, 'wav');
  expect(mix.equals(original)).toBe(true);
  expect(rms(mix, 0, 0, 12)).toBe(0);
  expect(rms(mix, 0, 12)).toBeGreaterThan(0.00005);
  expect(rms(mix, 0, 36)).toBe(0);
});

test('Media: frame stepping and backward scrubs hit each picture at 24 fps in a millisecond WebM', async ({
  page: p,
}) => {
  // Measure the source rather than the starter scene's animated zoom.
  await p.locator('#layer-list [aria-label="Hide Camera 01"]').click();
  await room(p);
  await place(p, 'Picture only');
  // Source-space X coordinates of the left edge of the orange rectangle in park.webm.
  const edge = () =>
    p.locator('#preview').evaluate((el: HTMLCanvasElement) => {
      const scale = el.height / 180,
        left = (el.width - 320 * scale) / 2;
      const d = el.getContext('2d')!.getImageData(0, el.height / 2, el.width, 1).data;
      for (let x = Math.ceil(left + 3 * scale); x < el.width - left; x++) {
        const i = 4 * x;
        if (d[i] > 205 && d[i + 1] > 80 && d[i + 1] < 180 && d[i + 2] < 100) return (x - left) / scale;
      }
      return -100;
    });
  const expected = [16, 20, 24, 30, 34, 38, 44];
  for (const f of [0, 1, 2, 3, 4, 5, 6, 2, 1, 0]) {
    await go(p, f);
    await expect.poll(async () => Math.abs((await edge()) - expected[f])).toBeLessThan(1.2);
  }
});

test('Media: a custom WebM range contains both graded moving footage and the panned mix', async ({
  page: p,
}) => {
  // Measure the source rather than the starter scene's animated zoom.
  await p.locator('#layer-list [aria-label="Hide Camera 01"]').click();
  await room(p);
  await ui(p, 'Mute track Night drive').click();
  await place(p, 'Combined', 0, { end: 22 });
  await ui(p, 'Pan').fill('100');
  await room(p, 'Effects');
  await ui(p, 'Picture effects').click();
  await p.locator('#reel [data-add-fx=avGrade]').click();
  await ui(p, 'Exposure').fill('-1');
  await p.keyboard.press('Control+m');
  const form = p.locator('[data-export-panel]');
  await pickOption(form.locator('[name=format]'), 'webm');
  await pickOption(form.locator('[name=scale]'), '0.25');
  await pickOption(form.locator('[name=range]'), 'custom');
  await form.locator('[name=from]').fill('1');
  await form.locator('[name=to]').fill('18');
  const { buffer } = await saveFile(p, () => form.locator('[type=submit]').click());
  const movie = await p.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (s) => s.charCodeAt(0)),
      obj = URL.createObjectURL(new Blob([bytes], { type: 'video/webm' }));
    const a = new OfflineAudioContext(2, 1, 48000);
    const sound = await a.decodeAudioData(bytes.buffer);
    const rms = (c: number) =>
      Math.sqrt(sound.getChannelData(c).reduce((s, x) => s + x * x, 0) / sound.length);
    const v = document.createElement('video');
    v.preload = 'auto';
    v.muted = true;
    await new Promise<void>((resolve, reject) => {
      v.onloadeddata = () => resolve();
      v.onerror = () => reject('WebM does not decode');
      v.src = obj;
    });
    const tile = document.createElement('canvas');
    tile.width = v.videoWidth;
    tile.height = v.videoHeight;
    const ctx = tile.getContext('2d', { willReadFrequently: true })!;
    const pictures = [];
    for (let frame = 0; frame < 18; frame++) {
      const time = (frame + 0.5) / 24;
      await new Promise<void>((resolve) => {
        v.onseeked = () => resolve();
        v.currentTime = time;
      });
      ctx.drawImage(v, 0, 0);
      const y = ctx.getImageData(0, Math.floor(tile.height * 0.5), tile.width, 1).data;
      let total = 0,
        count = 0;
      for (let i = Math.floor(tile.width * 0.15); i < tile.width * 0.85; i++)
        if (y[i * 4] > 90 && y[i * 4 + 1] < 90 && y[i * 4 + 2] < 65) {
          total += i + 0.5;
          count++;
        }
      const x = count ? total / count : -1;
      pictures.push({ green: ctx.getImageData(tile.width * 0.165, tile.height * 0.15, 1, 1).data[1], x });
    }
    URL.revokeObjectURL(obj);
    return { left: rms(0), right: rms(1), length: sound.duration, w: tile.width, h: tile.height, pictures };
  }, buffer.toString('base64'));
  expect([movie.w, movie.h]).toEqual([480, 204]);
  expect(movie.length).toBeCloseTo(0.75, 1);
  expect(movie.right).toBeGreaterThan(0.035);
  expect(movie.left).toBeLessThan(movie.right * 0.05);
  for (const sample of movie.pictures) {
    expect(sample.green).toBeGreaterThan(65);
    expect(sample.green).toBeLessThan(145);
    expect(sample.x).toBeGreaterThan(0);
  }
  // Source frames 1–18, scaled to fit the 480 x 204 export. Allow for chroma
  // subsampling at the moving edges, but not for an adjacent frame. The
  // orange rectangle is 64 source pixels wide; compare its center, not a corner.
  const edges = [20, 24, 30, 34, 38, 44, 48, 52, 58, 62, 66, 72, 76, 80, 86, 90, 94, 100];
  const scale = movie.h / 180,
    left = (movie.w - scale * 320) / 2;
  movie.pictures.forEach(({ x }, i) =>
    expect(Math.abs(x - (left + scale * (edges[i] + 32)))).toBeLessThan(2.25)
  );
});

test('Media: searchable rooms, Cut shortcuts, zoom and master meters share the timeline', async ({
  page: p,
}) => {
  const open = async (label: string) => {
    await p.keyboard.press('Control+k');
    const query = p.locator('#hot-search');
    await query.fill(label);
    await query.press('Enter');
  };
  await open('Cut video audio');
  await expect(p.locator('#reel')).toHaveAttribute('data-view', 'Cut');
  const base = await step(p);
  for (const [key, tool] of [
    ['c', 'Blade'],
    ['r', 'Range'],
    ['v', 'Move'],
  ]) {
    await p.keyboard.press(key);
    await expect(p.locator(`[data-edit-tool=${tool}]`)).toHaveAttribute('aria-pressed', 'true');
  }
  await p.keyboard.press('=');
  await expect.poll(() => step(p)).toBeGreaterThan(base);
  await p.keyboard.press('Shift+z');
  await expect.poll(() => step(p)).toBeCloseTo(base, 1);
  await open('audio mixer');
  await ui(p, 'Mute Master').click();
  await p.keyboard.press('Space');
  await expect(p.locator('#timecode')).not.toHaveText('00:00:02:00');
  const peak = () =>
    p.locator('#peak-meter').evaluate((el: HTMLElement) => parseFloat(el.style.getPropertyValue('--a')));
  await expect.poll(peak).toBe(0);
  await ui(p, 'Mute Master').click();
  await expect.poll(peak).toBeGreaterThan(0);
  await p.keyboard.press('Space');
});
test('Media: untyped files decode and an unreadable embedded source survives saving in another browser', async ({
  page: p,
}) => {
  await room(p);
  await ui(p, 'Add video').click();
  const form = p.locator('#modal');
  await form.locator('[type=file]').setInputFiles({
    name: 'summer.WEBM',
    mimeType: 'application/octet-stream',
    buffer: await readFile(path('park.webm')),
  });
  await expect(comboboxOf(form.locator('[name=asset]'))).toHaveText('summer.WEBM');
  await pickRadio(form.locator('[name=mode]'), 'Combined');
  await form.locator('[type=submit]').click();
  const { file } = await downloadProject(p);
  const id = file.project.media.find((m) => m.name === 'summer.WEBM')!.id;
  const unsupported = 'data:video/webm;base64,AAAAAQIDBAUG';
  file.files[id] = unsupported;
  await reopen(p, Buffer.from(JSON.stringify(file)));
  const stored = await downloadProject(p);
  expect(stored.file.files[id]).toBe(unsupported);
  await p.keyboard.press('Control+m');
  await expect(p.locator('[data-export-panel] [role=alert]')).toContainText('offline');
  await p.getByRole('button', { name: 'Close export panel' }).click();
});
