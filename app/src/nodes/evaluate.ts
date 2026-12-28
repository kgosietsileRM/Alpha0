import { classicEffectType } from './layerEffects';
import { FX } from '@/model/constants';
import { shaderNodes } from '@/surface/shaderNodes';
import { shaderFlow, type TileReader } from '@/surface/shaderFlow';
import { fieldNodes } from './fieldCatalog';
import { fieldFlow } from './element';
import { ids as mapIDs } from '@/surface/model';
import type { SurfacePass, Style, LightType } from '@/surface/model';
import { isProcessor, processors, fxKey, pass } from '@/reel/specs';
import { rigFlow } from './rigFlow';
import { drawingSpec, drawNumber } from './draw/catalog';
import { drawingNode } from './draw/evaluate';
import { spaceFlow } from './spaceFlow';
import { boneKey } from '@/space/data';
import { assets } from '@/space/assets';
import { clamp, mix, num } from '@/model/math';
import { isIn } from '@/model/tracks';
import type { Layer, Point, Scene } from '@/model/types';
import { specFor } from './catalog';
import { expand } from './modules';
import { activePaintPort, applyPaint } from './appearance';
import { editGeometry } from './geometryProperties';
import { closedContour, contourBounds, contourCollider, usable } from './contours';
import { memberInputs, shapeOfBox, type MemberSpace } from './simulationInputs';
import { physicsNodes } from './dynamicsCatalog';
import { objectSignal, smooth, unit, type DynamicsContext } from './fields';
import { fluidNode } from './fluids';
import { physicsNode } from './physics';
import { volumeNode } from './volume';
import { channelsFor, defaultChannel, isBaked, limitProperty } from './channels';
import { fromLayer, geometry, line, radial, rectangle, samplePath, transformGeometry } from './geometry';
import { bounded, members, type GraphLayer } from './graph';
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
const picture = (parts: PicturePart[]): Picture => ({ type: 'image', parts: parts.slice(0, 64) });
const audio = (parts: SoundPart[]): SoundBus => ({ type: 'audio', parts: parts.slice(0, 64) });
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
export function compileGraph(
  sc: Scene,
  group: GraphLayer,
  audioOnly = false,
  definitions: import('./types').NodeType[] = [],
  focus?: string
) {
  const { nodes, links, literals } = expand(group.nodeGraph, definitions, !!focus);
  const list = members(sc, group.id);
  const byId = new Map(list.map((l) => [l.id, l]));
  const keys = new Map(list.map((l) => [l.id, new Set(channelsFor(l).map(([k]) => k))]));
  const byNode = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, Map<string, Wire>>();
  for (const link of links) {
    // A parked paint cable must not invalidate As is (even if its source is
    // disconnected or muted). It stays in the document for switching back.
    const target = byNode.get(link.to);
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
      visit(byNode.get(l.from));
    }
    order.push(node);
  }
  // Monitor blocks and offline mixes can both skip unrelated
  // geometry, fluids and shaders; keep property automation and audio taps.
  if (focus) visit(byNode.get(focus));
  else if (audioOnly) {
    const linked = sc.layers.some((l) => Object.values(l.props).some((t) => t.expr || t.link));
    for (const n of nodes) {
      if (n.kind === 'set' || n.kind === 'set3D' || n.kind === 'writeBone') {
        // Expressions and pick-whips may use any live visual property to
        // automate sound. Keep every driver in that case or for indirect refs.
        if (linked || !n.values.key || audioKeys.has(String(n.values.key))) visit(n);
      } else if (n.kind === 'audioOut' || (n.kind === 'file' && incoming.get(n.id)?.has('audio'))) visit(n);
    }
  } else nodes.forEach(visit);
  return { group, sc, order, byId, keys, incoming, literals };
}
export type Program = ReturnType<typeof compileGraph>;

/** Pure data flow: reads always sample the original curves, never a partially
 * evaluated scene. Side-effecting file operations are deliberately not here. */
export function evaluateGraph(program: Program, f: number, sampler: Sampler): GraphResult {
  const { sc, byId, keys, incoming, order } = program;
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
      spec = specFor(n),
      wires = incoming.get(n.id),
      assigned = program.literals?.get(n.id);
    const has = (key: string) => !!(wires?.has(key) || assigned?.has(key));
    const warn = (message: string) => {
      out.issues.set(n.id, message);
      return {};
    };
    const input: Signals = {};
    out.inputs.set(n.id, input);
    for (const p of spec.inputs) {
      const link = wires?.get(p.id);
      const literal = config[p.id] ?? p.initial;
      const data = link
        ? out.values.get(link.from)?.[link.output]
        : (assigned?.get(p.id) ??
          (p.type === 'layer'
            ? n.component && literal
              ? { type: 'layer' as const, id: String(literal), channel: '' }
              : undefined
            : (literal ?? defaultFrame(p.id, f, sc))));
      if (data !== undefined) input[p.id] = data;
    }
    const linkRef = asRef(input.layer);
    const source = byId.get(has('layer') ? (linkRef?.id ?? '') : String(config.layer ?? ''));
    let target = source ? String(config.key || linkRef?.channel || defaultChannel(source)) : '';
    const read = (k: string, at = f) => (source ? sampler.read(source, k, at, sc) : 0);
    const x = (k: string, otherwise = 0) => bounded(num(input[k], otherwise));
    const color = (k: string) => (/^#[\da-f]{6}$/i.test(String(input[k])) ? String(input[k]) : '#ffffff');
    const path = (k = 'geometry'): Geometry => {
      const g = input[k];
      return typeof g === 'object' && g.type === 'geometry' ? g : geometry();
    };
    const parts = (k = 'image') => asPicture(input[k])?.parts ?? [];
    const sounds = (k = 'audio') => asSound(input[k])?.parts ?? [];
    if (n.muted) return {};
    if (n.kind === 'component') {
      const values: Signals = {};
      for (const port of spec.outputs) {
        const w = wires?.get('$' + port.id);
        const data = w ? out.values.get(w.from)?.[w.output] : assigned?.get('$' + port.id);
        if (data !== undefined) values[port.id] = data;
      }
      const problem = [...out.issues].find(([k]) => k.startsWith(n.id + '/'));
      if (problem) warn('Inside ' + spec.title + ': ' + problem[1]);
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
    if (wires && Array.from(wires.keys()).some((k) => input[k] === undefined && !(n.kind === 'file')))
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
                  rack: enabled ? [...(p.rack ?? []), unit].slice(0, 32) : p.rack,
                }))
              ),
            }
          : warn('Connect audio or Clip input');
      return parts().length
        ? {
            image: picture(
              parts().map((p) => ({
                ...p,
                rack: enabled ? [...(p.rack ?? []), unit].slice(0, 32) : p.rack,
                operations: enabled
                  ? [...(p.operations ?? []), { kind: 'processor' as const, pass: unit }].slice(0, 32)
                  : p.operations,
              }))
            ),
          }
        : warn('Connect an image or Clip input');
    }
    if (spec.category === '2D Rig') {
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
          sample ? (picture, p, size) => sample(picture, p, size, program.group, sc, f) : undefined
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
      n.kind !== 'get3D' &&
      n.kind !== 'set3D' &&
      ['3D Scene', '3D Rig', 'Instances'].includes(spec.category)
    ) {
      const matrix =
        source &&
        (n.kind === 'card3D' || n.kind === 'member3D') &&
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
    if (spec.category === 'Fluids' || spec.category === 'Volume' || Object.hasOwn(physicsNodes, n.kind)) {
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
      const values =
        spec.category === 'Fluids'
          ? fluidNode(ctx)
          : spec.category === 'Volume'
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
      case 'surfaceLamp': {
        const targets = parts().filter((p) => p.id);
        if (!targets.length) return warn('Connect a Vector Material or a member image');
        return {
          image: picture(
            targets.map((p) => {
              const pass: SurfacePass = { ...p.surf, target: p.id!, params: { ...p.surf?.params } },
                params = pass.params!;
              if (n.kind === 'materialUV')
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
      case 'ref':
      case 'media': {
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
        return { color: String(config.color) };
      case 'combine':
        return { color: hex([x('r'), x('g'), x('b')]) };
      case 'split': {
        const [r, g, b] = rgb(color('color'));
        return { r, g, b };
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
      case 'layerPath':
        return { geometry: fromLayer(source!, String(config.source), f, read) };
      case 'array':
      case 'transform':
        return {
          geometry: transformGeometry(
            path(),
            x('x'),
            x('y'),
            x('rotation'),
            x('scale'),
            n.kind === 'array' ? x('count') : undefined
          ),
        };
      case 'join':
        return { geometry: geometry([...path('a').paths, ...path('b').paths]) };
      case 'sample':
        return samplePath(path(), x('factor'));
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
                parts().map((p) => ({ ...p, operations: [...(p.operations ?? []), op].slice(0, 32) }))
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
              operations: [
                ...(p.operations ?? []),
                { kind: 'filter' as const, name: String(config.filter), amount: x('amount') },
              ].slice(0, 32),
            }))
          ),
        };
      case 'composite': {
        const t = clamp(x('factor'), 0, 1);
        return {
          image: picture([
            ...parts('a'),
            ...parts('b').map((p) => ({ ...p, blend: String(config.blend), opacity: (p.opacity ?? 1) * t })),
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
          sum = config.mode === 'Sum';
        return {
          audio: audio([
            ...sounds('a').map((p) => ({ ...p, gain: p.gain * (sum ? 1 : 1 - t) })),
            ...sounds('b').map((p) => ({ ...p, gain: p.gain * (sum ? 1 : t) })),
          ]),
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
      case 'file':
        return {};
      case 'data':
        if (!n.samples?.length) return warn('Load JSON or CSV samples');
        return scalarNode(n, x, sc, f);
      default:
        return scalarNode(n, x, sc, f);
    }
  }
  for (const n of order) {
    const values = compute(n);
    for (const [key, v] of Object.entries(values)) if (typeof v === 'number') values[key] = bounded(v);
    out.values.set(n.id, values);
  }
  return out;
}
