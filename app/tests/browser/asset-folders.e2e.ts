import { expect, test, type Page } from '@playwright/test';
import { openStudio } from './studio';

openStudio();
test.setTimeout(48000);

const installFakePicker = async (p: Page) => {
  await p.evaluate(() => {
    type Kids = Map<string, FakeHandle>;
    interface FakeHandle {
      kind: 'file' | 'directory';
      name: string;
    }
    class FakeFile implements FakeHandle {
      kind = 'file' as const;
      constructor(
        public name: string,
        private bytes: Uint8Array,
        private type: string
      ) {}
      async getFile() {
        return new File([this.bytes as BlobPart], this.name, { type: this.type });
      }
    }
    class FakeDir implements FakeHandle {
      kind = 'directory' as const;
      private kids: Kids;
      constructor(
        public name: string,
        entries: FakeHandle[]
      ) {
        this.kids = new Map(entries.map((e) => [e.name, e]));
      }
      async *values(): AsyncIterable<FakeHandle> {
        yield* this.kids.values();
      }
      async getDirectoryHandle(name: string) {
        const found = this.kids.get(name);
        if (!found || found.kind !== 'directory') throw new Error('NotFound');
        return found;
      }
      async getFileHandle(name: string) {
        const found = this.kids.get(name);
        if (!found || found.kind !== 'file') throw new Error('NotFound');
        return found;
      }
      async queryPermission() {
        return 'granted' as PermissionState;
      }
      async requestPermission() {
        return 'granted' as PermissionState;
      }
    }
    const png = Uint8Array.from(
      atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII='),
      (c) => c.charCodeAt(0)
    );
    const root = new FakeDir('ArtPack', [
      new FakeFile('hero.png', png, 'image/png'),
      new FakeFile('theme.wav', new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0]), 'audio/wav'),
      new FakeDir('models', [
        new FakeFile('prop.glb', new Uint8Array([103, 76, 84, 70, 2, 0, 0, 0]), 'model/gltf-binary'),
      ]),
      new FakeDir('refs', [new FakeFile('notes.txt', new TextEncoder().encode('hello'), 'text/plain')]),
    ]);
    (window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = async () => root;
  });
};

const openAssets = async (p: Page) => {
  const library = p.locator('#library');
  if (!(await library.isVisible())) await p.locator('[data-act=shelf][data-v=assets]').click();
  await expect(library).toBeVisible();
  return library;
};
const tab = (p: Page, name: string) => p.getByRole('tab', { name, exact: true });

test('Asset folders: register a folder in Settings, browse it by tab, insert a drawing', async ({
  page: p,
}) => {
  await installFakePicker(p);
  const prefs = p.locator('[data-preferences]');
  await p.keyboard.press('Control+,');
  await expect(prefs).toBeVisible();
  await prefs.getByRole('button', { name: 'Asset folders', exact: true }).click();
  await prefs.getByRole('button', { name: /Add folder/ }).click();
  await expect(prefs).toContainText('ArtPack');
  await expect(prefs).toContainText('4 files');
  // Folders are an immediate device library, so Cancel cannot undo adding one.
  await prefs.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(prefs).toBeHidden();

  const library = await openAssets(p);
  for (const name of ['Project', 'Drawing', '3D', 'Audio', 'Items', 'Leftover', 'Files'])
    await expect(tab(p, name)).toBeVisible();

  await tab(p, 'Project').click();
  await expect(library).toContainText('Used in project');
  await expect(library.locator('[data-asset][data-used]').first()).toBeVisible();

  await tab(p, 'Drawing').click();
  await expect(library.locator('[data-external]').filter({ hasText: 'hero.png' })).toBeVisible();
  // The application's own starter assets are always there, no folder needed.
  await expect(library).toContainText('Alpha0 defaults');
  await expect(library.locator('[data-external]').filter({ hasText: 'Gradient sky.png' })).toBeVisible();
  await tab(p, '3D').click();
  await expect(library.locator('[data-external]').filter({ hasText: 'prop.glb' })).toBeVisible();
  await expect(library.locator('[data-external]').filter({ hasText: 'Cube.glb' })).toBeVisible();
  await expect(library).toContainText('models');
  await tab(p, 'Audio').click();
  await expect(library.locator('[data-external]').filter({ hasText: 'theme.wav' })).toBeVisible();
  await expect(library.locator('[data-external]').filter({ hasText: 'Pop.wav' })).toBeVisible();
  await tab(p, 'Leftover').click();
  await expect(library.locator('[data-external]').filter({ hasText: 'notes.txt' })).toBeVisible();
  await tab(p, 'Files').click();
  // Files lists the raw files imported into the project, not folder contents.
  await expect(library.locator('[data-asset][data-file]').filter({ hasText: 'Sunset city' })).toBeVisible();
  await expect(library.locator('[data-external]')).toHaveCount(0);

  await tab(p, 'Items').click();
  await expect(library).toContainText('Compositions');
  await expect(library).toContainText('Scene 01');

  await tab(p, 'Drawing').click();
  await library.locator('[data-external]').filter({ hasText: 'hero.png' }).dblclick();
  await tab(p, 'Project').click();
  // Imported and inserted, so the copy in the project counts as used.
  await expect(library.locator('[data-asset][data-used]').filter({ hasText: 'hero.png' })).toBeVisible();
  await tab(p, 'Files').click();
  await expect(library.locator('[data-asset][data-file]').filter({ hasText: 'hero.png' })).toBeVisible();

  // A built-in default inserts like any other asset.
  await tab(p, '3D').click();
  await library.locator('[data-external]').filter({ hasText: 'Cube.glb' }).dblclick();
  await tab(p, 'Project').click();
  await expect(library.locator('[data-asset][data-used]').filter({ hasText: 'Cube.glb' })).toBeVisible();

  // The Eye button opens the floating preview without inserting: a 3D model
  // renders a snapshot, audio shows a playable waveform.
  await tab(p, '3D').click();
  await library
    .locator('[data-external]')
    .filter({ hasText: 'Cube.glb' })
    .getByRole('button', { name: 'Preview Cube.glb' })
    .click();
  const preview = p.locator('[data-asset-preview]');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('Triangles');
  await p.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);

  await tab(p, 'Audio').click();
  // Folder audio files (Alpha0 defaults included) use the shared sound row:
  // play, star pin, sliders edit and + insert — the same as Studio sounds.
  const theme = library.locator('[data-external]').filter({ hasText: 'theme.wav' });
  await expect(theme.getByRole('button', { name: 'Preview theme.wav' })).toBeVisible();
  await expect(theme.getByRole('button', { name: 'Pin theme.wav' })).toBeVisible();
  await expect(theme.getByRole('button', { name: 'Edit sound theme.wav' })).toBeVisible();
  const pop = library.locator('[data-external]').filter({ hasText: 'Pop.wav' });
  await expect(pop.getByRole('button', { name: 'Pin Pop.wav' })).toBeVisible();
  await pop.getByRole('button', { name: 'Pin Pop.wav' }).click();
  await expect(pop.getByRole('button', { name: 'Unpin Pop.wav' })).toHaveAttribute('aria-pressed', 'true');
  await expect(library.locator('[data-sound-group="Favorites"] [data-external]')).toContainText('Pop.wav');
  await tab(p, 'Project').click();
  await library
    .locator('[data-asset]')
    .filter({ hasText: 'hero.png' })
    .getByRole('button', { name: 'Preview hero.png' })
    .click();
  await expect(preview).toBeVisible();
  await expect(preview.locator('img')).toBeVisible();
});
