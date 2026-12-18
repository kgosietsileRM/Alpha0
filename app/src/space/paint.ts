import { settings } from '@/studio/settings';
import {
  Color,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PCFSoftShadowMap,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import { clamp } from '@/model/math';
import { cinematic } from './cinema';
import { disposeStage, type Stage } from './scene';
import type { Lens } from './pose';

let gl: WebGLRenderer | undefined;
let fallback = false;
export const engineName = () => (fallback ? 'CPU · Basic' : 'WebGL 2');
function renderer() {
  if (gl || fallback) return gl;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', {
    powerPreference: settings().power as WebGLPowerPreference,
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    preserveDrawingBuffer: false,
  });
  if (!context) {
    fallback = true;
    return;
  }
  gl = new WebGLRenderer({ canvas, context, alpha: true, antialias: false, preserveDrawingBuffer: false });
  gl.setClearColor(0, 0);
  gl.outputColorSpace = SRGBColorSpace;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    fallback = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    fallback = false;
  });
  return gl;
}
/** A rotating pair of in-flight frames keeps shared GL programs warm without
 * accumulating per-frame materials, shadow buffers or bone textures. */
let previous: Stage | undefined, working: Stage | undefined;
export function keepWork(stage?: Stage) {
  if (working && working !== stage && working !== previous) disposeStage(working);
  working = stage;
}
export function finish(stage: Stage) {
  if (previous && previous !== stage && previous !== working) disposeStage(previous);
  previous = stage;
}
export function paintStage(
  dest: HTMLCanvasElement,
  stage: Stage,
  cam: Lens = stage.camera,
  ids?: Set<string>,
  sky = true,
  output = false,
  scope = false
) {
  const { scene, options } = stage,
    ctx = dest.getContext('2d')!,
    w = dest.width,
    h = dest.height;
  const background = scene.background,
    fog = scene.fog;
  if (cam !== stage.camera) scene.fog = null;
  if (!sky) scene.background = null;
  for (const [id, o] of stage.drawables) o.visible = !ids || ids.has(id);
  try {
    const gpu = renderer();
    if (!gpu || fallback) {
      cpu(ctx, stage, cam, w, h, sky);
      return;
    }
    if (!ids)
      for (const { group, originals } of stage.batches) {
        group.visible = true;
        for (const o of originals) o.visible = false;
      }
    // Antialias by downsampling instead of keeping a 4x MSAA color/depth pair
    // allocated behind every pane, including mobile and software GL contexts.
    const ratio =
      cam !== stage.camera
        ? 1
        : output
          ? options.aa
            ? Math.max(1, Math.min(1.5, 4096 / Math.max(w, h), Math.sqrt(2700000 / (w * h))))
            : 1
          : options.quality;
    const scale = clamp(Math.min(ratio, Math.sqrt(8400000 / (w * h))), 0.25, 2);
    const rw = Math.max(1, Math.round(w * scale)),
      rh = Math.max(1, Math.round(h * scale));
    const cw = gpu.domElement.width,
      ch = gpu.domElement.height;
    if (cw < rw || ch < rh || (!output && cw * ch > 1650000 && rw * rh < 850000)) gpu.setSize(rw, rh, false);
    // Reuse a single backbuffer across camera, thumbnails and working views.
    gpu.setViewport(0, 0, rw, rh);
    gpu.shadowMap.enabled = options.shadows && (stage.mode === 'Lit' || stage.mode === 'Cinematic');
    gpu.shadowMap.type = stage.mode === 'Cinematic' ? PCFSoftShadowMap : PCFShadowMap;
    if ((scope || stage.mode === 'Cinematic') && cam === stage.camera)
      cinematic(gpu, scene, cam, stage.shot.v, stage.sky?.v, rw / stage.sc.w, rw, rh, scope);
    else gpu.render(scene, cam);
    if (gpu.getContext().isContextLost()) {
      cpu(ctx, stage, cam, w, h, sky);
      return;
    }
    ctx.drawImage(gpu.domElement, 0, gpu.domElement.height - rh, rw, rh, 0, 0, w, h);
  } catch (error) {
    console.warn('Using the basic 3D rasterizer', error);
    fallback = true;
    for (const [id, o] of stage.drawables) o.visible = !ids || ids.has(id);
    cpu(ctx, stage, cam, w, h, sky);
  } finally {
    scene.background = background;
    scene.fog = fog;
    for (const { group } of stage.batches) group.visible = false;
    for (const o of stage.drawables.values()) o.visible = true;
  }
}

type UV = [number, number];
type Face = {
  points: Vector3[];
  z: number;
  mat: MeshBasicMaterial | MeshStandardMaterial;
  color: string;
  uv?: UV[];
};
/** Restricted browsers without WebGL2 can still edit and output a previs frame.
 * Triangles use painter ordering, directional shading, and affine texture spans. */
function cpu(ctx: CanvasRenderingContext2D, stage: Stage, cam: Lens, w: number, h: number, sky: boolean) {
  ctx.save();
  if (sky) {
    if (stage.skyImage) ctx.drawImage(stage.skyImage, 0, 0, w, h);
    else if (stage.scene.background instanceof Color) {
      ctx.fillStyle = stage.scene.background.getStyle();
      ctx.fillRect(0, 0, w, h);
    }
  }
  const faces: Face[] = [];
  const light = stage.studyLight?.direction ?? new Vector3(-0.4, 0.7, 0.6).normalize();
  const pv = new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  for (const mesh of stage.meshes) {
    if (!stage.drawables.get(mesh.userData.kineticID)?.visible) continue;
    const geo = mesh.geometry,
      index = geo.index,
      uv = geo.attributes.uv;
    if (!geo.attributes.position) continue;
    const n = index?.count ?? geo.attributes.position.count;
    const ids = (i: number) => (index ? index.getX(i) : i);
    const materials = mesh.material;
    for (let i = 0; i < n - 2 && faces.length < 60000; i += 3) {
      const mat = (
        Array.isArray(materials)
          ? materials[geo.groups.find((g) => i >= g.start && i < g.count + g.start)?.materialIndex ?? 0]
          : materials
      ) as MeshStandardMaterial | MeshBasicMaterial;
      if (!mat || !mat.visible || mat.opacity <= 0) continue;
      const tri = [ids(i), ids(i + 1), ids(i + 2)],
        pts = tri.map((j) => mesh.getVertexPosition(j, new Vector3()).applyMatrix4(mesh.matrixWorld));
      const normal = pts[1].clone().sub(pts[0]).cross(pts[2].clone().sub(pts[0])).normalize();
      const shade = mat instanceof MeshBasicMaterial ? 1 : 0.28 + 0.72 * Math.max(0, normal.dot(light));
      const tint = (mat.color || new Color()).clone().multiplyScalar(shade);
      if (stage.studyLight && !(mat instanceof MeshBasicMaterial)) tint.multiply(stage.studyLight.tint);
      const color = tint.getStyle();
      for (const p of pts) {
        p.applyMatrix4(pv);
        p.x = ((p.x + 1) * w) / 2;
        p.y = ((1 - p.y) * h) / 2;
      }
      if (pts.some((p) => Math.abs(p.z) > 1 || !isFinite(p.x))) continue;
      const uvs: UV[] | undefined =
        uv && mat.map
          ? tri.map((j) => [uv.getX(j), mat.map!.flipY ? 1 - uv.getY(j) : uv.getY(j)])
          : undefined;
      faces.push({ points: pts, z: pts[0].z + pts[1].z + pts[2].z, mat, color, uv: uvs });
    }
  }
  faces.sort((a, b) => b.z - a.z);
  for (const face of faces) {
    const {
      points: [a, b, c],
      mat,
    } = face;
    ctx.globalAlpha = mat.opacity;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.closePath();
    if (mat.wireframe) {
      ctx.strokeStyle = face.color;
      ctx.stroke();
      continue;
    }
    const img = mat.map?.image;
    if (img?.width && face.uv) {
      const [[u, v], [s, t], [m, n]] = face.uv.map(([x, y]) => [x * img.width, y * img.height]);
      const d = (s - u) * (n - v) - (t - v) * (m - u);
      if (Math.abs(d) > 0.000001) {
        const X = ((b.x - a.x) * (n - v) - (c.x - a.x) * (t - v)) / d,
          Y = ((b.y - a.y) * (n - v) - (c.y - a.y) * (t - v)) / d;
        const U = ((c.x - a.x) * (s - u) - (b.x - a.x) * (m - u)) / d,
          V = ((c.y - a.y) * (s - u) - (b.y - a.y) * (m - u)) / d;
        ctx.save();
        ctx.clip();
        ctx.transform(X, Y, U, V, a.x - X * u - U * v, a.y - Y * u - V * v);
        ctx.drawImage(img, 0, 0);
        ctx.restore();
        continue;
      }
    }
    ctx.fillStyle = ctx.strokeStyle = face.color;
    ctx.lineWidth = 0.6;
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
