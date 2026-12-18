import { Icon, tip } from '@/components/controls';
import { rigs, softbox, type Rig } from './lighting';
import s from './LightBar.module.css';
export function LightBar({ light, set }: { light: Rig; set: (l: Rig) => void }) {
  const pair = rigs[light.name];
  const value = (light.exposure > 0 ? '+' : '') + light.exposure.toFixed(1);
  return (
    <div data-preview-rig={light.name} className={s.row}>
      <span
        aria-hidden="true"
        style={{ background: `linear-gradient(125deg,${pair.key} 45%,${pair.fill} 55%)` }}
      />
      <select
        aria-label="Preview lighting"
        value={light.name}
        onChange={(e) => set({ ...light, name: e.target.value as Rig['name'] })}
      >
        {Object.keys(rigs).map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
      <Icon name="Sun" size={14} />
      <input
        type="range"
        aria-label="Preview exposure"
        min={-2}
        max={2}
        step={0.1}
        value={light.exposure}
        onChange={(e) => set({ ...light, exposure: +e.target.value })}
        onDoubleClick={() => set({ ...light, exposure: 0 })}
      />
      <output>{value} EV</output>
      <button
        type="button"
        {...tip('Reset preview lighting|Lighting affects the proof only')}
        onClick={() => set(softbox)}
      >
        <Icon name="RotateCcw" size={14} />
      </button>
    </div>
  );
}
