import { $, eventTarget } from '@/app/dom';
import { resetGesture } from '@/app/gesture';
import { paintOverlay, paintPreview, sceneSize } from '@/engine/compositor';
import { editor, patchUI, readUI, useEditor } from '@/state/editor';
import { clamp, rnd } from '@/model/math';
import type { Point } from '@/model/types';
import { dist } from '@/ink/curves';
import { isArt, brushTools, liquids, symbols } from '@/art/catalog';
import { isFigure, isInk } from '@/ink/tools';
import { clearCue } from './snap';
import { boxTools, contact, releaseKeys, useContact, snapPointer, canRule, shiftOn } from './contact';
import { widthFor } from './trail';

/** Zoom about the user's finger or pointer. Zoom and pan are screen-space
 * quantities, so this also works in an arbitrarily rotated view. */
export function anchoredZoom(
  start: { zoom: number; x: number; y: number; center: Point },
  center: Point,
  factor: number
) {
  // A typed, absolute pixel zoom can fall outside the gesture's usual
  // fit-relative limits. Zoom back smoothly from that scale, never jump.
  const canvasZoom = clamp(start.zoom * factor, Math.min(0.17, start.zoom), Math.max(15, start.zoom)),
    k = canvasZoom / start.zoom;
  const r = $('stage').getBoundingClientRect();
  const cx = r.left + r.width / 2,
    cy = r.top + r.height / 2;
  patchUI({
    canvasZoom,
    panX: center[0] - cx - (start.center[0] - cx - start.x) * k,
    panY: center[1] - cy - (start.center[1] - cy - start.y) * k,
  });
  sceneSize();
  paintPreview();
}
function pose(center: Point) {
  const u = readUI();
  return { zoom: u.canvasZoom, x: u.panX, y: u.panY, center };
}
export function scrollZoom(e: WheelEvent) {
  const p: Point = [e.clientX, e.clientY];
  const delta = clamp(e.deltaY * (e.deltaMode ? 22 : 1), -180, 180);
  if (delta) anchoredZoom(pose(p), p, Math.exp(-delta * (e.ctrlKey ? 0.009 : 0.00125)));
}
function readout(e: PointerEvent, a: Point, p: Point) {
  const u = readUI(),
    t = u.tool;
  if (!u.art.feedback || t === 'hand' || e.button === 1 || u.rigLayer) return '';
  const x = p[0] - a[0],
    y = p[1] - a[1],
    k = widthFor(e, u.art);
  if (canRule(t) && shiftOn(e))
    return `Straight  ·  ${rnd(Math.hypot(x, y), 1)} px  ·  ${rnd((Math.atan2(y, x) * 180) / Math.PI, 1)}°`;
  if (t === 'select') return `ΔX ${rnd(x, 1)}  ΔY ${rnd(y, 1)} px`;
  if (['pencil', 'paintbrush', 'brush', 'blob'].includes(t) || (isArt(t) && brushTools.includes(t))) {
    if (e.pointerType === 'pen' && e.pressure > 0)
      return `Pen ${Math.round(e.pressure * 100)}%  ·  X ${rnd(p[0], 1)}  Y ${rnd(p[1], 1)}`;
    if (['paintbrush', 'brush', 'blob', 'eraser', 'pxPencil', 'pxBrush'].includes(t))
      return `Ø ${rnd(u.pen * k, 1)} px  ·  ${u.brushOpacity}%`;
    if (t === 'pencil') return `Stroke ${rnd(u.options2.weight * k, 1)} px  ·  ${u.brushOpacity}%`;
    if (isArt(t) && brushTools.includes(t)) {
      if (liquids.includes(t) || symbols.includes(t) || t === 'puppet' || t === 'reshape')
        return `Radius ${u.art.radius} px${liquids.includes(t) ? '  ·  ' + u.art.flow + '%' : ''}   Δ ${rnd(dist(a, p), 1)} px`;
      return `Ø ${rnd(u.pen * k, 1)} px  ·  ${t === 'quick' ? 'Tolerance ' + u.art.tolerance : t === 'subtract' ? rnd(dist(a, p), 1) + ' px' : u.brushOpacity + '%'}`;
    }
  }
  if ((isInk(t) && isFigure(t)) || ['measure', 'dimension', 'gradient', 'bucket', ...boxTools].includes(t))
    return '';
  return `X ${rnd(p[0], 1)}   Y ${rnd(p[1], 1)}${dist(a, p) > 1 ? `   Δ ${rnd(Math.hypot(x, y), 1)} px` : ''}`;
}
/** The readout is editor chrome, never part of the output canvas. */
export function meter(text = '') {
  const el = document.getElementById('draw-meter');
  if (el) {
    el.hidden = !text;
    if (el.textContent !== text) el.textContent = text;
  }
}
// A tap-only action (fill, delete-anchor, pick a clone source, etc.) must
// not fire when the first finger of a pinch lands. Keep its actual down
// event until a single-finger stroke starts, or until a tap is released.
// Starting in capture lets the gesture receive the very same move/up in
// the bubble phase. No timers, manufactured events or missing first points.
let waiting: { id: number; start: Point; run: () => void } | undefined;
export function holdContact(e: PointerEvent, run: () => void) {
  if (e.pointerType !== 'touch') return run();
  waiting = { id: e.pointerId, start: [e.clientX, e.clientY], run };
}
function releaseContact(e: PointerEvent) {
  if (!waiting || waiting.id !== e.pointerId) return;
  if (e.type === 'pointermove' && dist(waiting.start, [e.clientX, e.clientY]) < 2) return;
  const { run } = waiting;
  waiting = undefined;
  if (e.type !== 'pointercancel') run();
}
export function watchCanvas(signal: AbortSignal, at: (e: PointerEvent) => Point) {
  const stage = $('stage'),
    touches = new Map<number, Point>();
  let pen: number | undefined,
    id: number | undefined,
    a: Point = [0, 0];
  let pinch: (ReturnType<typeof pose> & { span: number }) | undefined;
  const point = (e: PointerEvent): Point => [e.clientX, e.clientY];
  const pair = () => {
    const [p, q] = touches.values();
    const center: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    return { center, span: Math.max(4, dist(p, q)) };
  };
  const detach = useEditor.subscribe((now, prev) => {
    if (
      now.ui.art !== prev.ui.art ||
      now.ui.frame !== prev.ui.frame ||
      now.ui.sel !== prev.ui.sel ||
      now.ui.canvasZoom !== prev.ui.canvasZoom ||
      now.ui.uiMode !== prev.ui.uiMode ||
      now.ui.tool !== prev.ui.tool ||
      now.ui.scene !== prev.ui.scene
    )
      clearCue();
    if (
      now.ui.tool !== prev.ui.tool ||
      now.ui.artMode !== prev.ui.artMode ||
      now.ui.scene !== prev.ui.scene
    ) {
      waiting = undefined;
      releaseKeys();
      meter();
    }
  });
  signal.addEventListener('abort', detach, { once: true });
  const off = () => {
    waiting = undefined;
    touches.clear();
    id = pen = pinch = undefined;
    clearCue();
    meter();
    stage.querySelector('[data-brush-footprint] path')?.removeAttribute('d');
  };
  signal.addEventListener('abort', off, { once: true });
  const block = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const use = (e: PointerEvent) => {
    if (e.pointerType && contact().device !== e.pointerType) {
      useContact.setState({ device: e.pointerType });
      if (editor().ready) paintOverlay();
    }
  };
  const skip = (e: PointerEvent) => !!eventTarget(e).closest('#space-panel,.float-tools');
  stage.addEventListener(
    'pointerdown',
    (e) => {
      if (skip(e) || !editor().ready || e.button > 1) return;
      if (pen !== undefined && e.pointerId !== pen) return block(e);
      if (e.pointerType === 'pen') {
        if (touches.size) {
          resetGesture();
          off();
        }
        pen = e.pointerId;
      }
      if (e.pointerType === 'touch') {
        touches.set(e.pointerId, point(e));
        if (touches.size >= 2 || pinch) {
          if (touches.size === 2) {
            waiting = undefined;
            resetGesture();
            meter();
            id = undefined;
            const { center, span } = pair();
            pinch = { ...pose(center), span };
            stage.querySelector('[data-brush-footprint] path')?.removeAttribute('d');
          }
          return block(e);
        }
      } else if (touches.size) return block(e);
      use(e);
      id = e.pointerId;
      a = at(e);
    },
    { capture: true, signal }
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, point(e));
      if (pinch && touches.has(e.pointerId)) {
        if (touches.size === 2) {
          const m = pair();
          anchoredZoom(pinch, m.center, m.span / pinch.span);
        }
        return block(e);
      }
      if (
        pen !== undefined &&
        e.pointerType === 'touch' &&
        e.target instanceof Element &&
        stage.contains(e.target)
      )
        return block(e);
      if (e.pointerId === id) {
        releaseContact(e);
        const text = readout(e, a, at(e));
        if (text) meter(text);
      } else if (id === undefined && e.target instanceof Element && stage.contains(e.target) && !skip(e)) {
        use(e);
        const u = readUI();
        if (
          !editor().playing &&
          e.target.closest('#paper') &&
          snapPointer(u.tool) &&
          (u.art.snapNearby || u.art.snapPoints)
        )
          at(e);
      }
    },
    { signal, capture: true }
  );
  const finish = (e: PointerEvent) => {
    if (e.pointerId === id) {
      releaseContact(e);
      id = undefined;
      clearCue();
      meter();
    }
    if (e.pointerId === pen) pen = undefined;
    if (touches.delete(e.pointerId) && pinch) {
      if (touches.size === 2) {
        const m = pair();
        pinch = { ...pose(m.center), span: m.span };
      }
      if (!touches.size) pinch = undefined;
      return block(e);
    }
    if (e.type === 'pointercancel' && e.target instanceof Element && stage.contains(e.target))
      stage.querySelector('[data-brush-footprint] path')?.removeAttribute('d');
  };
  window.addEventListener('pointerup', finish, { signal, capture: true });
  window.addEventListener('pointercancel', finish, { signal, capture: true });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        clearCue();
        waiting = undefined;
        meter();
      }
    },
    { signal, capture: true }
  );
  window.addEventListener('blur', off, { signal });
}
