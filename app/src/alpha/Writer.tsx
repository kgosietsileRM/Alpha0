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

const sceneSeconds = (scene: { n: number; fps: number } | undefined) =>
  scene && scene.fps > 0 ? scene.n / scene.fps : 0;

function formatDuration(seconds: number) {
  if (!seconds || seconds < 1) return '0s';
  const rounded = Math.round(seconds);
  if (rounded < 60) return `${rounded}s`;
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')}`;
}

const TASK_LINE = /^\s*- \[([ xX])\] (.*)$/;

export function Writer() {
  const project = useEditor((state) => state.project);
  const story = project.story ?? emptyStory();
  // The active page lives in the alpha store so the app header can render
  // the Script / Storyboard / Planning tabs in Writer mode.
  const tab = useAlpha((state) => state.writerTab);
  const setTab = useAlpha((state) => state.setWriterTab);
  const [focusMode, setFocusMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cursorLine, setCursorLine] = useState(0);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [matchIndex, setMatchIndex] = useState(0);
  const [showTasks, setShowTasks] = useState(true);
  const findRef = useRef<HTMLInputElement>(null);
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

  const scriptScenes = useMemo(
    () =>
      story.script
        .split('\n')
        .map((text, line) => ({ line, text: text.trim() }))
        .filter((scene) => SCENE_HEADING.test(scene.text)),
    [story.script]
  );
  const activeScene = [...scriptScenes].reverse().find((scene) => scene.line <= cursorLine);

  const findMatches = useMemo(() => {
    if (!findQuery) return [];
    const haystack = story.script.toLowerCase();
    const needle = findQuery.toLowerCase();
    const found: number[] = [];
    for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + needle.length))
      found.push(at);
    return found;
  }, [story.script, findQuery]);

  const tasks = useMemo(
    () =>
      story.notes
        .split('\n')
        .map((text, line) => {
          const match = TASK_LINE.exec(text);
          return match ? { line, done: match[1].toLowerCase() === 'x', text: match[2] } : null;
        })
        .filter((task): task is { line: number; done: boolean; text: string } => !!task),
    [story.notes]
  );
  const tasksDone = tasks.filter((task) => task.done).length;

  const totalRuntime = scenes.reduce((sum, scene) => sum + sceneSeconds(scene), 0);
  const linkedRuntime = story.shots.reduce(
    (sum, shot) => sum + sceneSeconds(shot.sceneId ? project.scenes[shot.sceneId] : undefined),
    0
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

  function lineHeightOf(el: HTMLTextAreaElement) {
    const size = parseFloat(getComputedStyle(el).lineHeight);
    return Number.isFinite(size) && size > 0 ? size : parseFloat(getComputedStyle(el).fontSize) * 1.6;
  }

  function jumpToScriptScene(line: number) {
    const goto = () => {
      const el = scriptRef.current;
      if (!el) return;
      const lines = story.script.split('\n');
      const start = lines.slice(0, line).reduce((sum, text) => sum + text.length + 1, 0);
      el.focus();
      el.setSelectionRange(start, start + (lines[line]?.trim().length ?? 0));
      el.scrollTop = Math.max(0, (line - 2) * lineHeightOf(el));
      setCursorLine(line);
    };
    if (tab === 'Script') requestAnimationFrame(goto);
    else {
      setTab('Script');
      setTimeout(goto, 80);
    }
  }

  function jumpToMatch(index: number) {
    const list = findMatches;
    if (!list.length) return;
    const at = ((index % list.length) + list.length) % list.length;
    setMatchIndex(at);
    const el = scriptRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(list[at], list[at] + findQuery.length);
    const line = story.script.slice(0, list[at]).split('\n').length - 1;
    el.scrollTop = Math.max(0, (line - 2) * lineHeightOf(el));
  }

  function changeFindQuery(value: string) {
    setFindQuery(value);
    setMatchIndex(0);
    if (!value) return;
    const at = story.script.toLowerCase().indexOf(value.toLowerCase());
    if (at < 0) return;
    requestAnimationFrame(() => {
      const el = scriptRef.current;
      if (!el) return;
      el.setSelectionRange(at, at + value.length);
      const line = story.script.slice(0, at).split('\n').length - 1;
      el.scrollTop = Math.max(0, (line - 2) * lineHeightOf(el));
    });
  }

  function duplicateShot(id: string) {
    changeStory((st) => {
      const index = st.shots.findIndex((shot) => shot.id === id);
      if (index < 0) return;
      const shot = st.shots[index];
      st.shots.splice(index + 1, 0, { ...shot, id: uid(), title: `${shot.title} copy` });
    });
  }

  function addSceneShot(sceneId: string, sceneName: string) {
    const id = uid();
    changeStory((st) => st.shots.push({ id, title: sceneName, description: '', sceneId }));
    jumpToShot(id);
  }

  function toggleTask(line: number, done: boolean) {
    writeText(
      'notes',
      story.notes
        .split('\n')
        .map((text, i) => (i === line ? text.replace(/\[([ xX])\]/, done ? '[ ]' : '[x]') : text))
        .join('\n')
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
            <button
              type="button"
              className={s.railBtn}
              aria-label="Find in script"
              aria-pressed={findOpen}
              title="Find in script"
              onClick={() => setFindOpen((v) => !v)}
            >
              <Icon name="Search" size={17} />
            </button>
            <span className={s.railSep} aria-hidden="true" />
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
        {tab === 'Planning' && (
          <>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Toggle task list"
              aria-pressed={showTasks}
              disabled={!tasks.length}
              title="Toggle task list"
              onClick={() => setShowTasks((v) => !v)}
            >
              <Icon name="ListPlus" size={17} />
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
            {findOpen && (
              <div className={s.findBar} role="search" aria-label="Find in script">
                <input
                  ref={findRef}
                  aria-label="Find in script"
                  placeholder="Find in script"
                  value={findQuery}
                  autoFocus
                  onChange={(e) => changeFindQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      jumpToMatch(matchIndex + (e.shiftKey ? -1 : 1));
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setFindOpen(false);
                      scriptRef.current?.focus();
                    }
                  }}
                />
                <span className={s.findCount} role="status">
                  {findQuery
                    ? findMatches.length
                      ? `${Math.min(matchIndex, findMatches.length - 1) + 1} / ${findMatches.length}`
                      : 'No matches'
                    : ''}
                </span>
                <button
                  type="button"
                  className={s.iconBtn}
                  aria-label="Previous match"
                  title="Previous match"
                  disabled={!findMatches.length}
                  onClick={() => jumpToMatch(matchIndex - 1)}
                >
                  <Icon name="ChevronUp" size={15} />
                </button>
                <button
                  type="button"
                  className={s.iconBtn}
                  aria-label="Next match"
                  title="Next match"
                  disabled={!findMatches.length}
                  onClick={() => jumpToMatch(matchIndex + 1)}
                >
                  <Icon name="ChevronDown" size={15} />
                </button>
                <button
                  type="button"
                  className={s.iconBtn}
                  aria-label="Close find"
                  title="Close find"
                  onClick={() => {
                    setFindOpen(false);
                    scriptRef.current?.focus();
                  }}
                >
                  <Icon name="X" size={15} />
                </button>
              </div>
            )}
            <textarea
              ref={scriptRef}
              className={s.editor}
              id="alpha-script"
              placeholder={'INT. LOCATION — DAY\n\nStart writing your story…'}
              value={story.script}
              onChange={(e) => writeText('script', e.target.value)}
              onSelect={(e) =>
                setCursorLine(
                  e.currentTarget.value.slice(0, e.currentTarget.selectionStart ?? 0).split('\n').length - 1
                )
              }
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
            {showTasks && tasks.length > 0 && (
              <div className={s.tasks} aria-label="Planning tasks">
                {tasks.map((task) => (
                  <button
                    key={task.line}
                    type="button"
                    className={s.taskBtn}
                    aria-pressed={task.done}
                    aria-label={`${task.done ? 'Mark incomplete' : 'Mark complete'}: ${task.text}`}
                    onClick={() => toggleTask(task.line, task.done)}
                  >
                    <span className={s.taskBox} aria-hidden="true">
                      {task.done && <Icon name="Check" size={12} />}
                    </span>
                    <span className={s.taskText}>{task.text}</span>
                  </button>
                ))}
              </div>
            )}
            <textarea
              className={s.editor}
              id="alpha-notes"
              placeholder="Start planning…"
              value={story.notes}
              onChange={(e) => writeText('notes', e.target.value)}
              onBlur={finish}
            />
            <p className={s.statusBar}>
              {tasks.length
                ? `${tasksDone} of ${tasks.length} tasks done · ${notesWords} words of notes`
                : `${notesWords} words of notes`}
            </p>
          </>
        )}

        {tab === 'Storyboard' && (
          <>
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
                                {scene.name} · {scene.fps} fps · {formatDuration(sceneSeconds(scene))}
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
                              className={s.iconBtn}
                              aria-label={`Duplicate shot ${i + 1}`}
                              title="Duplicate shot"
                              onClick={() => duplicateShot(shot.id)}
                            >
                              <Icon name="Copy" size={15} />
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
            <p className={s.statusBar}>
              {story.shots.length} shots · {linkedShots} linked · {formatDuration(linkedRuntime)} of linked
              scenes
            </p>
          </>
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
                <div className={s.param}>
                  <dt className={s.pname}>Runtime</dt>
                  <dd className={s.pvalue}>{formatDuration(totalRuntime)}</dd>
                </div>
              </dl>
            </section>

            {scriptScenes.length > 0 && (
              <section className={s.insSection}>
                <h2 className={s.foldHead}>Script scenes</h2>
                <div className={s.foldBody}>
                  <ol className={s.outline}>
                    {scriptScenes.map((scene) => (
                      <li key={scene.line}>
                        <button
                          type="button"
                          className={s.outlineBtn}
                          aria-current={activeScene?.line === scene.line ? true : undefined}
                          onClick={() => jumpToScriptScene(scene.line)}
                        >
                          <span className={s.outlineTitle}>{scene.text}</span>
                          <span className={s.outlineScene}>L{scene.line + 1}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              </section>
            )}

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
                      <li className={s.sceneRow} key={scene.id}>
                        <button type="button" className={s.sceneBtn} onClick={() => goScene(scene.id)}>
                          <span className={s.sceneName}>{scene.name}</span>
                          <span className={s.sceneMeta}>
                            {scene.w}×{scene.h} · {scene.fps} fps · {formatDuration(sceneSeconds(scene))}
                          </span>
                        </button>
                        <button
                          type="button"
                          className={s.iconBtn}
                          aria-label={`Add shot linked to ${scene.name}`}
                          title="Add linked shot"
                          onClick={() => addSceneShot(scene.id, scene.name)}
                        >
                          <Icon name="Plus" size={15} />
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
