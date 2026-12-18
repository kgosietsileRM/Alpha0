import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { create } from 'zustand';
import { gesture, resetGesture } from '@/app/gesture';
import { styleVars, tip, Icon } from '@/components/controls';
import { readLocal, storeLocal } from '@/studio/settings';
import { divisions, divider, delta, grid, type Axis, type Divisions } from './divisions';
import s from './Viewports.module.css';

const key = 'kinetic.viewports.1';
export const useDivisions = create<Divisions>(() => divisions(readLocal(key)));
export function saveDivision(change: Partial<Divisions>) {
  useDivisions.setState(change);
  storeLocal(key, useDivisions.getState());
}
const names = { x: 'Resize viewport columns', y: 'Resize viewport rows', xy: 'Resize all four viewports' };
/** Keep resizing isolated from the scene and its undo stack. The viewport
 * renderer observes the actual canvases, including after restore/rotation. */
export function ViewportGrid({ count, children }: { count: number; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null),
    dragging = useRef(false);
  const [size, measure] = useState({ w: 0, h: 0 });
  const pref = useDivisions();
  const [motion, resize] = useState<{ axis: Axis; ratios: Divisions }>();
  const box = grid(size.w, size.h, count, motion?.ratios ?? pref),
    { x, y, columns, rows } = box;
  useLayoutEffect(() => {
    const el = host.current!;
    const read = () => {
      const w = el.clientWidth,
        h = el.clientHeight;
      measure((r) => (r.w === w && r.h === h ? r : { w, h }));
    };
    read();
    const ob = new ResizeObserver(read);
    ob.observe(el);
    return () => ob.disconnect();
  }, []);
  useLayoutEffect(
    () => () => {
      if (dragging.current) resetGesture();
    },
    [count, pref.stacked]
  );
  function drag(e: PointerEvent<HTMLElement>, axis: Axis) {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.focus({ preventScroll: true });
    const base = grid(host.current!.clientWidth, host.current!.clientHeight, count, pref);
    const clear = () => {
      resize(undefined);
      dragging.current = false;
    };
    let next = pref;
    gesture(
      e.nativeEvent,
      (dx, dy) => {
        next = delta(base, pref, axis, dx, dy);
        resize({ axis, ratios: next });
      },
      (moved) => {
        if (moved) saveDivision(next);
        clear();
      },
      axis === 'x' ? 'col-resize' : axis === 'y' ? 'row-resize' : 'move',
      2,
      clear,
      true
    );
    dragging.current = true;
  }
  function keys(e: KeyboardEvent, axis: Axis) {
    const reset = e.key === 'Enter' || e.key === ' ';
    const step = e.shiftKey ? 1 : 10;
    const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
    const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
    const end = e.key === 'Home' ? -1 : e.key === 'End' ? 1 : 0;
    if (!reset && !dx && !dy && !end) return;
    e.preventDefault();
    e.stopPropagation();
    saveDivision(delta(box, pref, axis, dx + end * size.w, dy + end * size.h, reset));
  }
  function action(axis: Axis) {
    return {
      'data-viewport-divider': axis,
      'data-active': (motion && (motion.axis === axis || motion.axis === 'xy')) || undefined,
      ...tip(names[axis] + '|Drag · Arrows · Double-click to equalize'),
      tabIndex: 0,
      onPointerDown: (e: PointerEvent<HTMLElement>) => drag(e, axis),
      onDoubleClick: () => saveDivision(delta(box, pref, axis, 0, 0, true)),
      onKeyDown: (e: KeyboardEvent) => keys(e, axis),
    };
  }
  function rail(axis: 'x' | 'y', t: typeof x) {
    return (
      <div
        role="separator"
        className={s.divider}
        {...action(axis)}
        aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
        aria-valuemin={t.min}
        aria-valuemax={t.max}
        aria-valuenow={t.pos}
        aria-valuetext={`${t.percent}% · ${t.pos} pixels`}
      >
        <i />
        {count === 4 && <i />}
      </div>
    );
  }
  return (
    <div
      ref={host}
      className={s.panes}
      data-layout={count}
      data-columns={columns || undefined}
      data-rows={rows || undefined}
      style={styleVars({
        '--split-gap': divider + 'px',
        '--col': size.w ? x.pos + 'px' : '1fr',
        '--row': size.h ? y.pos + 'px' : '1fr',
        '--rail-x': x.pos + divider / 2 + 'px',
        '--rail-y': y.pos + divider / 2 + 'px',
      })}
    >
      {children}
      {columns && rail('x', x)}
      {rows && rail('y', y)}
      {count === 4 && (
        <div role="button" {...action('xy')} className={s.junction}>
          <Icon name="Move" size={13} />
        </div>
      )}
      {motion && (
        <output className={s.splitReadout}>
          {columns && (
            <span>
              {x.percent} : {100 - x.percent}
            </span>
          )}
          {columns && rows && ' × '}
          {rows && (
            <span>
              {y.percent} : {100 - y.percent}
            </span>
          )}
        </output>
      )}
    </div>
  );
}
