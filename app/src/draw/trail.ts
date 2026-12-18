import { dist, lerp } from '@/ink/curves';
import { clamp, rnd } from '@/model/math';
import type { Point } from '@/model/types';

export const responses = ['Pen pressure', 'Speed', 'Fixed'] as const;
export const pressureCurves = ['Soft', 'Linear', 'Firm'] as const;
export const inputDefaults = {
  pressureCurve: 'Linear' as (typeof pressureCurves)[number],
  response: 'Pen pressure' as (typeof responses)[number],
  minimum: 22,
  steady: 30,
};
export type Response = typeof inputDefaults;
export type Sample = Pick<PointerEvent, 'pointerType' | 'clientX' | 'clientY' | 'pressure' | 'timeStamp'>;

/** Some engines return the dispatch sample too; others don't. Coalesced
 * samples are in time order. Never count that last position twice. */
export function samples<T extends Sample>(e: T & { getCoalescedEvents?: () => T[] }): T[] {
  const points = e.getCoalescedEvents?.() || [];
  const end = points.at(-1);
  if (end && end.clientX === e.clientX && end.clientY === e.clientY && end.pressure === e.pressure)
    return points;
  return points.length ? [...points, e] : [e];
}
export function nib(scale: number, o: Response) {
  const floor = clamp(o.minimum / 100, 0.01, 1);
  const power = o.pressureCurve === 'Soft' ? 0.62 : o.pressureCurve === 'Firm' ? 1.65 : 1;
  return floor + (1 - floor) * clamp(scale, 0, 1) ** power;
}
export function widthFor(e: Sample, o: Response) {
  // A mouse reports 0.5 even without pressure hardware. Never halve its stroke.
  return o.response === 'Pen pressure' && e.pointerType === 'pen' && e.pressure > 0 ? nib(e.pressure, o) : 1;
}
/** Stabilize in screen pixels, not document units. Small sideways oscillations
 * receive the most correction. Fast motions catch up and lift lands exactly
 * at the real pointer. There is no timer and no work left after release. */
export class Trail {
  points: Point[] = [];
  widths: number[] = [];
  private last: Sample;
  private precision: number;
  private smooth: number;
  private width: number;
  constructor(
    e: Sample,
    p: Point,
    private options: Response,
    private zoom = 1,
    raw = false
  ) {
    this.last = e;
    this.width = widthFor(e, options);
    this.widths.push(this.width);
    this.points.push(p);
    this.precision = raw ? 0.08 : e.pointerType === 'pen' ? 0.21 : e.pointerType === 'touch' ? 0.67 : 0.4;
    this.smooth = raw
      ? 0
      : (options.steady / 100) ** 1.45 * (e.pointerType === 'touch' ? 22 : e.pointerType === 'pen' ? 11 : 14);
  }
  private append(e: Sample, q: Point, final: boolean) {
    if (!Number.isFinite(q[0] + q[1])) return;
    const p = this.points.at(-1)!;
    const distance = dist(p, q) * this.zoom;
    if (distance < (final ? 0.001 : this.precision)) {
      // A stationary stylus can build or release pressure between samples.
      // Change the width at this point without inserting a zero-length edge.
      if (!final && e.pointerType === 'pen' && e.pressure > 0 && this.options.response === 'Pen pressure') {
        this.width = widthFor(e, this.options);
        this.widths[this.widths.length - 1] = this.width;
        this.last = e;
      }
      return;
    }
    const speed =
      Math.hypot(e.clientX - this.last.clientX, e.clientY - this.last.clientY) /
      Math.max(1, e.timeStamp - this.last.timeStamp);
    const gap = Math.min(this.smooth, this.smooth / (1 + speed * 0.45));
    const weight = final ? 1 : Math.max(0.12, distance / (distance + gap));
    const target =
      this.options.response === 'Speed'
        ? nib(1 / (1 + 0.73 * speed), this.options)
        : widthFor(e, this.options);
    if (!(final && !e.pressure) && (this.options.response === 'Speed' || e.pressure > 0)) {
      this.width += (target - this.width) * Math.min(1, 0.42 + distance / 28);
    }
    this.last = e;
    // Preserve the whole stroke, including its tail, on very long drags.
    if (this.points.length >= 8192) {
      for (let i = 1; i < 4096; i++) {
        this.points[i] = this.points[i * 2];
        this.widths[i] = this.widths[i * 2];
      }
      this.points.length = this.widths.length = 4096;
      this.precision = Math.min(this.precision * 1.5, 2.5);
    }
    this.points.push(weight === 1 ? q : lerp(p, q, weight));
    this.widths.push(this.width);
  }
  take(e: PointerEvent, at: (e: PointerEvent) => Point, final = false) {
    if (final || e.type === 'pointerup') this.append(e, at(e), true);
    else for (const sample of samples(e)) this.append(sample, at(sample), false);
  }
  /** The ruler projects a chord without destroying the freehand samples.
   * Releasing Shift before lifting the pen restores the unruled stroke. */
  stroke(straight: boolean) {
    return straight && this.points.length > 1
      ? { points: [this.points[0], this.points.at(-1)!], widths: [this.widths[0], this.widths.at(-1)!] }
      : { points: this.points, widths: this.widths };
  }
  profile(local = this.points) {
    return widthProfile(local, this.widths);
  }
}
/** A compact, editable width envelope, parameterized by distance not by
 * event count. Keep the most significant pressure extrema before straight runs. */
export function widthProfile(pts: Point[], scales: number[]) {
  if (!pts.length || scales.length !== pts.length || scales.every((x) => x > 0.9999)) return;
  let length = 0;
  const positions = pts.map((p, i) => (length += i ? dist(pts[i - 1], p) : 0));
  if (!length) return [{ t: 0, scale: rnd(scales[0], 4) }];
  const stops = new Set([0, pts.length - 1]);
  const ranges = [[0, pts.length - 1]];
  while (ranges.length && stops.size < 80) {
    const [a, b] = ranges.shift()!;
    let best = -1,
      error = 0.018;
    for (let j = a + 1; j < b; j++) {
      const f = (positions[j] - positions[a]) / (positions[b] - positions[a] || 1);
      const d = Math.abs(scales[j] - scales[a] - (scales[b] - scales[a]) * f);
      if (d > error) {
        best = j;
        error = d;
      }
    }
    if (best < 0) continue;
    stops.add(best);
    ranges.push([a, best], [best, b]);
  }
  return [...stops]
    .sort((a, b) => a - b)
    .map((i) => ({ t: rnd(positions[i] / length, 6), scale: rnd(scales[i], 4) }));
}
