import { run } from '@/commands/registry';
import { Icon, cmd } from '@/components/controls';
import { ColorField, NumberBox, ToggleBox } from '@/ink/Controls';
import { paintOverlay } from '@/engine/compositor';
import { selectCurrent, selectScene, useEditor, useView, patchUI } from '@/state/editor';
import { editLayer } from '@/state/history';
import {
  areas,
  brushTools,
  catalog,
  graphs,
  liquids,
  pixelOnly,
  symbols,
  typeTools,
  type ArtTool,
} from './catalog';
import { gradients, patterns, silhouettes, styles, type Settings } from './types';
import { setting } from './memory';
import { activeRegion, usePixel, pixelLayer, keyFor } from './pixel/surface';
import { changeGrid, grid } from './perspective';
import { letterControls } from './objects';
import { eraseMarks, noteDialog, sampleColor } from './boards';
import { rotateView, useRuler } from './utility';
import { currentDrawing } from './layers';
import { shapeOf } from './shapes';
import type { Path } from '@/ink/types';
import s from './Studio.module.css';
import { Select } from '@/components/FormControls';

function action(act: string, name: string, icon: string, value = '', disabled = false) {
  return (
    <button key={act + name} type="button" className={s.action} disabled={disabled} {...cmd(act, value)}>
      <Icon name={icon} size={14} />
      {name}
    </button>
  );
}
function block(title: string) {
  return (
    <div className={s.heading}>
      {title}
      <i />
    </div>
  );
}
function Silhouette({ paths }: { paths: Path[] }) {
  return (
    <svg viewBox="-.6 -.6 1.2 1.2" width="25" height="25" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        d={paths.map((p) => 'M' + p.knots.map((k) => k.p.join(',')).join('L') + 'Z').join('')}
      />
    </svg>
  );
}
function Symbols({ custom }: { custom: boolean }) {
  const symbols = useEditor((st) => selectScene(st).desk?.symbols),
    name = useEditor((st) => (custom ? st.ui.art.panel : st.ui.art.symbol));
  const list = [
    ...silhouettes.map((name) => ({ name, paths: shapeOf(name) })),
    ...(custom ? [] : symbols || []),
  ];
  return (
    <>
      {block((custom ? 'Custom shapes' : 'Symbols') + ' · ' + name)}
      <div className={s.symbols}>
        {list.map((item) => (
          <button
            key={item.name}
            type="button"
            aria-label={item.name}
            title={item.name}
            aria-pressed={name === item.name}
            onClick={() =>
              setting(custom ? { panel: item.name as Settings['panel'] } : { symbol: item.name })
            }
          >
            <Silhouette paths={item.paths} />
          </button>
        ))}
      </div>
      {!custom && action('art-symbol', 'Save selected shape as symbol', 'SquarePlus')}
    </>
  );
}
function Pages() {
  const regions = useEditor((st) => selectScene(st).desk?.areas),
    j = useEditor((st) => st.ui.art.board);
  return (
    <>
      {block('Areas · ' + (regions?.length || 0))}
      {regions?.length ? (
        <>
          <div className={s.regions}>
            {regions.map((item, i) => (
              <button
                type="button"
                key={i}
                aria-pressed={j === i}
                onClick={() => {
                  setting({ board: i });
                  paintOverlay();
                }}
              >
                <Icon name={catalog[item.kind].icon} size={14} />
                <span>{item.name}</span>
                <small>
                  {item.box[2]}×{item.box[3]}
                </small>
              </button>
            ))}
          </div>
          <div className={s.pair}>
            {action('art-area', 'Edit area', 'Pencil', 'edit', !regions[j])}
            {action('art-area', 'Remove', 'Trash2', 'remove', !regions[j])}
          </div>
          <div className={s.pair}>
            {action('art-area', 'Save PNG', 'Download', 'single', !regions[j])}
            {action('art-area', 'Save all · ZIP', 'FolderOpen', 'all')}
          </div>
          {action('art-area', 'Print preview', 'Printer', 'print', !regions[j])}
        </>
      ) : (
        <p>Drag on the canvas to define your first export area.</p>
      )}
    </>
  );
}
function Markers({ t }: { t: ArtTool }) {
  const marks = useEditor((st) => selectScene(st).desk?.marks),
    show = useEditor((st) => st.ui.art.showMarks);
  const list = (marks || []).map((m, i) => ({ m, i })).filter((v) => v.m.kind === t);
  return (
    <>
      {block(catalog[t].name + ' · ' + list.length)}
      <ToggleBox
        label="Show canvas markers"
        value={show}
        change={(showMarks) => {
          setting({ showMarks });
          paintOverlay();
        }}
      />
      <div className={s.regions}>
        {list.map(({ m, i }, j) => (
          <button
            key={i}
            type="button"
            onClick={() => {
              setting({ marker: i });
              paintOverlay();
              if (t === 'note') noteDialog(i);
              if (t === 'sample') patchUI({ ink: sampleColor(m.p) });
            }}
          >
            <b>{j + 1}</b>
            {t === 'sample' && <i style={{ background: sampleColor(m.p) }} />}
            <span>{t === 'sample' ? sampleColor(m.p).toUpperCase() : m.text || 'Count'}</span>
            <small>{m.p.map(Math.round).join(', ')}</small>
          </button>
        ))}
      </div>
      <button type="button" className={s.action} onClick={() => eraseMarks(t)} disabled={!list.length}>
        <Icon name="Trash2" />
        Clear {catalog[t].name.toLowerCase()} markers
      </button>
    </>
  );
}
export function SelectionOptions() {
  usePixel((st) => st.area);
  const selection = activeRegion();
  return (
    <>
      {block(selection ? `Selection · ${selection.box.w} × ${selection.box.h} px` : 'Pixel selection')}
      <div className={s.pair}>
        {action('art-pixel', 'Select all', 'SquareDashed', 'all')}
        {action('art-pixel', 'Deselect', 'X', 'deselect', !selection)}
      </div>
      {selection && (
        <div className={s.pair}>
          {action('art-pixel', 'Invert', 'Contrast', 'inverse')}
          {action('art-pixel', 'Clear pixels', 'Eraser', 'clear')}
        </div>
      )}
      <p>Shift adds · Alt subtracts · Shift + Alt intersects. Use V to move pixels, Esc to deselect.</p>
    </>
  );
}
function ViewScale() {
  const percent = useEditor((st) => st.ui.fitScale * st.ui.canvasZoom * 100);
  return (
    <>
      <NumberBox
        label="View zoom"
        slide={false}
        min={1}
        max={1600}
        step={0.1}
        value={percent}
        unit="%"
        onSet={(n) => run('monitor-zoom', n)}
      />
      <div className={s.pair}>
        {[50, 100, 200].map((k) => (
          <button
            key={k}
            type="button"
            className={s.action}
            aria-pressed={Math.abs(percent - k) < 0.01}
            {...cmd('monitor-zoom', k)}
          >
            {k}%
          </button>
        ))}
      </div>
      <p>Percentages center the canvas. Use 100% to check individual pixels.</p>
      {action('view-fit', 'Fit & reset view', 'Maximize')}
    </>
  );
}
export function ArtOptions({ t }: { t: ArtTool }) {
  const { ink, opt, mode, size, opacity, angle } = useView((u) => ({
    ink: u.ink,
    opt: u.art,
    mode: u.artMode,
    size: u.pen,
    opacity: u.brushOpacity,
    angle: u.viewAngle,
  }));
  const l = useEditor(selectCurrent),
    session = usePixel(),
    currentKey = keyFor(pixelLayer()),
    ruler = useRuler((st) => st.readout),
    gridState = useEditor((st) => selectScene(st).desk?.grid) || grid();
  const letter = t === 'touchText' ? letterControls(l, opt.glyph) : undefined;
  const pixel = mode === 'pixel',
    symbol = symbols.includes(t),
    liquid = liquids.includes(t),
    chart = graphs.includes(t),
    brush = brushTools.includes(t),
    width = pixelOnly.includes(t) || t === 'eraser' || t === 'subtract';
  const value = (key: keyof Settings, title: string, min = 1, max = 100, unit = '') => (
    <NumberBox
      label={title}
      value={Number(opt[key])}
      min={min}
      max={max}
      unit={unit}
      onSet={(n) => setting({ [key]: n })}
    />
  );
  const pick = (key: keyof Settings, title: string, choices: readonly string[]) => (
    <label className={s.pick}>
      <span>{title}</span>
      <Select
        className={s.fieldSelect}
        ariaLabel={title}
        value={choices.includes(String(opt[key])) ? String(opt[key]) : choices[0]}
        onChange={(v) => setting({ [key]: v })}
        options={choices.map((a) => ({ value: a, label: a }))}
      />
    </label>
  );
  const toggle = (key: keyof Settings, title: string) => (
    <ToggleBox label={title} value={!!opt[key]} change={(n) => setting({ [key]: n })} />
  );
  const paint = ['gradient', 'liveFill', 'bucket', 'pattern', 'mesh', 'patch'].includes(t),
    pattern =
      t === 'pattern' ||
      (t === 'patch' && opt.patch === 'Pattern') ||
      (['bucket', 'liveFill'].includes(t) && opt.fill === 'Pattern');
  return (
    <div className={s.options}>
      {t === 'custom' && <Symbols custom />}
      {t === 'spray' && <Symbols custom={false} />}
      {t === 'styleSymbols' && pick('style', 'Graphic Styles', styles)}
      {t === 'spray' && (
        <>
          {value('symbolSize', 'Symbol size', 2, 1000, 'px')}
          {value('density', 'Instances per dab', 1, 25)}
          {value('angle', 'Rotation', -180, 180, '°')}
          {pick('sprayStyle', 'Initial style', styles)}
        </>
      )}
      {areas.includes(t) && <Pages />}
      {chart && (
        <>
          {pick('series', 'Color series', ['Studio', 'Ocean', 'Orchard', 'Ink'])}
          {toggle('labels', 'Show labels')}
          {currentDrawing()?.chart && action('art-chart', 'Edit graph data', 'ChartColumn')}
        </>
      )}
      {['note', 'count', 'sample'].includes(t) && <Markers t={t} />}
      {t === 'measure' && ruler && (
        <>
          <output>{ruler}</output>
          <button
            type="button"
            className={s.action}
            onClick={() => {
              useRuler.setState({ readout: '', pts: [] });
              paintOverlay();
            }}
          >
            Clear measurement
          </button>
        </>
      )}
      {t === 'dimension' && pick('dimension', 'Dimension', ['Distance', 'Angle', 'Radius'])}
      {t === 'frame' && (
        <>
          {pick('face', 'Shape', ['Rectangle', 'Ellipse'])}
          {l?.photo && action('art-photo', 'Place or replace image', 'ImagePlus')}
        </>
      )}
      {t === 'livePick' && opt.paintPick?.layer === l?.id && opt.paintPick && (
        <output>
          {opt.paintPick.edge ? 'Edge' : 'Face'} · {l?.name}
        </output>
      )}
      {t === 'magnet' && value('magnetRadius', 'Edge search radius', 3, 30, 'px')}
      {t === 'wand' && !pixel && pick('match', 'Match by', ['Fill', 'Stroke', 'Width', 'Opacity'])}
      {t === 'viewRotate' && (
        <>
          <NumberBox
            label="View angle"
            slide={false}
            value={angle}
            min={-360}
            max={360}
            step={0.1}
            unit="°"
            onSet={rotateView}
          />
          <button className={s.action} type="button" onClick={() => rotateView(0)}>
            Reset angle
          </button>
        </>
      )}
      {['viewRotate', 'zoomTool', 'hand'].includes(t) && <ViewScale />}
      {['rotateArt', 'scaleArt', 'shear', 'reflect'].includes(t) && (
        <button
          type="button"
          className={s.action}
          onClick={() => {
            setting({ pivot: undefined });
            paintOverlay();
          }}
        >
          Center reference point
        </button>
      )}
      {['perspGrid', 'perspSelect'].includes(t) && (
        <>
          {pick('plane', 'Active plane', ['Left', 'Right'])}
          <NumberBox
            label="Grid divisions"
            slide={false}
            min={2}
            max={32}
            value={gridState.lines}
            onSet={(lines) => changeGrid({ lines })}
          />
          <ToggleBox
            label="Keep grid visible"
            value={gridState.show}
            change={(show) => changeGrid({ show })}
          />
          <p>The guides also appear while either perspective tool is active.</p>
        </>
      )}
      {l?.plane && (
        <button
          className={s.action}
          type="button"
          onClick={() =>
            editLayer((l) => {
              delete l.plane;
            })
          }
        >
          Release perspective
        </button>
      )}
      {letter && (
        <>
          {block(`Letter ${letter.number} of ${letter.count}`)}
          {letter.count > 1 && (
            <NumberBox
              label="Selected letter"
              min={1}
              max={letter.count}
              value={letter.number}
              onSet={letter.choose}
            />
          )}
          <div className={s.glyph}>
            {(['left', 'right', 'smaller', 'larger', 'reset'] as const).map((k, i) => (
              <button key={k} type="button" onClick={() => letter.adjust(k)}>
                {['−15°', '+15°', 'A−', 'A+', 'Reset'][i]}
              </button>
            ))}
          </div>
        </>
      )}
      {((typeTools.includes(t) && t !== 'touchText') || t === 'textMask' || t === 'verticalMask') &&
        value('fontSize', 'Type size', 1, 2000, 'px')}
      {t === 'text' && l?.type === 'text' && action('edit-text', 'Edit selected text', 'Type')}
      {t === 'polyLasso' && session.polygon && action('art-pixel', 'Close selection', 'Check', 'finish')}
      {t === 'cropPlane' && session.quad && (
        <div className={s.pair}>
          {action('art-pixel', 'Apply crop', 'Check', 'apply')}
          {action('art-pixel', 'Cancel', 'X', 'cancel')}
        </div>
      )}
      {t === 'patch' && pick('patch', 'Source', ['Sample', 'Pattern'])}
      {['healing', 'clone'].includes(t) && (
        <>
          {action('art-pixel', opt.source ? 'Cancel source pick' : 'Set source on canvas', 'Scan', 'source')}
          <p>
            {opt.source
              ? 'Click your sample next.'
              : session.source?.key === currentKey
                ? 'Source set. Alt-click to change it.'
                : 'The first click samples the active layer.'}
          </p>
        </>
      )}
      {['history', 'artHistory'].includes(t) && (
        <>
          <div className={s.pair}>
            {action('art-pixel', 'Snapshot', 'Camera', 'snapshot')}
            {action('art-pixel', 'Previous', 'History', 'previous', session.before?.key !== currentKey)}
          </div>
          <p>
            {session.saved && session.picture?.key === currentKey
              ? 'Restoring from your chosen snapshot.'
              : 'Default: the image before your last pixel edit. Save a snapshot to keep a specific state.'}
          </p>
        </>
      )}
      {['blendArt', 'along'].includes(t) && (
        <>
          {value('steps', t === 'along' ? 'Instances' : 'Steps', 1, 100)}
          {t === 'along' && toggle('align', 'Align to path')}
          {opt.pair && (
            <button type="button" className={s.action} onClick={() => setting({ pair: '' })}>
              Reset first pick
            </button>
          )}
        </>
      )}
      {['wand', 'objectSelect', 'quick', 'magicErase', 'bucket', 'bgErase', 'replaceColor'].includes(t) &&
        value('tolerance', 'Tolerance', 0, 255)}
      {pixel &&
        ['wand', 'bucket', 'magicErase'].includes(t) &&
        toggle('contiguous', 'Contiguous pixels only')}
      {brush && (
        <>
          {block('Brush')}
          {width ? (
            <NumberBox
              label="Brush diameter"
              value={size}
              min={1}
              max={500}
              unit="px"
              onSet={(pen) => patchUI({ pen })}
            />
          ) : (
            value('radius', 'Influence radius', 2, 2000, 'px')
          )}
          {(liquid ||
            (symbol && t !== 'spray' && t !== 'styleSymbols') ||
            ['dodge', 'burn', 'sponge', 'blurBrush', 'sharpen', 'smudge', 'mixer'].includes(t)) &&
            value('flow', 'Strength', 1, 100, '%')}
          {width &&
            !['subtract', 'pxPencil', 'quick', 'aware'].includes(t) &&
            value('hard', 'Hardness', 0, 100, '%')}
        </>
      )}
      {((pixel && ['bucket', 'gradient', 'magicErase'].includes(t)) ||
        (brush && width && !['quick', 'subtract'].includes(t)) ||
        t === 'spray' ||
        t === 'custom' ||
        t === 'liveFill') && (
        <NumberBox
          label="Opacity"
          value={opacity}
          min={1}
          max={100}
          unit="%"
          onSet={(brushOpacity) => patchUI({ brushOpacity })}
        />
      )}
      {['liveFill', 'bucket'].includes(t) && pick('fill', 'Fill with', ['Color', 'Pattern', 'Gradient'])}
      {(t === 'gradient' || (['liveFill', 'bucket'].includes(t) && opt.fill === 'Gradient')) &&
        pick('gradient', 'Gradient shape', gradients)}
      {pattern && (
        <>
          {pick('pattern', 'Pattern', patterns)}
          {pixel &&
            (session.pattern
              ? action('art-pixel', 'Use preset instead of sample', 'Grid2x2', 'preset')
              : action('art-pixel', 'Sample selection as pattern', 'Scan', 'define', !activeRegion()))}
        </>
      )}
      {(paint ||
        chart ||
        symbol ||
        (typeTools.includes(t) && t !== 'touchText') ||
        [
          'livePick',
          'directColor',
          'dimension',
          'custom',
          'pxBrush',
          'pxPencil',
          'mixer',
          'replaceColor',
          'builder',
        ].includes(t)) && (
        <>
          {block('Color')}
          <ColorField label="Foreground" color={ink} onSet={(ink) => patchUI({ ink })} />
          {paint && (
            <>
              <ColorField
                label="Secondary"
                color={opt.secondary}
                onSet={(secondary) => setting({ secondary })}
              />
              <div
                className={s.colorRamp}
                style={{ background: `linear-gradient(to right, ${ink}, ${opt.secondary})` }}
              />
            </>
          )}
        </>
      )}
      {['directColor', 'livePick', 'direct', 'pathSelect', 'wand', 'lasso', 'select'].includes(t) &&
        !pixel && (
          <div className={s.pair}>
            {action('art-apply', 'Apply fill', 'PaintBucket')}
            {action('art-apply', 'Apply edge', 'PenLine', 'edge')}
          </div>
        )}
    </div>
  );
}
