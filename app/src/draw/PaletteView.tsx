import { useLayoutEffect, useRef, type PointerEvent as Press } from 'react';
import { handleCommandClick } from '@/app/interaction';
import { hideTip } from '@/app/overlays';
import { isArt } from '@/art/catalog';
import { Icon, cx, cmd, tip } from '@/components/controls';
import { oldTools } from './quick';
import { useSlots, preset, hasPresets } from './presets';
import { Sliders } from '@/ink/Controls';
import { ChoiceGlyph, infoOf, shortcutOf } from '@/ink/Rail';
import { isInk } from '@/ink/tools';
import { clamp } from '@/model/math';
import type { Tool } from '@/model/types';
import { useSpace } from '@/space/Viewports';
import { readUI, useEditor, useView } from '@/state/editor';
import { ToolFields } from './Adjust';
import { Proof } from './Proof';
import { useContact } from './contact';
import { foldPalette, hidePalette, positionPalette, usePalette, type Position } from './palette';
import { recipes } from './recipes';
import s from './Palette.module.css';

function Presets({ group }: { group: string }) {
  useSlots();
  const list = recipes(readUI()),
    has = hasPresets();
  return (
    <div className={s.footer}>
      {has ? (
        <>
          <button type="button" {...tip('Save tool preset')} onClick={() => preset('save')}>
            <Icon name="BookmarkPlus" size={14} />
            <span>Save</span>
          </button>
          <div className={s.slots} role="group" aria-label="Last three presets for this tool">
            {[0, 1, 2].map((n) => {
              const v = list[n];
              return (
                <button
                  type="button"
                  key={n}
                  disabled={!v}
                  {...tip(v ? 'Load preset ' + (n + 1) : 'Empty preset ' + (n + 1))}
                  onClick={() => preset(n)}
                >
                  {v?.ink && <i style={{ background: v.ink }} />}
                  {n + 1}
                </button>
              );
            })}
          </div>
        </>
      ) : null}
      <button type="button" {...tip('Reset tool settings')} onClick={() => preset('reset')}>
        <Icon name="RotateCcw" size={14} />
      </button>
      <button type="button" className={s.done} {...cmd(group + '-done')}>
        <Icon name="Check" size={15} />
        Done
      </button>
    </div>
  );
}
const clampPoint = (el: HTMLElement, { x, y }: Position) => ({
  x: clamp(x, 6, Math.max(6, innerWidth - el.offsetWidth - 6)),
  y: clamp(y, 6, Math.max(6, innerHeight - el.offsetHeight - 6)),
});
function place(el: HTMLElement, p: Position) {
  const q = clampPoint(el, p);
  el.style.left = q.x + 'px';
  el.style.top = q.y + 'px';
  return q;
}
function automatic(el: HTMLElement) {
  const narrow = innerWidth <= 880,
    portrait = innerHeight > innerWidth;
  const stage = document.getElementById('stage')?.getBoundingClientRect();
  const x = innerWidth - el.offsetWidth - (narrow ? 10 : 55);
  return {
    x,
    y:
      narrow && portrait
        ? innerHeight - el.offsetHeight - 8
        : Math.min(stage?.top ?? 100, innerHeight - el.offsetHeight - 12),
  };
}
function Window({ tool: t, mode }: { tool: Tool; mode: 'pixel' | 'vector' }) {
  const { position, folded } = usePalette(),
    { device, shift, alt, ctrl } = useContact();
  const root = useRef<HTMLElement>(null),
    body = useRef<HTMLDivElement>(null);
  const grip = useRef<{
    id: number;
    dx: number;
    dy: number;
    start: Position;
    anchor: Position;
    dragged: boolean;
  } | null>(null);
  const shortcut = useEditor((st) => (isInk(t) || isArt(t) ? shortcutOf(t, st.ui.shortcutMap) : ''));
  const family = isInk(t) ? 'ink' : 'art',
    choice = isInk(t) || isArt(t) ? t : null;
  const legacy = oldTools[t as keyof typeof oldTools];
  const meta = choice ? infoOf(choice) : { name: legacy?.[1] || 'Draw', hint: legacy?.[2] || '' };
  useLayoutEffect(() => {
    const win = root.current!;
    const layout = () => {
      if (!grip.current) place(win, position || automatic(win));
    };
    const observer = new ResizeObserver(layout);
    observer.observe(win);
    layout();
    window.addEventListener('resize', layout);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', layout);
    };
  }, [position, folded]);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [t, mode]);
  const move = (e: Press<HTMLElement>) => {
    const g = grip.current;
    if (!g || g.id !== e.pointerId) return;
    if (!g.dragged && Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) < 2) return;
    g.dragged = true;
    place(root.current!, { x: e.clientX - g.dx, y: e.clientY - g.dy });
  };
  const stop = (e: Press<HTMLElement>, cancel = false) => {
    const g = grip.current,
      el = root.current!;
    if (!g || g.id !== e.pointerId) return;
    grip.current = null;
    if (cancel) place(el, g.anchor);
    else if (g.dragged) positionPalette({ x: el.offsetLeft, y: el.offsetTop });
  };
  // Chrome can suppress the synthetic click when a finger taps a control
  // that has just moved. Honor a completed tap on the same button directly,
  // without firing twice if the compatibility click also arrives.
  const touchButton = useRef<number | null>(null);
  const trigger = (action: () => void) => ({
    onPointerDown: (ev: Press<HTMLButtonElement>) => {
      touchButton.current = ev.pointerType === 'touch' ? ev.pointerId : null;
      if (touchButton.current !== null) ev.preventDefault();
    },
    onPointerUp: (ev: Press<HTMLButtonElement>) => {
      if (ev.pointerId !== touchButton.current) return;
      ev.preventDefault();
      const b = ev.currentTarget.getBoundingClientRect();
      if (ev.clientX >= b.left && ev.clientX <= b.right && ev.clientY >= b.top && ev.clientY <= b.bottom)
        action();
    },
    onClick: (ev: { detail: number }) => {
      if (!ev.detail || touchButton.current === null) action();
      touchButton.current = null;
    },
  });
  const home = () => {
    positionPalette(null);
    place(root.current!, automatic(root.current!));
  };
  return (
    <aside
      id="tool-palette"
      ref={root}
      className={s.window}
      aria-label="Tool settings"
      data-floating-tools={t}
      data-mode={mode}
      data-folded={folded}
      onClick={handleCommandClick}
      onContextMenu={(e) => {
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <header className={s.top}>
        <div
          className={s.grip}
          tabIndex={0}
          role="group"
          aria-label="Move tool panel"
          data-move-palette=""
          title="Drag to move · Double-click or Home to reset · Arrow keys to position"
          onPointerDown={(e) => {
            if (e.button || grip.current) return;
            const el = root.current!,
              box = el.getBoundingClientRect();
            hideTip();
            e.currentTarget.setPointerCapture(e.pointerId);
            grip.current = {
              id: e.pointerId,
              dx: e.clientX - box.x,
              dy: e.clientY - box.y,
              start: { x: e.clientX, y: e.clientY },
              anchor: { x: box.x, y: box.y },
              dragged: false,
            };
          }}
          onPointerMove={move}
          onPointerUp={(e) => {
            move(e);
            stop(e);
          }}
          onPointerCancel={(e) => stop(e, true)}
          onLostPointerCapture={(e) => stop(e, true)}
          onDoubleClick={home}
          onKeyDown={(e) => {
            if (e.key === 'Home') {
              e.stopPropagation();
              e.preventDefault();
              home();
            }
            if (!e.key.startsWith('Arrow')) return;
            e.preventDefault();
            e.stopPropagation();
            const el = root.current!,
              n = e.shiftKey ? 40 : 8;
            positionPalette(
              place(el, {
                x: el.offsetLeft + (e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0),
                y: el.offsetTop + (e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0),
              })
            );
          }}
        >
          <Icon name="Grip" size={15} />
          <span className={s.icon}>
            {choice ? (
              <ChoiceGlyph id={choice} size={17} />
            ) : (
              <Icon name={legacy?.[0] || 'Pencil'} size={17} />
            )}
          </span>
          <strong>{meta.name}</strong>
          {shift || alt || ctrl ? (
            <kbd className={s.active} title="Latched modifier">
              {[shift && 'Shift', alt && 'Alt', ctrl && 'Ctrl'].filter(Boolean).join('+')}
            </kbd>
          ) : (
            !folded && shortcut && <kbd>{shortcut}</kbd>
          )}
        </div>
        <button
          type="button"
          aria-expanded={!folded}
          aria-controls="palette-fields"
          {...tip(folded ? 'Expand tool settings' : 'Collapse tool settings')}
          {...trigger(foldPalette)}
        >
          <Icon name={folded ? 'ChevronDown' : 'Minus'} size={16} />
        </button>
        <button type="button" {...tip('Close tool settings')} {...trigger(hidePalette)}>
          <Icon name="X" size={15} />
        </button>
      </header>
      {!folded && (
        <div
          id="palette-fields"
          className={s.contents}
          data-ink-options={family === 'ink' ? t : undefined}
          data-art-options={family === 'art' ? t : undefined}
        >
          <Proof tool={t} />
          <div ref={body} className={cx(s.scroll, 'scroll')}>
            <div className={s.info}>
              <span>{mode === 'pixel' ? 'Pixel' : 'Vector'}</span>
              <i />
              {device === 'pen'
                ? 'Pen'
                : device === 'touch'
                  ? 'Touch'
                  : device === 'mouse'
                    ? 'Mouse'
                    : 'Auto input'}
            </div>
            <p className={s.hint}>{meta.hint}</p>
            <Sliders.Provider value={true}>
              <ToolFields key={t + mode} tool={t} />
            </Sliders.Provider>
          </div>
          <Presets group={family} />
        </div>
      )}
    </aside>
  );
}
export function Palette() {
  const open = usePalette((st) => st.open),
    space = useSpace();
  const { tool, mode, visible } = useView((u) => ({
    tool: u.tool,
    mode: u.artMode,
    visible: u.uiMode !== 'time' && !u.drawer && !u.rigLayer,
  }));
  const ready = useEditor((st) => st.ready);
  if (!ready || !open || space || !visible) return null;
  return <Window tool={tool} mode={mode} />;
}
