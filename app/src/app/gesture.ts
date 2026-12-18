import { cursorFor } from './cursors';
import { editor } from '@/state/editor';
import { hideTip } from './overlays';

type Move = (dx: number, dy: number, event: PointerEvent, first: boolean) => void;
type End = (started: boolean, event: PointerEvent) => void;
export let dragging = false;
export let swallowed = false;
let cancelGesture: (() => void) | undefined;
export function resetGesture() {
  cancelGesture?.();
}
/** One pointer owns the gesture. Do not let its pointerup trigger a command. */
export function gesture(
  e: PointerEvent,
  move: Move,
  end: End = () => {},
  cursor = 'grabbing',
  threshold = 3,
  onCancel?: () => void,
  allowSecondary = false
) {
  if (e.button > 1 && !(allowSecondary && e.button === 2)) return;
  resetGesture();
  const sx = e.clientX,
    sy = e.clientY,
    prev = document.body.style.cursor;
  const controller = new AbortController();
  let started = false;
  const canvas =
    e.target instanceof Element && !!e.target.closest('#stage') && !e.target.closest('#space-panel');
  let x = sx,
    y = sy;

  const stop = () => {
    controller.abort();
    document.body.classList.remove('is-dragging');
    document.body.style.cursor = prev;
    dragging = false;
    cancelGesture = undefined;
  };
  const cancel = () => {
    stop();
    onCancel?.();
  };
  cancelGesture = cancel;
  const update = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    const dx = ev.clientX - sx,
      dy = ev.clientY - sy;
    if (!started && Math.hypot(dx, dy) < threshold) return;
    if (!started) {
      document.body.classList.add('is-dragging');
      document.body.style.cursor = cursorFor(cursor);
      hideTip();
    }
    x = ev.clientX;
    y = ev.clientY;
    dragging = true;
    const before = editor().project;
    move(dx, dy, ev, !started);
    started = true;
    if (editor().pending && before === editor().project) editor().publishDraft();
  };
  const done = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    // A slow frame or a pen lift can deliver a new final coordinate without
    // a pointermove. Let canvas tools see it before their one commit.
    if ((canvas || allowSecondary) && ev.type === 'pointerup' && (x !== ev.clientX || y !== ev.clientY))
      update(ev);
    stop();
    if (started) {
      swallowed = true;
      setTimeout(() => {
        swallowed = false;
      }, 0);
    }
    end(started, ev);
  };
  const { signal } = controller;
  window.addEventListener('pointermove', update, { signal });
  window.addEventListener('pointerup', done, { signal });
  window.addEventListener(
    'pointercancel',
    onCancel
      ? (ev) => {
          if (ev.pointerId === e.pointerId) cancel();
        }
      : done,
    { signal }
  );
  if (onCancel) {
    window.addEventListener('blur', cancel, { signal });
    window.addEventListener(
      'keydown',
      (ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          cancel();
        }
      },
      { capture: true, signal }
    );
  }
}
