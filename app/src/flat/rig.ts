import { seedBone } from '@/puppet/weights';
import type { Bone2, Box, Layer, Point, Scene, Skeleton2 } from '@/model/types';
import { clamp, pad, uid } from '@/model/math';
import { prop } from '@/model/tracks';
import { canRig, lockedArt } from './context';

export const MAX_BONES = 64,
  MAX_STAMPS = 768;
export const influence = 'j2_skin';
export const axes = ['turn', 'x', 'y'] as const;
export type Axis = (typeof axes)[number];
export const channel = (bone: Bone2, axis: Axis = 'turn') => `j2_${bone.id}_${axis}`;
export const boneTrack = (k: string) => k.startsWith('j2_');
export const jointTracks = (bone: Bone2) => axes.map((a) => channel(bone, a));
export const selectedBone = (l: Layer, id?: string) =>
  l.skeleton?.bones.find((b) => b.id === id) || l.skeleton?.bones[0];
export function labelBone(l: Layer, bone: Bone2) {
  jointTracks(bone).forEach((k, i) => {
    prop(l, k).label = bone.name + ' · ' + ['Turn', 'X', 'Y'][i];
  });
}
export function createRig(l: Layer) {
  l.skeleton = { bones: [], skin: l.type !== 'group' };
  Object.assign(prop(l, influence), { v: 100, label: 'Skin strength' });
}
export function appendBone(l: Layer, a: Point, b: Point, parent?: string) {
  const rig = l.skeleton!;
  if (
    ![...a, ...b].every((v) => Math.abs(v) <= 1e7) ||
    (parent !== undefined && !rig.bones.some((t) => t.id === parent)) ||
    rig.bones.length >= MAX_BONES ||
    distance(a, b) < 0.5 ||
    !Number.isFinite(distance(a, b))
  )
    return;
  let n = 1;
  while (rig.bones.some((b) => b.name === 'Bone ' + pad(n))) n++;
  const bone: Bone2 = {
    id: uid(),
    name: 'Bone ' + pad(n),
    a: [...a],
    b: [...b],
    radius: Math.max(2, Math.round(distance(a, b) * 0.48)),
  };
  if (parent && rig.bones.some((b) => b.id === parent)) bone.parent = parent;
  rig.bones.push(bone);
  for (const surface of rig.surfaces ?? []) seedBone(surface, rig.bones, bone);
  labelBone(l, bone);
  return bone;
}
export function starterChain(l: Layer, [x, y, w, h]: Box) {
  const horizontal = w >= h;
  const at = (t: number): Point => [x + w * (horizontal ? t : 0.5), y + h * (horizontal ? 0.5 : t)];
  const root = appendBone(l, at(0.12), at(0.5));
  return appendBone(l, at(0.5), at(0.88), root?.id);
}
export function validParent(rig: Skeleton2, bone: Bone2, id?: string) {
  const seen = new Set([bone.id]);
  while (id) {
    if (seen.has(id)) return false;
    seen.add(id);
    const row: Bone2 | undefined = rig.bones.find((b) => b.id === id);
    if (!row) return false;
    id = row.parent;
  }
  return true;
}
/** A parent can itself be in a container. Follow both paths, not only .parent,
 * when checking that a cutout can't close a cycle. */
export function canBind(sc: Scene, rig: Layer, part?: Layer): part is Layer {
  if (!canRig(part) || lockedArt(sc, part) || lockedArt(sc, rig) || part.space || rig.space || part === rig)
    return false;
  const seen = new Set<string>(),
    queue = [rig];
  while (queue.length) {
    const l = queue.pop()!;
    if (l.id === part.id) return false;
    if (seen.has(l.id)) continue;
    seen.add(l.id);
    for (const id of [l.parent, l.folder, l.target])
      if (id) {
        const a = sc.layers.find((k) => k.id === id);
        if (a) queue.push(a);
      }
  }
  return true;
}
export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function distToSegment([x, y]: Point, [a, b]: Point, [c, d]: Point) {
  const dx = c - a,
    dy = d - b,
    t = clamp(((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - a - dx * t, y - b - dy * t);
}
/** Bind transforms are identity in the owner's local plane. A bone applies its
 * own rotation around its rest origin, then all ancestors, parent first. */
export { apply, identity, unapply, solve, type Rigid, type Posed } from '@/puppet/kinematics';
import type { Posed } from '@/puppet/kinematics';
/** Segment distance weights are normalized at rest. Painting blends the field
 * toward the selected joint, not toward a displaced screen-space coordinate. */
export function weightsAt(rig: Skeleton2, p: Point) {
  const weights = rig.bones.map(
    (b) =>
      1 / (1 + (distToSegment(p, b.a, b.b) / Math.max(0.1, b.radius * (1 + (b.softness ?? 0)))) ** 2) ** 2.5
  );
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  for (let i = 0; i < weights.length; i++) weights[i] /= sum;
  for (const mark of rig.weights || []) {
    const d = distance(mark.point, p);
    if (d >= mark.radius) continue;
    const index = rig.bones.findIndex((b) => b.id === mark.bone);
    if (index < 0) continue;
    const gain = clamp((1 - d / mark.radius) * 1.6 * mark.strength, 0, 1);
    for (let i = 0; i < weights.length; i++) weights[i] *= 1 - gain;
    weights[index] += gain;
  }
  return weights;
}
export function skinPoint(p: Point, poses: Posed[], weights: number[], strength: number): Point {
  let dx = 0,
    dy = 0;
  for (let i = 0; i < poses.length; i++) {
    const m = poses[i].matrix;
    dx += weights[i] * ((m.c - 1) * p[0] - m.s * p[1] + m.x);
    dy += weights[i] * (m.s * p[0] + (m.c - 1) * p[1] + m.y);
  }
  return [p[0] + dx * strength, p[1] + dy * strength];
}
export interface SkinMesh {
  rest: Point[];
  vertices: Point[];
  faces: number[];
  weights: number[][];
  cols: number;
  rows: number;
}
const cache = new WeakMap<Skeleton2, { signature: string; mesh: Omit<SkinMesh, 'vertices'> }>();
export function skinMesh(rig: Skeleton2, box: Box, poses: Posed[], strength: number): SkinMesh {
  const signature = JSON.stringify([box, rig.bones, rig.weights]);
  let known = cache.get(rig);
  if (!known || known.signature !== signature) {
    const [x, y, w, h] = box,
      d = Math.max(w, h, 1),
      cols = clamp(Math.round((w / d) * 44), 8, 44),
      rows = clamp(Math.round((h / d) * 44), 8, 44);
    const rest: Point[] = [],
      faces: number[] = [],
      weights: number[][] = [];
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const p: Point = [x + (w * i) / cols, y + (h * j) / rows],
          k = rest.length;
        rest.push(p);
        weights.push(weightsAt(rig, p));
        if (i && j) faces.push(k - cols - 2, k - cols - 1, k, k - cols - 2, k, k - 1);
      }
    known = { signature, mesh: { rest, faces, weights, cols, rows } };
    cache.set(rig, known);
  }
  const mesh = known.mesh;
  return { ...mesh, vertices: mesh.rest.map((p, i) => skinPoint(p, poses, mesh.weights[i], strength)) };
}
/** Invert the visible triangle, so painting on a posed elbow edits its rest weights. */
export function restAt(mesh: SkinMesh, [x, y]: Point): Point {
  const { faces, vertices, rest } = mesh;
  for (let i = faces.length - 3; i >= 0; i -= 3) {
    const a = faces[i],
      b = faces[i + 1],
      c = faces[i + 2];
    const [ax, ay] = vertices[a],
      bx = vertices[b][0] - ax,
      by = vertices[b][1] - ay,
      cx = vertices[c][0] - ax,
      cy = vertices[c][1] - ay;
    const det = bx * cy - by * cx;
    if (Math.abs(det) < 1e-7) continue;
    const u = ((x - ax) * cy - (y - ay) * cx) / det,
      v = (bx * (y - ay) - by * (x - ax)) / det;
    if (u < 0 || v < 0 || u + v > 1.0000001) continue;
    const axis = (j: number) => rest[a][j] * (1 - u - v) + rest[b][j] * u + rest[c][j] * v;
    return [axis(0), axis(1)];
  }
  return [x, y];
}
export { validSkeleton } from '@/puppet/check';
/** Equally spaced, welded rest joints along a chosen source axis. */
export function fitChain(l: Layer, [x, y, w, h]: Box, count: number, axis: string, span: number) {
  const horizontal = axis === 'Right' || axis === 'Left',
    reverse = axis === 'Left' || axis === 'Up';
  const n = clamp(Math.round(count), 1, 24),
    extent = Math.max(n * 0.6, Math.abs(horizontal ? w : h) * clamp(span / 100, 0.1, 2));
  const at = (i: number): Point => {
    const offset = (i / n - 0.5) * extent * (reverse ? -1 : 1);
    return [x + w * 0.5 + (horizontal ? offset : 0), y + h * 0.5 + (horizontal ? 0 : offset)];
  };
  let parent: Bone2 | undefined;
  for (let i = 0; i < n; i++) parent = appendBone(l, at(i), at(i + 1), parent?.id);
  return parent;
}
export function boneBranch(bones: Bone2[], root: string) {
  const keep = new Set([root]);
  for (let i = 0; i < bones.length; i++) {
    const size = keep.size;
    for (const b of bones) if (b.parent && keep.has(b.parent)) keep.add(b.id);
    if (size === keep.size) break;
  }
  return bones.filter((b) => keep.has(b.id));
}
