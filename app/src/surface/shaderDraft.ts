import type { Project } from '@/model/types';
import { isGraph, ownerOf, type GraphLayer } from '@/nodes/graph';
import { directoryAt } from '@/nodes/modules';
import type { NodeGraph } from '@/nodes/types';

export interface Session {
  owner: GraphLayer;
  target?: string;
  node: string;
  create: boolean;
  scene: string;
  role?: string;
  baseline?: string;
  missing?: ReadonlyMap<string, string>;
  title: string;
}
/** Keep pre-existing broken inputs editable. Only newly missing assets or
 * swatches are a conflict. A node ID alone is not enough: its source may
 * have changed during the study. */
export function missingMaps(g: NodeGraph, p: Project, staged?: ReadonlyMap<string, unknown>) {
  const result = new Map<string, string>();
  for (const n of g.nodes) {
    const { asset, material } = n.values;
    if (
      n.kind === 'imageMap' &&
      asset &&
      !staged?.has(String(asset)) &&
      !p.media.some((m) => m.id === asset && m.type === 'image')
    )
      result.set(n.id, 'asset:' + asset);
    if (n.kind === 'libraryMap' && material && !p.materials?.some((m) => m.id === material))
      result.set(n.id, 'swatch:' + material);
  }
  return result;
}
/** Applying a draft replaces only the graph body captured on launch. A timeline
 * edit, an object transform or a different selection is not a conflict. Check
 * the live owner, definition path and target instead of a global revision. */
export function studyBlock(
  s: Session,
  project: Project,
  active: string,
  g: NodeGraph,
  staged?: ReadonlyMap<string, unknown>
) {
  const sc = project.scenes[s.scene];
  if (!sc) return 'The original scene was removed. Undo the deletion or cancel this draft.';
  if (sc.id !== active) return `Return to ${sc.name} to apply this draft.`;
  const target = sc.layers.find((t) => t.id === s.target);
  if (s.target && (!target || !target.space || target.space.role !== s.role))
    return 'The target changed. Undo the change or reopen its material.';
  const host = target && ownerOf(sc, target.id);
  if (target?.lock || host?.lock) return 'Unlock the original target and its graph to apply.';
  const conflict = 'The material graph changed. Undo that edit or cancel and reopen this study.';
  if (s.create) {
    if (!target || host) return conflict;
  } else {
    const root = sc.layers.find((t) => t.id === s.owner.id.split(':')[0]);
    if (!isGraph(root) || (target && root !== host)) return conflict;
    if (root.lock) return 'Unlock the graph to apply this draft.';
    const path = (s.owner.instancePath ?? '').split('/').filter(Boolean);
    const { group } = directoryAt(root, project.nodeTypes ?? [], path);
    if (
      group.id !== s.owner.id ||
      group.instancePath !== s.owner.instancePath ||
      JSON.stringify(group.nodeGraph) !== s.baseline
    )
      return conflict;
  }
  for (const [id, input] of missingMaps(g, project, staged)) {
    if (s.missing?.get(id) === input) continue;
    return input.startsWith('asset:')
      ? 'A texture was removed. Restore it or replace the texture.'
      : 'A project swatch was removed. Restore it or replace the link.';
  }
  return '';
}

/** Local edits stay out of project history. Drag previews do not advance it. */
export interface Steps {
  before: NodeGraph[];
  current: NodeGraph;
  after: NodeGraph[];
}
export function step(s: Steps, next: NodeGraph | 'back' | 'forward'): Steps {
  if (next === 'back')
    return !s.before.length
      ? s
      : { current: s.before.at(-1)!, before: s.before.slice(0, -1), after: [s.current, ...s.after] };
  if (next === 'forward')
    return !s.after.length
      ? s
      : { current: s.after[0], before: [...s.before, s.current], after: s.after.slice(1) };
  if (s.current === next) return s;
  return { current: next, before: [...s.before.slice(-31), s.current], after: [] };
}
