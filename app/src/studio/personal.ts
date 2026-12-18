import { create } from 'zustand';
import { readLocal, storeLocal } from './settings';
import type { MenuEntries } from '@/app/overlays';
import type { Box } from '@/desk/layout';
import type { Stage } from './arrangement';

// Only these commands, with these exact arguments, can be added by a file.
// Menu entries supplied by the app retain their live enabled & checked states.
export const tools: Record<string, readonly [string, string, string, string?, string?]> = {
  new: ['New project', 'FilePlus', 'new', '', 'Ctrl N'],
  open: ['Open project', 'FolderOpen', 'open', '', 'Ctrl O'],
  save: ['Save project', 'Save', 'save', '', 'Ctrl S'],
  import: ['Import media', 'Import', 'import', '', 'Ctrl I'],
  export: ['Export scene', 'ArrowUpFromLine', 'export', '', 'Ctrl M'],
  draw: ['Add draw group', 'Pencil', 'new-layer', 'drawing'],
  ink: ['Open drawing tools', 'Brush', 'ink-shelf'],
  shape: ['Draw shape', 'Shapes', 'tool', 'shape', 'Q'],
  text: ['Insert text', 'Type', 'tool', 'text', 'T'],
  node: ['Add Node Graph layer', 'Workflow', 'new-layer', 'nodes'],
  select: ['Select & move', 'MousePointer2', 'tool', 'select', 'V'],
  pan: ['Pan canvas', 'Hand', 'tool', 'hand', 'H'],
  brush: ['Pixel brush', 'SprayCan', 'ink-mode', 'pixel'],
  erase: ['Eraser', 'Eraser', 'tool', 'eraser', 'E'],
  maps: ['Materials & maps', 'Palette', 'materials'],
  studio: ['Material Studio', 'SwatchBook', 'map-studio'],
  add: ['Add layer', 'Layers', 'add-menu'],
  solid: ['New solid', 'Square', 'new-layer', 'solid'],
  bone: ['New bone', 'Bone', 'new-layer', 'bone'],
  group: ['Group layers', 'FolderPlus', 'group'],
  precomp: ['Pre-compose', 'Layers2', 'precompose'],
  copy: ['Duplicate', 'CopyPlus', 'duplicate'],
  find: ['Find layer', 'Search', 'layer-search'],
  prev: ['Previous frame', 'StepBack', 'step', '-1'],
  play: ['Play / pause', 'Play', 'play', '', 'Space'],
  next: ['Next frame', 'StepForward', 'step', '1'],
  key: ['Add keyframe', 'DiamondPlus', 'add-key'],
  auto: ['Toggle auto-key', 'Diamond', 'toggle', 'auto'],
  snap: ['Toggle snapping', 'Magnet', 'toggle', 'snap'],
  marker: ['New marker', 'BookmarkPlus', 'marker'],
  onion: ['Onion skin', 'Blend', 'toggle', 'onion'],
  hold: ['Extend hold', 'Plus', 'cel', 'more'],
  cel: ['New drawing', 'PencilRuler', 'cel', 'new'],
  lip: ['Lip sync', 'AudioLines', 'lip-sync'],
  view: ['Viewer options', 'Scan', 'view-options'],
  scene: ['Scene settings', 'SlidersHorizontal', 'scene-settings'],
  length: ['Scene duration', 'Timer', 'scene-duration'],
  area: ['Work area', 'StretchHorizontal', 'work-area'],
  fit: ['Fit timeline', 'Focus', 'zoom', 'fit'],
  full: ['Maximize preview', 'Maximize', 'maximize', 'monitor'],
  lights: ['Lighting studio', 'Sun', 'space-lighting'],
  shots: ['Director', 'Film', 'space-director'],
  lens: ['Focus and depth', 'Crosshair', 'space-lens'],
  timeline: ['Animation timeline', 'ChartGantt', 'mode', 'timeline'],
  comp: ['Compositing', 'Layers2', 'mode', 'comp'],
  dope: ['Dope sheet', 'LayoutPanelLeft', 'mode', 'dope'],
  graph: ['Graph editor', 'ChartSpline', 'mode', 'graph'],
  sheet: ['Exposure sheet', 'Sheet', 'mode', 'sheet'],
  nodes: ['Node graph', 'Workflow', 'mode', 'nodes'],
  edit: ['Edit video & audio', 'Clapperboard', 'mode', 'edit'],
  Cut: ['Cut', 'Scissors', 'reel-room', 'Cut'],
  Mixer: ['Mixer', 'SlidersVertical', 'reel-room', 'Mixer'],
  Effects: ['Effects', 'Sparkles', 'reel-room', 'Effects'],
  Sounds: ['Sounds', 'AudioWaveform', 'reel-room', 'Sounds'],
  Record: ['Record', 'Mic', 'reel-room', 'Record'],
  Sync: ['Sync', 'Activity', 'reel-room', 'Sync'],
  palette: ['Search commands', 'Search', 'palette'],
  profiles: ['Personal profiles', 'CircleUserRound', 'profiles'],
  manager: ['Manage layouts', 'PanelsTopLeft', 'manager'],
  guide: ['Quick guide', 'BookOpen', 'guide'],
};
export const views = ['timeline', 'comp', 'dope', 'graph', 'sheet', 'nodes', 'edit'];
export const roomList = ['Cut', 'Effects', 'Mixer', 'Sounds', 'Record', 'Sync'];
export const menuNames = ['Main', 'File', 'Edit', 'Layer', 'Animation', 'View', 'Help', 'Project'];
export const defaultQuick = ['new', 'open', 'save', 'import', 'draw', 'ink', 'shape', 'text', 'node'];
const defaultShelf = ['select', 'pan', 'ink', 'shape', 'text', 'maps', 'studio', 'key', 'play', 'marker'];
export const areas = ['Header', 'Toolbox', 'Views', 'Rooms', 'Menus'] as const;
export type Area = (typeof areas)[number];
export interface MenuSpec {
  order: string[];
  hidden: string[];
  labels: Record<string, string>;
}
export interface Kit {
  headers: Record<string, string[]>;
  shelf: string[];
  visible: boolean;
  box: Box;
  menus: Record<string, MenuSpec>;
  labels: Record<string, string>;
  views: string[];
  rooms: string[];
}
const kitKey = 'kinetic.tools.1';
const filter = (v: unknown, ok: (key: string) => boolean, n = 32) =>
  Array.isArray(v)
    ? [...new Set(v.filter((k): k is string => typeof k === 'string' && ok(k)))].slice(0, n)
    : [];
const known = (k: string) => Object.hasOwn(tools, k);
const ordered = (v: unknown, allowed: string[]) => [
  ...new Set([...filter(v, (k) => allowed.includes(k)), ...allowed]),
];
const dict = (v: unknown, ok: (k: string) => boolean) =>
  Object.fromEntries(
    Object.entries(v ?? {})
      .filter(([k, t]) => ok(k) && typeof t === 'string' && !!t.trim())
      .slice(0, 100)
      .map(([k, t]) => [
        k,
        String(t)
          .replace(/[|\n\t]/g, ' ')
          .trim()
          .slice(0, 40),
      ])
  );
const rowId = (k: string) =>
  /^([@#])[a-zA-Z\d_ .:+-]{1,72}$/.test(k) && (!k.startsWith('@') || known(k.slice(1)));
export function cleanKit(raw?: unknown): Kit {
  const v = raw as Partial<Kit> | undefined;
  const headers: Kit['headers'] = {},
    menus: Kit['menus'] = {};
  for (const key of [
    'Global',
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
  ]) {
    const list = v?.headers?.[key];
    if (Array.isArray(list)) headers[key] = filter(list, known, 24);
  }
  for (const key of menuNames) {
    const m = v?.menus?.[key];
    if (m)
      menus[key] = {
        order: filter(m.order, rowId, 100),
        hidden: filter(m.hidden, rowId, 100),
        labels: dict(m.labels, rowId),
      };
  }
  const b = v?.box;
  return {
    headers,
    menus,
    labels: dict(v?.labels, known),
    shelf: Array.isArray(v?.shelf) ? filter(v.shelf, known, 40) : defaultShelf,
    views: ordered(v?.views, views),
    rooms: ordered(v?.rooms, roomList),
    visible: v?.visible === true,
    box:
      b && [b.x, b.y, b.w, b.h].every((n) => Number.isFinite(n) && n >= 0 && n <= 20000)
        ? { x: b.x, y: b.y, w: b.w, h: b.h }
        : { x: 72, y: 85, w: 258, h: 125 },
  };
}
export function headerFor(kit: Kit, stage: Stage) {
  return (
    kit.headers[stage] ??
    kit.headers.Global ??
    (stage === 'Edit' ? ['new', 'open', 'save', 'import', 'timeline'] : defaultQuick)
  );
}
export function barLabel(k: Kit, id: string) {
  return k.labels[id] || tools[id]?.[0] || '';
}
export function describeRows(entries: MenuEntries) {
  const map = new Map<string, readonly unknown[]>();
  for (const r of entries)
    if (Array.isArray(r)) {
      const action = String(r[1]);
      // These use a live layer id (or pair of ids). A custom label applies
      // to the action in every document; never serialize that selection.
      const arg = ['open-nodes', 'node-members', 'node-detach'].includes(action) ? '' : String(r[4] ?? '');
      const id = '#' + action + ':' + arg;
      if (!map.has(id)) map.set(id, r);
    }
  return map;
}
export function menuList(k: Kit, name: string, entries: MenuEntries) {
  const live = describeRows(entries),
    m = k.menus[name];
  const order = [...new Set([...(m?.order ?? []), ...live.keys()])];
  const out = [];
  for (const id of order) {
    const t = id.startsWith('@') && known(id.slice(1)) ? tools[id.slice(1)] : null;
    const item = t ? [barLabel(k, id.slice(1)), t[2], t[1], t[4], t[3]] : live.get(id);
    if (item)
      out.push({
        id,
        item,
        label: String(m?.labels[id] || item[0]),
        icon: String(item[2] || 'Circle'),
        hidden: !!m?.hidden.includes(id),
      });
  }
  return out;
}
export function menuFor(k: Kit, name: string, entries: MenuEntries): MenuEntries {
  if (!Object.hasOwn(k.menus, name)) return entries;
  const rows = menuList(k, name, entries)
    .filter((r) => !r.hidden)
    .map((r) => [r.label, ...r.item.slice(1)]);
  if (name === 'Main' && !rows.some((r) => r[1] === 'personalize'))
    rows.push(['Customize workspace…', 'personalize', 'Wrench']);
  return rows.length ? rows : [['Customize menu…', 'personalize', 'Wrench']];
}
export function reorder(list: string[], id: string, to: number) {
  const a = list.filter((i) => i !== id);
  a.splice(Math.max(0, to), 0, id);
  return a;
}
export interface ToolsState {
  value: Kit;
  live?: Kit;
  editing: boolean;
}
export const useTools = create<ToolsState>(() => ({ value: cleanKit(readLocal(kitKey)), editing: false }));
export const useKit = () => useTools((s) => s.live ?? s.value);
export const kit = () => useTools.getState().live ?? useTools.getState().value;
export function commitKit(input: Kit) {
  const value = cleanKit(input);
  useTools.setState({ value, live: undefined, editing: false });
  return storeLocal(kitKey, value);
}
export function previewKit(next: Kit) {
  useTools.setState({ live: next });
}
export function customize() {
  useTools.setState({ live: kit(), editing: true });
}
export function stopCustom() {
  useTools.setState({ live: undefined, editing: false });
}
