import { clamp, mix, rnd } from '@/model/math';
import type { Bone2, Layer, Point, Skeleton2 } from '@/model/types';
import type { Magnet, PoseLoop, ContactWindow } from './types';

export const jointLimit = (bone: Bone2, value: number) =>
  bone.limits ? clamp(value, bone.limits[0], bone.limits[1]) : value;
/** The inclusive last frame is visible, even for a one-frame hold. */
export function poseTime(loop: PoseLoop | undefined, f: number) {
  if (!loop || f < loop.start) return f;
  const { start, end, cycles, pause } = loop,
    d = end - start + 1 + pause;
  if (f >= start + cycles * d) return end;
  return Math.min(end, start + ((f - start) % d));
}
export const smoothStep = (t: number) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};
/** The first and last source frames are inside the bar. An N frame ramp has
 * N partially engaged frames and is at full strength on the next one. */
export function contactGain({ start, end, attack = 0, release }: ContactWindow, f: number) {
  if (f < start || f > end) return 0;
  return Math.min(
    attack ? smoothStep((f - start + 1) / (attack + 1)) : 1,
    release ? smoothStep((end + 1 - f) / (release + 1)) : 1
  );
}
export function contactAt(m: Magnet, f: number) {
  return m.span ? contactGain(m.span, f) : 1;
}
/** Trimming a bar must always leave at least one full-strength frame. */
export function fitContact(window: ContactWindow, start: number, end: number): ContactWindow {
  const duration = end - start;
  const release = Math.min(duration, window.release);
  return {
    start,
    end,
    release,
    ...(window.attack ? { attack: Math.min(duration - release, window.attack) } : {}),
  };
}
export const maxBlend = (loop: PoseLoop) => Math.min(48, loop.end - loop.start);
export function retimePuppet(l: Layer, fn: (f: number) => number) {
  const at = (f: number) => Math.round(fn(f));
  const window = (v: { start: number; end: number }) => {
    const a = at(v.start),
      b = at(v.end);
    v.start = Math.min(a, b);
    v.end = Math.max(a, b);
  };
  const r = l.skeleton;
  if (r?.loop) {
    window(r.loop);
    if (r.loop.blend) r.loop.blend = Math.min(maxBlend(r.loop), r.loop.blend);
  }
  for (const m of r?.magnets ?? [])
    if (m.span) {
      window(m.span);
      m.span = fitContact(m.span, m.span.start, m.span.end);
    }
  for (const s of [...(r?.surfaces ?? []), ...(l.localMotion ?? []).flatMap((m) => m.weights)]) {
    s.keys = [
      ...new Map(
        s.keys.map((k) => {
          k.f = at(k.f);
          return [k.bone + ':' + k.f, k] as const;
        })
      ).values(),
    ].sort((a, b) => a.f - b.f);
  }
}
export interface ArcEdit {
  bone: string;
  name: string;
  f: number;
  from: number;
  to: number;
  base: number;
}
/** Simultaneous, not a cascading filter. Keep the original sample only while
 * the key still matches our previous result; a manual edit sets a new base. */
export function cleanArcs(layer: Layer, range: Point, amount: number, stack = false, only?: string) {
  const report: ArcEdit[] = [];
  for (const b of layer.skeleton?.bones ?? []) {
    if (only && b.id !== only) continue;
    const ks = layer.props[`j2_${b.id}_turn`]?.keys ?? [];
    const src = ks.map((k) => (!stack && k.arc?.applied === k.v ? k.arc.base : k.v));
    for (let i = 1; i < ks.length - 1; i++) {
      const a = ks[i - 1],
        k = ks[i],
        z = ks[i + 1];
      if (k.f < range[0] || k.f > range[1] || k.e === 'Hold' || a.e === 'Hold' || z.f <= a.f) continue;
      const line = mix(src[i - 1], src[i + 1], (k.f - a.f) / (z.f - a.f));
      const to = jointLimit(b, rnd(src[i] + (src[i] - line) * clamp(amount, 0, 2), 4));
      if (Math.abs(to - k.v) > 1e-6)
        report.push({ bone: b.id, name: b.name, from: k.v, to, f: k.f, base: src[i] });
    }
  }
  return report;
}
export function applyArcs(l: Layer, edits: ArcEdit[]) {
  for (const e of edits) {
    const k = l.props[`j2_${e.bone}_turn`]?.keys.find((k) => k.f === e.f);
    if (k && k.v === e.from) {
      k.arc = { base: e.base, applied: e.to };
      k.v = e.to;
    }
  }
}
export function rigMarkers(r?: Skeleton2) {
  const weights = new Set<number>();
  for (const s of r?.surfaces ?? []) for (const k of s.keys) weights.add(k.f);
  return [...weights].sort((a, b) => a - b);
}
