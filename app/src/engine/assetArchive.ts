import type { Layer, MediaItem, Project, Scene } from '@/model/types';
import type { NodeGraph, NodeType } from '@/nodes/types';
import type { Material } from '@/surface/model';
import { copy, uid } from '@/model/math';
import { remapArt } from '@/puppet/author';
import {
  CONTAINER_LIMIT,
  MAX_CONTAINER_ENTRIES,
  decodeStoredZip,
  encodeStoredZip,
  toBase64,
  dataUrlParts,
  type StoredEntry,
} from './archiveContainer';

/** Portable asset document. Shared app-wide libraries (node types, poses and
 * materials actually used by the exported scene) travel inside the archive. */
export type AssetDocument = Pick<Project, 'kinetic' | 'media' | 'scenes'> & {
  materials?: Material[];
  nodeTypes?: NodeType[];
  poses?: Project['poses'];
};

export interface OmittedDependency {
  id: string;
  name: string;
  type: string;
  reason: 'linked' | 'missing' | 'unsupported';
}

export interface AssetManifest {
  format: 'alpha0/asset';
  version: 1;
  name: string;
  savedAt: number;
  rootSceneId: string;
  document: AssetDocument;
  files: { id: string; path: string; mime: string; bytes: number }[];
  omitted: OmittedDependency[];
}

export interface DecodedAsset {
  manifest: AssetManifest;
  files: Record<string, string>;
  omitted: OmittedDependency[];
}

function materialRefs(material: Material, add: (id: string | undefined) => void) {
  for (const map of Object.values(material.maps ?? {})) {
    const visit = (source: { ref?: string; paint?: { ref?: string }[]; mask?: { ref?: string } } | undefined) => {
      if (!source) return;
      add(source.ref);
      for (const dab of source.paint ?? []) add(dab.ref);
      add(source.mask?.ref);
    };
    visit(map);
    for (const layer of map.layers ?? []) visit(layer);
  }
}

/** Dependency closure rooted at one or more scenes. Entire scenes travel so
 * relationships wholly inside a scene never become dangling references. */
export function collectAssetDependencies(
  project: Project,
  rootSceneIds: string[]
): {
  scenes: Record<string, Scene>;
  sceneIds: Set<string>;
  mediaIds: Set<string>;
  materialIds: Set<string>;
  nodeTypes: NodeType[];
  poses: Project['poses'];
} {
  const sceneIds = new Set<string>(),
    sceneQueue: string[] = [],
    mediaIds = new Set<string>(),
    mediaQueue: string[] = [],
    materialIds = new Set<string>(),
    materialQueue: string[] = [],
    nodeTypeIds = new Set<string>(),
    nodeTypeQueue: string[] = [],
    layerIds = new Set<string>(),
    types = new Map((project.nodeTypes ?? []).map((type) => [type.id, type]));
  const addScene = (id: string | undefined) => {
      if (!id || sceneIds.has(id) || !project.scenes[id]) return;
      sceneIds.add(id);
      sceneQueue.push(id);
    },
    addMedia = (id: string | undefined) => {
      if (!id || mediaIds.has(id) || !project.media.some((m) => m.id === id)) return;
      mediaIds.add(id);
      mediaQueue.push(id);
    },
    addMaterial = (id: string | undefined) => {
      if (!id || materialIds.has(id) || !project.materials?.some((m) => m.id === id)) return;
      materialIds.add(id);
      materialQueue.push(id);
    },
    addType = (id: string | undefined) => {
      if (!id || nodeTypeIds.has(id) || !types.has(id)) return;
      nodeTypeIds.add(id);
      nodeTypeQueue.push(id);
    },
    scanGraph = (graph: NodeGraph | undefined) => {
      for (const node of graph?.nodes ?? []) {
        if (node.component?.id) addType(node.component.id);
        const material = node.values?.material;
        if (typeof material === 'string' && material) addMaterial(material);
      }
    };
  for (const id of rootSceneIds) addScene(id);
  for (;;) {
    while (sceneQueue.length) {
      const scene = project.scenes[sceneQueue.pop()!];
      for (const layer of scene.layers ?? []) {
        layerIds.add(layer.id);
        addMedia(layer.src);
        addMedia(layer.photo?.asset);
        for (const take of layer.reel?.takes ?? []) addMedia(take);
        addMaterial(layer.surface?.id);
        addScene(layer.child);
        scanGraph(layer.nodeGraph);
      }
    }
    while (nodeTypeQueue.length) {
      const type = types.get(nodeTypeQueue.pop()!);
      if (type) scanGraph(type.body);
    }
    while (materialQueue.length) {
      const id = materialQueue.pop(),
        material = project.materials!.find((m) => m.id === id);
      if (material) materialRefs(material, addMedia);
    }
    while (mediaQueue.length) {
      const id = mediaQueue.pop(),
        item = project.media.find((m) => m.id === id);
      if (!item) continue;
      addMedia(item.proxy);
      addScene(item.scene);
    }
    if (!sceneQueue.length && !nodeTypeQueue.length && !materialQueue.length && !mediaQueue.length)
      break;
  }
  const scenes: Record<string, Scene> = {};
  for (const id of sceneIds) scenes[id] = project.scenes[id];
  const retainedPoses: Project['poses'] = {};
  for (const [id, list] of Object.entries(project.poses ?? {}))
    if (layerIds.has(id)) retainedPoses[id] = copy(list);
  return {
    scenes,
    sceneIds,
    mediaIds,
    materialIds,
    nodeTypes: (project.nodeTypes ?? []).filter((type) => nodeTypeIds.has(type.id)),
    poses: retainedPoses,
  };
}

export function buildAssetArchive(
  project: Project,
  rootSceneIds: string[],
  files: Record<string, string>,
  name = project.name
): { bytes: Uint8Array<ArrayBuffer>; manifest: AssetManifest; omitted: OmittedDependency[] } {
  const roots = rootSceneIds.filter((id) => project.scenes[id]);
  if (!roots.length) throw Error('Choose a scene to export as an asset');
  const closure = collectAssetDependencies(project, roots),
    omitted: OmittedDependency[] = [],
    media: MediaItem[] = [],
    manifestFiles: AssetManifest['files'] = [],
    entries: StoredEntry[] = [];
  let index = 0;
  for (const item of project.media) {
    if (!closure.mediaIds.has(item.id)) continue;
    media.push(copy(item));
    if (item.builtin || item.scene) continue;
    const url = files[item.id];
    if (!url) {
      omitted.push({
        id: item.id,
        name: item.name,
        type: item.type,
        reason: item.linked ? 'linked' : 'missing',
      });
      continue;
    }
    const { mime, data } = dataUrlParts(String(url), 'asset media');
    const path = `media/${index++}`;
    manifestFiles.push({ id: item.id, path, mime, bytes: data.length });
    entries.push({ name: path, data });
  }
  const materials = (project.materials ?? []).filter((m) => closure.materialIds.has(m.id)).map(copy),
    nodeTypes = closure.nodeTypes,
    poses: Project['poses'] = {};
  for (const [id, list] of Object.entries(closure.poses))
    if (closure.sceneIds.size && list?.length) poses[id] = list;
  const document: AssetDocument = {
    kinetic: 1,
    media,
    scenes: copy(closure.scenes),
    ...(materials.length ? { materials } : {}),
    ...(nodeTypes.length ? { nodeTypes } : {}),
    ...(Object.keys(poses).length ? { poses } : {}),
  };
  const manifest: AssetManifest = {
    format: 'alpha0/asset',
    version: 1,
    name: name.trim() || 'Untitled asset',
    savedAt: Date.now(),
    rootSceneId: roots[0],
    document,
    files: manifestFiles,
    omitted,
  };
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  if (manifestBytes.length > CONTAINER_LIMIT) throw Error('Asset manifest exceeds the 128 MiB limit');
  const bytes = encodeStoredZip([{ name: 'manifest.json', data: manifestBytes }, ...entries]);
  return { bytes, manifest, omitted };
}

export function decodeAssetArchive(bytes: Uint8Array): DecodedAsset {
  const zip = decodeStoredZip(bytes),
    raw = zip['manifest.json'];
  if (!raw) throw Error('Asset archive is missing its manifest');
  let manifest: AssetManifest;
  try {
    manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw), (key, value) =>
      ['__proto__', 'prototype', 'constructor'].includes(key) ? undefined : value
    ) as AssetManifest;
  } catch {
    throw Error('Asset manifest is not valid JSON');
  }
  if (
    !manifest ||
    manifest.format !== 'alpha0/asset' ||
    manifest.version !== 1 ||
    typeof manifest.name !== 'string' ||
    typeof manifest.rootSceneId !== 'string' ||
    !manifest.document ||
    !Array.isArray(manifest.document.media) ||
    !manifest.document.scenes ||
    !Array.isArray(manifest.files) ||
    !Array.isArray(manifest.omitted ?? [])
  )
    throw Error('Unsupported asset archive manifest');
  if (!Object.hasOwn(manifest.document.scenes, manifest.rootSceneId)) throw Error('Asset root scene is missing');
  if (manifest.files.length > MAX_CONTAINER_ENTRIES) throw Error('Too many asset files');
  const expected = new Set(['manifest.json']),
    ids = new Set<string>(),
    files: Record<string, string> = Object.create(null);
  for (const item of manifest.files) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      !item.id ||
      typeof item.path !== 'string' ||
      typeof item.mime !== 'string' ||
      !/^[\w.+-]+\/[\w.+-]+$/.test(item.mime) ||
      !Number.isInteger(item.bytes) ||
      item.bytes < 0 ||
      item.bytes > CONTAINER_LIMIT ||
      ids.has(item.id) ||
      expected.has(item.path)
    )
      throw Error('Invalid asset file table');
    const data = zip[item.path];
    if (!data || data.length !== item.bytes) throw Error('Asset media is missing or truncated');
    expected.add(item.path);
    ids.add(item.id);
    files[item.id] = `data:${item.mime};base64,${toBase64(data)}`;
  }
  if (Object.keys(zip).some((name) => !expected.has(name)) || Object.keys(zip).length !== expected.size)
    throw Error('Asset archive contains undeclared entries');
  return { manifest, files, omitted: manifest.omitted ?? [] };
}

interface RemapMaps {
  scenes: Map<string, string>;
  layers: Map<string, string>;
  media: Map<string, string>;
  materials: Map<string, string>;
  nodeTypes: Map<string, string>;
  layerIds: Set<string>;
  mediaIds: Set<string>;
  materialIds: Set<string>;
}

function freshMap(ids: Iterable<string>, used: Set<string>, keep?: (id: string) => boolean): Map<string, string> {
  const map = new Map<string, string>();
  for (const id of ids) {
    if (!id || map.has(id)) continue;
    if (keep?.(id)) {
      map.set(id, id);
      continue;
    }
    let next = uid();
    while (used.has(next) || map.has(next)) next = uid();
    // Avoid colliding with any source ID that another map will allocate.
    used.add(next);
    map.set(id, next);
  }
  return map;
}

function remapNodeGraph(graph: NodeGraph, maps: RemapMaps) {
  const nodes = new Map<string, string>();
  for (const node of graph.nodes ?? []) {
    if (!node?.id || nodes.has(node.id)) continue;
    let next = uid();
    while (maps.layerIds.has(next) || [...nodes.values()].includes(next)) next = uid();
    nodes.set(node.id, next);
  }
  for (const node of graph.nodes ?? []) {
    const next = nodes.get(node.id);
    if (next) node.id = next;
    if (node.component) node.component.id = maps.nodeTypes.get(node.component.id) ?? uid();
    if (node.av?.clip) node.av.clip = maps.layers.get(node.av.clip) ?? node.av.clip;
    if (node.clipFx?.layer) node.clipFx.layer = maps.layers.get(node.clipFx.layer) ?? node.clipFx.layer;
    const inputs = node.component?.inputs ?? [];
    for (const [key, value] of Object.entries(node.values ?? {})) {
      if (typeof value !== 'string') continue;
      const type = inputs.find((input) => input.id === key)?.type;
      if (type === 'layer' || /layer$/i.test(key)) {
        const mapped = maps.layers.get(value);
        if (mapped) node.values[key] = mapped;
        else delete node.values[key];
      } else if (type === 'image' || type === 'audio') {
        const mapped = maps.media.get(value);
        if (mapped) node.values[key] = mapped;
        else delete node.values[key];
      } else if (key === 'material' || /material$/i.test(key)) {
        const mapped = maps.materials.get(value);
        if (mapped) node.values[key] = mapped;
        else delete node.values[key];
      } else if (key === 'clip' || key === 'target') {
        const mapped = maps.layers.get(value) ?? maps.media.get(value);
        if (mapped) node.values[key] = mapped;
        else delete node.values[key];
      }
    }
  }
  for (const link of graph.links ?? []) {
    link.from = nodes.get(link.from) ?? link.from;
    link.to = nodes.get(link.to) ?? link.to;
  }
  for (const frame of graph.frames ?? []) {
    frame.id = uid();
    frame.members = (frame.members ?? []).map((id) => nodes.get(id)).filter((id): id is string => !!id);
  }
  for (const guide of graph.guides ?? []) guide.id = uid();
  for (const note of graph.notes ?? []) {
    note.id = uid();
    if (note.anchor) {
      const anchor = nodes.get(note.anchor);
      if (anchor) note.anchor = anchor;
      else delete note.anchor;
    }
  }
}

function remapTrack(track: { link?: { id: string } | null; bake?: { original?: { link?: { id: string } | null } | null } } | undefined, maps: RemapMaps) {
  if (!track) return;
  for (const t of [track, track.bake?.original]) {
    if (t?.link) {
      const mapped = maps.layers.get(t.link.id);
      if (mapped) t.link.id = mapped;
      else t.link = null;
    }
  }
}

function remapLayer(layer: Layer, maps: RemapMaps) {
  layer.id = maps.layers.get(layer.id) ?? layer.id;
  if (layer.src) layer.src = maps.media.get(layer.src) ?? '';
  if (layer.child) {
    const child = maps.scenes.get(layer.child);
    if (child) layer.child = child;
    else delete layer.child;
  }
  for (const key of ['parent', 'folder', 'matte', 'target'] as const) {
    const ref = layer[key];
    if (!ref) continue;
    const mapped = maps.layers.get(ref);
    if (mapped) layer[key] = mapped;
    else delete layer[key];
  }
  if (layer.placement?.guide) {
    const mapped = maps.layers.get(layer.placement.guide);
    if (mapped) layer.placement.guide = mapped;
  }
  if (layer.drawGroup?.paint) {
    const mapped = maps.layers.get(layer.drawGroup.paint);
    if (mapped) layer.drawGroup.paint = mapped;
    else delete layer.drawGroup.paint;
  }
  if (layer.socket2) {
    const mapped = maps.layers.get(layer.socket2);
    if (mapped) layer.socket2 = mapped;
    else delete layer.socket2;
  }
  for (const override of layer.overrides ?? []) {
    const mapped = maps.layers.get(override.id);
    if (mapped) override.id = mapped;
  }
  if (layer.surface) {
    layer.surface.id = maps.materials.get(layer.surface.id) ?? '';
    if (layer.surface.light) {
      const mapped = maps.layers.get(layer.surface.light);
      if (mapped) layer.surface.light = mapped;
      else delete layer.surface.light;
    }
  }
  if (layer.photo?.asset) {
    const mapped = maps.media.get(layer.photo.asset);
    if (mapped) layer.photo.asset = mapped;
    else delete layer.photo.asset;
  }
  if (layer.skeleton) remapArt(layer.skeleton, (id) => maps.layers.get(id));
  for (const motion of layer.localMotion ?? []) {
    const mapped = maps.layers.get(motion.layer);
    if (mapped) motion.layer = mapped;
  }
  for (const fx of layer.fx ?? []) {
    if (!fx.light) continue;
    const mapped = maps.layers.get(fx.light);
    if (mapped) fx.light = mapped;
    else delete fx.light;
  }
  for (const k of ['target', 'ikTarget', 'pole', 'focusTarget'] as const) {
    const ref = layer.space?.[k];
    if (!ref) continue;
    const mapped = maps.layers.get(ref);
    if (mapped) layer.space![k] = mapped;
    else delete layer.space![k];
  }
  for (const chain of layer.space?.chains ?? []) {
    const target = maps.layers.get(chain.target);
    if (target) chain.target = target;
    if (chain.pole) {
      const pole = maps.layers.get(chain.pole);
      if (pole) chain.pole = pole;
      else delete chain.pole;
    }
  }
  if (layer.reel) {
    const reel = layer.reel;
    if (reel.lane && maps.layers.has(reel.lane)) reel.lane = maps.layers.get(reel.lane)!;
    if (reel.pair) {
      const mapped = maps.layers.get(reel.pair);
      if (mapped) reel.pair = mapped;
      else delete reel.pair;
    }
    if (reel.cut) {
      const mapped = maps.layers.get(reel.cut.from);
      if (mapped) reel.cut.from = mapped;
      else delete reel.cut;
    }
    if (reel.react) {
      const mapped = maps.layers.get(reel.react.source);
      if (mapped) reel.react.source = mapped;
      else delete reel.react;
    }
    if (reel.takes) {
      reel.takes = reel.takes.map((id) => maps.media.get(id) ?? id);
      if (reel.takeStarts) {
        const next: Record<string, number> = {};
        for (const [id, value] of Object.entries(reel.takeStarts)) next[maps.media.get(id) ?? id] = value;
        reel.takeStarts = next;
      }
    }
  }
  for (const track of Object.values(layer.props ?? {})) remapTrack(track, maps);
  if (layer.nodeGraph) remapNodeGraph(layer.nodeGraph, maps);
}

/** Import a decoded asset, allocating collision-safe IDs and remapping every
 * stored reference. Root scene(s) stay inactive reusable compositions. */
export function importAssetArchive(
  target: Project,
  archive: DecodedAsset,
  options: { libraryOnly?: boolean } = {}
): { media: MediaItem[]; mediaIds: string[]; sceneIds: string[]; rootSceneIds: string[] } {
  const source = copy(archive.manifest.document),
    used = new Set<string>();
  for (const item of target.media ?? []) used.add(item.id);
  for (const scene of Object.values(target.scenes ?? {})) {
    used.add(scene.id);
    for (const layer of scene.layers ?? []) used.add(layer.id);
  }
  for (const material of target.materials ?? []) used.add(material.id);
  for (const type of target.nodeTypes ?? []) used.add(type.id);
  for (const key of Object.keys(target.poses ?? {})) used.add(key);
  for (const list of Object.values(target.poses ?? {}))
    for (const pose of list ?? []) used.add(pose.id);
  for (const item of source.media) used.add(item.id);
  for (const scene of Object.values(source.scenes)) {
    used.add(scene.id);
    for (const layer of scene.layers ?? []) used.add(layer.id);
  }
  for (const material of source.materials ?? []) used.add(material.id);
  for (const type of source.nodeTypes ?? []) used.add(type.id);

  const sceneIds = Object.keys(source.scenes),
    mediaIds = source.media.map((m) => m.id),
    materialIds = (source.materials ?? []).map((m) => m.id),
    nodeTypeIds = (source.nodeTypes ?? []).map((t) => t.id);
  const builtins = new Set(source.media.filter((m) => m.builtin).map((m) => m.id));
  const maps: RemapMaps = {
    scenes: freshMap(sceneIds, used),
    layers: freshMap(
      Object.values(source.scenes).flatMap((scene) => scene.layers.map((layer) => layer.id)),
      used
    ),
    media: freshMap(mediaIds, used, (id) => builtins.has(id)),
    materials: freshMap(materialIds, used),
    nodeTypes: freshMap(nodeTypeIds, used),
    layerIds: new Set(),
    mediaIds: new Set(),
    materialIds: new Set(),
  };
  for (const id of maps.layers.values()) maps.layerIds.add(id);
  for (const id of maps.media.values()) maps.mediaIds.add(id);
  for (const id of maps.materials.values()) maps.materialIds.add(id);

  // Node type definitions first, then media/materials (shared by scenes).
  for (const type of source.nodeTypes ?? []) {
    const mapped = maps.nodeTypes.get(type.id);
    if (mapped) type.id = mapped;
    for (const port of type.inputs ?? []) {
      if (port.type !== 'layer' || typeof port.initial !== 'string' || !port.initial) continue;
      const layer = maps.layers.get(port.initial);
      if (layer) port.initial = layer;
      else delete port.initial;
    }
    remapNodeGraph(type.body, maps);
  }
  const targetMediaIds = new Set(target.media.map((m) => m.id)),
    importedMedia: MediaItem[] = [];
  for (const item of source.media) {
    const mapped = maps.media.get(item.id) ?? item.id;
    item.id = mapped;
    if (item.scene) item.scene = maps.scenes.get(item.scene) ?? item.scene;
    if (item.proxy) {
      const proxy = maps.media.get(item.proxy);
      if (proxy) item.proxy = proxy;
      else delete item.proxy;
    }
    if (item.builtin && targetMediaIds.has(item.id)) continue;
    targetMediaIds.add(item.id);
    importedMedia.push(item);
  }
  const importedMaterials: Material[] = [];
  for (const material of source.materials ?? []) {
    const mapped = maps.materials.get(material.id);
    if (mapped) material.id = mapped;
    for (const map of Object.values(material.maps ?? {})) {
      const visit = (node: { ref?: string; paint?: { ref?: string }[]; mask?: { ref?: string } } | undefined) => {
        if (!node) return;
        const mapRef = (holder: { ref?: string }) => {
          if (!holder.ref) return;
          const mapped = maps.media.get(holder.ref);
          if (mapped) holder.ref = mapped;
          else delete holder.ref;
        };
        mapRef(node);
        for (const dab of node.paint ?? []) mapRef(dab);
        if (node.mask) mapRef(node.mask);
      };
      visit(map);
      for (const layer of map.layers ?? []) visit(layer);
    }
    importedMaterials.push(material);
  }

  // Remap poses before scenes (pose library references layer IDs).
  const importedPoses: Project['poses'] = {};
  for (const [layerId, list] of Object.entries(source.poses ?? {})) {
    const mappedLayer = maps.layers.get(layerId) ?? layerId;
    importedPoses[mappedLayer] = (list ?? []).map((pose) => ({
      ...pose,
      id: uid(),
      channels: { ...(pose.channels ?? {}) },
    }));
  }

  const importedScenes: Scene[] = [];
  for (const original of Object.values(source.scenes)) {
    const scene = original;
    scene.id = maps.scenes.get(scene.id) ?? scene.id;
    if (options.libraryOnly) scene.libraryOnly = true;
    for (const layer of scene.layers ?? []) remapLayer(layer, maps);
    for (const marker of scene.markers ?? [])
      if (marker.layer && maps.layers.has(marker.layer)) marker.layer = maps.layers.get(marker.layer)!;
    if (scene.character) {
      for (const control of scene.character.controls ?? []) {
        for (const state of control.states ?? [])
          state.ids = (state.ids ?? []).map((id) => maps.layers.get(id) ?? id);
        if (control.target?.id && maps.layers.has(control.target.id))
          control.target.id = maps.layers.get(control.target.id)!;
      }
    }
    if (scene.mix) {
      const stripMap = new Map<string, string>();
      for (const strip of scene.mix) stripMap.set(strip.id, maps.layers.get(strip.id) ?? strip.id);
      for (const strip of scene.mix) {
        strip.id = stripMap.get(strip.id) ?? strip.id;
        if (strip.route) strip.route = stripMap.get(strip.route) ?? strip.route;
        if (strip.sends) {
          const next: Record<string, number> = {};
          for (const [id, value] of Object.entries(strip.sends)) next[stripMap.get(id) ?? id] = value;
          strip.sends = next;
        }
        if (strip.duck?.source) strip.duck.source = stripMap.get(strip.duck.source) ?? strip.duck.source;
      }
    }
    importedScenes.push(scene);
  }

  // Commit only after the entire archive has been remapped successfully.
  Object.assign(target.scenes, Object.fromEntries(importedScenes.map((scene) => [scene.id, scene])));
  target.media.push(...importedMedia);
  if (source.nodeTypes?.length) {
    target.nodeTypes ??= [];
    target.nodeTypes.push(...source.nodeTypes);
  }
  if (importedMaterials.length) {
    target.materials ??= [];
    target.materials.push(...importedMaterials);
  }
  target.poses ??= {};
  for (const [id, list] of Object.entries(importedPoses)) {
    target.poses[id] ??= [];
    target.poses[id].push(...list);
  }

  const rootSceneIds = [maps.scenes.get(archive.manifest.rootSceneId) ?? archive.manifest.rootSceneId].filter(Boolean),
    roots: string[] = [],
    media: MediaItem[] = [];
  for (const sceneId of rootSceneIds) {
    const scene = target.scenes[sceneId];
    if (!scene) continue;
    let id = uid();
    while (targetMediaIds.has(id) || target.media.some((item) => item.id === id)) id = uid();
    const comp: MediaItem = {
      id,
      type: 'comp',
      name: archive.manifest.name,
      scene: sceneId,
      w: scene.w,
      h: scene.h,
      duration: scene.n / scene.fps,
    };
    target.media.push(comp);
    media.push(comp);
    roots.push(id);
  }
  const importedSceneIds = importedScenes.map((scene) => scene.id);
  return { media, mediaIds: importedMedia.map((m) => m.id), sceneIds: importedSceneIds, rootSceneIds: roots };
}
