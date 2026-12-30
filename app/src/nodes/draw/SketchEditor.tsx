import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cx, Icon, tip } from '@/components/controls';
import { clamp } from '@/model/math';
import type { Point } from '@/model/types';
import { flatten, flow, freehand, line } from '@/ink/curves';
import { nodeFields, type FieldProps } from '../NodeFields';
import {
  curveSamples,
  DEFAULT_CURVE,
  formatCurve,
  formatPairs,
  formatStrokes,
  normalizeCurve,
  parseCurve,
  parsePairs,
  parseStrokes,
  pointsOf,
  SKETCH_HEIGHTS,
  type CurvePoint,
} from './sketch';
import s from './SketchEditor.module.css';

/** Visual point/stroke/curve editors for the vector drawing nodes. The same
 * control renders on the node card (fixed height from SKETCH_HEIGHTS, mirrored
 * in layout.ts) and in the inspector. Pointer edits commit through the node
 * `edit` helper as compact strings in the node's values. */

export const sketchSectionTitle = (kind: string) =>
  kind === 'drawCanvas' ? 'Canvas' : kind === 'curveGraph' ? 'Curve' : 'Points';

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const boundsOf = (pts: Point[], pad = 0.15): Bounds => {
  if (!pts.length) return { minX: -200, maxX: 200, minY: -140, maxY: 140 };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const w = Math.max(40, maxX - minX) * (1 + pad * 2),
    h = Math.max(40, maxY - minY) * (1 + pad * 2),
    cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2;
  return { minX: cx - w / 2, maxX: cx + w / 2, minY: cy - h / 2, maxY: cy + h / 2 };
};

const cubic = (p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point => {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
};

/** Screen-space distance from a pointer to a data point under `bounds`
 * (graph y-up inside a flipped SVG viewBox). */
function screenDist(
  e: { clientX: number; clientY: number },
  rect: DOMRect,
  b: Bounds,
  p: Point
): number {
  const sx = rect.left + ((p[0] - b.minX) / (b.maxX - b.minX)) * rect.width;
  const sy = rect.top + ((p[1] - b.minY) / (b.maxY - b.minY)) * rect.height;
  return Math.hypot(e.clientX - sx, e.clientY - sy);
}

function Shell(props: {
  kind: string;
  label: string;
  hint: string;
  locked: boolean;
  dimmed?: boolean;
  height?: number;
  actions?: ReactNode;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <div className={s.root} style={{ height: props.height ?? SKETCH_HEIGHTS[props.kind] ?? 168 }}>
      <div className={cx(s.pad, props.dimmed && s.dimmed)}>{props.children}</div>
      <div className={s.bar}>
        <span className={s.count}>{props.label}</span>
        <span className={s.spacer} />
        <button
          type="button"
          className={s.iconBtn}
          disabled={props.locked}
          onClick={props.onClear}
          {...tip('Clear and reset')}
        >
          <Icon name="Trash2" size={13} />
        </button>
        {props.actions}
      </div>
      <div className={s.hint}>{props.hint}</div>
    </div>
  );
}

const pathD = (pts: Point[], closed: boolean, flipY = true) =>
  pts.length
    ? `M${pts.map(([x, y]) => `${x.toFixed(2)},${(flipY ? -y : y).toFixed(2)}`).join('L')}${closed && pts.length > 2 ? 'Z' : ''}`
    : '';

/** Point-list pad for Pen (points mode, Bézier fallback), Pencil and
 * Curvature. Stored as "x,y x,y" graph pixels in the `points` socket. */
function PointsPad(props: FieldProps) {
  const { spec, edit, connected, inputs } = nodeFields(props);
  const { n, group } = props;
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [dragPos, setDragPos] = useState<Point>([0, 0]);
  const locked = !!group.lock;
  const port =
    spec.inputs.find((p) => p.id === 'points') ?? spec.inputs.find((p) => p.type === 'points');
  const pointsId = port?.id ?? 'points';
  const base = parsePairs(String(n.values[pointsId] ?? port?.initial ?? ''));
  const numVal = (key: string, fallback = 0) => {
    const v = inputs?.[key];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    const raw = n.values[key] ?? spec.inputs.find((p) => p.id === key)?.initial ?? fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? value : fallback;
  };
  const closedRaw = inputs?.closed ?? n.values.closed;
  const closed =
    closedRaw === 'true' ||
    closedRaw === '1' ||
    (typeof closedRaw === 'number' && closedRaw !== 0) ||
    ['drawLasso', 'drawPolyLasso', 'drawMagnet'].includes(n.kind);
  const bezier =
    n.kind === 'drawPen' && base.length < 2
      ? Array.from({ length: 25 }, (_, i) =>
          cubic(
            [numVal('x'), numVal('y')],
            [numVal('ax'), numVal('ay')],
            [numVal('bx'), numVal('by')],
            [numVal('endX'), numVal('endY')],
            i / 24
          )
        )
      : [];
  const wired = connected(pointsId);
  const wiredStrokes = wired ? pointsOf(inputs?.[pointsId]).filter((st) => st.length >= 2) : [];
  const display = wired
    ? (wiredStrokes[0] ?? [])
    : base.map((p, i) => (i === drag ? dragPos : p));
  const bounds = boundsOf(wired ? wiredStrokes.flat() : base.length >= 2 ? base : bezier);
  const inPointsMode = !wired && display.length >= 2;
  const smooth = (pts: Point[]): Point[] => {
    try {
      return n.kind === 'drawPencil'
        ? flatten(freehand(pts, numVal('smooth', 40), 1, closed), 0.28)
        : flatten(
            flow(line(pts, closed), n.kind === 'drawCurvature' ? numVal('smooth', 88) / 100 : 0.85, true),
            0.28
          );
    } catch {
      return pts;
    }
  };
  const previews: Point[][] = wired
    ? wiredStrokes.map(smooth)
    : inPointsMode
      ? [smooth(display)]
      : bezier.length
        ? [bezier]
        : [];
  const commit = (pts: Point[]) =>
    edit((t) => {
      t.values[pointsId] = formatPairs(pts.slice(0, 512));
    });
  const toData = (e: ReactPointerEvent): Point | null => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    return [
      bounds.minX + ((e.clientX - rect.left) / rect.width) * (bounds.maxX - bounds.minX),
      bounds.minY + ((e.clientY - rect.top) / rect.height) * (bounds.maxY - bounds.minY),
    ];
  };
  const nearest = (e: { clientX: number; clientY: number }) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return -1;
    let best = -1,
      bestD = 12;
    display.forEach((p, i) => {
      const d = screenDist(e, rect, bounds, p);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  };
  const onDown = (e: ReactPointerEvent) => {
    e.stopPropagation();
    if (locked || wired) return;
    ref.current?.setPointerCapture(e.pointerId);
    const hit = nearest(e);
    if (hit >= 0) {
      setDrag(hit);
      setDragPos(display[hit]!);
      return;
    }
    const p = toData(e);
    if (!p || base.length >= 512) return;
    const next = [...display, p];
    commit(next);
    setDrag(next.length - 1);
    setDragPos(p);
  };
  const onMove = (e: ReactPointerEvent) => {
    if (drag === null) return;
    const p = toData(e);
    if (p) setDragPos(p);
  };
  const onUp = () => {
    if (drag === null) return;
    commit(display);
    setDrag(null);
  };
  const onDouble = (e: ReactMouseEvent<SVGSVGElement>) => {
    e.stopPropagation();
    if (locked || wired) return;
    const hit = nearest(e);
    if (hit >= 0 && display.length > 2) commit(display.filter((_, i) => i !== hit));
  };
  const hasGeometry = connected('geometry');
  const w = bounds.maxX - bounds.minX;
  const label = wired
    ? `${wiredStrokes.flat().length} wired points`
    : n.kind === 'drawPen' && !inPointsMode
      ? 'Bézier curve'
      : `${display.length} point${display.length === 1 ? '' : 's'}`;
  const hint = hasGeometry
    ? 'Connected geometry is used; these points apply when it is disconnected'
    : wired
      ? 'Wired points signal — disconnect to edit here'
      : 'Click to add a point · drag to move · double-click deletes';
  return (
    <Shell
      kind={n.kind}
      label={label}
      hint={hint}
      locked={locked || wired}
      dimmed={wired || hasGeometry}
      onClear={() =>
        edit((t) => {
          t.values[pointsId] = String(port?.initial ?? '');
        })
      }
    >
      <svg
        ref={ref}
        viewBox={`${bounds.minX} ${bounds.minY} ${w} ${bounds.maxY - bounds.minY}`}
        preserveAspectRatio="none"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={onDouble}
      >
        {previews.map((pts, i) =>
          pts.length > 1 ? (
            <path
              key={i}
              d={pathD(pts, closed, false)}
              className={cx(s.line, !inPointsMode && !wired && s.lineDim)}
            />
          ) : pts.length === 1 ? (
            <circle key={i} cx={pts[0]![0]} cy={pts[0]![1]} r={w * 0.02} className={s.handle} />
          ) : null
        )}
        {display.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={w * 0.024} className={cx(s.handle, i === drag && s.handleHot)} />
        ))}
      </svg>
    </Shell>
  );
}

/** Free-hand drawable canvas (drawCanvas). Strokes are normalized 0..1
 * pairs joined by '|'; Shift straightens the current segment. */
/** Drawable Canvas is a dedicated surface, not a path field: the card pad
 * is the quick sketch, and the expand button opens the same editor at full
 * size in an overlay. Both instances edit the same node values. */
function CanvasPad(props: FieldProps) {
  const [big, setBig] = useState(false);
  useEffect(() => {
    if (!big) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBig(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [big]);
  return (
    <>
      <CanvasBody {...props} onExpand={() => setBig(true)} />
      {big &&
        createPortal(
          <div
            className={s.backdrop}
            onPointerDown={(e) => {
              e.stopPropagation();
              setBig(false);
            }}
          >
            <div className={s.panel} onPointerDown={(e) => e.stopPropagation()}>
              <CanvasBody {...props} height={560} onClose={() => setBig(false)} />
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

function CanvasBody(props: FieldProps & { height?: number; onExpand?: () => void; onClose?: () => void }) {
  const { edit, connected, inputs } = nodeFields(props);
  const { n, group } = props;
  const ref = useRef<SVGSVGElement>(null);
  const [current, setCurrent] = useState<Point[] | null>(null);
  const drawing = useRef(false);
  const locked = !!group.lock;
  const wired = connected('strokes');
  const strokes = wired ? pointsOf(inputs?.strokes) : parseStrokes(String(n.values.strokes ?? ''));
  const toNorm = (e: ReactPointerEvent): Point | null => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    return [
      clamp((e.clientX - rect.left) / rect.width, 0, 1),
      clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1),
    ];
  };
  const finish = () => {
    drawing.current = false;
    if (current && current.length >= 2)
      edit((t) => {
        t.values.strokes = formatStrokes([...parseStrokes(String(t.values.strokes ?? '')), current]);
      });
    setCurrent(null);
  };
  const onDown = (e: ReactPointerEvent) => {
    e.stopPropagation();
    if (locked || wired) return;
    ref.current?.setPointerCapture(e.pointerId);
    const p = toNorm(e);
    if (!p) return;
    drawing.current = true;
    setCurrent([p]);
  };
  const onMove = (e: ReactPointerEvent) => {
    if (!drawing.current) return;
    const p = toNorm(e);
    if (!p) return;
    setCurrent((cur) => {
      if (!cur) return cur;
      if (e.shiftKey && cur.length >= 2) return [...cur.slice(0, -1), p];
      const last = cur[cur.length - 1]!;
      return Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.005 ? [...cur, p] : cur;
    });
  };
  const onDouble = (e: ReactMouseEvent<SVGSVGElement>) => {
    e.stopPropagation();
    if (locked || wired || !strokes.length) return;
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    let best = -1,
      bestD = 14;
    strokes.forEach((stroke, si) => {
      for (const p of stroke) {
        const sx = rect.left + p[0] * rect.width,
          sy = rect.top + (1 - p[1]) * rect.height,
          d = Math.hypot(e.clientX - sx, e.clientY - sy);
        if (d < bestD) {
          bestD = d;
          best = si;
        }
      }
    });
    if (best >= 0)
      edit((t) => {
        t.values.strokes = formatStrokes(parseStrokes(String(t.values.strokes ?? '')).filter((_, i) => i !== best));
      });
  };
  return (
    <Shell
      kind={n.kind}
      label={wired ? 'Wired strokes' : `${strokes.length} stroke${strokes.length === 1 ? '' : 's'}`}
      hint={wired ? 'Wired strokes signal — disconnect to draw here' : 'Draw free-hand · Shift straightens · double-click a stroke to remove it'}
      locked={locked || wired}
      height={props.height}
      actions={
        <>
          {props.onExpand && (
            <button
              type="button"
              className={s.iconBtn}
              disabled={locked}
              onClick={props.onExpand}
              {...tip('Open full-size canvas')}
            >
              <Icon name="Maximize2" size={13} />
            </button>
          )}
          {props.onClose && (
            <button type="button" className={s.iconBtn} onClick={props.onClose} {...tip('Close canvas')}>
              <Icon name="X" size={13} />
            </button>
          )}
        </>
      }
      onClear={() =>
        edit((t) => {
          t.values.strokes = '';
        })
      }
    >
      <svg
        ref={ref}
        viewBox="0 -1 1 1"
        preserveAspectRatio="none"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onDoubleClick={onDouble}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((g) => (
          <g key={g}>
            <line x1={g} y1={-1} x2={g} y2={0} className={s.grid} />
            <line x1={0} y1={-g} x2={1} y2={-g} className={s.grid} />
          </g>
        ))}
        {strokes.map((stroke, i) => (
          <path key={i} d={pathD(stroke, false)} className={s.strokeLine} />
        ))}
        {current && current.length > 1 && <path d={pathD(current, false)} className={s.strokeLine} />}
        {current && <circle cx={current[current.length - 1]![0]} cy={-current[current.length - 1]![1]} r={0.018} className={s.handle} />}
      </svg>
    </Shell>
  );
}

/** Curve-graph pad (curveGraph): draggable monotone-cubic control points in
 * the unit square, stored as sorted normalized "x,y" pairs. */
function CurvePad(props: FieldProps) {
  const { spec, edit, inputs, connected } = nodeFields(props);
  const { n, group } = props;
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [dragPos, setDragPos] = useState<CurvePoint>({ x: 0, y: 0 });
  const [working, setWorking] = useState<CurvePoint[] | null>(null);
  const locked = !!group.lock;
  const port = spec.inputs.find((p) => p.id === 'curve');
  const wired = connected('curve');
  const curve = wired
    ? normalizeCurve((pointsOf(inputs?.curve)[0] ?? []).map(([cx, cy]) => ({ x: cx, y: cy })))
    : parseCurve(String(n.values.curve ?? port?.initial ?? ''));
  // Working copy for the current gesture: committing on add would renumber
  // points when the stored curve is sorted by x, scrambling the drag.
  const display = (working ?? curve).map((p, i) => (i === drag ? dragPos : p));
  const samples = curveSamples(display, 64);
  const toNorm = (e: ReactPointerEvent): CurvePoint | null => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    return {
      x: clamp((e.clientX - rect.left) / rect.width, 0, 1),
      y: clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1),
    };
  };
  const nearest = (e: { clientX: number; clientY: number }) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return -1;
    let best = -1,
      bestD = 12;
    display.forEach((p, i) => {
      const d = Math.hypot(
        e.clientX - (rect.left + p.x * rect.width),
        e.clientY - (rect.top + (1 - p.y) * rect.height)
      );
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  };
  const commit = (pts: CurvePoint[]) =>
    edit((t) => {
      t.values.curve = formatCurve(normalizeCurve(pts));
    });
  const onDown = (e: ReactPointerEvent) => {
    e.stopPropagation();
    if (locked || wired) return;
    ref.current?.setPointerCapture(e.pointerId);
    const hit = nearest(e);
    if (hit >= 0) {
      setWorking(display);
      setDrag(hit);
      setDragPos(display[hit]!);
      return;
    }
    const p = toNorm(e);
    if (!p || display.some((q) => Math.abs(q.x - p.x) < 0.01)) return;
    setWorking([...display, p]);
    setDrag(display.length);
    setDragPos(p);
  };
  const onMove = (e: ReactPointerEvent) => {
    if (drag === null) return;
    const p = toNorm(e);
    if (p) setDragPos(p);
  };
  const onUp = () => {
    if (drag === null) return;
    commit(display);
    setWorking(null);
    setDrag(null);
  };
  const onDouble = (e: ReactMouseEvent<SVGSVGElement>) => {
    e.stopPropagation();
    if (locked || wired) return;
    const hit = nearest(e);
    if (hit >= 0 && display.length > 2) commit(display.filter((_, i) => i !== hit));
  };
  const numVal = (key: string, fallback = 0) => {
    const v = inputs?.[key];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    const raw = n.values[key] ?? spec.inputs.find((p) => p.id === key)?.initial ?? fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? value : fallback;
  };
  const span = numVal('inMax', 1) - numVal('inMin');
  const showMarker =
    span !== 0
      ? clamp((numVal('input') - numVal('inMin')) / span, 0, 1)
      : clamp(numVal('input'), 0, 1);
  return (
    <Shell
      kind={n.kind}
      label={`${curve.length} points`}
      hint={wired ? 'Wired curve points — disconnect to edit here' : 'Click to add · drag points · double-click deletes'}
      locked={locked || wired}
      onClear={() =>
        edit((t) => {
          t.values.curve = formatCurve(DEFAULT_CURVE);
        })
      }
    >
      <svg
        ref={ref}
        viewBox="0 -1 1 1"
        preserveAspectRatio="none"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={onDouble}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((g) => (
          <g key={g}>
            <line x1={g} y1={-1} x2={g} y2={0} className={s.grid} />
            <line x1={0} y1={-g} x2={1} y2={-g} className={s.grid} />
          </g>
        ))}
        <line x1={0} y1={0} x2={1} y2={-1} className={s.ref} />
        <path d={pathD(samples, false)} className={s.line} />
        {showMarker !== null && (
          <line x1={showMarker} y1={-1} x2={showMarker} y2={0} className={s.marker} />
        )}
        {display.map((p, i) => (
          <circle key={i} cx={p.x} cy={-p.y} r={0.032} className={cx(s.handle, i === drag && s.handleHot)} />
        ))}
      </svg>
    </Shell>
  );
}

export function SketchEditor(props: FieldProps) {
  const kind = props.n.kind;
  if (kind === 'drawCanvas') return <CanvasPad {...props} />;
  if (kind === 'curveGraph') return <CurvePad {...props} />;
  return <PointsPad {...props} />;
}
