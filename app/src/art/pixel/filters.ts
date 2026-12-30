import { dabs, pencilLine, layColor, rangeWeight } from './dabs';
import type { Point } from '@/model/types';
import { clamp } from '@/model/math';
import { dist, minus, plus } from '@/ink/curves';
import { channels, paintSpec, sampler, type RGB } from '../color';
import { projector, rect, extent } from '../geometry';
import type { Settings } from '../types';
import type { ArtTool } from '../catalog';
import { region, index, contrast, shiftMask, type Mask, type Plane } from './regions';
import { healHole, matchingPatch } from './repair';
export type Operation = {
  tool: ArtTool | 'clear';
  points: Point[];
  copies?: Point[][];
  /** Multi-contour node strokes have independent pressure ramps. */
  copyWidths?: number[][];
  minStep?: number;
  widths?: number[];
  ink: string;
  opacity: number;
  size: number;
  opt: Settings;
  alt: boolean;
  source?: Point;
  old?: Plane;
  pattern?: Plane;
  mask?: Mask;
};
const light = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const mod = (a: number, b: number) => ((a % b) + b) % b;
function over(d: Uint8ClampedArray, i: number, r: number, g: number, b: number, amount: number) {
  const a = amount + ((1 - amount) * d[i + 3]) / 255;
  if (a < 0.00001) return;
  const t = amount / a;
  d[i] += t * (r - d[i]);
  d[i + 1] += t * (g - d[i + 1]);
  d[i + 2] += t * (b - d[i + 2]);
  d[i + 3] = a * 255;
}
function mix(d: Uint8ClampedArray, i: number, r: number, g: number, b: number, a: number) {
  d[i] += a * (r - d[i]);
  d[i + 1] += a * (g - d[i + 1]);
  d[i + 2] += a * (b - d[i + 2]);
}
function avg(input: Plane, x: number, y: number, r: number): RGB {
  const { width: w, height: h, data: d } = input;
  let a = 0,
    b = 0,
    c = 0,
    n = 0;
  const step = r > 6 ? Math.round(r / 4) : 1;
  for (let j = -r; j <= r; j += step)
    for (let k = -r; k <= r; k += step) {
      const i = 4 * (clamp(j + y, 0, h - 1) * w + clamp(k + x, 0, w - 1));
      if (d[i + 3]) {
        n++;
        a += d[i];
        b += d[i + 1];
        c += d[i + 2];
      }
    }
  return n ? [a / n, b / n, c / n] : [0, 0, 0];
}
function stampColor(o: Operation) {
  const color = sampler(
    paintSpec(o.opt.pattern, [0, 0], [Math.max(6, o.size * 0.6), 0], o.ink, o.opt.secondary)
  );
  const tile = o.pattern;
  return (x: number, y: number) => {
    if (!tile) return color(x, y);
    const i = 4 * (mod(y, tile.height) * tile.width + mod(x, tile.width));
    return [tile.data[i], tile.data[i + 1], tile.data[i + 2]] as RGB;
  };
}
function patternOpacity(o: Operation, x: number, y: number) {
  const tile = o.pattern;
  return tile ? tile.data[4 * (mod(y, tile.height) * tile.width + mod(x, tile.width)) + 3] / 255 : 1;
}
/** Paint the destination once for each affected pixel. Method-specific masks
 * never bypass a pre-existing selection. Source sampling uses the frozen image. */
export function applyEffect(image: Plane, o: Operation): Mask | undefined {
  const { width: w, height: h, data: d } = image,
    { tool: t, points: pts, ink, mask, opt, size, opacity } = o;
  const a = pts[0],
    b = pts.at(-1)!,
    color = channels(ink),
    [cr, cg, cb] = color,
    pattern = stampColor(o),
    n = w * h;
  const [dx, dy] = minus(b, a).map(Math.round);
  if (t === 'clear') {
    for (let i = 0; i < n; i++) if (!mask || mask[i]) d[4 * i + 3] *= 1 - (mask ? mask[i] / 255 : 1);
    return mask;
  }
  if (t === 'bucket' || t === 'magicErase' || t === 'gradient') {
    const flood = t === 'gradient' ? undefined : region(image, [a], opt.tolerance, opt.contiguous);
    const gradient = sampler(
      paintSpec(opt.gradient, a, dist(a, b) < 1 ? plus(a, [w * 0.5, 0]) : b, ink, opt.secondary)
    );
    for (let j = 0; j < n; j++) {
      if ((mask && !mask[j]) || (flood && !flood[j])) continue;
      const x = j % w,
        y = (j / w) | 0,
        k = opacity * (mask ? mask[j] / 255 : 1),
        i = 4 * j;
      if (t === 'magicErase') d[i + 3] *= 1 - k;
      else {
        const v =
          t === 'gradient' || opt.fill === 'Gradient'
            ? gradient(x + 0.5, y + 0.5)
            : opt.fill === 'Pattern'
              ? pattern(x, y)
              : color;
        layColor(
          d,
          i,
          v[0],
          v[1],
          v[2],
          t === 'bucket' && opt.fill === 'Pattern' ? k * patternOpacity(o, x, y) : k,
          opt
        );
      }
    }
    return mask;
  }
  if (t === 'crop') {
    const [x, y, r, s] = rect(a, b);
    if (r < 1 || s < 1) return mask;
    for (let j = 0; j < n; j++)
      if (
        (j % w) + 0.5 < x ||
        (j % w) + 0.5 >= x + r ||
        ((j / w) | 0) + 0.5 < y ||
        ((j / w) | 0) + 0.5 >= y + s
      )
        d[4 * j + 3] = 0;
    return;
  }
  const u = d.slice(),
    base = { ...image, width: w, height: h, data: u };
  if (t === 'cropPlane') {
    const [x, y, r, s] = extent(pts),
      map = projector(pts);
    d.fill(0);
    for (let yy = Math.max(0, Math.floor(y)); yy < Math.min(h, y + s); yy++)
      for (let xx = Math.max(0, Math.floor(x)); xx < Math.min(w, x + r); xx++) {
        const q = map((xx - x + 0.5) / r, (yy - y + 0.5) / s);
        const j = index(base, q) * 4;
        const i = (yy * w + xx) * 4;
        for (let c = 0; c < 4; c++) d[i + c] = u[j + c];
      }
    return;
  }
  if ((t === 'select' || t === 'aware') && mask) {
    if (!o.alt) {
      if (t === 'aware') healHole(image, mask);
      else for (let j = 0; j < n; j++) if (mask[j]) d[4 * j + 3] *= 1 - mask[j] / 255;
    }
    for (let j = 0; j < n; j++)
      if (mask[j]) {
        const x = (j % w) + dx,
          k = j + dy * w + dx;
        if (x < 0 || x >= w || k < 0 || k >= n) continue;
        over(d, 4 * k, u[j * 4], u[j * 4 + 1], u[j * 4 + 2], ((mask[j] / 255) * u[j * 4 + 3]) / 255);
      }
    return shiftMask(mask, w, dx, dy);
  }
  if (t === 'patch' && mask) {
    const shifts = [0, 0, 0];
    let sum = 0;
    for (let j = 0; j < n; j++)
      if (mask[j]) {
        const p = j + dy * w + dx;
        if (p < 0 || p >= n || (j % w) + dx < 0 || (j % w) + dx >= w) continue;
        if (!mask[j - 1] || !mask[j + 1] || !mask[j + w] || !mask[j - w]) {
          for (let c = 0; c < 3; c++) shifts[c] += u[j * 4 + c] - u[p * 4 + c];
          sum++;
        }
      }
    for (let j = 0; j < n; j++)
      if (mask[j]) {
        const x = j % w,
          y = (j / w) | 0,
          v = index(base, [x + dx, y + dy]) * 4,
          p = opt.patch === 'Pattern' ? pattern(x, y) : [u[v], u[v + 1], u[v + 2]];
        const smooth = !mask[j - 1] || !mask[j + 1] || !mask[j + w] || !mask[j - w];
        for (let c = 0; c < 3; c++)
          d[j * 4 + c] +=
            (((p[c] - d[4 * j + c] + (opt.patch === 'Pattern' ? 0 : (shifts[c] * 0.75) / (sum || 1))) *
              mask[j]) /
              255) *
            opacity *
            (smooth ? 0.55 : 1) *
            (opt.patch === 'Pattern' ? patternOpacity(o, x, y) : 1);
      }
    return mask;
  }
  const tracks = [pts, ...(o.copies || [])];
  if (t === 'pxPencil' && size <= 1) {
    const visited = new Uint8Array(n);
    for (const track of tracks)
      pencilLine(track, w, h, (x, y) => {
        const j = y * w + x;
        if (visited[j] || (mask && !mask[j])) return;
        visited[j] = 1;
        layColor(d, j * 4, cr, cg, cb, opacity * (mask ? mask[j] / 255 : 1), opt);
      });
    return mask;
  }
  const start = 4 * index(base, a),
    baseRadius = Math.max(0.5, size / 2),
    hard = t === 'pxPencil' ? 1 : opt.hard / 100,
    strength = opt.flow / 100;
  const offset = o.source ? minus(o.source, a) : [0, 0],
    dab = t === 'artHistory',
    moving = t === 'smudge' || t === 'mixer',
    step = Math.max(
      0.5,
      o.minStep ?? 0,
      baseRadius * (t === 'pxPencil' ? 0.22 : dab ? opt.dabGap * 0.028125 : opt.dabGap * 0.02)
    ),
    theta = (opt.tilt * Math.PI) / 180,
    cs = Math.cos(theta),
    sn = Math.sin(theta),
    chisel = opt.nib === 'Chisel' && t !== 'pxPencil',
    square = opt.nib === 'Square' && t !== 'pxPencil',
    diamond = opt.nib === 'Diamond' && t !== 'pxPencil',
    oval = opt.nib === 'Oval' && t !== 'pxPencil',
    cross = opt.nib === 'Cross' && t !== 'pxPencil',
    triangle = opt.nib === 'Triangle' && t !== 'pxPencil';
  let carried: RGB = [cr, cg, cb];
  const coverage = new Uint8Array(n);
  const delayed = t === 'spot' && (baseRadius > Math.min(w, h) / 4 || pts.length > 3);
  for (const [run, track] of tracks.entries())
    dabs(
      t === 'patch' ? [a] : track,
      o.copyWidths?.[run - 1] ?? o.widths,
      step,
      (p, prev, pressure) => {
        const radius = Math.max(0.5, baseRadius * pressure);
        const x0 = Math.floor(p[0]),
          y0 = Math.floor(p[1]),
          k = index(base, p) * 4,
          ring = Math.max(2, Math.round(radius * 0.7));
        if (x0 < -radius || x0 > w + radius || y0 < -radius || y0 > h + radius) return;
        if (t === 'mixer')
          for (let i = 0; i < 3; i++)
            carried[i] = carried[i] * 0.68 + u[k + i] * 0.32 * strength + color[i] * 0.32 * (1 - strength);
        const auto = t === 'spot' && !delayed ? matchingPatch(base, x0, y0, radius) : undefined;
        const ox = auto?.dx ?? (t === 'patch' ? dx : Math.round(offset[0])),
          oy = auto?.dy ?? (t === 'patch' ? dy : Math.round(offset[1]));
        const repair = t === 'spot' || t === 'healing' || (t === 'patch' && opt.patch !== 'Pattern');
        const delta = [0, 0, 0];
        if (repair && !delayed) {
          for (let j = 0; j < 18; j++) {
            const x = x0 + Math.cos((j * Math.PI) / 9) * radius * 1.15,
              y = y0 + Math.sin((j * Math.PI) / 9) * radius * 1.15;
            const u0 = 4 * index(base, [x, y]),
              u1 = 4 * index(base, [x + ox, y + oy]);
            for (let c = 0; c < 3; c++) delta[c] += (u[u0 + c] - u[u1 + c]) / 18;
          }
        }
        const sx = Math.round((prev[0] - p[0]) * 2.7),
          sy = Math.round((prev[1] - p[1]) * 2.7);
        const strokeAngle = Math.sin(x0 * 3 + y0) * 1.3,
          co = Math.cos(strokeAngle),
          si = Math.sin(strokeAngle),
          reachX = oval ? radius * 1.7 : radius;
        const crossQ = (x: number, y: number) => {
            const ax = Math.abs(x) / radius,
              ay = Math.abs(y) / radius;
            return Math.min(Math.max(ay, (ax / 0.36) * 0.85), Math.max(ax, (ay / 0.36) * 0.85));
          },
          triQ = (x: number, y: number) => {
            const tn = y / radius,
              xn = Math.abs(x) / radius,
              hw = Math.max(0.03, 0.88 * clamp((tn + 1) / 1.8, 0, 1));
            return Math.max((xn / hw) * 0.92, (tn - 0.55) / 0.45, -tn * 0.92);
          };
        for (let y = Math.max(0, y0 - Math.ceil(radius)); y <= Math.min(h - 1, y0 + radius); y++)
          for (let x = Math.max(0, x0 - Math.ceil(reachX)); x <= Math.min(w - 1, x0 + reachX); x++) {
            const j = y * w + x;
            if (mask && !mask[j]) continue;
            const vx = x - x0,
              vy = y - y0;
            const r = dab
              ? Math.hypot(vx * co + vy * si, (vy * co - vx * si) * 2.5)
              : chisel
                ? Math.hypot(vx * cs + vy * sn, (vy * cs - vx * sn) * 3.2)
                : square
                  ? Math.max(Math.abs(vx), Math.abs(vy))
                  : oval
                    ? Math.hypot(vx * 0.62, vy)
                    : diamond
                      ? Math.abs(vx) + Math.abs(vy)
                      : cross
                        ? crossQ(vx, vy) * radius
                        : triangle
                          ? triQ(vx, vy) * radius
                          : Math.sqrt(vx * vx + vy * vy);
            if (r > radius) continue;
            const fall = r <= radius * hard ? 1 : (radius - r) / (radius * (1 - hard) || 1);
            if (!moving && !dab && coverage[j] >= fall * 255 - 0.5) continue;
            const i = j * 4;
            if (!moving && !dab) {
              for (let c = 0; c < 4; c++) d[i + c] = u[i + c];
              coverage[j] = Math.round(fall * 255);
            }
            const alpha = opacity * fall * (mask ? mask[j] / 255 : 1),
              eff = alpha * strength;
            if (delayed) continue;
            const v = 4 * (clamp(y + oy, 0, h - 1) * w + clamp(x + ox, 0, w - 1));
            if (t === 'pxBrush' || t === 'pxPencil') layColor(d, i, cr, cg, cb, alpha, opt);
            else if (t === 'eraser' || t === 'bgErase') {
              if (t === 'eraser' || contrast(u, i, start) <= opt.tolerance) d[i + 3] *= 1 - alpha;
            } else if (t === 'replaceColor') {
              if (contrast(u, i, start) <= opt.tolerance) {
                const lum = light(u[i], u[i + 1], u[i + 2]) - light(cr, cg, cb);
                mix(d, i, cr + lum, cg + lum, cb + lum, alpha);
              }
            } else if (t === 'clone') over(d, i, u[v], u[v + 1], u[v + 2], (alpha * u[v + 3]) / 255);
            else if (t === 'pattern' || (t === 'patch' && opt.patch === 'Pattern')) {
              const [r, g, b] = pattern(x, y);
              if (t === 'pattern') layColor(d, i, r, g, b, alpha * patternOpacity(o, x, y), opt);
              else over(d, i, r, g, b, alpha * patternOpacity(o, x, y));
            } else if (repair) {
              mix(d, i, u[v] + delta[0], u[v + 1] + delta[1], u[v + 2] + delta[2], alpha);
              if (!u[i + 3]) d[i + 3] = alpha * u[v + 3];
            } else if (t === 'redEye') {
              const mean = (u[i + 1] + u[i + 2]) / 2;
              if (u[i] > mean * 1.18 + 12) mix(d, i, mean * 0.78, u[i + 1] * 0.87, u[i + 2] * 0.87, alpha);
            } else if (t === 'mixer') over(d, i, ...carried, alpha * 0.55);
            else if (t === 'smudge') {
              const j = (clamp(y + sy, 0, h - 1) * w + clamp(x + sx, 0, w - 1)) * 4;
              for (let c = 0; c < 4; c++) d[i + c] += (u[j + c] - d[i + c]) * eff;
            } else if (t === 'sharpen' || t === 'blurBrush') {
              const blurred = avg(
                base,
                x,
                y,
                opt.blurSize || Math.min(12, Math.max(1, Math.round(ring * 0.4)))
              );
              mix(d, i, ...blurred, eff * (t === 'sharpen' ? -2.1 : 1));
            } else if (t === 'dodge' || t === 'burn') {
              const m = t === 'dodge' ? 255 : 0;
              mix(d, i, m, m, m, eff * 0.64 * rangeWeight(opt.tone, light(u[i], u[i + 1], u[i + 2])));
            } else if (t === 'sponge') {
              const m = light(u[i], u[i + 1], u[i + 2]);
              mix(d, i, m, m, m, (o.alt ? -1 : 1) * eff * rangeWeight(opt.tone, m));
            } else if (o.old && (t === 'history' || dab)) {
              const h = dab ? k : i;
              for (let c = 0; c < 4; c++) d[i + c] += (o.old.data[h + c] - d[i + c]) * alpha;
            }
          }
      },
      o.minStep
    );
  if (delayed) {
    healHole(image, coverage);
    for (let j = 0; j < n; j++)
      if (coverage[j])
        for (let k = 0; k < 4; k++) {
          const i = 4 * j + k;
          d[i] = u[i] + (((d[i] - u[i]) * opacity * coverage[j]) / 255) * (mask ? mask[j] / 255 : 1);
        }
  }
  return mask;
}
