import { makeCanvas } from '@/app/dom';
import { clamp } from '@/model/math';
import type { Raster } from '@/nodes/fields';
import { bilinear, flowGrid } from '@/nodes/flowSolver';
import type { Point } from '@/model/types';
import { pointBounds } from '@/nodes/contours';
import type { ClothSurface, ImageWarp } from '@/nodes/types';

const surfaces = new WeakMap<Raster, HTMLCanvasElement>();
/** Used by the node swatch, compositor and image socket export. */
export function surface(r: Raster) {
  const hit = surfaces.get(r);
  if (hit) return hit;
  const image = makeCanvas(r.cols, r.rows),
    ctx = image.getContext('2d')!;
  const data = ctx.createImageData(r.cols, r.rows);
  data.data.set(r.pixels());
  ctx.putImageData(data, 0, 0);
  surfaces.set(r, image);
  return image;
}

/** Warp in the domain's local coordinates. The group, camera and output scale
 * are folded into the same matrix, so the effect sticks to the image on export. */
export function displace(frame: HTMLCanvasElement, warp: ImageWarp, matrix: DOMMatrix) {
  if ('cloth' in warp) return bendArtwork(frame, warp.cloth, warp.uv, matrix);
  const { fluid, amount } = warp;
  if (!amount) return;
  const { width, height, cols, rows } = fluid.recipe,
    w = frame.width,
    h = frame.height;
  const inv = matrix.inverse();
  if (!Number.isFinite(inv.a)) return;
  const rx = (Math.abs(matrix.a) * width + Math.abs(matrix.c) * height) / 2;
  const ry = (Math.abs(matrix.b) * width + Math.abs(matrix.d) * height) / 2;
  const left = Math.max(0, Math.floor(matrix.e - rx)),
    top = Math.max(0, Math.floor(matrix.f - ry));
  const right = Math.min(w, Math.ceil(matrix.e + rx)),
    bottom = Math.min(h, Math.ceil(matrix.f + ry));
  if (right <= left || bottom <= top) return;
  // Read only the affected rectangle, padded by the largest displacement.
  const { u, v } = flowGrid(fluid);
  let dxMax = 0,
    dyMax = 0;
  for (let k = 0; k < u.length; k++) {
    dxMax = Math.max(dxMax, Math.abs(matrix.a * u[k] + matrix.c * v[k]));
    dyMax = Math.max(dyMax, Math.abs(matrix.b * u[k] + matrix.d * v[k]));
  }
  if (!dxMax && !dyMax) return;
  const padX = Math.ceil(dxMax * Math.abs(amount)),
    padY = Math.ceil(dyMax * Math.abs(amount));
  const x0 = Math.max(0, left - padX),
    y0 = Math.max(0, top - padY);
  const sw = Math.min(w, right + padX) - x0,
    sh = Math.min(h, bottom + padY) - y0;
  const ctx = frame.getContext('2d')!,
    source = ctx.getImageData(x0, y0, sw, sh).data;
  const out = ctx.createImageData(right - left, bottom - top),
    data = out.data;
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const a = (inv.a * (x + 0.5) + inv.c * (y + 0.5) + inv.e) / width + 0.5,
        b = (inv.b * (x + 0.5) + inv.d * (y + 0.5) + inv.f) / height + 0.5;
      let dx = 0,
        dy = 0;
      if (a > 0 && a < 1 && b > 0 && b < 1) {
        dx = bilinear(u, cols, rows, a * cols - 0.5, b * rows - 0.5) * amount;
        dy = bilinear(v, cols, rows, a * cols - 0.5, b * rows - 0.5) * amount;
      }
      const px = clamp(x - x0 - matrix.a * dx - matrix.c * dy, 0, sw - 1),
        py = clamp(y - y0 - matrix.b * dx - matrix.d * dy, 0, sh - 1);
      const to = ((y - top) * (right - left) + x - left) * 4;
      sample(source, sw, sh, px, py, data, to);
    }
  ctx.putImageData(out, left, top);
}

// Interpolate premultiplied samples. Otherwise the transparent edge of a
// cut-out or a letter acquires a dark halo as it moves by a fraction of a pixel.
function sample(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
  dst: Uint8ClampedArray,
  to: number
) {
  const u = x | 0,
    v = y | 0,
    fx = x - u,
    fy = y - v;
  const a = 4 * (u + v * w),
    b = u + 1 === w ? a : a + 4,
    c = v + 1 === h ? a : a + w * 4,
    d = b + (c - a);
  const wa = (1 - fx) * (1 - fy) * src[a + 3],
    wb = fx * (1 - fy) * src[b + 3],
    wc = (1 - fx) * fy * src[c + 3],
    wd = fx * fy * src[d + 3];
  const alpha = wa + wb + wc + wd;
  if (alpha < 0.5) return;
  dst[to + 3] = alpha;
  for (let i = 0; i < 3; i++)
    dst[to + i] = (wa * src[a + i] + wb * src[b + i] + wc * src[c + i] + wd * src[d + i]) / alpha;
}

/** Inverse-map pixel centers with barycentric coordinates. Canvas triangle
 * clips leave faint seams between adjacent translucent faces; here each pixel
 * is sampled once from the source (including its alpha), never blended twice.
 * Limit readback and allocation to the source and target rectangles. */
export function bendArtwork(
  frame: HTMLCanvasElement,
  mesh: Pick<ClothSurface, 'vertices' | 'faces'>,
  uv: Point[],
  matrix: DOMMatrix
) {
  const { width: w, height: h } = frame,
    ctx = frame.getContext('2d')!;
  const project = ([x, y]: Point): Point => [
    matrix.a * x + matrix.c * y + matrix.e,
    matrix.b * x + matrix.d * y + matrix.f,
  ];
  const src = uv.map(project),
    dst = mesh.vertices.map(project);
  const area = (points: Point[], padding: number) => {
    const [l, t, r, b] = pointBounds(points);
    const x = Math.max(0, Math.floor(l) - padding),
      y = Math.max(0, Math.floor(t) - padding);
    return {
      x,
      y,
      w: Math.min(w, Math.ceil(l + r) + padding) - x,
      h: Math.min(h, Math.ceil(t + b) + padding) - y,
    };
  };
  const a = area(src, 1),
    b = area(dst, 0);
  if (!(a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0)) {
    ctx.clearRect(0, 0, w, h);
    return;
  }
  const texture = ctx.getImageData(a.x, a.y, a.w, a.h).data;
  const output = ctx.createImageData(b.w, b.h);
  const ids = mesh.faces;
  for (let i = 0; i < ids.length; i += 3) {
    const j = ids[i],
      k = ids[i + 1],
      m = ids[i + 2];
    const [x0, y0] = dst[j],
      [x1, y1] = dst[k],
      [x2, y2] = dst[m];
    const dx1 = x1 - x0,
      dy1 = y1 - y0,
      dx2 = x2 - x0,
      dy2 = y2 - y0;
    const d = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(d) < 1e-9) continue;
    const left = Math.max(b.x, Math.floor(Math.min(x0, x1, x2))),
      right = Math.min(b.x + b.w, Math.ceil(Math.max(x0, x1, x2)));
    const top = Math.max(b.y, Math.floor(Math.min(y0, y1, y2))),
      bottom = Math.min(b.y + b.h, Math.ceil(Math.max(y0, y1, y2)));
    const [sx, sy] = src[j],
      ux = src[k][0] - sx,
      uy = src[k][1] - sy,
      vx = src[m][0] - sx,
      vy = src[m][1] - sy;
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        const px = x + 0.5 - x0,
          py = y + 0.5 - y0;
        const u = (px * dy2 - py * dx2) / d,
          v = (py * dx1 - px * dy1) / d;
        if (u < -1e-7 || v < -1e-7 || u + v > 1.0000001) continue;
        const tx = sx + u * ux + v * vx - a.x,
          ty = sy + u * uy + v * vy - a.y;
        if (tx < 0 || ty < 0 || tx >= a.w || ty >= a.h) continue;
        sample(
          texture,
          a.w,
          a.h,
          clamp(tx - 0.5, 0, a.w - 1),
          clamp(ty - 0.5, 0, a.h - 1),
          output.data,
          ((y - b.y) * b.w + x - b.x) * 4
        );
      }
  }
  ctx.clearRect(0, 0, w, h);
  ctx.putImageData(output, b.x, b.y);
}
