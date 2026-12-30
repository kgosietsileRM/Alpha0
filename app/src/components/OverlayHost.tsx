import { MenuItem, isBranch } from './MenuItem';
import { run } from '@/commands/registry';
import { foldBranch, type Menu } from '@/app/overlays';
import { StudioWindow } from './StudioWindow';
import { handleCommandClick } from '@/app/interaction';
import { useOverlays, type MenuEntries } from '@/app/overlays';
import { clamp } from '@/model/math';
import { Fragment, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import s from './OverlayHost.module.css';
import { Icon, cmd, cx } from './controls';
import { MobileFileSaveSheet } from '@/engine/MobileFileSaveSheet';

function MenuRows({ items }: { items: MenuEntries }) {
  return items.map((item, index) => {
    if (!item) return null;
    if (typeof item === 'string')
      return item === '-' ? (
        <div className={s.menuLine} key={index} />
      ) : (
        <div key={index} className={s.menuTitle}>
          {item}
        </div>
      );
    const [label, act, icon, key, value, chosen, disabled] = item;
    const branch = isBranch(String(act));
    return (
      <MenuItem
        build={branch ? (row) => run(String(act), String(value ?? ''), row) : undefined}
        key={index}
        role="menuitem"
        type="button"
        className={cx(s.menuRow, !!chosen && 'chosen')}
        {...cmd(String(act), String(value ?? ''))}
        disabled={!!disabled}
      >
        <span className={s.mi}>{!!icon && <Icon name={String(icon)} size={15} />}</span>
        <span className={s.menuTitleText}>{String(label)}</span>
        {chosen ? <Icon name="Check" size={15} /> : key && key !== '›' ? <kbd>{String(key)}</kbd> : null}
      </MenuItem>
    );
  });
}
function rows(menu: Menu) {
  return Array.isArray(menu.items) ? <MenuRows items={menu.items} /> : (menu.items as ReactNode);
}
function Flyout({ menu, level }: { menu: Menu; level: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const row = menu.source as HTMLElement;
  const name =
    row.getAttribute('aria-label') ||
    row.querySelector('span:not(:empty):last-of-type')?.textContent ||
    row.textContent ||
    'Menu';
  useLayoutEffect(() => {
    const el = ref.current!,
      p = row.closest<HTMLElement>('[data-menu-level]')!;
    if (!p || !row.isConnected) {
      foldBranch(level - 1);
      return;
    }
    const anchor = row.getBoundingClientRect(),
      r = p.getBoundingClientRect(),
      w = el.offsetWidth;
    // A one-pixel overlap bridges the menus when travelling diagonally.
    const right = r.right + w <= innerWidth - 5,
      left = r.left - w >= 5;
    const side = p.dataset.side === 'left' && left ? 'left' : right ? 'right' : left ? 'left' : 'stack';
    const x = side === 'right' ? r.right - 1 : side === 'left' ? r.left - w + 1 : r.left;
    el.dataset.side = side;
    if (side === 'stack') p.dataset.covered = '';
    el.style.left = clamp(x, 6, innerWidth - w - 6) + 'px';
    el.style.top =
      clamp(side === 'stack' ? r.top : anchor.top - 6, 6, innerHeight - el.offsetHeight - 6) + 'px';
    row.dataset.opens = side;
    row.setAttribute('aria-expanded', 'true');
    row.setAttribute('aria-controls', el.id);
    return () => {
      row.setAttribute('aria-expanded', 'false');
      row.removeAttribute('aria-controls');
      delete row.dataset.opens;
      delete p.dataset.covered;
    };
  }, [menu, level, row]);
  return (
    <div
      id={'flyout-' + level}
      role="menu"
      aria-label={name}
      data-menu-level={level}
      ref={ref}
      className={cx(s.popover, s.flyout, 'scroll', menu.className)}
      style={{ width: Math.min(menu.width, innerWidth - 12), zIndex: 400 + level }}
      onScroll={() => foldBranch(level)}
    >
      <button
        type="button"
        className={s.up}
        aria-label="Back to parent menu"
        onClick={() => foldBranch(level - 1, true)}
      >
        <Icon name="ChevronLeft" size={15} />
        <span>Back</span>
      </button>
      {rows(menu)}
    </div>
  );
}
function Popover() {
  const branches = useOverlays((s) => s.branches);
  const menu = useOverlays((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const el = ref.current,
      at = menu.source;
    const source = at instanceof HTMLButtonElement ? at : null;
    const expanded = source?.getAttribute('aria-expanded'),
      controls = source?.getAttribute('aria-controls');
    if (source) {
      if (expanded == null) source.setAttribute('aria-expanded', 'true');
      if (controls == null) source.setAttribute('aria-controls', 'popover');
    }
    const r =
      at instanceof HTMLElement
        ? at.getBoundingClientRect()
        : (at ?? { x: innerWidth / 2, y: innerHeight / 2 });
    let y = 'bottom' in r ? Number(r.bottom) : r.y;
    const top = 'top' in r ? Number(r.top) : r.y;
    if (y + el.offsetHeight + 10 > innerHeight && top > el.offsetHeight) y = top - el.offsetHeight - 8;
    el.style.left = clamp(r.x, 6, innerWidth - el.offsetWidth - 6) + 'px';
    el.style.top = clamp(y + 4, 6, innerHeight - el.offsetHeight - 6) + 'px';
    el.scrollTop = 0;
    return () => {
      if (!source) return;
      if (expanded == null) source.removeAttribute('aria-expanded');
      if (controls == null) source.removeAttribute('aria-controls');
    };
  }, [menu]);
  return (
    <div
      id="popover"
      data-menu-level={0}
      onScroll={() => foldBranch(0)}
      role="menu"
      ref={ref}
      className={cx(s.popover, 'scroll', menu?.className)}
      hidden={!menu}
      onClick={handleCommandClick}
      style={{ width: menu ? Math.min(menu.width, innerWidth - 12) : undefined }}
    >
      {menu && <Fragment key={menu.token}>{rows(menu)}</Fragment>}
      {branches.map((child, i) => (
        <Flyout key={child.token} menu={child} level={i + 1} />
      ))}
    </div>
  );
}
function Dialog() {
  const dialog = useOverlays((s) => s.dialog);
  return (
    <div id="modal" className={s.modal} hidden={!dialog} onClick={handleCommandClick}>
      {dialog && <StudioWindow key={dialog.id} dialog={dialog} />}
    </div>
  );
}
function Tooltip() {
  const tip = useOverlays((s) => s.tooltip);
  const ref = useRef<HTMLDivElement>(null);
  const [text, key] = tip?.message.split('|') ?? [];
  useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const el = ref.current,
      r = tip.source.getBoundingClientRect();
    el.style.left =
      clamp(r.left + r.width * 0.5 - el.offsetWidth * 0.5, 5, innerWidth - el.offsetWidth - 5) + 'px';
    el.style.top =
      (r.bottom + el.offsetHeight + 12 > innerHeight ? r.top - el.offsetHeight - 9 : r.bottom + 9) + 'px';
  }, [tip]);
  return (
    <div id="tip" ref={ref} role="tooltip" className={cx(s.tip, text && 'on')}>
      {text}
      {key && <kbd>{key}</kbd>}
    </div>
  );
}
export function OverlayHost() {
  const toast = useOverlays((s) => s.toast);
  // Background inertness is derived from overlay state (and re-synced on
  // mount) rather than set/cleared by a dialog's own effect cleanup, so a
  // skipped cleanup can never strand the whole app inert.
  useEffect(() => {
    const sync = () => {
      const { dialog, mobileFileSave } = useOverlays.getState();
      for (const node of document.querySelectorAll<HTMLElement>(
        '#app,#tool-palette,[data-material-studio],[data-export-panel]'
      ))
        node.inert = !!dialog;
      const modal = document.getElementById('modal');
      if (modal) modal.inert = !!mobileFileSave;
    };
    sync();
    return useOverlays.subscribe(sync);
  }, []);
  return (
    <>
      <div id="marquee" className={s.marquee} />
      <div id="toast" role="status" className={cx(s.toast, !!toast && 'on')}>
        {toast && (
          <>
            <Icon name={toast.icon} />
            <span>{toast.message}</span>
          </>
        )}
      </div>
      <Dialog />
      <Popover />
      <Tooltip />
      <MobileFileSaveSheet />
    </>
  );
}
