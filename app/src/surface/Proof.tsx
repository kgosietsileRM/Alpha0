import { LightBar } from './LightBar';
import { softbox, swivel, type Rig } from './lighting';
import { proofPNG } from './proofPNG';
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Icon, cx, tip } from '@/components/controls';
import { gesture } from '@/app/gesture';
import { cursorFor } from '@/app/cursors';
import { say } from '@/app/overlays';
import { makeCanvas } from '@/app/dom';
import { usePanel } from './panel';
import { settings } from '@/studio/settings';
import { clamp, copy, rnd } from '@/model/math';
import { paintSkinned, skinBox } from '@/engine/compositor';
import { unionBounds, fieldFor } from '@/flat/skin';
import { pointBounds } from '@/nodes/contours';
import { go } from '@/engine/transport';
import { mapping, sourceTile, localOffset } from './texture';
import { mappedTile, labTile, tileSheet } from './bake';
import { labelFor } from './channels';
import { histogramQueue } from './histogramQueue';
import { materialPreview, values } from './shade';
import { extend } from './tools';
import { read, sourceAt, type Study, type View } from './studio';
import { channels, type Dab, type Material } from './model';
import { B } from './StudioFields';
import s from './Studio.module.css';
import { Range, TextInput } from '@/components/FormControls';

function renderProof(p: Study, m: Material, rig: Rig, measure: (pixels: Uint8ClampedArray) => void) {
  const { view, l, sc, f, channel: k } = p;
  if (view === 'Source')
    return sourceTile(
      sourceAt(p, m),
      l,
      sc,
      f,
      { proof: true },
      m.size,
      undefined,
      !p.id && !p.mask && k === 'base'
    );
  if (view === 'Tile') {
    if (p.tab !== 'Tools') return mappedTile(sc, l, f, m, k);
    const out = labTile(sc, l, f, m, k, p.lab);
    if (m === p.m) measure(out.getContext('2d')!.getImageData(0, 0, out.width, out.height).data);
    return p.lab.repeat ? tileSheet(out) : out;
  }
  if (view === 'Sphere') {
    const r = makeCanvas(556, 556);
    materialPreview(r, m, l, sc, f, rig);
    return r;
  }
  let box = skinBox(l, sc, f);
  if (l.skeleton?.skin) {
    const mesh = fieldFor(l, sc, f, box);
    if (mesh) box = unionBounds(box, pointBounds(mesh.vertices));
  }
  if (l.plane) box = unionBounds(box, pointBounds(l.plane.corners));
  const [x, y, w, h] = box,
    scale = 740 / Math.max(1, w, h);
  const out = makeCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  const g = out.getContext('2d')!;
  g.scale(scale, scale);
  g.translate(-x, -y);
  paintSkinned(g, l, f, sc, {
    proof: true,
    surf: { target: l.id, flags: { ...m, style: l.surface?.style ?? m.style } },
  });
  return out;
}
const glass = ['Checks', 'Dark', 'Light'] as const;
export function Proof({ p, original, cancel }: { p: Study; original: Material; cancel: () => void }) {
  const readings = useRef<ReturnType<typeof histogramQueue> | null>(null);
  if (!readings.current) readings.current = histogramQueue();
  const pad = useRef<HTMLCanvasElement>(null),
    ball = useRef<HTMLCanvasElement>(null),
    holder = useRef<HTMLDivElement>(null),
    marker = useRef<HTMLDivElement>(null);
  const { source, update } = read(p);
  const { view, m, l, sc, f, channel: k, mask, id } = p;
  const [guide, guides] = useState(!!settings().surfaceGrid),
    [compare, split] = useState(false),
    [ratio, wipe] = useState(50),
    [tone, bg] = useState(0),
    [move, pan] = useState(false),
    [pick, drop] = useState(false);
  const [rig, turn] = useState(softbox),
    [large, zoom] = useState(1),
    [off, shift] = useState({ x: 0, y: 0 });
  const [size, setSize] = useState({ w: 1, h: 1 });
  const first = useRef<HTMLCanvasElement>(null),
    [fault, warn] = useState('');
  const folded = usePanel((s) => s.folded);
  const brush = view === 'Source' && p.tab === 'Paint',
    uv = view === 'Tile' && p.tab === 'UV';
  const before = compare && view !== 'Source';
  const nib = p.nib.tip === 'Erase' ? 'eraser' : 'brush';
  const scale = (z: number) => zoom(clamp(z, 0.3, 8));
  const reset = () => {
    zoom(1);
    shift({ x: 0, y: 0 });
  };
  useLayoutEffect(() => {
    reset();
    drop(false);
    pan(false);
  }, [view]);
  useLayoutEffect(() => {
    const el = holder.current!;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const [aspect, setAspect] = useState(1);
  const available = Math.max(1, Math.min(size.w - 34, (size.h - 34) * aspect));
  const w = available * large,
    h = w / aspect;
  useLayoutEffect(() => {
    if (folded || !holder.current?.clientWidth) return;
    const fill = (to: HTMLCanvasElement, material: Material) => {
      const sample = renderProof(p, material, rig, (data) => readings.current!.submit(data, p.measure));
      to.width = sample.width;
      to.height = sample.height;
      const g = to.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(sample, 0, 0);
      sample.width = 1;
    };
    const frame = requestAnimationFrame(() => {
      try {
        fill(pad.current!, m);
        setAspect(pad.current!.width / pad.current!.height);
        if (before && first.current) fill(first.current, original);
        if (ball.current) materialPreview(ball.current, m, l, sc, f, rig);
        warn('');
      } catch {
        readings.current?.cancel();
        if (p.tab === 'Tools') p.measure(undefined);
        warn('Preview unavailable at this frame. Try Tile or choose another source.');
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      readings.current?.cancel();
    };
  }, [folded, size.w > 0, view, m, l, sc, f, k, mask, id, before, rig, original, p.tab, p.lab]);
  function paint(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button > 1) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    if (before && e.button === 0 && !move && !e.altKey) {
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
    if (pick && e.button === 0) {
      const c = e.currentTarget,
        g = c.getContext('2d')!;
      const pixel = g.getImageData(
        Math.min(c.width - 1, Math.floor(((e.clientX - rect.x) * c.width) / rect.width)),
        Math.min(c.height - 1, Math.floor(((e.clientY - rect.y) * c.height) / rect.height)),
        1,
        1
      ).data;
      const color = '#' + [pixel[0], pixel[1], pixel[2]].map((n) => n.toString(16).padStart(2, '0')).join('');
      p.ink({ color });
      drop(false);
      say('Brush color · ' + color.toUpperCase(), 'Pipette');
      return;
    }
    if (move || e.button === 1 || e.altKey || (!brush && !uv && view !== 'Sphere')) {
      gesture(
        e.nativeEvent,
        (x, y) => shift({ x: clamp(off.x + x, -w * 0.8, w * 0.8), y: clamp(off.y + y, -h * 0.8, h * 0.8) }),
        () => {},
        'grabbing',
        2,
        () => shift(off)
      );
      return;
    }
    if (uv) {
      if (l.lock) return say('Unlock ' + l.name + ' first', 'Lock');
      const tr = p.id || p.mask ? mapping(m.maps[k], l.surface, values(l, sc, f)) : undefined;
      const coat = p.mask && p.id ? mapping(read(p).active) : undefined;
      let offset = { u: source.u, v: source.v };
      gesture(
        e.nativeEvent,
        (x, y) => {
          let du = (100 * x) / rect.width,
            dv = (100 * y) / rect.height;
          if (tr) [du, dv] = localOffset([du, dv], tr);
          if (coat) [du, dv] = localOffset([du, dv], coat);
          offset = { u: clamp(rnd(source.u + du, 2), -300, 300), v: clamp(rnd(source.v + dv, 2), -300, 300) };
          update(offset, true);
        },
        (moved) => {
          if (moved) update(offset);
        },
        'move',
        2,
        cancel
      );
      return;
    }
    if (view === 'Sphere') {
      gesture(
        e.nativeEvent,
        (dx, dy) => turn(swivel(rig, dx, dy, rect.width)),
        () => {},
        'grabbing',
        3,
        () => turn(rig)
      );
      return;
    }
    if (!brush) return;
    if (l.lock) return say('Unlock ' + l.name + ' first', 'Lock');
    const dab: Dab = { ...p.nib, ref: p.nib.tip === 'Image' ? p.nib.ref : undefined, points: [] };
    if (dab.tip === 'Image' && !dab.ref) return say('Choose a stamp image in Paint first', 'Info');
    if ((source.paint?.length ?? 0) >= 2000)
      return say('This layer is full. Add another paint layer.', 'Info');
    const append = (x: number, y: number) => {
      const length = dab.points.length;
      extend(dab, [clamp((x - rect.x) / rect.width, 0, 1), clamp((y - rect.y) / rect.height, 0, 1)]);
      if (length !== dab.points.length) update({ paint: [...(source.paint ?? []), copy(dab)] }, true);
    };
    append(e.clientX, e.clientY);
    gesture(
      e.nativeEvent,
      (_x, _y, ev) => append(ev.clientX, ev.clientY),
      (_moved, ev) => {
        append(ev.clientX, ev.clientY);
        update({ paint: [...(source.paint ?? []), dab] });
      },
      nib,
      1,
      cancel
    );
  }
  function photo() {
    proofPNG(pad.current, m.name + '-' + view, before ? first.current : null, ratio);
  }
  function ring(e: PointerEvent<HTMLCanvasElement>) {
    const el = marker.current;
    if (!el || !brush || move || pick || e.pointerType === 'touch') return;
    const r = holder.current!.getBoundingClientRect();
    Object.assign(el.style, {
      display: 'block',
      left: e.clientX - r.left + 'px',
      top: e.clientY - r.top + 'px',
      width: w * p.nib.size * 0.01 + 'px',
      height: w * p.nib.size * 0.01 + 'px',
    });
  }
  return (
    <section className={s.proof} data-proof={view}>
      <div className={s.views}>
        <div className={s.segment}>
          {(['Surface', 'Sphere', 'Tile', 'Source'] as View[]).map((x) => (
            <button
              type="button"
              data-map-view={x}
              key={x}
              aria-pressed={view === x}
              onClick={() => p.show(x)}
            >
              {x}
            </button>
          ))}
        </div>
        <div className={s.line}>
          <B
            icon="SquareSplitHorizontal"
            text="Compare to opening state"
            on={before}
            disabled={view === 'Source'}
            click={() => {
              drop(false);
              pan(false);
              split(!compare);
            }}
          />
          <B text="Save preview PNG" icon="Camera" click={photo} />
          <B icon="Grid3X3" text="Toggle map guides" on={guide} click={() => guides(!guide)} />
          <B
            icon="Contrast"
            text={'Preview background: ' + glass[tone]}
            click={() => bg((tone + 1) % glass.length)}
          />
        </div>
      </div>
      {view === 'Sphere' && <LightBar light={rig} set={turn} />}
      <div
        className={s.holder}
        ref={holder}
        data-tone={glass[tone]}
        onWheel={(e) => scale(large * Math.exp(-e.deltaY * 0.0015))}
      >
        <div className={s.pad} style={{ width: w, height: h, transform: `translate(${off.x}px,${off.y}px)` }}>
          <canvas
            aria-label="Material live preview"
            data-map-proof=""
            ref={pad}
            onPointerDown={paint}
            onPointerMove={ring}
            onPointerLeave={() => {
              if (marker.current) marker.current.style.display = 'none';
            }}
            style={{
              cursor: cursorFor(
                before && !move
                  ? 'col-resize'
                  : pick
                    ? 'eyedropper'
                    : move
                      ? 'grab'
                      : brush
                        ? nib
                        : uv
                          ? 'move'
                          : view === 'Sphere'
                            ? 'rotate'
                            : 'grab'
              ),
              maskImage: before
                ? `linear-gradient(to right,transparent ${ratio}%,black ${ratio}%)`
                : undefined,
              imageRendering: m.smooth ? 'auto' : 'pixelated',
            }}
          />
          {guide && <div className={s.grid} />}
          {before && (
            <>
              <canvas
                aria-label="Before edits"
                ref={first}
                style={{ clipPath: `inset(0 ${100 - ratio}% 0 0)` }}
              />
              <div className={s.wipe} style={{ left: ratio + '%' }} />
            </>
          )}
        </div>
        {brush && !move && !pick && <div className={s.cursor} ref={marker} />}
        {!!fault && <div className={s.problem}>{fault}</div>}
        {before ? (
          <div className={s.compare}>
            Before{' '}
            <Range
              className={s.fieldRange}
              min={0}
              max={100}
              value={ratio}
              ariaLabel="Before and after split"
              onChange={wipe}
            />{' '}
            After
          </div>
        ) : (
          <div className={s.legend}>
            {view === 'Source'
              ? mask
                ? 'Mask source'
                : id
                  ? 'Layer source'
                  : 'Foundation'
              : view === 'Tile'
                ? p.tab === 'Tools'
                  ? labelFor(p.lab.pass) + (p.lab.repeat ? ' · 3 × 3' : ' · ' + m.size + ' px')
                  : channels[k]
                : view === 'Sphere'
                  ? `${rig.name} · ${Math.round(rig.angle)}° / ${Math.round(rig.height)}°`
                  : l.name}
          </div>
        )}
        {view !== 'Sphere' && !(view === 'Tile' && p.tab === 'Tools') && (
          <button
            type="button"
            className={s.ball}
            {...tip('Enlarge sphere preview')}
            onClick={() => p.show('Sphere')}
          >
            <canvas ref={ball} width="134" height="134" />
          </button>
        )}
      </div>
      <div className={s.proofTools}>
        <B
          icon="Hand"
          text="Pan proof|Or hold Alt"
          on={move}
          click={() => {
            pan(!move);
            drop(false);
          }}
        />
        <B
          icon="Pipette"
          text="Sample brush color"
          on={pick}
          disabled={before}
          click={() => {
            drop(!pick);
            pan(false);
          }}
        />
        <B icon="ZoomOut" text="Zoom out" click={() => scale(large / 1.3)} />
        <B text="Fit preview" click={reset}>
          {Math.round(large * 100)}%
        </B>
        <B icon="ZoomIn" text="Zoom in" click={() => scale(large * 1.3)} />
        <span className="flex" />
        <B icon="StepBack" text="Preview previous frame" disabled={!f} click={() => go(f - 1)} />
        <label className={s.frame}>
          <Icon name="Clapperboard" size={13} />
          <TextInput
            ariaLabel="Preview frame"
            min={0}
            max={sc.n - 1}
            type="number"
            value={String(f)}
            onChange={(v) => go(clamp(Math.round(+v), 0, sc.n - 1))}
          />
        </label>
        <B icon="StepForward" text="Preview next frame" disabled={f === sc.n - 1} click={() => go(f + 1)} />
      </div>
      <div className={cx(s.hint, before && s.highlight)}>
        {before
          ? 'Drag on the preview to compare with the opening state.'
          : pick
            ? 'Pick a color from the preview for your brush.'
            : move
              ? 'Drag to pan · Scroll to zoom'
              : p.tab === 'Tools' && view === 'Tile'
                ? 'Preview only · Drag to pan · Scroll to zoom'
                : brush
                  ? `Paint ${mask ? 'mask' : 'layer'} · ${p.nib.tip} ${p.nib.size}% · Alt to pan`
                  : view === 'Sphere'
                    ? 'Drag to relight · Scroll to zoom · Preview only'
                    : uv
                      ? 'Drag to offset UVs · Alt to pan'
                      : view === 'Source'
                        ? 'Untransformed source · Select Paint to draw'
                        : 'Drag to pan · Scroll to zoom · Alt for hand'}
      </div>
    </section>
  );
}
