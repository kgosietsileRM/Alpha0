import type { Point } from '@/model/types';
import { clamp, mod } from '@/model/math';
import type { Posed } from './rig';

export type BendSide = 'Auto' | 'Clockwise' | 'Counterclockwise';
/** A two-link inverse pose in the artwork's own plane. The measured vectors
 * include the rest angles, ancestor pose and both translation channels. Return
 * deltas for the ordinary FK tracks, never a second competing rig or target. */
export function reachPose(
  upper: Posed,
  tip: Posed,
  target: Point,
  side: BendSide = 'Auto',
  opposite = false
): Point | undefined {
  const [ox, oy] = upper.pivot ?? upper.a;
  const mid = tip.bone.pivot || tip.bone.swing === 'Soft' ? tip.pivot : tip.a;
  const ax = mid[0] - ox,
    ay = mid[1] - oy,
    bx = tip.b[0] - mid[0],
    by = tip.b[1] - mid[1];
  const a = Math.hypot(ax, ay),
    b = Math.hypot(bx, by);
  if (!Number.isFinite(a + b) || Math.min(a, b) < 1e-6 || !target.every(Number.isFinite)) return;
  const initial = Math.atan2(ay, ax),
    bend = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
  // Softness selects the natural fold near the singular straight pose. It
  // never shortens an out-of-reach chain or reverses an existing bend.
  const bias = (tip.bone.softness ?? 0) - (upper.bone.softness ?? 0);
  const sign =
    (side === 'Auto'
      ? bend < -1e-6 || (Math.abs(bend) < 1e-6 && bias < 0)
        ? -1
        : 1
      : side === 'Clockwise'
        ? 1
        : -1) * (opposite ? -1 : 1);
  const x = target[0] - ox,
    y = target[1] - oy,
    distance = Math.hypot(x, y);
  const d = clamp(distance, Math.abs(a - b), a + b);
  const elbow = sign * Math.acos(clamp((d * d - a * a - b * b) / (2 * a * b), -1, 1));
  const heading = distance < 1e-7 ? initial : Math.atan2(y, x);
  const shoulder = d < 1e-7 ? initial : heading - Math.atan2(b * Math.sin(elbow), a + b * Math.cos(elbow));
  const degrees = (r: number) => mod((r * 180) / Math.PI + 180, 360) - 180;
  return [degrees(shoulder - initial), degrees(elbow - bend)];
}
