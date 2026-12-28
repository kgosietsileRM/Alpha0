import { LiveNumber, LiveRange } from '@/components/LiveFields';
import { Checkbox, Select } from '@/components/FormControls';
import type { ReactNode } from 'react';
import { Icon, cx } from '@/components/controls';
import { rnd } from '@/model/math';
import type { Layer, Bone2, Point } from '@/model/types';
import s from './Panel.module.css';
export interface RigProps {
  l: Layer;
  b: Bone2;
}
export function Head({ children, icon, meta }: { children: ReactNode; icon?: string; meta?: ReactNode }) {
  return (
    <div className={s.heading}>
      {icon && <Icon name={icon} size={14} />}
      {children}
      {meta != null && <small>{meta}</small>}
    </div>
  );
}
export function Button({
  children,
  on,
  disabled,
  icon,
  title,
  hot,
}: {
  children?: ReactNode;
  disabled?: boolean;
  title?: string;
  icon?: string;
  hot?: boolean;
  on: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={title}
      title={title}
      className={cx(s.btn, hot && s.hot)}
      disabled={disabled}
      onClick={on}
    >
      {icon && <Icon name={icon} size={14} />}
      {children}
    </button>
  );
}
export function Row({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className={s.field}>
      <span>{label}</span>
      <div>{children}</div>
    </div>
  );
}
export function Num({
  name,
  n,
  set,
  min = -1e6,
  max = 1e6,
  whole = false,
  disabled,
  step,
}: {
  name: string;
  n: number;
  min?: number;
  max?: number;
  step?: number;
  whole?: boolean;
  disabled?: boolean;
  set: (n: number) => void;
}) {
  return (
    <LiveNumber
      key={name}
      aria-label={name}
      disabled={disabled}
      inputMode="decimal"
      value={rnd(n, 3)}
      min={min}
      max={max}
      step={step ?? (whole ? 1 : 'any')}
      normalize={whole ? Math.round : undefined}
      set={set}
    />
  );
}
export function Pair({
  label,
  name = label,
  disabled,
  p,
  set,
}: {
  label: string;
  name?: string;
  disabled?: boolean;
  p: Point;
  set: (v: Point) => void;
}) {
  return (
    <Row label={label}>
      <Num disabled={disabled} name={name + ' X'} n={p[0]} set={(n) => set([n, p[1]])} />
      <Num disabled={disabled} name={name + ' Y'} n={p[1]} set={(n) => set([p[0], n])} />
    </Row>
  );
}
export function Check({
  label,
  on,
  set,
  disabled,
}: {
  label: string;
  on?: boolean;
  disabled?: boolean;
  set: (v: boolean) => void;
}) {
  return (
    <span className={s.check}>
      <Checkbox ariaLabel={label} checked={!!on} disabled={disabled} onChange={set}>
        {label}
      </Checkbox>
    </span>
  );
}
export function Pick<T extends string>({
  name,
  value,
  items,
  set,
}: {
  name: string;
  value: T;
  items: readonly T[];
  set: (v: T) => void;
}) {
  return (
    <Select
      className={s.fieldSelect}
      value={value}
      ariaLabel={name}
      options={items.map((t) => ({ value: t, label: t }))}
      onChange={(v) => set(v as T)}
    />
  );
}
export function Choice<T extends string>({
  name,
  value,
  items,
  set,
  disabled,
}: {
  name: string;
  value: T;
  items: readonly T[];
  set: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className={s.seg} role="group" aria-label={name}>
      {items.map((t) => (
        <button key={t} type="button" disabled={disabled} aria-pressed={t === value} onClick={() => set(t)}>
          {t}
        </button>
      ))}
    </div>
  );
}
export function Range({
  name,
  label = name,
  n,
  min = 0,
  max = 1,
  step = 0.01,
  set,
}: {
  name: string;
  label?: string;
  n: number;
  min?: number;
  max?: number;
  step?: number;
  set: (n: number) => void;
}) {
  return (
    <Row label={label}>
      <LiveRange
        ariaLabel={name}
        min={min}
        max={max}
        step={step}
        value={n}
        set={set}
        className={s.sliderRange}
      />
      <output>{max === 1 ? Math.round(n * 100) + '%' : rnd(n)}</output>
    </Row>
  );
}
