import { areas, graphs, isArt, typeTools } from '@/art/catalog';
import { letterControls } from '@/art/objects';
import { activePath, currentDrawing } from '@/art/layers';
import { setting } from '@/art/memory';
import { changeGrid, grid } from '@/art/perspective';
import { activeRegion, usePixel } from '@/art/pixel/surface';
import { rotateView, useRuler } from '@/art/utility';
import { run } from '@/commands/registry';
import { Icon, tip } from '@/components/controls';
import { paintOverlay } from '@/engine/compositor';
import { lockedArt } from '@/flat/context';
import { isFigure, isInk } from '@/ink/tools';
import { baseValue } from '@/model/interpolate';
import type { Tool } from '@/model/types';
import { cur, scene } from '@/state/access';
import { readUI, selectScene, selectCurrent, useEditor, useView } from '@/state/editor';
import { keyCaptions, latch, useContact } from './contact';
import { activeEdit, adjustWidth, affine, editPath, paintUpdate, shapeUpdate, stepKnot } from './edits';
import { selectionTool } from './recipes';
import { Flag, Value } from './QuickFields';
import s from './QuickBar.module.css';

function Action({
  label,
  short,
  icon,
  click,
  disabled = false,
}: {
  label: string;
  short?: string;
  icon: string;
  click: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      data-quick={label}
      {...tip(label)}
      className={s.action}
      onClick={click}
      disabled={disabled}
    >
      <Icon name={icon} size={13} />
      {short}
    </button>
  );
}
export function Modifiers({ t, pixel }: { t: Tool; pixel: boolean }) {
  const keys = useContact(),
    fill = useEditor((st) => st.ui.art.fill);
  const captions = keyCaptions(t === 'bucket' && fill === 'Gradient' ? 'gradient' : t, pixel);
  return (
    <>
      {captions.map((text, j) => {
        if (!text) return null;
        const key = (['shift', 'alt', 'ctrl'] as const)[j];
        return (
          <Flag
            key={key}
            id={key}
            short={text}
            label={`${text}|Latch ${['Shift', 'Alt', 'Ctrl'][j]}`}
            active={keys[key]}
            click={() => {
              latch(key);
              paintOverlay();
            }}
          />
        );
      })}
    </>
  );
}
function ViewActions({ t }: { t: Tool }) {
  const { angle, percent } = useView((u) => ({
    angle: u.viewAngle,
    percent: u.fitScale * u.canvasZoom * 100,
  }));
  const rotate = (
    <Value
      id="viewAngle"
      label="View angle"
      short="Angle"
      value={angle}
      unit="°"
      min={-360}
      max={360}
      step={0.1}
      change={rotateView}
    />
  );
  return (
    <>
      {t === 'viewRotate' && rotate}
      <Value
        id="viewZoom"
        label="View zoom"
        short="Zoom"
        value={percent}
        min={1}
        max={1600}
        unit="%"
        step={0.1}
        change={(v) => run('monitor-zoom', v)}
      />
      <Action label="Fit & reset view" short="Fit" icon="Maximize" click={() => run('view-fit')} />
      <Action label="Actual size" short="100%" icon="Scan" click={() => run('monitor-zoom', 100)} />
      {t !== 'viewRotate' && rotate}
    </>
  );
}
const transforms = ['select', 'pathSelect', 'free', 'rotateArt', 'reflect', 'shear', 'scaleArt'];
function TransformActions({ t }: { t: Tool }) {
  useEditor(selectCurrent);
  useEditor((st) => st.ui.frame);
  const anchor = useEditor((st) => st.ui.handles);
  const l = cur(),
    sc = scene();
  const target =
    !!l &&
    l.props.x &&
    !l.space &&
    !lockedArt(sc, l) &&
    ['vector', 'shape', 'drawing', 'text', 'solid', 'image', 'group', 'video', 'comp', 'guide'].includes(
      l.type
    );
  function value(id: string, label: string, short: string, limit = 1e6, unit = 'px') {
    if (!l || !target) return null;
    return (
      <Value
        key={l.id + id}
        id={id}
        label={label}
        short={short}
        value={baseValue(l, id, readUI().frame, sc)}
        absolute
        min={-limit}
        max={limit}
        step={0.1}
        unit={unit}
        change={(v) => affine(id, v, true)}
      />
    );
  }
  const move = ['select', 'free', 'pathSelect'].includes(t);
  return (
    <>
      {move && (
        <>
          {value('x', 'Position X', 'X')}
          {value('y', 'Position Y', 'Y')}
        </>
      )}
      {(move || t === 'rotateArt') && value('rot', 'Rotation', 'Angle', 36000, '°')}
      {t === 'select' && (
        <Flag
          id="handles"
          label="Motion path & pivot"
          active={anchor}
          short="Pivot"
          icon="Waypoints"
          click={() => run('toggle', 'handles')}
        />
      )}
      {(move || t === 'scaleArt') && (
        <>
          {value('sx', 'Scale X', 'W', 1e5, '%')}
          {value('sy', 'Scale Y', 'H', 1e5, '%')}
        </>
      )}
      {(t === 'shear' || t === 'free') && value('skew', 'Shear angle', 'Shear', 85, '°')}
      {(t === 'reflect' || move) && (
        <>
          <Action
            label="Flip horizontally"
            short="Flip X"
            icon="FlipHorizontal"
            disabled={!target}
            click={() => affine('sx', -1)}
          />
          <Action
            label="Flip vertically"
            short="Flip Y"
            icon="FlipVertical"
            disabled={!target}
            click={() => affine('sy', -1)}
          />
        </>
      )}
      {t === 'rotateArt' &&
        [-90, 90].map((n) => (
          <Action
            key={n}
            label={`Rotate ${n}°`}
            short={`${n}°`}
            disabled={!target}
            icon={n === 90 ? 'RotateCw' : 'RotateCcw'}
            click={() => affine('rot', n)}
          />
        ))}
      {!move && (
        <Action
          label="Center reference point"
          short="Center"
          icon="Crosshair"
          click={() => {
            setting({ pivot: undefined });
            paintOverlay();
          }}
        />
      )}
    </>
  );
}
function PathActions({ t }: { t: Tool }) {
  useEditor(selectCurrent);
  useEditor((st) => (st.playing ? -1 : st.ui.frame));
  useEditor((st) => st.ui.anchor2);
  const v = activeEdit();
  if (!v) return null;
  const { geometry, i, knot, world, has } = v,
    n = geometry.knots.length;
  const direct = ['direct', 'anchor', 'insert', 'remove'].includes(t);
  return (
    <>
      {t === 'width' && (
        <>
          <Action label="Add width point" icon="Plus" short="Point" click={() => adjustWidth('add', 0)} />
          {!!v.target.art.widths?.length && (
            <Action
              label="Restore uniform width"
              short="Uniform"
              icon="Minus"
              click={() => editPath('width')}
            />
          )}
        </>
      )}
      {direct && (
        <>
          <Action label="Previous path anchor" icon="ChevronLeft" click={() => stepKnot(-1)} />
          <Action
            label={has ? 'Next path anchor' : 'Select first path anchor'}
            short={has ? `${i + 1}/${n}` : `${n} points`}
            icon="ChevronRight"
            click={() => stepKnot(has ? 1 : 0)}
          />
          {has && (
            <>
              {(['X', 'Y'] as const).map((short, j) => (
                <Value
                  key={short + i}
                  id={'anchor' + short}
                  short={short}
                  label={'Canvas ' + short}
                  value={world[j]}
                  unit="px"
                  min={-1e5}
                  max={1e5}
                  step={0.1}
                  absolute
                  change={(q) => editPath('place', j ? [world[0], q] : [q, world[1]])}
                />
              ))}
              <Action
                label={knot.smooth ? 'Make corner' : 'Make smooth'}
                short={knot.smooth ? 'Corner' : 'Smooth'}
                icon="Spline"
                click={() => editPath(knot.smooth ? 'corner' : 'smooth')}
              />
              <Action
                label="Split at anchor"
                short="Split"
                icon="Scissors"
                disabled={!geometry.closed && (!i || i === n - 1)}
                click={() => editPath('split')}
              />
            </>
          )}
        </>
      )}
      <Action
        label={geometry.closed ? 'Open contour' : 'Close contour'}
        short={geometry.closed ? 'Open' : 'Close'}
        icon="Pentagon"
        disabled={n < 3}
        click={() => editPath('close')}
      />
      <Action label="Reverse path" short="Reverse" icon="ArrowLeftRight" click={() => editPath('reverse')} />
    </>
  );
}
function LetterActions() {
  const l = useEditor(selectCurrent),
    index = useEditor((st) => st.ui.art.glyph);
  useEditor((st) => (st.playing ? -1 : st.ui.frame));
  const letter = letterControls(l, index);
  if (!letter) return null;
  return (
    <>
      <Value
        id="glyph"
        label="Selected letter"
        short="Letter"
        min={1}
        max={letter.count}
        value={letter.number}
        change={letter.choose}
      />
      {(['left', 'right', 'smaller', 'larger', 'reset'] as const).map((key, j) => (
        <Action
          key={key}
          label={
            ['Rotate letter −15°', 'Rotate letter +15°', 'Shrink letter', 'Enlarge letter', 'Reset letter'][j]
          }
          icon={['RotateCcw', 'RotateCw', 'Minus', 'Plus', 'RotateCcw'][j]}
          short={key === 'reset' ? 'Reset' : undefined}
          click={() => letter.adjust(key)}
        />
      ))}
    </>
  );
}
function GroupActions() {
  const sc = useEditor(selectScene),
    l = useEditor(selectCurrent);
  const parent = sc.layers.find((o) => o.id === l?.folder);
  const children = l?.type === 'group' ? sc.layers.filter((o) => o.folder === l.id) : [];
  return (
    <>
      <Action
        label="Select enclosing group"
        icon="FolderOpen"
        short="Parent"
        disabled={!parent}
        click={() => parent && run('pick-layer', parent.id)}
      />
      <Action
        label="Select first child"
        icon="CornerDownRight"
        short="Child"
        disabled={!children.length}
        click={() => run('pick-layer', children[0].id)}
      />
    </>
  );
}
function RegionActions({ t }: { t: Tool }) {
  const session = usePixel();
  const source = useEditor((st) => st.ui.art.source);
  const region = session.area && activeRegion();
  const act = (v: string) => run('art-pixel', v);
  return (
    <>
      {['healing', 'clone'].includes(t) && (
        <Flag
          id="source"
          label="Set source on canvas"
          active={source}
          short="Source"
          icon="Scan"
          click={() => act('source')}
        />
      )}
      {(t === 'history' || t === 'artHistory') && (
        <Action
          label="Capture a history snapshot"
          icon="Camera"
          short="Snapshot"
          click={() => act('snapshot')}
        />
      )}
      {t === 'pattern' && (
        <Action
          label={session.pattern ? 'Use preset instead of sample' : 'Sample selection as pattern'}
          icon="Grid2x2"
          short={session.pattern ? 'Preset' : 'Sample'}
          disabled={!session.pattern && !region}
          click={() => act(session.pattern ? 'preset' : 'define')}
        />
      )}
      {(selectionTool(t) || t === 'aware' || t === 'select') && (
        <>
          <Action label="Select all pixels" short="All" icon="SquareDashed" click={() => act('all')} />
          {region && (
            <Action label="Invert selection" icon="Contrast" short="Invert" click={() => act('inverse')} />
          )}
        </>
      )}
    </>
  );
}
function Areas() {
  const list = useEditor((st) => selectScene(st).desk?.areas),
    i = useEditor((st) => st.ui.art.board);
  return (
    <>
      <label data-quick="area" className={s.choice}>
        <span>{list?.[i]?.name || 'Areas'}</span>
        <Icon name="ChevronDown" size={11} />
        <select
          aria-label="Active export area"
          value={list?.[i] ? i : -1}
          disabled={!list?.length}
          onChange={(e) => {
            setting({ board: +e.currentTarget.value });
            paintOverlay();
          }}
        >
          <option value={-1} disabled>
            Choose an area
          </option>
          {list?.map((a, j) => (
            <option key={j} value={j}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <Action
        label="Edit active area"
        short="Edit"
        icon="Pencil"
        disabled={!list?.[i]}
        click={() => run('art-area', 'edit')}
      />
      <Action
        label="Save area PNG"
        short="PNG"
        icon="FileDown"
        disabled={!list?.[i]}
        click={() => run('art-area', 'single')}
      />
    </>
  );
}
function Measure() {
  const ruler = useRuler((st) => st.readout);
  return ruler ? (
    <Action
      label={ruler + '|Clear measurement'}
      short="Clear"
      icon="X"
      click={() => {
        useRuler.setState({ readout: '', pts: [] });
        paintOverlay();
      }}
    />
  ) : null;
}
function Perspective() {
  const g = useEditor((st) => selectScene(st).desk?.grid) ?? grid();
  return (
    <>
      <Value
        id="lines"
        short="Lines"
        label="Grid divisions"
        value={g.lines}
        min={2}
        max={32}
        absolute
        change={(lines) => changeGrid({ lines })}
      />
      <Flag
        id="keepGrid"
        label="Keep grid visible"
        short="Keep grid"
        active={g.show}
        click={() => changeGrid({ show: !g.show })}
      />
    </>
  );
}
function ApplyToSelection({ t }: { t: Tool }) {
  const l = useEditor(selectCurrent);
  useEditor((st) => (st.playing ? -1 : st.ui.frame));
  if (!l || lockedArt(scene(), l)) return null;
  if (isInk(t) && isFigure(t) && activePath()?.art.live?.type === t)
    return <Action label="Apply settings to selected shape" short="Apply" icon="Check" click={shapeUpdate} />;
  if (t === 'gradient' && activePath()?.art.paint && !activePath()?.art.paint?.nodes)
    return (
      <Action
        label="Reverse gradient"
        icon="ArrowLeftRight"
        short="Reverse"
        click={() => paintUpdate(true)}
      />
    );
  if (isArt(t) && graphs.includes(t) && currentDrawing()?.chart)
    return <Action label="Edit graph data" short="Data" icon="ChartColumn" click={() => run('art-chart')} />;
  if (t === 'frame' && l.photo)
    return (
      <Action label="Place or replace image" short="Place" icon="ImagePlus" click={() => run('art-photo')} />
    );
  if (isArt(t) && typeTools.includes(t) && l.type === 'text')
    return <Action label="Edit selected text" short="Edit" icon="Type" click={() => run('edit-text')} />;
  return null;
}
export function ContextActions({ t, pixel }: { t: Tool; pixel: boolean }) {
  if (t === 'hand' || t === 'zoomTool' || t === 'viewRotate') return <ViewActions t={t} />;
  return (
    <>
      {t === 'groupPick' && <GroupActions />}
      {t === 'touchText' && <LetterActions />}
      {transforms.includes(t) && <TransformActions t={t} />}
      {[
        'direct',
        'anchor',
        'insert',
        'remove',
        'join',
        'reshape',
        'knife',
        'scissors',
        'pathSelect',
        'width',
        'smooth',
        'pathEraser',
      ].includes(t) && <PathActions t={t} />}
      {isArt(t) && areas.includes(t) && <Areas />}
      {t === 'measure' && <Measure />}
      {(t === 'perspGrid' || t === 'perspSelect') && <Perspective />}
      {pixel && <RegionActions t={t} />}
      {((isInk(t) && isFigure(t)) ||
        (!pixel && t === 'gradient') ||
        t === 'frame' ||
        (isArt(t) && (graphs.includes(t) || typeTools.includes(t)))) && <ApplyToSelection t={t} />}
    </>
  );
}
