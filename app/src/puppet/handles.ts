import type { Bone2, Layer, Point } from '@/model/types';
import { clamp, rnd } from '@/model/math';
import { distance, type SkinMesh } from '@/flat/rig';
import type { Plane2 } from '@/flat/guide';
import { identity, type Posed } from './kinematics';
import { triangleAt } from './mesh';
import { magnetKey, type Surface, type Pin } from './types';
import { coverage } from './coverage';
import { setPin } from './weights';

export const restJoints = (bones: Bone2[]): Posed[] =>
  bones.map((bone) => ({
    bone,
    angle: 0,
    pivot: bone.pivot ?? bone.a,
    a: bone.a,
    b: bone.b,
    matrix: identity,
    basis: identity,
  }));
export function restHandle(
  joints: Posed[],
  p: Point,
  screen: (p: Point) => Point,
  current: string | undefined,
  max: number
) {
  const options = joints.flatMap((t) =>
    (['a', 'b'] as const).map((end) => ({ t, end, d: distance(screen(t[end]), p) }))
  );
  return options
    .filter((o) => o.d <= max)
    .sort(
      (a, b) =>
        a.d - b.d ||
        +(b.t.bone.id === current) - +(a.t.bone.id === current) ||
        +(b.end === 'b') - +(a.end === 'b')
    )[0];
}
/** Establish the group once, on pointer-down. An endpoint passing near
 * another one must never hook it into the gesture halfway through. */
export function moveRest(
  l: Layer,
  bone: Bone2,
  end: 'a' | 'b',
  linked: boolean,
  protectedKey: (key: string) => boolean = () => false
) {
  const r = l.skeleton!,
    origin = bone[end],
    fixed = bone[end === 'a' ? 'b' : 'a'];
  const touches = (p: Point) => distance(origin, p) < 1e-5;
  const parent = end === 'b' ? bone : r.bones.find((t) => t.id === bone.parent && touches(t.b));
  const coords = new Map<Bone2, 'a' | 'b'>([[bone, end]]);
  if (linked && parent) {
    coords.set(parent, 'b');
    for (const child of r.bones) if (child.parent === parent.id && touches(child.a)) coords.set(child, 'a');
  }
  const pivots = [...coords].filter(([b, key]) => key === 'a' && b.pivot && touches(b.pivot));
  // A static home at the old joined endpoint follows the new hinge. Never
  // edit keyed, wired, locked or deliberately offset registration points.
  const welds = (r.magnets ?? []).filter(
    (m) =>
      linked &&
      parent &&
      m.follow === parent.id &&
      m.kind === 'Weld' &&
      !m.locked &&
      touches(m.target) &&
      (['x', 'y'] as const).every((axis) => {
        const key = magnetKey(m, axis),
          t = l.props[key];
        return (
          !protectedKey(key) &&
          (!t ||
            (!t.keys.length &&
              !t.link &&
              !t.expr &&
              !t.bake &&
              Math.abs(t.v - origin[axis === 'x' ? 0 : 1]) < 1e-5))
        );
      })
  );
  return (delta: Point, snap = false) => {
    const p: Point = [origin[0] + delta[0], origin[1] + delta[1]];
    if (snap) {
      const d = distance(fixed, p),
        turn = (Math.round((Math.atan2(p[1] - fixed[1], p[0] - fixed[0]) * 12) / Math.PI) * Math.PI) / 12;
      p[0] = fixed[0] + Math.cos(turn) * d;
      p[1] = fixed[1] + Math.sin(turn) * d;
    }
    const q: Point = [rnd(p[0], 4), rnd(p[1], 4)];
    if (
      !q.every((n) => Math.abs(n) <= 1e7) ||
      [...coords].some(([b, k]) => distance(q, b[k === 'a' ? 'b' : 'a']) < 0.5)
    )
      return false;
    for (const [b, k] of coords) b[k] = [...q];
    for (const [b] of pivots) b.pivot = [...q];
    for (const m of welds) {
      m.target = [...q];
      for (const axis of ['x', 'y'] as const) {
        const t = l.props[magnetKey(m, axis)];
        if (t) t.v = q[axis === 'x' ? 0 : 1];
      }
    }
    return true;
  };
}
export const aim = (p: Point, from: Point, to: Point, lockAxis = false): Point => {
  const dx = to[0] - from[0],
    dy = to[1] - from[1];
  return [
    p[0] + (lockAxis && Math.abs(dx) < Math.abs(dy) ? 0 : dx),
    p[1] + (lockAxis && Math.abs(dx) >= Math.abs(dy) ? 0 : dy),
  ];
};
/** Keep the visible circle and the brush metric identical on stretched,
 * rotated and projected rigs. Radius remains in rig (not CSS) units. */
export function radiusAt(plane: Plane2, p: Point, radius: number) {
  const a = plane.screen(...p),
    dx = distance(a, plane.screen(p[0] + 1, p[1])),
    dy = distance(a, plane.screen(p[0], p[1] + 1));
  const k = Math.sqrt(dx * dy);
  return radius * (Number.isFinite(k) ? clamp(k, 1e-4, 1e4) : 1);
}
export function nearVertex(verts: Point[], p: Point, pins?: Pin[], limit = Infinity) {
  let index: number | undefined;
  const check = (i: number) => {
    const d = distance(verts[i], p);
    if (d < limit) {
      limit = d;
      index = i;
    }
  };
  if (pins) for (const pin of pins) check(pin.index);
  else for (let i = 0; i < verts.length; i++) check(i);
  return index;
}
export function slidePin(pins: Pin[], from: number, to: number) {
  const anchor = pins.find((t) => t.index === from);
  if (!anchor || from === to || pins.some((t) => t.index === to)) return pins;
  return setPin(setPin(pins, from, 0), to, anchor.strength);
}
export function sampleInfluence(mesh: SkinMesh, s: Surface | undefined, which: number, p: Point) {
  const t = triangleAt(mesh.vertices, mesh.faces, p);
  if (!t || which < 0) return;
  const [a, b, c, x, y, z] = t;
  const at = (k: number) => mesh.rest[a][k] * x + mesh.rest[b][k] * y + mesh.rest[c][k] * z;
  if (s?.mask && !coverage(s.box, s.mask).group([at(0), at(1)])) return;
  return clamp(mesh.weights[a][which] * x + mesh.weights[b][which] * y + mesh.weights[c][which] * z, 0, 1);
}
