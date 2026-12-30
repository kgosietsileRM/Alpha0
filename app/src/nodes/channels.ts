import { lights, shapes, skies, type Spatial } from '@/space/data';
import { finishChannels, limitFinish } from '@/model/finishing';
import { blends, FX } from '@/model/constants';
import { clamp } from '@/model/math';
import { preceding, trackLabel } from '@/model/tracks';
import type { Layer, PropertyTrack } from '@/model/types';
import { bounded } from './graph';
import { availableFonts, textFonts } from '@/model/fonts';

export const defaultChannel = (l: Layer) =>
  l.type === 'audio' ? 'level' : l.type === 'adjust' ? 'opacity' : 'x';

// These non-curve properties are made accessible as 0/1 signals and zero-based
// indices. Keeping the conversion here makes baked and live controls identical.
const flags = {
  nodeVisible: ['Visible', 'hidden', true],
  nodeMute: ['Mute audio', 'muted'],
  nodeReverse: ['Reverse playback', 'reverse'],
  nodeBlur: ['Motion blur', 'blur'],
  nodeBlendFrames: ['Frame blending', 'blending'],
  nodeDraft: ['Draft sampling', 'draft'],
  nodeBypass: ['Bypass effects', 'bypass'],
  nodeOrient: ['Orient to path', 'orient'],
  nodeFill: ['Enable fill', 'noFill', true],
  nodeBold: ['Bold', 'bold'],
  nodeItalic: ['Italic', 'italic'],
  nodeGuide: ['Guide (preview only)', 'guide'],
  nodeCollapse: ['Full child resolution', 'collapse'],
  nodeFlipIK: ['Flip IK', 'flipIK'],
} as const;
const options = {
  nodeBlend: ['Blend mode', 'blend', Object.keys(blends)],
  nodeMatte: ['Matte type', 'matteMode', ['Alpha', 'Alpha Inverted', 'Luma', 'Luma Inverted']],
  nodeFont: ['Font', 'font', [...textFonts]],
  nodeAlign: ['Text alignment', 'align', ['center', 'left', 'right']],
  nodeShape: ['Shape', 'shape', ['Rectangle', 'Ellipse', 'Triangle', 'Star', 'Path']],
  nodeCycle: ['Repeat', 'cycle', ['None', 'Loop', 'Ping-pong']],
  nodeSampling: ['Frame sampling', 'sample', ['Nearest', 'Blend', 'Motion estimate']],
  nodeInherit: [
    'Parent inheritance',
    'inherit',
    ['All', 'Position', 'Position + rotation', 'Position + scale'],
  ],
  nodeConstraint: ['Constraint', 'constraint', ['', 'Look at', 'Position', 'Rotation', 'Scale', 'IK']],
} as const;
const spatialOptions: Record<string, [string, keyof Spatial, readonly string[], string]> = {
  nodeProjection: ['Projection', 'projection', ['Perspective', 'Orthographic'], 'Camera'],
  nodeAimMode: ['Aim mode', 'targetMode', ['Free', 'Target'], 'Camera Light'],
  nodeSky: ['Sky', 'sky', skies, 'World'],
  nodeLight3: ['Light type', 'light', lights, 'Light'],
  nodePrimitive: ['Primitive', 'shape', shapes, 'Block'],
  nodeBillboard: ['Billboard', 'billboard', ['Off', 'Full', 'Upright'], 'Card'],
  nodeClipLoop: ['Clip playback', 'loop', ['Loop', 'Once', 'Ping-pong'], 'Model'],
  nodeRig3: [
    '3D constraint',
    'constraint',
    ['None', 'Aim', 'Follow', 'Copy transform'],
    'Model Block Joint Control Camera Light Card',
  ],
  nodeMaterial3: ['Material', 'shading', ['Original', 'Standard', 'Unlit'], 'Model Block Card'],
};
const spatialFlags: Record<string, [string, 'cast' | 'receive' | 'keepSize', boolean, string]> = {
  nodeCast3: ['Cast shadows', 'cast', true, 'Block Model Light'],
  nodeReceive3: ['Receive shadows', 'receive', true, 'Block Model'],
  nodeKeep3: ['Preserve framing', 'keepSize', false, 'Card'],
};
const spatialFlag = (k: string) => (Object.hasOwn(spatialFlags, k) ? spatialFlags[k] : undefined);
const spatialKey = (k: string) => (Object.hasOwn(spatialOptions, k) ? spatialOptions[k] : undefined);
const maskModes = ['Add', 'Subtract', 'Intersect', 'Difference'];
const specials: Record<string, string> = {
  nodeRate: 'Playback rate',
  nodeOffset: 'Source offset',
  nodeFadeIn: 'Fade in',
  nodeFadeOut: 'Fade out',
  nodeDrawing: 'Drawing number',
  nodeClipA: 'Clip A index',
  nodeClipB: 'Clip B index',
  nodeSocket: 'Bone socket index',
  nodeIKLength: 'IK lower length',
  morph: 'Morph',
};
const flagFor = (k: string): readonly [string, keyof Layer, boolean?] | undefined =>
  Object.hasOwn(flags, k) ? flags[k as keyof typeof flags] : undefined;
const optionFor = (k: string): readonly [string, keyof Layer, readonly string[]] | undefined => {
  // Font indices keep the built-in catalog as their prefix; families
  // discovered on this machine are appended after it.
  if (k === 'nodeFont') return ['Font', 'font', availableFonts()];
  return Object.hasOwn(options, k) ? options[k as keyof typeof options] : undefined;
};
const booleanKey = (k: string) =>
  !!spatialFlag(k) || !!flagFor(k) || /^(nodeFx_|nodeMask_|nodeInverse_)/.test(k);
export function optionLabels(k: string) {
  if (spatialKey(k)) return spatialKey(k)?.[2];
  return k.startsWith('nodeMode_') ? maskModes : optionFor(k)?.[2];
}
export function propertyName(l: Layer, k: string) {
  if (spatialFlag(k)) return spatialFlag(k)![0];
  if (spatialKey(k)) return spatialKey(k)![0] + ' index';
  const flag = flagFor(k),
    option = optionFor(k);
  if (flag) return flag[0];
  if (option) return `${option[0]} index`;
  const effect = l.fx.find((fx) => fx.id === k || `nodeFx_${fx.id}` === k);
  if (effect) {
    const [name, label] = FX[effect.type];
    return `${name} · ${k === effect.id ? label : 'Enabled'}`;
  }
  const mask = l.masks.findIndex((m) => k.startsWith(m.id) || k.endsWith('_' + m.id));
  if (mask >= 0) {
    const label = k.startsWith('nodeMask_')
      ? 'Enabled'
      : k.startsWith('nodeInverse_')
        ? 'Invert'
        : k.startsWith('nodeMode_')
          ? 'Mode index'
          : trackLabel(l, k, true).replace(/^Mask \d+ · /, '');
    return `Mask ${mask + 1} · ${label}`;
  }
  const pin = (l.pins ?? []).findIndex((p) => k.startsWith(p.id) || k === `nodeRadius_${p.id}`);
  if (pin >= 0)
    return `Pin ${pin + 1} · ${k.startsWith('nodeRadius_') ? 'Radius' : k.endsWith('x') ? 'X' : 'Y'}`;
  return specials[k] || trackLabel(l, k, true);
}
/** Every persisted property (including custom controls, overrides, masks and
 * effect amounts) and the applicable implicit, as-yet-unkeyed channels. */
export function channelsFor(l: Layer) {
  const keys: string[] =
    l.type === 'audio'
      ? []
      : l.type === 'adjust'
        ? ['opacity']
        : ['x', 'y', 'sx', 'sy', 'rot', 'opacity', 'ax', 'ay', 'skew', 'skewY', 'z', 'bend', 'path', 'hue'];
  if (['audio', 'video', 'comp', 'group'].includes(l.type))
    keys.push('level', 'pan', 'nodeFadeIn', 'nodeFadeOut', 'nodeMute');
  if (l.space) {
    const role = l.space.role;
    for (const [key, [, , , roles]] of Object.entries({ ...spatialOptions, ...spatialFlags }))
      if (roles.split(' ').includes(role)) keys.push(key);
    if (role === 'World') keys.push('contrast3', 'saturation3', 'warmth3', 'vignette3');
    if (role === 'Camera') keys.push('focusBias');
    if (role === 'Model') keys.push('nodeClipA', 'nodeClipB');
    if (l.parent) keys.push('nodeSocket');
  }
  if (l.type === 'camera') keys.push('zoom', 'shake', 'focus', 'dof');
  if (['shape', 'guide'].includes(l.type))
    keys.push('width', 'height', 'round', 'stroke', 'morph', 'nodeFill', 'nodeShape');
  if (l.type === 'text') keys.push('size', 'stroke', 'nodeBold', 'nodeItalic', 'nodeFont', 'nodeAlign');
  if (l.type === 'bone') keys.push('tip', 'nodeIKLength', 'nodeFlipIK');
  if (l.type === 'video') keys.push('nodeSampling');
  if (l.type === 'comp') keys.push('nodeCollapse');
  if (l.cels) keys.push('nodeDrawing');
  if (l.parent) keys.push('nodeInherit');
  if (l.target) keys.push('nodeConstraint');
  if (l.matte) keys.push('nodeMatte');
  for (const fx of l.fx) keys.push(fx.id, `nodeFx_${fx.id}`);
  for (const { id } of l.masks) keys.push(`nodeMask_${id}`, `nodeInverse_${id}`, `nodeMode_${id}`);
  for (const pin of l.pins ?? []) keys.push(pin.id + 'x', pin.id + 'y', `nodeRadius_${pin.id}`);
  keys.push(
    ...Object.keys(l.props),
    ...finishChannels(l),
    'source',
    'nodeRate',
    'nodeOffset',
    'nodeReverse',
    'nodeCycle',
    'nodeVisible'
  );
  if (l.type !== 'audio')
    keys.push(
      'nodeBlend',
      'nodeBlur',
      'nodeBlendFrames',
      'nodeDraft',
      'nodeBypass',
      'nodeOrient',
      'nodeGuide'
    );
  return [...new Set(keys)].map((key) => [key, propertyName(l, key)] as const);
}
export function fallbackChannel(l: Layer, k: string, f: number) {
  const sp = spatialKey(k);
  const flag3 = spatialFlag(k);
  if (flag3 && l.space) return Number(l.space[flag3[1]] ?? flag3[2]);
  if (sp && l.space) {
    const fallback = k === 'nodeMaterial3' && l.space.role === 'Block' ? 'Standard' : sp[2][0];
    return Math.max(0, sp[2].indexOf(String(l.space[sp[1]] ?? fallback)));
  }
  if (k === 'nodeClipA') return l.space?.clip ?? -1;
  if (k === 'nodeClipB') return l.space?.clipB ?? -1;
  if (k === 'nodeSocket') return l.space?.socket ?? -1;
  const flag = flagFor(k),
    option = optionFor(k);
  if (flag) return Number(!!l[flag[1]] !== !!flag[2]);
  if (option) return Math.max(0, option[2].indexOf(String(l[option[1]] ?? '')));
  if (k.startsWith('nodeFx_')) return Number(!l.fx.find((fx) => fx.id === k.slice(7))?.off);
  if (k.startsWith('nodeMask_')) return Number(!l.masks.find((m) => m.id === k.slice(9))?.off);
  if (k.startsWith('nodeInverse_')) return Number(!!l.masks.find((m) => m.id === k.slice(12))?.inverse);
  if (k.startsWith('nodeMode_'))
    return Math.max(0, maskModes.indexOf(l.masks.find((m) => m.id === k.slice(9))?.mode || ''));
  if (k.startsWith('nodeRadius_')) return l.pins?.find((p) => p.id === k.slice(11))?.r ?? 1;
  switch (k) {
    case 'nodeIKLength':
      return l.ikLength ?? l.props.tip?.v ?? 140;
    case 'nodeRate':
      return l.rate ?? 1;
    case 'nodeOffset':
      return l.offset || 0;
    case 'nodeFadeIn':
      return l.fadeIn || 0;
    case 'nodeFadeOut':
      return l.fadeOut || 0;
    case 'nodeDrawing':
      return l.cels ? (preceding(l.cels, f)?.d ?? 0) : 0;
    case 'source':
      return l.freeze ?? (f - l.in) * (l.rate ?? 1) + (l.offset || 0);
  }
}
export function limitProperty(l: Layer, k: string, v: number) {
  v = limitFinish(l, k, bounded(v));
  if (['nodeClipA', 'nodeClipB', 'nodeSocket'].includes(k)) return clamp(Math.round(v), -1, 4095);
  if (k === 'opacity') return clamp(v, 0, 100);
  if (k === 'pan') return clamp(v, -100, 100);
  if (k === 'level') return clamp(v, -85, 12);
  if (['width', 'height', 'zoom', 'tip', 'size'].includes(k)) return Math.max(1, v);
  if (booleanKey(k)) return Number(v >= 0.5);
  if (k === 'nodeFadeIn' || k === 'nodeFadeOut') return Math.max(0, v);
  if (k === 'nodeDrawing') return Math.max(0, Math.round(v));
  if (k === 'nodeIKLength' || k.startsWith('nodeRadius_')) return clamp(v, 1, 5000);
  const choices = optionLabels(k);
  if (choices) return clamp(Math.round(v), 0, choices.length - 1);
  const effect = l.fx.find((fx) => fx.id === k);
  if (effect) return clamp(v, FX[effect.type][2], FX[effect.type][3]);
  return v;
}
/** Materialize discrete controls on a frame-local copy, never on project data. */
export function applySwitch(l: Layer, k: string, value: number) {
  const flag = flagFor(k),
    option = optionFor(k);
  const v = limitProperty(l, k, value);
  const sp = spatialKey(k);
  const flag3 = spatialFlag(k);
  if (l.space && flag3) {
    l.space = { ...l.space, [flag3[1]]: !!v };
    return;
  }
  if (l.space && sp) {
    l.space = { ...l.space, [sp[1]]: sp[2][v] };
    return;
  }
  if (l.space && ['nodeClipA', 'nodeClipB', 'nodeSocket'].includes(k)) {
    l.space = { ...l.space, [k === 'nodeClipA' ? 'clip' : k === 'nodeClipB' ? 'clipB' : 'socket']: v };
    return;
  }
  if (flag) Object.assign(l, { [flag[1]]: !!v !== !!flag[2] });
  else if (option) Object.assign(l, { [option[1]]: option[2][v] });
  else if (k === 'nodeIKLength') l.ikLength = v;
  else if (k.startsWith('nodeRadius_'))
    l.pins = l.pins.map((p) => (p.id === k.slice(11) ? { ...p, r: v } : p));
  else if (k.startsWith('nodeFx_')) l.fx = l.fx.map((fx) => (fx.id === k.slice(7) ? { ...fx, off: !v } : fx));
  else if (k.startsWith('nodeMask_'))
    l.masks = l.masks.map((m) => (m.id === k.slice(9) ? { ...m, off: !v } : m));
  else if (k.startsWith('nodeInverse_'))
    l.masks = l.masks.map((m) => (m.id === k.slice(12) ? { ...m, inverse: !!v } : m));
  else if (k.startsWith('nodeMode_'))
    l.masks = l.masks.map((m) => (m.id === k.slice(9) ? { ...m, mode: maskModes[v] } : m));
}
export const isBaked = (t: PropertyTrack | undefined, f: number) =>
  !!t?.bake?.ranges.some(([a, b]) => f >= a && f < b + 1);
