import { create } from 'zustand';
import { Q } from '@/desk/Shell';
import { favorite, useLayout } from '@/desk/prefs';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Icon, cx, tip } from '@/components/controls';
import FloatWindow from '@/components/FloatWindow';
import { audioPeaks, loadAudioBuffer } from '@/engine/preview';
import type { ExternalAsset } from '@/studio/assetFolders';
import { patchUI, readUI, useEditor, selectScene, editor } from '@/state/editor';
import { mutate } from '@/state/history';
import { media } from '@/state/access';
import { sources } from '@/engine/compositor';
import type { Sound } from '@/engine/types';
import type { MediaItem } from '@/model/types';
import { go } from '@/engine/transport';
import { importFiles } from '@/engine/io';
import { run } from '@/commands/registry';
import { Action, Blank, Heading, Hint, Line, List, Name, Param } from './Common';
import { showEdit, useDesk, desk } from './desk';
import { syncVertical } from '@/app/workspace';
import { insertClip } from './ops';
import { tracks, laneId } from './timing';
import { sounds, design, storeDesign, audition, stopAudition, type Tone } from './synth';
import s from './Desk.module.css';
import b from './Sounds.module.css';

interface Entry {
  id: string;
  name: string;
  tags: string;
  duration: number;
  type: string;
  group: string;
  recipe?: Tone;
}
const builtIn = sounds.map(([name, group, duration, , keywords], preset): Entry => ({
  id: `_${preset}`,
  name,
  tags: group + ' · ' + keywords,
  duration,
  type: 'Studio',
  group,
  recipe: { preset, seconds: duration, pitch: 0 },
}));
const previews = new Map<number, Partial<Sound>>();
function Preview({ entry: o }: { entry: Entry }) {
  const sample = useMemo(() => {
    if (o.type !== 'Studio' || !o.recipe) return sources[o.id];
    const n = o.recipe.preset;
    if (!previews.has(n)) previews.set(n, { peaks: design(o.recipe).peaks });
    return previews.get(n);
  }, [o.id]);
  return <Peaks signal={sample} duration={o.duration} />;
}
const icons: Record<string, string> = {
  Hit: 'CircleDot',
  Click: 'MousePointerClick',
  Chime: 'Sparkles',
  Sweep: 'Spline',
  Whoosh: 'AirVent',
  Ambience: 'Sunrise',
  Voice: 'Mic',
  Synth: 'Waves',
  Imported: 'AudioLines',
};
export function Peaks({ signal, duration }: { signal?: Partial<Sound>; duration: number }) {
  const line = useMemo(() => {
    const peaks = signal?.peaks;
    if (!peaks) return '';
    let path = '';
    for (let j = 0; j < 238; j++) {
      const a = Math.floor((j / 238) * peaks.length),
        b = Math.floor(((j + 1) / 238) * peaks.length);
      let x = 0;
      for (let i = a; i < Math.max(a + 1, b); i++) x = Math.max(x, peaks[i]);
      const d = Math.max(0.45, Math.min(24, 25 * x));
      path += `M${j * 2 + 1},${25 - d}v${2 * d}`;
    }
    return path;
  }, [signal]);
  return (
    <div className={b.peaks}>
      <svg viewBox="0 0 476 50" preserveAspectRatio="none" role="img" aria-label="Sound waveform">
        <path fill="none" stroke="currentColor" strokeWidth="1.65" d={line} />
      </svg>
      <i>{duration.toFixed(2)} s</i>
    </div>
  );
}

/** Project sounds: imported audio (and video with a sound track) in the bin. */
function entriesFor(assets: MediaItem[]): Entry[] {
  return assets
    .filter((m) => m.type === 'audio' || (m.type === 'video' && sources[m.id]?.channels))
    .map((m): Entry => ({
      id: m.id,
      name: m.name,
      tags: m.soundTags ?? '',
      type: m.soundOrigin === 'Voice' ? 'Takes' : 'Project',
      group: m.soundOrigin ?? 'Imported',
      duration: m.duration ?? 0,
      recipe: m.tone,
    }));
}
export function countSounds(assets: MediaItem[]): number {
  return builtIn.length + entriesFor(assets).length;
}

interface Draft {
  id: string;
  tone: Tone;
  name: string;
  tags: string;
}
interface SoundState {
  /** Unsaved design edits for the selected sound. */
  draft?: Draft;
  /** Entry id currently auditioning, '' when silent. */
  active: string;
  loop: boolean;
  /** Play a sound as soon as it is selected. */
  automatic: boolean;
  designOpen: boolean;
}
export const useSounds = create<SoundState>(() => ({
  draft: undefined,
  active: '',
  loop: false,
  automatic: false,
  designOpen: false,
}));

function signalFor(entry: Entry, draft?: Draft): Partial<Sound> {
  const current = draft?.id === entry.id ? draft : undefined;
  const recipe = current?.tone ?? entry.recipe;
  if (recipe && (entry.type === 'Studio' || current)) return design(recipe);
  return sources[entry.id];
}

let player: ReturnType<typeof audition> | undefined;
let playingEntry: Entry | undefined;
export function stopSoundPreview() {
  player = undefined;
  playingEntry = undefined;
  stopAudition();
  if (useSounds.getState().active) useSounds.setState({ active: '' });
}
export function previewSound(entry: Entry, offset?: number) {
  const state = useSounds.getState();
  if (offset === undefined && state.active === entry.id) return stopSoundPreview();
  stopSoundPreview();
  desk({ library: entry.id });
  useSounds.setState({ active: entry.id });
  playingEntry = entry;
  player = audition(
    signalFor(entry, useSounds.getState().draft),
    () => {
      if (useSounds.getState().active === entry.id) {
        player = undefined;
        playingEntry = undefined;
        useSounds.setState({ active: '' });
      }
    },
    offset ?? 0,
    16,
    useSounds.getState().loop
  );
}
export function setSoundLoop(loop: boolean) {
  useSounds.setState({ loop });
  if (player && playingEntry) player.update(signalFor(playingEntry, useSounds.getState().draft), loop);
}
/** Audition a not-yet-imported audio file straight from disk. */
export async function previewAudioFile(asset: ExternalAsset) {
  if (useSounds.getState().active === asset.id) return stopSoundPreview();
  stopSoundPreview();
  useSounds.setState({ active: asset.id });
  playingEntry = undefined;
  const buffer = await loadAudioBuffer(asset).catch(() => undefined);
  if (!buffer || useSounds.getState().active !== asset.id) return;
  const signal: Sound = {
    channels: Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)),
    sr: buffer.sampleRate,
    peaks: Float32Array.from(audioPeaks(buffer, 512)),
    duration: buffer.duration,
  };
  player = audition(
    signal,
    () => {
      if (useSounds.getState().active === asset.id) {
        player = undefined;
        useSounds.setState({ active: '' });
      }
    },
    0,
    16,
    useSounds.getState().loop
  );
}
export function openSoundDesign(entry: Entry) {
  stopSoundPreview();
  desk({ library: entry.id });
  useSounds.setState({ designOpen: true });
  if (useSounds.getState().automatic) previewSound(entry);
}
export function closeSoundDesign() {
  useSounds.setState({ designOpen: false });
  stopSoundPreview();
}

/** Place a sound at the playhead, or save the current design as a project variation. */
function placeSound(entry: Entry, place: boolean) {
  const draft = useSounds.getState().draft;
  const current = draft?.id === entry.id ? draft : undefined;
  const recipe = current?.tone ?? entry.recipe;
  const name = current?.name ?? entry.name;
  const tags = current?.tags ?? entry.tags;
  const signal = signalFor(entry, draft);
  if (!signal?.channels) return;
  stopSoundPreview();
  const frame = readUI().frame;
  const sc = selectScene(useEditor.getState());
  const rows = tracks(sc).filter((t) => t.kind === 'audio');
  const lane = useDesk.getState().lane;
  const target = rows.some((t) => t.id === lane) ? lane : '';
  let track = target;
  mutate(
    () => {
      const m =
        (entry.type === 'Studio' || current) && recipe ? storeDesign(recipe, name, tags) : media(entry.id);
      if (!m) return;
      if (place) track = laneId(insertClip(m, { mode: 'Sound only', frame, lane: target }));
      else {
        desk({ library: m.id, search: '' });
        useSounds.setState({ draft: undefined });
      }
    },
    place ? 'Sound added at playhead' : 'Variation saved to Assets'
  );
  if (place) {
    showEdit('Cut', { lane: track });
    if (!editor().playing) go(frame);
  }
}

function useSelectedSound() {
  const assets = useEditor((st) => st.project.media);
  const library = useDesk((st) => st.library);
  const draft = useSounds((st) => st.draft);
  const all = useMemo(() => [...builtIn, ...entriesFor(assets)], [assets]);
  const item = all.find((o) => o.id === library);
  const studio = item?.type === 'Studio';
  const current = draft?.id === item?.id ? draft : undefined;
  const recipe = current?.tone ?? item?.recipe;
  const custom = !!current && !!recipe;
  const signal = useMemo(() => (item ? signalFor(item, draft) : undefined), [item, draft]);
  return {
    item,
    studio,
    custom,
    recipe,
    name: current?.name ?? item?.name ?? '',
    tags: current?.tags ?? item?.tags ?? '',
    signal,
  };
}

/**
 * The sound library as Asset Browser content, grouped as a folder tree:
 * Studio by kind, plus Project, Takes and Favorites folders. Search (the
 * browser's own search box) filters rows and expands matching folders.
 */
export function SoundsBrowser({ query }: { query: string }) {
  const assets = useEditor((st) => st.project.media);
  const library = useDesk((st) => st.library);
  const pins = useLayout((s) => s.clips);
  const active = useSounds((s) => s.active);
  const automatic = useSounds((s) => s.automatic);
  const loop = useSounds((s) => s.loop);
  const draft = useSounds((s) => s.draft);
  const [order, sort] = useState('Library');
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const input = useRef<HTMLInputElement>(null);
  const all = useMemo(() => [...builtIn, ...entriesFor(assets)], [assets]);
  const needle = query.trim().toLowerCase();
  const matches = (o: Entry) =>
    !needle || [o.name, o.tags, o.type, o.group].join(' ').toLowerCase().includes(needle);
  const sorted = (rows: Entry[]) => {
    const list = [...rows];
    if (order === 'Duration') list.sort((a, b) => a.duration - b.duration);
    if (order === 'Name') list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  };
  const visible = sorted(all.filter(matches));
  const item = visible.find((o) => o.id === library) ?? visible[0];
  const searching = needle.length > 0;
  const inGroup = (o: Entry, g: string) => (g === 'Favorites' ? pins.includes(o.id) : o.type === g);
  const groupRows = (g: string) => visible.filter((o) => inGroup(o, g));
  const studioGroups = [...new Set(builtIn.map((o) => o.group))];
  const isOpen = (g: string, fallback: boolean) => searching || (openGroups[g] ?? fallback);
  const toggle = (g: string) => (e: React.ToggleEvent<HTMLDetailsElement>) => {
    // Capture now: React nulls currentTarget after dispatch, before the
    // state updater runs during render.
    const open = e.currentTarget.open;
    setOpenGroups((prev) => (prev[g] === open ? prev : { ...prev, [g]: open }));
    syncVertical();
  };

  useEffect(() => {
    const hide = () => {
      if (document.hidden) stopSoundPreview();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      stopAudition();
    };
  }, []);

  const choose = (o: Entry) => {
    stopSoundPreview();
    desk({ library: o.id });
    if (useSounds.getState().automatic) previewSound(o);
  };
  function drag(e: DragEvent, o: Entry) {
    e.stopPropagation();
    const use = draft?.id === o.id && !!o.recipe;
    e.dataTransfer.effectAllowed = 'copy';
    if (use && draft)
      e.dataTransfer.setData(
        'kinetic/synth',
        JSON.stringify({ recipe: draft.tone, name: draft.name, tags: draft.tags })
      );
    else if (o.type === 'Studio' && o.recipe)
      e.dataTransfer.setData(
        'kinetic/synth',
        JSON.stringify({ recipe: o.recipe, name: o.name, tags: o.tags })
      );
    else e.dataTransfer.setData('kinetic/asset', o.id);
  }
  const row = (o: Entry, siblings: Entry[], i: number) => (
    <div
      key={o.id}
      role="button"
      tabIndex={0}
      aria-label={o.name}
      aria-pressed={item?.id === o.id}
      className={cx(b.tile, item?.id === o.id && b.selected)}
      draggable
      data-sound-row=""
      onDragStart={(e) => drag(e, o)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          previewSound(o);
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.stopPropagation();
          e.preventDefault();
          const next = e.key === 'ArrowDown' ? i + 1 : i - 1;
          if (siblings[next]) {
            choose(siblings[next]);
            e.currentTarget.parentNode?.querySelectorAll<HTMLElement>('[data-sound-row]')[next]?.focus();
          }
        }
      }}
      onClick={() => {
        if (item?.id !== o.id || automatic) choose(o);
      }}
      onDoubleClick={(e) => {
        if (!automatic && !(e.target as Element).closest('button')) previewSound(o);
      }}
    >
      <button
        type="button"
        {...tip((active === o.id ? 'Stop ' : 'Preview ') + o.name)}
        onClick={(e) => {
          e.stopPropagation();
          previewSound(o);
        }}
      >
        <Icon name={active === o.id ? 'Square' : 'Play'} size={14} />
      </button>
      <div className={b.identity}>
        <b>{o.name}</b>
        <small>
          {o.group} · {o.duration.toFixed(2)}s
        </small>
      </div>
      <div className={b.trace}>
        <Preview entry={o} />
      </div>
      <span className={b.tags}>{o.tags || o.type}</span>
      <span>{o.duration.toFixed(2)} s</span>
      <button
        type="button"
        {...tip((pins.includes(o.id) ? 'Unpin ' : 'Pin ') + o.name)}
        aria-pressed={pins.includes(o.id)}
        onClick={(e) => {
          e.stopPropagation();
          favorite('clips', o.id);
        }}
      >
        <Icon name="Star" size={14} />
      </button>
      <button
        type="button"
        {...tip('Edit sound ' + o.name)}
        onClick={(e) => {
          e.stopPropagation();
          openSoundDesign(o);
        }}
      >
        <Icon name="SlidersHorizontal" size={14} />
      </button>
    </div>
  );
  const head = (name: string, count: number, icon: string) => (
    <>
      <Icon name="ChevronRight" size={13} />
      <Icon name={icon} size={14} />
      {name} <small>{count}</small>
    </>
  );
  const studioRows = groupRows('Studio');
  return (
    <div className={b.browser} data-sounds-browser="">
      <div className={b.filter}>
        <select aria-label="Sort sounds" value={order} onChange={(e) => sort(e.target.value)}>
          <option>Library</option>
          <option>Name</option>
          <option>Duration</option>
        </select>
        <Q
          icon="Headphones"
          label="Preview on selection"
          active={automatic}
          onClick={() => useSounds.setState({ automatic: !automatic })}
        >
          Auto
        </Q>
        <Q icon="Repeat2" label="Loop preview" active={loop} onClick={() => setSoundLoop(!loop)} />
        <Action icon="Import" label="Import sounds" small onClick={() => input.current?.click()}>
          Import
        </Action>
        <input
          ref={input}
          hidden
          type="file"
          aria-label="Import audio files"
          accept="audio/*"
          multiple
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = '';
            if (!files.length) return;
            void importFiles(files, (items) => {
              const first = items[0];
              if (first) {
                desk({ library: first.id, search: '' });
                patchUI({ assetQ: '' });
              }
            });
          }}
        />
      </div>
      {studioRows.length > 0 && (
        <details
          className={b.sgroup}
          data-sound-group="Studio"
          open={isOpen('Studio', true)}
          onToggle={toggle('Studio')}
        >
          <summary>{head('Studio', studioRows.length, 'AudioLines')}</summary>
          {studioGroups.map((g) => {
            const rows = studioRows.filter((o) => o.group === g);
            if (!rows.length) return null;
            return (
              <details
                key={g}
                className={b.ssub}
                data-sound-group={g}
                open={isOpen(g, false)}
                onToggle={toggle(g)}
              >
                <summary>
                  <Icon name="ChevronRight" size={12} />
                  <Icon name={icons[g] ?? 'Folder'} size={13} />
                  {g} <small>{rows.length}</small>
                </summary>
                {rows.map((o, i) => row(o, rows, i))}
              </details>
            );
          })}
        </details>
      )}
      {(['Project', 'Takes', 'Favorites'] as const).map((g) => {
        const rows = groupRows(g);
        if (!rows.length) return null;
        return (
          <details
            key={g}
            className={b.sgroup}
            data-sound-group={g}
            open={isOpen(g, true)}
            onToggle={toggle(g)}
          >
            <summary>
              {head(g, rows.length, g === 'Favorites' ? 'Star' : g === 'Takes' ? 'Mic' : 'FolderOpen')}
            </summary>
            {rows.map((o, i) => row(o, rows, i))}
          </details>
        );
      })}
      {!visible.length && (
        <Blank icon="AudioLines" title={needle ? 'No matching sounds' : 'No sounds yet'}>
          {needle && (
            <Action label="Show all sounds" onClick={() => patchUI({ assetQ: '' })}>
              Clear filters
            </Action>
          )}
        </Blank>
      )}
      <div className={b.foot}>
        <span>{visible.length} sounds</span>
        <span>Drag to the timeline · Enter previews</span>
        <Q
          label="Sound design controls"
          icon="SlidersHorizontal"
          disabled={!item}
          onClick={() => item && openSoundDesign(item)}
        >
          Design
        </Q>
        <Action
          small
          label="Place selected sound"
          icon="Plus"
          disabled={!item || !signalFor(item, draft)?.channels}
          onClick={() => item && placeSound(item, true)}
        >
          Place
        </Action>
      </div>
    </div>
  );
}

/**
 * The sound designer as a floating window: audition, destination track,
 * pitch/duration shaping for synth sounds, naming and placing. Draggable
 * and resizable like the asset preview.
 */
export function SoundDesignFloat() {
  const designOpen = useSounds((s) => s.designOpen);
  const active = useSounds((s) => s.active);
  const loop = useSounds((s) => s.loop);
  const sc = useEditor(selectScene);
  const lane = useDesk((st) => st.lane);
  const { item, studio, custom, recipe, name, tags, signal } = useSelectedSound();

  useEffect(() => {
    if (active && item && active === item.id && signal) player?.update(signal, loop);
  }, [active, item, signal, loop]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stopSoundPreview();
    };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);

  if (!designOpen) return null;
  const rows = tracks(sc).filter((t) => t.kind === 'audio');
  const target = rows.some((t) => t.id === lane) ? lane : '';
  const change = (delta: Partial<Tone>) => {
    if (!recipe || !item) return;
    useSounds.setState({ draft: { id: item.id, name, tags, tone: { ...recipe, ...delta } } });
  };
  function label(v: string, tag = false) {
    if (!item) return;
    if (studio || custom) {
      if (recipe)
        useSounds.setState({
          draft: { id: item.id, name: tag ? name : v, tags: tag ? v : tags, tone: recipe },
        });
      return;
    }
    mutate(() => {
      const m = media(item.id);
      if (m) {
        if (tag) m.soundTags = v;
        else if (v) m.name = v;
      }
    });
  }
  return (
    <FloatWindow
      title="Sound design"
      sub={item ? `${name} · ${item.group}` : 'Nothing selected'}
      icon="SlidersHorizontal"
      onClose={closeSoundDesign}
      width={380}
      minWidth={300}
      ariaLabel="Sound design"
      rootProps={{ 'data-sound-design': '' }}
    >
      <div className={b.floatBody}>
        <div className={b.designScroll}>
          {item && (
            <section className={s.box} key={item.id}>
              <Heading
                icon={icons[item.group] ?? 'Volume2'}
                tail={
                  <span className={s.badge}>
                    {studio ? 'Studio synth' : custom ? 'Variation' : item.type}
                  </span>
                }
              >
                {name}
              </Heading>
              <Line>
                <Action
                  label="Audition sound"
                  icon={active === item.id ? 'Square' : 'Play'}
                  onClick={() => previewSound(item)}
                />
                <List label="Sound destination" value={target} onSet={(v) => desk({ lane: v })} compact>
                  <option value="">New audio track</option>
                  {rows.map((t) => (
                    <option value={t.id} key={t.id}>
                      {t.name}
                    </option>
                  ))}
                </List>
                <Action
                  label="Add sound at playhead"
                  icon="Plus"
                  accent
                  disabled={!signal?.channels}
                  onClick={() => placeSound(item, true)}
                >
                  Place
                </Action>
              </Line>
              <div
                className={b.preview}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  previewSound(item, ((e.clientX - r.left) / r.width) * (signal?.duration ?? item.duration));
                }}
                {...tip('Preview from here')}
              >
                <Peaks signal={signal} duration={signal?.duration ?? item.duration} />
              </div>
              <Line className={b.format}>
                <span>{item.group}</span>
                <span>{signal?.sr ? `${signal.sr / 1000} kHz` : ''}</span>
                <span>
                  {signal?.channels?.length === 1 ? 'Mono' : signal?.channels ? 'Stereo' : 'Offline'}
                </span>
              </Line>
              {recipe && (
                <>
                  <Param
                    label="Pitch"
                    min={-24}
                    max={24}
                    unit="st"
                    value={recipe.pitch}
                    onSet={(pitch) => change({ pitch })}
                  />
                  <Param
                    label="Duration"
                    value={recipe.seconds}
                    min={0.04}
                    max={16}
                    step={0.01}
                    unit="s"
                    onSet={(seconds) => change({ seconds })}
                  />
                </>
              )}
              <Heading icon="Tags">Label and tags</Heading>
              <Line className={b.inputs}>
                <Name key={'label' + item.id} value={name} label="Sound label" onSet={(v) => label(v)} />
                <Name
                  key={'tags' + item.id}
                  value={tags}
                  label="Sound tags"
                  placeholder="Tags…"
                  onSet={(v) => label(v, true)}
                />
              </Line>
              {recipe && (
                <Line>
                  <Action
                    label="Save sound variation"
                    icon="Save"
                    disabled={!studio && !custom}
                    small
                    onClick={() => placeSound(item, false)}
                  >
                    Save variation
                  </Action>
                  <Action
                    label="Reset sound design"
                    icon="RotateCcw"
                    small
                    onClick={() => useSounds.setState({ draft: undefined })}
                  />
                </Line>
              )}
              {!signal && (
                <Action icon="Link" label="Relink audio" onClick={() => run('relink', item.id)}>
                  Relink
                </Action>
              )}
              <Hint>
                Click the waveform to audition from that point. Studio sounds are synthesized locally. Saving
                a variation keeps the original.
              </Hint>
            </section>
          )}
          {!item && (
            <Blank title="Nothing selected" icon="AudioLines">
              <Hint>Choose a sound or change the filters.</Hint>
            </Blank>
          )}
        </div>
      </div>
    </FloatWindow>
  );
}
