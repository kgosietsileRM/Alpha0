import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { canvasState, drag, go, newGraph, openStudio, pickRadio } from './studio';
import { submitNewProject } from './project-wizard';
openStudio();
const toggle = (p: Page) => p.locator('[data-preview-toggle]');
const win = (p: Page) => p.locator('[data-preview-window]');
const step = (p: Page) => win(p).locator('[data-act=step]').last();
const image = (p: Page) => p.locator('#timeline-picture');
const thumb = async (p: Page) => (await canvasState(image(p))).hash;
const code = (p: Page) => win(p).locator('[data-act=goto]');
const maximize = async (p: Page) => {
  await p.locator('#modebar [data-act=maximize]').click();
  await expect(p.locator('#stage')).toBeHidden();
  await expect(toggle(p)).toHaveAttribute('aria-expanded', 'false');
  await toggle(p).click();
  await expect(win(p)).toBeInViewport({ ratio: 1 });
};

test('Timeline preview: one live scene, timeline edits, undo, scrubbing, frame steps and sound', async ({
  page: p,
}) => {
  await expect(toggle(p)).toHaveCount(0);
  const src = (await canvasState(p.locator('#preview'))).hash;
  await maximize(p);
  const f = await thumb(p);
  expect((await canvasState(image(p))).visible).toBeGreaterThan(1200);
  await expect(code(p)).toHaveText('00:00:02:00');
  await expect(p.locator('[data-transform-box]')).toHaveCount(0);
  const height = async () => p.locator('#timeline').evaluate((el) => el.clientHeight);
  const n = await height();
  await toggle(p).click();
  await expect(win(p)).toHaveCount(0);
  expect(await height()).toBe(n);
  await toggle(p).click();
  await step(p).click();
  await expect(code(p)).toHaveText('00:00:02:01');
  await expect.poll(() => thumb(p)).not.toBe(f);
  await win(p).locator('[data-act=step]').first().click();
  await expect.poll(() => thumb(p)).toBe(f);
  await p.locator('#layer-list [data-v="r:hidden"]').click();
  await expect.poll(() => thumb(p)).not.toBe(f);
  await p.keyboard.press('Control+z');
  await expect.poll(() => thumb(p)).toBe(f);
  const range = win(p).getByLabel('Preview playhead');
  await range.fill('71');
  await expect(code(p)).toHaveText('00:00:02:23');
  await range.press('ArrowLeft');
  await expect(code(p)).toHaveText('00:00:02:22');
  await p.locator('.lane[data-l=s] [data-cel="24"]').click();
  await expect(code(p)).toHaveText('00:00:01:00');
  await win(p).locator('[data-act=play]').click();
  await expect(code(p)).not.toHaveText('00:00:01:00');
  await p.keyboard.press('Space');
  await expect(win(p).getByLabel('Play preview', { exact: true })).toBeVisible();
  const mute = win(p).locator('[data-act=mute]'),
    muted = await mute.getAttribute('aria-pressed');
  await mute.click();
  await expect(mute).not.toHaveAttribute('aria-pressed', muted!);
  await code(p).click();
  await p.locator('#modal [name=val]').fill('48');
  await p.locator('#modal [type=submit]').click();
  await expect.poll(() => thumb(p)).toBe(f);
  await win(p).getByLabel('Close preview window').click();
  await expect(win(p)).toHaveCount(0);
  await expect(toggle(p)).toBeVisible();
  await p.keyboard.press('Tab');
  await expect(p.locator('#stage')).toBeVisible();
  await expect(p.locator('#timecode')).toHaveText('00:00:02:00');
  expect((await canvasState(p.locator('#preview'))).hash).toBe(src);
});

test('Timeline preview: moving and resizing keep the frame ratio, restore position and never resize the timeline', async ({
  page: p,
}) => {
  await p.keyboard.press('Tab');
  await toggle(p).click();
  const box = async () => (await win(p).boundingBox())!;
  const before = await box(),
    grip = win(p).getByLabel('Move preview window'),
    sizer = win(p).getByLabel('Resize preview window');
  await drag(p, grip, -293, 169);
  const moved = await box();
  expect(moved.x - before.x).toBeCloseTo(-293, 0);
  expect(moved.y - before.y).toBeCloseTo(169, 0);
  await drag(p, sizer, 110, 91);
  const resized = await box();
  expect(resized.width - moved.width).toBeCloseTo(110, 0);
  expect(resized.height - moved.height).toBeCloseTo(91, 0);
  const b = (await image(p).boundingBox())!;
  expect(b.width / b.height).toBeCloseTo(1920 / 816, 2);
  await p.keyboard.press('Tab');
  await expect(win(p)).toHaveCount(0);
  await p.keyboard.press('Tab');
  expect(await box()).toEqual(resized);
  await p.setViewportSize({ width: 350, height: 672 });
  await expect(win(p)).toBeInViewport({ ratio: 0.99 });
  await expect(sizer).toBeInViewport();
  await p.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(box).toEqual(resized);
  await win(p).getByLabel('Reset preview window').click();
  await expect.poll(box).toEqual(before);
  await grip.focus();
  await p.keyboard.press('ArrowLeft');
  expect((await box()).x).toBe(before.x - 6);
  await sizer.focus();
  await p.keyboard.press('Shift+ArrowUp');
  expect((await box()).height).toBe(before.height - 24);
  await expect(code(p)).toHaveText('00:00:02:00');
  await expect(p.locator('#appbuttons [data-act=undo]')).toBeDisabled();
});

test('Timeline preview: graphs, exposure sheet, Nodes and Edit remain usable at narrow widths', async ({
  page: p,
}) => {
  await newGraph(p);
  await p.locator('#tabs [data-v=nodes]').click();
  await p.locator('#node-canvas').waitFor();
  await maximize(p);
  for (const mode of ['nodes', 'graph', 'sheet', 'timeline']) {
    await p.locator(`#tabs [data-v=${mode}]`).click();
    for (const width of [320, 375, 412, 490, 679]) {
      await p.setViewportSize({ width, height: 720 });
      await expect(win(p)).toBeInViewport({ ratio: 0.99 });
      await expect(toggle(p)).toBeInViewport({ ratio: 0.99 });
      await expect(p.locator('#modebar [data-act=maximize]')).toBeInViewport({ ratio: 0.99 });
      expect(await p.locator('#modebar').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
    }
    await step(p).click();
  }
  await expect(code(p)).toHaveText('00:00:02:04');
  await p.setViewportSize({ width: 1390, height: 832 });
  await p.keyboard.press('Tab');
  await p.locator('#tabs [data-v=edit]').click();
  await expect(p.locator('#reel')).toBeVisible();
  await p.keyboard.press('Tab');
  await expect(win(p)).toBeVisible();
  await step(p).click();
  await expect(code(p)).toHaveText('00:00:02:05');
  await p.keyboard.press('Escape');
  await expect(win(p)).toHaveCount(0);
});

test('Timeline preview: double-clicking Cut, decoded video and dialog stacking', async ({ page: p }) => {
  // A blank scene makes a changing canvas hash depend on the decoded clip,
  // not the demo scene's own animation or the playhead display.
  await p.keyboard.press('Control+n');
  await submitNewProject(p);
  await p.locator('#tabs [data-v=edit]').click();
  await p.locator('[data-room=Cut]').click();
  await p.locator('#reel [aria-label="Add video"]:visible').click();
  const w = p.locator('#modal');
  await w.locator('[type=file]').setInputFiles(fileURLToPath(new URL('../media/park.webm', import.meta.url)));
  await pickRadio(w.locator('[name=mode]'), 'Combined');
  await w.locator('[name=frame]').fill('0');
  await w.locator('[type=submit]').click();
  await expect(w).toBeHidden();
  await go(p, 4);
  const dragBar = p.locator('[data-drag-panel=timeline]');
  await dragBar.dblclick();
  await expect(p.locator('[data-pane=timeline]')).toHaveAttribute('data-focus', 'true');
  await toggle(p).click();
  await expect(win(p)).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => (await canvasState(image(p))).visible).toBeGreaterThan(80);
  const first = await thumb(p);
  await win(p).getByLabel('Preview playhead').fill('12');
  await expect.poll(() => thumb(p)).not.toBe(first);
  await code(p).click();
  await expect(w).toBeVisible();
  expect(
    await win(p).evaluate((el) => {
      const b = el.getBoundingClientRect();
      return document.elementFromPoint(b.x + 55, b.y + 15)?.closest('#modal') !== null;
    })
  ).toBe(true);
  await w.locator('[name=val]').fill('4');
  await w.locator('[type=submit]').click();
  await expect.poll(() => thumb(p)).toBe(first);
  await dragBar.dblclick();
  await expect(toggle(p)).toHaveCount(0);
  await expect(win(p)).toHaveCount(0);
  await expect(p.locator('[data-pane=timeline]')).toHaveAttribute('data-focus', 'false');
});
