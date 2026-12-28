import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, cx, styleVars, tip } from '@/components/controls';
import { clamp, pad } from '@/model/math';
import type { Scene } from '@/model/types';
import { clock } from '@/state/access';
import type { SavedAngle, RouteSpec } from './angles';
import type { Cut } from './editorial';
import { Proof } from './DirectorProof';
import s from './Director.module.css';
import { Range, Select } from '@/components/FormControls';

export function Action({
  icon,
  children,
  label,
  disabled,
  onClick,
  lit = false,
}: {
  icon?: string;
  children?: ReactNode;
  label?: string;
  disabled?: boolean;
  onClick: () => void;
  lit?: boolean;
}) {
  return (
    <button
      type="button"
      className={cx(s.action, lit && s.lit, !children && s.square)}
      onClick={onClick}
      disabled={disabled}
      {...(label ? tip(label) : {})}
    >
      {icon && <Icon name={icon} size={15} />}
      {children}
    </button>
  );
}
export function Hint({ children, warning = false }: { children: ReactNode; warning?: boolean }) {
  return (
    <div className={cx(s.hint, warning && s.warn)} role={warning ? 'alert' : undefined}>
      <Icon name={warning ? 'CircleAlert' : 'Info'} size={14} />
      <span>{children}</span>
    </div>
  );
}
export function Choice({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: string;
  options: readonly string[];
  change: (v: string) => void;
}) {
  return (
    <label className={s.field}>
      {label}
      <Select
        className={s.fieldSelect}
        ariaLabel={label}
        value={value}
        onChange={change}
        options={options.map((x) => ({ value: x, label: x }))}
      />
    </label>
  );
}
export function NumberBox({
  label,
  value,
  min,
  max,
  change,
  compact = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  change: (v: number) => void;
  compact?: boolean;
}) {
  const [writing, type] = useState<string>();
  const put = (x: number) => {
    const v = clamp(Math.round(x), min, max);
    if (v !== value) change(v);
  };
  return (
    <label className={compact ? s.number : s.field}>
      {compact ? 'F' : label}
      <input
        aria-label={label}
        type="number"
        step={1}
        min={min}
        max={max}
        value={writing ?? value}
        onClick={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const text = e.currentTarget.value;
          type(text);
          if (text !== '' && +text >= min && +text <= max) put(+text);
        }}
        onBlur={() => {
          if (writing) put(+writing);
          type(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}
export function Interval({
  sc,
  cut,
  settings,
  change,
  step = true,
}: {
  sc: Scene;
  cut?: Cut;
  settings: RouteSpec;
  change: (patch: Partial<RouteSpec>) => void;
  step?: boolean;
}) {
  const { a, b } = settings;
  return (
    <>
      <div className={s.split}>
        <strong>Frame range</strong>
        <span>
          {b - a}f · {((b - a) / sc.fps).toFixed(2)}s
        </span>
      </div>
      <div className={s.row}>
        <NumberBox
          label="First frame"
          value={a}
          min={0}
          max={sc.n - 1}
          change={(x) => change({ a: x, b: Math.max(x + 1, b) })}
        />
        <NumberBox
          label="Last frame"
          value={b - 1}
          min={a}
          max={sc.n - 1}
          change={(x) => change({ b: x + 1 })}
        />
        {step && (
          <NumberBox
            label="Key step"
            min={1}
            max={sc.n}
            value={settings.step}
            change={(x) => change({ step: x })}
          />
        )}
      </div>
      <div className={s.chips}>
        <Action disabled={!cut} onClick={() => cut && change({ a: cut.a, b: cut.b })}>
          This shot
        </Action>
        <Action onClick={() => change({ a: sc.work[0], b: sc.work[1] })}>Work area</Action>
        <Action onClick={() => change({ a: 0, b: sc.n })}>All</Action>
      </div>
    </>
  );
}

export const Reel = memo(function Reel({
  sc,
  cuts,
  views,
  stops,
  selected,
  onSelect,
}: {
  sc: Scene;
  cuts?: Cut[];
  views?: SavedAngle[];
  stops?: number[];
  selected: number;
  onSelect: (i: number) => void;
}) {
  const reel = useRef<HTMLDivElement>(null);
  const n = views?.length ?? cuts?.length ?? 0;
  useEffect(() => {
    const el = reel.current,
      card = el?.children[selected] as HTMLElement | undefined;
    if (el && card) {
      if (card.offsetLeft < el.scrollLeft) el.scrollLeft = Math.max(0, card.offsetLeft - 5);
      if (card.offsetLeft + card.offsetWidth > el.scrollLeft + el.clientWidth)
        el.scrollLeft = card.offsetLeft + card.offsetWidth - el.clientWidth + 5;
    }
  }, [selected, n]);
  if (!n) return null;
  const shift = (d: number) =>
    reel.current?.scrollBy({ left: d * Math.max(155, reel.current.clientWidth * 0.7), behavior: 'smooth' });
  return (
    <div className={s.reelArea}>
      <div className={s.split}>
        <strong>
          {stops ? 'Path stops' : views ? 'Saved views' : 'Output order'} <span>· {n}</span>
        </strong>
        {n > 1 && (
          <div className={s.stripArrows}>
            <button type="button" {...tip('Scroll filmstrip left')} onClick={() => shift(-1)}>
              <Icon name="ChevronLeft" size={15} />
            </button>
            <button type="button" {...tip('Scroll filmstrip right')} onClick={() => shift(1)}>
              <Icon name="ChevronRight" size={15} />
            </button>
          </div>
        )}
      </div>
      <div ref={reel} className={cx(s.reel, 'scroll')} data-reel={views ? 'views' : 'shots'}>
        {Array.from({ length: n }, (_, i) => {
          const view = views?.[i],
            cut = cuts?.[i],
            title = view?.name || cut?.name || 'View';
          const frame = clamp(
            stops?.[i] ?? view?.frame ?? Math.floor((cut!.a + cut!.b - 1) / 2),
            0,
            sc.n - 1
          );
          return (
            <button
              type="button"
              key={(view?.id ?? cut?.id) + ':' + i}
              aria-pressed={i === selected}
              data-shot-index={i}
              className={s.card}
              style={styleVars({ '--tint': cut?.color || '#ada3fa' })}
              onClick={() => onSelect(i)}
            >
              <div className={s.poster}>
                <Proof
                  sc={sc}
                  frame={frame}
                  view={stops ? undefined : view}
                  small
                  label={title + ' thumbnail'}
                />
                <i>{pad(i + 1)}</i>
                {cut?.locked && (
                  <b>
                    <Icon name="Lock" size={11} />
                  </b>
                )}
              </div>
              <div className={s.cardLabel}>
                <i />
                <strong>{title}</strong>
              </div>
              <small>
                {cut ? (
                  <>
                    F {cut.a}–{cut.b - 1}
                    <span>{cut.b - cut.a}f</span>
                  </>
                ) : (
                  <>
                    {view?.projection === 'Orthographic' ? 'Ortho' : Math.round(view!.v.lens) + ' mm'}
                    <span>F {frame}</span>
                  </>
                )}
              </small>
            </button>
          );
        })}
      </div>
    </div>
  );
});

export function Transport({
  sc,
  frame,
  cuts,
  go,
  playing,
  toggle,
  a,
  b,
  loop,
  repeat,
  loopTitle,
}: {
  loop: boolean;
  repeat: () => void;
  loopTitle: string;
  sc: Scene;
  frame: number;
  cuts?: Cut[];
  go: (f: number) => void;
  playing: boolean;
  toggle: () => void;
  a: number;
  b: number;
}) {
  const n = sc.n,
    edges = cuts?.map((c) => c.a) ?? [];
  return (
    <>
      <div className={s.track}>
        <div className={s.rail}>
          {cuts?.map((cut, i) => (
            <div
              key={i}
              style={{
                width: ((cut.b - cut.a) * 100) / n + '%',
                background: cut.color,
                opacity: frame >= cut.a && frame < cut.b ? 0.9 : 0.46,
              }}
            />
          ))}
          <b style={{ left: (100 * a) / n + '%', width: (100 * (b - a)) / n + '%' }} />
          <i style={{ left: ((frame + 0.5) * 100) / n + '%' }} />
        </div>
        <Range
          className={s.fieldRange}
          ariaLabel="Review frame"
          min={0}
          max={n - 1}
          value={frame}
          step={1}
          onChange={go}
        />
      </div>
      <div className={s.transport}>
        <div className={s.playback}>
          <button
            type="button"
            {...tip('Previous shot')}
            disabled={frame === 0}
            onClick={() => go(edges.filter((e) => e < frame).at(-1) ?? 0)}
          >
            <Icon name="SkipBack" size={14} />
          </button>
          <button type="button" {...tip('Previous frame|←')} disabled={!frame} onClick={() => go(frame - 1)}>
            <Icon name="StepBack" size={14} />
          </button>
          <button
            type="button"
            className={s.play}
            {...tip(playing ? 'Pause review|Space' : 'Play review|Space')}
            disabled={b - a <= 1}
            onClick={toggle}
          >
            <Icon name={playing ? 'Pause' : 'Play'} size={16} />
          </button>
          <button
            type="button"
            {...tip('Next frame|→')}
            disabled={frame >= n - 1}
            onClick={() => go(frame + 1)}
          >
            <Icon name="StepForward" size={14} />
          </button>
          <button
            type="button"
            {...tip('Next shot')}
            disabled={frame >= n - 1}
            onClick={() => go(edges.find((e) => e > frame) ?? n - 1)}
          >
            <Icon name="SkipForward" size={14} />
          </button>
          <button type="button" aria-pressed={loop} {...tip(loopTitle)} onClick={repeat}>
            <Icon name="Repeat" size={14} />
          </button>
        </div>
        <code>{clock(frame, sc)}</code>
        <NumberBox compact label="Review frame number" min={0} max={n - 1} value={frame} change={go} />
      </div>
    </>
  );
}
