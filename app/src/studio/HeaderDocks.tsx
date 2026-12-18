import { closeDrawer, openDrawer } from '@/app/workspace';
import { Btn, Chevron, Icon, tip } from '@/components/controls';
import { useView, patchUI } from '@/state/editor';
import { useOverlays } from '@/app/overlays';
import { useConfig } from './settings';
import {
  activeLayout,
  changeLayout,
  dockGroup,
  layout,
  putPanes,
  reveal,
  usePanes,
  type Side,
} from './arrangement';
import s from '@/components/Header.module.css';

// Space activates a focused dock. After clicking it, Space should still play the movie.
const activation = {
  onKeyDown: (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  },
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
    // Tab can pass through the controls normally. Activating the timeline
    // returns control to the editor, where Tab maximizes the timeline.
    if (e.detail || e.currentTarget.dataset.act === 'toggle-timeline') e.currentTarget.blur();
  },
};
export function DockButton({
  side,
  active,
  disabled,
  onClick,
}: {
  side: Side | 'lower';
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const label = side === 'lower' ? 'bottom' : side;
  return (
    <button
      type="button"
      {...tip(`Toggle ${label} dock`)}
      className={s.dock}
      aria-pressed={active}
      disabled={disabled}
      data-header-dock={label}
      {...activation}
      onClick={(e) => {
        activation.onClick(e);
        onClick();
      }}
    >
      <Icon
        name={side === 'left' ? 'PanelLeft' : side === 'right' ? 'PanelRight' : 'PanelBottom'}
        size={16}
      />
    </button>
  );
}
export function TimelineButton({ timeline, edit = false }: { timeline: boolean; edit?: boolean }) {
  return (
    <Btn
      act="toggle-timeline"
      label={
        (timeline ? 'Hide timeline' : 'Show timeline') +
        (edit ? '|Leave the Edit area' : '|Toggle bottom dock')
      }
      icon={edit ? 'Clapperboard' : 'PanelBottom'}
      size={16}
      className={edit ? s.timelineToggle : s.dock}
      aria-pressed={timeline}
      data-header-dock={!edit ? 'bottom' : undefined}
      aria-controls="timeline"
      aria-expanded={timeline}
      {...activation}
    />
  );
}
export function StudioDocks({ timeline }: { timeline: boolean }) {
  const { left, right, narrow, mode, drawer } = useView((u) => ({
    left: u.leftOpen,
    right: u.rightOpen,
    narrow: u.mobile,
    mode: u.uiMode,
    drawer: u.drawer,
  }));
  const st = usePanes();
  useConfig((t) => t.values.organization);
  const open = useOverlays((o) => o.menu?.id === 'layouts');
  const a = layout(st);
  const match = mode === 'studio' && left && right ? activeLayout(st, timeline) : undefined;
  function button(side: Side) {
    const p = side === 'left' ? 'library' : 'inspector';
    const { current, reopen } = dockGroup(st, side, left, right);
    const extra =
      st.mobile && st.mobile !== 'library' && st.mobile !== 'inspector' && a.pos[st.mobile] === side;
    const active = narrow ? drawer === p || !!extra : mode === 'studio' && !!current;
    return (
      <DockButton
        side={side}
        active={active}
        disabled={!narrow && !reopen}
        onClick={() => {
          if (narrow) {
            putPanes({ mobile: undefined });
            if (active) closeDrawer();
            else if (reopen && reopen !== 'library' && reopen !== 'inspector') {
              patchUI({ drawer: null, uiMode: 'studio' });
              reveal(reopen);
            } else openDrawer(p);
            return;
          }
          if (active) changeLayout({ folded: { ...a.folded, [side]: true } });
          else if (reopen) {
            if (mode !== 'studio') patchUI({ uiMode: 'studio' });
            if (reopen === 'library' || reopen === 'inspector') openDrawer(reopen);
            else reveal(reopen);
          }
        }}
      />
    );
  }
  return (
    <div className={s.switcher}>
      <div className={s.segment}>
        {button('left')}
        {button('right')}
        <TimelineButton timeline={timeline} />
      </div>
      <button
        type="button"
        data-act="workspaces"
        data-layout=""
        aria-expanded={open}
        aria-haspopup="menu"
        {...tip('Workspaces|' + (match?.title ?? 'Choose a layout, saved arrangement or profile'))}
        {...activation}
        className={s.layouts}
      >
        <Icon name="PanelsTopLeft" size={15} />
        <span>{match?.name ?? (match?.preset && match.preset !== 'Standard' ? match.preset : 'Layout')}</span>
        <Chevron />
      </button>
    </div>
  );
}
