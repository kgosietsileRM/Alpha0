import { graphDocument } from '@/commands/nodes';
import { useWindowFrame } from '@/components/WindowFrame';
import type { ReactNode, RefObject } from 'react';
import { settings } from '@/studio/settings';
import { useState, useRef, useEffect, useMemo, useLayoutEffect, type PointerEvent } from 'react';
import { cx, Icon, tip } from '@/components/controls';
import { gesture } from '@/app/gesture';
import { paintPicture, paintPreview } from '@/engine/compositor';
import { editor, useEditor, selectScene } from '@/state/editor';
import { begin, commit } from '@/state/history';

import { dist, simplify } from '@/ink/curves';
import { resample } from '@/art/geometry';
import { clamp } from '@/model/math';
import type { Point } from '@/model/types';
import type { GraphLayer } from '../graph';
import type { GraphNode, NodeGraph, Picture, Port, Signals, Wire } from '../types';
import { activePaintPort } from '../appearance';
import { objectSignal } from '../fields';
import { catalog } from '../catalog';
import { drawingSpec } from './catalog';
import { handleModel, pointList, type Grip } from './handles';
import { pictureOf } from './flow';
import s from './Preview.module.css';

interface ViewProps {
  n: GraphNode;
  group: GraphLayer;
  outputs?: Signals;
  inputs?: Signals;
  issue?: string;
}
function picture(v: Signals[string]): Picture | undefined {
  const g = objectSignal(v, 'geometry');
  return g ? pictureOf(g) : objectSignal(v, 'image');
}
function usePicture({ outputs, inputs, n }: ViewProps, key: string) {
  return useMemo(() => {
    if (n.muted) return;
    if (key) return picture(outputs?.[key]);
    // Read-only probes show their source. A ruler can preview its segment
    // without turning a numeric output into a new, routable drawing.
    return (
      picture(outputs?.image) ??
      picture(outputs?.mask) ??
      picture(outputs?.geometry) ??
      picture(inputs?.image) ??
      picture(inputs?.geometry) ??
      (n.kind === 'drawMeasure'
        ? pictureOf({
            type: 'geometry',
            paths: [
              {
                points: [
                  [Number(inputs?.x ?? 0), Number(inputs?.y ?? 0)],
                  [Number(inputs?.endX ?? 0), Number(inputs?.endY ?? 0)],
                ],
                closed: false,
                paint: { stroke: '#ffd28d', width: 6 },
              },
            ],
          })
        : undefined)
    );
  }, [outputs, inputs, n, key]);
}

/** Paint one socket, never the scene or the selection overlay. Thumbnails
 * outside the visible editor don't need pixel filters on every playhead tick. */
function Canvas({
  image,
  group,
  large = false,
  thumb = false,
}: {
  image: Picture;
  group: GraphLayer;
  large?: boolean;
  thumb?: boolean;
}) {
  const sc = useEditor(selectScene),
    f = useEditor((st) => st.ui.frame);
  const ref = useRef<HTMLCanvasElement>(null),
    [visible, show] = useState(!thumb);
  const scale = Math.min(1, (large ? 1550 : thumb ? 384 : 690) / Math.max(sc.w, sc.h));
  const w = Math.max(1, Math.round(sc.w * scale)),
    h = Math.max(1, Math.round(sc.h * scale));
  useEffect(() => {
    if (!thumb || !ref.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      show(true);
      return;
    }
    // Fit can move a new card from outside to inside the canvas before
    // the first notification. A batch can contain both states for this
    // target; using the first one would leave its preview permanently blank.
    const observer = new IntersectionObserver((events) => show(events[events.length - 1].isIntersecting));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [thumb]);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!visible || !c) return;
    c.getContext('2d', { willReadFrequently: true })!.clearRect(0, 0, w, h);
    paintPicture(c, image, group, sc, f, { proof: true }, true);
  }, [visible, sc, f, group, w, h, image]);
  return (
    <canvas
      ref={ref}
      width={w}
      height={h}
      aria-label="Drawing preview"
      data-drawing-preview={thumb ? 'card' : large ? 'expanded' : 'inspector'}
    />
  );
}
export function Thumbnail(props: ViewProps & { open?: () => void }) {
  const { group, issue, open, n, outputs } = props;
  const image = usePicture(props, '');
  const content = image ? (
    <>
      <Canvas image={image} group={group} thumb />
      {typeof outputs?.color === 'string' && <i style={{ backgroundColor: outputs.color }} />}
    </>
  ) : (
    <span>{n.muted ? 'Muted' : issue || 'Connect a source'}</span>
  );
  if (!open)
    return (
      <span className={s.thumb} data-card-preview="">
        {content}
      </span>
    );
  return (
    <button
      className={s.thumb}
      data-card-preview=""
      type="button"
      onClick={open}
      {...tip(issue || 'Edit preview in Node Properties')}
      aria-label={'Inspect ' + catalog[n.kind].title + ' drawing'}
    >
      {content}
      <span className={s.expand}>
        <Icon name="Expand" size={12} />
      </span>
    </button>
  );
}

/** A tool may already feed an output through several other tools. Follow
 * this socket, not just the card, so inspecting a routed path never adds a
 * second copy of the artwork. A File Output is not a scene destination. */
function destination(graph: NodeGraph, source: GraphNode, port: string) {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const edges = new Map<string, Wire[]>();
  for (const wire of graph.links) {
    const list = edges.get(wire.from);
    if (list) list.push(wire);
    else edges.set(wire.from, [wire]);
  }
  const seen = new Set([source.id]);
  const queue = [source];
  for (const current of queue) {
    for (const w of edges.get(current.id) ?? []) {
      if (current === source && w.output !== port) continue;
      const target = nodes.get(w.to);
      if (!target || seen.has(target.id) || !activePaintPort(target, w.input)) continue;
      seen.add(target.id);
      const def = catalog[target.kind];
      if (
        (def.category === 'Output' && target.kind !== 'viewer') ||
        ['set3D', 'writeBone'].includes(target.kind) ||
        (['render3D', 'fluidOut', 'volumeOut'].includes(target.kind) && target.values.route !== 'Image only')
      )
        return target;
      if (!target.muted) queue.push(target);
    }
  }
}

/** A native dialog stays inside the node tree so live handles and routing
 * don't break when the graph is moved from its dock to a floating panel. */
function DrawingWindow({
  dialog,
  close,
  children,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  close: () => void;
  children: ReactNode;
}) {
  const frame = useWindowFrame(dialog, 'Drawing preview', { width: 1180, minWidth: 350, minHeight: 285 });
  return (
    <dialog
      ref={dialog}
      className={s.dialog}
      aria-label="Drawing preview"
      aria-modal="true"
      {...frame.attributes}
      onCancel={(e) => {
        if (!settings().escapeDialog) e.preventDefault();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        frame.shortcut(e);
      }}
      onClose={close}
      onClick={(e) => {
        if (e.target === dialog.current && settings().outside) dialog.current.close();
      }}
    >
      <div className={s.title} {...frame.handle}>
        <Icon name="PencilRuler" size={16} />
        <strong>Drawing preview</strong>
        {frame.buttons}
        <button
          type="button"
          className="btn"
          {...tip('Close expanded drawing')}
          onClick={() => dialog.current?.close()}
        >
          <Icon name="X" size={16} />
        </button>
      </div>
      <div className={s.body}>{children}</div>
      {frame.corner}
    </dialog>
  );
}
export function DrawingPreview(
  props: ViewProps & { onRoute: (n: GraphNode, p: Port) => void; onChoose: (n: GraphNode) => void }
) {
  const { group, n, inputs, issue } = props,
    spec = drawingSpec(n.kind)!;
  const sc = useEditor(selectScene);
  const [key, setKey] = useState(''),
    [expanded, setExpanded] = useState(false),
    [sketch, setSketch] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const tabs = spec.outputs.filter((p) => p.type === 'image' || p.type === 'geometry');
  const { links } = group.nodeGraph;
  const wired = (p: Port) => links.some((l) => l.from === n.id && l.output === p.id);
  const photo = tabs.find((p) => p.id === 'image');
  const active =
    tabs.find((p) => p.id === key) ?? (photo && wired(photo) ? photo : tabs.find(wired)) ?? photo ?? tabs[0];
  const image = usePicture(props, active?.id ?? '');
  const connected = (id: string) => links.some((w) => w.to === n.id && w.input === id);
  const handles = handleModel(n, inputs ?? {}, connected);
  const route = useMemo(
    () => active && destination(group.nodeGraph, n, active.id),
    [group.nodeGraph, n, active]
  );
  const label = route
    ? catalog[route.kind].title
    : active?.type === 'geometry'
      ? 'Geometry Output'
      : 'Image Output';
  const status = group.nodeGraph.disabled
    ? 'Graph bypassed'
    : route?.muted
      ? 'Output muted'
      : !route
        ? links.some((l) => l.from === n.id)
          ? 'Socket not routed to scene'
          : 'No output connected'
        : '';
  const sketching = sketch && handles.sketch && !group.lock;
  const show = handles.grips.length > 0 && !sketching;
  useLayoutEffect(() => {
    if (expanded) dialog.current?.showModal();
  }, [expanded]);
  function drag(event: PointerEvent<HTMLElement>, grip?: Grip) {
    if (event.button !== 0 || group.lock || grip?.locked || (!grip && !sketching)) return;
    const target = graphDocument(group.id)?.nodeGraph.nodes.find((t) => t.id === n.id);
    if (!target) return;
    event.stopPropagation();
    event.preventDefault();
    const box = (event.currentTarget.closest('[data-drawing-stage]') as HTMLElement).getBoundingClientRect();
    const at = (e: globalThis.PointerEvent): Point => [
      sc.w * ((e.clientX - box.left) / box.width - 0.5),
      sc.h * ((e.clientY - box.top) / box.height - 0.5),
    ];
    const points = [handles.local(at(event.nativeEvent))];
    const first = at(event.nativeEvent);
    let editing = false;
    function apply(e: globalThis.PointerEvent) {
      const p = at(e);
      if (grip)
        Object.assign(target!.values, grip.move([grip.p[0] + p[0] - first[0], grip.p[1] + p[1] - first[1]]));
      else {
        const v = handles.local(p);
        if (dist(v, points.at(-1)!) >= 0.75) points.push(v);
        if (points.length > 800) points.splice(0, points.length, ...resample(points, 320));
        if (points.length >= (handles.loop ? 3 : 2)) {
          const smooth = simplify(points, Math.max(0.5, (sc.w / box.width) * 0.6));
          const result = smooth.length > 180 ? resample(smooth, 180) : smooth;
          if (result.length >= (handles.loop ? 3 : 2))
            target!.values.points = pointList(result).slice(0, 4096);
        }
      }
    }
    gesture(
      event.nativeEvent,
      (_dx, _dy, e, start) => {
        if (start) {
          begin();
          editing = true;
        }
        apply(e);
        paintPreview(true);
      },
      (did, e) => {
        if (!did) return;
        apply(e);
        commit();
        setSketch(false);
      },
      grip ? 'grabbing' : 'crosshair',
      2,
      () => {
        if (editing) {
          editor().cancelEdit();
          paintPreview(true);
        }
      }
    );
  }
  function stage(large: boolean) {
    const ratio = sc.w / sc.h,
      maxHeight = large ? '100cqh' : '185px';
    return (
      <div className={s.frame}>
        <div
          data-drawing-stage
          className={cx(s.field, sketching && s.sketch)}
          style={{ aspectRatio: `${sc.w} / ${sc.h}`, width: `min(100%,calc(${maxHeight} * ${ratio}))` }}
          onPointerDown={(e) => drag(e)}
        >
          {image ? (
            <Canvas image={image} group={group} large={large} />
          ) : (
            <span>{n.muted ? 'Muted' : issue ? 'Check inputs' : `No ${active?.title || 'preview'}`}</span>
          )}
          {image && show && (
            <>
              <svg viewBox={`0 0 ${sc.w} ${sc.h}`} preserveAspectRatio="none" aria-hidden="true">
                {handles.grips.map(
                  (g) =>
                    g.base && (
                      <line
                        key={g.label}
                        x1={g.p[0] + sc.w / 2}
                        y1={g.p[1] + sc.h / 2}
                        x2={g.base[0] + sc.w / 2}
                        y2={g.base[1] + sc.h / 2}
                        vectorEffect="non-scaling-stroke"
                      />
                    )
                )}
              </svg>
              {handles.grips.map((g) => (
                <button
                  type="button"
                  key={g.label}
                  data-grip={g.label}
                  tabIndex={-1}
                  className={s.grip}
                  disabled={group.lock || g.locked}
                  onPointerDown={(e) => drag(e, g)}
                  title={`${g.label} · ${g.locked ? 'Wired' : g.p.map(Math.round).join(', ')}`}
                  aria-label={`Drag ${g.label}`}
                  style={{
                    left: clamp((g.p[0] / sc.w + 0.5) * 100, 1, 99) + '%',
                    top: clamp((g.p[1] / sc.h + 0.5) * 100, 1, 99) + '%',
                  }}
                />
              ))}
            </>
          )}
        </div>
      </div>
    );
  }
  const tabsRow = (
    <div className={s.top}>
      <strong>{expanded ? spec.title : 'Preview'}</strong>
      {tabs.length > 1 && (
        <select
          aria-label="Preview socket"
          value={active.id}
          onChange={(e) => {
            setKey(e.target.value);
            e.currentTarget.blur();
          }}
        >
          {tabs.map((p) => (
            <option value={p.id} key={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      )}
      {handles.sketch && !group.lock && (
        <button
          type="button"
          aria-label="Sketch path in preview"
          aria-pressed={sketching}
          title="Sketch a new path"
          onClick={() => setSketch(!sketch)}
        >
          <Icon name="Pencil" size={14} />
        </button>
      )}
      {!expanded && (
        <button type="button" aria-label="Expand drawing preview" onClick={() => setExpanded(true)}>
          <Icon name="Maximize2" size={14} />
        </button>
      )}
    </div>
  );
  const hint = sketching
    ? 'Draw a new path here'
    : show && !group.lock
      ? 'Drag the handles to edit'
      : 'Graph pixels · centered origin';
  return (
    <div className={s.preview} data-drawing-inspector>
      {expanded ? (
        <DrawingWindow dialog={dialog} close={() => setExpanded(false)}>
          {tabsRow}
          {stage(true)}
          <p>{hint}</p>
        </DrawingWindow>
      ) : (
        <>
          {tabsRow}
          {stage(false)}
        </>
      )}
      {!expanded && status && image && active && <p className={s.isolated}>Preview only · {status}</p>}
      {active ? (
        <button
          className={s.route}
          data-drawing-route={active.id}
          type="button"
          disabled={!route && (group.lock || !image)}
          onClick={() => (route ? props.onChoose(route) : props.onRoute(n, active))}
        >
          <Icon name={route ? 'ArrowUpRight' : 'Link2'} size={13} />
          {route ? 'Inspect' : 'Connect'} {label}
        </button>
      ) : null}
    </div>
  );
}
