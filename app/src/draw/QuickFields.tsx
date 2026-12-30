import { LiveColor, LiveNumber, useAdjustment } from '@/components/LiveFields';
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, type PointerEvent } from 'react';
import { gesture } from '@/app/gesture';
import { silhouettes } from '@/art/types';
import { Icon, cx, tip } from '@/components/controls';
import { paintOverlay } from '@/engine/compositor';
import { clamp, rnd } from '@/model/math';
import type { Tool } from '@/model/types';
import { patchUI, readUI, selectScene, useEditor } from '@/state/editor';
import { fieldSpec, setQuick, type Key } from './quick';
import s from './QuickBar.module.css';
import { Select } from '@/components/FormControls';
import { brushOptions, nibOptions, type Nib } from '@/components/Pickers';
import type { Tip } from '@/ink/tools';

/** A single row sized by the canvas panel rather than the browser. Arrow
 * buttons page by whole fields. Swiping and tabbing use native scrolling. */
export function Strip({ children }: { children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null),
    track = useRef<HTMLDivElement>(null);
  const [edges, set] = useState(0);
  // Hide partial fields at rest. Keep native scrolling (and therefore
  // tab reachability) instead of unmounting inputs at breakpoints.
  const measure = useCallback(() => {
    const b = viewport.current!,
      row = track.current!;
    const x = b.scrollLeft,
      w = b.clientWidth,
      back = x > 1,
      more = b.scrollWidth - x > w + 1;
    set((back ? 1 : 0) + (more ? 2 : 0));
    const items = Array.from(row.children) as HTMLElement[];
    const first = items.find((el) => el.offsetLeft >= x + (back ? 15 : -1));
    let end = w;
    if (more && first) {
      const last = items.filter((el) => el.offsetLeft + el.offsetWidth <= x + w - 16).at(-1);
      if (last && last.offsetLeft >= first.offsetLeft) end = last.offsetLeft + last.offsetWidth - x + 2;
    }
    const start =
      first && back && first.offsetLeft + first.offsetWidth <= x + w - (more ? 15 : -1)
        ? first.offsetLeft - x - 2
        : 0;
    const cut = Math.max(0, w - end);
    b.style.clipPath = `inset(0 ${cut}px 0 ${Math.max(0, start)}px)`;
    b.parentElement!.style.setProperty('--inset', Math.max(0, cut - 18) + 'px');
  }, []);
  useLayoutEffect(() => {
    const b = viewport.current!,
      row = track.current!;
    const reveal = (e: FocusEvent) => {
      const el = (e.target as Element).closest<HTMLElement>('[data-quick]');
      if (!el) return;
      const x = el.offsetLeft - b.scrollLeft;
      if (x < 16 || x + el.offsetWidth > b.clientWidth - 16) b.scrollLeft = el.offsetLeft - 18;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(b);
    observer.observe(row);
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || b.scrollWidth <= b.clientWidth + 1) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        b.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 20 : 1);
      }
    };
    b.addEventListener('wheel', wheel, { passive: false });
    b.addEventListener('scroll', measure);
    b.addEventListener('focusin', reveal);
    return () => {
      observer.disconnect();
      b.removeEventListener('wheel', wheel);
      b.removeEventListener('scroll', measure);
      b.removeEventListener('focusin', reveal);
    };
  }, [measure]);
  function page(forward: boolean) {
    const b = viewport.current!,
      row = track.current!;
    const left = b.scrollLeft,
      w = b.clientWidth,
      items = Array.from(row.children) as HTMLElement[];
    const offset = forward
      ? items.find((el) => el.offsetLeft + el.offsetWidth > left + w - 19 && el.offsetLeft > left + 21)
          ?.offsetLeft
      : items.find((el) => el.offsetLeft > left - w + 38)?.offsetLeft;
    const next =
      offset !== undefined && (forward ? offset > left + 20 : offset < left - 2)
        ? offset - 18
        : left + (forward ? 1 : -1) * Math.max(38, w - 38);
    b.scrollLeft = forward ? Math.min(next, b.scrollWidth - w) : left < w - 20 ? 0 : Math.max(0, next);
    // A second click may arrive before the browser posts its scroll event.
    // Update the arrows and the clipped edge in this same interaction.
    measure();
  }
  return (
    <div className={s.strip} data-edges={edges}>
      <div className={s.viewport} ref={viewport}>
        <div className={s.track} ref={track}>
          {children}
        </div>
      </div>
      {edges & 1 ? (
        <button
          type="button"
          className={cx(s.page, s.back)}
          {...tip('Previous quick properties')}
          onClick={() => page(false)}
        >
          <Icon name="ChevronLeft" size={13} />
        </button>
      ) : null}
      {edges & 2 ? (
        <button
          type="button"
          className={cx(s.page, s.next)}
          {...tip('More quick properties|Swipe or scroll')}
          onClick={() => page(true)}
        >
          <Icon name="ChevronRight" size={13} />
        </button>
      ) : null}
    </div>
  );
}
interface NumberProps {
  id: string;
  label: string;
  short: string;
  value: number;
  change: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  absolute?: boolean;
  primary?: boolean;
}
export function Value({
  id,
  label,
  short,
  value,
  change,
  min,
  max,
  unit = '',
  step = 1,
  absolute = false,
  primary = false,
}: NumberProps) {
  const input = useRef<HTMLInputElement>(null),
    drag = useAdjustment(value, change, absolute);
  const next = (v: number) => clamp(step === 1 ? Math.round(v) : rnd(v, 3), min, max);
  const scrub = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    input.current?.blur();
    const pace = e.shiftKey ? 10 : e.altKey ? 0.2 : 1;
    let current = value;
    gesture(
      e.nativeEvent,
      (dx) => {
        const n = next(value + Math.round((dx * pace) / 2) * step);
        if (n === current) return;
        current = n;
        drag.update(n);
      },
      (moved) => {
        if (!moved) {
          input.current?.focus();
          return;
        }
        drag.settle(true);
      },
      'ew-resize',
      2,
      () => drag.settle(false)
    );
  };
  const text = String(rnd(value, 3));
  return (
    <div data-quick={id} className={s.number}>
      <span
        className={s.scrub}
        aria-hidden="true"
        data-tip={label + '|Drag to adjust · Shift faster · Alt finer'}
        onPointerDown={scrub}
      >
        {short}
      </span>
      <LiveNumber
        inputRef={input}
        type={primary ? 'number' : 'text'}
        inputMode="decimal"
        role="spinbutton"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        min={min}
        max={max}
        step={step}
        value={value}
        display={text}
        normalize={next}
        set={change}
        absolute={absolute}
        arrows={step}
        shiftScale={10}
        style={{ width: `${Math.max(3, Math.min(7, text.length)) + 0.25}ch` }}
      />
      {unit && <small>{unit}</small>}
    </div>
  );
}
export function Flag({
  id,
  label,
  short,
  active,
  click,
  icon,
}: {
  id: string;
  label: string;
  short: string;
  active: boolean;
  click: () => void;
  icon?: string;
}) {
  return (
    <button
      type="button"
      data-quick={id}
      className={s.flag}
      aria-pressed={active}
      {...tip(label)}
      onClick={click}
    >
      {icon ? <Icon name={icon} size={13} /> : <i />}
      {short}
    </button>
  );
}
const glyphs: Partial<Record<Key, string>> = {
  snapNearby: 'Magnet',
  snapPoints: 'Grid2x2',
  lockAlpha: 'Lock',
  feedback: 'Ruler',
  solid: 'PaintBucket',
  outline: 'PenLine',
};
export function Field({ name, tool, value }: { name: Key; tool: Tool; value: number | boolean | string }) {
  const { label, short, unit, min, max, step, choices } = fieldSpec(name, tool);
  const saved = useEditor((st) => (name === 'symbol' ? selectScene(st).desk?.symbols : undefined));
  const update = (v: string | number | boolean) => {
    patchUI(setQuick(readUI(), name, v));
    if (
      [
        'ink',
        'snapPoints',
        'snapStep',
        'mirror',
        'showMarks',
        'showMask',
        'pickRange',
        'plane',
        'feedback',
      ].includes(name)
    )
      paintOverlay();
  };
  if (name === 'ink' || name === 'edge')
    return (
      <LiveColor
        className="swatch"
        data-quick={name}

        value={String(value)}
        aria-label={label}
        data-tip={label}
        set={(hex) => update(hex)}
      />
    );
  if (name === 'secondary')
    return (
      <button
        data-quick={name}
        className={s.second}
        type="button"
        {...tip(label)}
        onClick={() => {
          const ui = readUI();
          patchUI({ ink: ui.art.secondary, art: { ...ui.art, secondary: ui.ink } });
          paintOverlay();
        }}
      >
        <i style={{ background: String(value) }} />
        <Icon name="ArrowLeftRight" size={13} />
      </button>
    );
  if (typeof value === 'boolean')
    return (
      <Flag
        id={name}
        label={label}
        short={short}
        active={value}
        icon={glyphs[name]}
        click={() => update(!value)}
      />
    );
  if (typeof value === 'number' && name !== 'sampleSize')
    return (
      <Value
        {...{ label, short, value, min, max, step, unit }}
        id={name}
        change={update}
        primary={['pen', 'radius', 'reach', 'weight'].includes(name)}
      />
    );
  const list =
    name === 'sampleSize'
      ? ['1', '3', '5', '9', '15']
      : name === 'symbol'
        ? Array.from(new Set([...silhouettes, ...(saved ?? []).map((x) => x.name), String(value)]))
        : choices;
  if (!list) return null;
  const display = (v: string) => (name === 'sampleSize' ? `${v} × ${v}` : v);
  return (
    <label className={s.choice} data-quick={name} data-tip={label}>
      {[
        'aspect',
        'response',
        'minimum',
        'pressureCurve',
        'mirror',
        'plane',
        'maskMode',
        'match',
        'fill',
        'series',
        'tone',
        'sampleSize',
      ].includes(name) && <small>{short}</small>}
      <Select
        className={s.fieldSelect}
        ariaLabel={label}
        value={String(value)}
        onChange={(v) => update(name === 'sampleSize' ? Number(v) : v)}
        options={
          name === 'profile'
            ? brushOptions(list as Tip[])
            : name === 'nib'
              ? nibOptions(list as Nib[])
              : list.map((k) => ({ value: k, label: display(k) }))
        }
      />
    </label>
  );
}
