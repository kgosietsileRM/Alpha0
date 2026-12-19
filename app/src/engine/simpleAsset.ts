import { makeScene, newProject } from '@/model/factory';
import { uid } from '@/model/math';
import type { Layer, ProjectFile, Scene } from '@/model/types';
import { assetDocument, type AssetDocument } from './assetArchive';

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
      !['shape', 'solid', 'text', 'group', 'null', 'image', 'drawing', 'vector'].includes(l.type) ||
      (l.src && l.type !== 'image') ||
      (l.type === 'image' && !l.src) ||
      l.child ||
      l.nodeGraph ||
      l.pluginDependency ||
      l.space ||
      l.skeleton ||
      l.localMotion?.length ||
      l.surface ||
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
    for (const ref of [l.folder, l.parent, l.matte, l.target]) if (ref && !ids.has(ref)) fail();
    for (const track of Object.values(l.props))
      for (const t of [track, track.bake?.original]) {
        if (t?.expr || (t?.link?.id && !ids.has(t.link.id))) fail();
      }
  }
}

/** Retain only the selected layers and their group members, never unrelated project data. */
export function simpleAssetDocument(source: ProjectFile, sceneId: string, selected: string[]): AssetDocument {
  const full = assetDocument(source, sceneId, selected);
  const sc = full.project.scenes[sceneId];
  const layers = sc.layers.filter((l) => full.alpha0Asset.included.includes(l.id));
  assertSimpleAsset(layers);
  const project = newProject();
  const scene = makeScene(sc.name, sc.w, sc.h, sc.fps, sc.n);
  scene.id = 'main';
  scene.start = sc.start;
  scene.work = [...sc.work];
  scene.layers = structuredClone(layers);
  scene.markers = structuredClone(
    sc.markers.filter((m) => m.layer && full.alpha0Asset.included.includes(m.layer))
  );
  project.scenes = { main: scene };
  const refs = new Set(
    layers.flatMap((layer) => [layer.src, layer.photo?.asset]).filter((id): id is string => !!id)
  );
  for (const id of refs) {
    const item = source.project.media.find((m) => m.id === id);
    if (!item || item.type !== 'image' || item.scene || item.builtin || item.proxy)
      throw Error('Only local image sources are currently supported for this asset.');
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
  mediaIds = new Map<string, string>()
): Scene {
  const source = data.project.scenes[data.alpha0Asset.scene];
  const selected = source.layers.filter((l) => data.alpha0Asset.included.includes(l.id));
  assertSimpleAsset(selected);
  const scene = makeScene(source.name, source.w, source.h, source.fps, source.n);
  scene.start = source.start;
  scene.work = [...source.work];
  scene.markers = structuredClone(source.markers);
  scene.layers = structuredClone(selected);
  const ids = new Map(scene.layers.map((l) => [l.id, makeId()]));
  if (new Set(ids.values()).size !== ids.size) throw Error('Could not allocate unique asset IDs');
  const map = (id?: string) => (id ? ids.get(id) : undefined);
  for (const l of scene.layers) {
    l.id = ids.get(l.id)!;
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
    if (l.drawGroup?.paint) l.drawGroup.paint = ids.get(l.drawGroup.paint)!;
    for (const key of ['folder', 'parent', 'matte', 'target'] as const) if (l[key]) l[key] = map(l[key]);
    for (const track of Object.values(l.props))
      for (const t of [track, track.bake?.original]) if (t?.link?.id) t.link.id = ids.get(t.link.id)!;
  }
  scene.markers = scene.markers
    .filter((m) => m.layer && ids.has(m.layer))
    .map((m) => ({ ...m, id: makeId(), layer: map(m.layer) }));
  scene.notes = {};
  scene.id = makeId();
  return scene;
}
