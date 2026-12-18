import { KeyButton, cmd, cx, styleVars, tip } from '@/components/controls';
import { baseValue, curve } from '@/model/interpolate';
import { clamp, mix, rnd } from '@/model/math';
import { trackLabel } from '@/model/tracks';
import type { Layer } from '@/model/types';
import { clock } from '@/state/access';
import { selectCurrent, selectScene, useEditor, useView } from '@/state/editor';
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
  const on = graph.channels.filter((k) => order.includes(k));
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
