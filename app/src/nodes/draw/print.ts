import { formatRows, parseRows, plot, paintLegend } from '@/art/charts';
import { paintType } from '@/art/letters';
import type { Chart, Gradient, Layout, Pattern } from '@/art/types';
import { faceAt } from '@/art/faces';
import { paintSpec } from '@/art/color';
import { plus } from '@/ink/curves';
import { paintArt } from '@/ink/render';
import { pathPaint } from '../appearance';
import { radians, rectangle } from '../geometry';
import type { PathPaint, Picture, Signals } from '../types';
import {
  bounds,
  check,
  closedPoints,
  fromInk,
  inkLine,
  local,
  pass,
  selectedPath,
  visual,
  wave,
  type Flow,
} from './flow';
import { cutout, refined } from './masks';
import { pixelNode } from './pixels';

export function gradients(q: Flow): Signals {
  const { t, str, color, start, end } = q;
  const frame = t === 'gradient' && !q.paths.geometry;
  const paths = frame ? rectangle(q.width, q.height).paths : q.source().paths;
  if (t === 'livePick') {
    const p = selectedPath(q, paths),
      ink = pathPaint(p),
      edge = str('mode') === 'Edge';
    const color = (edge ? ink.stroke : ink.fill) ?? ink.fill ?? ink.stroke ?? '#ffffff';
    const width = ink.stroke ? (ink.width ?? 2) : 0;
    return visual([edge ? { ...p, paint: { stroke: color, width: width || 2 } } : p], { color, width });
  }
  const mesh = t === 'mesh',
    face = t === 'liveFill',
    at = face && str('mode') === 'At point';
  const region = at
    ? faceAt(paths.map(inkLine), start).map((p) => fromInk(p))
    : paths.filter((p) => p.closed);
  check(region.length > 0, at ? 'Move X and Y inside a bounded face' : 'Connect a closed shape');
  const [a, b, w, h] = bounds(region),
    pattern = face && str('fill') === 'Pattern';
  const pigment = paintSpec(
    pattern ? (str('pattern') as Pattern) : (str('gradient', 'Linear') as Gradient),
    t === 'gradient' ? start : [a, b],
    t === 'gradient' ? end : pattern ? [a + 30, b] : [a + w, b + h],
    color,
    str('secondary')
  );
  if (mesh)
    pigment.nodes = [
      { p: start, color: str('middle') },
      { p: q.xy('cx', 'cy'), color: str('corner') },
    ];
  const cache = new Map<PathPaint | undefined, PathPaint>();
  const recolored = region.map((p) => {
    const key = p.paint;
    if (!cache.has(key))
      cache.set(key, {
        ...(at ? { fillRule: 'evenodd' as const } : pathPaint(p)),
        fill: color,
        pigment: face && str('fill') === 'Color' ? undefined : pigment,
        opacity: q.opacity,
      });
    return { ...p, paint: cache.get(key) };
  });
  // Keep the original linework above the new face, even for an open arrangement.
  const result = visual(
    at
      ? [
          ...paths,
          ...recolored,
          ...paths
            .filter((v) => pathPaint(v).stroke)
            .map((v) => ({ ...v, paint: { ...pathPaint(v), fill: undefined, pigment: undefined } })),
        ]
      : [...recolored, ...paths.filter((p) => !p.closed)]
  );
  if (t === 'gradient') {
    if (frame) {
      // The full-frame field is also an editable rectangle on Geometry.
      result.image = pixelNode(q).image;
    } else if (q.images.mask || q.images.image) {
      // A mask narrows, rather than replaces, a connected silhouette.
      const fill = result.image as Picture;
      const layer = q.images.mask ? cutout(fill, q.images.mask) : fill;
      result.image = q.images.image
        ? pass(
            (f) => {
              const c = f.canvas.getContext('2d')!;
              c.drawImage(f.read('image')!, 0, 0);
              c.drawImage(f.read('layer')!, 0, 0);
            },
            { image: q.images.image, layer }
          )
        : layer;
    }
  }
  return result;
}

export function chartNode(q: Flow): Signals {
  const { x, str, start, t } = q;
  const structured = q.tableRows('table');
  const rows = parseRows(
    (structured.length ? formatRows(structured) : str('table')).replaceAll('|', '\n'),
    t === 'scatter'
  );
  const row = check(rows[x('row') - 1], `Choose a row from 1 to ${rows.length}`),
    j = x('column') - 1;
  check(j < row.v.length, `Choose a series from 1 to ${row.v.length}`);
  const value = (row.v[j] += x('delta'));
  const table = rows.map((r) => [r.name, ...r.v].join(',')).join('\n');
  const chart: Chart = {
    kind: t as Chart['kind'],
    table,
    w: x('width'),
    h: x('height'),
    palette: str('palette'),
    accent: q.color,
    labels: !!x('labels'),
  };
  const drawing = plot(chart);
  const paths = drawing.strokes.flatMap((s) => {
    const paint = { fill: s.art?.fill, stroke: s.w ? s.color : undefined, width: s.w, opacity: s.alpha };
    return s.art!.paths.map((p) => {
      const a = fromInk(p, paint);
      return { ...a, points: a.points.map((v) => plus(v, start)) };
    });
  });
  // Image keeps every data point and label even past the geometry socket's
  // 128-path budget. No scene layers are created for the individual marks.
  const image = pass((f) => {
    const c = local(f);
    c.translate(...start);
    for (const s of drawing.strokes) {
      c.globalAlpha = s.alpha ?? 1;
      paintArt(c, s);
    }
    c.globalAlpha = 1;
    paintLegend(c, chart);
  });
  return visual(paths, { rows: rows.length, value, image, table: { type: 'table' as const, rows } });
}

export function letters(q: Flow): Signals {
  const { str, t, x, start, inputPath } = q;
  const area = t === 'areaText' || t === 'verticalArea',
    onPath = t === 'pathText' || t === 'verticalPath';
  const spec: Layout = { vertical: t.startsWith('vertical') };
  if (area) {
    const w = x('width'),
      h = x('height');
    spec.box = [-w / 2, -h / 2, w, h];
  }
  if (onPath) spec.path = closedPoints(inputPath || wave(490, 58));
  if (t === 'touchText')
    spec.letters = {
      [x('glyph') - 1]: { x: q.delta[0], y: q.delta[1], r: radians(x('angle')), scale: x('scale') / 100 },
    };
  const text = str('text').replaceAll('\\n', '\n'),
    weight = str('weight');
  const font = str('font') === 'Serif' ? 'serif' : str('font') === 'Mono' ? 'monospace' : 'Inter';
  const mask = t === 'verticalMask' || t === 'textMask';
  const image = pass((f) => {
    const c = local(f);
    c.translate(...start);
    c.rotate(radians(x('rotation')));
    c.globalAlpha = q.opacity;
    paintType(
      c,
      {
        text,
        layout: spec,
        font,
        align: 'center',
        tracking: x('tracking'),
        pathStart: onPath ? x('amount') / 100 : undefined,
        fill: mask ? '#ffffff' : q.color,
        bold: weight === 'Bold',
        heavy: weight === 'Black',
      },
      x('size'),
      0
    );
  });
  if (!mask) return { image, text };
  const matte = refined(q, image);
  return { image: cutout(q.images.image, matte), mask: matte, text };
}
