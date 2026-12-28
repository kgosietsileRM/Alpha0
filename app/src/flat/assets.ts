import type { Scene, Layer, Project, AssetControl, AssetCondition, MediaItem } from '@/model/types';
import { makeLayer, makeScene } from '@/model/factory';
import { clamp, uid } from '@/model/math';
import { canRig, lockedArt } from './context';
import { trackLabel } from '@/model/tracks';
import { rawValue } from '@/model/interpolate';
import { createNode, withDescendants } from '@/nodes/graph';
import type { Port } from '@/nodes/types';

export const MAX_CONTROLS = 48,
  MAX_CHOICES = 24;
export const controlKinds = ['Switch', 'Variants', 'Slider'] as const;
export const linked = (p: Project, source: Scene) =>
  Object.values(p.scenes).flatMap((sc) => sc.layers.filter((l) => l.child === source.id));
export const sourceLayers = (sc: Scene) => sc.layers.filter((l) => canRig(l) && !l.guide);
export const variantLayers = (sc: Scene) => sourceLayers(sc).filter((l) => !l.drawGroup || !!l.folder);
export function channelsFor(l: Layer) {
  const keys = ['rot', 'opacity', 'x', 'y', 'sx', 'sy', 'ax', 'ay', 'skew'];
  if (l.type === 'shape') keys.push('width', 'height', 'round', 'stroke', ...(l.morphTo ? ['morph'] : []));
  if (l.type === 'text') keys.push('size', 'stroke');
  if (['shape', 'text', 'solid'].includes(l.type)) keys.push('hue');
  if (l.type !== 'group') keys.push('bend');
  if (l.path) keys.push('path');
  return [...new Set([...keys, ...Object.keys(l.props)])]
    .filter((k) => !l.props[k]?.control || l.props[k]?.control === 'smooth')
    .map((k) => [k, trackLabel(l, k, true)]);
}
export function controlValue(def: AssetControl, v: number) {
  if (!Number.isFinite(v)) v = def.initial;
  return def.kind === 'Slider' ? clamp(v, def.min, def.max) : clamp(Math.round(v), 0, def.states.length - 1);
}
export function syncInstance(layer: Layer, source: Scene, frame = 0) {
  if (!source.character) return;
  const definitions = source.character.controls;
  layer.icon = 'PackageOpen';
  for (const key of Object.keys(layer.props))
    if (layer.props[key].control && !definitions.some((c) => c.key === key)) {
      delete layer.props[key];
      layer.show = layer.show?.filter((k) => k !== key);
      layer.favs = layer.favs?.filter((k) => k !== key);
    }
  for (const d of definitions) {
    const t = (layer.props[d.key] ??= { v: d.initial, keys: [] });
    if (!d.animate && t.keys.length) {
      t.v = rawValue(t, frame);
      t.keys = [];
    }
    t.v = controlValue(d, t.v);
    t.label = d.name;
    t.control = d.animate ? (d.kind === 'Slider' ? 'smooth' : 'discrete') : 'fixed';
    for (const k of t.keys) {
      k.v = controlValue(d, k.v);
      if (d.kind !== 'Slider') k.e = 'Hold';
    }
  }
}
/** A removed state must not silently change which surviving variant a key
 * selects. Slots reference the original UI order, so renaming is harmless. */
export function updateControl(
  p: Project,
  source: Scene,
  key: string,
  next: AssetControl | undefined,
  f: number,
  slots?: number[]
) {
  const defs = source.character!.controls,
    index = defs.findIndex((c) => c.key === key);
  if (next) {
    if (index >= 0) defs[index] = next;
    else defs.push(next);
  } else if (index >= 0) defs.splice(index, 1);
  // Conditions on a removed property can never fire; drop them so the
  // remaining definitions stay valid. (Adding a definition must not prune
  // rules that reference properties added later.)
  if (!next) {
    for (const d of defs) {
      if (d.when?.property === key) delete d.when;
      if (d.actions) d.actions = d.actions.filter((a) => a.property !== key);
    }
  }
  for (const l of linked(p, source)) {
    const t = l.props[key];
    if (t && next?.kind === 'Variants' && slots) {
      const remap = (v: number) => {
        const at = slots.indexOf(Math.round(v));
        return at < 0 ? next.initial : at;
      };
      t.v = remap(t.v);
      for (const k of t.keys) k.v = remap(k.v);
    }
    syncInstance(l, source, f);
  }
  syncAssetNodeSlots(source);
}
/** Public slots of the "Node Asset Properties" node inside a converted node
 * asset, rebuilt from the shared property definitions. Slot ids are the
 * property keys, so wires survive renames and reordering. */
export function assetPropertyPorts(source: Scene): Port[] {
  return (source.character?.controls ?? []).map((d) => ({
    id: d.key,
    title: d.name,
    type: d.kind === 'Switch' ? 'boolean' : 'value',
    initial: d.initial,
    ...(d.kind === 'Slider'
      ? { range: [d.min, d.max, true] as readonly [number, number, boolean] }
      : d.kind === 'Variants'
        ? { range: [0, Math.max(0, d.states.length - 1), true] as readonly [number, number, boolean] }
        : {}),
  }));
}
export function syncAssetNodeSlots(source: Scene) {
  for (const layer of source.layers) {
    const graph = layer.nodeGraph;
    if (!graph) continue;
    for (const node of graph.nodes) {
      if (node.kind !== 'assetInput') continue;
      const slots = assetPropertyPorts(source);
      const keys = new Set(slots.map((slot) => slot.id));
      node.slots = slots;
      graph.links = graph.links.filter((link) => link.from !== node.id || keys.has(link.output));
      for (const key of Object.keys(node.values)) if (!keys.has(key)) delete node.values[key];
    }
  }
}
export const conditionOps = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte'] as const;
/** Evaluate one property condition against a values-by-key map. A missing
 * controlling property never satisfies a `when`, so dependents stay inert. */
export function conditionMet(cond: AssetCondition | undefined, values: Record<string, number>) {
  if (!cond) return true;
  const actual = values[cond.property];
  if (actual === undefined || !Number.isFinite(actual)) return false;
  switch (cond.op) {
    case 'eq':
      return actual === cond.value;
    case 'ne':
      return actual !== cond.value;
    case 'gt':
      return actual > cond.value;
    case 'gte':
      return actual >= cond.value;
    case 'lt':
      return actual < cond.value;
    case 'lte':
      return actual <= cond.value;
  }
}
/** Normalized value of every property on one instance, keyed by property key. */
export function assetValuesFor(source: Scene, read: (d: AssetControl) => number): Record<string, number> {
  const values: Record<string, number> = Object.create(null);
  for (const d of source.character?.controls ?? []) values[d.key] = controlValue(d, read(d));
  return values;
}
/** A property is inert while its `when` condition is false. */
export const controlActive = (d: AssetControl, values: Record<string, number>) =>
  conditionMet(d.when, values);
/** Only the view of the child changes. Never modify source artwork, never
 * reuse an instance's visibility/track overrides in its sibling. */
export function applyControls(source: Scene, read: (d: AssetControl) => number) {
  if (!source.character?.controls.length) return source;
  const values = assetValuesFor(source, read);
  const visible = new Map<string, boolean>();
  const inputs = new Map<string, Record<string, number>>();
  const setChannel = (id: string, channel: string, value: number) => {
    const map = inputs.get(id) || Object.create(null);
    map[channel] = value;
    inputs.set(id, map);
  };
  for (const d of source.character.controls) {
    if (!controlActive(d, values)) continue;
    const value = values[d.key];
    if (d.graphOnly) continue;
    if (d.kind === 'Slider') {
      const t = d.target;
      if (!t) continue;
      setChannel(t.id, t.channel, value);
    } else {
      const on = new Set(d.states[value]?.ids ?? []);
      for (const state of d.states)
        for (const id of state.ids) visible.set(id, on.has(id) && visible.get(id) !== false);
    }
  }
  // Conditional rules run after the plain properties, in definition order,
  // so an explicit "when … show/hide/set" rule wins over a state's layers.
  for (const d of source.character.controls) {
    if (!controlActive(d, values)) continue;
    for (const action of d.actions ?? []) {
      if (!conditionMet(action, values)) continue;
      for (const id of action.hide ?? []) visible.set(id, false);
      for (const id of action.show ?? []) visible.set(id, true);
      if (action.target) setChannel(action.target.id, action.target.channel, action.target.value);
    }
  }
  return {
    ...source,
    layers: source.layers.map((l) => {
      const tracks = inputs.get(l.id);
      if (!tracks && !visible.has(l.id)) return l;
      const next = { ...l };
      if (visible.has(l.id)) next.hidden = !visible.get(l.id);
      if (tracks) {
        next.props = { ...l.props };
        for (const [k, v] of Object.entries(tracks)) next.props[k] = { v, keys: [] };
      }
      return next;
    }),
  };
}
/** Preserve relationships wholly inside the artwork. Moving only half a rig
 * across a scene boundary would silently change animation, so refuse it. */
export function conversionProblem(sc: Scene, group: Layer) {
  if (!group.drawGroup && !group.nodeGraph) return 'Choose a draw group or Node Graph layer first.';
  const all = withDescendants(sc, [group.id]),
    included = new Set(all.map((o) => o.id));
  const linkedTime = new Set(all.map((l) => l.timeLink).filter(Boolean));
  if (all.length < 2) return 'Draw or add artwork to this group first.';
  if (all.some((l) => lockedArt(sc, l))) return 'Unlock the group and its layers before converting.';
  if (all.some((l) => l.space || l.type === 'camera'))
    return 'Keep cameras and spatial layers outside a 2D draw asset.';
  for (const l of sc.layers) {
    const refs = [
      l.parent,
      l.matte,
      ...(l.skeleton?.parts?.map((p) => p.layer) ?? []),
      ...(l.skeleton?.symbols?.map((s) => s.layer) ?? []),
      l.target,
      l.space?.target,
      l.space?.ikTarget,
      l.space?.pole,
      l.space?.focusTarget,
      ...Object.values(l.props).flatMap((t) => [t.link?.id, t.bake?.original?.link?.id]),
      ...(l.nodeGraph?.nodes.map((n) => String(n.values.layer || '')) || []),
    ];
    if (l.timeLink && linkedTime.has(l.timeLink) && !included.has(l.id))
      return 'Unlink timing across the group boundary first.';
    if (
      refs.some((id) => id && included.has(id) !== included.has(l.id) && sc.layers.some((s) => s.id === id))
    )
      return 'Keep parents, cutouts, mattes and linked layers together in the group before converting.';
  }
  return '';
}
export function convertGroup(
  p: Project,
  sc: Scene,
  group: Layer,
  name: string,
  shift: (l: Layer, delta: number) => void
) {
  const all = withDescendants(sc, [group.id]);
  const start = clamp(Math.min(...all.map((l) => l.in)), 0, sc.n - 1),
    end = Math.max(...all.map((l) => l.out));
  const source = makeScene(name, sc.w, sc.h, sc.fps, sc.n - start);
  source.character = { controls: [] };
  source.layers = all;
  const asset: MediaItem = { type: 'comp', id: uid(), scene: source.id, name, w: sc.w, h: sc.h };
  const instance = makeLayer('comp', name, asset.id, sc, '#9f8bf1');
  instance.child = source.id;
  instance.in = start;
  instance.out = end;
  instance.cycle = 'Loop';
  instance.folder = group.folder;
  delete group.folder;
  if (start) for (const item of all) shift(item, -start);
  const ids = new Set(all.map((l) => l.id));
  source.markers = sc.markers
    .filter((m) => m.layer && ids.has(m.layer))
    .map((m) => ({ ...m, f: m.f - start }));
  sc.markers = sc.markers.filter((m) => !m.layer || !ids.has(m.layer));
  const at = sc.layers.indexOf(all[0]);
  sc.layers = sc.layers.filter((l) => !ids.has(l.id));
  sc.layers.splice(at, 0, instance);
  p.media.unshift(asset);
  p.scenes[source.id] = source;
  syncInstance(instance, source);
  return { instance, source, asset };
}
/** Convert a Node Graph layer to a reusable node asset. The group, its member
 * layers and its graph move into an editable source scene; the timeline keeps
 * one linked instance. Inside the source graph, "Node Asset Properties"
 * exposes every asset property as a socket and "Node Asset Output" publishes
 * the processed layer/image/audio signal. */
export function convertNodeGroup(
  p: Project,
  sc: Scene,
  group: Layer,
  name: string,
  shift: (l: Layer, delta: number) => void
) {
  const result = convertGroup(p, sc, group, name, shift);
  const graphLayer = result.source.layers.find((l) => l.nodeGraph);
  if (graphLayer?.nodeGraph) {
    const g = graphLayer.nodeGraph;
    const nodes = g.nodes.filter((n) => n.kind !== 'assetInput' && n.kind !== 'assetOutput');
    const left = nodes.length ? Math.min(...nodes.map((n) => n.x)) : 0,
      right = nodes.length ? Math.max(...nodes.map((n) => n.x)) : 420,
      y = nodes.length
        ? Math.round((Math.min(...nodes.map((n) => n.y)) + Math.max(...nodes.map((n) => n.y))) / 2)
        : 0;
    if (!g.nodes.some((n) => n.kind === 'assetInput')) {
      const input = createNode('assetInput', left - 290, y);
      input.label = 'Node Asset Properties';
      input.slots = assetPropertyPorts(result.source);
      g.nodes.push(input);
    }
    if (!g.nodes.some((n) => n.kind === 'assetOutput')) {
      const output = createNode('assetOutput', right + 290, y);
      output.label = 'Node Asset Output';
      g.nodes.push(output);
      // Preserve existing output routing/settings while exposing the same
      // processed signal. Multiple outputs are ambiguous, so leave those for
      // the user to wire explicitly rather than silently changing the graph.
      for (const [kind, port] of [
        ['imageOut', 'image'],
        ['audioOut', 'audio'],
      ] as const) {
        const candidates = g.nodes.filter((node) => node.kind === kind && !node.muted);
        if (candidates.length !== 1) continue;
        const terminal = candidates[0];
        const wire = g.links.find((link) => link.to === terminal.id && link.input === port);
        if (!wire) continue;
        wire.to = output.id;
        g.links.push({ from: output.id, output: port, to: terminal.id, input: port });
      }
    }
  }
  return result;
}
/** Searchable, bulk-editable layer selection for asset visibility rules.
 * With hundreds of layers the designer filters by name/type/group path and
 * acts on every match at once instead of scrolling a checkbox list. */
export type LayerBulkAction = 'select' | 'clear' | 'invert' | 'only';
export function layerPath(sc: Scene, layer: Layer): string {
  const names: string[] = [];
  let folder = layer.folder,
    guard = 0;
  while (folder && guard++ < 25) {
    const parent = sc.layers.find((l) => l.id === folder);
    if (!parent) break;
    names.unshift(parent.name);
    folder = parent.folder;
  }
  return names.join(' / ');
}
export const layerSearchText = (sc: Scene, layer: Layer) =>
  `${layer.name} ${layer.type} ${layerPath(sc, layer)}`.toLowerCase();
export function filterLayers<T extends Layer>(sc: Scene, layers: T[], query: string): T[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return layers;
  return layers.filter((layer) => {
    const text = layerSearchText(sc, layer);
    return tokens.every((token) => text.includes(token));
  });
}
export function bulkLayers(
  current: string[],
  matches: Pick<Layer, 'id'>[],
  action: LayerBulkAction
): string[] {
  const ids = matches.map((m) => m.id),
    on = new Set(current);
  if (action === 'select') for (const id of ids) on.add(id);
  else if (action === 'clear') for (const id of ids) on.delete(id);
  else if (action === 'invert') for (const id of ids) on.has(id) ? on.delete(id) : on.add(id);
  else return ids;
  return [...on];
}
export function validDefinitions(list: AssetControl[]) {
  if (!Array.isArray(list) || list.length > MAX_CONTROLS) return false;
  const safe = (s: string) =>
    typeof s === 'string' &&
    /^[-a-zA-Z0-9_]{1,64}$/.test(s) &&
    !['constructor', 'prototype', '__proto__'].includes(s);
  const keySet = new Set(list.map((c) => c?.key));
  const validCondition = (cond: AssetCondition | undefined, owner: string) =>
    cond === undefined ||
    (cond &&
      typeof cond.property === 'string' &&
      cond.property !== owner &&
      keySet.has(cond.property) &&
      (conditionOps as readonly string[]).includes(cond.op) &&
      Number.isFinite(cond.value));
  const names = new Set<string>();
  for (const c of list) {
    if (
      !c ||
      !safe(c.key) ||
      !c.key.startsWith('a2_') ||
      names.has(c.key) ||
      typeof c.name !== 'string' ||
      !controlKinds.includes(c.kind) ||
      typeof c.animate !== 'boolean' ||
      (c.graphOnly !== undefined && typeof c.graphOnly !== 'boolean') ||
      !Number.isFinite(c.initial) ||
      !Number.isFinite(c.min) ||
      !Number.isFinite(c.max) ||
      c.min >= c.max ||
      !Array.isArray(c.states) ||
      c.states.length > MAX_CHOICES
    )
      return false;
    names.add(c.key);
    if (c.kind === 'Slider') {
      if (
        (!c.graphOnly && (!c.target || !safe(c.target.id) || !safe(c.target.channel))) ||
        (c.target !== undefined && (!safe(c.target.id) || !safe(c.target.channel))) ||
        c.initial < c.min ||
        c.initial > c.max
      )
        return false;
    } else if (
      c.states.length < 2 ||
      (c.kind === 'Switch' && c.states.length !== 2) ||
      !Number.isInteger(c.initial) ||
      c.initial < 0 ||
      c.initial >= c.states.length
    )
      return false;
    for (const s of c.states)
      if (!s || typeof s.label !== 'string' || !Array.isArray(s.ids) || !s.ids.every(safe)) return false;
    if (!validCondition(c.when, c.key)) return false;
    if (c.actions !== undefined && !Array.isArray(c.actions)) return false;
    for (const action of c.actions ?? []) {
      if (!action || !validCondition(action, c.key)) return false;
      if (action.show !== undefined && (!Array.isArray(action.show) || !action.show.every(safe)))
        return false;
      if (action.hide !== undefined && (!Array.isArray(action.hide) || !action.hide.every(safe)))
        return false;
      if (
        action.target !== undefined &&
        (!action.target ||
          !safe(action.target.id) ||
          !safe(action.target.channel) ||
          !Number.isFinite(action.target.value))
      )
        return false;
    }
  }
  // `when` dependencies must be acyclic: A waits for B waits for A can never
  // settle.
  if (list.length > 1) {
    const visiting = new Set<string>(),
      done = new Set<string>();
    const visit = (key: string): boolean => {
      if (done.has(key)) return true;
      if (visiting.has(key)) return false;
      visiting.add(key);
      const def = list.find((c) => c.key === key);
      const ok = !def?.when || visit(def.when.property);
      visiting.delete(key);
      done.add(key);
      return ok;
    };
    for (const c of list) if (!visit(c.key)) return false;
  }
  return true;
}
