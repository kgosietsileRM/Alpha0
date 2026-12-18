import { rawValue } from '@/model/interpolate';
import type { Sound } from '@/engine/types';
import type { Layer, Scene } from '@/model/types';
import type { Band, Reaction } from './types';
import { clamp, mod, mix } from '@/model/math';
import { sourceAt } from './timing';
export type Power = Record<Band, number>;
const none: Power = { Full: 0, Bass: 0, Mid: 0, Treble: 0 };
const cache = new WeakMap<Float32Array, Map<number, Power>>();
/** RMS envelopes in three complementary bands. Analyze the original decoded
 * source, never the master or the driven result (no evaluation feedback). */
export function spectrum(s: Sound, t: number, span = 1 / 30): Power {
  const sr = s.sr,
    a = s.channels[0],
    start = Math.floor(t * sr);
  if (start < 0 || start >= a.length) return none;
  let map = cache.get(a);
  if (!map) cache.set(a, (map = new Map()));
  const size = Math.ceil(span * sr),
    key = start * 65536 + size;
  const cached = map.get(key);
  if (cached) return cached;
  // Complementary bilinear sections: a one-pole exponential smoother alone
  // leaves too much near-Nyquist energy in the mid band at low sample rates.
  const coeff = (hz: number) => {
    const g = Math.tan(Math.PI * Math.min(0.46, hz / sr));
    return g / (1 + g);
  };
  const bass = coeff(210),
    mid = coeff(2800);
  let l = 0,
    m = 0,
    h = 0,
    full = 0;
  const stop = Math.min(start + size, a.length);
  for (const data of s.channels.slice(0, 2)) {
    let z0 = 0,
      z1 = 0;
    for (let i = Math.max(0, start - Math.floor(sr * 0.008)); i < stop; i++) {
      const x = data[i];
      const u = bass * (x - z0),
        v = mid * (x - z1),
        lo = z0 + u,
        hi = z1 + v;
      z0 += 2 * u;
      z1 += 2 * v;
      if (i < start) continue;
      l += lo * lo;
      m += (hi - lo) ** 2;
      h += (x - hi) ** 2;
      full += x * x;
    }
  }
  const rms = (z: number) =>
    Math.min(1, Math.sqrt(z / ((stop - start) * Math.min(2, s.channels.length))) * 1.414);
  const result = { Full: rms(full), Bass: rms(l), Mid: rms(m), Treble: rms(h) };
  if (map.size > 18000) map.clear();
  map.set(key, result);
  return result;
}
/** Resolve clip timing before either the portable or native spectrum calculation. */
export function clipSampleTime(l: Layer, f: number, sc: Scene, s: Partial<Sound> | undefined) {
  if (!s?.sr || !s.channels?.[0] || f < l.in || f >= l.out) return;
  const duration =
    (s.duration && s.duration * sc.fps) || l.srcLength || (s.channels[0].length / s.sr) * sc.fps;
  let frame = l.remap && l.props.source ? rawValue(l.props.source, f) : (l.freeze ?? sourceAt(l, f));
  if (l.reverse) frame = duration - 1 - frame;
  if (l.cycle === 'Loop') frame = mod(frame, duration);
  if (l.cycle === 'Ping-pong')
    frame = duration - 1 - Math.abs(mod(frame, 2 * Math.max(1, duration - 1)) - (duration - 1));
  return frame / sc.fps;
}
export function clipBand(l: Layer, f: number, sc: Scene, s: Partial<Sound> | undefined, band: Band) {
  const time = clipSampleTime(l, f, sc, s);
  if (time === undefined) return 0;
  return spectrum(s as Sound, time, Math.min(0.08, 1 / sc.fps))[band];
}
export function response(a: Reaction, l: Layer, f: number, sc: Scene, s: Partial<Sound> | undefined) {
  let total = 0,
    sum = 0;
  for (let j = 0; j <= a.smooth; j++) {
    const w = a.smooth + 1 - j;
    total += clipBand(l, f - j, sc, s, a.band) * w;
    sum += w;
  }
  return mix(a.low, a.high, clamp((a.gain * total) / sum, 0, 1));
}
export function onsets(
  l: Layer,
  sc: Scene,
  s: Partial<Sound> | undefined,
  band: Band,
  sensitivity: number,
  spacing: number
) {
  const list: number[] = [];
  let running = 0,
    prior = 0;
  const first = Math.max(l.in, 0),
    last = Math.min(l.out, sc.n, first + 36000);
  for (let f = first; f < last; f++) {
    const x = clipBand(l, f, sc, s, band);
    if (
      x > 0.012 &&
      x > running * (2.35 - sensitivity * 1.29) &&
      x - prior > 0.012 * (1.2 - sensitivity) &&
      (list.length === 0 || f - list[list.length - 1] >= spacing)
    )
      list.push(f);
    running += (x - running) * 0.21;
    prior = x;
    if (list.length >= 1500) break;
  }
  return list;
}
