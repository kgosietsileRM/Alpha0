import { isFigure } from '@/ink/tools';
import { pathsFor } from '@/ink/figures';
import { bounds } from '@/ink/curves';
import { makeLayer } from '@/model/factory';
import { pad } from '@/model/math';
import { prop } from '@/model/tracks';
import type { Box, Drawing, DrawingLayer, InkMode, Layer, Scene, Stroke } from '@/model/types';
import { bindFirstMember, ownerOf } from '@/nodes/graph';
import { drawingOwner } from './context';

function uniqueName(sc: Scene, label: string) {
  const names = new Set(sc.layers.map((l) => l.name));
  let n = 1;
  while (names.has(`${label} ${pad(n)}`)) n++;
  return `${label} ${pad(n)}`;
}
/** A container is created first; the first pointer gesture creates its artwork.
 * A second draw group is a sibling, not a child of the last stroke. */
export function makeDrawGroup(sc: Scene, mode: InkMode, frame: number, selected?: Layer, dest?: Layer) {
  const anchor = drawingOwner(sc, selected) || selected;
  const l = makeLayer('group', uniqueName(sc, 'Draw'), '', sc, '#efa858');
  l.drawGroup = { mode };
  l.icon = 'PencilRuler';
  l.in = frame;
  l.open = true;
  const inside = dest?.type === 'group';
  l.folder = inside ? dest.id : anchor?.folder;
  if (inside) dest.open = true;
  sc.layers.splice(
    inside ? sc.layers.indexOf(dest) + 1 : anchor ? Math.max(0, sc.layers.indexOf(anchor)) : 0,
    0,
    l
  );
  return l;
}
export function addArt(
  sc: Scene,
  group: Layer,
  type: 'drawing' | 'vector' | 'shape' | 'text',
  frame: number
) {
  const l = makeLayer(
    type,
    uniqueName(sc, { drawing: 'Paint', vector: 'Stroke', shape: 'Shape', text: 'Text' }[type]),
    '',
    sc
  );
  l.folder = group.id;
  l.in = frame;
  if (l.cels) l.cels[0].f = frame;
  group.in = Math.min(group.in, frame);
  group.out = Math.max(group.out, frame + 1);
  group.open = true;
  const data = group.drawGroup!;
  if (type === 'drawing') {
    data.paint = l.id;
    data.mode = 'pixel';
    l.pixelPlane = true;
    l.icon = 'Brush';
    l.color = '#5bd4b3';
  } else if (type === 'vector') {
    data.mode = 'vector';
    l.inkPath = true;
    l.icon = 'PenTool';
    l.color = '#eda65b';
  }
  sc.layers.splice(sc.layers.indexOf(group) + 1, 0, l);
  const graph = ownerOf(sc, l.id);
  if (graph) bindFirstMember(sc, graph);
  return l;
}
export function paintTarget(sc: Scene, group: Layer, active?: Layer) {
  const candidate =
    active?.type === 'drawing' ? active : sc.layers.find((l) => l.id === group.drawGroup?.paint);
  return candidate?.type === 'drawing' && drawingOwner(sc, candidate) === group
    ? candidate
    : sc.layers.find((l) => l.type === 'drawing' && l.pixelPlane && drawingOwner(sc, l) === group);
}
export function paintLayer(sc: Scene, group: Layer, frame: number, active?: Layer): DrawingLayer {
  const current = paintTarget(sc, group, active);
  if (current) {
    group.drawGroup!.paint = current.id;
    group.drawGroup!.mode = 'pixel';
    group.open = true;
    group.in = Math.min(group.in, frame);
    group.out = Math.max(group.out, frame + 1);
  }
  return (current || addArt(sc, group, 'drawing', frame)) as DrawingLayer;
}
export function inkMode(active?: Layer, group?: Layer, request?: InkMode): InkMode {
  return (
    request ||
    (active?.type === 'drawing' ? 'pixel' : active?.type === 'vector' ? 'vector' : group?.drawGroup?.mode) ||
    'pixel'
  );
}
export function strokeBounds(d?: Drawing): Box | undefined {
  if (!d || (!d.pixels && !d.chart && !d.strokes?.length)) return;
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity;
  if (d.pixels) {
    x = d.pixels.x;
    y = d.pixels.y;
    r = x + d.pixels.w;
    b = y + d.pixels.h;
  }
  if (d.chart) {
    x = Math.min(x, -d.chart.w * 0.5);
    y = Math.min(y, -d.chart.h * 0.5);
    r = Math.max(r, d.chart.w * 0.5);
    b = Math.max(b, d.chart.h * 0.5);
  }
  for (const line of d.strokes ?? []) {
    if (line.eraser) continue;
    const pad = (line.w / 2) * Math.max(1, ...(line.art?.widths || []).map((a) => a.scale)) + 1;
    if (line.art) {
      const [i, j, w, h] = bounds(
        pathsFor(line.art),
        (isFigure(line.art.kind) || line.art.kind === 'shaper') && line.w ? pad * 4 : pad
      );
      x = Math.min(x, i);
      y = Math.min(y, j);
      r = Math.max(r, i + w);
      b = Math.max(b, j + h);
      continue;
    }
    for (const [a, c] of line.pts) {
      x = Math.min(x, a - pad);
      r = Math.max(r, a + pad);
      y = Math.min(y, c - pad);
      b = Math.max(b, c + pad);
    }
  }
  if (!Number.isFinite(x + y + r + b)) return;
  return [x, y, r - x, b - y];
}
/** New strokes rotate about their own center, not the canvas center. */
export function centerInk(layer: Layer, line: Stroke) {
  const bounds = strokeBounds({ strokes: [line] });
  if (!bounds) return;
  const [x, y, w, h] = bounds,
    dx = x + w / 2,
    dy = y + h / 2;
  prop(layer, 'x').v += dx;
  prop(layer, 'y').v += dy;
  if (line.art)
    for (const path of line.art.paths)
      for (const k of path.knots) {
        k.p = [k.p[0] - dx, k.p[1] - dy];
      }
  for (const p of line.pts) {
    p[0] -= dx;
    p[1] -= dy;
  }
}
