import { create } from 'zustand';
import { corners } from '@/art/geometry';
import { live, selectionBounds } from '@/engine/compositor';
import { axes, targets, visibleDrawing, zoom } from '@/ink/targets';
import { drawn } from '@/model/tracks';
import { val } from '@/model/interpolate';
import type { Layer, Point, Scene } from '@/model/types';
import { scene } from '@/state/access';
import { editor, readUI } from '@/state/editor';
import { gridPoint, targetSize } from './contact';
import { grips } from './box';
import { boundsMagnet, guideMagnet, magnet, type Magnet, type Pin } from './magnet';

// Not part of a project, history, sampler, or export. In particular a pointer
// move only re-renders the tiny moving cross, never the viewer or timeline.
export const useCue = create<{ snap?: Magnet }>(() => ({}));
export function clearCue() {
  if (useCue.getState().snap) useCue.setState({ snap: undefined });
}

let saved: { id: string; revision: number; frame: number; pins: Pin[] } | undefined;
function magnets(sc: Scene, frame: number) {
  const revision = editor().revision;
  if (saved && saved.id === sc.id && saved.frame === frame && saved.revision === revision) return saved.pins;
  const solo = sc.layers.some((l) => l.solo && l.type !== 'audio' && l.type !== 'camera');
  const pins: Pin[] = [];
  // Keep the target set stationary through a drag. Cap preparation and
  // lookup for very deep imported scenes and high-density vector artwork.
  for (const l of sc.layers.slice(0, 512)) {
    if (!selectable(l, sc, frame, solo)) continue;
    const basis = axes(l, sc);
    if (!basis) continue;
    const pts = (l.plane?.corners ?? corners(selectionBounds(l, sc, frame))).map(basis.to);
    for (const point of grips(pts, 1).slice(0, 8)) pins.push({ point, kind: 'Bounds', owner: l.id });
    pins.push({
      point: [(pts[0][0] + pts[2][0]) / 2, (pts[0][1] + pts[2][1]) / 2],
      kind: 'Bounds',
      owner: l.id,
    });
    if (pins.length >= 12000) continue;
    let remaining = 2048;
    for (const path of targets(l, sc, solo))
      for (const contour of path.paths) {
        if (remaining <= 0) break;
        const every = Math.ceil(contour.knots.length / remaining);
        for (let j = 0; j < contour.knots.length; j += every) {
          pins.push({ point: path.to(contour.knots[j].p), kind: 'Anchor', owner: l.id });
          remaining--;
        }
      }
  }
  saved = { id: sc.id, revision, frame, pins };
  return pins;
}
export function snapScene(p: Point, e: PointerEvent, except?: Point, pins?: Pin[], fixedAxis?: 0 | 1): Point {
  const { art: a, frame } = readUI();
  if ((!a.snapPoints && !a.snapNearby) || e.ctrlKey || e.metaKey) {
    clearCue();
    return p;
  }
  const sc = scene();
  // An actual anchor wins over the general grid. Escape the magnets by
  // holding Ctrl/Command, including when the pen hovers without contact.
  let snap = a.snapNearby
    ? (guideMagnet(p, sc.guides ?? [], targetSize(7) / zoom(), fixedAxis) ??
      magnet(p, pins ?? magnets(sc, frame), targetSize(7) / zoom(), sc.w, sc.h, except, fixedAxis))
    : undefined;
  if (!snap && a.snapPoints) {
    const point = gridPoint(p, a.snapStep);
    if (fixedAxis !== undefined) point[fixedAxis] = p[fixedAxis];
    snap = { kind: 'Grid', point };
  }
  if (!snap || e.type === 'pointerup' || !a.feedback) clearCue();
  else {
    const old = useCue.getState().snap;
    if (!old || old.kind !== snap.kind || old.point[0] !== snap.point[0] || old.point[1] !== snap.point[1])
      useCue.setState({ snap });
  }
  return snap?.point ?? p;
}
/** Multi-selections can contain a parent and its child. The child already
 * travels with the parent; applying the same drag a second time is wrong.
 * Also exclude the moving subtree and its changing group bounds from the
 * stationary magnets, without suppressing the other objects in the group. */
export function moveTargets(layers: Layer[], sc: Scene) {
  const { art, frame } = readUI();
  if (layers.length < 2 && !art.snapNearby && !art.snapPoints) return { roots: layers };
  const selected = new Set(layers.map((l) => l.id));
  const byId = new Map(sc.layers.map((l) => [l.id, l]));
  const followsSelection = (l: Layer) => {
    for (let depth = 0; depth < 24; depth++) {
      const id = l.placement?.guide || l.parent || l.folder;
      if (!id) break;
      if (selected.has(id)) return true;
      const parent = byId.get(id);
      if (!parent) break;
      l = parent;
    }
    return false;
  };
  const roots = layers.length > 1 ? layers.filter((l) => !followsSelection(l)) : layers;
  const primary = layers[0];
  if (!primary || (!art.snapNearby && !art.snapPoints)) return { roots };
  const basis = axes(primary, sc);
  if (!basis) return { roots };
  const pivot = basis.to([val(primary, 'ax', frame, sc), val(primary, 'ay', frame, sc)]);
  const bounds = grips(
    (primary.plane?.corners ?? corners(selectionBounds(primary, sc, frame))).map(basis.to),
    1
  ).slice(0, 8);
  bounds.push([(bounds[0][0] + bounds[2][0]) / 2, (bounds[0][1] + bounds[2][1]) / 2]);
  let pins: Pin[] | undefined;
  const align = (delta: Point, e: PointerEvent, fixedAxis?: 0 | 1): Point => {
    if (!pins && art.snapNearby) {
      const masked = new Set(selected);
      for (const layer of sc.layers) {
        if (!selected.has(layer.id) && !followsSelection(layer)) continue;
        masked.add(layer.id);
        let group = layer.folder;
        for (let d = 0; group && d < 24; d++) {
          masked.add(group);
          group = byId.get(group)?.folder;
        }
      }
      pins = magnets(sc, frame).filter((pin) => !pin.owner || !masked.has(pin.owner));
    }
    if (art.snapNearby && pins && !e.ctrlKey && !e.metaKey) {
      const match = boundsMagnet(
        bounds.map(([x, y]) => [x + delta[0], y + delta[1]]),
        pins,
        sc.guides ?? [],
        targetSize(7) / zoom(),
        sc.w,
        sc.h,
        fixedAxis
      );
      if (match) {
        if (e.type === 'pointerup' || !art.feedback) clearCue();
        else useCue.setState({ snap: match.cue });
        return [delta[0] + match.offset[0], delta[1] + match.offset[1]];
      }
    }
    const q = snapScene([pivot[0] + delta[0], pivot[1] + delta[1]], e, undefined, pins, fixedAxis);
    return [q[0] - pivot[0], q[1] - pivot[1]];
  };
  return { roots, align };
}
export function selectable(l: Layer, sc: Scene, f: number, solo: boolean) {
  if (
    (!drawn(l) && !['group', 'null', 'bone'].includes(l.type)) ||
    l.type === 'adjust' ||
    (l.space && l.space.role !== 'Card') ||
    !live(l, f, sc, solo)
  )
    return false;
  if (l.type === 'group' && !l.nodeGraph && !sc.layers.some((o) => o.folder === l.id && live(o, f, sc)))
    return false;
  if (!l.cels) return true;
  const d = l.drawings?.[visibleDrawing(l, f, sc)];
  // Shipped cels (e.g. the animated scarf) refer to a variant on the
  // parent layer instead of repeating source pixels in each exposure.
  return !!(d && (d.strokes.length || d.src || d.pixels || d.chart || (d.variant && l.src)));
}
