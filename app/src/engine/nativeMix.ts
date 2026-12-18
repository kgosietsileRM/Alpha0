import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Scene } from '@/model/types';
import { directMixPlan, mixAudio, type AudioTap, type DirectMixPlan } from './audio';

const MAX_NATIVE_BYTES = 64 * 1024 * 1024;
const MAX_OUTPUT_FRAMES = 24_000_000;
const MAX_SOURCES = 4096;

function finite(value: number) {
  return Number.isFinite(value);
}

/** Serialize the bounded direct-clip plan. Undefined keeps the browser path. */
export function encodeDirectMixPlan(plan: DirectMixPlan): Uint8Array<ArrayBuffer> | undefined {
  const { sr, frames, sources, events } = plan;
  if (
    !Number.isInteger(frames) ||
    frames < 1 ||
    frames > MAX_OUTPUT_FRAMES ||
    !Number.isInteger(sr) ||
    sr < 8000 ||
    sr > 192000 ||
    sources.length > MAX_SOURCES
  )
    return;
  let size = 12;
  for (const source of sources) {
    if (
      !Number.isInteger(source.sr) ||
      source.sr < 8000 ||
      source.sr > 192000 ||
      source.left.length !== source.right.length ||
      source.left.length > MAX_NATIVE_BYTES / 8
    )
      return;
    size += 8 + source.left.length * 8;
    if (size > MAX_NATIVE_BYTES) return;
  }
  size += 4;
  for (const event of events) {
    if (
      !Number.isInteger(event.start) ||
      !Number.isInteger(event.count) ||
      event.start < 0 ||
      event.count < 1 ||
      event.start + event.count > frames ||
      !event.layers.length
    )
      return;
    size += 12;
    if (size + event.layers.length * 76 > MAX_NATIVE_BYTES) return;
    for (const layer of event.layers) {
      if (
        !Number.isInteger(layer.source) ||
        layer.source < 0 ||
        layer.source >= sources.length ||
        !finite(layer.fromMinusFrame) ||
        !finite(layer.step) ||
        !finite(layer.sourceStart) ||
        !finite(layer.sourceDelta) ||
        !finite(layer.frameSize) ||
        !finite(layer.leftGain) ||
        !finite(layer.leftFade) ||
        !finite(layer.rightGain) ||
        !finite(layer.rightFade)
      )
        return;
      size += 76;
    }
  }
  if (size > MAX_NATIVE_BYTES) return;
  const input = new Uint8Array(size),
    view = new DataView(input.buffer);
  let offset = 0;
  const u32 = (value: number) => {
    view.setUint32(offset, value, true);
    offset += 4;
  };
  const f64 = (value: number) => {
    view.setFloat64(offset, value, true);
    offset += 8;
  };
  u32(sr);
  u32(frames);
  u32(sources.length);
  for (const source of sources) {
    u32(source.sr);
    u32(source.left.length);
    new Float32Array(input.buffer, offset, source.left.length).set(source.left);
    offset += source.left.length * 4;
    new Float32Array(input.buffer, offset, source.right.length).set(source.right);
    offset += source.right.length * 4;
  }
  u32(events.length);
  for (const event of events) {
    u32(event.start);
    u32(event.count);
    u32(event.layers.length);
    for (const layer of event.layers) {
      u32(layer.source);
      f64(layer.fromMinusFrame);
      f64(layer.step);
      f64(layer.sourceStart);
      f64(layer.sourceDelta);
      f64(layer.frameSize);
      f64(layer.leftGain);
      f64(layer.leftFade);
      f64(layer.rightGain);
      f64(layer.rightFade);
    }
  }
  return input;
}

import { consoleMixPlan, encodeConsoleMixPlan } from './nativeConsole';
import { encodeGraphMixPlan, graphMixPlan } from './nativeGraphMix';

/** Offline direct-clip or console mix in Rust. Undefined keeps the TypeScript mixer. */
export async function mixAudioNative(
  sc: Scene,
  from: number,
  frames: number,
  rate = 1,
  sr = 32000,
  tap?: AudioTap
): Promise<[Float32Array, Float32Array] | undefined> {
  if (tap || !isTauri() || new Uint8Array(new Uint32Array([1]).buffer)[0] !== 1) return;
  const direct = directMixPlan(sc, from, frames, rate, sr);
  if (direct) {
    const input = encodeDirectMixPlan(direct);
    if (!input) return;
    try {
      const output = await invoke<ArrayBuffer>('mix_direct_audio', input);
      if (!(output instanceof ArrayBuffer) || output.byteLength !== direct.frames * 8)
        throw Error('Invalid native mix response');
      const left = new Float32Array(output, 0, direct.frames).slice(),
        right = new Float32Array(output, direct.frames * 4, direct.frames).slice();
      return [left, right];
    } catch (error) {
      console.warn('Native audio mix unavailable; using browser mixer.', error);
      return;
    }
  }
  const graph = graphMixPlan(sc, from, frames, rate, sr),
    graphInput = graph && encodeGraphMixPlan(graph);
  if (graph && graphInput) {
    try {
      const output = await invoke<ArrayBuffer>('mix_graph_audio', graphInput);
      if (!(output instanceof ArrayBuffer) || output.byteLength !== graph.frames * 8)
        throw Error('Invalid native graph mix response');
      return [
        new Float32Array(output, 0, graph.frames).slice(),
        new Float32Array(output, graph.frames * 4, graph.frames).slice(),
      ];
    } catch (error) {
      console.warn('Native graph mix unavailable; using browser mixer.', error);
      return;
    }
  }
  const plan = consoleMixPlan(sc, from, frames, rate, sr),
    input = plan && encodeConsoleMixPlan(plan);
  if (!input || !plan) return;
  try {
    const output = await invoke<ArrayBuffer>('mix_console_audio', input);
    if (!(output instanceof ArrayBuffer) || output.byteLength !== plan.frames * 8)
      throw Error('Invalid native console mix response');
    const left = new Float32Array(output, 0, plan.frames).slice(),
      right = new Float32Array(output, plan.frames * 4, plan.frames).slice();
    return [left, right];
  } catch (error) {
    console.warn('Native console mix unavailable; using browser mixer.', error);
  }
}

/** Desktop offline export prefers Rust; portable/browser uses the TS mixer. */
export async function renderAudioMix(
  sc: Scene,
  from: number,
  frames: number,
  rate = 1,
  sr = 32000,
  tap?: AudioTap
): Promise<Float32Array[]> {
  return (
    (await mixAudioNative(sc, from, frames, rate, sr, tap)) ?? mixAudio(sc, from, frames, rate, sr, 0, tap)
  );
}
