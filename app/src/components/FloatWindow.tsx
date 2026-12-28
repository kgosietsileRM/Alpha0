import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, tip } from '@/components/controls';
import styles from './FloatWindow.module.css';

interface Pos {
  x: number;
  y: number;
}
interface Size {
  w: number;
  h: number;
}
interface Drag {
  mode: 'move' | 'resize';
  /** Pointer offset from the window's top-left (move) or absolute start point (resize). */
  dx: number;
  dy: number;
  w: number;
  h: number;
}

/** Frontmost float wins: every mount/interaction takes the next z-index. */
let frontZ = 130;

/**
 * A floating, draggable, resizable window anchored top-right until moved.
 * Used for the asset preview and the sound design panel. Rendered in a
 * portal on <body>: inside a desk Pane (container-type: size, overflow:
 * hidden, small z-index) a fixed window would be positioned/clipped by
 * the pane and could never paint over sibling panes.
 */
export default function FloatWindow({
  title,
  sub,
  icon,
  onClose,
  children,
  width = 360,
  minWidth = 272,
  minHeight = 190,
  defaultTop = 56,
  ariaLabel,
  rootProps,
}: {
  title: string;
  sub?: string;
  icon: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  minWidth?: number;
  minHeight?: number;
  defaultTop?: number;
  ariaLabel?: string;
  rootProps?: Record<string, string>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [pos, setPos] = useState<Pos | null>(null);
  const [z, setZ] = useState(() => ++frontZ);
  const [size, setSize] = useState<Size | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  /** Pin the current rendered box into state so drags/resizes start from it. */
  const anchor = (): { box: DOMRect } | null => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return null;
    if (!pos) setPos({ x: box.left, y: box.top });
    if (!size) setSize({ w: box.width, h: box.height });
    return { box };
  };
  const onHeaderDown = (event: PointerEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    const anchored = anchor();
    if (!anchored) return;
    drag.current = {
      mode: 'move',
      dx: event.clientX - anchored.box.left,
      dy: event.clientY - anchored.box.top,
      w: 0,
      h: 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onHeaderMove = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || current.mode !== 'move') return;
    setPos({
      x: Math.max(0, Math.min(window.innerWidth - 90, event.clientX - current.dx)),
      y: Math.max(0, Math.min(window.innerHeight - 60, event.clientY - current.dy)),
    });
  };
  const onResizeDown = (event: PointerEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const anchored = anchor();
    if (!anchored) return;
    drag.current = {
      mode: 'resize',
      dx: event.clientX,
      dy: event.clientY,
      w: anchored.box.width,
      h: anchored.box.height,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onResizeMove = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || current.mode !== 'resize') return;
    setSize({
      w: Math.max(minWidth, Math.min(window.innerWidth - 12, current.w + event.clientX - current.dx)),
      h: Math.max(minHeight, Math.min(window.innerHeight - 12, current.h + event.clientY - current.dy)),
    });
  };
  const onUp = () => {
    drag.current = null;
  };
  const reset = () => {
    setPos(null);
    setSize(null);
  };

  const style: CSSProperties = {
    ...(pos ? { left: pos.x, top: pos.y } : { right: 12, top: defaultTop }),
    width: size?.w ?? width,
    ...(size ? { height: size.h } : {}),
    zIndex: z,
  };
  return createPortal(
    <div
      ref={ref}
      className={styles.window}
      style={style}
      role="dialog"
      aria-label={ariaLabel ?? title}
      onPointerDownCapture={() => setZ(++frontZ)}
      {...rootProps}
    >
      <div
        className={styles.head}
        onPointerDown={onHeaderDown}
        onPointerMove={onHeaderMove}
        onPointerUp={onUp}
        onDoubleClick={reset}
        {...tip('Drag to move · Double-click to reset position')}
      >
        <Icon name={icon} size={17} />
        <div className={styles.titles}>
          <b>{title}</b>
          {!!sub && <small>{sub}</small>}
        </div>
        <button type="button" className={styles.hbtn} onClick={onClose} {...tip('Close window')}>
          <Icon name="X" size={15} />
        </button>
      </div>
      <div className={styles.body}>{children}</div>
      <div
        className={styles.corner}
        role="separator"
        {...tip('Resize window|Drag to resize · Double-click to reset size')}
        onPointerDown={onResizeDown}
        onPointerMove={onResizeMove}
        onPointerUp={onUp}
        onDoubleClick={reset}
      >
        <Icon name="MoveDiagonal" size={11} />
      </div>
    </div>,
    document.body
  );
}
