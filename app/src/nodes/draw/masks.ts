import { channels } from '@/art/color';
import { center, convex, corners, extent, inPolygon, resample, walk } from '@/art/geometry';
import { combineMasks, magnetic, region, subject } from '@/art/pixel/regions';
import { intent, refineMask } from '@/art/pixel/edges';
import type { Settings } from '@/art/types';
import { plus, flow, line, flatten } from '@/ink/curves';
import { ellipse } from '@/ink/figures';
import { clamp } from '@/model/math';
import type { Point, Box } from '@/model/types';
import type { Picture, Polyline, Signals } from '../types';
import { pathPaint } from '../appearance';
import {
  bounds,
  boundedGeometry,
  check,
  coordinates,
  pass,
  pictureOf,
  poly,
  selectedPath,
  type Flow,
} from './flow';
import { pixelNode } from './pixels';
import { surface } from './raster';

export function cutout(image: Picture | undefined, mask: Picture) {
  return image
    ? pass(
        (f) => {
          const c = f.canvas.getContext('2d')!;
          c.drawImage(f.read('image')!, 0, 0);
          c.globalCompositeOperation = 'destination-in';
          c.drawImage(f.read('mask')!, 0, 0);
        },
        { image, mask }
      )
    : mask;
}
function stencil(paths: Polyline[]) {
  const paint = { fill: '#ffffff', fillRule: 'evenodd' as const };
  return pictureOf(boundedGeometry(paths.map((p) => ({ ...p, closed: true, paint }))));
}
/** Mask colors never affect a selection. Read only alpha, perform the
 * combination/refinement in branch-local scratch, then return an RGBA matte. */
export function refined(q: Flow, raw: Picture): Picture {
  const { x, str, images } = q;
  const mode = intent(str('maskMode', 'Replace') as Settings['maskMode'], false, false);
  const grow = x('grow'),
    feather = x('feather'),
    invert = x('invert');
  const useOld = !!images.mask && mode !== 'replace';
  if (!useOld && !grow && !feather && !invert) return raw;
  return pass(
    (f) => {
      const { w, sx, alpha, matte } = surface(f);
      let mask = combineMasks(alpha('previous'), alpha()!, mode);
      if (grow) mask = refineMask(mask, w, Math.abs(grow) * sx, grow > 0 ? 'expand' : 'contract');
      if (feather) mask = refineMask(mask, w, feather * sx, 'feather');
      if (invert) for (let i = 0; i < mask.length; i++) mask[i] = 255 - mask[i];
      matte(mask);
    },
    useOld ? { mask: raw, previous: images.mask } : { mask: raw }
  );
}
function boxOf(q: Flow): Box {
  const w = q.x('width'),
    h = q.x('height');
  return [q.start[0] - w / 2, q.start[1] - h / 2, w, h];
}
function boundary(box: Box, oval = false) {
  return poly(
    oval ? flatten(ellipse(box[2] / 2, box[3] / 2)).map((p) => plus(p, center(box))) : corners(box)
  );
}
function quickMask(q: Flow, guide: Point[]) {
  const { t, x } = q;
  const source = q.photo();
  return pass(
    (f) => {
      const { w, h, sx, c, at, read, matte } = surface(f);
      const photo = read()!,
        tol = x('tolerance');
      if (t === 'objectSelect') {
        const [a, , b] = corners(boxOf(q));
        matte(subject(photo, at(a), at(b), tol));
        return;
      }
      if (t === 'magnet') {
        const pts = guide.map(at).map(([a, b]): Point => [clamp(a, -50, w + 50), clamp(b, -50, h + 50)]);
        const measured = walk(pts, true);
        // Avoid unbounded stepping if a noisy guide winds across the screen.
        const limited =
          measured.length > 20000
            ? resample(pts, Math.max(4, Math.floor(20000 / Math.hypot(w + 100, h + 100))), true)
            : pts;
        const snapped = magnetic(photo, [...limited, limited[0]], clamp(Math.round(sx * x('radius')), 1, 30));
        c.fillStyle = '#fff';
        c.beginPath();
        for (const v of snapped) c.lineTo(...v);
        c.closePath();
        c.fill('evenodd');
        return;
      }
      const seeds =
        t === 'quick' && q.inputPath
          ? resample(
              q.inputPath.points,
              Math.min(512, Math.max(2, Math.ceil(walk(q.inputPath.points).length / 5))),
              q.inputPath.closed
            )
          : [q.start];
      matte(region(photo, seeds.map(at), tol, t === 'quick' || !!x('contiguous'), t === 'quick'));
    },
    { image: source }
  );
}
function matching(q: Flow) {
  const paths = q.source().paths;
  const chosen = check(
    paths.findLast((p) => p.closed && inPolygon(q.start, p.points)),
    'Move the seed position inside a shape'
  );
  const rgb = (p: Polyline) => channels(pathPaint(p).fill ?? pathPaint(p).stroke ?? '#000000');
  const base = rgb(chosen);
  return paths.filter((p) => p.closed && rgb(p).every((v, i) => Math.abs(v - base[i]) <= q.x('tolerance')));
}
export function selection(q: Flow): Signals {
  const { t, str, images, inputPath, start, width, height } = q;
  let paths: Polyline[] = [],
    raw: Picture | undefined;
  if (t === 'wand' && !inputPath && !images.image) check(false, 'Connect an image or painted paths');
  if (t === 'wand' && inputPath && !images.image) paths = matching(q);
  else if (t === 'wand' || t === 'quick' || t === 'objectSelect') raw = quickMask(q, []);
  else if (t === 'rowSelect')
    paths = [boundary([-width / 2, Math.floor(start[1] + height / 2) - height / 2, width, 1])];
  else if (t === 'colSelect')
    paths = [boundary([Math.floor(start[0] + width / 2) - width / 2, -height / 2, 1, height])];
  else if (t === 'lasso' || t === 'polyLasso' || t === 'magnet') {
    const pts =
      inputPath?.points ??
      q.pointStrokes('points').find((s) => s.length >= 3) ??
      coordinates(str('points'), 3);
    check(pts.length > 2, 'Use at least three vertices for a selection');
    const loop = t === 'lasso' ? flatten(flow(line(pts, true), 0.86, true)) : pts;
    paths = [poly(loop)];
    if (t === 'magnet') raw = quickMask(q, loop);
  } else paths = [boundary(boxOf(q), t === 'ovalSelect')];
  const mask = refined(q, raw ?? stencil(paths));
  const image = cutout(
    images.image ?? (t === 'wand' && paths.length ? pictureOf(boundedGeometry(paths)) : undefined),
    mask
  );
  return { image, mask, ...(paths.length ? { geometry: boundedGeometry(paths) } : {}) };
}
export function boards(q: Flow): Signals {
  const { t, x, str, images, inputPath } = q;
  let region: Polyline[], paths: Polyline[] | undefined;
  if (t === 'printTile') {
    const rows = x('rows'),
      cols = x('cols'),
      w = q.width / cols,
      h = q.height / rows;
    paths = Array.from({ length: rows * cols }, (_, i) =>
      boundary([-q.width / 2 + (i % cols) * w, -q.height / 2 + Math.floor(i / cols) * h, w, h])
    );
    region = [selectedPath(q, paths)];
    paths = paths.map((p) => ({ ...p, paint: { width: 1, stroke: q.color } }));
  } else if (t === 'sliceSelect') {
    const [a, b, w, h] = extent(selectedPath(q).points),
      m = x('margin');
    check(w + 2 * m > 0 && h + 2 * m > 0, 'Margin leaves no visible pixels');
    region = [boundary([a - m, b - m, w + 2 * m, h + 2 * m])];
  } else if (t === 'frame' && inputPath) {
    region = q.source().paths.filter((p) => p.closed);
    check(region.length > 0, 'Use a closed frame');
  } else if (t === 'cropPlane') {
    const pts =
      inputPath?.points ??
      q.pointStrokes('points').find((s) => s.length >= 4) ??
      coordinates(str('points'), 4);
    check(pts.length === 4 && convex(pts), 'Connect four convex corners in order');
    region = [poly(pts)];
  } else region = [boundary(boxOf(q), str('face') === 'Ellipse')];
  const box = bounds(region),
    [, , width, height] = box;
  const geometry = boundedGeometry(paths ?? region),
    mask = stencil(region);
  let image = cutout(images.image, mask);
  if (t === 'cropPlane' && images.image) image = pixelNode(q, region[0].points).image as Picture;
  if (t === 'crop' && x('center')) {
    const [a, b] = center(box);
    image = pass(
      (f) => {
        const c = f.canvas.getContext('2d')!;
        c.drawImage(f.read('image')!, (-a * f.canvas.width) / f.width, (-b * f.canvas.height) / f.height);
      },
      { image }
    );
  }
  if (t === 'artboard') {
    const paper = { fill: q.color, opacity: q.opacity };
    const sheet = pictureOf(boundedGeometry(region.map((p) => ({ ...p, paint: paper }))));
    image = images.image ? { type: 'image', parts: [...sheet.parts, ...image.parts] } : sheet;
  }
  return { image, mask, geometry, width, height };
}
