import { useEffect, useRef, useState } from 'react';
import { enterScene } from '@/commands/forms';
import { exportFile } from '@/engine/exportFile';
import { exportDialog } from '@/engine/export';
import { saveProject } from '@/engine/io';
import { uid } from '@/model/math';
import type { StoryDocument } from '@/model/types';
import { useEditor, workingProject } from '@/state/editor';
import { mutate } from '@/state/history';
import { registerDraft } from '@/state/drafts';
import { useAlpha, type AlphaMode } from './state';
import { localItems, localWrite, type LocalItem } from './library';
import {
  assertCreativeIdentity,
  builtinCreative,
  parseCreative,
  useCreativePlugins,
} from './creativePlugins';
import { openPlugin } from './PluginPanel';
import { DeveloperGraph } from './DeveloperGraph';
import { CreativeDeveloper } from './CreativeDeveloper';
import devStyles from './DeveloperGraph.module.css';
import { parsePlugin, actionLabels, requiredActions } from './plugins';
import { confirmDialog } from '@/components/Fields';
import { say } from '@/app/overlays';
import { HomeScreen } from './HomeScreen';
import s from './Workspace.module.css';

const emptyStory = (): StoryDocument => ({ script: '', notes: '', shots: [] });
function changeStory(edit: (story: StoryDocument) => void) {
  mutate(() => edit((workingProject().story ??= emptyStory())), undefined, false);
}
/** Keep typing local to the field. A single idle/blur commit avoids cloning and
 * re-rendering the entire project for every character. */
function WriterField({
  value,
  projectId,
  commit,
  multiline = false,
  ...attrs
}: {
  value: string;
  projectId: string;
  commit: (value: string) => void;
  multiline?: boolean;
} & Omit<
  React.InputHTMLAttributes<HTMLInputElement> & React.TextareaHTMLAttributes<HTMLTextAreaElement>,
  'value' | 'onChange'
>) {
  const [draft, setDraft] = useState(value);
  const latest = useRef({ value, projectId, commit });
  latest.current = { value, projectId, commit };
  const pending = useRef<string | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = () => {
    clearTimeout(timer.current);
    const text = pending.current;
    pending.current = undefined;
    if (
      text !== undefined &&
      latest.current.projectId === workingProject().uid &&
      text !== latest.current.value
    )
      latest.current.commit(text);
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    if (pending.current === undefined) setDraft(value);
  }, [value]);
  useEffect(() => {
    const unregister = registerDraft(() => flushRef.current());
    const keys = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (['s', 'z', 'y'].includes(key)) flushRef.current();
      if (key === 's' && !event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        void saveProject(event.shiftKey);
      }
    };
    const before = () => flushRef.current();
    window.addEventListener('keydown', keys, true);
    window.addEventListener('beforeunload', before, true);
    return () => {
      unregister();
      window.removeEventListener('keydown', keys, true);
      window.removeEventListener('beforeunload', before, true);
      flushRef.current();
    };
  }, []);
  const onChange = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const text = event.target.value;
    setDraft(text);
    pending.current = text;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flushRef.current(), 450);
  };
  return multiline ? (
    <textarea {...attrs} value={draft} onChange={onChange} onBlur={flush} />
  ) : (
    <input {...attrs} value={draft} onChange={onChange} onBlur={flush} />
  );
}
function Writer() {
  const project = useEditor((state) => state.project);
  const story = project.story ?? emptyStory();
  const [tab, setTab] = useState<'Script' | 'Storyboard' | 'Planning'>('Script');
  const writeText = (key: 'script' | 'notes', value: string) =>
    changeStory((story) => {
      story[key] = value;
    });
  return (
    <div className={s.workspace}>
      <div className={s.heading}>
        <div>
          <p className={s.eyebrow}>ALPHA0 / WRITER</p>
          <h1>Make the story visible.</h1>
          <p>Write, plan and connect shots to scenes in {project.name}.</p>
        </div>
        <button className="button" onClick={() => useAlpha.getState().go('Artist')}>
          Go to Artist →
        </button>
      </div>
      <nav className={s.tabs} aria-label="Writer pages">
        {(['Script', 'Storyboard', 'Planning'] as const).map((t) => (
          <button className="button" key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </nav>
      {tab === 'Script' && (
        <section className={s.paper}>
          <label htmlFor="alpha-script">Screenplay</label>
          <p>Draft dialogue, action and scene headings here. Your writing is saved with the project.</p>
          <WriterField
            key={project.uid + '-script'}
            projectId={project.uid}
            multiline
            id="alpha-script"
            placeholder={'INT. LOCATION — DAY\n\nStart writing your story…'}
            value={story.script}
            commit={(value) => writeText('script', value)}
          />
        </section>
      )}
      {tab === 'Planning' && (
        <section className={s.paper}>
          <label htmlFor="alpha-notes">Production notes</label>
          <p>Keep research, characters, tasks and ideas together.</p>
          <WriterField
            key={project.uid + '-notes'}
            projectId={project.uid}
            multiline
            id="alpha-notes"
            placeholder="Start planning…"
            value={story.notes}
            commit={(value) => writeText('notes', value)}
          />
        </section>
      )}
      {tab === 'Storyboard' && (
        <section>
          <div className={s.row}>
            <h2>Shots</h2>
            <button
              className="button primary"
              onClick={() =>
                changeStory((st) =>
                  st.shots.push({ id: uid(), title: 'Untitled shot', description: '', sceneId: '' })
                )
              }
            >
              + Add shot
            </button>
          </div>
          <div className={s.shots}>
            {story.shots.map((shot, i) => (
              <article className={s.shot} key={shot.id}>
                <div className={s.row}>
                  <small>SHOT {String(i + 1).padStart(2, '0')}</small>
                  <button
                    className="button"
                    aria-label={`Remove shot ${i + 1}`}
                    onClick={() =>
                      changeStory((st) => {
                        st.shots = st.shots.filter((x) => x.id !== shot.id);
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
                <label>
                  Title
                  <WriterField
                    key={project.uid + '-' + shot.id + '-title'}
                    projectId={project.uid}
                    value={shot.title}
                    commit={(value) =>
                      changeStory((st) => {
                        const item = st.shots.find((x) => x.id === shot.id);
                        if (item) item.title = value;
                      })
                    }
                  />
                </label>
                <label>
                  Action / framing
                  <WriterField
                    key={project.uid + '-' + shot.id + '-description'}
                    projectId={project.uid}
                    multiline
                    value={shot.description}
                    commit={(value) =>
                      changeStory((st) => {
                        const item = st.shots.find((x) => x.id === shot.id);
                        if (item) item.description = value;
                      })
                    }
                  />
                </label>
                <label>
                  Linked scene
                  <select
                    value={shot.sceneId}
                    onChange={(e) =>
                      changeStory((st) => {
                        const item = st.shots.find((x) => x.id === shot.id);
                        if (item) item.sceneId = e.target.value;
                      })
                    }
                  >
                    <option value="">None</option>
                    {Object.values(project.scenes).map((scene) => (
                      <option key={scene.id} value={scene.id}>
                        {scene.name}
                      </option>
                    ))}
                  </select>
                </label>
                {shot.sceneId && project.scenes[shot.sceneId] && (
                  <button
                    className="button"
                    onClick={() => {
                      enterScene(shot.sceneId);
                      useAlpha.getState().go('Artist');
                      window.dispatchEvent(new Event('resize'));
                    }}
                  >
                    Open linked scene in Artist →
                  </button>
                )}
              </article>
            ))}
          </div>
          {!story.shots.length && <p className={s.muted}>Add your first shot to start planning.</p>}
        </section>
      )}
    </div>
  );
}
function Marketplace() {
  const [items, setItems] = useState<LocalItem[]>([]),
    [error, setError] = useState('');
  const refresh = () => {
    void localItems()
      .then(setItems)
      .catch(() => setError('Local storage is unavailable in this browser.'));
  };
  useEffect(refresh, []);
  async function review(item: LocalItem) {
    try {
      if (item.file.size > 100000) throw Error('Plugin exceeds 100 KB');
      const raw = await item.file.text();
      const data: unknown = JSON.parse(raw);
      if (data && typeof data === 'object' && 'alpha0Creative' in data) {
        const plugin = parseCreative(raw);
        await assertCreativeIdentity(plugin, item.id);
        confirmDialog(
          'Install ' + plugin.name,
          `${plugin.description} · ${plugin.kind} graph · Author: ${plugin.author || 'Not specified'} · Version: ${plugin.version}. Panel actions: ${
            plugin.panel
              ? requiredActions(plugin.panel)
                  .map((action) => actionLabels[action])
                  .join(', ') || 'None'
              : 'None'
          }. Runs validated built-in nodes only; no external code.`,
          'Install',
          () => {
            void assertCreativeIdentity(plugin, item.id)
              .then(() => localWrite({ ...item, installed: true }))
              .then(async () => {
                await useCreativePlugins.getState().refresh();
                refresh();
              })
              .catch((error: unknown) =>
                setError(error instanceof Error ? error.message : 'Could not install the plugin.')
              );
          }
        );
        return;
      }
      const plugin = parsePlugin(raw);
      const actions = requiredActions(plugin).map((action) => actionLabels[action]);
      confirmDialog(
        'Install ' + plugin.name,
        `${plugin.description || 'Declarative panel'} · Author: ${plugin.author || 'Not specified'} · Version: ${plugin.version || 'Not specified'}. Built-in actions: ${actions.join(', ') || 'None'}. No external code is executed.`,
        'Install',
        () => {
          void localWrite({ ...item, installed: true })
            .then(refresh)
            .catch(() => setError('Could not install the plugin.'));
        }
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid plugin package');
    }
  }
  async function launch(item: LocalItem) {
    try {
      if (item.file.size > 100000) throw Error('Plugin exceeds 100 KB');
      const raw = await item.file.text();
      const data: unknown = JSON.parse(raw);
      if (data && typeof data === 'object' && 'alpha0Creative' in data) {
        parseCreative(raw);
        useAlpha.getState().go('Artist');
        say('In Artist, open a Node Graph and choose Presets → Installed plugins.', 'Info');
      } else openPlugin(parsePlugin(raw));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid plugin package');
    }
  }
  return (
    <div className={s.workspace}>
      <div className={s.heading}>
        <div>
          <p className={s.eyebrow}>ALPHA0 / MARKETPLACE</p>
          <h1>Your content library.</h1>
          <p>
            Store and retrieve local files. Public discovery, accounts and publishing are not connected yet.
          </p>
        </div>
        <div className={s.row}>
          <button
            className="button"
            onClick={() => {
              void (async () => {
                try {
                  for (const kind of ['sound', 'photo', 'vector'] as const) {
                    const p = builtinCreative(kind);
                    const name = p.id + (p.version === '0.1.0' ? '' : '-' + p.version) + '.a0x';
                    const existing = await localItems();
                    if (!existing.some((i) => i.name === name)) {
                      const file = new File([JSON.stringify(p)], name, { type: 'application/json' });
                      await localWrite({ id: uid(), name, type: file.type, file });
                    }
                  }
                  refresh();
                } catch {
                  setError('Could not add creative packages to local storage.');
                }
              })();
            }}
          >
            Add creative starter packages
          </button>
          <label className={`button ${s.upload}`}>
            + Add local files
            <input
              hidden
              multiple
              type="file"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                void (async () => {
                  try {
                    for (const file of files)
                      await localWrite({ id: uid(), name: file.name, type: file.type || 'File', file });
                    refresh();
                  } catch {
                    setError('Could not store the file. Check browser storage and available space.');
                  }
                })();
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>
      <div className={s.notice}>
        Local library only · Files are stored in this browser. Adding a file does not execute or install a
        plugin. Review and install a valid .a0x explicitly. Back up important files.
      </div>
      {error && <p role="alert">{error}</p>}
      <h2>
        Local content <small>({items.length})</small>
      </h2>
      <div className={s.shots}>
        {items.map((item) => (
          <article className={s.shot} key={item.id}>
            <strong>{item.name}</strong>
            <p>
              {item.type} · {(item.file.size / 1024).toFixed(1)} KB
            </p>
            <div className={s.row}>
              {item.name.toLowerCase().endsWith('.a0x') &&
                (item.installed ? (
                  <>
                    <button className="button" onClick={() => void launch(item)}>
                      Open panel
                    </button>
                    <button
                      className="button"
                      onClick={() => {
                        void localWrite({ ...item, installed: false })
                          .then(async () => {
                            await useCreativePlugins.getState().refresh();
                            refresh();
                          })
                          .catch(() => setError('Could not uninstall the plugin.'));
                      }}
                    >
                      Uninstall
                    </button>
                  </>
                ) : (
                  <button className="button" onClick={() => void review(item)}>
                    Review & install
                  </button>
                ))}
              <button className="button" onClick={() => exportFile(item.file, item.name)}>
                Download
              </button>
              <button
                className="button"
                onClick={() => {
                  void localWrite(item.id)
                    .then(async () => {
                      await useCreativePlugins.getState().refresh();
                      refresh();
                    })
                    .catch(() => setError('Could not remove file.'));
                }}
              >
                Remove
              </button>
            </div>
          </article>
        ))}
      </div>
      {!items.length && <p className={s.muted}>No local content yet. Add files to keep them here.</p>}
    </div>
  );
}
function Developer() {
  const [graphType, setGraphType] = useState<'panel' | 'creative'>('panel');
  return (
    <div className={devStyles.root}>
      <nav className={devStyles.modebar} aria-label="Developer graph type">
        <button
          className={devStyles.tool}
          aria-pressed={graphType === 'panel'}
          onClick={() => setGraphType('panel')}
        >
          Panel graph
        </button>
        <button
          className={devStyles.tool}
          aria-pressed={graphType === 'creative'}
          onClick={() => setGraphType('creative')}
        >
          Creative graph
        </button>
      </nav>
      {graphType === 'panel' ? <DeveloperGraph /> : <CreativeDeveloper />}
    </div>
  );
}

export function AlphaWorkspace({ page }: { page: 'Home' | Exclude<AlphaMode, 'Artist'> }) {
  return (
    <main className={`${s.shell} ${page === 'Developer' ? s.developerShell : ''}`}>
      {page === 'Home' ? (
        <HomeScreen />
      ) : page === 'Writer' ? (
        <Writer />
      ) : page === 'Marketplace' ? (
        <Marketplace />
      ) : (
        <Developer />
      )}
      {page !== 'Developer' && page !== 'Home' && (
        <button className={`button ${s.export}`} onClick={exportDialog}>
          Export project media ↗
        </button>
      )}
    </main>
  );
}
