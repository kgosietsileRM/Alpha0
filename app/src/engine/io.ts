import { flushDrafts } from '@/state/drafts';
import { encodeProjectArchive, decodeProjectArchive } from './projectArchive';
import { confirmProjectTransition } from './projectGuard';
import {
  chooseDestination,
  chooseProjectToOpen,
  downloadDestination,
  readProjectAt,
  writeProjectDestination,
  writeDestination,
  destinationResultMessage,
  type Destination,
} from './saveFile';
import { useAlpha, isAlphaMode, type AlphaMode } from '@/alpha/state';
import { materialInputs } from '@/surface/model';
import { snapshot, restore, type Named } from '@/studio/arrangement';
import { surfaceIssue } from '@/surface/model';
import { settings } from '@/studio/settings';
import { clearPlayers } from '@/reel/players';
import { placeVideo, missingPrompt } from '@/reel/Place';
import { sourceLength } from '@/reel/ops';
import { reelIssue } from '@/reel/guard';
import { rigError } from '@/puppet/check';
import { validObject, validDesk, validDrawing } from '@/art/validate';
import { clearSession } from '@/art/pixel/surface';
import { validInk } from '@/ink/validate';
import { MAX_FRAMES } from '@/timeline/duration';
import { validDefinitions, syncInstance } from '@/flat/assets';
import { validSkeleton } from '@/flat/rig';
import { validAngles } from '@/space/angles';
import { hasGraphShot } from '@/space/stageLink';
import { decode3, mainFormat, pack3, assets, releaseModel } from '@/space/assets';
import { validateSpace, modes } from '@/space/data';
import { upgradePaint } from '@/nodes/appearance';
import { syncTypes } from '@/nodes/modules';
import { $ } from '@/app/dom';
import { say } from '@/app/overlays';
import { refresh, workLayout } from '@/app/workspace';
import { layerFromMedia } from '@/commands/edit';
import { confirmDialog, confirmAction } from '@/components/Fields';
import { getAudio } from '@/engine/audio';
import { decodeStudioPCM, importedWaveSource } from '@/engine/nativeAudio';
import { fileData, invalidate, loadImg, paintPreview, renderScene, sources } from '@/engine/compositor';
import { renderTask } from '@/engine/export';
import { thumbURLs } from '@/engine/thumbnails';
import { pause } from '@/engine/transport';
import { type Source } from '@/engine/types';
import { FX, types } from '@/model/constants';
import { effectBlends, fxControls } from '@/model/finishing';
import type { Effect, Layer, PropertyTrack } from '@/model/types';
import { uid } from '@/model/math';
import { type LayerType, type MediaItem, type Project, type ProjectFile } from '@/model/types';
import { L, media, scene } from '@/state/access';
import { editor, patchUI, readUI, useEditor, workingProject } from '@/state/editor';
import { mutate } from '@/state/history';
import {
  getRecentSnapshot,
  rememberExistingProject,
  rememberRecentProject,
  saveRecentProjectSnapshot,
} from '@/state/recentProjects';
import { getProjectTemplateSnapshot, rememberProjectTemplate } from '@/state/projectTemplates';
import { encodeProjectContainer } from './archiveContainer';
import { defaults, type EditorUI } from '@/state/view';

/* Project transport, media handling, local recovery, and client-side renders. */
export let db: IDBDatabase | null = null;

let autoTimer: number | undefined;
export const EMBED_MB = 12;
const local = new Map<string, string>();
function freeLocal(id: string) {
  const url = local.get(id);
  if (url) URL.revokeObjectURL(url);
  local.delete(id);
}
let relinkID: string | null = null;
export function setRelink(id: string | null) {
  relinkID = id;
}

export function clearSaveTimer() {
  clearTimeout(autoTimer);
}
export const canRecord = () =>
  typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;
export function bundle(): ProjectFile {
  const issue = rigError(workingProject()) ?? reelIssue(workingProject()) ?? surfaceIssue(workingProject());
  if (issue) throw Error(issue);
  let ids = new Set(
    workingProject()
      .media.filter((m) => !m.linked)
      .map((m) => m.id)
  );
  return {
    project: workingProject(),
    files: Object.fromEntries(Object.entries(fileData).filter(([k]) => ids.has(k))),
    time: Date.now(),
    scene: readUI().scene,
    frame: readUI().frame,
    mode: (() => {
      const page = useAlpha.getState().page;
      return page === 'Home' ? undefined : page;
    })(),
  };
}

/** A source can retain raw bytes even when the current runtime cannot decode it. */
function unreadableMedia(item: MediaItem): boolean {
  if (item.builtin || item.scene) return false;
  if (item.type === 'model') return !assets.has(item.id);
  return ['image', 'audio', 'video'].includes(item.type) && !sources[item.id];
}

/** Snapshot linked sources while they are still accessible. Missing sources remain explicit. */
export async function packageProject(): Promise<{ data: ProjectFile; missing: string[] }> {
  const data = structuredClone(bundle());
  const missing: string[] = [];
  for (const m of data.project.media) {
    if (m.builtin || m.scene) continue;
    if (m.linked && local.has(m.id)) {
      try {
        const response = await fetch(local.get(m.id)!);
        if (!response.ok) throw Error('Linked source unavailable');
        const blob = await response.blob();
        data.files[m.id] = await asData(new File([blob], m.name, { type: m.linked.mime || blob.type }));
        delete m.linked;
      } catch {
        /* reported below */
      }
    }
    if (!data.files[m.id] || unreadableMedia(m)) missing.push(m.name);
  }
  return { data, missing };
}

export async function projectArchiveBlob(): Promise<{ blob: Blob; data: ProjectFile } | null> {
  const { data, missing } = await packageProject();
  if (
    missing.length &&
    !(await confirmAction(
      'Missing project media',
      `${missing.length} source(s) are missing or unreadable: ${missing.slice(0, 5).join(', ')}. Save an incomplete archive?`,
      'Save incomplete'
    ))
  )
    return null;
  const bytes = await encodeProjectArchive(data);
  return { blob: new Blob([bytes], { type: 'application/zip' }), data };
}

/** Export the supported self-contained layer subset; unsupported data is never discarded. */
export async function exportSelectedAsset(): Promise<void> {
  const selected = [...readUI().sel],
    sceneId = readUI().scene;
  const name = scene().layers.find((l) => selected.includes(l.id))?.name || 'Asset';
  await exportAssetLayers(sceneId, selected, name);
}

/** Export the composition represented by a library item, not the active selection. */
export async function exportLibraryAsset(id: string): Promise<void> {
  const item = workingProject().media.find((m) => m.id === id);
  const source = item?.scene && workingProject().scenes[item.scene];
  if (!item || !source) return void say('Only composition assets can be exported as .aa0.', 'Info');
  await exportAssetLayers(
    source.id,
    source.layers.map((layer) => layer.id),
    item.name,
    true
  );
}

async function exportAssetLayers(
  sceneId: string,
  selected: string[],
  assetName: string,
  preserveCharacter = false
): Promise<void> {
  if (editor().pending) return void say('Finish the current edit before exporting.', 'Info');
  const revision = editor().revision,
    projectId = workingProject().uid;
  try {
    if (!selected.length) throw Error('Select one or more layers first.');
    const name = safeName(assetName) + '.aa0';
    const target = await chooseDestination(name, 'aa0', 'application/zip', 'Alpha0 asset');
    if (!target) return;
    if (workingProject().uid !== projectId || editor().revision !== revision || editor().pending) {
      say('The project changed while choosing a destination. Please export again.', 'Info');
      return;
    }
    const { simpleAssetDocument } = await import('./simpleAsset');
    const { encodeAssetArchive } = await import('./assetArchive');
    const doc = simpleAssetDocument(bundle(), sceneId, selected, {
      preserveCharacter,
      preserveSceneMarkers: preserveCharacter,
      preserveSceneMetadata: preserveCharacter,
    });
    const missing: string[] = [];
    for (const item of doc.project.media) {
      if (item.type === 'comp') continue;
      if (item.linked && local.has(item.id)) {
        try {
          const response = await fetch(local.get(item.id)!);
          if (!response.ok) throw Error('Source unavailable');
          const blob = await response.blob();
          doc.files[item.id] = await asData(
            new File([blob], item.name, { type: item.linked.mime || blob.type })
          );
          delete item.linked;
        } catch {
          /* warn below */
        }
      }
      if (!doc.files[item.id] || unreadableMedia(item)) missing.push(item.name);
    }
    if (
      missing.length &&
      !(await confirmAction(
        'Missing asset media',
        `${missing.length} source(s) are missing or unreadable: ${missing.slice(0, 5).join(', ')}. Export an incomplete asset?`,
        'Export incomplete'
      ))
    )
      return;
    const bytes = await encodeAssetArchive(doc);
    if (workingProject().uid !== projectId || editor().revision !== revision || editor().pending) {
      say('The project changed while preparing the asset. Please export again.', 'Info');
      return;
    }
    const result = await writeDestination(target, new Blob([bytes], { type: 'application/zip' }));
    if (result !== 'cancelled') say(destinationResultMessage(target, result, 'Asset exported'), 'FileDown');
  } catch (error) {
    say('Could not export asset: ' + (error instanceof Error ? error.message : String(error)), 'CircleAlert');
  }
}

export async function importAssetFile(file: File): Promise<boolean> {
  if (editor().pending) {
    say('Finish the current edit before importing.', 'Info');
    return false;
  }
  const revision = editor().revision,
    projectId = workingProject().uid,
    currentScene = readUI().scene;
  const staged: string[] = [],
    installed: string[] = [];
  let importedSceneId: string | undefined;
  const cleanup = (ids: string[]) => {
    for (const id of ids) {
      releaseModel(id);
      delete sources[id];
      delete fileData[id];
      delete thumbURLs[id];
    }
  };
  try {
    if (file.size > 128 * 1024 * 1024) throw Error('Asset archive exceeds the 128 MiB limit');
    const { decodeAssetArchive } = await import('./assetArchive');
    const {
      simpleAssetScene,
      simpleAssetMaterials,
      remapAssetInstances,
      assetMaterialScenes,
      remapAssetPoseChannels,
      simpleAssetNodeTypes,
      assetGraphDependencies,
      remapAssetGraphChannels,
    } = await import('./simpleAsset');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let data: Awaited<ReturnType<typeof decodeAssetArchive>>;
    try {
      data = await decodeAssetArchive(bytes);
    } catch (error) {
      // Earlier builds wrote a distinct scene-based archive. Only migrate its
      // supported subset; preserve explicit errors for incompatible content.
      const { decodeLegacyAsset } = await import('./legacyAsset');
      try {
        data = decodeLegacyAsset(bytes);
      } catch (legacyError) {
        if (legacyError instanceof Error && legacyError.message.includes('not supported')) throw legacyError;
        throw error;
      }
    }
    validateDoc(data.project);
    if (
      workingProject().uid !== projectId ||
      editor().revision !== revision ||
      editor().pending ||
      readUI().scene !== currentScene
    )
      throw Error('The project changed while importing. Please try again.');
    const project = workingProject();
    const taken = new Set([
      ...Object.keys(project.scenes),
      ...Object.keys(sources),
      ...Object.keys(fileData),
      ...local.keys(),
      ...assets.keys(),
      ...project.media.map((m) => m.id),
      ...(project.materials ?? []).map((m) => m.id),
      ...(project.nodeTypes ?? []).flatMap((type) => [
        type.id,
        ...type.body.nodes.map((node) => node.id),
        ...(type.body.frames ?? []).map((frame) => frame.id),
        ...(type.body.guides ?? []).map((guide) => guide.id),
        ...(type.body.notes ?? []).map((note) => note.id),
      ]),
      ...Object.values(project.scenes).flatMap((s) => [
        ...(s.views ?? []).map((view) => view.id),
        ...s.markers.map((marker) => marker.id),
        ...(s.mix ?? []).flatMap((strip) => [strip.id, ...(strip.rack ?? []).map((unit) => unit.id)]),
        ...s.layers.flatMap((l) => [
          l.id,
          ...l.fx.map((item) => item.id),
          ...l.masks.map((item) => item.id),
          ...(l.pins ?? []).map((item) => item.id),
          ...(l.reel?.rack ?? []).map((unit) => unit.id),
          ...(l.reel?.lane ? [l.reel.lane] : []),
          ...(l.skeleton?.bones ?? []).map((bone) => bone.id),
          ...(l.skeleton?.magnets ?? []).map((magnet) => magnet.id),
          ...(l.skeleton?.poses ?? []).map((pose) => pose.id),
          ...(l.skeleton?.symbols ?? []).map((symbol) => symbol.id),
          ...(l.skeleton?.surfaces ?? []).map((surface) => surface.id),
          ...(l.skeleton?.views ?? []).map((view) => view.id),
          ...(l.nodeGraph?.nodes ?? []).map((node) => node.id),
          ...(l.nodeGraph?.frames ?? []).map((frame) => frame.id),
          ...(l.nodeGraph?.guides ?? []).map((guide) => guide.id),
          ...(l.nodeGraph?.notes ?? []).map((note) => note.id),
        ]),
      ]),
    ]);
    const fresh = () => {
      let id;
      do {
        id = uid();
      } while (taken.has(id));
      taken.add(id);
      return id;
    };
    const mediaIds = new Map<string, string>();
    for (const item of data.project.media) {
      if (
        !['image', 'audio', 'video', 'comp'].includes(item.type) ||
        (item.type === 'comp' ? !item.scene : !!item.scene) ||
        item.builtin ||
        item.proxy ||
        mediaIds.has(item.id)
      )
        throw Error('This asset contains unsupported or duplicate media.');
      mediaIds.set(item.id, fresh());
    }
    const materialIds = new Map<string, string>();
    for (const material of data.project.materials ?? []) {
      if (materialIds.has(material.id)) throw Error('This asset contains duplicate materials.');
      materialIds.set(material.id, fresh());
    }
    const typeIds = new Map<string, string>();
    for (const type of data.project.nodeTypes ?? []) {
      if (typeIds.has(type.id)) throw Error('This asset contains duplicate custom node definitions.');
      typeIds.set(type.id, fresh());
    }
    const sceneIds = new Map<string, string>();
    const active = new Set<string>();
    const collectScenes = (id: string) => {
      if (active.has(id)) throw Error('Circular asset compositions are not supported.');
      if (sceneIds.has(id)) return;
      const scene = data.project.scenes[id];
      if (!scene || scene.id !== id) throw Error('Asset composition scene is missing.');
      sceneIds.set(id, fresh());
      active.add(id);
      const layers =
        id === data.alpha0Asset.scene
          ? scene.layers.filter((layer) => data.alpha0Asset.included.includes(layer.id))
          : scene.layers;
      for (const layer of layers) {
        if (layer.child) collectScenes(layer.child);
        if (layer.surface?.id) {
          const material = data.project.materials?.find((item) => item.id === layer.surface!.id);
          if (!material) throw Error('Asset material is missing.');
          for (const child of assetMaterialScenes(material)) collectScenes(child);
        }
      }
      active.delete(id);
    };
    collectScenes(data.alpha0Asset.scene);
    if (sceneIds.size !== Object.keys(data.project.scenes).length)
      throw Error('Asset contains unreferenced scenes.');
    const importedScenes: typeof project.scenes = {};
    const layerIds = new Map<string, string>();
    for (const [id] of sceneIds) {
      const source = data.project.scenes[id];
      const selected =
        id === data.alpha0Asset.scene
          ? source.layers.filter((layer) => data.alpha0Asset.included.includes(layer.id))
          : source.layers;
      const ids = new Set(selected.map((layer) => layer.id));
      for (const layer of selected) {
        if (layerIds.has(layer.id)) throw Error('Duplicate layer IDs across asset scenes.');
        layerIds.set(layer.id, fresh());
        if (
          layer.nodeGraph &&
          assetGraphDependencies(layer.nodeGraph, data.project.nodeTypes ?? []).some((ref) => !ids.has(ref))
        )
          throw Error('Asset custom node references a missing scene layer.');
      }
    }
    const importedTypes = simpleAssetNodeTypes(data, fresh, typeIds, layerIds);
    const importedLayers = new Map<string, Layer>();
    for (const [id] of sceneIds) {
      const source = data.project.scenes[id];
      const sourceLayers =
        id === data.alpha0Asset.scene
          ? source.layers.filter((layer) => data.alpha0Asset.included.includes(layer.id))
          : source.layers;
      const part = {
        ...data,
        alpha0Asset: { ...data.alpha0Asset, scene: id, included: sourceLayers.map((layer) => layer.id) },
      };
      const scene = simpleAssetScene(part, fresh, mediaIds, materialIds, sceneIds, typeIds, layerIds);
      for (let i = 0; i < sourceLayers.length; i++) {
        importedLayers.set(sourceLayers[i].id, scene.layers[i]);
      }
      importedScenes[scene.id] = scene;
    }
    remapAssetGraphChannels(data, importedLayers, importedTypes);
    remapAssetInstances(data, importedLayers);
    const imported = importedScenes[sceneIds.get(data.alpha0Asset.scene)!];
    const importedMaterials = simpleAssetMaterials(data, materialIds, mediaIds, layerIds, sceneIds);
    const importedPoses: typeof project.poses = {};
    const poseNames = new Set(Object.keys(project.poses));
    for (const [name, entries] of Object.entries(data.project.poses ?? {})) {
      let dest = name,
        suffix = 2;
      while (poseNames.has(dest)) dest = `${name} (imported ${suffix++})`;
      poseNames.add(dest);
      importedPoses[dest] = entries.map((pose) => {
        const id = layerIds.get(pose.id);
        if (!id) throw Error('Asset pose refers to a missing layer.');
        const old = Object.values(data.project.scenes)
          .flatMap((scene) => scene.layers)
          .find((layer) => layer.id === pose.id);
        const next = importedLayers.get(pose.id);
        if (!old || !next) throw Error('Asset pose layer is missing.');
        return { ...structuredClone(pose), id, channels: remapAssetPoseChannels(old, next, pose.channels) };
      });
    }
    importedSceneId = imported.id;
    const imageItems = data.project.media.map((m) => {
      const copy = { ...m, id: mediaIds.get(m.id)! };
      if (m.type === 'comp') {
        const scene = m.scene && sceneIds.get(m.scene);
        if (!scene) throw Error('Asset composition media references a missing scene.');
        copy.scene = scene;
      }
      if (data.files[m.id]) delete copy.linked;
      return copy;
    });
    let missing = 0;
    for (const item of data.project.media) {
      if (item.type === 'comp') continue;
      const packed = data.files[item.id];
      if (!packed) {
        missing++;
        continue;
      }
      const temp = fresh();
      staged.push(temp);
      try {
        await decodeMedia(temp, item.type, packed, undefined, false, mediaIds.get(item.id)!);
      } catch {
        fileData[temp] = packed;
        missing++;
      }
    }
    if (
      workingProject().uid !== projectId ||
      editor().revision !== revision ||
      editor().pending ||
      readUI().scene !== currentScene
    )
      throw Error('The project changed while importing. Please try again.');
    let stagedIndex = 0;
    for (const item of data.project.media) {
      if (item.type === 'comp' || !data.files[item.id]) continue;
      const temp = staged[stagedIndex++],
        id = mediaIds.get(item.id)!;
      if (sources[temp]) sources[id] = sources[temp];
      if (fileData[temp]) fileData[id] = fileData[temp];
      installed.push(id);
    }
    cleanup(staged);
    staged.length = 0;
    const mediaItem: MediaItem = {
      id: fresh(),
      type: 'comp',
      scene: imported.id,
      name: file.name.replace(/\.aa0$/i, '') || 'Asset',
      w: imported.w,
      h: imported.h,
    };
    mutate(() => {
      Object.assign(workingProject().scenes, importedScenes);
      workingProject().media.push(...imageItems, mediaItem);
      if (importedTypes.length) {
        workingProject().nodeTypes ??= [];
        workingProject().nodeTypes!.push(...importedTypes);
      }
      if (importedMaterials.length) {
        workingProject().materials ??= [];
        workingProject().materials!.push(...importedMaterials);
      }
      Object.assign(workingProject().poses, importedPoses);
      if (settings().assetImport === 'Place in scene') layerFromMedia(mediaItem, readUI().frame);
    }, 'Imported ' + mediaItem.name);
    if (!workingProject().scenes[imported.id]) {
      cleanup(installed);
      return false;
    }
    if (missing) say(`Imported asset with ${missing} offline media source(s). Use Relink.`, 'CircleAlert');
    return true;
  } catch (error) {
    cleanup(staged);
    if (importedSceneId && workingProject().scenes[importedSceneId]) {
      say(
        'Asset was imported, but the editor could not refresh. Please save and reopen the project.',
        'CircleAlert'
      );
      return true;
    }
    cleanup(installed);
    say('Could not import asset: ' + (error instanceof Error ? error.message : String(error)), 'CircleAlert');
    return false;
  }
}

function storeReady() {
  return new Promise<void>((res, rej) => {
    try {
      let a = indexedDB.open('kinetic-studio', 1);
      a.onupgradeneeded = () => a.result.createObjectStore('studio');
      a.onsuccess = () => {
        db = a.result;
        res();
      };
      a.onerror = () => rej(a.error);
      a.onblocked = () => rej();
    } catch (e) {
      rej(e);
    }
  });
}
interface Slots {
  artist: string;
  recovery: ProjectFile;
  backup: ProjectFile;
  shortcuts: EditorUI['shortcutMap'];
  inkPicks: EditorUI['inkPicks'];
  artPicks: EditorUI['artPicks'];
  layout: Partial<EditorUI> & { arrangement?: Named };
  preview: { key: string; rows: string[] } | null;
}

export function store<K extends keyof Slots>(key: K, value?: Slots[K]): Promise<Slots[K] | undefined> {
  if (!db) return Promise.reject(Error('Browser storage unavailable'));
  return new Promise((res, rej) => {
    const tx = db!.transaction('studio', value === undefined ? 'readonly' : 'readwrite');
    const op = tx.objectStore('studio');
    const req = value === undefined ? op.get(key) : op.put(value, key);
    let result: Slots[K] | undefined;
    req.onsuccess = () => {
      result = req.result;
    };
    req.onerror = () => rej(req.error);
    tx.oncomplete = () => res(result);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error ?? Error('Storage transaction aborted'));
  });
}

export function scheduleSave() {
  clearSaveTimer();
  if (!readUI().autosave) return;
  autoTimer = window.setTimeout(async () => {
    // Do not persist a provisional drag (including its temporary scene end).
    if (editor().pending) return scheduleSave();
    try {
      let doc = bundle();
      if (settings().backup) {
        const prev = await store('recovery');
        if (prev) await store('backup', prev).catch(() => {});
      }
      await store('recovery', doc);
      useEditor.setState({ savedAt: doc.time });
      patchUI({ saveFailed: false });
    } catch {
      patchUI({ saveFailed: true });
    }
  }, +settings().saveDelay * 1000);
}

export function saveWorkspace() {
  store('layout', {
    arrangement: snapshot('Quick save'),
    left: readUI().left,
    right: readUI().right,
    split: readUI().split,
    timelineOpen: readUI().timelineOpen,
    col: readUI().col,
    height: readUI().height,
    layout: readUI().layout,
    showWave: readUI().showWave,
    section: readUI().section,
    leftOpen: readUI().leftOpen,
    rightOpen: readUI().rightOpen,
    units: readUI().units,
    showMarkers: readUI().showMarkers,
    hideShy: readUI().hideShy,
  })
    .then(() => say('Workspace saved'))
    .catch(() => say('Browser storage is restricted. Open locally to save.', 'Info'));
}

export function restoreWorkspace() {
  store('layout')
    .then((a) => {
      if (!a) {
        say('Save a workspace first');
        return;
      }
      const { arrangement, ...base } = a;
      patchUI({ timelineOpen: defaults.timelineOpen, ...base, uiMode: 'studio', drawer: null });
      if (arrangement) {
        const { split, left, right } = restore(arrangement);
        patchUI({ split, left, right });
      }
      say('Workspace restored');
      workLayout();
      refresh();
    })
    .catch(() => say('No saved workspace in this browser'));
}

export async function recovery(load = false, earlier = false): Promise<boolean> {
  let data;
  try {
    if (!db) await storeReady();
    data = await store(earlier ? 'backup' : 'recovery');
    useEditor.setState({ savedAt: data?.time });
    if (!load) return false;
  } catch {
    if (load) say('This viewer blocks local recovery. Save a project file.', 'Info');
    return false;
  }
  if (!data?.project) {
    say('No recovery copy yet', 'Info');
    return false;
  }
  // The copy is the project already open (autosaved moments ago) — offering
  // to restore it over itself would just block the start page.
  if (data.project.uid && data.project.uid === useEditor.getState().project.uid) return false;
  confirmDialog(
    'Restore recovery copy',
    data.project.name + ' · ' + new Date(data.time).toLocaleString() + '. This replaces the current scene.',
    'Restore',
    () => {
      void confirmProjectTransition(saveProject).then(async (proceed) => {
        if (proceed && (await loadProject(data))) useEditor.setState({ dirty: true, savedAt: data?.time });
      });
    }
  );
  return true;
}

export function safeName(str: string) {
  return (
    str
      .replace(/[^\p{Letter}0-9.\-_ ]/gu, '')
      .trim()
      .replace(/\s+/g, '-') || 'Untitled'
  );
}

export function download(blob: Blob, name: string) {
  void (async () => {
    try {
      const target = await downloadDestination(name);
      if (!target) return;
      const result = await writeDestination(target, blob);
      if (result !== 'cancelled') say(destinationResultMessage(target, result), 'FileDown');
    } catch (error) {
      say(
        'Could not save file: ' + (error instanceof Error ? error.message : String(error)),
        'CircleAlert'
      );
    }
  })();
}

let projectSavePending = false;
/** Let the busy indicator paint before synchronous serialization blocks the thread. */
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
let projectFile: { uid: string; target: Exclude<Destination, { kind: 'download' }> } | undefined;
// Native dialog grants are session-scoped; never trust a path restored from storage.
const desktopRecent = new Map<string, Extract<Destination, { kind: 'desktop' }>>();
export async function saveProject(saveAs = false): Promise<boolean> {
  if (projectSavePending) return false;
  flushDrafts();
  if (editor().pending) {
    say('Finish or cancel the current edit before saving.', 'Info');
    return false;
  }
  projectSavePending = true;
  useEditor.setState({ fileBusy: 'save' });
  try {
    const issue = rigError(workingProject()) ?? reelIssue(workingProject()) ?? surfaceIssue(workingProject());
    if (issue) {
      say(issue, 'CircleAlert');
      return false;
    }
    // Capture the revision synchronously at click time (before any await):
    // edits made while the picker is open must trip the stale guard below.
    // The busy spinner paints during the picker wait; the archive itself
    // is packaged afterwards, so no yield is needed before this point.
    const revision = editor().revision,
      projectId = workingProject().uid;
    const target =
      !saveAs && projectFile?.uid === projectId
        ? projectFile.target
        : await chooseDestination(
            safeName(workingProject().name) + '.a0',
            'a0',
            'application/zip',
            'Alpha0 project'
          );
    if (!target) {
      say('Project was not saved. Choose Save project to try again.', 'Info');
      return false;
    }
    if (workingProject().uid !== projectId || editor().revision !== revision) {
      say('The project changed while choosing a destination. Please save again.', 'Info');
      return false;
    }
    if (target.kind === 'browser' && target.handle.queryPermission) {
      let permission = await target.handle.queryPermission({ mode: 'readwrite' });
      if (permission !== 'granted' && target.handle.requestPermission)
        permission = await target.handle.requestPermission({ mode: 'readwrite' });
      if (permission !== 'granted') {
        say('Permission to save was not granted. Use Save As to choose another file.', 'Info');
        return false;
      }
    }
    if (workingProject().uid !== projectId || editor().revision !== revision) return false;
    const packaged = await projectArchiveBlob();
    if (!packaged) return false;
    if (workingProject().uid !== projectId || editor().revision !== revision || editor().pending) {
      say('The project changed while preparing the archive. Please save again.', 'Info');
      return false;
    }
    const keepInAlpha0 = async () => {
      if (workingProject().uid !== projectId || editor().revision !== revision || editor().pending)
        throw Error('The project changed before its local copy could be saved.');
      await saveRecentProjectSnapshot(packaged.data, {
        dirty: false,
        thumbnail: renderProjectThumbnail(),
      });
    };
    const result =
      target.kind === 'download'
        ? await writeProjectDestination(target, packaged.blob, {
            keepInApp: keepInAlpha0,
            keepInAppLabel: 'Keep in Alpha0',
          })
        : await writeProjectDestination(target, packaged.blob);
    if (result === 'cancelled') {
      say('Project was not saved.', 'Info');
      return false;
    }
    const unchanged =
      workingProject().uid === projectId && editor().revision === revision && !editor().pending;
    if (result === 'kept') {
      if (saveAs && unchanged) projectFile = undefined;
      if (unchanged) useEditor.setState({ dirty: false, savedAt: Date.now() });
      say(destinationResultMessage(target, result, 'Project saved'), 'FileDown');
      return unchanged;
    }
    if (target.kind !== 'download' && unchanged) {
      projectFile = { uid: projectId, target };
      if (target.kind === 'desktop') desktopRecent.set(projectId, target);
      else desktopRecent.delete(projectId);
    } else if (saveAs && target.kind === 'download' && unchanged) projectFile = undefined;
    void rememberRecentProject(packaged.data, {
      handle: target.kind === 'browser' ? target.handle : undefined,
      dirty: false,
      thumbnail: renderProjectThumbnail(),
    });
    if (unchanged) useEditor.setState({ dirty: false, savedAt: Date.now() });
    const linked = packaged.data.project.media.filter((m) => m.linked).length;
    say(
      `${destinationResultMessage(target, result, 'Project saved')}${linked ? ` · Keep ${linked} linked ${linked === 1 ? 'file' : 'files'} separately` : ''}`,
      'FileDown'
    );
    return unchanged;
  } catch (error) {
    say('Could not save project: ' + (error instanceof Error ? error.message : String(error)), 'CircleAlert');
    return false;
  } finally {
    useEditor.setState({ fileBusy: undefined });
    projectSavePending = false;
  }
}

const THUMB_MAX = 320;
/** Render the root scene of the current project to a small JPEG data URL for
 * recent-project thumbnails. Never blocks the save path: failures fall back to
 * no thumbnail rather than an error. */
export function renderProjectThumbnail(): string | undefined {
  try {
    const project = workingProject();
    const sc = project.scenes[project.root];
    if (!sc) return undefined;
    const big = document.createElement('canvas');
    big.width = Math.max(1, Math.round(sc.w));
    big.height = Math.max(1, Math.round(sc.h));
    renderScene(big, sc, 0, { output: true });
    const scale = Math.min(1, THUMB_MAX / big.width, THUMB_MAX / big.height);
    const thumb = document.createElement('canvas');
    thumb.width = Math.max(1, Math.round(big.width * scale));
    thumb.height = Math.max(1, Math.round(big.height * scale));
    const ctx = thumb.getContext('2d')!;
    ctx.drawImage(big, 0, 0, thumb.width, thumb.height);
    return thumb.toDataURL('image/jpeg', 0.72);
  } catch {
    return undefined;
  }
}

function recentAssociation() {
  return {
    handle:
      projectFile?.uid === workingProject().uid && projectFile.target.kind === 'browser'
        ? projectFile.target.handle
        : undefined,
    dirty: editor().dirty,
    thumbnail: renderProjectThumbnail(),
  };
}

export function rememberCurrentProject() {
  try {
    const doc = bundle();
    void rememberRecentProject(doc, recentAssociation());
  } catch {
    // An invalid current draft cannot become a reopenable recent snapshot.
  }
}

export function preserveCurrentRecent(): Promise<void> {
  try {
    const doc = bundle();
    return rememberExistingProject(doc, recentAssociation());
  } catch {
    return Promise.resolve();
  }
}

export async function openStoredRecent(id: string): Promise<boolean> {
  if (!(await confirmProjectTransition(saveProject))) return false;
  await preserveCurrentRecent();
  const snapshot = await getRecentSnapshot(id);
  if (!snapshot) {
    say('The recent project snapshot is no longer available', 'CircleAlert');
    return false;
  }
  const loaded = await loadProject(snapshot.data, false);
  if (loaded) {
    const native = desktopRecent.get(workingProject().uid);
    if (snapshot.handle?.createWritable)
      projectFile = { uid: workingProject().uid, target: { kind: 'browser', handle: snapshot.handle } };
    else if (native) projectFile = { uid: workingProject().uid, target: native };
    useEditor.setState({ dirty: snapshot.dirty ?? true });
    void rememberRecentProject(snapshot.data, recentAssociation());
  }
  return loaded;
}

/** Save the current project as a template on this device (Start screen library). */
export async function saveTemplateOnDevice(): Promise<boolean> {
  try {
    const doc = bundle();
    const saved = await rememberProjectTemplate(doc, renderProjectThumbnail());
    if (saved) say(`Saved “${doc.project.name}” as a template on this device`, 'LayoutTemplate');
    return saved;
  } catch (error) {
    say(error instanceof Error ? error.message : 'Could not save the template', 'CircleAlert');
    return false;
  }
}

/** Open a saved template as a new project copy (fresh uid, like a .a0t file). */
export async function openStoredTemplate(id: string): Promise<boolean> {
  if (!(await confirmProjectTransition(saveProject))) return false;
  await preserveCurrentRecent();
  const snapshot = await getProjectTemplateSnapshot(id);
  if (!snapshot) {
    say('The template is no longer available', 'CircleAlert');
    return false;
  }
  const data = structuredClone(snapshot.data);
  data.project.uid = uid();
  const loaded = await loadProject(data, false);
  if (loaded) {
    useEditor.setState({ dirty: true });
    void rememberRecentProject(data, { dirty: true, thumbnail: renderProjectThumbnail() });
  }
  return loaded;
}

/** Download a saved template as a .a0t file. */
export async function exportStoredTemplate(id: string): Promise<boolean> {
  try {
    const snapshot = await getProjectTemplateSnapshot(id);
    if (!snapshot) {
      say('The template is no longer available', 'CircleAlert');
      return false;
    }
    const name = safeName(snapshot.data.project.name || 'Template') + '.a0t';
    const target = await downloadDestination(name);
    if (!target) return false;
    const result = await writeProjectDestination(
      target,
      new Blob([await encodeProjectContainer(snapshot.data, 'template')], { type: 'application/zip' })
    );
    if (result === 'cancelled') return false;
    say(destinationResultMessage(target, result, 'Template exported'), 'FileDown');
    return true;
  } catch (error) {
    say(error instanceof Error ? error.message : 'Could not export the template', 'CircleAlert');
    return false;
  }
}

async function asData(file: File) {
  return new Promise<string>((res, rej) => {
    let r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
}

function unpackAudio(url: string) {
  const text = atob(url.slice(url.indexOf(',') + 1)),
    data = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i);
  return data.buffer;
}
export async function decodeMedia(
  id: string,
  type: LayerType,
  url: string,
  file?: File,
  studio = false,
  playbackId = id
) {
  const info: Source = {};
  if (type === 'model') {
    if (!assets.has(id) || fileData[id] !== url) await decode3(id, url);
    fileData[id] = url;
    sources[id] = info;
    delete thumbURLs[id];
    return info;
  }
  if (!file && !/^data:(?:image|audio|video|application\/octet-stream)/.test(url))
    throw Error('Unsupported source');
  if (type === 'image') {
    const el = await loadImg(url);
    info.img = el;
    info.w = el.naturalWidth;
    info.h = el.naturalHeight;
  }
  if (type === 'video') {
    const el = document.createElement('video');
    el.preload = 'auto';
    el.muted = true;
    el.playsInline = true;
    await new Promise((res, rej) => {
      el.onloadeddata = res;
      el.onerror = () => rej(Error('Unsupported video codec'));
      el.src = url;
      el.load();
    });
    if (!el.videoWidth || !el.videoHeight) throw Error('This file has no readable picture track');
    if (!Number.isFinite(el.duration)) {
      // Some local WebM recordings omit a duration in the container header.
      await new Promise<void>((resolve) => {
        const done = () => {
          window.clearTimeout(timeout);
          el.removeEventListener('seeked', done);
          resolve();
        };
        const timeout = window.setTimeout(done, 1800);
        el.addEventListener('seeked', done);
        el.currentTime = 1e8;
      });
      el.currentTime = 0;
    }
    info.video = el;
    info.w = el.videoWidth;
    info.h = el.videoHeight;
    info.duration = el.duration;
    el.onseeked = () => {
      if (
        !editor().playing &&
        !renderTask &&
        scene().layers.some((l) => l.src === playbackId || media(l.src)?.proxy === playbackId)
      )
        paintPreview(true);
    };
  }
  if (type === 'audio' || type === 'video') {
    try {
      const bytes = file ? await file.arrayBuffer() : unpackAudio(url);
      const pcm = studio && (await decodeStudioPCM(bytes));
      if (pcm) Object.assign(info, pcm);
      else {
        const ac = getAudio() || new OfflineAudioContext(2, 2, 44100),
          a = await ac.decodeAudioData(bytes);
        Object.assign(
          info,
          await importedWaveSource(
            Array.from({ length: Math.min(a.numberOfChannels, 2) }, (_, i) => a.getChannelData(i)),
            a.sampleRate
          )
        );
      }
    } catch (e) {
      if (type === 'audio') throw Error('Unsupported audio format');
    }
  }
  // The audio stream may be shorter than the accompanying video.
  if (info.video && Number.isFinite(info.video.duration)) info.duration = info.video.duration;
  if (info.video && (!info.duration || !Number.isFinite(info.duration)))
    throw Error('Unknown video duration. Try another encoding.');
  sources[id] = info;
  freeLocal(id);
  if (file) {
    delete fileData[id];
    local.set(id, url);
  } else fileData[id] = url;
  delete thumbURLs[id];
  return info;
}

// Mobile file pickers may omit the MIME type. A suffix is only a decoding
// hint; a file is accepted only after the browser reads the actual stream.
const mediaTypes: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  ogv: 'video/ogg',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  flac: 'audio/flac',
  opus: 'audio/ogg',
};
function typedMedia(file: File) {
  if (file.type && file.type !== 'application/octet-stream') return file;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return Object.hasOwn(mediaTypes, ext)
    ? new File([file], file.name, { type: mediaTypes[ext], lastModified: file.lastModified })
    : file;
}
const isSvgFile = (file: File) => /\.svg$/i.test(file.name) || file.type === 'image/svg+xml';
/** SVG media (stock art, library imports) places as editable vectors, not a picture. */
export function isSvgMedia(item: MediaItem) {
  return /\.svg$/i.test(item.name) || !!fileData[item.id]?.startsWith('data:image/svg+xml');
}
async function svgTextForMedia(id: string): Promise<string | undefined> {
  const url = fileData[id];
  if (!url) return;
  if (url.startsWith('data:')) {
    const comma = url.indexOf(',');
    if (comma < 0) return;
    const payload = url.slice(comma + 1);
    if (/;base64/i.test(url.slice(0, comma))) {
      const bin = atob(payload);
      return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    }
    return decodeURIComponent(payload);
  }
  const res = await fetch(url);
  return res.ok ? res.text() : undefined;
}
/** Turn SVG text into editable vector strokes on the canvas. */
async function placeSvgText(text: string, name: string, frame: number, at?: string) {
  const { parseEditableSvg } = await import('@/ink/svgImport');
  const { makeDrawGroup, addArt } = await import('@/flat/draw');
  const result = parseEditableSvg(text);
  mutate(
    () => {
      const sc = scene();
      const target = at ? L(at) : undefined;
      const group = makeDrawGroup(sc, 'vector', frame, target, target?.type === 'group' ? target : undefined);
      group.name = name.replace(/\.svg$/i, '') || 'SVG';
      for (const stroke of result.strokes) {
        const layer = addArt(sc, group, 'vector', frame);
        layer.name = 'SVG ' + (stroke.art?.fill ? 'fill' : 'stroke');
        layer.drawings![1].strokes.push(stroke);
      }
      editor().selectLayer(group.id);
    },
    result.approximated
      ? 'SVG imported · arcs approximated as editable points'
      : 'SVG imported as editable vectors'
  );
}
/** Vectorize a placed SVG media item; false means fall back to a picture layer. */
export async function placeSvgMedia(item: MediaItem, frame: number, at?: string): Promise<boolean> {
  const original = workingProject();
  try {
    const text = await svgTextForMedia(item.id);
    if (!text || original !== workingProject()) return false;
    await placeSvgText(text, item.name, frame, at);
    return true;
  } catch {
    return false;
  }
}
export async function importFiles(files: File[], attach?: (items: MediaItem[]) => void) {
  const svgFiles = files.filter(isSvgFile);
  if (svgFiles.length) {
    if (relinkID) {
      say('SVG files import as editable vectors on the canvas, not as replaceable media.', 'Info');
      return;
    }
    const original = workingProject(),
      targetScene = scene(),
      frame = readUI().frame;
    for (const file of svgFiles) {
      try {
        if (file.size > 2_000_000) throw Error('SVG exceeds the 2 MB editable import limit');
        const text = await file.text();
        if (original !== workingProject() || targetScene !== scene()) return;
        await placeSvgText(text, file.name, frame);
      } catch (error) {
        say(error instanceof Error ? error.message : 'Could not import SVG', 'CircleAlert');
      }
    }
    files = files.filter((file) => !svgFiles.includes(file));
    if (!files.length) return;
  }
  if (files.some((file) => /\.aa0$/i.test(file.name))) {
    if (attach || files.length !== 1) {
      say('Import one asset file at a time outside the node editor.', 'Info');
      return;
    }
    await importAssetFile(files[0]);
    return;
  }
  const original = workingProject(),
    requested = relinkID;
  if (!attach) relinkID = null;
  pause();
  let ok: MediaItem[] = [];
  const models = files.filter((file) => mainFormat.test(file.name));
  const warnings: string[] = [];
  for (let file of models.length ? models : files) {
    if (!attach && /\.(a0t?|json|kinetic)$/i.test(file.name)) {
      if (!(await confirmProjectTransition(saveProject))) return;
      await openFile(file);
      return;
    }
    try {
      if (!models.length) file = typedMedia(file);
      if (file.size > 100 * 1024 * 1024 && !/^(audio|video)\//.test(file.type))
        throw Error('Use a file smaller than 100 MB');
      if (models.length) {
        const id = uid(),
          packed = await pack3(files, file, asData);
        await decodeMedia(id, 'model', packed);
        ok.push({ name: file.name, id, type: 'model' });
        warnings.push(...assets.get(id)!.warnings);
        continue;
      }
      let type = file.type.split('/')[0] as LayerType;
      if (!['audio', 'video', 'image'].includes(type)) throw Error('Choose an image, audio or video file');
      const linked = file.size > EMBED_MB * 1024 * 1024 && (type === 'audio' || type === 'video');
      const id = uid(),
        data = linked ? URL.createObjectURL(file) : await asData(file);
      let info: Source;
      try {
        info = await decodeMedia(id, type, data, linked ? file : undefined);
      } catch (error) {
        if (linked) URL.revokeObjectURL(data);
        throw error;
      }
      const { w, h, duration } = info;
      const item: MediaItem = {
        name: file.name,
        type,
        id,
        w,
        h,
        duration,
        ...(linked ? { linked: { bytes: file.size, mime: file.type } } : {}),
      };
      ok.push(item);
    } catch (e) {
      say((e instanceof Error ? e.message : 'Unknown error') || 'Could not read ' + file.name, 'CircleAlert');
    }
  }
  if (original !== workingProject()) return;
  if (ok.length) {
    let replacement = attach ? null : requested;
    const placing: MediaItem[] = [];
    relinkID = null;
    if (
      replacement &&
      ((['video', 'audio'].includes(media(replacement)?.type ?? '') &&
        media(replacement)?.type !== ok[0].type) ||
        (media(replacement)?.type === 'model') !== !!models.length ||
        Object.values(workingProject().scenes).some((sc) =>
          sc.layers.some(
            (l) =>
              (l.space && l.src === replacement && media(replacement)?.type !== ok[0].type) ||
              (l.photo?.asset === replacement && ok[0].type !== 'image')
          )
        ))
    ) {
      say('Choose another source of the same kind', 'Info');
      return;
    }
    mutate(
      () => {
        patchUI({ lib: 'assets', assetQ: '' });
        workingProject().media.push(...ok);
        patchUI({ asset: ok[0].id });
        if (attach) attach(ok);
        else if (replacement) {
          const target = ok[0],
            old = media(replacement);
          if (old) {
            target.soundTags = old.soundTags;
            target.soundOrigin = old.soundOrigin;
            target.fps = old.fps;
            target.proxy = old.proxy;
          }
          for (const mat of workingProject().materials ?? [])
            for (const a of materialInputs(mat)) {
              if (a.src === 'Image' && a.ref === replacement) a.ref = target.id;
              for (const stamp of a.paint ?? []) if (stamp.ref === replacement) stamp.ref = target.id;
            }
          for (const sc of Object.values(workingProject().scenes))
            for (const l of sc.layers) {
              if (l.photo?.asset === replacement) l.photo.asset = target.id;
              if (l.reel?.takes)
                l.reel.takes = l.reel.takes.map((id) => (id === replacement ? target.id : id));
              const starts = l.reel?.takeStarts;
              if (starts && Object.hasOwn(starts, replacement)) {
                starts[target.id] = starts[replacement];
                delete starts[replacement];
              }
              if (l.src !== replacement) continue;
              l.src = target.id;
              if (target.duration) l.srcLength = sourceLength(target, sc);
              if (
                l.space?.role !== 'World' &&
                l.space?.role !== 'Block' &&
                !(l.type === 'audio' && target.type === 'video')
              )
                l.type = target.type;
            }
          for (const m of workingProject().media) if (m.proxy === replacement) m.proxy = target.id;
          workingProject().media = workingProject().media.filter((m) => m.id !== replacement);
        } else if (models.length || !scene().layers.length)
          for (const m of ok) {
            if (m.type === 'video') placing.push(m);
            else layerFromMedia(m, 0);
          }
      },
      replacement ? 'Source replaced' : `Imported ${ok.length} asset${ok.length === 1 ? '' : 's'}`
    );
    if (placing.length)
      placeVideo({ asset: placing[0].id, frame: 0, next: placing.slice(1).map((m) => m.id) });
    if (warnings.length) say('3D asset loaded · Missing: ' + warnings.join(', ').slice(0, 110), 'Info');
    requestAnimationFrame(() => {
      if ($('assets')) $('assets').scrollTop = $('assets').scrollHeight;
    });
  }
  relinkID = null;
}

export interface OpenResult {
  opened: boolean;
  mode?: AlphaMode;
  /** True when the file was a node collection rather than a project. */
  nodes?: boolean;
}

function inferOpenMode(name: string): AlphaMode | undefined {
  if (/\.kinetic$/i.test(name)) return 'Artist';
  return undefined;
}

async function openNodePack(bytes: Uint8Array): Promise<OpenResult> {
  try {
    const { fromFile, importPack } = await import('@/nodes/CustomNodes');
    const pack = fromFile(new TextDecoder().decode(bytes));
    const type = importPack(pack);
    useAlpha.getState().go('Developer');
    say(`${type.name} added to the project`, 'Component');
    return { opened: true, mode: 'Developer', nodes: true };
  } catch {
    say('Choose a valid .knodes.json node file', 'Info');
    return { opened: false };
  }
}

async function openAndFile(bytes: Uint8Array): Promise<OpenResult> {
  const text = new TextDecoder().decode(bytes);
  try {
    const { fromFile, importPack } = await import('@/nodes/CustomNodes');
    const pack = fromFile(text);
    const type = importPack(pack);
    useAlpha.getState().go('Developer');
    say(`${type.name} added to the project`, 'Component');
    return { opened: true, mode: 'Developer', nodes: true };
  } catch {
    try {
      const data: unknown = JSON.parse(text);
      if (
        data &&
        typeof data === 'object' &&
        'kineticNodes' in data &&
        (data as { kineticNodes?: unknown }).kineticNodes === 1
      ) {
        useAlpha.getState().go('Developer');
        say('Open this node graph from a Node Graph in Developer', 'Info');
        return { opened: true, mode: 'Developer' };
      }
    } catch {
      /* Report the file below. */
    }
    say('Choose a valid .and node file', 'Info');
    return { opened: false };
  }
}

async function openAssetFile(file: File): Promise<OpenResult> {
  try {
    return (await importAssetFile(file)) ? { opened: true, mode: 'Artist' } : { opened: false };
  } catch (error) {
    say('Could not import asset: ' + (error instanceof Error ? error.message : String(error)), 'CircleAlert');
    return { opened: false };
  }
}

async function openPluginFile(file: File): Promise<OpenResult> {
  if (file.size > 100000) {
    say('Plugin exceeds 100 KB', 'CircleAlert');
    return { opened: false };
  }
  try {
    const [{ localWrite }, { uid }] = await Promise.all([
      import('@/alpha/library'),
      import('@/model/math'),
    ]);
    await localWrite({ id: uid(), name: file.name, type: file.type || 'application/json', file });
    useAlpha.getState().go('Marketplace');
    say(`${file.name} added to Marketplace for review`, 'Package');
    return { opened: true, mode: 'Marketplace' };
  } catch (error) {
    say('Could not add plugin: ' + (error instanceof Error ? error.message : String(error)), 'CircleAlert');
    return { opened: false };
  }
}

async function openProjectData(
  bytes: Uint8Array,
  name: string,
  target?: Destination
): Promise<OpenResult> {
  useEditor.setState({ fileBusy: 'load' });
  try {
    await tick();
    const data = await decodeProjectArchive(bytes);
    const template = name.toLowerCase().endsWith('.a0t');
    if (template && data?.project) data.project.uid = uid();
    const loaded = await loadProject(data);
    if (loaded && !template && target && target.kind !== 'download') {
      projectFile = { uid: workingProject().uid, target };
      if (target.kind === 'desktop') desktopRecent.set(workingProject().uid, target);
      else desktopRecent.delete(workingProject().uid);
      void rememberRecentProject(data, recentAssociation());
    }
    if (loaded && template) useEditor.setState({ dirty: true });
    return {
      opened: loaded,
      mode: isAlphaMode(data.mode) ? data.mode : inferOpenMode(name),
    };
  } catch {
    say('Open a valid .a0 project or .a0t template', 'CircleAlert');
    return { opened: false };
  } finally {
    useEditor.setState({ fileBusy: undefined });
  }
}
export async function openFileDetailed(f?: File): Promise<OpenResult> {
  if (!f) return { opened: false };
  try {
    if (f.size > 128 * 1024 * 1024) throw Error('Project exceeds the 128 MiB limit');
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (/\.knodes\.json$/i.test(f.name)) return await openNodePack(bytes);
    if (/\.and$/i.test(f.name)) return await openAndFile(bytes);
    if (/\.aa0$/i.test(f.name)) return await openAssetFile(f);
    if (/\.a0x$/i.test(f.name)) return await openPluginFile(f);
    return await openProjectData(bytes, f.name);
  } catch {
    say('Could not read project file or file exceeds the 128 MiB limit', 'CircleAlert');
    return { opened: false };
  }
}
export async function openFile(f?: File): Promise<boolean> {
  return (await openFileDetailed(f)).opened;
}
export async function openProjectPath(path: string): Promise<OpenResult> {
  try {
    const choice = await readProjectAt(path);
    if (choice.data.byteLength > 128 * 1024 * 1024) throw Error('File exceeds the 128 MiB limit');
    if (/\.knodes\.json$/i.test(choice.name)) return await openNodePack(choice.data);
    if (/\.and$/i.test(choice.name)) return await openAndFile(choice.data);
    if (/\.aa0$/i.test(choice.name))
      return await openAssetFile(new File([choice.data.slice()], choice.name, { type: 'application/zip' }));
    if (/\.a0x$/i.test(choice.name))
      return await openPluginFile(
        new File([choice.data.slice()], choice.name, { type: 'application/json' })
      );
    if (!(await confirmProjectTransition(saveProject))) return { opened: false };
    return await openProjectData(choice.data, choice.name, choice.target);
  } catch (error) {
    say('Could not open file: ' + (error instanceof Error ? error.message : String(error)), 'CircleAlert');
    return { opened: false };
  }
}
/** Open via a writable native/browser file handle when available. */
export async function openProjectDetailed(): Promise<OpenResult> {
  if (!(await confirmProjectTransition(saveProject))) return { opened: false };
  try {
    const choice = await chooseProjectToOpen();
    if (choice === 'fallback') {
      $('fileInput').click();
      return { opened: false };
    }
    if (!choice) return { opened: false };
    if (/\.knodes\.json$/i.test(choice.name)) return await openNodePack(choice.data);
    return await openProjectData(choice.data, choice.name, choice.target);
  } catch (error) {
    say('Could not open project: ' + (error instanceof Error ? error.message : String(error)), 'CircleAlert');
    return { opened: false };
  }
}
export async function openProject(): Promise<boolean> {
  return (await openProjectDetailed()).opened;
}

export function validateDoc(p: Project) {
  const id = (x: unknown) => typeof x === 'string' && /^[a-zA-Z\d_-]{1,64}$/.test(x),
    color = (x: unknown) => typeof x === 'string' && /^#[a-f\d]{6}$/i.test(x),
    test = (x: unknown) => {
      if (!x) throw Error('Invalid project');
    };
  test(p?.kinetic === 1 && p.scenes?.[p.root] && Array.isArray(p.media) && typeof p.name === 'string');
  const validEffect = (a: Effect) =>
    id(a.id) &&
    Object.hasOwn(FX, a.type) &&
    (!a.color || color(a.color)) &&
    (!a.light || color(a.light)) &&
    (a.blend === undefined || effectBlends.includes(a.blend)) &&
    (a.vertical === undefined || typeof a.vertical === 'boolean');
  const validParam = (t: PropertyTrack) =>
    t &&
    Number.isFinite(t.v) &&
    Array.isArray(t.keys) &&
    t.keys.every((k) => Number.isFinite(k.f) && Number.isFinite(k.v));
  if (p.story !== undefined) {
    test(
      p.story &&
        typeof p.story.script === 'string' &&
        p.story.script.length <= 2000000 &&
        typeof p.story.notes === 'string' &&
        p.story.notes.length <= 2000000 &&
        Array.isArray(p.story.shots) &&
        p.story.shots.length <= 10000
    );
    for (const shot of p.story.shots)
      test(
        shot &&
          id(shot.id) &&
          typeof shot.title === 'string' &&
          shot.title.length <= 1000 &&
          typeof shot.description === 'string' &&
          shot.description.length <= 10000 &&
          typeof shot.sceneId === 'string' &&
          shot.sceneId.length <= 64
      );
  }
  if (p.effectPresets !== undefined) {
    test(Array.isArray(p.effectPresets));
    for (const item of p.effectPresets) {
      test(validEffect(item) && typeof item.name === 'string' && validParam(item.t));
      if (item.extra !== undefined) {
        test(item.extra && typeof item.extra === 'object' && !Array.isArray(item.extra));
        for (const [k, t] of Object.entries(item.extra))
          test(fxControls(item.type).includes(k) && validParam(t));
      }
    }
  }
  test(!rigError(p));
  test(!reelIssue(p));
  test(!surfaceIssue(p));
  for (let m of p.media) test(id(m.id) && Object.hasOwn(types, m.type) && typeof m.name === 'string');
  for (let sc of Object.values(p.scenes)) {
    test(
      id(sc.id) &&
        Number.isInteger(sc.n) &&
        sc.n >= 1 &&
        sc.n <= MAX_FRAMES &&
        sc.fps >= 1 &&
        sc.fps <= 240 &&
        sc.w <= 7680 &&
        sc.w >= 16 &&
        sc.h >= 16 &&
        sc.h <= 4320 &&
        Array.isArray(sc.layers)
    );
    if (sc.guides !== undefined)
      test(
        Array.isArray(sc.guides) &&
          sc.guides.length <= 1000 &&
          sc.guides.every(
            (guide) =>
              guide &&
              id(guide.id) &&
              ['x', 'y'].includes(guide.axis) &&
              Number.isFinite(guide.position) &&
              Math.abs(guide.position) <= 1000000
          ) &&
          new Set(sc.guides.map((guide) => guide.id)).size === sc.guides.length
      );
    if (sc.desk !== undefined) test(validDesk(sc.desk));
    if (sc.character !== undefined) test(sc.character && validDefinitions(sc.character.controls));
    if (sc.views !== undefined) test(validAngles(sc.views));
    if (sc.space !== undefined) {
      test(sc.space && typeof sc.space === 'object' && !Array.isArray(sc.space));
      if (sc.space.shadows !== undefined) test(typeof sc.space.shadows === 'boolean');
      if (sc.space.aa !== undefined) test(typeof sc.space.aa === 'boolean');
      if (sc.space.mode !== undefined) test(modes.includes(sc.space.mode));
      if (sc.space.output !== undefined)
        test(sc.space.output === 'Match preview' || modes.includes(sc.space.output));
      if (sc.space.shadowSize !== undefined) test([0, 256, 512, 1024, 2048].includes(sc.space.shadowSize));
      if (sc.space.quality !== undefined) test([0.5, 0.75, 1, 1.5].includes(sc.space.quality));
    }
    for (let m of sc.markers) test(id(m.id) && color(m.color) && Number.isFinite(m.f));
    for (let l of sc.layers) {
      test(
        id(l.id) &&
          Object.hasOwn(types, l.type) &&
          color(l.color) &&
          typeof l.name === 'string' &&
          Array.isArray(l.fx) &&
          Array.isArray(l.masks)
      );
      test(validObject(l));
      if (l.drawGroup !== undefined)
        test(
          l.type === 'group' &&
            l.drawGroup &&
            ['pixel', 'vector'].includes(l.drawGroup.mode) &&
            (!l.drawGroup.paint || id(l.drawGroup.paint))
        );
      if (l.skeleton !== undefined) test(validSkeleton(l.skeleton));
      if (l.socket2 !== undefined) test(id(l.socket2));
      if (l.socket2 && l.offsetMatrix !== undefined)
        test(
          Array.isArray(l.offsetMatrix) &&
            l.offsetMatrix.length === 6 &&
            l.offsetMatrix.every(Number.isFinite)
        );
      if (l.pixelPlane !== undefined) test(l.type === 'drawing' && typeof l.pixelPlane === 'boolean');
      if (l.inkPath !== undefined) test(l.type === 'vector' && typeof l.inkPath === 'boolean');
      if (l.drawings)
        for (const drawing of Object.values(l.drawings)) {
          test(validDrawing(drawing, l));
          if (drawing?.strokes !== undefined) {
            test(Array.isArray(drawing.strokes));
            for (const s of drawing.strokes) if (s.art !== undefined) test(validInk(s));
          }
        }
      if (l.flatOffset !== undefined)
        test(Array.isArray(l.flatOffset) && l.flatOffset.length === 6 && l.flatOffset.every(Number.isFinite));
      validateSpace(l);
      if (l.pluginDependency !== undefined) {
        const d = l.pluginDependency;
        test(
          !!l.nodeGraph &&
            d &&
            id(d.id) &&
            typeof d.version === 'string' &&
            !!d.version.trim() &&
            d.version.length <= 40 &&
            Object.keys(d).every((k) => ['id', 'version'].includes(k))
        );
      }
      if (l.nodeGraph !== undefined) {
        test(l.type === 'group');
      }
      for (const a of l.fx) test(validEffect(a));
      if (l.motionSamples !== undefined)
        test(Number.isInteger(l.motionSamples) && l.motionSamples >= 2 && l.motionSamples <= 12);
      for (let m of [...l.masks, ...(l.pins || [])]) test(id(m.id));
      if (l.fill) test(color(l.fill));
      if (l.strokeColor) test(color(l.strokeColor));
      for (let k of [...(l.favs || []), ...(l.show || [])]) test(id(k));
      const tracks = Object.entries(l.props);
      if (l.space?.flatDepth) tracks.push(['flatDepth', l.space.flatDepth]);
      for (const [k, t] of tracks) {
        test(id(k) && Array.isArray(t.keys));
        if (t.control !== undefined)
          test(
            k.startsWith('a2_') &&
              ['fixed', 'smooth', 'discrete'].includes(t.control) &&
              Number.isFinite(t.v) &&
              t.keys.every((k) => Number.isFinite(k.f) && Number.isFinite(k.v))
          );
        if (k.startsWith('j2_'))
          test(Number.isFinite(t.v) && t.keys.every((k) => Number.isFinite(k.f) && Number.isFinite(k.v)));
        if (t.bake) {
          test(
            Array.isArray(t.bake.ranges) &&
              t.bake.ranges.every(
                (pair) => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)
              )
          );
          const src = t.bake.original;
          if (src)
            test(
              !src.bake &&
                Array.isArray(src.keys) &&
                src.keys.every((key) => Number.isFinite(key.f) && Number.isFinite(key.v))
            );
        }
        for (let a of t.keys)
          test(Number.isFinite(a.f) && Number.isFinite(a.v) && (!a.color || color(a.color)));
      }
      for (let c of l.cels || []) test(Number.isFinite(c.f) && Number.isFinite(c.d));
    }
  }
  const network = syncTypes(p, true);
  if (network) throw Error(network);
}

async function loadProject(data: ProjectFile, remember = true): Promise<boolean> {
  const staged: { id: string; temporary: string; type: LayerType; embedded?: string; ok: boolean }[] = [];
  const cleanup = () => {
    for (const entry of staged) {
      releaseModel(entry.temporary);
      delete sources[entry.temporary];
      delete fileData[entry.temporary];
      delete thumbURLs[entry.temporary];
    }
  };
  const revision = editor().revision,
    original = workingProject().uid;
  try {
    const p = data.project;
    validateDoc(p);
    for (const sc of Object.values(p.scenes))
      for (const l of sc.layers) {
        const source = p.scenes[l.child || ''];
        if (source?.character) syncInstance(l, source);
        if (l.nodeGraph) upgradePaint(l.nodeGraph);
      }
    // Preserve before decoding. Staging under fresh IDs keeps the open project
    // and its recovery snapshot untouched when IDs overlap or loading fails.
    if (p.uid !== original) await preserveCurrentRecent();
    const missing: string[] = [];
    for (const m of p.media) {
      if (m.builtin || m.scene) continue;
      const temporary = uid(),
        embedded = data.files?.[m.id];
      const entry = { id: m.id, temporary, type: m.type, embedded, ok: false };
      staged.push(entry);
      try {
        if (m.linked) throw Error('Relink local media');
        await decodeMedia(temporary, m.type, embedded, undefined, !!m.soundOrigin, m.id);
        entry.ok = true;
      } catch {
        missing.push(m.name);
      }
    }
    if (workingProject().uid !== original || editor().revision !== revision || editor().pending) {
      cleanup();
      say('The project changed while opening. Please try again.', 'Info');
      return false;
    }
    for (const entry of staged) {
      freeLocal(entry.id);
      releaseModel(entry.id);
      delete sources[entry.id];
      delete fileData[entry.id];
      delete thumbURLs[entry.id];
      if (entry.ok) {
        sources[entry.id] = sources[entry.temporary];
        if (fileData[entry.temporary]) fileData[entry.id] = fileData[entry.temporary];
        const model = assets.get(entry.temporary);
        if (model) {
          assets.delete(entry.temporary);
          assets.set(entry.id, model);
        }
      } else if (
        entry.embedded &&
        /^data:(?:audio|video|image|application\/octet-stream)/.test(entry.embedded)
      ) {
        // Keep bytes even if this device cannot currently decode them.
        fileData[entry.id] = entry.embedded;
      }
    }
    cleanup();
    replaceProject(p, data.scene, data.frame);
    useEditor.setState({ savedAt: data.time });
    if (p.media.some((m) => m.linked && !sources[m.id])) missingPrompt();
    if (remember) void rememberRecentProject(data, { dirty: true });
    say(
      missing.length ? 'Missing sources: ' + missing.join(', ') + ' · Use Relink' : 'Opened ' + p.name,
      missing.length ? 'CircleAlert' : 'File'
    );
    return true;
  } catch (e) {
    cleanup();
    say('Could not read project: ' + (e instanceof Error ? e.message : 'Unknown error'), 'CircleAlert');
    return false;
  }
}

export function replaceProject(p: Project, sceneID: string | null = null, f = 0) {
  projectFile = undefined;
  pause();
  clearSaveTimer();
  for (const id of local.keys())
    if (!p.media.some((m) => m.id === id)) {
      freeLocal(id);
      delete sources[id];
    }
  const kept = new Set(p.media.filter((m) => m.type === 'model').map((m) => m.id));
  for (const id of assets.keys())
    if (!kept.has(id)) {
      releaseModel(id);
      if (!p.media.some((m) => m.id === id)) {
        delete fileData[id];
        delete sources[id];
      }
    }
  clearSession();
  clearPlayers();
  const device = readUI();
  editor().replace(p, sceneID, f);
  patchUI({
    ...Object.fromEntries(
      Object.keys(settings())
        .filter((k) => Object.hasOwn(device, k))
        .map((k) => [k, device[k as keyof typeof device]])
    ),
    art: device.art,
    options2: device.options2,
    split: device.split,
    left: device.left,
    right: device.right,
  });
  if (hasGraphShot(scene())) patchUI({ spaceOpen: true });
  for (const id of Object.keys(thumbURLs)) delete thumbURLs[id];
  invalidate();
  workLayout();
  refresh();
}
