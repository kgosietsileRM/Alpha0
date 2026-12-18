import { makeCanvas } from '@/app/dom';
import { closeDialog, modal, say } from '@/app/overlays';
import { help } from '@/components/Fields';
import { boxFor, paintObject, paintOverlay, live } from '@/engine/compositor';
import { drawingOwner, lockedArt } from '@/flat/context';
import { makeDrawGroup, paintLayer, paintTarget } from '@/flat/draw';
import { axes, drawingFrame, visibleDrawing, type Frame } from '@/ink/targets';
import { plus, minus } from '@/ink/curves';
import { copy, uid } from '@/model/math';
import { newDrawing, putCel } from '@/model/tracks';
import type { Layer, Point } from '@/model/types';
import { cur, scene } from '@/state/access';
import { editor, readUI, selectLayer, patchUI, workingProject } from '@/state/editor';
import { mutate } from '@/state/history';
import { scrollToLayer } from '@/timeline/viewport';
import { create } from 'zustand';
import { extent, corners } from '../geometry';
import { maskBox, type Mask, type Plane } from './regions';
import { maxPixels, tileOf } from './tile';
import { applyEffect, type Operation } from './filters';
import { nativeFill } from './nativeFill';
import { nativeCrop } from './nativeCrop';
import { nativeMove } from './nativeMove';
import { nativeProject } from './nativeProject';
import { nativeGradient } from './nativeGradient';
import { SelectionJobs } from './selectionJobs';

export interface Surface {
  key: string;
  origin: Point;
  frame: Frame;
  layer?: Layer;
  w: number;
  h: number;
  to: (p: Point) => Point;
  from: (p: Point) => Point;
}
export interface Region {
  key: string;
  origin: Point;
  w: number;
  h: number;
  mask: Mask;
  border: Path2D;
  box: NonNullable<ReturnType<typeof maskBox>>;
}
interface Session {
  area?: Region;
  quad?: { key: string; pts: Point[]; origin: Point };
  polygon?: { key: string; pts: Point[]; origin: Point; mode: import('./edges').Combine };
  source?: { key: string; p: Point; origin: Point };
  pattern?: Plane;
  picture?: { key: string; img: Plane; origin: Point };
  saved?: boolean;
  before?: { key: string; img: Plane; origin: Point };
}
export const usePixel = create<Session>(() => ({}));
export const session = usePixel.getState,
  update = usePixel.setState;
export function clearSession() {
  update({}, true);
}
const eligible = (l: Layer) => ['vector', 'drawing', 'text', 'shape', 'image', 'solid'].includes(l.type);
export function pixelLayer() {
  const l = cur();
  if (l && eligible(l)) return l;
  if (l?.drawGroup) return paintTarget(scene(), l);
}
export const keyFor = (l?: Layer) =>
  [
    workingProject().uid,
    readUI().scene,
    l?.id || cur()?.id || '',
    l?.cels ? visibleDrawing(l, readUI().frame, scene()) : readUI().frame,
  ].join('/');
export const activeRegion = () => (session().area?.key === keyFor(pixelLayer()) ? session().area : undefined);
export function surface(): Surface | undefined {
  const sc = scene(),
    layer = pixelLayer(),
    active = layer || cur(),
    f = readUI().frame;
  if (active && lockedArt(sc, active))
    return void say('Unlock this layer or its parent to edit pixels', 'Lock');
  if (layer?.space || layer?.plane)
    return void say('Use a flat 2D layer for pixel editing. Release perspective first.', 'Info');
  if (layer && !live(layer, f, sc)) return void say('Select a visible layer at the current frame', 'Info');
  const frame = layer ? axes(layer, sc) : drawingFrame();
  if (!frame) return void say('Increase the layer scale to edit pixels', 'Info');
  const key = keyFor(layer),
    region = activeRegion();
  // Keep scene pixels addressable even when an exposure contains only a dot.
  const stage = corners([0, 0, sc.w, sc.h]).map(frame.from);
  if (layer) stage.push(...corners(boxFor(layer, f, sc)));
  const [x, y, w, h] = extent(stage);
  let origin: Point = [Math.floor(x + 0.00001), Math.floor(y + 0.00001)],
    width = Math.ceil(x + w - origin[0] - 0.00001),
    height = Math.ceil(y + h - origin[1] - 0.00001);
  if (region) {
    origin = region.origin;
    width = region.w;
    height = region.h;
  }
  if (!(width > 0 && height > 0 && width <= 16384 && height <= 16384 && width * height <= maxPixels))
    return void say('Paint plane too large. Use a smaller image or increase the layer scale.', 'Info');
  return {
    key,
    layer,
    origin,
    w: width,
    h: height,
    frame,
    from: (p) => minus(frame.from(p), origin),
    to: (p) => frame.to(plus(p, origin)),
  };
}
export function capture(s: Surface) {
  const c = makeCanvas(s.w, s.h).getContext('2d', { willReadFrequently: true })!;
  if (s.layer) {
    c.translate(-s.origin[0], -s.origin[1]);
    paintObject(c, s.layer, readUI().frame, scene(), { output: true }, true);
  }
  return c.getImageData(0, 0, s.w, s.h);
}
/** Bound the number of contour segments in high-frequency texture selections. */
export function setSelection(s: Surface, mask?: Mask, key = s.key) {
  const box = mask && maskBox(mask, s.w);
  if (!mask || !box) {
    update({ area: undefined });
    paintOverlay();
    return false;
  }
  let threshold = 128;
  if (!mask.some((n) => n >= threshold)) threshold = 1;
  const border = new Path2D(),
    w = s.w;
  let n = 0;
  for (let y = box.y; y < box.y + box.h && n < 100000; y++)
    for (let x = box.x; x < box.x + box.w; x++) {
      const i = y * w + x;
      if (mask[i] < threshold) continue;
      const mark = (x: number, y: number, a: number, b: number) => {
        border.moveTo(x, y);
        border.lineTo(a, b);
        n++;
      };
      if (!x || (mask[i - 1] ?? 0) < threshold) mark(x, y, x, y + 1);
      if (x === w - 1 || (mask[i + 1] ?? 0) < threshold) mark(x + 1, y, x + 1, y + 1);
      if ((mask[i - w] ?? 0) < threshold) mark(x, y, x + 1, y);
      if ((mask[i + w] ?? 0) < threshold) mark(x, y + 1, x + 1, y + 1);
    }
  if (n >= 100000) border.rect(box.x, box.y, box.w, box.h);
  update({ area: { key, w, h: s.h, origin: s.origin, mask, box, border } });
  paintOverlay();
  return true;
}
function convert(l: Layer, duplicate: boolean) {
  const sc = scene();
  let target = l;
  if (duplicate) {
    target = copy(l);
    target.id = uid();
    target.name = l.name + ' · Pixels';
    l.hidden = true;
    sc.layers.splice(sc.layers.indexOf(l), 0, target);
  }
  // Retain the original variant source for other exposures of a built-in cel layer.
  if (target.src && target.drawings)
    for (const item of Object.values(target.drawings)) if (item.variant && !item.src) item.src = target.src;
  target.type = 'drawing';
  target.src = '';
  target.icon = 'Brush';
  target.pixelPlane = true;
  delete target.inkPath;
  delete target.photo;
  delete target.layout;
  delete target.cut;
  delete target.shape;
  delete target.points;
  delete target.text;
  delete target.morphTo;
  delete target.fill;
  delete target.noFill;
  delete target.strokeColor;
  if (!target.cels) {
    target.cels = [{ f: target.in, d: 1 }];
    target.drawings = { 1: { strokes: [] } };
  }
  return target;
}
export function needsConversion(l?: Layer) {
  return !!l && eligible(l) && l.type !== 'drawing';
}
const pixelEdits = new SelectionJobs<{ data?: Uint8ClampedArray; mask?: Mask }>();
export const invalidatePixelEdits = () => pixelEdits.invalidate();
export const pixelEditPending = () => pixelEdits.pending;
export function editPixels(s: Surface, o: Operation) {
  invalidatePixelEdits();
  const frame = readUI().frame,
    sc = scene(),
    layer = s.layer;
  const run = (duplicate = false) => {
    if (sc !== scene() || frame !== readUI().frame || keyFor(pixelLayer()) !== s.key) return;
    const src = capture(s),
      before = { img: { width: s.w, height: s.h, data: src.data.slice() }, key: s.key, origin: s.origin };
    const { picture } = session();
    const snapshot =
      picture?.key === s.key && (session().saved || o.tool === 'history' || o.tool === 'artHistory')
        ? picture
        : before;
    if (o.tool === 'history' || o.tool === 'artHistory') {
      if (picture?.key !== s.key)
        return void say('Save a snapshot, make an edit, then brush to restore it.', 'History');
      if (
        snapshot.img.width !== s.w ||
        snapshot.img.height !== s.h ||
        snapshot.origin.join() !== s.origin.join()
      )
        return void say('The paint surface changed. Save another snapshot.', 'History');
      o.old = snapshot.img;
    }
    const sourcePoint = session().source;
    if (o.source && sourcePoint?.key === s.key)
      o.source = minus(plus(o.source, sourcePoint.origin), s.origin);
    const complete = (mask: Mask | undefined) => {
      if (!needsConversion(layer) && src.data.every((v, i) => v === before.img.data[i])) {
        if (o.tool === 'select') setSelection(s, mask);
        else if (o.tool === 'cropPlane') {
          update({ quad: undefined });
          paintOverlay();
        } else say('No pixels changed here. Check the selection or the source.', 'Info');
        return;
      }
      const tile = tileOf(src.data, s.w, s.h, ...s.origin);
      mutate(() => {
        const active = cur();
        const target = layer
          ? needsConversion(layer)
            ? convert(layer, duplicate)
            : layer
          : paintLayer(
              sc,
              drawingOwner(sc, active) || makeDrawGroup(sc, 'pixel', frame, active),
              frame,
              active
            );
        target.pixelPlane = true;
        const n = visibleDrawing(target, frame, sc) || putCel(target, frame, newDrawing(target)).d;
        target.drawings![n] = { strokes: [], pixels: tile };
        const g = drawingOwner(sc, target);
        if (g?.drawGroup) {
          g.drawGroup.mode = 'pixel';
          g.drawGroup.paint = target.id;
          g.open = true;
        }
        if (cur() !== target) selectLayer(target.id);
        patchUI({ artMode: 'pixel', drawAs: 'pixel', section: 'drawing' });
      });
      const key = keyFor(cur()),
        source = session().source;
      update({
        picture: { ...snapshot, key },
        before: { ...before, key },
        saved: picture?.key === s.key && session().saved,
        source: source?.key === s.key ? { ...source, key } : undefined,
        quad: undefined,
      });
      setSelection(s, mask, key);
      if (cur() !== layer) scrollToLayer(cur()!.id);
    };
    const portable = () => {
      try {
        complete(applyEffect(src, o));
      } catch (error) {
        if (error instanceof RangeError) return void say(error.message, 'Info');
        throw error;
      }
    };
    const pixelJob =
      nativeFill(src, o) ?? nativeCrop(src, o) ?? nativeProject(src, o) ?? nativeGradient(src, o);
    const moveJob = pixelJob ? undefined : nativeMove(src, o);
    const job = pixelJob ? pixelJob.then((data) => (data ? { data } : undefined)) : moveJob;
    if (!job) return portable();
    const revision = editor().revision,
      area = session().area;
    const { tool, artMode, art, drawAs } = readUI();
    pixelEdits.run(
      job,
      () => {
        const ui = readUI();
        return (
          !editor().pending &&
          editor().revision === revision &&
          scene() === sc &&
          ui.frame === frame &&
          keyFor(pixelLayer()) === s.key &&
          session().area === area &&
          ui.tool === tool &&
          ui.artMode === artMode &&
          ui.drawAs === drawAs &&
          ui.art === art
        );
      },
      () => ({}),
      (result) => {
        if (!result.data) return portable();
        src.data.set(result.data);
        const a = o.points[0],
          b = o.points.at(-1)!;
        const cropped =
          o.tool === 'cropPlane' ||
          (o.tool === 'crop' && Math.abs(a[0] - b[0]) >= 1 && Math.abs(a[1] - b[1]) >= 1);
        complete(cropped ? undefined : (result.mask ?? o.mask));
      }
    );
  };
  if (!needsConversion(layer)) return run();
  modal(
    'Convert to pixels?',
    <>
      {help(
        `“${layer!.name}” is ${layer!.photo ? 'an image frame' : layer!.type === 'image' ? 'an image' : layer!.type + ' artwork'}. This edit needs pixels. Keep the original as a hidden, editable layer or convert the selected layer in place.`
      )}
      {help(
        'Only the current drawing is painted. Transform animation, effects and masks are kept. Both choices can be undone.'
      )}
      <button
        type="button"
        style={{ fontSize: 12, color: 'var(--hot)', padding: '10px 0' }}
        data-pixel-convert=""
        onClick={() => {
          closeDialog();
          run(false);
        }}
      >
        Convert in place
      </button>
    </>,
    { ok: 'Make a pixel copy', width: 390, icon: 'Layers', submit: () => run(true) }
  );
}
