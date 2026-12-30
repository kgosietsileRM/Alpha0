import { useEditor, patchUI, readUI } from '@/state/editor';
import { cur, scene } from '@/state/access';
import { editLayer } from '@/state/history';
import { lockedArt } from '@/flat/context';
import { say } from '@/app/overlays';
import type { Stroke, DrawingLayer } from '@/model/types';
import { Icon, cmd, tip } from '@/components/controls';
import { isBox, pathsFor, radiusKinds } from './figures';
import { setSmooth } from './curves';
import { tools } from './tools';
import type { Form } from './types';
import { adjust, ColorField, FormControls, Glyph, NumberBox, ToggleBox } from './Controls';
import { BrushPicker } from '@/components/Pickers';
import s from './Ink.module.css';

export function ObjectEditor({ l, id, ink }: { l: DrawingLayer; id: number; ink: Stroke }) {
  const marker = useEditor((st) => st.ui.anchor2),
    tracing = useEditor((st) => st.ui.trace2);
  const art = ink.art!,
    f = art.live,
    t = f?.type || art.kind,
    flare = t === 'flare';
  const paths = pathsFor(art),
    count = paths.reduce((n, p) => n + p.knots.length, 0);
  const edit = (fn: (s: Stroke) => void) => {
    const current = cur();
    if (!current || lockedArt(scene(), current)) return say('Unlock the artwork to edit it', 'Lock');
    editLayer((layer) => {
      const s = layer.drawings?.[id]?.strokes[0];
      if (s?.art) fn(s);
    });
  };
  const update = (delta: Partial<Form>) =>
    edit((s) => {
      s.art = { ...s.art!, live: { ...s.art!.live!, ...delta } };
    });
  const open = paths.length === 1 && !paths[0].closed && count >= 2;
  const closed = paths.every((p) => p.closed),
    canClose = !f && paths.length === 1 && count >= 3;
  const chosen = marker?.id === l.id && marker.stroke === 0 && marker.drawing === id && marker;
  const selected = chosen && !f && paths[chosen.path]?.knots[chosen.knot];
  return (
    <div className={s.inspector} data-ink-inspector={t}>
      <div className={s.intro}>
        <Glyph id={t} size={16} />
        <b>
          {f
            ? tools[t].name
            : art.kind === 'blob'
              ? 'Filled path'
              : paths.length > 1
                ? 'Compound path'
                : closed
                  ? 'Closed path'
                  : 'Open path'}
        </b>
        <small>{f ? 'Live' : count + ' anchors'}</small>
      </div>
      {f && (
        <>
          <FormControls
            type={f.type}
            data={f}
            edit={(delta) => {
              update(delta);
              adjust(delta);
            }}
          />
          {radiusKinds(f.type) ? (
            <NumberBox
              label="Radius"
              unit="px"
              value={f.width / 2}
              step={0.1}
              min={0.1}
              max={50000}
              onSet={(v) => update({ width: v * 2, height: v * 2 })}
            />
          ) : (
            <NumberBox
              label={isBox(f.type) ? 'Width' : flare ? 'Reach' : 'Length'}
              unit="px"
              min={0.1}
              max={100000}
              step={0.1}
              value={f.width}
              onSet={(width) => update({ width })}
            />
          )}
          {isBox(f.type) && (
            <NumberBox
              label="Height"
              unit="px"
              min={0.1}
              max={100000}
              step={0.1}
              value={f.height}
              onSet={(height) => update({ height })}
            />
          )}
          <NumberBox
            label="Angle"
            min={-3600}
            max={3600}
            step={0.1}
            unit="°"
            value={f.angle}
            onSet={(angle) => update({ angle })}
          />
        </>
      )}
      {selected && chosen && (
        <div className={s.point}>
          <div className={s.intro}>
            <b>Anchor {chosen.knot + 1}</b>
            <button type="button" {...cmd('ink-delete')} {...tip('Remove selected anchor')}>
              <Icon name="Trash2" size={14} />
            </button>
          </div>
          {(['X', 'Y'] as const).map((label, i) => (
            <NumberBox
              key={label}
              label={'Local ' + label}
              unit="px"
              value={selected.p[i]}
              min={-100000}
              max={100000}
              step={0.1}
              onSet={(v) =>
                edit((st) => {
                  st.art!.paths[chosen.path].knots[chosen.knot].p[i] = v;
                })
              }
            />
          ))}
          <div className={s.pair}>
            {['Corner', 'Smooth'].map((a, i) => (
              <button
                type="button"
                key={a}
                aria-pressed={!!selected.smooth === !!i}
                onClick={() => edit((st) => setSmooth(st.art!.paths[chosen.path], chosen.knot, !!i))}
              >
                {a}
              </button>
            ))}
          </div>
        </div>
      )}
      {flare ? (
        <ColorField
          label="Light color"
          color={ink.color}
          onSet={(color) => edit((st) => (st.color = color))}
        />
      ) : (
        <>
          {closed && f?.type !== 'grid' && f?.type !== 'polar' && (
            <>
              <div className={s.pair}>
                <ToggleBox
                  label="Fill"
                  value={!!art.fill}
                  change={(v) =>
                    edit((st) => {
                      st.art!.fill = v ? st.art!.paint?.first || readUI().ink : undefined;
                      if (!v && !st.w) st.w = readUI().options2.weight;
                    })
                  }
                />
                <ToggleBox
                  label="Stroke"
                  value={ink.w > 0}
                  change={(v) =>
                    edit((st) => {
                      st.w = v ? readUI().options2.weight : 0;
                      if (v && !st.art!.profile) st.art!.profile = readUI().options2.profile;
                      if (!v && !st.art!.fill) st.art!.fill = st.art!.paint?.first || st.color;
                    })
                  }
                />
              </div>
              {art.fill && (
                <ColorField
                  label="Fill color"
                  color={art.fill}
                  onSet={(color) =>
                    edit((st) => {
                      st.art!.fill = color;
                      if (st.art!.paint) st.art!.paint = { ...st.art!.paint, first: color };
                    })
                  }
                />
              )}
            </>
          )}
          {art.paint && art.fill && (
            <>
              <ColorField
                label="End color"
                color={art.paint.last}
                onSet={(last) =>
                  edit((st) => {
                    st.art!.paint = { ...st.art!.paint!, last };
                  })
                }
              />
              <div className={s.pair}>
                <button type="button" {...cmd('art-tool', art.paint.nodes?.length ? 'mesh' : 'gradient')}>
                  {art.paint.nodes?.length ? 'Edit mesh' : art.paint.type}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    edit((st) => {
                      delete st.art!.paint;
                    })
                  }
                >
                  Solid fill
                </button>
              </div>
            </>
          )}
          {ink.w > 0 && (
            <>
              <ColorField
                label="Vector color"
                color={ink.color}
                onSet={(color) => edit((st) => (st.color = color))}
              />
              <NumberBox
                label="Vector width"
                min={0.1}
                max={500}
                step={0.1}
                value={ink.w}
                unit="px"
                onSet={(v) => edit((st) => (st.w = v))}
              />
              <BrushPicker
                value={art.profile || 'Round'}
                onChange={(tip) => edit((st) => (st.art!.profile = tip))}
              />
            </>
          )}
        </>
      )}
      <NumberBox
        label="Ink opacity"
        min={1}
        max={100}
        unit="%"
        value={Math.round((ink.alpha ?? 1) * 100)}
        onSet={(v) => edit((st) => (st.alpha = v / 100))}
      />
      {!flare && (
        <div className={s.pair}>
          <button type="button" {...cmd('ink-tool', 'anchor')}>
            <Glyph id="anchor" size={14} />
            Edit anchors
          </button>
          {canClose && (
            <button type="button" {...cmd('ink-closed')}>
              {closed ? 'Open path' : 'Close path'}
            </button>
          )}
          {open && !tracing && (
            <button type="button" {...cmd('ink-continue')} {...tip('Continue path with Pen')}>
              Continue
            </button>
          )}
          {tracing && 'layer' in tracing && (
            <button type="button" {...cmd('ink-finish')}>
              <Icon name="Check" size={13} />
              Finish
            </button>
          )}
        </div>
      )}
      {f && !flare && <p>Editing anchors turns this live shape into a path.</p>}
      <button
        type="button"
        className={s.sample}
        onClick={() =>
          patchUI({ ink: art.fill || ink.color, brushOpacity: Math.round((ink.alpha ?? 1) * 100) })
        }
      >
        <Icon name="Palette" size={14} />
        Use this color
      </button>
    </div>
  );
}
