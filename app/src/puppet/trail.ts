import { rigPlane } from '@/engine/compositor';
import { jointTracks, distance } from '@/flat/rig';
import { isIn } from '@/model/tracks';
import type { Layer, Scene, Point } from '@/model/types';
import { layerAt } from '@/nodes/runtime';
import { editor } from '@/state/editor';
import { solveAt } from './performance';
import { poseTime } from './time';
import { magnetKey } from './types';
import type { RigSession } from './options';

type Which = RigSession['trailPoint'];
export type Dot = { p: Point; frame: number; source: number; key: boolean };
// This is a monitor-only lookup. Store a few XY samples, not evaluated frames,
// paths or meshes. Never reuse one across projects or during a live edit.
let lookup: { sc: Scene; key: string; revision: number; dots: Map<number, Dot | undefined> } | undefined;
export function sampleJoint(l: Layer, sc: Scene, id: string, frame: number, which: Which): Dot | undefined {
  if (frame < 0 || frame >= sc.n || !isIn(l, frame)) return;
  const layer = layerAt(l, sc, frame),
    plane = rigPlane(layer, sc, frame);
  if (!plane) return;
  const joint = solveAt(layer, sc, frame).find((t) => t.bone.id === id);
  if (!joint) return;
  const p = plane.screen(...(which === 'Tip' ? joint.b : joint.a));
  if (!p.every(Number.isFinite)) return;
  const source = poseTime(layer.skeleton?.loop, frame);
  const keys = jointTracks(joint.bone);
  for (const m of layer.skeleton?.magnets ?? [])
    if (m.bone === id) keys.push(magnetKey(m, 'x'), magnetKey(m, 'y'), magnetKey(m, 'gain'));
  const key = keys.some((k) => l.props[k]?.keys.some((q) => q.f === source));
  return { p, frame, source, key };
}
export function trailDots(l: Layer, sc: Scene, bone: string, f: number, u: RigSession) {
  const { pending, revision } = editor();
  const key = `${l.id}/${bone}/${u.trailPoint}`;
  if (!lookup || lookup.sc !== sc || lookup.key !== key || lookup.revision !== revision || pending)
    lookup = { sc, key, revision, dots: new Map() };
  const dots: Dot[] = [],
    cache = lookup.dots;
  const step = Math.max(1, Math.round(u.trailStep));
  const n = Math.min(24, Math.floor(u.trailSpan / step));
  for (let i = -n; i <= n; i++) {
    const frame = f + i * step;
    if (!cache.has(frame)) {
      if (cache.size >= 96) cache.delete(cache.keys().next().value!);
      cache.set(frame, sampleJoint(l, sc, bone, frame, u.trailPoint));
    }
    const mark = cache.get(frame);
    if (mark) dots.push(mark);
  }
  if (pending) lookup = undefined;
  return dots;
}
export function nearDot(dots: Dot[], p: Point, f: number, limit: number) {
  let best: Dot | undefined;
  for (const dot of dots) {
    if (dot.frame === f) continue;
    const d = distance(p, dot.p);
    if (d < limit || (d === limit && best && Math.abs(dot.frame - f) < Math.abs(best.frame - f))) {
      limit = d;
      best = dot;
    }
  }
  return best;
}
export function drawTrail(ctx: CanvasRenderingContext2D, dots: Dot[], f: number, k: number, step: number) {
  ctx.save();
  const colour = (t: Dot) => (t.frame < f ? '#74e8ff' : '#ffbc76');
  const dark = '#151823d9';
  for (let i = 1; i < dots.length; i++) {
    const a = dots[i - 1],
      b = dots[i];
    if (b.frame - a.frame > step) continue;
    const seam = b.source < a.source;
    ctx.beginPath();
    ctx.moveTo(...a.p);
    ctx.lineTo(...b.p);
    ctx.setLineDash(seam ? [3 / k, 3 / k] : []);
    ctx.strokeStyle = dark;
    ctx.lineWidth = 3.8 / k;
    ctx.stroke();
    ctx.strokeStyle = seam ? '#d7b2ff' : colour(a);
    ctx.lineWidth = 1.85 / k;
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const dot of dots) {
    if (dot.frame === f) continue;
    const r = (dot.key ? 3.85 : 2.25) / k,
      [x, y] = dot.p;
    ctx.beginPath();
    if (dot.key) {
      ctx.moveTo(x - r, y);
      ctx.lineTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.closePath();
    } else ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.strokeStyle = dark;
    ctx.lineWidth = 1.25 / k;
    ctx.fillStyle = colour(dot);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
