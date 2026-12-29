import {
  useEffect,
  useState,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { stagePoint } from '@/app/canvas';
import { gesture } from '@/app/gesture';
import { uid } from '@/model/math';
import type { SceneGuide } from '@/model/types';
import { scene } from '@/state/access';
import { selectScene, useEditor } from '@/state/editor';
import { mutate } from '@/state/history';
import s from './Rulers.module.css';

/** Guides as displayed while dragging: the draft replaces its own guide
 * (same id) or appends when it is a new guide being created. */
export function shownGuides(guides: SceneGuide[], draft?: SceneGuide): SceneGuide[] {
  if (!draft) return guides;
  const shown = [...guides];
  const at = shown.findIndex((g) => g.id === draft.id);
  if (at >= 0) shown[at] = draft;
  else shown.push(draft);
  return shown;
}

/** The rulers and guides are viewer chrome, never painted into the output. */
export function Rulers() {
  const visible = useEditor((state) => state.ui.rulers && !state.playing);
  const sc = useEditor(selectScene);
  const zoom = useEditor((state) => state.ui.fitScale * state.ui.canvasZoom);
  const [draft, setDraft] = useState<SceneGuide>();
  const [control, setControl] = useState(false);
  useEffect(() => {
    const update = (event: KeyboardEvent) => setControl(event.ctrlKey);
    const clear = () => setControl(false);
    window.addEventListener('keydown', update);
    window.addEventListener('keyup', update);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', update);
      window.removeEventListener('keyup', update);
      window.removeEventListener('blur', clear);
    };
  }, []);
  if (!visible || !zoom) return null;
  const scale = Math.pow(10, Math.floor(Math.log10(80 / zoom)));
  const step = [1, 2, 5, 10].map((n) => n * scale).find((n) => n * zoom >= 65) ?? scale * 10;
  const ticks = (extent: number) =>
    Array.from({ length: Math.min(500, Math.floor(extent / step) + 1) }, (_, i) => i * step);
  const start = (axis: 'x' | 'y', event: ReactPointerEvent) => {
    event.stopPropagation();
    if (!event.ctrlKey || event.button !== 0) return;
    event.preventDefault();
    const source = sc.id,
      id = uid();
    let position = 0;
    const at = (e: PointerEvent) => {
      const p = stagePoint(e);
      position = axis === 'x' ? p.x : p.y;
      if (Number.isFinite(position)) setDraft({ id, axis, position });
    };
    gesture(
      event.nativeEvent,
      (_dx, _dy, e) => at(e),
      (moved) => {
        setDraft(undefined);
        if (!moved || !Number.isFinite(position) || scene().id !== source) return;
        if (position < 0 || position > (axis === 'x' ? sc.w : sc.h)) return;
        mutate(
          () => {
            (scene().guides ??= []).push({ id, axis, position });
          },
          'Guide added',
          false
        );
      },
      axis === 'x' ? 'ew-resize' : 'ns-resize',
      3,
      () => setDraft(undefined)
    );
  };
  const dragGuide = (guide: SceneGuide, event: ReactPointerEvent) => {
    event.stopPropagation();
    if (!event.ctrlKey || event.button !== 0) return;
    event.preventDefault();
    const source = sc.id,
      extent = guide.axis === 'x' ? sc.w : sc.h;
    let position = guide.position;
    const at = (e: PointerEvent) => {
      const p = stagePoint(e);
      position = guide.axis === 'x' ? p.x : p.y;
      if (Number.isFinite(position)) setDraft({ id: guide.id, axis: guide.axis, position });
    };
    gesture(
      event.nativeEvent,
      (_dx, _dy, e) => at(e),
      (moved) => {
        setDraft(undefined);
        if (!moved || !Number.isFinite(position) || scene().id !== source) return;
        const clamped = Math.max(0, Math.min(extent, position));
        mutate(
          () => {
            const target = (scene().guides ?? []).find((g) => g.id === guide.id);
            if (target) target.position = clamped;
          },
          'Guide moved',
          false
        );
      },
      guide.axis === 'x' ? 'ew-resize' : 'ns-resize',
      3,
      () => setDraft(undefined)
    );
  };
  const remove = (id: string, event: ReactMouseEvent) => {
    event.stopPropagation();
    if (!event.ctrlKey) return;
    event.preventDefault();
    mutate(
      () => {
        scene().guides = (scene().guides ?? []).filter((guide) => guide.id !== id);
      },
      'Guide removed',
      false
    );
  };
  return (
    <div className={s.overlay} data-rulers="">
      {shownGuides(sc.guides ?? [], draft).map((guide) => (
        <div
          key={guide.id}
          data-canvas-guide={guide.axis}
          data-guide-id={guide.id}
          className={guide.axis === 'x' ? s.verticalGuide : s.horizontalGuide}
          style={{
            ...(guide.axis === 'x' ? { left: guide.position * zoom } : { top: guide.position * zoom }),
            pointerEvents: control ? 'auto' : 'none',
          }}
          title="Ctrl-drag to move · Ctrl-double-click to remove guide"
          onPointerDown={(event) => dragGuide(guide, event)}
          onDoubleClick={(event) => remove(guide.id, event)}
        />
      ))}
      <div
        className={s.top}
        data-ruler="horizontal"
        title="Ctrl-drag to create a horizontal guide"
        onPointerDown={(event) => start('y', event)}
      >
        {ticks(sc.w).map((value) => (
          <span key={value} style={{ left: value * zoom }}>
            {value}
          </span>
        ))}
      </div>
      <div
        className={s.left}
        data-ruler="vertical"
        title="Ctrl-drag to create a vertical guide"
        onPointerDown={(event) => start('x', event)}
      >
        {ticks(sc.h).map((value) => (
          <span key={value} style={{ top: value * zoom }}>
            {value}
          </span>
        ))}
      </div>
    </div>
  );
}
