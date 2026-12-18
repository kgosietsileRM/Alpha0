import { handleScale, targetSize } from '@/draw/contact';
import { paintOverlay } from '@/engine/compositor';
import type { Ctx } from '@/engine/types';
import type { Point, Stroke } from '@/model/types';
import { cur } from '@/state/access';
import { editor, readUI } from '@/state/editor';
import { dist, flow, line, mapPath, plus } from './curves';
import { activeTrace } from './edit';
import { paintArt, trace } from './render';
import { locate, samePoint, targets, zoom, type Frame, type Hit } from './targets';
import { editTools, isInk, isPen, isSweep } from './tools';
import type { Knot, Location, Path } from './types';

/** Pointer-only decorations. They live on the existing guide canvas, so are
 * absent from onion frames, cache entries, cameras and exported pixels. */
interface Guide {
  point?: Point;
  hit?: Hit;
  next?: Knot;
  trail?: Point[];
  first?: Point;
  ghost?: { ink: Stroke; frame: Frame; center?: Point };
}
let hover: (Guide & { key: string }) | undefined;
const key = () => {
  const u = readUI();
  return [u.tool, u.scene, u.sel[0], u.frame, editor().revision].join(':');
};
export function preview(guide?: Guide) {
  hover = guide ? { ...guide, key: key() } : undefined;
  paintOverlay();
}
export function forget() {
  hover = undefined;
}
const cyan = '#6adbd6',
  orange = '#ff935f',
  dark = '#13191e';
function point(ctx: Ctx, p: Point, r: number, fill: string, stroke: string, width: number, square = false) {
  ctx.beginPath();
  if (square) ctx.rect(p[0] - r, p[1] - r, r * 2, r * 2);
  else ctx.arc(...p, r, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}
function outline(ctx: Ctx, p: Path, z: number, color = cyan, dash = false) {
  ctx.save();
  ctx.beginPath();
  trace(ctx, p);
  ctx.strokeStyle = '#14171bcc';
  ctx.lineWidth = 2.5 / z;
  ctx.stroke();
  if (dash) ctx.setLineDash([5 / z, 4 / z]);
  ctx.lineWidth = 1.18 / z;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}
function handle(ctx: Ctx, k: Knot, z: number) {
  for (const d of [k.i, k.o])
    if (d) {
      const b = plus(k.p, d);
      if (dist(k.p, b) * z < 3) continue;
      outline(ctx, line([k.p, b]), z, orange);
      point(ctx, b, (3.3 * handleScale()) / z, orange, dark, 1.1 / z);
    }
}
function contour(ctx: Ctx, path: Path, z: number, id?: Omit<Location, 'knot'>, tracing = false) {
  const u = readUI(),
    tool = u.tool,
    ends = tool === 'join',
    show = tool === 'direct' || tool === 'anchor' || tool === 'remove' || isPen(tool);
  outline(ctx, path, z);
  const all = path.knots.length;
  const selected = (j: number) => !!(id && u.anchor2 && samePoint({ ...id, knot: j }, u.anchor2));
  if (show)
    path.knots.forEach((k, j) => {
      if (
        all <= 14 ||
        selected(j) ||
        (j === all - 1 && tracing) ||
        (id && hover?.hit && samePoint({ ...id, knot: j }, hover.hit.loc))
      )
        handle(ctx, k, z);
    });
  if (!show && !ends && tool !== 'insert') return;
  path.knots.forEach((k, j) => {
    const end = !path.closed && (j === 0 || j === all - 1);
    if (ends && !end) return;
    const active =
      selected(j) || (id && u.join2 && samePoint({ ...id, knot: j }, u.join2)) || (tracing && j === all - 1);
    const r = all > 180 && !active ? 1.5 : (tracing && j === 0) || ends ? 5.5 : active ? 4.7 : 3.5;
    point(
      ctx,
      k.p,
      (r * (all <= 180 || active ? handleScale() : 1)) / z,
      active ? orange : tracing && !j ? '#96f1b4' : cyan,
      dark,
      1.3 / z,
      !ends && !k.smooth
    );
  });
}
export function drawGuides(ctx: Ctx) {
  const u = readUI(),
    tool = u.tool === 'direct' ? 'anchor' : u.tool,
    l = cur(),
    z = zoom();
  if (!isInk(tool)) return;
  const g = hover?.key === key() ? hover : undefined;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (g?.ghost) {
    const { ink, frame, center } = g.ghost,
      m = frame.matrix;
    ctx.save();
    if (m) ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    if (center) ctx.translate(...center);
    ctx.globalAlpha = ink.alpha ?? 1;
    paintArt(ctx, ink);
    ctx.restore();
  }
  if (isPen(tool) && (u.trace2 || g?.next)) {
    const t = activeTrace();
    const path: Path = t
      ? mapPath(t.paths[0], t.to)
      : { closed: false, knots: u.trace2 && 'start' in u.trace2 ? [u.trace2.start] : [] };
    const fresh = g?.next;
    if (fresh) {
      path.knots.push(fresh);
      if (tool === 'curvature') flow(path);
    }
    if (path.knots.length) {
      contour(ctx, path, z, undefined, true);
      if (!fresh && g?.point) {
        const close =
          path.knots.length >= 3 && dist(g.point, path.knots[0].p) * z <= targetSize(u.art.pickRange);
        const end: Knot = close ? path.knots[0] : { p: g.point, smooth: tool === 'curvature' };
        const head = path.knots.at(-1)!;
        const ghost: Path = { closed: false, knots: [{ ...head }, { ...end }] };
        if (tool === 'curvature') flow(ghost);
        outline(ctx, ghost, z, orange, true);
        if (close) point(ctx, end.p, 7 / z, '#ffffff30', '#98f4b3', 1.5 / z);
      }
    }
  } else if (editTools.has(tool) || tool === 'curvature') {
    const all = l ? targets(l) : [];
    if (g?.hit && g.hit.target.layer !== l) all.push(g.hit.target);
    for (const t of all)
      for (const [path, p] of t.paths.entries()) {
        if (tool === 'join' && p.closed) continue;
        contour(ctx, mapPath(p, t.to), z, { id: t.layer.id, drawing: t.drawing, stroke: t.stroke, path });
      }
    if (tool === 'join') {
      const one = u.join2 && locate(u.join2);
      const a = g?.first || (one && u.join2 && one.to(one.paths[u.join2.path].knots[u.join2.knot].p));
      if (a && g?.point) outline(ctx, line([a, g.hit?.p || g.point]), z, orange, true);
    }
    if (g?.hit) point(ctx, g.hit.p, 6.3 / z, '#ff864852', tool === 'remove' ? '#ff665c' : orange, 1.8 / z);
  }
  if (g?.point) {
    const sweep = isSweep(tool);
    if (sweep) {
      const r = u.options2.reach;
      const color = tool === 'pathEraser' ? '#ff8465' : cyan;
      if (g.trail) {
        ctx.beginPath();
        trace(ctx, line(g.trail));
        ctx.strokeStyle = color + '33';
        ctx.lineWidth = (r * 2) / z;
        ctx.stroke();
        outline(ctx, line(g.trail), z, color, true);
      }
      if (r > 3) {
        point(ctx, g.point, r / z, '#ffffff04', '#121419b0', 2.6 / z);
        point(ctx, g.point, r / z, '#ffffff03', color, 1.1 / z);
      }
    }
    if (g.trail && tool === 'shaper') outline(ctx, line(g.trail), z, orange, true);
  }
  ctx.restore();
}
