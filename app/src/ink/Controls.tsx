import { LiveColor, LiveNumber, LiveHex, useRange } from '@/components/LiveFields';
import { useContext, createContext } from 'react';
import { clamp, rnd } from '@/model/math';
import { patchUI, readUI, useEditor } from '@/state/editor';
import { Icon, cx, tip } from '@/components/controls';
import { measures, options, type Setting } from './figures';
import {
  brushTips,
  editTools,
  initial,
  isBrush,
  isFigure,
  isSolid,
  isSweep,
  tools,
  type Figure,
  type InkTool,
  type Preferences,
  type Tip,
} from './tools';
import type { Form } from './types';
import s from './Ink.module.css';

export const adjust = (patch: Partial<Preferences>) =>
  patchUI({ options2: { ...readUI().options2, ...patch } });
export function Glyph({ id, size = 19 }: { id: InkTool; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      width={size}
      height={size}
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <path d={tools[id].glyph} />
    </svg>
  );
}
export const Sliders = createContext(false);
export function NumberBox({
  label,
  value,
  onSet,
  min = 0,
  max = 1000,
  step = 1,
  unit = '',
  tight = false,
  slide = true,
}: {
  label: string;
  value: number;
  onSet: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  tight?: boolean;
  slide?: boolean;
}) {
  const live = useContext(Sliders) && slide && !tight;
  const scale = max >= 300 && min >= 0 && max - min >= 300;
  const progress = clamp((value - min) / (max - min), 0, 1);
  const fraction = scale ? Math.pow(progress, 1 / (max >= 1000 ? 3 : 2)) : progress;
  const slider = useRange(value, onSet, {
    slider: Math.round(fraction * 1000),
    convert: (raw) => {
      const delta = raw / 1000;
      const n = min + (max - min) * (scale ? delta ** (max >= 1000 ? 3 : 2) : delta);
      return clamp(rnd(min + Math.round((n - min) / step) * step, 4), min, max);
    },
  });
  return (
    <div className={cx(s.field, tight && s.tight, live && s.live)}>
      {!tight && <span>{label}</span>}
      {live && (
        <input
          aria-label={label + ' slider'}
          aria-valuetext={value + unit}
          min={0}
          max={1000}
          step={1}
          type="range"
          {...slider}
          style={{
            backgroundImage: `linear-gradient(90deg,var(--accent) ${fraction * 100}%,#424651 ${fraction * 100}%)`,
          }}
          onKeyDown={(e) => {
            if (!e.key.startsWith('Arrow')) slider.onKeyDown?.(e);
            else {
              e.preventDefault();
              e.stopPropagation();
              onSet(
                clamp(
                  rnd(
                    value +
                      step *
                        (e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1) *
                        (e.shiftKey ? 10 : 1),
                    4
                  ),
                  min,
                  max
                )
              );
            }
          }}
        />
      )}
      <div>
        <LiveNumber
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={rnd(value, 3)}
          normalize={(n) => (step === 1 ? Math.round(n) : rnd(n, 4))}
          set={onSet}
        />
        {unit && <small>{unit}</small>}
      </div>
    </div>
  );
}
export function ToggleBox({
  label,
  value,
  change,
}: {
  label: string;
  value: boolean;
  change: (v: boolean) => void;
}) {
  return (
    <label className={s.toggle}>
      <input type="checkbox" checked={value} aria-label={label} onChange={(e) => change(e.target.checked)} />
      {label}
    </label>
  );
}
export function ColorField({
  label,
  color,
  onSet,
}: {
  label: string;
  color: string;
  onSet: (color: string) => void;
}) {
  const live = useContext(Sliders);
  return (
    <div className={s.color}>
      <span>{label}</span>
      <div>
        <LiveColor className="swatch" aria-label={label} value={color} set={(hex) => onSet(hex)} />
        {live ? (
          <LiveHex value={color} className={s.hex} label={label + ' hex'} set={onSet} />
        ) : (
          <span>{color}</span>
        )}
      </div>
    </div>
  );
}
export function Preset({ value, onSet }: { value: Tip; onSet: (k: Tip) => void }) {
  return (
    <div className={s.presets} aria-label="Brush tip" role="group">
      {brushTips.map((k, i) => (
        <button
          type="button"
          key={k}
          {...tip(k + ' brush')}
          aria-pressed={value === k}
          onClick={() => onSet(k)}
        >
          <svg width="41" height="18" viewBox="0 0 41 18" fill="currentColor" aria-hidden="true">
            <path
              d={
                [
                  'M4 11Q17 1 36 5Q41 8 36 12Q21 8 7 16Q1 16 4 11',
                  'M1 15Q18 -4 40 10C20 5 18 17 1 15',
                  'M3 16 10 5Q25 0 39 7L32 14Q17 7 3 16',
                  'M4 12Q17 1 38 5L38 7Q20 3 4 13 M2 16Q17 3 38 8V10Q18 6 2 17 M9 15Q17 9 34 11V13Q17 11 9 16',
                ][i]
              }
            />
          </svg>
          {k}
        </button>
      ))}
    </div>
  );
}
export function FormControls({
  type,
  data,
  edit,
}: {
  type: Figure;
  data: Partial<Form>;
  edit: (delta: Partial<Pick<Form, Setting | 'clockwise'>>) => void;
}) {
  return (
    <>
      {options[type].map((k) => {
        const [label, a, b, step] = measures[k];
        return (
          <NumberBox
            key={k}
            label={label}
            min={a}
            max={b}
            step={step ?? 1}
            value={data[k] ?? initial[k]}
            onSet={(n) => edit({ [k]: n })}
          />
        );
      })}
      {type === 'spiral' && (
        <ToggleBox
          label="Clockwise"
          value={data.clockwise ?? true}
          change={(clockwise) => edit({ clockwise })}
        />
      )}
    </>
  );
}
export function ToolOptions({ tool: t }: { tool: InkTool }) {
  const opts = useEditor((st) => st.ui.options2),
    ink = useEditor((st) => st.ui.ink),
    pen = useEditor((st) => st.ui.pen),
    alpha = useEditor((st) => st.ui.brushOpacity),
    pixel = useEditor((st) => st.ui.drawAs === 'pixel');
  const solid = isSolid(t) || t === 'shaper';
  return (
    <div className={s.options}>
      {t === 'paintbrush' && (
        <div className={s.pair}>
          {(['vector', 'pixel'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={pixel === (mode === 'pixel')}
              onClick={() => patchUI({ drawAs: mode, artMode: mode })}
            >
              <Icon name={mode === 'vector' ? 'PenTool' : 'Brush'} size={14} />
              {mode === 'vector' ? 'Vector path' : 'Pixel paint'}
            </button>
          ))}
        </div>
      )}
      {t === 'paintbrush' && <Preset value={opts.profile} onSet={(profile) => adjust({ profile })} />}
      {isFigure(t) && <FormControls type={t} data={opts} edit={adjust} />}
      {isSweep(t) && (
        <NumberBox
          label="Brush radius"
          min={2}
          max={180}
          value={opts.reach}
          unit="px"
          onSet={(reach) => adjust({ reach })}
        />
      )}
      {t === 'smooth' && (
        <NumberBox
          label="Strength"
          min={1}
          max={100}
          value={opts.intensity}
          unit="%"
          onSet={(intensity) => adjust({ intensity })}
        />
      )}
      {!editTools.has(t) && (
        <>
          <ColorField
            label={solid ? 'Shape color' : 'Ink color'}
            color={ink}
            onSet={(ink) => patchUI({ ink })}
          />
          {solid && (
            <div className={s.pair}>
              <ToggleBox label="Fill" value={opts.solid} change={(solid) => adjust({ solid })} />
              <ToggleBox
                label="Outline"
                value={!opts.solid || opts.outline}
                change={(outline) => adjust({ outline, solid: !outline || opts.solid })}
              />
            </div>
          )}
          {solid && opts.solid && opts.outline && (
            <ColorField label="Outline color" color={opts.edge} onSet={(edge) => adjust({ edge })} />
          )}
          {isBrush(t) ? (
            <NumberBox
              label="Brush size"
              min={1}
              max={500}
              value={pen}
              unit="px"
              onSet={(pen) => patchUI({ pen })}
            />
          ) : (
            t !== 'flare' &&
            (!solid || opts.outline || !opts.solid) && (
              <NumberBox
                label="Line width"
                min={0.1}
                step={0.1}
                max={500}
                value={opts.weight}
                unit="px"
                onSet={(weight) => adjust({ weight })}
              />
            )
          )}
          {(t === 'pencil' || t === 'paintbrush') && (
            <NumberBox
              label="Smoothing"
              max={100}
              unit="%"
              value={opts.smoothing}
              onSet={(smoothing) => adjust({ smoothing })}
            />
          )}
          <NumberBox
            label="Opacity"
            min={1}
            max={100}
            unit="%"
            value={alpha}
            onSet={(brushOpacity) => patchUI({ brushOpacity })}
          />
          <p>New strokes only. Edit existing artwork in Drawing.</p>
        </>
      )}
    </div>
  );
}
