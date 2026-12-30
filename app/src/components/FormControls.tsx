import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { createPortal } from 'react-dom';
import { channels, hex as toHex } from '@/art/color';
import { clamp } from '@/model/math';
import { Icon } from './controls';
import { isHexColor, PREDEFINED_PRESETS } from '@/fx/stylePresets';
import s from './FormControls.module.css';

/* Custom form controls. Dropdowns, checkboxes, switches, sliders and color
   pickers are drawn by the app (no OS widgets). When a `name` is given a
   hidden input mirrors the value so modal forms keep collecting values with
   FormData exactly as before. Text fields remain real inputs for typing,
   fully restyled through these components. */

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
  /** Leading preview (brush stroke, nib shape) shown in button and menu. */
  icon?: ReactNode;
  /** Trailing muted description shown in the menu only. */
  hint?: ReactNode;
  /** Per-option label style (font pickers set their own face/size). */
  style?: CSSProperties;
};
export const toOptions = (list: (string | (string | number)[])[]): SelectOption[] =>
  list.map((item) => {
    const [value, label] = Array.isArray(item) ? item : [item, item];
    return { value: String(value), label: String(label) };
  });

/** Mirror a custom control's value into a bubbling input+change pair so
 * enclosing forms (live preview dialogs, edited-state tracking) react
 * exactly as they did to the native widgets these replaced. */
function fireFormEvents(el: HTMLInputElement | null) {
  if (!el) return;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}


export function Select({
  name,
  value: controlled,
  defaultValue = '',
  options,
  onChange,
  disabled,
  ariaLabel,
  required,
  placeholder,
  className,
  dataSetting,
  dataTip,
  menuClassName,
  onOpen,
  ...rest
}: {
  name?: string;
  value?: string;
  defaultValue?: string;
  options: SelectOption[];
  onChange?: (v: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  required?: boolean;
  placeholder?: string;
  className?: string;
  dataSetting?: string;
  dataTip?: string;
  menuClassName?: string;
  /** Fired once when the menu opens (e.g. font discovery). */
  onOpen?: () => void;
  [key: string]: unknown;
}) {
  const [inner, setInner] = useState(defaultValue);
  const value = controlled ?? inner;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const close = useCallback(() => setOpen(false), []);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) onOpen?.();
    wasOpen.current = open;
  }, [open, onOpen]);
  // The menu renders in a portal (see ColorField), so dismissal checks the
  // wrap and the menu element alike instead of useDismiss's single ref.
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; minWidth: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) close();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open, close]);
  const place = useCallback(() => {
    const btn = btnRef.current,
      menu = menuRef.current;
    if (!btn || !menu) return;
    const r = btn.getBoundingClientRect();
    menu.style.minWidth = r.width + 'px';
    setPos({
      ...popoverPosition(r, menu.offsetWidth, menu.offsetHeight, window.innerWidth, window.innerHeight),
      minWidth: r.width,
    });
  }, []);
  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);
  const chosen = options.find((o) => o.value === value);
  const hiddenRef = useRef<HTMLInputElement>(null);
  const pick = (o: SelectOption) => {
    if (controlled === undefined) setInner(o.value);
    onChange?.(o.value);
    if (hiddenRef.current) hiddenRef.current.value = o.value;
    fireFormEvents(hiddenRef.current);
    setOpen(false);
  };
  const onKeys = (e: KeyboardEvent) => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      setActive(Math.max(0, options.findIndex((o) => o.value === value)));
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => clamp(a + 1, 0, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => clamp(a - 1, 0, options.length - 1));
    } else if ((e.key === 'Enter' || e.key === ' ') && active >= 0 && options[active]) {
      e.preventDefault();
      pick(options[active]);
    }
  };
  return (
    <div ref={ref} {...rest} className={`${s.wrap} ${className || ''}`} data-setting={dataSetting} data-value={value} data-tip={dataTip}>
      {name && <input ref={hiddenRef} type="hidden" name={name} value={value} required={required} />}
      <button
        ref={btnRef}
        type="button"
        className={s.selectBtn}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setActive(Math.max(0, options.findIndex((o) => o.value === value)));
          setOpen((o) => !o);
        }}
        onKeyDown={onKeys}
      >
        {chosen?.icon}
        <span className={s.selectLabel} style={chosen?.style}>
          {chosen?.label ?? placeholder ?? value ?? '—'}
        </span>
        <Icon name={open ? 'ChevronUp' : 'ChevronDown'} size={14} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className={`${s.selectMenu} ${menuClassName || ''}`}
            data-select-menu=""
            role="listbox"
            aria-label={ariaLabel}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              }
            }}
            style={{
              position: 'fixed',
              zIndex: 500,
              left: pos?.left ?? -9999,
              top: pos?.top ?? -9999,
              minWidth: pos?.minWidth,
              visibility: pos ? 'visible' : 'hidden',
            }}
          >
          {options.map((o, i) => (
            <button
              key={o.value + ':' + i}
              type="button"
              role="option"
              data-value={o.value}
              aria-selected={o.value === value}
              data-active={i === active}
              disabled={o.disabled}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(o)}
            >
              {o.icon}
              <span className={s.selectLabel} style={o.style}>
                {o.label}
              </span>
              {o.hint && <span className={s.selectHint}>{o.hint}</span>}
              {o.value === value && <Icon name="Check" size={13} />}
            </button>
          ))}
          {!options.length && <div className={s.selectLabel}>No options</div>}
          </div>,
          document.body
        )}
    </div>
  );
}

export function Checkbox({
  name,
  checked: controlled,
  defaultChecked,
  onChange,
  disabled,
  ariaLabel,
  children,
  dataSetting,
}: {
  name?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  children?: ReactNode;
  dataSetting?: string;
}) {
  const [inner, setInner] = useState(!!defaultChecked);
  const checked = controlled ?? inner;
  const hiddenRef = useRef<HTMLInputElement>(null);
  const toggle = () => {
    if (controlled === undefined) setInner((v) => !v);
    onChange?.(!checked);
    if (hiddenRef.current) hiddenRef.current.value = !checked ? '1' : '';
    fireFormEvents(hiddenRef.current);
  };
  const body = (
    <>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={ariaLabel}
        data-setting={dataSetting}
        className={s.checkBtn}
        data-checked={checked}
        disabled={disabled}
        onClick={toggle}
      >
        <Icon name="Check" size={12} />
      </button>
      {children}
    </>
  );
  return name ? (
    <>
      <input ref={hiddenRef} type="hidden" name={name} value={checked ? '1' : ''} />
      {children ? (
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: disabled ? 'default' : 'pointer' }}>
          {body}
        </label>
      ) : (
        body
      )}
    </>
  ) : children ? (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: disabled ? 'default' : 'pointer' }}>
      {body}
    </label>
  ) : (
    body
  );
}

export function Toggle({
  checked,
  onChange,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      className={s.switchBtn}
      data-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <i />
    </button>
  );
}

export function Range({
  name,
  min,
  max,
  step = 0,
  value,
  onChange,
  disabled,
  ariaLabel,
  className,
  style,
  vertical,
  valueText,
  onKeyDown,
  ...rest
}: {
  name?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  style?: CSSProperties;
  vertical?: boolean;
  valueText?: string;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => boolean | void;
  [key: string]: unknown;
}) {
  const span = max - min || 1;
  const ratio = clamp((value - min) / span, 0, 1);
  const snap = (v: number) => {
    const raw = clamp(v, min, max);
    if (!step) return raw;
    return Math.round((raw - min) / step) * step + min;
  };
  const fromPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    onChange(
      snap(
        min +
          clamp(
            vertical
              ? 1 - (e.clientY - rect.top) / rect.height
              : (e.clientX - rect.left) / rect.width,
            0,
            1
          ) *
            span
      )
    );
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1) return;
    fromPointer(e);
  };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (onKeyDown?.(e)) return;
    const big = (e.shiftKey ? 10 : 1) * (step || span / 100);
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(snap(value + big));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(snap(value - big));
    } else if (e.key === 'Home') onChange(min);
    else if (e.key === 'End') onChange(max);
  };
  return (
    <>
      {name && <input type="hidden" name={name} value={String(value)} />}
      <div
        className={`${s.range} ${vertical ? s.rangeVertical : ''} ${className || ''}`}
        style={style}
        {...(rest as Record<string, unknown>)}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(value * 1000) / 1000}
        aria-valuetext={valueText ?? String(Math.round(value * 1000) / 1000)}
        aria-disabled={disabled || undefined}
        onPointerDown={(e) => {
          if (disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          fromPointer(e);
        }}
        onPointerMove={move}
        onKeyDown={keys}
      >
        <div className={s.rangeTrack}>
          <div
            className={s.rangeFill}
            style={vertical ? { height: `${ratio * 100}%` } : { width: `${ratio * 100}%` }}
          />
          <div
            className={s.rangeThumb}
            style={vertical ? { top: `${(1 - ratio) * 100}%`, left: '50%' } : { left: `${ratio * 100}%` }}
          />
        </div>
      </div>
    </>
  );
}

export function TextInput({
  name,
  value,
  defaultValue,
  onChange,
  type = 'text',
  disabled,
  required,
  readOnly,
  maxLength,
  min,
  max,
  step,
  placeholder,
  ariaLabel,
  autoFocus,
  className,
  onBlur,
  onKeyDown,
  dataSetting,
  autoComplete,
  spellCheck,
  inputRef,
  onFocus,
  dataFocus,
  inputMode,
  ...rest
}: {
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  autoComplete?: string;
  spellCheck?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onFocus?: (e: FocusEvent<HTMLInputElement>) => void;
  dataFocus?: boolean;
  inputMode?: 'search' | 'text' | 'url' | 'none' | 'tel' | 'email' | 'numeric' | 'decimal';
  [key: string]: unknown;
  type?: string;
  disabled?: boolean;
  required?: boolean;
  readOnly?: boolean;
  maxLength?: number;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  placeholder?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
  className?: string;
  onBlur?: (e: FocusEvent<HTMLInputElement>) => void;
  dataSetting?: string;
}) {
  const controlled = value !== undefined;
  return (
    <input
      {...rest}
      ref={inputRef}
      className={`${s.textInput} ${className || ''}`}
      name={name}
      type={type === 'number' ? 'number' : 'text'}
      inputMode={inputMode ?? (type === 'number' ? 'decimal' : undefined)}
      value={controlled ? value : undefined}
      defaultValue={controlled ? undefined : defaultValue}
      disabled={disabled}
      required={required}
      readOnly={readOnly}
      maxLength={maxLength}
      min={min}
      max={max}
      step={step}
      placeholder={placeholder}
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      data-focus={dataFocus || autoFocus || undefined}
      data-setting={dataSetting}
      autoComplete={autoComplete}
      spellCheck={spellCheck}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onChange={onChange ? (e) => onChange(e.target.value) : undefined}
    />
  );
}

export function TextArea({
  name,
  value,
  defaultValue,
  onChange,
  rows,
  disabled,
  required,
  maxLength,
  placeholder,
  ariaLabel,
  spellCheck,
  dataSetting,
  onBlur,
  onKeyDown,
  className,
  inputRef,
  ...rest
}: {
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  onBlur?: (e: FocusEvent<HTMLTextAreaElement>) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  className?: string;
  rows?: number;
  disabled?: boolean;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  ariaLabel?: string;
  spellCheck?: boolean;
  dataSetting?: string;
  inputRef?: Ref<HTMLTextAreaElement>;
  [key: string]: unknown;
}) {
  const controlled = value !== undefined;
  return (
    <textarea
      {...rest}
      ref={inputRef}
      className={`${s.textArea} ${className || ''}`}
      name={name}
      rows={rows}
      value={controlled ? value : undefined}
      defaultValue={controlled ? undefined : defaultValue}
      disabled={disabled}
      required={required}
      maxLength={maxLength}
      placeholder={placeholder}
      data-setting={dataSetting}
      aria-label={ariaLabel}
      spellCheck={spellCheck}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      onChange={onChange ? (e) => onChange(e.target.value) : undefined}
    />
  );
}

/* --- Color --- */
type HSV = { h: number; s: number; v: number };
const rgbToHsv = (hexValue: string): HSV => {
  const [r, g, b] = channels(isHexColor(hexValue) ? hexValue : '#000000').map((c) => c / 255);
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return { h, s: max ? d / max : 0, v: max };
};
const hsvToHex = ({ h, s, v }: HSV): string => {
  const c = v * s,
    x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
    m = v - c;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
};
/** HSL view of the picker state: hue in degrees, saturation/lightness %. */
export function hsvToHsl({ h, s, v }: HSV): { h: number; s: number; l: number } {
  const l = v * (1 - s / 2);
  const sl = l <= 0 || l >= 1 ? 0 : (v - l) / Math.min(l, 1 - l);
  return { h, s: sl * 100, l: l * 100 };
}
export function hslToHsv(h: number, sPct: number, lPct: number): HSV {
  const s = clamp(sPct, 0, 100) / 100,
    l = clamp(lPct, 0, 100) / 100,
    c = (1 - Math.abs(2 * l - 1)) * s,
    v = l + c / 2;
  return { h: ((h % 360) + 360) % 360, s: v > 0 ? c / v : 0, v };
}

const RECENT_KEY = 'alpha0.recentColors.v1';
/** Most-recent-first, deduped, capped — the picker's working history. */
export function pushRecent(list: string[], hexValue: string): string[] {
  if (!isHexColor(hexValue)) return list;
  const c = hexValue.toLowerCase();
  return [c, ...list.filter((x) => x !== c)].slice(0, 14);
}
function loadColorList(key: string): string[] {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((c): c is string => typeof c === 'string' && isHexColor(c))
      : [];
  } catch {
    return [];
  }
}
function saveColorList(key: string, list: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* private mode: these lists are a convenience, never an error */
  }
}
const loadRecents = () => loadColorList(RECENT_KEY).slice(0, 14);
const saveRecents = (list: string[]) => saveColorList(RECENT_KEY, list);

const USER_SWATCH_KEY = 'alpha0.userSwatches.v1';
/** The user's own saved swatches: append-order palette, deduped, capped. */
export function pushUserSwatch(list: string[], hexValue: string): string[] {
  if (!isHexColor(hexValue)) return list;
  const c = hexValue.toLowerCase();
  return list.includes(c) ? list : [...list, c].slice(-48);
}
const loadUserSwatches = () => loadColorList(USER_SWATCH_KEY).slice(0, 48);
const saveUserSwatches = (list: string[]) => saveColorList(USER_SWATCH_KEY, list);

export interface SwatchGroup {
  id: string;
  title: string;
  colors: string[];
}

/** Palette groups offered by the picker's Swatches dropdown, in display
 * order: Recent (only when there are recents), the user's own palette,
 * then the built-in preset palettes. */
export function swatchGroups(recents: string[], mine: string[]): SwatchGroup[] {
  return [
    ...(recents.length ? [{ id: 'recent', title: 'Recent', colors: recents }] : []),
    { id: 'mine', title: 'My colors', colors: mine },
    ...PREDEFINED_PRESETS.map((p) => ({ id: p.id, title: p.name, colors: p.colors })),
  ];
}

/** Opacity carried by #rrggbbaa (1 for plain #rrggbb). withAlpha only
 * appends a byte below full opacity, so existing colors are untouched. */
export function alphaOf(hexValue: string): number {
  const t = hexValue.trim();
  return /^#[0-9a-f]{8}$/i.test(t) ? parseInt(t.slice(7), 16) / 255 : 1;
}
export function withAlpha(hex6: string, a: number): string {
  const rgb = hex6.toLowerCase();
  return a >= 0.999 ? rgb : rgb.slice(0, 7) + Math.round(clamp(a, 0, 1) * 255).toString(16).padStart(2, '0');
}

const checkerboard: CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg,#888 25%,transparent 25%),linear-gradient(-45deg,#888 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#888 75%),linear-gradient(-45deg,transparent 75%,#888 75%)',
  backgroundSize: '10px 10px',
  backgroundPosition: '0 0, 0 5px, 5px -5px, -5px 0',
  backgroundColor: '#555',
};

/** Viewport placement for a fixed popover anchored to its trigger: below
 * by default, flipped above when it would overflow the bottom, always
 * clamped inside the viewport. Rendering in a portal (below) is what keeps
 * the picker from being clipped by scroll containers or pushed off-screen
 * near edges — the previous in-flow absolute popover suffered both. */
export function popoverPosition(
  trigger: { left: number; top: number; bottom: number },
  w: number,
  h: number,
  vw: number,
  vh: number
): { left: number; top: number } {
  const left = clamp(trigger.left, 6, Math.max(6, vw - w - 6));
  let top = trigger.bottom + 4;
  if (top + h > vh - 6) top = Math.max(6, trigger.top - h - 4);
  return { left, top: clamp(top, 6, Math.max(6, vh - h - 6)) };
}

export function ColorField({
  name,
  value,
  onChange,
  onClose,
  onCancel,
  disabled,
  ariaLabel,
  className,
  swatches,
}: {
  name?: string;
  value: string;
  onChange?: (hexValue: string) => void;
  /** Fired when the picker closes by dismissal/toggle (accept the drag). */
  onClose?: (hexValue: string) => void;
  /** Fired when the picker is cancelled with Escape (roll the drag back). */
  onCancel?: () => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  swatches?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [recents, setRecents] = useState<string[]>(loadRecents);
  const [copied, setCopied] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [mine, setMine] = useState<string[]>(loadUserSwatches);
  const [swOpen, setSwOpen] = useState(true);
  const [group, setGroup] = useState(() => (recents.length ? 'recent' : 'mine'));
  const record = (hexValue: string) => {
    const next = pushRecent(recents, hexValue);
    if (next !== recents) {
      setRecents(next);
      saveRecents(next);
    }
  };
  const close = useCallback(() => {
    setOpen(false);
    record(value);
    onClose?.(value);
    // record reads recents state; value identity already re-runs this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose, value]);
  const cancel = useCallback(() => {
    setOpen(false);
    onCancel?.();
  }, [onCancel]);
  // Escape cancels rather than accepts, so the generic dismiss hook must
  // not treat it as a close. The popover renders in a portal at the body
  // root, so dismissal checks the wrap and the popover element alike.
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      // The palette dropdown in the header renders its menu in a portal at
      // the body root; clicks there belong to the picker, not a dismissal.
      if ((t as Element).closest?.('[data-select-menu]')) return;
      if (!ref.current?.contains(t) && !popRef.current?.contains(t)) close();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open, close]);
  const place = useCallback(() => {
    const btn = btnRef.current,
      pop = popRef.current;
    if (!btn || !pop) return;
    setPos(
      popoverPosition(
        btn.getBoundingClientRect(),
        pop.offsetWidth,
        pop.offsetHeight,
        window.innerWidth,
        window.innerHeight
      )
    );
  }, []);
  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    place();
    // Re-anchor while open: window/panel resizes and inner scrolls move the
    // trigger, and a detached picker would float over the wrong control.
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // A dropdown menu portal is open (the palette switcher): Escape
      // closes that menu via its own handler instead of cancelling here.
      if (document.querySelector('[data-select-menu]')) return;
      e.preventDefault();
      cancel();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, cancel]);
  const safe = isHexColor(value) ? value.toLowerCase() : '#000000';
  const [hsv, setHsv] = useState<HSV>(() => rgbToHsv(safe));
  const [hexText, setHexText] = useState(safe);
  const [alpha, setAlpha] = useState(() => alphaOf(safe));
  useEffect(() => {
    if (!open) return;
    setHsv(rgbToHsv(safe));
    setHexText(safe);
    setAlpha(alphaOf(safe));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const hiddenRef = useRef<HTMLInputElement>(null);
  const emitValue = (hex: string) => {
    onChange?.(hex);
    if (hiddenRef.current) hiddenRef.current.value = hex;
    fireFormEvents(hiddenRef.current);
  };
  const emit = (next: HSV) => {
    setHsv(next);
    const out = withAlpha(hsvToHex(next), alpha);
    setHexText(out);
    emitValue(out);
  };
  const emitAlpha = (a: number) => {
    setAlpha(a);
    const out = withAlpha(hsvToHex(hsv), a);
    setHexText(out);
    emitValue(out);
  };
  const svPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    emit({
      ...hsv,
      s: clamp((e.clientX - rect.left) / rect.width, 0, 1),
      v: 1 - clamp((e.clientY - rect.top) / rect.height, 0, 1),
    });
  };
  const huePointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    emit({ ...hsv, h: clamp((e.clientX - rect.left) / rect.width, 0, 1) * 360 });
  };
  const alphaPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    emitAlpha(clamp((e.clientX - rect.left) / rect.width, 0, 1));
  };
  const hasEyedropper = typeof window !== 'undefined' && 'EyeDropper' in window;
  const pickScreen = async () => {
    try {
      const EyeDropperCtor = (
        window as unknown as {
          EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> };
        }
      ).EyeDropper;
      const { sRGBHex } = await new EyeDropperCtor().open();
      if (isHexColor(sRGBHex)) {
        setHsv(rgbToHsv(sRGBHex));
        setHexText(sRGBHex);
        setAlpha(1);
        emitValue(sRGBHex);
        record(sRGBHex);
      }
    } catch {
      /* dismissed the eyedropper: keep the current color */
    }
  };
  const copyHex = async () => {
    try {
      await navigator.clipboard.writeText(hexText.toUpperCase());
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard unavailable in this context */
    }
  };
  const applySwatch = (c: string) => {
    setHsv(rgbToHsv(c));
    setHexText(c);
    setAlpha(alphaOf(c));
    emitValue(c);
    record(c);
  };
  const addCurrent = () => {
    const next = pushUserSwatch(mine, withAlpha(hsvToHex(hsv), alpha));
    if (next !== mine) {
      setMine(next);
      saveUserSwatches(next);
    }
    setGroup('mine');
    setSwOpen(true);
  };
  const removeMine = (c: string) => {
    const next = mine.filter((x) => x !== c);
    setMine(next);
    saveUserSwatches(next);
  };
  const rgbNow = channels(hsvToHex(hsv));
  const groups = swatchGroups(recents, mine);
  const selGroup =
    groups.find((g) => g.id === group) ?? { id: 'mine', title: 'My colors', colors: mine };
  const hslNow = hsvToHsl(hsv);
  const chan = (key: string, label: string, display: number, apply: (n: number) => void) => (
    <label key={key} className={s.chan}>
      <span>{label}</span>
      <input
        className={s.chanInput}
        aria-label={label}
        inputMode="numeric"
        value={drafts[key] ?? String(Math.round(display))}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setDrafts((d) => ({ ...d, [key]: e.target.value }));
          const n = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(n)) apply(n);
        }}
        onBlur={() =>
          setDrafts((d) => {
            const next = { ...d };
            delete next[key];
            return next;
          })
        }
      />
    </label>
  );
  const commitHex = (text: string) => {
    setHexText(text);
    const t = text.trim().startsWith('#') ? text.trim() : '#' + text.trim();
    if (isHexColor(t)) {
      setHsv(rgbToHsv(t));
      setAlpha(alphaOf(t));
      emitValue(t.toLowerCase());
    }
  };
  return (
    <div ref={ref} className={`${s.wrap} ${className || ''}`}>
      {name && <input ref={hiddenRef} type="hidden" name={name} value={value} />}
      <button
        ref={btnRef}
        type="button"
        data-color-field=""
        className={s.colorBtn}
        disabled={disabled}
        aria-label={ariaLabel || 'Color'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className={s.colorSwatch} style={{ ...checkerboard, backgroundColor: safe }} />
        <span className={s.selectLabel}>{safe.toUpperCase()}</span>
        <Icon name="ChevronDown" size={13} />
      </button>
      {open &&
        createPortal(
          <div
            ref={popRef}
            className={s.colorPop}
            role="dialog"
            aria-label="Color picker"
            style={{
              position: 'fixed',
              zIndex: 500,
              left: pos?.left ?? -9999,
              top: pos?.top ?? -9999,
              visibility: pos ? 'visible' : 'hidden',
            }}
          >
          <div
            className={s.svSquare}
            tabIndex={0}
            role="slider"
            aria-label="Saturation and brightness"
            aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 0.1 : 0.01;
              if (e.key === 'ArrowLeft') emit({ ...hsv, s: clamp(hsv.s - step, 0, 1) });
              else if (e.key === 'ArrowRight') emit({ ...hsv, s: clamp(hsv.s + step, 0, 1) });
              else if (e.key === 'ArrowUp') emit({ ...hsv, v: clamp(hsv.v + step, 0, 1) });
              else if (e.key === 'ArrowDown') emit({ ...hsv, v: clamp(hsv.v - step, 0, 1) });
              else return;
              e.preventDefault();
            }}
            style={{
              background: `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,${hsvToHex({ h: hsv.h, s: 1, v: 1 })})`,
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              svPointer(e);
            }}
            onPointerMove={(e) => e.buttons === 1 && svPointer(e)}
          >
            <div
              className={s.svThumb}
              style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hsvToHex(hsv) }}
            />
          </div>
          <div
            className={s.hueStrip}
            tabIndex={0}
            role="slider"
            aria-label="Hue"
            aria-valuemin={0}
            aria-valuemax={360}
            aria-valuenow={Math.round(hsv.h)}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 10 : 1;
              if (e.key === 'ArrowLeft' || e.key === 'ArrowDown')
                emit({ ...hsv, h: (hsv.h - step + 360) % 360 });
              else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') emit({ ...hsv, h: (hsv.h + step) % 360 });
              else return;
              e.preventDefault();
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              huePointer(e);
            }}
            onPointerMove={(e) => e.buttons === 1 && huePointer(e)}
          >
            <div className={s.hueThumb} style={{ left: `${(hsv.h / 360) * 100}%`, background: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }} />
          </div>
          <div className={s.alphaRow}>
            <div
              className={s.alphaSlider}
              style={checkerboard}
              tabIndex={0}
              role="slider"
              aria-label="Opacity"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(alpha * 100)}
              aria-valuetext={`Opacity ${Math.round(alpha * 100)}%`}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                alphaPointer(e);
              }}
              onPointerMove={(e) => e.buttons === 1 && alphaPointer(e)}
              onKeyDown={(e) => {
                const step = e.shiftKey ? 0.1 : 0.01;
                if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') emitAlpha(clamp(alpha - step, 0, 1));
                else if (e.key === 'ArrowRight' || e.key === 'ArrowUp')
                  emitAlpha(clamp(alpha + step, 0, 1));
                else return;
                e.preventDefault();
              }}
            >
              <div
                className={s.alphaFill}
                style={{
                  background: `linear-gradient(to right, transparent, ${withAlpha(hsvToHex(hsv), 1)})`,
                }}
              />
              <div
                className={s.alphaThumb}
                style={{ left: `${alpha * 100}%`, background: withAlpha(hsvToHex(hsv), alpha) }}
              />
            </div>
            <div className={s.alphaNum}>
              {chan('a', 'Opacity', alpha * 100, (n) => emitAlpha(clamp(n, 0, 100) / 100))}
            </div>
          </div>
          <div className={s.colorRow}>
            <input
              className={s.hexInput}
              aria-label="Hex color"
              value={hexText}
              spellCheck={false}
              onChange={(e) => commitHex(e.target.value)}
              onBlur={(e) => setHexText(isHexColor(e.target.value.trim().startsWith('#') ? e.target.value.trim() : '#' + e.target.value.trim()) ? (e.target.value.trim().startsWith('#') ? e.target.value.trim() : '#' + e.target.value.trim()).toLowerCase() : safe)}
            />
            <span className={s.colorSwatch} style={{ ...checkerboard, backgroundColor: safe }} />
            {hasEyedropper && (
              <button
                type="button"
                className={s.toolBtn}
                title="Pick a color from the screen"
                aria-label="Eyedropper: pick a color from the screen"
                onClick={pickScreen}
              >
                <Icon name="Pipette" size={14} />
              </button>
            )}
            <button
              type="button"
              className={s.toolBtn}
              title="Copy hex"
              aria-label="Copy hex color"
              onClick={copyHex}
            >
              <Icon name={copied ? 'Check' : 'Copy'} size={14} />
            </button>
          </div>
          <div className={s.chanRow}>
            {(['Red', 'Green', 'Blue'] as const).map((label, i) =>
              chan(label[0].toLowerCase(), label, rgbNow[i], (n) => {
                const next = [...rgbNow] as [number, number, number];
                next[i] = clamp(Math.round(n), 0, 255);
                const hex = withAlpha(toHex(next), alpha);
                setHsv(rgbToHsv(hex));
                setHexText(hex);
                emitValue(hex);
              })
            )}
          </div>
          <div className={s.chanRow}>
            {chan('h', 'Hue', hslNow.h, (n) => emit(hslToHsv(n, hslNow.s, hslNow.l)))}
            {chan('s', 'Saturation', hslNow.s, (n) => emit(hslToHsv(hslNow.h, n, hslNow.l)))}
            {chan('l', 'Lightness', hslNow.l, (n) => emit(hslToHsv(hslNow.h, hslNow.s, n)))}
          </div>
          {swatches === undefined ? (
            <div className={s.accSection}>
              <div className={s.accHead}>
                <button
                  type="button"
                  className={s.accToggle}
                  aria-expanded={swOpen}
                  onClick={() => setSwOpen((o) => !o)}
                >
                  <Icon name={swOpen ? 'ChevronDown' : 'ChevronRight'} size={12} />
                  <span>Swatches</span>
                </button>
                <Select
                  value={selGroup.id}
                  options={groups.map((g) => ({
                    value: g.id,
                    label: `${g.title} · ${g.colors.length}`,
                  }))}
                  onChange={setGroup}
                  ariaLabel="Swatch palette"
                  className={s.swatchSelect}
                />
                <button
                  type="button"
                  className={s.toolBtn}
                  title="Save current color to My colors"
                  aria-label="Save current color to My colors"
                  onClick={addCurrent}
                >
                  <Icon name="Plus" size={13} />
                </button>
              </div>
              {swOpen &&
                (selGroup.colors.length ? (
                  <div className={s.accBody}>
                    <div className={s.swatchGrid}>
                      {selGroup.colors.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-label={'Use ' + c}
                          title={
                            selGroup.id === 'mine'
                              ? c.toUpperCase() + ' · Alt-click to remove'
                              : c.toUpperCase()
                          }
                          style={{ backgroundColor: c }}
                          onClick={(e) => {
                            if (selGroup.id === 'mine' && e.altKey) removeMine(c);
                            else applySwatch(c);
                          }}
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className={s.accHint}>
                    No saved colors yet — choose a color above, then use + to save it here.
                  </div>
                ))}
            </div>
          ) : swatches.length > 0 ? (
            <div className={s.swatchGrid}>
              {[...new Set(swatches.map((c) => c.toLowerCase()))].slice(0, 48).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={'Use ' + c}
                  title={c.toUpperCase()}
                  style={{ backgroundColor: c }}
                  onClick={() => applySwatch(c)}
                />
              ))}
            </div>
          ) : null}
          </div>,
          document.body
        )}
    </div>
  );
}
