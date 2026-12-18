import { Pane, Q, useWork } from '@/desk/Shell';
import { favorite, useLayout } from '@/desk/prefs';
import { Search } from '@/desk/Pool';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Icon, cx, tip } from '@/components/controls';
import { readUI, useEditor, selectScene, editor } from '@/state/editor';
import { mutate } from '@/state/history';
import { media } from '@/state/access';
import { sources } from '@/engine/compositor';
import type { Sound } from '@/engine/types';
import { go } from '@/engine/transport';
import { importFiles } from '@/engine/io';
import { run } from '@/commands/registry';
import { Action, Blank, Heading, Hint, Line, List, Name, Param } from './Common';
import { showEdit, useDesk, desk } from './desk';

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
const groups = ['All', 'Studio', 'Project', 'Takes', 'Favorites'];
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
export function Sounds() {
  const sc = useEditor(selectScene),
    assets = useEditor((st) => st.project.media),
    { library, search, lane } = useDesk();
  const { frame, show } = useWork();
  const pins = useLayout((s) => s.clips);
  const [order, sort] = useState('Library'),
    [automatic, auto] = useState(false),
    [loop, repeat] = useState(false),
    [tiles, grid] = useState(false);
  const [tab, filter] = useState('All'),
    [active, playing] = useState(''),
    [draft, modify] = useState<{ id: string; tone: Tone; name: string; tags: string }>();
  const input = useRef<HTMLInputElement>(null),
    player = useRef<ReturnType<typeof audition>>(undefined);
  const user = assets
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
  const all = [...builtIn, ...user];
  const belongs = (o: Entry, n: string) =>
    n === 'All' || o.type === n || o.group === n || (n === 'Favorites' && pins.includes(o.id));
  const list = all.filter(
    (o) =>
      belongs(o, tab) &&
      [o.name, o.tags, o.type, o.group].join(' ').toLowerCase().includes(search.trim().toLowerCase())
  );
  if (order === 'Duration') list.sort((a, b) => a.duration - b.duration);
  if (order === 'Name') list.sort((a, b) => a.name.localeCompare(b.name));
  const item = list.find((o) => o.id === library) ?? list[0];
  const studio = item?.type === 'Studio',
    current = draft?.id === item?.id ? draft : undefined;
  const name = current?.name ?? item?.name,
    tags = current?.tags ?? item?.tags,
    recipe = current?.tone ?? item?.recipe;
  const custom = !!current && !!recipe;
  const signal = useMemo(
    () => (recipe && (studio || custom) ? design(recipe) : item ? sources[item.id] : undefined),
    [recipe, studio, custom, item?.id]
  );
  const rows = tracks(sc).filter((t) => t.kind === 'audio'),
    target = rows.some((t) => t.id === lane) ? lane : '';
  const stop = () => {
    player.current = undefined;
    stopAudition();
    playing('');
  };
  // Never leave a loop audible after the selected sound or its controls disappear.
  const reachable = !!(frame.get('sounds') || frame.get('design'));
  useEffect(() => {
    if (active && (item?.id !== active || !reachable)) stop();
    else if (active && signal) player.current?.update(signal, loop);
  }, [item?.id, reachable, active, signal, loop]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      stopAudition();
    };
  }, []);
  const change = (delta: Partial<Tone>) => {
    if (!recipe) return;
    modify({ id: item.id, name, tags, tone: { ...recipe, ...delta } });
  };
  function label(v: string, tag = false) {
    if (studio || custom) {
      if (recipe) modify({ id: item.id, name: tag ? name : v, tags: tag ? v : tags, tone: recipe });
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
  function play(o: Entry, offset?: number) {
    if (offset === undefined && active === o.id) return stop();
    stop();
    desk({ library: o.id });
    playing(o.id);
    player.current = audition(
      o.id === item.id ? signal : o.type === 'Studio' && o.recipe ? design(o.recipe) : sources[o.id],
      () => playing(''),
      offset ?? 0,
      16,
      loop
    );
  }
  function drag(e: DragEvent, o: Entry) {
    e.stopPropagation();
    const use = o.id === item.id && recipe && (studio || custom);
    e.dataTransfer.effectAllowed = 'copy';
    if (use || o.type === 'Studio')
      e.dataTransfer.setData(
        'kinetic/synth',
        JSON.stringify(use ? { recipe, name, tags } : { recipe: o.recipe, name: o.name, tags: o.tags })
      );
    else e.dataTransfer.setData('kinetic/asset', o.id);
  }
  function put(place: boolean) {
    if (!item || !signal?.channels) return;
    stop();
    const frame = readUI().frame;
    let track = target;
    mutate(
      () => {
        const m = (studio || custom) && recipe ? storeDesign(recipe, name, tags) : media(item.id);
        if (!m) return;
        if (place) track = laneId(insertClip(m, { mode: 'Sound only', frame, lane: target }));
        else {
          desk({ library: m.id, search: '' });
          filter('Project');
          modify(undefined);
        }
      },
      place ? 'Sound added at playhead' : 'Variation saved to Assets'
    );
    if (place) {
      showEdit('Cut', { lane: track });
      if (!editor().playing) go(frame);
    }
  }
  const choose = (o: Entry) => {
    if (!o) return;
    stop();
    desk({ library: o.id });
    if (automatic) play(o);
  };
  const bins = (names: string[]) =>
    names.map((g) => (
      <button
        key={g}
        type="button"
        {...tip(g + ' sounds')}
        aria-pressed={tab === g}
        onClick={() => {
          stop();
          filter(g);
          if (frame.mobile || !frame.get('sounds')) show('sounds');
        }}
      >
        <Icon
          name={
            icons[g] ??
            (g === 'Favorites'
              ? 'Star'
              : g === 'Takes'
                ? 'Mic'
                : g === 'Studio'
                  ? 'AudioLines'
                  : g === 'Project'
                    ? 'FolderOpen'
                    : 'ListMusic')
          }
          size={14}
        />
        <b>{g}</b>
        <small>{all.filter((o) => belongs(o, g)).length}</small>
      </button>
    ));
  return (
    <>
      <Pane id="shelves">
        <div className={b.bins}>
          {bins(groups)}
          <div className={s.caption}>Studio sounds</div>
          {bins([...new Set(builtIn.map((o) => o.group))])}
        </div>
      </Pane>
      <Pane
        id="sounds"
        tag={`${list.length} sounds`}
        tools={
          <Q
            icon={tiles ? 'List' : 'Grid2X2'}
            label="Tile sound browser"
            active={tiles}
            onClick={() => grid(!tiles)}
          />
        }
      >
        <div className={b.filter}>
          <Search
            label="Search sounds"
            text={search}
            set={(search) => {
              stop();
              desk({ search });
            }}
          />
          <select aria-label="Sort sounds" value={order} onChange={(e) => sort(e.target.value)}>
            <option>Library</option>
            <option>Name</option>
            <option>Duration</option>
          </select>
          <Q
            icon="Headphones"
            label="Preview on selection"
            active={automatic}
            onClick={() => auto(!automatic)}
          >
            Auto
          </Q>
          <Q
            icon="Repeat2"
            label="Loop preview"
            active={loop}
            onClick={() => {
              repeat(!loop);
            }}
          />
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
                  filter('Project');
                  desk({ library: first.id, search: '' });
                }
              });
            }}
          />
        </div>
        <div className={cx(s.scroll, b.gallery, tiles && b.tiles)}>
          {list.map((o, i) => (
            <div
              key={o.id}
              role="button"
              tabIndex={0}
              aria-label={o.name}
              aria-pressed={o === item}
              className={cx(b.tile, o === item && b.selected)}
              draggable
              onDragStart={(e) => drag(e, o)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  play(o);
                }
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.stopPropagation();
                  e.preventDefault();
                  const next = e.key === 'ArrowDown' ? i + 1 : i - 1;
                  if (list[next]) {
                    choose(list[next]);
                    (e.currentTarget.parentNode?.children[next] as HTMLElement)?.focus();
                  }
                }
              }}
              onClick={() => {
                if (item !== o || automatic) choose(o);
              }}
              onDoubleClick={(e) => {
                if (!automatic && !(e.target as Element).closest('button')) play(o);
              }}
            >
              <button
                type="button"
                {...tip((active === o.id ? 'Stop ' : 'Preview ') + o.name)}
                onClick={(e) => {
                  e.stopPropagation();
                  play(o);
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
                  choose(o);
                  show('design');
                }}
              >
                <Icon name="SlidersHorizontal" size={14} />
              </button>
            </div>
          ))}
          {!list.length && (
            <Blank
              icon="AudioLines"
              title={tab === 'Takes' ? 'No matching voice takes' : 'No matching sounds'}
            >
              <Action
                label="Show all sounds"
                onClick={() => {
                  filter('All');
                  desk({ search: '' });
                }}
              >
                Clear filters
              </Action>
            </Blank>
          )}
        </div>
        <div className={b.foot}>
          <span>
            {tab} · {list.length}
          </span>
          <span>Drag to the timeline · Enter previews</span>
          <Q label="Sound design controls" icon="SlidersHorizontal" onClick={() => show('design')}>
            Design
          </Q>
          <Action
            small
            label="Place selected sound"
            icon="Plus"
            disabled={!signal?.channels}
            onClick={() => put(true)}
          >
            Place
          </Action>
        </div>
      </Pane>
      <Pane id="design">
        <div className={s.scroll}>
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
                  onClick={() => play(item)}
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
                  onClick={() => put(true)}
                >
                  Place
                </Action>
              </Line>
              <div
                className={b.preview}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  play(item, ((e.clientX - r.left) / r.width) * (signal?.duration ?? item.duration));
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
                    onClick={() => put(false)}
                  >
                    Save variation
                  </Action>
                  <Action
                    label="Reset sound design"
                    icon="RotateCcw"
                    small
                    onClick={() => modify(undefined)}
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
      </Pane>
    </>
  );
}
