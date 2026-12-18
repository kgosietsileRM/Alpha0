import { clearScopes, scopeAt, scopesReady } from './scopes';
import type { Playback } from './playhead';
import { Sequence, monitorRate, schedule } from './queue';
import { chain, isProcessor, processors } from '@/reel/specs';
import { ConsoleMix, type Meter, type MonitorTap } from '@/reel/mix';
import { crossGain, cutsFor, laneId, mediaActive } from '@/reel/timing';
import { asSound } from '@/nodes/evaluate';
import { ancestors } from '@/nodes/graph';
import {
  audioOn,
  audioPrograms,
  groupResult,
  isVisible,
  layerAt,
  liveNumber,
  sceneFrame,
  sampleAudioGraph,
} from '@/nodes/runtime';
import { waveform } from '@/nodes/signals';
import type { SoundPart } from '@/nodes/types';
import { inGroup, localTime, sources } from '@/engine/compositor';
import { type Sound } from '@/engine/types';
import { val } from '@/model/interpolate';
import { clamp, seedRand } from '@/model/math';
import { isIn } from '@/model/tracks';
import { type Layer, type Scene } from '@/model/types';
import { scene } from '@/state/access';
import { editor, readUI, workingProject } from '@/state/editor';

/* Original six-second, 120 bpm loop. Fall back to silent transport if audio is blocked. */
export function waveSource(channels: Float32Array[], sr: number): Sound {
  let len = channels[0].length,
    peaks = new Float32Array(Math.min(10000, Math.max(1, Math.floor(len / 32))));
  for (let i = 0; i < len; i++) {
    let j = Math.floor((i * peaks.length) / len);
    peaks[j] = Math.max(peaks[j], Math.abs(channels[0][i]), Math.abs(channels[1]?.[i] ?? 0));
  }
  return { channels, sr, peaks, duration: len / sr };
}

/** Studio SFX and recorded takes are stored as uncomplicated PCM16 WAVs.
 * Read these at their original rate instead of resampling them on every
 * project reload according to the listener's current audio device. */
export function localPCMLayout(bytes: ArrayBuffer) {
  if (bytes.byteLength <= 44) return;
  const v = new DataView(bytes);
  const channels = v.getUint16(22, true),
    rate = v.getUint32(24, true);
  if (
    v.getUint32(0) !== 0x52494646 ||
    v.getUint32(8) !== 0x57415645 ||
    v.getUint32(12) !== 0x666d7420 ||
    v.getUint32(16, true) !== 16 ||
    v.getUint16(20, true) !== 1 ||
    v.getUint16(34, true) !== 16 ||
    v.getUint32(36) !== 0x64617461 ||
    v.getUint32(40, true) !== bytes.byteLength - 44 ||
    ![1, 2].includes(channels) ||
    rate < 8000 ||
    rate > 192000
  )
    return;
  const count = (bytes.byteLength - 44) / channels / 2;
  if (!Number.isInteger(count)) return;
  return { channels, rate, count };
}
export function localPCM(bytes: ArrayBuffer) {
  const layout = localPCMLayout(bytes);
  if (!layout) return;
  const { channels, rate, count } = layout,
    v = new DataView(bytes);
  const data = Array.from({ length: channels }, () => new Float32Array(count));
  for (let i = 0; i < count; i++)
    for (let c = 0; c < channels; c++) data[c][i] = v.getInt16(44 + (i * channels + c) * 2, true) / 32768;
  return waveSource(data, rate);
}
export function synthSong() {
  let sr = 24000,
    len = sr * 6,
    data = new Float32Array(len),
    r = seedRand(148);
  const osc = (freq: number, t: number) => Math.sin(6.28318 * freq * t),
    hz = (n: number) => 55 * 2 ** (n / 12);
  for (let i = 0; i < len; i++) {
    let t = i / sr,
      b = t % 0.5,
      s = t % 0.25,
      u = t % 0.125,
      step = Math.floor(t * 4),
      bar = Math.floor(t / 2),
      base = [0, -5, -2][bar],
      h = hz(base),
      noise = r() * 2 - 1;
    let kick = 0.84 * osc(49 + 71 * Math.exp(-b * 33), b) * Math.exp(-b * 12),
      snare = (Math.floor(t * 2) % 2 ? noise * 0.38 + 0.27 * osc(185, b) : 0) * Math.exp(-b * 16);
    let bass =
      (osc(h, s) + 0.22 * osc(h * 2, s) + 0.16 * osc(h * 3, s)) *
      0.28 *
      Math.exp(-s * 6) *
      Math.min(1, 80 * s);
    let hats = (step % 2 ? 0.19 : 0.048) * noise * Math.exp(-u * 49);
    let arp = hz(
      base + [24, 31, 36, 39, 34, 31, 24, 27][step % 8] + (bar && [3, 7].includes(step % 8) ? 1 : 0)
    );
    let lead =
      (osc(arp, s) + 0.36 * osc(arp * 2.005, s) + 0.24 * osc(arp * 0.5, s)) *
      0.13 *
      Math.exp(-s * 8) *
      Math.min(s * 64, 1);
    let padSum = 0;
    for (let n of [12, 19, bar ? 28 : 27]) padSum += osc(hz(base + n), t);
    let pad = padSum * 0.036 * Math.sin(((t % 2) * Math.PI) / 2);
    let out = kick + bass + snare + lead + hats + pad;
    data[i] =
      Math.max(-1, Math.min(1, out * 0.87 + (i > 9000 ? data[i - 9000] * 0.13 : 0))) *
      Math.min(1, (6 - t) * 42);
  }
  return waveSource([data], sr);
}
const nestedSound = new Map<string, Sound>();
const hasAutomation = (l: Layer) =>
  l.reel ||
  l.nodeGraph ||
  l.props.nodeVisible?.bake ||
  l.props.nodeMute?.bake ||
  l.props.nodeFadeIn?.bake ||
  l.props.nodeFadeOut?.bake ||
  l.props.nodeRate?.bake ||
  l.props.source?.bake;

export function audibles(sc: Scene = scene(), seen: string[] = []): Layer[] {
  if (seen.includes(sc.id) || seen.length > 6) return [];
  let solo = sc.layers.some((l) => l.solo && l.type === 'audio');
  const automated = sc.layers.some(hasAutomation);
  return sc.layers.filter(
    (l) =>
      !l.reel?.reference &&
      !l.reel?.silent &&
      ((l.nodeGraph &&
        !l.nodeGraph.disabled &&
        l.nodeGraph.nodes.some((n) => n.kind === 'audioOut' && !n.muted)) ||
        sources[l.src]?.channels ||
        (l.child &&
          workingProject().scenes[l.child] &&
          audibles(workingProject().scenes[l.child], [...seen, sc.id]).length)) &&
      ((automated && (l.folder || hasAutomation(l))) || (!l.muted && !l.hidden && !inGroup(l, sc))) &&
      (!solo || l.solo)
  );
}

function soundFor(l: Layer, depth = 0): Sound | null | undefined {
  if (sources[l.src]?.channels) return sources[l.src] as Sound;
  if (depth > 5 || !l.child) return null;
  let child = workingProject().scenes[l.child];
  if (!child) return null;
  let key = child.id + '-' + editor().revision;
  if (!nestedSound.has(key)) {
    if (nestedSound.size > 6) nestedSound.clear();
    let sr = 24000;
    let frames = Math.min(child.n, child.fps * 240);
    nestedSound.set(key, waveSource(mixAudio(child, 0, frames, 1, sr, depth + 1), sr));
  }
  return nestedSound.get(key);
}

export function peakAt(l: Layer, f: number, sc = scene()) {
  let a = sources[l.src];
  if (!a?.peaks || !isIn(l, f)) return 0;
  return a.peaks[Math.floor((localTime(l, f, sc) * a.peaks.length) / a.duration! / sc.fps)] || 0;
}

export function audioLevel(sc: Scene, f: number): number {
  let a = 0;
  for (let l of audibles(sc)) for (let i = 0; i < 8; i++) a = Math.max(a, peakAt(l, f + i / 8, sc));
  return a;
}

export function ampAt(l: Layer, f: number, sc: Scene) {
  let gain = 10 ** (clamp(val(l, 'level', f, sc), -85, 12) / 20);
  const a = liveNumber(l, 'nodeFadeIn', f, sc) ?? l.fadeIn,
    b = liveNumber(l, 'nodeFadeOut', f, sc) ?? l.fadeOut;
  return gain * Math.max(0, Math.min(1, a ? (f - l.in) / a : 1, b ? (l.out - f) / b : 1));
}

/** Read the signal immediately upstream of an insert without bypass edits. */
export type AudioTap = NodeAudioTap | MonitorTap | { clip: string; unit: string };
export interface NodeAudioTap {
  group: string;
  node: string;
}
/** For node-routed scenes, evaluate automation once per timeline frame. Audio
 * sampling is still at the requested sample rate, including variable-speed video. */
function mixGraphAudio(
  sc: Scene,
  from: number,
  rate: number,
  sr: number,
  depth: number,
  channels: Float32Array<ArrayBuffer>[],
  tap?: AudioTap,
  levels?: Map<number, Meter>,
  live?: MixStream
) {
  const offsetFrame = live?.offset ?? 0;
  const n = channels[0].length,
    step = (rate * sc.fps) / sr;
  const laneMap = new Map(sc.layers.map((l) => [l.id, l]));
  const tracks = new Map<string, Sound | ChildAudio>();
  for (const l of sc.layers) {
    if (l.type === 'group') continue;
    const s = live ? live.source(l) : soundFor(l, depth);
    if (s) tracks.set(l.id, s);
  }
  const solo = sc.layers.some((l) => l.solo && (l.type === 'audio' || l.type === 'group'));
  const groups = sc.layers.filter((l) => l.nodeGraph);
  const passesSolo = (l: Layer) => !solo || l.solo || inGroup(l, sc, (p) => p.solo);
  const audible = (l: Layer, k: number) =>
    !l.reel?.reference &&
    !l.reel?.silent &&
    mediaActive(l, k, sc, true) &&
    isVisible(l, sc, k) &&
    audioOn(l, sc, k) &&
    !inGroup(l, sc, (p) => !isVisible(p, sc, k) || !audioOn(p, sc, k));
  const effects = !!(
    sc.mix?.length ||
    levels ||
    sc.layers.some(
      (l) =>
        l.reel || l.nodeGraph?.nodes.some((n) => isProcessor(n.kind) && processors[n.kind].type === 'audio')
    )
  );
  const desk =
    live?.desk ??
    (effects
      ? new ConsoleMix(
          tap && !('strip' in tap) ? { ...sc, mix: undefined } : sc,
          sr,
          Math.min(n, Math.ceil(1 / Math.abs(step)) + 3),
          !!levels,
          tap && 'strip' in tap ? tap : undefined
        )
      : undefined);
  const cuts = new Map(sc.layers.map((l) => [l.id, cutsFor(l, sc, true)]));
  for (let j = 0; j < n;) {
    const k = Math.floor(from + (offsetFrame + j) * step + 1e-8);
    let end = j + 1;
    while (end < n && Math.floor(from + (offsetFrame + end) * step + 1e-8) === k) end++;
    const frame = sceneFrame(sc, k);
    const routed: (SoundPart & { host?: string })[] = [];
    if (tap && 'clip' in tap) {
      routed.push({ id: tap.clip, gain: 1, pan: 0 });
    } else if (tap && 'group' in tap) {
      const ports = frame.graphs.get(tap.group)?.inputs.get(tap.node);
      routed.push(...(asSound(ports?.audio)?.parts ?? []));
    } else {
      for (const id of tracks.keys()) if (!frame.audio.has(id)) routed.push({ id, gain: 1, pan: 0 });
      for (const g of groups) {
        if (!audible(g, k)) continue;
        for (const bus of groupResult(g, sc, k)?.audio ?? []) {
          for (const p of bus.parts) {
            if (p.id) routed.push({ ...p, host: g.id });
            else if (passesSolo(g)) {
              let { gain, pan } = p;
              for (const a of [g, ...ancestors(g, sc)]) {
                gain *= ampAt(a, k, sc);
                pan += val(a, 'pan', k, sc);
              }
              routed.push({ ...p, gain, pan, host: g.id });
            }
          }
        }
      }
    }
    // Anchor oscillator phase to the project even when a bounded preroll starts mid-scene.
    if (live && !depth) live.desk.scope = scopeAt(k);
    desk?.start(end - j, Math.round((from * sr) / sc.fps) + offsetFrame + j);
    const copies = new Map<string, number>();
    for (const part of routed) {
      const l = part.id ? laneMap.get(part.id) : undefined;
      const s = part.id ? tracks.get(part.id) : undefined;
      if (part.id && (!s || !l || !audible(l, k) || !passesSolo(l))) continue;
      let gain = part.gain,
        pan = part.pan,
        nextGain = part.gain,
        nextPan = part.pan;
      if (l) {
        for (const a of [l, ...ancestors(l, sc)]) {
          gain *= ampAt(a, k, sc);
          pan += val(a, 'pan', k, sc);
          nextGain *= ampAt(a, k + 1, sc);
          nextPan += val(a, 'pan', k + 1, sc);
        }
      }
      if (!gain && !nextGain) continue;
      const left = gain * clamp(1 - pan / 100, 0, 1),
        right = gain * clamp(1 + pan / 100, 0, 1);
      const fadeL = nextGain * clamp(1 - nextPan / 100, 0, 1) - left,
        fadeR = nextGain * clamp(1 + nextPan / 100, 0, 1) - right;
      const dest = desk?.input() ?? channels;
      const offset = desk ? j : 0;
      if (part.frequency !== undefined) {
        const frequency = part.frequency;
        for (let i = j; i < end; i++) {
          const sample = waveform(
            part.wave || 'Sine',
            ((from + (offsetFrame + i) * step) * frequency) / sc.fps
          );
          dest[0][i - offset] += sample * left;
          dest[1][i - offset] += sample * right;
        }
      } else if (l && s) {
        const start = localTime(l, k, sc),
          after = localTime(l, k + 1, sc);
        let delta = after - start;
        if (Math.abs(delta) > 10)
          delta = (layerAt(l, sc, k).reverse ? -1 : 1) * (liveNumber(l, 'nodeRate', k, sc) ?? l.rate ?? 1);
        const sides = cuts.get(l.id) ?? [],
          crossId = l.type === 'audio' ? (l.reel?.pair ?? l.id) : l.id;
        const frameSize = s.sr / sc.fps;
        // A reversed picture starts on the final source frame. Its sound
        // starts at the last SAMPLE of that frame, not the first sample.
        const shift = l.reel && layerAt(l, sc, k).reverse ? frameSize - 1 : 0;
        const child = s instanceof ChildAudio ? s : undefined;
        let a = s.channels[0],
          b = s.channels[1] ?? a,
          base = child?.base ?? 0;
        for (let i = j; i < end; i++) {
          const u = from + (offsetFrame + i) * step - k;
          const position = (start + u * delta) * frameSize + shift;
          const index = Math.floor(position + 1e-8);
          if (child && (index < base || index + 1 >= base + a.length)) {
            if (!child.cover(index)) continue;
            base = child.base;
            [a, b] = child.channels;
          }
          const p = index - base;
          if (p < 0 || p >= a.length) continue;
          const fraction = p + 1 < a.length ? Math.max(0, position - index) : 0;
          const leftSample = fraction ? a[p] + fraction * (a[p + 1] - a[p]) : a[p];
          const rightSample = fraction ? b[p] + fraction * (b[p + 1] - b[p]) : b[p];
          const amp = sides.length ? crossGain(sides, crossId, from + (offsetFrame + i) * step) : 1;
          dest[0][i - offset] += leftSample * (left + u * fadeL) * amp;
          dest[1][i - offset] += rightSample * (right + u * fadeR) * amp;
        }
      }
      if (desk) {
        let raw = l && !part.dry && l.reel?.rack ? chain(l, 'audio', (key) => val(l, key, k, sc)) : [];
        if (tap && 'clip' in tap && l?.reel?.rack) {
          const rack = l.reel.rack,
            stop = rack.findIndex((u) => u.id === tap.unit);
          raw = raw.filter((p) => rack.findIndex((u) => u.id === p.id) < stop);
        }
        const tag = (part.id ?? 'tone') + '/' + (part.rack ?? []).map((t) => t.id).join(':');
        const ix = copies.get(tag) ?? 0;
        copies.set(tag, ix + 1);
        desk.send(
          tag + '/' + ix,
          l ? laneId(l) : '',
          raw.concat(part.rack ?? []),
          part.host ? 'node:' + part.host : 'clip:' + part.id,
          raw.length && part.host ? { count: raw.length, source: 'clip:' + part.id } : undefined
        );
      }
    }
    if (desk) {
      const meters = desk.finish(channels, j);
      if (levels && live && levels.size >= 64 && !levels.has(k)) levels.delete(levels.keys().next().value!);
      if (levels && levels.size < 24000) levels.set(k, meters);
      if (live && !depth) {
        if (desk.scope) scopesReady(k);
        // A long video frame can hold many blocks. Don't wait for a visible
        // frame change to refresh the meters on a one-frame loop.
        if (levels && k === readUI().frame) for (const notify of meterListeners) notify();
      }
    }
    j = end;
  }
  return channels;
}

export function hasHistory(sc: Scene) {
  return (
    !!sc.mix?.some((row) => row.rack?.length || row.duck || row.sends) ||
    sc.layers.some(
      (l) =>
        l.reel?.rack?.some((u) => processors[u.kind].type === 'audio') ||
        l.nodeGraph?.nodes.some((n) => isProcessor(n.kind) && processors[n.kind].type === 'audio')
    )
  );
}
export interface DirectMixSource {
  sr: number;
  left: Float32Array;
  right: Float32Array;
}
export interface DirectMixLayer {
  source: number;
  fromMinusFrame: number;
  step: number;
  sourceStart: number;
  sourceDelta: number;
  frameSize: number;
  leftGain: number;
  leftFade: number;
  rightGain: number;
  rightFade: number;
}
export interface DirectMixEvent {
  start: number;
  count: number;
  layers: DirectMixLayer[];
}
export interface DirectMixPlan {
  sr: number;
  frames: number;
  sources: DirectMixSource[];
  events: DirectMixEvent[];
}

/** Bounded native offline path for plain audio clips without mixer DSP.
 * Returns undefined whenever the existing graph/console renderer must run. */
export function directMixPlan(
  sc: Scene,
  from: number,
  frames: number,
  rate = 1,
  sr = 32000
): DirectMixPlan | undefined {
  if (
    !Number.isFinite(rate) ||
    rate === 0 ||
    !Number.isFinite(from) ||
    !Number.isFinite(frames) ||
    frames < 0 ||
    sc.mix?.length ||
    hasHistory(sc) ||
    sc.layers.some((l) => l.nodeGraph || l.child || l.reel) ||
    sc.layers.some((l) => l.type !== 'audio' && sources[l.src]?.channels)
  )
    return;
  const tracks = new Map(sc.layers.filter((l) => sources[l.src]?.channels).map((l) => [l.id, l])),
    planSources: DirectMixSource[] = [],
    sourceIndex = new Map<string, number>();
  for (const l of tracks.values()) {
    if (sourceIndex.has(l.src)) continue;
    const s = sources[l.src] as Sound;
    sourceIndex.set(l.src, planSources.length);
    planSources.push({ sr: s.sr, left: s.channels[0], right: s.channels[1] ?? s.channels[0] });
  }
  const n = Math.max(1, Math.round(((frames / sc.fps) * sr) / Math.abs(rate))),
    step = (rate * sc.fps) / sr,
    solo = sc.layers.some((l) => l.solo && (l.type === 'audio' || l.type === 'group')),
    passesSolo = (l: Layer) => !solo || l.solo || inGroup(l, sc, (p) => p.solo),
    audible = (l: Layer, k: number) =>
      !l.reel?.reference &&
      !l.reel?.silent &&
      mediaActive(l, k, sc, true) &&
      isVisible(l, sc, k) &&
      audioOn(l, sc, k) &&
      !inGroup(l, sc, (p) => !isVisible(p, sc, k) || !audioOn(p, sc, k)),
    events: DirectMixEvent[] = [];
  for (let j = 0; j < n;) {
    const k = Math.floor(from + j * step + 1e-8);
    let end = j + 1;
    while (end < n && Math.floor(from + end * step + 1e-8) === k) end++;
    const layers: DirectMixLayer[] = [];
    for (const l of tracks.values()) {
      if (!audible(l, k) || !passesSolo(l)) continue;
      let gain = 1,
        pan = 0,
        nextGain = 1,
        nextPan = 0;
      for (const a of [l, ...ancestors(l, sc)]) {
        gain *= ampAt(a, k, sc);
        pan += val(a, 'pan', k, sc);
        nextGain *= ampAt(a, k + 1, sc);
        nextPan += val(a, 'pan', k + 1, sc);
      }
      if (!gain && !nextGain) continue;
      const left = gain * clamp(1 - pan / 100, 0, 1),
        right = gain * clamp(1 + pan / 100, 0, 1),
        fadeL = nextGain * clamp(1 - nextPan / 100, 0, 1) - left,
        fadeR = nextGain * clamp(1 + nextPan / 100, 0, 1) - right,
        start = localTime(l, k, sc),
        after = localTime(l, k + 1, sc);
      let delta = after - start;
      if (Math.abs(delta) > 10)
        delta = (layerAt(l, sc, k).reverse ? -1 : 1) * (liveNumber(l, 'nodeRate', k, sc) ?? l.rate ?? 1);
      const s = sources[l.src] as Sound;
      layers.push({
        source: sourceIndex.get(l.src)!,
        fromMinusFrame: from + j * step - k,
        step,
        sourceStart: start,
        sourceDelta: delta,
        frameSize: s.sr / sc.fps,
        leftGain: left,
        leftFade: fadeL,
        rightGain: right,
        rightFade: fadeR,
      });
    }
    if (layers.length) events.push({ start: j, count: end - j, layers });
    j = end;
  }
  return { sr, frames: n, sources: planSources, events };
}

export function mixAudio(
  sc: Scene,
  from: number,
  frames: number,
  rate = 1,
  sr = 32000,
  depth = 0,
  tap?: AudioTap,
  levels?: Map<number, Meter>
) {
  const n = Math.max(1, Math.round(((frames / sc.fps) * sr) / Math.abs(rate))),
    channels = [new Float32Array(n), new Float32Array(n)];
  // A newly materialized strip must not change the dry PCM. Even a single
  // unprocessed layer uses the same sample clock, interpolation, fades and
  // pan as the graph renderer. Only the extra DSP/bus pass is optional.
  if (!tap && !levels && !sc.mix?.length && !sc.layers.some(hasAutomation) && !audibles(sc).length)
    return channels;
  // Bring delay, filter and dynamics history up to the requested edit point.
  // Render a bounded lead-in at sample rate, then discard it, never padding
  // the exported range. Negative-speed transport starts a fresh effect tail.
  const stateful = hasHistory(sc);
  if (rate === 1 && stateful && from > 0 && (!levels || frames > 1)) {
    const start = Math.max(0, from - Math.ceil(sc.fps * 5)),
      extra = Math.round(((from - start) * sr) / sc.fps);
    const full = [new Float32Array(n + extra), new Float32Array(n + extra)];
    sampleAudioGraph(() => mixGraphAudio(sc, start, rate, sr, depth, full, tap, levels));
    channels[0].set(full[0].subarray(extra));
    channels[1].set(full[1].subarray(extra));
    return channels;
  }
  return sampleAudioGraph(() => mixGraphAudio(sc, from, rate, sr, depth, channels, tap, levels));
}
/** Playback only. The same frame splitter, source interpolation, routing and
 * processors as mixAudio, but a persistent DSP bank and an absolute sample
 * cursor. Project snapshots change on a parameter preview, commit or undo;
 * timing/graphics ticks alone never rebuild the console or the audio graph. */
export class MixStream {
  readonly desk: ConsoleMix;
  private snapshot = editor().project;
  private programs = audioPrograms();
  private children = new Map<string, ChildAudio>();
  offset = 0;
  constructor(
    private current: Scene,
    private readonly from: number,
    private readonly speed: number,
    private readonly sr = monitorRate,
    private readonly depth = 0
  ) {
    this.desk = new ConsoleMix(current, sr, Math.ceil(sr / (current.fps * Math.abs(speed))) + 3, !depth);
  }
  source(l: Layer) {
    if (sources[l.src]?.channels) return sources[l.src] as Sound;
    if (!l.child || this.depth > 5) return;
    const sc = workingProject().scenes[l.child];
    if (!sc) return;
    let track = this.children.get(l.id);
    if (!track || track.sc !== sc) {
      if (!audibles(sc).length) return;
      this.children.set(l.id, (track = new ChildAudio(sc, this.depth + 1)));
    }
    return track;
  }
  read(sc: Scene, count: number, levels?: Map<number, Meter>) {
    const channels = [new Float32Array(count), new Float32Array(count)];
    if (this.snapshot !== editor().project || sc !== this.current) {
      this.desk.configure(sc);
      this.current = sc;
      this.snapshot = editor().project;
      for (const [id, c] of this.children) {
        if (
          workingProject().scenes[c.sc.id] !== c.sc ||
          !sc.layers.some((l) => l.id === id && l.child === c.sc.id)
        )
          this.children.delete(id);
        else c.check();
      }
    }
    sampleAudioGraph(
      () => mixGraphAudio(sc, this.from, this.speed, this.sr, this.depth, channels, undefined, levels, this),
      this.programs
    );
    this.offset += count;
    return channels;
  }
}

/** A precomp can be hours long. Pull a small source window with one guard
 * sample for interpolation instead of reprinting an entire movie per edit. */
class ChildAudio {
  readonly sr = 24000;
  private readonly size = 3072;
  private stream?: MixStream;
  private signature: string;
  base = 0;
  channels = [new Float32Array(0), new Float32Array(0)];
  constructor(
    readonly sc: Scene,
    private depth: number
  ) {
    this.signature = this.key();
  }
  private key() {
    return JSON.stringify([this.sc, workingProject().nodeTypes]);
  }
  check() {
    const k = this.key();
    if (k !== this.signature || this.sc.layers.some((l) => l.child)) {
      this.signature = k;
      this.stream = undefined;
      this.channels = [new Float32Array(0), new Float32Array(0)];
    }
  }
  cover(index: number) {
    const { sc, sr, size } = this,
      len = Math.round((sc.n * sr) / sc.fps);
    if (index < 0 || index >= len) return false;
    const base = Math.floor(index / size) * size,
      n = Math.min(size, len - base);
    if (this.stream && base === this.base + size) {
      const data = this.stream.read(sc, n);
      this.channels = data.map((ch, i) => {
        const block = new Float32Array(n + 1);
        block[0] = this.channels[i][size];
        block.set(ch, 1);
        return block;
      });
    } else {
      const lead = hasHistory(sc) ? Math.min(base, sr) : 0;
      this.stream = new MixStream(sc, ((base - lead) * sc.fps) / sr, 1, sr, this.depth);
      if (lead) this.stream.read(sc, lead);
      this.channels = this.stream.read(sc, n + 1);
    }
    this.base = base;
    return true;
  }
}

let readback: { id: string; values: Map<number, Meter> } | undefined;
const meterListeners = new Set<() => void>();
export function watchMeter(listener: () => void) {
  meterListeners.add(listener);
  return () => {
    meterListeners.delete(listener);
  };
}
export function meterAt(sc: Scene, f: number): Meter {
  if (editor().playing) return readback?.id === sc.id ? (readback.values.get(f) ?? {}) : {};
  const levels = new Map<number, Meter>();
  mixAudio(sc, f, 1, 1, 24000, 0, undefined, levels);
  return levels.get(f) ?? {};
}
export let audioGain: GainNode | null = null;
let audioContext: AudioContext | null = null;
let voice: AudioBufferSourceNode | null = null;
let lastScrub = 0;
export function getAudio() {
  try {
    if (!audioContext) {
      const Audio =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      audioContext = new Audio();
      audioGain = audioContext.createGain();
      audioGain.connect(audioContext.destination);
    }
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    audioGain!.gain.value = readUI().mute ? 0 : readUI().volume;
    return audioContext;
  } catch {
    return null;
  }
}

let monitor: ReturnType<typeof schedule> | undefined;
/** Give Web Audio first use of a display tick, even when timer callbacks
 * are running behind canvas, video decoding or React layout. */
export function fillMonitor() {
  monitor?.fill();
}
export function stopSound() {
  monitor?.stop();
  monitor = undefined;
  readback = undefined;
  clearScopes();
  if (!voice) return;
  try {
    voice.stop();
    voice.disconnect();
  } catch {}
  voice = null;
}

/** Normal playback is continuous. The one-shot path below is reserved for
 * short scrub cues and deterministic export destinations. Start even on a
 * silent timeline: unmuting a layer or patching a new tone must work live. */
export function monitorPlayback(plan: Playback) {
  stopSound();
  const ac = getAudio();
  if (!ac || !audioGain) return performance.now();
  const levels = new Map<number, Meter>();
  readback = { id: plan.scene, values: levels };
  const queue = new Sequence(plan, (from, rate, first) => {
    const sc = scene(),
      sr = monitorRate;
    const origin = rate < 0 ? from + 1 + (rate * sc.fps) / sr : from;
    const start = first && rate === 1 && hasHistory(sc) ? Math.max(0, from - Math.ceil(sc.fps * 5)) : origin;
    const stream = new MixStream(sc, start, rate);
    const skip = Math.round(((origin - start) * sr) / sc.fps);
    if (skip > 0) stream.read(sc, skip);
    return { read: (n) => stream.read(scene(), n, levels) };
  });
  monitor = schedule(ac, audioGain, queue);
  return monitor.anchor;
}
export function audioPlay(from: number, frames: number, speed: number, dest: AudioNode | null = null) {
  stopSound();
  if ((!dest && readUI().mute) || !audibles().length || frames <= 0) return;
  let ac = getAudio();
  if (!ac) return;
  const count = Math.min(frames, scene().fps * Math.abs(speed) * 240),
    cc = mixAudio(scene(), from, count, speed),
    buf = ac.createBuffer(2, cc[0].length, 32000);
  cc.forEach((arr, i) => buf.copyToChannel(arr, i));
  voice = ac.createBufferSource();
  voice.buffer = buf;
  voice.connect(dest || audioGain!);
  const cue = voice;
  cue.onended = () => {
    if (voice === cue) voice = null;
    cue.disconnect();
  };
  voice.start();
}

export function scrubSound() {
  let now = performance.now();
  if (!editor().playing && readUI().scrub && !readUI().mute && now - lastScrub > 58) {
    lastScrub = now;
    audioPlay(readUI().frame, scene().fps * 0.072, 1);
  }
}

export function closeAudio() {
  stopSound();
  if (audioContext && audioContext.state !== 'closed') void audioContext.close();
  audioContext = null;
  audioGain = null;
}
