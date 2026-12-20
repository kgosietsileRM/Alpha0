import { withDescendants } from '@/nodes/graph';
import { companions } from '@/reel/ops';
import type { ProjectFile } from '@/model/types';
import { decodeProjectArchive, encodeProjectArchive } from './projectArchive';

/**
 * The asset envelope preserves a source snapshot, not just layer JSON. Until
 * references are fully remapped at import, the snapshot intentionally retains
 * the whole source project so no referenced data is silently discarded.
 */
export type AssetDocument = ProjectFile & {
  alpha0Asset: { version: 1; scene: string; selected: string[]; included: string[] };
};

export function assetDocument(source: ProjectFile, sceneId: string, selected: string[]): AssetDocument {
  const data = structuredClone(source);
  const scene = data.project.scenes[sceneId];
  if (
    !scene ||
    !selected.length ||
    new Set(selected).size !== selected.length ||
    selected.some((id) => !scene.layers.some((layer) => layer.id === id))
  )
    throw Error('Select one or more layers to create an asset');
  const included = companions(scene, withDescendants(scene, selected)).map((layer) => layer.id);
  if (!included.length || selected.some((id) => !included.includes(id)))
    throw Error('Invalid asset selection');
  return { ...data, alpha0Asset: { version: 1, scene: sceneId, selected: [...selected], included } };
}

export function encodeAssetArchive(data: AssetDocument) {
  return encodeProjectArchive(data);
}

export async function decodeAssetArchive(bytes: Uint8Array): Promise<AssetDocument> {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4)
    throw Error('Expected a ZIP-based Alpha0 asset archive');
  const data = (await decodeProjectArchive(bytes)) as AssetDocument;
  const info = data?.alpha0Asset;
  if (
    !info ||
    info.version !== 1 ||
    typeof info.scene !== 'string' ||
    !Array.isArray(info.selected) ||
    !Array.isArray(info.included) ||
    !info.selected.length ||
    !info.included.length ||
    info.selected.some((id) => typeof id !== 'string') ||
    info.included.some((id) => typeof id !== 'string') ||
    new Set(info.selected).size !== info.selected.length ||
    new Set(info.included).size !== info.included.length
  )
    throw Error('Invalid Alpha0 asset archive');
  const scene = data.project?.scenes?.[info.scene];
  if (
    !scene ||
    !Array.isArray(scene.layers) ||
    info.included.some((id) => !scene.layers.some((layer) => layer.id === id)) ||
    info.selected.some((id) => !info.included.includes(id))
  )
    throw Error('Asset selection is missing from its source');
  const required = companions(scene, withDescendants(scene, info.selected)).map((layer) => layer.id);
  if (required.some((id) => !info.included.includes(id))) throw Error('Asset is missing child layers');
  return data;
}
