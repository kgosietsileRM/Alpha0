import { useState, useRef } from 'react';
import { closeDialog, modal, say } from '@/app/overlays';
import { confirmDialog } from '@/components/Fields';
import { Icon, tip, styleVars } from '@/components/controls';
import { safeName } from '@/engine/io';
import { exportFile } from '@/engine/exportFile';
import { copy } from '@/model/math';
import { useEditor, workingProject } from '@/state/editor';
import { mutate } from '@/state/history';
import type { NodeType } from './types';
import { ends } from './groupSlots';
import { bindTypes, bundled, cloneTypes, typeLimit, uses } from './modules';
import s from './CustomNodes.module.css';
import { TextInput } from '@/components/FormControls';

const storageKey = 'kinetic.node-library.1';
const byteLimit = 5_000_000;
interface Bundle {
  kineticCustomNodes: 1;
  root: string;
  roots?: string[];
  types: NodeType[];
}
const bytes = (s: string) => new TextEncoder().encode(s).length;
function checked(v: Bundle) {
  if (v?.kineticCustomNodes !== 1 || !Array.isArray(v.types) || !v.types.some((t) => t?.id === v.root))
    throw Error('Choose an Alpha0 .and node file');
  if (
    v.roots !== undefined &&
    (!Array.isArray(v.roots) ||
      !v.roots.length ||
      new Set(v.roots).size !== v.roots.length ||
      !v.roots.includes(v.root) ||
      v.roots.some((id) => typeof id !== 'string' || !v.types.some((t) => t.id === id)))
  )
    throw Error('Invalid node collection');
  bindTypes(v.types, [], true);
  const seen = new Set<string>(),
    pending = [...(v.roots ?? [v.root])],
    types = new Map(v.types.map((type) => [type.id, type]));
  while (pending.length) {
    const id = pending.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const type = types.get(id);
    if (!type) throw Error('Missing custom node definition');
    for (const node of type.body.nodes)
      if (node.kind === 'component' && node.component && !seen.has(node.component.id))
        pending.push(node.component.id);
  }
  if (seen.size !== v.types.length) throw Error('Node file contains unused definitions');
  return v;
}
export function fromFile(text: string) {
  if (bytes(text) > byteLimit) throw Error('Use a node file under 5 MB');
  return checked(
    JSON.parse(text, (k, v) => (['__proto__', 'prototype', 'constructor'].includes(k) ? undefined : v))
  );
}
function pack(type: NodeType, all: NodeType[]): Bundle {
  const types = copy(bundled(all, [type.id])) as NodeType[];
  // Exported snapshots are frozen: their metadata cannot be changed later.
  for (const t of types) t.exported = true;
  return { kineticCustomNodes: 1, root: type.id, types };
}
const root = (b: Bundle) => b.types.find((d) => d.id === b.root)!;
export function exportType(type: NodeType) {
  exportPack(pack(type, workingProject().nodeTypes ?? []));
}
function exportPack(bundle: Bundle) {
  const json = JSON.stringify(bundle);
  if (bytes(json) > byteLimit) return say('Use a definition smaller than 5 MB', 'Info');
  exportFile(
    new Blob([json], { type: 'application/json' }),
    safeName(bundle.roots && bundle.roots.length > 1 ? 'Node-collection' : root(bundle).name) + '.and'
  );
}
let temporary: Bundle[] = [];
let sessionOnly = false;
function readLibrary() {
  if (sessionOnly) return temporary;
  try {
    const cache = localStorage.getItem(storageKey);
    if (cache && bytes(cache) <= byteLimit) {
      const data = JSON.parse(cache);
      if (Array.isArray(data) && data.length <= 96) return data.map(checked);
    }
  } catch {
    /* Session-only storage in a restricted embed. */
  }
  return temporary;
}
function persist(items: Bundle[]) {
  const text = JSON.stringify(items);
  if (items.length > 96 || bytes(text) > byteLimit)
    throw Error('Local library is full. Export a file or remove a saved definition.');
  temporary = items;
  try {
    localStorage.setItem(storageKey, text);
    sessionOnly = false;
    return true;
  } catch {
    sessionOnly = true;
    return false;
  }
}
export function saveToLibrary(type: NodeType) {
  const project = workingProject(),
    list = readLibrary();
  const b = pack(type, project.nodeTypes ?? []);
  try {
    const stored = persist([b, ...list.filter((t) => t.root !== type.id)]);
    say(
      stored ? 'Saved to the custom node library' : 'Saved for this session · Export a file to keep it',
      'Component'
    );
    return true;
  } catch (e) {
    say(e instanceof Error ? e.message : 'Library unavailable', 'Info');
    return false;
  }
}
export function importPack(b: Bundle) {
  const project = workingProject();
  const { list, ids } = cloneTypes(b.types);
  if ((project.nodeTypes?.length ?? 0) + list.length > typeLimit) throw Error('Project node library is full');
  const type = list.find((t) => t.id === ids.get(b.root))!;
  const taken = new Set(project.nodeTypes?.map((t) => t.name));
  for (const t of list) {
    const original = t.name;
    let k = 2;
    while (taken.has(t.name)) t.name = original.slice(0, 55) + ' · ' + k++;
    taken.add(t.name);
  }
  mutate(() => {
    (project.nodeTypes ??= []).push(...list);
  }, `${type.name} added to the project`);
  return type;
}
type LibraryProps = {
  add: (d: NodeType) => void;
  locked: boolean;
  jump: (d: NodeType) => (() => void) | undefined;
};
function Library({ add, locked, jump }: LibraryProps) {
  const [saved, update] = useState(readLibrary),
    [page, tab] = useState<'Project' | 'Library'>('Project');
  const [q, filter] = useState(''),
    project = useEditor((st) => st.project),
    items = project.nodeTypes ?? [];
  const input = useRef<HTMLInputElement>(null);
  const all = uses(project).flatMap((g) => g.nodes);
  const choices = page === 'Library' ? saved.map(root) : items;
  const filtered = choices.filter((d) =>
    (d.name + ' ' + d.category + ' ' + d.description).toLowerCase().includes(q.trim().toLowerCase())
  );
  const refresh = () => update(readLibrary());
  function toggleHidden(d: NodeType) {
    if (page === 'Library') {
      const b = saved.find((x) => x.root === d.id);
      if (!b) return;
      try {
        const next = saved.map((x) => (x === b ? { ...x, types: x.types.map((t) => (t.id === d.id ? { ...t, hidden: !t.hidden } : t)) } : x));
        persist(next);
        refresh();
      } catch (e) {
        say(e instanceof Error ? e.message : 'Could not update the library copy', 'Info');
      }
      return;
    }
    mutate(() => {
      const target = (workingProject().nodeTypes ?? []).find((t) => t.id === d.id);
      if (target) target.hidden = !target.hidden;
    }, `${d.name} ${d.hidden ? 'shown in' : 'hidden from'} the node library`);
  }
  function install(b: Bundle) {
    try {
      importPack(b);
      tab('Project');
      filter('');
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not import the definition', 'Info');
    }
  }
  return (
    <div className={s.builder} data-custom-library="">
      <div className={s.tabs}>
        {(['Project', 'Library'] as const).map((t) => (
          <button
            type="button"
            key={t}
            aria-pressed={page === t}
            onClick={() => {
              tab(t);
              filter('');
            }}
          >
            {t}
            <small>{t === 'Project' ? items.length : saved.length}</small>
          </button>
        ))}
        <span className="flex" />
        {page === 'Project' && items.length > 0 && (
          <button
            className="button"
            type="button"
            onClick={() => {
              const types = copy(items);
              exportPack({ kineticCustomNodes: 1, root: types[0].id, roots: types.map((t) => t.id), types });
            }}
          >
            Export collection…
          </button>
        )}
        <button className="button" type="button" onClick={() => input.current?.click()}>
          <Icon name="FileInput" size={14} />
          Import…
        </button>
        <input
          hidden
          type="file"
          ref={input}
          accept=".and,.json"
          aria-label="Import custom nodes"
          onChange={async (e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (!f) return;
            try {
              if (f.size > byteLimit) throw Error('File too large');
              install(fromFile(await f.text()));
            } catch {
              say('Choose a valid .and node file under 5 MB', 'Info');
            }
          }}
        />
      </div>
      <TextInput
        placeholder="Filter by category, name or description"
        value={q}
        onChange={filter}
        ariaLabel="Search custom nodes"
      />
      <div className={s.library}>
        {filtered.map((d) => {
          const visit = jump(d);
          const b = saved.find((b) => b.root === d.id),
            count = all.filter((n) => n.component?.id === d.id).length;
          return (
            <section key={d.id} className={s.definition + (d.hidden ? ' ' + s.hiddenDef : '')}>
              <div className={s.logo}>
                <Icon name="Component" size={20} />
              </div>
              <div className={s.detail}>
                <b>{d.name}</b>
                <small>
                  {d.category} · {d.body.nodes.length - 2} nodes ·{' '}
                  {page === 'Project' ? `${count} placement${count === 1 ? '' : 's'}` : 'Saved copy'}
                  {d.hidden ? ' · Hidden from node library' : ''}
                </small>
                {d.description && <p>{d.description}</p>}
                <div>
                  {ends.map((k) => (
                    <span key={k}>
                      <Icon name={k === 'inputs' ? 'ArrowRightToLine' : 'ArrowUpRight'} size={12} />
                      {d[k].length} {k}
                    </span>
                  ))}
                </div>
              </div>
              <div className={s.buttons}>
                <button
                  type="button"
                  aria-pressed={!!d.hidden}
                  {...tip(d.hidden ? 'Show in node library' : 'Hide from node library')}
                  onClick={() => toggleHidden(d)}
                >
                  <Icon name={d.hidden ? 'EyeOff' : 'Eye'} size={14} />
                </button>
                {page === 'Project' ? (
                  <>
                    {visit && (
                      <button
                        type="button"
                        {...tip('Open group properties')}
                        onClick={() => {
                          closeDialog();
                          visit();
                        }}
                      >
                        <Icon name="SlidersHorizontal" />
                      </button>
                    )}
                    <button
                      type="button"
                      {...tip(b ? 'Update library copy' : 'Save to library')}
                      onClick={() => {
                        if (saveToLibrary(d)) refresh();
                      }}
                    >
                      <Icon name={b ? 'BookMarked' : 'BookOpenText'} />
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  {...tip('Export custom node')}
                  onClick={() => exportPack(page === 'Project' ? pack(d, items) : b!)}
                >
                  <Icon name="FileOutput" />
                </button>
                <button
                  type="button"
                  disabled={page === 'Project' && !!count}
                  {...tip(
                    page === 'Project' && count ? 'Remove placements before deleting' : 'Delete definition'
                  )}
                  onClick={() =>
                    confirmDialog(
                      'Remove ' + d.name,
                      `Remove this definition from the ${page.toLowerCase()}?`,
                      'Remove',
                      () => {
                        if (page === 'Library') {
                          persist(saved.filter((t) => t !== b));
                          refresh();
                        } else
                          mutate(() => {
                            workingProject().nodeTypes = items
                              .filter((v) => v.id !== d.id)
                              .map((v) => copy(v));
                          });
                      }
                    )
                  }
                >
                  <Icon name="Trash2" size={14} />
                </button>
                {page === 'Project' ? (
                  <button
                    type="button"
                    className={s.insert}
                    disabled={locked}
                    onClick={() => {
                      closeDialog();
                      add(d);
                    }}
                  >
                    Insert
                  </button>
                ) : (
                  <button type="button" className={s.insert} onClick={() => install(b!)}>
                    Add to project
                  </button>
                )}
              </div>
            </section>
          );
        })}
        {!filtered.length && (
          <div className={s.empty}>
            <Icon name="Component" size={32} />
            <b>
              {q
                ? 'No matches'
                : page === 'Project'
                  ? 'Build your first custom node'
                  : 'Save a node to reuse it'}
            </b>
            <p>
              {q
                ? 'Try another search.'
                : page === 'Project'
                  ? 'Select nodes and press Ctrl G, or import a .knodes.json file.'
                  : 'Use the book icon in Project to keep a snapshot on this device. In a restricted viewer, export a file for the next session.'}
            </p>
          </div>
        )}
      </div>
      <div className={s.info} style={styleVars({ '--tint': '#75d8bd' })}>
        <Icon name="Info" size={15} />
        {page === 'Project'
          ? 'Double-click a card title to edit the linked group. Click empty space inside for Group Properties.'
          : 'Library copies are independent. Import includes nested nodes, not the original project’s layers or media. Rebind these in the new project.'}
      </div>
    </div>
  );
}
export function showLibrary(add: LibraryProps['add'], locked: boolean, jump: LibraryProps['jump']) {
  modal('Custom node library', <Library add={add} locked={locked} jump={jump} />, {
    icon: 'Component',
    width: 695,
    live: true,
    nocancel: true,
    ok: 'Done',
  });
}
