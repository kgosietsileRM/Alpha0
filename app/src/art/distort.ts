import type { Point } from '@/model/types';
import type { Path } from '@/ink/types';
import type { ArtTool } from './catalog';
import { clamp } from '@/model/math';
import { flatten, dist, lerp, minus, plus, rotate, scale, line, simplify } from '@/ink/curves';
/** Densify straight edges before applying a local distortion. Operate in screen
 * coordinates so different layer scales share the same brush footprint. */
export function distort(
  path: Path,
  t: ArtTool,
  points: Point[],
  radius: number,
  amount: number,
  alt: boolean,
  pressure?: number[]
) {
  const pts = flatten(path, 0.6);
  if (path.closed) pts.push(pts[0]);
  const out: Point[] = [];
  for (let j = 1; j < pts.length; j++) {
    const a = pts[j - 1],
      b = pts[j],
      n = clamp(Math.ceil(dist(a, b) / Math.max(1, radius / (t === 'wrinkle' ? 25 : 12))), 1, 450);
    for (let i = 0; i < n && out.length < 18000; i++) out.push(lerp(a, b, i / n));
  }
  if (!path.closed) out.push(pts.at(-1)!);
  if (out.length < 3) return path;
  let changed = false;
  const d = alt ? -1 : 1;
  for (const [i, q] of points.entries()) {
    const force = pressure?.[i] ?? 1;
    const prev = points[i - 1] || q,
      delta = minus(q, prev);
    for (let j = 0; j < out.length; j++) {
      const p = out[j],
        distance = dist(p, q);
      if (distance > radius) continue;
      const u = distance / radius,
        k = (1 - u * u) ** 2 * amount * force,
        z = minus(p, q);
      let pt: Point;
      switch (t) {
        case 'warp':
          pt = plus(p, scale(delta, k * 1.8 * d));
          break;
        case 'twirl':
          pt = plus(q, rotate(z, k * 0.85 * d));
          break;
        case 'pucker':
        case 'bloat':
          pt = plus(q, scale(z, 1 + k * 0.52 * d * (t === 'pucker' ? -1 : 1)));
          break;
        default: {
          const freq =
            t === 'wrinkle'
              ? Math.sin(j * 27.5 + i * 0.1) * Math.sin(j * 12.13)
              : t === 'crystal'
                ? j % 3 === 0
                  ? 1
                  : 0
                : Math.abs(Math.sin(j * 0.48));
          const a = out[j - 1] || out.at(-1)!,
            b = out[j + 1] || out[0],
            angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
          pt = plus(p, rotate([0, -k * d * radius * freq * (t === 'wrinkle' ? 0.11 : 0.24)], angle));
        }
      }
      if (dist(p, pt) > 0.001) {
        changed = true;
        out[j] = pt;
      }
    }
  }
  if (!changed) return path;
  const clean = simplify(out, 0.18);
  return clean.length >= (path.closed ? 3 : 2) ? line(clean, path.closed) : path;
}
