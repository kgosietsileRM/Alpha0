import { cleanWorkspace } from '@/desk/layout';
import { useLayout, pref } from '@/desk/prefs';
import { create } from 'zustand';
import { readLocal, settings, storeLocal } from './settings';
import { bounded, type Box } from '@/desk/layout';
export const labels = {
  library: ['Library', 'FolderOpen'],
  layers: ['Layers', 'Layers'],
  inspector: ['Inspector', 'SlidersHorizontal'],
  materials: ['Materials', 'Palette'],
  members: ['Members', 'Boxes'],
  sockets: ['Node properties', 'Workflow'],
} as const;
export type Panel = keyof typeof labels;
export const panels = Object.keys(labels) as Panel[];
export type Dock = 'left' | 'right' | 'float' | 'graph';
export type Stage =
  | 'Animation'
  | 'Drawing'
  | 'Rigging'
  | '3D'
  | 'Nodes'
  | 'Compositing'
  | 'Graph'
  | 'Exposure'
  | 'Dope'
  | 'Edit';
export type SetName = Stage | 'shared';
export interface Layout {
  pos: Record<Panel, Dock>;
  boxes: Partial<Record<Panel, Box>>;
  front: { left: Panel; right: Panel };
  folded: Partial<Record<Side, boolean>>;
  closed: Panel[];
  mini: Panel[];
  left: number;
  right: number;
  split: number;
}
export const initial = (): Layout => ({
  pos: {
    library: 'left',
    layers: 'left',
    inspector: 'right',
    materials: 'right',
    members: 'graph',
    sockets: 'graph',
  },
  boxes: {},
  front: { left: 'library', right: 'inspector' },
  folded: {},
  closed: [],
  mini: [],
  left: 0,
  right: 0,
  split: 0.48,
});
const stages: Stage[] = [
  'Animation',
  'Drawing',
  'Rigging',
  '3D',
  'Nodes',
  'Compositing',
  'Graph',
  'Exposure',
  'Dope',
  'Edit',
];
export const isNodePane = (id: Panel) => id === 'members' || id === 'sockets';
function cleaned(o?: Partial<Layout>) {
  const a = initial();
  if (!o) return a;
  for (const d of ['left', 'right'] as const) {
    if (o.folded?.[d] === true) a.folded[d] = true;
    if (panels.includes(o.front?.[d] as Panel)) a.front[d] = o.front![d];
    if (o[d] && o[d]! > 0 && o[d]! <= 1000) a[d] = Number(o[d]);
  }
  if (o.split && o.split > 0.1 && o.split < 0.9) a.split = Number(o.split);
  for (const p of panels) {
    const d = o.pos?.[p];
    if (d && (['left', 'right', 'float'].includes(d) || (d === 'graph' && isNodePane(p)))) a.pos[p] = d;
    const b = o.boxes?.[p];
    if (settings().floats && b && [b.x, b.y, b.w, b.h].every(Number.isFinite))
      a.boxes[p] = bounded(b, { w: 20000, h: 15000 });
    if (Array.isArray(o.closed) && o.closed.includes(p)) a.closed.push(p);
    if (Array.isArray(o.mini) && o.mini.includes(p)) a.mini.push(p);
  }
  return a;
}
export type Book = Partial<Record<SetName, Layout>>;
export interface Named {
  name: string;
  book: Book;
  overrides: Stage[];
  edit: unknown;
  timeline?: boolean;
}
interface Placement {
  stage: Stage;
  book: Book;
  overrides: Stage[];
  named: Named[];
  raised?: Panel;
  mobile?: Panel;
  mounted: Panel[];
}
const key = 'kinetic.studio.panes.v2';
export function validBook(raw: Book | undefined) {
  const result: Book = { shared: cleaned(raw?.shared) };
  for (const stage of stages) if (raw?.[stage]) result[stage] = cleaned(raw[stage]);
  return result;
}
const filter = (o: unknown) => stages.filter((k) => Array.isArray(o) && o.includes(k));
const saved = readLocal(key);
export const usePanes = create<Placement>(() => ({
  stage: 'Animation',
  mounted: [],
  book: validBook(settings().restore ? saved?.book : undefined),
  overrides: filter(settings().restore ? saved?.overrides : undefined),
  named: Array.isArray(saved?.named)
    ? saved.named
        .slice(0, 24)
        .filter((p: Named) => typeof p?.name === 'string' && p.name.trim().length)
        .map((p: Named) => sanitizeNamed(p))
    : [],
}));
export const putPanes = usePanes.setState;
let queued: number;
export function persist() {
  const { book, overrides, named } = usePanes.getState();
  return storeLocal(key, { book, overrides, named });
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', persist);
  usePanes.subscribe(() => {
    clearTimeout(queued);
    queued = window.setTimeout(persist, 125);
  });
}
export function workspaceKey(p = usePanes.getState()): SetName {
  const org = settings().organization;
  return org === 'Independent' || (org === 'Shared + overrides' && p.overrides.includes(p.stage))
    ? p.stage
    : 'shared';
}
export function layout(p = usePanes.getState()) {
  const l =
    p.book[workspaceKey(p)] ??
    (settings().organization === 'Independent' ? undefined : p.book.shared) ??
    initial();
  // The node graph's own panels are part of the graph, not the bench:
  // members always sits at the graph's left edge and the inspector at its
  // right. They cannot be docked elsewhere or floated.
  return { ...l, pos: { ...l.pos, members: 'graph' as const, sockets: 'graph' as const } };
}
export function changeLayout(diff: Partial<Layout>) {
  putPanes((p) => ({ book: { ...p.book, [workspaceKey(p)]: { ...layout(p), ...diff } } }));
}
export function reveal(p: Panel) {
  const l = layout(),
    d = l.pos[p];
  putPanes({ raised: p, mobile: innerWidth < 880 ? p : undefined });
  changeLayout({
    folded: d === 'left' || d === 'right' ? { ...l.folded, [d]: false } : l.folded,
    closed: l.closed.filter((a) => a !== p),
    mini: l.mini.filter((a) => a !== p),
    front: d === 'float' || d === 'graph' ? l.front : { ...l.front, [d]: p },
  });
}
export function relocate(p: Panel, d: Dock, b?: Box) {
  const l = layout();
  changeLayout({ pos: { ...l.pos, [p]: d }, boxes: { ...l.boxes, [p]: b ?? l.boxes[p] } });
  reveal(p);
}
export function resetPane(p: Panel) {
  const l = layout();
  changeLayout({ boxes: { ...l.boxes, [p]: undefined } });
  relocate(p, initial().pos[p]);
}
export function resetStudio() {
  putPanes({ book: validBook(undefined), overrides: [], mobile: undefined, raised: undefined });
}

export function sanitizeNamed(p: Named): Named {
  return {
    name: p.name.trim().slice(0, 42),
    book: validBook(p.book),
    overrides: filter(p.overrides),
    edit: cleanWorkspace(p.edit),
    timeline: typeof p.timeline === 'boolean' ? p.timeline : undefined,
  };
}
export function snapshot(name: string, timeline?: boolean): Named {
  const { book, overrides } = usePanes.getState();
  return { name, book, overrides, timeline, edit: useLayout.getState().rooms };
}
export function restore(t: Named) {
  const { book, overrides, edit } = sanitizeNamed(t);
  putPanes({ book, overrides, mobile: undefined, raised: undefined });
  pref({ rooms: cleanWorkspace(edit), name: '', focus: undefined, phone: undefined, top: [] });
  return layout();
}

export type Side = 'left' | 'right';
/** The real front tab, including moved tabs and groups collapsed by the side rails. */
export function dockGroup(st: Placement, d: Side, left: boolean, right: boolean) {
  const a = layout(st),
    front = a.front[d];
  const group = panels.filter(
    (p) => a.pos[p] === d && (!isNodePane(p) || (st.stage === 'Nodes' && st.mounted.includes(p)))
  );
  const enabled = (p: Panel) =>
    !a.closed.includes(p) && (p !== 'library' || left) && (p !== 'inspector' || right);
  const tabs = group.filter(enabled);
  const blocked =
    a.folded[d] ||
    (a.pos[front] === d && ((front === 'library' && !left) || (front === 'inspector' && !right)));
  const current = blocked ? undefined : tabs.includes(front) ? front : tabs[0];
  const reopen = group.includes(front) && !a.closed.includes(front) ? front : (tabs[0] ?? group[0]);
  return { current, reopen, tabs };
}

export const layouts = [
  ['Standard', 'Standard', 'PanelsTopLeft'],
  ['Focus', 'Focus on artwork', 'Maximize'],
  ['Paint', 'Material painting', 'Palette'],
  ['Timing', 'Wide timeline', 'PanelBottom'],
] as const;
export function preset(id: string) {
  const a = initial();
  if (id === 'Paint') a.front.right = 'materials';
  if (id === 'Focus' || id === 'Timing') a.folded = { left: true, right: id === 'Focus' };
  if (id === 'Timing') a.split = 0.32;
  return { a, timeline: id !== 'Focus' && id !== 'Paint' };
}
/** The header describes the active layout, not the last item clicked. A
 * changed split or an unsaved move should not claim a named preset is active. */
export function activeLayout(st: Placement, timeline: boolean) {
  const a = layout(st);
  function same(b: Layout, visible?: boolean) {
    if (visible != null && visible !== timeline) return false;
    for (const d of ['left', 'right'] as const) {
      if (a[d] !== b[d] || !!a.folded[d] !== !!b.folded[d] || a.front[d] !== b.front[d]) return false;
    }
    return (
      Math.abs(a.split - b.split) < 0.00001 &&
      panels.every(
        (p) =>
          a.pos[p] === b.pos[p] &&
          a.closed.includes(p) === b.closed.includes(p) &&
          a.mini.includes(p) === b.mini.includes(p) &&
          (a.pos[p] !== 'float' ||
            (['x', 'y', 'w', 'h'] as const).every((k) => a.boxes[p]?.[k] === b.boxes[p]?.[k]))
      )
    );
  }
  for (const t of st.named) {
    const next = { ...st, overrides: t.overrides, book: t.book };
    if (workspaceKey(st) === workspaceKey(next) && same(layout(next), t.timeline))
      return { name: t.name, title: t.name };
  }
  for (const [id, title] of layouts) {
    const t = preset(id);
    if (same(t.a, t.timeline)) return { preset: id, title };
  }
}
