import { useState } from 'react';
import { Icon, cx } from '@/components/controls';
import { help } from '@/components/Fields';
import { types } from '@/model/constants';
import { uid, clamp, rnd } from '@/model/math';
import { val } from '@/model/interpolate';
import type { Scene, AssetControl, Layer } from '@/model/types';
import { controlKinds, channelsFor, sourceLayers, variantLayers, MAX_CHOICES } from './assets';
import s from './Studio.module.css';

function fillSlider(source: Scene, l: Layer, channel: string) {
  const initial = rnd(val(l, channel, 0, source), 3),
    s = source;
  const [a, b] =
    channel === 'opacity' || channel === 'morph' || channel === 'j2_skin'
      ? [0, 100]
      : channel === 'x'
        ? [0, s.w]
        : channel === 'y'
          ? [0, s.h]
          : ['sx', 'sy'].includes(channel)
            ? [0, 200]
            : channel === 'hue'
              ? [0, 360]
              : channel === 'rot' || channel.endsWith('_turn')
                ? [-180, 180]
                : ['width', 'height', 'round', 'size', 'stroke'].includes(channel)
                  ? [0, Math.max(100, initial * 2)]
                  : [-100, 100];
  return { target: { id: l.id, channel }, min: Math.min(a, initial), max: Math.max(b, initial), initial };
}
function create(source: Scene, kind: AssetControl['kind'], key = 'a2_' + uid()): AssetControl {
  const layers = variantLayers(source),
    first = layers[0] || sourceLayers(source)[0];
  const init = { key, kind, name: '', animate: true, min: 0, max: 1 };
  if (kind === 'Slider') return { ...init, ...fillSlider(source, first, 'rot'), states: [] };
  if (kind === 'Switch')
    return {
      ...init,
      states: [
        { label: 'Off', ids: [] },
        { label: 'On', ids: first ? [first.id] : [] },
      ],
      initial: first?.hidden ? 0 : 1,
    };
  const states = [0, 1].map((i) => ({
    label: layers[i]?.name || 'State ' + (i + 1),
    ids: layers[i] ? [layers[i].id] : [],
  }));
  return { ...init, states, initial: 0 };
}
const icons = ['Power', 'SquareStack', 'SlidersHorizontal'];
export function ControlDesigner({
  source,
  previous,
  count,
}: {
  source: Scene;
  previous?: AssetControl;
  count: number;
}) {
  const [d, set] = useState<AssetControl>(() => previous || create(source, 'Variants'));
  const [page, select] = useState(0);
  const [slots, arrange] = useState(() => previous?.states.map((_, i) => i) || []);
  const update = (patch: Partial<AssetControl>) => set((o) => ({ ...o, ...patch }));
  const variant = d.kind === 'Variants',
    binary = d.kind === 'Switch',
    index = binary ? 1 : page;
  const state = d.states[index];
  const change = (patch: Partial<AssetControl['states'][number]>) =>
    update({ states: d.states.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
  const targets = sourceLayers(source),
    parts = variantLayers(source),
    target = targets.find((l) => l.id === d.target?.id);
  const stale = target && !channelsFor(target).some(([k]) => k === d.target?.channel);
  const option = (l: Layer) => (
    <option key={l.id} value={l.id}>
      {l.name}
    </option>
  );
  function remove() {
    const states = d.states.filter((_, i) => i !== index);
    arrange(slots.filter((_, i) => i !== index));
    select(Math.min(index, states.length - 1));
    update({ states, initial: d.initial > index ? d.initial - 1 : Math.min(d.initial, states.length - 1) });
  }
  return (
    <div data-designer="" className={s.designer}>
      {previous && variant && <input type="hidden" name="slots" value={JSON.stringify(slots)} />}
      <input type="hidden" name="definition" value={JSON.stringify(d)} />
      <div className={s.detail}>
        <Icon name="Link" size={14} />
        <span>{source.name}</span>
        <b>
          {count} linked {count === 1 ? 'instance' : 'instances'}
        </b>
      </div>
      <label className={s.field}>
        Property name
        <input
          aria-label="Property name"
          placeholder={
            variant ? 'Expression, outfit, view…' : binary ? 'Glasses, highlights…' : 'Head tilt, eye size…'
          }
          required
          data-focus
          maxLength={48}
          value={d.name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <div className={s.kinds}>
        {controlKinds.map((kind, i) => (
          <button
            key={kind}
            type="button"
            aria-pressed={kind === d.kind}
            disabled={!!previous && previous.kind !== kind}
            onClick={() => {
              if (d.kind !== kind) {
                select(0);
                set({ ...create(source, kind, d.key), name: d.name, animate: d.animate });
              }
            }}
          >
            <Icon name={icons[i]} size={15} />
            {kind}
          </button>
        ))}
      </div>
      {variant && (
        <>
          <div className={s.choicebar}>
            {d.states.map((v, i) => (
              <button
                key={i}
                type="button"
                data-choice={i}
                aria-pressed={index === i}
                onClick={() => select(i)}
              >
                {v.label || `State ${i + 1}`}
              </button>
            ))}
            <button
              type="button"
              aria-label="Add state"
              disabled={d.states.length >= MAX_CHOICES}
              onClick={() => {
                select(d.states.length);
                arrange([...slots, -1]);
                update({ states: [...d.states, { label: `State ${d.states.length + 1}`, ids: [] }] });
              }}
            >
              <Icon name="Plus" size={13} />
              Add state
            </button>
          </div>
          <div className={s.stateName}>
            <label className={s.field}>
              State name
              <input
                aria-label="State name"
                key={index}
                required
                maxLength={46}
                value={state.label}
                onChange={(e) => change({ label: e.target.value })}
              />
            </label>
            <button
              className="btn"
              type="button"
              disabled={d.states.length < 3}
              aria-label="Remove state"
              onClick={remove}
            >
              <Icon name="Trash2" size={15} />
            </button>
          </div>
        </>
      )}
      {variant || binary ? (
        <>
          <div className={s.cap}>
            {binary ? 'Visible when switched on' : 'Visible in this state'} · {state.ids.length} selected
          </div>
          <div className={cx(s.parts, 'scroll')}>
            {parts.map((l) => (
              <label key={l.id}>
                <input
                  type="checkbox"
                  value={l.id}
                  checked={state.ids.includes(l.id)}
                  onChange={(e) =>
                    change({
                      ids: e.target.checked ? [...state.ids, l.id] : state.ids.filter((i) => i !== l.id),
                    })
                  }
                />
                <i style={{ background: l.color }} />
                <Icon name={l.icon || types[l.type][1]} size={14} />
                <span>{l.name}</span>
              </label>
            ))}
            {!parts.length && help('Add artwork to the source first.')}
          </div>
          {help(
            variant
              ? 'Choose layers for each state. Unassigned layers stay unchanged. A layer can appear in several states.'
              : 'Other layers keep their own visibility.'
          )}
          <label className={s.field}>
            Default value
            <select
              aria-label="Default value"
              value={d.initial}
              onChange={(e) => update({ initial: +e.target.value })}
            >
              {d.states.map(({ label }, i) => (
                <option key={i} value={i}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : (
        <>
          <div className={s.formPair}>
            <label className={s.field}>
              Child layer
              <select
                aria-label="Child layer"
                value={d.target?.id || ''}
                onChange={(e) =>
                  update(
                    fillSlider(
                      source,
                      targets.find((t) => t.id === e.target.value)!,
                      'rot'
                    )
                  )
                }
              >
                {!target && (
                  <option disabled value={d.target?.id}>
                    Choose a layer
                  </option>
                )}
                {targets.map(option)}
              </select>
            </label>
            <label className={s.field}>
              Drives
              <select
                aria-label="Driven property"
                disabled={!target}
                value={d.target?.channel || ''}
                onChange={(e) => update(fillSlider(source, target!, e.target.value))}
              >
                {stale && (
                  <option disabled value={d.target?.channel}>
                    Choose a property
                  </option>
                )}
                {target &&
                  channelsFor(target).map(([k, name]) => (
                    <option key={k} value={k}>
                      {name}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <div className={s.formPair}>
            {(['min', 'max', 'initial'] as const).map((key, i) => (
              <label key={key + (d.target?.id || '') + (d.target?.channel || '')} className={s.field}>
                {['Minimum', 'Maximum', 'Default'][i]}
                <input
                  required
                  type="number"
                  step="any"
                  min={-1e7}
                  max={1e7}
                  defaultValue={d[key]}
                  onChange={(e) => update({ [key]: clamp(+e.target.value, -1e7, 1e7) })}
                />
              </label>
            ))}
          </div>
          {help(
            'The slider replaces the chosen channel on this instance only. Source keys and drawing data stay editable.'
          )}
        </>
      )}
      <label className={s.check}>
        <input type="checkbox" checked={d.animate} onChange={(e) => update({ animate: e.target.checked })} />
        Allow animation
      </label>
      {help(
        previous?.animate && !d.animate
          ? 'Turning animation off keeps each copy’s value at the current frame and removes its keys.'
          : d.animate
            ? d.kind === 'Slider'
              ? 'Sliders follow your keyframe easing.'
              : 'States hold until the next keyframe.'
            : 'Independent static value per instance. Auto-key will be ignored.'
      )}
    </div>
  );
}
