import type { GraphLayer } from '@/nodes/graph';
import type { GraphNode } from '@/nodes/types';
import type { Scene } from '@/model/types';
import type { Entry, Set3 } from './data';

export const stageLinks = ['Independent', 'Timeline camera', 'Timeline lighting', 'Timeline rig'] as const;
export type StageLink = (typeof stageLinks)[number];
export type StageSource = 'camera' | 'lighting';
export interface RenderPass {
  group: GraphLayer;
  renderer: GraphNode;
  recipe: Set3;
  frame?: number;
}
function uses(mode: unknown, source: StageSource) {
  return mode === 'Timeline rig' || mode === 'Timeline ' + source;
}
/** A match cut in a composition that already had a camera must not reframe
 * earlier shots. Lighting is independent of the cut-in point. */
export function stageAt(mode: StageLink, from: number, f: number, through = -1): StageLink {
  if ((f >= Math.round(from) && (through < 0 || f <= Math.round(through))) || !uses(mode, 'camera'))
    return mode;
  return mode === 'Timeline rig' ? 'Timeline lighting' : 'Independent';
}
export function linked(pass: RenderPass, source: StageSource) {
  return uses(pass.recipe.stage, source);
}
/** An automatic cut must not overwrite a timing signal, or claim to move
 * a timeline switch that a wire would override. */
export function linkIssue(pass: RenderPass, source: StageSource, from = pass.frame) {
  if (linked(pass, source)) return;
  if (pass.group.lock)
    return (
      'Unlock “' +
      pass.group.name +
      '” to link timeline ' +
      (source === 'camera' ? 'cameras' : 'lighting') +
      '.'
    );
  if (
    source === 'camera' &&
    pass.group.nodeGraph.links.some((l) => l.to === pass.renderer.id && l.input === 'cameraFrom')
  )
    return 'Camera from F is connected. Set the cut on the graph or disconnect this input first.';
  if (
    source === 'camera' &&
    pass.group.nodeGraph.links.some((l) => l.to === pass.renderer.id && l.input === 'cameraThrough')
  )
    return 'Camera through F is connected. Set the cut on the graph or disconnect this input first.';
  const values = pass.renderer.values,
    until = Number(values.cameraThrough ?? -1);
  if (
    source === 'camera' &&
    uses(values.stage, 'camera') &&
    from !== undefined &&
    until >= 0 &&
    Math.round(until) + 1 < from
  )
    return 'This leaves a gap after the linked interval. Set the camera range on Render 3D first.';
}
function adding(pass: RenderPass, source: StageSource, from: number) {
  const values = { ...pass.renderer.values };
  if (source === 'camera' && !linked(pass, 'camera')) {
    const previous = uses(values.stage, 'camera');
    values.cameraFrom = previous ? Math.min(from, Number(values.cameraFrom ?? 0)) : from;
    values.cameraThrough = -1;
  }
  values.stage = uses(values.stage, source === 'camera' ? 'lighting' : 'camera')
    ? 'Timeline rig'
    : 'Timeline ' + source;
  return values;
}
export function linkStage(pass: RenderPass, source: StageSource, from = 0) {
  if (!pass.group.lock && !linkIssue(pass, source, from)) pass.renderer.values = adding(pass, source, from);
}
/** A proof cannot modify the real Render 3D node, even for a single tick. */
export function previewLink(sc: Scene, pass: RenderPass | undefined, source: StageSource): Scene {
  if (!pass || linked(pass, source) || linkIssue(pass, source)) return sc;
  const layers = sc.layers.map((l) => {
    if (l.id !== pass.group.id || !l.nodeGraph) return l;
    const nodes = l.nodeGraph.nodes.map((n) =>
      n.id === pass.renderer.id ? { ...n, values: adding(pass, source, 0) } : n
    );
    return { ...l, nodeGraph: { ...l.nodeGraph, nodes } };
  });
  return { ...sc, layers };
}
/** Use explicitly named shot nodes in the Director, export and the HUD. */
export function graphCameraName(group: GraphLayer, node?: Entry) {
  if (!node) return group.name + ' · Default';
  if (node.layer) return node.layer.name;
  if (node.id.includes('-v-')) return node.name;
  return group.nodeGraph.nodes.find((n) => n.id === node.id)?.label || group.name + ' · Camera';
}
export const hasGraphShot = (sc: Scene) =>
  sc.layers.some(
    (l) =>
      l.nodeGraph && !l.nodeGraph.disabled && l.nodeGraph.nodes.some((n) => n.kind === 'render3D' && !n.muted)
  );

/** Resolve optional timeline inputs after all graph drivers, outside of node
 * evaluation. These are references, not graph members: do not move, steal or
 * reparent the source layers. Keep wired branches as fallbacks between shots. */
export function withStageLinks(branch: Set3, timeline: Entry[]) {
  const { items, stage } = branch;
  if (!stage || stage === 'Independent') return items;
  const camera = stage !== 'Timeline lighting',
    light = stage !== 'Timeline camera';
  const take = timeline.filter(
    (e) =>
      !e.hidden && ((camera && e.o.role === 'Camera') || (light && ['World', 'Light'].includes(e.o.role)))
  );
  const replace = new Set(take.map((e) => e.o.role));
  const ids = new Set(take.map((e) => e.id));
  const list = [...take];
  for (const e of items) {
    if (ids.has(e.id)) continue;
    list.push(!e.hidden && replace.has(e.o.role) ? { ...e, hidden: true } : e);
    ids.add(e.id);
  }
  // Include hidden dependencies (parents, tracking subjects and rig controls)
  // so a linked shot can still focus on a rigged prop outside the graph pass.
  const byId = new Map(timeline.map((e) => [e.id, e]));
  function include(id?: string) {
    if (!id || ids.has(id)) return;
    const source = byId.get(id);
    if (!source) return;
    ids.add(id);
    list.push({ ...source, hidden: true });
  }
  for (const e of list) {
    include(e.parent);
    include(e.o.target);
    include(e.o.focusTarget);
    include(e.o.pole);
    include(e.o.ikTarget);
    for (const chain of e.o.chains ?? []) {
      include(chain.pole);
      include(chain.target);
    }
  }
  return list;
}
