import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { pickOption, setChecked, setSlider, sliderNow } from './studio';

test('Developer authors and installs a creative graph usable in Artist', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  const board = page.getByLabel('Creative developer graph');
  await expect(board).toBeVisible();
  await expect(board.locator('[data-creative-node="tone"]')).toHaveCount(2);
  await page.getByLabel('Creative plugin name').fill('Developer Sound');
  await page.getByLabel('Creative plugin id').fill('developer_sound');
  await page.getByRole('button', { name: 'Frame all' }).click();
  await board.locator('[data-creative-node="tone"]').first().locator('header').click();
  const controls = page.getByRole('checkbox', { name: /Expose Tone Generator/ });
  const count = await controls.count();
  let exposed = '';
  for (let i = 0; i < count; i++) {
    if (await controls.nth(i).isEnabled()) {
      exposed = (await controls.nth(i).getAttribute('aria-label'))!.replace('Expose Tone Generator ', '');
      await setChecked(controls.nth(i), true);
      break;
    }
  }
  expect(exposed).not.toBe('');
  await page.getByLabel(`Label for Tone Generator ${exposed}`).fill('My sound control');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search creative nodes' }).fill('Scene Time');
  await page.getByRole('menuitem', { name: 'Scene Time', exact: true }).click();
  await expect(board.locator('[data-creative-node="time"]')).toHaveCount(1);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const data = JSON.parse(await readFile((await file.path())!, 'utf8'));
  expect(data.graph.nodes.some((n: { kind: string }) => n.kind === 'time')).toBe(true);
  expect(data.controls[0].label).toBe('My sound control');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Creative plugin installed' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Artist');
  await page.locator('#column-head [data-act=add-menu]').click();
  await page.locator('#popover [data-act=new-layer][data-v=nodes]').click();
  await page.locator('#tabs [data-v=nodes]').click();
  await page.locator('#modebar [aria-label="Graph presets"]').click();
  await page.getByRole('menuitem', { name: 'Installed plugins' }).click();
  await page.getByRole('menuitem', { name: 'Developer Sound' }).click();
  await page
    .getByRole('dialog', { name: 'Developer Sound' })
    .getByRole('button', { name: 'Use plugin' })
    .click();
  await expect(page.locator('[data-node-kind="tone"]')).toHaveCount(2);
  const control = page.getByLabel('Plugin control My sound control');
  await expect(control).toBeVisible();
  await control.fill('0.27');
  await expect(control).toHaveValue('0.27');
  const [savedFile] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-act=save]').first().click(),
  ]);
  const project = JSON.parse(await readFile((await savedFile.path())!, 'utf8'));
  const scenes = Object.values(project.project.scenes) as Array<{
    layers: Array<{ nodeGraph?: { nodes: Array<{ id: string; values: Record<string, number> }> } }>;
  }>;
  const node = scenes
    .flatMap((s) => s.layers)
    .flatMap((l) => l.nodeGraph?.nodes ?? [])
    .find((n) => n.id === data.controls[0].node);
  expect(node?.values[data.controls[0].input]).toBe(0.27);
});

test('creative graph supports drag wiring and preserves incomplete drafts', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  const board = page.getByLabel('Creative developer graph');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search creative nodes' }).fill('Scene Time');
  await page.getByRole('menuitem', { name: 'Scene Time', exact: true }).click();
  await page.getByRole('button', { name: 'Frame all' }).click();
  const from = board
    .locator('[data-creative-node="time"]')
    .getByRole('button', { name: /output/ })
    .first();
  const target = board
    .locator('[data-creative-node="wave"]')
    .first()
    .getByRole('button', { name: 'Oscillator Time (s) input' });
  const a = (await from.boundingBox())!,
    b = (await target.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole('status').filter({ hasText: 'Connected.' })).toBeVisible();
  await page
    .getByRole('region', { name: 'Codebase local repository' })
    .getByRole('button', { name: 'Main Creative graph' })
    .click();
  await page.getByLabel('Creative plugin name').fill('');
  await page.getByRole('button', { name: 'Panel graph', exact: true }).click();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  await expect(page.getByLabel('Creative plugin name')).toHaveValue('');
  await expect(
    page.getByLabel('Creative developer graph').locator('[data-creative-node="time"]')
  ).toHaveCount(1);
});

test('Developer previews actual vector and photo output without altering project', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  const preview = page.getByLabel('Creative live preview');
  await expect(preview).toContainText('generated tone');
  page.once('dialog', (d) => d.accept());
  await pickOption(page.getByLabel('New creative graph'), 'vector');
  await expect(preview).toContainText('Artist renderer');
  const pixels = async () =>
    page.getByLabel('Creative preview output').evaluate((el: HTMLCanvasElement) => {
      const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height);
      return data.reduce((sum, v, i) => sum + (i % 4 === 3 && v > 0 ? 1 : 0), 0);
    });
  await expect.poll(pixels).toBeGreaterThan(50);
  page.once('dialog', (d) => d.accept());
  await pickOption(page.getByLabel('New creative graph'), 'photo');
  await expect(preview).toContainText('Artist renderer');
  await expect.poll(pixels).toBeGreaterThan(1000);
});

test('a linked visual panel controls an installed creative graph in Artist', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('Sound interface');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Toggle');
  await page.getByRole('menuitem', { name: 'Toggle', exact: true }).click();
  await page.getByLabel('toggle label').fill('Boost sound');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plugin installed' })).toBeVisible();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  await page.getByLabel('Creative plugin name').fill('Linked Sound');
  await page.getByLabel('Creative plugin id').fill('linked_sound');
  await page.getByRole('button', { name: 'Choose local panel' }).click();
  await page.getByRole('menuitem', { name: 'Sound-interface.a0x' }).click();
  await expect(page.getByText('Sound interface · 0 bindings')).toBeVisible();
  await page.getByRole('button', { name: 'Frame all' }).click();
  await page.locator('[data-creative-node="tone"]').first().locator('header').click();
  const bindings = page.getByRole('combobox', { name: /Panel toggle for Tone Generator/ });
  let inputTitle = '';
  for (let i = 0; i < (await bindings.count()); i++)
    if (await bindings.nth(i).isEnabled()) {
      inputTitle = (await bindings.nth(i).getAttribute('aria-label'))!.replace(
        'Panel toggle for Tone Generator ',
        ''
      );
      await pickOption(bindings.nth(i), { label: 'Boost sound' });
      break;
    }
  expect(inputTitle).not.toBe('');
  await page.getByLabel(`on value for Tone Generator ${inputTitle}`).fill('0.75');
  await page.getByLabel(`off value for Tone Generator ${inputTitle}`).fill('0.25');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const pack = JSON.parse(await readFile((await download.path())!, 'utf8'));
  expect(pack.bindings).toHaveLength(1);
  expect(pack.panel.name).toBe('Sound interface');
  page.once('dialog', (d) => {
    expect(d.message()).toContain('Open export');
    return d.accept();
  });
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Creative plugin installed' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Artist');
  await page.locator('#column-head [data-act=add-menu]').click();
  await page.locator('#popover [data-act=new-layer][data-v=nodes]').click();
  await page.locator('#tabs [data-v=nodes]').click();
  await page.locator('#modebar [aria-label="Graph presets"]').click();
  await page.getByRole('menuitem', { name: 'Installed plugins' }).click();
  await page.getByRole('menuitem', { name: 'Linked Sound' }).click();
  await page
    .getByRole('dialog', { name: 'Linked Sound' })
    .getByRole('button', { name: 'Use plugin' })
    .click();
  const panel = page.getByLabel('Plugin controls');
  await setChecked(panel.getByLabel('Boost sound'), true);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-act=save]').first().click(),
  ]);
  const project = JSON.parse(await readFile((await file.path())!, 'utf8'));
  const scenes = Object.values(project.project.scenes) as Array<{
    layers: Array<{ nodeGraph?: { nodes: Array<{ id: string; values: Record<string, number> }> } }>;
  }>;
  const node = scenes
    .flatMap((s) => s.layers)
    .flatMap((l) => l.nodeGraph?.nodes ?? [])
    .find((n) => n.id === pack.bindings[0].node);
  expect(node?.values[pack.bindings[0].input]).toBe(0.75);
});

test('sound audition renders audible samples using the Artist mixer', async ({ page }) => {
  await page.addInitScript(() => {
    const Original = window.AudioContext;
    class TestAudioContext extends Original {
      createBuffer(channels: number, length: number, sampleRate: number) {
        const b = super.createBuffer(channels, length, sampleRate);
        const copy = b.copyToChannel.bind(b);
        b.copyToChannel = (source: Float32Array, channel: number, start?: number) => {
          if (channel === 0)
            (window as unknown as { maxPreview: number }).maxPreview = source.reduce(
              (m, v) => Math.max(m, Math.abs(v)),
              0
            );
          copy(new Float32Array(source), channel, start);
        };
        return b;
      }
    }
    window.AudioContext = TestAudioContext;
  });
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  await page.getByRole('button', { name: 'Audition 1 second' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { maxPreview: number }).maxPreview))
    .toBeGreaterThan(0.001);
});

test('photo preview accepts local image and renders it without importing it into project', async ({
  page,
}) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  page.once('dialog', (d) => d.accept());
  await pickOption(page.getByLabel('New creative graph'), 'photo');
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 40;
    c.height = 40;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#18db31';
    ctx.fillRect(0, 0, 40, 40);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page
    .getByLabel('Choose preview image')
    .setInputFiles({ name: 'green.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.getByRole('button', { name: 'Use sample artwork' })).toBeVisible();
  await expect
    .poll(() =>
      page.getByLabel('Creative preview output').evaluate((canvas: HTMLCanvasElement) => {
        const px = canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
        return px[1] - px[0];
      })
    )
    .toBeGreaterThan(30);
  await page.getByRole('button', { name: 'Use sample artwork' }).click();
  await expect(page.getByRole('button', { name: 'Use sample artwork' })).toHaveCount(0);
});

test('a linked panel slider changes and saves creative graph parameters in Artist', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByLabel('Plugin name').fill('Slider interface');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search panel nodes' }).fill('Slider');
  await page.getByRole('menuitem', { name: 'Slider', exact: true }).click();
  await page.getByLabel('slider label').fill('Tone amount');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plugin installed' })).toBeVisible();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  await page.getByLabel('Creative plugin name').fill('Slider Sound');
  await page.getByLabel('Creative plugin id').fill('slider_sound');
  await page.getByRole('button', { name: 'Choose local panel' }).click();
  await page.getByRole('menuitem', { name: 'Slider-interface.a0x' }).click();
  await page.getByRole('button', { name: 'Frame all' }).click();
  await page.locator('[data-creative-node="tone"]').first().locator('header').click();
  const choices = page.getByRole('combobox', { name: /Panel slider for Tone Generator/ });
  let target = '';
  for (let i = 0; i < (await choices.count()); i++)
    if (await choices.nth(i).isEnabled()) {
      target = (await choices.nth(i).getAttribute('aria-label'))!.replace(
        'Panel slider for Tone Generator ',
        ''
      );
      await pickOption(choices.nth(i), { label: 'Tone amount' });
      break;
    }
  expect(target).not.toBe('');
  const [packFile] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export .a0x' }).click(),
  ]);
  const pack = JSON.parse(await readFile((await packFile.path())!, 'utf8'));
  expect(pack.numberBindings).toHaveLength(1);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Install locally' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Creative plugin installed' })).toBeVisible();
  await pickOption(page.getByLabel('Application mode'), 'Artist');
  await page.locator('#column-head [data-act=add-menu]').click();
  await page.locator('#popover [data-act=new-layer][data-v=nodes]').click();
  await page.locator('#tabs [data-v=nodes]').click();
  await page.locator('#modebar [aria-label="Graph presets"]').click();
  await page.getByRole('menuitem', { name: 'Installed plugins' }).click();
  await page.getByRole('menuitem', { name: 'Slider Sound' }).click();
  await page
    .getByRole('dialog', { name: 'Slider Sound' })
    .getByRole('button', { name: 'Use plugin' })
    .click();
  const slider = page.getByLabel('Plugin controls').getByLabel('Tone amount');
  const initial = await sliderNow(slider);
  await setSlider(slider, 0.31);
  await setSlider(slider, 0.52);
  await setSlider(slider, 0.73);
  await slider.blur();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => sliderNow(slider)).toBe(initial);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(() => sliderNow(slider)).toBeCloseTo(0.73, 1);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-act=save]').first().click(),
  ]);
  const project = JSON.parse(await readFile((await file.path())!, 'utf8'));
  const scenes = Object.values(project.project.scenes) as Array<{
    layers: Array<{ nodeGraph?: { nodes: Array<{ id: string; values: Record<string, number> }> } }>;
  }>;
  const n = scenes
    .flatMap((s) => s.layers)
    .flatMap((l) => l.nodeGraph?.nodes ?? [])
    .find((n) => n.id === pack.numberBindings[0].node);
  expect(n?.values[pack.numberBindings[0].input]).toBeCloseTo(0.73);
});

test('creative graph undo and redo restore wiring and node changes', async ({ page }) => {
  await page.goto(process.env.KINETIC_URL || '/');
  await page.getByRole('button', { name: /Build with nodes/ }).click();
  await page.getByRole('button', { name: 'Creative graph', exact: true }).click();
  const board = page.getByLabel('Creative developer graph');
  await page.getByRole('button', { name: 'Add Node', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search creative nodes' }).fill('Scene Time');
  await page.getByRole('menuitem', { name: 'Scene Time', exact: true }).click();
  await expect(board.locator('[data-creative-node="time"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo graph edit' }).click();
  await expect(board.locator('[data-creative-node="time"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo graph edit' }).click();
  await expect(board.locator('[data-creative-node="time"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Frame all' }).click();
  const from = board
    .locator('[data-creative-node="time"]')
    .getByRole('button', { name: /output/ })
    .first();
  const dest = board
    .locator('[data-creative-node="wave"]')
    .first()
    .getByRole('button', { name: 'Oscillator Time (s) input' });
  await from.click();
  await dest.click();
  await expect(page.getByRole('status').filter({ hasText: 'Connected.' })).toBeVisible();
  await expect(page.getByText('8 nodes · 7 wires')).toBeVisible();
  await page.getByRole('button', { name: 'Undo graph edit' }).click();
  await expect(page.getByText('8 nodes · 6 wires')).toBeVisible();
  await page.getByRole('button', { name: 'Redo graph edit' }).click();
  await expect(page.getByText('8 nodes · 7 wires')).toBeVisible();
});
