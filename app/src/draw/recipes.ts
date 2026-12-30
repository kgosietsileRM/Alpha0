import { brushTools, graphs, isArt, liquids, masks, pixelOnly, symbols, typeTools } from '@/art/catalog';
import { defaults, blends, tips, gradients, silhouettes, styles, patterns, actions } from '@/art/types';
import { initial, isFigure, isInk, isSweep, brushTips, editTools } from '@/ink/tools';
import { measures, options } from '@/ink/figures';
import type { EditorUI } from '@/state/view';
import type { Tool } from '@/model/types';
import { hasRatio, canAim, canSnap, marquee } from './contact';
import { mirrored } from './symmetry';
import { pressureCurves, responses } from './trail';
import { recall, remember } from './palette';

export const ratios = ['Free', '1 : 1', '3 : 2', '4 : 3', '16 : 9', '9 : 16'] as const;
export const mirrors = ['Off', 'Left / right', 'Top / bottom', 'Both'] as const;
export const tones = ['All', 'Highlights', 'Midtones', 'Shadows'] as const;
export const fields = ['pxBrush', 'pxPencil', 'pattern', 'gradient', 'bucket'];
export const rasterBrush = (t: Tool) =>
  isArt(t) && brushTools.includes(t) && (t === 'eraser' || pixelOnly.includes(t));
export const dynamics = (t: Tool) =>
  ['pencil', 'brush', 'paintbrush', 'blob'].includes(t) ||
  (rasterBrush(t) && !['quick', 'patch'].includes(t)) ||
  (isArt(t) && (symbols.includes(t) || liquids.includes(t)));
export const freeStroke = (t: Tool) =>
  dynamics(t) ||
  [
    'shaper',
    'smooth',
    'pathEraser',
    'knife',
    'builder',
    'subtract',
    'lasso',
    'magnet',
    'quick',
    'path',
    'mask',
    'morph',
  ].includes(t);
export const colors = (t: Tool) =>
  isInk(t)
    ? !editTools.has(t)
    : [
        'brush',
        'shape',
        'sample',
        'count',
        'note',
        'directColor',
        'direct',
        'select',
        'pathSelect',
        'lasso',
        'wand',
        'pxBrush',
        'pxPencil',
        'mixer',
        'replaceColor',
        'pattern',
        'bucket',
        'patch',
        'gradient',
        'custom',
        'liveFill',
        'livePick',
        'builder',
        'mesh',
        'dimension',
        'stain',
        'spray',
      ].includes(t) ||
      (isArt(t) && (graphs.includes(t) || (typeTools.includes(t) && t !== 'touchText')));
export const selectionTool = (t: Tool) => t === 'lasso' || t === 'wand' || (isArt(t) && masks.includes(t));

const base = { ink: '#ff7346', pen: 12, brushOpacity: 100, shape: 'Rectangle' };
type Base = typeof base;
type Recipe = { art: Partial<typeof defaults>; options2: Partial<typeof initial> } & Partial<Base>;
type Source = Pick<EditorUI, 'art' | 'options2' | 'artMode' | 'tool' | keyof Base>;
/** Store only fields this tool actually uses. In particular, never resurrect a
 * selected layer id, active symbol pair, source point, pivot, marker or mask. */
export function recipe(ui: Source, reset = false): Recipe {
  const t = ui.tool,
    px = ui.artMode === 'pixel',
    keys: (keyof typeof defaults)[] = [],
    ink: (keyof typeof initial)[] = [],
    global: (keyof Base)[] = [];
  if (colors(t)) global.push('ink');
  if (['paintbrush', 'blob', 'brush', 'subtract'].includes(t) || rasterBrush(t)) global.push('pen');
  if (freeStroke(t) && t !== 'pxPencil') keys.push('steady');
  if (dynamics(t)) keys.push('response', 'pressureCurve', 'minimum');
  if (mirrored(t)) keys.push('mirror');
  if (hasRatio(t)) keys.push('aspect');
  if (marquee(t)) keys.push('fromCenter');
  if (canSnap(t)) keys.push('snapPoints', 'snapStep', 'snapNearby');
  if (canAim(t)) keys.push('pickRange');
  if (isInk(t)) {
    if (!editTools.has(t)) {
      global.push('brushOpacity');
      if (t !== 'flare' && t !== 'paintbrush' && t !== 'blob') ink.push('weight');
    }
    if (t === 'blob') ink.push('mergeBlob');
    if (['paintbrush', 'pen', 'curvature', 'pencil', 'rectangle', 'rounded', 'ellipse', 'star', 'polygon', 'shaper'].includes(t))
      ink.push('profile');
    if (t === 'pencil') ink.push('autoClose');
    if (t === 'pencil' || t === 'paintbrush') ink.push('smoothing');
    if (isSweep(t)) ink.push('reach', 'intensity');
    if (isFigure(t)) {
      ink.push(...options[t], 'tapWidth');
      if (['grid', 'ellipse', 'rectangle', 'rounded'].includes(t)) ink.push('tapHeight');
      if (t === 'spiral') ink.push('clockwise');
      if (t === 'arc' || t === 'line') ink.push('stepAngle');
    }
    if (['rectangle', 'rounded', 'ellipse', 'star', 'polygon', 'shaper'].includes(t))
      ink.push('solid', 'outline', 'edge');
  }
  if (t === 'brush') global.push('brushOpacity');
  if (t === 'shape') global.push('shape');
  if (isArt(t)) {
    if (brushTools.includes(t) && !rasterBrush(t) && t !== 'subtract') keys.push('radius');
    if (rasterBrush(t) && t !== 'quick') {
      global.push('brushOpacity');
      if (t !== 'pxPencil') keys.push('hard', 'nib', 'tilt', 'dabGap');
    }
    if (px && fields.includes(t)) keys.push('lockAlpha', 'mixMode');
    if (t === 'dodge' || t === 'burn' || t === 'sponge') keys.push('tone');
    if (t === 'sharpen' || t === 'blurBrush') keys.push('blurSize');
    if (
      (px && (t === 'gradient' || t === 'bucket' || t === 'magicErase')) ||
      ['custom', 'spray', 'liveFill'].includes(t)
    )
      global.push('brushOpacity');
    if (
      liquids.includes(t) ||
      symbols.includes(t) ||
      ['mixer', 'blurBrush', 'sharpen', 'dodge', 'burn', 'smudge', 'sponge'].includes(t)
    )
      keys.push('flow');
    if (selectionTool(t) && px) keys.push('maskMode');
    if (['wand', 'objectSelect', 'quick', 'magicErase', 'bucket', 'bgErase', 'replaceColor'].includes(t))
      keys.push('tolerance');
    if (t === 'wand' && !px) keys.push('match');
    if (t === 'magnet') keys.push('magnetRadius');
    if (px && ['wand', 'bucket', 'magicErase'].includes(t)) keys.push('contiguous');
    if (['gradient', 'mesh', 'liveFill', 'bucket', 'patch', 'pattern'].includes(t)) keys.push('secondary');
    if (t === 'gradient' || t === 'liveFill' || t === 'bucket') keys.push('gradient');
    if (['liveFill', 'bucket', 'patch', 'pattern'].includes(t)) keys.push('pattern');
    if (t === 'patch') keys.push('patch');
    if (t === 'liveFill' || t === 'bucket') keys.push('fill');
    if (t === 'spray') keys.push('symbol', 'symbolSize', 'angle', 'sprayStyle', 'density');
    if (t === 'styleSymbols') keys.push('style');
    if (t === 'custom') keys.push('panel');
    if (t === 'frame') keys.push('face');
    if (t === 'directColor' || t === 'sample') keys.push('sampleSize');
    if (t === 'dimension') keys.push('dimension');
    if (t === 'blendArt' || t === 'along') keys.push('steps', 'align');
    if ((typeTools.includes(t) && t !== 'touchText') || t === 'textMask' || t === 'verticalMask')
      keys.push('fontSize');
    if (graphs.includes(t)) keys.push('labels', 'series');
    if (t === 'perspGrid' || t === 'perspSelect') keys.push('plane');
  }
  const pick = <T extends object>(data: T, list: (keyof T)[]) =>
    Object.fromEntries(list.map((k) => [k, data[k]]));
  return {
    ...pick(reset ? base : { ...ui, shape: ui.shape || base.shape }, global),
    art: pick(reset ? defaults : ui.art, keys),
    options2: pick(reset ? initial : ui.options2, ink),
  };
}
export const enums: Record<string, readonly string[]> = {
  pressureCurve: pressureCurves,
  response: responses,
  mirror: mirrors,
  mixMode: blends,
  nib: tips,
  maskMode: actions,
  shape: ['Rectangle', 'Ellipse', 'Triangle', 'Star'],
  aspect: ratios,
  tone: tones,
  profile: brushTips,
  gradient: gradients,
  pattern: patterns,
  style: styles,
  sprayStyle: styles,
  panel: silhouettes,
  match: ['Fill', 'Stroke', 'Opacity', 'Width'],
  dimension: ['Distance', 'Angle', 'Radius'],
  face: ['Rectangle', 'Ellipse'],
  series: ['Studio', 'Ink', 'Ocean', 'Orchard'],
  fill: ['Gradient', 'Color', 'Pattern'],
  plane: ['Left', 'Right'],
  patch: ['Sample', 'Pattern'],
};
export const ranges: Record<string, readonly [number, number]> = {
  pickRange: [3, 32],
  intensity: [1, 100],
  ...Object.fromEntries(Object.entries(measures).map(([k, [, lo, hi]]) => [k, [lo, hi] as [number, number]])),
  weight: [0.1, 500],
  pen: [1, 500],
  brushOpacity: [1, 100],
  tapWidth: [0, 10000],
  tapHeight: [0, 10000],
  stepAngle: [1, 90],
  reach: [2, 180],
  tilt: [-180, 180],
  angle: [-360, 360],
  magnetRadius: [3, 30],
  radius: [2, 2000],
  hard: [0, 100],
  flow: [1, 100],
  minimum: [1, 100],
  gap: [1, 200],
  dabGap: [1, 200],
  snapStep: [1, 1000],
  tolerance: [0, 255],
  symbolSize: [2, 1000],
  density: [1, 25],
  sampleSize: [1, 25],
  fontSize: [1, 2000],
  steps: [1, 100],
  blurSize: [0, 32],
};
function safe(record: unknown, model: object): boolean {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  const entries = Object.entries(record);
  if (entries.length !== Object.keys(model).length) return false;
  return entries.every(([k, v]) => {
    if (!Object.hasOwn(model, k)) return false;
    const sample = model[k as keyof typeof model];
    if (typeof sample !== typeof v) return false;
    if (typeof v === 'object') return safe(v, sample);
    if (typeof v === 'boolean') return true;
    if (typeof v === 'number') {
      const [a, b] = ranges[k] || [0, 100];
      return (
        Number.isFinite(v) && v >= a && v <= b && (['turns', 'weight'].includes(k) || Number.isInteger(v))
      );
    }
    return (
      typeof v === 'string' &&
      (k === 'symbol' ? v.length <= 60 : (enums[k]?.includes(v) ?? /^#[0-9a-f]{6}$/i.test(v)))
    );
  });
}
const bank = new Map<string, Recipe[]>();
export const signature = (ui: Source) => ui.artMode + ':' + ui.tool;
export function recipes(ui: Source) {
  const id = signature(ui);
  if (!bank.has(id)) {
    const raw = recall('slots.' + id),
      model = recipe(ui, true);
    // Keep the user's older slots. Only backfill newly added fields from
    // defaults; still validate every value, key and enum before applying.
    const migrate = (record: unknown) => {
      if (
        !record ||
        typeof record !== 'object' ||
        !('art' in record) ||
        !record.art ||
        typeof record.art !== 'object'
      )
        return record;
      const art: Record<string, unknown> = { ...record.art };
      for (const k of [
        'pressureCurve',
        'pickRange',
        'snapNearby',
        'aspect',
        'snapPoints',
        'snapStep',
      ] as const)
        if (Object.hasOwn(model.art, k) && !Object.hasOwn(art, k)) Object.assign(art, { [k]: model.art[k] });
      const result: Record<string, unknown> = { ...record, art };
      // Before letter-specific controls, Touch Type kept unrelated Type defaults.
      if (ui.tool === 'touchText') {
        delete result.ink;
        delete art.fontSize;
      }
      return result;
    };
    bank.set(
      id,
      Array.isArray(raw)
        ? raw
            .slice(0, 3)
            .map(migrate)
            .filter((v): v is Recipe => safe(v, model))
        : []
    );
  }
  return bank.get(id)!;
}
export function saveRecipe(ui: Source) {
  const r = recipe(ui),
    id = signature(ui);
  const next = [r, ...recipes(ui).filter((q) => JSON.stringify(q) !== JSON.stringify(r))].slice(0, 3);
  bank.set(id, next);
  return remember('slots.' + id, next);
}
export const applyRecipe = (ui: Source, r: Recipe) => ({
  ...r,
  art: { ...ui.art, ...r.art },
  options2: { ...ui.options2, ...r.options2 },
});
