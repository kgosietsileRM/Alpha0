import { makeCanvas } from '@/app/dom';
import { paintObject } from '@/engine/compositor';
import type { Ctx } from '@/engine/types';
import type { Point } from '@/model/types';
import { scene } from '@/state/access';
import { readUI } from '@/state/editor';
import { applyEffect, type Operation } from './filters';
import { session, type Surface } from './surface';
import type { Mask, Plane } from './regions';

/** A single, bounded proof surface per drag. Neither the working drawing
 * nor the compositor cache is touched. The final operation still uses the
 * original full-resolution image after any required conversion prompt. */
export function proof(s: Surface) {
  const ratio = Math.min(1, Math.sqrt(180000 / (s.w * s.h)), 1200 / Math.max(s.w, s.h));
  const w = Math.ceil(s.w * ratio),
    h = Math.ceil(s.h * ratio),
    sx = w / s.w,
    sy = h / s.h;
  const point = ([x, y]: Point): Point => [x * sx, y * sy];
  let src: ImageData | undefined,
    base: Mask | undefined,
    history: Plane | undefined,
    canvas: HTMLCanvasElement | undefined;
  let last = -1;
  function resample(bits: Mask | Uint8ClampedArray, channels: number) {
    const out = channels === 1 ? new Uint8Array(w * h) : new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * channels,
          j = (Math.floor((y + 0.5) / sy) * s.w + Math.floor((x + 0.5) / sx)) * channels;
        for (let k = 0; k < channels; k++) out[i + k] = bits[j + k];
      }
    return out;
  }
  const show = (c: Ctx) => {
    if (!canvas) return;
    const m = s.frame.matrix;
    if (m) c.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    c.imageSmoothingEnabled = ratio < 1;
    c.drawImage(canvas, ...s.origin, s.w, s.h);
  };
  return (o: Operation) => {
    const t = o.tool,
      erase = t === 'eraser' || t === 'bgErase',
      flat =
        ['pxPencil', 'pxBrush', 'pattern', 'gradient'].includes(t) &&
        o.opt.mixMode === 'Normal' &&
        !o.opt.lockAlpha;
    // Limit the cost of deep filters and long trails: use the brush footprint
    // rather than blocking input for a full repair or a very large blur.
    if (
      ['spot', 'quick', 'patch'].includes(t) ||
      o.points.length > 1400 ||
      (['blurBrush', 'sharpen'].includes(t) && o.points.length * o.size * o.size * ratio * ratio > 240000)
    )
      return;
    if (canvas && performance.now() - last < (flat ? 10 : 23)) return show;
    last = performance.now();
    if (!canvas) {
      canvas = makeCanvas(w, h);
      if (!flat) {
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        if (s.layer) {
          ctx.save();
          ctx.scale(sx, sy);
          ctx.translate(-s.origin[0], -s.origin[1]);
          paintObject(ctx, s.layer, readUI().frame, scene(), { output: true }, true);
          ctx.restore();
        }
        src = ctx.getImageData(0, 0, w, h);
      }
      if (o.mask) base = ratio === 1 ? o.mask : (resample(o.mask, 1) as Mask);
      if (t === 'history' || t === 'artHistory') {
        const picture = session().picture;
        if (
          picture?.key === s.key &&
          picture.img.width === s.w &&
          picture.img.height === s.h &&
          picture.origin.join() === s.origin.join()
        )
          history = { width: w, height: h, data: resample(picture.img.data, 4) as Uint8ClampedArray };
      }
    }
    if ((t === 'history' || t === 'artHistory') && !history) return;
    const dest = new ImageData(w, h),
      d = dest.data,
      u = src?.data;
    if (u) d.set(u);
    const source = session().source;
    const sample =
      o.source && source?.key === s.key
        ? point([o.source[0] + source.origin[0] - s.origin[0], o.source[1] + source.origin[1] - s.origin[1]])
        : undefined;
    const points = o.points.map(point),
      copies = o.copies?.map((track) => track.map(point));
    try {
      applyEffect(dest, {
        ...o,
        points,
        copies,
        mask: base,
        size: Math.max(1, o.size * ratio),
        source: sample,
        opt: o.opt.blurSize ? { ...o.opt, blurSize: Math.max(1, Math.round(o.opt.blurSize * ratio)) } : o.opt,
        old: history,
      });
    } catch {
      return;
    }
    if (u) {
      for (let i = 0; i < d.length; i += 4) {
        if (erase) {
          // Only tint the pixels that would disappear. A destination-out on
          // the guide canvas would otherwise reveal the unedited frame.
          d[i] = 255;
          d[i + 1] = 131;
          d[i + 2] = 86;
          d[i + 3] = 0.57 * (u[i + 3] - d[i + 3]);
        } else if (d[i] === u[i] && d[i + 1] === u[i + 1] && d[i + 2] === u[i + 2] && d[i + 3] === u[i + 3])
          d[i + 3] = 0;
      }
    }
    canvas.getContext('2d')!.putImageData(dest, 0, 0);
    return show;
  };
}
