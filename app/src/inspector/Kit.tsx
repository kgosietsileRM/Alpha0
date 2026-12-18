import { type ReactNode, useId, useState } from 'react';
import { Icon, cx, tip } from '@/components/controls';
import { Property } from '@/components/PropertyFields';
import { LiveNumber } from '@/components/LiveFields';
import { rnd } from '@/model/math';
import type { Layer } from '@/model/types';
import { editLayer } from '@/state/history';
import { cur } from '@/state/access';
import { writable } from '@/state/channels';
import s from './InspectorTools.module.css';

export type Subject = { layer: Layer };
export function editChannels(channels: string[], edit: (target: Layer) => void) {
  const l = cur();
  if (!l || !writable(l, channels)) return;
  editLayer(edit);
}

/** Closed inspectors don't evaluate graphs, sample expressions, or take up a tab stop per control. */
export function More({
  label,
  icon,
  children,
  detail,
}: {
  label: string;
  icon: string;
  children: ReactNode;
  detail?: string;
}) {
  const [open, set] = useState(false),
    id = useId();
  return (
    <div className={s.more} data-tools={label}>
      <button
        type="button"
        className={s.heading}
        aria-expanded={open}
        aria-label={label}
        aria-controls={open ? id : undefined}
        onClick={(e) => {
          const host = e.currentTarget.parentElement!,
            pane = host.closest('#controls');
          set(!open);
          if (!open && pane)
            requestAnimationFrame(() => {
              if (!host.isConnected) return;
              const r = host.getBoundingClientRect(),
                view = pane.getBoundingClientRect();
              if (r.bottom > view.bottom)
                pane.scrollTop += Math.min(r.bottom - view.bottom + 12, Math.max(0, r.top - view.top - 7));
            });
        }}
      >
        <Icon name={icon} size={14} />
        <b>{label}</b>
        {detail && <small>{detail}</small>}
        <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={14} />
      </button>
      {open && (
        <div id={id} className={s.body}>
          {children}
        </div>
      )}
    </div>
  );
}
export function Note({ children, warn = false }: { children: ReactNode; warn?: boolean }) {
  return <p className={cx(s.note, warn && s.warn)}>{children}</p>;
}
export function Stat({ title, value }: { title: string; value: ReactNode }) {
  return (
    <div className={s.stat}>
      <span>{title}</span>
      <strong>{value}</strong>
    </div>
  );
}
export function Row({ children }: { children: ReactNode }) {
  return <div className={s.buttons}>{children}</div>;
}
export function Action({
  label,
  icon,
  hint,
  active,
  disabled,
  onClick,
}: {
  label: string;
  icon?: string;
  hint?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cx(s.action, active && s.hot)}
      {...(hint ? tip(label + '|' + hint) : {})}
      disabled={disabled}
      onClick={onClick}
    >
      {icon && <Icon name={icon} size={13} />}
      <span>{label}</span>
    </button>
  );
}
export function Switch({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={s.check}>
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}
export function Pick({
  label,
  value,
  list,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  list: (string | [string, string])[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className={s.field}>
      <span>{label}</span>
      <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {list.map((item) => {
          const [v, name] = typeof item === 'string' ? [item, item] : item;
          return (
            <option key={v} value={v}>
              {name}
            </option>
          );
        })}
      </select>
    </label>
  );
}
export function Scalar({
  label,
  value,
  min = -1e6,
  max = 1e6,
  step = 1,
  unit,
  integer,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  unit?: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className={s.field}>
      <span>{label}</span>
      <div className={s.measure}>
        <LiveNumber
          aria-label={label}
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          value={rnd(value, 4)}
          set={onChange}
          absolute
          normalize={(n) => (integer ? Math.round(n) : rnd(n, 4))}
        />
        {unit && <small>{unit}</small>}
      </div>
    </label>
  );
}
export function Param({
  l,
  k,
  name,
  unit,
  range,
}: {
  l: Layer;
  k: string;
  name: string;
  unit?: string;
  range?: [number, number];
}) {
  return <Property layer={l} channel={k} label={name} unit={unit} range={range} />;
}
