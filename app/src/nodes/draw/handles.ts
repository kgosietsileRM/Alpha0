import type { Point } from '@/model/types';
import { dist, minus, plus, rotate } from '@/ink/curves';
import { rnd } from '@/model/math';
import type { GraphNode, Signals } from '../types';
import { radians } from '../geometry';
import { coordinates } from './flow';
import { pointsOf } from './sketch';
import { drawingSpec, drawNumber, rasterTools } from './catalog';
import type { ArtTool } from '@/art/catalog';

export interface Grip {
  label: string;
  p: Point;
  base?: Point;
  locked: boolean;
  move: (at: Point) => GraphNode['values'];
}
export const pointList = (pts: Point[]) => pts.map((p) => p.map((a) => rnd(a, 1)).join(',')).join(' ');
/** Grips edit the same parameters as the fields. A connected axis follows its
 * driver and cannot be overwritten by a drag, even if the other axis is free. */
export function handleModel(n: GraphNode, inputs: Signals, connected: (key: string) => boolean) {
  const d = drawingSpec(n.kind)!,
    t = d.tool;
  const port = (key: string) => d.inputs.find((p) => p.id === key);
  const x = (key: string) => {
    const p = port(key);
    return p ? drawNumber(p, Number(inputs[key] ?? p.initial)) : 0;
  };
  const center: Point = [x('x'), x('y')],
    angle = radians(x('rotation'));
  const grips: Grip[] = [];
  function pair(
    a: string,
    b: string,
    label: string,
    p: Point = [x(a), x(b)],
    base?: Point,
    project: (v: Point) => Point = (v) => v
  ) {
    const first = port(a),
      second = port(b);
    if (!first && !second) return;
    const h = first && !connected(a),
      v = second && !connected(b);
    grips.push({
      label,
      p,
      base,
      locked: !h && !v,
      move(pt) {
        const [u, w] = project(pt),
          result: GraphNode['values'] = {};
        if (h) result[a] = rnd(drawNumber(first, u));
        if (v) result[b] = rnd(drawNumber(second, w));
        return result;
      },
    });
  }
  const hasPath = !!inputs.geometry;
  const fromPath =
    hasPath && (rasterTools.includes(t as ArtTool) || t === 'quick' || t === 'measure' || t === 'frame');
  const covered = !!inputs.guide && ['subtract', 'knife', 'pathEraser'].includes(t);
  const end: Point = [x('endX'), x('endY')];
  if (!fromPath && !covered) {
    pair('x', 'y', port('endX') ? 'Start' : 'Position');
    pair('endX', 'endY', 'End', end, t === 'pen' ? undefined : center);
    pair('ax', 'ay', 'Handle 1', undefined, center);
    pair('bx', 'by', 'Handle 2', undefined, end);
    if (port('width') && port('height') && t !== 'cropPlane') {
      const corner = plus(center, rotate([x('width') / 2, x('height') / 2], angle));
      pair(
        'width',
        'height',
        'Size',
        corner,
        center,
        (v) => rotate(minus(v, center), -angle).map((z) => 2 * Math.abs(z)) as Point
      );
    }
    if (port('radius') && t !== 'magnet')
      pair('radius', '', 'Radius', plus(center, rotate([x('radius'), 0], angle)), center, (v) => [
        dist(v, center),
        0,
      ]);
  }
  pair('pivotX', 'pivotY', 'Pivot');
  pair('holdX', 'holdY', 'Fixed pin');
  pair('cx', 'cy', 'Edge color');
  const hasPoints = !!port('points') && !hasPath && !connected('points');
  const local = (p: Point) => rotate(minus(p, center), -angle);
  if (hasPoints) {
    try {
      const pts =
        pointsOf(inputs?.points).find((s) => s.length >= 2) ??
        coordinates(String(inputs?.points ?? ''));
      if (pts.length <= 24)
        pts.forEach((pt, i) =>
          grips.push({
            label: `Point ${i + 1}`,
            p: plus(center, rotate(pt, angle)),
            locked: false,
            move: (at) => ({ points: pointList(pts.map((v, j) => (i === j ? local(at) : v))) }),
          })
        );
    } catch {
      /* keep the input available to correct an incomplete list */
    }
  }
  return {
    grips,
    local,
    sketch: hasPoints && t !== 'cropPlane',
    loop: ['lasso', 'polyLasso', 'magnet'].includes(t),
  };
}
