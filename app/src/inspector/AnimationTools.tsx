import { useState } from 'react';
import { run } from '@/commands/registry';
import { setEase } from '@/commands/edit';
import { go, pause } from '@/engine/transport';
import { curve, easeAt } from '@/model/interpolate';
import { finishChannels } from '@/model/finishing';
import { rnd } from '@/model/math';
import { prop, trackLabel } from '@/model/tracks';
import type { Easing, Layer } from '@/model/types';
import { patchUI, resetSelection, useEditor } from '@/state/editor';
import { editLayer } from '@/state/history';
import { Action, More, Note, Pick, Row, Scalar, Stat, Switch, type Subject } from './Kit';
import s from './InspectorTools.module.css';

export function targets(l: Layer) {
  const initial =
    l.type === 'audio'
      ? ['level', 'pan']
      : l.type === 'adjust'
        ? ['opacity']
        : [
            'x',
            'y',
            'sx',
            'sy',
            'rot',
            'opacity',
            'ax',
            'ay',
            'z',
            ...(l.space ? ['rx', 'ry', 'az'] : ['skew', 'skewY']),
          ];
  return [...new Set([...initial, ...Object.keys(l.props), ...finishChannels(l)])].filter(
    (k) => (k !== 'source' || l.remap) && l.props[k]?.control !== 'fixed'
  );
}
export function Target({ layer: l, k, label = 'Channel' }: Subject & { k: string; label?: string }) {
  const channels = targets(l);
  return (
    <Pick
      label={label}
      value={k}
      list={channels.map((t) => [t, trackLabel(l, t, true)])}
      onChange={(prop) => {
        resetSelection('key');
        patchUI({ prop });
      }}
    />
  );
}
const cubic: Record<string, number[]> = {
  Glide: [0.21, 0, 0.24, 1],
  Snap: [0.08, 0.86, 0.29, 1],
  'Wind up': [0.55, -0.41, 0.67, 1],
  Settle: [0.23, 0.94, 0.38, 1.36],
};
function Distribution({ ease }: { ease: Easing }) {
  return (
    <svg
      className={s.preview}
      viewBox="0 0 250 30"
      role="img"
      aria-label="Equal time samples along the motion"
    >
      <path d="M8 15H242" stroke="#575967" />
      <path d="M45 6v18M205 6v18" stroke="#a1a5b3" />
      {Array.from({ length: 13 }, (_, i) => (
        <circle
          key={i}
          cy="15"
          cx={45 + easeAt(ease, i / 12) * 160}
          r={i === 6 ? 4 : 3}
          fill={i === 6 ? 'var(--hot)' : '#d1d5e2'}
          stroke="#1c1d22"
        />
      ))}
    </svg>
  );
}
function Handles({ layer: l, ease }: Subject & { ease: Easing }) {
  const [mirror, setMirror] = useState(false);
  const b = curve(ease),
    paste = useEditor((st) => !!st.ui.copiedEase);
  const apply = (v: number[]) => editLayer(() => setEase('Custom', v.slice()));
  function adjust(i: number, n: number) {
    const next = b.slice();
    next[i] = n;
    if (mirror) next[(i + 2) % 4] = rnd(1 - n, 4);
    apply(next);
  }
  return (
    <>
      <div className={s.compact}>
        {['X1', 'Y1', 'X2', 'Y2'].map((label, i) => (
          <Scalar
            key={i}
            label={label}
            value={b[i]}
            min={i % 2 ? -0.5 : 0}
            max={i % 2 ? 1.5 : 1}
            step={0.01}
            onChange={(v) => adjust(i, v)}
            disabled={l.lock}
          />
        ))}
      </div>
      <Switch label="Mirror numeric edits" checked={mirror} onChange={setMirror} />
      <Row>
        <Action
          label="Reverse"
          icon="Repeat2"
          hint="Reflect both Bézier handles through the midpoint"
          onClick={() => apply([1 - b[2], 1 - b[3], 1 - b[0], 1 - b[1]].map((n) => rnd(n, 4)))}
        />
        <Action label="Copy" onClick={() => run('copy-ease')} />
        <Action label="Paste" disabled={!paste} onClick={() => run('paste-ease')} />
        <Action label="Save…" onClick={() => run('save-ease')} />
      </Row>
      <div className={s.compact}>
        {Object.entries(cubic).map(([label, points]) => (
          <Action key={label} label={label} onClick={() => apply(points)} />
        ))}
      </div>
      <div className={s.readout}>
        <Distribution ease={ease} />
        <Stat title="Halfway progress" value={`${rnd(100 * easeAt(ease, 0.5), 1)}%`} />
      </div>
      <Note>
        {['Elastic', 'Bounce', 'Spring', 'Hold'].includes(ease.e)
          ? 'Editing handles converts this preset to a cubic curve. '
          : ''}
        Each dot is one twelfth of the duration. Tight spacing means slower movement.
      </Note>
    </>
  );
}
const ends = ['Hold', 'Cycle', 'Ping-pong', 'Continue'];
function Extensions({ layer: l, k }: Subject & { k: string }) {
  const track = l.props[k],
    ks = track?.keys || [],
    frame = useEditor((st) => st.ui.frame);
  const before = ks.findLast((t) => t.f < frame),
    after = ks.find((t) => t.f > frame);
  function jump(f: number) {
    pause();
    resetSelection('key');
    go(f);
  }
  function set(which: 'before' | 'after', choice: string) {
    editLayer((o) => {
      prop(o, k)[which] = choice;
    });
  }
  const valid = ks.length > 1 && !track?.bake;
  return (
    <>
      <Stat title={trackLabel(l, k, true)} value={ks.length + ' keys'} />
      <Row>
        <Action label="Previous" icon="ChevronLeft" disabled={!before} onClick={() => jump(before!.f)} />
        <Action label="Next" icon="ChevronRight" disabled={!after} onClick={() => jump(after!.f)} />
      </Row>
      <Pick
        label="Before first"
        value={track?.before || 'Hold'}
        list={ends}
        disabled={!valid}
        onChange={(v) => set('before', v)}
      />
      <Pick
        label="After last"
        value={track?.after || 'Hold'}
        list={ends}
        disabled={!valid}
        onChange={(v) => set('after', v)}
      />
      <Row>
        <Action
          label="Loop both"
          disabled={!valid}
          onClick={() => editLayer((o) => Object.assign(prop(o, k), { before: 'Cycle', after: 'Cycle' }))}
        />
        <Action
          label="Hold both"
          disabled={!valid}
          onClick={() => editLayer((o) => Object.assign(prop(o, k), { before: 'Hold', after: 'Hold' }))}
        />
      </Row>
      <Note>
        {!valid
          ? 'Choose an unbaked channel with at least two keys.'
          : 'Applies to this channel only. Continue extends the slope of the nearest pair of keys.'}
      </Note>
    </>
  );
}
export function CurveTools({ layer: l, ease }: Subject & { ease: Easing }) {
  const current = useEditor((st) => st.ui.prop),
    selection = useEditor((st) => st.ui.keys.length),
    keys = targets(l),
    k = keys.includes(current) ? current : keys[0];
  if (!k) return null;
  const animated = !!l.props[k]?.keys.length;
  return (
    <>
      <Target layer={l} k={k} />
      <Row>
        {['Linear', 'Ease In', 'Ease Out', 'Hold'].map((name) => (
          <Action key={name} label={name} active={ease.e === name} onClick={() => run('ease', name)} />
        ))}
      </Row>
      <More
        label="Bézier handles"
        icon="Spline"
        detail={selection ? `${selection} selected` : animated ? 'Current key' : 'New keys'}
      >
        <Handles layer={l} ease={ease} />
      </More>
      <More label="Outside keyframes" icon="Repeat2">
        <Extensions layer={l} k={k} />
      </More>
    </>
  );
}
