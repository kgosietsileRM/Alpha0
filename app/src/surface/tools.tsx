import { stagePoint } from '@/app/canvas';
import { zoom } from '@/ink/targets';
import { useMemo } from 'react';
import { create } from 'zustand';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { gesture } from '@/app/gesture';
import { say } from '@/app/overlays';
import { refresh } from '@/app/workspace';
import { mutate } from '@/state/history';
import { readUI, selectCurrent, selectScene, useEditor, workingProject, selectLayer } from '@/state/editor';
import { cur, L, scene, setValue } from '@/state/access';
import { val } from '@/model/interpolate';
import { clamp, rnd } from '@/model/math';
import { dragBasis, objectMatrix, skinBox, live, paintPreview, world } from '@/engine/compositor';
import { fieldFor, skinOwners } from '@/flat/skin';
import { planeMesh } from '@/art/plane';
import { cut } from '@/art/cuts';
import { reveal } from '@/studio/arrangement';
import type { Point, Layer, Scene } from '@/model/types';
import type { Dab, MapID, Material } from './model';
import { values, audition } from './shade';
import { mapPoint, unwarp, sampleAnchors, posed, lattice, pull } from './uv';
import { mapUV, mapping, stamp } from './texture';
import s from './Tools.module.css';
type Tool = {
  tip: Dab['tip'];
  size: number;
  color: string;
  opacity: number;
  ref?: string;
  map: MapID;
  active?: 'Cut' | 'Paint' | 'Mesh';
  owner?: string;
  showLights: boolean;
  tab: 'Maps' | 'Mapping' | 'Paint' | 'Light';
  visible: boolean;
};
export const useBrush = create<Tool>(() => ({
  tip: 'Round',
  color: '#ffde87',
  size: 9,
  opacity: 100,
  map: 'base',
  showLights: true,
  tab: 'Maps',
  visible: false,
}));
export const brush = useBrush.setState;
export function addDab(m: Material, layer: MapID, d: Dab) {
  if (!d.points.length) return;
  if (d.tip === 'Image' && !d.ref) return say('Choose a stamp image first');
  const a = m.maps[layer];
  if ((a.paint?.length ?? 0) >= 2000) return say('Paint history full for this map');
  mutate(() => {
    const live = workingProject().materials?.find((t) => t.id === m.id);
    if (!live) return;
    const field = live.maps[layer];
    field.enabled = true;
    (field.paint ??= []).push(d);
  });
}
export function startDab() {
  const { tip, size, opacity, color, ref } = useBrush.getState();
  return { tip, size, opacity, color, ref: tip === 'Image' ? ref : undefined, points: [] } as Dab;
}
export function extend(d: Dab, p: Point) {
  const end = d.points.at(-1);
  if (!p.every(Number.isFinite) || d.points.length >= 4096) return;
  const target: Point = [rnd(p[0], 5), rnd(p[1], 5)];
  if (!end) {
    d.points.push(target);
    return;
  }
  const length = Math.hypot(target[0] - end[0], target[1] - end[1]);
  const step =
    d.size *
    0.01 *
    (d.spacing
      ? d.spacing * 0.01
      : d.tip === 'Round' || d.tip === 'Square' || d.tip === 'Erase'
        ? 0.15
        : 1.04);
  if (length < step) return;
  const n = length > 0.52 ? 1 : Math.min(4096 - d.points.length, Math.max(1, Math.floor(length / step)));
  for (let i = 1; i <= n; i++)
    d.points.push([
      rnd(end[0] + (i * (target[0] - end[0])) / n, 5),
      rnd(end[1] + (i * (target[1] - end[1])) / n, 5),
    ]);
}
export function paintPad(e: PointerEvent<HTMLCanvasElement>, m: Material, k: MapID) {
  if (e.button !== 0) return;
  if (useBrush.getState().tip === 'Image' && !useBrush.getState().ref)
    return say('Choose a stamp image first');
  e.preventDefault();
  const pad = e.currentTarget,
    r = pad.getBoundingClientRect(),
    g = pad.getContext('2d')!,
    start = g.getImageData(0, 0, pad.width, pad.height);
  const d = startDab();
  function push(x: number, y: number) {
    const before = d.points.length;
    extend(d, [clamp((x - r.left) / r.width, 0, 1), clamp((y - r.top) / r.height, 0, 1)]);
    stamp(g, { ...d, points: d.points.slice(before) });
  }
  push(e.clientX, e.clientY);
  gesture(
    e.nativeEvent,
    (_x, _y, v) => push(v.clientX, v.clientY),
    () => addDab(m, k, d),
    'crosshair',
    1,
    () => g.putImageData(start, 0, 0)
  );
}
const point = (e: { clientX: number; clientY: number }): Point => {
  const { x, y } = stagePoint(e as globalThis.PointerEvent);
  return [x, y];
};
function proof() {
  let id = 0,
    draft: Parameters<typeof audition>[0];
  const next = (a: typeof draft) => {
    draft = a;
    if (!id)
      id = requestAnimationFrame(() => {
        id = 0;
        audition(draft, () => paintPreview(true));
      });
  };
  const end = () => {
    cancelAnimationFrame(id);
    id = 0;
  };
  return {
    next,
    end,
    cancel: () => {
      end();
      paintPreview();
    },
  };
}
// The editor and brush share an invertible stack of local, skeleton, parent
// skeleton and camera transforms. A texture dab is stored in rest UV, never in pixels.
function projector(l: Layer, sc: Scene, f: number) {
  const pose = (q: Layer) =>
    q.plane ? planeMesh(q.plane) : q.skeleton?.skin ? fieldFor(q, sc, f, skinBox(q, sc, f)) : undefined;
  const mesh = pose(l),
    matrix = objectMatrix(l, f, sc),
    inv = matrix.inverse();
  const owners = skinOwners(l, sc, f).map((q) => {
    const transform = objectMatrix(q, f, sc);
    return {
      mesh: fieldFor(q, sc, f, skinBox(q, sc, f), false, l.id),
      m: transform,
      inv: transform.inverse(),
    };
  });
  const move = (q: Point, a: DOMMatrix): Point => [
    a.a * q[0] + a.c * q[1] + a.e,
    a.b * q[0] + a.d * q[1] + a.f,
  ];
  const warp = (q: Point, b: typeof mesh, back: boolean) =>
    !b ? q : back ? unwarp(q, b.vertices, b.faces, b.rest) : unwarp(q, b.rest, b.faces, b.vertices);
  return {
    to(p: Point) {
      let q = move(warp(p, mesh, false), matrix);
      for (const o of owners) if (o.mesh) q = move(warp(move(q, o.inv), o.mesh, false), o.m);
      return q;
    },
    from(p: Point) {
      let q = p;
      for (let i = owners.length - 1; i >= 0; i--) {
        const o = owners[i];
        if (o.mesh) q = move(warp(move(q, o.inv), o.mesh, true), o.m);
      }
      return warp(move(q, inv), mesh, true);
    },
  };
}
function targetUV(l: Layer, m: Material, k: MapID, sc: Scene, f: number) {
  const b = l.surface!,
    v = values(l, sc, f),
    grid = posed(b, sampleAnchors(l, sc, f), v.mt_warp),
    tr = mapping(m.maps[k], b, v),
    project = projector(l, sc, f);
  return (p: Point) => {
    const xy = mapPoint(project.from(p), b, grid);
    if (xy.some((n) => n < -0.003 || n > 1.003)) return;
    return mapUV(xy, tr);
  };
}
function MeshGuide({ l, sc, f }: { l: Layer; sc: Scene; f: number }) {
  const b = l.surface!;
  const [moving, change] = useState<Point[]>();
  const { n } = b;
  const { anchors, rest, warp, amount, base, project } = useMemo(() => {
    const anchors = sampleAnchors(l, sc, f),
      rest = posed(b, anchors, 0) ?? lattice(b.box, n),
      warp = posed(b, anchors) ?? rest;
    const amount = clamp(values(l, sc, f).mt_warp, 0, 100),
      base = posed(b, anchors, amount) ?? rest;
    return { anchors, rest, warp, amount, base, project: projector(l, sc, f) };
  }, [l, sc, f, b, n]);
  const shown = moving ?? base;
  const screen = shown.map(project.to);
  const rows = Array.from({ length: n + 1 }, (_, i) => i);
  const index = (i: number, j: number) => i + j * (n + 1);
  const paths = rows
    .map(
      (i) =>
        'M' +
        rows.map((j) => screen[index(i, j)]).join('L') +
        'M' +
        rows.map((j) => screen[index(j, i)]).join('L')
    )
    .join('');
  const major = rows.filter((i) => i % Math.max(1, Math.floor(n / 4)) === 0 || i === n);
  const scale = useEditor((s) => s.ui.fitScale * s.ui.canvasZoom);
  function start(e: PointerEvent, id: number) {
    e.preventDefault();
    e.stopPropagation();
    if (l.lock || e.button !== 0) return;
    if (amount < 1) return say('Raise UV warp above zero before editing');
    const origin = project.from(point(e)),
      preview = proof();
    let last = warp;
    gesture(
      e.nativeEvent,
      (_dx, _dy, ev) => {
        const p = project.from(point(ev));
        if (!p.every(Number.isFinite)) return;
        last = pull(
          warp,
          n,
          id,
          ((p[0] - origin[0]) * 100) / amount,
          ((p[1] - origin[1]) * 100) / amount,
          ev.shiftKey ? 0.68 : 0.33
        );
        const grid = last.map(([x, y], i): Point => [
          rest[i][0] + (x - rest[i][0]) * amount * 0.01,
          rest[i][1] + (y - rest[i][1]) * amount * 0.01,
        ]);
        change(grid);
        preview.next({ id: l.id, grid });
      },
      (did) => {
        preview.end();
        change(undefined);
        if (did)
          mutate(() => {
            const a = L(l.id)?.surface;
            if (a) {
              a.grid = rest;
              a.warp = last;
              a.anchors = anchors;
            }
          });
      },
      'grabbing',
      2,
      () => {
        change(undefined);
        preview.cancel();
      }
    );
  }
  return (
    <svg className={s.mesh} data-uv-mesh="" viewBox={`0 0 ${sc.w} ${sc.h}`}>
      <path
        d={paths}
        fill="none"
        vectorEffect="non-scaling-stroke"
        stroke="#0c1b2e"
        strokeWidth={1.8}
        strokeOpacity={0.55}
      />
      <path
        d={paths}
        fill="none"
        vectorEffect="non-scaling-stroke"
        stroke="#b5fff4"
        strokeWidth={0.82}
        strokeOpacity={0.8}
      />
      {major.flatMap((i) =>
        major.map((j) => {
          const id = index(i, j),
            [x, y] = screen[id];
          return (
            <g
              key={id}
              transform={`translate(${x} ${y})`}
              data-uv-handle={id}
              onPointerDown={(e) => start(e, id)}
            >
              <circle r={10 / scale} fill="transparent" />
              <circle
                r={3.6 / scale}
                vectorEffect="non-scaling-stroke"
                strokeWidth={1.5}
                stroke="#102029"
                fill="#8cffe3"
              />
            </g>
          );
        })
      )}
    </svg>
  );
}
function changeLamp(l: Layer, e: PointerEvent, angle = false) {
  if (e.button !== 0 || l.lock) return;
  e.stopPropagation();
  e.preventDefault();
  const sc = scene(),
    f = readUI().frame,
    inv = dragBasis(l, sc, f),
    m = objectMatrix(l, f, sc),
    start = point(e);
  const cameraInv = world(l, f, sc).multiply(m.inverse());
  const circle = e.currentTarget.closest<HTMLElement>('[data-light-handle]')!;
  const target = angle ? circle.querySelector('i')! : circle,
    old = target.style.transform;
  const preview = proof();
  let x = 0,
    y = 0,
    turn = 0;
  gesture(
    e.nativeEvent,
    (_a, _b, ev) => {
      const last = point(ev);
      x = last[0] - start[0];
      y = last[1] - start[1];
      if (angle) {
        const dx = last[0] - m.e,
          dy = last[1] - m.f;
        turn =
          (Math.atan2(cameraInv.b * dx + cameraInv.d * dy, cameraInv.a * dx + cameraInv.c * dy) * 180) /
          Math.PI;
        target.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
        preview.next({ id: l.id, angle: turn });
      } else {
        target.style.transform = `translate(${-12 + x * zoom()}px,${-12 + y * zoom()}px)`;
        const q = cameraInv.transformPoint({ x: m.e + x, y: m.f + y });
        preview.next({ id: l.id, location: [q.x, q.y] });
      }
    },
    (did) => {
      preview.end();
      target.style.transform = old;
      selectLayer(l.id);
      brush({ tab: 'Light', active: undefined });
      reveal('materials');
      if (did)
        mutate(() => {
          const a = L(l.id)!;
          if (angle) setValue(a, 'lt_angle', turn);
          else {
            setValue(a, 'x', val(a, 'x') + x * inv.a + y * inv.c);
            setValue(a, 'y', val(a, 'y') + x * inv.b + y * inv.d);
          }
        });
      else refresh();
    },
    angle ? 'crosshair' : 'move',
    2,
    () => {
      target.style.transform = old;
      preview.cancel();
    }
  );
}
function Lamp({ l, sc, f, active }: { l: Layer; sc: Scene; f: number; active: boolean }) {
  const p = objectMatrix(l, f, sc),
    camera = p.multiply(world(l, f, sc).inverse()),
    angle = val(l, 'lt_angle', f, sc) + (Math.atan2(camera.b, camera.a) * 180) / Math.PI,
    dir = l.light2?.kind === 'Directional';
  return (
    <div
      data-light-handle={l.id}
      data-lit={active}
      className={s.lamp}
      style={{
        left: (p.e / sc.w) * 100 + '%',
        top: (p.f / sc.h) * 100 + '%',
        color: `rgb(${['lt_r', 'lt_g', 'lt_b'].map((k) => val(l, k, f, sc)).join(',')})`,
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <button aria-label={'Move ' + l.name} type="button" onPointerDown={(e) => changeLamp(l, e)}>
        <svg viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="5" fill="currentColor" />
          {Array.from({ length: 8 }, (_, i) => (
            <path
              key={i}
              d="M12 2V5"
              transform={`rotate(${i * 45} 12 12)`}
              stroke="currentColor"
              strokeWidth="1.4"
            />
          ))}
        </svg>
      </button>
      {dir && (
        <i style={{ transform: `rotate(${angle}deg)` }}>
          <button type="button" aria-label="Aim 2D light" onPointerDown={(e) => changeLamp(l, e, true)} />
        </i>
      )}
      {active && <span>{l.name}</span>}
    </div>
  );
}
export function SurfaceHandles() {
  const tool = useBrush(),
    sc = useEditor(selectScene),
    layer = useEditor(selectCurrent),
    f = useEditor((s) => s.ui.frame),
    can = useEditor(
      (s) =>
        s.ready &&
        !s.playing &&
        !(s.ui.spaceOpen ?? selectScene(s).layers.some((t) => t.space)) &&
        s.ui.mode !== 'edit'
    );
  const ref = useRef<SVGPathElement>(null),
    [cursor, at] = useState<Point>();
  const active = tool.owner === layer?.id && tool.visible && tool.active;
  useEffect(() => {
    if (!active) {
      if (tool.active) brush({ active: undefined });
      return;
    }
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') brush({ active: undefined });
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [tool.active, active]);
  if (!can || !tool.visible) return null;
  if (active === 'Mesh' && layer?.surface) return <MeshGuide key={layer.id} l={layer} sc={sc} f={f} />;
  if (active && layer) {
    const sc2 = scene();
    function down(e: PointerEvent) {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      const pen = cur();
      if (!pen || pen.lock) return;
      const m = workingProject().materials?.find((v) => v.id === pen.surface?.id);
      const preview = proof();
      if (active === 'Paint' && tool.tip === 'Image' && !tool.ref) return say('Choose a stamp image first');
      const trace: Point[] = [];
      const uv = m && pen.surface ? targetUV(pen, m, tool.map, sc2, f) : undefined;
      const d = startDab();
      const push = (ev: { clientX: number; clientY: number }) => {
        const p = point(ev);
        trace.push(p);
        ref.current?.setAttribute('d', 'M' + trace.join('L'));
        if (active === 'Paint' && uv) {
          const v = uv(p);
          if (v) {
            extend(d, v);
            preview.next({ id: pen.id, paint: { key: tool.map, dab: d } });
          }
        }
      };
      push(e);
      const clear = () => ref.current?.removeAttribute('d');
      gesture(
        e.nativeEvent,
        (_x, _y, ev) => push(ev),
        (did) => {
          clear();
          preview.end();
          if (active === 'Cut') {
            if (did) cut(trace);
            brush({ active: undefined });
          } else if (m) {
            if (d.points.length) addDab(m, tool.map, d);
            else say('Paint inside the bound surface');
          }
        },
        'crosshair',
        1,
        () => {
          clear();
          preview.cancel();
        }
      );
    }
    return (
      <svg
        className={s.paint}
        data-paint-on={active}
        viewBox={`0 0 ${sc.w} ${sc.h}`}
        onPointerLeave={() => at(undefined)}
        onPointerMove={(e) => at(point(e))}
        onPointerDown={down}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {cursor && (
          <circle
            cx={cursor[0]}
            cy={cursor[1]}
            r={active === 'Cut' ? 8 : (layer.surface?.box[2] ?? 100) * tool.size * 0.005}
            vectorEffect="non-scaling-stroke"
            stroke="#fdffff"
            fill="none"
          />
        )}
        <path
          ref={ref}
          vectorEffect="non-scaling-stroke"
          fill="none"
          strokeWidth={2}
          stroke={active === 'Cut' ? '#ffe5a1' : tool.color}
          strokeDasharray={active === 'Cut' ? '5 4' : undefined}
        />
      </svg>
    );
  }
  return tool.showLights ? (
    <>
      {sc.layers
        .filter((l) => l.light2 && live(l, f, sc))
        .map((l) => (
          <Lamp l={l} key={l.id} active={l.id === layer?.id} sc={sc} f={f} />
        ))}
    </>
  ) : null;
}
