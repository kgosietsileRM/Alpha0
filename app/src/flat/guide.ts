import { paintHeat } from '@/puppet/heat';
import { surfaceFor } from '@/puppet/performance';
import { apply } from '@/puppet/kinematics';
import { drawTrail, trailDots } from '@/puppet/trail';
import { targetPoints } from './rigHit';
import { showBoard } from './rigCursor';
import { restJoints } from '@/puppet/handles';
import type { Layer, Point, Scene } from '@/model/types';
import { clamp } from '@/model/math';
import type { EditorUI } from '@/state/view';
import { posed } from './skin';
import { selectedBone, type SkinMesh } from './rig';
export interface Plane2 {
  screen: (x: number, y: number) => Point;
  local: (x: number, y: number) => Point;
}
export function rigGuides(
  ctx: CanvasRenderingContext2D,
  sc: Scene,
  l: Layer,
  ui: EditorUI,
  k: number,
  plane: Plane2,
  mesh?: SkinMesh
) {
  const rest = ui.rigTool === 'rest';
  const joints = rest ? restJoints(l.skeleton!.bones) : posed(l, sc, ui.frame),
    current = selectedBone(l, ui.bone2)?.id;
  const screen = (p: Point) => plane.screen(...p);
  const surface = mesh ? surfaceFor(l, sc, ui.frame, ui.puppet.layer) : undefined;
  const marks = rest || mesh ? [] : targetPoints(l, sc, ui.frame, joints);
  const dots =
    ui.puppet.trail && current && ['pose', 'reach', 'move'].includes(ui.rigTool)
      ? trailDots(l, sc, current, ui.frame, ui.puppet)
      : [];
  showBoard({
    layer: l.id,
    frame: ui.frame,
    tool: ui.rigTool,
    k,
    plane,
    joints,
    marks,
    dots,
    surface,
    mesh,
    vertices: surface && ui.puppet.meshTool !== 'Paint' ? mesh?.vertices.map(screen) : undefined,
  });
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  function circle(p: Point, r: number, c: string, border = '#141822') {
    ctx.beginPath();
    ctx.arc(...p, r / k, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.8 / k;
    ctx.stroke();
  }
  function line(points: Point[], color: string, w = 1.4, dash = false) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const p of points.slice(1)) ctx.lineTo(...p);
    if (dash) ctx.setLineDash([4 / k, 4 / k]);
    ctx.strokeStyle = color;
    ctx.lineWidth = w / k;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (dots.length) drawTrail(ctx, dots, ui.frame, k, ui.puppet.trailStep);
  if (mesh) {
    const which = joints.findIndex((p) => p.bone.id === current);
    if (ui.puppet.heat) paintHeat(ctx, sc, mesh, which, screen, surface);
    if (surface && (ui.puppet.wire || ui.puppet.meshTool !== 'Paint')) {
      ctx.beginPath();
      for (let i = 0; i < mesh.faces.length; i += 3) {
        ctx.moveTo(...screen(mesh.vertices[mesh.faces[i]]));
        ctx.lineTo(...screen(mesh.vertices[mesh.faces[i + 1]]));
        ctx.lineTo(...screen(mesh.vertices[mesh.faces[i + 2]]));
        ctx.closePath();
      }
      ctx.strokeStyle = '#ecf5ff66';
      ctx.lineWidth = 0.7 / k;
      ctx.stroke();
      if (ui.puppet.meshTool !== 'Paint')
        for (const v of mesh.vertices) circle(screen(v), 1.35, '#fbf7ff', '#20233070');
    }
    for (const p of surface?.pins ?? []) {
      const a = screen(mesh.vertices[p.index]);
      circle(a, 5, '#142533', '#fff');
      circle(a, 3.5 * p.strength, '#fff1a0', '#24212c');
    }
    ctx.globalAlpha = 0.6;
  }
  for (const p of joints) {
    const parent = joints.find((a) => a.bone.id === p.bone.parent);
    if (parent) line([screen(parent.b), screen(p.a)], '#fff9', 1.4, true);
  }
  for (const p of [...joints].sort((a, b) => Number(a.bone.id === current) - Number(b.bone.id === current))) {
    const on = p.bone.id === current,
      tint = rest ? (on ? '#ffcc78' : '#bfb1ff') : on ? '#ff945f' : '#79ead4',
      a = screen(p.a),
      b = screen(p.b);
    if (on && ui.rigTool === 'reach' && p.bone.parent) {
      const parent = joints.find((q) => q.bone.id === p.bone.parent);
      if (parent) line([screen(parent.a), b], '#ffd397aa', 1.3, true);
      circle(b, 10, '#ff9b5518', '#ffcb86');
    }
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      len = Math.hypot(dx, dy) || 1;
    const r = clamp(len * k * 0.098, 3, 8) / k,
      u = a[0] + dx * 0.23,
      v = a[1] + dy * 0.23;
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(u + (dy / len) * r, v - (dx / len) * r);
    ctx.lineTo(...b);
    ctx.lineTo(u - (dy / len) * r, v + (dx / len) * r);
    ctx.closePath();
    ctx.fillStyle = tint + 'ce';
    ctx.fill();
    ctx.strokeStyle = '#141822';
    ctx.lineWidth = 3 / k;
    ctx.stroke();
    ctx.strokeStyle = tint;
    ctx.lineWidth = 1.3 / k;
    ctx.stroke();
    circle(b, on ? 4.6 : 3.6, '#171820', tint);
    circle(a, on ? 6.7 : 5, tint);
    circle(a, 1.65, '#15161b');
    if (rest && on) {
      const r = 5.8 / k;
      ctx.fillStyle = '#161924';
      ctx.strokeStyle = tint;
      ctx.lineWidth = 2 / k;
      ctx.fillRect(b[0] - r, b[1] - r, r * 2, r * 2);
      ctx.strokeRect(b[0] - r, b[1] - r, r * 2, r * 2);
      circle(b, 2, tint);
    }
  }
  ctx.globalAlpha = 1;
  const active = joints.find((j) => j.bone.id === current);
  if (active && !mesh) {
    const b = active.bone;
    if (!rest && b.limits && b.limits[1] - b.limits[0] < 360) {
      const p = screen(active.pivot),
        q = screen(active.b),
        rad = Math.atan2(q[1] - p[1], q[0] - p[0]) - (active.angle * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(...p, 20 / k, rad + (b.limits[0] * Math.PI) / 180, rad + (b.limits[1] * Math.PI) / 180);
      ctx.strokeStyle = '#ffcb85';
      ctx.lineWidth = 2 / k;
      ctx.stroke();
    }
    if (b.pivot || b.swing === 'Soft') {
      const p = screen(active.pivot);
      line([p, screen(active.a)], '#feeab1', 1, true);
      circle(p, 5, '#131722', '#feeab1');
      circle(p, 1.8, '#ffb660');
    }
    if (b.centre) {
      const [x, y] = screen(apply(active.matrix, b.centre));
      circle([x, y], 6, '#14171b', '#a89fff');
      line(
        [
          [x - 4 / k, y],
          [x + 4 / k, y],
        ],
        '#e5dbff'
      );
      line(
        [
          [x, y - 4 / k],
          [x, y + 4 / k],
        ],
        '#e5dbff'
      );
    }
  }
  for (const { m, p: anchor, target: goal, on } of marks) {
    const p = screen(anchor),
      [x, y] = screen(goal),
      r = (m.plant ? 9.5 : 8) / k;
    const tint = !on ? '#b0b5c0' : m.plant ? '#ffe094' : m.mode === 'Hard' ? '#98ffe9' : '#cec0ff';
    line([p, [x, y]], on ? '#ffb474' : '#d9d9d980', 1.6, true);
    const square: Point[] = [
      [x - r, y],
      [x, y - r],
      [x + r, y],
      [x, y + r],
      [x - r, y],
    ];
    line(square, '#181a22', 4);
    line(square, tint, 2);
    circle([x, y], 2.7, tint);
    if (m.plant) {
      const base: Point[] = [
        [x - r, y + r + 2 / k],
        [x + r, y + r + 2 / k],
      ];
      line(base, '#181a22', 4);
      line(base, tint, 2);
    }
  }
  ctx.restore();
}
