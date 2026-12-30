import { useState, useLayoutEffect, useEffect, useRef, type ReactNode, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Library } from '@/components/Library';
import { Inspector } from '@/components/Inspector';
import { Icon, tip, cx } from '@/components/controls';
import { sceneSize, paintPreview } from '@/engine/compositor';
import { workLayout, refresh, openDrawer } from '@/app/workspace';
import { gesture } from '@/app/gesture';
import { pop, closePop, modal, closeDialog, say } from '@/app/overlays';
import { readUI, patchUI, useEditor, selectLayer, selectScene, editor } from '@/state/editor';
import { mutate } from '@/state/history';
import { scene } from '@/state/access';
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
function Selection() {
  const sc = useEditor(selectScene),
    id = useEditor((st) => st.ui.sel[0]);
  const [q, set] = useState('');
  return (
    <div className={s.selection}>
      <TextInput
        ariaLabel="Find a scene layer"
        placeholder="Filter layers"
        value={q}
        onChange={set}
      />
      {sc.layers
        .filter((l) => l.name.toLowerCase().includes(q.toLowerCase()))
        .map((l) => (
          <div key={l.id} data-on={l.id === id}>
            <i style={{ background: l.color }} />
            <button
              type="button"
              onClick={() => {
                selectLayer(l.id);
                refresh();
              }}
            >
              {l.name}
            </button>
            {(['hidden', 'lock'] as const).map((k) => (
              <button
                key={k}
                type="button"
                {...tip((k === 'lock' ? 'Lock ' : 'Visibility · ') + l.name)}
                onClick={() =>
                  mutate(() => {
                    const a = scene().layers.find((t) => t.id === l.id);
                    if (a) a[k] = !a[k];
                  })
                }
              >
                <Icon
                  name={k === 'lock' ? (l.lock ? 'Lock' : 'LockOpen') : l.hidden ? 'EyeOff' : 'Eye'}
                  size={14}
                />
              </button>
            ))}
          </div>
        ))}
    </div>
  );
}
export function NodeDock({
  id,
  children,
  tools,
  open = true,
}: {
  id: 'members' | 'sockets';
  children?: ReactNode;
  tools?: ReactNode;
  /** Panel visibility: a closed panel still leaves its full-height rail
   * (grip + quick tools) standing at the graph edge. */
  open?: boolean;
}) {
  const st = usePanes();
  const active = layout(st).pos[id];
  const mobile = useEditor((st) => st.ui.mobile);
  const target = document.getElementById('pane-' + id);
  useLayoutEffect(() => {
    if (!target || active === 'graph' || mobile || !open) return;
    putPanes((t) => ({ mounted: [...t.mounted.filter((n) => n !== id), id] }));
    if (!layout().closed.includes(id)) reveal(id);
    return () => putPanes((t) => ({ mounted: t.mounted.filter((n) => n !== id) }));
  }, [id, target, active, mobile, open]);
  const rail = (
    <div className={s.nodeRail} data-node-rail={id}>
      <button
        type="button"
        data-node-dock={id}
        className={s.nodeHandle}
        {...tip('Move ' + labels[id][0] + ' panel')}
        onPointerDown={(e) => drag(e, id)}
        onClick={(e) => menu(id, e.currentTarget)}
      >
        <Icon name="GripVertical" size={13} />
      </button>
      {tools}
    </div>
  );
  if (mobile)
    return (
      <>
        {rail}
        {children}
      </>
    );
  if (!open) return rail;
  if (active !== 'graph' && target) return createPortal(children, target);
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
      {panel('layers', <Selection />)}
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
