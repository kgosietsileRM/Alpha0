import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  type UIEvent as ReactUIEvent,
  type MouseEvent as ReactMouseEvent,
  type ChangeEvent as ReactChangeEvent,
  type ReactNode,
} from 'react';
import { enterScene } from '@/commands/forms';
import { Icon } from '@/components/controls';
import { uid } from '@/model/math';
import type { StoryComment, StoryDocument } from '@/model/types';
import { useEditor, workingProject } from '@/state/editor';
import { say } from '@/app/overlays';
import { mutate, ParameterEdit, historyStep } from '@/state/history';
import { ScenePreview } from '@/space/StudioDialogs';
import { useUserProfiles } from '@/state/userProfiles';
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

function allMatches(text: string, query: string, caseSensitive: boolean, wholeWord = false): number[] {
  if (!query) return [];
  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const found: number[] = [];
  for (let at = haystack.indexOf(needle); at >= 0;) {
    const beforeOk = at === 0 || !/\w/.test(text[at - 1]);
    const end = at + needle.length;
    const afterOk = end >= text.length || !/\w/.test(text[end]);
    if (!wholeWord || (beforeOk && afterOk)) found.push(at);
    at = haystack.indexOf(needle, at + (wholeWord && (!beforeOk || !afterOk) ? 1 : needle.length));
  }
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

function curlyQuoteAt(text: string, index: number) {
  const ch = text[index];
  const prev = text[index - 1] ?? '';
  const next = text[index + 1] ?? '';
  if (ch === '"') return !prev || /[\s(\[\{\u2014\u2013]/.test(prev) ? '\u201c' : '\u201d';
  if (/[A-Za-z]/.test(prev) && /[A-Za-z]/.test(next)) return '\u2019';
  return !prev || /[\s(\[\{]/.test(prev) ? '\u2018' : '\u2019';
}

function curlQuotes(text: string) {
  return text.replace(/["']/g, (_ch, index: number) => curlyQuoteAt(text, index));
}

function toggleCenterLines(lines: string[]): string[] {
  const filled = lines.filter((line) => line.trim());
  if (filled.length && filled.every((line) => /^> .* <$/.test(line.trim())))
    return lines.map((line) => line.trim().replace(/^> /, '').replace(/ <$/, ''));
  return lines.map((line) => (line.trim() ? `> ${line.trim()} <` : line));
}

function clearCenterLines(lines: string[]): string[] {
  return lines.map((line) => {
    const trimmed = line.trim();
    return /^> .* <$/.test(trimmed) ? trimmed.replace(/^> /, '').replace(/ <$/, '') : line;
  });
}

function toggleTransitionLines(lines: string[]): string[] {
  const filled = lines.filter((line) => line.trim());
  if (filled.length && filled.every((line) => /^> /.test(line.trim()) && !/^> .* <$/.test(line.trim())))
    return lines.map((line) => (line.trim() ? line.trim().replace(/^> /, '') : line));
  return lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('>')) return line;
    return `> ${trimmed}`;
  });
}

type WriterSnapshot = {
  id: string;
  name: string;
  at: number;
  script: string;
  notes: string;
};

type LintIssue = {
  id: string;
  source: 'script' | 'notes';
  start: number;
  end: number;
  type: string;
  severity: 'error' | 'warning' | 'info';
  match: string;
  suggestion: string;
  fixText: string;
  before: string;
  after: string;
};

const WEAK_WORDS = /\b(very|really|just|actually|basically|literally)\b ?/gi;

function lintSource(text: string, source: 'script' | 'notes', cap: number): LintIssue[] {
  const issues: LintIssue[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed && !SCENE_HEADING.test(trimmed)) {
      const add = (
        start: number,
        end: number,
        type: string,
        severity: LintIssue['severity'],
        suggestion: string,
        fixText: string
      ) => {
        if (issues.length >= cap) return;
        const s = offset + start;
        const e = offset + end;
        if (issues.some((issue) => s < issue.end && e > issue.start)) return;
        issues.push({
          id: `${source}-${s}-${type}`,
          source,
          start: s,
          end: e,
          type,
          severity,
          match: text.slice(s, e),
          suggestion,
          fixText,
          before: text.slice(Math.max(0, s - 24), s),
          after: text.slice(e, e + 24),
        });
      };
      for (const m of line.matchAll(/\b(\w+)(\s+)\1\b/gi))
        add(m.index, m.index + m[0].length, 'Repeated word', 'error', `Remove the duplicate "${m[1]}"`, m[1]);
      for (const m of line.matchAll(/ {2,}/g))
        if (m.index > 0)
          add(m.index, m.index + m[0].length, 'Double space', 'warning', 'Replace with a single space', ' ');
      for (const m of line.matchAll(WEAK_WORDS))
        add(
          m.index,
          m.index + m[0].length,
          'Weak word',
          'info',
          `Consider removing "${m[1].toLowerCase()}"`,
          ''
        );
      for (const m of line.matchAll(/\s+([,.!?;:])/g))
        add(
          m.index,
          m.index + m[0].length,
          'Space before punctuation',
          'warning',
          'Remove the space before punctuation',
          m[1]
        );
      for (const m of line.matchAll(/([.!?]\s+)([a-z])/g)) {
        const at = m.index + m[1].length;
        add(
          at,
          at + 1,
          'Capitalise after punctuation',
          'warning',
          'Capitalise the first letter of the sentence',
          m[2].toUpperCase()
        );
      }
      for (const m of line.matchAll(/["']/g))
        add(
          m.index,
          m.index + 1,
          'Straight quote',
          'info',
          'Use typographic quotes',
          curlyQuoteAt(text, offset + m.index)
        );
    }
    offset += line.length + 1;
  }
  return issues;
}

function caretCoords(el: HTMLTextAreaElement, offset: number) {
  const mirror = document.createElement('div');
  const cs = getComputedStyle(el);
  mirror.style.position = 'absolute';
  mirror.style.top = '0';
  mirror.style.left = '0';
  mirror.style.visibility = 'hidden';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.wordWrap = 'break-word';
  mirror.style.overflowWrap = 'break-word';
  mirror.style.fontFamily = cs.fontFamily;
  mirror.style.fontSize = cs.fontSize;
  mirror.style.fontWeight = cs.fontWeight;
  mirror.style.lineHeight = cs.lineHeight;
  mirror.style.letterSpacing = cs.letterSpacing;
  mirror.style.padding = cs.padding;
  mirror.style.width = `${el.clientWidth}px`;
  mirror.textContent = el.value.slice(0, offset);
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const rect = el.getBoundingClientRect();
  const x = rect.left + (parseFloat(cs.borderLeftWidth) || 0) + marker.offsetLeft - el.scrollLeft;
  const y = rect.top + (parseFloat(cs.borderTopWidth) || 0) + marker.offsetTop - el.scrollTop;
  mirror.remove();
  return { x, y };
}

type ScriptLineKind =
  'blank' | 'scene' | 'center' | 'transition' | 'cue' | 'paren' | 'dialogue' | 'action' | 'divider';

function classifyScriptLines(script: string): { kind: ScriptLineKind; text: string }[] {
  const out: { kind: ScriptLineKind; text: string }[] = [];
  let inDialogue = false;
  for (const raw of script.split('\n')) {
    const line = raw.trim();
    if (!line) {
      inDialogue = false;
      out.push({ kind: 'blank', text: '' });
      continue;
    }
    if (SCENE_HEADING.test(line)) {
      inDialogue = false;
      out.push({ kind: 'scene', text: line });
      continue;
    }
    if (/^> .* <$/.test(line)) {
      inDialogue = false;
      out.push({ kind: 'center', text: line.slice(2, -2) });
      continue;
    }
    if (line === '>') {
      out.push({ kind: 'blank', text: '' });
      continue;
    }
    if (line.startsWith('>')) {
      inDialogue = false;
      out.push({ kind: 'transition', text: line.slice(1).trim() });
      continue;
    }
    if (/^-{3,}$/.test(line)) {
      inDialogue = false;
      out.push({ kind: 'divider', text: line });
      continue;
    }
    if (/^[A-Z][A-Z0-9 .,'\-]*:$/.test(line) && line.length >= 3) {
      inDialogue = false;
      out.push({ kind: 'transition', text: line });
      continue;
    }
    if (/^[A-Z][A-Z0-9 .,'()\-]{1,34}$/.test(line)) {
      inDialogue = true;
      out.push({ kind: 'cue', text: line });
      continue;
    }
    if (inDialogue && line.startsWith('(')) {
      out.push({ kind: 'paren', text: line });
      continue;
    }
    out.push({ kind: inDialogue ? 'dialogue' : 'action', text: line });
  }
  return out;
}

type NotesLineKind =
  | 'blank'
  | 'fence'
  | 'heading'
  | 'task'
  | 'bullet'
  | 'numbered'
  | 'quote'
  | 'code'
  | 'divider'
  | 'table'
  | 'para'
  | 'center';

function classifyNotesLines(
  notes: string
): { kind: NotesLineKind; text: string; level: number; done?: boolean; marker?: string }[] {
  const out: { kind: NotesLineKind; text: string; level: number; done?: boolean; marker?: string }[] = [];
  let inCode = false;
  for (const raw of notes.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('```')) {
      inCode = !inCode;
      out.push({ kind: 'fence', text: line, level: 0 });
      continue;
    }
    if (inCode) {
      out.push({ kind: 'code', text: raw, level: 0 });
      continue;
    }
    if (!line) {
      out.push({ kind: 'blank', text: '', level: 0 });
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      out.push({ kind: 'heading', text: heading[2], level: heading[1].length });
      continue;
    }
    if (/^> .* <$/.test(line)) {
      out.push({ kind: 'center', text: line.slice(2, -2), level: 0 });
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      out.push({ kind: 'divider', text: line, level: 0 });
      continue;
    }
    const task = line.match(/^- \[( |x|X)\]\s+(.*)$/);
    if (task) {
      out.push({ kind: 'task', text: task[2], level: 0, done: task[1].toLowerCase() === 'x' });
      continue;
    }
    const bullet = line.match(/^[-*]\s+(.*)$/);
    if (bullet) {
      out.push({ kind: 'bullet', text: bullet[1], level: 0 });
      continue;
    }
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (numbered) {
      out.push({ kind: 'numbered', text: numbered[1], level: 0, marker: line.match(/^\d+[.)]/)?.[0] });
      continue;
    }
    if (line.startsWith('>')) {
      out.push({ kind: 'quote', text: line.replace(/^>\s?/, ''), level: 0 });
      continue;
    }
    if (line.startsWith('|')) {
      out.push({ kind: 'table', text: line, level: 0 });
      continue;
    }
    out.push({ kind: 'para', text: line, level: 0 });
  }
  return out;
}

const SCRIPT_PRINT_CSS = `
  @page { margin: 1in; }
  body { font-family: 'Courier New', Courier, monospace; font-size: 12pt; line-height: 1.5; color: #000; margin: 0; }
  .scene { font-weight: bold; text-transform: uppercase; margin: 20px 0 10px; }
  .action { margin: 0 0 9px; }
  .cue { width: 62%; margin: 14px auto 0; text-align: center; font-weight: bold; text-transform: uppercase; }
  .dialogue { width: 64%; margin: 0 auto 9px; }
  .paren { width: 52%; margin: 0 auto 4px; }
  .transition { text-align: right; text-transform: uppercase; margin: 12px 0; }
  .center { text-align: center; font-weight: bold; margin: 10px 0; }
  .blank { height: 12px; }
  .divider { border-top: 1px solid #999; margin: 14px auto; }
  code { font-family: inherit; }
  mark { background: #ffe98a; padding: 0 2px; }
`;

const NOTES_PRINT_CSS = `
  @page { margin: 1in; }
  body { font-family: Georgia, 'Times New Roman', serif; font-size: 11.5pt; line-height: 1.55; color: #111; margin: 0; }
  h1 { font-size: 20pt; margin: 18px 0 8px; }
  h2 { font-size: 16pt; margin: 16px 0 7px; }
  h3 { font-size: 13pt; margin: 14px 0 6px; }
  p { margin: 0 0 8px; }
  .row { margin: 3px 0; }
  .mark { color: #555; }
  .done { text-decoration: line-through; color: #666; }
  .quote { border-left: 3px solid #888; padding-left: 12px; font-style: italic; color: #333; margin: 8px 0; }
  pre { font-family: 'Courier New', monospace; font-size: 10pt; background: #f2f2f2; padding: 8px 10px; white-space: pre-wrap; margin: 4px 0; }
  .table { font-family: 'Courier New', monospace; font-size: 10pt; white-space: pre; overflow-x: auto; margin: 2px 0; }
  .center { text-align: center; font-weight: bold; margin: 10px 0; }
  .blank { height: 10px; }
  .divider { border-top: 1px solid #999; margin: 14px auto; }
  code { font-family: 'Courier New', monospace; font-size: 10pt; background: #f2f2f2; padding: 0 3px; }
  mark { background: #ffe98a; padding: 0 2px; }
`;

export function Writer() {
  const project = useEditor((state) => state.project);
  const story = project.story ?? emptyStory();
  // The active page lives in the alpha store so the app header can render
  // the Script / Storyboard / Planning tabs in Writer mode.
  const tab = useAlpha((state) => state.writerTab);
  const setTab = useAlpha((state) => state.setWriterTab);
  const [focusMode, setFocusMode] = useState(false);
  const [sideTab, setSideTab] = useState<'outline' | 'pages' | 'comments' | 'grammar' | 'history' | 'search'>(
    'outline'
  );
  const [docFont, setDocFont] = useState('mono');
  const profileUsers = useUserProfiles((state) => state.users);
  const activeProfileId = useUserProfiles((state) => state.activeId);
  const [saving, setSaving] = useState(false);
  const [lastEditAt, setLastEditAt] = useState<number | null>(null);
  const [cursorLine, setCursorLine] = useState(0);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [matchIndex, setMatchIndex] = useState(0);
  const [findPos, setFindPos] = useState<{ source: 'script' | 'notes'; index: number } | null>(null);
  const [showTasks, setShowTasks] = useState(true);
  const findRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const scriptBackdropRef = useRef<HTMLDivElement>(null);
  const notesBackdropRef = useRef<HTMLDivElement>(null);
  const [selectionRange, setSelectionRange] = useState<[number, number]>([0, 0]);
  const [slash, setSlash] = useState<{
    source: 'script' | 'notes';
    start: number;
    filter: string;
    index: number;
    x: number;
    y: number;
  } | null>(null);
  const [selBar, setSelBar] = useState<{
    source: 'script' | 'notes';
    offset: number;
    x: number;
    y: number;
    below: boolean;
  } | null>(null);
  const [replaceQuery, setReplaceQuery] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [linted, setLinted] = useState({ script: '', notes: '' });
  const [typewriter, setTypewriter] = useState(() => {
    try {
      return localStorage.getItem('alpha0.writerTypewriter') === '1';
    } catch {
      return false;
    }
  });
  const [zoom, setZoom] = useState(() => {
    try {
      const value = Number(localStorage.getItem('alpha0.writerZoom'));
      return value >= 0.6 && value <= 1.5 ? value : 1;
    } catch {
      return 1;
    }
  });
  const [scrollPct, setScrollPct] = useState(0);
  const [previewScript, setPreviewScript] = useState(false);
  const [previewNotes, setPreviewNotes] = useState(false);
  const [sprintMin, setSprintMin] = useState(25);
  const [sprint, setSprint] = useState<{
    endsAt: number;
    baseline: number;
    durationMin: number;
    goal: number;
  } | null>(null);
  const [sprintPaused, setSprintPaused] = useState<{
    remainingMs: number;
    baseline: number;
    durationMin: number;
    goal: number;
  } | null>(null);
  const [sprintNow, setSprintNow] = useState(Date.now());
  const [sprintGoal, setSprintGoal] = useState(0);
  const [sessionNow, setSessionNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setSessionNow(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);
  const countsRef = useRef({ words: 0, notes: 0 });
  const sessionBaseRef = useRef<{ words: number; at: number } | null>(null);
  const [selectedShot, setSelectedShot] = useState<string | null>(null);
  const shotsRef = useRef<HTMLDivElement>(null);
  const [commentsOpenOnly, setCommentsOpenOnly] = useState(false);
  const [composing, setComposing] = useState<{
    source: 'script' | 'notes';
    quote: string;
    line: number;
    x: number;
    y: number;
  } | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [snapshots, setSnapshots] = useState<WriterSnapshot[]>(() => {
    try {
      const raw = localStorage.getItem(`alpha0.writerSnapshots.${project.uid}`);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter(
            (s): s is WriterSnapshot =>
              !!s && typeof s === 'object' && typeof (s as WriterSnapshot).script === 'string'
          )
        : [];
    } catch {
      return [];
    }
  });
  const [snapName, setSnapName] = useState('');
  const importRef = useRef<HTMLInputElement>(null);
  const [importTarget, setImportTarget] = useState<'script' | 'notes'>('script');
  useEffect(() => {
    try {
      localStorage.setItem(`alpha0.writerSnapshots.${project.uid}`, JSON.stringify(snapshots));
    } catch {}
  }, [snapshots, project.uid]);
  useEffect(() => {
    try {
      localStorage.setItem('alpha0.writerTypewriter', typewriter ? '1' : '0');
      localStorage.setItem('alpha0.writerZoom', String(zoom));
    } catch {}
  }, [typewriter, zoom]);
  useEffect(() => {
    const id = setTimeout(() => setLinted({ script: story.script, notes: story.notes }), 800);
    return () => clearTimeout(id);
  }, [story.script, story.notes]);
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
  const notesGoalKey = `alpha0.writerNotesGoal.${project.uid}`;
  const [notesGoal, setNotesGoal] = useState(() => {
    try {
      return Number(localStorage.getItem(notesGoalKey)) || 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    try {
      if (notesGoal > 0) localStorage.setItem(notesGoalKey, String(notesGoal));
      else localStorage.removeItem(notesGoalKey);
    } catch {}
  }, [notesGoal, notesGoalKey]);
  useEffect(() => {
    try {
      setNotesGoal(Number(localStorage.getItem(notesGoalKey)) || 0);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.uid]);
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
    setScrollPct(0);
    setSlash(null);
    setSelBar(null);
    setComposing(null);
  }, [tab]);

  const writeEdit = (change: (story: StoryDocument) => void) => {
    setSaving(true);
    setLastEditAt(Date.now());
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

  const dialogueLines = useMemo(() => {
    const lines = story.script.split('\n');
    let count = 0;
    let inDialogue = false;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        inDialogue = false;
        continue;
      }
      const cue =
        /^[A-Z][A-Z0-9 .,'()\-]{1,34}$/.test(line) && !SCENE_HEADING.test(line) && !line.endsWith(':');
      if (cue) {
        inDialogue = true;
        continue;
      }
      if (inDialogue) count++;
    }
    return count;
  }, [story.script]);

  const notesOutline = useMemo(() => {
    const found: { line: number; level: number; title: string }[] = [];
    story.notes.split('\n').forEach((raw, line) => {
      const m = raw.trim().match(/^(#{1,6})\s+(.*)$/);
      if (m) found.push({ line, level: m[1].length, title: m[2] });
    });
    return found;
  }, [story.notes]);

  const speakers = useMemo(() => {
    const lines = story.script.split('\n');
    const found = new Map<
      string,
      { name: string; line: number; cues: number; dialogue: number; words: number }
    >();
    lines.forEach((raw, index) => {
      const text = raw.trim();
      if (!SPEAKER_LINE.test(text) || SCENE_HEADING.test(text) || text.endsWith(':')) return;
      let dialogue = 0;
      let words = 0;
      for (let next = index + 1; next < lines.length && lines[next].trim(); next++) {
        dialogue++;
        words += lines[next].trim().split(/\s+/).filter(Boolean).length;
      }
      if (!dialogue) return;
      const entry = found.get(text) ?? { name: text, line: index, cues: 0, dialogue: 0, words: 0 };
      entry.cues++;
      entry.dialogue += dialogue;
      entry.words += words;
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

  const findSource = tab === 'Planning' ? 'notes' : 'script';
  const findText = findSource === 'script' ? story.script : story.notes;
  const scriptMatches = useMemo(
    () => allMatches(story.script, findQuery, matchCase, wholeWord),
    [story.script, findQuery, matchCase, wholeWord]
  );
  const notesMatches = useMemo(
    () => allMatches(story.notes, findQuery, matchCase, wholeWord),
    [story.notes, findQuery, matchCase, wholeWord]
  );
  const totalMatches = scriptMatches.length + notesMatches.length;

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
  const shotSceneIds = new Set(story.shots.map((s) => s.sceneId).filter((id): id is string => !!id));
  const coveredScenes = scenes.filter((scene) => shotSceneIds.has(scene.id)).length;
  const linkedSceneNames = new Set(
    story.shots
      .map((s) => (s.sceneId ? project.scenes[s.sceneId]?.name.trim().toLowerCase() : undefined))
      .filter((n): n is string => !!n)
  );
  const shotCountByScene = new Map<string, number>();
  for (const s of story.shots)
    if (s.sceneId) shotCountByScene.set(s.sceneId, (shotCountByScene.get(s.sceneId) ?? 0) + 1);

  const issues = useMemo(
    () => [...lintSource(linted.script, 'script', 60), ...lintSource(linted.notes, 'notes', 60)],
    [linted]
  );
  const activeEditorText = tab === 'Script' ? story.script : tab === 'Planning' ? story.notes : '';
  const cursorCol = selectionRange[0] - (activeEditorText.lastIndexOf('\n', selectionRange[0] - 1) + 1) + 1;
  const readMinutes = Math.max(1, Math.ceil(stats.words / 200));
  const notesReadMinutes = Math.max(1, Math.ceil(notesWords / 200));
  countsRef.current = { words: stats.words, notes: notesWords };
  if (sessionBaseRef.current === null)
    sessionBaseRef.current = { words: countsRef.current.words + countsRef.current.notes, at: Date.now() };
  const sessionWordsDelta =
    stats.words + notesWords - (sessionBaseRef.current?.words ?? stats.words + notesWords);
  const sessionMs = sessionNow - (sessionBaseRef.current?.at ?? sessionNow);
  const comments = story.comments ?? [];
  const openComments = comments.filter((c) => !c.resolved).length;
  const sortedComments = [...comments].sort(
    (a, b) => Number(a.resolved) - Number(b.resolved) || a.createdAt - b.createdAt
  );
  const visibleComments = commentsOpenOnly ? sortedComments.filter((c) => !c.resolved) : sortedComments;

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

  function jumpToPosition(source: 'script' | 'notes', offset: number, length = 0) {
    const goto = () => {
      const el = source === 'script' ? scriptRef.current : notesRef.current;
      if (!el) return;
      const text = source === 'script' ? story.script : story.notes;
      el.focus();
      el.setSelectionRange(offset, offset + length);
      const line = text.slice(0, offset).split('\n').length - 1;
      el.scrollTop = Math.max(0, (line - 2) * lineHeightOf(el));
      if (source === 'script') setCursorLine(line);
    };
    const wasPreview = source === 'script' ? previewScript : previewNotes;
    if (source === 'script') setPreviewScript(false);
    else setPreviewNotes(false);
    if (!wasPreview && tab === (source === 'script' ? 'Script' : 'Planning')) requestAnimationFrame(goto);
    else {
      if (tab !== (source === 'script' ? 'Script' : 'Planning'))
        setTab(source === 'script' ? 'Script' : 'Planning');
      setTimeout(goto, 80);
    }
  }

  function jumpToScriptScene(line: number) {
    const lines = story.script.split('\n');
    const start = lines.slice(0, line).reduce((sum, text) => sum + text.length + 1, 0);
    jumpToPosition('script', start, lines[line]?.trim().length ?? 0);
  }

  function jumpToMatch(dir: 1 | -1) {
    const combined = [
      ...scriptMatches.map((at, index) => ({ source: 'script' as const, index, at })),
      ...notesMatches.map((at, index) => ({ source: 'notes' as const, index, at })),
    ];
    if (!combined.length) return;
    const current = findPos
      ? findPos.source === 'script'
        ? findPos.index
        : scriptMatches.length + findPos.index
      : findSource === 'script'
        ? matchIndex
        : scriptMatches.length + matchIndex;
    const nextAt = (((current + dir) % combined.length) + combined.length) % combined.length;
    const next = combined[nextAt];
    setFindPos({ source: next.source, index: next.index });
    setMatchIndex(next.index);
    jumpToPosition(next.source, next.at, findQuery.length);
  }

  function changeFindQuery(value: string) {
    setFindQuery(value);
    setMatchIndex(0);
    if (!value) {
      setFindPos(null);
      return;
    }
    const at = allMatches(findText, value, matchCase, wholeWord)[0] ?? -1;
    if (at >= 0) {
      setFindPos({ source: findSource, index: 0 });
      requestAnimationFrame(() => {
        const el = findSource === 'script' ? scriptRef.current : notesRef.current;
        if (!el) return;
        el.setSelectionRange(at, at + value.length);
        const line = findText.slice(0, at).split('\n').length - 1;
        el.scrollTop = Math.max(0, (line - 2) * lineHeightOf(el));
      });
      return;
    }
    const other = findSource === 'script' ? 'notes' : 'script';
    const otherText = other === 'script' ? story.script : story.notes;
    setFindPos(
      allMatches(otherText, value, matchCase, wholeWord).length ? { source: other, index: 0 } : null
    );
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
      if (slash && !command && !e.altKey && (slash.source === 'script') === screenplay) {
        const items = filteredSlash(slash.source, slash.filter);
        if (e.key === 'Escape') {
          e.preventDefault();
          setSlash(null);
          return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (items.length) {
            const dir = e.key === 'ArrowDown' ? 1 : -1;
            setSlash({ ...slash, index: (slash.index + dir + items.length) % items.length });
          }
          return;
        }
        if ((e.key === 'Enter' || e.key === 'Tab') && items.length) {
          e.preventDefault();
          applySlashItem(items[Math.min(slash.index, items.length - 1)]);
          return;
        }
        if (e.key === 'Enter' && !items.length) setSlash(null);
      }
      if (!command && !e.altKey && !e.shiftKey && (e.key === '.' || e.key === '-')) {
        const el = e.currentTarget;
        const start = el.selectionStart ?? 0;
        if ((el.selectionEnd ?? start) === start) {
          const value = target.get();
          const before = value.slice(0, start);
          if (e.key === '.' && before.endsWith('..') && !before.endsWith('...')) {
            e.preventDefault();
            target.set(before.slice(0, -2) + '\u2026' + value.slice(start));
            restoreSelection(target, start - 1, start - 1);
            return;
          }
          if (e.key === '-' && before.endsWith('-') && !before.endsWith('--') && !before.endsWith('\u2014')) {
            e.preventDefault();
            target.set(before.slice(0, -1) + '\u2014' + value.slice(start));
            restoreSelection(target, start, start);
            return;
          }
        }
      }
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
        } else if (screenplay && key === 'arrowup') {
          e.preventDefault();
          jumpScene(-1);
        } else if (screenplay && key === 'arrowdown') {
          e.preventDefault();
          jumpScene(1);
        } else if (!e.shiftKey && key === 'd') {
          e.preventDefault();
          duplicateLine(target);
        } else if (e.shiftKey && key === 'c') {
          e.preventDefault();
          wrapSelection(target, '`');
        } else if (e.shiftKey && key === 't') {
          e.preventDefault();
          setTypewriter((v) => !v);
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
    const source = findPos?.source ?? findSource;
    const list = source === 'script' ? scriptMatches : notesMatches;
    const idx = Math.min(findPos?.source === source ? findPos.index : matchIndex, list.length - 1);
    const at = list[idx];
    if (at === undefined) return;
    const text = source === 'script' ? story.script : story.notes;
    const next = text.slice(0, at) + replaceQuery + text.slice(at + findQuery.length);
    writeText(source, next);
    requestAnimationFrame(() => {
      const found = allMatches(next, findQuery, matchCase, wholeWord);
      const following = found.find((pos) => pos >= at + replaceQuery.length) ?? found[0];
      if (following === undefined) {
        setFindPos(null);
        return;
      }
      const fi = found.indexOf(following);
      setFindPos({ source, index: fi });
      setMatchIndex(fi);
      jumpToPosition(source, following, findQuery.length);
    });
  }

  function replaceAllMatches() {
    if (!findQuery) return;
    const makeRe = () =>
      new RegExp(
        wholeWord ? `\\b${escapeRegExp(findQuery)}\\b` : escapeRegExp(findQuery),
        matchCase ? 'g' : 'gi'
      );
    const scriptCount = story.script.match(makeRe())?.length ?? 0;
    const notesCount = story.notes.match(makeRe())?.length ?? 0;
    if (scriptCount)
      writeText(
        'script',
        story.script.replace(makeRe(), () => replaceQuery)
      );
    if (notesCount)
      writeText(
        'notes',
        story.notes.replace(makeRe(), () => replaceQuery)
      );
    setMatchIndex(0);
    setFindPos(null);
    say(
      `Replaced ${scriptCount + notesCount} ${scriptCount + notesCount === 1 ? 'match' : 'matches'} across script and notes`,
      'Check'
    );
  }

  function checkNow() {
    setLinted({ script: story.script, notes: story.notes });
  }

  function applyIssueFix(issue: LintIssue) {
    const current = issue.source === 'script' ? story.script : story.notes;
    const snapshot = issue.source === 'script' ? linted.script : linted.notes;
    if (current !== snapshot || current.slice(issue.start, issue.end) !== issue.match) {
      checkNow();
      say('Issues refreshed \u2014 apply the fix again', 'RefreshCw');
      return;
    }
    writeText(issue.source, current.slice(0, issue.start) + issue.fixText + current.slice(issue.end));
  }

  function fixTypographyAll() {
    const fix = (text: string) =>
      curlQuotes(text.replace(/\.\.\./g, '\u2026'))
        .split('\n')
        .map((line) => (/^\s*---\s*$/.test(line) ? line : line.replace(/--/g, '\u2014')))
        .join('\n');
    const script = fix(story.script);
    const notes = fix(story.notes);
    if (script === story.script && notes === story.notes) {
      say('Typography already clean', 'Check');
      return;
    }
    if (script !== story.script) writeText('script', script);
    if (notes !== story.notes) writeText('notes', notes);
    say('Smart typography applied', 'Check');
  }

  function typewriterKeyUp(e: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (!typewriter) return;
    const el = e.currentTarget;
    const line = el.value.slice(0, el.selectionStart ?? 0).split('\n').length - 1;
    const lh = lineHeightOf(el);
    const caretTop = 12 + line * lh - el.scrollTop;
    el.scrollTop += caretTop - el.clientHeight / 2 + lh / 2;
  }

  function editorScroll(e: ReactUIEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    const max = el.scrollHeight - el.clientHeight;
    setScrollPct(max > 0 ? Math.round((el.scrollTop / max) * 100) : 100);
    const backdrop = el.id === 'alpha-script' ? scriptBackdropRef.current : notesBackdropRef.current;
    if (backdrop) backdrop.style.transform = `translate(${-el.scrollLeft}px, ${-el.scrollTop}px)`;
    const source = el.id === 'alpha-script' ? 'script' : 'notes';
    if (slash && slash.source === source) {
      const at = caretCoords(el, slash.start);
      setSlash({
        ...slash,
        x: Math.max(8, Math.min(at.x, window.innerWidth - 250)),
        y: at.y + lineHeightOf(el) * 1.35,
      });
    }
    if (selBar && selBar.source === source) {
      const at = caretCoords(el, selBar.offset);
      const rect = el.getBoundingClientRect();
      const below = at.y < rect.top + 90;
      setSelBar({
        ...selBar,
        x: Math.max(8, Math.min(at.x, window.innerWidth - 280)),
        y: below ? at.y + lineHeightOf(el) + 12 : at.y - 10,
        below,
      });
    }
  }

  const zoomIn = () => setZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 10) / 10));
  const zoomOut = () => setZoom((z) => Math.max(0.6, Math.round((z - 0.1) * 10) / 10));

  function placeSlash(source: 'script' | 'notes', start: number, filter: string, index: number) {
    const el = source === 'script' ? scriptRef.current : notesRef.current;
    if (!el) return;
    const at = caretCoords(el, start);
    setSlash({
      source,
      start,
      filter,
      index,
      x: Math.max(8, Math.min(at.x, window.innerWidth - 250)),
      y: at.y + lineHeightOf(el) * 1.35,
    });
  }

  function placeSelBar(source: 'script' | 'notes', offset: number) {
    const el = source === 'script' ? scriptRef.current : notesRef.current;
    if (!el) return;
    const at = caretCoords(el, offset);
    const rect = el.getBoundingClientRect();
    const below = at.y < rect.top + 90;
    setSelBar({
      source,
      offset,
      x: Math.max(8, Math.min(at.x, window.innerWidth - 280)),
      y: below ? at.y + lineHeightOf(el) + 12 : at.y - 10,
      below,
    });
  }

  function updateSelBar(source: 'script' | 'notes', el: HTMLTextAreaElement) {
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? start;
    if (start === end) {
      setSelBar(null);
      return;
    }
    placeSelBar(source, start);
  }

  function afterEdit(source: 'script' | 'notes') {
    setSelBar(null);
    const el = source === 'script' ? scriptRef.current : notesRef.current;
    if (!el) return;
    const caret = el.selectionStart ?? 0;
    const m = el.value.slice(0, caret).match(/(?:^|\s)\/([\w-]*)$/);
    if (!m) {
      if (slash?.source === source) setSlash(null);
      return;
    }
    placeSlash(source, caret - m[1].length - 1, m[1], 0);
  }

  function currentRange(target: EditorTarget): [number, number] {
    const el = target.ref.current;
    const start = el?.selectionStart ?? 0;
    return [start, el?.selectionEnd ?? start];
  }

  function replaceRange(
    target: EditorTarget,
    start: number,
    end: number,
    text: string,
    selStart?: number,
    selEnd?: number
  ) {
    const value = target.get();
    target.set(value.slice(0, start) + text + value.slice(end));
    const s = selStart ?? start + text.length;
    restoreSelection(target, s, selEnd ?? s);
  }

  function insertLinkAt(target: EditorTarget, start: number, end: number) {
    const value = target.get();
    const selected = value.slice(start, end);
    const label = selected.trim() ? selected : 'link text';
    const url = 'https://example.com';
    replaceRange(
      target,
      start,
      end,
      `[${label}](${url})`,
      start + label.length + 3,
      start + label.length + 3 + url.length
    );
  }

  function insertTableAt(target: EditorTarget, start: number, end: number) {
    const table = '\n| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n|  |  |  |\n';
    replaceRange(target, start, end, table, start + 3, start + 11);
  }

  function insertContentsAt(target: EditorTarget, source: 'script' | 'notes', start: number, end: number) {
    const text = source === 'script' ? story.script : story.notes;
    const entries: string[] = [];
    text.split('\n').forEach((line, i) => {
      if (source === 'script') {
        if (SCENE_HEADING.test(line.trim())) entries.push(`- ${line.trim()} (line ${i + 1})`);
      } else {
        const m = line.match(/^#{1,6}\s+(.*)$/);
        if (m) {
          const slug = m[1]
            .toLowerCase()
            .replace(/[^\w\s-]/g, '')
            .trim()
            .replace(/\s+/g, '-');
          entries.push(`- [${m[1].trim()}](#${slug}) (line ${i + 1})`);
        }
      }
    });
    if (!entries.length) {
      say(
        source === 'script'
          ? 'No scene headings to list yet'
          : 'No headings to list yet — add a # heading first',
        'Info'
      );
      return;
    }
    const block = `${source === 'script' ? 'Contents' : '## Contents'}\n\n${entries.join('\n')}`;
    replaceRange(target, start, end, block);
  }

  type SlashItem = {
    label: string;
    hint: string;
    icon: string;
    run: (target: EditorTarget, start: number, end: number) => void;
  };

  function prefixRun(prefix: string): SlashItem['run'] {
    return (target, start, end) => replaceRange(target, start, end, prefix);
  }

  function slashItems(source: 'script' | 'notes'): SlashItem[] {
    if (source === 'script') {
      return [
        { label: 'Scene heading', hint: 'INT. / EXT.', icon: 'Clapperboard', run: prefixRun('INT. ') },
        { label: 'Transition', hint: 'CUT TO:', icon: 'CornerDownRight', run: prefixRun('CUT TO:') },
        {
          label: 'Dialogue block',
          hint: 'CHARACTER + line',
          icon: 'MessageSquare',
          run: (target, start, end) =>
            replaceRange(target, start, end, '\nCHARACTER\n', start + 11, start + 11),
        },
        {
          label: 'Center line',
          hint: 'Salient text',
          icon: 'AlignHorizontalJustifyCenter',
          run: (target, start, end) => {
            const value = target.get();
            const without = value.slice(0, start) + value.slice(end);
            const lineStart = without.lastIndexOf('\n', start - 1) + 1;
            const nl = without.indexOf('\n', start);
            const lineEnd = nl < 0 ? without.length : nl;
            const wrapped = toggleCenterLines([without.slice(lineStart, lineEnd)])[0];
            replaceRange(target, lineStart, lineEnd, wrapped, lineStart + wrapped.length);
          },
        },
        {
          label: 'Insert link',
          hint: '[label](url)',
          icon: 'Link2',
          run: (target, s, e) => insertLinkAt(target, s, e),
        },
        {
          label: 'Contents',
          hint: 'Scene list',
          icon: 'ListTree',
          run: (target, s, e) => insertContentsAt(target, 'script', s, e),
        },
      ];
    }
    return [
      { label: 'Heading 1', hint: '#', icon: 'Heading1', run: prefixRun('# ') },
      { label: 'Heading 2', hint: '##', icon: 'Heading2', run: prefixRun('## ') },
      { label: 'Heading 3', hint: '###', icon: 'Heading3', run: prefixRun('### ') },
      { label: 'Text', hint: 'Plain line', icon: 'Type', run: prefixRun('') },
      { label: 'Bullet list', hint: '- item', icon: 'List', run: prefixRun('- ') },
      { label: 'Numbered list', hint: '1. item', icon: 'ListOrdered', run: prefixRun('1. ') },
      { label: 'Task list', hint: '- [ ] item', icon: 'ListTodo', run: prefixRun('- [ ] ') },
      { label: 'Quote', hint: '> quote', icon: 'Quote', run: prefixRun('> ') },
      {
        label: 'Code block',
        hint: '```',
        icon: 'Code',
        run: (target, s, e) => replaceRange(target, s, e, '```\n\n```', s + 4, s + 4),
      },
      { label: 'Divider', hint: '---', icon: 'Minus', run: prefixRun('---\n') },
      {
        label: 'Insert link',
        hint: '[label](url)',
        icon: 'Link2',
        run: (target, s, e) => insertLinkAt(target, s, e),
      },
      {
        label: 'Insert table',
        hint: 'Markdown',
        icon: 'Table',
        run: (target, s, e) => insertTableAt(target, s, e),
      },
      {
        label: 'Contents',
        hint: 'From headings',
        icon: 'ListTree',
        run: (target, s, e) => insertContentsAt(target, 'notes', s, e),
      },
    ];
  }

  function filteredSlash(source: 'script' | 'notes', filter: string) {
    const f = filter.toLowerCase();
    return slashItems(source).filter((item) => item.label.toLowerCase().includes(f));
  }

  function applySlashItem(item: SlashItem) {
    if (!slash) return;
    const target = slash.source === 'script' ? scriptTarget() : notesTarget();
    const el = target.ref.current;
    const end = el?.selectionStart ?? slash.start;
    const { start } = slash;
    setSlash(null);
    item.run(target, start, end);
  }

  function renderSlashMenu(source: 'script' | 'notes') {
    if (!slash || slash.source !== source) return null;
    const active = slash;
    const items = filteredSlash(source, active.filter);
    const current = Math.min(active.index, Math.max(0, items.length - 1));
    return (
      <div
        className={s.slashMenu}
        style={{ left: active.x, top: active.y }}
        role="listbox"
        aria-label="Insert"
      >
        <div className={s.slashMenuHead}>Blocks</div>
        {items.length ? (
          items.map((item, i) => (
            <button
              key={item.label}
              type="button"
              role="option"
              aria-selected={i === current}
              className={s.slashItem}
              data-active={i === current}
              ref={(el) => {
                if (el && i === current) {
                  const parent = el.parentElement;
                  if (parent)
                    parent.scrollTop = Math.max(
                      0,
                      el.offsetTop - parent.clientHeight / 2 + el.clientHeight / 2
                    );
                }
              }}
              onMouseEnter={() => setSlash({ ...active, index: i })}
              onMouseDown={(e) => {
                e.preventDefault();
                applySlashItem(item);
              }}
            >
              <span className={s.slashIcon} aria-hidden="true">
                <Icon name={item.icon} size={16} />
              </span>
              <span className={s.slashContent}>
                <span className={s.slashLabel}>{item.label}</span>
                <span className={s.slashHint}>{item.hint}</span>
              </span>
            </button>
          ))
        ) : (
          <p className={s.slashEmpty}>No matches</p>
        )}
      </div>
    );
  }

  function renderSelBar(source: 'script' | 'notes') {
    if (!selBar || selBar.source !== source) return null;
    const target = source === 'script' ? scriptTarget() : notesTarget();
    const press = (action: () => void) => (e: ReactMouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      action();
    };
    const tools: {
      label: string;
      icon: string;
      letter?: string;
      letterClass?: string;
      action: () => void;
    }[] = [
      {
        label: 'Bold',
        icon: 'Bold',
        letter: 'B',
        letterClass: s.letterB,
        action: () => wrapSelection(target, '**'),
      },
      {
        label: 'Italic',
        icon: 'Italic',
        letter: 'I',
        letterClass: s.letterI,
        action: () => wrapSelection(target, '*'),
      },
      {
        label: 'Underline',
        icon: 'Underline',
        letter: 'U',
        letterClass: s.letterU,
        action: () => wrapSelection(target, '_'),
      },
      {
        label: 'Strikethrough',
        icon: 'Strikethrough',
        letter: 'S',
        letterClass: s.letterS,
        action: () => wrapSelection(target, '~~'),
      },
    ];
    tools.push({ label: 'Inline code', icon: 'Code', action: () => wrapSelection(target, '`') });
    tools.push({
      label: 'Insert link',
      icon: 'Link2',
      action: () => {
        const [a, b] = currentRange(target);
        insertLinkAt(target, a, b);
      },
    });
    tools.push({ label: 'Add comment', icon: 'MessageSquare', action: () => startComment(source) });
    tools.push({
      label: 'Highlight',
      icon: 'Highlighter',
      letter: 'H',
      letterClass: s.letterH,
      action: () => wrapSelection(target, '=='),
    });
    tools.push({
      label: 'Clear formatting',
      icon: 'Eraser',
      action: () => applyLines(target, clearFormattingLines),
    });
    return (
      <div
        className={s.selBar}
        style={{
          left: selBar.x,
          top: selBar.y,
          transform: selBar.below ? 'none' : 'translateY(-100%)',
        }}
        aria-label="Selection tools"
      >
        {tools.map((tool) => (
          <button
            key={tool.label}
            type="button"
            className={s.selBarBtn}
            aria-label={tool.label}
            title={tool.label}
            onMouseDown={press(tool.action)}
          >
            {tool.letter ? (
              <span className={tool.letterClass} aria-hidden="true">
                {tool.letter}
              </span>
            ) : (
              <Icon name={tool.icon} size={15} />
            )}
          </button>
        ))}
      </div>
    );
  }

  function writeComments(next: StoryComment[]) {
    writeEdit((st) => {
      st.comments = next;
    });
  }

  function startComment(source: 'script' | 'notes') {
    const target = source === 'script' ? scriptTarget() : notesTarget();
    const el = target.ref.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? start;
    if (start === end) {
      say('Select some text first, then add a comment', 'Info');
      return;
    }
    const text = target.get();
    const quote = text.slice(start, end).trim().slice(0, 280);
    const line = text.slice(0, start).split('\n').length - 1;
    const at = caretCoords(el, start);
    setSelBar(null);
    setComposing({
      source,
      quote,
      line,
      x: Math.max(8, Math.min(at.x, window.innerWidth - 296)),
      y: at.y + lineHeightOf(el) + 10,
    });
    setCommentDraft('');
  }

  function submitComment() {
    if (!composing) return;
    const body = commentDraft.trim();
    if (!body) return;
    writeComments([
      ...comments,
      {
        id: uid(),
        source: composing.source,
        quote: composing.quote,
        line: composing.line,
        body,
        resolved: false,
        createdAt: Date.now(),
      },
    ]);
    setComposing(null);
    setCommentDraft('');
    say('Comment added', 'Check');
  }

  function toggleResolved(id: string) {
    writeComments(comments.map((c) => (c.id === id ? { ...c, resolved: !c.resolved } : c)));
  }

  function deleteComment(id: string) {
    writeComments(comments.filter((c) => c.id !== id));
  }

  function jumpToComment(comment: StoryComment) {
    const text = comment.source === 'script' ? story.script : story.notes;
    const at = text.indexOf(comment.quote);
    if (at >= 0) {
      jumpToPosition(comment.source, at, comment.quote.length);
      return;
    }
    const lines = text.split('\n');
    const line = Math.max(0, Math.min(comment.line, lines.length - 1));
    const start = lines.slice(0, line).reduce((sum, l) => sum + l.length + 1, 0);
    jumpToPosition(comment.source, start, Math.min(comment.quote.length, lines[line]?.length ?? 0));
  }

  function takeSnapshot() {
    const at = Date.now();
    const name = snapName.trim() || `Snapshot ${new Date(at).toLocaleString()}`;
    setSnapshots((prev) => [{ id: uid(), name, at, script: story.script, notes: story.notes }, ...prev]);
    setSnapName('');
    say('Snapshot saved', 'Camera');
  }

  function restoreSnapshot(snap: WriterSnapshot) {
    writeText('script', snap.script);
    writeText('notes', snap.notes);
    say(`Restored “${snap.name}”`, 'RotateCcw');
  }

  function deleteSnapshot(id: string) {
    setSnapshots((prev) => prev.filter((s) => s.id !== id));
  }

  function renderComposer() {
    if (!composing) return null;
    return (
      <div className={s.composer} style={{ left: composing.x, top: composing.y }} aria-label="Add comment">
        <p className={s.composerQuote}>“{composing.quote}”</p>
        <textarea
          className={s.composerInput}
          value={commentDraft}
          onChange={(e) => setCommentDraft(e.target.value)}
          placeholder="Write a comment…"
          aria-label="Comment text"
          autoFocus
          rows={3}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              submitComment();
            } else if (e.key === 'Escape') {
              setComposing(null);
            }
          }}
        />
        <div className={s.composerActions}>
          <button
            type="button"
            className={s.findAction}
            disabled={!commentDraft.trim()}
            onClick={submitComment}
          >
            Add comment
          </button>
          <button type="button" className={s.findAction} onClick={() => setComposing(null)}>
            Cancel
          </button>
          <span className={s.composerHint}>Ctrl+Enter to add</span>
        </div>
      </div>
    );
  }

  function sceneBlockRange(index: number): [number, number] {
    const lines = story.script.split('\n');
    const start = scriptScenes[index].line;
    const end = index + 1 < scriptScenes.length ? scriptScenes[index + 1].line : lines.length;
    return [start, end];
  }

  function moveScene(index: number, dir: -1 | 1) {
    const other = index + dir;
    if (other < 0 || other >= scriptScenes.length) return;
    const lines = story.script.split('\n');
    const lo = Math.min(index, other);
    const [aStart, aEnd] = sceneBlockRange(lo);
    const [bStart, bEnd] = sceneBlockRange(lo + 1);
    const next = [
      ...lines.slice(0, aStart),
      ...lines.slice(bStart, bEnd),
      ...lines.slice(aStart, aEnd),
      ...lines.slice(bEnd),
    ].join('\n');
    writeText('script', next);
  }

  function duplicateScene(index: number) {
    const lines = story.script.split('\n');
    const [start, end] = sceneBlockRange(index);
    const block = lines.slice(start, end);
    writeText('script', [...lines.slice(0, end), ...block, ...lines.slice(end)].join('\n'));
    say('Scene duplicated', 'Copy');
  }

  function jumpScene(dir: -1 | 1) {
    const el = scriptRef.current;
    if (!el || !scriptScenes.length) return;
    const cursor = el.value.slice(0, el.selectionStart ?? 0).split('\n').length - 1;
    const target =
      dir === -1
        ? [...scriptScenes].reverse().find((s) => s.line < cursor)
        : scriptScenes.find((s) => s.line > cursor);
    if (target) jumpToScriptScene(target.line);
  }

  function downloadText(filename: string, text: string) {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function fileBaseName() {
    return (project.name || 'project').replace(/[^\w-]+/g, '_');
  }

  async function copyText(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      say(`${label} copied to clipboard`, 'Check');
    } catch {
      say('Copy failed — your browser blocked clipboard access', 'Info');
    }
  }

  function beginImport(target: 'script' | 'notes') {
    setImportTarget(target);
    importRef.current?.click();
  }

  async function onImportFile(e: ReactChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      writeText(importTarget, text);
      say(`${importTarget === 'script' ? 'Script' : 'Notes'} imported from ${file.name}`, 'Check');
    } catch {
      say('Could not read that file', 'Info');
    }
  }

  function jumpToTask(line: number) {
    const lines = story.notes.split('\n');
    const start = lines.slice(0, line).reduce((sum, l) => sum + l.length + 1, 0);
    jumpToPosition('notes', start, lines[line]?.trim().length ?? 0);
  }

  function moveTask(index: number, dir: -1 | 1) {
    const other = index + dir;
    if (other < 0 || other >= tasks.length) return;
    const lines = story.notes.split('\n');
    const a = tasks[index].line;
    const b = tasks[other].line;
    [lines[a], lines[b]] = [lines[b], lines[a]];
    writeText('notes', lines.join('\n'));
  }

  function renderInline(text: string, multiline = false, ghostMarkers = false): ReactNode {
    const parts: ReactNode[] = [];
    const dot = multiline ? '[\\s\\S]' : '.';
    const pattern = new RegExp(
      `\\*\\*(${dot}+?)\\*\\*|\\*(${dot}+?)\\*|~~(${dot}+?)~~|\`([^\`]+)\`|_([^_]+)_|==(${dot}+?)==`,
      'g'
    );
    let last = 0;
    let k = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text))) {
      if (m[5] !== undefined && m.index > 0 && /\w/.test(text[m.index - 1])) {
        parts.push(text.slice(last, m.index + 1));
        last = m.index + 1;
        pattern.lastIndex = m.index + 1;
        continue;
      }
      if (m.index > last) parts.push(text.slice(last, m.index));
      const gi =
        m[1] !== undefined
          ? 1
          : m[2] !== undefined
            ? 2
            : m[3] !== undefined
              ? 3
              : m[4] !== undefined
                ? 4
                : m[5] !== undefined
                  ? 5
                  : 6;
      const content = m[gi];
      let node: ReactNode;
      if (gi === 1) node = <strong>{content}</strong>;
      else if (gi === 2) node = <em>{content}</em>;
      else if (gi === 3) node = <s>{content}</s>;
      else if (gi === 4) node = <code className={s.pvCodeSpan}>{content}</code>;
      else if (gi === 5) node = <u>{content}</u>;
      else node = <mark className={s.pvHighlight}>{content}</mark>;
      if (ghostMarkers) {
        const openLen = (m[0].length - content.length) / 2;
        parts.push(
          <span key={k++} className={s.invisibleMark}>
            {m[0].slice(0, openLen)}
          </span>
        );
        parts.push(<span key={k++}>{node}</span>);
        parts.push(
          <span key={k++} className={s.invisibleMark}>
            {m[0].slice(-openLen)}
          </span>
        );
      } else {
        parts.push(<span key={k++}>{node}</span>);
      }
      last = m.index + m[0].length;
    }
    if (last < text.length) parts.push(text.slice(last));
    return parts.length ? parts : text;
  }

  function renderRichText(text: string, source?: 'script' | 'notes'): ReactNode {
    if (!source) return renderInline(text, true, true);
    type Seg = { start: number; end: number; cls?: string };
    const spans: Seg[] = [];
    for (const issue of issues) {
      if (issue.source !== source) continue;
      spans.push({
        start: issue.start,
        end: issue.end,
        cls:
          issue.severity === 'error'
            ? s.issueFlagError
            : issue.severity === 'warning'
              ? s.issueFlagWarning
              : s.issueFlagInfo,
      });
    }
    const matches = source === 'script' ? scriptMatches : notesMatches;
    const currentAt =
      findPos && findPos.source === source
        ? matches[findPos.index]
        : findSource === source
          ? matches[matchIndex]
          : undefined;
    if (findQuery)
      for (const at of matches)
        spans.push({
          start: at,
          end: at + findQuery.length,
          cls: at === currentAt ? s.searchHlCurrent : s.searchHl,
        });
    if (!spans.length) return renderInline(text, true, true);
    spans.sort((a, b) => a.start - b.start || b.end - a.end);
    const nodes: ReactNode[] = [];
    let cursor = 0;
    let key = 0;
    for (const span of spans) {
      if (span.start < cursor || span.end <= span.start) continue;
      if (span.start > cursor)
        nodes.push(<span key={key++}>{renderInline(text.slice(cursor, span.start), true, true)}</span>);
      nodes.push(
        <span key={key++} className={span.cls}>
          {renderInline(text.slice(span.start, Math.min(span.end, text.length)), true, true)}
        </span>
      );
      cursor = Math.min(span.end, text.length);
    }
    if (cursor < text.length)
      nodes.push(<span key={key++}>{renderInline(text.slice(cursor), true, true)}</span>);
    return nodes;
  }

  function renderScriptPreview() {
    const kindClass: Record<string, string> = {
      scene: s.pvScene,
      center: s.pvCenter,
      transition: s.pvTransition,
      cue: s.pvCue,
      paren: s.pvParen,
      dialogue: s.pvDialogue,
      action: s.pvAction,
    };
    return (
      <div className={s.previewPage} aria-label="Script preview">
        {classifyScriptLines(story.script).map((l, i) => {
          if (l.kind === 'blank') return <div key={i} className={s.pvBlank} />;
          if (l.kind === 'divider') return <div key={i} className={s.pvDivider} />;
          return (
            <div key={i} className={kindClass[l.kind]}>
              {renderInline(l.text)}
            </div>
          );
        })}
      </div>
    );
  }

  function renderNotesPreview() {
    return (
      <div className={s.previewPage} aria-label="Planning preview">
        {classifyNotesLines(story.notes).map((l, i) => {
          if (l.kind === 'fence') return null;
          if (l.kind === 'blank') return <div key={i} className={s.pvBlank} />;
          if (l.kind === 'divider') return <div key={i} className={s.pvDivider} />;
          if (l.kind === 'heading')
            return (
              <div
                key={i}
                className={`${s.pvHeading} ${l.level === 1 ? s.pvH1 : l.level === 2 ? s.pvH2 : s.pvH3}`}
              >
                {renderInline(l.text)}
              </div>
            );
          if (l.kind === 'center')
            return (
              <div key={i} className={s.pvCenter}>
                {renderInline(l.text)}
              </div>
            );
          if (l.kind === 'task')
            return (
              <div key={i} className={s.pvRow}>
                <button
                  type="button"
                  className={s.pvCheck}
                  aria-pressed={!!l.done}
                  aria-label={l.done ? 'Mark incomplete' : 'Mark complete'}
                  onClick={() => toggleTask(i, !!l.done)}
                >
                  {l.done && <Icon name="Check" size={12} />}
                </button>
                <span className={l.done ? s.pvTaskDone : undefined}>{renderInline(l.text)}</span>
              </div>
            );
          if (l.kind === 'bullet' || l.kind === 'numbered')
            return (
              <div key={i} className={s.pvRow}>
                <span className={s.pvMark} aria-hidden="true">
                  {l.kind === 'bullet' ? '•' : l.marker}
                </span>
                <span>{renderInline(l.text)}</span>
              </div>
            );
          if (l.kind === 'quote')
            return (
              <div key={i} className={s.pvQuote}>
                {renderInline(l.text)}
              </div>
            );
          if (l.kind === 'code')
            return (
              <div key={i} className={s.pvCode}>
                {l.text}
              </div>
            );
          if (l.kind === 'table')
            return (
              <div key={i} className={s.pvTableLine}>
                {l.text}
              </div>
            );
          return (
            <p key={i} className={s.pvPara}>
              {renderInline(l.text)}
            </p>
          );
        })}
      </div>
    );
  }

  function renderFindBar() {
    if (!findOpen) return null;
    const findLabel = findSource === 'script' ? 'Find in script' : 'Find in notes';
    const findOrdinal = findPos
      ? findPos.source === 'script'
        ? findPos.index
        : scriptMatches.length + findPos.index
      : findSource === 'script'
        ? matchIndex
        : scriptMatches.length + matchIndex;
    return (
      <div className={s.findBar} role="search" aria-label={findLabel}>
        <input
          ref={findRef}
          aria-label={findLabel}
          placeholder={findLabel}
          value={findQuery}
          autoFocus
          onChange={(e) => changeFindQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              jumpToMatch(e.shiftKey ? -1 : 1);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setFindOpen(false);
              (findSource === 'script' ? scriptRef : notesRef).current?.focus();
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
        <button
          type="button"
          className={s.findAction}
          aria-pressed={wholeWord}
          title="Whole word"
          onClick={() => {
            setWholeWord((v) => !v);
            setMatchIndex(0);
            setFindPos(null);
          }}
        >
          Whole word
        </button>
        <span className={s.findCount} role="status">
          {findQuery
            ? totalMatches
              ? `${Math.min(findOrdinal, totalMatches - 1) + 1} / ${totalMatches}`
              : 'No matches'
            : ''}
        </span>
        <button
          type="button"
          className={s.iconBtn}
          aria-label="Previous match"
          title="Previous match"
          disabled={!totalMatches}
          onClick={() => jumpToMatch(-1)}
        >
          <Icon name="ChevronUp" size={15} />
        </button>
        <button
          type="button"
          className={s.iconBtn}
          aria-label="Next match"
          title="Next match"
          disabled={!totalMatches}
          onClick={() => jumpToMatch(1)}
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
            (findSource === 'script' ? scriptRef : notesRef).current?.focus();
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
                (findSource === 'script' ? scriptRef : notesRef).current?.focus();
              }
            }}
          />
          <button
            type="button"
            className={s.findAction}
            aria-label="Replace"
            title="Replace"
            disabled={!totalMatches}
            onClick={replaceMatch}
          >
            Replace
          </button>
          <button
            type="button"
            className={s.findAction}
            aria-label="Replace all"
            title="Replace all"
            disabled={!totalMatches}
            onClick={replaceAllMatches}
          >
            Replace all
          </button>
        </div>
      </div>
    );
  }

  useEffect(() => {
    if (!sprint) return;
    const id = setInterval(() => {
      const tNow = Date.now();
      setSprintNow(tNow);
      const addedNow = Math.max(0, countsRef.current.words + countsRef.current.notes - sprint.baseline);
      if (sprint.goal > 0 && addedNow >= sprint.goal) {
        say(`Sprint goal reached — ${addedNow} words written`, 'Target');
        setSprint(null);
      } else if (tNow >= sprint.endsAt) {
        say(`Sprint complete — ${addedNow} words written`, 'Timer');
        setSprint(null);
      }
    }, 500);
    return () => clearInterval(id);
  }, [sprint]);

  function startSprint() {
    setSprintPaused(null);
    setSprint({
      endsAt: Date.now() + sprintMin * 60000,
      baseline: countsRef.current.words + countsRef.current.notes,
      durationMin: sprintMin,
      goal: sprintGoal,
    });
    setSprintNow(Date.now());
    say(`Sprint started — ${sprintMin} minutes${sprintGoal > 0 ? `, ${sprintGoal}-word goal` : ''}`, 'Timer');
  }

  function pauseSprint() {
    if (!sprint) return;
    setSprintPaused({
      remainingMs: Math.max(0, sprint.endsAt - Date.now()),
      baseline: sprint.baseline,
      durationMin: sprint.durationMin,
      goal: sprint.goal,
    });
    setSprint(null);
  }

  function resumeSprint() {
    if (!sprintPaused) return;
    setSprint({
      endsAt: Date.now() + sprintPaused.remainingMs,
      baseline: sprintPaused.baseline,
      durationMin: sprintPaused.durationMin,
      goal: sprintPaused.goal,
    });
    setSprintPaused(null);
    setSprintNow(Date.now());
  }

  function stopSprint() {
    const active = sprint ?? sprintPaused;
    if (!active) return;
    const added = Math.max(0, countsRef.current.words + countsRef.current.notes - active.baseline);
    say(`Sprint ended — ${added} words written`, 'Timer');
    setSprint(null);
    setSprintPaused(null);
  }

  function formatClock(ms: number) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, '0')}`;
  }

  function formatSessionClock(ms: number) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const sec = totalSec % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
      : `${m}:${String(sec).padStart(2, '0')}`;
  }

  function renderSprint() {
    const active = sprint ?? sprintPaused;
    if (!active) {
      return (
        <span className={s.sprintCtl}>
          <select
            className={s.sprintSelect}
            value={sprintMin}
            onChange={(e) => setSprintMin(Number(e.target.value))}
            aria-label="Sprint minutes"
          >
            {[5, 10, 15, 25, 50].map((m) => (
              <option key={m} value={m}>
                {m}m
              </option>
            ))}
          </select>
          <select
            className={s.sprintSelect}
            value={sprintGoal}
            onChange={(e) => setSprintGoal(Number(e.target.value))}
            aria-label="Sprint word goal"
          >
            <option value={0}>No goal</option>
            {[100, 250, 500, 1000, 2000].map((g) => (
              <option key={g} value={g}>
                {g} words
              </option>
            ))}
          </select>
          <button
            type="button"
            className={s.iconBtn}
            aria-label="Start writing sprint"
            title="Start writing sprint"
            onClick={startSprint}
          >
            <Icon name="Play" size={13} />
          </button>
        </span>
      );
    }
    const remaining = sprint ? sprint.endsAt - sprintNow : (sprintPaused?.remainingMs ?? 0);
    const added = Math.max(0, stats.words + notesWords - active.baseline);
    return (
      <span className={s.sprintCtl}>
        <Icon name="Timer" size={13} />
        <span className={s.sprintTime} aria-label="Sprint time remaining">
          {formatClock(remaining)}
        </span>
        <span className={s.sprintWords}>
          +{added}
          {active.goal > 0 ? ` / ${active.goal}` : ''} words
        </span>
        <button
          type="button"
          className={s.iconBtn}
          aria-label={sprint ? 'Pause sprint' : 'Resume sprint'}
          title={sprint ? 'Pause sprint' : 'Resume sprint'}
          onClick={sprint ? pauseSprint : resumeSprint}
        >
          <Icon name={sprint ? 'Pause' : 'Play'} size={13} />
        </button>
        <button
          type="button"
          className={s.iconBtn}
          aria-label="Stop sprint"
          title="Stop sprint"
          onClick={stopSprint}
        >
          <Icon name="Square" size={13} />
        </button>
      </span>
    );
  }

  function escapePrintHtml(text: string) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function printInline(text: string) {
    return escapePrintHtml(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/~~(.+?)~~/g, '<s>$1</s>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/_([^_]+)_/g, (m, g1, offset, str) =>
        offset > 0 && /\w/.test(str[offset - 1]) ? m : `<u>${g1}</u>`
      )
      .replace(/==(.+?)==/g, '<mark>$1</mark>');
  }

  function openPrintWindow(title: string, css: string, body: string) {
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapePrintHtml(title)}</title><style>${css}</style></head><body>${body}<script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 80); });</script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) {
      say('Allow popups to print', 'Info');
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.focus();
  }

  function scriptPrintBody(inlineStyles = false): string {
    const kindClass: Record<string, string> = {
      scene: 'scene',
      center: 'center',
      transition: 'transition',
      cue: 'cue',
      paren: 'paren',
      dialogue: 'dialogue',
      action: 'action',
    };
    const kindStyle: Record<string, string> = {
      scene: 'font-weight:bold;text-transform:uppercase;margin:20px 0 10px;',
      center: 'text-align:center;font-weight:bold;margin:10px 0;',
      transition: 'text-align:right;text-transform:uppercase;margin:12px 0;',
      cue: 'width:62%;margin:14px auto 0;text-align:center;font-weight:bold;text-transform:uppercase;',
      paren: 'width:52%;margin:0 auto 4px;',
      dialogue: 'width:64%;margin:0 auto 9px;',
      action: 'margin:0 0 9px;',
    };
    return classifyScriptLines(story.script)
      .map((l) => {
        if (l.kind === 'blank')
          return inlineStyles ? '<div style="height:12px"></div>' : '<div class="blank"></div>';
        if (l.kind === 'divider')
          return inlineStyles
            ? '<div style="border-top:1px solid #999;margin:14px auto"></div>'
            : '<div class="divider"></div>';
        return inlineStyles
          ? `<div style="${kindStyle[l.kind]}">${printInline(l.text)}</div>`
          : `<div class="${kindClass[l.kind]}">${printInline(l.text)}</div>`;
      })
      .join('\n');
  }

  function printScript() {
    openPrintWindow(project.name || 'Script', SCRIPT_PRINT_CSS, scriptPrintBody());
  }

  async function copyFormattedScript() {
    try {
      const html = `<div style="font-family:'Courier New',Courier,monospace;font-size:12pt;line-height:1.5;color:#000">${scriptPrintBody(true)}</div>`;
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([story.script], { type: 'text/plain' }),
        }),
      ]);
      say('Formatted script copied — paste anywhere', 'Check');
    } catch {
      say('Copy failed — your browser blocked formatted copy', 'Info');
    }
  }

  function notesPrintBody(): string {
    return classifyNotesLines(story.notes)
      .map((l) => {
        if (l.kind === 'blank' || l.kind === 'fence') return '<div class="blank"></div>';
        if (l.kind === 'divider') return '<div class="divider"></div>';
        if (l.kind === 'heading') {
          const level = Math.min(l.level, 3);
          return `<h${level}>${printInline(l.text)}</h${level}>`;
        }
        if (l.kind === 'center') return `<div class="center">${printInline(l.text)}</div>`;
        if (l.kind === 'task')
          return `<div class="row">${l.done ? '☑' : '☐'} <span class="${l.done ? 'done' : ''}">${printInline(l.text)}</span></div>`;
        if (l.kind === 'bullet')
          return `<div class="row"><span class="mark">•</span> ${printInline(l.text)}</div>`;
        if (l.kind === 'numbered')
          return `<div class="row"><span class="mark">${escapePrintHtml(l.marker ?? '')}</span> ${printInline(l.text)}</div>`;
        if (l.kind === 'quote') return `<div class="quote">${printInline(l.text)}</div>`;
        if (l.kind === 'code') return `<pre>${escapePrintHtml(l.text)}</pre>`;
        if (l.kind === 'table') return `<div class="table">${escapePrintHtml(l.text)}</div>`;
        return `<p>${printInline(l.text)}</p>`;
      })
      .join('\n');
  }

  function printNotes() {
    openPrintWindow(`${project.name || 'Notes'} — notes`, NOTES_PRINT_CSS, notesPrintBody());
  }

  function onStoryboardKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('input, textarea, select, button')) return;
    if (!story.shots.length) return;
    const current = Math.max(
      0,
      story.shots.findIndex((s) => s.id === selectedShot)
    );
    let next = current;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (current + 1) % story.shots.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      next = (current - 1 + story.shots.length) % story.shots.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = story.shots.length - 1;
    else if (e.key === 'Enter') {
      const shot = story.shots[current];
      if (selectedShot === shot.id) {
        document.getElementById(`writer-shot-title-${shot.id}`)?.focus();
        return;
      }
    } else return;
    e.preventDefault();
    const shot = story.shots[next];
    setSelectedShot(shot.id);
    requestAnimationFrame(() => {
      document.getElementById(`writer-shot-${shot.id}`)?.scrollIntoView({ block: 'nearest' });
    });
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

  const docFontFamily =
    docFont === 'serif'
      ? "Georgia, 'Times New Roman', serif"
      : docFont === 'sans'
        ? "Inter, -apple-system, 'Segoe UI', sans-serif"
        : docFont === 'courier'
          ? "'Courier New', Courier, monospace"
          : undefined;
  const rulerTicks = Array.from({ length: 21 }, (_, i) => i);

  function formatEditAgo(at: number) {
    const seconds = Math.max(0, Math.floor((sessionNow - at) / 1000));
    if (seconds < 45) return 'just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hr ago`;
    return `${Math.floor(hours / 24)} d ago`;
  }

  function applyBlockStyle(value: string) {
    if (!value) return;
    if (tab === 'Script') {
      const tool = formatTools.find((item) => item.label === value);
      if (tool) insertAtCursor(tool.snippet);
      return;
    }
    if (tab === 'Planning') {
      if (value === 'Heading 1') applyLines(notesTarget(), (lines) => toggleHeading(lines, 1));
      else if (value === 'Heading 2') applyLines(notesTarget(), (lines) => toggleHeading(lines, 2));
      else if (value === 'Heading 3') applyLines(notesTarget(), (lines) => toggleHeading(lines, 3));
      else if (value === 'Quote') applyLines(notesTarget(), (lines) => togglePrefix(lines, '> '));
      else if (value === 'Bulleted list') applyLines(notesTarget(), (lines) => togglePrefix(lines, '- '));
      else if (value === 'Task list') applyLines(notesTarget(), toggleTaskLines);
      else if (value === 'Normal') applyLines(notesTarget(), clearFormattingLines);
    }
  }

  return (
    <div className={`${s.writer} ${focusMode ? s.focusMode : ''}`}>
      <div className={s.titleBar}>
        <div className={s.docIcon} aria-hidden="true">
          <Icon name="File" size={13} />
        </div>
        <div className={s.docInfo}>
          <div className={s.docName} title={project.name || 'Untitled project'}>
            {project.name || 'Untitled project'}
            {tab === 'Script' ? '.fountain' : tab === 'Planning' ? '.notes.md' : ''}
          </div>
          <div className={s.docStatus}>
            <span className={`${s.saveDot} ${saving ? s.saveDotSaving : ''}`} aria-hidden="true" />
            <span>
              {saving
                ? 'Saving…'
                : lastEditAt
                  ? `Saved · Edited ${formatEditAgo(lastEditAt)}`
                  : 'Saved in project'}
              {tab === 'Storyboard' ? ` · ${story.shots.length} shots` : ''}
            </span>
          </div>
        </div>
        <div className={s.collaborators} role="img" aria-label="User profiles on this device">
          {profileUsers.slice(0, 3).map((user) => (
            <span
              key={user.id}
              className={
                user.id === activeProfileId ? `${s.collabAvatar} ${s.collabAvatarYou}` : s.collabAvatar
              }
              title={`${user.name}${user.id === activeProfileId ? ' (you)' : ''}`}
              style={{ background: user.avatar ? undefined : user.color || 'var(--accent)' }}
            >
              {user.avatar ? (
                <img src={user.avatar} alt="" />
              ) : (
                user.name
                  .trim()
                  .split(/\s+/)
                  .map((word) => word[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase()
              )}
            </span>
          ))}
          {profileUsers.length > 3 && <span className={s.collabCount}>+{profileUsers.length - 3}</span>}
        </div>
        <div className={s.titleActions}>
          <button
            type="button"
            className={s.titleBtn}
            title="Document info"
            onClick={() => {
              setFocusMode(false);
              setSideTab('outline');
            }}
          >
            <Icon name="Info" size={13} /> <span className={s.titleBtnText}>Info</span>
          </button>
          {tab !== 'Storyboard' && (
            <>
              <button
                type="button"
                className={s.titleBtn}
                title={tab === 'Script' ? 'Print script' : 'Print notes'}
                onClick={tab === 'Script' ? printScript : printNotes}
              >
                <Icon name="Printer" size={13} /> <span className={s.titleBtnText}>Print</span>
              </button>
              <button
                type="button"
                className={s.titleBtn}
                title={tab === 'Script' ? 'Copy formatted script' : 'Copy notes'}
                onClick={() => {
                  if (tab === 'Script') void copyFormattedScript();
                  else copyText('Notes', story.notes);
                }}
              >
                <Icon name="ClipboardCopy" size={13} /> <span className={s.titleBtnText}>Copy</span>
              </button>
            </>
          )}
          {tab === 'Storyboard' ? (
            <button type="button" className="button primary" onClick={addShot}>
              + Add shot
            </button>
          ) : (
            <button
              type="button"
              className="button primary"
              title={tab === 'Script' ? 'Download script (.fountain)' : 'Download notes (.md)'}
              onClick={() =>
                tab === 'Script'
                  ? downloadText(`${fileBaseName()}.fountain`, story.script)
                  : downloadText(`${fileBaseName()}.notes.md`, story.notes)
              }
            >
              <Icon name="Upload" size={13} /> Export
            </button>
          )}
        </div>
      </div>
      <nav className={s.toolRail} aria-label="Writer tools">
        {tab !== 'Storyboard' && (
          <>
            <div className={s.ribbonGroup}>
              <select
                className={s.ribbonSelect}
                aria-label="Block style"
                value=""
                onChange={(e) => applyBlockStyle(e.target.value)}
              >
                <option value="">Block style</option>
                {tab === 'Script' ? (
                  formatTools.map((tool) => (
                    <option key={tool.label} value={tool.label}>
                      {tool.label}
                    </option>
                  ))
                ) : (
                  <>
                    <option value="Normal">Normal</option>
                    <option value="Heading 1">Heading 1</option>
                    <option value="Heading 2">Heading 2</option>
                    <option value="Heading 3">Heading 3</option>
                    <option value="Quote">Quote</option>
                    <option value="Bulleted list">Bulleted list</option>
                    <option value="Task list">Task list</option>
                  </>
                )}
              </select>
              <select
                className={s.ribbonSelect}
                aria-label="Editor font"
                value={docFont}
                onChange={(e) => setDocFont(e.target.value)}
              >
                <option value="mono">Mono</option>
                <option value="courier">Courier</option>
                <option value="serif">Georgia</option>
                <option value="sans">Sans</option>
              </select>
              <select
                className={s.ribbonSelect}
                aria-label="Text size"
                value={String(zoom)}
                onChange={(e) => setZoom(Number(e.target.value))}
              >
                {[0.8, 1, 1.13, 1.33, 1.5].map((value) => (
                  <option key={value} value={value}>
                    {Math.round(value * 15)}
                  </option>
                ))}
              </select>
            </div>
            <span className={s.ribbonSep} aria-hidden="true" />
          </>
        )}
        {tab === 'Script' && (
          <>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Find in script"
              aria-pressed={findOpen && sideTab === 'search'}
              title="Find in script"
              onClick={() => {
                setFindOpen(true);
                setSideTab('search');
                setFocusMode(false);
              }}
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
              <span className={s.letterB} aria-hidden="true">
                B
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Italic"
              title="Italic (Ctrl+I)"
              onClick={() => wrapSelection(scriptTarget(), '*')}
            >
              <span className={s.letterI} aria-hidden="true">
                I
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Underline"
              title="Underline (Ctrl+U)"
              onClick={() => wrapSelection(scriptTarget(), '_')}
            >
              <span className={s.letterU} aria-hidden="true">
                U
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Strikethrough"
              title="Strikethrough (Ctrl+Shift+X)"
              onClick={() => wrapSelection(scriptTarget(), '~~')}
            >
              <span className={s.letterS} aria-hidden="true">
                S
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Highlight"
              title="Highlight"
              onClick={() => wrapSelection(scriptTarget(), '==')}
            >
              <span className={s.letterH} aria-hidden="true">
                H
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Inline code"
              title="Inline code (Ctrl+Shift+C)"
              onClick={() => wrapSelection(scriptTarget(), '`')}
            >
              <Icon name="Code" size={17} />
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
            <button
              type="button"
              className={s.railBtn}
              aria-label="Align left"
              title="Align left (clear centering)"
              onClick={() => applyLines(scriptTarget(), clearCenterLines)}
            >
              <span className={`${s.alignGlyph} ${s.alignGlyphL}`} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Center line"
              title="Center line"
              onClick={() => applyLines(scriptTarget(), toggleCenterLines)}
            >
              <span className={`${s.alignGlyph} ${s.alignGlyphC}`} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Align right"
              title="Align right (transition)"
              onClick={() => applyLines(scriptTarget(), toggleTransitionLines)}
            >
              <span className={`${s.alignGlyph} ${s.alignGlyphR}`} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Insert link"
              title="Insert link"
              onClick={() => {
                const [a, b] = currentRange(scriptTarget());
                insertLinkAt(scriptTarget(), a, b);
              }}
            >
              <Icon name="Link2" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Insert contents"
              title="Insert contents"
              onClick={() => {
                const [a, b] = currentRange(scriptTarget());
                insertContentsAt(scriptTarget(), 'script', a, b);
              }}
            >
              <Icon name="ListTree" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Add comment"
              title="Add comment"
              onClick={() => startComment('script')}
            >
              <Icon name="MessageSquare" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Toggle formatted preview"
              aria-pressed={previewScript}
              title="Formatted preview"
              onClick={() => {
                setPreviewScript((v) => !v);
                setSelBar(null);
                setSlash(null);
                setComposing(null);
              }}
            >
              <Icon name="Eye" size={17} />
            </button>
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
              <span className={s.letterB} aria-hidden="true">
                B
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Italic"
              title="Italic (Ctrl+I)"
              onClick={() => wrapSelection(notesTarget(), '*')}
            >
              <span className={s.letterI} aria-hidden="true">
                I
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Underline"
              title="Underline (Ctrl+U)"
              onClick={() => wrapSelection(notesTarget(), '_')}
            >
              <span className={s.letterU} aria-hidden="true">
                U
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Strikethrough"
              title="Strikethrough (Ctrl+Shift+X)"
              onClick={() => wrapSelection(notesTarget(), '~~')}
            >
              <span className={s.letterS} aria-hidden="true">
                S
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Inline code"
              title="Inline code (Ctrl+Shift+C)"
              onClick={() => wrapSelection(notesTarget(), '`')}
            >
              <Icon name="Code" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Highlight"
              title="Highlight"
              onClick={() => wrapSelection(notesTarget(), '==')}
            >
              <span className={s.letterH} aria-hidden="true">
                H
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Insert link"
              title="Insert link"
              onClick={() => {
                const [a, b] = currentRange(notesTarget());
                insertLinkAt(notesTarget(), a, b);
              }}
            >
              <Icon name="Link2" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Insert table"
              title="Insert table"
              onClick={() => {
                const [a, b] = currentRange(notesTarget());
                insertTableAt(notesTarget(), a, b);
              }}
            >
              <Icon name="Table" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Insert contents"
              title="Insert contents"
              onClick={() => {
                const [a, b] = currentRange(notesTarget());
                insertContentsAt(notesTarget(), 'notes', a, b);
              }}
            >
              <Icon name="ListTree" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Add comment"
              title="Add comment"
              onClick={() => startComment('notes')}
            >
              <Icon name="MessageSquare" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Find in notes"
              aria-pressed={findOpen && sideTab === 'search'}
              title="Find in notes"
              onClick={() => {
                setFindOpen(true);
                setSideTab('search');
                setFocusMode(false);
              }}
            >
              <Icon name="Search" size={17} />
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Toggle formatted preview"
              aria-pressed={previewNotes}
              title="Formatted preview"
              onClick={() => {
                setPreviewNotes((v) => !v);
                setSelBar(null);
                setSlash(null);
                setComposing(null);
              }}
            >
              <Icon name="Eye" size={17} />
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
              aria-label="Align left"
              title="Align left (clear centering)"
              onClick={() => applyLines(notesTarget(), clearCenterLines)}
            >
              <span className={`${s.alignGlyph} ${s.alignGlyphL}`} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </button>
            <button
              type="button"
              className={s.railBtn}
              aria-label="Center line"
              title="Center line"
              onClick={() => applyLines(notesTarget(), toggleCenterLines)}
            >
              <span className={`${s.alignGlyph} ${s.alignGlyphC}`} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </button>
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
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            onClick={() => {
              finish();
              setSelBar(null);
              setSlash(null);
              historyStep(true);
            }}
          >
            <Icon name="Undo2" size={17} />
          </button>
          <button
            type="button"
            className={s.railBtn}
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            onClick={() => {
              finish();
              setSelBar(null);
              setSlash(null);
              historyStep(false);
            }}
          >
            <Icon name="Redo2" size={17} />
          </button>
          <span className={s.railSep} aria-hidden="true" />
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
      <div className={s.bodyRow}>
        <section className={s.dock} aria-label="Writer editor">
          {tab === 'Script' && (
            <>
              <div className={s.canvas}>
                <div className={s.ruler} aria-hidden="true">
                  <span className={s.rulerMargin} />
                  <div className={s.rulerTicks}>
                    {rulerTicks.map((tick) => (
                      <span
                        key={tick}
                        className={tick % 2 === 0 ? s.rulerTickMajor : s.rulerTick}
                        style={{ left: `${tick * 5}%` }}
                      >
                        {tick % 2 === 0 ? <span>{tick / 2}</span> : null}
                      </span>
                    ))}
                  </div>
                  <span className={s.rulerMargin} />
                </div>
                <div className={s.paperWrap}>
                  <div className={s.paper} style={{ fontFamily: docFontFamily }}>
                    <span className={s.pageLabel} aria-hidden="true">
                      Page {Math.max(1, Math.ceil(stats.pages || 1))}
                    </span>
                    {!previewScript && (
                      <div className={s.editorWrap}>
                        <div className={s.editorBackdrop} aria-hidden="true">
                          <div
                            ref={scriptBackdropRef}
                            className={s.editorBackdropInner}
                            style={{
                              fontSize: `calc((var(--font) + 0.5px) * ${zoom})`,
                              fontFamily: docFontFamily,
                            }}
                          >
                            {renderRichText(story.script, 'script')}
                          </div>
                        </div>
                        <textarea
                          ref={scriptRef}
                          className={s.editor}
                          id="alpha-script"
                          placeholder={'INT. LOCATION — DAY\n\nStart writing your story…'}
                          value={story.script}
                          onChange={(e) => {
                            writeText('script', e.target.value);
                            afterEdit('script');
                          }}
                          onSelect={(e) => {
                            const el = e.currentTarget;
                            setCursorLine(el.value.slice(0, el.selectionStart ?? 0).split('\n').length - 1);
                            setSelectionRange([el.selectionStart ?? 0, el.selectionEnd ?? 0]);
                            updateSelBar('script', el);
                          }}
                          onKeyDown={editorKeyDown(scriptTarget(), true)}
                          onKeyUp={typewriterKeyUp}
                          onScroll={editorScroll}
                          style={{
                            fontSize: `calc((var(--font) + 0.5px) * ${zoom})`,
                            fontFamily: docFontFamily,
                          }}
                          spellCheck
                          onBlur={() => {
                            finish();
                            setSelBar(null);
                            setSlash(null);
                          }}
                        />
                      </div>
                    )}
                    {previewScript && renderScriptPreview()}
                  </div>
                </div>
                <div className={s.readProgress} aria-hidden="true">
                  <div className={s.readFillV} style={{ height: `${scrollPct}%` }} />
                </div>
              </div>
              {renderSlashMenu('script')}
              {renderSelBar('script')}
              {renderComposer()}
            </>
          )}

          {tab === 'Planning' && (
            <>
              {showTasks && tasks.length > 0 && (
                <div className={s.tasks} aria-label="Planning tasks">
                  {tasks.map((task, taskIndex) => (
                    <div className={s.taskItem} key={task.line}>
                      <button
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
                      <button
                        type="button"
                        className={s.iconBtn}
                        aria-label={`Jump to task: ${task.text}`}
                        title="Jump to task line"
                        onClick={() => jumpToTask(task.line)}
                      >
                        <Icon name="CornerDownRight" size={13} />
                      </button>
                      <button
                        type="button"
                        className={s.iconBtn}
                        aria-label={`Move task up: ${task.text}`}
                        title="Move task up"
                        disabled={taskIndex === 0}
                        onClick={() => moveTask(taskIndex, -1)}
                      >
                        <Icon name="ChevronUp" size={13} />
                      </button>
                      <button
                        type="button"
                        className={s.iconBtn}
                        aria-label={`Move task down: ${task.text}`}
                        title="Move task down"
                        disabled={taskIndex === tasks.length - 1}
                        onClick={() => moveTask(taskIndex, 1)}
                      >
                        <Icon name="ChevronDown" size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className={s.canvas}>
                <div className={s.ruler} aria-hidden="true">
                  <span className={s.rulerMargin} />
                  <div className={s.rulerTicks}>
                    {rulerTicks.map((tick) => (
                      <span
                        key={tick}
                        className={tick % 2 === 0 ? s.rulerTickMajor : s.rulerTick}
                        style={{ left: `${tick * 5}%` }}
                      >
                        {tick % 2 === 0 ? <span>{tick / 2}</span> : null}
                      </span>
                    ))}
                  </div>
                  <span className={s.rulerMargin} />
                </div>
                <div className={s.paperWrap}>
                  <div className={s.paper} style={{ fontFamily: docFontFamily }}>
                    <span className={s.pageLabel} aria-hidden="true">
                      Page {Math.max(1, Math.ceil(notesWords / 450))}
                    </span>
                    {!previewNotes && (
                      <div className={s.editorWrap}>
                        <div className={s.editorBackdrop} aria-hidden="true">
                          <div
                            ref={notesBackdropRef}
                            className={s.editorBackdropInner}
                            style={{
                              fontSize: `calc((var(--font) + 0.5px) * ${zoom})`,
                              fontFamily: docFontFamily,
                            }}
                          >
                            {renderRichText(story.notes, 'notes')}
                          </div>
                        </div>
                        <textarea
                          ref={notesRef}
                          className={s.editor}
                          id="alpha-notes"
                          placeholder={'Start writing, or type "/" for commands…'}
                          value={story.notes}
                          onChange={(e) => {
                            writeText('notes', e.target.value);
                            afterEdit('notes');
                          }}
                          onSelect={(e) => {
                            setSelectionRange([
                              e.currentTarget.selectionStart ?? 0,
                              e.currentTarget.selectionEnd ?? 0,
                            ]);
                            updateSelBar('notes', e.currentTarget);
                          }}
                          onKeyDown={editorKeyDown(notesTarget())}
                          onKeyUp={typewriterKeyUp}
                          onScroll={editorScroll}
                          style={{
                            fontSize: `calc((var(--font) + 0.5px) * ${zoom})`,
                            fontFamily: docFontFamily,
                          }}
                          spellCheck
                          onBlur={() => {
                            finish();
                            setSelBar(null);
                            setSlash(null);
                          }}
                        />
                      </div>
                    )}
                    {previewNotes && renderNotesPreview()}
                  </div>
                </div>
                <div className={s.readProgress} aria-hidden="true">
                  <div className={s.readFillV} style={{ height: `${scrollPct}%` }} />
                </div>
              </div>
              {renderSlashMenu('notes')}
              {renderSelBar('notes')}
              {renderComposer()}
            </>
          )}

          {tab === 'Storyboard' && (
            <>
              <div className={s.canvas}>
                <div className={s.ruler} aria-hidden="true">
                  <span className={s.rulerMargin} />
                  <div className={s.rulerTicks}>
                    {rulerTicks.map((tick) => (
                      <span
                        key={tick}
                        className={tick % 2 === 0 ? s.rulerTickMajor : s.rulerTick}
                        style={{ left: `${tick * 5}%` }}
                      >
                        {tick % 2 === 0 ? <span>{tick / 2}</span> : null}
                      </span>
                    ))}
                  </div>
                  <span className={s.rulerMargin} />
                </div>
                <div className={s.shotsBody}>
                  {story.shots.length ? (
                    <div
                      ref={shotsRef}
                      className={s.shots}
                      tabIndex={0}
                      aria-label="Shots. Arrow keys move between shots, Enter edits the selected shot title."
                      onKeyDown={onStoryboardKeyDown}
                    >
                      {story.shots.map((shot, i) => {
                        const scene = shot.sceneId ? project.scenes[shot.sceneId] : undefined;
                        const shotStart = story.shots
                          .slice(0, i)
                          .reduce(
                            (sum, x) => sum + sceneSeconds(x.sceneId ? project.scenes[x.sceneId] : undefined),
                            0
                          );
                        const shotDur = sceneSeconds(scene);
                        const scriptScene = scene
                          ? scriptScenes.find(
                              (sc) => sc.text.toLowerCase() === scene.name.trim().toLowerCase()
                            )
                          : undefined;
                        return (
                          <article
                            className={`${s.shot} ${selectedShot === shot.id ? s.shotSelected : ''}`}
                            id={`writer-shot-${shot.id}`}
                            key={shot.id}
                            aria-current={selectedShot === shot.id ? true : undefined}
                            onClick={(e) => {
                              setSelectedShot(shot.id);
                              if (!(e.target as HTMLElement).closest('input, textarea, select, button'))
                                shotsRef.current?.focus({ preventScroll: true });
                            }}
                          >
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
                            {scene && (
                              <p className={s.shotTimecode}>
                                {formatDuration(shotStart)} – {formatDuration(shotStart + shotDur)} ·{' '}
                                {formatDuration(shotDur)}
                              </p>
                            )}
                            <label>
                              Title
                              <input
                                id={`writer-shot-title-${shot.id}`}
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
                              <div className={s.shotButtons}>
                                <button type="button" className="button" onClick={() => goScene(scene.id)}>
                                  Open linked scene in Artist →
                                </button>
                                {scriptScene && (
                                  <button
                                    type="button"
                                    className="button"
                                    onClick={() => jumpToScriptScene(scriptScene.line)}
                                  >
                                    Jump to scene in Script
                                  </button>
                                )}
                              </div>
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
                      <p>
                        Plan the shots for your scenes, describe the framing, and link each shot to a scene.
                      </p>
                      <button type="button" className={s.emptyAction} onClick={addShot}>
                        Add first shot
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>

        {!focusMode && (
          <aside className={s.sidebar} data-sidepanel={sideTab} aria-label="Story outline">
            <div className={s.sideTabs}>
              {(
                [
                  ['outline', 'ListTree', 'Outline'],
                  ['pages', 'File', 'Pages'],
                  ['comments', 'MessageSquare', 'Comments'],
                  ['grammar', 'PenLine', 'Grammar issues'],
                  ['history', 'History', 'History'],
                  ['search', 'Search', 'Find'],
                ] as const
              ).map(([value, icon, label]) => (
                <button
                  key={value}
                  type="button"
                  className={s.sideTab}
                  data-active={sideTab === value}
                  aria-label={label}
                  title={label}
                  onClick={() => {
                    setSideTab(value);
                    if (value === 'search') setFindOpen(true);
                  }}
                >
                  <Icon name={icon} size={13} />
                  {value === 'comments' && openComments > 0 && (
                    <span className={s.sideBadge}>{openComments}</span>
                  )}
                  {value === 'grammar' && issues.length > 0 && (
                    <span className={`${s.sideBadge} ${s.sideBadgeWarn}`}>{issues.length}</span>
                  )}
                </button>
              ))}
            </div>
            <div className={s.sideBody}>
              <section className={`${s.insSection} ${s.sideSection}`} data-panel="search">
                <h2 className={s.foldHead}>Find &amp; replace</h2>
                <div className={s.foldBody}>{renderFindBar()}</div>
              </section>
              <section className={`${s.insSection} ${s.sideSection}`} data-panel="outline">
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
                    <dt className={s.pname}>Characters</dt>
                    <dd className={s.pvalue}>{story.script.length}</dd>
                  </div>
                  <div className={s.param}>
                    <dt className={s.pname}>Read time</dt>
                    <dd className={s.pvalue}>~{readMinutes} min</dd>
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
                  {scriptScenes.length > 0 && (
                    <div className={s.param}>
                      <dt className={s.pname}>Avg scene</dt>
                      <dd className={s.pvalue}>
                        {Math.round(
                          scriptScenes.reduce((sum, scene) => sum + scene.length, 0) / scriptScenes.length
                        )}{' '}
                        lines
                      </dd>
                    </div>
                  )}
                  <div className={s.param}>
                    <dt className={s.pname}>Dialogue lines</dt>
                    <dd className={s.pvalue}>
                      {dialogueLines}
                      {stats.lines ? ` (${Math.round((dialogueLines / stats.lines) * 100)}%)` : ''}
                    </dd>
                  </div>
                  <div className={s.param}>
                    <dt className={s.pname}>Session words</dt>
                    <dd className={s.pvalue}>
                      {sessionWordsDelta > 0 ? `+${sessionWordsDelta}` : sessionWordsDelta}
                    </dd>
                  </div>
                  <div className={s.param}>
                    <dt className={s.pname}>Session time</dt>
                    <dd className={s.pvalue}>{formatSessionClock(sessionMs)}</dd>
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
                  <div className={s.param}>
                    <dt className={s.pname}>Word goal</dt>
                    <dd className={s.pvalue}>
                      <input
                        className={s.goalInput}
                        type="number"
                        min={0}
                        aria-label="Word goal (notes words)"
                        placeholder="Set goal"
                        value={notesGoal || ''}
                        onChange={(e) => setNotesGoal(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                      />
                    </dd>
                  </div>
                </dl>
              </section>

              <section className={`${s.insSection} ${s.sideSection}`} data-panel="grammar">
                <h2 className={s.foldHead}>
                  Issues
                  {issues.length > 0 && <span className={s.issueCount}>{issues.length}</span>}
                </h2>
                <div className={s.foldBody}>
                  <div className={s.issueActions}>
                    <button type="button" className={s.findAction} onClick={checkNow}>
                      Check now
                    </button>
                    <button type="button" className={s.findAction} onClick={fixTypographyAll}>
                      Fix typography
                    </button>
                  </div>
                  {issues.length ? (
                    issues.slice(0, 60).map((issue) => (
                      <div className={s.issueItem} key={issue.id}>
                        <div className={s.issueHead}>
                          <span
                            className={`${s.issueType} ${
                              issue.severity === 'error'
                                ? s.issueError
                                : issue.severity === 'warning'
                                  ? s.issueWarning
                                  : s.issueInfo
                            }`}
                          >
                            {issue.type}
                          </span>
                          <span className={s.issueSource}>
                            {issue.source === 'script' ? 'Script' : 'Notes'}
                          </span>
                          <button
                            type="button"
                            className={s.issueApply}
                            aria-label={`Apply fix: ${issue.type}`}
                            title="Apply fix"
                            onClick={() => applyIssueFix(issue)}
                          >
                            Apply
                          </button>
                        </div>
                        <button
                          type="button"
                          className={s.issueContext}
                          aria-label={`Jump to ${issue.type}`}
                          onClick={() => jumpToPosition(issue.source, issue.start, issue.end - issue.start)}
                        >
                          {issue.before}
                          <span className={s.issueMatch}>{issue.match}</span>
                          {issue.after}
                        </button>
                        <span className={s.issueSuggestion}>{issue.suggestion}</span>
                      </div>
                    ))
                  ) : (
                    <p className={s.panelEmpty}>No issues found.</p>
                  )}
                  {issues.length > 60 && <p className={s.panelEmpty}>+{issues.length - 60} more issues</p>}
                </div>
              </section>

              {scriptScenes.length > 0 && (
                <section className={`${s.insSection} ${s.sideSection}`} data-panel="outline">
                  <h2 className={s.foldHead}>Script scenes</h2>
                  <div className={s.foldBody}>
                    <ol className={s.outline}>
                      {scriptScenes.map((scene, sceneIndex) => (
                        <li key={scene.line} className={s.sceneRow}>
                          <button
                            type="button"
                            className={`${s.outlineBtn} ${s.sceneBtn}`}
                            aria-current={activeScene?.line === scene.line ? true : undefined}
                            onClick={() => jumpToScriptScene(scene.line)}
                          >
                            <span className={s.outlineNo}>L{scene.line + 1}</span>
                            <span className={s.outlineTitle}>{scene.text}</span>
                            <span className={s.outlineScene}>
                              {scene.length} lines
                              {linkedSceneNames.has(scene.text.toLowerCase()) ? '' : ' · no shot'}
                            </span>
                          </button>
                          <span className={s.sceneActions}>
                            <button
                              type="button"
                              className={s.iconBtn}
                              aria-label={`Move ${scene.text} up`}
                              title="Move scene up"
                              disabled={sceneIndex === 0}
                              onClick={() => moveScene(sceneIndex, -1)}
                            >
                              <Icon name="ChevronUp" size={14} />
                            </button>
                            <button
                              type="button"
                              className={s.iconBtn}
                              aria-label={`Move ${scene.text} down`}
                              title="Move scene down"
                              disabled={sceneIndex === scriptScenes.length - 1}
                              onClick={() => moveScene(sceneIndex, 1)}
                            >
                              <Icon name="ChevronDown" size={14} />
                            </button>
                            <button
                              type="button"
                              className={s.iconBtn}
                              aria-label={`Duplicate ${scene.text}`}
                              title="Duplicate scene"
                              onClick={() => duplicateScene(sceneIndex)}
                            >
                              <Icon name="Copy" size={14} />
                            </button>
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </section>
              )}

              {speakers.length > 0 && (
                <section className={`${s.insSection} ${s.sideSection}`} data-panel="outline">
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
                              · {speaker.words} words
                            </span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  </div>
                </section>
              )}

              <section className={`${s.insSection} ${s.sideSection}`} data-panel="outline">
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

              <section className={`${s.insSection} ${s.sideSection}`} data-panel="pages">
                <h2 className={s.foldHead}>Scenes</h2>
                <div className={s.foldBody}>
                  {scenes.length ? (
                    <ul className={s.sceneList}>
                      {scenes.map((scene) => (
                        <li className={s.sceneRow} key={scene.id}>
                          <button
                            type="button"
                            className={`${s.sceneBtn} ${shotSceneIds.has(scene.id) ? '' : s.sceneUncovered}`}
                            aria-label={shotSceneIds.has(scene.id) ? undefined : `${scene.name} (no shots)`}
                            onClick={() => goScene(scene.id)}
                          >
                            <span className={s.sceneThumb} aria-hidden="true">
                              <ScenePreview sc={scene} frame={scene.start} />
                            </span>
                            <span className={s.sceneInfo}>
                              <span className={s.sceneName}>{scene.name}</span>
                              <span className={s.sceneMeta}>
                                {scene.w}×{scene.h} · {scene.fps} fps · {formatDuration(sceneSeconds(scene))}
                                {shotSceneIds.has(scene.id)
                                  ? ` · ${shotCountByScene.get(scene.id) ?? 0} ${(shotCountByScene.get(scene.id) ?? 0) === 1 ? 'shot' : 'shots'}`
                                  : ' · no shots'}
                              </span>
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
                <section className={`${s.insSection} ${s.sideSection}`} data-panel="outline">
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

              <section className={`${s.insSection} ${s.sideSection}`} data-panel="outline">
                <h2 className={s.foldHead}>Notes outline</h2>
                <div className={s.foldBody}>
                  <ol className={s.outline}>
                    {notesOutline.map((h) => (
                      <li key={h.line}>
                        <button
                          type="button"
                          className={s.outlineBtn}
                          aria-label={`Jump to heading ${h.title}`}
                          onClick={() => {
                            const lines = story.notes.split('\n');
                            const start = lines.slice(0, h.line).reduce((sum, l) => sum + l.length + 1, 0);
                            jumpToPosition('notes', start, lines[h.line].trim().length);
                          }}
                        >
                          <span className={s.outlineNo}>L{h.line + 1}</span>
                          <span className={s.outlineTitle} data-level={h.level}>
                            {h.title}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              </section>

              <section className={`${s.insSection} ${s.sideSection}`} data-panel="comments">
                <h2 className={s.foldHead}>
                  Comments
                  {openComments > 0 && <span className={s.issueCount}>{openComments}</span>}
                </h2>
                <div className={s.foldBody}>
                  <button
                    type="button"
                    className={s.findAction}
                    aria-pressed={commentsOpenOnly}
                    title="Show only unresolved comments"
                    onClick={() => setCommentsOpenOnly((v) => !v)}
                  >
                    Open only
                  </button>
                  {visibleComments.length ? (
                    visibleComments.map((comment) => (
                      <div
                        className={`${s.commentItem} ${comment.resolved ? s.commentResolved : ''}`}
                        key={comment.id}
                      >
                        <div className={s.commentHead}>
                          <span className={s.commentAvatar} aria-hidden="true">
                            <Icon name="MessageSquare" size={10} />
                          </span>
                          <span className={s.commentAuthor}>
                            {comment.source === 'script' ? 'Script' : 'Notes'}
                          </span>
                          <span className={s.commentTime}>
                            Ln {comment.line + 1} · {new Date(comment.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                        <button
                          type="button"
                          className={s.commentQuote}
                          aria-label="Jump to comment"
                          title="Jump to comment"
                          onClick={() => jumpToComment(comment)}
                        >
                          “{comment.quote}”
                        </button>
                        <p className={s.commentBody}>{comment.body}</p>
                        <div className={s.commentActions}>
                          <button
                            type="button"
                            className={s.findAction}
                            aria-pressed={comment.resolved}
                            onClick={() => toggleResolved(comment.id)}
                          >
                            {comment.resolved ? 'Resolved' : 'Resolve'}
                          </button>
                          <button
                            type="button"
                            className={s.iconBtn}
                            aria-label="Delete comment"
                            title="Delete comment"
                            onClick={() => deleteComment(comment.id)}
                          >
                            <Icon name="Trash2" size={14} />
                          </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className={s.panelEmpty}>
                      {commentsOpenOnly && comments.length
                        ? 'No open comments.'
                        : 'No comments yet. Select text in an editor, then use the comment button in the floating toolbar.'}
                    </p>
                  )}
                </div>
              </section>

              <section className={`${s.insSection} ${s.sideSection}`} data-panel="history">
                <h2 className={s.foldHead}>Snapshots</h2>
                <div className={s.foldBody}>
                  <div className={s.snapRow}>
                    <input
                      className={s.snapInput}
                      value={snapName}
                      onChange={(e) => setSnapName(e.target.value)}
                      placeholder="Name (optional)"
                      aria-label="Snapshot name"
                    />
                    <button type="button" className={s.findAction} onClick={takeSnapshot}>
                      Take snapshot
                    </button>
                  </div>
                  {snapshots.length ? (
                    snapshots.map((snap, snapIndex) => (
                      <div className={`${s.snapItem} ${snapIndex === 0 ? s.snapCurrent : ''}`} key={snap.id}>
                        <span className={s.snapDot} aria-hidden="true" />
                        <div className={s.snapInfo}>
                          <div className={s.snapHead}>
                            <span className={s.snapName}>{snap.name}</span>
                            <button
                              type="button"
                              className={s.iconBtn}
                              aria-label={`Restore ${snap.name}`}
                              title="Restore snapshot"
                              onClick={() => restoreSnapshot(snap)}
                            >
                              <Icon name="RotateCcw" size={14} />
                            </button>
                            <button
                              type="button"
                              className={s.iconBtn}
                              aria-label={`Delete ${snap.name}`}
                              title="Delete snapshot"
                              onClick={() => deleteSnapshot(snap.id)}
                            >
                              <Icon name="Trash2" size={14} />
                            </button>
                          </div>
                          <span className={s.snapMeta}>
                            {new Date(snap.at).toLocaleString()} ·{' '}
                            {snap.script.trim() ? snap.script.trim().split(/\s+/).length : 0} words
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className={s.panelEmpty}>No snapshots yet.</p>
                  )}
                  <p className={s.snapHint}>Restoring replaces the current text — undo brings it back.</p>
                </div>
              </section>

              <section className={`${s.insSection} ${s.sideSection}`} data-panel="history">
                <h2 className={s.foldHead}>Files</h2>
                <div className={s.foldBody}>
                  <input
                    ref={importRef}
                    type="file"
                    accept=".txt,.md,.markdown,.fountain,.text"
                    hidden
                    onChange={onImportFile}
                  />
                  <div className={s.fileGrid}>
                    <button
                      type="button"
                      className={s.findAction}
                      onClick={() => downloadText(`${fileBaseName()}.fountain`, story.script)}
                    >
                      <Icon name="Download" size={13} /> Script (.fountain)
                    </button>
                    <button type="button" className={s.findAction} onClick={printScript}>
                      <Icon name="Printer" size={13} /> Print script
                    </button>
                    <button type="button" className={s.findAction} onClick={printNotes}>
                      <Icon name="Printer" size={13} /> Print notes
                    </button>
                    <button
                      type="button"
                      className={s.findAction}
                      onClick={() => {
                        void copyFormattedScript();
                      }}
                    >
                      <Icon name="ClipboardCopy" size={13} /> Copy formatted script
                    </button>
                    <button
                      type="button"
                      className={s.findAction}
                      onClick={() => downloadText(`${fileBaseName()}.notes.md`, story.notes)}
                    >
                      <Icon name="Download" size={13} /> Notes (.md)
                    </button>
                    <button
                      type="button"
                      className={s.findAction}
                      onClick={() => copyText('Script', story.script)}
                    >
                      <Icon name="ClipboardCopy" size={13} /> Copy script
                    </button>
                    <button
                      type="button"
                      className={s.findAction}
                      onClick={() => copyText('Notes', story.notes)}
                    >
                      <Icon name="ClipboardCopy" size={13} /> Copy notes
                    </button>
                    <button type="button" className={s.findAction} onClick={() => beginImport('script')}>
                      <Icon name="Upload" size={13} /> Import script…
                    </button>
                    <button type="button" className={s.findAction} onClick={() => beginImport('notes')}>
                      <Icon name="Upload" size={13} /> Import notes…
                    </button>
                  </div>
                  <p className={s.snapHint}>Imports replace the current text — undo brings it back.</p>
                </div>
              </section>
            </div>
          </aside>
        )}
      </div>
      <footer className={s.statusBar} aria-label="Writer status">
        <div className={s.statusLeft}>
          {tab === 'Storyboard' ? (
            <span className={s.statusItemStatic}>
              {story.shots.length} shots · {linkedShots} linked · {formatDuration(linkedRuntime)} of linked
              scenes · {coveredScenes} of {scenes.length} scenes covered
            </span>
          ) : (
            <>
              <span className={s.statusItemStatic}>
                {selectionRange[1] > selectionRange[0]
                  ? `${
                      (tab === 'Script' ? story.script : story.notes)
                        .slice(selectionRange[0], selectionRange[1])
                        .trim()
                        .split(/\s+/)
                        .filter(Boolean).length
                    } selected · ${selectionRange[1] - selectionRange[0]} chars`
                  : tab === 'Script'
                    ? `Ln ${cursorLine + 1}, Col ${cursorCol}`
                    : `Ln ${story.notes.slice(0, selectionRange[0]).split('\n').length}, Col ${cursorCol}`}
              </span>
              <span className={s.statusItemStatic}>
                {tab === 'Script' ? `${stats.words} words` : `${notesWords} words`}
              </span>
              <span className={s.statusItemStatic}>
                ~{tab === 'Script' ? readMinutes : notesReadMinutes} min read
              </span>
              {tab === 'Script' && (
                <span className={s.statusItemStatic}>
                  {stats.lines} lines · {stats.headings}{' '}
                  {stats.headings === 1 ? 'scene heading' : 'scene headings'}
                </span>
              )}
              {tab === 'Planning' && tasks.length > 0 && (
                <span className={s.statusItemStatic}>
                  {tasksDone} of {tasks.length} tasks done
                </span>
              )}
              <button
                type="button"
                className={`${s.statusItemBtn} ${issues.length ? s.statusItemWarn : ''}`}
                title="Grammar issues"
                aria-label={`Grammar issues: ${issues.length}`}
                onClick={() => {
                  setFocusMode(false);
                  setSideTab('grammar');
                }}
              >
                <Icon name="PenLine" size={11} />
                <span className={s.statusCount}>{issues.length}</span>
              </button>
              {tab === 'Script' && goalPages > 0 && (
                <span className={s.wordTarget}>
                  <span>
                    {stats.pages}/{goalPages} pages
                  </span>
                  <span className={s.targetBar}>
                    <span
                      className={s.targetFill}
                      style={{ width: `${Math.min(100, (stats.pages / goalPages) * 100)}%` }}
                    />
                  </span>
                </span>
              )}
              {tab === 'Planning' && notesGoal > 0 && (
                <span className={s.wordTarget}>
                  <span>
                    {notesWords}/{notesGoal} words
                  </span>
                  <span className={s.targetBar}>
                    <span
                      className={s.targetFill}
                      style={{ width: `${Math.min(100, (notesWords / notesGoal) * 100)}%` }}
                    />
                  </span>
                </span>
              )}
            </>
          )}
        </div>
        <div className={s.statusRight}>
          {tab !== 'Storyboard' && renderSprint()}
          <button
            type="button"
            className={s.statusItemBtn}
            data-active={focusMode}
            aria-pressed={focusMode}
            title={focusMode ? 'Exit focus mode' : 'Focus mode — hide the story sidebar'}
            onClick={() => setFocusMode((v) => !v)}
          >
            <Icon name={focusMode ? 'Minimize2' : 'Maximize2'} size={11} /> Focus
          </button>
          {tab !== 'Storyboard' && (
            <button
              type="button"
              className={s.statusItemBtn}
              data-active={typewriter}
              aria-pressed={typewriter}
              title="Typewriter mode (Ctrl+Shift+T)"
              onClick={() => setTypewriter((v) => !v)}
            >
              <Icon name="Crosshair" size={11} /> Typewriter
            </button>
          )}
          {tab !== 'Storyboard' && (
            <span className={s.zoomControl}>
              <button
                type="button"
                className={s.zoomBtn}
                aria-label="Zoom out"
                title="Zoom out"
                disabled={zoom <= 0.6}
                onClick={zoomOut}
              >
                <Icon name="Minus" size={13} />
              </button>
              <button
                type="button"
                className={s.zoomValue}
                aria-label="Reset zoom"
                title="Reset zoom"
                onClick={() => setZoom(1)}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className={s.zoomBtn}
                aria-label="Zoom in"
                title="Zoom in"
                disabled={zoom >= 1.5}
                onClick={zoomIn}
              >
                <Icon name="Plus" size={13} />
              </button>
            </span>
          )}
        </div>
      </footer>
    </div>
  );
}
