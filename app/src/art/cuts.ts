import { targetSize } from '@/draw/contact';
import { beforeCut, inheritCut } from '@/surface/uv';
import { say } from '@/app/overlays';
import { boxFor } from '@/engine/compositor';
import { lockedArt } from '@/flat/context';
import { combine, outline } from '@/ink/blob';
import { addAnchor, flatten, lerp, line, mapPath, dist } from '@/ink/curves';
import { erasePath } from '@/ink/sweep';
import { axes, editablePaths, expanded, install, pick, targets, zoom, type Target } from '@/ink/targets';
import { validInk } from '@/ink/validate';
import type { Path } from '@/ink/types';
import { copy, uid } from '@/model/math';
import { prop } from '@/model/tracks';
import type { Layer, Point, Stroke } from '@/model/types';
import { L, cur, scene } from '@/state/access';
import { readUI } from '@/state/editor';
import { mutate } from '@/state/history';
import { tint } from './color';
import { corners, inPolygon, resample, signedArea } from './geometry';
import { choose, findPath, followArt, putPaths, stroke, artAt } from './layers';
import { setting } from './memory';

function duplicate(l: Layer) {
  const b = copy(l),
    sc = scene();
  b.id = uid();
  b.name = l.name + ' · Part';
  sc.layers.splice(sc.layers.indexOf(l), 0, b);
  return b;
}
export function splitPath(src: Path, j: number, t?: number) {
  const p = copy(src);
  if (t != null) {
    if (t > 0.999) j = (j + 1) % p.knots.length;
    else if (t > 0.001) j = addAnchor(p, j, t);
  }
  const a = p.knots;
  if (!p.closed && (j === 0 || j === a.length - 1)) return [];
  const paths = p.closed
    ? [[...a.slice(j), ...a.slice(0, j), copy(a[j])]]
    : [a.slice(0, j + 1), [copy(a[j]), ...a.slice(j + 1)]];
  return paths.map((knots) => {
    delete knots[0].i;
    delete knots.at(-1)!.o;
    return { knots, closed: false };
  });
}
/** Keep animation on the original. Extra pieces of a held drawing stay in
 * that exposure; standalone parts get independent transform controls. */
function separate(t: Target, groups: Path[][], open = false) {
  const art = expanded(t),
    sc = scene(),
    f = readUI().frame,
    { grid, warp } = beforeCut(t.layer, sc, f);
  art.paths = groups[0] || [];
  const w = open ? t.ink.w || readUI().options2.weight : t.ink.w,
    color = open && !t.ink.w ? t.art.fill || t.ink.color : t.ink.color;
  const l = t.layer,
    extra = groups.slice(1);
  const single = (l.cels?.length || 0) <= 1 && (l.drawings?.[t.drawing]?.strokes.length || 1) === 1;
  if (!single) art.paths.push(...extra.flat());
  if (!validInk({ ...t.ink, w, color, art }) && art.paths.length) return;
  install(t, art, { w, color });
  inheritCut(l, sc, f, grid, warp);
  if (single)
    for (const paths of extra.slice(0, 128)) {
      const obj = duplicate(l);
      obj.drawings![t.drawing].strokes[0].art = { ...art, paths };
      inheritCut(obj, sc, f, grid, warp);
    }
}
export function scissors(p: Point) {
  const hit = pick(p, 'anchor', targetSize(readUI().art.pickRange) / zoom());
  if (!hit) return say('Click a segment or anchor to split the path', 'Info');
  const t = hit.target,
    paths = copy(t.paths),
    { path, knot } = hit.loc,
    pieces = splitPath(paths[path], knot, hit.kind === 'segment' ? hit.t : undefined);
  if (!pieces.length) return say('This is already an open endpoint', 'Info');
  paths.splice(path, 1, pieces[0]);
  mutate(() => {
    separate(t, [paths, ...pieces.slice(1).map((p) => [p])], true);
    choose(t.layer);
  }, 'Path split');
}
export function islands(paths: Path[]) {
  const sorted = paths
    .map((p) => ({ p, area: Math.abs(signedArea(flatten(p))) }))
    .sort((a, b) => b.area - a.area);
  const result: Path[][] = [];
  for (const { p } of sorted) {
    const parent = result.find(
      (g) =>
        inPolygon(p.knots[0].p, flatten(g[0])) && !g.slice(1).some((h) => inPolygon(p.knots[0].p, flatten(h)))
    );
    if (parent) parent.push(p);
    else result.push([p]);
  }
  return result;
}
export function cut(trail: Point[], erase = false) {
  const ui = readUI(),
    layer = cur(),
    r = erase ? ui.pen / 2 : 0.55 / zoom();
  if (!erase && layer?.type === 'text' && !lockedArt(scene(), layer)) {
    const f = axes(layer, scene());
    if (!f) return;
    const lines = layer.cut?.map((q) => line(q, true)) || [line(corners(boxFor(layer)), true)];
    const result = combine(lines, outline(trail.map(f.from), r / f.k), true);
    if (result && result.length > 1) {
      const groups = islands(result);
      if (groups.length > 1) {
        mutate(() => {
          for (let i = groups.length - 1; i >= 0; i--) {
            const part = i ? duplicate(layer) : layer;
            part.cut = groups[i].map((p) => flatten(p));
          }
        }, 'Text split · both pieces remain editable');
        return;
      }
    }
    return say('Cut from outside the type bounds through the other side', 'Info');
  }
  const all = editablePaths(),
    selection = all.filter((t) => ui.sel.includes(t.layer.id)),
    items = selection.length && !erase ? selection : all;
  const cuts: { t: Target; groups: Path[][] }[] = [];
  for (const t of items) {
    const closed = t.paths.filter((p) => p.closed),
      open = t.paths.filter((p) => !p.closed);
    const mask = closed.length ? outline(trail.map(t.from), r / Math.max(0.001, t.k)) : [];
    const carved = closed.length ? combine(closed, mask, true) : undefined;
    const pieces = open.flatMap((p) => erasePath(p, trail, r, t.to));
    if (!carved && pieces.length === open.length && pieces.every((p, i) => p === open[i])) continue;
    const fill = carved || closed;
    const groups = erase ? [[...fill, ...pieces]] : [...islands(fill), ...pieces.map((p) => [p])];
    if (groups.length > 128) return say('Too many pieces. Use a shorter cut.', 'Info');
    cuts.push({ t, groups });
  }
  if (!cuts.length)
    return say(
      erase ? 'Brush across a vector shape or outline' : 'Select an object and cut through it',
      'Info'
    );
  mutate(
    () => {
      for (const { t, groups } of cuts.sort((a, b) => b.t.stroke - a.t.stroke)) separate(t, groups);
    },
    erase ? 'Vector artwork erased' : 'Artwork cut'
  );
}
function blend(a: Target, b: Target) {
  const n = readUI().art.steps,
    paths = [a, b].map((t) => mapPath(t.paths[0], t.to)),
    closed = paths.every((p) => p.closed);
  const [x, y] = paths.map((p) =>
    resample(flatten(p), Math.min(400, Math.max(48, ...paths.map((p) => p.knots.length))), p.closed)
  );
  if (closed && signedArea(x) * signedArea(y) < 0) y.reverse();
  if (
    !closed &&
    dist(x[0], y[0]) + dist(x.at(-1)!, y.at(-1)!) > dist(x[0], y.at(-1)!) + dist(x.at(-1)!, y[0])
  )
    y.reverse();
  if (closed) {
    let d = Infinity,
      index = 0;
    for (let j = 0; j < y.length; j++) {
      let sum = 0;
      for (let i = 0; i < x.length; i += 4) sum += dist(x[i], y[(i + j) % y.length]);
      if (sum < d) {
        d = sum;
        index = j;
      }
    }
    y.push(...y.splice(0, index));
  }
  const lines: Stroke[] = [];
  for (let i = 1; i <= n; i++) {
    const u = i / (n + 1),
      fill = closed ? tint(a.art.fill || a.ink.color, b.art.fill || b.ink.color, u) : undefined;
    const s = stroke(
      [
        line(
          x.map((p, j) => lerp(p, y[j], u)),
          closed
        ),
      ],
      fill,
      tint(a.ink.color, b.ink.color, u),
      Math.max(closed ? 0 : 1, a.ink.w * (1 - u) + b.ink.w * u)
    );
    s.alpha = (a.ink.alpha ?? 1) * (1 - u) + (b.ink.alpha ?? 1) * u;
    lines.push(s);
  }
  mutate(() => putPaths(lines, 'Blend', 'Blend'));
  followArt();
}
export function pair(p: Point, along: boolean) {
  const ui = readUI(),
    first = L(ui.art.pair),
    sc = scene(),
    hit = findPath(p),
    active = along ? artAt(p) || hit?.layer : hit?.layer;
  if (!first || lockedArt(sc, first)) {
    if (!active) return say('Pick the first object', 'Info');
    setting({ pair: active.id });
    choose(active);
    say(along ? 'Click a guide path' : 'Click a second vector object', 'Info');
    return;
  }
  const path =
    hit?.layer === first
      ? findPath(
          p,
          editablePaths().filter((t) => t.layer !== first)
        )
      : hit;
  if (!path) return say(along ? 'Select a different guide path' : 'Pick another vector shape', 'Info');
  if (!along) {
    const t = targets(first)[0];
    if (!t) return say('Select two editable paths', 'Info');
    blend(t, path);
  } else {
    if (path.layer.type !== 'vector') return say('Use an editable vector guide', 'Info');
    const contour = pick(p, 'insert', 10 / zoom(), [path])?.loc.path || 0;
    const count = ui.art.steps,
      closed = path.paths[contour].closed;
    mutate(
      () => {
        for (let i = 0; i < count; i++) {
          const obj = duplicate(first);
          obj.name = first.name + ' · ' + (i + 1);
          delete obj.parent;
          delete obj.flatOffset;
          delete obj.offsetMatrix;
          for (const k of ['x', 'y']) {
            delete obj.props[k];
            prop(obj, k).v = 0;
          }
          obj.placement = {
            guide: path.layer.id,
            stroke: path.stroke,
            path: contour,
            align: ui.art.align,
            t: count === 1 ? 0.5 : i / (closed ? count : count - 1),
          };
        }
      },
      'Attached ' + count + ' objects to ' + path.layer.name
    );
  }
  setting({ pair: '' });
}
