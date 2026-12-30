import { useState, type ReactNode } from 'react';
import { cmd, Icon, tip } from '@/components/controls';
import { isArt, liquids, symbols } from '@/art/catalog';
import { ArtOptions, SelectionOptions } from '@/art/Options';
import { activeRegion, usePixel } from '@/art/pixel/surface';
import { setting } from '@/art/memory';
import { blends, tips, actions } from '@/art/types';
import { activePath } from '@/art/layers';
import { adjust, ColorField, NumberBox, ToggleBox, ToolOptions } from '@/ink/Controls';
import { isFigure, isInk, isPen, editTools } from '@/ink/tools';
import { isBox } from '@/ink/figures';
import { paintOverlay } from '@/engine/compositor';
import { patchUI, readUI, selectCurrent, useEditor, useView } from '@/state/editor';
import { cur, scene } from '@/state/access';
import { baseValue } from '@/model/interpolate';
import type { Tool } from '@/model/types';
import { hasRatio, canSnap, canAim, keyCaptions, latch, marquee, useContact } from './contact';
import {
  colors,
  dynamics,
  fields,
  freeStroke,
  mirrors,
  rasterBrush,
  ratios,
  selectionTool,
  tones,
} from './recipes';
import { pressureCurves, responses } from './trail';
import { mirrored } from './symmetry';
import {
  activeEdit,
  affine,
  editPath,
  paintUpdate,
  shapeUpdate,
  stepKnot,
  adjustWidth,
  gradientSpan,
  adjustGradient,
} from './edits';
import s from './Palette.module.css';
import { Select, type SelectOption } from '@/components/FormControls';
import { nibOptions } from '@/components/Pickers';

export function Title({ children }: { children: ReactNode }) {
  return (
    <div className={s.heading}>
      {children}
      <i />
    </div>
  );
}
function Pick<T extends string>({
  name,
  value,
  choices,
  onSet,
  list,
}: {
  name: string;
  value: T;
  choices: readonly T[];
  onSet: (value: T) => void;
  list?: SelectOption[];
}) {
  return (
    <label className={s.pick}>
      <span>{name}</span>
      <Select
        className={s.fieldSelect}
        ariaLabel={name}
        value={value}
        onChange={(v) => onSet(v as T)}
        options={list ?? choices.map((v) => ({ value: v, label: v }))}
      />
    </label>
  );
}
function Pair({ children }: { children: ReactNode }) {
  return <div className={s.pair}>{children}</div>;
}
function Shortcuts({ tool: t, pixel }: { tool: Tool; pixel: boolean }) {
  const keys = useContact(),
    fill = useEditor((st) => st.ui.art.fill),
    captions = keyCaptions(t === 'bucket' && fill === 'Gradient' ? 'gradient' : t, pixel);
  if (!captions.some(Boolean)) return null;
  return (
    <div className={s.latch} role="group" aria-label="Lock a modifier while drawing">
      {captions.map((name, j) => {
        const key = (['shift', 'alt', 'ctrl'] as const)[j];
        return (
          name && (
            <button
              key={name}
              type="button"
              aria-pressed={keys[key]}
              title="Tap to latch or release for this tool"
              onClick={() => {
                latch(key);
                paintOverlay();
              }}
            >
              <kbd>{['Shift', 'Alt', 'Ctrl'][j]}</kbd>
              {name}
            </button>
          )
        );
      })}
    </div>
  );
}
function Swatches({ tool: t }: { tool: Tool }) {
  const { ink, secondary } = useView((u) => ({ ink: u.ink, secondary: u.art.secondary }));
  const pair = ['gradient', 'bucket', 'pattern', 'liveFill', 'mesh', 'patch'].includes(t);
  const choices = [
    '#f3f5ff',
    '#191b24',
    '#83899b',
    '#ff5659',
    '#ff784b',
    '#ffc754',
    '#65d2a6',
    '#52c9e6',
    '#5478ec',
    '#a787ff',
    '#f895ca',
  ];
  return (
    <div role="group" className={s.swatches} aria-label="Quick colors">
      {choices.map((color) => (
        <button
          key={color}
          type="button"
          title={color}
          aria-label={'Use ' + color}
          aria-pressed={color === ink}
          style={{ background: color }}
          onClick={() => patchUI({ ink: color })}
        />
      ))}
      {pair && (
        <button
          type="button"
          {...tip('Swap colors')}
          onClick={() => patchUI({ ink: secondary, art: { ...readUI().art, secondary: ink } })}
        >
          <Icon name="ArrowLeftRight" size={15} />
        </button>
      )}
    </div>
  );
}
function Selection() {
  const a = useEditor((st) => st.ui.art);
  useEditor(selectCurrent);
  usePixel((st) => st.area);
  const active = activeRegion();
  return (
    <>
      <SelectionOptions />
      {active && (
        <>
          <ToggleBox
            label="Show selection tint"
            value={a.showMask}
            change={(showMask) => {
              setting({ showMask });
              paintOverlay();
            }}
          />
          <NumberBox
            label="Edge radius"
            value={a.refine}
            min={1}
            max={100}
            unit="px"
            onSet={(refine) => setting({ refine })}
          />
          <Pair>
            {['Expand', 'Contract', 'Feather'].map((label) => (
              <button type="button" key={label} {...cmd('art-pixel', label.toLowerCase())}>
                {label}
              </button>
            ))}
          </Pair>
        </>
      )}
      <button className={s.action} type="button" {...cmd('paint-layer', 'keep-tool')}>
        <Icon name="SquarePlus" size={15} />
        New blank paint layer
      </button>
    </>
  );
}
function WidthControls({ points }: { points: { t: number; scale: number }[] }) {
  const [chosen, choose] = useState<number | undefined>();
  const index = Math.min(chosen ?? Infinity, points.length - 1),
    point = points[index];
  const edit = (a: Parameters<typeof adjustWidth>[0], v = 0) => {
    const next = adjustWidth(a, index, v);
    if (typeof next === 'number') choose(next);
  };
  return (
    <>
      <Title>
        Width profile · {points.length} {points.length === 1 ? 'point' : 'points'}
      </Title>
      {point && (
        <>
          <div className={s.step}>
            <button
              type="button"
              {...tip('Previous width point')}
              onClick={() => choose((index - 1 + points.length) % points.length)}
            >
              <Icon name="ChevronLeft" size={15} />
            </button>
            <span className={s.progress}>
              Point {index + 1} of {points.length}
            </span>
            <button
              type="button"
              {...tip('Next width point')}
              onClick={() => choose((index + 1) % points.length)}
            >
              <Icon name="ChevronRight" size={15} />
            </button>
          </div>
          <NumberBox
            label="Along path"
            value={100 * point.t}
            min={0}
            max={100}
            unit="%"
            step={0.1}
            slide={false}
            onSet={(n) => edit('location', n)}
          />
          <NumberBox
            label="Relative width"
            value={point.scale * 100}
            min={0.1}
            max={3200}
            unit="%"
            step={0.1}
            slide={false}
            onSet={(n) => edit('size', n)}
          />
        </>
      )}
      <Pair>
        <button type="button" onClick={() => edit('add')} disabled={points.length >= 128}>
          Add width point
        </button>
        <button type="button" disabled={!point} onClick={() => edit('delete')}>
          Remove point
        </button>
      </Pair>
    </>
  );
}
function GradientControls() {
  const g = gradientSpan();
  if (!g) return null;
  return (
    <>
      <Title>Selected gradient</Title>
      <NumberBox
        label="Gradient angle"
        value={g.angle}
        min={-360}
        max={360}
        unit="°"
        step={0.1}
        slide={false}
        onSet={(n) => adjustGradient('angle', n)}
      />
      <NumberBox
        label="Gradient length"
        value={g.length}
        min={0.01}
        max={1e6}
        unit="px"
        step={0.1}
        slide={false}
        onSet={(n) => adjustGradient('length', n)}
      />
      <Pair>
        <button type="button" onClick={() => paintUpdate()}>
          Apply to shape
        </button>
        <button type="button" onClick={() => paintUpdate(true)}>
          Reverse gradient
        </button>
      </Pair>
    </>
  );
}
function PathActions({ t }: { t: Tool }) {
  const tolerance = useEditor((st) => st.ui.art.smoothingLimit);
  useEditor((st) => st.ui.anchor2);
  useEditor((st) => st.ui.frame);
  useEditor((st) => st.revision);
  useEditor(selectCurrent);
  const a = activeEdit();
  if (!a) return <p>Choose an unlocked vector contour to edit its points.</p>;
  const { world, i, geometry, knot, has, target } = a;
  const count = geometry.knots.length;
  return (
    <>
      {t === 'width' && (
        <WidthControls key={target.layer.id + ':' + target.drawing} points={target.art.widths ?? []} />
      )}
      <Title>
        Selected path · {count} {count === 1 ? 'point' : 'points'}
      </Title>
      {['anchor', 'insert', 'remove', 'direct', 'curvature'].includes(t) && (
        <>
          <div className={s.step}>
            <button type="button" {...tip('Previous anchor')} onClick={() => stepKnot(-1)}>
              <Icon name="ChevronLeft" size={15} />
            </button>
            <button type="button" onClick={() => stepKnot(0)}>
              {has ? `Anchor ${i + 1} of ${count}` : 'Select first anchor'}
            </button>
            <button type="button" {...tip('Next anchor')} onClick={() => stepKnot(1)}>
              <Icon name="ChevronRight" size={15} />
            </button>
          </div>
          {has && (
            <>
              {(['X', 'Y'] as const).map((k, j) => (
                <NumberBox
                  key={k}
                  label={'Canvas ' + k}
                  unit="px"
                  value={world[j]}
                  min={-100000}
                  max={100000}
                  step={0.1}
                  slide={false}
                  onSet={(v) => editPath('place', j ? [world[0], v] : [v, world[1]])}
                />
              ))}
              {(['i', 'o'] as const).map((side) => {
                const handle = knot[side];
                if (!handle) return null;
                const hw = target.to(handle);
                return (
                  <div key={side}>
                    {(['X', 'Y'] as const).map((k, j) => (
                      <NumberBox
                        key={k}
                        label={(side === 'i' ? 'In handle ' : 'Out handle ') + k}
                        unit="px"
                        value={hw[j]}
                        min={-100000}
                        max={100000}
                        step={0.1}
                        slide={false}
                        onSet={(v) =>
                          editPath(side === 'i' ? 'placeIn' : 'placeOut', j ? [hw[0], v] : [v, hw[1]])
                        }
                      />
                    ))}
                  </div>
                );
              })}
              <div className={s.nudge}>
                <span>Nudge 1 px</span>
                {['Left', 'Up', 'Down', 'Right'].map((k, j) => (
                  <button
                    key={k}
                    type="button"
                    {...tip('Nudge ' + k.toLowerCase())}
                    onClick={() =>
                      editPath('move', [j === 0 ? -1 : j === 3 ? 1 : 0, j === 1 ? -1 : j === 2 ? 1 : 0])
                    }
                  >
                    <Icon name={'Arrow' + k} size={15} />
                  </button>
                ))}
              </div>
              <Pair>
                <button type="button" onClick={() => editPath(knot.smooth ? 'corner' : 'smooth')}>
                  {knot.smooth ? 'Make corner' : 'Make smooth'}
                </button>
                <button
                  type="button"
                  onClick={() => editPath('split')}
                  disabled={!geometry.closed && (!i || i === count - 1)}
                >
                  Split here
                </button>
              </Pair>
            </>
          )}
        </>
      )}
      <Pair>
        <button type="button" onClick={() => editPath('reverse')}>
          Reverse path
        </button>
        <button type="button" onClick={() => editPath('close')} disabled={count < 3}>
          {geometry.closed ? 'Open contour' : 'Close contour'}
        </button>
      </Pair>
      {target.art.widths?.length ? (
        <button type="button" className={s.action} onClick={() => editPath('width')}>
          Restore uniform width
        </button>
      ) : null}
      {count > 3 && (
        <>
          <NumberBox
            label="Simplify tolerance"
            unit="px"
            min={0.1}
            step={0.1}
            max={24}
            value={tolerance}
            onSet={(smoothingLimit) => setting({ smoothingLimit })}
          />
          <button type="button" className={s.action} onClick={() => editPath('simplify')}>
            Simplify path
          </button>
        </>
      )}
      {target.art.live && <p>Editing a contour turns the live shape into a path.</p>}
    </>
  );
}
function TransformActions({ t }: { t: Tool }) {
  const frame = useEditor((st) => st.ui.frame);
  useEditor(selectCurrent);
  const l = cur();
  if (
    !l ||
    !l.props.x ||
    l.space ||
    !['vector', 'shape', 'drawing', 'text', 'solid', 'image', 'group', 'video', 'comp', 'guide'].includes(
      l.type
    )
  )
    return null;
  const number = (key: string, label: string, min: number, max: number, unit = '') => (
    <NumberBox
      slide={false}
      label={label}
      value={baseValue(l, key, frame, scene())}
      min={min}
      max={max}
      step={0.1}
      unit={unit}
      onSet={(v) => affine(key, v, true)}
    />
  );
  return (
    <>
      <Title>Transform · {l.name.slice(0, 24)}</Title>
      {t === 'free' && (
        <>
          {number('x', 'Position X', -1e6, 1e6, 'px')}
          {number('y', 'Position Y', -1e6, 1e6, 'px')}
        </>
      )}
      {['rotateArt', 'free', 'reflect'].includes(t) && (
        <>
          {number('rot', 'Rotation', -36000, 36000, '°')}
          <Pair>
            {[-90, -15, 15, 90].map((d) => (
              <button key={d} type="button" onClick={() => affine('rot', d)}>
                {d > 0 ? '+' : ''}
                {d}°
              </button>
            ))}
          </Pair>
        </>
      )}
      {['scaleArt', 'free'].includes(t) && (
        <>
          {number('sx', 'Scale X', -100000, 100000, '%')}
          {number('sy', 'Scale Y', -100000, 100000, '%')}
        </>
      )}
      {['scaleArt', 'free'].includes(t) && (
        <Pair>
          {[0.5, 1.25, 2].map((d) => (
            <button key={d} type="button" onClick={() => affine('scale', d)}>
              {d}×
            </button>
          ))}
        </Pair>
      )}
      {['shear', 'free'].includes(t) && number('skew', 'Shear angle', -85, 85, '°')}
      {['free', 'reflect'].includes(t) && (
        <Pair>
          <button type="button" onClick={() => affine('sx', -1)}>
            <Icon name="FlipHorizontal" size={14} />
            Flip X
          </button>
          <button type="button" onClick={() => affine('sy', -1)}>
            <Icon name="FlipVertical" size={14} />
            Flip Y
          </button>
        </Pair>
      )}
    </>
  );
}
function StrokeSettings({ t, pixel }: { t: Tool; pixel: boolean }) {
  const a = useEditor((st) => st.ui.art),
    device = useContact((st) => st.device);
  const dab = rasterBrush(t) && !['pxPencil', 'quick'].includes(t),
    tone = ['dodge', 'burn', 'sponge'].includes(t),
    effect =
      isArt(t) && (liquids.includes(t) || (symbols.includes(t) && t !== 'spray' && t !== 'styleSymbols'));
  return (
    <>
      {dab && (
        <>
          <Pick
            name="Tip shape"
            choices={tips}
            list={nibOptions(tips)}
            value={a.nib}
            onSet={(nib) => setting({ nib })}
          />
          {a.nib === 'Chisel' && (
            <NumberBox
              label="Nib angle"
              value={a.tilt}
              min={-180}
              max={180}
              unit="°"
              onSet={(tilt) => setting({ tilt })}
            />
          )}
          {t !== 'patch' && (
            <NumberBox
              label="Spacing"
              value={a.dabGap}
              min={2}
              max={200}
              unit="%"
              onSet={(dabGap) => setting({ dabGap })}
            />
          )}
        </>
      )}
      {tone && <Pick name="Tonal range" value={a.tone} choices={tones} onSet={(tone) => setting({ tone })} />}
      {['blurBrush', 'sharpen'].includes(t) && (
        <NumberBox
          label="Filter radius"
          value={a.blurSize}
          min={0}
          max={32}
          unit={a.blurSize ? 'px' : 'auto'}
          onSet={(blurSize) => setting({ blurSize })}
        />
      )}
      {pixel && fields.includes(t) && (
        <>
          <Pick
            name="Blend mode"
            choices={blends}
            value={a.mixMode}
            onSet={(mixMode) => setting({ mixMode })}
          />
          <ToggleBox
            label="Lock transparency"
            value={a.lockAlpha}
            change={(lockAlpha) => setting({ lockAlpha })}
          />
        </>
      )}
      {freeStroke(t) && (
        <>
          <Title>Stroke control</Title>
          {t !== 'pxPencil' && (
            <NumberBox
              label="Stabilizer"
              min={0}
              max={100}
              unit="%"
              value={a.steady}
              onSet={(steady) => setting({ steady })}
            />
          )}
          {dynamics(t) && (
            <>
              <Pick
                name={effect ? 'Strength input' : 'Width input'}
                choices={responses}
                value={a.response}
                onSet={(response) => setting({ response })}
              />
              {a.response !== 'Fixed' && (
                <Pick
                  name="Response curve"
                  choices={pressureCurves}
                  value={a.pressureCurve}
                  onSet={(pressureCurve) => setting({ pressureCurve })}
                />
              )}
              {a.response !== 'Fixed' && (
                <NumberBox
                  label={effect ? 'Min. strength' : 'Min. size'}
                  value={a.minimum}
                  min={1}
                  max={100}
                  unit="%"
                  onSet={(minimum) => setting({ minimum })}
                />
              )}
              {a.response === 'Pen pressure' && device !== 'pen' && (
                <p>
                  Pressure turns on with a pen. For variable strokes with a mouse or finger, choose Speed.
                </p>
              )}
            </>
          )}
          {mirrored(t) && (
            <Pick
              name="Mirror across canvas"
              value={a.mirror}
              choices={mirrors}
              onSet={(mirror) => {
                setting({ mirror });
                paintOverlay();
              }}
            />
          )}
        </>
      )}
    </>
  );
}
function InkExtras({ tool: t }: { tool: Tool }) {
  const p = useEditor((st) => st.ui.options2),
    trace = useEditor((st) => st.ui.trace2);
  return (
    <>
      {isPen(t) && trace && (
        <Pair>
          {'layer' in trace && (
            <button type="button" {...cmd('ink-close')}>
              Close path
            </button>
          )}
          <button type="button" {...cmd('ink-finish')}>
            Finish path
          </button>
        </Pair>
      )}
      {t === 'pencil' && (
        <ToggleBox
          label="Close loops automatically"
          value={p.autoClose}
          change={(autoClose) => adjust({ autoClose })}
        />
      )}
      {t === 'blob' && (
        <ToggleBox
          label="Merge matching fills"
          value={p.mergeBlob}
          change={(mergeBlob) => adjust({ mergeBlob })}
        />
      )}
      {isInk(t) && isFigure(t) && (
        <>
          {activePath()?.art.live?.type === t && (
            <button type="button" className={s.action} onClick={shapeUpdate}>
              <Icon name="Check" size={14} />
              Apply style &amp; settings to selected shape
            </button>
          )}
          {['arc', 'line'].includes(t) && (
            <NumberBox
              label="Snap angle"
              min={1}
              max={90}
              value={p.stepAngle}
              unit="°"
              onSet={(stepAngle) => adjust({ stepAngle })}
            />
          )}
          <Title>Single tap size</Title>
          <NumberBox
            label={
              isBox(t)
                ? 'Tap width'
                : t === 'arc' || t === 'line' || t === 'flare'
                  ? 'Tap length'
                  : 'Tap radius'
            }
            min={0}
            max={10000}
            value={p.tapWidth}
            unit={p.tapWidth ? 'px' : 'auto'}
            onSet={(tapWidth) => adjust({ tapWidth })}
          />
          {isBox(t) && (
            <NumberBox
              label="Tap height"
              min={0}
              max={10000}
              value={p.tapHeight}
              unit={p.tapHeight ? 'px' : 'auto'}
              onSet={(tapHeight) => adjust({ tapHeight })}
            />
          )}
        </>
      )}
    </>
  );
}
function Legacy({ t }: { t: Tool }) {
  const { ink, pen, shape, brushOpacity } = useView((u) => ({
    ink: u.ink,
    pen: u.pen,
    shape: u.shape,
    brushOpacity: u.brushOpacity,
  }));
  return (
    <>
      {t === 'shape' && (
        <Pick
          name="Shape type"
          value={shape || 'Rectangle'}
          choices={['Rectangle', 'Ellipse', 'Triangle', 'Star']}
          onSet={(shape) => patchUI({ shape })}
        />
      )}
      {t === 'brush' && (
        <>
          <NumberBox
            label="Stroke diameter"
            min={1}
            max={500}
            unit="px"
            value={pen}
            onSet={(pen) => patchUI({ pen })}
          />
          <NumberBox
            label="Opacity"
            min={1}
            max={100}
            unit="%"
            value={brushOpacity}
            onSet={(brushOpacity) => patchUI({ brushOpacity })}
          />
        </>
      )}
      {(t === 'brush' || t === 'shape') && (
        <ColorField label="Ink color" color={ink} onSet={(ink) => patchUI({ ink })} />
      )}
    </>
  );
}
export function ToolFields({ tool: t }: { tool: Tool }) {
  const { a, pixel, trace } = useView((u) => ({ a: u.art, pixel: u.artMode === 'pixel', trace: u.trace2 }));
  const selected = useEditor(selectCurrent),
    frame = useEditor((st) => st.ui.frame);
  const edit =
    (isInk(t) && editTools.has(t)) ||
    ['direct', 'reshape', 'pathSelect', 'width', 'scissors', 'knife'].includes(t);
  const canApply = t === 'gradient' && !pixel && selected && activePath()?.art.paint;
  const ink = isInk(t);
  return (
    <>
      <Shortcuts tool={t} pixel={pixel} />
      {pixel && selectionTool(t) && (
        <Pick
          name="Selection mode"
          value={a.maskMode}
          choices={actions}
          onSet={(maskMode) => setting({ maskMode })}
        />
      )}
      {marquee(t) && (
        <ToggleBox
          label="Draw selection from center"
          value={a.fromCenter}
          change={(fromCenter) => setting({ fromCenter })}
        />
      )}
      {hasRatio(t) && (
        <Pick name="Aspect ratio" choices={ratios} value={a.aspect} onSet={(aspect) => setting({ aspect })} />
      )}
      {ink ? <ToolOptions tool={t} /> : isArt(t) ? <ArtOptions t={t} /> : <Legacy t={t} />}
      {colors(t) && !['count', 'note'].includes(t) && <Swatches tool={t} />}
      {ink && <InkExtras tool={t} />}
      {t === 'gradient' && !pixel && (
        <>
          <p>Drag an endpoint to move it. Tap it to use the foreground color at that end.</p>
          {canApply && !canApply.nodes?.length && <GradientControls />}
        </>
      )}
      {['directColor', 'sample'].includes(t) && (
        <Pick
          name="Sample area"
          choices={['1 × 1', '3 × 3', '5 × 5', '9 × 9', '15 × 15']}
          value={`${a.sampleSize} × ${a.sampleSize}`}
          onSet={(v) => {
            setting({ sampleSize: parseInt(v) });
            paintOverlay();
          }}
        />
      )}
      {edit && !trace && <PathActions t={t} />}
      {['select', 'pathSelect', 'free', 'rotateArt', 'scaleArt', 'reflect', 'shear'].includes(t) && (
        <TransformActions t={t === 'select' || t === 'pathSelect' ? 'free' : t} />
      )}
      <StrokeSettings t={t} pixel={pixel} />
      {pixel && (isArt(t) || t === 'paintbrush' || t === 'brush') && <Selection key={frame} />}
      {canAim(t) && (
        <NumberBox
          label="Pick radius"
          value={a.pickRange}
          min={3}
          max={32}
          unit="px"
          onSet={(pickRange) => setting({ pickRange })}
        />
      )}
      {canSnap(t) && (
        <>
          <ToggleBox
            label="Snap to artwork"
            value={a.snapNearby}
            change={(snapNearby) => setting({ snapNearby })}
          />
          {a.snapNearby && (
            <p>Catch nearby anchors, bounds and canvas guides. Hold Ctrl or ⌘ to bypass snapping.</p>
          )}
          <ToggleBox
            label="Snap to drawing grid"
            value={a.snapPoints}
            change={(snapPoints) => {
              setting({ snapPoints });
              paintOverlay();
            }}
          />
          {a.snapPoints && (
            <NumberBox
              label="Grid spacing"
              min={1}
              max={1000}
              unit="px"
              value={a.snapStep}
              onSet={(snapStep) => {
                setting({ snapStep });
                paintOverlay();
              }}
            />
          )}
        </>
      )}
      <ToggleBox label="Live measurements" value={a.feedback} change={(feedback) => setting({ feedback })} />
    </>
  );
}
