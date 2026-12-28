import { isSound, colors, groups } from '@/fx/catalog';
import { LiveNumber, LiveRange, useParameter } from '@/components/LiveFields';
import { Select } from '@/components/FormControls';
import { AudioProof } from '@/fx/AudioProof';
import { useState, useRef, useLayoutEffect, type PointerEvent } from 'react';
import { gesture } from '@/app/gesture';
import { pop } from '@/app/overlays';
import { Icon, tip, styleVars, cx } from '@/components/controls';
import { useWork } from '@/desk/Shell';
import { useAuto } from '@/desk/automation';
import { clamp, rnd } from '@/model/math';
import { useConfig, settings } from '@/studio/settings';
import { useEditor } from '@/state/editor';
import type { Unit, Strip, Settings } from './types';
import { processors, type Kind } from './specs';
import { stripPass, response, dials, title, insert } from './insert';
import { db, type Meter } from './mix';
import { updateUnit, selectEffect, useInsert, loadPatch, PresetMenu } from './ChannelRack';
import { Knob } from './Knob';
import s from './Processor.module.css';

const tone: Record<string, string> = {
  avEQ: '#68e8c9',
  avHigh: '#64d2f6',
  avLow: '#75d8ec',
  avReverb: '#b5a3ff',
  avWidth: '#5ce0de',
  avCompressor: '#f4bd68',
  avLimit: '#ff886f',
  avDrive: '#ffae66',
  avDelay: '#8cb8ff',
  avEcho: '#8ddedb',
  avGate: '#d6df75',
};
const points = (n: number) => Array.from({ length: n }, (_, i) => i);
const curve = (fn: (t: number) => number, n = 124) =>
  points(n + 1)
    .map((i) => `${i === 0 ? 'M' : 'L'}${rnd((i * 480) / n, 2)},${rnd(clamp(fn(i / n), -12, 161), 2)}`)
    .join(' ');
const hz = (x: number) => 20 * 800 ** (x / 480),
  xHz = (f: number) => (480 * Math.log(f / 20)) / Math.log(800),
  yDB = (v: number) => 68 - 2.9 * v;
const log = (a: number) => 20 * Math.log10(Math.max(0.00001, a));
const dbTxt = (v: number) => (v < -80 ? '−∞' : v.toFixed(1));
const grid = (
  <>
    {points(6).map((i) => (
      <path key={i} d={`M0 ${i * 28 + 1}h480`} />
    ))}
    {points(11).map((i) => (
      <path key={i} d={`M${i * 48} 0v142`} />
    ))}
  </>
);
function Spectrum({
  k,
  v,
  edit,
  bins,
}: {
  bins?: Uint8Array;
  k: Kind;
  v: Settings;
  edit: (v?: Settings, commit?: boolean) => void;
}) {
  const fn = response(k, v);
  const controls =
    k === 'avEQ'
      ? [
          ['lowHz', 'bass', '#65e6ab'],
          ['center', 'mid', '#f4ce85'],
          ['highHz', 'treble', '#83bdff'],
        ]
      : [['hz', '', '#8de4ff']];
  const d = curve((f) => yDB(fn(hz(f * 480))));
  const [active, pick] = useState('');
  return (
    <>
      <g className={s.grid}>
        {[-18, -12, -6, 0, 6, 12, 18].map((g) => (
          <path key={g} d={`M0 ${yDB(g)}h480`} />
        ))}
        {[20, 30, 40, 60, 80, 100, 200, 300, 400, 600, 800, 1000, 2000, 4000, 6000, 8000, 10000, 14000].map(
          (f) => (
            <path key={f} d={`M${xHz(f)} 0v144`} />
          )
        )}
      </g>
      {bins && (
        <path
          data-spectrum=""
          fill="currentColor"
          opacity=".23"
          d={Array.from(bins, (v, i) => `M${i * 7.5} 144v${-v * 0.48}h6.25V144Z`).join('')}
        />
      )}
      <path className={s.fill} d={d + ' L480 144 H0 Z'} />
      <path className={s.trace} d={d} />
      {[50, 100, 250, 500, 1000, 2000, 5000, 10000].map((f) => (
        <text key={f} x={xHz(f)} y="136" textAnchor="middle">
          {f >= 1000 ? `${f / 1000}k` : f}
        </text>
      ))}
      {[-12, 0, 12].map((g) => (
        <text x="8" y={yDB(g) - 3} key={g}>
          {g > 0 ? '+' : ''}
          {g}
        </text>
      ))}
      {controls.map(([freq, gain, tint], i) => {
        const specs = dials(k),
          x = xHz(v[freq]),
          y = yDB(gain ? v[gain] : fn(v[freq]));
        return (
          <g
            key={freq}
            data-eq-point={freq}
            className={s.dot}
            style={{ color: tint }}
            transform={`translate(${x} ${y})`}
            onDoubleClick={() =>
              edit({ [freq]: specs[freq][3], ...(gain ? { [gain]: specs[gain][3] } : {}) }, true)
            }
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
              let values: Settings = {};
              const done = () => {
                pick('');
                edit();
              };
              gesture(
                e.nativeEvent,
                (_a, _b, ev) => {
                  pick(freq);
                  values = {
                    [freq]: Math.round(
                      clamp(hz((480 * (ev.clientX - box.left)) / box.width), specs[freq][1], specs[freq][2])
                    ),
                  };
                  if (gain)
                    values[gain] = clamp(
                      Math.round(((68 - (144 * (ev.clientY - box.top)) / box.height) / 2.9) * 2) * 0.5,
                      -18,
                      18
                    );
                  edit(values);
                },
                (did) => {
                  pick('');
                  if (did) edit(values, true);
                },
                'crosshair',
                1,
                done
              );
            }}
          >
            <path d={`M0 ${-y} V${143 - y}`} stroke="currentColor" opacity=".4" />
            <circle r="12" fill="currentColor" opacity=".15" />
            <circle r="7" fill="#13181e" stroke="currentColor" strokeWidth="1.5" />
            <text y="3" textAnchor="middle" style={{ fill: tint }}>
              {i + 1}
            </text>
            {active === freq && (
              <text
                textAnchor={x > 300 ? 'end' : 'start'}
                x={x > 300 ? -12 : 12}
                y="-9"
                style={{ fill: tint }}
              >
                {v[freq]} Hz {gain ? `${v[gain]} dB` : ''}
              </text>
            )}
          </g>
        );
      })}
    </>
  );
}
function Room({ v }: { v: Settings }) {
  const w = 47 + v.room * 0.93,
    h = w * 0.35,
    sc = v.spread / 100;
  return (
    <>
      <g transform="translate(133 70)">
        {points(7).map((i) => {
          const t = 0.28 + i * 0.12;
          return (
            <path
              key={i}
              stroke="currentColor"
              opacity={0.12 + t * 0.6}
              fill="none"
              d={`M${-w * t} ${-h * t}l${w * t} ${-h * t} ${w * t} ${h * t}v${h * 2 * t}l${-w * t} ${h * t * 0.75} ${-w * t} ${-h * t * 0.75}z M${-w * t} ${-h * t}l${w * t} ${h * t * 0.8} ${w * t} ${-h * t * 0.8} M0 ${-h * t * 0.2}v${h * 1.95 * t}`}
            />
          );
        })}
        <circle r="3" cx={-25 * sc} cy="15" fill="#5fe7db" />
        <circle r="3" cx={25 * sc} cy="15" fill="#5fe7db" />
      </g>
      {points(66).map((i) => (
        <path
          key={i}
          d={`M${253 + i * 3.2} 115v${-(i % 5 ? 42 : 84) * Math.exp(-i * (0.012 + (100 - v.decay) * 0.0011)) * (0.72 + Math.sin(i * 5) * 0.27)}`}
          stroke="currentColor"
          opacity={0.95 - i * 0.00013 * v.damping}
        />
      ))}
      <text x="253" y="21">
        REFLECTIONS
      </text>
      <text x="253" y="132">
        0 ms
      </text>
      <text x="409" y="132">
        DIFFUSE
      </text>
    </>
  );
}
function Display({
  k,
  v,
  meter,
  field,
  edit,
}: {
  k: Kind;
  v: Settings;
  meter: number[] & { spectrum?: Uint8Array };
  field: number[];
  edit: (v?: Settings, commit?: boolean) => void;
}) {
  const f = useEditor((a) => a.ui.frame);
  const last = useRef<number>(-1),
    memory = useRef<number[][]>([]);
  useLayoutEffect(() => {
    if (last.current !== f) {
      memory.current = [...memory.current.slice(-109), meter];
      last.current = f;
    } else memory.current[memory.current.length - 1] = meter;
  }, [f, meter]);
  const peak = log(meter[0]),
    gr = meter[1];
  const eq = ['avEQ', 'avLow', 'avHigh'].includes(k);
  const dynamics = ['avLimit', 'avCompressor', 'avGate'].includes(k);
  const delay = k === 'avDelay' || k === 'avEcho';
  const drive = db(v.drive);
  const map = curve((x) => 72 - (60 * Math.tanh((x * 2 - 1) * drive)) / Math.tanh(drive));
  const threshold = k === 'avLimit' ? v.ceiling : v.threshold;
  const line = curve((x) => {
    const n = x * 66 - 60;
    const out =
      k === 'avGate'
        ? n - (n < threshold ? v.range : 0)
        : Math.min(n, threshold + (n - threshold) / (v.ratio ?? 1e6)) + (v.makeup ?? 0);
    return 132 - (out + 60) * 1.85;
  });
  const spread = field[1] + field[0] > 0 ? field[1] / (field[0] + field[1]) : 0;
  return (
    <div className={s.display}>
      <svg viewBox="0 0 480 144" preserveAspectRatio="none" role="img" aria-label={title(k) + ' response'}>
        {!eq && <g className={s.grid}>{grid}</g>}
        {eq && <Spectrum k={k} v={v} edit={edit} bins={meter.spectrum} />}
        {dynamics && (
          <>
            <g transform="scale(.44 1)">
              <path className={s.fill} d={line + 'L480 144 H0Z'} />
              <path d="M0 132L480 10" stroke="#a4abb78a" strokeDasharray="3 4" />
              <path className={s.trace} d={line} />
            </g>
            <path
              d={`M${clamp((60 + threshold) * 3.2, 0, 210)} 10V134`}
              stroke="currentColor"
              strokeDasharray="2 3"
            />
            <g>
              {memory.current.map(([a, g], i) => (
                <g key={i} transform={`translate(${462 - (memory.current.length - i) * 2} 0)`}>
                  <path d={`M0 118 v${-clamp(log(a) + 60, 0, 70)}`} stroke="#72d7c9" />
                  <path d={`M0 29 v${clamp(g * 2.6, 0, 58)}`} stroke="currentColor" />
                </g>
              ))}
            </g>
            <rect x="238" y="23" width={Math.min(223, gr * 9.3)} height="4" fill="currentColor" />
            <text x="238" y="17">
              REDUCTION
            </text>
            <text x="460" y="17" textAnchor="end" style={{ fill: 'currentColor' }}>
              {gr.toFixed(1)} dB
            </text>
            <text x="238" y="134">
              OUT PEAK
            </text>
            <text x="460" y="134" textAnchor="end" fill="#85ceed">
              {dbTxt(peak)} dB
            </text>
          </>
        )}
        {k === 'avReverb' && <Room v={v} />}
        {delay && (
          <>
            {['L', 'R'].map((side, c) => (
              <g key={side} transform={`translate(24 ${c * 59 + 43})`}>
                <text x="-15" y="2">
                  {side}
                </text>
                <path d="M0 0H446" stroke="#62728b" />
                {points(48).map((i) => {
                  const amp = i ? (Math.pow(v.feedback / 100, i - 1) * v.mix) / 100 : 1 - v.mix / 100;
                  const dx = i * v.ms * 0.16 * (c ? 1 + (v.offset ?? 0) * 0.01 : 1);
                  return (
                    <path
                      key={i}
                      transform={`translate(${dx} 0)`}
                      d={`M0 ${-amp * 28}v${amp * 56}m2 ${-amp * 44}v${amp * 34}m2 ${-amp * 26}v${amp * 16}`}
                      stroke={v.cross && i % 2 === c ? '#7beda8' : 'currentColor'}
                      strokeWidth="1.5"
                    />
                  );
                })}
              </g>
            ))}
            <text x="25" y="137">
              0
            </text>
            <text x="185" y="137">
              1 s
            </text>
            <text x="345" y="137">
              2 s
            </text>
          </>
        )}
        {k === 'avDrive' && (
          <>
            <path className={s.fill} d={map + 'L480 72 H0 Z'} />
            <path d="M0 132L480 12" stroke="#959aa7" strokeDasharray="3 5" />
            <path d={map} className={s.trace} />
            <text x="14" y="21">
              SOFT CLIP · {v.drive} dB
            </text>
            <text x="466" y="132" textAnchor="end">
              TRANSFER
            </text>
          </>
        )}
        {k === 'avWidth' && (
          <>
            <g transform="translate(169 72)">
              {[1, 2, 3].map((i) => (
                <ellipse rx={i * 38} ry={i * 21} fill="none" stroke="#435662" key={i} />
              ))}
              <path
                d="M-119 0h238 M0 -70v140 M-102 -57L102 57 M-102 57L102 -57"
                stroke="#536574"
                strokeDasharray="2 3"
              />
              <ellipse className={s.fill} rx={v.width * 0.54} ry="55" />
              <ellipse
                fill="none"
                stroke="currentColor"
                rx={Math.min(118, spread * 169)}
                ry={Math.min(60, field[0] * 240)}
              />
            </g>
            <text x="304" y="38">
              MID
            </text>
            <text x="304" y="88">
              SIDE
            </text>
            {field.map((a, i) => (
              <rect
                key={i}
                x="304"
                y={45 + i * 50}
                width={Math.min(155, Math.max(0, log(a) + 60) * 2.45)}
                height="8"
                fill={i ? 'currentColor' : '#82adff'}
              />
            ))}
            <text x="456" y="130" textAnchor="end">
              {v.width}% WIDTH
            </text>
          </>
        )}
      </svg>
    </div>
  );
}
const none = [0, 0];
function Tempo({ u, t, ms }: { u: Unit; t: Strip; ms: number }) {
  const grid = useAuto((a) => a.tempo);
  const bpm = u.bpm ?? clamp(grid || 120, 30, 300);
  return (
    <div className={s.tempo}>
      <span>SYNC</span>
      <Select
        className={s.fieldSelect}
        ariaLabel="Delay division"
        value={String(u.sync ?? 0)}
        onChange={(v) => updateUnit(t, u, { sync: +v, bpm })}
        options={[
          [0, 'Free'], [0.125, '1/32'], [0.25, '1/16'], [1 / 3, '1/8 T'], [0.5, '1/8'], [0.75, '1/8 ·'], [1, '1/4'], [1.5, '1/4 ·'], [2, '1/2'],
        ].map(([n, l]) => ({ value: String(n), label: String(l) }))}
      />
      <LiveNumber
        aria-label="Delay BPM"
        value={bpm}
        min={30}
        max={300}
        set={(bpm) => updateUnit(t, u, { bpm })}
      />
      BPM
      {grid > 0 && (
        <button type="button" onClick={() => updateUnit(t, u, { bpm: clamp(grid, 30, 300) })}>
          Use grid
        </button>
      )}
      <strong>{rnd(ms, 1)} ms</strong>
    </div>
  );
}
function Face({ t, u, peaks, dock }: { t: Strip; u: Unit; peaks: Meter; dock: boolean }) {
  const edit = useParameter(),
    wet = u.wet ?? 100,
    a = useInsert(),
    { size, frame } = useWork(),
    k = u.kind,
    legacy = k === 'avEQ' && u.settings?.center === undefined,
    params = legacy ? processors[k].params : dials(k);
  const newSettings = (items: Settings) => ({
    ...Object.fromEntries(Object.entries(params).map(([key, p]) => [key, p[3]])),
    ...u.settings,
    ...items,
  });
  const values = stripPass({ ...u, settings: newSettings({}) }).values;
  const apply = (v: Settings) => updateUnit(t, u, { settings: newSettings(v) });
  const change = (v?: Settings, commit = false) => {
    if (!v) return edit.cancel();
    if (commit && !edit.open) return apply(v);
    edit.preview(() => apply(v));
    if (commit) edit.finish();
  };
  const key = `bus:${t.id}:${u.id}`,
    meter = peaks[key] ?? none;
  const def = { w: 576, h: 395, x: (size.w - 576) * 0.5, y: Math.max(4, (frame.viewer.h - 395) * 0.5) };
  function bounds(b: typeof def) {
    const w = clamp(b.w, Math.min(size.w - 4, 315), Math.min(950, size.w - 4)),
      h = clamp(b.h, Math.min(size.h - 4, 216), size.h - 4);
    return { w, h, x: clamp(b.x, 2, size.w - w - 2), y: clamp(b.y, 2, size.h - (a.mini ? 34 : h) - 2) };
  }
  const box = bounds(a.box ?? def);
  const drag = (e: PointerEvent, scale = false) => {
    if (e.button !== 0 || !settings().dock) return;
    e.preventDefault();
    e.stopPropagation();
    gesture(
      e.nativeEvent,
      (dx, dy, ev) => {
        const container = document.getElementById('reel')!.getBoundingClientRect();
        selectEffect({
          dock: false,
          box: bounds(
            scale
              ? { ...box, w: box.w + dx, h: box.h + dy }
              : dock
                ? { ...box, x: ev.clientX - container.x - box.w * 0.5, y: ev.clientY - container.y - 16 }
                : { ...box, x: box.x + dx, y: box.y + dy }
          ),
        });
      },
      () => {},
      scale ? 'nwse-resize' : 'grabbing',
      3,
      () => selectEffect({ box, dock })
    );
  };
  const position = dock ? {} : { left: box.x, top: box.y, width: box.w, height: a.mini ? 36 : box.h };
  const bypass = u.off || t.bypassRack;
  const idx = t.rack!.findIndex((v) => v.id === u.id);
  return (
    <section
      className={cx(s.face, dock ? s.docked : s.float)}
      data-plugin={k}
      data-bypassed={!!bypass}
      data-docked={dock}
      data-mini={!!a.mini}
      style={{ ...position, ...styleVars({ '--tone': isSound(k) ? colors[groups[k]] : tone[k] }) }}
    >
      <header>
        <button
          type="button"
          className={s.power}
          aria-pressed={!u.off}
          {...tip('Bypass selected insert')}
          onClick={() => updateUnit(t, u, { off: !u.off })}
        >
          <Icon name="Power" size={14} />
        </button>
        <div onPointerDown={drag.bind(null)} onDoubleClick={() => selectEffect({ mini: !a.mini })}>
          <span>{String((u.slot ?? idx) + 1).padStart(2, '0')}</span>
          <strong>{title(k)}</strong>
          <small>{t.name}</small>
          <Icon name="GripHorizontal" size={15} />
        </div>
        <button
          type="button"
          {...tip(dock ? 'Float processor' : 'Dock processor')}
          disabled={!settings().dock}
          onClick={() => selectEffect({ dock: !dock, mini: false })}
        >
          <Icon name={dock ? 'PictureInPicture2' : 'PanelRight'} size={14} />
        </button>
        <button
          type="button"
          {...tip(a.mini ? 'Expand processor' : 'Collapse processor')}
          onClick={() => selectEffect({ mini: !a.mini })}
        >
          <Icon name={a.mini ? 'ChevronDown' : 'Minus'} size={14} />
        </button>
        <button type="button" {...tip('Close processor')} onClick={() => selectEffect({ effect: undefined })}>
          <Icon name="X" size={15} />
        </button>
      </header>
      {!a.mini && (
        <div className={s.body}>
          <div className={s.tools}>
            <span>{bypass ? 'BYPASSED' : 'STEREO'}</span>
            <div className={s.meter}>
              <i style={{ width: clamp((log(meter[0]) + 60) / 0.63, 0, 100) + '%' }} />
            </div>
            <small>{dbTxt(log(meter[0]))} dB</small>
            <button
              type="button"
              {...tip('Processor presets')}
              onClick={(e) => pop(e.currentTarget, <PresetMenu t={t} u={u} />, 198, 'insert-preset')}
            >
              Presets <Icon name="ChevronDown" size={12} />
            </button>
            <button
              type="button"
              {...tip('Reset processor parameters')}
              onClick={() => loadPatch(t, u, 'Default')}
            >
              <Icon name="RotateCcw" size={13} />
            </button>
          </div>
          {legacy ? (
            <button
              type="button"
              className={s.legacy}
              onClick={() => updateUnit(t, u, { settings: insert(k, 0, { settings: u.settings }).settings })}
            >
              Legacy crossover EQ · Convert to parametric
            </button>
          ) : isSound(k) ? (
            <AudioProof
              tap={{ strip: t.id, unit: u.id }}
              editHz={(hz, commit) => change(hz === undefined ? undefined : { hz }, commit)}
              unit={{ kind: k, values, id: u.id, wet }}
            />
          ) : (
            <Display k={k} v={values} meter={meter} field={peaks[key + ':field'] ?? none} edit={change} />
          )}
          {k === 'avDelay' && <Tempo u={u} t={t} ms={values.ms} />}
          <div className={s.knobs}>
            {Object.entries(params).map(([id, spec]) => (
              <Knob
                key={id}
                label={spec[0]}
                spec={spec}
                value={values[id]}
                disabled={!!u.sync && id === 'ms'}
                set={(v) => apply({ [id]: v })}
              />
            ))}
          </div>
          <footer>
            <Icon name={processors[k].icon} size={14} />
            <b>KINETIC</b>
            <span>FX</span>
            <small>Shift · Fine　 Double-click · Reset</small>
            <label>
              Wet
              <LiveRange
                ariaLabel="Insert wet mix"
                min={0}
                max={100}
                value={wet}
                set={(v) => updateUnit(t, u, { wet: v })}
              />
              {wet}%
            </label>
          </footer>
        </div>
      )}
      {!dock && !a.mini && (
        <button
          type="button"
          className={s.grip}
          {...tip('Resize processor')}
          onPointerDown={(e) => drag(e, true)}
        >
          <Icon name="MoveDiagonal" size={12} />
        </button>
      )}
    </section>
  );
}
export function Processor({
  rows,
  peaks,
  docked = false,
}: {
  rows: Strip[];
  peaks: Meter;
  docked?: boolean;
}) {
  const a = useInsert(),
    pref = useConfig((st) => st.values.plugin);
  const { frame } = useWork();
  const t = rows.find((t) => t.id === a.channel),
    u = t?.rack?.find((u) => u.id === a.effect);
  const active = !!frame.get('mixer') && (a.dock ?? pref === 'Docked');
  return active === docked && u && t ? <Face key={u.id} t={t} u={u} peaks={peaks} dock={active} /> : null;
}
