import { reflections, mirrored } from '@/draw/symmetry';
import { scene } from '@/state/access';
import { snapScene } from '@/draw/snap';
import { constrainedBox, canRule, shiftOn, altOn, targetSize } from '@/draw/contact';
import { meter } from '@/draw/devices';
import { rnd } from '@/model/math';
import { Trail, widthProfile } from '@/draw/trail';
import { dragging, gesture } from '@/app/gesture';
import { say } from '@/app/overlays';
import { invalidate, paintOverlay, paintPreview } from '@/engine/compositor';
import { clamp, copy, last } from '@/model/math';
import type { Point } from '@/model/types';
import { editor, patchUI, readUI } from '@/state/editor';
import { begin, commit, mutate } from '@/state/history';
import {
  addAnchor,
  bendEdge,
  dist,
  freehand,
  minus,
  moveHandle,
  plus,
  scale,
  setSmooth,
  simplify,
  flow,
} from './curves';
import {
  activeTrace,
  append,
  blob,
  create,
  deletePoint,
  finishTrace,
  focusDrawing,
  follow,
  join,
  penTail,
  startJoin,
  style,
  sweep,
} from './edit';
import { constrain, formAt, isBox, recognize } from './figures';
import { forget, preview } from './guide';
import {
  drawingFrame,
  expanded,
  install,
  location,
  pick,
  samePoint,
  zoom,
  type Frame,
  type Hit,
} from './targets';
import { isFigure, isPen, isSweep, penCursor, type InkTool } from './tools';
import type { Art, Knot } from './types';

import { validInk, MAX_KNOTS } from './validate';

/** Cancel an in-flight pointer operation without adding an undo step. */
export function cancelInk() {
  forget();
  if (editor().pending) {
    editor().cancelEdit();
    invalidate();
    paintPreview();
  } else paintOverlay();
}
export type At = (e: PointerEvent) => Point;
export function hoverInk(p: Point, tool: InkTool) {
  if (dragging) return;
  const probe =
    tool === 'insert' ||
    tool === 'remove' ||
    tool === 'anchor' ||
    tool === 'join' ||
    (tool === 'curvature' && !readUI().trace2);
  if (probe || isPen(tool) || isSweep(tool)) {
    preview({
      point: p,
      hit: probe ? pick(p, tool, targetSize(readUI().art.pickRange) / zoom()) : undefined,
    });
  }
}
export function leaveInk() {
  if (!dragging) preview();
}
export function anchorGesture(e: PointerEvent, at: At, tool: InkTool, hit: Hit, direct = false) {
  const { target: t, loc, kind } = hit;
  const pos = t.from(at(e)),
    curvature = tool === 'curvature';
  const original = expanded(t),
    path = original.paths[loc.path];
  let index = loc.knot;
  if (tool === 'remove') return deletePoint(loc);
  const inserted = kind === 'segment' && (tool === 'insert' || curvature);
  if (inserted) {
    if (original.paths.reduce((n, p) => n + p.knots.length, 0) >= MAX_KNOTS)
      return say('This path has reached the anchor limit', 'Info');
    if (hit.t < 0.001 || hit.t > 0.999) return say('Choose a point between two anchors', 'Info');
    index = addAnchor(path, index, hit.t);
  }
  const start = path.knots[index];
  const set = (art: Art) => {
    if (!validInk({ ...t.ink, art })) return;
    install(t, art);
    focusDrawing(t.layer);
    patchUI({ anchor2: location(t, loc.path, index) });
  };
  const drag = (ev: PointerEvent) => {
    const art = copy(original),
      p = art.paths[loc.path],
      k = p.knots[index];
    const point = at(ev);
    const target = t.from(point);
    const delta = minus(target, pos);
    const snap = (q: Point) => t.from(snapScene(t.to(q), ev, hit.p));
    if (kind === 'i' || kind === 'o') {
      const pos = snap(target),
        q = shiftOn(ev) ? constrain(k.p, pos, Math.PI / 12) : pos;
      moveHandle(k, kind, minus(q, k.p), altOn(ev));
    } else if (kind === 'segment' && !inserted) {
      bendEdge(p, index, clamp(hit.t, 0.08, 0.92), delta);
    } else if (altOn(ev) && !curvature) {
      const d = minus(snap(target), start.p);
      k.smooth = true;
      k.o = d;
      k.i = scale(d, -1);
    } else {
      const dest = snap(plus(start.p, delta));
      k.p = shiftOn(ev) && !curvature ? constrain(start.p, dest) : dest;
      if (curvature) {
        k.smooth = !shiftOn(ev);
        flow(p);
      }
    }
    if (readUI().art.feedback && ev.type !== 'pointerup') {
      const world = t.to(k.p),
        side = kind === 'i' || kind === 'o' ? k[kind] : undefined;
      if (side) {
        const handle = t.to(plus(k.p, side));
        meter(
          `Handle ${rnd(dist(world, handle), 1)} px  ·  ${rnd((Math.atan2(handle[1] - world[1], handle[0] - world[0]) * 180) / Math.PI, 1)}°`
        );
      } else if (kind !== 'segment' || inserted)
        meter(`Anchor ${index + 1}   X ${rnd(world[0], 1)}   Y ${rnd(world[1], 1)}`);
    }
    return art;
  };
  forget();
  gesture(
    e,
    (_x, _y, ev, first) => {
      if (first) begin();
      set(drag(ev));
      paintPreview(true);
    },
    (moved, ev) => {
      if (moved) {
        commit();
        follow();
        return;
      }
      if (inserted) {
        if (curvature && shiftOn(ev)) setSmooth(path, index, false);
        mutate(() => set(original));
      } else if (!direct && kind === 'knot' && (curvature || !shiftOn(ev))) {
        const smooth = start.smooth ?? !!(start.i || start.o);
        setSmooth(path, index, curvature && shiftOn(ev) ? false : !smooth);
        mutate(() => set(original));
      } else {
        focusDrawing(t.layer);
        patchUI({ anchor2: loc });
        paintOverlay();
      }
      follow();
    },
    penCursor(tool),
    3,
    cancelInk
  );
}
function penGesture(e: PointerEvent, at: At, tool: 'pen' | 'curvature', frame: Frame) {
  const start = at(e),
    t = activeTrace(),
    tail = penTail(),
    p = t?.paths[0],
    snap = targetSize(readUI().art.pickRange) / zoom();
  if (p && t && p.knots.length >= 3 && dist(start, t.to(p.knots[0].p)) < snap) {
    forget();
    finishTrace(true);
    return;
  }
  if (tail && dist(start, tail.p) < snap * 0.65) {
    forget();
    finishTrace();
    return;
  }
  const origin = shiftOn(e) && tail && tool === 'pen' ? constrain(tail.p, start) : start;
  const knot = (ev: PointerEvent, drag: boolean): Knot => {
    const q = at(ev);
    if (tool === 'curvature') return { p: drag ? q : origin, smooth: !shiftOn(ev) };
    if (!drag) return { p: origin };
    const v = minus(shiftOn(ev) ? constrain(origin, q, Math.PI / 12) : q, origin);
    return { p: origin, smooth: !altOn(ev), o: v, i: altOn(ev) ? undefined : scale(v, -1) };
  };
  preview({ next: knot(e, false) });
  gesture(
    e,
    (_x, _y, ev) => preview({ next: knot(ev, true) }),
    (moved, ev) => {
      preview();
      append(knot(ev, moved), frame);
    },
    penCursor(tool),
    3,
    cancelInk
  );
}
function connectGesture(e: PointerEvent, at: At, hit: Hit, r: number) {
  const first = readUI().join2;
  if (first && !samePoint(first, hit.loc)) {
    forget();
    join(first, hit.loc);
    return;
  }
  gesture(
    e,
    (_x, _y, ev) => {
      const p = at(ev);
      preview({ first: hit.p, point: p, hit: pick(p, 'join', r) });
    },
    (moved, ev) => {
      const next = moved && pick(at(ev), 'join', r);
      forget();
      if (next && !samePoint(hit.loc, next.loc)) join(hit.loc, next.loc);
      else if (first) {
        patchUI({ join2: undefined });
        paintOverlay();
      } else startJoin(hit.loc);
    },
    penCursor('join'),
    3,
    cancelInk
  );
}
// Singular or extremely magnified transforms can put projected points
// outside the fixed-point domain. Leave the document untouched then.
function shapeOperation(fn: () => void) {
  try {
    fn();
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    say('Scale the artwork closer to its original size and try again.', 'Info');
  }
}
function collect(e: PointerEvent, at: At, tool: InkTool, frame?: Frame) {
  const ui = readUI(),
    p = ui.options2;
  const z = zoom(),
    trail = new Trail(e, at(e), ui.art, z);
  let { points: pts, widths: scales } = trail.stroke(false);
  const take = (ev: PointerEvent, final = false) => {
    trail.take(ev, at, final);
    ({ points: pts, widths: scales } = trail.stroke(canRule(tool) && shiftOn(ev)));
  };
  function pencil(local: Point[], closed = false): Art {
    const path = freehand(local, p.smoothing, Math.max(0.001, z * frame!.k), closed);
    const widths = widthProfile(local, scales);
    if (path.closed && widths?.length) widths.at(-1)!.scale = widths[0].scale;
    const paths = [path];
    if (mirrored(tool) && ui.art.mirror !== 'Off') {
      for (const copy of reflections(pts, ui.art.mirror, scene().w, scene().h).slice(1)) {
        paths.push(freehand(copy.map(frame!.from), p.smoothing, Math.max(0.001, z * frame!.k), closed));
      }
    }
    return { kind: tool, paths, widths };
  }
  gesture(
    e,
    (_x, _y, ev) => {
      take(ev);
      const q = at(ev);
      if (isSweep(tool)) return preview({ point: q, trail: pts });
      if (tool === 'shaper' && frame) {
        if (pts.length < 4 || (dist(pts[0], q) * z < 2 && pts.length < 8))
          return preview({ point: q, trail: pts });
        const { form, at: center } = recognize(pts.map(frame.from), p, shiftOn(ev));
        if (ui.art.feedback && ev.type !== 'pointerup')
          meter(`${form.type}  ·  ${rnd(form.width, 1)} × ${rnd(form.height, 1)} px`);
        return preview({
          point: q,
          trail: pts,
          ghost: { frame, center, ink: style({ kind: 'shaper', live: form, paths: [] }) },
        });
      }
      if (!frame) return;
      const art = pencil(pts.map(frame.from));
      if (tool === 'blob') art.kind = 'paintbrush';
      const ink = style(art);
      if (tool === 'blob') ink.art!.profile = 'Round';
      preview({ point: q, ghost: { ink, frame } });
    },
    (moved, ev) => {
      preview();
      if (moved) take(ev, true);
      if (isSweep(tool)) return shapeOperation(() => sweep(simplify(pts, 0.45 / z), tool));
      if (!frame) return;
      const local = pts.map(frame.from);
      if (tool === 'blob') return shapeOperation(() => blob(local, frame, scales));
      if (tool === 'shaper') {
        if (pts.length < 2 || pts.every((q) => dist(pts[0], q) * z < 3)) {
          paintOverlay();
          return;
        }
        const { form, at: center } = recognize(local, p, shiftOn(ev));
        return create({ kind: 'shaper', live: form, paths: [] }, center);
      }
      const loop = p.autoClose && tool === 'pencil' && pts.length > 5 && dist(pts[0], last(pts)) * z < 7;
      create(pencil(local, loop));
    },
    penCursor(tool),
    1,
    cancelInk
  );
}
export function inkDown(e: PointerEvent, at: At, tool: InkTool) {
  const start = at(e),
    ui = readUI(),
    r = targetSize(ui.art.pickRange) / zoom();
  if (isSweep(tool)) return collect(e, at, tool);
  if (['anchor', 'insert', 'remove', 'join'].includes(tool) || (tool === 'curvature' && !ui.trace2)) {
    const hit = pick(start, tool, r);
    if (hit) {
      if (tool === 'join') return connectGesture(e, at, hit, r);
      return anchorGesture(e, at, tool, hit);
    }
    if (tool !== 'curvature') {
      patchUI({ anchor2: undefined, join2: undefined });
      preview();
      return say(
        tool === 'join'
          ? 'Pick an unlocked open endpoint'
          : tool === 'remove'
            ? 'Click an anchor to remove it'
            : 'Click an unlocked vector path',
        'Info'
      );
    }
  }
  const frame = drawingFrame();
  if (!frame) return say('Unlock the group or increase its scale to draw', 'Info');
  if (isPen(tool)) return penGesture(e, at, tool, frame);
  if (isFigure(tool)) {
    const a = frame.from(start),
      size = 68 / Math.max(zoom() * frame.k, 0.01);
    const build = (ev: PointerEvent, drag = true) => {
      const w = ui.options2.tapWidth,
        h = ui.options2.tapHeight;
      const point = frame.from(at(ev));
      if (drag && point[0] === a[0] && point[1] === a[1]) drag = false;
      const b = drag
        ? point
        : plus(a, isBox(tool) ? [w ? w / 2 : size, h ? h / 2 : size * 0.7] : [w || size, 0]);
      const end =
        isBox(tool) && ui.art.aspect !== 'Free' ? constrainedBox(a, b, ui.art.aspect, shiftOn(ev))[1] : b;
      const f = formAt(tool, a, end, ui.options2, shiftOn(ev), drag ? altOn(ev) : isBox(tool));
      const art: Art = { kind: tool, live: f.form, paths: [] };
      return { art, center: f.at };
    };
    gesture(
      e,
      (_x, _y, ev) => {
        const { art, center } = build(ev);
        const f = art.live!;
        if (ui.art.feedback && ev.type !== 'pointerup')
          meter(
            isBox(tool)
              ? `${rnd(f.width, 1)} × ${rnd(f.height, 1)} px`
              : `${rnd(f.width, 1)} px  ·  ${rnd(f.angle, 1)}°`
          );
        preview({ ghost: { ink: style(art), center, frame } });
      },
      (moved, ev) => {
        preview();
        const { art, center } = build(ev, moved);
        create(art, center);
      },
      penCursor(tool),
      3,
      cancelInk
    );
    return;
  }
  collect(e, at, tool, frame);
}
