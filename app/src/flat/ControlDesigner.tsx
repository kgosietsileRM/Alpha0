import { useMemo, useState } from 'react';
import { Icon, cx } from '@/components/controls';
import { help } from '@/components/Fields';
import { Checkbox, Select, TextInput } from '@/components/FormControls';
import { types } from '@/model/constants';
import { uid, clamp, rnd } from '@/model/math';
import { val } from '@/model/interpolate';
import type { Scene, AssetControl, AssetCondition, AssetControlAction, Layer } from '@/model/types';
import {
  controlKinds,
  channelsFor,
  sourceLayers,
  variantLayers,
  filterLayers,
  bulkLayers,
  layerPath,
  conditionOps,
  MAX_CHOICES,
} from './assets';
import s from './Studio.module.css';

const opLabels: Record<string, string> = {
  eq: 'is',
  ne: 'is not',
  gt: 'is over',
  gte: 'is at least',
  lt: 'is under',
  lte: 'is at most',
};
const PICKER_CAP = 150;
/** Searchable layer picker with bulk actions, built for assets with hundreds
 * of layers: filter by name/type/group path, then select, clear, invert or
 * isolate every match at once. Rendering is capped; selection is not. */
function LayerPicker({
  source,
  layers,
  selected,
  onChange,
  label,
}: {
  source: Scene;
  layers: Layer[];
  selected: string[];
  onChange: (ids: string[]) => void;
  label: string;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const matches = useMemo(() => filterLayers(source, layers, query), [source, layers, query]);
  const pages = Math.max(1, Math.ceil(matches.length / PICKER_CAP));
  const current = Math.min(page, pages - 1);
  const shown = matches.slice(current * PICKER_CAP, (current + 1) * PICKER_CAP);
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const bulk = (action: 'select' | 'clear' | 'invert' | 'only') =>
    onChange(bulkLayers(selected, matches, action));
  return (
    <div className={s.picker}>
      <div className={s.pickerBar}>
        <input
          aria-label={`Search ${label}`}
          placeholder={`Search ${label}…`}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
        <span>
          {matches.length} of {layers.length}
        </span>
      </div>
      <div className={s.bulkbar} role="group" aria-label={`${label} bulk actions`}>
        <button type="button" onClick={() => bulk('select')}>
          Select matching
        </button>
        <button type="button" onClick={() => bulk('clear')}>
          Clear matching
        </button>
        <button type="button" onClick={() => bulk('invert')}>
          Invert matching
        </button>
        <button type="button" onClick={() => bulk('only')}>
          Only matching
        </button>
      </div>
      <div className={cx(s.parts, 'scroll')}>
        {shown.map((l) => (
          <label key={l.id}>
            <Checkbox
              ariaLabel={l.name}
              checked={selectedIds.has(l.id)}
              onChange={(checked) =>
                onChange(checked ? [...selected, l.id] : selected.filter((i) => i !== l.id))
              }
            />
            <i style={{ background: l.color }} />
            <Icon name={l.icon || types[l.type][1]} size={14} />
            <span>
              {l.name}
              {layerPath(source, l) && <small> · {layerPath(source, l)}</small>}
            </span>
          </label>
        ))}
        {!matches.length && help('No layers match.')}
      </div>
      {pages > 1 && (
        <div className={s.bulkbar} role="group" aria-label={`${label} pages`}>
          <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>
            Previous
          </button>
          <span aria-live="polite">
            Page {current + 1} of {pages} · {matches.length} matches
          </span>
          <button type="button" disabled={current === pages - 1} onClick={() => setPage(current + 1)}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}
function ConditionFields({
  source,
  others,
  value,
  onChange,
  label,
}: {
  source: Scene;
  others: AssetControl[];
  value: AssetCondition | undefined;
  onChange: (v: AssetCondition | undefined) => void;
  label: string;
}) {
  const enabled = !!value;
  const current = others.find((o) => o.key === value?.property) || others[0];
  const patch = (p: Partial<AssetCondition>) =>
    onChange({ property: current.key, op: 'eq', value: 1, ...value, ...p });
  return (
    <div className={s.cond}>
      <label className={s.check}>
        <Checkbox
          ariaLabel={label}
          checked={enabled}
          disabled={!others.length}
          onChange={(checked) => (checked ? patch({}) : onChange(undefined))}
        />
        {label}
      </label>
      {enabled && current && (
        <div className={s.condRow}>
          <Select
            ariaLabel="Condition property"
            value={current.key}
            options={others.map((o) => ({
              value: o.key,
              label:
                (o.name || 'Property') +
                (o.kind === 'Slider' ? '' : o.kind === 'Switch' ? ' (on/off)' : ' (state)'),
            }))}
            onChange={(v) => patch({ property: v })}
          />
          <Select
            ariaLabel="Condition operator"
            value={value!.op}
            options={conditionOps.map((op) => ({ value: op, label: opLabels[op] }))}
            onChange={(v) => patch({ op: v as AssetCondition['op'] })}
          />
          <TextInput
            ariaLabel="Condition value"
            type="number"
            step="any"
            value={String(value!.value)}
            onChange={(v) => patch({ value: clamp(+v || 0, -1e7, 1e7) })}
          />
        </div>
      )}
      {!others.length && help('Add another property first — conditions compare against it.')}
      {void source}
    </div>
  );
}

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
  others = [],
}: {
  source: Scene;
  previous?: AssetControl;
  count: number;
  others?: AssetControl[];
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
        <TextInput
          ariaLabel="Property name"
          placeholder={
            variant ? 'Expression, outfit, view…' : binary ? 'Glasses, highlights…' : 'Head tilt, eye size…'
          }
          required
          autoFocus
          maxLength={48}
          value={d.name}
          onChange={(v) => update({ name: v })}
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
                set({
                  ...create(source, kind, d.key),
                  name: d.name,
                  animate: d.animate,
                  graphOnly: d.graphOnly,
                });
              }
            }}
          >
            <Icon name={icons[i]} size={15} />
            {kind}
          </button>
        ))}
      </div>
      {source.layers.some((layer) => layer.nodeGraph) && (
        <label className={s.check}>
          <Checkbox
            ariaLabel="Graph socket only"
            checked={!!d.graphOnly}
            onChange={(graphOnly) => update({ graphOnly })}
          />
          Graph socket only (do not change layers directly)
        </label>
      )}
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
              <TextInput
                ariaLabel="State name"
                key={index}
                required
                maxLength={46}
                value={state.label}
                onChange={(v) => change({ label: v })}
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
          {!d.graphOnly && (
            <>
              <div className={s.cap}>
                {binary ? 'Visible when switched on' : 'Visible in this state'} · {state.ids.length} selected
              </div>
              {parts.length ? (
                <LayerPicker
                  source={source}
                  layers={parts}
                  selected={state.ids}
                  onChange={(ids) => change({ ids })}
                  label="layers"
                />
              ) : (
                help('Add artwork to the source first.')
              )}
              {help(
                variant
                  ? 'Search and bulk-select instead of ticking hundreds of layers one by one. Unassigned layers stay unchanged. A layer can appear in several states.'
                  : 'Other layers keep their own visibility.'
              )}
            </>
          )}
          <label className={s.field}>
            Default value
            <Select
              ariaLabel="Default value"
              value={String(d.initial)}
              options={d.states.map(({ label }, i) => ({ value: String(i), label }))}
              onChange={(v) => update({ initial: +v })}
            />
          </label>
        </>
      ) : (
        <>
          {!d.graphOnly && (
            <div className={s.formPair}>
              <label className={s.field}>
                Child layer
                <Select
                  ariaLabel="Child layer"
                  value={d.target?.id || ''}
                  placeholder={target ? undefined : 'Choose a layer'}
                  options={targets.map((t) => ({ value: t.id, label: t.name }))}
                  onChange={(v) =>
                    update(
                      fillSlider(
                        source,
                        targets.find((t) => t.id === v)!,
                        'rot'
                      )
                    )
                  }
                />
              </label>
              <label className={s.field}>
                Drives
                <Select
                  ariaLabel="Driven property"
                  disabled={!target}
                  value={d.target?.channel || ''}
                  placeholder={stale ? 'Choose a property' : undefined}
                  options={target ? channelsFor(target).map(([k, name]) => ({ value: k, label: name })) : []}
                  onChange={(v) => update(fillSlider(source, target!, v))}
                />
              </label>
            </div>
          )}
          <div className={s.formPair}>
            {(['min', 'max', 'initial'] as const).map((key, i) => (
              <label key={key + (d.target?.id || '') + (d.target?.channel || '')} className={s.field}>
                {['Minimum', 'Maximum', 'Default'][i]}
                <TextInput
                  required
                  ariaLabel={['Minimum', 'Maximum', 'Default'][i]}
                  type="number"
                  step="any"
                  min={-1e7}
                  max={1e7}
                  defaultValue={String(d[key])}
                  onChange={(v) => update({ [key]: clamp(+v, -1e7, 1e7) })}
                />
              </label>
            ))}
          </div>
          {help(
            'The slider replaces the chosen channel on this instance only. Source keys and drawing data stay editable.'
          )}
        </>
      )}
      <ConditionFields
        source={source}
        others={others}
        value={d.when}
        onChange={(when) => update({ when })}
        label="Only active when another property…"
      />
      {d.when &&
        help(
          'While the condition is false this property is ignored — its layers and channel keep their own values, and its control is disabled on instances.'
        )}
      <div className={s.rules}>
        <div className={s.cap}>When another property… then</div>
        {(d.actions ?? []).map((action, i) => (
          <div className={s.rule} key={i}>
            <div className={s.condRow}>
              <Select
                ariaLabel="Rule property"
                value={action.property}
                options={others.map((o) => ({ value: o.key, label: o.name || 'Property' }))}
                onChange={(v) =>
                  update({
                    actions: d.actions!.map((a, j) => (j === i ? { ...a, property: v } : a)),
                  })
                }
              />
              <Select
                ariaLabel="Rule operator"
                value={action.op}
                options={conditionOps.map((op) => ({ value: op, label: opLabels[op] }))}
                onChange={(v) =>
                  update({
                    actions: d.actions!.map((a, j) =>
                      j === i ? { ...a, op: v as AssetCondition['op'] } : a
                    ),
                  })
                }
              />
              <TextInput
                ariaLabel="Rule value"
                type="number"
                step="any"
                value={String(action.value)}
                onChange={(v) =>
                  update({
                    actions: d.actions!.map((a, j) =>
                      j === i ? { ...a, value: clamp(+v || 0, -1e7, 1e7) } : a
                    ),
                  })
                }
              />
              <button
                className="btn"
                type="button"
                aria-label="Remove rule"
                onClick={() => update({ actions: d.actions!.filter((_, j) => j !== i) })}
              >
                <Icon name="Trash2" size={14} />
              </button>
            </div>
            <div className={s.ruleKinds} role="group" aria-label="Rule effect">
              {(
                [
                  ['show', 'Show layers'],
                  ['hide', 'Hide layers'],
                  ['target', 'Set channel'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={mode === 'target' ? !!action.target : !!action[mode]}
                  onClick={() =>
                    update({
                      actions: d.actions!.map((a, j) => {
                        if (j !== i) return a;
                        const next: AssetControlAction = {
                          ...a,
                          show: undefined,
                          hide: undefined,
                          target: undefined,
                        };
                        if (mode === 'target') {
                          const layer = sourceLayers(source)[0];
                          next.target = layer
                            ? {
                                id: layer.id,
                                channel: channelsFor(layer)[0]?.[0] || 'opacity',
                                value: a.target?.value ?? 0,
                              }
                            : undefined;
                        } else next[mode] = a[mode] ?? [];
                        return next;
                      }),
                    })
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            {action.show && (
              <LayerPicker
                source={source}
                layers={targets}
                selected={action.show}
                onChange={(ids) =>
                  update({ actions: d.actions!.map((a, j) => (j === i ? { ...a, show: ids } : a)) })
                }
                label="layers to show"
              />
            )}
            {action.hide && (
              <LayerPicker
                source={source}
                layers={targets}
                selected={action.hide}
                onChange={(ids) =>
                  update({ actions: d.actions!.map((a, j) => (j === i ? { ...a, hide: ids } : a)) })
                }
                label="layers to hide"
              />
            )}
            {action.target && (
              <div className={s.formPair}>
                <label className={s.field}>
                  Layer
                  <Select
                    ariaLabel="Rule layer"
                    value={action.target.id}
                    options={targets.map((t) => ({ value: t.id, label: t.name }))}
                    onChange={(v) => {
                      const layer = targets.find((t) => t.id === v);
                      if (!layer) return;
                      update({
                        actions: d.actions!.map((a, j) =>
                          j === i
                            ? {
                                ...a,
                                target: {
                                  id: layer.id,
                                  channel: channelsFor(layer)[0]?.[0] || 'opacity',
                                  value: a.target!.value,
                                },
                              }
                            : a
                        ),
                      });
                    }}
                  />
                </label>
                <label className={s.field}>
                  Channel
                  <Select
                    ariaLabel="Rule channel"
                    value={action.target.channel}
                    options={(() => {
                      const owner = targets.find((t) => t.id === action.target!.id);
                      return owner ? channelsFor(owner).map(([k, name]) => ({ value: k, label: name })) : [];
                    })()}
                    onChange={(v) =>
                      update({
                        actions: d.actions!.map((a, j) =>
                          j === i ? { ...a, target: { ...a.target!, channel: v } } : a
                        ),
                      })
                    }
                  />
                </label>
                <label className={s.field}>
                  Set to
                  <TextInput
                    ariaLabel="Rule channel value"
                    type="number"
                    step="any"
                    value={String(action.target.value)}
                    onChange={(v) =>
                      update({
                        actions: d.actions!.map((a, j) =>
                          j === i ? { ...a, target: { ...a.target!, value: clamp(+v || 0, -1e7, 1e7) } } : a
                        ),
                      })
                    }
                  />
                </label>
              </div>
            )}
          </div>
        ))}
        <button
          className="btn"
          type="button"
          disabled={!others.length}
          onClick={() =>
            update({
              actions: [
                ...(d.actions ?? []),
                { property: others[0].key, op: 'eq', value: 1, show: [] } as AssetControlAction,
              ],
            })
          }
        >
          <Icon name="Plus" size={14} /> Add conditional rule
        </button>
        {!others.length && help('Rules compare against another property — add one first.')}
        {help(
          'Rules run after the plain properties, in order, so a “when … show/hide/set” rule wins over a state’s layers.'
        )}
      </div>
      <label className={s.check}>
        <Checkbox ariaLabel="Allow animation" checked={d.animate} onChange={(v) => update({ animate: v })} />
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
