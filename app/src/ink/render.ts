import { paintField, variableWidth } from '@/art/paint';
import { isFigure, type Tip } from './tools';
import type { Ctx } from '@/engine/types';
import { last, rgb, seedRand } from '@/model/math';
import type { Point, Stroke } from '@/model/types';
import type { Form, Path } from './types';
import { dist, edge, flatten, minus, plus, scale, segments, unit } from './curves';
import { pathsFor } from './figures';

/** Trace, but don't fill: several subpaths can define one silhouette with holes. */
export function trace(c: CanvasPath, path: Path) {
  const a = path.knots;
  if (!a.length) return;
  c.moveTo(...a[0].p);
  for (let j = 0; j < segments(path); j++) {
    const [p, q] = edge(path, j);
    if (p.o || q.i) c.bezierCurveTo(...(p.o ? plus(p.p, p.o) : p.p), ...(q.i ? plus(q.p, q.i) : q.p), ...q.p);
    else c.lineTo(...q.p);
  }
  if (path.closed) c.closePath();
}
/** Hit the fill (including real holes) or the stroke, not the transparent
 * rectangle enclosing it. Using a separate Path2D leaves the canvas intact. */
export function hitInk(c: Ctx, s: Stroke, p: Point, radius: number) {
  const a = s.art!;
  if (a.live?.type === 'flare') return true;
  const fill = new Path2D(),
    line = new Path2D();
  for (const path of pathsFor(a)) {
    if (a.fill && path.closed) trace(fill, path);
    if (s.w) {
      if (path.knots.length === 1) {
        if (dist(p, path.knots[0].p) <= (s.w / 2) * (a.widths?.[0]?.scale ?? 1) + radius) return true;
      } else if (a.widths?.length || (a.profile && a.profile !== 'Round')) {
        const hull = new Path2D();
        for (const ring of brushOutline(path, s.w, a.profile ?? 'Round', a.widths)) {
          hull.moveTo(...ring[0]);
          for (let i = 1; i < ring.length; i++) hull.lineTo(...ring[i]);
          hull.closePath();
        }
        c.save();
        c.resetTransform();
        c.lineWidth = Math.max(0.01, 2 * radius);
        c.lineJoin = 'round';
        const hit = c.isPointInPath(hull, ...p) || c.isPointInStroke(hull, ...p);
        c.restore();
        if (hit) return true;
      } else trace(line, path);
    }
  }
  c.save();
  c.resetTransform();
  c.lineCap = c.lineJoin = 'round';
  c.lineWidth = s.w + 2 * radius;
  const hit =
    (!!a.fill && c.isPointInPath(fill, ...p, 'evenodd')) || (!!s.w && c.isPointInStroke(line, ...p));
  c.restore();
  return hit;
}
/** Construct an ink outline from the centerline. Area varies with arclength
 * (taper), nib orientation (chisel) or bristle offset, not event frequency. */
export function brushOutline(path: Path, width: number, tip: Tip, widths?: { t: number; scale: number }[]) {
  let vertices = flatten(path, Math.max(0.15, width / 96));
  if (vertices.length < 2) return [];
  if (path.closed) vertices.push(vertices[0]);
  // Keep the *whole* contour within the detail budget: truncating the
  // last few curves would cut off a long stroke or open a closed loop.
  const limit = 24000;
  if (vertices.length > limit + 1) {
    const step = (vertices.length - 1) / limit;
    vertices = Array.from({ length: limit + 1 }, (_, i) => vertices[Math.round(i * step)]);
  }
  const pts: Point[] = [vertices[0]];
  const gap = widths?.length ? 2 : Math.max(4, width / 2);
  const counts = vertices
    .slice(1)
    .map((v, i) => Math.min(150, Math.max(1, Math.ceil(dist(v, vertices[i]) / gap))));
  const extra = counts.reduce((s, n) => s + n - 1, 0);
  const ratio = Math.min(1, (limit - counts.length) / Math.max(1, extra));
  for (let j = 0; j < counts.length; j++) {
    const a = last(pts),
      p = vertices[j + 1],
      n = 1 + Math.floor((counts[j] - 1) * ratio);
    for (let i = 1; i <= n; i++) pts.push(plus(a, scale(minus(p, a), i / n)));
  }
  let length = 0;
  const lengths = pts.map((p, j) => (length += j ? dist(pts[j - 1], p) : 0));
  const normals = pts.map((p, j): Point => {
    const after = pts[j + 1] || (path.closed ? pts[1] : p),
      before = pts[j - 1] || (path.closed ? pts.at(-2)! : p);
    const [x, y] = unit(minus(after, before));
    return [-y, x];
  });
  const profile = widths?.length ? lengths.map((d) => variableWidth(widths, d / (length || 1))) : undefined;
  const hash = (cell: number, salt: number) => {
    const x = Math.sin(cell * 12.9898 + salt * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  const stroke = (n: number, offset: number) => {
    const sides = [1, -1].map((sign) =>
      pts.map((p, j) => {
        const t = lengths[j] / (length || 1);
        const d = normals[j];
        const pressure =
          !path.closed && tip === 'Taper'
            ? 0.04 + 0.96 * Math.pow(Math.sin(Math.PI * t), 0.62)
            : !path.closed && tip === 'Pointed'
              ? 0.03 + 0.97 * Math.pow(Math.sin(Math.PI * t), 1.7)
            : !path.closed && tip === 'Calligraphy'
              ? 0.1 + 0.9 * Math.pow(Math.sin(Math.PI * t), 0.8)
              : !path.closed && tip === 'Marker'
                ? 0.72 + 0.28 * Math.min(1, Math.min(t, 1 - t) / 0.035)
                : !path.closed && tip === 'Filbert'
                  ? 0.45 + 0.55 * Math.pow(Math.sin(Math.PI * t), 0.35)
                  : !path.closed && tip === 'Charcoal'
                    ? 0.55 + 0.45 * Math.pow(Math.sin(Math.PI * t), 0.5)
                    : 1;
        const w = width * (profile?.[j] ?? 1) * (offset + 0.5 * sign * n * pressure);
        if (tip === 'Calligraphy') {
          const direction: Point = [0.64, -0.77];
          const face = direction[0] * d[0] + direction[1] * d[1];
          return plus(p, scale(d, w * (0.08 + 0.92 * Math.pow(Math.abs(face), 1.7))));
        }
        if (tip === 'Grain') {
          const cell = Math.floor(lengths[j] / Math.max(2, width / 5));
          return plus(p, scale(d, w * (0.78 + 0.34 * hash(cell, sign > 0 ? 1 : 7))));
        }
        if (tip === 'Flat') {
          const direction: Point = [0.64, -0.77];
          const face = direction[0] * d[0] + direction[1] * d[1];
          return plus(p, scale(d, w * (0.35 + 0.65 * Math.abs(face))));
        }
        if (tip === 'Charcoal') {
          const cell = Math.floor(lengths[j] / Math.max(3, width / 3));
          const notch = hash(cell, sign > 0 ? 3 : 11) < 0.1;
          const rough = 0.8 + 0.38 * hash(cell, sign > 0 ? 5 : 13);
          return plus(p, scale(d, w * (notch ? 0.42 : rough)));
        }
        if (tip === 'Wet Ink') {
          const wobble =
            1 +
            0.14 * Math.sin(j * 0.55 + (sign > 0 ? 0 : 2.1)) +
            0.07 * Math.sin(j * 1.63 + (sign > 0 ? 1.3 : 4.0));
          return plus(p, scale(d, w * wobble));
        }
        if (tip === 'Chalk') {
          const cell = Math.floor(lengths[j] / Math.max(2, width / 6));
          const rough = 0.8 + 0.34 * hash(cell, sign > 0 ? 17 : 23);
          const notch = hash(cell, sign > 0 ? 19 : 29) < 0.13;
          return plus(p, scale(d, w * 0.9 * (notch ? 0.48 : rough)));
        }
        if (tip === 'Chisel') {
          const direction: Point = [0.64, -0.77];
          const face = direction[0] * d[0] + direction[1] * d[1];
          return plus(p, scale(d, w * (0.18 + 0.82 * Math.abs(face))));
        }
        return plus(p, scale(d, w));
      })
    );
    if (tip === 'Round' && profile && !path.closed && length > 0) {
      // A pressure-controlled round brush needs the same rounded ends as
      // a fixed-width stroke. Include the caps in its actual hit silhouette.
      const cap = (j: number, sign: number) => {
        const [dx, dy] = normals[j],
          theta = Math.atan2(dy * sign, dx * sign),
          r = (profile[j] * width) / 2;
        const count = Math.min(42, Math.max(8, Math.ceil(Math.sqrt(r) * 4)));
        return Array.from({ length: count - 1 }, (_, k): Point => {
          const a = theta - (Math.PI * (k + 1)) / count;
          return [pts[j][0] + r * Math.cos(a), pts[j][1] + r * Math.sin(a)];
        });
      };
      return [...sides[0], ...cap(pts.length - 1, 1), ...sides[1].reverse(), ...cap(0, -1)];
    }
    return [...sides[0], ...sides[1].reverse()];
  };
  if (tip === 'Sponge') {
    const outlines: Point[][] = [];
    const step = Math.max(4, width * 0.55);
    let acc = step;
    pts.forEach((p, j) => {
      acc += j ? dist(pts[j - 1], p) : 0;
      if (acc < step) return;
      acc = 0;
      const r = (width / 2) * (profile?.[j] ?? 1) * (0.72 + 0.38 * hash(j, 3));
      const normal = normals[j];
      const tangent: Point = [normal[1], -normal[0]];
      const squash = 0.72 + 0.36 * hash(j, 5);
      const turn = hash(j, 7) * Math.PI;
      outlines.push(
        Array.from({ length: 10 }, (_, k): Point => {
          const a = (k / 10) * Math.PI * 2 + turn;
          return [
            p[0] + (tangent[0] * Math.cos(a) + normal[0] * Math.sin(a) * squash) * r,
            p[1] + (tangent[1] * Math.cos(a) + normal[1] * Math.sin(a) * squash) * r,
          ];
        })
      );
    });
    return outlines.length ? outlines : [stroke(0.2, 0)];
  }
  if (tip === 'Dry Brush') {
    const strands = [
      { o: -0.42, w: 0.055 },
      { o: -0.28, w: 0.075 },
      { o: -0.13, w: 0.09 },
      { o: 0.02, w: 0.1 },
      { o: 0.16, w: 0.085 },
      { o: 0.3, w: 0.07 },
      { o: 0.43, w: 0.05 },
    ];
    const cellSize = Math.max(5, width * 0.55);
    const outlines: Point[][] = [];
    strands.forEach((strand, s) => {
      let run: number[] = [];
      const flush = () => {
        if (run.length > 1) {
          const side = (j: number, sign: number) =>
            plus(pts[j], scale(normals[j], width * (profile?.[j] ?? 1) * (strand.o + (sign * strand.w) / 2)));
          outlines.push([
            ...run.map((j) => side(j, 1)),
            ...run
              .slice()
              .reverse()
              .map((j) => side(j, -1)),
          ]);
        }
        run = [];
      };
      pts.forEach((_, j) => {
        const t = lengths[j] / (length || 1);
        const keep = path.closed
          ? 0.78
          : 0.38 + 0.4 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.35);
        if (hash(Math.floor(lengths[j] / cellSize), s * 3 + 1) < keep) run.push(j);
        else flush();
      });
      flush();
    });
    return outlines.length ? outlines : [stroke(0.1, 0)];
  }
  if (tip === 'Fan') {
    const side = (j: number, o: number) => {
      const t = lengths[j] / (length || 1);
      const spread = path.closed
        ? 1
        : 0.4 + 0.9 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.8);
      return plus(pts[j], scale(normals[j], width * (profile?.[j] ?? 1) * o * spread));
    };
    return [-0.42, -0.21, 0, 0.21, 0.42].map((o) => [
      ...pts.map((_, j) => side(j, o + 0.05)),
      ...pts.map((_, j) => side(j, o - 0.05)).reverse(),
    ]);
  }
  if (tip === 'Stipple') {
    const outlines: Point[][] = [];
    const step = Math.max(5, width * 0.62);
    let acc = step;
    pts.forEach((p, j) => {
      acc += j ? dist(pts[j - 1], p) : 0;
      if (acc < step) return;
      acc = 0;
      const t = lengths[j] / (length || 1);
      const fade = path.closed
        ? 1
        : 0.45 + 0.55 * Math.pow(Math.sin(Math.PI * Math.min(1, t)), 0.4);
      const r = (width / 2) * (profile?.[j] ?? 1) * fade * (0.3 + 0.12 * hash(j, 31));
      outlines.push(
        Array.from({ length: 8 }, (_, k): Point => {
          const a = (k / 8) * Math.PI * 2 + hash(j, 37) * Math.PI;
          return [p[0] + r * Math.cos(a), p[1] + r * Math.sin(a)];
        })
      );
    });
    return outlines.length ? outlines : [stroke(0.12, 0)];
  }
  if (tip === 'Airbrush') {
    const outlines: Point[][] = [];
    let step = Math.max(3, width * 0.24);
    const estimated = (length / step) * 6;
    if (estimated > 6000) step *= estimated / 6000;
    let acc = step;
    pts.forEach((p, j) => {
      acc += j ? dist(pts[j - 1], p) : 0;
      if (acc < step) return;
      acc = 0;
      const t = lengths[j] / (length || 1);
      const fade = path.closed
        ? 1
        : 0.3 + 0.7 * Math.pow(Math.sin(Math.PI * Math.min(1, t)), 0.35);
      const spreadHalf = (width / 2) * (profile?.[j] ?? 1);
      const tangent: Point = [normals[j][1], -normals[j][0]];
      for (let k = 0; k < 6; k++) {
        const off = (hash(j * 7 + k, 41) + hash(j * 13 + k, 43) - 1) * spreadHalf;
        const along = (hash(j * 3 + k, 47) - 0.5) * step;
        const c = plus(plus(p, scale(normals[j], off)), scale(tangent, along));
        const r = Math.max(
          0.6,
          width * 0.045 * (0.5 + hash(j * 5 + k, 53)) * fade * (profile?.[j] ?? 1),
        );
        outlines.push(
          Array.from({ length: 4 }, (_, m): Point => {
            const a = (m / 4) * Math.PI * 2 + Math.PI / 4;
            return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
          })
        );
      }
    });
    return outlines.length ? outlines : [stroke(0.2, 0)];
  }
  return tip === 'Bristle'
    ? [
        stroke(0.09, -0.46),
        stroke(0.16, -0.29),
        stroke(0.28, -0.03),
        stroke(0.12, 0.22),
        stroke(0.11, 0.38),
        stroke(0.03, 0.49),
      ]
    : tip === 'Twin Line'
      ? [stroke(0.15, -0.3), stroke(0.15, 0.3)]
      : [stroke(1, 0)];
}
function flare(c: Ctx, f: Form, color: string) {
  const size = f.width,
    halo = (f.halo ?? 100) / 100,
    count = f.rays ?? 18,
    ghosts = f.ghosts ?? 5;
  const random = seedRand(812);
  c.save();
  c.rotate((f.angle * Math.PI) / 180);
  c.scale(size, size);
  c.globalCompositeOperation = 'screen';
  const disc = (x: number, r: number, stops: [number, string][]) => {
    const g = c.createRadialGradient(x, 0, 0, x, 0, r);
    for (const [t, col] of stops) g.addColorStop(t, col);
    c.fillStyle = g;
    c.fillRect(x - r, -r, r + r, r + r);
  };
  disc(0, 0.38 * halo, [
    [0, rgb(color, 0.98)],
    [0.15, rgb(color, 0.58)],
    [0.42, rgb(color, 0.18)],
    [1, rgb(color, 0)],
  ]);
  for (let i = 0; i < count; i++) {
    c.save();
    c.rotate(((i + 0.24 * random()) * Math.PI * 2) / count);
    const w = 0.003 + random() * 0.014,
      L = (0.15 + random() * 0.27) * (0.45 + 0.55 * halo);
    const g = c.createLinearGradient(0, 0, L, 0);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.42, rgb(color, 0.48));
    g.addColorStop(1, rgb(color, 0));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, -w);
    c.lineTo(L, 0);
    c.lineTo(0, w);
    c.fill();
    c.restore();
  }
  for (let j = 0; j < ghosts; j++) {
    const x = ghosts === 1 ? 1 : 0.22 + (0.78 * j) / (ghosts - 1),
      r = j % 3 === 0 ? 0.095 : 0.022 + random() * 0.057;
    const g = j % 3 === 2 ? '#7be6ed' : color;
    disc(x, r, [
      [0, rgb(g, 0.12)],
      [0.66, rgb(g, 0.075)],
      [0.88, rgb(g, 0.24)],
      [0.94, rgb('#fff3be', 0.43)],
      [1, rgb(g, 0)],
    ]);
  }
  disc(0, 0.125 * halo, [
    [0, '#fff'],
    [0.72, '#ffffff00'],
    [0.87, rgb(color, 0.2)],
    [0.91, '#fff3c982'],
    [1, rgb(color, 0)],
  ]);
  disc(0, 0.105, [
    [0, '#fff'],
    [0.2, '#fffffff8'],
    [0.34, '#fffedab6'],
    [0.62, rgb(color, 0.5)],
    [1, rgb(color, 0)],
  ]);
  c.restore();
}
export function paintArt(c: Ctx, s: Stroke) {
  const art = s.art!;
  if (art.live?.type === 'flare') return flare(c, art.live, s.color);
  if (art.symbol?.style === 'Shadow') {
    c.shadowColor = '#0d1229ab';
    c.shadowOffsetX = 3;
    c.shadowOffsetY = 5;
    c.shadowBlur = 5;
  }
  const paths = pathsFor(art);
  if (art.fill) {
    c.fillStyle = art.fill;
    c.beginPath();
    for (const p of paths) if (p.closed) trace(c, p);
    if (art.paint) paintField(c, art.paint, paths);
    else c.fill('evenodd');
  }
  if (s.w <= 0) return;
  c.fillStyle = c.strokeStyle = s.color;
  c.lineWidth = s.w;
  c.lineCap = 'round';
  c.lineJoin = (isFigure(art.kind) || art.kind === 'shaper') && art.kind !== 'spiral' ? 'miter' : 'round';
  c.miterLimit = 4;
  const tip = art.profile;
  const outline = art.widths?.length || (tip && tip !== 'Round');
  const dots = !outline && paths.some((p) => p.knots.length === 1);
  c.beginPath();
  for (const p of paths) {
    if (p.knots.length === 1) {
      if (dots) continue;
      const radius = (s.w / 2) * (art.widths?.[0]?.scale ?? 1);
      c.moveTo(p.knots[0].p[0] + radius, p.knots[0].p[1]);
      c.arc(...p.knots[0].p, radius, 0, Math.PI * 2);
      continue;
    }
    if (outline) {
      for (const hull of brushOutline(p, s.w, tip || 'Round', art.widths)) {
        c.moveTo(...hull[0]);
        for (const u of hull.slice(1)) c.lineTo(...u);
        c.closePath();
      }
    } else trace(c, p);
  }
  if (outline) c.fill();
  else c.stroke();
  if (dots) {
    c.beginPath();
    for (const p of paths)
      if (p.knots.length === 1) {
        const [x, y] = p.knots[0].p;
        c.moveTo(x + s.w / 2, y);
        c.arc(x, y, s.w / 2, 0, Math.PI * 2);
      }
    c.fill();
  }
}
