import { sources } from '@/engine/compositor';
import { num } from '@/model/math';
import { val } from '@/model/interpolate';
import type { GraphNode, NodeGraph, Wire } from '@/nodes/types';
import type { Layer, Scene } from '@/model/types';

const MAX_OUTPUT_FRAMES = 24_000_000;
const MAX_TRACKS = 256;
const MAX_NODES = 4096;
const MAX_BYTES = 8 * 1024 * 1024;

type ScalarIn = number | { src: number };

export interface GraphMixNode {
  id: string;
  kind:
    | 'wave'
    | 'value'
    | 'math'
    | 'clamp'
    | 'mix'
    | 'map'
    | 'noise'
    | 'tone'
    | 'fader'
    | 'fadeAudio'
    | 'volume'
    | 'audioOut'
    | 'mixer';
  muted: boolean;
  audio?: number;
  a?: number;
  b?: number;
  nums: Record<string, ScalarIn>;
  wave?: string;
  route?: string;
  mode?: string;
  op?: string;
  curve?: string;
}

export interface GraphMixTrack {
  level: number;
  pan: number;
  start: number;
  end: number;
  fadeIn: number;
  fadeOut: number;
  nodes: GraphMixNode[];
}

export interface GraphMixPlan {
  sr: number;
  fps: number;
  from: number;
  frames: number;
  tracks: GraphMixTrack[];
}

const kinds = new Set([
    'wave',
    'value',
    'math',
    'clamp',
    'mix',
    'map',
    'noise',
    'tone',
    'fader',
    'fadeAudio',
    'volume',
    'audioOut',
    'mixer',
  ]),
  scalarSources = new Set(['wave', 'value', 'math', 'clamp', 'mix', 'map', 'noise']),
  busInputs: Record<string, string[]> = {
    wave: [],
    value: [],
    math: [],
    clamp: [],
    mix: [],
    map: [],
    noise: [],
    tone: [],
    fader: ['audio'],
    fadeAudio: ['audio'],
    volume: ['audio'],
    audioOut: ['audio'],
    mixer: ['a', 'b'],
  },
  scalarInputs: Record<string, string[]> = {
    wave: ['time', 'frequency', 'amplitude', 'phase', 'base'],
    value: ['number'],
    math: ['a', 'b'],
    clamp: ['value', 'min', 'max'],
    mix: ['a', 'b', 'factor'],
    map: ['value', 'a', 'b', 'c', 'd'],
    noise: ['time', 'frequency', 'amplitude', 'seed'],
    tone: ['frequency', 'gain', 'pan'],
    fader: ['level'],
    fadeAudio: ['time', 'start', 'end', 'attack', 'release'],
    volume: ['gain', 'pan'],
    audioOut: ['gain', 'pan'],
    mixer: ['factor'],
  },
  defaults: Record<string, Record<string, number>> = {
    wave: { frequency: 1, amplitude: 50, phase: 0, base: 0 },
    value: { number: 1 },
    math: { a: 0, b: 0 },
    clamp: { value: 0, min: 0, max: 1 },
    mix: { a: 0, b: 1, factor: 0.5 },
    map: { value: 0, a: 0, b: 1, c: 0, d: 100 },
    noise: { frequency: 1, amplitude: 50, seed: 1 },
    tone: { frequency: 220, gain: -24, pan: 0 },
    fader: { level: 75 },
    fadeAudio: { start: 0, end: 6, attack: 0.5, release: 1 },
    volume: { gain: 0, pan: 0 },
    audioOut: { gain: 0, pan: 0 },
    mixer: { factor: 0.5 },
  },
  audioOutKinds = new Set(['tone', 'fader', 'fadeAudio', 'volume', 'mixer']);

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function setting(n: GraphNode, key: string, fallback: string): string {
  const v = n.values?.[key];
  return typeof v === 'string' ? v : v === undefined ? fallback : String(v);
}

function staticGroup(l: Layer): boolean {
  if (l.folder || l.hidden || l.muted || l.solo || l.reel || l.pluginDependency) return false;
  const g = l.nodeGraph;
  if (!g || g.disabled) return false;
  for (const key of ['level', 'pan', 'nodeFadeIn', 'nodeFadeOut', 'nodeVisible', 'nodeMute']) {
    const p = l.props[key];
    if (p && ((p.keys?.length ?? 0) > 0 || p.bake || p.expr || p.link)) return false;
  }
  return true;
}

function graphOrder(graph: NodeGraph): { order: GraphNode[]; incoming: Map<string, Map<string, Wire>> } | undefined {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  if (byId.size !== graph.nodes.length) return;
  const incoming = new Map<string, Map<string, Wire>>();
  for (const w of graph.links) {
    const from = byId.get(w.from),
      to = byId.get(w.to);
    if (!from || !to || !kinds.has(from.kind) || !kinds.has(to.kind)) return;
    const wires = incoming.get(to.id) ?? new Map<string, Wire>();
    if (wires.has(w.input)) return;
    wires.set(w.input, w);
    incoming.set(to.id, wires);
  }
  const state = new Map<string, number>(), order: GraphNode[] = [];
  const visit = (n: GraphNode, trail: Set<string>): boolean => {
    if (state.get(n.id) === 2) return true;
    if (state.get(n.id) === 1 || trail.has(n.id)) return false;
    state.set(n.id, 1);
    trail.add(n.id);
    const wires = incoming.get(n.id);
    if (wires)
      for (const w of wires.values()) if (!visit(byId.get(w.from)!, trail)) return false;
    trail.delete(n.id);
    state.set(n.id, 2);
    order.push(n);
    return true;
  };
  for (const n of graph.nodes) if (!visit(n, new Set())) return;
  const index = new Map(order.map((n, i) => [n.id, i]));
  const ordered = new Map<string, Map<string, Wire>>();
  for (const [id, wires] of incoming) {
    const copy = new Map<string, Wire>();
    for (const [input, w] of wires) {
      const from = byId.get(w.from)!;
      if (!index.has(from.id)) return;
      copy.set(input, w);
    }
    ordered.set(id, copy);
  }
  return { order, incoming: ordered };
}

function planGraph(graph: NodeGraph): GraphMixNode[] | undefined {
  const sorted = graphOrder(graph);
  if (!sorted) return;
  const { order, incoming } = sorted,
    index = new Map(order.map((n, i) => [n.id, i])),
    byId = new Map(order.map((n) => [n.id, n]));
  if (order.length > MAX_NODES) return;
  const planned: GraphMixNode[] = [];
  for (const n of order) {
    if (!kinds.has(n.kind) || n.clipFx) return;
    const wires = incoming.get(n.id) ?? new Map<string, Wire>();
    const out: GraphMixNode = {
      id: n.id,
      kind: n.kind as GraphMixNode['kind'],
      muted: !!n.muted,
      nums: {},
    };
    if (n.kind === 'wave') out.wave = setting(n, 'wave', '');
    if (n.kind === 'tone') out.wave = setting(n, 'wave', '');
    if (n.kind === 'fadeAudio') out.curve = setting(n, 'curve', '');
    if (n.kind === 'mixer' || n.kind === 'map') out.mode = setting(n, 'mode', n.kind === 'map' ? 'Clamp' : '');
    if (n.kind === 'math') out.op = setting(n, 'op', 'Add');
    if (n.kind === 'audioOut') out.route = setting(n, 'route', '');
    const buses = busInputs[n.kind] ?? [],
      scalars = scalarInputs[n.kind] ?? [];
    for (const [input, w] of wires) {
      const from = byId.get(w.from)!;
      if (buses.includes(input)) {
        if (!audioOutKinds.has(from.kind) || w.output !== 'audio') return;
        (out as unknown as Record<string, number>)[input] = index.get(from.id)!;
      } else if (scalars.includes(input)) {
        if (!scalarSources.has(from.kind) || w.output !== 'value') return;
        out.nums[input] = { src: index.get(from.id)! };
      } else return;
    }
    for (const key of scalars) {
      if (out.nums[key]) continue;
      const raw = n.values?.[key];
      if (key === 'time' && (raw === undefined || raw === null)) continue;
      const fallback = defaults[n.kind]?.[key] ?? 0;
      out.nums[key] = num(raw, fallback);
    }
    planned.push(out);
  }
  return planned;
}

/** Serialize a bounded pure-synthesis audio graph scene. Undefined keeps the TypeScript mixer. */
export function graphMixPlan(
  sc: Scene,
  from: number,
  frames: number,
  rate = 1,
  sr = 32000
): GraphMixPlan | undefined {
  if (
    rate !== 1 ||
    !Number.isInteger(from) ||
    from < 0 ||
    !Number.isInteger(frames) ||
    frames < 1 ||
    !Number.isInteger(sr) ||
    sr < 8000 ||
    sr > 192000 ||
    Math.round((frames / sc.fps) * sr) > MAX_OUTPUT_FRAMES
  )
    return;
  if (sc.mix?.length || sc.layers.some((l) => l.solo || l.folder)) return;
  const graphLayers: Layer[] = [];
  for (const l of sc.layers) {
    if (l.nodeGraph) {
      if (!staticGroup(l)) return;
      graphLayers.push(l);
    } else if (
      l.reel ||
      l.child ||
      l.type === 'audio' ||
      sources[l.src]?.channels
    )
      return;
  }
  if (!graphLayers.length || graphLayers.length > MAX_TRACKS) return;
  const n = Math.round((frames / sc.fps) * sr),
    tracks: GraphMixTrack[] = [];
  for (const g of graphLayers) {
    const level = val(g, 'level', from, sc),
      pan = val(g, 'pan', from, sc);
    if (!finite(level) || !finite(pan)) return;
    const nodes = planGraph(g.nodeGraph!);
    if (!nodes || !nodes.some((n) => n.kind === 'audioOut')) return;
    tracks.push({
      level,
      pan,
      start: g.in,
      end: g.out,
      fadeIn: g.fadeIn ?? 0,
      fadeOut: g.fadeOut ?? 0,
      nodes,
    });
  }
  return { sr, fps: sc.fps, from, frames: n, tracks };
}

/** JSON-encode the graph plan; undefined for oversized or malformed plans. */
export function encodeGraphMixPlan(plan: GraphMixPlan): Uint8Array<ArrayBuffer> | undefined {
  let input: Uint8Array<ArrayBuffer>;
  try {
    input = new TextEncoder().encode(JSON.stringify(plan));
  } catch {
    return;
  }
  return input.byteLength > MAX_BYTES ? undefined : input;
}
