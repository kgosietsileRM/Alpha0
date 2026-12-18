import type { Box, Drawing, Layer, Point } from '@/model/types';
import type { Art } from '@/ink/types';
import { patterns, gradients, styles, type Desk } from './types';
import { graphs } from './catalog';
import { plot } from './charts';
import { convex } from './geometry';
import { decode, maxPixels } from './pixel/tile';
const finite = (n: number) => Number.isFinite(n) && Math.abs(n) <= 1e8;
const point = (p: Point) => Array.isArray(p) && p.length === 2 && p.every(finite);
const box = (b: Box) => Array.isArray(b) && b.length === 4 && b.every(finite) && b[2] > 0 && b[3] > 0;
const points = (p: Point[], min = 1) =>
  Array.isArray(p) && p.length >= min && p.length <= 50000 && p.every(point);
const color = (c: string) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const word = (s: string, max = 100) => typeof s === 'string' && s.length <= max;
const size = (v: number) => finite(v) && v > 0 && v <= 1e5;
export function validStyle(a: Art) {
  if (a.face !== undefined && typeof a.face !== 'boolean') return false;
  if (a.paint !== undefined) {
    const p = a.paint;
    if (
      !p ||
      ![...patterns, ...gradients].includes(p.type) ||
      !color(p.first) ||
      !color(p.last) ||
      !point(p.a) ||
      !point(p.b)
    )
      return false;
    if (
      p.nodes !== undefined &&
      (!Array.isArray(p.nodes) ||
        p.nodes.length > 48 ||
        !p.nodes.every((n) => n && point(n.p) && color(n.color)))
    )
      return false;
  }
  if (a.symbol !== undefined) {
    const v = a.symbol;
    if (
      !v ||
      !point(v.center) ||
      !size(v.size) ||
      !finite(v.turn) ||
      !styles.includes(v.style) ||
      !word(v.name) ||
      !color(v.base)
    )
      return false;
  }
  return (
    a.widths === undefined ||
    (Array.isArray(a.widths) &&
      a.widths.length <= 128 &&
      a.widths.every((s) => s && finite(s.t) && s.t >= 0 && s.t <= 1 && size(s.scale) && s.scale <= 32))
  );
}
export function validDesk(d: Desk) {
  if (!d || typeof d !== 'object') return false;
  if (
    d.marks !== undefined &&
    (!Array.isArray(d.marks) ||
      d.marks.length > 50000 ||
      !d.marks.every(
        (m) => m && point(m.p) && word(m.text, 1600) && ['sample', 'count', 'note'].includes(m.kind)
      ))
  )
    return false;
  if (
    d.areas !== undefined &&
    (!Array.isArray(d.areas) ||
      d.areas.length > 10000 ||
      !d.areas.every(
        (a) => a && box(a.box) && word(a.name) && ['artboard', 'slice', 'printTile'].includes(a.kind)
      ))
  )
    return false;
  if (
    d.symbols !== undefined &&
    (!Array.isArray(d.symbols) ||
      !d.symbols.every(
        (s) =>
          s &&
          word(s.name) &&
          Array.isArray(s.paths) &&
          s.paths.length <= 128 &&
          s.paths.every(
            (p) =>
              p &&
              Array.isArray(p.knots) &&
              p.knots.length >= 3 &&
              p.knots.length <= 2500 &&
              p.knots.every((k) => k && point(k.p) && (!k.i || point(k.i)) && (!k.o || point(k.o)))
          )
      ))
  )
    return false;
  const g = d.grid;
  return (
    g === undefined ||
    !!(
      g &&
      point(g.origin) &&
      finite(g.left) &&
      finite(g.right) &&
      finite(g.horizon) &&
      typeof g.show === 'boolean' &&
      Number.isInteger(g.lines) &&
      g.lines >= 2 &&
      g.lines <= 32
    )
  );
}
export function validObject(l: Layer) {
  if (l.layout !== undefined) {
    const v = l.layout;
    if (
      !v ||
      l.type !== 'text' ||
      (v.box !== undefined && !box(v.box)) ||
      (v.path !== undefined && !points(v.path, 2)) ||
      (v.boundary !== undefined && !points(v.boundary, 3))
    )
      return false;
    if (
      v.letters !== undefined &&
      (!v.letters ||
        typeof v.letters !== 'object' ||
        !Object.entries(v.letters).every(
          ([k, a]) =>
            /^\d+$/.test(k) &&
            a &&
            finite(a.x) &&
            finite(a.y) &&
            finite(a.r) &&
            size(a.scale) &&
            a.scale <= 20
        ))
    )
      return false;
  }
  if (l.photo !== undefined) {
    const f = l.photo;
    if (
      !f ||
      l.type !== 'shape' ||
      !size(f.w) ||
      !size(f.h) ||
      !['Ellipse', 'Rectangle'].includes(f.shape) ||
      !['Cover', 'Contain'].includes(f.fit) ||
      (f.asset !== undefined && !word(f.asset))
    )
      return false;
  }
  if (
    l.cut !== undefined &&
    (!Array.isArray(l.cut) || l.cut.length > 4096 || !l.cut.every((p) => points(p, 3)))
  )
    return false;
  if (l.plane !== undefined) {
    const v = l.plane;
    if (!v || !box(v.box) || !points(v.corners, 4) || v.corners.length !== 4 || !convex(v.corners))
      return false;
  }
  if (l.placement !== undefined) {
    const v = l.placement;
    if (
      !v ||
      !word(v.guide) ||
      !finite(v.t) ||
      v.t < 0 ||
      v.t > 1 ||
      typeof v.align !== 'boolean' ||
      ![v.stroke, v.path].every((i) => i === undefined || (Number.isSafeInteger(i) && i >= 0))
    )
      return false;
  }
  return true;
}
export function validDrawing(d: Drawing, l: Layer) {
  if (d?.pixels !== undefined) {
    const t = d.pixels;
    if (
      !l.pixelPlane ||
      !t ||
      ![t.x, t.y, t.w, t.h].every((n) => finite(n) && Number.isInteger(n)) ||
      !size(t.w) ||
      !size(t.h) ||
      t.w * t.h > maxPixels ||
      Math.max(t.w, t.h) > 16384 ||
      typeof t.data !== 'string'
    )
      return false;
    try {
      decode(t);
    } catch {
      return false;
    }
  }
  if (d?.chart !== undefined) {
    const c = d.chart;
    if (
      (l.type !== 'vector' && !(l.type === 'drawing' && l.pixelPlane)) ||
      !c ||
      !graphs.includes(c.kind) ||
      !word(c.table, 32000) ||
      !color(c.accent) ||
      !size(c.w) ||
      !size(c.h) ||
      !['Studio', 'Ink', 'Ocean', 'Orchard'].includes(c.palette) ||
      typeof c.labels !== 'boolean'
    )
      return false;
    try {
      plot(c);
    } catch {
      return false;
    }
  }
  return true;
}
