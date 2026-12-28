import { Icon, cx, tip } from '@/components/controls';
import { LiveNumber, LiveRange } from '@/components/LiveFields';
import { Select, TextInput } from '@/components/FormControls';
import { rnd } from '@/model/math';
import { Children, Fragment, isValidElement, type ReactNode, type ButtonHTMLAttributes } from 'react';
import s from './Desk.module.css';
export function Action({
  icon,
  label,
  children,
  on,
  accent = false,
  small = false,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: string;
  label: string;
  on?: boolean;
  accent?: boolean;
  small?: boolean;
}) {
  return (
    <button
      type="button"
      className={cx(s.action, on && s.on, accent && s.primary, small && s.small, className)}
      {...tip(label)}
      aria-pressed={on}
      {...props}
    >
      {icon && <Icon size={small ? 13 : 15} name={icon} />}
      {children}
    </button>
  );
}
export function Line({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx(s.line, className)}>{children}</div>;
}
export function Heading({ children, icon, tail }: { children: ReactNode; icon?: string; tail?: ReactNode }) {
  return (
    <div className={s.heading}>
      {icon && <Icon name={icon} size={14} />}
      <strong>{children}</strong>
      {tail}
    </div>
  );
}
export function Hint({ children }: { children: ReactNode }) {
  return <p className={s.hint}>{children}</p>;
}
export function Field({
  label,
  value,
  min = -100000,
  max = 100000,
  step = 1,
  onSet,
  disabled,
  unit,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onSet: (v: number) => void;
  disabled?: boolean;
  unit?: string;
}) {
  return (
    <label className={s.field}>
      <span>{label}</span>
      <LiveNumber
        aria-label={label}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={rnd(value, 3)}
        absolute
        normalize={(n) => (step === 1 ? Math.round(n) : rnd(n, 3))}
        set={onSet}
      />
      {unit && <i>{unit}</i>}
    </label>
  );
}
export function Name({
  value,
  label,
  onSet,
  disabled,
  placeholder,
}: {
  value: string;
  label: string;
  onSet: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  return (
    <TextInput
      className={s.name}
      key={value}
      ariaLabel={label}
      placeholder={placeholder}
      defaultValue={value}
      maxLength={100}
      disabled={disabled}
      onBlur={(e) => {
        const next = e.currentTarget.value.trim();
        if (next !== value) onSet(next);
      }}
    />
  );
}
export function List({
  label,
  children,
  value,
  onSet,
  disabled,
  compact = false,
}: {
  label: string;
  children: ReactNode;
  value: string;
  onSet: (v: string) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  return (
    <label className={cx(s.list, compact && s.inline)}>
      {!compact && <span>{label}</span>}
      <Select
        className={s.fieldSelect}
        ariaLabel={label}
        value={value}
        disabled={disabled}
        onChange={onSet}
        options={(() => {
          const out: { value: string; label: string; disabled?: boolean }[] = [];
          const walk = (node: ReactNode): void => {
            Children.forEach(node, (c) => {
              if (!isValidElement<{ value?: unknown; children?: ReactNode; disabled?: boolean }>(c)) return;
              if (c.type === 'optgroup' || c.type === Fragment) walk(c.props.children);
              else
                out.push({
                  value: String(c.props.value ?? ''),
                  label: String(c.props.children ?? c.props.value ?? ''),
                  disabled: !!c.props.disabled,
                });
            });
          };
          walk(children);
          return out;
        })()}
      />
    </label>
  );
}
export interface SliderProps {
  label: string;
  min: number;
  max: number;
  value: number;
  step?: number;
  disabled?: boolean;
  onSet: (v: number) => void;
  vertical?: boolean;
}
/** Publish one undo entry per gesture, including when a drag leaves the strip. */
export function Slider({ label, min, max, step = 1, value, onSet, vertical, disabled }: SliderProps) {
  return (
    <LiveRange
      className={cx(s.slide, vertical && s.vertical)}
      data-tip={label}
      ariaLabel={label.split('|')[0]}
      min={min}
      max={max}
      step={step}
      value={value}
      set={onSet}
      disabled={disabled}
      vertical={vertical}
      style={vertical ? undefined : { height: 20 }}
    />
  );
}
export function Param({
  unit,
  children,
  precise,
  ...props
}: SliderProps & { unit?: string; children?: ReactNode; precise?: boolean }) {
  return (
    <div className={s.param}>
      <span>{props.label}</span>
      <Slider {...props} />
      {precise ? (
        <span className={s.precise}>
          <LiveNumber
            min={props.min}
            max={props.max}
            step={props.step ?? 1}
            aria-label={'Set ' + props.label + ' precisely'}
            disabled={props.disabled}
            value={rnd(props.value, 3)}
            set={props.onSet}
          />
          {unit}
        </span>
      ) : (
        <span>
          {rnd(props.value, 2)}
          {unit ? ' ' + unit : ''}
        </span>
      )}
      {children}
    </div>
  );
}
export function Blank({ icon, title, children }: { icon: string; title: string; children: ReactNode }) {
  return (
    <div className={s.blank}>
      <Icon name={icon} size={23} />
      <strong>{title}</strong>
      {children}
    </div>
  );
}
