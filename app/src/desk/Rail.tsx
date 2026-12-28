import { Icon, styleVars, tip } from '@/components/controls';
import { selectScene, useEditor } from '@/state/editor';
import { useLayout } from './prefs';
import { Q, useWork } from './Shell';
import { scrub } from '@/reel/move';
import { tracks, ordered } from '@/reel/timing';
import { TrackArea, dropInto, BottomZoom } from '@/reel/Cut';
import { showEdit, desk, pickClip } from '@/reel/desk';
import { jumpCut } from './cutNavigation';
import r from './Rail.module.css';
export { jumpCut as jump } from './cutNavigation';
export function Rail() {
  const {
    l,
    configure,
    tab,
    frame: { mobile },
  } = useWork();
  const sc = useEditor(selectScene),
    selected = useEditor((st) => st.ui.sel[0]),
    range = useEditor((s) => s.ui.range),
    f = useEditor((st) => st.ui.frame);
  const all = tracks(sc),
    guide = useLayout((st) => st.guides);
  const rows = all.filter((t) => ordered(sc, t.id).length);
  return (
    <>
      <div className={r.bar}>
        <div className={r.controls}>
          <Q
            label={l.expanded ? 'Compact edit timeline' : 'Expand edit timeline'}
            icon={l.expanded ? 'ChevronsDown' : 'ChevronsUp'}
            onClick={() => configure({ expanded: !l.expanded })}
          >
            {!mobile && (l.expanded ? 'Compact' : 'Timeline')}
          </Q>
          <Q label="Previous edit or cue" icon="ChevronLeft" onClick={() => jumpCut(-1)} />
          <Q label="Next edit or cue" icon="ChevronRight" onClick={() => jumpCut(1)} />
        </div>
        <div
          className={r.mini}
          data-mini-timeline=""
          {...tip('Scrub sequence|Shift-drag for a range · Double-click a clip to select')}
          onPointerDown={(e) => scrub(e, e.currentTarget.clientWidth / sc.n)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            dropInto(e, '', Math.floor(((e.clientX - rect.left) * sc.n) / rect.width));
          }}
        >
          {rows.map((t, i) => (
            <div className={r.track} key={t.id} style={styleVars({ '--i': i, '--count': rows.length })}>
              {ordered(sc, t.id).map((a) => (
                <div
                  key={a.id}
                  data-mini-clip={a.id}
                  data-tip={a.name + ' · ' + a.in + '–' + (a.out - 1) + ' f · Double-click to select'}
                  data-kind={a.type}
                  data-on={selected === a.id}
                  style={{ left: (a.in / sc.n) * 100 + '%', width: ((a.out - a.in) / sc.n) * 100 + '%' }}
                  onDoubleClick={() => {
                    pickClip(a.id);
                    desk({ lane: t.id, strip: t.id });
                  }}
                >
                  {rows.length <= 2 && !mobile && a.name}
                </div>
              ))}
            </div>
          ))}
          {!rows.length && (
            <span>
              {sc.n} f · {sc.fps} fps
            </span>
          )}
          {sc.markers
            .filter((m) => guide || !m.sync)
            .map((m) => (
              <i key={m.id} style={{ left: (m.f / sc.n) * 100 + '%', color: m.color }} />
            ))}
          {range && (
            <div
              className={r.range}
              data-mini-range=""
              style={{ left: (100 * range.a) / sc.n + '%', width: (100 * (range.b - range.a)) / sc.n + '%' }}
            />
          )}
          <b style={{ left: (f / sc.n) * 100 + '%' }} />
        </div>
        <div className={r.controls}>
          {!mobile && (
            <span>
              {f + (sc.start ?? 0)} <em>/ {sc.n} f</em>
            </span>
          )}
          <button type="button" {...tip('Go to full Cut timeline')} onClick={() => showEdit('Cut')}>
            <Icon name="Scissors" size={14} />
            {!mobile && tab !== 'Cut' ? 'Cut' : null}
          </button>
        </div>
      </div>
      {l.expanded && (
        <>
          <TrackArea />
          <div style={{ display: 'flex', justifyContent: 'end', padding: '3px 8px' }}>
            <BottomZoom />
          </div>
        </>
      )}
    </>
  );
}
