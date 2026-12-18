import { targetSize } from '@/draw/contact';
import { $ } from '@/app/dom';
import { say } from '@/app/overlays';
import { paintOverlay, live, selectionBounds } from '@/engine/compositor';
import { drawingOwner, lockedArt } from '@/flat/context';
import { addArt, makeDrawGroup } from '@/flat/draw';
import { bounds, mapPath, minus } from '@/ink/curves';
import { pathsFor } from '@/ink/figures';
import { hitInk } from '@/ink/render';
import { axes, editablePaths, targets, zoom, drawingFrame, visibleDrawing, type Target } from '@/ink/targets';
import type { Path } from '@/ink/types';
import { validInk } from '@/ink/validate';
import { pad } from '@/model/math';
import { prop, drawn } from '@/model/tracks';
import type { Layer, Point, Stroke } from '@/model/types';
import { cur, scene } from '@/state/access';
import { readUI, patchUI, selectLayer, editFrame } from '@/state/editor';
import { scrollToLayer } from '@/timeline/viewport';
import { center, inside, inPolygon } from './geometry';

export const currentDrawing = (l = cur()) => l?.drawings?.[visibleDrawing(l, editFrame(), scene())];
export const stroke = (paths: Path[], fill?: string, color = readUI().ink, w = 0): Stroke => ({
  w,
  color,
  alpha: readUI().brushOpacity / 100,
  pts: [],
  art: { kind: 'pen', paths, fill },
});
export function targetHit(t: Target, p: Point, edge = 5) {
  const r = (edge < 4 ? edge : targetSize(edge)) / (zoom() * Math.max(0.001, t.k)),
    q = t.from(p);
  const pad = t.ink.w * Math.max(1, ...(t.art.widths ?? []).map((v) => v.scale / 2));
  if (!inside(bounds(t.paths), q, r + pad)) return false;
  return hitInk($('preview').getContext('2d')!, { ...t.ink, art: t.art }, q, r);
}
export function findPath(p: Point, items = editablePaths(), edge = 5) {
  return items.find((t) => targetHit(t, p, edge));
}
export function activePath() {
  const l = cur();
  return l && !lockedArt(scene(), l) ? targets(l)[0] : undefined;
}
export function artAt(p: Point, prefer = true) {
  const sc = scene(),
    active = cur();
  const hit = (l: Layer) => {
    if (!drawn(l) || l.type === 'adjust' || l.space || lockedArt(sc, l) || !live(l, readUI().frame, sc))
      return false;
    const f = axes(l, sc);
    if (!f) return false;
    const q = f.from(p);
    if (!inside(selectionBounds(l), q, targetSize(4) / zoom())) return false;
    if (l.plane && !inPolygon(q, l.plane.corners)) return false;
    if (l.cut && !l.cut.some((pts) => inPolygon(q, pts))) return false;
    if (!l.plane && l.inkPath) {
      const a = targets(l);
      if (a.length) return a.some((t) => targetHit(t, p));
    }
    return true;
  };
  return prefer && active && hit(active) ? active : sc.layers.find(hit);
}
export function choose(l: Layer, extend = false) {
  if (cur() !== l || extend) selectLayer(l.id, extend);
  if (!extend)
    patchUI({
      section: l.cels
        ? 'drawing'
        : l.type === 'text' || l.type === 'shape'
          ? 'content'
          : l.drawGroup
            ? 'art'
            : 'transform',
    });
  paintOverlay();
}
export const followArt = () => {
  const l = cur();
  if (l) scrollToLayer(l.id);
};
export function newArt(type: 'vector' | 'shape' | 'text', name: string, at: Point, icon?: string) {
  const active = cur(),
    sc = scene(),
    f = readUI().frame;
  const g = drawingOwner(sc, active) || makeDrawGroup(sc, 'vector', f, active);
  const l = addArt(sc, g, type, f);
  let j = 1;
  const existing = new Set(sc.layers.map((k) => k.name));
  while (existing.has(name + ' ' + pad(j))) j++;
  l.name = name + ' ' + pad(j);
  if (icon) l.icon = icon;
  prop(l, 'x').v += at[0];
  prop(l, 'y').v += at[1];
  selectLayer(l.id);
  patchUI({ section: l.cels ? 'drawing' : 'content' });
  return l;
}
/** Input paths are in scene coordinates. Store around a local transform origin. */
export function putPaths(lines: Stroke[], name: string, icon?: string) {
  const frame = drawingFrame();
  if (!frame) return;
  const placed = lines.map((s) => ({
    ...s,
    art: { ...s.art!, live: undefined, paths: pathsFor(s.art!).map((p) => mapPath(p, frame.from)) },
  }));
  const pt = center(bounds(placed.flatMap((s) => s.art.paths)));
  for (const s of placed) {
    s.art.paths = s.art.paths.map((p) => mapPath(p, (q) => minus(q, pt)));
    if (s.art.paint) {
      const field = s.art.paint;
      const map = (p: Point) => minus(frame.from(p), pt);
      s.art.paint = {
        ...field,
        a: map(field.a),
        b: map(field.b),
        nodes: field.nodes?.map((k) => ({ ...k, p: map(k.p) })),
      };
    }
  }
  if (!placed.length || !placed.every(validInk)) {
    say('Artwork exceeds the path limit', 'Info');
    return;
  }
  const l = newArt('vector', name, pt, icon);
  l.drawings![1].strokes = placed;
  return l;
}
