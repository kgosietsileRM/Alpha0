import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { makeCanvas } from '@/app/dom';
import { gesture } from '@/app/gesture';
import { Icon, styleVars, tip } from '@/components/controls';
import { combineEffect, effectPreviewMotion, paintEffectInput } from '@/engine/compositor';
import { clamp } from '@/model/math';
import { processPixels } from '@/reel/grade';
import { watchSample } from '@/reel/players';
import type { Settings } from '@/reel/types';
import { pass } from '@/reel/specs';
import { scene } from '@/state/access';
import { useEditor } from '@/state/editor';
import { pictureTools, type LensKind } from './catalog';
import type { Binding } from './binding';
import s from './PictureProof.module.css';
import { Range } from '@/components/FormControls';

// An optional transparent calibration card for empty sockets or an out-of-range clip.
function card(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d')!,
    w = c.width,
    h = c.height,
    size = Math.min(w, h);
  ctx.translate(w / 2, h / 2);
  ctx.scale(size / 400, size / 400);
  ctx.rotate(-0.25);
  const g = ctx.createLinearGradient(-130, -110, 120, 100);
  g.addColorStop(0, '#fff6a7');
  g.addColorStop(0.36, '#ff8c5b');
  g.addColorStop(1, '#bd255c');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(-14, 0, 140, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#8fefd7';
  ctx.beginPath();
  ctx.ellipse(0, 0, 187, 66, -0.46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(146, -91, 19, 0, Math.PI * 2);
  ctx.fillStyle = '#99fbea';
  ctx.fill();
  ctx.font = '900 167px sans-serif';
  ctx.fillStyle = '#201a32';
  ctx.textAlign = 'center';
  ctx.fillText('K', -18, 60);
  ctx.translate(7, -6);
  ctx.fillStyle = '#fffbe9';
  ctx.fillText('K', -18, 60);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
interface Props {
  binding: Binding;
  kind: LensKind;
  values: Settings;
  preview: (v?: Settings) => void;
  apply: (v: Settings) => void;
}
export function PictureProof({ binding, kind, values, preview, apply }: Props) {
  const [mode, show] = useState('After'),
    [split, slide] = useState(50),
    [demo, test] = useState(false),
    [missing, warn] = useState(false);
  const dry = useRef<HTMLCanvasElement>(null),
    wet = useRef<HTMLCanvasElement>(null),
    surface = useRef<HTMLDivElement>(null);
  const f = useEditor((a) => a.ui.frame),
    project = useEditor((a) => a.project);
  const { source, blend } = binding,
    sc = scene(),
    address = JSON.stringify(source);
  const scale = Math.min(1, 720 / sc.w, 408 / sc.h),
    w = Math.max(1, Math.round(sc.w * scale)),
    h = Math.max(1, Math.round(sc.h * scale));
  const [version, refresh] = useState(0);
  useLayoutEffect(() => (demo ? undefined : watchSample(() => refresh((i) => i + 1))), [demo]);
  useLayoutEffect(() => {
    const canvas = dry.current!;
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d', { willReadFrequently: true });
    if (demo) card(canvas);
    warn(!demo && !paintEffectInput(canvas, sc, f, source));
  }, [f, project, address, version, demo, w, h]);
  const settings = JSON.stringify(values);
  useLayoutEffect(() => {
    const canvas = dry.current!,
      out = wet.current!;
    out.width = w;
    out.height = h;
    const picture = canvas.getContext('2d')!.getImageData(0, 0, w, h);
    const layer = binding.target.scope === 'layer';
    const unit = pass(binding.target.unit, kind, (k) => (layer && k === 'mix' ? 100 : values[k]));
    processPixels(picture.data, w, h, demo ? unit : effectPreviewMotion(unit, sc, f, source), f, w / sc.w);
    const result = layer ? makeCanvas(w, h) : out;
    result.getContext('2d')!.putImageData(picture, 0, 0);
    if (layer) out.getContext('2d')!.drawImage(combineEffect(canvas, result, values.mix / 100, blend), 0, 0);
  }, [f, project, address, version, demo, w, h, settings, blend]);
  const { primary, params } = pictureTools[kind];
  const pad =
    values.centerX !== undefined
      ? ['centerX', 'centerY']
      : values.lightX !== undefined
        ? ['lightX', 'lightY']
        : null;
  const blocked = binding.protected;
  const vector = pad && !pad.every((key) => blocked.has(key));
  const angle = !pad && !blocked.has('angle') && values.angle !== undefined;
  const adjust =
    !!(vector || angle || !blocked.has(primary)) && mode !== 'Before' && !binding.locked && !missing;
  function move(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !adjust) return;
    const box = surface.current!.getBoundingClientRect();
    e.preventDefault();
    const make = (x: number, y: number) => {
      const px = (x - box.left) / box.width,
        py = (y - box.top) / box.height;
      const patch: Settings = {};
      if (vector && pad) {
        pad.forEach((key, i) => {
          if (!blocked.has(key)) patch[key] = Math.round(100 * clamp(i ? py : px, 0, 1));
        });
      } else if (angle)
        patch.angle = Math.round((Math.atan2(py - 0.5, ((px - 0.5) * w) / h) * 180) / Math.PI);
      else {
        const [, min, max] = params[primary];
        patch[primary] = Math.round(min + (max - min) * clamp(px, 0, 1));
      }
      return patch;
    };
    preview(make(e.clientX, e.clientY));
    gesture(
      e.nativeEvent,
      (_, __, p) => preview(make(p.clientX, p.clientY)),
      (_, p) => {
        apply(make(p.clientX, p.clientY));
      },
      'crosshair',
      0,
      () => preview()
    );
  }
  const wipe = mode === 'Wipe';
  const hint = vector
    ? 'Drag the center'
    : angle
      ? 'Drag to set angle'
      : `Drag to set ${params[primary][0].toLowerCase()}`;
  return (
    <div className={s.image} data-picture-proof={kind}>
      <div className={s.tools}>
        <div className={s.compare}>
          {['Before', 'Wipe', 'After'].map((v) => (
            <button key={v} type="button" aria-pressed={mode === v} onClick={() => show(v)}>
              {v}
            </button>
          ))}
        </div>
        <button
          className={s.card}
          type="button"
          {...tip('Use a test card instead of the current image')}
          aria-pressed={demo}
          onClick={() => test(!demo)}
        >
          <Icon name="Image" size={13} />
          Test card
        </button>
      </div>
      <div className={s.monitor}>
        <div
          className={s.surface}
          ref={surface}
          data-pad={adjust || undefined}
          style={styleVars({ '--ratio': w / h })}
          onPointerDown={move}
        >
          <canvas ref={dry} aria-label="Effect input" />
          <canvas
            ref={wet}
            aria-label="Effect output"
            style={{ clipPath: `inset(0 0 0 ${wipe ? split : mode === 'Before' ? 100 : 0}%)` }}
          />
          {adjust && vector && pad && (
            <i className={s.point} style={{ left: `${values[pad[0]]}%`, top: `${values[pad[1]]}%` }}>
              <Icon name="Crosshair" size={23} />
            </i>
          )}
          {adjust && angle && <i className={s.angle} style={{ transform: `rotate(${values.angle}deg)` }} />}
          {wipe && !missing && (
            <div
              className={s.divider}
              role="slider"
              aria-label="Comparison wipe"
              aria-valuenow={split}
              aria-valuemin={0}
              aria-valuemax={100}
              tabIndex={0}
              style={{ left: split + '%' }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                e.preventDefault();
                const box = surface.current!.getBoundingClientRect();
                gesture(
                  e.nativeEvent,
                  (_x, _y, p) => slide(clamp(Math.round((100 * (p.clientX - box.left)) / box.width), 0, 100)),
                  () => {},
                  'ew-resize',
                  0,
                  () => slide(split)
                );
              }}
              onKeyDown={(e) => {
                if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
                  e.stopPropagation();
                  e.preventDefault();
                  slide(
                    e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? 100
                        : clamp(split + (e.key === 'ArrowLeft' ? -2 : 2), 0, 100)
                  );
                }
              }}
            >
              <i>
                <Icon name="ArrowLeftRight" size={13} />
              </i>
            </div>
          )}
        </div>
        {missing && (
          <div className={s.empty}>
            {'group' in source ? 'Connect an image to this node' : 'Move the playhead inside the layer'} or
            try the test card.
          </div>
        )}
      </div>
      <div className={s.legend}>
        <small>{demo ? 'TEST' : `f ${f}`}</small>
        <span>
          {wipe
            ? 'Before  /  After'
            : adjust
              ? hint
              : mode === 'Before'
                ? 'Input to this effect'
                : 'Effect output'}
        </span>
        {wipe && (
          <Range
            ariaLabel="Wipe position"
            value={split}
            onChange={slide}
            min={0}
            max={100}
          />
        )}
      </div>
    </div>
  );
}
