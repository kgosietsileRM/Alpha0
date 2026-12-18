import { paintField } from '@/art/paint';
import { line } from '@/ink/curves';
import { pathPaint } from '@/nodes/appearance';
import { makeCanvas } from '@/app/dom';
import { clamp } from '@/model/math';
import type { Geometry, PathPaint, Polyline } from '@/nodes/types';
import type { Ctx } from './types';

/** Most streams have one paint. Compose their master opacity just once, after
 * rendering both fill and stroke, using paintPicture's existing image pass. */
export function commonPaint(src: Geometry) {
  const first = src.paths[0]?.paint;
  return first && src.paths.every((p) => p.paint === first) ? first : undefined;
}
function trace(c: Ctx, p: Polyline) {
  c.moveTo(...p.points[0]);
  for (let i = 1; i < p.points.length; i++) c.lineTo(...p.points[i]);
  if (p.closed) c.closePath();
}
function drawRun(c: Ctx, paths: Polyline[], start: number, end: number, ink: PathPaint, alpha: number) {
  const fill = ink.fill && (ink.fillOpacity ?? 1) > 0;
  const stroke = ink.stroke && (ink.width ?? 2) > 0 && (ink.strokeOpacity ?? 1) > 0;
  if (!alpha || (!fill && !stroke)) return;
  if (fill) c.fillStyle = ink.fill!;
  if (stroke) {
    c.strokeStyle = ink.stroke!;
    c.lineWidth = clamp(ink.width ?? 2, 0.01, 4096);
    c.lineCap = ink.cap ?? 'round';
    c.lineJoin = ink.join ?? 'round';
    c.miterLimit = ink.miter ?? 10;
    c.setLineDash(ink.dash && ink.gap ? [Math.max(0.1, ink.dash), Math.max(0.1, ink.gap)] : []);
    c.lineDashOffset = ink.dashOffset ?? 0;
  }
  const doFill = () => {
    c.globalAlpha = alpha * (ink.fillOpacity ?? 1);
    if (ink.pigment) {
      const rings = paths
        .slice(start, end)
        .filter((p) => p.closed)
        .map((p) => line(p.points, true));
      if (rings.length) paintField(c, ink.pigment, rings, ink.fillRule ?? 'nonzero');
    } else c.fill(ink.fillRule ?? 'nonzero');
  };
  const doStroke = () => {
    c.globalAlpha = alpha * (ink.strokeOpacity ?? 1);
    c.stroke();
  };
  // Compound rules work across a run: Even-odd cuts out nested paths;
  // Nonzero also takes winding into account. Per path (the v1 behavior)
  // paints each separately. Never implicitly close an open stroke.
  const compound = fill && ink.fillRule && end - start > 1;
  function fillContours() {
    c.beginPath();
    for (let i = start; i < end; i++) if (paths[i].closed) trace(c, paths[i]);
    doFill();
  }
  if (compound && !ink.strokeFirst) fillContours();
  if (!compound || stroke)
    for (let i = start; i < end; i++) {
      const p = paths[i];
      c.beginPath();
      trace(c, p);
      if (stroke && ink.strokeFirst) doStroke();
      if (p.closed && fill && !compound) doFill();
      if (stroke && !ink.strokeFirst) doStroke();
    }
  if (compound && ink.strokeFirst) fillContours();
}

/** Joined contours may have independently translucent appearances. An isolated
 * scratch surface is only necessary for a mixed stream with overlapping paint.
 * Reuse it rather than allocating a full-resolution canvas for each subpath. */
export function drawGeometry(c: Ctx, src: Geometry, shared: PathPaint | undefined) {
  const paths = src.paths,
    alpha = c.globalAlpha;
  if (shared) return drawRun(c, paths, 0, paths.length, shared, alpha);
  let scratch: Ctx | undefined;
  for (let i = 0; i < paths.length;) {
    const ink = pathPaint(paths[i]);
    let j = i + 1;
    while (j < paths.length && pathPaint(paths[j]) === ink) j++;
    const opacity = ink.opacity ?? 1;
    if (opacity > 0 && opacity < 1 && (j - i > 1 || (ink.fill && ink.stroke && paths[i].closed))) {
      scratch ??= makeCanvas(c.canvas.width, c.canvas.height).getContext('2d')!;
      scratch.resetTransform();
      scratch.clearRect(0, 0, c.canvas.width, c.canvas.height);
      scratch.setTransform(c.getTransform());
      drawRun(scratch, paths, i, j, ink, alpha);
      c.save();
      c.resetTransform();
      c.globalAlpha = opacity;
      c.drawImage(scratch.canvas, 0, 0);
      c.restore();
    } else drawRun(c, paths, i, j, ink, alpha * opacity);
    i = j;
  }
}
