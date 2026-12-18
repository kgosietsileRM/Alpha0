import { create } from 'zustand';
import type { Tool, Point } from '@/model/types';
import { isFigure, isInk } from '@/ink/tools';
import { graphs, typeTools, adjustments, stamps, pixelBrushes } from '@/art/catalog';

/** Contact and sticky modifiers are temporary. They are not project data,
 * keyboard shortcuts, or part of the animation undo journal. */
export const useContact = create(() => ({ device: '', shift: false, alt: false, ctrl: false }));
export const contact = useContact.getState;
export const releaseKeys = () => {
  if (contact().shift || contact().alt || contact().ctrl)
    useContact.setState({ shift: false, alt: false, ctrl: false });
};
/** The corner distortion grip is a separate mode, not a combination of
 * constrain and rotate. Never leave hidden sticky modifiers behind it. */
export function latch(key: 'shift' | 'alt' | 'ctrl') {
  const keys = contact();
  if (key === 'ctrl') useContact.setState({ ctrl: !keys.ctrl, shift: false, alt: false });
  else useContact.setState({ ctrl: false, [key]: !keys[key] });
}
export const shiftOn = (e: Pick<MouseEvent, 'shiftKey'>) => e.shiftKey || contact().shift;
export const altOn = (e: Pick<MouseEvent, 'altKey'>) => e.altKey || contact().alt;
export const targetSize = (px: number) =>
  contact().device === 'touch'
    ? Math.max(17, px * 1.55)
    : contact().device === 'pen'
      ? Math.max(Math.min(px, 7), px * 0.84)
      : px;
export const handleScale = () => (contact().device === 'touch' ? 1.38 : 1);
export const boxTools: Tool[] = [
  'rectSelect',
  'ovalSelect',
  'objectSelect',
  'crop',
  'cropPlane',
  'frame',
  'custom',
  'areaText',
  'verticalArea',
  ...graphs,
  'artboard',
  'slice',
  'printTile',
];
export const marquee = (t: Tool) => ['rectSelect', 'ovalSelect', 'objectSelect'].includes(t);
export const boxShape = (t: Tool) => ['rectangle', 'rounded', 'grid', 'ellipse'].includes(t);
export const hasRatio = (t: Tool) => boxShape(t) || boxTools.includes(t) || t === 'shape' || t === 'roi';
// Hit testing stays on the unquantized pointer. Snap the actual edited
// anchor in scene space, not the spot where the drag happened to begin.
export const editsPoint = (t: Tool) => ['direct', 'insert', 'anchor'].includes(t);
export const canAim = (t: Tool) =>
  editsPoint(t) ||
  [
    'pen',
    'curvature',
    'remove',
    'join',
    'scissors',
    'pathSelect',
    'reshape',
    'width',
    'puppet',
    'pathText',
    'verticalPath',
    'areaText',
    'verticalArea',
  ].includes(t);
export const canRule = (t: Tool) =>
  [
    'brush',
    'pencil',
    'paintbrush',
    'blob',
    'smooth',
    'pathEraser',
    'knife',
    'subtract',
    'eraser',
    'bgErase',
    'spot',
    'healing',
    'redEye',
    ...pixelBrushes,
    ...stamps,
    ...adjustments,
  ].includes(t);
export const canSnap = (t: Tool) =>
  t === 'select' ||
  editsPoint(t) ||
  boxTools.includes(t) ||
  t === 'shape' ||
  t === 'roi' ||
  (isInk(t) && isFigure(t)) ||
  [
    'pen',
    'curvature',
    'measure',
    'dimension',
    'gradient',
    'mesh',
    'polyLasso',
    'note',
    'count',
    'perspGrid',
    'perspSelect',
    ...typeTools,
  ].includes(t);
// Selection and point edits need the true hit position first. Quantize
// the object's moving pivot/anchor, not the mouse position over its body.
export const snapPointer = (t: Tool) => canSnap(t) && !editsPoint(t) && t !== 'select';
export const gridPoint = ([x, y]: Point, step: number): Point => [
  Math.round(x / step) * step,
  Math.round(y / step) * step,
];
export function constrainedBox(a: Point, b: Point, ratio: string, square = false, center = false): Point[] {
  let dx = b[0] - a[0],
    dy = b[1] - a[1];
  const [w, h] = ratio.split(' : ').map(Number);
  const k = square ? 1 : w / h;
  if (k > 0) {
    if (Math.abs(dx) > Math.abs(dy) * k) dy = ((Math.sign(dy) || 1) * Math.abs(dx)) / k;
    else dx = (Math.sign(dx) || 1) * Math.abs(dy) * k;
  }
  return [center ? [a[0] - dx, a[1] - dy] : a, [a[0] + dx, a[1] + dy]];
}
export function keyCaptions(t: Tool, pixel: boolean): [string?, string?, string?] {
  if (canRule(t))
    return [
      'Straight line',
      t === 'sponge' ? 'Saturate' : t === 'clone' || t === 'healing' ? 'Source' : undefined,
    ];
  if (isInk(t) && isFigure(t))
    return [
      'Constrain',
      ['line', 'arc', 'rectangle', 'rounded', 'ellipse', 'grid'].includes(t) ? 'From center' : undefined,
    ];
  if (marquee(t)) return ['Add', 'Subtract'];
  if (boxTools.includes(t) || t === 'shape' || t === 'roi') return ['Square', 'From center'];
  if (['anchor', 'pen', 'direct'].includes(t)) return ['Constrain', 'Split handles'];
  if (t === 'curvature') return ['Corner'];
  if (t === 'shaper') return ['Constrain'];
  if (['select', 'groupPick'].includes(t))
    return ['Add', t === 'select' ? (pixel ? 'Copy / resize' : 'Resize') : undefined];
  if (t === 'directColor') return ['Apply'];
  if (
    t === 'viewRotate' ||
    t === 'rotateArt' ||
    t === 'scaleArt' ||
    t === 'gradient' ||
    t === 'measure' ||
    t === 'dimension'
  )
    return ['Constrain'];
  if (t === 'free') return ['Constrain', 'Rotate', 'Distort'];
  if (t === 'touchText') return ['Resize', 'Rotate'];
  if (t === 'livePick') return ['Extend', 'Recolor'];
  if (t === 'perspSelect') return ['Other plane', 'Release'];
  if (t === 'lasso' || t === 'wand') return pixel ? [] : ['Add', 'Subtract'];
  if (['puppet', 'mesh', 'sample', 'note', 'count', 'width'].includes(t)) return [undefined, 'Remove'];
  if (t === 'zoomTool') return [undefined, 'Zoom out'];
  if (t === 'spray') return [undefined, 'Remove'];
  if (t === 'builder') return [undefined, 'Subtract'];
  if (t === 'aware') return [undefined, 'Copy'];
  if (
    [
      'twirl',
      'warp',
      'pucker',
      'bloat',
      'crystal',
      'scallop',
      'wrinkle',
      'scrunch',
      'sizeSymbols',
      'spinSymbols',
      'screenSymbols',
      'shiftSymbols',
      'stain',
      'styleSymbols',
    ].includes(t)
  )
    return [undefined, 'Reverse'];
  return [];
}
