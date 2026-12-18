import { limitFinish } from '@/model/finishing';
import { jointLimit, poseTime } from '@/puppet/time';
/** Low-allocation accessors for the active working document, not React selectors. */
import { clamp, num, pad, rnd } from '@/model/math';
import { animated, groupKeys, insertKey, isIn, preceding, prop } from '@/model/tracks';
import type { Layer, Scene } from '@/model/types';
import { readUI, workingProject, editFrame, holdValue } from './editor';
export const scene = () => workingProject().scenes[readUI().scene];
export const L = (id?: string | null, sc = scene()) => sc.layers.find((l) => l.id === id);
export const cur = () => L(readUI().sel[0]);
export const chosen = () =>
  readUI()
    .sel.map((id) => L(id))
    .filter((l): l is Layer => !!l);
export const editable = () => chosen().filter((l) => !l.lock);
export const media = (id?: string) => workingProject().media.find((m) => m.id === id);
export const frameMax = () => scene().n - 1;
export const fixF = (f: number) => clamp(Math.round(f), 0, frameMax());
export function clock(f: number, sc: Scene = scene(), start = true) {
  const n = Math.round(sc.fps),
    a = Math.max(0, Math.round(f) + (start ? sc.start || 0 : 0));
  return [Math.floor(a / (3600 * n)), Math.floor(a / (60 * n)) % 60, Math.floor(a / n) % 60, a % n]
    .map((x) => pad(x))
    .join(':');
}
export function parseFrame(v: string | number) {
  const xs = String(v).trim().split(/[:;.]/).map(Number);
  const ff = xs.pop()!;
  return Math.round(ff + xs.reduce((t, x) => t * 60 + x, 0) * Math.round(scene().fps) - (scene().start || 0));
}
export function keyAt(l: Layer, k: string, f = readUI().frame) {
  return l.props[k]?.keys.find((t) => t.f === f);
}
export function celAt(l: Layer | undefined, f = readUI().frame) {
  return l?.cels && isIn(l, f) ? preceding(l.cels, f) : undefined;
}
export function put(l: Layer, k: string, f: number, v: number, e?: string) {
  const { ease, customCurve } = readUI();
  return insertKey(l, k, f, v, e, ease, customCurve);
}
export function setValue(l: Layer, k: string, v: number, f = editFrame(), force = false) {
  v = rnd(clamp(num(v), -1e7, 1e7), 4);
  let rig = l.skeleton,
    channel = k;
  if (k.startsWith('motion_') && l.child) {
    for (const m of l.localMotion ?? []) {
      const name = Object.keys(m.channels).find((key) => m.channels[key] === k);
      if (name) {
        rig = workingProject().scenes[l.child]?.layers.find((t) => t.id === m.layer)?.skeleton;
        channel = name;
        break;
      }
    }
  }
  if (rig && channel.startsWith('j2_')) {
    if (k === channel) f = poseTime(rig.loop, f);
    const b = rig.bones.find((b) => channel === `j2_${b.id}_turn`);
    if (b) v = jointLimit(b, v);
    if (channel === 'j2_face') v = clamp(Math.round(v), 0, 5);
    if (channel === 'j2_view') v = clamp(Math.round(v), 0, rig.views?.length ?? 0);
    if (channel.endsWith('_gain') || channel.endsWith('_on') || channel === 'j2_blink') v = clamp(v, 0, 1);
  }
  const step =
    rig &&
    (channel === 'j2_view' ||
      channel.endsWith('_on') ||
      (channel === 'j2_face' && (!rig.faceTiming || rig.faceTiming === 'Stepped')));
  v = k === 'opacity' ? clamp(v, 0, 100) : limitFinish(l, k, v);
  if (['zoom', 'size', 'width', 'height', 'tip'].includes(k)) v = Math.max(1, v);
  const t = prop(l, k);
  if (t.control) {
    const d = workingProject().scenes[l.child || '']?.character?.controls.find((d) => d.key === k);
    if (d) v = d.kind === 'Slider' ? clamp(v, d.min, d.max) : clamp(Math.round(v), 0, d.states.length - 1);
    if (t.control === 'fixed') {
      t.v = v;
      return;
    }
  }
  // The first auto-keyed pose or asset edit starts where the artwork came in.
  if (
    (t.control ||
      k.startsWith('j2_') ||
      k.startsWith('motion_') ||
      k.startsWith('mt_') ||
      k.startsWith('lt_') ||
      l.light2) &&
    !t.keys.length &&
    readUI().auto &&
    f > Math.max(0, l.in)
  )
    put(l, k, Math.max(0, l.in), t.v, step ? 'Hold' : undefined);
  if (t.keys.length || readUI().auto || force) {
    put(l, k, f, v, step ? 'Hold' : undefined);
    if (!t.bake && (t.off || (!t.expr && !t.link))) holdValue(l, k, v);
  } else {
    t.v = v;
    // A routed clip normally synchronizes literals at commit. Let the
    // connected node hear/see the live clip pot before pointer-up as well.
    if (l.folder && k.startsWith('av_')) {
      const g = L(l.folder)?.nodeGraph;
      for (const n of g?.nodes ?? []) {
        if (n.clipFx?.layer !== l.id) continue;
        const prefix = 'av_' + n.clipFx.unit + '_';
        if (!k.startsWith(prefix)) continue;
        const port = k.slice(prefix.length);
        if (!g?.links.some((w) => w.to === n.id && w.input === port)) n.values[port] = v;
      }
    }
  }
}
export function keyRefs(l: Layer, p?: string) {
  const points = new Map<number, string[]>();
  const channels = p ? groupKeys(l, p) : animated(l);
  for (const k of channels)
    for (const { f } of l.props[k]?.keys || []) {
      const list = points.get(f) ?? [];
      list.push(k);
      points.set(f, list);
    }
  return Array.from(points, ([f, ks]) => ({ f, ks })).sort((a, b) => a.f - b.f);
}
