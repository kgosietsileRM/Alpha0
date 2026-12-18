import { ViewportGrid, useDivisions } from './ViewportGrid';
import { LensRibbon, touchOptics, hoverOptics, drawScope, toolPrompt } from './LensTools';
import { focusPlane, frameGate } from './guides';
import { workingAngle } from './angles';
import { bindScout } from './work';
import { linkIssue, linked, linkStage } from './stageLink';
import { useLayoutEffect, useRef, useState } from 'react';
import { createShot } from './actions';
import { fitNav, visibleSelection } from './editing';
import { beginTransform, groundSelection } from './transform';
import { bindNavigation, update, useWork, viewMemory } from './work';
import { Vector3 } from 'three';
import { $ } from '@/app/dom';
import { gesture, resetGesture } from '@/app/gesture';
import { modal, say } from '@/app/overlays';
import { help } from '@/components/Fields';
import { run } from '@/commands/registry';
import { Btn, Icon, cmd, cx, tip } from '@/components/controls';
import { foregroundPass, paintPreview, watchPreview, workingSpace } from '@/engine/compositor';
import { go } from '@/engine/transport';
import { clamp } from '@/model/math';
import { cur, L, scene, setValue } from '@/state/access';
import { editor, patchUI, readUI, selectLayer, selectScene, useEditor } from '@/state/editor';
import { begin, commit, mutate } from '@/state/history';
import { quickSelection } from '@/timeline/gestures';
import { enabled } from './commands';
import { modes, settings, views, type RenderMode, type ViewName } from './data';
import { compositionMarks, drawGrid, guides, pick, pickGuide, units, type Tool3, type Pane } from './guides';
import { engineName, finish, paintStage, keepWork } from './paint';
import { navigation, workCamera, type Nav } from './pose';
import { pickBone, useBone } from './selection';
import s from './Viewports.module.css';

export const useSpace = () => useEditor((state) => enabled(selectScene(state), state.ui.spaceOpen));
export function DimSwitch() {
  const on = useSpace();
  return (
    <button
      className={cx(s.dim, on && s.on)}
      {...tip(on ? 'Return to 2D tools' : 'Open 3D views')}
      {...cmd('space-toggle')}
      aria-pressed={on}
    >
      <Icon name="Box" size={14} />
      {on ? '2D' : '3D'}
    </button>
  );
}
export function TransformTools() {
  const tool = useWork((v) => v.tool);
  return (
    <>
      {(['Move', 'Rotate', 'Scale', 'Navigate'] as Tool3[]).map((t, i) => (
        <button
          type="button"
          key={t}
          className={cx('btn', t === tool && 'active')}
          onClick={() => update({ tool: t, optic: 'Off', scope: false })}
          {...tip(t === 'Navigate' ? 'Navigate · drag to orbit, Shift to pan' : t + ' in 3D')}
          aria-pressed={t === tool}
        >
          <Icon name={['Move3d', 'Rotate3d', 'Scale3d', 'Orbit'][i]} size={17} />
        </button>
      ))}
    </>
  );
}
function repaint(
  canvas: HTMLCanvasElement,
  stage: ReturnType<typeof workingSpace>,
  view: ViewName,
  nav: Nav
): Pane | undefined {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (w < 4 || h < 4) return;
  const ratio = Math.min(window.devicePixelRatio, 1.5),
    W = Math.round(w * ratio),
    H = Math.round(h * ratio);
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const c = canvas.getContext('2d')!,
    sc = stage.sc,
    { grid, rigs, tool, clean, isolate, optic, scope, gate, guides: guide } = useWork.getState();
  const shot = view === 'Camera';
  const k = Math.min(Math.max(1, w - 12) / sc.w, Math.max(1, h - 18) / sc.h),
    frame = shot
      ? { x: (w - k * sc.w) / 2, y: (h - k * sc.h) / 2, w: k * sc.w, h: k * sc.h }
      : { x: 0, y: 0, w, h };
  const p: Pane = {
    ...frame,
    cam: shot ? stage.camera : workCamera(sc, nav, view, w / h),
    stage,
    hits: [],
    only: !shot && isolate.length ? visibleSelection(stage, isolate) : undefined,
    view,
  };
  c.resetTransform();
  c.clearRect(0, 0, W, H);
  c.scale(W / w, H / h);
  if (shot) {
    const { x, y, w, h } = frame;
    c.fillStyle = '#08090b';
    c.fillRect(x, y, w, h);
    if (!clean && scope && optic !== 'Off' && !engineName().includes('CPU')) drawScope(canvas, c, p);
    else c.drawImage($('preview'), x, y, w, h);
    if (!clean && optic === 'Off') c.drawImage($('overlay'), x, y, w, h);
    c.strokeStyle = '#c6cfdf2b';
    c.lineWidth = 1;
    c.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
  } else {
    const backdrop = !p.only && view === 'Perspective' && !!stage.scene.background;
    if (grid && !backdrop) drawGrid(c, p);
    c.save();
    c.resetTransform();
    paintStage(canvas, stage, p.cam, p.only, backdrop);
    c.restore();
    if (grid && backdrop) {
      c.globalAlpha = 0.52;
      drawGrid(c, p);
      c.globalAlpha = 1;
    }
  }
  if (shot && !clean) compositionMarks(c, p, guide);
  if (!shot && gate) frameGate(c, p);
  if (optic !== 'Off') {
    if (!shot) focusPlane(c, p);
  } else if (!editor().playing && (!shot || !clean)) guides(c, p, w, h, cur()?.id ?? '', tool, rigs);
  if (shot) {
    const info = canvas.parentElement?.querySelector<HTMLElement>('[data-shot]');
    if (info) info.textContent = stage.shot.id === '_framing' ? 'Default camera' : stage.shot.name;
  }
  return p;
}
function matchShot(p: Pane, nav: Nav, cut = false, confirmed = false) {
  const active = L(p.stage.shot.id);
  const pass = foregroundPass(scene(), readUI().frame);
  const graph = pass && !linked(pass, 'camera') ? pass.group : undefined;
  const reason = pass && linkIssue(pass, 'camera');
  if (cut && reason) return say(reason, 'Lock');
  if (cut && graph && !confirmed) {
    modal(
      'Cut to working view',
      help(
        `Link “${graph.name}” to the timeline camera and add a cut at frame ${readUI().frame}? Earlier frames stay unchanged. The node camera stays connected as a fallback.`
      ),
      {
        icon: 'Clapperboard',
        ok: 'Link & cut',
        keepPlaying: true,
        submit: () => matchShot(p, nav, true, true),
      }
    );
    return;
  }
  if (!cut && (!active || active.space?.role !== 'Camera' || active.parent || active.lock))
    return say(
      graph ? 'Use Cut to working view to link an editable shot' : 'Add or unlock a root 3D camera first',
      'Info'
    );
  const { projection, v: values } = workingAngle(scene(), p.view, p.cam, nav);
  mutate(
    () => {
      const l = cut ? createShot() : active!;
      if (cut && graph && pass) linkStage(pass, 'camera', readUI().frame);
      l.space!.projection = projection;
      l.space!.targetMode = 'Free';
      l.space!.constraint = 'None';
      for (const [k, v] of Object.entries(values)) if (k !== 'dof') setValue(l, k, v);
      selectLayer(l.id);
    },
    cut ? 'Cut to working view · Frame ' + readUI().frame : 'Active camera aligned · Vertical framing matched'
  );
}
function pan(nav: Nav, p: Pane, dx: number, dy: number) {
  const s = units(p.cam, new Vector3(...nav.focus), p.h);
  return new Vector3(...nav.focus)
    .add(new Vector3(-dx * s, dy * s, 0).applyQuaternion(p.cam.quaternion))
    .toArray();
}
function pointer(e: PointerEvent, canvas: HTMLCanvasElement, p: Pane, nav: Nav, rerender: () => void) {
  if (e.button > 1) return;
  e.preventDefault();
  const rect = canvas.getBoundingClientRect(),
    pt = { x: e.clientX - rect.left, y: e.clientY - rect.top },
    work = p.view !== 'Camera';
  if (!work && useWork.getState().clean) return;
  if (e.button === 0 && useWork.getState().optic !== 'Off') return touchOptics(e, canvas, p, pt);
  const tool = useWork.getState().tool,
    hit = pick(p, pt),
    l = hit ? L(hit.id) : undefined;
  if (e.altKey || e.button === 1 || tool === 'Navigate' || !hit || !l) {
    if (!work) {
      if (!hit && tool === 'Navigate') say('Choose a working view to navigate', 'Info');
      return;
    }
    const start = { ...nav };
    const orbit = p.view === 'Perspective' && !e.shiftKey && e.button !== 1;
    gesture(e, (dx, dy) => {
      if (orbit) {
        nav.yaw = start.yaw - dx * 0.42;
        nav.pitch = clamp(start.pitch + dy * 0.36, -89, 89);
      } else nav.focus = pan(start, p, dx, dy);
      rerender();
    });
    return;
  }
  if (!p.stage.actors.has(l.id)) return;
  const multi = e.ctrlKey || e.metaKey || (e.shiftKey && hit.axis === undefined);
  if (!readUI().sel.includes(l.id) || multi || (hit.bone !== undefined && hit.bone >= 0 && cur() !== l)) {
    selectLayer(l.id, multi);
    quickSelection();
  }
  if (hit.bone !== undefined || l.space?.role === 'Model') pickBone(l.id, hit.bone ?? -1);
  if (l.lock || !readUI().sel.includes(l.id)) return;
  if (hit.trail) go(hit.trail.f, false);
  const transform = beginTransform(p, hit, l, tool);
  if (!transform) return;
  const hud = canvas.parentElement?.querySelector<HTMLElement>('[data-readout]');
  gesture(
    e,
    (dx, dy, ev, first) => {
      if (first) begin();
      const status = transform(dx, dy, ev);
      if (hud) hud.textContent = (hit.trail ? 'F ' + hit.trail.f + ' · ' : '') + status;
      paintPreview(true);
    },
    (moved) => {
      if (hud) hud.textContent = '';
      if (moved) commit();
      else rerender();
    },
    tool === 'Rotate' ? 'rotate' : tool === 'Scale' ? 'ew-resize' : 'move',
    3,
    () => {
      if (hud) hud.textContent = '';
      editor().cancelEdit();
      paintPreview(true);
    }
  );
}
function bindPointers(
  canvas: HTMLCanvasElement,
  read: () => Pane | undefined,
  nav: Nav,
  redraw: () => void,
  signal: AbortSignal
) {
  const fingers = new Map<number, PointerEvent>();
  let lastMeasure = 0;
  const measure = () => {
    const [a, b] = fingers.values();
    return {
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
      span: Math.max(1, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)),
    };
  };
  let pinch: { start: ReturnType<typeof measure>; pane: Pane; nav: Nav } | undefined;
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      const p = read();
      if (!p) return;
      if (e.pointerType === 'touch') {
        if (!e.isPrimary && !fingers.size) return;
        canvas.setPointerCapture(e.pointerId);
        fingers.set(e.pointerId, e);
        if (fingers.size > 1) {
          e.preventDefault();
          if (fingers.size === 2) {
            resetGesture();
            if (editor().pending) commit();
            if (p.view !== 'Camera') pinch = { start: measure(), pane: p, nav: { ...nav } };
          }
          return;
        }
      }
      pointer(e, canvas, p, nav, redraw);
    },
    { signal }
  );
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'mouse' && !e.buttons) {
        const rect = canvas.getBoundingClientRect(),
          pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        const view = read();
        if (view && useWork.getState().optic !== 'Off') {
          if (performance.now() - lastMeasure > 43) {
            hoverOptics(canvas, view, pt);
            lastMeasure = performance.now();
          }
          return;
        }
        const hit = view && pickGuide(view, pt);
        const hud = canvas.parentElement?.querySelector<HTMLElement>('[data-readout]');
        const label = hit?.trail ? 'F ' + hit.trail.f + ' · Click to jump · Drag to edit' : '';
        if (hud && hud.textContent !== label) hud.textContent = label;
        return;
      }
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, e);
      if (!pinch || fingers.size !== 2) return;
      e.preventDefault();
      const { start, nav: base, pane } = pinch,
        now = measure(),
        rect = canvas.getBoundingClientRect();
      nav.distance = clamp((base.distance * start.span) / now.span, 2, scene().w * 50);
      // Keep the same world point under the midpoint while pinching and panning.
      const s = 1 - nav.distance / base.distance;
      const dx = now.x - start.x - s * (now.x - rect.left - pane.w / 2);
      const dy = now.y - start.y - s * (now.y - rect.top - pane.h / 2);
      nav.focus = pan(base, pane, dx, dy);
      redraw();
    },
    { signal }
  );
  const release = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    if (fingers.size < 2) pinch = undefined;
  };
  canvas.addEventListener(
    'pointerleave',
    () => {
      const hud = canvas.parentElement?.querySelector<HTMLElement>('[data-readout]');
      if (hud) hud.textContent = '';
    },
    { signal }
  );
  canvas.addEventListener('pointerup', release, { signal });
  canvas.addEventListener('pointercancel', release, { signal });
  canvas.addEventListener('lostpointercapture', release, { signal });
}
function inspectGenerated(p: Pane, id: string) {
  const generated = p.stage.actors.get(id)?.e.generated;
  if (!generated) return false;
  run('open-nodes', generated.group);
  patchUI({ nodeInspect: generated });
  return true;
}
export function SpacePanel() {
  const project = useEditor((state) => state.project.uid);
  const stacked = useDivisions((t) => t.stacked);
  const work = useWork(),
    sc = useEditor(selectScene),
    sel = useEditor((st) => st.ui.sel),
    bone = useBone();
  const host = useRef<HTMLDivElement>(null),
    navs = useRef<Nav[]>([]),
    panes = useRef<(Pane | undefined)[]>([]),
    draw = useRef(() => {}),
    last = useRef(1);
  const [small, smallScreen] = useState(false),
    [backend, setBackend] = useState(engineName()),
    [activeMode, setActiveMode] = useState<RenderMode>(settings(sc).mode);
  const slots = small
    ? [0]
    : work.pane !== null
      ? [work.pane]
      : Array.from({ length: work.layout }, (_, i) => i);
  const count = slots.length,
    viewsNow = slots.map((i) => work.views[i]);
  useLayoutEffect(() => {
    const key = project + ':' + sc.id;
    if (!viewMemory.has(key)) {
      if (viewMemory.size >= 32) viewMemory.delete(viewMemory.keys().next().value!);
      viewMemory.set(
        key,
        Array.from({ length: 4 }, () => navigation(scene()))
      );
    }
    navs.current = viewMemory.get(key)!;
    if (useWork.getState().isolate.length) update({ isolate: [] });
    return () => {
      if (useWork.getState().optic !== 'Off') update({ optic: 'Off', scope: false });
    };
  }, [sc.id, project]);
  useLayoutEffect(() => {
    if (work.isolate.length && !sc.layers.some((l) => work.isolate.includes(l.id))) update({ isolate: [] });
  }, [work.isolate, sc]);
  function fit(i: number, mode: 'focus' | 'all' | 'reset') {
    const nav = navs.current[i],
      p = panes.current[i];
    if (!p || p.view === 'Camera') return;
    const ids = mode === 'focus' ? readUI().sel : useWork.getState().isolate;
    const next = mode !== 'reset' ? fitNav(p.stage, ids, p.w / p.h, useWork.getState().paths) : undefined;
    if (mode === 'focus' && !next) return say('Select a visible 3D object first', 'Info');
    Object.assign(nav, next ?? navigation(scene()));
    draw.current();
  }
  useLayoutEffect(() => {
    const root = host.current!;
    const canvases = Array.from(root.querySelectorAll('canvas'));
    let cached: ReturnType<typeof workingSpace> | undefined;
    const redraw = (fresh = false, prepared?: ReturnType<typeof workingSpace>) => {
      if (!editor().ready || !root.isConnected || !root.clientWidth || !root.clientHeight) return;
      const stage = prepared || (!fresh && cached) || workingSpace(scene(), readUI().frame);
      cached = stage;
      keepWork(stage);
      panes.current = [];
      const state = useWork.getState();
      canvases.forEach((c, j) => {
        const i = slots[j];
        panes.current[i] = repaint(c, stage, state.views[i], navs.current[i]);
      });
      finish(stage);
      setBackend(engineName());
      setActiveMode(stage.mode);
      const stats = root.querySelector<HTMLElement>('[data-count]');
      if (stats) stats.textContent = stage.drawables.size + ' visible';
    };
    draw.current = () => redraw();
    const observer = new ResizeObserver(() => {
      smallScreen(root.clientWidth < 485 || root.clientHeight < 220);
      redraw();
    });
    observer.observe(root);
    // The host can keep its size while the user moves a divider.
    for (const c of canvases) observer.observe(c);
    const unsubscribe = watchPreview((stage) => redraw(true, stage)),
      controller = new AbortController();
    canvases.forEach((canvas, j) => {
      const i = slots[j];
      canvas.addEventListener(
        'wheel',
        (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const p = panes.current[i];
          if (!p || p.view === 'Camera') return;
          last.current = i;
          const nav = navs.current[i],
            prev = nav.distance,
            rect = canvas.getBoundingClientRect();
          const next = clamp(prev * Math.exp(clamp(ev.deltaY * 0.0018, -0.8, 0.8)), 2, scene().w * 50);
          const rate = next / prev - 1;
          nav.focus = pan(
            nav,
            p,
            rate * (ev.clientX - rect.left - p.w / 2),
            rate * (ev.clientY - rect.top - p.h / 2)
          );
          nav.distance = next;
          redraw();
        },
        { passive: false, signal: controller.signal }
      );
      bindPointers(
        canvas,
        () => panes.current[i],
        navs.current[i],
        () => redraw(),
        controller.signal
      );
    });
    const undoScout = bindScout(() => {
      const working = slots.filter((i) => useWork.getState().views[i] !== 'Camera');
      const i = working.includes(last.current) ? last.current : working[0];
      const p = panes.current[i];
      if (p && p.view !== 'Camera')
        return { title: p.view, angle: workingAngle(scene(), p.view, p.cam, navs.current[i]) };
    });
    const unbind = bindNavigation((action) => {
      const state = useWork.getState(),
        working = slots.filter((i) => state.views[i] !== 'Camera');
      const i = working.includes(last.current) ? last.current : working[0];
      const p = i == null ? undefined : panes.current[i];
      if (action === 'ground') {
        if (cached) groundSelection(cached);
        return;
      }
      if (!p || p.view === 'Camera') {
        if (action === 'match' || action === 'cutView')
          return say('Switch a viewport to a working view first', 'Info');
        const index = slots[0];
        update({ views: state.views.map((v, j) => (j === index ? 'Perspective' : v)) });
        requestAnimationFrame(() => fit(index, action));
        return;
      }
      if (action === 'match' || action === 'cutView') matchShot(p, navs.current[i], action === 'cutView');
      else fit(i, action);
    });
    redraw();
    return () => {
      undoScout();
      unbind();
      observer.disconnect();
      controller.abort();
      unsubscribe();
      keepWork();
    };
  }, [count, work.pane, sc.id, small, project]);
  useLayoutEffect(() => {
    if (host.current)
      for (const h of host.current.querySelectorAll<HTMLElement>('[data-readout]')) h.textContent = '';
    draw.current();
  }, [
    sel,
    bone,
    work.views,
    work.tool,
    work.grid,
    work.rigs,
    work.paths,
    work.isolate,
    work.clean,
    work.scope,
    work.optic,
    work.gate,
    work.local,
    work.guides,
  ]);
  const empty = !sc.layers.some((l) => l.space || l.nodeGraph?.nodes.some((n) => n.kind === 'render3D'));
  const actions = [
    ['Single view', 'PanelTop', 1],
    ['Split view', stacked ? 'Rows2' : 'Columns2', 2],
    ['Quad view', 'Grid2X2', 4],
  ] as const;
  return (
    <div
      id="space-panel"
      className={s.root}
      ref={host}
      data-manipulator={work.tool}
      data-optic={work.optic === 'Off' ? undefined : work.optic}
    >
      <div className={s.bar}>
        <button className={s.add} {...cmd('space-menu')} {...tip('Add 3D layer')}>
          <Icon name="Plus" size={15} /> 3D <Icon name="ChevronDown" size={11} />
        </button>
        <Btn act="space-outliner" label="Scene outliner" icon="Boxes" size={15} className={s.objectBtn} />
        <button className={s.director} type="button" {...cmd('space-director')} {...tip('Director|Shift D')}>
          <Icon name="Film" size={15} />
          <span>Director</span>
          {!!sc.views?.length && <em>{sc.views.length}</em>}
        </button>
        <Btn act="space-shots" label="Camera shots" icon="Clapperboard" size={15} />
        <Btn
          act="space-lens"
          icon="Crosshair"
          active={work.optic !== 'Off'}
          label="Focus & depth|Shift P"
          size={15}
        />
        <i className={s.sep} />
        <select
          className={s.shade}
          aria-label="3D renderer"
          value={settings(sc).mode}
          onChange={(e) => {
            const v = e.currentTarget.value as RenderMode;
            mutate(() => (scene().space = { ...scene().space, mode: v }));
          }}
        >
          {modes.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <Btn act="space-render" icon="Aperture" label="Render settings" size={15} />
        <Btn act="space-lighting" icon="Sun" label="Lighting studio" size={15} className={s.lighting} />
        <span className="flex" />
        <button
          type="button"
          className={cx(s.basis, work.local && s.engaged)}
          {...cmd('space-overlay', 'local')}
          aria-pressed={work.local}
          {...tip('Local move axes')}
        >
          <Icon name="Axis3d" size={15} />
          <span>{work.local ? 'Local' : 'World'}</span>
        </button>
        <Btn
          act="space-overlay"
          value="snap"
          active={work.snap}
          className={s.snap}
          label="Snap 3D transforms|Shift during drag"
          icon="Magnet"
          size={15}
        />
        <button
          className={cx(s.icon, s.wide, work.grid && s.lit)}
          {...tip('Working grid')}
          aria-pressed={work.grid}
          onClick={() => update({ grid: !work.grid })}
        >
          <Icon name="Grid3X3" size={15} />
        </button>
        <button
          className={cx(s.icon, s.wide, work.rigs && s.lit)}
          {...tip('Show rig and camera guides')}
          aria-pressed={work.rigs}
          onClick={() => update({ rigs: !work.rigs })}
        >
          <Icon name="Bone" size={15} />
        </button>
        <Btn act="space-views" icon="Settings2" label="3D view tools" size={15} />
        {!small && (
          <div className={s.switcher}>
            {actions.map(([label, icon, n]) => (
              <button
                key={n}
                className={cx(s.icon, n === (work.pane !== null ? 1 : work.layout) && s.selected)}
                {...tip(label)}
                aria-pressed={n === (work.pane !== null ? 1 : work.layout)}
                onClick={() => update({ layout: n, pane: null })}
              >
                <Icon name={icon} size={14} />
              </button>
            ))}
          </div>
        )}
      </div>
      {work.optic !== 'Off' && <LensRibbon mode={activeMode} backend={backend} />}
      <ViewportGrid count={count}>
        {slots.map((i, j) => {
          const view = viewsNow[j];
          return (
            <div
              className={s.pane}
              key={i}
              data-view={view}
              onPointerDownCapture={() => {
                if (view !== 'Camera') last.current = i;
              }}
            >
              <canvas
                aria-label={view + ' viewport'}
                className={s.viewport}
                onDoubleClick={(e) => {
                  const p = panes.current[i];
                  if (!p || work.optic !== 'Off' || (p.view === 'Camera' && useWork.getState().clean)) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  const hit = pick(p, { x: e.clientX - r.left, y: e.clientY - r.top });
                  if (hit && inspectGenerated(p, hit.id)) return;
                  if (p.view !== 'Camera') fit(i, hit ? 'focus' : 'all');
                }}
              />
              <span data-readout="" className={s.readout} />
              {work.scope && view === 'Camera' && !backend.includes('CPU') && (
                <div className={s.legend}>
                  <span>Near</span>
                  <span>Focus</span>
                  <span>Far</span>
                </div>
              )}
              {view !== 'Camera' && !!work.isolate.length && (
                <button type="button" className={s.isolated} {...cmd('space-isolate')}>
                  <Icon name="Eye" size={12} />
                  Isolated <Icon name="X" size={13} />
                </button>
              )}
              {empty && view === 'Perspective' && (
                <div className={s.begin}>
                  <div>Start in 3D</div>
                  <button {...cmd('space-new', 'demo')} className={s.tryFilm}>
                    <Icon name="Film" size={14} />
                    Try Sky courier
                  </button>
                  <button {...cmd('space-block', 'Box')}>
                    <Icon name="Box" size={14} />
                    Add a box
                  </button>
                  <button {...cmd('multiplane')}>
                    <Icon name="Layers" size={14} />
                    Multiplane setup
                  </button>
                  <button {...cmd('space-import')}>
                    <Icon name="Import" size={14} />
                    Import a model
                  </button>
                  <button {...cmd('space-new')}>
                    <Icon name="Clapperboard" size={14} />
                    New 3D scene
                  </button>
                  <button {...cmd('space-graph')}>
                    <Icon name="Workflow" size={14} />
                    Build with nodes
                  </button>
                </div>
              )}
              <div className={s.pill} data-quiet={(view === 'Camera' && work.clean) || undefined}>
                <select
                  aria-label={'Viewport ' + (i + 1)}
                  value={view}
                  onChange={(ev) =>
                    update({
                      views: work.views.map((v, j) => (j === i ? (ev.currentTarget.value as ViewName) : v)),
                    })
                  }
                >
                  {views.map((v) => (
                    <option key={v} value={v}>
                      {v === 'Camera' ? 'Active camera' : v}
                    </option>
                  ))}
                </select>
                {!small && work.layout > 1 && (
                  <button
                    className={s.enlarge}
                    {...tip(work.pane === null ? 'Enlarge ' + view + ' view' : 'Restore layout')}
                    onClick={() => update({ pane: work.pane === i ? null : i })}
                  >
                    <Icon name={work.pane === null ? 'Maximize2' : 'Minimize2'} size={12} />
                  </button>
                )}
              </div>
              {view === 'Camera' ? (
                <>
                  <div className={s.shotNav} hidden={work.clean}>
                    <button {...cmd('space-step-shot', '-1')} {...tip('Previous camera shot|Alt [')}>
                      <Icon name="ChevronLeft" size={13} />
                    </button>
                    <button
                      type="button"
                      className={s.label}
                      hidden={work.clean}
                      {...tip('Browse camera shots')}
                      {...cmd('space-shots')}
                    >
                      <span data-shot="" />
                      <Icon name="ChevronDown" size={11} />
                    </button>
                    <button {...cmd('space-step-shot', '1')} {...tip('Next camera shot|Alt ]')}>
                      <Icon name="ChevronRight" size={13} />
                    </button>
                  </div>
                  <div className={s.nav} data-quiet={work.clean || undefined}>
                    <button
                      {...cmd('space-overlay', 'clean')}
                      className={cx(work.clean && s.engaged)}
                      aria-pressed={work.clean}
                      {...tip('Clean camera preview|Shift H')}
                    >
                      <Icon name={work.clean ? 'EyeOff' : 'Eye'} size={14} />
                    </button>
                    <button
                      className={cx(s.marks, work.guides !== 'Off' && s.engaged)}
                      {...tip('Composition guides')}
                      {...cmd('space-guides')}
                    >
                      <Icon name="Frame" size={14} />
                    </button>
                    <button className={s.save} {...cmd('space-save', 'camera')} {...tip('Save camera view')}>
                      <Icon name="BookmarkPlus" size={14} />
                    </button>
                    <button
                      {...tip('Select active camera')}
                      onClick={() => {
                        const id = panes.current[i]?.stage.shot.id;
                        if (id && L(id)) {
                          selectLayer(id);
                          quickSelection();
                        } else if (!id || !inspectGenerated(panes.current[i]!, id))
                          run('space-add', 'Camera');
                      }}
                    >
                      <Icon name="Camera" size={14} />
                    </button>
                  </div>
                </>
              ) : (
                <div className={s.nav}>
                  <button {...tip('Frame selection')} onClick={() => fit(i, 'focus')}>
                    <Icon name="Focus" size={14} />
                  </button>
                  <button {...tip('Reset working view')} onClick={() => fit(i, 'reset')}>
                    <Icon name="RotateCcw" size={13} />
                  </button>
                  <button
                    {...tip('Align active camera to view')}
                    onClick={() => {
                      const p = panes.current[i];
                      if (p) matchShot(p, navs.current[i]);
                    }}
                  >
                    <Icon name="ScanEye" size={14} />
                  </button>
                  <button className={s.save} {...cmd('space-save')} {...tip('Save working view|Shift V')}>
                    <Icon name="BookmarkPlus" size={14} />
                  </button>
                  <button
                    className={s.cut}
                    {...tip('Cut to working view')}
                    onClick={() => {
                      const p = panes.current[i];
                      if (p) matchShot(p, navs.current[i], true);
                    }}
                  >
                    <Icon name="Clapperboard" size={14} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </ViewportGrid>
      <div className={s.status}>
        <span className={s.metrics}>
          <i data-cpu={backend.includes('CPU') || undefined} />
          {backend} <b data-count="" />
        </span>
        <span>
          {work.optic !== 'Off'
            ? toolPrompt(work.optic) + ' · Esc to close'
            : sel.length > 1
              ? sel.length + ' selected  ·  Shift-click to toggle'
              : work.snap
                ? `Snap · ${work.increment} px / ${work.angle}° · Hold Shift to bypass`
                : viewsNow.includes('Perspective')
                  ? navigator.maxTouchPoints > 0
                    ? 'Drag orbit  ·  Two fingers pan & zoom'
                    : 'Drag orbit  ·  Shift pan  ·  Wheel zoom'
                  : 'Choose Perspective to orbit'}
        </span>
      </div>
    </div>
  );
}
