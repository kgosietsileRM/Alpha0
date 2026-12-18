import {
  CanvasTexture,
  DirectionalLight,
  EquirectangularReflectionMapping,
  HemisphereLight,
  Light,
  SRGBColorSpace,
  Vector3,
  type Camera,
} from 'three';
import type { Stage } from '@/space/scene';
import { rigs, rigLamps, type Rig } from './lighting';
let studio: CanvasTexture | undefined;
/** A neutral sweep, side flags and soft boxes for glossy highlights. Reuse
 * the filtered environment across studies instead of rebuilding it per drag. */
function sweep() {
  if (studio) return studio;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext('2d')!,
    grad = g.createLinearGradient(0, 0, 0, 256);
  for (const [y, c] of [
    [0, '#cbd6e8'],
    [0.32, '#8b94a4'],
    [0.48, '#393b43'],
    [0.51, '#171821'],
    [0.58, '#5f6068'],
    [0.9, '#33343b'],
    [1, '#2a2a34'],
  ] as const)
    grad.addColorStop(y, c);
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 256);
  for (const [x, y, w, h, c] of [
    [23, 28, 47, 121, '#f0f7ff'],
    [107, 35, 81, 33, '#fcf6f2'],
    [206, 61, 15, 90, '#181821'],
    [229, 60, 22, 88, '#fffafa'],
    [303, 39, 102, 47, '#ffffff'],
    [428, 26, 30, 155, '#0c0d13'],
    [462, 75, 10, 77, '#d7ddeb'],
  ] as const) {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  }
  studio = new CanvasTexture(canvas);
  studio.mapping = EquirectangularReflectionMapping;
  studio.colorSpace = SRGBColorSpace;
  return studio;
}
export function lightStudy(stage: Stage, cam: Camera, rig: Rig) {
  const { scene } = stage;
  for (const o of [...scene.children]) if (o instanceof Light) scene.remove(o);
  const setup = rigs[rig.name];
  const lamps = rigLamps(rig);
  scene.environment = sweep();
  scene.environmentIntensity = setup.sky * 0.94;
  scene.environmentRotation.y = ((rig.angle + 90) * Math.PI) / 180;
  scene.add(new HemisphereLight('#fffaff', '#8a8499', 0.63 * setup.sky));
  lamps.forEach(({ angle, height, color, power }, i) => {
    const dir = (angle * Math.PI) / 180,
      rise = (height * Math.PI) / 180;
    const v = new Vector3(Math.cos(dir) * Math.cos(rise), -Math.sin(dir) * Math.cos(rise), Math.sin(rise));
    if (i === 1) v.z -= rig.name === 'Neon' ? 0.17 : 0.63;
    v.normalize().applyQuaternion(cam.quaternion);
    const light = new DirectionalLight(color, power * (i === 0 ? 2.18 : 2.4));
    light.position.copy(v).multiplyScalar(stage.sc.h);
    scene.add(light);
    if (!i) stage.studyLight = { direction: v, tint: light.color };
  });
}
