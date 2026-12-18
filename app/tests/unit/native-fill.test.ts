import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { nativeFill } from '@/art/pixel/nativeFill';
import { applyEffect, type Operation } from '@/art/pixel/filters';
import { defaults } from '@/art/types';
const img = () => ({ width: 2, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0]) });
const op = (): Operation => ({
  tool: 'bucket',
  points: [[0, 0]],
  ink: '#ff0000',
  opacity: 0.5,
  size: 1,
  alt: false,
  mask: new Uint8Array([255, 0]),
  opt: { ...defaults, tolerance: 255, contiguous: true, fill: 'Color' },
});
describe('native color fill and magic erase', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('leaves unsupported and browser operations synchronous', () => {
    expect(nativeFill(img(), op())).toBeUndefined();
    native.enabled = true;
    expect(nativeFill(img(), { ...op(), opt: { ...op().opt, fill: 'Pattern' } })).toBeUndefined();
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('sends source, selection and settings to the native worker', async () => {
    const input = img(),
      operation = op(),
      expected = img();
    applyEffect(expected, operation);
    native.enabled = true;
    native.invoke.mockResolvedValue(expected.data.buffer);
    expect(await nativeFill(input, operation)).toEqual(expected.data);
    expect(input.data).toEqual(img().data);
    const [name, bytes] = native.invoke.mock.calls[0],
      view = new DataView(bytes.buffer);
    expect(name).toBe('fill_pixel_region');
    expect([0, 4, 8, 12].map((i) => view.getUint32(i, true))).toEqual([2, 1, 0, 1]);
    expect(view.getFloat64(16, true)).toBe(255);
    expect(view.getFloat64(24, true)).toBe(0.5);
    expect([32, 36, 40, 44].map((i) => view.getUint32(i, true))).toEqual([0, 0, 0, 1]);
    expect([...bytes.slice(48, 51)]).toEqual([255, 0, 0]);
    expect([...bytes.slice(52)]).toEqual([...img().data, 255, 0]);
  });
  it('signals portable fallback for native failures or invalid results', async () => {
    native.enabled = true;
    native.invoke.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(new ArrayBuffer(1));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await nativeFill(img(), { ...op(), tool: 'magicErase' })).toBeUndefined();
    expect(await nativeFill(img(), op())).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
