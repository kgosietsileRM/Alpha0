import { test, expect, type Page, type Locator } from '@playwright/test';
import { openStudio, drag, downloadProject, canvasState, pickOption } from './studio';
openStudio();
const rail = (p: Page, v: string) => p.locator(`[data-viewport-divider=${v}]`);
const panel = (p: Page) => p.locator('#space-panel');
const canvases = (p: Page) => panel(p).locator('canvas');
async function rect(el: Locator) {
  return (await el.boundingBox())!;
}
async function width(el: Locator) {
  return Math.round((await rect(el)).width);
}
async function height(el: Locator) {
  return Math.round((await rect(el)).height);
}
async function open(p: Page) {
  await p.getByLabel('Open 3D views').click();
  await panel(p).locator('[data-act=space-block][data-v=Box]').click();
  await expect(canvases(p)).toHaveCount(2);
}
async function aligned(p: Page) {
  await expect
    .poll(() =>
      canvases(p).evaluateAll((all) =>
        all.every((c) => {
          const el = c as HTMLCanvasElement;
          const s = Math.min(devicePixelRatio, 1.5);
          return (
            el.width === Math.round(el.clientWidth * s) &&
            el.height === Math.round(el.clientHeight * s) &&
            el.clientWidth >= 164 &&
            el.clientHeight >= 57
          );
        })
      )
    )
    .toBeTruthy();
}
async function menu(p: Page, name: string) {
  await p.getByLabel('3D view tools', { exact: true }).click();
  await p.locator('#popover [data-act=space-arrange]').filter({ hasText: name }).click();
}

test('Viewport dividers: change split and stacked sizes, resize the actual canvases, cancel and restore without edits', async ({
  page: p,
}) => {
  await open(p);
  const before = (await downloadProject(p)).file.project;
  const proof = p.locator('#preview'),
    hash = (await canvasState(proof)).hash;
  const left = canvases(p).first(),
    right = canvases(p).last(),
    a = await width(left),
    b = await width(right);
  const x = rail(p, 'x');
  await expect(x).toHaveAttribute('aria-orientation', 'vertical');
  await drag(p, x, 66, 3);
  await expect.poll(() => width(left)).toBe(a + 66);
  expect(await width(right)).toBe(b - 66);
  await aligned(p);
  await x.press('Shift+ArrowLeft');
  await expect.poll(() => width(left)).toBe(a + 65);
  const at = await rect(x);
  await p.mouse.move(at.x + 7, at.y + 33);
  await p.mouse.down();
  await p.mouse.move(at.x - 76, at.y + 36);
  await expect.poll(() => width(left)).toBeLessThan(a);
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await expect.poll(() => width(left)).toBe(a + 65);
  await menu(p, 'Stacked split');
  const y = rail(p, 'y'),
    ht = await height(left);
  await expect(y).toHaveAttribute('aria-orientation', 'horizontal');
  await drag(p, y, 22, -30);
  await expect.poll(() => height(left)).toBe(ht - 30);
  await aligned(p);
  await menu(p, 'Equalize viewports');
  await expect.poll(() => height(left)).toBe(ht);
  await menu(p, 'Side-by-side split');
  await expect.poll(() => width(left)).toBe(a + 65);
  await x.dblclick();
  await expect.poll(() => width(left)).toBe(a);
  expect((await canvasState(proof)).hash).toEqual(hash);
  expect((await downloadProject(p)).file.project).toEqual(before);
});

test('Viewport dividers: quad junction, independent bars, limits, maximize, cross-mode ratios, reload and transform after resize', async ({
  page: p,
}) => {
  await open(p);
  const hit = canvases(p).first();
  const split = await width(hit);
  await drag(p, rail(p, 'x'), -41, 0);
  await p.getByLabel('Quad view').click();
  await expect(canvases(p)).toHaveCount(4);
  await pickOption(p.getByLabel('Viewport 3'), 'Front');
  const h = await height(hit);
  const center = rail(p, 'xy');
  await drag(p, center, 45, -18);
  await expect.poll(() => width(hit)).toBe(split + 45);
  expect(await height(hit)).toBe(h - 18);
  expect(await width(canvases(p).nth(2))).toBe(split + 45);
  expect(await height(canvases(p).nth(1))).toBe(h - 18);
  await aligned(p);
  const sx = rail(p, 'x'),
    sy = rail(p, 'y');
  await sx.press('ArrowLeft');
  await sy.press('ArrowDown');
  await expect.poll(() => width(hit)).toBe(split + 35);
  expect(await height(hit)).toBe(h - 8);
  await p.getByLabel('Enlarge Front view').click();
  await expect(canvases(p)).toHaveCount(1);
  await expect(center).toHaveCount(0);
  await p.getByLabel('Restore layout', { exact: true }).click();
  await expect.poll(() => width(hit)).toBe(split + 35);
  await p.getByLabel('Split view').click();
  await expect.poll(() => width(hit)).toBe(split - 41);
  await p.getByLabel('Quad view').click();
  await expect.poll(() => width(hit)).toBe(split + 35);
  await center.press('Home');
  await aligned(p);
  await center.press('End');
  await aligned(p);
  await center.dblclick();
  await expect.poll(() => height(hit)).toBe(h);
  await drag(p, center, 35, -8);
  await aligned(p);
  const before = (await downloadProject(p)).file.project;
  await drag(p, p.getByLabel('Front viewport'), 24, 4);
  expect((await downloadProject(p)).file.project).not.toEqual(before);
  await p.reload();
  await expect(p.locator('#stage')).toHaveAttribute('aria-busy', 'false');
  await open(p);
  await expect.poll(() => width(hit)).toBe(split - 41);
  await p.getByLabel('Quad view').click();
  await expect.poll(() => width(hit)).toBe(split + 35);
  await aligned(p);
});
