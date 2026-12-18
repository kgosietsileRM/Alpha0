import { makeCanvas } from '@/app/dom';
import type { DrawingPass, Picture } from '@/nodes/types';

type Job = Picture | DrawingPass;
export type Surfaces = ReadonlyMap<Job, HTMLCanvasElement>;
/** A plain pass already is a full local canvas. Do not copy it between
 * consecutive filters. Composited or transformed pictures get their own job. */
function job(src: Picture): Job {
  const p = src.parts[0];
  return src.parts.length === 1 && p.drawing && Object.keys(p).length === 1 ? p.drawing : src;
}
const steps = (picture: Picture) =>
  picture.parts.flatMap((p) => (p.drawing && p.opacity !== 0 ? [p.drawing] : []));

/** Build the schedule from the requested output, not from every node in
 * the graph. Render a shared input once, and release its pixels after its
 * final reader. Neither a long chain nor a fan-out allocates a frame per wire. */
export function prepareDrawing(
  picture: Picture,
  width: number,
  height: number,
  w: number,
  h: number,
  paint: (canvas: HTMLCanvasElement, picture: Picture, ready: Surfaces) => void
) {
  const order: Job[] = [],
    last = new Map<Job, number>(),
    ready = new Map<Job, HTMLCanvasElement>();
  function visit(item: Job) {
    if (last.has(item)) return;
    last.set(item, -1);
    const inputs = 'render' in item ? Object.values(item.sources).map(job) : steps(item);
    for (const src of inputs) visit(src);
    for (const src of inputs) last.set(src, order.length);
    order.push(item);
  }
  const finals = steps(picture);
  for (const item of finals) visit(item);
  for (const item of finals) last.set(item, order.length);
  const release = Array.from({ length: order.length + 1 }, (): Job[] => []);
  for (const [item, i] of last) release[i].push(item);
  let active = 0,
    peak = 1;
  for (const items of release) {
    peak = Math.max(peak, ++active);
    active -= items.length;
  }
  // 4K at normal fan-in. Very wide graphs share a fixed scratch budget.
  const scale = Math.min(1, 8192 / Math.max(w, h), Math.sqrt(Math.min(8400000, 30000000 / peak) / (w * h)));
  const widthPx = Math.max(1, Math.round(w * scale)),
    heightPx = Math.max(1, Math.round(h * scale));
  const pool: HTMLCanvasElement[] = [];
  for (const [i, item] of order.entries()) {
    const canvas = pool.pop() ?? makeCanvas(widthPx, heightPx);
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    c.clearRect(0, 0, widthPx, heightPx);
    c.save();
    if ('render' in item) {
      item.render({
        canvas,
        width,
        height,
        read: (name) => {
          const src = item.sources[name];
          return src ? ready.get(job(src)) : undefined;
        },
      });
    } else paint(canvas, item, ready);
    c.restore();
    ready.set(item, canvas);
    for (const finished of release[i]) {
      pool.push(ready.get(finished)!);
      ready.delete(finished);
    }
  }
  for (const canvas of pool) canvas.width = 1;
  return ready;
}
