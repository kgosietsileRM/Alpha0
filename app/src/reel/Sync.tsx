import { Pane, Q } from '@/desk/Shell';
import { gesture } from '@/app/gesture';
import { inputDialog } from '@/components/Fields';
import { automate } from '@/desk/automation';
import { pref } from '@/desk/prefs';
import { useState, useEffect, useMemo, useRef } from 'react';
import { cx, tip } from '@/components/controls';
import { say } from '@/app/overlays';
import { sources } from '@/engine/compositor';
import { go, pause } from '@/engine/transport';
import { patchUI, selectCurrent, selectScene, editor, readUI, useEditor, selectLayer } from '@/state/editor';
import { L, scene } from '@/state/access';
import { commit, mutate } from '@/state/history';
import { channelsFor } from '@/nodes/channels';
import { baseValue } from '@/model/interpolate';
import { clamp, rnd } from '@/model/math';
import type { Layer, Scene, Marker } from '@/model/types';
import { Action, Blank, Heading, Hint, Line, List, Name, Param, Field } from './Common';
import { bands, type Band, type Reaction } from './types';
import { isClip, pair } from './timing';
import { showEdit, showSounds } from './desk';
import { clipBand, response } from './bands';
import { stamp, tempo, installBeats, bakeResponse, snapPose, snapStart } from './cues';
import { analyzeBeats } from './nativeBeats';

import s from './Desk.module.css';
import a from './Sync.module.css';

const clean = (l: Layer) =>
  channelsFor(l).filter(
    ([k]) => k !== 'source' && !k.startsWith('node') && !l.props[k]?.control && !k.startsWith('a2_')
  );
function settings(t: Layer, l: Layer, sc: Scene, key: string): Reaction {
  const base = baseValue(t, key, readUI().frame, sc),
    low = key === 'opacity' ? 18 : base,
    high = key === 'opacity' ? 100 : key === 'level' ? 6 : low + (key === 'rot' ? 30 : 60);
  return { key, source: l.id, low: rnd(low), high: rnd(high), gain: 2, smooth: 1, band: 'Full' };
}
// A sampled preview follows clip trims, retiming and the response filter.
function Trace({
  l,
  sc,
  band,
  react,
  whole,
  markers,
}: {
  l?: Layer;
  sc: Scene;
  band: Band;
  react?: Reaction;
  whole?: boolean;
  markers?: Marker[];
}) {
  const first = l && !whole ? l.in : 0,
    limit = l && !whole ? l.out : sc.n,
    len = Math.max(1, limit - first);
  const signal = l && sources[l.src];
  const f = useEditor((s) => s.ui.frame);
  const [moving, move] = useState<{ id: string; at: number }>();
  const d = useMemo(() => {
    if (!l || !signal) return '';
    let path = '';
    const n = Math.min(whole ? 710 : 290, len);
    for (let i = 0; i < n; i++) {
      const t = first + Math.floor((i * len) / n);
      const val = react
        ? (response(react, l, t, sc, signal) - Math.min(react.low, react.high)) /
          (Math.abs(react.high - react.low) || 1)
        : Math.sqrt(clipBand(l, t, sc, signal, band));
      path += (i ? 'L' : 'M') + rnd((1000 * i) / n, 1) + ',' + rnd(98 - clamp(val, 0, 1) * 96, 1);
    }
    return path + 'L1000,98L1000,101L0,101Z';
  }, [
    first,
    len,
    sc.fps,
    l,
    signal,
    band,
    whole,
    react?.band,
    react?.smooth,
    react?.gain,
    react?.high,
    react?.low,
  ]);
  return (
    <div
      className={cx(a.trace, whole && a.sheet, react && a.result)}
      data-trace={whole ? 'sheet' : react ? 'response' : 'signal'}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        pause();
        const r = e.currentTarget.getBoundingClientRect();
        const at = (x: number) => clamp(Math.floor(((x - r.left) / r.width) * len) + first, first, limit - 1);
        go(at(e.clientX));
        gesture(e.nativeEvent, (_x, _y, ev) => go(at(ev.clientX)), undefined, 'ew-resize', 0);
      }}
    >
      <svg
        preserveAspectRatio="none"
        viewBox="0 0 1000 100"
        role="img"
        aria-label={react ? 'Response curve' : band + ' signal'}
      >
        <path d={d} vectorEffect="non-scaling-stroke" />
      </svg>
      {markers?.map((m) => {
        const pos = moving?.id === m.id ? moving.at : m.f;
        return (
          <button
            key={m.id}
            data-point={m.id}
            type="button"
            style={{ left: (100 * pos) / sc.n + '%', color: m.color }}
            {...tip(m.name + ' · ' + pos + ' f|Drag to move')}
            onClick={(e) => {
              if (e.detail === 0) {
                pause();
                go(m.f);
              }
            }}
            onPointerDown={(e) => {
              if (e.button) return;
              e.stopPropagation();
              e.preventDefault();
              const w = e.currentTarget.parentElement!.getBoundingClientRect().width;
              const clip = m.sync === 'Beat' ? L(m.layer) : undefined;
              let to = m.f;
              gesture(
                e.nativeEvent,
                (dx) => {
                  to = clamp(Math.round(m.f + (dx / w) * sc.n), clip?.in ?? 0, (clip?.out ?? sc.n) - 1);
                  move({ id: m.id, at: to });
                },
                (did) => {
                  move(undefined);
                  if (did && to !== m.f)
                    mutate(() => {
                      const point = scene().markers.find((t) => t.id === m.id);
                      if (point) point.f = to;
                    });
                  if (!did) pause();
                  if (!editor().playing) go(to);
                },
                'ew-resize',
                3,
                () => move(undefined)
              );
            }}
          >
            {moving?.id === m.id && <small>{pos} f</small>}
          </button>
        );
      })}
      {f >= first && f < limit && <i style={{ left: (100 * (f - first)) / len + '%' }} />}
    </div>
  );
}
function Driver({ target: t, source: l, sc }: { target: Layer; source: Layer; sc: Scene }) {
  const range = useEditor((st) => st.ui.range),
    f = useEditor((st) => st.ui.frame);
  const rules = clean(t),
    old = t.reel?.react;
  const source = old?.source === l.id;
  const [draft, set] = useState<Reaction>(),
    [step, every] = useState(1);
  const current =
    draft ??
    (source ? old : undefined) ??
    settings(t, l, sc, rules.find(([k]) => k === 'opacity')?.[0] ?? rules[0][0]);
  const on = source && !old?.off,
    a = on ? old : current;
  function apply(live: boolean, next: Reaction) {
    mutate(() => {
      const target = L(t.id);
      if (target && !target.lock) (target.reel ??= {}).react = { ...next, off: !live };
    });
    set(undefined);
  }
  function change(diff: Partial<Reaction>) {
    const next = { ...a, ...diff };
    if (on) apply(true, next);
    else set(next);
  }
  const start = Math.max(t.in, range?.a ?? sc.work[0]),
    end = Math.min(t.out, range?.b ?? sc.work[1]);
  const signal = sources[l.src];
  const valid = !t.lock && !t.props[a.key]?.bake && !t.props[a.key]?.expr && !t.props[a.key]?.link;
  function bake() {
    let count = 0;
    mutate(() => {
      count = bakeResponse(scene(), L(l.id)!, L(t.id)!, signal, a, start, end, step);
      selectLayer(t.id);
      patchUI({ prop: a.key, section: 'transform' });
    });
    say(`${count} editable keys · live response off`);
    set(undefined);
  }
  return (
    <>
      <Line>
        <List
          label="Driven property"
          value={a.key}
          onSet={(key) => change({ ...settings(t, l, sc, key), band: a.band })}
        >
          {rules.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </List>
        <List label="Response band" value={a.band} onSet={(band) => change({ band: band as Band })}>
          {bands.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </List>
      </Line>
      <Line>
        <Field label="Quiet" value={a.low} step={0.1} onSet={(low) => change({ low })} />
        <Field label="Loud" step={0.1} value={a.high} onSet={(high) => change({ high })} />
        <div className={aStyles.read}>
          <span>Result</span>
          <b>{rnd(response(a, l, f, sc, signal), 2)}</b>
        </div>
      </Line>
      <Trace l={l} sc={sc} band={a.band} react={a} />
      <Param
        label="Sensitivity"
        min={0.1}
        max={12}
        step={0.1}
        value={a.gain}
        unit="×"
        onSet={(gain) => change({ gain })}
      />
      <Param
        label="Smoothing"
        min={0}
        max={24}
        value={a.smooth}
        unit="f"
        onSet={(smooth) => change({ smooth })}
      />
      <Line className={s.wrap}>
        <Action
          label="Live response"
          icon="Activity"
          on={on}
          disabled={!valid}
          onClick={() => apply(true, a)}
        >
          Live response
        </Action>
        <Action
          label="Turn response off"
          on={!old || !!old.off}
          disabled={!old || t.lock}
          onClick={() => old && apply(false, old)}
        >
          Off
        </Action>
        <Action
          label="Bake editable keys"
          icon="DiamondPlus"
          disabled={!valid || start >= end}
          onClick={bake}
        >
          Bake keys
        </Action>
      </Line>
      <Line>
        <Field label="Key spacing" value={step} min={1} max={60} unit="f" onSet={every} />
        <div className={aStyles.explain}>
          <Hint>
            {!valid
              ? 'Unlock the target or clear existing property drivers.'
              : `Bake replaces keys ${start}–${end - 1}f in the ${range ? 'selection' : 'work area'}. Live leaves keys intact.`}
          </Hint>
        </div>
      </Line>
    </>
  );
}
const aStyles = a;
function liveTap() {
  const sc = scene(),
    f = readUI().frame;
  if (sc.markers.some((m) => m.sync === 'Tap' && m.f === f) || editor().pending) return;
  editor().beginEdit();
  stamp(sc, f, 'Tap');
  commit();
}
export function Sync() {
  const sc = useEditor(selectScene),
    l = useEditor(selectCurrent),
    f = useEditor((s) => s.ui.frame),
    snap = useEditor((s) => s.ui.snap && s.ui.snapMarkers);
  const [src, setSrc] = useState(''),
    [target, setTarget] = useState(''),
    [band, setBand] = useState<Band>('Full'),
    [sense, threshold] = useState(65),
    [gap, spacing] = useState(Math.max(2, Math.round(sc.fps * 0.27))),
    [label, name] = useState(''),
    [within, setWithin] = useState(4);
  const clips = sc.layers.filter((t) => isClip(t) && sources[t.src]?.channels && !t.reel?.silent);
  const audio =
    clips.find((t) => t.id === (src || l?.reel?.react?.source)) ??
    clips.find((t) => t.id === l?.id || t.id === l?.reel?.pair) ??
    clips[0];
  const layers = sc.layers.filter((t) => !t.nodeGraph && t.type !== 'group' && clean(t).length > 0),
    dest =
      layers.find((t) => t.id === (target || l?.id)) ?? layers.find((t) => t.type !== 'audio') ?? layers[0];
  const markers = sc.markers.filter((m) => m.sync).sort((a, b) => a.f - b.f),
    points = markers.map((m) => m.f);
  const taps = markers.filter((m) => m.sync === 'Tap'),
    beats = markers.filter((m) => m.sync === 'Beat' && m.layer === audio?.id);
  const pulse = taps.length > 1 ? taps : beats;
  const bpm = tempo(
    pulse.map((m) => m.f),
    sc.fps
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() !== 't' ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.repeat ||
        (e.target as Element)?.closest('input,select,textarea,[contenteditable]') ||
        !document.querySelector('#modal[hidden]')
      )
        return;
      e.stopPropagation();
      e.preventDefault();
      liveTap();
    };
    document.addEventListener('keydown', key, true);
    return () => document.removeEventListener('keydown', key, true);
  }, []);
  const sound = audio && sources[audio.src];
  const [analyzing, setAnalyzing] = useState(false);
  const mounted = useRef(true),
    running = useRef(false);
  const latest = useRef({ audio, sound, band, sense, gap });
  latest.current = { audio, sound, band, sense, gap };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function analyze() {
    if (!audio || running.current || editor().pending) return;
    running.current = true;
    setAnalyzing(true);
    const revision = editor().revision,
      selected = { audio, sound, band, sense, gap };
    try {
      const beats = await analyzeBeats(audio, sc, sound, band, sense / 100, gap);
      const current = latest.current;
      if (
        !mounted.current ||
        editor().pending ||
        editor().revision !== revision ||
        scene() !== sc ||
        current.audio?.id !== selected.audio.id ||
        current.sound !== selected.sound ||
        current.band !== selected.band ||
        current.sense !== selected.sense ||
        current.gap !== selected.gap ||
        sources[selected.audio.src] !== selected.sound ||
        !L(selected.audio.id)
      )
        return;
      let count = 0;
      mutate(() => {
        count = installBeats(scene(), L(selected.audio.id)!, beats);
        patchUI({ showMarkers: true });
      });
      say(
        count
          ? `${count} beat cues · ${band.toLowerCase()} signal`
          : 'No clear attacks. Try another band or add cues by hand.',
        'Activity'
      );
    } catch (error) {
      console.warn('Beat analysis failed.', error);
      if (mounted.current) say('Could not analyze this clip.', 'Info');
    } finally {
      running.current = false;
      if (mounted.current) setAnalyzing(false);
    }
  }

  const toSnap = (kind: 'keys' | 'cut') => {
    if (!dest) return;
    let n = 0;
    mutate(() => {
      const t = L(dest.id)!;
      n = kind === 'cut' ? Number(snapStart(scene(), t, points, within)) : snapPose(t, points, within);
    });
    say(
      n
        ? kind === 'cut'
          ? 'Cut aligned'
          : `${n} pose times aligned`
        : 'No nearby move available · check source handles and distance',
      'Info'
    );
  };
  const clip = dest && isClip(dest) ? dest : undefined;
  function jump(next: boolean) {
    pause();
    const to = next
      ? (points.find((p) => p > f) ?? points[0])
      : (points
          .slice()
          .reverse()
          .find((p) => p < f) ?? points.at(-1));
    if (to !== undefined) go(to);
  }
  return (
    <>
      <Pane id="detect">
        <div className={s.scroll}>
          <section className={cx(s.box, a.detection)}>
            <Heading icon="AudioWaveform" tail={bpm ? <span className={s.badge}>≈ {bpm} BPM</span> : null}>
              Beat detection
            </Heading>
            {audio ? (
              <>
                <List label="Signal source" value={audio.id} onSet={setSrc} compact>
                  {clips.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.in}f
                    </option>
                  ))}
                </List>
                <Trace l={audio} sc={sc} band={band} />
                <div className={a.span}>
                  <span>{audio.in} f</span>
                  <span>{((audio.out - audio.in) / sc.fps).toFixed(2)} s</span>
                  <span>{audio.out - 1} f</span>
                </div>
                <div className={a.bands}>
                  {bands.map((b) => (
                    <button
                      type="button"
                      key={b}
                      aria-pressed={b === band}
                      aria-label={'Detect ' + b}
                      onClick={() => setBand(b)}
                    >
                      {b}
                      <i style={{ width: Math.min(100, clipBand(audio, f, sc, sound, b) * 200) + '%' }} />
                    </button>
                  ))}
                </div>
                <Param label="Detection" min={1} max={100} value={sense} unit="%" onSet={threshold} />
                <Line>
                  <Field
                    label="Min. spacing"
                    unit="f"
                    min={1}
                    max={Math.floor(sc.fps * 4)}
                    value={gap}
                    onSet={spacing}
                  />
                  <Action icon="Activity" accent label="Detect beats" disabled={analyzing} onClick={analyze}>
                    {analyzing ? 'Analyzing…' : 'Detect beats'}
                  </Action>
                </Line>
                {bpm >= 20 && bpm <= 500 && (
                  <Action
                    small
                    icon="ListMusic"
                    label="Use detected tempo in Cut"
                    onClick={() => {
                      automate({ tempo: bpm, origin: pulse[0].f });
                      pref({ guides: true });
                      showEdit('Cut');
                      say(`${bpm} BPM · grid starts at ${pulse[0].f} f`, 'ListMusic');
                    }}
                  >
                    Use {bpm} BPM grid in Cut
                  </Action>
                )}
                <Hint>
                  Detect attacks in the raw clip. Re-analyzing replaces only this clip’s detected cues.
                </Hint>
              </>
            ) : (
              <Hint>
                Add sound in Cut or Sounds to detect beats and drive a property. Manual cues still work.
              </Hint>
            )}
          </section>
        </div>
      </Pane>
      <Pane
        id="cues"
        tag={audio?.name}
        tools={
          <>
            <Q
              label="Previous cue"
              icon="ChevronLeft"
              disabled={!points.length}
              onClick={() => jump(false)}
            />
            <Q label="Next cue" icon="ChevronRight" disabled={!points.length} onClick={() => jump(true)} />
          </>
        }
      >
        <div className={s.scroll}>
          <section className={cx(s.box, a.overview)}>
            <div className={a.bar}>
              <Heading
                icon="Bookmark"
                tail={
                  <Action
                    small
                    on={snap}
                    label="Snap to cue markers"
                    icon="Magnet"
                    onClick={() => patchUI({ snap: !snap, snapMarkers: !snap })}
                  >
                    Snap
                  </Action>
                }
              >
                {markers.length} cues
              </Heading>
              <Line>
                <Name label="Cue label" placeholder="Cue name…" value={label} onSet={name} />
                <Action
                  label="Place manual cue"
                  icon="Plus"
                  onClick={() =>
                    mutate(() => {
                      stamp(scene(), f, 'Cue', undefined, label);
                      name('');
                    })
                  }
                >
                  Cue
                </Action>
                <Action label="Tap cue|T" icon="Activity" onClick={liveTap}>
                  Tap · T
                </Action>
              </Line>
              <div className={a.tally}>
                <span>{markers.filter((m) => m.sync === 'Beat').length} beats</span>
                <span>{taps.length} taps</span>
                <span>
                  {markers.length - markers.filter((m) => m.sync === 'Beat').length - taps.length} manual
                </span>
                {bpm ? <b>{bpm} BPM</b> : null}
              </div>
            </div>
            <Trace l={audio} sc={sc} band={band} markers={markers} whole />
            {markers.length ? (
              <>
                <Line>
                  <Action
                    small
                    icon="Trash2"
                    label="Clear sync cues"
                    onClick={() =>
                      mutate(() => {
                        scene().markers = scene().markers.filter((m) => !m.sync);
                      })
                    }
                  >
                    Clear cues
                  </Action>
                  <Hint>Drag cue flags to retime · Regular markers stay.</Hint>
                </Line>
                <div className={a.points}>
                  {markers.map((m) => (
                    <div key={m.id} data-cue={m.f} data-current={f === m.f}>
                      <button
                        type="button"
                        onClick={() => {
                          pause();
                          go(m.f);
                        }}
                      >
                        <i style={{ backgroundColor: m.color }} />
                        <b>{m.name}</b>
                        <span>{m.f} f</span>
                      </button>
                      <Q
                        label={'Rename ' + m.name}
                        icon="Pencil"
                        size={12}
                        onClick={() =>
                          inputDialog('Rename cue', 'Cue name', m.name, (text) => {
                            if (text.trim())
                              mutate(() => {
                                const mark = scene().markers.find((t) => t.id === m.id);
                                if (mark) mark.name = text.trim().slice(0, 96);
                              });
                          })
                        }
                      />
                      <Action
                        small
                        icon="X"
                        label={'Remove ' + m.name}
                        onClick={() =>
                          mutate(() => {
                            scene().markers = scene().markers.filter((x) => x.id !== m.id);
                          })
                        }
                      />
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <Hint>
                Tap T during playback, add a cue at the playhead or detect beats. Cues appear on both rulers.
              </Hint>
            )}
          </section>
        </div>
      </Pane>
      <Pane id="response">
        <div className={s.scroll}>
          {dest ? (
            <>
              <section className={s.box}>
                <Heading
                  icon="Activity"
                  tail={
                    <span className={s.badge}>
                      {dest.reel?.react && !dest.reel.react.off ? 'Live' : 'Off'}
                    </span>
                  }
                >
                  Animation response
                </Heading>
                <List
                  label="Animation target"
                  value={dest.id}
                  compact
                  onSet={(v) => {
                    setTarget(v);
                    if (!src) setSrc(audio?.id ?? '');
                  }}
                >
                  {layers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </List>
                {audio && <Driver key={dest.id + audio.id} target={dest} source={audio} sc={sc} />}
              </section>
              <section className={s.box}>
                <Heading icon="Magnet">Align to nearest cue</Heading>
                <Line className={s.wrap}>
                  <Field label="Within" min={1} max={240} value={within} unit="f" onSet={setWithin} />
                  <Action
                    label="Snap pose keys"
                    disabled={!points.length || dest.lock}
                    onClick={() => toSnap('keys')}
                  >
                    Pose keys
                  </Action>
                  {clip && (
                    <Action
                      label="Snap start cut"
                      disabled={!points.length || clip.lock || pair(clip, sc)?.lock}
                      onClick={() => toSnap('cut')}
                    >
                      Start cut
                    </Action>
                  )}
                </Line>
                <Hint>
                  Align poses together without merging key times. A shared cut rolls only as far as spare
                  frames allow.
                </Hint>
              </section>
            </>
          ) : (
            <Blank icon="Activity" title="Add a layer">
              <Action label="Open sounds" onClick={() => showSounds()}>
                Sounds
              </Action>
            </Blank>
          )}
        </div>
      </Pane>
    </>
  );
}
