import {
  bundle,
  exportStoredTemplate,
  openProjectDetailed,
  openStoredRecent,
  openStoredTemplate,
  rememberCurrentProject,
  renderProjectThumbnail,
  safeName,
  saveTemplateOnDevice,
} from '@/engine/io';
import { encodeProjectContainer } from '@/engine/archiveContainer';
import { useEffect, useMemo, useRef, useState } from 'react';
import { run } from '@/commands/registry';
import { confirmDialog, inputDialog } from '@/components/Fields';
import { Icon } from '@/components/controls';
import { chooseDestination, writeProjectDestination, destinationResultMessage } from '@/engine/saveFile';
import { editor, workingProject } from '@/state/editor';
import {
  clearRecentProjects,
  hydrateRecentProjects,
  removeRecentProject,
  useRecentProjects,
  type RecentProjectMeta,
} from '@/state/recentProjects';
import {
  clearProjectTemplates,
  hydrateProjectTemplates,
  removeProjectTemplate,
  renameProjectTemplate,
  rememberProjectTemplate,
  useProjectTemplates,
  type ProjectTemplateMeta,
} from '@/state/projectTemplates';
import { say } from '@/app/overlays';
import { openUserManager } from '@/components/UserManager';
import { fittedImageFile, setUserHeroBg, setUserHomeView, useUserProfiles } from '@/state/userProfiles';
import { openNewProjectWizard, Wizard } from './NewProjectWizard';
import pkg from '../../package.json';
import { useAlpha } from './state';
import s from './HomeScreen.module.css';
import { Select, TextInput } from '@/components/FormControls';
import { openLicense } from '@/components/LicenseManager';
import { useEvaluation } from '@/licensing/store';
import { statusChip } from '@/licensing/status';

type HomeView = 'grid' | 'list';
type SortOrder = 'updated' | 'oldest' | 'name';
type ProjectMetaLike = RecentProjectMeta | ProjectTemplateMeta;

const APP_VERSION = typeof pkg.version === 'string' && pkg.version ? pkg.version : '0.1.0';

async function saveTemplate() {
  try {
    const projectId = workingProject().uid,
      revision = editor().revision;
    const target = await chooseDestination(
      safeName(workingProject().name) + '.a0t',
      'a0t',
      'application/zip',
      'Alpha0 template'
    );
    if (!target) return;
    if (workingProject().uid !== projectId || editor().revision !== revision || editor().pending) {
      say('The project changed while choosing a destination. Please export again.', 'Info');
      return;
    }
    const doc = bundle();
    const archive = await encodeProjectContainer(doc, 'template');
    if (workingProject().uid !== projectId || editor().revision !== revision || editor().pending) {
      say('The project changed while preparing the template. Please export again.', 'Info');
      return;
    }
    const result = await writeProjectDestination(target, new Blob([archive], { type: 'application/zip' }), {
      keepInAppLabel: 'Save to Templates',
      keepInApp: async () => {
        if (workingProject().uid !== projectId || editor().revision !== revision || editor().pending)
          throw Error('The project changed before its template copy could be saved.');
        const saved = await rememberProjectTemplate(doc, renderProjectThumbnail());
        if (!saved) throw Error('Could not save the template to Alpha0 on this device.');
      },
    });
    if (result === 'cancelled') return;
    if (result !== 'kept') rememberCurrentProject();
    say(destinationResultMessage(target, result, 'Template exported'), 'FileDown');
  } catch (error) {
    say(error instanceof Error ? error.message : 'Could not save template', 'CircleAlert');
  }
}

function HeroDoodles() {
  return (
    <svg
      className={s.heroDoodles}
      viewBox="0 0 900 240"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <g fill="none" stroke="var(--accent-light)" strokeWidth="2" opacity="0.35">
        <circle cx="770" cy="52" r="44" />
        <circle cx="770" cy="52" r="26" strokeDasharray="3 7" />
        <path d="M96 196 q18 -22 36 0 t36 0 t36 0 t36 0 t36 0" />
        <path d="M560 204 l22 -34 l22 34 l22 -34 l22 34" />
        <path d="M150 34 L156 50 L172 56 L156 62 L150 78 L144 62 L128 56 L144 50 Z" />
        <path d="M430 44 L436 58 L450 64 L436 70 L430 84 L424 70 L410 64 L424 58 Z" />
        <path d="M640 150 l26 44 h-52 Z" />
        <path d="M300 60 a26 26 0 1 1 -18 44 a17 17 0 1 0 12 -28" />
      </g>
      <g fill="var(--accent-light)" opacity="0.4">
        <circle cx="240" cy="120" r="3.5" />
        <circle cx="520" cy="110" r="3" />
        <circle cx="690" cy="180" r="3.5" />
        <circle cx="60" cy="90" r="3" />
        <circle cx="850" cy="150" r="4" />
      </g>
      <g fill="none" stroke="#ffffff" strokeWidth="1.6" opacity="0.16">
        <circle cx="350" cy="170" r="30" />
        <path d="M820 40 q16 -18 32 0 t32 0" />
        <path d="M40 140 l18 30 h-36 Z" />
      </g>
    </svg>
  );
}

function updatedLabel(timestamp: number): string {
  const elapsed = Math.max(0, Date.now() - timestamp);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (elapsed < minute) return 'Just now';
  if (elapsed < hour) return `${Math.floor(elapsed / minute)} min ago`;
  if (elapsed < day) return `${Math.floor(elapsed / hour)} hr ago`;
  if (elapsed < 7 * day) return `${Math.floor(elapsed / day)} d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function detailLine(item: ProjectMetaLike): string {
  const parts = [`${item.width} × ${item.height}`, `${item.fps} fps`];
  if (item.frames > 0) parts.push(`${item.frames} frames`);
  if (item.media > 0) parts.push(`${item.media} media`);
  return parts.join(' · ');
}

function thumbBox(item: ProjectMetaLike, boxRatio = 16 / 8.6): { width: string; height: string } {
  const ratio = item.width > 0 && item.height > 0 ? item.width / item.height : 16 / 9;
  let width = 0.7;
  let height = (width * boxRatio) / ratio;
  if (height > 0.68) {
    height = 0.68;
    width = (height * ratio) / boxRatio;
  }
  return { width: `${Math.max(0.08, width) * 100}%`, height: `${Math.max(0.04, height) * 100}%` };
}

function sortProjects<T extends ProjectMetaLike>(list: T[], sort: SortOrder): T[] {
  const sorted = [...list];
  if (sort === 'name')
    sorted.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  else if (sort === 'oldest') sorted.sort((a, b) => a.updatedAt - b.updatedAt);
  else sorted.sort((a, b) => b.updatedAt - a.updatedAt);
  return sorted;
}

function Thumb({ item, row = false }: { item: ProjectMetaLike; row?: boolean }) {
  const initial = (item.name.trim()[0] || 'A').toUpperCase();
  return (
    <span className={row ? s.rowThumb : s.thumb} aria-hidden="true">
      <span className={s.thumbCanvas} style={thumbBox(item, row ? 16 / 10 : 16 / 8.6)}>
        {item.thumbnail ? (
          <img className={s.thumbImage} src={item.thumbnail} alt="" />
        ) : (
          <span className={s.thumbInitial}>{initial}</span>
        )}
      </span>
    </span>
  );
}

function RecentCard({
  item,
  list,
  busy,
  onOpen,
  onRemove,
}: {
  item: RecentProjectMeta;
  list: boolean;
  busy: boolean;
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const removeButton = (
    <button
      type="button"
      className={list ? s.rowAction : s.remove}
      aria-label={`Remove ${item.name} from recent projects`}
      title="Remove from recent projects"
      disabled={busy}
      onClick={() => onRemove(item.id)}
    >
      <Icon name="CircleX" size={15} />
    </button>
  );
  if (list) {
    return (
      <article className={s.row}>
        <button
          type="button"
          className={s.rowOpen}
          aria-label={`Open recent project ${item.name}`}
          disabled={busy}
          onClick={() => onOpen(item.id)}
        >
          <Thumb item={item} row />
          <span className={s.info}>
            <strong>{item.name}</strong>
            <small>{detailLine(item)}</small>
          </span>
          <span className={s.rowTime}>
            <Icon name="Clock3" size={12} />
            {updatedLabel(item.updatedAt)}
          </span>
        </button>
        <span className={s.rowActions}>{removeButton}</span>
      </article>
    );
  }
  return (
    <article className={s.card}>
      <button
        type="button"
        className={s.cardOpen}
        aria-label={`Open recent project ${item.name}`}
        disabled={busy}
        onClick={() => onOpen(item.id)}
      >
        <Thumb item={item} />
        <span className={s.info}>
          <strong>{item.name}</strong>
          <small>{detailLine(item)}</small>
          <time dateTime={new Date(item.updatedAt).toISOString()}>
            <Icon name="Clock3" size={12} />
            {updatedLabel(item.updatedAt)}
          </time>
        </span>
      </button>
      {removeButton}
    </article>
  );
}

function TemplateCard({
  item,
  list,
  busy,
  onOpen,
  onExport,
  onRename,
  onRemove,
}: {
  item: ProjectTemplateMeta;
  list: boolean;
  busy: boolean;
  onOpen: (id: string) => void;
  onExport: (id: string) => void;
  onRename: (item: ProjectTemplateMeta) => void;
  onRemove: (item: ProjectTemplateMeta) => void;
}) {
  const actions = (
    <>
      <button
        type="button"
        className={s.iconBtn}
        aria-label={`Export template ${item.name} as .a0t file`}
        title="Export .a0t file"
        disabled={busy}
        onClick={() => onExport(item.id)}
      >
        <Icon name="FileDown" size={15} />
      </button>
      <button
        type="button"
        className={s.iconBtn}
        aria-label={`Rename template ${item.name}`}
        title="Rename template"
        disabled={busy}
        onClick={() => onRename(item)}
      >
        <Icon name="PencilLine" size={15} />
      </button>
      <button
        type="button"
        className={`${s.iconBtn} ${s.dangerBtn}`}
        aria-label={`Remove template ${item.name}`}
        title="Remove template"
        disabled={busy}
        onClick={() => onRemove(item)}
      >
        <Icon name="CircleX" size={15} />
      </button>
    </>
  );
  if (list) {
    return (
      <article className={s.row}>
        <button
          type="button"
          className={s.rowOpen}
          aria-label={`Use template ${item.name}`}
          disabled={busy}
          onClick={() => onOpen(item.id)}
        >
          <Thumb item={item} row />
          <span className={s.info}>
            <strong>{item.name}</strong>
            <small>{detailLine(item)}</small>
          </span>
          <span className={s.rowTime}>
            <Icon name="Clock3" size={12} />
            Saved {updatedLabel(item.updatedAt)}
          </span>
        </button>
        <span className={s.rowActions}>{actions}</span>
      </article>
    );
  }
  return (
    <article className={s.card}>
      <button
        type="button"
        className={s.cardOpen}
        aria-label={`Use template ${item.name}`}
        disabled={busy}
        onClick={() => onOpen(item.id)}
      >
        <Thumb item={item} />
        <span className={s.info}>
          <strong>{item.name}</strong>
          <small>{detailLine(item)}</small>
          <time dateTime={new Date(item.updatedAt).toISOString()}>
            <Icon name="Clock3" size={12} />
            Saved {updatedLabel(item.updatedAt)}
          </time>
        </span>
      </button>
      <span className={s.cardActions}>{actions}</span>
    </article>
  );
}

function SkeletonCard({ list = false }: { list?: boolean }) {
  if (list) {
    return (
      <div className={`${s.skeletonRow} ${s.row}`} aria-hidden="true">
        <span className={s.skeletonThumb} />
        <span className={s.skeletonLines}>
          <span />
          <span />
        </span>
      </div>
    );
  }
  return (
    <div className={`${s.skeletonCard} ${s.card}`} aria-hidden="true">
      <span className={s.skeletonThumb} />
      <span className={s.skeletonLines}>
        <span />
        <span />
      </span>
    </div>
  );
}

export function HomeScreen() {
  const items = useRecentProjects((state) => state.items);
  const loading = useRecentProjects((state) => state.loading);
  const error = useRecentProjects((state) => state.error);
  const templates = useProjectTemplates((state) => state.items);
  const templatesLoading = useProjectTemplates((state) => state.loading);
  const templatesError = useProjectTemplates((state) => state.error);
  const [opening, setOpening] = useState<string | null>(null);
  const activeUser = useUserProfiles(
    (state) => state.users.find((u) => u.id === state.activeId) ?? state.users[0]
  );
  const userName = activeUser?.name ?? 'Local artist';
  const heroBg = useUserProfiles((state) => state.heroBg);
  const license = useEvaluation();
  const userHomeView = useUserProfiles((state) => state.homeView);
  const heroInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortOrder>('updated');
  const [templateQuery, setTemplateQuery] = useState('');
  const [templateSort, setTemplateSort] = useState<SortOrder>('updated');
  const [resourcesOpen, setResourcesOpen] = useState(false);
  const list = userHomeView === 'list';
  const busy = !!opening;
  const hasLibraryItems = items.length > 0 || templates.length > 0;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return sortProjects(
      items.filter((item) => !needle || `${item.name} ${detailLine(item)}`.toLowerCase().includes(needle)),
      sort
    );
  }, [items, query, sort]);

  const filteredTemplates = useMemo(() => {
    const needle = templateQuery.trim().toLowerCase();
    return sortProjects(
      templates.filter(
        (item) => !needle || `${item.name} ${detailLine(item)}`.toLowerCase().includes(needle)
      ),
      templateSort
    );
  }, [templates, templateQuery, templateSort]);

  useEffect(() => {
    void hydrateRecentProjects();
    void hydrateProjectTemplates();
  }, []);

  function changeView(next: HomeView) {
    setUserHomeView(next);
  }

  function goArtist() {
    useAlpha.getState().go('Artist');
    window.dispatchEvent(new Event('resize'));
  }

  async function pickHeroBg(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      say('Choose an image file for the hero background', 'CircleAlert');
      return;
    }
    try {
      const dataUrl = await fittedImageFile(file);
      setUserHeroBg(dataUrl);
      say('Hero background updated', 'ImagePlus');
    } catch (error) {
      say(error instanceof Error ? error.message : 'Could not use that image', 'CircleAlert');
    }
  }

  function clearHeroBg() {
    setUserHeroBg(null);
  }

  async function openAnyProject() {
    const result = await openProjectDetailed();
    if (result.opened) useAlpha.getState().go(result.mode ?? 'Artist');
  }

  async function openRecent(id: string) {
    if (opening) return;
    setOpening(`recent:${id}`);
    const opened = await openStoredRecent(id);
    if (opened) {
      const item = useRecentProjects.getState().items.find((entry) => entry.id === id);
      useAlpha.getState().go(item?.mode ?? 'Artist');
    } else setOpening(null);
  }

  async function openTemplate(id: string) {
    if (opening) return;
    setOpening(`template:${id}`);
    const opened = await openStoredTemplate(id);
    if (opened) goArtist();
    else setOpening(null);
  }

  async function saveCurrentToTemplates() {
    if (opening) return;
    setOpening('template:save');
    await saveTemplateOnDevice();
    setOpening(null);
  }

  function removeRecent(item: RecentProjectMeta) {
    confirmDialog(
      'Remove recent project',
      `Remove “${item.name}” and its local snapshot? Unsaved work in this snapshot may be lost. Saved project files are not deleted.`,
      'Remove snapshot',
      () => void removeRecentProject(item.id)
    );
  }

  function clearRecents() {
    confirmDialog(
      'Clear recent projects',
      'Remove every recent project and its local snapshot? Unsaved projects in this list may be lost. Project files saved on this device are not deleted.',
      'Clear list',
      () => void clearRecentProjects()
    );
  }

  function removeTemplate(item: ProjectTemplateMeta) {
    confirmDialog(
      'Remove template',
      `Remove “${item.name}” from the templates on this device? The project it was saved from is not deleted.`,
      'Remove template',
      () => void removeProjectTemplate(item.id)
    );
  }

  function clearTemplates() {
    confirmDialog(
      'Clear project templates',
      'Remove every saved template from this device? The projects they were saved from are not deleted.',
      'Clear templates',
      () => void clearProjectTemplates()
    );
  }

  function renameTemplate(item: ProjectTemplateMeta) {
    inputDialog('Rename template', 'Template name', item.name, (value) => {
      void renameProjectTemplate(item.id, value);
    });
  }

  function exploreGuide() {
    useAlpha.getState().go('Artist');
    run('guide');
  }

  function openExample() {
    useAlpha.getState().go('Artist');
    run('demo');
  }

  return (
    <div className={s.home} data-has-library-items={hasLibraryItems || undefined}>
      <aside className={s.rail} aria-label="Start a project">
        <section className={s.wizardPanel} aria-label="New project">
          <Wizard embedded />
        </section>
        <section className={s.accountPanel} aria-label="Profile and license">
          <button
            type="button"
            className={s.accountRow}
            onClick={openUserManager}
            title="Switch profile"
          >
            {activeUser?.avatar ? (
              <span className={s.accountAvatar} aria-hidden="true">
                <img className={s.accountAvatarImg} src={activeUser.avatar} alt="" />
              </span>
            ) : (
              <span
                className={s.accountAvatar}
                aria-hidden="true"
                style={{
                  background: `${activeUser?.color ?? '#ff784b'}26`,
                  color: activeUser?.color ?? '#ff784b',
                }}
              >
                {userName.trim()[0]?.toUpperCase() || 'A'}
              </span>
            )}
            <span className={s.accountMeta}>
              <strong>{userName}</strong>
              <small>Local profile · switch or edit</small>
            </span>
            <Icon name="ChevronDown" size={15} className={s.accountChevron} />
          </button>
          <span className={s.accountDivider} aria-hidden="true" />
          <button
            type="button"
            className={s.accountRow}
            data-status={license.status}
            title={license.detail}
            onClick={() => openLicense()}
          >
            <span className={s.accountLicenseIcon} aria-hidden="true">
              <Icon name={license.status === 'trial' ? 'Sparkles' : 'BadgeCheck'} size={16} />
            </span>
            <span className={s.accountMeta}>
              <strong>{statusChip(license)}</strong>
              <small>
                {license.status === 'unlicensed'
                  ? 'Activate a license or start the 3-month trial'
                  : 'License, plans and devices'}
              </small>
            </span>
            <Icon name="ChevronRight" size={15} className={s.accountChevron} />
          </button>
        </section>
        <div className={`${s.quickLinks} ${resourcesOpen ? s.quickLinksOpen : ''}`}>
          <button
            type="button"
            className={s.quickLinksToggle}
            aria-expanded={resourcesOpen}
            aria-controls="home-resources-links"
            onClick={() => setResourcesOpen((open) => !open)}
          >
            <span>More options</span>
            <Icon name="ChevronDown" size={16} />
          </button>
          <div id="home-resources-links" className={s.quickLinksGrid}>
            <button
              type="button"
              className={`${s.utilityLink} ${s.mobileResource}`}
              onClick={openUserManager}
            >
              <Icon name="CircleUserRound" size={16} />
              Switch profile
            </button>
            <button type="button" className={s.utilityLink} onClick={() => openLicense()}>
              <Icon name="BadgeCheck" size={16} />
              License &amp; plans
            </button>
            <button type="button" className={s.utilityLink} onClick={() => void saveTemplate()}>
              <Icon name="FileDown" size={16} />
              Save current project as template
            </button>
            <button type="button" className={s.utilityLink} onClick={() => void openAnyProject()}>
              <Icon name="FolderOpen" size={16} />
              Open a template file
            </button>
            <button type="button" className={s.utilityLink} onClick={exploreGuide}>
              <Icon name="BookOpen" size={16} />
              Explore the guide
            </button>
            <button type="button" className={s.utilityLink} onClick={openExample}>
              <Icon name="Play" size={16} />
              Open example project
            </button>
            <button
              type="button"
              className={`${s.utilityLink} ${s.mobileResource}`}
              onClick={() => heroInputRef.current?.click()}
            >
              <Icon name="ImagePlus" size={16} />
              Change start screen image
            </button>
            {heroBg && (
              <button type="button" className={`${s.utilityLink} ${s.mobileResource}`} onClick={clearHeroBg}>
                <Icon name="CircleX" size={16} />
                Remove start screen image
              </button>
            )}
          </div>
        </div>
      </aside>

      <header className={s.hero} style={heroBg ? { backgroundImage: `url(${heroBg})` } : undefined}>
        {!heroBg && <HeroDoodles />}
        <span className={s.heroScrim} aria-hidden="true" />
        <div className={s.heroContent}>
          <div className={s.mobileIntro}>
            <span className={s.mobileEyebrow}>
              <Icon name="Clapperboard" size={13} />
              ALPHA0 · CREATIVE STUDIO
            </span>
            <h1>What will you create today?</h1>
            <p>Start something new or pick up where you left off.</p>
          </div>
          <button
            type="button"
            className={`${s.heroUser} ${s.heroUserBtn}`}
            aria-label={`User ${userName} - switch user`}
            title="Switch user"
            onClick={openUserManager}
          >
            {activeUser?.avatar ? (
              <span className={s.heroAvatar} aria-hidden="true">
                <img className={s.heroAvatarImg} src={activeUser.avatar} alt="" />
              </span>
            ) : (
              <span
                className={s.heroAvatar}
                aria-hidden="true"
                style={{
                  background: `${activeUser?.color ?? '#ff784b'}26`,
                  borderColor: `${activeUser?.color ?? '#ff784b'}80`,
                  color: activeUser?.color ?? '#ff784b',
                }}
              >
                {userName.trim()[0]?.toUpperCase() || 'A'}
              </span>
            )}
            <span className={s.heroText}>
              <strong>{userName}</strong>
              <small>
                Alpha0 v{APP_VERSION}
                {items.length || templates.length
                  ? ` · ${items.length} recent · ${templates.length} templates`
                  : ''}
              </small>
            </span>
            <Icon name="ChevronDown" size={16} className={s.heroChevron} />
          </button>
          <div className={s.heroActions}>
            <button
              type="button"
              className={s.licenseChip}
              data-status={license.status}
              title={license.detail}
              onClick={() => openLicense()}
            >
              <Icon name={license.status === 'trial' ? 'Sparkles' : 'ShieldCheck'} size={13} />
              <span>{statusChip(license)}</span>
            </button>
            <button
              type="button"
              className={`${s.createBtn} ${s.mobileNewProject}`}
              onClick={() => void openNewProjectWizard()}
            >
              <Icon name="FilePlus" size={16} />
              New project
            </button>
            <button
              type="button"
              className={`${s.createBtn} ${s.openProjectBtn}`}
              onClick={() => void openAnyProject()}
            >
              <Icon name="FolderOpen" size={16} />
              Open project
            </button>
            <span className={s.heroBgBtns}>
              <button
                type="button"
                className={s.heroIconBtn}
                aria-label="Set hero background image"
                title="Set hero background image"
                onClick={() => heroInputRef.current?.click()}
              >
                <Icon name="ImagePlus" size={16} />
              </button>
              {heroBg && (
                <button
                  type="button"
                  className={s.heroIconBtn}
                  aria-label="Remove hero background image"
                  title="Remove hero background image"
                  onClick={clearHeroBg}
                >
                  <Icon name="CircleX" size={16} />
                </button>
              )}
            </span>
          </div>
        </div>
        <input
          ref={heroInputRef}
          type="file"
          accept="image/*"
          hidden
          aria-label="Hero background image"
          onChange={(event) => {
            void pickHeroBg(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </header>
      <div className={s.mainCol}>
        <div className={s.viewBar}>
          <span className={s.viewHint}>
            <Icon name="HardDrive" size={13} />
            <span className={s.desktopHint}>Recent projects and templates are stored on this device</span>
            <span className={s.mobileHint}>Your projects on this device</span>
          </span>
          <div className={s.viewToggle} role="group" aria-label="Library view">
            <button
              type="button"
              className={`${s.viewToggleBtn} ${userHomeView === 'grid' ? s.viewActive : ''}`}
              aria-label="Grid view"
              aria-pressed={userHomeView === 'grid'}
              title="Grid view"
              onClick={() => changeView('grid')}
            >
              <Icon name="LayoutGrid" size={15} />
            </button>
            <button
              type="button"
              className={`${s.viewToggleBtn} ${userHomeView === 'list' ? s.viewActive : ''}`}
              aria-label="List view"
              aria-pressed={userHomeView === 'list'}
              title="List view"
              onClick={() => changeView('list')}
            >
              <Icon name="List" size={15} />
            </button>
          </div>
        </div>

        <section className={s.section} aria-labelledby="recent-projects-title">
          <header className={s.sectionHead}>
            <div className={s.sectionTitle}>
              <h2 id="recent-projects-title">Recent projects</h2>
              {items.length > 0 && <span className={s.count}>{items.length}</span>}
            </div>
            {items.length > 0 && (
              <button type="button" className={s.clear} onClick={clearRecents} disabled={busy}>
                <Icon name="Trash2" size={14} />
                Clear list
              </button>
            )}
          </header>

          {items.length > 0 && (
            <div className={s.tools}>
              <div className="searchbox">
                <Icon name="Search" size={14} />
                <TextInput
                  ariaLabel="Search recent projects"
                  placeholder="Search recent projects"
                  value={query}
                  onChange={setQuery}
                />
              </div>
              <Select
                className={s.sortSelect}
                ariaLabel="Sort recent projects"
                value={sort}
                onChange={(v) => setSort(v as SortOrder)}
                options={[
                  { value: 'updated', label: 'Recently updated' },
                  { value: 'oldest', label: 'Oldest first' },
                  { value: 'name', label: 'Name' },
                ]}
              />
            </div>
          )}

          {error && (
            <p className={s.storageError} role="alert">
              <Icon name="CircleAlert" size={15} />
              {error}
            </p>
          )}

          {loading && !items.length ? (
            <div
              className={list ? s.listRows : s.itemGrid}
              aria-busy="true"
              aria-label="Loading recent projects"
            >
              {[0, 1, 2, 3].map((n) => (
                <SkeletonCard key={n} list={list} />
              ))}
            </div>
          ) : items.length && filtered.length ? (
            <div className={list ? s.listRows : s.itemGrid}>
              {filtered.map((item) => (
                <RecentCard
                  key={item.id}
                  item={item}
                  list={list}
                  busy={busy}
                  onOpen={(id) => void openRecent(id)}
                  onRemove={(id) => {
                    const target = items.find((entry) => entry.id === id);
                    if (target) removeRecent(target);
                  }}
                />
              ))}
            </div>
          ) : items.length ? (
            <div className={s.empty}>
              <span className={s.emptyIcon} aria-hidden="true">
                <Icon name="Search" size={22} />
              </span>
              <div className={s.emptyCopy}>
                <strong>No matching projects</strong>
                <p>No recent projects match “{query.trim()}”.</p>
                <button
                  type="button"
                  className={s.emptyAction}
                  aria-label="Clear recent search"
                  onClick={() => setQuery('')}
                >
                  Clear search
                </button>
              </div>
            </div>
          ) : (
            <div className={s.empty}>
              <span className={s.emptyIcon} aria-hidden="true">
                <Icon name="History" size={24} />
              </span>
              <div className={s.emptyCopy}>
                <strong>No recent projects yet</strong>
                <p>
                  <span className={s.desktopHint}>
                    Projects you create, open or save will appear here on this device.
                  </span>
                  <span className={s.mobileHint}>Projects you open or create will appear here.</span>
                </p>
              </div>
            </div>
          )}

          <footer className={s.foot}>
            <Icon name="HardDrive" size={13} />
            Recent projects are stored on this device for quick access.
          </footer>
        </section>

        <section className={s.section} aria-labelledby="project-templates-title">
          <header className={s.sectionHead}>
            <div className={s.sectionTitle}>
              <h2 id="project-templates-title">Project templates</h2>
              {templates.length > 0 && <span className={s.count}>{templates.length}</span>}
            </div>
            <span className={s.headActions}>
              {templates.length > 0 && (
                <button type="button" className={s.clear} onClick={clearTemplates} disabled={busy}>
                  <Icon name="Trash2" size={14} />
                  Clear templates
                </button>
              )}
              {templates.length > 0 && (
                <button
                  type="button"
                  className={s.saveBtn}
                  onClick={() => void saveCurrentToTemplates()}
                  disabled={busy}
                >
                  <Icon name="BookmarkPlus" size={14} />
                  Save current project to templates
                </button>
              )}
            </span>
          </header>

          {templates.length > 0 && (
            <div className={s.tools}>
              <div className="searchbox">
                <Icon name="Search" size={14} />
                <TextInput
                  ariaLabel="Search templates"
                  placeholder="Search templates"
                  value={templateQuery}
                  onChange={setTemplateQuery}
                />
              </div>
              <Select
                className={s.sortSelect}
                ariaLabel="Sort templates"
                value={templateSort}
                onChange={(v) => setTemplateSort(v as SortOrder)}
                options={[
                  { value: 'updated', label: 'Newest first' },
                  { value: 'oldest', label: 'Oldest first' },
                  { value: 'name', label: 'Name' },
                ]}
              />
            </div>
          )}

          {templatesError && (
            <p className={s.storageError} role="alert">
              <Icon name="CircleAlert" size={15} />
              {templatesError}
            </p>
          )}

          {templatesLoading && !templates.length ? (
            <div
              className={list ? s.listRows : s.itemGrid}
              aria-busy="true"
              aria-label="Loading project templates"
            >
              {[0, 1, 2, 3].map((n) => (
                <SkeletonCard key={n} list={list} />
              ))}
            </div>
          ) : templates.length && filteredTemplates.length ? (
            <div className={list ? s.listRows : s.itemGrid}>
              {filteredTemplates.map((item) => (
                <TemplateCard
                  key={item.id}
                  item={item}
                  list={list}
                  busy={busy}
                  onOpen={(id) => void openTemplate(id)}
                  onExport={(id) => void exportStoredTemplate(id)}
                  onRename={renameTemplate}
                  onRemove={removeTemplate}
                />
              ))}
            </div>
          ) : templates.length ? (
            <div className={s.empty}>
              <span className={s.emptyIcon} aria-hidden="true">
                <Icon name="Search" size={22} />
              </span>
              <div className={s.emptyCopy}>
                <strong>No matching templates</strong>
                <p>No templates match “{templateQuery.trim()}”.</p>
                <button
                  type="button"
                  className={s.emptyAction}
                  aria-label="Clear template search"
                  onClick={() => setTemplateQuery('')}
                >
                  Clear search
                </button>
              </div>
            </div>
          ) : (
            <div className={s.empty}>
              <span className={s.emptyIcon} aria-hidden="true">
                <Icon name="LayoutTemplate" size={24} />
              </span>
              <div className={s.emptyCopy}>
                <strong>No templates yet</strong>
                <p>
                  <span className={s.desktopHint}>
                    Save the current project on this device, then start new work from it any time. Opening a
                    template creates a new copy — the template itself is never changed.
                  </span>
                  <span className={s.mobileHint}>Save a project as a template to reuse it later.</span>
                </p>
                <button
                  type="button"
                  className={s.emptyAction}
                  onClick={() => void saveCurrentToTemplates()}
                  disabled={busy}
                >
                  Save current project to templates
                </button>
              </div>
            </div>
          )}

          <footer className={s.foot}>
            <Icon name="LayoutTemplate" size={13} />
            Templates are stored on this device. Keep up to 24 — older ones are removed first.
          </footer>
        </section>
      </div>
    </div>
  );
}
