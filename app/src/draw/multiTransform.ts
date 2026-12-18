import { gesture } from '@/app/gesture';
import { say } from '@/app/overlays';
import { corners } from '@/art/geometry';
import { dragBasis, objectMatrix, paintPreview, selectionBounds } from '@/engine/compositor';
import { lockedArt } from '@/flat/context';
import { cancelInk } from '@/ink/input';
import { val } from '@/model/interpolate';
import type { Layer, Point, Scene } from '@/model/types';
import { scene, setValue } from '@/state/access';
import { writable } from '@/state/channels';
import { readUI } from '@/state/editor';
import { begin, commit } from '@/state/history';
import { grips, oppositeGrip } from './box';
import { shiftOn, altOn } from './contact';
import { moveTargets } from './snap';

export function multiBounds(layers: Layer[], sc: Scene, frame: number): Point[] {
  const points: Point[] = [];
  for (const l of layers) {
    const m = objectMatrix(l, frame, sc);
    for (const [x, y] of l.plane?.corners ?? corners(selectionBounds(l, sc, frame)))
      points.push([m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
  }
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  return corners([
    Math.min(...xs),
    Math.min(...ys),
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
  ]);
}

/** Multi-object transforms operate in scene space around one shared anchor.
 * Uniform scaling avoids creating unrepresentable shear on rotated layers. */
export function multiTransformGrip(
  e: PointerEvent,
  id: number,
  at: (ev: PointerEvent) => DOMPoint,
  layers: Layer[]
) {
  const sc = scene(),
    ui = readUI();
  if (id === 9) return;
  if (layers.some((l) => l.space || lockedArt(sc, l)))
    return say('Unlock all selected 2D objects first', 'Info');
  const roots = moveTargets(layers, sc).roots;
  const rotate = id === 8;
  if (
    !roots.length ||
    !roots.every((l) => writable(l, rotate ? ['x', 'y', 'rot'] : ['x', 'y', 'sx', 'sy'], true))
  )
    return;
  const box = multiBounds(layers, sc, ui.frame),
    controls = grips(box, 1);
  const center: Point = [(box[0][0] + box[2][0]) / 2, (box[0][1] + box[2][1]) / 2];
  const fixed = rotate || altOn(e) ? center : controls[oppositeGrip(id)];
  const start = at(e),
    sx = start.x - fixed[0],
    sy = start.y - fixed[1];
  const initial = roots.map((l) => {
    const m = objectMatrix(l, ui.frame, sc),
      inv = dragBasis(l, sc, ui.frame);
    const ax = val(l, 'ax', ui.frame, sc),
      ay = val(l, 'ay', ui.frame, sc);
    return {
      l,
      inv,
      px: m.a * ax + m.c * ay + m.e,
      py: m.b * ax + m.d * ay + m.f,
      x: val(l, 'x', ui.frame, sc),
      y: val(l, 'y', ui.frame, sc),
      sx: val(l, 'sx', ui.frame, sc),
      sy: val(l, 'sy', ui.frame, sc),
      rot: val(l, 'rot', ui.frame, sc),
    };
  });
  if (
    rotate &&
    initial.some(({ inv }) => {
      const a = Math.hypot(inv.a, inv.b),
        b = Math.hypot(inv.c, inv.d);
      return (
        Math.abs(a - b) > 1e-5 * Math.max(a, b, 1) ||
        Math.abs(inv.a * inv.c + inv.b * inv.d) > 1e-5 * Math.max(a * b, 1)
      );
    })
  )
    return say('Multi-rotate cannot preserve objects under non-uniformly scaled or sheared parents.', 'Info');
  let last = Math.atan2(sy, sx),
    total = 0;
  gesture(
    e,
    (_dx, _dy, ev, first) => {
      if (first) begin();
      const q = at(ev),
        vx = q.x - fixed[0],
        vy = q.y - fixed[1];
      let k = 1,
        angle = 0;
      if (rotate) {
        const now = Math.atan2(vy, vx);
        total += Math.atan2(Math.sin(now - last), Math.cos(now - last));
        last = now;
        angle = shiftOn(ev) ? Math.round(total / (Math.PI / 12)) * (Math.PI / 12) : total;
      } else {
        const grip = controls[id],
          gx = grip[0] - fixed[0],
          gy = grip[1] - fixed[1];
        k = 1 + ((q.x - start.x) * gx + (q.y - start.y) * gy) / (gx * gx + gy * gy || 1);
        k = Math.max(0.002, Math.min(100, k));
      }
      const c = Math.cos(angle),
        s = Math.sin(angle);
      for (const item of initial) {
        const x = item.px - fixed[0],
          y = item.py - fixed[1];
        const nx = fixed[0] + k * (c * x - s * y),
          ny = fixed[1] + k * (s * x + c * y);
        const dx = nx - item.px,
          dy = ny - item.py;
        setValue(item.l, 'x', item.x + item.inv.a * dx + item.inv.c * dy);
        setValue(item.l, 'y', item.y + item.inv.b * dx + item.inv.d * dy);
        if (rotate)
          setValue(
            item.l,
            'rot',
            item.rot +
              ((angle * 180) / Math.PI) * (item.inv.a * item.inv.d - item.inv.b * item.inv.c < 0 ? -1 : 1)
          );
        else {
          setValue(item.l, 'sx', item.sx * k);
          setValue(item.l, 'sy', item.sy * k);
        }
      }
      paintPreview(true);
    },
    (changed) => {
      if (changed) commit();
    },
    rotate ? 'rotate' : 'nwse-resize',
    2,
    cancelInk
  );
}
