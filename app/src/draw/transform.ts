import { gesture } from '@/app/gesture';
import { writable } from '@/state/channels';
import { corners } from '@/art/geometry';
import { dragBasis, live, objectMatrix, paintPreview, selectionBounds } from '@/engine/compositor';
import { lockedArt } from '@/flat/context';
import { minus } from '@/ink/curves';
import { cancelInk } from '@/ink/input';
import { zoom } from '@/ink/targets';
import { val } from '@/model/interpolate';
import { rnd } from '@/model/math';
import type { Point } from '@/model/types';
import { cur, scene, setValue } from '@/state/access';
import { patchUI, readUI } from '@/state/editor';
import { begin, commit } from '@/state/history';
import { grips, oppositeGrip, gripCursor, gripScale } from './box';
import { shiftOn, altOn } from './contact';
import { meter } from './devices';
import { snapScene, selectable } from './snap';
import { multiTransformGrip } from './multiTransform';

/** Grips are addressed explicitly. A pointer anywhere else — including the
 * pivot in normal Select mode — can still move the selected object. */
export function transformGrip(e: PointerEvent, id: number, at: (ev: PointerEvent) => DOMPoint) {
  const l = cur(),
    sc = scene(),
    ui = readUI();
  if (!l || l.space || lockedArt(sc, l) || !live(l, ui.frame, sc) || ui.tool !== 'select') return;
  if (ui.sel.length > 1) {
    const solo = sc.layers.some((o) => o.solo && o.type !== 'audio' && o.type !== 'camera');
    const layers = ui.sel
      .map((id) => sc.layers.find((o) => o.id === id))
      .filter((o): o is NonNullable<typeof o> => !!o && selectable(o, sc, ui.frame, solo));
    if (layers.length > 1) return multiTransformGrip(e, id, at, layers);
  }
  const pivot = id === 9,
    rotate = id === 8,
    centered = altOn(e);
  const keys = rotate
    ? ['rot']
    : pivot
      ? ['ax', 'ay', 'x', 'y']
      : [
          ...(id === 4 || id === 6 ? [] : ['sx']),
          ...(id === 5 || id === 7 ? [] : ['sy']),
          ...(centered ? [] : ['x', 'y']),
        ];
  if (!writable(l, keys, true)) return;
  const m = objectMatrix(l),
    inv = m.inverse(),
    basis = dragBasis(l),
    local = basis.multiply(m),
    p = at(e),
    start = p.matrixTransform(inv);
  if (!Number.isFinite(start.x + start.y)) return;
  const get = (k: string) => val(l, k, ui.frame, sc);
  const x = get('x'),
    y = get('y'),
    sx = get('sx'),
    sy = get('sy'),
    rot = get('rot'),
    ax = get('ax'),
    ay = get('ay');
  const box = l.plane?.corners || corners(selectionBounds(l)),
    points = grips(box, 1),
    startGrip = points[id];
  const anchor: Point = [ax, ay],
    fixed = centered ? anchor : points[oppositeGrip(id)],
    geometry = grips(
      box.map(([x, y]): Point => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]),
      zoom()
    );
  const cursor = gripCursor(id, geometry[oppositeGrip(id)], geometry[id], ui.viewAngle);
  const origin = new DOMPoint(ax, ay).matrixTransform(m);
  const center = origin.matrixTransform(basis);
  const arg = (pt: DOMPoint) => {
    const q = pt.matrixTransform(basis);
    return (Math.atan2(q.y - center.y, q.x - center.x) * 180) / Math.PI;
  };
  let past = arg(p),
    total = 0;
  const moveBy = (dx: number, dy: number) => {
    setValue(l, 'x', x + local.a * dx + local.c * dy);
    setValue(l, 'y', y + local.b * dx + local.d * dy);
  };
  const label = (s: string) => {
    if (ui.art.feedback) meter(s);
  };
  gesture(
    e,
    (_dx, _dy, ev, first) => {
      if (first) {
        begin();
        patchUI({ prop: rotate ? 'rot' : pivot ? 'ax' : 'sx' });
      }
      const q = at(ev);
      // The grab may be a few pixels away from the center of the grip.
      // Snap the actual pivot while leaving the artwork stationary.
      if (pivot && (ui.art.snapNearby || ui.art.snapPoints)) {
        const snapped = snapScene([origin.x + q.x - p.x, origin.y + q.y - p.y], ev);
        q.x = snapped[0] + p.x - origin.x;
        q.y = snapped[1] + p.y - origin.y;
      }
      const v = q.matrixTransform(inv),
        dx = v.x - start.x,
        dy = v.y - start.y;
      if (rotate) {
        const a = arg(q);
        total += ((a - past + 540) % 360) - 180;
        past = a;
        const n = rot + (shiftOn(ev) ? Math.round(total / 15) * 15 : total);
        setValue(l, 'rot', n);
        label(`Rotation ${rnd(n, 1)}°`);
      } else if (pivot) {
        setValue(l, 'ax', ax + dx);
        setValue(l, 'ay', ay + dy);
        moveBy(dx, dy);
        label(`Pivot ${rnd(ax + dx, 1)} · ${rnd(ay + dy, 1)} px`);
      } else {
        const [rx, ry] = gripScale(
          minus(startGrip, fixed),
          [dx, dy],
          id,
          l.unlink ? shiftOn(ev) : !shiftOn(ev)
        );
        if (id !== 4 && id !== 6) setValue(l, 'sx', rx * sx);
        if (id !== 5 && id !== 7) setValue(l, 'sy', ry * sy);
        if (!centered) moveBy((1 - rx) * (fixed[0] - ax), (1 - ry) * (fixed[1] - ay));
        label(`Scale ${rnd(rx * sx, 1)} × ${rnd(ry * sy, 1)} %`);
      }
      paintPreview(true);
    },
    (changed) => {
      meter();
      if (changed) commit();
    },
    cursor,
    2,
    () => {
      meter();
      cancelInk();
    }
  );
}
