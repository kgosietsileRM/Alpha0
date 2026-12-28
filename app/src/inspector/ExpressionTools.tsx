import { useLayoutEffect, useMemo, useState } from 'react';
import { say, useOverlays } from '@/app/overlays';
import { monitorEdit } from '@/engine/compositor';
import { baseValue, val } from '@/model/interpolate';
import { rnd } from '@/model/math';
import { prop, trackLabel } from '@/model/tracks';
import { sampleFrames, samples, testExpression } from '@/model/probe';
import { driven } from '@/nodes/runtime';
import { editor, patchUI, resetSelection, selectScene, useEditor } from '@/state/editor';
import { editLayer } from '@/state/history';
import { Target, targets } from './AnimationTools';
import { Action, More, Note, Pick, Row, Scalar, Stat, Switch, type Subject } from './Kit';
import s from './InspectorTools.module.css';
import { TextArea } from '@/components/FormControls';

type Channel = Subject & { k: string };
const starters: Record<string, string> = {
  Pulse: 'value + sin(time * 2 * pi) * 15',
  Drift: 'value + time * 30',
  'Back & forth': 'pingpong()',
  Wiggle: 'wiggle(2, 12)',
  Spring: 'spring(40, 2, 4)',
  'Smooth rise': 'value * smoothstep(0, 1, time)',
  Step: 'quantize(value, 10)',
  Echo: 'mix(value, delay(6), 0.4)',
  'To music': 'value + audio() * 45',
  'First control': 'value + control(1)',
};
function Draft({ layer: l, k }: Channel) {
  const sc = useEditor(selectScene),
    f = useEditor((st) => st.ui.frame),
    copied = useEditor((st) => st.ui.copiedExpression);
  const [draft, change] = useState<string | null>(null),
    current = l.props[k]?.expr || '',
    text = draft ?? current;
  const expr = text.trim();
  const { value, error } = testExpression(l, k, expr, f, sc);
  const ready = !!expr && !error;
  const running = useEditor((s) => s.playing),
    dialog = useOverlays((s) => !!s.dialog);
  const live =
    running && !dialog && draft !== null && ready && expr !== current && !l.props[k]?.off && !l.lock
      ? expr
      : '';
  // Unlike a field that accepts on blur, an inline formula is opt-in. Leave
  // history and the saved track untouched until Apply or Ctrl/Cmd+Enter.
  useLayoutEffect(() => {
    if (!live) return;
    const formula = { scene: sc.id, layer: l.id, key: k, text: live };
    useEditor.setState({ formula });
    monitorEdit();
    return () => {
      if (editor().formula === formula) {
        useEditor.setState({ formula: undefined });
        monitorEdit();
      }
    };
  }, [live, sc.id, l.id, k]);
  function apply() {
    if (!ready) return;
    editLayer((o) => {
      const t = prop(o, k);
      t.expr = expr;
      t.off = false;
    });
    change(null);
  }
  return (
    <>
      <TextArea
        ariaLabel="Inline expression"
        className={s.editor}
        value={text}
        spellCheck={false}
        rows={3}
        maxLength={640}
        autoComplete="off"
        placeholder="value + time * 30"
        onChange={change}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            e.preventDefault();
            change(null);
            e.currentTarget.blur();
          } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.stopPropagation();
            e.preventDefault();
            apply();
          }
        }}
      />
      {error ? (
        <Note warn>{error}</Note>
      ) : (
        <Stat title={(live ? 'Live draft · F ' : 'Draft · F ') + f} value={rnd(value, 4)} />
      )}
      <Row>
        <Action
          label="Apply formula"
          icon="Check"
          active={ready && expr !== current}
          disabled={!ready}
          onClick={apply}
        />
        <Action label="Revert" disabled={text === current} onClick={() => change(null)} />
      </Row>
      <Row>
        <Action
          label="Copy"
          disabled={!ready}
          onClick={() => {
            patchUI({ copiedExpression: expr });
            say('Formula copied');
          }}
        />
        <Action label="Paste" disabled={!copied} onClick={() => change(copied || '')} />
        <Action
          label="Remove"
          disabled={!current}
          onClick={() => {
            editLayer((o) => {
              delete prop(o, k).expr;
            });
            change(null);
          }}
        />
      </Row>
      <Pick
        label="Starter"
        value=""
        list={['Choose a formula…', ...Object.keys(starters)].map((title, i) => [i ? title : '', title])}
        onChange={(v) => {
          if (starters[v]) change(starters[v]);
        }}
      />
      <Note>
        Try value, time, frame, fps, index and pi. Play to preview a valid draft on an enabled channel.
        Ctrl/Cmd+Enter applies. Esc or a channel change discards it.
      </Note>
    </>
  );
}
function LinkControls({ layer: l, k }: Channel) {
  const sc = useEditor(selectScene),
    link = l.props[k]?.link;
  if (!link) return null;
  const source = sc.layers.find((t) => t.id === link.id);
  function set(key: 'mul' | 'delay' | 'offset', n: number) {
    editLayer((o) => {
      const a = o.props[k]?.link;
      if (a) a[key] = n;
    });
  }
  return (
    <More label="Link controls" icon="Link">
      <Note warn={!source}>
        {source ? source.name + ' · ' + trackLabel(source, link.k, true) : 'Source is missing'}
      </Note>
      <Scalar label="Multiplier" value={link.mul ?? 1} step={0.1} onChange={(v) => set('mul', v)} />
      <Scalar label="Offset" value={link.offset || 0} onChange={(v) => set('offset', v)} />
      <Scalar label="Delay" value={link.delay || 0} unit="f" onChange={(v) => set('delay', v)} />
      <Row>
        <Action
          label="Disconnect link"
          icon="Unlink"
          onClick={() =>
            editLayer((o) => {
              delete prop(o, k).link;
            })
          }
        />
      </Row>
    </More>
  );
}
function Bake({ layer: l, k }: Channel) {
  const sc = useEditor(selectScene),
    [stride, set] = useState(1),
    [where, scope] = useState('Work area');
  const start = Math.max(0, l.in, where === 'Work area' ? sc.work[0] : 0),
    end = Math.min(sc.n, l.out, where === 'Work area' ? sc.work[1] : sc.n);
  const frames = useMemo(() => sampleFrames(start, end, stride), [start, end, stride]),
    n = frames.length;
  function bake() {
    const { keys, error } = samples(l, k, frames, sc);
    if (error) return say(error, 'CircleAlert');
    editLayer((o) => {
      const t = prop(o, k);
      t.keys = [...t.keys.filter((key) => key.f < start), ...keys, ...t.keys.filter((key) => key.f >= end)];
      t.off = true;
      o.open = true;
      o.show = [...new Set([...(o.show || []), k])];
      resetSelection('key');
    });
  }
  return (
    <>
      <Pick label="Sample" list={['Work area', 'Layer span']} value={where} onChange={scope} />
      <Scalar label="Every" min={1} max={600} integer value={stride} unit="f" onChange={set} />
      <Note warn={n === 0 || n > 600}>
        {n > 600
          ? 'Increase the interval to stay within 600 samples.'
          : n === 0
            ? 'The range does not overlap this layer.'
            : `Replace keys on frames ${start}–${end - 1} and disable the formula and link for the entire channel. Undo restores the original.`}
      </Note>
      <Row>
        <Action
          label={`Bake ${n} ${n === 1 ? 'key' : 'keys'}`}
          disabled={!n || n > 600}
          icon="DiamondPlus"
          onClick={bake}
        />
      </Row>
    </>
  );
}
function Formula({ layer: l, k }: Channel) {
  const f = useEditor((st) => st.ui.frame),
    sc = useEditor(selectScene),
    t = l.props[k],
    active = !!(t?.expr || t?.link);
  const node = driven(l, k, f, sc),
    react = l.reel?.react,
    wired = !!node || !!(react && !react.off && react.key === k);
  const base = baseValue(l, k, f, sc, 5),
    result = val(l, k, f, sc);
  if (t?.bake) return <Note>Restore the original node animation before editing this channel.</Note>;
  return (
    <>
      <div className={s.readout}>
        <Stat title={`Base → output · F ${f}`} value={`${rnd(base, 3)} → ${rnd(result, 3)}`} />
        {active && (
          <Switch
            label="Enable formula and link"
            checked={!t.off}
            onChange={(v) =>
              editLayer((o) => {
                prop(o, k).off = !v;
              })
            }
          />
        )}
      </div>
      {wired && <Note warn>An active graph or audio driver takes precedence over this channel.</Note>}
      <More label="Inline editor" icon="Braces" detail={t?.expr ? 'Formula' : 'Live test'}>
        <Draft key={t?.expr} layer={l} k={k} />
      </More>
      <LinkControls layer={l} k={k} />
      {active && !wired && !t.off && !k.startsWith('j2_') && !t.control && (
        <More label="Bake to keys" icon="DiamondPlus">
          <Bake layer={l} k={k} />
        </More>
      )}
    </>
  );
}
export function ExpressionTools({ layer: l }: Subject) {
  const current = useEditor((st) => st.ui.prop),
    keys = targets(l),
    k = keys.includes(current) ? current : keys[0];
  const edited = keys.filter((k) => l.props[k]?.expr || l.props[k]?.link);
  if (!k) return null;
  return (
    <>
      <Target layer={l} k={k} />
      <Formula key={l.id + ':' + k} layer={l} k={k} />
      {!!edited.length && (
        <More label="Driven channels" icon="Activity" detail={String(edited.length)}>
          {edited.map((id) => (
            <Row key={id}>
              <Action
                label={trackLabel(l, id, true) + (l.props[id].off ? ' · Off' : '')}
                active={k === id}
                icon={l.props[id].expr ? 'Braces' : 'Link'}
                onClick={() => {
                  resetSelection('key');
                  patchUI({ prop: id });
                }}
              />
            </Row>
          ))}
        </More>
      )}
    </>
  );
}
