import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { addNode, card, connectSockets, downloadProject, inspect, newGraph, openStudio } from './studio';

openStudio();
test.setTimeout(55000);

interface Block {
  start: number;
  l: number;
  r: number;
  duration: number;
  crossings: number;
}
interface Probe {
  context?: BaseAudioContext;
  blocks: Block[];
  stops: number;
  volume?: GainNode;
}
declare global {
  interface Window {
    kineticProbe: Probe;
  }
}

// Observe the public Web Audio boundary rather than store fields or meter DOM.
// Run normal Web Audio too. Ignore future buffers until the device clock has
// reached their scheduled time, and detect any transport teardown mid-edit.
async function observe(p: Page) {
  await p.evaluate(() => {
    const log: Probe = (window.kineticProbe = { blocks: [], stops: 0 });
    const proto = AudioBufferSourceNode.prototype,
      start = proto.start,
      stop = proto.stop;
    // A previous tap on the filmstrip may have queued a one-shot scrub cue.
    const started = new WeakSet<AudioBufferSourceNode>();
    const gain = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () {
      const g = gain.call(this);
      log.volume = g;
      return g;
    };
    proto.start = function (...args) {
      const b = this.buffer;
      if (b?.sampleRate === 32000 && b.numberOfChannels === 2) {
        started.add(this);
        log.context = this.context;
        const rms = (i: number) => Math.sqrt(b.getChannelData(i).reduce((a, x) => a + x * x, 0) / b.length);
        const a = b.getChannelData(0);
        const crossings = a.reduce((n, x, i) => n + Number(i > 0 && a[i - 1] < 0 && x >= 0), 0);
        log.blocks.push({ crossings, l: rms(0), r: rms(1), start: args[0] ?? 0, duration: b.duration });
      }
      return start.apply(this, args);
    };
    proto.stop = function (...args) {
      if (started.has(this)) log.stops++;
      return stop.apply(this, args);
    };
  });
}
const heard = (p: Page) =>
  p.evaluate(() => {
    const log = window.kineticProbe;
    return log.blocks.findLast((b) => b.start <= (log.context?.currentTime ?? 0)) ?? { l: -1, r: -1 };
  });
async function moving(p: Page) {
  const stamp = p.locator('#timecode');
  await expect(stamp).not.toHaveText((await stamp.textContent())!);
  const stats = await p.evaluate(() => {
    const { blocks, stops } = window.kineticProbe;
    return { n: blocks.length, stops, max: Math.max(...blocks.map((b) => b.duration)) };
  });
  expect(stats.n).toBeGreaterThan(2);
  expect(stats.max).toBeLessThanOrEqual(0.05);
  expect(stats.stops).toBe(0);
}
async function hold(p: Page, el: Locator, dx: number, dy = 0) {
  await el.scrollIntoViewIfNeeded();
  const r = (await el.boundingBox())!,
    x = r.x + r.width / 2,
    y = r.y + r.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + dx, y + dy, { steps: 7 });
}
const ui = (p: Page, label: string) => p.locator(`#reel [aria-label="${label}"]`);
async function room(p: Page, tab: string) {
  if (!(await p.locator('#reel').isVisible())) await p.locator('#tabs [data-v=edit]').click();
  await p.locator(`[data-room=${tab}]`).click();
  await expect(p.locator('#reel')).toHaveAttribute('data-view', tab);
}
async function tone(p: Page) {
  await room(p, 'Cut');
  await ui(p, 'Mute track Night drive').click();
  await p.locator('#tabs [data-v=timeline]').click();
  await newGraph(p);
  await addNode(p, 'Tone Generator', 'tone');
  await addNode(p, 'Audio Output', 'audioOut');
}

test('Live: inspector drag and typed pan reach the speakers before release; Escape and undo keep the clock', async ({
  page: p,
}) => {
  await p.locator('#layer-list [data-act=select-layer][data-l=a]').click();
  await inspect(p, 'sound');
  await observe(p);
  await p.keyboard.press('Space');
  await expect.poll(async () => (await heard(p)).r).toBeGreaterThan(0.02);
  const level = p.locator('#controls [data-num=level]');
  await hold(p, p.locator('#controls [data-range=level]'), -90);
  await expect(level).toHaveValue('-60');
  await expect.poll(async () => (await heard(p)).l).toBeLessThan(0.001);
  await moving(p);
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await expect(level).toHaveValue('0');
  await expect.poll(async () => (await heard(p)).l).toBeGreaterThan(0.02);
  const pan = p.locator('#controls [data-num=pan]');
  await pan.fill('-100');
  await expect.poll(async () => (await heard(p)).r).toBe(0);
  await moving(p);
  await expect(pan).toBeFocused();
  await pan.fill('-80');
  await pan.fill('-100');
  await pan.press('Enter');
  await p.keyboard.press('Control+z');
  await expect(pan).toHaveValue('0');
  await expect.poll(async () => (await heard(p)).r).toBeGreaterThan(0.02);
  await expect(p.locator('#appbuttons [data-act=undo]')).toBeDisabled();
  await moving(p);
});

test('Live: connecting a silent graph, typing a tone level and scrubbing a socket update actual PCM mid-run', async ({
  page: p,
}) => {
  await tone(p);
  await observe(p);
  await p.keyboard.press('Space');
  await expect.poll(async () => (await heard(p)).l).toBe(0);
  await connectSockets(p, 'tone', 'audio', 'audioOut', 'audio');
  const gain = card(p, 'tone').locator('[data-setting=gain]');
  await expect.poll(async () => (await heard(p)).l).toBeCloseTo(0.0446, 2);
  await gain.fill('0');
  await expect.poll(async () => (await heard(p)).r).toBeGreaterThan(0.65);
  await moving(p);
  await expect(gain).toBeFocused();
  await gain.fill('-60');
  await expect.poll(async () => (await heard(p)).l).toBeLessThan(0.001);
  await gain.press('Escape');
  await expect(gain).toHaveValue('-24');
  await hold(p, gain.locator('..').locator('span'), 17);
  await expect.poll(async () => (await heard(p)).l).toBeGreaterThan(0.2);
  await moving(p);
  await p.mouse.up();
  await p.keyboard.press('Control+z');
  await expect(gain).toHaveValue('-24');
  await expect.poll(async () => (await heard(p)).r).toBeCloseTo(0.0446, 2);
  await moving(p);
});

test('Live: master fader, insert dial, live waveform, bypass and undo share one playing stream', async ({
  page: p,
}) => {
  await tone(p);
  await connectSockets(p, 'tone', 'audio', 'audioOut', 'audio');
  await room(p, 'Mixer');
  await ui(p, 'Inspect Master').click();
  await observe(p);
  await p.keyboard.press('Space');
  await expect.poll(async () => (await heard(p)).l).toBeCloseTo(0.0446, 2);
  await hold(p, ui(p, 'Fader Master'), 0, 125);
  await expect.poll(async () => (await heard(p)).l).toBeLessThan(0.0003);
  await moving(p);
  await p.mouse.up();
  await p.keyboard.press('Control+z');
  await expect.poll(async () => (await heard(p)).r).toBeCloseTo(0.0446, 2);
  await ui(p, 'Add effect to slot 2').click();
  await p.locator('[data-add-insert=avRing]').click();
  const face = p.locator('[data-plugin=avRing]');
  await expect(face.locator('[data-live-audio=input]')).toBeVisible();
  await expect.poll(async () => (await heard(p)).l).toBeLessThan(0.035);
  await hold(p, face.getByRole('slider', { name: 'Mix', exact: true }), -148);
  await expect.poll(async () => (await heard(p)).r).toBeCloseTo(0.0446, 2);
  await moving(p);
  await p.mouse.up();
  await p.keyboard.press('Control+z');
  await expect.poll(async () => (await heard(p)).r).toBeLessThan(0.035);
  await face.getByRole('button', { name: 'Close processor' }).click();
  await ui(p, 'Bypass slot 2').click();
  await expect.poll(async () => (await heard(p)).r).toBeCloseTo(0.0446, 2);
  await moving(p);
});

test('Live: decoded video and linked node exposure alter the monitor pixels before pointer-up or Enter', async ({
  page: p,
}) => {
  await room(p, 'Cut');
  await ui(p, 'Add video').click();
  const form = p.locator('#modal');
  await form
    .locator('[type=file]')
    .setInputFiles(fileURLToPath(new URL('../media/park.webm', import.meta.url)));
  await form.locator('[name=mode][value=Combined]').check();
  await form.locator('[name=frame]').fill('0');
  await form.locator('[type=submit]').click();
  await expect(form).toBeHidden();
  const { file } = await downloadProject(p);
  const sc = file.project.scenes.main,
    video = sc.layers.find((l) => l.type === 'video')!;
  // Loop entirely inside the test clip, regardless of machine speed.
  sc.work = [2, 20];
  file.frame = 4;
  await p.locator('#fileInput').setInputFiles({
    name: 'playing.kinetic.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await expect(p.locator('#toast')).toContainText('Opened');
  await room(p, 'Cut');
  await p.locator(`[data-clip-id="${video.id}"]`).click();
  await room(p, 'Effects');
  await ui(p, 'Picture effects').click();
  await p.locator('#reel [data-add-fx=avGrade]').click();
  const green = () =>
    p
      .locator('#preview')
      .evaluate(
        (c: HTMLCanvasElement) =>
          c.getContext('2d')!.getImageData(c.width * 0.42, c.height * 0.24, 1, 1).data[1]
      );
  await observe(p);
  await p.keyboard.press('Space');
  await expect.poll(green).toBeGreaterThan(140);
  await hold(p, ui(p, 'Exposure'), -180);
  await expect.poll(green).toBeLessThan(35);
  await moving(p);
  await p.mouse.up();
  await p.keyboard.press('Control+z');
  await expect.poll(green).toBeGreaterThan(140);
  await ui(p, 'Link to nodes').click();
  await ui(p, 'Connect Image Output').click();
  await ui(p, 'Open effect graph').click();
  const exposure = card(p, 'avGrade').locator('[data-setting=exposure]');
  await exposure.fill('-4');
  await expect.poll(green).toBeLessThan(35);
  await moving(p);
  await expect(exposure).toBeFocused();
  await exposure.press('Escape');
  await expect.poll(green).toBeGreaterThan(140);
  await moving(p);
});

test('Live: reverse playback holds an animated value for the edit, writes one key and restores the curve in one undo', async ({
  page: p,
}) => {
  await inspect(p, 'transform');
  const original = (await downloadProject(p)).file.project.scenes.main.layers.find((l) => l.id === 'r')!.props
    .x.keys;
  await observe(p);
  await p.keyboard.press('Shift+Space');
  const x = p.locator('#controls [data-num=x]').first();
  await moving(p);
  await x.fill('1300');
  await moving(p);
  await x.fill('1400');
  await moving(p);
  await expect(x).toHaveValue('1400');
  await x.press('Enter');
  await moving(p);
  await expect(x).not.toHaveValue('1400');
  const keys = async () =>
    (await downloadProject(p)).file.project.scenes.main.layers.find((l) => l.id === 'r')!.props.x.keys;
  const after = await keys();
  expect(after.filter((k) => k.v === 1400)).toHaveLength(1);
  expect(after.some((k) => k.v === 1300)).toBe(false);
  expect(after.length).toBeLessThanOrEqual(original.length + 1);
  await p.keyboard.press('Control+z');
  await moving(p);
  expect(await keys()).toEqual(original);
});

test('Live: a looped library audition retunes and changes length while the timeline keeps playing', async ({
  page: p,
}) => {
  await room(p, 'Sounds');
  await ui(p, 'Studio sounds').click();
  await ui(p, 'Search sounds').fill('clear signal');
  await ui(p, 'Loop preview').click();
  await observe(p);
  await p.keyboard.press('Space');
  await moving(p);
  await ui(p, 'Preview Clear signal').click();
  // The synth runs a distinct 27 ms stream. Count positive-going zero
  // crossings in recent blocks, independent of their decaying amplitude.
  const pitch = () =>
    p.evaluate(() => {
      const { blocks, context } = window.kineticProbe;
      const excerpt = blocks
        .filter((b) => b.start <= (context?.currentTime ?? 0) && b.duration === 0.027)
        .slice(-4);
      return excerpt.length === 4 ? excerpt.reduce((sum, b) => sum + b.crossings, 0) / 4 : 0;
    });
  await expect.poll(pitch).toBeGreaterThan(7);
  await expect.poll(pitch).toBeLessThan(21);
  await hold(p, ui(p, 'Pitch'), 172);
  await expect.poll(pitch).toBeGreaterThan(31);
  await moving(p);
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await expect(ui(p, 'Pitch')).toHaveValue('0');
  await expect.poll(pitch).toBeLessThan(21);
  await ui(p, 'Duration').fill('0.1');
  await moving(p);
  await expect(ui(p, 'Stop Clear signal')).toBeVisible();
  await ui(p, 'Loop preview').click();
  await expect(ui(p, 'Preview Clear signal')).toBeVisible({ timeout: 1200 });
  await moving(p);
});

test('Live: monitor volume and a timing dialog are reversible, even with a moving playhead and invalid text', async ({
  page: p,
}) => {
  await p.locator('#layer-list [data-act=select-layer][data-l=a]').click();
  await inspect(p, 'timing');
  await observe(p);
  await p.keyboard.press('Space');
  await moving(p);
  const monitor = () => p.evaluate(() => window.kineticProbe.volume?.gain.value);
  const gain = await monitor();
  expect(gain).toBeGreaterThan(0);
  await p.locator('#transport [data-act=mute]').click({ button: 'right' });
  const modal = p.locator('#modal');
  await modal.locator('[name=volume]').fill('0.12');
  await expect.poll(monitor).toBeCloseTo(0.12);
  await moving(p);
  await p.keyboard.press('Escape');
  await expect.poll(monitor).toBe(gain);
  const timing = p.locator('#controls [data-act=timing]');
  await timing.click();
  const slip = modal.locator('[name=offset]');
  await slip.fill('280');
  await expect.poll(async () => (await heard(p)).l).toBe(0);
  await moving(p);
  await slip.fill('');
  await p.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect.poll(async () => (await heard(p)).l).toBeGreaterThan(0.02);
  await moving(p);
  await expect(p.locator('#appbuttons [data-act=undo]')).toBeDisabled();
  await timing.click();
  await slip.fill('15');
  await slip.fill('280');
  await modal.locator('[type=submit]').click();
  await expect(modal).toBeHidden();
  await expect.poll(async () => (await heard(p)).l).toBe(0);
  await moving(p);
  await p.keyboard.press('Control+z');
  await expect.poll(async () => (await heard(p)).l).toBeGreaterThan(0.02);
  await moving(p);
});

test('Live: an active clip waveform follows new audio at 1 fps, with no frame or transport restart required', async ({
  page: p,
}) => {
  const { file } = await downloadProject(p);
  const sc = file.project.scenes.main;
  sc.fps = 1;
  sc.work = [0, 1];
  file.frame = 0;
  await p.locator('#fileInput').setInputFiles({
    name: 'one-frame.kinetic.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await expect(p.locator('#toast')).toContainText('Opened');
  await p.locator('#layer-list [data-act=select-layer][data-l=a]').click();
  await inspect(p, 'sound');
  await p.locator('#controls [aria-label="Add audio effect"]').selectOption('avRing');
  await observe(p);
  await p.locator('#transport [data-act=play]').click();
  await p.locator('[data-open-effect=avRing]').click();
  const face = p.locator('[data-effect-editor=avRing]');
  await expect(face.locator('[data-live-audio=input]')).toBeVisible();
  const wave = face.getByLabel('After stereo waveform');
  const before = await wave.innerHTML();
  const dial = face.getByLabel('Carrier value');
  await dial.fill('2020');
  await expect.poll(() => wave.innerHTML()).not.toBe(before);
  await expect.poll(async () => p.evaluate(() => window.kineticProbe.blocks.length)).toBeGreaterThan(25);
  await expect(dial).toBeFocused();
  await dial.press('Escape');
  await expect(dial).toHaveValue('96');
  await expect(p.locator('#timecode')).toHaveText('00:00:00:00');
  expect(await p.evaluate(() => window.kineticProbe.stops)).toBe(0);
  await expect.poll(async () => (await heard(p)).r).toBeGreaterThan(0.02);
});

test('Live: a valid inline formula reaches the mix but never leaks into a saved project before Apply', async ({
  page: p,
}) => {
  await p.locator('#layer-list [data-act=select-layer][data-l=a]').click();
  await inspect(p, 'expressions');
  const pane = p.locator('#controls');
  await pane.getByLabel('Channel', { exact: true }).selectOption('level');
  await pane.getByRole('button', { name: 'Inline editor', exact: true }).click();
  const text = pane.getByLabel('Inline expression');
  const level = async () =>
    (await downloadProject(p)).file.project.scenes.main.layers.find((l) => l.id === 'a')!.props.level?.expr;
  const undo = p.locator('#appbuttons [data-act=undo]');
  await observe(p);
  await p.locator('#transport [data-act=play]').click();
  await expect.poll(async () => (await heard(p)).r).toBeGreaterThan(0.02);
  await text.fill('value - 72');
  await expect.poll(async () => (await heard(p)).r).toBeLessThan(0.001);
  await moving(p);
  await text.blur();
  expect(await level()).toBeUndefined();
  await expect(undo).toBeDisabled();
  await text.fill('1 / 0');
  await expect(pane).toContainText('Not a finite number');
  await expect.poll(async () => (await heard(p)).r).toBeGreaterThan(0.02);
  await text.fill('value - 72');
  await expect.poll(async () => (await heard(p)).l).toBeLessThan(0.001);
  await text.press('Escape');
  await expect.poll(async () => (await heard(p)).l).toBeGreaterThan(0.02);
  await expect(undo).toBeDisabled();
  await text.fill('-72');
  await text.press('Control+Enter');
  await expect.poll(async () => (await heard(p)).l).toBeLessThan(0.001);
  await text.blur();
  expect(await level()).toBe('-72');
  await undo.click();
  await expect.poll(async () => (await heard(p)).l).toBeGreaterThan(0.02);
  await expect(undo).toBeDisabled();
  await moving(p);
});

test('Live: held arrow repeats and an outside release each make one undo; invalid blur restores the original', async ({
  page: p,
}) => {
  await p.locator('#layer-list [data-act=select-layer][data-l=a]').click();
  await inspect(p, 'sound');
  const level = p.locator('#controls [data-num=level]'),
    range = p.locator('#controls [data-range=level]'),
    undo = p.locator('#appbuttons [data-act=undo]');
  await observe(p);
  await p.keyboard.press('Space');
  await expect.poll(async () => (await heard(p)).r).toBeGreaterThan(0.02);
  await range.focus();
  for (let i = 0; i < 6; i++) await p.keyboard.down('ArrowLeft');
  await expect(level).toHaveValue('-6');
  await moving(p);
  await p.keyboard.up('ArrowLeft');
  await undo.click();
  await expect(level).toHaveValue('0');
  await expect(undo).toBeDisabled();
  await hold(p, range, -199, 42);
  await expect(level).toHaveValue('-60');
  await expect.poll(async () => (await heard(p)).r).toBeLessThan(0.001);
  await p.mouse.up();
  await moving(p);
  await undo.click();
  await expect(level).toHaveValue('0');
  await expect(undo).toBeDisabled();
  await level.fill('-60dB');
  await expect.poll(async () => (await heard(p)).r).toBeLessThan(0.001);
  await level.fill('-');
  await level.blur();
  await expect(level).toHaveValue('0');
  await expect.poll(async () => (await heard(p)).r).toBeGreaterThan(0.02);
  await expect(undo).toBeDisabled();
  await moving(p);
});

test('Live: native color input previews real pixels, commits on change, and cancels without another undo', async ({
  page: p,
}) => {
  await p.locator('#column-head [data-act=add-menu]').click();
  await p.locator('#popover [data-act=new-layer][data-v=solid]').click();
  const color = p.locator('#controls [data-layer=fill]');
  await expect(color).toHaveValue('#ff784a');
  const pixel = () =>
    p
      .locator('#preview')
      .evaluate((c: HTMLCanvasElement) =>
        Array.from(c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data).slice(0, 3)
      );
  // Model the sequence produced by an OS color picker: many inputs, one change.
  const input = (v: string) =>
    color.evaluate((el: HTMLInputElement, v) => {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, v);
  await observe(p);
  await p.keyboard.press('Space');
  await expect.poll(pixel).toEqual([255, 120, 74]);
  await color.focus();
  await input('#00ff00');
  await expect.poll(pixel).toEqual([0, 255, 0]);
  await moving(p);
  await input('#0000ff');
  await expect.poll(pixel).toEqual([0, 0, 255]);
  await color.dispatchEvent('change');
  await color.blur();
  await p.keyboard.press('Control+z');
  await expect.poll(pixel).toEqual([255, 120, 74]);
  await color.focus();
  await input('#00ffff');
  await expect.poll(pixel).toEqual([0, 255, 255]);
  await color.press('Escape');
  await expect.poll(pixel).toEqual([255, 120, 74]);
  await p.keyboard.press('Control+z');
  await expect(color).toHaveCount(0);
  await moving(p);
});

test('Live: changing text, size and colour in a dialog updates the layer before Apply; Cancel rolls back the whole draft', async ({
  page: p,
}) => {
  await observe(p);
  await p.keyboard.press('Space');
  await p.locator('#column-head [data-act=add-menu]').click();
  await p.locator('#popover [data-act=new-layer][data-v=text]').click();
  const modal = p.locator('#modal'),
    text = p.locator('#controls [data-layer=text]');
  await modal.locator('[name=t]').fill('New title');
  await modal.locator('[name=size]').fill('230');
  await modal.locator('[name=color]').fill('#9afb12');
  await expect(text).toHaveValue('New title');
  await expect(p.locator('#controls [data-num=size]')).toHaveValue('230');
  await expect(p.locator('#controls [data-layer=fill]')).toHaveValue('#9afb12');
  await moving(p);
  await p.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(text).toHaveValue('Kinetic');
  await expect(p.locator('#controls [data-layer=fill]')).toHaveValue('#fff4de');
  await p.keyboard.press('Control+z');
  await expect(text).toHaveCount(0);
  await moving(p);
});
