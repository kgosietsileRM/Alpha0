import { expect, test, type Page, type Locator } from '@playwright/test';
import { card, downloadProject, graphMenu, newGraph, openStudio, saveFile, pickOption, comboValue } from './studio';

openStudio();
const canvas = (p: Page) => p.locator('#node-canvas');
const marquee = (p: Page) => p.locator('[data-marquee]');
const selected = (p: Page) => canvas(p).locator('[data-node][data-selected]');
async function rect(el: Locator) {
  const b = await el.boundingBox();
  if (!b) throw Error('Graph not visible');
  return b;
}
async function blank(p: Page, x: number, y: number) {
  expect(await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, [x, y])).toBe('node-canvas');
  await p.mouse.move(x, y);
}
async function pan(p: Page, button: 'left' | 'right' | 'middle', cancel = false) {
  const g = await rect(canvas(p)),
    before = await rect(card(p, 'math'));
  await blank(p, g.x + 12, g.y + 11);
  await p.mouse.down({ button });
  await p.mouse.move(g.x + 60, g.y + 34, { steps: 5 });
  await expect(marquee(p)).toHaveCount(0);
  await expect.poll(async () => Math.round((await rect(card(p, 'math'))).x - before.x)).toBe(48);
  if (cancel) await p.keyboard.press('Escape');
  await p.mouse.up({ button });
  await expect(p.locator('#popover')).toBeHidden();
  const after = await rect(card(p, 'math'));
  expect(after.x - before.x).toBeCloseTo(cancel ? 0 : 48, 1);
  expect(after.y - before.y).toBeCloseTo(cancel ? 0 : 23, 1);
}

test('Node mouse: default left drag changes direction live; pan, cancel and clicks are independent', async ({
  page: p,
}) => {
  await newGraph(p);
  const m = card(p, 'math'),
    b = await rect(m);
  const x = b.x + b.width + 19,
    y = b.y - 16;
  await blank(p, x, y);
  await p.mouse.down();
  await p.mouse.move(x + 25, y + 46, { steps: 4 });
  await expect(marquee(p)).toHaveAttribute('data-marquee', 'contained');
  await expect(selected(p)).toHaveCount(0);
  await p.mouse.move(x - 32, y + 46, { steps: 6 });
  await expect(marquee(p)).toHaveAttribute('data-marquee', 'crossing');
  await expect(selected(p)).toHaveAttribute('data-node-kind', 'math');
  await p.mouse.up();
  await expect(marquee(p)).toHaveCount(0);
  expect(await rect(m)).toEqual(b);
  await pan(p, 'right', true);
  await pan(p, 'right');
  await pan(p, 'middle');
  await expect(selected(p)).toHaveAttribute('data-node-kind', 'math');
  await canvas(p).click({ position: { x: 14, y: 11 }, button: 'right' });
  await expect(p.locator('#popover [type=search]')).toBeVisible();
  await p.keyboard.press('Escape');
  await canvas(p).click({ position: { x: 14, y: 11 } });
  await expect(selected(p)).toHaveCount(0);
});

test('Node mouse: preferences preview, cancel, save, reload, right selection and reset', async ({
  page: p,
}) => {
  await newGraph(p);
  const prefs = p.locator('[data-preferences]');
  const button = (name: string) => prefs.getByRole('button', { name, exact: true });
  const field = prefs.getByLabel('Box selection button', { exact: true });
  await p.keyboard.press('Control+,');
  await prefs.getByLabel('Search settings').fill('nodes mouse');
  expect(await comboValue(field)).toBe('Left');
  await pickOption(field, 'Right');
  await button('Cancel').click();
  await expect(canvas(p)).toHaveAttribute('data-select-button', 'Left');
  await graphMenu(p, 'Node preferences');
  await expect(button('Nodes')).toHaveAttribute('aria-pressed', 'true');
  expect(await comboValue(field)).toBe('Left');
  await expect(prefs).toContainText('Left button selects');
  await pickOption(field, 'Right');
  await expect(prefs).toContainText('Right button selects');
  await expect(prefs).toContainText('Left button pans');
  const { buffer } = await saveFile(p, () => button('Export').click());
  expect(JSON.parse(buffer.toString()).settings.nodeSelectButton).toBe('Right');
  await button('Apply').click();
  await expect(canvas(p)).toHaveAttribute('data-select-button', 'Right');
  await pickOption(field, 'Left');
  await button('Cancel').click();
  await expect(canvas(p)).toHaveAttribute('data-select-button', 'Right');
  await graphMenu(p, 'Node graph guide');
  await expect(p.locator('#modal')).toContainText('right mouse button');
  await p.keyboard.press('Escape');
  expect((await downloadProject(p)).content.toString()).not.toContain('nodeSelectButton');
  await p.reload();
  await expect(p.locator('#stage')).toHaveAttribute('aria-busy', 'false');
  await newGraph(p);
  await card(p, 'set').locator('header strong').click();
  await pan(p, 'left');
  await expect(selected(p)).toHaveAttribute('data-node-kind', 'set');
  const b = await rect(card(p, 'math'));
  await p.keyboard.down('Shift');
  await blank(p, b.x + b.width + 18, b.y - 15);
  await p.mouse.down({ button: 'right' });
  await p.mouse.move(b.x + b.width - 8, b.y + 9, { steps: 6 });
  await expect(marquee(p)).toHaveAttribute('data-marquee', 'crossing');
  await p.mouse.up({ button: 'right' });
  await p.keyboard.up('Shift');
  await expect(selected(p)).toHaveCount(2);
  await expect(p.locator('#popover')).toBeHidden();
  await p.keyboard.press('Control+,');
  await button('Nodes').click();
  expect(await comboValue(field)).toBe('Right');
  await prefs.getByLabel('Reset Box selection button').click();
  expect(await comboValue(field)).toBe('Left');
  await button('OK').click();
  await expect(canvas(p)).toHaveAttribute('data-select-button', 'Left');
  await pan(p, 'right');
});

test('Node mouse: dragging on a wire or header still targets that item, not the grid', async ({
  page: p,
}) => {
  await newGraph(p);
  const path = p.locator('[data-wire$=":a"] path').last();
  const mid = await path.evaluate((el: SVGPathElement) => {
    const a = el.getPointAtLength(el.getTotalLength() / 2).matrixTransform(el.getScreenCTM()!);
    return { x: a.x, y: a.y, hit: !!document.elementFromPoint(a.x, a.y)?.closest('[data-wire]') };
  });
  expect(mid.hit).toBe(true);
  const view = await canvas(p).getAttribute('style');
  await p.mouse.move(mid.x, mid.y);
  await p.mouse.down();
  await p.mouse.move(mid.x - 170, mid.y + 27, { steps: 8 });
  await expect(marquee(p)).toHaveCount(0);
  await p.mouse.up();
  await expect(selected(p)).toHaveCount(0);
  await p.keyboard.press('Delete');
  await expect(p.locator('[data-wire]')).toHaveCount(2);
  await p.keyboard.press('Control+z');
  await expect(p.locator('[data-wire]')).toHaveCount(3);
  const m = card(p, 'math'),
    header = await rect(m.locator('header strong'));
  await p.mouse.move(header.x + 12, header.y + header.height / 2);
  await p.mouse.down();
  await p.mouse.move(header.x + 47, header.y + 12, { steps: 6 });
  await expect(marquee(p)).toHaveCount(0);
  await p.mouse.up();
  await expect(selected(p)).toHaveAttribute('data-node-kind', 'math');
  expect((await rect(m.locator('header strong'))).x - header.x).toBeGreaterThan(32);
  await expect(canvas(p)).toHaveAttribute('style', view!);
});

test.describe('On touch screens', () => {
  test.use({ hasTouch: true });
  test('Node mouse: swiping normally pans, explicit Box select enables touch selection', async ({
    page: p,
  }) => {
    await newGraph(p);
    const touch = await p.context().newCDPSession(p);
    async function swipe() {
      const b = await rect(card(p, 'math'));
      const x = b.x + b.width,
        y = b.y;
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: x + 19, y: y - 16 }],
      });
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x - 26, y: y + 15 }],
      });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    // Use real taps for each menu, before the swipe. Chromium suppresses
    // nearby clicks just after a rapid swipe to stop inertial scrolling.
    const b = await rect(card(p, 'math'));
    await expect(canvas(p)).toHaveAttribute('data-board-tool', 'Navigate');
    await p.locator('#modebar [aria-label="Node graph options"]').tap();
    const option = (name: string) => p.locator('#popover button').filter({ hasText: name });
    await option('Network tools').tap();
    await option('Box select').tap();
    await expect(canvas(p)).toHaveAttribute('data-board-tool', 'Box');
    await swipe();
    await expect(selected(p)).toHaveAttribute('data-node-kind', 'math');
    expect(await rect(card(p, 'math'))).toEqual(b);
    await p.keyboard.press('Escape');
    await expect(canvas(p)).toHaveAttribute('data-board-tool', 'Navigate');
    await swipe();
    await expect.poll(async () => Math.round((await rect(card(p, 'math'))).x - b.x)).toBe(-45);
    await expect(selected(p)).toHaveAttribute('data-node-kind', 'math');
  });
});
