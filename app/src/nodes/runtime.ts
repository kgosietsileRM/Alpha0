import { innerSignals } from './modules';
import { availableCreative, useCreativePlugins } from '@/alpha/creativePlugins';
import { readMap } from '@/surface/readMap';
import { clipBand } from '@/reel/bands';
import {
  boxFor,
  localTime,
  objectMatrix,
  sources,
  samplePicture,
  pictureAlpha,
  world,
} from '@/engine/compositor';
import { baseValue, rawValue } from '@/model/interpolate';
import { isIn } from '@/model/tracks';
import { mod } from '@/model/math';
import type { Layer, Scene, Project } from '@/model/types';
import { editor, type EditorState } from '@/state/editor';
import { applySwitch, isBaked, limitProperty } from './channels';
import { compileGraph, evaluateGraph, type Program, type Sampler } from './evaluate';
import { ancestors, isGraph } from './graph';
import type { Driver, GraphResult, NodeGraph, NodeType } from './types';

interface SceneFrame {
  surfaces: Map<string, import('@/space/data').Surface3>;
  graphs: Map<string, GraphResult>;
  channels: Map<string, Map<string, Driver>>;
  layers: Map<string, Layer>;
  images: Set<string>;
  audio: Set<string>;
}
const frameData = (): SceneFrame => ({
  graphs: new Map(),
  surfaces: new Map(),
  channels: new Map(),
  layers: new Map(),
  images: new Set(),
  audio: new Set(),
});
const empty = frameData();
interface SceneCache {
  project: Project;
  formula: EditorState['formula'];
  installedPlugins: ReturnType<typeof useCreativePlugins.getState>['items'];
  programs: Program[];
  switches: Map<Layer, string[]>;
  frames: Map<number, SceneFrame>;
}
let cache = new WeakMap<Scene, SceneCache>();
let sampling = false;
let audioCache: WeakMap<Scene, SceneCache> | undefined;
/** Audio-only compiled programs and samples must never replace the visual cache. */
export function audioPrograms() {
  return new WeakMap<Scene, SceneCache>();
}
export function sampleAudioGraph<T>(mix: () => T, programs = audioPrograms()): T {
  if (audioCache) return mix();
  audioCache = programs;
  try {
    return mix();
  } finally {
    audioCache = undefined;
  }
}
let preview: WeakMap<Scene, SceneCache> | undefined;
/** Draft objects can change on each pointer move. Scope their samples to one
 * synchronous paint, sharing the result across all layers, masks and overlays. */
export function paintDraft(paint: () => void) {
  if (!editor().pending || preview) return paint();
  preview = new WeakMap();
  try {
    paint();
  } finally {
    preview = undefined;
  }
}
export function clearNodeCache() {
  cache = new WeakMap();
}

/** Inputs read the original track, never another live write to that same track.
 * The guard also covers expressions, pick-whips and audio level callbacks. */
const sampler: Sampler = {
  tile: typeof document === 'undefined' ? undefined : readMap,
  rigPlane:
    typeof DOMMatrix === 'undefined'
      ? undefined
      : (l, sc, f) => {
          const m = world(l, f, sc).inverse();
          return [m.a, m.b, m.c, m.d, m.e, m.f];
        },
  mask: typeof document === 'undefined' ? undefined : (...args) => pictureAlpha(...args),
  sample: typeof document === 'undefined' ? undefined : (...args) => samplePicture(...args),
  read: (l, key, f, sc) => baseValue(l, key, f, sc, 0, true),
  space(l, group, f, sc) {
    if (typeof DOMMatrix === 'undefined') return;
    // sampling is guarded here; both transforms see the same un-driven scene.
    const transform = objectMatrix(group, f, sc)
      .inverse()
      .multiply(objectMatrix(l, f, sc));
    return { transform, bounds: boxFor(l, f, sc), exposure: l.in + localTime(l, f, sc) };
  },
  band: (l, f, sc, band) => clipBand(l, f, sc, sources[l.src], band),
  peak(l, f, sc) {
    const s = sources[l.src];
    if (!s?.peaks || !s.duration || !isIn(l, f)) return 0;
    const local = baseValue(l, 'source', f, sc, 0, true);
    const n = s.duration * sc.fps,
      edge = Math.max(0, n - 1);
    let t = l.reverse ? edge - local : local;
    if (l.cycle === 'Loop') t = mod(t, n);
    else if (l.cycle === 'Ping-pong') t = edge ? edge - Math.abs(mod(t, 2 * edge) - edge) : 0;
    const i = Math.floor((t * s.peaks.length) / n);
    return s.peaks[i] ?? 0;
  },
};
/** Programs for isolated previews, keyed by scene, graph identity and
 * definition set: playback re-evaluates the same study graph every frame,
 * so compiling once per study (instead of per frame) keeps the preview
 * smooth. Tweaks replace the graph object, which misses the cache. */
const previewPrograms = new WeakMap<Scene, WeakMap<object, Map<string, Program>>>();
const definitionIds = new WeakMap<object, number>();
let definitionSeq = 0;
const definitionId = (defs: object) => {
  let id = definitionIds.get(defs);
  if (id === undefined) definitionIds.set(defs, (id = ++definitionSeq));
  return id;
};
const overriddenDefinitions = new WeakMap<object, WeakMap<object, NodeType[]>>();
function previewDefinitions(type: string | undefined, body: NodeGraph): NodeType[] {
  const base = editor().project.nodeTypes ?? [];
  if (!type) return base;
  let byBody = overriddenDefinitions.get(base);
  if (!byBody) overriddenDefinitions.set(base, (byBody = new WeakMap()));
  let mapped = byBody.get(body);
  if (!mapped) {
    mapped = base.map((d) => (d.id === type ? { ...d, body } : d));
    byBody.set(body, mapped);
  }
  return mapped;
}
function previewProgram(
  sc: Scene,
  g: import('./graph').GraphLayer,
  definitions: NodeType[],
  focus: string
): Program {
  const [owner, type] = g.id.split(':');
  const root = type && sc.layers.find((l) => l.id === owner);
  let byGraph = previewPrograms.get(sc);
  if (!byGraph) previewPrograms.set(sc, (byGraph = new WeakMap()));
  let byKey = byGraph.get(g.nodeGraph);
  if (!byKey) byGraph.set(g.nodeGraph, (byKey = new Map()));
  const key = g.id + '·' + definitionId(definitions) + '·' + focus;
  let program = byKey.get(key);
  if (!program) {
    program = compileGraph(sc, root && isGraph(root) ? root : g, false, definitions, focus);
    byKey.set(key, program);
  }
  return program;
}
function previewRoot(sc: Scene, g: import('./graph').GraphLayer) {
  const [owner, type] = g.id.split(':');
  const root = type && sc.layers.find((l) => l.id === owner);
  return { root: root && isGraph(root) ? root : g, type, prefix: g.instancePath ?? '' };
}
/** Isolated material study. A draft cannot apply outputs, replace the scene
 * cache or feed back into itself through an animated property. */
export function previewNetwork(sc: Scene, g: import('./graph').GraphLayer, f: number, focus: string) {
  const old = sampling;
  sampling = true;
  try {
    // Compile in the real member context so incoming wires and overrides on
    // this particular instance remain visible in a shared material study.
    const { prefix } = previewRoot(sc, g);
    const program = previewProgram(sc, g, previewDefinitions(g.id.split(':')[1], g.nodeGraph), prefix + focus);
    return innerSignals(evaluateGraph(program, f, sampler), prefix);
  } finally {
    sampling = old;
  }
}
/** One timed evaluation for the Profile graph action: per-node milliseconds,
 * slowest first, plus the total. Always compiles fresh with timing on. */
export function profileNetwork(sc: Scene, g: import('./graph').GraphLayer, f: number) {
  const old = sampling;
  sampling = true;
  try {
    const { root, type } = previewRoot(sc, g);
    const program = compileGraph(sc, root, false, previewDefinitions(type, g.nodeGraph), undefined, {
      timing: true,
    });
    const result = evaluateGraph(program, f, sampler);
    const rows = [...(result.times ?? [])]
      .map(([id, ms]) => ({ id, ms }))
      .sort((a, b) => b.ms - a.ms);
    return { total: rows.reduce((sum, r) => sum + r.ms, 0), rows };
  } finally {
    sampling = old;
  }
}
export function sceneFrame(sc: Scene, f: number): SceneFrame {
  if (sampling) return empty;
  const state = editor();
  const frames = audioCache ?? preview ?? cache;
  const reusable = !!audioCache || !!preview || !state.pending || state.project.scenes[sc.id] === sc;
  let entry = frames.get(sc);
  if (
    !entry ||
    entry.project !== state.project ||
    entry.formula !== state.formula ||
    entry.installedPlugins !== useCreativePlugins.getState().items
  ) {
    const groups = sc.layers
      .filter(isGraph)
      .sort((a, b) => ancestors(a, sc).length - ancestors(b, sc).length);
    const switches = new Map<Layer, string[]>();
    for (const l of sc.layers) {
      const baked = Object.keys(l.props).filter((k) => k.startsWith('node') && l.props[k].bake);
      if (baked.length) switches.set(l, baked);
    }
    entry = {
      project: state.project,
      formula: state.formula,
      installedPlugins: useCreativePlugins.getState().items,
      programs: groups.map((group) =>
        compileGraph(
          sc,
          group,
          !!audioCache,
          (sc === state.project.scenes[sc.id] ? state.project : state.workingProject()).nodeTypes
        )
      ),
      switches,
      frames: new Map(),
    };
    frames.set(sc, entry);
  }
  if (!entry.programs.length && !entry.switches.size) return empty;
  const existing = entry.frames.get(f);
  if (existing && reusable) return existing;
  // The monitor reads the draft and React reads its committed snapshot. Share
  // immutable signals (in particular grids and rasters), never the underlying
  // layers. Any edit, nested instance, or audio mix isolates its own results.
  let shared: SceneFrame['graphs'] | undefined;
  if (!state.pending && frames === cache) {
    const draft = state.workingProject().scenes[sc.id],
      snapshot = state.project.scenes[sc.id];
    const other = sc === draft ? snapshot : sc === snapshot ? draft : undefined;
    const peer = other && cache.get(other);
    if (
      peer?.project === state.project &&
      peer.formula === state.formula &&
      peer.installedPlugins === useCreativePlugins.getState().items
    )
      shared = peer.frames.get(f)?.graphs;
  }
  const frame = frameData();
  function switchAt(l: Layer, key: string, v: number) {
    const target = frame.layers.get(l.id) ?? { ...l };
    applySwitch(target, key, v);
    frame.layers.set(l.id, target);
  }
  sampling = true;
  try {
    for (const [l, keys] of entry.switches)
      for (const key of keys) {
        if (isBaked(l.props[key], f)) switchAt(l, key, rawValue(l.props[key], f));
      }
    for (const program of entry.programs) {
      const group = program.group;
      const result = shared?.get(group.id) ?? evaluateGraph(program, f, sampler);
      frame.graphs.set(group.id, result);
      const hidden = (l: Layer) => (frame.layers.get(l.id) ?? l).hidden;
      if (
        !availableCreative(group.pluginDependency) ||
        group.nodeGraph.disabled ||
        !isIn(group, f) ||
        hidden(group) ||
        ancestors(group, sc).some(hidden)
      )
        continue;
      for (const [id, finish] of result.surfaces ?? []) frame.surfaces.set(id, finish);
      for (const id of result.replaceImage) frame.images.add(id);
      for (const id of result.replaceAudio) frame.audio.add(id);
      for (const [id, skeleton] of result.rigs ?? []) {
        const original = frame.layers.get(id) ?? program.byId.get(id);
        if (original) frame.layers.set(id, { ...original, skeleton });
      }
      for (const d of result.drivers) {
        let channels = frame.channels.get(d.layer);
        if (!channels) frame.channels.set(d.layer, (channels = new Map()));
        const previous = channels.get(d.key);
        if (previous && result.values.has(previous.node))
          result.issues.set(previous.node, 'Overridden by a later output');
        channels.set(d.key, d);
        const l = program.byId.get(d.layer)!;
        if (d.key.startsWith('node') && !isBaked(l.props[d.key], f)) switchAt(l, d.key, d.value);
      }
      for (const [id, patch] of result.patches) {
        const src = frame.layers.get(id) ?? program.byId.get(id);
        if (!src) continue;
        const obj = { ...src };
        for (const [key, v] of Object.entries(patch)) {
          if (key === 'points' || key === 'path') {
            if (typeof v !== 'string') {
              obj[key] = v;
              if (key === 'points') delete obj.morphTo;
            }
          } else if (typeof v === 'string') {
            if (key.startsWith('fx:'))
              obj.fx = obj.fx.map((fx) => (fx.id === key.slice(3) ? { ...fx, color: v } : fx));
            else if (key === 'text' || key === 'shape' || key === 'fill' || key === 'strokeColor')
              obj[key] = v;
          }
        }
        frame.layers.set(id, obj);
      }
    }
  } finally {
    sampling = false;
  }
  if (reusable) {
    if (entry.frames.size >= 5) entry.frames.delete(entry.frames.keys().next().value!);
    entry.frames.set(f, frame);
  }
  return frame;
}
/** Limit diagnostics from one evaluated frame, deduplicated, for export
 * preflight (plan 2A): an export must say when output will be truncated
 * instead of silently dropping paths, parts or operations. */
export function limitNotices(frame: SceneFrame): string[] {
  const seen = new Set<string>();
  for (const graph of frame.graphs.values())
    for (const message of graph.issues.values()) if (/limit/i.test(message)) seen.add(message);
  return [...seen];
}
export function driven(l: Layer, key: string, f: number, sc: Scene) {
  if (sampling || !l.folder || isBaked(l.props[key], f)) return undefined;
  return sceneFrame(sc, f).channels.get(l.id)?.get(key);
}
export function liveNumber(l: Layer, key: string, f: number, sc: Scene) {
  const t = l.props[key];
  if (!sampling && isBaked(t, f)) return limitProperty(l, key, rawValue(t, f));
  return driven(l, key, f, sc)?.value;
}
export function layerAt(l: Layer, sc: Scene, f: number) {
  return sceneFrame(sc, f).layers.get(l.id) ?? l;
}
export function isVisible(l: Layer, sc: Scene, f: number) {
  return (liveNumber(l, 'nodeVisible', f, sc) ?? Number(!l.hidden)) >= 0.5;
}
export function audioOn(l: Layer, sc: Scene, f: number) {
  return (liveNumber(l, 'nodeMute', f, sc) ?? Number(!!l.muted)) < 0.5;
}
export function groupResult(l: Layer, sc: Scene, f: number) {
  if (!l.nodeGraph || l.nodeGraph.disabled || !availableCreative(l.pluginDependency) || !isIn(l, f)) return;
  return sceneFrame(sc, f).graphs.get(l.id);
}
