import { makeCanvas } from '@/app/dom';
import type { Ctx } from '@/engine/types';
import type { Path } from '@/ink/types';
import { dist, bounds } from '@/ink/curves';
import { sampler } from './color';
import type { Pigment } from './types';

const cache = new WeakMap<Pigment, { field: HTMLCanvasElement; key: string }>();
/** The vector silhouette supplies the clip, even for CPU-generated color fields. */
export function paintField(c: Ctx, p: Pigment, paths: Path[], rule: CanvasFillRule = 'evenodd') {
  const d = Math.max(0.001, dist(p.a, p.b));
  if (
    !p.nodes?.length &&
    (p.type === 'Linear' || p.type === 'Radial' || (p.type === 'Angular' && c.createConicGradient))
  ) {
    const gradient =
      p.type === 'Radial'
        ? c.createRadialGradient(...p.a, 0, ...p.a, d)
        : p.type === 'Angular'
          ? c.createConicGradient(Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]), ...p.a)
          : c.createLinearGradient(...p.a, ...p.b);
    gradient.addColorStop(0, p.first);
    gradient.addColorStop(1, p.last);
    c.fillStyle = gradient;
    c.fill(rule);
    return;
  }
  const [x, y, w, h] = bounds(paths);
  if (w <= 0 || h <= 0) return;
  const pattern = ['Dots', 'Stripes', 'Checks'].includes(p.type),
    s = Math.min(pattern ? 1.5 : 0.65, 1800 / Math.max(w, h), Math.sqrt(1.5e6 / (w * h)));
  const key = [x, y, w, h].join(':');
  let tile = cache.get(p);
  if (!tile || tile.key !== key) {
    const field = makeCanvas(Math.ceil(w * s), Math.ceil(h * s)),
      ctx = field.getContext('2d')!,
      img = ctx.createImageData(field.width, field.height),
      color = sampler(p);
    for (let j = 0, k = 0; j < field.height; j++)
      for (let i = 0; i < field.width; i++, k += 4) {
        const v = color(x + ((i + 0.5) * w) / field.width, y + ((j + 0.5) * h) / field.height);
        img.data[k] = v[0];
        img.data[k + 1] = v[1];
        img.data[k + 2] = v[2];
        img.data[k + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    tile = { field, key };
    cache.set(p, tile);
  }
  c.save();
  c.clip(rule);
  c.drawImage(tile.field, x, y, w, h);
  c.restore();
}
export function variableWidth(stops: { t: number; scale: number }[], t: number) {
  let a = { t: 0, scale: 1 },
    b = { t: 1, scale: 1 };
  for (const s of stops) {
    if (s.t <= t && s.t >= a.t) a = s;
    if (s.t >= t && s.t <= b.t) b = s;
  }
  return a.scale + (b.scale - a.scale) * (b.t > a.t ? (t - a.t) / (b.t - a.t) : 0);
}
