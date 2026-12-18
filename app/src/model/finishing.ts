import { lensFor, pictureTools, layerDials } from '@/fx/catalog';
import { FX } from './constants';
import type { Effect, EffectSettings, Layer, Mask, PropertyTrack } from './types';
import { clamp, copy, mix, uid } from './math';

// Effect instance IDs keep automation attached to a module during reordering.
// Unedited controls have *implicit* defaults; merely opening an inspector must
// not allocate project tracks or change the result of loading an old project.
export const fxParams: Record<string, [string, number, number, number, string]> = {
  ...layerDials,
  mix: ['Effect mix', 100, 0, 100, '%'],
  direction: ['Direction', 45, -180, 180, '°'],
  softness: ['Softness', 100, 0, 300, '%'],
  frequency: ['Speed', 100, -300, 300, '%'],
  period: ['Wavelength', 100, 5, 400, '%'],
  phase: ['Phase', 0, -180, 180, '°'],
  radius: ['Radius', 100, 10, 200, '%'],
  centerX: ['Center X', 50, 0, 100, '%'],
  centerY: ['Center Y', 50, 0, 100, '%'],
  axisY: ['Vertical', 100, 0, 200, '%'],
};
export function fxControls(type: string) {
  const kind = lensFor(type);
  if (kind) {
    const { primary, params } = pictureTools[kind];
    return ['mix', ...Object.keys(params).filter((k) => k !== primary && k !== 'mix')];
  }
  const specific: Record<string, string[]> = {
    shadow: ['direction', 'softness'],
    shake: ['frequency', 'axisY'],
    wave: ['period', 'frequency', 'phase'],
    vignette: ['radius', 'centerX', 'centerY'],
  };
  return ['mix', ...(specific[type] || [])];
}
export const fxKey = (id: string, part: string) => `${id}__${part}`;
export function fxDetail(l: Layer, k: string) {
  if (!k.includes('__')) return;
  const split = k.lastIndexOf('__'),
    id = k.slice(0, split),
    part = k.slice(split + 2);
  if (!Object.hasOwn(fxParams, part)) return;
  const fx = l.fx?.find((f) => f.id === id);
  if (!fx || !fxControls(fx.type).includes(part)) return;
  const [title, initial] = fxParams[part];
  return { label: `${FX[fx.type][0]} · ${title}`, v: initial };
}
/** List controls without creating tracks. A freshly added module can be
 * animated immediately via the graph, an expression or the Inspector. */
export function finishChannels(l: Layer) {
  const keys: string[] = [];
  if (l.matte) keys.push('matteMix', 'matteBlack', 'matteWhite', 'matteSoft');
  if (l.motionSamples) keys.push('shutter', 'phaseBlur');
  if (l.constraint && l.target) {
    keys.push('follow');
    if (['Position', 'Look at', 'IK'].includes(l.constraint)) keys.push('followX', 'followY');
    if (['Rotation', 'Look at', 'IK'].includes(l.constraint)) keys.push('followAngle');
    if (l.constraint === 'Scale') keys.push('followScale');
  }
  for (const item of l.fx) for (const k of fxControls(item.type)) keys.push(fxKey(item.id, k));
  for (const mask of l.masks) if (mask.kind === 'Rectangle' && !mask.points) keys.push(mask.id + 'round');
  return keys;
}
export function limitFinish(l: Layer, k: string, v: number) {
  if (k.includes('__') && fxDetail(l, k)) {
    const [, , low, high] = fxParams[k.slice(k.lastIndexOf('__') + 2)];
    return clamp(v, low, high);
  }
  if (k.endsWith('round') && l.masks.some((m) => m.id + 'round' === k)) return Math.max(0, v);
  switch (k) {
    case 'matteMix':
    case 'matteBlack':
    case 'matteWhite':
    case 'follow':
      return clamp(v, 0, 100);
    case 'followScale':
      return clamp(v, 0, 250);
    case 'shutter':
      return clamp(v, 0, 720);
    case 'phaseBlur':
      return clamp(v, -360, 360);
    case 'skewY':
      return clamp(v, -89, 89);
    case 'matteSoft':
      return clamp(v, 0, 120);
  }
  return v;
}
export const effectBlends = ['Normal', 'Multiply', 'Screen', 'Overlay', 'Soft Light', 'Add', 'Difference'];
export function captureFX(l: Layer, fx: Effect): EffectSettings {
  const extra: Record<string, PropertyTrack> = {};
  for (const part of fxControls(fx.type)) {
    const t = l.props[fxKey(fx.id, part)];
    if (t) extra[part] = copy(t);
  }
  const { type, blend, color, light, vertical } = fx;
  return { type, blend, color, light, vertical, t: copy(l.props[fx.id]), extra };
}
export function restoreFX(l: Layer, fx: Effect, from: EffectSettings) {
  const { blend, color, light, vertical } = from;
  Object.assign(fx, { blend, color, light, vertical });
  for (const k of fxControls(fx.type)) {
    const t = from.extra?.[k];
    if (t && Number.isFinite(t.v) && Array.isArray(t.keys)) l.props[fxKey(fx.id, k)] = copy(t);
  }
}
export function clearDetails(l: Layer, fx: Effect) {
  delete fx.blend;
  delete fx.color;
  delete fx.light;
  delete fx.vertical;
  for (const part of fxControls(fx.type)) delete l.props[fxKey(fx.id, part)];
}
export const maskChannels: Record<string, string> = {
  x: 'X offset',
  y: 'Y offset',
  w: 'Width',
  h: 'Height',
  rot: 'Rotation',
  op: 'Opacity',
  soft: 'Feather',
  ex: 'Expansion',
  round: 'Corner radius',
  morph: 'Morph',
};
export function nameMasks(l: Layer) {
  l.masks.forEach((mask, i) => {
    for (const [suffix, title] of Object.entries(maskChannels)) {
      const t = l.props[mask.id + suffix];
      if (t) t.label = `Mask ${i + 1} · ${title}`;
    }
  });
}
export function arrangeMask(l: Layer, id: string, operation: 'copy' | 'up' | 'down') {
  const index = l.masks.findIndex((m) => m.id === id);
  if (index < 0) return;
  if (operation === 'copy') {
    const next: Mask = { ...copy(l.masks[index]), id: uid() };
    l.masks.splice(index + 1, 0, next);
    for (const channel of Object.keys(maskChannels)) {
      const t = l.props[id + channel];
      if (t) l.props[next.id + channel] = copy(t);
    }
  } else {
    const other = index + (operation === 'up' ? -1 : 1);
    if (!l.masks[other]) return;
    [l.masks[index], l.masks[other]] = [l.masks[other], l.masks[index]];
  }
  nameMasks(l);
}
// All operations are in unpremultiplied sRGB and preserve source coverage.
export function stylize(pixels: Uint8ClampedArray, fx: Effect, amount: number) {
  if (fx.type === 'poster') {
    const step = 255 / (clamp(Math.round(amount), 2, 64) - 1);
    for (let i = 0; i < pixels.length; i += 4)
      for (let j = i; j < i + 3; j++) pixels[j] = Math.round(pixels[j] / step) * step;
    return;
  }
  const bytes = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const a = bytes(fx.color || '#202344'),
    b = bytes(fx.light || '#ffba73'),
    k = clamp(amount / 100, 0, 1);
  for (let i = 0; i < pixels.length; i += 4) {
    const y = (pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722) / 255;
    for (let j = 0; j < 3; j++) pixels[i + j] = mix(pixels[i + j], mix(a[j], b[j], y), k);
  }
}
export function matteLevels(
  pixels: Uint8ClampedArray,
  luma: boolean,
  black: number,
  white: number,
  amount: number,
  invert: boolean
) {
  const lo = clamp(black / 100, 0, 1),
    range = Math.max(0.0001, clamp(white / 100, 0, 1) - lo),
    strength = clamp(amount / 100, 0, 1);
  for (let i = 0; i < pixels.length; i += 4) {
    const light = luma ? (pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722) / 255 : 1;
    const coverage = clamp(((light * pixels[i + 3]) / 255 - lo) / range, 0, 1);
    pixels[i + 3] = 255 * mix(1, invert ? 1 - coverage : coverage, strength);
  }
}
