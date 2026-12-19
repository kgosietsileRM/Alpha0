import { newProject } from '@/model/factory';
import { decodeAssetArchive as decodeBundle } from './assetBundle';
import { simpleAssetDocument } from './simpleAsset';

/** Migrate the safely supported subset of the earlier scene-based .aa0 format.
 * Reject unsupported data rather than silently discard it. */
export function decodeLegacyAsset(bytes: Uint8Array) {
  const decoded = decodeBundle(bytes);
  const doc = decoded.manifest.document;
  const source = doc.scenes[decoded.manifest.rootSceneId];
  if (
    Object.keys(doc.scenes).length !== 1 ||
    !source ||
    !Array.isArray(source.layers) ||
    !source.layers.length ||
    source.mix ||
    source.desk ||
    source.views ||
    source.space ||
    Object.keys(source.notes ?? {}).length ||
    source.markers?.some((marker) => !marker.layer) ||
    doc.nodeTypes?.length ||
    Object.keys(doc.poses ?? {}).length
  )
    throw Error('This older asset has dependencies that are not supported for import yet.');
  const project = newProject();
  project.scenes = { [decoded.manifest.rootSceneId]: source };
  project.root = decoded.manifest.rootSceneId;
  project.media = doc.media;
  if (doc.materials?.length) project.materials = doc.materials;
  const result = simpleAssetDocument(
    { project, scene: project.root, frame: 0, time: 0, files: decoded.files },
    project.root,
    source.layers.map((layer) => layer.id),
    { preserveCharacter: true }
  );
  if (
    result.project.media.length !== doc.media.length ||
    (result.project.materials?.length ?? 0) !== (doc.materials?.length ?? 0)
  )
    throw Error('This older asset contains unsupported or unreferenced dependencies.');
  return result;
}
