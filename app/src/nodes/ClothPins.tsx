import { stageDown } from '@/app/canvas';
import { $ } from '@/app/dom';
import { overlays } from '@/app/overlays';
import { graphEdit } from '@/commands/nodes';
import { Icon, tip } from '@/components/controls';
import { objectMatrix, paintPreview, sceneSize } from '@/engine/compositor';
import { clamp } from '@/model/math';
import type { Point, Scene } from '@/model/types';
import { patchUI, readUI, useEditor } from '@/state/editor';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { atPin, pinAt } from './clothMesh';
import { pointBounds } from './contours';
import { MAX_PINS, type GraphLayer } from './graph';
import type { ClothSurface, GraphNode } from './types';
import s from './ClothPins.module.css';

interface PinsProps {
  n: GraphNode;
  mesh: ClothSurface;
  group: GraphLayer;
  sc: Scene;
  frame: number;
  done: () => void;
}
const project = (m: DOMMatrix, [x, y]: Point): Point => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
interface Edit {
  pointer: number;
  index: number;
  x: number;
  y: number;
  point?: Point;
}
/** Picking uses the actual preview rectangle, not the reduced render buffer.
 * The same matrix handles camera shake, nested groups, rotation, zoom and pan. */
export function ClothPins({ n, mesh, sc, group, frame, done }: PinsProps) {
  const stage = $('stage'),
    preview = $('preview');
  const zoom = useEditor((st) => st.ui.canvasZoom),
    panX = useEditor((st) => st.ui.panX),
    panY = useEditor((st) => st.ui.panY);
  const [matrix, setMatrix] = useState<DOMMatrix>();
  const [edit, setEdit] = useState<Edit>();
  const [active, choose] = useState<number>();
  const touch = useRef<{ id: number; x: number; y: number }>(undefined);
  const [notice, status] = useState('');
  const [magnified, magnify] = useState(false);
  const original = useRef<{ panX: number; panY: number; canvasZoom: number }>(undefined);
  const pins = n.pins ?? [];
  const m = useMemo(() => objectMatrix(group, frame, sc), [group, frame, sc]);
  function current() {
    const r = preview.getBoundingClientRect(),
      box = stage.getBoundingClientRect();
    return new DOMMatrix()
      .translate(r.left - box.left, r.top - box.top)
      .scale(r.width / sc.w, r.height / sc.h)
      .multiply(m);
  }
  useLayoutEffect(() => {
    const sync = () => setMatrix(current());
    const resize = new ResizeObserver(sync);
    resize.observe(stage);
    resize.observe(preview);
    sync();
    return () => resize.disconnect();
  }, [stage, preview, sc, m, zoom, panX, panY]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => status(''), 2100);
    return () => clearTimeout(timer);
  }, [notice]);
  function updateView(next: { panX: number; panY: number; canvasZoom: number }) {
    patchUI(next);
    if ($('stage')?.offsetWidth) {
      sceneSize();
      paintPreview();
    }
  }
  function restore() {
    if (original.current) updateView(original.current);
    original.current = undefined;
  }
  useEffect(() => () => restore(), []);
  function fit() {
    if (original.current) {
      restore();
      magnify(false);
      return;
    }
    const { panX, panY, canvasZoom, fitScale } = readUI();
    original.current = { panX, panY, canvasZoom };
    const [x, y, w, h] = pointBounds(mesh.rest.map((p) => project(m, p)));
    const z = clamp(
      Math.min((stage.clientWidth - 50) / w, (stage.clientHeight - 74) / h) / fitScale,
      0.17,
      9
    );
    updateView({
      canvasZoom: z,
      panX: (sc.w / 2 - x - w / 2) * z * fitScale,
      panY: 17 + (sc.h / 2 - y - h / 2) * z * fitScale,
    });
    magnify(true);
  }
  function save(next: Point[]) {
    graphEdit(group.id, (g) => {
      const target = g.nodes.find((t) => t.id === n.id && t.kind === 'cloth');
      if (!target) return;
      target.values.pin = 'Custom';
      target.pins = next;
    });
  }
  function remove(i?: number) {
    if (i === undefined || !pins[i]) return;
    save(pins.filter((_, j) => j !== i));
    choose(undefined);
    setEdit(undefined);
    status('');
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        overlays().dialog ||
        overlays().menu ||
        e.defaultPrevented ||
        (e.target instanceof Element && e.target.closest('input,select,textarea'))
      )
        return;
      if (!['Escape', 'Delete', 'Backspace'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') done();
      else if (!e.repeat) remove(active);
    }
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });
  const local = (x: number, y: number): Point => {
    const r = stage.getBoundingClientRect();
    return [x - r.left, y - r.top];
  };
  function nearest(x: number, y: number, radius: number) {
    const [px, py] = local(x, y),
      transform = current();
    let best = radius,
      id = -1;
    for (let i = 0; i < pins.length; i++) {
      const [u, v] = project(transform, atPin(mesh.box, pins[i])),
        d = Math.hypot(u - px, v - py);
      if (d < best) {
        best = d;
        id = i;
      }
    }
    return id;
  }
  function pick(e: PointerEvent) {
    const p = local(e.clientX, e.clientY);
    if (p[0] < 0 || p[1] < 0 || p[0] > stage.clientWidth || p[1] > stage.clientHeight) return;
    const [x, y] = project(current().inverse(), p);
    return pinAt(mesh.contour, x, y);
  }
  function start(e: PointerEvent<SVGSVGElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (edit || !e.isPrimary) return;
    if (e.button === 1) return stageDown(e.nativeEvent);
    if (e.button !== 0) return;
    const index = nearest(e.clientX, e.clientY, e.pointerType === 'touch' ? 14 : 9);
    if (index >= 0 && e.altKey) return remove(index);
    const point = pick(e);
    if (index < 0 && !point) {
      status('Outside cloth contour');
      return;
    }
    if (index < 0 && pins.length >= MAX_PINS) {
      status(`Limit: ${MAX_PINS} pins`);
      return;
    }
    status('');
    choose(index < 0 ? undefined : index);
    e.currentTarget.setPointerCapture(e.pointerId);
    setEdit({
      pointer: e.pointerId,
      index,
      x: e.clientX,
      y: e.clientY,
      point: index >= 0 ? pins[index] : point,
    });
  }
  function finish(e: PointerEvent) {
    if (!edit || edit.pointer !== e.pointerId) return;
    const { index, x, y } = edit;
    setEdit(undefined);
    if (index >= 0 && Math.hypot(x - e.clientX, y - e.clientY) < 2) return;
    const point = pick(e);
    if (!point) {
      status('Outside cloth contour');
      return;
    }
    const next = pins.slice();
    const at = index < 0 ? next.length : index;
    if (next.some(([u, v], i) => i !== at && Math.hypot(u - point[0], v - point[1]) < 1e-6)) {
      status('Pin already here');
      return;
    }
    next[at] = point;
    save(next);
    choose(at);
    status('');
  }
  // A mobile browser can suppress the first synthesized click after a drag.
  // Activate on a short touch release; never also run the synthesized click.
  // Mouse, pen and keyboard keep their normal native button activation.
  function action(run: () => void) {
    return {
      onPointerDown(e: PointerEvent) {
        touch.current =
          e.pointerType === 'touch' && e.isPrimary
            ? { id: e.pointerId, x: e.clientX, y: e.clientY }
            : undefined;
      },
      onPointerUp(e: PointerEvent) {
        const down = touch.current;
        if (down?.id === e.pointerId && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12) run();
      },
      onClick(e: MouseEvent) {
        if (!touch.current || !e.detail) run();
      },
    };
  }
  const paths = useMemo(() => {
    const outline = mesh.contour.paths.map((p) => 'M' + p.points.join('L') + 'Z').join('');
    let wires = '';
    const { faces, rest } = mesh;
    for (let i = 0; i < faces.length; i += 3)
      wires += `M${rest[faces[i]]}L${rest[faces[i + 1]]}L${rest[faces[i + 2]]}Z`;
    return { outline, wires };
  }, [mesh]);
  const shown = pins.slice();
  if (edit?.point) shown[edit.index < 0 ? pins.length : edit.index] = edit.point;
  const message = edit && !edit.point ? 'Outside cloth contour' : notice;
  const valid = matrix && Number.isFinite(matrix.inverse().a);
  const hint = n.values.pin === 'Custom' ? 'Click to add · Drag to move' : 'First pick replaces anchors';
  return createPortal(
    <div
      className={s.picker}
      id="cloth-picker"
      data-cloth={n.id}
      onContextMenu={(e) => {
        e.stopPropagation();
        e.preventDefault();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <svg
        role="group"
        aria-label="Cloth pin viewport"
        className={s.target}
        data-drag={edit ? (edit.point ? 'valid' : 'invalid') : undefined}
        onPointerDown={start}
        onPointerMove={(e) => {
          if (edit && edit.pointer === e.pointerId) setEdit({ ...edit, point: pick(e) });
        }}
        onPointerUp={finish}
        onPointerCancel={() => setEdit(undefined)}
        onLostPointerCapture={() => setEdit(undefined)}
        onContextMenu={(e) => {
          if ('pointerType' in e.nativeEvent && e.nativeEvent.pointerType === 'touch') return;
          const i = nearest(e.clientX, e.clientY, 13);
          if (i >= 0) remove(i);
        }}
      >
        {valid && (
          <>
            <g transform={matrix.toString()} pointerEvents="none">
              <path
                data-cloth-contour
                pointerEvents="fill"
                d={paths.outline}
                fill="#112c49"
                fillOpacity={0.56}
                fillRule={mesh.contour.paths[0].paint?.fillRule ?? 'nonzero'}
                stroke="#0e2339"
                strokeWidth={4}
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={paths.wires}
                stroke="#85d4ff"
                strokeOpacity={0.38}
                strokeWidth={0.8}
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={paths.outline}
                stroke="#84ecff"
                strokeWidth={1.6}
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
            </g>
            {shown.map((p, i) => {
              const [x, y] = project(matrix, atPin(mesh.box, p));
              const highlight = edit
                ? edit.index === i || (edit.index < 0 && pins.length === i)
                : active === i;
              const ignored = mesh.ignored.includes(i) && !highlight;
              return (
                <g
                  key={i}
                  transform={`translate(${x} ${y})`}
                  data-cloth-pin={i}
                  data-active={highlight || undefined}
                  className={s.pin}
                  aria-label={`Pin ${i + 1}`}
                >
                  <circle r="10" fill="transparent" />
                  <circle
                    r={highlight ? 7.5 : 6}
                    stroke="#0b1525"
                    strokeWidth="2.5"
                    fill={ignored ? '#eb5574' : highlight ? '#ff8a50' : '#ffffff'}
                  />
                  <circle r={highlight ? 3 : 2.7} fill={highlight ? '#fff' : '#226791'} />
                </g>
              );
            })}
          </>
        )}
      </svg>
      <div className={s.tools} onPointerDown={(e) => e.stopPropagation()}>
        <Icon name="Pin" size={14} />
        <strong>
          {pins.length}
          <span> {pins.length === 1 ? 'pin' : 'pins'}</span>
        </strong>
        <span role="status" data-invalid={!!message || undefined}>
          {!valid ? 'Check group scale' : message || hint}
        </span>
        <button
          type="button"
          disabled={active === undefined || !pins[active]}
          {...action(() => remove(active))}
          {...tip('Remove selected pin|Del')}
        >
          <Icon name="Trash2" size={14} />
        </button>
        <button type="button" {...action(fit)} {...tip(magnified ? 'Restore view' : 'Fit cloth')}>
          <Icon name={magnified ? 'ZoomOut' : 'Scan'} size={15} />
        </button>
        <button type="button" {...action(done)} {...tip('Finish pin editing|Esc')}>
          Done
        </button>
      </div>
    </div>,
    stage
  );
}
