import {
  useCreativePlugins,
  validateCreative,
  installCreative,
  type CreativePackage,
  type CreativeKind,
} from '@/alpha/creativePlugins';
import { safeName } from '@/engine/io';
import { externalFile, findExternalAsset } from '@/studio/assetFolders';
import { exportFile } from '@/engine/exportFile';
import { PluginPanel } from '@/alpha/PluginPanel';
import { exportType } from './CustomNodes';
import { boundarySide } from './groupSlots';
import { useGroupTools } from './GroupProperties';
import { surfaceStudio } from '@/surface/FinishStudio';
import type { Anchor } from '@/commands/registry';
import { workingProject } from '@/state/editor';
import { mutate, ParameterEdit } from '@/state/history';
import {
  boardCommands,
  frameRects,
  Frames,
  Zones,
  Notes,
  MarkerBands,
  Markers,
  action as command,
  branch,
  type BoardTool,
} from './Board';
import { useBoardInput } from './BoardInput';
import { NetworkToolbar, wrangler, type Preview } from './Wrangler';
import { SignalProof } from './SignalProof';
import { Trail, useDirectory, customCommands, type Directory, CustomControls } from './Subgraph';
import { instance, innerSignals, nodeName } from './modules';
import {
  shownIn,
  modes,
  modeIcons,
  shiftNotes,
  chain,
  bounds,
  release,
  spliceForNode,
  frameAt,
  snapMoveDelta,
} from './network';
import {
  RAIL_GAPS_KEY,
  RAIL_TOOLS_KEY,
  moveRailTool,
  moveRailToolTo,
  sanitizeRailGaps,
  sanitizeRailTools,
  setRailTools,
  toggleRailTool,
} from './railTools';
import {
  SNAP_ALGO_DEFS,
  readSnapSelection,
  snapAlgosForMasterOn,
  toggleSnapAlgo,
  writeSnapSelection,
  type SnapSelection,
} from './snapSelection';
import type { GraphMode, GuideMark, NodeType } from './types';
import { guideSpan } from './types';
import { normalize, readLocal, settings, settingsKey, storeLocal, useConfig, type Settings } from '@/studio/settings';
import { NodeDock } from '@/studio/Workbench';
import { createPortal } from 'react-dom';
import { Btn } from '@/components/controls';
import { drawingSpec, isDrawing } from './draw/catalog';
import { isInk } from '@/ink/tools';
import { gesture, swallowed, dragging } from '@/app/gesture';
import { closePop, overlays, pop, say, modal } from '@/app/overlays';
import { setWorkspace } from '@/app/workspace';
import { pause } from '@/engine/transport';
import { graphEdit, restoreBakes, showBake } from '@/commands/nodes';
import { run } from '@/commands/registry';
import { confirmDialog, inputDialog, field, help } from '@/components/Fields';
import { Icon, cx, styleVars, tip } from '@/components/controls';
import { clamp, uid } from '@/model/math';
import { isIn } from '@/model/tracks';
import type { Layer, Scene } from '@/model/types';
import { L } from '@/state/access';
import { editor, selectScene, useEditor, patchUI } from '@/state/editor';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { ClothPins } from './ClothPins';
import { NodeProperties } from './NodeProperties';
import inspector from './NodeProperties.module.css';
import { NodeCard, RelayDot, type CardProps } from './NodeCard';
import { TextInput } from '@/components/FormControls';
import { actionMenu, nodeGuide, nodeLibrary, presetMenu, describeChoice, type Choice } from './NodeLibrary';
import { MemberPanel, NodeBar, NodeFooter, NoGraph, type BarProps } from './NodePanels';
import { activePaintPort, hasPaint, type PaintPage } from './appearance';
import { bakedChannels } from './bake';
import { dynamicInputs, isBoundary, specFor, portColors } from './catalog';
import { cloneSubgraph, importNodeMedia, parseNodes, saveNodes, useAsset } from './files';
import {
  activeGraph,
  blankGraph,
  compatible,
  adoptExtraTitle,
  connect,
  connectionIssue,
  growDynamicSocket,
  createNode,
  linkedNodes,
  MAX_NODES,
  members,
  removeNodes,
  similarNodes,
  pruneZoneWires,
  resolvedPortType,
  zoneLeftKind,
  zoneOfNode,
  zoneRect,
  type GraphLayer,
} from './graph';
import {
  cable,
  cardHeight,
  cardWidth,
  finishPages,
  fit,
  narrowStarter,
  placeNode,
  portAt,
  spacePaintCards,
  worldPoint,
  WIDTH,
  type Socket,
  type View,
  type XY,
} from './layout';
import { mainRank, socketShapeOf } from './schema';
import { recipe, recipes, type Recipe } from './recipes';
import { profileNetwork, sceneFrame } from './runtime';
import type { GraphNode, NodeGraph, PortType, Wire } from './types';
import s from './NodeEditor.module.css';

const findPort = (n: GraphNode, at: Socket) =>
  specFor(n)[at.side === 'out' ? 'outputs' : 'inputs'].find((p) => p.id === at.port)!;
const sameWire = (a: Wire, b?: Wire) =>
  a.to === b?.to && a.input === b.input && a.from === b.from && a.output === b.output;
/** Quick tools pinned to the graph rail, in display order. The selection is
 * customizable (gear at the rail's foot) and persisted across sessions. */
const RAIL_TOOL_IDS = [
  'add',
  'frameSel',
  'fitAll',
  'zoomIn',
  'zoomOut',
  'zoom100',
  'groupFrame',
  'customNodes',
  'markers',
  'notes',
  'release',
  'wrangler',
  'wrLink',
  'wrLinkNames',
  'wrLinkAll',
  'wrLinkReplace',
  'wrChain',
  'wrReroute',
  'wrMix',
  'wrPreview',
  'wrSwitch',
  'wrCycle',
  'wrCyclePrev',
  'wrFactor',
  'wrLabels',
  'wrCopySettings',
  'wrReset',
  'wrRow',
  'wrColumn',
  'wrSelIn',
  'wrSelOut',
  'wrSelAllIn',
  'wrSelAllOut',
  'wrSameType',
  'wrUnused',
  'wrDelUnused',
  'wrMixMenu',
  'wrRerouteUnused',
  'wrRerouteAll',
  'wrCutStroke',
  'wrRerouteStroke',
  'wrTextures',
  'wrTextureFiles',
  'wrDuplicate',
  'wrSwap',
  'wrArrange',
  'wrAlign',
  'wrOutput',
  'wrReconnect',
  'studio',
  'membersToggle',
  'inspectorToggle',
] as const;
/** Ids before which the rail draws a separator by default. Editable from
 * the rail customizer and persisted separately from the tool selection. */
const RAIL_DEFAULT_GAPS = ['zoomIn', 'groupFrame', 'wrangler', 'membersToggle'] as const;
/** Multi-select snapping-algorithm dropdown for the graph header.
 * Changes apply instantly; the popover stays open for several picks. */
function SnapMenu(props: {
  algos: string[];
  grid: number;
  toggle: (id: string) => void;
  setGrid: (n: number) => void;
}) {
  const [on, setOn] = useState(props.algos);
  const [grid, setGrid] = useState(props.grid);
  const toggle = (id: string) => {
    const next = on.includes(id) ? on.filter((x) => x !== id) : [...on, id];
    setOn(next);
    props.toggle(id);
  };
  return (
    <div className={s.snapMenu}>
      {SNAP_ALGO_DEFS.map((a) => (
        <button
          key={a.id}
          type="button"
          className={s.snapMenuRow}
          aria-pressed={on.includes(a.id)}
          title={a.hint}
          onClick={() => toggle(a.id)}
        >
          <span>{a.label}</span>
          {on.includes(a.id) && <Icon name="Check" size={13} className={s.snapMenuCheck} />}
        </button>
      ))}
      <div className={s.snapMenuGrid}>
        <span>Grid spacing</span>
        {[10, 20, 40].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={grid === n}
            disabled={!on.includes('grid')}
            onClick={() => {
              setGrid(n);
              props.setGrid(n);
            }}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}
/** Rail customization: live toggles grouped by area, with search and
 * visibility filtering, collapsible groups, editable separators, a live
 * rail preview, and drag + keyboard reordering. Changes apply instantly
 * — closing the dialog is not a submit. */
function RailCustomizer(props: {
  catalog: RailToolDef[];
  on: string[];
  gaps: string[];
  defaults: string[];
  defaultGaps: string[];
  apply: (ids: string[]) => void;
  applyGaps: (ids: string[]) => void;
}) {
  const [on, setOn] = useState(props.on);
  const [gaps, setGaps] = useState(props.gaps);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'on' | 'off'>('all');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [dragId, setDragId] = useState<string>();
  const [over, setOver] = useState<{ id: string; after: boolean }>();
  const [highlight, setHighlight] = useState<string>();
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const order = props.catalog.map((t) => t.id);
  const byId = new Map(props.catalog.map((t) => [t.id, t]));
  const apply = (ids: string[]) => {
    setOn(ids);
    props.apply(ids);
  };
  const applyGaps = (ids: string[]) => {
    setGaps(ids);
    props.applyGaps(ids);
  };
  const toggle = (id: string) => apply(toggleRailTool(on, id, order));
  const toggleGap = (id: string) =>
    applyGaps(gaps.includes(id) ? gaps.filter((x) => x !== id) : [...gaps, id]);
  const move = (id: string, dir: 1 | -1) => apply(moveRailTool(on, id, dir));
  const sameList = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((x, i) => x === b[i]);
  const sameSet = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((x) => b.includes(x));
  const isDefault = sameList(on, props.defaults) && sameSet(gaps, props.defaultGaps);
  const essentials = props.catalog
    .filter((t) => t.group !== 'Wrangler' || t.id === 'wrangler')
    .map((t) => t.id);
  const reset = () => {
    apply([...props.defaults]);
    applyGaps([...props.defaultGaps]);
  };
  const endDrag = () => {
    setDragId(undefined);
    setOver(undefined);
  };
  const dropOn = (targetId: string, after: boolean) => {
    const drag = dragId;
    endDrag();
    if (!drag || drag === targetId) return;
    const without = on.filter((x) => x !== drag);
    const at = without.indexOf(targetId);
    if (at < 0) return;
    apply(moveRailToolTo(on, drag, after ? at + 1 : at));
  };
  const locate = (id: string) => {
    const t = byId.get(id);
    setQuery('');
    setFilter('all');
    if (t?.group) setCollapsed((c) => c.filter((x) => x !== t.group));
    setHighlight(id);
    window.setTimeout(() => setHighlight((v) => (v === id ? undefined : v)), 1800);
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        rowRefs.current.get(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      )
    );
  };
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtering = tokens.length > 0 || filter !== 'all';
  const matches = (t: RailToolDef) => {
    const active = on.includes(t.id);
    if (filter === 'on' && !active) return false;
    if (filter === 'off' && active) return false;
    if (!tokens.length) return true;
    const [label, shortcut] = t.tip.split('|');
    const hay = `${label} ${shortcut ?? ''} ${t.group ?? ''} ${t.id}`.toLowerCase();
    return tokens.every((tok) => hay.includes(tok));
  };
  const groups: { name: string; all: RailToolDef[]; tools: RailToolDef[] }[] = [];
  for (const t of props.catalog) {
    const name = t.group ?? 'Tools';
    let g = groups.find((x) => x.name === name);
    if (!g) {
      g = { name, all: [], tools: [] };
      groups.push(g);
    }
    g.all.push(t);
    if (matches(t)) g.tools.push(t);
  }
  const visibleCount = groups.reduce((n, g) => n + g.tools.length, 0);
  const setGroup = (tools: RailToolDef[], shown: boolean) =>
    apply(setRailTools(on, tools.map((t) => t.id), shown, order));
  const clearFilter = () => {
    setQuery('');
    setFilter('all');
  };
  const preview: ReactNode[] = [];
  let seenTool = false;
  let prevGroup = '';
  for (const id of on) {
    const t = byId.get(id);
    if (!t || t.show === false) continue;
    const [label] = t.tip.split('|');
    const grp = t.group ?? 'Tools';
    if (seenTool && (gaps.includes(id) || grp !== prevGroup))
      preview.push(<i key={'pgap-' + id} />);
    seenTool = true;
    prevGroup = grp;
    preview.push(
      <button
        key={t.id}
        type="button"
        {...tip(t.tip)}
        data-highlight={highlight === t.id || undefined}
        aria-label={`Find ${label} in the list`}
        onMouseEnter={() => setHighlight(t.id)}
        onMouseLeave={() => setHighlight((v) => (v === t.id ? undefined : v))}
        onClick={() => locate(t.id)}
      >
        <Icon name={t.icon} size={14} />
      </button>
    );
  }
  return (
    <div className={s.railCust}>
      <div className={s.railCustHead}>
        <div className={s.railCustSearch}>
          <Icon name="Search" size={14} className={s.railCustSearchIcon} />
          <TextInput
            value={query}
            onChange={setQuery}
            ariaLabel="Filter rail tools"
            placeholder="Filter tools…"
            autoFocus
            className={s.railCustSearchInput}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) setQuery('');
            }}
          />
          {query && (
            <button
              type="button"
              className={s.railCustClear}
              aria-label="Clear filter"
              title="Clear filter"
              onClick={() => setQuery('')}
            >
              <Icon name="X" size={13} />
            </button>
          )}
        </div>
        <div className={s.railCustFilters} role="group" aria-label="Filter by visibility">
          {(
            [
              ['all', 'All'],
              ['on', 'Shown'],
              ['off', 'Hidden'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className={s.railCustMain}>
        <div className={s.railCustList} ref={listRef}>
          {groups.map((g) => {
            if (filtering && !g.tools.length) return null;
            const shown = g.all.filter((t) => on.includes(t.id)).length;
            const open = filtering || !collapsed.includes(g.name);
            return (
              <section key={g.name} className={s.railCustGroup}>
                <div className={s.railCustGroupHead}>
                  <button
                    type="button"
                    className={s.railCustGroupToggle}
                    aria-expanded={open}
                    disabled={filtering}
                    title={
                      filtering
                        ? 'Clear the filter to collapse groups'
                        : open
                          ? `Collapse ${g.name}`
                          : `Expand ${g.name}`
                    }
                    onClick={() =>
                      setCollapsed((c) =>
                        open ? [...c, g.name] : c.filter((x) => x !== g.name)
                      )
                    }
                  >
                    <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={13} />
                    <span>{g.name}</span>
                  </button>
                  <span className={s.railCustCount}>
                    {shown} / {g.all.length} shown
                  </span>
                  <button
                    type="button"
                    className={s.railCustGroupBtn}
                    disabled={shown === 0}
                    title={`Hide all ${g.name} tools`}
                    onClick={() => setGroup(g.all, false)}
                  >
                    Hide all
                  </button>
                  <button
                    type="button"
                    className={s.railCustGroupBtn}
                    disabled={shown === g.all.length}
                    title={`Show all ${g.name} tools`}
                    onClick={() => setGroup(g.all, true)}
                  >
                    Show all
                  </button>
                </div>
                {open &&
                  g.tools.map((t) => {
                    const [label, shortcut] = t.tip.split('|');
                    const active = on.includes(t.id),
                      at = on.indexOf(t.id),
                      hasGap = gaps.includes(t.id);
                    let boundary = false;
                    if (active)
                      for (let i = at - 1; i >= 0; i--) {
                        const p = byId.get(on[i]!);
                        if (!p || p.show === false) continue;
                        boundary = (p.group ?? 'Tools') !== (t.group ?? 'Tools');
                        break;
                      }
                    return (
                      <div
                        key={t.id}
                        ref={(el) => {
                          if (el) rowRefs.current.set(t.id, el);
                          else rowRefs.current.delete(t.id);
                        }}
                        className={s.railCustRow}
                        data-highlight={highlight === t.id || undefined}
                        data-over-before={
                          over?.id === t.id && !over.after ? true : undefined
                        }
                        data-over-after={over?.id === t.id && over.after ? true : undefined}
                        onKeyDown={(e) => {
                          if (!e.altKey || !active) return;
                          if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            move(t.id, -1);
                          } else if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            move(t.id, 1);
                          } else if (e.key === 'Home') {
                            e.preventDefault();
                            apply(moveRailToolTo(on, t.id, 0));
                          } else if (e.key === 'End') {
                            e.preventDefault();
                            apply(moveRailToolTo(on, t.id, on.length - 1));
                          }
                        }}
                        onDragOver={(e) => {
                          if (!dragId || !active || dragId === t.id) return;
                          e.preventDefault();
                          const r = e.currentTarget.getBoundingClientRect();
                          const after = e.clientY > r.top + r.height / 2;
                          if (over?.id !== t.id || over.after !== after)
                            setOver({ id: t.id, after });
                          const list = listRef.current;
                          if (list) {
                            const lr = list.getBoundingClientRect();
                            if (e.clientY < lr.top + 28) list.scrollBy(0, -12);
                            else if (e.clientY > lr.bottom - 28) list.scrollBy(0, 12);
                          }
                        }}
                        onDragLeave={(e) => {
                          if (
                            !(e.relatedTarget instanceof Node) ||
                            !e.currentTarget.contains(e.relatedTarget)
                          )
                            setOver((v) => (v?.id === t.id ? undefined : v));
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const r = e.currentTarget.getBoundingClientRect();
                          dropOn(t.id, e.clientY > r.top + r.height / 2);
                        }}
                      >
                        <span
                          className={s.railCustGrip}
                          draggable={active}
                          title={active ? 'Drag to reorder' : 'Show the tool to reorder it'}
                          onDragStart={(e) => {
                            setDragId(t.id);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', t.id);
                            try {
                              e.dataTransfer.setDragImage(
                                e.currentTarget.parentElement!,
                                18,
                                13
                              );
                            } catch {
                              /* fall back to the default drag ghost */
                            }
                          }}
                          onDragEnd={endDrag}
                        >
                          <Icon name="GripVertical" size={14} />
                        </span>
                        <span className={s.railCustPos}>{active ? at + 1 : '—'}</span>
                        <button
                          type="button"
                          className={s.railCustToggle}
                          aria-pressed={active}
                          aria-label={`${active ? 'Hide' : 'Show'} ${label}`}
                          title={`${active ? 'Hide' : 'Show'} ${label}`}
                          onClick={() => toggle(t.id)}
                        >
                          <span className={s.railCustIcon}>
                            <Icon name={t.icon} size={14} />
                          </span>
                          <span className={s.railCustLabel}>{label}</span>
                          {shortcut && <small>{shortcut}</small>}
                          <span
                            className={s.railCustSwitch}
                            data-on={active || undefined}
                            aria-hidden="true"
                          >
                            <span />
                          </span>
                        </button>
                        <button
                          type="button"
                          className={s.railCustGap}
                          aria-pressed={hasGap || boundary}
                          aria-label={`Separator above ${label}`}
                          disabled={!active || at === 0 || boundary}
                          title={
                            !active
                              ? 'Show the tool first'
                              : boundary
                                ? 'A group separator already appears above this tool'
                                : at === 0
                                  ? 'The first tool has no separator above it'
                                  : hasGap
                                    ? 'Remove the separator above this tool'
                                    : 'Add a separator above this tool'
                          }
                          onClick={() => toggleGap(t.id)}
                        >
                          <Icon name="GripHorizontal" size={14} />
                        </button>
                        <button
                          type="button"
                          className={s.railCustMove}
                          disabled={!active || at <= 0}
                          aria-label={`Move ${label} up`}
                          title="Move up"
                          onClick={() => move(t.id, -1)}
                        >
                          <Icon name="ChevronUp" size={13} />
                        </button>
                        <button
                          type="button"
                          className={s.railCustMove}
                          disabled={!active || at < 0 || at >= on.length - 1}
                          aria-label={`Move ${label} down`}
                          title="Move down"
                          onClick={() => move(t.id, 1)}
                        >
                          <Icon name="ChevronDown" size={13} />
                        </button>
                      </div>
                    );
                  })}
              </section>
            );
          })}
          {visibleCount === 0 && (
            <div className={s.railCustEmpty}>
              <Icon name="Search" size={20} />
              <p>No tools match the current filter.</p>
              <button type="button" className={s.railCustAction} onClick={clearFilter}>
                Clear filter
              </button>
            </div>
          )}
        </div>
        <aside className={s.railCustPreview} aria-label="Rail preview">
          <h5>
            <Icon name="LayoutGrid" size={12} /> Rail
          </h5>
          <div className={s.railCustPreviewRail}>
            {preview}
            {preview.length === 0 && (
              <span className={s.railCustPreviewEmpty}>No tools shown</span>
            )}
            <span className={s.railCustPreviewGear} title="Customize rail tools">
              <Icon name="Settings2" size={14} />
            </span>
          </div>
        </aside>
      </div>
      <div className={s.railCustFoot}>
        <span>
          {on.length} of {props.catalog.length} shown
          {isDefault ? ' · defaults' : ''}
        </span>
        <span className={s.railCustHint}>
          <Icon name="GripVertical" size={12} /> drag, or focus a tool and press{' '}
          <kbd>Alt</kbd>+<kbd>↑</kbd>
          <kbd>↓</kbd>
        </span>
        <button
          type="button"
          className={s.railCustAction}
          disabled={sameList(on, essentials)}
          title="Canvas, view and panel tools, plus the Wrangler menu"
          onClick={() => apply([...essentials])}
        >
          Essentials
        </button>
        <button
          type="button"
          className={s.railCustAction}
          disabled={isDefault}
          title="Restore the default tools, order and separators"
          onClick={reset}
        >
          Reset to defaults
        </button>
      </div>
    </div>
  );
}
interface RailToolDef {
  id: string;
  group?: string;
  icon: string;
  tip: string;
  run: (el: HTMLElement) => void;
  disabled?: boolean;
  pressed?: boolean;
  show?: boolean;
}
/** Persisted widths for the graph's side panels (members left, inspector
 * right), dragged from their inner edges. */
const PANEL_W_KEYS = {
  members: 'alpha0.nodePanel.members',
  inspector: 'alpha0.nodePanel.inspector',
} as const;
const savedPanelWidth = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 170 && v <= 640 ? Math.round(v) : null;
const address = (l: Wire, side: Socket['side']): Socket =>
  side === 'in' ? { id: l.to, port: l.input, side } : { id: l.from, port: l.output, side };
const inField = (t: EventTarget | null) =>
  t instanceof Element && !!t.closest('input,select,textarea,[contenteditable=true]');
const isSmall = () => window.innerWidth <= 720;
// Draft layers keep their identity across tab switches. Save only manual views;
// normal fit-to-canvas views continue to respond to changes in panel size.
const cameras = new WeakMap<Layer, { center: XY; zoom: number; narrow: boolean }>();
interface CableDrag {
  socket: Socket;
  type?: PortType;
  end: XY;
}

export function NodeEditor(props: BarProps) {
  const sc = useEditor(selectScene),
    id = useEditor((st) => st.ui.nodeOwner),
    sel = useEditor((st) => st.ui.sel[0]);
  const group = activeGraph(sc, props.embed?.owner ?? id, sel);
  if (!group) return <NoGraph {...props} />;
  return <Workspace {...props} key={group.id} sc={sc} group={group} />;
}

function Workspace({ group, ...props }: BarProps & { group: GraphLayer; sc: Scene }) {
  const dir = useDirectory(group);
  return <Network {...props} key={dir.prefix} dir={dir} />;
}
function Network({ dir, sc, ...bar }: BarProps & { dir: Directory; sc: Scene }) {
  const { root, group, scope } = dir;
  const pluginEdit = useRef(new ParameterEdit());
  const [showHiddenTypes] = useState(false);
  const [pending, setPending] = useState<{ choice: Choice; x: number; y: number } | null>(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const ghostRef = useRef<HTMLDivElement>(null);
  const [, setPaletteTick] = useState(0);
  const showHidden = showHiddenTypes;
  function toggleTypeHidden(type: NodeType) {
    const project = workingProject();
    if (!(project.nodeTypes ?? []).some((d) => d.id === type.id)) return;
    mutate(() => {
      const target = (workingProject().nodeTypes ?? []).find((d) => d.id === type.id);
      if (target) target.hidden = !target.hidden;
    }, `${type.name} ${type.hidden ? 'shown in' : 'hidden from'} the node library`);
    // Re-open the menu so the palette reflects the change immediately.
    setPaletteTick((v) => v + 1);
  }
  useEffect(() => () => pluginEdit.current.finish(), []);
  const installedPlugins = useCreativePlugins((st) => st.items);
  const lensState = useEditor((st) => st.ui.graphLens),
    lens = lensState?.owner === root.id ? lensState.mode : 'Complete';
  const [tool, setTool] = useState<BoardTool>('Navigate');
  const [watch, setWatch] = useState<Preview>();
  const reveal = useEditor((st) => st.ui.nodeReveal);
  useConfig((st) => st.values.cables);
  const { id, nodeGraph: g } = group;
  const embedded = !!bar.embed;
  const frame = useEditor((st) => st.ui.frame),
    current = useEditor((st) => st.ui.sel[0]);
  const result = innerSignals(sceneFrame(sc, frame).graphs.get(root.id)!, dir.prefix, scope);
  const list = useMemo(() => members(sc, root.id), [sc, root.id]);
  const [narrow, setNarrow] = useState(() => innerWidth <= 570 && innerHeight >= 570);
  const baseNodes = narrow ? narrowStarter(g.nodes) : g.nodes;
  const reflow = baseNodes !== g.nodes;
  const canvas = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null);
  const [panel, setPanel] = useState(
    () => !embedded && !isSmall() && !scope && (!g.nodes.some((n) => n.kind === 'render3D') || !!list.length)
  );
  const [properties, setProperties] = useState(() => !embedded && (innerWidth >= 1000 || !!dir.inspect));
  const [picking, setPicking] = useState<string>();
  const playing = useEditor((st) => st.playing);
  const layout = useEditor((st) => st.ui.uiMode);
  function toggleProperties(open = !properties) {
    if (bar.embed) return bar.embed.open();
    setProperties(open);
    if (open && isSmall()) setPanel(false);
  }
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 });
  // Page changes are a view preference, not graph edits or history entries.
  const [pages, setPages] = useState(new Map<string, PaintPage>());
  const nodes = useMemo(() => spacePaintCards(baseNodes, pages), [baseNodes, pages]);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [focused, setFocused] = useState<string>();
  const [selection, select] = useState<string[]>(() => {
    if (dir.returning && g.nodes.some((n) => n.id === dir.returning)) return [dir.returning];
    if (scope) return [];
    if (bar.embed) return bar.embed.initial ? [bar.embed.initial] : [];
    const renderer = g.nodes.find((n) => n.kind === 'render3D');
    return renderer ? [renderer.id] : [];
  });
  const [wire, pick] = useState<Wire>();
  const [drag, setDrag] = useState<CableDrag>();
  const activeSocket = useMemo(
    () => (drag ? { socket: drag.socket, type: drag.type } : undefined),
    [drag?.socket, drag?.type]
  );
  const [move, setMove] = useState<{ ids: string[]; delta: XY }>();
  const [snapGuides, setSnapGuides] = useState<{ x: number[]; y: number[] }>();
  /** Live drop feedback while dragging cards: the wire that would splice in
   * (keyed from:output>to:input) and the frame that would adopt the node. */
  const [drop, setDrop] = useState<{ wire?: string; frame?: string }>();
  const [railToolsOn, setRailToolsOn] = useState<string[]>(() =>
    sanitizeRailTools(readLocal(RAIL_TOOLS_KEY), RAIL_TOOL_IDS, RAIL_TOOL_IDS)
  );
  const snapOn = useConfig((s) => s.values.snapping);
  const setSetting = (patch: Partial<Settings>) => {
    const data = normalize({ ...settings(), ...patch });
    useConfig.setState({ values: data });
    storeLocal(settingsKey, data);
  };
  const [snapSel, setSnapSel] = useState<SnapSelection>(() =>
    readSnapSelection(
      String(settings().snapAlgos ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
    )
  );
  const snapSelRef = useRef(snapSel);
  snapSelRef.current = snapSel;
  const applySnapSel = (next: SnapSelection) => {
    snapSelRef.current = next;
    setSnapSel(next);
    writeSnapSelection(next);
  };
  const [railGaps, setRailGaps] = useState<string[]>(() =>
    sanitizeRailGaps(readLocal(RAIL_GAPS_KEY), RAIL_TOOL_IDS, RAIL_DEFAULT_GAPS)
  );
  const applyRail = (ids: string[]) => {
    setRailToolsOn(ids);
    storeLocal(RAIL_TOOLS_KEY, ids);
  };
  const applyRailGaps = (ids: string[]) => {
    setRailGaps(ids);
    storeLocal(RAIL_GAPS_KEY, ids);
  };
  const [membersW, setMembersW] = useState<number | null>(() =>
    savedPanelWidth(readLocal(PANEL_W_KEYS.members))
  );
  const [inspectorW, setInspectorW] = useState<number | null>(() =>
    savedPanelWidth(readLocal(PANEL_W_KEYS.inspector))
  );
  const [wHint, setWHint] = useState<{ id: string; w: number }>();
  const [dropping, setDropping] = useState(false);
  const autoFit = useRef(true),
    nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const index = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selected = selection.flatMap((id) => index.get(id) ?? []);
  const graphRef = useRef(g);
  graphRef.current = g;
  const watching = watch && index.get(watch.id);
  const pickedId = selected.length === 1 ? selected[0].id : '';
  useLayoutEffect(() => {
    if (bar.embed) bar.embed.select(pickedId ? selected[0] : undefined);
  }, [pickedId, id]);
  const picked = picking && selected.length === 1 && selected[0].id === picking ? selected[0] : undefined;
  const surface = picked && result.cloth.get(picked.id);
  useEffect(() => {
    if (picking && (!surface || group.lock || playing || layout === 'time')) setPicking(undefined);
  }, [picking, surface, group.lock, playing, layout]);
  function togglePins(n: GraphNode) {
    if (group.lock) return;
    if (picking === n.id) {
      setPicking(undefined);
      return;
    }
    pause();
    closePop();
    single([n.id]);
    if (layout === 'time') setWorkspace('studio');
    setPicking(n.id);
  }
  const visibleNodes = !move
    ? nodes
    : nodes.map((n) =>
        move.ids.includes(n.id) ? { ...n, x: n.x + move.delta.x, y: n.y + move.delta.y } : n
      );
  const byId = new Map(visibleNodes.map((n) => [n.id, n]));
  const frames = frameRects(g, visibleNodes, pages);
  const relevant = (n: GraphNode) => shownIn(n, lens) || selection.includes(n.id) || !!drag;
  function frameItems(items: GraphNode[], el: HTMLElement, exact: boolean, all: boolean) {
    const graph = graphRef.current;
    const target = fit(items, el.clientWidth, el.clientHeight, exact, pagesRef.current);
    if (!graph.frames?.length && !graph.notes?.length) return target;
    const { groups, folded } = frameRects(graph, items, pagesRef.current);
    const area = items.filter((n) => !folded.has(n.id));
    const zones = groups.filter((t) => t.kids.length).map((t) => t.rect);
    if (area.length) zones.push(bounds(area, pagesRef.current));
    if (!all && !items.length) return target;
    for (const a of graph.notes ?? []) {
      if (a.anchor && folded.has(a.anchor)) continue;
      if (!all && !items.some((n) => n.id === a.anchor)) continue;
      const xs = a.ink?.map((p) => p[0]) ?? [0, a.width],
        ys = a.ink?.map((p) => p[1]) ?? [
          0,
          Math.min(400, 42 + 18 * Math.floor(a.text.length / Math.max(4, (a.width - 50) / 7))),
        ];
      zones.push({
        x: a.x + Math.min(...xs),
        y: a.y + Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      });
    }
    if (!zones.length) return target;
    const x = Math.min(...zones.map((r) => r.x)),
      y = Math.min(...zones.map((r) => r.y)),
      w = Math.max(...zones.map((r) => r.x + r.width)) - x,
      h = Math.max(...zones.map((r) => r.y + r.height)) - y;
    const zoom = clamp(
      Math.min(
        (el.clientWidth - 56) / Math.max(w, 1),
        (el.clientHeight - (graph.guides?.length ? 56 : 40)) / Math.max(1, h)
      ),
      exact ? 0.08 : 0.35,
      1.12
    );
    return {
      zoom,
      x: Math.round(el.clientWidth / 2 - (x + w / 2) * zoom),
      y: Math.round(el.clientHeight / 2 - (y + h / 2) * zoom),
    };
  }
  function focus(items: GraphNode[]) {
    if (!canvas.current) return;
    const next = items.flatMap((t) => nodesRef.current.find((n) => n.id === t.id) ?? []);
    if (!next.length) return;
    setFocused(undefined);
    autoFit.current = false;
    setView(frameItems(next, canvas.current, true, false));
  }
  function jump(m: GuideMark) {
    const el = canvas.current;
    if (!el) return;
    autoFit.current = false;
    setFocused(undefined);
    setView((v) => {
      // Field spans fit into view: zoom out only as far as needed to show
      // the whole band, centered on it; bookmarks keep the old centering.
      if (m.axis.startsWith('F')) {
        const span = guideSpan(m);
        let zoom = v.zoom,
          cx = m.x,
          cy = m.y;
        if (span.x1 !== undefined && m.axis !== 'FY') {
          cx = (span.x1 + span.x2!) / 2;
          zoom = Math.min(zoom, Math.max(0, el.clientWidth - 160) / Math.max(1, span.x2! - span.x1));
        }
        if (span.y1 !== undefined && m.axis !== 'FX') {
          cy = (span.y1 + span.y2!) / 2;
          zoom = Math.min(zoom, Math.max(0, el.clientHeight - 160) / Math.max(1, span.y2! - span.y1));
        }
        zoom = clamp(zoom, 0.08, 2.5);
        return {
          ...v,
          zoom,
          x: el.clientWidth / 2 - cx * zoom,
          y: el.clientHeight / 2 - cy * zoom,
        };
      }
      return {
        ...v,
        x: m.axis === 'Y' ? v.x : el.clientWidth / 2 - m.x * v.zoom,
        y: m.axis === 'X' ? v.y : el.clientHeight / 2 - m.y * v.zoom,
      };
    });
  }
  const fitAll = useCallback((exact = true) => {
    const el = canvas.current;
    if (!el?.clientWidth || !el.clientHeight) return;
    setFocused(undefined);
    setView(frameItems(nodesRef.current, el, exact, true));
    autoFit.current = true;
  }, []);
  useLayoutEffect(() => {
    if (autoFit.current) fitAll();
  }, [fitAll, narrow, reflow]);
  useLayoutEffect(() => {
    const el = canvas.current!;
    let oldWidth = el.clientWidth,
      oldHeight = el.clientHeight;
    const layer = L(id),
      saved = layer && cameras.get(layer);
    if (!embedded && saved && saved.narrow === (oldWidth <= 570 && oldHeight >= 235)) {
      autoFit.current = false;
      const { center, zoom } = saved;
      setView({ x: oldWidth / 2 - center.x * zoom, y: oldHeight / 2 - center.y * zoom, zoom });
    } else fitAll(!!scope);
    if (scope || dir.returning) el.focus({ preventScroll: true });
    if (dir.inspect && bar.embed) bar.embed.open();
    const resize = new ResizeObserver(() => {
      const width = el.clientWidth,
        height = el.clientHeight;
      if (!width || !height) return;
      setSize({ width, height });
      setNarrow(width <= 570 && height >= 235);
      const dx = width - oldWidth,
        dy = height - oldHeight;
      if (autoFit.current) fitAll();
      else setView((v) => ({ ...v, x: v.x + dx / 2, y: v.y + dy / 2 }));
      oldWidth = width;
      oldHeight = height;
    });
    const small = window.matchMedia('(max-width:720px)');
    const adapt = () => setPanel(!embedded && !small.matches);
    small.addEventListener('change', adapt);
    const dock = window.matchMedia('(min-width:1000px)');
    const resizePanel = () => setProperties(!embedded && dock.matches);
    dock.addEventListener('change', resizePanel);
    resize.observe(el);
    return () => {
      small.removeEventListener('change', adapt);
      dock.removeEventListener('change', resizePanel);
      resize.disconnect();
    };
  }, [fitAll, id]);
  useLayoutEffect(() => {
    const layer = L(id),
      el = canvas.current;
    if (!layer || !el?.clientWidth || !el.clientHeight) return;
    if (embedded) return;
    if (autoFit.current) cameras.delete(layer);
    else
      cameras.set(layer, {
        center: worldPoint(view, el.clientWidth / 2, el.clientHeight / 2),
        zoom: view.zoom,
        narrow,
      });
  }, [view, narrow, id]);
  const zoomAt = useCallback((multiplier: number, clientX?: number, clientY?: number) => {
    const el = canvas.current!;
    setFocused(undefined);
    const r = el.getBoundingClientRect(),
      x = clientX === undefined ? r.width / 2 : clientX - r.left,
      y = clientY === undefined ? r.height / 2 : clientY - r.top;
    autoFit.current = false;
    setView((v) => {
      const zoom = multiplier === 0 ? 1 : clamp(v.zoom * multiplier, 0.08, 2.5);
      return { zoom, x: x - ((x - v.x) * zoom) / v.zoom, y: y - ((y - v.y) * zoom) / v.zoom };
    });
  }, []);
  const zoom = (dir: number) => zoomAt(dir === 0 ? 0 : dir === 1 ? 1.2 : 1 / 1.2);
  useEffect(() => {
    const box = canvas.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        autoFit.current = false;
        setFocused(undefined);
        setView((v) => ({ ...v, x: v.x - (e.deltaX || e.deltaY), y: v.y - (e.deltaX ? e.deltaY : 0) }));
      } else zoomAt(Math.exp(clamp(-e.deltaY * 0.0016, -0.55, 0.55)), e.clientX, e.clientY);
    };
    box.addEventListener('wheel', wheel, { passive: false });
    return () => box.removeEventListener('wheel', wheel);
  }, [zoomAt]);
  function point(clientX: number, clientY: number) {
    const r = canvas.current!.getBoundingClientRect();
    return worldPoint(view, clientX - r.left, clientY - r.top);
  }
  function center() {
    const r = canvas.current!.getBoundingClientRect();
    return worldPoint(view, r.width / 2, r.height / 2);
  }
  function single(ids: string[] = []): void {
    // A cleared selection goes back to group metadata, not the last slot
    // editor. This also prevents an old rename from stealing canvas shortcuts.
    slots?.setActive(undefined);
    select(ids);
    pick(undefined);
    setDrag(undefined);
  }
  function profileGraph() {
    try {
      const { total, rows } = profileNetwork(sc, root, frame);
      if (!rows.length) return say('Nothing to profile in this graph yet', 'Gauge');
      const top = rows.slice(0, 14);
      modal(
        'Graph profile',
        <div>
          <p>{`${g.nodes.length} nodes · ${total.toFixed(2)} ms total at frame ${frame}`}</p>
          {top.map((r) => {
            const node = nodes.find((t) => t.id === r.id);
            const title = node ? node.label || specFor(node).title : r.id;
            const share = total > 0 ? Math.round((r.ms / total) * 100) : 0;
            return <p key={r.id}>{`${r.ms.toFixed(2)} ms (${share}%) — ${title}`}</p>;
          })}
          {rows.length > top.length && <p>{`…and ${rows.length - top.length} more`}</p>}
        </div>,
        { ok: 'Done', icon: 'Gauge' }
      );
    } catch {
      say('Could not profile this graph', 'TriangleAlert');
    }
  }
  function edit(fn: (graph: NodeGraph) => void, redraw = true) {
    graphEdit(
      id,
      (next) => {
        if (reflow)
          for (const n of next.nodes) {
            const visible = nodes.find((node) => n.id === node.id);
            if (visible) {
              n.x = visible.x;
              n.y = visible.y;
            }
          }
        fn(next);
      },
      undefined,
      redraw
    );
  }
  // A phone may fit a whole preset at 25%. Treat those cards as zoom targets
  // rather than tiny, accidentally editable fields. A pending wire survives
  // Fit → zoom to another node, so distant sockets can be linked by tapping.
  const overview = isSmall() && view.zoom < 0.57 && !move;
  function focusScale(n: GraphNode) {
    const el = canvas.current!;
    const scale = Math.min((el.clientWidth - 48) / WIDTH, (el.clientHeight - 28) / cardHeight(n, pages));
    // A mobile tools row can take a few pixels from an otherwise full-height card.
    const paged = hasPaint(n) || isDrawing(n.kind) || n.kind === 'pbrSurface';
    return clamp(scale, paged ? (scale >= 0.8 ? 0.8 : 0.9) : 0.96, isSmall() ? 1.36 : 1.2);
  }
  function centerNode(n: GraphNode, zoom = focusScale(n)) {
    const el = canvas.current!;
    autoFit.current = false;
    setFocused(n.id);
    setView({
      x: el.clientWidth / 2 - (n.x + cardWidth(n) / 2) * zoom,
      y: Math.max(14, (el.clientHeight - cardHeight(n, pages) * zoom) / 2) - n.y * zoom,
      zoom,
    });
  }
  function focusNode(n: GraphNode) {
    const el = canvas.current!;
    centerNode(n);
    if (!drag) single([n.id]);
    el.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!reveal || reveal.owner !== root.id || !size.width) return;
    const n = byId.get(reveal.node.slice(dir.prefix.length));
    patchUI({ nodeReveal: undefined });
    if (!n) return;
    single([n.id]);
    if (!embedded && innerWidth >= 1000) setProperties(true);
    const ids = new Set([...chain(g, [n.id], true), ...chain(g, [n.id], false)]);
    focus(nodes.filter((q) => ids.has(q.id)));
  }, [reveal, root.id, dir.prefix, size.width]);
  const inspect = useEditor((s) => s.ui.nodeInspect);
  useLayoutEffect(() => {
    if (!inspect || inspect.group !== id || !size.width) return;
    const node = byId.get(inspect.node);
    patchUI({ nodeInspect: undefined });
    if (!node) return;
    toggleProperties(true);
    focusNode(node);
  }, [inspect, id, size.width]);
  // Growing a card (e.g. As is → Fill & stroke) should not leave the new
  // controls outside the timeline. Preserve the user's manual view if it fits.
  const previousHeights = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const heights = new Map<string, number>();
    let changed: GraphNode | undefined;
    for (const n of nodes)
      if (hasPaint(n) || isDrawing(n.kind) || n.kind === 'pbrSurface' || isBoundary(n) || n.component) {
        const height = cardHeight(n, pages);
        const prev = previousHeights.current.get(n.id);
        if (prev !== undefined && height !== prev) changed = n;
        heights.set(n.id, height);
      }
    previousHeights.current = heights;
    if (!changed || !canvas.current) return;
    const el = canvas.current;
    if (autoFit.current) {
      const next = fit(nodes, el.clientWidth, el.clientHeight, true, pages);
      // A tab switch should never put a phone back in compact overview.
      if (!overview && isSmall() && next.zoom < 0.57) centerNode(changed);
      else fitAll();
      return;
    }
    if (focused === changed.id) return centerNode(changed);
    const top = view.y + changed.y * view.zoom,
      height = heights.get(changed.id)!;
    if (top < 0 || top + height * view.zoom > el.clientHeight)
      centerNode(changed, Math.min(view.zoom, focusScale(changed)));
  }, [g, pages, fitAll]);
  useLayoutEffect(() => {
    const n = focused && nodesRef.current.find((n) => n.id === focused);
    if (n && !autoFit.current) centerNode(n);
  }, [size]);

  // When even one card is taller than a short phone timeline, keep readable
  // tap targets. Page the viewport, not the node, so wires stay aligned and
  // a pending connection survives the move. A background swipe still pans.
  function pageButtons() {
    const n = focused && byId.get(focused);
    if (!n || overview || !size.height || n.collapsed) return;
    const height = cardHeight(n, pages) * view.zoom;
    if (height <= size.height - 28) return;
    const top = view.y + n.y * view.zoom;
    const move = (sign: number) => {
      const shift = sign * Math.max(64, size.height - 48);
      const y = clamp(top + shift, size.height - height - 14, 14);
      setView({ ...view, y: y - n.y * view.zoom });
    };
    const left = Math.min(size.width - 39, (size.width + WIDTH * view.zoom) / 2 + 11);
    return (
      <>
        {top < 0 && (
          <button
            type="button"
            className={s.pageNode}
            style={{ left, top: 9 }}
            {...tip('Show upper controls')}
            onClick={() => move(1)}
          >
            <Icon name="ChevronUp" />
          </button>
        )}
        {top + height > size.height && (
          <button
            type="button"
            className={s.pageNode}
            style={{ left, bottom: 9 }}
            {...tip('Show lower controls')}
            onClick={() => move(-1)}
          >
            <Icon name="ChevronDown" />
          </button>
        )}
      </>
    );
  }
  function bringIntoView(n: GraphNode, next: GraphNode[]) {
    const el = canvas.current!;
    const inside =
      view.x + n.x * view.zoom > 10 &&
      view.y + n.y * view.zoom > 10 &&
      view.x + (n.x + WIDTH) * view.zoom < el.clientWidth - 10 &&
      view.y + (n.y + cardHeight(n, pages)) * view.zoom < el.clientHeight - 10;
    if (inside) return;
    const entire = fit(next, el.clientWidth, el.clientHeight, true, pages);
    autoFit.current = entire.zoom >= 0.63;
    if (autoFit.current) {
      setFocused(undefined);
      setView(entire);
    } else centerNode(n, hasPaint(n) || isDrawing(n.kind) ? focusScale(n) : clamp(view.zoom, 0.78, 1.1));
  }
  function add(choice: Choice, at?: XY, target?: string, from?: Socket, linkPort?: string) {
    if (nodes.length >= MAX_NODES + (scope ? 2 : 0)) {
      say(`Up to ${MAX_NODES} nodes per group`, 'Info');
      return;
    }
    const n = typeof choice === 'string' ? createNode(choice) : instance(choice),
      kind = n.kind,
      spec = specFor(n),
      c = at ?? center();
    const initial = list.find((l) => l.id === (target ?? current)) ?? list[0];
    if (
      kind === 'ref' ||
      kind === 'clipInput' ||
      (kind !== 'component' && spec.inputs.some((p) => p.type === 'layer' && !p.optional))
    )
      n.values.layer = initial?.id ?? '';
    if (kind === 'value' && from) {
      const v = result.values.get(from.id)?.value;
      if (typeof v === 'number') n.values.number = v;
    }
    let link: Wire | undefined;
    if (from) {
      const type = findPort(byId.get(from.id)!, from).type;
      const sockets = from.side === 'in' ? spec.outputs : spec.inputs;
      const p = linkPort
        ? sockets.find((p) => p.id === linkPort)
        : ((isDrawing(kind) ? sockets.find((p) => p.id === from.port && p.type === type) : undefined) ??
          sockets.find((p) => p.type === type) ??
          sockets.find((p) => (from.side === 'in' ? compatible(p.type, type) : compatible(type, p.type))));
      if (p) {
        // Choosing a paint node from a color/number wire needs a visible
        // override. From a geometry wire, keep the output in As is mode.
        if (from.side === 'out' && !activePaintPort(n, p.id)) n.values.style = 'Fill & stroke';
        const sheet =
          from.side === 'out' &&
          (kind === 'pbrSurface' ? finishPages : drawingSpec(kind)?.pages)?.find((page) =>
            page.keys.includes(p.id)
          );
        if (sheet) setPages((prev) => new Map(prev).set(n.id, sheet.name));
        link =
          from.side === 'in'
            ? { from: n.id, output: p.id, to: from.id, input: from.port }
            : { from: from.id, output: from.port, to: n.id, input: p.id };
      }
    }
    const location = { x: c.x - WIDTH / 2, y: c.y - cardHeight(n, pages) / 2 };
    if (at && !from) Object.assign(n, { x: Math.round(location.x), y: Math.round(location.y) });
    else placeNode({ ...g, nodes }, n, location, pages);
    // Encapsules are created as a pair: the Input half anchors the zone and
    // the Output half is its partner, linked via values.partner both ways.
    const partnerKinds: Partial<Record<string, string>> = {
      closureIn: 'closureOut',
      repeatIn: 'repeatOut',
      forEachIn: 'forEachOut',
    };
    const partnerKind = partnerKinds[kind];
    let partnerNode: GraphNode | undefined;
    if (partnerKind) {
      partnerNode = createNode(partnerKind as GraphNode['kind']);
      const right = n.x + Math.max(460, Math.round(WIDTH * 2.2));
      Object.assign(partnerNode, { x: Math.round(right), y: n.y });
      placeNode({ ...g, nodes: [...nodes, n] }, partnerNode, { x: partnerNode.x, y: partnerNode.y }, pages);
      n.values.partner = partnerNode.id;
      partnerNode.values.partner = n.id;
      if (kind === 'repeatIn' || kind === 'forEachIn') {
        partnerNode.values.payload = n.values.payload ?? 'Geometry';
      }
    }
    edit((next) => {
      next.nodes.push(n);
      if (partnerNode) next.nodes.push(partnerNode);
      if (link) connect(next, link);
    });
    single([n.id]);
    if (isSmall()) setPanel(false);
    if (innerWidth < 1000) setProperties(false);
    bringIntoView(n, [...nodes, n]);
    canvas.current?.focus({ preventScroll: true });
  }
  function addMenu(at: HTMLElement | XY, position?: XY, from?: Socket) {
    if (group.lock) return say('Unlock this graph first', 'Lock');
    setDrag(undefined);
    const match = from && findPort(byId.get(from.id)!, from).type;
    nodeLibrary(
      at,
      (k) =>
        position || from
          ? add(k, position, undefined, from)
          : setPending({ choice: k, x: center().x, y: center().y }),
      from && match
        ? (k) =>
            (from.side === 'out' ? describeChoice(k).inputs : describeChoice(k).outputs).some((p) =>
              match === 'collider' && p.type === 'force'
                ? k === 'collider' || typeof k !== 'string'
                : from.side === 'out'
                  ? compatible(match, p.type)
                  : compatible(p.type, match)
            )
        : undefined,
      { lens, definitions: dir.possible, openLibrary: custom.library, onToggleHidden: toggleTypeHidden, showHidden }
    );
  }
  function remove(ids: string[]) {
    if (!ids.length) return;
    if (
      !ids.some((id) => {
        const n = index.get(id);
        return n && !isBoundary(n);
      })
    )
      return say('Group Input and Group Output stay with the group', 'Info');
    edit((graph) => removeNodes(graph, ids));
    single();
  }
  function copyNodes(items: GraphNode[]) {
    items = items.filter((n) => !isBoundary(n));
    if (!items.length) return;
    useEditor.setState({ nodeClipboard: cloneSubgraph(items, g, 0) });
    say('Nodes copied', 'Copy');
  }
  function paste(data?: NodeGraph) {
    if (!data?.nodes.length) return;
    const dup = cloneSubgraph(data.nodes, data, 32);
    if (!dup.nodes.length) return;
    if (nodes.length + dup.nodes.length > MAX_NODES + (scope ? 2 : 0)) return say('Graph is full', 'Info');
    edit((graph) => {
      graph.nodes.push(...dup.nodes);
      graph.links.push(...dup.links);
      if (dup.frames) (graph.frames ??= []).push(...dup.frames);
      if (dup.notes) (graph.notes ??= []).push(...dup.notes);
    });
    single(dup.nodes.map((n) => n.id));
    bringIntoView(dup.nodes[0], [...nodes, ...dup.nodes]);
  }
  function muteNodes(items: GraphNode[]) {
    items = items.filter((n) => !isBoundary(n));
    if (!items.length) return;
    const muted = !items[0].muted;
    edit((graph) => {
      for (const n of graph.nodes) if (items.some((t) => t.id === n.id)) n.muted = muted;
    });
  }
  function disconnect(address: Socket) {
    edit((graph) => {
      graph.links = graph.links.filter((l) =>
        address.side === 'in'
          ? l.to !== address.id || l.input !== address.port
          : l.from !== address.id || l.output !== address.port
      );
    });
    pick(undefined);
    setDrag(undefined);
  }
  function replace(next: NodeGraph, defs: NodeType[] = []) {
    setPages(new Map());
    setFocused(undefined);
    if (scope) return say('Return to the main graph to replace a network', 'Info');
    graphEdit(id, (_, owner) => {
      if (defs.length) (workingProject().nodeTypes ??= []).push(...defs);
      owner.nodeGraph = next;
      delete owner.pluginDependency;
    });
    single();
    requestAnimationFrame(() => fitAll());
  }
  function onRecipe(kind: Recipe) {
    const [title, , description] = recipes[kind];
    const load = () => replace(recipe(kind, list, current, sc));
    if (group.lock) return;
    if (!nodes.length) {
      load();
      return;
    }
    confirmDialog(
      title,
      `${description} Replace the current nodes? Timeline layers are kept and this edit can be undone.`,
      'Use preset',
      load
    );
  }
  function onCreative(plugin: CreativePackage) {
    if (group.lock || scope) return;
    const chosen =
      list.find((l) => l.id === current && !['audio', 'camera'].includes(l.type)) ??
      list.find((l) => !['audio', 'camera'].includes(l.type));
    if (plugin.kind === 'photo' && !chosen) {
      say('Add a visual layer to the graph group first.', 'Info');
      return;
    }
    const apply = () => {
      const next = JSON.parse(JSON.stringify(plugin.graph)) as NodeGraph;
      for (const node of next.nodes)
        if (node.kind === 'ref' || node.kind === 'layerPath') node.values.layer = chosen?.id ?? '';
      graphEdit(id, (_, owner) => {
        owner.nodeGraph = next;
        owner.pluginDependency = { id: plugin.id, version: plugin.version };
      });
      single();
      requestAnimationFrame(() => fitAll());
    };
    confirmDialog(
      plugin.name,
      `${plugin.description} Replace the current graph nodes? Timeline layers are kept. This graph requires ${plugin.name} ${plugin.version} to be installed.`,
      'Use plugin',
      apply
    );
  }
  async function load(file: File) {
    try {
      if (file.size > 5_000_000) throw Error();
      const defs: NodeType[] = [];
      const next = parseNodes(await file.text(), group, defs);
      const load = () => replace(next, defs);
      if (nodes.length)
        confirmDialog(
          'Load node graph',
          `Replace this group’s nodes with ${next.nodes.length} nodes from ${file.name}?`,
          'Load',
          load
        );
      else load();
    } catch {
      say('Choose a valid .and node graph file', 'CircleAlert');
    }
  }
  function setLens(mode: GraphMode) {
    patchUI({ graphLens: { owner: root.id, mode } });
    setTool('Navigate');
    if (mode === 'Complete') return fitAll();
    const names = nodes.filter((n) => shownIn(n, mode));
    if (!names.length) return say(mode + ' · Add nodes here or search any category', 'Workflow');
    if (names.length < nodes.length) focus(names);
    else fitAll();
  }
  function assign(at: Anchor, items: GraphNode[]) {
    actionMenu(at, [
      'Focus cards in',
      ...modes.map((m, i) =>
        command(
          i ? m : 'Automatic',
          modeIcons[i],
          () =>
            edit((g) => {
              for (const n of g.nodes)
                if (items.some((t) => t.id === n.id)) {
                  if (m === 'Complete') delete n.lane;
                  else n.lane = m;
                }
            }, false),
          '',
          group.lock
        )
      ),
    ]);
  }
  // Stable card callbacks: NodeCard is memoized, so handlers must keep
  // identity across renders. They dispatch through a ref refreshed every
  // render with the latest closures (same pattern as graphRef/nodesRef).
  const live = useRef<{
    edit?: (fn: (graph: NodeGraph) => void, redraw?: boolean) => void;
    single?: (ids?: string[]) => void;
    toggleProperties?: (open?: boolean) => void;
    enter?: (n: GraphNode) => void;
    focusNode?: CardProps['onZoomTo'];
    startMove?: CardProps['onMove'];
    startResize?: CardProps['onResize'];
    socketDown?: CardProps['onSocket'];
    togglePins?: CardProps['onPins'];
    disconnect?: CardProps['onDisconnect'];
    context?: CardProps['onMenu'];
    remove?: (ids: string[]) => void;
    onSelect?: CardProps['onSelect'];
    onPreview?: CardProps['onPreview'];
    onQuickValue?: CardProps['onQuickValue'];
  }>({});
  const stableEdit = useCallback(
    (fn: (graph: NodeGraph) => void, redraw?: boolean) => live.current.edit?.(fn, redraw),
    []
  );
  const stableSingle = useCallback((ids?: string[]) => live.current.single?.(ids), []);
  const stableOpenProperties = useCallback(() => live.current.toggleProperties?.(true), []);
  const cardEnter = useCallback<CardProps['onEnter']>((n) => live.current.enter?.(n), []);
  const cardSelect = useCallback<CardProps['onSelect']>(
    (e, n) => live.current.onSelect?.(e, n),
    []
  );
  const cardZoomTo = useCallback<CardProps['onZoomTo']>((n) => live.current.focusNode?.(n), []);
  const cardMove = useCallback<CardProps['onMove']>((e, n) => live.current.startMove?.(e, n), []);
  const cardResize = useCallback<CardProps['onResize']>(
    (e, n) => live.current.startResize?.(e, n),
    []
  );
  const cardMenu = useCallback<CardProps['onMenu']>((e, n) => live.current.context?.(e, n), []);
  const cardSocket = useCallback<CardProps['onSocket']>(
    (e, port) => live.current.socketDown?.(e, port),
    []
  );
  const cardPins = useCallback<CardProps['onPins']>((n) => live.current.togglePins?.(n), []);
  const cardDisconnect = useCallback<CardProps['onDisconnect']>(
    (sock) => live.current.disconnect?.(sock),
    []
  );
  const cardRemove = useCallback<CardProps['onRemove']>((n) => live.current.remove?.([n.id]), []);
  const cardPreview = useCallback<CardProps['onPreview']>((n) => live.current.onPreview?.(n), []);
  const cardQuickValue = useCallback<CardProps['onQuickValue']>(
    (n) => live.current.onQuickValue?.(n),
    []
  );
  const cardPage = useCallback<CardProps['onPage']>(
    (id, page) => setPages((prev) => new Map(prev).set(id, page)),
    []
  );
  const slots = useGroupTools(dir, stableEdit, stableSingle, stableOpenProperties);
  const groupProperties = () => slots?.properties();
  const custom = customCommands({
    dir,
    selected,
    edit,
    insert: (d) => add(d),
    single,
    focus,
    properties: groupProperties,
  });
  const board = boardCommands({
    graph: g,
    edit,
    locked: !!group.lock,
    selected,
    nodes,
    view,
    center,
    tool,
    setTool,
    jump,
    focus,
    select: single,
    create: custom.create,
  });
  const wranglerFor = (sel: GraphNode[]) =>
    wrangler({
      group,
      selected: sel,
      all: nodes,
      pages,
      edit,
      center,
      focus,
      single,
      lens,
      definitions: dir.possible,
      watch,
      setWatch,
      wire,
      setTool,
    });
  const wrangle = wranglerFor(selected);
  const gestures = useBoardInput({
    tool,
    setTool,
    g,
    locked: !!group.lock,
    nodes,
    frames,
    select: single,
    selection,
    point,
    pan,
    pages,
    board,
    wrangle,
    addMenu,
    cancel: () => {
      pick(undefined);
      setDrag(undefined);
    },
  });
  function openStudio() {
    const active = selected.at(-1);
    const candidates = g.nodes.filter((n) => n.kind === 'pbrSurface');
    const material =
      active?.kind === 'pbrSurface'
        ? active
        : active?.kind === 'surfaceOut'
          ? candidates.find((n) => g.links.some((w) => w.from === n.id && w.to === active.id))
          : !active && candidates.length === 1
            ? candidates[0]
            : undefined;
    if (material) return surfaceStudio(undefined, { owner: group, node: material });
    run('map-studio');
  }
  function networkMenu(at: Anchor) {
    actionMenu(
      at,
      [
        'Shared graph',
        ...modes.map((m, i) => command(m, modeIcons[i], () => setLens(m), lens === m ? '✓' : '')),
        'Network tools',
        branch('Node Wrangler', 'WandSparkles', () => wrangle.menu(at), 'Shift W'),
        branch('Groups…', 'Group', () => board.groups(at), 'Ctrl J'),
        branch('Custom nodes…', 'Component', () => custom.menu(at), 'Ctrl G'),
        branch('Markers…', 'BookmarkPlus', () => board.markers(at), 'Shift M'),
        branch('Annotations…', 'StickyNote', () => board.annotations(at), 'Shift N'),
        command('Box select', 'SquareDashedMousePointer', () => setTool('Box')),
        command('Material Studio', 'SwatchBook', openStudio),
        command('Frame selection', 'Scan', () => focus(selected), 'Shift F', !selected.length),
      ],
      246
    );
  }
  const railCatalog: RailToolDef[] = [
    { id: 'add', group: 'Canvas', icon: 'Plus', tip: 'Add node|Shift A', run: (el) => addMenu(el) },
    { id: 'frameSel', group: 'View', icon: 'Scan', tip: 'Frame selection|Shift F', disabled: !selected.length, run: () => focus(selected) },
    { id: 'fitAll', group: 'View', icon: 'Maximize', tip: 'Fit all nodes|F', run: () => fitAll() },
    { id: 'zoomIn', group: 'View', icon: 'ZoomIn', tip: 'Zoom in|Ctrl +', run: () => zoom(1) },
    { id: 'zoomOut', group: 'View', icon: 'ZoomOut', tip: 'Zoom out|Ctrl −', run: () => zoom(-1) },
    { id: 'zoom100', group: 'View', icon: 'Crosshair', tip: 'Zoom 100%', run: () => zoom(0) },
    { id: 'groupFrame', group: 'Canvas', icon: 'Group', tip: 'Group in frame|Ctrl J', run: (el) => board.groups(el) },
    { id: 'customNodes', group: 'Canvas', icon: 'Component', tip: 'Custom nodes|Ctrl G', run: (el) => custom.menu(el) },
    { id: 'markers', group: 'Canvas', icon: 'BookmarkPlus', tip: 'Graph markers|Shift M', run: (el) => board.markers(el) },
    { id: 'notes', group: 'Canvas', icon: 'StickyNote', tip: 'Annotations|Shift N', run: (el) => board.annotations(el) },
    { id: 'release', group: 'Canvas', icon: 'Ungroup', tip: 'Release selected from frames|Alt J', disabled: !selected.length, run: () => board.releaseSelected() },
    { id: 'wrangler', group: 'Wrangler', icon: 'WandSparkles', tip: 'Node Wrangler|Shift W', run: (el) => wrangle.menu(el) },
    { id: 'wrLink', group: 'Wrangler', icon: 'Cable', tip: 'Link active to selected|K', disabled: selected.length < 2, run: () => wrangle.link() },
    { id: 'wrLinkNames', group: 'Wrangler', icon: 'Link2', tip: 'Link by socket name|Shift K', disabled: selected.length < 2, run: () => wrangle.link('names') },
    { id: 'wrLinkAll', group: 'Wrangler', icon: 'GitBranch', tip: 'Link matching types', disabled: selected.length < 2, run: () => wrangle.link('all') },
    { id: 'wrLinkReplace', group: 'Wrangler', icon: 'Repeat', tip: 'Replace existing links|Alt K', disabled: selected.length < 2, run: () => wrangle.link('best', true) },
    { id: 'wrChain', group: 'Wrangler', icon: 'Route', tip: 'Chain left to right', disabled: selected.length < 2, run: () => wrangle.link('chain') },
    { id: 'wrReroute', group: 'Wrangler', icon: 'SplinePointer', tip: 'Insert reroutes on outputs', disabled: !selected.length, run: () => wrangle.reroute('Connected') },
    { id: 'wrMix', group: 'Wrangler', icon: 'Blend', tip: 'Mix selected|Ctrl 0', disabled: selected.length < 2, run: () => wrangle.mix() },
    { id: 'wrPreview', group: 'Wrangler', icon: 'Eye', tip: 'Preview / cycle socket|Ctrl Shift click', disabled: !selected.length, run: () => wrangle.preview() },
    { id: 'wrSwitch', group: 'Wrangler', icon: 'ReplaceAll', tip: 'Switch node type…', disabled: !selected.length, run: (el) => wrangle.switchNode(el) },
    { id: 'wrCycle', group: 'Wrangler', icon: 'ChevronRight', tip: 'Next operation|Alt →', disabled: !selected.length, run: () => wrangle.cycle(1) },
    { id: 'wrCyclePrev', group: 'Wrangler', icon: 'ChevronLeft', tip: 'Previous operation|Alt ←', disabled: !selected.length, run: () => wrangle.cycle(-1) },
    { id: 'wrFactor', group: 'Wrangler', icon: 'SlidersHorizontal', tip: 'Change factor…', disabled: !selected.length, run: () => wrangle.factor() },
    { id: 'wrLabels', group: 'Wrangler', icon: 'Pencil', tip: 'Batch labels…', disabled: !selected.length, run: () => wrangle.labels() },
    { id: 'wrCopySettings', group: 'Wrangler', icon: 'ClipboardCopy', tip: 'Copy settings from active', disabled: selected.length < 2, run: () => wrangle.useSettings() },
    { id: 'wrReset', group: 'Wrangler', icon: 'RotateCcw', tip: 'Reset node settings', disabled: !selected.length, run: () => wrangle.reset() },
    { id: 'wrRow', group: 'Wrangler', icon: 'ArrowRightLeft', tip: 'Arrange in row', disabled: !selected.length, run: () => wrangle.layout('Row') },
    { id: 'wrColumn', group: 'Wrangler', icon: 'ArrowUpDown', tip: 'Arrange in column', disabled: !selected.length, run: () => wrangle.layout('Column') },
    { id: 'wrSelIn', group: 'Wrangler', icon: 'CornerUpLeft', tip: 'Select immediate inputs', disabled: !selected.length, run: () => wrangle.linked(true, false) },
    { id: 'wrSelOut', group: 'Wrangler', icon: 'CornerDownRight', tip: 'Select immediate outputs', disabled: !selected.length, run: () => wrangle.linked(false, false) },
    { id: 'wrUnused', group: 'Wrangler', icon: 'ScanSearch', tip: 'Select unused nodes', run: () => wrangle.unused() },
    { id: 'wrSelAllIn', group: 'Wrangler', icon: 'Waypoints', tip: 'Select all inputs', disabled: !selected.length, run: () => wrangle.linked(true) },
    { id: 'wrSelAllOut', group: 'Wrangler', icon: 'ListTree', tip: 'Select all outputs', disabled: !selected.length, run: () => wrangle.linked(false) },
    { id: 'wrSameType', group: 'Wrangler', icon: 'Component', tip: 'Select same type', disabled: !selected.length, run: () => wrangle.selectSameType() },
    { id: 'wrDelUnused', group: 'Wrangler', icon: 'Trash2', tip: 'Delete unused nodes…', disabled: !!group.lock, run: () => wrangle.unused(true) },
    { id: 'wrMixMenu', group: 'Wrangler', icon: 'Combine', tip: 'Merge with…', disabled: selected.length < 2, run: (el) => wrangle.mixMenu(el) },
    { id: 'wrRerouteUnused', group: 'Wrangler', icon: 'SplinePointer', tip: 'Insert reroutes on unused outputs', disabled: !selected.length, run: () => wrangle.reroute('Unused') },
    { id: 'wrRerouteAll', group: 'Wrangler', icon: 'Spline', tip: 'Insert reroutes on all outputs', disabled: !selected.length, run: () => wrangle.reroute('All') },
    { id: 'wrCutStroke', group: 'Wrangler', icon: 'Scissors', tip: 'Cut cables with a stroke|Ctrl RMB', pressed: tool === 'Cut', disabled: !!group.lock, run: () => wrangle.setTool('Cut') },
    { id: 'wrRerouteStroke', group: 'Wrangler', icon: 'SplinePointer', tip: 'Reroute with a stroke', pressed: tool === 'Reroute', disabled: !!group.lock, run: () => wrangle.setTool('Reroute') },
    { id: 'wrTextures', group: 'Wrangler', icon: 'Grid2x2', tip: 'Texture setup|Ctrl T', disabled: !!group.lock, run: () => wrangle.textures() },
    { id: 'wrTextureFiles', group: 'Wrangler', icon: 'Images', tip: 'Import PBR textures…|Ctrl Shift T', disabled: !!group.lock, run: () => wrangle.textureFiles() },
    { id: 'wrDuplicate', group: 'Wrangler', icon: 'CopyPlus', tip: 'Duplicate with inputs|Alt D', disabled: !selected.length, run: () => wrangle.duplicate() },
    { id: 'wrSwap', group: 'Wrangler', icon: 'ArrowLeftRight', tip: 'Swap links|Alt S', disabled: selected.length !== 2, run: () => wrangle.swapLinks() },
    { id: 'wrArrange', group: 'Wrangler', icon: 'Workflow', tip: 'Arrange by flow|Shift L', disabled: !selected.length, run: () => wrangle.layout() },
    { id: 'wrAlign', group: 'Wrangler', icon: 'AlignHorizontalJustifyCenter', tip: 'Align nodes|Shift =', disabled: !selected.length, run: () => wrangle.layout('Align') },
    { id: 'wrOutput', group: 'Wrangler', icon: 'ArrowUpRight', tip: 'Connect to output|O', disabled: !selected.length, run: () => wrangle.output() },
    { id: 'wrReconnect', group: 'Wrangler', icon: 'Unplug', tip: 'Delete & reconnect|Ctrl Backspace', disabled: !selected.length, run: () => wrangle.reconnect() },
    { id: 'studio', group: 'Panels', icon: 'SwatchBook', tip: 'Material Studio', show: lens === 'Material', run: () => openStudio() },
    { id: 'membersToggle', group: 'Panels', icon: 'BookOpenText', tip: 'Members panel', pressed: panel, run: () => setPanel(!panel) },
    { id: 'inspectorToggle', group: 'Panels', icon: 'SlidersHorizontal', tip: 'Inspector panel', pressed: properties, run: () => setProperties(!properties) },
  ];
  function customizeRail() {
    modal(
      'Customize node rail',
      <RailCustomizer
        catalog={railCatalog}
        on={railToolsOn}
        gaps={railGaps}
        defaults={[...RAIL_TOOL_IDS]}
        defaultGaps={[...RAIL_DEFAULT_GAPS]}
        apply={applyRail}
        applyGaps={applyRailGaps}
      />,
      { icon: 'Settings2', ok: 'Done', nocancel: true, width: 620, minWidth: 470 }
    );
  }
  const railById = new Map(railCatalog.map((t) => [t.id, t]));
  const railEls = [];
  let seenTool = false;
  let prevGroup = '';
  for (const id of railToolsOn) {
    const t = railById.get(id);
    if (!t || t.show === false) continue;
    const grp = t.group ?? 'Tools';
    if (seenTool && (railGaps.includes(t.id) || grp !== prevGroup))
      railEls.push(<i key={'gap-' + t.id} />);
    seenTool = true;
    prevGroup = grp;
    railEls.push(
      <button
        key={t.id}
        type="button"
        className={cx('btn', t.pressed && 'active')}
        {...tip(t.tip)}
        disabled={t.disabled}
        aria-pressed={t.pressed}
        onClick={(e) => t.run(e.currentTarget)}
      >
        <Icon name={t.icon} size={17} />
      </button>
    );
  }
  railEls.push(<i key="gap-gear" />);
  railEls.push(
    <button key="customize" type="button" className={cx('btn', s.railGear)} {...tip('Customize rail tools')} onClick={customizeRail}>
      <Icon name="Settings2" size={17} />
    </button>
  );
  const railTools = <>{railEls}</>;
  const openSnapMenu = (el: HTMLElement) =>
    pop(
      el,
      <SnapMenu
        algos={snapSelRef.current.algos}
        grid={Number(settings().nodeGridSize ?? 20) || 20}
        toggle={(id) => applySnapSel(toggleSnapAlgo(snapSelRef.current, id))}
        setGrid={(n) => setSetting({ nodeGridSize: n })}
      />,
      252
    );
  /** Master switch: turning snapping on restores the remembered
   * algorithm selection when none is currently chosen, so an off/on
   * cycle never loses the user's algorithms. */
  const toggleSnapping = () => {
    const next = !snapOn;
    if (next) {
      const restored = snapAlgosForMasterOn(snapSelRef.current);
      const cur = snapSelRef.current.algos;
      if (restored.length !== cur.length || restored.some((x, i) => x !== cur[i]))
        applySnapSel({ ...snapSelRef.current, algos: restored });
    }
    setSetting({ snapping: next });
  };
  const tools = (
    <NetworkToolbar
      lens={lens}
      setLens={setLens}
      tool={tool}
      cancel={() => setTool('Navigate')}
      snap={{
        on: !!snapOn,
        onToggle: toggleSnapping,
        openMenu: openSnapMenu,
      }}
    />
  );
  function packageCreative() {
    const inferred: CreativeKind = g.nodes.some((n) => n.kind === 'audioOut')
      ? 'sound'
      : g.nodes.some((n) => n.kind === 'geometryOut')
        ? 'vector'
        : 'photo';
    const defaultId = root.pluginDependency?.id ?? `creative_${uid()}`;
    modal(
      'Package creative plugin',
      <>
        {help(
          'Exports this graph as a validated .a0x. Only the supported sound, image and geometry node subset can be packaged. External references are rebound to a graph member when applied.'
        )}
        {field('Plugin name', 'name', root.name, 'text', { required: true, maxLength: 80, focus: true })}
        {field('Plugin ID', 'id', defaultId, 'text', { required: true, maxLength: 64 })}
        {field('Author', 'author', '', 'text', { maxLength: 80 })}
        {field('Version', 'version', root.pluginDependency?.version ?? '0.1.0', 'text', {
          required: true,
          maxLength: 40,
        })}
        {field('Category', 'kind', inferred, [
          ['sound', 'Sound'],
          ['photo', 'Photo'],
          ['vector', 'Vector'],
        ])}
        {field('Description', 'description', '', 'textarea', { maxLength: 400 })}
        {field('Destination', 'destination', 'export', [
          ['export', 'Export .a0x file'],
          ['install', 'Install locally in Marketplace'],
        ])}
      </>,
      {
        icon: 'Blocks',
        ok: 'Create package',
        keepPlaying: true,
        submit: (v) => {
          try {
            const graph: NodeGraph = {
              version: 1,
              nodes: g.nodes.map((n) => {
                if (n.component || n.clipFx || n.slots || n.samples || n.pins || n.pipe)
                  throw Error('This graph contains unsupported node data.');
                return {
                  id: n.id,
                  kind: n.kind,
                  x: n.x,
                  y: n.y,
                  values: {
                    ...n.values,
                    ...(n.kind === 'ref' || n.kind === 'layerPath' ? { layer: '' } : {}),
                  },
                  ...(n.label ? { label: n.label } : {}),
                  ...(n.muted ? { muted: true } : {}),
                  ...(n.collapsed ? { collapsed: true } : {}),
                };
              }),
              links: g.links.map((w) => ({ ...w })),
            };
            const plugin = validateCreative({
              alpha0Creative: 1,
              id: v.id,
              name: v.name,
              author: v.author,
              version: v.version,
              description: v.description,
              kind: v.kind,
              graph,
            });
            if (v.destination === 'install') {
              confirmDialog(
                'Install creative plugin',
                `Install ${plugin.name} ${plugin.version} locally? This validated graph uses built-in nodes only and runs no external code.`,
                'Install',
                () =>
                  void installCreative(plugin)
                    .then(() => say('Creative plugin installed. Find it under Presets → Installed plugins.'))
                    .catch((error: unknown) =>
                      say(error instanceof Error ? error.message : 'Could not install plugin', 'CircleAlert')
                    )
              );
              return false;
            } else {
              exportFile(
                new Blob([JSON.stringify(plugin, null, 2)], { type: 'application/json' }),
                safeName(plugin.name) + '.a0x'
              );
            }
          } catch (e) {
            say(e instanceof Error ? e.message : 'Unsupported graph', 'CircleAlert');
            return false;
          }
        },
      }
    );
  }
  function more(el: HTMLElement) {
    actionMenu(
      el,
      [
        { name: 'Node graph guide', icon: 'CircleHelp', run: nodeGuide },
        command('Node preferences…', 'Settings', () => run('node-preferences')),
        branch('Network tools…', 'Waypoints', () => networkMenu(el)),
        command('Custom node library…', 'BookOpenText', custom.library),
        branch('Node Wrangler…', 'WandSparkles', () => wrangle.menu(el), 'Shift W'),
        !!scope && command('Back to graph', 'ArrowLeft', () => dir.back(), 'Esc'),
        { name: 'New Node Graph Layer', icon: 'Workflow', run: () => run('new-layer', 'nodes') },
        !scope && {
          name: 'Rename graph…',
          icon: 'Pencil',
          run: () => {
            run('pick-layer', id);
            run('rename');
          },
        },
        !scope &&
          isSmall() && {
            name: 'Graph presets',
            branch: true,
            icon: 'Sparkles',
            unavailable: group.lock,
            run: () => presetMenu(el, onRecipe, installedPlugins, onCreative),
          },
        innerWidth <= 365 && {
          name: root.nodeGraph.disabled ? 'Enable graph' : 'Bypass graph',
          icon: 'Power',
          run: () => run('node-bypass', root.id),
        },
        { name: 'Fit all nodes', icon: 'Scan', shortcut: 'F', run: () => fitAll() },
        !scope && { name: 'Profile graph…', icon: 'Gauge', run: () => profileGraph() },
        !scope && {
          name: 'Restore baked channels…',
          icon: 'RotateCcw',
          unavailable: !bakedChannels(sc, group).length,
          run: () => restoreBakes(id),
        },
        'Graph files',
        !scope && { name: 'Package creative plugin…', icon: 'Blocks', run: packageCreative },
        !scope && {
          name: 'Import node graph…',
          icon: 'FileInput',
          unavailable: group.lock,
          run: () => file.current?.click(),
        },
        scope
          ? command('Export custom node', 'FileOutput', () => exportType(scope))
          : { name: 'Export node graph', icon: 'FileOutput', run: () => saveNodes(group) },
        !scope && {
          name: 'Clear nodes…',
          icon: 'Trash2',
          unavailable: group.lock || !nodes.length,
          run: () =>
            confirmDialog(
              'Clear graph',
              'Remove all nodes and connections? Your timeline layers will stay in this group.',
              'Clear nodes',
              () => replace(blankGraph())
            ),
        },
      ],
      235
    );
  }
  function context(e: MouseEvent, n: GraphNode) {
    e.preventDefault();
    e.stopPropagation();
    const items = selection.includes(n.id) ? selected : [n];
    single(items.map((item) => item.id));
    const at = { x: e.clientX, y: e.clientY };
    if (slots && isBoundary(n)) {
      const side = boundarySide(n);
      actionMenu(at, [
        nodeName(n),
        command('Edit slots', 'SlidersHorizontal', () => slots.inspect(side)),
        command('Group properties', 'Component', groupProperties),
        command('Focus this node', 'Focus', () => focusNode(n)),
        command('Preview socket', 'Eye', () => wrangle.preview(n)),
      ]);
      return;
    }
    actionMenu(
      at,
      [
        nodeName(n),
        ...custom.actions(n),
        command('Preview socket', 'Eye', () => wrangle.preview(n)),
        branch('Node Wrangler…', 'WandSparkles', () => wranglerFor(items).menu(at), 'Shift W'),
        command('Group in frame…', 'Group', () => board.group(items), 'Ctrl J', group.lock),
        command('Create custom node', 'Component', () => custom.create(items), 'Ctrl G', group.lock),
        command('Annotate…', 'StickyNote', () => board.note(undefined, undefined, n), '', group.lock),
        branch('Assign mode…', 'Waypoints', () => assign(at, items), '', group.lock),
        {
          name: 'Node Properties',
          icon: 'SlidersHorizontal',
          shortcut: 'N',
          run: () => {
            single([n.id]);
            toggleProperties(true);
          },
        },
        { name: n.muted ? 'Enable' : 'Mute', icon: 'Power', run: () => muteNodes(items) },
        {
          name: 'Rename…',
          icon: 'Pencil',
          run: () =>
            inputDialog('Rename node', 'Label', n.label || specFor(n).title, (v) =>
              edit((next) => {
                const t = next.nodes.find((t) => t.id === n.id);
                if (t) t.label = v.trim().slice(0, 60);
              }, false)
            ),
        },
        {
          name: 'Duplicate',
          icon: 'CopyPlus',
          shortcut: 'Ctrl D',
          run: () => paste(cloneSubgraph(items, g, 0)),
        },
        { name: 'Copy', icon: 'Copy', shortcut: 'Ctrl C', run: () => copyNodes(items) },
        {
          name: 'Select similar nodes',
          icon: 'Shapes',
          run: () => select(similarNodes(g, n)),
        },
        {
          name: 'Select linked upstream',
          icon: 'Link2',
          run: () => select(linkedNodes(g, items.map((t) => t.id), 'up')),
        },
        {
          name: 'Select linked downstream',
          icon: 'Link2',
          run: () => select(linkedNodes(g, items.map((t) => t.id), 'down')),
        },
        {
          name: 'Disconnect',
          icon: 'Unplug',
          run: () =>
            edit((graph) => {
              graph.links = graph.links.filter(
                (l) => !items.some((node) => node.id === l.from || node.id === l.to)
              );
            }),
        },
        !scope &&
          ['set', 'setPath', 'set3D', 'writeBone'].includes(n.kind) && {
            name: 'Bake to keyframes…',
            icon: 'DiamondPlus',
            run: () => showBake(id, n.id),
          },
        { name: 'Delete', icon: 'Trash2', shortcut: 'Del', run: () => remove(items.map((n) => n.id)) },
      ],
      244
    );
  }
  function startResize(e: PointerEvent, n: GraphNode) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const startW = cardWidth(n),
      startX = e.clientX;
    const widthAt = (clientX: number) =>
      clamp(Math.round(startW + (clientX - startX) / view.zoom), 150, 560);
    gesture(
      e.nativeEvent,
      (_dx, _dy, ev) => setWHint({ id: n.id, w: widthAt(ev.clientX) }),
      (did, ev) => {
        setWHint(undefined);
        if (!did || ev.type === 'pointercancel') return;
        const w = widthAt(ev.clientX);
        edit((next) => {
          const t = next.nodes.find((q) => q.id === n.id);
          if (t) t.w = w === WIDTH ? undefined : w;
        });
      },
      'ew-resize',
      3,
      () => setWHint(undefined)
    );
  }
  function startMove(e: PointerEvent, n: GraphNode, frame?: string[]) {
    if (
      e.button !== 0 ||
      (e.target instanceof Element && e.target.closest('button:not([data-relay-grip])')) ||
      group.lock
    )
      return;
    e.stopPropagation();
    e.preventDefault();
    canvas.current?.focus({ preventScroll: true });
    const ids = frame
      ? e.shiftKey
        ? [...new Set([...selection, ...frame])]
        : frame
      : selection.includes(n.id)
        ? selection
        : e.shiftKey
          ? [...selection, n.id]
          : [n.id];
    single(ids);
    const home = ids
      .map((id) => byId.get(id))
      .filter((b): b is GraphNode => !!b)
      .map((b) => ({ x: b.x, y: b.y, w: cardWidth(b), h: cardHeight(b, pages) }));
    const box = home.length
      ? {
          x: Math.min(...home.map((b) => b.x)),
          y: Math.min(...home.map((b) => b.y)),
          w: Math.max(...home.map((b) => b.x + b.w)) - Math.min(...home.map((b) => b.x)),
          h: Math.max(...home.map((b) => b.y + b.h)) - Math.min(...home.map((b) => b.y)),
        }
      : { x: 0, y: 0, w: 0, h: 0 };
    const cfg = settings();
    const master = !!cfg.snapping;
    const algos = new Set(snapSelRef.current.algos);
    const gridSize = Number(cfg.nodeGridSize ?? 20) || 20;
    const candX: number[] = [],
      candY: number[] = [];
    const rowOffsetsY: number[] = [];
    if (!frame && master) {
      const others = nodes.filter((b) => !ids.includes(b.id));
      if (algos.has('edges'))
        for (const b of others) {
          const w = cardWidth(b),
            h = cardHeight(b, pages);
          candX.push(b.x, b.x + w / 2, b.x + w);
          candY.push(b.y, b.y + h / 2, b.y + h);
        }
      if (algos.has('frames')) {
        for (const { rect } of frames.groups) {
          candX.push(rect.x, rect.x + rect.width / 2, rect.x + rect.width);
          candY.push(rect.y, rect.y + rect.height / 2, rect.y + rect.height);
        }
        for (const z of nodes)
          if (zoneLeftKind(z.kind)) {
            const r = zoneRect(g, z);
            candX.push(r.x, r.x + r.w / 2, r.x + r.w);
            candY.push(r.y, r.y + r.h / 2, r.y + r.h);
          }
      }
      if (algos.has('origin')) {
        candX.push(0);
        candY.push(0);
      }
      if (algos.has('spacing')) {
        // Midpoints between neighbouring cards (sorted neighbours):
        // snapping a centre line there equalizes the gaps.
        const byX = [...others].sort((a, b) => a.x - b.x);
        for (let i = 1; i < byX.length; i++)
          candX.push((byX[i - 1]!.x + cardWidth(byX[i - 1]!) + byX[i]!.x) / 2);
        const byY = [...others].sort((a, b) => a.y - b.y);
        for (let i = 1; i < byY.length; i++)
          candY.push((byY[i - 1]!.y + cardHeight(byY[i - 1]!, pages) + byY[i]!.y) / 2);
      }
      if (algos.has('rows')) {
        // Candidate lines: every other card's socket-row centres.
        // Moving lines: the selection's own row offsets from the box top.
        const rowY = (b: GraphNode, port: string, side: 'in' | 'out') =>
          portAt(b, { id: b.id, port, side }, pages).y;
        for (const b of others) {
          const sp = specFor(b);
          for (const p of sp.inputs) candY.push(rowY(b, p.id, 'in'));
          for (const p of sp.outputs) candY.push(rowY(b, p.id, 'out'));
        }
        const seen = new Set<number>();
        for (const b of nodes) {
          if (!ids.includes(b.id)) continue;
          const sp = specFor(b);
          for (const p of sp.inputs) seen.add(Math.round((rowY(b, p.id, 'in') - box.y) * 2) / 2);
          for (const p of sp.outputs) seen.add(Math.round((rowY(b, p.id, 'out') - box.y) * 2) / 2);
        }
        rowOffsetsY.push(...[...seen].slice(0, 64));
      }
    }
    const snapMove = (dx: number, dy: number, ev: { ctrlKey?: boolean }) =>
      snapMoveDelta(box, candX, candY, { x: Math.round(dx / view.zoom), y: Math.round(dy / view.zoom) }, {
        grid: master && (algos.has('grid') || ev.ctrlKey) ? gridSize : 0,
        align:
          master &&
          (algos.has('edges') || algos.has('frames') || algos.has('rows') || algos.has('spacing') || algos.has('origin')),
        boxLines: algos.has('edges') || algos.has('spacing') || algos.has('frames') || algos.has('origin'),
        offsetsY: rowOffsetsY.length ? rowOffsetsY : undefined,
        thresh: Math.min(10, Math.max(3, 6 / view.zoom)),
      });
    const start = { x: e.clientX, y: e.clientY };
    const altDetach = e.altKey && !frame;
    gesture(
      e.nativeEvent,
      (dx, dy, ev) => {
        setFocused(undefined);
        const { delta, guides } = snapMove(dx, dy, ev);
        setMove({ ids, delta });
        setSnapGuides(guides.x.length || guides.y.length ? guides : undefined);
        if (altDetach) return;
        const livePos = (id: string) => {
          const b = byId.get(id);
          return b ? { x: b.x + delta.x, y: b.y + delta.y } : undefined;
        };
        let hitWire: Wire | undefined;
        if (!frame)
          for (const id of ids) {
            const node = byId.get(id),
              pos = livePos(id);
            if (!node || !pos) continue;
            const hit = spliceForNode({
              links: g.links,
              movedIds: new Set(ids),
              node,
              point: point(ev.clientX, ev.clientY),
              nodeOf: (q) => byId.get(q),
              pages,
            });
            if (hit) {
              hitWire = hit.wire;
              break;
            }
          }
        let hitFrame: string | undefined;
        for (const id of ids) {
          const pos = livePos(id);
          if (!pos) continue;
          hitFrame = frameAt(frames.groups, pos.x + WIDTH / 2, pos.y + 30, [id]);
          if (hitFrame) break;
        }
        setDrop((prev) => {
          const wire = hitWire ? `${hitWire.from}:${hitWire.output}>${hitWire.to}:${hitWire.input}` : undefined;
          return prev?.wire === wire && prev?.frame === hitFrame ? prev : { wire, frame: hitFrame };
        });
      },
      (did, ev) => {
        setMove(undefined);
        setDrop(undefined);
        setSnapGuides(undefined);
        if (did && ev.type !== 'pointercancel') {
          const { delta } = snapMove(ev.clientX - start.x, ev.clientY - start.y, ev);
          edit((next) => {
            const moved = new Map<string, { x: number; y: number }>();
            for (const item of next.nodes)
              if (ids.includes(item.id)) {
                // A displayed card may be below its saved coordinate to leave
                // room for a paint tab. Drag from the position the user sees.
                const from = byId.get(item.id) ?? item;
                shiftNotes(next, item.id, delta.x, delta.y);
                item.x = from.x + delta.x;
                item.y = from.y + delta.y;
                moved.set(item.id, { x: item.x, y: item.y });
              }
            const nodeOf = (id: string) => next.nodes.find((q) => q.id === id);
            const portType = (id: string, port: string, side: 'in' | 'out') => {
              const target = nodeOf(id);
              if (!target) return undefined;
              const list = side === 'in' ? specFor(target).inputs : specFor(target).outputs;
              return list.find((p) => p.id === port)?.type;
            };
            const mainTypeOf = (id: string) => {
              const target = nodeOf(id);
              if (!target) return undefined;
              const types = [...specFor(target).inputs, ...specFor(target).outputs].map((p) => p.type);
              return types.sort((a, b) => mainRank(a) - mainRank(b))[0];
            };
            if (altDetach) {
              // Alt+drag: detach the node(s). The main-type wire is repaired
              // straight through to the next node when types line up.
              for (const id of moved.keys()) {
                const main = mainTypeOf(id);
                const incident = next.links.filter((w) => w.from === id || w.to === id);
                next.links = next.links.filter((w) => w.from !== id && w.to !== id);
                if (!main) continue;
                for (const wi of incident.filter((w) => w.to === id && portType(id, w.input, 'in') === main))
                  for (const wo of incident.filter((w) => w.from === id && portType(id, w.output, 'out') === main)) {
                    if (wi.from === wo.to || wi.from === id || wo.to === id) continue;
                    const a = portType(wi.from, wi.output, 'out'),
                      b = portType(wo.to, wo.input, 'in');
                    if (a && b && compatible(a, b) && !next.links.some((w) => w.from === wi.from && w.output === wi.output && w.to === wo.to && w.input === wo.input))
                      next.links.push({ from: wi.from, output: wi.output, to: wo.to, input: wo.input });
                  }
              }
            } else if (!frame) {
              // Drop-on-wire: dropping a node with the cursor exactly over
              // a wire splices it in when it has a compatible input and
              // output for that wire's types. (Same targeting as the live
              // drag highlight via spliceForNode.)
              for (const [id] of moved) {
                const target = nodeOf(id);
                if (!target) continue;
                const hit = spliceForNode({
                  links: next.links,
                  movedIds: new Set(moved.keys()),
                  node: target,
                  point: point(ev.clientX, ev.clientY),
                  nodeOf,
                  pages,
                });
                if (!hit) continue;
                next.links = next.links.filter((w) => w !== hit.wire);
                next.links.push({ from: hit.wire.from, output: hit.wire.output, to: id, input: hit.input });
                next.links.push({ from: id, output: hit.output, to: hit.wire.to, input: hit.wire.input });
              }
            }
            // A node dropped onto a frame becomes part of that frame.
            if (next.frames?.length)
              for (const [id, pos] of moved) {
                const cx = pos.x + WIDTH / 2,
                  cy = pos.y + 30;
                for (const f of next.frames) {
                  if (f.folded || f.members.includes(id)) continue;
                  const kids = f.members.flatMap((m) => nodeOf(m) ?? []);
                  if (!kids.length) continue;
                  const x0 = Math.min(...kids.map((k) => k.x)) - 23,
                    y0 = Math.min(...kids.map((k) => k.y)) - 58,
                    x1 = Math.max(...kids.map((k) => k.x + WIDTH)) + 23,
                    y1 = Math.max(...kids.map((k) => k.y + cardHeight(k, pages))) + 23;
                  if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) {
                    release(next, [id]);
                    next.frames.find((q) => q.id === f.id)?.members.push(id);
                    break;
                  }
                }
              }
            // Moves can strand zone-boundary wires (a node dragged out
            // of its zone leaves result wires expansion would drop);
            // prune them so nothing hangs. Chain-connected nodes keep
            // their membership and wires wherever they land.
            pruneZoneWires(next);
          }, false);
        } else if (!frame && e.shiftKey && selection.includes(n.id))
          single(selection.filter((i) => i !== n.id));
      }
    );
  }
  function finish(a: Socket, b: Socket) {
    setDrag(undefined);
    if (group.lock) return;
    if (a.side === b.side) {
      say('Connect an output to an input', 'Info');
      return;
    }
    const [from, to] = a.side === 'out' ? [a, b] : [b, a];
    if (!from.port || !to.port) {
      // Dropping on a dynamic node's open dotted socket grows a real
      // socket that adopts the wire's type and shape, wired in the same
      // gesture; a fresh open socket appears below it. Bundle Output is
      // excluded (its outputs are generated) and boundary slots keep
      // their own path below.
      const phantom = !from.port && to.port ? from : !to.port && from.port ? to : undefined;
      const pKind = phantom && byId.get(phantom.id)?.kind;
      const pMeta = pKind && dynamicInputs[pKind];
      if (
        phantom &&
        pKind &&
        pMeta &&
        pKind !== 'bundleOut' &&
        !!pMeta.outputs === (phantom.side === 'out')
      ) {
        const real = phantom === from ? to : from;
        const src = byId.get(real.id);
        const port = src && findPort(src, real);
        if (src && port) {
          let issue: string | undefined;
          edit((next) => {
            const grown = growDynamicSocket(
              next,
              phantom.id,
              phantom.side,
              port.type,
              socketShapeOf(port),
              port.title
            );
            if (!grown) return;
            const link =
              phantom.side === 'out'
                ? { from: phantom.id, output: grown, to: real.id, input: real.port! }
                : { from: real.id, output: real.port!, to: phantom.id, input: grown };
            issue = connect(next, link);
            if (issue) {
              // The wire was refused — roll the growth back.
              const t = next.nodes.find((x) => x.id === phantom.id)!;
              t.dyn = (t.dyn ?? 1) - 1;
              if (!t.dyn) delete t.dyn;
              if (t.dynTypes?.length) t.dynTypes.length -= 1;
              if (t.dynTypes && !t.dynTypes.length) delete t.dynTypes;
              if (t.dynShapes?.length) t.dynShapes.length -= 1;
              if (t.dynShapes && !t.dynShapes.length) delete t.dynShapes;
            }
          });
          if (issue) say(issue, 'CircleAlert');
          else single([phantom.id]);
          return;
        }
      }
      if (!slots || (!from.port && !to.port))
        return say('Choose an existing socket for one end of the wire', 'Info');
      if (!from.port && byId.get(from.id)?.kind === 'groupInput')
        return slots.expose('inputs', to.id, to.port);
      if (!to.port && byId.get(to.id)?.kind === 'groupOutput')
        return slots.expose('outputs', from.id, from.port);
      return;
    }
    const link = { from: from.id, output: from.port, to: to.id, input: to.port };
    const error = connectionIssue(g, link);
    if (error) {
      say(error, 'CircleAlert');
      return;
    }
    if (g.links.some((l) => sameWire(l, link))) return;
    const fromPort = findPort(byId.get(from.id)!, from);
    const toPort = findPort(byId.get(to.id)!, to);
    edit((next) => {
      connect(next, link);
      // Dynamic extras take the connected socket's name (once).
      adoptExtraTitle(next, to.id, 'in', to.port!, fromPort.title);
      adoptExtraTitle(next, from.id, 'out', from.port!, toPort.title);
    });
    if (byId.get(to.id)?.kind === 'pbrSurface') {
      const page = finishPages.find((q) => q.keys.includes(to.port));
      if (page) setPages((prev) => new Map(prev).set(to.id, page.name));
    }
    single([to.id]);
  }
  // Dragging an enclosed node's input onto its Closure Input card (or its
  // output onto Closure Output) creates the next parameter/result socket
  // there and wires it straight away — closure halves start socket-less.
  function boundarySocket(target: EventTarget | null, socket: Socket) {
    const card = (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-node]');
    const t = card && byId.get(card.dataset.node!);
    const srcNode = byId.get(socket.id);
    if (!t || !srcNode || !socket.port) return false;
    const count = Math.max(0, Math.floor(t.dyn ?? 0) || 0);
    if (count >= 32) return false;
    if (t.kind === 'closureIn' && socket.side === 'in') {
      if (zoneOfNode(g, srcNode)?.id !== t.id) return false;
      if (g.links.some((l) => l.to === socket.id && l.input === socket.port)) return false;
      const srcPort = findPort(srcNode, socket);
      edit((next) => {
        const grown = growDynamicSocket(next, t.id, 'out', srcPort.type, socketShapeOf(srcPort), srcPort.title);
        if (grown)
          connect(next, { from: t.id, output: grown, to: socket.id, input: socket.port! });
      });
      single([t.id]);
      return true;
    }
    if (t.kind === 'closureOut' && socket.side === 'out') {
      if (zoneOfNode(g, srcNode)?.id !== t.id) return false;
      if (g.links.some((l) => l.from === socket.id && l.output === socket.port)) return false;
      const srcPort = findPort(srcNode, socket);
      edit((next) => {
        const grown = growDynamicSocket(next, t.id, 'in', srcPort.type, socketShapeOf(srcPort), srcPort.title);
        if (grown)
          connect(next, { from: socket.id, output: socket.port!, to: t.id, input: grown });
      });
      single([t.id]);
      return true;
    }
    return false;
  }
  function socketDown(e: PointerEvent, socket: Socket) {
    if (e.button !== 0 || group.lock) return;
    e.stopPropagation();
    e.preventDefault();
    closePop();
    canvas.current?.focus({ preventScroll: true });
    if (drag) {
      if (
        drag.socket.id === socket.id &&
        drag.socket.port === socket.port &&
        drag.socket.side === socket.side
      )
        setDrag(undefined);
      else finish(drag.socket, socket);
      return;
    }
    const src = byId.get(socket.id)!;
    const type = socket.port ? findPort(src, socket)?.type : undefined;
    const occupied =
      socket.side === 'in' && g.links.some((l) => l.to === socket.id && l.input === socket.port);
    if (e.altKey) {
      disconnect(socket);
      return;
    }
    pick(undefined);
    const origin = point(e.clientX, e.clientY);
    gesture(
      e.nativeEvent,
      (_, __, ev) => setDrag({ socket, type, end: point(ev.clientX, ev.clientY) }),
      (did, ev) => {
        if (ev.type === 'pointercancel') {
          setDrag(undefined);
          return;
        }
        if (!did) {
          if (occupied) disconnect(socket);
          else setDrag({ socket, type, end: origin });
          return;
        }
        setDrag(undefined);
        const target = document.elementFromPoint(ev.clientX, ev.clientY);
        const relayEl = target?.closest<HTMLElement>('[data-relay-dot]');
        const el =
          target?.closest<HTMLElement>('[data-socket]') ??
          target?.closest('[data-slot-drop]')?.querySelector<HTMLElement>('[data-slot-new]') ??
          target?.closest('[data-dyn-drop]')?.querySelector<HTMLElement>('[data-dyn-new]');
        if (relayEl)
          // A reroute dot accepts a wire from either side: the end that
          // fits the dragged socket becomes the connection.
          finish(socket, {
            id: relayEl.dataset.relayDot!,
            port: socket.side === 'out' ? 'in' : 'out',
            side: socket.side === 'out' ? 'in' : 'out',
          });
        else if (el)
          finish(socket, {
            id: el.dataset.id!,
            port: el.dataset.port!,
            side: el.dataset.socket === 'in' ? 'in' : 'out',
          });
        else if (socket.port && boundarySocket(target, socket)) {
          // Dropping a member wire on a Closure half creates its socket.
        } else if (occupied) disconnect(socket);
        else if (socket.port && canvas.current?.contains(target))
          addMenu({ x: ev.clientX, y: ev.clientY }, point(ev.clientX, ev.clientY), socket);
      },
      'crosshair',
      2,
      () => setDrag(undefined),
      true
    );
  }
  function pan(e: PointerEvent, finish: (moved: boolean) => void, cancel: () => void) {
    const automatic = autoFit.current;
    gesture(
      e.nativeEvent,
      (dx, dy) => {
        autoFit.current = false;
        setFocused(undefined);
        setView({ ...view, x: view.x + dx, y: view.y + dy });
      },
      finish,
      'grabbing',
      3,
      () => {
        autoFit.current = automatic;
        setFocused(focused);
        setView(view);
        cancel();
      },
      true
    );
  }
  // Keyboard sequences must see the latest selection even between paints.
  useLayoutEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        embedded &&
        (!canvas.current?.closest('[data-front=true]') ||
          canvas.current.closest('[data-cinema]') ||
          document.querySelector('[data-layout-manager]') ||
          document.querySelector('[data-dock-menu][aria-expanded=true]'))
      )
        return;
      if (
        embedded &&
        e.target instanceof Element &&
        e.target.closest('[data-automation],[data-envelope-row], [data-edit-scroll]')
      )
        return;
      if (
        overlays().dialog ||
        document.querySelector('[data-drawing-inspector] dialog[open]') ||
        (dragging && e.key === 'Escape') ||
        overlays().menu ||
        (e.target instanceof Element && e.target.closest('[data-material-studio],[data-viewport-divider]')) ||
        inField(e.target) ||
        e.defaultPrevented ||
        !canvas.current?.clientWidth
      )
        return;
      const k = e.key.toLowerCase(),
        mod = e.ctrlKey || e.metaKey;
      // A live drawing gesture owns the overlapping shortcuts. The graph
      // keeps its own bindings when the pointer is working inside it.
      if (
        isInk(editor().ui.tool) &&
        !document.querySelector('#node-editor:hover') &&
        !mod &&
        ['n', 'm', '-', '+', '~', 'escape', 'backspace', 'delete'].includes(k)
      )
        return;
      let action: (() => void) | undefined;
      if (picking && ['escape', 'delete', 'backspace'].includes(k)) return;
      const canvasBox = canvas.current!.getBoundingClientRect();
      const useTools = !isInk(editor().ui.tool) || !!document.querySelector('#node-editor:hover');
      const shortcut =
        useTools &&
        wrangle.shortcut(e, { x: canvasBox.left + canvasBox.width * 0.5 - 125, y: canvasBox.top + 16 });
      if (k === 'escape' && pending) action = () => setPending(null);
      else if (k === 'escape' && tool !== 'Navigate') action = () => setTool('Navigate');
      else if (k === 'escape' && watch) action = () => setWatch(undefined);
      else if (k === 'escape' && drag) action = () => setDrag(undefined);
      else if (k === 'escape' && properties && innerWidth < 1000) action = () => toggleProperties(false);
      else if (k === 'escape' && scope) action = () => dir.back();
      else if (k === 'enter' && selected.length === 1 && selected[0].component && e.target === canvas.current)
        action = () => dir.enter(selected[0]);
      else if (useTools && mod && k === 'g') action = () => custom.create();
      else if (!mod && e.altKey && k === 'j' && selected.length) action = () => board.releaseSelected();
      else if (useTools && mod && k === 'j') action = e.altKey ? () => board.ungroup() : () => board.group();
      else if (!mod && e.shiftKey && k === 'm') action = () => board.marker();
      else if (!mod && e.shiftKey && k === 'n') action = () => board.note();
      else if (useTools && !mod && !e.shiftKey && !e.altKey && k === 'd')
        action = () => setTool(tool === 'Draw' ? 'Navigate' : 'Draw');
      else if (!mod && e.shiftKey && k === 'f' && selected.length) action = () => focus(selected);
      else if (shortcut) action = shortcut;
      else if (k === 'n' && !mod && !e.altKey && !e.shiftKey) action = () => toggleProperties();
      else if (k === 'escape' && (selection.length || wire)) action = () => single();
      else if (k === 'a' && e.shiftKey && !mod)
        action = () => {
          const r = canvas.current!.getBoundingClientRect();
          addMenu({ x: Math.max(8, r.left + r.width / 2 - 190), y: Math.max(8, r.top - 32) });
        };
      else if (k === 'delete' || k === 'backspace')
        action = () => {
          if (wire) disconnect(address(wire, 'in'));
          else remove(selection);
        };
      else if (k === 'a' && mod) action = () => single(nodes.filter((n) => !isBoundary(n)).map((n) => n.id));
      else if (k === 'd' && (mod || e.shiftKey)) action = () => paste(cloneSubgraph(selected, g, 0));
      else if (k === 'c' && mod) action = () => copyNodes(selected);
      else if (k === 'x' && mod)
        action = () => {
          copyNodes(selected);
          remove(selection);
        };
      else if (k === 'v' && mod) action = () => paste(editor().nodeClipboard);
      else if (!mod && k === 'm' && selected.length) action = () => muteNodes(selected);
      else if (!mod && (k === 'f' || (k === 'z' && e.shiftKey))) action = () => fitAll();
      else if (!mod && (k === '=' || k === '+' || k === '-')) action = () => zoom(k === '-' ? -1 : 1);
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) action();
    }
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });
  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    setDropping(false);
    const at = point(e.clientX, e.clientY),
      layerId = e.dataTransfer.getData('kinetic/member'),
      asset = e.dataTransfer.getData('kinetic/asset');
    const position = { x: at.x - WIDTH / 2, y: at.y - 68 };
    if (group.lock) return say('Unlock this graph first', 'Lock');
    if (e.dataTransfer.files.length === 1 && /\.knodes\.json$/i.test(e.dataTransfer.files[0].name))
      void custom.drop(e.dataTransfer.files[0]);
    else if (e.dataTransfer.files.length === 1 && /\.nodes\.json$/i.test(e.dataTransfer.files[0].name))
      void load(e.dataTransfer.files[0]);
    else if (layerId && list.some((l) => l.id === layerId)) add('ref', at, layerId);
    else if (asset) useAsset(id, asset, undefined, position);
    else if (e.dataTransfer.getData('kinetic/external-asset')) {
      const found = findExternalAsset(e.dataTransfer.getData('kinetic/external-asset'));
      if (found)
        void externalFile(found)
          .then((file) => importNodeMedia(id, [file], undefined, position))
          .catch((error: unknown) =>
            say(
              error instanceof Error && error.message ? error.message : 'Could not insert that file',
              'Info'
            )
          );
    } else if (e.dataTransfer.files.length)
      void importNodeMedia(id, Array.from(e.dataTransfer.files), undefined, position);
  }
  const draftStart = drag && byId.get(drag.socket.id);
  const origin = draftStart && drag && portAt(draftStart, drag.socket, pages);
  const gridSpacing = 21 * view.zoom * (view.zoom < 0.3 ? 4 : view.zoom < 0.6 ? 2 : 1);
  const hint =
    gestures.hint ??
    (drag
      ? 'Choose a socket · Esc cancels'
      : wire
        ? 'Delete to disconnect'
        : selection.length > 1
          ? `${selection.length} selected`
          : undefined);
  const inspectorUI =
    properties || bar.embed?.inspector ? (
      <NodeProperties
        prefix={dir.prefix}
        group={group}
        members={list}
        graph={result}
        selected={selected}
        tools={slots}
        custom={
          selected.length === 1 && selected[0].component ? (
            <CustomControls n={selected[0]} dir={dir} custom={custom} />
          ) : null
        }
        multi={
          selected.length > 1 ? (
            <div className={s.multiple}>
              <button type="button" disabled={group.lock} onClick={() => board.group()}>
                <Icon name="Group" size={13} />
                Frame
              </button>
              <button type="button" disabled={group.lock} onClick={() => custom.create()}>
                <Icon name="Component" size={13} />
                Create custom node
              </button>
            </div>
          ) : null
        }
        picking={!!picked}
        onPins={togglePins}
        onRoute={(n, p, target) =>
          add(
            p.type === 'rig' ? 'rigOut2' : p.type === 'geometry' ? 'geometryOut' : 'imageOut',
            { x: n.x + WIDTH * 1.5 + 72, y: n.y + 100 },
            target,
            { id: n.id, port: p.id, side: 'out' },
            p.type
          )
        }
        onRender={(n) =>
          add('render3D', undefined, undefined, { id: n.id, port: 'space', side: 'out' }, 'space')
        }
        onClose={() => (bar.embed ? bar.embed.close() : setProperties(false))}
        onChoose={(n) => single([n.id])}
        onZoom={(n) => {
          if (innerWidth < 1000) setProperties(false);
          focusNode(byId.get(n.id) ?? n);
        }}
        onLink={finish}
        onDisconnect={disconnect}
        onInsert={(el, socket) => addMenu(el, undefined, socket)}
        onMember={(member, to) => {
          add('ref', undefined, member, to, 'layer');
          single([to.id]);
        }}
        onQuickValue={(n) =>
          add('value', undefined, undefined, { id: n.id, port: 'value', side: 'in' }, 'value')
        }
        onPage={cardPage}
      />
    ) : null;
  live.current = {
    edit,
    single,
    toggleProperties,
    enter: (n) => dir.enter(n),
    focusNode,
    startMove,
    startResize,
    socketDown,
    togglePins,
    disconnect,
    context,
    remove,
    onSelect: (e, n) => {
      if (e.button !== 0 || swallowed) return;
      e.stopPropagation();
      single(e.shiftKey ? [...new Set([...selection, n.id])] : [n.id]);
    },
    onPreview: (n) => {
      single([n.id]);
      toggleProperties(true);
      requestAnimationFrame(() =>
        document.querySelector('[data-drawing-inspector]')?.parentElement?.scrollTo(0, 0)
      );
    },
    onQuickValue: (n) =>
      add(
        'value',
        { x: n.x - WIDTH * 0.5 - 80, y: n.y + 115 },
        undefined,
        { id: n.id, port: 'value', side: 'in' },
        'value'
      ),
  };
  function startPanelResize(which: 'members' | 'inspector') {
    return (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const panelEl = e.currentTarget
        .closest('#node-editor')
        ?.querySelector(which === 'members' ? '[data-member-panel]' : '[data-inspector-panel]');
      const startW = panelEl?.getBoundingClientRect().width ?? (which === 'members' ? 260 : 280);
      let w = startW;
      gesture(
        e.nativeEvent,
        (dx) => {
          w = Math.round(
            Math.min(Math.max(startW + (which === 'members' ? dx : -dx), 170), Math.min(640, innerWidth * 0.62))
          );
          (which === 'members' ? setMembersW : setInspectorW)(w);
        },
        () => storeLocal(PANEL_W_KEYS[which], w)
      );
    };
  }
  const pendingH =
    pending && typeof pending.choice === 'string' ? cardHeight(createNode(pending.choice), pages) : 150;
  return (
    <>
      {bar.embed ? (
        <div className={s.inEdit} data-graph-controls="">
          <button
            type="button"
            data-switch-menu=""
            data-node-add
            {...tip('Add node|Shift A')}
            disabled={group.lock}
            onClick={(e) => addMenu(e.currentTarget)}
          >
            <Icon name="Plus" size={14} />
            Add node
          </button>
          <button
            type="button"
            {...tip('Graph members')}
            onClick={() => setPanel(!panel)}
            aria-pressed={panel}
          >
            <Icon name="Layers" size={14} />
          </button>
          <button type="button" {...tip('Node inspector|N')} onClick={() => bar.embed?.open()}>
            <Icon name="SlidersHorizontal" size={14} />
          </button>
          <Btn
            act="node-bypass"
            label={root.nodeGraph.disabled ? 'Enable graph' : 'Bypass graph'}
            icon="Power"
            size={14}
            active={!root.nodeGraph.disabled}
            value={root.id}
            disabled={group.lock}
          />
          <button
            type="button"
            data-switch-menu=""
            {...tip('Graph commands')}
            onClick={(e) => more(e.currentTarget)}
          >
            <Icon name="Ellipsis" size={16} />
          </button>
          {tools}
          <small>{hint ?? g.nodes.length + ' nodes · ' + g.links.length + ' wires'}</small>
          <button type="button" {...tip('Zoom graph out')} onClick={() => zoom(-1)}>
            <Icon name="Minus" size={13} />
          </button>
          <button type="button" {...tip('Fit effect graph|F')} onClick={() => fitAll()}>
            <Icon name="Scan" size={13} />
            {Math.round(view.zoom * 100)}%
          </button>
          <button type="button" {...tip('Zoom graph in')} onClick={() => zoom(1)}>
            <Icon name="Plus" size={13} />
          </button>
        </div>
      ) : (
        <NodeBar
          {...bar}
          tools={tools}
          inside={!!scope}
          group={root}
          panel={panel}
          onPanel={() => {
            setPanel(!panel);
            if (!panel && isSmall()) setProperties(false);
          }}
          properties={properties}
          onProperties={() => toggleProperties()}
          add={(el) => addMenu(el)}
          more={more}
          onRecipe={onRecipe}
          installedPlugins={installedPlugins}
          onPlugin={onCreative}
          onBake={() => showBake(id, selected.length === 1 ? selected[0].id : undefined)}
        />
      )}
      <Trail dir={dir} properties={groupProperties} />
      <div
        id="node-editor"
        className={s.workspace}
        data-owner={id}
        data-mode={lens}
        style={styleVars({
          '--member-w': membersW ? `${membersW}px` : undefined,
          '--inspect-w': inspectorW ? `${inspectorW}px` : undefined,
        })}
      >
        <NodeDock id="members" tools={railTools} open={panel}>
          {panel && (
            <MemberPanel
              group={root}
              sc={sc}
              list={list}
              onSelect={(l) => {
                if (!embedded) run('pick-layer', l.id);
                single(nodes.filter((n) => n.values.layer === l.id).map((n) => n.id));
              }}
              onClose={() => setPanel(false)}
              addRef={(l: Layer) => add('ref', undefined, l.id)}
            />
          )}
          {panel && (
            <div
              className={s.panelResize}
              data-panel-resize="members"
              onPointerDown={startPanelResize('members')}
            />
          )}
        </NodeDock>
        {panel && <div className={s.shade} onClick={() => setPanel(false)} />}
        {!scope &&
          root.pluginDependency &&
          (() => {
            const plugin = installedPlugins.find(
              (p) => p.id === root.pluginDependency!.id && p.version === root.pluginDependency!.version
            );
            if (!plugin || (!plugin.controls?.length && !plugin.panel)) return null;
            return (
              <aside className={s.pluginControls} aria-label="Plugin controls">
                <strong>{plugin.name}</strong>
                {plugin.panel &&
                  (() => {
                    const bound = plugin.bindings ?? [];
                    const values: Record<string, boolean> = {};
                    const disabled = new Set<string>();
                    for (const binding of bound) {
                      const node = root.nodeGraph.nodes.find((n) => n.id === binding.node);
                      const input = node && specFor(node).inputs.find((p) => p.id === binding.input);
                      if (
                        !node ||
                        !input ||
                        root.lock ||
                        root.nodeGraph.links.some((l) => l.to === binding.node && l.input === binding.input)
                      )
                        disabled.add(binding.toggle);
                      if (node && input && !(binding.toggle in values))
                        values[binding.toggle] =
                          (node.values[binding.input] ?? input.initial ?? binding.off) === binding.on;
                    }
                    const numeric = plugin.numberBindings ?? [];
                    const numbers: Record<string, number> = {};
                    for (const binding of numeric) {
                      const node = root.nodeGraph.nodes.find((n) => n.id === binding.node);
                      const input = node && specFor(node).inputs.find((p) => p.id === binding.input);
                      if (
                        !node ||
                        !input ||
                        root.lock ||
                        root.nodeGraph.links.some((l) => l.to === binding.node && l.input === binding.input)
                      )
                        disabled.add(binding.slider);
                      const value = node?.values[binding.input] ?? input?.initial;
                      if (typeof value === 'number' && !(binding.slider in numbers))
                        numbers[binding.slider] = value;
                    }
                    return (
                      <PluginPanel
                        plugin={plugin.panel!}
                        numbers={numbers}
                        onNumberFinish={() => pluginEdit.current.finish()}
                        onNumberCancel={() => pluginEdit.current.cancel()}
                        onNumber={(id, value) =>
                          pluginEdit.current.preview(() =>
                            graphEdit(root.id, (g) => {
                              for (const binding of numeric)
                                if (
                                  binding.slider === id &&
                                  !g.links.some((l) => l.to === binding.node && l.input === binding.input)
                                ) {
                                  const target = g.nodes.find((n) => n.id === binding.node);
                                  if (target) target.values[binding.input] = value;
                                }
                            })
                          )
                        }
                        closeOnAction={false}
                        controlled={values}
                        disabledToggles={disabled}
                        onToggle={(id, value) =>
                          graphEdit(root.id, (g) => {
                            for (const binding of bound)
                              if (
                                binding.toggle === id &&
                                !g.links.some((l) => l.to === binding.node && l.input === binding.input)
                              ) {
                                const target = g.nodes.find((n) => n.id === binding.node);
                                if (target) target.values[binding.input] = value ? binding.on : binding.off;
                              }
                          })
                        }
                      />
                    );
                  })()}
                {plugin.controls?.map((control) => {
                  const target = root.nodeGraph.nodes.find((n) => n.id === control.node);
                  const input = target && specFor(target).inputs.find((p) => p.id === control.input);
                  if (!target || !input) return null;
                  const connected = root.nodeGraph.links.some(
                    (l) => l.to === target.id && l.input === input.id
                  );
                  return (
                    <label key={control.node + ':' + control.input}>
                      {control.label}
                      <TextInput
                        type="number"
                        ariaLabel={`Plugin control ${control.label}`}
                        value={String(
                          typeof target.values[input.id] === 'number'
                            ? target.values[input.id]
                            : typeof input.initial === 'number'
                              ? input.initial
                              : 0
                        )}
                        disabled={connected || !!root.lock}
                        title={connected ? 'Input is connected in the graph' : ''}
                        onBlur={() => pluginEdit.current.finish()}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            pluginEdit.current.cancel();
                          } else if (e.key === 'Enter') pluginEdit.current.finish();
                        }}
                        onChange={(v) => {
                          if (!v.trim()) return;
                          const value = Number(v);
                          if (!Number.isFinite(value)) return;
                          pluginEdit.current.preview(() =>
                            graphEdit(root.id, (g) => {
                              const node = g.nodes.find((n) => n.id === control.node);
                              if (node) node.values[control.input] = value;
                            })
                          );
                        }}
                      />
                    </label>
                  );
                })}
              </aside>
            );
          })()}
        {root.pluginDependency &&
          !installedPlugins.some(
            (p) => p.id === root.pluginDependency!.id && p.version === root.pluginDependency!.version
          ) && (
            <div
              style={{
                position: 'absolute',
                top: 10,
                left: 10,
                zIndex: 7,
                padding: '8px 12px',
                background: 'var(--dock)',
                border: '1px solid var(--accent-edge)',
                borderRadius: 5,
                color: 'var(--text)',
              }}
              role="alert"
            >
              Missing plugin: {root.pluginDependency.id} · {root.pluginDependency.version}. Install it in
              Marketplace to enable this graph.
            </div>
          )}
        <div
          id="node-canvas"
          className={cx(s.canvas, dropping && s.dropping, tool !== 'Navigate' && s.using, pending && s.placing)}
          data-board-tool={tool}
          data-select-button={gestures.buttons.select}
          aria-description={`${gestures.buttons.select}-drag on the grid to select nodes. ${gestures.buttons.pan}-drag or middle-drag to pan.`}
          onContextMenuCapture={gestures.context}
          onPointerDownCapture={(e) => {
            if (pendingRef.current && e.button === 0) {
              e.preventDefault();
              e.stopPropagation();
              const p = point(e.clientX, e.clientY),
                choice = pendingRef.current.choice;
              setPending(null);
              add(choice, p);
              return;
            }
            gestures.start(e);
          }}
          tabIndex={0}
          ref={canvas}
          aria-label="Node canvas"
          style={{
            backgroundSize: `${gridSpacing}px ${gridSpacing}px`,
            backgroundPosition: `${view.x}px ${view.y}px`,
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            addMenu({ x: e.clientX, y: e.clientY }, point(e.clientX, e.clientY));
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDropping(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
          }}
          onDrop={onDrop}
          onPointerMove={(e) => {
            if (drag && !e.buttons) setDrag({ ...drag, end: point(e.clientX, e.clientY) });
            if (pendingRef.current && !e.buttons) {
              const p = point(e.clientX, e.clientY),
                ghost = ghostRef.current;
              pendingRef.current = { ...pendingRef.current, x: p.x, y: p.y };
              if (ghost) {
                ghost.style.left = `${p.x - WIDTH / 2}px`;
                ghost.style.top = `${p.y - pendingH / 2}px`;
              }
            }
          }}
        >
          {!nodes.length && (
            <div className={s.zero}>
              <Icon name="Workflow" size={26} />
              <strong>Build a node graph</strong>
              <button type="button" className="button" onClick={(e) => addMenu(e.currentTarget)}>
                <Icon name="Plus" /> Add Node <kbd>Shift A</kbd>
              </button>
            </div>
          )}
          <MarkerBands g={g} view={view} size={size} board={board} jump={jump} />
          <div
            className={cx(s.world, overview && s.overview)}
            style={styleVars({
              '--scale': view.zoom,
              transform: `translate(${view.x}px,${view.y}px) scale(${view.zoom})`,
            })}
          >
            <Zones graph={g} selection={selection} pages={pages} />
            <Frames data={frames} board={board} select={single} selection={selection} move={startMove} drop={drop?.frame} />
            <svg className={s.wires} width="1" height="1">
              {g.links.map((l) => {
                const a = byId.get(l.from),
                  b = byId.get(l.to);
                if (!a || !b) return null;
                const out = address(l, 'out'),
                  input = address(l, 'in');
                const start = frames.folded.get(l.from),
                  end = frames.folded.get(l.to);
                if (start && start === end) return null;
                const inlet = end
                  ? { x: end.x, y: end.y + end.height / 2, parked: false }
                  : portAt(b, input, pages);
                const fromP = start
                  ? { x: start.x + start.width, y: start.y + start.height / 2 }
                  : portAt(a, out, pages);
                const d = cable(fromP, inlet, !start && a.kind === 'relay', !end && b.kind === 'relay');
                const color = portColors[resolvedPortType(g, a.id, out.port, 'out')];
                return (
                  <g
                    key={l.to + ':' + l.input}
                    data-wire={l.to + ':' + l.input}
                    data-parked={inlet.parked || undefined}
                    className={cx(
                      s.link,
                      sameWire(l, wire) && s.picked,
                      drop?.wire === `${l.from}:${l.output}>${l.to}:${l.input}` && s.dropTarget,
                      a.muted && s.bypassed,
                      (a.muted || b.muted || (!relevant(a) && !relevant(b))) && s.faded
                    )}
                    style={styleVars({ '--color': color })}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      e.preventDefault();
                      canvas.current?.focus({ preventScroll: true });
                      single();
                      pick(l);
                    }}
                    onDoubleClick={() => disconnect(input)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      disconnect(input);
                    }}
                  >
                    {(hasPaint(b) || isDrawing(b.kind) || b.kind === 'pbrSurface') && (
                      <title>{`${b.label || specFor(b).title} · ${findPort(b, input).title}${inlet.parked ? ' (inactive in this style)' : ''}`}</title>
                    )}
                    <path d={d} stroke="#111319" strokeWidth={5} />
                    <path className={s.cable} d={d} />
                    <path d={d} className={s.hit} />
                  </g>
                );
              })}
              {origin && drag && (
                <path
                  d={
                    drag.socket.side === 'out'
                      ? cable(origin, drag.end, byId.get(drag.socket.id)?.kind === 'relay')
                      : cable(drag.end, origin, false, byId.get(drag.socket.id)?.kind === 'relay')
                  }
                  stroke={drag.type ? portColors[drag.type] : '#bdc5d7'}
                  strokeWidth={2.8}
                  strokeDasharray="5 3"
                />
              )}
              {snapGuides?.x.map((x) => (
                <line
                  key={'gx' + x}
                  x1={x}
                  x2={x}
                  y1={-100000}
                  y2={100000}
                  className={s.snapGuide}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {snapGuides?.y.map((y) => (
                <line
                  key={'gy' + y}
                  y1={y}
                  y2={y}
                  x1={-100000}
                  x2={100000}
                  className={s.snapGuide}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
            {pending && (
              <div
                ref={ghostRef}
                className={s.pendingGhost}
                style={{ left: pending.x - WIDTH / 2, top: pending.y - pendingH / 2, width: WIDTH, height: pendingH }}
                aria-hidden="true"
              >
                <Icon name={describeChoice(pending.choice).icon} size={15} />
                <span>{describeChoice(pending.choice).title}</span>
                <small>Click to place · Esc cancels</small>
              </div>
            )}
            {visibleNodes
              .filter((n) => !frames.folded.has(n.id))
              .map((n) =>
                n.kind === 'relay' ? (
                  <RelayDot
                    key={n.id}
                    n={n}
                    group={group}
                    selected={selection.includes(n.id)}
                    dim={!relevant(n)}
                    active={activeSocket}
                    pages={pages}
                    onMove={cardMove}
                    onSocket={cardSocket}
                  />
                ) : (
                <NodeCard
                  key={n.id}
                  n={n}
                  group={group}
                  selected={selection.includes(n.id)}
                  dim={!relevant(n)}
                  onEnter={cardEnter}
                  graph={result}
                  members={list}
                  active={activeSocket}
                  tools={slots}
                  onSelect={cardSelect}
                  pages={pages}
                  onPage={cardPage}
                  overview={overview}
                  onPreview={cardPreview}
                  onZoomTo={cardZoomTo}
                  onMove={cardMove}
                  onResize={cardResize}
                  wHint={wHint?.id === n.id ? wHint.w : undefined}
                  onMenu={cardMenu}
                  onSocket={cardSocket}
                  picking={picking === n.id}
                  onPins={cardPins}
                  onDisconnect={cardDisconnect}
                  onRemove={cardRemove}
                  onQuickValue={cardQuickValue}
                />
                )
              )}
            <Notes
              g={g}
              board={board}
              locked={!!group.lock}
              edit={edit}
              view={view}
              moving={move}
              draw={tool === 'Draw'}
              folded={frames.folded}
            />
            {gestures.overlay}
          </div>
          <Markers
            g={g}
            locked={!!group.lock}
            view={view}
            edit={edit}
            board={board}
            size={size}
            jump={jump}
          />
          {watching && watch && (
            <SignalProof
              group={root}
              key={watching.id}
              n={watching}
              result={result}
              index={watch.index}
              pick={(index) => setWatch({ ...watch, index })}
              close={() => setWatch(undefined)}
            />
          )}
          {pageButtons()}
          {group.lock || root.nodeGraph.disabled || group.hidden || !isIn(group, frame) ? (
            <div className={s.notice}>
              <Icon name={group.lock ? 'Lock' : 'Power'} size={13} />
              {group.lock
                ? 'Graph locked'
                : group.hidden
                  ? 'Group hidden'
                  : root.nodeGraph.disabled
                    ? 'Graph bypassed'
                    : 'Outside graph range'}
            </div>
          ) : (
            overview &&
            narrow &&
            nodes.length > 0 && (
              <div className={cx(s.notice, s.focusHint)}>
                <Icon name="ZoomIn" size={13} />
                Tap a node to zoom in
              </div>
            )
          )}
        </div>
        {bar.embed
          ? bar.embed.inspector && createPortal(inspectorUI, bar.embed.inspector)
          : properties && scope && size.height > 0 && size.height < 228 && innerWidth < 1000
            ? createPortal(
                <div className={inspector.drawer} data-group-drawer="">
                  <div className={inspector.shade} onClick={() => setProperties(false)} />
                  {inspectorUI}
                </div>,
                document.getElementById('app') ?? document.body
              )
            : (
                <>
                  {properties && (
                    <div className={inspector.shade} onClick={() => setProperties(false)} />
                  )}
                  <NodeDock id="sockets" open={properties}>
                    {properties && (
                      <div
                        className={s.panelResize}
                        data-panel-resize="inspector"
                        onPointerDown={startPanelResize('inspector')}
                      />
                    )}
                    {properties && inspectorUI}
                  </NodeDock>
                </>
              )}
        {picked && surface && (
          <ClothPins
            key={picked.id}
            n={picked}
            mesh={surface}
            group={group}
            sc={sc}
            frame={frame}
            done={() => setPicking(undefined)}
          />
        )}
        <input
          type="file"
          aria-label="Load graph file"
          ref={file}
          hidden
          accept=".and,.json"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f) void load(f);
          }}
        />
      </div>
      {!embedded && (
        <NodeFooter sc={sc} group={group} zoom={view.zoom} onFit={() => fitAll()} onZoom={zoom} hint={hint} />
      )}
    </>
  );
}
