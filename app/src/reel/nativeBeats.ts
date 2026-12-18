import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Sound } from '@/engine/types';
import type { Layer, Scene } from '@/model/types';
import { clipSampleTime, onsets } from './bands';
import type { Band } from './types';

/** Analyze clip-local audio in one bounded desktop worker request. */
export async function analyzeBeats(
  l: Layer,
  sc: Scene,
  sound: Partial<Sound> | undefined,
  band: Band,
  sensitivity: number,
  gap: number
): Promise<number[]> {
  const first = Math.max(l.in, 0),
    last = Math.min(l.out, sc.n, first + 36000);
  const channels = sound?.channels?.slice(0, 2),
    sr = sound?.sr ?? 0;
  const frames = channels?.[0]?.length ?? 0,
    windows = Math.max(0, last - first);
  const span = Math.min(0.08, 1 / sc.fps),
    bandId = ['Full', 'Bass', 'Mid', 'Treble'].indexOf(band);
  const size = 44 + 4 * windows + 4 * frames * (channels?.length ?? 0);
  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  if (
    isTauri() &&
    littleEndian &&
    channels &&
    channels.length >= 1 &&
    channels.length <= 2 &&
    channels.every((c) => c.length === frames) &&
    Number.isInteger(first) &&
    first >= 0 &&
    Number.isInteger(last) &&
    last <= 0xffffffff &&
    last >= first &&
    windows <= 36000 &&
    Number.isInteger(sr) &&
    sr >= 8000 &&
    sr <= 192000 &&
    Number.isFinite(span) &&
    span > 0 &&
    Number.isFinite(sensitivity) &&
    Number.isFinite(gap) &&
    bandId >= 0 &&
    size <= 64 * 1024 * 1024 &&
    windows * (Math.ceil(span * sr) + Math.floor(sr * 0.008)) * channels.length <= 250_000_000
  ) {
    try {
      const starts = new Int32Array(windows);
      for (let i = 0; i < windows; i++) {
        const time = clipSampleTime(l, first + i, sc, sound);
        const start = time === undefined ? -1 : Math.floor(time * sr);
        if (!Number.isFinite(start)) throw Error('Invalid clip timing');
        starts[i] = start < 0 || start >= frames ? -1 : start;
      }
      const prefix = new Uint8Array(size),
        p = new DataView(prefix.buffer);
      p.setUint32(0, sr, true);
      p.setUint32(4, frames, true);
      p.setUint32(8, channels.length, true);
      p.setUint32(12, windows, true);
      p.setUint32(16, bandId, true);
      p.setUint32(20, first, true);
      p.setFloat64(24, sensitivity, true);
      p.setFloat64(32, gap, true);
      p.setUint32(40, Math.ceil(span * sr), true);
      new Int32Array(prefix.buffer, 44, windows).set(starts);
      const data = new Float32Array(prefix.buffer, 44 + 4 * windows);
      channels.forEach((c, i) => data.set(c, i * frames));
      const result = await invoke<ArrayBuffer>('analyze_audio_beats', prefix);
      if (!(result instanceof ArrayBuffer) || result.byteLength % 4 || result.byteLength > 1500 * 4)
        throw Error('Invalid native beat response');
      const values = new DataView(result),
        beats: number[] = [];
      for (let i = 0; i < result.byteLength; i += 4) {
        const f = values.getUint32(i, true);
        if (
          f < first ||
          f >= last ||
          (beats.length && (f <= beats[beats.length - 1] || f - beats[beats.length - 1] < gap))
        )
          throw Error('Invalid native beat response');
        beats.push(f);
      }
      return beats;
    } catch (error) {
      console.warn('Native beat analysis unavailable; using browser processor.', error);
    }
  }
  return onsets(l, sc, sound, band, sensitivity, gap);
}
