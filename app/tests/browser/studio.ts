import { test, expect, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { ProjectFile } from '@/model/types';

// Use only the public UI. The same tests run on a dev server or the offline bundle.
export const portable = new URL(
  process.env.KINETIC_PORTABLE ?? '../../dist/portable/index.html',
  import.meta.url
);
const url = process.env.KINETIC_URL ?? portable.href;
export function openStudio() {
  let faults: string[];

  test.beforeEach(async ({ page }) => {
    faults = [];
    page.on('pageerror', (error) => faults.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') faults.push(message.text());
    });
    await page.goto(url);
    const start = page.getByRole('button', { name: /Animate, edit and compose/ });
    if (await start.isVisible()) await start.click();
    await expect(page.locator('#stage')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#timecode')).toHaveText('00:00:02:00');
    await expect(page.locator('#tracks [data-l=r][data-p=x]')).toBeVisible();
  });
  test.afterEach(() => {
    expect(faults).toEqual([]);
  });
}
export async function go(page: Page, frame: number) {
  await page.locator('#timecode').click();
  await page.locator('#modal [name=val]').fill(String(frame));
  await page.locator('#modal [type=submit]').click();
}
export async function drag(page: Page, locator: Locator, dx: number, dy: number) {
  const rect = await locator.boundingBox();
  if (!rect) throw Error('Drag target not visible');
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
}
export async function downloadProject(page: Page) {
  const ready = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const download = await ready;
  expect(download.suggestedFilename()).toMatch(/\.a0$/);
  const content = await readFile(await download.path());
  const file: ProjectFile = JSON.parse(content.toString('utf8'));
  return { file, content };
}

// Node Graph lives in the timeline panel; every workflow below uses public
// commands, real drag targets and browser file inputs, not the evaluator API.
export function card(page: Page, kind: string) {
  return page.locator(`[data-node-kind="${kind}"]`).first();
}
export function socket(page: Page, kind: string, side: 'in' | 'out', port: string) {
  return card(page, kind).locator(`[data-socket="${side}"][data-port="${port}"]`);
}
export async function connectSockets(page: Page, kind: string, port: string, target: string, input: string) {
  const from = socket(page, kind, 'out', port),
    to = socket(page, target, 'in', input);
  await from.click();
  await to.click();
  await expect(to).toHaveAttribute('data-wired', 'true');
}
export async function newGraph(page: Page, ...ids: string[]) {
  await page.locator('#column-head [data-act=add-menu]').click();
  await page.locator('#popover [data-act=new-layer][data-v=nodes]').click();
  const graph = page.locator('#layer-list [data-graph-layer]');
  await expect(graph).toContainText('Node Graph 01');
  for (const id of ids) {
    const row = page.locator(`#layer-list [data-act="select-layer"][data-l="${id}"]`);
    await row.dragTo(graph);
    await expect(row).toHaveAttribute('data-folder', (await graph.getAttribute('data-l'))!);
  }
  await page.locator('#tabs [data-v=nodes]').click();
  await expect(page.locator('#node-canvas')).toBeVisible();
  await expect(page.locator('[data-wire]')).toHaveCount(3);
  await expect(page.locator('[data-member]')).toHaveCount(ids.length);
}
/** Drive a custom Select (wrap carries data-setting) by option value. */
export async function pickSettingValue(el: Locator, value: string) {
  await el.locator(':scope > button').click();
  await el.locator(`[role="option"][data-value="${value}"]`).click();
}
export async function changeNumber(field: Locator, n: number) {
  await field.fill(String(n));
  await field.press('Enter');
}
export async function addNode(page: Page, name: string, kind: string) {
  await page.keyboard.press('Shift+a');
  await page.locator('#popover [type=search]').fill(name);
  await page.locator(`#popover [data-kind=${kind}]`).click();
  const box = await page.locator('#node-canvas').boundingBox();
  if (!box) throw Error('Node canvas not visible');
  const placed = await page.locator('[data-node-kind]').count();
  await page.locator('#node-canvas').click({ position: { x: Math.min(box.width - 60, 180 + (placed % 3) * 220), y: 80 + (Math.floor(placed / 3) % 2) * 200 } });
  await expect(card(page, kind)).toBeVisible();
}
export async function graphMenu(page: Page, name: string) {
  await page.locator('#modebar [aria-label="Node graph options"]').click();
  const groups: Record<string, string> = {
    'Styled geometry': 'Animation & image',
    'Comet trail': 'Animation & image',
    'Image treatment': 'Animation & image',
    'Drawing arm': 'Animation & image',
    'Orbiting stars': 'Animation & image',
    'Opal study': 'Fields & materials',
    'Contour cloth': 'Physics',
    'Bouncing body': 'Physics',
    'Firefly enclosure': 'Physics',
    'Shaped smoke': 'Volume',
    'Ember plume': 'Volume',
    'Ink vortex': 'Fluids',
    'Orbital array': '3D Scene & rigs',
  };
  if (groups[name]) await page.getByRole('menuitem', { name: groups[name] }).click();
  await page.locator('#popover button').filter({ hasText: name }).click();
}
export async function preset(page: Page, name: string) {
  await page.locator('#modebar [aria-label="Graph presets"]').click();
  const groups: Record<string, string> = {
    'Styled geometry': 'Animation & image',
    'Comet trail': 'Animation & image',
    'Image treatment': 'Animation & image',
    'Drawing arm': 'Animation & image',
    'Orbiting stars': 'Animation & image',
    'Opal study': 'Fields & materials',
    'Contour cloth': 'Physics',
    'Bouncing body': 'Physics',
    'Firefly enclosure': 'Physics',
    'Shaped smoke': 'Volume',
    'Ember plume': 'Volume',
    'Ink vortex': 'Fluids',
    'Orbital array': '3D Scene & rigs',
  };
  if (groups[name]) await page.getByRole('menuitem', { name: groups[name] }).click();
  await page.locator('#popover button').filter({ hasText: name }).click();
  await page.locator('#modal [type=submit]').click();
}
export async function saveFile(page: Page, action: () => Promise<void>) {
  const pending = page.waitForEvent('download');
  await action();
  const file = await pending;
  return { buffer: await readFile(await file.path()), name: file.suggestedFilename() };
}

// Hash raw RGBA, not a screenshot of the UI or the playhead label.
export async function canvasState(canvas: Locator) {
  return canvas.evaluate((c: HTMLCanvasElement) => {
    const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let hash = 0,
      visible = 0;
    for (let i = 0; i < data.length; i++) {
      hash = Math.imul(hash ^ data[i], 16777619);
      if (i % 4 === 3 && data[i] > 5) visible++;
    }
    return { hash, visible };
  });
}
export async function sceneFile(page: Page, format: 'png' | 'wav') {
  await page.keyboard.press('Control+m');
  await page.locator('[data-export-panel] [name=format]').selectOption(format);
  return (await saveFile(page, () => page.locator('[data-export-panel] [type=submit]').click())).buffer;
}

// Docks are single-panel. Use the rail rather than reaching into hidden inspector controls.
export async function inspect(p: Page, id: string) {
  const button = p.locator(`[data-act=dock-panel][data-v="${id}"]`);
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  await expect(p.locator(`#controls [data-section="${id}"]`)).toBeVisible();
}
