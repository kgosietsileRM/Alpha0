import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({
  enabled: false,
  save: vi.fn(),
  write: vi.fn(),
  open: vi.fn(),
  read: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: native.save, open: native.open }));
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: native.write, readFile: native.read }));
import {
  chooseDestination,
  chooseProjectToOpen,
  destinationMessage,
  writeDestination,
} from '@/engine/saveFile';

describe('choosing and writing output files', () => {
  beforeEach(() => {
    native.enabled = false;
    native.save.mockReset();
    native.write.mockReset();
    vi.stubGlobal('window', {});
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
