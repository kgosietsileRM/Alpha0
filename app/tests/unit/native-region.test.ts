import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { nativeRegion } from '@/art/pixel/nativeRegion';
import { region } from '@/art/pixel/regions';
import { SelectionJobs } from '@/art/pixel/selectionJobs';
const image = () => ({
  width: 3,
  height: 1,
  data: new Uint8ClampedArray([0, 0, 0, 255, 100, 0, 0, 255, 0, 0, 0, 255]),
});
describe('native pixel region', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('keeps synchronous browser selection available', () => {
    expect(nativeRegion(image(), [[0, 0]], 5)).toBeUndefined();
    expect(region(image(), [[0, 0]], 5)).toEqual(new Uint8Array([255, 0, 0]));
  });
  it('serializes seed indices and pixels for the worker', async () => {
    native.enabled = true;
    native.invoke.mockResolvedValue(new Uint8Array([255, 0, 0]).buffer);
    expect(
      await nativeRegion(
        image(),
        [
          [0, 0],
          [2.9, 0],
        ],
        5,
        true,
        true
      )
    ).toEqual(new Uint8Array([255, 0, 0]));
    const [name, bytes] = native.invoke.mock.calls[0],
      view = new DataView(bytes.buffer);
    expect(name).toBe('select_pixel_region');
    expect([0, 4, 8, 12].map((i) => view.getUint32(i, true))).toEqual([3, 1, 2, 3]);
    expect(view.getFloat64(16, true)).toBe(5);
    expect([view.getUint32(24, true), view.getUint32(28, true)]).toEqual([0, 2]);
    expect(bytes.slice(32)).toEqual(new Uint8Array(image().data));
  });
  it('signals fallback for failed or malformed worker results', async () => {
    native.enabled = true;
    native.invoke
      .mockRejectedValueOnce(Error('offline'))
      .mockResolvedValueOnce(new Uint8Array([255, 3, 0]).buffer);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeRegion(image(), [[0, 0]], 5)).toBeUndefined();
    expect(await nativeRegion(image(), [[0, 0]], 5)).toBeUndefined();
    expect(warning).toHaveBeenCalledTimes(2);
    warning.mockRestore();
  });
});
describe('selection worker lifecycle', () => {
  it('drops stale or cancelled jobs before applying or computing fallback', async () => {
    const jobs = new SelectionJobs<number>(),
      apply = vi.fn(),
      fallback = vi.fn(() => 1);
    let resolve!: (v: number | undefined) => void;
    jobs.run(
      new Promise((r) => {
        resolve = r;
      }),
      () => true,
      fallback,
      apply
    );
    expect(jobs.pending).toBe(true);
    jobs.invalidate();
    resolve(undefined);
    await vi.waitFor(() => expect(jobs.pending).toBe(false));
    await Promise.resolve();
    expect(apply).not.toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();
    jobs.run(Promise.resolve(undefined), () => false, fallback, apply);
    await vi.waitFor(() => expect(jobs.pending).toBe(false));
    expect(apply).not.toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();
  });
  it('only applies the most recent selection', async () => {
    const jobs = new SelectionJobs<number>(),
      apply = vi.fn();
    let resolve!: (value: number) => void;
    jobs.run(
      new Promise((r) => {
        resolve = r;
      }),
      () => true,
      () => 0,
      apply
    );
    jobs.run(
      Promise.resolve(2),
      () => true,
      () => 0,
      apply
    );
    await vi.waitFor(() => expect(apply).toHaveBeenCalledWith(2));
    resolve(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(apply).toHaveBeenCalledTimes(1);
  });
  it('applies a current fallback when the worker fails', async () => {
    const jobs = new SelectionJobs<number>(),
      apply = vi.fn(),
      fallback = vi.fn(() => 42);
    jobs.run(Promise.reject(Error('offline')), () => true, fallback, apply);
    await vi.waitFor(() => expect(apply).toHaveBeenCalledWith(42));
    expect(fallback).toHaveBeenCalledOnce();
    expect(jobs.pending).toBe(false);
  });
});
