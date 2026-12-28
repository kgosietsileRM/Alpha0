import { settings } from '@/studio/settings';
import { createPortal } from 'react-dom';
import { useProof } from '@/desk/proof';
import { Pane, Q, useWork } from '@/desk/Shell';
import { gesture } from '@/app/gesture';
import { say } from '@/app/overlays';
import { useState, useEffect, useRef } from 'react';
import { cx, Icon } from '@/components/controls';
import { Checkbox } from '@/components/FormControls';
import { clock, L } from '@/state/access';
import { selectCurrent, selectScene, useEditor, selectLayer } from '@/state/editor';
import { mutate } from '@/state/history';
import { clamp } from '@/model/math';
import { sources } from '@/engine/compositor';
import { go } from '@/engine/transport';
import { VoiceSession, selectTake, type Readout } from './voice';
import { audition, stopAudition } from './synth';
import { showEdit, showSounds } from './desk';
import { Peaks } from './Sounds';
import { Action, Field, Heading, Hint, Line, List, Name, Blank } from './Common';
import s from './Desk.module.css';
import v from './Record.module.css';
function Capture({ status }: { status: Readout | null }) {
  const ref = useRef<HTMLCanvasElement>(null),
    memory = useRef<number[]>([]);
  useEffect(() => {
    const canvas = ref.current!;
    if (!status || status.stage === 'Requesting') memory.current = [];
    if (status?.peak !== undefined) memory.current = [...memory.current.slice(-239), status.peak];
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 720, 100);
    for (let i = 0; i < memory.current.length; i++) {
      const v = memory.current[i],
        h = Math.max(2, Math.min(100, Math.sqrt(v) * 100));
      ctx.fillStyle = v > 0.96 ? '#ff725f' : '#72d4c2';
      ctx.fillRect((240 - memory.current.length + i) * 3, 50 - h / 2, 2, h);
    }
  }, [status]);
  const db = status?.peak ? 20 * Math.log10(status.peak) : -100;
  return (
    <div className={v.capture}>
      <div>
        <span>Input · Mono</span>
        <b data-over={db >= -0.5}>{db > -90 ? db.toFixed(1) : '−∞'} dBFS</b>
      </div>
      <div className={v.mic}>
        <canvas width={720} height={100} ref={ref} aria-label="Input peak history" />
        {!status && <span>Microphone off</span>}
      </div>
      <div className={v.level} aria-label="Mic input level">
        <div style={{ width: 100 - clamp((db + 60) / 60, 0, 1) * 100 + '%' }} />
      </div>
      <div>
        <span>−60</span>
        <span>−48</span>
        <span>−36</span>
        <span>−24</span>
        <span>−12</span>
        <span>0</span>
      </div>
    </div>
  );
}
export function RecordRoom() {
  const { frame, show } = useWork();
  const [devices, load] = useState<MediaDeviceInfo[]>([]),
    [device, pick] = useState(String(settings().mic)),
    [clean, toggle] = useState(!!settings().clean);
  async function inputs() {
    try {
      const list = (await navigator.mediaDevices.enumerateDevices()).filter(
        (t) => t.kind === 'audioinput' && t.deviceId && t.deviceId !== 'default'
      );
      load(list);
      if (!list.some((t) => t.deviceId === device)) pick('');
      if (!list.length)
        say('Use the default microphone. More inputs may appear after browser permission.', 'Mic');
    } catch {
      say('Input list unavailable. Try the default microphone in a browser tab.', 'Info');
    }
  }
  const sc = useEditor(selectScene),
    l = useEditor(selectCurrent),
    items = useEditor((st) => st.project.media),
    range = useEditor((st) => st.ui.range),
    f = useEditor((st) => st.ui.frame);
  const recent = sc.layers.filter((t) => t.reel?.takes?.length);
  const [mode, choose] = useState(range ? 'Punch range' : 'Playhead'),
    [count, countdown] = useState('3'),
    [lead, roll] = useState(Math.round(sc.fps)),
    [first, start] = useState(range?.a ?? sc.work[0]),
    [last, end] = useState((range?.b ?? sc.work[1]) - 1);
  const [msg, warn] = useState(''),
    [name, label] = useState(''),
    [status, update] = useState<Readout | null>(null),
    [monitor, listen] = useState(true),
    [active, preview] = useState('');
  const session = useRef<VoiceSession | undefined>(undefined);
  const takes = recent.find((t) => t.id === l?.id) ?? recent[0];
  const punch = mode === 'Punch range',
    alt = mode === 'Another take' && !!takes;
  const a = alt ? takes.in : punch ? first : f,
    b = alt ? takes.out : punch ? last + 1 : Math.min(sc.n, f + Math.floor(sc.fps * 120));
  const live = !!status;
  const cinema = useProof((s) => s.full);
  const covered = cinema || !frame.get('recording');
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const s = session.current;
      if (!s) return;
      if (e.key === 'Escape' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') s.cancel();
        else s.finish();
      }
    };
    const hide = () => {
      if (document.hidden) session.current?.cancel('Recording stopped while hidden.');
    };
    document.addEventListener('visibilitychange', hide);
    document.addEventListener('keydown', key, true);
    return () => {
      session.current?.cancel(undefined, true);
      stopAudition();
      document.removeEventListener('visibilitychange', hide);
      document.removeEventListener('keydown', key, true);
    };
  }, [sc.id]);
  function record(another = false) {
    if (session.current) return;
    if (!frame.get('recording')) show('recording');
    warn('');
    preview('');
    const retake = another || alt;
    const first = retake ? takes.in : a,
      last = retake ? takes.out : b;
    const current = new VoiceSession(
      {
        first,
        end: last,
        lead: punch || retake ? lead : 0,
        count: +count,
        target: retake ? takes.id : undefined,
        name,
        monitor,
        device,
        clean,
      },
      (next, message, id) => {
        update(next);
        if (next) return;
        session.current = undefined;
        if (message) warn(message);
        if (id) {
          choose('Another take');
          label('');
        }
      }
    );
    session.current = current;
    void current.start();
  }
  const startFrame = status?.first ?? a,
    stopFrame = status?.end ?? b,
    pos = status?.frame ?? f;
  const progress = clamp((pos - startFrame + 1) / Math.max(1, stopFrame - startFrame), 0, 1);
  return (
    <>
      {status &&
        createPortal(
          <div className={v.onAir} data-recording-active="" hidden={!covered}>
            <Icon name="Mic" size={14} />
            <span>
              {status.stage} · {clock(pos, sc)}
            </span>
            <button
              type="button"
              disabled={status.stage !== 'Recording'}
              onClick={() => session.current?.finish()}
            >
              Stop & save
            </button>
            <button type="button" onClick={() => session.current?.cancel()}>
              Cancel
            </button>
          </div>,
          document.body
        )}
      <Pane id="input">
        <div className={s.scroll}>
          <div>
            <section className={s.box}>
              <Heading
                icon="Mic"
                tail={
                  <Q
                    label="Refresh input devices"
                    icon="RefreshCw"
                    size={13}
                    onClick={() => void inputs()}
                    disabled={live}
                  />
                }
              >
                Voice input
              </Heading>
              <List label="Microphone input" value={device} onSet={pick} disabled={live} compact>
                <option value="">System microphone</option>
                {devices.map((d, i) => (
                  <option value={d.deviceId} key={d.deviceId}>
                    {d.label || 'Microphone ' + (i + 1)}
                  </option>
                ))}
              </List>
              <span className={v.check}>
                <Checkbox
                  ariaLabel="Request noise & echo reduction"
                  checked={clean}
                  onChange={(x) => toggle(x)}
                  disabled={live}
                >
                  Request noise & echo reduction
                </Checkbox>
              </span>
            </section>
            <section className={s.box}>
              <Heading icon="Timer">Timing</Heading>
              <List
                label="Record mode"
                value={alt ? 'Another take' : punch ? 'Punch range' : 'Playhead'}
                onSet={choose}
                disabled={live}
                compact
              >
                <option>Playhead</option>
                <option>Punch range</option>
                {takes && <option>Another take</option>}
              </List>
              {punch && (
                <>
                  <Line>
                    <Field
                      label="First frame"
                      value={first}
                      min={0}
                      max={sc.n - 1}
                      onSet={start}
                      disabled={live}
                    />
                    <Field
                      label="Last frame"
                      value={last}
                      min={0}
                      max={sc.n - 1}
                      onSet={end}
                      disabled={live}
                    />
                  </Line>
                  <Line>
                    <Action
                      label="Use selected range"
                      small
                      disabled={!range || live}
                      onClick={() => {
                        if (range) {
                          start(range.a);
                          end(range.b - 1);
                        }
                      }}
                    >
                      Selection
                    </Action>
                    <Action
                      label="Use work area"
                      small
                      disabled={live}
                      onClick={() => {
                        start(sc.work[0]);
                        end(sc.work[1] - 1);
                      }}
                    >
                      Work area
                    </Action>
                  </Line>
                </>
              )}
              {!alt && (
                <Name
                  label="Voice clip name"
                  value={name}
                  placeholder="Name this recording…"
                  onSet={label}
                  disabled={live}
                />
              )}
              <Line>
                <List label="Count-in" value={count} onSet={countdown} disabled={live}>
                  {['0', '1', '2', '3', '5'].map((t) => (
                    <option key={t} value={t}>
                      {+t ? t + ' s' : 'Off'}
                    </option>
                  ))}
                </List>
                {(punch || alt) && (
                  <Field
                    label="Lead-in"
                    value={lead}
                    unit="f"
                    min={0}
                    max={Math.ceil(sc.fps * 10)}
                    onSet={roll}
                    disabled={live}
                  />
                )}
              </Line>
              <span className={v.check}>
                <Checkbox
                  ariaLabel="Play scene audio"
                  checked={monitor}
                  disabled={live}
                  onChange={(x) => listen(x)}
                >
                  Play scene audio
                </Checkbox>
              </span>
              <Hint>
                Use headphones. The microphone is never sent to the speakers. Takes are saved locally with
                your project.
              </Hint>
            </section>
          </div>
        </div>
      </Pane>
      <Pane
        id="recording"
        tag={mode}
        tools={
          <>
            {!frame.get('input') && (
              <Q icon="Settings2" label="Recording settings" disabled={live} onClick={() => show('input')} />
            )}
          </>
        }
      >
        <div className={cx(s.scroll, v.center)}>
          <div className={v.desk}>
            <div className={v.range}>
              <div className={v.rangeHead}>
                <span>
                  {mode} · {sc.fps} fps
                </span>
                <span>{live ? 'Recording window' : 'Drag to set a punch range'}</span>
              </div>
              <div
                className={v.ruler}
                data-punch-ruler=""
                onPointerDown={(e) => {
                  if (live || e.button) return;
                  e.preventDefault();
                  const r = e.currentTarget.getBoundingClientRect();
                  const at = (x: number) => clamp(Math.floor(((x - r.left) * sc.n) / r.width), 0, sc.n - 1);
                  const old = { first, last, mode },
                    from = at(e.clientX);
                  gesture(
                    e.nativeEvent,
                    (_dx, _dy, ev) => {
                      choose('Punch range');
                      const to = at(ev.clientX);
                      start(Math.min(from, to));
                      end(Math.max(from, to));
                    },
                    (did, ev) => {
                      go(did ? Math.min(from, at(ev.clientX)) : from);
                    },
                    'crosshair',
                    3,
                    () => {
                      start(old.first);
                      end(old.last);
                      choose(old.mode);
                    }
                  );
                }}
              >
                <i
                  style={{
                    left: (startFrame / sc.n) * 100 + '%',
                    width: Math.max(0, ((stopFrame - startFrame) / sc.n) * 100) + '%',
                  }}
                />
                {sc.markers.map((m) => (
                  <span key={m.id} style={{ left: (m.f / sc.n) * 100 + '%', background: m.color }} />
                ))}
                <b style={{ left: (pos / sc.n) * 100 + '%' }} />
              </div>
            </div>
            <div className={v.row}>
              <Capture status={status} />
              <div className={v.record} data-state={status?.stage ?? 'Idle'}>
                <div className={v.note}>
                  <i />
                  {status?.stage ?? 'Ready'}
                  {status?.stage === 'Count in' ? ` · ${Math.max(1, Math.ceil(status.remaining))}` : ''}
                </div>
                <strong>{clock(pos, sc)}</strong>
                <span>
                  {startFrame}f → {stopFrame - 1}f · {((stopFrame - startFrame) / sc.fps).toFixed(2)} s
                </span>
                <div className={v.progress}>
                  <i style={{ width: live ? progress * 100 + '%' : '0%' }} />
                </div>
                <Line>
                  {live ? (
                    <>
                      <Action
                        label="Stop and save take"
                        icon="Square"
                        accent
                        disabled={status.stage !== 'Recording'}
                        onClick={() => session.current?.finish()}
                      >
                        Stop & save
                      </Action>
                      <Action label="Discard recording" onClick={() => session.current?.cancel()}>
                        Cancel
                      </Action>
                    </>
                  ) : (
                    <button
                      type="button"
                      aria-label="Start recording"
                      className={v.start}
                      onClick={() => record()}
                    >
                      <Icon name="Mic" size={16} />
                      {alt ? 'Record another take' : punch ? 'Punch in' : 'Record voice'}
                    </button>
                  )}
                </Line>
                {msg ? (
                  <div className={v.error} role="alert">
                    {msg}{' '}
                    <button type="button" onClick={() => showSounds()}>
                      Import audio instead
                    </button>
                  </div>
                ) : (
                  <Hint>
                    {live
                      ? 'Space saves · Esc discards'
                      : alt
                        ? 'Adds a take to ' + takes.name + ' without overwriting it.'
                        : punch
                          ? 'Only the selected range is kept. Last frame is inclusive.'
                          : 'Stops at the end of the scene or after 120 seconds.'}
                  </Hint>
                )}
              </div>
            </div>
          </div>
        </div>
      </Pane>
      <Pane id="takes" tag={recent.length ? recent.length + ' clips' : undefined}>
        <section className={s.scroll}>
          {takes ? (
            <div className={s.box}>
              <Heading
                icon="Layers"
                tail={<span className={s.badge}>{takes.reel!.takes!.length} saved</span>}
              >
                Take stack
              </Heading>
              <List
                compact
                value={takes.id}
                label="Voice clip"
                disabled={live}
                onSet={(id) => {
                  selectLayer(id);
                  go(L(id)!.in);
                  choose('Another take');
                }}
              >
                {recent.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} · {t.in}–{t.out - 1}f
                  </option>
                ))}
              </List>
              {takes.reel!.takes!.map((id, i) => {
                const m = items.find((m) => m.id === id);
                if (!m) return null;
                return (
                  <div className={v.take} key={id} data-take={i + 1} data-chosen={takes.src === id}>
                    <Line>
                      <Action
                        small
                        label={'Audition take ' + (i + 1)}
                        disabled={live}
                        icon={active === id ? 'Square' : 'Play'}
                        onClick={() => {
                          stopAudition();
                          if (active === id) preview('');
                          else {
                            preview(id);
                            audition(sources[id], () => preview(''), 0, 120);
                          }
                        }}
                      />
                      <b>{m.name}</b>
                      <Action
                        label={'Choose take ' + (i + 1)}
                        on={takes.src === id}
                        small
                        disabled={live || takes.lock}
                        onClick={() => {
                          stopAudition();
                          preview('');
                          mutate(() => {
                            selectTake(L(takes.id)!, id);
                            selectLayer(takes.id);
                          });
                          go(takes.in);
                        }}
                      >
                        {takes.src === id ? 'Selected' : 'Use'}
                      </Action>
                    </Line>
                    <Peaks signal={sources[id]} duration={m.duration ?? 0} />
                  </div>
                );
              })}
              <Line>
                <Action
                  label="Add alternate take"
                  small
                  icon="Plus"
                  disabled={live || takes.lock}
                  onClick={() => record(true)}
                >
                  New take
                </Action>
                <Action
                  label="View take in Cut"
                  small
                  icon="Scissors"
                  disabled={live}
                  onClick={() => {
                    selectLayer(takes.id);
                    showEdit('Cut');
                    go(takes.in);
                  }}
                >
                  Cut
                </Action>
              </Line>
            </div>
          ) : (
            <Blank icon="Mic" title="Keep every take">
              <Hint>
                Retakes share a single clip. Audition each version and choose which one plays and exports.
              </Hint>
            </Blank>
          )}
        </section>
      </Pane>
    </>
  );
}
