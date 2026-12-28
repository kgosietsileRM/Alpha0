import { useKit } from '@/studio/personal';
import { DockButton, TimelineButton } from '@/studio/HeaderDocks';
import hs from '@/components/Header.module.css';
import { run } from '@/commands/registry';
import { settings } from '@/studio/settings';
import { showManager } from '@/studio/Workbench';
import { proof, useProof } from './proof';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { Btn, Icon, cx, tip } from '@/components/controls';
import { desk, useDesk, rooms, type Room } from '@/reel/desk';
import { gesture } from '@/app/gesture';
import { editor, patchUI, readUI, useEditor } from '@/state/editor';
import { paintPreview, sceneSize } from '@/engine/compositor';
import { clock } from '@/state/access';
import { say, overlays } from '@/app/overlays';
import { clamp } from '@/model/math';
import { useLayout, editLayout, loadLayout, saveLayout, resetPanels, raise, pref } from './prefs';
import {
  panels,
  profiles,
  choices,
  arrange,
  asPosition,
  bounded,
  dropTarget,
  docks,
  docked,
  standardFloat,
  type Box,
  type Size,
  type Dock,
  type Panel,
  type Place,
  type RoomLayout,
} from './layout';
import a from './Shell.module.css';
import s from '@/reel/Desk.module.css';
import { TextInput } from '@/components/FormControls';

interface Drop {
  p: Panel;
  zone: Place;
  box: Box;
}
interface Work {
  tab: Room;
  l: RoomLayout;
  size: Size;
  frame: ReturnType<typeof arrange>;
  show: (p: Panel) => void;
  move: (p: Panel, d: Place, box?: Box) => void;
  maximize: (p: Panel) => void;
  configure: (data: Partial<RoomLayout>) => void;
  beginDrag: (e: PointerEvent, p: Panel, resize?: boolean) => void;
  menu: (el: HTMLElement, p: Panel) => void;
  hideMobile: () => void;
  dragging?: Drop;
  menuOpen?: Panel;
}
const Context = createContext<Work | null>(null);
export function useWork() {
  return useContext(Context)!;
}
export function useNarrow() {
  return !!useContext(Context)?.frame.mobile;
}
export function Q({
  icon,
  label,
  onClick,
  active,
  children,
  disabled,
  size = 15,
}: {
  icon?: string;
  label: string;
  onClick: () => void;
  active?: boolean;
  children?: ReactNode;
  disabled?: boolean;
  size?: number;
}) {
  return (
    <button
      type="button"
      className={a.tool}
      {...tip(label)}
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
    >
      {icon && <Icon name={icon} size={size} />}
      {children}
    </button>
  );
}
function restore() {
  proof({ full: false });
  pref({ focus: undefined });
  if (readUI().uiMode === 'time') patchUI({ uiMode: 'studio' });
}
function Playing() {
  const time = useEditor((st) => clock(st.ui.frame, st.project.scenes[st.ui.scene]));
  const playing = useEditor((st) => st.playing);
  return (
    <div className={a.playing}>
      <Btn act="goto" label="Edit timecode">
        <b>{time}</b>
      </Btn>
      <Btn act="step" value="-1" icon="StepBack" label="Previous frame" />
      <Btn
        act="play"
        label={playing ? 'Pause editing preview' : 'Play editing preview'}
        icon={playing ? 'Pause' : 'Play'}
      />
      <Btn act="step" value="1" icon="StepForward" label="Next frame" />
    </div>
  );
}
function Layouts({ close }: { close: () => void }) {
  const { tab, frame, show, l, configure } = useWork();
  const { local, saved, name } = useLayout();
  const [label, change] = useState(''),
    [editing, pick] = useState('');
  const value = label.trim();
  const exists = saved.some((r) => r.label === value);
  const full = !exists && saved.length >= 18;
  // A scripts-only iframe disallows native form submissions, even for a local save.
  const save = () => {
    if (!value || (!editing && full)) return;
    if (editing) {
      if (exists && editing !== value) return say('Choose another name');
      pref({
        saved: saved.map((p) => (p.label === editing ? { ...p, label: value } : p)),
        name: name === editing ? value : name,
      });
      close();
      return;
    }
    saveLayout(value, tab);
    say(
      useLayout.getState().local ? 'Layout saved on this device' : 'Layout saved for this session',
      'PanelsTopLeft'
    );
    close();
  };
  return (
    <div className={a.layouts} data-layout-manager="">
      <div className={a.legend}>
        Panels <span>{tab}</span>
      </div>
      <div className={a.pList}>
        {(frame.mobile ? frame.phoneTabs : choices(tab)).map((id) => (
          <Q
            key={id}
            icon={panels[id][1]}
            label={'Show ' + panels[id][0]}
            active={!!frame.get(id)}
            onClick={() => {
              show(id);
              close();
            }}
          >
            {panels[id][0]}
          </Q>
        ))}
      </div>
      {tab !== 'Cut' && (
        <Q
          icon="PanelBottom"
          label="Toggle timeline detail"
          onClick={() => {
            configure({ expanded: !l.expanded });
            close();
          }}
        >
          {l.expanded ? 'Compact timeline' : 'Expand timeline'}
        </Q>
      )}
      <div className={a.legend}>
        Saved layouts <span>{local ? 'On this device' : 'Session only'}</span>
      </div>
      <div className={a.saveLayout} role="group" aria-label="Save named layout">
        <TextInput
          maxLength={42}
          placeholder="Name this layout"
          ariaLabel="Layout name"
          value={label}
          onChange={change}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            e.stopPropagation();
            save();
          }}
        />
        <button type="button" disabled={!value || (!editing && full)} onClick={save}>
          {editing ? 'Rename' : exists ? 'Update' : 'Save'}
        </button>
      </div>
      {full && <small>18 layouts saved. Delete one or update an existing name.</small>}
      {saved.map((p) => (
        <div className={a.slot} key={p.label}>
          <Q
            icon={name === p.label ? 'Check' : 'LayoutTemplate'}
            label={'Load layout ' + p.label}
            onClick={() => {
              loadLayout(p);
              desk({ tab: Object.hasOwn(rooms, p.tab) ? p.tab : 'Cut' });
              restore();
              close();
            }}
          >
            <span>{p.label}</span>
            <em>{p.tab}</em>
          </Q>
          <Q
            icon="Copy"
            label={'Duplicate layout ' + p.label}
            disabled={saved.length >= 18}
            onClick={() => {
              let i = 2;
              while (saved.some((t) => t.label === p.label.slice(0, 38) + ' ' + i)) i++;
              pref({ saved: [...saved, { ...p, label: p.label.slice(0, 38) + ' ' + i }] });
            }}
          />
          <Q
            icon="Pencil"
            label={'Rename layout ' + p.label}
            onClick={() => {
              change(p.label);
              pick(p.label);
              document.querySelector<HTMLInputElement>('[aria-label="Layout name"]')?.select();
            }}
          />
          <Q
            label={'Delete layout ' + p.label}
            icon="Trash2"
            onClick={() => {
              pref({ saved: saved.filter((v) => v !== p), name: name === p.label ? '' : name });
            }}
          />
        </div>
      ))}
      <hr />
      <Q
        label="Customize workspace"
        icon="Wrench"
        onClick={() => {
          close();
          run('personalize');
        }}
      >
        Customize workspace…
      </Q>
      <Q
        label="Settings and profiles"
        icon="CircleUserRound"
        onClick={() => {
          close();
          run('profiles');
        }}
      >
        Settings & profiles…
      </Q>
      <Q
        label="Manage all workspaces"
        icon="PanelsTopLeft"
        onClick={() => {
          close();
          showManager();
        }}
      >
        Manage workspaces…
      </Q>
      <Q
        icon="RotateCcw"
        label="Reset current layout"
        onClick={() => {
          resetPanels(tab);
          restore();
          close();
        }}
      >
        Reset {tab} layout
      </Q>
      <Q
        icon="ListRestart"
        label="Reset panels in all rooms"
        onClick={() => {
          resetPanels();
          restore();
          close();
        }}
      >
        Reset all rooms
      </Q>
    </div>
  );
}
function changeRoom(name: Room) {
  restore();
  pref({ phone: undefined });
  desk({ tab: name });
}
function RoomTabs({ tab, roomOrder }: { tab: Room; roomOrder: string[] }) {
  const names = roomOrder as Room[];
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <nav className={a.roomTabs} aria-label="Edit workspace" data-edit-room-tabs="">
      <div className={a.roomTabList} role="tablist" aria-label="Edit room">
        {names.map((name, index) => (
          <button
            key={name}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            className={a.roomTab}
            data-room={name}
            data-room-tab=""
            {...tip(name)}
            aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => changeRoom(name)}
            onKeyDown={(event) => {
              const key = event.key;
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
              event.preventDefault();
              event.stopPropagation();
              const next =
                key === 'Home'
                  ? 0
                  : key === 'End'
                    ? names.length - 1
                    : (index + (key === 'ArrowRight' ? 1 : -1) + names.length) % names.length;
              const nextRoom = names[next];
              if (nextRoom) {
                changeRoom(nextRoom);
                tabRefs.current[next]?.focus();
              }
            }}
          >
            <Icon name={name === 'Mixer' ? 'SlidersVertical' : rooms[name]} size={16} />
          </button>
        ))}
      </div>
    </nav>
  );
}
function Bar({ tabs }: { tabs: ReactNode }) {
  const { tab, l, frame, configure, show, hideMobile } = useWork();
  const { mobile, focus } = frame;
  const [header, place] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    place(document.getElementById('dock-switcher'));
  }, []);
  const [open, toggle] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const name = useLayout((s) => s.name);
  const roomOrder = useKit().rooms;
  useEffect(() => {
    if (!open) return;
    const click = (e: globalThis.PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) toggle(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        toggle(false);
        ref.current?.querySelector<HTMLButtonElement>('[data-layout]')?.focus();
      }
    };
    document.addEventListener('pointerdown', click, true);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', click, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);
  return (
    <div
      id="modebar"
      className={a.bar}
      data-above={frame.navY > frame.area * 0.48}
      style={{ top: frame.navY }}
    >
      <div className={a.views}>
        {tabs}
        {mobile && <RoomTabs tab={tab} roomOrder={roomOrder} />}
      </div>
      {!mobile && (
        <nav className={a.rooms} aria-label="Edit workspace">
          {(roomOrder as Room[]).map((name) => (
            <button
              key={name}
              type="button"
              data-room={name}
              {...tip(name)}
              aria-pressed={tab === name}
              onClick={() => changeRoom(name)}
            >
              <Icon name={name === 'Mixer' ? 'SlidersVertical' : rooms[name]} size={16} />
              <span>{name}</span>
            </button>
          ))}
        </nav>
      )}
      {(focus || (mobile && tab === 'Cut')) && (
        <div className={a.controls}>
          {focus && !mobile && <Playing />}
          {focus && <Q icon="Minimize2" label="Restore workspace" onClick={restore} />}
          {mobile && tab === 'Cut' && (
            <Btn
              act="timeline-options"
              icon="Settings2"
              label="Timeline options"
              size={17}
              className={a.headerTimelineOptions}
              aria-haspopup="menu"
              data-cut-timeline-options=""
            />
          )}
        </div>
      )}
      {header &&
        createPortal(
          <div ref={ref} className={hs.switcher}>
            <TimelineButton timeline edit />
            <div className={hs.segment}>
              {docks.map((d) => {
                const ids = mobile
                  ? profiles[tab][d].filter((p) => frame.phoneTabs.includes(p))
                  : docked(tab, l, d);
                const active = mobile
                  ? !!ids.find((p) => frame.get(p))
                  : focus
                    ? ids.includes(focus)
                    : !!frame[d];
                return (
                  <DockButton
                    key={d}
                    side={d}
                    active={active}
                    disabled={!ids.length}
                    onClick={() => {
                      toggle(false);
                      restore();
                      if (mobile) {
                        if (active) hideMobile();
                        else show(ids[0]);
                      } else configure({ hide: { ...l.hide, [d]: active } });
                    }}
                  />
                );
              })}
            </div>
            <button
              type="button"
              data-layout=""
              className={hs.layouts}
              {...tip('Edit layouts')}
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={() => toggle(!open)}
            >
              <Icon name="PanelsTopLeft" size={15} />
              <span>{name || 'Layout'}</span>
              <Icon name="ChevronDown" size={12} />
            </button>
            {open && (
              <div role="dialog" aria-label="Edit layout manager" className={cx(a.layoutPop, hs.roomMenu)}>
                <Layouts close={() => toggle(false)} />
              </div>
            )}
          </div>,
          header
        )}
    </div>
  );
}
function Tab({ p, current }: { p: Panel; current: Panel }) {
  const { show, beginDrag, frame, maximize } = useWork();
  const [title, icon] = panels[p];
  return (
    <button
      type="button"
      className={a.tab}
      data-tab-panel={p}
      {...tip(frame.mobile ? title : title + '|Drag to move · Double-click to maximize')}
      aria-pressed={p === current}
      onPointerDown={(e) => {
        if (!frame.mobile && !frame.focus && p !== 'timeline') beginDrag(e, p);
      }}
      onClick={(e) => {
        if (e.detail === 0 || frame.mobile || p === 'timeline' || !settings().dock) show(p);
      }}
      onDoubleClick={() => maximize(p)}
    >
      <Icon name={icon} size={14} />
      <span>{title}</span>
    </button>
  );
}
export function Pane({
  id,
  children,
  tools,
  tag,
  hideMobileHeader,
}: {
  id: Panel;
  children: ReactNode;
  tools?: ReactNode;
  tag?: string;
  hideMobileHeader?: boolean;
}) {
  const { l, tab, frame, maximize, beginDrag, move, menu, menuOpen, dragging } = useWork();
  const b = frame.get(id),
    zone = l.pos[id]!,
    free = zone === 'float' && !frame.mobile && !frame.focus;
  const showHeader = !(hideMobileHeader && frame.mobile);
  const layer = useLayout((st) => st.top.indexOf(id));
  const list = frame.focus
    ? [id]
    : frame.mobile
      ? frame.phoneTabs
      : zone === 'float'
        ? [id]
        : docked(tab, l, zone);
  const style: CSSProperties = b
    ? { ...asPosition(b), zIndex: free ? 22 + Math.max(0, layer) : frame.focus ? 15 : 2 }
    : {};
  return (
    <section
      data-pane={id}
      data-place={frame.mobile ? 'compact' : zone}
      data-front={!!b}
      data-focus={!!frame.focus}
      hidden={!b}
      style={style}
      className={cx(a.pane, free && a.floater, dragging?.p === id && a.lift)}
      onPointerDownCapture={() => {
        if (free) raise(id);
      }}
      aria-label={panels[id][0] + ' panel'}
    >
      {showHeader && (
        <header className={a.head}>
          <div className={a.tabs} role="group" aria-label="Panel tabs">
            {list.map((p) => (
              <Tab key={p} p={p} current={id} />
            ))}
          </div>
          {!frame.mobile && tag && <small>{tag}</small>}
          <div
            className={a.grab}
            data-drag-panel={id}
            onDoubleClick={() => maximize(id)}
            onPointerDown={(e) => beginDrag(e, id)}
          >
            {!frame.mobile && !frame.focus && id !== 'timeline' && <i />}
          </div>
          <div className={a.panelBtns}>
            {tools}
            {!frame.mobile && !frame.focus && (
              <>
                <button
                  className={a.tool}
                  type="button"
                  {...tip('Dock options · ' + panels[id][0])}
                  data-dock-menu={id}
                  aria-expanded={menuOpen === id}
                  aria-haspopup="dialog"
                  onClick={(e) => menu(e.currentTarget, id)}
                >
                  <Icon name="Ellipsis" size={15} />
                </button>
                {free && (
                  <Q
                    icon="PanelBottomClose"
                    label={'Dock ' + panels[id][0]}
                    onClick={() => move(id, docks.find((d) => profiles[tab][d].includes(id)) ?? 'lower')}
                  />
                )}
              </>
            )}
            {id !== 'timeline' && (
              <Q
                icon={frame.focus ? 'Minimize2' : 'Maximize2'}
                size={14}
                label={frame.focus ? 'Restore ' + panels[id][0] : 'Maximize ' + panels[id][0]}
                onClick={() => maximize(id)}
              />
            )}
          </div>
        </header>
      )}
      <div className={a.body} data-pane-content={id}>
        {children}
      </div>
      {free && (
        <button
          data-resize-panel={id}
          className={a.corner}
          type="button"
          {...tip('Resize floating panel')}
          onPointerDown={(e) => beginDrag(e, id, true)}
        >
          <Icon name="MoveDiagonal" size={12} />
        </button>
      )}
    </section>
  );
}
function Divider({ d }: { d: Dock | 'rail' }) {
  const { size, frame, l, configure, tab } = useWork();
  const side = d === 'left' || d === 'right';
  const mobileLower = d === 'lower' && frame.mobile;
  const verticalLower = mobileLower && frame.sideBySide;
  const vertical = side || verticalLower;
  const b = frame.boxes;
  const box =
    d === 'rail'
      ? { x: 0, y: frame.strip.y - 3, w: size.w, h: 6 }
      : d === 'lower'
        ? verticalLower
          ? { x: b.lower.x - 5, y: 0, w: 10, h: b.lower.h }
          : mobileLower
            ? { x: b.lower.x, y: frame.navY - 5, w: b.lower.w, h: 10 }
            : { x: 0, y: frame.navY - 5, w: b.lower.w, h: 6 }
        : { x: d === 'left' ? frame.left - 5 : size.w - frame.right - 1, y: 0, w: 6, h: b[d].h };
  const reset = () => {
    if (d === 'lower' && mobileLower) configure({ split: profiles[tab].split });
    else if (d === 'lower') patchUI({ split: 0.48 });
    else configure(side ? { [d]: 0 } : d === 'rail' ? { rail: 232 } : { split: profiles[tab].split });
  };
  const adjust = (n: number) => {
    if (d === 'lower') {
      if (mobileLower) {
        configure({
          split: verticalLower
            ? clamp((frame.viewer.w + n) / size.w, 264 / size.w, Math.min(0.72, (size.w - 291) / size.w))
            : clamp((frame.navY + n) / frame.area, 0.23, 0.72),
        });
      } else patchUI({ split: clamp((frame.navY + n) / size.h, 0.23, 0.72) });
      return;
    }
    const delta = d === 'left' ? n : -n;
    configure(
      d === 'rail'
        ? { rail: clamp(frame.strip.h + delta, 96, Math.max(96, size.h * 0.43)) }
        : { [d]: clamp(frame[d] + delta, d === 'left' ? 212 : 243, Math.min(950, size.w * 0.43)) }
    );
  };
  const amount =
    d === 'rail'
      ? frame.strip.h
      : d === 'lower' && verticalLower
        ? frame.viewer.w
        : d === 'lower' && mobileLower
          ? frame.navY
          : frame[d];
  const span = vertical ? size.w : d === 'lower' && mobileLower ? frame.area : size.h;
  return (
    <div
      data-split={d}
      role="separator"
      aria-label={d === 'lower' ? 'Resize edit timeline' : 'Resize ' + d + ' dock'}
      aria-valuenow={Math.round((100 * amount) / span)}
      aria-valuetext={Math.round(amount) + ' pixels'}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      tabIndex={0}
      className={a.split}
      style={asPosition(box)}
      onDoubleClick={reset}
      onKeyDown={(e) => {
        const n = e.key;
        if (n.startsWith('Arrow')) {
          e.preventDefault();
          e.stopPropagation();
          adjust(
            vertical
              ? n === 'ArrowLeft'
                ? -12
                : n === 'ArrowRight'
                  ? 12
                  : 0
              : n === 'ArrowUp'
                ? -12
                : n === 'ArrowDown'
                  ? 12
                  : 0
          );
        }
        if (n === 'Home') {
          e.stopPropagation();
          reset();
        }
      }}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        gesture(
          e.nativeEvent,
          (dx, dy) => adjust(vertical ? dx : dy),
          undefined,
          vertical ? 'ew-resize' : 'ns-resize',
          1,
          () => configure(l)
        );
      }}
    />
  );
}
function DockMenu({ p, x, y, close }: { p: Panel; x: number; y: number; close: () => void }) {
  const { l, move, configure, size, tab } = useWork();
  const d = l.pos[p]!;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [close]);
  return (
    <div
      className={a.shield}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className={a.menu}
        role="dialog"
        aria-label="Panel position"
        style={{ left: clamp(x - 187, 1, size.w - 200), top: clamp(y, 1, size.h - 222) }}
      >
        <div className={a.legend}>{panels[p][0]}</div>
        {([...docks, 'float'] as Place[]).map((z, i) => (
          <Q
            key={z}
            icon={['PanelLeft', 'PanelRight', 'PanelBottom', 'PictureInPicture2'][i]}
            label={['Dock left', 'Dock right', 'Dock below', 'Float panel'][i]}
            disabled={!settings().dock || p === 'timeline'}
            active={d === z}
            onClick={() => {
              move(p, z);
              close();
            }}
          >
            {['Dock left', 'Dock right', 'Dock below', 'Float panel'][i]}
          </Q>
        ))}
        <Q
          icon="RotateCcw"
          label="Reset panel"
          onClick={() => {
            move(p, docks.find((k) => profiles[tab][k].includes(p)) ?? 'lower');
            configure({ free: { ...l.free, [p]: undefined } });
            close();
          }}
        >
          Reset panel
        </Q>
        {d !== 'float' && (
          <Q
            icon="Minus"
            label="Collapse dock"
            onClick={() => {
              configure({ hide: { ...l.hide, [d]: true } });
              close();
            }}
          >
            Collapse dock
          </Q>
        )}
      </div>
    </div>
  );
}
function Ghost({ drop }: { drop: Drop }) {
  const { size } = useWork();
  return (
    <div className={a.zones}>
      {docks.map((d) => (
        <div key={d} data-zone={d} data-over={drop.zone === d}>
          <Icon name={d === 'left' ? 'PanelLeft' : d === 'right' ? 'PanelRight' : 'PanelBottom'} />
          Dock {d === 'lower' ? 'below' : d}
        </div>
      ))}
      {drop.zone === 'float' && (
        <div style={asPosition(bounded(drop.box, size))} data-over="true">
          <Icon name="PictureInPicture2" />
          Float · {panels[drop.p][0]}
        </div>
      )}
    </div>
  );
}
export function Shell({
  tabs,
  children,
  rail,
  viewer,
}: {
  tabs: ReactNode;
  children: ReactNode;
  rail: ReactNode;
  viewer: ReactNode;
}) {
  const tab = useDesk((st) => st.tab),
    l = useLayout((st) => st.rooms[tab]),
    focus = useLayout((st) => st.focus),
    phone = useLayout((st) => st.phone);
  const split = useEditor((st) => st.ui.split);
  const [height, setHeight] = useState(44);
  const [collapsed, collapse] = useState(false);
  const large = useEditor((st) => st.ui.uiMode === 'time');
  const area = useRef<HTMLDivElement>(null);
  const [size, resize] = useState<Size>(() => ({ w: innerWidth, h: Math.max(200, innerHeight - 90) }));
  const [drop, drag] = useState<Drop>();
  const [actions, pop] = useState<{ p: Panel; x: number; y: number }>();
  const frame = useMemo(
    () =>
      arrange(
        tab,
        l,
        size,
        focus && choices(tab).includes(focus) ? focus : undefined,
        phone,
        large,
        height,
        split,
        collapsed
      ),
    [tab, l, size, focus, phone, large, height, split, collapsed]
  );
  const full = useProof((st) => st.full);
  const { mobile, strip } = frame;
  useEffect(() => {
    if (!mobile || phone) collapse(false);
  }, [mobile, phone]);
  const v = full ? { x: 0, y: 0, ...size } : frame.viewer;
  const right = Math.max(0, size.w - v.w - v.x);
  useLayoutEffect(() => {
    const el = area.current!;
    const measure = () => {
      setHeight(document.getElementById('modebar')?.offsetHeight ?? 44);
      if (el.clientWidth > 0 && el.clientHeight > 0) resize({ w: el.clientWidth, h: el.clientHeight });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      proof({ full: false });
      pref({ focus: undefined, phone: undefined });
      requestAnimationFrame(() => {
        if (editor().ready && document.getElementById('stage')) {
          sceneSize();
          paintPreview(true);
        }
      });
    };
  }, []);
  useLayoutEffect(() => {
    const root = document.getElementById('studio')!;
    root.style.setProperty('--vy', v.y + 'px');
    root.style.setProperty('--vl', v.x + 'px');
    root.style.setProperty('--vr', right + 'px');
    root.style.setProperty('--vh', v.h + 'px');
    const raf = requestAnimationFrame(() => {
      if (editor().ready) {
        sceneSize();
        paintPreview(true);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [v.x, v.y, v.h, v.w, right, large]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !overlays().dialog &&
        !overlays().menu &&
        !drop &&
        !actions &&
        !(
          e.target instanceof Element && e.target.closest('[data-material-studio], [data-viewport-divider]')
        ) &&
        !document.querySelector('[data-layout-manager], [data-recording-active]') &&
        (frame.focus || full)
      ) {
        restore();
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [frame.focus, full, drop, actions]);
  useLayoutEffect(() => {
    collapse(false);
    pop(undefined);
    proof({ full: false });
    pref({ focus: undefined, phone: undefined });
  }, [tab]);
  const configure = (v: Partial<RoomLayout>) => editLayout(tab, v);
  function maximize(p: Panel) {
    if (frame.focus) restore();
    else pref({ focus: p });
  }
  function show(id: Panel) {
    collapse(false);
    restore();
    if (mobile) {
      pref({ phone: id });
      return;
    }
    const d = l.pos[id];
    if (!d) return;
    if (d === 'float') return raise(id);
    configure({ hide: { ...l.hide, [d]: false }, active: { ...l.active, [d]: id } });
  }
  function move(p: Panel, d: Place, box?: Box) {
    const result: Partial<RoomLayout> = { pos: { ...l.pos, [p]: d } };
    if (d !== 'float') {
      result.hide = { ...l.hide, [d]: false };
      result.active = { ...l.active, [d]: p };
    } else {
      result.free = {
        ...l.free,
        [p]: bounded(
          box ??
            l.free[p] ??
            standardFloat(p, size, Object.values(l.pos).filter((z) => z === 'float').length),
          size
        ),
      };
      raise(p);
    }
    configure(result);
  }
  function beginDrag(e: PointerEvent, p: Panel, resize = false) {
    if (e.button || frame.focus || mobile || p === 'timeline' || !settings().dock) return;
    const wrap = area.current!.getBoundingClientRect();
    const el = e.currentTarget.closest<HTMLElement>('[data-pane]')!.getBoundingClientRect();
    const dock = l.pos[p];
    const resizing = resize && dock === 'float';
    const old = frame.get(p);
    const initial = old && dock === 'float' ? old : bounded(l.free[p] ?? standardFloat(p, size, 0), size);
    const start = e.clientX - el.left;
    let latest: Drop | undefined;
    gesture(
      e.nativeEvent,
      (dx, dy, ev) => {
        const x = ev.clientX - wrap.left,
          y = ev.clientY - wrap.top;
        const zone = resizing || ev.altKey ? 'float' : dropTarget(x, y, size);
        const box = bounded(
          resizing
            ? { ...initial, w: initial.w + dx, h: initial.h + dy }
            : {
                ...initial,
                x: x - clamp(start, 30, initial.w - 38),
                y: y - clamp(e.clientY - el.top, 4, 32),
              },
          size
        );
        latest = { p, zone, box };
        drag(latest);
      },
      (did) => {
        drag(undefined);
        if (did && latest) move(p, latest.zone, latest.box);
        else if (!resize) show(p);
      },
      resizing ? 'nwse-resize' : 'grabbing',
      5,
      () => drag(undefined)
    );
  }
  const api: Work = {
    tab,
    l,
    size,
    frame,
    configure,
    show,
    move,
    maximize,
    beginDrag,
    menu: (el, p) => {
      const r = el.getBoundingClientRect(),
        b = area.current!.getBoundingClientRect();
      pop({ p, x: r.right - b.left, y: r.bottom - b.top });
    },
    menuOpen: actions?.p,
    hideMobile: () => {
      pref({ phone: undefined });
      collapse(true);
    },
    dragging: drop,
  };
  const monitor = document.getElementById('monitor');
  return (
    <Context.Provider value={api}>
      {!full && <Bar tabs={tabs} />}
      <div
        id="reel"
        data-view={tab}
        data-narrow={mobile}
        data-landscape={frame.sideBySide || undefined}
        data-solo={!!frame.focus}
        data-cinema={full || undefined}
        className={cx(a.space, s.desk)}
        ref={area}
      >
        {children}
        {!frame.focus && docks.map((d) => (frame[d] > 0 ? <Divider key={d} d={d} /> : null))}
        {strip.h > 0 && (
          <>
            <section
              data-adaptive={l.expanded ? 'full' : 'compact'}
              className={a.rail}
              style={asPosition(strip)}
            >
              {rail}
            </section>
            {l.expanded && <Divider d="rail" />}
          </>
        )}
        {drop && !!settings().targets && <Ghost drop={drop} />}
        {actions && <DockMenu {...actions} close={() => pop(undefined)} />}
      </div>
      {monitor && createPortal(viewer, monitor)}
    </Context.Provider>
  );
}
