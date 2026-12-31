import { useState, useLayoutEffect, useEffect, useRef, type ReactNode, type PointerEvent } from 'react';
import { Library } from '@/components/Library';
import { Inspector } from '@/components/Inspector';
import { Icon, tip, cx, cmd } from '@/components/controls';
import { IconRail } from '@/components/Rails';
import { sceneSize, paintPreview } from '@/engine/compositor';
import { workLayout, refresh, openDrawer } from '@/app/workspace';
import { gesture } from '@/app/gesture';
import { pop, closePop, modal, closeDialog, say } from '@/app/overlays';
import { readUI, patchUI, useEditor, selectLayer, selectScene, editor } from '@/state/editor';
import { mutate } from '@/state/history';
import { scene } from '@/state/access';
import { run } from '@/commands/registry';
import { types } from '@/model/constants';
import type { Layer } from '@/model/types';
import { arrangeLayers, moveLayers, withDescendants } from '@/nodes/graph';
import { visibleLayerRows } from '@/model/layerTree';
import { bounded, asPosition } from '@/desk/layout';
import { resetPanels } from '@/desk/prefs';
import { safeName } from '@/engine/io';
import { exportFile } from '@/engine/exportFile';
import { useBrush } from '@/surface/tools';
import { settings, useConfig } from './settings';
import {
  usePanes,
  putPanes,
  reveal,
  relocate,
  changeLayout,
  layout,
  initial,
  resetPane,
  resetStudio,
  panels,
  labels,
  dockGroup,
  isNodePane,
  workspaceKey,
  snapshot,
  sanitizeNamed,
  restore,
  persist,
  type Stage,
  type Panel,
  type Dock,
  type Named,
} from './arrangement';
import { Materials } from '@/surface/Materials';
import s from './Workbench.module.css';
import { Checkbox, TextInput } from '@/components/FormControls';
function task(u: ReturnType<typeof readUI>, spatial: boolean): Stage {
  if (u.mode === 'nodes') return 'Nodes';
  if (u.mode === 'edit') return 'Edit';
  if (u.spaceOpen ?? spatial) return '3D';
  if (u.rigLayer || u.section === 'bone2') return 'Rigging';
  if (u.lib === 'tools' || u.drawAs) return 'Drawing';
  return u.mode === 'comp'
    ? 'Compositing'
    : u.mode === 'graph'
      ? 'Graph'
      : u.mode === 'sheet'
        ? 'Exposure'
        : u.mode === 'dope'
          ? 'Dope'
          : 'Animation';
}
const sizes = () => ({ w: innerWidth - 6, h: innerHeight - 6 });
function startBox(_p: Panel) {
  const r = document.getElementById('workbench')!.getBoundingClientRect();
  return bounded({ x: innerWidth * 0.58, y: r.y + 16, w: 340, h: Math.max(375, r.height - 24) }, sizes());
}
function show(p: Panel) {
  reveal(p);
  if (p === 'library' || p === 'inspector') openDrawer(p);
  else if (readUI().uiMode !== 'studio') patchUI({ uiMode: 'studio' });
}
export function showSurface() {
  if (readUI().mode === 'edit') {
    patchUI({ mode: 'timeline', uiMode: 'studio' });
    putPanes({
      stage: task(
        readUI(),
        scene().layers.some((l) => l.space)
      ),
    });
  }
  show('materials');
}
function move(p: Panel, d: Dock) {
  relocate(p, d);
  show(p);
  closePop();
}
function hide(p: Panel) {
  const a = layout();
  changeLayout({ closed: [...a.closed.filter((x) => x !== p), p] });
  putPanes({ mobile: undefined });
  closePop();
}
function menu(p: Panel, el: HTMLElement) {
  const pos = layout().pos[p];
  pop(
    el,
    <div className={s.pop}>
      <small>{labels[p][0]}</small>
      {[
        ['left', 'Dock left', 'PanelLeft'],
        ['right', 'Dock right', 'PanelRight'],
        ['float', 'Float panel', 'PictureInPicture2'],
        ...(isNodePane(p) ? [['graph', 'Return to graph', 'Workflow']] : []),
      ].map(([place, name, i]) => (
        <button
          type="button"
          key={place}
          disabled={!settings().dock}
          aria-pressed={pos === place}
          onClick={() => move(p, place as Dock)}
        >
          <Icon name={i} />
          {name}
        </button>
      ))}
      <hr />
      <button
        type="button"
        onClick={() => {
          resetPane(p);
          show(p);
          closePop();
        }}
      >
        <Icon name="RotateCcw" />
        Reset panel
      </button>
      <button type="button" onClick={() => hide(p)}>
        <Icon name="PanelBottomClose" />
        Hide panel
      </button>
      <button type="button" onClick={showManager}>
        <Icon name="PanelsTopLeft" />
        Manage layouts
      </button>
    </div>,
    195,
    'panel-place'
  );
}
function drag(e: PointerEvent, p: Panel, resizing = false) {
  if (!settings().dock || innerWidth < 880 || e.button !== 0) return;
  e.preventDefault();
  const a = layout();
  const b = bounded(a.boxes[p] ?? startBox(p), sizes());
  const rel = e.currentTarget.closest('[data-studio-pane]')?.getBoundingClientRect();
  const offX = rel ? Math.min(b.w - 38, e.clientX - rel.left) : 80;
  let dock: Dock = 'float';
  let rect = b;
  const guide = document.createElement('div');
  guide.className = s.drop;
  const done = () => guide.remove();
  gesture(
    e.nativeEvent,
    (dx, dy, ev) => {
      const x = ev.clientX,
        y = ev.clientY;
      dock =
        resizing || ev.altKey
          ? 'float'
          : x < innerWidth * 0.25
            ? 'left'
            : x > innerWidth * 0.75
              ? 'right'
              : 'float';
      rect = bounded(
        resizing ? { ...b, w: b.w + dx, h: b.h + dy } : { ...b, x: x - offX, y: y - 15 },
        sizes()
      );
      const zone = document.getElementById('workbench')!.getBoundingClientRect();
      if (settings().targets) {
        const dest =
          dock === 'float'
            ? rect
            : {
                x: dock === 'left' ? 46 : innerWidth - 46 - innerWidth * 0.22,
                y: zone.top,
                w: innerWidth * 0.22,
                h: zone.height,
              };
        Object.assign(guide.style, {
          left: dest.x + 'px',
          top: dest.y + 'px',
          width: dest.w + 'px',
          height: dest.h + 'px',
        });
        guide.textContent = dock === 'float' ? `Float · ${labels[p][0]}` : 'Dock ' + dock;
        document.body.append(guide);
      }
    },
    (did) => {
      done();
      if (did) relocate(p, dock, rect);
      else if (!resizing) show(p);
    },
    resizing ? 'nwse-resize' : 'grabbing',
    4,
    done
  );
}
/**
 * The Layers panel: the scene's layer stack as a tree. Folders nest and
 * collapse with the timeline's `open` state, rows multi-select (click,
 * Ctrl/Cmd-click, Shift-range over visible rows), drag to reorder or
 * drop into a folder, double-click renames inline, arrow keys navigate
 * and Alt+arrows reorder, and every row carries visibility/solo/lock
 * flags plus the full layer menu. The footer adds layers.
 */
function LayersPanel() {
  const sc = useEditor(selectScene);
  const sel = useEditor((s) => s.ui.sel);
  const activeId = sel[0];
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<string>();
  const [draft, setDraft] = useState('');
  const [dragId, setDragId] = useState<string>();
  const [armed, setArmed] = useState<string>();
  const [over, setOver] = useState<{ id: string; zone: 'before' | 'after' | 'into' }>();
  const anchor = useRef<string | undefined>(undefined);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const rows = visibleLayerRows(sc.layers, q);
  const rowIds = rows.map((r) => r.layer.id);

  useEffect(() => {
    if (activeId) rowRefs.current.get(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const flagAll = (k: 'hidden' | 'lock') => {
    const targets = scene().layers.filter((x) => sel.includes(x.id));
    if (!targets.length) return;
    const value = !targets.every((x) => x[k]);
    mutate(
      () => targets.forEach((x) => (x[k] = value)),
      `${targets.length} layers ${k === 'hidden' ? (value ? 'hidden' : 'shown') : value ? 'locked' : 'unlocked'}`
    );
  };
  const pick = (l: Layer, e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => {
    if (e.metaKey || e.ctrlKey) {
      anchor.current = l.id;
      patchUI({ sel: sel.includes(l.id) ? sel.filter((x) => x !== l.id) : [l.id, ...sel] });
    } else if (e.shiftKey && anchor.current) {
      const a = rowIds.indexOf(anchor.current as string);
      const b = rowIds.indexOf(l.id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        patchUI({ sel: [...new Set([...sel, ...rowIds.slice(lo, hi + 1)])] });
      } else selectLayer(l.id);
    } else {
      anchor.current = l.id;
      selectLayer(l.id);
      refresh();
    }
  };
  const startRename = (l: Layer) => {
    setEditing(l.id);
    setDraft(l.name);
  };
  const commitRename = (l: Layer) => {
    const v = draft.trim();
    setEditing(undefined);
    if (!v || v === l.name) return;
    mutate(() => {
      const t = scene().layers.find((x) => x.id === l.id);
      if (t) t.name = v;
    }, 'Layer renamed');
  };
  const dropZone = (l: Layer, clientY: number, rect: DOMRect): 'before' | 'after' | 'into' => {
    const r = rect.height ? (clientY - rect.top) / rect.height : 0;
    if (l.type === 'group' && r > 0.3 && r < 0.7) return 'into';
    return r < 0.5 ? 'before' : 'after';
  };
  const applyDrop = (target: Layer, zone: 'before' | 'after' | 'into') => {
    const ids = dragId ? (sel.includes(dragId) ? [...sel] : [dragId]) : [];
    setDragId(undefined);
    setOver(undefined);
    if (!ids.length) return;
    const s = scene();
    if (withDescendants(s, ids).some((x) => x.id === target.id)) return;
    mutate(() => {
      if (zone === 'into') return moveLayers(s, ids, target, true);
      if (zone === 'before') return moveLayers(s, ids, target, false);
      const subtree = new Set(withDescendants(s, [target.id]).map((x) => x.id));
      const at = s.layers.indexOf(target);
      const anchorLayer = s.layers.slice(at + 1).find((x) => !subtree.has(x.id));
      if (anchorLayer) return moveLayers(s, ids, anchorLayer, false);
      const picked = new Set(ids);
      const dest = target.folder;
      for (const l of s.layers)
        if (picked.has(l.id) && !(l.folder && picked.has(l.folder))) {
          if (dest) l.folder = dest;
          else delete l.folder;
        }
      arrangeLayers(s, ids, 'back');
    }, 'Layers reordered');
  };
  return (
    <div className={s.selection}>
      <div className={s.layersHead}>
        <label className={s.layersSearch}>
          <Icon name="Search" size={14} />
          <TextInput
            ariaLabel="Find a scene layer"
            placeholder="Filter layers"
            value={q}
            onChange={setQ}
          />
          {q && (
            <button
              type="button"
              className={s.layersSearchClear}
              aria-label="Clear filter"
              title="Clear filter"
              onClick={() => setQ('')}
            >
              <Icon name="X" size={13} />
            </button>
          )}
        </label>
        {q && (
          <span className={s.layersCount}>
            {rows.length} match{rows.length === 1 ? '' : 'es'}
          </span>
        )}
      </div>
      {sel.length > 1 && (
        <div className={s.bulkBar}>
          <span>{sel.length} selected</span>
          <button
            type="button"
            {...tip('Show or hide all selected layers')}
            onClick={() => flagAll('hidden')}
          >
            <Icon name="Eye" size={13} /> Visibility
          </button>
          <button
            type="button"
            {...tip('Lock or unlock all selected layers')}
            onClick={() => flagAll('lock')}
          >
            <Icon name="Lock" size={13} /> Lock
          </button>
          <button type="button" {...tip('Group selected layers')} onClick={() => run('group')}>
            <Icon name="Group" size={13} /> Group
          </button>
          <button type="button" {...tip('Delete selected layers')} onClick={() => run('delete')}>
            <Icon name="Trash2" size={13} /> Delete
          </button>
          <button
            type="button"
            {...tip('Clear selection')}
            aria-label="Clear selection"
            onClick={() => patchUI({ sel: [] })}
          >
            <Icon name="X" size={13} />
          </button>
        </div>
      )}
      <div
        className={s.layersList}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          if ((e.target as Element).closest('input')) return;
          const focused = (
            document.activeElement as HTMLElement | null
          )?.closest<HTMLElement>('[data-layer]')?.dataset.layer;
          const current = focused ?? activeId;
          if (!current) return;
          e.preventDefault();
          const dir = e.key === 'ArrowDown' ? 1 : -1;
          if (e.altKey) {
            const ids = sel.includes(current) ? [...sel] : [current];
            mutate(() => arrangeLayers(scene(), ids, dir > 0 ? 'down' : 'up'), 'Layer moved');
            return;
          }
          const i = rowIds.indexOf(current);
          const next = rowIds[Math.max(0, Math.min(rowIds.length - 1, i + dir))];
          if (!next) return;
          anchor.current = next;
          selectLayer(next);
          requestAnimationFrame(() =>
            rowRefs.current.get(next)?.querySelector<HTMLElement>('[data-layer-name]')?.focus()
          );
        }}
      >
        {rows.map((r) => {
          const l = r.layer;
          const selected = sel.includes(l.id);
          return (
            <div
              key={l.id}
              ref={(el) => {
                if (el) rowRefs.current.set(l.id, el);
                else rowRefs.current.delete(l.id);
              }}
              className={s.layerRow}
              data-layer={l.id}
              data-sel={selected || undefined}
              data-active={l.id === activeId || undefined}
              data-hidden={l.hidden || undefined}
              data-drop={over?.id === l.id ? over.zone : undefined}
              style={{ paddingLeft: 2 + r.depth * 14 }}
              draggable={armed === l.id}
              onMouseDown={(e) =>
                // Arm whole-row dragging on any press that doesn't start in
                // a text field (rename selection must win); a press that
                // doesn't turn into a drag still clicks as before.
                setArmed((e.target as Element).closest('input, textarea, select') ? undefined : l.id)
              }
              onMouseUp={() => setArmed(undefined)}
              onDragStart={(e) => {
                if (!sel.includes(l.id)) {
                  anchor.current = l.id;
                  selectLayer(l.id);
                }
                setDragId(l.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', l.id);
                try {
                  e.dataTransfer.setDragImage(e.currentTarget, 18, 13);
                } catch {
                  /* fall back to the default drag ghost */
                }
              }}
              onDragEnd={() => {
                setDragId(undefined);
                setOver(undefined);
                setArmed(undefined);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!sel.includes(l.id)) {
                  anchor.current = l.id;
                  selectLayer(l.id);
                }
                run('layer-menu', l.id, e.currentTarget);
              }}
              onDragOver={(e) => {
                if (!dragId || dragId === l.id) return;
                e.preventDefault();
                const zone = dropZone(l, e.clientY, e.currentTarget.getBoundingClientRect());
                if (over?.id !== l.id || over.zone !== zone) setOver({ id: l.id, zone });
              }}
              onDragLeave={(e) => {
                if (
                  !(e.relatedTarget instanceof Node) ||
                  !e.currentTarget.contains(e.relatedTarget)
                )
                  setOver((v) => (v?.id === l.id ? undefined : v));
              }}
              onDrop={(e) => {
                e.preventDefault();
                applyDrop(l, dropZone(l, e.clientY, e.currentTarget.getBoundingClientRect()));
              }}
            >
              <span className={s.layerGrip} title="Drag to reorder" aria-hidden="true">
                <Icon name="GripVertical" size={13} />
              </span>
              {r.folder ? (
                <button
                  type="button"
                  className={s.layerChev}
                  aria-expanded={!!l.open}
                  aria-label={(l.open ? 'Collapse ' : 'Expand ') + l.name}
                  title={(l.open ? 'Collapse ' : 'Expand ') + l.name}
                  onClick={() => run('expand-layer', l.id)}
                >
                  <Icon name={l.open ? 'ChevronDown' : 'ChevronRight'} size={13} />
                </button>
              ) : (
                <span className={s.layerChev} aria-hidden="true" />
              )}
              <button
                type="button"
                className={s.layerColor}
                style={{ background: l.color }}
                {...cmd('label-color', l.id)}
                {...tip('Layer color · ' + l.name)}
                aria-label={'Layer color for ' + l.name}
              />
              {editing === l.id ? (
                <input
                  className={s.layerRename}
                  value={draft}
                  autoFocus
                  aria-label="Layer name"
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setDraft(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={() => commitRename(l)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') commitRename(l);
                    else if (e.key === 'Escape') setEditing(undefined);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className={s.layerNameBtn}
                  data-layer-name=""
                  {...tip(
                    l.name +
                      '|' +
                      types[l.type][0] +
                      ' · ' +
                      l.in +
                      '–' +
                      l.out +
                      'f · Double-click to ' +
                      (l.nodeGraph ? 'edit nodes' : 'rename')
                  )}
                  onClick={(e) => pick(l, e)}
                  onDoubleClick={() => {
                    if (l.nodeGraph) {
                      selectLayer(l.id);
                      run('open-nodes', l.id);
                    } else startRename(l);
                  }}
                >
                  <Icon name={l.icon || types[l.type][1]} size={13} className={s.layerTypeIcon} />
                  <span>{l.name}</span>
                </button>
              )}
              {r.folder && r.descendants > 0 && (
                <span className={s.layerCount}>{r.descendants}</span>
              )}
              {!!l.fx.length && (
                <button
                  type="button"
                  className={s.layerFx}
                  {...cmd('layer-fx', l.id)}
                  {...tip('Layer effects')}
                  aria-label="Layer effects"
                >
                  fx
                </button>
              )}
              {l.nodeGraph && (
                <button
                  type="button"
                  className={s.layerIconBtn}
                  {...cmd('open-nodes', l.id)}
                  {...tip('Open Node Graph|6')}
                  aria-label="Open Node Graph"
                >
                  <Icon name="ArrowUpRight" size={13} />
                </button>
              )}
              <button
                type="button"
                className={s.layerIconBtn}
                {...tip((l.hidden ? 'Show ' : 'Hide ') + l.name)}
                aria-label={(l.hidden ? 'Show ' : 'Hide ') + l.name}
                aria-pressed={!!l.hidden}
                onClick={() => run('layer-flag', l.id + ':hidden')}
              >
                <Icon name={l.hidden ? 'EyeOff' : 'Eye'} size={14} />
              </button>
              <button
                type="button"
                className={s.layerIconBtn}
                data-on={l.solo || undefined}
                {...tip('Solo ' + l.name)}
                aria-label={'Solo ' + l.name}
                aria-pressed={!!l.solo}
                onClick={() => run('layer-flag', l.id + ':solo')}
              >
                <Icon name={l.solo ? 'CircleDot' : 'Circle'} size={12} />
              </button>
              <button
                type="button"
                className={s.layerIconBtn}
                {...tip((l.lock ? 'Unlock ' : 'Lock ') + l.name)}
                aria-label={(l.lock ? 'Unlock ' : 'Lock ') + l.name}
                aria-pressed={!!l.lock}
                onClick={() => run('layer-flag', l.id + ':lock')}
              >
                <Icon name={l.lock ? 'Lock' : 'LockOpen'} size={13} />
              </button>
              <button
                type="button"
                className={s.layerIconBtn}
                {...cmd('layer-menu', l.id)}
                {...tip('Layer options · ' + l.name)}
                aria-label={'Layer options for ' + l.name}
              >
                <Icon name="Ellipsis" size={15} />
              </button>
            </div>
          );
        })}
        {rows.length === 0 && (
          <div className={s.layersEmpty}>
            {q ? (
              <>
                <span>No layers match “{q}”.</span>
                <button type="button" onClick={() => setQ('')}>
                  Clear filter
                </button>
              </>
            ) : (
              <span>No layers yet.</span>
            )}
          </div>
        )}
      </div>
      <div className={s.layersFoot}>
        <span>
          {sc.layers.length} layer{sc.layers.length === 1 ? '' : 's'}
          {sel.length > 1 ? ` · ${sel.length} selected` : ''}
        </span>
        <button
          type="button"
          {...tip('Add layer')}
          aria-label="Add layer"
          onClick={(e) => run('add-menu', '', e.currentTarget)}
        >
          <Icon name="Plus" size={14} />
        </button>
      </div>
    </div>
  );
}
/**
 * A node-graph panel, fixed where it belongs: the members list at the
 * graph's left edge and the inspector at its right. Panels cannot be
 * dragged, docked to bench panes or floated — `open` only toggles
 * visibility, and a closed members panel leaves its quick-tool rail
 * standing at the edge.
 */
export function NodeDock({
  id,
  children,
  tools,
  open = true,
}: {
  id: 'members' | 'sockets';
  children?: ReactNode;
  tools?: ReactNode;
  open?: boolean;
}) {
  const rail = tools ? (
    <IconRail label="Node tools" strip nodeRailId={id}>
      {tools}
    </IconRail>
  ) : null;
  if (!open) return rail;
  return (
    <>
      {rail}
      {children}
    </>
  );
}
export function BenchDocks() {
  const st = usePanes(),
    u = useEditor((t) =>
      task(t.ui, t.ui.spaceOpen === undefined && selectScene(t).layers.some((l) => l.space))
    ),
    config = useConfig((t) => t.values);
  const narrow = useEditor((t) => t.ui.mobile),
    normal = useEditor((t) => t.ui.uiMode === 'studio'),
    left = useEditor((t) => t.ui.leftOpen),
    right = useEditor((t) => t.ui.rightOpen);
  const [size, resize] = useState(sizes);
  const a = layout(st);
  const space = workspaceKey(st);
  const prev = useRef('');
  useLayoutEffect(() => {
    const update = () => resize(sizes());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  useLayoutEffect(() => {
    if (u !== st.stage) {
      putPanes({ stage: u, mobile: undefined });
      return;
    }
    if (prev.current !== space) {
      prev.current = space;
      const l = layout();
      changeLayout({});
      patchUI({ left: l.left, right: l.right, split: l.split });
      workLayout();
      if (editor().ready) refresh();
    }
  }, [space, u, st.stage, config.organization]);
  useEffect(
    () =>
      useEditor.subscribe(({ ui }, { ui: before }) => {
        if (ui.left !== before.left || ui.right !== before.right || ui.split !== before.split)
          changeLayout({ left: ui.left, right: ui.right, split: ui.split });
        if (ui.lib !== before.lib || (ui.leftOpen && !before.leftOpen)) reveal('library');
        if (ui.section !== before.section || (ui.rightOpen && !before.rightOpen)) reveal('inspector');
      }),
    []
  );
  const enabled = (p: Panel) =>
    !a.closed.includes(p) &&
    (p !== 'library' || left) &&
    (p !== 'inspector' || right) &&
    (!isNodePane(p) || (u === 'Nodes' && st.mounted.includes(p)));
  const list = (d: Dock) => panels.filter((p) => a.pos[p] === d && enabled(p));
  const front = (d: 'left' | 'right') => dockGroup(st, d, left, right).current;
  const l = front('left'),
    r = front('right');
  useLayoutEffect(() => {
    const root = document.getElementById('workbench')!;
    root.dataset.left = String(!!l);
    root.dataset.right = String(!!r);
    if (editor().ready) {
      workLayout();
      sceneSize();
      paintPreview();
    }
  }, [l, r, narrow, normal, u, config]);
  const mobile = st.mobile;
  const painting = useBrush((b) => !!b.active);
  const panel = (p: Panel, content: ReactNode) => {
    const d = a.pos[p],
      float = d === 'float',
      together = float ? [p] : list(d);
    const compact = narrow && (p === 'inspector' || p === 'library');
    const visible =
      compact ||
      (normal && (narrow ? mobile === p : enabled(p) && (float || (d !== 'graph' && front(d) === p))));
    const mini = a.mini.includes(p) && !narrow;
    const box = bounded(a.boxes[p] ?? startBoxSafe(p), size);
    const style =
      float && !narrow
        ? { ...asPosition(box), height: mini ? 33 : box.h, zIndex: st.raised === p ? 44 : 37 }
        : {};
    const fold = () => changeLayout({ mini: mini ? a.mini.filter((id) => id !== p) : [...a.mini, p] });
    return (
      <section
        data-studio-pane={p}
        data-position={d}
        key={p}
        hidden={!visible}
        style={style}
        data-mobile={narrow || undefined}
        data-paint-drawer={(narrow && p === 'materials' && painting) || undefined}
        className={compact ? s.transparent : cx(s.frame, !narrow && float && s.float)}
        onPointerDownCapture={() => {
          if (float && st.raised !== p) putPanes({ raised: p });
        }}
      >
        {!compact && (
          <header className={s.heading}>
            <div>
              {(narrow ? [p] : together).map((id) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={id === p}
                  {...tip(labels[id][0] + '|Drag to dock or float · Double-click to collapse')}
                  data-studio-tab={id}
                  onDoubleClick={fold}
                  onPointerDown={(e) => drag(e, id)}
                  onClick={(e) => {
                    if (e.detail === 0 || !config.dock || narrow) show(id);
                  }}
                >
                  <Icon name={labels[id][1]} size={14} />
                  <span>{labels[id][0]}</span>
                </button>
              ))}
            </div>
            {!narrow && (
              <>
                <i data-move-studio={p} onPointerDown={(e) => drag(e, p)}>
                  <Icon name="GripHorizontal" size={14} />
                </i>
                <button
                  type="button"
                  {...tip('Place ' + labels[p][0])}
                  data-place-studio={p}
                  onClick={(e) => menu(p, e.currentTarget)}
                >
                  <Icon name="Ellipsis" />
                </button>
                <button
                  type="button"
                  {...tip((mini ? 'Expand ' : 'Collapse ') + labels[p][0])}
                  onClick={fold}
                >
                  <Icon name={mini ? 'ChevronDown' : 'Minus'} size={13} />
                </button>
              </>
            )}
            {narrow && p === 'materials' && painting && (
              <button type="button" onClick={() => useBrush.setState({ active: undefined })}>
                Done
              </button>
            )}
            {narrow && (
              <button type="button" {...tip('Close panel')} onClick={() => putPanes({ mobile: undefined })}>
                <Icon name="X" />
              </button>
            )}
          </header>
        )}
        <div className={compact ? s.transparent : s.content} hidden={!compact && mini} id={'pane-' + p}>
          {p === 'materials' && (!visible || mini || u === 'Edit') ? null : content}
        </div>
        {float && !mini && !narrow && (
          <button
            className={s.resize}
            type="button"
            {...tip('Resize ' + labels[p][0])}
            onPointerDown={(e) => drag(e, p, true)}
          >
            <Icon name="MoveDiagonal" size={11} />
          </button>
        )}
      </section>
    );
  };
  return (
    <>
      {panel('library', <Library />)}
      {panel('inspector', <Inspector />)}
      {panel('layers', <LayersPanel />)}
      {panel('materials', <Materials />)}
      {panel('members', null)}
      {panel('sockets', null)}
    </>
  );
}
function startBoxSafe(p: Panel) {
  return document.getElementById('workbench') ? startBox(p) : { w: 318, h: 448, x: 110, y: 88 };
}
function LayoutManager() {
  const a = usePanes(),
    [name, set] = useState(''),
    [renaming, rename] = useState(''),
    [message, update] = useState('');
  const input = useRef<HTMLInputElement>(null);
  async function importLayout(file?: File) {
    if (!file) return;
    try {
      if (file.size > 470000) throw Error();
      const o = JSON.parse(await file.text());
      if (
        o?.format !== 'kinetic-workspace-1' ||
        !o.layout?.book?.shared ||
        typeof o.layout.name !== 'string' ||
        !o.layout.name.trim()
      )
        throw Error();
      const n = sanitizeNamed(o.layout);
      if (a.named.length >= 24) {
        update('Remove a named layout first');
        return;
      }
      const root = n.name.slice(0, 38);
      let j = 2;
      while (a.named.some((t) => t.name === n.name)) n.name = root + ' ' + j++;
      commit([n, ...a.named]);
    } catch {
      update('Not an Alpha0 workspace');
    }
  }
  const custom = a.overrides.includes(a.stage);
  const current = layout();
  const commit = (items: Named[]) => {
    putPanes({ named: items });
    update(persist() ? 'Saved on this device' : 'Session only');
    set('');
    rename('');
  };
  function save() {
    const n = name.trim();
    if (!n) return;
    const existing = a.named.find((p) => p.name === renaming);
    const val = existing ? { ...existing, name: n } : snapshot(n, readUI().timelineOpen);
    if (!existing && a.named.length >= 24 && !a.named.some((k) => k.name === n)) {
      update('Remove a layout first');
      return;
    }
    if (existing && n !== renaming && a.named.some((p) => p.name === n)) {
      update('Name already in use');
      return;
    }
    commit([val, ...a.named.filter((p) => p.name !== n && p.name !== renaming)].slice(0, 24));
  }
  const use = (t: Named) => {
    const l = restore(t);
    patchUI({
      left: l.left,
      right: l.right,
      split: l.split,
      leftOpen: true,
      rightOpen: true,
      timelineOpen: t.timeline ?? readUI().timelineOpen,
      uiMode: 'studio',
    });
    workLayout();
    refresh();
    closeDialog();
    say('Layout loaded · ' + t.name);
  };
  return (
    <div className={s.manager}>
      <small>
        {a.stage} · {workspaceKey()} layout
      </small>
      <div className={s.panelList}>
        {panels
          .filter((p) => !isNodePane(p) || a.stage === 'Nodes')
          .map((p) => (
            <button
              type="button"
              key={p}
              onClick={() => {
                if (a.stage === 'Edit') patchUI({ mode: 'timeline' });
                show(p);
                closeDialog();
              }}
            >
              <Icon name={labels[p][1]} />
              {labels[p][0]}
              <small>{current.closed.includes(p) ? 'Hidden' : current.pos[p]}</small>
            </button>
          ))}
      </div>
      {settings().organization === 'Shared + overrides' && (
        <label>
          <Checkbox
            ariaLabel={`Use separate arrangement for ${a.stage}`}
            checked={custom}
            onChange={() => {
              putPanes({
                overrides: custom ? a.overrides.filter((t) => t !== a.stage) : [...a.overrides, a.stage],
              });
            }}
          />{' '}
          Use separate arrangement for {a.stage}
        </label>
      )}
      <div className={s.save}>
        <TextInput
          maxLength={42}
          dataFocus
          ariaLabel="Workspace name"
          placeholder="Name this arrangement"
          value={name}
          onChange={set}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.stopPropagation();
              e.preventDefault();
              save();
            }
          }}
        />
        <button
          type="button"
          disabled={
            !name.trim() ||
            (!renaming && a.named.length >= 24 && !a.named.some((t) => t.name === name.trim()))
          }
          onClick={save}
        >
          {renaming ? 'Rename' : a.named.some((p) => p.name === name.trim()) ? 'Update' : 'Save'}
        </button>
      </div>
      {a.named.map((t) => (
        <div className={s.save} key={t.name}>
          <button type="button" onClick={() => use(t)}>
            <Icon name="LayoutTemplate" />
            {t.name}
          </button>
          <button
            type="button"
            {...tip('Rename ' + t.name)}
            onClick={() => {
              set(t.name);
              rename(t.name);
            }}
          >
            <Icon name="Pencil" />
          </button>
          <button
            type="button"
            {...tip('Duplicate ' + t.name)}
            disabled={a.named.length >= 24}
            onClick={() => {
              let i = 2;
              while (a.named.some((k) => k.name === t.name + ' ' + i)) i++;
              commit([...a.named, { ...t, name: t.name + ' ' + i }]);
            }}
          >
            <Icon name="Copy" />
          </button>
          <button
            type="button"
            {...tip('Delete ' + t.name)}
            onClick={() => commit(a.named.filter((k) => k !== t))}
          >
            <Icon name="Trash2" />
          </button>
        </div>
      ))}
      <small>
        {message || 'Named layouts include all Edit rooms. The canvas and timeline stay anchored.'}
      </small>
      <div className={s.save}>
        <input
          hidden
          type="file"
          accept=".json"
          ref={input}
          aria-label="Workspace file"
          onChange={(e) => {
            void importLayout(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button type="button" onClick={() => input.current?.click()} {...tip('Import workspace')}>
          <Icon name="FolderOpen" size={14} />
          Import
        </button>
        <button
          type="button"
          onClick={() => {
            const l = snapshot(name.trim() || a.stage, readUI().timelineOpen);
            exportFile(
              new Blob([JSON.stringify({ format: 'kinetic-workspace-1', layout: l }, null, 2)], {
                type: 'application/json',
              }),
              safeName(l.name) + '.workspace.json'
            );
          }}
          {...tip('Export current workspace')}
        >
          <Icon name="FileDown" size={14} />
          Export
        </button>
        <button
          type="button"
          onClick={() => {
            resetStudio();
            resetPanels();
            closeDialog();
            patchUI({ ...initialSizes(), rightOpen: true, leftOpen: true });
            workLayout();
            refresh();
          }}
        >
          Reset all panels
        </button>
        <button type="button" onClick={closeDialog}>
          Done
        </button>
      </div>
    </div>
  );
}
function initialSizes() {
  const { left, right, split } = initial();
  return { left, right, split };
}
export function showManager() {
  modal('Workspace layouts', <LayoutManager />, {
    width: 485,
    icon: 'PanelsTopLeft',
    nofooter: true,
    submit: () => false,
  });
}
