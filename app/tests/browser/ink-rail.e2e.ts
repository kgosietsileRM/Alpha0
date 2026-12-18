import { expect, test, type Locator, type Page } from '@playwright/test';
import { sections, tools, type InkGroup, type InkTool } from '@/ink/tools';
import { openStudio } from './studio';
import { submitNewProject } from './project-wizard';

openStudio();
const group = (p: Page, id: InkGroup['id']) => p.locator(`#canvas-tools [data-ink-group=${id}]`);
const menu = (p: Page) => p.locator('#popover [data-ink-menu]');
const option = (p: Page, id: InkTool) =>
  menu(p).getByRole('menuitemradio', { name: tools[id].label, exact: true });
const tool = (p: Page) => p.locator('#stage').getAttribute('data-tool');
const icons = (p: Page) =>
  p.locator('[data-ink-group]').evaluateAll((els) => els.map((el) => el.getAttribute('data-v')));
const shown = async (p: Page, id: InkGroup['id'], t: InkTool) => {
  await expect(group(p, id)).toHaveAccessibleName(tools[t].label);
  await expect(group(p, id).locator('svg path')).toHaveAttribute('d', tools[t].glyph);
};
async function center(el: Locator) {
  await el.scrollIntoViewIfNeeded();
  const r = (await el.boundingBox())!;
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}
async function hold(p: Page, id: InkGroup['id'], slide = false) {
  const b = group(p, id);
  const { x, y } = await center(b);
  await p.mouse.move(x, y);
  await p.mouse.down();
  await expect(menu(p)).toHaveAttribute('data-ink-menu', id);
  if (!slide) await p.mouse.up();
  await expect(b).toHaveAttribute('aria-expanded', 'true');
}

test('Rail: four single-click icons, all 23 choices on hold and independent last tools', async ({
  page: p,
}) => {
  const assets = p.locator('[data-act=shelf][data-v=assets]');
  const wanted: InkTool[] = ['curvature', 'spiral', 'star', 'blob'];
  const remembered = ['pen', 'line', 'rectangle', 'paintbrush'];
  expect(await icons(p)).toEqual(remembered);
  for (const [index, family] of sections.entries()) {
    const first = family.ids[0],
      next = wanted[index];
    const button = group(p, family.id);
    await button.click();
    await expect(menu(p)).toHaveCount(0);
    expect(await tool(p)).toBe(first);
    await p.keyboard.press('v');
    await hold(p, family.id);
    // Neither the timeout nor the compatibility click on release runs the default tool.
    expect(await tool(p)).toBe('select');
    const rows = menu(p).getByRole('menuitemradio');
    expect(await rows.evaluateAll((list) => list.map((e) => e.getAttribute('data-v')))).toEqual(family.ids);
    await expect(option(p, first)).toBeChecked();
    await option(p, next).click();
    await expect(menu(p)).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await shown(p, family.id, next);
    expect(await tool(p)).toBe(next);
    remembered[index] = next;
    expect(await icons(p)).toEqual(remembered);
  }
  await expect(assets).toHaveAttribute('aria-pressed', 'true');
  await assets.click();
  for (const [i, family] of sections.entries()) {
    await group(p, family.id).click();
    expect(await tool(p)).toBe(wanted[i]);
    await expect(menu(p)).toHaveCount(0);
    await expect(p.locator('#library')).toBeHidden();
  }
  await expect(p.locator('#appbuttons [data-act=undo]')).toBeDisabled();
});

test('Rail: shortcuts, search, full toolbox and project replacement share the same four preferences', async ({
  page: p,
}) => {
  await p.keyboard.press('l');
  await p.keyboard.press('Shift+b');
  await p.keyboard.press('Control+k');
  const search = p.locator('#hot-search');
  await search.fill('polar grid tool');
  await search.press('Enter');
  await p.locator('#canvas-tools [data-v=tools]').click();
  await p.locator('[data-toolbox] [data-v=anchor]').click();
  const memory = ['anchor', 'polar', 'ellipse', 'blob'];
  expect(await icons(p)).toEqual(memory);
  await p.keyboard.press('Control+n');
  await submitNewProject(p);
  expect(await icons(p)).toEqual(memory);
  await group(p, 'shapes').click();
  expect(await tool(p)).toBe('ellipse');
  await p.reload();
  await p.getByRole('button', { name: /Animate, edit and compose/ }).click();
  await expect(p.locator('#stage')).toHaveAttribute('aria-busy', 'false');
  await expect.poll(() => icons(p)).toEqual(memory);
  expect(await tool(p)).toBe('select');
  await group(p, 'lines').click();
  expect(await tool(p)).toBe('polar');
});

test('Rail: cancel, outside clicks and press-slide-release never draw or activate the old tool', async ({
  page: p,
}) => {
  const target = group(p, 'shapes');
  const point = await center(target);
  await p.mouse.move(point.x, point.y);
  await p.mouse.down();
  await p.mouse.move(point.x + 20, point.y);
  await p.mouse.up();
  expect(await tool(p)).toBe('select');
  await hold(p, 'shapes', true);
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await expect(menu(p)).toHaveCount(0);
  expect(await tool(p)).toBe('select');
  await hold(p, 'shapes', true);
  const t = await center(option(p, 'star'));
  await p.mouse.move(t.x, t.y, { steps: 6 });
  await p.mouse.up();
  expect(await tool(p)).toBe('star');
  await shown(p, 'shapes', 'star');
  const layers = p.locator('#layer-list [data-act=select-layer]');
  const count = await layers.count();
  await hold(p, 'paths');
  await p.locator('#paper').click();
  await expect(menu(p)).toHaveCount(0);
  await expect(layers).toHaveCount(count);
  expect(await tool(p)).toBe('star');
  await p.locator('#paper').click();
  await expect(layers).toHaveCount(count + 2);
  await expect(p.locator('[data-ink-inspector=star]')).toBeVisible();
  const after = await center(target);
  expect(Math.abs(after.y - point.y)).toBeLessThan(1);
  await p.keyboard.press('Control+z');
  await expect(layers).toHaveCount(count);
  await shown(p, 'shapes', 'star');
});

test('Rail: secondary click and keyboard navigation use the current choice and custom shortcut', async ({
  page: p,
}) => {
  await p.locator('#topbar [data-act=shortcuts]').click();
  await p.locator('#hot-search').fill('spiral');
  await p.locator('#hot-list button').filter({ hasText: 'Spiral Tool' }).click();
  await p.keyboard.press('Shift+j');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Shift+j');
  await p.keyboard.press('v');
  const lines = group(p, 'lines');
  await shown(p, 'lines', 'spiral');
  await lines.click({ button: 'right' });
  await expect(option(p, 'spiral')).toBeFocused();
  await expect(option(p, 'spiral').locator('kbd')).toHaveText('Shift+J');
  await p.keyboard.press('ArrowUp');
  await expect(option(p, 'arc')).toBeFocused();
  await p.keyboard.press('Escape');
  await expect(lines).toBeFocused();
  expect(await tool(p)).toBe('select');
  await p.keyboard.press('ArrowDown');
  await expect(option(p, 'spiral')).toBeFocused();
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await expect(menu(p)).toHaveCount(0);
  expect(await tool(p)).toBe('polar');
  await p.keyboard.press('v');
  await lines.press('Space');
  expect(await tool(p)).toBe('polar');
});

test.describe('Drawing rail on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('touch: hold, lift, pick and reactivate; a slide to the bottom row is distinct from a rail swipe', async ({
    page: p,
  }) => {
    const cdp = await p.context().newCDPSession(p);
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
      point?: { x: number; y: number }
    ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
    await group(p, 'lines').tap();
    expect(await tool(p)).toBe('line');
    await touch('touchStart', await center(group(p, 'paths')));
    await touch('touchCancel');
    await touch('touchStart', await center(group(p, 'shapes')));
    await expect(menu(p)).toHaveAttribute('data-ink-menu', 'shapes');
    await touch('touchEnd');
    await expect(menu(p)).toBeVisible();
    expect(await tool(p)).toBe('line');
    await option(p, 'polygon').tap();
    await group(p, 'paths').tap();
    await group(p, 'shapes').tap();
    expect(await tool(p)).toBe('polygon');
    await expect(p.locator('#library')).toBeHidden();
    const start = await center(group(p, 'brushes'));
    await touch('touchStart', start);
    await expect(menu(p)).toBeVisible();
    const to = await center(option(p, 'shaper'));
    for (let n = 1; n <= 6; n++)
      await touch('touchMove', {
        x: start.x + ((to.x - start.x) * n) / 6,
        y: start.y + ((to.y - start.y) * n) / 6,
      });
    await touch('touchEnd');
    await expect(menu(p)).toHaveCount(0);
    expect(await tool(p)).toBe('shaper');
    await touch('touchStart', start);
    for (const dy of [15, 35, 60, 90]) await touch('touchMove', { x: start.x, y: start.y - dy });
    await touch('touchEnd');
    await expect.poll(() => p.locator('#canvas-tools').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(menu(p)).toHaveCount(0);
    expect(await tool(p)).toBe('shaper');
  });
});

test('Rail: a stylus hold can be dismissed without ending a Pen path', async ({ page: p }) => {
  await group(p, 'paths').click();
  const r = (await p.locator('#preview').boundingBox())!;
  await p.mouse.click(r.x + r.width * 0.22, r.y + r.height * 0.35);
  const finish = p.locator('[data-ink-bar=pen] [data-act=ink-finish]');
  await expect(finish).toBeVisible();
  const controller = await p.context().newCDPSession(p);
  const pos = await center(group(p, 'lines'));
  const pen = (type: 'mousePressed' | 'mouseReleased') =>
    controller.send('Input.dispatchMouseEvent', {
      ...pos,
      type,
      pointerType: 'pen',
      button: 'left',
      buttons: type === 'mousePressed' ? 1 : 0,
      clickCount: 1,
    });
  await pen('mousePressed');
  await expect(menu(p)).toHaveAttribute('data-ink-menu', 'lines');
  await pen('mouseReleased');
  await expect(menu(p)).toBeVisible();
  await p.keyboard.press('Escape');
  await expect(finish).toBeVisible();
  await p.mouse.click(r.x + r.width * 0.6, r.y + r.height * 0.7);
  await finish.click();
  await expect(p.locator('[data-ink-inspector=pen]')).toContainText('2 anchors');
});

test('Rail: compact portrait and landscape keep all groups visible and the flyout clear of the trigger', async ({
  page: p,
}) => {
  for (const [width, height] of [
    [320, 632],
    [691, 375],
    [1280, 720],
  ]) {
    await p.setViewportSize({ width, height });
    await p.keyboard.press('v');
    for (const section of sections) await expect(group(p, section.id)).toBeInViewport({ ratio: 0.96 });
    await hold(p, 'brushes');
    const list = (await p.locator('#popover').boundingBox())!;
    const button = (await group(p, 'brushes').boundingBox())!;
    expect(list.x).toBeGreaterThan(button.x + button.width);
    expect(list.x + list.width).toBeLessThanOrEqual(width);
    expect(list.y).toBeGreaterThanOrEqual(0);
    expect(list.y + list.height).toBeLessThanOrEqual(height);
    await option(p, 'shaper').click();
    expect(await tool(p)).toBe('shaper');
    await p.keyboard.press('v');
  }
});
