import { clamp, mix, mod } from '@/model/math';
import type { Settings } from '@/reel/types';
import type { SoundKind } from './catalog';

const tau = 2 * Math.PI;
const gain = (db: number) => 10 ** (db / 20);
const coefficient = (t: number, sr: number) => -Math.expm1(-1000 / (t * sr));
const cutoff = (hz: number, sr: number) => -Math.expm1((-tau * hz) / sr);

// A pair of filter histories per band. Coefficients are computed only at
// control rate. Frequency clamping also covers low-rate scrub and proxy audio.
type Biquad = [number, number, number, number, number];
function filter(
  mode: 'bell' | 'shelf' | 'band' | 'notch',
  sr: number,
  hz: number,
  q: number,
  dB = 0
): Biquad {
  const w = tau * Math.min(0.475, hz / sr),
    c = Math.cos(w),
    a = Math.sin(w) / (2 * q),
    A = 10 ** (dB / 40);
  if (mode === 'shelf') {
    const u = A + 1,
      t = A - 1,
      b = 2 * Math.sqrt(A) * a,
      z = u - t * c + b;
    return [
      (A * (u + t * c + b)) / z,
      (-2 * A * (t + u * c)) / z,
      (A * (u + t * c - b)) / z,
      (2 * (t - u * c)) / z,
      (u - t * c - b) / z,
    ];
  }
  const z = 1 + a / A,
    mid = (-2 * c) / z,
    back = (1 - a / A) / z;
  if (mode === 'band') return [a / z, 0, -a / z, mid, back];
  if (mode === 'notch') return [1 / z, mid, 1 / z, mid, back];
  return [(1 + a * A) / z, mid, (1 - a * A) / z, mid, back];
}
function tick(x: number, k: Biquad, state: Float64Array, p: number) {
  const y = k[0] * x + state[p];
  state[p] = k[1] * x - k[3] * y + state[p + 1];
  state[p + 1] = k[2] * x - k[4] * y;
  return y;
}
function tap(line: Float32Array, i: number, delay: number) {
  let p = i - delay;
  if (p < 0) p += line.length;
  const k = Math.floor(p);
  return mix(line[k], line[k + 1 === line.length ? 0 : k + 1], p - k);
}
function wave(phase: number, shape: number) {
  const s = Math.sin(tau * phase);
  if (!shape) return s;
  const a = 1 + 20 * shape * shape * shape;
  return mix(s, Math.tanh(a * s) / Math.tanh(a), Math.min(1, shape * 3));
}

/** One instance per signal path, never shared between channels, rack copies,
 * nested scenes or exports. Only the three delay-based units allocate lines. */
export class SoundState {
  private memory = new Float64Array(32);
  private env = new Float64Array(4);
  private amount = new Float64Array(4).fill(1);
  private delay: Float32Array[] = [];
  private phase?: number;
  private write = 0;
  private holdClock?: number;
  constructor(private readonly offset: number) {}
  run(buf: Float32Array[], n: number, sr: number, k: SoundKind, v: Settings) {
    const [L, R] = buf,
      wet = (v.mix ?? 100) * 0.01,
      m = this.memory;
    let min = 1;
    if (k === 'avHum' || k === 'avPresence') {
      const bands =
        k === 'avHum'
          ? Array.from({ length: v.harmonics + 1 }, (_, i) => filter('notch', sr, v.hz * (i + 1), v.q))
          : [
              filter('bell', sr, 315, 0.84, -v.mud),
              filter('bell', sr, v.hz, 0.95, v.clarity),
              filter('shelf', sr, Math.min(sr * 0.36, 7800), Math.SQRT1_2, v.air),
            ];
      for (let ch = 0; ch < 2; ch++) {
        const data = buf[ch];
        for (let i = 0; i < n; i++) {
          let x = data[i];
          for (let j = 0; j < bands.length; j++) x = tick(x, bands[j], m, j * 4 + ch * 2);
          data[i] = mix(data[i], x, wet);
        }
      }
    } else if (k === 'avDeEsser') {
      // A stereo-linked side chain acts only on the sibilant band. The rest of
      // the signal is the exact residual, not a second, phase-shifted crossover.
      const band = filter('band', sr, v.hz, 1.15),
        limit = gain(v.threshold),
        floor = gain(-v.range),
        attack = coefficient(0.9, sr),
        rel = coefficient(v.release, sr);
      for (let i = 0; i < n; i++) {
        const a = tick(L[i], band, m, 0),
          b = tick(R[i], band, m, 2),
          pk = Math.max(Math.abs(a), Math.abs(b));
        this.env[0] = Math.max(pk, this.env[0] * (1 - rel));
        const target = clamp(limit / Math.max(1e-9, this.env[0]), floor, 1);
        this.amount[0] = mix(this.amount[0], target, target < this.amount[0] ? attack : rel);
        const reduction = (1 - this.amount[0]) * wet;
        L[i] -= a * reduction;
        R[i] -= b * reduction;
        min = Math.min(min, 1 - reduction);
      }
    } else if (k === 'avDenoise') {
      // Complementary low passes plus the high residual sum to the original.
      // Gates share stereo detectors, but noise in one band can be suppressed
      // while another carries speech, unlike a broadband noise gate.
      const bias = [0, -3, 0.4 * v.treble, v.treble].map((d) => gain(v.floor + d));
      const corners = [240, 1350, 4850].map((h) => cutoff(Math.min(h, 0.38 * sr), sr));
      const bottom = gain(-v.range),
        rise = coefficient(1.3, sr),
        fall = coefficient(v.release, sr),
        decay = 1 - coefficient(14, sr);
      for (let i = 0; i < n; i++) {
        const a = L[i],
          b = R[i];
        let left = 0,
          right = 0,
          lo = 0,
          ro = 0;
        for (let j = 0; j < 4; j++) {
          const x = j === 3 ? a : (m[j] += corners[j] * (a - m[j])),
            y = j === 3 ? b : (m[j + 4] += corners[j] * (b - m[j + 4]));
          const s = x - lo,
            t = y - ro;
          lo = x;
          ro = y;
          const level = (this.env[j] = Math.max(Math.abs(s), Math.abs(t), this.env[j] * decay));
          const f = clamp(level / bias[j] - 0.55, 0, 1),
            goal = mix(bottom, 1, f * f * (3 - 2 * f));
          const g = (this.amount[j] = mix(this.amount[j], goal, goal > this.amount[j] ? rise : fall));
          min = Math.min(min, mix(1, g, wet));
          left += g * s;
          right += g * t;
        }
        L[i] = mix(a, left, wet);
        R[i] = mix(b, right, wet);
      }
    } else if (k === 'avCrush') {
      const scale = 2 ** (v.bits - 1);
      // Align held samples on the scene clock. A render beginning mid-hold
      // may only approximate its first step; pre-roll discards that step.
      const start = this.holdClock ?? this.offset;
      let next = mod(-start, v.hold);
      for (let i = 0; i < n; i++) {
        if (i === next || (i === 0 && this.holdClock === undefined)) {
          m[0] = clamp(Math.round(L[i] * scale), -scale, scale - 1) / scale;
          m[1] = clamp(Math.round(R[i] * scale), -scale, scale - 1) / scale;
          if (i === next) next += v.hold;
        }
        L[i] = mix(L[i], m[0], wet);
        R[i] = mix(R[i], m[1], wet);
      }
      this.holdClock = start + n;
    } else if (k === 'avOverdrive') {
      const drive = gain(v.drive),
        trim = gain(v.trim),
        bias = v.bias / 100,
        dc = cutoff(18, sr),
        tone = cutoff(420 * 28 ** (v.tone / 100), sr);
      for (let ch = 0; ch < 2; ch++) {
        const data = buf[ch];
        for (let i = 0; i < n; i++) {
          const x = clamp(data[i] * drive + bias, -1, 1),
            curve = 1.5 * x - 0.5 * x * x * x - (1.5 * bias - 0.5 * bias ** 3);
          m[ch] += dc * (curve - m[ch]);
          m[ch + 2] += tone * (curve - m[ch] - m[ch + 2]);
          data[i] = mix(data[i], trim * m[ch + 2], wet);
        }
      }
    } else {
      const pitch = k === 'avPitch',
        grain = sr * (v.grain ?? 60) * 0.001,
        ratio = 2 ** (((v.shift ?? 0) + (v.cents ?? 0) / 100) / 12);
      const speed = pitch ? (1 - ratio) / grain : (k === 'avRing' ? v.hz : v.rate) / sr;
      const depth = v.depth / 100,
        phase = (v.phase ?? 0) / 360,
        offset = (v.spread ?? 0) / 360;
      const shape = (v.shape ?? 0) * 0.01,
        feedback = (v.feedback ?? 0) / 100;
      const memory = pitch || k === 'avChorus' || k === 'avFlanger';
      if (memory && !this.delay.length)
        this.delay = [new Float32Array(Math.ceil(sr * 0.12) + 4), new Float32Array(Math.ceil(sr * 0.12) + 4)];
      let p = this.phase ?? mod(this.offset * speed, 1);
      for (let i = 0; i < n; i++) {
        if (k === 'avPan') {
          const pan = depth * wave(p + phase, shape);
          L[i] *= 1 - Math.max(0, pan);
          R[i] *= 1 + Math.min(0, pan);
        } else
          for (let ch = 0; ch < 2; ch++) {
            const t = p + ch * offset,
              src = buf[ch][i];
            let y = src;
            if (k === 'avTremolo') y *= 1 - depth * 0.5 * (1 - wave(t, shape));
            else if (k === 'avRing') y *= wave(t, shape);
            else if (k === 'avPhaser') {
              const freq = clamp(v.hz * 2 ** (Math.sin(tau * t) * depth * 2.6), 22, 0.43 * sr);
              const g = Math.tan((Math.PI * freq) / sr),
                a = (1 - g) / (1 + g);
              let x = src + feedback * m[24 + ch];
              for (let j = 0; j < 2 * v.stages; j++) {
                const b = ch * 12 + j,
                  z = m[b] - a * x;
                m[b] = x + a * z;
                x = z;
              }
              y = m[24 + ch] = x;
            } else {
              const line = this.delay[ch],
                q = this.write;
              line[q] = src;
              if (pitch) {
                // Two moving read heads, half a window apart. Each has velocity
                // `ratio`; complementary raised cosines hide the wrap points.
                if (ratio !== 1) {
                  const p2 = p < 0.5 ? p + 0.5 : p - 0.5;
                  y = mix(
                    tap(line, q, 1 + grain * p),
                    tap(line, q, 1 + grain * p2),
                    0.5 + 0.5 * Math.cos(tau * p)
                  );
                }
              } else if (k === 'avChorus') {
                const center = (v.time * sr) / 1000,
                  amount = (v.depth * sr) / 1000;
                y =
                  0.5 *
                  (tap(line, q, center + amount * Math.sin(tau * t)) +
                    tap(line, q, center * 1.32 + amount * Math.sin(tau * (t + 0.37))));
              } else {
                const ms = 0.15 + v.time * (1 + depth * Math.sin(tau * t));
                y = tap(line, q, Math.max(1, ms * sr * 0.001));
                line[q] += y * feedback;
              }
            }
            buf[ch][i] = mix(src, y, wet);
          }
        if (memory && ++this.write === this.delay[0].length) this.write = 0;
        p += speed;
        p -= Math.floor(p);
      }
      this.phase = p;
    }
    return min;
  }
}
