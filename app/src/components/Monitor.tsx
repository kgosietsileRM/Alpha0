import { SnapCue } from '@/draw/SnapCue';
import { clearCue } from '@/draw/snap';
import { Selection } from '@/draw/Selection';
import { Rulers } from '@/draw/Rulers';
import { SurfaceHandles } from '@/surface/tools';
import { rigCursor } from '@/flat/rigCursor';
import { QuickBar } from '@/draw/QuickBar';
import { ModeSwitch } from '@/art/Mode';
import { isArt, brushTools, families, selection, navigate } from '@/art/catalog';
import { InkGroupButton } from '@/ink/Rail';
import { sections as inkSections } from '@/ink/tools';
import { brushRing } from '@/art/overlay';
import { isInk, isBrush, penCursor } from '@/ink/tools';
import { ArtCursor } from '@/studio/CursorSamples';
import { cursorFor } from '@/app/cursors';
import { hoverInk, leaveInk } from '@/ink/input';
import { drawingPoint, stagePoint } from '@/app/canvas';
import { useCallback, useRef, useEffect, useState, type RefObject } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { RigBar } from '@/flat/BonePanel';
import { drawingOwner } from '@/flat/context';
import { inkMode } from '@/flat/draw';
import { ArtBar } from '@/flat/DrawPanel';
import { SpacePanel, useSpace, DimSwitch } from '@/space/Viewports';
import app from '@/app/App.module.css';
import { stageDoubleClick, stageDown, brushFootprint } from '@/app/canvas';
import { StageGizmoControls, StageGizmoPoints } from '@/nodes/StageGizmos';
import { clock } from '@/state/access';
import { go, pause, syncTransport } from '@/engine/transport';
import { MonitorVolume } from '@/timeline/MonitorVolume';
import { patchUI, selectScene, useEditor, useView } from '@/state/editor';
import s from './Monitor.module.css';
import { Btn, Chevron, Divider, Icon, cmd, cx, tip } from './controls';
import { Range, Select } from '@/components/FormControls';

function MobileQuickTools({ tool }: { tool: string }) {
  const mode = useView((ui) => ui.artMode);
  const fills = families(mode).find(({ ids }) => ids.includes('gradient'))!;
  return (
    <nav className={s.mobileQuickTools} aria-label="Canvas quick tools">
      <InkGroupButton group={selection} openOnClick />
      <InkGroupButton group={inkSections[3]} openOnClick />
      <InkGroupButton group={inkSections[0]} openOnClick />
      <Btn act="art-tool" value="eraser" icon="Eraser" label="Eraser tool" active={tool === 'eraser'} />
      <Btn act="art-tool" value="text" icon="Type" label="Text tool" active={tool === 'text'} />
      <InkGroupButton group={fills} openOnClick />
      <InkGroupButton group={inkSections[2]} openOnClick />
      <InkGroupButton group={navigate} openOnClick />
    </nav>
  );
}

function Viewbar() {
  const space = useSpace();
  const { canvasZoom, fitScale, nested, max, rulers } = useView((ui) => ({
    canvasZoom: ui.canvasZoom,
    fitScale: ui.fitScale,
    rulers: ui.rulers,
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
          <QuickBar mobile />
          <MobileQuickTools tool={tool} />
        </>
      )}
      {!space && rig && <RigBar />}
      <div className={s.viewButtons}>
        {!space && (
          <Btn act="toggle" icon="Ruler" label="Rulers and guides" value="rulers" active={rulers} />
        )}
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
        {!space && <Rulers />}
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

function MobilePlaybackControls({ onChange }: { onChange: (open: boolean) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const { loop, mute, speed } = useView(({ loop, mute, speed }) => ({ loop, mute, speed }));
  const playing = useEditor((state) => state.playing);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onChange(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onChange(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [onChange]);
  return (
    <div
      id="mobile-playback-controls"
      ref={root}
      className={s.mobilePlayback}
      data-mobile-playback=""
      role="group"
      aria-label="Floating playback controls"
    >
      <Btn
        act="loop"
        icon={loop === 'ping' ? 'ArrowLeftRight' : 'Repeat2'}
        label="Loop options"
        active={loop !== 'once'}
      />
      <Btn act="first" icon="SkipBack" label="Start of work area" />
      <Btn act="step" icon="StepBack" label="Previous frame" value={-1} />
      <Btn
        act="play"
        icon={playing ? 'Pause' : 'Play'}
        label={playing ? 'Pause' : 'Play'}
        className="filled"
      />
      <Btn act="step" icon="StepForward" label="Next frame" value={1} />
      <Btn act="last" icon="SkipForward" label="End of work area" />
      <Btn act="reverse" icon="Rewind" label="Play backwards" />
      <Btn act="speed" icon="Gauge" label={`Playback speed · ${speed}×`} />
      <Btn
        act="mute"
        icon={mute ? 'VolumeX' : 'Volume2'}
        label={mute ? 'Unmute audio preview' : 'Mute audio preview'}
      />
      <button
        type="button"
        className={cx('btn', s.mobilePlaybackClose)}
        aria-label="Close playback controls"
        onClick={() => onChange(false)}
      >
        <Icon name="X" size={16} />
      </button>
    </div>
  );
}

type PlaybackOrientation = 'auto' | 'landscape' | 'portrait';
const FULLSCREEN_CONTROLS_AUTO_HIDE_MS = 3000;

function FullscreenPlayback({ onExit }: { onExit: () => void }) {
  const sc = useEditor(selectScene);
  const { frame, playing, direction } = useEditor(
    useShallow((state) => ({
      frame: state.ui.frame,
      playing: state.playing,
      direction: state.direction,
    }))
  );
  const { loop, mute, speed } = useView(({ loop, mute, speed }) => ({ loop, mute, speed }));
  const [orientation, setOrientation] = useState<PlaybackOrientation>('auto');
  const [orientationHint, setOrientationHint] = useState('');
  const start = sc.work[0];
  const end = Math.max(start + 1, sc.work[1]);
  const current = Math.max(start, Math.min(frame, end - 1));
  const [controlsVisible, setControlsVisible] = useState(true);
  const chromeRef = useRef<HTMLDivElement>(null);
  const controlsHideTimer = useRef<number | undefined>(undefined);

  const scheduleControlsHide = useCallback(() => {
    if (controlsHideTimer.current !== undefined) {
      window.clearTimeout(controlsHideTimer.current);
      controlsHideTimer.current = undefined;
    }
    if (!playing) return;
    controlsHideTimer.current = window.setTimeout(() => {
      controlsHideTimer.current = undefined;
      if (chromeRef.current?.contains(document.activeElement)) return;
      setControlsVisible(false);
    }, FULLSCREEN_CONTROLS_AUTO_HIDE_MS);
  }, [playing]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleControlsHide();
  }, [scheduleControlsHide]);

  const keepControlsVisible = useCallback(() => {
    if (controlsHideTimer.current !== undefined) {
      window.clearTimeout(controlsHideTimer.current);
      controlsHideTimer.current = undefined;
    }
    setControlsVisible(true);
  }, []);

  useEffect(() => {
    if (!playing) {
      keepControlsVisible();
      return;
    }
    scheduleControlsHide();
    return () => {
      if (controlsHideTimer.current !== undefined) {
        window.clearTimeout(controlsHideTimer.current);
        controlsHideTimer.current = undefined;
      }
    };
  }, [playing, keepControlsVisible, scheduleControlsHide]);

  useEffect(() => {
    const monitor = document.getElementById('monitor');
    if (!monitor) return;
    monitor.addEventListener('pointerdown', revealControls, true);
    monitor.addEventListener('pointermove', revealControls, true);
    monitor.addEventListener('click', revealControls, true);
    monitor.addEventListener('dblclick', revealControls, true);
    monitor.addEventListener('focusin', keepControlsVisible, true);
    monitor.addEventListener('focusout', scheduleControlsHide, true);
    window.addEventListener('keydown', revealControls, true);
    return () => {
      monitor.removeEventListener('pointerdown', revealControls, true);
      monitor.removeEventListener('pointermove', revealControls, true);
      monitor.removeEventListener('click', revealControls, true);
      monitor.removeEventListener('dblclick', revealControls, true);
      monitor.removeEventListener('focusin', keepControlsVisible, true);
      monitor.removeEventListener('focusout', scheduleControlsHide, true);
      window.removeEventListener('keydown', revealControls, true);
    };
  }, [keepControlsVisible, revealControls, scheduleControlsHide]);

  useEffect(
    () => () => {
      if (controlsHideTimer.current !== undefined) window.clearTimeout(controlsHideTimer.current);
      window.screen?.orientation?.unlock();
    },
    []
  );

  const changeOrientation = (value: PlaybackOrientation) => {
    setOrientation(value);
    setOrientationHint('');
    const screenOrientation = window.screen?.orientation as
      | (ScreenOrientation & {
          lock?: (orientation: 'landscape' | 'portrait') => Promise<void>;
        })
      | undefined;
    if (value === 'auto') {
      screenOrientation?.unlock();
      return;
    }
    if (!screenOrientation?.lock || !document.fullscreenElement) {
      setOrientationHint('Screen orientation lock is not supported here.');
      return;
    }
    void screenOrientation.lock(value).catch(() => {
      setOrientationHint('This device could not lock to that orientation.');
    });
  };

  return (
    <div
      ref={chromeRef}
      className={s.fullscreenChrome}
      data-fullscreen-controls=""
      data-controls-hidden={controlsVisible ? undefined : ''}
      aria-hidden={!controlsVisible}
      inert={!controlsVisible}
    >
      <header className={s.fullscreenTop}>
        <div className={s.fullscreenTitle}>
          <Icon name="MonitorPlay" size={17} />
          <span>{sc.name}</span>
        </div>
        <div className={s.fullscreenTopActions}>
          <label className={s.fullscreenSelect}>
            <Icon name="RotateCw" size={15} />
            <span>Orientation</span>
            <Select
              className={s.fieldSelect}
              ariaLabel="Playback orientation"
              value={orientation}
              onChange={(v) => changeOrientation(v as PlaybackOrientation)}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'landscape', label: 'Landscape' },
                { value: 'portrait', label: 'Portrait' },
              ]}
            />
          </label>
          <button
            type="button"
            className={cx('btn', s.fullscreenExit)}
            aria-label="Exit full-screen playback"
            onClick={onExit}
          >
            <Icon name="Minimize2" size={18} />
          </button>
        </div>
      </header>
      <footer className={s.fullscreenControls} role="group" aria-label="Fullscreen playback controls">
        <div className={s.fullscreenSeek}>
          <output aria-label="Current playback time">{clock(current, sc)}</output>
          <Range
            ariaLabel="Full-screen playback position"
            valueText={`Frame ${current}, ${clock(current, sc)}`}
            min={start}
            max={end - 1}
            step={1}
            value={current}
            onChange={(next) => {
              pause();
              go(next, true, true);
            }}
          />
          <output>{clock(end - 1, sc)}</output>
        </div>
        <div className={s.fullscreenTransport} aria-label="Frame transport">
          <Btn act="first" icon="SkipBack" label="Start of work area" />
          <Btn act="step" icon="StepBack" label="Previous frame" value={-1} />
          <Btn
            act="play"
            icon={playing ? 'Pause' : 'Play'}
            label={playing ? 'Pause playback' : 'Play playback'}
            active={playing}
            className={s.fullscreenPlay}
            size={20}
          />
          <Btn act="step" icon="StepForward" label="Next frame" value={1} />
          <Btn act="last" icon="SkipForward" label="End of work area" />
        </div>
        <div className={s.fullscreenOptions}>
          <label className={s.fullscreenSelect}>
            <span>Loop</span>
            <Select
              className={s.fieldSelect}
              ariaLabel="Playback loop"
              value={loop}
              onChange={(v) => {
                patchUI({ loop: v as typeof loop });
                syncTransport();
              }}
              options={[
                { value: 'loop', label: 'Loop' },
                { value: 'once', label: 'Play once' },
                { value: 'ping', label: 'Ping-pong' },
              ]}
            />
          </label>
          <label className={s.fullscreenSelect}>
            <span>Speed</span>
            <Select
              className={s.fieldSelect}
              ariaLabel="Playback speed"
              value={String(speed)}
              onChange={(v) => {
                patchUI({ speed: Number(v) });
                syncTransport();
              }}
              options={[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4].map((rate) => ({
                value: String(rate),
                label: rate + '×',
              }))}
            />
          </label>
          <Btn act="reverse" icon="Rewind" label="Play backwards" active={direction < 0} size={17} />
          <Btn
            act="mute"
            icon={mute ? 'VolumeX' : 'Volume2'}
            label={mute ? 'Unmute audio preview' : 'Mute audio preview'}
            active={mute}
            size={17}
          />
          <MonitorVolume />
        </div>
        <span className={s.orientationHint} aria-live="polite">
          {orientationHint}
        </span>
      </footer>
    </div>
  );
}

function Transport({
  playbackControlsOpen,
  onPlaybackControlsChange,
}: {
  playbackControlsOpen: boolean;
  onPlaybackControlsChange: (open: boolean) => void;
}) {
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
        <div className={s.mobileFooterVolume}>
          <MonitorVolume />
        </div>
      </div>
      {playbackControlsOpen && <MobilePlaybackControls onChange={onPlaybackControlsChange} />}
    </div>
  );
}

export function Monitor({
  failed,
  mobilePlaybackOpen,
  onMobilePlaybackChange,
  fullscreenPlaybackOpen,
  onFullscreenPlaybackChange,
}: {
  failed: boolean;
  mobilePlaybackOpen: boolean;
  onMobilePlaybackChange: (open: boolean) => void;
  fullscreenPlaybackOpen: boolean;
  onFullscreenPlaybackChange: (open: boolean) => void;
}) {
  return (
    <section
      id="monitor"
      className={s.monitor}
      aria-label="Scene preview"
      data-fullscreen-playback={fullscreenPlaybackOpen || undefined}
    >
      <Viewbar />
      <Stage failed={failed} />
      <Transport
        playbackControlsOpen={mobilePlaybackOpen}
        onPlaybackControlsChange={onMobilePlaybackChange}
      />
      {fullscreenPlaybackOpen && <FullscreenPlayback onExit={() => onFullscreenPlaybackChange(false)} />}
    </section>
  );
}
