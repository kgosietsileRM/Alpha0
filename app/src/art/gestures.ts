import { Trail } from '@/draw/trail';
import { canRule, constrainedBox, boxTools, shiftOn, altOn, marquee } from '@/draw/contact';
import { constrain } from '@/ink/figures';
import { rnd } from '@/model/math';
import type { Ctx } from '@/engine/types';
import { readUI } from '@/state/editor';
import { gesture } from '@/app/gesture';
import { paintOverlay, paintPreview } from '@/engine/compositor';
import { cancelInk, type At } from '@/ink/input';
import { dist } from '@/ink/curves';
import { zoom, type Frame } from '@/ink/targets';
import type { Point } from '@/model/types';
import { begin, commit } from '@/state/history';
import { editor } from '@/state/editor';
import { corners, rect } from './geometry';
export interface Ghost {
  pts: Point[];
  kind: 'line' | 'path' | 'loop' | 'box' | 'oval' | 'stamp' | 'quad';
  boundary?: Point[];
  label?: string;
  radius?: number;
  color?: string;
  paint?: (c: Ctx) => void;
}
export let ghost: Ghost | undefined;
export function preview(g?: Ghost) {
  ghost = g;
  paintOverlay();
}
export function trace(
  e: PointerEvent,
  at: At,
  kind: Ghost['kind'],
  done: (pts: Point[], ev: PointerEvent, moved: boolean, widths: number[]) => unknown,
  extra?: (pts: Point[], ev: PointerEvent, widths: number[]) => Partial<Ghost>,
  // A rotated group's local rectangle is not an axis-aligned scene box.
  // Constrain and measure in the same space used by the committing action.
  local?: Pick<Frame, 'from' | 'to'> | false
) {
  const p = at(e),
    ui = readUI(),
    t = ui.tool;
  const ink = new Trail(e, p, ui.art, zoom(), t === 'pxPencil');
  let widths = ink.widths;
  const make = (ev: PointerEvent, final = false) => {
    const q = at(ev);
    if (kind === 'box' || kind === 'oval') {
      if (boxTools.includes(t) && local !== false) {
        const selection = marquee(t);
        const pair = constrainedBox(
          local ? local.from(p) : p,
          local ? local.from(q) : q,
          ui.art.aspect,
          !selection && shiftOn(ev),
          selection ? ui.art.fromCenter : altOn(ev)
        );
        return local ? pair.map(local.to) : pair;
      }
      return [p, q];
    }
    if (kind === 'line')
      return [
        p,
        shiftOn(ev) && ['gradient', 'bucket', 'measure', 'dimension'].includes(t)
          ? constrain(p, q, Math.PI / 12)
          : q,
      ];
    ink.take(ev, at, final);
    const stroke = ink.stroke(canRule(t) && shiftOn(ev));
    widths = stroke.widths;
    return stroke.points;
  };
  const show = (pts: Point[], ev: PointerEvent) => {
    const g: Ghost = { kind, pts, ...extra?.(pts, ev, widths) };
    if (local && (kind === 'box' || kind === 'oval') && pts.length > 1) {
      const box = rect(local.from(pts[0]), local.from(pts.at(-1)!)),
        [x, y, w, h] = box;
      const edge =
        kind === 'box'
          ? corners(box)
          : Array.from({ length: 80 }, (_, j): Point => {
              const a = (j * Math.PI) / 40;
              return [x + (w * (1 + Math.cos(a))) / 2, y + (h * (1 + Math.sin(a))) / 2];
            });
      g.boundary = edge.map(local.to);
      if (ui.art.feedback && !g.label) g.label = `${Math.round(w)} × ${Math.round(h)} px`;
    }
    if (!g.label && ui.art.feedback && g.pts.length > 1) {
      const a = g.pts[0],
        b = g.pts.at(-1)!;
      if (g.kind === 'box' || g.kind === 'oval')
        g.label = `${Math.round(Math.abs(a[0] - b[0]))} × ${Math.round(Math.abs(a[1] - b[1]))} px`;
      if (g.kind === 'line')
        g.label = `${rnd(dist(a, b), 1)} px  ·  ${rnd((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI, 1)}°`;
    }
    preview(g);
  };
  if (kind === 'stamp') show([p], e);
  gesture(
    e,
    (_x, _y, ev) => show(make(ev), ev),
    (moved, ev) => {
      const pts = moved ? make(ev, true) : [p];
      preview();
      done(pts, ev, moved, widths);
    },
    'crosshair',
    kind === 'stamp' || kind === 'path' ? 0.4 : e.pointerType === 'touch' ? 2.2 : 1,
    () => preview()
  );
}
export function dragEdit(
  e: PointerEvent,
  at: At,
  drag: (q: Point, ev: PointerEvent) => void,
  tap?: () => void,
  finish?: () => void
) {
  gesture(
    e,
    (_dx, _dy, ev, first) => {
      if (first) begin();
      drag(at(ev), ev);
      paintPreview(true);
    },
    (moved, ev) => {
      if (!moved) {
        tap?.();
        return;
      }
      if (editor().pending) {
        drag(at(ev), ev);
        commit();
        finish?.();
      }
    },
    'move',
    2,
    cancelInk
  );
}
export function ghostPath(g: Ghost) {
  return g.kind === 'box' ? corners(rect(g.pts[0], g.pts.at(-1)!)) : g.pts;
}
