import type { Bone2, Box, Point } from '@/model/types';
import { clamp } from '@/model/math';
import type { Coverage } from './types';

/** Keep a compact, deterministic bind-time proof. Transparent texture texels,
 * even-odd holes and erased pixels have already been composited by the painter. */
export function packMask(w: number, h: number, alpha: ArrayLike<number>, stride = 1): Coverage {
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    Math.min(w, h) < 1 ||
    w * h > 512 * 512 ||
    alpha.length !== w * h * stride
  )
    throw Error('Invalid alpha mask');
  let filled = false,
    count = 0;
  const runs: number[] = [];
  for (let i = stride - 1; i < alpha.length; i += stride) {
    const on = alpha[i] >= 8;
    if (on !== filled) {
      runs.push(count);
      count = 0;
      filled = on;
    }
    count++;
  }
  runs.push(count);
  if (runs.length === 1) throw Error('No visible artwork here. Choose a non-empty frame.');
  return { w, h, runs };
}
const decoded = new WeakMap<Coverage, Int32Array>();
function label(mask: Coverage) {
  const old = decoded.get(mask);
  if (old) return old;
  const { w, h, runs } = mask,
    ids = new Int32Array(w * h);
  let n = 0;
  runs.forEach((len, i) => {
    if (i % 2) ids.fill(-1, n, n + len);
    n += len;
  });
  let id = 0;
  const queue = new Int32Array(w * h);
  for (let i = 0; i < ids.length; i++)
    if (ids[i] === -1) {
      let head = 0,
        tail = 0;
      id++;
      const visit = (j: number) => {
        if (ids[j] === -1) {
          ids[j] = id;
          queue[tail++] = j;
        }
      };
      visit(i);
      while (head < tail) {
        const j = queue[head++];
        if (j % w) visit(j - 1);
        if (j % w !== w - 1) visit(j + 1);
        visit(j + w);
        visit(j - w);
      }
    }
  decoded.set(mask, ids);
  return ids;
}
export function coverage(box: Box, mask?: Coverage) {
  const [x, y, bw, bh] = box,
    w = mask?.w ?? 1,
    h = mask?.h ?? 1,
    ids = mask ? label(mask) : undefined;
  const px = (v: number) => Math.floor(((v - x) * w) / bw),
    py = (v: number) => Math.floor(((v - y) * h) / bh);
  const cell = (i: number, j: number) => (i < 0 || i >= w || j < 0 || j >= h ? 0 : (ids?.[j * w + i] ?? 1));
  const group = ([a, b]: Point) => (mask ? cell(px(a), py(b)) : 1);
  const point = (i: number, j: number): Point => [x + ((i + 0.5) * bw) / w, y + ((j + 0.5) * bh) / h];
  // Grid vertices may fall on the transparent side of an edge. Extrapolate
  // from the closest covered pixel, never from the other side of a hole.
  function near(p: Point, max: number): Point | undefined {
    if (group(p) || !mask) return p;
    const i = px(p[0]),
      j = py(p[1]);
    let best: Point | undefined,
      limit = max * max;
    const dx = Math.ceil((max * w) / bw),
      dy = Math.ceil((max * h) / bh);
    for (let r = Math.max(0, j - dy); r <= Math.min(j + dy, h - 1); r++)
      for (let c = Math.max(0, i - dx); c <= Math.min(i + dx, w - 1); c++)
        if (cell(c, r)) {
          const q = point(c, r),
            d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
          if (d < limit) {
            limit = d;
            best = q;
          }
        }
    return best;
  }
  // Traversal includes every pixel intersected by the ray, not just its
  // endpoints or a shared component label (e.g. the two sides of a U).
  function connected(a: Point, b: Point) {
    if (!mask) return true;
    const c = group(a);
    if (!c || group(b) !== c) return false;
    const ax = ((a[0] - x) * w) / bw,
      ay = ((a[1] - y) * h) / bh,
      bx = ((b[0] - x) * w) / bw,
      by = ((b[1] - y) * h) / bh;
    let i = Math.floor(ax),
      j = Math.floor(ay);
    const u = Math.floor(bx),
      v = Math.floor(by);
    const di = Math.sign(bx - ax),
      dj = Math.sign(by - ay),
      dx = 1 / Math.abs(bx - ax),
      dy = 1 / Math.abs(by - ay);
    let tx = di ? Math.abs(i + (di > 0 ? 1 : 0) - ax) * dx : Infinity,
      ty = dj ? Math.abs(j + (dj > 0 ? 1 : 0) - ay) * dy : Infinity;
    while (i !== u || j !== v) {
      if (i === u) {
        j += dj;
        ty += dy;
      } else if (j === v) {
        i += di;
        tx += dx;
      } else if (Math.abs(tx - ty) < 1e-9) {
        if (cell(i + di, j) !== c || cell(i, j + dj) !== c) return false;
        i += di;
        j += dj;
        tx += dx;
        ty += dy;
      } else if (tx < ty) {
        i += di;
        tx += dx;
      } else {
        j += dj;
        ty += dy;
      }
      if (cell(i, j) !== c) return false;
    }
    return true;
  }
  const accepts = (p: Point, bone: Bone2) => {
    if (!mask) return true;
    const [a, b] = bone.a,
      dx = bone.b[0] - a,
      dy = bone.b[1] - b;
    const t = clamp(((p[0] - a) * dx + (p[1] - b) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return connected(p, [a + t * dx, b + t * dy]);
  };
  return { group, connected, point, cell, near, accepts };
}
