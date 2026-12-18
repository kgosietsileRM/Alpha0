import type { Layer, Point, Scene } from '@/model/types';
import { val } from '@/model/interpolate';
import { world } from '@/engine/compositor';
import type { EditorUI } from '@/state/view';
import { toLocal } from '@/puppet/performance';
import { tipGoal, type Posed } from '@/puppet/kinematics';
import { magnetKey } from '@/puppet/types';
import { contactAt, poseTime } from '@/puppet/time';
import { distance, distToSegment } from './rig';

export function targetPoints(l: Layer, sc: Scene, f: number, joints: Posed[]) {
  const read = (key: string) => (l.props[key] ? val(l, key, f, sc) : undefined);
  const at = poseTime(l.skeleton?.loop, f);
  return (l.skeleton?.magnets ?? []).flatMap((m) => {
    const tip = joints.find((t) => t.bone.id === m.bone);
    if (!tip || m.free) return [];
    const target = tipGoal(
      m,
      read,
      { sceneToRig: (p) => toLocal(world(l, f, sc).inverse(), p) },
      joints.find((t) => t.bone.id === m.follow)
    );
    if (!target.every(Number.isFinite)) return [];
    const p = m.kind === 'Tip' ? tip.b : tip.a;
    const on = contactAt(m, at) > 0 && (read(magnetKey(m, 'on')) ?? +m.enabled) >= 0.5 && !m.locked;
    return [{ m, tip, target, p, on }];
  });
}
export type Targets = ReturnType<typeof targetPoints>;
/** Hover and click share the same priority. A child root frequently sits
 * on the parent tip. In IK that point belongs to the effector. */
export function rigHit(
  joints: Posed[],
  marks: Targets,
  screen: (p: Point) => Point,
  point: Point,
  selected: string | undefined,
  tool: EditorUI['rigTool'],
  k: number,
  touch = false
) {
  const radius = (touch ? 22 : 13) / k;
  const score = (p: Posed) => {
    let d = distToSegment(point, screen(p.a), screen(p.b));
    if (tool === 'reach' && p.bone.parent && distance(point, screen(p.b)) < radius * 0.7) d -= 2 / k;
    return d;
  };
  const hit = joints
    .map((p) => ({ p, d: score(p) }))
    .sort((a, b) => a.d - b.d || +(b.p.bone.id === selected) - +(a.p.bone.id === selected))[0];
  const mark =
    tool !== 'reach'
      ? undefined
      : marks
          .map((t) => ({ ...t, d: distance(screen(t.target), point) }))
          .filter((t) => t.d <= radius)
          .sort((a, b) => {
            const rank = (t: typeof a) =>
              t.d * k + (t.m.bone === selected ? 0 : 2) + (t.m.kind === 'Weld' ? 1 : 0);
            return rank(a) - rank(b);
          })[0];
  return { hit: hit && hit.d <= radius ? hit : undefined, mark, radius };
}
