import { shiftOn, altOn, targetSize } from '@/draw/contact';
import { moveTargets } from '@/draw/snap';
import { say } from '@/app/overlays';
import { gesture } from '@/app/gesture';
import { $ } from '@/app/dom';
import { paintOverlay, paintPreview, sceneSize, selectionBounds, dragBasis, live } from '@/engine/compositor';
import { lockedArt } from '@/flat/context';
import { dist, flatten, lerp, line, minus, plus, rotate, scale, unit } from '@/ink/curves';
import type { At } from '@/ink/input';
import { axes, drawingFrame, targets, zoom } from '@/ink/targets';
import { clamp, rnd } from '@/model/math';
import { baseValue, val } from '@/model/interpolate';
import { drawn, prop } from '@/model/tracks';
import type { Point, Layer } from '@/model/types';
import { ancestors } from '@/nodes/graph';
import { cur, scene, setValue } from '@/state/access';
import { readUI, patchUI, resetSelection } from '@/state/editor';
import { mutate } from '@/state/history';
import { create } from 'zustand';
import { channels } from './color';
import { angle, center, corners, degrees, inPolygon, inside, rect, signedArea, walk } from './geometry';
import { dragEdit, trace } from './gestures';
import { activePath, artAt, choose, findPath, followArt, newArt, putPaths, stroke } from './layers';
import type { ArtTool } from './catalog';

export const useRuler = create<{ readout: string; pts: Point[] }>(() => ({ readout: '', pts: [] }));
export function rotateView(n: number) {
  patchUI({ viewAngle: rnd(((((n + 180) % 360) + 360) % 360) - 180) });
  sceneSize();
}
export function navigation(e: PointerEvent, at: At, rotateOnly: boolean) {
  const ui = readUI();
  if (rotateOnly) {
    gesture(
      e,
      (dx, _, ev) => {
        const a = ui.viewAngle + dx * 0.6;
        rotateView(shiftOn(ev) ? Math.round(a / 15) * 15 : a);
      },
      () => {},
      'rotate',
      1,
      () => rotateView(ui.viewAngle)
    );
    return;
  }
  trace(e, at, 'box', (pts, _, moved) => {
    const sc = scene(),
      box = rect(pts[0], pts.at(-1)!),
      p = moved ? center(box) : pts[0],
      k = ui.fitScale;
    const a = clamp(
      moved
        ? Math.min(
            ($('stage').clientWidth - 24) / (box[2] * k),
            ($('stage').clientHeight - 24) / (box[3] * k)
          )
        : ui.canvasZoom * (altOn(e) ? 1 / 1.45 : 1.45),
      0.17,
      15
    );
    const delta = rotate(
      scale(minus([sc.w * 0.5, sc.h * 0.5], p), k * (moved ? a : a - ui.canvasZoom)),
      (ui.viewAngle * Math.PI) / 180
    );
    patchUI({
      canvasZoom: a,
      panX: (moved ? 0 : ui.panX) + delta[0],
      panY: (moved ? 0 : ui.panY) + delta[1],
    });
    sceneSize();
    paintPreview();
  });
}
function distanceText(a: Point, b: Point) {
  return `${rnd(dist(a, b), 1)} px   ·   ${rnd(-degrees(angle(a, b)), 1)}°`;
}
function dimension(a: Point, b: Point) {
  const ui = readUI(),
    kind = ui.art.dimension,
    angleMode = kind === 'Angle',
    radius = kind === 'Radius',
    z = zoom(),
    d = minus(b, a),
    len = dist(a, b),
    ang = angle(a, b),
    direction = unit(d),
    normal = rotate(direction, -Math.PI / 2),
    location = lerp(a, b, 0.5),
    offset = scale(normal, 16 / z);
  if (len < 1) return;
  const paths = [line([a, b])],
    tick = Math.min(8 / z, len * 0.23);
  for (const p of radius || angleMode ? [b] : [a, b])
    for (const r of [-0.5, 0.5])
      paths.push(line([p, plus(p, scale(rotate(direction, r), tick * (p === a ? 1 : -1)))]));
  if (angleMode) {
    paths.push(
      line([a, plus(a, [len, 0])]),
      line(Array.from({ length: 49 }, (_, i) => plus(a, rotate([len * 0.44, 0], (ang * i) / 48))))
    );
  }
  const msg = angleMode ? rnd(Math.abs(degrees(ang)), 1) + '°' : (radius ? 'R ' : '') + rnd(len, 1) + ' px';
  const frame = drawingFrame();
  if (!frame) return;
  mutate(() => {
    putPaths([stroke(paths, undefined, ui.ink, Math.min(120, 1.6 / z))], 'Dimension', 'DraftingCompass');
    const l = newArt('text', msg, frame.from(plus(location, offset)));
    l.text = msg;
    l.fill = ui.ink;
    prop(l, 'size').v = clamp(13 / (z * frame.k), 1, 2000);
    prop(l, 'rot').v = degrees(ang) + (Math.abs(ang) > Math.PI / 2 ? 180 : 0);
  });
  followArt();
}
export function ruler(e: PointerEvent, at: At, mark: boolean) {
  trace(
    e,
    at,
    'line',
    (pts, _, moved) => {
      const a = pts[0],
        b = pts.at(-1)!;
      if (mark) {
        if (!moved) {
          const t = findPath(a) || activePath();
          if (t) {
            const box = selectionBounds(t.layer);
            return dimension(t.to(center(box)), t.to([box[0] + box[2], box[1] + box[3] / 2]));
          }
          return say('Drag between two reference points', 'Info');
        }
        return dimension(a, b);
      }
      let readout = `X ${rnd(a[0], 1)}  Y ${rnd(a[1], 1)}  ·  ${distanceText(a, b)}`;
      if (!moved) {
        const t = findPath(a);
        if (t) {
          let area = 0,
            total = 0;
          for (const path of t.paths) {
            const points = flatten(path).map(t.to);
            if (path.closed) area += signedArea(points);
            total += walk(points, path.closed).length;
          }
          readout = `${rnd(total, 1)} px long  ·  ${rnd(Math.abs(area), 1)} px²`;
        }
      }
      useRuler.setState({ readout, pts });
      paintOverlay();
      say(readout, 'Ruler');
    },
    (pts) => ({ label: distanceText(pts[0], pts.at(-1)!) })
  );
}
function appearance(l: Layer) {
  const t = targets(l)[0];
  return {
    fill: t?.art.fill || l.fill,
    color: t?.ink.color || l.strokeColor,
    w: t?.ink.w || val(l, 'stroke'),
    alpha: (t?.ink.alpha ?? 1) * val(l, 'opacity'),
  };
}
export function selectMore(t: ArtTool, e: PointerEvent, at: At) {
  const sc = scene(),
    ui = readUI(),
    p = at(e),
    l = artAt(p, false);
  if (t === 'groupPick') {
    if (!l) return say('Click a layer inside a group', 'Info');
    const stack = [l, ...ancestors(l, sc)],
      index = stack.findIndex((v) => v.id === cur()?.id);
    choose(stack[(index + 1) % stack.length], shiftOn(e));
    followArt();
    return;
  }
  const select = (predicate: (l: Layer) => boolean) => {
    const ids = sc.layers
      .filter(
        (l) =>
          !l.space &&
          drawn(l) &&
          l.type !== 'adjust' &&
          !lockedArt(sc, l) &&
          live(l, ui.frame, sc) &&
          predicate(l)
      )
      .map((l) => l.id);
    const sel =
      shiftOn(e) && altOn(e)
        ? ui.sel.filter((id) => ids.includes(id))
        : altOn(e)
          ? ui.sel.filter((v) => !ids.includes(v))
          : shiftOn(e)
            ? [...new Set([...ui.sel, ...ids])]
            : ids;
    resetSelection();
    patchUI({ sel });
    paintOverlay();
    say(`${sel.length} object${sel.length === 1 ? '' : 's'} selected`, 'MousePointer2');
  };
  if (t === 'lasso')
    return trace(e, at, 'loop', (pts) => {
      select((l) => {
        const f = axes(l, sc);
        if (!f) return false;
        const b = selectionBounds(l);
        return (
          [center(b), ...corners(b)].some((q) => inPolygon(f.to(q), pts)) ||
          targets(l).some((t) => t.paths.some((path) => path.knots.some((k) => inPolygon(t.to(k.p), pts))))
        );
      });
    });
  if (!l) return say('Click an object to match its appearance', 'Info');
  const a = appearance(l),
    opt = ui.art;
  select((o) => {
    const b = appearance(o);
    if (opt.match === 'Opacity') return Math.abs(a.alpha - b.alpha) <= opt.tolerance * 0.3922;
    if (opt.match === 'Width') return Math.abs(a.w - b.w) <= opt.tolerance / 16;
    const edge = opt.match === 'Stroke' || !a.fill,
      x = edge ? a.color : a.fill,
      y = edge ? b.color : b.fill;
    if (!x || !y) return o === l;
    const d = channels(y);
    return channels(x).every((v, i) => Math.abs(v - d[i]) <= opt.tolerance);
  });
}
export function groupDrag(e: PointerEvent, at: At) {
  const l = cur(),
    p = at(e),
    sc = scene();
  if (
    !l ||
    readUI().sel.length > 1 ||
    !['group', 'guide'].includes(l.type) ||
    shiftOn(e) ||
    lockedArt(sc, l) ||
    !live(l, readUI().frame, sc)
  )
    return false;
  const f = axes(l, sc);
  if (!f) return false;
  const box = selectionBounds(l),
    radius = targetSize(10) / zoom();
  if (!inside(box, f.from(p), radius / f.k)) return false;
  const scaleMode = altOn(e);
  const { align } = moveTargets([l], sc);
  const sx = baseValue(l, 'sx', readUI().frame, sc),
    sy = baseValue(l, 'sy', readUI().frame, sc),
    pivot = f.to([0, 0]);
  const inverse = dragBasis(l),
    x = baseValue(l, 'x', readUI().frame, sc),
    y = baseValue(l, 'y', readUI().frame, sc);
  dragEdit(
    e,
    at,
    (q, ev) => {
      const delta = minus(q, p);
      const [dx, dy] = !scaleMode && align ? align(delta, ev) : delta;
      if (scaleMode) {
        const k = altOn(e) ? 1 + (dx * zoom()) / 180 : dist(q, pivot) / Math.max(1, dist(p, pivot));
        setValue(l, 'sx', sx * k);
        setValue(l, 'sy', sy * k);
        return;
      }
      setValue(l, 'x', x + inverse.a * dx + inverse.c * dy);
      setValue(l, 'y', y + inverse.b * dx + inverse.d * dy);
    },
    () => {
      const hit = artAt(p, false);
      if (hit) choose(hit);
    }
  );
  return true;
}
