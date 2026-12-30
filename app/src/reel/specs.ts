import { pictureTools, soundTools } from '@/fx/catalog';
import type { Domain, Pass, Settings, Unit } from './types';
import type { Layer } from '@/model/types';
import { clamp, uid } from '@/model/math';
export type Dial = [name: string, min: number, max: number, initial: number, unit?: string, step?: number];
export interface Processor {
  title: string;
  type: Domain;
  icon: string;
  about: string;
  params: Record<string, Dial>;
}
const audio = (title: string, icon: string, about: string, params: Processor['params']): Processor => ({
  title,
  type: 'audio',
  icon,
  about,
  params,
});
const image = (title: string, icon: string, about: string, params: Processor['params']): Processor => ({
  title,
  type: 'image',
  icon,
  about,
  params,
});
const mix: Dial = ['Mix', 0, 100, 30, '%'],
  feedback: Dial = ['Feedback', 0, 89, 35, '%'],
  threshold: Dial = ['Threshold', -60, 0, -20, 'dB'],
  attack: Dial = ['Attack', 0.5, 100, 8, 'ms', 0.5],
  release: Dial = ['Release', 10, 1000, 150, 'ms'];
export const processors = {
  avEQ: audio(
    'Three-band EQ',
    'SlidersHorizontal',
    'Balance bass below 220 Hz, mids and treble above 3.2 kHz.',
    {
      bass: ['Bass', -18, 18, 3, 'dB', 0.5],
      mid: ['Mid', -18, 18, 0, 'dB', 0.5],
      treble: ['Treble', -18, 18, 2, 'dB', 0.5],
    }
  ),
  avHigh: audio('High-pass', 'Filter', 'Remove rumble and reduce microphone handling noise.', {
    hz: ['Cutoff', 20, 2200, 85, 'Hz'],
  }),
  avLow: audio('Low-pass', 'Waves', 'Reduce brightness or create a distant, muffled sound.', {
    hz: ['Cutoff', 80, 17000, 2500, 'Hz'],
  }),
  avCompressor: audio('Compressor', 'Gauge', 'Tame peaks with a linked stereo detector and makeup gain.', {
    threshold,
    ratio: ['Ratio', 1, 20, 4, ':1', 0.5],
    attack,
    release,
    makeup: ['Makeup', 0, 18, 3, 'dB', 0.5],
  }),
  avGate: audio(
    'Noise gate',
    'AudioLines',
    'Attenuate quiet gaps, with separate opening and recovery times.',
    { threshold: ['Threshold', -80, -6, -42, 'dB'], range: ['Reduction', 1, 80, 35, 'dB'], attack, release }
  ),
  avDelay: audio('Stereo delay', 'Waves', 'Offset stereo repeats with cross-channel feedback.', {
    ms: ['Time', 5, 1500, 375, 'ms'],
    feedback,
    cross: ['Crossfeed', 0, 100, 80, '%'],
    mix,
  }),
  avEcho: audio('Echo', 'AudioWaveform', 'Add a repeating, progressively darker reflection.', {
    ms: ['Time', 20, 1250, 210, 'ms'],
    feedback,
    damping: ['Damping', 0, 95, 48, '%'],
    mix,
  }),
  avReverb: audio(
    'Room reverb',
    'WavesLadder',
    'Four reflected paths with diffusion and high-frequency absorption.',
    {
      room: ['Room size', 1, 100, 54, '%'],
      decay: ['Decay', 5, 95, 65, '%'],
      damping: ['Damping', 0, 95, 42, '%'],
      mix,
    }
  ),
  avDrive: audio('Soft saturation', 'Flame', 'Warm, level-compensated soft clipping.', {
    drive: ['Drive', 0, 30, 9, 'dB', 0.5],
    mix: ['Mix', 0, 100, 60, '%'],
  }),
  avWidth: audio('Stereo width', 'ArrowLeftRight', 'Adjust side energy. Set to zero for mono.', {
    width: ['Width', 0, 200, 135, '%'],
  }),
  avLimit: audio('Peak limiter', 'Gauge', 'Constrain stereo sample peaks with smooth gain recovery.', {
    ceiling: ['Ceiling', -24, 0, -1, 'dB', 0.1],
    release,
  }),
  ...soundTools,
  avKey: image(
    'Chroma key',
    'Pipette',
    'Remove a key color by hue and saturation. Feather edges and suppress spill.',
    {
      hue: ['Key hue', 0, 360, 120, '°'],
      tolerance: ['Tolerance', 0, 100, 22, '°'],
      soft: ['Soft edge', 1, 100, 16, '°'],
      floor: ['Min. saturation', 1, 100, 22, '%'],
      spill: ['Spill removal', 0, 100, 50, '%'],
    }
  ),
  avGrade: image('Color grade', 'Palette', 'Grade light and color in a single pass.', {
    exposure: ['Exposure', -4, 4, 0.2, 'EV', 0.05],
    contrast: ['Contrast', -100, 100, 10, '%'],
    sat: ['Saturation', -100, 150, 8, '%'],
    warm: ['Warmth', -100, 100, 10, '%'],
    tint: ['Tint', -100, 100, 0, '%'],
  }),
  avTone: image('Shadows & highlights', 'Sunrise', 'Lift dark areas, adjust gamma or recover bright tones.', {
    shadows: ['Shadows', -100, 100, 15, '%'],
    highlights: ['Highlights', -100, 100, -10, '%'],
    gamma: ['Gamma', 0.2, 3, 1, '', 0.01],
  }),
  avGrain: image('Film grain', 'Film', 'Seeded texture locked to the scene frame, including on export.', {
    amount: ['Amount', 0, 100, 17, '%'],
    size: ['Grain size', 1, 6, 2, 'px'],
    seed: ['Seed', 0, 999, 15],
  }),
  avSplit: image('RGB split', 'Layers3', 'Offset red and blue image channels horizontally.', {
    offset: ['Separation', -80, 80, 6, 'px'],
    mix: ['Mix', 0, 100, 80, '%'],
  }),
  avPoster: image('Posterize', 'SwatchBook', 'Reduce each channel to a small number of tones.', {
    steps: ['Steps', 2, 64, 6],
  }),
  avCrop: image('Crop frame', 'Crop', 'Crop each side of the picture in composition space.', {
    left: ['Left', 0, 95, 0, '%'],
    right: ['Right', 0, 95, 0, '%'],
    top: ['Top', 0, 95, 8, '%'],
    bottom: ['Bottom', 0, 95, 8, '%'],
  }),
  avTint: image('Duotone', 'Droplets', 'Map shadows and highlights to two contrasting hues.', {
    a: ['Shadow hue', 0, 360, 226, '°'],
    b: ['Light hue', 0, 360, 34, '°'],
    mix: ['Mix', 0, 100, 70, '%'],
  }),
  avInvert: image('Invert', 'FlipHorizontal2', 'Photographic negative: invert every colour channel of the image.', {
    mix: ['Mix', 0, 100, 100, '%'],
  }),
  avSepia: image('Sepia', 'Sun', 'Warm monochrome tone from the classic sepia matrix.', {
    mix: ['Mix', 0, 100, 85, '%'],
  }),
  avHueShift: image('Hue rotate', 'Palette', 'Rotate every hue around the colour wheel.', {
    angle: ['Angle', -180, 180, 90, '°'],
    mix: ['Mix', 0, 100, 100, '%'],
  }),
  avThreshold: image('Threshold', 'Contrast', 'Push luminance above the level to white and below to black, with a soft edge.', {
    level: ['Level', 0, 255, 128],
    soft: ['Softness', 0, 128, 8],
    mix: ['Mix', 0, 100, 100, '%'],
  }),
  avPixelate: image('Pixelate', 'LayoutGrid', 'Sample the picture in solid blocks.', {
    block: ['Block', 1, 64, 8, 'px'],
    mix: ['Mix', 0, 100, 100, '%'],
  }),
  avVignette: image('Vignette', 'Aperture', 'Darken toward the corners of the picture.', {
    amount: ['Amount', 0, 100, 65, '%'],
    radius: ['Start', 10, 95, 45, '%'],
    mix: ['Mix', 0, 100, 100, '%'],
  }),
  avEmboss: image('Emboss', 'Layers', 'Carve the picture with a directional light from a chosen angle.', {
    angle: ['Light angle', 0, 360, 135, '°'],
    strength: ['Strength', 0, 300, 120, '%'],
    mix: ['Mix', 0, 100, 100, '%'],
  }),
  avSoften: image('Soften', 'Droplets', 'Soften the picture with a small box blur.', {
    radius: ['Radius', 1, 3, 1, 'px'],
    mix: ['Mix', 0, 100, 70, '%'],
  }),
  avChromaSplit: image('Chromatic split', 'Rainbow', 'Split the colour channels sideways for fringing.', {
    shift: ['Shift', 0, 40, 6, 'px'],
    mix: ['Mix', 0, 100, 100, '%'],
  }),
  avMirror: image('Mirror', 'FlipHorizontal2', 'Mirror the left half of the picture onto the right.', {
    mix: ['Mix', 0, 100, 100, '%'],
  }),
  avSketch: image('Sketch', 'PencilLine', 'Pencil-like lines from the difference against a blurred copy.', {
    strength: ['Strength', 0, 300, 140, '%'],
    mix: ['Mix', 0, 100, 100, '%'],
  }),
  avFade: image('Fade', 'Sun', 'Lift the blacks for a faded, sun-washed print.', {
    lift: ['Lift', 0, 80, 18, '%'],
    mix: ['Mix', 0, 100, 100, '%'],
  }),
  avSolarize: image('Solarize', 'Contrast', 'Invert everything brighter than the level.', {
    level: ['Level', 0, 255, 128],
    mix: ['Mix', 0, 100, 100, '%'],
  }),
  ...pictureTools,
};
export type Kind = keyof typeof processors;
export const kinds = Object.keys(processors) as Kind[];
export const isProcessor = (k: string): k is Kind => Object.hasOwn(processors, k);
export const fxKey = (unit: Unit, key: string) => `av_${unit.id}_${key}`;
export const defaultsFor = (kind: Kind) =>
  Object.fromEntries(Object.entries(processors[kind].params).map(([key, d]) => [key, d[3]]));
export function newUnit(kind: Kind, l?: Layer): Unit {
  const id = uid(),
    unit: Unit = { id, kind };
  if (!l) unit.settings = defaultsFor(kind);
  else
    for (const [key, p] of Object.entries(processors[kind].params))
      l.props[fxKey(unit, key)] = { v: p[3], keys: [], label: processors[kind].title + ' · ' + p[0] };
  return unit;
}
export function pass(id: string, kind: Kind, read: (key: string) => unknown): Pass {
  const values: Settings = {};
  for (const [key, [, min, max, initial, , step]] of Object.entries(processors[kind].params)) {
    const v = Number(read(key));
    values[key] = clamp(Number.isFinite(v) ? (step ? v : Math.round(v)) : initial, min, max);
  }
  return { id, kind, values };
}
export function chain(l: Layer, domain: Domain, read: (key: string) => number) {
  if (l.bypass) return [];
  return (l.reel?.rack ?? [])
    .filter((u) => !u.off && processors[u.kind].type === domain)
    .map((u) => pass(u.id, u.kind, (k) => read(fxKey(u, k))));
}
