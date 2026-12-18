import { useEditor, selectScene } from '@/state/editor';
import { useCue } from './snap';
import s from './Selection.module.css';
export function SnapCue() {
  const snap = useCue((st) => st.snap);
  const visible = useEditor((st) => !st.playing && st.ui.art.feedback);
  const z = useEditor((st) => st.ui.fitScale * st.ui.canvasZoom),
    sc = useEditor(selectScene);
  if (!visible || !snap || !z) return null;
  const w = sc.w * z,
    h = sc.h * z,
    x = snap.point[0] * z,
    y = snap.point[1] * z;
  const color = snap.kind === 'Grid' ? '#94e2ff' : snap.kind === 'Anchor' ? '#85ffb7' : '#ffd571';
  const cross = `M${x - 10},${y}h20M${x},${y - 10}v20`;
  return (
    <svg
      aria-hidden="true"
      className={s.frames}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      data-snap-to={snap.kind}
    >
      <path
        d={(snap.vertical ? `M${x} 0V${h}` : '') + (snap.horizontal ? `M0 ${y}H${w}` : '')}
        stroke={color}
        strokeDasharray="4 4"
      />
      <path d={cross} stroke="#0d141b" strokeWidth={3} />
      <path d={cross} stroke={color} />
      <circle cx={x} cy={y} r={5} stroke="#10131a" strokeWidth={3.5} />
      <circle cx={x} cy={y} r={5} stroke={color} strokeWidth={1.7} />
      <text
        x={x + 10}
        y={y - 8}
        fill={color}
        stroke="#11161e"
        strokeWidth={3}
        paintOrder="stroke"
        fontSize={10}
        fontWeight="600"
      >
        {snap.kind}
      </text>
    </svg>
  );
}
