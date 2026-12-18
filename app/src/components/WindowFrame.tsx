import {
  useLayoutEffect,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type MouseEvent,
  type CSSProperties,
  type RefObject,
} from 'react';
import { gesture } from '@/app/gesture';
import { settings, useLook } from '@/studio/settings';
import { fitWindow, lastWindow, rememberWindow, windowId } from '@/studio/windows';
import type { Box } from '@/desk/layout';
import type { DialogOptions } from '@/app/overlays';
import { Icon, tip } from './controls';
import s from './OverlayHost.module.css';
const screenSize = () => ({ w: innerWidth, h: innerHeight });
const interactive = 'button, select, input, a, textarea';

/** Geometry for both the application overlay and the native node preview.
 * Changing the bounds never remounts the contents or loses an active draft. */
export function useWindowFrame(ref: RefObject<HTMLElement | null>, title: string, opts: DialogOptions = {}) {
  const id = windowId(opts.key ?? title),
    prefs = useLook();
  const [space, resize] = useState(screenSize),
    [box, place] = useState<Box | undefined>(() => (settings().placeDialogs ? lastWindow(id) : undefined)),
    [max, toggle] = useState(() => settings().startDialog === 'Maximized' && !box);
  const width = opts.width ?? 428;
  const min = {
    w: opts.minWidth ?? Math.min(width, width >= 800 ? 656 : 345),
    h: opts.minHeight ?? (width >= 800 ? 330 : 190),
  };
  const gap = space.w < 560 || space.h < 520 ? 4 : 10;
  const bound = (b: Box) => fitWindow(b, space, min, gap);
  const shown = max ? bound({ x: 0, y: 0, w: space.w, h: space.h }) : box && bound(box);
  const controls = !!prefs.moveDialogs,
    changeMax = () => toggle(!max);
  function reset() {
    toggle(false);
    place(undefined);
    rememberWindow(id);
  }
  useLayoutEffect(() => {
    const update = () => resize(screenSize());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  function persist(b: Box) {
    place(b);
    if (settings().placeDialogs) rememberWindow(id, b);
  }
  function grab(e: PointerEvent, resizing = false) {
    if (!controls || max || e.button !== 0 || (e.target as Element).closest(interactive)) return;
    e.preventDefault();
    const r = ref.current!.getBoundingClientRect();
    let next: Box;
    gesture(
      e.nativeEvent,
      (dx, dy) => {
        next = bound({
          x: r.left + (resizing ? 0 : dx),
          y: r.top + (resizing ? 0 : dy),
          w: resizing ? Math.min(space.w - r.left - gap, r.width + dx) : r.width,
          h: resizing ? Math.min(space.h - r.top - gap, r.height + dy) : r.height,
        });
        place(next);
      },
      (did) => {
        if (did) persist(next);
      },
      resizing ? 'nwse-resize' : 'grabbing',
      3,
      () => place(box)
    );
  }
  const style: CSSProperties = shown
    ? {
        position: 'fixed',
        inset: 'auto',
        width: shown.w,
        height: shown.h,
        margin: 0,
        left: shown.x,
        top: shown.y,
      }
    : { width: Math.round(width * (prefs.startDialog === 'Wide' ? 1.24 : 1)) };
  function shortcut(e: KeyboardEvent) {
    if (e.key !== 'Enter' || !e.altKey || e.nativeEvent.isComposing || (!controls && !max)) return false;
    e.preventDefault();
    changeMax();
    return true;
  }
  const attributes = {
    'data-maximized': max,
    'data-sized': !!shown || undefined,
    'data-movable': (controls && !max) || undefined,
    style,
  };
  const handle = {
    'data-dialog-title': '',
    onPointerDown: (e: PointerEvent) => grab(e),
    onDoubleClick: (e: MouseEvent) => {
      if ((controls || max) && !(e.target as Element).closest(interactive)) changeMax();
    },
  };
  const buttons = (
    <>
      {(box || max) && (
        <button type="button" className="btn" {...tip('Reset window position & size')} onClick={reset}>
          <Icon name="RotateCcw" size={15} />
        </button>
      )}
      {(controls || max) && (
        <button
          type="button"
          className="btn"
          {...tip((max ? 'Restore window' : 'Maximize window') + '|Alt Enter')}
          onClick={changeMax}
        >
          <Icon name={max ? 'Minimize2' : 'Maximize2'} size={15} />
        </button>
      )}
    </>
  );
  const corner =
    controls && !max ? (
      <div
        role="separator"
        aria-label="Resize dialog"
        className={s.sizeGrip}
        data-dialog-resize=""
        onPointerDown={(e) => grab(e, true)}
      />
    ) : null;
  return { attributes, shortcut, handle, buttons, corner };
}
