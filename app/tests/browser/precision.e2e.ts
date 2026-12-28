import { expect, test, type Page, type Locator } from '@playwright/test';
import { openStudio, downloadProject, newGraph, card, pickOption } from './studio';
openStudio();
test.setTimeout(55000);
const root = (p: Page) => p.locator('#popover');
const main = (p: Page) => p.locator('#topbar [data-act=brand]');
const level = (p: Page, n: number) => p.locator(`[data-menu-level="${n}"]`);
const by = (p: Page, n: number, q: string) => level(p, n).locator(q).first();
async function unfold(row: Locator) {
  await row.hover();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  const id = await row.getAttribute('aria-controls');
  const child = row.page().locator('#' + id);
  await expect(child).toBeInViewport({ ratio: 0.96 });
  return child;
}
const command = (p: Page, n: number, act: string) => unfold(by(p, n, `[data-act="${act}"]`));
const choice = (p: Page, n: number, label: string) =>
  unfold(level(p, n).locator('button').filter({ hasText: label }).first());

test('Flyouts: first click, four mouse levels, sibling tracking and no activation of a hovered command', async ({
  page: p,
}) => {
  const before = (await downloadProject(p)).file.project.scenes.main.layers;
  await main(p).hover();
  await p.waitForTimeout(300);
  await expect(root(p)).toBeHidden();
  await main(p).click();
  await unfold(by(p, 0, '[data-v=Layer]'));
  await command(p, 1, 'add-menu');
  await command(p, 2, 'space-menu');
  await command(p, 3, 'block-menu');
  await expect(level(p, 4)).toContainText('Box');
  await by(p, 1, '[data-act=delete]').hover();
  await expect(level(p, 2)).toHaveCount(0);
  await expect(p.locator('#controls')).toHaveAttribute('data-id', 'r');
  await expect(p.locator('#modal')).toBeHidden();
  await unfold(by(p, 0, '[data-v=Animation]'));
  await command(p, 1, 'play-menu');
  await command(p, 2, 'loop');
  const speeds = await command(p, 3, 'speed');
  await speeds.locator('[data-act=set-speed][data-v="1.5"]').click();
  await expect(root(p)).toBeHidden();
  await main(p).click();
  await p.locator('#topbar [data-act=menu][data-v=Project]').hover();
  await expect(root(p)).toContainText('Rename project');
  await main(p).hover();
  await expect(root(p)).toContainText('Animation');
  await p.keyboard.press('Escape');
  await expect(root(p)).toBeHidden();
  const after = (await downloadProject(p)).file.project.scenes.main.layers;
  expect(after).toEqual(before);
});
test('Flyouts: arrow navigation returns focus; click-through is still supported on branches and leaves', async ({
  page: p,
}) => {
  await main(p).focus();
  await p.keyboard.press('Enter');
  await expect(main(p)).toHaveAttribute('aria-expanded', 'true');
  await p.keyboard.press('ArrowDown');
  const file = by(p, 0, '[data-v=File]');
  await expect(file).toBeFocused();
  await p.keyboard.press('ArrowRight');
  await expect(level(p, 1).locator('button:focus')).toHaveCount(1);
  await p.keyboard.press('ArrowRight');
  await expect(p.locator('#timecode')).toHaveText('00:00:02:00');
  await p.keyboard.press('ArrowLeft');
  await expect(file).toBeFocused();
  await p.keyboard.press('Escape');
  await expect(main(p)).toBeFocused();
  await expect(root(p)).toBeHidden();
  await main(p).click();
  await by(p, 0, '[data-v=Layer]').click();
  await by(p, 1, '[data-act=add-effect]').click();
  await by(p, 2, '[data-v=exposure]').click();
  await expect(root(p)).toBeHidden();
  await expect(p.locator('#controls')).toContainText('Exposure');
  await p.keyboard.press('Control+z');
  await expect(p.locator('#controls')).not.toContainText('Stops');
});
test('Flyouts: node groups, Wrangler, Add Node categories and the right-edge menu are navigable without extra clicks', async ({
  page: p,
}) => {
  await newGraph(p);
  const graph = p.locator('[aria-label="Node graph options"]:visible').first();
  await graph.click();
  await choice(p, 0, 'Network tools');
  await choice(p, 1, 'Node Wrangler');
  const tidy = await choice(p, 2, 'Align & arrange');
  await expect(tidy).toContainText('Arrange by flow');
  await tidy.locator('button').filter({ hasText: 'Arrange by flow' }).click();
  await expect(root(p)).toBeHidden();
  await expect(p.locator('[data-wire]')).toHaveCount(3);
  await card(p, 'math').locator('header strong').click();
  await graph.click();
  await choice(p, 0, 'Node Wrangler');
  await choice(p, 1, 'Switch, label');
  const picker = await choice(p, 2, 'Switch node type');
  await expect(picker.locator('[type=search]')).toBeVisible();
  await p.keyboard.press('Escape');
  await expect(card(p, 'math')).toHaveAttribute('data-selected', 'true');
  await graph.click();
  await p.locator('[data-node-add]:visible').first().hover();
  await expect(root(p).locator('[type=search]')).toBeVisible();
  await p.keyboard.press('Escape');
  await expect(p.locator('[data-wire]')).toHaveCount(3);
});
test('Flyouts: a graph member submenu only adds the new layer on an explicit choice', async ({ page: p }) => {
  await newGraph(p, 'r');
  await p.locator('#tabs [data-v=timeline]').click();
  const group = p.locator('#layer-list [data-graph-layer]');
  await group.click();
  const id = await group.getAttribute('data-l');
  const member = p.locator('#controls [data-act=node-members]');
  await member.click();
  const before = await p.locator('#layer-list [data-act=select-layer]').count();
  const list = await command(p, 0, 'node-new-member');
  await list.locator('[data-v$=":shape"]').hover();
  await p.waitForTimeout(300);
  await expect(p.locator('#layer-list [data-act=select-layer]')).toHaveCount(before);
  await expect(p.locator('#controls')).toHaveAttribute('data-id', id!);
  await list.locator('[data-v$=":shape"]').click();
  await expect(root(p)).toBeHidden();
  const layers = (await downloadProject(p)).file.project.scenes.main.layers;
  expect(layers.some((l) => l.type === 'shape' && l.folder === id)).toBe(true);
});
test('Flyouts: mixer Replace previews the insert list and preserves the slot until a leaf click', async ({
  page: p,
}) => {
  await p.locator('#tabs [data-v=edit]').click();
  await p.locator('[data-room=Mixer]').click();
  const slot = p.locator('[data-channel-rack] [data-slot="3"]').first();
  await p.getByLabel('Add effect to slot 3', { exact: true }).first().click();
  await p.locator('[data-add-insert=avEQ]').click();
  await p.getByLabel('Slot 3 menu', { exact: true }).first().click();
  const picker = await choice(p, 0, 'Replace');
  await expect(slot).toHaveAttribute('data-insert', 'avEQ');
  await picker.locator('[data-add-insert=avDelay]').click();
  await expect(slot).toHaveAttribute('data-insert', 'avDelay');
});
test('Flyouts: mouse on a narrow screen opens one stacked level and never cascades under a stationary pointer', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 375, height: 735 });
  await main(p).click();
  const anim = await unfold(by(p, 0, '[data-v=Animation]'));
  await expect(anim).toHaveAttribute('data-side', 'stack');
  await p.waitForTimeout(400);
  await expect(level(p, 2)).toHaveCount(0);
  const playback = await command(p, 1, 'play-menu');
  await playback.getByLabel('Back to parent menu').click();
  await expect(level(p, 2)).toHaveCount(0);
  await expect(anim.locator('[data-act=play-menu]')).toBeVisible();
  await p.keyboard.press('Escape');
});
test.describe('Touch navigation', () => {
  test.use({ hasTouch: true });
  test('Flyouts: tapping a branch and Back works without hover', async ({ page: p }) => {
    await p.setViewportSize({ width: 390, height: 844 });
    await main(p).tap();
    await by(p, 0, '[data-v=Layer]').tap();
    await by(p, 1, '[data-act=add-mask]').tap();
    await expect(level(p, 2)).toContainText('Rectangle');
    await level(p, 2).getByLabel('Back to parent menu').tap();
    await expect(level(p, 2)).toHaveCount(0);
    await by(p, 1, '[data-act=add-mask]').tap();
    await by(p, 2, '[data-v=Rectangle]').tap();
    await expect(root(p)).toBeHidden();
    expect(
      (await downloadProject(p)).file.project.scenes.main.layers.find((l) => l.id === 'r')!.masks[0].kind
    ).toBe('Rectangle');
  });
});
async function prefs(p: Page) {
  await p.keyboard.press('Control+,');
  const ui = p.locator('[data-preferences]');
  await ui.getByRole('button', { name: 'Cursors', exact: true }).click();
  return ui;
}
function pointer(page: Page) {
  return page.locator('#paper').evaluate((el) => getComputedStyle(el).cursor);
}
test('Pointers: size, tint, contrast, Cancel, reload, forced colors and System use the same live surface', async ({
  page: p,
}) => {
  const initial = await pointer(p);
  expect(initial).toContain('data:image/svg+xml');
  const dlg = await prefs(p);
  const set = async () => {
    await dlg.getByLabel('Cursor size · px', { exact: true }).fill('44');
    await dlg.getByLabel('Cursor accent hex', { exact: true }).fill('#38C4D8');
    await dlg.getByLabel('Cursor accent hex', { exact: true }).press('Enter');
    await dlg.getByLabel('Extra contrast', { exact: true }).click();
    await expect(dlg.getByLabel('Match interface accent', { exact: true })).toHaveAttribute(
      'aria-checked',
      'false'
    );
    await expect(dlg.locator('[data-cursor-samples] img').first()).toHaveAttribute('width', '44');
    await expect.poll(() => pointer(p)).toContain('%2338c4d8');
    expect(await pointer(p)).toContain('5 3, default');
  };
  await set();
  await dlg.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(() => pointer(p)).toBe(initial);
  await prefs(p);
  await set();
  const changed = await pointer(p);
  await dlg.getByRole('button', { name: 'OK', exact: true }).click();
  await p.reload();
  await expect(p.locator('#stage')).toHaveAttribute('aria-busy', 'false');
  await expect.poll(() => pointer(p)).toBe(changed);
  await p.emulateMedia({ forcedColors: 'active' });
  await expect.poll(() => pointer(p)).toBe('default');
  await p.emulateMedia({ forcedColors: 'none' });
  await expect.poll(() => pointer(p)).toBe(changed);
  await prefs(p);
  await pickOption(dlg.getByLabel('Cursor style', { exact: true }), 'System');
  await expect.poll(() => pointer(p)).toBe('default');
  await dlg.getByRole('button', { name: 'OK', exact: true }).click();
  await expect.poll(() => pointer(p)).toBe('default');
});
test('Pointers: a precision nib switches to a centered reticle, including with a small settings viewport', async ({
  page: p,
}) => {
  await p.locator('#canvas-tools [data-v=shape]').first().click();
  const pen = await pointer(p);
  expect(pen).toContain('10 10, crosshair');
  await p.setViewportSize({ width: 390, height: 844 });
  const dialog = await prefs(p);
  await pickOption(dialog.getByLabel('Cursor style', { exact: true }), 'Reticle');
  await expect.poll(() => pointer(p)).toContain('15 15, crosshair');
  const layout = await dialog
    .locator('article')
    .first()
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(layout).toBeLessThan(2);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(() => pointer(p)).toBe(pen);
});
