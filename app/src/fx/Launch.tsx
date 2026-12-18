import { create } from 'zustand';
import { Icon, styleVars, tip } from '@/components/controls';
import { readUI } from '@/state/editor';
import { isStudio, colors, tools, lensFor, type StudioKind } from './catalog';
import s from './Studio.module.css';

export interface Address {
  scope: 'layer' | 'clip' | 'node';
  owner: string;
  unit: string;
  prefix?: string;
  scene: string;
  kind: StudioKind;
}
export const useEffectStudio = create<{ target?: Address }>(() => ({}));
export function closeEffectStudio() {
  useEffectStudio.setState({ target: undefined });
}
export function Launch({
  kind: key,
  scope,
  owner,
  unit,
  prefix,
  small,
}: { kind: string; small?: boolean } & Omit<Address, 'scene' | 'kind'>) {
  const kind = scope === 'layer' ? lensFor(key) : key;
  if (!kind || !isStudio(kind)) return null;
  const { group, title, icon } = tools[kind];
  return (
    <button
      type="button"
      data-open-effect={kind}
      {...tip(`Open ${title} editor|Presets · Before / after`)}
      className={s.launch}
      data-small={small || undefined}
      style={styleVars({ '--tone': colors[group] })}
      onClick={(e) => {
        // Keep Space available to the transport after a pointer launch.
        if (e.detail) e.currentTarget.blur();
        useEffectStudio.setState({ target: { scene: readUI().scene, scope, owner, unit, kind, prefix } });
      }}
    >
      <Icon name={small ? 'SlidersHorizontal' : icon} size={14} />
      {!small && (
        <>
          <span>Effect editor</span>
          <small>{group}</small>
          <Icon name="ArrowUpRight" size={13} />
        </>
      )}
    </button>
  );
}
