import { gesture } from '@/app/gesture';
import { Icon, KeyButton, cmd, cx, styleVars, tip } from '@/components/controls';
import { paintPreview } from '@/engine/compositor';
import { go } from '@/engine/transport';
import { baseValue, curve, keyValue } from '@/model/interpolate';
import { clamp, mix, rnd } from '@/model/math';
import { trackLabel } from '@/model/tracks';
import type { Layer } from '@/model/types';
import { specFor } from '@/nodes/catalog';
import type { GraphNode } from '@/nodes/types';
import { L, clock, cur } from '@/state/access';
import { editor, readUI, selectCurrent, selectScene, useEditor, useView } from '@/state/editor';
import { assertEditable, begin, commit, mutate } from '@/state/history';
import { Fragment, useLayoutEffect, useMemo, type ReactNode } from 'react';
import s from './Graph.module.css';
import { graphColors, graphData, graphDrag } from './geometry';
import { pxAt, useViewport } from './viewport';

function channels(layer: Layer) {
  const common =
    layer.type === 'audio'
      ? ['level', 'pan']
      : layer.type === 'camera'
        ? ['zoom', 'x', 'y', 'rot', 'shake']
        : ['x', 'y', 'rot', 'sx', 'sy', 'opacity'];
  return [...new Set([...common, ...Object.keys(layer.props)])];
}
/** Animatable gizmo ports of the layer's node graph: ports carrying
 * keyframes, plus every gizmo control port even before its first key. */
export interface GizmoChannel {
  node: string;
  port: string;
  label: string;
}
export function gizmoChannels(l: Layer): GizmoChannel[] {
  if (!l.nodeGraph) return [];
  const out: GizmoChannel[] = [];
  for (const n of l.nodeGraph.nodes) {
    const spec = specFor(n);
    const ports = new Set<string>([
      ...Object.keys(n.keys ?? {}),
      ...spec.inputs.filter((p) => p.type.startsWith('gizmo')).map((p) => p.id),
    ]);
    for (const port of ports) {
      const p = spec.inputs.find((x) => x.id === port);
      out.push({ node: n.id, port, label: `${n.label || spec.title} · ${p?.title ?? port}` });
    }
  }
  return out;
}
export const gizmoKey = (c: GizmoChannel) => `gizmo:${c.node}:${c.port}`;
export function parseGizmoKey(k: string): { node: string; port: string } | null {
  if (!k.startsWith('gizmo:')) return null;
  const rest = k.slice(6),
    sep = rest.indexOf(':');
  return sep < 0 ? null : { node: rest.slice(0, sep), port: rest.slice(sep + 1) };
}
function gizmoNode(l: Layer, id: string): GraphNode | undefined {
  return l.nodeGraph?.nodes.find((x) => x.id === id);
}
function gizmoFallback(n: GraphNode, port: string) {
  return Number(n.values[port] ?? specFor(n).inputs.find((p) => p.id === port)?.initial ?? 0);
}
function GizmoReadout({ layer: l, ref: c }: { layer: Layer; ref: GizmoChannel }) {
  const value = useEditor((state) => {
    const n = gizmoNode(l, c.node);
    return n ? rnd(keyValue(n.keys?.[c.port], state.ui.frame, gizmoFallback(n, c.port)), 1) : 0;
  });
  return (
    <b data-graph-value={gizmoKey(c)} className="mono">
      {value}
    </b>
  );
}
export const GIZMO_EASINGS = ['Ease In Out', 'Ease In', 'Ease Out', 'Linear', 'Overshoot', 'Bounce', 'Hold'];
export function nextEasing(current: string | undefined): string {
  const i = GIZMO_EASINGS.indexOf(current ?? 'Ease In Out');
  return GIZMO_EASINGS[(i + 1) % GIZMO_EASINGS.length];
}
function GizmoJump({ layer: l, ref: c, dir }: { layer: Layer; ref: GizmoChannel; dir: 1 | -1 }) {
  const has = useEditor((state) => {
    const n = l.nodeGraph?.nodes.find((x) => x.id === c.node);
    const f = state.ui.frame;
    return (n?.keys?.[c.port] ?? []).some((q) => (dir < 0 ? q.f < f : q.f > f));
  });
  const jump = () => {
    const n = gizmoNode(L(l.id)!, c.node);
    if (!n) return;
    const frames = (n.keys?.[c.port] ?? []).map((q) => q.f).sort((x, y) => x - y);
    const f = readUI().frame;
    const target = dir < 0 ? frames.filter((x) => x < f).at(-1) : frames.find((x) => x > f);
    if (target !== undefined) go(target, false);
  };
  return (
    <button
      type="button"
      className={s.gizmoKey}
      disabled={!has}
      {...tip(dir < 0 ? 'Previous keyframe' : 'Next keyframe')}
      onClick={jump}
    >
      <Icon name={dir < 0 ? 'ChevronLeft' : 'ChevronRight'} size={12} />
    </button>
  );
}
function GizmoKeyButton({ layer: l, ref: c }: { layer: Layer; ref: GizmoChannel }) {
  const at = useEditor((state) => {
    const n = l.nodeGraph?.nodes.find((x) => x.id === c.node);
    return !!n?.keys?.[c.port]?.some((q) => q.f === state.ui.frame);
  });
  const toggle = () => {
    const layer = L(l.id);
    if (!layer?.nodeGraph || !assertEditable(layer)) return;
    const f = readUI().frame;
    mutate(() => {
      const n = gizmoNode(layer, c.node);
      if (!n) return;
      const list = [...(n.keys?.[c.port] ?? [])],
        existing = list.find((q) => q.f === f),
        keys = { ...(n.keys ?? {}) };
      if (existing) {
        const rest = list.filter((q) => q.f !== f);
        if (rest.length) keys[c.port] = rest;
        else {
          delete keys[c.port];
          n.values[c.port] = existing.v;
        }
      } else {
        list.push({
          f,
          v: Math.round(keyValue(n.keys?.[c.port], f, gizmoFallback(n, c.port)) * 10) / 10,
          e: 'Ease In Out',
        });
        list.sort((a, b) => a.f - b.f);
        keys[c.port] = list;
      }
      if (Object.keys(keys).length) n.keys = keys;
      else delete n.keys;
    }, `${c.label} key`);
  };
  return (
    <button
      type="button"
      className={s.gizmoKey}
      aria-pressed={at}
      {...tip(`${c.label} · ${at ? 'Remove' : 'Set'} key at playhead`)}
      onClick={toggle}
    >
      <Icon name="Diamond" size={12} />
    </button>
  );
}
function Readout({ layer, channel }: { layer: Layer; channel: string }) {
  const value = useEditor((state) => rnd(baseValue(layer, channel, state.ui.frame, selectScene(state)), 1));
  return (
    <b data-graph-value={channel} className="mono">
      {value}
    </b>
  );
}
export function GraphChannels() {
  const l = useEditor(selectCurrent);
  const { graph, prop } = useView(({ graph, prop }) => ({ graph, prop }));
  if (!l) return null;
  const order = channels(l);
  const gizmos = gizmoChannels(l);
  const on = graph.channels.filter((k) => order.includes(k) || k.startsWith('gizmo:'));
  return (
    <>
      <div className={s.channelHead}>
        <b>{graph.speed ? 'SPEED' : 'VALUE'} GRAPH</b>
        <button {...cmd('graph-all')}>{on.length > 1 ? 'Isolate' : 'Show animated'}</button>
      </div>
      {order.map((k, i) => (
        <div
          key={k}
          className={cx(s.graphRow, prop === k && s.current)}
          style={styleVars({ '--channel': graphColors[i % graphColors.length] })}
          {...cmd('channel-select', k)}
        >
          <button
            className={cx(s.channel, on.includes(k) && s.visible)}
            {...cmd('channel-toggle', k)}
            aria-pressed={on.includes(k)}
            aria-label={'Toggle ' + trackLabel(l, k, true)}
          >
            <i />
          </button>
          <span>{trackLabel(l, k, true)}</span>
          <Readout layer={l} channel={k} />
          <KeyButton layer={l} channel={k} />
        </div>
      ))}
      {gizmos.map((c, i) => {
        const k = gizmoKey(c);
        return (
          <div
            key={k}
            className={cx(s.graphRow, prop === k && s.current)}
            style={styleVars({ '--channel': graphColors[(order.length + i) % graphColors.length] })}
            {...cmd('channel-select', k)}
          >
            <button
              className={cx(s.channel, on.includes(k) && s.visible)}
              {...cmd('channel-toggle', k)}
              aria-pressed={on.includes(k)}
              aria-label={'Toggle ' + trackLabel(l, k, true)}
            >
              <i />
            </button>
            <span>{c.label}</span>
            <GizmoReadout layer={l} ref={c} />
            <GizmoJump layer={l} ref={c} dir={-1} />
            <GizmoJump layer={l} ref={c} dir={1} />
            <GizmoKeyButton layer={l} ref={c} />
          </div>
        );
      })}
    </>
  );
}
/** Paths are resampled on edits and zoom, never on a change of playhead position. */
export function Graph() {
  const l = useEditor(selectCurrent),
    sc = useEditor(selectScene);
  const { graph: g, prop, keys: selected } = useView(({ graph, prop, keys }) => ({ graph, prop, keys }));
  const axis = useViewport();
  const { width, height } = axis;
  const order = useMemo(() => (l ? channels(l) : []), [l]);
  const plot = useMemo(
    () =>
      l
        ? graphData(
            l,
            g.channels.filter((k) => order.includes(k)),
            height,
            g,
            sc,
            width
          )
        : null,
    [l, order, g, sc, height, width]
  );
  useLayoutEffect(() => {
    graphDrag.geometry = plot?.geometry ?? null;
  }, [plot]);
  if (!l || !plot) return <div className="empty">Select a layer</div>;
  const { data, geometry: dom } = plot;
  const paths: ReactNode[] = [],
    handles: ReactNode[] = [],
    dots: ReactNode[] = [];
  for (const { k, track, samples } of data) {
    const bounds = dom.domains[k];
    if (!bounds) continue;
    const color = graphColors[order.indexOf(k) % graphColors.length];
    const d = samples.map(([f, v], i) => (i ? 'L' : 'M') + rnd(pxAt(f, axis)) + ',' + bounds.y(v)).join('');
    paths.push(
      <g key={k} fill="none">
        <path d={d} stroke={color} strokeWidth={prop === k ? 2.3 : 1.7} />
        <path
          d={d}
          stroke="transparent"
          strokeWidth={11}
          data-curve={k}
          style={{ cursor: 'var(--cur-crosshair,crosshair)' }}
        />
      </g>
    );
    const keys = track?.keys ?? [];
    keys.forEach((a, i) => {
      if (a.f < 0 || a.f >= sc.n) return;
      const b = keys[i + 1],
        x = pxAt(a.f, axis);
      const y = bounds.y(
        g.speed ? ((baseValue(l, k, a.f + 0.04, sc) - baseValue(l, k, a.f, sc)) * sc.fps) / 0.04 : a.v
      );
      const sel = selected.some((t) => t.l === l.id && t.p === k && t.f === a.f);
      if (
        g.handle &&
        !g.speed &&
        b &&
        b.f < sc.n &&
        (prop === k || sel) &&
        !['Hold', 'Linear'].includes(a.e)
      ) {
        const c = curve(a),
          x2 = pxAt(b.f, axis),
          y2 = bounds.y(b.v);
        for (let j = 0; j < 2; j++) {
          const xx = rnd(mix(x, x2, c[j * 2])),
            yy = rnd(mix(y, y2, c[j * 2 + 1])),
            id = `${k}:${i}:${j}`;
          handles.push(
            <g key={id}>
              <path d={`M${j ? x2 : x} ${j ? y2 : y}L${xx} ${yy}`} stroke={color} opacity=".75" />
              <circle cx={xx} cy={yy} r="3.6" fill="#17191c" stroke={color} strokeWidth="1.6" />
              <circle
                data-tangent={id}
                cx={xx}
                cy={yy}
                r="9"
                fill="transparent"
                style={{ cursor: 'var(--cur-move,move)' }}
              />
            </g>
          );
        }
      }
      dots.push(
        <g
          key={`${k}:${i}`}
          transform={`translate(${x},${clamp(y, 4, height - 4)})`}
          data-key={a.f}
          data-props={k}
          {...tip(`${trackLabel(l, k, true)} · ${rnd(a.v)} · ${clock(a.f, sc)}`)}
          className={s.graphKey}
        >
          <rect
            x="-4.6"
            y="-4.6"
            width="9.2"
            height="9.2"
            rx="1.3"
            transform="rotate(45)"
            fill={sel ? 'white' : color}
            stroke={sel ? color : '#141519'}
            strokeWidth="1.6"
          />
          <circle fill="transparent" r="9" />
        </g>
      );
    });
  }
  gizmoChannels(l)
    .filter((c) => g.channels.includes(gizmoKey(c)))
    .forEach((c, gi) => {
      const n = gizmoNode(l, c.node);
      if (!n) return;
      const gtrack = n.keys?.[c.port] ?? [],
        fallback = gizmoFallback(n, c.port),
        k = gizmoKey(c),
        color = graphColors[(order.length + gi) % graphColors.length];
      let mn = Infinity,
        mx = -Infinity;
      for (const q of gtrack) {
        mn = Math.min(mn, q.v);
        mx = Math.max(mx, q.v);
      }
      if (!gtrack.length) {
        mn = Math.min(fallback, 0);
        mx = Math.max(fallback, 1);
      }
      const pad = mx > mn ? (mx - mn) * 0.15 : Math.max(1, Math.abs(mx) * 0.1);
      mn -= pad;
      mx += pad;
      const ymin = height - 30,
        ymax = 27,
        y = (v: number) => rnd(mix(ymin, ymax, (v - mn) / (mx - mn))),
        val = (py: number) => mn + ((ymin - py) * (mx - mn)) / (ymin - ymax);
      const max = Math.max(300, Math.min(2800, Math.floor(width / 3)));
      const d = Array.from({ length: max + 1 }, (_, i) => {
        const f = (i * sc.n) / max;
        return `${i ? 'L' : 'M'}${rnd(pxAt(f, axis))},${y(keyValue(gtrack, f, fallback))}`;
      }).join('');
      const editNode = () => {
        const layer = L(l.id);
        return layer?.nodeGraph && assertEditable(layer)
          ? gizmoNode(layer, c.node)
          : undefined;
      };
      const addKey = (e: React.MouseEvent<SVGPathElement>) => {
        if (!editNode()) return;
        const rect = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
        const f = clamp(Math.round((e.clientX - rect.left - axis.pad) / axis.px), 0, sc.n - 1),
          v = Math.round(val(e.clientY - rect.top) * 100) / 100;
        mutate(() => {
          const node = editNode();
          if (!node || node.keys?.[c.port]?.some((q) => q.f === f)) return;
          const keys = { ...(node.keys ?? {}) },
            list = [...(keys[c.port] ?? [])];
          list.push({ f, v, e: 'Ease In Out' });
          list.sort((a, b) => a.f - b.f);
          keys[c.port] = list;
          node.keys = keys;
        }, `${c.label} key`);
      };
      const deleteKey = (f: number) => {
        mutate(() => {
          const node = editNode();
          if (!node?.keys?.[c.port]) return;
          const keys = { ...node.keys },
            rest = keys[c.port]!.filter((q) => q.f !== f);
          if (rest.length) keys[c.port] = rest;
          else delete keys[c.port];
          if (Object.keys(keys).length) node.keys = keys;
          else delete node.keys;
        });
      };
      const dragKey = (e: React.PointerEvent, q: (typeof gtrack)[number]) => {
        const layer = cur();
        if (!layer?.nodeGraph || !assertEditable(layer)) return;
        e.stopPropagation();
        const rect = (e.currentTarget as SVGGElement).ownerSVGElement!.getBoundingClientRect(),
          prev = gtrack.filter((t) => t.f < q.f).at(-1),
          next = gtrack.find((t) => t.f > q.f);
        gesture(
          e.nativeEvent,
          (_dx, _dy, ev, first) => {
            if (first) begin();
            q.f = clamp(
              Math.round((ev.clientX - rect.left - axis.pad) / axis.px),
              prev ? prev.f + 1 : 0,
              next ? next.f - 1 : sc.n - 1,
            );
            q.v = Math.round(val(ev.clientY - rect.top) * 100) / 100;
            paintPreview(true);
          },
          (did) => {
            if (did) commit();
          },
          'move',
          3,
          () => {
            editor().cancelEdit();
            paintPreview(true);
          },
        );
      };
      paths.push(
        <g key={k} fill="none">
          <path d={d} stroke={color} strokeWidth={prop === k ? 2.3 : 1.7} />
          <path
            d={d}
            stroke="transparent"
            strokeWidth={11}
            data-curve={k}
            onDoubleClick={addKey}
            style={{ cursor: 'var(--cur-crosshair,crosshair)' }}
          />
          <title>{c.label} · Double-click curve to add a key</title>
        </g>,
      );
      gtrack.forEach((q, i) => {
        if (q.f < 0 || q.f >= sc.n) return;
        const x = pxAt(q.f, axis),
          yy = y(q.v);
        dots.push(
          <g
            key={`${k}:${i}`}
            transform={`translate(${x},${clamp(yy, 4, height - 4)})`}
            data-key={q.f}
            data-props={k}
            {...tip(`${c.label} · ${rnd(q.v)} · ${clock(q.f, sc)} · Drag to move · Double-click to delete · Right-click cycles easing`)}
            className={s.graphKey}
            onPointerDown={(e) => dragKey(e, q)}
            onDoubleClick={() => deleteKey(q.f)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              mutate(() => {
                const node = editNode();
                const key = node?.keys?.[c.port]?.find((t) => t.f === q.f);
                if (!key) return;
                key.e = nextEasing(key.e);
                delete key.b;
              }, `${c.label} easing`);
            }}
            style={{ cursor: 'var(--cur-move,move)' }}
          >
            <rect
              x="-4.6"
              y="-4.6"
              width="9.2"
              height="9.2"
              rx="1.3"
              transform="rotate(45)"
              fill={color}
              stroke="#141519"
              strokeWidth="1.6"
            />
            <circle fill="transparent" r="9" />
          </g>,
        );
      });
    });
  return (
    <svg
      data-l={l.id}
      id="graph"
      className={s.graph}
      aria-label={g.speed ? 'Speed graph' : 'Value graph'}
      width={width}
      height={height}
    >
      {g.grid &&
        [0, 1, 2, 3, 4].map((i) => {
          const y = rnd(height - 30 - ((height - 57) * i) / 4);
          return (
            <Fragment key={i}>
              <path d={`M0 ${y}H${width}`} className={s.yGrid} />
              <text x="4" y={y - 5} className={s.yValue}>
                {dom.normalized ? i * 25 + '%' : rnd(mix(dom.low, dom.high, i / 4), 1)}
              </text>
            </Fragment>
          );
        })}
      {paths}
      {handles}
      {dots}
    </svg>
  );
}
