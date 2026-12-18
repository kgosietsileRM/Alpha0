import { writable } from '@/state/channels';
import { distort } from './distort';
export { distort } from './distort';
import { dabs } from './pixel/dabs';
import { trace as drawPath } from '@/ink/render';
import type { Ctx } from '@/engine/types';
import { shiftOn, altOn, targetSize, contact } from '@/draw/contact';
import { say } from '@/app/overlays';
import { dragBasis, objectMatrix, paintOverlay, selectionBounds } from '@/engine/compositor';
import { lockedArt } from '@/flat/context';
import { grips as boxGrips } from '@/draw/box';
import { dist, flatten, mapPath, minus, onLine, plus, scale } from '@/ink/curves';
import type { At } from '@/ink/input';
import { axes, editablePaths, expanded, install, pick, zoom } from '@/ink/targets';
import { validInk } from '@/ink/validate';
import { baseValue, val } from '@/model/interpolate';
import { clamp, copy, uid } from '@/model/math';
import type { Layer, Point } from '@/model/types';
import { cur, scene, setValue } from '@/state/access';
import { readUI, patchUI } from '@/state/editor';
import { mutate } from '@/state/history';
import type { ArtTool } from './catalog';
import { angle, center, convex, corners, degrees, walk } from './geometry';
import { dragEdit } from './gestures';
import { activePath, targetHit, artAt, choose, findPath } from './layers';
import { setting } from './memory';

export function pinPosition(l: Layer, p: Layer['pins'][number]): Point {
  const m = objectMatrix(l);
  return [m.e + p.x + val(l, p.id + 'x'), m.f + p.y + val(l, p.id + 'y')];
}
function pin(e: PointerEvent, at: At, l: Layer) {
  const start = at(e),
    m = objectMatrix(l),
    p = l.pins.find(
      (v) => dist(pinPosition(l, v), start) * zoom() < targetSize(1.1 * readUI().art.pickRange)
    );
  if (p && altOn(e))
    return mutate(() => {
      l.pins = l.pins.filter((q) => q !== p);
      delete l.props[p.id + 'x'];
      delete l.props[p.id + 'y'];
    });
  const v = p || { id: uid(), x: start[0] - m.e, y: start[1] - m.f, r: readUI().art.radius };
  const place = () => {
    if (l.pins.includes(v)) return;
    l.pins.push(v);
    for (const k of ['x', 'y']) l.props[v.id + k] = { label: `Pin ${l.pins.length} ${k}`, v: 0, keys: [] };
  };
  dragEdit(
    e,
    at,
    (q) => {
      place();
      setValue(l, v.id + 'x', q[0] - m.e - v.x);
      setValue(l, v.id + 'y', q[1] - m.f - v.y);
    },
    () => {
      if (!p) mutate(place);
    }
  );
}
export function handles(l: Layer) {
  const f = axes(l, scene());
  if (!f) return [];
  const pts = (l.plane?.corners || corners(selectionBounds(l))).map(f.to);
  return boxGrips(pts, zoom());
}
export const pivotOf = (l: Layer) => {
  const pivot = readUI().art.pivot;
  return pivot?.id === l.id ? pivot.p : center(selectionBounds(l));
};
export function transform(t: ArtTool, e: PointerEvent, at: At) {
  const sc = scene(),
    p = at(e),
    active = cur(),
    ui = readUI(),
    hit = artAt(p),
    free = t === 'free';
  const l =
    active &&
    !active.space &&
    ['text', 'vector', 'shape', 'drawing', 'image', 'solid', 'guide', 'comp', 'group', 'video'].includes(
      active.type
    )
      ? active
      : hit;
  if (!l || lockedArt(sc, l)) return say('Select an unlocked object first', 'Info');
  const f = axes(l, sc);
  if (!f) return;
  if (l !== active) choose(l);
  if (t === 'puppet') {
    if (l.type === 'group') return say('Select a child layer for pins', 'Info');
    return pin(e, at, l);
  }
  const box = selectionBounds(l),
    grips = handles(l),
    index = free ? grips.findIndex((q) => dist(p, q) * zoom() < targetSize(10)) : -1;
  const mode = !free
    ? t
    : e.ctrlKey || e.metaKey || contact().ctrl
      ? 'distort'
      : altOn(e) || index === 8
        ? 'rotateArt'
        : index >= 4
          ? 'shear'
          : index >= 0
            ? 'scaleArt'
            : 'move';
  const channels =
    mode === 'move'
      ? ['x', 'y']
      : mode === 'scaleArt'
        ? ['x', 'y', 'sx', 'sy']
        : mode === 'rotateArt'
          ? ['x', 'y', 'rot']
          : mode === 'reflect'
            ? ['x', 'y', 'rot', 'sx']
            : mode === 'shear'
              ? ['x', 'y', 'skew']
              : [];
  if (!writable(l, channels, true)) return;
  const local = f.from(p),
    pivot = index >= 0 && index < 4 && mode === 'scaleArt' ? f.from(grips[(index + 2) % 4]) : pivotOf(l),
    anchor = f.to(pivot),
    basis = dragBasis(l);
  const get = (k: string) => baseValue(l, k, ui.frame, sc),
    x = get('x'),
    y = get('y'),
    sx = get('sx'),
    sy = get('sy'),
    rot = get('rot'),
    shear = get('skew');
  const plane = copy(l.plane || { box, corners: corners(box) });
  if (mode === 'distort' && (index < 0 || index > 3 || l.type === 'group'))
    return say('Ctrl-drag a corner of a single layer', 'Info');
  const apply = (q: Point, ev: PointerEvent) => {
    const v = f.from(q),
      delta = minus(q, p);
    if (mode === 'distort') {
      const pts = plane.corners.slice();
      pts[index] = v;
      if (convex(pts)) l.plane = { ...plane, corners: pts };
      return;
    }
    if (mode === 'move') {
      setValue(l, 'x', x + basis.a * delta[0] + basis.c * delta[1]);
      setValue(l, 'y', y + basis.b * delta[0] + basis.d * delta[1]);
      return;
    }
    setValue(l, 'x', x);
    setValue(l, 'y', y);
    if (mode === 'rotateArt') {
      const a =
        dist(p, anchor) * zoom() < 6 ? delta[0] * zoom() : degrees(angle(anchor, q) - angle(anchor, p));
      setValue(l, 'rot', rot + (shiftOn(ev) ? Math.round(a / 15) * 15 : a));
    } else if (mode === 'scaleArt') {
      const [dx, dy] = minus(local, pivot),
        [u, w] = minus(v, pivot),
        s =
          dist(anchor, p) * zoom() < 6
            ? Math.exp(((delta[0] - delta[1]) * zoom()) / 150)
            : dist(q, anchor) / (dist(p, anchor) || 1);
      const k = (value: number) => clamp(Math.abs(value) < 0.006 ? 0.006 : value, -100, 100);
      setValue(l, 'sx', sx * k(shiftOn(ev) || Math.abs(dx) < 2 ? s : u / dx));
      setValue(l, 'sy', sy * k(shiftOn(ev) || Math.abs(dy) < 2 ? s : w / dy));
    } else if (mode === 'reflect') {
      const a = dist(p, q) * zoom() < 1 ? 90 : degrees(angle(p, q));
      setValue(l, 'rot', 2 * a - rot - 180);
      setValue(l, 'sx', -sx);
    } else {
      const a = clamp(
        shear + degrees(Math.atan((v[0] - local[0]) / (local[1] - pivot[1] || Math.max(1, box[3] / 2)))),
        -85,
        85
      );
      setValue(l, 'skew', a);
    }
    const m = objectMatrix(l),
      d = minus(anchor, [m.a * pivot[0] + m.c * pivot[1] + m.e, m.b * pivot[0] + m.d * pivot[1] + m.f]);
    setValue(l, 'x', x + basis.a * d[0] + basis.c * d[1]);
    setValue(l, 'y', y + basis.b * d[0] + basis.d * d[1]);
  };
  dragEdit(e, at, apply, () => {
    if (t === 'reflect') mutate(() => apply(p, e));
    else if (free) {
      if (hit) choose(hit);
    } else {
      setting({ pivot: { p: local, id: l.id } });
      paintOverlay();
    }
  });
}
export function widthDown(e: PointerEvent, at: At) {
  const p = at(e),
    hit = pick(p, 'insert', targetSize(1.8 * readUI().art.pickRange) / zoom());
  if (!hit) return say('Start on a stroke', 'Info');
  const t = hit.target,
    art = { ...t.art };
  choose(t.layer);
  patchUI({ anchor2: hit.loc });
  if (altOn(e)) {
    delete art.widths;
    return mutate(() => install(t, art));
  }
  const path = t.paths[hit.loc.path],
    a = flatten(path);
  if (path.closed) a.push(a[0]);
  const total = walk(a).length;
  let along = 0,
    length = 0,
    near = Infinity;
  for (let i = 1; i < a.length; i++) {
    const n = onLine(t.from(p), a[i - 1], a[i]),
      d = dist(a[i], a[i - 1]);
    if (n.d < near) {
      near = n.d;
      along = (length + n.t * d) / (total || 1);
    }
    length += d;
  }
  const w = t.ink.w || readUI().options2.weight,
    marks = (art.widths || []).filter((x) => Math.abs(along - x.t) > 0.035);
  const set = (size: number) => {
    const width = { t: along, scale: clamp(size / w, 0.04, 32) },
      base = { ...art, widths: [...marks.slice(-127), width] };
    install(t, base, { w, color: t.ink.w ? t.ink.color : readUI().ink });
  };
  dragEdit(
    e,
    at,
    (q) => set(dist(t.from(hit.p), t.from(q)) * 2),
    () => mutate(() => set(w * 2))
  );
}
function deformations(t: ArtTool, pts: Point[], alt: boolean, widths?: number[], draft = false) {
  const ui = readUI(),
    opt = ui.art,
    r = opt.radius,
    points: Point[] = [];
  const pressure: number[] = [];
  dabs(pts, widths, Math.max(4, r * 0.24), (q, _, k) => {
    points.push(q);
    pressure.push(k);
  });
  // Retain the most recent part of very long sweeps, not just the first 400 dabs.
  if (points.length > 400) {
    const step = (points.length - 1) / 399;
    for (let i = 0; i < 400; i++) {
      const j = Math.round(step * i);
      points[i] = points[j];
      pressure[i] = pressure[j];
    }
    points.length = pressure.length = 400;
  }
  const items = editablePaths(),
    sel = items.filter((t) => ui.sel.includes(t.layer.id));
  const targets = sel.length ? sel : items;
  if (
    draft &&
    (targets.length > 32 ||
      targets.reduce((n, o) => n + o.paths.reduce((m, p) => m + p.knots.length, 0), 0) > 1600)
  )
    return [];
  return targets.flatMap((obj) => {
    const art = expanded(obj);
    let changed = false;
    art.paths = obj.paths.map((path) => {
      if (!path.knots.length) return path;
      const src = mapPath(path, obj.to),
        deformed = distort(src, t, points, r, opt.flow / 100, alt, pressure);
      if (src === deformed) return path;
      changed = true;
      return mapPath(deformed, obj.from);
    });
    return changed && validInk({ ...obj.ink, art }) ? [{ obj, art }] : [];
  });
}
export function liquidGuide(t: ArtTool, pts: Point[], alt: boolean, widths: number[]) {
  const changes = deformations(t, pts, alt, widths, true);
  if (changes.length)
    return (ctx: Ctx) => {
      ctx.lineWidth = 1.55 / zoom();
      ctx.strokeStyle = '#71ffeb';
      ctx.shadowColor = '#0009';
      ctx.shadowBlur = 1;
      for (const { art, obj } of changes) {
        ctx.beginPath();
        for (const path of art.paths) drawPath(ctx, mapPath(path, obj.to));
        ctx.stroke();
      }
    };
}
export function liquid(t: ArtTool, pts: Point[], alt: boolean, widths?: number[]) {
  const changes = deformations(t, pts, alt, widths);
  if (!changes.length) return say('Brush along the selected vector contour', 'Info');
  mutate(() => {
    for (const { obj, art } of changes) install(obj, art);
  });
}
export function reshape(e: PointerEvent, at: At, whole = false) {
  const p = at(e),
    range = readUI().art.pickRange,
    hit = pick(p, 'anchor', targetSize(range) / zoom()),
    t = hit?.target || findPath(p, undefined, range) || (!whole && activePath());
  if (!t) return say('Select a vector path', 'Info');
  // A hit inside the layer's box is not a hit on every subpath. Test the
  // actual fills when more than one closed contour shares a stroke.
  const path =
      hit?.loc.path ??
      (t.paths.length < 2
        ? 0
        : t.paths.findIndex((path) =>
            targetHit({ ...t, paths: [path], art: { ...t.art, live: undefined, paths: [path] } }, p, range)
          )),
    i = Math.max(0, path),
    r = readUI().art.radius;
  choose(t.layer);
  const art = expanded(t);
  dragEdit(e, at, (q) => {
    const delta = minus(q, p),
      next = { ...art, paths: art.paths.slice() };
    const src = art.paths[i];
    if (whole) next.paths[i] = mapPath(src, (a) => t.from(plus(t.to(a), delta)));
    else {
      const path = copy(src);
      let n = 0;
      for (const k of path.knots) {
        const w = Math.max(0, 1 - dist(p, t.to(k.p)) / r);
        if (w) {
          n++;
          k.p = t.from(plus(t.to(k.p), scale(delta, Math.sin(w * Math.PI * 0.5))));
        }
      }
      next.paths[i] = n ? path : mapPath(distort(mapPath(src, t.to), 'warp', [p, q], r, 1, false), t.from);
    }
    install(t, next);
  });
}
