import { stagePoint } from '@/app/canvas';
import { graphEdit } from '@/commands/nodes';
import { sceneFrame } from './runtime';
import { clamp } from '@/model/math';
import type { Scene } from '@/model/types';
import { useSpace } from '@/space/Viewports';
import { readUI, selectScene, useEditor } from '@/state/editor';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Icon, tip } from '@/components/controls';
import { specFor } from './catalog';
import { isGraph, type GraphLayer } from './graph';
import type { GraphNode, Signals } from './types';
import s from './StageGizmos.module.css';
import { LiveRange } from '@/components/LiveFields';

const POINT_KINDS = new Set(['gizmoXY', 'gizmoXYZ', 'gizmoTransform']);
const BAR_KINDS = new Set(['gizmoDial', 'gizmoLinear']);

interface GizmoRef {
  owner: GraphLayer;
  node: GraphNode;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

function num(node: GraphNode, key: string, fallback = 0) {
  const v = Number(node.values[key] ?? specFor(node).inputs.find((p) => p.id === key)?.initial ?? fallback);
  return Number.isFinite(v) ? v : fallback;
}

/** Gizmo nodes from every graph in the active scene. The stage is the shared
 * canvas, so posing works wherever the gizmo's graph lives. */
function collect(sc: Scene, kinds: Set<string>): GizmoRef[] {
  const out: GizmoRef[] = [];
  for (const layer of sc.layers) {
    if (!isGraph(layer)) continue;
    for (const node of layer.nodeGraph.nodes)
      if (kinds.has(node.kind)) out.push({ owner: layer, node });
  }
  return out;
}

/** Writes go to the key at the current frame when the channel is keyframed,
 * so dragging a handle on stage animates the gizmo in place. */
function setValues(owner: string, id: string, patch: Record<string, number>) {
  graphEdit(owner, (g) => {
    const t = g.nodes.find((n) => n.id === id);
    if (!t) return;
    const f = readUI().frame;
    for (const [k, v] of Object.entries(patch)) {
      if (t.keys?.[k]?.length) {
        const cur = t.keys[k]!.filter((q) => q.f !== f);
        cur.push({ f, v, e: 'Ease In Out' });
        cur.sort((a, b) => a.f - b.f);
        t.keys = { ...t.keys, [k]: cur };
      } else t.values[k] = v;
    }
  });
}

/** Effective evaluated value at the current frame (wired, keyframed or
 * static), falling back to the stored value. */
function effOf(signal: Signals | undefined, node: GraphNode, key: string, fallback = 0) {
  const v = signal?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : num(node, key, fallback);
}

function wired(ref: GizmoRef, input: string) {
  return ref.owner.nodeGraph.links.some((w) => w.to === ref.node.id && w.input === input);
}

/** Draggable canvas points for XY / XYZ / Transform gizmos. The handle sits
 * at the node's X/Y in scene coordinates inside the paper, so it tracks
 * zoom, pan and view rotation with the artwork. */
function PointGizmo({ gizmo, sc, signal }: { gizmo: GizmoRef; sc: Scene; signal?: Signals }) {
  const { owner, node } = gizmo,
    spec = specFor(node),
    title = node.label || spec.title,
    x = effOf(signal, node, 'x'),
    y = effOf(signal, node, 'y'),
    locked = !!owner.lock,
    canDrag = !locked && !wired(gizmo, 'x') && !wired(gizmo, 'y');
  const put = (e: ReactPointerEvent<HTMLElement>) => {
    const p = stagePoint(e.nativeEvent);
    setValues(owner.id, node.id, { x: round1(p.x), y: round1(p.y) });
  };
  return (
    <div
      className={s.point}
      style={{ left: `${(x / sc.w) * 100}%`, top: `${(y / sc.h) * 100}%` }}
      data-stage-gizmo={node.kind}
    >
      <span className={s.tag}>
        {title}{' '}
        <small>
          {round1(x)}, {round1(y)}
          {node.kind === 'gizmoXYZ' ? `, ${round1(effOf(signal, node, 'z'))}` : ''}
        </small>
      </span>
      <button
        type="button"
        className={s.handle}
        disabled={!canDrag}
        {...tip(
          canDrag
            ? `Drag to pose ${title}`
            : wired(gizmo, 'x') || wired(gizmo, 'y')
              ? `${title} position is wired`
              : `${title} graph is locked`
        )}
        onPointerDown={(e) => {
          if (!canDrag) return;
          e.stopPropagation();
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          put(e);
        }}
        onPointerMove={(e) => {
          if (canDrag && e.buttons) put(e);
        }}
      >
        <i />
      </button>
      {node.kind === 'gizmoXYZ' && (
        <label className={s.mini} onPointerDown={(e) => e.stopPropagation()}>
          Z
          <LiveRange
            className={s.fieldRange}
            min={-100}
            max={100}
            step={0.5}
            value={effOf(signal, node, 'z')}
            disabled={locked || wired(gizmo, 'z')}
            ariaLabel={`${title} Z`}
            set={(v) => setValues(owner.id, node.id, { z: v })}
          />
        </label>
      )}
      {node.kind === 'gizmoTransform' && (
        <div className={s.mini} onPointerDown={(e) => e.stopPropagation()}>
          <label>
            Angle
            <LiveRange
              className={s.fieldRange}
              min={-180}
              max={180}
              step={1}
              value={effOf(signal, node, 'angle')}
              disabled={locked || wired(gizmo, 'angle')}
              ariaLabel={`${title} angle`}
              set={(v) => setValues(owner.id, node.id, { angle: v })}
            />
          </label>
          <label>
            Scale
            <LiveRange
              className={s.fieldRange}
              min={0.05}
              max={3}
              step={0.01}
              value={effOf(signal, node, 'scale', 1)}
              disabled={locked || wired(gizmo, 'scale')}
              ariaLabel={`${title} scale`}
              set={(v) => setValues(owner.id, node.id, { scale: v })}
            />
          </label>
        </div>
      )}
    </div>
  );
}

function BarGizmo({ gizmo, signal }: { gizmo: GizmoRef; signal?: Signals }) {
  const { owner, node } = gizmo,
    spec = specFor(node),
    title = node.label || spec.title,
    locked = !!owner.lock,
    canDrag = !locked && !wired(gizmo, 'value'),
    lo = Math.min(num(node, 'min'), num(node, 'max')),
    hi = Math.max(num(node, 'min'), num(node, 'max')),
    value = effOf(signal, node, 'value'),
    frac = hi > lo ? clamp((value - lo) / (hi - lo), 0, 1) : 0,
    set = (v: number) => setValues(owner.id, node.id, { value: round1(v) }),
    tipText = canDrag ? `Drag to set ${title}` : wired(gizmo, 'value') ? `${title} value is wired` : `${title} graph is locked`;
  if (node.kind === 'gizmoLinear')
    return (
      <div className={s.chip} data-stage-gizmo={node.kind}>
        <span>
          {title} <small className={s.read}>{round1(value)}</small>
        </span>
        <div
          className={s.track}
          role="slider"
          aria-valuemin={lo}
          aria-valuemax={hi}
          aria-valuenow={round1(value)}
          aria-disabled={!canDrag}
          {...tip(tipText)}
          onPointerDown={(e) => {
            if (!canDrag) return;
            e.stopPropagation();
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            const r = e.currentTarget.getBoundingClientRect();
            set(lo + clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1) * (hi - lo));
          }}
          onPointerMove={(e) => {
            if (!canDrag || !e.buttons) return;
            const r = e.currentTarget.getBoundingClientRect();
            set(lo + clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1) * (hi - lo));
          }}
        >
          <i style={{ left: `${frac * 100}%` }} />
        </div>
      </div>
    );
  return (
    <div className={s.chip} data-stage-gizmo={node.kind}>
      <span>
        {title} <small className={s.read}>{round1(value)}</small>
      </span>
      <div
        className={s.dial}
        role="slider"
        aria-valuemin={lo}
        aria-valuemax={hi}
        aria-valuenow={round1(value)}
        aria-disabled={!canDrag}
        {...tip(tipText)}
        onPointerDown={(e) => {
          if (!canDrag) return;
          e.stopPropagation();
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          const r = e.currentTarget.getBoundingClientRect(),
            nx = (e.clientX - (r.left + r.width / 2)) / Math.max(1, r.width / 2),
            ny = (r.top + r.height / 2 - e.clientY) / Math.max(1, r.height / 2),
            a = clamp((Math.atan2(nx, ny) * 180) / Math.PI, -135, 135);
          set(lo + ((a + 135) / 270) * (hi - lo));
        }}
        onPointerMove={(e) => {
          if (!canDrag || !e.buttons) return;
          const r = e.currentTarget.getBoundingClientRect(),
            nx = (e.clientX - (r.left + r.width / 2)) / Math.max(1, r.width / 2),
            ny = (r.top + r.height / 2 - e.clientY) / Math.max(1, r.height / 2),
            a = clamp((Math.atan2(nx, ny) * 180) / Math.PI, -135, 135);
          set(lo + ((a + 135) / 270) * (hi - lo));
        }}
      >
        <i style={{ transform: `rotate(${-135 + frac * 270}deg)` }} />
      </div>
    </div>
  );
}

/** Point gizmos inside the paper, positioned in scene coordinates. */
export function StageGizmoPoints() {
  const space = useSpace(),
    sc = useEditor(selectScene),
    gizmos = collect(sc, POINT_KINDS),
    frame = useEditor((st) => st.ui.frame),
    evaluated = sceneFrame(sc, frame);
  if (space || !gizmos.length) return null;
  return (
    <>
      {gizmos.map((gizmo) => (
        <PointGizmo
          key={gizmo.owner.id + ':' + gizmo.node.id}
          gizmo={gizmo}
          sc={sc}
          signal={evaluated.graphs.get(gizmo.owner.id)?.values.get(gizmo.node.id)}
        />
      ))}
    </>
  );
}

/** Dial and linear gizmos have no canvas position, so they dock in a bar at
 * the foot of the stage instead of floating over the artwork. */
export function StageGizmoControls() {
  const space = useSpace(),
    sc = useEditor(selectScene),
    gizmos = collect(sc, BAR_KINDS),
    frame = useEditor((st) => st.ui.frame),
    evaluated = sceneFrame(sc, frame);
  if (space || !gizmos.length) return null;
  return (
    <div className={s.bar} data-stage-gizmos="">
      <Icon name="Gauge" size={14} />
      {gizmos.map((gizmo) => (
        <BarGizmo
          key={gizmo.owner.id + ':' + gizmo.node.id}
          gizmo={gizmo}
          signal={evaluated.graphs.get(gizmo.owner.id)?.values.get(gizmo.node.id)}
        />
      ))}
    </div>
  );
}
