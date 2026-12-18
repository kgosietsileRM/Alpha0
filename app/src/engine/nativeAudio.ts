import { invoke, isTauri } from '@tauri-apps/api/core';
import { localPCM, localPCMLayout, waveSource } from './audio';
import type { Sound } from './types';

const MAX_NATIVE_BYTES = 64 * 1024 * 1024;

/** Preserve the portable decoder if the native shell is absent or unavailable. */
export async function decodeStudioPCM(bytes: ArrayBuffer): Promise<Sound | undefined> {
  const layout = localPCMLayout(bytes);
  if (!layout) return;
  if (isTauri() && bytes.byteLength <= MAX_NATIVE_BYTES) {
    try {
      const output = await invoke<ArrayBuffer>('decode_local_pcm', new Uint8Array(bytes));
      if (!(output instanceof ArrayBuffer) || output.byteLength < 16)
        throw Error('Invalid native PCM response');
      const v = new DataView(output),
        { rate, channels, count } = layout,
        peaksCount = Math.min(10000, Math.max(1, Math.floor(count / 32)));
      if (
        v.getUint32(0, true) !== rate ||
        v.getUint32(4, true) !== channels ||
        v.getUint32(8, true) !== count ||
        v.getUint32(12, true) !== peaksCount ||
        output.byteLength !== 16 + (count * channels + peaksCount) * 4
      )
        throw Error('Invalid native PCM response');
      let offset = 16;
      const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
      const read = (n: number) => {
        if (littleEndian) {
          const result = new Float32Array(output, offset, n).slice();
          offset += n * 4;
          return result;
        }
        const result = new Float32Array(n);
        for (let i = 0; i < n; i++, offset += 4) result[i] = v.getFloat32(offset, true);
        return result;
      };
      const samples = Array.from({ length: channels }, () => read(count));
      return { channels: samples, sr: rate, peaks: read(peaksCount), duration: count / rate };
    } catch (error) {
      console.warn('Native PCM decoding unavailable; using browser decoder.', error);
    }
  }
  return localPCM(bytes);
}

/** Prepare imported audio without moving synchronous playback work across IPC. */
export async function importedWaveSource(channels: Float32Array[], sr: number): Promise<Sound> {
  const frames = channels[0].length,
    count = channels.length,
    size = 8 + frames * count * 4;
  // Typed arrays use platform byte order; use the browser path on big-endian hosts.
  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  if (
    isTauri() &&
    littleEndian &&
    count >= 1 &&
    count <= 2 &&
    size <= MAX_NATIVE_BYTES &&
    channels.every((channel) => channel.length === frames)
  ) {
    try {
      const input = new Uint8Array(size),
        view = new DataView(input.buffer);
      view.setUint32(0, frames, true);
      view.setUint32(4, count, true);
      const payload = new Float32Array(input.buffer, 8);
      channels.forEach((channel, i) => payload.set(channel, i * frames));
      const output = await invoke<ArrayBuffer>('calculate_waveform_peaks', input);
      const bins = Math.min(10000, Math.max(1, Math.floor(frames / 32)));
      if (
        !(output instanceof ArrayBuffer) ||
        output.byteLength !== 4 + bins * 4 ||
        new DataView(output).getUint32(0, true) !== bins
      )
        throw Error('Invalid native waveform response');
      const peaks = new Float32Array(bins),
        result = new DataView(output);
      for (let i = 0; i < bins; i++) peaks[i] = result.getFloat32(4 + i * 4, true);
      return { channels, sr, peaks, duration: frames / sr };
    } catch (error) {
      console.warn('Native waveform calculation unavailable; using browser processor.', error);
    }
  }
  return waveSource(channels, sr);
}
