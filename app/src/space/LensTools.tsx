import { useState } from 'react';
import { gesture } from '@/app/gesture';
import { modal, say } from '@/app/overlays';
import { Icon, cmd, tip } from '@/components/controls';
import { help } from '@/components/Fields';
import { paintPreview } from '@/engine/compositor';
import { clamp, rnd } from '@/model/math';
import { L, scene, setValue } from '@/state/access';
import { editor, readUI, selectLayer } from '@/state/editor';
import { begin, commit, mutate } from '@/state/history';
import { quickSelection } from '@/timeline/gestures';
import { depthInfo, depthMove, opticTools, planFocus, type Optic } from './optics';
import { paintStage } from './paint';
import { surfaceAt, type Pane } from './guides';
import { ScenePreview } from './StudioDialogs';
import { update, useWork } from './work';
import s from './Viewports.module.css';
import { Select } from '@/components/FormControls';

const prompts: Record<Optic, string> = {
  'Pick focus': 'Tap a surface for manual focus',
  'Track focus': 'Tap a prop to follow its depth',
  'Rack focus': 'Tap a surface to pull focus to it',
  'Push / pull': 'Drag a prop ↑ farther or ↓ closer',
  Measure: 'Tap a surface to read its camera depth',
};
export function closeOptics() {
  update({ optic: 'Off', scope: false });
}
export function lensMode(tool: string, blur: number) {
  const current = useWork.getState().optic;
  if (tool === 'Off' || (!tool && current !== 'Off')) return closeOptics();
  const next = opticTools.find((t) => t === tool) ?? 'Pick focus';
  update({
    optic: next,
    clean: false,
    ...(current === 'Off' ? { blur: blur > 0 ? clamp(Math.round(blur), 1, 60) : 18 } : {}),
  });
}
function Stepper({
  label,
  min,
  max,
  value,
  put,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  put: (n: number) => void;
}) {
  const [raw, type] = useState<string>();
  return (
    <label className={s.lensValue}>
      {label}
      <input
        aria-label={label}
        type="number"
        value={raw ?? value}
        min={min}
        max={max}
        step={1}
        onClick={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const val = e.currentTarget.value;
          type(val);
          if (val) put(clamp(Math.round(+val), min, max));
        }}
        onBlur={() => type(undefined)}
      />
    </label>
  );
}
export function LensRibbon({ mode, backend }: { mode: string; backend: string }) {
  const w = useWork();
  if (w.optic === 'Off') return null;
  const focus = !['Measure', 'Push / pull'].includes(w.optic);
  const rack = w.optic === 'Rack focus';
  return (
    <div className={s.lensRibbon} data-lens-tools="" data-rack={rack || undefined}>
      <Select
        className={s.fieldSelect}
        ariaLabel="Focus and depth tool"
        value={w.optic}
        onChange={(v) => update({ optic: v as Optic })}
        options={opticTools.map((t) => ({ value: t, label: t }))}
      />
      {focus && <Stepper label="Blur" value={w.blur} min={0} max={60} put={(blur) => update({ blur })} />}
      {rack && (
        <Stepper
          label="Frames"
          value={w.rackFrames}
          min={1}
          max={3600}
          put={(rackFrames) => update({ rackFrames })}
        />
      )}
      {w.optic === 'Push / pull' && (
        <button
          type="button"
          aria-pressed={w.holdSize}
          onClick={() => update({ holdSize: !w.holdSize })}
          {...tip('Keep screen size')}
        >
          <Icon name={w.holdSize ? 'Lock' : 'LockOpen'} size={13} />
          Hold size
        </button>
      )}
      {focus && mode !== 'Cinematic' && !backend.includes('CPU') && (
        <button
          className={s.enableDof}
          type="button"
          {...cmd('space-lens-cinema')}
          {...tip('Enable Cinematic to see depth of field')}
        >
          <Icon name="Sparkles" size={13} />
          <span>Cinematic</span>
        </button>
      )}
      <span className={s.prompt}>{prompts[w.optic]}</span>
      <span className="flex" />
      {!backend.includes('CPU') && (
        <button
          type="button"
          aria-pressed={w.scope}
          onClick={() => update({ scope: !w.scope })}
          {...tip('Depth scope · 3D surfaces only')}
        >
          <Icon name="ScanLine" size={15} />
          <span>Depth</span>
        </button>
      )}
      <button type="button" onClick={closeOptics} {...tip('Close focus tools|Esc')}>
        <Icon name="X" size={15} />
      </button>
    </div>
  );
}
export function toolPrompt(t: Optic) {
  return prompts[t];
}
const buffers = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
export function drawScope(canvas: HTMLCanvasElement, c: CanvasRenderingContext2D, p: Pane) {
  let buf = buffers.get(canvas);
  if (!buf) {
    buf = document.createElement('canvas');
    buffers.set(canvas, buf);
  }
  const scale = Math.min(1.5, devicePixelRatio || 1),
    w = Math.max(4, Math.round(p.w * scale)),
    h = Math.max(4, Math.round(p.h * scale));
  if (buf.width !== w) buf.width = w;
  if (buf.height !== h) buf.height = h;
  paintStage(buf, p.stage, p.stage.camera, undefined, false, false, true);
  c.drawImage(buf, p.x, p.y, p.w, p.h);
}
type Pt = { x: number; y: number };
function report(canvas: HTMLCanvasElement, value: string) {
  const hud = canvas.parentElement?.querySelector<HTMLElement>('[data-readout]');
  if (hud) hud.textContent = value;
}
function message(err: unknown) {
  say(err instanceof Error ? err.message : 'Choose another surface.', 'Info');
}
export function hoverOptics(canvas: HTMLCanvasElement, p: Pane, point: Pt) {
  const hit = surfaceAt(p, point, true);
  if (!hit) return report(canvas, '');
  const info = depthInfo(p.stage, hit.id, hit.point);
  const diff =
    Math.abs(info.delta) < 0.5
      ? 'In focus'
      : Math.round(Math.abs(info.delta)) + ' px ' + (info.delta > 0 ? 'beyond' : 'nearer');
  report(canvas, `${info.name}  ·  ${Math.round(info.depth)} px  ·  ${diff}`);
}
/** Only pointer-up counts as a focus tap. Starting a pinch cancels this
 * handler without changing focus, selection or the undo stack. */
export function touchOptics(e: PointerEvent, canvas: HTMLCanvasElement, p: Pane, pt: Pt) {
  const { optic, holdSize, blur, rackFrames, increment, snap } = useWork.getState();
  if (optic === 'Off') return;
  const hit = surfaceAt(p, pt, true),
    sc = scene(),
    f = readUI().frame;
  if (!hit) {
    return gesture(
      e,
      () => {},
      (moved) => {
        if (!moved) say('Choose a visible 3D surface or card.', 'Info');
      }
    );
  }
  const { id, point } = hit;
  if (optic === 'Push / pull') {
    const l = L(id);
    if (!l) return say('Move generated props with their graph nodes.', 'Info');
    try {
      const drag = depthMove(sc, p.stage, l, f, holdSize);
      selectLayer(id);
      quickSelection();
      gesture(
        e,
        (_dx, dy, ev, first) => {
          if (first) begin();
          const amount = clamp(-dy * (ev.altKey ? 0.0011 : 0.006), -3.4, 3.4);
          let delta = drag.start * (Math.exp(amount) - 1);
          const quant = ev.shiftKey !== snap;
          if (quant) delta = Math.round(delta / increment) * increment;
          const { values, depth } = drag.sample(drag.start + delta);
          for (const [k, v] of Object.entries(values)) setValue(l, k, v);
          report(
            canvas,
            'Depth ' + rnd(depth, 1) + ' px' + (holdSize ? ' · Size held' : '') + (quant ? ' · Snap' : '')
          );
          paintPreview(true);
        },
        (moved) => {
          report(canvas, '');
          if (moved) commit();
          else say('Drag up to push away, down to pull closer.', 'Move3d');
        },
        'ns-resize'
      );
    } catch (error) {
      message(error);
    }
    return;
  }
  gesture(
    e,
    () => {},
    (moved, end) => {
      if (
        moved ||
        end.type === 'pointercancel' ||
        sc !== scene() ||
        (!editor().playing && readUI().frame !== f)
      )
        return;
      try {
        if (optic === 'Measure') {
          const { name, depth, delta } = depthInfo(p.stage, id, point);
          report(canvas, `${name} · ${rnd(depth, 1)} px · Δ ${rnd(delta, 1)}`);
          say('Scene XYZ · ' + [point.x, -point.y, -point.z].map((x) => rnd(x, 1)).join('   '), 'Ruler');
          return;
        }
        const plan = planFocus(sc, p.stage, {
          mode: optic,
          frame: f,
          point,
          id,
          blur,
          length: rackFrames,
          auto: readUI().auto,
        });
        const text =
          optic === 'Rack focus'
            ? `Focus F ${f} → ${plan.last}`
            : optic === 'Track focus'
              ? 'Tracking ' + plan.name
              : 'Manual focus';
        function apply() {
          if (scene() !== sc || (!editor().playing && readUI().frame !== f)) return;
          mutate(
            () => {
              sc.layers = plan.doc.layers;
              selectLayer(plan.camera.id);
            },
            `${text} · ${Math.round(plan.distance)} px`
          );
          report(canvas, '');
        }
        if (plan.notes.length) {
          modal(
            'Focus on ' + plan.name,
            <>
              <ScenePreview
                sc={plan.doc}
                frame={plan.last}
                caption={`${text} · ${Math.round(plan.distance)} px`}
              />
              {plan.notes.map((n) => (
                <div key={n}>{help(n)}</div>
              ))}
            </>,
            { keepPlaying: true, icon: 'Focus', ok: 'Apply focus', width: 466, submit: apply }
          );
        } else apply();
      } catch (error) {
        message(error);
      }
    },
    'crosshair',
    e.pointerType === 'touch' ? 10 : 5
  );
}
