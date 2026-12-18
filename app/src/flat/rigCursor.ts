import type { Point } from '@/model/types';
import type { Posed, SkinMesh } from './rig';
import { distance, selectedBone } from './rig';
import { rigHit, type Targets } from './rigHit';
import type { Plane2 } from './guide';
import { dragging } from '@/app/gesture';
import { editor, readUI } from '@/state/editor';
import type { EditorUI } from '@/state/view';
import { cur, scene } from '@/state/access';
import type { Surface } from '@/puppet/types';
import { nearVertex, restHandle, sampleInfluence } from '@/puppet/handles';
import { nearDot, type Dot } from '@/puppet/trail';

/** Hover reads an immutable description of the most recent overlay. Pointer
 * movement never needs to rerender a scene, evaluate a graph, or solve IK. */
interface Board {
  layer: string;
  frame: number;
  tool: EditorUI['rigTool'];
  k: number;
  plane: Plane2;
  joints: Posed[];
  marks: Targets;
  dots: Dot[];
  surface?: Surface;
  mesh?: SkinMesh;
  vertices?: Point[];
}
let board: Board | undefined;
export function showBoard(data?: Board) {
  board = data;
}
export function trailHit(p: Point, touch = false) {
  const ui = readUI();
  if (
    !ui.puppet.trail ||
    board?.layer !== ui.rigLayer ||
    !board ||
    board.frame !== ui.frame ||
    board.tool !== ui.rigTool
  )
    return;
  return nearDot(board.dots, p, ui.frame, (touch ? 17 : 10) / board.k);
}
const pc = (v: number) => `${Math.round(v * 100)}%`;
const coord = (p: Point) => `${Math.round(p[0])}, ${Math.round(p[1])}`;
export function rigCursor(e?: PointerEvent, p?: Point) {
  const meter = document.getElementById('rig-hint'),
    halo = document.getElementById('rig-halo');
  if (!meter || !halo) return;
  meter.hidden = halo.hidden = true;
  if (!e || !p || !board || editor().playing) return;
  const ui = readUI(),
    l = cur();
  if (
    !l?.skeleton ||
    ui.tool !== 'select' ||
    ui.rigLayer !== board.layer ||
    board.frame !== ui.frame ||
    board.tool !== ui.rigTool
  )
    return;
  const { plane, joints, marks, k, tool, mesh, surface, vertices } = board,
    u = ui.puppet;
  const screen = (p: Point) => plane.screen(...p);
  const local = plane.local(...p),
    selected = joints.find((t) => t.bone.id === selectedBone(l, ui.bone2)?.id);
  const tap = e.pointerType === 'touch';
  const tag = (title: string, detail: string, q?: Point, c = '#ffb788', size = 18) => {
    meter.firstElementChild!.textContent = title;
    meter.lastElementChild!.textContent = detail;
    meter.style.color = c;
    meter.hidden = false;
    if (q && q.every(Number.isFinite)) {
      const sc = scene();
      Object.assign(halo.style, {
        left: `${(q[0] * 100) / sc.w}%`,
        top: `${(q[1] * 100) / sc.h}%`,
        color: c,
        width: `${size}px`,
        height: `${size}px`,
      });
      halo.hidden = false;
    }
  };
  if (l.lock) return tag(l.name, 'Locked');
  const dot = (e.ctrlKey || e.metaKey) && trailHit(p, tap);
  if (dot) return tag(`Frame ${dot.frame}`, `${dot.key ? 'Key · ' : ''}Click to visit`, dot.p, '#b5edff', 14);
  if (u.pivot && selected) return tag(selected.bone.name, `Place ${u.pivot} · ${coord(local)}`, p, '#cdbbff');
  if (tool === 'rest') {
    const mark = restHandle(joints, p, screen, selected?.bone.id, (tap ? 22 : 13) / k);
    if (mark)
      return tag(
        mark.t.bone.name,
        `${mark.end === 'a' ? 'Start' : 'End'} · ${coord(mark.t[mark.end])}`,
        screen(mark.t[mark.end]),
        '#ffe19e'
      );
    if (dragging && selected) return tag(selected.bone.name, `Rest · ${coord(local)}`);
  }
  if (tool === 'weights' && mesh && selected) {
    if (surface && vertices && u.meshTool !== 'Paint') {
      // Once dragging, match the vertex used on pointer-up. In a dense
      // mesh several potential new homes can be inside the old pin's halo.
      const placing = dragging && u.meshTool === 'Pin';
      const pin = placing ? undefined : nearVertex(vertices, p, surface.pins, (tap ? 22 : 11) / k);
      const i = u.meshTool === 'Unpin' ? pin : (pin ?? nearVertex(vertices, p));
      if (i === undefined) return tag('Unpin', 'Point at a pin', undefined, '#ffb088');
      const current = surface.pins.find((a) => a.index === i);
      const action =
        u.meshTool === 'Unpin' ? 'Remove' : current ? (placing ? 'Pinned' : 'Drag to move') : 'Pin';
      return tag(
        `Vertex ${i}`,
        placing && !current ? 'Drop here' : `${action} · ${pc(current?.strength ?? u.pinStrength)}`,
        vertices[i],
        current ? '#ffe29a' : '#a6ffe0',
        16
      );
    }
    const v = sampleInfluence(mesh, surface, joints.indexOf(selected), local);
    const op = surface
      ? e.altKey
        ? 'Sample'
        : e.shiftKey
          ? 'Subtract'
          : u.operation
      : e.shiftKey
        ? 'Erase'
        : 'Add';
    return tag(
      selected.bone.name,
      `${op} · ${v === undefined ? 'Outside art' : pc(v)}${dragging && u.draft ? ` · ${u.draft.touched.size} vertices` : ''}`,
      undefined,
      op === 'Subtract' || op === 'Erase' ? '#ffa076' : '#92ead5'
    );
  }
  if (tool === 'bind' && selected) return tag(selected.bone.name, 'Choose a cutout');
  const { mark, hit } = rigHit(joints, marks, screen, p, selected?.bone.id, tool, k, tap);
  const target =
    tool === 'reach' &&
    (dragging ? (marks.find((t) => t.m.bone === ui.bone2 && t.m.kind === 'Tip') ?? mark) : mark);
  const heldFree =
    target &&
    target.m.kind === 'Weld' &&
    selected &&
    distance(screen(selected.b), p) * k < (tap ? 22 : 13) &&
    l.skeleton.magnets?.some((t) => t.bone === selected.bone.id && t.kind === 'Tip' && t.free);
  if (target && !heldFree) {
    const { m, tip, p: start, target: q, on } = target,
      d = distance(start, q);
    const state = m.locked ? 'Locked' : !on ? 'Off' : d < 0.1 ? 'On target' : `${d.toFixed(1)} px gap`;
    return tag(
      tip.bone.name,
      `${m.plant ? 'Plant' : m.kind} · ${state}`,
      screen(q),
      !on ? '#c2c6ce' : d > 1 ? '#ffac74' : '#8af2cf',
      24
    );
  }
  if (tool === 'add') return tag('Draw bone', `${coord(local)} · Alt for root`);
  const t = dragging ? selected : hit?.p;
  if (!t) return;
  if (tool === 'rest') return tag(t.bone.name, `Rest · ${distance(t.bone.a, t.bone.b).toFixed(1)} px`);
  const moving = tool === 'move' || e.altKey || distance(p, screen(t.a)) * k < 6;
  const turn = tool === 'reach' ? 'IK' : moving ? 'Move' : 'Turn';
  const lim = t.bone.limits?.some((v) => Math.abs(t.angle - v) < 1e-4);
  return tag(
    t.bone.name,
    `${turn} · ${t.angle.toFixed(1)}°${lim ? ' · Limit' : ''}`,
    dragging ? undefined : screen(moving && tool !== 'reach' ? t.a : t.b),
    lim ? '#ffc17f' : '#a1f3e0'
  );
}
