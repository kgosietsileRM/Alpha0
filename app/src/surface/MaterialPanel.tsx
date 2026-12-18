import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Icon, tip } from '@/components/controls';
import { gesture } from '@/app/gesture';
import { saveProject } from '@/engine/io';
import { overlays } from '@/app/overlays';
import { useEditor } from '@/state/editor';
import type { Box, Size } from '@/desk/layout';
import { settings } from '@/studio/settings';
import { fitWindow, lastWindow, rememberWindow, windowId } from '@/studio/windows';
import { clamp } from '@/model/math';
import { usePanel, closeStudio, dismissStudio, discardStudio } from './panel';
import s from './MaterialPanel.module.css';

const position = windowId('Material floating panel');
const screen = () => ({ w: innerWidth, h: innerHeight });
const minimum = { w: 316, h: 356 };
const place = (size: Size, narrow: boolean): Box => {
  const w = narrow ? 392 : Math.min(992, Math.max(854, Math.round(size.w * 0.71)));
  const h = Math.min(narrow ? 750 : 696, Math.max(530, size.h - 161));
  return { x: size.w - w - 24, y: 62, w, h };
};
const fold = (folded: boolean) => usePanel.setState({ folded });
const keep = () => usePanel.setState({ pending: undefined });

export function MaterialPanel() {
  const entry = usePanel((s) => s.entry),
    doc = useEditor((s) => s.documentVersion);
  useLayoutEffect(() => {
    if (entry && entry.document !== doc) closeStudio();
  }, [entry, doc]);
  return entry && entry.document === doc ? <Floating /> : null;
}

function Floating() {
  const { entry, folded, dirty, pending, wake } = usePanel();
  const ref = useRef<HTMLElement>(null);
  const [size, measure] = useState(screen),
    [mode, change] = useState<'free' | 'large' | 'compact'>('free'),
    [box, set] = useState(() => (settings().placeDialogs ? lastWindow(position) : undefined)),
    [chip, move] = useState<Box>();
  const gap = size.w < 560 || size.h < 520 ? 4 : 10;
  const max = mode === 'large',
    narrow = mode === 'compact';
  const fix = (r: Box) => fitWindow(r, size, minimum, gap);
  const normal = fix(max ? { x: 0, y: 0, ...size } : narrow || !box ? place(size, narrow) : box);
  const bounds = folded
    ? fitWindow(
        chip ?? { x: normal.x + normal.w - 307, y: normal.y, w: 307, h: 41 },
        size,
        { w: 260, h: 41 },
        gap
      )
    : normal;
  useLayoutEffect(() => {
    const resize = () => measure(screen());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  function focus() {
    const host = ref.current;
    if (!host || host.inert || overlays().dialog || overlays().menu) return;
    const target =
      folded || pending
        ? host
        : (host.querySelector<HTMLElement>('[data-map-studio],[data-finish-studio]') ?? host);
    target.focus({ preventScroll: true });
  }
  // A library choice, Reset, or an Enter commit can remove its own focused
  // control. Return keyboard ownership to this study, not the timeline. Never
  // steal focus from the canvas, real dialogs, or another floating tool.
  function restoreFocus() {
    queueMicrotask(() => {
      if (document.activeElement === document.body) focus();
    });
  }
  useLayoutEffect(focus, [wake, folded, pending]);
  function persist(b?: Box) {
    change('free');
    set(b);
    if (settings().placeDialogs) rememberWindow(position, b);
  }
  function toggle() {
    if (folded) fold(false);
    else change(max ? 'free' : 'large');
  }
  function adjust(edge: string, dx: number, dy: number) {
    const { x, y, w, h } = bounds;
    if (!edge) return { ...bounds, x: x + dx, y: y + dy };
    const left = edge.includes('w') ? clamp(x + dx, gap, x + w - Math.min(w, minimum.w)) : x;
    const top = edge.includes('n') ? clamp(y + dy, gap, y + h - Math.min(h, minimum.h)) : y;
    const right = edge.includes('e') ? Math.min(size.w - gap, x + w + dx) : x + w;
    const bottom = edge.includes('s') ? Math.min(size.h - gap, y + h + dy) : y + h;
    return { x: left, y: top, w: right - left, h: bottom - top };
  }
  function grab(e: PointerEvent, edge = '') {
    if ((!folded && max) || e.button || (e.target as Element).closest('button')) return;
    e.preventDefault();
    ref.current?.focus({ preventScroll: true });
    let next = bounds;
    gesture(
      e.nativeEvent,
      (dx, dy) => {
        next = adjust(edge, dx, dy);
        if (folded) move(next);
        else {
          next = fix(next);
          set(next);
          change('free');
        }
      },
      (did) => {
        if (did && !folded) persist(next);
      },
      edge ? edge + '-resize' : 'grabbing',
      3,
      () => {
        if (folded) move(chip);
        else {
          set(box);
          change(mode);
        }
      },
      true
    );
  }
  function keys(e: KeyboardEvent) {
    if (overlays().menu || overlays().dialog) return;
    // Native controls, Tab and local undo work without the timeline receiving
    // Delete, Space or an arrow key meant for the inspector.
    e.stopPropagation();
    if (e.key === 'Enter') restoreFocus();
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (e.repeat) return;
      if (e.target instanceof HTMLInputElement) e.target.blur();
      saveProject();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (pending) keep();
      else if (e.target instanceof HTMLInputElement && e.target.type === 'search' && e.target.value) {
        e.target.select();
      } else dismissStudio();
    } else if (e.altKey && e.key === 'Enter') {
      e.preventDefault();
      toggle();
    } else if (e.altKey && e.key.startsWith('Arrow') && !folded && !max) {
      e.preventDefault();
      const dx = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0;
      const dy = e.key === 'ArrowDown' ? 16 : e.key === 'ArrowUp' ? -16 : 0;
      persist(fix(adjust(e.shiftKey ? 'se' : '', dx, dy)));
    }
  }
  if (!entry) return null;
  const is3d = entry.mode === '3D';
  return (
    <section
      ref={ref}
      aria-label="Material Studio"
      tabIndex={-1}
      className={s.panel}
      data-material-studio={entry.mode}
      data-maximized={max}
      data-folded={folded || undefined}
      data-compact={narrow || undefined}
      style={{ left: bounds.x, top: bounds.y, width: bounds.w, height: bounds.h }}
      onKeyDown={keys}
      onClick={restoreFocus}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDownCapture={(e) => {
        if (
          !(e.target as Element).closest('input,button,select,textarea,a,[tabindex="0"], [contenteditable]')
        )
          ref.current?.focus({ preventScroll: true });
      }}
    >
      <header
        className={s.head}
        data-material-title=""
        data-dialog-title=""
        onPointerDown={(e) => grab(e)}
        onDoubleClick={(e) => {
          if (!(e.target as Element).closest('button')) toggle();
        }}
      >
        <span className={s.gem}>
          <Icon name={is3d ? 'Orbit' : 'SwatchBook'} size={16} />
        </span>
        <strong>Material Studio</strong>
        <span className={s.tag}>
          {entry.mode}
          <span> · {is3d ? 'Shader' : 'Artwork'}</span>
        </span>
        <span className={s.state} data-changed={dirty || undefined}>
          <i />
          {is3d ? (dirty ? 'Edited draft' : 'Draft') : 'Live'}
        </span>
        <span className={s.handle}>
          <Icon name="GripHorizontal" size={17} />
        </span>
        {!folded && (
          <>
            {(box || narrow || max) && (
              <button
                type="button"
                {...tip('Reset window position & size')}
                onClick={() => {
                  persist();
                  focus();
                }}
              >
                <Icon name="RotateCcw" size={14} />
              </button>
            )}
            <button
              type="button"
              className={s.compact}
              {...tip(narrow ? 'Restore panel size' : 'Compact panel|Make room for the canvas')}
              aria-pressed={narrow}
              onClick={() => change(narrow ? 'free' : 'compact')}
            >
              <Icon name="PanelRight" size={15} />
            </button>
          </>
        )}
        <button
          type="button"
          {...tip(folded ? 'Restore Material Studio' : 'Minimize Material Studio')}
          onClick={() => fold(!folded)}
        >
          <Icon name={folded ? 'PanelTopOpen' : 'Minus'} size={16} />
        </button>
        {!folded && (
          <button
            type="button"
            {...tip((max ? 'Restore window' : 'Maximize window') + '|Alt Enter')}
            onClick={toggle}
          >
            <Icon name={max ? 'Minimize2' : 'Maximize2'} size={14} />
          </button>
        )}
        <button type="button" {...tip('Close Material Studio|Esc')} onClick={dismissStudio}>
          <Icon name="X" size={16} />
        </button>
      </header>
      {pending && (
        <div className={s.confirm} role="alert">
          <span>{pending === 'close' ? 'Discard draft?' : 'Switch and discard draft?'}</span>
          <button type="button" onClick={keep}>
            Keep editing
          </button>
          <button type="button" onClick={discardStudio}>
            Discard
          </button>
        </div>
      )}
      <div className={s.content} key={entry.mode + ':' + entry.id}>
        {entry.body}
      </div>
      {!folded &&
        !max &&
        ['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se'].map((edge) => (
          <div
            key={edge}
            data-resize-edge={edge}
            data-dialog-resize={edge === 'se' ? '' : undefined}
            className={s.edge}
            style={{ cursor: edge + '-resize' }}
            onPointerDown={(e) => grab(e, edge)}
            role={edge === 'se' ? 'separator' : undefined}
            aria-label={edge === 'se' ? 'Resize Material Studio' : undefined}
          />
        ))}
    </section>
  );
}
