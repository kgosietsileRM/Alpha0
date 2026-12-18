import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { coverage, nativeMask, packMask, primeCoverage } from '@/puppet/coverage';

const pattern = () =>
  packMask(
    5,
    3,
    Uint8Array.from('##.###...###.##', (c) => (c === '#' ? 255 : 0))
  );
const nativeLabels = () => {
  const result = new ArrayBuffer(15 * 4),
    view = new DataView(result);
  [1, 1, 0, 2, 2, 1, 0, 0, 0, 2, 1, 1, 0, 2, 2].forEach((n, i) => view.setInt32(i * 4, n, true));
  return result;
};
const cells = (mask: ReturnType<typeof pattern>) => {
  const m = coverage([0, 0, 5, 3], mask);
  return Array.from({ length: 15 }, (_, i) => m.cell(i % 5, Math.floor(i / 5)));
};
describe('native silhouette labels', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('keeps the synchronous browser coverage path', () => {
    const mask = pattern();
    expect(primeCoverage(mask)).toBeUndefined();
    expect(cells(mask)).toEqual([1, 1, 0, 2, 2, 1, 0, 0, 0, 2, 1, 1, 0, 2, 2]);
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('populates the same coverage cache with native labels', async () => {
    native.enabled = true;
    native.invoke.mockResolvedValue(nativeLabels());
    const mask = pattern();
    await primeCoverage(mask);
    expect(cells(mask)).toEqual(cells(pattern()));
    expect(primeCoverage(mask)).toBeUndefined();
    const [name, payload] = native.invoke.mock.calls[0],
      v = new DataView(payload.buffer);
    expect(name).toBe('label_silhouette');
    expect([v.getUint32(0, true), v.getUint32(4, true), v.getUint32(8, true)]).toEqual([
      5,
      3,
      mask.runs.length,
    ]);
  });
  it('falls back when native results fail validation or the command fails', async () => {
    native.enabled = true;
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(Error('failure')).mockResolvedValueOnce(new ArrayBuffer(15 * 4));
    const a = pattern(),
      b = pattern();
    await primeCoverage(a);
    await primeCoverage(b);
    expect(cells(a)).toEqual(cells(pattern()));
    expect(cells(b)).toEqual(cells(pattern()));
    warning.mockRestore();
  });
  it('does not cache a result if the mask changed while awaiting it', async () => {
    native.enabled = true;
    let finish!: (result: ArrayBuffer) => void;
    native.invoke.mockReturnValue(
      new Promise<ArrayBuffer>((resolve) => {
        finish = resolve;
      })
    );
    const mask = pattern(),
      waiting = primeCoverage(mask)!;
    mask.runs = [0, 15];
    finish(nativeLabels());
    await waiting;
    expect(cells(mask)).toEqual(Array(15).fill(1));
  });
});

describe('native silhouette mask creation', () => {
  const rgba = () => {
    const values = Uint8Array.from('##.###...###.##', (c) => (c === '#' ? 255 : 0));
    const out = new Uint8ClampedArray(values.length * 4);
    values.forEach((a, i) => (out[i * 4 + 3] = a));
    return out;
  };
  const response = () => {
    const mask = pattern(),
      labels = nativeLabels();
    const out = new ArrayBuffer(4 + mask.runs.length * 4 + labels.byteLength),
      view = new DataView(out);
    view.setUint32(0, mask.runs.length, true);
    mask.runs.forEach((n, i) => view.setUint32(4 + i * 4, n, true));
    new Uint8Array(out, 4 + mask.runs.length * 4).set(new Uint8Array(labels));
    return out;
  };
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('leaves browser creation to the synchronous path', () => {
    expect(nativeMask(5, 3, rgba())).toBeUndefined();
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('returns the correct mask and primes its label cache', async () => {
    native.enabled = true;
    native.invoke.mockResolvedValue(response());
    const pixels = rgba(),
      mask = (await nativeMask(5, 3, pixels))!;
    expect(mask).toEqual(pattern());
    expect(cells(mask)).toEqual(cells(pattern()));
    expect(primeCoverage(mask)).toBeUndefined();
    const [command, input] = native.invoke.mock.calls[0],
      v = new DataView(input.buffer);
    expect(command).toBe('build_silhouette');
    expect([v.getUint32(0, true), v.getUint32(4, true)]).toEqual([5, 3]);
    expect(input.subarray(8)).toEqual(new Uint8Array(pixels));
  });
  it('falls back on errors or masks inconsistent with the source alpha', async () => {
    native.enabled = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(Error('failed')).mockResolvedValueOnce(response());
    const a = rgba(),
      b = rgba();
    b[3] = 0;
    expect(await nativeMask(5, 3, a)).toEqual(packMask(5, 3, a, 4));
    expect(await nativeMask(5, 3, b)).toEqual(packMask(5, 3, b, 4));
    warn.mockRestore();
  });
});
