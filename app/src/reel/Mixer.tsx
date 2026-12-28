import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { cx, Icon, styleVars, tip } from '@/components/controls';
import { useParameter } from '@/components/LiveFields';
import { gesture } from '@/app/gesture';
import { selectScene, selectCurrent, useEditor } from '@/state/editor';
import { scene } from '@/state/access';
import { mutate } from '@/state/history';
import { meterAt, watchMeter } from '@/engine/audio';
import { clamp, rnd } from '@/model/math';
import { Action, Heading, Field, Line, List, Name, Param, Slider, Hint } from './Common';
import { ChannelRack } from './ChannelRack';
import { Processor } from './Processor';
import { settings } from '@/studio/settings';
import { consoleRows, presets, type Meter } from './mix';
import { newGroup, newReturn, removeMixerChannel } from './ops';
import { desk, stripEdit, useDesk } from './desk';
import type { Strip } from './types';
import { ordered, pair, laneId } from './timing';
import { Pane, Q, useWork } from '@/desk/Shell';
import { useLayout, pref } from '@/desk/prefs';
import s from './Desk.module.css';
import m from './Mixer.module.css';
const color = { video: '#89bbff', audio: '#63d5c3', bus: '#b5a0f4', return: '#efc471', master: '#ff895d' };
const icon = {
  video: 'Film',
  audio: 'AudioLines',
  bus: 'Layers',
  return: 'Waves',
  master: 'SlidersVertical',
};
const channel = { video: 'Video', audio: 'Audio', bus: 'Group', return: 'Return', master: 'Master' };
const fmt = (v: number) => (v <= -80 ? '−∞' : `${v > 0 ? '+' : ''}${rnd(v, 1)}`);
const log = (v: number) => (v > 0 ? 20 * Math.log10(v) : -90);
const track = (s: Strip) => s.kind === 'audio' || s.kind === 'video';
const zero: [number, number] = [0, 0];
const level = (v: number) => clamp((log(v) + 60) / 66, 0, 1) * 100;
/** A native slider remains operable from a keyboard, with a relative fine
 * drag like an audio-console pot. Monitor every move, save one undo point. */
function Pan({ t }: { t: Strip }) {
  const edit = useParameter(),
    val = t.pan,
    holding = useRef(false);
  const change = (n: number) => stripEdit(t.id, (r) => (r.pan = n));
  const settle = () => {
    if (!holding.current) return;
    holding.current = false;
    edit.finish();
  };
  return (
    <div className={m.pan} style={styleVars({ '--angle': val * 1.4 + 'deg' })}>
      <div className={m.knob}>
        <i />
        <div
          role="slider"
          tabIndex={0}
          aria-label={'Pan ' + t.name}
          aria-valuemin={-100}
          aria-valuemax={100}
          aria-valuenow={val}
          aria-valuetext={val === 0 ? 'Center' : (val < 0 ? 'Left ' : 'Right ') + Math.abs(val)}
          data-tip={'Pan ' + t.name + '|Drag up or down · Shift for fine adjustments · Double-click to center'}
          onKeyDown={(e) => {
            const dir =
              e.key === 'ArrowRight' || e.key === 'ArrowUp'
                ? 1
                : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
                  ? -1
                  : 0;
            if (e.key === 'Home' || e.key === 'End') {
              holding.current = true;
              edit.preview(() => change(e.key === 'Home' ? -100 : 100));
            } else if (dir) {
              holding.current = true;
              edit.preview(() => change(clamp(val + dir * (e.shiftKey ? 1 : 5), -100, 100)));
            } else return;
            e.preventDefault();
            e.stopPropagation();
          }}
          onKeyUp={(e) => {
            if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') settle();
          }}
          onBlur={settle}
          onPointerDown={(e) => {
            if (e.button) return;
            e.preventDefault();
            e.currentTarget.focus({ preventScroll: true });
            let n = t.pan;
            gesture(
              e.nativeEvent,
              (dx, dy, ev) => {
                n = clamp(Math.round(t.pan + (dx - dy) * (ev.shiftKey ? 0.18 : 1.2)), -100, 100);
                edit.preview(() => change(n));
              },
              (did) => {
                if (did) edit.finish();
              },
              'ns-resize',
              1,
              edit.cancel
            );
          }}
          onDoubleClick={() => change(0)}
        />
      </div>
      <output>{val === 0 ? 'C' : (val < 0 ? 'L' : 'R') + Math.abs(val)}</output>
    </div>
  );
}
function Leds({ value, hold }: { value: number; hold?: number }) {
  return (
    <i className={m.led}>
      <i style={{ height: `${100 - level(value)}%` }} />
      {!!hold && <b style={{ bottom: `${Math.min(99, level(hold))}%` }} />}
    </i>
  );
}
function Meters({ current: t, peaks, master }: { current: Strip; peaks: Meter; master: Strip }) {
  const hold = useRef([0, 0]),
    until = useRef([0, 0]);
  const [serial, clear] = useState(0);
  const data = peaks[master.id] ?? zero,
    selected = peaks[t.id] ?? zero;
  const peak = Math.max(...data);
  const playing = useEditor((s) => s.playing),
    frame = useEditor((s) => s.ui.frame);
  const history = useRef<number[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sample = useRef(-1);
  useLayoutEffect(() => {
    if (sample.current !== frame) {
      sample.current = frame;
      history.current = [...history.current.slice(-147), peak];
    }
    const el = canvas.current;
    if (!el) return;
    const g = el.getContext('2d')!;
    g.clearRect(0, 0, 296, 68);
    for (let i = 0; i < history.current.length; i++) {
      const v = history.current[i],
        h = level(v) * 0.68;
      g.fillStyle = v >= 1 ? '#f87665' : v > 0.7 ? '#efc979' : '#65d2b5';
      g.fillRect(296 - 2 * (history.current.length - i), 68 - h, 1.8, h);
    }
  }, [frame, peak, serial]);
  const values = data.map((v, i) => {
    const now = performance.now();
    if (v > hold.current[i] || now >= until.current[i]) {
      until.current[i] = now + +settings().peakHold * 1000;
      hold.current[i] = v;
    }
    return hold.current[i];
  });
  return (
    <div className={m.readout}>
      <div className={m.readhead}>
        <span>
          <i data-on={playing} />
          {playing ? 'Playing' : 'Monitor'}
        </span>
        <span>dBFS</span>
        <Q
          icon="RotateCcw"
          size={13}
          label="Clear master peak hold"
          onClick={() => {
            history.current = [];
            hold.current = [0, 0];
            clear((n) => n + 1);
          }}
        />
      </div>
      <div className={m.vu}>
        <div className={m.ticks}>
          {[6, 0, -6, -12, -18, -24, -36, -48, -60].map((n) => (
            <span key={n} style={{ bottom: ((60 + n) / 66) * 100 + '%' }}>
              {n > 0 ? '+' + n : n}
            </span>
          ))}
        </div>
        {data.map((v, i) => (
          <Leds key={i} value={v} hold={values[i]} />
        ))}
        <div className={m.context}>
          <b>Master</b>
          <button
            type="button"
            data-peak-readout=""
            data-over={peak >= 1}
            onClick={() => desk({ strip: master.id })}
            {...tip('Select master')}
          >
            {fmt(log(peak))}
            <small> dB</small>
          </button>
          <canvas ref={canvas} width={296} height={68} aria-label="Master peak history" />
          <div>
            <span>Hold</span>
            <span data-over={Math.max(...values) >= 1}>{fmt(log(Math.max(...values)))}</span>
          </div>
          <div className={m.lr}>
            <span>L {fmt(log(data[0]))}</span>
            <span>R {fmt(log(data[1]))}</span>
          </div>
        </div>
      </div>
      <div className={m.levels} style={styleVars({ '--color': color[t.kind] })}>
        <b>
          <Icon name={icon[t.kind]} size={13} />
          <span>{t.name}</span>
          <em>{fmt(log(Math.max(...selected)))} dB</em>
        </b>
        {selected.map((v, i) => (
          <i key={i}>
            <b style={{ width: level(v) + '%' }} />
          </i>
        ))}
      </div>
    </div>
  );
}
function routing(from: Strip, to: Strip) {
  if (from === to || from.kind === 'master') return;
  if (to.kind === 'master') return { on: !from.route, send: false, locked: !track(from) };
  if (to.kind === 'bus' && track(from)) return { on: from.route === to.id, send: false };
  if (to.kind === 'return' && from.kind !== 'return') return { on: !!from.sends?.[to.id], send: true };
}
function Patch({ t, current }: { t: Strip; current: Strip }) {
  const patch = routing(current, t);
  const active = current === t;
  function route() {
    if (!patch || patch.locked) return;
    stripEdit(current.id, (s) => {
      if (patch.send) (s.sends ??= {})[t.id] = patch.on ? 0 : 0.25;
      else if (t.kind === 'master' || patch.on) delete s.route;
      else s.route = t.id;
    });
  }
  return (
    <div
      className={m.socket}
      data-port={t.id}
      data-from={active || undefined}
      data-route={patch?.on || undefined}
      data-send={patch?.send || undefined}
    >
      {active ? (
        <i>
          <Icon name="ArrowDown" size={14} />
        </i>
      ) : patch ? (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={route}
          disabled={patch.locked}
          aria-pressed={patch.on}
          {...tip(
            (patch.send
              ? patch.on
                ? 'Disable send '
                : 'Enable send '
              : patch.on && t.kind !== 'master'
                ? 'Disconnect '
                : 'Route ') +
              current.name +
              ' to ' +
              t.name
          )}
        >
          <Icon name={patch.send ? 'Waves' : 'ArrowUp'} size={14} />
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}
function Wires({ bank, current }: { bank: RefObject<HTMLDivElement | null>; current: Strip }) {
  const svg = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const box = bank.current,
      el = svg.current;
    if (!box || !el) return;
    function draw() {
      el!.replaceChildren();
      const src = box!.querySelector<HTMLElement>('[data-from]');
      if (!src || !src.clientWidth) return;
      const rect = el!.getBoundingClientRect();
      function at(n: HTMLElement) {
        const b = n.getBoundingClientRect();
        return { x: b.left + b.width * 0.5 - rect.left, y: b.top + b.height * 0.4 - rect.top };
      }
      const a = at(src);
      if (a.y < 0) return;
      for (const z of box!.querySelectorAll<HTMLElement>('[data-route]')) {
        const b = at(z),
          send = z.dataset.send,
          depth = clamp(Math.abs(b.x - a.x) * 0.12, 12, send ? 31 : 35);
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', `M${a.x} ${a.y} C${a.x} ${a.y + depth},${b.x} ${b.y + depth},${b.x} ${b.y}`);
        path.setAttribute('stroke', send ? '#e2be68' : '#78d9af');
        path.setAttribute('stroke-width', '2');
        if (send) path.setAttribute('stroke-dasharray', '4 2');
        el!.appendChild(path);
      }
    }
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(box);
    ro.observe(box.firstElementChild!);
    box.addEventListener('scroll', draw);
    return () => {
      ro.disconnect();
      box.removeEventListener('scroll', draw);
    };
  }, [current, bank]);
  return <svg height="52" className={m.wires} ref={svg} aria-hidden="true" />;
}
function Fader({
  row: t,
  peaks,
  current,
  index,
}: {
  row: Strip;
  peaks?: [number, number];
  current: Strip;
  index: number;
}) {
  const val = t.level;
  const values = peaks ?? zero,
    peak = log(Math.max(...values)),
    master = t.kind === 'master',
    active = current === t;
  const { frame, show: focus } = useWork();
  const select = () => desk({ strip: t.id });
  const enable = () => {
    select();
    if (!frame.get('strip')) focus('strip');
  };
  const fx = t.rack?.filter((u) => !u.off).length ?? 0;
  return (
    <section
      data-strip={t.id}
      data-kind={t.kind}
      data-sel={active}
      data-muted={!!t.mute}
      style={styleVars({ '--color': color[t.kind] })}
      className={cx(m.strip, master && m.master)}
      onPointerDown={select}
    >
      <button type="button" {...tip('Inspect ' + t.name)} className={m.top} onClick={enable}>
        <span>
          <Icon name={icon[t.kind]} size={12} />
          {master ? 'M' : String(index).padStart(2, '0')}
          <em data-on={fx > 0}>{fx ? `${fx} FX` : 'FX'}</em>
        </span>
        <strong title={t.name}>{t.name}</strong>
      </button>
      <div className={m.switches}>
        <button
          type="button"
          {...tip('Mute ' + t.name)}
          aria-pressed={!!t.mute}
          onClick={() => stripEdit(t.id, (r) => (r.mute = !r.mute))}
        >
          <i />M
        </button>
        {!master && (
          <button
            type="button"
            {...tip('Solo ' + t.name)}
            aria-pressed={!!t.solo}
            onClick={() => stripEdit(t.id, (r) => (r.solo = !r.solo))}
          >
            S
          </button>
        )}
        <button
          type="button"
          {...tip('Reset ' + t.name + ' fader')}
          onClick={() =>
            stripEdit(t.id, (r) => {
              r.level = 0;
              r.pan = 0;
            })
          }
        >
          <Icon name="RotateCcw" size={11} />
        </button>
      </div>
      <Pan t={t} />
      <div className={m.fader}>
        <div className={m.scale}>
          {[12, 0, -12, -24, -36, -48, -60, -80].map((n) => (
            <span key={n} style={{ top: ((12 - n) / 92) * 100 + '%' }}>
              {n === -80 ? '−∞' : fmt(n)}
            </span>
          ))}
        </div>
        <div className={m.throw} style={styleVars({ '--value': (12 - val) / 92 })}>
          <i />
          <b />
          <Slider
            label={'Fader ' + t.name}
            min={-80}
            max={12}
            step={0.5}
            vertical
            value={t.level}
            onSet={(v) => stripEdit(t.id, (s) => (s.level = v))}
          />
        </div>
        <div className={m.level} aria-label={'Stereo meter ' + t.name} data-peak={rnd(peak, 1)}>
          {values.map((v, i) => (
            <Leds key={i} value={v} />
          ))}
        </div>
      </div>
      <button
        type="button"
        className={m.bottom}
        onClick={enable}
        {...tip('Show channel settings · ' + t.name)}
      >
        <b>{fmt(val)} dB</b>
        <em data-over={peak >= 0}>{fmt(peak)}</em>
      </button>
      <Patch t={t} current={current} />
    </section>
  );
}
function Inspector({ t, rows }: { t: Strip; rows: Strip[] }) {
  const sc = useEditor(selectScene);
  const edit = (fn: (row: Strip) => void) => stripEdit(t.id, fn);
  const groups = rows.filter((t) => t.kind === 'bus'),
    returns = rows.filter((t) => t.kind === 'return');
  const track = t.kind === 'audio' || t.kind === 'video',
    bus = t.kind === 'bus';
  const removable =
    (bus && !presets.some(([id]) => id === t.id)) ||
    (t.kind === 'return' && t.id !== 'room' && t.id !== 'echo') ||
    (track && !ordered(sc, t.id).length);
  function remove() {
    mutate(() => {
      removeMixerChannel(scene(), t.id);
    });
    desk({ strip: 'master' });
  }
  return (
    <aside className={m.details} data-channel={t.id} style={styleVars({ '--color': color[t.kind] })}>
      <div className={m.jump}>
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.closest('aside')!.scrollTop = 0;
          }}
        >
          Inserts
        </button>
        <button
          type="button"
          onClick={(e) => {
            const el = e.currentTarget.closest('aside')!;
            el.scrollTop = el.querySelector<HTMLElement>('[data-channel-rack]')!.offsetHeight;
          }}
        >
          Routing & sends
        </button>
        <span>{t.name}</span>
      </div>
      <ChannelRack t={t} />
      <section className={s.box}>
        <Heading
          icon={icon[t.kind]}
          tail={removable && <Action label="Remove mixer channel" icon="Trash2" small onClick={remove} />}
        >
          {channel[t.kind]} · {t.name}
        </Heading>
        <Line>
          <Name
            label="Channel name"
            value={t.name}
            onSet={(v) => {
              if (v) edit((s) => (s.name = v));
            }}
          />
          {track && (
            <List
              label="Route to group"
              compact
              value={t.route ?? ''}
              onSet={(v) =>
                edit((s) => {
                  if (v) s.route = v;
                  else delete s.route;
                })
              }
            >
              <option value="">→ Master</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  → {g.name}
                </option>
              ))}
            </List>
          )}
        </Line>
        <Line>
          <Field
            label="Gain"
            value={t.level}
            min={-80}
            max={12}
            step={0.5}
            unit="dB"
            onSet={(v) => edit((s) => (s.level = v))}
          />
          <Field label="Pan" min={-100} max={100} value={t.pan} onSet={(v) => edit((s) => (s.pan = v))} />
        </Line>
      </section>
      {(bus || track) && (
        <section className={s.box}>
          {bus && (
            <>
              <List
                label="Duck when active"
                value={t.duck?.source ?? ''}
                onSet={(v) =>
                  edit((s) => {
                    if (v) s.duck = { source: v, depth: s.duck?.depth ?? 12 };
                    else delete s.duck;
                  })
                }
              >
                <option value="">Ducking off</option>
                {groups
                  .filter((v) => v.id !== t.id)
                  .map((v) => (
                    <option value={v.id} key={v.id}>
                      {v.name}
                    </option>
                  ))}
              </List>
              {t.duck && (
                <Param
                  label="Reduction"
                  unit="dB"
                  min={0}
                  max={40}
                  value={t.duck.depth}
                  onSet={(v) =>
                    edit((s) => {
                      if (s.duck) s.duck.depth = v;
                    })
                  }
                />
              )}
            </>
          )}
          <Heading icon="Route">Post-fader sends</Heading>
          {returns.map((v) => (
            <Param
              key={v.id}
              label={v.name}
              min={0}
              max={100}
              unit="%"
              value={Math.round((t.sends?.[v.id] ?? 0) * 100)}
              onSet={(a) => edit((s) => ((s.sends ??= {})[v.id] = a / 100))}
            />
          ))}
        </section>
      )}
      <section className={s.box}>
        {t.kind === 'return' && (
          <Hint>
            Shared wet path. Turn up sends on a track or group. A 100% mix avoids adding the dry signal twice.
          </Hint>
        )}
        {t.kind === 'master' && (
          <Hint>Master processing and level affect the exported mix. Monitor volume does not.</Hint>
        )}
      </section>
    </aside>
  );
}
export function Mixer() {
  const sc = useEditor(selectScene),
    selected = useEditor(selectCurrent),
    frame = useEditor((st) => st.ui.frame),
    strip = useDesk((d) => d.strip);
  const rows = useMemo(() => consoleRows(sc), [sc]),
    master = rows.at(-1)!;
  const all = [master, ...rows.slice(0, -1)];
  const preferred = selected && (pair(selected, sc)?.type === 'audio' ? pair(selected, sc) : selected);
  const current =
    rows.find((t) => t.id === strip) ??
    (preferred && rows.find((t) => t.id === laneId(preferred))) ??
    rows.find((s) => s.kind === 'audio') ??
    master;
  const [block, refresh] = useState(0);
  const playing = useEditor((st) => st.playing);
  useLayoutEffect(() => (playing ? watchMeter(() => refresh((k) => k + 1)) : undefined), [playing]);
  const peaks = useMemo(() => meterAt(sc, frame), [sc, frame, block, playing]);
  const scroll = useRef<HTMLDivElement>(null);
  const meter = useLayout((st) => st.meter);
  const { show, frame: layout } = useWork();
  useLayoutEffect(() => {
    const el = scroll.current,
      node = el?.querySelector<HTMLElement>(`[data-strip="${CSS.escape(current.id)}"]`);
    if (!el || !node || current.kind === 'master') return;
    const r = el.getBoundingClientRect(),
      b = node.getBoundingClientRect();
    if (b.left < r.left + b.width) el.scrollLeft += b.left - r.left - b.width - 10;
    if (b.right > r.right) el.scrollLeft += b.right - r.right + 8;
  }, [current.id, current.kind, meter]);
  const dest = rows.find((r) => r.id === current.route) ?? master;
  return (
    <>
      <Processor rows={rows} peaks={peaks} />
      <Pane id="meters" tag="Master">
        <Meters peaks={peaks} current={current} master={master} />
      </Pane>
      <Pane id="strip" tag={current.name}>
        <Inspector key={current.id} t={current} rows={rows} />
      </Pane>
      <Pane
        id="mixer"
        tools={
          <Q
            icon={meter === 'tight' ? 'Columns2' : 'Columns3'}
            label="Compact mixer strips"
            active={meter === 'tight'}
            onClick={() => pref({ meter: meter === 'tight' ? 'wide' : 'tight' })}
          />
        }
      >
        <Processor rows={rows} peaks={peaks} docked />
        <div className={m.bar}>
          <List label="Select mixer channel" value={current.id} compact onSet={(v) => desk({ strip: v })}>
            {all.map((t) => (
              <option value={t.id} key={t.id}>
                {t.name}
              </option>
            ))}
          </List>
          <Action small label="Add mixer group" icon="Plus" onClick={() => desk({ strip: newGroup() })}>
            Group
          </Action>
          <Action small label="Add mixer return" icon="Plus" onClick={() => desk({ strip: newReturn() })}>
            Return
          </Action>
          <span className="flex" />
          <span>Post-fader · Stereo</span>
          <Action
            small
            label="Clear all solo switches"
            disabled={!rows.some((s) => s.solo)}
            onClick={() =>
              stripEdit(current.id, () => {
                for (const t of scene().mix ?? []) t.solo = false;
              })
            }
          >
            Clear solo
          </Action>
          {!layout.get('strip') && (
            <Q label="Mixer channel inspector" icon="SlidersHorizontal" onClick={() => show('strip')} />
          )}
        </div>
        <div className={m.main}>
          <div className={m.bank} ref={scroll} data-size={meter}>
            {all.map((t, index) => (
              <Fader key={t.id} row={t} peaks={peaks[t.id]} current={current} index={index} />
            ))}
          </div>
          <Wires bank={scroll} current={current} />
        </div>
        <div className={m.legend}>
          <span>
            <Icon name="Route" size={13} />
            {current.name}
          </span>
          <Icon name="ArrowRight" size={13} />
          <b>{current === master ? 'Output' : dest.name}</b>
          {!!current.sends &&
            rows
              .filter((t) => (current.sends?.[t.id] ?? 0) > 0)
              .map((t) => (
                <em key={t.id}>
                  {t.name} {rnd(current.sends![t.id] * 100)}%
                </em>
              ))}
          <span className="flex" />
          <small>
            {track(current)
              ? 'Use the arrows to route · Waves toggle a send'
              : 'Drag a pan knob · Shift for fine control'}
          </small>
        </div>
      </Pane>
    </>
  );
}
