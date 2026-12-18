import { confirmAction } from '@/components/Fields';
import { useGraphHistory } from './useGraphHistory';
import { useEffect, useRef, useState } from 'react';
import { safeName } from '@/engine/io';
import { exportFile } from '@/engine/exportFile';
import { uid } from '@/model/math';
import { PluginPanel } from './PluginPanel';
import { GraphNavigator } from './GraphNavigator';
import { DeveloperNodeLibrary, type DeveloperNodeChoice } from './DeveloperNodeLibrary';
import { localItems, localWrite, type LocalItem } from './library';
import { Icon } from '@/components/controls';
import { cable } from '@/nodes/layout';
import artist from '@/nodes/NodeEditor.module.css';
import card from '@/nodes/NodeCard.module.css';
import {
  actionLabels,
  requiredActions,
  validatePlugin,
  parsePlugin,
  upgradePlugin,
  type GraphPlugin,
  type PluginAction,
  type PluginNode,
  type PluginVariable,
} from './plugins';
import {
  dataInputType,
  dataOutputType,
  mathOperations,
  compareOperations,
  logicOperations,
  type DataNode,
  type DataLink,
} from './pluginData';
import s from './DeveloperGraph.module.css';

type Position = { x: number; y: number };
type Document = {
  graph: GraphPlugin;
  positions: Record<string, Position>;
  originItemId?: string;
  originContent?: string;
  activePage?: string;
  pages?: { id: string; name: string; graph: GraphPlugin; entry?: string }[];
  variables?: PluginVariable[];
};

type SavedPage = { id: string; name: string; graph: GraphPlugin; entry?: string };
function snapshotGraph(d: Document): GraphPlugin {
  const { workspace: _workspace, layout: _layout, ...g } = d.graph;
  return {
    ...g,
    layout: [...g.nodes, ...g.actions, ...(g.dataNodes ?? [])].map((node, i) => ({
      id: node.id,
      ...(d.positions[node.id] ?? { x: 40 + (i % 6) * 270, y: 40 + Math.floor(i / 6) * 220 }),
    })),
  };
}
function currentPages(d: Document): SavedPage[] {
  const pages = d.pages ?? [{ id: 'main', name: 'Main', graph: snapshotGraph(d) }];
  return pages.map((p) => (p.id === (d.activePage ?? 'main') ? { ...p, graph: snapshotGraph(d) } : p));
}
function exportDocument(d: Document): GraphPlugin {
  const pages = currentPages(d),
    main = pages.find((p) => p.id === 'main');
  if (!main) throw Error('Main graph page is missing');
  const { name, author, version, description } = d.graph;
  const graph = { ...main.graph, name, author, version, description };
  const rest = pages.filter((p) => p.id !== 'main');
  return validatePlugin({
    ...graph,
    ...(rest.length || d.variables?.length
      ? { workspace: { pages: rest, variables: d.variables ?? [] } }
      : {}),
  }) as GraphPlugin;
}
function graphPositions(g: GraphPlugin): Record<string, Position> {
  return Object.fromEntries(
    [...g.nodes, ...g.actions, ...(g.dataNodes ?? [])].map((n, i) => [
      n.id,
      g.layout?.find((p) => p.id === n.id) ?? { x: 40 + (i % 6) * 270, y: 40 + Math.floor(i / 6) * 220 },
    ])
  );
}

type Output = { id: string; port: 'button' | 'next' | 'otherwise' | 'layout' | 'change' };
const key = 'alpha0.developer.canvas.v1';
function initial(): Document {
  return {
    graph: {
      alpha0Plugin: 3,
      name: 'My plugin',
      author: '',
      version: '0.1.0',
      description: '',
      nodes: [
        { id: 'heading', kind: 'heading', text: 'My tools' },
        { id: 'button', kind: 'button', text: 'Export' },
      ],
      actions: [{ id: 'action', kind: 'action', action: 'export', next: '' }],
      links: [{ button: 'button', target: 'action' }],
    },
    positions: { heading: { x: 40, y: 40 }, button: { x: 40, y: 270 }, action: { x: 310, y: 270 } },
  };
}
function load(): Document {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null') as Document;
    if (value && validatePlugin(value.graph, true) && value.positions && typeof value.positions === 'object')
      return value;
  } catch {
    /* start a clean draft */
  }
  return initial();
}
function freePosition(
  doc: Document,
  kind: PluginNode['kind'] | 'action' | 'branch' | 'sequence' | 'invoke' | 'setVariable'
): Position {
  const occupied = [...doc.graph.nodes, ...doc.graph.actions, ...(doc.graph.dataNodes ?? [])].map((n) => ({
    ...(doc.positions[n.id] ?? { x: 40, y: 40 }),
    height: n.kind === 'slider' || n.kind === 'numberField' ? 335 : 220,
  }));
  for (const cols of [3, 8]) {
    for (let row = 0; row < 4; row++)
      for (let col = 0; col < cols; col++) {
        const x = 40 + col * 270,
          y = 40 + row * 340;
        if (
          occupied.every(
            (p) =>
              x >= p.x + 250 ||
              p.x >= x + 250 ||
              y >= p.y + p.height ||
              p.y >= y + (kind === 'slider' || kind === 'numberField' ? 335 : 220)
          )
        )
          return { x, y };
      }
  }
  return { x: 40 + (occupied.length % 8) * 270, y: 40 + (Math.floor(occupied.length / 8) % 4) * 300 };
}
function target(doc: GraphPlugin, o: Output): string {
  if (o.port === 'layout') return doc.layoutLinks?.find((link) => link.child === o.id)?.parent || '';
  if (o.port === 'button' || o.port === 'change')
    return doc.links.find((l) => l.button === o.id)?.target || '';
  const a = doc.actions.find((n) => n.id === o.id);
  return a
    ? o.port === 'otherwise' && (a.kind === 'branch' || a.kind === 'sequence')
      ? a.otherwise
      : a.next
    : '';
}
function connect(doc: GraphPlugin, o: Output, dest: string): GraphPlugin {
  const next =
    o.port === 'layout'
      ? {
          ...doc,
          layoutLinks: [
            ...(doc.layoutLinks ?? []).filter((link) => link.child !== o.id),
            ...(dest ? [{ child: o.id, parent: dest }] : []),
          ],
        }
      : o.port === 'button' || o.port === 'change'
        ? {
            ...doc,
            links: [
              ...doc.links.filter((l) => l.button !== o.id),
              ...(dest ? [{ button: o.id, target: dest }] : []),
            ],
          }
        : {
            ...doc,
            actions: doc.actions.map((a) =>
              a.id !== o.id
                ? a
                : o.port === 'otherwise' && (a.kind === 'branch' || a.kind === 'sequence')
                  ? { ...a, otherwise: dest }
                  : { ...a, next: dest }
            ),
          };
  validatePlugin(next, true);
  return next;
}
export function DeveloperGraph() {
  const history = useGraphHistory(load);
  const doc = history.value,
    setDoc = history.set;
  const [source, setSource] = useState<Output | null>(null);
  const [dataSource, setDataSource] = useState<string>();
  const [dataDrag, setDataDrag] = useState<{ from: string; x: number; y: number }>();
  const [message, setMessage] = useState('');
  const [previewResult, setPreviewResult] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [library, setLibrary] = useState<LocalItem[] | null>(null);
  const [showInspector, setShowInspector] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<'properties' | 'pages'>('properties');
  const [showNodes, setShowNodes] = useState(true);
  const [selected, setSelected] = useState<string>();
  const [view, setView] = useState({ x: 32, y: 24, zoom: 1 });
  const canvasRef = useRef<HTMLDivElement>(null);
  const pan = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const suppressClick = useRef(false);
  const [cableDrag, setCableDrag] = useState<{ out: Output; x: number; y: number } | null>(null);

  const fileInput = useRef<HTMLInputElement>(null);
  const drag = useRef<{ id: string; x: number; y: number; ox: number; oy: number } | null>(null);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(doc));
    } catch {
      setMessage('Could not save draft in browser storage.');
    }
  }, [doc]);
  const graph = doc.graph;
  const availableVariables = (doc.variables ?? []).filter(
    (v) => v.scope === 'global' || v.scope === (doc.activePage ?? 'main')
  );
  const previewGraph: GraphPlugin = {
    ...graph,
    workspace: { pages: currentPages(doc).filter((p) => p.id !== 'main'), variables: doc.variables ?? [] },
  };
  function openRaw(raw: string, originItemId?: string) {
    const imported = upgradePlugin(parsePlugin(raw), uid);
    const { layout, workspace, ...cleanGraph } = imported;
    const positions = graphPositions(imported);
    const pages = [
      { id: 'main', name: 'Main', graph: { ...cleanGraph, ...(layout ? { layout } : {}) } },
      ...(workspace?.pages ?? []),
    ];
    setDoc({
      graph: cleanGraph,
      positions,
      pages,
      activePage: 'main',
      variables: workspace?.variables ?? [],
      ...(originItemId ? { originItemId, originContent: raw } : {}),
    });
    setSource(null);
    setSelected(undefined);
    setLibrary(null);
    setMessage('Opened plugin graph.');
  }
  function switchPage(id: string) {
    setDoc((d) => {
      const pages = currentPages(d),
        p = pages.find((page) => page.id === id);
      if (!p) return d;
      const { layout, ...pageGraph } = p.graph;
      const { name, author, version, description } = d.graph;
      return {
        ...d,
        pages,
        activePage: id,
        graph: { ...pageGraph, name, author, version, description },
        positions: graphPositions(p.graph),
      };
    });
    setSelected(undefined);
    setSource(null);
    setDataSource(undefined);
    setView({ x: 32, y: 24, zoom: 1 });
  }
  function variableUsed(id: string) {
    return currentPages(doc).some(
      (p) =>
        p.graph.actions.some((a) => a.kind === 'setVariable' && a.variable === id) ||
        (p.graph.dataNodes ?? []).some((n) => n.kind === 'getVariable' && n.variable === id)
    );
  }
  function addPage() {
    if (currentPages(doc).length >= 16) {
      setMessage('Graph page limit reached.');
      return;
    }
    const id = uid(),
      name = `Page ${currentPages(doc).length + 1}`;
    const graph: GraphPlugin = {
      ...doc.graph,
      nodes: [{ id: uid(), kind: 'heading', text: name }],
      actions: [],
      links: [],
      layoutLinks: [],
      dataNodes: [],
      dataLinks: [],
    };
    setDoc((d) => ({
      ...d,
      pages: [...currentPages(d), { id, name, graph }],
      activePage: id,
      graph,
      positions: graphPositions(graph),
    }));
    setSelected(undefined);
    setSource(null);
    setDataSource(undefined);
    setView({ x: 32, y: 24, zoom: 1 });
  }
  async function showLocalGraphs() {
    try {
      const items = await localItems();
      const supported: LocalItem[] = [];
      for (const item of items) {
        if (!item.name.toLowerCase().endsWith('.a0x') || item.file.size > 100000) continue;
        try {
          parsePlugin(await item.file.text());
          supported.push(item);
        } catch {
          /* not a panel graph */
        }
      }
      setLibrary(supported);
    } catch {
      setMessage('Could not read the local plugin library.');
    }
  }
  function change(fn: (g: GraphPlugin) => GraphPlugin) {
    setDoc((d) => ({ ...d, graph: fn(d.graph) }));
  }
  function add(kind: PluginNode['kind'] | 'action' | 'branch' | 'sequence' | 'invoke' | 'setVariable') {
    const id = uid();
    if (kind === 'setVariable' && !availableVariables.length) {
      setMessage('Create a number, boolean or text variable in Pages & variables first.');
      return;
    }
    if (
      kind === 'invoke' &&
      !currentPages(doc).some((p) => p.id !== 'main' && p.id !== (doc.activePage ?? 'main'))
    ) {
      setMessage('Create another graph page first.');
      return;
    }
    if (kind === 'branch' && !graph.nodes.some((n) => n.kind === 'toggle')) {
      setMessage('Add a toggle before adding a branch.');
      return;
    }
    if (
      kind === 'action' ||
      kind === 'branch' ||
      kind === 'sequence' ||
      kind === 'invoke' ||
      kind === 'setVariable'
        ? graph.actions.length >= 32
        : graph.nodes.length >= 32
    ) {
      setMessage('Node limit reached.');
      return;
    }
    setMessage('');
    setShowAdd(false);
    setSelected(id);
    setDoc((d) => ({
      ...d,
      positions: { ...d.positions, [id]: freePosition(d, kind) },
      graph:
        kind === 'action'
          ? { ...d.graph, actions: [...d.graph.actions, { id, kind: 'action', action: 'export', next: '' }] }
          : kind === 'setVariable'
            ? {
                ...d.graph,
                actions: [
                  ...d.graph.actions,
                  {
                    id,
                    kind: 'setVariable',
                    variable: availableVariables[0].id,
                    valueType: typeof availableVariables[0].value as 'number' | 'boolean' | 'string',
                    next: '',
                  },
                ],
              }
            : kind === 'invoke'
              ? {
                  ...d.graph,
                  actions: [
                    ...d.graph.actions,
                    {
                      id,
                      kind: 'invoke',
                      page: currentPages(d).find((p) => p.id !== 'main' && p.id !== (d.activePage ?? 'main'))!
                        .id,
                      next: '',
                    },
                  ],
                }
              : kind === 'sequence'
                ? {
                    ...d.graph,
                    actions: [...d.graph.actions, { id, kind: 'sequence', next: '', otherwise: '' }],
                  }
                : kind === 'branch'
                  ? {
                      ...d.graph,
                      actions: [
                        ...d.graph.actions,
                        {
                          id,
                          kind: 'branch',
                          input: d.graph.nodes.find((n) => n.kind === 'toggle')!.id,
                          next: '',
                          otherwise: '',
                        },
                      ],
                    }
                  : {
                      ...d.graph,
                      nodes: [
                        ...d.graph.nodes,
                        {
                          id,
                          kind,
                          text:
                            kind === 'heading'
                              ? 'Heading'
                              : kind === 'text'
                                ? 'Description'
                                : kind === 'toggle'
                                  ? 'Option'
                                  : kind === 'row'
                                    ? 'Row'
                                    : kind === 'column'
                                      ? 'Column'
                                      : kind === 'slider' || kind === 'numberField'
                                        ? kind === 'numberField'
                                          ? 'Number field'
                                          : 'Slider'
                                        : 'Button',
                          ...(kind === 'toggle'
                            ? { initial: false }
                            : kind === 'slider' || kind === 'numberField'
                              ? { initial: 0.5, min: 0, max: 1, step: 0.01 }
                              : {}),
                        },
                      ],
                    },
    }));
  }
  function remove(id: string) {
    if (graph.nodes.length === 1 && graph.nodes.some((n) => n.id === id)) {
      setMessage('Keep at least one UI node.');
      return;
    }
    if (graph.actions.some((a) => a.kind === 'branch' && a.input === id)) {
      setMessage('Reconnect or delete branches using this toggle first.');
      return;
    }
    setDoc((d) => ({
      ...d,
      pages: currentPages(d).map((p) =>
        p.id === (d.activePage ?? 'main') && p.entry === id ? { ...p, entry: '' } : p
      ),
      graph: {
        ...d.graph,
        nodes: d.graph.nodes.filter((n) => n.id !== id),
        dataNodes: (d.graph.dataNodes ?? []).filter((n) => n.id !== id),
        dataLinks: (d.graph.dataLinks ?? []).filter((link) => link.from !== id && link.to !== id),
        layoutLinks: (d.graph.layoutLinks ?? []).filter((link) => link.child !== id && link.parent !== id),
        links: d.graph.links.filter((l) => l.button !== id && l.target !== id),
        actions: d.graph.actions
          .filter((a) => a.id !== id)
          .map((a) => ({
            ...a,
            next: a.next === id ? '' : a.next,
            ...(a.kind === 'branch' || a.kind === 'sequence'
              ? { otherwise: a.otherwise === id ? '' : a.otherwise }
              : {}),
          })),
      },
    }));
    setSource(null);
    setMessage('');
  }
  function addData(kind: DataNode['kind']) {
    if ((graph.dataNodes?.length ?? 0) >= 32) {
      setMessage('Data node limit reached.');
      return;
    }
    if (kind === 'getVariable' && !availableVariables.length) {
      setMessage('Create a number, boolean or text variable in Pages & variables first.');
      return;
    }
    const id = uid();
    const node: DataNode =
      kind === 'string'
        ? { id, kind, value: '' }
        : kind === 'getVariable'
          ? {
              id,
              kind,
              variable: availableVariables[0].id,
              valueType: typeof availableVariables[0].value as 'number' | 'boolean' | 'string',
            }
          : kind === 'number'
            ? { id, kind, value: 0 }
            : kind === 'boolean'
              ? { id, kind, value: false }
              : kind === 'math'
                ? { id, kind, op: 'add' }
                : kind === 'compare'
                  ? { id, kind, op: 'greater' }
                  : { id, kind, op: 'and' };
    setDoc((d) => ({
      ...d,
      positions: { ...d.positions, [id]: freePosition(d, 'action') },
      graph: { ...d.graph, dataNodes: [...(d.graph.dataNodes ?? []), node] },
    }));
    setSelected(id);
    setInspectorTab('properties');
    setShowAdd(false);
  }
  function dataIn(to: string, input: DataLink['input'], from = dataSource) {
    if (!from) {
      change((g) => ({
        ...g,
        dataLinks: (g.dataLinks ?? []).filter((l) => l.to !== to || l.input !== input),
      }));
      setMessage('Data input disconnected.');
      return;
    }
    try {
      const next = {
        ...graph,
        dataLinks: [
          ...(graph.dataLinks ?? []).filter((l) => l.to !== to || l.input !== input),
          { from, to, input },
        ],
      };
      validatePlugin(next, true);
      setDoc((d) => ({ ...d, graph: next }));
      setMessage('Data connected.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Invalid data connection');
    }
    setDataSource(undefined);
  }
  function startDataDrag(e: React.PointerEvent<HTMLButtonElement>, from: string) {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    const move = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) moved = true;
      const r = canvasRef.current?.getBoundingClientRect();
      if (moved && r)
        setDataDrag({
          from,
          x: (event.clientX - r.left - view.x) / view.zoom,
          y: (event.clientY - r.top - view.y) / view.zoom,
        });
    };
    const up = (event: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setDataDrag(undefined);
      if (!moved) return;
      suppressClick.current = true;
      setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      const el = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>('[data-logic-input]');
      if (el?.dataset.logicInput && el.dataset.logicPort)
        dataIn(el.dataset.logicInput, el.dataset.logicPort as DataLink['input'], from);
      else setMessage('Data connection cancelled.');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  function dataOutputY(id: string) {
    const n = graph.nodes.find((n) => n.id === id);
    return n?.kind === 'slider' || n?.kind === 'numberField' ? 240 : n ? 115 : 155;
  }
  function dataInputY(_id: string, port: string) {
    if (port === 'visible') return 115;
    if (port === 'text') return 145;
    if (port === 'condition') return 105;
    return port === 'a' ? 75 : port === 'b' ? 105 : 135;
  }
  function input(id: string) {
    if (!source) return;
    try {
      const updated = connect(graph, source, id);
      setDoc((d) => ({ ...d, graph: updated }));
      setMessage('Connected.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Invalid connection');
    }
    setSource(null);
  }
  function disconnect(o: Output) {
    try {
      const updated = connect(graph, o, '');
      setDoc((d) => ({ ...d, graph: updated }));
      setSource(null);
      setMessage('Connection removed.');
    } catch (e) {
      setMessage(String(e));
    }
  }
  const regular = [...graph.nodes, ...graph.actions];
  const all = [...regular, ...(graph.dataNodes ?? [])];
  const outputs: Output[] = [
    ...graph.nodes.map((n) => ({ id: n.id, port: 'layout' as const })),
    ...graph.nodes.filter((n) => n.kind === 'button').map((n) => ({ id: n.id, port: 'button' as const })),
    ...graph.nodes
      .filter((n) => n.kind === 'toggle' || n.kind === 'slider' || n.kind === 'numberField')
      .map((n) => ({ id: n.id, port: 'change' as const })),
    ...graph.actions.flatMap((a) =>
      a.kind === 'branch' || a.kind === 'sequence'
        ? [
            { id: a.id, port: 'next' as const },
            { id: a.id, port: 'otherwise' as const },
          ]
        : [{ id: a.id, port: 'next' as const }]
    ),
  ];
  function pos(id: string): Position {
    return doc.positions[id] || { x: 40, y: 40 };
  }
  function portY(o: Output) {
    if (o.port === 'layout')
      return ['slider', 'numberField'].includes(graph.nodes.find((n) => n.id === o.id)?.kind ?? '')
        ? 300
        : 184;
    if (o.port === 'change')
      return ['slider', 'numberField'].includes(graph.nodes.find((n) => n.id === o.id)?.kind ?? '')
        ? 275
        : 148;
    const n = graph.actions.find((a) => a.id === o.id);
    return o.port === 'otherwise' ? 176 : n?.kind === 'branch' ? 148 : 148;
  }
  function fitAll() {
    const el = canvasRef.current;
    if (!el || !all.length) return;
    const xs = all.map((n) => pos(n.id).x),
      ys = all.map((n) => pos(n.id).y);
    const left = Math.min(...xs),
      top = Math.min(...ys),
      w = Math.max(...xs) + 230 - left,
      h =
        Math.max(
          ...all.map((n) => pos(n.id).y + (n.kind === 'slider' || n.kind === 'numberField' ? 315 : 200))
        ) - top;
    const zoom = Math.max(0.35, Math.min(1.4, (el.clientWidth - 90) / w, (el.clientHeight - 90) / h));
    setView({
      x: (el.clientWidth - w * zoom) / 2 - left * zoom,
      y: (el.clientHeight - h * zoom) / 2 - top * zoom,
      zoom,
    });
  }
  function zoomAt(factor: number, x: number, y: number) {
    setView((v) => {
      const z = Math.max(0.35, Math.min(2, v.zoom * factor));
      return { x: x - ((x - v.x) * z) / v.zoom, y: y - ((y - v.y) * z) / v.zoom, zoom: z };
    });
  }
  function dragWire(e: React.PointerEvent<HTMLButtonElement>, out: Output) {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 5) moved = true;
      if (!moved) return;
      const r = canvasRef.current?.getBoundingClientRect();
      if (r)
        setCableDrag({
          out,
          x: (ev.clientX - r.left - view.x) / view.zoom,
          y: (ev.clientY - r.top - view.y) / view.zoom,
        });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setCableDrag(null);
      if (!moved) return;
      suppressClick.current = true;
      setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-dev-input]');
      if (el?.dataset.devInput) {
        try {
          const updated = connect(graph, out, el.dataset.devInput);
          setDoc((d) => ({ ...d, graph: updated }));
          setMessage('Connected.');
        } catch (err) {
          setMessage(err instanceof Error ? err.message : 'Invalid connection');
        }
      } else setMessage('Connection cancelled.');
      setSource(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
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
        <div className={s.modeTitle}>
          <Icon name="Workflow" size={15} />
          <strong>Developer Graph</strong>
          <span className={s.muted}> / {graph.name || 'Untitled'}</span>
        </div>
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
            aria-expanded={showAdd}
            onClick={() => {
              setShowAdd(!showAdd);
            }}
          >
            <Icon name="Plus" size={15} /> Add Node <Icon name="ChevronDown" size={12} />
          </button>
          {showAdd && (
            <DeveloperNodeLibrary
              searchLabel="Search panel nodes"
              onClose={(restoreFocus) => {
                setShowAdd(false);
                if (restoreFocus) canvasRef.current?.focus({ preventScroll: true });
              }}
              groups={[
                { title: 'Interface', icon: 'PanelsTopLeft', color: '#306759' },
                { title: 'Data', icon: 'Binary', color: '#80633e' },
                { title: 'Flow', icon: 'Workflow', color: '#65508d' },
              ]}
              choices={
                [
                  ...(
                    ['heading', 'text', 'button', 'toggle', 'slider', 'numberField', 'row', 'column'] as const
                  ).map((k) => ({
                    id: k,
                    title: k === 'numberField' ? 'Number field' : k[0].toUpperCase() + k.slice(1),
                    category: 'Interface',
                    icon:
                      k === 'button'
                        ? 'MousePointer2'
                        : k === 'toggle'
                          ? 'ToggleLeft'
                          : k === 'row' || k === 'column'
                            ? 'LayoutGrid'
                            : 'Type',
                    color: '#306759',
                    description:
                      k === 'row' || k === 'column'
                        ? 'Organize panel widgets in a container.'
                        : 'Add an editable control to the plugin panel.',
                    add: () => add(k),
                  })),
                  ...(
                    ['number', 'boolean', 'string', 'math', 'compare', 'logic', 'getVariable'] as const
                  ).map((k) => ({
                    id: k,
                    title:
                      k === 'getVariable'
                        ? 'Get variable'
                        : k === 'string'
                          ? 'Text constant'
                          : k[0].toUpperCase() + k.slice(1),
                    category: 'Data',
                    icon: 'Binary',
                    color: '#80633e',
                    description: 'Pure typed data evaluated when a connected input is read.',
                    add: () => addData(k),
                  })),
                  ...(['action', 'sequence', 'branch', 'invoke', 'setVariable'] as const).map((k) => ({
                    id: k,
                    title:
                      k === 'invoke'
                        ? 'Invoke page'
                        : k === 'setVariable'
                          ? 'Set variable'
                          : k[0].toUpperCase() + k.slice(1),
                    category: 'Flow',
                    icon: k === 'action' ? 'Zap' : k === 'branch' ? 'GitBranch' : 'ListOrdered',
                    color: '#65508d',
                    description:
                      k === 'action'
                        ? 'Run an approved built-in host action.'
                        : k === 'branch'
                          ? 'Choose an execution path from a boolean.'
                          : k === 'invoke'
                            ? 'Execute another page entry, then continue.'
                            : 'Run connected execution paths in order.',
                    add: () => add(k),
                  })),
                ] satisfies DeveloperNodeChoice[]
              }
            />
          )}
        </div>
        <button className={s.tool} onClick={() => fileInput.current?.click()} title="Open plugin graph">
          <Icon name="FolderOpen" size={15} />
          <span>Open</span>
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".a0x,application/json"
          hidden
          aria-label="Choose plugin graph"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            if (
              !(await confirmAction(
                'Confirm',
                'Replace the current local graph draft? Export it first if you want to keep it.',
                'Continue'
              ))
            )
              return;
            try {
              if (file.size > 100000) throw Error('Plugin exceeds 100 KB');
              openRaw(await file.text());
            } catch (error) {
              setMessage(error instanceof Error ? error.message : 'Could not open plugin');
            }
          }}
        />
        <div className={s.addWrap}>
          <button
            className={s.tool}
            aria-expanded={library !== null}
            onClick={() => (library ? setLibrary(null) : void showLocalGraphs())}
          >
            <Icon name="Library" size={15} />
            <span>Local plugins</span>
          </button>
          {library !== null && (
            <div className={s.addMenu} role="menu" aria-label="Local panel plugins">
              <small>LOCAL PANEL PLUGINS</small>
              {library.length === 0 && <small>No panel plugins found</small>}
              {library.map((item) => (
                <button
                  role="menuitem"
                  key={item.id}
                  onClick={async () => {
                    if (
                      !(await confirmAction(
                        'Confirm',
                        'Replace the current local graph draft? Export it first if you want to keep it.',
                        'Continue'
                      ))
                    )
                      return;
                    void item.file
                      .text()
                      .then((raw) => openRaw(raw, item.id))
                      .catch((error: unknown) =>
                        setMessage(error instanceof Error ? error.message : 'Could not open plugin')
                      );
                  }}
                >
                  <span>
                    {item.name}
                    {item.installed ? ' · Installed' : ''}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          className={s.tool}
          onClick={() => {
            try {
              const p = exportDocument(doc);
              void exportFile(
                new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }),
                safeName(p.name) + '.a0x'
              );
            } catch (e) {
              setMessage(e instanceof Error ? e.message : 'Invalid graph');
            }
          }}
        >
          <Icon name="Download" size={15} />
          <span>Export .a0x</span>
        </button>
        <button
          className={s.tool}
          title="Validate and install this panel in the local Marketplace"
          onClick={() => {
            void (async () => {
              try {
                const plugin = exportDocument(doc);
                const actions = requiredActions(plugin).map((action) => actionLabels[action]);
                if (
                  !(await confirmAction(
                    'Confirm',
                    `Install ${plugin.name} ${plugin.version}?\n\nBuilt-in actions: ${actions.join(', ') || 'None'}. No external code runs.`,
                    'Continue'
                  ))
                )
                  return;
                const name = safeName(plugin.name) + '.a0x';
                const items = await localItems();
                if (doc.originItemId) {
                  const original = items.find((item) => item.id === doc.originItemId);
                  if (!original)
                    throw Error(
                      'The original local plugin was removed. Export this draft or create a new plugin.'
                    );
                  if (!doc.originContent || (await original.file.text()) !== doc.originContent)
                    throw Error(
                      'The local plugin changed since it was opened. Reopen it before updating to avoid overwriting newer changes.'
                    );
                  if (
                    !(await confirmAction(
                      'Confirm',
                      `Replace the local copy ${original.name} with this graph and install it?`,
                      'Continue'
                    ))
                  )
                    return;
                  const content = JSON.stringify(plugin, null, 2);
                  const file = new File([content], name, { type: 'application/json' });
                  await localWrite({ ...original, name, type: file.type, file, installed: true });
                  setDoc((current) => ({ ...current, originContent: content }));
                  setMessage('Local plugin updated and installed.');
                  return;
                }
                const existing = items.filter((item) => item.name === name);
                if (
                  existing.length &&
                  !(await confirmAction(
                    'Confirm',
                    `A local file named ${name} already exists. Install another copy?`,
                    'Continue'
                  ))
                )
                  return;
                const content = JSON.stringify(plugin, null, 2);
                const file = new File([content], name, { type: 'application/json' });
                const id = uid();
                await localWrite({ id, name, type: file.type, file, installed: true });
                setDoc((current) => ({ ...current, originItemId: id, originContent: content }));
                setMessage('Plugin installed. Open or manage it in Marketplace.');
              } catch (error) {
                setMessage(error instanceof Error ? error.message : 'Could not install plugin');
              }
            })();
          }}
        >
          <Icon name="PackagePlus" size={15} />
          <span>Install locally</span>
        </button>
        <button
          className={s.tool}
          onClick={async () => {
            if (await confirmAction('Confirm', 'Clear this local graph draft?', 'Continue')) {
              setDoc(initial());
              setSource(null);
              setSelected(undefined);
              setMessage('');
            }
          }}
        >
          <Icon name="FilePlus" size={15} />
          <span>New</span>
        </button>
        <div className={s.spacer} />
        <span className={s.safe}>
          <Icon name="ShieldCheck" size={13} /> Validated runtime
        </span>
        <button
          className={s.iconButton}
          aria-label={showInspector ? 'Hide properties' : 'Show properties'}
          onClick={() => setShowInspector(!showInspector)}
        >
          <Icon name={showInspector ? 'PanelRightClose' : 'PanelRightOpen'} size={16} />
        </button>
      </div>
      <div className={artist.workspace}>
        {showNodes && (
          <GraphNavigator
            name={graph.name}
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
                    aria-label="Add graph page"
                    title="Add graph page"
                    onClick={addPage}
                  >
                    <Icon name="Plus" size={14} />
                  </button>
                </div>
                {currentPages(doc).map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    className={s.repoPage}
                    aria-current={(doc.activePage ?? 'main') === p.id ? 'page' : undefined}
                    onClick={() => switchPage(p.id)}
                  >
                    <Icon name="Workflow" size={13} />
                    <span>{p.name}</span>
                    {p.id === 'main' && <small>Main</small>}
                  </button>
                ))}
              </section>
            }
            items={all.map((n) => ({
              id: n.id,
              title: 'text' in n && n.text ? n.text : n.kind[0].toUpperCase() + n.kind.slice(1),
              detail: n.kind,
              color:
                'text' in n
                  ? '#65cbb1'
                  : 'op' in n || n.kind === 'number' || n.kind === 'boolean'
                    ? '#e0af63'
                    : '#ae94e2',
            }))}
            onSelect={(id) => {
              setSelected(id);
              setInspectorTab('properties');
              const el = canvasRef.current;
              const p = pos(id);
              if (el)
                setView((v) => ({
                  ...v,
                  x: el.clientWidth / 2 - (p.x + 115) * v.zoom,
                  y: el.clientHeight / 2 - (p.y + 100) * v.zoom,
                }));
              canvasRef.current?.focus();
            }}
          />
        )}
        <div
          ref={canvasRef}
          className={artist.canvas}
          aria-label="Developer node graph"
          tabIndex={0}
          style={{
            backgroundSize: `${21 * view.zoom}px ${21 * view.zoom}px`,
            backgroundPosition: `${view.x}px ${view.y}px`,
          }}
          onWheel={(e) => {
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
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
              fitAll();
            }
            if (e.key === 'Escape') {
              setSource(null);
              setDataSource(undefined);
              setShowAdd(false);
            }
            if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
              e.preventDefault();
              remove(selected);
              setSelected(undefined);
            }
          }}
          onContextMenu={(e) => e.preventDefault()}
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
              setShowAdd(false);
            }
          }}
          onPointerMove={(e) => {
            if (pan.current) {
              const p = pan.current;
              setView((v) => ({ ...v, x: p.ox + e.clientX - p.x, y: p.oy + e.clientY - p.y }));
            }
          }}
          onPointerUp={() => {
            pan.current = null;
          }}
          onPointerCancel={() => {
            pan.current = null;
          }}
        >
          <div
            className={artist.world}
            style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.zoom})` }}
          >
            <svg className={artist.wires} width="1" height="1" aria-hidden="true">
              {outputs.map((o) => {
                const end = target(graph, o);
                if (!end) return null;
                const a = pos(o.id),
                  b = pos(end);
                return (
                  <path
                    key={o.id + o.port}
                    className={o.port === 'layout' ? s.layoutCable : s.cable}
                    d={cable({ x: a.x + 230, y: a.y + portY(o) }, { x: b.x, y: b.y + 55 })}
                  />
                );
              })}
              {(graph.dataLinks ?? []).map((link, i) => (
                <path
                  key={`data-${i}`}
                  className={
                    dataOutputType(graph, link.from) === 'boolean'
                      ? s.booleanCable
                      : dataOutputType(graph, link.from) === 'string'
                        ? s.textCable
                        : s.numberCable
                  }
                  d={cable(
                    { x: pos(link.from).x + 230, y: pos(link.from).y + dataOutputY(link.from) },
                    { x: pos(link.to).x, y: pos(link.to).y + dataInputY(link.to, link.input) }
                  )}
                />
              ))}
              {dataDrag && (
                <path
                  className={s.pendingCable}
                  d={cable(
                    { x: pos(dataDrag.from).x + 230, y: pos(dataDrag.from).y + dataOutputY(dataDrag.from) },
                    { x: dataDrag.x, y: dataDrag.y }
                  )}
                />
              )}
              {cableDrag && (
                <path
                  className={s.pendingCable}
                  d={cable(
                    { x: pos(cableDrag.out.id).x + 230, y: pos(cableDrag.out.id).y + portY(cableDrag.out) },
                    { x: cableDrag.x, y: cableDrag.y }
                  )}
                />
              )}
            </svg>
            {regular.map((node) => {
              const p = pos(node.id),
                panel = 'text' in node,
                isAction = !panel;
              const title =
                node.kind === 'action' ? 'Action' : node.kind[0].toUpperCase() + node.kind.slice(1);
              const color =
                node.kind === 'action' ? '#65508d' : node.kind === 'branch' ? '#795d3e' : '#306759';
              return (
                <article
                  key={node.id}
                  data-node={node.id}
                  className={`${card.node} ${selected === node.id ? card.selected : ''} ${s.graphNode}`}
                  style={
                    {
                      left: p.x,
                      top: p.y,
                      width: 230,
                      height: node.kind === 'slider' || node.kind === 'numberField' ? 315 : 200,
                      '--heading': color,
                      '--header': '34px',
                      '--pad': '8px',
                      '--row': '28px',
                    } as React.CSSProperties
                  }
                  onPointerDown={() => {
                    setSelected(node.id);
                    setInspectorTab('properties');
                  }}
                >
                  <header
                    className={card.header}
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).closest('button')) return;
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      history.begin();
                      drag.current = { id: node.id, x: e.clientX, y: e.clientY, ox: p.x, oy: p.y };
                    }}
                    onPointerMove={(e) => {
                      const d = drag.current;
                      if (d?.id === node.id)
                        setDoc((old) => ({
                          ...old,
                          positions: {
                            ...old.positions,
                            [node.id]: {
                              x: Math.max(0, Math.min(2160, d.ox + (e.clientX - d.x) / view.zoom)),
                              y: Math.max(0, Math.min(1350, d.oy + (e.clientY - d.y) / view.zoom)),
                            },
                          },
                        }));
                    }}
                    onPointerUp={() => {
                      drag.current = null;
                      history.end();
                    }}
                    onPointerCancel={() => {
                      drag.current = null;
                      history.end();
                    }}
                  >
                    <Icon
                      name={
                        node.kind === 'action'
                          ? 'Zap'
                          : node.kind === 'branch'
                            ? 'GitBranch'
                            : node.kind === 'button'
                              ? 'MousePointer2'
                              : node.kind === 'toggle'
                                ? 'ToggleLeft'
                                : 'Type'
                      }
                      size={15}
                    />
                    <strong>{title}</strong>
                    {panel && (
                      <>
                        <button
                          aria-label={`Move ${node.kind} earlier`}
                          title="Move earlier in panel order"
                          onClick={() =>
                            change((g) => {
                              const nodes = [...g.nodes],
                                i = nodes.findIndex((n) => n.id === node.id);
                              if (i > 0) [nodes[i - 1], nodes[i]] = [nodes[i], nodes[i - 1]];
                              return { ...g, nodes };
                            })
                          }
                        >
                          ↑
                        </button>
                        <button
                          aria-label={`Move ${node.kind} later`}
                          title="Move later in panel order"
                          onClick={() =>
                            change((g) => {
                              const nodes = [...g.nodes],
                                i = nodes.findIndex((n) => n.id === node.id);
                              if (i >= 0 && i < nodes.length - 1)
                                [nodes[i + 1], nodes[i]] = [nodes[i], nodes[i + 1]];
                              return { ...g, nodes };
                            })
                          }
                        >
                          ↓
                        </button>
                      </>
                    )}
                    <button aria-label={`Delete ${node.kind} node`} onClick={() => remove(node.id)}>
                      <Icon name="X" size={13} />
                    </button>
                  </header>
                  {(isAction || node.kind === 'row' || node.kind === 'column') && (
                    <div className={s.inputRow}>
                      <button
                        className={`${card.socket} ${card.left}`}
                        style={{ '--socket': '#a99dea' } as React.CSSProperties}
                        data-dev-input={node.id}
                        aria-label={`Connect to ${node.kind} ${node.id}`}
                        title="Input"
                        onClick={() => input(node.id)}
                      />
                      <span>{isAction ? 'Event' : 'Children'}</span>
                    </div>
                  )}
                  <div className={`${card.body} ${s.nodeContent}`}>
                    {panel ? (
                      <>
                        <label>
                          Label
                          <input
                            aria-label={`${node.kind} label`}
                            value={node.text}
                            maxLength={400}
                            onChange={(e) => {
                              const text = e.target.value;
                              change((g) => ({
                                ...g,
                                nodes: g.nodes.map((n) => (n.id === node.id ? { ...n, text } : n)),
                              }));
                            }}
                          />
                        </label>
                        {(node.kind === 'slider' || node.kind === 'numberField') &&
                          (['min', 'max', 'step', 'initial'] as const).map((key) => (
                            <label key={key}>
                              {key[0].toUpperCase() + key.slice(1)}
                              <input
                                type="number"
                                aria-label={`${node.kind === 'slider' ? 'Slider' : 'Number field'} ${key}`}
                                value={typeof node[key] === 'number' ? node[key] : 0}
                                onChange={(e) => {
                                  const value = e.target.valueAsNumber;
                                  if (!Number.isFinite(value)) return;
                                  change((g) => ({
                                    ...g,
                                    nodes: g.nodes.map((n) =>
                                      n.id === node.id ? { ...n, [key]: value } : n
                                    ),
                                  }));
                                }}
                              />
                            </label>
                          ))}
                        {node.kind === 'toggle' && (
                          <label className={s.check}>
                            <input
                              type="checkbox"
                              checked={!!node.initial}
                              onChange={(e) => {
                                const initial = e.target.checked;
                                change((g) => ({
                                  ...g,
                                  nodes: g.nodes.map((n) => (n.id === node.id ? { ...n, initial } : n)),
                                }));
                              }}
                            />{' '}
                            Initially on
                          </label>
                        )}
                      </>
                    ) : node.kind === 'action' ? (
                      <label>
                        Built-in action
                        <select
                          aria-label="Action command"
                          value={node.action}
                          onChange={(e) => {
                            const action = e.target.value as PluginAction;
                            change((g) => ({
                              ...g,
                              actions: g.actions.map((n) =>
                                n.id === node.id && n.kind === 'action' ? { ...n, action } : n
                              ),
                            }));
                          }}
                        >
                          {Object.entries(actionLabels).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : node.kind === 'setVariable' ? (
                      <label>
                        Variable
                        <select
                          aria-label="Set variable target"
                          value={node.variable}
                          onChange={(e) => {
                            const variable = e.target.value;
                            change((g) => ({
                              ...g,
                              actions: g.actions.map((n) =>
                                n.id === node.id && n.kind === 'setVariable' ? { ...n, variable } : n
                              ),
                            }));
                          }}
                        >
                          {availableVariables
                            .filter((v) => typeof v.value === node.valueType)
                            .map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.name}
                              </option>
                            ))}
                        </select>
                      </label>
                    ) : node.kind === 'invoke' ? (
                      <label>
                        Graph page
                        <select
                          aria-label="Invoke page target"
                          value={node.page}
                          onChange={(e) => {
                            const page = e.target.value;
                            change((g) => ({
                              ...g,
                              actions: g.actions.map((n) =>
                                n.id === node.id && n.kind === 'invoke' ? { ...n, page } : n
                              ),
                            }));
                          }}
                        >
                          {currentPages(doc)
                            .filter((p) => p.id !== 'main' && p.id !== (doc.activePage ?? 'main'))
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                        </select>
                      </label>
                    ) : node.kind === 'sequence' ? (
                      <div>Runs First, then Second.</div>
                    ) : (
                      <label>
                        Read toggle
                        <select
                          aria-label="Branch toggle"
                          value={node.input}
                          onChange={(e) => {
                            const input = e.target.value;
                            change((g) => ({
                              ...g,
                              actions: g.actions.map((n) =>
                                n.id === node.id && n.kind === 'branch' ? { ...n, input } : n
                              ),
                            }));
                          }}
                        >
                          {graph.nodes
                            .filter((n) => n.kind === 'toggle')
                            .map((n) => (
                              <option value={n.id} key={n.id}>
                                {n.text}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                  </div>
                  {node.kind === 'setVariable' && (
                    <div className={s.dataInput} style={{ top: 105 - 10 }}>
                      <button
                        className={`${card.socket} ${card.left}`}
                        style={
                          {
                            '--socket':
                              node.valueType === 'boolean'
                                ? '#ec79b2'
                                : node.valueType === 'string'
                                  ? '#70c6df'
                                  : '#e6b766',
                          } as React.CSSProperties
                        }
                        data-logic-input={node.id}
                        data-logic-port="value"
                        aria-label="setVariable value data input"
                        title="Value"
                        onClick={() => dataIn(node.id, 'value')}
                      />
                    </div>
                  )}
                  {panel && (
                    <div className={s.dataInput} style={{ top: 135 }}>
                      <button
                        className={`${card.socket} ${card.left}`}
                        style={{ '--socket': '#70c6df' } as React.CSSProperties}
                        data-logic-input={node.id}
                        data-logic-port="text"
                        aria-label={`${node.kind} text data input`}
                        title="Text · string"
                        onClick={() => dataIn(node.id, 'text')}
                      />
                    </div>
                  )}
                  {(panel || node.kind === 'branch') && (
                    <div className={s.dataInput} style={{ top: (panel ? 115 : 105) - 10 }}>
                      <button
                        className={`${card.socket} ${card.left}`}
                        style={{ '--socket': '#ec79b2' } as React.CSSProperties}
                        data-logic-input={node.id}
                        data-logic-port={panel ? 'visible' : 'condition'}
                        aria-label={`${node.kind} ${panel ? 'visible' : 'condition'} data input`}
                        title={panel ? 'Visible · boolean' : 'Condition · boolean'}
                        onClick={() => dataIn(node.id, panel ? 'visible' : 'condition')}
                      />
                    </div>
                  )}
                  {panel &&
                    (node.kind === 'toggle' || node.kind === 'slider' || node.kind === 'numberField') && (
                      <div className={s.outputRow} style={{ top: dataOutputY(node.id) - 11 }}>
                        <span>Value</span>
                        <button
                          className={`${card.socket} ${card.right}`}
                          style={
                            {
                              '--socket': node.kind === 'toggle' ? '#ec79b2' : '#e6b766',
                            } as React.CSSProperties
                          }
                          aria-label={`${node.kind} value data output`}
                          aria-pressed={dataSource === node.id}
                          onPointerDown={(e) => startDataDrag(e, node.id)}
                          onClick={() => {
                            if (!suppressClick.current)
                              setDataSource(dataSource === node.id ? undefined : node.id);
                          }}
                        />
                      </div>
                    )}
                  {outputs
                    .filter((o) => o.id === node.id)
                    .map((o) => (
                      <div key={o.port} className={s.outputRow} style={{ top: portY(o) - 11 }}>
                        <span>
                          {o.port === 'layout'
                            ? 'Parent'
                            : o.port === 'button'
                              ? 'Click'
                              : o.port === 'change'
                                ? 'Changed'
                                : o.port === 'otherwise'
                                  ? node.kind === 'sequence'
                                    ? 'Second'
                                    : 'Off'
                                  : node.kind === 'sequence'
                                    ? 'First'
                                    : node.kind === 'branch'
                                      ? 'On'
                                      : 'Then'}
                        </span>
                        <button
                          className={`${card.socket} ${card.right}`}
                          style={
                            { '--socket': o.port === 'layout' ? '#69c8b2' : '#a99dea' } as React.CSSProperties
                          }
                          data-selected={(source?.id === o.id && source.port === o.port) || undefined}
                          aria-label={`${node.kind} ${o.port} output`}
                          title="Drag or click to connect; click twice to disconnect"
                          onPointerDown={(e) => dragWire(e, o)}
                          onClick={() => {
                            if (suppressClick.current) return;
                            if (source?.id === o.id && source.port === o.port) disconnect(o);
                            else {
                              setSource(o);
                              setMessage(
                                o.port === 'layout'
                                  ? 'Select a row or column input.'
                                  : 'Select an action or branch input.'
                              );
                            }
                          }}
                        />
                      </div>
                    ))}
                </article>
              );
            })}
            {(graph.dataNodes ?? []).map((node) => {
              const p = pos(node.id),
                dataType = dataOutputType(graph, node.id),
                isBool = dataType === 'boolean';
              return (
                <article
                  key={node.id}
                  data-data-node={node.kind}
                  className={`${card.node} ${selected === node.id ? card.selected : ''} ${s.graphNode}`}
                  style={
                    {
                      left: p.x,
                      top: p.y,
                      width: 230,
                      height: 200,
                      '--heading': '#665135',
                      '--header': '34px',
                      '--pad': '8px',
                      '--row': '28px',
                    } as React.CSSProperties
                  }
                  onPointerDown={() => {
                    setSelected(node.id);
                    setInspectorTab('properties');
                  }}
                >
                  <header
                    className={card.header}
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).closest('button')) return;
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      history.begin();
                      drag.current = { id: node.id, x: e.clientX, y: e.clientY, ox: p.x, oy: p.y };
                    }}
                    onPointerMove={(e) => {
                      const d = drag.current;
                      if (d?.id === node.id)
                        setDoc((old) => ({
                          ...old,
                          positions: {
                            ...old.positions,
                            [node.id]: {
                              x: Math.max(0, Math.min(2160, d.ox + (e.clientX - d.x) / view.zoom)),
                              y: Math.max(0, Math.min(1350, d.oy + (e.clientY - d.y) / view.zoom)),
                            },
                          },
                        }));
                    }}
                    onPointerUp={() => {
                      drag.current = null;
                      history.end();
                    }}
                    onPointerCancel={() => {
                      drag.current = null;
                      history.end();
                    }}
                  >
                    <Icon name="Binary" size={14} />
                    <strong>{node.kind[0].toUpperCase() + node.kind.slice(1)}</strong>
                    <button aria-label={`Delete ${node.kind} data node`} onClick={() => remove(node.id)}>
                      <Icon name="X" size={13} />
                    </button>
                  </header>
                  <div className={`${card.body} ${s.nodeContent}`}>
                    {node.kind === 'getVariable' && (
                      <label>
                        Variable
                        <select
                          aria-label="Get variable target"
                          value={node.variable}
                          onChange={(e) => {
                            const variable = e.target.value;
                            change((g) => ({
                              ...g,
                              dataNodes: g.dataNodes?.map((n) =>
                                n.id === node.id && n.kind === 'getVariable' ? { ...n, variable } : n
                              ),
                            }));
                          }}
                        >
                          {availableVariables
                            .filter((v) => typeof v.value === node.valueType)
                            .map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.name}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                    {node.kind === 'string' && (
                      <label>
                        Text
                        <input
                          aria-label="Text constant value"
                          value={node.value}
                          maxLength={400}
                          onChange={(e) => {
                            const value = e.target.value;
                            change((g) => ({
                              ...g,
                              dataNodes: g.dataNodes?.map((n) =>
                                n.id === node.id && n.kind === 'string' ? { ...n, value } : n
                              ),
                            }));
                          }}
                        />
                      </label>
                    )}
                    {node.kind === 'number' && (
                      <label>
                        Number
                        <input
                          type="number"
                          aria-label="Number value"
                          value={node.value}
                          onChange={(e) => {
                            const value = e.target.valueAsNumber;
                            if (!Number.isFinite(value)) return;
                            change((g) => ({
                              ...g,
                              dataNodes: g.dataNodes?.map((n) =>
                                n.id === node.id && n.kind === 'number' ? { ...n, value } : n
                              ),
                            }));
                          }}
                        />
                      </label>
                    )}
                    {node.kind === 'boolean' && (
                      <label className={s.check}>
                        <input
                          type="checkbox"
                          aria-label="Boolean value"
                          checked={node.value}
                          onChange={(e) => {
                            const value = e.target.checked;
                            change((g) => ({
                              ...g,
                              dataNodes: g.dataNodes?.map((n) =>
                                n.id === node.id && n.kind === 'boolean' ? { ...n, value } : n
                              ),
                            }));
                          }}
                        />
                        Value
                      </label>
                    )}
                    {(node.kind === 'math' || node.kind === 'compare' || node.kind === 'logic') && (
                      <label>
                        Operation
                        <select
                          aria-label={`${node.kind} operation`}
                          value={node.op}
                          onChange={(e) => {
                            const op = e.target.value;
                            change((g) => ({
                              ...g,
                              dataNodes: g.dataNodes?.map((n) =>
                                n.id === node.id ? ({ ...n, op } as DataNode) : n
                              ),
                              dataLinks: (g.dataLinks ?? []).filter((l) => {
                                if (l.to !== node.id) return true;
                                const changed = {
                                  ...g,
                                  dataNodes: g.dataNodes?.map((n) =>
                                    n.id === node.id ? ({ ...n, op } as DataNode) : n
                                  ),
                                };
                                return !!dataInputType(changed, l.to, l.input);
                              }),
                            }));
                          }}
                        >
                          {(node.kind === 'math'
                            ? mathOperations
                            : node.kind === 'compare'
                              ? compareOperations
                              : logicOperations
                          ).map((op) => (
                            <option key={op} value={op}>
                              {op}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                  {(['a', 'b', 'c'] as const)
                    .filter((port) => dataInputType(graph, node.id, port))
                    .map((port) => (
                      <div key={port} className={s.dataInput} style={{ top: dataInputY(node.id, port) - 10 }}>
                        <button
                          className={`${card.socket} ${card.left}`}
                          style={
                            {
                              '--socket':
                                dataInputType(graph, node.id, port) === 'boolean' ? '#ec79b2' : '#e6b766',
                            } as React.CSSProperties
                          }
                          data-logic-input={node.id}
                          data-logic-port={port}
                          aria-label={`${node.kind} ${port} data input`}
                          title={`${port} · ${dataInputType(graph, node.id, port)}`}
                          onClick={() => dataIn(node.id, port)}
                        />
                      </div>
                    ))}
                  <div className={s.outputRow} style={{ top: dataOutputY(node.id) - 11 }}>
                    <span>{isBool ? 'Boolean' : dataType === 'string' ? 'Text' : 'Number'}</span>
                    <button
                      className={`${card.socket} ${card.right}`}
                      style={
                        {
                          '--socket': isBool ? '#ec79b2' : dataType === 'string' ? '#70c6df' : '#e6b766',
                        } as React.CSSProperties
                      }
                      aria-label={`${node.kind} value data output`}
                      aria-pressed={dataSource === node.id}
                      onPointerDown={(e) => startDataDrag(e, node.id)}
                      onClick={() => {
                        if (!suppressClick.current)
                          setDataSource(dataSource === node.id ? undefined : node.id);
                      }}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        </div>
        {showInspector && (
          <aside className={s.inspector}>
            <div className={s.inspectorHead}>
              <Icon name="SlidersHorizontal" size={15} />
              <strong>Inspector</strong>
              <button
                className={s.iconButton}
                aria-label="Close properties"
                onClick={() => setShowInspector(false)}
              >
                <Icon name="X" size={14} />
              </button>
            </div>
            <div role="tablist" className={s.inspectorTabs} aria-label="Developer inspector">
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
              <div className={s.inspectorBody} role="tabpanel" aria-label="Pages and variables">
                <div className={s.sectionTitle}>GRAPH PAGES</div>
                <label>
                  Current page name
                  <input
                    aria-label="Graph page name"
                    maxLength={80}
                    value={currentPages(doc).find((p) => p.id === (doc.activePage ?? 'main'))?.name ?? ''}
                    onChange={(e) => {
                      const name = e.target.value;
                      setDoc((d) => ({
                        ...d,
                        pages: currentPages(d).map((p) =>
                          p.id === (d.activePage ?? 'main') ? { ...p, name } : p
                        ),
                      }));
                    }}
                  />
                </label>
                {(doc.activePage ?? 'main') !== 'main' && (
                  <label>
                    Page entry
                    <select
                      aria-label="Page entry"
                      value={currentPages(doc).find((p) => p.id === doc.activePage)?.entry ?? ''}
                      onChange={(e) => {
                        const entry = e.target.value;
                        setDoc((d) => ({
                          ...d,
                          pages: currentPages(d).map((p) => (p.id === d.activePage ? { ...p, entry } : p)),
                        }));
                      }}
                    >
                      <option value="">Choose an execution node</option>
                      {graph.actions.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.kind === 'action' ? actionLabels[a.action] : a.kind} · {a.id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button type="button" className="button" onClick={addPage}>
                  Add graph page
                </button>
                {(doc.activePage ?? 'main') !== 'main' && (
                  <button
                    type="button"
                    className="button"
                    onClick={async () => {
                      if (
                        currentPages(doc).some(
                          (p) =>
                            p.id !== doc.activePage &&
                            p.graph.actions.some((a) => a.kind === 'invoke' && a.page === doc.activePage)
                        )
                      ) {
                        setMessage('Remove calls to this page before deleting it.');
                        return;
                      }
                      if (
                        !(await confirmAction(
                          'Confirm',
                          'Delete this page and its page variables?',
                          'Continue'
                        ))
                      )
                        return;
                      setDoc((d) => {
                        const id = d.activePage,
                          pages = currentPages(d).filter((p) => p.id !== id),
                          main = pages.find((p) => p.id === 'main')!;
                        const { layout, ...g } = main.graph;
                        return {
                          ...d,
                          pages,
                          activePage: 'main',
                          graph: {
                            ...g,
                            name: d.graph.name,
                            author: d.graph.author,
                            version: d.graph.version,
                            description: d.graph.description,
                          },
                          positions: graphPositions(main.graph),
                          variables: (d.variables ?? []).filter((v) => v.scope !== id),
                        };
                      });
                      setSelected(undefined);
                    }}
                  >
                    Delete current page
                  </button>
                )}
                <div className={s.sectionTitle}>VARIABLES</div>
                {(doc.variables ?? []).map((v) => (
                  <div key={v.id} className={s.variableCard}>
                    <label>
                      Name
                      <input
                        aria-label="Variable name"
                        maxLength={80}
                        value={v.name}
                        onChange={(e) => {
                          const value = e.target.value;
                          setDoc((d) => ({
                            ...d,
                            variables: (d.variables ?? []).map((x) =>
                              x.id === v.id ? { ...x, name: value } : x
                            ),
                          }));
                        }}
                      />
                    </label>
                    <label>
                      Scope
                      <select
                        aria-label={`Scope for ${v.name}`}
                        value={v.scope}
                        onChange={(e) => {
                          const scope = e.target.value;
                          if (variableUsed(v.id)) {
                            setMessage('Remove variable nodes before changing its scope.');
                            return;
                          }
                          setDoc((d) => ({
                            ...d,
                            variables: (d.variables ?? []).map((x) => (x.id === v.id ? { ...x, scope } : x)),
                          }));
                        }}
                      >
                        <option value="global">Plugin-wide</option>
                        {currentPages(doc).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · page
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Type
                      <select
                        aria-label={`Type for ${v.name}`}
                        value={typeof v.value}
                        onChange={(e) => {
                          const type = e.target.value;
                          if (variableUsed(v.id)) {
                            setMessage('Remove variable nodes before changing its type.');
                            return;
                          }
                          setDoc((d) => ({
                            ...d,
                            variables: (d.variables ?? []).map((x) =>
                              x.id === v.id
                                ? { ...x, value: type === 'boolean' ? false : type === 'number' ? 0 : '' }
                                : x
                            ),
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
                          aria-label={`Value for ${v.name}`}
                          checked={v.value}
                          onChange={(e) => {
                            const value = e.target.checked;
                            setDoc((d) => ({
                              ...d,
                              variables: (d.variables ?? []).map((x) =>
                                x.id === v.id ? { ...x, value } : x
                              ),
                            }));
                          }}
                        />{' '}
                        Default value
                      </label>
                    ) : (
                      <label>
                        Default value
                        <input
                          type={typeof v.value === 'number' ? 'number' : 'text'}
                          aria-label={`Value for ${v.name}`}
                          value={v.value}
                          maxLength={400}
                          onChange={(e) => {
                            const value =
                              typeof v.value === 'number' ? e.target.valueAsNumber : e.target.value;
                            if (typeof value === 'number' && !Number.isFinite(value)) return;
                            setDoc((d) => ({
                              ...d,
                              variables: (d.variables ?? []).map((x) =>
                                x.id === v.id ? { ...x, value } : x
                              ),
                            }));
                          }}
                        />
                      </label>
                    )}
                    <button
                      className="button"
                      type="button"
                      aria-label={`Delete ${v.name}`}
                      onClick={() => {
                        if (variableUsed(v.id)) {
                          setMessage('Remove variable nodes before deleting this variable.');
                          return;
                        }
                        setDoc((d) => ({
                          ...d,
                          variables: (d.variables ?? []).filter((x) => x.id !== v.id),
                        }));
                      }}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="button"
                  onClick={() =>
                    setDoc((d) => ({
                      ...d,
                      variables: [
                        ...(d.variables ?? []),
                        {
                          id: uid(),
                          name: `Variable ${(d.variables ?? []).length + 1}`,
                          scope: 'global',
                          value: 0,
                        },
                      ],
                    }))
                  }
                  disabled={(doc.variables?.length ?? 0) >= 64}
                >
                  Add variable
                </button>
                <small>
                  Pages and variable defaults are saved with this plugin. Invoke page nodes execute configured
                  page entries. Number, boolean and text variables can be read and set by connected nodes.
                </small>
              </div>
            ) : selected && all.some((n) => n.id === selected) ? (
              <div className={s.inspectorBody} role="tabpanel" aria-label="Selected node properties">
                {(() => {
                  const node = all.find((n) => n.id === selected)!;
                  return (
                    <>
                      <div className={s.sectionTitle}>NODE PROPERTIES</div>
                      <strong>{node.kind[0].toUpperCase() + node.kind.slice(1)}</strong>
                      <small>Node ID · {node.id}</small>
                      {'text' in node && (
                        <label>
                          Label
                          <input
                            aria-label="Selected node label"
                            value={node.text}
                            maxLength={400}
                            onChange={(e) => {
                              const text = e.target.value;
                              change((g) => ({
                                ...g,
                                nodes: g.nodes.map((n) => (n.id === node.id ? { ...n, text } : n)),
                              }));
                            }}
                          />
                        </label>
                      )}
                      {node.kind === 'action' && (
                        <label>
                          Built-in action
                          <select
                            aria-label="Selected node action"
                            value={node.action}
                            onChange={(e) => {
                              const action = e.target.value as PluginAction;
                              change((g) => ({
                                ...g,
                                actions: g.actions.map((n) =>
                                  n.id === node.id && n.kind === 'action' ? { ...n, action } : n
                                ),
                              }));
                            }}
                          >
                            {Object.entries(actionLabels).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {(node.kind === 'getVariable' || node.kind === 'setVariable') && (
                        <label>
                          Variable
                          <select
                            aria-label="Selected node variable"
                            value={node.variable}
                            onChange={(e) => {
                              const variable = e.target.value;
                              change((g) => ({
                                ...g,
                                actions: g.actions.map((n) =>
                                  n.id === node.id && n.kind === 'setVariable' ? { ...n, variable } : n
                                ),
                                dataNodes: g.dataNodes?.map((n) =>
                                  n.id === node.id && n.kind === 'getVariable' ? { ...n, variable } : n
                                ),
                              }));
                            }}
                          >
                            {availableVariables
                              .filter((v) => typeof v.value === node.valueType)
                              .map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.name}
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                      {node.kind === 'string' && (
                        <label>
                          Text
                          <input
                            aria-label="Selected node text value"
                            value={node.value}
                            maxLength={400}
                            onChange={(e) => {
                              const value = e.target.value;
                              change((g) => ({
                                ...g,
                                dataNodes: g.dataNodes?.map((n) =>
                                  n.id === node.id && n.kind === 'string' ? { ...n, value } : n
                                ),
                              }));
                            }}
                          />
                        </label>
                      )}
                      {node.kind === 'number' && (
                        <label>
                          Value
                          <input
                            type="number"
                            aria-label="Selected node value"
                            value={node.value}
                            onChange={(e) => {
                              const value = e.target.valueAsNumber;
                              if (!Number.isFinite(value)) return;
                              change((g) => ({
                                ...g,
                                dataNodes: g.dataNodes?.map((n) =>
                                  n.id === node.id && n.kind === 'number' ? { ...n, value } : n
                                ),
                              }));
                            }}
                          />
                        </label>
                      )}
                      {node.kind === 'boolean' && (
                        <label>
                          <input
                            type="checkbox"
                            aria-label="Selected node value"
                            checked={node.value}
                            onChange={(e) => {
                              const value = e.target.checked;
                              change((g) => ({
                                ...g,
                                dataNodes: g.dataNodes?.map((n) =>
                                  n.id === node.id && n.kind === 'boolean' ? { ...n, value } : n
                                ),
                              }));
                            }}
                          />{' '}
                          Value
                        </label>
                      )}
                      {(node.kind === 'slider' || node.kind === 'numberField') &&
                        (['min', 'max', 'step', 'initial'] as const).map((key) => (
                          <label key={key}>
                            {key[0].toUpperCase() + key.slice(1)}
                            <input
                              type="number"
                              aria-label={`Selected node ${key}`}
                              value={typeof node[key] === 'number' ? node[key] : 0}
                              onChange={(e) => {
                                const value = e.target.valueAsNumber;
                                if (!Number.isFinite(value)) return;
                                change((g) => ({
                                  ...g,
                                  nodes: g.nodes.map((n) => (n.id === node.id ? { ...n, [key]: value } : n)),
                                }));
                              }}
                            />
                          </label>
                        ))}
                      {node.kind === 'toggle' && (
                        <label>
                          <input
                            type="checkbox"
                            aria-label="Selected node initially on"
                            checked={node.initial === true}
                            onChange={(e) => {
                              const initial = e.target.checked;
                              change((g) => ({
                                ...g,
                                nodes: g.nodes.map((n) => (n.id === node.id ? { ...n, initial } : n)),
                              }));
                            }}
                          />{' '}
                          Initially on
                        </label>
                      )}
                      {(node.kind === 'math' || node.kind === 'logic' || node.kind === 'compare') && (
                        <label>
                          Operation
                          <select
                            aria-label="Selected node operation"
                            value={node.op}
                            onChange={(e) => {
                              const op = e.target.value;
                              change((g) => {
                                const changed = {
                                  ...g,
                                  dataNodes: g.dataNodes?.map((n) =>
                                    n.id === node.id ? ({ ...n, op } as DataNode) : n
                                  ),
                                };
                                return {
                                  ...changed,
                                  dataLinks: (g.dataLinks ?? []).filter(
                                    (l) => l.to !== node.id || !!dataInputType(changed, l.to, l.input)
                                  ),
                                };
                              });
                            }}
                          >
                            {(node.kind === 'math'
                              ? mathOperations
                              : node.kind === 'logic'
                                ? logicOperations
                                : compareOperations
                            ).map((op) => (
                              <option key={op} value={op}>
                                {op}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {node.kind === 'branch' && (
                        <label>
                          Read toggle
                          <select
                            aria-label="Selected node branch toggle"
                            value={node.input}
                            onChange={(e) => {
                              const input = e.target.value;
                              change((g) => ({
                                ...g,
                                actions: g.actions.map((n) =>
                                  n.id === node.id && n.kind === 'branch' ? { ...n, input } : n
                                ),
                              }));
                            }}
                          >
                            {graph.nodes
                              .filter((n) => n.kind === 'toggle')
                              .map((n) => (
                                <option key={n.id} value={n.id}>
                                  {n.text}
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                      <small>Sockets are edited directly on the graph.</small>
                    </>
                  );
                })()}
                <div className={s.sectionTitle}>PANEL PREVIEW</div>
                <PluginPanel
                  plugin={previewGraph}
                  demo
                  onDemoActions={(actions) =>
                    setPreviewResult(
                      actions.length
                        ? `Would run: ${actions.map((action) => actionLabels[action]).join(' → ')}`
                        : 'No actions connected.'
                    )
                  }
                />
                <small>Preview only · Actions are simulated, not executed.</small>
                {previewResult && <small role="status">{previewResult}</small>}
              </div>
            ) : (
              <div className={s.inspectorBody} role="tabpanel" aria-label="Plugin properties">
                <div className={s.sectionTitle}>MANIFEST</div>
                <label>
                  Name
                  <input
                    aria-label="Plugin name"
                    maxLength={80}
                    value={graph.name}
                    onChange={(e) => change((g) => ({ ...g, name: e.target.value }))}
                  />
                </label>
                <label>
                  Author
                  <input
                    aria-label="Plugin author"
                    maxLength={80}
                    value={graph.author}
                    onChange={(e) => change((g) => ({ ...g, author: e.target.value }))}
                  />
                </label>
                <label>
                  Version
                  <input
                    aria-label="Plugin version"
                    maxLength={40}
                    value={graph.version}
                    onChange={(e) => change((g) => ({ ...g, version: e.target.value }))}
                  />
                </label>
                <label>
                  Description
                  <textarea
                    aria-label="Plugin description"
                    maxLength={400}
                    value={graph.description}
                    onChange={(e) => change((g) => ({ ...g, description: e.target.value }))}
                  />
                </label>
                <div className={s.sectionTitle}>PANEL PREVIEW</div>
                <PluginPanel
                  plugin={previewGraph}
                  demo
                  onDemoActions={(actions) =>
                    setPreviewResult(
                      actions.length
                        ? `Would run: ${actions.map((action) => actionLabels[action]).join(' → ')}`
                        : 'No actions connected.'
                    )
                  }
                />
                <small>Preview only · Actions are simulated, not executed.</small>
                {previewResult && <small role="status">{previewResult}</small>}
                <div className={s.sectionTitle}>RUNTIME</div>
                <small>
                  Approved built-in actions only. Creative processing is authored in the Creative graph tab.
                </small>
              </div>
            )}
          </aside>
        )}
      </div>
      <div className={`${artist.footer} ${s.footer}`}>
        <span>
          {all.length} nodes ·{' '}
          {outputs.filter((o) => target(graph, o)).length + (graph.dataLinks?.length ?? 0)} wires
        </span>
        <span className={s.footerHint} role="status">
          {message || 'Drag nodes · Middle-drag to pan · Scroll to zoom · F to frame'}
        </span>
        <div className={s.spacer} />
        <button
          aria-label="Zoom out"
          onClick={() => {
            const el = canvasRef.current;
            if (el) zoomAt(0.8, el.clientWidth / 2, el.clientHeight / 2);
          }}
        >
          <Icon name="Minus" size={14} />
        </button>
        <button className={s.zoomText} title="Frame all nodes" onClick={fitAll}>
          {Math.round(view.zoom * 100)}%
        </button>
        <button
          aria-label="Zoom in"
          onClick={() => {
            const el = canvasRef.current;
            if (el) zoomAt(1.25, el.clientWidth / 2, el.clientHeight / 2);
          }}
        >
          <Icon name="Plus" size={14} />
        </button>
        <button aria-label="Frame all nodes" onClick={fitAll}>
          <Icon name="Scan" size={14} />
        </button>
      </div>
    </div>
  );
}
