import { gesture } from '@/app/gesture';
import { paintPreview } from '@/engine/compositor';
import { clamp, rnd, mod } from '@/model/math';
import type { Point } from '@/model/types';
import { lineage, tipGoal, type Posed, unapply } from '@/puppet/kinematics';
import { contactAt } from '@/puppet/time';
import { magnetKey } from '@/puppet/types';
import { L } from '@/state/access';
import { begin, commit } from '@/state/history';
import { editor } from '@/state/editor';
import { pointBounds } from './contours';
import { catalog } from './catalog';
import type { GraphNode, Signals } from './types';
import { sceneProjection, type RigSignal } from './rigFlow';

export type Role = 'joint' | 'parent' | 'follow';
export function probeRoles(n: GraphNode) {
  return catalog[n.kind].inputs
    .map((p) => p.id)
    .filter((t): t is Role => t === 'joint' || t === 'parent' || t === 'follow');
}
export function selectable(
  n: GraphNode,
  role: Role | undefined,
  i: number,
  input: RigSignal | undefined,
  joint: number
) {
  if (!role) return true;
  if (i === -1) return role !== 'joint';
  const rig = input?.skeleton,
    b = rig?.bones[i];
  if (!b || !rig) return false;
  if (role === 'joint' && ['rigIK2', 'rigWeld2', 'rigMagnet2'].includes(n.kind) && !b.parent) return false;
  if (role === 'follow' && rig.bones[joint] && lineage(rig, b.id).includes(rig.bones[joint].id)) return false;
  return true;
}
export function probeMarks(signal: RigSignal, joints: Posed[]) {
  return (signal.skeleton.magnets ?? []).flatMap((m) => {
    const t = joints.find((j) => j.bone.id === m.bone);
    if (!t || m.free) return [];
    const follow = joints.find((q) => q.bone.id === m.follow);
    const goal = tipGoal(m, (k) => signal.values[k], { sceneToRig: sceneProjection(signal) }, follow);
    if (!goal.every(Number.isFinite)) return [];
    const active =
      !m.locked && (signal.values[magnetKey(m, 'on')] ?? +m.enabled) >= 0.5 && contactAt(m, signal.frame) > 0;
    return [{ m, goal, follow, active, start: m.kind === 'Tip' ? t.b : t.a }];
  });
}
export function frameRig(points: Point[], large: boolean) {
  const [x, y, w, h] = pointBounds(points);
  const px = Math.max(w / (large ? 194 : 188), h / (large ? 204 : 115), 0.12);
  return { box: `${x - 15 * px} ${y - 15 * px} ${w + 30 * px} ${h + 30 * px}`, px };
}
export type ProbeGrip = {
  kind: 'angle' | 'goal' | 'point';
  p: Point;
  pivot?: Point;
  follow?: Posed;
  title: string;
};
export function probeGrip(
  n: GraphNode,
  inputs: Signals,
  marks: ReturnType<typeof probeMarks>,
  joint: Posed | undefined
): ProbeGrip | undefined {
  if (['rigPin2', 'rigWeight2'].includes(n.kind))
    return {
      p: [Number(inputs.x), Number(inputs.y)],
      kind: 'point',
      title: n.kind === 'rigPin2' ? 'Place mesh pin' : 'Move weight brush',
    };
  if (!joint) return;
  if (n.kind === 'rigTurn2') return { p: joint.b, pivot: joint.pivot, kind: 'angle', title: 'Turn joint' };
  if (n.kind === 'rigIK2' || n.kind === 'rigMagnet2') {
    const goal = marks.find((t) => t.m.kind === 'Tip' && t.m.bone === joint.bone.id);
    if (goal && !goal.m.locked)
      return { kind: 'goal', follow: goal.follow, p: goal.goal, title: 'Move IK target' };
  }
}
/** Convert motion by the transform captured on pointer-down, including a
 * bone-follow frame. The preview can resize on release, never mid-gesture. */
export function probeDelta(grip: ProbeGrip, a: Point, b: Point): Point {
  if (!grip.follow) return [b[0] - a[0], b[1] - a[1]];
  const m = grip.follow.matrix,
    from = unapply(m, a),
    to = unapply(m, b);
  return [to[0] - from[0], to[1] - from[1]];
}
export function dragProbe(
  e: PointerEvent,
  svg: SVGSVGElement,
  owner: string,
  id: string,
  grip: ProbeGrip,
  freeze: (active: boolean) => void
) {
  if (e.button !== 0) return;
  const layer = L(owner),
    g = layer?.nodeGraph,
    n = g?.nodes.find((t) => t.id === id);
  const ctm = svg.getScreenCTM()?.inverse();
  if (!g || !n || layer?.lock || !ctm || !Number.isFinite(ctm.a)) return;
  const wired = (k: string) => g.links.some((w) => w.to === id && w.input === k);
  const angle = grip.kind === 'angle';
  if (angle ? wired('rotation') : wired('x') && wired('y')) return;
  const local = (event: PointerEvent): Point => {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm);
    return [p.x, p.y];
  };
  const from = local(e),
    initial = { ...n.values };
  const bearing = (p: Point) =>
    grip.pivot ? (Math.atan2(p[1] - grip.pivot[1], p[0] - grip.pivot[0]) * 180) / Math.PI : 0;
  let last = bearing(from),
    turn = Number(initial.rotation ?? 0),
    changed = false;
  const write = (key: string, v: number) => {
    if (!wired(key)) n.values[key] = rnd(clamp(v, -1e7, 1e7), 4);
  };
  gesture(
    e,
    (_x, _y, ev, first) => {
      if (first) {
        begin();
        freeze(true);
        changed = true;
      }
      const to = local(ev);
      if (angle) {
        const a = bearing(to);
        turn += mod(a - last + 180, 360) - 180;
        last = a;
        write('rotation', ev.shiftKey ? Math.round(turn / 15) * 15 : turn);
      } else {
        const [x, y] = probeDelta(grip, from, to);
        const snap = (v: number) => (ev.shiftKey ? Math.round(v / 10) * 10 : v);
        write('x', snap(Number(initial.x ?? 0) + x));
        write('y', snap(Number(initial.y ?? 0) + y));
      }
      paintPreview(true);
    },
    (did) => {
      if (did) {
        freeze(false);
        commit();
      }
    },
    angle ? 'rotate' : 'move',
    2,
    () => {
      freeze(false);
      if (changed) {
        editor().cancelEdit();
        paintPreview(true);
      }
    }
  );
}
