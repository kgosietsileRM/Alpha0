import { isSound } from '@/fx/catalog';
import { SoundState } from '@/fx/dsp';
import { Analyzer } from './spectrum';
import type { Pass, Strip, Settings } from './types';
import type { Scene } from '@/model/types';
import { clamp, mix } from '@/model/math';
import { newUnit } from './specs';
import { stripPass, coefficients } from './insert';
import { strip, tracks } from './timing';
export type Stereo = Float32Array[];
export type Meter = Record<string, [number, number] & { spectrum?: Uint8Array }>;
export const stereo = (n: number): Stereo => [new Float32Array(n), new Float32Array(n)];
export const db = (v: number) => (v <= -80 ? 0 : 10 ** (v / 20));
const tc = (ms: number, sr: number) => 1 - Math.exp(-1000 / (ms * sr));
/** Keep samples at their actual age when a delay, room or stereo offset is
 * retuned. Clearing both sides on every millisecond change makes a fully
 * wet insert fall silent for the entire drag. The cursor is the oldest tap. */
function retime(ring: Float32Array, cursor: number, length: number) {
  const next = new Float32Array(length);
  const count = Math.min(length, ring.length),
    start = (cursor + ring.length - count) % ring.length,
    split = Math.min(count, ring.length - start);
  next.set(ring.subarray(start, start + split), length - count);
  if (count > split) next.set(ring.subarray(0, count - split), length - count + split);
  return next;
}
function blank(n: number) {
  return { ring: stereo(n), lo: [0, 0], index: 0, right: 0 };
}
/** Every insert owns independent history. No WebAudio clock or random input:
 * monitor, scrub, file outputs and offline soundtrack use these same kernels. */
export class ProcessorState {
  lo = [0, 0];
  hi = [0, 0];
  env = 0;
  gain = 1;
  lines: ReturnType<typeof blank>[] = [];
  private eq = new Float64Array(12);
  private extension?: SoundState;
  constructor(private readonly offset = 0) {}
  private dry: Stereo = stereo(0);
  minGain = 1;
  apply(buf: Stereo, n: number, sr: number, p: Pass) {
    this.minGain = 1;
    const wet = clamp((p.wet ?? 100) / 100, 0, 1);
    if (wet === 1) return this.process(buf, n, sr, p);
    if (this.dry[0].length < n) this.dry = stereo(n);
    for (let b = 0; b < 2; b++) this.dry[b].set(buf[b].subarray(0, n));
    this.process(buf, n, sr, p);
    for (let b = 0; b < 2; b++) for (let j = 0; j < n; j++) buf[b][j] = mix(this.dry[b][j], buf[b][j], wet);
  }
  private process(buf: Stereo, n: number, sr: number, { kind: k, values: v }: Pass) {
    const [L, R] = buf,
      wet = v.mix * 0.01;
    if (isSound(k)) {
      this.minGain = (this.extension ??= new SoundState(this.offset)).run(buf, n, sr, k, v);
      return;
    }
    if (k === 'avEQ' && v.center != null) {
      const filter = coefficients(sr, v);
      for (let band = 0; band < 3; band++)
        for (let channel = 0; channel < 2; channel++) {
          const [a, b, c, d, e] = filter[band],
            data = buf[channel],
            index = band * 4 + channel * 2;
          let s1 = this.eq[index],
            s2 = this.eq[index + 1];
          for (let i = 0; i < n; i++) {
            const x = data[i],
              y = x * a + s1;
            s1 = x * b - y * d + s2;
            s2 = x * c - y * e;
            data[i] = y;
          }
          this.eq[index] = s1;
          this.eq[index + 1] = s2;
        }
    } else if (k === 'avHigh' || k === 'avLow' || k === 'avEQ') {
      const c = 1 - Math.exp((-2 * Math.PI * (k === 'avEQ' ? 220 : v.hz)) / sr),
        d = 1 - Math.exp((-2 * Math.PI * 3200) / sr);
      const bass = db(v.bass),
        mid = db(v.mid),
        top = db(v.treble);
      for (let b = 0; b < 2; b++) {
        let lo = this.lo[b],
          hi = this.hi[b];
        const data = buf[b];
        for (let j = 0; j < n; j++) {
          const z = data[j];
          lo += c * (z - lo);
          hi += d * (z - hi);
          data[j] =
            k === 'avEQ' ? lo * bass + (hi - lo) * mid + (z - hi) * top : k === 'avHigh' ? z - lo : lo;
        }
        this.lo[b] = lo;
        this.hi[b] = hi;
      }
    } else if (k === 'avCompressor' || k === 'avGate' || k === 'avLimit') {
      const a = tc(v.attack, sr),
        b = tc(v.release, sr),
        ceiling = db(v.ceiling),
        threshold = db(v.threshold),
        floor = db(-v.range),
        makeup = db(v.makeup);
      for (let j = 0; j < n; j++) {
        const peak = Math.max(Math.abs(L[j]), Math.abs(R[j]));
        let mult: number;
        if (k === 'avLimit') {
          this.gain = Math.min(this.gain + (1 - this.gain) * b, ceiling / Math.max(1e-9, peak));
          mult = this.gain;
        } else {
          this.env = peak >= this.env ? peak : this.env + (peak - this.env) * b;
          const target =
            k === 'avGate'
              ? this.env < threshold
                ? floor
                : 1
              : Math.min(1, (threshold / Math.max(1e-9, this.env)) ** (1 - 1 / v.ratio));
          const rise = k === 'avGate' ? target > this.gain : target < this.gain;
          this.gain += (target - this.gain) * (rise ? a : b);
          mult = this.gain * (k === 'avGate' ? 1 : makeup);
        }
        this.minGain = Math.min(this.minGain, this.gain);
        L[j] *= mult;
        R[j] *= mult;
      }
    } else if (k === 'avReverb' || k === 'avDelay' || k === 'avEcho') {
      const room = k === 'avReverb';
      const delays = room ? [23.71, 31.17, 41.11, 52.83].map((t) => t * (0.45 + v.room * 0.012)) : [v.ms];
      const fb = (room ? v.decay : v.feedback) * 0.01,
        damp = (v.damping ?? 0) * 0.01,
        cross = room ? 0.22 : (v.cross ?? 0) * 0.01;
      const tubes = delays.map((ms, i) => {
        const n = Math.max(2, Math.round(sr * ms * 0.001));
        const line = (this.lines[i] ??= blank(n)),
          rn = v.offset ? Math.max(2, Math.round(n * (1 + v.offset * 0.01))) : n;
        if (line.ring[0].length !== n) {
          line.ring[0] = retime(line.ring[0], line.index, n);
          line.index = 0;
        }
        if (line.ring[1].length !== rn) {
          line.ring[1] = retime(line.ring[1], line.right, rn);
          line.right = 0;
        }
        return line;
      });
      for (let j = 0; j < n; j++) {
        let left = 0,
          right = 0;
        for (let t = 0; t < tubes.length; t++) {
          const line = tubes[t],
            q = line.index,
            A = line.ring[0],
            B = line.ring[1];
          const a = (line.lo[0] = mix(A[q], line.lo[0], damp)),
            b = (line.lo[1] = mix(B[line.right], line.lo[1], damp));
          const sign = room && t % 2 ? -1 : 1;
          A[q] = L[j] + fb * mix(a, b * sign, cross);
          B[line.right] = R[j] * sign + fb * mix(b, a, cross);
          left += a;
          right += b;
          line.right = line.right + 1 === B.length ? 0 : line.right + 1;
          line.index = q + 1 === A.length ? 0 : q + 1;
        }
        if (room && v.spread != null && v.spread !== 100) {
          const center = (left + right) * 0.5,
            side = (left - right) * v.spread * 0.005;
          left = center + side;
          right = center - side;
        }
        L[j] = mix(L[j], left / tubes.length, wet);
        R[j] = mix(R[j], right / tubes.length, wet);
      }
    } else if (k === 'avWidth') {
      for (let j = 0; j < n; j++) {
        const mid = (L[j] + R[j]) / 2,
          side = (L[j] - R[j]) * 0.005 * v.width;
        L[j] = mid + side;
        R[j] = mid - side;
      }
    } else if (k === 'avDrive') {
      const scale = db(v.drive),
        norm = Math.tanh(scale);
      for (const data of buf)
        for (let j = 0; j < n; j++) data[j] = mix(data[j], Math.tanh(data[j] * scale) / norm, wet);
    }
  }
}
export const presets = [
  ['dialogue', 'Dialogue'],
  ['music', 'Music'],
  ['sfx', 'SFX'],
] as const;
/** Default strips are pure values. Merely opening Mixer must not dirty or
 * resave a project. The first edit materializes the affected strip only. */
export function consoleRows(sc: Scene) {
  const rows = tracks(sc);
  const known = new Map(sc.mix?.map((s) => [s.id, s]));
  for (const [id, label] of presets) rows.push(known.get(id) ?? strip(id, 'bus', label));
  for (const b of sc.mix ?? []) if (b.kind === 'bus' && !rows.some((s) => s.id === b.id)) rows.push(b);
  for (const [id, name, kind] of [
    ['room', 'Room', 'avReverb'],
    ['echo', 'Echo', 'avDelay'],
  ] as const) {
    const row = known.get(id) ?? strip(id, 'return', name);
    if (!known.has(id)) {
      const u = newUnit(kind);
      u.id = 'wet_' + id;
      u.settings!.mix = 100;
      row.rack = [u];
      row.level = -3;
    }
    rows.push(row);
  }
  for (const row of sc.mix ?? [])
    if (row.kind === 'return' && !rows.some((existing) => existing.id === row.id)) rows.push(row);
  rows.push(known.get('master') ?? strip('master', 'master', 'Master'));
  return rows;
}
export function touch(sc: Scene, id: string) {
  const rows = (sc.mix ??= []);
  const found = rows.find((a) => a.id === id);
  if (found) return found;
  const a = consoleRows(sc).find((v) => v.id === id);
  if (!a) throw Error('Missing mixer strip');
  rows.push(a);
  return a;
}
interface Stage {
  strip: Strip;
  buf: Stereo;
  effects: Pass[];
}
function sum(to: Stereo, src: Stereo, n: number, gain = 1) {
  for (let j = 0; j < 2; j++) {
    const b = to[j],
      a = src[j];
    for (let i = 0; i < n; i++) b[i] += a[i] * gain;
  }
}
function peak(ch: Stereo, n: number): [number, number] {
  let l = 0,
    r = 0;
  for (let i = 0; i < n; i++) {
    l = Math.max(l, Math.abs(ch[0][i]));
    r = Math.max(r, Math.abs(ch[1][i]));
  }
  return [l, r];
}
function clear(ch: Stereo, n: number) {
  ch[0].fill(0, 0, n);
  ch[1].fill(0, 0, n);
}
const processable = (s: Strip) => s.kind === 'audio' || s.kind === 'video';
export interface MonitorTap {
  strip: string;
  unit: string;
}
/** An optional, read-only tap on a running insert. No second mix, bypass
 * change or extra audio destination is needed for a live scope. */
type ClipInput = { count: number; source: string };
export type Scope = (
  stage: string,
  unit: string,
  input: Stereo,
  n: number
) => ((output: Stereo, gain: number) => void) | undefined;
export class ConsoleMix {
  scope?: Scope;
  private listen?: Stereo;
  private rows: Stage[] = [];
  private byId = new Map<string, Stage>();
  private banks = new Map<string, ProcessorState>();
  private envelopes = new Map<string, number>();
  private tails = new Map<string, { rack: Pass[]; lane: string; left: number }>();
  private active = new Set<string>();
  private usedReturns = new Set<string>();
  private n = 0;
  private clock = 0;
  private inputs: Stereo;
  private solo = false;
  private returnsOnly = false;
  private sr: number;
  private master!: Stage;
  private monitoring: boolean;
  private inserts: Meter = Object.create(null);
  private analyzers = new Map<string, Analyzer>();
  constructor(
    sc: Scene,
    sr: number,
    size: number,
    monitoring = false,
    private readonly tap?: MonitorTap
  ) {
    if (tap) this.listen = stereo(size);
    this.monitoring = monitoring;
    this.sr = sr;
    this.inputs = stereo(size);
    this.configure(sc);
  }
  /** Re-read strip topology, sends and settings without resetting a delay,
   * compressor, detector or FFT when a pot moves. Keep buffers by strip ID. */
  configure(sc: Scene) {
    const { tap } = this;
    this.usedReturns.clear();
    this.rows = consoleRows(sc).map((strip) => {
      const rack = strip.bypassRack ? [] : (strip.rack ?? []);
      const stop = tap?.strip === strip.id ? rack.findIndex((item) => item.id === tap.unit) : -1;
      return {
        strip,
        buf: this.byId.get(strip.id)?.buf ?? stereo(this.inputs[0].length),
        effects: (stop < 0 ? rack : rack.slice(0, stop)).filter((u) => !u.off).map(stripPass),
      };
    });
    this.byId = new Map(this.rows.map((r) => [r.strip.id, r]));
    this.master = this.byId.get('master')!;
    for (const { strip } of this.rows)
      for (const [key, v] of Object.entries(strip.sends ?? {})) if (v > 0) this.usedReturns.add(key);
    this.solo = this.rows.some(({ strip: s }) => s.solo && (processable(s) || s.kind === 'bus'));
    this.returnsOnly = this.rows.some(({ strip: s }) => s.solo && s.kind === 'return');
    if (this.banks.size) {
      const alive = new Set(this.rows.flatMap((r) => r.effects.map((p) => 'bus:' + r.strip.id + ':' + p.id)));
      for (const key of this.banks.keys()) {
        if (
          key.startsWith('bus:')
            ? !alive.has(key)
            : !this.tails.has(key.slice(0, key.lastIndexOf(':'))) &&
              !this.active.has(key.slice(0, key.lastIndexOf(':')))
        ) {
          this.banks.delete(key);
          this.analyzers.delete(key);
        }
      }
      for (const id of this.envelopes.keys()) if (!this.byId.get(id)?.strip.duck) this.envelopes.delete(id);
    }
  }
  start(n: number, sample = 0) {
    this.clock = sample;
    this.n = n;
    this.active.clear();
    if (this.listen) clear(this.listen, n);
    if (this.monitoring) this.inserts = Object.create(null);
    for (const r of this.rows) clear(r.buf, n);
  }
  input() {
    clear(this.inputs, this.n);
    return this.inputs;
  }
  private run(buf: Stereo, id: string, rack: Pass[], source = id, clip?: ClipInput) {
    let i = 0;
    for (const unit of rack) {
      const key = id + ':' + unit.id;
      let st = this.banks.get(key);
      if (!st) this.banks.set(key, (st = new ProcessorState(this.clock)));
      const probe = this.scope?.(clip && i++ < clip.count ? clip.source : source, unit.id, buf, this.n);
      st.apply(buf, this.n, this.sr, unit);
      probe?.(buf, mix(1, st.minGain, (unit.wet ?? 100) / 100));
      if (this.monitoring && id.startsWith('bus:')) {
        const [l, r] = peak(buf, this.n);
        this.inserts[key] = [
          Math.max(l, r),
          -20 * Math.log10(Math.max(1e-6, mix(1, st.minGain, (unit.wet ?? 100) / 100))),
        ];
        if (
          (unit.kind === 'avEQ' || unit.kind === 'avLow' || unit.kind === 'avHigh') &&
          (this.analyzers.has(key) || this.analyzers.size < 6)
        ) {
          let r = this.analyzers.get(key);
          if (!r) this.analyzers.set(key, (r = new Analyzer()));
          this.inserts[key].spectrum = r.push(buf, this.n, this.sr);
        }
        if (unit.kind === 'avWidth') {
          let mid = 0,
            side = 0;
          for (let j = 0; j < this.n; j++) {
            mid += (buf[0][j] + buf[1][j]) ** 2;
            side += (buf[0][j] - buf[1][j]) ** 2;
          }
          this.inserts[key + ':field'] = [Math.sqrt(mid / this.n) * 0.5, Math.sqrt(side / this.n) * 0.5];
        }
      }
    }
  }
  send(id: string, lane: string, rack: Pass[], source?: string, clip?: ClipInput) {
    this.run(this.inputs, id, rack, source, clip);
    const dst = this.byId.get(lane);
    if (dst || (!this.solo && !this.returnsOnly)) sum((dst ?? this.master).buf, this.inputs, this.n);
    this.active.add(id);
    if (
      rack.some(
        (p) =>
          p.kind === 'avReverb' ||
          p.kind === 'avEcho' ||
          p.kind === 'avDelay' ||
          p.kind === 'avChorus' ||
          p.kind === 'avFlanger' ||
          p.kind === 'avPitch' ||
          p.kind === 'avPhaser'
      )
    )
      this.tails.set(id, { rack, lane, left: this.sr * 5 });
    else this.tails.delete(id);
  }
  finish(target: Stereo, start: number) {
    const n = this.n,
      meter: Meter = Object.create(null);
    for (const [id, t] of this.tails)
      if (!this.active.has(id)) {
        if (t.left <= 0) {
          this.tails.delete(id);
          continue;
        }
        this.input();
        this.run(this.inputs, id, t.rack);
        t.left -= n;
        sum((this.byId.get(t.lane) ?? this.master).buf, this.inputs, n);
      }
    const route = (s: Strip) => this.byId.get(s.route ?? '');
    const audible = (s: Strip) => !s.mute && (!this.solo || !!s.solo || !!route(s)?.strip.solo);
    const shape = ({ strip: s, buf, effects }: Stage, heard: boolean) => {
      if (heard) {
        this.run(buf, 'bus:' + s.id, effects);
        if (this.listen && this.tap?.strip === s.id) sum(this.listen, buf, n);
        const gain = db(s.level),
          L = gain * clamp(1 - s.pan / 100, 0, 1),
          R = gain * clamp(1 + s.pan / 100, 0, 1);
        for (let i = 0; i < n; i++) {
          buf[0][i] *= L;
          buf[1][i] *= R;
        }
      } else clear(buf, n);
      meter[s.id] = peak(buf, n);
    };
    const send = (r: Stage) => {
      const s = r.strip;
      for (const [id, v] of Object.entries(s.sends ?? {})) {
        const fx = this.byId.get(id);
        if (fx?.strip.kind === 'return' && v > 0) sum(fx.buf, r.buf, n, v);
      }
      const to = route(s);
      if (to?.strip.kind === 'bus' && processable(s)) sum(to.buf, r.buf, n);
      else if (!this.returnsOnly) sum(this.master.buf, r.buf, n);
    };
    for (const r of this.rows)
      if (processable(r.strip)) {
        shape(r, audible(r.strip) && !route(r.strip)?.strip.mute);
        send(r);
      }
    // Read all group detectors before applying ducking, so that group order
    // and mutual sidechains cannot feed back into the current block.
    const levels = new Map<string, number>();
    for (const r of this.rows)
      if (r.strip.kind === 'bus') levels.set(r.strip.id, r.strip.mute ? 0 : Math.max(...peak(r.buf, n)));
    for (const r of this.rows)
      if (r.strip.kind === 'bus') {
        const s = r.strip;
        if (s.duck) {
          const { source, depth } = s.duck,
            t = db(-depth * clamp(((levels.get(source) ?? 0) - 0.006) * 12, 0, 1));
          let x = this.envelopes.get(s.id) ?? 1;
          const alpha = tc(t < x ? 12 : 240, this.sr);
          for (let i = 0; i < n; i++) {
            x += alpha * (t - x);
            r.buf[0][i] *= x;
            r.buf[1][i] *= x;
          }
          this.envelopes.set(s.id, x);
        }
        shape(r, !s.mute);
        send(r);
      }
    for (const r of this.rows)
      if (r.strip.kind === 'return') {
        shape(r, this.usedReturns.has(r.strip.id) && !r.strip.mute && (!this.returnsOnly || !!r.strip.solo));
        sum(this.master.buf, r.buf, n);
      }
    shape(this.master, !this.master.strip.mute);
    for (let j = 0; j < 2; j++) target[j].set((this.listen ?? this.master.buf)[j].subarray(0, n), start);
    return Object.assign(meter, this.inserts);
  }
}
export function mixPreset(name: string): [keyof typeof import('./specs').processors, Settings][] {
  switch (name) {
    case 'Dialogue':
      return [
        ['avHigh', { hz: 86 }],
        ['avGate', { threshold: -49 }],
        ['avCompressor', { ratio: 3, makeup: 4 }],
        ['avEQ', { bass: -2, mid: 2, treble: 1 }],
      ];
    case 'Radio':
      return [
        ['avHigh', { hz: 540 }],
        ['avLow', { hz: 2650 }],
        ['avDrive', { drive: 12, mix: 60 }],
      ];
    case 'Dream':
      return [
        ['avDelay', { ms: 270, feedback: 26 }],
        ['avReverb', { room: 84, decay: 80, mix: 46 }],
      ];
    case 'Cinema':
      return [
        ['avGrade', { contrast: 14, warm: 20, tint: -8 }],
        ['avGrain', { amount: 12 }],
        ['avCrop', { top: 9, bottom: 9 }],
      ];
    case 'Retro':
      return [
        ['avTone', { shadows: 23 }],
        ['avSplit', { offset: 4 }],
        ['avGrain', { amount: 24 }],
      ];
    default:
      return [];
  }
}
