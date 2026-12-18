import { clamp, mix } from '@/model/math';
import type { Point } from '@/model/types';
import { colorParts, rasterImage, unit, type DynamicsContext, type Volume } from './fields';
import { bilinear } from './flowSolver';
import { geometry, radians } from './geometry';
import type { Polyline, Signals } from './types';

/** Reconstruct three samples per voxel interval with a separable cubic. Work
 * in premultiplied space, so transparent voxels never darken a soft edge.
 * The expensive optical integration still only needs one ray per grid cell. */
function resolve(data: Float32Array, n: number, exposure: number, opacity: number) {
  const size = 3 * n - 2;
  function expand(
    source: Float32Array,
    lines: number,
    stride: number,
    sourcePitch: number,
    outputPitch: number
  ) {
    const out = new Float32Array(lines * size * 4);
    for (let j = 0; j < lines; j++)
      for (let i = 0; i < n; i++)
        for (let c = 0; c < 4; c++) {
          const idx = j * sourcePitch + i * stride + c,
            to = j * outputPitch + i * 3 * stride + c;
          const b = source[idx];
          out[to] = b;
          if (i === n - 1) continue;
          const a = i ? source[idx - stride] : b,
            d = source[idx + stride],
            e = i + 2 < n ? source[idx + 2 * stride] : d;
          out[to + stride] = (21 * b + 9 * d - 2 * a - e) / 27;
          out[to + 2 * stride] = (9 * b + 21 * d - a - 2 * e) / 27;
        }
    return out;
  }
  const row = expand(data, n, 4, n * 4, size * 4),
    full = expand(row, size, size * 4, 4, 4);
  const pixels = new Uint8ClampedArray(full.length);
  for (let p = 0; p < pixels.length; p += 4) {
    const alpha = full[p + 3];
    if (alpha < 0.001) continue;
    const factor = (exposure * 255) / alpha;
    pixels[p] = full[p] * factor;
    pixels[p + 1] = full[p + 1] * factor;
    pixels[p + 2] = full[p + 2] * factor;
    pixels[p + 3] = 255 * opacity * unit(alpha);
  }
  return pixels;
}

/** Orthographic, front-to-back integration. Each Z slab inherits optical
 * depth from the preceding slab along the light direction. This gives soft
 * self-shadowing without casting another full ray at every sample. */
export function renderVolume(v: Volume, { x }: DynamicsContext) {
  const n = v.size,
    side = 3 * n - 2,
    area = n * n,
    m = v.material;
  const opacity = unit(x('opacity') / 100),
    exposure = clamp(x('exposure'), 0, 12);
  const step = (clamp(x('density'), 0, 80) / n) * clamp(v.depth / Math.sqrt(v.width * v.height), 0.15, 4);
  const angle = radians(m.angle),
    sx = Math.cos(angle) * 0.93,
    sy = Math.sin(angle) * 0.93;
  return rasterImage({
    x: v.x,
    y: v.y,
    width: v.width,
    height: v.height,
    cols: side,
    rows: side,
    pixels: () => {
      const grid = v.grid();
      const data = new Float32Array(area * 4);
      let shadow = new Float32Array(area),
        next = new Float32Array(area);
      const depth = new Float32Array(area);
      for (let k = 0; k < n; k++) {
        const plane = grid.subarray(k * n * n, (k + 1) * n * n);
        for (let j = 0; j < n; j++)
          for (let i = 0; i < n; i++) {
            const idx = i + n * j,
              p = idx * 4;
            const d = plane[idx],
              ext = d * step;
            const u = i + sx,
              w = j + sy;
            const optical = u < 0 || u >= n || w < 0 || w >= n ? 0 : bilinear(shadow, n, n, u, w);
            next[idx] = optical + ext;
            if (ext < 1e-6 || data[p + 3] > 0.9995) continue;
            const light = m.power * Math.exp(-(optical + 0.5 * ext) * 1.25);
            const weight = (1 - data[p + 3]) * (1 - Math.exp(-ext));
            const lit = Math.min(1, light),
              emit = Math.max(0, d - m.threshold);
            const path = depth[idx] + 0.5 * ext;
            for (let channel = 0; channel < 3; channel++) {
              const scattering =
                mix(m.shadow[channel], m.light[channel], lit) + Math.max(0, light - 1) * m.light[channel];
              const absorption = m.absorption[channel] ? Math.exp(-path * m.absorption[channel]) : 1;
              data[p + channel] += weight * (scattering + emit * m.emission[channel]) * absorption;
            }
            data[p + 3] += weight;
            depth[idx] += ext;
          }
        const swap = shadow;
        shadow = next;
        next = swap;
      }
      return resolve(data, n, exposure, opacity);
    },
  });
}

/** March a plane and stitch segments using shared grid-edge IDs instead of
 * rounded world coordinates. A closed contour can feed Set Path or a fill. */
function contours(
  data: Float32Array,
  n: number,
  level: number,
  x: number,
  y: number,
  width: number,
  height: number
) {
  const pts = new Map<number, Point>(),
    links = new Map<number, number[]>();
  function link(a: number, b: number) {
    const p = links.get(a) ?? [],
      q = links.get(b) ?? [];
    p.push(b);
    q.push(a);
    links.set(a, p);
    links.set(b, q);
  }
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const k = i + n * j,
        edges: number[] = [];
      function cross(a: number, b: number) {
        if (data[a] > level === data[b] > level) return;
        const vertical = b - a === n,
          id = a * 2 + Number(vertical),
          t = (level - data[a]) / (data[b] - data[a]);
        if (!pts.has(id))
          pts.set(id, [
            x + width * (((a % n) + (vertical ? 0 : t)) / (n - 1) - 0.5),
            y + height * ((Math.floor(a / n) + (vertical ? t : 0)) / (n - 1) - 0.5),
          ]);
        edges.push(id);
      }
      cross(k, k + 1);
      cross(k + 1, k + n + 1);
      cross(k + n, k + n + 1);
      cross(k, k + n);
      if (edges.length === 2) link(edges[0], edges[1]);
      else if (edges.length === 4) {
        const high = (data[k] + data[k + 1] + data[k + n] + data[k + n + 1]) * 0.25 > level;
        if (high !== data[k] > level) edges.push(edges.shift()!);
        link(edges[0], edges[1]);
        link(edges[2], edges[3]);
      }
    }
  const seen = new Set<number>(),
    paths: Polyline[] = [];
  function trace(start: number) {
    if (seen.has(start)) return;
    const points: Point[] = [];
    let previous = -1,
      current = start;
    while (current >= 0 && !seen.has(current)) {
      points.push(pts.get(current)!);
      seen.add(current);
      const next = links.get(current)!.find((k) => k !== previous) ?? -1;
      previous = current;
      current = next;
    }
    paths.push({ points, closed: current === start });
  }
  for (const [id, ends] of links) if (ends.length === 1) trace(id);
  for (const id of links.keys()) trace(id);
  return geometry(paths);
}
export function sliceVolume(v: Volume, { n: node, x: val, color }: DynamicsContext): Signals {
  const n = v.size,
    axis = node.values.axis,
    grid = v.grid();
  const x = axis === 'YZ' ? v.y : v.x,
    y = axis === 'XY' ? v.y : v.z;
  const width = axis === 'YZ' ? v.height : v.width,
    height = axis === 'XY' ? v.height : v.depth;
  const [a, b, c] = axis === 'YZ' ? [n, n * n, 1] : axis === 'XZ' ? [1, n * n, n] : [1, n, n * n];
  const z = unit(val('slice') * 0.01) * (n - 1),
    k = Math.min(n - 2, Math.floor(z)),
    u = z - k;
  const plane = new Float32Array(n * n),
    tint = colorParts(color('color'));
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const at = a * i + b * j + c * k;
      plane[i + n * j] = mix(grid[at], grid[at + c], u);
    }
  const size = (n - 1) * 3 + 1;
  const image = rasterImage({
    x,
    y,
    width,
    height,
    cols: size,
    rows: size,
    pixels: () => {
      const pixels = new Uint8ClampedArray(size * size * 4);
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          const p = (i + size * j) * 4;
          for (let c = 0; c < 3; c++) pixels[p + c] = tint[c] * 255;
          pixels[p + 3] = bilinear(plane, n, n, i / 3, j / 3) * 255;
        }
      return pixels;
    },
  });
  return { image, geometry: contours(plane, n, val('threshold'), x, y, width, height) };
}
