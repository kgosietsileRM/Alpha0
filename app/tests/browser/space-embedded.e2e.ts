import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { ribbon } from './spaceInputs';
import { canvasState, portable, pickOption, comboValue } from './studio';

if (!process.env.KINETIC_URL)
  for (const basic of [false, true])
    test(
      '3D scripts-only offline viewer · ' + (basic ? 'without WebGL' : 'native renderer'),
      async ({ page }) => {
        const html = await readFile(portable, 'utf8');
        const faults: string[] = [];
        page.on('pageerror', (e) => faults.push(e.message));
        page.on('console', (m) => {
          if (m.type() === 'error') faults.push(m.text());
        });
        await page.route('**/*', (route) => {
          faults.push('Unexpected request: ' + route.request().url().slice(0, 100));
          return route.abort();
        });
        await page.setContent(
          '<iframe sandbox="allow-scripts" style="position:fixed;inset:0;width:100%;height:100%;border:none"></iframe>'
        );
        const block = basic
          ? '<script>const orig=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...opts){return type.startsWith("webgl")?null:orig.call(this,type,...opts)}</script>'
          : '';
        await page
          .locator('iframe')
          .evaluate(
            (el: HTMLIFrameElement, src) => (el.srcdoc = src),
            html.replace('<head>', '<head>' + block)
          );
        const app = page.frameLocator('iframe');
        await expect(app.locator('#stage')).toHaveAttribute('aria-busy', 'false');
        await app.getByLabel('Open 3D views').click();
        await app.getByLabel('Add 3D layer').click();
        await app.locator('#popover [data-act=space-new]').click();
        await pickOption(app.locator('#modal [name=start]'), 'Camera only');
        await app.locator('#modal [type=submit]').click();
        await app.locator('#mediaInput').setInputFiles(ribbon());
        await expect(app.locator('#controls')).toContainText('3 bones · 2 clips');
        const preview = app.locator('#preview');
        await expect.poll(async () => (await canvasState(preview)).visible).toBeGreaterThan(200);
        if (basic) await expect(app.locator('#space-panel')).toContainText('CPU · Basic');
        const base = await canvasState(preview);
        await app.locator('[data-act=dock-panel][data-v=bones3]').click();
        await pickOption(app.getByLabel('FK bone', { exact: true }), '1');
        const roll = app.locator('[data-num=bone1_rot]');
        await roll.fill('63');
        await roll.blur();
        await expect.poll(() => canvasState(preview)).not.toEqual(base);
        await app.locator('#mediaInput').setInputFiles(ribbon(false));
        await expect(app.locator('#controls')).toContainText('band.gltf · 4 triangles · 3 bones');
        await app.getByLabel('Quad view').click();
        await expect(app.locator('#space-panel canvas')).toHaveCount(4);
        // The isolated viewer cannot fetch a thumbnail, decoder or shader.
        // Both sides of a Director comparison must come from the local file.
        await app.locator('#space-panel [data-act=space-director]').click();
        const edit = app.locator('[data-director]');
        await expect(edit.locator('[data-proof=monitor][data-frame]')).toBeVisible();
        await edit.getByRole('button', { name: 'Save camera view' }).click();
        await expect(edit.locator('[data-reel=views] canvas[data-frame]')).toBeVisible();
        await edit.getByRole('button', { name: 'Compare with original' }).click();
        const reference = edit.locator('[data-proof=reference][data-frame]');
        await expect(reference).toBeVisible();
        expect((await canvasState(reference)).visible).toBeGreaterThan(100);
        await edit.getByRole('button', { name: 'Cancel' }).click();
        await app.locator('#space-panel [data-act=space-lens]').click();
        expect(await comboValue(app.locator('[data-lens-tools]').getByLabel('Focus and depth tool'))).toBe('Pick focus');
        await expect(app.getByLabel('Depth scope · 3D surfaces only')).toHaveCount(basic ? 0 : 1);
        expect(faults).toEqual([]);
      }
    );
