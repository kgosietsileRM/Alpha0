import { settings } from '@/studio/settings';
import { clamp, rnd } from '@/model/math';
import type { Box, Point, Layer, Scene } from '@/model/types';
import type { Binding } from './model';
import { overrides, localKeys, addTracks } from './model';
import { val } from '@/model/interpolate';
import { tweenVertices } from '@/engine/shapes';
import { boxFor } from '@/engine/compositor';
import { visibleDrawing } from '@/ink/targets';
import { pathsFor } from '@/ink/figures';
import { line, point, bezier, edge, segments } from '@/ink/curves';
import type { Path } from '@/ink/types';

// Correspondence comes from the same paths in object space, not their changing
// extents. Fractional segment samples also follow Bezier handle adjustments.
function anchors(paths: Path[]) {
  const p = paths.filter((a) => segments(a) > 0).slice(0, 10);
  const count = Math.floor(128 / Math.max(1, p.length));
  const data: Point[] = [];
  for (const path of p) {
    const n = segments(path),
      steps = Math.min(count, n * 6);
    for (let i = 0; i < steps; i++) {
      const u = (i * n) / (steps - (path.closed ? 0 : 1));
      const j = Math.min(n - 1, Math.floor(u));
      data.push(point(bezier(...edge(path, j)), u - j));
    }
  }
  return data;
}
export function sampleAnchors(l: Layer, sc: Scene, f: number): Point[] {
  if (l.type === 'shape') {
    const w = val(l, 'width', f, sc),
      h = val(l, 'height', f, sc);
    if (l.shape === 'Path' && l.points?.length)
      return anchors([
        line(
          tweenVertices(l, val(l, 'morph', f, sc) / 100).map(([x, y]) => [w * x, h * y]),
          true
        ),
      ]);
    return [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ];
  }
  if (!l.drawings) return [];
  const data = l.drawings[visibleDrawing(l, f, sc)]?.strokes ?? [];
  return anchors(
    data
      .filter((s) => !s.eraser)
      .slice(0, 10)
      .flatMap((s) => (s.art ? pathsFor(s.art) : s.pts.length > 1 ? [line(s.pts, false)] : []))
  );
}
export function bindMaterial(l: Layer, id: string, sc: Scene, f: number) {
  const box: Box = l.plane ? [...l.plane.box] : boxFor(l, f, sc);
  const old = l.surface;
  box[2] = Math.max(1, box[2]);
  box[3] = Math.max(1, box[3]);
  l.surface = {
    id,
    box,
    n: settings().meshQuality === 'Coarse' ? 8 : settings().meshQuality === 'Fine' ? 32 : 16,
    anchors: sampleAnchors(l, sc, f),
    receiver: old?.receiver ?? 'Scene',
    light: old?.light,
    style: old?.style,
    origin: old?.origin,
    local: old?.local ?? { kind: 'Directional', color: '#ffe5c1' },
  };
  addTracks(l, overrides);
  addTracks(l, localKeys);
  if (l.space?.role === 'Card') l.space.shading = 'Standard';
}
export function lattice(box: Box, n: number) {
  const [x, y, w, h] = box;
  return Array.from({ length: (n + 1) ** 2 }, (_, i): Point => [
    x + ((i % (n + 1)) * w) / n,
    y + (Math.floor(i / (n + 1)) * h) / n,
  ]);
}
// Weighted local affine fit. Exact for affine motion; inverse-distance weighting
// prevents one dragged corner from translating the far side of the design.
export function follow(grid: Point[], from: Point[], to: Point[]): Point[] {
  if (from.length < 2 || !to.length) return grid;
  if (from.length !== to.length) to = from.map((_, i) => to[Math.floor((i * to.length) / from.length)]);
  const weights = new Float64Array(from.length);
  return grid.map(([x, y]): Point => {
    let sx = 0,
      sy = 0,
      tx = 0,
      ty = 0,
      W = 0;
    for (let i = 0; i < from.length; i++) {
      const [u, v] = from[i],
        d = (x - u) ** 2 + (y - v) ** 2;
      if (d < 1e-8) return [...to[i]];
      const w = (weights[i] = 1 / d);
      W += w;
      sx += w * u;
      sy += w * v;
      tx += w * to[i][0];
      ty += w * to[i][1];
    }
    sx /= W;
    sy /= W;
    tx /= W;
    ty /= W;
    let xx = 0,
      xy = 0,
      yy = 0,
      ax = 0,
      ay = 0,
      bx = 0,
      by = 0;
    for (let i = 0; i < from.length; i++) {
      const u = from[i][0] - sx,
        v = from[i][1] - sy,
        p = to[i][0] - tx,
        q = to[i][1] - ty,
        w = weights[i];
      xx += w * u * u;
      xy += w * u * v;
      yy += w * v * v;
      ax += w * u * p;
      ay += w * u * q;
      bx += w * v * p;
      by += w * v * q;
    }
    const det = xx * yy - xy * xy;
    if (det <= 1e-7) return [x + tx - sx, y + ty - sy];
    const a = ((x - sx) * yy - (y - sy) * xy) / det,
      b = ((y - sy) * xx - (x - sx) * xy) / det;
    return [rnd(tx + a * ax + b * bx, 5), rnd(ty + a * ay + b * by, 5)];
  });
}
export function posed(b: Binding, target: Point[], amount = 100) {
  let grid = b.grid;
  if (b.warp && amount > 0) {
    const t = Math.min(1, amount * 0.01),
      end = b.warp;
    grid =
      t === 1
        ? end
        : (b.grid ?? lattice(b.box, b.n)).map(([x, y], i) => [
            x + (end[i][0] - x) * t,
            y + (end[i][1] - y) * t,
          ]);
  }
  if (
    !b.anchors.length ||
    !target.length ||
    (target.length === b.anchors.length &&
      b.anchors.every(([x, y], i) => Math.abs(target[i][0] - x) + Math.abs(target[i][1] - y) < 0.00001))
  )
    return grid;
  return follow(grid ?? lattice(b.box, b.n), b.anchors, target);
}
// Freeze the entire pre-cut parameterization, including bends, before creating
// either piece. The new outlines become deformation controls, never new UVs.
export function beforeCut(l: Layer, sc: Scene, f: number) {
  const b = l.surface;
  if (!b) return {};
  const anchors = sampleAnchors(l, sc, f);
  return { grid: posed(b, anchors, 0), warp: b.warp && posed(b, anchors, 100) };
}
export function inheritCut(l: Layer, sc: Scene, f: number, grid?: Point[], warp?: Point[]) {
  if (l.surface) {
    l.surface.grid = grid;
    l.surface.warp = warp;
    l.surface.anchors = sampleAnchors(l, sc, f);
  }
}
// A local, compact-support kernel. A pin changes only its immediate UV neighborhood.
export function pull(grid: Point[], n: number, id: number, dx: number, dy: number, radius: number) {
  const x = id % (n + 1),
    y = Math.floor(id / (n + 1));
  return grid.map(([u, v], i): Point => {
    const d = Math.hypot((i % (n + 1)) - x, Math.floor(i / (n + 1)) - y) / Math.max(0.01, n * radius);
    if (d >= 1) return [u, v];
    const w = (1 - d) ** 2 * (1 + 2 * d);
    return [rnd(u + w * dx, 5), rnd(v + w * dy, 5)];
  });
}
export function gridFaces(n: number) {
  const tris: number[] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i,
        b = a + n + 1;
      tris.push(a, a + 1, b, b, a + 1, b + 1);
    }
  return tris;
}
export function unwarp(p: Point, vertices: Point[], faces: ArrayLike<number>, rest: Point[]): Point {
  const [x, y] = p;
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i],
      b = faces[i + 1],
      c = faces[i + 2];
    const [x0, y0] = vertices[a],
      dx = vertices[b][0] - x0,
      dy = vertices[b][1] - y0,
      ex = vertices[c][0] - x0,
      ey = vertices[c][1] - y0,
      d = dx * ey - dy * ex;
    if (Math.abs(d) < 1e-9) continue;
    const u = ((x - x0) * ey - (y - y0) * ex) / d,
      v = ((y - y0) * dx - (x - x0) * dy) / d;
    if (u < -0.00001 || v < -0.00001 || u + v > 1.00001) continue;
    return [
      rest[a][0] * (1 - u - v) + rest[b][0] * u + rest[c][0] * v,
      rest[a][1] * (1 - u - v) + rest[b][1] * u + rest[c][1] * v,
    ];
  }
  return p;
}
export function mapPoint(p: Point, b: Binding, grid?: Point[]) {
  const [x, y] = grid ? unwarp(p, grid, gridFaces(b.n), lattice(b.box, b.n)) : p;
  return [(x - b.box[0]) / b.box[2], (y - b.box[1]) / b.box[3]] as Point;
}
// Forward-rasterize the deformed lattice once per object. All eight texture
// channels sample the identical pair of interpolated, original UV coordinates.
export function rasterUV(b: Binding, grid: Point[], rect: Box, w: number, h: number) {
  const map = new Float32Array(2 * w * h);
  map.fill(NaN);
  const n = b.n,
    faces = gridFaces(n),
    g = grid.map(([x, y]) => [((x - rect[0]) * w) / rect[2], ((y - rect[1]) * h) / rect[3]]);
  for (let i = 0; i < faces.length; i += 3) {
    const j = faces[i],
      k = faces[i + 1],
      m = faces[i + 2],
      [x, y] = g[j],
      [x1, y1] = g[k],
      [x2, y2] = g[m],
      dx = x1 - x,
      dy = y1 - y,
      ex = x2 - x,
      ey = y2 - y,
      d = dx * ey - dy * ex;
    if (Math.abs(d) < 1e-9) continue;
    const a = clamp(Math.floor(Math.min(x, x1, x2)), 0, w),
      z = clamp(Math.ceil(Math.max(x, x1, x2)), 0, w),
      top = clamp(Math.floor(Math.min(y, y1, y2)), 0, h),
      end = clamp(Math.ceil(Math.max(y, y1, y2)), 0, h);
    const u = j % (n + 1),
      v = Math.floor(j / (n + 1)),
      du = (k % (n + 1)) - u,
      dv = Math.floor(k / (n + 1)) - v,
      eu = (m % (n + 1)) - u,
      ev = Math.floor(m / (n + 1)) - v;
    for (let iy = top; iy < end; iy++)
      for (let ix = a; ix < z; ix++) {
        const r = ((ix + 0.5 - x) * ey - (iy + 0.5 - y) * ex) / d,
          t = ((iy + 0.5 - y) * dx - (ix + 0.5 - x) * dy) / d;
        if (r < -0.00001 || t < -0.00001 || r + t > 1.00001) continue;
        const o = 2 * (ix + iy * w);
        map[o] = (u + r * du + t * eu) / n;
        map[o + 1] = (v + r * dv + t * ev) / n;
      }
  }
  return map;
}
