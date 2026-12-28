import { makeScene, newProject } from '@/model/factory';
import { uid } from '@/model/math';
import { fxControls, maskChannels } from '@/model/finishing';
import { processors } from '@/reel/specs';
import { reelIssue } from '@/reel/guard';
import { consoleRows } from '@/reel/mix';
import { isClip, laneId } from '@/reel/timing';
import type { Strip } from '@/reel/types';
import { materialInputs, type Material } from '@/surface/model';
import type { NodeGraph, NodeType, Port } from '@/nodes/types';
import { syncTypes } from '@/nodes/modules';
import { rigError, validSkeleton } from '@/puppet/check';
import type { Layer, ProjectFile, PropertyTrack, Scene, Skeleton2 } from '@/model/types';
import { assetDocument, type AssetDocument } from './assetArchive';

/** Validate every stored source track, including nested baked originals. */
function trackChain(track: PropertyTrack): PropertyTrack[] {
  const chain: PropertyTrack[] = [],
    seen = new Set<PropertyTrack>();
  let current: PropertyTrack | null | undefined = track;
  while (current) {
    if (seen.has(current) || chain.length >= 2)
      throw Error('Nested or cyclic baked tracks are not supported');
    seen.add(current);
    chain.push(current);
    current = current.bake?.original;
  }
  return chain;
}

const layerGraphKinds = new Set([
  'ref',
  'read',
  'getColor',
  'getText',
  'info',
  'set',
  'setColor',
  'setText',
  'media',
  'layerPath',
  'setPath',
]);
// These catalog nodes have no project IDs or external files in their fields.
const scalarGraphKinds = new Set([
  'value',
  'scene',
  'text',
  'format',
  'viewer',
  'time',
  'work',
  'wave',
  'remap',
  'beat',
  'math',
  'map',
  'mix',
  'clamp',
  'random',
  'noise',
  'distance',
  'compare',
  'boolean',
  'between',
  'switch',
  'gate',
  'sequence',
  'repeat',
  'hold',
  'imageSwitch',
  'spring',
  'gravity',
  'bounce',
  'orbit',
  'pendulum',
  'ellipse',
  'polygon',
  'rectangle',
  'spiral',
  'line',
  'transform',
  'array',
  'join',
  'sample',
  'color',
  'combine',
  'split',
  'mixColor',
  'volume',
  'mixer',
  'envelope',
  'tone',
  'composite',
  'filter',
  'moveImage',
  'videoTime',
  'imageOut',
  'audioOut',
  'relay',
  'assetOutput',
  // Pure math/vector/time/text kinds with no project references in their fields.
  'accumulate',
  'angleMath',
  'angleUnit',
  'bitwise',
  'boolText',
  'combineValues',
  'constBool',
  'constColor',
  'constString',
  'constVector',
  'deadZone',
  'ease',
  'enumText',
  'exponential',
  'falloffField',
  'frameSeconds',
  'gatedAccumulate',
  'gradientColor',
  'gradientField',
  'hash',
  'holdValue',
  'hsvCombine',
  'hsvSplit',
  'lengthUnit',
  'listItem',
  'loopBack',
  'multiSwitch',
  'numberText',
  'percentRatio',
  'quantize',
  'remainder',
  'sCurve',
  'sineField',
  'spiralField',
  'stepRamp',
  'textCase',
  'textJoin',
  'textList',
  'textNumber',
  'textVec',
  'timecodeText',
  'toBoolean',
  'toValue',
  'toggle',
  'trigonometry',
  'vec2Combine',
  'vec2Split',
  'vec3Combine',
  'vec3Math',
  'vec3Split',
  'vecMath',
  'vecText',
  'warpField',
  'waveFx',
  'wrapValue',
  // Pure geometry producers/transforms: values carry numbers only.
  'arcGeo',
  'bezierGeo',
  'blobGeo',
  'gridGeo',
  'ringGeo',
  'roundedRectGeo',
  'rotatePaths',
  'sineGeo',
  'smoothPath',
  'zigzagGeo',
]);

/** Channel IDs are scoped to a layer but refer to separately identified controls. */
function assetControlMap(old: Layer, next: Layer): Map<string, string> {
  const result = new Map<string, string>();
  const add = (a: string, b: string) => {
    if (result.has(a) && result.get(a) !== b) throw Error('Ambiguous asset control IDs.');
    result.set(a, b);
  };
  for (let i = 0; i < old.fx.length; i++) {
    const before = old.fx[i],
      after = next.fx[i];
    if (!after) throw Error('Asset effect is missing.');
    add(before.id, after.id);
    for (const part of fxControls(before.type)) add(`${before.id}__${part}`, `${after.id}__${part}`);
  }
  for (let i = 0; i < (old.reel?.rack?.length ?? 0); i++) {
    const before = old.reel!.rack![i],
      after = next.reel?.rack?.[i];
    if (!after || !processors[before.kind]) throw Error('Asset clip effect is missing.');
    for (const part of Object.keys(processors[before.kind].params))
      add(`av_${before.id}_${part}`, `av_${after.id}_${part}`);
  }
  for (let i = 0; i < old.masks.length; i++) {
    const before = old.masks[i].id,
      after = next.masks[i]?.id;
    if (!after) throw Error('Asset mask is missing.');
    for (const suffix of Object.keys(maskChannels)) add(before + suffix, after + suffix);
  }
  for (let i = 0; i < (old.pins?.length ?? 0); i++) {
    const before = old.pins[i].id,
      after = next.pins?.[i]?.id;
    if (!after) throw Error('Asset pin is missing.');
    for (const suffix of ['x', 'y']) add(before + suffix, after + suffix);
    add(`nodeRadius_${before}`, `nodeRadius_${after}`);
  }
  if (old.skeleton && next.skeleton) {
    for (let i = 0; i < old.skeleton.bones.length; i++) {
      const before = old.skeleton.bones[i].id,
        after = next.skeleton.bones[i]?.id;
      if (!after) throw Error('Asset pose bone is missing.');
      for (const axis of ['turn', 'x', 'y', 'trim']) add(`j2_${before}_${axis}`, `j2_${after}_${axis}`);
    }
    for (let i = 0; i < (old.skeleton.magnets?.length ?? 0); i++) {
      const before = old.skeleton.magnets![i].id,
        after = next.skeleton.magnets?.[i]?.id;
      if (!after) throw Error('Asset pose magnet is missing.');
      for (const axis of ['x', 'y', 'gain', 'on']) add(`j2_m_${before}_${axis}`, `j2_m_${after}_${axis}`);
    }
  }
  return result;
}

function literalLayer(port: Port, value: string | number | undefined): string[] {
  if (port.type !== 'layer' || value === undefined || value === '') return [];
  if (typeof value !== 'string') throw Error('Invalid custom node layer reference.');
  return [value];
}
function graphLayerRefs(graph: NodeGraph): string[] {
  const refs: string[] = [];
  for (const node of graph.nodes) {
    if (layerGraphKinds.has(node.kind)) {
      const ref = node.values.layer;
      if (ref !== undefined && typeof ref !== 'string') throw Error('Invalid graph layer reference.');
      if (ref) refs.push(ref);
    }
    if (node.clipFx) refs.push(node.clipFx.layer);
    for (const port of node.component?.inputs ?? []) {
      refs.push(...literalLayer(port, port.initial), ...literalLayer(port, node.values[port.id]));
    }
  }
  return refs;
}
/** Follow custom definitions in the context of each placement's scene. */
export function assetGraphDependencies(graph: NodeGraph, definitions: NodeType[]): string[] {
  const types = new Map(definitions.map((type) => [type.id, type])),
    active = new Set<string>(),
    seen = new Set<string>();
  if (types.size !== definitions.length) throw Error('Duplicate custom node IDs.');
  const refs = new Set<string>();
  const visit = (current: NodeGraph, definition: boolean) => {
    assertLocalGraph(current, definition);
    for (const ref of graphLayerRefs(current)) refs.add(ref);
    for (const node of current.nodes)
      if (node.component) {
        const type = types.get(node.component.id);
        if (!type) throw Error('Asset custom node definition is missing.');
        for (const port of type.inputs) {
          for (const ref of [
            ...literalLayer(port, port.initial),
            ...literalLayer(port, node.values[port.id]),
          ])
            refs.add(ref);
        }
        if (active.has(type.id)) throw Error('Circular custom node dependencies are not supported.');
        if (!seen.has(type.id)) {
          active.add(type.id);
          visit(type.body, true);
          active.delete(type.id);
          seen.add(type.id);
        }
      }
  };
  visit(graph, false);
  return [...refs];
}

/** Fail closed for node kinds whose project dependencies are not handled. */
function assertLocalGraph(graph: NodeGraph, definition = false) {
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.links)) throw Error('Invalid asset node graph');
  const ids = new Set(graph.nodes.map((node) => node.id));
  const referencePorts = new Set([
    'image',
    'audio',
    'surface',
    'space',
    'rig',
    'field',
    'collider',
    'force',
    'fluid',
    'volume',
  ]);
  const safePort = (port: Port, value?: string | number) =>
    !referencePorts.has(port.type) || (!port.initial && !value);
  if (
    ids.size !== graph.nodes.length ||
    graph.nodes.some((node) => {
      if (node.av || (typeof node.values.key === 'string' && node.values.key.startsWith('j2_'))) return true;
      // clipFx references a clip layer + rack unit; both are remapped and
      // pulled into the dependency closure like any other layer reference.
      if (
        node.clipFx &&
        (typeof node.clipFx.layer !== 'string' || !node.clipFx.layer || typeof node.clipFx.unit !== 'string')
      )
        return true;
      if (node.kind === 'component') {
        if (!node.component || node.slots || !Array.isArray(node.component.inputs)) return true;
        return node.component.inputs.some((port) => !safePort(port, node.values[port.id]));
      }
      if (node.component) return true;
      if (node.kind === 'groupInput' || node.kind === 'groupOutput')
        return !definition || (node.slots ?? []).some((port) => !safePort(port));
      // Node Asset Properties: slots mirror the asset's own property
      // definitions (ids are property keys, remapped with the controls).
      if (node.kind === 'assetInput')
        return (
          !Array.isArray(node.slots) ||
          node.slots.length > 48 ||
          new Set(node.slots.map((p) => p?.id)).size !== node.slots.length ||
          node.slots.some((port) => !safePort(port))
        );
      // A linked clip effect mirrors one rack unit: numeric settings only,
      // with the clip layer and unit pulled in through the closure above.
      if (node.clipFx && (processors as Record<string, unknown>)[node.kind] && !node.slots) return false;
      if (node.slots || (!scalarGraphKinds.has(node.kind) && !layerGraphKinds.has(node.kind))) return true;
      return false;
    })
  )
    throw Error('This asset contains node graph dependencies that are not supported yet.');
  if (
    graph.links.some((link) => !ids.has(link.from) || !ids.has(link.to)) ||
    graph.frames?.some((frame) => frame.members.some((id) => !ids.has(id))) ||
    graph.notes?.some((note) => note.anchor && !ids.has(note.anchor))
  )
    throw Error('Asset node graph contains missing references.');
}

function remapLocalGraph(
  graph: NodeGraph,
  makeId: () => string,
  layerIds: Map<string, string>,
  typeIds = new Map<string, string>(),
  definition = false
) {
  assertLocalGraph(graph, definition);
  const ids = new Map(graph.nodes.map((node) => [node.id, makeId()]));
  for (const node of graph.nodes) {
    node.id = ids.get(node.id)!;
    for (const port of [...(node.component?.inputs ?? []), ...(node.component?.outputs ?? [])]) {
      if (port.type === 'layer' && port.initial) {
        const mapped = layerIds.get(String(port.initial));
        if (!mapped) throw Error('Asset custom node layer is missing.');
        port.initial = mapped;
      }
      if (node.component && port.type === 'layer' && node.values[port.id]) {
        const mapped = layerIds.get(String(node.values[port.id]));
        if (!mapped) throw Error('Asset custom node layer is missing.');
        node.values[port.id] = mapped;
      }
    }
    if (node.component) {
      const mapped = typeIds.get(node.component.id);
      if (!mapped) throw Error('Asset custom node definition is missing.');
      node.component.id = mapped;
    }
    if (layerGraphKinds.has(node.kind) && node.values.layer) {
      const mapped = layerIds.get(String(node.values.layer));
      if (!mapped) throw Error('Asset graph layer is missing.');
      node.values.layer = mapped;
    }
    if (node.clipFx) {
      const mapped = layerIds.get(node.clipFx.layer);
      if (!mapped) throw Error('Asset graph clip layer is missing.');
      node.clipFx.layer = mapped;
    }
  }
  for (const link of graph.links) {
    link.from = ids.get(link.from)!;
    link.to = ids.get(link.to)!;
  }
  for (const frame of graph.frames ?? []) {
    frame.id = makeId();
    frame.members = frame.members.map((id) => ids.get(id)!);
  }
  for (const guide of graph.guides ?? []) guide.id = makeId();
  for (const note of graph.notes ?? []) {
    note.id = makeId();
    if (note.anchor) note.anchor = ids.get(note.anchor)!;
  }
}

function rigLayerRefs(rig: Skeleton2): string[] {
  return [
    ...(rig.parts ?? []).map((part) => part.layer),
    ...(rig.symbols ?? []).map((symbol) => symbol.layer),
    ...(rig.surfaces ?? []).flatMap((surface) => (surface.layer ? [surface.layer] : [])),
    ...(rig.views ?? []).flatMap((view) => [...view.hidden, ...Object.keys(view.swaps)]),
  ];
}
function rigImageRefs(rig: Skeleton2): string[] {
  return (rig.parts ?? []).flatMap((part) => (part.texture?.asset ? [part.texture.asset] : []));
}

/** Fail closed until richer cross-project dependency remapping is available. */
export function assertSimpleAsset(layers: Layer[], allowCompositions = false) {
  const ids = new Set(layers.map((l) => l.id));
  if (ids.size !== layers.length) throw Error('Duplicate layer IDs in asset');
  const fail = () => {
    throw Error(
      'This asset contains media, rigs, nodes, expressions or external dependencies that are not supported yet.'
    );
  };
  for (const l of layers) {
    if (
      ![
        'shape',
        'solid',
        'text',
        'group',
        'null',
        'image',
        'audio',
        'video',
        'drawing',
        'vector',
        ...(allowCompositions ? ['comp'] : []),
      ].includes(l.type) ||
      (l.src && !['image', 'audio', 'video', ...(allowCompositions ? ['comp'] : [])].includes(l.type)) ||
      (['image', 'audio', 'video'].includes(l.type) && !l.src) ||
      (l.child && (!allowCompositions || l.type !== 'comp')) ||
      (l.type === 'comp' && !l.child) ||
      l.pluginDependency ||
      l.space ||
      (l.localMotion?.length && (!allowCompositions || l.type !== 'comp')) ||
      l.light2 ||
      l.layout ||
      l.plane ||
      l.placement ||
      l.sample ||
      l.timeLink ||
      (l.overrides?.length && (!allowCompositions || l.type !== 'comp')) ||
      (l.drawGroup?.paint && !ids.has(l.drawGroup.paint)) ||
      Object.values(l.drawings ?? {}).some((drawing) => !!drawing.src)
    )
      fail();
    if (l.skeleton) {
      const rig = l.skeleton;
      const bones = new Set(rig.bones.map((bone) => bone.id));
      if (
        !validSkeleton(rig) ||
        bones.size !== rig.bones.length ||
        rig.bones.some((bone) => bone.parent && !bones.has(bone.parent)) ||
        rig.weights?.some((weight) => !bones.has(weight.bone)) ||
        rigLayerRefs(rig).some((ref) => !ids.has(ref))
      )
        fail();
    }
    if (l.nodeGraph) {
      if (l.type !== 'group') fail();
      assertLocalGraph(l.nodeGraph);
      if (
        graphLayerRefs(l.nodeGraph).some((ref) => !ids.has(ref)) ||
        l.nodeGraph.nodes.some(
          (node) => typeof node.values.key === 'string' && node.values.key.startsWith('j2_')
        )
      )
        fail();
    }
    for (const ref of [
      l.folder,
      l.parent,
      l.matte,
      l.target,
      l.surface?.light,
      l.reel?.pair,
      l.reel?.cut?.from,
      l.reel?.react?.source,
    ])
      if (ref && !ids.has(ref)) fail();
    if (l.socket2) {
      const owner = layers.find((candidate) => candidate.id === l.parent);
      if (!owner?.skeleton?.bones.some((bone) => bone.id === l.socket2)) fail();
    }
    for (const track of Object.values(l.props))
      for (const t of trackChain(track)) if (t.expr || (t.link?.id && !ids.has(t.link.id))) fail();
  }
}

/** Distinguish material images from references to layers in the source scene. */
function materialReferences(material: Material): { images: string[]; layers: string[]; scenes: string[] } {
  const images: string[] = [],
    layers: string[] = [],
    scenes: string[] = [];
  for (const input of materialInputs(material)) {
    if (input.ref) {
      if (input.src === 'Image') images.push(input.ref);
      else if (input.src === 'Layer') layers.push(input.ref);
      else if (input.src === 'Composition') scenes.push(input.ref);
      else throw Error('Unsupported material source reference.');
    } else if (input.src === 'Image' || input.src === 'Layer' || input.src === 'Composition')
      throw Error('Material source is missing.');
    for (const dab of input.paint ?? []) {
      if (dab.ref) {
        if (dab.tip !== 'Image') throw Error('Unsupported material paint reference.');
        images.push(dab.ref);
      } else if (dab.tip === 'Image') throw Error('Material paint image is missing.');
    }
  }
  return { images, layers, scenes };
}
export const assetMaterialScenes = (material: Material) => materialReferences(material).scenes;

/** Allocate fresh material IDs and rewrite their image references. */
export function simpleAssetMaterials(
  data: AssetDocument,
  materialIds: Map<string, string>,
  mediaIds: Map<string, string>,
  layerIds = new Map<string, string>(),
  sceneIds = new Map<string, string>()
): Material[] {
  return structuredClone(data.project.materials ?? []).map((material) => {
    const id = materialIds.get(material.id);
    if (!id) throw Error('Asset material is missing.');
    const refs = materialReferences(material);
    for (const ref of refs.images) {
      const source = data.project.media.find((item) => item.id === ref);
      if (!source || source.type !== 'image') throw Error('Asset material source must be an image.');
    }
    for (const ref of refs.layers) if (!layerIds.has(ref)) throw Error('Asset material layer is missing.');
    for (const ref of refs.scenes)
      if (!sceneIds.has(ref)) throw Error('Asset material composition is missing.');
    material.id = id;
    for (const input of materialInputs(material)) {
      if (input.ref) {
        const mapped =
          input.src === 'Layer'
            ? layerIds.get(input.ref)
            : input.src === 'Composition'
              ? sceneIds.get(input.ref)
              : mediaIds.get(input.ref);
        if (!mapped) throw Error('Asset material source is missing.');
        input.ref = mapped;
      }
      for (const dab of input.paint ?? [])
        if (dab.ref) {
          const mapped = mediaIds.get(dab.ref);
          if (!mapped) throw Error('Asset material paint image is missing.');
          dab.ref = mapped;
        }
    }
    return material;
  });
}

/** An audio row may play the sound track embedded in a video source. */
function matchingMedia(layerType: string, mediaType: string | undefined) {
  return layerType === mediaType || (layerType === 'audio' && mediaType === 'video');
}

/** Collect the signal path for selected clips, including sidechain detectors. */
function assetMixer(sc: Scene, included: Set<string>, whole: boolean) {
  if (!sc.mix) return { strips: undefined, layers: [] as string[] };
  const rows = consoleRows(sc),
    byId = new Map(rows.map((row) => [row.id, row]));
  if (byId.size !== rows.length) throw Error('Asset mixer has ambiguous channel IDs.');
  for (const layer of sc.layers) {
    if (!included.has(layer.id) || !isClip(layer)) continue;
    const row = byId.get(laneId(layer));
    if (!row || row.kind !== layer.type) throw Error('Asset clip has an incompatible mixer lane.');
  }
  const wanted = new Set<string>(whole ? sc.mix.map((s) => s.id) : ['master']);
  for (const layer of sc.layers) if (included.has(layer.id) && isClip(layer)) wanted.add(laneId(layer));
  const detectors = new Set<string>();
  const queue = [...wanted];
  const add = (id: string, kind: Strip['kind']) => {
    const row = byId.get(id);
    if (!row || row.kind !== kind) throw Error('Asset mixer references a missing or incompatible channel.');
    if (!wanted.has(id)) {
      wanted.add(id);
      queue.push(id);
    }
  };
  while (queue.length) {
    const row = byId.get(queue.shift()!);
    if (!row) throw Error('Asset mixer channel is missing.');
    if (row.route) add(row.route, 'bus');
    for (const id of Object.keys(row.sends ?? {})) add(id, 'return');
    if (row.duck) {
      if (row.kind !== 'bus') throw Error('Asset mixer sidechain requires a bus.');
      add(row.duck.source, 'bus');
      detectors.add(row.duck.source);
    }
  }
  const layers = whole
    ? []
    : sc.layers
        .filter((layer) => {
          if (!isClip(layer)) return false;
          const row = byId.get(laneId(layer));
          return !!row?.route && detectors.has(row.route) && !included.has(layer.id);
        })
        .map((layer) => layer.id);
  return { strips: rows.filter((row) => wanted.has(row.id)).map((row) => structuredClone(row)), layers };
}

/** Retain only the selected layers and their group members, never unrelated project data. */
function simpleAssetPart(
  source: ProjectFile,
  sceneId: string,
  selected: string[],
  options: {
    preserveCharacter?: boolean;
    allowCompositions?: boolean;
    preserveSceneMarkers?: boolean;
    preserveSceneMetadata?: boolean;
  } = {}
): AssetDocument {
  let full = assetDocument(source, sceneId, selected);
  const sc = full.project.scenes[sceneId];
  const included = new Set(full.alpha0Asset.included);
  for (;;) {
    const pending: string[] = [];
    for (const layer of sc.layers) {
      if (!included.has(layer.id)) continue;
      const references = [
        layer.folder,
        layer.parent,
        layer.matte,
        layer.target,
        layer.surface?.light,
        layer.drawGroup?.paint,
        layer.reel?.pair,
        layer.reel?.cut?.from,
        layer.reel?.react?.source,
        ...Object.values(layer.props).flatMap((track) => trackChain(track).map((item) => item.link?.id)),
      ];
      for (const ref of references) if (ref && !included.has(ref)) pending.push(ref);
      if (layer.nodeGraph) {
        assertLocalGraph(layer.nodeGraph);
        for (const ref of assetGraphDependencies(layer.nodeGraph, source.project.nodeTypes ?? []))
          if (!included.has(ref)) pending.push(ref);
      }
      if (layer.skeleton)
        for (const ref of rigLayerRefs(layer.skeleton)) if (!included.has(ref)) pending.push(ref);
      if (!layer.surface?.id) continue;
      const matches = source.project.materials?.filter((m) => m.id === layer.surface!.id) ?? [];
      if (matches.length !== 1) throw Error('Asset material is missing or duplicated.');
      for (const ref of materialReferences(matches[0]).layers) if (!included.has(ref)) pending.push(ref);
    }
    for (const other of sc.layers)
      if (other.reel?.cut?.from && included.has(other.reel.cut.from) && !included.has(other.id))
        pending.push(other.id);
    if (options.preserveSceneMetadata || sc.layers.some((layer) => included.has(layer.id) && isClip(layer)))
      pending.push(...assetMixer(sc, included, !!options.preserveSceneMetadata).layers);
    if (!pending.length) break;
    if (pending.some((id) => !sc.layers.some((layer) => layer.id === id)))
      throw Error('Asset referenced layer is missing.');
    for (const id of assetDocument(source, sceneId, [...new Set(pending)]).alpha0Asset.included)
      included.add(id);
  }
  full.alpha0Asset.included = sc.layers.filter((layer) => included.has(layer.id)).map((layer) => layer.id);
  const layers = sc.layers.filter((l) => included.has(l.id));
  assertSimpleAsset(layers, options.allowCompositions);
  const project = newProject();
  const scene = makeScene(sc.name, sc.w, sc.h, sc.fps, sc.n);
  scene.id = 'main';
  scene.start = sc.start;
  scene.work = [...sc.work];
  scene.layers = structuredClone(layers);
  if (sc.mix && (options.preserveSceneMetadata || layers.some(isClip)))
    scene.mix = assetMixer(sc, included, !!options.preserveSceneMetadata).strips;
  if (options.preserveSceneMetadata) {
    if (sc.guides !== undefined) scene.guides = structuredClone(sc.guides);
    scene.notes = structuredClone(sc.notes);
    if (sc.desk !== undefined) scene.desk = structuredClone(sc.desk);
    if (sc.views !== undefined) scene.views = structuredClone(sc.views);
    if (sc.space !== undefined) scene.space = structuredClone(sc.space);
    if (sc.libraryOnly !== undefined) scene.libraryOnly = sc.libraryOnly;
  }
  if (options.preserveCharacter && sc.character) {
    for (const control of sc.character.controls) {
      if (
        (control.target?.id && !included.has(control.target.id)) ||
        control.states.some((state) => state.ids.some((id) => !included.has(id))) ||
        (control.actions ?? []).some((action) =>
          [...(action.show ?? []), ...(action.hide ?? []), ...(action.target ? [action.target.id] : [])].some(
            (id) => !included.has(id)
          )
        )
      )
        throw Error('Asset character controls reference a missing layer.');
    }
    scene.character = structuredClone(sc.character);
  }
  scene.markers = structuredClone(
    sc.markers.filter((m) =>
      m.layer ? full.alpha0Asset.included.includes(m.layer) : options.preserveSceneMarkers
    )
  );
  project.scenes = { main: scene };
  for (const [name, entries] of Object.entries(source.project.poses ?? {})) {
    const retained = entries.filter((pose) => included.has(pose.id));
    if (retained.length) project.poses[name] = structuredClone(retained);
  }
  const materialRefs = new Set(layers.map((layer) => layer.surface?.id).filter((id): id is string => !!id));
  const materials = [...materialRefs].map((id) => {
    const matches = source.project.materials?.filter((m) => m.id === id) ?? [];
    if (matches.length !== 1) throw Error('Asset material is missing or duplicated.');
    return structuredClone(matches[0]);
  });
  if (materials.length) project.materials = materials;
  const refs = new Set([
    ...layers
      .flatMap((layer) => [layer.src, layer.photo?.asset, ...(layer.reel?.takes ?? [])])
      .filter((id): id is string => !!id),
    ...materials.flatMap((material) => materialReferences(material).images),
    ...layers.flatMap((layer) => (layer.skeleton ? rigImageRefs(layer.skeleton) : [])),
  ]);
  for (const id of refs) {
    const item = source.project.media.find((m) => m.id === id);
    if (
      !item ||
      !['image', 'audio', 'video', ...(options.allowCompositions ? ['comp'] : [])].includes(item.type) ||
      (item.scene && item.type !== 'comp') ||
      (item.type === 'comp' && !item.scene) ||
      item.builtin ||
      item.proxy
    )
      throw Error('Only local image, audio and video sources are currently supported for this asset.');
    if (
      layers.some(
        (layer) =>
          (layer.src === id || layer.reel?.takes?.includes(id)) && !matchingMedia(layer.type, item.type)
      )
    )
      throw Error('Asset media type does not match its layer.');
    if (
      (layers.some((layer) => layer.photo?.asset === id) ||
        materials.some((m) => materialReferences(m).images.includes(id)) ||
        layers.some((layer) => layer.skeleton && rigImageRefs(layer.skeleton).includes(id))) &&
      item.type !== 'image'
    )
      throw Error('Asset image reference must point to an image.');
    project.media.push(structuredClone(item));
  }
  const files = Object.fromEntries(
    [...refs].filter((id) => !!source.files[id]).map((id) => [id, source.files[id]])
  );
  return {
    project,
    scene: 'main',
    frame: source.frame,
    time: source.time,
    files,
    alpha0Asset: { ...full.alpha0Asset, scene: 'main' },
  };
}

/** Export a selected root and the complete, supported scenes referenced by composition layers. */
export function simpleAssetDocument(
  source: ProjectFile,
  sceneId: string,
  selected: string[],
  options: {
    preserveCharacter?: boolean;
    preserveSceneMarkers?: boolean;
    preserveSceneMetadata?: boolean;
  } = {}
): AssetDocument {
  const root = simpleAssetPart(source, sceneId, selected, { ...options, allowCompositions: true });
  const mapping = new Map<string, string>([[sceneId, 'main']]);
  const parts = new Map<string, AssetDocument>([[sceneId, root]]);
  const active = new Set<string>(),
    done = new Set<string>();
  function visit(id: string) {
    if (active.has(id)) throw Error('Circular composition dependencies cannot be exported.');
    if (done.has(id)) return;
    active.add(id);
    const part = parts.get(id)!;
    const addScene = (child: string) => {
      const scene = source.project.scenes[child];
      if (!scene) throw Error('Asset composition is missing.');
      if (!mapping.has(child)) {
        mapping.set(child, `nested${mapping.size}`);
        if (scene.layers.length) {
          parts.set(
            child,
            simpleAssetPart(
              source,
              child,
              scene.layers.map((l) => l.id),
              {
                preserveCharacter: true,
                allowCompositions: true,
                preserveSceneMarkers: true,
                preserveSceneMetadata: true,
              }
            )
          );
        } else {
          if (
            scene.character?.controls.some(
              (control) => control.target?.id || control.states.some((state) => state.ids.length)
            )
          )
            throw Error('Empty asset scene has character controls referencing missing layers.');
          const empty: AssetDocument = {
            ...root,
            project: newProject(),
            files: {},
            alpha0Asset: { version: 1, scene: 'main', selected: [], included: [] },
          };
          const copy = makeScene(scene.name, scene.w, scene.h, scene.fps, scene.n);
          copy.id = 'main';
          copy.start = scene.start;
          copy.work = [...scene.work];
          copy.markers = structuredClone(scene.markers);
          if (scene.mix !== undefined) copy.mix = assetMixer(scene, new Set(), true).strips;
          if (scene.guides !== undefined) copy.guides = structuredClone(scene.guides);
          copy.notes = structuredClone(scene.notes);
          if (scene.desk !== undefined) copy.desk = structuredClone(scene.desk);
          if (scene.views !== undefined) copy.views = structuredClone(scene.views);
          if (scene.space !== undefined) copy.space = structuredClone(scene.space);
          if (scene.libraryOnly !== undefined) copy.libraryOnly = scene.libraryOnly;
          if (scene.character) copy.character = structuredClone(scene.character);
          empty.project.scenes = { main: copy };
          empty.files = {};
          empty.alpha0Asset = { version: 1, scene: 'main', selected: [], included: [] };
          parts.set(child, empty);
        }
      }
      visit(child);
    };
    for (const layer of part.project.scenes.main.layers) {
      if (layer.type !== 'comp') continue;
      const child = layer.child!,
        scene = source.project.scenes[child];
      if (!scene) throw Error('Asset composition is missing.');
      for (const override of layer.overrides ?? []) {
        if (!scene.layers.some((target) => target.id === override.id) || !layer.props[override.key])
          throw Error('Asset instance override references a missing layer or track.');
      }
      if (layer.src) {
        const media = source.project.media.find((item) => item.id === layer.src);
        if (!media || media.type !== 'comp' || media.scene !== child)
          throw Error('Asset composition reference is mismatched.');
      }
      addScene(child);
    }
    for (const material of part.project.materials ?? [])
      for (const child of materialReferences(material).scenes) addScene(child);
    active.delete(id);
    done.add(id);
  }
  visit(sceneId);
  const seenLayers = new Set<string>();
  for (const [original, part] of parts) {
    const key = mapping.get(original)!;
    const scene = part.project.scenes.main;
    for (const layer of scene.layers) {
      if (seenLayers.has(layer.id)) throw Error('Duplicate layer IDs across asset scenes are not supported.');
      seenLayers.add(layer.id);
      if (layer.child) layer.child = mapping.get(layer.child)!;
    }
    scene.id = key;
    root.project.scenes[key] = scene;
    if (original !== sceneId) {
      for (const item of part.project.media)
        if (!root.project.media.some((m) => m.id === item.id)) root.project.media.push(item);
      for (const material of part.project.materials ?? []) {
        root.project.materials ??= [];
        if (!root.project.materials.some((m) => m.id === material.id)) root.project.materials.push(material);
      }
      for (const [name, entries] of Object.entries(part.project.poses)) {
        root.project.poses[name] ??= [];
        root.project.poses[name].push(...entries);
      }
      Object.assign(root.files, part.files);
    }
  }
  for (const material of root.project.materials ?? [])
    for (const input of materialInputs(material))
      if (input.src === 'Composition' && input.ref) {
        const mapped = mapping.get(input.ref);
        if (!mapped) throw Error('Asset material composition is missing.');
        input.ref = mapped;
      }
  for (const item of root.project.media)
    if (item.type === 'comp') {
      const mapped = item.scene && mapping.get(item.scene);
      if (!mapped) throw Error('Asset composition media references a missing scene.');
      item.scene = mapped;
    }
  const types = new Map((source.project.nodeTypes ?? []).map((type) => [type.id, type]));
  if (types.size !== (source.project.nodeTypes?.length ?? 0)) throw Error('Duplicate custom node IDs.');
  const selectedTypes = new Map<string, NodeType>();
  const activeTypes = new Set<string>();
  const addType = (id: string) => {
    if (activeTypes.has(id)) throw Error('Circular custom node dependencies are not supported.');
    if (selectedTypes.has(id)) return;
    const type = types.get(id);
    if (!type) throw Error('Asset custom node definition is missing.');
    activeTypes.add(id);
    assertLocalGraph(type.body, true);
    for (const node of type.body.nodes) if (node.component) addType(node.component.id);
    activeTypes.delete(id);
    selectedTypes.set(id, structuredClone(type));
  };
  for (const scene of Object.values(root.project.scenes))
    for (const layer of scene.layers)
      for (const node of layer.nodeGraph?.nodes ?? []) if (node.component) addType(node.component.id);
  if (selectedTypes.size) root.project.nodeTypes = [...selectedTypes.values()];
  const network = syncTypes(root.project, true);
  if (network) throw Error(network);
  for (const scene of Object.values(root.project.scenes))
    for (const layer of scene.layers) if (layer.nodeGraph) assertLocalGraph(layer.nodeGraph);
  for (const type of root.project.nodeTypes ?? []) assertLocalGraph(type.body, true);
  const issue = rigError(root.project) ?? reelIssue(root.project);
  if (issue) throw Error(`Invalid asset: ${issue}`);
  // Check ID-bound graph channels before writing; dynamic layer inputs cannot
  // be safely rewritten because their eventual target is not known here.
  const probe = new Map<string, Layer>();
  for (const scene of Object.values(root.project.scenes))
    for (const original of scene.layers) {
      const layer = structuredClone(original);
      for (const item of [...layer.fx, ...layer.masks, ...(layer.pins ?? []), ...(layer.reel?.rack ?? [])])
        item.id = uid();
      probe.set(original.id, layer);
    }
  remapAssetGraphChannels(root, probe, structuredClone(root.project.nodeTypes ?? []));
  return root;
}

/** Clone custom definitions with fresh IDs while keeping their public socket names stable. */
export function simpleAssetNodeTypes(
  data: AssetDocument,
  makeId: () => string,
  typeIds: Map<string, string>,
  layerIds: Map<string, string>
) {
  return structuredClone(data.project.nodeTypes ?? []).map((type) => {
    const id = typeIds.get(type.id);
    if (!id) throw Error('Asset custom node definition is missing.');
    type.id = id;
    for (const port of [...type.inputs, ...type.outputs])
      if (port.type === 'layer' && port.initial) {
        const mapped = layerIds.get(String(port.initial));
        if (!mapped) throw Error('Asset custom node layer is missing.');
        port.initial = mapped;
      }
    remapLocalGraph(type.body, makeId, layerIds, typeIds, true);
    return type;
  });
}

/** Rewrite rig channel names in project-level poses when their owner is cloned. */
export function remapAssetPoseChannels(old: Layer, next: Layer, channels: Record<string, number>) {
  const names = assetControlMap(old, next);
  return Object.fromEntries(Object.entries(channels).map(([key, value]) => [names.get(key) ?? key, value]));
}

/** Update effect, mask and pin channel literals in graphs after layer cloning. */
export function remapAssetGraphChannels(
  source: AssetDocument,
  imported: Map<string, Layer>,
  types: NodeType[]
) {
  const originals = new Map(
    Object.values(source.project.scenes).flatMap((scene) =>
      scene.layers.map((layer) => [layer.id, layer] as const)
    )
  );
  const maps = new Map(
    [...imported].map(([id, layer]) => {
      const old = originals.get(id);
      if (!old) throw Error('Asset graph layer is missing.');
      return [id, assetControlMap(old, layer)] as const;
    })
  );
  const rewrite = (before: NodeGraph, after: NodeGraph) => {
    if (before.nodes.length !== after.nodes.length) throw Error('Asset graph changed while importing.');
    before.nodes.forEach((node, index) => {
      if (!layerGraphKinds.has(node.kind) || typeof node.values.key !== 'string' || !node.values.key) return;
      const key = node.values.key;
      const renamed = [...maps.values()].some((map) => map.has(key) && map.get(key) !== key);
      if (!renamed) return;
      const wired = before.links.some((link) => link.to === node.id && link.input === 'layer');
      const target = typeof node.values.layer === 'string' ? node.values.layer : '';
      if (wired || !target) throw Error('Asset graph uses a dynamic target for an ID-bound channel.');
      const map = maps.get(target);
      if (!map) throw Error('Asset graph channel target is missing.');
      after.nodes[index].values.key = map.get(key) ?? key;
    });
  };
  for (const scene of Object.values(source.project.scenes))
    for (const layer of scene.layers) {
      const next = imported.get(layer.id);
      if (next && layer.nodeGraph && next.nodeGraph) rewrite(layer.nodeGraph, next.nodeGraph);
    }
  const definitions = source.project.nodeTypes ?? [];
  if (definitions.length !== types.length) throw Error('Asset custom nodes changed while importing.');
  for (let i = 0; i < definitions.length; i++) rewrite(definitions[i].body, types[i].body);
}

/** Remap instance-local motion and exposed properties after all child rigs are cloned. */
export function remapAssetInstances(source: AssetDocument, imported: Map<string, Layer>) {
  for (const scene of Object.values(source.project.scenes)) {
    for (const original of scene.layers) {
      if (!original.localMotion?.length && !original.overrides?.length) continue;
      const instance = imported.get(original.id);
      // Root scenes may contain layers outside the selected envelope.
      if (!instance) continue;
      const child = original.child && source.project.scenes[original.child];
      if (!child || original.type !== 'comp') throw Error('Asset instance child is missing.');
      const target = (id: string) => {
        const old = child.layers.find((layer) => layer.id === id),
          next = imported.get(id);
        if (!old || !next) throw Error('Asset instance target is missing.');
        return { old, next };
      };
      const rigMaps = (old: Layer, next: Layer) => {
        const a = old.skeleton,
          b = next.skeleton;
        if (
          !a ||
          !b ||
          a.bones.length !== b.bones.length ||
          (a.magnets?.length ?? 0) !== (b.magnets?.length ?? 0) ||
          (a.surfaces?.length ?? 0) !== (b.surfaces?.length ?? 0)
        )
          throw Error('Asset instance rig is missing.');
        const bones = new Map(a.bones.map((bone, i) => [bone.id, b.bones[i].id]));
        const magnets = new Map((a.magnets ?? []).map((magnet, i) => [magnet.id, b.magnets![i].id]));
        const surfaces = new Map((a.surfaces ?? []).map((surface, i) => [surface.id, b.surfaces![i].id]));
        const channels = new Map<string, string>();
        for (const [before, after] of bones)
          for (const axis of ['turn', 'x', 'y', 'trim'])
            channels.set(`j2_${before}_${axis}`, `j2_${after}_${axis}`);
        for (const [before, after] of magnets)
          for (const axis of ['x', 'y', 'gain', 'on'])
            channels.set(`j2_m_${before}_${axis}`, `j2_m_${after}_${axis}`);
        return { bones, magnets, surfaces, channels };
      };
      for (const motion of instance.localMotion ?? []) {
        const { old, next } = target(motion.layer),
          maps = rigMaps(old, next);
        motion.layer = next.id;
        motion.channels = Object.fromEntries(
          Object.entries(motion.channels).map(([key, slot]) => {
            if (!instance.props[slot] || !old.props[key])
              throw Error('Asset instance motion channel is missing.');
            const mapped = maps.channels.get(key) ?? key;
            if (!next.props[mapped]) throw Error('Asset instance motion channel is missing.');
            return [mapped, slot];
          })
        );
        if (motion.plants)
          motion.plants = motion.plants.map((id) => {
            const mapped = maps.magnets.get(id);
            if (!mapped) throw Error('Asset instance magnet is missing.');
            return mapped;
          });
        for (const weight of motion.weights) {
          const surface = maps.surfaces.get(weight.id);
          if (!surface) throw Error('Asset instance surface is missing.');
          weight.id = surface;
          for (const key of weight.keys) {
            const bone = maps.bones.get(key.bone);
            if (!bone) throw Error('Asset instance weight bone is missing.');
            key.bone = bone;
          }
        }
      }
      for (const override of instance.overrides ?? []) {
        const { old, next } = target(override.id);
        if (!instance.props[override.key]) throw Error('Asset instance override track is missing.');
        if (old.skeleton && next.skeleton)
          override.k = rigMaps(old, next).channels.get(override.k) ?? override.k;
        override.id = next.id;
      }
    }
  }
}

/** Give every imported layer a fresh ID and update all permitted references. */
export function simpleAssetScene(
  data: AssetDocument,
  makeId = uid,
  mediaIds = new Map<string, string>(),
  materialIds = new Map<string, string>(),
  sceneIds = new Map<string, string>(),
  typeIds = new Map<string, string>(),
  allocatedLayerIds?: Map<string, string>
): Scene {
  const source = data.project.scenes[data.alpha0Asset.scene];
  if (!source) throw Error('This asset contains unsupported mixer sidechain dependencies.');
  const selected = source.layers.filter((l) => data.alpha0Asset.included.includes(l.id));
  assertSimpleAsset(selected, sceneIds.size > 0);
  const media = new Map(data.project.media.map((item) => [item.id, item]));
  for (const layer of selected) {
    if (layer.src && !matchingMedia(layer.type, media.get(layer.src)?.type))
      throw Error('Asset media type does not match its layer.');
    if (
      layer.type === 'comp' &&
      (!layer.child ||
        !sceneIds.has(layer.child) ||
        (layer.src && media.get(layer.src)?.scene !== layer.child))
    )
      throw Error('Asset composition reference is missing or mismatched.');
    if (layer.reel?.takes?.some((id) => !matchingMedia(layer.type, media.get(id)?.type)))
      throw Error('Asset recording take has the wrong media type.');
    if (layer.photo?.asset && media.get(layer.photo.asset)?.type !== 'image')
      throw Error('Asset photo source must be an image.');
  }
  const scene = makeScene(source.name, source.w, source.h, source.fps, source.n);
  scene.start = source.start;
  scene.work = [...source.work];
  scene.markers = structuredClone(source.markers);
  scene.layers = structuredClone(selected);
  const ids = new Map(
    scene.layers.map((l) => {
      const id = allocatedLayerIds ? allocatedLayerIds.get(l.id) : makeId();
      if (!id) throw Error('Asset layer ID was not allocated.');
      return [l.id, id];
    })
  );
  if (new Set(ids.values()).size !== ids.size) throw Error('Could not allocate unique asset IDs');
  const mixer = assetMixer(source, new Set(selected.map((layer) => layer.id)), true).strips;
  const laneIds = new Map<string, string>([
    ['master', 'master'],
    ['room', 'room'],
    ['echo', 'echo'],
  ]);
  const lane = (id: string) => {
    if (!laneIds.has(id)) laneIds.set(id, ids.get(id) ?? makeId());
    return laneIds.get(id)!;
  };
  for (const strip of mixer ?? []) {
    lane(strip.id);
    if (strip.route) lane(strip.route);
    if (strip.duck) lane(strip.duck.source);
    for (const key of Object.keys(strip.sends ?? {})) lane(key);
  }
  for (const layer of scene.layers) if (layer.reel?.lane) lane(layer.reel.lane);
  const boneMaps = new Map<string, Map<string, string>>();
  const magnetMaps = new Map<string, Map<string, string>>();
  const symbolMaps = new Map<string, Map<string, string>>();
  const controls = new Map<string, Map<string, string>>();
  for (const layer of scene.layers) {
    const original = selected.find((item) => item.id === layer.id)!;
    layer.pins ??= [];
    const oldIds = [...layer.fx, ...layer.masks, ...layer.pins, ...(layer.reel?.rack ?? [])].map(
      (item) => item.id
    );
    if (new Set(oldIds).size !== oldIds.length) throw Error('Duplicate asset effect, mask or pin IDs.');
    for (const item of [...layer.fx, ...layer.masks, ...layer.pins, ...(layer.reel?.rack ?? [])])
      item.id = makeId();
    const names = assetControlMap(original, layer);
    if (layer.skeleton) {
      const bones = new Map(layer.skeleton.bones.map((bone) => [bone.id, makeId()]));
      boneMaps.set(layer.id, bones);
      const magnets = new Map((layer.skeleton.magnets ?? []).map((magnet) => [magnet.id, makeId()]));
      magnetMaps.set(layer.id, magnets);
      symbolMaps.set(
        layer.id,
        new Map((layer.skeleton.symbols ?? []).map((symbol) => [symbol.id, makeId()]))
      );
      for (const [oldId, newId] of bones)
        for (const axis of ['turn', 'x', 'y', 'trim'])
          names.set(`j2_${oldId}_${axis}`, `j2_${newId}_${axis}`);
      for (const [oldId, newId] of magnets)
        for (const axis of ['x', 'y', 'gain', 'on'])
          names.set(`j2_m_${oldId}_${axis}`, `j2_m_${newId}_${axis}`);
    }
    const keys = Object.keys(layer.props).map((key) => names.get(key) ?? key);
    if (new Set(keys).size !== keys.length) throw Error('Ambiguous asset property channels.');
    controls.set(layer.id, names);
  }
  const map = (id?: string) => (id ? ids.get(id) : undefined);
  if (source.character) {
    scene.character = structuredClone(source.character);
    for (const control of scene.character.controls) {
      if (control.target?.id) {
        const original = control.target.id;
        const id = ids.get(original);
        if (!id) throw Error('Asset character control references a missing layer.');
        control.target.channel =
          controls.get(original)?.get(control.target.channel) ?? control.target.channel;
        control.target.id = id;
      }
      for (const action of control.actions ?? []) {
        const remap = (id: string) => {
          const mapped = ids.get(id);
          if (!mapped) throw Error('Asset character rule references a missing layer.');
          return mapped;
        };
        if (action.show) action.show = action.show.map(remap);
        if (action.hide) action.hide = action.hide.map(remap);
        if (action.target) {
          const old = action.target.id;
          action.target.channel = controls.get(old)?.get(action.target.channel) ?? action.target.channel;
          action.target.id = remap(old);
        }
      }
      for (const state of control.states)
        state.ids = state.ids.map((id) => {
          const mapped = ids.get(id);
          if (!mapped) throw Error('Asset character control references a missing layer.');
          return mapped;
        });
    }
  }
  for (const l of scene.layers) {
    const oldLayerId = l.id;
    const boneIds = boneMaps.get(oldLayerId),
      names = controls.get(oldLayerId);
    if (l.skeleton && boneIds) {
      for (const bone of l.skeleton.bones) {
        bone.id = boneIds.get(bone.id)!;
        if (bone.parent) bone.parent = boneIds.get(bone.parent)!;
      }
      for (const weight of l.skeleton.weights ?? []) weight.bone = boneIds.get(weight.bone)!;
      for (const magnet of l.skeleton.magnets ?? []) {
        magnet.id = magnetMaps.get(oldLayerId)!.get(magnet.id)!;
        magnet.bone = boneIds.get(magnet.bone)!;
        if (magnet.follow) magnet.follow = boneIds.get(magnet.follow)!;
        magnet.group = magnet.group.map((id) => boneIds.get(id)!);
      }
      for (const face of l.skeleton.face ?? []) face.bone = boneIds.get(face.bone)!;
      const symbols = symbolMaps.get(oldLayerId)!;
      for (const symbol of l.skeleton.symbols ?? []) {
        symbol.id = symbols.get(symbol.id)!;
        symbol.layer = ids.get(symbol.layer)!;
      }
      for (const part of l.skeleton.parts ?? []) {
        part.layer = ids.get(part.layer)!;
        part.bone = boneIds.get(part.bone)!;
        if (part.symbol) part.symbol = symbols.get(part.symbol)!;
        if (part.texture) {
          const mapped = mediaIds.get(part.texture.asset);
          if (!mapped || media.get(part.texture.asset)?.type !== 'image')
            throw Error('Asset rig texture is missing.');
          part.texture.asset = mapped;
        }
      }
      for (const surface of l.skeleton.surfaces ?? []) {
        surface.id = makeId();
        if (surface.layer) surface.layer = ids.get(surface.layer)!;
        if (surface.symbol) surface.symbol = symbols.get(surface.symbol)!;
        for (const key of surface.keys) key.bone = boneIds.get(key.bone)!;
      }
      for (const view of l.skeleton.views ?? []) {
        view.id = makeId();
        view.values = Object.fromEntries(
          Object.entries(view.values).map(([key, value]) => [names?.get(key) ?? key, value])
        );
        view.hidden = view.hidden.map((id) => ids.get(id)!);
        view.swaps = Object.fromEntries(
          Object.entries(view.swaps).map(([layer, symbol]) => [ids.get(layer)!, symbols.get(symbol)!])
        );
      }
      for (const pose of l.skeleton.poses ?? []) {
        pose.id = makeId();
        pose.values = Object.fromEntries(
          Object.entries(pose.values).map(([key, value]) => [names?.get(key) ?? key, value])
        );
      }
    }
    l.props = Object.fromEntries(
      Object.entries(l.props).map(([key, track]) => [names?.get(key) ?? key, track])
    );
    if (l.show) l.show = l.show.map((key) => names?.get(key) ?? key);
    if (l.favs) l.favs = l.favs.map((key) => names?.get(key) ?? key);
    if (l.reveal) l.reveal = names?.get(l.reveal) ?? l.reveal;
    l.id = ids.get(oldLayerId)!;
    if (l.socket2) {
      const joint = l.parent && boneMaps.get(l.parent)?.get(l.socket2);
      if (!joint) throw Error('Asset rig socket is missing its parent bone.');
      l.socket2 = joint;
    }
    if (l.child) {
      const child = sceneIds.get(l.child);
      if (!child) throw Error('Asset composition scene is missing.');
      l.child = child;
    }
    if (l.src) {
      const sourceId = mediaIds.get(l.src);
      if (!sourceId) throw Error('Asset image reference is missing');
      l.src = sourceId;
    }
    if (l.photo?.asset) {
      const sourceId = mediaIds.get(l.photo.asset);
      if (!sourceId) throw Error('Asset photo reference is missing');
      l.photo.asset = sourceId;
    }
    if (l.reel) {
      if (l.reel.lane) l.reel.lane = lane(l.reel.lane);
      if (l.reel.pair) l.reel.pair = ids.get(l.reel.pair)!;
      if (l.reel.cut) l.reel.cut.from = ids.get(l.reel.cut.from)!;
      if (l.reel.react) {
        l.reel.react.source = ids.get(l.reel.react.source)!;
        l.reel.react.key = names?.get(l.reel.react.key) ?? l.reel.react.key;
      }
      if (l.reel.takes)
        l.reel.takes = l.reel.takes.map((id) => {
          const mapped = mediaIds.get(id);
          if (!mapped) throw Error('Asset recording take is missing.');
          return mapped;
        });
      if (l.reel.takeStarts)
        l.reel.takeStarts = Object.fromEntries(
          Object.entries(l.reel.takeStarts).map(([id, value]) => {
            const mapped = mediaIds.get(id);
            if (!mapped) throw Error('Asset recording take is missing.');
            return [mapped, value];
          })
        );
    }
    if (l.nodeGraph) remapLocalGraph(l.nodeGraph, makeId, ids, typeIds);
    if (l.surface) {
      const id = materialIds.get(l.surface.id);
      if (!id) throw Error('Asset material reference is missing.');
      l.surface.id = id;
      if (l.surface.light) l.surface.light = ids.get(l.surface.light)!;
    }
    if (l.drawGroup?.paint) l.drawGroup.paint = ids.get(l.drawGroup.paint)!;
    for (const key of ['folder', 'parent', 'matte', 'target'] as const) if (l[key]) l[key] = map(l[key]);
    for (const track of Object.values(l.props))
      for (const t of trackChain(track))
        if (t.link?.id) {
          const oldTarget = t.link.id;
          t.link.k = controls.get(oldTarget)?.get(t.link.k) ?? t.link.k;
          t.link.id = ids.get(oldTarget)!;
        }
  }
  scene.markers = scene.markers
    .filter((m) => !m.layer || ids.has(m.layer))
    .map((m) => ({ ...m, id: makeId(), ...(m.layer ? { layer: map(m.layer) } : {}) }));
  if (mixer)
    scene.mix = mixer.map((strip) => ({
      ...structuredClone(strip),
      id: lane(strip.id),
      ...(strip.route ? { route: lane(strip.route) } : {}),
      ...(strip.duck ? { duck: { ...strip.duck, source: lane(strip.duck.source) } } : {}),
      ...(strip.sends
        ? { sends: Object.fromEntries(Object.entries(strip.sends).map(([id, value]) => [lane(id), value])) }
        : {}),
      ...(strip.rack ? { rack: strip.rack.map((unit) => ({ ...structuredClone(unit), id: makeId() })) } : {}),
    }));
  if (source.guides !== undefined) scene.guides = source.guides.map((guide) => ({ ...guide, id: makeId() }));
  scene.notes = structuredClone(source.notes);
  if (source.desk !== undefined) scene.desk = structuredClone(source.desk);
  if (source.views !== undefined)
    scene.views = source.views.map((view) => ({ ...structuredClone(view), id: makeId() }));
  if (source.space !== undefined) scene.space = structuredClone(source.space);
  if (source.libraryOnly !== undefined) scene.libraryOnly = source.libraryOnly;
  scene.id = sceneIds.get(data.alpha0Asset.scene) ?? makeId();
  return scene;
}
