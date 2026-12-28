import { fxDetail } from './finishing';
import { response } from '@/reel/bands';
import { sources } from '@/engine/compositor';
import type { PoseLoop } from '@/puppet/types';
import { poseTime, smoothStep } from '@/puppet/time';
import { fallbackChannel, isBaked, limitProperty } from '@/nodes/channels';
import { driven } from '@/nodes/runtime';
import { audioLevel } from '@/engine/audio';
import { L, scene } from '@/state/access';
import { editor, heldValue, readUI, workingProject } from '@/state/editor';
import { EASE, defVal } from './constants';
import { compileExpr } from './expressions';
import { clamp, last, mix, mod, num, seedRand } from './math';
import { precedingIndex } from './tracks';
import { cachedRaw } from './timelineCache';
import type { Easing, Keyframe, Layer, PropertyTrack, Scene, Skeleton2 } from './types';

function bezier(a: number, b: number, t: number) {
  return 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
}

function bezT(x1: number, x2: number, x: number) {
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 14; i++) {
    let t = (lo + hi) * 0.5;
    if (bezier(x1, x2, t) < x) lo = t;
    else hi = t;
  }
  return (lo + hi) * 0.5;
}
export const curve = (k: Easing) =>
  k?.b || EASE[k?.e] || workingProject().presets?.[k?.e] || EASE['Ease In Out'];
export function easeAt(k: Easing, t: number) {
  if (t <= 0 || t >= 1) return t;
  if (k.e === 'Linear') return t;
  if (k.e === 'Hold') return 0;
  if (k.e === 'Spring') return 1 - Math.exp(-6 * t) * Math.cos(t * 11) * (1 - t);
  if (k.e === 'Elastic') return 1 - Math.exp(-4 * t) * Math.cos(t * 20) * (1 - t);
  if (k.e === 'Bounce') {
    let a = 7.5625,
      b = 2.75;
    if (t < 1 / b) return a * t * t;
    if (t < 2 / b) return a * (t -= 1.5 / b) * t + 0.75;
    if (t < 2.5 / b) return a * (t -= 2.25 / b) * t + 0.9375;
    return a * (t -= 2.625 / b) * t + 0.984375;
  }
  let b = curve(k);
  return bezier(b[1], b[3], bezT(b[0], b[2], t));
}

export function rawValue(t: PropertyTrack, f: number) {
  let ks = t.keys;
  if (!ks.length || t.control === 'fixed') return t.v;
  if (ks.length === 1) return ks[0].v;
  const cached = cachedRaw(t, f);
  if (cached !== undefined) return cached;
  let a = ks[0],
    b = last(ks),
    d = b.f - a.f,
    mode = f < a.f ? t.before : t.after;
  if (f < a.f || f > b.f) {
    if (mode === 'Cycle') f = a.f + mod(f - a.f, d);
    else if (mode === 'Ping-pong') f = a.f + d - Math.abs(mod(f - a.f, d * 2) - d);
    else if (mode === 'Continue' && t.control !== 'discrete') {
      let [c, z] = f < a.f ? ks : ks.slice(-2);
      return c.v + ((f - c.f) * (z.v - c.v)) / (z.f - c.f || 1);
    }
  }
  if (f <= a.f) return a.v;
  if (f >= b.f) return b.v;
  let idx = precedingIndex(ks, f),
    x = ks[idx],
    y = ks[idx + 1];
  if (x.f === f || !y || t.control === 'discrete') return x.v;
  let u = (f - x.f) / (y.f - x.f);
  return mix(x.v, y.v, easeAt(x, u));
}

/** A pose seam is an evaluation effect, not a rewrite of authored keys. Only
 * continuous FK / offset / target tracks qualify. Respect held exposures,
 * discrete states, time expressions, links, baked channels and live wires. */
export function blendsPose(k: string, t: PropertyTrack, loop?: PoseLoop) {
  return (
    !!loop?.blend &&
    k.startsWith('j2_') &&
    /_(turn|trim|x|y)$/.test(k) &&
    t.keys.length > 1 &&
    !t.expr &&
    !t.link &&
    !t.bake &&
    t.control !== 'fixed' &&
    t.control !== 'discrete'
  );
}
export function poseValue(k: string, t: PropertyTrack, f: number, loop?: PoseLoop, rig?: Skeleton2) {
  const raw = rawValue(t, f);
  if (!loop?.blend || f <= loop.end - loop.blend || !blendsPose(k, t, loop)) return raw;
  const key = t.keys[precedingIndex(t.keys, f)];
  if (!key || key.e === 'Hold') return raw;
  let start = rawValue(t, loop.start);
  // Choose one winding for the whole seam. A wheel animated 0→360° must
  // not rewind on its way home. For a constrained joint, never take a
  // shortcut through the forbidden side of its range.
  if (k.endsWith('_turn')) {
    const end = rawValue(t, loop.end),
      delta = end - start;
    if (Math.abs(delta) > 180) {
      const equivalent = start + 360 * Math.round(delta / 360);
      const limits = rig?.bones.find((b) => b.id === k.slice(3, -5))?.limits;
      if (
        !limits ||
        (equivalent >= limits[0] && equivalent <= limits[1] && end >= limits[0] && end <= limits[1])
      )
        start = equivalent;
    }
  }
  const weight = smoothStep((f - loop.end + loop.blend) / loop.blend);
  return weight === 1 ? start : mix(raw, start, weight);
}

export function val(l: Layer, k: string, f = readUI().frame, sc: Scene = scene(), depth = 0): number {
  if (l.props[k]?.control === 'fixed') return l.props[k].v;
  const hit = depth <= 4 ? driven(l, k, f, sc) : undefined;
  if (hit) return hit.value;
  const a = l.reel?.react;
  if (a && !a.off && a.key === k) {
    const source = sc.layers.find((layer) => layer.id === a.source);
    if (source && sources[source.src]?.channels)
      return limitProperty(l, k, response(a, source, f, sc, sources[source.src]));
  }
  return baseValue(l, k, f, sc, depth);
}

export function baseValue(
  l: Layer,
  k: string,
  f: number,
  sc: Scene,
  depth = 0,
  original = false,
  report?: (message: string) => void
): number {
  if (l.skeleton?.loop && k.startsWith('j2_')) f = poseTime(l.skeleton.loop, f);
  const track = l.props[k];
  if (!original && isBaked(track, f)) return rawValue(track, f);
  let t = track?.bake ? track.bake.original : track;
  // The isolated expression tester and key baking request authored values
  // through report. The monitor still respects graph / audio precedence,
  // disabled tracks, links and restores the authored formula on invalid input.
  const trial = !report && editor().formula;
  if (
    trial &&
    trial.key === k &&
    trial.layer === l.id &&
    trial.scene === sc.id &&
    !track?.bake &&
    !t?.off &&
    !l.lock
  )
    t = { ...(t ?? { v: defVal[k] ?? 0, ...fxDetail(l, k), keys: [] }), expr: trial.text };
  if (!t || (k === 'source' && !l.remap))
    return fallbackChannel(l, k, f) ?? defVal[k] ?? fxDetail(l, k)?.v ?? 0;
  const held = t.keys.length ? heldValue(sc, l, k) : undefined;
  let v = held ?? (track?.bake ? rawValue(t, f) : poseValue(k, t, f, l.skeleton?.loop, l.skeleton));
  if (depth > 4 || t.off) return v;
  if (t.link) {
    const other = L(t.link.id, sc);
    if (other)
      v =
        val(other, t.link.k, f - (t.link.delay || 0), sc, depth + 1) * (t.link.mul ?? 1) +
        (t.link.offset || 0);
  }
  if (!t.expr) return v;
  try {
    let time = f / sc.fps,
      a = t.keys[0],
      b = last(t.keys),
      d = b?.f - a?.f || 1;
    const result = compileExpr(t.expr)({
      time,
      frame: f,
      value: v,
      fps: sc.fps,
      pi: Math.PI,
      index: sc.layers.findIndex((o) => o.id === l.id) + 1,
      wiggle: (hz = 1, amount = 10) =>
        v + amount * (Math.sin(time * hz * 5.72) + 0.42 * Math.sin(time * hz * 10.3 + 1)) * 0.77,
      random: (a = 0, b = 1) => mix(a, b, seedRand(Math.floor(f) * 365 + 16)()),
      audio: () => audioLevel(sc, f),
      control: (n = 1) => {
        let key = Object.keys(l.props).filter((k) => l.props[k].custom)[Math.round(n) - 1];
        return key ? val(l, key, f, sc, depth + 1) : 0;
      },
      delay: (fr: number) => rawValue(t, f - fr),
      loop: () => (a ? rawValue(t, a.f + mod(f - a.f, d)) : v),
      pingpong: () => (a ? rawValue(t, a.f + d - Math.abs(mod(f - a.f, d * 2) - d)) : v),
      link: (i: number, delay = 0) => {
        let o = sc.layers[Math.round(i) - 1];
        return o ? val(o, k, f - delay, sc, depth + 1) : 0;
      },
      spring: (amp = 20, fr = 3, decay = 4) => v + amp * Math.sin(time * fr * 6.28) * Math.exp(-time * decay),
    });
    if (!Number.isFinite(result)) report?.('Not a finite number at frame ' + f);
    v = num(result, v);
  } catch (error) {
    report?.(error instanceof Error ? error.message : 'Invalid expression');
  }
  return clamp(v, -1e7, 1e7);
}

/** Sample a node-value keyframe track: clamped at the ends, smoothstep
 * when either neighbouring key asks for easing, linear otherwise. */
export function keyValue(keys: Keyframe[] | undefined, f: number, fallback: number) {
  if (!keys?.length) return fallback;
  const sorted = [...keys].sort((a, b) => a.f - b.f),
    first = sorted[0]!,
    last = sorted[sorted.length - 1]!;
  if (f <= first.f) return first.v;
  if (f >= last.f) return last.v;
  for (let i = 1; i < sorted.length; i++) {
    const b = sorted[i]!,
      a = sorted[i - 1]!;
    if (f <= b.f) {
      const t = (f - a.f) / Math.max(1, b.f - a.f),
        u = a.e === 'Ease In Out' || b.e === 'Ease In Out' || a.e === 'Smooth' || b.e === 'Smooth' ? smoothStep(t) : t;
      return a.v + (b.v - a.v) * u;
    }
  }
  return fallback;
}
