import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvasState, downloadProject, drag, go, inspect, openStudio, pickOption, setChecked } from './studio';
import { submitNewProject } from './project-wizard';

openStudio();
const read = async (p: Page) => (await downloadProject(p)).file.project.scenes.main;
const footer = (p: Page) => p.locator('#timeline-footer [data-act=extend-time]');
const ok = (p: Page) => p.locator('#modal [type=submit]').click();
const count = (p: Page, n: number) => expect(footer(p)).toContainText(n === 1 ? '1 frame' : `${n} frames`);
const rider = (p: Page) => p.locator('#tracks [data-clip=r]');
const edge = (p: Page) => rider(p).locator('[data-trim=r]');
const undo = (p: Page) => p.keyboard.press('Control+z');
const scale = async (p: Page, n = 144) => (await p.locator('#workbar').boundingBox())!.width / n;
const center = async (el: Locator) => {
  const r = (await el.boundingBox())!;
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};

test('Duration: change seconds or frames, save shortened, reopen and reveal the original animation', async ({
  page: p,
}) => {
  const before = await read(p);
  await go(p, 143);
  const pixels = async () => (await canvasState(p.locator('#preview'))).hash;
  const end = await pixels();
  await p.locator('#modebar [data-act=scene-duration]').click();
  const frames = p.getByLabel('Total frames', { exact: true }),
    seconds = p.getByLabel('Seconds', { exact: true });
  await expect(frames).toHaveValue('144');
  await expect(seconds).toHaveValue('6');
  for (const input of ['0', '4.5', '36001']) {
    await frames.fill(input);
    await ok(p);
    await expect(frames).toBeVisible();
  }
  await seconds.fill('1.5');
  await expect(frames).toHaveValue('36');
  await ok(p);
  await count(p, 36);
  await expect(p.locator('#timecode')).toHaveText('00:00:01:11');
  await expect(p.locator('#endtime')).toHaveText('00:00:01:12');
  await expect(p.locator('#ruler [data-marker]')).toHaveCount(1);
  await expect(p.locator('#tracks [data-key="143"]')).toHaveCount(0);
  await expect(p.locator('.lane[data-l=s] [data-cel]')).toHaveCount(6);
  const { file, content } = await downloadProject(p);
  expect(file.project.scenes.main).toEqual({ ...before, n: 36, work: [0, 36] });
  await p
    .locator('#fileInput')
    .setInputFiles({ name: 'short.kinetic.json', mimeType: 'application/json', buffer: content });
  await expect(p.locator('#toast')).toContainText('Opened');
  await p.locator('#endtime').click();
  await frames.fill('144');
  await expect(seconds).toHaveValue('6');
  await ok(p);
  expect(await read(p)).toEqual(before);
  await p.keyboard.press('End');
  await expect.poll(pixels).toBe(end);
  await undo(p);
  await count(p, 36);
  await p.keyboard.press('Control+Shift+z');
  await count(p, 144);
});

test('Duration: drag the scene end in an empty composition, reverse and cancel without changing the work handles', async ({
  page: p,
}) => {
  await p.keyboard.press('Control+n');
  await submitNewProject(p);
  await expect(p.locator('#tracks .lane')).toHaveCount(0);
  const grip = p.locator('#scene-end');
  const px = await scale(p);
  await drag(p, grip, -48 * px, 0);
  expect(await read(p)).toMatchObject({ n: 96, work: [0, 96], layers: [] });
  await drag(p, grip, 2 * (await scale(p, 96)), 0);
  await count(p, 98);
  await undo(p);
  await count(p, 96);
  const { x, y } = await center(grip);
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x - 180, y, { steps: 3 });
  await expect(p.locator('#playline output')).toBeVisible();
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await count(p, 96);
  await undo(p);
  await count(p, 144);
  await grip.click();
  await p.getByLabel('Total frames').fill('36000');
  await ok(p);
  await count(p, 36000);
  await footer(p).click();
  await p.getByLabel('Total frames').fill('1');
  await ok(p);
  await count(p, 1);
  await p.keyboard.press('End');
  await expect(p.locator('#timecode')).toHaveText('00:00:00:00');
  await drag(p, grip, 12, 0);
  await count(p, 2);
});

test('Duration: extend a layer past a fitted end, play into new frames and trim without reducing the scene', async ({
  page: p,
}) => {
  const before = await read(p);
  const px = await scale(p);
  await drag(p, edge(p), 6 * px, 0);
  await count(p, 150);
  const now = await read(p);
  expect(now.work).toEqual([0, 150]);
  expect(now.layers).toEqual(before.layers.map((l) => (l.id === 'r' ? { ...l, out: 150 } : l)));
  await p.locator('#transport [data-act=loop]').click();
  await p.locator('#popover [data-v=once]').click();
  await go(p, 143);
  await p.locator('#transport [data-act=play]').click();
  await expect(p.locator('#timecode')).toHaveText('00:00:06:05');
  await expect(p.locator('#transport [data-act=play]')).toHaveAttribute('aria-label', /^Play/);
  await drag(p, edge(p), -12 * (await scale(p, 150)), 0);
  const trimmed = await read(p);
  expect([trimmed.n, trimmed.layers[1].out]).toEqual([150, 138]);
  await undo(p);
  expect(await read(p)).toEqual(now);
  await undo(p);
  expect(await read(p)).toEqual(before);
  await p.keyboard.press('Control+Shift+z');
  expect(await read(p)).toEqual(now);
});

test('Duration: holding at the right edge scrolls; a return drag and Escape discard provisional time', async ({
  page: p,
}) => {
  const px = await scale(p),
    { x, y } = await center(edge(p));
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + 6 * px, y, { steps: 3 });
  await count(p, 150);
  await p.mouse.move(x - 3 * px, y);
  await count(p, 144);
  await p.mouse.up();
  const result = await read(p);
  expect(result.layers[1].out).toBe(141);
  await undo(p);
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(p.viewportSize()!.width - 1, y, { steps: 3 });
  const scroll = () => p.locator('#lanes').evaluate((el) => el.scrollLeft);
  await expect.poll(scroll).toBeGreaterThan(100);
  await expect(p.locator('#playline output')).toContainText('frames');
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await count(p, 144);
  expect(await scroll()).toBe(0);
  await expect(p.locator('#appbuttons [data-act=undo]')).toBeDisabled();
  await p.locator('#timeline-footer [data-v=in]').click();
  await p.locator('#lanes').evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await drag(p, edge(p), 4 * (await scale(p)), 0);
  await count(p, 148);
  await expect(edge(p)).toBeInViewport();
});

test('Duration: typed Out and stretch change real export time, leaving other layers intact', async ({
  page: p,
}) => {
  const before = await read(p);
  await inspect(p, 'timing');
  const timing = p.locator('#controls [data-act=timing]');
  await timing.click();
  await p.getByLabel('Out (exclusive)').fill('240');
  await ok(p);
  const now = await read(p);
  expect([now.n, ...now.work, now.layers[1].out]).toEqual([240, 0, 240, 240]);
  expect(now.layers[1].props).toEqual(before.layers[1].props);
  expect(now.layers.filter((l) => l.id !== 'r')).toEqual(before.layers.filter((l) => l.id !== 'r'));
  await p.keyboard.press('Control+m');
  await pickOption(p.locator('[data-export-panel] [name=format]'), 'gif');
  await expect(p.locator('[data-export-info]')).toContainText('240 frames · 10.00 s');
  await expect(p.locator('[data-export-panel] [name=frame]')).toHaveAttribute('max', '239');
  await p.getByRole('button', { name: 'Close export panel' }).click();
  await undo(p);
  await count(p, 144);
  await timing.click();
  await p.locator('#modal [name=stretch]').fill('150');
  await ok(p);
  const stretched = await read(p);
  expect([stretched.n, stretched.layers[1].out]).toEqual([216, 216]);
  expect(stretched.layers[1].props.x.keys.at(-1)?.f).toBe(215);
  await undo(p);
  await p.keyboard.down('Shift');
  await drag(p, edge(p), 5 * (await scale(p)), 0);
  await p.keyboard.up('Shift');
  const shifted = await read(p);
  expect([shifted.n, shifted.layers[1].out, shifted.layers[1].props.x.keys.at(-1)?.f]).toEqual([
    149, 149, 148,
  ]);
});

test('Duration: moving by In preserves length, with an explicit Out override for trimming', async ({
  page: p,
}) => {
  await inspect(p, 'timing');
  const button = p.locator('#controls [data-act=timing]');
  await button.click();
  await p.locator('#modal [name=start]').fill('160');
  await expect(p.locator('#modal [name=end]')).toHaveValue('304');
  await ok(p);
  const moved = await read(p);
  expect(moved.n).toBe(304);
  expect(moved.layers[1]).toMatchObject({ in: 160, out: 304 });
  expect(moved.layers[1].props.x.keys.at(-1)?.f).toBe(303);
  await button.click();
  await p.locator('#modal [name=end]').fill('270');
  await p.locator('#modal [name=start]').fill('165');
  await ok(p);
  const trimmed = await read(p);
  expect(trimmed.n).toBe(304);
  expect(trimmed.layers[1]).toMatchObject({ in: 165, out: 270 });
});

test('Duration: moves keep the whole clip; custom playback ranges stay independent', async ({ page: p }) => {
  const px = await scale(p);
  await p.keyboard.press(']');
  await drag(p, rider(p), 24 * px, 0);
  const moved = await read(p);
  const l = moved.layers[1];
  expect([moved.n, ...moved.work, l.in, l.out]).toEqual([168, 0, 49, 24, 168]);
  expect(l.props.x.keys[0].f).toBe(24);
  expect(l.props.x.keys.at(-1)?.f).toBe(167);
  await p.keyboard.press('Alt+ArrowRight');
  await count(p, 169);
  await p.keyboard.press('Alt+ArrowLeft');
  await count(p, 169);
  await footer(p).click();
  await setChecked(p.locator('#modal [name=full]'), true);
  await ok(p);
  await p.keyboard.press('End');
  await expect(p.locator('#timecode')).toHaveText('00:00:07:00');
  expect((await read(p)).work).toEqual([0, 169]);
});

test('Duration: move, nudge, duplicate and type a key time past the last frame, including graph mode', async ({
  page: p,
}) => {
  const key = p.locator('.lane[data-l=r][data-p=x] [data-key="143"]');
  await drag(p, key, 5 * (await scale(p)), 0);
  const sc = await read(p);
  expect([sc.n, sc.layers[1].out, sc.layers[1].props.x.keys.at(-1)?.f]).toEqual([149, 149, 148]);
  await p.keyboard.press('Alt+ArrowRight');
  await count(p, 150);
  await p.keyboard.press('Control+d');
  await count(p, 151);
  for (let i = 0; i < 3; i++) await undo(p);
  await count(p, 144);
  await key.click({ button: 'right' });
  await p.locator('#popover [data-act=edit-key]').click();
  await p.locator('#modal [name=f]').fill('219');
  await ok(p);
  const edit = (await downloadProject(p)).file;
  expect([edit.frame, edit.project.scenes.main.n, edit.project.scenes.main.layers[1].out]).toEqual([
    219, 220, 220,
  ]);
  await undo(p);
  await p.keyboard.press('4');
  const dot = p.locator('#graph [data-props=x][data-key="143"]');
  await drag(p, dot, 5 * (await scale(p)), 0);
  await count(p, 149);
  await expect(p.locator('#graph [data-props=x][data-key="148"]')).toBeVisible();
});

test('Duration: a drawing lengthens by its tail, a moved hold, F5, duplication or an explicit exposure', async ({
  page: p,
}) => {
  const px = await scale(p);
  const cell = p.locator('.lane[data-l=s] [data-cel="138"]');
  await drag(p, cell.locator('[data-trim=cel]'), 6 * px, 0);
  let sc = await read(p);
  expect([sc.n, sc.layers[2].out, sc.layers[2].cels!.at(-1)!.f]).toEqual([150, 150, 138]);
  await undo(p);
  await drag(p, cell, 7 * px, 0);
  sc = await read(p);
  expect([sc.n, sc.layers[2].out, sc.layers[2].cels!.at(-1)!.f]).toEqual([151, 151, 145]);
  await undo(p);
  await cell.click();
  await p.keyboard.press('F5');
  await count(p, 145);
  await p.keyboard.press('Shift+F5');
  await count(p, 145);
  await p.keyboard.press('Control+d');
  await count(p, 150);
  await cell.click({ button: 'right' });
  await p.locator('#popover [data-act=expose]').click();
  await p.locator('#modal [name=hold]').fill('24');
  await ok(p);
  sc = await read(p);
  expect([sc.n, sc.layers[2].out, sc.layers[2].cels!.length, sc.layers[2].cels!.at(-1)!.f]).toEqual([
    168, 168, 25, 162,
  ]);
});

test('Duration: moving a range carries all held frames and new drawings get the default hold', async ({
  page: p,
}) => {
  await p.locator('#layer-list [data-act=select-layer][data-l=s]').click();
  await p.keyboard.press('Control+k');
  await p.locator('#hot-search').fill('Edit time');
  await p.keyboard.press('Enter');
  await pickOption(p.locator('#modal [name=op]'), 'move');
  await p.locator('#modal [name=a]').fill('138');
  await p.locator('#modal [name=b]').fill('143');
  await p.locator('#modal [name=at]').fill('152');
  await ok(p);
  const sc = await read(p);
  expect([sc.n, sc.layers[2].out, sc.layers[2].cels!.at(-1)!.f]).toEqual([158, 158, 152]);
  await undo(p);
  await p.keyboard.press('End');
  await p.keyboard.press('F7');
  const added = await read(p);
  expect([added.n, added.layers[2].out, added.layers[2].cels!.at(-1)!.f]).toEqual([145, 145, 143]);
  await undo(p);
  await count(p, 144);
});

function secondOfAudio() {
  const sr = 24000,
    bytes = sr * 2;
  const buf = Buffer.alloc(bytes + 44);
  buf.write('RIFF');
  buf.writeUInt32LE(36 + bytes, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(bytes, 40);
  return buf;
}

test('Duration: importing to Assets leaves the clock alone, placing the audio uses its entire duration', async ({
  page: p,
}) => {
  await go(p, 138);
  const buffer = secondOfAudio();
  await p.locator('#mediaInput').setInputFiles({ name: 'time.wav', mimeType: 'audio/wav', buffer });
  const item = p.locator('#assets [data-asset]').filter({ hasText: 'time.wav' });
  await expect(item).toBeVisible();
  await count(p, 144);
  await item.dblclick();
  const sc = await read(p);
  const l = sc.layers.find((l) => l.name === 'time.wav')!;
  expect([sc.n, ...sc.work, l.in, l.out, l.srcLength]).toEqual([162, 0, 162, 138, 162, 24]);
  expect(sc.layers.find((l) => l.id === 'a')!.out).toBe(144);
  await undo(p);
  await count(p, 144);
  await expect(item).toBeVisible();
});

test('Duration: a file dropped in the gutter and an import into an empty short scene include every sample', async ({
  page: p,
}) => {
  const buffer = secondOfAudio();
  const w = (await p.locator('#workbar').boundingBox())!;
  const x = w.x + Math.round((w.width * 148) / 144);
  await p
    .locator('.lane[data-l=r]')
    .first()
    .evaluate(
      (lane, { x, data }) => {
        const transfer = new DataTransfer();
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        transfer.items.add(new File([bytes], 'sound.wav', { type: 'audio/wav' }));
        lane.dispatchEvent(
          new DragEvent('drop', {
            bubbles: true,
            cancelable: true,
            dataTransfer: transfer,
            clientX: x,
            clientY: lane.getBoundingClientRect().top + 10,
          })
        );
      },
      { x, data: buffer.toString('base64') }
    );
  await count(p, 172);
  const sc = await read(p);
  expect(sc.layers.find((l) => l.name === 'sound.wav')).toMatchObject({ in: 148, out: 172, srcLength: 24 });
  await undo(p);
  await count(p, 144);
  await p.keyboard.press('Control+n');
  await submitNewProject(p, { frames: 5 });
  await p.locator('#mediaInput').setInputFiles({ name: 'one.wav', mimeType: 'audio/wav', buffer });
  await count(p, 24);
  const blank = await read(p);
  expect(blank.work).toEqual([0, 24]);
  expect(blank.layers).toHaveLength(1);
  expect(blank.layers[0]).toMatchObject({ in: 0, out: 24 });
});

test.describe('Duration on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('touch-drag past the end and set a shorter duration from a narrow footer', async ({ page: p }) => {
    const cdp = await p.context().newCDPSession(p);
    const { x, y } = await center(edge(p));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 20, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const sc = await read(p);
    expect(sc.n).toBeGreaterThan(144);
    expect(sc.layers[1].out).toBe(sc.n);
    await p.setViewportSize({ width: 320, height: 640 });
    await expect(footer(p)).toBeInViewport();
    await footer(p).tap();
    await p.getByLabel('Seconds', { exact: true }).fill('2.5');
    await expect(p.locator('#modal [type=submit]')).toBeInViewport();
    await p.locator('#modal [type=submit]').tap();
    await count(p, 60);
    await expect(p.locator('#scene-end')).toBeInViewport();
  });
});
