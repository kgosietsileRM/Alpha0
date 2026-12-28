import { useKit, views } from '@/studio/personal';
import type { Mode } from '@/model/types';
import { DividerGrip, Scrollbar } from '@/app/Dividers';
import { Btn, Chevron, Diamond, Divider, Icon, Spacer, cmd, cx, styleVars, tip } from '@/components/controls';
import { drawCache } from '@/engine/cache';
import { modes, palette } from '@/model/constants';
import { rgb } from '@/model/math';
import { clock } from '@/state/access';
import { patchUI, readUI, selectCurrent, selectScene, useEditor, useView } from '@/state/editor';
import { lazy, Suspense, useLayoutEffect, useRef } from 'react';
import { PreviewToggle } from './PreviewWindow';
import { ExposureSheet } from './ExposureSheet';
import { MonitorVolume } from './MonitorVolume';
import { frameLabel, secondsAt } from './duration';
import { Graph, GraphChannels } from './Graph';
import graph from './Graph.module.css';
import s from './Timeline.module.css';
import { Tracks } from './Tracks';
import { laneDown, layersDown, overviewDown, rulerDown, skinBound } from './gestures';
import {
  measureRows,
  measureTimeline,
  pxAt,
  rulerText,
  sliderToZ,
  syncOverview,
  syncScroll,
  updateNeedle,
  updateSheetFrame,
  useViewport,
  zToSlider,
  zoomTo,
} from './viewport';
import { Range } from '@/components/FormControls';

const Edit = lazy(() => import('@/reel/Edit').then(({ Edit }) => ({ default: Edit })));
const NodeEditor = lazy(() =>
  import('@/nodes/NodeEditor').then(({ NodeEditor }) => ({ default: NodeEditor }))
);

function DopeIcon() {
  return (
    <svg
      className="ic"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 1.5 16 5.5 12 9.5 8 5.5Z M5.5 8 9.5 12 5.5 16 1.5 12Z M18.5 8 22.5 12 18.5 16 14.5 12Z M12 14.5 16 18.5 12 22.5 8 18.5Z" />
    </svg>
  );
}
function Tabs() {
  const order = useKit().views;
  const mode = useEditor((s) => s.ui.mode);
  const [name, icon] = modes[mode];
  const edit = mode === 'edit';
  return (
    <div id="tabs" className={s.tabs} role="group" aria-label="Timeline view">
      <div className={s.modeTabs}>
        {order.map((id) => {
          const [, glyph, label] = modes[id as Mode],
            i = views.indexOf(id);
          return (
            <button
              key={id}
              className={cx('tab', mode === id && 'active')}
              {...cmd('mode', id)}
              {...tip(label + '|' + (i + 1))}
              aria-pressed={mode === id}
            >
              {id === 'dope' ? <DopeIcon /> : <Icon name={glyph} size={18} />}
            </button>
          );
        })}
      </div>
      <Btn
        act="timeline-views"
        label={`Timeline view: ${name}`}
        className={cx(s.mobileModeSelect, edit && s.editModeSelect)}
        icon={mode === 'dope' ? undefined : icon}
        size={16}
        aria-haspopup="menu"
        data-timeline-view-select=""
      >
        {mode === 'dope' && <DopeIcon />}
        <span>{name}</span>
        <Icon name="ChevronDown" size={13} />
      </Btn>
    </div>
  );
}
function DurationButton() {
  const seconds = useEditor((state) => {
    const sc = selectScene(state);
    return secondsAt(sc.n, sc.fps);
  });
  return (
    <button
      className={s.duration}
      {...cmd('scene-duration')}
      {...tip('Set scene duration in frames or seconds')}
    >
      <Icon name="Timer" size={15} /> Duration <b>{seconds} s</b>
      <Icon name="Pencil" size={12} />
    </button>
  );
}
function TimelineSceneButton() {
  const name = useEditor((state) => selectScene(state).name);
  return (
    <Btn
      act="scenes"
      icon="Clapperboard"
      label={`Timeline scene: ${name}`}
      className={s.timelineScene}
      size={15}
      aria-haspopup="menu"
      data-timeline-dropdown=""
    >
      <span>{name}</span>
      <Chevron />
    </Btn>
  );
}
function Modebar() {
  const { mode, graph, showNotes, clipTool, snap, onion, auto, uiMode } = useView(
    ({ mode, graph, showNotes, clipTool, snap, onion, auto, uiMode }) => ({
      mode,
      graph,
      showNotes,
      clipTool,
      snap,
      onion,
      auto,
      uiMode,
    })
  );
  const currentLayer = useEditor(selectCurrent);
  return (
    <div id="modebar" className={s.modebar}>
      <Btn
        act="layer-menu"
        value={currentLayer?.id ?? ''}
        icon="Layers2"
        label="Layer menu"
        className={s.layerMenu}
        aria-haspopup="menu"
        data-main-layer-menu=""
      />
      <TimelineSceneButton />
      <Tabs />
      <DurationButton />
      <div id="edit-tools" className={s.editTools}>
        {mode === 'graph' ? (
          <>
            <Btn act="graph-setting" icon="Activity" label="Speed graph" value="speed" active={graph.speed} />
            <Btn
              act="graph-setting"
              icon="Scaling"
              label="Normalize channels"
              value="normalized"
              active={graph.normalized}
            />
            <Btn
              act="graph-setting"
              icon="Tangent"
              label="Show tangents"
              value="handle"
              active={graph.handle}
            />
            <Btn act="ease-menu" icon="Spline" label="Interpolation" />
          </>
        ) : mode === 'sheet' ? (
          <>
            <Btn act="cel-menu" icon="Pencil" label="Drawing options" />
            <Btn act="toggle" icon="Text" label="Show notes" value="showNotes" active={showNotes} />
          </>
        ) : (
          <>
            <Btn
              act="clip-tool"
              icon="MousePointer2"
              label="Selection tool|V"
              value="select"
              className="filled"
              active={clipTool === 'select'}
            />
            <Btn
              act="clip-tool"
              icon="Scissors"
              label="Razor tool • click to split|C"
              value="razor"
              active={clipTool === 'razor'}
            />
            <Btn
              act="clip-tool"
              icon="StretchHorizontal"
              label="Select a time range|R"
              value="range"
              className={s.rangeTool}
              active={clipTool === 'range'}
            />
          </>
        )}
        <Divider />
        <Btn act="add-key" icon="DiamondPlus" label="Add keyframe|K" size={18} />
        <Btn
          act="cel"
          icon="SquarePlus"
          label="Insert drawing|F7"
          value="new"
          className={s.newcel}
          size={17}
        />
        <Btn act="marker" icon="BookmarkPlus" label="Add marker|*" size={17} />
        <Divider />
        <Btn
          act="toggle"
          icon="Magnet"
          label="Snapping • right-click for options|S"
          value="snap"
          active={snap}
          size={17}
        />
        <Btn
          act="toggle"
          icon="Blend"
          label="Onion skin • right-click for options|O"
          value="onion"
          active={onion}
          size={17}
        />
        <Btn act="toggle" value="auto" className={s.autoKey} active={auto} label="Auto-keyframe|A">
          <Diamond on={auto} size={19} />
          <i />
        </Btn>
        <Divider />
        <Btn
          act="timeline-options"
          icon="Settings2"
          label="Timeline options"
          size={17}
          aria-haspopup="menu"
        />
        <Btn
          act="mobile-timeline-options"
          icon="Settings2"
          label="Timeline options"
          className={s.mobileTimelineOptions}
          size={18}
          aria-haspopup="menu"
          data-timeline-options=""
        />
        <PreviewToggle />
        <MonitorVolume />
        <Btn
          act="maximize"
          icon={uiMode === 'time' ? 'Minimize2' : 'Maximize2'}
          label="Maximize timeline|Tab"
          value="time"
        />
      </div>
    </div>
  );
}
function LayerHeader() {
  const { mode, searching, layerQ, layerFilter } = useView(({ mode, searching, layerQ, layerFilter }) => ({
    mode,
    searching,
    layerQ,
    layerFilter,
  }));
  const layer = useEditor(selectCurrent);
  if (mode === 'graph')
    return (
      <>
        <button className={cx('layer-pick', graph.graphPick)} {...cmd('layer-pick')}>
          <i style={{ background: layer?.color || palette[0] }} />
          <span>{layer?.name || 'No layer'}</span>
          <Chevron />
        </button>
        <Spacer />
        <Btn act="graph-menu" icon="Ellipsis" label="Graph options" />
      </>
    );
  if (searching)
    return (
      <div className="searchbox">
        <Icon name="Search" size={15} />
        <input
          id="l-query"
          aria-label="Search layers"
          placeholder="Search layers"
          value={layerQ}
          onChange={(e) => {
            patchUI({ layerQ: e.currentTarget.value });
            measureRows();
          }}
        />
        <Btn act="layer-search" icon="X" label="Clear search" className="small" size={14} />
      </div>
    );
  return (
    <>
      <button className={cx('button', s.addLayer)} {...cmd('add-menu')} {...tip('Add layer|Ctrl Alt N')}>
        <Icon name="Plus" />
        <span>Layer</span>
        <Chevron />
      </button>
      <Btn
        act="new-layer"
        icon="FolderPlus"
        value="group"
        label="New group"
        className={s.createFolder}
        size={17}
      />
      <Spacer />
      <Btn act="layer-search" icon="Search" label="Find layer|Ctrl F" />
      <Btn
        act="layer-filter"
        icon="ListFilter"
        label="Filter layers"
        active={layerFilter !== 'all'}
        size={17}
      />
      <Btn act="columns" icon="Ellipsis" label="Columns & switches" className={s.colMore} size={18} />
    </>
  );
}
function SkinHandles() {
  const { onion, before, after, past, future, frame, byDrawing } = useView((u) => ({
    onion: u.onion,
    before: u.before,
    after: u.after,
    past: u.past,
    future: u.future,
    frame: u.onion ? u.frame : 0,
    byDrawing: u.byDrawing,
  }));
  const playing = useEditor((s) => s.playing);
  const layer = useEditor(selectCurrent);
  const axis = useViewport();
  const center = pxAt(frame, axis);
  return (
    <div id="skin-handles" className={s.skinHandles}>
      {onion &&
        !playing &&
        [-1, 1].map((dir) => {
          const name = dir === -1 ? 'before' : 'after';
          const x = pxAt(skinBound(dir, layer, byDrawing), axis);
          return (
            <div
              key={name}
              className={s.skinLine}
              style={styleVars({
                left: Math.min(center, x),
                width: Math.abs(x - center),
                '--skin': dir === -1 ? past : future,
              })}
            >
              <button
                className={cx(s.skinRange, s[name])}
                {...tip(`Onion skin · ${dir === -1 ? before : after} ${name}`)}
                data-skin={name}
              />
            </div>
          );
        })}
    </div>
  );
}
function Ruler({ minor }: { minor: number }) {
  const sc = useEditor(selectScene);
  const { showMarkers, mark, units } = useView(({ showMarkers, mark, units }) => ({
    showMarkers,
    mark,
    units,
  }));
  const axis = useViewport();
  const start = pxAt(sc.work[0], axis),
    end = pxAt(sc.work[1], axis);
  // Closely spaced beat labels must not get painted over each other. Keep
  // marker hit targets and hover names, and give regular markers priority.
  const marks = showMarkers
    ? sc.markers
        .filter((m) => m.f >= 0 && m.f < sc.n)
        .sort((a, b) => a.f - b.f || Number(!!b.sync) - Number(!!a.sync))
    : [];
  const labels = [];
  for (let f = 0; f < sc.n && sc.n - f >= axis.step * 0.5; f += axis.step) {
    labels.push(
      <span className={s.major} data-label={f} key={f} style={{ left: pxAt(f, axis) }}>
        {rulerText(f)}
      </span>
    );
  }
  useLayoutEffect(() => {
    drawCache();
    updateNeedle();
  }, [axis, sc, units]);
  return (
    <div id="ruler" className={s.ruler} onPointerDown={(e) => rulerDown(e.nativeEvent)}>
      <div id="ruler-inner" className={s.rulerInner} style={{ width: axis.width }}>
        <div id="workbar" className={s.workbar} style={{ left: start, width: end - start }}>
          <i data-work="a" {...tip('Work area start|[')} />
          <span data-work="move" {...tip('Move work area')} />
          <i data-work="b" {...tip('Work area end|]')} />
        </div>
        <div className={s.markerstrip}>
          {showMarkers &&
            marks.map((m, i) =>
              m.f >= 0 && m.f < sc.n ? (
                <button
                  key={m.id}
                  className={cx(s.mark, mark === m.id && s.selmark)}
                  style={styleVars({
                    '--mk': m.color,
                    left: pxAt(m.f, axis),
                    minWidth: m.dur ? m.dur * axis.px : undefined,
                    backgroundColor: m.dur ? rgb(m.color, 0.14) : undefined,
                  })}
                  data-marker={m.id}
                  {...tip(m.name + ' · ' + clock(m.f, sc))}
                >
                  <Icon name="Bookmark" size={12} className="filled" />
                  <span style={{ maxWidth: Math.max(0, ((marks[i + 1]?.f ?? sc.n) - m.f) * axis.px - 22) }}>
                    {m.name}
                  </span>
                </button>
              ) : null
            )}
        </div>
        <SkinHandles />
        <div className={s.rulerTicks} style={styleVars({ '--minor': minor + 'px' })}>
          {labels}
        </div>
        <canvas width={Math.min(10000, axis.width)} height={2} id="cache" className={s.cache} />
        <div className={s.endZone} style={{ left: pxAt(sc.n, axis) }}>
          <button
            id="scene-end"
            className={s.endGrip}
            {...cmd('scene-duration')}
            {...tip('Scene end · Drag to resize or click for duration')}
            aria-label="Scene end"
            aria-description="Drag left or right to change scene length. Activate to type a duration."
          >
            {axis.tail >= 46 && <Icon name="MoveHorizontal" size={15} />}
            <span>End</span>
          </button>
        </div>
      </div>
    </div>
  );
}
function TimelineBody() {
  const sc = useEditor(selectScene);
  const axis = useViewport();
  const mode = useEditor((state) => state.ui.mode);
  const sub = [8, 6, 5, 4, 3, 2].find((a) => axis.step % a === 0 && (axis.px * axis.step) / a >= 9) || 1;
  const interval = axis.px * axis.step,
    minor = interval / sub;
  return (
    <div id="timebody" className={s.timebody}>
      <div id="column-head" className={s.columnHead}>
        <LayerHeader />
      </div>
      <Ruler minor={minor} />
      <div id="layers" className={s.layers} onPointerDown={(e) => layersDown(e.nativeEvent)}>
        <div id="layer-list" className={s.layerList}>
          {mode === 'graph' ? (
            <GraphChannels />
          ) : mode !== 'sheet' && !['nodes', 'edit'].includes(mode) ? (
            <Tracks labels />
          ) : null}
        </div>
      </div>
      <div
        id="lanes"
        className={s.lanes}
        tabIndex={0}
        onPointerDown={(e) => laneDown(e.nativeEvent)}
        onScroll={syncScroll}
      >
        <div
          id="tracks"
          className={s.tracks}
          style={styleVars({ width: axis.width, '--interval': interval + 'px', '--minor': minor + 'px' })}
        >
          {mode === 'graph' ? (
            <Graph />
          ) : mode !== 'sheet' && !['nodes', 'edit'].includes(mode) ? (
            <Tracks />
          ) : null}
        </div>
      </div>
      <div
        id="playline"
        className={s.playline}
        style={styleVars({
          '--before': pxAt(sc.work[0], axis) + 'px',
          '--after': pxAt(sc.work[1], axis) + 'px',
        })}
      >
        <div className={s.tail} style={{ left: `calc(${pxAt(sc.n, axis)}px - var(--scroll))` }} />
        {axis.resizing && (
          <output className={s.durationReadout}>
            {frameLabel(sc.n)} · {secondsAt(sc.n, sc.fps)} s
          </output>
        )}
        <div id="needle" className={s.needle}>
          <div id="head" className={s.head} onPointerDown={(e) => rulerDown(e.nativeEvent)} />
        </div>
      </div>
      <DividerGrip id="split-col" />
      <Scrollbar panel="timeline" />
    </div>
  );
}
function TimelineFooter() {
  const sc = useEditor(selectScene);
  const { mode, range, keys, cels, mini, zoom } = useView((u) => ({
    mode: u.mode,
    range: u.range,
    keys: u.keys.length,
    cels: u.cels.length,
    mini: u.showMini,
    zoom: u.mode === 'sheet' ? u.xZoom : u.zoom,
  }));
  const avail = useViewport((a) => a.avail);
  const label = range
    ? `${range.b - range.a} frames selected`
    : keys
      ? `${keys} keys selected`
      : cels
        ? `${cels} exposures`
        : `${sc.layers.length} layers`;
  const pct = zToSlider();
  useLayoutEffect(syncOverview, [avail, mode, mini, zoom]);
  return (
    <footer
      id="timeline-footer"
      className={s.timelineFooter}
      onPointerDown={(e) => overviewDown(e.nativeEvent)}
    >
      <div className={s.footStats}>
        <span className={s.dimensions}>
          <Icon name="Frame" size={14} /> {sc.w} × {sc.h}
        </span>
        <span className={s.statusDot} />
        <button className={s.extend} {...cmd('extend-time')} {...tip('Change timeline length')}>
          <b>Duration</b> {frameLabel(sc.n)} <Icon name="Plus" size={12} />
        </button>
        <span className={cx(s.statusDot, s.lastDot)} />
        <span className={s.nselected}>{label}</span>
      </div>
      {mode !== 'sheet' && mini ? (
        <div className={s.scrollnav} id="overview">
          <div id="overview-window" className={s.overviewWindow} />
          <div id="overview-now" className={s.overviewNow} />
        </div>
      ) : (
        <Spacer />
      )}
      <div className={s.zoomControls}>
        <Btn act="zoom" icon="ZoomOut" label="Zoom out|Alt −" value="out" size={15} />
        <Range
          id="timezoom"
          className="rail"
          ariaLabel="Timeline zoom"
          min={0}
          max={100}
          value={pct}
          style={styleVars({ '--pct': pct + '%' })}
          onChange={(v) => zoomTo(sliderToZ(v))}
        />
        <Btn act="zoom" icon="ZoomIn" label="Zoom in|=" value="in" size={15} />
        <Divider />
        <Btn act="zoom" icon="Scan" label="Fit timeline|Shift Z" value="fit" />
      </div>
    </footer>
  );
}
export function Timeline({ visible }: { visible: boolean }) {
  const { mode, clipTool, showMarkers, uiMode } = useView(({ mode, clipTool, showMarkers, uiMode }) => ({
    mode,
    clipTool,
    showMarkers,
    uiMode,
  }));
  const hiddenAt = useRef<{ mode: typeof mode; frame: number } | null>(null);
  useLayoutEffect(() => {
    const { frame } = readUI();
    if (!visible) {
      hiddenAt.current ??= { mode, frame };
      return;
    }
    // Keep a manually scrolled view unless the playhead or view changed while hidden.
    const follow = hiddenAt.current?.frame !== frame || hiddenAt.current.mode !== mode;
    hiddenAt.current = null;
    if (mode === 'sheet') updateSheetFrame(follow);
    else if (!['nodes', 'edit'].includes(mode)) {
      measureTimeline();
      updateNeedle(follow);
    }
  }, [mode, uiMode, showMarkers, visible]);
  return (
    <section
      id="timeline"
      aria-label="Animation timeline"
      data-mode={mode}
      data-clip={clipTool}
      className={cx(s.timeline, !showMarkers && s.noMarkers)}
    >
      {mode === 'nodes' || mode === 'edit' ? (
        <Suspense
          fallback={
            <div className={s.modebar}>
              <Tabs />
            </div>
          }
        >
          {mode === 'edit' ? (
            visible ? (
              <Edit tabs={<Tabs />} />
            ) : null
          ) : (
            <NodeEditor tabs={<Tabs />} barClass={s.modebar} />
          )}
        </Suspense>
      ) : (
        <Modebar />
      )}
      <TimelineBody />
      <ExposureSheet active={mode === 'sheet'} />
      {!['nodes', 'edit'].includes(mode) && <TimelineFooter />}
    </section>
  );
}
