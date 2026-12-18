import { useState } from 'react';
import { enableRemap, moveClip, stretchLayer, toggleFreeze, trim } from '@/commands/edit';
import { localTime } from '@/engine/compositor';
import { go, pause } from '@/engine/transport';
import { clamp, rnd } from '@/model/math';
import type { Layer } from '@/model/types';
import { pair } from '@/reel/timing';
import { linkMatched, partner, unlink } from '@/reel/ops';
import { liveNumber } from '@/nodes/runtime';
import { scene } from '@/state/access';
import { resetSelection, selectScene, useEditor } from '@/state/editor';
import { editLayer } from '@/state/history';
import { MAX_FRAMES, frameLabel } from '@/timeline/duration';
import { Action, Row, More, Switch, Note, Stat, Scalar, type Subject } from './Kit';
import s from './InspectorTools.module.css';

function Timebar({ layer: l }: Subject) {
  const sc = useEditor(selectScene),
    f = useEditor((st) => st.ui.frame);
  const pos = (v: number) => Math.max(0, Math.min(250, (v * 250) / sc.n));
  return (
    <div className={s.readout}>
      <Stat title={`${l.in} → ${l.out} · ${sc.fps} fps`} value={frameLabel(l.out - l.in)} />
      <button
        type="button"
        aria-label="Seek on scene overview"
        onClick={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          pause();
          go(e.detail ? Math.floor(((e.clientX - b.x) / b.width) * sc.n) : l.in);
        }}
      >
        <svg
          viewBox="0 0 250 21"
          className={s.preview}
          role="img"
          aria-label="Work area, layer span and playhead"
        >
          <rect x="0" y="6" width="250" height="12" rx="2" fill="#303138" />
          <rect
            x={pos(sc.work[0])}
            y="1"
            width={pos(sc.work[1]) - pos(sc.work[0])}
            height="2"
            rx="1"
            fill="#74798b"
          />
          <rect
            x={pos(l.in)}
            y="6"
            width={Math.max(0, pos(l.out) - pos(l.in))}
            height="12"
            rx="2"
            fill={l.color}
            opacity=".65"
          />
          <path d={`M${pos(f + 0.5)} 0v21`} stroke="white" strokeWidth="2" />
        </svg>
      </button>
      <Stat title={'Duration · ' + rnd((l.out - l.in) / sc.fps, 3) + ' s'} value={'F ' + f} />
    </div>
  );
}
export function TimingTools({ layer: l }: Subject) {
  const sc = useEditor(selectScene),
    f = useEditor((st) => st.ui.frame),
    b = pair(l, sc),
    matched = b ?? partner(sc, l);
  const [scale, resize] = useState(false);
  // The shared transaction guard keeps A/V linked in every workspace. Solo
  // timing edits must actually detach the pair, not just hide a local toggle.
  const synced = !!b,
    blocked = synced && (b.lock || b.in !== l.in || b.out !== l.out),
    graphSource = [l, b].some(
      (o) => o && ['source', 'nodeRate', 'nodeOffset'].some((k) => liveNumber(o, k, f, sc) != null)
    ),
    blockSource = blocked || graphSource,
    n = l.out - l.in;
  const apply = (edit: (layer: Layer) => void, retime = false) => {
    if (blocked) return;
    editLayer((target) => {
      const other = pair(target, scene());
      if (synced && (!other || other.lock || other.in !== target.in || other.out !== target.out)) return;
      edit(target);
      if (synced && other) edit(other);
      if (retime) resetSelection();
    });
  };
  const start = (v: number) => apply((o) => moveClip(o, v - o.in), true);
  const change = (size: number, stretch = scale) =>
    apply((o) => {
      if (stretch) stretchLayer(o, size);
      else trim(o, 'r', o.in + size);
    }, true);
  const toIn = (at: number) => apply((o) => trim(o, 'l', at), true);
  const setSpeed = (v: number) =>
    apply((o) => {
      o.rate = v / 100;
    });
  const fixed = !!(l.remap || l.freeze != null || (synced && (b?.remap || b?.freeze != null)));
  return (
    <>
      <Timebar layer={l} />
      {matched && (
        <>
          <Stat title={b ? 'Linked to' : 'Match'} value={matched.name} />
          <Row>
            <Action
              label={b ? 'Unlink picture and sound' : 'Relink picture and sound'}
              icon={b ? 'Unlink' : 'Link'}
              disabled={!!(matched.lock || l.lock)}
              onClick={() =>
                editLayer((o) => {
                  if (b) {
                    const other = pair(o, scene());
                    if (other && !other.lock) unlink(scene(), o);
                  } else linkMatched(scene(), o);
                })
              }
            />
          </Row>
          <Note warn={!!blocked}>
            {blocked
              ? 'Unlock both clips and check their bounds before editing linked timing.'
              : b
                ? 'Timing edits apply to both clips. Unlink to edit them separately.'
                : 'These picture and sound clips have matching timing.'}
          </Note>
        </>
      )}
      <More label="Range & stretch" icon="Scissors" detail={`${rnd(n / sc.fps, 2)} s`}>
        <Scalar
          label="Start frame"
          min={Math.max(-MAX_FRAMES, 1 - n)}
          max={MAX_FRAMES - n}
          unit="f"
          integer
          value={l.in}
          disabled={blocked}
          onChange={start}
        />
        <Row>
          <Action label="−1 f" disabled={blocked || l.out <= 1} onClick={() => start(l.in - 1)} />
          <Action label="Start here" disabled={blocked || f + n > MAX_FRAMES} onClick={() => start(f)} />
          <Action label="+1 f" disabled={blocked || l.out >= MAX_FRAMES} onClick={() => start(l.in + 1)} />
        </Row>
        <Switch label="Stretch keys with duration" checked={scale} onChange={resize} />
        <Scalar
          label="Duration"
          unit="f"
          min={Math.max(1, 1 - l.in)}
          max={MAX_FRAMES - l.in}
          integer
          value={n}
          onChange={(v) => change(v)}
          disabled={blocked}
        />
        <Scalar
          label="Out (exclusive)"
          unit="f"
          min={Math.max(l.in + 1, 1)}
          max={MAX_FRAMES}
          integer
          value={l.out}
          onChange={(v) => change(v - l.in)}
          disabled={blocked}
        />
        <Row>
          {[0.5, 1.5, 2].map((factor) => (
            <Action
              key={factor}
              label={`${factor * 100}%`}
              hint="Stretch layer and key timings"
              disabled={blocked}
              onClick={() => change(Math.round(n * factor), true)}
            />
          ))}
        </Row>
        <Note>
          Start moves all keys. The percentage buttons always stretch the animation. Out is the first excluded
          frame.
        </Note>
        <Row>
          <Action label="Trim in here" disabled={blocked || f >= l.out} onClick={() => toIn(f)} />
          <Action
            label="Trim out here"
            disabled={blocked || f < l.in}
            onClick={() => change(f + 1 - l.in, false)}
          />
        </Row>
        <Row>
          <Action
            label="Jump to in"
            onClick={() => {
              pause();
              go(l.in);
            }}
          />
          <Action
            label="Jump to last"
            onClick={() => {
              pause();
              go(l.out - 1);
            }}
          />
        </Row>
      </More>
      <More
        label="Source playback"
        icon="Timer"
        detail={l.remap ? 'Remapped' : l.freeze != null ? 'Frozen' : `${rnd((l.rate ?? 1) * 100)}%`}
      >
        {graphSource && (
          <Note warn>
            A node controls source playback. Disable the graph or restore baked channels to edit here.
          </Note>
        )}
        <Stat title="Source frame" value={rnd(localTime(l, f, sc), 3)} />
        <Scalar
          label="Source speed"
          min={1}
          max={3200}
          unit="%"
          disabled={blockSource || fixed}
          value={(l.rate ?? 1) * 100}
          onChange={setSpeed}
        />
        <Row>
          {[50, 100, 200].map((rate) => (
            <Action
              key={rate}
              label={rate + '%'}
              disabled={blockSource || fixed}
              onClick={() => setSpeed(rate)}
            />
          ))}
        </Row>
        <Scalar
          label="Source slip"
          unit="f"
          min={-MAX_FRAMES}
          max={MAX_FRAMES}
          value={l.offset || 0}
          disabled={blockSource || fixed}
          onChange={(value) =>
            apply((o) => {
              o.offset = value;
            })
          }
        />
        <Row>
          <Action
            label={l.freeze != null ? 'Release freeze' : 'Freeze here'}
            disabled={blockSource}
            icon="Snowflake"
            onClick={() => apply((o) => toggleFreeze(o, f))}
          />
          <Action
            label="Reset source"
            disabled={blockSource}
            onClick={() =>
              apply((o) => {
                o.freeze = null;
                enableRemap(o, false);
                o.reverse = false;
                o.offset = 0;
                o.rate = 1;
                o.cycle = 'None';
              })
            }
          />
        </Row>
        <Note>
          {l.freeze != null
            ? 'Hold frame is the source position before reverse and repeat. Release the freeze to adjust speed.'
            : fixed
              ? 'Turn off remapping and freeze to edit source speed and slip.'
              : 'Affects time-based media, nested clips and drawings, not transform keys. For keys use Range & stretch.'}
        </Note>
        {l.freeze != null && (
          <Scalar
            label="Hold frame"
            unit="f"
            min={-MAX_FRAMES}
            max={MAX_FRAMES}
            value={l.freeze}
            disabled={blockSource}
            onChange={(v) =>
              apply((o) => {
                o.freeze = clamp(v, -MAX_FRAMES, MAX_FRAMES);
              })
            }
          />
        )}
      </More>
    </>
  );
}
