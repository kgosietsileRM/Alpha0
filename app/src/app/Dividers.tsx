import { useLayoutEffect } from 'react';
import s from './App.module.css';
import { $ } from './dom';
import { gesture } from './gesture';
import { resetLayout, startResize, syncVertical } from './workspace';

const panels = { ui: 'controls', asset: 'assets', timeline: 'lanes' };
export function Scrollbar({ panel }: { panel: keyof typeof panels }) {
  useLayoutEffect(() => {
    const el = $(panels[panel]);
    const observer = new ResizeObserver(syncVertical);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    el.addEventListener('scroll', syncVertical, { passive: true });
    syncVertical();
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', syncVertical);
    };
  }, [panel]);
  return (
    <div
      className={s.vscrollTrack}
      id={`${panel}-scroll`}
      aria-hidden="true"
      onPointerDown={(e) => {
        e.preventDefault();
        const rail = e.currentTarget,
          el = $(panels[panel]);
        if (e.target === rail)
          el.scrollTop = (e.nativeEvent.offsetY / rail.offsetHeight) * el.scrollHeight - el.offsetHeight / 2;
        const y = el.scrollTop;
        gesture(
          e.nativeEvent,
          (_, dy) => {
            el.scrollTop = y + (dy * el.scrollHeight) / el.offsetHeight;
          },
          undefined,
          'ns-resize',
          1
        );
      }}
    >
      <i />
    </div>
  );
}
export function DividerGrip({ id }: { id: 'hgrip' | 'split-col' | 'grip-left' | 'grip-right' }) {
  return (
    <div
      id={id}
      className={s[id]}
      role="separator"
      aria-orientation={id === 'hgrip' ? 'horizontal' : 'vertical'}
      onPointerDown={(e) => startResize(id, e.nativeEvent)}
      onDoubleClick={resetLayout}
    />
  );
}
