import type { Point } from '@/model/types';
import { projector } from './geometry';
import type { WarpPlane, Photo } from './types';
import type { Ctx } from '@/engine/types';
export function planeMesh(o: WarpPlane) {
  const [x, y, w, h] = o.box,
    fn = projector(o.corners),
    rest: Point[] = [],
    vertices: Point[] = [],
    faces: number[] = [];
  const steps = 22;
  for (let j = 0; j <= steps; j++)
    for (let i = 0; i <= steps; i++) {
      const s = i / steps,
        t = j / steps;
      rest.push([x + w * s, y + h * t]);
      vertices.push(fn(s, t));
      if (i && j) {
        const k = rest.length - 1,
          a = k - steps - 2;
        faces.push(a, a + 1, k, k, k - 1, a);
      }
    }
  return { rest, vertices, faces };
}
export function paintFrame(c: Ctx, f: Photo, img?: HTMLImageElement) {
  c.save();
  const { w, h } = f;
  c.beginPath();
  if (f.shape === 'Ellipse') c.ellipse(0, 0, w / 2, h / 2, 0, 0, 2 * Math.PI);
  else c.rect(-w / 2, -h / 2, w, h);
  c.clip();
  if (img && img.naturalWidth) {
    const k = (f.fit === 'Cover' ? Math.max : Math.min)(w / img.naturalWidth, h / img.naturalHeight);
    const a = img.naturalWidth * k,
      b = img.naturalHeight * k;
    c.drawImage(img, -a / 2, -b / 2, a, b);
  } else {
    c.fillStyle = '#78879b36';
    c.fill();
    c.strokeStyle = '#bac6d9';
    c.lineWidth = Math.min(w, h) * 0.017;
    c.stroke();
    c.lineWidth *= 0.29;
    c.beginPath();
    c.moveTo(-w / 2, -h / 2);
    c.lineTo(w / 2, h / 2);
    c.moveTo(-w / 2, h / 2);
    c.lineTo(w / 2, -h / 2);
    c.stroke();
  }
  c.restore();
}
