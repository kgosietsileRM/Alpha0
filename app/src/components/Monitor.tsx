import { SnapCue } from '@/draw/SnapCue';
import { clearCue } from '@/draw/snap';
import { Selection } from '@/draw/Selection';
import { SurfaceHandles } from '@/surface/tools';
import { rigCursor } from '@/flat/rigCursor';
import { QuickBar } from '@/draw/QuickBar';
import { ModeSwitch } from '@/art/Mode';
import { isArt, brushTools } from '@/art/catalog';
import { brushRing } from '@/art/overlay';
import { isInk, isBrush, penCursor } from '@/ink/tools';
import { ArtCursor } from '@/studio/CursorSamples';
import { cursorFor } from '@/app/cursors';
import { hoverInk, leaveInk } from '@/ink/input';
import { drawingPoint, stagePoint } from '@/app/canvas';
import { useRef, useEffect, type RefObject } from 'react';
import { RigBar } from '@/flat/BonePanel';
import { drawingOwner } from '@/flat/context';
import { inkMode } from '@/flat/draw';
import { ArtBar } from '@/flat/DrawPanel';
import { SpacePanel, useSpace, DimSwitch } from '@/space/Viewports';
import app from '@/app/App.module.css';
import { stageDoubleClick, stageDown, brushFootprint } from '@/app/canvas';
import { StageGizmoControls, StageGizmoPoints } from '@/nodes/StageGizmos';
import { clock } from '@/state/access';
import { selectScene, useEditor, useView } from '@/state/editor';
import s from './Monitor.module.css';
import { Btn, Chevron, Divider, Icon, cmd, cx, tip } from './controls';

function Viewbar() {
  const space = useSpace();
  const { canvasZoom, fitScale, nested, max } = useView((ui) => ({
    canvasZoom: ui.canvasZoom,
    fitScale: ui.fitScale,
    nested: ui.stack.length > 0,
    max: ui.uiMode === 'monitor',
  }));
  const sceneName = useEditor((s) => selectScene(s).name);
  const tool = useEditor((st) => st.ui.tool);
  const rig = useEditor((st) => !!st.ui.rigLayer && st.ui.rigLayer === st.ui.sel[0]);
  const editing = !space && !rig;
  const drawGroup = tool === 'select' || tool === 'hand' || (!isInk(tool) && !isArt(tool));
  return (
    <div
      className={cx(s.viewbar, app.dockHead)}
      id="viewbar"
      data-illustration={editing || undefined}
      data-view-tool={editing ? tool : undefined}
    >
      {nested && <Btn act="scene-back" icon="ArrowLeft" label="Back to parent scene" />}
      <button className={s.sceneTitle} {...cmd('scenes')} {...tip('Scene navigator')}>
        <Icon name={nested ? 'CornerUpLeft' : 'Clapperboard'} />
        <span>{sceneName}</span>
        <Chevron />
      </button>
      {editing && (
        <>
          {drawGroup && <ArtBar />}
          <ModeSwitch compact />
          <QuickBar />
        </>
      )}
      {!space && rig && <RigBar />}
      <div className={s.viewButtons}>
        <DimSwitch />
        {!space && (
          <>
            <button className="flat-select" {...cmd('viewzoom')} {...tip('Viewer zoom')}>
              {canvasZoom === 1 ? 'Fit' : Math.round(canvasZoom * fitScale * 100) + '%'}
              <Chevron />
            </button>
            <Btn act="view-options" icon="Grid2X2" label="View options" className={s.viewmore} />
          </>
        )}
        <Btn act="maximize" icon="Maximize" label="Maximize preview|`" value="monitor" active={max} />
      </div>
    </div>
  );
}

// Use the board painted by the last animation sample. Update after the
// window gesture has moved it, and respond to modifiers even when the pen
// is stationary. Neither a brush footprint nor a hint belongs to the image.
function useRigHover(active: boolean, brush: RefObject<SVGPathElement | null>) {
  useEffect(() => {
    const paper = document.getElementById('paper');
    if (!active || !paper) return;
    let last: PointerEvent | undefined,
      frame = 0;
    const clear = () => {
      last = undefined;
      rigCursor();
      brush.current?.removeAttribute('d');
    };
    const update = () => {
      frame = 0;
      if (!last) return;
      const p = stagePoint(last);
      rigCursor(last, [p.x, p.y]);
      if (brush.current) brushFootprint(last, brush.current);
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const move = (e: PointerEvent) => {
      if (e.type === 'pointerup' && e.pointerType === 'touch') return clear();
      last = e;
      queue();
    };
    const keys = (e: KeyboardEvent) => {
      if (!last || e.repeat || !['Alt', 'Control', 'Shift', 'Meta', 'Escape'].includes(e.key)) return;
      const { pointerType, clientX, clientY, pressure } = last;
      const { shiftKey, metaKey, ctrlKey, altKey } = e;
      last = new PointerEvent('pointermove', {
        pointerType,
        clientX,
        clientY,
        pressure,
        shiftKey,
        metaKey,
        ctrlKey,
        altKey,
      });
      queue();
    };
    const listeners = new AbortController(),
      opts = { signal: listeners.signal };
    paper.addEventListener('pointermove', move, opts);
    paper.addEventListener('pointerup', move, opts);
    paper.addEventListener('pointerleave', clear, opts);
    paper.addEventListener('pointercancel', clear, opts);
    window.addEventListener('blur', clear, opts);
    window.addEventListener('keydown', keys, { ...opts, capture: true });
    window.addEventListener('keyup', keys, opts);
    return () => {
      listeners.abort();
      cancelAnimationFrame(frame);
    };
  }, [active, brush]);
}
function Stage({ failed }: { failed: boolean }) {
  const tool = useEditor((s) => s.ui.tool);
  const space = useSpace();
  const cursor = useEditor((state) => {
    const ui = state.ui,
      sc = selectScene(state),
      l = sc.layers.find((a) => a.id === ui.sel[0]);
    if (l?.skeleton && ui.rigLayer === l.id && tool === 'select')
      return ui.rigTool === 'rest'
        ? 'move'
        : ui.rigTool === 'pose'
          ? 'rotate'
          : ui.rigTool === 'add'
            ? 'bone'
            : ui.rigTool;
    if (isInk(tool)) return penCursor(tool);
    if (isArt(tool)) {
      if (
        [
          'text',
          'verticalText',
          'textMask',
          'verticalMask',
          'areaText',
          'verticalArea',
          'pathText',
          'verticalPath',
        ].includes(tool)
      )
        return 'type';
      if (['viewRotate', 'rotateArt', 'twirl'].includes(tool)) return 'rotate';
      if (tool === 'zoomTool') return 'zoom-in';
      if (['direct', 'pathSelect', 'livePick', 'groupPick'].includes(tool)) return 'default';
      if (['free', 'shiftSymbols', 'aware', 'perspSelect'].includes(tool)) return 'move';
      if (['bgErase', 'magicErase', 'subtract'].includes(tool)) return 'eraser';
    }
    if (tool === 'brush') return inkMode(l, drawingOwner(sc, l), ui.drawAs) === 'vector' ? 'vector' : 'brush';
    return tool;
  });
  const rig = useEditor(({ ui, playing }) =>
    !playing && ui.rigLayer && ui.tool === 'select'
      ? `${ui.rigLayer}:${ui.bone2}:${ui.rigTool}:${ui.puppet.meshTool}:${ui.frame}:${ui.puppet.pivot}`
      : undefined
  );
  const brush = useRef<SVGPathElement>(null);
  useRigHover(!!rig && !space, brush);
  const artBrush = isArt(tool) && brushTools.includes(tool);
  const mark =
    !space &&
    (artBrush || ['brush', 'eraser', 'vector', 'weights'].includes(cursor) || (isInk(tool) && isBrush(tool)));
  const bg = useEditor((s) => s.ui.bg);
  const ready = useEditor((s) => s.ready);
  return (
    <div
      id="stage"
      className={s.stage}
      tabIndex={0}
      aria-label="Animation canvas"
      data-tool={tool}
      data-cursor={cursor}
      aria-busy={!ready && !failed}
      onPointerDown={(e) => stageDown(e.nativeEvent)}
      onDoubleClick={(e) => stageDoubleClick(e.nativeEvent)}
    >
      <div
        id="paper"
        style={
          (isInk(tool) || (isArt(tool) && tool !== 'select' && tool !== 'hand')) && !space
            ? { cursor: isArt(tool) && cursor === tool ? 'var(--cur-art,crosshair)' : cursorFor(cursor) }
            : undefined
        }
        className={cx(s.paper, bg && 'checker')}
        onPointerMove={
          isInk(tool) && !space && !mark
            ? (e) => hoverInk(drawingPoint(e.nativeEvent), tool)
            : tool === 'direct' && !space && !rig
              ? (e) => hoverInk(drawingPoint(e.nativeEvent), 'anchor')
              : mark && !rig
                ? (e) => {
                    if (brush.current) {
                      if (artBrush) brushRing(drawingPoint(e.nativeEvent), brush.current, e.nativeEvent);
                      else brushFootprint(e.nativeEvent, brush.current);
                    }
                  }
                : undefined
        }
        onPointerLeave={() => {
          if (!rig) brush.current?.removeAttribute('d');
          clearCue();
          if (isInk(tool) || tool === 'direct') leaveInk();
        }}
        onPointerUp={(e) => {
          if (!rig && e.pointerType === 'touch') brush.current?.removeAttribute('d');
        }}
      >
        {isArt(tool) && tool !== 'select' && tool !== 'hand' && cursor === tool && !space && (
          <ArtCursor tool={tool} />
        )}
        <canvas id="preview" className={s.preview} />
        {!space && <Selection />}
        <canvas id="overlay" className={s.overlay} />
        {!space && <SnapCue />}
        <SurfaceHandles />
        <StageGizmoPoints />
        {rig && <i key={rig} id="rig-halo" aria-hidden="true" className={s.rigHalo} hidden />}
        {mark && (
          <svg key={rig ?? cursor} className={s.footprint} data-brush-footprint="" aria-hidden="true">
            <path ref={brush} fill="none" strokeWidth="1.1" strokeLinejoin="round" />
          </svg>
        )}
      </div>
      <StageGizmoControls />
      {rig && (
        <div key={rig} id="rig-hint" className={s.rigHint} hidden>
          <strong />
          <span />
        </div>
      )}
      <output hidden id="draw-meter" aria-hidden="true" className={s.drawMeter} />
      <div className={s.liveinfo}>
        <LiveEdit />
        <span id="liveinfo" />
      </div>
      {ready && space && <SpacePanel />}
      {!ready && (
        <span className={s.loading} role="status">
          {failed ? 'Preview unavailable. Reload to retry.' : 'Preparing scene…'}
        </span>
      )}
    </div>
  );
}

// UI only: never put a status badge into the monitor or an exported frame.
function LiveEdit() {
  const active = useEditor((s) => s.playing && !!(s.pending || s.formula));
  return active ? <span className={s.liveEdit}>Live edit</span> : null;
}

function Timecode() {
  const time = useEditor((state) => clock(state.ui.frame, selectScene(state)));
  return (
    <button id="timecode" className={cx(s.timecode, 'mono')} {...cmd('goto')} {...tip('Go to frame|G')}>
      {time}
    </button>
  );
}

function Transport() {
  const { loop, mute, speed } = useView(({ loop, mute, speed }) => ({ loop, mute, speed }));
  const playing = useEditor((s) => s.playing);
  const fps = useEditor((s) => selectScene(s).fps);
  const end = useEditor((s) => {
    const sc = selectScene(s);
    return clock(sc.n, sc, false);
  });
  return (
    <div id="transport" className={s.transport}>
      <div className={s.transportLeft}>
        <Timecode />
        <span className={s.timeSlash}>/</span>
        <button
          id="endtime"
          className={cx('mono', s.endtime)}
          {...cmd('scene-duration')}
          {...tip('Edit scene duration')}
        >
          {end}
        </button>
      </div>
      <div className={s.transportMain}>
        <Btn
          act="loop"
          icon={loop === 'ping' ? 'ArrowLeftRight' : 'Repeat2'}
          label="Loop options"
          active={loop !== 'once'}
          className={s.loop}
          size={17}
        />
        <Btn act="first" icon="SkipBack" label="Start of work area|Home" className="filled" />
        <Btn act="step" icon="StepBack" label="Previous frame|←" value={-1} className="filled" />
        <Btn
          act="play"
          icon={playing ? 'Pause' : 'Play'}
          label={playing ? 'Pause|Space' : 'Play • right-click for reverse|Space'}
          size={21}
          className={cx(s.play, 'filled')}
        />
        <Btn act="step" icon="StepForward" label="Next frame|→" value={1} className="filled" />
        <Btn act="last" icon="SkipForward" label="End of work area|End" className="filled" />
        <Btn
          act="mute"
          icon={mute ? 'VolumeX' : 'Volume2'}
          label="Mute • right-click for volume|Shift M"
          className={s.sound}
          size={17}
        />
        {playing && !mute && (
          <div id="peak-meter" className={s.peakMeter}>
            <i />
            <i />
          </div>
        )}
      </div>
      <div className={s.transportRight}>
        <button {...cmd('speed')} className={cx(s.speed, 'flat-select')} {...tip('Playback speed')}>
          {speed}×<Chevron />
        </button>
        <Divider />
        <button {...cmd('fps')} className={cx('flat-select', s.fps)} {...tip('Frame rate')}>
          {fps} fps <Chevron />
        </button>
      </div>
    </div>
  );
}

export function Monitor({ failed }: { failed: boolean }) {
  return (
    <section id="monitor" className={s.monitor} aria-label="Scene preview">
      <Viewbar />
      <Stage failed={failed} />
      <Transport />
    </section>
  );
}
