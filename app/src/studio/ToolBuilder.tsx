import { useEffect, useState, type PointerEvent } from 'react';
import { Icon, tip, cmd, cx } from '@/components/controls';
import { gesture, swallowed } from '@/app/gesture';
import { mainMenu } from '@/commands/menus';
import { run } from '@/commands/registry';
import { overlays, say } from '@/app/overlays';
import { usePanes, type Stage } from './arrangement';
import {
  areas,
  barLabel,
  cleanKit,
  commitKit,
  headerFor,
  kit,
  menuList,
  menuNames,
  previewKit,
  reorder,
  roomList,
  stopCustom,
  tools,
  useKit,
  useTools,
  views,
  type Area,
  type Kit,
  type MenuSpec,
} from './personal';
import { useLook } from './settings';
import { fitWindow } from './windows';
import type { Box, Size } from '@/desk/layout';
import s from './ToolBuilder.module.css';
import h from '@/components/Header.module.css';
import { Select } from '@/components/FormControls';

type Destination = Area | 'Remove';
type Send = (id: string, target: Destination, index: number, from?: Area) => void;
/** Shared by the direct editor and the settings draft. No HTML drag payload
 * or external drop: pointer, pen & touch all use the same insertion mark. */
function drag(e: PointerEvent, id: string, title: string, send: Send, source?: Area) {
  if (e.button !== 0) return;
  let highlight: HTMLElement | undefined;
  const ghost = document.createElement('div');
  ghost.className = s.ghost;
  ghost.textContent = title;
  const clean = () => {
    ghost.remove();
    highlight?.removeAttribute('data-insert-tool');
  };
  function hit(ev: globalThis.PointerEvent) {
    const el = document.elementFromPoint(ev.clientX, ev.clientY),
      zone = el?.closest<HTMLElement>('[data-place-tools]'),
      slot = el?.closest<HTMLElement>('[data-slot-tool]');
    highlight?.removeAttribute('data-insert-tool');
    highlight = slot ?? zone ?? undefined;
    if (!zone) return;
    const place = zone.dataset.placeTools as Destination;
    let to = slot ? Number(slot.dataset.slotTool) : 100;
    if (slot && zone.contains(slot)) {
      const r = slot.getBoundingClientRect();
      const after = zone.dataset.rowTools ? ev.clientX > r.x + r.width / 2 : ev.clientY > r.y + r.height / 2;
      if (after) to++;
      slot.dataset.insertTool = after ? 'after' : 'before';
    } else zone.dataset.insertTool = 'in';
    return { place, to };
  }
  gesture(
    e.nativeEvent,
    (_x, _y, ev, first) => {
      if (first) document.body.append(ghost);
      ghost.style.left = Math.min(innerWidth - 166, ev.clientX + 9) + 'px';
      ghost.style.top = Math.min(innerHeight - 35, ev.clientY + 12) + 'px';
      hit(ev);
    },
    (moved, ev) => {
      if (!moved) return;
      const drop = hit(ev);
      clean();
      if (drop) send(id, drop.place, drop.to, source);
    },
    'grabbing',
    5,
    clean
  );
}
function list(k: Kit, area: Area, stage: Stage) {
  return area === 'Header'
    ? headerFor(k, stage)
    : area === 'Toolbox'
      ? k.shelf
      : area === 'Views'
        ? k.views
        : k.rooms;
}
function changeBar(k: Kit, area: Area, stage: Stage, items: string[]) {
  if (area === 'Header')
    return {
      ...k,
      headers: {
        ...k.headers,
        [k.headers[stage] || (stage === 'Edit' && !k.headers.Global) ? stage : 'Global']: items,
      },
    };
  if (area === 'Toolbox') return { ...k, shelf: items, visible: true };
  return { ...k, [area === 'Views' ? 'views' : 'rooms']: items };
}
function place(k: Kit, stage: Stage, apply: (k: Kit) => void): Send {
  return (id, target, to, from) => {
    if (!Object.hasOwn(tools, id) || target === 'Menus') return;
    if (target === 'Remove') {
      if (from === 'Header' || from === 'Toolbox')
        apply(
          changeBar(
            k,
            from,
            stage,
            list(k, from, stage).filter((t) => t !== id)
          )
        );
      return;
    }
    if ((target === 'Views' && !views.includes(id)) || (target === 'Rooms' && !roomList.includes(id))) return;
    const seq = list(k, target, stage),
      old = seq.indexOf(id);
    if (old < 0 && seq.length >= (target === 'Header' ? 24 : 40))
      return say('Remove another tool to make room', 'Info');
    const next = changeBar(k, target, stage, reorder(seq, id, old >= 0 && old < to ? to - 1 : to));
    apply(next);
  };
}
export function HeaderTools({ children }: { children: React.ReactNode }) {
  const k = useKit(),
    stage = usePanes((s) => s.stage),
    editing = useTools((s) => s.editing);
  const custom = !!k.headers[stage] || !!k.headers.Global || editing;
  const ids = headerFor(k, stage);
  const move = place(k, stage, previewKit);
  if (!custom)
    return (
      <nav className={h.quick} aria-label="Quick tools">
        {children}
      </nav>
    );
  return (
    <nav
      aria-label="Quick tools"
      data-place-tools="Header"
      data-row-tools="yes"
      data-customizing={editing || undefined}
      className={cx(h.quick, s.header)}
    >
      {ids.map((id, i) => (
        <Tool key={id} id={id} k={k} index={i} move={move} area="Header" editing={editing} />
      ))}
      {editing && !ids.length && <span>Drop tools</span>}
    </nav>
  );
}
function Tool({
  id,
  index,
  k,
  area,
  move,
  editing,
}: {
  id: string;
  index: number;
  k: Kit;
  area: Area;
  move: Send;
  editing: boolean;
}) {
  const [, icon, act, arg, key] = tools[id],
    title = barLabel(k, id),
    style = useLook().shelfStyle;
  const label = area === 'Toolbox' && style !== 'Icons';
  return (
    <button
      type="button"
      {...(editing ? {} : cmd(act, arg))}
      {...tip(title + (editing ? '|Drag to reorder' : key ? '|' + key : ''))}
      className="btn"
      data-command-tool={id}
      data-slot-tool={index}
      onKeyDown={(e) => {
        if (editing && ['ArrowLeft', 'ArrowRight', 'Delete'].includes(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          move(id, e.key === 'Delete' ? 'Remove' : area, index + (e.key === 'ArrowLeft' ? -1 : 2), area);
        }
      }}
      onPointerDown={(e) => {
        if (editing) drag(e, id, title, move, area);
      }}
    >
      {(!label || style !== 'Text') && <Icon name={icon} size={16} />}
      {label && <span>{title}</span>}
    </button>
  );
}
function useScreen() {
  const [size, set] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => {
    const measure = () => set({ w: innerWidth, h: innerHeight });
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return size;
}
function slide(e: PointerEvent, b: Box, min: Size, set: (b: Box) => void, resize = false) {
  if (e.button !== 0 || (e.target as Element).closest('button')) return;
  e.preventDefault();
  gesture(
    e.nativeEvent,
    (dx, dy) => {
      const rect = resize ? { ...b, w: b.w + dx, h: b.h + dy } : { ...b, x: b.x + dx, y: b.y + dy };
      set(fitWindow(rect, { w: innerWidth, h: innerHeight }, min, 5));
    },
    () => {},
    resize ? 'nwse-resize' : 'grabbing',
    2,
    () => set(b)
  );
}
function ToolBox() {
  const k = useKit(),
    stage = usePanes((s) => s.stage),
    editing = useTools((s) => s.editing),
    screen = useScreen();
  const min = { w: 155, h: 79 };
  const [small, fold] = useState(false);
  if (!k.visible && !editing) return null;
  const b = fitWindow(k.box, screen, min, 5);
  const set = (x: Kit) => (editing ? previewKit(x) : commitKit(x));
  const update = (box: Box) => set({ ...k, box });
  return (
    <aside
      className={cx(s.panel, s.toolbox)}
      data-quick-tools=""
      aria-label="Floating toolbox"
      style={{ left: b.x, top: b.y, width: b.w, height: small && !editing ? 34 : b.h }}
    >
      <div className={s.handle} onPointerDown={(e) => slide(e, b, min, update)}>
        <Icon name="GripVertical" size={14} />
        <strong>Toolbox</strong>
        {!editing && (
          <>
            <button type="button" {...tip('Customize toolbox')} data-act="personalize">
              <Icon name="Wrench" size={14} />
            </button>
            <button
              type="button"
              {...tip(small ? 'Expand toolbox' : 'Collapse toolbox')}
              onClick={() => fold(!small)}
            >
              <Icon name={small ? 'ChevronDown' : 'Minus'} size={14} />
            </button>
          </>
        )}
        <button
          type="button"
          {...tip(editing ? 'Keep toolbox visible' : 'Hide toolbox')}
          aria-pressed={editing ? k.visible : undefined}
          onClick={() => set({ ...k, visible: editing ? !k.visible : false })}
        >
          <Icon name={editing ? 'Pin' : 'X'} size={14} />
        </button>
      </div>
      {(!small || editing) && (
        <>
          <div
            className={s.tray}
            data-place-tools="Toolbox"
            data-row-tools="yes"
            data-customizing={editing || undefined}
          >
            {k.shelf.map((id, i) => (
              <Tool
                key={id}
                id={id}
                index={i}
                k={k}
                area="Toolbox"
                move={place(k, stage, set)}
                editing={editing}
              />
            ))}
            {!k.shelf.length && <small>{editing ? 'Drop tools here' : 'Use Customize to add tools'}</small>}
          </div>
          <div className={s.size} onPointerDown={(e) => slide(e, b, min, update, true)} />
        </>
      )}
    </aside>
  );
}
export function ToolBuilder({
  value: k,
  change,
  compact = false,
}: {
  value: Kit;
  change: (v: Kit) => void;
  compact?: boolean;
}) {
  const [area, choose] = useState<Area>('Header'),
    [menu, pick] = useState('Main'),
    [filter, search] = useState(''),
    [rename, edit] = useState('');
  const stage = usePanes((t) => t.stage);
  const entries = mainMenu(menu),
    rows = menuList(k, menu, entries);
  const spec = k.menus[menu] ?? { order: [], hidden: [], labels: {} };
  const ids = area === 'Menus' ? rows.map((r) => r.id) : list(k, area, stage);
  const locked = area === 'Views' || area === 'Rooms';
  const specific = !!k.headers[stage] || (stage === 'Edit' && !k.headers.Global);
  const asMenu = (diff: Partial<MenuSpec>) =>
    change({ ...k, menus: { ...k.menus, [menu]: { ...spec, ...diff } } });
  const order = (id: string, to: number) => {
    const next = reorder(ids, id, to);
    if (area === 'Menus') asMenu({ order: next });
    else change(changeBar(k, area, stage, next));
  };
  const send: Send = (id, target, to, from) => {
    if (target === 'Menus' && area === 'Menus') {
      const item = from === 'Menus' ? id : '@' + id;
      const old = ids.indexOf(item);
      asMenu({
        order: reorder(ids, item, old >= 0 && old < to ? to - 1 : to),
        hidden: spec.hidden.filter((x) => x !== item),
      });
    } else if (target === 'Remove' && from === 'Menus' && area === 'Menus') remove(id);
    else place(k, stage, change)(id, target, to, from);
  };
  function remove(id: string) {
    if (area === 'Menus') {
      if (id.startsWith('@')) asMenu({ order: ids.filter((x) => x !== id) });
      else
        asMenu({
          hidden: spec.hidden.includes(id) ? spec.hidden.filter((x) => x !== id) : [...spec.hidden, id],
        });
    } else send(id, 'Remove', 0, area);
  }
  function reset() {
    if (area === 'Menus') {
      const menus = { ...k.menus };
      delete menus[menu];
      change({ ...k, menus });
    } else if (area === 'Header') {
      const headers = { ...k.headers };
      delete headers[specific ? stage : 'Global'];
      change({ ...k, headers });
    } else if (area === 'Toolbox')
      change({ ...k, shelf: cleanKit().shelf, visible: false, box: cleanKit().box });
    else change(changeBar(k, area, stage, area === 'Views' ? views : roomList));
  }
  const options = Object.keys(tools).filter((key) =>
    tools[key][0].toLowerCase().includes(filter.trim().toLowerCase())
  );
  return (
    <section className={s.builder} data-kit-editor="" data-small={compact || undefined}>
      <div className={s.tabs}>
        {areas.map((a) => (
          <button
            type="button"
            key={a}
            aria-pressed={a === area}
            data-edit-tools={a}
            onClick={() => {
              choose(a);
              edit('');
              search('');
            }}
          >
            {a}
          </button>
        ))}
      </div>
      <div className={s.strip}>
        {area === 'Menus' ? (
          <Select
            className={s.fieldSelect}
            ariaLabel="Menu to customize"
            value={menu}
            onChange={(v) => {
              pick(v);
              edit('');
            }}
            options={menuNames.map((n) => ({ value: n, label: n }))}
          />
        ) : area === 'Header' ? (
          <button
            type="button"
            aria-pressed={specific}
            {...tip('Use a toolbar just for ' + stage)}
            onClick={() => {
              const headers = { ...k.headers };
              if (specific) {
                delete headers[stage];
                if (stage === 'Edit' && !headers.Global) headers.Global = headerFor(k, 'Animation');
              } else headers[stage] = ids;
              change({ ...k, headers });
            }}
          >
            <Icon name={specific ? 'Check' : 'Square'} size={13} />
            {stage} only
          </button>
        ) : area === 'Toolbox' ? (
          <button
            type="button"
            aria-pressed={k.visible}
            onClick={() => change({ ...k, visible: !k.visible })}
          >
            <Icon name={k.visible ? 'Eye' : 'EyeOff'} size={14} />
            Show toolbox
          </button>
        ) : (
          <small>Reorder {area.toLowerCase()}</small>
        )}
        <button type="button" {...tip('Reset ' + (area === 'Menus' ? menu + ' menu' : area))} onClick={reset}>
          <Icon name="RotateCcw" size={13} />
          Reset
        </button>
      </div>
      <div className={s.columns} data-wide={locked || undefined}>
        <div className={s.manage}>
          <div className={s.rows} data-place-tools={area}>
            {!ids.length && <span className="empty">Drop tools here</span>}
            {ids.map((id, i) => {
              const row = area === 'Menus' ? rows[i] : undefined,
                title = row?.label ?? barLabel(k, id),
                added = id.startsWith('@');
              return (
                <div
                  key={id}
                  className={s.item}
                  data-slot-tool={i}
                  data-row-id={id}
                  data-off={row?.hidden || undefined}
                >
                  <button
                    type="button"
                    className={s.grip}
                    {...tip('Move ' + title)}
                    onPointerDown={(e) => drag(e, id, title, send, area)}
                    onKeyDown={(e) => {
                      if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
                        e.preventDefault();
                        e.stopPropagation();
                        order(id, i + (e.key === 'ArrowDown' ? 1 : -1));
                      }
                    }}
                  >
                    <Icon name="GripVertical" size={14} />
                  </button>
                  <Icon name={row?.icon ?? tools[id][1]} size={14} />
                  {rename === id ? (
                    <input
                      autoFocus
                      aria-label="Command label"
                      maxLength={40}
                      defaultValue={title}
                      onBlur={(e) => {
                        const label = e.target.value.trim().slice(0, 40);
                        if (row) asMenu({ labels: { ...spec.labels, [id]: label } });
                        else change({ ...k, labels: { ...k.labels, [id]: label } });
                        edit('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.currentTarget.blur();
                        }
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          e.currentTarget.value = title;
                          e.currentTarget.blur();
                        }
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      title={title}
                      className={s.label}
                      disabled={locked}
                      aria-label={'Rename command ' + title}
                      onClick={() => edit(id)}
                    >
                      {title}
                    </button>
                  )}
                  <button
                    type="button"
                    {...tip('Move ' + title + ' up')}
                    disabled={!i}
                    onClick={() => order(id, i - 1)}
                  >
                    <Icon name="ChevronUp" size={13} />
                  </button>
                  <button
                    type="button"
                    {...tip('Move ' + title + ' down')}
                    disabled={i === ids.length - 1}
                    onClick={() => order(id, i + 1)}
                  >
                    <Icon name="ChevronDown" size={13} />
                  </button>
                  {!locked && (
                    <button
                      type="button"
                      {...tip((!row || added ? 'Remove ' : row.hidden ? 'Show ' : 'Hide ') + title)}
                      onClick={() => remove(id)}
                    >
                      <Icon name={!row || added ? 'X' : row.hidden ? 'EyeOff' : 'Eye'} size={13} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {!locked && (
            <div data-place-tools="Remove" className={s.remove}>
              <Icon name="Trash2" size={13} />
              Drag here to remove
            </div>
          )}
        </div>
        {!locked && (
          <div className={s.pool}>
            <input
              type="search"
              aria-label="Find toolbar command"
              value={filter}
              placeholder="Find tools…"
              onChange={(e) => search(e.target.value)}
            />
            <div>
              {!options.length && <small>No matching tools</small>}
              {options.map((id) => {
                const title = tools[id][0],
                  used = ids.includes(area === 'Menus' ? '@' + id : id);
                return (
                  <button
                    type="button"
                    key={id}
                    data-supply={id}
                    aria-label={'Add ' + title + ' to ' + (area === 'Menus' ? menu : area)}
                    aria-pressed={used}
                    onPointerDown={(e) => drag(e, id, title, send)}
                    onClick={() => {
                      if (!swallowed && !used) send(id, area, 100);
                    }}
                  >
                    <Icon name={tools[id][1]} size={15} />
                    <span>{title}</span>
                    <Icon name={used ? 'Check' : 'Plus'} size={13} />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
function EditTools() {
  const screen = useScreen(),
    k = useKit(),
    min = { w: 327, h: 330 };
  const [box, move] = useState({ x: innerWidth - 482, y: 75, w: 451, h: Math.min(575, innerHeight - 100) });
  const b = fitWindow(box, screen, min, 7);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !overlays().dialog &&
        !overlays().menu &&
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        e.stopPropagation();
        stopCustom();
      }
    }
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  const finish = () => {
    const saved = commitKit(kit());
    say(saved ? 'Workspace tools saved' : 'Tools applied for this session', 'Check');
  };
  return (
    <aside
      className={cx(s.panel, s.edit)}
      aria-label="Customize workspace"
      data-personalize=""
      style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
    >
      <div className={s.handle} onPointerDown={(e) => slide(e, b, min, move)}>
        <Icon name="GripVertical" size={14} />
        <strong>Customize workspace</strong>
        <button type="button" {...tip('Cancel customization')} onClick={stopCustom}>
          <Icon name="X" />
        </button>
      </div>
      <p>Drag commands to the header or toolbox. Click a name to rename it.</p>
      <ToolBuilder value={k} change={previewKit} compact />
      <div className={s.end}>
        <button
          className="button"
          type="button"
          onClick={() => {
            finish();
            run('profiles');
          }}
        >
          <Icon name="CircleUserRound" size={14} />
          Profiles
        </button>
        <span className="flex" />
        <button className="button" type="button" onClick={stopCustom}>
          Cancel
        </button>
        <button className="button primary" type="button" onClick={finish}>
          Done
        </button>
      </div>
      <div className={s.size} onPointerDown={(e) => slide(e, b, min, move, true)} />
    </aside>
  );
}
export function PersonalTools() {
  const editing = useTools((s) => s.editing);
  return (
    <>
      <ToolBox />
      {editing && <EditTools />}
    </>
  );
}
