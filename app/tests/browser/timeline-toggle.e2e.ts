import { expect, test, type Page } from '@playwright/test';
import { downloadProject, drag, newGraph, openStudio } from './studio';

openStudio();
const toggle = (page: Page) => page.locator('#topbar button[aria-controls=timeline]');
const height = (page: Page, id: string) =>
  page.locator('#' + id).evaluate((e: HTMLElement) => e.offsetHeight);
async function checkTimeline(page: Page, visible: boolean) {
  await expect(toggle(page)).toBeVisible();
  await expect(toggle(page)).toHaveAccessibleName(visible ? 'Hide timeline' : 'Show timeline');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', String(visible));
  await expect(page.locator('#timeline')).toBeVisible({ visible });
}

test('Timeline button: preserves the divider, zoom, scroll, selection and docks', async ({ page }) => {
  await checkTimeline(page, true);
  const original = await height(page, 'timeline');
  await drag(page, page.locator('#hgrip'), 0, -78);
  const resized = await height(page, 'timeline');
  expect(resized).toBeGreaterThan(original + 70);
  await page.locator('.lane[data-l=s] [data-cel="24"]').click();
  await page.keyboard.press('=');
  await page.keyboard.press('=');
  const lanes = page.locator('#lanes');
  await lanes.evaluate((el) => (el.scrollLeft = el.scrollWidth));
  const view = () => lanes.evaluate((el) => [el.scrollLeft, el.scrollWidth, el.clientHeight]);
  const before = await view();
  expect(before[0]).toBeGreaterThan(0);
  const selection = await page.locator('#timeline-footer').textContent();
  const paper = await height(page, 'paper');
  await toggle(page).click();
  await checkTimeline(page, false);
  await expect(page.locator('#hgrip')).toBeHidden();
  for (const id of ['workbench', 'library', 'inspector', 'monitor']) {
    const dock = await page
      .locator('#' + id)
      .evaluate((e) => (e.closest<HTMLElement>('[data-studio-pane]') ?? (e as HTMLElement)).offsetHeight);
    expect(dock).toBe(await height(page, 'studio'));
  }
  expect(await height(page, 'paper')).toBeGreaterThan(paper);
  await expect(page.locator('#timecode')).toHaveText('00:00:01:00');
  await toggle(page).click();
  await checkTimeline(page, true);
  await expect(page.locator('#hgrip')).toBeVisible();
  expect(await height(page, 'timeline')).toBe(resized);
  expect(await view()).toEqual(before);
  await expect(page.locator('#layer-list [data-act=select-layer][data-l=s]')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.locator('#timeline-footer')).toHaveText(selection!);
  await expect(page.locator('#appbuttons [data-act=undo]')).toBeDisabled();
});

test('Timeline button: allows playback and drawing on the taller canvas', async ({ page }) => {
  await toggle(page).click();
  await page.keyboard.press('Space');
  await expect(page.locator('#timecode')).not.toHaveText('00:00:02:00');
  await checkTimeline(page, false);
  await toggle(page).click();
  await expect(page.locator('#transport [data-act=play]')).toHaveAccessibleName('Pause');
  await page.keyboard.press('Space');
  await page.locator('.lane[data-l=s] [data-cel="24"]').click();
  await toggle(page).click();
  await page.keyboard.press('F7');
  await drag(page, page.locator('#paper'), 71, 30);
  await checkTimeline(page, false);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#timecode')).toHaveText('00:00:01:01');
  await toggle(page).click();
  await expect(page.locator('#stage')).toHaveAttribute('data-tool', 'brush');
  await expect(page.locator('.lane[data-l=s] [data-cel="24"]')).toContainText('09');
  await expect(page.locator('#head')).toBeInViewport();
  const { file } = await downloadProject(page);
  const scarf = file.project.scenes.main.layers.find((l) => l.id === 's')!;
  expect(scarf.drawings![9].strokes.length).toBeGreaterThan(0);
});

test('Timeline button: maximizing either panel is temporary and never strands the editor', async ({
  page,
}) => {
  await toggle(page).press('Enter');
  await checkTimeline(page, false);
  await page.keyboard.press('Tab');
  await checkTimeline(page, true);
  await expect(page.locator('#workbench')).toBeHidden();
  await page.keyboard.press('Tab');
  await checkTimeline(page, false);
  await expect(page.locator('#workbench')).toBeVisible();
  await page.keyboard.press('`');
  await expect(page.locator('#library')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#library')).toBeVisible();
  await checkTimeline(page, false);
  await page.keyboard.press('`');
  await toggle(page).click();
  await checkTimeline(page, true);
  await expect(page.locator('#inspector')).toBeVisible();
  await page.keyboard.press('Tab');
  await toggle(page).click();
  await checkTimeline(page, false);
  await expect(page.locator('#inspector')).toBeVisible();
  await page.keyboard.press('Control+f');
  await expect(page.locator('#l-query')).toBeFocused();
  await checkTimeline(page, true);
});

test('Timeline button: respects saved, closed and reset panels and the View menu', async ({ page }) => {
  const layout = async (action: string) => {
    await page.locator('#topbar [data-act=workspaces]').click();
    await page.locator(`#popover [data-act=${action}]`).click();
  };
  const initial = await height(page, 'timeline');
  await drag(page, page.locator('#hgrip'), 0, 60);
  const custom = await height(page, 'timeline');
  await page.locator('#library [data-act=dock-close]').click();
  await toggle(page).click();
  await expect(page.locator('#library')).toBeHidden();
  await layout('save-workspace');
  await expect(page.locator('#toast')).toContainText('Workspace saved');
  await layout('reset-layout');
  await checkTimeline(page, true);
  expect(await height(page, 'timeline')).toBe(initial);
  await expect(page.locator('#library')).toBeVisible();
  await layout('load-workspace');
  await checkTimeline(page, false);
  await expect(page.locator('#library')).toBeHidden();
  await page.locator('[data-act=brand]').click();
  await page.locator('#popover [data-v=View]').click();
  await page.getByRole('menuitem', { name: 'Show timeline' }).click();
  await checkTimeline(page, true);
  expect(await height(page, 'timeline')).toBe(custom);
  await page.keyboard.press('Control+k');
  await page.locator('#hot-search').fill('toggle timeline');
  await page.locator('#hot-search').press('Enter');
  await checkTimeline(page, false);
});

test('Timeline button: keeps all six views and the node camera, follows a changed frame on reveal', async ({
  page,
}) => {
  for (const [i, mode] of ['timeline', 'comp', 'dope', 'graph', 'sheet'].entries()) {
    await toggle(page).click();
    await page.keyboard.press(String(i + 1));
    await checkTimeline(page, true);
    await toggle(page).click();
    if (mode === 'sheet') await page.keyboard.press('End');
    await toggle(page).click();
    await expect(page.locator(`#tabs [data-v=${mode}]`)).toHaveAttribute('aria-pressed', 'true');
    if (mode === 'graph') await expect(page.locator('#graph [data-key="48"][data-props=x]')).toBeVisible();
  }
  await expect(page.locator('.xs-row.on')).toHaveAttribute('data-xf', '143');
  await expect(page.locator('.xs-row.on')).toBeInViewport();
  await page.keyboard.press('1');
  await newGraph(page);
  const canvas = page.locator('#node-canvas');
  await page.keyboard.press('=');
  const camera = await canvas.getAttribute('style');
  await toggle(page).click();
  await page.keyboard.press('Shift+a');
  await expect(page.locator('#popover')).toBeHidden();
  await toggle(page).click();
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('style', camera!);
  await expect(page.locator('[data-wire]')).toHaveCount(3);
});

test.describe('Touch', () => {
  test.use({ hasTouch: true });
  test('Timeline button: stays reachable with a long title and after rotating a phone', async ({ page }) => {
    await page.locator('#projectbar [data-act=menu]').click();
    await page.locator('#popover [data-act=rename-project]').click();
    await page.locator('#modal [name=val]').fill('Sunset Run — Long title for a small screen');
    await page.locator('#modal [type=submit]').click();
    for (const width of [1271, 1011, 811, 661, 521, 390, 320]) {
      await page.setViewportSize({ width, height: 820 });
      const box = (await toggle(page).boundingBox())!;
      const title = (await page.locator('#projectbar').boundingBox())!;
      expect(title.x + title.width).toBeLessThanOrEqual(box.x);
      expect(box.x + box.width).toBeLessThan(width);
      await toggle(page).tap();
      await checkTimeline(page, false);
      await toggle(page).tap();
      await checkTimeline(page, true);
    }
    await toggle(page).tap();
    await page.locator('[data-act=dock-panel][data-v=transform]').tap();
    await expect(page.locator('#inspector')).toBeVisible();
    await page.locator('#inspector [data-act=dock-close]').tap();
    await page.setViewportSize({ width: 720, height: 375 });
    await checkTimeline(page, false);
    await toggle(page).tap();
    await expect(page.locator('#lanes')).toBeInViewport();
    await expect(page.locator('#head')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(720);
  });
});
