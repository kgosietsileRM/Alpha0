import { useLayout } from '@/desk/prefs';
import { maximized } from '@/timeline/maximized';
import { useLayoutEffect, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { gesture } from '@/app/gesture';
import { closePop } from '@/app/overlays';
import { Icon, Btn, cx, tip } from '@/components/controls';
import { recall, remember } from '@/draw/palette';
import { paintPreview } from '@/engine/compositor';
import { pause, go } from '@/engine/transport';
import { clock } from '@/state/access';
import { useEditor, selectScene } from '@/state/editor';
import { previewRect, adjustPreview, isRect, pictureSize, type FloatRect } from './previewRect';
import s from './PreviewWindow.module.css';
import { Range } from '@/components/FormControls';

// Geometry is local to this device. Never store it in the movie or history.
const geometryKey = 'timeline-window';
let session: FloatRect | null | undefined;
function savedRect() {
  if (session !== undefined) return session ?? undefined;
  const box = recall(geometryKey);
  return isRect(box) ? box : undefined;
}
function screen() {
  const bottom = (id: string) => document.getElementById(id)?.getBoundingClientRect().bottom ?? 0;
  const bar = bottom('modebar');
  return {
    w: innerWidth,
    h: innerHeight,
    top: Math.max(bottom('topbar'), bar < innerHeight * 0.52 ? bar : 0),
  };
}
function useMaximized() {
  const focus = useLayout((st) => st.focus);
  return useEditor((st) => maximized(st.ui, focus));
}
export function PreviewToggle() {
  const full = useMaximized();
  const open = useEditor((st) => st.ui.timelinePreview);
  if (!full) return null;
  return (
    <Btn
      act="timeline-preview"
      className={s.toggle}
      data-preview-toggle=""
      active={open}
      icon="PictureInPicture2"
      label={open ? 'Hide preview window' : 'Show preview window'}
      aria-controls={open ? 'timeline-preview' : undefined}
      aria-expanded={open}
      onClick={(e) => {
        if (e.detail) e.currentTarget.blur();
      }}
    >
      <span>Preview</span>
    </Btn>
  );
}
function PreviewControls() {
  const playing = useEditor((st) => st.playing),
    f = useEditor((st) => st.ui.frame),
    muted = useEditor((st) => st.ui.mute),
    sc = useEditor(selectScene);
  return (
    <>
      <Range
        className={s.seek}
        style={{
          backgroundImage: `linear-gradient(to right,var(--hot) ${(100 * f) / Math.max(1, sc.n - 1)}%,#444650 0)`,
        }}
        onPointerUp={(e: PointerEvent<HTMLDivElement>) => e.currentTarget.blur()}
        onPointerDown={() => pause()}
        ariaLabel="Preview playhead"
        min={0}
        max={sc.n - 1}
        step={1}
        value={f}
        valueText={`Frame ${f}, ${clock(f, sc)}`}
        onChange={(v) => {
          pause();
          go(v, true, true);
        }}
      />
      <div className={s.controls}>
        <Btn act="goto" className={s.code} label="Go to preview frame|G">
          {clock(f, sc)}
        </Btn>
        <Btn act="step" icon="StepBack" size={14} value={-1} label="Previous preview frame|←" />
        <Btn
          act="play"
          icon={playing ? 'Pause' : 'Play'}
          label={playing ? 'Pause preview|Space' : 'Play preview|Space'}
          className={cx('filled', s.play)}
        />
        <Btn act="step" icon="StepForward" size={14} value={1} label="Next preview frame|→" />
        <span className={s.fill} />
        <Btn
          act="mute"
          icon={muted ? 'VolumeX' : 'Volume2'}
          size={15}
          label={muted ? 'Unmute preview' : 'Mute preview'}
          active={muted}
        />
      </div>
    </>
  );
}
function Window() {
  const sceneName = useEditor((st) => selectScene(st).name),
    w = useEditor((st) => selectScene(st).w),
    h = useEditor((st) => selectScene(st).h),
    mode = useEditor((st) => st.ui.mode);
  const [viewport, change] = useState(screen),
    [pref, set] = useState(savedRect);
  const rect = previewRect(viewport, w / h, pref),
    picture = pictureSize(rect, w, h, devicePixelRatio);
  useLayoutEffect(() => {
    const measure = () => change(screen());
    const observer = new ResizeObserver(measure);
    for (const id of ['app', 'modebar', 'topbar']) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    measure();
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [mode]);
  // The regular render loop supplies subsequent frames, including decode
  // completions and transient edits. No duplicate clock, video or audio player.
  useLayoutEffect(() => {
    paintPreview(true);
  }, [picture.width, picture.height, w, h, mode]);
  function save(next?: FloatRect) {
    session = next ?? null;
    remember(geometryKey, session);
    set(next);
  }
  function drag(e: PointerEvent, resize: boolean) {
    if (e.button !== 0) return;
    closePop();
    e.preventDefault();
    e.stopPropagation();
    const at = (dx: number, dy: number) => adjustPreview(rect, viewport, resize, dx, dy);
    gesture(
      e.nativeEvent,
      (dx, dy) => set(at(dx, dy)),
      (moved, last) => {
        if (moved) save(at(last.clientX - e.clientX, last.clientY - e.clientY));
      },
      resize ? 'nwse-resize' : 'grabbing',
      1,
      () => set(pref)
    );
  }
  function keys(e: KeyboardEvent, resize: boolean) {
    if (e.key === 'Home') {
      e.stopPropagation();
      e.preventDefault();
      save();
      return;
    }
    if (!e.key.startsWith('Arrow')) return;
    e.preventDefault();
    e.stopPropagation();
    const n = e.shiftKey ? 24 : 6;
    save(
      adjustPreview(
        rect,
        viewport,
        resize,
        e.key === 'ArrowRight' ? n : e.key === 'ArrowLeft' ? -n : 0,
        e.key === 'ArrowDown' ? n : e.key === 'ArrowUp' ? -n : 0
      )
    );
  }
  return (
    <aside
      id="timeline-preview"
      className={s.window}
      data-preview-window=""
      aria-label="Floating scene preview"
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
      onKeyDown={(e) => {
        if (['Tab', 'Enter', ' '].includes(e.key)) e.stopPropagation();
      }}
      onClickCapture={(e) => {
        if (e.detail) (e.target as Element).closest('button')?.blur();
      }}
    >
      <header className={s.header}>
        <button
          type="button"
          className={s.title}
          {...tip('Move preview window|Drag or use arrows · Double-click to reset')}
          onPointerDown={(e) => drag(e, false)}
          onDoubleClick={() => save()}
          onKeyDown={(e) => keys(e, false)}
        >
          <Icon name="GripVertical" size={14} />
          <Icon name="MonitorPlay" size={15} /> <strong>Preview</strong>
          <span>{sceneName}</span>
        </button>
        <button type="button" {...tip('Reset preview window')} onClick={() => save()}>
          <Icon name="RotateCcw" size={13} />
        </button>
        <Btn act="timeline-preview" label="Close preview window" icon="X" size={16} />
      </header>
      <div className={s.stage}>
        <canvas id="timeline-picture" aria-label="Scene at the playhead" {...picture} />
      </div>
      <PreviewControls />
      <button
        type="button"
        className={s.resize}
        {...tip('Resize preview window|Drag or use arrows')}
        onPointerDown={(e) => drag(e, true)}
        onKeyDown={(e) => keys(e, true)}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2 10L10 2M6 10L10 6" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
    </aside>
  );
}
export function PreviewWindow() {
  const open = useEditor((st) => st.ready && st.ui.timelinePreview),
    show = useMaximized() && open;
  return show ? <Window /> : null;
}
