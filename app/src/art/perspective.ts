import { shiftOn, altOn, targetSize } from '@/draw/contact';
import { say } from '@/app/overlays';
import { selectionBounds } from '@/engine/compositor';
import { lockedArt } from '@/flat/context';
import { dist, lerp, minus, plus } from '@/ink/curves';
import type { At } from '@/ink/input';
import { axes, zoom } from '@/ink/targets';
import { clamp } from '@/model/math';
import type { Point } from '@/model/types';
import { cur, scene } from '@/state/access';
import { readUI } from '@/state/editor';
import { mutate } from '@/state/history';
import { convex, corners } from './geometry';
import { dragEdit } from './gestures';
import { artAt, choose } from './layers';
export function grid() {
  const { desk, w, h } = scene();
  return (
    desk?.grid || {
      show: false,
      origin: [w * 0.5, h * 0.82] as Point,
      horizon: h * 0.33,
      left: w * 0.08,
      right: w * 0.92,
      lines: 9,
    }
  );
}
export function changeGrid(v: Partial<ReturnType<typeof grid>>) {
  mutate(() => {
    (scene().desk ??= {}).grid = { ...grid(), ...v };
  });
}
export function perspective(e: PointerEvent, at: At, adjust: boolean) {
  const sc = scene(),
    p = at(e),
    g = grid(),
    r = targetSize(14) / zoom();
  if (adjust) {
    const grip =
      dist([g.left, g.horizon], p) < r
        ? 'left'
        : dist([g.right, g.horizon], p) < r
          ? 'right'
          : Math.abs(g.horizon - p[1]) < r
            ? 'horizon'
            : dist(g.origin, p) < r
              ? 'origin'
              : 'move';
    const edit = (q: Point) => {
      const a = { ...g, show: true },
        [dx, dy] = minus(q, p);
      if (grip === 'left' || grip === 'right') a[grip] = clamp(q[0], 0, sc.w);
      if (grip === 'move' || grip === 'origin') a.origin = plus(g.origin, [dx, dy]);
      if (grip === 'move') {
        a.left += dx;
        a.right += dx;
      }
      if (grip !== 'origin') a.horizon = clamp(g.horizon + dy, 0, sc.h);
      (sc.desk ??= {}).grid = a;
    };
    dragEdit(e, at, edit, () => changeGrid({ show: true, origin: p }));
    return;
  }
  const l = artAt(p) || cur();
  if (
    !l ||
    l.space ||
    lockedArt(sc, l) ||
    !['image', 'shape', 'text', 'vector', 'drawing', 'solid', 'video'].includes(l.type)
  )
    return say('Select a flat object first', 'Info');
  choose(l);
  if (altOn(e))
    return mutate(() => {
      delete l.plane;
    });
  const f = axes(l, sc);
  if (!f) return;
  const box = l.plane?.box || selectionBounds(l),
    src = corners(box).map(f.to);
  const apply = (q: Point) => {
    const right = (readUI().art.plane === 'Right') !== shiftOn(e),
      vp: Point = [right ? g.right : g.left, g.horizon],
      pts = src.map((a) => plus(a, minus(q, p)));
    const near = right ? 0 : 1,
      far = 1 - near,
      len = dist(pts[0], pts[1]);
    const k = clamp(len / Math.max(len, Math.abs(pts[near][0] - vp[0])), 0.06, 0.9);
    pts[far] = lerp(pts[near], vp, k);
    pts[3 - far] = lerp(pts[3 - near], vp, k);
    const local = pts.map(f.from);
    if (convex(local)) l.plane = { box, corners: local };
  };
  dragEdit(e, at, apply, () => mutate(() => apply(p)));
}
