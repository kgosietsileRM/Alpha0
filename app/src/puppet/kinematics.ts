import type { Bone2, Point, Skeleton2 } from '@/model/types';
import { clamp, mix } from '@/model/math';
import { reachPose } from '@/flat/reach';
import { jointLimit, contactAt } from './time';
import { magnetKey, type Magnet } from './types';
export interface Rigid {
  c: number;
  s: number;
  x: number;
  y: number;
}
export const identity: Rigid = { c: 1, s: 0, x: 0, y: 0 };
export const apply = (t: Rigid, [x, y]: Point): Point => [t.c * x - t.s * y + t.x, t.s * x + t.c * y + t.y];
export const unapply = (t: Rigid, [x, y]: Point): Point => [
  t.c * (x - t.x) + t.s * (y - t.y),
  t.c * (y - t.y) - t.s * (x - t.x),
];
export interface Posed {
  bone: Bone2;
  basis: Rigid;
  angle: number;
  pivot: Point;
  matrix: Rigid;
  a: Point;
  b: Point;
}
export interface SolveOptions {
  frame?: number;
  sceneToRig?: (p: Point) => Point;
  protected?: Set<string>;
  /** Only while a free contact is being dragged. The caller commits solved
   * angles, not a new persistent target. */
  grab?: { id: string; target: Point; flip?: boolean };
}
export const lineage = (r: Skeleton2, id: string) => {
  const seen: string[] = [];
  let next: string | undefined = id;
  while (next) {
    if (seen.includes(next)) throw Error('Circular bone hierarchy');
    seen.push(next);
    const b: Bone2 | undefined = r.bones.find((b) => b.id === next);
    if (!b) throw Error('Missing parent bone');
    next = b.parent;
  }
  return seen;
};
export const pivotOf = (b: Bone2): Point => {
  const pivot = b.pivot ?? b.a;
  if (b.swing !== 'Soft' || !b.softness) return pivot;
  const centre = b.centre ?? [(b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2];
  return [mix(pivot[0], centre[0], b.softness), mix(pivot[1], centre[1], b.softness)];
};
export function tipGoal(
  m: Magnet,
  read: (k: string) => number | undefined,
  o: SolveOptions,
  follow?: Posed
): Point {
  if (m.plant) return o.sceneToRig ? o.sceneToRig(m.plant) : [...m.plant];
  const xy: Point = [read(magnetKey(m, 'x')) ?? m.target[0], read(magnetKey(m, 'y')) ?? m.target[1]];
  if (m.mode === 'Soft') {
    xy[0] += m.offset[0];
    xy[1] += m.offset[1];
  }
  if (m.space === 'Bone' && follow) return apply(follow.matrix, xy);
  return m.space === 'Scene' && o.sceneToRig ? o.sceneToRig(xy) : xy;
}
/** No implicit fallback to root. Validate the hierarchy even when there are
 * no output layers. Rest points never change during the inverse pass. */
export function solve(
  rig: Skeleton2,
  read: (k: string) => number | undefined,
  options: SolveOptions = {}
): Posed[] {
  const nodes = new Map(rig.bones.map((b) => [b.id, b]));
  if (nodes.size !== rig.bones.length || nodes.size > 64) throw Error('Invalid bone list');
  const frame = options.frame ?? 0;
  const angles = new Map<string, number>(),
    shifts = new Map<string, Point>();
  for (const b of rig.bones) {
    if (!(Math.hypot(b.a[0] - b.b[0], b.a[1] - b.b[1]) >= 0.5) || ![...b.a, ...b.b].every(Number.isFinite))
      throw Error('Invalid bone length');
    if (b.limits && (!b.limits.every(Number.isFinite) || b.limits[0] > b.limits[1]))
      throw Error('Invalid angle limits');
    if (b.parent !== undefined && !nodes.has(b.parent)) throw Error('Missing parent bone');
    angles.set(b.id, jointLimit(b, read(`j2_${b.id}_turn`) ?? 0));
    shifts.set(b.id, [read(`j2_${b.id}_x`) ?? 0, read(`j2_${b.id}_y`) ?? 0]);
  }
  const welds = new Map<string, { home: Point; gain: number }>();
  const done = new Map<string, Posed>(),
    busy = new Set<string>();
  function get(id: string): Posed {
    const known = done.get(id);
    if (known) return known;
    const b = nodes.get(id);
    if (!b || busy.has(id)) throw Error(b ? 'Circular bone hierarchy' : 'Missing parent bone');
    busy.add(id);
    const basis = b.parent ? get(b.parent).matrix : identity;
    const angle = angles.get(id)!,
      t = (angle * Math.PI) / 180,
      co = Math.cos(t),
      si = Math.sin(t);
    const [ax, ay] = pivotOf(b),
      [x, y] = shifts.get(id)!;
    const pivot = apply(basis, [ax + x, ay + y]);
    const c = basis.c * co - basis.s * si,
      s = basis.c * si + basis.s * co;
    const matrix = { c, s, x: pivot[0] - c * ax + s * ay, y: pivot[1] - s * ax - c * ay };
    const start = ax === b.a[0] && ay === b.a[1] ? ([...pivot] as Point) : apply(matrix, b.a);
    const joint = welds.get(b.id);
    if (joint) {
      const home = apply(basis, joint.home);
      // Interpolating a positional weld also changes the effective centre of
      // rotation. At full strength the registered start is the hinge for IK.
      const dx = (home[0] - start[0]) * joint.gain,
        dy = (home[1] - start[1]) * joint.gain;
      matrix.x += dx;
      matrix.y += dy;
      pivot[0] = mix(pivot[0], start[0], joint.gain) + dx;
      pivot[1] = mix(pivot[1], start[1], joint.gain) + dy;
      start[0] += dx;
      start[1] += dy;
    }
    const pose = {
      bone: b,
      basis,
      matrix,
      angle,
      pivot,
      a: start,
      b: apply(matrix, b.b),
    };
    busy.delete(id);
    done.set(id, pose);
    return pose;
  }
  const active = (rig.magnets ?? [])
    .filter(
      (m) =>
        (!m.free || m.id === options.grab?.id) &&
        !m.locked &&
        (read(magnetKey(m, 'on')) ?? Number(m.enabled)) >= 0.5 &&
        contactAt(m, frame) > 0
    )
    .sort(
      (a, b) =>
        Number(a.kind !== 'Weld') - Number(b.kind !== 'Weld') ||
        b.priority - a.priority ||
        Number(b.mode === 'Hard') - Number(a.mode === 'Hard')
    );
  const reserved = new Set(options.protected);
  for (const m of active) {
    const tip = get(m.bone),
      base = tip.bone.parent ? get(tip.bone.parent) : undefined;
    const grab = options.grab?.id === m.id ? options.grab : undefined;
    const goal = grab?.target ?? tipGoal(m, read, options, m.follow ? get(m.follow) : undefined);
    const gain = clamp(read(magnetKey(m, 'gain')) ?? m.strength, 0, 1) * contactAt(m, frame);
    if (!gain || !goal.every(Number.isFinite)) continue;
    if (m.kind === 'Weld') {
      if (!base || m.follow !== base.bone.id || m.space !== 'Bone') throw Error('Invalid parent weld');
      welds.set(m.bone, { home: unapply(base.matrix, goal), gain });
      done.clear();
      continue;
    }
    if (!base) throw Error('Effector needs two bones');
    const affected = m.group.filter((id) => !reserved.has(id));
    if (!affected.length) continue;
    const turn = (p: Posed, d: number) => {
      angles.set(p.bone.id, jointLimit(p.bone, p.angle + d));
      done.clear();
    };
    const before = affected.map((id) => get(id).angle);
    const analytic = () => {
      const a = get(base.bone.id),
        b = get(m.bone);
      if (!affected.includes(a.bone.id) || !affected.includes(b.bone.id)) return false;
      const step = reachPose(a, b, goal, m.bend, grab?.flip);
      if (!step) return false;
      turn(a, step[0]);
      turn(b, step[1]);
      return true;
    };
    const full = analytic();
    // Only joints explicitly listed in this magnet may compensate. Leave
    // ordinary two-link solutions analytic, including unreachable targets.
    if (!full || affected.length > 2) {
      for (let pass = 0; pass < 8; pass++) {
        if (Math.hypot(get(m.bone).b[0] - goal[0], get(m.bone).b[1] - goal[1]) < 0.01) break;
        for (const id of affected) {
          if (full && (id === m.bone || id === base.bone.id)) continue;
          const j = get(id),
            p = get(m.bone).b,
            [x, y] = j.pivot;
          const a = p[0] - x,
            b = p[1] - y,
            c = goal[0] - x,
            d = goal[1] - y;
          const delta = (Math.atan2(a * d - b * c, a * c + b * d) * 180) / Math.PI;
          turn(j, delta * (0.72 + 0.28 * (j.bone.softness ?? 0)));
        }
        if (full) analytic();
      }
    }
    for (let i = 0; i < affected.length; i++)
      angles.set(affected[i], mix(before[i], angles.get(affected[i])!, gain));
    done.clear();
    // An earlier plant owns its *chain*, including ancestor rotations that
    // would move the tip, even when only its distal pair was allowed to solve.
    for (const id of lineage(rig, m.bone)) reserved.add(id);
  }
  return rig.bones.map((b) => get(b.id));
}
