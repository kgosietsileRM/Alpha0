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
  // The active page lives in the alpha store so the app header can render
  // the Script / Storyboard / Planning tabs in Writer mode.
  const tab = useAlpha((state) => state.writerTab);
  const setTab = useAlpha((state) => state.setWriterTab);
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

  const formatTools = [
    { icon: 'Clapperboard', label: 'Scene heading', snippet: '\nINT. LOCATION — DAY\n\n' },
    { icon: 'CircleUserRound', label: 'Character', snippet: '\n\nCHARACTER\n' },
    { icon: 'CornerDownRight', label: 'Transition', snippet: '\n>\n> CUT TO:\n' },
    { icon: 'AlignLeft', label: 'New paragraph', snippet: '\n\n' },
  ];

  return (
    <div className={`${s.writer} ${focusMode ? s.focusMode : ''}`}>
      <nav className={s.toolRail} aria-label="Writer tools">
        {tab === 'Script' && (
          <>
            {formatTools.map((tool) => (
              <button
                key={tool.label}
                type="button"
                className={s.railBtn}
                aria-label={tool.label}
                title={tool.label}
                onClick={() => insertAtCursor(tool.snippet)}
              >
                <Icon name={tool.icon} size={17} />
              </button>
            ))}
            <span className={s.railSep} aria-hidden="true" />
          </>
        )}
        {tab === 'Storyboard' && (
          <>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Add shot"
              title="Add shot"
              onClick={addShot}
            >
              <Icon name="Plus" size={17} />
            </button>
            <span className={s.railSep} aria-hidden="true" />
          </>
        )}
        <div className={s.bins}>
          <button
            type="button"
            className={s.railBtn}
            aria-label={focusMode ? 'Exit focus mode' : 'Focus mode'}
            aria-pressed={focusMode}
            title={focusMode ? 'Exit focus mode' : 'Focus mode — hide the story dock'}
            onClick={() => setFocusMode((v) => !v)}
          >
            <Icon name={focusMode ? 'Minimize2' : 'Maximize2'} size={17} />
          </button>
          <button
            type="button"
            className={s.railBtn}
            aria-label="Open in Artist"
            title="Open in Artist"
            onClick={() => {
              finish();
              useAlpha.getState().go('Artist');
            }}
          >
            <Icon name="ArrowUpRight" size={17} />
          </button>
        </div>
      </nav>

      <section className={s.dock} aria-label="Writer editor">
        <header className={s.dockHead}>
          {tab === 'Script' && (
            <label className={s.dockName} htmlFor="alpha-script">
              <Icon name="PenLine" size={16} />
              Screenplay
            </label>
          )}
          {tab === 'Storyboard' && (
            <span className={s.dockName}>
              <Icon name="ListVideo" size={16} />
              Shots
            </span>
          )}
          {tab === 'Planning' && (
            <label className={s.dockName} htmlFor="alpha-notes">
              <Icon name="Rows3" size={16} />
              Production notes
            </label>
          )}
          <div className={s.dockHeadActions}>
            <span className={s.saveState} role="status">
              {saving ? 'Editing…' : 'Saved in project'}
            </span>
            {tab === 'Storyboard' && (
              <button type="button" className="button primary" onClick={addShot}>
                + Add shot
              </button>
            )}
          </div>
        </header>

        {tab === 'Script' && (
          <>
            <textarea
              ref={scriptRef}
              className={s.editor}
              id="alpha-script"
              placeholder={'INT. LOCATION — DAY\n\nStart writing your story…'}
              value={story.script}
              onChange={(e) => writeText('script', e.target.value)}
              onBlur={finish}
            />
            <p className={s.statusBar} aria-label="Script statistics">
              {stats.words} words · {stats.lines} lines · {stats.headings}{' '}
              {stats.headings === 1 ? 'scene heading' : 'scene headings'} · ≈ {stats.pages}{' '}
              {stats.pages === 1 ? 'page' : 'pages'}
            </p>
          </>
        )}

        {tab === 'Planning' && (
          <>
            <textarea
              className={s.editor}
              id="alpha-notes"
              placeholder="Start planning…"
              value={story.notes}
              onChange={(e) => writeText('notes', e.target.value)}
              onBlur={finish}
            />
            <p className={s.statusBar}>{notesWords} words of notes</p>
          </>
        )}

        {tab === 'Storyboard' && (
          <div className={s.shotsBody}>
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
          </div>
        )}
      </section>

      {!focusMode && (
        <aside className={s.dock} aria-label="Story outline">
          <header className={s.dockHead}>
            <span className={s.dockName}>
              <Icon name="BookOpen" size={16} />
              Story
            </span>
          </header>
          <div className={s.sideBody}>
            <section className={s.insSection}>
              <h2 className={s.foldHead}>Facts</h2>
              <dl className={s.foldBody}>
                <div className={s.param}>
                  <dt className={s.pname}>Project</dt>
                  <dd className={s.pvalue}>{project.name}</dd>
                </div>
                <div className={s.param}>
                  <dt className={s.pname}>Words</dt>
                  <dd className={s.pvalue}>{stats.words}</dd>
                </div>
                <div className={s.param}>
                  <dt className={s.pname}>Shots</dt>
                  <dd className={s.pvalue}>
                    {linkedShots} of {story.shots.length} linked
                  </dd>
                </div>
                <div className={s.param}>
                  <dt className={s.pname}>Scenes</dt>
                  <dd className={s.pvalue}>{scenes.length}</dd>
                </div>
              </dl>
            </section>

            <section className={s.insSection}>
              <h2 className={s.foldHead}>Shots</h2>
              <div className={s.foldBody}>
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
              </div>
            </section>

            <section className={s.insSection}>
              <h2 className={s.foldHead}>Scenes</h2>
              <div className={s.foldBody}>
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
              </div>
            </section>
          </div>
        </aside>
      )}
    </div>
  );
}
