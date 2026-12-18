import { $ } from '@/app/dom';
import { gesture } from '@/app/gesture';
import { refresh } from '@/app/workspace';
import { invalidate, paintPreview } from '@/engine/compositor';
import { clamp } from '@/model/math';
import { scene } from '@/state/access';
import { editor, publishDraft, readUI, setFrame } from '@/state/editor';
import { begin, commit } from '@/state/history';
import { MAX_FRAMES, frameLabel, secondsAt } from './duration';
import { graphDrag } from './geometry';
import { measureRows, measureTimeline, syncScroll, viewport } from './viewport';

/** A drag has its own time scale. Re-fitting on each pointermove would move
 * the target out from under the pointer, and retaining the largest draft
 * would leave unwanted time when the pointer doubles back. */
export function timeDrag(
  e: PointerEvent,
  change: (frames: number, dy: number, event: PointerEvent) => void,
  finish: (started: boolean, event: PointerEvent) => void,
  cursor: string
) {
  const sc = scene(),
    { n, work } = sc,
    { frame, mode } = readUI(),
    axis = viewport(),
    lanes = $('lanes'),
    host = $('timebody'),
    left = lanes.scrollLeft,
    bounds = lanes.getBoundingClientRect();
  let pan = 0,
    last = e,
    raf = 0,
    next = 0,
    speed = 0;

  function preview(ev: PointerEvent) {
    const previous = sc.n;
    sc.n = n;
    sc.work = work;
    const dx = ev.clientX - e.clientX + pan;
    // On very short scenes a single frame can be wider than the entire
    // available gutter. A deliberate pull past the boundary still adds one.
    const beyond = ev.clientX >= bounds.left + axis.pad + n * axis.px - left;
    const delta = beyond && dx >= 8 ? Math.max(1, dx / axis.px) : dx / axis.px;
    change(delta, ev.clientY - e.clientY, ev);
    if (sc.n !== n || previous !== n) {
      if (!editor().playing) setFrame(frame);
      measureTimeline(sc.n === n ? undefined : axis);
    } else if (mode !== 'graph') measureRows();
    const overflow = Math.max(0, ev.clientX - bounds.right + 12);
    lanes.scrollLeft = left + pan + overflow;
    syncScroll();
    paintPreview(true);
  }

  // Leave enough room to drag a few frames directly. At the viewport edge
  // keep scrolling, even when a finger or mouse can physically go no farther.
  function tick(now: number) {
    if (now > next) {
      const step = (speed * Math.min(50, now - next)) / 1000;
      next = now;
      pan = Math.max(-left, pan + step);
      preview(last);
      publishDraft();
    }
    if (
      (speed > 0 && sc.n >= MAX_FRAMES && lanes.scrollLeft + lanes.clientWidth >= lanes.scrollWidth - 1) ||
      (speed < 0 && left + pan <= 0)
    ) {
      raf = 0;
      return;
    }
    raf = requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(raf);
    if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
    graphDrag.locked = false;
  }
  gesture(
    e,
    (dx, _dy, ev, first) => {
      if (first) {
        begin();
        graphDrag.locked = mode === 'graph';
        host.setPointerCapture(e.pointerId);
      }
      last = ev;
      preview(ev);
      const zone = Math.min(26, bounds.width / 8);
      const edge =
        dx > 0 && ev.clientX > bounds.right - zone
          ? 1 - (bounds.right - ev.clientX) / zone
          : ev.clientX < bounds.left + zone && left + pan > 0
            ? (ev.clientX - bounds.left) / zone - 1
            : 0;
      speed = Math.sign(edge) * clamp(Math.abs(edge), 0.25, 1) * Math.max(axis.avail * 0.48, axis.px * 4);
      if (!speed) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else if (!raf) {
        next = performance.now() + 180;
        raf = requestAnimationFrame(tick);
      }
    },
    (did, ev) => {
      stop();
      finish(did, ev);
      if (!did) return;
      const changed = sc.n !== n;
      commit(changed ? `Scene · ${frameLabel(sc.n)} · ${secondsAt(sc.n, sc.fps)} s` : undefined);
      if (changed && readUI().zoom > 1) {
        lanes.scrollLeft = lanes.scrollWidth - lanes.clientWidth;
        syncScroll();
      }
    },
    cursor,
    3,
    () => {
      stop();
      if (!editor().pending) return;
      editor().cancelEdit();
      invalidate();
      refresh();
      lanes.scrollLeft = left;
      syncScroll();
    }
  );
}
