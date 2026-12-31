import { classicEffectType } from './layerEffects';
import { FX } from '@/model/constants';
import { shaderNodes } from '@/surface/shaderNodes';
import { shaderFlow, type TileReader } from '@/surface/shaderFlow';
import { fieldNodes } from './fieldCatalog';
import { applyFieldOps, fieldFlow, fieldOf } from './element';
import { ids as mapIDs } from '@/surface/model';
import type { SurfacePass, Style, LightType } from '@/surface/model';
import { isProcessor, processors, fxKey, pass } from '@/reel/specs';
import { rigFlow } from './rigFlow';
import { drawingSpec, drawNumber } from './draw/catalog';
import { drawingNode } from './draw/evaluate';
import {
  curveSamples,
  formatStrokes,
  normalizeCurve,
  pointsOf,
  sampleCurve,
  strokesToGeometry,
} from './draw/sketch';
import { tableOf } from './draw/flow';
import { formatRows } from '@/art/charts';
import type { PathPaint } from './types';
import { spaceFlow } from './spaceFlow';
import { boneKey } from '@/space/data';
import { assets } from '@/space/assets';
import { clamp, mix, num } from '@/model/math';
import { isIn } from '@/model/tracks';
import type { Layer, Point, Scene } from '@/model/types';
import { catalog, specFor, subcategoryFor } from './catalog';
import { expand } from './modules';
import { activePaintPort, applyPaint } from './appearance';
import { editGeometry } from './geometryProperties';
import { closedContour, contourBounds, contourCollider, usable } from './contours';
import { memberInputs, shapeOfBox, type MemberSpace } from './simulationInputs';
import { fluidNodes, physicsNodes, volumeNodes } from './dynamicsCatalog';
import { objectSignal, smooth, unit, vecPoint, type DynamicsContext } from './fields';
import { fluidNode } from './fluids';
import { physicsNode } from './physics';
import { volumeNode } from './volume';
import { channelsFor, defaultChannel, isBaked, limitProperty } from './channels';
import {
  fromLayer,
  geometry,
  line,
  radial,
  rectangle,
  samplePath,
  setGeometryLimitListener,
  transformGeometry,
} from './geometry';
import { editor } from '@/state/editor';
import { bounded, compatible, leafLayers, members, type GraphLayer } from './graph';
import { mainRank } from './schema';
import {
  arrayGrid,
  arrayOnPath,
  arrayPolar,
  bendGeometry,
  instancesOnFaces,
  instancesOnPoints,
  jitterGeometry,
  mirrorGeometry,
  noiseDisplace,
  resampleGeometry,
  reverseGeometry,
  scalePaths,
  simplifyGeometry,
  sliceGeometry,
  smoothGeometry,
  spacedPoints,
  taperGeometry,
  triangulate,
  twistGeometry,
  waveGeometry,
  centroid,
  rotatePaths,
  shearPaths,
  flipPaths,
  offsetPaths,
  roundCorners,
  dashSplit,
  hatchFill,
  scatterInside,
  arraySpiral,
  arrayScatter,
  arcGeometry,
  ringGeometry,
  blobGeometry,
  gridGeometry,
  geometryMeasure,
  geoBounds,
  chamferGeometry,
  explodeGeometry,
  sortGeometry,
  weldGeometry,
  splitCornersGeometry,
  pointsToPath,
  softenGeometry,
  dropShadowGeometry,
  glassGeometry,
  glowGeometry,
  contourGeometry,
  pixelateGeometry,
  gradientScaleGeometry,
  variableStrokeGeometry,
  echoGeometry,
  bevelGeometry,
  gradientTrailGeometry,
  motionBlurGeometry,
  zoomBurstGeometry,
  strokeToFillGeometry,
  bulgeGeometry,
  rippleGeometry,
  halftoneGeometry,
  gradientStrokeGeometry,
  longShadowGeometry,
  convexHullGeometry,
  surfaceFillGeometry,
  gradientBandsGeometry,
  delaunayMesh,
  meshEdgesGeometry,
  meshOutlineGeometry,
  subdivideMeshGeometry,
  smoothMeshGeometry,
  displaceMeshGeometry,
  meshGradientGeometry,
  instanceFillGeometry,
  instancesInShapeGeometry,
  instanceMirrorGridGeometry,
  joinPathsGeometry,
  breakPathsGeometry,
  splineThroughGeometry,
  closePathsGeometry,
  sineGeometry,
  zigzagGeometry,
  bezierGeometry,
  roundedRectGeometry,
  ringsGeometry,
  crosshatchGeometry,
  layeredFillGeometry,
  voronoiGeometry,
  gridMeshGeometry,
  meshDualGeometry,
  polygonTriangulateGeometry,
  meshCentroidsGeometry,
  instancesAlternatingGeometry,
  mirroredRingGeometry,
  instanceExtrudeGeometry,
  bridgePathsGeometry,
  extendPathsGeometry,
  clipBoxGeometry,
  boundsPathGeometry,
  lissajousGeometry,
  roseGeometry,
  randomWalkGeometry,
} from './vectorFx';
import { keyValue } from '@/model/interpolate';
import { scalarNode } from './signals';
import type {
  Geometry,
  GraphNode,
  GraphResult,
  Picture,
  PicturePart,
  Reference,
  Signals,
  SoundBus,
  SoundPart,
  Wire,
} from './types';

export interface Sampler {
  tile?: TileReader;
  rigPlane?: (l: Layer, sc: Scene, f: number) => number[];
  mask?: (
    pic: Picture,
    box: import('@/model/types').Box,
    group: Layer,
    sc: Scene,
    f: number
  ) => import('@/puppet/types').Coverage;
  sample?: (
    picture: Picture,
    point: Point,
    size: number,
    group: Layer,
    sc: Scene,
    f: number
  ) => { color: string; alpha: number };
  read: (l: Layer, key: string, f: number, sc: Scene) => number;
  space?: (l: Layer, group: Layer, f: number, sc: Scene) => MemberSpace | undefined;
  peak?: (l: Layer, f: number, sc: Scene) => number;
  band?: (l: Layer, f: number, sc: Scene, band: import('@/reel/types').Band) => number;
}
export const asRef = (v: Signals[string]) => (typeof v === 'object' && v.type === 'layer' ? v : undefined);
export const asSound = (v: Signals[string]) => (typeof v === 'object' && v.type === 'audio' ? v : undefined);
export const asPicture = (v: Signals[string]) =>
  typeof v === 'object' && v.type === 'image' ? v : undefined;
/** Per-node limit sink, set by evaluateGraph while a node evaluates so caps
 * surface as diagnostics instead of silent truncation (plan 2A). */
let partLimitListener: ((kind: 'image' | 'audio', requested: number) => void) | undefined;
const picture = (parts: PicturePart[]): Picture => {
  if (parts.length > 64) partLimitListener?.('image', parts.length);
  return { type: 'image', parts: parts.slice(0, 64) };
};
const audio = (parts: SoundPart[]): SoundBus => {
  if (parts.length > 64) partLimitListener?.('audio', parts.length);
  return { type: 'audio', parts: parts.slice(0, 64) };
};
const db = (n: number) => 10 ** (clamp(n, -90, 24) / 20);
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) || 0);
const hex = (channels: number[]) =>
  '#' +
  channels
    .map((v) =>
      Math.round(clamp(v, 0, 255))
        .toString(16)
        .padStart(2, '0')
    )
    .join('');
const defaultFrame = (id: string, f: number, sc: Scene) =>
  id === 'frame' ? f : id === 'time' ? f / sc.fps : undefined;

const audioKeys = new Set([
  'level',
  'pan',
  'source',
  'nodeMute',
  'nodeVisible',
  'nodeFadeIn',
  'nodeFadeOut',
  'nodeReverse',
  'nodeCycle',
  'nodeRate',
  'nodeOffset',
]);

/** Compile once per document revision, not once per socket. Order does not depend
 * on where cards are drawn. Only one wire can drive any given inlet. */
/** Stateful flow nodes (feedback, accumulate, hold, toggle, edge) advance one
 * frame at a time under the semantics documented on each node ("seeking
 * resets to Initial"): sequential playback accumulates, a non-consecutive
 * frame restarts from the initial value, and re-reading the current frame
 * returns the cached output without advancing (plan 1A). State is scoped by
 * project + scene + graph owner + node so independent graphs — including
 * duplicate-id copies — never share it; it clears wholesale on project
 * switch and at export start, so preview history cannot leak into a render
 * and exports always replay from clean state. */
const flowState = new Map<
  string,
  {
    f: number;
    pending: number;
    sum: number;
    held: number;
    state: boolean;
    prev: boolean;
    last?: Record<string, number>;
  }
>();
let flowProjectUid = '';
export const clearFlowState = () => flowState.clear();
const flowOn = (v: unknown) => v === true || (typeof v === 'number' && v !== 0) || v === 'true';

export function compileGraph(
  sc: Scene,
  group: GraphLayer,
  audioOnly = false,
  definitions: import('./types').NodeType[] = [],
  focus?: string,
  options?: { timing?: boolean }
) {
  const { nodes, links, literals, groupStrict, defaultAttrs } = expand(group.nodeGraph, definitions, !!focus);
  const list = members(sc, group.id);
  const byId = new Map(list.map((l) => [l.id, l]));
  const keys = new Map(list.map((l) => [l.id, new Set(channelsFor(l).map(([k]) => k))]));
  const everyNode = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, Map<string, Wire>>();
  for (const link of links) {
    // A parked paint cable must not invalidate As is (even if its source is
    // disconnected or muted). It stays in the document for switching back.
    const target = everyNode.get(link.to);
    if (target && !activePaintPort(target, link.input)) continue;
    let m = incoming.get(link.to);
    if (!m) incoming.set(link.to, (m = new Map()));
    m.set(link.input, link);
  }
  const order: GraphNode[] = [],
    seen = new Set<string>();
  function visit(node?: GraphNode) {
    if (!node || seen.has(node.id)) return;
    seen.add(node.id);
    for (const l of incoming.get(node.id)?.values() ?? []) {
      if (audioOnly && node.kind === 'file' && l.input !== 'audio') continue;
      visit(everyNode.get(l.from));
    }
    order.push(node);
  }
  // Monitor blocks and offline mixes can both skip unrelated
  // geometry, fluids and shaders; keep property automation and audio taps.
  if (focus) visit(everyNode.get(focus));
  else if (audioOnly) {
    const linked = sc.layers.some((l) => Object.values(l.props).some((t) => t.expr || t.link));
    for (const n of nodes) {
      if (n.kind === 'set' || n.kind === 'set3D' || n.kind === 'writeBone') {
        // Expressions and pick-whips may use any live visual property to
        // automate sound. Keep every driver in that case or for indirect refs.
        if (linked || !n.values.key || audioKeys.has(String(n.values.key))) visit(n);
      } else if (
        n.kind === 'audioOut' ||
        (n.kind === 'assetOutput' && incoming.get(n.id)?.has('audio')) ||
        (n.kind === 'file' && incoming.get(n.id)?.has('audio'))
      )
        visit(n);
    }
  } else nodes.forEach(visit);
  // Everything evaluateGraph used to rebuild on every frame (node lookup,
  // consumed-output set, per-node specs) is static for a compiled program:
  // programs are cached per project revision and reused across frames, so
  // precompute here and keep per-frame evaluation allocation-light.
  const byNode = new Map(order.map((n) => [n.id, n]));
  const consumed = new Set<string>();
  for (const node of order)
    for (const wire of incoming.get(node.id)?.values() ?? []) consumed.add(`${wire.from}:${wire.output}`);
  const specs = new Map(order.map((n) => [n.id, specFor(n)]));
  return { group, sc, order, byId, keys, incoming, literals, groupStrict, defaultAttrs, byNode, consumed, specs, timing: !!options?.timing };
}
export type Program = ReturnType<typeof compileGraph>;

/** Pure data flow: reads always sample the original curves, never a partially
 * evaluated scene. Side-effecting file operations are deliberately not here. */
export function evaluateGraph(program: Program, f: number, sampler: Sampler): GraphResult {
  const { sc, byId, keys, incoming, order, byNode, consumed } = program;
  const shapes = memberInputs(sc, program.group, sampler, f);
  const out: GraphResult = {
    cloth: new Map(),
    values: new Map(),
    inputs: new Map(),
    issues: new Map(),
    drivers: [],
    patches: new Map(),
    images: [],
    audio: [],
    replaceImage: new Set(),
    replaceAudio: new Set(),
  };
  if (program.timing) out.times = new Map();
  function replaceSpaceSources(parts: PicturePart[], seen = new Set<PicturePart>()) {
    for (const p of parts) {
      if (seen.has(p)) continue;
      seen.add(p);
      if (p.id) out.replaceImage.add(p.id);
      if (p.surf?.images)
        for (const image of Object.values(p.surf.images)) if (image) replaceSpaceSources(image.parts, seen);
      if (p.drawing)
        for (const source of Object.values(p.drawing.sources)) replaceSpaceSources(source.parts, seen);
      for (const e of p.space?.items ?? []) {
        if (e.layer) out.replaceImage.add(e.layer.id);
        if (e.texture) replaceSpaceSources(e.texture.parts, seen);
        if (e.finish?.maps)
          for (const image of Object.values(e.finish.maps)) if (image) replaceSpaceSources(image.parts, seen);
      }
    }
  }
  let voxelCount = 0;
  function busPeak(parts: SoundPart[], window: number) {
    let v = 0;
    for (const p of parts) {
      let peak = p.frequency ? 1 : 0;
      const l = p.id ? byId.get(p.id) : undefined;
      if (l && sampler.peak) {
        for (let i = 0; i < 12; i++)
          peak = Math.max(peak, sampler.peak(l, f + 1 - window + (window * i) / 12, sc));
      }
      v += peak * p.gain;
    }
    return v;
  }
  function patch(l: Layer, key: string, value: string | Point[]) {
    const current = out.patches.get(l.id) ?? {};
    current[key] = value;
    out.patches.set(l.id, current);
  }
  function compute(n: GraphNode): Signals {
    const config = n.values,
      spec = program.specs.get(n.id) ?? specFor(n),
      wires = incoming.get(n.id),
      assigned = program.literals?.get(n.id);
    const has = (key: string) => !!(wires?.has(key) || assigned?.has(key));
    const warn = (message: string) => {
      out.issues.set(n.id, message);
      return {};
    };
    if (!catalog[n.kind])
      return warn(`Unknown node kind \u201c${n.kind}\u201d \u2014 left disconnected; its settings are preserved`);

    const input: Signals = {};
    out.inputs.set(n.id, input);
    const cfgNum = (k: string, fallback = 0) => {
      const v = config[k];
      return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    };
    for (const p of spec.inputs) {
      const link = wires?.get(p.id);
      const literal = config[p.id] ?? p.initial;
      const keyed =
        !link && !assigned?.has(p.id) && n.keys?.[p.id]?.length
          ? keyValue(n.keys[p.id], f, Number.NaN)
          : undefined;
      let data = link
        ? out.values.get(link.from)?.[link.output]
        : (assigned?.get(p.id) ??
          (p.type === 'layer'
            ? n.component && literal
              ? { type: 'layer' as const, id: String(literal), channel: '' }
              : undefined
            : (keyed ?? literal ?? defaultFrame(p.id, f, sc))));
      // A field port with a default attribute reads that attribute from the
      // elements when unwired (same signal shape as a named-attribute node).
      // Inside a custom node the attribute may arrive via the outer slot.
      const suppliedAttr =
        p.type === 'field' ? program.defaultAttrs?.get(n.id + ':' + p.id) : undefined;
      const attrName = p.type === 'field' ? (p.defaultAttribute ?? suppliedAttr) : undefined;
      // Direct ports apply only unwired; a slot-supplied attribute also
      // applies when the slot itself was fed by its literal default (the
      // boundary wire then carries a plain number, not a real field).
      const useAttr =
        !!attrName &&
        keyed === undefined &&
        (!link || (!!suppliedAttr && !!program.literals?.get(link.from)?.has(link.output)));
      if (useAttr)
        data = fieldOf(attrName!, (sample) => sample.attributes?.get(attrName!) ?? 0);
      if (!link && data === undefined && (p.type === 'vec2' || p.type === 'vec3')) {
        const axes = p.axes ?? [0, 0, 0];
        data =
          p.type === 'vec2'
            ? {
                type: 'vec2' as const,
                x: cfgNum(p.id + 'X', axes[0] ?? 0),
                y: cfgNum(p.id + 'Y', axes[1] ?? 0),
              }
            : {
                type: 'vec3' as const,
                x: cfgNum(p.id + 'X', axes[0] ?? 0),
                y: cfgNum(p.id + 'Y', axes[1] ?? 0),
                z: cfgNum(p.id + 'Z', axes[2] ?? 0),
              };
      }
      if (typeof data === 'number' && p.range)
        data = p.range[2]
          ? Math.round(clamp(data, p.range[0], p.range[1]))
          : clamp(data, p.range[0], p.range[1]);
      if (data !== undefined) input[p.id] = data;
    }
    const linkRef = asRef(input.layer);
    let source = byId.get(has('layer') ? (linkRef?.id ?? '') : String(config.layer ?? ''));
    // A linked group (even nested) works through its contained leaves: the
    // node goes into the group and operates on what lives inside it.
    // Domain-bound nodes (geometry/image/text, or an explicit layer-group
    // slot) reject the operation when the group holds wrong-type layers or
    // none of the right kind; single-layer readers pick the first match.
    const groupNeeds: Record<string, [string, string[]]> = {
      getText: ['text', ['text']],
      setText: ['text', ['text']],
      setPath: ['shape or guide', ['shape', 'guide']],
      layerPath: ['drawing, vector or shape', ['drawing', 'vector', 'shape', 'image', 'text']],
    };
    const neutralTypes = ['null', 'guide', 'camera', 'light', 'environment', 'bone'];
    const domainOf = (): [string, string[]] | undefined => {
      const types = [...spec.inputs, ...spec.outputs].map((q) => q.type);
      if (types.includes('geometry')) return ['vector', ['drawing', 'vector', 'shape', 'text']];
      if (types.includes('image')) return ['pixel or asset', ['image', 'video', 'solid']];
      if (types.includes('text')) return ['text', ['text']];
      return undefined;
    };
    let groupLeaves: Layer[] | undefined;
    if (
      source?.type === 'group' &&
      !['ref', 'media', 'clipInput', 'constLayer', 'constImage', 'constObject'].includes(n.kind) &&
      !Object.hasOwn(physicsNodes, n.kind) &&
      !Object.hasOwn(fluidNodes, n.kind) &&
      !Object.hasOwn(volumeNodes, n.kind)
    ) {
      const leaves = leafLayers(sc, source);
      const need = groupNeeds[n.kind];
      const slotPort = spec.inputs.find((q) => q.slot === 'layerGroup');
      const singleKinds = [
        'set',
        'read',
        'get3D',
        'set3D',
        'writeBone',
        'readBone',
        'getColor',
        'setColor',
        'materialMaps',
        'libraryMap',
        'surfaceOut',
        'clipBands',
      ];
      const strict = !!need || !!slotPort || !!program.groupStrict?.has(n.id),
        union = n.kind === 'layerPath' || n.kind === 'collectLayers';
      if (!leaves.length && (strict || singleKinds.includes(n.kind)))
        return warn('Linked group is empty — add a layer to the group');
      if (strict) {
        const [label, types] = need ?? domainOf() ?? ['layer', leaves.map((l) => l.type)];
        const matching = leaves.filter((l) => types.includes(l.type)),
          wrong = leaves.filter((l) => !types.includes(l.type) && !neutralTypes.includes(l.type));
        if (!matching.length)
          return warn(
            `Linked group contains no ${label} layer` +
              (leaves.length ? ` (has ${[...new Set(leaves.map((l) => l.type))].join(', ')})` : '')
          );
        if (wrong.length && (union || slotPort))
          return warn(
            `Linked group contains ${[...new Set(wrong.map((l) => l.type))].join(', ')} layers — ` +
              `this node works with ${label} layers only; remove or regroup them`
          );
        if (union) groupLeaves = matching;
        else source = matching[0];
      } else if (singleKinds.includes(n.kind) && leaves.length) source = leaves[0];
      else if (
        leaves.length &&
        n.kind !== 'collectLayers' &&
        (spec.inputs.some((q) => q.type === 'layer') || spec.controls.some((c) => c.type === 'layer'))
      ) {
        // Generic layer-consuming node: work through the first contained
        // leaf of its domain instead of reading defaults off the group.
        const dom = domainOf();
        source = (dom && leaves.find((l) => dom[1].includes(l.type))) || leaves[0];
      }
    }
    let target = source ? String(config.key || linkRef?.channel || defaultChannel(source)) : '';
    const read = (k: string, at = f) => (source ? sampler.read(source, k, at, sc) : 0);
    const posVec = has('position') ? vecPoint(input.position) : undefined;
    const centreVec = has('centre') ? vecPoint(input.centre) : undefined;
    // Axis keys (x/y) take the Position vector; Geometry Properties reads its
    // placement through x/y from its Centre vector instead (its 'position'
    // id is a control). Centre-keyed scalars (cx/cy, Center X/Y, Light X/Y)
    // take Centre first, then Position, so a centre vector never moves a
    // node's separate pivot/origin pair.
    const axisVec = posVec ?? (n.kind === 'geometryProperties' ? centreVec : undefined);
    const centreKeyVec = centreVec ?? posVec;
    const endVec = has('end') ? vecPoint(input.end) : undefined;
    const posSig = has('position') ? input.position : undefined;
    const position3 =
      posSig && typeof posSig === 'object' && posSig.type === 'vec3' ? posSig : undefined;
    const tgtSig = has('target') ? input.target : undefined;
    const target3 =
      tgtSig && typeof tgtSig === 'object' && tgtSig.type === 'vec3' ? tgtSig : undefined;
    const x = (k: string, otherwise = 0) => {
      if (k === 'x' && axisVec) return bounded(axisVec.x);
      if (k === 'y' && axisVec) return bounded(axisVec.y);
      if (
        (k === 'cx' || k === 'centerX' || k === 'lightX') &&
        centreKeyVec
      )
        return bounded(centreKeyVec.x);
      if (
        (k === 'cy' || k === 'centerY' || k === 'lightY') &&
        centreKeyVec
      )
        return bounded(centreKeyVec.y);
      if (k === 'endX' && endVec) return bounded(endVec.x);
      if (k === 'endY' && endVec) return bounded(endVec.y);
      if (k === 'z' && position3) return bounded(position3.z);
      if (k === 'tx3' && target3) return bounded(target3.x);
      if (k === 'ty3' && target3) return bounded(target3.y);
      if (k === 'tz3' && target3) return bounded(target3.z);
      return bounded(num(input[k], otherwise));
    };
    const color = (k: string) => (/^#[\da-f]{6}$/i.test(String(input[k])) ? String(input[k]) : '#ffffff');
    const path = (k = 'geometry'): Geometry => {
      const g = input[k];
      return typeof g === 'object' && g.type === 'geometry' ? g : geometry();
    };
    const vec2Of = (k: string, fx?: string, fy?: string) => {
      const s = has(k) ? vecPoint(input[k]) : undefined;
      if (s) return s;
      if (fx && fy) return { x: x(fx), y: x(fy) };
      return { x: cfgNum(k + 'X'), y: cfgNum(k + 'Y') };
    };
    const vec3Of = (k: string) => {
      const s = input[k];
      if (typeof s === 'object' && s.type === 'vec3') return { x: s.x, y: s.y, z: s.z };
      if (typeof s === 'object' && s.type === 'vec2') return { x: s.x, y: s.y, z: 0 };
      return { x: cfgNum(k + 'X'), y: cfgNum(k + 'Y'), z: cfgNum(k + 'Z') };
    };
    const parts = (k = 'image') => asPicture(input[k])?.parts ?? [];
    const sounds = (k = 'audio') => asSound(input[k])?.parts ?? [];
    if (n.muted) {
      // Bypass: a muted node passes its main payload through untouched. Each
      // output prefers the same-named input, then an exact type match, then
      // the most desirable main type. With no similar input the output stays
      // empty and downstream nodes fall back to their defaults.
      const passed: Signals = {};
      spec.outputs.forEach((op, oi) => {
        if (input[op.id] !== undefined) {
          passed[op.id] = input[op.id];
          return;
        }
        const ranked = spec.inputs
          .map((p, i) => ({ p, i }))
          .filter(({ p }) => input[p.id] !== undefined && compatible(p.type, op.type))
          .sort(
            (a, b) =>
              Number(a.p.type !== op.type) - Number(b.p.type !== op.type) ||
              mainRank(a.p.type) - mainRank(b.p.type) ||
              a.i - b.i
          );
        const pick = ranked.find(({ p }) => p.type === op.type) ?? ranked[0];
        if (pick) passed[op.id] = input[pick.p.id];
        void oi;
      });
      return passed;
    }
    // Encapsule input halves pass their inputs through (and echo inN
    // values) when read directly; expanded copy sets rewire these anyway.
    if (n.kind === 'closureIn' || n.kind === 'repeatIn' || n.kind === 'forEachIn') {
      const values: Signals = {};
      for (const port of spec.outputs)
        if (input[port.id] !== undefined) values[port.id] = input[port.id];
      for (const p of spec.inputs) {
        const echo = /^in(\d+)$/.exec(p.id);
        if (echo && input[p.id] !== undefined) values['echo' + echo[1]] = input[p.id];
      }
      if (n.kind === 'forEachIn') {
        if (values.element === undefined && input.main !== undefined) values.element = input.main;
        if (values.index === undefined) values.index = 0;
      }
      return values;
    }
    // For Each Output (Geometry payload): re-run the enclosed copy set
    // once per point of the main geometry, feeding Element/Index through
    // the For Each Input node, then assemble the per-point Generated
    // geometry back into one output. Other payloads ran a single pass.
    if (n.kind === 'forEachOut') {
      const outSignal = wires?.get('$main');
      const generated = () =>
        outSignal ? out.values.get(outSignal.from)?.[outSignal.output] : undefined;
      const leftId = String(n.values.partner ?? '');
      const leftNode = leftId ? byNode.get(leftId) : undefined;
      const leftVals = leftId ? out.values.get(leftId) : undefined;
      const payload = String((leftNode?.values.payload as string) ?? n.values.payload ?? 'Geometry');
      const mainGeo = leftVals?.main as Geometry | undefined;
      if (
        payload === 'Geometry' &&
        mainGeo &&
        mainGeo.type === 'geometry' &&
        Array.isArray(mainGeo.paths) &&
        outSignal &&
        leftVals
      ) {
        const points: { p: [number, number]; z: number }[] = [];
        for (const path of mainGeo.paths)
          for (const pt of path.points ?? []) {
            const arr = pt as unknown as [number, number, number?];
            points.push({ p: [Number(arr[0]) || 0, Number(arr[1]) || 0], z: Number(arr[2]) || 0 });
          }
        const CAP = 4096;
        if (points.length > CAP)
          out.issues.set(
            n.id,
            `For Each: ${points.length} points requested, ${CAP} processed`
          );
        const copies = order.filter((o) => o.id.startsWith(leftId + '/'));
        const sel = out.inputs.get(leftId)?.selection ?? leftVals.selection;
        const prevElement = leftVals.element,
          prevIndex = leftVals.index;
        const paths: Geometry['paths'] = [];
        const total = Math.min(points.length, CAP);
        for (let i = 0; i < total; i++) {
          leftVals.element = { type: 'vec3', x: points[i]!.p[0], y: points[i]!.p[1], z: points[i]!.z };
          leftVals.index = i;
          for (const m of copies) out.values.set(m.id, compute(m));
          const selected = Array.isArray(sel)
            ? sel[i] !== false && sel[i] !== 0
            : sel === undefined
              ? true
              : !!sel;
          const gen = generated() as Geometry | undefined;
          if (selected && gen && gen.type === 'geometry' && Array.isArray(gen.paths))
            paths.push(...gen.paths);
          else paths.push({ points: [points[i]!.p], closed: false });
        }
        leftVals.element = prevElement;
        leftVals.index = prevIndex;
        return { main: { type: 'geometry', paths } };
      }
      const single = generated();
      return single !== undefined ? { main: single } : {};
    }
    if (n.kind === 'component' || n.kind === 'closureOut' || n.kind === 'closureEval' || n.kind === 'repeatOut') {
      // Compiled bodies (custom components, zone copies) report their
      // results through '$slot' wires into the host node.
      const values: Signals = {};
      for (const port of spec.outputs) {
        const w = wires?.get('$' + port.id);
        const data = w ? out.values.get(w.from)?.[w.output] : assigned?.get('$' + port.id);
        if (data !== undefined) values[port.id] = data;
      }
      if (n.kind === 'repeatOut' && values.index === undefined) {
        const count = Number(config.count);
        values.index = Math.max(0, (Number.isFinite(count) ? Math.round(count) : 3) - 1);
      }
      // Parameter echoes pass the zone's inputs through for any external
      // consumers; enclosed copies were rewired to the sources directly.
      if (n.kind === 'repeatOut')
        for (const p of spec.inputs)
          if (/^in\d+$/.test(p.id) && input[p.id] !== undefined) {
            const echo = 'echo' + p.id.slice(2);
            if (values[echo] === undefined) values[echo] = input[p.id];
          }
      const problem = [...out.issues].find(([k]) => k.startsWith(n.id + '/') || k.startsWith(n.id + '#'));
      if (problem) warn('Inside ' + spec.title + ': ' + problem[1]);
      return values;
    }
    if (n.kind === 'assetInput') {
      // One socket per asset property. A linked instance supplies live values
      // through the frame-local scene clone; the source scene itself uses
      // each property's default.
      const live = sc.assetValues;
      const values: Signals = {};
      for (const port of spec.outputs)
        values[port.id] = live?.[port.id] ?? n.values[port.id] ?? port.initial ?? 0;
      return values;
    }
    if (n.kind === 'assetOutput') {
      const values: Signals = {};
      const image = asPicture(input.image);
      if (image) {
        if (!consumed.has(`${n.id}:image`)) {
          replaceSpaceSources(image.parts);
          out.images.push(image);
        }
        values.image = image;
      }
      const bus = asSound(input.audio);
      if (bus) {
        if (!consumed.has(`${n.id}:audio`)) {
          for (const part of bus.parts) if (part.id) out.replaceAudio.add(part.id);
          out.audio.push(bus);
        }
        values.audio = bus;
      }
      const ref = asRef(input.layer);
      if (ref) values.layer = ref;
      return values;
    }
    if (n.kind === 'relay') return { out: input.in };
    const memberPort = spec.inputs.find((p) => p.type === 'layer');
    if (
      (memberPort && (!memberPort.optional || has('layer') || config.layer)) ||
      n.kind === 'ref' ||
      n.kind === 'media' ||
      n.kind === 'clipInput'
    ) {
      if (!source) return warn(config.layer ? 'Layer is no longer in this group' : 'Choose a member layer');
      if (['set', 'read', 'ref', 'get3D', 'set3D'].includes(n.kind) && !keys.get(source.id)?.has(target))
        return warn('Choose an available property');
    }
    if (
      wires &&
      Array.from(wires.keys()).some((k) => {
        if (input[k] !== undefined || n.kind === 'file') return false;
        const l = wires.get(k);
        // A bypassed (muted) predecessor with no similar payload leaves this
        // socket at its default instead of failing the whole chain.
        return l ? !byNode.get(l.from)?.muted : true;
      })
    )
      return warn('Upstream socket has no value');
    if (Object.hasOwn(shaderNodes, n.kind))
      return shaderFlow(n, input, x, color, source, program.group, sc, f, out, warn, sampler.tile);
    if (Object.hasOwn(fieldNodes, n.kind)) return fieldFlow(n, input, x, color, sc, warn);
    if (n.kind === 'clipInput') {
      if (!source) return warn('Choose a member clip');
      return {
        layer: { type: 'layer', id: source.id, channel: defaultChannel(source) },
        ...(source.type !== 'audio' ? { image: picture([{ id: source.id, dry: true }]) } : {}),
        ...(['audio', 'video', 'comp'].includes(source.type)
          ? { audio: audio([{ id: source.id, gain: 1, pan: 0, dry: true }]) }
          : {}),
      };
    }
    if (n.kind === 'clipBands') {
      if (!source) return warn('Choose an audio clip');
      const at = (band: import('@/reel/types').Band) => sampler.band?.(source, f, sc, band) ?? 0;
      return { full: at('Full'), bass: at('Bass'), mid: at('Mid'), treble: at('Treble') };
    }
    if (isProcessor(n.kind)) {
      const type = processors[n.kind].type;
      const target = n.clipFx && byId.get(n.clipFx.layer);
      const clip = target?.reel?.rack?.find((t) => t.id === n.clipFx?.unit && t.kind === n.kind);
      const unit = pass(n.id, n.kind, (k) => {
        if ((k === 'centerX' || k === 'lightX') && has('position')) {
          const v = vecPoint(input.position);
          if (v) return v.x;
        }
        if ((k === 'centerY' || k === 'lightY') && has('position')) {
          const v = vecPoint(input.position);
          if (v) return v.y;
        }
        if (!has(k) && clip && target) {
          const key = fxKey(clip, k);
          const t = target.props[key];
          if (t && (t.keys.length || t.expr || t.link)) return sampler.read(target, key, f, sc);
        }
        return input[k];
      });
      Object.assign(input, unit.values);
      const enabled = !(clip?.off || (clip && target?.bypass));
      if (type === 'audio')
        return sounds().length
          ? {
              audio: audio(
                sounds().map((p) => ({
                  ...p,
                  rack: enabled ? capOps([...(p.rack ?? []), unit]) : p.rack,
                }))
              ),
            }
          : warn('Connect audio or Clip input');
      return parts().length
        ? {
            image: picture(
              parts().map((p) => ({
                ...p,
                rack: enabled ? capOps([...(p.rack ?? []), unit]) : p.rack,
                operations: enabled
                  ? capOps([...(p.operations ?? []), { kind: 'processor' as const, pass: unit }])
                  : p.operations,
              }))
            ),
          }
        : warn('Connect an image or Clip input');
    }
    if (subcategoryFor(n.kind) === '2D Rig') {
      const mask = sampler.mask;
      try {
        return rigFlow(
          n,
          input,
          x,
          source,
          read,
          f,
          out,
          program.group.id,
          mask ? (pic, box) => mask(pic, box, program.group, sc, f) : undefined,
          source?.skeleton?.magnets?.some((m) => m.space === 'Scene' || m.plant)
            ? sampler.rigPlane?.(source, sc, f)
            : undefined
        );
      } catch (e) {
        return warn(e instanceof Error ? e.message : 'Check rig inputs');
      }
    }
    const drawing = drawingSpec(n.kind);
    if (drawing) {
      // The value displayed on the linked socket should be the same rounded
      // or clamped number that will be used by this tool.
      for (const param of drawing.inputs) {
        const v = input[param.id];
        if (param.range && typeof v === 'number') input[param.id] = drawNumber(param, v);
      }
      try {
        const sample = sampler.sample;
        return drawingNode(
          drawing,
          n,
          input,
          sc.w,
          sc.h,
          sample ? (picture, p, size) => sample(picture, p, size, program.group, sc, f) : undefined,
          has
        );
      } catch (error) {
        return warn(error instanceof Error ? error.message : 'Check the drawing inputs');
      }
    }
    if (n.kind === 'writeBone' || n.kind === 'readBone') {
      const asset = assets.get(source!.src),
        index = Math.round(x('bone'));
      if (!asset || index < 0 || index >= asset.bones.length)
        return warn('Choose an imported layer and valid bone index');
      const axis = ['Pitch X', 'Yaw Y', 'Roll Z', 'Local X', 'Local Y', 'Local Z'].indexOf(
        String(config.axis)
      );
      target = boneKey(index, ['rx', 'ry', 'rot', 'x', 'y', 'z'][Math.max(0, axis)]);
    } else if (
      (n.kind !== 'get3D' &&
        n.kind !== 'set3D' &&
        (spec.category === '3D Scene' || n.kind === 'constObject')) ||
      ((spec.category === 'Rig' || spec.category === 'Vector FX') && n.kind.endsWith('3D'))
    ) {
      const matrix =
        source &&
        (n.kind === 'card3D' || n.kind === 'member3D' || n.kind === 'constObject') &&
        (!source.space || source.space.role === 'Card') &&
        !source.space?.linked &&
        (source.parent ||
          source.path ||
          source.constraint ||
          source.props.motionX ||
          source.props.motionY ||
          source.props.motionAngle)
          ? sampler.space?.(source, program.group, f, sc)?.transform
          : undefined;
      const data = spaceFlow({ n, f, sc, input, read, x, color, warn, source, matrix });
      const img = asPicture(data.image);
      if (img && config.route !== 'Image only') {
        out.images.push(img);
        if (config.route === 'Replace sources') replaceSpaceSources(img.parts);
      }
      return data;
    }
    if (
      Object.hasOwn(physicsNodes, n.kind) ||
      Object.hasOwn(fluidNodes, n.kind) ||
      Object.hasOwn(volumeNodes, n.kind)
    ) {
      const member = memberPort?.optional && source ? shapes.shape(source) : undefined;
      const art =
        n.kind === 'cloth'
          ? (asPicture(input.image) ?? (member && source ? shapes.artwork(source) : undefined))
          : undefined;
      if (art && !art.parts.length) return warn('Choose visual artwork for Cloth');
      const artShape = art && (input.image ? shapes.imageShape(art, byId) : member);
      const artBox = artShape && contourBounds(artShape);
      const explicit = objectSignal(input.geometry, 'geometry');
      let shape = explicit ?? member ?? artShape;
      // A drawing consists of open brush strokes, not a filled garment.
      // When used as artwork without a separate contour, use the ink bounds.
      if (n.kind === 'cloth' && !explicit && shape?.paths.some((p) => !p.closed)) {
        const [l, t, w, h] = contourBounds(shape);
        const pad = Math.max(1, ...shape.paths.map((p) => (p.paint?.width ?? 2) / 2));
        shape = shapeOfBox([l - pad, t - pad, w + pad * 2, h + pad * 2]);
      }
      if (memberPort?.optional && shape && !usable(shape))
        return warn('Use a visual layer or a non-empty geometry');
      const barrierRef = asRef(input.collider);
      const layer = barrierRef && byId.get(barrierRef.id);
      const barrier = layer ? shapes.shape(layer) : objectSignal(input.collider, 'geometry');
      const bounds = config.collision === 'Boundary';
      if (barrier && !usable(barrier)) return warn('Connect a visual member or path as Collider');
      if (barrier && bounds && !closedContour(barrier)) return warn('A boundary needs a closed contour');
      const colliders = barrier
        ? [contourCollider(barrier, bounds)]
        : (objectSignal(input.collider, 'force')?.fields.filter((c) => c.kind === 'collider') ?? []);
      if (has('collider') && !colliders.length)
        return warn('Connect geometry, a Layer Ref or a Collider force');
      const ctx: DynamicsContext = {
        source: shape,
        colliders,
        artwork: art,
        artBox,
        onCloth: (mesh) => out.cloth.set(n.id, mesh),
        wired: has,
        n,
        x,
        input,
        color,
        read,
        warn,
        time: x('time', f / sc.fps),
        frame: x('frame', f),
        fps: sc.fps,
      };
      const values = Object.hasOwn(fluidNodes, n.kind)
        ? fluidNode(ctx)
        : Object.hasOwn(volumeNodes, n.kind)
          ? volumeNode(ctx)
          : physicsNode(ctx);
      const volume = objectSignal(values.volume, 'volume');
      if (volume && volume.grid !== objectSignal(input.volume, 'volume')?.grid) {
        if (voxelCount + volume.size ** 3 > 1600000)
          return warn('Too many voxels in this graph. Lower the grid size.');
        voxelCount += volume.size ** 3;
      }
      const rendered = asPicture(values.image);
      if (rendered && (n.kind === 'fluidOut' || n.kind === 'volumeOut') && config.route !== 'Image only')
        out.images.push(rendered);
      return values;
    }
    switch (n.kind) {
      case 'materialMaps': {
        if (!source) return warn('Choose the member artwork');
        const images: SurfacePass['images'] = {};
        for (const id of mapIDs) {
          const p = asPicture(input[id]);
          if (p) images[id] = p;
        }
        return {
          image: picture([
            { id: source.id, surf: { target: source.id, params: { mt_mix: x('amount') }, images } },
          ]),
        };
      }
      case 'materialStyle':
      case 'materialUV':
      case 'materialWarp':
      case 'materialReceive':
      case 'surfaceLamp': {
        const targets = parts().filter((p) => p.id);
        if (!targets.length) return warn('Connect a Vector Material or a member image');
        return {
          image: picture(
            targets.map((p) => {
              const pass: SurfacePass = { ...p.surf, target: p.id!, params: { ...p.surf?.params } },
                params = pass.params!;
              if (n.kind === 'materialWarp') Object.assign(params, { mt_warp: x('warp') });
              else if (n.kind === 'materialReceive') Object.assign(params, { mt_receive: x('response') });
              else if (n.kind === 'materialUV')
                Object.assign(params, {
                  mt_scale: x('scale'),
                  mt_turn: x('angle'),
                  mt_u: x('u'),
                  mt_v: x('v'),
                });
              else if (n.kind === 'surfaceLamp') {
                pass.light = { kind: config.lamp as LightType, color: color('color') };
                Object.assign(params, {
                  lt_power: x('power'),
                  lt_x: x('x'),
                  lt_y: x('y'),
                  lt_height: x('height'),
                  lt_angle: x('angle'),
                  lt_radius: x('radius'),
                  lt_falloff: x('decay'),
                });
              } else {
                pass.flags = {
                  ...pass.flags,
                  style: config.look as Style,
                  edge: x('rim'),
                  shadow: color('shadow'),
                  rimColor: color('rimColor'),
                  emboss: x('bump'),
                  spec: x('shine'),
                  bands: Math.max(2, Math.min(10, Math.round(x('bands')))),
                };
                Object.assign(params, {
                  mt_normal: x('normal'),
                  mt_rough: x('rough'),
                  mt_metal: x('metal'),
                  mt_glow: x('glow'),
                });
              }
              return { ...p, surf: pass };
            })
          ),
        };
      }
      case 'materialMask': {
        const targets = parts().filter((p) => p.id);
        if (!targets.length) return warn('Connect a Vector Material or a member image');
        const mask = asPicture(input.mask);
        if (!mask) return warn('Connect a Mask image');
        const amount = clamp(x('amount'), 0, 100);
        return {
          image: picture(
            targets.map((p) => {
              const pass: SurfacePass = { ...p.surf, target: p.id!, params: { ...p.surf?.params } };
              pass.images = { ...pass.images, alpha: mask };
              pass.params!.mt_mix = amount;
              return { ...p, surf: pass };
            })
          ),
        };
      }
      case 'materialBlend': {
        const targets = parts().filter((p) => p.id);
        if (!targets.length) return warn('Connect a Vector Material or a member image');
        const over = asPicture(input.over)?.parts ?? [];
        const amount = clamp(x('amount'), 0, 100);
        return {
          image: picture(
            targets.map((p) => {
              const extra = over.find((q) => q.id === p.id)?.surf;
              const pass: SurfacePass = {
                ...(extra ?? p.surf),
                target: p.id!,
                params: { ...p.surf?.params, ...extra?.params },
                images: { ...p.surf?.images, ...extra?.images },
              };
              pass.params!.mt_mix = amount;
              return { ...p, surf: pass };
            })
          ),
        };
      }
      case 'ref':
      case 'media':
      case 'constLayer': {
        const layer: Reference = { type: 'layer', id: source!.id, channel: target };
        const refs =
          source!.type === 'group' ? members(sc, source!.id).filter((l) => l.type !== 'group') : [source!];
        const pictures = refs.filter((l) => !['audio', 'camera', 'null', 'bone'].includes(l.type)).reverse();
        const buses = refs.filter((l) => ['audio', 'video', 'comp'].includes(l.type));
        return {
          layer,
          value: read(target),
          image: picture(pictures.map((l) => ({ id: l.id }))),
          audio: audio(buses.map((l) => ({ id: l.id, gain: 1, pan: 0 }))),
        };
      }
      case 'constImage': {
        if (!source) return warn('Choose a member layer');
        const refs =
          source.type === 'group' ? members(sc, source.id).filter((l) => l.type !== 'group') : [source];
        const pictures = refs.filter((l) => !['audio', 'camera', 'null', 'bone'].includes(l.type)).reverse();
        return {
          image: picture(pictures.map((l) => ({ id: l.id }))),
          layer: { type: 'layer', id: source.id, channel: '' },
        };
      }
      case 'info': {
        const l = source!;
        return {
          in: l.in,
          out: l.out,
          duration: l.out - l.in,
          frame: read('source'),
          active: Number(isIn(l, f)),
          index: sc.layers.indexOf(l) + 1,
        };
      }
      case 'get3D':
      case 'readBone':
      case 'read':
        return { value: read(target, f + x('delay')) };
      case 'set3D':
      case 'writeBone':
      case 'set': {
        const base = read(target),
          l = source!;
        if (n.kind === 'set' && !has('value')) {
          warn('Connect Value to drive this channel');
          return { value: base };
        }
        const v = x('value'),
          mode = config.mode;
        const applied =
          mode === 'Add'
            ? base + v
            : mode === 'Multiply'
              ? base * v
              : mode === 'Minimum'
                ? Math.min(base, v)
                : mode === 'Maximum'
                  ? Math.max(base, v)
                  : v;
        const value = limitProperty(l, target, mix(base, applied, clamp(x('influence') * 0.01, 0, 1)));
        if (isBaked(l.props[target], f)) warn('Timeline keys take priority in this baked range');
        out.drivers.push({ owner: program.group.id, layer: l.id, key: target, value, node: n.id });
        return { value };
      }
      case 'getText':
        return source!.type === 'text' ? { text: source!.text ?? '' } : warn('Choose a text layer');
      case 'getColor': {
        if (config.target === 'fill') return { color: source!.fill ?? '#ff784a' };
        if (config.target === 'strokeColor') return { color: source!.strokeColor ?? '#100e20' };
        const effect = source!.fx.find((fx) => fx.id === config.target);
        if (!effect) return warn('Choose an available color source');
        return {
          color:
            effect.color ??
            (effect.type === 'glow' ? '#ffb975' : effect.type === 'shadow' ? '#090717' : '#fa7952'),
        };
      }
      case 'setText': {
        if (source!.type !== 'text') return warn('Select a text layer');
        if (typeof input.text !== 'string') return warn('Connect a text value');
        patch(source!, 'text', input.text);
        return {};
      }
      case 'setColor': {
        if (!has('color')) return warn('Connect a color');
        const target = String(config.target || 'fill');
        if (!['fill', 'strokeColor'].includes(target) && !source!.fx.some((fx) => fx.id === target))
          return warn('Choose an available color target');
        patch(
          source!,
          target === 'fill' || target === 'strokeColor' ? target : `fx:${target}`,
          color('color')
        );
        return {};
      }
      case 'setPath': {
        const first = path().paths[0];
        if (!first) return warn('Connect a path');
        if (config.mode === 'Shape outline') {
          if (!['shape', 'guide'].includes(source!.type)) return warn('Select a shape layer');
          patch(
            source!,
            'points',
            first.points.map(([u, v]) => [u / (read('width') || 1), v / (read('height') || 1)] as Point)
          );
          patch(source!, 'shape', 'Path');
        } else {
          if (isBaked(source!.props.motionX, f)) warn('Baked motion offsets have priority at this frame');
          patch(source!, 'path', first.closed ? [...first.points, first.points[0]] : first.points);
          out.drivers.push({
            owner: program.group.id,
            layer: source!.id,
            key: 'path',
            motion: true,
            value: x('progress'),
            node: n.id,
          });
        }
        return {};
      }
      case 'color':
      case 'constColor':
        return { color: String(config.color) };
      case 'combine':
        return { color: hex([x('r'), x('g'), x('b')]) };
      case 'split': {
        const [r, g, b] = rgb(color('color'));
        return { color: color('color'), r, g, b };
      }
      case 'bundleIn':
        return {
          bundle: {
            type: 'bundle',
            values: spec.inputs.map((p) => input[p.id] ?? 0),
          } as import('./types').BundleSignal,
        };
      case 'bundleOut': {
        const b = input.bundle;
        const vals =
          b && typeof b === 'object' && (b as { type?: string }).type === 'bundle'
            ? (b as import('./types').BundleSignal).values
            : undefined;
        const values: Signals = {};
        spec.outputs.forEach((p, i) => {
          const v = vals ? vals[i] : i === 0 ? b : undefined;
          if (v !== undefined) values[p.id] = v;
        });
        return values;
      }
      case 'mixColor': {
        const b = rgb(color('b'));
        return { color: hex(rgb(color('a')).map((v, i) => mix(v, b[i], clamp(x('factor'), 0, 1)))) };
      }
      case 'ellipse':
        return { geometry: radial('ellipse', x('rx'), x('ry'), x('segments')) };
      case 'polygon':
        return { geometry: radial('polygon', x('radius'), x('inner'), x('sides'), x('rotation')) };
      case 'spiral':
        return { geometry: radial('spiral', x('radius'), x('turns'), x('segments'), x('rotation')) };
      case 'rectangle':
        return { geometry: rectangle(x('width'), x('height')) };
      case 'line':
        return {
          geometry: line(
            [
              [x('x'), x('y')],
              [x('endX'), x('endY')],
            ],
            false
          ),
        };
      case 'layerPath': {
        const src = String(config.source);
        const g = groupLeaves?.length
          ? geometry(
              groupLeaves.flatMap((l) => fromLayer(l, src, f, (k) => sampler.read(l, k, f, sc)).paths)
            )
          : fromLayer(source!, src, f, read);
        return { geometry: g, points: { type: 'points' as const, strokes: g.paths.map((p) => p.points) } };
      }
      case 'array':
      case 'transform': {
        const pv = n.kind === 'array' ? vec2Of('step', 'x', 'y') : vec2Of('position', 'x', 'y');
        return {
          geometry: transformGeometry(
            path(),
            pv.x,
            pv.y,
            x('rotation'),
            x('scale'),
            n.kind === 'array' ? x('count') : undefined
          ),
        };
      }
      case 'join':
        return {
          geometry: geometry(
            spec.inputs.filter((p) => p.type === 'geometry').flatMap((p) => path(p.id).paths)
          ),
        };
      case 'sample': {
        const s = samplePath(path(), x('factor'));
        return { ...s, position: { type: 'vec2' as const, x: s.x, y: s.y } };
      }
      case 'geometryProperties':
      case 'paint':
      case 'geometryOut': {
        const src = objectSignal(input.geometry, 'geometry');
        if (!src) return warn('Connect geometry');
        const shape = n.kind === 'geometryProperties' ? editGeometry(src, n, x) : src;
        const painted = applyPaint(shape, n, x, color);
        if (n.kind === 'geometryProperties') return { geometry: painted };
        const image = picture([{ geometry: painted }]);
        if (n.kind === 'paint') return { image, geometry: painted };
        out.images.push(image);
        return {};
      }
      case 'layerEffect': {
        const type = classicEffectType(String(config.effect));
        if (!type) return warn('Choose an available layer effect');
        const [, , min, max] = FX[type];
        const details = Object.fromEntries(
          [
            'direction',
            'softness',
            'frequency',
            'period',
            'phase',
            'radius',
            'centerX',
            'centerY',
            'axisY',
          ].map((key) => [key, x(key)])
        );
        const effect = { id: n.id, type, color: color('color'), vertical: config.mirrorAxis === 'Vertical' };
        const op = {
          kind: 'layerEffect' as const,
          effect,
          amount: clamp(x('amount'), min, max),
          mix: clamp(x('mix') / 100, 0, 1),
          details,
        };
        return parts().length
          ? {
              image: picture(
                parts().map((p) => ({ ...p, operations: capOps([...(p.operations ?? []), op]) }))
              ),
            }
          : warn('Connect an image');
      }
      case 'filter':
        return {
          image: picture(
            parts().map((p) => ({
              ...p,
              filters: [...(p.filters || []), { name: String(config.filter), amount: x('amount') }].slice(
                -12
              ),
              operations: capOps([
                ...(p.operations ?? []),
                { kind: 'filter' as const, name: String(config.filter), amount: x('amount') },
              ]),
            }))
          ),
        };
      case 'composite': {
        const t = clamp(x('factor'), 0, 1),
          images = spec.inputs.filter((p) => p.type === 'image');
        return {
          image: picture([
            ...parts(images[0]?.id ?? 'a'),
            ...images
              .slice(1)
              .flatMap((p) =>
                parts(p.id).map((q) => ({ ...q, blend: String(config.blend), opacity: (q.opacity ?? 1) * t }))
              ),
          ]),
        };
      }
      case 'moveImage':
        return {
          image: picture(
            parts().map((p) => ({
              ...p,
              x: (p.x ?? 0) + x('x'),
              y: (p.y ?? 0) + x('y'),
              scale: (p.scale ?? 1) * x('scale'),
              rotation: (p.rotation ?? 0) + x('rotation'),
              opacity: ((p.opacity ?? 1) * x('opacity')) / 100,
            }))
          ),
        };
      case 'imageSwitch': {
        const useB = !!x('condition');
        return {
          image: picture([
            ...parts(useB ? 'b' : 'a'),
            ...parts(useB ? 'a' : 'b').map((p) => ({ ...p, opacity: 0 })),
          ]),
        };
      }
      case 'imageOut': {
        if (!parts().length) return warn('Connect an image or video');
        if (config.route === 'Replace sources') replaceSpaceSources(parts());
        out.images.push(
          picture(
            parts().map((p) => ({
              ...p,
              opacity: ((p.opacity ?? 1) * x('opacity')) / 100,
              blend: config.blend === 'Normal' ? p.blend : String(config.blend),
            }))
          )
        );
        return {};
      }
      case 'tone':
        return {
          audio: audio([
            {
              frequency: clamp(x('frequency'), 0, 16000),
              wave: String(config.wave),
              gain: db(x('gain')),
              pan: x('pan'),
            },
          ]),
        };
      case 'volume':
      case 'audioOut': {
        const bus = audio(
          sounds().map((p) => ({ ...p, gain: clamp(p.gain * db(x('gain')), 0, 100), pan: p.pan + x('pan') }))
        );
        if (n.kind === 'volume') return { audio: bus };
        if (!bus.parts.length) return warn('Connect an audio bus');
        if (config.route === 'Replace sources')
          for (const p of bus.parts) if (p.id) out.replaceAudio.add(p.id);
        out.audio.push(bus);
        return {};
      }
      case 'mixer': {
        const t = clamp(x('factor'), 0, 1),
          sum = config.mode === 'Sum',
          buses = spec.inputs.filter((p) => p.type === 'audio');
        // Crossfade sweeps a triangular weight across the inputs, so two
        // inputs keep the classic (1 - t, t) behaviour.
        const weight = (i: number) =>
          sum || buses.length < 2 ? 1 : Math.max(0, 1 - Math.abs(t * (buses.length - 1) - i));
        return {
          audio: audio(
            buses.flatMap((p, i) => sounds(p.id).map((q) => ({ ...q, gain: q.gain * weight(i) })))
          ),
        };
      }
      case 'envelope': {
        const v = unit(busPeak(sounds(), clamp(x('window'), 0.05, 60)) * db(x('gain')));
        return { value: v, db: 20 * Math.log10(v || 1e-5) };
      }
      case 'decibel':
        return {
          value:
            config.direction === 'dB to gain'
              ? 10 ** (clamp(x('value'), -120, 60) / 20)
              : 20 * Math.log10(Math.max(1e-6, x('value'))),
        };
      case 'fader':
      case 'fadeAudio':
      case 'duck': {
        let gain = clamp(x('level') * 0.01, 0, 4),
          cut = 0;
        if (n.kind === 'fadeAudio') {
          const t = x('time'),
            a = x('start'),
            b = x('end');
          gain =
            t < a || t >= b
              ? 0
              : unit(
                  Math.min(
                    x('attack') > 0 ? (t - a) / x('attack') : 1,
                    x('release') > 0 ? (b - t) / x('release') : 1
                  )
                );
          if (config.curve === 'Smooth') gain = smooth(gain);
          if (config.curve === 'Equal power') gain = Math.sin(gain * Math.PI * 0.5);
        } else if (n.kind === 'duck') {
          if (!sounds('key').length) return warn('Connect a sidechain bus');
          const peak = busPeak(sounds('key'), clamp(x('window'), 0.05, 60));
          const over = 20 * Math.log10(Math.max(1e-6, peak)) - x('threshold');
          cut = peak ? clamp(over * (1 - 1 / clamp(x('ratio'), 1, 100)), 0, clamp(x('max'), 0, 90)) : 0;
          gain = db(-cut);
        }
        const bus = audio(sounds().map((p) => ({ ...p, gain: clamp(p.gain * gain, 0, 100) })));
        return n.kind === 'duck' ? { audio: bus, db: cut } : { audio: bus, gain };
      }
      case 'vecMath': {
        const A = vec2Of('a'),
          B = vec2Of('b'),
          s = x('scale'),
          op = String(config.op);
        let rx = A.x,
          ry = A.y;
        if (op === 'Add') {
          rx = A.x + B.x;
          ry = A.y + B.y;
        } else if (op === 'Subtract') {
          rx = A.x - B.x;
          ry = A.y - B.y;
        } else if (op === 'Scale A') {
          rx = A.x * s;
          ry = A.y * s;
        } else if (op === 'Dot') {
          rx = A.x * B.x + A.y * B.y;
          ry = 0;
        } else if (op === 'Cross') {
          rx = A.x * B.y - A.y * B.x;
          ry = 0;
        } else if (op === 'Length') {
          rx = Math.hypot(A.x, A.y);
          ry = 0;
        } else if (op === 'Angle') {
          rx = 0;
          ry = (Math.atan2(A.y, A.x) * 180) / Math.PI;
        } else if (op === 'Normalize') {
          const l = Math.hypot(A.x, A.y) || 1;
          rx = A.x / l;
          ry = A.y / l;
        } else if (op === 'Rotate A by B') {
          const a = (B.x * Math.PI) / 180,
            co = Math.cos(a),
            si = Math.sin(a);
          rx = A.x * co - A.y * si;
          ry = A.x * si + A.y * co;
        } else {
          const tt = clamp(s, 0, 1);
          rx = mix(A.x, B.x, tt);
          ry = mix(A.y, B.y, tt);
        }
        return {
          result: { type: 'vec2' as const, x: rx, y: ry },
          length: Math.hypot(rx, ry),
          angle: (Math.atan2(ry, rx) * 180) / Math.PI,
        };
      }
      case 'vec3Math': {
        const A = vec3Of('a'),
          B = vec3Of('b'),
          s = x('scale'),
          op = String(config.op);
        let rx = A.x,
          ry = A.y,
          rz = A.z;
        if (op === 'Add') {
          rx = A.x + B.x;
          ry = A.y + B.y;
          rz = A.z + B.z;
        } else if (op === 'Subtract') {
          rx = A.x - B.x;
          ry = A.y - B.y;
          rz = A.z - B.z;
        } else if (op === 'Scale A') {
          rx = A.x * s;
          ry = A.y * s;
          rz = A.z * s;
        } else if (op === 'Dot') {
          rx = A.x * B.x + A.y * B.y + A.z * B.z;
          ry = 0;
          rz = 0;
        } else if (op === 'Cross') {
          rx = A.y * B.z - A.z * B.y;
          ry = A.z * B.x - A.x * B.z;
          rz = A.x * B.y - A.y * B.x;
        } else if (op === 'Length') {
          rx = Math.hypot(A.x, A.y, A.z);
          ry = 0;
          rz = 0;
        } else if (op === 'Normalize') {
          const l = Math.hypot(A.x, A.y, A.z) || 1;
          rx = A.x / l;
          ry = A.y / l;
          rz = A.z / l;
        }
        return {
          result: { type: 'vec3' as const, x: rx, y: ry, z: rz },
          length: Math.hypot(rx, ry, rz),
          dot: A.x * B.x + A.y * B.y + A.z * B.z,
        };
      }
      case 'vec2Split': {
        const v = vec2Of('value');
        return {
          x: v.x,
          y: v.y,
          length: Math.hypot(v.x, v.y),
          angle: (Math.atan2(v.y, v.x) * 180) / Math.PI,
        };
      }
      case 'vec2Combine':
        return { result: { type: 'vec2' as const, x: x('x'), y: x('y') } };
      case 'vec3Split': {
        const v = vec3Of('value');
        return { x: v.x, y: v.y, z: v.z, length: Math.hypot(v.x, v.y, v.z) };
      }
      case 'vec3Combine':
        return { result: { type: 'vec3' as const, x: x('x'), y: x('y'), z: x('z') } };
      case 'colorGray': {
        const [r, g, b] = rgb(color('color'));
        const gray = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
        return { gray, mono: hex([gray, gray, gray]), peak: Math.max(r, g, b) };
      }
      case 'grayColor': {
        const v = clamp(x('value'), 0, 255),
          tint = rgb(color('tint'));
        return { color: hex(tint.map((q) => (q * v) / 255)) };
      }
      case 'hsvSplit': {
        const [r, g, b] = rgb(color('color')).map((q) => q / 255);
        const hi = Math.max(r, g, b),
          lo = Math.min(r, g, b),
          d = hi - lo;
        let h = 0;
        if (d) h = hi === r ? ((g - b) / d) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
        return { h: (((h * 60) % 360) + 360) % 360, s: hi ? d / hi : 0, v: hi };
      }
      case 'hsvCombine': {
        const h = (((x('h') % 360) + 360) % 360) / 60,
          s = clamp(x('s'), 0, 1),
          v = clamp(x('v'), 0, 1),
          c = v * s,
          xx = c * (1 - Math.abs((h % 2) - 1)),
          m = v - c;
        const seg: [number, number, number][] = [
          [c, xx, 0],
          [xx, c, 0],
          [0, c, xx],
          [0, xx, c],
          [xx, 0, c],
          [c, 0, xx],
        ];
        const [r, g, b] = seg[Math.min(5, Math.floor(h))] ?? seg[0];
        return { color: hex([(r + m) * 255, (g + m) * 255, (b + m) * 255]) };
      }
      case 'gradientColor': {
        const b = rgb(color('b'));
        return { color: hex(rgb(color('a')).map((q, i) => mix(q, b[i], clamp(x('value'), 0, 1)))) };
      }
      case 'textNumber': {
        let txt = typeof input.text === 'string' ? input.text : String(config.text ?? '');
        if (config.mode === 'Percent strips %') txt = txt.replace(/%\s*$/, '');
        if (config.mode === 'Frames strips f') txt = txt.replace(/f\s*$/i, '');
        const parsed = parseFloat(txt.replace(',', '.'));
        return Number.isFinite(parsed) ? { value: parsed, valid: 1 } : { value: x('fallback'), valid: 0 };
      }
      case 'textJoin': {
        const texts = spec.inputs.filter((p) => p.type === 'text');
        // The first two ports always take part (the original pair); added
        // inputs join only when wired, so empty slots add no separators.
        const parts = texts
          .filter((p, i) => i < 2 || Object.hasOwn(input, p.id))
          .map((p) => {
            const v = input[p.id];
            if (typeof v === 'string') return v;
            const pts = pointsOf(v);
            if (pts.length) return formatStrokes(pts);
            const rows = tableOf(v);
            return rows.length ? formatRows(rows) : String(config[p.id] ?? '');
          });
        return { text: parts.join(String(config.separator ?? '')) };
      }
      case 'listText': {
        const raw = typeof input.list === 'string' ? input.list : '';
        const items = raw ? raw.split('\n') : [];
        return { text: items.join(String(config.separator ?? ', ')), count: items.length };
      }
      case 'textList': {
        const raw = typeof input.text === 'string' ? input.text : '';
        const sep = String(config.separator ?? ',');
        const items = raw
          ? raw
              .split(sep)
              .map((q) => q.trim())
              .filter((q) => q.length > 0)
          : [];
        return { list: items.join('\n'), count: items.length };
      }
      case 'collectLayers': {
        if (!source) return warn('Choose a member layer or group');
        const leaves = source.type === 'group' ? leafLayers(sc, source) : [source];
        return { collection: leaves.map((l) => l.id).join(','), count: leaves.length };
      }
      case 'firstLayer': {
        const raw = typeof input.collection === 'string' ? input.collection : String(config.collection ?? '');
        const ids = raw.split(',').filter(Boolean),
          id = ids[clamp(Math.round(x('index')), 0, Math.max(0, ids.length - 1))];
        if (!id || !byId.get(id)) return warn('Collection has no usable layer');
        return { layer: { type: 'layer' as const, id, channel: '' } };
      }
      case 'enumText': {
        const options = spec.inputs.find((p) => p.id === 'value')?.options ?? [];
        const txt = typeof input.value === 'string' ? input.value : String(config.value ?? options[0] ?? '');
        return { index: Math.max(0, options.indexOf(txt)), text: txt };
      }
      case 'twist':
        return { geometry: twistGeometry(path(), x('angle'), x('x'), x('y'), x('radius')) };
      case 'bend':
        return { geometry: bendGeometry(path(), x('angle'), x('x'), x('y')) };
      case 'taper':
        return { geometry: taperGeometry(path(), x('from') / 100, x('to') / 100) };
      case 'waveFx':
        return { geometry: waveGeometry(path(), x('amplitude'), x('wavelength'), x('angle'), x('phase')) };
      case 'noiseDisplace':
        return { geometry: noiseDisplace(path(), x('amount'), x('scale'), x('seed')) };
      case 'jitter': {
        const seed = config.mode === 'Frame-seeded' ? x('seed') + f : x('seed');
        return { geometry: jitterGeometry(path(), x('amount'), seed) };
      }
      case 'mirror':
        return {
          geometry: mirrorGeometry(
            path(),
            config.axis === 'Y' ? 'Y' : 'X',
            x('offset'),
            config.mode === 'Mirror + original'
          ),
        };
      case 'scalePaths':
        return { geometry: scalePaths(path(), x('scale'), x('x'), x('y')) };
      case 'smoothPath':
        return { geometry: smoothGeometry(path(), x('passes')) };
      case 'simplifyPath':
        return { geometry: simplifyGeometry(path(), x('tolerance')) };
      case 'resamplePath':
        return { geometry: resampleGeometry(path(), x('count')) };
      case 'slicePathFx':
        return { geometry: sliceGeometry(path(), x('start') / 100, x('end') / 100) };
      case 'reversePath':
        return { geometry: reverseGeometry(path()) };
      case 'outlineScale': {
        const src = path(),
          amount = x('amount');
        return {
          geometry: geometry(
            src.paths.map((p) => {
              const c = centroid(p.points),
                r =
                  p.points.reduce((s, q) => s + Math.hypot(q[0] - c[0], q[1] - c[1]), 0) /
                  Math.max(1, p.points.length);
              const k = r > 0 ? (r + amount) / r : 1;
              return {
                ...p,
                points: p.points.map(([px, py]): Point => [c[0] + (px - c[0]) * k, c[1] + (py - c[1]) * k]),
              };
            })
          ),
        };
      }
      case 'arrayPolar':
        return { geometry: arrayPolar(path(), x('count'), x('span'), x('radius'), x('x'), x('y')) };
      case 'arrayGrid':
        return { geometry: arrayGrid(path(), x('cols'), x('rows'), x('stepX'), x('stepY')) };
      case 'arrayPath':
        return { geometry: arrayOnPath(path(), path('along'), x('count'), config.align !== 'Keep rotation') };
      case 'instancesOnPoints':
        return {
          geometry: instancesOnPoints(path(), path('points'), x('every'), config.align !== 'Keep rotation'),
        };
      case 'instancesOnFaces':
        return {
          geometry: instancesOnFaces(path(), path('faces'), x('every'), config.align !== 'Keep rotation'),
        };
      case 'geometryToMesh': {
        const mesh = triangulate(path());
        return {
          mesh,
          triangles: mesh.paths.filter((p) => p.points.length === 3).length,
        };
      }
      case 'pointsOfGeometry': {
        const spots = spacedPoints(path());
        const which = String(config.which),
          spot =
            which === 'Last point'
              ? spots.at(-1)
              : which === 'Middle point'
                ? spots[Math.floor(spots.length / 2)]
                : spots[0];
        return {
          count: spots.length,
          x: spot?.at[0] ?? 0,
          y: spot?.at[1] ?? 0,
          angle: spot ? (spot.angle * 180) / Math.PI : 0,
          position: { type: 'vec2' as const, x: spot?.at[0] ?? 0, y: spot?.at[1] ?? 0 },
          points: { type: 'points' as const, strokes: path().paths.map((p) => p.points) },
        };
      }
      case 'rotatePaths':
        return { geometry: rotatePaths(path(), x('angle'), x('x'), x('y')) };
      case 'shearPaths':
        return { geometry: shearPaths(path(), x('angle'), config.axis === 'Y' ? 'Y' : 'X') };
      case 'flipPaths':
        return { geometry: flipPaths(path(), config.axis === 'Y' ? 'Y' : 'X', x('offset')) };
      case 'offsetPaths':
        return { geometry: offsetPaths(path(), x('amount')) };
      case 'roundCorners':
        return { geometry: roundCorners(path(), x('radius'), x('segments')) };
      case 'chamferCorners':
        return { geometry: chamferGeometry(path(), x('distance')) };
      case 'explodePaths':
        return { geometry: explodeGeometry(path(), x('amount')) };
      case 'sortPaths': {
        const by = String(config.by);
        return {
          geometry: sortGeometry(
            path(),
            by === 'Centre Y' ? 'cy' : by === 'Area' ? 'area' : by === 'Length' ? 'length' : 'cx',
            config.order === 'Descending'
          ),
        };
      }
      case 'weldPoints':
        return { geometry: weldGeometry(path(), x('tolerance')) };
      case 'splitCorners':
        return { geometry: splitCornersGeometry(path(), x('turn')) };
      case 'pointsToPath':
        return { geometry: pointsToPath(path()) };
      case 'softenPaths':
        return { geometry: softenGeometry(path(), x('amount'), x('tension') / 100, x('corners') / 100) };
      case 'dropShadow':
        return { geometry: dropShadowGeometry(path(), x('x'), x('y'), x('blur'), x('opacity'), color('color'), x('spread')) };
      case 'glassFx':
        return {
          geometry: glassGeometry(path(), x('size'), x('offset'), x('angle'), x('strength'), x('softness'), color('tint'), x('face'), x('rim')),
        };
      case 'glowPaths':
        return { geometry: glowGeometry(path(), x('spread'), x('strength'), color('color'), x('mix'), x('soften')) };
      case 'contourPaths':
        return { geometry: contourGeometry(path(), x('count'), x('spacing'), x('fade')) };
      case 'snapGrid':
        return { geometry: pixelateGeometry(path(), x('grid')) };
      case 'gradientScale':
        return { geometry: gradientScaleGeometry(path(), x('angle'), x('from'), x('to'), x('x'), x('y')) };
      case 'variableStroke':
        return { geometry: variableStrokeGeometry(path(), x('from'), x('to'), x('segments')) };
      case 'echoPaths':
        return { geometry: echoGeometry(path(), x('copies'), x('x'), x('y'), x('fade'), x('size'), x('blur')) };
      case 'bevelFx':
        return { geometry: bevelGeometry(path(), x('depth'), x('strength'), x('angle')) };
      case 'gradientTrail':
        return {
          geometry: gradientTrailGeometry(path(), x('copies'), x('x'), x('y'), color('from'), color('to'), x('fade'), x('blur')),
        };
      case 'motionBlur':
        return { geometry: motionBlurGeometry(path(), x('angle'), x('distance'), x('copies'), x('blur'), x('fade')) };
      case 'zoomBurst':
        return { geometry: zoomBurstGeometry(path(), x('copies'), x('growth'), x('fade'), x('x'), x('y'), x('blur')) };
      case 'strokeToFill':
        return { geometry: strokeToFillGeometry(path(), x('width')) };
      case 'bulge':
        return { geometry: bulgeGeometry(path(), x('amount'), x('radius'), x('x'), x('y')) };
      case 'ripple':
        return {
          geometry: rippleGeometry(path(), x('amplitude'), x('wavelength'), x('phase'), x('x'), x('y')),
        };
      case 'halftoneDots':
        return { geometry: halftoneGeometry(path(), x('spacing'), x('radius'), x('angle')) };
      case 'gradientStroke':
        return { geometry: gradientStrokeGeometry(path(), color('from'), color('to'), x('segments')) };
      case 'longShadow':
        return { geometry: longShadowGeometry(path(), x('x'), x('y'), x('steps'), x('opacity'), color('color'), x('fade'), x('blur')) };
      case 'convexHull':
        return { geometry: convexHullGeometry(path(), config.scope === 'Each path') };
      case 'surfaceFill':
        return { geometry: surfaceFillGeometry(path(), color('fill'), x('opacity')) };
      case 'gradientBands':
        return {
          geometry: gradientBandsGeometry(path(), color('from'), color('to'), x('bands'), x('angle')),
        };
      case 'delaunayMesh':
        return { geometry: delaunayMesh(path()) };
      case 'meshEdges':
        return { geometry: meshEdgesGeometry(path()) };
      case 'meshOutline':
        return { geometry: meshOutlineGeometry(path()) };
      case 'subdivideMesh':
        return { geometry: subdivideMeshGeometry(path(), x('passes')) };
      case 'smoothMesh':
        return { geometry: smoothMeshGeometry(path(), x('passes')) };
      case 'displaceMesh':
        return { geometry: displaceMeshGeometry(path(), x('amount'), x('seed')) };
      case 'meshGradient':
        return { geometry: meshGradientGeometry(path(), color('from'), color('to'), x('angle'), x('bands')) };
      case 'instanceFill':
        return { geometry: instanceFillGeometry(path(), path('area'), x('spacing'), x('scale')) };
      case 'instancesInShape':
        return {
          geometry: instancesInShapeGeometry(
            path(),
            path('area'),
            x('count'),
            x('seed'),
            x('scale'),
            config.align === 'Random rotation'
          ),
        };
      case 'instanceMirrorGrid':
        return { geometry: instanceMirrorGridGeometry(path(), x('cols'), x('rows'), x('stepX'), x('stepY')) };
      case 'joinPaths':
        return { geometry: joinPathsGeometry(path(), x('tolerance')) };
      case 'breakPaths':
        return { geometry: breakPathsGeometry(path()) };
      case 'splineThrough':
        return { geometry: splineThroughGeometry(path(), x('samples')) };
      case 'closePaths':
        return { geometry: closePathsGeometry(path()) };
      case 'crosshatch':
        return { geometry: crosshatchGeometry(path(), x('spacing'), x('angle')) };
      case 'layeredFill':
        return { geometry: layeredFillGeometry(path(), color('fill'), x('count'), x('spacing')) };
      case 'voronoiCells':
        return { geometry: voronoiGeometry(path(), x('pad')) };
      case 'meshDual':
        return { geometry: meshDualGeometry(path()) };
      case 'polygonTriangulate':
        return { geometry: polygonTriangulateGeometry(path()) };
      case 'meshCentroids':
        return { geometry: meshCentroidsGeometry(path(), x('size')) };
      case 'instancesAlternating':
        return {
          geometry: instancesAlternatingGeometry(
            path(),
            path('along'),
            x('count'),
            config.align !== 'Keep rotation'
          ),
        };
      case 'mirroredRing':
        return { geometry: mirroredRingGeometry(path(), x('count'), x('radius'), x('x'), x('y')) };
      case 'instanceExtrude':
        return { geometry: instanceExtrudeGeometry(path(), x('copies'), x('x'), x('y'), x('shrink')) };
      case 'bridgePaths':
        return { geometry: bridgePathsGeometry(path()) };
      case 'extendPaths':
        return { geometry: extendPathsGeometry(path(), x('amount')) };
      case 'clipBox':
        return { geometry: clipBoxGeometry(path(), x('x'), x('y'), x('width'), x('height')) };
      case 'boundsPath':
        return { geometry: boundsPathGeometry(path(), x('pad')) };
      case 'dashSplit':
        return { geometry: dashSplit(path(), x('dash'), x('gap'), x('offset')) };
      case 'hatchFill':
        return { geometry: hatchFill(path(), x('spacing'), x('angle')) };
      case 'scatterInside':
        return { geometry: scatterInside(path(), x('count'), x('seed'), x('size')) };
      case 'arraySpiral':
        return { geometry: arraySpiral(path(), x('count'), x('growth'), x('angleStep'), x('x'), x('y')) };
      case 'arrayScatter':
        return {
          geometry: arrayScatter(
            path(),
            x('count'),
            x('width'),
            x('height'),
            x('seed'),
            config.align !== 'Upright'
          ),
        };
      case 'arcGeo':
        return { geometry: arcGeometry(x('x'), x('y'), x('radius'), x('start'), x('sweep')) };
      case 'ringGeo':
        return { geometry: ringGeometry(x('x'), x('y'), x('inner'), x('outer')) };
      case 'blobGeo':
        return {
          geometry: blobGeometry(
            x('x'),
            x('y'),
            x('radius'),
            x('irregularity') / 100,
            x('seed'),
            x('points')
          ),
        };
      case 'gridGeo':
        return { geometry: gridGeometry(x('x'), x('y'), x('width'), x('height'), x('cols'), x('rows')) };
      case 'sineGeo':
        return {
          geometry: sineGeometry(x('length'), x('amplitude'), x('wavelength'), x('phase'), x('x'), x('y')),
        };
      case 'zigzagGeo':
        return { geometry: zigzagGeometry(x('length'), x('amplitude'), x('teeth'), x('x'), x('y')) };
      case 'bezierGeo':
        return {
          geometry: bezierGeometry(
            x('x1'),
            x('y1'),
            x('cx1'),
            x('cy1'),
            x('cx2'),
            x('cy2'),
            x('x2'),
            x('y2'),
            x('segments')
          ),
        };
      case 'roundedRectGeo':
        return { geometry: roundedRectGeometry(x('x'), x('y'), x('width'), x('height'), x('radius')) };
      case 'ringsGeo':
        return {
          geometry: ringsGeometry(x('x'), x('y'), x('count'), x('startRadius'), x('step'), x('squash') / 100),
        };
      case 'gridMesh':
        return {
          geometry: gridMeshGeometry(
            x('cols'),
            x('rows'),
            x('width'),
            x('height'),
            x('wave'),
            x('wavelength'),
            x('x'),
            x('y')
          ),
        };
      case 'lissajousGeo':
        return { geometry: lissajousGeometry(x('a'), x('b'), x('size'), x('phase'), x('x'), x('y')) };
      case 'roseGeo':
        return { geometry: roseGeometry(x('petals'), x('radius'), x('x'), x('y')) };
      case 'randomWalkGeo':
        return {
          geometry: randomWalkGeometry(x('steps'), x('stepLength'), x('spread'), x('seed'), x('x'), x('y')),
        };
      case 'areaOf': {
        const m = geometryMeasure(path());
        return {
          area: m.area,
          perimeter: m.perimeter,
          centroidX: m.centroid[0],
          centroidY: m.centroid[1],
          centroid: { type: 'vec2' as const, x: m.centroid[0], y: m.centroid[1] },
        };
      }
      case 'boundsOf': {
        const b = geoBounds(path());
        return {
          minX: b.x,
          minY: b.y,
          width: b.width,
          height: b.height,
          centerX: b.x + b.width / 2,
          centerY: b.y + b.height / 2,
          min: { type: 'vec2' as const, x: b.x, y: b.y },
          center: { type: 'vec2' as const, x: b.x + b.width / 2, y: b.y + b.height / 2 },
        };
      }
      case 'textCase': {
        const txt = typeof input.text === 'string' ? input.text : String(config.text ?? '');
        const mode = String(n.values.mode ?? config.mode ?? 'Uppercase');
        return {
          text:
            mode === 'Lowercase'
              ? txt.toLowerCase()
              : mode === 'Title case'
                ? txt.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
                : txt.toUpperCase(),
        };
      }
      case 'numberText': {
        const v = x('value');
        const dec = Math.min(6, Math.max(0, Math.round(x('decimals'))));
        const grouped = (s: string) => {
          const [int, frac] = s.split('.');
          const sign = int.startsWith('-') ? '-' : '';
          const digits = sign ? int.slice(1) : int;
          const groupedInt = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
          return sign + groupedInt + (frac !== undefined ? '.' + frac : '');
        };
        const mode = String(n.values.mode ?? config.mode ?? 'Plain');
        const body = grouped(v.toFixed(dec));
        return {
          text:
            String(config.prefix ?? '') +
            (mode === 'Percent' ? `${(v * 100).toFixed(dec)}%` : mode === 'Grouped' ? body : v.toFixed(dec)) +
            String(config.suffix ?? ''),
        };
      }
      case 'boolText': {
        const raw = input.value;
        const truthy = (typeof raw === 'number' && raw !== 0) || raw === 'true';
        return {
          text: truthy
            ? String(n.values.trueText ?? config.trueText ?? 'true')
            : String(n.values.falseText ?? config.falseText ?? 'false'),
        };
      }
      case 'colorText': {
        const [r, g, b] = rgb(color('color'));
        return { text: hex([r, g, b]), color: hex([r, g, b]), r, g, b };
      }
      case 'textColor': {
        const txt = typeof input.text === 'string' ? input.text : String(config.text ?? '');
        const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(txt.trim());
        if (!m) return { color: color('fallback'), valid: 0 };
        const rawHex =
          m[1].length === 3
            ? m[1]
                .split('')
                .map((c) => c + c)
                .join('')
            : m[1];
        return { color: '#' + rawHex.toLowerCase(), valid: 1 };
      }
      case 'vecText': {
        const dec = Math.min(6, Math.max(0, Math.round(x('decimals'))));
        const vv = vec2Of('value');
        return { text: `(${vv.x.toFixed(dec)}, ${vv.y.toFixed(dec)})` };
      }
      case 'textVec': {
        const txt = typeof input.text === 'string' ? input.text : String(config.text ?? '');
        const m = /(-?\d*\.?\d+)\s*[,;]\s*(-?\d*\.?\d+)/.exec(txt);
        if (!m) return { result: { type: 'vec2' as const, x: 0, y: 0 }, valid: 0 };
        return {
          result: { type: 'vec2' as const, x: parseFloat(m[1]), y: parseFloat(m[2]) },
          valid: 1,
        };
      }
      case 'polarCombine': {
        const len = x('length'),
          ang = (x('angle') * Math.PI) / 180,
          px = len * Math.cos(ang),
          py = len * Math.sin(ang);
        return { result: { type: 'vec2' as const, x: px, y: py }, x: px, y: py };
      }
      case 'timecodeText': {
        const v = x('value'),
          fps = Math.max(1, Math.round(x('fps'))),
          total = Math.max(0, Math.round(v * fps)),
          frames = total % fps,
          secs = Math.floor(total / fps),
          s = secs % 60,
          mins = Math.floor(secs / 60) % 60,
          hrs = Math.floor(secs / 3600);
        const pad = (q: number) => String(q).padStart(2, '0');
        return { text: `${pad(hrs)}:${pad(mins)}:${pad(s)}:${pad(frames)}` };
      }
      case 'listItem': {
        const raw = typeof input.list === 'string' ? input.list : '';
        const items = raw ? raw.split('\n') : [];
        if (!items.length) return { text: '', exists: 0 };
        const idx = Math.min(items.length - 1, Math.max(0, Math.round(x('index'))));
        return { text: items[idx], exists: 1 };
      }
      case 'ifColor':
        return { color: flowOn(input.condition) ? color('b') : color('a') };
      case 'ifText': {
        const txt = (k: string) =>
          typeof input[k] === 'string' ? (input[k] as string) : String(config[k] ?? '');
        return { text: flowOn(input.condition) ? txt('b') : txt('a') };
      }
      case 'ifGeometry':
        return { geometry: flowOn(input.condition) ? path('b') : path('a') };
      case 'multiSwitch': {
        const idx = Math.min(3, Math.max(0, Math.round(x('index'))));
        return { value: x(['a', 'b', 'c', 'd'][idx]), selected: idx };
      }
      case 'loopBack': {
        const init = x('initial');
        let s = flowState.get(flowKey(n.id));
        if (s && f === s.f && s.last) return s.last;
        if (!s || f < s.f) {
          s = { f: f - 1, pending: init, sum: 0, held: init, state: false, prev: false };
        }
        const out = f === s.f + 1 ? s.pending : init;
        s.f = f;
        s.pending = x('value');
        s.last = { value: out };
        flowState.set(flowKey(n.id), s);
        return s.last;
      }
      case 'accumulate': {
        let s = flowState.get(flowKey(n.id));
        if (s && f === s.f && s.last) return s.last;
        if (!s || f !== s.f + 1) s = { f: f - 1, pending: 0, sum: x('initial'), held: 0, state: false, prev: false };
        s.sum += x('value');
        s.f = f;
        s.last = { value: s.sum };
        flowState.set(flowKey(n.id), s);
        return s.last;
      }
      case 'gatedAccumulate': {
        let s = flowState.get(flowKey(n.id));
        if (s && f === s.f && s.last) return s.last;
        if (!s || f !== s.f + 1) s = { f: f - 1, pending: 0, sum: x('initial'), held: 0, state: false, prev: false };
        if (flowOn(input.condition)) s.sum += x('value');
        s.f = f;
        s.last = { value: s.sum };
        flowState.set(flowKey(n.id), s);
        return s.last;
      }
      case 'holdValue': {
        let s = flowState.get(flowKey(n.id));
        if (s && f === s.f && s.last) return s.last;
        if (!s || f < s.f) {
          s = { f, pending: 0, sum: 0, held: x('initial'), state: false, prev: false };
        }
        if (flowOn(input.condition)) s.held = x('value');
        s.f = f;
        s.last = { value: s.held };
        flowState.set(flowKey(n.id), s);
        return s.last;
      }
      case 'toggle': {
        let s = flowState.get(flowKey(n.id));
        if (s && f === s.f && s.last) return s.last;
        if (!s || f < s.f) {
          s = { f: f - 1, pending: 0, sum: 0, held: 0, state: flowOn(input.initial), prev: false };
        }
        const trig = flowOn(input.value);
        if (trig && !s.prev) s.state = !s.state;
        s.prev = trig;
        s.f = f;
        s.last = { value: s.state ? 1 : 0 };
        flowState.set(flowKey(n.id), s);
        return s.last;
      }
      case 'edgeDetect': {
        let s = flowState.get(flowKey(n.id));
        if (s && f === s.f && s.last) return s.last;
        if (!s || f < s.f) {
          s = { f: f - 1, pending: 0, sum: 0, held: 0, state: false, prev: false };
        }
        const level = flowOn(input.value);
        const pulse = level && !s.prev;
        s.prev = level;
        s.f = f;
        s.last = { pulse: pulse ? 1 : 0, value: level ? 1 : 0 };
        flowState.set(flowKey(n.id), s);
        return s.last;
      }
      case 'drawCanvas': {
        const strokes = pointsOf(input.strokes).filter((s) => s.length >= 2);
        if (!strokes.length) return warn('Draw on the sketch pad to create strokes');
        const smoothing = clamp(x('smooth', 60) / 100, 0, 1) * 0.5;
        const prepared = strokes.map((stroke) => {
          const softened = stroke.map((pt, i, all) => {
            const prev = all[Math.max(0, i - 1)]!,
              next = all[Math.min(all.length - 1, i + 1)]!;
            return [
              pt[0] + ((prev[0] + next[0]) / 2 - pt[0]) * smoothing,
              pt[1] + ((prev[1] + next[1]) / 2 - pt[1]) * smoothing,
            ] as Point;
          });
          const stride = Math.max(1, Math.ceil(softened.length / 256));
          return stride > 1
            ? softened.filter((_, i) => i % stride === 0 || i === softened.length - 1)
            : softened;
        });
        const paint: PathPaint = {
          stroke: color('stroke'),
          width: x('weight'),
          opacity: x('opacity', 100) / 100,
          join: 'miter',
          cap: 'round',
        };
        return {
          points: { type: 'points' as const, strokes: prepared },
          geometry: geometry(
            strokesToGeometry(
              prepared,
              x('width') || 320,
              x('height') || 220,
              flowOn(input.closed),
              paint
            )
          ),
        };
      }
      case 'curveGraph': {
        const first = pointsOf(input.curve)[0] ?? [];
        const curve = normalizeCurve(first.map(([cx, cy]) => ({ x: cx, y: cy })));
        const inMin = x('inMin'),
          inMax = x('inMax'),
          outMin = x('outMin'),
          outMax = x('outMax');
        const span = inMax - inMin;
        const t =
          span !== 0 ? clamp((x('input') - inMin) / span, 0, 1) : clamp(x('input'), 0, 1);
        const scaled = curveSamples(curve, 48).map(
          ([u, v]): Point => [u * 320 - 160, (0.5 - v) * 220]
        );
        return {
          value: outMin + sampleCurve(curve, t) * (outMax - outMin),
          geometry: geometry([
            { points: scaled, closed: false, paint: { stroke: '#ff8356', width: 3, opacity: 1 } },
          ]),
          points: { type: 'points', strokes: [scaled] },
          field: fieldOf(
            'curve',
            (s) => outMin + sampleCurve(curve, clamp(s.u, 0, 1)) * (outMax - outMin)
          ),
        };
      }
      case 'pointFromStrokes': {
        const strokes = pointsOf(input.strokes).filter((s) => s.length);
        if (!strokes.length) return warn('Connect a points signal or draw strokes');
        const stroke = strokes[clamp(Math.round(x('stroke', 1)) - 1, 0, strokes.length - 1)]!;
        const k = Math.round(x('index'));
        const pt =
          stroke[
            String(n.values.mode ?? config.mode ?? 'Clamp') === 'Loop'
              ? ((k % stroke.length) + stroke.length) % stroke.length
              : clamp(k, 0, stroke.length - 1)
          ]!;
        return {
          position: { type: 'vec2' as const, x: pt[0], y: pt[1] },
          x: pt[0],
          y: pt[1],
          count: stroke.length,
        };
      }
      case 'tableCell': {
        const rows = tableOf(input.table);
        if (!rows.length) return warn('Connect a chart or table');
        const row = rows[clamp(Math.round(x('row', 1)) - 1, 0, rows.length - 1)]!;
        const width = Math.max(1, ...rows.map((r) => r.v.length));
        const col = clamp(Math.round(x('series', 1)) - 1, 0, width - 1);
        return { value: row.v[col] ?? 0, name: row.name };
      }
      case 'file':
        return {};
      case 'data':
        if (!n.samples?.length) return warn('Load JSON or CSV samples');
        return scalarNode(n, x, sc, f, has, input);
      default:
        return scalarNode(n, x, sc, f, has, input);
    }
  }
  const projectUid = editor().project?.uid ?? '';
  if (projectUid !== flowProjectUid) {
    flowProjectUid = projectUid;
    flowState.clear();
  }
  const flowKey = (id: string) => projectUid + '·' + sc.id + '·' + program.group.id + '·' + id;
  let limits: string[] = [];
  const capOps = <T,>(ops: T[]): T[] => {
    if (ops.length > 32) limits.push(`Effect chain limit: ${ops.length} operations requested, 32 kept`);
    return ops.slice(0, 32);
  };
  /** Empty payload for an output a starved node failed to produce, so the
   * rest of the chain keeps evaluating with defaults. */
  const emptyOutput = (
    n: GraphNode,
    p: ReturnType<typeof specFor>['outputs'][number]
  ): Signals[string] | undefined => {
    const cfgNum = (k: string, fallback = 0) => {
      const v = n.values[k];
      return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    };
    switch (p.type) {
      case 'image':
        return picture([]);
      case 'geometry':
        return geometry();
      case 'audio':
        return audio([]);
      case 'text':
        return '';
      case 'color':
        return '#ffffff';
      case 'value':
        return typeof p.initial === 'number' && Number.isFinite(p.initial) ? p.initial : 0;
      case 'vec2': {
        const axes = p.axes ?? [0, 0];
        return {
          type: 'vec2' as const,
          x: cfgNum(p.id + 'X', axes[0] ?? 0),
          y: cfgNum(p.id + 'Y', axes[1] ?? 0),
        };
      }
      case 'vec3': {
        const axes = p.axes ?? [0, 0, 0];
        return {
          type: 'vec3' as const,
          x: cfgNum(p.id + 'X', axes[0] ?? 0),
          y: cfgNum(p.id + 'Y', axes[1] ?? 0),
          z: cfgNum(p.id + 'Z', axes[2] ?? 0),
        };
      }
      default:
        return undefined;
    }
  };
  /** Nodes fed by a bypassed predecessor that had no similar payload to
   * pass through (or by another starved node). They run on defaults and
   * their upstream warnings are dropped instead of chaining downstream. */
  const starvedIds = new Set<string>();
  for (const n of order) {
    limits = [];
    setGeometryLimitListener((l) =>
      limits.push(
        `Geometry limit: ${l.requestedPaths} paths / ${l.requestedPoints} points requested, ${l.keptPaths} / ${l.keptPoints} kept` +
          (l.cutContours ? `; ${l.cutContours} contour(s) cut to fit` : '')
      )
    );
    partLimitListener = (kind, requested) =>
      limits.push(`${kind === 'image' ? 'Image' : 'Audio'} chain limit: ${requested} parts requested, 64 kept`);
    let values: ReturnType<typeof compute>;
    const started = program.timing ? performance.now() : 0;
    const issueBefore = out.issues.get(n.id);
    let starved = false;
    const wiresIn = incoming.get(n.id);
    if (wiresIn)
      for (const w of wiresIn.values())
        if (
          starvedIds.has(w.from) ||
          (byNode.get(w.from)?.muted && out.values.get(w.from)?.[w.output] === undefined)
        ) {
          starved = true;
          break;
        }
    try {
      values = compute(n);
    } finally {
      setGeometryLimitListener(undefined);
      partLimitListener = undefined;
    }
    if (starved) {
      starvedIds.add(n.id);
      if (out.issues.get(n.id) !== issueBefore)
        issueBefore === undefined ? out.issues.delete(n.id) : out.issues.set(n.id, issueBefore);
      const spec = program.specs.get(n.id) ?? specFor(n);
      for (const p of spec.outputs)
        if (values[p.id] === undefined) {
          const empty = emptyOutput(n, p);
          if (empty !== undefined) values[p.id] = empty;
        }
    }
    if (limits.length) {
      const note = limits.join(' · '),
        prevIssue = out.issues.get(n.id);
      out.issues.set(n.id, prevIssue ? prevIssue + ' · ' + note : note);
    }
    for (const [key, v] of Object.entries(values)) if (typeof v === 'number') values[key] = bounded(v);
    values = applyFieldOps(n, values, out.inputs.get(n.id));
    out.values.set(n.id, values);
    if (program.timing) out.times!.set(n.id, Math.max(0, performance.now() - started));
  }
  return out;
}
