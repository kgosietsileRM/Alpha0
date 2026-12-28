import { useState, useLayoutEffect } from 'react';
import { say } from '@/app/overlays';
import type { Anchor } from '@/commands/registry';
import { Icon, tip } from '@/components/controls';
import { copy } from '@/model/math';
import { useEditor, workingProject } from '@/state/editor';
import { action, type GraphEdit } from './Board';
import { saveToLibrary, showLibrary, importPack, fromFile } from './CustomNodes';
import { actionMenu } from './NodeLibrary';
import type { GraphLayer } from './graph';
import { byID } from './network';
import {
  directoryAt,
  type Place,
  bundled,
  encapsulate,
  makeUnique,
  suggestType,
  unpack,
  typeLimit,
} from './modules';
import type { GraphNode, NodeType } from './types';
import s from './CustomNodes.module.css';

export function useDirectory(root: GraphLayer) {
  const definitions = useEditor((st) => st.project.nodeTypes) ?? [];
  const [{ stack, returning, inspect }, set] = useState<{
    stack: Place[];
    returning?: string;
    inspect?: boolean;
  }>({ stack: [] });
  const reveal = useEditor((st) => st.ui.nodeReveal);
  const target = reveal?.owner === root.id ? reveal.node : undefined;
  const { group, line, path, scope, prefix } = directoryAt(
    root,
    definitions,
    target === undefined ? stack : target.split('/').slice(0, -1)
  );
  useLayoutEffect(() => {
    if (stack.length !== path.length || stack.some((a, j) => a.id !== path[j].id || a.type !== path[j].type))
      set({ stack: path });
  }, [stack, target, path.length]);
  const back = (depth = path.length - 1) =>
    set({ stack: path.slice(0, Math.max(0, depth)), returning: path[depth]?.id });
  const enter = (n: GraphNode, inspect = false) => {
    if (n.component) set({ stack: [...path, { id: n.id, type: n.component.id }], inspect });
  };
  const possible = (scope
    ? definitions.filter((t) => !bundled(definitions, [t.id]).some((t) => t.id === scope.id))
    : definitions
  ).filter((t) => !t.hidden);
  return { group, root, scope, line, prefix, enter, back, definitions, possible, returning, inspect };
}
export type Directory = ReturnType<typeof useDirectory>;
export function Trail({ dir, properties }: { dir: Directory; properties: () => void }) {
  const { root, scope, line, back } = dir;
  if (!scope) return null;
  return (
    <nav data-definition={scope.id} className={s.trail} aria-label="Custom node path">
      <button type="button" {...tip('Back to parent graph|Esc')} onClick={() => back()}>
        <Icon name="ArrowLeft" size={14} />
        Back
      </button>
      <div>
        {[root.name, ...line.map((d) => d.name)].map((name, i) =>
          i === line.length ? (
            <strong key={i}>
              <Icon name="Component" size={14} />
              {name}
            </strong>
          ) : (
            <button key={i} type="button" onClick={() => back(i)}>
              <span>{name}</span>
              <Icon name="ChevronRight" size={12} />
            </button>
          )
        )}
      </div>
      <small>Editing all linked instances</small>
      <button type="button" {...tip('Group properties|Deselect nodes · N')} onClick={properties}>
        <Icon name="SlidersHorizontal" size={14} />
        Properties
      </button>
      <button type="button" {...tip('Save to library')} onClick={() => saveToLibrary(scope)}>
        <Icon name="BookMarked" size={14} />
      </button>
    </nav>
  );
}
interface Options {
  dir: Directory;
  properties: () => void;
  selected: GraphNode[];
  edit: GraphEdit;
  insert: (t: NodeType) => void;
  single: (ids: string[]) => void;
  focus: (nodes: GraphNode[]) => void;
}
export function customCommands({ dir, selected, edit, insert, single, focus, properties }: Options) {
  const { group, scope, enter, definitions, possible } = dir,
    g = group.nodeGraph,
    locked = !!group.lock;
  const item = (n?: GraphNode) => definitions.find((t) => t.id === n?.component?.id);
  function create(nodes = selected) {
    if (locked || !nodes.length) return say('Select nodes in an unlocked graph first', 'Info');
    if (definitions.length >= typeLimit) return say('Project node library is full', 'Info');
    const ids = nodes.map((n) => n.id);
    let serial = 1;
    while (definitions.some((d) => d.name === 'Custom node ' + serial)) serial++;
    try {
      // The surrounding Group Input and Output are ordinary wire endpoints
      // here. Nesting uses the very same cut as a top-level selection.
      const next = copy(g);
      const definition = suggestType(next, ids, 'Custom node ' + serial);
      const card = encapsulate(next, definition);
      edit((graph) => {
        (workingProject().nodeTypes ??= []).push(definition);
        Object.assign(graph, next);
      });
      if (workingProject().nodeTypes?.some((t) => t.id === definition.id)) enter(card);
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not group selection', 'Info');
    }
  }
  function unique(n: GraphNode) {
    if (locked || !n.component) return;
    const ids = bundled(definitions, [n.component.id]);
    if (ids.length + definitions.length > typeLimit) return say('Project node library is full', 'Info');
    edit((next) => {
      makeUnique(workingProject(), byID(next, n.id));
    });
    single([n.id]);
    say('Independent definition created', 'CopyPlus');
  }
  function dissolve(n: GraphNode, d: NodeType) {
    if (locked) return;
    try {
      const next = copy(g),
        nodes = unpack(next, byID(next, n.id), d);
      edit((t) => Object.assign(t, next));
      single(nodes.map((n) => n.id));
      requestAnimationFrame(() => focus(nodes));
    } catch (e) {
      say(e instanceof Error ? e.message : 'Cannot unpack', 'Info');
    }
  }
  function library() {
    showLibrary(
      (t) => {
        if (scope && bundled(workingProject().nodeTypes ?? [], [t.id]).some((v) => v.id === scope.id))
          return say('A custom node cannot contain itself', 'Info');
        insert(t);
      },
      locked,
      (d) => {
        if (d.id === scope?.id) return properties;
        const node = g.nodes.find((n) => n.component?.id === d.id);
        return node ? () => enter(node, true) : undefined;
      }
    );
  }
  async function drop(file: File) {
    if (locked) return;
    try {
      if (file.size > 5_000_000) throw Error('File too large');
      importPack(fromFile(await file.text()));
    } catch {
      say('Choose a valid .knodes.json file', 'Info');
    }
  }
  function actions(n: GraphNode) {
    const d = item(n);
    if (!d) return [];
    return [
      action('Edit network', 'Component', () => enter(n), 'Enter'),
      action('Group properties', 'SlidersHorizontal', () => enter(n, true)),
      action('Make unique', 'CopyPlus', () => unique(n), '', locked),
      action(
        'Reset instance inputs',
        'RotateCcw',
        () =>
          edit((g) => {
            byID(g, n.id).values = {};
          }),
        '',
        locked || !Object.keys(n.values).length
      ),
      action('Unpack nodes', 'Ungroup', () => dissolve(n, d), '', locked),
      action('Save to library', 'BookMarked', () => saveToLibrary(d)),
    ];
  }
  function menu(at: Anchor) {
    actionMenu(
      at,
      [
        'Custom nodes',
        action('Create from selection', 'Component', () => create(), 'Ctrl G', locked || !selected.length),
        ...(scope
          ? [
              action(
                selected.length === 1 && selected[0].component
                  ? 'Current group properties'
                  : 'Group properties',
                'SlidersHorizontal',
                properties
              ),
            ]
          : []),
        ...(selected.length === 1 ? actions(selected[0]) : []),
        action('Library & import…', 'BookOpenText', library),
        !!possible.length && 'Insert linked instance',
        ...possible.map((t) => action(t.name, 'Component', () => insert(t), t.category, locked)),
      ],
      257
    );
  }
  return { create, menu, library, actions, item, unique, drop };
}
export function CustomControls({
  n,
  dir,
  custom,
}: {
  n: GraphNode;
  dir: Directory;
  custom: ReturnType<typeof customCommands>;
}) {
  const d = custom.item(n);
  if (!d) return null;
  return (
    <div className={s.placement} data-instance-for={d.id}>
      <div>
        <Icon name="Component" size={16} />
        <span>Linked · {d.category}</span>
        <button type="button" {...tip('Custom node commands')} onClick={(e) => custom.menu(e.currentTarget)}>
          <Icon name="Ellipsis" />
        </button>
      </div>
      {d.description && <p>{d.description}</p>}
      <section>
        <button type="button" onClick={() => dir.enter(n)}>
          <Icon name="Workflow" size={14} />
          Edit network
        </button>
        <button type="button" disabled={dir.group.lock} onClick={() => custom.unique(n)}>
          Make unique
        </button>
      </section>
      <button type="button" onClick={() => dir.enter(n, true)}>
        <Icon name="SlidersHorizontal" size={13} />
        Group properties
      </button>
    </div>
  );
}
