import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as GIF from 'gifenc';
const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
import { createDesktopGif } from '@/engine/nativeGif';

type Options = { palette: number[][]; delay: number; repeat: number };
function gifencLzw(indices: Uint8Array, width: number, height: number, opts: Options) {
  const dummy = GIF.GIFEncoder(),
    full = GIF.GIFEncoder();
  dummy.writeFrame(new Uint8Array([0]), width, height, opts);
  full.writeFrame(indices, width, height, opts);
  return full.bytesView().slice(dummy.bytesView().length - 7).buffer;
}
const frames = [new Uint8Array([0, 1, 0, 1]), new Uint8Array([1, 1, 0, 0]), new Uint8Array([0, 0, 0, 1])];
const options = [
  {
    palette: [
      [0, 0, 0],
      [255, 255, 255],
    ],
    delay: 42,
    repeat: 0,
  },
  {
    palette: [
      [23, 77, 145],
      [128, 0, 100],
      [7, 29, 0],
    ],
    delay: 104,
    repeat: 0,
  },
  {
    palette: [
      [5, 6, 7],
      [10, 20, 30],
    ],
    delay: 8,
    repeat: 0,
  },
];
describe('desktop GIF frame compression', () => {
  beforeEach(() => native.invoke.mockReset());
  it('preserves gifenc framing and palettes across native and fallback frames', async () => {
    native.invoke
      .mockResolvedValueOnce(gifencLzw(frames[0], 2, 2, options[0]))
      .mockRejectedValueOnce(Error('offline'))
      .mockResolvedValueOnce(new Uint8Array([8, 5, 0]).buffer);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const actual = createDesktopGif(GIF),
      expected = GIF.GIFEncoder();
    for (let i = 0; i < frames.length; i++) {
      await actual.writeFrame(frames[i], 2, 2, options[i]);
      expected.writeFrame(frames[i], 2, 2, options[i]);
    }
    actual.finish();
    expected.finish();
    expect(actual.bytes()).toEqual(expected.bytes());
    expect(native.invoke).toHaveBeenCalledTimes(3);
    expect(native.invoke.mock.calls[0][0]).toBe('compress_gif_frame');
    expect(native.invoke.mock.calls[0][1]).toEqual(frames[0]);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
  it('supports an empty export and rejects writes after finishing', async () => {
    const actual = createDesktopGif(GIF);
    actual.finish();
    expect(actual.bytes()).toEqual(new Uint8Array([0x3b]));
    await expect(actual.writeFrame(frames[0], 2, 2, options[0])).rejects.toThrow('already finished');
  });
});
