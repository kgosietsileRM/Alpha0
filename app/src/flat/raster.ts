import { paintTile } from '@/art/pixel/tile';
import { makeCanvas } from '@/app/dom';
import type { Drawing, Stroke } from '@/model/types';
import type { Ctx } from '@/engine/types';
import { strokeBounds } from './draw';

/** Keep an editable journal in the project, rasterize at document pixel density,
 * then transform the finished paint. Erasing cannot punch through another layer.
 * Avoid allocating full stage bitmaps per cel in long drawings. */
const stamps = new WeakMap<
  Drawing,
  { stamp: HTMLCanvasElement; version: number; last: number; x: number; y: number; k: number }
>();
export function paintPixels(ctx: Ctx, d: Drawing, stroke: (c: Ctx, s: Stroke) => void) {
  const version = d.strokes.length,
    last = d.strokes[version - 1]?.pts.length;
  if (!version && d.pixels) {
    const m = ctx.getTransform();
    ctx.save();
    ctx.imageSmoothingEnabled = Math.hypot(m.a, m.b) < 1.001;
    paintTile(ctx, d.pixels);
    ctx.restore();
    return;
  }
  if (!last && !d.pixels) return;
  let raster = stamps.get(d);
  if (!raster || raster.version !== version || raster.last !== last) {
    const area = strokeBounds(d);
    if (!area) return;
    const x = Math.floor(area[0]),
      y = Math.floor(area[1]),
      w = Math.ceil(area[0] + area[2]) - x,
      h = Math.ceil(area[1] + area[3]) - y;
    const k = Math.min(1, 4096 / Math.max(w, h), Math.sqrt(6000000 / (w * h)));
    const stamp = raster?.stamp || makeCanvas(1, 1);
    stamp.width = Math.max(1, Math.ceil(w * k));
    stamp.height = Math.max(1, Math.ceil(h * k));
    const c = stamp.getContext('2d')!;
    c.scale(k, k);
    c.translate(-x, -y);
    if (d.pixels) paintTile(c, d.pixels);
    for (const line of d.strokes) stroke(c, line);
    raster = { stamp, version, last, x, y, k };
    stamps.set(d, raster);
  }
  const { x, y, k, stamp } = raster,
    m = ctx.getTransform();
  ctx.save();
  ctx.imageSmoothingEnabled = Math.hypot(m.a, m.b) < 1.001;
  ctx.drawImage(stamp, x, y, stamp.width / k, stamp.height / k);
  ctx.restore();
}
