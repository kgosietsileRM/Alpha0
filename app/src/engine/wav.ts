import { invoke, isTauri } from '@tauri-apps/api/core';
import { clamp } from '@/model/math';

const MAX_NATIVE_BYTES = 64 * 1024 * 1024;
type Stereo = Float32Array[];

/** The synchronous encoder remains available to the browser and graph tools. */
export function wavBytes(channels: Stereo, rate: number): Uint8Array<ArrayBuffer> {
  const size = channels[0].length * 4,
    res = new ArrayBuffer(44 + size),
    v = new DataView(res);
  const str = (at: number, value: string) =>
    Array.from(value).forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, size + 36, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, size, true);
  for (let i = 0; i < channels[0].length; i++)
    for (let j = 0; j < 2; j++) v.setInt16(44 + 4 * i + 2 * j, clamp(channels[j][i], -1, 1) * 32767, true);
  return new Uint8Array(res);
}

/** Large IPC transfers are bounded; preserve browser/offline behavior on failure. */
export async function exportWav(channels: Stereo, rate: number): Promise<Uint8Array<ArrayBuffer>> {
  const frames = channels[0].length,
    size = 8 + frames * 8;
  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  if (isTauri() && littleEndian && size <= MAX_NATIVE_BYTES && channels[1].length === frames) {
    try {
      const input = new Uint8Array(size),
        view = new DataView(input.buffer);
      view.setUint32(0, rate, true);
      view.setUint32(4, frames, true);
      const samples = new Float32Array(input.buffer, 8);
      samples.set(channels[0], 0);
      samples.set(channels[1], frames);
      const output = await invoke<ArrayBuffer>('encode_pcm_wav_planar', input);
      if (!(output instanceof ArrayBuffer) || output.byteLength !== 44 + frames * 4)
        throw Error('Invalid native WAV response');
      return new Uint8Array(output);
    } catch (error) {
      console.warn('Native WAV encoding unavailable; using browser encoder.', error);
    }
  }
  return wavBytes(channels, rate);
}
