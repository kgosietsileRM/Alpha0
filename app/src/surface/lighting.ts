import { clamp, mod } from '@/model/math';

// Camera-relative look development. Nothing here is a scene light or part
// of a baked map. Both studies use the same key / fill pairs and EV scale.
export const rigs = {
  Softbox: { key: '#fff4e9', fill: '#bbdcff', power: 1.04, bounce: 0.28, sky: 0.77 },
  Daylight: { key: '#fffbea', fill: '#a6d8ff', power: 1.18, bounce: 0.4, sky: 1.1 },
  Dusk: { key: '#ffae60', fill: '#8a9bff', power: 1.17, bounce: 0.53, sky: 0.42 },
  Neon: { key: '#63eaff', fill: '#ff56a0', power: 1.15, bounce: 1.06, sky: 0.16 },
  Rim: { key: '#ffe8d8', fill: '#88c9ff', power: 1.28, bounce: 0.88, sky: 0.27 },
} as const;
export type Rig = { name: keyof typeof rigs; angle: number; height: number; exposure: number };
export const softbox: Rig = { name: 'Softbox', angle: -123, height: 46, exposure: 0 };
export function swivel(rig: Rig, dx: number, dy: number, width: number): Rig {
  const scale = 1 / Math.max(100, width);
  return {
    ...rig,
    angle: mod(rig.angle + dx * 310 * scale + 180, 360) - 180,
    height: clamp(rig.height - dy * 132 * scale, 3, 88),
  };
}
export function rigLamps(rig: Rig) {
  const { key, fill, power, bounce } = rigs[rig.name];
  const rim = rig.name === 'Rim';
  return [
    { color: key, power, angle: rig.angle, height: rim ? rig.height * 0.12 : rig.height },
    { color: fill, power: bounce, angle: rig.angle + 148, height: rim ? 4 : rig.name === 'Neon' ? 17 : 27 },
  ];
}
/** Post-exposure also works when the browser has no GL context. It never
 * writes to the graph's pixels; only the dedicated proof receives it. */
export function expose(c: HTMLCanvasElement, ev: number) {
  if (!ev) return;
  const g = c.getContext('2d')!,
    img = g.getImageData(0, 0, c.width, c.height),
    d = img.data;
  const table = new Uint8ClampedArray(256),
    gain = 2 ** ev;
  for (let i = 0; i < table.length; i++) {
    const a = i / 255,
      linear = gain * (a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4);
    table[i] = 255 * (linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055);
  }
  for (let j = 0; j < d.length; j += 4) {
    d[j] = table[d[j]];
    d[j + 1] = table[d[j + 1]];
    d[j + 2] = table[d[j + 2]];
  }
  g.putImageData(img, 0, 0);
}
