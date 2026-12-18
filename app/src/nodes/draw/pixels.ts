import { makeCanvas } from '@/app/dom';
import type { Point } from '@/model/types';
import { clamp } from '@/model/math';
import { dist, lerp, plus } from '@/ink/curves';
import { defaults, type Settings } from '@/art/types';
import type { ArtTool } from '@/art/catalog';
import { walk, resample } from '@/art/geometry';
import { applyEffect, type Operation } from '@/art/pixel/filters';
import type { Signals } from '../types';
import { closedPoints, mirror, pass, poly, taper, type Flow } from './flow';
import { surface } from './raster';

function settings(q: Flow, s: number): Settings {
  const { x, str } = q;
  return {
    ...defaults,
    secondary: str('secondary', defaults.secondary),
    hard: x('hard', defaults.hard),
    flow: x('flow', defaults.flow),
    tilt: x('tilt', defaults.tilt),
    tolerance: x('tolerance', defaults.tolerance),
    contiguous: !!x('contiguous', 1),
    lockAlpha: !!x('lock'),
    mixMode: str('blend', defaults.mixMode) as Settings['mixMode'],
    dabGap: x('gap', defaults.dabGap),
    nib: str('nib', defaults.nib) as Settings['nib'],
    gradient: str('gradient', defaults.gradient) as Settings['gradient'],
    pattern: str('pattern', defaults.pattern) as Settings['pattern'],
    patch: str('patch', defaults.patch),
    fill: str('fill', defaults.fill),
    blurSize: Math.max(1, Math.round(s * x('blurSize'))),
    tone: str('tone', defaults.tone) as Settings['tone'],
  };
}
/** Clip outside the brush footprint first. Splitting here avoids drawing
 * spurious chords when a transformed path leaves the canvas and returns. */
function clipTrack(track: Point[], w: number, h: number, pad: number) {
  const segments: Point[][] = [];
  let run: Point[] = [];
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1],
      b = track[i];
    let from = 0,
      to = 1;
    for (let k = 0; k < 2; k++) {
      const d = b[k] - a[k],
        max = (k ? h : w) + pad;
      if (!d) {
        if (a[k] < -pad || a[k] > max) to = -1;
        continue;
      }
      const l = (-pad - a[k]) / d,
        r = (max - a[k]) / d;
      from = Math.max(from, Math.min(l, r));
      to = Math.min(to, Math.max(l, r));
    }
    if (from > to) {
      run = [];
      continue;
    }
    if (!run.length || from > 0) {
      run = [lerp(a, b, from)];
      segments.push(run);
    }
    run.push(lerp(a, b, to));
    if (to < 1) run = [];
  }
  return segments;
}
function texture(source: HTMLCanvasElement, width: number) {
  const size = clamp(Math.round(width), 2, 512),
    h = Math.max(1, Math.min(512, Math.round((size * source.height) / source.width)));
  const c = makeCanvas(size, h).getContext('2d')!;
  c.drawImage(source, 0, 0, size, h);
  return c.getImageData(0, 0, size, h);
}
export function pixelNode(q: Flow, corners?: Point[]): Signals {
  const { x, str, t, start, end, paths, images } = q;
  if (!['pxBrush', 'pxPencil', 'mixer', 'pattern', 'gradient', 'bucket', 'history', 'artHistory'].includes(t))
    q.photo();
  if (t === 'history' || t === 'artHistory') q.photo('old', 'Reference');
  const field = ['bucket', 'gradient', 'magicErase'].includes(t),
    move = ['patch', 'aware', 'select'].includes(t);
  const pathsIn =
    !field && !move && !corners
      ? mirror(paths.geometry?.paths ?? [poly([start, end], false)], str('mirror'))
      : [];
  const image = pass((f) => {
    const { w, h, sx, c, at, read, alpha } = surface(f);
    const dest = read() ?? c.createImageData(w, h),
      size = clamp(x('size', 36) * sx, 1, 1200);
    const opt = settings(q, sx);
    const op: Operation = {
      tool: t as ArtTool,
      ink: q.color,
      opacity: q.opacity,
      size,
      opt,
      alt: !!x('reverse') || !!x('copy'),
      mask: alpha(),
      old: read('old'),
      points: [at(start), at(end)],
    };
    if (corners) op.points = corners.map(at);
    else if (move) {
      op.points = [at(start), at(plus(start, q.delta))];
      if (!op.mask) {
        const mask = (op.mask = new Uint8Array(w * h));
        if (t === 'select') mask.fill(255);
        else {
          const [a, b] = at([start[0] - x('width') / 2, start[1] - x('height') / 2]);
          const [u, v] = at([start[0] + x('width') / 2, start[1] + x('height') / 2]);
          for (let j = Math.max(0, Math.floor(b)); j < Math.min(h, v); j++)
            mask.fill(255, j * w + clamp(Math.floor(a), 0, w), j * w + clamp(Math.ceil(u), 0, w));
        }
      }
    } else if (!field) {
      const tracks = pathsIn.flatMap((p) =>
        clipTrack(closedPoints(p).map(at), w, h, Math.ceil(size / 2) + 1)
      );
      let length = 0;
      const chosen: Point[][] = [];
      for (const path of tracks) {
        if (chosen.length >= 512 || length > 140000) break;
        const len = walk(path).length;
        const extent = Math.hypot(w + size + 2, h + size + 2);
        // A highly transformed zigzag can cross the frame thousands of times.
        // Keep the endpoints instead of throwing away an arbitrary tail.
        const pts = len > 140000 ? resample(path, Math.max(2, Math.floor(140000 / extent))) : path;
        length += pts === path ? len : walk(pts).length;
        chosen.push(pts);
      }
      if (!chosen.length) {
        c.putImageData(dest, 0, 0);
        return;
      }
      op.points = chosen[0];
      op.copies = chosen.slice(1);
      const ramp = (track: Point[]) => taper(track, x('pressure') * 0.01, x('endPressure') * 0.01);
      op.widths = ramp(op.points);
      op.copyWidths = op.copies.map(ramp);
      // Bound work for a very broad nib following a dense path at small spacing.
      op.minStep = Math.max(0.4, length / 300000, (length * size * size) / 28000000);
      if (t === 'clone' || t === 'healing')
        op.source = plus(op.points[0], [x('sourceX') * sx, (x('sourceY') * h) / f.height]);
      if (t === 'pattern' && images.tile) op.pattern = texture(f.read('tile')!, size);
      // The local heal switches to a single masked pass on long strokes.
      if (t === 'spot' && op.points.length === 2 && dist(op.points[0], op.points[1]) > 4 * size) {
        const [a, b] = op.points;
        op.points = [a, lerp(a, b, 1 / 3), lerp(a, b, 2 / 3), b];
        op.widths = ramp(op.points);
      }
    }
    applyEffect(dest, op);
    c.putImageData(dest, 0, 0);
  }, images);
  return { image };
}
