import { paintArt } from '@/ink/render';
import { shiftOn, altOn, targetSize } from '@/draw/contact';
import { makeCanvas } from '@/app/dom';
import { closeDialog, modal, say } from '@/app/overlays';
import { field, help, numField, two, toggleField } from '@/components/Fields';
import { paintOverlay } from '@/engine/compositor';
import { decodeMedia } from '@/engine/io';
import { lockedArt } from '@/flat/context';
import { bounds, dist, flatten, minus, mapPath } from '@/ink/curves';
import { axes, drawingFrame, pick, zoom } from '@/ink/targets';
import type { At } from '@/ink/input';
import { val } from '@/model/interpolate';
import { clamp, copy, uid } from '@/model/math';
import { prop } from '@/model/tracks';
import type { Box, Layer, Point } from '@/model/types';
import { cur, scene, setValue } from '@/state/access';
import { patchUI, readUI, workingProject } from '@/state/editor';
import { mutate } from '@/state/history';
import { catalog, graphs, type ArtTool } from './catalog';
import { exampleData, plot, palettes, paintLegend } from './charts';
import { center, rect, extent } from './geometry';
import { dragEdit, trace } from './gestures';
import { activePath, artAt, choose, currentDrawing, findPath, followArt, newArt, stroke } from './layers';
import { layout, glyphPosition } from './letters';
import { setting } from './memory';
import { shapeOf } from './shapes';
import type { Chart, Photo, Layout } from './types';

export function chartDialog(data?: Chart, pos?: Point) {
  const l = cur(),
    d = currentDrawing(),
    value = data || d?.chart;
  if (!value) return;
  if (!data && l && lockedArt(scene(), l)) return say('Unlock the chart first', 'Lock');
  modal(
    data ? 'Create graph' : 'Edit graph',
    <>
      {two(
        field(
          'Graph type',
          'kind',
          value.kind,
          graphs.map((id) => [id, catalog[id].name])
        ),
        field('Color series', 'palette', value.palette, [...Object.keys(palettes), 'Ink'])
      )}
      {field('Data', 'table', value.table, 'textarea', {
        required: true,
        focus: true,
        rows: 6,
        spellCheck: false,
        maxLength: 32000,
      })}
      {help(
        'One row per category: label, value, value… Paste tab-separated cells or use commas. Scatter uses X, Y. Pie uses the first data series.'
      )}
      {two(numField('Width', 'width', value.w, 24, 20000), numField('Height', 'height', value.h, 24, 20000))}
      {toggleField('Show labels', 'labels', value.labels)}
    </>,
    {
      icon: 'ChartColumn',
      width: 415,
      ok: data ? 'Create graph' : 'Update graph',
      submit: (v) => {
        const chart: Chart = {
          ...value,
          kind: v.kind as ArtTool,
          table: v.table,
          w: +v.width,
          h: +v.height,
          palette: v.palette,
          labels: !!v.labels,
          accent: readUI().ink,
        };
        try {
          const { strokes } = plot(chart);
          mutate(() => {
            const layer = data ? newArt('vector', catalog[chart.kind].name, pos!, 'ChartColumn') : l!;
            const drawing = data ? layer.drawings![1] : d!;
            drawing.strokes = strokes;
            drawing.chart = chart;
            setting({ series: v.palette, labels: !!v.labels });
          });
          followArt();
        } catch (e) {
          say((e as Error).message, 'Info');
          return false;
        }
      },
    }
  );
}
export function frameDialog(l = cur()) {
  if (!l?.photo || lockedArt(scene(), l)) return;
  const f = { ...l.photo, w: val(l, 'width'), h: val(l, 'height') };
  const images = workingProject().media.filter((m) => m.type === 'image' && !m.builtin);
  const assign = (v: Record<string, string>, asset = v.asset) => {
    const w = +v.width,
      h = +v.height;
    l.photo = { w, h, asset, fit: v.fit as Photo['fit'], shape: v.shape as Photo['shape'] };
    l.shape = v.shape;
    if (Math.abs(w - f.w) > 0.0001) setValue(l, 'width', w);
    if (Math.abs(h - f.h) > 0.0001) setValue(l, 'height', h);
  };
  modal(
    'Image frame',
    <>
      {field('Image', 'asset', f.asset || '', [['', 'Empty frame'], ...images.map((i) => [i.id, i.name])])}
      {two(
        field('Shape', 'shape', f.shape, ['Rectangle', 'Ellipse']),
        field('Fit', 'fit', f.fit, ['Cover', 'Contain'])
      )}
      {two(numField('Width', 'width', f.w, 1, 20000), numField('Height', 'height', f.h, 1, 20000))}
      <label style={{ fontSize: 12, display: 'grid', gap: 8 }}>
        Or place a new image
        <input
          type="file"
          accept="image/*"
          onChange={(ev) => {
            const file = ev.target.files?.[0];
            const form = ev.currentTarget.form;
            if (!file || !form || !form.reportValidity()) return;
            const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
            const id = uid(),
              reader = new FileReader(),
              doc = workingProject();
            reader.onload = async () => {
              try {
                const info = await decodeMedia(id, 'image', String(reader.result));
                if (
                  !form.isConnected ||
                  doc !== workingProject() ||
                  !scene().layers.includes(l) ||
                  lockedArt(scene(), l)
                )
                  return;
                closeDialog();
                mutate(() => {
                  doc.media.push({ id, type: 'image', name: file.name, w: info.w, h: info.h });
                  assign(values, id);
                });
              } catch {
                say('Choose a supported image file', 'Info');
              }
            };
            reader.readAsDataURL(file);
          }}
        />
      </label>
      {help('Double-click the frame with Selection to replace its image.')}
    </>,
    {
      icon: 'ImagePlus',
      ok: 'Apply',
      cancel: 'Close',
      submit: (v) => mutate(() => assign(v)),
    }
  );
}
function addType(t: ArtTool, at: Point, box: Box | undefined, boundary?: Point[], path?: Point[]) {
  const vertical = t === 'verticalText' || t === 'verticalArea' || t === 'verticalPath';
  const initial = readUI().art.fontSize;
  const size = Math.max(
    1,
    Math.floor(
      box ? Math.min(initial, box[2] / (vertical ? 1.35 : 3), box[3] / (vertical ? 3 : 1.35)) : initial
    )
  );
  modal(
    'New text',
    <>
      {field('Text', 'val', 'Title', 'textarea', { rows: 3, maxLength: 8000, focus: true, required: true })}
      {two(
        numField('Type size', 'size', size, 1, 2000),
        field('Align', 'align', box || path ? 'left' : 'center', ['left', 'center', 'right'])
      )}
      {path
        ? help('Characters follow the selected curve. Use Touch Type to adjust individual letters.')
        : box
          ? help('Text wraps within the boundary. Reduce type size to fit additional lines.')
          : null}
    </>,
    {
      icon: 'Type',
      ok: 'Add text',
      submit: (v) => {
        const opts: Layout = { vertical, box, boundary, path };
        const sample = { layout: opts, text: v.val, align: v.align } as Layer;
        const letters = layout(makeCanvas(1, 1).getContext('2d')!, sample, +v.size);
        if (!letters.length) {
          say('Text does not fit. Reduce the size.', 'Info');
          return false;
        }
        mutate(() => {
          const l = newArt('text', 'Text', at);
          l.text = v.val;
          l.name = v.val.slice(0, 42);
          l.align = v.align as CanvasTextAlign;
          l.fill = readUI().ink;
          prop(l, 'size').v = +v.size;
          l.layout = opts;
          setting({ fontSize: +v.size });
          patchUI({ tool: 'select' });
        });
        followArt();
        if (letters.length < Array.from(v.val.replace(/\n/g, '')).length)
          say('Text overflows the frame. Reduce Type size to show more.', 'Info');
      },
    }
  );
}
export function objectDown(t: ArtTool, e: PointerEvent, at: At) {
  const ui = readUI(),
    opt = ui.art,
    f = drawingFrame();
  if (!f) return say('Unlock this group to add artwork', 'Lock');
  const p = at(e),
    pathText = ['pathText', 'verticalPath'].includes(t),
    area = ['areaText', 'verticalArea'].includes(t);
  if (pathText || area) {
    const hit = pick(p, 'insert', targetSize(opt.pickRange) / zoom()),
      target = hit?.target || findPath(p, undefined, opt.pickRange) || (pathText ? activePath() : undefined);
    if (target) {
      const path = target.paths[hit?.loc.path || 0];
      const pts = flatten(path).map((q) => f.from(target.to(q))),
        box = extent(pts),
        mid = center(box);
      if (pathText) {
        if (path.closed) pts.push(pts[0]);
        return addType(
          t,
          mid,
          undefined,
          undefined,
          pts.map((q) => minus(q, mid))
        );
      }
      if (path.closed)
        return addType(
          t,
          mid,
          [-box[2] * 0.5, -box[3] * 0.5, box[2], box[3]],
          pts.map((q) => minus(q, mid))
        );
    }
    if (pathText) return say('Click an editable vector path', 'Info');
  }
  const chartAt = (w: number, h: number): Chart => ({
    w,
    h,
    kind: t,
    table: t === 'scatter' ? '1, 11\n2, 7\n4, 16\n5, 19\n7, 17' : exampleData,
    labels: opt.labels,
    palette: opt.series,
    accent: ui.ink,
  });
  const customAt = (w: number, h: number) => {
    const paths = shapeOf(opt.panel),
      size = bounds(paths);
    return {
      ...stroke(
        paths.map((p) => mapPath(p, ([x, y]) => [(x * w) / size[2], (y * h) / size[3]])),
        ui.ink
      ),
      alpha: ui.brushOpacity / 100,
    };
  };
  trace(
    e,
    at,
    'box',
    (pts, _, moved) => {
      const a = f.from(pts[0]),
        b = f.from(pts.at(-1)!),
        block = graphs.includes(t) || t === 'custom' || t === 'frame';
      const box = rect(a, b),
        defaultW = t === 'custom' ? 190 : 440,
        defaultH = t === 'custom' ? 190 : 280;
      const where = moved ? center(box) : a,
        w = clamp(moved ? box[2] : defaultW, block ? 24 : 4, 20000),
        h = clamp(moved ? box[3] : defaultH, block ? 24 : 4, 20000);
      if (graphs.includes(t)) return chartDialog(chartAt(w, h), where);
      if (t === 'custom') {
        mutate(() => {
          const l = newArt('vector', opt.panel, where, 'Shapes');
          l.drawings![1].strokes = [customAt(w, h)];
        });
        followArt();
        return;
      }
      if (t === 'frame') {
        mutate(() => {
          const l = newArt('shape', 'Frame', where, 'ImagePlus');
          l.photo = { shape: opt.face, w, h, fit: 'Cover' };
          prop(l, 'width').v = w;
          prop(l, 'height').v = h;
          l.shape = opt.face;
        });
        followArt();
        frameDialog();
        return;
      }
      addType(t, where, area || moved ? [-w / 2, -h / 2, w, h] : undefined);
    },
    (pts) => {
      const [x, y, w, h] = rect(f.from(pts[0]), f.from(pts.at(-1)!));
      const m = f.matrix;
      if (!m || w < 4 || h < 4 || w > 20000 || h > 20000) return {};
      return {
        paint: (ctx) => {
          ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
          ctx.translate(x + w / 2, y + h / 2);
          if (t === 'custom') {
            ctx.globalAlpha = ui.brushOpacity / 100;
            paintArt(ctx, customAt(w, h));
          } else if (graphs.includes(t) && w >= 24 && h >= 24) {
            const chart = chartAt(w, h);
            for (const ink of plot(chart).strokes) {
              ctx.save();
              ctx.globalAlpha = ink.alpha ?? 1;
              paintArt(ctx, ink);
              ctx.restore();
            }
            paintLegend(ctx, chart);
          } else if (t === 'frame') {
            ctx.beginPath();
            if (opt.face === 'Ellipse') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
            else ctx.rect(-w / 2, -h / 2, w, h);
            ctx.fillStyle = '#6be1cf23';
            ctx.fill();
            ctx.lineWidth = 1 / (f.k * zoom());
            ctx.strokeStyle = '#81e0cf';
            ctx.stroke();
            ctx.clip();
            ctx.beginPath();
            ctx.moveTo(-w / 2, -h / 2);
            ctx.lineTo(w / 2, h / 2);
            ctx.moveTo(-w / 2, h / 2);
            ctx.lineTo(w / 2, -h / 2);
            ctx.stroke();
          } else if (area) {
            // Light rhythm lines show the type direction and leading before text is entered.
            const vertical = t === 'verticalArea',
              step = Math.max(2 / zoom(), opt.fontSize * 1.2);
            if (vertical) ctx.rotate(Math.PI / 2);
            const rows = vertical ? w : h,
              span = vertical ? h : w;
            ctx.fillStyle = ui.ink;
            ctx.globalAlpha = 0.36;
            for (let i = 0; i < 60 && i * step < rows; i++)
              ctx.fillRect(
                -span / 2,
                -rows / 2 + i * step,
                span * (i % 3 === 2 ? 0.66 : 0.92),
                Math.min(step * 0.33, rows - i * step)
              );
          }
        },
      };
    },
    f
  );
}
export function touch(e: PointerEvent, at: At) {
  const p = at(e),
    l = artAt(p);
  if (!l || l.type !== 'text') return say('Pick a letter on a text layer', 'Info');
  const f = axes(l, scene());
  if (!f) return;
  const glyphs = layout(makeCanvas(1, 1).getContext('2d')!, l, val(l, 'size'));
  const hit = glyphs.sort((a, b) => dist(p, f.to(a.at)) - dist(p, f.to(b.at)))[0];
  if (!hit) return;
  choose(l);
  setting({ glyph: hit.index });
  paintOverlay();
  const spec = copy(l.layout || ({} as Layout)),
    v = spec.letters?.[hit.index] || { x: 0, y: 0, scale: 1, r: 0 },
    q = f.from(p);
  dragEdit(e, at, (a, ev) => {
    const delta = minus(f.from(a), q),
      o = { ...v },
      factor = dist(q, hit.at);
    if (shiftOn(ev))
      o.scale = clamp(
        v.scale * (factor < 6 ? Math.exp(-delta[1] / 90) : dist(f.from(a), hit.at) / factor),
        0.05,
        20
      );
    else if (altOn(ev)) o.r += delta[0] * 0.02;
    else {
      o.x += delta[0];
      o.y += delta[1];
    }
    l.layout = { ...spec, letters: { ...spec.letters, [hit.index]: o } };
  });
}
// Bind both the header and palette to the same numbering and character.
export function letterControls(layer: Layer | undefined, selected: number) {
  if (!layer || layer.type !== 'text' || lockedArt(scene(), layer)) return;
  const glyphs = layout(makeCanvas(1, 1).getContext('2d')!, layer, val(layer, 'size'));
  const i = glyphPosition(glyphs, selected);
  if (i < 0) return;
  const choose = (v: number) => {
    setting({ glyph: glyphs[clamp(Math.round(v) - 1, 0, glyphs.length - 1)].index });
    paintOverlay();
  };
  return {
    number: i + 1,
    count: glyphs.length,
    choose,
    adjust: (key: Parameters<typeof adjustGlyph>[0]) => {
      if (cur()?.id !== layer.id) return;
      if (selected !== glyphs[i].index) choose(i + 1);
      adjustGlyph(key);
    },
  };
}
function adjustGlyph(v: 'reset' | 'left' | 'right' | 'larger' | 'smaller') {
  const l = cur();
  if (!l || l.type !== 'text' || lockedArt(scene(), l)) return;
  mutate(() => {
    const layout = (l.layout ??= {}),
      letters = (layout.letters ??= {}),
      n = readUI().art.glyph;
    if (v === 'reset') delete letters[n];
    else {
      const a = (letters[n] ??= { x: 0, y: 0, r: 0, scale: 1 });
      if (v === 'left' || v === 'right') a.r += ((v === 'left' ? -1 : 1) * Math.PI) / 12;
      else a.scale = clamp(a.scale * (v === 'larger' ? 1.2 : 1 / 1.2), 0.05, 20);
    }
  });
}
