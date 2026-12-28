import { useAlpha } from '@/alpha/state';
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Btn, cx, Icon } from '@/components/controls';
import { useEditor, useView } from '@/state/editor';
import { useShallow } from 'zustand/react/shallow';
import { timelineVisible } from '@/state/view';
import { useSpace } from '@/space/Viewports';
import { showEdit, useDesk } from '@/reel/desk';
import { profiles, type Panel } from '@/desk/layout';
import { editLayout, pref, useLayout } from '@/desk/prefs';
import type { Room } from '@/reel/desk';
import { closeDrawer } from './workspace';
import s from './MobileBar.module.css';

const SceneLayers = lazy(() => import('@/desk/Pool').then(({ Layers }) => ({ default: Layers })));

function Label({ children }: { children: string }) {
  return <span className={s.label}>{children}</span>;
}

function toggleEditPanel(id: 'media' | 'layers' | 'clip', compact: boolean) {
  const current = useDesk.getState().tab;
  let tab: Room = current;
  const requested: Panel = id;
  if (!profiles[tab].left.includes(requested) && !profiles[tab].right.includes(requested)) tab = 'Cut';
  const changed = tab !== current;
  showEdit(tab);
  const panel: Panel = id === 'clip' ? (profiles[tab].right[0] ?? 'clip') : requested;
  const side = profiles[tab].left.includes(panel) ? 'left' : 'right';
  if (compact) {
    const phone = useLayout.getState().phone;
    if (changed) requestAnimationFrame(() => pref({ phone: panel }));
    else pref({ phone: phone === panel ? undefined : panel });
    return;
  }
  const layout = useLayout.getState().rooms[tab];
  const open = !layout.hide[side] && layout.active[side] === panel;
  editLayout(tab, {
    pos: { ...layout.pos, [panel]: side },
    hide: { ...layout.hide, [side]: open },
    active: { ...layout.active, [side]: panel },
  });
}

interface MobileBarProps {
  playbackControlsOpen: boolean;
  onPlaybackControlsChange: (open: boolean) => void;
  onStartFullscreenPlayback: () => void;
}

export function MobileBar({
  playbackControlsOpen,
  onPlaybackControlsChange,
  onStartFullscreenPlayback,
}: MobileBarProps) {
  const [compact, setCompact] = useState(() => window.innerWidth <= 740);
  const press = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const holdTimer = useRef<number | undefined>(undefined);
  const clickTimer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const suppressClick = useRef(false);
  const page = useAlpha((state) => state.page);
  const space = useSpace();
  const [layersOpen, setLayersOpen] = useState(false);
  const { editing, playing } = useEditor(
    useShallow((state) => ({
      editing: state.ui.mode === 'edit' && timelineVisible(state.ui),
      playing: state.playing,
    }))
  );
  const { uiMode, drawer, lib, section } = useView(({ uiMode, drawer, lib, section }) => ({
    uiMode,
    drawer,
    lib,
    section,
  }));
  const tab = useDesk((state) => state.tab);
  const phonePanel = useLayout((state) => state.phone);

  const clearHold = () => {
    if (holdTimer.current !== undefined) window.clearTimeout(holdTimer.current);
    holdTimer.current = undefined;
  };
  const cancelPlayPress = () => {
    clearHold();
    press.current = null;
    held.current = false;
  };
  const startPlayPress = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    cancelPlayPress();
    press.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = undefined;
      held.current = true;
      onPlaybackControlsChange(true);
    }, 520);
  };
  const movePlayPress = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = press.current;
    if (
      start?.pointerId === event.pointerId &&
      !held.current &&
      (Math.abs(event.clientX - start.x) > 12 || Math.abs(event.clientY - start.y) > 12)
    )
      cancelPlayPress();
  };
  const finishPlayPress = (pointerId: number) => {
    if (press.current?.pointerId !== pointerId) return;
    clearHold();
    press.current = null;
    if (!held.current) return;
    held.current = false;
    suppressClick.current = true;
    if (clickTimer.current !== undefined) window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(() => {
      suppressClick.current = false;
      clickTimer.current = undefined;
    }, 1000);
  };

  useEffect(() => {
    const update = () => setCompact(window.innerWidth <= 740);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  useEffect(() => {
    if (!compact || page !== 'Artist') onPlaybackControlsChange(false);
    if (!compact || page !== 'Artist' || editing || drawer) setLayersOpen(false);
  }, [compact, page, editing, drawer, onPlaybackControlsChange]);
  useEffect(() => {
    if (!layersOpen) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLayersOpen(false);
    };
    document.addEventListener('keydown', key, true);
    return () => document.removeEventListener('keydown', key, true);
  }, [layersOpen]);
  useEffect(
    () => () => {
      clearHold();
      if (clickTimer.current !== undefined) window.clearTimeout(clickTimer.current);
    },
    []
  );

  if (page !== 'Artist' || !compact) return null;

  const play = (
    <Btn
      act="play"
      icon={playing ? 'Pause' : 'Play'}
      label={playing ? 'Pause playback' : 'Play playback'}
      active={playing}
      className={`${s.item} ${s.play}`}
      data-mobile-action="play"
      aria-expanded={playbackControlsOpen}
      aria-controls="mobile-playback-controls"
      onPointerDown={startPlayPress}
      onPointerMove={movePlayPress}
      onPointerUp={(event) => finishPlayPress(event.pointerId)}
      onPointerCancel={cancelPlayPress}
      onPointerLeave={() => {
        if (press.current && !held.current) cancelPlayPress();
      }}
      onContextMenu={(event) => event.preventDefault()}
      onClickCapture={(event) => {
        if (suppressClick.current) {
          event.preventDefault();
          event.stopPropagation();
          suppressClick.current = false;
          if (clickTimer.current !== undefined) window.clearTimeout(clickTimer.current);
          clickTimer.current = undefined;
          return;
        }
        if (playbackControlsOpen) onPlaybackControlsChange(false);
      }}
    />
  );

  const nextWorkspace = uiMode === 'studio' ? 'monitor' : 'time';
  const workspaceLabel = uiMode === 'studio' ? 'Canvas' : uiMode === 'monitor' ? 'Timeline' : 'Studio';
  const inspectorPanel = profiles[tab].right[0] ?? 'clip';
  const editPanelAction =
    (panel: 'media' | 'layers' | 'clip') => (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      toggleEditPanel(panel, compact);
    };
  return (
    <>
      <nav
        className={`${s.bar} ${!space ? s.hasTools : s.spaceBar}`}
        aria-label="Mobile studio navigation"
        data-space-tools={space || undefined}
        data-editor-footer={editing || undefined}
      >
        {!space && (
          <Btn
            act="shelf"
            value="tools"
            icon="PencilRuler"
            label="Drawing tools"
            active={drawer === 'library' && lib === 'tools'}
            className={s.item}
            data-mobile-action="tools"
          >
            <Label>Tools</Label>
          </Btn>
        )}
        {editing ? (
          <button
            type="button"
            className={cx('btn', s.item, phonePanel === 'media' && 'active')}
            aria-label="Assets"
            aria-pressed={phonePanel === 'media'}
            data-mobile-action="assets"
            onClick={editPanelAction('media')}
          >
            <Icon name="FolderOpen" size={16} />
            <Label>Assets</Label>
          </button>
        ) : (
          <Btn
            act="shelf"
            value="assets"
            icon="FolderOpen"
            label="Assets"
            active={drawer === 'library' && lib === 'assets'}
            className={s.item}
            data-mobile-action="assets"
          >
            <Label>Assets</Label>
          </Btn>
        )}
        {editing ? (
          <button
            type="button"
            className={cx('btn', s.item, phonePanel === 'layers' && 'active')}
            aria-label="Layers"
            aria-pressed={phonePanel === 'layers'}
            data-mobile-action="layers"
            onClick={editPanelAction('layers')}
          >
            <Icon name="Layers2" size={16} />
            <Label>Layers</Label>
          </button>
        ) : (
          <button
            type="button"
            className={cx('btn', s.item, layersOpen && 'active')}
            aria-label="Layers"
            aria-pressed={layersOpen}
            aria-expanded={layersOpen}
            aria-controls="mobile-layer-panel"
            data-mobile-action="layers"
            onClick={() => {
              if (!layersOpen) {
                closeDrawer();
                onPlaybackControlsChange(false);
              }
              setLayersOpen(!layersOpen);
            }}
          >
            <Icon name="Layers2" size={16} />
            <Label>Layers</Label>
          </button>
        )}
        {play}
        <button
          type="button"
          className={cx('btn', s.item, s.fullscreen)}
          aria-label="Play in full screen"
          title="Play in full screen"
          data-mobile-action="fullscreen"
          onClick={onStartFullscreenPlayback}
        >
          <Icon name="MonitorPlay" size={18} />
          <Label>Fullscreen</Label>
        </button>
        <Btn
          act="maximize"
          value={nextWorkspace}
          icon={uiMode === 'studio' ? 'Maximize2' : uiMode === 'monitor' ? 'PanelBottom' : 'PanelsTopLeft'}
          label={
            uiMode === 'studio'
              ? 'Focus canvas'
              : uiMode === 'monitor'
                ? 'Focus timeline'
                : 'Return to studio layout'
          }
          active={uiMode !== 'studio'}
          className={s.item}
          data-mobile-action="workspace"
        >
          <Label>{workspaceLabel}</Label>
        </Btn>
        {editing ? (
          <button
            type="button"
            className={cx('btn', s.item, phonePanel === inspectorPanel && 'active')}
            aria-label="Inspector"
            aria-pressed={phonePanel === inspectorPanel}
            data-mobile-action="inspector"
            onClick={editPanelAction('clip')}
          >
            <Icon name="SlidersHorizontal" size={16} />
            <Label>Inspector</Label>
          </button>
        ) : (
          <Btn
            act="dock-panel"
            value={section}
            icon="SlidersHorizontal"
            label="Inspector"
            active={drawer === 'inspector'}
            className={s.item}
            data-mobile-action="inspector"
          >
            <Label>Inspector</Label>
          </Btn>
        )}
      </nav>
      {!editing && layersOpen && (
        <div
          className={s.layersScrim}
          data-mobile-layer-scrim=""
          onClick={(event) => {
            if (event.target === event.currentTarget) setLayersOpen(false);
          }}
        >
          <section
            id="mobile-layer-panel"
            className={s.layersSheet}
            role="dialog"
            aria-modal="true"
            aria-label="Timeline and canvas layers"
            data-mobile-layer-panel=""
          >
            <header className={s.layersHead}>
              <span className={s.layersHandle} aria-hidden="true" />
              <div className={s.layersTitle}>
                <Icon name="Layers3" size={16} />
                <strong>Layers</strong>
                <span>Timeline & canvas</span>
              </div>
              <button
                type="button"
                className={cx('btn', s.layersClose)}
                aria-label="Close layers panel"
                onClick={() => setLayersOpen(false)}
              >
                <Icon name="X" size={16} />
              </button>
            </header>
            <div className={s.layersBody}>
              <Suspense fallback={<div className={s.layersLoading}>Loading layers…</div>}>
                <SceneLayers />
              </Suspense>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
