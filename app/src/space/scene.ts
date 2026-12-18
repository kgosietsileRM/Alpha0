import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  EquirectangularReflectionMapping,
  Float32BufferAttribute,
  FogExp2,
  HemisphereLight,
  InstancedMesh,
  Light,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MeshPhysicalMaterial,
  NoColorSpace,
  PlaneGeometry,
  PointLight,
  Scene as World,
  SkinnedMesh,
  SphereGeometry,
  SpotLight,
  SRGBColorSpace,
  Texture,
  TorusGeometry,
  Vector3,
  type Object3D,
} from 'three';
import { assets } from './assets';
import { clamp } from '@/model/math';
import type { Scene } from '@/model/types';
import { safeSize, settings, toRad, type Entry, type RenderMode, type Spatial } from './data';
import { location, orientation, stagePose, type Pose } from './pose';

export type ArtSource = (
  entry: Entry,
  cutout?: boolean
) =>
  | {
      maps?: import('@/surface/model').Maps3;
      canvas: HTMLCanvasElement;
      w: number;
      h: number;
      cx: number;
      cy: number;
    }
  | undefined;
export interface Stage extends Pose {
  studyLight?: { direction: Vector3; tint: Color };
  scene: World;
  sc: Scene;
  mode: RenderMode;
  options: ReturnType<typeof settings>;
  drawables: Map<string, Object3D>;
  meshes: Mesh[];
  resources: Set<{ dispose(): void }>;
  batches: { group: InstancedMesh; originals: Mesh[] }[];
  sky: Entry | undefined;
  skyImage?: HTMLCanvasElement | HTMLImageElement;
}
const shapes = new Map<string, BufferGeometry>();
function primitive(shape: Spatial['shape']) {
  const key = shape || 'Box';
  let geo = shapes.get(key);
  if (geo) return geo;
  switch (shape) {
    case 'Sphere':
      geo = new SphereGeometry(0.5, 36, 22);
      break;
    case 'Cylinder':
      geo = new CylinderGeometry(0.5, 0.5, 1, 36);
      break;
    case 'Cone':
      geo = new ConeGeometry(0.5, 1, 36);
      break;
    case 'Plane':
      geo = new PlaneGeometry();
      break;
    case 'Capsule':
      geo = new CapsuleGeometry(0.3, 0.4, 10, 24).scale(1.66, 1, 1.66);
      break;
    case 'Torus':
      geo = new TorusGeometry(0.38, 0.12, 14, 44).scale(1, 1, 4);
      break;
    case 'Wedge': {
      geo = new BufferGeometry();
      geo.setAttribute(
        'position',
        new Float32BufferAttribute(
          [
            -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, 0.5,
            -0.5,
          ],
          3
        )
      );
      geo.setIndex([0, 1, 2, 3, 5, 4, 0, 2, 5, 0, 5, 3, 0, 3, 1, 3, 4, 1, 1, 4, 2, 2, 4, 5]);
      geo = geo.toNonIndexed();
      geo.computeVertexNormals();
      const { position, normal } = geo.attributes,
        uv: number[] = [];
      for (let i = 0; i < position.count; i++) {
        const side = Math.abs(normal.getX(i)) > 0.99,
          floor = Math.abs(normal.getY(i)) > 0.99;
        uv.push(
          (side ? position.getZ(i) : position.getX(i)) + 0.5,
          (floor ? -position.getZ(i) : position.getY(i)) + 0.5
        );
      }
      geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
      break;
    }
    default:
      geo = new BoxGeometry();
  }
  shapes.set(key, geo);
  return geo;
}
let skyCache: { key: string; texture: Texture; source?: HTMLImageElement } | undefined;
function skyMap(e?: Entry, image?: HTMLImageElement) {
  const key = [e?.o.sky, e?.o.ground, e?.color].join('|');
  if (skyCache?.key === key && skyCache.source === image) return skyCache.texture;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const scheme = e?.o.sky;
  if (image) ctx.drawImage(image, 0, 0, 1024, 512);
  else {
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    const stops =
      scheme === 'Sunset'
        ? ['#1c2855', '#bc678a', '#ffc086', '#6d4659', '#211d31']
        : scheme === 'Night'
          ? ['#06081b', '#162249', '#394977', '#171d38', '#101226']
          : scheme === 'Gradient'
            ? [
                e!.color,
                e!.color,
                e!.o.ground || '#ffcc99',
                e!.o.ground || '#ffcc99',
                e!.o.ground || '#ffcc99',
              ]
            : ['#24589e', '#649dd8', '#d7efff', '#8597aa', '#343d50'];
    stops.forEach((c, i) => g.addColorStop([0, 0.32, 0.5, 0.61, 1][i], c));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 512);
    if (scheme !== 'Gradient') {
      const y = scheme === 'Sunset' ? 222 : 152;
      const sun = ctx.createRadialGradient(324, y, 7, 324, y, 86);
      sun.addColorStop(0, '#fffde6');
      sun.addColorStop(0.06, '#ffffe7bd');
      sun.addColorStop(1, '#fff2cd00');
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, 1024, 512);
    }
  }
  const texture = new CanvasTexture(c);
  texture.mapping = EquirectangularReflectionMapping;
  texture.colorSpace = SRGBColorSpace;
  skyCache?.texture.dispose();
  skyCache = { key, texture, source: image };
  return texture;
}
function lighting(stage: Stage, image?: HTMLImageElement) {
  const { sky, sc, scene, mode, options } = stage,
    v = sky?.v;
  const lit = mode === 'Lit' || mode === 'Cinematic',
    cinematic = mode === 'Cinematic';
  const hasSky = sky?.o.sky && sky.o.sky !== 'Transparent';
  if (sky && hasSky && sky.o.sky === 'Solid') scene.background = new Color(sky.color);
  else if (hasSky || cinematic) {
    const map = skyMap(sky, image);
    if (hasSky) {
      scene.background = map;
      stage.skyImage = map.image;
    }
    if (cinematic) {
      scene.environment = map;
      scene.environmentIntensity = clamp(v?.reflect3 ?? 0.58, 0, 8);
    }
    scene.backgroundRotation.y = scene.environmentRotation.y = toRad(v?.skyAngle ?? 0);
  }
  if (lit && sky && sky.v.fog3 > 0)
    scene.fog = new FogExp2(sky.o.ground || '#bacde4', clamp(sky.v.fog3 / 100, 0, 5) / sc.w);
  if (mode === 'Wireframe' || mode === 'Unlit') return;
  const ambient = lit ? clamp(v?.ambient3 ?? 1, 0, 20) : 1.45;
  scene.add(new HemisphereLight('#fffaff', '#9792a6', ambient * 1.28));
  let lights = 0,
    shadows = 0;
  function add(l: Light, cast = true) {
    if (
      (l instanceof DirectionalLight || l instanceof SpotLight) &&
      cast &&
      lit &&
      options.shadows &&
      shadows < 2
    ) {
      shadows++;
      l.castShadow = true;
      l.shadow.bias = -0.0002;
      l.shadow.normalBias = 0.003 * sc.h;
      const size = options.shadowSize || (cinematic ? 1024 : 512);
      l.shadow.mapSize.set(size, size);
      if (l instanceof DirectionalLight) {
        const k = Math.max(sc.h, sc.w * 0.65);
        Object.assign(l.shadow.camera, { left: -k, right: k, top: k, bottom: -k, near: 1, far: sc.w * 15 });
      } else l.shadow.camera.far = sc.w * 10;
      l.shadow.camera.updateProjectionMatrix();
      stage.resources.add(l.shadow);
    }
    scene.add(l);
    lights++;
  }
  if (lit)
    for (const { e, pivot } of stage.actors.values()) {
      if (e.hidden || e.o.role !== 'Light' || lights >= 12) continue;
      const c = e.color,
        p = clamp(e.v.power3, 0, 500),
        d = Math.max(0, e.v.range3),
        dist = p * sc.h * sc.h;
      const lamp =
        e.o.light === 'Ambient'
          ? new AmbientLight(c, p)
          : e.o.light === 'Point'
            ? new PointLight(c, dist, d, 2)
            : e.o.light === 'Hemisphere'
              ? new HemisphereLight(c, e.o.ground ?? '#9089aa', p)
              : e.o.light === 'Spot'
                ? new SpotLight(c, dist, d, toRad(clamp(e.v.spot3, 1, 88)), 0.29, 2)
                : new DirectionalLight(c, p);
      lamp.position.copy(location(pivot));
      if (lamp instanceof DirectionalLight || lamp instanceof SpotLight) {
        const dir = new Vector3(0, 0, -1).applyQuaternion(orientation(pivot));
        lamp.target.position.copy(lamp.position).addScaledVector(dir, Math.max(sc.h, lamp.position.length()));
        scene.add(lamp.target);
      }
      add(lamp, e.o.cast !== false);
    }
  if (!lights) {
    const sun = new DirectionalLight('#fff6e9', 2.45);
    sun.position.set(-sc.h * 0.58, sc.h, sc.h * 0.85);
    add(sun);
  }
}
function surface(stage: Stage, e: Entry, original?: Material, map?: Texture, slot?: number) {
  const { mode } = stage,
    wire = mode === 'Wireframe',
    solid = mode === 'Solid',
    standard = mode === 'Lit' || mode === 'Cinematic',
    card = e.o.role === 'Card';
  const source = original as MeshStandardMaterial | undefined;
  const preserve = source && e.o.shading !== 'Standard' && !map;
  const patch = slot !== undefined ? e.o.slots?.[slot] : undefined;
  const color = card && !e.finish?.maps ? '#ffffff' : preserve && source.color ? source.color : e.color;
  const tex = wire || (solid && !card) ? null : map || source?.map || null;
  const opacity = clamp(((e.v.opacity ?? 100) / 100) * (source?.opacity ?? 1), 0, 1);
  const unlit =
    wire || mode === 'Unlit' || (card && e.o.shading !== 'Standard') || (e.o.shading === 'Unlit' && standard);
  const mat = unlit
    ? new MeshBasicMaterial({ color, map: tex, wireframe: wire })
    : preserve && standard && original
      ? original.clone()
      : new (e.finish?.maps ? MeshPhysicalMaterial : MeshStandardMaterial)({
          color,
          map: tex,
          roughness: clamp((e.v.rough ?? 48) / 100, 0.025, 1),
          metalness: clamp((e.v.metal ?? 0) / 100, 0, 1),
          emissive: color,
          emissiveIntensity: clamp((e.v.glow ?? 0) / 100, 0, 20),
        });
  const finish = e.finish;
  if (finish && mat instanceof MeshPhysicalMaterial && standard) {
    mat.clearcoat = (finish.coat ?? 0) / 100;
    mat.clearcoatRoughness = (finish.polish ?? 10) / 100;
    mat.sheen = (finish.sheen ?? 0) / 100;
    mat.sheenColor.copy(mat.color);
    mat.ior = finish.ior ?? 1.5;
    mat.transmission = (finish.transmit ?? 0) / 100;
    mat.thickness = finish.thickness ?? 0.5;
    if (finish.radiance) mat.emissive.set(finish.radiance);
  }
  if (patch && !wire) {
    const painted = mat as MeshStandardMaterial;
    if (patch.color) painted.color?.set(patch.color);
    if (standard) {
      if (patch.rough !== undefined) painted.roughness = clamp(patch.rough / 100, 0.025, 1);
      if (patch.metal !== undefined) painted.metalness = clamp(patch.metal / 100, 0, 1);
      if (painted.emissive && patch.glow !== undefined) {
        painted.emissive.copy(painted.color);
        painted.emissiveIntensity = clamp(patch.glow / 100, 0, 12);
      }
    }
  }
  mat.visible = original?.visible !== false && !patch?.mute;
  if (source?.vertexColors) mat.vertexColors = true;
  if (source?.alphaMap && 'alphaMap' in mat) mat.alphaMap = source.alphaMap;
  mat.side = DoubleSide;
  mat.opacity = opacity;
  mat.transparent = card || opacity < 1 || !!source?.transparent;
  mat.depthWrite = opacity >= 0.995 && source?.depthWrite !== false;
  mat.alphaTest = card ? 0.012 : source?.alphaTest || 0;
  stage.resources.add(mat);
  return mat;
}
export function buildStage(
  sc: Scene,
  items: Entry[],
  f: number,
  art: ArtSource,
  mode: RenderMode,
  image?: (id: string) => HTMLImageElement | undefined
): Stage {
  const pose = stagePose(sc, items, f),
    scene = new World(),
    sky = items.find((e) => e.o.role === 'World' && !e.hidden);
  const stage: Stage = {
    ...pose,
    sc,
    mode,
    scene,
    sky,
    batches: [],
    options: settings(sc),
    drawables: new Map(),
    meshes: [],
    resources: new Set(),
  };
  scene.add(stage.root);
  const groups = new Map<string, Mesh[]>();
  const maps = new Map<HTMLImageElement, Texture>();
  function blockMap(id?: string) {
    const source = id && image?.(id);
    if (!source) return;
    const existing = maps.get(source);
    if (existing) return existing;
    const tex = new Texture(source);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    maps.set(source, tex);
    stage.resources.add(tex);
    return tex;
  }
  const texturePool = new Map<unknown, { a: NonNullable<ReturnType<ArtSource>>; tex: CanvasTexture }>();
  function texture(e: Entry, cutout = false) {
    // The same base map may cover very different pieces of artwork. Only data
    // maps share their unmasked texture; card albedo is local to its actor.
    const key = cutout ? e : e.texture || e.layer || e;
    const cached = texturePool.get(key);
    if (cached) return cached;
    const a = art(e, cutout);
    if (!a) return;
    const tex = new CanvasTexture(a.canvas);
    tex.colorSpace = SRGBColorSpace;
    stage.resources.add(tex);
    stage.resources.add({
      dispose() {
        a.canvas.width = 1;
        a.canvas.height = 1;
      },
    });
    const bundle = { a, tex };
    texturePool.set(key, bundle);
    return bundle;
  }
  const linearPool = new Map<Texture, Texture>();
  function materialMaps(e: Entry, mat: Material) {
    const finish = e.finish;
    if (!finish?.maps || (mode !== 'Lit' && mode !== 'Cinematic' && mode !== 'Unlit')) return;
    // A single texture may drive a color and a data socket. The maps need
    // independent color-space flags without another round of rasterization.
    for (const [k, pic] of Object.entries(finish.maps)) {
      if (!pic) continue;
      const tex = texture({ ...e, texture: pic })?.tex;
      if (!tex) continue;
      if (k === 'emit') {
        if (mat instanceof MeshStandardMaterial) {
          mat.emissiveMap = tex;
          mat.emissiveIntensity = finish.glow ? finish.glow / 100 : 1;
        }
        continue;
      }
      let slot = linearPool.get(tex);
      if (!slot) {
        slot = tex.clone();
        slot.colorSpace = NoColorSpace;
        slot.needsUpdate = true;
        linearPool.set(tex, slot);
        stage.resources.add(slot);
      }
      if (k === 'alpha' && (mat instanceof MeshStandardMaterial || mat instanceof MeshBasicMaterial)) {
        mat.alphaMap = slot;
        mat.transparent = true;
        mat.alphaTest = 0.005;
        mat.depthWrite = false;
      }
      if (!(mat instanceof MeshStandardMaterial)) continue;
      if (k === 'normal') {
        mat.normalMap = slot;
        mat.normalScale.setScalar((finish.normalScale ?? 100) / 100);
      }
      if (k === 'height') {
        mat.bumpMap = slot;
        mat.bumpScale = (finish.bump ?? 32) / 100;
      }
      if (k === 'rough') {
        mat.roughnessMap = slot;
        mat.roughness = 1;
      }
      if (k === 'metal') {
        mat.metalnessMap = slot;
        mat.metalness = 1;
      }
      if (k === 'ao') {
        mat.aoMap = slot;
        mat.aoMapIntensity = (finish.occlusion ?? 100) / 100;
      }
    }
  }
  let pointBudget = 800000;
  // Build artwork first. A card may itself render another 3D composition.
  for (const { body, e, model } of stage.actors.values()) {
    if (e.hidden) {
      if (model) model.visible = false;
      continue;
    }
    let visual: Object3D | undefined;
    if (e.o.role === 'Block') {
      const map = e.texture ? texture(e)?.tex : blockMap(e.src);
      const mesh = new Mesh(primitive(e.o.shape), surface(stage, e, undefined, map));
      if (!e.layer && !e.offsets && !e.finish?.maps && !map && e.v.opacity === 100) {
        const key = [e.o.shape, e.color, e.o.shading, e.v.rough, e.v.metal, e.v.glow].join('/');
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(mesh);
      }
      mesh.scale.set(safeSize(e.v.wide3), safeSize(e.v.high3), safeSize(e.v.deep3));
      visual = mesh;
    } else if (e.o.role === 'Card') {
      const pixels = texture(e, !!(e.texture && e.layer && e.finish?.maps));
      if (!pixels) continue;
      const { a, tex } = pixels;
      const mat = surface(stage, e, undefined, tex);
      if (a.maps?.orm && mat instanceof MeshStandardMaterial) {
        function slot(canvas: HTMLCanvasElement, color = false) {
          const image = new CanvasTexture(canvas);
          if (color) image.colorSpace = SRGBColorSpace;
          stage.resources.add(image);
          stage.resources.add({
            dispose() {
              canvas.width = 1;
            },
          });
          return image;
        }
        mat.normalMap = slot(a.maps.normal!);
        mat.aoMap = mat.metalnessMap = mat.roughnessMap = slot(a.maps.orm);
        mat.metalness = mat.roughness = 1;
        mat.emissiveMap = slot(a.maps.emit!, true);
        mat.emissive.set('#ffffff');
        mat.emissiveIntensity = 1;
      }
      const mesh = new Mesh(primitive('Plane'), mat);
      mesh.scale.set(a.w, a.h, 1);
      mesh.position.set(a.cx, -a.cy, 0);
      visual = mesh;
    } else if (model) {
      visual = model;
      const map = e.texture ? texture(e)?.tex : undefined;
      const slots = assets.get(e.src || '')?.surfaces;
      const materials = new Map<Material, Material>();
      const material = (source: Material) => {
        if (materials.has(source)) return materials.get(source)!;
        const result = surface(stage, e, source, map, e.o.slots ? slots?.indexOf(source) : undefined);
        materials.set(source, result);
        return result;
      };
      model.traverse((obj) => {
        if (obj instanceof Light) obj.visible = false;
        if (obj instanceof SkinnedMesh) stage.resources.add(obj.skeleton);
        if (obj instanceof InstancedMesh) stage.resources.add(obj);
        if (obj instanceof Mesh)
          obj.material = Array.isArray(obj.material) ? obj.material.map(material) : material(obj.material);
      });
    }
    if (!visual) continue;
    stage.drawables.set(e.id, visual);
    if (!visual.parent) body.add(visual);
    visual.traverse((obj) => {
      if (!(obj instanceof Mesh)) return;
      if (e.finish?.maps)
        for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) materialMaps(e, m);
      if (
        e.offsets?.length &&
        obj.geometry.attributes.position &&
        obj.geometry.attributes.position.count * e.offsets.length <= pointBudget
      ) {
        // Imported and primitive geometries are shared. Work on a stage-owned copy.
        const geo = obj.geometry.clone();
        stage.resources.add(geo);
        obj.geometry = geo;
        const pos = geo.attributes.position,
          uv = geo.attributes.uv,
          count = pos.count;
        pointBudget -= count * e.offsets.length;
        if (!geo.attributes.normal) geo.computeVertexNormals();
        for (const offset of e.offsets) {
          const normal = geo.attributes.normal;
          for (let index = 0; index < count; index++) {
            const x = pos.getX(index),
              y = pos.getY(index),
              z = pos.getZ(index);
            const [dx, dy, dz] = offset({
              x,
              y,
              z,
              index,
              local: index,
              part: stage.meshes.length,
              count,
              u: uv?.getX(index) ?? x + 0.5,
              v: uv ? 1 - uv.getY(index) : 0.5 - y,
              nx: normal.getX(index),
              ny: normal.getY(index),
              nz: normal.getZ(index),
            });
            pos.setXYZ(index, x + dx, y + dy, z + dz);
          }
          pos.needsUpdate = true;
          geo.computeVertexNormals();
        }
        geo.computeBoundingBox();
        geo.computeBoundingSphere();
      }
      obj.castShadow = e.o.cast !== false && e.o.role !== 'Card';
      obj.receiveShadow = e.o.receive !== false;
      obj.userData.kineticID = e.id;
      stage.meshes.push(obj);
      if (e.o.role === 'Card') obj.renderOrder = 1;
    });
  }
  lighting(stage, sky?.src ? image?.(sky.src) : undefined);
  scene.updateMatrixWorld(true);
  // Preserve individual transforms and hit targets, but render repeated solid
  // primitives in a single instanced draw per surface in a procedural pass.
  for (const originals of groups.values())
    if (originals.length > 1) {
      const first = originals[0],
        group = new InstancedMesh(first.geometry, first.material, originals.length);
      originals.forEach((o, i) => group.setMatrixAt(i, o.matrixWorld));
      group.visible = false;
      group.castShadow = first.castShadow;
      group.receiveShadow = first.receiveShadow;
      group.instanceMatrix.needsUpdate = true;
      scene.add(group);
      stage.batches.push({ group, originals });
      stage.resources.add(group);
    }
  return stage;
}
export function disposeStage(stage: Stage) {
  for (const handle of stage.resources) handle.dispose();
  stage.resources.clear();
}
