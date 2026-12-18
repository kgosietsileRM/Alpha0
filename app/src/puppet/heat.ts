import { makeCanvas } from '@/app/dom';
import type { SkinMesh } from '@/flat/rig';
import { clamp } from '@/model/math';
import type { Point, Scene } from '@/model/types';
import type { Surface } from './types';
import { coverage } from './coverage';

/** One raster buffer, barycentric colour only. Never upsample weights in data. */
export function paintHeat(
  ctx: CanvasRenderingContext2D,
  sc: Scene,
  mesh: SkinMesh,
  which: number,
  screen: (p: Point) => Point,
  s?: Surface
) {
  const scale = Math.min(ctx.canvas.width / sc.w, 960 / sc.w, 820 / sc.h),
    w = Math.ceil(sc.w * scale),
    h = Math.ceil(sc.h * scale);
  const buffer = makeCanvas(w, h),
    c = buffer.getContext('2d')!,
    data = c.createImageData(w, h),
    pixels = data.data;
  const mask = s?.mask && coverage(s.box, s.mask);
  const points = mesh.vertices.map((p) => {
    const [x, y] = screen(p);
    return [x * scale, y * scale];
  });
  for (let i = 0; i < mesh.faces.length; i += 3) {
    const a = mesh.faces[i],
      b = mesh.faces[i + 1],
      d = mesh.faces[i + 2];
    const [x, y] = points[a],
      [x1, y1] = points[b],
      [x2, y2] = points[d];
    const det = (x1 - x) * (y2 - y) - (y1 - y) * (x2 - x);
    if (Math.abs(det) < 1e-8) continue;
    const lo = Math.max(0, Math.floor(Math.min(x, x1, x2))),
      hi = Math.min(w, Math.ceil(Math.max(x, x1, x2))),
      bottom = Math.min(h, Math.ceil(Math.max(y, y1, y2)));
    for (let r = Math.max(0, Math.floor(Math.min(y, y1, y2))); r < bottom; r++)
      for (let col = lo; col < hi; col++) {
        const u = ((col + 0.5 - x) * (y2 - y) - (r + 0.5 - y) * (x2 - x)) / det,
          v = ((x1 - x) * (r + 0.5 - y) - (y1 - y) * (col + 0.5 - x)) / det,
          z = 1 - u - v;
        if (u < 0 || v < 0 || z < 0) continue;
        if (
          mask &&
          !mask.group([
            mesh.rest[a][0] * z + mesh.rest[b][0] * u + mesh.rest[d][0] * v,
            mesh.rest[a][1] * z + mesh.rest[b][1] * u + mesh.rest[d][1] * v,
          ])
        )
          continue;
        const t = clamp(
          (mesh.weights[a][which] ?? 0) * z +
            (mesh.weights[b][which] ?? 0) * u +
            (mesh.weights[d][which] ?? 0) * v,
          0,
          1
        );
        const j = (r * w + col) * 4;
        pixels[j] = 32 + t * 340;
        pixels[j + 1] = 120 + 145 * Math.sin(Math.PI * t) - 40 * t;
        pixels[j + 2] = 255 - 225 * t;
        pixels[j + 3] = 88 + 50 * t;
      }
  }
  c.putImageData(data, 0, 0);
  ctx.drawImage(buffer, 0, 0, w / scale, h / scale);
}
