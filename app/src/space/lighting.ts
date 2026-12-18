import { rnd } from '@/model/math';
import { toRad, type Spatial } from './data';
export const looks = {
  Softbox: {
    colors: ['#fff2d9', '#b3d7ff', '#ffdfc1'],
    energy: [2.15, 0.66, 1.38],
    sky: 'Gradient',
    top: '#273545',
    ground: '#96a4b4',
    ambient: 0.67,
    fog: 5,
    temp: 2,
    sat: 92,
    contrast: 104,
    vig: 12,
  },
  'Golden hour': {
    colors: ['#ffcb7a', '#879bd2', '#ff9554'],
    energy: [2.7, 0.6, 2.5],
    sky: 'Sunset',
    top: '#822f48',
    ground: '#ffbe9c',
    ambient: 0.58,
    fog: 19,
    temp: 28,
    sat: 114,
    contrast: 107,
    vig: 20,
  },
  Moonlight: {
    colors: ['#81abff', '#6588ef', '#e3f9ff'],
    energy: [1.4, 0.28, 2.7],
    sky: 'Night',
    top: '#0d1735',
    ground: '#384d72',
    ambient: 0.15,
    fog: 25,
    temp: -23,
    sat: 96,
    contrast: 111,
    vig: 38,
  },
  'Neon split': {
    colors: ['#fb5083', '#408bff', '#48ffea'],
    energy: [2.6, 1.7, 3.8],
    sky: 'Gradient',
    top: '#261039',
    ground: '#263062',
    ambient: 0.24,
    fog: 14,
    temp: -8,
    sat: 110,
    contrast: 106,
    vig: 37,
  },
  Noir: {
    colors: ['#fffaf1', '#b6c5e3', '#ffffff'],
    energy: [3.3, 0.09, 3.8],
    sky: 'Gradient',
    top: '#0c0d0f',
    ground: '#404650',
    ambient: 0.13,
    fog: 7,
    temp: 0,
    sat: 0,
    contrast: 138,
    vig: 60,
  },
} as const;
export type Look = keyof typeof looks;

interface LampPlan {
  label: NonNullable<Spatial['lighting']>;
  o: Spatial;
  v: Record<string, number>;
  color: string;
}
/** Scene and graph lighting share the same geometry, intensities, grading and
 * palette. Values returned here are centred, never tied to timeline objects. */
export function lightingPlan(h: number, id: Look, sky: boolean, angle: number, power: number) {
  const v = looks[id],
    entries: LampPlan[] = [];
  (['Key', 'Fill', 'Rim'] as const).forEach((label, i) => {
    const a = toRad(angle + [-42, 58, 148][i]),
      r = h * 1.18;
    const elevation = [id === 'Golden hour' ? 0.26 : 1.06, 0.4, 0.69][i];
    entries.push({
      label,
      o: { role: 'Light', light: 'Directional', targetMode: 'Target', cast: i === 0 },
      v: { x: r * Math.sin(a), y: -h * elevation, z: -r * Math.cos(a), power3: rnd(power * v.energy[i], 3) },
      color: v.colors[i],
    });
  });
  if (sky)
    entries.push({
      label: 'Sky',
      o: { role: 'World', sky: v.sky, ground: v.ground },
      v: {
        ambient3: v.ambient,
        skyAngle: angle,
        fog3: v.fog,
        reflect3: id === 'Softbox' ? 0.48 : 0.28,
        bloom3: id === 'Neon split' ? 82 : 21,
        warmth3: v.temp,
        contrast3: v.contrast,
        saturation3: v.sat,
        vignette3: v.vig,
      },
      color: v.top,
    });
  return entries;
}
