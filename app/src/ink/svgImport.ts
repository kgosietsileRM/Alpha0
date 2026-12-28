import {
  Color,
  CubicBezierCurve,
  LineCurve,
  QuadraticBezierCurve,
  SRGBColorSpace,
  type Curve,
  type Vector2,
} from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import type { Point, Stroke } from '@/model/types';
import type { Knot, Path } from './types';
import { validInk } from './validate';

/** Conservative SVG subset: reject features we cannot faithfully turn into editable ink. */
const elements = new Set([
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polygon',
  'polyline',
  'title',
  'desc',
]);
const attrs = new Set([
  'xmlns',
  'id',
  'version',
  'viewBox',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'x2',
  'y1',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'points',
  'd',
  'transform',
  'fill',
  'fill-rule',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'opacity',
  'style',
]);
const styleAttrs = new Set([
  'fill',
  'fill-rule',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'opacity',
]);
const pt = (v: Vector2): Point => [v.x, v.y];
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const same = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-7;

function pathsFrom(curves: Curve<Vector2>[], closed: boolean): Path | undefined {
  if (!curves.length) return;
  const knots: Knot[] = [{ p: pt(curves[0].getPoint(0)) }];
  const append = (end: Point, c1?: Point, c2?: Point) => {
    const previous = knots[knots.length - 1];
    if (c1) previous.o = minus(c1, previous.p);
    knots.push({ p: end, ...(c2 ? { i: minus(c2, end) } : {}) });
  };
  for (const curve of curves) {
    if (curve instanceof LineCurve) append(pt(curve.v2));
    else if (curve instanceof CubicBezierCurve) append(pt(curve.v3), pt(curve.v1), pt(curve.v2));
    else if (curve instanceof QuadraticBezierCurve) {
      const a = pt(curve.v0),
        b = pt(curve.v1),
        c = pt(curve.v2);
      append(
        c,
        [a[0] + ((b[0] - a[0]) * 2) / 3, a[1] + ((b[1] - a[1]) * 2) / 3],
        [c[0] + ((b[0] - c[0]) * 2) / 3, c[1] + ((b[1] - c[1]) * 2) / 3]
      );
    } else {
      // Elliptic arcs remain editable as a bounded polyline approximation.
      const n = 32;
      for (let i = 1; i <= n; i++) append(pt(curve.getPoint(i / n)));
    }
    if (knots.length > 50000) throw Error('SVG contains too many path points');
  }
  if (closed && knots.length > 1 && same(knots[0].p, knots[knots.length - 1].p)) {
    const last = knots.pop()!;
    if (last.i) knots[0].i = last.i;
  }
  return { knots, closed: closed && knots.length >= 3 };
}
function paint(value: unknown): string | undefined {
  if (value === undefined || value === 'none') return;
  if (typeof value !== 'string') throw Error('SVG uses an unsupported paint');
  const normalized = value.trim().toLowerCase();
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(normalized) && !Object.hasOwn(Color.NAMES, normalized))
    throw Error('SVG uses an unsupported paint; use hex or named colors');
  return '#' + new Color().setStyle(normalized, SRGBColorSpace).getHexString(SRGBColorSpace);
}
function amount(value: unknown): number {
  const result = value === undefined ? 1 : Number(value);
  if (!Number.isFinite(result) || result < 0 || result > 1) throw Error('SVG has an unsupported opacity');
  return result;
}
type Mat = [number, number, number, number, number, number];
const mulMat = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const rotateMat = (deg: number, cx: number, cy: number): Mat => {
  const a = (deg * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return mulMat(
    [1, 0, 0, 1, cx, cy],
    mulMat([c, s, -s, c, 0, 0], [1, 0, 0, 1, -cx, -cy])
  );
};
function parseTransformList(text: string): Mat | undefined {
  let m: Mat = [1, 0, 0, 1, 0, 0];
  let rest = text.trim();
  const call = /^([a-zA-Z]+)\(([^)]*)\)/;
  while (rest) {
    const hit = call.exec(rest);
    if (!hit) return undefined;
    const nums = hit[2].trim() ? hit[2].trim().split(/[\s,]+/).map(Number) : [];
    if (nums.some((n) => !Number.isFinite(n))) return undefined;
    const one: Mat | undefined =
      hit[1] === 'matrix' && nums.length === 6
        ? (nums as Mat)
        : hit[1] === 'translate' && nums.length >= 1
          ? [1, 0, 0, 1, nums[0], nums[1] ?? 0]
          : hit[1] === 'scale' && nums.length >= 1
            ? [nums[0], 0, 0, nums[1] ?? nums[0], 0, 0]
            : hit[1] === 'rotate' && nums.length >= 1
              ? rotateMat(nums[0], nums[1] ?? 0, nums[2] ?? 0)
              : hit[1] === 'skewX' && nums.length === 1
                ? [1, 0, Math.tan((nums[0] * Math.PI) / 180), 1, 0, 0]
                : hit[1] === 'skewY' && nums.length === 1
                  ? [1, Math.tan((nums[0] * Math.PI) / 180), 0, 1, 0, 0]
                  : undefined;
    if (!one) return undefined;
    m = mulMat(m, one);
    rest = rest.slice(hit[0].length).trim();
  }
  return m;
}
/** Uniform scale of composed transforms (outermost first), or undefined when
 * a stroke would distort (non-uniform scale or skew). Undefined also covers
 * unparseable transform text. */
export function transformStrokeScale(transforms: string[]): number | undefined {
  let m: Mat = [1, 0, 0, 1, 0, 0];
  for (const t of transforms) {
    const p = parseTransformList(t);
    if (!p) return undefined;
    m = mulMat(m, p);
  }
  const sx = Math.hypot(m[0], m[1]),
    sy = Math.hypot(m[2], m[3]);
  if (!sx || Math.abs(sx - sy) > 1e-6 * Math.max(1, sx)) return undefined;
  if (Math.abs(m[0] * m[2] + m[1] * m[3]) > 1e-6 * sx * sy) return undefined;
  return sx;
}
export function parseEditableSvg(text: string): { strokes: Stroke[]; approximated: boolean } {
  if (text.length > 2_000_000 || /<!DOCTYPE|<!ENTITY/i.test(text))
    throw Error('SVG is too large or contains a document type');
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (
    root.localName !== 'svg' ||
    root.nodeName !== 'svg' ||
    root.namespaceURI !== 'http://www.w3.org/2000/svg' ||
    doc.querySelector('parsererror')
  )
    throw Error('Invalid SVG document');
  const nodes = [root, ...Array.from(root.querySelectorAll('*'))];
  if (nodes.length > 10000) throw Error('SVG contains too many elements');
  for (const el of nodes) {
    if (el.namespaceURI !== 'http://www.w3.org/2000/svg' || el.nodeName !== el.localName)
      throw Error('SVG namespaces or prefixes are not supported');
    if (!elements.has(el.localName)) throw Error(`SVG ${el.localName} is not supported as editable vectors`);
    if (el !== root && el.localName === 'svg') throw Error('Nested SVG viewports are not supported');
    for (const attr of Array.from(el.attributes)) {
      if (!attrs.has(attr.name)) throw Error(`SVG attribute ${attr.name} is not supported`);
      if (/url\s*\(|var\s*\(/i.test(attr.value))
        throw Error('SVG external references and gradients are not supported');
      if (attr.name === 'style')
        for (const declaration of attr.value.split(';').filter(Boolean)) {
          const key = declaration.split(':')[0].trim();
          if (!styleAttrs.has(key)) throw Error(`SVG style ${key} is not supported`);
        }
      if (
        (el.localName === 'g' || el.localName === 'svg') &&
        ['opacity', 'fill-opacity', 'stroke-opacity'].includes(attr.name) &&
        Number(attr.value) !== 1
      )
        throw Error('Group opacity is not supported');
      if (
        (el.localName === 'g' || el.localName === 'svg') &&
        attr.name === 'style' &&
        /(?:^|;)\s*(?:opacity|fill-opacity|stroke-opacity)\s*:/i.test(attr.value)
      )
        throw Error('Group opacity is not supported');
    }
  }
  const view = root
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (view && (view.length !== 4 || view.some((n) => !Number.isFinite(n)) || view[2] <= 0 || view[3] <= 0))
    throw Error('Invalid SVG viewBox');
  const center: Point = view
    ? [view[0] + view[2] / 2, view[1] + view[3] / 2]
    : [
        Number.parseFloat(root.getAttribute('width') || '0') / 2,
        Number.parseFloat(root.getAttribute('height') || '0') / 2,
      ];
  if (!center.every(Number.isFinite)) throw Error('Invalid SVG dimensions');
  const parsed = new SVGLoader().parse(text);
  if (parsed.paths.length > 1000) throw Error('SVG contains too many shapes');
  const strokes: Stroke[] = [];
  let approximated = false,
    totalPoints = 0;
  for (const shape of parsed.paths) {
    const style = shape.userData?.style ?? {};
    const fill = paint(style.fill),
      color = paint(style.stroke);
    let widthScale = 1;
    if (color && Number(style.strokeWidth) > 0) {
      const transforms: string[] = [];
      for (
        let el: Element | null = (shape.userData?.node as Element | undefined) ?? null;
        el && el.localName !== 'svg';
        el = el.parentElement
      ) {
        const t = el.getAttribute('transform');
        if (t) transforms.unshift(t);
      }
      const scale = transformStrokeScale(transforms);
      if (scale === undefined)
        throw Error('SVG strokes under non-uniform transforms are not supported');
      widthScale = scale;
    }
    const paths = shape.subPaths
      .map((p) => {
        if (
          p.curves.some(
            (c) =>
              !(c instanceof LineCurve || c instanceof CubicBezierCurve || c instanceof QuadraticBezierCurve)
          )
        )
          approximated = true;
        return pathsFrom(p.curves, p.autoClose);
      })
      .filter((p): p is Path => !!p);
    for (const p of paths) {
      totalPoints += p.knots.length;
      if (totalPoints > 50000) throw Error('SVG contains too many path points');
      for (const k of p.knots) k.p = minus(k.p, center);
    }
    const opacity = amount(style.opacity);
    if (fill && color && opacity < 1)
      throw Error('SVG opacity on a combined fill and stroke is not supported');
    if (fill) {
      if (paths.length > 1 && style.fillRule !== 'evenodd')
        throw Error('Compound nonzero-fill SVG paths are not supported');
      const filled = paths.filter((p) => p.knots.length >= 3).map((p) => ({ ...p, closed: true }));
      if (filled.length)
        strokes.push({
          w: 0,
          color: fill,
          alpha: opacity * amount(style.fillOpacity),
          pts: [],
          art: { kind: 'pen', paths: filled, fill },
        });
    }
    if (color && Number(style.strokeWidth) > 0 && paths.length)
      strokes.push({
        w: Number(style.strokeWidth) * widthScale,
        color,
        alpha: opacity * amount(style.strokeOpacity),
        pts: [],
        art: { kind: 'pen', paths },
      });
  }
  if (!strokes.length) throw Error('SVG has no supported visible vector shapes');
  if (strokes.length > 2000 || strokes.some((s) => !validInk(s)))
    throw Error('SVG exceeds vector limits or has invalid geometry');
  return { strokes, approximated };
}
