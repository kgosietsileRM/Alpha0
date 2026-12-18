import { graphDocument } from '@/commands/nodes';
import { fxKey as property } from '@/model/finishing';
import { val } from '@/model/interpolate';
import type { Layer, Scene } from '@/model/types';
import { ownerOf } from '@/nodes/graph';
import { sceneFrame, driven } from '@/nodes/runtime';
import { routed } from '@/reel/guard';
import { fxKey, pass } from '@/reel/specs';
import type { Settings } from '@/reel/types';
import { L, scene, setValue } from '@/state/access';
import { editFrame, readUI } from '@/state/editor';
import { mutate } from '@/state/history';
import { isLens, pictureTools, tools } from './catalog';
import type { Address } from './Launch';

type Port = { group: string; node: string };
export type InputStage = { layer: string; unit: string } | Port;
export interface Binding {
  name: string;
  target: Address;
  values: Settings;
  protected: Set<string>;
  locked: boolean;
  off: boolean;
  source: InputStage;
  blend?: string;
  write: (k: string, v: number) => void;
}
function upstream(sc: Scene, l: Layer, id: string) {
  const g = ownerOf(sc, l.id);
  const node = g?.nodeGraph.nodes.find((n) => n.clipFx?.unit === id && n.clipFx.layer === l.id);
  if (g && node && routed(sc, g.id, node.id)) return { g, node };
}
/** Resolve by permanent IDs after every edit/undo, including nested module
 * definitions. Evaluated socket overrides are read-only, never baked by a preset. */
export function resolve(target: Address): Binding | undefined {
  const sc = scene(),
    f = readUI().frame;
  const { scope, owner, unit, kind } = target;
  if (sc.id !== target.scene) return;
  const g = scope === 'node' ? graphDocument(owner) : undefined;
  const n = g?.nodeGraph.nodes.find((n) => n.id === unit && n.kind === kind);
  const layer = scope === 'node' ? L(n?.clipFx?.layer, sc) : L(owner, sc);
  const fx =
    scope === 'layer' && isLens(kind)
      ? layer?.fx.find((t) => t.id === unit && t.type === pictureTools[kind].layer)
      : undefined;
  const clip =
    scope !== 'layer'
      ? layer?.reel?.rack?.find((u) => u.id === (n?.clipFx?.unit ?? unit) && u.kind === kind)
      : undefined;
  if (scope === 'node' ? !n : !layer || (!fx && !clip)) return;
  const link = scope === 'clip' && layer ? upstream(sc, layer, unit) : undefined;
  const graph = g ?? link?.g,
    node = n ?? link?.node;
  const port =
    graph && node ? { group: graph.id.split(':')[0], node: (target.prefix ?? '') + node.id } : undefined;
  const inputs = port ? sceneFrame(sc, f).graphs.get(port.group)?.inputs.get(port.node) : undefined;
  const live = !!(port && n?.clipFx && routed(sc, port.group, port.node));
  const protectedKeys = new Set<string>(),
    tracks = new Map<string, string>();
  const values = pass(unit, kind, (k) => {
    const path =
      fx && isLens(kind)
        ? pictureTools[kind].primary === k
          ? fx.id
          : property(fx.id, k)
        : clip
          ? fxKey(clip, k)
          : undefined;
    const t = path ? layer?.props[path] : undefined;
    if (graph && node && graph.nodeGraph.links.some((w) => w.to === node.id && w.input === k)) {
      protectedKeys.add(k);
      return inputs?.[k] ?? node.values[k];
    }
    if (layer && path && (!n || live || t?.keys.length || t?.link || t?.expr)) {
      if (
        t?.bake ||
        t?.expr ||
        t?.link ||
        driven(layer, path, editFrame(), sc) ||
        (!layer.reel?.react?.off && layer.reel?.react?.key === path)
      )
        protectedKeys.add(k);
      tracks.set(k, path);
      return val(layer, path, f, sc);
    }
    return n?.values[k];
  }).values;
  return {
    name: (g ?? layer)!.name,
    target,
    values,
    locked: !!(layer?.lock || g?.lock),
    protected: protectedKeys,
    source: port ?? { layer: owner, unit },
    off: !!(fx?.off || clip?.off || layer?.bypass || n?.muted || g?.nodeGraph.disabled),
    blend: fx?.blend,
    write: (k, v) => {
      const path = tracks.get(k);
      if (path && layer) setValue(layer, path, v);
      else if (n) n.values[k] = v;
    },
  };
}
export function change(target: Address, patch: Settings) {
  const b = resolve(target);
  if (!b || b.locked) return;
  const spec = tools[target.kind];
  const next = pass(target.unit, target.kind, (k) => patch[k]).values;
  const keys = Object.keys(spec.params).filter(
    (k) => !b.protected.has(k) && Object.hasOwn(patch, k) && b.values[k] !== next[k]
  );
  if (keys.length) mutate(() => keys.forEach((k) => b.write(k, next[k])));
}
