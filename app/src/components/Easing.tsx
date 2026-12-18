import { CurveTools } from '@/inspector/AnimationTools';
import { curve, easeAt } from '@/model/interpolate';
import { clamp, rnd } from '@/model/math';
import { preceding } from '@/model/tracks';
import type { Easing as EasingSpec, Layer } from '@/model/types';
import { useEditor } from '@/state/editor';
import { Fragment } from 'react';
import s from './Inspector.module.css';
import { Section } from './PropertyFields';
import { Chevron, cmd, tip } from './controls';

function EasePlot({ ease }: { ease: EasingSpec }) {
  const b = curve(ease),
    x = (t: number) => rnd(7 + 246 * t),
    y = (t: number) => rnd(69 - 59 * t);
  const path = ['Hold', 'Spring', 'Elastic', 'Bounce'].includes(ease.e)
    ? Array.from({ length: 100 }, (_, i) => (i ? 'L' : 'M') + x(i / 99) + ' ' + y(easeAt(ease, i / 99))).join(
        ' '
      )
    : `M7 69 C${x(b[0])},${y(b[1])} ${x(b[2])},${y(b[3])} 253,10`;
  return (
    <div id="ease" className={s.ease} {...tip('Drag a handle to shape the curve')}>
      <svg
        className={s.easePlot}
        viewBox="0 0 260 80"
        preserveAspectRatio="none"
        aria-label="Easing curve"
        role="img"
      >
        <defs>
          <linearGradient id="curve-glow" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#ff7745" stopOpacity=".22" />
            <stop offset="1" stopColor="#ff7745" stopOpacity=".015" />
          </linearGradient>
        </defs>
        <g stroke="#303137" strokeWidth=".9">
          {[32, 64, 96, 128, 160, 192, 224].map((x) => (
            <path key={x} d={`M${x} 0V80`} />
          ))}
          <path d="M0 20 H260 M0 40 H260 M0 60 H260" />
        </g>
        <path d="M7 69L253 10" stroke="#4b4c51" strokeDasharray="3 4" />
        <path d={`${path}L253 80H7Z`} fill="url(#curve-glow)" />
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {[0, 1].map((i) => {
          const cx = x(b[i * 2]),
            cy = y(b[i * 2 + 1]);
          return (
            <Fragment key={i}>
              <path d={`M${x(i)} ${y(i)}L${cx} ${cy}`} stroke="#ff986d" strokeWidth="1" />
              <circle cx={x(i)} cy={y(i)} r="3.3" fill="#ff8553" />
              <circle
                cx={cx}
                cy={clamp(cy, 4, 76)}
                r="3.5"
                fill="#241e1e"
                stroke="#ffab87"
                strokeWidth="1.6"
              />
              <circle
                className={s.handleHit}
                cx={cx}
                cy={clamp(cy, 4, 76)}
                r="10"
                fill="transparent"
                data-ease-point={i}
              />
            </Fragment>
          );
        })}
      </svg>
    </div>
  );
}
export function Easing({ layer }: { layer: Layer }) {
  const key = useEditor(({ ui }) => {
    const keys = layer.props[ui.prop]?.keys;
    if (!keys?.length) return null;
    const hit = ui.keys.find((t) => t.l === layer.id && t.p === ui.prop);
    return (hit && keys.find((k) => k.f === hit.f)) ?? preceding(keys, ui.frame) ?? keys[0];
  });
  const setting = useEditor((s) => s.ui.ease),
    custom = useEditor((s) => s.ui.customCurve);
  const ease = key ?? { e: setting, b: setting === 'Custom' ? custom : undefined };
  return (
    <Section
      id="easing"
      title="Easing"
      actions={
        <button className="flat-select" {...cmd('ease-menu')}>
          <span id="ename">{ease.b ? 'Custom' : ease.e}</span>
          <Chevron />
        </button>
      }
    >
      <EasePlot ease={ease} />
      <CurveTools layer={layer} ease={ease} />
    </Section>
  );
}
