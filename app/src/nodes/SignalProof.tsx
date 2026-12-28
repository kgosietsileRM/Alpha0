import { LightBar } from '@/surface/LightBar';
import { softbox, swivel, expose, type Rig } from '@/surface/lighting';
import { lightStudy } from '@/surface/reflections';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { gesture } from '@/app/gesture';
import { modal } from '@/app/overlays';
import { cx, Icon, styleVars, tip } from '@/components/controls';
import { paintPicture, spatialPass } from '@/engine/compositor';
import { proofPNG } from '@/surface/proofPNG';
import { clamp, mod } from '@/model/math';
import type { Layer, Scene } from '@/model/types';
import { applySurface, entry } from '@/space/data';
import { fitNav } from '@/space/editing';
import { finish, paintStage } from '@/space/paint';
import { navigation, workCamera } from '@/space/pose';
import { selectScene, useEditor } from '@/state/editor';
import { portColors, specFor } from './catalog';
import { uvSample } from './element';
import { nodeName } from './modules';
import { display } from './NodeFields';
import type { GraphNode, GraphResult, Signal } from './types';
import s from './SignalProof.module.css';
import { Range, Select } from '@/components/FormControls';

function show(
  canvas: HTMLCanvasElement,
  v: Signal,
  group: Layer,
  sc: Scene,
  f: number,
  rotation: number,
  shape: string,
  tilt: number,
  rig?: Rig
) {
  const w = canvas.width,
    h = canvas.height,
    c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.clearRect(0, 0, w, h);
  if (typeof v === 'number' || typeof v === 'string') {
    if (/^#[a-f\d]{6}$/i.test(String(v))) {
      c.fillStyle = String(v);
      c.fillRect(0, 0, w, h);
    }
    return;
  }
  if (v.type === 'field') {
    const a = c.createImageData(w, h);
    for (let k = 0; k < w * h; k++) {
      const p = uvSample(((k % w) + 0.5) / w, (Math.floor(k / w) + 0.5) / h, k, w * h);
      if (shape === 'Sphere') {
        if (Math.hypot(p.x, p.y) > 0.5) continue;
        p.nx = p.x * 2;
        p.ny = p.y * 2;
        p.nz = Math.sqrt(Math.max(0, 1 - p.nx * p.nx - p.ny * p.ny));
        p.z = p.nz * 0.5;
      }
      const q = v.read(p),
        j = 4 * k;
      a.data[j] = a.data[j + 1] = a.data[j + 2] = 255 * q;
      a.data[j + 3] = 255;
    }
    c.putImageData(a, 0, 0);
    return;
  }
  if (v.type === 'image' || v.type === 'geometry') {
    paintPicture(
      canvas,
      v.type === 'image' ? v : { type: 'image', parts: [{ geometry: v }] },
      group,
      sc,
      f,
      { proof: true },
      true
    );
    return;
  }
  if (v.type === 'surface' || v.type === 'space') {
    const size = sc.h * 0.6;
    const field =
      v.type === 'space'
        ? v
        : {
            type: 'space' as const,
            mode: 'Lit' as const,
            items: [
              applySurface(
                entry(
                  sc,
                  'test',
                  {
                    role: 'Block',
                    shape:
                      shape === 'Cube'
                        ? 'Box'
                        : shape === 'Cylinder' || shape === 'Torus' || shape === 'Plane'
                          ? shape
                          : 'Sphere',
                    cast: !rig,
                  },
                  {
                    wide3: size,
                    high3: size,
                    deep3: shape === 'Torus' ? size * 0.26 : size,
                    rx: tilt,
                    ry: rotation,
                  }
                ),
                v
              ),
            ],
          };
    const stage = spatialPass(sc, f, { proof: true }, field, group);
    try {
      const nav = navigation(sc);
      Object.assign(nav, fitNav(stage, [], w / h));
      if (v.type === 'surface') {
        nav.distance =
          size * (shape === 'Cube' ? 2.12 : shape === 'Cylinder' ? 1.87 : shape === 'Plane' ? 1.64 : 1.46);
        if (shape === 'Plane') Object.assign(nav, { yaw: 0, pitch: 0 });
      }
      const camera = workCamera(sc, nav, 'Perspective', w / h);
      if (rig && v.type === 'surface') lightStudy(stage, camera, rig);
      paintStage(canvas, stage, camera);
      if (rig && v.type === 'surface') expose(canvas, rig.exposure);
    } finally {
      finish(stage);
    }
    return;
  }
  if (v.type === 'audio') {
    c.fillStyle = '#121d24';
    c.fillRect(0, 0, w, h);
    c.lineWidth = 1.8;
    for (const [j, part] of v.parts.slice(0, 8).entries()) {
      const pan = clamp(part.pan / 100, -1, 1);
      c.strokeStyle = ['#64d1bd', '#a2a5ee', '#ee9e6f'][j % 3];
      if (part.frequency) {
        c.beginPath();
        for (let x = 0; x < w; x++) {
          const t = ((x / w) * 0.012 + f / sc.fps) * part.frequency;
          const a =
            part.wave === 'Square'
              ? Math.sign(Math.sin(t * 2 * Math.PI))
              : part.wave === 'Sawtooth'
                ? 2 * (t % 1) - 1
                : part.wave === 'Triangle'
                  ? 4 * Math.abs((t % 1) - 0.5) - 1
                  : Math.sin(t * 2 * Math.PI);
          c.lineTo(x, h * (0.5 + a * Math.min(1, Math.sqrt(part.gain)) * 0.43));
        }
        c.stroke();
      } else {
        c.fillStyle = '#56cfc6';
        const y = h * 0.31 + Math.min(j, 7) * h * 0.055;
        c.fillRect(w * 0.5 - w * 0.45 * part.gain * (1 - pan), y, 0.9 * w * part.gain, Math.max(2, h * 0.03));
      }
    }
  }
}
interface ProofProps {
  group: Layer;
  n: GraphNode;
  result: GraphResult;
  index: number;
  pick?: (index: number) => void;
  large?: boolean;
  studio?: boolean;
  asleep?: boolean;
  baseline?: Signal;
  close?: () => void;
  inline?: boolean;
}
export function SignalProof(props: ProofProps) {
  const { group, n, result, index, pick, large, close, inline } = props;
  const [page, choose] = useState(index),
    [rotation, spin] = useState(0),
    [shape, model] = useState(''),
    [tilt, lean] = useState(0),
    [rig, turn] = useState(softbox),
    [tone, bg] = useState(0),
    [ratio, wipe] = useState(50);
  const first = useRef<HTMLCanvasElement>(null);
  const { studio, asleep } = props;
  useEffect(() => {
    if (studio) choose(index);
  }, [index, n.id, studio]);
  const [position, move] = useState<{ x: number; y: number }>();
  const frame = useEditor((st) => (asleep ? 0 : st.ui.frame)),
    sc = useEditor(selectScene),
    playing = useEditor((st) => st.playing);
  const el = useRef<HTMLCanvasElement>(null),
    box = useRef<HTMLDivElement>(null);
  const spec = specFor(n),
    ports = spec.outputs.length ? spec.outputs : spec.inputs;
  const current = ports[pick ? index : page] ?? ports[0];
  const v = (spec.outputs.length ? result.values : result.inputs).get(n.id)?.[current?.id];
  const visual =
    (typeof v === 'object' && ['field', 'image', 'geometry', 'space', 'surface', 'audio'].includes(v.type)) ||
    (typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v));
  const hasModel = typeof v === 'object' && (v.type === 'surface' || v.type === 'field');
  const style = shape || (typeof v === 'object' && v.type === 'surface' ? 'Sphere' : 'Plane');
  const rotatable = studio && typeof v === 'object' && v.type === 'surface';
  const h = props.studio ? 568 : large ? 540 : inline ? 138 : 186;
  const side = hasModel || current?.type === 'color' || (studio && current?.type === 'image');
  useEffect(() => {
    if (asleep || !visual || v === undefined) return;
    const paint = () => {
      if (!el.current) return;
      try {
        show(el.current, v, group, sc, frame, rotation, style, tilt, studio ? rig : undefined);
      } catch {
        el.current.getContext('2d')?.clearRect(0, 0, el.current.width, h);
      }
    };
    if (studio) {
      const frame = requestAnimationFrame(paint);
      return () => cancelAnimationFrame(frame);
    }
    if (playing) {
      paint();
      return;
    }
    const id = window.setTimeout(paint, 45);
    return () => window.clearTimeout(id);
  }, [v, visual, rotation, style, group, sc, h, frame, playing, tilt, rig, studio, asleep]);
  // Render the opening study independently. Wiping only changes two masks;
  // neither shader needs re-evaluation as the split moves.
  const left =
    rotatable && typeof props.baseline === 'object' && props.baseline.type === 'surface'
      ? props.baseline
      : undefined;
  useEffect(() => {
    if (asleep || !left) return;
    const request = requestAnimationFrame(() => {
      const c = first.current;
      if (!c) return;
      try {
        show(c, left, group, sc, frame, rotation, style, tilt, rig);
      } catch {
        c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
      }
    });
    return () => cancelAnimationFrame(request);
  }, [left, asleep, group, sc, frame, rotation, style, tilt, rig]);
  if (!current) return null;
  const info =
    typeof v === 'object' && v.type === 'audio'
      ? v.parts
          .slice(0, 2)
          .map(
            (p) =>
              `${p.frequency ? p.frequency + ' Hz' : sc.layers.find((l) => l.id === p.id)?.name || 'Audio'} · ${p.gain > 0 ? (20 * Math.log10(p.gain)).toFixed(1) : '−∞'} dB · ${Math.round(p.pan)}% pan`
          )
          .join(' / ')
      : typeof v === 'object' && v.type === 'layer'
        ? sc.layers.find((l) => l.id === v.id)?.name
        : display(v);
  function enlarge() {
    modal(
      nodeName(n) + ' · Socket preview',
      <SignalProof
        {...props}
        index={ports.indexOf(current)}
        large
        inline={false}
        pick={undefined}
        close={undefined}
      />,
      { key: 'socket-proof', width: 720, icon: 'Eye', nocancel: true, ok: 'Done', live: true }
    );
  }
  function capture() {
    proofPNG(el.current, nodeName(n) + '-' + current.title, left ? first.current : null, ratio);
  }
  function drag(e: PointerEvent) {
    if (large || inline || e.button !== 0 || (e.target as Element).closest('button,select')) return;
    e.preventDefault();
    e.stopPropagation();
    const el = box.current!,
      start = el.getBoundingClientRect(),
      p = el.parentElement!.getBoundingClientRect();
    gesture(e.nativeEvent, (dx, dy) =>
      move({
        x: clamp(start.left - p.left + dx, 0, Math.max(0, p.width - start.width)),
        y: clamp(start.top - p.top + dy, 0, Math.max(0, p.height - start.height)),
      })
    );
  }
  const tones = ['Studio', 'Checks', 'Dark', 'Light'];
  const home = () => {
    spin(0);
    lean(0);
  };
  function orbit(e: PointerEvent<HTMLCanvasElement>) {
    if (!rotatable || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const span = Math.max(120, Math.min(e.currentTarget.clientWidth, e.currentTarget.clientHeight));
    const lights = e.shiftKey;
    if (left && !lights && !e.altKey) {
      const rect = e.currentTarget.getBoundingClientRect();
      const place = (x: number) => wipe(clamp(Math.round(((x - rect.left) * 100) / rect.width), 0, 100));
      place(e.clientX);
      gesture(
        e.nativeEvent,
        (_, __, ev) => place(ev.clientX),
        () => {},
        'col-resize',
        1,
        () => wipe(ratio),
        true
      );
      return;
    }
    gesture(
      e.nativeEvent,
      (dx, dy) => {
        if (lights) turn(swivel(rig, dx, dy, span));
        else {
          spin(mod(Math.round(rotation + (dx * 250) / span) + 180, 360) - 180);
          lean(clamp(Math.round(tilt + (dy * 150) / span), -90, 90));
        }
      },
      () => {},
      'grabbing',
      2,
      () => {
        turn(rig);
        spin(rotation);
        lean(tilt);
      },
      true
    );
  }
  const title = nodeName(n);
  return (
    <div
      className={cx(s.probe, large ? s.large : inline ? s.inline : s.floating)}
      ref={box}
      data-board-control=""
      data-signal-proof={current.id}
      data-studio-proof={props.studio || undefined}
      style={styleVars({ '--hue': portColors[current.type], left: position?.x, top: position?.y })}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <header onPointerDown={drag}>
        <Icon name="Eye" size={14} />
        <strong>{title}</strong>
        {rotatable && (
          <button type="button" {...tip('Reset preview model')} onClick={home}>
            <Icon name="Focus" size={14} />
          </button>
        )}
        {studio && visual && (
          <button
            type="button"
            {...tip('Preview background: ' + tones[tone])}
            onClick={() => bg((tone + 1) % tones.length)}
          >
            <Icon name="Contrast" size={14} />
          </button>
        )}
        {large && visual && (
          <button type="button" {...tip('Save preview PNG')} onClick={capture}>
            <Icon name="FileDown" size={14} /> PNG
          </button>
        )}
        {!large && (
          <button type="button" {...tip('Expand socket preview')} onClick={enlarge}>
            <Icon name="Maximize2" size={13} />
          </button>
        )}
        {close && (
          <button type="button" {...tip('Close socket preview')} onClick={close}>
            <Icon name="X" size={14} />
          </button>
        )}
      </header>
      {visual ? (
        <div
          className={cx(s.stage, 'checker')}
          data-backdrop={studio ? tones[tone] : undefined}
          data-split={!!left || undefined}
        >
          <canvas
            ref={el}
            aria-label="Evaluated socket"
            width={side ? h : Math.round(clamp((sc.w / sc.h) * h, h * 0.65, h * 2.9))}
            height={h}
            data-orbit={rotatable || undefined}
            style={
              left
                ? { maskImage: `linear-gradient(to right,transparent ${ratio}%,black ${ratio}%)` }
                : undefined
            }
            onPointerDown={rotatable ? orbit : undefined}
            onDoubleClick={rotatable ? home : large ? undefined : enlarge}
          />
          {left && (
            <div className={s.first}>
              <canvas
                width={h}
                height={h}
                aria-label="Original surface preview"
                data-preview-before=""
                ref={first}
                style={{ clipPath: `inset(0 ${100 - ratio}% 0 0)` }}
              />
              <i style={{ left: ratio + '%' }} />
            </div>
          )}
        </div>
      ) : (
        <div className={s.largeValue}>
          {v === undefined ? result.issues.get(n.id) || 'No signal' : info || '—'}
        </div>
      )}
      {rotatable && <LightBar light={rig} set={turn} />}
      <div className={s.tools}>
        <i />
        <Select
          className={s.fieldSelect}
          ariaLabel="Preview socket"
          value={current.id}
          onChange={(v) => (pick ?? choose)(ports.findIndex((p) => p.id === v))}
          options={ports.map((p) => ({ value: p.id, label: p.title }))}
        />
        {hasModel ? (
          <Select
            className={s.fieldSelect}
            ariaLabel="Preview geometry"
            value={style}
            onChange={(val) => {
              model(val);
              if (studio) home();
            }}
            options={(
              typeof v === 'object' && v.type === 'surface'
                ? studio
                  ? ['Sphere', 'Cube', 'Plane', 'Cylinder', 'Torus']
                  : ['Sphere', 'Cube', 'Plane']
                : ['Plane', 'Sphere']
            ).map((t) => ({ value: t, label: t }))}
          />
        ) : visual ? (
          <small title={info}>{info}</small>
        ) : (
          <small>{current.type}</small>
        )}
      </div>
      {left ? (
        <label className={s.compare}>
          Before
          <Range
            className={s.fieldRange}
            ariaLabel="Surface comparison"
            min={0}
            max={100}
            value={ratio}
            onChange={wipe}
          />
          Draft
        </label>
      ) : (
        typeof v === 'object' &&
        v.type === 'surface' && (
          <Range
            className={s.fieldRange}
            ariaLabel="Rotate surface preview"
            min={-180}
            max={180}
            value={rotation}
            onChange={spin}
          />
        )
      )}
      {large && (
        <p>
          {info} ·{' '}
          {current.type === 'audio'
            ? 'Tone and gain / pan display, before effects'
            : `Frame ${frame} · ${current.type}`}
        </p>
      )}
    </div>
  );
}
