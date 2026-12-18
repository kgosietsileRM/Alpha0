import {
  AnimationMixer,
  Bone,
  Box3,
  Group,
  LoadingManager,
  Mesh,
  SkinnedMesh,
  Texture,
  Vector3,
  type AnimationClip,
  type Material,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { clamp, mod } from '@/model/math';
import { boneKey, toRad, type Entry } from './data';

export interface Asset3 {
  name: string;
  root: Object3D;
  clips: AnimationClip[];
  bones: string[];
  parents: number[];
  size: number;
  center: Vector3;
  triangles: number;
  surfaces: Material[];
  maps: number;
  warnings: string[];
}
export const assets = new Map<string, Asset3>();
/** Source geometry and maps are shared by instances and history entries. Only
 * release them when replacing the project, not when deleting an undoable layer. */
export function releaseModel(id: string) {
  const asset = assets.get(id);
  if (!asset) return;
  assets.delete(id);
  const handles = new Set<{ dispose(): void }>();
  asset.root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    handles.add(obj.geometry);
    if (obj instanceof SkinnedMesh && obj.skeleton) handles.add(obj.skeleton);
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (!mat) continue;
      handles.add(mat);
      for (const texture of Object.values(mat)) if (texture instanceof Texture) handles.add(texture);
    }
  });
  for (const h of handles) h.dispose();
}
export const mainFormat = /\.(gltf|glb|obj|fbx)$/i;
const companion = /\.(bin|mtl|png|jpe?g|webp|gif|bmp|avif|tga)$/i;
interface Package3 {
  main: string;
  files: [string, string][];
}
export async function pack3(files: File[], main: File, read: (file: File) => Promise<string>) {
  const local = files.filter((f) => f === main || companion.test(f.name));
  if (local.length > 256 || local.reduce((total, f) => total + f.size, 0) > 100 * 1024 * 1024)
    throw Error('Use a 3D asset and textures under 100 MB total');
  const data: Package3 = { main: main.name, files: [] };
  for (const f of local) data.files.push([f.name, await read(f)]);
  return JSON.stringify(data);
}
function array(url: string) {
  const s = atob(url.slice(url.indexOf(',') + 1));
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a.buffer;
}
function filename(name: string) {
  try {
    name = decodeURIComponent(name);
  } catch {
    /* Literal percent in file name */
  }
  return (name.split(/[\\/]/).at(-1) ?? '').toLowerCase();
}
function joints(root: Object3D) {
  const bones: Bone[] = [];
  root.traverse((obj) => {
    if (obj instanceof Bone) bones.push(obj);
  });
  return bones;
}
export function describe(
  name: string,
  root: Object3D,
  clips: AnimationClip[],
  warnings: string[] = []
): Asset3 {
  root.updateMatrixWorld(true);
  let triangles = 0;
  const materials = new Set<Material>(),
    maps = new Set<Texture>();
  root.traverse((m) => {
    if (m instanceof Mesh && m.geometry.attributes.position) {
      for (const material of Array.isArray(m.material) ? m.material : [m.material]) {
        if (!material || materials.has(material)) continue;
        materials.add(material);
        for (const prop of Object.values(material)) if (prop instanceof Texture) maps.add(prop);
      }
      triangles += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3;
      if (!m.geometry.attributes.normal) m.geometry.computeVertexNormals();
      if (m instanceof SkinnedMesh) m.frustumCulled = false;
    }
  });
  const bones = joints(root);
  if (!triangles && !bones.length) throw Error('No meshes or skeleton in ' + name);
  if (triangles > 2500000 || bones.length > 4096)
    throw Error('Simplify the asset to under 2.5M triangles and 4096 bones');
  const box = new Box3().setFromObject(root);
  if (box.isEmpty()) for (const b of bones) box.expandByPoint(b.getWorldPosition(new Vector3()));
  const size = Math.max(...box.getSize(new Vector3()).toArray());
  if (!Number.isFinite(size)) throw Error('Invalid model bounds');
  return {
    name,
    root,
    clips,
    bones: bones.map((b, i) => b.name || `Bone ${i + 1}`),
    parents: bones.map((b) => bones.indexOf(b.parent as Bone)),
    size: size || 1,
    center: box.getCenter(new Vector3()),
    triangles: Math.round(triangles),
    surfaces: [...materials],
    maps: maps.size,
    warnings,
  };
}
/** Sidecars must be explicitly selected. Never follow a URL in an imported model. */
export async function decode3(id: string, packed: string) {
  if (typeof packed !== 'string' || packed.length > 150 * 1024 * 1024)
    throw Error('Missing or oversized 3D source');
  const pkg: Package3 = JSON.parse(packed);
  if (!mainFormat.test(pkg.main) || !Array.isArray(pkg.files) || pkg.files.length > 256)
    throw Error('Invalid 3D package');
  const files = new Map<string, string>();
  for (const [name, url] of pkg.files) {
    if (!/^data:[^,]*;base64,/i.test(url)) throw Error('Expected local 3D files');
    files.set(filename(name), url);
  }
  const main = filename(pkg.main),
    data = files.get(main);
  if (!data) throw Error('Missing ' + main);
  const warnings = new Set<string>();
  const manager = new LoadingManager();
  let release = () => {};
  const ready = new Promise<void>((r) => {
    release = r;
  });
  manager.onLoad = () => release();
  manager.onError = (url) => warnings.add(url.length > 120 ? 'texture' : filename(url));
  manager.addHandler(/\.tga$/i, new TGALoader(manager));
  manager.setURLModifier((url) => {
    if (/^data:/i.test(url) || url.startsWith('blob:')) return url;
    const key = filename(url),
      local = files.get(key);
    if (local) return local;
    if (/\.bin$/i.test(key)) throw Error(`Include ${key} with ${main}`);
    warnings.add((key || 'texture').slice(0, 100));
    return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  });
  const binary = array(data),
    text = new TextDecoder();
  let root: Object3D,
    clips: AnimationClip[] = [];
  manager.itemStart('parse');
  if (main.endsWith('.obj')) {
    const obj = new OBJLoader(manager),
      source = text.decode(binary);
    const library = source.match(/^\s*mtllib\s+([^\r\n]+)/im)?.[1]?.trim() || main.replace(/\.obj$/, '.mtl');
    const mtl = files.get(filename(library)) ?? [...files].find(([k]) => k.endsWith('.mtl'))?.[1];
    if (mtl) {
      const mats = new MTLLoader(manager).parse(text.decode(array(mtl)), '');
      mats.preload();
      obj.setMaterials(mats);
    } else if (source.match(/^\s*mtllib\s+/im)) warnings.add(library);
    root = obj.parse(source);
  } else if (main.endsWith('.fbx')) {
    root = new FBXLoader(manager).parse(binary, '');
    clips = root.animations;
  } else {
    const result = await new GLTFLoader(manager).parseAsync(binary, '');
    root = result.scene ?? result.scenes[0];
    clips = result.animations;
  }
  manager.itemEnd('parse');
  await ready;
  if (!root) throw Error('No scene in ' + main);
  const asset = describe(pkg.main, root, clips, [...warnings]);
  releaseModel(id);
  assets.set(id, asset);
  return asset;
}
export function clipAt(time: number, duration: number, loop: Entry['o']['loop']) {
  if (!(duration > 0)) return 0;
  if (loop === 'Once') return clamp(time, 0, duration);
  if (loop === 'Ping-pong') return duration - Math.abs(mod(time, 2 * duration) - duration);
  return mod(time, duration);
}
/** Clone skeletons, not vertex buffers or texture pixels. Absolute time makes a seek,
 * backwards playback and out-of-order export sampling identical. */
export function instance(asset: Asset3, e: Entry) {
  const root = clone(asset.root),
    holder = new Group(),
    bounds = new Group(),
    v = e.v;
  const a = asset.clips[e.o.clip ?? -1],
    b = asset.clips[e.o.clipB ?? -1];
  if (a || b) {
    const mixer = new AnimationMixer(root);
    const mix = b && a !== b ? clamp(v.clipBlend / 100, 0, 1) : 0;
    function pose(clip: AnimationClip, weight: number) {
      const action = mixer.clipAction(clip);
      action.play();
      action.paused = true;
      action.time = clipAt(v.clipTime || 0, clip.duration, e.o.loop);
      action.setEffectiveWeight(weight);
    }
    if (a) pose(a, 1 - mix);
    if (b && b !== a) pose(b, mix);
    mixer.update(0);
  }
  const bones = joints(root);
  for (let i = 0; i < bones.length; i++) {
    const bone = bones[i],
      k = (s: string) => v[boneKey(i, s)] || 0;
    bone.rotateX(toRad(k('rx')));
    bone.rotateY(toRad(-k('ry')));
    bone.rotateZ(toRad(-k('rot')));
    bone.position.add(new Vector3(k('x'), -k('y'), -k('z')));
  }
  bounds.position.copy(asset.center).negate();
  bounds.add(root);
  holder.add(bounds);
  holder.scale.setScalar(Math.max(0.01, v.modelSize) / asset.size);
  return { holder, bones };
}
