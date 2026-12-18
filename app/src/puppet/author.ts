import { channel, distance, jointTracks, labelBone } from '@/flat/rig';
import { clamp, uid } from '@/model/math';
import { prop } from '@/model/tracks';
import type { Bone2, Box, Layer, Point, Skeleton2 } from '@/model/types';
import { lineage, pivotOf } from './kinematics';
import { jointLimit } from './time';
import {
  faceKey,
  blinkKey,
  viewKey,
  magnetKey,
  offsetKey,
  type Magnet,
  type Part,
  type Values,
} from './types';
import { withoutBone } from './weights';

export type Preset = 'Humanoid' | 'Chain' | 'Mechanism';
/** IDs for procedural templates must not depend on evaluation time. */
export function presetBones(preset: Preset, box: Box, count = 5): Bone2[] {
  const bones: Bone2[] = [],
    [x, y, w, h] = box;
  const p = (a: number, b: number): Point => [x + a * w, y + b * h];
  function add(name: string, a: Point, b: Point, parent?: number, limits?: Point, softness = 0) {
    bones.push({
      id: 'link' + bones.length,
      name,
      a,
      b,
      parent: parent === undefined ? undefined : bones[parent].id,
      limits,
      softness,
      radius: Math.max(2, distance(a, b) * 0.54),
    });
  }
  if (preset === 'Humanoid') {
    add('Pelvis', p(0.5, 0.56), p(0.5, 0.48), undefined, [-65, 65]);
    add('Spine', p(0.5, 0.48), p(0.5, 0.24), 0, [-45, 45], 0.4);
    add('Head', p(0.5, 0.24), p(0.5, 0.06), 1, [-60, 60]);
    for (const side of [-1, 1]) {
      const label = side < 0 ? 'L · ' : 'R · ',
        s = (u: number, v: number) => p(0.5 + side * u, v);
      add(label + 'Upper arm', s(0.17, 0.255), s(0.29, 0.42), 1, [-155, 155], 0.18);
      add(label + 'Forearm', s(0.29, 0.42), s(0.39, 0.57), bones.length - 1, [-150, 150], 0.45);
      add(label + 'Hand', s(0.39, 0.57), s(0.43, 0.63), bones.length - 1, [-80, 80]);
      add(label + 'Thigh', s(0.09, 0.55), s(0.12, 0.75), 0, [-115, 115], 0.24);
      add(label + 'Shin', s(0.12, 0.75), s(0.13, 0.93), bones.length - 1, [-140, 140], 0.3);
      add(label + 'Foot', s(0.13, 0.93), s(0.23, 0.965), bones.length - 1, [-60, 60]);
    }
  } else if (preset === 'Mechanism') {
    add('Shoulder', p(0.16, 0.82), p(0.42, 0.23), undefined, [-95, 95]);
    add('Elbow', p(0.42, 0.23), p(0.8, 0.43), 0, [-153, 68]);
    add('Gripper', p(0.8, 0.43), p(0.86, 0.62), 1, [-135, 135]);
  } else {
    const n = clamp(Math.round(count), 2, 64),
      point = (k: number) => (w >= h ? p(0.07 + (0.86 * k) / n, 0.5) : p(0.5, 0.07 + (0.86 * k) / n));
    for (let i = 0; i < n; i++)
      add('Link ' + (i + 1), point(i), point(i + 1), i ? i - 1 : undefined, [-160, 160], 0.25);
  }
  return bones;
}
export function setupPreset(l: Layer, kind: Preset, box: Box) {
  const r = l.skeleton!;
  if (r.bones.length) return;
  const b: Box = [box[0], box[1], Math.max(18, box[2]), Math.max(18, box[3])];
  r.bones = presetBones(kind, b);
  for (const bone of r.bones) labelBone(l, bone);
}
export const magnetAxes = ['x', 'y', 'gain', 'on'] as const;
export const magneticTracks = (m: Magnet) => magnetAxes.map((k) => magnetKey(m, k));
export function createMagnet(r: Skeleton2, b: Bone2, kind: Magnet['kind'], target: Point): Magnet {
  if (!b.parent) throw Error('Choose the second bone of a chain');
  const weld = kind === 'Weld';
  const magnet: Magnet = {
    id: uid(),
    bone: b.id,
    kind,
    space: weld ? 'Bone' : 'Rig',
    follow: weld ? b.parent : undefined,
    mode: 'Hard',
    target: [...target],
    offset: [0, 0],
    strength: 1,
    priority: 50,
    enabled: true,
    group: weld ? [b.id] : lineage(r, b.id).slice(0, 2),
  };
  return magnet;
}
export function installMagnet(l: Layer, m: Magnet) {
  const r = l.skeleton!;
  if (r.magnets?.some((n) => n.bone === m.bone && n.kind === m.kind)) return;
  (r.magnets ??= []).push(m);
  const bone = r.bones.find((b) => b.id === m.bone)!;
  magneticTracks(m).forEach((k, i) =>
    Object.assign(prop(l, k), {
      label: bone.name + ' · ' + m.kind + ' ' + ['X', 'Y', 'strength', 'active'][i],
      v: [...m.target, m.strength, +m.enabled][i],
    })
  );
}
export function faceChannels(l: Layer) {
  prop(l, faceKey).label = 'Expression';
  prop(l, blinkKey).label = 'Blink';
  prop(l, viewKey).label = 'Turnaround';
}
export function captureValues(l: Layer, read: (k: string) => number) {
  const result: Values = {};
  for (const k of Object.keys(l.props)) if (k.startsWith('j2_') && k !== 'j2_skin') result[k] = read(k);
  return result;
}
export function forgetControls(l: Layer, keys: string[]) {
  const set = new Set(keys);
  for (const key of keys) {
    delete l.props[key];
    for (const p of [...(l.skeleton?.views ?? []), ...(l.skeleton?.poses ?? [])]) delete p.values[key];
  }
  if (l.favs) l.favs = l.favs.filter((k) => !set.has(k));
  if (l.show) l.show = l.show.filter((k) => !set.has(k));
}
export function forgetMagnet(l: Layer, id: string) {
  const r = l.skeleton!;
  const m = r.magnets?.find((m) => m.id === id);
  if (!m) return;
  r.magnets = r.magnets!.filter((m) => m.id !== id);
  forgetControls(l, magneticTracks(m));
}
export function remapArt(r: Skeleton2, rename: (id: string) => string | undefined) {
  if (r.symbols)
    r.symbols = r.symbols.filter((s) => !!rename(s.layer)).map((s) => ({ ...s, layer: rename(s.layer)! }));
  const symbols = new Set(r.symbols?.map((s) => s.id));
  if (r.parts)
    r.parts = r.parts
      .filter((p) => !!rename(p.layer))
      .map((p) => ({
        ...p,
        layer: rename(p.layer)!,
        symbol: p.symbol && symbols.has(p.symbol) ? p.symbol : undefined,
      }));
  if (r.surfaces)
    r.surfaces = r.surfaces
      .filter((s) => (!s.layer || !!rename(s.layer)) && (!s.symbol || symbols.has(s.symbol)))
      .map((s) => ({ ...s, layer: s.layer ? rename(s.layer) : undefined }));
  for (const v of r.views ?? []) {
    v.hidden = v.hidden.flatMap((id) => rename(id) ?? []);
    v.swaps = Object.fromEntries(
      Object.entries(v.swaps)
        .filter(([k, id]) => rename(k) && symbols.has(id))
        .map(([k, id]) => [rename(k), id])
    );
  }
}
export function registerPart(l: Layer, layer: Layer, bone: string, kind: Part['kind']): Part {
  const r = l.skeleton!,
    parts = (r.parts ??= []);
  const known = parts.find((p) => p.layer === layer.id);
  if (known) {
    if (kind !== known.kind && kind === 'Cutout')
      r.surfaces = r.surfaces?.filter((s) => s.layer !== known.layer);
    known.bone = bone;
    known.kind = kind;
    return known;
  }
  const part: Part = {
    bone,
    layer: layer.id,
    kind,
    registration: [layer.props.ax?.v ?? 0, layer.props.ay?.v ?? 0],
  };
  parts.push(part);
  return part;
}
export function releasePart(r: Skeleton2, id: string) {
  r.parts = r.parts?.filter((p) => p.layer !== id);
  r.surfaces = r.surfaces?.filter((s) => s.layer !== id);
  for (const v of r.views ?? []) {
    v.hidden = v.hidden.filter((k) => k !== id);
    delete v.swaps[id];
  }
}
/** Maintain valid chains on reparent/removal without letting controls on a
 * removed parent silently drive an unrelated bone. */
export function reparentJoint(l: Layer, b: Bone2, parent?: string) {
  const r = l.skeleton!,
    old = b.parent;
  b.parent = parent;
  for (const m of [...(r.magnets ?? [])]) {
    const path = lineage(r, m.bone);
    if (path.length < 2 || (m.follow && lineage(r, m.follow).includes(m.bone))) {
      forgetMagnet(l, m.id);
      continue;
    }
    if (m.bone === b.id && m.kind === 'Weld' && parent) {
      const home = r.bones.find((t) => t.id === parent)!.b;
      m.follow = parent;
      for (const [i, k] of [magnetKey(m, 'x'), magnetKey(m, 'y')].entries()) {
        const diff = home[i] - m.target[i];
        m.target[i] = home[i];
        const track = prop(l, k);
        track.v += diff;
        for (const key of track.keys) key.v += diff;
        for (const v of [...(r.poses ?? []), ...(r.views ?? [])]) if (k in v.values) v.values[k] += diff;
      }
    }
    const include = parent && m.group.includes(b.id) && old && m.group.includes(old);
    m.group = path.filter((id) => m.group.includes(id) || !!(include && id === parent));
    if (!m.group.length) forgetMagnet(l, m.id);
  }
}
export function removeJointData(l: Layer, b: Bone2) {
  const r = l.skeleton!;
  for (const child of r.bones) if (child.parent === b.id) reparentJoint(l, child, b.parent);
  for (const m of r.magnets ?? [])
    if (m.bone === b.id || m.follow === b.id || (m.group.includes(b.id) && m.group.length === 1))
      forgetMagnet(l, m.id);
    else m.group = m.group.filter((id) => id !== b.id);
  for (const p of r.parts ?? []) if (p.bone === b.id) releasePart(r, p.layer);
  for (const s of r.surfaces ?? []) withoutBone(s, r.bones, b.id);
  if (r.bones.length === 1) delete r.surfaces;
  r.face = r.face?.filter((p) => p.bone !== b.id);
  forgetControls(l, [...jointTracks(b), offsetKey(b)]);
}
export const poseChannels = (l: Layer, bones: Bone2[], full: boolean, withFace = false) => {
  const set = new Set(bones.map((b) => b.id));
  const keys = bones.flatMap((b) => [...jointTracks(b), ...(l.props[offsetKey(b)] ? [offsetKey(b)] : [])]);
  for (const m of l.skeleton?.magnets ?? []) if (full || set.has(m.bone)) keys.push(...magneticTracks(m));
  if (full && l.props[viewKey]) keys.push(viewKey);
  if (withFace || (full && l.props[faceKey] && l.skeleton?.faceTiming !== 'Independent'))
    keys.push(faceKey, blinkKey);
  return keys;
};
export function snapHome(
  r: Skeleton2,
  read: (k: string) => number,
  write: (k: string, n: number) => void,
  wired?: (k: string) => boolean
) {
  const moved: string[] = [],
    skipped: string[] = [];
  for (const b of r.bones) {
    const p = r.bones.find((p) => p.id === b.parent),
      m = r.magnets?.find((m) => m.kind === 'Weld' && m.bone === b.id);
    if (!p || m?.locked) {
      skipped.push(`${b.name} · ${p ? 'locked' : 'root'}`);
      continue;
    }
    if (wired && (wired(channel(b, 'x')) || wired(channel(b, 'y')))) {
      skipped.push(`${b.name} · driven`);
      continue;
    }
    const [x, y] = pivotOf(b),
      t = (jointLimit(b, read(channel(b))) * Math.PI) / 180;
    const ax = b.a[0] - x,
      ay = b.a[1] - y;
    const start: Point = [x + ax * Math.cos(t) - ay * Math.sin(t), y + ax * Math.sin(t) + ay * Math.cos(t)];
    const home = m ? m.target : p.b,
      delta: Point = [0, 0];
    for (const [i, k] of [channel(b, 'x'), channel(b, 'y')].entries()) {
      const n =
        (m ? read(magnetKey(m, i ? 'y' : 'x')) : home[i]) + (m?.mode === 'Soft' ? m.offset[i] : 0) - start[i];
      delta[i] = n - read(k);
      if (Math.abs(delta[i]) > 1e-6) write(k, n);
    }
    if (Math.hypot(...delta) > 0.00001) moved.push(`${b.name} · ${Math.hypot(...delta).toFixed(1)} px`);
    else skipped.push(b.name + ' · aligned');
  }
  return { moved, skipped };
}
