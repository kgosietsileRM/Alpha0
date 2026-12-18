import { layerAt } from '@/nodes/runtime';
import { solveAt, surfaceFor } from '@/puppet/performance';
import { previewSkin } from '@/puppet/session';
import { poseTime } from '@/puppet/time';
import { deformed } from '@/puppet/mesh';
import { val } from '@/model/interpolate';
import { clamp } from '@/model/math';
import type { Scene, Layer, Box } from '@/model/types';
import { pointBounds } from '@/nodes/contours';
import { ancestors } from '@/nodes/graph';
import { skinMesh, influence } from './rig';

export const posed = solveAt;
export function jointBasis(parent: Layer, id: string, sc: Scene, f: number) {
  const m = posed(parent, sc, f).find((p) => p.bone.id === id)?.matrix;
  return m ? new DOMMatrix([m.c, m.s, -m.s, m.c, m.x, m.y]) : new DOMMatrix();
}
/** A rigid socket has already moved in world(). Never skin that part a
 * second time through the enclosing group's weights. */
export function skinOwners(l: Layer, sc: Scene, f?: number) {
  const list = ancestors(l, sc)
    .map((g) => (f === undefined ? g : layerAt(g, sc, f)))
    .filter((a) => a.skeleton?.skin);
  if (!list.length) return list;
  const rigid = new Set<string>(),
    seen = new Set<string>();
  for (let part: Layer | undefined = l; part && !seen.has(part.id);) {
    seen.add(part.id);
    if (part.parent && part.socket2) rigid.add(part.parent);
    part = sc.layers.find((o) => o.id === (part!.parent || part!.folder));
  }
  return list.filter((owner) => {
    if (rigid.has(owner.id)) return false;
    // Binding just one named part does not opt every sibling into automatic
    // deformation. An authored whole-group mesh can still cover the remainder.
    const rig = owner.skeleton!,
      slots = rig.parts?.filter((p) => p.kind === 'Mesh');
    return !slots?.length || slots.some((p) => p.layer === l.id) || rig.surfaces?.some((s) => !s.layer);
  });
}
export function fieldFor(l: Layer, sc: Scene, f: number, box: Box, preview = false, part?: string) {
  l = layerAt(l, sc, f);
  if (!l.skeleton?.bones.length || (!l.skeleton.skin && !preview)) return;
  const strength = l.skeleton.skin
    ? l.props[influence]
      ? clamp(val(l, influence, f, sc) * 0.01, 0, 1)
      : 1
    : 0;
  const joints = posed(l, sc, f);
  if (
    !preview &&
    (!strength ||
      joints.every(
        ({ matrix: m }) => Math.abs(m.x) + Math.abs(m.y) + Math.abs(m.c - 1) + Math.abs(m.s) < 1e-7
      ))
  )
    return;
  const authored = surfaceFor(l, sc, f, part);
  if (authored) {
    const draft = previewSkin(l, f, authored, preview);
    return deformed(
      draft && !draft.rows
        ? { ...authored, factor: draft.factor ?? authored.factor, volume: draft.volume ?? authored.volume }
        : authored,
      joints,
      strength,
      poseTime(l.skeleton.loop, f),
      draft?.rows
    );
  }
  if (
    part &&
    l.skeleton.parts?.some((p) => p.layer === part && p.kind === 'Mesh') &&
    l.skeleton.surfaces?.some((s) => s.layer === part)
  )
    return;
  return skinMesh(l.skeleton, box, joints, strength);
}
export function unionBounds(a: Box, b: Box): Box {
  return pointBounds([
    [a[0], a[1]],
    [a[0] + a[2], a[1] + a[3]],
    [b[0], b[1]],
    [b[0] + b[2], b[1] + b[3]],
  ]);
}
