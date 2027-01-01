import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({
  enabled: false,
  save: vi.fn(),
  write: vi.fn(),
  open: vi.fn(),
  read: vi.fn(),
  mkdir: vi.fn(),
  invoke: vi.fn(),
  mobileSave: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: native.save, open: native.open }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  writeFile: native.write,
  readFile: native.read,
  mkdir: native.mkdir,
  BaseDirectory: { AppCache: 'APP_CACHE' },
}));
vi.mock('@/app/overlays', () => ({ openMobileFileSaveSheet: native.mobileSave }));
import {
  chooseDestination,
  chooseProjectToOpen,
  destinationMessage,
  downloadDestination,
  readProjectAt,
  writeDestination,
} from '@/engine/saveFile';

describe('choosing and writing output files', () => {
  beforeEach(() => {
    native.enabled = false;
    native.save.mockReset();
    native.write.mockReset();
    native.open.mockReset();
    native.read.mockReset();
    native.mobileSave.mockReset();
    native.mkdir.mockReset();
    native.invoke.mockReset();
    // Default: no Rust native-save commands -> desktop dialog path.
    native.invoke.mockResolvedValue(undefined);
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { userAgent: 'Vitest', maxTouchPoints: 0 });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it('chooses a desktop path before writing and reports the exact location', async () => {
    native.enabled = true;
    native.save.mockResolvedValue('/home/user/Videos/scene.webm');
    const target = await chooseDestination('scene.webm', 'webm', 'video/webm', 'WebM video');
    expect(native.save).toHaveBeenCalledWith({
      title: 'Save WebM video',
      defaultPath: 'scene.webm',
      filters: [{ name: 'WebM video', extensions: ['webm'] }],
    });
    expect(native.write).not.toHaveBeenCalled();
    await writeDestination(target!, new Blob(['abc']));
    expect(native.write).toHaveBeenCalledWith('/home/user/Videos/scene.webm', new Uint8Array([97, 98, 99]));
    expect(destinationMessage(target!)).toBe('/home/user/Videos/scene.webm');
  });
  it('saves through the Rust native picker and writer on mobile shells', async () => {
    native.enabled = true;
    native.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'save_platform') return 'android';
      if (cmd === 'pick_save_destination') return 'content://media/external/file/42';
      return undefined;
    });
    const target = await chooseDestination('scene.webm', 'webm', 'video/webm', 'WebM video');
    expect(target).toEqual({
      kind: 'native',
      destination: 'content://media/external/file/42',
      name: 'scene.webm',
    });
    // The JS dialog (and any download) is bypassed entirely on mobile.
    expect(native.save).not.toHaveBeenCalled();
    const result = await writeDestination(target!, new Blob(['abc']));
    expect(result).toBe('saved');
    expect(native.mkdir).toHaveBeenCalledWith(expect.stringMatching(/^alpha0-save-out\//), {
      baseDir: 'APP_CACHE',
      recursive: true,
    });
    expect(native.write).toHaveBeenCalledWith(
      expect.stringMatching(/^alpha0-save-out\/[^/]+\/scene\.webm$/),
      new Uint8Array([97, 98, 99]),
      { baseDir: 'APP_CACHE' }
    );
    expect(native.invoke).toHaveBeenCalledWith('write_save_destination', {
      destination: 'content://media/external/file/42',
      name: 'scene.webm',
      stage: expect.any(String),
    });
    expect(destinationMessage(target!)).toBe('scene.webm');
  });
  it('routes direct download flows through the Rust picker on mobile shells', async () => {
    native.enabled = true;
    native.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'save_platform') return 'android';
      if (cmd === 'pick_save_destination') return 'content://media/external/file/99';
      return undefined;
    });

    expect(await downloadDestination('script.txt')).toEqual({
      kind: 'native',
      destination: 'content://media/external/file/99',
      name: 'script.txt',
    });
    expect(native.mobileSave).not.toHaveBeenCalled();
    expect(native.save).not.toHaveBeenCalled();
  });
  it('does not reuse a read-only mobile open grant as a save destination', async () => {
    native.enabled = true;
    native.invoke.mockImplementation(async (cmd: string) =>
      cmd === 'save_platform' ? 'android' : undefined
    );
    native.open.mockResolvedValue('content://media/external/file/7');
    native.read.mockResolvedValue(new Uint8Array([1, 2, 3]));

    expect(await readProjectAt('content://media/external/file/7')).toEqual({
      name: '7',
      data: new Uint8Array([1, 2, 3]),
    });
  });
  it('treats a cancelled Rust native pick as cancellation', async () => {
    native.enabled = true;
    native.invoke.mockImplementation(async (cmd: string) => (cmd === 'save_platform' ? 'ios' : null));
    expect(await chooseDestination('project.a0', 'a0', 'application/zip', 'Alpha0 project')).toBeNull();
    expect(native.write).not.toHaveBeenCalled();
  });
  it('does not write after cancel and propagates desktop failures', async () => {
    native.enabled = true;
    native.save.mockResolvedValue(null);
    expect(await chooseDestination('scene.mp4', 'mp4', 'video/mp4', 'MP4 video')).toBeNull();
    expect(native.write).not.toHaveBeenCalled();
    native.write.mockRejectedValue(new Error('permission denied'));
    await expect(writeDestination({ kind: 'desktop', path: '/x' }, new Blob(['x']))).rejects.toThrow(
      'permission denied'
    );
  });
  it('uses the browser save picker, and treats cancellation as cancellation', async () => {
    const stream = {
      write: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      abort: vi.fn(),
    };
    const picker = vi.fn().mockResolvedValue({ name: 'chosen.a0', createWritable: async () => stream });
    vi.stubGlobal('window', { showSaveFilePicker: picker });
    const target = await chooseDestination('project.a0', 'a0', 'application/json', 'Alpha0 project');
    expect(picker).toHaveBeenCalledOnce();
    expect(target?.kind).toBe('browser');
    await writeDestination(target!, new Blob(['test']));
    expect(stream.write).toHaveBeenCalledOnce();
    expect(stream.close).toHaveBeenCalledOnce();
    picker.mockRejectedValue(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
    expect(await chooseDestination('project.a0', 'a0', 'application/json', 'Alpha0 project')).toBeNull();
  });
  it('falls back to mobile sharing or download when the native picker fails', async () => {
    const picker = vi.fn().mockRejectedValue(new Error('picker unavailable'));
    vi.stubGlobal('window', { showSaveFilePicker: picker });
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Android 14)',
      maxTouchPoints: 5,
    });

    const target = await chooseDestination('scene.png', 'png', 'image/png', 'PNG image');

    expect(picker).toHaveBeenCalledOnce();
    expect(target).toEqual({ kind: 'download', name: 'scene.png' });
  });
  it('aborts a failed browser write and provides a truthful download fallback', async () => {
    const abort = vi.fn().mockResolvedValue(undefined);
    const target = {
      kind: 'browser' as const,
      handle: {
        name: 'x',
        createWritable: async () => ({
          write: async () => {
            throw Error('disk full');
          },
          close: vi.fn(),
          abort,
        }),
      },
    };
    await expect(writeDestination(target, new Blob(['x']))).rejects.toThrow('disk full');
    expect(abort).toHaveBeenCalledOnce();
    const fallback = await chooseDestination('scene.png', 'png', 'image/png', 'PNG image');
    expect(fallback).toEqual({ kind: 'download', name: 'scene.png' });
    expect(destinationMessage(fallback!)).toContain('check your browser downloads');
  });
  it('hands mobile files to the share sheet through a fresh user action', async () => {
    class TestFile extends Blob {
      lastModified = Date.now();
      constructor(
        parts: BlobPart[],
        readonly name: string,
        options?: FilePropertyBag
      ) {
        super(parts, options);
      }
    }
    const share = vi.fn().mockResolvedValue(undefined);
    const canShare = vi.fn((data: { files?: File[] }) => !!data.files?.length);
    vi.stubGlobal('File', TestFile);
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone)',
      maxTouchPoints: 5,
      canShare,
      share,
    });
    native.mobileSave.mockImplementation(
      async (options: {
        name: string;
        size: number;
        share?: () => Promise<void>;
        download: () => void;
        keepInApp?: () => Promise<void>;
        keepInAppLabel?: string;
      }) => {
        expect(options.name).toBe('scene.png');
        expect(options.size).toBe(4);
        expect(options.download).toBeTypeOf('function');
        await options.share?.();
        return 'shared';
      }
    );

    const result = await writeDestination(
      { kind: 'download', name: 'scene.png' },
      new Blob(['data'], { type: 'image/png' }),
      { keepInApp: vi.fn().mockResolvedValue(undefined), keepInAppLabel: 'Keep in Alpha0' }
    );
    expect(result).toBe('shared');
    expect(native.mobileSave).toHaveBeenCalledOnce();
    expect(canShare).toHaveBeenCalledOnce();
    expect(share).toHaveBeenCalledWith({
      files: [expect.objectContaining({ name: 'scene.png', type: 'image/png' })],
      title: 'scene.png',
    });
  });
  it('recognizes touch-first tablets even when the browser requests a desktop site', async () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15',
      userAgentData: { mobile: false },
      maxTouchPoints: 5,
    });
    vi.stubGlobal('window', {
      matchMedia: vi.fn((query: string) => ({ matches: query === '(any-pointer: coarse)' })),
    });
    native.mobileSave.mockResolvedValue('cancelled');

    const result = await writeDestination({ kind: 'download', name: 'scene.png' }, new Blob(['data']));

    expect(result).toBe('cancelled');
    expect(native.mobileSave).toHaveBeenCalledOnce();
  });
  it('offers a local project copy alongside a mobile download fallback', async () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Android 14)',
      maxTouchPoints: 5,
    });
    const keepInApp = vi.fn().mockResolvedValue(undefined);
    native.mobileSave.mockImplementation(
      async (options: {
        share?: () => Promise<void>;
        download: () => void;
        keepInApp?: () => Promise<void>;
        keepInAppLabel?: string;
      }) => {
        expect(options.share).toBeUndefined();
        expect(options.download).toBeTypeOf('function');
        expect(options.keepInAppLabel).toBe('Keep in Alpha0');
        await options.keepInApp?.();
        return 'kept';
      }
    );
    const result = await writeDestination({ kind: 'download', name: 'project.a0' }, new Blob(['project']), {
      keepInApp,
      keepInAppLabel: 'Keep in Alpha0',
    });
    expect(result).toBe('kept');
    expect(keepInApp).toHaveBeenCalledOnce();
  });
  it('retains the selected desktop project path for overwriting', async () => {
    native.enabled = true;
    native.open.mockResolvedValue('/projects/scene.a0');
    native.read.mockResolvedValue(new TextEncoder().encode('{"project":{}}'));
    expect(await chooseProjectToOpen()).toEqual({
      name: 'scene.a0',
      data: new TextEncoder().encode('{"project":{}}'),
      target: { kind: 'desktop', path: '/projects/scene.a0' },
    });
    expect(native.read).toHaveBeenCalledWith('/projects/scene.a0');
  });
  it('retains browser file handles or falls back to the file input', async () => {
    expect(await chooseProjectToOpen()).toBe('fallback');
    const handle = {
      name: 'edit.a0',
      getFile: async () => ({
        name: 'edit.a0',
        arrayBuffer: async () => new TextEncoder().encode('{"ok":true}').buffer,
      }),
      createWritable: vi.fn(),
    };
    vi.stubGlobal('window', { showOpenFilePicker: vi.fn().mockResolvedValue([handle]) });
    expect(await chooseProjectToOpen()).toEqual({
      name: 'edit.a0',
      data: new TextEncoder().encode('{"ok":true}'),
      target: { kind: 'browser', handle },
    });
  });
});
