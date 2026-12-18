import type { Tool } from '@/model/types';
import type { EditorUI } from '@/state/view';
import { isFigure, isInk, isSolid } from '@/ink/tools';
import { measures, options } from '@/ink/figures';
import { isArt, brushTools, graphs, liquids, symbols } from '@/art/catalog';
import { enums, ranges, recipe, selectionTool } from './recipes';

export const oldTools = {
  brush: ['Brush', 'Cel brush', 'Paint on the current exposure. Press F7 for a new drawing.'],
  shape: ['Shapes', 'Shape', 'Drag to size a shape or tap to place one.'],
  roi: ['Scan', 'Preview region', 'Drag a box to isolate a preview region.'],
  path: ['PenTool', 'Motion path', 'Drag to draw a motion path on the selected layer.'],
  mask: ['SquareDashed', 'Layer mask', 'Draw a loop to add a mask to the selected layer.'],
  morph: ['Blend', 'Morph', 'Trace the new contour on the selected layer.'],
} as const;
type State = Parameters<typeof recipe>[0];
type PropName = keyof EditorUI['options2'] | keyof EditorUI['art'] | 'ink' | 'pen' | 'brushOpacity' | 'shape';
type Label = readonly [string, string, string?];
/** UI vocabulary only. Applicability, persistent values and defaults come
 * from the tool's actual recipe. Nothing about the current layer is saved. */
const names = {
  ink: ['Ink', 'Drawing color'],
  pen: ['Size', 'Brush diameter', 'px'],
  brushOpacity: ['Opacity', 'Opacity', '%'],
  shape: ['Shape', 'Shape type'],
  steady: ['Steady', 'Stabilizer', '%'],
  response: ['Input', 'Width input'],
  pressureCurve: ['Curve', 'Response curve'],
  minimum: ['Min', 'Minimum size', '%'],
  mirror: ['Mirror', 'Mirror across canvas'],
  aspect: ['Ratio', 'Aspect ratio'],
  fromCenter: ['Center', 'Draw selection from center'],
  snapPoints: ['Grid', 'Snap to drawing grid'],
  snapStep: ['Step', 'Grid spacing', 'px'],
  snapNearby: ['Snap', 'Snap to artwork'],
  pickRange: ['Pick', 'Pick radius', 'px'],
  weight: ['Stroke', 'Stroke width', 'px'],
  mergeBlob: ['Merge', 'Merge matching fills'],
  profile: ['Tip', 'Brush profile'],
  autoClose: ['Close', 'Close loops automatically'],
  smoothing: ['Smooth', 'Smoothing', '%'],
  reach: ['Radius', 'Tool radius', 'px'],
  intensity: ['Power', 'Strength', '%'],
  tapWidth: ['Tap W', 'Single tap width', 'px'],
  tapHeight: ['Tap H', 'Single tap height', 'px'],
  clockwise: ['Clockwise', 'Clockwise spiral'],
  stepAngle: ['Angle', 'Snap angle', '°'],
  solid: ['Fill', 'Fill'],
  outline: ['Outline', 'Outline'],
  edge: ['Edge', 'Outline color'],
  sides: ['Sides', 'Sides'],
  tips: ['Points', 'Points'],
  inner: ['Inner', 'Inner radius', '%'],
  round: ['Corner', 'Corner radius', 'px'],
  rows: ['Rows', 'Rows'],
  cols: ['Cols', 'Columns'],
  rings: ['Rings', 'Rings'],
  spokes: ['Spokes', 'Radial dividers'],
  turns: ['Turns', 'Turns'],
  spacing: ['Space', 'Spacing', '%'],
  bend: ['Bend', 'Bend', '%'],
  rays: ['Rays', 'Rays'],
  halo: ['Halo', 'Halo', '%'],
  ghosts: ['Ghosts', 'Lens rings'],
  radius: ['Radius', 'Influence radius', 'px'],
  hard: ['Hard', 'Hardness', '%'],
  nib: ['Tip', 'Tip shape'],
  tilt: ['Angle', 'Nib angle', '°'],
  dabGap: ['Space', 'Spacing', '%'],
  lockAlpha: ['Lock α', 'Lock transparency'],
  mixMode: ['Blend', 'Blend mode'],
  tone: ['Range', 'Tonal range'],
  blurSize: ['Filter', 'Filter radius', 'px'],
  flow: ['Power', 'Strength', '%'],
  maskMode: ['Mode', 'Selection mode'],
  tolerance: ['Tol', 'Tolerance'],
  match: ['Match', 'Match by'],
  magnetRadius: ['Search', 'Edge search radius', 'px'],
  contiguous: ['Adjacent', 'Contiguous pixels only'],
  secondary: ['Swap', 'Swap colors'],
  gradient: ['Shape', 'Gradient shape'],
  pattern: ['Pattern', 'Pattern'],
  patch: ['From', 'Source'],
  fill: ['Fill', 'Fill with'],
  symbol: ['Symbol', 'Symbol'],
  symbolSize: ['Size', 'Symbol size', 'px'],
  angle: ['Angle', 'Symbol rotation', '°'],
  sprayStyle: ['Style', 'Symbol style'],
  density: ['Count', 'Density'],
  style: ['Style', 'Graphic style'],
  panel: ['Shape', 'Custom shape'],
  face: ['Shape', 'Frame shape'],
  sampleSize: ['Area', 'Sample area'],
  dimension: ['Mode', 'Dimension'],
  steps: ['Steps', 'Steps'],
  align: ['Align', 'Align to path'],
  fontSize: ['Size', 'Font size', 'px'],
  labels: ['Labels', 'Show chart labels'],
  series: ['Colors', 'Chart palette'],
  plane: ['Plane', 'Active plane'],
  showMarks: ['Markers', 'Show canvas markers'],
  feedback: ['Measure', 'Live measurements'],
} as const satisfies Partial<Record<PropName, Label>>;
export type Key = keyof typeof names;
export function fieldSpec(k: Key, t: Tool) {
  const [short, label, unit = ''] = names[k] as Label;
  const [min, max] = ranges[k] ?? [0, 100];
  const step = k === 'weight' ? 0.1 : k === 'turns' ? measures.turns[3] : 1;
  const effect =
    isArt(t) && (liquids.includes(t) || (symbols.includes(t) && t !== 'spray' && t !== 'styleSymbols'));
  const word =
    k === 'response' && effect
      ? 'Strength input'
      : k === 'minimum' && effect
        ? 'Minimum strength'
        : k === 'ink' && isArt(t)
          ? 'Foreground color'
          : k === 'steps' && t === 'along'
            ? 'Instances'
            : k === 'tapWidth' && !['rectangle', 'ellipse', 'grid', 'rounded'].includes(t)
              ? ['line', 'arc', 'flare'].includes(t)
                ? 'Single tap length'
                : 'Single tap radius'
              : label;
  return {
    short: k === 'tapWidth' && word !== label ? 'Tap' : short,
    label: word,
    unit,
    min: k === 'dabGap' ? 2 : min,
    max,
    step,
    choices: enums[k],
  };
}
const first: Partial<Record<Tool, Key[]>> = {
  paintbrush: [
    'pen',
    'profile',
    'brushOpacity',
    'steady',
    'response',
    'pressureCurve',
    'minimum',
    'smoothing',
  ],
  pencil: ['weight', 'smoothing', 'autoClose', 'brushOpacity', 'steady', 'response'],
  blob: ['pen', 'mergeBlob', 'brushOpacity', 'response'],
  smooth: ['reach', 'intensity'],
  pathEraser: ['reach'],
  star: ['tips', 'inner', 'solid', 'outline', 'weight'],
  pen: ['weight', 'brushOpacity', 'snapNearby', 'snapPoints', 'snapStep'],
  curvature: ['weight', 'snapNearby', 'pickRange', 'brushOpacity'],
  line: ['weight', 'stepAngle', 'brushOpacity'],
  spiral: ['turns', 'spacing', 'clockwise', 'weight'],
  pxBrush: ['pen', 'brushOpacity', 'hard', 'nib', 'tilt', 'mixMode', 'lockAlpha', 'response'],
  pxPencil: ['pen', 'brushOpacity', 'mixMode', 'lockAlpha'],
  patch: ['pen', 'patch', 'pattern'],
  pattern: ['pen', 'pattern'],
  replaceColor: ['pen', 'tolerance', 'hard'],
  bgErase: ['pen', 'tolerance', 'hard'],
  quick: ['pen', 'tolerance', 'maskMode'],
  spray: ['radius', 'symbol', 'symbolSize', 'density', 'angle', 'sprayStyle'],
  gradient: ['gradient', 'secondary', 'brushOpacity', 'mixMode'],
  bucket: ['fill', 'gradient', 'pattern', 'tolerance', 'contiguous'],
  liveFill: ['fill', 'gradient', 'pattern', 'brushOpacity'],
  magicErase: ['tolerance', 'contiguous', 'brushOpacity'],
  dodge: ['pen', 'flow', 'tone'],
  burn: ['pen', 'flow', 'tone'],
  sponge: ['pen', 'flow', 'tone'],
  blurBrush: ['pen', 'flow', 'blurSize'],
  sharpen: ['pen', 'flow', 'blurSize'],
  textMask: ['fontSize', 'maskMode'],
  verticalMask: ['fontSize', 'maskMode'],
  direct: ['pickRange', 'snapNearby', 'snapPoints'],
  anchor: ['pickRange', 'snapNearby', 'snapPoints'],
  insert: ['pickRange', 'snapNearby', 'snapPoints'],
  directColor: ['sampleSize'],
  dimension: ['dimension'],
  pathSelect: ['pickRange'],
  sample: ['sampleSize', 'showMarks'],
  note: ['showMarks'],
  count: ['showMarks'],
  lasso: ['maskMode', 'steady'],
  wand: ['maskMode', 'match', 'tolerance', 'contiguous'],
  objectSelect: ['tolerance', 'maskMode', 'aspect'],
  magnet: ['magnetRadius', 'maskMode'],
  custom: ['panel', 'aspect', 'brushOpacity'],
  frame: ['face', 'aspect'],
};
function priority(t: Tool, pixel: boolean): Key[] {
  if (first[t]) return first[t]!;
  if (isInk(t) && isFigure(t)) return [...options[t], 'aspect', 'solid', 'outline', 'weight'];
  if (isArt(t)) {
    if (graphs.includes(t)) return ['series', 'labels', 'aspect'];
    if (brushTools.includes(t)) return ['pen', 'radius', 'style', 'flow', 'brushOpacity', 'hard'];
    if (selectionTool(t) && pixel) return ['maskMode', 'aspect', 'fromCenter'];
  }
  return [
    'shape',
    'pen',
    'weight',
    'fontSize',
    'solid',
    'outline',
    'aspect',
    'plane',
    'brushOpacity',
    'pickRange',
    'steady',
  ];
}
export function quickFields(u: State) {
  const t = u.tool,
    a = u.art,
    p = u.options2,
    r = recipe(u),
    pixel = u.artMode === 'pixel';
  const { options2, art, ...base } = r;
  const values = {
    ...base,
    ...options2,
    ...art,
    feedback: a.feedback,
    ...(['note', 'count', 'sample'].includes(t) ? { showMarks: a.showMarks } : {}),
  };
  const solid = isInk(t) && (isSolid(t) || t === 'shaper');
  const skip = (k: Key) => {
    switch (k) {
      case 'ink':
        return ['select', 'direct', 'pathSelect', 'lasso', 'wand'].includes(t);
      case 'edge':
        return !p.solid || !p.outline;
      case 'secondary':
        return (
          ((t === 'bucket' || t === 'liveFill') && a.fill === 'Color') ||
          (t === 'patch' && a.patch !== 'Pattern')
        );
      case 'weight':
        return solid && p.solid && !p.outline;
      case 'tilt':
        return a.nib !== 'Chisel';
      case 'pressureCurve':
      case 'minimum':
        return a.response === 'Fixed';
      case 'dabGap':
        return t === 'patch';
      case 'intensity':
        return t !== 'smooth';
      case 'align':
        return t !== 'along';
      case 'flow':
        return t === 'spray' || t === 'styleSymbols';
      case 'gradient':
        return t !== 'gradient' && a.fill !== 'Gradient';
      case 'pattern':
        return t === 'patch' ? a.patch !== 'Pattern' : t !== 'pattern' && a.fill !== 'Pattern';
      case 'snapStep':
        return !a.snapPoints;
    }
    return false;
  };
  const order = new Set<Key>([
    'ink',
    ...priority(t, pixel),
    'snapNearby',
    'snapPoints',
    'snapStep',
    'brushOpacity',
    'hard',
    'nib',
    'tilt',
    'flow',
    'response',
    'pressureCurve',
    'minimum',
    'steady',
    'mirror',
    ...(Object.keys(values) as Key[]),
  ]);
  return Array.from(order)
    .filter((k) => Object.hasOwn(values, k) && !skip(k))
    .map((key) => ({ key, value: key === 'outline' ? !p.solid || p.outline : values[key] }));
}
export function setQuick(ui: EditorUI, key: Key, value: string | number | boolean): Partial<EditorUI> {
  if (Object.hasOwn(ui.art, key)) return { art: { ...ui.art, [key]: value } };
  if (Object.hasOwn(ui.options2, key))
    return {
      options2: { ...ui.options2, [key]: value, ...(key === 'outline' && !value ? { solid: true } : {}) },
    };
  return { [key]: value };
}
