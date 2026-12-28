import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { closeDialog, modal, say } from '@/app/overlays';
import { closeDrawer } from '@/app/workspace';
import { Icon, cx, tip } from '@/components/controls';
import { go } from '@/engine/transport';
import { outputShot } from '@/engine/outputRange';
import { clamp, pad } from '@/model/math';
import type { Scene } from '@/model/types';
import { scene } from '@/state/access';
import { patchUI, readUI, selectLayer, setFrame } from '@/state/editor';
import { mutate } from '@/state/history';
import { quickSelection } from '@/timeline/gestures';
import { scrollToLayer } from '@/timeline/viewport';
import {
  buildRoute,
  viewTiming,
  maxViews,
  namedAngle,
  paths,
  speeds,
  viewCamera,
  type Framing,
  type PathMode,
  type RouteSpec,
  type SavedAngle,
  type Speed,
} from './angles';
import {
  addTake,
  atFrame,
  cutList,
  readFraming,
  recordCamera,
  recordPlan,
  rollCut,
  splitShot,
} from './editorial';
import { Action, Hint, Choice, NumberBox, Interval, Reel, Transport } from './DirectorControls';
import { Compare, Proof, Screening } from './DirectorProof';
import { scoutView } from './work';
import s from './Director.module.css';
import { Checkbox, Range, Select } from '@/components/FormControls';

const tabs = ['Shots', 'Saved views', 'Sequence', 'Record'] as const;
type Tab = (typeof tabs)[number];
const icons = ['Film', 'Bookmark', 'Route', 'Video'];
interface Edit {
  doc: Scene;
  message: string;
  frame: number;
}
const note = (error: unknown) => (error instanceof Error ? error.message : 'Could not preview this shot.');
function attempt<T>(fn: () => T) {
  try {
    return { ok: true as const, value: fn() };
  } catch (e) {
    return { ok: false as const, error: note(e) };
  }
}
export function saveView(angle: Framing, title: string) {
  const sc = scene(),
    count = sc.views?.length ?? 0;
  if (count >= maxViews) return say('Open Director to remove a saved view first', 'Info');
  const view = namedAngle(angle, `${title} ${pad(count + 1)}`, readUI().frame);
  mutate(() => {
    sc.views = [...(sc.views ?? []), view];
  }, `Saved ${view.name} · Director (Shift D)`);
}
export function openDirector(mode: string) {
  const tab = tabs.find((t) => t === mode) ?? 'Shots';
  modal(
    'Director',
    <Screening>
      <Director original={scene()} start={tab} />
    </Screening>,
    { width: 952, icon: 'Film', nofooter: true, cls: s.shell, submit: () => false }
  );
}
function Details({ angle }: { angle: Framing }) {
  return (
    <div className={s.details}>
      <div>
        <small>{angle.projection === 'Orthographic' ? 'Ortho' : 'Lens'}</small>
        <span>
          {angle.projection === 'Orthographic'
            ? Math.round(angle.v.zoom) + '%'
            : Number(angle.v.lens.toFixed(1)) + ' mm'}
        </span>
      </div>
      <div>
        <small>Focus</small>
        <span>{Math.round(angle.v.focus)} px</span>
      </div>
      <div>
        <small>DOF blur</small>
        <span>{Math.round(angle.v.dof)} px</span>
      </div>
    </div>
  );
}
function ViewName({ view, rename }: { view: SavedAngle; rename: (v: string) => void }) {
  const [name, write] = useState(view.name);
  useEffect(() => write(view.name), [view.name]);
  return (
    <label className={s.field}>
      View name
      <input
        type="text"
        value={name}
        maxLength={60}
        onChange={(e) => write(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        onBlur={() => {
          const text = name.trim() || view.name;
          write(text);
          if (view.name !== text) rename(text);
        }}
      />
    </label>
  );
}
/** This is a private edit session. Neither a preview nor a cancelled batch
 * touches the playhead, graph, layer order, work area or undo history. */
function Director({ original, start }: { original: Scene; start: Tab }) {
  const [tab, choose] = useState<Tab>(start),
    [working] = useState(scoutView);
  const [frame, scrub] = useState(readUI().frame),
    [playing, play] = useState(false),
    [loop, repeat] = useState(false);
  const [stack, store] = useState<Edit[]>([{ doc: original, message: '', frame }]),
    [position, point] = useState(0);
  const [selected, select] = useState(original.views?.at(-1)?.id);
  const [settings, update] = useState<RouteSpec>({
    a: original.work[0],
    b: original.work[1],
    mode: 'Smooth',
    follow: true,
    blur: 18,
    step: Math.max(1, Math.ceil((original.work[1] - original.work[0]) / 550)),
    speed: 'Ease ends',
    reverse: false,
  });
  const [roll, trim] = useState<{ right: number; target: number }>();
  const [error, fail] = useState(''),
    [busy, busyAt] = useState<number>();
  const stop = useRef(false),
    body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [tab, !!roll]);
  useEffect(() => {
    stop.current = false;
    return () => {
      stop.current = true;
    };
  }, []);
  const item = stack[position],
    sc = item.doc,
    views = sc.views ?? [];
  const cuts = useMemo(() => cutList(sc), [sc]);
  const cut = cuts && atFrame(cuts, frame),
    index = cut ? cuts!.indexOf(cut) : -1;
  const current = views.find((v) => v.id === selected) ?? views.at(-1),
    viewIndex = current ? views.indexOf(current) : -1;
  const library = tab === 'Saved views',
    sequence = tab === 'Sequence',
    record = tab === 'Record';
  const range = record || sequence;
  const { a, b, step, mode, reverse, speed } = settings;
  const subjects = useMemo(
    () =>
      sc.layers.filter((l) => l.space && !l.guide && !['Light', 'Camera', 'World'].includes(l.space.role)),
    [sc]
  );
  const order = useMemo(
    () => (sequence && reverse ? sc.views?.slice().reverse() : sc.views),
    [sc, sequence, reverse]
  );
  const sequenceDoc = useMemo(
    () => (sequence && views.length >= 2 ? attempt(() => addTake(sc, buildRoute(sc, settings))) : null),
    [sc, sequence, settings, views.length]
  );
  const timing = useMemo(
    () => (sequenceDoc?.ok ? viewTiming(a, b, views.length, mode, speed) : undefined),
    [sequenceDoc, a, b, views.length, mode, speed]
  );
  const plan = useMemo(
    () => (record ? attempt(() => recordPlan(sc, a, b, step)) : null),
    [sc, a, b, step, record]
  );
  const trimmer = useMemo(
    () => (roll && cuts ? attempt(() => rollCut(sc, cuts, roll.right, roll.target)) : null),
    [roll, sc, cuts]
  );
  const timeline = sequenceDoc?.ok ? sequenceDoc.value : sc;
  const visibleCuts = useMemo(() => (timeline !== sc ? cutList(timeline) : cuts), [timeline, sc, cuts]);
  const visible = visibleCuts && atFrame(visibleCuts, frame);
  const label =
    (library && current ? current.name : (visible?.name ?? outputShot(timeline, frame)?.name)) ??
    'Default camera';
  const metrics = useMemo(
    () =>
      range || roll
        ? undefined
        : attempt(() => (library && current ? current : readFraming(timeline, frame))),
    [frame, library, current, timeline, range, roll]
  );
  const lo = range ? a : loop && cut ? cut.a : 0,
    hi = range ? b : loop && cut ? cut.b : sc.n;
  const loopTitle = range ? 'Loop range' : cut && cuts!.length > 1 ? 'Loop this shot' : 'Loop review';
  const issue = error || sequenceDoc?.error || plan?.error || trimmer?.error;
  const when = roll?.target ?? frame;
  const modified = position > 0;
  const blocked = busy !== undefined;
  function seek(f: number) {
    play(false);
    scrub(clamp(f, 0, sc.n - 1));
  }
  function toggle() {
    if (roll || blocked) return;
    if (!playing) {
      if (frame < lo || frame >= hi - 1) seek(lo);
      if (hi - lo <= 1) return;
    }
    play(!playing);
  }
  function advance() {
    if (frame + 1 < hi) scrub(frame + 1);
    else if (loop && hi - lo > 1) scrub(lo);
    else play(false);
  }
  function change(next: Tab, f = frame) {
    const ranged = next === 'Sequence';
    trim(undefined);
    fail('');
    choose(next);
    seek(ranged ? clamp(f, a, b - 1) : f);
  }
  function edit(doc: Scene, message: string, f = frame, next: Tab = tab) {
    const edits = [...stack.slice(0, position + 1), { doc, message, frame: f }];
    if (edits.length > 41) edits.splice(1, 1);
    store(edits);
    point(edits.length - 1);
    change(next, f);
  }
  function guarded(fn: () => void) {
    const result = attempt(fn);
    if (!result.ok) fail(result.error);
  }
  function history(d: number) {
    const j = position + d;
    if (!stack[j] || blocked) return;
    point(j);
    change(library ? 'Saved views' : 'Shots', stack[j].frame);
  }
  function commit() {
    if (scene() !== original) return fail('Reopen Director for the current scene.');
    const shot = outputShot(sc, frame),
      id = shot?.id.split(':')[0];
    const layer = sc.layers.find((l) => l.id === id);
    closeDialog();
    if (modified) {
      mutate(() => {
        Object.assign(original, { layers: sc.layers, work: sc.work, views: sc.views });
        if (!library) {
          setFrame(frame);
          if (layer) selectLayer(layer.id);
        }
        if (sc.layers.some((l) => l.space)) patchUI({ spaceOpen: true, tool: 'select' });
      }, 'Director · ' + item.message);
    }
    if (!library) {
      if (layer && !modified) selectLayer(layer.id);
      closeDrawer();
      go(frame, true);
      quickSelection();
      if (layer) scrollToLayer(layer.id);
    }
  }
  function rangeChange(values: Partial<RouteSpec>) {
    const v = { ...settings, ...values };
    update(v);
    seek(clamp(frame, v.a, v.b - 1));
    fail('');
  }
  function revise(next: SavedAngle[], message: string, id?: string) {
    if (id) select(id);
    edit({ ...sc, views: next }, message, frame, 'Saved views');
  }
  function save(shot?: Framing, title = 'Camera') {
    if (views.length >= maxViews) return fail(`Remove a view first (${maxViews} maximum).`);
    guarded(() => {
      const v = namedAngle(shot ?? readFraming(sc, frame), title + ' ' + pad(views.length + 1), frame);
      revise([...views, v], v.name + ' saved', v.id);
    });
  }
  function reorder(move: number) {
    if (!current || !views[viewIndex + move]) return;
    const next = views.slice();
    next.splice(viewIndex, 1);
    next.splice(viewIndex + move, 0, current);
    revise(next, 'Reordered saved views', current.id);
  }
  function addStill() {
    if (!current || !cut) return;
    guarded(() =>
      edit(
        addTake(sc, [viewCamera(sc, current, current.name, frame, cut.b)]),
        `Inserted ${current.name} · F ${frame}–${cut.b - 1}`,
        frame,
        'Shots'
      )
    );
  }
  function reviewEdge(right: number) {
    if (!cuts?.[right] || right === 0) return;
    play(false);
    trim({ right, target: cuts[right].a });
    fail('');
  }
  function setCut() {
    if (roll && trimmer?.ok) edit(trimmer.value, 'Moved cut to F ' + roll.target, roll.target, 'Shots');
  }
  async function capture() {
    if (!plan?.ok || blocked) return;
    play(false);
    fail('');
    stop.current = false;
    busyAt(0);
    try {
      await new Promise((resolve) => setTimeout(resolve, 35));
      if (stop.current) return;
      const take = await recordCamera(sc, a, b, step, (n) => {
        if (stop.current) return false;
        busyAt(n);
        return true;
      });
      if (!stop.current && take)
        edit(
          addTake(sc, take),
          `Recorded ${take.length} ${take.length === 1 ? 'shot' : 'shots'} · F ${a}–${b - 1}`,
          a,
          'Shots'
        );
    } catch (e) {
      if (!stop.current) fail(note(e));
    } finally {
      busyAt(undefined);
    }
  }
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (blocked || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement;
      if (t.matches('input:not([type=range]),textarea,select')) return;
      if (t.matches('input[type=range]') && (!e.shiftKey || t.closest('[data-comparison]')) && e.key !== ' ')
        return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        history(e.shiftKey ? 1 : -1);
        return;
      }
      if (e.ctrlKey || e.metaKey) return;
      if (e.key === ' ' && !roll) {
        e.preventDefault();
        toggle();
      }
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1);
      if (roll && cuts)
        trim({ ...roll, target: clamp(roll.target + d, cuts[roll.right - 1].a + 1, cuts[roll.right].b - 1) });
      else seek(frame + d);
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  });
  function primary() {
    if (roll) return setCut();
    if (sequence && sequenceDoc?.ok)
      return edit(
        sequenceDoc.value,
        mode === 'Cuts'
          ? `Added ${views.length} cuts`
          : `Added ${mode.toLowerCase()} path · ${views.length} views`,
        a,
        'Shots'
      );
    if (record) return void capture();
    commit();
  }
  const button = roll
    ? 'Set cut'
    : sequence
      ? 'Add to shots'
      : record
        ? 'Record take'
        : modified
          ? 'Apply edits'
          : library
            ? 'Done'
            : 'Go to frame';
  const left = roll && cuts?.[roll.right - 1],
    right = roll && cuts?.[roll.right];
  const valid = roll
    ? trimmer?.ok && trimmer.value !== sc
    : sequence
      ? sequenceDoc?.ok
      : record
        ? plan?.ok
        : true;
  const hasLink = cut?.source === 'Graph';
  const source = hasLink ? 'Graph' : cut?.source;
  const before = (
    <div className={s.source}>
      <Icon name={hasLink ? 'Workflow' : 'Camera'} size={13} />
      {source || 'Driven'}
      {cut?.locked && <Icon name="Lock" size={12} />}
    </div>
  );
  return (
    <div className={s.director} data-director="" data-editor-tab={tab}>
      <nav className={s.top}>
        <div className={s.tabs}>
          {tabs.map((name, i) => (
            <button
              type="button"
              key={name}
              aria-label={name}
              aria-pressed={name === tab}
              disabled={blocked}
              onClick={() => change(name)}
            >
              <Icon name={icons[i]} size={14} />
              {name}
              {name === 'Saved views' && !!views.length && <i>{views.length}</i>}
            </button>
          ))}
        </div>
        <span className={s.summary}>
          {sc.w} × {sc.h} <i /> {sc.fps} fps <i /> {sc.n} frames
        </span>
      </nav>
      <div ref={body} className={cx(s.body, 'scroll')} inert={blocked} data-busy={blocked || undefined}>
        <div className={s.screen}>
          {roll && left && right ? (
            <>
              <div className={s.split}>
                <strong>
                  Roll cut {pad(roll.right)} → {pad(roll.right + 1)}
                </strong>
                <span>
                  F {right.a} → {when}
                </span>
              </div>
              <div className={s.compare}>
                {[left, right].map((c, i) => (
                  <div key={i}>
                    <Proof
                      sc={trimmer?.value ?? sc}
                      frame={when - 1 + i}
                      label={i ? 'Incoming frame' : 'Outgoing frame'}
                    />
                    <div className={s.split}>
                      <strong>{c.name}</strong>
                      <span>F {when - 1 + i}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className={s.compareLine}>
                <div
                  style={{
                    width: (100 * (when - left.a)) / (right.b - left.a) + '%',
                    background: left.color,
                  }}
                />
                <div style={{ flex: 1, background: right.color }} />
              </div>
              <div className={s.split}>
                <span>Out · {when - left.a}f</span>
                <span>In · {right.b - when}f</span>
              </div>
            </>
          ) : (
            <>
              <div className={s.stage}>
                <Proof
                  sc={timeline}
                  frame={frame}
                  view={library ? current : undefined}
                  label="Director preview"
                  playing={playing}
                  advance={advance}
                />
                {(modified || (library && current) || sequenceDoc?.ok) && (
                  <Compare sc={original} frame={frame} playing={playing} />
                )}
                <div className={s.caption}>
                  <span>
                    {library && current
                      ? 'View'
                      : sequence && sequenceDoc?.ok
                        ? 'Draft'
                        : record
                          ? 'Source'
                          : modified
                            ? 'Draft'
                            : 'Output'}
                  </span>
                  <b>{label}</b>
                </div>
              </div>
              <Transport
                sc={timeline}
                frame={frame}
                cuts={visibleCuts}
                go={seek}
                playing={playing}
                toggle={toggle}
                a={lo}
                b={hi}
                loop={loop}
                repeat={() => repeat(!loop)}
                loopTitle={loopTitle}
              />
            </>
          )}
          {library || sequence ? (
            <Reel
              sc={timeline}
              views={order ?? []}
              stops={timing?.stops}
              selected={timing ? timing.index(frame) : viewIndex}
              onSelect={(i) => {
                if (timing) return seek(timing.stops[i]);
                select(order?.[i].id);
                change('Saved views', frame);
              }}
            />
          ) : (
            <Reel
              sc={sc}
              cuts={cuts}
              selected={roll?.right ?? index}
              onSelect={(i) => change(tab, cuts![i].a)}
            />
          )}
          {!views.length && (library || sequence) && (
            <div className={s.placeholder}>
              <Icon name="BookmarkPlus" size={18} />
              <span>Save a framing from the camera or a working view.</span>
            </div>
          )}
        </div>
        <aside className={s.sidebar}>
          {roll && right && left ? (
            <>
              <div className={s.split}>
                <strong>Move cut</strong>
                <Action label="Cancel trim" icon="X" onClick={() => change('Shots')} />
              </div>
              <label className={s.field}>
                First incoming frame
                <Range
                  className={s.fieldRange}
                  ariaLabel="Move cut"
                  min={left.a + 1}
                  max={right.b - 1}
                  value={when}
                  onChange={(v) => trim({ ...roll, target: v })}
                />
              </label>
              <div className={s.row}>
                <Action
                  icon="Minus"
                  label="One frame earlier"
                  disabled={when <= left.a + 1}
                  onClick={() => trim({ ...roll, target: when - 1 })}
                />
                <NumberBox
                  compact
                  label="Cut frame"
                  min={left.a + 1}
                  max={right.b - 1}
                  value={when}
                  change={(target) => trim({ ...roll, target })}
                />
                <Action
                  icon="Plus"
                  label="One frame later"
                  disabled={when >= right.b - 1}
                  onClick={() => trim({ ...roll, target: when + 1 })}
                />
                <Action icon="RotateCcw" label="Reset trim" onClick={() => reviewEdge(roll.right)} />
              </div>
              <Hint>
                Compare the last outgoing and first incoming frames. Both shots keep their key timing. Use ←
                or → to nudge, Shift for five frames.
              </Hint>
              <Action icon="ArrowLeft" onClick={() => change('Shots')}>
                Back to shots
              </Action>
            </>
          ) : tab === 'Shots' ? (
            <>
              <div className={s.split}>
                <strong>
                  {cut ? 'Shot ' + pad(index + 1) + ' of ' + pad(cuts!.length) : 'Current camera'}
                </strong>
                {before}
              </div>
              <div>
                <h3>{label}</h3>
                {cut && (
                  <div className={s.duration}>
                    F {cut.a}–{cut.b - 1} · {cut.b - cut.a} frames · {((cut.b - cut.a) / sc.fps).toFixed(2)}s
                  </div>
                )}
              </div>
              {metrics?.ok && <Details angle={metrics.value} />}
              {cut ? (
                <>
                  {cuts!.length > 1 && (
                    <div className={s.row}>
                      <Action disabled={!index} icon="ArrowLeftToLine" onClick={() => reviewEdge(index)}>
                        Trim in
                      </Action>
                      <Action
                        disabled={index === cuts!.length - 1}
                        icon="ArrowRightToLine"
                        onClick={() => reviewEdge(index + 1)}
                      >
                        Trim out
                      </Action>
                    </div>
                  )}
                  <Action
                    icon={cut.source === 'Timeline' ? 'Scissors' : 'Camera'}
                    disabled={frame === cut.a && cut.source === 'Timeline'}
                    onClick={() =>
                      guarded(() =>
                        edit(
                          splitShot(sc, cut, frame),
                          `${cut.source === 'Timeline' ? 'Split shot' : 'Held framing'} at F ${frame}`
                        )
                      )
                    }
                  >
                    {cut.source === 'Timeline' ? 'Split shot here' : 'Hold camera here'}
                  </Action>
                  <Action
                    icon="Brackets"
                    disabled={cut.a === sc.work[0] && cut.b === sc.work[1]}
                    onClick={() => edit({ ...sc, work: [cut.a, cut.b] }, 'Work area · ' + cut.name)}
                  >
                    Set work area to shot
                  </Action>
                </>
              ) : (
                <Hint>
                  Driven switches or a large edit list prevent safe trims. Scrub the rendered frames or use a
                  fixed camera cut.
                </Hint>
              )}
              <Action icon="BookmarkPlus" lit onClick={() => save()}>
                Save camera view
              </Action>
              <Hint>
                {modified
                  ? 'Compare shows the original frame on the left. Drag the divider to check your edits before applying.'
                  : hasLink
                    ? 'Hold copies the current framing to an editable camera. Record captures the moving shot.'
                    : cuts?.length === 1
                      ? 'Save different framings, then use Sequence for a camera path or timed cuts.'
                      : 'Scrub or play the output. Trim changes where two shots meet, not their keys.'}
              </Hint>
            </>
          ) : library ? (
            <>
              <div className={s.split}>
                <strong>Save view</strong>
                <span>
                  {views.length} / {maxViews}
                </span>
              </div>
              <div className={s.row}>
                <Action icon="Camera" onClick={() => save()}>
                  Camera
                </Action>
                {working && (
                  <Action icon="BookmarkPlus" onClick={() => save(working.angle, working.title)}>
                    {working.title}
                  </Action>
                )}
              </div>
              {current ? (
                <>
                  <ViewName
                    key={current.id}
                    view={current}
                    rename={(name) =>
                      revise(
                        views.map((v) => (v === current ? { ...v, name } : v)),
                        'Renamed ' + name,
                        current.id
                      )
                    }
                  />
                  <div className={s.row}>
                    <Action
                      icon="ArrowLeft"
                      label="Move view left"
                      disabled={viewIndex <= 0}
                      onClick={() => reorder(-1)}
                    />
                    <Action
                      icon="ArrowRight"
                      label="Move view right"
                      disabled={viewIndex >= views.length - 1}
                      onClick={() => reorder(1)}
                    />
                    <Action
                      icon="Timer"
                      label={'Go to capture frame ' + current.frame}
                      onClick={() => seek(current.frame)}
                    />
                    <Action
                      icon="CopyPlus"
                      label="Duplicate view"
                      onClick={() => save(current, current.name)}
                    />
                    <Action
                      icon="Trash2"
                      label="Remove saved view"
                      onClick={() =>
                        revise(
                          views.filter((v) => v !== current),
                          'Removed ' + current.name,
                          views[viewIndex + 1]?.id ?? views[viewIndex - 1]?.id
                        )
                      }
                    />
                  </div>
                  <Details angle={current} />
                  <Action icon="Clapperboard" disabled={!cut} onClick={addStill}>
                    Insert view {cut ? `· F ${frame}–${cut.b - 1}` : ''}
                  </Action>
                  <Action icon="Route" lit disabled={views.length < 2} onClick={() => change('Sequence')}>
                    Build sequence
                  </Action>
                </>
              ) : null}
              <Hint>
                {views.length < 2
                  ? 'Use the bookmark on a viewport to save its framing. Two views unlock Sequence.'
                  : 'Reorder with the arrows. Views stay in this scene. A Saved Views Camera node follows the list live.'}
              </Hint>
            </>
          ) : sequence && views.length < 2 ? (
            <>
              <h3>Plan a camera move</h3>
              <Hint>
                Save at least two different views, then connect them with a camera path or a series of hard
                cuts.
              </Hint>
              <Action lit icon="BookmarkPlus" onClick={() => change('Saved views')}>
                Open saved views
              </Action>
            </>
          ) : (
            <>
              {sequence ? (
                <>
                  <div className={s.split}>
                    <strong>Camera sequence</strong>
                    <span>{views.length} views</span>
                  </div>
                  <div className={s.row}>
                    <Choice
                      label="Path"
                      value={mode}
                      options={paths}
                      change={(v) => rangeChange({ mode: v as PathMode })}
                    />
                    {mode !== 'Cuts' && (
                      <Choice
                        label="Pacing"
                        value={speed}
                        options={speeds}
                        change={(v) => rangeChange({ speed: v as Speed })}
                      />
                    )}
                  </div>
                  {subjects.length > 0 && (
                    <label className={s.field}>
                      Aim at
                      <Select
                        className={s.fieldSelect}
                        ariaLabel="Aim at"
                        value={settings.target ?? ''}
                        onChange={(v) => rangeChange({ target: v })}
                        options={[
                          { value: '', label: 'Saved angles' },
                          ...subjects.map((l) => ({ value: l.id, label: l.name })),
                        ]}
                      />
                    </label>
                  )}
                  {settings.target && (
                    <div className={s.row}>
                      <label className={s.reverse}>
                        <Checkbox
                          ariaLabel="Track focus"
                          checked={!!settings.follow}
                          onChange={(v) => rangeChange({ follow: v })}
                        />
                        Track focus
                      </label>
                      {settings.follow && (
                        <NumberBox
                          label="Blur (px)"
                          value={settings.blur ?? 18}
                          min={0}
                          max={60}
                          change={(blur) => rangeChange({ blur })}
                        />
                      )}
                    </div>
                  )}
                  <label className={s.reverse}>
                    <Checkbox
                      ariaLabel="Reverse order"
                      checked={reverse}
                      onChange={(v) => rangeChange({ reverse: v })}
                    />
                    Reverse order
                  </label>
                </>
              ) : (
                <>
                  <strong>Record camera motion</strong>
                  <div className={s.bodyText}>
                    Sample the rendered camera after parenting, constraints, tracked focus and graph
                    animation. Hard cuts get separate layers.
                  </div>
                </>
              )}
              <Interval
                sc={sc}
                cut={cut}
                settings={settings}
                change={rangeChange}
                step={record || mode !== 'Cuts'}
              />
              {plan?.ok && (
                <div className={s.plan}>
                  <Icon name="Diamond" size={14} />
                  {plan.value.length} {plan.value.length === 1 ? 'camera' : 'cameras'} ·{' '}
                  {plan.value.reduce((sum, v) => sum + v.frames.length, 0)} samples
                </div>
              )}
              <Hint>
                {record
                  ? 'Step 1 samples every frame. Larger steps interpolate, keeping both ends of each shot.'
                  : settings.target
                    ? 'Cameras keep the subject centered instead of interpolating saved angles. Enable Cinematic to see focus blur.'
                    : mode === 'Cuts'
                      ? 'Creates one editable camera for each view. Mixed projections are allowed.'
                      : 'Creates an editable camera with XYZ, rotation, lens and focus keys. Originals remain underneath.'}
              </Hint>
              {sc.layers.some((l) => l.nodeGraph?.nodes.some((n) => n.kind === 'render3D')) && (
                <div className={s.bodyText}>
                  The foreground render will use timeline cameras for this interval.
                </div>
              )}
            </>
          )}
        </aside>
      </div>
      {blocked ? (
        <div className={s.progress}>
          <progress value={busy} max={1} />
          <span>Sampling · {Math.round(busy * 100)}%</span>
          <Action
            icon="X"
            onClick={() => {
              stop.current = true;
            }}
          >
            Stop
          </Action>
        </div>
      ) : (
        <>
          {issue && (
            <div className={s.error}>
              <Hint warning>{issue}</Hint>
            </div>
          )}
          <div className={s.footer}>
            <div className={s.history}>
              <button
                type="button"
                {...tip('Undo Director edit|Ctrl Z')}
                disabled={!modified}
                onClick={() => history(-1)}
              >
                <Icon name="Undo2" size={15} />
              </button>
              <button
                type="button"
                {...tip('Redo Director edit|Ctrl Shift Z')}
                disabled={!stack[position + 1]}
                onClick={() => history(1)}
              >
                <Icon name="Redo2" size={15} />
              </button>
            </div>
            <span role="status" className={s.message}>
              {modified ? 'Draft · ' + item.message : 'Preview only · Edits stay here until applied'}
            </span>
            <button type="button" className="button" onClick={closeDialog}>
              Cancel
            </button>
            <button
              type="button"
              className="button primary"
              data-director-apply=""
              disabled={!valid}
              onClick={primary}
            >
              {button}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
