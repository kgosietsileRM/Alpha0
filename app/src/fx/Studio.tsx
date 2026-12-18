import { Patches } from './Patches';
import { useParameter } from '@/components/LiveFields';
import { useLayoutEffect, useRef } from 'react';
import { Icon, styleVars, tip, cmd } from '@/components/controls';
import { useWindowFrame } from '@/components/WindowFrame';
import { Knob } from '@/reel/Knob';
import { pass } from '@/reel/specs';
import type { Settings } from '@/reel/types';
import { useEditor } from '@/state/editor';
import { colors, isLens, tools } from './catalog';
import { closeEffectStudio, useEffectStudio, type Address } from './Launch';
import { resolve, change, type Binding } from './binding';
import { AudioProof } from './AudioProof';
import { PictureProof } from './PictureProof';
import s from './Studio.module.css';

export function EffectStudio() {
  const target = useEffectStudio((s) => s.target);
  return target ? (
    <Active key={target.scene + target.owner + target.unit + target.prefix} target={target} />
  ) : null;
}
function Active({ target }: { target: Address }) {
  useEditor((s) => s.project);
  useEditor((s) => s.ui.scene);
  useEditor((s) => s.ui.frame);
  const binding = resolve(target);
  useLayoutEffect(() => {
    if (!binding) closeEffectStudio();
  }, [!!binding]);
  return binding ? <Face binding={binding} /> : null;
}
function Face({ binding: b }: { binding: Binding }) {
  const playing = useEditor((s) => s.playing);
  const edit = useParameter(),
    ref = useRef<HTMLDivElement>(null);
  const { kind, scope } = b.target,
    spec = tools[kind],
    lens = isLens(kind);
  const window = useWindowFrame(ref, 'Effect editor', {
    width: 578,
    minWidth: 308,
    minHeight: 260,
    key: lens ? 'Effect preview' : 'Audio preview',
  });
  const preview = (patch?: Settings) => {
    if (patch) edit.preview(() => change(b.target, patch));
    else edit.cancel();
  };
  const apply = (patch: Settings) => {
    if (!edit.open) return change(b.target, patch);
    preview(patch);
    edit.finish();
  };
  const unit = pass(b.target.unit, kind, (k) => b.values[k]);
  const v = unit.values,
    tone = colors[spec.group];
  const disabled = b.locked || b.protected.size === Object.keys(spec.params).length;
  const locked = b.locked
    ? 'Locked'
    : b.off
      ? 'Bypassed'
      : b.protected.size
        ? `${b.protected.size} driven`
        : scope === 'node'
          ? 'Node'
          : scope === 'clip'
            ? 'Clip'
            : 'Layer';
  const { source } = b;
  return (
    <div className={s.host} style={styleVars({ '--tone': tone })}>
      <div
        className={s.frame}
        data-effect-editor={kind}
        data-effect-scope={scope}
        role="dialog"
        aria-label={`${spec.title} editor`}
        ref={ref}
        {...window.attributes}
        onKeyDown={(e) => {
          if (window.shortcut(e)) e.stopPropagation();
        }}
      >
        <header {...window.handle}>
          <span>
            <Icon name={spec.icon} size={16} />
          </span>
          <strong>{spec.title}</strong>
          <small>{b.name}</small>
          <Icon name="GripHorizontal" size={17} />
          <button
            type="button"
            {...cmd('play')}
            aria-pressed={playing}
            {...tip(
              playing ? 'Pause timeline|Space' : 'Play timeline|Adjust controls during playback · Space'
            )}
          >
            <Icon name={playing ? 'Pause' : 'Play'} size={13} />
          </button>
          {window.buttons}
          <button type="button" {...tip('Close effect editor')} onClick={closeEffectStudio}>
            <Icon name="X" size={16} />
          </button>
        </header>
        <div className={s.body}>
          <div className={s.bar}>
            <span>{spec.group}</span>
            <small data-flag={!!(b.locked || b.off || b.protected.size)}>{locked}</small>
            <Patches kind={kind} values={v} apply={apply} disabled={disabled} />
          </div>
          {lens ? (
            <PictureProof kind={kind} binding={b} values={v} preview={preview} apply={apply} />
          ) : (
            <AudioProof
              unit={unit}
              editHz={
                b.locked || b.protected.has('hz')
                  ? undefined
                  : (hz, commit) => {
                      if (commit && hz !== undefined) apply({ hz });
                      else preview(hz === undefined ? undefined : { hz });
                    }
              }
              tap={'group' in source ? source : { clip: source.layer, unit: source.unit }}
            />
          )}
          <div className={s.pots}>
            {Object.entries(spec.params).map(([k, d]) => (
              <Knob
                key={k}
                spec={d}
                label={d[0]}
                value={v[k]}
                disabled={b.locked || b.protected.has(k)}
                set={(next) => apply({ [k]: next })}
              />
            ))}
          </div>
          <footer>
            {v.inkHue !== undefined ? (
              <b style={{ background: `hsl(${v.inkHue} ${v.inkSat}% ${v.inkLight}%)` }} />
            ) : (
              <Icon name={lens ? 'ScanEye' : 'Headphones'} size={14} />
            )}
            <div>
              {b.locked
                ? 'Unlock the layer to edit.'
                : b.off
                  ? 'Bypassed in the project. This preview auditions the enabled effect.'
                  : b.protected.size
                    ? 'Driven controls follow their input. Presets only change editable values.'
                    : spec.about}
            </div>
          </footer>
        </div>
        {window.corner}
      </div>
    </div>
  );
}
