import { invoke, isTauri } from '@tauri-apps/api/core';
import { localPCM, localPCMLayout, waveSource } from '@/engine/audio';
import { decodeStudioPCM } from '@/engine/nativeAudio';
import type { Sound } from '@/engine/types';
import { wavPCM } from './synth';

/** Prepare recorded mono PCM before committing the take to project history. */
export async function prepareTake(samples: Float32Array, sr: number) {
  const raw: Sound = { channels: [samples], sr, peaks: new Float32Array(), duration: samples.length / sr };
  let bytes: Uint8Array<ArrayBuffer> | undefined;
  const size = 12 + samples.length * 4;
  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  if (
    isTauri() &&
    littleEndian &&
    Number.isInteger(sr) &&
    sr >= 8000 &&
    sr <= 192000 &&
    size <= 64 * 1024 * 1024
  ) {
    try {
      const request = new Uint8Array(size),
        view = new DataView(request.buffer);
      view.setUint32(0, sr, true);
      view.setUint32(4, samples.length, true);
      view.setUint32(8, 1, true);
      new Float32Array(request.buffer, 12).set(samples);
      const result = await invoke<ArrayBuffer>('encode_studio_take', request);
      if (!(result instanceof ArrayBuffer) || result.byteLength !== 44 + samples.length * 2)
        throw Error('Invalid native take response');
      const layout = localPCMLayout(result);
      if (!layout || layout.rate !== sr || layout.channels !== 1 || layout.count !== samples.length)
        throw Error('Invalid native take response');
      bytes = new Uint8Array(result);
    } catch (error) {
      console.warn('Native take encoding unavailable; using browser processor.', error);
    }
  }
  bytes ??= wavPCM(raw);
  // Fall back to the portable decoder if native decoding is unavailable.
  const sound = (await decodeStudioPCM(bytes.buffer)) ?? localPCM(bytes.buffer) ?? waveSource([samples], sr);
  return { bytes, sound };
}
