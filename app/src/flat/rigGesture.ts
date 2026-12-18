import { moveRest, restHandle, restJoints, aim } from '@/puppet/handles';
import { rigHit, targetPoints } from './rigHit';
import { trailHit } from './rigCursor';
import { go } from '@/engine/transport';
import { contactAt, poseTime } from '@/puppet/time';
import { assignGoal, paintSurface, cancelPose } from '@/puppet/edit';
import { settings } from '@/puppet/session';
import { magnetKey } from '@/puppet/types';
import { editableAngle, surfaceFor } from '@/puppet/performance';
import { driven, layerAt } from '@/nodes/runtime';
import { reachPose } from './reach';
import { $ } from '@/app/dom';
import { gesture } from '@/app/gesture';
import { say } from '@/app/overlays';
import { paintOverlay, paintPreview, rigPlane, skinBox } from '@/engine/compositor';
import { val } from '@/model/interpolate';
import { clamp, mod, rnd } from '@/model/math';
import type { Layer, Point } from '@/model/types';
import { scene, setValue } from '@/state/access';
import { patchUI, readUI } from '@/state/editor';
import { assertEditable, begin, commit, mutate } from '@/state/history';
import {
  appendBone,
  channel,
  distance,
  identity,
  MAX_BONES,
  MAX_STAMPS,
  restAt,
  selectedBone,
  unapply,
} from './rig';
import { bindPart, pickBone } from './rigActions';
import { fieldFor, posed } from './skin';

export function startBoneGesture(
  l: Layer,
  e: PointerEvent,
  point: (ev: PointerEvent) => DOMPoint,
  pick: (p: DOMPoint, skip: Layer) => Layer | undefined
) {
  const ui = readUI(),
    sc = scene(),
    rig = l.skeleton,
    tool = ui.rigTool;
  if (!rig || !assertEditable(l)) return;
  // Canvas gestures should return shortcut focus to the editor even if a
  // checkbox/combobox previously owned it.
  if (document.activeElement instanceof HTMLElement && document.activeElement.closest('#controls'))
    document.activeElement.blur();
  const f = ui.frame,
    plane = rigPlane(l, sc, f);
  if (!plane) return say('Turn the artwork toward the camera', 'Info');
  const at = (ev: PointerEvent): Point => {
    const p = point(ev);
    return [p.x, p.y];
  };
  const screen = (p: Point) => plane.screen(...p),
    local = (ev: PointerEvent) => plane.local(...at(ev));
  const poses = tool === 'rest' ? restJoints(rig.bones) : posed(l, sc, f),
    k = ui.fitScale * ui.canvasZoom;
  const start = at(e),
    origin = local(e),
    touch = e.pointerType === 'touch';
  const selected = selectedBone(l, ui.bone2);
  if (e.ctrlKey || e.metaKey) {
    const dot = trailHit(start, touch);
    if (dot) {
      go(dot.frame);
      return;
    }
  }
  const targets = tool === 'reach' ? targetPoints(l, sc, f, poses) : [];
  const {
    hit,
    mark,
    radius: hitRadius,
  } = rigHit(poses, targets, screen, start, selected?.id, tool, k, touch);
  if (selected && ui.puppet.pivot) {
    const handle = ui.puppet.pivot,
      joint = poses.find((p) => p.bone.id === selected.id);
    if (!joint) return;
    mutate(
      () => {
        selected[handle] = unapply(joint.matrix, origin);
        settings({ pivot: undefined });
      },
      handle === 'pivot' ? 'Pivot placed' : 'Centre placed'
    );
    return;
  }
  if (tool === 'rest') {
    const mark = restHandle(poses, start, screen, selected?.id, hitRadius);
    if (!mark) {
      if (hit) pickBone(hit.p.bone);
      else say('Drag an endpoint to edit the rest skeleton', 'Bone');
      return;
    }
    const bone = mark.t.bone;
    pickBone(bone);
    const update = moveRest(l, bone, mark.end, ui.puppet.linked && !e.altKey, (k) => !!driven(l, k, f, sc));
    let valid = false;
    gesture(
      e,
      (_x, _y, ev, first) => {
        if (first) begin();
        const p = local(ev);
        if (update([p[0] - origin[0], p[1] - origin[1]], ev.shiftKey)) {
          valid = true;
          paintPreview(true);
        }
      },
      (did) => {
        if (!did) return;
        if (valid) commit();
        else {
          cancelPose();
          say('A bone cannot collapse to a point', 'Info');
        }
      },
      'move',
      2,
      cancelPose
    );
    return;
  }
  if (tool === 'add') {
    if (rig.bones.length >= MAX_BONES) return say('This rig has 64 bones', 'Info');
    const near = poses.find((p) => distance(screen(p.b), start) < hitRadius);
    const parent = e.altKey ? undefined : e.shiftKey ? poses.find((p) => p.bone.id === selected?.id) : near;
    if (parent && !rig.bones.some((b) => b.id === parent.bone.id))
      return say('Extend this bone in the graph', 'Lock');
    const basis = parent?.matrix || identity,
      from = parent ? parent.b : origin,
      head = screen(from);
    const guide = $('overlay'),
      ctx = guide.getContext('2d')!;
    gesture(
      e,
      (_dx, _dy, ev) => {
        paintOverlay();
        ctx.save();
        ctx.scale(guide.width / sc.w, guide.height / sc.h);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(...head);
        ctx.lineTo(...at(ev));
        ctx.strokeStyle = '#15151b';
        ctx.lineWidth = 6 / k;
        ctx.stroke();
        ctx.strokeStyle = '#ffc078';
        ctx.lineWidth = 3 / k;
        ctx.stroke();
        for (const p of [head, at(ev)]) {
          ctx.beginPath();
          ctx.arc(...p, 5 / k, 0, 2 * Math.PI);
          ctx.fillStyle = '#2b2425';
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      },
      (moved, ev) => {
        if (!moved || distance(head, at(ev)) < 5 / k) {
          if (hit) pickBone(hit.p.bone);
          paintOverlay();
          return;
        }
        mutate(() => {
          const a = unapply(basis, from),
            b = unapply(basis, local(ev));
          const bone = appendBone(l, a, b, parent?.bone.id);
          if (bone) pickBone(bone);
        });
      },
      'bone',
      3,
      cancelPose
    );
    return;
  }
  if (!selected) return;
  if (tool === 'bind') return bindPart(l, pick(point(e), l));
  if (tool === 'weights') {
    const mesh = fieldFor(l, sc, f, skinBox(l, sc, f), true, ui.puppet.layer);
    const surface = surfaceFor(l, sc, f, ui.puppet.layer);
    if (!mesh) return say('Bind the active artwork in Skin first', 'Info');
    if (surface) return paintSurface(l, selected, surface, mesh, e, local, plane, k);
    if (ui.puppet.layer) return say('Bind this part in Skin before painting', 'Info');
    const radius = ui.brushRadius;
    let last: Point | undefined,
      full = false;
    function stamp(ev: PointerEvent) {
      const p = restAt(mesh!, local(ev));
      if (!p.every((v) => Math.abs(v) <= 1e7)) return;
      if (last && distance(p, last) < radius * 0.22) return;
      const marks = (rig!.weights ??= []);
      const count = last ? clamp(Math.ceil(distance(p, last) / (0.34 * radius)), 1, 32) : 1;
      for (let i = 1; i <= count; i++) {
        const pos: Point = last
          ? [last[0] + ((p[0] - last[0]) * i) / count, last[1] + ((p[1] - last[1]) * i) / count]
          : p;
        if (ev.shiftKey) rig!.weights = rig!.weights?.filter((m) => distance(m.point, pos) > radius);
        else if (marks.length < MAX_STAMPS)
          marks.push({ bone: selected!.id, point: [rnd(pos[0]), rnd(pos[1])], radius, strength: 0.92 });
        else full = true;
      }
      last = p;
      paintPreview(true);
    }
    begin();
    stamp(e);
    gesture(
      e,
      (_x, _y, ev) => stamp(ev),
      () => commit(full ? 'Weight brush limit · Shift-paint to erase' : undefined),
      'weights',
      1,
      cancelPose
    );
    return;
  }
  // Allow the diamond itself to be dragged even if an unreachable target
  // lies outside the length of the arm. Prefer an end-effector to a weld
  // sharing the same location, then the nearest registration.
  if (tool === 'reach') {
    const selectedTip = poses.find((p) => p.bone.id === selected.id);
    const freeTip =
      mark &&
      selectedTip &&
      mark.m.kind === 'Weld' &&
      rig.magnets?.some((m) => m.free && m.kind === 'Tip' && m.bone === selected.id) &&
      distance(screen(selectedTip.b), start) < hitRadius;
    if (mark && !freeTip) {
      const { m, target } = mark;
      pickBone(selectedBone(l, m.bone));
      if (m.locked) return say('Unlock the effector before posing it', 'Lock');
      if (driven(l, magnetKey(m, 'x'), f, sc) || driven(l, magnetKey(m, 'y'), f, sc))
        return say('This target is wired in the graph', 'Lock');
      gesture(
        e,
        (_x, _y, ev, first) => {
          if (first) begin();
          const q = local(ev);
          assignGoal(l, m, poses, aim(target, origin, q, ev.shiftKey));
          paintPreview(true);
        },
        (did) => {
          if (did) commit();
        },
        'reach',
        2,
        cancelPose
      );
      return;
    }
  }
  if (!hit) {
    say('Drag a bone to pose it', 'Bone');
    return;
  }
  const joint = hit.p,
    b = rig.bones.find((t) => t.id === joint.bone.id);
  if (!b) return say('Edit this procedural bone in the graph', 'Lock');
  if (tool === 'reach') {
    const upper = poses.find((p) => p.bone.id === b.parent);
    if (!upper || !reachPose(upper, joint, joint.b))
      return say('Drag a bone with a separate parent joint', 'Bone');
    pickBone(b);
    const magnet = rig.magnets?.find((m) => m.bone === b.id && m.kind === 'Tip');
    if (magnet?.locked) return say('Unlock the effector before posing it', 'Lock');
    const procedural = layerAt(l, sc, f).skeleton?.magnets?.find((m) => m.bone === b.id && m.kind === 'Tip');
    if (procedural && !magnet) return say('This target is wired in the graph', 'Lock');
    if (magnet?.free) {
      if (!contactAt(magnet, poseTime(rig.loop, f)) || val(l, magnetKey(magnet, 'on'), f, sc) < 0.5)
        return say('Enable this contact or move inside its timing bar', 'Info');
      const channels = poses
        .filter((t) => magnet.group.includes(t.bone.id))
        .map((t) => ({ t, k: editableAngle(l, t.bone, sc, f) }));
      if (!channels.some((z) => z.k)) return say('Choose Offset on the wired joint to pose it', 'Lock');
      const initial = Object.fromEntries(channels.flatMap(({ k }) => (k ? [[k, val(l, k, f, sc)]] : [])));
      gesture(
        e,
        (_x, _y, ev, first) => {
          if (first) begin();
          const p = local(ev),
            next = posed(
              l,
              sc,
              f,
              {
                id: magnet.id,
                flip: ev.altKey,
                target: aim(joint.b, origin, p, ev.shiftKey),
              },
              initial
            );
          for (const { t, k } of channels)
            if (k) {
              const q = next.find((a) => a.bone.id === t.bone.id);
              if (q) setValue(l, k, initial[k] + q.angle - t.angle);
            }
          paintPreview(true);
        },
        (did) => {
          if (did) commit();
        },
        'reach',
        2,
        cancelPose
      );
      return;
    }
    if (magnet && !magnet.free) {
      if (driven(l, magnetKey(magnet, 'x'), f, sc) || driven(l, magnetKey(magnet, 'y'), f, sc))
        return say('This target is wired in the graph', 'Info');
      gesture(
        e,
        (_x, _y, ev, first) => {
          if (first) begin();
          const p = local(ev);
          assignGoal(l, magnet, poses, aim(joint.b, origin, p, ev.shiftKey));
          paintPreview(true);
        },
        (did) => {
          if (did) commit();
        },
        'reach',
        2,
        cancelPose
      );
      return;
    }
    const one = editableAngle(l, upper.bone, sc, f),
      two = editableAngle(l, b, sc, f);
    if (!one || !two) return say('Choose Offset on the wired joint to pose it', 'Lock');
    const channels = [one, two],
      angles = channels.map((k) => val(l, k)),
      changes = [0, 0];
    gesture(
      e,
      (_x, _y, ev, first) => {
        const cursor = local(ev),
          goal: Point = aim(joint.b, origin, cursor, ev.shiftKey);
        const delta = reachPose(upper, joint, goal, ui.bendSide, ev.altKey);
        if (!delta) return;
        if (first) begin();
        channels.forEach((k, i) => {
          changes[i] += mod(delta[i] - changes[i] + 180, 360) - 180;
          setValue(l, k, angles[i] + changes[i]);
        });
        paintPreview(true);
      },
      (did) => {
        if (did) commit();
      },
      'reach',
      2,
      cancelPose
    );
    return;
  }
  pickBone(b);
  const base = unapply(joint.basis, origin),
    turn = editableAngle(l, b, sc, f);
  const x = val(l, channel(b, 'x')),
    y = val(l, channel(b, 'y')),
    angle = val(l, turn ?? channel(b));
  const move = tool === 'move' || e.altKey || distance(start, screen(joint.a)) < 6 / k;
  if (!move && !turn) return say('This joint is protected. Set Driver to Offset to correct it.', 'Lock');
  if (move && [channel(b, 'x'), channel(b, 'y')].some((k) => driven(l, k, f, sc)))
    return say('This joint position is driven by the graph', 'Lock');
  const rotation = (p: Point) => (Math.atan2(p[1] - joint.pivot[1], p[0] - joint.pivot[0]) * 180) / Math.PI;
  let previous = rotation(origin),
    total = angle;
  gesture(
    e,
    (_dx, _dy, ev, first) => {
      if (first) begin();
      const p = local(ev);
      if (move) {
        const q = unapply(joint.basis, p);
        setValue(l, channel(b, 'x'), x + q[0] - base[0]);
        setValue(l, channel(b, 'y'), y + q[1] - base[1]);
        patchUI({ prop: channel(b, 'x') });
      } else {
        const now = rotation(p);
        total += mod(now - previous + 180, 360) - 180;
        previous = now;
        setValue(l, turn!, ev.shiftKey ? Math.round(total / 15) * 15 : total);
      }
      paintPreview(true);
    },
    (did) => {
      if (did) commit();
    },
    move ? 'move' : 'rotate',
    2,
    cancelPose
  );
}
