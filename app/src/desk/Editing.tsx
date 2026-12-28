import { settings } from '@/studio/settings';
import { useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { gesture } from '@/app/gesture';
import { Icon, KeyButton, tip } from '@/components/controls';
import { register, run } from '@/commands/registry';
import { go } from '@/engine/transport';
import { val } from '@/model/interpolate';
import { types } from '@/model/constants';
import type { Layer, Scene } from '@/model/types';
import { clamp, rnd } from '@/model/math';
import { useEditor, readUI, patchUI, selectLayer, editor } from '@/state/editor';
import { mutate } from '@/state/history';
import { L, setValue } from '@/state/access';
import { closePop, pop } from '@/app/overlays';
import { Action, Heading, Param, Line, Hint } from '@/reel/Common';
import { pair, laneId, team, isClip, during } from '@/reel/timing';
import { desk, pickClip, useDesk, showEdit, showSounds } from '@/reel/desk';
import { placeVideo } from '@/reel/Place';
import { patchClip, unlink, keepOverlap, squeeze, setReference } from '@/reel/ops';
import { pref, useLayout } from './prefs';
import { useAuto, automate, channelsFor, setRows } from './automation';
import { at } from '@/commands/menus';
import { jumpCut } from './cutNavigation';
import s from '@/reel/Desk.module.css';
import a from './Editing.module.css';
import { Checkbox, TextInput } from '@/components/FormControls';
function BeatOptions() {
  const { tempo, origin } = useAuto(),
    guides = useLayout((s) => s.guides);
  const [bpm, set] = useState(tempo || 120);
  const use = (n: number, f: number) => {
    automate({ tempo: n, origin: f });
    pref({ guides: true });
    closePop();
  };
  return (
    <div className={a.beats}>
      <h4>Beat guides</h4>
      <span>
        <Checkbox
          ariaLabel="Show cues and grid lines"
          checked={guides}
          onChange={(v) => pref({ guides: v })}
        >
          Show cues and grid lines
        </Checkbox>
      </span>
      <hr />
      <label>
        Tempo{' '}
        <TextInput
          type="number"
          min="20"
          max="500"
          ariaLabel="Guide tempo"
          value={bpm ? String(bpm) : ''}
          onChange={(v) => set(+v)}
        />{' '}
        BPM
      </label>
      <button type="button" onClick={() => use(bpm, 0)} disabled={bpm < 20 || bpm > 500}>
        <Icon name="Grid3X3" size={14} />
        Grid from frame 0
      </button>
      <button type="button" onClick={() => use(bpm, readUI().frame)} disabled={bpm < 20 || bpm > 500}>
        <Icon name="LocateFixed" size={14} />
        Align grid to playhead
      </button>
      {!!tempo && (
        <button type="button" onClick={() => use(0, 0)}>
          <Icon name="X" size={14} />
          Clear {tempo} BPM grid · {origin}f
        </button>
      )}
      <small>Guides stay out of the export. Snap follows the grid. Alt temporarily disables snapping.</small>
      <hr />
      <button
        type="button"
        onClick={() => {
          closePop();
          showEdit('Sync');
        }}
      >
        <Icon name="Activity" size={14} />
        Detect beats in Sync
      </button>
    </div>
  );
}
export function CutNav() {
  const bpm = useAuto((state) => state.tempo);
  const guides = useLayout((state) => state.guides);
  return (
    <>
      <div className={s.cutline} />
      <Action icon="ChevronLeft" label="Jump to previous edit or cue" onClick={() => jumpCut(-1)} />
      <Action icon="ChevronRight" label="Jump to next edit or cue" onClick={() => jumpCut(1)} />
      <Action
        icon="ListMusic"
        label="Beat guides"
        on={guides && !!bpm}
        onClick={(event) => pop(event.currentTarget, <BeatOptions />, 241, 'edit-guides')}
      >
        {bpm && guides ? `${bpm} BPM` : null}
      </Action>
    </>
  );
}
register({
  'cut-beat-options': (_, el) => pop(at(el), <BeatOptions />, 241, 'edit-guides'),
});
export function clipMenu(e: MouseEvent, l: Layer, sc: Scene) {
  e.stopPropagation();
  e.preventDefault();
  const id = l.id,
    video = l.type === 'video',
    mate = pair(l, sc),
    f = readUI().frame,
    editable = !team(l, sc).some((t) => t.lock);
  pickClip(id);
  desk({ lane: laneId(l), strip: laneId(l) });
  const trim = (edge: 'in' | 'out') =>
    patchClip(id, (clip, s) => {
      squeeze(s, clip, edge, f + (edge === 'out' ? 1 : 0));
      keepOverlap(s, clip);
    });
  const item = (name: string, icon: string, fn: () => void, disabled = false) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => {
        closePop();
        fn();
      }}
    >
      <Icon name={icon} size={14} />
      {name}
    </button>
  );
  pop(
    { x: e.clientX, y: e.clientY },
    <div data-clip-menu={id} className={a.beats}>
      <h4>{l.name}</h4>
      <small>
        {l.in} → {l.out} · {l.out - l.in} frames
      </small>
      <hr />
      {item('Split at playhead', 'Scissors', () => run('split'), !editable || !during(l, f) || f === l.in)}
      {item('Trim start to playhead', 'ArrowRightToLine', () => trim('in'), !editable || f >= l.out)}
      {item('Trim end to playhead', 'ArrowLeftToLine', () => trim('out'), !editable || f < l.in)}
      {item('Set range to clip', 'SquareDashed', () =>
        patchUI({ range: { a: l.in, b: Math.min(l.out, sc.n), ids: [l.id] } })
      )}
      <hr />
      {item('Clip effects', 'Sparkles', () =>
        showEdit('Effects', { domain: video ? 'image' : 'audio', graph: false })
      )}
      {item('Show automation', 'ChartSpline', () => setRows(laneId(l), [channelsFor(l)[0].key]))}
      {item('Open mixer channel', 'SlidersVertical', () =>
        showEdit('Mixer', { strip: laneId(video && mate ? mate : l) })
      )}
      {mate &&
        item('Unlink picture and sound', 'Unlink', () => patchClip(id, (t, s) => unlink(s, t)), !editable)}
      {video && item('Replace footage…', 'Film', () => placeVideo({ asset: l.src, replace: id }), !editable)}
      {item(
        l.reel?.reference ? 'Include in export' : 'Reference only',
        'Scan',
        () => patchClip(id, (t, s) => setReference(t, s, !t.reel?.reference)),
        !editable
      )}
      <hr />
      {item('Rename…', 'Pencil', () => run('rename'), !!l.lock)}
      {item(l.lock ? 'Unlock clip' : 'Lock clip', l.lock ? 'LockOpen' : 'Lock', () =>
        run('layer-flag', id + ':lock')
      )}
      {item(
        'Delete clip',
        'Trash2',
        () => {
          selectLayer(l.id);
          run('delete');
        },
        !editable
      )}
    </div>,
    236,
    'clip-options'
  );
}
export function usePanZoom(ref: RefObject<HTMLDivElement | null>, px: number, head: number) {
  const anchor = useRef<{ at: number; offset: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (anchor.current) {
      const { at, offset } = anchor.current;
      el.scrollLeft = at * px - offset;
      anchor.current = undefined;
    }
    const wheel = (e: WheelEvent) => {
      if (settings().wheel || e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault();
        const zoom = useDesk.getState().zoom,
          next = clamp(rnd(zoom * (e.deltaY < 0 ? 1.25 : 0.8), 2), 1, 16);
        if (next === zoom) return;
        const offset = clamp(e.clientX - el.getBoundingClientRect().left - head, 0, el.clientWidth - head);
        anchor.current = { offset, at: (el.scrollLeft + offset) / px };
        desk({ zoom: next });
      } else if (e.shiftKey && e.deltaY) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    const pan = (e: PointerEvent) => {
      if (e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      const x = el.scrollLeft,
        y = el.scrollTop;
      gesture(
        e,
        (dx, dy) => {
          el.scrollLeft = x - dx;
          el.scrollTop = y - dy;
        },
        undefined,
        'grabbing',
        1,
        () => {
          el.scrollLeft = x;
          el.scrollTop = y;
        }
      );
    };
    // Subscribe to the playback clock without re-rendering the list of tracks.
    const stopFollowing = useEditor.subscribe(({ ui, playing, direction }, before) => {
      if (!playing || !ui.autoScroll || ui.frame === before.ui.frame) return;
      const width = el.clientWidth - head;
      if (width <= 0 || el.scrollWidth <= el.clientWidth) return;
      const x = ui.frame * px;
      if (x - el.scrollLeft < 3 || x - el.scrollLeft > width - 4) {
        el.scrollLeft = x - width * (direction > 0 ? 0.12 : 0.85);
      }
    });
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('pointerdown', pan, true);
    return () => {
      stopFollowing();
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('pointerdown', pan, true);
    };
  }, [ref, px, head]);
}
export function Sequence({ l, sc }: { l?: Layer; sc: Scene }) {
  const f = useEditor((s) => s.ui.frame);
  const clips = sc.layers
    .filter(isClip)
    .sort((a, b) => Number(b.type === 'video') - Number(a.type === 'video') || a.in - b.in);
  return (
    <div className={a.sequence}>
      <section className={s.box}>
        <Heading
          icon="Clapperboard"
          tail={
            <Action
              label="Change sequence duration"
              small
              icon="Timer"
              onClick={() => run('scene-duration')}
            />
          }
        >
          {sc.name}
        </Heading>
        <div className={a.spec}>
          <span>
            {sc.w} × {sc.h}
          </span>
          <i />
          {sc.fps} fps
          <i />
          {sc.n} frames
        </div>
        <Line>
          <Action label="Add video clip" icon="Film" onClick={() => placeVideo()}>
            Video
          </Action>
          <Action label="Open sounds" icon="AudioLines" onClick={() => showSounds()}>
            Sounds
          </Action>
        </Line>
      </section>
      {l && (
        <section className={s.box}>
          <Heading
            icon={types[l.type][1]}
            tail={
              <Action
                icon="ArrowUpRight"
                label="Open in animation editor"
                small
                onClick={() => run('mode', 'timeline')}
              >
                Animate
              </Action>
            }
          >
            {l.name}
          </Heading>
          <span className={s.hint}>
            {types[l.type][0]} · {l.in} – {l.out} f
          </span>
          {(['opacity', 'x', 'y', 'rot'] as const)
            .filter((k) => l.props[k] && l.type !== 'group' && l.type !== 'camera')
            .map((k) => (
              <Param
                key={k}
                label={
                  k === 'opacity'
                    ? 'Opacity'
                    : k === 'x'
                      ? 'Position X'
                      : k === 'y'
                        ? 'Position Y'
                        : 'Rotation'
                }
                min={k === 'opacity' ? 0 : k === 'rot' ? -360 : -Math.max(sc.w, sc.h) * 2}
                max={k === 'opacity' ? 100 : k === 'rot' ? 360 : Math.max(sc.w, sc.h) * 2}
                value={val(l, k, f, sc)}
                unit={k === 'opacity' ? '%' : k === 'rot' ? '°' : 'px'}
                disabled={l.lock}
                onSet={(v) => {
                  const layer = L(l.id);
                  if (layer) mutate(() => setValue(layer, k, v));
                }}
              >
                <KeyButton layer={l} channel={k} />
              </Param>
            ))}
        </section>
      )}
      <section className={s.box}>
        <Heading icon="ListVideo" tail={<span className={s.badge}>{clips.length}</span>}>
          Sequence clips
        </Heading>
        {clips.length ? (
          clips.map((t) => (
            <button
              className={a.shot}
              type="button"
              key={t.id}
              {...tip('Inspect clip · ' + t.name)}
              data-on={during(t, f)}
              onClick={() => {
                pickClip(t.id);
                desk({ lane: laneId(t) });
                if (!editor().playing && !during(t, f)) go(t.in);
              }}
            >
              <Icon name={t.type === 'video' ? 'Film' : 'AudioLines'} size={14} />
              <b>{t.name}</b>
              <span>
                {t.in}–{t.out} f
              </span>
            </button>
          ))
        ) : (
          <Hint>No clips yet. Drop a movie or sound on the timeline to start cutting.</Hint>
        )}
      </section>
    </div>
  );
}
