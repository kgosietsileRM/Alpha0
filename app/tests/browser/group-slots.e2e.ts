import { expect, test, type Page, type Locator } from '@playwright/test';
import { openStudio, card, socket, newGraph, changeNumber, downloadProject, saveFile, graphMenu, pickOption, comboValue } from './studio';

openStudio();
const input = (p: Page) => card(p, 'groupInput');
const output = (p: Page) => card(p, 'groupOutput');
const panel = (p: Page) => p.locator('#node-properties');
const grid = (p: Page) => p.locator('#node-canvas');
const selected = (p: Page) => p.locator('[data-node][data-selected]');
const wires = (p: Page) => p.locator('[data-wire]');
const named = (p: Page, name: string) => p.locator(`[aria-label="${name}"]:visible`).first();
const slot = (n: Locator, i: number) => n.locator('[data-group-slot] [data-socket]').nth(i);
const slots = (n: Locator) => n.locator('[data-group-slot]');
const nav = (p: Page) => p.locator('[data-definition]');
const blank = (p: Page) => grid(p).click({ position: { x: 11, y: 9 } });
const back = (p: Page) => named(p, 'Back to parent graph').click();
const submit = (p: Page) => p.locator('#modal [type=submit]').click();
async function text(p: Page, label: string, v: string) {
  const field = named(p, label);
  await field.fill(v);
  await field.press('Enter');
}
async function enter(p: Page) {
  await p.keyboard.press('Control+g');
  await expect(nav(p)).toBeVisible();
  await expect(p.locator('[data-boundary]')).toHaveCount(2);
  await expect(input(p)).toBeInViewport();
  await expect(output(p)).toBeInViewport();
  await expect(selected(p)).toHaveCount(0);
  await expect(p.locator('#modal [aria-modal]')).toHaveCount(0);
}
async function one(p: Page) {
  await newGraph(p, 'r');
  await card(p, 'math').locator('header strong').click();
  await expect(selected(p)).toHaveCount(1);
  const result = card(p, 'math').locator('[data-result=value] small');
  await expect(result).toBeVisible();
  const value = await result.textContent();
  await enter(p);
  return value!;
}
async function menu(p: Page, text: string) {
  await p.locator('#popover button').filter({ hasText: text }).first().click();
}
async function make(p: Page, side: 'inputs' | 'outputs', type: string, fromCard = false) {
  const word = side === 'inputs' ? 'input' : 'output';
  await named(p, fromCard ? 'Add group ' + word : 'Add ' + word + ' slot').click();
  const picker = p.locator(`[data-slot-picker=${side}]`);
  await expect(picker.locator('[data-slot-type]')).toHaveCount(16);
  await picker.locator(`[data-slot-type=${type}]`).click();
  await expect(picker).toHaveCount(0);
}
async function rect(el: Locator) {
  const r = await el.boundingBox();
  if (!r) throw Error('Missing graph target');
  return r;
}
async function drag(p: Page, a: Locator, b: Locator) {
  const start = await rect(a),
    end = await rect(b);
  await p.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await p.mouse.down();
  await p.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
  await p.mouse.up();
}

test('Groups: a boundary cut opens immediately, showing live traffic and metadata on blank selection', async ({
  page: p,
}) => {
  const before = await one(p);
  await expect(input(p).locator('[data-group-slot] span')).toHaveText(['A']);
  await expect(output(p).locator('[data-group-slot] span')).toHaveText(['Result']);
  await expect(wires(p)).toHaveCount(2);
  await expect(output(p).locator('[data-group-slot] small')).toHaveText(before);
  await expect(panel(p)).toContainText('Group Properties');
  await expect(named(p, 'Node name')).toHaveValue('Custom node 1');
  expect(await comboValue(named(p, 'Add Node category'))).toBe('Custom');
  await card(p, 'math').locator('header strong').click();
  await expect(panel(p).locator('[name=title]')).toHaveCount(0);
  await blank(p);
  await expect(named(p, 'Node name')).toBeInViewport();
  await named(p, 'Node name').fill('Cancel me');
  await named(p, 'Node name').press('Escape');
  await expect(nav(p)).toContainText('Custom node 1');
  await expect(named(p, 'Node name')).toHaveValue('Custom node 1');
  await back(p);
  const card1 = card(p, 'component');
  await expect(card1).toHaveAttribute('data-selected', 'true');
  await expect(card1.locator('[data-result] small')).toHaveText(before);
  await expect(wires(p)).toHaveCount(3);
  await p.keyboard.press('Shift+a');
  await menu(p, 'Custom');
  const entry = p.locator('#popover [data-custom]');
  await expect(entry).toHaveText('Custom node 1');
  await expect(entry.locator('[data-custom-icon]')).toBeVisible();
  await entry.click();
  await expect(p.locator('[data-instance]')).toHaveCount(2);
  await named(p, 'Edit custom network').click();
  await text(p, 'Node name', 'Steady shift');
  await pickOption(named(p, 'Add Node category'), 'Math');
  await text(p, 'Node description', 'Shared offset.');
  await text(p, 'Public input 1 name', 'Source');
  await text(p, 'Public output 1 name', 'Shifted');
  await p.keyboard.press('Escape');
  await expect(nav(p)).toHaveCount(0);
  await expect(p.locator('[data-instance] header strong')).toHaveText(['Steady shift', 'Steady shift']);
  await expect(p.locator('[data-instance] [data-result] span')).toHaveText(['Shifted', 'Shifted']);
  await expect(card1.locator('[data-result] small')).toHaveText(before);
  await expect(wires(p)).toHaveCount(3);
  await p.keyboard.press('Shift+a');
  await menu(p, 'Math');
  await expect(entry).toHaveText('Steady shift');
  await entry.hover();
  await expect(p.locator('#popover')).toContainText('Shared offset.');
});

test('Groups: drag from a blank socket, reorder, edit the default, remove and undo across both sides', async ({
  page: p,
}) => {
  const val = Number(await one(p));
  const b = socket(p, 'math', 'in', 'b');
  await drag(p, input(p).locator('[data-slot-new]'), b);
  await expect(wires(p)).toHaveCount(3);
  await expect(b).toHaveAttribute('data-wired', 'true');
  await expect(slots(input(p))).toHaveCount(2);
  expect(await comboValue(named(p, 'Public input 2 type'))).toBe('value');
  await text(p, 'Public input 2 name', 'Amount');
  await changeNumber(named(p, 'Default for Amount'), 7);
  await expect(output(p).locator('[data-group-slot] small')).toHaveText(String(val + 7));
  await named(p, 'Move input 2 up').click();
  await expect(named(p, 'Public input 1 name')).toHaveValue('Amount');
  await expect(slot(input(p), 0)).toHaveAttribute('data-wired', 'true');
  await pickOption(named(p, 'Public input 1 type'), 'image');
  expect(await comboValue(named(p, 'Public input 1 type'))).toBe('value');
  await expect(wires(p)).toHaveCount(3);
  await blank(p);
  await expect(named(p, 'Node name')).toBeInViewport();
  await expect(grid(p)).toBeFocused();
  await back(p);
  const n = card(p, 'component'),
    local = n.locator('[data-setting]');
  await expect(local).toHaveValue('7');
  await changeNumber(local, 20);
  await expect(n.locator('[data-result] small')).toHaveText(String(val + 20));
  await named(p, 'Edit custom network').click();
  await expect(slot(input(p), 0)).toHaveAttribute('data-wired', 'true');
  await named(p, 'Remove input 1').click();
  await expect(p.locator('#modal')).toContainText('Amount');
  await submit(p);
  await expect(wires(p)).toHaveCount(2);
  await expect(slots(input(p))).toHaveCount(1);
  await p.keyboard.press('Control+z');
  await expect(slots(input(p))).toHaveCount(2);
  await expect(output(p).locator('[data-group-slot] small')).toHaveText(String(val + 20));
  await back(p);
  await expect(local).toHaveValue('20');
  await expect(wires(p)).toHaveCount(3);
});

test('Groups: typed + slots can start unwired, then connect, fan out, disconnect and pass through', async ({
  page: p,
}) => {
  await one(p);
  await make(p, 'inputs', 'value', true);
  await expect(named(p, 'Public input 2 name')).toBeFocused();
  await text(p, 'Public input 2 name', 'Extra');
  await expect(slot(input(p), 1)).not.toHaveAttribute('data-wired', 'true');
  await expect(wires(p)).toHaveCount(2);
  await changeNumber(named(p, 'Default for Extra'), 8);
  await slot(input(p), 1).click();
  await socket(p, 'math', 'in', 'b').click();
  await expect(wires(p)).toHaveCount(3);
  await drag(p, slot(input(p), 1), socket(p, 'math', 'in', 'a'));
  await expect(wires(p)).toHaveCount(3);
  await expect(output(p).locator('[data-group-slot] small')).toHaveText('16');
  await blank(p);
  await make(p, 'outputs', 'value');
  await text(p, 'Public output 2 name', 'Raw');
  await expect(selected(p)).toHaveCount(0);
  await expect(slot(output(p), 1)).not.toHaveAttribute('data-wired', 'true');
  await drag(p, slot(input(p), 1), slot(output(p), 1));
  await expect(output(p).locator('[data-group-slot] small')).toHaveText(['16', '8']);
  await slot(output(p), 1).click();
  await expect(wires(p)).toHaveCount(3);
  await expect(slots(output(p))).toHaveCount(2);
  await drag(p, socket(p, 'math', 'out', 'value'), slot(output(p), 1));
  await expect(wires(p)).toHaveCount(4);
  await blank(p);
  await make(p, 'inputs', 'text');
  await text(p, 'Public input 3 name', 'Note');
  await pickOption(named(p, 'Public input 3 type'), 'color');
  await expect(slot(input(p), 2)).toHaveAttribute('data-signal', 'color');
  await drag(p, slot(input(p), 2), output(p).locator('[data-slot-new]'));
  await expect(slot(output(p), 2)).toHaveAttribute('data-signal', 'color');
  await expect(output(p).locator('[data-group-slot] small')).toHaveText(['16', '16', '#ffffff']);
  await back(p);
  await expect(card(p, 'component').locator('[data-result] small')).toHaveText(['16', '16', '#ffffff']);
  const { file } = await downloadProject(p);
  const d = file.project.nodeTypes![0];
  expect(d.inputs.map((v) => v.title)).toEqual(['A', 'Extra', 'Note']);
  expect(d.body.links).toHaveLength(5);
  expect(d.outputs.map((v) => v.type)).toEqual(['value', 'value', 'color']);
});

test('Groups: nested cuts, protected interface cards and unpack keep the parent cables working', async ({
  page: p,
}) => {
  const before = await one(p);
  await input(p).locator('header strong').click();
  await p.keyboard.press('Delete');
  await p.keyboard.press('Control+d');
  await expect(p.locator('[data-boundary]')).toHaveCount(2);
  const old = await rect(input(p));
  const title = input(p).locator('header strong');
  const at = await rect(title);
  await p.mouse.move(at.x + 19, at.y + 7);
  await p.mouse.down();
  await p.mouse.move(at.x + 31, at.y + 29, { steps: 7 });
  await p.mouse.up();
  expect((await rect(input(p))).y).toBeGreaterThan(old.y + 7);
  await p.keyboard.press('Control+a');
  await expect(selected(p)).toHaveCount(1);
  await enter(p);
  await expect(nav(p)).toContainText('Custom node 2');
  await expect(p.locator('[data-node]')).toHaveCount(3);
  await expect(wires(p)).toHaveCount(2);
  await expect(output(p).locator('[data-group-slot] small')).toHaveText(before);
  await text(p, 'Public input 1 name', 'Incoming');
  await text(p, 'Public output 1 name', 'Outgoing');
  const pack = await saveFile(p, () => graphMenu(p, 'Export custom node'));
  expect(pack.name).toMatch(/\.and$/);
  expect(JSON.parse(pack.buffer.toString()).types).toHaveLength(1);
  await back(p);
  await expect(nav(p)).toContainText('Custom node 1');
  await expect(wires(p)).toHaveCount(2);
  await expect(card(p, 'component').locator('[data-result] span')).toHaveText('Outgoing');
  await named(p, 'Custom nodes').click();
  await menu(p, 'Unpack nodes');
  await expect(card(p, 'math')).toBeVisible();
  await expect(wires(p)).toHaveCount(2);
  await expect(slots(input(p))).toHaveCount(1);
  await expect(output(p).locator('[data-group-slot] small')).toHaveText(before);
  await back(p);
  await expect(wires(p)).toHaveCount(3);
  await expect(card(p, 'component').locator('[data-result] small')).toHaveText(before);
});

test('Groups: left-drag on blank space inside a frame tracks direction and preserves normal right clicks', async ({
  page: p,
}) => {
  await newGraph(p);
  await card(p, 'math').locator('header strong').click();
  await p.keyboard.press('Control+j');
  await submit(p);
  const frame = p.locator('[data-frame-group]');
  await expect(frame).toBeVisible();
  await expect(nav(p)).toHaveCount(0);
  await expect(p.locator('[data-boundary]')).toHaveCount(0);
  await p.keyboard.press('f');
  await blank(p);
  const b = await rect(card(p, 'math')),
    f = await rect(frame);
  const left = b.x - 7,
    right = b.x + b.width + 7,
    top = b.y - 6,
    bottom = b.y + b.height + 6;
  expect(top).toBeGreaterThan(f.y);
  expect(right).toBeLessThan(f.x + f.width);
  const box = p.locator('[data-marquee]');
  // The top edge of this frame is crossed by a layer cable. Start in
  // its empty lower gutter, not in the invisible hit area of that wire.
  expect(await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, [left, bottom])).toBe(
    'node-canvas'
  );
  await p.mouse.move(left, bottom);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width / 2, top, { steps: 6 });
  await expect(box).toHaveAttribute('data-marquee', 'contained');
  await expect(selected(p)).toHaveCount(0);
  await p.mouse.move(right, top);
  await expect(selected(p)).toHaveCount(1);
  await p.mouse.up();
  await expect(p.locator('#popover')).toBeHidden();
  await blank(p);
  await p.mouse.move(right, bottom);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width - 3, b.y + b.height - 5, { steps: 5 });
  await expect(box).toHaveAttribute('data-marquee', 'crossing');
  await expect(selected(p)).toHaveAttribute('data-node-kind', 'math');
  await p.mouse.up();
  await expect(p.locator('#popover')).toBeHidden();
  await p.mouse.move(b.x + b.width / 2, b.y + 11);
  await p.mouse.down({ button: 'right' });
  await p.mouse.move(left - 40, top - 40, { steps: 6 });
  await expect(box).toHaveCount(0);
  await p.mouse.up({ button: 'right' });
  await expect(p.locator('#popover')).toContainText('Create custom node');
  await p.keyboard.press('Escape');
  await expect(wires(p)).toHaveCount(3);
  await p.mouse.click(left, bottom, { button: 'right' });
  await expect(p.locator('#popover [type=search]')).toBeVisible();
});

test('Groups: a secondary drag starting on a wire stays a wire interaction, never a marquee', async ({
  page: p,
}) => {
  await newGraph(p);
  await card(p, 'math').locator('header strong').click();
  const path = p.locator('[data-wire$=":a"] path').last();
  const at = await path.evaluate((el: SVGPathElement) => {
    const v = el.getPointAtLength(el.getTotalLength() / 2).matrixTransform(el.getScreenCTM()!);
    return { x: v.x, y: v.y, hit: !!document.elementFromPoint(v.x, v.y)?.closest('[data-wire]') };
  });
  expect(at.hit).toBe(true);
  await p.mouse.move(at.x, at.y);
  await p.mouse.down({ button: 'right' });
  await p.mouse.move(at.x + 264, at.y + 75, { steps: 9 });
  await expect(p.locator('[data-marquee]')).toHaveCount(0);
  await p.mouse.up({ button: 'right' });
  await expect(p.locator('#popover')).toBeHidden();
  await expect(selected(p)).toHaveAttribute('data-node-kind', 'math');
  // In Chromium the wire's own context menu handler disconnects on press.
  await expect(wires(p)).toHaveCount(2);
  await p.keyboard.press('Control+z');
  await expect(wires(p)).toHaveCount(3);
});

test('Groups: small screens can edit an empty interface without dragging or losing the graph', async ({
  page: p,
}) => {
  await newGraph(p);
  await grid(p).focus();
  await p.keyboard.press('Control+a');
  await enter(p);
  await p.setViewportSize({ width: 320, height: 595 });
  await expect(panel(p)).toBeHidden();
  await nav(p).getByRole('button', { name: 'Group properties' }).click();
  await expect(named(p, 'Node name')).toBeInViewport();
  await text(p, 'Node name', 'Pocket group');
  await make(p, 'inputs', 'value');
  await text(p, 'Public input 1 name', 'Push');
  const choose = named(p, 'Connect input Push');
  await choose.click();
  const port = await p.getByRole('option').filter({ hasText: 'Math · B' }).getAttribute('data-value');
  await p.keyboard.press('Escape');
  await pickOption(choose, port!);
  await expect(wires(p)).toHaveCount(4);
  await named(p, 'Close node properties').click();
  await p.setViewportSize({ width: 650, height: 350 });
  await nav(p).getByRole('button', { name: 'Group properties' }).click();
  await expect(named(p, 'Node name')).toBeInViewport();
  await make(p, 'outputs', 'value');
  await text(p, 'Public output 1 name', 'Next');
  const source = named(p, 'Connect output Next');
  await source.click();
  const key = await p.getByRole('option').filter({ hasText: 'Math · Result' }).getAttribute('data-value');
  await p.keyboard.press('Escape');
  await pickOption(source, key!);
  await expect(wires(p)).toHaveCount(5);
  await named(p, 'Close node properties').click();
  await p.setViewportSize({ width: 390, height: 844 });
  await back(p);
  await expect(card(p, 'component')).toContainText('Pocket group');
});

test('Groups: a crossing selection groups directly, undo restores the branch and Inspector can expose pins', async ({
  page: p,
}) => {
  await newGraph(p, 'r');
  const b = await rect(card(p, 'math'));
  await p.mouse.move(b.x + b.width + 20, b.y - 16);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width - 9, b.y + 18, { steps: 8 });
  await p.mouse.up();
  await expect(selected(p)).toHaveAttribute('data-node-kind', 'math');
  await enter(p);
  await p.keyboard.press('Control+z');
  await expect(nav(p)).toHaveCount(0);
  await expect(card(p, 'math')).toBeVisible();
  await expect(wires(p)).toHaveCount(3);
  await expect(p.locator('[data-instance]')).toHaveCount(0);
  await p.keyboard.press('Control+Shift+z');
  await expect(card(p, 'component')).toBeVisible();
  await card(p, 'component').locator('header strong').dblclick();
  await expect(nav(p)).toBeVisible();
  await card(p, 'math').locator('header strong').click();
  await named(p, 'Connect B').click();
  await menu(p, 'Expose as group input');
  await expect(slots(input(p))).toHaveCount(2);
  await expect(wires(p)).toHaveCount(3);
  await card(p, 'math').locator('header strong').click();
  await named(p, 'Expose Result as group output').click();
  await expect(slots(output(p))).toHaveCount(2);
  await expect(wires(p)).toHaveCount(4);
  await expect(output(p).locator('[data-group-slot] span')).toHaveText(['Result', 'Result 2']);
  await nav(p).getByRole('button', { name: 'Group properties' }).click();
  await expect(selected(p)).toHaveCount(0);
  await expect(named(p, 'Node name')).toBeInViewport();
  await back(p);
  await expect(wires(p)).toHaveCount(3);
  await expect(card(p, 'component').locator('[data-socket=in]')).toHaveCount(2);
});

test('Groups: Shift adds to an existing selection, and Esc cancels a left drag without adding a node', async ({
  page: p,
}) => {
  await newGraph(p);
  await card(p, 'set').locator('header strong').click();
  const b = await rect(card(p, 'math'));
  const kind = p.locator('[data-selected=true][data-node-kind=math]');
  await p.keyboard.down('Shift');
  await p.mouse.move(b.x - 19, b.y - 16);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width + 14, b.y + b.height + 9, { steps: 10 });
  await expect(selected(p)).toHaveCount(2);
  await expect(kind).toBeVisible();
  await p.mouse.up();
  await p.keyboard.up('Shift');
  await p.mouse.move(b.x + b.width + 17, b.y - 17);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width / 2, b.y + 15, { steps: 5 });
  await expect(selected(p)).toHaveCount(1);
  await expect(kind).toBeVisible();
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await expect(selected(p)).toHaveCount(2);
  await expect(p.locator('[data-marquee]')).toHaveCount(0);
  await expect(p.locator('#popover')).toBeHidden();
  await panel(p).getByRole('button', { name: 'Create custom node' }).click();
  await expect(nav(p)).toBeVisible();
  await expect(p.locator('[data-node]')).toHaveCount(4);
  await expect(slots(input(p))).toHaveCount(2);
  await expect(slots(output(p))).toHaveCount(0);
});
