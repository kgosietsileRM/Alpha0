import { variableWidth } from '@/art/paint';
import { say } from '@/app/overlays';
import { activePath } from '@/art/layers';
import { pivotOf } from '@/art/transform';
import { dragBasis, objectMatrix, paintOverlay } from '@/engine/compositor';
import { lockedArt } from '@/flat/context';
import { dist, flatten, flip, line, minus, plus, setSmooth, simplify } from '@/ink/curves';
import { style } from '@/ink/edit';
import { options } from '@/ink/figures';
import { expanded, install, locate, location } from '@/ink/targets';
import type { Path } from '@/ink/types';
import { validInk } from '@/ink/validate';
import { writable } from '@/state/channels';
import { baseValue } from '@/model/interpolate';
import type { Point } from '@/model/types';
import { cur, scene, setValue } from '@/state/access';
import { patchUI, readUI, editFrame } from '@/state/editor';
import { mutate } from '@/state/history';

/** Flatten to a tighter error than the requested tolerance. Keep a path
 * exactly intact when reducing it would add anchors or collapse a contour. */
export function reducePath(src: Path, tolerance: number): Path {
  if (src.knots.length <= (src.closed ? 3 : 2)) return src;
  const pts = flatten(src, Math.max(0.025, tolerance * 0.24));
  if (pts.length > 36000) return src;
  if (src.closed) pts.push(pts[0]);
  const reduced = simplify(pts, tolerance * 0.75);
  if (src.closed) reduced.pop();
  if (reduced.length >= src.knots.length || reduced.length < (src.closed ? 3 : 2)) return src;
  return line(reduced, src.closed);
}
export function activeEdit() {
  const u = readUI(),
    a = u.anchor2;
  const ref = a?.id === u.sel[0] && a ? locate(a) : undefined;
  const target = ref || activePath();
  if (!target || target.art.symbol || target.layer.drawings?.[target.drawing]?.chart || u.trace2) return;
  const path = ref && a ? a.path : 0,
    i = ref && a ? a.knot : 0;
  const geometry = target.paths[path];
  if (!geometry?.knots.length) return;
  const knot = geometry.knots[i];
  return { target, path, i, knot, world: target.to(knot.p), has: !!ref, geometry };
}
export function stepKnot(offset: number) {
  const v = activeEdit();
  if (!v) return;
  const count = v.geometry.knots.length;
  patchUI({ anchor2: location(v.target, v.path, (v.i + offset + count) % count) });
  paintOverlay();
}
export function shapeUpdate() {
  const t = activePath(),
    f = t?.art.live,
    ui = readUI();
  if (!t || !f || f.type !== ui.tool) return;
  const live = { ...f };
  for (const k of options[f.type]) live[k] = ui.options2[k];
  if (live.type === 'spiral') live.clockwise = ui.options2.clockwise;
  const s = style({ ...t.art, live });
  if (t.art.paint && s.art) s.art.paint = s.art.fill ? { ...t.art.paint, first: s.art.fill } : undefined;
  if (validInk(s)) mutate(() => install(t, s.art!, s), 'Live shape updated');
}
export function editPath(
  action:
    | 'simplify'
    | 'reverse'
    | 'width'
    | 'corner'
    | 'smooth'
    | 'place'
    | 'placeIn'
    | 'placeOut'
    | 'move'
    | 'close'
    | 'split',
  p: Point = [0, 0]
) {
  const ref = activeEdit();
  if (!ref) return say('Select an unlocked vector path first', 'Info');
  const { target: t, path: j, i, world } = ref;
  const art = action === 'width' ? { ...t.art } : expanded(t),
    path = art.paths[j];
  let marker = i,
    stroke = t.ink.w,
    message: string | undefined;
  if (action === 'width') delete art.widths;
  else if (action === 'simplify') {
    const prev = path.knots.length;
    const next = reducePath(path, readUI().art.smoothingLimit);
    if (next === path) return say('No redundant points at this tolerance', 'Info');
    art.paths[j] = next;
    marker = 0;
    message = `${prev} → ${next.knots.length} anchors`;
  } else if (action === 'reverse') {
    // The width envelope belongs to the stroke, so reverse all its subpaths.
    art.paths = art.paths.map((p) => {
      const q = flip(p);
      // Keep the seam of a closed contour at the same physical anchor.
      if (q.closed) q.knots.unshift(q.knots.pop()!);
      return q;
    });
    marker = path.closed ? (path.knots.length - i) % path.knots.length : path.knots.length - 1 - i;
    if (art.widths) art.widths = art.widths.map((s) => ({ ...s, t: 1 - s.t })).reverse();
  } else if (action === 'close') {
    if (path.knots.length < 3) return;
    if (!path.closed && path.knots.length > 3 && dist(path.knots[0].p, path.knots.at(-1)!.p) < 0.00001) {
      // A split of a closed contour leaves identical end positions. Weld
      // them on close, retaining both Bezier handles, rather than inserting
      // a zero-length edge at the seam.
      path.knots[0].i = path.knots.pop()!.i;
      if (marker >= path.knots.length) marker = 0;
    }
    path.closed = !path.closed;
    if (!path.closed && !stroke) stroke = readUI().options2.weight;
  } else if (action === 'split') {
    if (path.closed) {
      path.knots = [...path.knots.slice(i), ...path.knots.slice(0, i + 1).map((k) => ({ ...k }))];
      path.closed = false;
      marker = 0;
      if (!stroke) stroke = readUI().options2.weight;
    } else if (i > 0 && i < path.knots.length - 1) {
      art.paths.splice(j + 1, 0, {
        closed: false,
        knots: [{ ...path.knots[i] }, ...path.knots.splice(i + 1)],
      });
    } else return say('Pick an interior anchor to split', 'Info');
    delete path.knots.at(-1)!.o;
    delete (marker === 0 ? path : art.paths[j + 1]).knots[0].i;
  } else if (action === 'smooth' || action === 'corner') setSmooth(path, i, action === 'smooth');
  else if (action === 'placeIn') path.knots[i].i = t.from(p);
  else if (action === 'placeOut') path.knots[i].o = t.from(p);
  else path.knots[i].p = t.from(action === 'move' ? plus(world, p) : p);
  if (!validInk({ ...t.ink, w: stroke, art })) return say('This edit would exceed the path limits', 'Info');
  mutate(() => {
    install(t, art, { w: stroke, color: !t.ink.w && stroke ? t.art.fill || t.ink.color : t.ink.color });
    patchUI({ anchor2: location(t, j, marker), join2: undefined });
  }, message);
}
/** The width envelope stays on the ink object: mirrored contours use it
 * together, and normal editing still works after saving and reopening. */
export function adjustWidth(action: 'add' | 'delete' | 'size' | 'location', index: number, amount = 0) {
  const edit = activeEdit();
  if (!edit) return;
  const t = edit.target,
    list = (t.art.widths ?? []).map((v) => ({ ...v })),
    width = t.ink.w || readUI().options2.weight;
  let selected = index;
  if (action === 'add') {
    if (list.length >= 128) return say('This stroke already has 128 width points', 'Info');
    // Insert into the widest interval without changing the current outline.
    const cuts = [0, ...list.map((q) => q.t).sort((a, b) => a - b), 1];
    let span = 0,
      at = 0.5;
    for (let n = 1; n < cuts.length; n++)
      if (cuts[n] - cuts[n - 1] > span) {
        span = cuts[n] - cuts[n - 1];
        at = (cuts[n] + cuts[n - 1]) / 2;
      }
    selected = list.length;
    list.push({ t: at, scale: list.length ? variableWidth(list, at) : 1 });
  } else {
    const point = list[index];
    if (!point) return;
    if (action === 'size') point.scale = amount / 100;
    if (action === 'location') {
      if (list.some((v, j) => j !== index && Math.abs(v.t - amount / 100) < 1e-6))
        return say('A width point already exists there', 'Info');
      point.t = amount / 100;
    }
    if (action === 'delete') list.splice(index, 1);
  }
  const art = { ...t.art, widths: list.length ? list : undefined },
    ink = { ...t.ink, w: width, color: t.ink.w ? t.ink.color : readUI().ink, art };
  if (!validInk(ink)) return say('The width is outside the editable range', 'Info');
  mutate(() => install(t, art, ink));
  return Math.max(0, Math.min(selected, list.length - 1));
}
export function gradientSpan() {
  const target = activePath(),
    paint = target?.art.paint;
  if (!target || !paint || paint.nodes?.length) return;
  const start = target.to(paint.a),
    end = target.to(paint.b),
    v = minus(end, start);
  return { target, paint, start, length: dist(start, end), angle: (Math.atan2(v[1], v[0]) * 180) / Math.PI };
}
export function adjustGradient(key: 'angle' | 'length', amount: number) {
  const field = gradientSpan();
  if (!field) return;
  const { target: t, paint, start } = field;
  const theta = ((key === 'angle' ? amount : field.angle) * Math.PI) / 180,
    length = key === 'length' ? amount : Math.max(0.01, field.length);
  const b = t.from(plus(start, [Math.cos(theta) * length, Math.sin(theta) * length]));
  const art = { ...t.art, paint: { ...paint, b } };
  if (validInk({ ...t.ink, art })) mutate(() => install(t, art));
}
export function paintUpdate(reverse = false) {
  const t = activePath(),
    paint = t?.art.paint;
  if (!t || !paint || paint.nodes?.length) return;
  const u = readUI(),
    next = reverse
      ? { ...paint, first: paint.last, last: paint.first }
      : { ...paint, type: u.art.gradient, first: u.ink, last: u.art.secondary };
  mutate(() => install(t, { ...t.art, paint: next, fill: next.first }));
}
/** Numeric transforms use the same local reference point and parent-space
 * correction as dragging a grip, including auto-keyed animation channels. */
export function affine(key: string, amount: number, absolute = false) {
  const l = cur(),
    sc = scene();
  if (
    !l ||
    l.space ||
    lockedArt(sc, l) ||
    !['vector', 'shape', 'drawing', 'text', 'solid', 'image', 'group', 'video', 'comp', 'guide'].includes(
      l.type
    )
  )
    return say('Select an unlocked 2D layer', 'Info');
  const keys = key === 'scale' ? ['sx', 'sy'] : [key];
  if (key !== 'x' && key !== 'y') keys.push('x', 'y');
  if (!writable(l, keys, true)) return;
  // In Selection the drawn pivot is the animation anchor. Dedicated
  // transform tools may instead have their own temporary reference point.
  const useAnchor = ['select', 'pathSelect'].includes(readUI().tool);
  const f = editFrame(),
    m = objectMatrix(l, f, sc),
    pivot: Point = useAnchor ? [baseValue(l, 'ax', f, sc), baseValue(l, 'ay', f, sc)] : pivotOf(l),
    basis = dragBasis(l, sc, f);
  const point = (m: DOMMatrix): Point => [
    m.a * pivot[0] + m.c * pivot[1] + m.e,
    m.b * pivot[0] + m.d * pivot[1] + m.f,
  ];
  const before = point(m),
    get = (k: string) => baseValue(l, k, f, sc),
    x = get('x'),
    y = get('y');
  mutate(() => {
    if (key === 'scale') {
      for (const k of ['sx', 'sy']) setValue(l, k, get(k) * amount);
    } else
      setValue(
        l,
        key,
        absolute ? amount : key === 'sx' || key === 'sy' ? get(key) * amount : get(key) + amount
      );
    if (key === 'x' || key === 'y') return;
    const delta = minus(before, point(objectMatrix(l, f, sc)));
    if (dist(delta, [0, 0]) > 0.0001) {
      setValue(l, 'x', x + basis.a * delta[0] + basis.c * delta[1]);
      setValue(l, 'y', y + basis.b * delta[0] + basis.d * delta[1]);
    }
  });
}
