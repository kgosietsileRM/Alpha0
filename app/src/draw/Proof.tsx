import { useLayoutEffect, useRef } from 'react';
import { graphs, isArt, liquids, typeTools, type ArtTool } from '@/art/catalog';
import { exampleData, paintLegend, plot } from '@/art/charts';
import { paintSpec, sampler } from '@/art/color';
import { shapeOf } from '@/art/shapes';
import { distort } from '@/art/transform';
import { applyEffect } from '@/art/pixel/filters';
import { line, bounds, mapPath, freehand } from '@/ink/curves';
import { style } from '@/ink/edit';
import { box as rectangle, ellipse, formAt, isBox } from '@/ink/figures';
import { paintArt, trace } from '@/ink/render';
import { isFigure, isInk } from '@/ink/tools';
import { readUI, useEditor, useView, selectScene } from '@/state/editor';
import type { Point, Tool } from '@/model/types';
import { rasterBrush } from './recipes';
import { useContact } from './contact';
import { widthProfile, nib } from './trail';
import s from './Palette.module.css';

const w = 288,
  h = 64;
const trail: Point[] = Array.from({ length: 52 }, (_, j) => {
  const t = j / 51;
  return [23 + t * 242, h / 2 + 12 * Math.sin(t * 6.7 + 2.6)];
});
const graphic = (t: Tool) =>
  [
    'custom',
    'spray',
    'textMask',
    'verticalMask',
    'shape',
    'gradient',
    'liveFill',
    'bucket',
    'mesh',
    'brush',
  ].includes(t) ||
  (isInk(t) && ['pen', 'pencil', 'paintbrush', 'blob', 'curvature'].includes(t)) ||
  (isArt(t) &&
    (graphs.includes(t) ||
      liquids.includes(t) ||
      typeTools.includes(t) ||
      (rasterBrush(t) && t !== 'quick')));
function proof(c: CanvasRenderingContext2D, t: Tool, stylus: boolean) {
  const u = readUI(),
    p = u.options2,
    a = u.art;
  const alpha = u.brushOpacity / 100;
  const weights = trail.map((_, i) =>
    a.response === 'Speed' || (stylus && a.response === 'Pen pressure')
      ? nib(0.12 + 0.88 * Math.sin((i * Math.PI) / 51), a)
      : 1
  );
  c.clearRect(0, 0, w, h);
  if (isInk(t) && isFigure(t)) {
    const box = isBox(t),
      small = ['star', 'polygon', 'spiral', 'polar'].includes(t);
    const span = small ? 26 : t === 'flare' ? 115 : t === 'arc' ? 126 : box ? 70 : 187;
    const height = t === 'line' ? 30 : box ? 46 : 0;
    const form = formAt(t, [0, 0], [span, height], p).form;
    const ink = style({ kind: t, live: form, paths: [] });
    c.translate(t === 'flare' ? 92 : w / 2, t === 'arc' ? h / 2 - (10 * p.bend) / 100 : h / 2);
    if (small) c.rotate(-Math.PI / 2);
    if (t === 'grid' || t === 'polar') ink.w = Math.max(0.5, Math.min(1.5, ink.w));
    else ink.w = Math.min(12, ink.w);
    if (t === 'flare') c.scale(0.63, 0.63);
    c.globalAlpha = alpha;
    paintArt(c, ink);
    return;
  }
  if (isArt(t) && graphs.includes(t)) {
    const chart = {
      w: t === 'pie' || t === 'radar' ? 86 : 196,
      h: 55,
      kind: t,
      table: t === 'scatter' ? '1,2\n2,1\n3,5\n4,4\n6,7' : exampleData,
      labels: a.labels,
      palette: a.series,
      accent: u.ink,
    };
    c.translate(w / 2, h / 2);
    for (const ink of plot(chart).strokes) {
      c.save();
      paintArt(c, ink);
      c.restore();
    }
    paintLegend(c, chart);
    return;
  }
  if (t === 'shape') {
    const n = u.shape === 'Triangle' ? 3 : 10;
    const path =
      u.shape === 'Ellipse'
        ? ellipse(31, 22)
        : u.shape === 'Star' || u.shape === 'Triangle'
          ? line(
              Array.from({ length: n }, (_, i): Point => {
                const t = (2 * Math.PI * i) / n,
                  r = n === 10 && i % 2 ? 0.44 : 1;
                return [26 * r * Math.sin(t), -26 * r * Math.cos(t)];
              }),
              true
            )
          : rectangle(31, 22);
    c.translate(w / 2, h / 2 + (n === 3 ? 6 : 0));
    c.fillStyle = u.ink;
    c.beginPath();
    trace(c, path);
    c.fill();
    return;
  }
  if (t === 'custom' || t === 'spray') {
    const paths =
      t === 'spray'
        ? (selectScene(useEditor.getState()).desk?.symbols?.find((x) => x.name === a.symbol)?.paths ??
          shapeOf(a.symbol))
        : shapeOf(a.panel);
    const [x, y, dx, dy] = bounds(paths),
      k = 44 / Math.max(0.01, dx, dy);
    c.translate(w / 2, h / 2);
    if (t === 'spray') c.rotate((Math.PI * a.angle) / 180);
    c.scale(k, k);
    c.translate(-x - dx / 2, -y - dy / 2);
    c.globalAlpha = alpha;
    c.fillStyle = u.ink;
    c.beginPath();
    for (const path of paths) trace(c, path);
    if (t === 'spray' && a.sprayStyle === 'Shadow') {
      c.shadowColor = '#0d1229ab';
      c.shadowOffsetX = 3;
      c.shadowOffsetY = 5;
      c.shadowBlur = 5;
    }
    if (t !== 'spray' || a.sprayStyle !== 'Outline') c.fill('evenodd');
    if (t === 'spray' && ['Outline', 'Ink', 'Sticker'].includes(a.sprayStyle)) {
      c.lineWidth = 2 / k;
      c.strokeStyle = a.sprayStyle === 'Sticker' ? 'white' : a.sprayStyle === 'Ink' ? '#151c2d' : u.ink;
      c.stroke();
    }
    return;
  }
  if (isArt(t) && (typeTools.includes(t) || ['textMask', 'verticalMask'].includes(t))) {
    c.translate(w / 2, h / 2);
    c.fillStyle = u.ink;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const vertical = t.startsWith('vertical');
    c.font = `580 ${Math.min(vertical ? 24 : 44, Math.max(9, Math.sqrt(a.fontSize) * (vertical ? 2.4 : 4.4)))}px Inter,sans-serif`;
    if (vertical) {
      c.fillText('A', 0, -12);
      c.fillText('a', 0, 12);
    } else c.fillText('Aa  Type', 0, 0);
    return;
  }
  if (['gradient', 'bucket', 'liveFill', 'mesh'].includes(t)) {
    const type = t === 'gradient' || t === 'mesh' || a.fill === 'Gradient' ? a.gradient : a.pattern;
    const field = paintSpec(
      type,
      type === 'Linear' ? [4, 0] : [w / 2, h / 2],
      type === 'Linear'
        ? [w - 4, 0]
        : [w / 2 + (type === 'Angular' ? 24 : type === 'Radial' || type === 'Diamond' ? 60 : 24), h / 2],
      u.ink,
      a.secondary
    );
    const col = sampler(field),
      out = c.createImageData(w, h);
    for (let y = 0, j = 0; y < h; y++)
      for (let x = 0; x < w; x++, j += 4) {
        const solid = (t === 'bucket' || t === 'liveFill') && a.fill === 'Color';
        if (!solid) {
          const v = col(x, y);
          out.data[j] = v[0];
          out.data[j + 1] = v[1];
          out.data[j + 2] = v[2];
          out.data[j + 3] = 255 * (u.artMode === 'pixel' || t === 'liveFill' ? alpha : 1);
        }
      }
    c.putImageData(out, 0, 0);
    if ((t === 'bucket' || t === 'liveFill') && a.fill === 'Color') {
      c.globalAlpha = alpha;
      c.fillStyle = u.ink;
      c.fillRect(0, 0, w, h);
    }
    return;
  }
  if (isArt(t) && liquids.includes(t)) {
    const pts: Point[] = Array.from({ length: 9 }, (_, i) => [24 + i * 30, h / 2]);
    const r = Math.min(40, Math.max(13, a.radius * 0.36));
    c.strokeStyle = '#5e646d';
    c.lineWidth = 1;
    c.beginPath();
    trace(c, line(pts));
    c.stroke();
    c.strokeStyle = '#78dfd3';
    c.lineWidth = 2;
    for (const dy of [-9, 0, 9]) {
      c.beginPath();
      const path = mapPath(line(pts), ([x, y]) => [x, y + dy]);
      trace(
        c,
        distort(
          path,
          t,
          [
            [w / 2 - 23, h / 2 - 6],
            [w / 2, h / 2 + 6],
            [w / 2 + 23, h / 2 + 1],
          ],
          r,
          a.flow / 100,
          useContact.getState().alt
        )
      );
      c.stroke();
    }
    return;
  }
  if (rasterBrush(t)) {
    const size = Math.max(1, Math.min(35, u.pen));
    if (!['pxBrush', 'pxPencil', 'pattern'].includes(t) || a.lockAlpha || a.mixMode !== 'Normal') {
      const g = c.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, '#8750d0');
      g.addColorStop(0.5, '#fa7c5a');
      g.addColorStop(1, '#ffd56c');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#28204485';
      for (let x = 0; x < w; x += 17) c.fillRect(x, 0, 3, h);
      if (t === 'redEye' || t === 'spot' || t === 'patch') {
        c.beginPath();
        c.arc(w / 2, h / 2, 5, 0, Math.PI * 2);
        c.fillStyle = t === 'redEye' ? '#fb151d' : '#221830';
        c.fill();
      }
    }
    const img = c.getImageData(0, 0, w, h),
      old = c.createImageData(w, h);
    for (let i = 0; i < old.data.length; i += 4) {
      old.data[i] = 100;
      old.data[i + 1] = 220;
      old.data[i + 2] = 200;
      old.data[i + 3] = 255;
    }
    applyEffect(img, {
      tool: t as ArtTool,
      points:
        t === 'patch'
          ? [
              [w / 2, h / 2],
              [w / 2 + 30, h / 2],
            ]
          : trail,
      widths: weights,
      opt: a,
      old,
      size,
      ink: u.ink,
      opacity: alpha,
      alt: useContact.getState().alt,
      source: [54, 18],
    });
    c.putImageData(img, 0, 0);
    return;
  }
  const writing = ['pencil', 'pen', 'curvature'].includes(t);
  c.globalAlpha = alpha;
  paintArt(c, {
    pts: [],
    color: u.ink,
    w: Math.min(34, writing ? p.weight : u.pen),
    art: {
      kind: 'paintbrush',
      profile: t === 'paintbrush' ? p.profile : 'Round',
      paths: [freehand(trail, p.smoothing)],
      widths: t === 'pen' || t === 'curvature' ? undefined : widthProfile(trail, weights),
    },
  });
}
export function Proof({ tool: t }: { tool: Tool }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const data = useView((u) => ({
    ink: u.ink,
    pen: u.pen,
    brushOpacity: u.brushOpacity,
    opt: u.options2,
    art: u.art,
    artMode: u.artMode,
    shape: u.shape,
  }));
  const symbols = useEditor((st) => selectScene(st).desk?.symbols),
    { device, alt } = useContact();
  useLayoutEffect(() => {
    const c = canvas.current?.getContext('2d', { willReadFrequently: true });
    if (!c) return;
    c.save();
    try {
      proof(c, t, device === 'pen');
    } finally {
      c.restore();
    }
  }, [data, t, symbols, device, alt]);
  if (!graphic(t) && !(isInk(t) && isFigure(t))) return null;
  return (
    <div className={s.proof} title="Live sample · scaled to fit">
      <canvas ref={canvas} width={w} height={h} data-tool-preview={t} aria-label="Live tool sample" />
    </div>
  );
}
