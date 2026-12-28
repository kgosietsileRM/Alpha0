import { useLayoutEffect, useRef, useState, type InputHTMLAttributes, type Ref } from 'react';
import { ParameterEdit } from '@/state/history';
import { clamp, rnd } from '@/model/math';
import { ColorField, Range as CustomRange } from './FormControls';

/** Keep gesture ownership stable across React renders, not across unmounts
 * or document replacements. No outstanding checkpoint can leak to a sibling. */
export function useParameter() {
  const [edit] = useState(() => new ParameterEdit());
  useLayoutEffect(() => edit.cancel, [edit]);
  return edit;
}

/** Ordinary setters enter history through mutate. Tool-only values are local;
 * an isolated study can instead supply its own undo/commit and preview. */
type Study<T> = { accept: (value: T) => void; cancel: () => void };
export function useAdjustment<T>(value: T, set: (v: T) => void, absolute = false, study?: Study<T>) {
  const edit = useParameter(),
    drag = useRef<{ first: T; last: T; local: boolean } | undefined>(undefined);
  const update = (v: T) => {
    if (v === (drag.current ? drag.current.last : value)) return;
    const d = (drag.current ??= { first: value, last: value, local: false });
    d.last = v;
    if (study) set(v);
    else edit.preview(() => set(v), absolute);
    d.local = !edit.open;
  };
  const settle = (accept: boolean) => {
    const d = drag.current;
    if (!d) return;
    drag.current = undefined;
    if (study) {
      if (accept && d.first !== d.last) study.accept(d.last);
      else study.cancel();
    } else if (!d.local) {
      if (accept) edit.finish();
      else edit.cancel();
    } else if (!accept && d.last !== d.first) set(d.first);
  };
  return { update, settle };
}

type Numeric = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'onKeyDown' | 'onFocus' | 'step' | 'min' | 'max'
> & {
  value: number;
  min?: number;
  max?: number;
  step?: number | 'any';
  set: (v: number) => void;
  normalize?: (v: number) => number;
  parse?: (s: string) => number;
  display?: string;
  absolute?: boolean;
  arrows?: number;
  shiftScale?: number;
  inputRef?: Ref<HTMLInputElement>;
  study?: Study<number>;
};
const number = (s: string) => (s.trim() === '' ? NaN : Number(s));
/** Keep the raw string, including intermediate minus signs and decimals.
 * Never replace focused text with a ticking animated property. Only complete
 * finite values reach the monitor. Enter/blur accepts the edit; Escape or
 * leaving an invalid number rolls it back. */
export function LiveNumber({
  value,
  display = String(value),
  type = 'number',
  normalize,
  min,
  max,
  step,
  parse = number,
  set,
  absolute,
  arrows,
  shiftScale = 0.1,
  study,
  inputRef,
  ...props
}: Numeric) {
  const change = useAdjustment(value, set, absolute, study),
    [text, typeIn] = useState<string>(),
    valid = useRef(false);
  const write = (s: string) => {
    typeIn(s);
    const raw = parse(s);
    valid.current = Number.isFinite(raw);
    if (!valid.current) return;
    const v = clamp(normalize?.(raw) ?? raw, min ?? -1e7, max ?? 1e7);
    if (Number.isFinite(v)) change.update(v);
    else valid.current = false;
  };
  const finish = (accept: boolean) => {
    change.settle(accept && valid.current);
    typeIn(undefined);
  };
  return (
    <input
      {...props}
      ref={inputRef}
      data-live-field=""
      min={min}
      max={max}
      step={step}
      type={type}
      value={text ?? display}
      onFocus={(e) => {
        if (!props.readOnly) {
          typeIn(display);
          e.currentTarget.select();
        }
      }}
      onChange={(e) => write(e.currentTarget.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Escape') finish(false);
          e.currentTarget.blur();
        } else if (!props.readOnly && arrows && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault();
          e.stopPropagation();
          const current = parse(text ?? display);
          const v = rnd(
            (Number.isFinite(current) ? current : value) +
              arrows * (e.shiftKey ? shiftScale : 1) * (e.key === 'ArrowUp' ? 1 : -1),
            5
          );
          write(String(clamp(v, min ?? -1e7, max ?? 1e7)));
        }
      }}
      onKeyUp={(e) => {
        if (arrows && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) change.settle(valid.current);
        props.onKeyUp?.(e);
      }}
    />
  );
}

/** Custom colour picker: many live updates while dragging, one history
 * step when the picker closes (the native `change` event's old job). */
export function LiveColor({
  value,
  set,
  study,
  disabled,
  'aria-label': ariaLabel,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onInput'> & {
  value: string;
  set: (v: string) => void;
  study?: Study<string>;
}) {
  const change = useAdjustment(value, set, false, study);
  return (
    <span data-live-field="" className={className} style={{ display: 'inline-flex' }} {...rest}>
      <ColorField
        value={value}
        disabled={disabled}
        ariaLabel={ariaLabel || 'Color'}
        onChange={(v) => change.update(v)}
        onClose={() => change.settle(true)}
        onCancel={() => change.settle(false)}
      />
    </span>
  );
}

export function LiveHex({
  value,
  set,
  label,
  className,
  uppercase,
  study,
}: {
  value: string;
  set: (v: string) => void;
  label: string;
  className?: string;
  uppercase?: boolean;
  study?: Study<string>;
}) {
  const [text, type] = useState<string>(),
    change = useAdjustment(value, set, false, study),
    valid = useRef(false);
  return (
    <input
      type="text"
      data-live-field=""
      aria-label={label}
      className={className}
      maxLength={7}
      autoComplete="off"
      spellCheck={false}
      value={text ?? (uppercase ? value.toUpperCase() : value)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        type(e.currentTarget.value);
        const hex = e.currentTarget.value.trim().replace(/^#/, '').toLowerCase();
        valid.current = /^([a-f0-9]{3}|[a-f0-9]{6})$/.test(hex);
        if (valid.current)
          change.update(
            '#' +
              (hex.length === 3
                ? hex
                    .split('')
                    .map((x) => x + x)
                    .join('')
                : hex)
          );
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' && e.key !== 'Enter') return;
        e.stopPropagation();
        e.preventDefault();
        if (e.key === 'Escape') change.settle(false);
        e.currentTarget.blur();
      }}
      onBlur={() => {
        change.settle(valid.current);
        type(undefined);
      }}
    />
  );
}

/** Custom slider with the same one-step-per-gesture history grouping as the
 * native range input it replaces. */
export function LiveRange({
  value,
  set,
  min,
  max,
  step = 0,
  disabled,
  ariaLabel,
  study,
  className,
  style,
  onKeyDown,
  ...rest
}: {
  value: number;
  set: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  ariaLabel?: string;
  study?: Study<number>;
  className?: string;
  style?: React.CSSProperties;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => boolean | void;
  [key: string]: unknown;
}) {
  const change = useAdjustment(value, set, false, study);
  return (
    <CustomRange
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      ariaLabel={ariaLabel}
      className={className}
      style={style}
      onKeyDown={onKeyDown}
      onChange={(v) => change.update(v)}
      onPointerUp={() => change.settle(true)}
      onPointerCancel={() => change.settle(false)}
      onBlur={() => change.settle(true)}
      {...rest}
    />
  );
}

/** Pointer capture covers mouse, touch and release outside the input. Arrow
 * repeats are a single adjustment. Ignore any trailing native input events
 * between Escape and the physical button release. */
export function useRange(
  value: number,
  set: (n: number) => void,
  options?: {
    study?: Study<number>;
    slider?: number;
    convert?: (n: number) => number;
  }
) {
  const change = useAdjustment(value, set, false, options?.study),
    [held, show] = useState<number>(),
    holding = useRef(false),
    cancelled = useRef(false);
  const finish = (accept: boolean) => {
    if (!holding.current) return;
    holding.current = false;
    change.settle(accept);
    show(undefined);
  };
  const props: InputHTMLAttributes<HTMLInputElement> = {
    value: held ?? options?.slider ?? value,
    onPointerDown: (e) => {
      if (e.button !== 0) return;
      cancelled.current = false;
      holding.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onChange: (e) => {
      const n = e.currentTarget.valueAsNumber;
      if (cancelled.current || !Number.isFinite(n)) return;
      change.update(options?.convert?.(n) ?? n);
      if (holding.current) show(n);
      else change.settle(true);
    },
    onKeyDown: (e) => {
      if (e.key === 'Escape' && holding.current) {
        e.preventDefault();
        e.stopPropagation();
        cancelled.current = true;
        finish(false);
        e.currentTarget.blur();
      } else if (e.key.startsWith('Arrow') || ['PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) {
        cancelled.current = false;
        holding.current = true;
      }
    },
    onKeyUp: (e) => {
      if (e.key.startsWith('Arrow') || ['PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) finish(true);
    },
    onPointerUp: () => {
      finish(true);
      cancelled.current = false;
    },
    onPointerCancel: () => finish(false),
    onLostPointerCapture: () => {
      finish(true);
      cancelled.current = false;
    },
    onBlur: () => finish(true),
  };
  return props;
}
