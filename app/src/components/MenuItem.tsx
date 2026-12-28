import { type ComponentProps, useRef, useEffect } from 'react';
import { openBranch, foldBranch, overlays } from '@/app/overlays';
import { Icon } from './controls';
import s from './OverlayHost.module.css';

// Deliberate allow-list. A user can rename or reorder commands. Neither their
// label nor their icon (including a literal chevron) makes a command hoverable.
const builders = new Set(
  `brand menu scenes rig-examples add-menu space-menu block-menu light-menu
  layer-switches space-actions space-guides layer-menu label-color trim-menu arrange-menu
  add-effect add-mask ease-menu key-tools view-options workspaces key-menu cel-menu play-menu
  loop speed markers columns property-list timeline-options node-members node-new-member
  save-status transform-menu layer-filter profile viewzoom fps graph-menu space-views rig-more layer-pick effect-menu timeline-views mobile-timeline-options`.split(
    /\s+/
  )
);
export const isBranch = (command: string) => builders.has(command);

type Props = ComponentProps<'button'> & { build?: (row: HTMLElement) => void };
export function MenuItem({ build, children, onClick, ...props }: Props) {
  const timer = useRef<number>(undefined);
  function cancel() {
    clearTimeout(timer.current);
    timer.current = undefined;
  }
  useEffect(() => cancel, []);
  return (
    <button
      {...props}
      type="button"
      role="menuitem"
      aria-haspopup={build ? 'menu' : undefined}
      aria-expanded={build ? false : undefined}
      // Movement, not just entering: a stacked flyout may appear beneath a stationary mouse.
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse' || e.buttons) return;
        const el = e.currentTarget,
          level = Number(el.closest<HTMLElement>('[data-menu-level]')?.dataset.menuLevel);
        const child = overlays().branches[level];
        if (child?.source === el || (!child && !build)) return;
        // Longer grace when another branch is open avoids switching during a
        // diagonal trip through the neighbouring rows to the flyout.
        if (timer.current !== undefined) {
          const side = child?.source instanceof HTMLElement ? child.source.dataset.opens : undefined;
          if (!(side === 'right' && e.movementX > 0) && !(side === 'left' && e.movementX < 0)) return;
          cancel();
        }
        timer.current = window.setTimeout(
          () => {
            timer.current = undefined;
            if (!el.isConnected || !el.matches(':hover')) return;
            if (build && !el.disabled) openBranch(el, build);
            else foldBranch(level);
          },
          child ? 215 : 105
        );
      }}
      onPointerLeave={cancel}
      onPointerDown={cancel}
      onClick={(e) => {
        cancel();
        if (!build) return onClick?.(e);
        e.preventDefault();
        e.stopPropagation();
        const row = e.currentTarget;
        openBranch(row, build);
        if (e.detail === 0)
          requestAnimationFrame(() => {
            const id = row.getAttribute('aria-controls');
            if (id)
              document
                .getElementById(id)
                ?.querySelector<HTMLElement>(
                  'input[type=search],[role=menuitem]:not(:disabled), button:not([aria-label="Back to parent menu"]):not(:disabled)'
                )
                ?.focus({ preventScroll: true });
          });
      }}
    >
      {children}
      {build && <Icon className={s.branchIcon} name="ChevronRight" size={14} />}
    </button>
  );
}
