import { ampAt, hasHistory } from './audio';
import { sources, inGroup, localTime } from '@/engine/compositor';
import type { Sound } from '@/engine/types';
import { layerAt, liveNumber, audioOn, isVisible } from '@/nodes/runtime';
import { ancestors } from '@/nodes/graph';
import { val } from '@/model/interpolate';
import { clamp } from '@/model/math';
import type { Layer, Scene } from '@/model/types';
import { consoleRows } from '@/reel/mix';
import { stripPass } from '@/reel/insert';
import { chain, processors } from '@/reel/specs';
import { laneId, mediaActive } from '@/reel/timing';
import type { Pass, Strip, Unit } from '@/reel/types';

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_FRAMES = 24_000_000;
const MAX_SOURCES = 4096;
const MAX_PASSES = 200_000;

const audioKinds = [
  'avEQ',
  'avHigh',
  'avLow',
  'avCompressor',
  'avGate',
  'avDelay',
  'avEcho',
  'avReverb',
  'avDrive',
  'avWidth',
  'avLimit',
  'avDeEsser',
  'avHum',
  'avDenoise',
  'avPresence',
  'avChorus',
  'avFlanger',
  'avPhaser',
  'avTremolo',
  'avPan',
  'avPitch',
  'avCrush',
  'avRing',
  'avOverdrive',
] as const;
const kindCode = new Map<string, number>(audioKinds.map((kind, i) => [kind, i]));

export interface ConsolePassPlan {
  state: number;
  kind: number;
  wet: number;
  values: [string, number][];
}
export interface ConsoleSourcePlan {
  sr: number;
  left: Float32Array;
  right: Float32Array;
}
export interface ConsoleSendPlan {
  target: number;
  amount: number;
}
export interface ConsoleStripPlan {
  kind: number;
  level: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  bypass: boolean;
  route: number;
  duckSource: number;
  duckDepth: number;
  rack: ConsolePassPlan[];
  sends: ConsoleSendPlan[];
}
export interface ConsoleLayerPlan {
  key: number;
  source: number;
  strip: number;
  fromMinusFrame: number;
  step: number;
  sourceStart: number;
  sourceDelta: number;
  frameSize: number;
  leftGain: number;
  leftFade: number;
  rightGain: number;
  rightFade: number;
  passes: ConsolePassPlan[];
}
export interface ConsoleEventPlan {
  start: number;
  count: number;
  sample: number;
  layers: ConsoleLayerPlan[];
}
export interface ConsoleMixPlan {
  sr: number;
  frames: number;
  sources: ConsoleSourcePlan[];
  strips: ConsoleStripPlan[];
  master: number;
  events: ConsoleEventPlan[];
}

const stripKinds: Record<Strip['kind'], number> = {
  audio: 0,
  video: 1,
  bus: 2,
  return: 3,
  master: 4,
};

/** Offline console/rack plan for the bounded direct-clip path. Any graph,
 * transition, live tap or unsupported processor returns undefined so the
 * existing TypeScript mix remains the fallback. */
export function consoleMixPlan(
  sc: Scene,
  from: number,
  frames: number,
  rate = 1,
  sr = 32000
): ConsoleMixPlan | undefined {
  if (
    !Number.isFinite(rate) ||
    rate === 0 ||
    !Number.isFinite(from) ||
    !Number.isFinite(frames) ||
    frames < 0 ||
    !Number.isInteger(sr) ||
    sr < 8000 ||
    sr > 192000 ||
    (rate === 1 && from > 0 && hasHistory(sc)) ||
    sc.layers.some((l) => l.nodeGraph || l.child || l.reel?.cut) ||
    sc.layers.some((l) => l.type !== 'audio' && sources[l.src]?.channels)
  )
    return;
  const tracks = new Map(sc.layers.filter((l) => sources[l.src]?.channels).map((l) => [l.id, l]));
  const planSources: ConsoleSourcePlan[] = [],
    sourceIndex = new Map<string, number>();
  for (const l of tracks.values()) {
    if (sourceIndex.has(l.src)) continue;
    const s = sources[l.src] as Sound,
      left = s.channels[0],
      right = s.channels[1] ?? left;
    if (!left || left.length !== right.length || !Number.isInteger(s.sr) || s.sr < 8000 || s.sr > 192000)
      return;
    sourceIndex.set(l.src, planSources.length);
    planSources.push({ sr: s.sr, left, right });
  }
  const rows = consoleRows(sc),
    stripIndex = new Map(rows.map((s, i) => [s.id, i])),
    master = stripIndex.get('master');
  if (master === undefined) return;
  let nextState = 0,
    passCount = 0;
  const stateIds = new Map<string, number>(),
    layerKeys = new Map<string, number>();
  const stateFor = (key: string) => {
    let state = stateIds.get(key);
    if (state === undefined) stateIds.set(key, (state = nextState++));
    return state;
  };
  const encodePass = (state: number, p: Pass): ConsolePassPlan | undefined => {
    const kind = kindCode.get(p.kind);
    if (kind === undefined) return;
    const values: [string, number][] = [];
    for (const [key, value] of Object.entries(p.values)) {
      if (!Number.isFinite(value)) return;
      values.push([key, value]);
    }
    return { state, kind, wet: clamp((p.wet ?? 100) / 100, 0, 1), values };
  };
  const unitPass = (unit: Unit, key: string) => {
    if (unit.off || processors[unit.kind]?.type !== 'audio') return;
    return encodePass(stateFor(key), stripPass(unit));
  };
  const strips: ConsoleStripPlan[] = [];
  for (const strip of rows) {
    const rack: ConsolePassPlan[] = [];
    if (!strip.bypassRack)
      for (const unit of strip.rack ?? []) {
        const p = unitPass(unit, `bus:${strip.id}:${unit.id}`);
        if (p) {
          rack.push(p);
          passCount++;
        }
      }
    const sends: ConsoleSendPlan[] = [];
    for (const [id, amount] of Object.entries(strip.sends ?? {})) {
      const target = stripIndex.get(id);
      if (!(amount > 0) || target === undefined || rows[target].kind !== 'return') continue;
      if (!Number.isFinite(amount)) return;
      sends.push({ target, amount });
    }
    let duckSource = -2,
      duckDepth = 0;
    if (strip.duck) {
      duckSource = stripIndex.get(strip.duck.source) ?? -1;
      duckDepth = strip.duck.depth;
    }
    strips.push({
      kind: stripKinds[strip.kind],
      level: strip.level,
      pan: strip.pan,
      mute: !!strip.mute,
      solo: !!strip.solo,
      bypass: !!strip.bypassRack,
      route: strip.route === undefined ? -1 : (stripIndex.get(strip.route) ?? -1),
      duckSource,
      duckDepth,
      rack,
      sends,
    });
  }
  const keyForLayer = (l: Layer) => {
    let key = layerKeys.get(l.id);
    if (key === undefined) layerKeys.set(l.id, (key = layerKeys.size));
    return key;
  };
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
    events: ConsoleEventPlan[] = [];
  for (let j = 0; j < n;) {
    const k = Math.floor(from + j * step + 1e-8);
    let end = j + 1;
    while (end < n && Math.floor(from + end * step + 1e-8) === k) end++;
    const layers: ConsoleLayerPlan[] = [];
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
      const s = sources[l.src] as Sound,
        frameSize = s.sr / sc.fps,
        shift = l.reel && layerAt(l, sc, k).reverse ? 1 - 1 / frameSize : 0,
        passes: ConsolePassPlan[] = [];
      if (!l.bypass && l.reel?.rack)
        for (const p of chain(l, 'audio', (key) => val(l, key, k, sc))) {
          const encoded = encodePass(stateFor(`clip:${l.id}:${p.id}`), p);
          if (encoded) {
            passes.push(encoded);
            passCount++;
          }
        }
      layers.push({
        key: keyForLayer(l),
        source: sourceIndex.get(l.src)!,
        strip: stripIndex.get(laneId(l)) ?? -1,
        fromMinusFrame: from + j * step - k,
        step,
        sourceStart: start + shift,
        sourceDelta: delta,
        frameSize,
        leftGain: left,
        leftFade: fadeL,
        rightGain: right,
        rightFade: fadeR,
        passes,
      });
    }
    events.push({
      start: j,
      count: end - j,
      sample: Math.round((from * sr) / sc.fps) + j,
      layers,
    });
    j = end;
  }
  if (passCount > MAX_PASSES) return;
  return { sr, frames: n, sources: planSources, strips, master, events };
}

class Bytes {
  private data = new Uint8Array(4096);
  private view = new DataView(this.data.buffer);
  private at = 0;
  private ensure(n: number) {
    if (this.at + n > MAX_BYTES) throw Error('Console mix plan too large');
    if (this.at + n <= this.data.length) return;
    let size = this.data.length;
    while (size < this.at + n) size *= 2;
    if (size > MAX_BYTES) size = MAX_BYTES;
    const next = new Uint8Array(size);
    next.set(this.data.subarray(0, this.at));
    this.data = next;
    this.view = new DataView(next.buffer);
  }
  u8(value: number) {
    this.ensure(1);
    this.view.setUint8(this.at++, value);
  }
  u16(value: number) {
    this.ensure(2);
    this.view.setUint16(this.at, value, true);
    this.at += 2;
  }
  u32(value: number) {
    this.ensure(4);
    this.view.setUint32(this.at, value, true);
    this.at += 4;
  }
  i32(value: number) {
    this.ensure(4);
    this.view.setInt32(this.at, value, true);
    this.at += 4;
  }
  f64(value: number) {
    this.ensure(8);
    this.view.setFloat64(this.at, value, true);
    this.at += 8;
  }
  f32s(values: Float32Array) {
    this.ensure(values.byteLength);
    for (const value of values) {
      this.view.setFloat32(this.at, value, true);
      this.at += 4;
    }
  }
  text(value: string) {
    if (value.length > 255) throw Error('Console mix key too long');
    this.u8(value.length);
    for (let i = 0; i < value.length; i++) {
      this.ensure(1);
      this.view.setUint8(this.at++, value.charCodeAt(i) & 255);
    }
  }
  finish() {
    return this.data.slice(0, this.at) as Uint8Array<ArrayBuffer>;
  }
}

/** Serialize a bounded offline console plan. Undefined keeps the TS fallback. */
export function encodeConsoleMixPlan(plan: ConsoleMixPlan): Uint8Array<ArrayBuffer> | undefined {
  try {
    const finite = Number.isFinite;
    if (
      !Number.isInteger(plan.sr) ||
      plan.sr < 8000 ||
      plan.sr > 192000 ||
      !Number.isInteger(plan.frames) ||
      plan.frames < 1 ||
      plan.frames > MAX_FRAMES ||
      plan.sources.length > MAX_SOURCES ||
      plan.strips.length < 1 ||
      plan.strips.length > MAX_SOURCES ||
      !Number.isInteger(plan.master) ||
      plan.master < 0 ||
      plan.master >= plan.strips.length
    )
      return;
    for (const source of plan.sources) {
      if (
        !Number.isInteger(source.sr) ||
        source.sr < 8000 ||
        source.sr > 192000 ||
        source.left.length !== source.right.length ||
        source.left.length > MAX_BYTES / 8
      )
        return;
    }
    const bytes = new Bytes(),
      pass = (p: ConsolePassPlan) => {
        if (
          !Number.isInteger(p.state) ||
          p.state < 0 ||
          !Number.isInteger(p.kind) ||
          p.kind < 0 ||
          p.kind >= audioKinds.length ||
          !finite(p.wet) ||
          p.values.length > 255
        )
          throw Error('Invalid console pass');
        bytes.u32(p.state);
        bytes.u8(p.kind);
        bytes.f64(p.wet);
        bytes.u16(p.values.length);
        for (const [key, value] of p.values) {
          if (!finite(value)) throw Error('Invalid console value');
          bytes.text(key);
          bytes.f64(value);
        }
      };
    bytes.u32(plan.sr);
    bytes.u32(plan.frames);
    bytes.u32(plan.sources.length);
    for (const source of plan.sources) {
      bytes.u32(source.sr);
      bytes.u32(source.left.length);
      bytes.f32s(source.left);
      bytes.f32s(source.right);
    }
    bytes.u32(plan.strips.length);
    for (const strip of plan.strips) {
      if (
        !Number.isInteger(strip.kind) ||
        strip.kind < 0 ||
        strip.kind > 4 ||
        !finite(strip.level) ||
        !finite(strip.pan) ||
        !Number.isInteger(strip.route) ||
        strip.route < -1 ||
        strip.route >= plan.strips.length ||
        !Number.isInteger(strip.duckSource) ||
        strip.duckSource < -2 ||
        strip.duckSource >= plan.strips.length ||
        (strip.duckSource >= -1 && !finite(strip.duckDepth))
      )
        throw Error('Invalid console strip');
      bytes.u8(strip.kind);
      bytes.f64(strip.level);
      bytes.f64(strip.pan);
      bytes.u8(Number(strip.mute) | (Number(strip.solo) << 1) | (Number(strip.bypass) << 2));
      bytes.i32(strip.route);
      bytes.i32(strip.duckSource);
      bytes.f64(strip.duckDepth);
      bytes.u32(strip.rack.length);
      for (const item of strip.rack) pass(item);
      bytes.u32(strip.sends.length);
      for (const send of strip.sends) {
        if (
          !Number.isInteger(send.target) ||
          send.target < 0 ||
          send.target >= plan.strips.length ||
          !finite(send.amount)
        )
          throw Error('Invalid console send');
        bytes.u32(send.target);
        bytes.f64(send.amount);
      }
    }
    bytes.u32(plan.master);
    bytes.u32(plan.events.length);
    let totalLayers = 0;
    for (const event of plan.events) {
      if (
        !Number.isInteger(event.start) ||
        !Number.isInteger(event.count) ||
        event.start < 0 ||
        event.count < 1 ||
        event.start + event.count > plan.frames ||
        !finite(event.sample)
      )
        throw Error('Invalid console event');
      totalLayers += event.layers.length;
      if (totalLayers > 10_000_000) throw Error('Console mix plan too large');
      bytes.u32(event.start);
      bytes.u32(event.count);
      bytes.f64(event.sample);
      bytes.u32(event.layers.length);
      for (const layer of event.layers) {
        if (
          !Number.isInteger(layer.key) ||
          layer.key < 0 ||
          !Number.isInteger(layer.source) ||
          layer.source < 0 ||
          layer.source >= plan.sources.length ||
          !Number.isInteger(layer.strip) ||
          layer.strip < -1 ||
          layer.strip >= plan.strips.length
        )
          throw Error('Invalid console layer');
        bytes.u32(layer.key);
        bytes.u32(layer.source);
        bytes.i32(layer.strip);
        for (const value of [
          layer.fromMinusFrame,
          layer.step,
          layer.sourceStart,
          layer.sourceDelta,
          layer.frameSize,
          layer.leftGain,
          layer.leftFade,
          layer.rightGain,
          layer.rightFade,
        ]) {
          if (!finite(value)) throw Error('Invalid console layer value');
          bytes.f64(value);
        }
        bytes.u32(layer.passes.length);
        for (const p of layer.passes) pass(p);
      }
    }
    return bytes.finish();
  } catch {
    return;
  }
}
