import { say } from '@/app/overlays';
import { paintOverlay } from '@/engine/compositor';
import { drawingOwner, lockedArt } from '@/flat/context';
import { addArt, makeDrawGroup } from '@/flat/draw';
import { copy, last, pad } from '@/model/math';
import { prop } from '@/model/tracks';
import type { Layer, Point, Stroke } from '@/model/types';
import { cur, scene } from '@/state/access';
import { patchUI, readUI, selectLayer } from '@/state/editor';
import { mutate } from '@/state/history';
import { scrollToLayer } from '@/timeline/viewport';
import { combine, outline, pressureOutline } from './blob';
import { bounds, connect, flow, mapKnot, mapPath, minus, removeAnchor } from './curves';
import { erasePath, smoothPath } from './sweep';
import {
  disposable,
  dropTarget,
  editablePaths,
  expanded,
  install,
  locate,
  samePoint,
  sameStroke,
  targets,
  zoom,
  type Frame,
  type Target,
} from './targets';
import { isBrush, isSolid, tools, type InkTool } from './tools';
import type { Art, Knot, Location, Path } from './types';
import { validInk } from './validate';

export function style(art: Art): Stroke {
  const ui = readUI(),
    p = ui.options2,
    solid = isSolid(art.live?.type || art.kind),
    filled = solid && p.solid;
  const blob = art.kind === 'blob';
  const width =
    blob || art.live?.type === 'flare' ? 0 : isBrush(art.kind) ? ui.pen : !filled || p.outline ? p.weight : 0;
  return {
    w: width,
    alpha: ui.brushOpacity / 100,
    color: filled ? p.edge : ui.ink,
    pts: [],
    art: {
      ...art,
      fill: filled || blob ? ui.ink : undefined,
      // Any stroke with width can carry a brush profile — pen strokes,
      // pencil outlines and closed-shape strokes included (the renderer
      // already suppresses end tapers on closed paths).
      profile: width > 0 ? p.profile : undefined,
    },
  };
}
export function focusDrawing(l: Layer) {
  if (cur() !== l) selectLayer(l.id);
  patchUI({ section: 'drawing', drawAs: 'vector', rigLayer: undefined });
}
export function follow() {
  const l = cur();
  if (l) scrollToLayer(l.id);
}
const error = () => say('Path too complex. Try a shorter gesture.', 'Info');
function checked(t: Target, art: Art) {
  return !art.paths.length || validInk({ ...t.ink, art });
}
/** Center a new path without changing the artwork's position in its group. */
function center(paths: Path[]) {
  const [x, y, w, h] = bounds(paths),
    p: Point = [x + w / 2, y + h / 2];
  for (const path of paths) for (const k of path.knots) k.p = minus(k.p, p);
  return p;
}
export function create(art: Art, position?: Point, continuePen = false) {
  const sc = scene(),
    active = cur(),
    ui = readUI(),
    f = ui.frame;
  const g = drawingOwner(sc, active);
  if (g && lockedArt(sc, g)) return say('Unlock this group before drawing', 'Lock');
  const stroke = style(art);
  if (!validInk(stroke)) return error();
  const at = position || center(art.paths);
  mutate(() => {
    const group = g || makeDrawGroup(sc, 'vector', f, active);
    const l = addArt(sc, group, 'vector', f);
    const label = tools[art.live?.type || art.kind].name;
    let i = 1;
    const names = new Set(sc.layers.map((o) => o.name));
    while (names.has(`${label} ${pad(i)}`)) i++;
    l.name = `${label} ${pad(i)}`;
    l.icon =
      art.kind === 'paintbrush' || art.kind === 'blob'
        ? 'Brush'
        : art.live
          ? 'Shapes'
          : art.kind === 'pencil'
            ? 'Pencil'
            : 'PenTool';
    if (art.live) l.color = '#56cfc2';
    if (art.kind === 'blob' || art.kind === 'paintbrush') l.color = '#c69af8';
    prop(l, 'x').v += at[0];
    prop(l, 'y').v += at[1];
    l.drawings![1].strokes.push(stroke);
    focusDrawing(l);
    if (continuePen) patchUI({ trace2: { layer: l.id, drawing: 1 } });
  });
  follow();
}
export function activeTrace() {
  const tr = readUI().trace2,
    l = cur();
  if (!tr || 'start' in tr || !l || l.id !== tr.layer || lockedArt(scene(), l)) return;
  const t = targets(l)[0];
  if (
    t &&
    t.drawing === tr.drawing &&
    t.paths.length === 1 &&
    !t.paths[0].closed &&
    t.paths[0].knots.length >= 2
  )
    return t;
}
export function finishTrace(close = false) {
  const ui = readUI(),
    t = activeTrace();
  const done = () => patchUI({ trace2: undefined, join2: undefined, anchor2: undefined });
  if (close && t) {
    if (t.paths[0].knots.length < 3) return say('Add a third point to close the path', 'Info');
    mutate(() => {
      const art = expanded(t),
        path = art.paths[0];
      path.closed = true;
      if (ui.tool === 'curvature') flow(path);
      install(t, art);
      done();
    });
  } else {
    done();
    paintOverlay();
  }
}
export function append(k: Knot, frame: Frame) {
  const ui = readUI(),
    tr = ui.trace2,
    auto = ui.tool === 'curvature';
  if (!tr) {
    patchUI({ trace2: { start: k } });
    paintOverlay();
    return;
  }
  if ('start' in tr) {
    const path: Path = { closed: false, knots: [tr.start, k].map((p) => mapKnot(p, frame.from)) };
    if (auto) flow(path);
    return create({ kind: auto ? 'curvature' : 'pen', paths: [path] }, undefined, true);
  }
  const t = activeTrace();
  if (!t) return finishTrace();
  const art = expanded(t),
    p = art.paths[0];
  p.knots.push(mapKnot(k, t.from));
  if (auto) flow(p);
  if (!checked(t, art)) return error();
  mutate(() => {
    const l = t.layer;
    if (
      !tr.resumed &&
      disposable(l, scene()) &&
      !l.flatOffset &&
      !l.props.rot?.v &&
      !l.props.skew?.v &&
      (l.props.sx?.v ?? 100) === 100 &&
      (l.props.sy?.v ?? 100) === 100
    ) {
      const delta = center(art.paths);
      prop(l, 'x').v += delta[0];
      prop(l, 'y').v += delta[1];
    }
    install(t, art);
    patchUI({ anchor2: undefined });
  });
}
export function deletePoint(loc: Location) {
  const t = locate(loc);
  if (!t) return;
  const art = expanded(t);
  if (!removeAnchor(art.paths[loc.path], loc.knot))
    return say('Keep at least two points. Use Path Eraser to cut a line.', 'Info');
  const open = !art.paths[loc.path].closed;
  mutate(() => {
    install(
      t,
      art,
      open && t.ink.w === 0 ? { color: art.fill || t.ink.color, w: readUI().options2.weight } : {}
    );
    focusDrawing(t.layer);
    patchUI({ anchor2: undefined });
  });
  follow();
}
function openEnd(t: Target, l: Location) {
  const p = t.paths[l.path];
  return !p.closed && (l.knot === 0 || l.knot === p.knots.length - 1);
}
export function join(a: Location, b: Location) {
  const t = locate(a),
    u = locate(b),
    sc = scene();
  if (!t || !u || !openEnd(t, a) || !openEnd(u, b) || samePoint(a, b))
    return say('Pick two different open ends', 'Info');
  const art = expanded(t),
    same = sameStroke(a, b);
  const path = art.paths[a.path];
  if (same && a.path === b.path) {
    if (path.knots.length < 3) return say('A closed path needs at least three anchors', 'Info');
    path.closed = true;
  } else {
    if (!same && t.layer !== u.layer) {
      if (t.layer.folder !== u.layer.folder) return say('Keep both paths in the same group', 'Info');
      if (!disposable(u.layer, sc) || u.layer.in !== t.layer.in || u.layer.out !== t.layer.out)
        return say('Use two paths with matching timing. The second must be unlinked and unanimated.', 'Info');
    }
    const other = mapPath(u.paths[b.path], (q) => t.from(u.to(q)));
    art.paths[a.path] = connect(path, a.knot === 0, other, b.knot !== 0);
    if (same) art.paths.splice(b.path, 1);
  }
  if (!checked(t, art)) return error();
  mutate(
    () => {
      install(t, art);
      if (!same) {
        const donor = expanded(u);
        donor.paths.splice(b.path, 1);
        if (donor.paths.length) install(u, donor);
        else dropTarget(u);
      }
      focusDrawing(t.layer);
      patchUI({ join2: undefined, anchor2: undefined });
    },
    same && a.path === b.path ? 'Path closed' : 'Paths joined'
  );
  follow();
}
export function startJoin(loc: Location) {
  const t = locate(loc);
  if (!t) return;
  focusDrawing(t.layer);
  patchUI({ join2: loc });
  paintOverlay();
  follow();
}
/** Merge only overlapping filled contours in the active group. A disjoint
 * dab, a different color, or protected artwork remains a separate object. */
export function blob(pts: Point[], frame: Frame, widths?: number[]) {
  const sc = scene(),
    ui = readUI(),
    group = drawingOwner(sc, cur());
  let ink = pressureOutline(pts, ui.pen / 2, widths);
  if (!ink.length) return;
  const matched: Target[] = [];
  const candidates = !ui.options2.mergeBlob
    ? []
    : editablePaths().filter((t) => {
        const l = t.layer;
        // Respect group isolation, including the sibling space of a selected Q-shape.
        if (
          group
            ? l.folder !== group.id
            : !(cur()?.type === 'shape' || cur()?.type === 'vector') || l.folder !== cur()?.folder
        )
          return false;
        return (
          t.art.fill?.toLowerCase() === ui.ink.toLowerCase() &&
          (t.ink.alpha ?? 1) === ui.brushOpacity / 100 &&
          t.paths.every((p) => p.closed) &&
          (!l.drawings || l.drawings[t.drawing]?.strokes.length === 1) &&
          (l.props.opacity?.v ?? 100) === 100 &&
          disposable(l, sc)
        );
      });
  // A union can make a previously disjoint candidate touch the growing blob.
  for (let i = 0; i < candidates.length;) {
    const t = candidates[i++],
      l = t.layer,
      master = matched[0];
    if (master && (master.layer.in !== l.in || master.layer.out !== l.out)) continue;
    if (master && t.ink.w && (master.ink.w !== t.ink.w || master.ink.color !== t.ink.color)) continue;
    const other = t.paths.map((p) => mapPath(p, (q) => frame.from(t.to(q))));
    const result = combine(ink, other);
    if (result?.length) {
      ink = result;
      matched.push(t);
      candidates.splice(i - 1, 1);
      i = 0;
    }
  }
  if (!matched.length) return create({ kind: 'blob', paths: ink });
  const [first, ...more] = matched;
  const art: Art = {
    kind: 'blob',
    fill: ui.ink,
    paths: ink.map((p) => mapPath(p, (q) => first.from(frame.to(q)))),
  };
  if (!checked(first, art)) return error();
  mutate(() => {
    install(first, art);
    for (const t of more) dropTarget(t);
    focusDrawing(first.layer);
  });
  follow();
}
export function sweep(pts: Point[], tool: InkTool) {
  const sc = scene(),
    active = cur(),
    g = drawingOwner(sc, active);
  const p = readUI().options2,
    r = p.reach / zoom(),
    smooth = tool === 'smooth';
  const changes: { t: Target; art: Art }[] = [];
  let cut: Path[] | undefined;
  for (const t of editablePaths()) {
    if (g && drawingOwner(sc, t.layer) !== g) continue;
    const original = t.paths;
    let paths: Path[];
    if (!smooth && t.art.fill && original.every((p) => p.closed)) {
      cut ??= outline(pts, r);
      const result = combine(
        original,
        cut.map((p) => mapPath(p, t.from)),
        true
      );
      if (!result) continue;
      paths = result;
    } else {
      paths = smooth
        ? original.map((path) => smoothPath(path, pts, r, p.intensity, t.to))
        : original.flatMap((path) => erasePath(path, pts, r, t.to));
      if (paths.length === original.length && paths.every((v, j) => v === original[j])) continue;
    }
    const art: Art = { ...t.art, paths, live: undefined };
    if (!checked(t, art)) return error();
    changes.push({ t, art });
  }
  if (!changes.length)
    return say(
      smooth ? 'Brush over the anchor points of a curve' : 'Brush over an unlocked vector path',
      'Info'
    );
  const selected = changes[0].t.layer;
  mutate(() => {
    // A fully erased stroke may remove an array entry. Process back to front.
    for (const item of changes.reverse()) install(item.t, item.art);
    focusDrawing(selected);
    patchUI({ anchor2: undefined });
  });
  follow();
}
export function toggleClosed() {
  const l = cur();
  if (!l || lockedArt(scene(), l)) return;
  const t = targets(l)[0];
  if (!t || t.art.live || t.paths.length !== 1) return;
  const art = copy(t.art),
    p = art.paths[0];
  if (p.knots.length < 3) return;
  p.closed = !p.closed;
  mutate(() => {
    if (!p.closed && !t.ink.w) {
      t.ink.w = readUI().options2.weight;
      t.ink.color = art.fill || t.ink.color;
    }
    install(t, art);
    patchUI({ trace2: undefined });
  });
}
export function penTail(): Knot | undefined {
  const tr = readUI().trace2;
  if (!tr) return;
  if ('start' in tr) return tr.start;
  const t = activeTrace();
  if (t) return mapKnot(last(t.paths[0].knots), t.to);
}
