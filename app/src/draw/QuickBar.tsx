import { isArt } from '@/art/catalog';
import { activeRegion, usePixel } from '@/art/pixel/surface';
import { Btn, cmd, cx, Icon, tip } from '@/components/controls';
import { ChoiceGlyph, infoOf } from '@/ink/Rail';
import { isInk, isPen } from '@/ink/tools';
import type { Tool } from '@/model/types';
import { useEditor, useView } from '@/state/editor';
import { ContextActions, Modifiers } from './QuickActions';
import { Field, Strip } from './QuickFields';
import { usePalette } from './palette';
import { oldTools, quickFields } from './quick';
import s from './QuickBar.module.css';

function Properties() {
  const u = useView(({ tool, artMode, pen, art, options2, brushOpacity, ink, shape }) => ({
    tool,
    artMode,
    pen,
    art,
    options2,
    brushOpacity,
    ink,
    shape,
  }));
  const t = u.tool,
    pixel = u.artMode === 'pixel';
  const items = quickFields(u);
  const fields = items
    .filter((f) => f.key !== 'feedback')
    .map(({ key, value }) =>
      value !== undefined ? <Field name={key} tool={t} key={key} value={value} /> : null
    );
  // Keep contextual commands near the first few controls, ahead of less
  // frequently adjusted settings. Live measurement is always the final one.
  const feedback = <Field name="feedback" tool={t} value={u.art.feedback} />;
  const head = fields.splice(
    0,
    ['select', 'touchText', 'hand', 'viewRotate', 'zoomTool'].includes(t)
      ? 0
      : ['direct', 'anchor', 'insert', 'pathSelect'].includes(t)
        ? 1
        : 4
  );
  return (
    <Strip key={`${u.artMode}:${t}`}>
      {head}
      <ContextActions t={t} pixel={pixel} />
      <Modifiers t={t} pixel={pixel} />
      {fields}
      {feedback}
    </Strip>
  );
}
function Commit({ t, pixel }: { t: Tool; pixel: boolean }) {
  const tr = useEditor((st) => st.ui.trace2),
    join = useEditor((st) => st.ui.join2);
  const session = usePixel();
  const quad = t === 'cropPlane' && session.quad,
    poly = t === 'polyLasso' && session.polygon;
  if (isPen(t) && tr)
    return (
      <>
        {'layer' in tr && <Btn act="ink-close" icon="Pentagon" size={15} label="Close path" />}
        <Btn act="ink-finish" icon="Check" size={16} label="Finish path|Enter" className={s.accent} />
      </>
    );
  return (
    <>
      {quad || poly ? (
        <>
          <Btn
            act="art-pixel"
            value={quad ? 'apply' : 'finish'}
            icon="Check"
            label={quad ? 'Apply crop|Enter' : 'Close selection|Enter'}
            className={s.accent}
          />
          <Btn act="art-pixel" value="cancel" icon="X" label="Cancel operation|Escape" />
        </>
      ) : (
        <>
          {pixel && session.area && activeRegion() && (
            <Btn
              act="art-pixel"
              value="deselect"
              icon="SquareDashed"
              label="Deselect pixels|Escape"
              size={15}
            />
          )}
          {t === 'join' && join && <Btn act="ink-finish" icon="X" label="Cancel join|Escape" />}
          {t !== 'select' && (
            <Btn
              act="tool"
              value="select"
              icon="X"
              label="Exit drawing tool|V"
              size={14}
              className={s.exit}
            />
          )}
        </>
      )}
    </>
  );
}
export function QuickBar({ mobile = false }: { mobile?: boolean }) {
  const { t, pixel } = useView((u) => ({ t: u.tool, pixel: u.artMode === 'pixel' }));
  const ready = useEditor((st) => st.ready);
  const open = usePalette((st) => st.open && !st.folded);
  const choice = isArt(t) || isInk(t) ? t : null;
  const legacy = oldTools[t as keyof typeof oldTools];
  const name = choice ? infoOf(choice).name : legacy?.[1];
  const ink = !isArt(t);
  return (
    <div
      className={cx(s.bar, mobile && s.mobile)}
      role="group"
      aria-label={`${name} quick properties`}
      data-quick-tool={t}
      data-art-tool={isArt(t) ? t : undefined}
      data-ink-bar={isInk(t) ? t : undefined}
      data-mode={pixel ? 'pixel' : 'vector'}
      onClickCapture={(e) => {
        if (e.detail) (e.target as Element).closest('button')?.blur();
      }}
      onKeyDown={(e) => {
        if ([' ', 'Enter', 'Tab'].includes(e.key)) e.stopPropagation();
      }}
    >
      <button
        className={s.tool}
        type="button"
        {...cmd('ink-shelf')}
        {...tip(name + ' · Choose drawing tool')}
      >
        {choice ? <ChoiceGlyph id={choice} size={16} /> : <Icon name={legacy?.[0] ?? 'Pencil'} size={16} />}
        <span>{name}</span>
        <Icon name="ChevronDown" size={11} />
      </button>
      {ready && <Properties />}
      <div className={s.utilities}>
        <Btn
          act="tool-recipes"
          label="Tool presets & reset"
          icon="Bookmark"
          aria-haspopup="menu"
          size={14}
          className={s.presets}
        />
        <Btn
          act={ink ? 'ink-options' : 'art-options'}
          className={cx(s.settings, open && s.open)}
          icon="SlidersHorizontal"
          size={15}
          label={ink ? 'Drawing tool settings' : 'Tool settings'}
          aria-expanded={open}
          aria-controls="tool-palette"
        />
        <Commit t={t} pixel={pixel} />
      </div>
    </div>
  );
}
