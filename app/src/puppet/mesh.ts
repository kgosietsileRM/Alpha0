import { interpolateWeights } from './weights';
import Delaunator from 'delaunator';
import { clamp, uid } from '@/model/math';
import type { Box, Bone2, Point, Skeleton2 } from '@/model/types';
import { type Posed, apply, unapply } from './kinematics';
import type { SkinMesh } from '@/flat/rig';
import type { Coverage, Surface, WeightKey } from './types';
import { coverage } from './coverage';
import { factorWeights, normalized, remap, sampleWeights, validPins } from './weights';
export const MAX_VERTICES = 4096,
  MAX_STEPS = 32,
  MAX_SAMPLES = 250000;
export type Triangle = [number, number, number, number, number, number];
export function triangleAt(rest: Point[], faces: number[], [x, y]: Point): Triangle | undefined {
  for (let i = faces.length - 3; i >= 0; i -= 3) {
    const a = faces[i],
      b = faces[i + 1],
      c = faces[i + 2];
    const x0 = rest[a][0],
      y0 = rest[a][1],
      x1 = rest[b][0] - x0,
      y1 = rest[b][1] - y0,
      x2 = rest[c][0] - x0,
      y2 = rest[c][1] - y0;
    const det = x1 * y2 - y1 * x2;
    if (Math.abs(det) < 1e-13) continue;
    const u = ((x - x0) * y2 - (y - y0) * x2) / det,
      v = ((y - y0) * x1 - (x - x0) * y1) / det;
    if (u >= -1e-8 && v >= -1e-8 && u + v <= 1.00000001)
      return [a, b, c, Math.max(0, 1 - u - v), Math.max(0, u), Math.max(0, v)];
  }
}
export function warpPoint(p: Point, mesh: Pick<SkinMesh, 'rest' | 'faces' | 'vertices'>): Point {
  const t = triangleAt(mesh.rest, mesh.faces, p);
  if (!t) return p;
  const [a, b, c, r, u, v] = t;
  const calc = (i: number) => mesh.vertices[a][i] * r + mesh.vertices[b][i] * u + mesh.vertices[c][i] * v;
  return [calc(0), calc(1)];
}
function falloff(b: Bone2, [x, y]: Point) {
  const [u, v] = b.a,
    dx = b.b[0] - u,
    dy = b.b[1] - v,
    t = clamp(((x - u) * dx + (y - v) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  const d = Math.hypot(x - u - t * dx, y - v - t * dy) / Math.max(0.1, b.radius * (1 + (b.softness ?? 0)));
  return 1 / (1 + d * d) ** 2.5;
}
const stamp = ([x, y]: Point) => `${x.toFixed(7)}/${y.toFixed(7)}`;
/** The reference mesh is immutable. Preserve old vertices first on subdivision
 * (also when the grid ratio is not integral); regenerate keeps pinned points. */
export function makeSurface(
  rig: Skeleton2,
  box: Box,
  kind: Surface['kind'],
  steps: number,
  mask?: Coverage,
  old?: Surface,
  refine = false
): Surface {
  if (
    !Number.isInteger(steps) ||
    steps < 2 ||
    steps > MAX_STEPS ||
    box.some((v) => !Number.isFinite(v)) ||
    Math.min(box[2], box[3]) <= 0
  )
    throw Error('Use a density from 2 to 32');
  if (!rig.bones.length) throw Error('Add a bone before binding');
  if (
    old &&
    (!validPins(old.pins, old.rest.length) ||
      new Set(old.pins.map((pin) => stamp(old.rest[pin.index]))).size !== old.pins.length)
  )
    throw Error('Conflicting or invalid pins');
  if (refine && (!old || steps <= old.steps || box.some((n, i) => n !== old.box[i])))
    throw Error('Choose a higher density to subdivide');
  if (kind === 'Silhouette' && !mask) throw Error('A silhouette needs visible artwork');
  const [x, y, w, h] = box,
    coverageMap = coverage(box, mask);
  const rest: Point[] = [],
    faces: number[] = [],
    at = new Map<string, number>();
  function vertex(p: Point) {
    const k = stamp(p);
    let i = at.get(k);
    if (i === undefined) {
      i = rest.length;
      at.set(k, i);
      rest.push([...p]);
    }
    return i;
  }
  if (refine && old) old.rest.forEach(vertex);
  const pins =
    old?.pins.map((p) => {
      const q = old.rest[p.index];
      if (q[0] < x - 1e-6 || q[0] > x + w + 1e-6 || q[1] < y - 1e-6 || q[1] > y + h + 1e-6)
        throw Error('A pin lies outside the new bounds. Clear it first.');
      return { index: vertex(q), strength: p.strength };
    }) ?? [];
  const cells: number[][] = [];
  for (let j = 0; j <= steps; j++) {
    const row: number[] = [];
    cells.push(row);
    for (let i = 0; i <= steps; i++) {
      const p: Point = [x + (w * i) / steps, y + (h * j) / steps];
      if (kind === 'Silhouette' && !coverageMap.group(p)) continue;
      const k = vertex(p);
      row.push(k);
      if (kind === 'Grid' && j && i)
        faces.push(cells[j - 1][i - 1], cells[j - 1][i], k, cells[j - 1][i - 1], k, row[i - 1]);
    }
  }
  if (kind === 'Silhouette' && mask) {
    // Sample both sides of every alpha transition, including interior contours.
    const edge: Point[] = [];
    for (let j = 0; j < mask.h; j++)
      for (let i = 0; i < mask.w; i++)
        if (coverageMap.cell(i, j)) {
          if (
            !coverageMap.cell(i - 1, j) ||
            !coverageMap.cell(i + 1, j) ||
            !coverageMap.cell(i, j + 1) ||
            !coverageMap.cell(i, j - 1)
          )
            edge.push(coverageMap.point(i, j));
        }
    const stride = Math.max(1, edge.length / Math.max(100, steps * 30));
    for (let i = 0; i < edge.length; i += stride) vertex(edge[Math.floor(i)]);
  }
  if (rest.length > MAX_VERTICES || rest.length < 3)
    throw Error('Mesh outside the vertex budget. Choose a different density.');
  if (kind === 'Silhouette' || rest.length !== (steps + 1) ** 2) {
    faces.length = 0;
    const d = Delaunator.from(rest);
    for (let n = 0; n < d.triangles.length; n += 3) {
      const [a, b, c] = d.triangles.subarray(n, n + 3),
        p = rest[a],
        q = rest[b],
        r = rest[c];
      if (
        kind === 'Silhouette' &&
        (!coverageMap.connected(p, q) ||
          !coverageMap.connected(q, r) ||
          !coverageMap.connected(r, p) ||
          !coverageMap.group([(p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3]))
      )
        continue;
      faces.push(a, b, c);
    }
  }
  if (!faces.length) throw Error('The artwork is too thin for this silhouette. Try a grid.');
  const oldIndex = new Map(old?.rest.map((p, i) => [stamp(p), i])),
    back = new Map<number, number>();
  const direct = rest.map((p, i) => {
    const src = oldIndex.get(stamp(p));
    if (src !== undefined) back.set(src, i);
    return src;
  });
  const tris = rest.map((p, i) =>
    old && direct[i] === undefined ? triangleAt(old.rest, old.faces, p) : undefined
  );
  const reach = (1.35 * Math.max(w, h)) / steps;
  const samples = rest.map((p) => coverageMap.near(p, reach));
  const allow = samples.map((p) => rig.bones.map((b) => !!p && coverageMap.accepts(p, b)));
  const auto = rest.map((p, i) => {
    const row = rig.bones.map((b, j) => (allow[i][j] ? falloff(b, p) : 0));
    const weights = normalized(row);
    for (const mark of rig.weights ?? []) {
      const j = rig.bones.findIndex((b) => b.id === mark.bone);
      if (!allow[i][j] || !coverageMap.connected(p, mark.point)) continue;
      const gain = clamp(
        (1 - Math.hypot(mark.point[0] - p[0], mark.point[1] - p[1]) / mark.radius) * 1.6 * mark.strength,
        0,
        1
      );
      if (gain) {
        for (let k = 0; k < weights.length; k++) weights[k] *= 1 - gain;
        weights[j] += gain;
      }
    }
    return weights;
  });
  function transfer(rows: number[][], i: number) {
    const src = direct[i];
    if (src !== undefined) return [...rows[src]];
    const t = tris[i];
    if (!t) return auto[i];
    const [a, b, c, u, v, z] = t;
    const next = normalized(
      rows[a].map((_, j) => (allow[i][j] ? u * rows[a][j] + v * rows[b][j] + z * rows[c][j] : 0))
    );
    return next.some(Boolean) ? next : auto[i];
  }
  const weights = old ? rest.map((_, i) => transfer(old.weights, i)) : auto;
  // Only extend a keyed bone's curve into incident triangles. Writing the
  // entire evaluated pose here would freeze all unrelated channels and make
  // subdivision cost frames × vertices × bones, even for one tiny dab.
  const keys: WeightKey[] = [];
  if (old?.keys.length) {
    const incident = old.rest.map(() => [] as number[]);
    for (const [i, t] of tris.entries())
      if (t) for (let j = 0; j < 3; j++) if (t[j + 3] > 1e-9) incident[t[j]].push(i);
    const sample = interpolateWeights(old, rig.bones);
    let total = 0;
    for (const k of old.keys) {
      const j = rig.bones.findIndex((b) => b.id === k.bone);
      if (j < 0) throw Error('Invalid weight curve');
      const samples: Point[] = [],
        extra = new Set<number>();
      for (const [i, n] of k.samples) {
        const dest = back.get(i);
        if (dest !== undefined) samples.push([dest, n]);
        for (const q of incident[i]) if (allow[q][j]) extra.add(q);
      }
      if ((total += samples.length + extra.size) > MAX_SAMPLES)
        throw Error('Too many animated samples. Choose a smaller step.');
      for (const i of extra) {
        const [a, b, c, u, v, z] = tris[i]!;
        samples.push([i, clamp(sample(a, j, k.f) * u + sample(b, j, k.f) * v + sample(c, j, k.f) * z, 0, 1)]);
      }
      if (samples.length) keys.push({ ...k, samples });
    }
  }
  return {
    id: old?.id ?? uid(),
    box: [...box],
    kind,
    steps,
    mask,
    rest,
    faces,
    pins,
    weights,
    keys,
    layer: old?.layer,
    symbol: old?.symbol,
    factor: old?.factor,
    volume: old?.volume,
  };
}
/** Linear blending averages two rotation matrices into a rotation times
 * a scale. At a 90° elbow this loses 29% of the cross-section. Restore
 * that missing radial component around the shared hinge, never around
 * the layer origin. Only adjacent pairs contribute. Scale by their share
 * of the blend, and fade smoothly through antipodal / ambiguous rotations.
 * No smoothing across faces, changes to weights, or normalization of offsets. */
function hinges(poses: Posed[], amount: number) {
  const ids = new Map(poses.map((p, i) => [p.bone.id, i]));
  return poses.flatMap((child, j) => {
    const i = child.bone.parent ? ids.get(child.bone.parent) : undefined;
    if (i === undefined) return [];
    const a = poses[i].matrix,
      b = child.matrix;
    if (Math.abs(a.c - b.c) + Math.abs(a.s - b.s) < 1e-9) return [];
    const [x, y] = unapply(b, child.pivot);
    return [{ i, j, a, b, x, y, amount }];
  });
}
export function deformed(
  s: Surface,
  poses: Posed[],
  strength: number,
  f: number,
  preview?: number[][]
): SkinMesh {
  const weights = factorWeights(
    preview ??
      sampleWeights(
        s,
        poses.map((p) => p.bone),
        f
      ),
    s.factor
  );
  const pins = new Map(s.pins.map((p) => [p.index, p.strength]));
  const links = s.volume ? hinges(poses, s.volume) : undefined;
  const vertices = s.rest.map((p, i): Point => {
    const pin = pins.get(i) ?? 0;
    if (pin === 1 || !strength) return [...p];
    let dx = 0,
      dy = 0;
    const row = weights[i];
    for (let j = 0; j < poses.length; j++)
      if (row[j]) {
        const q = apply(poses[j].matrix, p);
        dx += (q[0] - p[0]) * row[j];
        dy += (q[1] - p[1]) * row[j];
      }
    if (links)
      for (const { i, j, a, b, x, y, amount } of links) {
        const u = row[i],
          v = row[j];
        if (!u || !v) continue;
        const c = a.c * u + b.c * v,
          sn = a.s * u + b.s * v,
          sum = u + v,
          length = Math.hypot(c, sn);
        if (length < 1e-12) continue;
        const t = Math.min(1, length / (sum * 0.22));
        const gain = amount * t * t * (3 - 2 * t) * sum * (sum / length - 1);
        dx += gain * ((p[0] - x) * c - (p[1] - y) * sn);
        dy += gain * ((p[0] - x) * sn + (p[1] - y) * c);
      }
    const t =
      (1 - pin) *
      strength *
      (s.factor?.on === 'Deformation' ? remap(Math.max(0, ...row), s.factor) / Math.max(1e-6, ...row) : 1);
    return [p[0] + dx * t, p[1] + dy * t];
  });
  return { rest: s.rest, vertices, faces: s.faces, cols: 0, rows: 0, weights };
}
