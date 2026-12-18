import { val } from '@/model/interpolate';
import { last, mix } from '@/model/math';
import { prop } from '@/model/tracks';
import { type Contour, type Layer, type Point } from '@/model/types';
import { frameMax, put, scene } from '@/state/access';
import { patchUI, readUI, workingProject } from '@/state/editor';

export function inChildTree(id: string, other: string, seen = new Set<string>()): boolean {
  if (id === other) return true;
  if (seen.has(id) || !workingProject().scenes[id]) return false;
  seen.add(id);
  return workingProject().scenes[id].layers.some((l) => l.child && inChildTree(l.child, other, seen));
}
/* Shape tweening: normalize a hand-drawn contour to equidistant vertices. */
function evenPath(points: Point[], count = 56): Point[] {
  let pts = [...points, points[0]],
    lengths = [0];
  for (let i = 1; i < pts.length; i++)
    lengths.push(last(lengths) + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  let idx = 1,
    res: Point[] = [];
  for (let i = 0; i < count; i++) {
    let d = (i / count) * last(lengths);
    while (idx < pts.length - 1 && lengths[idx] < d) idx++;
    let u = (d - lengths[idx - 1]) / (lengths[idx] - lengths[idx - 1] || 1);
    res.push([mix(pts[idx - 1][0], pts[idx][0], u), mix(pts[idx - 1][1], pts[idx][1], u)]);
  }
  return res;
}

function primitiveShape(kind?: string): Point[] {
  if (kind === 'Ellipse')
    return Array.from({ length: 56 }, (_, i) => [
      0.5 * Math.cos((i * Math.PI) / 28),
      0.5 * Math.sin((i * Math.PI) / 28),
    ]);
  return [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ];
}

export function setMorph(l: Layer, pts: Point[]) {
  let mask = l.masks.find((m) => m.id === readUI().morphTarget);
  let k = mask ? mask.id + 'morph' : 'morph',
    obj = mask || l;
  let x = mask ? val(l, mask.id + 'x') : 0,
    y = mask ? val(l, mask.id + 'y') : 0,
    w = mask ? val(l, mask.id + 'w') : val(l, 'width'),
    ht = mask ? val(l, mask.id + 'h') : val(l, 'height');
  let to = evenPath(pts.map((p) => [(p[0] - x) / (w || 1), (p[1] - y) / (ht || 1)]));
  if (!mask && readUI().morphTarget === 'initial') {
    obj.points = to;
    delete obj.morphTo;
    l.shape = 'Path';
    return;
  }
  let original = evenPath(obj.points || primitiveShape(mask?.kind || l.shape));
  let best = Infinity,
    output = to;
  for (let direction of [to, to.slice().reverse()])
    for (let j = 0; j < to.length; j++) {
      let a = direction.slice(j).concat(direction.slice(0, j)),
        cost = a.reduce((s, p, i) => s + (p[0] - original[i][0]) ** 2 + (p[1] - original[i][1]) ** 2, 0);
      if (cost < best) {
        best = cost;
        output = a;
      }
    }
  obj.points = original;
  obj.morphTo = output;
  if (!mask) l.shape = 'Path';
  else mask.kind = 'Path';
  prop(l, k).label = 'Path morph';
  put(l, k, readUI().frame, 0);
  put(l, k, Math.min(frameMax(), readUI().frame + Math.round(scene().fps)), 100);
  patchUI({ prop: k });
  l.open = true;
  l.show = [...new Set([...(l.show || []), k])];
}

export function tweenVertices(obj: Contour, t: number): Point[] {
  return !obj.morphTo
    ? (obj.points ?? [])
    : (obj.points ?? []).map((p, i) => [mix(p[0], obj.morphTo![i][0], t), mix(p[1], obj.morphTo![i][1], t)]);
}
