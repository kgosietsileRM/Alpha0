import { makeScene, newProject } from '@/model/factory';
import { uid } from '@/model/math';
import { materialInputs, type Material } from '@/surface/model';
import type { NodeGraph } from '@/nodes/types';
import { validSkeleton } from '@/puppet/check';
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
]);
const scalarGraphKinds = new Set(['value', 'math', 'mix', 'clamp']);

function graphLayerRefs(graph: NodeGraph): string[] {
  const refs: string[] = [];
  for (const node of graph.nodes) {
    if (!layerGraphKinds.has(node.kind)) continue;
    const ref = node.values.layer;
    if (ref !== undefined && typeof ref !== 'string') throw Error('Invalid graph layer reference.');
    if (ref) refs.push(ref);
  }
  return refs;
}

/** Fail closed for node kinds whose project dependencies are not handled. */
function assertLocalGraph(graph: NodeGraph) {
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.links)) throw Error('Invalid asset node graph');
  const ids = new Set(graph.nodes.map((node) => node.id));
  if (
    ids.size !== graph.nodes.length ||
    graph.nodes.some(
      (node) =>
        (!scalarGraphKinds.has(node.kind) && !layerGraphKinds.has(node.kind)) ||
        node.component ||
        node.av ||
        node.clipFx ||
        node.slots
    )
  )
    throw Error('This asset contains node graph dependencies that are not supported yet.');
  if (
    graph.links.some((link) => !ids.has(link.from) || !ids.has(link.to)) ||
    graph.frames?.some((frame) => frame.members.some((id) => !ids.has(id))) ||
    graph.notes?.some((note) => note.anchor && !ids.has(note.anchor))
  )
    throw Error('Asset node graph contains missing references.');
}

function remapLocalGraph(graph: NodeGraph, makeId: () => string, layerIds: Map<string, string>) {
  assertLocalGraph(graph);
  const ids = new Map(graph.nodes.map((node) => [node.id, makeId()]));
  for (const node of graph.nodes) {
    node.id = ids.get(node.id)!;
    if (layerGraphKinds.has(node.kind) && node.values.layer) {
      const mapped = layerIds.get(String(node.values.layer));
      if (!mapped) throw Error('Asset graph layer is missing.');
      node.values.layer = mapped;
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
export function assertSimpleAsset(layers: Layer[]) {
  const ids = new Set(layers.map((l) => l.id));
  if (ids.size !== layers.length) throw Error('Duplicate layer IDs in asset');
  const fail = () => {
    throw Error(
      'This asset contains media, rigs, nodes, expressions or external dependencies that are not supported yet.'
    );
  };
  for (const l of layers) {
    if (
      !['shape', 'solid', 'text', 'group', 'null', 'image', 'audio', 'video', 'drawing', 'vector'].includes(
        l.type
      ) ||
      (l.src && !['image', 'audio', 'video'].includes(l.type)) ||
      (['image', 'audio', 'video'].includes(l.type) && !l.src) ||
      l.child ||
      l.pluginDependency ||
      l.space ||
      l.localMotion?.length ||
      l.light2 ||
      l.reel ||
      l.layout ||
      l.plane ||
      l.placement ||
      l.sample ||
      l.timeLink ||
      l.overrides?.length ||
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
      ...l.fx.map((fx) => fx.light),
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
function materialReferences(material: Material): { images: string[]; layers: string[] } {
  const images: string[] = [],
    layers: string[] = [];
  for (const input of materialInputs(material)) {
    if (['Composition', 'Artwork'].includes(input.src))
      throw Error('Material composition and artwork sources are not supported for assets yet.');
    if (input.ref) {
      if (input.src === 'Image') images.push(input.ref);
      else if (input.src === 'Layer') layers.push(input.ref);
      else throw Error('Unsupported material source reference.');
    } else if (input.src === 'Image' || input.src === 'Layer') throw Error('Material source is missing.');
    for (const dab of input.paint ?? []) {
      if (dab.ref) {
        if (dab.tip !== 'Image') throw Error('Unsupported material paint reference.');
        images.push(dab.ref);
      } else if (dab.tip === 'Image') throw Error('Material paint image is missing.');
    }
  }
  return { images, layers };
}

/** Allocate fresh material IDs and rewrite their image references. */
export function simpleAssetMaterials(
  data: AssetDocument,
  materialIds: Map<string, string>,
  mediaIds: Map<string, string>,
  layerIds = new Map<string, string>()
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
    material.id = id;
    for (const input of materialInputs(material)) {
      if (input.ref) {
        const mapped = input.src === 'Layer' ? layerIds.get(input.ref) : mediaIds.get(input.ref);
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

/** Retain only the selected layers and their group members, never unrelated project data. */
export function simpleAssetDocument(
  source: ProjectFile,
  sceneId: string,
  selected: string[],
  options: { preserveCharacter?: boolean } = {}
): AssetDocument {
  let full = assetDocument(source, sceneId, selected);
  const sc = full.project.scenes[sceneId];
  const included = new Set(full.alpha0Asset.included);
  for (;;) {
    const pending: string[] = [];
    for (const layer of sc.layers) {
      if (!included.has(layer.id)) continue;
      if (layer.nodeGraph) {
        assertLocalGraph(layer.nodeGraph);
        for (const ref of graphLayerRefs(layer.nodeGraph)) if (!included.has(ref)) pending.push(ref);
      }
      if (layer.skeleton)
        for (const ref of rigLayerRefs(layer.skeleton)) if (!included.has(ref)) pending.push(ref);
      if (!layer.surface?.id) continue;
      const matches = source.project.materials?.filter((m) => m.id === layer.surface!.id) ?? [];
      if (matches.length !== 1) throw Error('Asset material is missing or duplicated.');
      for (const ref of materialReferences(matches[0]).layers) if (!included.has(ref)) pending.push(ref);
    }
    if (!pending.length) break;
    if (pending.some((id) => !sc.layers.some((layer) => layer.id === id)))
      throw Error('Asset referenced layer is missing.');
    for (const id of assetDocument(source, sceneId, [...new Set(pending)]).alpha0Asset.included)
      included.add(id);
  }
  full.alpha0Asset.included = sc.layers.filter((layer) => included.has(layer.id)).map((layer) => layer.id);
  const layers = sc.layers.filter((l) => included.has(l.id));
  assertSimpleAsset(layers);
  const project = newProject();
  const scene = makeScene(sc.name, sc.w, sc.h, sc.fps, sc.n);
  scene.id = 'main';
  scene.start = sc.start;
  scene.work = [...sc.work];
  scene.layers = structuredClone(layers);
  if (options.preserveCharacter && sc.character) {
    for (const control of sc.character.controls) {
      if (
        (control.target?.id && !included.has(control.target.id)) ||
        control.states.some((state) => state.ids.some((id) => !included.has(id)))
      )
        throw Error('Asset character controls reference a missing layer.');
    }
    scene.character = structuredClone(sc.character);
  }
  scene.markers = structuredClone(
    sc.markers.filter((m) => m.layer && full.alpha0Asset.included.includes(m.layer))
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
    ...layers.flatMap((layer) => [layer.src, layer.photo?.asset]).filter((id): id is string => !!id),
    ...materials.flatMap((material) => materialReferences(material).images),
    ...layers.flatMap((layer) => (layer.skeleton ? rigImageRefs(layer.skeleton) : [])),
  ]);
  for (const id of refs) {
    const item = source.project.media.find((m) => m.id === id);
    if (!item || !['image', 'audio', 'video'].includes(item.type) || item.scene || item.builtin || item.proxy)
      throw Error('Only local image, audio and video sources are currently supported for this asset.');
    if (layers.some((layer) => layer.src === id && layer.type !== item.type))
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

/** Give every imported layer a fresh ID and update all permitted references. */
export function simpleAssetScene(
  data: AssetDocument,
  makeId = uid,
  mediaIds = new Map<string, string>(),
  materialIds = new Map<string, string>()
): Scene {
  const source = data.project.scenes[data.alpha0Asset.scene];
  const selected = source.layers.filter((l) => data.alpha0Asset.included.includes(l.id));
  assertSimpleAsset(selected);
  const media = new Map(data.project.media.map((item) => [item.id, item]));
  for (const layer of selected) {
    if (layer.src && media.get(layer.src)?.type !== layer.type)
      throw Error('Asset media type does not match its layer.');
    if (layer.photo?.asset && media.get(layer.photo.asset)?.type !== 'image')
      throw Error('Asset photo source must be an image.');
  }
  const scene = makeScene(source.name, source.w, source.h, source.fps, source.n);
  scene.start = source.start;
  scene.work = [...source.work];
  scene.markers = structuredClone(source.markers);
  scene.layers = structuredClone(selected);
  const ids = new Map(scene.layers.map((l) => [l.id, makeId()]));
  if (new Set(ids.values()).size !== ids.size) throw Error('Could not allocate unique asset IDs');
  const boneMaps = new Map<string, Map<string, string>>();
  const magnetMaps = new Map<string, Map<string, string>>();
  const symbolMaps = new Map<string, Map<string, string>>();
  const controls = new Map<string, Map<string, string>>();
  for (const layer of scene.layers)
    if (layer.skeleton) {
      const bones = new Map(layer.skeleton.bones.map((bone) => [bone.id, makeId()]));
      boneMaps.set(layer.id, bones);
      const magnets = new Map((layer.skeleton.magnets ?? []).map((magnet) => [magnet.id, makeId()]));
      magnetMaps.set(layer.id, magnets);
      symbolMaps.set(
        layer.id,
        new Map((layer.skeleton.symbols ?? []).map((symbol) => [symbol.id, makeId()]))
      );
      const names = new Map<string, string>();
      for (const [oldId, newId] of bones)
        for (const axis of ['turn', 'x', 'y', 'trim'])
          names.set(`j2_${oldId}_${axis}`, `j2_${newId}_${axis}`);
      for (const [oldId, newId] of magnets)
        for (const axis of ['x', 'y', 'gain', 'on'])
          names.set(`j2_m_${oldId}_${axis}`, `j2_m_${newId}_${axis}`);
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
      l.props = Object.fromEntries(
        Object.entries(l.props).map(([key, track]) => [names?.get(key) ?? key, track])
      );
      if (l.show) l.show = l.show.map((key) => names?.get(key) ?? key);
      if (l.favs) l.favs = l.favs.map((key) => names?.get(key) ?? key);
      if (l.reveal) l.reveal = names?.get(l.reveal) ?? l.reveal;
    }
    l.id = ids.get(oldLayerId)!;
    if (l.socket2) {
      const joint = l.parent && boneMaps.get(l.parent)?.get(l.socket2);
      if (!joint) throw Error('Asset rig socket is missing its parent bone.');
      l.socket2 = joint;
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
    if (l.nodeGraph) remapLocalGraph(l.nodeGraph, makeId, ids);
    if (l.surface) {
      const id = materialIds.get(l.surface.id);
      if (!id) throw Error('Asset material reference is missing.');
      l.surface.id = id;
      if (l.surface.light) l.surface.light = ids.get(l.surface.light)!;
    }
    if (l.drawGroup?.paint) l.drawGroup.paint = ids.get(l.drawGroup.paint)!;
    for (const key of ['folder', 'parent', 'matte', 'target'] as const) if (l[key]) l[key] = map(l[key]);
    for (const fx of l.fx) if (fx.light) fx.light = map(fx.light);
    for (const track of Object.values(l.props))
      for (const t of trackChain(track))
        if (t.link?.id) {
          const oldTarget = t.link.id;
          t.link.k = controls.get(oldTarget)?.get(t.link.k) ?? t.link.k;
          t.link.id = ids.get(oldTarget)!;
        }
  }
  scene.markers = scene.markers
    .filter((m) => m.layer && ids.has(m.layer))
    .map((m) => ({ ...m, id: makeId(), layer: map(m.layer) }));
  scene.notes = {};
  scene.id = makeId();
  return scene;
}
