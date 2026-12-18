import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { exportNormals, exportOrm, measureHistogram, exportIsolate } from '@/surface/nativeChannels';
import { histogram, isolate, normals, packScalar } from '@/surface/channels';

const pixels = () => new Uint8ClampedArray([0, 24, 255, 255, 120, 10, 5, 128, 0, 0, 0, 0, 89, 40, 99, 255]);
describe('normal map export processor', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('uses the existing normal map processor in the browser', async () => {
    const actual = pixels(),
      expected = pixels();
    normals(expected, 2, 3, false);
    await exportNormals(actual, 2, 3, false);
    expect(actual).toEqual(expected);
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('passes dimensions, settings and RGBA pixels to Rust', async () => {
    native.enabled = true;
    const actual = pixels(),
      expected = pixels();
    normals(expected, 2, -2, true);
    native.invoke.mockResolvedValue(expected.buffer);
    await exportNormals(actual, 2, -2, true);
    expect(actual).toEqual(expected);
    const [command, payload] = native.invoke.mock.calls[0],
      header = new DataView(payload.buffer);
    expect(command).toBe('build_normal_map');
    expect([
      header.getUint32(0, true),
      header.getUint32(4, true),
      header.getFloat64(8, true),
      header.getUint32(16, true),
    ]).toEqual([2, 2, -2, 1]);
    expect(payload.subarray(20)).toEqual(new Uint8Array(pixels()));
  });
  it('falls back on errors or invalid output', async () => {
    native.enabled = true;
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {}),
      expected = pixels();
    normals(expected, 2, 3, false);
    native.invoke.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(new ArrayBuffer(1));
    const a = pixels(),
      b = pixels();
    await exportNormals(a, 2, 3, false);
    await exportNormals(b, 2, 3, false);
    expect(a).toEqual(expected);
    expect(b).toEqual(expected);
    warning.mockRestore();
  });
});

describe('ORM export processor', () => {
  const inputs = () =>
    [
      { data: pixels(), strength: 50, bias: 0 },
      { data: pixels(), strength: 100, bias: -3 },
      { strength: 80, bias: 20 },
    ] as const;
  const result = () => {
    const out = new Uint8ClampedArray(16),
      maps = inputs();
    maps.forEach((m, i) =>
      packScalar(out, i as 0 | 1 | 2, 'data' in m ? m.data : undefined, m.strength, m.bias)
    );
    return out;
  };
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('uses the existing processor without a native shell', async () => {
    const out = new Uint8ClampedArray(16);
    await exportOrm(out, [...inputs()]);
    expect(out).toEqual(result());
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it('passes descriptors and enabled maps to the native processor', async () => {
    native.enabled = true;
    native.invoke.mockResolvedValue(result().buffer);
    const out = new Uint8ClampedArray(16);
    await exportOrm(out, [...inputs()]);
    expect(out).toEqual(result());
    const [command, payload] = native.invoke.mock.calls[0],
      view = new DataView(payload.buffer);
    expect(command).toBe('pack_orm_map');
    expect(view.getUint32(0, true)).toBe(4);
    expect([view.getUint32(4, true), view.getFloat64(8, true), view.getFloat64(16, true)]).toEqual([
      1, 50, 0,
    ]);
    expect(view.getUint32(44, true)).toBe(0);
    expect(payload.subarray(64, 80)).toEqual(new Uint8Array(pixels()));
  });
  it('falls back on native failure or invalid output', async () => {
    native.enabled = true;
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(Error('failed')).mockResolvedValueOnce(new ArrayBuffer(1));
    const a = new Uint8ClampedArray(16),
      b = new Uint8ClampedArray(16);
    await exportOrm(a, [...inputs()]);
    await exportOrm(b, [...inputs()]);
    expect(a).toEqual(result());
    expect(b).toEqual(result());
    warning.mockRestore();
  });
});

describe('histogram measurement', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it('keeps the browser result and uses a validated native response', async () => {
    const expected = histogram(pixels());
    expect(await measureHistogram(pixels())).toEqual(expected);
    native.enabled = true;
    const raw = new ArrayBuffer(528),
      v = new DataView(raw);
    expected.bins.forEach((n, i) => v.setFloat64(i * 8, n, true));
    [expected.low, expected.high, expected.average, expected.coverage].forEach((n, i) =>
      v.setUint32(512 + i * 4, n, true)
    );
    native.invoke.mockResolvedValue(raw);
    expect(await measureHistogram(pixels())).toEqual(expected);
    expect(native.invoke.mock.calls[0][0]).toBe('calculate_image_histogram');
    expect(native.invoke.mock.calls[0][1]).toEqual(new Uint8Array(pixels()));
  });
  it('falls back for failed or invalid native results', async () => {
    native.enabled = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(Error('failed')).mockResolvedValueOnce(new ArrayBuffer(1));
    expect(await measureHistogram(pixels())).toEqual(histogram(pixels()));
    expect(await measureHistogram(pixels())).toEqual(histogram(pixels()));
    warn.mockRestore();
  });
});

describe('channel isolation for export', () => {
  beforeEach(() => {
    native.enabled = false;
    native.invoke.mockReset();
  });
  it.each(['Red', 'Green', 'Blue', 'Alpha', 'Luminance'] as const)(
    'preserves %s output in the browser',
    async (pass) => {
      const actual = pixels(),
        expected = pixels();
      isolate(expected, pass);
      await exportIsolate(actual, pass);
      expect(actual).toEqual(expected);
      expect(native.invoke).not.toHaveBeenCalled();
    }
  );
  it('passes channel and pixels to native code and uses its result', async () => {
    native.enabled = true;
    const actual = pixels(),
      expected = pixels();
    isolate(expected, 'Luminance');
    native.invoke.mockResolvedValue(expected.buffer);
    await exportIsolate(actual, 'Luminance');
    expect(actual).toEqual(expected);
    const [command, payload] = native.invoke.mock.calls[0];
    expect(command).toBe('isolate_image_channel');
    expect(new DataView(payload.buffer).getUint32(0, true)).toBe(4);
    expect(payload.subarray(4)).toEqual(new Uint8Array(pixels()));
  });
  it('uses the fallback on failure or an invalid response', async () => {
    native.enabled = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(Error('failed')).mockResolvedValueOnce(new ArrayBuffer(1));
    const a = pixels(),
      b = pixels(),
      expected = pixels();
    isolate(expected, 'Alpha');
    await exportIsolate(a, 'Alpha');
    await exportIsolate(b, 'Alpha');
    expect(a).toEqual(expected);
    expect(b).toEqual(expected);
    warn.mockRestore();
  });
});
