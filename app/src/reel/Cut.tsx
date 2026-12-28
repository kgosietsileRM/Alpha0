import { rulerText } from '@/timeline/viewport';
import { addProcessor } from './Rack';
import { isProcessor, processors } from './specs';
import { useLayout } from '@/desk/prefs';
import { useAuto, shown, ticks, HEIGHT } from '@/desk/automation';
import { ToggleLane, Envelopes } from '@/desk/AutomationView';
import { clipMenu, CutNav, Sequence, usePanZoom } from '@/desk/Editing';
import { Pane, useNarrow, useWork } from '@/desk/Shell';
import { jumpCut } from '@/desk/cutNavigation';
import { Layers } from '@/desk/Pool';
import { cx, Icon, styleVars, tip } from '@/components/controls';
import type { Layer, Scene } from '@/model/types';
import { clock, media, scene, L } from '@/state/access';
import { patchUI, readUI, selectCurrent, selectScene, useEditor, selectLayer, editor } from '@/state/editor';
import { sources } from '@/engine/compositor';
import { go } from '@/engine/transport';
import { importFiles } from '@/engine/io';
import { findExternalAsset, insertExternalAsset } from '@/studio/assetFolders';
import { register, run } from '@/commands/registry';
import { Fragment, useLayoutEffect, useState, useRef, type DragEvent } from 'react';
import { Action, Slider } from './Common';
import { ClipPanel } from './CutControls';
import { desk, pickClip, showEdit, stripEdit, useDesk, type Tool } from './desk';
import { Filmstrip, Waveform } from './Frames';
import { moveDown, scrub } from './move';
import { isClip, laneId, tracks, ordered, crossing, pair } from './timing';
import { insertClip, newTrack, roomEnd } from './ops';
import { extendScene, resizeScene, MAX_FRAMES } from '@/timeline/duration';
import { placeVideo } from './Place';
import { mutate } from '@/state/history';
import { pop, say } from '@/app/overlays';
import { dropBuiltIn } from './synth';
import type { Strip } from './types';
import s from './Desk.module.css';
import c from './Cut.module.css';
const tools: Record<Tool, string> = {
  Move: 'MousePointer2',
  Blade: 'Scissors',
  Volume: 'PenLine',
  Range: 'SquareDashed',
};
const hints: Record<Tool, string> = {
  Move: 'Move clips · drag their edges to trim · Alt ignores snapping',
  Blade: 'Blade · click to split picture and linked sound',
  Volume: 'Draw volume keys on a waveform',
  Range: 'Select a frame range for recording or baking',
};
export function addSounds(lane: string, frame: number) {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = 'audio/*';
  input.onchange = () => {
    if (input.files) audioDrop(Array.from(input.files), lane, frame);
  };
  input.click();
}
function audioDrop(files: File[], lane: string, frame: number) {
  void importFiles(files, (items) => {
    for (const m of items) {
      if (m.type !== 'audio') continue;
      const clip = insertClip(m, { lane, mode: 'Sound only', frame });
      frame = clip.out;
      lane = laneId(clip);
    }
    desk({ lane });
  });
}
export function dropInto(e: DragEvent<HTMLElement>, lane: string, frame: number) {
  e.preventDefault();
  e.stopPropagation();
  const data = e.dataTransfer;
  const processor = data.getData('kinetic/processor');
  if (processor) {
    if (!isProcessor(processor)) return;
    const target = (e.target as Element).closest<HTMLElement>('[data-mini-clip],[data-clip-id]');
    const dest = L(target?.dataset.miniClip ?? target?.dataset.clipId);
    if (!dest || !isClip(dest)) return say('Drop an effect directly on a clip', 'Info');
    const domain = processors[processor].type;
    const layer = (domain === 'image' ? dest.type === 'video' : !dest.reel?.silent)
      ? dest
      : pair(dest, scene());
    if (!layer || (domain === 'image' ? layer.type !== 'video' : layer.reel?.silent))
      return say('Choose a clip with ' + (domain === 'image' ? 'picture' : 'sound'), 'Info');
    if (layer.lock) return say('Unlock the target clip first', 'Lock');
    pickClip(layer.id);
    desk({ graph: false, node: '', domain, lane: laneId(layer), strip: laneId(layer) });
    addProcessor({ domain, layer }, processor);
    return;
  }
  const material = data.getData('kinetic/synth');
  if (material) return dropBuiltIn(material, lane, frame);
  const m = media(data.getData('kinetic/asset'));
  if (m?.type === 'video') return placeVideo({ asset: m.id, frame, lane });
  if (m?.type === 'audio')
    return mutate(() => insertClip(m, { mode: 'Sound only', lane, frame }), 'Audio placed');
  const external = findExternalAsset(data.getData('kinetic/external-asset'));
  if (external)
    return void insertExternalAsset(external, {
      attach: (items) => {
        const sounds = items.filter((item) => item.type === 'audio');
        if (sounds.length && external.kind === 'audio') {
          let at = frame;
          for (const item of sounds) at = insertClip(item, { lane, mode: 'Sound only', frame: at }).out;
          desk({ lane });
          return;
        }
        const videos = items.filter((item) => item.type === 'video');
        if (videos[0])
          requestAnimationFrame(() =>
            placeVideo({ asset: videos[0].id, frame, lane, next: videos.slice(1).map((v) => v.id) })
          );
      },
    });
  const files = Array.from(data.files);
  if (!files.length) return say('Drop an audio or video asset here', 'Info');
  if (files.every((f) => f.type.startsWith('audio/'))) return audioDrop(files, lane, frame);
  void importFiles(files, (items) => {
    const list = items.filter((m) => m.type === 'video');
    if (list[0])
      requestAnimationFrame(() =>
        placeVideo({ asset: list[0].id, frame, lane, next: list.slice(1).map((t) => t.id) })
      );
  });
}
function Clip({
  l,
  sc,
  px,
  height,
  selected,
}: {
  l: Layer;
  sc: Scene;
  px: number;
  height: number;
  selected?: Layer;
}) {
  const video = l.type === 'video',
    w = Math.max(3, (l.out - l.in) * px),
    h = height - 29;
  const signal = sources[l.src],
    audio = !!signal?.channels && !l.reel?.silent,
    split = video && audio;
  const thumbnails = useEditor((s) => s.ui.showThumbnails);
  const waveHeight = audio ? (split ? Math.floor(h * 0.39) : h) : 0;
  const active = l.id === selected?.id,
    linked = !!selected && selected.reel?.pair === l.id;
  const tool = useDesk((s) => s.tool);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={'Clip · ' + l.name}
      aria-pressed={active}
      data-clip-id={l.id}
      data-tool={tool}
      className={cx(
        c.clip,
        video && c.video,
        active && c.selected,
        linked && c.linked,
        !!l.reel?.reference && c.ref,
        (l.hidden || l.muted) && c.dim
      )}
      style={{ left: l.in * px, width: w, height: height - 7 }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') selectLayer(l.id);
      }}
      onContextMenu={(e) => clipMenu(e, l, sc)}
      onPointerDown={(e) => moveDown(e, l.id, px, 'body')}
      onDoubleClick={() => {
        desk({ tool: 'Move' });
      }}
    >
      <div className={c.title}>
        <Icon
          name={
            l.lock
              ? 'Lock'
              : !signal
                ? 'Unplug'
                : l.reel?.reference
                  ? 'Scan'
                  : l.reel?.pair
                    ? 'Link2'
                    : video
                      ? 'Film'
                      : 'AudioLines'
          }
          size={12}
        />
        <b>{l.name}</b>
        {!!l.reel?.rack?.length && <i>FX</i>}
        {l.reel?.reference && <i>REF</i>}
        {!!l.reel?.takes?.length && <i>T{l.reel.takes.indexOf(l.src) + 1}</i>}
        <em>{l.out - l.in} f</em>
        {w > 82 && (
          <button
            type="button"
            className={c.clipOptions}
            {...tip('Clip options · ' + l.name)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => clipMenu(e, l, sc)}
          >
            <Icon name="Ellipsis" size={13} />
          </button>
        )}
      </div>
      {video &&
        (thumbnails ? (
          <Filmstrip l={l} sc={sc} w={w} h={h - waveHeight} />
        ) : (
          <div style={{ height: h - waveHeight }} />
        ))}
      {audio && <Waveform l={l} sc={sc} w={w} h={waveHeight} />}
      {audio &&
        w > 32 &&
        (['fadeIn', 'fadeOut'] as const).map((handle, i) => {
          const d = Math.min(w - 9, Math.max(10, (l[handle] || 0) * px));
          return (
            <div
              key={handle}
              role="slider"
              tabIndex={-1}
              aria-valuemin={0}
              aria-valuemax={l.out - l.in}
              aria-valuenow={l[handle] || 0}
              {...tip(i ? 'Drag fade out' : 'Drag fade in')}
              className={c.fade}
              style={{ [i ? 'right' : 'left']: d - 5, top: 17 + h - waveHeight }}
              onPointerDown={(e) => moveDown(e, l.id, px, handle)}
            />
          );
        })}
      {w > 13 &&
        (['in', 'out'] as const).map((edge, i) => (
          <div
            key={edge}
            data-trim={edge}
            {...tip('Drag to trim ' + edge)}
            className={c.edge}
            style={{ [i ? 'right' : 'left']: 0 }}
            onPointerDown={(e) => moveDown(e, l.id, px, edge)}
          />
        ))}
    </div>
  );
}
function rulerStep(px: number, fps: number) {
  return (
    [
      1,
      2,
      5,
      10,
      Math.round(fps),
      Math.round(fps * 2),
      Math.round(fps * 5),
      Math.round(fps * 10),
      Math.round(fps * 30),
      Math.round(fps * 60),
      Math.round(fps * 120),
      Math.round(fps * 300),
      Math.round(fps * 900),
      Math.round(fps * 1800),
      36000,
    ].find((t) => t * px > 58) ?? 36000
  );
}
function Caret({ px }: { px: number }) {
  const f = useEditor((st) => st.ui.frame);
  return <i className={c.caret} style={{ left: f * px }} />;
}
function Ruler({ sc, px, step }: { sc: Scene; px: number; step: number }) {
  const tool = useDesk((t) => t.tool);
  const units = useEditor((s) => s.ui.units);
  return (
    <div
      className={c.ruler}
      onPointerDown={(e) => scrub(e, px, tool === 'Range')}
      aria-label="Edit time ruler"
    >
      <Caret px={px} />
      {Array.from({ length: Math.ceil(sc.n / step) }, (_, i) => (
        <span key={i} style={{ left: i * step * px }}>
          {units !== 'time'
            ? rulerText(i * step)
            : step < sc.fps
              ? String(i * step + (sc.start ?? 0))
              : clock(i * step, sc).slice(3, 8)}
        </span>
      ))}
      {sc.markers.map((m) => (
        <button
          type="button"
          key={m.id}
          {...tip(`${m.name} · ${m.f}f`)}
          style={{ left: m.f * px, color: m.color }}
          onPointerDown={(e) => {
            e.stopPropagation();
            go(m.f, false);
          }}
        >
          <Icon name="Bookmark" size={12} />
        </button>
      ))}
    </div>
  );
}
function Head({ t, index, sc, clip }: { t: Strip; index: number; sc: Scene; clip?: Layer }) {
  const lane = useDesk((state) => state.lane),
    video = t.kind === 'video';
  const update = (key: 'mute' | 'solo') =>
    stripEdit(t.id, (row) => {
      row[key] = !row[key];
    });
  return (
    <div
      data-track={t.id}
      data-kind={t.kind}
      className={cx(c.track, lane === t.id && c.active)}
      onClick={() => desk({ lane: t.id, strip: t.id })}
    >
      <div>
        <span>
          {video ? 'V' : 'A'}
          {index + 1}
        </span>
        <b {...tip(t.name)}>{t.name}</b>
        {clip && <ToggleLane clip={clip} sc={sc} />}
      </div>
      <div className={c.keys}>
        <Action small on={!!t.mute} label={'Mute track ' + t.name} onClick={() => update('mute')}>
          M
        </Action>
        <Action small on={!!t.solo} label={'Solo track ' + t.name} onClick={() => update('solo')}>
          S
        </Action>
        <Action
          small
          label={'Mix ' + t.name}
          icon="SlidersHorizontal"
          onClick={() => showEdit('Mixer', { strip: t.id })}
        />
        <Action
          small
          label={'Append to ' + t.name}
          icon="Plus"
          onClick={() =>
            video
              ? placeVideo({ lane: t.id, append: true })
              : addSounds(t.id, Math.max(0, ...ordered(sc, t.id).map((l) => l.out)))
          }
        />
      </div>
    </div>
  );
}
function Needle({ px, head, h }: { px: number; head: number; h: number }) {
  const f = useEditor((s) => s.ui.frame);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current?.closest<HTMLElement>('[data-edit-scroll]');
    if (!box) return;
    const left = box.scrollLeft,
      w = box.clientWidth - head;
    if (f * px < left || f * px > left + w - 3) box.scrollLeft = Math.max(0, f * px - w * 0.22);
  }, [f, px, head]);
  return (
    <div className={c.needle} ref={ref} style={{ left: f * px + head, height: h }}>
      <i />
    </div>
  );
}
function Lane({ sc, t, l, px, size }: { sc: Scene; t: Strip; l?: Layer; px: number; size: number }) {
  const ls = ordered(sc, t.id),
    tool = useDesk((state) => state.tool);
  return (
    <div
      className={c.lane}
      data-lane={t.id}
      data-kind={t.kind}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) =>
        dropInto(
          e,
          t.id,
          Math.max(0, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / px))
        )
      }
      onPointerDown={(e) => {
        desk({ lane: t.id, strip: t.id });
        scrub(e, px, tool === 'Range');
      }}
    >
      {ls.map((clip) => (
        <Clip key={clip.id} l={clip} sc={sc} px={px} height={size} selected={l} />
      ))}
      {ls.map((clip) => {
        const pic = clip.type === 'audio' ? (pair(clip, sc) ?? clip) : clip;
        const cut = pic.reel?.cut,
          prev = cut && sc.layers.find((k) => k.id === cut.from),
          bound = cut && prev && crossing(sc, prev, pic, cut, clip.type === 'audio');
        if (!bound || !cut) return null;
        const span = bound.end - bound.start;
        return (
          <button
            key={pic.id}
            className={c.transition}
            style={{ left: bound.start * px, width: Math.max(12, span * px) }}
            type="button"
            {...tip(`${clip.type === 'audio' ? 'Crossfade' : cut.kind} · ${span}f`)}
            onPointerDown={(e) => {
              e.stopPropagation();
              selectLayer(clip.id);
              if (!editor().playing) go(Math.floor((bound.start + bound.end) / 2), false);
            }}
          >
            <Icon name="Blend" size={13} />
          </button>
        );
      })}
      {!ls.length && <div className={c.drop}>Drop a {t.kind} clip here</div>}
    </div>
  );
}
export function TrackArea() {
  const selected = useEditor(selectCurrent),
    sc = useEditor(selectScene),
    range = useEditor((st) => st.ui.range);
  const { zoom, size, tool } = useDesk();
  const state = useAuto(),
    guides = useLayout((st) => st.guides);
  const mobile = useNarrow();
  const ls = tracks(sc);
  const scroll = useRef<HTMLDivElement>(null),
    [width, setWidth] = useState(1000);
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const resize = new ResizeObserver(() => setWidth(el.clientWidth));
    resize.observe(el);
    return () => resize.disconnect();
  }, []);
  const head = width < 540 ? 107 : 157,
    available = Math.max(70, width - head - 1),
    px = Math.min(100, Math.max(available / sc.n, 0.008) * zoom),
    lineWidth = Math.max(sc.n * px, available),
    step = rulerStep(px, sc.fps);
  const n = ls.filter((t) => t.kind === 'video').length;
  const extra = ls.map((t) => shown(sc, t.id, selected, state));
  const h = ls.length * size + 32 + extra.reduce((n, v) => n + (v?.rows.length ?? 0) * HEIGHT, 0);
  usePanZoom(scroll, px, head);
  return (
    <div ref={scroll} className={c.viewport} data-touch={mobile} data-edit-scroll="" data-step-pixels={px}>
      <div
        className={c.board}
        style={styleVars({
          width: lineWidth + head,
          height: Math.max(h, 140),
          '--foot': head + 'px',
          '--tick': step * px + 'px',
          '--row': size + 'px',
        })}
      >
        <div className={c.top}>
          <div className={c.counter}>
            {sc.fps} FPS<span>{sc.n} f</span>
          </div>
          <Ruler sc={sc} px={px} step={step} />
        </div>
        {ls.map((t, i) => (
          <Fragment key={t.id}>
            <div className={c.laneBox}>
              <Head t={t} sc={sc} index={i < n ? i : i - n} clip={extra[i]?.clip} />
              <Lane t={t} l={selected} sc={sc} px={px} size={size} />
            </div>
            {extra[i] && !!extra[i]!.rows.length && <Envelopes data={extra[i]!} sc={sc} px={px} />}
          </Fragment>
        ))}
        <div className={c.laneBox}>
          <div className={c.add}>
            <Action small label="New video track" icon="Plus" onClick={() => desk({ lane: newTrack(true) })}>
              V
            </Action>
            <Action small icon="Plus" label="New audio track" onClick={() => desk({ lane: newTrack(false) })}>
              A
            </Action>
          </div>
          <div
            className={c.dropline}
            onPointerDown={(e) => scrub(e, px, tool === 'Range')}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) =>
              dropInto(e, '', Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / px))
            }
          >
            <Icon name="Import" size={15} />
            {ls.length ? 'Drop media on a new track' : 'Drop video or audio here, or use + Video to start'}
          </div>
        </div>
        {guides &&
          ticks(sc, state.tempo, state.origin).map((f, i) => (
            <div
              key={'tick' + f}
              data-beat={f}
              className={cx(c.cue, c.tick, i % 4 === 0 && c.barBeat)}
              style={{ left: f * px + head, height: h - 30 }}
            />
          ))}
        {sc.markers
          .filter((m) => guides || !m.sync)
          .map((m) => (
            <div
              key={m.id}
              className={c.cue}
              style={{ left: m.f * px + head, borderColor: m.color, height: h - 30 }}
            />
          ))}
        {range && (
          <div
            className={c.range}
            style={{ left: range.a * px + head, width: (range.b - range.a) * px, height: h - 30 }}
          />
        )}
        <Needle px={px} head={head} h={h} />
      </div>
    </div>
  );
}
export function BottomZoom() {
  const zoom = useDesk((st) => st.zoom);
  return (
    <div className={c.bottomZoom} data-zoom-end="">
      {' '}
      <div className={c.zoom}>
        <Action label="Zoom edit out" icon="Minus" onClick={() => desk({ zoom: Math.max(1, zoom / 1.3) })} />
        <Slider
          label="Edit zoom"
          min={1}
          max={16}
          step={0.25}
          value={zoom}
          onSet={(zoom) => desk({ zoom })}
        />
        <Action label="Zoom edit in" icon="Plus" onClick={() => desk({ zoom: Math.min(16, zoom * 1.3) })} />
      </div>
      <Action label="Fit tracks to time" icon="Scan" onClick={() => desk({ zoom: 1 })} />
    </div>
  );
}
function setCutTool(tool: Tool) {
  desk({ tool });
  if (tool !== 'Range') patchUI({ range: null });
}

register({
  'cut-add': (_, el) =>
    pop(
      el,
      [
        ['Add video…', 'cut-add-video', 'Film'],
        ['Add audio file…', 'cut-add-audio', 'AudioLines'],
      ],
      192,
      'cut-add'
    ),
  'cut-add-video': () => {
    const t = tracks(scene()).find((track) => track.id === useDesk.getState().lane);
    placeVideo({ lane: t?.kind === 'video' ? t.id : undefined });
  },
  'cut-add-audio': () => {
    const t = tracks(scene()).find((track) => track.id === useDesk.getState().lane);
    addSounds(t?.kind === 'audio' ? t.id : '', readUI().frame);
  },
  'cut-tool': (value) => {
    if (['Move', 'Blade', 'Volume', 'Range'].includes(value)) setCutTool(value as Tool);
  },
  'cut-navigation': (value) => jumpCut(Number(value)),
});

export function Cut() {
  const l = useEditor(selectCurrent),
    sc = useEditor(selectScene),
    ripple = useEditor((s) => s.ui.ripple),
    snap = useEditor((s) => s.ui.snap),
    range = useEditor((s) => s.ui.range);
  const { tool, size, lane } = useDesk(),
    t = tracks(sc).find((track) => track.id === lane),
    clip = isClip(l) ? l : undefined;
  const mobile = useNarrow();
  const { frame, show } = useWork();
  return (
    <>
      <Pane id="clip">
        <div className={s.scroll} key={l?.id}>
          {clip ? <ClipPanel l={clip} /> : <Sequence l={l} sc={sc} />}
        </div>
      </Pane>
      <Pane id="layers">
        <Layers />
      </Pane>
      <Pane id="timeline" tag={sc.name} hideMobileHeader>
        <div className={s.stack}>
          <div className={c.toolRow} data-mobile-cut-tools={mobile || undefined}>
            <div className={c.toolbar}>
              {mobile ? (
                <>
                  <div className={c.quickTools} role="group" aria-label="Video & Audio quick tools">
                    <Action icon="Plus" label="Add media" data-act="cut-add" data-quick-action="add" />
                    <Action
                      icon="MousePointer2"
                      label={hints.Move}
                      on={tool === 'Move'}
                      data-edit-tool="Move"
                      data-quick-action="move"
                      onClick={() => setCutTool('Move')}
                    />
                    <Action
                      icon="Scissors"
                      label={hints.Blade}
                      on={tool === 'Blade'}
                      data-edit-tool="Blade"
                      data-quick-action="cut"
                      onClick={() => setCutTool('Blade')}
                    />
                    <Action
                      icon={tools.Volume}
                      label={hints.Volume}
                      on={tool === 'Volume'}
                      data-edit-tool="Volume"
                      data-quick-action="volume"
                      onClick={() => setCutTool('Volume')}
                    />
                    <Action
                      icon={tools.Range}
                      label={hints.Range}
                      on={tool === 'Range'}
                      data-edit-tool="Range"
                      data-quick-action="range"
                      onClick={() => setCutTool('Range')}
                    />
                    <Action
                      icon="Magnet"
                      label="Snap to markers, cuts, keys and playhead"
                      on={snap}
                      data-quick-action="snap"
                      onClick={() => patchUI({ snap: !snap })}
                    />
                    <Action
                      icon="ArrowRightToLine"
                      label="Ripple later clips on this track"
                      on={ripple}
                      data-quick-action="ripple"
                      onClick={() => patchUI({ ripple: !ripple })}
                    />
                  </div>
                  <span className="flex" />
                </>
              ) : (
                <>
                  <Action
                    label="Add video"
                    accent
                    icon="Film"
                    onClick={() => placeVideo({ lane: t?.kind === 'video' ? t.id : undefined })}
                  >
                    Video
                  </Action>
                  <Action
                    label="Add audio file"
                    icon="AudioLines"
                    onClick={() => addSounds(t?.kind === 'audio' ? t.id : '', readUI().frame)}
                  >
                    Audio
                  </Action>
                  <div className={s.cutline} />
                  {(Object.entries(tools) as [Tool, string][]).map(([name, icon]) => (
                    <Action
                      key={name}
                      label={hints[name]}
                      icon={icon}
                      on={tool === name}
                      data-edit-tool={name}
                      onClick={() => setCutTool(name)}
                    >
                      {name === 'Volume' ? 'Volume' : undefined}
                    </Action>
                  ))}
                  <div className={s.cutline} />
                  <Action
                    icon="Split"
                    label="Split selected clip at playhead"
                    disabled={!clip || clip.lock}
                    onClick={() => run('split')}
                  >
                    Split
                  </Action>
                  <Action
                    icon="Trash2"
                    label="Delete selected clip"
                    disabled={!clip || clip.lock}
                    onClick={() => {
                      if (clip) {
                        selectLayer(clip.id);
                        run('delete');
                      }
                    }}
                  />
                  <Action
                    icon="Magnet"
                    label="Snap to markers, cuts, keys and playhead"
                    on={snap}
                    onClick={() => patchUI({ snap: !snap })}
                  />
                  <Action
                    icon="ArrowRightToLine"
                    label="Ripple later clips on this track"
                    on={ripple}
                    onClick={() => patchUI({ ripple: !ripple })}
                  >
                    Ripple
                  </Action>
                  <CutNav />
                  <div className={s.cutline} />
                  <Action
                    icon="SkipForward"
                    label={'Go to end · ' + sc.n + ' frames'}
                    disabled={sc.n <= 1}
                    onClick={() => go(sc.n - 1, false, true)}
                  />
                  <Action
                    label="Extend timeline by 1 second"
                    icon="Plus"
                    disabled={sc.n >= MAX_FRAMES}
                    onClick={() =>
                      mutate(() => extendScene(sc, Math.max(1, Math.round(sc.fps))), 'Timeline extended')
                    }
                  >
                    +1s
                  </Action>
                  <Action
                    label="Extend timeline by 5 seconds"
                    icon="Expand"
                    disabled={sc.n >= MAX_FRAMES}
                    onClick={() =>
                      mutate(() => extendScene(sc, Math.max(1, Math.round(5 * sc.fps))), 'Timeline extended')
                    }
                  >
                    +5s
                  </Action>
                  <Action
                    icon="Shrink"
                    label="Trim the end to the last clip"
                    disabled={roomEnd(sc) >= sc.n}
                    onClick={() => {
                      const end = roomEnd(sc);
                      mutate(() => resizeScene(sc, end), 'End trimmed to last clip');
                    }}
                  />
                  <span className="flex" />
                  <Action
                    icon="Rows2"
                    label={'Track height · ' + size}
                    onClick={() => desk({ size: size === 86 ? 119 : size === 119 ? 64 : 86 })}
                  />
                </>
              )}
            </div>
            {!mobile && !frame.get('clip') && (
              <Action label="Show clip settings" icon="PanelRight" onClick={() => show('clip')}>
                Clip
              </Action>
            )}
          </div>
          <div className={cx(s.row, c.main)}>
            <TrackArea />
          </div>
          <div className={c.status}>
            <span>
              {clip
                ? `${clip.in} → ${clip.out}   /   ${clip.out - clip.in} f`
                : `${tracks(sc).length} ${tracks(sc).length === 1 ? 'track' : 'tracks'} · ends ${sc.n} f (${(sc.n / sc.fps).toFixed(1)}s)`}
            </span>
            {range ? (
              <>
                <span>
                  Range {range.a}–{range.b - 1}
                </span>
                <Action label="Punch this range" icon="Mic" small onClick={() => showEdit('Record')}>
                  Punch
                </Action>
                <Action label="Clear edit range" icon="X" small onClick={() => patchUI({ range: null })} />
              </>
            ) : (
              <p>{hints[tool]}</p>
            )}
            <span className="flex" />
            <span className={c.rippleState}>{ripple ? 'Ripple on' : 'Keep gaps'}</span>
            <BottomZoom />
          </div>
        </div>
      </Pane>
    </>
  );
}
