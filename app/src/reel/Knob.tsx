import { LiveNumber, useParameter } from '@/components/LiveFields';
import { tip, styleVars } from '@/components/controls';
import { gesture } from '@/app/gesture';
import { settings } from '@/studio/settings';
import { rnd, clamp } from '@/model/math';
import type { Dial } from './specs';
import s from './ChannelRack.module.css';
export function Knob({
  label,
  spec,
  value,
  set,
  small,
  tone,
  disabled,
}: {
  label: string;
  spec: Dial;
  value: number;
  set: (n: number) => void;
  small?: boolean;
  tone?: string;
  disabled?: boolean;
}) {
  const edit = useParameter();
  const [name, min, max, base, unit = '', step = 1] = spec;
  const val = value;
  const fix = (v: number) => clamp(rnd(Math.round(v / step) * step, 3), min, max);
  const commit = (v: number) => {
    if (fix(v) !== value) set(fix(v));
  };
  return (
    <div
      className={s.pot}
      data-small={!!small}
      data-disabled={!!disabled}
      style={styleVars({
        ...(tone ? { '--tone': tone } : {}),
        '--amount': (270 * (val - min)) / (max - min) + 'deg',
      })}
    >
      {!small && <span>{name}</span>}
      <button
        type="button"
        disabled={disabled}
        role="slider"
        aria-valuenow={val}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={`${val} ${unit}`}
        {...tip(`${label} · ${val}${unit}|Drag · Shift fine · Double-click reset`)}
        aria-label={label}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && edit.open) {
            e.preventDefault();
            e.stopPropagation();
            edit.cancel();
          } else if (e.key === 'Home') {
            e.preventDefault();
            e.stopPropagation();
            commit(base);
          } else if (e.key.startsWith('Arrow')) {
            e.preventDefault();
            e.stopPropagation();
            edit.preview(() => commit(val + step * (['ArrowLeft', 'ArrowDown'].includes(e.key) ? -1 : 1)));
          }
        }}
        onKeyUp={(e) => {
          if (e.key.startsWith('Arrow')) edit.finish();
        }}
        onBlur={edit.finish}
        onDoubleClick={() => commit(base)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.preventDefault();
          let last = val;
          gesture(
            e.nativeEvent,
            (dx, dy, ev) => {
              const speed = ev.shiftKey
                ? 0.1
                : settings().knobs === 'Fine'
                  ? 0.5
                  : settings().knobs === 'Fast'
                    ? 1.7
                    : 1;
              last = fix(val + ((dx - dy) * (max - min) * speed) / 155);
              if (last !== val || edit.open) edit.preview(() => set(last));
            },
            edit.finish,
            'ns-resize',
            2,
            edit.cancel
          );
        }}
      >
        <i>
          <b />
        </i>
      </button>
      {!small && (
        <label>
          <LiveNumber
            type="text"
            disabled={disabled}
            inputMode="decimal"
            aria-label={label + ' value'}
            value={val}
            normalize={fix}
            set={set}
            arrows={step}
          />
          {unit}
        </label>
      )}
    </div>
  );
}
