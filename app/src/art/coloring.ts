import { constrain } from '@/ink/figures';
import { shiftOn, altOn, targetSize } from '@/draw/contact';
import { say } from '@/app/overlays';
import { paintOverlay } from '@/engine/compositor';
import { lockedArt } from '@/flat/context';
import { combine } from '@/ink/blob';
import { bounds, dist, mapPath, plus } from '@/ink/curves';
import type { At } from '@/ink/input';
import {
  disposable,
  dropTarget,
  editablePaths,
  expanded,
  install,
  pick,
  targets,
  zoom,
  type Target,
} from '@/ink/targets';
import type { Path } from '@/ink/types';
import { copy } from '@/model/math';
import type { Point, Stroke } from '@/model/types';
import { scene, chosen } from '@/state/access';
import { readUI, patchUI } from '@/state/editor';
import { mutate } from '@/state/history';
import { paintSpec } from './color';
import { faceAt } from './faces';
import { dragEdit } from './gestures';
import { activePath, choose, findPath, followArt, putPaths, stroke, targetHit, artAt } from './layers';
import { stamps } from './pixel/regions';
import type { Pigment } from './types';

export function colorPath(t: Target, color: string, paint?: Pigment, edge = false) {
  const a = { ...t.art };
  if (edge || !t.paths.some((p) => p.closed))
    install(t, a, { color, w: t.ink.w || readUI().options2.weight });
  else {
    a.fill = color;
    a.paint = paint;
    install(t, a);
  }
}
export function applyInk(color = readUI().ink, edge = false) {
  const layers = chosen().filter((l) => !lockedArt(scene(), l));
  if (!layers.length) return say('Select artwork to recolor', 'Info');
  const ui = readUI(),
    single = ui.tool === 'livePick' && layers.length === 1 ? ui.art.paintPick : undefined;
  mutate(() => {
    for (const l of layers) {
      const list = targets(l).filter(
        (t) => single?.layer !== l.id || single.drawing !== t.drawing || single.stroke === t.stroke
      );
      if (list.length) list.forEach((t) => colorPath(t, color, undefined, edge));
      else if (l.fill) {
        if (edge) l.strokeColor = color;
        else l.fill = color;
      }
    }
  });
}
export function gradientDown(e: PointerEvent, at: At) {
  const p = at(e),
    chosen = activePath(),
    field = chosen?.art.fill && chosen.art.paint;
  const near =
    field && !field.nodes?.length && chosen
      ? (['a', 'b'] as const).find((k) => dist(chosen.to(field[k]), p) * zoom() < targetSize(10))
      : undefined;
  const t = near ? chosen : findPath(p) || chosen;
  if (!t || !t.paths.some((path) => path.closed))
    return say('Choose a closed vector shape for the gradient', 'Info');
  choose(t.layer);
  const ui = readUI(),
    start = near && field ? t.to(field[near === 'a' ? 'b' : 'a']) : p;
  const apply = (q: Point) => {
    const end = t.from(q);
    if (near && field) {
      const next = { ...field, [near]: end };
      colorPath(t, next.first, next);
    } else colorPath(t, ui.ink, paintSpec(ui.art.gradient, t.from(p), end, ui.ink, ui.art.secondary));
  };
  dragEdit(
    e,
    at,
    (q, ev) => apply(shiftOn(ev) ? constrain(start, q, Math.PI / 12) : q),
    () => {
      if (near && field) {
        const next = { ...field, [near === 'a' ? 'first' : 'last']: ui.ink };
        mutate(() => colorPath(t, next.first, next));
      } else mutate(() => apply(t.to(plus(t.from(p), [Math.max(1, bounds(t.paths)[2] / 2), 0]))));
    }
  );
}
export function meshDown(e: PointerEvent, at: At) {
  const p = at(e),
    t = findPath(p) || activePath();
  if (!t || !t.paths.some((p) => p.closed)) return say('Click inside a filled vector shape', 'Info');
  choose(t.layer);
  const a = t.from(p),
    ui = readUI(),
    [x, y, w, h] = bounds(t.paths),
    fill = t.art.fill || ui.art.secondary;
  const field = copy(t.art.paint || paintSpec('Linear', [x, y], [x + w, y + h], fill, fill));
  const nodes = (field.nodes ??= []),
    idx = nodes.findIndex((n) => dist(t.to(n.p), p) * zoom() < targetSize(11));
  if (altOn(e) && idx >= 0) {
    nodes.splice(idx, 1);
    return mutate(() => colorPath(t, fill, field));
  }
  if (idx < 0 && nodes.length >= 48) return say('A mesh supports 48 color nodes', 'Info');
  const set = (q: Point, moved: boolean) => {
    const next = copy(field);
    next.nodes![idx < 0 ? nodes.length : idx] = {
      p: t.from(q),
      color: idx >= 0 && moved ? nodes[idx].color : ui.ink,
    };
    colorPath(t, fill, next);
  };
  dragEdit(
    e,
    at,
    (q) => set(q, true),
    () => mutate(() => set(t.to(a), false))
  );
}
export function buildShapes(pts: Point[], alt: boolean) {
  const all = editablePaths().filter((t) => t.paths.some((p) => p.closed) && !t.art.symbol);
  const selected = all.filter((t) => readUI().sel.includes(t.layer.id));
  const order: Target[] = [];
  if (pts.length > 1 || selected.length < 2) {
    stamps(pts, Math.max(0.5, 4 / zoom()), (p) => {
      for (const t of all) if (!order.includes(t) && targetHit(t, p, 1)) order.push(t);
    });
  } else order.push(...selected);
  if (order.length < 2) return say('Drag across overlapping vector shapes, or select two first.', 'Info');
  const lead = order[0],
    remove: Target[] = [];
  let paths = lead.paths;
  for (const next of order.slice(1)) {
    if (
      next.layer === lead.layer ||
      !disposable(next.layer, scene()) ||
      next.layer.folder !== lead.layer.folder ||
      (next.layer.drawings?.[next.drawing]?.strokes?.length || 0) > 1
    )
      continue;
    const merged = combine(
      paths,
      next.paths.map((p) => mapPath(p, (q) => lead.from(next.to(q)))),
      alt
    );
    if (merged) {
      paths = merged;
      remove.push(next);
    }
  }
  if (!remove.length) return say('Use overlapping, unanimated shapes in one group', 'Info');
  mutate(
    () => {
      const art = expanded(lead);
      art.paths = paths;
      if (!art.fill) art.fill = readUI().ink;
      install(lead, art);
      remove.forEach(dropTarget);
      choose(lead.layer);
    },
    alt ? 'Subtracted shapes' : 'Merged shapes'
  );
}
export const filledFace = (paths: Path[]): Stroke => {
  const ui = readUI(),
    s = stroke(paths, ui.ink),
    [x, y, w, h] = bounds(paths);
  s.art!.face = true;
  if (ui.art.fill !== 'Color')
    s.art!.paint =
      ui.art.fill === 'Gradient'
        ? paintSpec(ui.art.gradient, [x, y], [x + w, y + h], ui.ink, ui.art.secondary)
        : paintSpec(ui.art.pattern, [x, y], [x + Math.max(4, ui.pen), y], ui.ink, ui.art.secondary);
  return s;
};
export function livePaint(p: Point, select: boolean, extend: boolean) {
  const items = editablePaths(),
    hit = pick(p, 'insert', 5 / zoom(), items);
  if (select) {
    const item = hit?.target || findPath(p, items);
    if (!item) return say('Click a painted face or edge', 'Info');
    choose(item.layer, extend);
    const edge = !!hit && !!item.ink.w;
    patchUI({
      ink: edge ? item.ink.color : item.art.fill || item.ink.color,
      art: {
        ...readUI().art,
        paintPick: { layer: item.layer.id, drawing: item.drawing, stroke: item.stroke, edge },
      },
    });
    paintOverlay();
    return;
  }
  const selection = items.filter((t) => readUI().sel.includes(t.layer.id));
  const candidates = selection.length > 1 ? selection : items.filter((t) => !t.art.symbol);
  try {
    const face = faceAt(
      candidates.flatMap((t) => t.paths.map((path) => mapPath(path, t.to))),
      p
    );
    if (!face.length) {
      if (hit) return mutate(() => colorPath(hit.target, readUI().ink, undefined, true));
      return say('Click a bounded face, or select just its boundary paths.', 'Info');
    }
    const top = artAt(p, false);
    if (top && !lockedArt(scene(), top)) {
      const target = targets(top)[0];
      if (target?.art.face) {
        const s = filledFace(face.map((path) => mapPath(path, target.from)));
        return mutate(() => {
          install(target, s.art!, s);
          choose(top);
        });
      }
    }
    mutate(() => putPaths([filledFace(face)], 'Paint face', 'PaintBucket'));
    followArt();
  } catch (err) {
    say((err as Error).message, 'Info');
  }
}
