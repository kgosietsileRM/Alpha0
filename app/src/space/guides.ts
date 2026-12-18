import { motionTrail, type TrailPoint } from './trails';
import { driven } from '@/nodes/runtime';
import { useWork } from './work';
import { readUI } from '@/state/editor';
import { Box3, OrthographicCamera, Raycaster, Vector2, Vector3 } from 'three';
import { clamp } from '@/model/math';
import { location, orientation, xyz, type Lens, type Actor } from './pose';
import type { Stage } from './scene';
import type { ViewName } from './data';
import { useBone } from './selection';

export type Tool3 = 'Move' | 'Rotate' | 'Scale' | 'Navigate';
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Pane extends Frame {
  view: ViewName;
  cam: Lens;
  stage: Stage;
  hits: Hit[];
  only?: Set<string>;
}
type Pt = { x: number; y: number };
export interface Hit extends Pt {
  id: string;
  axis?: number;
  trail?: TrailPoint;
  bone?: number;
  r: number;
  dir?: Pt;
}
export function screen(pos: Vector3, p: Pane) {
  const v = pos.clone().project(p.cam);
  return { x: p.x + ((1 + v.x) * p.w) / 2, y: p.y + ((1 - v.y) * p.h) / 2, visible: Math.abs(v.z) <= 1 };
}
export function units(cam: Lens, pt: Vector3, height: number) {
  return cam instanceof OrthographicCamera
    ? (cam.top - cam.bottom) / cam.zoom / height
    : (2 *
        Math.tan((cam.fov * Math.PI) / 360) *
        Math.max(1, -pt.clone().applyMatrix4(cam.matrixWorldInverse).z)) /
        cam.zoom /
        height;
}
export function pickGuide(p: Pane, pt: Pt): Hit | undefined {
  let best: Hit | undefined,
    dist = Infinity;
  for (const h of p.hits) {
    const d = Math.hypot(pt.x - h.x, pt.y - h.y);
    if (d < h.r && (d < dist || (h.axis !== undefined && best?.axis === undefined))) {
      best = h;
      dist = d;
    }
  }
  return best;
}
export function pick(p: Pane, pt: Pt): Hit | undefined {
  const best = pickGuide(p, pt);
  if (best) return best;
  const hit = surfaceAt(p, pt);
  if (hit) return { ...pt, id: hit.id, r: 0 };
}
/** Focus uses actual intersections and may target a locked layer. It must
 * never pick a gizmo, an invisible material or a transparent card pixel. */
export function surfaceAt(p: Pane, pt: Pt, measure = false) {
  if (pt.x < p.x || pt.x > p.x + p.w || pt.y < p.y || pt.y > p.y + p.h) return;
  const ray = new Raycaster();
  ray.setFromCamera(new Vector2(((pt.x - p.x) * 2) / p.w - 1, 1 - ((pt.y - p.y) * 2) / p.h), p.cam);
  const match = ray.intersectObjects(p.stage.meshes, false).find((m) => {
    const e = p.stage.actors.get(m.object.userData.kineticID)?.e;
    if (
      !e ||
      e.hidden ||
      (!measure && ((!e.layer && !e.generated) || e.layer?.lock)) ||
      (p.only && !p.only.has(e.id))
    )
      return false;
    const mat = (m.object as import('three').Mesh).material;
    const material = Array.isArray(mat) ? mat[m.face?.materialIndex ?? 0] : mat;
    if (material?.visible === false || material?.opacity <= 0.01) return false;
    if (measure) {
      const depth = -m.point.clone().applyMatrix4(p.cam.matrixWorldInverse).z;
      if (depth < p.cam.near || depth >= p.cam.far) return false;
    }
    if (e.o.role === 'Card' && m.uv) {
      const img = (m.object as typeof m.object & { material: { map?: { image: HTMLCanvasElement } } })
        .material.map?.image;
      if (img) {
        const a = img
          .getContext('2d')!
          .getImageData(Math.floor(img.width * m.uv.x), Math.floor(img.height * (1 - m.uv.y)), 1, 1);
        return a.data[3] > 10;
      }
    }
    return true;
  });
  if (match) return { id: String(match.object.userData.kineticID), point: match.point };
}
type Ctx = CanvasRenderingContext2D;
const colors = ['#ff6c64', '#72dda1', '#68abff'];
function line(c: Ctx, a: Pt, b: Pt, color: string, width = 1) {
  c.beginPath();
  c.moveTo(a.x, a.y);
  c.lineTo(b.x, b.y);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
function circle(c: Ctx, p: Pt, r: number, color: string, fill = '#191c22') {
  c.beginPath();
  c.arc(p.x, p.y, r, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = 1.45;
  c.stroke();
}
function segment(c: Ctx, p: Pane, a: Vector3, b: Vector3, color: string, width = 1) {
  const s = screen(a, p),
    t = screen(b, p);
  if (s.visible && t.visible) line(c, s, t, color, width);
}
export function drawGrid(c: Ctx, p: Pane) {
  const d = Math.max(1, p.stage.sc.h),
    step = d / 8,
    side = ['Right', 'Left'].includes(p.view),
    ground = p.view === 'Perspective' || p.view === 'Top';
  const floor = p.view === 'Perspective' ? -0.14 * d : 0;
  const v = (x: number, y: number) =>
    side ? new Vector3(0, y, x) : ground ? new Vector3(x, floor, y) : new Vector3(x, y, 0);
  const depth = p.view === 'Perspective' ? 4 : 1;
  c.save();
  for (let j = -16; j <= 16; j++) {
    const color = j % 4 === 0 ? '#98b2d342' : '#a6b9d520';
    for (let start = -16; start < 16; start += 32 / depth) {
      const a = start * step,
        b = (start + 32 / depth) * step;
      segment(c, p, v(a, j * step), v(b, j * step), j === 0 ? (side ? '#6e9ffa99' : '#f06a6399') : color);
      segment(c, p, v(j * step, a), v(j * step, b), j === 0 ? (ground ? '#6e9ffa99' : '#69d39999') : color);
    }
  }
  c.restore();
}
function triad(c: Ctx, p: Pane, width: number, height: number) {
  const center = { x: width - 35, y: height - 34 };
  c.font = 'bold 9px system-ui';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (let i = 2; i >= 0; i--) {
    const v = xyz()
      .setComponent(i, i === 0 ? 1 : -1)
      .applyQuaternion(p.cam.quaternion.clone().invert());
    const t = { x: center.x + v.x * 20, y: center.y - v.y * 20 };
    if (Math.hypot(v.x, v.y) < 0.1) continue;
    line(c, center, t, colors[i], 1.6);
    circle(c, t, 6.6, colors[i], colors[i]);
    c.fillStyle = '#17202e';
    c.fillText('XYZ'[i], t.x, t.y + 0.4);
  }
  circle(c, center, 2, '#c8d3e2');
}
function frameSelection(c: Ctx, p: Pane, a: Actor) {
  const visual = p.stage.drawables.get(a.e.id);
  if (!visual) return;
  const box = new Box3().setFromObject(visual);
  if (box.isEmpty()) return;
  const vertices = Array.from(
    { length: 8 },
    (_, k) =>
      new Vector3(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z)
  );
  for (let i = 0; i < 8; i++)
    for (const j of [1, 2, 4]) if (!(i & j)) segment(c, p, vertices[i], vertices[i | j], '#ffbc78a5', 1);
}
function icon(c: Ctx, p: Pane, a: Actor, point: Vector3, selected: boolean) {
  const { e, pivot } = a,
    r = e.o.role,
    s = screen(point, p);
  const color = selected
    ? '#ffb46f'
    : r === 'Light'
      ? '#ffda74'
      : r === 'Control'
        ? e.color
        : r === 'Joint'
          ? '#8edccc'
          : '#92b3f7';
  if (r === 'Camera' && p.view !== 'Camera') {
    const d = p.stage.sc.h * 0.27,
      half = e.o.projection === 'Orthographic' ? p.stage.sc.w / 2 : (d * 18) / Math.max(1, e.v.lens),
      h = (half * p.stage.sc.h) / p.stage.sc.w;
    const corners = [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ].map(([i, j]) =>
      new Vector3(((i * half) / e.v.zoom) * 100, ((j * h) / e.v.zoom) * 100, -d)
        .applyQuaternion(orientation(pivot))
        .add(point)
    );
    corners.forEach((v, i) => {
      segment(c, p, point, v, color + 'bb');
      segment(c, p, v, corners[(i + 1) % 4], color + 'cc');
    });
  }
  if (r === 'Light' && ['Directional', 'Spot'].includes(e.o.light || ''))
    segment(
      c,
      p,
      point,
      new Vector3(0, 0, -p.stage.sc.h * 0.23).applyQuaternion(orientation(pivot)).add(point),
      color
    );
  if (r === 'Joint') {
    const tip = screen(a.body.localToWorld(new Vector3(e.v.tip, 0, 0)), p);
    if (s.visible && tip.visible) {
      const dx = tip.x - s.x,
        dy = tip.y - s.y,
        k = clamp(Math.hypot(dx, dy), 1, 1e5),
        w = Math.min(7, 0.12 * k);
      c.beginPath();
      c.moveTo(s.x, s.y);
      c.lineTo(s.x + dx * 0.19 - (dy * w) / k, s.y + dy * 0.19 + (dx * w) / k);
      c.lineTo(tip.x, tip.y);
      c.lineTo(s.x + dx * 0.19 + (dy * w) / k, s.y + dy * 0.19 - (dx * w) / k);
      c.closePath();
      c.fillStyle = color + '6a';
      c.fill();
      c.strokeStyle = color;
      c.lineWidth = 1.5;
      c.stroke();
      for (let i = 0; i < 6; i++)
        p.hits.push({ id: e.id, x: s.x + (dx * i) / 6, y: s.y + (dy * i) / 6, r: 8 });
    }
  }
  if (selected && p.view !== 'Camera' && r === 'Camera') {
    const focus = p.stage.shot.id === e.id ? p.stage.shot.v.focus : e.v.focus;
    if (e.v.dof > 0 && focus > 0) {
      const at = point.clone().add(new Vector3(0, 0, -focus).applyQuaternion(orientation(pivot)));
      const side = new Vector3(p.stage.sc.h * 0.2, 0, 0).applyQuaternion(orientation(pivot));
      c.setLineDash([4, 4]);
      segment(c, p, point, at, '#72eac6bb');
      c.setLineDash([]);
      segment(c, p, at.clone().sub(side), at.clone().add(side), '#72eac6', 1.5);
    }
  }
  for (const id of [e.o.ikTarget, e.o.pole, e.o.target]) {
    const target = p.stage.actors.get(id || '');
    if (!target) continue;
    c.setLineDash([3, 4]);
    segment(c, p, point, location(target.pivot), color + 'be');
    c.setLineDash([]);
  }
  if (!s.visible || e.hidden) return;
  if (!['Camera', 'Joint', 'Control', 'Light'].includes(r)) return;
  p.hits.push({ ...s, id: e.id, r: 12 });
  if (r === 'Control' || r === 'Light') {
    circle(c, s, 9, color, '#191f28cc');
    line(c, { x: s.x - 12, y: s.y }, { x: s.x + 12, y: s.y }, color);
    line(c, { x: s.x, y: s.y - 12 }, { x: s.x, y: s.y + 12 }, color);
  } else if (r === 'Joint') circle(c, s, 4, color);
  else {
    c.fillStyle = '#18253c';
    c.fillRect(s.x - 6, s.y - 4, 12, 8);
    c.strokeStyle = color;
    c.strokeRect(s.x - 6, s.y - 4, 12, 8);
  }
  if ((r === 'Control' || selected) && r !== 'Joint') {
    c.font = '500 10px system-ui';
    c.textAlign = 'center';
    const label = e.name.slice(0, 23),
      w = c.measureText(label).width + 10;
    c.fillStyle = '#141821d9';
    c.fillRect(s.x - w / 2, s.y - 27, w, 15);
    c.fillStyle = color;
    c.fillText(label, s.x, s.y - 16);
  }
}
function handle(c: Ctx, p: Pane, a: Actor, point: Vector3, tool: Tool3, bone: number) {
  const s = screen(point, p);
  if (!s.visible) return;
  const length = clamp(Math.min(p.w, p.h) * 0.21, 32, 61),
    id = a.e.id;
  c.lineCap = 'round';
  c.shadowColor = '#0009';
  c.shadowBlur = 2;
  c.font = 'bold 10px system-ui';
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  for (let i = 0; i < 3; i++) {
    const v = new Vector3().setComponent(i, i ? -1 : 1);
    if (tool === 'Move' && useWork.getState().local) v.applyQuaternion(orientation(a.bones[bone] || a.pivot));
    const vec = v.clone().applyQuaternion(p.cam.quaternion.clone().invert());
    const k = Math.hypot(vec.x, vec.y),
      color = colors[i];
    if (tool === 'Rotate') {
      const radius = length * (0.78 + i * 0.16);
      const start = (i * Math.PI * 2) / 3 - Math.PI * 0.68;
      c.beginPath();
      c.arc(s.x, s.y, radius, start, start + (Math.PI * 2) / 3 - 0.09);
      c.strokeStyle = color;
      c.lineWidth = 3;
      c.stroke();
      for (let j = 0; j < 18; j++) {
        const angle = start + (((Math.PI * 2) / 3) * j) / 18;
        const t = { x: s.x + radius * Math.cos(angle), y: s.y + radius * Math.sin(angle) };
        p.hits.push({ ...t, id, r: 10, axis: i, bone });
        if (j === 9) {
          c.fillStyle = color;
          c.fillText('XYZ'[i], t.x + 11 * Math.cos(angle), t.y + 11 * Math.sin(angle));
        }
      }
      continue;
    }
    if (k < 0.09) continue;
    const dir = { x: vec.x / k, y: -vec.y / k };
    const at = (d: number, delta = 0) => ({
      x: s.x + dir.x * d - dir.y * delta,
      y: s.y + dir.y * d + dir.x * delta,
    });
    const t = at(length);
    line(c, s, t, color, 2.3);
    c.fillStyle = color;
    if (tool === 'Scale') c.fillRect(t.x - 4, t.y - 4, 8, 8);
    else {
      const b = at(length - 10, 4),
        d = at(length - 10, -4);
      c.beginPath();
      c.moveTo(t.x, t.y);
      c.lineTo(b.x, b.y);
      c.lineTo(d.x, d.y);
      c.closePath();
      c.fill();
    }
    for (let j = 14; j <= length + 7; j += 5) p.hits.push({ ...at(j), r: 9, id, axis: i, dir, bone });
    const label = at(length + 10);
    c.fillText('XYZ'[i], label.x, label.y);
  }
  circle(c, s, 5, '#f3f4ff', '#3b424d');
  p.hits.push({ ...s, id, r: 10, axis: 3, bone });
}
function drawTrail(c: Ctx, p: Pane, a: Actor, interactive: boolean) {
  const l = a.e.layer;
  if (!l || a.e.generated || ['x', 'y', 'z'].some((k) => driven(l, k, readUI().frame, p.stage.sc))) return;
  const points = motionTrail(p.stage.sc, l, p.stage.shot.o.projection === 'Orthographic');
  if (!points.length) return;
  c.save();
  c.lineCap = 'round';
  c.shadowColor = '#151520b5';
  c.shadowBlur = 2;
  for (let i = 1; i < points.length; i++)
    segment(c, p, points[i - 1].point, points[i].point, '#ffa965cf', 1.4);
  let previous: Pt | undefined;
  const start = screen(points[0].point, p),
    finish = screen(points.at(-1)!.point, p);
  const closed = start.visible && finish.visible && Math.hypot(start.x - finish.x, start.y - finish.y) < 18;
  for (const pt of points) {
    if (!pt.key) continue;
    const s = screen(pt.point, p);
    if (!s.visible || s.x < 0 || s.y < 0 || s.x > p.w || s.y > p.h) continue;
    if (previous && Math.hypot(s.x - previous.x, s.y - previous.y) < 6 && pt !== points.at(-1)) continue;
    previous = s;
    const end = pt === points[0] || pt === points.at(-1);
    circle(c, s, end ? 4.1 : 3.1, '#ffbd7f', '#392e2a');
    if (end && (!closed || pt === points[0])) {
      c.font = '10px system-ui';
      c.textBaseline = 'middle';
      c.fillStyle = '#ffdbb5';
      c.textAlign = s.x < 32 ? 'left' : s.x > p.w - 32 ? 'right' : 'center';
      c.fillText(
        'F ' + pt.f + (closed ? ' / ' + points.at(-1)!.f : ''),
        s.x,
        s.y + (s.y > p.h - 26 ? -13 : 15)
      );
    }
    if (interactive && !l.lock && pt.f !== readUI().frame) p.hits.push({ ...s, id: l.id, trail: pt, r: 8 });
  }
  c.restore();
}
export function guides(
  c: Ctx,
  p: Pane,
  width: number,
  height: number,
  selected: string,
  tool: Tool3,
  rigs: boolean
) {
  c.save();
  const work = p.view !== 'Camera';
  if (work) triad(c, p, width, height);
  const active = useBone.getState();
  if (rigs)
    for (const a of p.stage.actors.values()) {
      const { e, bones } = a;
      if (e.hidden || e.o.role === 'World' || (p.only && !p.only.has(e.id))) continue;
      if (work || ['Control', 'Joint'].includes(e.o.role))
        icon(c, p, a, location(a.pivot), selected === e.id);
      if (bones.length && (work || selected === e.id)) {
        const set = new Set(bones);
        bones.forEach((bone, i) => {
          const pt = location(bone),
            s = screen(pt, p);
          if (!s.visible) return;
          const color = active.id === e.id && active.index === i ? '#ff9356' : '#8fe4ff';
          if (bone.parent && set.has(bone.parent)) segment(c, p, pt, location(bone.parent), color, 1.5);
          circle(c, s, 2.6, color);
          p.hits.push({ ...s, id: e.id, bone: i, r: 7 });
        });
      }
    }
  for (const id of readUI().sel) {
    if (id === selected || (p.only && !p.only.has(id))) continue;
    const actor = p.stage.actors.get(id);
    if (actor && !actor.e.hidden) frameSelection(c, p, actor);
  }
  const a = p.only && !p.only.has(selected) ? undefined : p.stage.actors.get(selected);
  if (a && a.e.o.role !== 'World' && !a.e.hidden && (work || a.e.o.role !== 'Camera')) {
    if (work && useWork.getState().paths) drawTrail(c, p, a, tool === 'Move');
    frameSelection(c, p, a);
    const bone = active.id === selected && a.bones[active.index] ? active.index : -1;
    if (tool !== 'Navigate' && !a.e.layer?.lock)
      handle(c, p, a, location(a.bones[bone] || a.pivot), tool, bone);
  }
  c.restore();
}

/** Composition marks live exclusively on the editing canvas. */
export function compositionMarks(c: Ctx, frame: Frame, style: 'Thirds' | 'Safe frame' | 'Both' | 'Off') {
  if (style === 'Off') return;
  const { x, y, w, h } = frame;
  c.save();
  c.shadowBlur = 2;
  c.shadowColor = '#0c121a';
  c.lineWidth = 1;
  if (style === 'Both' || style === 'Thirds') {
    for (const v of [1 / 3, 2 / 3]) {
      line(c, { x: x + v * w, y }, { x: x + v * w, y: y + h }, '#ffffff83');
      line(c, { x, y: y + v * h }, { x: x + w, y: y + v * h }, '#ffffff83');
    }
  }
  if (style === 'Both' || style === 'Safe frame') {
    for (const margin of [0.05, 0.1]) {
      c.setLineDash(margin === 0.1 ? [4, 4] : []);
      c.strokeStyle = margin === 0.1 ? '#f7fcffaa' : '#ffe3aae6';
      c.strokeRect(x + margin * w, y + margin * h, w * (1 - 2 * margin), h * (1 - 2 * margin));
    }
  }
  c.restore();
}

/** Editor overlays: a true projection of the active shot's focus rectangle
 * and the vertical frame that will be captured from the working pane. */
export function focusPlane(c: Ctx, p: Pane) {
  const { camera, shot } = p.stage;
  const depth = shot.v.focus;
  if (depth <= camera.near || depth >= camera.far) return;
  const at = new Vector3(0, 0, -depth).applyMatrix4(camera.matrixWorld);
  const halfH = units(camera, at, 2),
    halfW = (halfH * p.stage.sc.w) / p.stage.sc.h;
  const points = [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ].map(([a, b]) => new Vector3(a * halfW, b * halfH, -depth).applyMatrix4(camera.matrixWorld));
  const screenPts = points.map((v) => screen(v, p));
  c.save();
  if (screenPts.every((pt) => pt.visible)) {
    c.beginPath();
    screenPts.forEach(({ x, y }, i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
    c.closePath();
    c.fillStyle = '#4de8bf14';
    c.fill();
    c.strokeStyle = '#6cf3d2b5';
    c.lineWidth = 1;
    c.stroke();
  }
  c.setLineDash([4, 4]);
  segment(c, p, camera.position, at, '#70edceab');
  for (const v of points) segment(c, p, camera.position, v, '#75fee936');
  c.setLineDash([]);
  const center = screen(at, p);
  if (center.visible) {
    circle(c, center, 4, '#91ffdc', '#174841');
    c.font = '10.5px system-ui';
    c.fillStyle = '#b4ffe5';
    c.shadowColor = '#030c11';
    c.shadowBlur = 3;
    c.textAlign = 'center';
    c.fillText('Focus · ' + Math.round(depth) + ' px', clamp(center.x, 60, p.w - 60), center.y + 18);
  }
  c.restore();
}
export function frameGate(c: Ctx, p: Pane) {
  const sc = p.stage.sc,
    w = (p.h * sc.w) / sc.h,
    x = (p.w - w) * 0.5;
  c.save();
  c.fillStyle = '#07091284';
  if (x > 0) {
    c.fillRect(0, 0, x, p.h);
    c.fillRect(p.w - x, 0, x, p.h);
  }
  const gate = { x, y: 0, w, h: p.h };
  c.lineWidth = 1;
  c.strokeStyle = '#ffcf9f90';
  c.strokeRect(x + 0.5, 0.5, w - 1, p.h - 1);
  compositionMarks(c, gate, useWork.getState().guides);
  if (x < 0) {
    c.font = '10px system-ui';
    c.fillStyle = '#fff1df';
    c.textAlign = 'center';
    c.shadowColor = '#101018';
    c.shadowBlur = 3;
    c.fillText('↔  Output extends past edges', p.w / 2, p.h - 13);
  }
  c.restore();
}
