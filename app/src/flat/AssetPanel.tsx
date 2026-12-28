import { InstanceMotion } from '@/puppet/InstancesView';
import { useEditor, patchUI } from '@/state/editor';
import { editLayer } from '@/state/history';
import { setValue } from '@/state/access';
import { val } from '@/model/interpolate';
import type { Layer, AssetControl, Scene } from '@/model/types';
import { Btn, Icon, KeyButton, LinkButton, cmd, tip } from '@/components/controls';
import { Checkbox, Select } from '@/components/FormControls';
import { Section, Slider, NumberField } from '@/components/PropertyFields';
import { controlValue, linked, channelsFor, assetValuesFor, conditionMet } from './assets';
import s from './Studio.module.css';

function Value({ layer: l, def: d, source }: { layer: Layer; def: AssetControl; source: Scene }) {
  const value = useEditor((st) =>
    controlValue(d, val(l, d.key, st.ui.frame, st.project.scenes[st.ui.scene]))
  );
  const change = (v: number) =>
    editLayer((o) => {
      setValue(o, d.key, v);
      if (d.animate) patchUI({ prop: d.key });
    });
  const stale = d.graphOnly
    ? false
    : d.target
      ? !source.layers.some(
          (layer) => layer.id === d.target?.id && channelsFor(layer).some(([k]) => k === d.target?.channel)
        )
      : d.states.some((t) => t.ids.some((id) => !source.layers.some((layer) => layer.id === id)));
  // A property with a `when` condition is inert (and locked) while the
  // controlling property's value does not satisfy it.
  const active = useEditor((st) => {
    if (!d.when) return true;
    const sc = st.project.scenes[l.child || ''];
    if (!sc?.character) return false;
    const values = assetValuesFor(sc, (t) =>
      l.props[t.key] ? val(l, t.key, st.ui.frame, st.project.scenes[st.ui.scene]) : t.initial
    );
    return conditionMet(d.when, values);
  });
  const waitingFor = d.when ? source.character?.controls.find((t) => t.key === d.when!.property) : undefined;
  return (
    <div className={s.control} data-control={d.key}>
      <div className={s.controlTitle}>
        <Icon
          name={d.kind === 'Switch' ? 'Power' : d.kind === 'Slider' ? 'SlidersHorizontal' : 'SquareStack'}
          size={14}
        />
        <b {...tip(d.name)}>{d.name}</b>
        <Btn act="asset-control" value={d.key} size={13} icon="Pencil" label={'Edit ' + d.name} />
        <Btn act="asset-control-remove" value={d.key} size={13} icon="Trash2" label={'Remove ' + d.name} />
      </div>
      <div className={s.attach}>
        {d.kind === 'Switch' ? (
          <label className={s.switch}>
            <Checkbox
              ariaLabel={d.name}
              checked={value === 1}
              disabled={l.lock || !active}
              onChange={(checked) => change(checked ? 1 : 0)}
            />
            <span>{value ? 'On' : 'Off'}</span>
          </label>
        ) : d.kind === 'Variants' ? (
          <Select
            ariaLabel={d.name}
            value={String(value)}
            disabled={l.lock || !active}
            options={d.states.map((v, i) => ({ value: String(i), label: v.label }))}
            onChange={(v) => change(+v)}
          />
        ) : (
          <>
            <Slider layer={l} channel={d.key} min={d.min} max={d.max} disabled={!active} />
            <NumberField layer={l} channel={d.key} disabled={!active} />
          </>
        )}
        {d.animate ? (
          <KeyButton layer={l} channel={d.key} disabled={l.lock || !active} />
        ) : (
          <small {...tip('Static · enable animation in property settings')}>Static</small>
        )}
      </div>
      {!active && <span className={s.warn}>Waiting for {waitingFor?.name || 'another property'}</span>}
      {stale && <span className={s.warn}>Source missing · edit this property</span>}
    </div>
  );
}
export function AssetPanel({ layer: l }: { layer: Layer }) {
  const source = useEditor((st) => st.project.scenes[l.child || '']);
  const count = useEditor((st) => (source ? linked(st.project, source).length : 0));
  if (!source?.character) return null;
  return (
    <Section
      id="character"
      title="Asset controls"
      actions={<Btn act="asset-control" label="New asset property" icon="Plus" />}
    >
      <div className={s.detail}>
        <Icon name="Link" size={13} />
        <span>{source.name}</span>
        <b>{count} linked</b>
      </div>
      <div className={s.pair}>
        <LinkButton act="open-comp" icon="Pencil">
          Edit source
        </LinkButton>
        <LinkButton act="asset-copy" icon="CopyPlus">
          Add copy
        </LinkButton>
      </div>
      {source.character.controls.length === 0 && (
        <p className={s.note}>
          Create a switch, named variants or a slider. Copies share the artwork, but their values and keys are
          independent.
        </p>
      )}
      {source.character.controls.map((d) => (
        <Value key={d.key} layer={l} source={source} def={d} />
      ))}
      <button className={s.primary} {...cmd('asset-control')}>
        <Icon name="Plus" size={15} />
        Add property
      </button>
      <InstanceMotion l={l} source={source} />
    </Section>
  );
}
