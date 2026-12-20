import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import { enterScene } from '@/commands/forms';
import { Icon } from '@/components/controls';
import { uid } from '@/model/math';
import type { StoryDocument } from '@/model/types';
import { useEditor, workingProject } from '@/state/editor';
import { mutate, ParameterEdit } from '@/state/history';
import { ScenePreview } from '@/space/StudioDialogs';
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
const SPEAKER_LINE = /^[A-Z][A-Z0-9 .,'-]{1,30}$/;
const LINK_PATTERN = /https?:\/\/[^\s<>"']+|www\.[^\s<>"']+/g;

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function allMatches(text: string, query: string, caseSensitive: boolean): number[] {
  if (!query) return [];
  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const found: number[] = [];
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + needle.length))
    found.push(at);
  return found;
}

type LineTransform = (lines: string[]) => string[];

const indentLines: LineTransform = (lines) => lines.map((line) => (line ? `  ${line}` : line));
const outdentLines: LineTransform = (lines) =>
  lines.map((line) => (line.startsWith('\t') ? line.slice(1) : line.replace(/^ {1,2}/, '')));

function togglePrefix(lines: string[], prefix: string): string[] {
  const filled = lines.filter((line) => line.trim());
  if (filled.length && filled.every((line) => line.startsWith(prefix)))
    return lines.map((line) => (line.startsWith(prefix) ? line.slice(prefix.length) : line));
  return lines.map((line) => (line.trim() ? prefix + line : line));
}

function toggleNumbered(lines: string[]): string[] {
  const marker = /^\d+\.\s+/;
  const filled = lines.filter((line) => line.trim());
  if (filled.length && filled.every((line) => marker.test(line)))
    return lines.map((line) => line.replace(marker, ''));
  let next = 1;
  return lines.map((line) => (line.trim() ? `${next++}. ${line.replace(marker, '')}` : line));
}

function toggleHeading(lines: string[], level: number): string[] {
  const prefix = `${'#'.repeat(level)} `;
  const filled = lines.filter((line) => line.trim());
  if (filled.length && filled.every((line) => line.startsWith(prefix)))
    return lines.map((line) => (line.startsWith(prefix) ? line.slice(prefix.length) : line));
  return lines.map((line) => (line.trim() ? prefix + line.replace(/^#{1,6}\s+/, '') : line));
}

function toggleTaskLines(lines: string[]): string[] {
  const marker = /^\s*- \[[ xX]\] /;
  const filled = lines.filter((line) => line.trim());
  if (filled.length && filled.every((line) => marker.test(line)))
    return lines.map((line) => line.replace(marker, ''));
  return lines.map((line) => (line.trim() ? `- [ ] ${line.replace(marker, '')}` : line));
}

function clearFormattingLines(lines: string[]): string[] {
  return lines.map((line) =>
    line
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/~~(.+?)~~/g, '$1')
      .replace(/\*(.+?)\*/g, '$1')
      .replace(/_(.+?)_/g, '$1')
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/^\s*- \[[ xX]\] /, '')
      .replace(/^\s*[-*]\s+/, '')
      .replace(/^\s*\d+\.\s+/, '')
      .replace(/^\s+/, '')
  );
}

type EditorTarget = {
  ref: RefObject<HTMLTextAreaElement | null>;
  get: () => string;
  set: (value: string) => void;
};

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
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const [selectionRange, setSelectionRange] = useState<[number, number]>([0, 0]);
  const [replaceQuery, setReplaceQuery] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const goalKey = `alpha0.writerGoal.${project.uid}`;
  const [goalPages, setGoalPages] = useState(() => {
    try {
      return Number(localStorage.getItem(goalKey)) || 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    try {
      if (goalPages > 0) localStorage.setItem(goalKey, String(goalPages));
      else localStorage.removeItem(goalKey);
    } catch {}
  }, [goalPages, goalKey]);
  useEffect(() => {
    try {
      setGoalPages(Number(localStorage.getItem(goalKey)) || 0);
    } catch {}
    // Reload the goal when a different project becomes active.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.uid]);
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
  useEffect(() => {
    setSelectionRange([0, 0]);
  }, [tab]);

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

  const scriptScenes = useMemo(() => {
    const lines = story.script.split('\n');
    const found = lines
      .map((text, line) => ({ line, text: text.trim() }))
      .filter((scene) => SCENE_HEADING.test(scene.text));
    return found.map((scene, index) => ({
      ...scene,
      length: (found[index + 1]?.line ?? lines.length) - scene.line,
    }));
  }, [story.script]);
  const activeScene = [...scriptScenes].reverse().find((scene) => scene.line <= cursorLine);

  const speakers = useMemo(() => {
    const lines = story.script.split('\n');
    const found = new Map<string, { name: string; line: number; cues: number; dialogue: number }>();
    lines.forEach((raw, index) => {
      const text = raw.trim();
      if (!SPEAKER_LINE.test(text) || SCENE_HEADING.test(text) || text.endsWith(':')) return;
      let dialogue = 0;
      for (let next = index + 1; next < lines.length && lines[next].trim(); next++) dialogue++;
      if (!dialogue) return;
      const entry = found.get(text) ?? { name: text, line: index, cues: 0, dialogue: 0 };
      entry.cues++;
      entry.dialogue += dialogue;
      found.set(text, entry);
    });
    return [...found.values()];
  }, [story.script]);

  const links = useMemo(() => {
    const seen = new Map<string, string>();
    for (const match of `${story.notes}\n${story.script}`.matchAll(LINK_PATTERN)) {
      const label = match[0].replace(/[.,;:!?)\]]+$/, '');
      const href = label.startsWith('www.') ? `https://${label}` : label;
      if (!seen.has(href)) seen.set(href, label);
      if (seen.size >= 24) break;
    }
    return [...seen].map(([href, label]) => ({ href, label }));
  }, [story.notes, story.script]);

  const findMatches = useMemo(
    () => allMatches(story.script, findQuery, matchCase),
    [story.script, findQuery, matchCase]
  );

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
    const at = allMatches(story.script, value, matchCase)[0] ?? -1;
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

  const scriptTarget = (): EditorTarget => ({
    ref: scriptRef,
    get: () => story.script,
    set: (value) => writeText('script', value),
  });
  const notesTarget = (): EditorTarget => ({
    ref: notesRef,
    get: () => story.notes,
    set: (value) => writeText('notes', value),
  });

  function restoreSelection(target: EditorTarget, start: number, end: number) {
    requestAnimationFrame(() => {
      const el = target.ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
    });
  }

  function wrapSelection(target: EditorTarget, mark: string) {
    const el = target.ref.current;
    if (!el) return;
    const value = target.get();
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? start;
    target.set(value.slice(0, start) + mark + value.slice(start, end) + mark + value.slice(end));
    restoreSelection(target, start + mark.length, end + mark.length);
  }

  function transformSelection(target: EditorTarget, transform: (text: string) => string) {
    const el = target.ref.current;
    if (!el) return;
    const value = target.get();
    let start = el.selectionStart ?? 0;
    let end = el.selectionEnd ?? start;
    if (start === end) {
      while (start > 0 && /[A-Za-z0-9']/.test(value[start - 1])) start--;
      while (end < value.length && /[A-Za-z0-9']/.test(value[end])) end++;
      if (start === end) return;
    }
    const replaced = transform(value.slice(start, end));
    target.set(value.slice(0, start) + replaced + value.slice(end));
    restoreSelection(target, start, start + replaced.length);
  }

  function applyLines(target: EditorTarget, transform: LineTransform) {
    const el = target.ref.current;
    if (!el) return;
    const value = target.get();
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? start;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const effectiveEnd = end > start && end > lineStart && value[end - 1] === '\n' ? end - 1 : end;
    const endIndex = value.indexOf('\n', effectiveEnd);
    const lineEnd = endIndex < 0 ? value.length : endIndex;
    const transformed = transform(value.slice(lineStart, lineEnd).split('\n')).join('\n');
    target.set(value.slice(0, lineStart) + transformed + value.slice(lineEnd));
    restoreSelection(target, lineStart, lineStart + transformed.length);
  }

  function moveLine(target: EditorTarget, direction: -1 | 1) {
    const el = target.ref.current;
    if (!el) return;
    const value = target.get();
    const lines = value.split('\n');
    const cursor = el.selectionStart ?? 0;
    const index = value.slice(0, cursor).split('\n').length - 1;
    const swap = index + direction;
    if (index < 0 || swap < 0 || swap >= lines.length) return;
    const column = cursor - lines.slice(0, index).reduce((sum, line) => sum + line.length + 1, 0);
    const [moved] = lines.splice(index, 1);
    lines.splice(swap, 0, moved);
    target.set(lines.join('\n'));
    const offset = lines.slice(0, swap).reduce((sum, line) => sum + line.length + 1, 0) + column;
    restoreSelection(target, offset, offset);
  }

  function duplicateLine(target: EditorTarget) {
    const el = target.ref.current;
    if (!el) return;
    const value = target.get();
    const lines = value.split('\n');
    const cursor = el.selectionStart ?? 0;
    const index = value.slice(0, cursor).split('\n').length - 1;
    const column = cursor - lines.slice(0, index).reduce((sum, line) => sum + line.length + 1, 0);
    lines.splice(index + 1, 0, lines[index]);
    target.set(lines.join('\n'));
    const offset = lines.slice(0, index + 1).reduce((sum, line) => sum + line.length + 1, 0) + column;
    restoreSelection(target, offset, offset);
  }

  function editorKeyDown(target: EditorTarget, screenplay = false) {
    return (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      const command = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (command && !e.altKey) {
        if (!e.shiftKey && key === 'b') {
          e.preventDefault();
          wrapSelection(target, '**');
        } else if (!e.shiftKey && key === 'i') {
          e.preventDefault();
          wrapSelection(target, '*');
        } else if (!e.shiftKey && key === 'u') {
          e.preventDefault();
          wrapSelection(target, '_');
        } else if (!e.shiftKey && key === 'd') {
          e.preventDefault();
          duplicateLine(target);
        } else if (e.shiftKey && key === 'x') {
          e.preventDefault();
          wrapSelection(target, '~~');
        }
      } else if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        moveLine(target, -1);
      } else if (e.altKey && e.key === 'ArrowDown') {
        e.preventDefault();
        moveLine(target, 1);
      } else if (screenplay && e.key === 'Enter' && !e.shiftKey && !command) {
        const el = e.currentTarget;
        const value = target.get();
        const start = el.selectionStart ?? 0;
        if ((el.selectionEnd ?? start) === start) {
          const lineStart = value.lastIndexOf('\n', start - 1) + 1;
          const endIndex = value.indexOf('\n', start);
          const lineEnd = endIndex < 0 ? value.length : endIndex;
          const line = value.slice(lineStart, lineEnd).trim();
          const transition = /^[A-Z][A-Z0-9 .,'-]*:$/.test(line) && line.length >= 3;
          if (start === lineEnd && (SCENE_HEADING.test(line) || transition)) {
            e.preventDefault();
            target.set(value.slice(0, start) + '\n\n' + value.slice(start));
            restoreSelection(target, start + 2, start + 2);
          }
        }
      } else if (e.key === 'Tab') {
        e.preventDefault();
        applyLines(target, e.shiftKey ? outdentLines : indentLines);
      }
    };
  }

  function replaceMatch() {
    const at = findMatches[Math.min(matchIndex, findMatches.length - 1)];
    if (at === undefined) return;
    const next = story.script.slice(0, at) + replaceQuery + story.script.slice(at + findQuery.length);
    writeText('script', next);
    requestAnimationFrame(() => {
      const found = allMatches(next, findQuery, matchCase);
      const following = found.find((pos) => pos >= at + replaceQuery.length) ?? found[0];
      const el = scriptRef.current;
      if (!el || following === undefined) return;
      el.focus();
      el.setSelectionRange(following, following + findQuery.length);
      const line = next.slice(0, following).split('\n').length - 1;
      el.scrollTop = Math.max(0, (line - 2) * lineHeightOf(el));
      setMatchIndex(found.indexOf(following));
    });
  }

  function replaceAllMatches() {
    if (!findQuery) return;
    const next = story.script.replace(
      new RegExp(escapeRegExp(findQuery), matchCase ? 'g' : 'gi'),
      () => replaceQuery
    );
    writeText('script', next);
    setMatchIndex(0);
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
            <button
              type="button"
              className={s.railBtn}
              aria-label="Bold"
              title="Bold (Ctrl+B)"
              onClick={() => wrapSelection(scriptTarget(), '**')}
            >
              <Icon name="Bold" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Italic"
              title="Italic (Ctrl+I)"
              onClick={() => wrapSelection(scriptTarget(), '*')}
            >
              <Icon name="Italic" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Underline"
              title="Underline (Ctrl+U)"
              onClick={() => wrapSelection(scriptTarget(), '_')}
            >
              <Icon name="Underline" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Uppercase selection"
              title="Uppercase selection"
              onClick={() => transformSelection(scriptTarget(), (text) => text.toUpperCase())}
            >
              <Icon name="CaseUpper" size={17} />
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
              aria-label="Bold"
              title="Bold (Ctrl+B)"
              onClick={() => wrapSelection(notesTarget(), '**')}
            >
              <Icon name="Bold" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Italic"
              title="Italic (Ctrl+I)"
              onClick={() => wrapSelection(notesTarget(), '*')}
            >
              <Icon name="Italic" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Underline"
              title="Underline (Ctrl+U)"
              onClick={() => wrapSelection(notesTarget(), '_')}
            >
              <Icon name="Underline" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Strikethrough"
              title="Strikethrough (Ctrl+Shift+X)"
              onClick={() => wrapSelection(notesTarget(), '~~')}
            >
              <Icon name="Strikethrough" size={17} />
            </button>
            <span className={s.railSep} aria-hidden="true" />
            <button
              type="button"
              className={s.railBtn}
              aria-label="Heading 1"
              title="Heading 1"
              onClick={() => applyLines(notesTarget(), (lines) => toggleHeading(lines, 1))}
            >
              <Icon name="Heading1" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Heading 2"
              title="Heading 2"
              onClick={() => applyLines(notesTarget(), (lines) => toggleHeading(lines, 2))}
            >
              <Icon name="Heading2" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Bullet list"
              title="Bullet list"
              onClick={() => applyLines(notesTarget(), (lines) => togglePrefix(lines, '- '))}
            >
              <Icon name="List" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Numbered list"
              title="Numbered list"
              onClick={() => applyLines(notesTarget(), toggleNumbered)}
            >
              <Icon name="ListOrdered" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Task list item"
              title="Task list item"
              onClick={() => applyLines(notesTarget(), toggleTaskLines)}
            >
              <Icon name="ListPlus" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Quote"
              title="Quote"
              onClick={() => applyLines(notesTarget(), (lines) => togglePrefix(lines, '> '))}
            >
              <Icon name="Quote" size={17} />
            </button>
            <span className={s.railSep} aria-hidden="true" />
            <button
              type="button"
              className={s.railBtn}
              aria-label="Indent"
              title="Indent (Tab)"
              onClick={() => applyLines(notesTarget(), indentLines)}
            >
              <Icon name="IndentIncrease" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Outdent"
              title="Outdent (Shift+Tab)"
              onClick={() => applyLines(notesTarget(), outdentLines)}
            >
              <Icon name="IndentDecrease" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Clear formatting"
              title="Clear formatting"
              onClick={() => applyLines(notesTarget(), clearFormattingLines)}
            >
              <Icon name="Eraser" size={17} />
            </button>
            <span className={s.railSep} aria-hidden="true" />
            <button
              type="button"
              className={s.railBtn}
              aria-label="Toggle task list"
              aria-pressed={showTasks}
              disabled={!tasks.length}
              title="Toggle task list"
              onClick={() => setShowTasks((v) => !v)}
            >
              <Icon name="ListTodo" size={17} />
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
                <button
                  type="button"
                  className={s.iconBtn}
                  aria-label="Match case"
                  aria-pressed={matchCase}
                  title="Match case"
                  onClick={() => setMatchCase((v) => !v)}
                >
                  <Icon name="CaseSensitive" size={16} />
                </button>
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
                <div className={s.replaceRow}>
                  <input
                    aria-label="Replace with"
                    placeholder="Replace with"
                    value={replaceQuery}
                    onChange={(e) => setReplaceQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        replaceMatch();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setFindOpen(false);
                        scriptRef.current?.focus();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className={s.findAction}
                    aria-label="Replace"
                    title="Replace"
                    disabled={!findMatches.length}
                    onClick={replaceMatch}
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    className={s.findAction}
                    aria-label="Replace all"
                    title="Replace all"
                    disabled={!findMatches.length}
                    onClick={replaceAllMatches}
                  >
                    Replace all
                  </button>
                </div>
              </div>
            )}
            <textarea
              ref={scriptRef}
              className={s.editor}
              id="alpha-script"
              placeholder={'INT. LOCATION — DAY\n\nStart writing your story…'}
              value={story.script}
              onChange={(e) => writeText('script', e.target.value)}
              onSelect={(e) => {
                const el = e.currentTarget;
                setCursorLine(el.value.slice(0, el.selectionStart ?? 0).split('\n').length - 1);
                setSelectionRange([el.selectionStart ?? 0, el.selectionEnd ?? 0]);
              }}
              onKeyDown={editorKeyDown(scriptTarget(), true)}
              spellCheck
              onBlur={finish}
            />
            <p className={s.statusBar} aria-label="Script statistics">
              {selectionRange[1] > selectionRange[0]
                ? `${story.script.slice(selectionRange[0], selectionRange[1]).trim().split(/\s+/).filter(Boolean).length} selected · ${selectionRange[1] - selectionRange[0]} chars`
                : `${stats.words} words · ${stats.lines} lines · ${stats.headings} ${stats.headings === 1 ? 'scene heading' : 'scene headings'} · ≈ ${stats.pages} ${stats.pages === 1 ? 'page' : 'pages'}${goalPages > 0 ? ` · ${stats.pages}/${goalPages} goal pages` : ''}`}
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
              ref={notesRef}
              className={s.editor}
              id="alpha-notes"
              placeholder="Start planning…"
              value={story.notes}
              onChange={(e) => writeText('notes', e.target.value)}
              onSelect={(e) =>
                setSelectionRange([e.currentTarget.selectionStart ?? 0, e.currentTarget.selectionEnd ?? 0])
              }
              onKeyDown={editorKeyDown(notesTarget())}
              spellCheck
              onBlur={finish}
            />
            <p className={s.statusBar}>
              {selectionRange[1] > selectionRange[0]
                ? `${story.notes.slice(selectionRange[0], selectionRange[1]).trim().split(/\s+/).filter(Boolean).length} selected · ${selectionRange[1] - selectionRange[0]} chars`
                : tasks.length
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
                              <ScenePreview sc={scene} frame={scene.start} />
                              <span className={s.shotThumbLabel}>
                                {scene.name} · {scene.w}×{scene.h} · {scene.fps} fps ·{' '}
                                {formatDuration(sceneSeconds(scene))}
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
                <div className={s.param}>
                  <dt className={s.pname}>Page goal</dt>
                  <dd className={s.pvalue}>
                    <input
                      className={s.goalInput}
                      type="number"
                      min={0}
                      aria-label="Page goal (pages)"
                      placeholder="Set goal"
                      value={goalPages || ''}
                      onChange={(e) => setGoalPages(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                    />
                  </dd>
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
                          <span className={s.outlineNo}>L{scene.line + 1}</span>
                          <span className={s.outlineTitle}>{scene.text}</span>
                          <span className={s.outlineScene}>{scene.length} lines</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              </section>
            )}

            {speakers.length > 0 && (
              <section className={s.insSection}>
                <h2 className={s.foldHead}>Speakers</h2>
                <div className={s.foldBody}>
                  <ol className={s.outline}>
                    {speakers.map((speaker) => (
                      <li key={speaker.name}>
                        <button
                          type="button"
                          className={s.outlineBtn}
                          aria-label={`Jump to first ${speaker.name} cue`}
                          onClick={() => jumpToScriptScene(speaker.line)}
                        >
                          <span className={s.outlineTitle}>{speaker.name}</span>
                          <span className={s.outlineScene}>
                            {speaker.cues} {speaker.cues === 1 ? 'cue' : 'cues'} · {speaker.dialogue} lines
                          </span>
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
            {links.length > 0 && (
              <section className={s.insSection}>
                <h2 className={s.foldHead}>Links</h2>
                <div className={s.foldBody}>
                  <ol className={s.outline}>
                    {links.map((link) => (
                      <li key={link.href}>
                        <button
                          type="button"
                          className={s.outlineBtn}
                          aria-label={`Open ${link.label}`}
                          title={link.href}
                          onClick={() => window.open(link.href, '_blank', 'noopener')}
                        >
                          <span className={s.outlineTitle}>{link.label}</span>
                          <span className={s.outlineScene} aria-hidden="true">
                            <Icon name="Link2" size={12} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              </section>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
