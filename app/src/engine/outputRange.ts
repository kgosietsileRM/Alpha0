import { ancestors, members } from '@/nodes/graph';
import { viewTiming } from '@/space/angles';
import { foregroundPass, live } from './compositor';
import { sceneFrame } from '@/nodes/runtime';
import { hasGraphShot, linked, graphCameraName } from '@/space/stageLink';
import type { Scene } from '@/model/types';
import { clamp } from '@/model/math';
import { activeShot } from '@/space/editing';
export type Span = [number, number];
/** The export proof and range picker follow the stage that actually renders.
 * A wired camera survives as a fallback between linked timeline shots. */
export function outputShot(sc: Scene, f: number) {
  if (!hasGraphShot(sc) && !switchesVisibility(sc)) return activeShot(sc, f, true);
  const pass = foregroundPass(sc, f, true);
  const { images } = sceneFrame(sc, f);
  const layer = sc.layers.find(
    (l) => l.space?.role === 'Camera' && !images.has(l.id) && live(l, f, sc, false, true)
  );
  if (!pass || (layer && linked(pass, 'camera'))) return layer;
  const node = pass.recipe.items.find((e) => e.o.role === 'Camera' && !e.hidden);
  return {
    id: `${pass.group.id}:${pass.renderer.id}:${node?.id ?? 'default'}`,
    name: graphCameraName(pass.group, node),
  };
}
/** Visibility or guide switches on a camera, a foreground layer or its
 * folder can change the shot between two nominal cut frames. A Get Property
 * node or a visibility rig on unrelated artwork doesn't affect the edit. */
function switchesVisibility(sc: Scene) {
  let sensitive: Set<string> | undefined;
  function affects(id: string) {
    if (!sensitive) {
      const graph = hasGraphShot(sc);
      sensitive = new Set();
      for (const l of sc.layers) {
        const object = l.space && ['Card', 'Model', 'Block'].includes(l.space.role);
        const pass = l.nodeGraph?.nodes.some((n) => n.kind === 'render3D' && !n.muted);
        if (l.space?.role !== 'Camera' && !(graph && (object || pass))) continue;
        sensitive.add(l.id);
        for (const holder of ancestors(l, sc)) sensitive.add(holder.id);
      }
    }
    return sensitive.has(id);
  }
  return sc.layers.some((l) => {
    if ((l.props.nodeVisible?.bake || l.props.nodeGuide?.bake) && affects(l.id)) return true;
    const graph = l.nodeGraph;
    if (!graph || graph.disabled) return false;
    return graph.nodes.some((n) => {
      if (
        n.muted ||
        (n.kind !== 'set' && n.kind !== 'set3D') ||
        (n.values.key !== 'nodeVisible' && n.values.key !== 'nodeGuide')
      )
        return false;
      if (n.kind === 'set' && !graph.links.some((w) => w.to === n.id && w.input === 'value')) return false;
      if (graph.links.some((w) => w.to === n.id && w.input === 'layer'))
        return members(sc, l.id).some((m) => affects(m.id));
      return affects(String(n.values.layer));
    });
  });
}
/** Only evaluate candidate edit boundaries, never every frame of a long
 * animation. For externally driven switches (or a very large cut list),
 * offer Custom frames instead of guessing an incorrect shot length. */
export function shotEdges(sc: Scene) {
  if (switchesVisibility(sc)) return;
  const graphMode = hasGraphShot(sc);
  const changes = new Set<number>();
  for (const l of sc.layers) {
    if (l.hidden || l.guide) continue;
    if (!graphMode && l.space?.role !== 'Camera') continue;
    const graph = l.nodeGraph;
    if (graph && !graph.disabled && graph.nodes.some((n) => n.kind === 'render3D' && !n.muted)) {
      for (const n of graph.nodes) {
        if (n.muted) continue;
        if (n.kind === 'savedCam3D' && n.values.path === 'Cuts' && sc.views?.length) {
          if (
            n.values.timing === 'Progress' ||
            graph.links.some((w) => w.to === n.id && ['first', 'last', 'frame'].includes(w.input))
          )
            return;
          const a = Math.round(Number(n.values.first ?? 0)),
            last = Number(n.values.last ?? -1),
            b = last < 0 ? sc.n : Math.round(last) + 1;
          if (b - a >= sc.views.length)
            for (const f of viewTiming(a, b, sc.views.length, 'Cuts', 'Continuous').stops) changes.add(f);
        }
        if (n.kind === 'render3D' && graph.links.some((w) => w.to === n.id && w.input === 'opacity')) return;
        if (n.kind === 'cut3D') {
          if (graph.links.some((w) => w.to === n.id && (w.input === 'cut' || w.input === 'frame'))) return;
          if (n.values.frame !== undefined) continue;
          changes.add(Math.ceil(Number(n.values.cut ?? 48)));
        }
        if (n.kind === 'render3D' && ['Timeline rig', 'Timeline camera'].includes(String(n.values.stage))) {
          if (
            graph.links.some(
              (w) => w.to === n.id && (w.input === 'cameraFrom' || w.input === 'cameraThrough')
            )
          )
            return;
          changes.add(Math.round(Number(n.values.cameraFrom)));
          const through = Number(n.values.cameraThrough ?? -1);
          if (through >= 0) changes.add(Math.round(through) + 1);
        }
      }
    } else if (!l.space || !['Model', 'Card', 'Block', 'Camera'].includes(l.space.role)) continue;
    changes.add(l.in);
    changes.add(l.out);
  }
  return [...changes].filter((x) => x > 0 && x < sc.n).sort((a, b) => a - b);
}
function graphWindow(sc: Scene, f: number): Span | undefined {
  const shot = outputShot(sc, f);
  if (!shot) return;
  const edges = shotEdges(sc);
  if (!edges) return;
  let a = 0,
    b = sc.n,
    checks = 0;
  for (const edge of edges) {
    if (edge <= f) continue;
    if (++checks > 24) return;
    if (outputShot(sc, edge)?.id !== shot.id) {
      b = edge;
      break;
    }
  }
  for (const edge of edges.reverse()) {
    if (edge > f) continue;
    if (++checks > 24) return;
    if (outputShot(sc, edge - 1)?.id !== shot.id) {
      a = edge;
      break;
    }
  }
  return [a, b];
}
/** A short insert on a higher camera can split one layer into several
 * visible shots. Exports use the contiguous interval around the playhead,
 * not the full in/out span of the underlying camera. End is exclusive. */
export function shotWindow(sc: Scene, f: number): Span | undefined {
  if (switchesVisibility(sc)) return;
  if (hasGraphShot(sc)) return graphWindow(sc, f);
  const current = activeShot(sc, f, true);
  if (!current) return;
  let a = Math.max(0, current.in),
    b = Math.min(sc.n, current.out);
  for (const l of sc.layers) {
    if (l === current) break;
    if (l.space?.role !== 'Camera' || l.hidden || l.guide || l.out <= l.in) continue;
    if (l.out <= f && l.out > a && activeShot(sc, l.out - 1, true) !== current) a = l.out;
    if (l.in > f && l.in < b && activeShot(sc, l.in, true) !== current) b = l.in;
  }
  return [a, b];
}
export function outputRange(sc: Scene, f: number, range: string, first?: number, last?: number): Span {
  if (range === 'all') return [0, sc.n];
  if (range === 'shot') return shotWindow(sc, f) ?? sc.work;
  if (range !== 'custom') return sc.work;
  const a = clamp(Math.round(first ?? 0), 0, sc.n - 1);
  return [a, clamp(Math.round(last ?? sc.n - 1) + 1, a + 1, sc.n)];
}
export function outputSize(sc: Scene, scale: number, video: boolean): Span {
  const size = (n: number) => {
    const k = Math.max(2, Math.round(n * scale));
    return video ? k + (k % 2) : k;
  };
  return [size(sc.w), size(sc.h)];
}
