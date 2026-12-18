import { CatmullRomCurve3, Euler, Quaternion, Vector3 } from 'three';
import { makeLayer } from '@/model/factory';
import { clamp, mix, mod, pad, uid } from '@/model/math';
import type { Layer, Scene } from '@/model/types';
import { installSpace, toRad, type ViewName } from './data';
import { angles, type Lens, type Nav } from './pose';
import { cameraFraming } from './editing';

export const maxViews = 24;
export const channels = ['x', 'y', 'z', 'rx', 'ry', 'rot', 'lens', 'zoom', 'focus', 'dof'] as const;
export type CameraNumbers = Record<(typeof channels)[number], number>;
export type Framing = { projection: 'Perspective' | 'Orthographic'; v: CameraNumbers };
/** Plain, absolute camera data. Saved views are independent of the camera,
 * constraint, rig or procedural branch they were sampled from. */
export interface SavedAngle extends Framing {
  id: string;
  name: string;
  frame: number;
}
export function validAngles(list: SavedAngle[]) {
  if (!Array.isArray(list) || list.length > maxViews) return false;
  const ids = new Set<string>();
  for (const view of list) {
    if (
      !view ||
      typeof view.id !== 'string' ||
      !/^[\w-]{1,64}$/.test(view.id) ||
      ids.has(view.id) ||
      typeof view.name !== 'string' ||
      view.name.length > 60 ||
      !Number.isInteger(view.frame) ||
      view.frame < 0 ||
      view.frame > 35999 ||
      !['Perspective', 'Orthographic'].includes(view.projection) ||
      !view.v ||
      channels.some((k) => !Number.isFinite(view.v[k]))
    )
      return false;
    ids.add(view.id);
  }
  return true;
}
export function namedAngle(shot: Framing, name: string, frame: number): SavedAngle {
  return {
    id: uid(),
    name: name.trim().slice(0, 60) || 'View',
    frame,
    projection: shot.projection,
    v: { ...shot.v },
  };
}
export function frameOf(sc: Scene, pose: Parameters<typeof cameraFraming>[1]): Framing {
  const { options, values } = cameraFraming(sc, pose);
  return { projection: options.projection!, v: values };
}
/** Preserve the vertical field of view when a working pane and output frame
 * have different ratios. Orthographic editor cameras live far beyond the rig. */
export function workingAngle(sc: Scene, view: ViewName, cam: Lens, nav: Nav): Framing {
  const ortho = view !== 'Perspective';
  const pt = ortho
    ? new Vector3(...nav.focus).add(new Vector3(0, 0, nav.distance).applyQuaternion(cam.quaternion))
    : cam.position;
  return {
    projection: ortho ? 'Orthographic' : 'Perspective',
    v: {
      x: sc.w / 2 + pt.x,
      y: sc.h / 2 - pt.y,
      z: -pt.z,
      ...angles(cam.quaternion),
      lens: clamp((36 * sc.h) / (sc.w * 2 * Math.tan(toRad(23))), 1, 800),
      zoom: ortho ? clamp((100 * sc.h) / (nav.distance * 0.86), 0.1, 1e5) : 100,
      focus: nav.distance,
      dof: 0,
    },
  };
}
export function viewCamera(sc: Scene, view: Framing, name: string, a = 0, b = sc.n) {
  const layer = installSpace(
    makeLayer('camera', name, '', sc),
    sc,
    { role: 'Camera', projection: view.projection, targetMode: 'Free' },
    view.v
  );
  layer.in = a;
  layer.out = b;
  return layer;
}
export const paths = ['Smooth', 'Straight', 'Cuts'] as const;
export type PathMode = (typeof paths)[number];
export const speeds = ['Continuous', 'Ease ends', 'Ease each'] as const;
export type Speed = (typeof speeds)[number];
const ease = (v: number) => v * v * (3 - 2 * v);
const rotation = (p: CameraNumbers) =>
  new Quaternion().setFromEuler(new Euler(toRad(p.rx), toRad(-p.ry), toRad(-p.rot), 'YXZ'));
/** Keep the interpolation shared by preview, key creation and the procedural
 * camera node. Rotations use shortest-arc quaternions, not Euler component lerp. */
export function viewPath(views: Framing[], mode: PathMode, speed: Speed) {
  if (!views.length) throw Error('Save at least one view first');
  if (mode !== 'Cuts' && views.some((v) => v.projection !== views[0].projection))
    throw Error('Use Cuts for mixed perspective and orthographic views');
  const points = views.map(({ v }) => new Vector3(v.x, v.y, v.z));
  const rotations = views.map(({ v }) => rotation(v));
  const curve =
    mode === 'Smooth' && views.length > 2 ? new CatmullRomCurve3(points, false, 'centripetal') : undefined;
  return (t: number): Framing => {
    const u = clamp(t, 0, 1);
    if (views.length === 1 || mode === 'Cuts' || u === 1) {
      const item = views[Math.min(views.length - 1, Math.floor(u * views.length))];
      return { projection: item.projection, v: { ...item.v } };
    }
    const x = (speed === 'Ease ends' ? ease(u) : u) * (views.length - 1);
    const idx = Math.min(Math.floor(x), views.length - 2),
      z = x - idx,
      s = speed === 'Ease each' ? ease(z) : z;
    const p = curve
      ? curve.getPoint((idx + s) / (views.length - 1))
      : points[idx].clone().lerp(points[idx + 1], s);
    const q = rotations[idx].clone().slerp(rotations[idx + 1], s);
    const a = views[idx],
      b = views[idx + 1];
    const v = { ...a.v, ...angles(q), x: p.x, y: p.y, z: p.z };
    for (const k of ['lens', 'zoom', 'focus', 'dof'] as const) v[k] = mix(a.v[k], b.v[k], s);
    return { projection: a.projection, v };
  };
}
const rotationKeys = ['rx', 'ry', 'rot'] as const;
/** Select the equivalent YXZ angles nearest the last sample. This avoids
 * false turns at ±180° and abrupt roll flips when looking straight up. */
function continuous(last: CameraNumbers, value: CameraNumbers) {
  const a = { ...value },
    b = { ...value, rx: 180 - value.rx, ry: value.ry + 180, rot: value.rot + 180 };
  function score(v: CameraNumbers) {
    let delta = 0;
    for (const k of rotationKeys) {
      v[k] = last[k] + mod(v[k] - last[k] + 180, 360) - 180;
      delta += (last[k] - v[k]) ** 2;
    }
    return delta;
  }
  return score(a) <= score(b) ? a : b;
}
export type Sample = { frame: number; shot: Framing };
/** Sampled camera animation is just editable timeline tracks. Preserve full
 * precision, and don't create a forest of diamonds on constant channels. */
export function keyedCamera(sc: Scene, name: string, samples: Sample[], out: number) {
  const first = samples[0];
  const layer = viewCamera(sc, first.shot, name, first.frame, out);
  const values: CameraNumbers[] = [];
  for (const item of samples) {
    if (item.shot.projection !== first.shot.projection)
      throw Error('Projection changed. Capture these shots separately.');
    values.push(values.length ? continuous(values.at(-1)!, item.shot.v) : item.shot.v);
  }
  for (const k of channels) {
    if (!values.some((v) => Math.abs(v[k] - values[0][k]) > 1e-9)) continue;
    layer.props[k].keys = samples.map(({ frame }, i) => ({ f: frame, v: values[i][k], e: 'Linear' }));
  }
  return layer;
}
export function sampleTimes(a: number, b: number, step: number) {
  const result = [a];
  for (let f = a + Math.max(1, Math.round(step)); f < b; f += Math.max(1, Math.round(step))) result.push(f);
  if (result.at(-1) !== b - 1 && b - 1 > a) result.push(b - 1);
  return result;
}
export interface RouteSpec {
  a: number;
  b: number;
  step: number;
  mode: PathMode;
  speed: Speed;
  reverse: boolean;
  target?: string;
  follow?: boolean;
  blur?: number;
}
/** Integer stops, including short intervals and uneven spacing. Map their
 * rounded frames back to the exact times on the original eased curve. */
export function viewTiming(a: number, b: number, count: number, mode: PathMode, speed: Speed) {
  const last = count - 1,
    length = b - a;
  const times: number[] = [],
    stops: number[] = [];
  const cut = (i: number) => a + Math.ceil((length * i) / count);
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(last, 1);
    let u = t;
    if (mode !== 'Cuts' && speed === 'Ease ends' && i > 0 && i < last && t !== 0.5) {
      let lo = 0,
        hi = 1;
      for (let n = 0; n < 48; n++) {
        u = (lo + hi) / 2;
        if (ease(u) < t) lo = u;
        else hi = u;
      }
    }
    times.push(u);
    stops.push(
      mode === 'Cuts'
        ? cut(i)
        : clamp(a + Math.round(u * (length - 1)), i ? stops[i - 1] + 1 : a, b - count + i)
    );
  }
  const index = (frame: number) => {
    let i = 0;
    while (i < last && stops[i + 1] <= frame) i++;
    return i;
  };
  const progress = (frame: number) => {
    const i = index(frame);
    if (mode === 'Cuts') return (i + 0.5) / count;
    if (i === last) return 1;
    return mix(times[i], times[i + 1], clamp((frame - stops[i]) / (stops[i + 1] - stops[i]), 0, 1));
  };
  return { stops, index, progress };
}
function aimTake(sc: Scene, layer: Layer, settings: RouteSpec) {
  const { target, follow, blur } = settings;
  if (!target) return layer;
  const subject = sc.layers.find((t) => t.id === target);
  if (!subject?.space || ['Camera', 'World'].includes(subject.space.role))
    throw Error('Choose an existing 3D subject.');
  layer.space = { ...layer.space!, targetMode: 'Target', target };
  for (const k of ['rx', 'ry', 'rot']) layer.props[k] = { v: 0, keys: [] };
  if (follow) {
    layer.space.focusTarget = target;
    layer.props.focus.keys = [];
    layer.props.dof = { v: clamp(blur ?? 18, 0, 60), keys: [] };
  }
  return layer;
}
export function buildRoute(sc: Scene, settings: RouteSpec, source = sc.views ?? []) {
  const { a, b, step, mode, speed, reverse } = settings,
    views = reverse ? source.slice().reverse() : source;
  const length = b - a;
  if (views.length < 2) throw Error('Save two or more views to build a sequence.');
  if (a < 0 || b > sc.n || length < views.length) throw Error('Allow at least one frame per view.');
  const at = viewPath(views, mode, speed),
    timing = viewTiming(a, b, views.length, mode, speed);
  if (mode === 'Cuts') {
    return views.map((v, i) =>
      aimTake(sc, viewCamera(sc, v, v.name, timing.stops[i], timing.stops[i + 1] ?? b), settings)
    );
  }
  const frames = new Set([...sampleTimes(a, b, step), ...timing.stops]);
  if (frames.size > 1200) throw Error('Use a larger step or a shorter interval (up to 1,200 samples).');
  const samples = Array.from(frames)
    .sort((x, y) => x - y)
    .map((frame) => ({ frame, shot: at(timing.progress(frame)) }));
  const track = keyedCamera(
    sc,
    'Camera path ' + pad(1 + sc.layers.filter((l) => l.name.startsWith('Camera path ')).length),
    samples,
    b
  );
  return [aimTake(sc, track, settings)];
}
