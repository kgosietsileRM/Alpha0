import { pickSettingValue, portable, pickOption, pickRadio } from './studio';
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// The portable app is also viewed inline, without same-origin storage, form
// submission, external assets or a server. All local edits must keep working.
if (!process.env.KINETIC_URL) {
  async function viewer(page: import('@playwright/test').Page) {
    const html = await readFile(portable, 'utf8');
    const faults: string[] = [];
    page.on('pageerror', (e) => faults.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') faults.push(m.text());
    });
    await page.route('**/*', (route) => {
      faults.push('Unexpected request: ' + route.request().url().slice(0, 120));
      return route.abort();
    });
    await page.setContent(
      '<iframe sandbox="allow-scripts" style="position:fixed;inset:0;width:100%;height:100%;border:none"></iframe>'
    );
    await page.locator('iframe').evaluate((el: HTMLIFrameElement, source) => {
      el.srcdoc = source;
    }, html);
    const app = page.frameLocator('iframe');
    await expect(app.locator('#stage')).toHaveAttribute('aria-busy', 'false');
    return { app, faults };
  }
  test('Personal tools, profiles, resize, mask painting and Apply work without storage or forms', async ({
    page,
  }) => {
    test.setTimeout(60000);
    const { app, faults } = await viewer(page);
    const button = (name: string) =>
      app.locator('#modal,[data-material-studio]').getByRole('button', { name, exact: true });
    await app.locator('#topbar [data-layout]').click();
    await app.locator('#popover [data-act=profiles]').click();
    await button('Illustration').click();
    const name = app.getByRole('textbox', { name: 'Profile name' });
    await name.fill('Paint');
    await name.press('Enter');
    await expect(app.locator('[data-preferences]')).toContainText('Session only');
    await button('OK').click();
    await app.locator('#topbar [data-command-tool=studio]').click();
    await button('Maximize window').click();
    await button('Create Denim material').click();
    await pickOption(app.locator('[data-material-studio] [aria-label="Map resolution"]'), '128');
    await button('Add layer mask').click();
    await button('Add gradient mask').click();
    await button('Paint mask').click();
    await button('Paint #ffffff').click();
    await app.locator('[data-map-proof]').click();
    await expect(app.locator('[data-material-inspector]')).toContainText('Strokes · 1');
    await button('Restore window').click();
    await button('Done').click();
    await app.locator('#timecode').click();
    const go = app.locator('#modal [name=val]');
    await go.fill('32');
    await go.press('Enter');
    await expect(app.locator('#timecode')).toHaveText('00:00:01:08');
    expect(faults).toEqual([]);
  });
  test('applies session preferences, plays the material study and opens inserts without local storage', async ({
    page,
  }) => {
    test.setTimeout(60000);
    const { app, faults } = await viewer(page);
    const ui = (s: string) => app.locator(`[aria-label="${s}"]:visible`);
    await ui('Studio preferences').click();
    const prefs = app.locator('[data-preferences]');
    await prefs.getByRole('button', { name: 'Appearance', exact: true }).click();
    await pickOption(prefs.locator('[data-setting=theme]'), 'Plum');
    await prefs.getByText('Apply', { exact: true }).click();
    await expect(prefs).toContainText('Applied for this session');
    await prefs.getByText('OK', { exact: true }).click();
    await expect(app.locator('html')).toHaveAttribute('data-theme', 'Plum');
    await app.locator('[data-act=brand]').click();
    await app.locator('#popover [data-act=tideglass]').click();
    await expect(ui('Scene navigator')).toContainText('Night sail');
    await expect(app.locator('[data-map]')).toHaveCount(8);
    await page.keyboard.press('Space');
    await expect(app.locator('#timecode')).not.toHaveText('00:00:00:00');
    await page.keyboard.press('Space');
    await app.locator('#tabs [data-v=edit]').click();
    await app.locator('[data-room=Mixer]').click();
    await pickOption(ui('Select mixer channel'), { label: 'Glass keys' });
    await app.locator('[data-slot="1"][data-insert=avEQ] button[aria-label^="Edit "]').click();
    await expect(app.locator('[data-plugin=avEQ]')).toBeVisible();
    await expect(app.locator('[data-spectrum]')).toBeAttached();
    expect(faults).toEqual([]);
  });
  test('moves, collapses and recalls drawing presets without local storage in the offline viewer', async ({
    page,
  }) => {
    const { app, faults } = await viewer(page);
    await app.locator('[data-act=brand]').click();
    await app.locator('#popover [data-act=orbit-garden]').click();
    await app.locator('[data-toolbox] [data-v=star]').click();
    await app.locator('#viewbar [data-act=ink-options]').click();
    const win = app.locator('#tool-palette'),
      field = win.getByLabel('Points', { exact: true }),
      grip = win.getByLabel('Move tool panel');
    await field.fill('19');
    await field.press('Enter');
    await win.getByLabel('Save tool preset').click();
    await win.getByLabel('Reset tool settings').click();
    await expect(field).not.toHaveValue('19');
    const prev = (await win.boundingBox())!;
    await grip.press('ArrowLeft');
    expect((await win.boundingBox())!.x).toBeCloseTo(prev.x - 8, 0);
    await win.getByLabel('Collapse tool settings').click();
    await expect(field).toHaveCount(0);
    await win.getByLabel('Expand tool settings').click();
    await win.getByLabel('Load preset 1').click();
    await expect(field).toHaveValue('19');
    await win.getByText('Done', { exact: true }).click();
    await expect(win).toHaveCount(0);
    expect(faults).toEqual([]);
  });
  test('places video, grades the clip and finds beat cues without network access in the scripts-only viewer', async ({
    page,
  }) => {
    const { app, faults } = await viewer(page);
    await app.locator('#tabs [data-v=edit]').click();
    await app.locator('#reel [aria-label="Add video"]').click();
    const form = app.locator('#modal');
    await form
      .locator('[type=file]')
      .setInputFiles(fileURLToPath(new URL('../media/park.webm', import.meta.url)));
    await pickRadio(form.locator('[name=mode]'), '"Linked rows"');
    await form.locator('[type=submit]').click();
    await expect(app.locator('#reel [data-clip-id]')).toHaveCount(3);
    await app.locator('[data-room=Effects]').click();
    await app.locator('#reel [data-add-fx=avGrade]').click();
    await expect(app.locator('#reel [data-insert=avGrade]')).toBeVisible();
    await app.locator('[data-room=Sync]').click();
    await pickOption(app.locator('#reel [aria-label="Signal source"]'), 'a');
    await app.locator('#reel [aria-label="Detect beats"]').click();
    await expect(app.locator('#reel [data-cue]').first()).toBeVisible();
    expect(faults).toEqual([]);
  });
  test('uses session layouts, local audition and an inline effect graph in a storage-blocked viewer', async ({
    page,
  }) => {
    const { app, faults } = await viewer(page);
    const ui = (s: string) => app.locator(`[aria-label="${s}"]:visible`);
    await app.locator('#tabs [data-v=edit]').click();
    await ui('Toggle left dock').click();
    await ui('Edit layouts').click();
    await expect(app.locator('[data-layout-manager]')).toContainText('Session only');
    await ui('Layout name').fill('Small desk');
    await ui('Layout name').press('Enter');
    await expect(ui('Edit layout manager')).toBeHidden();
    await app.locator('[data-room=Cut]').click();
    await app.locator('#reel [data-pane=media] [data-asset-tab=audio]').click();
    await ui('Preview Quick pass').click();
    await ui('Add sound at playhead').click();
    await app.locator('[data-room=Effects]').click();
    await app.locator('[data-add-fx=avDelay]').click();
    await app.locator('[data-rack-view=nodes]').click();
    await expect(app.locator('#reel [data-node-kind=avDelay]')).toBeVisible();
    await ui('Connect Audio Output').click();
    await expect(app.locator('[data-live-path=true]')).toBeVisible();
    await ui('Edit layouts').click();
    await ui('Load layout Small desk').click();
    await expect(app.locator('#reel')).toHaveAttribute('data-view', 'Cut');
    await expect(app.locator('[data-pane=media]')).toBeHidden();
    await expect(app.locator('[data-clip-id]')).toHaveCount(2);
    expect(faults).toEqual([]);
  });
  test('hides and restores the timeline in the scripts-only viewer', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 650 });
    const { app, faults } = await viewer(page);
    const panel = app.locator('#timeline');
    const before = await panel.boundingBox();
    await app.getByRole('button', { name: 'Hide timeline' }).click();
    await expect(panel).toBeHidden();
    await page.keyboard.press('ArrowRight');
    await app.getByRole('button', { name: 'Show timeline' }).click();
    await expect(app.locator('#timecode')).toHaveText('00:00:02:01');
    expect(await panel.boundingBox()).toEqual(before);
    expect(faults).toEqual([]);
  });
  test('changes the real scene end in the offline viewer by typing and by pulling a clip edge', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 645 });
    const { app, faults } = await viewer(page);
    const size = app.locator('#timeline-footer [data-act=extend-time]');
    await app.locator('#scene-end').click();
    const input = app.getByLabel('Seconds', { exact: true });
    await input.fill('2.75');
    await input.press('Enter');
    await expect(size).toContainText('66 frames');
    const r = (await app.locator('[data-clip=r] [data-trim=r]').boundingBox())!;
    const px = (await app.locator('#workbar').boundingBox())!.width / 66;
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 4 * px, y, { steps: 4 });
    await expect(app.locator('#playline output')).toContainText('70 frames');
    await page.mouse.up();
    await page.keyboard.press('End');
    await expect(app.locator('#timecode')).toHaveText('00:00:02:21');
    await page.keyboard.press('Control+z');
    await expect(size).toContainText('66 frames');
    await page.keyboard.press('Control+z');
    await expect(size).toContainText('144 frames');
    expect(faults).toEqual([]);
  });
  test('remembers the rail choices in memory when the embedded viewer blocks browser storage', async ({
    page,
  }) => {
    const { app, faults } = await viewer(page);
    const button = app.locator('[data-ink-group=shapes]');
    await button.click({ delay: 500 });
    await expect(app.locator('#stage')).toHaveAttribute('data-tool', 'select');
    await app.getByRole('menuitemradio', { name: 'Star Tool' }).click();
    await app.locator('[data-ink-group=lines]').click();
    await expect(button).toHaveAccessibleName('Star Tool');
    await button.click();
    await expect(app.locator('[data-ink-bar=star]')).toBeVisible();
    await expect(app.locator('#popover')).toBeHidden();
    expect(faults).toEqual([]);
  });
  test('selects, copies, paints and undoes an exposure with no storage or network in the scripts-only viewer', async ({
    page,
  }) => {
    const { app, faults } = await viewer(page);
    await app.locator('[data-act=brand]').click();
    await app.locator('#popover [data-act=orbit-garden]').click();
    const shelf = app.locator('[data-toolbox]');
    const canvas = app.locator('#preview');
    const draw = async () => {
      const b = (await canvas.boundingBox())!;
      await page.mouse.move(b.x + b.width * 0.25, b.y + b.height * 0.23);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.57, b.y + b.height * 0.65, { steps: 7 });
      await page.mouse.up();
    };
    await shelf.locator('[data-v=rectangle]').click();
    await draw();
    const image = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
    const before = await image(),
      rows = app.locator('#layer-list [data-act=select-layer]'),
      count = await rows.count();
    await shelf.locator('[data-act=art-mode][data-v=pixel]').click();
    await shelf.locator('[data-v=ovalSelect]').click();
    await draw();
    await expect(app.locator('#modal')).toBeHidden();
    await shelf.locator('[data-v=gradient]').click();
    await draw();
    await expect(app.locator('#modal')).toContainText('Convert to pixels?');
    await app.locator('#modal [type=submit]').click();
    await expect(rows).toHaveCount(count + 1);
    expect((await image()) === before).toBe(false);
    await page.keyboard.press('Control+z');
    await expect(rows).toHaveCount(count);
    expect((await image()) === before).toBe(true);
    await shelf.locator('[data-act=art-mode][data-v=vector]').click();
    await expect(app.locator('#stage')).toHaveAttribute('data-tool', 'rectangle');
    expect(faults).toEqual([]);
  });
  test('draws vectors, changes anchor geometry and merges blobs offline in the scripts-only viewer', async ({
    page,
  }) => {
    const { app, faults } = await viewer(page);
    await app.locator('[data-act=brand]').click();
    await app.locator('#popover [data-act=orbit-garden]').click();
    await expect(app.locator('[data-toolbox] [data-act=ink-tool]')).toHaveCount(23);
    const n = app.getByLabel('Points', { exact: true });
    await n.fill('10');
    await n.press('Enter');
    await expect(n).toHaveValue('10');
    const rows = app.locator('#layer-list [data-act=select-layer]');
    const old = await rows.count();
    await app.locator('[data-toolbox] [data-v=rectangle]').click();
    const r = (await app.locator('#preview').boundingBox())!;
    const drag = async (a: number, b: number) => {
      await page.mouse.move(r.x + r.width * a, r.y + r.height * 0.23);
      await page.mouse.down();
      await page.mouse.move(r.x + r.width * b, r.y + r.height * 0.58, { steps: 6 });
      await page.mouse.up();
    };
    await drag(0.17, 0.37);
    await expect(rows).toHaveCount(old + 1);
    await page.keyboard.press('Shift+=');
    await page.mouse.click(r.x + r.width * 0.25, r.y + r.height * 0.23);
    await expect(app.locator('[data-ink-inspector]')).toContainText('5 anchors');
    await page.keyboard.press('Shift+b');
    await drag(0.28, 0.4);
    await expect(app.locator('[data-ink-inspector=blob]')).toBeVisible();
    await expect(rows).toHaveCount(old + 1);
    expect(faults).toEqual([]);
  });
  test('poses linked 2D artwork and extends the clock offline without storage, downloads or external assets', async ({
    page,
  }) => {
    const { app, faults } = await viewer(page);
    await app.locator('[data-act=brand]').click();
    await app.locator('#popover [data-act=pocket-pals]').click();
    const picture = () => app.locator('#preview').evaluate((c: HTMLCanvasElement) => c.toDataURL());
    await expect(app.locator('#controls [data-control]')).toHaveCount(5);
    const start = await picture();
    await pickOption(app.locator('#controls select[aria-label=Expression]'), { label: 'Wink' });
    await expect.poll(async () => (await picture()) !== start).toBe(true);
    await app.locator('#controls [data-act=open-comp]').click();
    await app.locator('#layer-list [data-act=rig-toggle]').click();
    await app.locator('#canvas-tools [data-v=reach]').click();
    await expect(app.locator('[data-rig-bar]')).toContainText('IK');
    await app.locator('[data-rig-bar] [data-act=rig-toggle]').click();
    await app.locator('#monitor [data-act=scene-back]').click();
    await app.locator('[data-act=extend-time]').click();
    await app.locator('#modal [name=add]').fill('24');
    await app.locator('#modal [type=submit]').click();
    await expect(app.locator('[data-act=extend-time]')).toContainText('120 frames');
    expect(faults).toEqual([]);
  });
  test('Node mouse: a session-only button choice works in the graph and inside a group', async ({ page }) => {
    test.setTimeout(60000);
    const { app, faults } = await viewer(page);
    await app.locator('#column-head [data-act=add-menu]').click();
    await app.locator('#popover [data-v=nodes]').click();
    await app.locator('#tabs [data-v=nodes]').click();
    const grid = app.locator('#node-canvas');
    const prefs = app.locator('[data-preferences]');
    const button = (name: string) => prefs.getByRole('button', { name, exact: true });
    await expect(grid).toHaveAttribute('data-select-button', 'Left');
    await app.getByLabel('Studio preferences', { exact: true }).click();
    await button('Nodes').click();
    await pickOption(prefs.getByLabel('Box selection button', { exact: true }), 'Right');
    await button('Apply').click();
    await expect(prefs).toContainText('Applied for this session');
    await button('OK').click();
    const math = grid.locator('[data-node-kind=math]');
    async function selectMath() {
      await expect(grid).toHaveAttribute('data-select-button', 'Right');
      await expect(math).toBeInViewport();
      const b = (await math.boundingBox())!;
      const right = b.x + b.width;
      await page.mouse.move(right + 18, b.y - 16);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(right - 10, b.y + 14, { steps: 5 });
      await expect(grid.locator('[data-marquee=crossing]')).toBeVisible();
      await page.mouse.up({ button: 'right' });
      await expect(grid.locator('[data-node][data-selected]')).toHaveAttribute('data-node-kind', 'math');
      await expect(app.locator('#popover')).toBeHidden();
    }
    await selectMath();
    await page.keyboard.press('Control+g');
    await expect(grid.locator('[data-boundary]')).toHaveCount(2);
    await selectMath();
    expect(faults).toEqual([]);
  });
  test('keeps a drawing node local until an explicit output in the scripts-only viewer', async ({ page }) => {
    const { app, faults } = await viewer(page);
    await app.locator('#column-head [data-act=add-menu]').click();
    await app.locator('#popover [data-v=nodes]').click();
    await app.locator('#tabs [data-v=nodes]').click();
    const scene = () => app.locator('#preview').evaluate((c: HTMLCanvasElement) => c.toDataURL());
    const start = await scene();
    await app.locator('[data-node-add]').click();
    await app.locator('#popover').getByRole('button', { name: 'Drawing', exact: true }).click();
    await expect(app.locator('#popover [data-kind^=draw]')).toHaveCount(130);
    await app.locator('#popover [data-kind=drawPen]').click();
    const ins = app.locator('#node-properties');
    await expect(ins.locator('[data-drawing-preview=inspector]')).toBeVisible();
    const weight = ins.locator('[data-setting=weight]');
    await weight.fill('65');
    await weight.press('Enter');
    await ins.getByLabel('Expand drawing preview').click();
    await expect(ins.locator('dialog [data-grip="Handle 1"]')).toBeVisible();
    await ins.getByLabel('Close expanded drawing').click();
    await expect(ins).toContainText('No output connected');
    expect((await scene()) === start).toBe(true);
    await ins.getByRole('button', { name: 'Connect Image Output' }).click();
    await expect(app.locator('[data-node-kind=imageOut]')).toHaveCount(1);
    expect((await scene()) === start).toBe(false);
    await page.keyboard.press('Control+z');
    await expect(app.locator('[data-node-kind=imageOut]')).toHaveCount(0);
    expect((await scene()) === start).toBe(true);
    expect(faults).toEqual([]);
  });
  test('drives and bakes a graph in a scripts-only offline preview', async ({ page }) => {
    const { app, faults } = await viewer(page);
    await app.locator('#timecode').click();
    const frame = app.locator('#modal input[name=val]');
    await frame.fill('49');
    await frame.press('Enter');
    await expect(app.locator('#timecode')).toHaveText('00:00:02:01');
    await app.locator('#column-head [data-act=add-menu]').click();
    await app.locator('#popover [data-v=nodes]').click();
    await app
      .locator('#layer-list [data-l=r][data-act=select-layer]')
      .dragTo(app.locator('#layer-list [data-graph-layer]'));
    await app.locator('#tabs [data-v=nodes]').click();
    const field = app.locator('[data-node-kind=math] [data-setting=b]');
    await field.fill('120');
    await field.press('Enter');
    const x = app.locator('#controls [data-num=x]');
    await expect(x).not.toBeEditable();
    await app.getByLabel('Bake to keyframes').click();
    await app.locator('#modal [name=start]').fill('48');
    await app.locator('#modal [name=end]').fill('51');
    await app.locator('#modal [type=submit]').click();
    await expect(app.locator('#toast')).toContainText('Baked 4 keyframes');
    await expect(x).toBeEditable();
    await app.locator('#tabs [data-v=timeline]').click();
    await expect(app.locator('.lane[data-l=r][data-p=x] [data-key="50"]')).toBeVisible();
    await app.locator('#tabs [data-v=nodes]').click();
    await app.getByLabel('Graph presets').click();
    await app.locator('#popover button').filter({ hasText: 'Drifting clouds' }).click();
    await app.locator('#modal [type=submit]').click();
    const preview = app.locator('[data-field-preview]');
    const first = await preview.evaluate((c: HTMLCanvasElement) => c.toDataURL());
    await app.locator('#timeline-footer [data-act=step][data-v="1"]').click();
    expect(await preview.evaluate((c: HTMLCanvasElement) => c.toDataURL())).not.toBe(first);
    await app.getByLabel('Graph presets').click();
    await app.locator('#popover button').filter({ hasText: 'Styled geometry' }).click();
    await app.locator('#modal [type=submit]').click();
    const hex = app.locator('[data-node-kind=geometryProperties] [data-hex=stroke]');
    await hex.fill('#3f9');
    await hex.press('Enter');
    await expect(hex).toHaveValue('#33FF99');
    const out = app.locator('[data-node-kind=geometryOut]');
    await expect(out.locator('[data-setting=style]')).toHaveAttribute('data-value', 'As is');
    await expect(out.locator('[data-source-paint]')).toHaveAttribute('aria-label', /#33ff99/);
    const framePNG = () => app.locator('#preview').evaluate((c: HTMLCanvasElement) => c.toDataURL());
    const styled = await framePNG();
    await pickSettingValue(out.locator('[data-setting=style]'), 'Fill & stroke');
    await expect(out.locator('[data-color-field]')).toHaveCount(2);
    expect((await framePNG()) === styled).toBe(false);
    await pickSettingValue(out.locator('[data-setting=style]'), 'As is');
    expect((await framePNG()) === styled).toBe(true);
    await app.getByLabel('Graph presets').click();
    await app.locator('#popover button').filter({ hasText: 'Contour cloth' }).click();
    await app.locator('#modal [type=submit]').click();
    const properties = app.locator('#node-properties');
    await properties.getByLabel('Inspect Cloth', { exact: true }).click();
    await expect(properties.locator('[data-node-input=layer]')).toContainText('Rider');
    await properties.locator('[data-pick-pins]').click();
    const cut = (await app.locator('[data-cloth-contour]').boundingBox())!;
    await page.mouse.click(cut.x + cut.width * 0.05, cut.y + cut.height * 0.04);
    await expect(app.locator('#cloth-picker [role=status]')).toHaveText('Outside cloth contour');
    for (const u of [0.4, 0.6]) await page.mouse.click(cut.x + cut.width * u, cut.y + cut.height * 0.3);
    await expect(properties.locator('[data-pin-row]')).toHaveCount(2);
    await app.getByLabel('Finish pin editing').click();
    const bent = await framePNG();
    await app.locator('#timeline-footer [data-act=step][data-v="1"]').click();
    expect((await framePNG()) === bent).toBe(false);
    expect(faults).toEqual([]);
  });
}
