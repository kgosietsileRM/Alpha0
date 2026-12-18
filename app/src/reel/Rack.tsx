import { ProcessorOptions } from '@/fx/Families';
import { Launch } from '@/fx/Launch';
import { useState } from 'react';
import { mutate } from '@/state/history';
import { selectScene, useEditor } from '@/state/editor';
import { cur, L, scene, setValue } from '@/state/access';
import { say } from '@/app/overlays';
import { val } from '@/model/interpolate';
import type { Layer } from '@/model/types';
import { Icon, KeyButton, cx } from '@/components/controls';
import { automate, useAuto } from '@/desk/automation';
import { isClip, pair, laneId } from './timing';
import type { Unit, Domain, Strip } from './types';
import { newUnit, processors, fxKey, defaultsFor, type Kind } from './specs';
import { Action, Heading, Line, Param, Hint, List } from './Common';
import { desk, showEdit, stripEdit } from './desk';
import { branches, buildPath, routeOutput, drivenPort, inserts } from './routes';
import { mixPreset } from './mix';
import { VideoButtons } from './CutControls';
import s from './Desk.module.css';
import r from './Rack.module.css';

export interface Target {
  layer?: Layer;
  strip?: Strip;
  domain: Domain;
}
export function update(t: Target, change: (chain: Unit[], layer?: Layer) => void, rebuild = true) {
  if (t.strip) return stripEdit(t.strip.id, (strip) => change((strip.rack ??= [])));
  const l = L(t.layer?.id);
  if (!l || l.lock) return say('Unlock the clip to edit effects', 'Lock');
  const sc = scene();
  mutate(() => {
    change(((l.reel ??= {}).rack ??= []), l);
    if (rebuild && branches(sc, l, t.domain).some((b) => b.linked)) buildPath(sc, l, t.domain, true);
  });
}
const listFor = (t: Target) => (t.layer ? inserts(t.layer, t.domain) : (t.strip?.rack ?? []));
export function addProcessor(t: Target, kind: Kind | undefined, preset = '') {
  const config = kind ? [[kind, defaultsFor(kind)] as const] : mixPreset(preset);
  if (!config.length) return;
  if ((t.layer?.reel?.rack ?? t.strip?.rack ?? []).length + config.length > 32)
    return say('Up to 32 effects per rack', 'Info');
  update(t, (rack, l) => {
    let current = '';
    for (const [type, params] of config) {
      const u = newUnit(type, l);
      current ||= u.id;
      for (const [k, v] of Object.entries(params))
        if (l) l.props[fxKey(u, k)].v = v;
        else u.settings![k] = v;
      rack.push(u);
    }
    desk({ unit: current });
  });
}
export function changeUnit(t: Target, u: Unit, action: 'toggle' | 'remove' | 'up' | 'down') {
  const list = listFor(t),
    ix = list.findIndex((v) => v.id === u.id);
  update(
    t,
    (rack, l) => {
      const at = rack.findIndex((v) => v.id === u.id);
      if (at < 0) return;
      if (action === 'toggle') rack[at].off = !rack[at].off;
      else if (action === 'remove') {
        rack.splice(at, 1);
        if (l) for (const k of Object.keys(processors[u.kind].params)) delete l.props[fxKey(u, k)];
      } else {
        const other = list[ix + (action === 'up' ? -1 : 1)];
        if (!other) return;
        const next = rack.findIndex((v) => v.id === other.id);
        if (next >= 0) [rack[at], rack[next]] = [rack[next], rack[at]];
      }
    },
    action !== 'toggle'
  );
}
export function Parameters({
  target: t,
  u,
  compact = false,
}: {
  target: Target;
  u: Unit;
  compact?: boolean;
}) {
  const sc = useEditor(selectScene),
    f = useEditor((st) => st.ui.frame),
    l = t.layer;
  const focus = useAuto((st) => st.property);
  const spec = processors[u.kind];
  function change(k: string, v: number) {
    const track = fxKey(u, k);
    if (l) {
      const clip = L(l.id);
      if (!clip || l.lock) return;
      mutate(() => setValue(clip, track, v));
    } else
      update(
        t,
        (chain) => {
          const node = chain.find((n) => n.id === u.id);
          if (node?.settings) node.settings[k] = v;
        },
        false
      );
  }
  return (
    <div className={cx(r.params, compact && r.mini)} data-insert={u.kind}>
      {Object.entries(spec.params).map(([k, [label, min, max, initial, unit, step]]) => {
        const key = fxKey(u, k),
          wired = l && drivenPort(sc, l, u.id, k);
        const x = l ? val(l, key, f, sc) : (u.settings?.[k] ?? initial);
        return (
          <div
            key={key}
            data-automating={(!compact && focus === key) || undefined}
            onFocus={() => {
              if (!compact) automate({ property: key });
            }}
            onPointerDown={() => {
              if (!compact) automate({ property: key });
            }}
            onDoubleClick={(e) => {
              if (!wired && e.target instanceof HTMLSpanElement) change(k, initial);
            }}
          >
            <Param
              label={label}
              value={x}
              precise={!compact}
              unit={unit}
              min={min}
              max={max}
              step={step}
              disabled={!!(l?.lock || wired)}
              onSet={(v) => change(k, v)}
            >
              {l &&
                (wired ? (
                  <span
                    className={r.wired}
                    title="Driven by a node · disconnect the parameter wire to edit here"
                  >
                    <Icon name="Link2" size={13} />
                  </span>
                ) : (
                  <KeyButton layer={l} channel={key} />
                ))}
            </Param>
          </div>
        );
      })}
    </div>
  );
}
export function Picker({ target: t }: { target: Target }) {
  const type = t.domain === 'image' ? 'picture' : 'audio';
  return (
    <List
      compact
      label={'Add ' + type + ' effect'}
      value=""
      disabled={t.layer?.lock}
      onSet={(v) => {
        if (v) addProcessor(t, v as Kind);
      }}
    >
      <option value="">+ Add {type} effect…</option>
      <ProcessorOptions domain={t.domain} />
    </List>
  );
}
function Row({
  target: t,
  u,
  index,
  total,
  active,
  select,
}: {
  target: Target;
  u: Unit;
  index: number;
  total: number;
  active?: boolean;
  select: () => void;
}) {
  const spec = processors[u.kind];
  return (
    <div className={cx(r.insert, active && r.current, u.off && r.off)} data-unit={u.id}>
      <Action
        icon="Power"
        small
        label={'Bypass ' + spec.title}
        on={!u.off}
        onClick={() => changeUnit(t, u, 'toggle')}
      />
      <button className={r.choose} type="button" onClick={select}>
        {spec.title}
      </button>
      {t.layer && <Launch small scope="clip" owner={t.layer.id} unit={u.id} kind={u.kind} />}
      {index > 0 && (
        <Action
          small
          label={'Move ' + spec.title + ' up'}
          icon="ChevronUp"
          onClick={() => changeUnit(t, u, 'up')}
        />
      )}
      {index < total - 1 && (
        <Action
          small
          label={'Move ' + spec.title + ' down'}
          icon="ChevronDown"
          onClick={() => changeUnit(t, u, 'down')}
        />
      )}
      <Action small label={'Remove ' + spec.title} icon="X" onClick={() => changeUnit(t, u, 'remove')} />
    </div>
  );
}
export function InlineRack({ layer, domain, strip }: { layer?: Layer; domain: Domain; strip?: Strip }) {
  const t = { layer, domain, strip },
    items = listFor(t);
  const [closed, fold] = useState<string[]>([]);
  return (
    <div className={s.inlineBox}>
      <Line>
        <Picker target={t} />
        {layer && (
          <Action
            label={'Edit ' + domain + ' rack'}
            icon="SlidersHorizontal"
            onClick={() => showEdit('Effects', { domain })}
          >
            Edit
          </Action>
        )}
      </Line>
      {items.map((u, index) => (
        <div key={u.id}>
          <Row
            target={t}
            u={u}
            index={index}
            total={items.length}
            select={() => fold((a) => (a.includes(u.id) ? a.filter((i) => i !== u.id) : [...a, u.id]))}
          />
          {!closed.includes(u.id) && !u.off && <Parameters target={t} u={u} compact />}
        </div>
      ))}
    </div>
  );
}
export function SoundTools({ layer }: { layer: Layer }) {
  const sc = useEditor(selectScene),
    mate = pair(layer, sc);
  if (!isClip(layer)) return null;
  const audio = layer.type === 'video' ? (mate ?? layer) : layer;
  return (
    <div className={s.inlineBox}>
      <VideoButtons l={layer} sc={sc} />
      <Line className={s.wrap}>
        <Action
          icon="Clapperboard"
          label="Edit this clip"
          onClick={() => showEdit('Cut', { lane: laneId(layer) })}
        >
          Edit clip
        </Action>
        <Action
          icon="SlidersHorizontal"
          label="Open mixer"
          onClick={() => showEdit('Mixer', { strip: laneId(audio) })}
        >
          Mixer
        </Action>
        <Action icon="Activity" label="Open audio sync" onClick={() => showEdit('Sync')}>
          Sync
        </Action>
      </Line>
      {layer.reel?.silent && mate ? (
        <Hint>Sound is on {mate.name}. Select the linked sound row to adjust its fader or effects.</Hint>
      ) : (
        !layer.reel?.silent && <InlineRack layer={layer} domain="audio" />
      )}
    </div>
  );
}
export function NodeRoutes({ l, domain, open }: { l: Layer; domain: Domain; open: () => void }) {
  const sc = useEditor(selectScene),
    paths = branches(sc, l, domain),
    any = !!inserts(l, domain).length,
    has = paths.some((b) => b.linked);
  const output = domain === 'audio' ? 'Audio Output' : 'Image Output';
  function send(linked: boolean) {
    const layer = cur();
    if (!layer || layer.lock) return;
    const owner = paths[0]?.owner;
    if (owner?.lock) return say('Unlock the graph before adding a branch', 'Lock');
    let ok = false;
    mutate(() => {
      ok = !!buildPath(scene(), layer, domain, linked);
    });
    say(
      ok ? `Branch ready · connect ${output} to use it` : 'Unlock the graph or free up node space',
      ok ? 'Workflow' : 'Info'
    );
  }
  return (
    <section className={s.box} data-branches={paths.length}>
      <Heading
        icon="Workflow"
        tail={
          !!paths.length && (
            <Action small icon="Workflow" label="Open effect graph" onClick={open}>
              Nodes
            </Action>
          )
        }
      >
        Node Graph
      </Heading>
      <Line className={s.wrap}>
        <Action
          label={has ? 'Update linked chain' : 'Link to nodes'}
          icon="Link2"
          disabled={!any || l.lock}
          onClick={() => send(true)}
        >
          {has ? 'Update link' : 'Link to nodes'}
        </Action>
        <Action
          label="Copy as separate branch"
          icon="GitBranch"
          disabled={!any || l.lock}
          onClick={() => send(false)}
        >
          Copy branch
        </Action>
      </Line>
      {!paths.length ? (
        <Hint>
          Link settings or experiment on a copy. A branch needs an explicit {output} before it affects
          playback or export.
        </Hint>
      ) : (
        paths.map((b, index) => (
          <div className={r.path} key={b.id} data-live={b.live}>
            <div>
              <Icon name={b.linked ? 'Link2' : 'GitBranch'} size={13} />
              <b>{b.linked ? 'Linked' : 'Copy ' + (index + 1)}</b>
              <span>{b.live ? 'Live' : 'Unrouted'}</span>
            </div>
            <Action
              small
              label={b.live ? 'Disconnect ' + output : 'Connect ' + output}
              icon={b.live ? 'Unplug' : 'ArrowRightToLine'}
              disabled={!b.out || b.owner.lock || l.lock}
              onClick={() => {
                const layer = L(l.id);
                if (!layer) return;
                mutate(() => routeOutput(scene(), layer, domain, b.id, !b.live));
              }}
            >
              {b.live ? 'Disconnect' : 'Connect'} {output}
            </Action>
          </div>
        ))
      )}
      {has && <Hint>Linked settings follow this clip. Wired inputs stay under graph control.</Hint>}
    </section>
  );
}
