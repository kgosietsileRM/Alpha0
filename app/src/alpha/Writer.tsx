import { useEffect, useMemo, useRef, useState } from 'react';
import { enterScene } from '@/commands/forms';
import { Icon } from '@/components/controls';
import { uid } from '@/model/math';
import type { StoryDocument } from '@/model/types';
import { useEditor, workingProject } from '@/state/editor';
import { mutate, ParameterEdit } from '@/state/history';
import { useAlpha } from './state';
import s from './Writer.module.css';

const emptyStory = (): StoryDocument => ({ script: '', notes: '', shots: [] });

function changeStory(edit: (story: StoryDocument) => void) {
  mutate(() => edit((workingProject().story ??= emptyStory())), undefined, false);
}

const SCENE_HEADING = /^(INT|EXT|INT\/EXT|EXT\/INT)\./;

export function Writer() {
  const project = useEditor((state) => state.project);
  const story = project.story ?? emptyStory();
  const [tab, setTab] = useState<'Script' | 'Storyboard' | 'Planning'>('Script');
  const [focusMode, setFocusMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const edit = useRef(new ParameterEdit());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scriptRef = useRef<HTMLTextAreaElement>(null);

  const finish = () => {
    clearTimeout(timer.current);
    edit.current.finish();
    setSaving(false);
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      edit.current.finish();
    },
    []
  );

  const writeEdit = (change: (story: StoryDocument) => void) => {
    setSaving(true);
    edit.current.preview(() => changeStory(change));
    clearTimeout(timer.current);
    timer.current = setTimeout(finish, 800);
  };
  const writeText = (key: 'script' | 'notes', value: string) =>
    writeEdit((st) => {
      st[key] = value;
    });

  const scenes = Object.values(project.scenes);
  const linkedShots = story.shots.filter((shot) => shot.sceneId && project.scenes[shot.sceneId]).length;

  const stats = useMemo(() => {
    const lines = story.script ? story.script.split('\n') : [];
    const words = story.script.trim() ? story.script.trim().split(/\s+/).length : 0;
    const headings = lines.filter((line) => SCENE_HEADING.test(line.trim())).length;
    return { words, lines: lines.length, headings, pages: lines.length ? Math.ceil(lines.length / 55) : 0 };
  }, [story.script]);

  const notesWords = useMemo(
    () => (story.notes.trim() ? story.notes.trim().split(/\s+/).length : 0),
    [story.notes]
  );

  function goScene(sceneId: string) {
    enterScene(sceneId);
    useAlpha.getState().go('Artist');
    window.dispatchEvent(new Event('resize'));
  }

  function addShot() {
    changeStory((st) => st.shots.push({ id: uid(), title: 'Untitled shot', description: '', sceneId: '' }));
  }

  function moveShot(id: string, direction: -1 | 1) {
    changeStory((st) => {
      const index = st.shots.findIndex((shot) => shot.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= st.shots.length) return;
      const [shot] = st.shots.splice(index, 1);
      st.shots.splice(target, 0, shot);
    });
  }

  function jumpToShot(id: string) {
    setTab('Storyboard');
    requestAnimationFrame(() =>
      document.getElementById(`writer-shot-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    );
  }

  function insertAtCursor(snippet: string) {
    const el = scriptRef.current;
    if (!el) {
      writeText('script', story.script + snippet);
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const next = el.value.slice(0, start) + snippet + el.value.slice(end);
    writeText('script', next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  }

  const tabs = [
    { id: 'Script' as const, icon: 'PenLine', count: null },
    { id: 'Storyboard' as const, icon: 'ListVideo', count: story.shots.length },
    { id: 'Planning' as const, icon: 'Rows3', count: null },
  ];

  return (
    <div className={`${s.writer} ${focusMode ? s.focusMode : ''}`}>
      <div className={s.mainCol}>
        <header className={s.head}>
          <div className={s.headText}>
            <span className={s.eyebrow}>Alpha0 / Writer</span>
            <h1>
              Writer <span className={s.projectName}>{project.name}</span>
            </h1>
          </div>
          <div className={s.headActions}>
            <span className={s.saveState} role="status">
              {saving ? 'Editing…' : 'Saved in project'}
            </span>
            <button
              type="button"
              className="button"
              aria-pressed={focusMode}
              title={focusMode ? 'Exit focus mode' : 'Focus mode — hide the story rail'}
              onClick={() => setFocusMode((v) => !v)}
            >
              <Icon name={focusMode ? 'Minimize2' : 'Maximize2'} size={15} />
              Focus
            </button>
            <button
              type="button"
              className="button"
              onClick={() => {
                finish();
                useAlpha.getState().go('Artist');
              }}
            >
              Open in Artist
              <Icon name="ArrowUpRight" size={15} />
            </button>
          </div>
        </header>

        <nav className={s.tabs} aria-label="Writer pages">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className={s.tabBtn}
              aria-label={t.id}
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
            >
              <Icon name={t.icon} size={15} />
              {t.id}
              {t.count !== null && t.count > 0 && (
                <span className={s.count} aria-hidden="true">
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </nav>

        {tab === 'Script' && (
          <>
            <section className={s.paper}>
              <label htmlFor="alpha-script">Screenplay</label>
              <p>Draft dialogue, action and scene headings here. Your writing is saved with the project.</p>
              <div className={s.formatBar} role="group" aria-label="Screenplay formatting">
                <button
                  type="button"
                  className={s.formatBtn}
                  onClick={() => insertAtCursor('\nINT. LOCATION — DAY\n\n')}
                >
                  Scene heading
                </button>
                <button
                  type="button"
                  className={s.formatBtn}
                  onClick={() => insertAtCursor('\n\nCHARACTER\n')}
                >
                  Character
                </button>
                <button
                  type="button"
                  className={s.formatBtn}
                  onClick={() => insertAtCursor('\n>\n> CUT TO:\n')}
                >
                  Transition
                </button>
                <button type="button" className={s.formatBtn} onClick={() => insertAtCursor('\n\n')}>
                  New paragraph
                </button>
              </div>
              <textarea
                ref={scriptRef}
                id="alpha-script"
                placeholder={'INT. LOCATION — DAY\n\nStart writing your story…'}
                value={story.script}
                onChange={(e) => writeText('script', e.target.value)}
                onBlur={finish}
              />
            </section>
            <p className={s.stats} aria-label="Script statistics">
              {stats.words} words · {stats.lines} lines · {stats.headings}{' '}
              {stats.headings === 1 ? 'scene heading' : 'scene headings'} · ≈ {stats.pages}{' '}
              {stats.pages === 1 ? 'page' : 'pages'}
            </p>
          </>
        )}

        {tab === 'Planning' && (
          <>
            <section className={s.paper}>
              <label htmlFor="alpha-notes">Production notes</label>
              <p>Keep research, characters, tasks and ideas together.</p>
              <textarea
                id="alpha-notes"
                placeholder="Start planning…"
                value={story.notes}
                onChange={(e) => writeText('notes', e.target.value)}
                onBlur={finish}
              />
            </section>
            <p className={s.stats}>{notesWords} words of notes</p>
          </>
        )}

        {tab === 'Storyboard' && (
          <>
            <div className={s.shotsHead}>
              <h2>Shots</h2>
              <button type="button" className="button primary" onClick={addShot}>
                + Add shot
              </button>
            </div>
            {story.shots.length ? (
              <div className={s.shots}>
                {story.shots.map((shot, i) => {
                  const scene = shot.sceneId ? project.scenes[shot.sceneId] : undefined;
                  return (
                    <article className={s.shot} id={`writer-shot-${shot.id}`} key={shot.id}>
                      <div className={s.shotThumb} aria-hidden="true">
                        {scene ? (
                          <>
                            <span
                              className={s.shotSheet}
                              style={{ aspectRatio: `${Math.max(1, scene.w)} / ${Math.max(1, scene.h)}` }}
                            >
                              {scene.w}×{scene.h}
                            </span>
                            <span className={s.shotThumbLabel}>
                              {scene.name} · {scene.fps} fps
                            </span>
                          </>
                        ) : (
                          <span className={s.shotThumbEmpty}>
                            <Icon name="Clapperboard" size={20} />
                            No linked scene
                          </span>
                        )}
                      </div>
                      <div className={s.shotTopRow}>
                        <small>SHOT {String(i + 1).padStart(2, '0')}</small>
                        <span className={s.shotRowActions}>
                          <button
                            type="button"
                            className={s.iconBtn}
                            aria-label={`Move shot ${i + 1} up`}
                            title="Move up"
                            disabled={i === 0}
                            onClick={() => moveShot(shot.id, -1)}
                          >
                            <Icon name="ChevronUp" size={15} />
                          </button>
                          <button
                            type="button"
                            className={s.iconBtn}
                            aria-label={`Move shot ${i + 1} down`}
                            title="Move down"
                            disabled={i === story.shots.length - 1}
                            onClick={() => moveShot(shot.id, 1)}
                          >
                            <Icon name="ChevronDown" size={15} />
                          </button>
                          <button
                            type="button"
                            className={`${s.iconBtn} ${s.dangerBtn}`}
                            aria-label={`Remove shot ${i + 1}`}
                            title="Remove shot"
                            onClick={() =>
                              changeStory((st) => {
                                st.shots = st.shots.filter((x) => x.id !== shot.id);
                              })
                            }
                          >
                            <Icon name="Trash2" size={15} />
                          </button>
                        </span>
                      </div>
                      <label>
                        Title
                        <input
                          value={shot.title}
                          onChange={(e) => {
                            const value = e.target.value;
                            writeEdit((st) => {
                              const item = st.shots.find((x) => x.id === shot.id);
                              if (item) item.title = value;
                            });
                          }}
                          onBlur={finish}
                        />
                      </label>
                      <label>
                        Action / framing
                        <textarea
                          rows={2}
                          value={shot.description}
                          onChange={(e) => {
                            const value = e.target.value;
                            writeEdit((st) => {
                              const item = st.shots.find((x) => x.id === shot.id);
                              if (item) item.description = value;
                            });
                          }}
                          onBlur={finish}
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
                          {scenes.map((scene) => (
                            <option key={scene.id} value={scene.id}>
                              {scene.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {scene && (
                        <button type="button" className="button" onClick={() => goScene(scene.id)}>
                          Open linked scene in Artist →
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className={s.empty}>
                <span className={s.emptyIcon} aria-hidden="true">
                  <Icon name="Clapperboard" size={24} />
                </span>
                <strong>No shots yet</strong>
                <p>Plan the shots for your scenes, describe the framing, and link each shot to a scene.</p>
                <button type="button" className={s.emptyAction} onClick={addShot}>
                  Add first shot
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {!focusMode && (
        <aside className={s.rail} aria-label="Story outline">
          <section className={s.panel}>
            <h2>Story</h2>
            <dl className={s.facts}>
              <div>
                <dt>Project</dt>
                <dd>{project.name}</dd>
              </div>
              <div>
                <dt>Words</dt>
                <dd>{stats.words}</dd>
              </div>
              <div>
                <dt>Shots</dt>
                <dd>
                  {linkedShots} of {story.shots.length} linked
                </dd>
              </div>
              <div>
                <dt>Scenes</dt>
                <dd>{scenes.length}</dd>
              </div>
            </dl>
          </section>

          <section className={s.panel}>
            <h2>Shots</h2>
            {story.shots.length ? (
              <ol className={s.outline}>
                {story.shots.map((shot, i) => (
                  <li key={shot.id}>
                    <button type="button" className={s.outlineBtn} onClick={() => jumpToShot(shot.id)}>
                      <span className={s.outlineNo}>{String(i + 1).padStart(2, '0')}</span>
                      <span className={s.outlineTitle}>{shot.title || 'Untitled shot'}</span>
                      <span className={s.outlineScene}>
                        {shot.sceneId && project.scenes[shot.sceneId]
                          ? project.scenes[shot.sceneId].name
                          : 'Not linked'}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className={s.panelEmpty}>No shots yet. Add one from the Storyboard tab.</p>
            )}
          </section>

          <section className={s.panel}>
            <h2>Scenes</h2>
            {scenes.length ? (
              <ul className={s.sceneList}>
                {scenes.map((scene) => (
                  <li key={scene.id}>
                    <button type="button" className={s.sceneBtn} onClick={() => goScene(scene.id)}>
                      <span className={s.sceneName}>{scene.name}</span>
                      <span className={s.sceneMeta}>
                        {scene.w}×{scene.h} · {scene.fps} fps
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={s.panelEmpty}>This project has no scenes yet.</p>
            )}
          </section>
        </aside>
      )}
    </div>
  );
}
