import { widthFor } from '@/draw/trail';
import { handleScale, canSnap } from '@/draw/contact';
import { mirrored } from '@/draw/symmetry';
import { mapPath as mapFor } from '@/ink/curves';
import { trace as tracePath } from '@/ink/render';
import type { Ctx } from '@/engine/types';
import { flatten, lerp, plus, scale } from '@/ink/curves';
import { drawGuides } from '@/ink/guide';
import { axes, targets, zoom, drawingFrame } from '@/ink/targets';
import { val } from '@/model/interpolate';
import type { Point } from '@/model/types';
import { cur, scene, chosen } from '@/state/access';
import { readUI } from '@/state/editor';
import { areas, brushTools, isArt, pixelOnly } from './catalog';
import { corners, rect, walk } from './geometry';
import { ghost, ghostPath } from './gestures';
import { layout, glyphPosition } from './letters';
import { grid } from './perspective';
import { activeRegion, keyFor, pixelLayer, session } from './pixel/surface';
import { pinPosition } from './transform';
import { useRuler } from './utility';
import { sampleColor } from './boards';

const aqua = '#61e1d5',
  gold = '#ff996c',
  violet = '#c0a7ff',
  dark = '#161820';
export function brushRing(p: Point, el: SVGPathElement, e: PointerEvent) {
  const ui = readUI(),
    t = ui.tool;
  if (!isArt(t) || !brushTools.includes(t)) return;
  const active = pixelOnly.includes(t) || t === 'eraser' ? pixelLayer() : undefined;
  const z = zoom(),
    f = active ? axes(active, scene()) : pixelOnly.includes(t) ? drawingFrame() : undefined,
    r = pixelOnly.includes(t) || t === 'subtract' || t === 'eraser' ? ui.pen / 2 : ui.art.radius;
  const center = f?.from(p) || p;
  const dynamics = (pixelOnly.includes(t) || t === 'eraser') && !['pxPencil', 'quick'].includes(t),
    pressure = dynamics ? widthFor(e, ui.art) : 1,
    nib = dynamics ? ui.art.nib : 'Round',
    ang = (ui.art.tilt * Math.PI) / 180;
  const shapeOff = (x: number, y: number): Point => {
    const s = r * pressure;
    if (!s) return [x, y];
    const ux = x / s,
      uy = y / s;
    let q: number;
    if (nib === 'Cross') {
      const ax = Math.abs(ux),
        ay = Math.abs(uy);
      q = Math.min(Math.max(ay, (ax / 0.36) * 0.85), Math.max(ax, (ay / 0.36) * 0.85));
    } else {
      const hw = Math.max(0.03, 0.88 * Math.min(1, Math.max(0, (uy + 1) / 1.8)));
      q = Math.max((Math.abs(ux) / hw) * 0.92, (uy - 0.55) / 0.45, -uy * 0.92);
    }
    const k = q > 0 ? s / q : s;
    return [ux * k, uy * k];
  };
  let d = '';
  for (let j = 0; j < 36; j++) {
    const angle = (j * Math.PI) / 18,
      dx = Math.cos(angle) * r * pressure,
      dy = Math.sin(angle) * r * pressure;
    const manhattan = Math.abs(dx) + Math.abs(dy);
    const off: Point =
      nib === 'Chisel'
        ? [dx * Math.cos(ang) - (dy * Math.sin(ang)) / 3.2, dx * Math.sin(ang) + (dy * Math.cos(ang)) / 3.2]
        : nib === 'Square'
          ? [Math.sign(dx) * r * pressure, Math.sign(dy) * r * pressure]
          : nib === 'Oval'
            ? [dx * 1.6, dy]
            : nib === 'Diamond' && manhattan > 0
              ? [(dx * r * pressure) / manhattan, (dy * r * pressure) / manhattan]
              : nib === 'Cross' || nib === 'Triangle'
                ? shapeOff(dx, dy)
                : [dx, dy];
    const q = plus(center, off);
    const [x, y] = scale(f ? f.to(q) : q, z);
    d += (j ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
  }
  el.setAttribute('d', d + 'Z');
  el.setAttribute('stroke', ['subtract', 'eraser', 'bgErase'].includes(t) ? gold : '#fffbeb');
}
/** All scene aids use the existing guide canvas, not the compositor or cache. */
export function drawDesk(c: Ctx) {
  const ui = readUI(),
    t = ui.tool,
    sc = scene(),
    desk = sc.desk,
    l = cur(),
    art = isArt(t),
    z = zoom();
  const { source, polygon, quad } = session(),
    area = activeRegion(),
    showGrid = desk?.grid?.show || t === 'perspGrid' || t === 'perspSelect';
  // Separate from the composition grid and from every cached/exported frame.
  if (ui.art.snapPoints && canSnap(t)) {
    c.save();
    c.fillStyle = '#93c8de80';
    const gap = ui.art.snapStep * Math.max(1, Math.ceil(10 / (z * ui.art.snapStep))),
      r = 0.85 / z;
    for (let x = 0; x <= sc.w; x += gap)
      for (let y = 0; y <= sc.h; y += gap) c.fillRect(x - r, y - r, 2 * r, 2 * r);
    c.restore();
  }
  if (ui.art.mirror !== 'Off' && mirrored(t)) {
    c.save();
    c.lineWidth = 1 / z;
    c.setLineDash([5 / z, 5 / z]);
    c.strokeStyle = '#7de4dfb0';
    c.beginPath();
    if (ui.art.mirror !== 'Top / bottom') {
      c.moveTo(sc.w / 2, 0);
      c.lineTo(sc.w / 2, sc.h);
    }
    if (ui.art.mirror !== 'Left / right') {
      c.moveTo(0, sc.h / 2);
      c.lineTo(sc.w, sc.h / 2);
    }
    c.stroke();
    c.restore();
  }
  const special = art && !['select', 'hand', 'eraser', 'text'].includes(t);
  if (!showGrid && !desk?.marks?.length && !special && !ghost && !area && !l?.plane && !l?.cut) return false;
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  function path(pts: Point[], color = aqua, loop = false, dash = false, width = 1.3) {
    c.beginPath();
    for (const a of pts) c.lineTo(...a);
    if (loop) c.closePath();
    c.lineWidth = width / z;
    c.strokeStyle = color;
    c.setLineDash(dash ? [4 / z, 4 / z] : []);
    c.stroke();
    c.setLineDash([]);
  }
  function handle([x, y]: Point, fill = aqua, size = 4, square = false) {
    c.fillStyle = fill;
    c.lineWidth = 1.35 / z;
    c.strokeStyle = dark;
    c.beginPath();
    const r = (size * handleScale()) / z;
    if (square) c.rect(x - r, y - r, r * 2, r * 2);
    else c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }
  function label(a: Point, text: string, color = aqua) {
    if (!text) return;
    c.save();
    c.scale(1 / z, 1 / z);
    c.font = '550 11px Inter, sans-serif';
    const w = Math.min(sc.w * z - 8, c.measureText(text).width + 13),
      x = Math.max(3, Math.min(sc.w * z - w - 3, a[0] * z + 5)),
      y = Math.max(3, Math.min(sc.h * z - 23, a[1] * z - 24));
    c.fillStyle = '#15161af0';
    c.beginPath();
    c.roundRect(x, y, w, 20, 4);
    c.fill();
    c.fillStyle = color;
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.fillText(text, x + 6, y + 10, Math.max(1, w - 11));
    c.restore();
  }
  if (showGrid) {
    const g = grid(),
      left: Point = [g.left, g.horizon],
      right: Point = [g.right, g.horizon],
      base = g.origin,
      top: Point = [base[0], Math.max(0, g.horizon - sc.h * 0.24)];
    path(
      [
        [0, g.horizon],
        [sc.w, g.horizon],
      ],
      '#ffcb7da8',
      false,
      true
    );
    path([top, base], '#ffffffb0');
    for (const vp of [left, right]) {
      const col = vp === left ? '#71cef5a0' : '#ff97529c';
      for (let i = 0; i <= g.lines; i++) {
        const k = i / g.lines;
        path([vp, lerp(top, base, k)], col, false, false, 0.88);
        const d = k / (2.15 - 1.15 * k);
        path([lerp(base, vp, d), lerp(top, vp, d)], col, false, false, 0.88);
      }
    }
    if (t === 'perspGrid') {
      handle(left, aqua, 5);
      handle(right, gold, 5);
      handle(base, '#fff', 5, true);
      label(base, 'Origin');
      label(left, 'L');
      label(right, 'R', gold);
    }
  }
  if (art && areas.includes(t))
    for (const [i, b] of (desk?.areas || []).entries()) {
      const pts = corners(b.box),
        selected = ui.art.board === i,
        color = selected ? gold : b.kind === 'slice' ? aqua : violet;
      path(pts, color, true, !selected, 1.4);
      label(pts[0], b.name + ' · ' + b.box[2] + '×' + b.box[3], color);
      if (selected) for (const q of pts) handle(q, color, 4, true);
    }
  if (ui.art.showMarks && desk?.marks) {
    let samples = 0,
      counts = 0,
      notes = 0;
    for (const [i, m] of desk.marks.entries()) {
      const selected = i === ui.art.marker,
        point = m.p,
        txt = m.kind === 'sample' ? sampleColor(point).toUpperCase() : m.text;
      const num = m.kind === 'sample' ? ++samples : m.kind === 'count' ? ++counts : ++notes;
      const col = m.kind === 'count' ? aqua : m.kind === 'note' ? '#ffcd65' : violet;
      handle(point, col, 9);
      c.font = `bold ${11 / z}px Inter,sans-serif`;
      c.fillStyle = dark;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(String(num), ...point);
      if (m.kind === 'sample' || (m.kind === 'note' && (selected || t === 'note')))
        label(point, txt.slice(0, 54), col);
    }
  }
  if (t === 'measure') {
    const { readout, pts } = useRuler.getState();
    if (pts.length) {
      path(pts);
      handle(pts[0]);
      handle(pts.at(-1)!);
      label(pts.at(-1)!, readout);
    }
  }
  if (ui.artMode === 'pixel' && (area || polygon || quad || source)) {
    const target = pixelLayer(),
      key = keyFor(target);
    if (area || polygon?.key === key || quad?.key === key || source?.key === key) {
      const f = target ? axes(target, sc) : drawingFrame();
      const origin = area?.origin;
      c.save();
      if (f?.matrix) c.transform(f.matrix.a, f.matrix.b, f.matrix.c, f.matrix.d, f.matrix.e, f.matrix.f);
      const k = z * (f?.k || 1);
      if (area && origin) {
        c.save();
        c.translate(...origin);
        if (ui.art.showMask) c.drawImage(maskTint(area.mask, area.w, area.h), 0, 0);
        c.lineWidth = 2.3 / k;
        c.strokeStyle = '#0f1523';
        c.stroke(area.border);
        c.lineWidth = 1.3 / k;
        c.strokeStyle = '#fffaf0';
        c.stroke(area.border);
        c.restore();
        const { x, y, w, h } = area.box;
        c.save();
        c.strokeStyle = aqua;
        c.lineWidth = 1 / k;
        c.setLineDash([5 / k, 5 / k]);
        c.strokeRect(x + origin[0], y + origin[1], w, h);
        c.restore();
      }
      c.restore();
      const toScene = (q: Point, offset: Point) => {
        const a = plus(q, offset);
        return f ? f.to(a) : a;
      };
      if (polygon?.key === key && t === 'polyLasso') {
        const pts = polygon.pts.map((q) => toScene(q, polygon.origin));
        path(pts, gold);
        for (const q of pts) handle(q, gold);
      }
      if (quad?.key === key && t === 'cropPlane') {
        const pts = quad.pts.map((q) => toScene(q, quad.origin));
        path(pts, aqua, true);
        for (let j = 1; j <= 2; j++)
          for (let i = 0; i < 2; i++)
            path([lerp(pts[i], pts[i + 1], j / 3), lerp(pts[(i + 3) % 4], pts[(i + 2) % 4], j / 3)], '#fff8');
        for (const q of pts) handle(q, gold, 5, true);
      }
      if (source?.key === key && (t === 'clone' || t === 'healing')) {
        const q = toScene(source.p, source.origin);
        handle(q, dark, 5);
        for (const offset of [
          [9, 0],
          [0, 9],
        ] as Point[])
          path([plus(q, scale(offset, -1 / z)), plus(q, scale(offset, 1 / z))], aqua);
      }
    }
  }
  if (
    art &&
    [
      'direct',
      'pathSelect',
      'scissors',
      'width',
      'reshape',
      'knife',
      'builder',
      'livePick',
      'mesh',
      'gradient',
    ].includes(t)
  ) {
    if (t === 'direct') drawGuides(c);
    for (const obj of chosen())
      for (const v of targets(obj)) {
        if (t !== 'direct')
          for (const p of v.paths) {
            c.beginPath();
            tracePath(c, mapFor(p, v.to));
            c.strokeStyle = '#7bf5deac';
            c.lineWidth = 1 / z;
            c.stroke();
          }
        if (t === 'width' && v.art.widths?.length) {
          const line = v.paths[0];
          if (line.knots.length > 1) {
            const centerline = walk(flatten(line), line.closed),
              stops = v.art.widths;
            for (const [i, s] of stops.entries()) {
              // Keep dense pressure envelopes readable and avoid overdrawing.
              if (stops.length > 16 && i % Math.ceil(stops.length / 16) !== 0 && i !== stops.length - 1)
                continue;
              const { p, angle } = centerline.at(centerline.length * s.t);
              const d: Point = [
                (-Math.sin(angle) * v.ink.w * s.scale) / 2,
                (Math.cos(angle) * v.ink.w * s.scale) / 2,
              ];
              path([v.to(plus(p, d)), v.to(plus(p, scale(d, -1)))], '#fff9');
              handle(v.to(p), gold, stops.length > 16 ? 2 : 3.6);
            }
          }
        }
        const field = v.art.paint;
        if (field && (t === 'gradient' || t === 'mesh')) {
          if (t === 'gradient' && v.art.fill && !field.nodes?.length) {
            path([v.to(field.a), v.to(field.b)], '#fff', false, true);
            handle(v.to(field.a), field.first, 6);
            handle(v.to(field.b), field.last, 6);
          }
          if (t === 'mesh' && field.nodes) {
            for (const [j, n] of field.nodes.entries()) {
              if (j) path([v.to(field.nodes[j - 1].p), v.to(n.p)], '#fff9', false, true);
              handle(v.to(n.p), '#fff', 6);
              handle(v.to(n.p), n.color, 4);
            }
          }
        }
      }
  }
  if (l && !l.space) {
    const f = axes(l, sc);
    if (f) {
      if (l.cut && t === 'select') for (const a of l.cut) path(a.map(f.to), aqua, true, true);
      if (t === 'touchText' && l.type === 'text') {
        const glyphs = layout(c, l, val(l, 'size'));
        const i = glyphPosition(glyphs, ui.art.glyph);
        for (const g of glyphs) {
          const q = f.to(g.at);
          handle(q, g === glyphs[i] ? gold : aqua, 2.6);
          if (g === glyphs[i]) {
            path(corners([g.at[0] - g.size / 2, g.at[1] - g.size / 2, g.size, g.size]).map(f.to), gold, true);
            label(q, 'Letter ' + (i + 1), gold);
          }
        }
      }
      if (t === 'puppet')
        for (const pin of l.pins) {
          const q = pinPosition(l, pin);
          path([plus(f.to([0, 0]), [pin.x, pin.y]), q], gold);
          handle(q, gold, 6);
          handle(q, dark, 2);
        }
    }
  }
  if (ghost?.pts.length) {
    const a = ghost.pts[0],
      b = ghost.pts.at(-1)!;
    if (ghost.paint) {
      c.save();
      ghost.paint(c);
      c.restore();
    }
    if (ghost.boundary) {
      path(ghost.boundary, '#141519aa', true, false, 3);
      path(ghost.boundary, ghost.kind === 'oval' ? aqua : gold, true, true);
    } else if (ghost.kind === 'oval') {
      const [x, y, w, h] = rect(a, b);
      c.beginPath();
      c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      c.strokeStyle = aqua;
      c.lineWidth = 1.5 / z;
      c.stroke();
    } else if (ghost.kind === 'stamp' && ghost.paint) {
      /* painted with the actual brush */
    } else if (ghost.kind === 'stamp' && ghost.radius) {
      const r = ghost.radius;
      c.save();
      c.globalAlpha = ghost.color ? ui.brushOpacity / 100 : 0.25;
      c.lineWidth = r * 2;
      c.strokeStyle = ghost.color || aqua;
      c.beginPath();
      for (const p of ghost.pts) c.lineTo(...p);
      c.stroke();
      c.restore();
    } else {
      const pts = ghostPath(ghost);
      path(pts, '#141519aa', ghost.kind === 'loop' || ghost.kind === 'box', false, 3);
      path(pts, gold, ghost.kind === 'loop' || ghost.kind === 'box', true);
    }
    if (ghost.label) label(b, ghost.label);
  }
  c.restore();
  return !!special || !!ghost || !!(area && ui.artMode === 'pixel') || (!!l?.plane && t === 'select');
}

const tints = new WeakMap<Uint8Array, HTMLCanvasElement>();
function maskTint(mask: Uint8Array, w: number, h: number) {
  const ready = tints.get(mask);
  if (ready) return ready;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!,
    image = ctx.createImageData(w, h);
  for (let j = 0, i = 0; j < mask.length; j++, i += 4) {
    image.data[i] = 41;
    image.data[i + 1] = 216;
    image.data[i + 2] = 197;
    image.data[i + 3] = mask[j] * 0.32;
  }
  ctx.putImageData(image, 0, 0);
  tints.set(mask, c);
  return c;
}
