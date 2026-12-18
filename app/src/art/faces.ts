import type { Point } from '@/model/types';
import { dist, flatten, lerp, minus, line, simplify } from '@/ink/curves';
import type { Path } from '@/ink/types';
import { cross, inPolygon, signedArea } from './geometry';
interface Edge {
  a: Point;
  b: Point;
  cuts: number[];
  bounds: number[];
}
interface Vertex {
  p: Point;
  out: Vertex[];
  visited: Set<Vertex>;
}
/** Walk half-edges of the flattened path arrangement. Unlike a color flood,
 * open lines can bound cells and the result is ordinary editable vector art. */
export function faceAt(paths: Path[], point: Point): Path[] {
  const edges: Edge[] = [],
    vertices = new Map<string, Vertex>();
  const vertex = (p: Point) => {
    const key = Math.round(p[0] * 100) + ':' + Math.round(p[1] * 100);
    let v = vertices.get(key);
    if (!v) {
      v = { p, out: [], visited: new Set() };
      vertices.set(key, v);
    }
    return v;
  };
  for (const path of paths) {
    const pts = flatten(path, 0.42);
    if (path.closed) pts.push(pts[0]);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i];
      if (dist(a, b) < 0.005) continue;
      edges.push({
        a,
        b,
        cuts: [0, 1],
        bounds: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])],
      });
      if (edges.length > 4500) throw Error('Select fewer paths for Live Paint.');
    }
  }
  let intersections = 0;
  const split = (e: Edge, t: number) => {
    if (t > 1e-8 && t < 1 - 1e-8) {
      if (intersections++ > 65000) throw Error('Too many intersections. Select fewer paths.');
      e.cuts.push(t);
    }
  };
  edges.sort((a, b) => a.bounds[0] - b.bounds[0]);
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i],
      a = minus(e.b, e.a);
    for (let j = i + 1; j < edges.length; j++) {
      const f = edges[j];
      if (f.bounds[0] > e.bounds[2]) break;
      if (f.bounds[3] < e.bounds[1] || f.bounds[1] > e.bounds[3]) continue;
      const b = minus(f.b, f.a),
        z = minus(f.a, e.a),
        det = cross(a, b);
      if (Math.abs(det) < 1e-8) {
        if (Math.abs(cross(a, z)) < 1e-6) {
          const k = Math.abs(a[0]) > Math.abs(a[1]) ? 0 : 1;
          split(e, z[k] / a[k]);
          split(e, (z[k] + b[k]) / a[k]);
          split(f, -z[k] / b[k]);
          split(f, (a[k] - z[k]) / b[k]);
        }
        continue;
      }
      const t = cross(z, b) / det,
        u = cross(z, a) / det;
      if (t < -1e-7 || t > 1.0000001 || u < -1e-7 || u > 1.0000001) continue;
      split(e, t);
      split(f, u);
    }
  }
  for (const { a, b, cuts } of edges) {
    cuts.sort((x, y) => x - y);
    let v = vertex(a);
    for (const t of cuts.slice(1)) {
      const u = vertex(lerp(a, b, t));
      if (u !== v && !v.out.includes(u)) {
        v.out.push(u);
        u.out.push(v);
      }
      v = u;
    }
  }
  for (const v of vertices.values()) {
    const angle = (w: Vertex) => Math.atan2(w.p[1] - v.p[1], w.p[0] - v.p[0]);
    v.out.sort((a, b) => angle(a) - angle(b));
  }
  const faces: Point[][] = [];
  for (const a of vertices.values())
    for (const b of a.out) {
      if (a.visited.has(b)) continue;
      let x = a,
        y = b;
      const loop: Point[] = [];
      while (!x.visited.has(y)) {
        x.visited.add(y);
        loop.push(x.p);
        const q = y.out[(y.out.indexOf(x) + y.out.length - 1) % y.out.length];
        x = y;
        y = q;
      }
      if (loop.length >= 3 && signedArea(loop) > 0.1) faces.push(loop);
    }
  const sorted = faces.sort((a, b) => signedArea(a) - signedArea(b));
  const face = sorted.find((pts) => inPolygon(point, pts));
  if (!face) return [];
  const holes: Point[][] = [];
  for (const path of sorted.slice(0, sorted.indexOf(face)).reverse()) {
    if (
      !inPolygon(path[0], face) ||
      path.some((p) => face.includes(p)) ||
      holes.some((h) => inPolygon(path[0], h))
    )
      continue;
    holes.push(path);
  }
  return [face, ...holes].map((pts) => line(simplify(pts, 0.07), true)).filter((p) => p.knots.length >= 3);
}
