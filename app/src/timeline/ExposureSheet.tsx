import { run } from '@/commands/registry';
import { Diamond, Icon, cmd, cx, styleVars, tip } from '@/components/controls';
import { paintPreview } from '@/engine/compositor';
import { go, pause } from '@/engine/transport';
import { types } from '@/model/constants';
import { clamp, pad } from '@/model/math';
import { isIn, putCel } from '@/model/tracks';
import type { Layer, NoteField, Scene } from '@/model/types';
import { celAt, clock, cur, scene } from '@/state/access';
import { patchUI, selectLayer, selectScene, useEditor, useView } from '@/state/editor';
import { mutate } from '@/state/history';
import { memo, useLayoutEffect, useRef, useState } from 'react';
import s from './ExposureSheet.module.css';
import { layerMatches, updateSheetFrame } from './viewport';
import { TextInput } from '@/components/FormControls';

const notes: Record<NoteField, string> = {
  dialogue: 'Dialogue',
  phoneme: 'Phoneme',
  action: 'Action / camera',
  notes: 'Notes',
};
function setNote(f: number, field: NoteField, text: string) {
  mutate(
    () => {
      const data = (scene().notes[f] ??= {});
      data[field] = text;
      if (field === 'phoneme') {
        const mouth = cur()?.visemes ? cur() : scene().layers.find((l) => l.visemes);
        const d = mouth?.visemes?.[text.trim().toUpperCase()];
        if (mouth && !mouth.lock && mouth.cels && d != null) putCel(mouth, f, d);
      }
    },
    '',
    false
  );
  if (field === 'phoneme') paintPreview();
}
function Note({ field, f, value }: { field: NoteField; f: number; value: string }) {
  const [input, setInput] = useState<string | null>(null);
  return (
    <TextInput
      data-note={field}
      ariaLabel={`${field} frame ${f}`}
      value={input ?? value}
      onChange={setInput}
      onBlur={() => {
        if (input != null && input !== value) setNote(f, field, input);
        setInput(null);
      }}
    />
  );
}
function selectCell(f: number, layer?: Layer) {
  pause();
  go(f, false);
  if (!layer) return;
  selectLayer(layer.id);
  if (layer.cels) {
    const c = celAt(layer, f);
    patchUI({ focus: 'cel', cels: c ? [{ l: layer.id, f: c.f }] : [] });
  }
}
interface RowProps {
  sc: Scene;
  layers: Layer[];
  sel: string[];
  f: number;
  height: number;
  showNotes: boolean;
}
const SheetRow = memo(function SheetRow({ sc, layers, sel, f, height, showNotes }: RowProps) {
  const on = useEditor((state) => state.ui.frame === f);
  const marker = sc.markers.find((m) => m.f === f);
  const hold = <span className={s.holdLine} />;
  return (
    <div
      data-xf={f}
      className={cx(s.xsGrid, s.xsRow, on && 'on', f % Math.round(sc.fps) === 0 && s.second)}
      style={{ top: f * height }}
      onClick={(e) => {
        if (e.target instanceof HTMLInputElement) selectCell(f);
      }}
    >
      <button data-x-go={f} onClick={() => selectCell(f)}>
        {marker && (
          <i style={{ color: marker.color }}>
            <Icon name="Bookmark" size={12} className="filled" />
          </i>
        )}
        {pad(f + (sc.start || 0), 3)}
      </button>
      {layers.map((l) => {
        const c = celAt(l, f);
        const content = !isIn(l, f) ? null : l.cels ? (
          c?.d ? (
            c.f === f ? (
              pad(c.d)
            ) : (
              hold
            )
          ) : (
            '–'
          )
        ) : Object.values(l.props).some((t) => t.keys.some((k) => k.f === f)) ? (
          <Diamond on />
        ) : (
          hold
        );
        return (
          <button
            key={l.id}
            className={cx(s.xsCell, sel.includes(l.id) && s.highlight)}
            data-xs={l.id}
            style={styleVars({ '--tint': l.color })}
            {...tip(`${l.name} • ${clock(f, sc)}` + (c?.d ? ' • Drawing ' + pad(c.d) : ''))}
            onClick={() => selectCell(f, l)}
            onDoubleClick={() => run(l.cels ? 'substitute' : 'add-key')}
          >
            {content}
          </button>
        );
      })}
      {showNotes &&
        (Object.keys(notes) as NoteField[]).map((k) => (
          <Note key={k} field={k} f={f} value={sc.notes[f]?.[k] ?? ''} />
        ))}
    </div>
  );
});
/** The mounted row window follows the scroll container rather than scene duration. */
export function ExposureSheet({ active }: { active: boolean }) {
  const sc = useEditor(selectScene);
  const { xZoom, showNotes, sel } = useView(
    ({ xZoom, showNotes, sel, layerFilter, layerQ, isolate, hideShy }) => ({
      xZoom,
      showNotes,
      sel,
      layerFilter,
      layerQ,
      isolate,
      hideShy,
    })
  );
  const root = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState([0, 0]);
  const width = clamp(98 * xZoom, 78, 210),
    height = Math.round(28 * xZoom);
  useLayoutEffect(() => {
    if (!active || !root.current) return;
    const el = root.current;
    const measure = () => {
      const start = Math.max(0, Math.floor(el.scrollTop / height) - 6);
      const end = Math.min(sc.n, start + Math.ceil(el.clientHeight / height) + 18);
      setRange((current) => (current[0] === start && current[1] === end ? current : [start, end]));
    };
    updateSheetFrame(true);
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [active, height, sc.id, sc.n]);
  const layers = active
    ? sc.layers.filter((l) => layerMatches(l) && l.type !== 'audio' && l.type !== 'group')
    : [];
  const columns = [
    '70px',
    layers.length ? `repeat(${layers.length}, minmax(${width}px,1fr))` : '',
    showNotes ? 'minmax(132px,1.25fr) 86px minmax(145px,1.5fr) minmax(172px,1.75fr)' : '',
  ].join(' ');
  return (
    <div
      id="xsheet"
      ref={root}
      className={cx(s.xsheet, 'scroll')}
      style={styleVars({ '--xsz': height + 'px', '--xcols': columns })}
    >
      {active && (
        <div className={s.xsTable} style={{ minWidth: 70 + width * layers.length + (showNotes ? 535 : 0) }}>
          <div className={cx(s.xsGrid, s.xsHead)}>
            <b>Frame</b>
            {layers.map((l) => (
              <button
                key={l.id}
                style={styleVars({ '--tint': l.color })}
                {...cmd('sheet-layer', l.id)}
                className={cx(s.xsLayer, sel.includes(l.id) && s.highlight)}
              >
                <Icon name={types[l.type][1]} size={14} />
                {l.name}
              </button>
            ))}
            {showNotes && Object.values(notes).map((label) => <b key={label}>{label}</b>)}
          </div>
          <div id="xs-body" className={s.xsBody} style={{ height: sc.n * height }}>
            {Array.from({ length: range[1] - range[0] }, (_, i) => range[0] + i).map((f) => (
              <SheetRow
                key={f}
                sc={sc}
                f={f}
                layers={layers}
                sel={sel}
                height={height}
                showNotes={showNotes}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
