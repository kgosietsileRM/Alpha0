import { test, expect } from '@playwright/test';
import { drag, openStudio, comboValue } from './studio';

openStudio();

test('Mobile studio: compact navigation opens full-width tool, asset, and inspector sheets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const bar = page.getByRole('navigation', { name: 'Mobile studio navigation' });
  await expect(bar).toBeVisible();
  await expect(bar.locator('[data-mobile-action]')).toHaveCount(7);
  await expect(page.locator('#topbar [data-mobile-header]')).toBeVisible();
  const home = page.locator('#topbar [data-mobile-header] button[aria-label="Home"]');
  await expect(home).toBeVisible();
  await expect(home.locator('svg')).toHaveClass(/logo/);
  await expect(
    page.locator('#topbar [data-mobile-header]').getByRole('button', { name: 'Undo' })
  ).toBeVisible();
  await expect(
    page.locator('#topbar [data-mobile-header]').getByRole('button', { name: 'Redo' })
  ).toBeVisible();
  const headerWidth = await page.locator('#topbar [data-mobile-header]').evaluate((el) => ({
    width: el.clientWidth,
    content: el.scrollWidth,
  }));
  expect(headerWidth.content).toBeLessThanOrEqual(headerWidth.width + 1);
  await expect(page.locator('[data-rail=left]')).toBeHidden();
  await expect(page.locator('[data-rail=right]')).toBeHidden();

  const sizes = await bar.locator('[data-mobile-action]').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { width, height } = button.getBoundingClientRect();
      return { width, height };
    })
  );
  expect(sizes.every((size) => size.width >= 44 && size.height >= 44)).toBe(true);

  const library = page.locator('#library');
  const drawerFitsAboveBar = async () => {
    const box = (await library.boundingBox())!;
    const navBox = (await bar.boundingBox())!;
    expect(box.x).toBeCloseTo(0, 0);
    expect(box.width).toBeCloseTo(390, 0);
    expect(box.y + box.height).toBeLessThanOrEqual(navBox.y + 1);
  };

  await bar.locator('[data-mobile-action=tools]').tap();
  await expect(library).toBeVisible();
  await expect(library).toHaveAttribute('data-toolbox', '');
  await drawerFitsAboveBar();
  await bar.locator('[data-mobile-action=tools]').tap();
  await expect(library).toBeHidden();

  const layers = bar.locator('[data-mobile-action=layers]');
  await expect(layers).toBeVisible();
  await layers.tap();
  const layerPanel = page.locator('[data-mobile-layer-panel]');
  await expect(layerPanel).toBeVisible();
  await expect(layerPanel.getByLabel('Search layers')).toBeVisible();
  await expect(page.locator('#popover')).toBeHidden();
  await layerPanel.getByRole('button', { name: 'Close layers panel' }).click();
  await expect(layerPanel).toBeHidden();

  await bar.locator('[data-mobile-action=assets]').tap();
  await expect(library).toBeVisible();
  await expect(library).not.toHaveAttribute('data-toolbox', '');
  const assetTabs = page.getByRole('tablist', { name: 'Assets' });
  const projectTab = assetTabs.locator('[data-asset-tab=project]');
  await expect(projectTab.locator('span')).toBeHidden();
  await expect(projectTab.locator('svg')).toBeVisible();
  await expect(assetTabs.getByRole('tab')).toHaveCount(7);
  const assetActionSizes = await page.locator('#library-head > .btn').evaluateAll((buttons) =>
    buttons.map((button) => {
      const box = button.getBoundingClientRect();
      const icon = button.querySelector('svg')?.getBoundingClientRect();
      return { width: box.width, height: box.height, icon: icon?.width ?? 0 };
    })
  );
  expect(assetActionSizes.length).toBeGreaterThan(0);
  expect(assetActionSizes.every(({ width, height, icon }) => width >= 34 && height >= 34 && icon >= 20)).toBe(
    true
  );
  await drawerFitsAboveBar();
  await bar.locator('[data-mobile-action=assets]').tap();
  await expect(library).toBeHidden();

  const inspector = page.locator('#inspector');
  await bar.locator('[data-mobile-action=inspector]').tap();
  await expect(inspector).toBeVisible();
  const sections = inspector.getByRole('navigation', { name: 'Inspector sections' });
  await expect(sections.locator('button span')).toHaveCount(0);
  const easing = sections.getByRole('button', { name: 'Easing', exact: true });
  await expect(easing).toBeVisible();
  await easing.tap();
  await expect(easing).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#controls [data-section=easing]')).toBeVisible();
  const inspectorBox = (await inspector.boundingBox())!;
  const navBox = (await bar.boundingBox())!;
  expect(inspectorBox.y + inspectorBox.height).toBeLessThanOrEqual(navBox.y + 1);
  await bar.locator('[data-mobile-action=inspector]').tap();
  await expect(inspector).toBeHidden();
});

test('Mobile canvas header swaps quick properties for frequent tool groups', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const tools = page.getByRole('navigation', { name: 'Canvas quick tools' });
  await expect(tools).toBeVisible();
  const properties = page.locator('#viewbar [data-quick-tool]');
  await expect(properties).toBeVisible();
  await expect(page.locator('#viewbar [data-mode-switch]')).toBeHidden();
  await expect(tools.locator('button')).toHaveCount(8);
  const toolsBox = (await tools.boundingBox())!;
  const propertiesBox = (await properties.boundingBox())!;
  expect(propertiesBox.x).toBeGreaterThanOrEqual(toolsBox.x + toolsBox.width - 1);
  const toolSizes = await tools.locator('button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { width, height } = button.getBoundingClientRect();
      return { width, height };
    })
  );
  expect(toolSizes.every((size) => size.width >= 44 && size.height >= 44)).toBe(true);
  await expect(tools.getByRole('button', { name: 'Text tool' })).toBeVisible();
  await expect(tools.locator('[data-art-group=selectMore]')).toBeVisible();
  await expect(tools.locator('[data-ink-group=brushes]')).toBeVisible();
  await expect(tools.locator('[data-ink-group=paths]')).toBeVisible();
  await expect(tools.locator('[data-ink-group=shapes]')).toBeVisible();
  await expect(tools.locator('[data-art-group=fills], [data-art-group=color]')).toBeVisible();
  await expect(tools.getByRole('button', { name: 'Eraser tool' })).toBeVisible();
  await expect(tools.locator('[data-art-group=navigate]')).toBeVisible();

  await tools.locator('[data-ink-group=brushes]').tap();
  const brushMenu = page.locator('#popover [data-ink-menu=brushes]');
  await expect(brushMenu).toBeVisible();
  await brushMenu.getByRole('menuitemradio', { name: 'Paintbrush Tool' }).tap();
  await expect(page.locator('#stage')).toHaveAttribute('data-tool', 'paintbrush');
  await expect(properties.locator('[data-quick=pen]')).toBeVisible();

  await tools.locator('[data-art-group=selectMore]').tap();
  const selectionMenu = page.locator('#popover [data-ink-menu=selectMore]');
  await expect(selectionMenu).toBeVisible();
  await selectionMenu.getByRole('menuitemradio', { name: 'Direct Selection' }).tap();
  await expect(page.locator('#stage')).toHaveAttribute('data-tool', 'direct');

  await tools.getByRole('button', { name: 'Text tool' }).tap();
  await expect(page.locator('#stage')).toHaveAttribute('data-tool', 'text');
});

test('Mobile scene end stays draggable from a small circular handle', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sceneEnd = page.locator('#scene-end');
  await expect(sceneEnd).toBeVisible();
  await expect(sceneEnd).toHaveAttribute('aria-label', 'Scene end');
  const handle = await sceneEnd.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    const dot = getComputedStyle(button, '::before');
    return {
      width: rect.width,
      height: rect.height,
      dotWidth: parseFloat(dot.width),
      dotHeight: parseFloat(dot.height),
      dotRadius: dot.borderRadius,
    };
  });
  expect(handle.width).toBeGreaterThanOrEqual(44);
  expect(handle.height).toBeGreaterThanOrEqual(44);
  expect(handle.dotWidth).toBeLessThanOrEqual(12);
  expect(handle.dotHeight).toBeLessThanOrEqual(12);
  expect(handle.dotRadius).toBe('50%');
});

test('Mobile studio: one workspace control cycles through split, canvas, and timeline focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const bar = page.getByRole('navigation', { name: 'Mobile studio navigation' });
  const workspace = bar.locator('[data-mobile-action=workspace]');

  await expect(page.locator('#app')).toHaveAttribute('data-mode', 'studio');
  await expect(workspace).toHaveAttribute('aria-label', 'Focus canvas');
  await workspace.tap();
  await expect(page.locator('#app')).toHaveAttribute('data-mode', 'monitor');
  await expect(workspace).toHaveAttribute('aria-label', 'Focus timeline');
  await expect(workspace).toHaveAttribute('aria-pressed', 'true');
  await workspace.tap();
  await expect(page.locator('#app')).toHaveAttribute('data-mode', 'time');
  await expect(workspace).toHaveAttribute('aria-label', 'Return to studio layout');
  await workspace.tap();
  await expect(page.locator('#app')).toHaveAttribute('data-mode', 'studio');
  await expect(workspace).toHaveAttribute('aria-pressed', 'false');
  await expect(bar).toBeVisible();
});

test('Mobile 3D workspace keeps its contextual tool rail reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#viewbar [data-act=space-toggle]').tap();
  await expect(page.locator('#app')).toHaveAttribute('data-space', 'true');
  await expect(page.locator('[data-rail=left]')).toBeVisible();

  const bar = page.getByRole('navigation', { name: 'Mobile studio navigation' });
  await expect(bar.locator('[data-mobile-action]')).toHaveCount(6);
  await expect(bar.locator('[data-mobile-action=tools]')).toHaveCount(0);
  const sizes = await page.locator('[data-rail=left] button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { width, height } = button.getBoundingClientRect();
      return { width, height };
    })
  );
  expect(sizes.every((size) => size.width >= 44 && size.height >= 44)).toBe(true);
});

test('Mobile timeline centers its view menu and reveals floating playback controls on hold', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const modebar = page.locator('#modebar');
  const viewPicker = modebar.locator('[data-timeline-view-select]');
  await expect(viewPicker).toBeVisible();
  const pickerBox = (await viewPicker.boundingBox())!;
  const modebarBox = (await modebar.boundingBox())!;
  expect(Math.abs(pickerBox.x + pickerBox.width / 2 - (modebarBox.x + modebarBox.width / 2))).toBeLessThan(2);
  const footerLayers = page
    .getByRole('navigation', { name: 'Mobile studio navigation' })
    .locator('[data-mobile-action=layers]');
  const layerMenu = modebar.locator('[data-main-layer-menu]');
  const timelineDropdown = modebar.locator('[data-timeline-dropdown]');
  const timelineOptions = modebar.locator('[data-timeline-options]');
  await expect(layerMenu).toBeVisible();
  await expect(layerMenu).toHaveAttribute('aria-haspopup', 'menu');
  await expect(timelineDropdown).toBeVisible();
  await expect(timelineDropdown).toHaveAttribute('aria-haspopup', 'menu');
  await expect(footerLayers).toBeVisible();
  await expect(timelineOptions).toBeVisible();
  const layerBox = (await layerMenu.boundingBox())!;
  const dropdownBox = (await timelineDropdown.boundingBox())!;
  const optionsBox = (await timelineOptions.boundingBox())!;
  expect(layerBox.x + layerBox.width).toBeLessThanOrEqual(dropdownBox.x);
  expect(dropdownBox.x + dropdownBox.width).toBeLessThan(pickerBox.x);
  expect(optionsBox.x).toBeGreaterThan(pickerBox.x + pickerBox.width);
  await timelineDropdown.tap();
  const sceneMenu = page.locator('#popover');
  await expect(sceneMenu).toBeVisible();
  await expect(sceneMenu.locator('[role=menuitem][data-act=scene]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sceneMenu).toBeHidden();
  await expect(timelineDropdown).toBeFocused();

  await layerMenu.tap();
  await expect(page.locator('#popover')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#transport .transport-main')).toBeHidden();
  await expect(page.locator('#transport [data-monitor-volume]')).toBeVisible();

  const play = page
    .getByRole('navigation', { name: 'Mobile studio navigation' })
    .locator('[data-mobile-action=play]');
  await expect(play).toHaveText('');
  await expect(play).toHaveAttribute('aria-expanded', 'false');
  await play.click({ delay: 650 });
  const playback = page.locator('#transport [data-mobile-playback]');
  await expect(playback).toBeVisible();
  await expect(play).toHaveAttribute('aria-expanded', 'true');
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await playback.getByRole('button', { name: 'Close playback controls' }).click();
  await expect(playback).toBeHidden();
  await play.tap();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await play.tap();
  await expect(play).toHaveAttribute('aria-pressed', 'false');

  await modebar.locator('[data-timeline-options]').tap();
  await expect(page.locator('#popover [data-act=add-key]')).toBeVisible();
  await expect(page.locator('#popover [data-act=timeline-preview]')).toBeVisible();
  await page.keyboard.press('Escape');

  await footerLayers.tap();
  const layerPanel = page.locator('[data-mobile-layer-panel]');
  await expect(layerPanel).toBeVisible();
  await expect(layerPanel.getByLabel('Search layers')).toBeVisible();
  await expect(page.locator('#popover')).toBeHidden();
  await layerPanel.getByRole('button', { name: 'Close layers panel' }).click();
  await expect(layerPanel).toBeHidden();

  await viewPicker.tap();
  const graphView = page.locator('#popover [role=menuitem][data-act=mode][data-v=graph]');
  await expect(graphView).toBeVisible();
  await graphView.tap();
  await expect(page.locator('#timeline')).toHaveAttribute('data-mode', 'graph');
});

test('Mobile animation timeline keeps its split handle draggable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const timeline = page.locator('#timeline');
  await expect(page.locator('#hgrip')).toBeVisible();
  const before = (await timeline.boundingBox())!.height;
  await drag(page, page.locator('#hgrip'), 0, -45);
  expect((await timeline.boundingBox())!.height).toBeGreaterThan(before + 30);
});

test('Mobile Video & Audio uses the app footer for assets, layers, workspace and inspector, with a resizable timeline', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#tabs [data-timeline-view-select]').tap();
  await page.locator('#popover [data-act=mode][data-v=edit]').tap();
  const roomNav = page.getByRole('navigation', { name: 'Edit workspace' });
  const roomTabs = roomNav.getByRole('tab');
  await expect(roomNav).toBeVisible();
  await expect(roomTabs).toHaveCount(5);
  for (const name of ['Cut', 'Effects', 'Mixer', 'Record', 'Sync'])
    await expect(roomNav.getByRole('tab', { name, exact: true })).toHaveText('');

  const cutTab = roomNav.getByRole('tab', { name: 'Cut', exact: true });
  await cutTab.tap();
  await expect(cutTab).toHaveAttribute('aria-selected', 'true');
  await cutTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(roomNav.getByRole('tab', { name: 'Effects', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await page.keyboard.press('ArrowLeft');
  await expect(cutTab).toHaveAttribute('aria-selected', 'true');

  const footer = page.getByRole('navigation', { name: 'Mobile studio navigation' });
  for (const action of ['assets', 'layers', 'workspace', 'inspector'])
    await expect(footer.locator(`[data-mobile-action=${action}]`)).toBeVisible();
  await expect(page.locator('#modebar [data-main-layer-menu]')).toHaveCount(0);
  const optionsButton = page.locator('#modebar [data-cut-timeline-options]');
  await expect(optionsButton).toBeVisible();
  await optionsButton.tap();
  const options = page.locator('#popover');
  await expect(options.locator('[data-act=cut-track-size]')).toHaveCount(3);
  await expect(options.locator('[data-act=toggle][data-v=ripple]')).toBeVisible();
  await expect(options.locator('[data-act=cut-tool][data-v=Volume]')).toBeVisible();
  await expect(options.locator('[data-act=cut-tool][data-v=Range]')).toBeVisible();
  await page.keyboard.press('Escape');
  const cutTimeline = page.locator('#reel [data-pane=timeline]');
  await expect(cutTimeline.locator('[data-timeline-options], [data-cut-timeline-options]')).toHaveCount(0);
  await expect(cutTimeline.locator('[data-tab-panel]')).toHaveCount(0);
  await expect(cutTimeline.getByRole('group', { name: 'Panel tabs' })).toHaveCount(0);
  await expect(cutTimeline).toBeVisible();
  const quickTools = cutTimeline.getByRole('group', { name: 'Video & Audio quick tools' });
  await expect(quickTools).toBeVisible();
  await expect(quickTools.locator('[data-quick-action]')).toHaveCount(7);
  for (const action of ['add', 'move', 'cut', 'volume', 'range', 'snap', 'ripple'])
    await expect(quickTools.locator(`[data-quick-action=${action}]`)).toBeVisible();

  const volumeTool = quickTools.locator('[data-quick-action=volume]');
  await volumeTool.tap();
  await expect(volumeTool).toHaveAttribute('aria-pressed', 'true');
  const rangeTool = quickTools.locator('[data-quick-action=range]');
  await rangeTool.tap();
  await expect(rangeTool).toHaveAttribute('aria-pressed', 'true');
  await quickTools.locator('[data-quick-action=move]').tap();

  for (const action of ['snap', 'ripple']) {
    const toggle = quickTools.locator(`[data-quick-action=${action}]`);
    const wasOn = (await toggle.getAttribute('aria-pressed')) === 'true';
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-pressed', String(!wasOn));
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-pressed', String(wasOn));
  }

  const headerBox = (await optionsButton.boundingBox())!;
  const paneBox = (await cutTimeline.boundingBox())!;
  expect(headerBox.y + headerBox.height).toBeLessThanOrEqual(paneBox.y + 1);
  await expect(page.locator('#reel [data-split=lower]')).toBeVisible();
  const editPlay = footer.locator('[data-mobile-action=play]');
  const editPlayback = page.locator('#transport [data-mobile-playback]');
  await expect(editPlay).toHaveAttribute('aria-expanded', 'false');
  await expect(editPlay).toHaveAttribute('aria-pressed', 'false');
  await editPlay.click({ delay: 650 });
  await expect(editPlayback).toBeVisible();
  await expect(editPlay).toHaveAttribute('aria-expanded', 'true');
  await expect(editPlay).toHaveAttribute('aria-pressed', 'false');
  await editPlayback.getByRole('button', { name: 'Close playback controls' }).click();
  await expect(editPlayback).toBeHidden();
  await editPlay.click();
  await expect(editPlay).toHaveAttribute('aria-pressed', 'true');
  await expect(editPlayback).toBeHidden();
  await editPlay.click();
  await expect(editPlay).toHaveAttribute('aria-pressed', 'false');

  const footerAssets = footer.locator('[data-mobile-action=assets]');
  const footerLayers = footer.locator('[data-mobile-action=layers]');
  await footerAssets.tap();
  await expect(page.locator('#reel [data-pane=media]')).toBeVisible();
  await footerAssets.tap();
  await expect(cutTimeline).toBeVisible();
  await footerLayers.tap();
  await expect(page.locator('#reel [data-pane=layers]')).toBeVisible();
  await footerLayers.tap();
  await expect(cutTimeline).toBeVisible();

  const timeline = cutTimeline;
  const before = (await timeline.boundingBox())!.height;
  await drag(page, page.locator('#reel [data-split=lower]'), 0, -54);
  expect((await timeline.boundingBox())!.height).toBeGreaterThan(before + 35);
});

test('Video & Editor fullscreen hides the canvas header when the viewport widens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    Object.defineProperty(document, 'permissionsPolicy', {
      configurable: true,
      value: { allowsFeature: (feature: string) => feature !== 'fullscreen' },
    });
  });
  await page.locator('#tabs [data-timeline-view-select]').tap();
  await page.locator('#popover [data-act=mode][data-v=edit]').tap();
  const canvasHeader = page.locator('#monitor [data-compare-bar]');
  await expect(canvasHeader).toBeVisible();
  await page.locator('[data-mobile-action=fullscreen]').tap();

  const app = page.locator('#app');
  await expect(app).toHaveAttribute('data-fullscreen-playback', 'true');
  await expect(page.locator('#hgrip')).toBeHidden();
  await expect(page.locator('#topbar')).toBeHidden();
  await expect(page.locator('#viewbar')).toBeHidden();
  await expect(canvasHeader).toBeHidden();

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect.poll(() => app.evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
  await expect(page.locator('#topbar')).toBeHidden();
  await expect(page.locator('#viewbar')).toBeHidden();
  await expect(canvasHeader).toBeHidden();
  await expect(page.locator('#reel')).toBeHidden();
  await page.mouse.move(512, 384);
  const exit = page.locator('#monitor [data-fullscreen-controls] [aria-label="Exit full-screen playback"]');
  await expect(exit).toBeVisible();
  await exit.click();
  await expect(app).not.toHaveAttribute('data-fullscreen-playback');
});

test('Mobile footer starts full-screen playback with orientation and playback options', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const app = page.locator('#app');
  const start = page.locator('[data-mobile-action=fullscreen]');
  const play = page.locator('[data-mobile-action=play]');
  await expect(start).toBeVisible();
  await expect(page.locator('#topbar [data-mobile-action=settings]')).toBeVisible();
  expect(
    await play.evaluate((button) => button.nextElementSibling?.matches('[data-mobile-action=fullscreen]'))
  ).toBe(true);
  await start.tap();
  await expect(app).toHaveAttribute('data-fullscreen-playback', 'true');
  await expect(page.locator('#hgrip')).toBeHidden();

  const controls = page.locator('#monitor [data-fullscreen-controls]');
  await expect(controls).toBeVisible();
  expect(await comboValue(controls.getByLabel('Playback orientation'))).toBe('auto');
  expect(await comboValue(controls.getByLabel('Playback loop'))).toBe('loop');
  expect(await comboValue(controls.getByLabel('Playback speed'))).toBe('1');
  await expect(controls.getByRole('button', { name: 'Pause playback' })).toBeVisible();
  await expect(controls.getByRole('button', { name: 'Exit full-screen playback' })).toBeVisible();
  await expect(controls.locator('[data-monitor-volume]')).toBeVisible();
  await expect(page.locator('#topbar [data-mobile-header]')).toBeHidden();
  await expect(page.locator('#viewbar')).toBeHidden();

  await controls.getByRole('button', { name: 'Exit full-screen playback' }).click();
  await expect(app).not.toHaveAttribute('data-fullscreen-playback');
});

test('Full-screen playback controls auto-hide and reappear on double-click or tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-mobile-action=fullscreen]').tap();

  const monitor = page.locator('#monitor');
  const controls = monitor.locator('[data-fullscreen-controls]');
  await expect(controls).toBeVisible();
  await expect(controls).not.toHaveAttribute('data-controls-hidden');
  await expect(controls).toHaveAttribute('data-controls-hidden', '', { timeout: 5000 });

  await monitor.dblclick({ position: { x: 32, y: 180 } });
  await expect(controls).not.toHaveAttribute('data-controls-hidden');
  await expect(controls).toHaveAttribute('data-controls-hidden', '', { timeout: 5000 });

  await monitor.tap({ position: { x: 32, y: 180 } });
  await expect(controls).not.toHaveAttribute('data-controls-hidden');
  await controls.getByRole('button', { name: 'Exit full-screen playback' }).click();
  await expect(page.locator('#app')).not.toHaveAttribute('data-fullscreen-playback');
});

test('Full-screen playback still starts when native fullscreen throws', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      configurable: true,
      value() {
        throw new DOMException('Fullscreen is blocked by the browser context.', 'NotAllowedError');
      },
    });
  });

  await page.locator('[data-mobile-action=fullscreen]').tap();
  const app = page.locator('#app');
  await expect(app).toHaveAttribute('data-fullscreen-playback', 'true');
  const controls = page.locator('#monitor [data-fullscreen-controls]');
  await expect(controls).toBeVisible();
  await expect(controls.getByRole('button', { name: 'Pause playback' })).toBeVisible();
  await expect.poll(() => app.evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
  const viewport = page.viewportSize()!;
  const bounds = (await app.boundingBox())!;
  expect(bounds.x).toBe(0);
  expect(bounds.y).toBe(0);
  expect(bounds.width).toBe(viewport.width);
  expect(bounds.height).toBe(viewport.height);

  await controls.getByRole('button', { name: 'Exit full-screen playback' }).click();
  await expect(app).not.toHaveAttribute('data-fullscreen-playback');
});

test('Full-screen playback falls back when the native fullscreen promise is rejected', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const state = window as typeof window & { fullscreenRequestCount: number };
    state.fullscreenRequestCount = 0;
    Object.defineProperty(document, 'permissionsPolicy', {
      configurable: true,
      value: { allowsFeature: () => true },
    });
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      configurable: true,
      value() {
        state.fullscreenRequestCount++;
        return Promise.reject(
          new TypeError('Permissions policy violation: fullscreen is not allowed in this document.')
        );
      },
    });
  });

  await page.locator('[data-mobile-action=fullscreen]').tap();
  const app = page.locator('#app');
  await expect(app).toHaveAttribute('data-fullscreen-playback', 'true');
  const controls = page.locator('#monitor [data-fullscreen-controls]');
  await expect(controls).toBeVisible();
  await expect.poll(() => app.evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
  expect(
    await page.evaluate(
      () => (window as typeof window & { fullscreenRequestCount: number }).fullscreenRequestCount
    )
  ).toBe(1);

  await controls.getByRole('button', { name: 'Exit full-screen playback' }).click();
  await expect(app).not.toHaveAttribute('data-fullscreen-playback');
});

test('Full-screen playback uses the CSS fallback when permissions policy denies native fullscreen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const state = window as typeof window & { fullscreenRequestCount: number };
    state.fullscreenRequestCount = 0;
    Object.defineProperty(document, 'permissionsPolicy', {
      configurable: true,
      value: { allowsFeature: (feature: string) => feature !== 'fullscreen' },
    });
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      configurable: true,
      value() {
        state.fullscreenRequestCount++;
        throw new DOMException('Fullscreen is not allowed in this document.', 'NotAllowedError');
      },
    });
  });

  await page.locator('[data-mobile-action=fullscreen]').tap();
  const app = page.locator('#app');
  await expect(app).toHaveAttribute('data-fullscreen-playback', 'true');
  await expect(page.locator('#monitor [data-fullscreen-controls]')).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as typeof window & { fullscreenRequestCount: number }).fullscreenRequestCount
    )
  ).toBe(0);
  await expect.poll(() => app.evaluate((element) => getComputedStyle(element).position)).toBe('fixed');

  await page.locator('#monitor [data-fullscreen-controls] [aria-label="Exit full-screen playback"]').click();
  await expect(app).not.toHaveAttribute('data-fullscreen-playback');
});

test('Mobile controls are isolated from the desktop workspace', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const bar = page.getByRole('navigation', { name: 'Mobile studio navigation' });
  await expect(bar).toBeVisible();
  await bar.locator('[data-mobile-action=assets]').tap();
  const assetTab = page.locator('#library-head [data-asset-tab=project]');
  await expect(assetTab).toBeVisible();
  await expect(assetTab.locator('svg')).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });

  await expect(page.locator('#topbar [data-mobile-header]')).toBeHidden();
  await expect(bar).toBeHidden();
  await expect(page.locator('#inspector [aria-label="Inspector sections"]')).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Canvas quick tools' })).toBeHidden();
  await expect(page.locator('#viewbar [data-quick-tool]')).toBeVisible();
  await expect(page.locator('#modebar [data-timeline-view-select]')).toBeHidden();
  await expect(page.locator('#modebar [data-timeline-options]')).toBeHidden();
  await expect(page.locator('#modebar [data-cut-timeline-options]')).toBeHidden();
  await expect(page.locator('#modebar [data-main-layer-menu]')).toBeHidden();
  await expect(page.locator('#modebar [data-timeline-dropdown]')).toBeHidden();
  await expect(page.locator('#transport .transport-main')).toBeVisible();
  await expect(assetTab).toBeVisible();
  await expect(assetTab.locator('svg')).toBeVisible();
  await expect(page.locator('[data-rail=left]')).toBeVisible();
  await expect(page.locator('[data-rail=right]')).toBeVisible();
  await expect(page.locator('#transport [data-act=play]')).toBeVisible();
  await expect(page.locator('#appbuttons [data-act=undo]')).toBeVisible();
});

test('Mobile keyboard reflows the workspace and scrolls a focused field without leaving its panel', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const app = document.getElementById('app');
    if (!app) throw new Error('App frame is missing');
    const scroller = document.createElement('div');
    scroller.id = 'keyboard-scroll-fixture';
    Object.assign(scroller.style, {
      position: 'absolute',
      left: '24px',
      right: '24px',
      bottom: '4px',
      height: '128px',
      overflowY: 'auto',
      padding: '8px',
      background: '#25262d',
      zIndex: '30',
    });
    const filler = document.createElement('div');
    filler.style.height = '260px';
    const field = document.createElement('input');
    field.type = 'text';
    field.setAttribute('aria-label', 'Bottom note');
    field.style.cssText = 'display:block;width:100%;height:44px;background:#101114;';
    scroller.append(filler, field);
    app.append(scroller);
    field.focus();
  });
  await page.setViewportSize({ width: 390, height: 420 });

  const app = page.locator('#app');
  const field = page.locator('#keyboard-scroll-fixture input');
  await expect(app).toHaveAttribute('data-keyboard-open', 'true');
  await expect(field).toBeFocused();
  await expect(page.locator('[data-keyboard-edit-sheet]')).toHaveCount(0);
  const visibility = await page.evaluate(() => {
    const field = document.querySelector<HTMLInputElement>('#keyboard-scroll-fixture input')!;
    const nav = document.querySelector<HTMLElement>('[aria-label="Mobile studio navigation"]')!;
    const viewport = window.visualViewport;
    const rect = field.getBoundingClientRect();
    const navRect = nav.getBoundingClientRect();
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? window.innerHeight);
    return {
      fieldTop: rect.top,
      fieldBottom: rect.bottom,
      navBottom: navRect.bottom,
      viewportTop: top,
      viewportBottom: bottom,
      scrollTop: document.getElementById('keyboard-scroll-fixture')!.scrollTop,
    };
  });
  expect(visibility.fieldTop).toBeGreaterThanOrEqual(visibility.viewportTop - 1);
  expect(visibility.fieldBottom).toBeLessThanOrEqual(visibility.viewportBottom + 1);
  expect(visibility.navBottom).toBeLessThanOrEqual(visibility.viewportBottom + 1);
  expect(visibility.scrollTop).toBeGreaterThan(0);
});

test('Mobile project saving can keep a reopenable copy in Alpha0', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'userAgentData', { configurable: true, value: { mobile: true } });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });

  await page.locator('#topbar [data-mobile-header] [data-act=save]').click();
  const sheet = page.getByRole('dialog', { name: 'Save file' });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('.a0');
  await sheet.getByRole('button', { name: 'Keep in Alpha0', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('#toast')).toContainText('Saved in Alpha0 on this device');

  await page.locator('#topbar [data-mobile-header] button[aria-label="Home"]').click();
  const recent = page.getByRole('button', { name: /^Open recent project / }).first();
  await expect(recent).toBeVisible();
  await recent.click();
  await expect(page.locator('#studio')).toBeVisible();
  await expect(page.locator('#stage')).toHaveAttribute('aria-busy', 'false');
});

test('Mobile exports offer the native share sheet with a direct download fallback', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const state = window as Window & { mobileSharedFile?: { name: string; type: string } };
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'userAgentData', { configurable: true, value: { mobile: true } });
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: (data: ShareData) => !!data.files?.length,
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        const file = data.files?.[0];
        if (file) state.mobileSharedFile = { name: file.name, type: file.type };
      },
    });
  });

  await page.keyboard.press('Control+,');
  const preferences = page.locator('[data-preferences]');
  await preferences.getByRole('button', { name: 'Advanced', exact: true }).click();
  const panel = preferences.locator('[data-runtime-ops]');
  await panel.getByRole('button', { name: 'Export support report' }).click();
  const sheet = page.getByRole('dialog', { name: 'Save file' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Share / save to…' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Share / save to…' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('#toast')).toContainText('Shared Alpha0-runtime-diagnostics-');
  await expect
    .poll(() =>
      page.evaluate(() => (window as Window & { mobileSharedFile?: { name: string } }).mobileSharedFile?.name)
    )
    .toMatch(/\.json$/);

  await panel.getByRole('button', { name: 'Export support report' }).click();
  const fallback = page.getByRole('dialog', { name: 'Save file' });
  await expect(fallback).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    fallback.getByRole('button', { name: 'Download file', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.json$/);
  await preferences.getByRole('button', { name: 'Cancel', exact: true }).click();
});

test('Mobile keyboard opens a focused edit sheet only when inline scrolling cannot reveal the field', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const app = document.getElementById('app');
    if (!app) throw new Error('App frame is missing');
    const field = document.createElement('input');
    field.id = 'keyboard-fallback-fixture';
    field.type = 'text';
    field.setAttribute('aria-label', 'Project title');
    field.style.cssText = 'position:fixed;top:780px;left:20px;width:240px;height:38px;';
    app.append(field);
    field.focus();
  });
  await page.setViewportSize({ width: 390, height: 420 });

  const sheet = page.locator('[data-keyboard-edit-sheet]');
  await expect(sheet).toBeVisible();
  const editor = sheet.getByRole('textbox', { name: 'Project title' });
  const done = sheet.getByRole('button', { name: 'Done' });
  await expect(editor).toBeFocused();
  await editor.press('Tab');
  await expect(done).toBeFocused();
  await done.press('Shift+Tab');
  await expect(editor).toBeFocused();
  const bounds = await page.evaluate(() => {
    const sheet = document.querySelector<HTMLElement>('[data-keyboard-edit-sheet]')!;
    const rect = sheet.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    return {
      top: rect.top,
      bottom: rect.bottom,
      viewportTop: top,
      viewportBottom: top + (viewport?.height ?? innerHeight),
    };
  });
  expect(bounds.top).toBeGreaterThanOrEqual(bounds.viewportTop - 1);
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.viewportBottom + 1);

  await editor.fill('Visible project title');
  await expect(page.locator('#keyboard-fallback-fixture')).toHaveValue('Visible project title');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveCount(0);
});
