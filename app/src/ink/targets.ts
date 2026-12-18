import { driven, layerAt, liveNumber } from '@/nodes/runtime';
import { drawingOwner, lockedArt } from '@/flat/context';
import { live, localTime, objectMatrix, rigPlane } from '@/engine/compositor';
import { makeLayer } from '@/model/factory';
import { val } from '@/model/interpolate';
import { copy } from '@/model/math';
import type { Layer, Point, Scene, Stroke } from '@/model/types';
import { celAt, cur, scene } from '@/state/access';
import { editFrame, readUI, workingProject } from '@/state/editor';
import {
  bezier,
  dist,
  edge,
  line,
  onCubic,
  plus,
  point,
  segments,
  upgradeStroke,
  type Projector,
} from './curves';
import { box, ellipse, pathsFor } from './figures';
import type { Art, Location, Path } from './types';
import type { InkTool } from './tools';

export interface Frame {
  to: Projector;
  from: Projector;
  k: number;
  matrix?: DOMMatrix;
}
export interface Target extends Frame {
  layer: Layer;
  drawing: number;
  stroke: number;
  ink: Stroke;
  art: Art;
  paths: Path[];
}
export interface Hit {
  target: Target;
  loc: Location;
  kind: 'knot' | 'segment' | 'i' | 'o';
  d: number;
  t: number;
  p: Point;
}
export const zoom = () => Math.max(0.0001, readUI().fitScale * readUI().canvasZoom);
export function axes(l: Layer, sc: Scene): Frame | undefined {
  const f = editFrame();
  if (l.space) {
    const plane = rigPlane(l, sc, f);
    if (!plane) return;
    return {
      to: (p) => plane.screen(...p),
      from: (p) => plane.local(...p),
      k: dist(plane.screen(0, 0), plane.screen(1, 0)),
    };
  }
  const m = objectMatrix(l, f, sc),
    inv = m.inverse();
  if (!Number.isFinite(inv.a) || Math.abs(m.a * m.d - m.c * m.b) < 0.000001) return;
  const map =
    (a: DOMMatrix): Projector =>
    ([x, y]) => [a.a * x + a.c * y + a.e, a.b * x + a.d * y + a.f];
  return { to: map(m), from: map(inv), k: Math.hypot(m.a, m.b), matrix: m };
}
/** A prospective layer uses the same camera and group transform that will be
 * used for its committed placement, without inserting a temporary layer. */
export function drawingFrame() {
  const active = cur(),
    sc = scene(),
    owner = drawingOwner(sc, active);
  const virtual = makeLayer('vector', 'Preview', '', sc);
  virtual.folder = owner?.id || active?.folder;
  if (lockedArt(sc, virtual)) return;
  return axes(virtual, sc);
}
export function visibleDrawing(l: Layer, f: number, sc: Scene) {
  return liveNumber(l, 'nodeDrawing', f, sc) ?? celAt(l, l.in + localTime(l, f, sc))?.d ?? 0;
}
/** A static Q-shape can become an editable path in place. Do not bake animated
 * or externally driven shape dimensions as a side effect of a topology edit. */
function staticShape(l: Layer, f: number, sc: Scene): Stroke | undefined {
  const dims = ['width', 'height', 'round', 'morph', 'stroke'];
  if (
    l.morphTo ||
    l.guide ||
    layerAt(l, sc, f) !== l ||
    sc.character?.controls.some((c) => c.target?.id === l.id && dims.includes(c.target.channel)) ||
    dims.some((k) => {
      const t = l.props[k];
      return driven(l, k, f, sc) || (t && (t.keys?.length || t.link || t.expr || t.bake));
    })
  )
    return;
  const get = (k: string) => val(l, k, f, sc),
    x = get('width') / 2,
    y = get('height') / 2;
  if (!(x > 0 && y > 0)) return;
  let p: Path;
  if (l.shape === 'Ellipse') p = ellipse(x, y);
  else if (l.shape === 'Path' && l.points?.length) {
    p = line(
      l.points.map(([a, b]) => [2 * x * a, 2 * y * b]),
      true
    );
  } else if (l.shape === 'Triangle' || l.shape === 'Star') {
    const n = l.shape === 'Triangle' ? 3 : 10;
    p = line(
      Array.from({ length: n }, (_, j) => {
        const t = (2 * Math.PI * j) / n,
          r = n === 10 && j % 2 ? 0.44 : 1;
        return [x * r * Math.sin(t), -y * r * Math.cos(t)];
      }),
      true
    );
  } else p = box(x, y, get('round'));
  if (p.knots.length < 3) return;
  return {
    pts: [],
    color: l.strokeColor || '#100e20',
    w: Math.max(0, get('stroke')),
    art: { kind: 'pen', fill: l.noFill ? undefined : l.fill || '#ff784a', paths: [p] },
  };
}
const soloed = (sc: Scene) => sc.layers.some((l) => l.solo && l.type !== 'audio' && l.type !== 'camera');
export function targets(l: Layer, sc = scene(), solo = soloed(sc)): Target[] {
  const f = editFrame();
  if ((l.type !== 'vector' && l.type !== 'shape') || !live(l, f, sc, solo) || l.guide || l.photo || l.plane)
    return [];
  const frame = axes(l, sc);
  if (!frame) return [];
  const drawing = visibleDrawing(l, f, sc);
  const strokes = l.type === 'shape' ? [staticShape(l, f, sc)] : l.drawings?.[drawing]?.strokes;
  return (strokes || []).flatMap((ink, stroke) => {
    if (!ink || ink.eraser || ink.art?.live?.type === 'flare' || (!ink.art && ink.pts.length < 2)) return [];
    const art: Art = ink.art || { kind: 'pencil', paths: [upgradeStroke(ink.pts)] };
    return [{ ...frame, ink, art, paths: pathsFor(art), layer: l, drawing, stroke }];
  });
}
export function editablePaths() {
  const sc = scene(),
    active = cur();
  const layers = active ? [active, ...sc.layers.filter((l) => l !== active)] : sc.layers;
  const solo = soloed(sc);
  return layers.flatMap((l) => (lockedArt(sc, l) ? [] : targets(l, sc, solo)));
}
export const location = (t: Target, path: number, knot: number): Location => ({
  id: t.layer.id,
  drawing: t.drawing,
  stroke: t.stroke,
  path,
  knot,
});
export const sameStroke = (a: Location, b: Location) =>
  a.id === b.id && a.stroke === b.stroke && a.drawing === b.drawing;
export const samePoint = (a: Location, b: Location) =>
  sameStroke(a, b) && a.path === b.path && a.knot === b.knot;
export function locate(loc: Location) {
  const sc = scene(),
    l = sc.layers.find((l) => l.id === loc.id);
  if (!l || lockedArt(sc, l)) return;
  const t = targets(l, sc).find((t) => sameStroke(location(t, 0, 0), loc));
  return t?.paths[loc.path]?.knots[loc.knot] ? t : undefined;
}
export function pick(p: Point, tool: InkTool, radius: number, items = editablePaths()): Hit | undefined {
  let hit: Hit | undefined;
  const handles = tool === 'anchor',
    segmentsOnly = tool === 'insert',
    ends = tool === 'join';
  const allowEdge = segmentsOnly || handles || tool === 'curvature';
  for (const t of items) {
    for (let j = 0; j < t.paths.length; j++) {
      const path = t.paths[j],
        a = path.knots;
      if (ends && (path.closed || a.length < 2)) continue;
      const consider = (kind: Hit['kind'], i: number, q: Point, d = dist(p, q), u = 0) => {
        if (d > radius || !Number.isFinite(d)) return;
        const rank = (k: Hit['kind']) => (k === 'segment' ? 2 : k === 'knot' ? 0 : 1);
        if (hit && (rank(hit.kind) < rank(kind) || (rank(hit.kind) === rank(kind) && hit.d <= d + 0.01)))
          return;
        hit = { target: t, loc: location(t, j, i), kind, d, t: u, p: q };
      };
      if (!segmentsOnly)
        for (let i = 0; i < a.length; i++) {
          if (ends && i !== 0 && i !== a.length - 1) continue;
          const k = a[i];
          consider('knot', i, t.to(k.p));
          if (handles && t.layer.id === readUI().sel[0])
            for (const side of ['i', 'o'] as const) {
              if (k[side] && dist(t.to(plus(k.p, k[side]!)), t.to(k.p)) * zoom() > 4)
                consider(side, i, t.to(plus(k.p, k[side]!)));
            }
        }
      if (!allowEdge || (hit && hit.kind !== 'segment')) continue;
      for (let i = 0; i < segments(path); i++) {
        const c = bezier(...edge(path, i));
        const near = onCubic(p, c, t.to);
        if (near.d > radius) continue;
        consider('segment', i, t.to(point(c, near.t)), near.d, near.t);
      }
    }
  }
  return hit;
}
/** Always detach a live recipe from the cache before editing its anchors. */
export function expanded(t: Target): Art {
  return { ...t.art, live: undefined, paths: copy(t.paths) };
}
export function install(t: Target, art: Art, style?: Partial<Stroke>) {
  const l = t.layer;
  if (l.type === 'shape') {
    l.type = 'vector';
    l.icon = 'PenTool';
    l.cels = [{ f: l.in, d: 1 }];
    l.drawings = { 1: { strokes: [] } };
    delete l.shape;
    delete l.points;
    delete l.noFill;
    delete l.fill;
    delete l.strokeColor;
    t.drawing = 1;
  }
  l.inkPath = true;
  const lines = l.drawings![t.drawing].strokes;
  const ink = { ...t.ink, ...style, art, pts: [] };
  if (!art.paths.length && !art.live) lines.splice(t.stroke, 1);
  else lines[t.stroke] = ink;
}
/** Only absorb a second layer when that cannot discard an animation,
 * dependency, cutout, mask or linked-asset control. */
export function disposable(l: Layer, sc: Scene) {
  if (
    l.lock ||
    l.placement ||
    l.plane ||
    l.photo ||
    l.cut ||
    l.space ||
    l.skeleton ||
    l.parent ||
    l.path ||
    l.target ||
    l.timeLink ||
    l.matte ||
    l.constraint ||
    l.socket2 ||
    l.solo ||
    l.fadeIn ||
    l.fadeOut ||
    l.reverse ||
    l.remap ||
    l.cycle ||
    l.freeze != null ||
    l.nodeGraph ||
    l.rate !== 1 ||
    l.offset ||
    l.src ||
    l.fx.length ||
    l.masks.length ||
    l.pins.length ||
    l.blend !== 'Normal' ||
    (l.cels?.length || 0) > 1 ||
    Object.keys(l.drawings || {}).length > 1
  )
    return false;
  if (Object.values(l.props).some((t) => t.keys.length || t.link || t.expr || t.bake)) return false;
  if (sc.markers.some((m) => m.layer === l.id)) return false;
  if (
    sc.layers.some(
      (o) =>
        o.placement?.guide === l.id ||
        o.parent === l.id ||
        o.matte === l.id ||
        o.target === l.id ||
        [o.space?.target, o.space?.ikTarget, o.space?.pole, o.space?.focusTarget].includes(l.id) ||
        o.space?.chains?.some((c) => c.pole === l.id || c.target === l.id) ||
        o.nodeGraph?.nodes.some((n) => Object.values(n.values).includes(l.id)) ||
        Object.values(o.props).some((t) => t.link?.id === l.id)
    )
  )
    return false;
  if (
    sc.character?.controls.some(
      (d) => d.target?.id === l.id || d.states.some((state) => state.ids.includes(l.id))
    )
  )
    return false;
  if (
    Object.values(workingProject().scenes).some((s) =>
      s.layers.some((o) => o.child === sc.id && o.overrides?.some((c) => c.id === l.id))
    )
  )
    return false;
  if (Object.values(workingProject().poses || {}).some((a) => a.some((p) => p.id === l.id))) return false;
  return true;
}
export function dropTarget(t: Target) {
  const sc = scene();
  const strokes = t.layer.drawings?.[t.drawing]?.strokes;
  if (strokes && strokes.length > 1) strokes.splice(t.stroke, 1);
  else sc.layers = sc.layers.filter((l) => l !== t.layer);
}
