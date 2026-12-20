import { openProject } from '@/engine/io';
import { encodeProjectContainer } from '@/engine/archiveContainer';
import { useEffect, useMemo, useState } from 'react';
import { run } from '@/commands/registry';
import { confirmDialog } from '@/components/Fields';
import { Icon } from '@/components/controls';
import { bundle, openStoredRecent, rememberCurrentProject, safeName } from '@/engine/io';
import { chooseDestination, writeProjectDestination, destinationMessage } from '@/engine/saveFile';
import { editor, workingProject } from '@/state/editor';
import {
  clearRecentProjects,
  hydrateRecentProjects,
  removeRecentProject,
  useRecentProjects,
  type RecentProjectMeta,
} from '@/state/recentProjects';
import { say } from '@/app/overlays';
import { openNewProjectWizard } from './NewProjectWizard';
import { useAlpha } from './state';
import s from './HomeScreen.module.css';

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
    await writeProjectDestination(
      target,
      new Blob([encodeProjectContainer(bundle(), 'template')], { type: 'application/zip' })
    );
    rememberCurrentProject();
    say(
      (target.kind === 'download' ? 'Download started: ' : 'Export saved: ') + destinationMessage(target),
      'FileDown'
    );
  } catch (error) {
    say(error instanceof Error ? error.message : 'Could not save template', 'CircleAlert');
  }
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

function detailLine(item: RecentProjectMeta): string {
  const parts = [`${item.width} × ${item.height}`, `${item.fps} fps`];
  if (item.frames > 0) parts.push(`${item.frames} frames`);
  if (item.media > 0) parts.push(`${item.media} media`);
  return parts.join(' · ');
}

function thumbBox(item: RecentProjectMeta): { width: string; height: string } {
  const ratio = item.width > 0 && item.height > 0 ? item.width / item.height : 16 / 9;
  const boxRatio = 16 / 8.6;
  let width = 0.7;
  let height = (width * boxRatio) / ratio;
  if (height > 0.68) {
    height = 0.68;
    width = (height * ratio) / boxRatio;
  }
  return { width: `${Math.max(0.08, width) * 100}%`, height: `${Math.max(0.04, height) * 100}%` };
}

function RecentCard({
  item,
  busy,
  onOpen,
  onRemove,
}: {
  item: RecentProjectMeta;
  busy: boolean;
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const initial = (item.name.trim()[0] || 'A').toUpperCase();
  return (
    <article className={s.recentCard}>
      <button
        type="button"
        className={s.recentOpen}
        aria-label={`Open recent project ${item.name}`}
        disabled={busy}
        onClick={() => onOpen(item.id)}
      >
        <span className={s.thumb} aria-hidden="true">
          <span className={s.thumbCanvas} style={thumbBox(item)}>
            {item.thumbnail ? (
              <img className={s.thumbImage} src={item.thumbnail} alt="" />
            ) : (
              <span className={s.thumbInitial}>{initial}</span>
            )}
          </span>
        </span>
        <span className={s.recentInfo}>
          <strong>{item.name}</strong>
          <small>{detailLine(item)}</small>
          <time dateTime={new Date(item.updatedAt).toISOString()}>
            <Icon name="Clock3" size={12} />
            {updatedLabel(item.updatedAt)}
          </time>
        </span>
      </button>
      <button
        type="button"
        className={s.remove}
        aria-label={`Remove ${item.name} from recent projects`}
        title="Remove from recent projects"
        disabled={busy}
        onClick={() => onRemove(item.id)}
      >
        <Icon name="CircleX" size={15} />
      </button>
    </article>
  );
}

function SkeletonCard() {
  return (
    <div className={`${s.skeletonCard} ${s.recentCard}`} aria-hidden="true">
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
  const [opening, setOpening] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'updated' | 'oldest' | 'name'>('updated');
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = items.filter(
      (item) => !needle || `${item.name} ${detailLine(item)}`.toLowerCase().includes(needle)
    );
    const sorted = [...list];
    if (sort === 'name')
      sorted.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    else if (sort === 'oldest') sorted.sort((a, b) => a.updatedAt - b.updatedAt);
    else sorted.sort((a, b) => b.updatedAt - a.updatedAt);
    return sorted;
  }, [items, query, sort]);

  useEffect(() => {
    void hydrateRecentProjects();
  }, []);

  async function openRecent(id: string) {
    if (opening) return;
    setOpening(id);
    const opened = await openStoredRecent(id);
    if (opened) {
      useAlpha.getState().go('Artist');
      window.dispatchEvent(new Event('resize'));
    } else setOpening(null);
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

  function exploreGuide() {
    useAlpha.getState().go('Artist');
    run('guide');
  }

  function openExample() {
    useAlpha.getState().go('Artist');
    run('demo');
  }

  return (
    <div className={s.home}>
      <div className={s.layout}>
        <section className={s.startColumn} aria-label="Start a project">
          <button
            type="button"
            className={`${s.actionCard} ${s.newAction}`}
            aria-label="New project"
            onClick={() => void openNewProjectWizard()}
          >
            <span className={s.actionIcon} aria-hidden="true">
              <Icon name="FilePlus" size={22} />
            </span>
            <span className={s.actionText}>
              <strong>New project</strong>
              <span>Set up a canvas and start creating</span>
            </span>
            <span className={s.actionArrow} aria-hidden="true">
              <Icon name="ArrowUpRight" size={18} />
            </span>
          </button>
          <button
            type="button"
            className={s.actionCard}
            aria-label="Open project"
            onClick={() =>
              void openProject().then((opened) => {
                if (opened) useAlpha.getState().go('Artist');
              })
            }
          >
            <span className={s.actionIcon} aria-hidden="true">
              <Icon name="FolderOpen" size={21} />
            </span>
            <span className={s.actionText}>
              <strong>Open project</strong>
              <span>Browse for a saved project or template</span>
            </span>
            <span className={s.actionArrow} aria-hidden="true">
              <Icon name="ArrowUpRight" size={18} />
            </span>
          </button>

          <div className={s.utilityLinks} aria-label="Resources">
            <button type="button" className={s.utilityLink} onClick={() => void saveTemplate()}>
              <Icon name="FileDown" size={16} />
              Save current project as template
            </button>
            <button type="button" className={s.utilityLink} onClick={exploreGuide}>
              <Icon name="BookOpen" size={16} />
              Explore the guide
            </button>
            <button type="button" className={s.utilityLink} onClick={openExample}>
              <Icon name="Play" size={16} />
              Open example project
            </button>
          </div>
        </section>

        <section className={s.recentSection} aria-labelledby="recent-projects-title">
          <header className={s.recentHead}>
            <div className={s.recentTitle}>
              <h2 id="recent-projects-title">Recent projects</h2>
              {items.length > 0 && <span className={s.count}>{items.length}</span>}
            </div>
            {items.length > 0 && (
              <button type="button" className={s.clear} onClick={clearRecents} disabled={!!opening}>
                <Icon name="Trash2" size={14} />
                Clear list
              </button>
            )}
          </header>

          {items.length > 0 && (
            <div className={s.recentTools}>
              <div className="searchbox">
                <Icon name="Search" size={14} />
                <input
                  type="search"
                  aria-label="Search recent projects"
                  placeholder="Search recent projects"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <select
                className={s.sortSelect}
                aria-label="Sort recent projects"
                value={sort}
                onChange={(e) => setSort(e.target.value as typeof sort)}
              >
                <option value="updated">Recently updated</option>
                <option value="oldest">Oldest first</option>
                <option value="name">Name</option>
              </select>
            </div>
          )}

          {error && (
            <p className={s.storageError} role="alert">
              <Icon name="CircleAlert" size={15} />
              {error}
            </p>
          )}

          {loading && !items.length ? (
            <div className={s.recentGrid} aria-busy="true" aria-label="Loading recent projects">
              {[0, 1, 2, 3].map((n) => (
                <SkeletonCard key={n} />
              ))}
            </div>
          ) : items.length && filtered.length ? (
            <div className={s.recentGrid}>
              {filtered.map((item) => (
                <RecentCard
                  key={item.id}
                  item={item}
                  busy={!!opening}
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
              <strong>No matching projects</strong>
              <p>No recent projects match “{query.trim()}”.</p>
              <button type="button" className={s.emptyAction} onClick={() => setQuery('')}>
                Clear search
              </button>
            </div>
          ) : (
            <div className={s.empty}>
              <span className={s.emptyIcon} aria-hidden="true">
                <Icon name="History" size={24} />
              </span>
              <strong>No recent projects yet</strong>
              <p>Projects you create, open or save will appear here on this device.</p>
            </div>
          )}

          <footer className={s.recentFoot}>
            <Icon name="HardDrive" size={13} />
            Recent projects are stored on this device for quick access.
          </footer>
        </section>
      </div>
    </div>
  );
}
