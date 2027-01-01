import { syncTypes } from '@/nodes/modules';
import { surfaceIssue } from '@/surface/model';
import { syncEdits } from '@/reel/guard';
import { newSession } from '@/puppet/options';
import { rigError } from '@/puppet/check';
import type { NodeGraph } from '@/nodes/types';
import { newProject } from '@/model/factory';
import { clamp, copy } from '@/model/math';
import { animated, syncUnbaked } from '@/model/tracks';
import type { EditorClipboard, Layer, Mode, Project, Scene } from '@/model/types';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { defaults, type EditorUI, type Focus } from './view';

/** Undo restores the document AND the context in which the edit was made. */
export type Checkpoint = Pick<EditorUI, 'scene' | 'sel' | 'frame' | 'prop' | 'stack' | 'spaceOpen'> & {
  document: string;
};
export interface EditorState {
  project: Project;
  ui: EditorUI;
  playing: boolean;
  direction: number;
  ready: boolean;
  dirty: boolean;
  /** When the document was last persisted (project-file save or autosave). */
  savedAt?: number;
  /** A project file write/read is in flight; drives the header spinner. */
  fileBusy?: 'save' | 'load';
  revision: number;
  /** A new document even when reopening the same saved file. Not history. */
  documentVersion: number;
  clipboard: EditorClipboard | null;
  nodeClipboard?: NodeGraph;
  /** An inline expression can be monitored during playback without changing
   * the document, even if a project is saved before Apply. */
  formula?: { scene: string; layer: string; key: string; text: string };
  pending: Checkpoint | null;
  undoStack: Checkpoint[];
  redoStack: Checkpoint[];
  patchUI: (patch: Partial<EditorUI>) => void;
  setFrame: (frame: number) => void;
  setMode: (mode: Mode) => void;
  setPlayback: (playing: boolean, direction?: number) => void;
  clearSelection: (focus?: Focus) => void;
  selectLayer: (id: string, additive?: boolean, span?: boolean) => void;
  ensureFocus: () => void;
  beginEdit: () => void;
  commitEdit: () => string | undefined;
  cancelEdit: () => void;
  rewindEdit: () => void;
  travel: (undo: boolean) => boolean;
  replace: (project: Project, scene?: string | null, frame?: number) => void;
  publishDraft: () => void;
  workingProject: () => Project;
}

const emptySelection = (focus: Focus = 'layers') => ({ focus, keys: [], cels: [], range: null, mark: null });
const firstChannel = (l: Layer) =>
  animated(l).find((k) => !k.startsWith('j2_')) || (l.type === 'audio' ? 'level' : 'x');

/** Enforce referential integrity when layers disappear, ranges shrink or a scene is replaced. */
function reconcile(project: Project, ui: EditorUI): EditorUI {
  const sc = project.scenes[ui.scene] ?? project.scenes[project.root];
  sc.work[0] = clamp(sc.work[0], 0, sc.n - 1);
  sc.work[1] = clamp(sc.work[1], sc.work[0] + 1, sc.n);
  const byId = new Map(sc.layers.map((l) => [l.id, l]));
  const sel = ui.sel.filter((id) => byId.has(id));
  const current = byId.get(sel[0]);
  const next = {
    ...ui,
    rigLayer: current?.skeleton && ui.rigLayer === current.id ? ui.rigLayer : undefined,
    scene: sc.id,
    sel,
    frame: clamp(Math.round(ui.frame), 0, sc.n - 1),
    keys: ui.keys.filter((t) => t.f < sc.n && byId.get(t.l)?.props[t.p]?.keys.some((k) => k.f === t.f)),
    cels: ui.cels.filter((t) => t.f < sc.n && byId.get(t.l)?.cels?.some((c) => c.f === t.f)),
    range: ui.range && ui.range.a < sc.n ? { ...ui.range, b: Math.min(sc.n, ui.range.b) } : null,
    mark: ui.mark && sc.markers.some((m) => m.id === ui.mark && m.f < sc.n) ? ui.mark : null,
  };
  if (!current && sc.layers.length) {
    const prop = firstChannel(sc.layers[0]);
    return {
      ...next,
      ...emptySelection(),
      sel: [sc.layers[0].id],
      section: sc.layers[0].drawGroup
        ? 'art'
        : project.scenes[sc.layers[0].child || '']?.character
          ? 'character'
          : ui.section,
      prop,
      graph: { ...ui.graph, channels: [prop] },
      isolate: null,
    };
  }
  if (
    current &&
    ((ui.prop === 'zoom' && current.type !== 'camera') ||
      (/^(a2_|j2_|motion_)/.test(ui.prop) &&
        (!current.props[ui.prop] ||
          current.props[ui.prop].control === 'fixed' ||
          (ui.prop.startsWith('j2_') && !next.rigLayer))))
  ) {
    next.prop = firstChannel(current);
    next.graph = { ...next.graph, channels: [next.prop] };
  }
  if (current?.skeleton && next.rigLayer) {
    if (!current.skeleton.bones.length) next.rigTool = 'add';
    if (!current.skeleton.bones.some((b) => b.id === next.bone2)) next.bone2 = current.skeleton.bones[0]?.id;
  }
  return next;
}

/**
 * A pointer gesture can touch hundreds of keys before it commits. The store owns a
 * private writable document so captured layer/key references survive those moves.
 * Components read snapshots only. A preview can publish without pushing history;
 * playback and selection never copy the project or its decoded media.
 */
export function createEditorStore(initial: Project = newProject()) {
  let draft = copy(initial);
  return create<EditorState>((set, get) => {
    function checkpoint(): Checkpoint {
      const { scene, sel, frame, prop, stack, spaceOpen } = get().ui;
      return { document: JSON.stringify(draft), scene, sel, frame, prop, stack, spaceOpen };
    }
    function restore({ document, ...context }: Checkpoint) {
      draft = JSON.parse(document) as Project;
      const before = get().ui;
      const keep =
        before.trace2 &&
        'layer' in before.trace2 &&
        before.trace2.layer === context.sel[0] &&
        context.scene === before.scene &&
        context.frame === before.frame;
      const ui = reconcile(draft, {
        ...before,
        ...context,
        // A history point is not a seek during a run. Keep the current
        // clock for Escape, validation rollback and undo in this scene.
        ...(get().playing && before.scene === context.scene ? { frame: before.frame } : {}),
        puppet: { ...before.puppet, draft: undefined, factor: undefined, pivot: undefined },
        ...emptySelection(),
        trace2: keep ? before.trace2 : undefined,
        join2: undefined,
        anchor2: undefined,
      });
      return { ui, project: copy(draft), pending: null };
    }
    const patchUI: EditorState['patchUI'] = (patch) =>
      set(({ ui }) => {
        const change = (patch.sel && patch.sel[0] !== ui.sel[0]) || (patch.scene && patch.scene !== ui.scene);
        const target = change
          ? draft.scenes[patch.scene || ui.scene]?.layers.find((l) => l.id === patch.sel?.[0])
          : null;
        const targetScene = target?.child ? draft.scenes[target.child] : undefined;
        const section = target?.drawGroup
          ? 'art'
          : targetScene?.character
            ? 'character'
            : ui.section === 'art' && target?.cels
              ? 'drawing'
              : ui.section;
        return {
          ui: {
            ...ui,
            ...(change ||
            (patch.frame != null && patch.frame !== ui.frame) ||
            (patch.tool != null && patch.tool !== ui.tool) ||
            patch.spaceOpen
              ? {
                  trace2: undefined,
                  join2: undefined,
                  // Following the transport must not switch the knot under a held control.
                  anchor2:
                    !change && patch.frame != null && get().playing && get().pending ? ui.anchor2 : undefined,
                }
              : {}),
            ...(change ? { drawAs: undefined, rigLayer: undefined, bone2: undefined, section } : {}),
            ...(change || (patch.rigLayer !== undefined && patch.rigLayer !== ui.rigLayer)
              ? { puppet: newSession(), brushRadius: 64, bendSide: 'Auto' as const }
              : (patch.frame != null && patch.frame !== ui.frame) ||
                  (patch.bone2 !== undefined && patch.bone2 !== ui.bone2) ||
                  (patch.rigTool !== undefined && patch.rigTool !== ui.rigTool) ||
                  ('rigLayer' in patch && !patch.rigLayer) ||
                  (patch.mode && patch.mode !== ui.mode) ||
                  (patch.tool != null && patch.tool !== ui.tool) ||
                  (patch.section != null && patch.section !== ui.section) ||
                  patch.spaceOpen
                ? { puppet: { ...ui.puppet, draft: undefined, factor: undefined, pivot: undefined } }
                : {}),
            ...patch,
          },
        };
      });
    return {
      ui: reconcile(draft, copy(defaults)),
      project: copy(draft),
      playing: false,
      direction: 1,
      dirty: false,
      savedAt: undefined,
      fileBusy: undefined,
      revision: 0,
      documentVersion: 0,
      ready: false,
      pending: null,
      undoStack: [],
      redoStack: [],
      clipboard: null,
      workingProject: () => draft,
      publishDraft: () => set({ project: copy(draft) }),
      patchUI,
      setFrame(frame) {
        const { ui } = get();
        const f = clamp(Math.round(frame), 0, draft.scenes[ui.scene].n - 1);
        if (Number.isFinite(f) && ui.frame !== f) patchUI({ frame: f });
      },
      setPlayback: (playing, direction = get().direction) => {
        const { ui } = get();
        if (playing && (ui.puppet.draft || ui.puppet.factor || ui.puppet.pivot))
          patchUI({ puppet: { ...ui.puppet, draft: undefined, factor: undefined, pivot: undefined } });
        set({ playing, direction, ...(!playing && get().formula ? { formula: undefined } : {}) });
      },
      setMode(mode) {
        const { ui } = get();
        let { graph, prop } = ui;
        if (mode === 'graph') {
          const layer = draft.scenes[ui.scene].layers.find((l) => l.id === ui.sel[0]);
          if (layer && !layer.props[prop]?.keys.length) prop = firstChannel(layer);
          graph = { ...graph, channels: prop === 'x' && layer?.props.y?.keys.length ? ['x', 'y'] : [prop] };
        }
        patchUI({ mode, prop, graph, clipTool: 'select', searching: ui.mode === mode && ui.searching });
      },
      clearSelection: (focus) => patchUI(emptySelection(focus)),
      selectLayer(id, add = false, span = false) {
        const { ui } = get();
        const layers = draft.scenes[ui.scene].layers;
        const index = layers.findIndex((l) => l.id === id);
        if (index < 0) return;
        const anchor = layers.findIndex((l) => l.id === ui.sel[0]);
        let sel = [id];
        if (span && anchor !== -1) {
          const group = layers.slice(Math.min(anchor, index), Math.max(anchor, index) + 1);
          sel.push(...group.map((l) => l.id).filter((v) => v !== id));
        } else if (add) {
          const other = ui.sel.filter((v) => v !== id);
          sel = ui.sel.includes(id) && other.length ? other : [id, ...other];
        }
        const prop = firstChannel(layers.find((l) => l.id === sel[0])!);
        patchUI({ ...emptySelection(), sel, prop, graph: { ...ui.graph, channels: [prop] }, isolate: null });
      },
      ensureFocus: () => set(({ ui }) => ({ ui: reconcile(draft, ui) })),
      beginEdit() {
        if (!get().pending) set({ pending: checkpoint() });
      },
      commitEdit() {
        const { pending, undoStack, ui, revision } = get();
        const invalid =
          rigError(draft) ?? surfaceIssue(draft) ?? syncTypes(draft) ?? syncEdits(draft, pending?.document);
        if (invalid) {
          if (pending) set(restore(pending));
          else draft = copy(get().project);
          return invalid;
        }
        for (const layer of draft.scenes[ui.scene]?.layers ?? [])
          for (const t of Object.values(layer.props)) if (t.bake) syncUnbaked(t);
        const next = reconcile(draft, {
          ...ui,
          puppet:
            ui.puppet.draft || ui.puppet.factor
              ? { ...ui.puppet, draft: undefined, factor: undefined }
              : ui.puppet,
        });
        set({
          ui: next,
          project: copy(draft),
          revision: revision + 1,
          dirty: true,
          pending: null,
          undoStack: pending ? [...undoStack.slice(-99), pending] : undoStack,
          redoStack: [],
        });
      },
      // For absolute numeric retimes, intermediate digits must not trim
      // away keys. The next edit resolves its target by stable ID again.
      rewindEdit() {
        const { pending } = get();
        if (pending) {
          held.delete(pending);
          draft = JSON.parse(pending.document) as Project;
        }
      },
      cancelEdit() {
        const { pending } = get();
        if (pending) set(restore(pending));
      },
      travel(undo) {
        const { undoStack, redoStack, revision } = get();
        const previous = (undo ? undoStack : redoStack).at(-1);
        if (!previous) return false;
        const current = checkpoint();
        set({
          ...restore(previous),
          revision: revision + 1,
          dirty: true,
          undoStack: undo ? undoStack.slice(0, -1) : [...undoStack, current],
          redoStack: undo ? [...redoStack, current] : redoStack.slice(0, -1),
        });
        return true;
      },
      replace(project, sceneID, frame = 0) {
        draft = copy(project);
        const scene = sceneID && draft.scenes[sceneID] ? sceneID : draft.root;
        const ui = reconcile(draft, {
          ...copy(defaults),
          shortcutMap: get().ui.shortcutMap,
          inkPicks: get().ui.inkPicks,
          artPicks: get().ui.artPicks,
          profile: get().ui.profile,
          mobile: get().ui.mobile,
          scene,
          frame,
          sel: [],
        });
        set({
          ui,
          project: copy(draft),
          playing: false,
          formula: undefined,
          direction: 1,
          pending: null,
          undoStack: [],
          redoStack: [],
          clipboard: null,
          nodeClipboard: undefined,
          dirty: false,
          savedAt: undefined,
          revision: get().revision + 1,
          documentVersion: get().documentVersion + 1,
        });
      },
    };
  });
}

export const useEditor = createEditorStore();
export const editor = useEditor.getState;
export const readUI = () => editor().ui;
/** A slider is a single edit, not a recording pass. The held value is for
 * live monitoring only and never becomes part of a saved track or undo. */
export function editFrame({ ui, pending }: EditorState = editor()) {
  return pending?.scene === ui.scene ? pending.frame : ui.frame;
}
const held = new WeakMap<Checkpoint, Map<string, number>>();
export function holdValue(l: Layer, k: string, v: number) {
  const { playing, pending } = editor();
  if (!playing || !pending) return;
  let values = held.get(pending);
  if (!values) held.set(pending, (values = new Map()));
  values.set(l.id + ':' + k, v);
}
export function heldValue(sc: Scene, l: Layer, k: string) {
  const { pending, playing } = editor();
  return playing && pending?.scene === sc.id ? held.get(pending)?.get(l.id + ':' + k) : undefined;
}
export const {
  workingProject,
  patchUI,
  selectLayer,
  clearSelection: resetSelection,
  setFrame,
  publishDraft,
} = editor();
export const selectScene = (s: EditorState) => s.project.scenes[s.ui.scene];
export const selectCurrent = (s: EditorState) => selectScene(s)?.layers.find((l) => l.id === s.ui.sel[0]);
/** Select only the UI fields a panel actually needs, not the ticking frame. */
export function useView<T>(select: (ui: EditorUI) => T): T {
  return useEditor(useShallow((s) => select(s.ui)));
}
