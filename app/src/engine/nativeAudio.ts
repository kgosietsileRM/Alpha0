import { invokeNative } from '@/engine/native';
import { isTauri } from '@tauri-apps/api/core';
import { localPCM, localPCMLayout, waveSource } from './audio';
import type { Sound } from './types';

const MAX_NATIVE_BYTES = 64 * 1024 * 1024;

/** Preserve the portable decoder if the native shell is absent or unavailable. */
export async function decodeStudioPCM(bytes: ArrayBuffer): Promise<Sound | undefined> {
  const layout = localPCMLayout(bytes);
  if (!layout) return;
  if (isTauri() && bytes.byteLength <= MAX_NATIVE_BYTES) {
    const output = await invokeNative('decode_local_pcm', new Uint8Array(bytes));
    if (!output || output.byteLength < 16) return localPCM(bytes);
    const v = new DataView(output.buffer, output.byteOffset, output.byteLength),
      { rate, channels, count } = layout,
      peaksCount = Math.min(10000, Math.max(1, Math.floor(count / 32)));
    if (
      v.getUint32(0, true) !== rate ||
      v.getUint32(4, true) !== channels ||
      v.getUint32(8, true) !== count ||
      v.getUint32(12, true) !== peaksCount ||
      output.byteLength !== 16 + (count * channels + peaksCount) * 4
    )
      return localPCM(bytes);
    let offset = 16;
    const read = (n: number) => {
      const result = new Float32Array(output.buffer, output.byteOffset + offset, n).slice();
      offset += n * 4;
      return result;
    };
    const samples = Array.from({ length: channels }, () => read(count));
    return { channels: samples, sr: rate, peaks: read(peaksCount), duration: count / rate };
  }
  return localPCM(bytes);
}

/** Prepare imported audio without moving synchronous playback work across IPC. */
export async function importedWaveSource(channels: Float32Array[], sr: number): Promise<Sound> {
  const frames = channels[0].length,
    count = channels.length,
    size = 8 + frames * count * 4;
  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  if (
    isTauri() &&
    littleEndian &&
    count >= 1 &&
    count <= 2 &&
    size <= MAX_NATIVE_BYTES &&
    channels.every((channel) => channel.length === frames)
  ) {
    const input = new Uint8Array(size),
      view = new DataView(input.buffer);
    view.setUint32(0, frames, true);
    view.setUint32(4, count, true);
    const payload = new Float32Array(input.buffer, 8);
    channels.forEach((channel, i) => payload.set(channel, i * frames));
    const output = await invokeNative('calculate_waveform_peaks', input);
    if (!output) return waveSource(channels, sr);
    const bins = Math.min(10000, Math.max(1, Math.floor(frames / 32)));
    const dv = new DataView(output.buffer, output.byteOffset, output.byteLength);
    if (output.byteLength !== 4 + bins * 4 || dv.getUint32(0, true) !== bins)
      return waveSource(channels, sr);
    const peaks = new Float32Array(bins);
    for (let i = 0; i < bins; i++) peaks[i] = dv.getFloat32(4 + i * 4, true);
    return { channels, sr, peaks, duration: frames / sr };
  }
  return waveSource(channels, sr);
}
