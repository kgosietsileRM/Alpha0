import { shiftOn, altOn, targetSize } from '@/draw/contact';
import { say } from '@/app/overlays';
import type { Tool } from '@/model/types';
import { readUI, patchUI } from '@/state/editor';
import { anchorGesture, type At } from '@/ink/input';
import { pick, zoom } from '@/ink/targets';
import { isArt, areas, symbols, typeTools, graphs, pixelOnly, liquids } from './catalog';
import { trace } from './gestures';
import { activeRegion, pixelLayer } from './pixel/surface';
import { moveSelected, pixelDown, pixelAction } from './pixel/input';
import { areaDown, markDown, sampleColor } from './boards';
import { objectDown, touch } from './objects';
import { spray } from './symbols';
import { colorPath, applyInk, buildShapes, gradientDown, livePaint, meshDown } from './coloring';
import { findPath, choose, currentDrawing } from './layers';
import { cut, pair, scissors } from './cuts';
import { liquid, liquidGuide, reshape, transform, widthDown } from './transform';
import { perspective } from './perspective';
import { groupDrag, navigation, ruler, selectMore } from './utility';
import { mutate } from '@/state/history';

/** Return false only for an existing canvas gesture (pan, ordinary layer
 * selection, basic journal paint, or the original Bézier tools). */
export function artDown(t: Tool, e: PointerEvent, at: At) {
  const ui = readUI(),
    pixel = ui.artMode === 'pixel',
    p = at(e),
    sel = activeRegion();
  if (t === 'select') {
    if (moveSelected(p)) {
      pixelDown(t, e, at);
      return true;
    }
    if (pixel && sel) pixelAction('deselect');
    return groupDrag(e, at);
  }
  if ((t === 'brush' || t === 'paintbrush') && (ui.drawAs ?? ui.artMode) === 'pixel' && sel) {
    pixelDown('pxBrush', e, at);
    return true;
  }
  if (!isArt(t) || t === 'hand') return false;
  if (
    t === 'eraser' &&
    ui.art.hard === 72 &&
    ui.art.nib === 'Round' &&
    ui.art.dabGap === 16 &&
    !sel &&
    !currentDrawing(pixelLayer())?.pixels &&
    !!pixelLayer()?.pixelPlane &&
    !pixelLayer()?.plane
  )
    return false;
  if (pixelOnly.includes(t) || t === 'eraser' || (pixel && ['gradient', 'wand', 'lasso'].includes(t)))
    pixelDown(t, e, at);
  else if (t === 'direct') {
    const hit = pick(p, 'anchor', targetSize(ui.art.pickRange) / zoom());
    if (hit) anchorGesture(e, at, 'anchor', hit, true);
    else {
      const path = findPath(p, undefined, ui.art.pickRange);
      if (path) choose(path.layer, shiftOn(e));
      else say('Pick a path, handle or anchor', 'Info');
    }
  } else if (t === 'pathSelect' || t === 'reshape') reshape(e, at, t === 'pathSelect');
  else if (t === 'wand' || t === 'lasso' || t === 'groupPick') selectMore(t, e, at);
  else if (t === 'zoomTool' || t === 'viewRotate') navigation(e, at, t === 'viewRotate');
  else if (t === 'directColor') {
    const ink = sampleColor(p);
    patchUI({ ink });
    if (shiftOn(e)) applyInk(ink);
    say(ink.toUpperCase() + (shiftOn(e) ? ' · Applied' : ''), 'Pipette');
  } else if (t === 'sample' || t === 'count' || t === 'note') markDown(t, e, at);
  else if (t === 'measure' || t === 'dimension') ruler(e, at, t === 'dimension');
  else if (areas.includes(t)) areaDown(t, e, at);
  else if (t === 'perspGrid' || t === 'perspSelect') perspective(e, at, t === 'perspGrid');
  else if (t === 'touchText') touch(e, at);
  else if (graphs.includes(t) || t === 'custom' || t === 'frame' || typeTools.includes(t))
    objectDown(t, e, at);
  else if (t === 'scissors') scissors(p);
  else if (t === 'blendArt' || t === 'along') pair(p, t === 'along');
  else if (t === 'gradient') gradientDown(e, at);
  else if (t === 'mesh') meshDown(e, at);
  else if (t === 'livePick' || t === 'liveFill') {
    if (t === 'livePick' && altOn(e)) {
      const obj = findPath(p);
      if (obj) mutate(() => colorPath(obj, ui.ink));
    } else livePaint(p, t === 'livePick', shiftOn(e));
  } else if (t === 'width') widthDown(e, at);
  else if (
    t === 'builder' ||
    t === 'knife' ||
    t === 'subtract' ||
    liquids.includes(t) ||
    symbols.includes(t)
  ) {
    trace(
      e,
      at,
      'path',
      (pts, ev, _, widths) => {
        try {
          const alt = altOn(e) || altOn(ev);
          if (t === 'builder') buildShapes(pts, alt);
          else if (t === 'knife' || t === 'subtract') cut(pts, t === 'subtract');
          else if (symbols.includes(t)) spray(t, pts, alt, widths);
          else liquid(t, pts, alt, widths);
        } catch (err) {
          say(err instanceof Error ? err.message : 'Try a shorter stroke', 'Info');
        }
      },
      (pts, ev, widths) => {
        const alt = altOn(e) || altOn(ev);
        if (t === 'subtract') return { kind: 'stamp', radius: ui.pen / 2 };
        try {
          if (t === 'spray' && !alt)
            return {
              kind: 'stamp',
              radius: ui.art.radius,
              paint: spray(t, pts, alt, widths, true) || undefined,
            };
          if (liquids.includes(t)) return { paint: liquidGuide(t, pts, alt, widths) };
        } catch {
          /* Defer precision errors to the real operation. */
        }
        return {};
      }
    );
  } else transform(t, e, at);
  return true;
}
