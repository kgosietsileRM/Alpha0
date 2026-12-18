import { useState } from 'react';
import { Property } from '@/components/PropertyFields';
import { run } from '@/commands/registry';
import { boxFor, dragBasis, objectMatrix } from '@/engine/compositor';
import { val } from '@/model/interpolate';
import { clamp, rnd } from '@/model/math';
import type { Layer } from '@/model/types';
import { focalDistance } from '@/space/data';
import { scene, setValue } from '@/state/access';
import { selectScene, useEditor } from '@/state/editor';
import { Action, Row, More, Switch, Note, Param, Stat, editChannels, type Subject } from './Kit';
import s from './InspectorTools.module.css';

const names = [
  'top left',
  'top center',
  'top right',
  'middle left',
  'center',
  'middle right',
  'bottom left',
  'bottom center',
  'bottom right',
];
function Pivot({ layer: l }: Subject) {
  const [keep, preserve] = useState(true);
  const f = useEditor((st) => st.ui.frame),
    sc = useEditor(selectScene);
  const [x, y, w, h] = boxFor(l, f, sc),
    ax = val(l, 'ax', f, sc),
    ay = val(l, 'ay', f, sc);
  const constrained = !!(l.constraint && l.target);
  const stick = keep && !constrained;
  function place(a: number, b: number) {
    editChannels(stick ? ['ax', 'ay', 'x', 'y'] : ['ax', 'ay'], (target) => {
      // Convert a layer-local pivot delta back to the parent's axes. Only the
      // linear part is needed; camera pans, nested folders and sockets cancel.
      if (stick) {
        const local = dragBasis(target).multiply(objectMatrix(target));
        const dx = a - ax,
          dy = b - ay;
        setValue(target, 'x', val(target, 'x') + local.a * dx + local.c * dy);
        setValue(target, 'y', val(target, 'y') + local.b * dx + local.d * dy);
      }
      setValue(target, 'ax', a);
      setValue(target, 'ay', b);
    });
  }
  return (
    <>
      <div className={s.pivot}>
        <div className={s.nine} role="group" aria-label="Anchor presets">
          {names.map((name, i) => {
            const a = x + ((i % 3) * w) / 2,
              b = y + (Math.floor(i / 3) * h) / 2;
            return (
              <button
                type="button"
                key={name}
                aria-label={'Anchor ' + name}
                aria-pressed={Math.abs(a - ax) < 0.01 && Math.abs(b - ay) < 0.01}
                onClick={() => place(a, b)}
              >
                <i />
              </button>
            );
          })}
        </div>
        <div className={s.column}>
          <Stat title="Anchor" value={`${rnd(ax, 1)}, ${rnd(ay, 1)}`} />
          <Switch label="Keep artwork in place" checked={stick} disabled={constrained} onChange={preserve} />
        </div>
      </div>
      {constrained && <Note>Position compensation is unavailable while a constraint is active.</Note>}
      {!l.extra && (
        <>
          <Property layer={l} channel="ax" label="Anchor" paired />
          <Param l={l} k="skew" name="Skew X" unit="°" />
        </>
      )}
      <Param l={l} k="skewY" name="Skew Y" unit="°" />
      {!l.extra && <Param l={l} k="z" name="Depth Z" unit="px" />}
      <Row>
        <Action label="Origin" hint="Use the source origin as the anchor" onClick={() => place(0, 0)} />
        <Action
          label="Clear skew"
          onClick={() =>
            editChannels(['skew', 'skewY'], (o) => {
              setValue(o, 'skew', 0);
              setValue(o, 'skewY', 0);
            })
          }
        />
      </Row>
    </>
  );
}
function sizeInView(l: Layer) {
  const [x, y, w, h] = boxFor(l),
    m = objectMatrix(l);
  return {
    cx: m.e + m.a * (x + w / 2) + m.c * (y + h / 2),
    cy: m.f + m.b * (x + w / 2) + m.d * (y + h / 2),
    w: Math.abs(m.a * w) + Math.abs(m.c * h),
    h: Math.abs(m.b * w) + Math.abs(m.d * h),
  };
}
function align(action: 'Fit' | 'Fill' | 'Center' | 'X' | 'Y') {
  const scale = action === 'Fit' || action === 'Fill';
  editChannels(scale ? ['x', 'y', 'sx', 'sy'] : ['x', 'y'], (o) => {
    const sc = scene(),
      b = sizeInView(o),
      dx = sc.w / 2 - b.cx,
      dy = sc.h / 2 - b.cy,
      inv = dragBasis(o);
    let x = action === 'Y' ? 0 : dx,
      y = action === 'X' ? 0 : dy;
    if (scale && b.w && b.h) {
      const factor = (action === 'Fit' ? Math.min : Math.max)(sc.w / b.w, sc.h / b.h);
      const [bx, by, bw, bh] = boxFor(o),
        cx = bx + bw / 2 - val(o, 'ax'),
        cy = by + bh / 2 - val(o, 'ay'),
        m = objectMatrix(o);
      x -= (factor - 1) * (m.a * cx + m.c * cy);
      y -= (factor - 1) * (m.b * cx + m.d * cy);
      setValue(o, 'sx', val(o, 'sx') * factor);
      setValue(o, 'sy', val(o, 'sy') * factor);
    }
    setValue(o, 'x', val(o, 'x') + inv.a * x + inv.c * y);
    setValue(o, 'y', val(o, 'y') + inv.b * x + inv.d * y);
  });
}
function Arrange({ layer: l }: Subject) {
  useEditor((st) => st.ui.frame);
  const b = sizeInView(l),
    fixed = !!(l.constraint && l.target);
  const turn = (deg: number) => editChannels(['rot'], (o) => setValue(o, 'rot', val(o, 'rot') + deg));
  const flip = (k: string) => editChannels([k], (o) => setValue(o, k, -val(o, k)));
  return (
    <>
      <Stat title="View bounds" value={`${rnd(b.w, 1)} × ${rnd(b.h, 1)} px`} />
      <Row>
        <Action label="Center X" disabled={fixed} onClick={() => align('X')} />
        <Action label="Center Y" disabled={fixed} onClick={() => align('Y')} />
        <Action label="Both" disabled={fixed} onClick={() => align('Center')} />
      </Row>
      <Row>
        <Action label="Fit" icon="Maximize" disabled={fixed || !b.w || !b.h} onClick={() => align('Fit')} />
        <Action label="Fill" icon="Square" disabled={fixed || !b.w || !b.h} onClick={() => align('Fill')} />
        <Action
          label="Actual size"
          onClick={() =>
            editChannels(['sx', 'sy'], (o) => {
              setValue(o, 'sx', 100);
              setValue(o, 'sy', 100);
            })
          }
        />
      </Row>
      <Row>
        <Action label="Flip X" icon="FlipHorizontal" onClick={() => flip('sx')} />
        <Action label="Flip Y" onClick={() => flip('sy')} />
        <Action label="−90°" onClick={() => turn(-90)} />
        <Action label="+90°" onClick={() => turn(90)} />
      </Row>
      <Switch label="Separate position dimensions" checked={!!l.separate} onChange={() => run('separate')} />
      {fixed && <Note>Disable the constraint to place or fit this layer.</Note>}
    </>
  );
}
export function TransformTools({ layer }: Subject) {
  return (
    <>
      <More label="Anchor & skew" icon="Crosshair" detail="Pivot">
        <Pivot layer={layer} />
      </More>
      <More label="Align, fit & flip" icon="Maximize">
        <Arrange layer={layer} />
      </More>
    </>
  );
}
function Deck({ layer: l, flat }: { layer: Layer; flat: boolean }) {
  const frame = useEditor((st) => st.ui.frame),
    sc = useEditor(selectScene),
    lens = focalDistance(sc);
  const v = (k: string) => val(l, k, frame, sc);
  const z = flat ? 0 : v('z') * clamp(v('parallax') / 100, -10, 10);
  const active = clamp(z / lens, -0.5, 0.5);
  const place = (p: string) => {
    if (flat) {
      run('space-card', p);
      return;
    }
    const depth = p === 'near' ? -0.2 : p === 'far' ? 0.35 : 0;
    editChannels(['z', 'parallax'], (o) => {
      setValue(o, 'z', Math.round(depth * lens));
      setValue(o, 'parallax', 100);
    });
  };
  return (
    <>
      <div className={s.depthBox}>
        <svg viewBox="0 0 246 75" role="img" aria-label="Card depth relative to the scene plane">
          <path d="M15 37 226 5V69ZM15 37H225" stroke="#434650" strokeWidth=".9" fill="#ffffff04" />
          {[-0.2, 0, 0.35].map((k) => {
            const n = 120 + k * 190;
            return (
              <path
                key={k}
                d={`M${n} ${37 - (n - 15) * 0.15}V${37 + (n - 15) * 0.15}`}
                stroke="#6a6e7d"
                strokeDasharray="3 3"
              />
            );
          })}
          <path d="M7 32h10v10H7ZM17 36l6-4v10l-6-4" fill="none" stroke="#bcc2ca" strokeLinejoin="round" />
          <g transform={`translate(${120 + active * 190},37) skewX(-14)`}>
            <rect
              x="-6"
              y="-26"
              width="12"
              height="52"
              rx="1.5"
              fill="var(--hot)"
              fillOpacity=".24"
              stroke="var(--hot)"
              strokeWidth="1.4"
            />
          </g>
          <g fill="#a3a8b6" fontSize="10">
            <text x="33" y="63">
              Near
            </text>
            <text x="195" y="18">
              Far
            </text>
          </g>
        </svg>
        <Stat title="Effective depth" value={rnd(z, 1) + ' px'} />
      </div>
      <Row>
        <Action label="Near" onClick={() => place('near')} />
        <Action label="Scene plane" onClick={() => place('plane')} />
        <Action label="Far" onClick={() => place('far')} />
      </Row>
      {flat ? (
        <Note>
          Convert the selected artwork to cards at a starting depth. The camera framing is preserved.
        </Note>
      ) : (
        <>
          <Note>These depth presets set parallax to 100%. A billboard always faces the camera.</Note>
          <Param l={l} k="rx" name="Pitch X" unit="°" />
          <Param l={l} k="ry" name="Yaw Y" unit="°" />
          <Param l={l} k="az" name="Pivot Z" unit="px" />
          <Row>
            {(
              [
                ['Left', 0, -25],
                ['Front', 0, 0],
                ['Right', 0, 25],
                ['Floor', 90, 0],
              ] as const
            ).map(([label, x, y]) => (
              <Action
                key={label}
                label={label}
                onClick={() =>
                  editChannels(['rx', 'ry'], (o) => {
                    o.space!.billboard = 'Off';
                    setValue(o, 'rx', x);
                    setValue(o, 'ry', y);
                  })
                }
              />
            ))}
          </Row>
          <Row>
            <Action
              label="Key depth & tilt"
              icon="DiamondPlus"
              onClick={() =>
                editChannels(['z', 'rx', 'ry', 'parallax'], (o) => {
                  for (const k of ['z', 'rx', 'ry', 'parallax']) setValue(o, k, v(k), frame, true);
                })
              }
            />
          </Row>
        </>
      )}
    </>
  );
}
export function DepthTools({ layer, flat = false }: Subject & { flat?: boolean }) {
  return (
    <More label={flat ? 'Start at depth' : 'Depth & tilt'} icon="Layers" detail="2.5D">
      <Deck layer={layer} flat={flat} />
    </More>
  );
}
