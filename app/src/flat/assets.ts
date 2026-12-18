import type { Scene, Layer, Project, AssetControl, MediaItem } from '@/model/types';
import { makeLayer, makeScene } from '@/model/factory';
import { clamp, uid } from '@/model/math';
import { canRig, lockedArt } from './context';
import { trackLabel } from '@/model/tracks';
import { rawValue } from '@/model/interpolate';
import { withDescendants } from '@/nodes/graph';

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
}
/** Only the view of the child changes. Never modify source artwork, never
 * reuse an instance's visibility/track overrides in its sibling. */
export function applyControls(source: Scene, read: (d: AssetControl) => number) {
  if (!source.character?.controls.length) return source;
  const visible = new Map<string, boolean>();
  const inputs = new Map<string, Record<string, number>>();
  for (const d of source.character.controls) {
    const value = controlValue(d, read(d));
    if (d.kind === 'Slider') {
      const t = d.target;
      if (!t) continue;
      const map = inputs.get(t.id) || Object.create(null);
      map[t.channel] = value;
      inputs.set(t.id, map);
    } else {
      const on = new Set(d.states[value]?.ids ?? []);
      for (const state of d.states)
        for (const id of state.ids) visible.set(id, on.has(id) && visible.get(id) !== false);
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
  if (!group.drawGroup) return 'Choose a draw group first.';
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
export function validDefinitions(list: AssetControl[]) {
  if (!Array.isArray(list) || list.length > MAX_CONTROLS) return false;
  const safe = (s: string) =>
    typeof s === 'string' &&
    /^[-a-zA-Z0-9_]{1,64}$/.test(s) &&
    !['constructor', 'prototype', '__proto__'].includes(s);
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
        !c.target ||
        !safe(c.target.id) ||
        !safe(c.target.channel) ||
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
  }
  return true;
}
