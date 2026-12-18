import { invoke } from '@tauri-apps/api/core';
import type { Palette } from 'gifenc';

type GifModule = typeof import('gifenc');
type FrameOptions = { palette: Palette; delay: number; repeat: number };
const DUMMY = new Uint8Array([0]);
const DUMMY_LZW = [8, 4, 0, 1, 4, 4, 0];

/** Check sub-block framing before incorporating a worker response. */
function validLzw(bytes: Uint8Array) {
  if (bytes.length < 7 || bytes[0] !== 8) return false;
  let pos = 1;
  while (pos < bytes.length) {
    const length = bytes[pos++];
    if (!length) return pos === bytes.length;
    pos += length;
  }
  return false;
}

/** Desktop GIF writer: retain gifenc's headers/palettes, offload frame LZW.
 * A tiny dummy frame supplies framing; the browser encoder remains the
 * per-frame fallback if native compression fails or is too large. */
export function createDesktopGif(GIF: GifModule) {
  const framing = GIF.GIFEncoder(),
    parts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0,
    ended = false;
  return {
    async writeFrame(indices: Uint8Array, width: number, height: number, options: FrameOptions) {
      if (ended) throw Error('GIF already finished');
      let compressed: Uint8Array<ArrayBuffer> | undefined;
      if (indices.byteLength > 0 && indices.byteLength <= 64 * 1024 * 1024) {
        try {
          const result = await invoke<ArrayBuffer>('compress_gif_frame', indices);
          if (!(result instanceof ArrayBuffer) || !validLzw(new Uint8Array(result)))
            throw Error('Invalid native GIF frame');
          compressed = new Uint8Array(result);
        } catch (error) {
          console.warn('Native GIF compression unavailable; using browser encoder.', error);
        }
      }
      if (!compressed) {
        const reference = GIF.GIFEncoder(),
          fallback = GIF.GIFEncoder();
        reference.writeFrame(DUMMY, width, height, options);
        fallback.writeFrame(indices, width, height, options);
        compressed = fallback.bytesView().slice(reference.bytesView().length - DUMMY_LZW.length);
        if (!validLzw(compressed)) throw Error('Invalid fallback GIF frame');
      }
      framing.writeFrame(DUMMY, width, height, options);
      const view = framing.bytesView(),
        end = view.length - DUMMY_LZW.length;
      if (end < offset || DUMMY_LZW.some((byte, i) => view[end + i] !== byte))
        throw Error('Unsupported GIF framing');
      parts.push(view.slice(offset, end), compressed);
      offset = view.length;
    },
    finish() {
      ended = true;
    },
    bytes() {
      if (!ended) throw Error('GIF is not finished');
      const size = 1 + parts.reduce((n, part) => n + part.byteLength, 0),
        result = new Uint8Array(size);
      let at = 0;
      for (const part of parts) {
        result.set(part, at);
        at += part.byteLength;
      }
      result[at] = 0x3b;
      return result;
    },
  };
}
