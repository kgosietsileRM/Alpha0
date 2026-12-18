import { say, modal } from '@/app/overlays';
import { field } from '@/components/Fields';
import { mapPath, plus, rotate, scale, minus, dist } from '@/ink/curves';
import { axes, drawingFrame, editablePaths } from '@/ink/targets';
import { seedRand, clamp } from '@/model/math';
import type { Point, Stroke } from '@/model/types';
import { cur, scene } from '@/state/access';
import { readUI } from '@/state/editor';
import { mutate } from '@/state/history';
import { lockedArt } from '@/flat/context';
import { type ArtTool, catalog } from './catalog';
import { tint } from './color';
import { setting } from './memory';
import { currentDrawing, followArt, newArt, stroke } from './layers';
import { dabs } from './pixel/dabs';
import { paintArt } from '@/ink/render';
import type { Ctx } from '@/engine/types';
import { normalize, shapeOf } from './shapes';
import type { Path } from '@/ink/types';
import type { Ornament } from './types';
import { silhouettes } from './types';

export function makeSymbol() {
  const t = editablePaths()
    .filter((t) => t.layer === cur())
    .flatMap((t) => t.paths.filter((p) => p.closed));
  if (!t.length) return say('Select a closed vector shape first', 'Info');
  if (t.reduce((s, p) => s + p.knots.length, 0) > 2500 || t.length > 128)
    return say('Use a simpler symbol', 'Info');
  const paths = normalize(t);
  modal(
    'New symbol',
    field('Name', 'name', 'Symbol ' + ((scene().desk?.symbols?.length || 0) + 1), 'text', {
      focus: true,
      required: true,
      maxLength: 40,
    }),
    {
      ok: 'Save symbol',
      submit: (v) => {
        const name = v.name.trim();
        if (
          !name ||
          silhouettes.some((a) => a === name) ||
          scene().desk?.symbols?.some((s) => s.name === name)
        ) {
          say('Choose a unique symbol name', 'Info');
          return false;
        }
        mutate(() => {
          const desk = (scene().desk ??= {});
          (desk.symbols ??= []).push({ name, paths });
          setting({ symbol: name });
        });
      },
    }
  );
}
function instance(s: Ornament, ink: string, alpha: number, geometry?: Path[]) {
  const base = geometry || scene().desk?.symbols?.find((t) => t.name === s.name)?.paths || shapeOf(s.name);
  const outline = s.style === 'Outline',
    edge = s.style === 'Ink' || s.style === 'Sticker';
  const line = stroke(
    base.map((p) => mapPath(p, (q) => plus(s.center, scale(rotate(q, s.turn), s.size)))),
    outline ? undefined : ink,
    edge ? (s.style === 'Ink' ? '#151c2d' : '#ffffff') : ink,
    edge || outline ? s.size * (outline ? 0.06 : 0.045) : 0
  );
  line.alpha = alpha;
  line.art!.symbol = s;
  return line;
}
export function spray(t: ArtTool, trail: Point[], alt: boolean, widths?: number[], draft = false) {
  const ui = readUI(),
    opt = ui.art,
    sc = scene(),
    radius = opt.radius,
    pressure = opt.flow / 100;
  const active = cur(),
    existing =
      active &&
      active.inkPath &&
      !active.plane &&
      !active.space &&
      currentDrawing(active)?.strokes.some((s) => s.art?.symbol) &&
      !lockedArt(sc, active)
        ? active
        : undefined;
  const points: Point[] = [];
  const forces: number[] = [];
  dabs(trail, widths, Math.max(6, radius * 0.36), (p, _, k) => {
    points.push(p);
    forces.push(k);
  });
  if (t === 'spray' && !alt) {
    const f = existing ? axes(existing, sc) : drawingFrame();
    if (!f) return draft ? undefined : say('Unlock the group to add symbols', 'Lock');
    const at = f.from(trail[0]),
      rand = seedRand(
        Math.round(1000 * trail[0][0] + trail[0][1]) +
          (existing ? currentDrawing(existing)!.strokes.length : sc.layers.length)
      );
    const saved = scene().desk?.symbols?.find((a) => a.name === opt.symbol),
      count = saved?.paths.reduce((s, p) => s + p.knots.length, 0) || 80;
    const cap = Math.min(
      600,
      Math.max(1, Math.floor(45000 / count)),
      2000 - (existing ? currentDrawing(existing)!.strokes.length : 0)
    );
    if (cap <= 0) return draft ? undefined : say('Symbol set full. Start a new set.', 'Info');
    const list: Stroke[] = [];
    const name = saved || silhouettes.some((n) => n === opt.symbol) ? opt.symbol : 'Heart';
    for (const [index, p] of points.entries()) {
      for (let j = 0; j < opt.density && list.length < cap; j++) {
        const pos = f.from(
          plus(p, rotate([list.length ? Math.sqrt(rand()) * radius : 0, 0], rand() * Math.PI * 2))
        );
        list.push(
          instance(
            {
              name,
              center: existing ? pos : minus(pos, at),
              size: clamp((opt.symbolSize * forces[index] * (0.8 + 0.4 * rand())) / f.k, 0.5, 10000),
              turn: (opt.angle * Math.PI) / 180,
              style: opt.sprayStyle,
              base: ui.ink,
            },
            ui.ink,
            ui.brushOpacity / 100
          )
        );
      }
      if (list.length >= cap) break;
    }
    if (draft)
      return (ctx: Ctx) => {
        const m = f.matrix;
        if (m) ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
        if (!existing) ctx.translate(...at);
        for (const ink of list) {
          ctx.save();
          ctx.globalAlpha = ink.alpha ?? 1;
          paintArt(ctx, ink);
          ctx.restore();
        }
      };
    mutate(() => {
      const l = existing || newArt('vector', 'Symbols', at, 'SprayCan');
      (existing ? currentDrawing(l)! : l.drawings![1]).strokes.push(...list);
    });
    followArt();
    return;
  }
  if (draft) return;
  const work = editablePaths().filter((t) => t.art.symbol);
  const changed = new Map<Stroke, Stroke | null>();
  for (const item of work) {
    const orig = item.art.symbol!,
      o = { ...orig };
    let alpha = item.ink.alpha ?? 1,
      ink = item.art.fill || item.ink.color,
      hit = false;
    for (const [i, p] of points.entries()) {
      const d = dist(item.to(o.center), p);
      const reach = t === 'styleSymbols' ? radius * forces[i] : radius;
      if (d > reach) continue;
      hit = true;
      const amount = (1 - (0.7 * d) / radius) * pressure * forces[i] * (alt ? -1 : 1);
      switch (t) {
        case 'shiftSymbols':
          if (i) o.center = plus(o.center, scale(minus(item.from(p), item.from(points[i - 1])), amount));
          break;
        case 'scrunch':
          o.center = plus(o.center, scale(minus(item.from(p), o.center), 0.42 * amount));
          break;
        case 'sizeSymbols':
          o.size = clamp(o.size * (1 + 0.35 * amount), 0.5, 10000);
          break;
        case 'spinSymbols':
          o.turn += amount * 0.85;
          break;
        case 'stain':
          ink = tint(ink, alt ? o.base : ui.ink, Math.abs(amount));
          break;
        case 'screenSymbols':
          alpha = clamp(alpha - 0.45 * amount, 0, 1);
          break;
        case 'styleSymbols':
          o.style = alt ? 'Flat' : opt.style;
          break;
      }
    }
    if (hit) {
      const local = item.paths.map((path) =>
        mapPath(path, (p) => scale(rotate(minus(p, orig.center), -orig.turn), 1 / orig.size))
      );
      changed.set(item.ink, t === 'spray' ? null : instance(o, ink, alpha, local));
    }
  }
  if (!changed.size) return say('Brush over a symbol set first', 'Info');
  mutate(
    () => {
      for (const l of new Set(work.map((k) => k.layer))) {
        const drawing = currentDrawing(l)!;
        drawing.strokes = drawing.strokes.flatMap((s) => (changed.has(s) ? changed.get(s) || [] : s));
      }
    },
    catalog[t].name + ' · ' + changed.size
  );
}
