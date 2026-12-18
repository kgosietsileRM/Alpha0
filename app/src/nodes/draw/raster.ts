import type { Point } from '@/model/types';
import type { Mask } from '@/art/pixel/regions';
import type { DrawingFrame } from '../types';

/** Everything inside a drawing pass is in group space. Conversion to raster
 * coordinates happens here, once, at the resolution requested by the caller. */
export function surface(f: DrawingFrame) {
  const { canvas } = f,
    w = canvas.width,
    h = canvas.height;
  const sx = w / f.width,
    sy = h / f.height;
  const c = canvas.getContext('2d')!;
  const at = ([x, y]: Point): Point => [w * 0.5 + sx * x, h * 0.5 + sy * y];
  const read = (name = 'image') => f.read(name)?.getContext('2d')!.getImageData(0, 0, w, h);
  const alpha = (name = 'mask') => {
    const image = read(name);
    if (!image) return;
    const raw = image.data,
      mask = new Uint8Array(w * h);
    for (let i = 0; i < mask.length; i++) mask[i] = raw[4 * i + 3];
    return mask;
  };
  const matte = (mask: Mask) => {
    const image = c.createImageData(w, h),
      d = image.data;
    d.fill(255);
    for (let i = 0; i < mask.length; i++) d[4 * i + 3] = mask[i];
    c.putImageData(image, 0, 0);
  };
  return { c, w, h, at, sx, sy, read, alpha, matte };
}
