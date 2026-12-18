import { confirmAction } from '@/components/Fields';
import { useGraphHistory } from './useGraphHistory';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/controls';
import { safeName } from '@/engine/io';
import { exportFile } from '@/engine/exportFile';
import { uid } from '@/model/math';
import { catalog, categories, portColors, specFor, type NodeKind } from '@/nodes/catalog';
import { connect, createNode, removeNodes } from '@/nodes/graph';
import { cable } from '@/nodes/layout';
import type { GraphNode, NodeGraph } from '@/nodes/types';
import artist from '@/nodes/NodeEditor.module.css';
import card from '@/nodes/NodeCard.module.css';
import {
  builtinCreative,
  creativeNodeKinds,
  installCreative,
  parseCreative,
  parseCreativeDraft,
  validateCreative,
  type CreativeKind,
  type CreativePackage,
} from './creativePlugins';
import { localItems, type LocalItem } from './library';
import { CreativePreview } from './CreativePreview';
import { PluginPanel } from './PluginPanel';
import { GraphNavigator } from './GraphNavigator';
import { DeveloperNodeLibrary } from './DeveloperNodeLibrary';
import { parsePlugin, upgradePlugin, requiredActions, actionLabels } from './plugins';
import s from './DeveloperGraph.module.css';
import c from './CreativeDeveloper.module.css';

const key = 'alpha0.developer.creative.v1';
const W = 230,
  HEADER = 34,
  ROW = 27;
const fresh = (kind: CreativeKind): CreativePackage => ({
  ...builtinCreative(kind),
  id: `creative_${uid()}`,
  name: `My ${kind} plugin`,
  author: '',
  version: '0.1.0',
});
function load(): CreativePackage {
  try {
    return parseCreativeDraft(localStorage.getItem(key) || '');
  } catch {
    return fresh('sound');
  }
}
function height(node: GraphNode) {
  const spec = specFor(node);
  return HEADER + Math.max(spec.inputs.length, spec.outputs.length, 1) * ROW + 8;
}
export function CreativeDeveloper() {
  const history = useGraphHistory(load);
  const doc = history.value,
    setDoc = history.set;
  const [selected, setSelected] = useState<string>();
  const [source, setSource] = useState<{ id: string; port: string }>();
  const [wireDrag, setWireDrag] = useState<{ id: string; port: string; x: number; y: number }>();
  const suppressClick = useRef(false);
  const [message, setMessage] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [showInspector, setShowInspector] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<'properties' | 'pages'>('properties');
  const [showNodes, setShowNodes] = useState(true);
  const [activePage, setActivePage] = useState('main');
  const [library, setLibrary] = useState<LocalItem[] | null>(null);
  const [panelLibrary, setPanelLibrary] = useState<LocalItem[] | null>(null);
  const [view, setView] = useState({ x: 40, y: 40, zoom: 0.8 });
  const input = useRef<HTMLInputElement>(null),
    canvas = useRef<HTMLDivElement>(null);
  const pan = useRef<{ x: number; y: number; ox: number; oy: number } | undefined>(undefined);
  const dragging = useRef<{ id: string; x: number; y: number; ox: number; oy: number } | undefined>(
    undefined
  );
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(doc));
    } catch {
      setMessage('Draft could not be saved in browser storage.');
    }
  }, [doc]);
  const active = doc.workspace?.pages.find((p) => p.id === activePage);
  const pageId = active ? activePage : 'main';
  const graph = active?.graph ?? doc.graph,
    node = graph.nodes.find((n) => n.id === selected);
  function switchPage(id: string) {
    setActivePage(id);
    setSelected(undefined);
    setSource(undefined);
    setView({ x: 40, y: 40, zoom: 0.8 });
  }
  function addPage() {
    if ((doc.workspace?.pages.length ?? 0) >= 15) {
      setMessage('Graph page limit reached.');
      return;
    }
    const id = uid(),
      name = `Page ${(doc.workspace?.pages.length ?? 0) + 2}`;
    setDoc((d) => ({
      ...d,
      workspace: {
        pages: [...(d.workspace?.pages ?? []), { id, name, graph: { version: 1, nodes: [], links: [] } }],
        variables: d.workspace?.variables ?? [],
      },
    }));
    switchPage(id);
    setInspectorTab('pages');
  }
  function duplicatePage() {
    if ((doc.workspace?.pages.length ?? 0) >= 15) {
      setMessage('Graph page limit reached.');
      return;
    }
    const id = uid();
    const copy = structuredClone(graph);
    const name = `${active?.name ?? 'Main'} copy`.slice(0, 80);
    setDoc((d) => ({
      ...d,
      workspace: {
        pages: [...(d.workspace?.pages ?? []), { id, name, graph: copy }],
        variables: [
          ...(d.workspace?.variables ?? []),
          ...(d.workspace?.variables ?? [])
            .filter((v) => v.scope === pageId)
            .map((v) => ({ ...v, id: uid(), scope: id })),
        ],
      },
    }));
    switchPage(id);
    setInspectorTab('pages');
  }
  function movePage(direction: -1 | 1) {
    setDoc((d) => {
      if (!d.workspace) return d;
      const pages = [...d.workspace.pages];
      const index = pages.findIndex((p) => p.id === pageId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= pages.length) return d;
      [pages[index], pages[target]] = [pages[target], pages[index]];
      return { ...d, workspace: { ...d.workspace, pages } };
    });
  }
  function updateGraph(edit: (g: NodeGraph) => void) {
    setDoc((d) => {
      if (pageId !== 'main') {
        const page = d.workspace?.pages.find((p) => p.id === pageId);
        if (!page || !d.workspace) return d;
        const g = structuredClone(page.graph);
        edit(g);
        return {
          ...d,
          workspace: {
            ...d.workspace,
            pages: d.workspace.pages.map((p) => (p.id === pageId ? { ...p, graph: g } : p)),
          },
        };
      }
      const g = structuredClone(d.graph);
      edit(g);
      const controls = d.controls?.filter((item) => g.nodes.some((node) => node.id === item.node));
      const bindings = d.bindings?.filter((item) => g.nodes.some((node) => node.id === item.node));
      const numberBindings = d.numberBindings?.filter((item) =>
        g.nodes.some((node) => node.id === item.node)
      );
      return {
        ...d,
        graph: g,
        ...(controls ? { controls } : {}),
        ...(bindings ? { bindings } : {}),
        ...(numberBindings ? { numberBindings } : {}),
      };
    });
  }
  function link(from: { id: string; port: string }, to: string, input: string) {
    if (
      pageId === 'main' &&
      (doc.controls?.some((control) => control.node === to && control.input === input) ||
        doc.bindings?.some((binding) => binding.node === to && binding.input === input) ||
        doc.numberBindings?.some((binding) => binding.node === to && binding.input === input))
    ) {
      setMessage('Remove the exposed control or panel binding before connecting this input.');
      setSource(undefined);
      return;
    }
    const next = structuredClone(graph);
    const issue = connect(next, { from: from.id, output: from.port, to, input });
    if (issue) setMessage(issue);
    else {
      updateGraph((g) => {
        g.nodes = next.nodes;
        g.links = next.links;
      });
      setMessage('Connected.');
    }
    setSource(undefined);
  }
  function startWire(e: React.PointerEvent, from: { id: string; port: string }) {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    const move = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) moved = true;
      const r = canvas.current?.getBoundingClientRect();
      if (moved && r)
        setWireDrag({
          ...from,
          x: (event.clientX - r.left - view.x) / view.zoom,
          y: (event.clientY - r.top - view.y) / view.zoom,
        });
    };
    const up = (event: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setWireDrag(undefined);
      if (!moved) return;
      suppressClick.current = true;
      setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      const target = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>('[data-creative-input-node]');
      if (target?.dataset.creativeInputNode && target.dataset.creativeInputPort)
        link(from, target.dataset.creativeInputNode, target.dataset.creativeInputPort);
      else {
        setSource(undefined);
        setMessage('Connection cancelled.');
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  function add(kind: NodeKind) {
    if (graph.nodes.length >= 64) {
      setMessage('Creative graphs are limited to 64 nodes.');
      return;
    }
    const n = createNode(kind, 40, 40);
    outer: for (let row = 0; row < 100; row++) {
      for (let col = 0; col < 5; col++) {
        const x = 40 + col * 280,
          y = 40 + row * 300;
        if (
          graph.nodes.every(
            (other) =>
              x >= other.x + W + 30 ||
              other.x >= x + W + 30 ||
              y >= other.y + height(other) + 30 ||
              other.y >= y + height(n) + 30
          )
        ) {
          n.x = x;
          n.y = y;
          break outer;
        }
      }
    }
    updateGraph((g) => g.nodes.push(n));
    setSelected(n.id);
    setInspectorTab('properties');
    setShowAdd(false);
  }
  function zoomCenter(factor: number) {
    const el = canvas.current;
    if (!el) return;
    const x = el.clientWidth / 2,
      y = el.clientHeight / 2;
    setView((v) => {
      const zoom = Math.max(0.18, Math.min(2, v.zoom * factor));
      return { x: x - ((x - v.x) * zoom) / v.zoom, y: y - ((y - v.y) * zoom) / v.zoom, zoom };
    });
  }
  function fit(target = graph) {
    const el = canvas.current;
    if (!el || !target.nodes.length) return;
    const x = Math.min(...target.nodes.map((n) => n.x)),
      y = Math.min(...target.nodes.map((n) => n.y));
    const w = Math.max(...target.nodes.map((n) => n.x + W)) - x,
      h = Math.max(...target.nodes.map((n) => n.y + height(n))) - y;
    const zoom = Math.max(0.18, Math.min(1.3, (el.clientWidth - 80) / w, (el.clientHeight - 80) / h));
    setView({
      x: (el.clientWidth - w * zoom) / 2 - x * zoom,
      y: (el.clientHeight - h * zoom) / 2 - y * zoom,
      zoom,
    });
  }
  function open(raw: string) {
    const p = parseCreative(raw);
    setDoc(p);
    setActivePage('main');
    setSelected(undefined);
    setSource(undefined);
    setLibrary(null);
    setMessage('Creative graph opened.');
    requestAnimationFrame(() => fit(p.graph));
  }
  async function replace(kind: CreativeKind) {
    if (
      !(await confirmAction(
        'Confirm',
        'Replace the current creative draft? Export it first to keep it.',
        'Continue'
      ))
    )
      return;
    setDoc(fresh(kind));
    setActivePage('main');
    setSelected(undefined);
    setSource(undefined);
    setMessage('New creative draft.');
  }
  async function showLocal() {
    try {
      const items = await localItems(),
        found: LocalItem[] = [];
      for (const item of items) {
        if (!item.name.toLowerCase().endsWith('.a0x') || item.file.size > 100000) continue;
        try {
          parseCreative(await item.file.text());
          found.push(item);
        } catch {
          /* other packages */
        }
      }
      setLibrary(found);
    } catch {
      setMessage('Could not read local library.');
    }
  }
  async function showPanelLibrary() {
    try {
      const found: LocalItem[] = [];
      for (const item of await localItems()) {
        if (!item.name.toLowerCase().endsWith('.a0x') || item.file.size > 100000) continue;
        try {
          parsePlugin(await item.file.text());
          found.push(item);
        } catch {
          /* not a panel */
        }
      }
      setPanelLibrary(found);
    } catch {
      setMessage('Could not read the panel library.');
    }
  }
  function clean() {
    return validateCreative(doc);
  }
  return (
    <div
      className={s.root}
      onFocusCapture={(e) => {
        if ((e.target as HTMLElement).matches('input:not([type=checkbox]):not([type=file]),textarea'))
          history.begin();
      }}
      onBlurCapture={(e) => {
        if ((e.target as HTMLElement).matches('input:not([type=checkbox]):not([type=file]),textarea'))
          history.end();
      }}
    >
      <div className={s.modebar}>
        <button
          className={s.tool}
          aria-label="Undo graph edit"
          title="Undo graph edit"
          disabled={!history.canUndo}
          onClick={history.undo}
        >
          <Icon name="Undo2" size={15} />
        </button>
        <button
          className={s.tool}
          aria-label="Redo graph edit"
          title="Redo graph edit"
          disabled={!history.canRedo}
          onClick={history.redo}
        >
          <Icon name="Redo2" size={15} />
        </button>
        <span className={s.modeTitle}>
          <Icon name="Workflow" size={15} />
          <strong>Creative Graph</strong>
        </span>
        <span className={s.rule} />
        <button
          type="button"
          className={s.iconButton}
          aria-label={showNodes ? 'Hide graph nodes' : 'Show graph nodes'}
          title="Graph nodes"
          aria-pressed={showNodes}
          onClick={() => setShowNodes((v) => !v)}
        >
          <Icon name={showNodes ? 'PanelLeftClose' : 'PanelLeftOpen'} size={16} />
        </button>
        <div className={s.addWrap}>
          <button
            className={s.addButton}
            onClick={() => {
              setShowAdd(!showAdd);
            }}
            aria-expanded={showAdd}
          >
            <Icon name="Plus" size={14} />
            Add Node
          </button>
          {showAdd && (
            <DeveloperNodeLibrary
              searchLabel="Search creative nodes"
              onClose={(restoreFocus) => {
                setShowAdd(false);
                if (restoreFocus) canvas.current?.focus({ preventScroll: true });
              }}
              groups={[...new Set(creativeNodeKinds.map((k) => catalog[k].category))].map((title) => {
                const [icon, color] = categories[title as keyof typeof categories] ?? categories.Custom;
                return { title, icon, color };
              })}
              choices={creativeNodeKinds.map((k) => {
                const spec = catalog[k],
                  color = categories[spec.category as keyof typeof categories]?.[1] ?? '#65508d';
                return {
                  id: k,
                  title: spec.title,
                  category: spec.category,
                  icon: spec.icon,
                  color,
                  description: spec.description,
                  add: () => add(k),
                };
              })}
            />
          )}
        </div>
        <label className={c.selectLabel}>
          New{' '}
          <select
            aria-label="New creative graph"
            value=""
            onChange={(e) => {
              if (e.target.value) replace(e.target.value as CreativeKind);
              e.target.value = '';
            }}
          >
            <option value="">Choose starter</option>
            <option value="sound">Sound</option>
            <option value="photo">Photo</option>
            <option value="vector">Vector</option>
          </select>
        </label>
        <button className={s.tool} onClick={() => input.current?.click()}>
          <Icon name="FolderOpen" size={15} /> Open
        </button>
        <input
          hidden
          ref={input}
          type="file"
          accept=".a0x,application/json"
          aria-label="Open creative plugin file"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f || !(await confirmAction('Confirm', 'Replace the current creative draft?', 'Continue')))
              return;
            if (f.size > 100000) {
              setMessage('Plugin exceeds 100 KB');
              return;
            }
            void f
              .text()
              .then(open)
              .catch((err: unknown) => setMessage(err instanceof Error ? err.message : 'Invalid plugin'));
          }}
        />
        <div className={s.addWrap}>
          <button
            className={s.tool}
            onClick={() => (library ? setLibrary(null) : void showLocal())}
            aria-expanded={library !== null}
          >
            <Icon name="Library" size={15} /> Local plugins
          </button>
          {library !== null && (
            <div className={`${s.addMenu} ${c.nodeMenu}`} role="menu" aria-label="Local creative plugins">
              {!library.length && <small>No creative plugins found</small>}
              {library.map((item) => (
                <button
                  role="menuitem"
                  key={item.id}
                  onClick={async () => {
                    if (!(await confirmAction('Confirm', 'Replace the current creative draft?', 'Continue')))
                      return;
                    void item.file
                      .text()
                      .then(open)
                      .catch((err: unknown) =>
                        setMessage(err instanceof Error ? err.message : 'Could not open plugin')
                      );
                  }}
                >
                  {item.name}
                  {item.installed ? ' · Installed' : ''}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          className={s.tool}
          onClick={() => {
            try {
              const p = clean();
              void exportFile(
                new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }),
                safeName(p.name) + '.a0x'
              );
            } catch (e) {
              setMessage(e instanceof Error ? e.message : 'Invalid graph');
            }
          }}
        >
          <Icon name="Download" size={15} /> Export .a0x
        </button>
        <button
          className={s.tool}
          onClick={async () => {
            try {
              const p = clean();
              if (
                !(await confirmAction(
                  'Confirm',
                  `Install ${p.name} ${p.version}?\nPanel actions: ${
                    p.panel
                      ? requiredActions(p.panel)
                          .map((action) => actionLabels[action])
                          .join(', ') || 'None'
                      : 'None'
                  }. This graph uses validated built-in nodes only.`,
                  'Continue'
                ))
              )
                return;
              void installCreative(p)
                .then(() =>
                  setMessage(
                    'Creative plugin installed. Use it in Artist → Node Graph → Presets → Installed plugins.'
                  )
                )
                .catch((e: unknown) => setMessage(e instanceof Error ? e.message : 'Installation failed'));
            } catch (e) {
              setMessage(e instanceof Error ? e.message : 'Invalid graph');
            }
          }}
        >
          <Icon name="PackagePlus" size={15} /> Install locally
        </button>
        <div className={s.spacer} />
        <span className={s.safe}>
          <Icon name="ShieldCheck" size={13} /> Validated runtime
        </span>
        <button
          className={s.iconButton}
          aria-label={showInspector ? 'Hide properties' : 'Show properties'}
          aria-pressed={showInspector}
          title="Toggle properties (N)"
          onClick={() => setShowInspector(!showInspector)}
        >
          <Icon name={showInspector ? 'PanelRightClose' : 'PanelRightOpen'} size={16} />
        </button>
      </div>
      <div className={artist.workspace}>
        {showNodes && (
          <GraphNavigator
            name={doc.name}
            selected={selected}
            onClose={() => setShowNodes(false)}
            repository={
              <section className={s.repo} aria-label="Codebase local repository">
                <div className={s.repoTitle}>
                  <Icon name="FolderTree" size={14} />
                  <strong>CODEBASE</strong>
                  <button
                    type="button"
                    className={s.iconButton}
                    aria-label="Add creative graph page"
                    onClick={addPage}
                  >
                    <Icon name="Plus" size={14} />
                  </button>
                </div>
                <button
                  type="button"
                  className={s.repoPage}
                  aria-current={pageId === 'main' ? 'page' : undefined}
                  onClick={() => {
                    switchPage('main');
                    setInspectorTab('properties');
                  }}
                >
                  <Icon name="Workflow" size={13} />
                  <span>Main</span>
                  <small>Creative graph</small>
                </button>
                {(doc.workspace?.pages ?? []).map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    className={s.repoPage}
                    aria-current={pageId === p.id ? 'page' : undefined}
                    onClick={() => switchPage(p.id)}
                  >
                    <Icon name="Workflow" size={13} />
                    <span>{p.name}</span>
                  </button>
                ))}
              </section>
            }
            items={graph.nodes.map((n) => ({
              id: n.id,
              title: specFor(n).title,
              detail: n.kind,
              color: categories[specFor(n).category as keyof typeof categories]?.[1] ?? '#83b8ad',
            }))}
            onSelect={(id) => {
              const n = graph.nodes.find((item) => item.id === id),
                el = canvas.current;
              setSelected(id);
              setInspectorTab('properties');
              if (n && el)
                setView((v) => ({
                  ...v,
                  x: el.clientWidth / 2 - (n.x + W / 2) * v.zoom,
                  y: el.clientHeight / 2 - (n.y + height(n) / 2) * v.zoom,
                }));
              canvas.current?.focus();
            }}
          />
        )}
        <div
          ref={canvas}
          className={artist.canvas}
          aria-label="Creative developer graph"
          tabIndex={0}
          onWheel={(e) => {
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect(),
              x = e.clientX - r.left,
              y = e.clientY - r.top;
            setView((v) => {
              const z = Math.max(0.18, Math.min(2, v.zoom * Math.exp(-e.deltaY * 0.0015)));
              return { x: x - ((x - v.x) * z) / v.zoom, y: y - ((y - v.y) * z) / v.zoom, zoom: z };
            });
          }}
          onKeyDown={(e) => {
            if ((e.target as HTMLElement).closest('input,select,textarea')) return;
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
              e.preventDefault();
              e.stopPropagation();
              if (e.shiftKey) history.redo();
              else history.undo();
              return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
              e.preventDefault();
              e.stopPropagation();
              history.redo();
              return;
            }
            if (e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'a') {
              e.preventDefault();
              setShowAdd(true);
              return;
            }
            if (!e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'n') {
              e.preventDefault();
              setShowInspector((v) => !v);
              return;
            }
            if (e.key.toLowerCase() === 'f') {
              e.preventDefault();
              fit();
            }
            if (e.key === 'Escape') setSource(undefined);
            if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
              e.preventDefault();
              updateGraph((g) => removeNodes(g, [selected]));
              setSelected(undefined);
            }
          }}
          onPointerDown={(e) => {
            if (
              (e.button === 1 || (e.button === 0 && e.altKey)) &&
              !(e.target as HTMLElement).closest('article')
            ) {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              pan.current = { x: e.clientX, y: e.clientY, ox: view.x, oy: view.y };
            } else if (e.target === e.currentTarget) {
              setSelected(undefined);
            }
          }}
          onPointerMove={(e) => {
            if (pan.current) {
              const p = pan.current;
              setView((v) => ({ ...v, x: p.ox + e.clientX - p.x, y: p.oy + e.clientY - p.y }));
            }
          }}
          onPointerUp={() => {
            pan.current = undefined;
          }}
          onPointerCancel={() => {
            pan.current = undefined;
          }}
        >
          <div
            className={artist.world}
            style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.zoom})` }}
          >
            <svg className={artist.wires} width="1" height="1" aria-hidden="true">
              {graph.links.map((l, i) => {
                const a = graph.nodes.find((n) => n.id === l.from),
                  b = graph.nodes.find((n) => n.id === l.to);
                if (!a || !b) return null;
                const oi = specFor(a).outputs.findIndex((p) => p.id === l.output),
                  ii = specFor(b).inputs.findIndex((p) => p.id === l.input);
                if (oi < 0 || ii < 0) return null;
                return (
                  <path
                    key={i}
                    d={cable(
                      { x: a.x + W, y: a.y + HEADER + ROW * (oi + 0.5) },
                      { x: b.x, y: b.y + HEADER + ROW * (ii + 0.5) }
                    )}
                    className={s.cable}
                  />
                );
              })}
              {wireDrag &&
                (() => {
                  const n = graph.nodes.find((node) => node.id === wireDrag.id);
                  if (!n) return null;
                  const i = specFor(n).outputs.findIndex((port) => port.id === wireDrag.port);
                  return i < 0 ? null : (
                    <path
                      className={s.pendingCable}
                      d={cable(
                        { x: n.x + W, y: n.y + HEADER + ROW * (i + 0.5) },
                        { x: wireDrag.x, y: wireDrag.y }
                      )}
                    />
                  );
                })()}
            </svg>
            {graph.nodes.map((n) => {
              const spec = specFor(n),
                color = categories[spec.category as keyof typeof categories]?.[1] || '#306759';
              return (
                <article
                  key={n.id}
                  className={`${card.node} ${selected === n.id ? card.selected : ''}`}
                  data-creative-node={n.kind}
                  style={
                    {
                      left: n.x,
                      top: n.y,
                      width: W,
                      height: height(n),
                      '--heading': color,
                      '--header': `${HEADER}px`,
                    } as React.CSSProperties
                  }
                  onPointerDown={() => {
                    setSelected(n.id);
                    setInspectorTab('properties');
                  }}
                >
                  <header
                    className={card.header}
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).closest('button')) return;
                      e.stopPropagation();
                      setSelected(n.id);
                      setInspectorTab('properties');
                      e.currentTarget.setPointerCapture(e.pointerId);
                      history.begin();
                      dragging.current = { id: n.id, x: e.clientX, y: e.clientY, ox: n.x, oy: n.y };
                    }}
                    onPointerMove={(e) => {
                      const d = dragging.current;
                      if (!d || d.id !== n.id) return;
                      updateGraph((g) => {
                        const target = g.nodes.find((x) => x.id === n.id);
                        if (target) {
                          target.x = Math.round(
                            Math.max(-1e6, Math.min(1e6, d.ox + (e.clientX - d.x) / view.zoom))
                          );
                          target.y = Math.round(
                            Math.max(-1e6, Math.min(1e6, d.oy + (e.clientY - d.y) / view.zoom))
                          );
                        }
                      });
                    }}
                    onPointerUp={() => {
                      dragging.current = undefined;
                      history.end();
                    }}
                    onPointerCancel={() => {
                      dragging.current = undefined;
                      history.end();
                    }}
                  >
                    <Icon name={spec.icon} size={14} />
                    <strong>{spec.title}</strong>
                    <button
                      aria-label={`Delete ${spec.title}`}
                      onClick={() => {
                        updateGraph((g) => removeNodes(g, [n.id]));
                        setSelected(undefined);
                      }}
                    >
                      ×
                    </button>
                  </header>
                  <div className={c.ports}>
                    {Array.from({ length: Math.max(spec.inputs.length, spec.outputs.length, 1) }, (_, i) => {
                      const a = spec.inputs[i],
                        b = spec.outputs[i];
                      return (
                        <div className={c.portRow} key={i}>
                          <span>
                            {a && (
                              <>
                                <button
                                  aria-label={`${spec.title} ${a.title} input`}
                                  data-creative-input-node={n.id}
                                  data-creative-input-port={a.id}
                                  className={c.dot}
                                  style={{ background: portColors[a.type] }}
                                  onClick={() => {
                                    if (!source) {
                                      updateGraph((g) => {
                                        g.links = g.links.filter((l) => l.to !== n.id || l.input !== a.id);
                                      });
                                      setMessage('Input disconnected.');
                                      return;
                                    }
                                    link(source, n.id, a.id);
                                  }}
                                />{' '}
                                {a.title}
                              </>
                            )}
                          </span>
                          <span>
                            {b && (
                              <>
                                {b.title}{' '}
                                <button
                                  aria-label={`${spec.title} ${b.title} output`}
                                  className={c.dot}
                                  style={{ background: portColors[b.type] }}
                                  aria-pressed={source?.id === n.id && source.port === b.id}
                                  onPointerDown={(e) => startWire(e, { id: n.id, port: b.id })}
                                  onClick={() =>
                                    !suppressClick.current &&
                                    setSource(
                                      source?.id === n.id && source.port === b.id
                                        ? undefined
                                        : { id: n.id, port: b.id }
                                    )
                                  }
                                />
                              </>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
        {showInspector && (
          <aside className={c.inspector} aria-label="Creative graph properties">
            <h3>Inspector</h3>
            <div role="tablist" className={s.inspectorTabs} aria-label="Creative inspector">
              <button
                role="tab"
                aria-selected={inspectorTab === 'properties'}
                onClick={() => setInspectorTab('properties')}
              >
                Properties
              </button>
              <button
                role="tab"
                aria-selected={inspectorTab === 'pages'}
                onClick={() => setInspectorTab('pages')}
              >
                Pages &amp; variables
              </button>
            </div>
            {inspectorTab === 'pages' ? (
              <div className={c.fields} role="tabpanel" aria-label="Creative pages and variables">
                <h3>GRAPH PAGES</h3>
                {pageId === 'main' ? (
                  <p>Main · Creative graph</p>
                ) : (
                  <label>
                    Current page name
                    <input
                      aria-label="Creative page name"
                      maxLength={80}
                      value={active?.name ?? ''}
                      onChange={(e) => {
                        const name = e.target.value;
                        setDoc((d) => ({
                          ...d,
                          workspace: {
                            pages: (d.workspace?.pages ?? []).map((p) =>
                              p.id === pageId ? { ...p, name } : p
                            ),
                            variables: d.workspace?.variables ?? [],
                          },
                        }));
                      }}
                    />
                  </label>
                )}
                <button type="button" className="button" onClick={addPage}>
                  Add creative page
                </button>
                <button
                  type="button"
                  className="button"
                  onClick={duplicatePage}
                  disabled={
                    (doc.workspace?.pages.length ?? 0) >= 15 ||
                    (doc.workspace?.variables.length ?? 0) +
                      (doc.workspace?.variables.filter((v) => v.scope === pageId).length ?? 0) >
                      64
                  }
                >
                  Duplicate creative page
                </button>
                {pageId !== 'main' && (
                  <div>
                    <button
                      type="button"
                      className="button"
                      onClick={() => movePage(-1)}
                      disabled={(doc.workspace?.pages.findIndex((p) => p.id === pageId) ?? -1) <= 0}
                    >
                      Move page up
                    </button>
                    <button
                      type="button"
                      className="button"
                      onClick={() => movePage(1)}
                      disabled={
                        (doc.workspace?.pages.findIndex((p) => p.id === pageId) ?? -1) >=
                        (doc.workspace?.pages.length ?? 0) - 1
                      }
                    >
                      Move page down
                    </button>
                  </div>
                )}
                {pageId !== 'main' && (
                  <button
                    type="button"
                    className="button"
                    onClick={async () => {
                      if (
                        !(await confirmAction(
                          'Confirm',
                          'Delete this creative page and its page variables?',
                          'Continue'
                        ))
                      )
                        return;
                      setDoc((d) => ({
                        ...d,
                        workspace: {
                          pages: (d.workspace?.pages ?? []).filter((p) => p.id !== pageId),
                          variables: (d.workspace?.variables ?? []).filter((v) => v.scope !== pageId),
                        },
                      }));
                      switchPage('main');
                    }}
                  >
                    Delete creative page
                  </button>
                )}
                <h3>VARIABLES</h3>
                {(doc.workspace?.variables ?? []).map((v) => (
                  <div key={v.id} className={s.variableCard}>
                    <label>
                      Name
                      <input
                        aria-label="Creative variable name"
                        maxLength={80}
                        value={v.name}
                        onChange={(e) => {
                          const name = e.target.value;
                          setDoc((d) => ({
                            ...d,
                            workspace: {
                              pages: d.workspace?.pages ?? [],
                              variables: (d.workspace?.variables ?? []).map((x) =>
                                x.id === v.id ? { ...x, name } : x
                              ),
                            },
                          }));
                        }}
                      />
                    </label>
                    <label>
                      Scope
                      <select
                        aria-label={`Creative scope for ${v.name}`}
                        value={v.scope}
                        onChange={(e) => {
                          const scope = e.target.value;
                          setDoc((d) => ({
                            ...d,
                            workspace: {
                              pages: d.workspace?.pages ?? [],
                              variables: (d.workspace?.variables ?? []).map((x) =>
                                x.id === v.id ? { ...x, scope } : x
                              ),
                            },
                          }));
                        }}
                      >
                        <option value="global">Plugin-wide</option>
                        <option value="main">Main · page</option>
                        {(doc.workspace?.pages ?? []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · page
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Type
                      <select
                        aria-label={`Creative type for ${v.name}`}
                        value={typeof v.value}
                        onChange={(e) => {
                          const type = e.target.value;
                          setDoc((d) => ({
                            ...d,
                            workspace: {
                              pages: d.workspace?.pages ?? [],
                              variables: (d.workspace?.variables ?? []).map((x) =>
                                x.id === v.id
                                  ? { ...x, value: type === 'number' ? 0 : type === 'boolean' ? false : '' }
                                  : x
                              ),
                            },
                          }));
                        }}
                      >
                        <option value="number">Number</option>
                        <option value="boolean">Boolean</option>
                        <option value="string">Text</option>
                      </select>
                    </label>
                    {typeof v.value === 'boolean' ? (
                      <label>
                        <input
                          type="checkbox"
                          aria-label={`Creative value for ${v.name}`}
                          checked={v.value}
                          onChange={(e) => {
                            const value = e.target.checked;
                            setDoc((d) => ({
                              ...d,
                              workspace: {
                                pages: d.workspace?.pages ?? [],
                                variables: (d.workspace?.variables ?? []).map((x) =>
                                  x.id === v.id ? { ...x, value } : x
                                ),
                              },
                            }));
                          }}
                        />{' '}
                        Default value
                      </label>
                    ) : (
                      <label>
                        Default value
                        <input
                          aria-label={`Creative value for ${v.name}`}
                          type={typeof v.value === 'number' ? 'number' : 'text'}
                          maxLength={400}
                          value={v.value}
                          onChange={(e) => {
                            const value =
                              typeof v.value === 'number' ? e.target.valueAsNumber : e.target.value;
                            if (typeof value === 'number' && !Number.isFinite(value)) return;
                            setDoc((d) => ({
                              ...d,
                              workspace: {
                                pages: d.workspace?.pages ?? [],
                                variables: (d.workspace?.variables ?? []).map((x) =>
                                  x.id === v.id ? { ...x, value } : x
                                ),
                              },
                            }));
                          }}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      className="button"
                      aria-label={`Remove creative variable ${v.name}`}
                      onClick={() =>
                        setDoc((d) => ({
                          ...d,
                          workspace: {
                            pages: d.workspace?.pages ?? [],
                            variables: (d.workspace?.variables ?? []).filter((x) => x.id !== v.id),
                          },
                        }))
                      }
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="button"
                  disabled={(doc.workspace?.variables.length ?? 0) >= 64}
                  onClick={() =>
                    setDoc((d) => ({
                      ...d,
                      workspace: {
                        pages: d.workspace?.pages ?? [],
                        variables: [
                          ...(d.workspace?.variables ?? []),
                          {
                            id: uid(),
                            name: `Variable ${(d.workspace?.variables.length ?? 0) + 1}`,
                            scope: 'global',
                            value: 0,
                          },
                        ],
                      },
                    }))
                  }
                >
                  Add creative variable
                </button>
                <p>
                  Pages and defaults are saved with the plugin. Artist currently evaluates only Main; extra
                  pages and variables are not linked to its runtime.
                </p>
              </div>
            ) : (
              <div
                className={c.fields}
                role="tabpanel"
                aria-label={node ? 'Selected creative node properties' : 'Creative plugin properties'}
              >
                {!node && (
                  <>
                    {(['name', 'id', 'author', 'version', 'description'] as const).map((k) => (
                      <label key={k}>
                        {k[0].toUpperCase() + k.slice(1)}
                        <input
                          aria-label={`Creative plugin ${k}`}
                          value={doc[k]}
                          maxLength={k === 'description' ? 400 : k === 'id' ? 64 : k === 'version' ? 40 : 80}
                          onChange={(e) => setDoc((d) => ({ ...d, [k]: e.target.value }))}
                        />
                      </label>
                    ))}
                    <label>
                      Category
                      <select
                        aria-label="Creative plugin category"
                        value={doc.kind}
                        onChange={(e) => setDoc((d) => ({ ...d, kind: e.target.value as CreativeKind }))}
                      >
                        <option value="sound">Sound</option>
                        <option value="photo">Photo</option>
                        <option value="vector">Vector</option>
                      </select>
                    </label>
                    <div className={c.linkedPanel}>
                      <strong>LINKED PANEL GRAPH</strong>
                      <p>
                        Attach a locally saved panel graph, then bind its toggles or sliders to unconnected
                        node inputs.
                      </p>
                      <button
                        type="button"
                        onClick={() => (panelLibrary ? setPanelLibrary(null) : void showPanelLibrary())}
                      >
                        Choose local panel
                      </button>
                      {panelLibrary && (
                        <div role="menu" aria-label="Panel graphs to link">
                          {panelLibrary.length === 0 && (
                            <small>No local panel graphs. Install one from Panel graph first.</small>
                          )}
                          {panelLibrary.map((item) => (
                            <button
                              role="menuitem"
                              key={item.id}
                              onClick={async () => {
                                if (
                                  doc.panel &&
                                  !(await confirmAction(
                                    'Confirm',
                                    'Replace the linked panel and remove its bindings?',
                                    'Continue'
                                  ))
                                )
                                  return;
                                void item.file
                                  .text()
                                  .then((raw) => {
                                    const panel = upgradePlugin(parsePlugin(raw), uid);
                                    setDoc((d) => ({ ...d, panel, bindings: [], numberBindings: [] }));
                                    setPanelLibrary(null);
                                  })
                                  .catch((error: unknown) =>
                                    setMessage(
                                      error instanceof Error ? error.message : 'Could not link panel'
                                    )
                                  );
                              }}
                            >
                              {item.name}
                            </button>
                          ))}
                        </div>
                      )}
                      {doc.panel && (
                        <>
                          <small>
                            {doc.panel.name} ·{' '}
                            {(doc.bindings?.length ?? 0) + (doc.numberBindings?.length ?? 0)} bindings
                          </small>
                          <button
                            type="button"
                            onClick={async () => {
                              if (
                                await confirmAction(
                                  'Confirm',
                                  'Unlink panel and remove all bindings?',
                                  'Continue'
                                )
                              )
                                setDoc((d) => {
                                  const next = { ...d };
                                  delete next.panel;
                                  delete next.bindings;
                                  delete next.numberBindings;
                                  return next;
                                });
                            }}
                          >
                            Unlink panel
                          </button>
                          <PluginPanel
                            plugin={doc.panel}
                            demo
                            controlled={Object.fromEntries(
                              (doc.bindings ?? []).map((b) => {
                                const target = graph.nodes.find((n) => n.id === b.node);
                                const input = target && specFor(target).inputs.find((p) => p.id === b.input);
                                return [
                                  b.toggle,
                                  (target?.values[b.input] ?? input?.initial ?? b.off) === b.on,
                                ];
                              })
                            )}
                            numbers={Object.fromEntries(
                              (doc.numberBindings ?? []).flatMap((b) => {
                                const target = graph.nodes.find((n) => n.id === b.node);
                                const input = target && specFor(target).inputs.find((p) => p.id === b.input);
                                const value = target?.values[b.input] ?? input?.initial;
                                return typeof value === 'number' ? [[b.slider, value]] : [];
                              })
                            )}
                            onNumber={(id, value) =>
                              updateGraph((g) => {
                                for (const b of doc.numberBindings ?? [])
                                  if (b.slider === id) {
                                    const target = g.nodes.find((n) => n.id === b.node);
                                    if (target) target.values[b.input] = value;
                                  }
                              })
                            }
                            onToggle={(id, checked) =>
                              updateGraph((g) => {
                                for (const b of doc.bindings ?? [])
                                  if (b.toggle === id) {
                                    const node = g.nodes.find((n) => n.id === b.node);
                                    if (node) node.values[b.input] = checked ? b.on : b.off;
                                  }
                              })
                            }
                          />
                        </>
                      )}
                    </div>
                  </>
                )}
                {node && (
                  <>
                    <h3>{specFor(node).title}</h3>
                    <p>{specFor(node).description}</p>
                    {specFor(node).controls.map((f) => (
                      <label key={f.id}>
                        {f.title}
                        {f.options ? (
                          <select
                            aria-label={`${specFor(node).title} ${f.title}`}
                            value={String(node.values[f.id] ?? f.initial)}
                            onChange={(e) => {
                              const value = e.target.value;
                              updateGraph((g) => {
                                g.nodes.find((n) => n.id === node.id)!.values[f.id] = value;
                              });
                            }}
                          >
                            {f.options.map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            aria-label={`${specFor(node).title} ${f.title}`}
                            value={String(node.values[f.id] ?? f.initial)}
                            onChange={(e) => {
                              const value = e.target.value;
                              updateGraph((g) => {
                                g.nodes.find((n) => n.id === node.id)!.values[f.id] = value;
                              });
                            }}
                          />
                        )}
                      </label>
                    ))}
                    {specFor(node)
                      .inputs.filter((p) => ['value', 'boolean', 'field', 'color', 'text'].includes(p.type))
                      .map((p) => (
                        <label key={p.id}>
                          {p.title}
                          <input
                            aria-label={`${specFor(node).title} ${p.title} value`}
                            type={p.type === 'color' ? 'color' : p.type === 'text' ? 'text' : 'number'}
                            value={
                              node.values[p.id] ??
                              p.initial ??
                              (p.type === 'color' ? '#ffffff' : p.type === 'text' ? '' : 0)
                            }
                            onChange={(e) => {
                              const val = ['color', 'text'].includes(p.type)
                                ? e.target.value
                                : Number(e.target.value);
                              updateGraph((g) => {
                                g.nodes.find((n) => n.id === node.id)!.values[p.id] = val;
                              });
                            }}
                          />
                          {pageId === 'main' &&
                            doc.panel &&
                            ['value', 'boolean', 'field'].includes(p.type) && (
                              <span className={c.bindingRow}>
                                <span>Panel toggle</span>
                                <select
                                  aria-label={`Panel toggle for ${specFor(node).title} ${p.title}`}
                                  disabled={graph.links.some((l) => l.to === node.id && l.input === p.id)}
                                  value={
                                    doc.bindings?.find((b) => b.node === node.id && b.input === p.id)
                                      ?.toggle ?? ''
                                  }
                                  onChange={(e) => {
                                    const toggle = e.target.value;
                                    setDoc((d) => ({
                                      ...d,
                                      numberBindings: toggle
                                        ? (d.numberBindings ?? []).filter(
                                            (b) => b.node !== node.id || b.input !== p.id
                                          )
                                        : d.numberBindings,
                                      bindings: [
                                        ...(d.bindings ?? []).filter(
                                          (b) => b.node !== node.id || b.input !== p.id
                                        ),
                                        ...(toggle
                                          ? [{ toggle, node: node.id, input: p.id, on: 1, off: 0 }]
                                          : []),
                                      ],
                                    }));
                                  }}
                                >
                                  <option value="">Not linked</option>
                                  {doc.panel.nodes
                                    .filter((n) => n.kind === 'toggle')
                                    .map((toggle) => (
                                      <option value={toggle.id} key={toggle.id}>
                                        {toggle.text || 'Toggle'}
                                      </option>
                                    ))}
                                </select>
                                {doc.bindings?.some((b) => b.node === node.id && b.input === p.id) &&
                                  (['on', 'off'] as const).map((which) => (
                                    <span key={which}>
                                      {which === 'on' ? 'On' : 'Off'}{' '}
                                      <input
                                        type="number"
                                        aria-label={`${which} value for ${specFor(node).title} ${p.title}`}
                                        value={
                                          doc.bindings?.find((b) => b.node === node.id && b.input === p.id)?.[
                                            which
                                          ]
                                        }
                                        onChange={(e) => {
                                          const value = e.target.valueAsNumber;
                                          if (!Number.isFinite(value)) return;
                                          setDoc((d) => ({
                                            ...d,
                                            bindings: d.bindings?.map((b) =>
                                              b.node === node.id && b.input === p.id
                                                ? { ...b, [which]: value }
                                                : b
                                            ),
                                          }));
                                        }}
                                      />
                                    </span>
                                  ))}
                              </span>
                            )}
                          {pageId === 'main' &&
                            doc.panel &&
                            ['value', 'boolean', 'field'].includes(p.type) && (
                              <span className={c.bindingRow}>
                                <span>Panel slider</span>
                                <select
                                  aria-label={`Panel slider for ${specFor(node).title} ${p.title}`}
                                  disabled={graph.links.some((l) => l.to === node.id && l.input === p.id)}
                                  value={
                                    doc.numberBindings?.find((b) => b.node === node.id && b.input === p.id)
                                      ?.slider ?? ''
                                  }
                                  onChange={(e) => {
                                    const slider = e.target.value;
                                    setDoc((d) => ({
                                      ...d,
                                      bindings: slider
                                        ? (d.bindings ?? []).filter(
                                            (b) => b.node !== node.id || b.input !== p.id
                                          )
                                        : d.bindings,
                                      numberBindings: [
                                        ...(d.numberBindings ?? []).filter(
                                          (b) => b.node !== node.id || b.input !== p.id
                                        ),
                                        ...(slider ? [{ slider, node: node.id, input: p.id }] : []),
                                      ],
                                    }));
                                  }}
                                >
                                  <option value="">Not linked</option>
                                  {doc.panel.nodes
                                    .filter((n) => n.kind === 'slider')
                                    .map((n) => (
                                      <option value={n.id} key={n.id}>
                                        {n.text || 'Slider'}
                                      </option>
                                    ))}
                                </select>
                              </span>
                            )}
                          {pageId === 'main' && ['value', 'boolean', 'field'].includes(p.type) && (
                            <span className={c.exposeRow}>
                              <span>
                                <input
                                  type="checkbox"
                                  aria-label={`Expose ${specFor(node).title} ${p.title}`}
                                  checked={
                                    !!doc.controls?.some((x) => x.node === node.id && x.input === p.id)
                                  }
                                  disabled={graph.links.some((l) => l.to === node.id && l.input === p.id)}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setDoc((d) => ({
                                      ...d,
                                      controls: checked
                                        ? [
                                            ...(d.controls ?? []),
                                            { node: node.id, input: p.id, label: p.title },
                                          ]
                                        : (d.controls ?? []).filter(
                                            (x) => x.node !== node.id || x.input !== p.id
                                          ),
                                    }));
                                  }}
                                />{' '}
                                Expose in Artist
                              </span>
                              {doc.controls?.some((x) => x.node === node.id && x.input === p.id) && (
                                <input
                                  aria-label={`Label for ${specFor(node).title} ${p.title}`}
                                  maxLength={80}
                                  value={
                                    doc.controls.find((x) => x.node === node.id && x.input === p.id)?.label ??
                                    ''
                                  }
                                  onChange={(e) => {
                                    const label = e.target.value;
                                    setDoc((d) => ({
                                      ...d,
                                      controls: d.controls?.map((x) =>
                                        x.node === node.id && x.input === p.id ? { ...x, label } : x
                                      ),
                                    }));
                                  }}
                                />
                              )}
                            </span>
                          )}
                        </label>
                      ))}
                  </>
                )}
                <CreativePreview plugin={pageId === 'main' ? doc : { ...doc, graph }} />
                <p>
                  Click an output then an input to connect. Click an unselected input to disconnect. Drag
                  headers; middle-drag to pan, wheel to zoom, F to frame. Install and open in Artist to
                  preview actual output.
                </p>
              </div>
            )}
          </aside>
        )}
      </div>
      <div className={`${artist.footer} ${s.footer}`}>
        <span>
          {graph.nodes.length} nodes · {graph.links.length} wires
        </span>
        <span className={s.footerHint} role="status">
          {message || 'Drag nodes · Middle-drag to pan · Scroll to zoom · F to frame'}
        </span>
        <div className={s.spacer} />
        <button aria-label="Zoom out" onClick={() => zoomCenter(0.8)}>
          <Icon name="Minus" size={14} />
        </button>
        <button className={s.zoomText} title="Frame all nodes" onClick={() => fit()}>
          {Math.round(view.zoom * 100)}%
        </button>
        <button aria-label="Zoom in" onClick={() => zoomCenter(1.25)}>
          <Icon name="Plus" size={14} />
        </button>
        <button aria-label="Frame all nodes" onClick={() => fit()}>
          <Icon name="Scan" size={14} />
        </button>
      </div>
    </div>
  );
}
