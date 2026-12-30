import { CurrentPanel } from './Rails';
import { useContext } from 'react';
import { driven } from '@/nodes/runtime';
import { applyField } from '@/app/inspector';
import { setParent } from '@/engine/compositor';
import { pair } from '@/model/constants';
import { val } from '@/model/interpolate';
import { clamp, rnd } from '@/model/math';
import { trackLabel } from '@/model/tracks';
import type { Layer } from '@/model/types';
import { setValue } from '@/state/access';
import { selectScene, useEditor } from '@/state/editor';
import { editLayer } from '@/state/history';
import { LiveNumber, LiveRange } from './LiveFields';
import { type ReactNode } from 'react';
import { type Choices } from './Fields';
import { Checkbox, Select, toOptions } from './FormControls';
import { FontPicker } from './Pickers';
import s from './Inspector.module.css';
import { Btn, KeyButton, cmd, cx, styleVars, tip } from './controls';

function SectionBody({ children }: { children: ReactNode }) {
  // A pointer-events rule alone still lets Tab activate locked tools.
  const locked = useEditor((st) => !!selectScene(st).layers.find((l) => l.id === st.ui.sel[0])?.lock);
  return (
    <div className={s.foldbody} inert={locked}>
      {children}
    </div>
  );
}
export function Section({
  id,
  title,
  actions,
  children,
}: {
  id: string;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  if (useContext(CurrentPanel) !== id) return null;
  return (
    <section className={s.insSection} data-section={id} aria-label={title}>
      <div className={s.foldhead}>
        <span className={s.foldLabel}>{title}</span>
        {actions}
      </div>
      <SectionBody>{children}</SectionBody>
    </section>
  );
}

export function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={s.oneField}>
      <span>{label}</span>
      <div className={s.inlineValue}>{children}</div>
    </div>
  );
}
interface Channel {
  layer: Layer;
  channel: string;
}

function useChannel({ layer, channel }: Channel) {
  return useEditor((state) => rnd(val(layer, channel, state.ui.frame, selectScene(state))));
}

function useDriven({ layer, channel }: Channel) {
  return useEditor((state) => !!driven(layer, channel, state.ui.frame, selectScene(state)));
}

export function NumberField({
  layer,
  channel,
  unit,
  axis,
  disabled,
}: Channel & { unit?: string; axis?: string; disabled?: boolean }) {
  const title = trackLabel(layer, channel, true);
  const value = useChannel({ layer, channel });
  const controlled = useDriven({ layer, channel });
  return (
    <div
      className={cx(s.numberField, !!axis && s.paired)}
      data-dragvalue={controlled || disabled ? undefined : channel}
      data-driven={controlled || undefined}
      {...tip(
        controlled
          ? 'Node Graph drives ' + title + ' · Bypass it to edit the source'
          : 'Drag to adjust ' + title + ' • Double-click for options'
      )}
    >
      {axis && <span>{axis}</span>}
      <LiveNumber
        type="text"
        autoComplete="off"
        spellCheck={false}
        aria-label={title}
        data-num={channel}
        readOnly={controlled}
        absolute={!layer.unlink && (channel === 'sx' || channel === 'sy')}
        value={value}
        inputMode="decimal"
        disabled={layer.lock || disabled}
        parse={(s) => {
          const v = s.replace(/[°%]|(?:px|hz|db|deg|ms|s)\s*$/gi, '').trim();
          return v ? Number(v) : NaN;
        }}
        set={(v) => editLayer((l) => applyField(channel, v, l))}
      />
      {unit && <em>{unit}</em>}
    </div>
  );
}

export function Slider({
  layer,
  channel,
  min,
  max,
  disabled,
}: Channel & { min: number; max: number; disabled?: boolean }) {
  const value = useChannel({ layer, channel });
  const controlled = useDriven({ layer, channel });
  const step = layer.props[channel]?.control
    ? 0
    : layer.fx.some((f) => f.id === channel && f.type === 'exposure')
      ? 0.01
      : 1;
  return (
    <LiveRange
      className="rail accent"
      data-range={channel}
      step={step}
      min={min}
      max={max}
      value={value}
      set={(v) => editLayer((l) => applyField(channel, v, l))}
      disabled={layer.lock || controlled || disabled}
      style={styleVars({ '--pct': clamp(((value - min) * 100) / (max - min), 0, 100) + '%' })}
      ariaLabel={trackLabel(layer, channel)}
    />
  );
}

function Controller({ layer, channel }: Channel) {
  const controlled = useDriven({ layer, channel });
  const value = useChannel({ layer, channel });
  return (
    <span data-controller={channel} style={{ display: 'inline-flex' }}>
      <Checkbox
        checked={value >= 0.5}
        disabled={layer.lock || controlled}
        ariaLabel={trackLabel(layer, channel)}
        onChange={(checked) => editLayer((l) => setValue(l, channel, checked ? 1 : 0))}
      />
    </span>
  );
}
interface PropertyProps extends Channel {
  label?: string;
  unit?: string;
  paired?: boolean;
  range?: [number, number];
  checkbox?: boolean;
}

export function Property({ layer, channel, label, unit, paired, range, checkbox }: PropertyProps) {
  const track = layer.props[channel];
  const title = trackLabel(layer, channel);
  return (
    <div className={cx(s.param, !!range && s.slideParam)} data-field={channel}>
      <button className={s.pname} {...cmd('prop-menu', channel)} {...tip(title + ' options')}>
        {label || title}
        {(track?.expr || track?.link) && <i>ƒ</i>}
      </button>
      <div className={s.pbody}>
        {range && <Slider layer={layer} channel={channel} min={range[0]} max={range[1]} />}
        {checkbox ? (
          <Controller layer={layer} channel={channel} />
        ) : (
          <NumberField layer={layer} channel={channel} axis={paired ? 'X' : undefined} unit={unit} />
        )}
        {paired && channel === 'sx' && (
          <Btn
            act="link-scale"
            icon={layer.unlink ? 'Unlink' : 'Link2'}
            label="Constrain proportions"
            className={cx(s.linkScale, !layer.unlink && s.linked)}
            size={13}
          />
        )}
        {paired && <NumberField layer={layer} channel={pair[channel]} axis="Y" unit={unit} />}
      </div>
      <KeyButton layer={layer} channel={channel} />
    </div>
  );
}
type LayerChoice =
  | 'font'
  | 'align'
  | 'shape'
  | 'blend'
  | 'matte'
  | 'matteMode'
  | 'parent'
  | 'inherit'
  | 'target'
  | 'constraint'
  | 'sample'
  | 'cycle';
export function Choice({
  layer,
  field,
  label,
  items,
  fallback,
}: {
  layer: Layer;
  field: LayerChoice;
  label: string;
  items: Choices;
  fallback?: string;
}) {
  const first = items[0];
  const value = layer[field] ?? fallback ?? (Array.isArray(first) ? first[0] : first);
  const change = (next: string) =>
    editLayer((l) => {
      if (field === 'parent') setParent(l, next);
      else if (field === 'align') l.align = next as CanvasTextAlign;
      else l[field] = next;
    });
  return (
    <label className={s.oneField}>
      <span>{label}</span>
      <span data-layer={field} style={{ display: 'contents' }}>
        {field === 'font' ? (
          <FontPicker
            ariaLabel={label}
            value={String(value)}
            disabled={layer.lock}
            options={items.map((item) => (Array.isArray(item) ? String(item[0]) : String(item)))}
            onChange={change}
          />
        ) : (
          <Select
            ariaLabel={label}
            value={String(value)}
            disabled={layer.lock}
            options={toOptions(items)}
            onChange={change}
          />
        )}
      </span>
    </label>
  );
}
type LayerToggle =
  'bold' | 'italic' | 'blur' | 'blending' | 'guide' | 'draft' | 'orient' | 'reverse' | 'collapse';
export function Toggle({ layer, field, label }: { layer: Layer; field: LayerToggle; label: string }) {
  return (
    <label className={s.oneCheck} data-layer={field}>
      <Checkbox
        checked={!!layer[field]}
        disabled={layer.lock}
        ariaLabel={label}
        onChange={(checked) => {
          editLayer((l) => {
            l[field] = checked;
          });
        }}
      />
      <span>{label}</span>
    </label>
  );
}
