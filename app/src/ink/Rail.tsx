import { resolvedKey } from '@/commands/keymap';
import { families, catalog, isArt, type ArtTool, type Family } from '@/art/catalog';
import type { EditorUI } from '@/state/view';
import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { closePop, overlays, pop, useOverlays } from '@/app/overlays';
import { Btn, Icon, cmd } from '@/components/controls';
import { useEditor, useView } from '@/state/editor';
import { Glyph } from './Controls';
import { railTool, sections, tools, type InkGroup, type InkTool } from './tools';
import s from './Rail.module.css';

export type ToolGroup = InkGroup | Family;
type Choice = InkTool | ArtTool;
export function ChoiceGlyph({ id, size }: { id: Choice; size: number }) {
  return isArt(id) ? <Icon name={catalog[id].icon} size={size} /> : <Glyph id={id} size={size} />;
}
export const infoOf = (id: Choice) => (isArt(id) ? catalog[id] : tools[id]);
export function shortcutOf(id: Choice, keys: EditorUI['shortcutMap']) {
  const t = infoOf(id);
  const name =
    id === 'text'
      ? 'Text'
      : id === 'select'
        ? 'Selection'
        : id === 'eraser'
          ? 'Eraser'
          : id === 'hand'
            ? 'Hand'
            : t.label;
  return resolvedKey(keys, name, t.key);
}
function currentOf(group: ToolGroup, ui: EditorUI): Choice {
  if (!('extended' in group)) return railTool(group, ui.inkPicks);
  const value = ui.artPicks[ui.artMode + ':' + group.id];
  return value && isArt(value) && group.ids.includes(value) ? value : group.ids[0];
}
const holdTime = 360;
const menuId = (group: ToolGroup) => 'ink-rail:' + group.id;

function Choices({
  group,
  current,
  trigger,
}: {
  group: ToolGroup;
  current: Choice;
  trigger: HTMLButtonElement;
}) {
  const keys = useEditor((state) => state.ui.shortcutMap);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    list.current?.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus({ preventScroll: true });
    const strip = trigger.closest('nav');
    strip?.addEventListener('scroll', closePop, true);
    window.addEventListener('blur', closePop);
    return () => {
      strip?.removeEventListener('scroll', closePop, true);
      window.removeEventListener('blur', closePop);
    };
  }, [trigger]);

  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(e.currentTarget.querySelectorAll('button'));
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    switch (e.key) {
      case 'ArrowDown':
        items[(i + 1) % items.length].focus();
        break;
      case 'ArrowUp':
        items[(i + items.length - 1) % items.length].focus();
        break;
      case 'Home':
        items[0].focus();
        break;
      case 'End':
        items[items.length - 1].focus();
        break;
      case 'Enter':
      case ' ':
        if (!e.repeat) {
          trigger.focus({ preventScroll: true });
          items[i]?.click();
        }
        break;
      case 'Escape':
      case 'ArrowLeft':
      case 'Tab':
        closePop();
        trigger.focus({ preventScroll: true });
        break;
      default:
        return;
    }
    e.stopPropagation();
    if (e.key !== 'Tab') e.preventDefault();
  }
  return (
    <div ref={list} role="group" aria-label={group.name} data-ink-menu={group.id} onKeyDown={navigate}>
      <div className={s.heading}>
        {group.name}
        <i />
      </div>
      {group.ids.map((id) => {
        const t = infoOf(id),
          key = shortcutOf(id, keys);
        return (
          <button
            key={id}
            type="button"
            role="menuitemradio"
            aria-checked={current === id}
            aria-label={t.label}
            tabIndex={-1}
            className={s.choice}
            {...cmd(isArt(id) ? 'art-tool' : 'ink-tool', id)}
          >
            <ChoiceGlyph id={id} size={18} />
            <span>{t.name}</span>
            {key && <kbd>{key}</kbd>}
            {current === id && <Icon name="Check" size={15} />}
          </button>
        );
      })}
    </div>
  );
}

function showGroup(trigger: HTMLButtonElement, group: ToolGroup, current: Choice, toolbar = false) {
  const r = trigger.getBoundingClientRect();
  const width = Math.min(254, innerWidth - 12);
  const x = toolbar
    ? Math.min(r.left, innerWidth - width - 6)
    : (trigger.closest('nav')?.getBoundingClientRect().right ?? r.right) + 4;
  pop(
    { x, y: toolbar ? r.bottom : r.top - 36 },
    <Choices group={group} current={current} trigger={trigger} />,
    toolbar ? width : Math.min(254, innerWidth - x - 6),
    menuId(group),
    s.menu
  );
}

/** Compact toolbars open on tap; the vertical rail selects on tap and opens on hold.
 * A hold owns the pointer through release: lift on the icon or slide to a choice. */
export function InkGroupButton({ group, openOnClick = false }: { group: ToolGroup; openOnClick?: boolean }) {
  const { active, current, keys } = useView((ui) => ({
    active: ui.tool,
    current: currentOf(group, ui),
    keys: ui.shortcutMap,
  }));
  const id = menuId(group),
    expanded = useOverlays((state) => state.menu?.id === id);
  const cancelHold = useRef<(() => void) | null>(null);
  const skipClick = useRef(false);
  useLayoutEffect(
    () => () => {
      cancelHold.current?.();
      if (overlays().menu?.id === id) closePop();
    },
    [id]
  );

  function down(e: ReactPointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 || !e.isPrimary) return;
    cancelHold.current?.();
    skipClick.current = false;
    const trigger = e.currentTarget,
      { clientX: x, clientY: y, pointerId } = e;
    const controller = new AbortController(),
      { signal } = controller;
    let open = false,
      over: HTMLButtonElement | null = null;
    const timer = window.setTimeout(() => {
      open = skipClick.current = true;
      showGroup(trigger, group, current, openOnClick);
    }, holdTime);
    function stop() {
      controller.abort();
      clearTimeout(timer);
      over?.removeAttribute('data-over');
      cancelHold.current = null;
    }
    function cancel() {
      stop();
      skipClick.current = true;
      if (open && overlays().menu?.id === id) closePop();
    }
    cancelHold.current = cancel;
    // Pointer capture keeps motion over the popover from starting a canvas edit.
    if (e.nativeEvent.isTrusted) trigger.setPointerCapture(pointerId);
    // Before a hold opens the menu, allow a rail or toolbar swipe to scroll.
    // After it opens, keep even a steep diagonal slide inside the chooser.
    if (e.pointerType === 'touch')
      trigger.addEventListener(
        'touchmove',
        (touch) => {
          if (open && touch.cancelable) touch.preventDefault();
        },
        { passive: false, signal }
      );
    const hit = (p: PointerEvent) =>
      document
        .elementFromPoint(p.clientX, p.clientY)
        ?.closest<HTMLButtonElement>(`[data-ink-menu="${group.id}"] button`) ?? null;
    window.addEventListener(
      'pointermove',
      (p) => {
        if (p.pointerId !== pointerId) return;
        if (!open) {
          if (Math.hypot(p.clientX - x, p.clientY - y) > 9) cancel();
          return;
        }
        const row = hit(p);
        if (over === row) return;
        over?.removeAttribute('data-over');
        over = row;
        over?.setAttribute('data-over', '');
      },
      { signal }
    );
    window.addEventListener(
      'pointerup',
      (p) => {
        if (p.pointerId !== pointerId) return;
        stop();
        if (open) hit(p)?.click();
      },
      { signal }
    );
    window.addEventListener(
      'keydown',
      (key) => {
        if (key.key === 'Escape') {
          key.preventDefault();
          key.stopPropagation();
          cancel();
        } else if (!open) cancel();
      },
      { capture: true, signal }
    );
    trigger.addEventListener('lostpointercapture', cancel, { signal });
    trigger.addEventListener('pointercancel', cancel, { signal });
    trigger.closest('nav')?.addEventListener('scroll', cancel, { capture: true, signal });
    window.addEventListener('blur', cancel, { signal });
    window.addEventListener('resize', cancel, { signal });
  }
  const info = infoOf(current),
    key = shortcutOf(current, keys);
  return (
    <Btn
      act={isArt(current) ? 'art-tool' : 'ink-tool'}
      value={current}
      label={info.label}
      className={s.trigger}
      onPointerEnter={(e) => {
        if (
          !openOnClick &&
          e.pointerType === 'mouse' &&
          !e.buttons &&
          !expanded &&
          overlays().menu?.id.startsWith('ink-rail:')
        )
          showGroup(e.currentTarget, group, current);
      }}
      data-ink-group={'extended' in group ? undefined : group.id}
      data-art-group={'extended' in group ? group.id : undefined}
      active={current === active}
      data-tip={`${info.label} · ${openOnClick ? `Open ${group.name}` : `Hold for ${group.name}`}${key ? '|' + key : ''}`}
      aria-description={
        openOnClick ? `Tap to choose a ${group.name} tool` : `Hold or press Down Arrow for ${group.name}`
      }
      aria-controls="popover"
      aria-haspopup="menu"
      aria-expanded={expanded}
      onPointerDown={down}
      onClick={(e) => {
        if (openOnClick) {
          e.stopPropagation();
          e.preventDefault();
          if (skipClick.current && e.detail) return;
          if (expanded) closePop();
          else showGroup(e.currentTarget, group, current, true);
          return;
        }
        if (!e.detail) return;
        if (skipClick.current) {
          e.stopPropagation();
          e.preventDefault();
        } else e.currentTarget.blur();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!cancelHold.current && !expanded) showGroup(e.currentTarget, group, current, openOnClick);
      }}
      onKeyDown={(e) => {
        if (['ArrowDown', 'ArrowRight', 'ContextMenu'].includes(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          showGroup(e.currentTarget, group, current, openOnClick);
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.stopPropagation();
        }
      }}
    >
      <ChoiceGlyph id={current} size={19} />
    </Btn>
  );
}
export function InkRail({ part }: { part: 'head' | 'core' | 'extra' | 'tail' }) {
  const mode = useEditor((st) => st.ui.artMode),
    groups = families(mode);
  const list: ToolGroup[] =
    part === 'head'
      ? groups.slice(0, 2)
      : part === 'core'
        ? mode === 'vector'
          ? sections
          : groups.slice(2, 6)
        : part === 'extra'
          ? groups.slice(mode === 'vector' ? 2 : 6)
          : mode === 'pixel'
            ? sections
            : [];
  return list.map((group) => <InkGroupButton key={group.id} group={group} />);
}
