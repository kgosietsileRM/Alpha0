import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { nativeCrop } from '@/art/pixel/nativeCrop';
import { nativeMove } from '@/art/pixel/nativeMove';
import { nativeProject } from '@/art/pixel/nativeProject';
import { nativeGradient } from '@/art/pixel/nativeGradient';
import { nativeSubject } from '@/art/pixel/nativeSubject';
import { applyEffect, type Operation } from '@/art/pixel/filters';
import { subject } from '@/art/pixel/regions';
import { defaults } from '@/art/types';
const img = () => ({
  width: 4,
  height: 4,
  data: Uint8ClampedArray.from({ length: 64 }, (_, i) => (i % 4 === 3 ? 255 : i === 20 ? 255 : 0)),
});
const operation = (tool: 'crop' | 'clear'): Operation => ({
  tool,
  points: [
    [0, 0],
    [2, 3],
  ],
  ink: '#123456',
  opacity: 1,
  size: 1,
  alt: false,
  mask: Uint8Array.from({ length: 16 }, (_, i) => (i % 2 ? 128 : 255)),
  opt: { ...defaults },
});
describe('native pixel crop and clear', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it.each(['crop', 'clear'] as const)('matches portable %s output and sends selection', async (kind) => {
    const source = img(),
      expected = img(),
      op = operation(kind);
    applyEffect(expected, op);
    native.enabled = true;
    native.invoke.mockResolvedValue(expected.data.buffer);
    expect(await nativeCrop(source, op)).toEqual(expected.data);
    expect(source.data).toEqual(img().data);
    const [command, payload] = native.invoke.mock.calls[0],
      v = new DataView(payload.buffer);
    expect(command).toBe('crop_or_clear_pixels');
    expect([0, 4, 8, 12].map((i) => v.getUint32(i, true))).toEqual([4, 4, kind === 'crop' ? 1 : 0, 1]);
    expect([16, 24, 32, 40].map((i) => v.getFloat64(i, true))).toEqual([0, 0, 2, 3]);
    expect(payload.slice(48 + 64)).toEqual(op.mask);
  });
  it('uses the browser on absence, bad output and invalid inputs', async () => {
    expect(nativeCrop(img(), operation('clear'))).toBeUndefined();
    native.enabled = true;
    native.invoke.mockResolvedValue(new ArrayBuffer(1));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeCrop(img(), operation('crop'))).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
describe('native subject selection', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('sends a bounded box and accepts the expected selection', async () => {
    const image = img(),
      a: [number, number] = [0, 0],
      b: [number, number] = [3, 3];
    const expected = subject(image, a, b, 20);
    native.enabled = true;
    native.invoke.mockResolvedValue(expected.buffer);
    expect(await nativeSubject(image, a, b, 20)).toEqual(expected);
    const [command, payload] = native.invoke.mock.calls[0],
      v = new DataView(payload.buffer);
    expect(command).toBe('select_pixel_subject');
    expect([0, 4, 8, 12, 16, 20, 24].map((i) => v.getUint32(i, true))).toEqual([4, 4, 0, 3, 0, 3, 5]);
    expect(v.getFloat64(28, true)).toBe(20);
    expect(payload.slice(36)).toEqual(new Uint8Array(image.data));
  });
  it('uses the adaptive region command for small gestures and falls back for bad results', async () => {
    native.enabled = true;
    native.invoke.mockResolvedValueOnce(new Uint8Array(16).buffer).mockResolvedValueOnce(new ArrayBuffer(1));
    expect(await nativeSubject(img(), [0, 0], [1, 1], 20)).toEqual(new Uint8Array(16));
    expect(native.invoke.mock.calls[0][0]).toBe('select_pixel_region');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeSubject(img(), [0, 0], [3, 3], 20)).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('native selected pixel moves', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it.each(['select', 'aware', 'patch'] as const)(
    'serializes %s and returns pixels and mask',
    async (tool) => {
      const source = img();
      const op: Operation = {
        ...operation('clear'),
        tool,
        points: [
          [1, 2],
          [3, 1],
        ],
      };
      const expected = img();
      const moved = applyEffect(expected, op)!;
      const response = new Uint8Array(80);
      response.set(expected.data);
      response.set(moved, 64);
      native.enabled = true;
      native.invoke.mockResolvedValue(response.buffer);
      expect(await nativeMove(source, op)).toEqual({ data: expected.data, mask: moved });
      const [name, payload] = native.invoke.mock.calls[0];
      const view = new DataView(payload.buffer);
      expect(name).toBe('move_pixel_selection');
      expect([view.getInt32(8, true), view.getInt32(12, true), view.getUint32(16, true)]).toEqual([
        2,
        -1,
        ['select', 'aware', 'patch'].indexOf(tool),
      ]);
      expect(payload.slice(32 + 64)).toEqual(op.mask);
      expect(source.data).toEqual(img().data);
    }
  );
  it('falls back for browser, pattern patches and malformed native results', async () => {
    const op: Operation = { ...operation('clear'), tool: 'patch' };
    expect(nativeMove(img(), op)).toBeUndefined();
    native.enabled = true;
    expect(nativeMove(img(), { ...op, opt: { ...op.opt, patch: 'Pattern' } })).toBeUndefined();
    native.invoke.mockResolvedValue(new ArrayBuffer(1));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeMove(img(), op)).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('native pixel plane projection', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('serializes a convex quadrilateral and preserves its source', async () => {
    const image = img();
    const op: Operation = {
      ...operation('crop'),
      tool: 'cropPlane',
      points: [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
      ],
    };
    const expected = img();
    applyEffect(expected, op);
    native.enabled = true;
    native.invoke.mockResolvedValue(expected.data.buffer);
    expect(await nativeProject(image, op)).toEqual(expected.data);
    const [command, payload] = native.invoke.mock.calls[0];
    const view = new DataView(payload.buffer);
    expect(command).toBe('project_pixel_plane');
    expect([view.getUint32(0, true), view.getUint32(4, true)]).toEqual([4, 4]);
    expect(Array.from({ length: 8 }, (_, i) => view.getFloat64(8 + i * 8, true))).toEqual(op.points.flat());
    expect(payload.slice(72)).toEqual(new Uint8Array(image.data));
    expect(image.data).toEqual(img().data);
  });
  it('uses portable processing for browser, nonconvex shapes, and invalid native output', async () => {
    const op: Operation = {
      ...operation('crop'),
      tool: 'cropPlane',
      points: [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
      ],
    };
    expect(nativeProject(img(), op)).toBeUndefined();
    native.enabled = true;
    expect(
      nativeProject(img(), {
        ...op,
        points: [
          [0, 0],
          [4, 4],
          [4, 0],
          [0, 4],
        ],
      })
    ).toBeUndefined();
    native.invoke.mockResolvedValue(new ArrayBuffer(1));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeProject(img(), op)).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('native pixel gradients', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it.each(['Linear', 'Radial', 'Angular', 'Reflected', 'Diamond'] as const)(
    'serializes and accepts %s',
    async (gradient) => {
      const image = img();
      const op: Operation = {
        ...operation('clear'),
        tool: 'gradient',
        opt: { ...defaults, gradient, secondary: '#445566', mixMode: 'Multiply', lockAlpha: true },
      };
      const expected = img();
      applyEffect(expected, op);
      native.enabled = true;
      native.invoke.mockResolvedValue(expected.data.buffer);
      expect(await nativeGradient(image, op)).toEqual(expected.data);
      const [name, payload] = native.invoke.mock.calls[0];
      const view = new DataView(payload.buffer);
      expect(name).toBe('paint_pixel_gradient');
      expect([0, 4, 8, 12, 16, 20].map((i) => view.getUint32(i, true))).toEqual([
        4,
        4,
        1,
        1,
        1,
        ['Linear', 'Radial', 'Angular', 'Reflected', 'Diamond'].indexOf(gradient),
      ]);
      expect([...payload.slice(64, 70)]).toEqual([0x12, 0x34, 0x56, 0x44, 0x55, 0x66]);
      expect(payload.slice(72 + 64)).toEqual(op.mask);
      expect(image.data).toEqual(img().data);
    }
  );
  it('defaults a short gradient to half the image width and falls back on invalid output', async () => {
    const op: Operation = {
      ...operation('clear'),
      tool: 'gradient',
      points: [
        [1, 1],
        [1, 1],
      ],
    };
    expect(nativeGradient(img(), op)).toBeUndefined();
    native.enabled = true;
    native.invoke.mockResolvedValue(new ArrayBuffer(1));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeGradient(img(), op)).toBeUndefined();
    const view = new DataView(native.invoke.mock.calls[0][1].buffer);
    expect([32, 40, 48, 56].map((i) => view.getFloat64(i, true))).toEqual([1, 1, 3, 1]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('native gradient bucket fill', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it.each([true, false])('serializes flood settings and mask, contiguous=%s', async (contiguous) => {
    const image = img();
    const op: Operation = {
      ...operation('clear'),
      tool: 'bucket',
      opt: { ...defaults, fill: 'Gradient', gradient: 'Diamond', contiguous, tolerance: 24 },
    };
    const expected = img();
    applyEffect(expected, op);
    native.enabled = true;
    native.invoke.mockResolvedValue(expected.data.buffer);
    expect(await nativeGradient(image, op)).toEqual(expected.data);
    const [name, payload] = native.invoke.mock.calls[0];
    const view = new DataView(payload.buffer);
    expect(name).toBe('fill_gradient_region');
    expect([view.getUint32(0, true), view.getUint32(4, true), view.getFloat64(8, true)]).toEqual([
      0,
      Number(contiguous),
      24,
    ]);
    expect([view.getUint32(16, true), view.getUint32(20, true), view.getUint32(36, true)]).toEqual([4, 4, 4]);
    expect(payload.slice(88 + 64)).toEqual(op.mask);
    expect(image.data).toEqual(img().data);
  });
  it('skips non-gradient buckets and falls back on failed native invocation', async () => {
    const op: Operation = { ...operation('clear'), tool: 'bucket', opt: { ...defaults, fill: 'Gradient' } };
    native.enabled = true;
    expect(nativeGradient(img(), { ...op, opt: { ...op.opt, fill: 'Color' } })).toBeUndefined();
    native.invoke.mockRejectedValue(new Error('not available'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeGradient(img(), op)).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
