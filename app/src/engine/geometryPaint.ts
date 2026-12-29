import { paintField } from '@/art/paint';
import { sampler } from '@/art/color';
import { line } from '@/ink/curves';
import { pathPaint } from '@/nodes/appearance';
import { applyUV, boundsAffine, boundsOf, conformingUVField, mapUV, uvAffine, wrapUVValue } from '@/nodes/uv';
import { makeCanvas } from '@/app/dom';
import { clamp } from '@/model/math';
import type { Ctx } from './types';
import type { Geometry, PathPaint, Picture, Polyline, TexturePaint } from '@/nodes/types';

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

/** Renders an image texture picture to a canvas at the requested size. The
 * compositor supplies it (it owns scene/frame context); geometry painting
 * stays free of scene state. */
export type TextureImagePainter = (pic: Picture, w: number, h: number) => HTMLCanvasElement | undefined;

const tileCache = new WeakMap<TexturePaint, Map<string, HTMLCanvasElement>>();
const sourceCache = new WeakMap<Picture, HTMLCanvasElement>();
interface TextureTile {
  tile: HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Sample one texture (procedural pigment or image picture) per pixel inside
 * a path's bounds, in UV space, then let the canvas clip supply the shape —
 * the same tile strategy paintField uses for world-space pigments. In UV
 * projection the sample comes from the path's conforming UV field
 * (triangulated barycentric interpolation), so bends, twists, melts and
 * tears carry the texture with the material; a least-squares affine fit
 * remains the fallback. World projection uses the bounds mapping. Tiles
 * are resolution-capped like paintField's. `nearest` extrapolates the
 * field past the boundary for textured strokes. */
function textureTile(
  p: Polyline,
  tex: TexturePaint,
  painter?: TextureImagePainter,
  nearest = false
): TextureTile | undefined {
  const [x0, y0, x1, y1] = boundsOf(p.points);
  const w = x1 - x0,
    h = y1 - y0;
  if (!(w > 0) || !(h > 0)) return undefined;
  const affine =
    tex.projection === 'UV' && p.uv
      ? (uvAffine(p.points, p.uv) ?? boundsAffine(p.points))
      : boundsAffine(p.points);
  const field =
    tex.projection === 'UV' && p.uv ? conformingUVField(p.points, p.uv, p.closed) : undefined;
  const s = Math.min(1.5, 1800 / Math.max(w, h), Math.sqrt(1.5e6 / (w * h)));
  const tw = Math.max(1, Math.ceil(w * s)),
    th = Math.max(1, Math.ceil(h * s));
  // Deformations that keep bounds/affine near-identical (a twist inside the
  // same box) must not reuse a stale tile, so the key hashes the actual
  // point/UV positions, quantized.
  let pointHash = 0;
  p.points.forEach(([px, py], i) => {
    pointHash = Math.imul(pointHash ^ Math.round(px * 1000), 31) + i;
    pointHash = Math.imul(pointHash ^ Math.round(py * 1000), 31);
    const uvp = p.uv?.[i];
    if (uvp) {
      pointHash = Math.imul(pointHash ^ Math.round(uvp[0] * 100000), 31);
      pointHash = Math.imul(pointHash ^ Math.round(uvp[1] * 100000), 31);
    }
  });
  const key = [
    x0.toFixed(2),
    y0.toFixed(2),
    tw,
    th,
    nearest ? 1 : 0,
    pointHash,
    ...affine.map((n) => n.toFixed(5)),
  ].join('|');
  let byKey = tileCache.get(tex);
  const hit = byKey?.get(key);
  if (hit) return { tile: hit, x: x0, y: y0, w, h };
  const isPicture = 'parts' in tex.source;
  let srcData: ImageData | undefined;
  if (isPicture) {
    const pic = tex.source as Picture;
    let source = sourceCache.get(pic);
    if (!source) {
      source = painter?.(pic, 512, 512);
      if (!source) return undefined;
      sourceCache.set(pic, source);
    }
    try {
      srcData = source.getContext('2d')!.getImageData(0, 0, source.width, source.height);
    } catch {
      return undefined;
    }
  }
  const color = isPicture ? undefined : sampler(tex.source as Parameters<typeof sampler>[0]);
  const tile = makeCanvas(tw, th),
    ctx = tile.getContext('2d')!,
    img = ctx.createImageData(tw, th);
  const sampleImage = (u: number, v: number, out: number[], k: number) => {
    const data = srcData!.data,
      sw = srcData!.width,
      sh = srcData!.height,
      fx = clamp(u, 0, 1) * sw - 0.5,
      fy = clamp(v, 0, 1) * sh - 0.5,
      ix = Math.floor(fx),
      iy = Math.floor(fy),
      tx = fx - ix,
      ty = fy - iy;
    for (let ch = 0; ch < 4; ch++) {
      let acc = 0;
      for (const [nx, wy] of [
        [ix, 1 - tx],
        [ix + 1, tx],
      ] as const)
        for (const [ny, wx] of [
          [iy, 1 - ty],
          [iy + 1, ty],
        ] as const) {
          const cx = clamp(nx, 0, sw - 1),
            cy = clamp(ny, 0, sh - 1);
          acc += data[(cy * sw + cx) * 4 + ch]! * wx * wy;
        }
      out[k + ch] = acc;
    }
  };
  for (let j = 0, k = 0; j < th; j++)
    for (let i = 0; i < tw; i++, k += 4) {
      const wx = x0 + ((i + 0.5) * w) / tw,
        wy = y0 + ((j + 0.5) * h) / th;
      const [uu, vv] =
        field?.sample(wx, wy) ?? (nearest ? field?.nearest(wx, wy) : undefined) ?? applyUV(affine, wx, wy);
      const [mu, mv] = mapUV(uu, vv, tex);
      const u = wrapUVValue(mu, tex.wrap),
        v = wrapUVValue(mv, tex.wrap);
      if (color) {
        const c = color(u, v);
        img.data[k] = c[0];
        img.data[k + 1] = c[1];
        img.data[k + 2] = c[2];
        img.data[k + 3] = 255;
      } else sampleImage(u, v, img.data as unknown as number[], k);
    }
  ctx.putImageData(img, 0, 0);
  if (!byKey) {
    byKey = new Map();
    tileCache.set(tex, byKey);
  }
  if (byKey.size > 12) byKey.clear();
  byKey.set(key, tile);
  return { tile, x: x0, y: y0, w, h };
}

function texturedFillPath(
  c: Ctx,
  p: Polyline,
  tex: TexturePaint,
  ink: PathPaint,
  alpha: number,
  painter?: TextureImagePainter
) {
  const t = textureTile(p, tex, painter);
  if (!t) return;
  c.save();
  c.beginPath();
  trace(c, p);
  c.clip(ink.fillRule ?? 'nonzero');
  c.globalAlpha = alpha * (ink.fillOpacity ?? 1);
  c.drawImage(t.tile, t.x, t.y, t.w, t.h);
  c.restore();
}

function strokeSettings(c: Ctx, ink: PathPaint) {
  c.lineWidth = clamp(ink.width ?? 2, 0.01, 4096);
  c.lineCap = ink.cap ?? 'round';
  c.lineJoin = ink.join ?? 'round';
  c.miterLimit = ink.miter ?? 10;
  c.setLineDash(ink.dash && ink.gap ? [Math.max(0.1, ink.dash), Math.max(0.1, ink.gap)] : []);
  c.lineDashOffset = ink.dashOffset ?? 0;
}

/** Textured stroke: stroke the silhouette into a scratch (fully opaque),
 * composite the UV tile into it with source-in, then blit. Costs a scratch
 * canvas per textured stroke, which is opt-in. */
function texturedStrokePath(
  c: Ctx,
  p: Polyline,
  tex: TexturePaint,
  ink: PathPaint,
  alpha: number,
  painter?: TextureImagePainter
) {
  const t = textureTile(p, tex, painter, true);
  if (!t) return;
  const scratch = makeCanvas(c.canvas.width, c.canvas.height).getContext('2d')!;
  scratch.setTransform(c.getTransform());
  scratch.beginPath();
  trace(scratch as unknown as Ctx, p);
  scratch.strokeStyle = '#ffffff';
  strokeSettings(scratch as unknown as Ctx, ink);
  scratch.stroke();
  scratch.globalCompositeOperation = 'source-in';
  scratch.drawImage(t.tile, t.x, t.y, t.w, t.h);
  c.save();
  c.resetTransform();
  c.globalAlpha = alpha * (ink.strokeOpacity ?? 1);
  c.drawImage(scratch.canvas, 0, 0);
  c.restore();
}

function drawRun(
  c: Ctx,
  paths: Polyline[],
  start: number,
  end: number,
  ink: PathPaint,
  alpha: number,
  painter?: TextureImagePainter
) {
  const tex = ink.texture;
  const texFill = !!tex && tex.on !== 'Stroke' && (!('parts' in tex.source) || !!painter);
  const texStroke = !!tex && tex.on !== 'Fill' && (!('parts' in tex.source) || !!painter);
  const fill = (!!ink.fill || texFill) && (ink.fillOpacity ?? 1) > 0;
  const stroke = (!!ink.stroke || texStroke) && (ink.width ?? 2) > 0 && (ink.strokeOpacity ?? 1) > 0;
  if (!alpha || (!fill && !stroke)) return;
  if (fill) c.fillStyle = ink.fill ?? '#ffffff';
  if (stroke) {
    c.strokeStyle = ink.stroke ?? '#000000';
    strokeSettings(c, ink);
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
  const fillTextured = () => {
    c.globalAlpha = alpha * (ink.fillOpacity ?? 1);
    // The clip path is already current; tiles are per path so each shape
    // samples its own UV space while compound holes stay cut out.
    for (let i = start; i < end; i++) {
      if (!paths[i]!.closed) continue;
      const t = textureTile(paths[i]!, tex!, painter);
      if (t) c.drawImage(t.tile, t.x, t.y, t.w, t.h);
    }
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
    if (texFill) {
      c.save();
      c.clip(ink.fillRule!);
      fillTextured();
      c.restore();
    } else doFill();
  }
  if (compound && !ink.strokeFirst) fillContours();
  if (!compound || stroke)
    for (let i = start; i < end; i++) {
      const p = paths[i];
      c.beginPath();
      trace(c, p);
      if (stroke && ink.strokeFirst) {
        if (texStroke) texturedStrokePath(c, p, tex!, ink, alpha, painter);
        else doStroke();
      }
      if (p.closed && fill && !compound) {
        if (texFill) texturedFillPath(c, p, tex!, ink, alpha, painter);
        else doFill();
      }
      if (stroke && !ink.strokeFirst) {
        if (texStroke) texturedStrokePath(c, p, tex!, ink, alpha, painter);
        else doStroke();
      }
    }
  if (compound && ink.strokeFirst) fillContours();
}

/** Joined contours may have independently translucent appearances. An isolated
 * scratch surface is only necessary for a mixed stream with overlapping paint.
 * Reuse it rather than allocating a full-resolution canvas for each subpath. */
export function drawGeometry(c: Ctx, src: Geometry, shared: PathPaint | undefined, painter?: TextureImagePainter) {
  const paths = src.paths,
    alpha = c.globalAlpha;
  if (shared) return drawRun(c, paths, 0, paths.length, shared, alpha, painter);
  let scratch: Ctx | undefined;
  for (let i = 0; i < paths.length;) {
    const ink = pathPaint(paths[i]!);
    let j = i + 1;
    while (j < paths.length && pathPaint(paths[j]!) === ink) j++;
    const opacity = ink.opacity ?? 1;
    if (opacity > 0 && opacity < 1 && (j - i > 1 || (ink.fill && ink.stroke && paths[i]!.closed))) {
      scratch ??= makeCanvas(c.canvas.width, c.canvas.height).getContext('2d')!;
      scratch.resetTransform();
      scratch.clearRect(0, 0, c.canvas.width, c.canvas.height);
      scratch.setTransform(c.getTransform());
      drawRun(scratch, paths, i, j, ink, alpha, painter);
      c.save();
      c.resetTransform();
      c.globalAlpha = opacity;
      c.drawImage(scratch.canvas, 0, 0);
      c.restore();
    } else drawRun(c, paths, i, j, ink, alpha * opacity, painter);
    i = j;
  }
}
