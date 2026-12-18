import { LiveColor } from '@/components/LiveFields';
import { Launch } from '@/fx/Launch';
import { lensFor } from '@/fx/catalog';
import { run } from '@/commands/registry';
import { createEffect, createMask } from '@/commands/forms';
import { boxFor } from '@/engine/compositor';
import { Info } from '@/components/PropertyFields';
import { arrangeMask, fxControls, fxParams, fxKey, effectBlends } from '@/model/finishing';
import { val } from '@/model/interpolate';
import { prop } from '@/model/tracks';
import type { Effect, Layer, Mask } from '@/model/types';
import { scene, setValue } from '@/state/access';
import { selectScene, useEditor } from '@/state/editor';
import { editLayer } from '@/state/history';
import { Action, Row, More, Switch, Note, Param, Stat, Pick, type Subject, editChannels } from './Kit';
import s from './InspectorTools.module.css';

function Matte({ layer: l }: Subject) {
  const sc = useEditor(selectScene),
    f = useEditor((st) => st.ui.frame),
    source = sc.layers.find((m) => m.id === l.matte);
  const low = val(l, 'matteBlack', f, sc),
    high = val(l, 'matteWhite', f, sc);
  const keys = ['matteMix', 'matteSoft', 'matteBlack', 'matteWhite'];
  const invert = l.matteMode?.includes('Inverted');
  if (!source)
    return <Note>Choose a track matte above. Then adjust its coverage, edge and levels here.</Note>;
  return (
    <>
      <Stat title={l.matteMode || 'Alpha'} value={source.name} />
      <Param l={l} k="matteMix" name="Mix" range={[0, 100]} unit="%" />
      <Param l={l} k="matteSoft" name="Blur" unit="px" />
      <Param l={l} k="matteBlack" name="Black" range={[0, 100]} unit="%" />
      <Param l={l} k="matteWhite" name="White" range={[0, 100]} unit="%" />
      {low >= high && (
        <Note warn>White is at or below black. Coverage switches sharply at the black point.</Note>
      )}
      <Row>
        <Action
          label={invert ? 'Normal matte' : 'Invert matte'}
          onClick={() =>
            editLayer((o) => {
              o.matteMode = (o.matteMode?.includes('Luma') ? 'Luma' : 'Alpha') + (invert ? '' : ' Inverted');
            })
          }
        />
        <Action
          label="Reset matte"
          icon="RotateCcw"
          onClick={() =>
            editChannels(keys, (o) => {
              keys.forEach((k, j) => setValue(o, k, j === 0 || j === 3 ? 100 : 0));
            })
          }
        />
      </Row>
      <Note>Mix controls how much of the matte is applied. Levels act on coverage before inversion.</Note>
    </>
  );
}
export function CompositeTools({ layer: l }: Subject) {
  if (l.space)
    return (
      <Note>
        Track mattes and shutter sampling apply to flat layers. Use local masks and effects on a 2.5D card.
      </Note>
    );
  return (
    <>
      <More label="Matte refinement" icon="Blend" detail={l.matte ? 'Levels' : undefined}>
        <Matte layer={l} />
      </More>
      {l.type !== 'adjust' && l.type !== 'video' && (
        <More
          label="Motion shutter"
          icon="Timer"
          detail={l.blur ? (l.motionSamples ? `${l.motionSamples}×` : 'Classic') : 'Off'}
        >
          <Switch
            label="Sample motion"
            checked={!!l.blur}
            onChange={(v) =>
              editLayer((o) => {
                o.blur = v;
                if (v && !o.motionSamples) o.motionSamples = 4;
              })
            }
          />
          <Pick
            label="Samples"
            list={['Classic', ...Array.from({ length: 11 }, (_, i) => String(i + 2))]}
            value={l.motionSamples ? String(l.motionSamples) : 'Classic'}
            onChange={(v) =>
              editLayer((o) => {
                o.blur = true;
                if (v === 'Classic') delete o.motionSamples;
                else o.motionSamples = +v;
              })
            }
          />
          {l.motionSamples ? (
            <>
              <Param l={l} k="shutter" name="Angle" unit="°" range={[0, 720]} />
              <Param l={l} k="phaseBlur" name="Phase" unit="°" range={[-360, 360]} />
              <Row>
                {[90, 180, 360].map((n) => (
                  <Action
                    key={n}
                    label={n + '°'}
                    onClick={() =>
                      editChannels(['shutter'], (o) => {
                        o.blur = true;
                        setValue(o, 'shutter', n);
                      })
                    }
                  />
                ))}
              </Row>
              <Note>
                360° spans one frame. Negative phase trails the motion. More samples take longer to render.
              </Note>
            </>
          ) : (
            <Note>
              Choose a sample count to enable a custom shutter. Classic keeps the original frame blend.
            </Note>
          )}
        </More>
      )}
    </>
  );
}
const looks: Record<string, [string, number][]> = {
  'Warm print': [
    ['sepia', 37],
    ['contrast', 113],
    ['vignette', 28],
  ],
  'Neon glow': [
    ['saturation', 164],
    ['glow', 36],
    ['exposure', 0.35],
  ],
  'Two-tone': [
    ['poster', 8],
    ['duo', 100],
  ],
  'Heat haze': [
    ['wave', 9],
    ['blur', 1.5],
  ],
};
export function EffectStack({ layer: l }: Subject) {
  function add(name: string) {
    editLayer((o) => {
      o.bypass = false;
      for (const [type, amount] of looks[name]) {
        createEffect(o, type);
        const fx = o.fx.at(-1)!;
        o.props[fx.id].v = amount;
        if (type === 'glow') fx.color = '#60e8ff';
        if (type === 'wave') prop(o, fxKey(fx.id, 'period')).v = 32;
      }
    });
  }
  return (
    <>
      {!!l.fx.length && (
        <Switch label="Bypass effect stack" checked={!!l.bypass} onChange={() => run('fx-bypass')} />
      )}
      <More label="Quick looks" icon="Sparkles" detail="Stacks">
        <div className={s.compact}>
          {Object.keys(looks).map((name) => (
            <Action key={name} label={name} onClick={() => add(name)} />
          ))}
        </div>
        <Note>Append editable effects to the end of the stack. Undo removes the whole look in one step.</Note>
      </More>
    </>
  );
}
const colorDefaults: Record<string, string> = {
  tint: '#fa7952',
  shadow: '#090717',
  glow: '#ffb975',
  vignette: '#0d081d',
  duo: '#202344',
};
export function EffectTools({ layer: l, item }: { layer: Layer; item: Effect }) {
  const { id, type } = item;
  const kind = lensFor(type);
  const details = fxControls(type);
  const quick = kind ? details[1] : undefined;
  const modify = (edit: (v: Effect) => void) =>
    editLayer((o) => {
      const v = o.fx.find((t) => t.id === id);
      if (v) edit(v);
    });
  const color = (key: 'color' | 'light', title: string, initial: string) => {
    const value = item[key] || initial;
    return (
      <Info label={title}>
        <LiveColor
          className="swatch"
          data-fx-color={key === 'color' ? id : undefined}
          aria-label={title === 'Color' ? 'Effect color' : title}
          disabled={l.lock}
          value={value}
          set={(v) => {
            modify((f) => {
              f[key] = v;
            });
          }}
        />
        <span>{value}</span>
      </Info>
    );
  };
  return (
    <>
      {quick && (
        <Param
          l={l}
          k={fxKey(id, quick)}
          name={fxParams[quick][0]}
          unit={fxParams[quick][4]}
          range={[fxParams[quick][2], fxParams[quick][3]]}
        />
      )}
      <Launch scope="layer" owner={l.id} unit={id} kind={type} />
      {colorDefaults[type] && color('color', type === 'duo' ? 'Shadows' : 'Color', colorDefaults[type])}
      {type === 'duo' && color('light', 'Highlights', '#ffba73')}
      <More label="Mix & options" icon="SlidersHorizontal" detail={item.blend || 'Normal'}>
        <Pick
          label="Effect blend"
          value={item.blend || 'Normal'}
          list={effectBlends}
          onChange={(v) =>
            modify((f) => {
              f.blend = v;
            })
          }
        />
        {details
          .filter((k) => k !== quick)
          .map((k) => {
            const [title, , min, max, unit] = fxParams[k];
            return (
              <Param
                key={k}
                l={l}
                k={fxKey(id, k)}
                name={k === 'mix' ? 'Mix' : title}
                unit={unit}
                range={[min, max]}
              />
            );
          })}
        {type === 'mirror' && (
          <Switch
            label="Mirror vertically"
            checked={!!item.vertical}
            onChange={(v) =>
              modify((f) => {
                f.vertical = v;
              })
            }
          />
        )}
        <Row>
          <Action label="Duplicate" icon="Copy" onClick={() => run('effect-edit', 'duplicate:' + id)} />
          <Action label="Reset" icon="RotateCcw" onClick={() => run('effect-edit', 'reset:' + id)} />
        </Row>
      </More>
    </>
  );
}
function layout(l: Layer, id: string, kind: 'Fit' | 'Circle' | 'Band' | 'Center' | 'Square') {
  const [x, y, w, h] =
    l.type === 'adjust' ? [-scene().w / 2, -scene().h / 2, scene().w, scene().h] : boxFor(l);
  const size =
    kind === 'Square' ? Math.min(Math.abs(val(l, id + 'w')), Math.abs(val(l, id + 'h'))) : Math.min(w, h);
  const targets: Record<string, number> = kind === 'Square' ? {} : { x: x + w / 2, y: y + h / 2 };
  if (kind !== 'Center')
    Object.assign(targets, {
      w: kind === 'Circle' || kind === 'Square' ? size : w,
      h: kind === 'Circle' || kind === 'Square' ? size : kind === 'Band' ? h * 0.33 : h,
    });
  for (const [key, n] of Object.entries(targets)) setValue(l, id + key, n);
}
export function MaskStack({ layer: l }: Subject) {
  function preset(kind: 'Fit' | 'Circle' | 'Band') {
    editLayer((o) => {
      createMask(o, kind === 'Circle' ? 'Ellipse' : 'Rectangle');
      const id = o.masks.at(-1)!.id;
      layout(o, id, kind);
      if (kind === 'Band') prop(o, id + 'soft').v = 18;
    });
  }
  return (
    <More label="Mask presets" icon="SquareDashed" detail="Source bounds">
      <Row>
        <Action label="Frame" icon="Square" onClick={() => preset('Fit')} />
        <Action label="Circle" icon="Circle" onClick={() => preset('Circle')} />
        <Action label="Soft band" onClick={() => preset('Band')} />
      </Row>
      <Note>Append a mask sized to the artwork in layer coordinates.</Note>
      {!!l.masks.length && (
        <Row>
          {[false, true].map((off) => (
            <Action
              key={String(off)}
              label={off ? 'Disable all' : 'Enable all'}
              onClick={() =>
                editLayer((o) => {
                  o.masks.forEach((m) => (m.off = off));
                })
              }
            />
          ))}
        </Row>
      )}
    </More>
  );
}
export function MaskTools({ layer: l, item, index }: { layer: Layer; item: Mask; index: number }) {
  const { id } = item;
  const control = (op: 'up' | 'down' | 'copy') => editLayer((o) => arrangeMask(o, id, op));
  const fit = (mode: 'Center' | 'Fit' | 'Square') =>
    editChannels(
      ['x', 'y', 'w', 'h'].map((k) => id + k),
      (o) => layout(o, id, mode)
    );
  return (
    <More label="Shape & order" icon="Layers" detail={`${index + 1} / ${l.masks.length}`}>
      <Row>
        <Action label="Move up" disabled={index === 0} onClick={() => control('up')} />
        <Action label="Down" disabled={index === l.masks.length - 1} onClick={() => control('down')} />
        <Action label="Duplicate" icon="Copy" onClick={() => control('copy')} />
      </Row>
      {!item.points && (
        <Pick
          label="Outline"
          list={['Ellipse', 'Rectangle']}
          value={item.kind}
          onChange={(kind) =>
            editLayer((o) => {
              o.masks.find((a) => a.id === id)!.kind = kind;
            })
          }
        />
      )}
      {item.kind === 'Rectangle' && !item.points && <Param l={l} k={id + 'round'} name="Corners" unit="px" />}
      <Row>
        <Action label="Center" onClick={() => fit('Center')} />
        <Action label="Fit artwork" onClick={() => fit('Fit')} />
        <Action label="1 : 1" onClick={() => fit('Square')} />
      </Row>
      <Stat title="Outline" value={item.points ? `${item.points.length} vertices` : item.kind} />
      <Note>
        Order matters for Subtract, Intersect and Difference. Duplicates have independent animation.
      </Note>
    </More>
  );
}
