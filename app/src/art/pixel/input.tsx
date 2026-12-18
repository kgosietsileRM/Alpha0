import { intent, refineMask } from './edges';
import { proof } from './proof';
import { reflections, mirrored } from '@/draw/symmetry';
import { scene } from '@/state/access';
import { shiftOn, altOn, targetSize } from '@/draw/contact';
import { makeCanvas } from '@/app/dom';
import { modal, say } from '@/app/overlays';
import { gesture } from '@/app/gesture';
import { field, numField } from '@/components/Fields';
import { paintOverlay } from '@/engine/compositor';
import type { Ctx } from '@/engine/types';
import { dist, minus, plus } from '@/ink/curves';
import type { At } from '@/ink/input';
import { zoom } from '@/ink/targets';
import type { Point, Layer } from '@/model/types';
import { editor, readUI } from '@/state/editor';
import { type ArtTool, masks, brushTools } from '../catalog';
import { setting } from '../memory';
import { convex, corners, inside, rect } from '../geometry';
import { trace } from '../gestures';
import { paintType } from '../letters';
import type { Operation } from './filters';
import {
  contrast,
  index,
  combineMasks,
  magnetic,
  region,
  subject,
  stamps,
  type Mask,
  type Plane,
} from './regions';
import { nativeRegion } from './nativeRegion';
import { nativeSubject } from './nativeSubject';
import { SelectionJobs } from './selectionJobs';
import {
  activeRegion,
  invalidatePixelEdits,
  pixelEditPending,
  keyFor,
  pixelLayer,
  capture,
  editPixels,
  surface,
  session,
  setSelection,
  update,
  type Surface,
} from './surface';

function raster(s: Surface, paint: (c: Ctx) => void) {
  const c = makeCanvas(s.w, s.h).getContext('2d')!;
  paint(c);
  const d = c.getImageData(0, 0, s.w, s.h).data;
  const mask = new Uint8Array(s.w * s.h);
  for (let i = 0; i < mask.length; i++) mask[i] = d[4 * i + 3];
  return mask;
}
const selections = new SelectionJobs<Mask>();
const invalidateSelection = () => selections.invalidate();

function scheduleMask(
  s: Surface,
  job: Promise<Mask | undefined> | undefined,
  fallback: () => Mask,
  mode: Parameters<typeof combineMasks>[2]
) {
  const revision = editor().revision,
    shot = scene(),
    area = session().area;
  const { tool, artMode, drawAs, frame, art } = readUI();
  const apply = (mask: Mask) => {
    if (!setSelection(s, combineMasks(activeRegion()?.mask, mask, mode))) say('Selection is empty', 'Info');
  };
  if (!job) return apply(fallback());
  selections.run(
    job,
    () => {
      const current = readUI();
      return (
        !editor().pending &&
        editor().revision === revision &&
        scene() === shot &&
        keyFor(pixelLayer()) === s.key &&
        session().area === area &&
        current.tool === tool &&
        current.artMode === artMode &&
        current.drawAs === drawAs &&
        current.frame === frame &&
        current.art === art
      );
    },
    fallback,
    apply
  );
}
function selectByColor(
  s: Surface,
  image: Plane,
  seeds: Point[],
  tolerance: number,
  connected: boolean,
  adaptive: boolean,
  mode: Parameters<typeof combineMasks>[2]
) {
  return scheduleMask(
    s,
    nativeRegion(image, seeds, tolerance, connected, adaptive),
    () => region(image, seeds, tolerance, connected, adaptive),
    mode
  );
}
function pickRegion(s: Surface, t: ArtTool, pts: Point[], mode: Parameters<typeof combineMasks>[2]) {
  const { art: opt, pen } = readUI(),
    w = s.w,
    h = s.h,
    a = pts[0],
    b = pts.at(-1)!;
  let fresh: Mask;
  if (t === 'wand') return selectByColor(s, capture(s), [a], opt.tolerance, opt.contiguous, false, mode);
  else if (t === 'quick') {
    const image = capture(s),
      seeds: Point[] = [];
    stamps(pts, Math.max(1, pen / 5), (p) => {
      seeds.push(p);
      for (let j = 0; j < 8; j++) {
        const q = plus(p, [
          Math.cos((j * Math.PI) / 4) * pen * 0.36,
          Math.sin((j * Math.PI) / 4) * pen * 0.36,
        ]);
        if (contrast(image.data, 4 * index(image, p), 4 * index(image, q)) <= opt.tolerance + 10)
          seeds.push(q);
      }
    });
    return selectByColor(s, image, seeds, opt.tolerance, true, true, mode);
  } else if (t === 'objectSelect') {
    const image = capture(s);
    return scheduleMask(
      s,
      nativeSubject(image, a, b, opt.tolerance),
      () => subject(image, a, b, opt.tolerance),
      mode
    );
  } else {
    if (t === 'magnet') pts = magnetic(capture(s), pts, Math.round(opt.magnetRadius));
    fresh = raster(s, (c) => {
      if (t === 'colSelect') return c.fillRect(Math.floor(a[0]), 0, 1, h);
      if (t === 'rowSelect') return c.fillRect(0, Math.floor(a[1]), w, 1);
      if (t === 'rectSelect')
        return c.fillRect(...(rect(a, b).map(Math.round) as [number, number, number, number]));
      c.beginPath();
      if (t === 'ovalSelect') {
        const [x, y, u, v] = rect(a, b);
        c.ellipse(x + u / 2, y + v / 2, u / 2, v / 2, 0, 0, Math.PI * 2);
      } else for (const p of pts) c.lineTo(...p);
      c.closePath();
      c.fill('evenodd');
    });
  }
  if (!setSelection(s, combineMasks(activeRegion()?.mask, fresh, mode))) say('Selection is empty', 'Info');
}
const options = (t: Operation['tool'], pts: Point[], alt = false): Operation => {
  const ui = readUI(),
    source = session().source;
  return {
    tool: t,
    points: pts,
    ink: ui.ink,
    opacity: ui.brushOpacity / 100,
    size: ui.pen,
    opt: ui.art,
    mask: activeRegion()?.mask,
    alt,
    source: source?.p,
    pattern: session().pattern,
  };
};
export function pixelAction(v: string) {
  invalidateSelection();
  invalidatePixelEdits();
  if (v === 'deselect' || v === 'cancel') {
    update(v === 'cancel' ? { quad: undefined, polygon: undefined } : { area: undefined });
    paintOverlay();
    return;
  }
  if (v === 'source') return setting({ source: !readUI().art.source });
  if (v === 'preset') {
    update({ pattern: undefined });
    return;
  }
  const s = surface();
  if (!s) return;
  const current = activeRegion(),
    { polygon, quad, before } = session();
  switch (v) {
    case 'feather':
    case 'contract':
    case 'expand': {
      if (!current) break;
      const result = refineMask(current.mask, s.w, readUI().art.refine, v);
      if (!result.some(Boolean)) return say('The selection would disappear. Try a smaller radius.', 'Info');
      setSelection(s, result);
      break;
    }
    case 'finish':
      if (polygon?.key === s.key && polygon.pts.length >= 3) {
        update({ polygon: undefined });
        pickRegion(s, 'polyLasso', polygon.pts, polygon.mode);
      } else say('Place at least three points', 'Info');
      break;
    case 'apply':
      if (quad?.key === s.key) {
        if (!convex(quad.pts)) return say('Keep all four corners in order', 'Info');
        editPixels(s, options('cropPlane', quad.pts));
      }
      break;
    case 'inverse':
      if (current)
        setSelection(
          s,
          current.mask.map((v) => 255 - v)
        );
      break;
    case 'clear':
      if (current) editPixels(s, options('clear', [[0, 0]]));
      break;
    case 'all':
      setSelection(s, new Uint8Array(s.w * s.h).fill(255));
      break;
    case 'snapshot':
      update({ picture: { key: s.key, origin: s.origin, img: capture(s) }, saved: true });
      say('History snapshot saved');
      break;
    case 'previous':
      if (before?.key === s.key) {
        update({ picture: before, saved: true });
        say('Previous pixel state selected');
      } else say('No previous pixel state', 'Info');
      break;
    case 'define': {
      if (!current) return say('Select the pattern area first', 'Info');
      const { x, y, w, h } = current.box;
      if (w * h > 4000000) return say('Use a smaller selection', 'Info');
      const img = capture(s),
        d = new Uint8ClampedArray(w * h * 4);
      for (let j = 0; j < h; j++) {
        const p = ((y + j) * s.w + x) * 4;
        d.set(img.data.subarray(p, p + w * 4), j * w * 4);
        for (let u = 0; u < w; u++) d[4 * (j * w + u) + 3] *= current.mask[p / 4 + u] / 255;
      }
      update({ pattern: { width: w, height: h, data: d } });
      say('Pattern sampled · ' + w + ' × ' + h);
      break;
    }
  }
}
export function pixelKey(k: string) {
  if (k === 'Escape' && pixelEditPending()) {
    invalidatePixelEdits();
    return true;
  }
  if (k === 'Escape' && selections.pending) {
    invalidateSelection();
    return true;
  }
  const { quad, polygon } = session();
  if (polygon && (k === 'Backspace' || k === 'Delete') && document.activeElement?.id === 'stage') {
    update({ polygon: polygon.pts.length > 1 ? { ...polygon, pts: polygon.pts.slice(0, -1) } : undefined });
    paintOverlay();
    return true;
  }
  if (k === 'Escape' && (quad || polygon)) {
    pixelAction('cancel');
    return true;
  }
  if (k === 'Enter' && (quad || polygon)) {
    pixelAction(quad ? 'apply' : 'finish');
    return true;
  }
  if (activeRegion() && readUI().artMode === 'pixel') {
    if (k === 'Escape') {
      pixelAction('deselect');
      return true;
    }
    if ((k === 'Delete' || k === 'Backspace') && document.activeElement?.id === 'stage') {
      pixelAction('clear');
      return true;
    }
  }
  return false;
}
export function pixelDown(t: ArtTool, e: PointerEvent, at: At) {
  invalidateSelection();
  invalidatePixelEdits();
  const s = surface();
  if (!s) return;
  const { source, polygon, quad } = session(),
    current = activeRegion(),
    ui = readUI(),
    opt = ui.art,
    p = s.from(at(e));
  const mode = intent(opt.maskMode, shiftOn(e), altOn(e), t === 'quick');
  if (t === 'textMask' || t === 'verticalMask') {
    modal(
      'Type mask',
      <>
        {field('Text', 'text', 'Kinetic', 'text', { focus: true, required: true })}
        {numField('Type size', 'size', opt.fontSize, 1, 2000)}
      </>,
      {
        icon: 'Type',
        ok: 'Select type',
        submit: (v) => {
          const mask = raster(s, (c) => {
            c.translate(...p);
            paintType(c, { text: v.text, layout: { vertical: t === 'verticalMask' } } as Layer, +v.size, 0);
          });
          setSelection(s, combineMasks(current?.mask, mask, mode));
        },
      }
    );
    return;
  }
  if (t === 'polyLasso') {
    const draft = polygon?.key === s.key ? polygon : undefined;
    const pts = draft?.pts || [],
      intent = draft?.mode || mode;
    if (pts.length >= 3 && dist(s.to(pts[0]), at(e)) * zoom() < targetSize(9)) {
      update({ polygon: undefined });
      pickRegion(s, t, pts, mode === 'replace' ? intent : mode);
      return;
    }
    update({ polygon: { key: s.key, origin: s.origin, pts: [...pts, p], mode: intent } });
    paintOverlay();
    return;
  }
  if (t === 'cropPlane' && quad?.key === s.key) {
    const hit = quad.pts.findIndex((q) => dist(s.to(q), at(e)) * zoom() <= targetSize(13));
    if (hit >= 0) {
      gesture(
        e,
        (_x, _y, ev) => {
          const points = quad.pts.slice();
          points[hit] = s.from(at(ev));
          update({ quad: { ...quad, pts: points } });
          paintOverlay();
        },
        () => {},
        'move',
        1,
        () => {
          update({ quad });
          paintOverlay();
        }
      );
      return;
    }
  }
  if (t === 'clone' || t === 'healing') {
    if (altOn(e) || opt.source || source?.key !== s.key) {
      update({ source: { key: s.key, origin: s.origin, p } });
      setting({ source: false });
      paintOverlay();
      say('Source set. Now brush at the destination.');
      return;
    }
  }
  if (t === 'aware' && !current) return say('Select the pixels to move first', 'Info');
  if (['colSelect', 'rowSelect', 'wand'].includes(t)) return pickRegion(s, t, [p], mode);
  if (t === 'magicErase' || (t === 'bucket' && opt.fill !== 'Gradient'))
    return editPixels(s, options(t, [p]));
  const isDrag = !!current && ['select', 'aware', 'patch'].includes(t);
  const kind =
    t === 'ovalSelect'
      ? 'oval'
      : ['rectSelect', 'objectSelect', 'crop', 'cropPlane'].includes(t)
        ? 'box'
        : t === 'lasso' || t === 'magnet'
          ? 'loop'
          : isDrag || t === 'gradient' || t === 'bucket' || t === 'patch'
            ? 'line'
            : brushTools.includes(t)
              ? 'stamp'
              : 'path';
  const test = proof(s);
  const brush = (pts: Point[], ev: PointerEvent, widths: number[]) => {
    const copies =
      mirrored(t) && opt.mirror !== 'Off'
        ? reflections(pts, opt.mirror, scene().w, scene().h)
            .slice(1)
            .map((track) => track.map(s.from))
        : undefined;
    const o = options(t, pts.map(s.from), altOn(e) || altOn(ev));
    if (source?.key !== s.key) o.source = undefined;
    return { ...o, widths, copies };
  };
  trace(
    e,
    at,
    kind,
    (pts, ev, moved, widths) => {
      const path = pts.map(s.from),
        end = path.at(-1)!;
      if (masks.includes(t) || t === 'lasso') return pickRegion(s, t, path, mode);
      if (t === 'cropPlane') {
        if (!moved || dist(path[0], end) < 4)
          return say('Drag a box around the surface to straighten', 'Info');
        update({ quad: { key: s.key, origin: s.origin, pts: corners(rect(path[0], end)) } });
        paintOverlay();
        say('Drag the corners, then Apply or press Enter');
        return;
      }
      if (t === 'select' && !moved) return;
      if (t === 'crop' && (!moved || Math.abs(end[0] - path[0][0]) < 1 || Math.abs(end[1] - path[0][1]) < 1))
        return say('Drag a box around the image to keep', 'Info');
      if (t === 'patch' && !moved && opt.patch !== 'Pattern')
        return say('Drag from the repair area to clean texture', 'Info');
      editPixels(s, brush(pts, ev, widths));
    },
    (pts, ev, widths) => {
      const end = pts.at(-1)!;
      if (isDrag && current) {
        const { x, y, w, h } = current.box,
          delta = minus(end, pts[0]);
        return {
          kind: 'loop',
          pts: corners([x, y, w, h]).map((q) => plus(s.to(q), delta)),
          label: t === 'patch' ? 'Texture source' : 'Move selection',
        };
      }
      if (
        t === 'rectSelect' ||
        t === 'ovalSelect' ||
        t === 'objectSelect' ||
        t === 'crop' ||
        t === 'cropPlane'
      ) {
        const [x, y, w, h] = rect(s.from(pts[0]), s.from(end));
        const transform = (ctx: Ctx) => {
          const m = s.frame.matrix;
          if (m) ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
          ctx.translate(...s.origin);
        };
        const label = opt.feedback ? `${Math.round(w)} × ${Math.round(h)} px` : '';
        if (t === 'crop' || t === 'cropPlane')
          return {
            label,
            paint: (ctx: Ctx) => {
              ctx.fillStyle = '#090c15aa';
              ctx.beginPath();
              ctx.rect(0, 0, scene().w, scene().h);
              transform(ctx);
              ctx.rect(x, y, w, h);
              ctx.fill('evenodd');
              ctx.strokeStyle = '#ffffff99';
              ctx.lineWidth = 1 / (zoom() * s.frame.k);
              ctx.beginPath();
              for (let j = 1; j <= 2; j++) {
                ctx.moveTo(x + (w * j) / 3, y);
                ctx.lineTo(x + (w * j) / 3, y + h);
                ctx.moveTo(x, y + (h * j) / 3);
                ctx.lineTo(x + w, y + (h * j) / 3);
              }
              ctx.stroke();
            },
          };
        return {
          label,
          paint: (ctx: Ctx) => {
            transform(ctx);
            ctx.fillStyle = mode === 'remove' ? '#ff774329' : '#63dbcf22';
            ctx.beginPath();
            if (t === 'ovalSelect') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
            else ctx.rect(x, y, w, h);
            ctx.fill();
          },
        };
      }
      return {
        paint:
          kind === 'stamp' || t === 'gradient' || t === 'bucket' ? test(brush(pts, ev, widths)) : undefined,
        radius: (ui.pen * s.frame.k) / 2,
        color: ['pxBrush', 'pxPencil'].includes(t) ? ui.ink : undefined,
      };
    },
    s
  );
}
export function moveSelected(p: Point) {
  const a = activeRegion();
  if (!a || readUI().artMode !== 'pixel') return false;
  const s = surface();
  if (!s) return false;
  const { x, y, w, h } = a.box;
  const q = s.from(p);
  return inside([x, y, w, h], q) && !!a.mask[Math.floor(q[1]) * a.w + Math.floor(q[0])];
}
