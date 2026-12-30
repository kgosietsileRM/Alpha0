import { type ArtTool, graphs, symbols, liquids, typeTools, areas, masks } from '@/art/catalog';
import { isInk, isFigure } from '@/ink/tools';
import type { GraphNode, Signals } from '../types';
import { type DrawSpec, rasterTools } from './catalog';
import { context, type SampleColor } from './flow';
import { figure, drawingSource } from './generators';
import { pathEdit } from './paths';
import { affine, deform, perspective, symbolNode } from './transform';
import { letters, chartNode, gradients } from './print';
import { measure } from './measure';
import { boards, selection } from './masks';
import { pixelNode } from './pixels';

/** All tools are signal processors. Only the existing output nodes are
 * allowed to route a picture, hide a member, or write to the timeline. */
export function drawingNode(
  spec: DrawSpec,
  node: GraphNode,
  input: Signals,
  width: number,
  height: number,
  sample?: SampleColor,
  wired?: (id: string) => boolean
): Signals {
  const q = context(spec, node, input, width, height, wired),
    t = q.t;
  if (isInk(t) && isFigure(t)) return figure(q, t);
  if (['pen', 'curvature', 'pencil', 'custom', 'paintbrush', 'blob', 'width'].includes(t))
    return drawingSource(q);
  if (
    [
      'select',
      'hand',
      'viewRotate',
      'zoomTool',
      'free',
      'rotateArt',
      'scaleArt',
      'reflect',
      'shear',
    ].includes(t)
  )
    return affine(q);
  if (t === 'puppet' || t === 'reshape' || liquids.includes(t as ArtTool)) return deform(q);
  if (t === 'perspGrid' || t === 'perspSelect') return perspective(q);
  if (t === 'along' || symbols.includes(t as ArtTool)) return symbolNode(q);
  if (graphs.includes(t as ArtTool)) return chartNode(q);
  if (typeTools.includes(t as ArtTool) || t === 'textMask' || t === 'verticalMask') return letters(q);
  if (['gradient', 'mesh', 'liveFill', 'livePick'].includes(t)) return gradients(q);
  if (['directColor', 'sample', 'measure', 'dimension', 'count', 'note'].includes(t))
    return measure(q, sample);
  if (areas.includes(t as ArtTool) || t === 'frame' || t === 'crop' || t === 'cropPlane') return boards(q);
  if (masks.includes(t as ArtTool) || t === 'lasso' || t === 'wand') return selection(q);
  if (rasterTools.includes(t as ArtTool) || ['bucket', 'patch', 'aware', 'magicErase'].includes(t))
    return pixelNode(q);
  return pathEdit(q);
}
