import { useAlpha, type AlphaMode, type WriterTab } from '@/alpha/state';
import { PreviewToggle } from '@/timeline/PreviewWindow';
import { HeaderTools } from '@/studio/ToolBuilder';
import { useLook } from '@/studio/settings';
import { StudioDocks } from '@/studio/HeaderDocks';
import { timelineVisible } from '@/state/view';
import { statusChip } from '@/licensing/status';
import { useEvaluation } from '@/licensing/store';
import { useUserProfiles } from '@/state/userProfiles';
import { useEditor } from '@/state/editor';
import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LOGO_PATH, LOGO_VIEWBOX } from '@/logo';
import s from './Header.module.css';
import { Btn, Chevron, Divider, Icon, cmd, cx, tip } from './controls';
import { WindowControls } from './WindowControls';
import { saveStatusWords } from './saveStatus';
import { Select } from '@/components/FormControls';

const WRITER_TABS: { id: WriterTab; icon: string }[] = [
  { id: 'Script', icon: 'PenLine' },
  { id: 'Storyboard', icon: 'ListVideo' },
  { id: 'Planning', icon: 'Rows3' },
];

const HOME_MODES: { mode: AlphaMode; phrase: string; icon: string }[] = [
  { mode: 'Artist', phrase: 'Animate, edit and compose', icon: 'Clapperboard' },
  { mode: 'Writer', phrase: 'Shape the story', icon: 'PenTool' },
  { mode: 'Marketplace', phrase: 'Your content library', icon: 'LayoutGrid' },
  { mode: 'Developer', phrase: 'Build with nodes', icon: 'Workflow' },
];

function LogoMark() {
  return (
    <svg className={s.logo} viewBox={LOGO_VIEWBOX} fill="currentColor" aria-hidden="true">
      <path d={LOGO_PATH} />
    </svg>
  );
}

export function Header({ timeline }: { timeline: boolean }) {
  const prefs = useLook();
  const license = useEvaluation();
  const page = useAlpha((state) => state.page);
  const go = useAlpha((state) => state.go);
  const writerTab = useAlpha((state) => state.writerTab);
  const setWriterTab = useAlpha((state) => state.setWriterTab);
  const editing = useEditor((st) => st.ui.mode === 'edit' && timelineVisible(st.ui));
  const { name, profile, dirty, failed, savedAt, canUndo, canRedo, shotCount } = useEditor(
    useShallow((state) => ({
      name: state.project.name,
      profile: state.ui.profile,
      dirty: state.dirty,
      failed: state.ui.saveFailed,
      savedAt: state.savedAt,
      canUndo: state.undoStack.length > 0,
      canRedo: state.redoStack.length > 0,
      shotCount: state.project.story?.shots.length ?? 0,
    }))
  );
  const words = saveStatusWords(dirty, !!failed, savedAt);
  useEffect(() => {
    document.title = `${dirty ? '• ' : ''}${name} — Alpha0`;
  }, [name, dirty]);
  const avatar = useUserProfiles((state) => state.users.find((u) => u.id === state.activeId)?.avatar);
  // Timeline-editing chrome (Animate back, preview, docks, export) belongs
  // to Artist only; in other modes the studio sits hidden behind the page.
  const artistEditing = page === 'Artist' && editing;
  if (page === 'Home') {
    const user = profile || 'Local artist';
    function openMode(next: AlphaMode) {
      go(next);
      window.dispatchEvent(new Event('resize'));
    }
    return (
      <header id="topbar" className={`${s.topbar} ${s.homebar}`} data-tauri-drag-region>
        <button
          className={`${s.brand} ${s.homeBrand}`}
          data-act="brand"
          {...tip('Alpha0 menu|File · Edit · Layer · Animation · View · Help')}
          aria-haspopup="menu"
        >
          <LogoMark />
          <Chevron />
        </button>
        <nav className={s.workspaceNav} aria-label="Workspaces">
          {HOME_MODES.map((item) => (
            <button
              key={item.mode}
              type="button"
              className={s.workspaceMode}
              aria-label={`${item.mode} · ${item.phrase}`}
              title={item.phrase}
              onClick={() => openMode(item.mode)}
            >
              <Icon name={item.icon} size={15} />
              <span>{item.mode}</span>
            </button>
          ))}
        </nav>
        <span className={s.homeSpacer} />
        <div className={s.homeActions}>
          <Btn
            act="save-status"
            icon={failed ? 'CloudOff' : dirty ? 'CloudUpload' : 'CloudCheck'}
            label={words.tip}
            hidden={!prefs.showStatus}
            className={s.status}
            data-state={words.state}
            aria-label={words.tip}
          />
          <Btn
            act="palette"
            icon="Search"
            label="Search commands|Ctrl K"
            size={17}
            className={s.homeTool}
            hidden={!prefs.showFind}
          />
          <Btn
            act="shortcuts"
            icon="Keyboard"
            label="Keyboard shortcuts|?"
            size={18}
            className={s.homeTool}
            hidden={!prefs.showKeys}
          />
          <Btn
            act="options"
            value="prefs"
            icon="Settings"
            label="Studio preferences"
            size={18}
            className={s.homeTool}
          />
          <button
            type="button"
            className={s.profileChip}
            data-act="profile"
            aria-haspopup="menu"
            aria-label={`Profile · ${user}`}
            title="Profile menu"
            hidden={!prefs.showUser}
          >
            <span className={s.profileAvatar} aria-hidden="true">
              {avatar ? (
                <img className={s.profileAvatarImg} src={avatar} alt="" />
              ) : (
                <Icon name="CircleUserRound" size={17} />
              )}
            </span>
            <span className={s.profileName}>{user}</span>
            <Chevron />
          </button>
        </div>
        <WindowControls />
      </header>
    );
  }
  return (
    <header id="topbar" className={cx(s.topbar, page === 'Artist' && s.artistbar)} data-tauri-drag-region>
      <button
        className={s.brand}
        data-act="brand"
        {...tip('Alpha0 menu|File · Edit · Layer · Animation · View · Help')}
        aria-haspopup="menu"
      >
        <LogoMark />
        <Chevron />
      </button>
      <HeaderTools>
        {page === 'Artist' ? (
          <>
            <Divider />
            <Btn act="new" icon="FilePlus" label="New project|Ctrl N" className={s.extra} />
            <Btn act="open" icon="FolderOpen" label="Open project|Ctrl O" className={s.extra} />
            <Btn act="save" icon="Save" label="Save project|Ctrl S" />
            <Btn act="import" icon="Import" label="Import media|Ctrl I" className={s.extra} />
            <Divider />
            {artistEditing ? (
              <Btn
                act="mode"
                value="timeline"
                icon="ArrowLeft"
                label="Back to animation editor"
                className={s.leave}
              >
                Animate
              </Btn>
            ) : (
              <>
                <Btn
                  act="new-layer"
                  value="drawing"
                  icon="Pencil"
                  label="Add draw group"
                  className={s.draw}
                />
                <button
                  type="button"
                  className={s.drawing}
                  {...cmd('ink-shelf')}
                  {...tip('Open drawing tools')}
                >
                  Draw
                  <Chevron />
                </button>
                <Btn act="tool" value="shape" icon="Shapes" label="Draw shape|Q" className={s.extra} />
                <Btn act="tool" value="text" icon="Type" label="Insert text|T" className={s.extra} />
                <Btn
                  act="new-layer"
                  value="nodes"
                  icon="Workflow"
                  label="Add Node Graph layer"
                  className={s.wide}
                />
              </>
            )}
          </>
        ) : page === 'Writer' ? (
          <>
            <Divider />
            <Btn act="new" icon="FilePlus" label="New project|Ctrl N" className={s.extra} />
            <Btn act="open" icon="FolderOpen" label="Open project|Ctrl O" className={s.extra} />
            <Btn act="save" icon="Save" label="Save project|Ctrl S" />
          </>
        ) : null}
      </HeaderTools>
      <div id="projectbar" className={s.projectbar} data-tauri-drag-region>
        <button
          type="button"
          aria-label="Home"
          title="Start screen"
          onClick={() => go('Home')}
          className={`btn ${s.projectHome}`}
        >
          <Icon name="House" size={17} className={s.projectHomeIcon} />
          <LogoMark />
        </button>
        <button
          className={s.projectTitle}
          {...cmd('menu', 'Project')}
          {...tip(dirty || failed ? 'Project menu · Unsaved changes' : 'Project menu')}
          aria-label={dirty || failed ? `${name} (unsaved changes)` : undefined}
        >
          <span>{name}</span>
          {words.state !== 'saved' && (
            <span className={s.saveBadge} data-state={words.state} aria-hidden="true" />
          )}
          <Chevron />
        </button>
        <Select
          ariaLabel="Application mode"
          value={page}
          onChange={(v) => {
            go(v as AlphaMode);
            window.dispatchEvent(new Event('resize'));
          }}
          className={s.appMode}
          options={['Artist', 'Writer', 'Marketplace', 'Developer'].map((m) => ({
            value: m,
            label: m,
          }))}
        />
        {page === 'Writer' && (
          <nav className={s.writerTabs} aria-label="Writer pages">
            {WRITER_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={s.writerTab}
                aria-label={item.id}
                aria-pressed={writerTab === item.id}
                onClick={() => setWriterTab(item.id)}
              >
                <Icon name={item.icon} size={15} />
                <span>{item.id}</span>
                {item.id === 'Storyboard' && shotCount > 0 && (
                  <span className={s.writerTabCount} aria-hidden="true">
                    {shotCount}
                  </span>
                )}
              </button>
            ))}
          </nav>
        )}
        <Btn
          act="save-status"
          icon={failed ? 'CloudOff' : dirty ? 'CloudUpload' : 'CloudCheck'}
          label={words.tip}
          hidden={!prefs.showStatus}
          className={s.status}
          data-state={words.state}
          aria-label={words.tip}
        />
      </div>
      <div id="appbuttons" className={s.actions} data-tauri-drag-region>
        {(page === 'Artist' || page === 'Writer') && (
          <>
            <Btn
              hidden={!prefs.showUndo}
              act="undo"
              icon="Undo2"
              label="Undo|Ctrl Z"
              size={17}
              disabled={!canUndo}
            />
            <Btn
              hidden={!prefs.showUndo}
              act="redo"
              icon="Redo2"
              label="Redo|Ctrl Shift Z"
              size={17}
              disabled={!canRedo}
            />
            <Divider />
          </>
        )}
        <Btn
          hidden={!prefs.showFind}
          act="palette"
          icon="Search"
          label="Search commands|Ctrl K"
          size={17}
          className={s.find}
        />
        <Btn
          hidden={!prefs.showKeys}
          act="shortcuts"
          icon="Keyboard"
          label="Keyboard shortcuts|?"
          size={18}
          className={s.extra}
        />
        {artistEditing && <PreviewToggle />}
        <div id="dock-switcher" className={s.docks} role="group" aria-label="Docks and layout">
          {page === 'Artist' && !editing && <StudioDocks timeline={timeline} />}
        </div>
        <Divider />
        <Btn
          act="license"
          icon={license.status === 'trial' ? 'Sparkles' : 'BadgeCheck'}
          label={`License & plans · ${statusChip(license)}`}
          className={s.licenseChip}
          data-status={license.status}
          size={16}
        >
          <span>
            {license.status === 'trial' ? `Trial · ${license.daysLeft ?? 0}d` : statusChip(license)}
          </span>
        </Btn>
        <Btn act="options" value="prefs" icon="Settings" label="Studio preferences" size={18} />
        {artistEditing ? (
          <Btn act="export" icon="ArrowUpFromLine" label="Export scene" className={s.export}>
            <span>Export</span>
          </Btn>
        ) : (
          <Btn
            act="profile"
            icon="CircleUserRound"
            label={'Profile · ' + (profile || 'Local artist')}
            hidden={!prefs.showUser}
            className={s.profile}
            size={21}
          />
        )}
      </div>
      {page === 'Artist' && (
        <div className={s.mobileArtistHeader} data-mobile-header="">
          <button type="button" className={s.mobileHome} aria-label="Home" onClick={() => go('Home')}>
            <LogoMark />
          </button>
          <Btn
            hidden={!prefs.showUndo}
            act="undo"
            icon="Undo2"
            label="Undo|Ctrl Z"
            size={17}
            disabled={!canUndo}
            className={s.mobileHistory}
          />
          <Btn
            hidden={!prefs.showUndo}
            act="redo"
            icon="Redo2"
            label="Redo|Ctrl Shift Z"
            size={17}
            disabled={!canRedo}
            className={s.mobileHistory}
          />
          <button
            type="button"
            className={s.mobileProjectTitle}
            {...cmd('menu', 'Project')}
            {...tip('Project menu')}
          >
            <span>{name}</span>
            <Chevron />
          </button>
          <Btn
            act="save"
            icon="Save"
            label={dirty ? 'Save project changes' : 'Save project'}
            className={s.mobileSave}
            data-dirty={dirty || undefined}
          />
          <Btn
            act="license"
            icon="BadgeCheck"
            label={`License · ${statusChip(license)}`}
            size={18}
            className={s.mobileLicense}
            data-mobile-action="license"
          />
          <Btn
            act="options"
            value="prefs"
            icon="Settings"
            label="Studio preferences"
            size={19}
            className={s.mobileSettings}
            data-mobile-action="settings"
          />
          <button
            type="button"
            className={s.mobileMore}
            data-act="brand"
            aria-haspopup="menu"
            {...tip('Application menu')}
          >
            <Icon name="Ellipsis" size={20} />
          </button>
        </div>
      )}
      <WindowControls />
    </header>
  );
}
