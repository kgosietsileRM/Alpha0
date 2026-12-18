import type { Plane2 } from '@/flat/guide';
import { nearVertex, radiusAt, slidePin, sampleInfluence } from './handles';
import { say } from '@/app/overlays';
import { gesture } from '@/app/gesture';
import { paintPreview, paintOverlay, world } from '@/engine/compositor';
import { pause } from '@/engine/transport';
import { channel, selectedBone, restAt, distance, type SkinMesh } from '@/flat/rig';
import { clamp, mix, rnd } from '@/model/math';
import { prop } from '@/model/tracks';
import { val } from '@/model/interpolate';
import type { Layer, Point, Bone2 } from '@/model/types';
import { driven } from '@/nodes/runtime';
import { put, scene, setValue, cur } from '@/state/access';
import { editFrame, editor, readUI } from '@/state/editor';
import { assertEditable, mutate } from '@/state/history';
import { faceChannels, magneticTracks, poseChannels } from './author';
import { blinkKey, faceKey, viewKey, magnetKey, type Surface, type Values, type Magnet } from './types';
import { poseTime, jointLimit } from './time';
import { brushIndex, sampleWeights, setPin, writeWeights } from './weights';
import { settings } from './session';
import { surfaceFor, toLocal } from './performance';
import { unapply, type Posed } from './kinematics';

export function writePose(l: Layer, values: Values, key = false) {
  const r = l.skeleton!,
    ui = readUI(),
    at = editFrame(),
    f = poseTime(r.loop, at);
  for (const [k, v] of Object.entries(values)) {
    if (driven(l, k, at, scene())) continue;
    const bone = r.bones.find((b) => channel(b) === k);
    const n = bone ? jointLimit(bone, v) : v;
    const hold =
      k === viewKey ||
      k.endsWith('_on') ||
      ui.puppet.hold ||
      (k === faceKey && (!r.faceTiming || r.faceTiming === 'Stepped'));
    if (key) put(l, k, f, n, hold ? 'Hold' : ui.ease);
    else {
      setValue(l, k, n);
      if (hold) {
        const at = prop(l, k).keys.find((z) => z.f === f);
        if (at) at.e = 'Hold';
      }
    }
  }
}
export function keyPose(l: Layer, mode = 'full') {
  const ui = readUI(),
    f = ui.frame,
    rig = l.skeleton!,
    b = selectedBone(l, ui.bone2);
  const ids = new Set([b?.id, ...(ui.puppet.selection ?? [])]);
  const group = rig.bones.filter((b) => mode === 'full' || ids.has(b.id));
  if (mode === 'face') faceChannels(l);
  const ks =
    mode === 'face'
      ? [faceKey, blinkKey]
      : mode === 'contacts'
        ? (rig.magnets ?? []).filter((m) => ids.has(m.bone)).flatMap(magneticTracks)
        : poseChannels(l, group, mode === 'full');
  const values = Object.fromEntries(ks.map((k) => [k, val(l, k, f)]));
  writePose(l, values, true);
}
export function assignGoal(l: Layer, m: Magnet, joints: Posed[], target: Point) {
  const f = editFrame(),
    sc = scene(),
    follow = joints.find((j) => j.bone.id === m.follow);
  // The plant lives above the target tracks. Dragging the planted diamond
  // must not insert keys or destroy the free-flight animation underneath.
  if (m.plant) {
    m.plant = toLocal(world(l, f, sc), target);
    return;
  }
  const place =
    m.space === 'Scene'
      ? toLocal(world(l, f, sc), target)
      : m.space === 'Bone' && follow
        ? unapply(follow.matrix, target)
        : target;
  for (const [i, k] of [magnetKey(m, 'x'), magnetKey(m, 'y')].entries()) {
    if (driven(l, k, f, sc)) continue;
    const n = place[i] - (m.mode === 'Soft' ? m.offset[i] : 0);
    setValue(l, k, n);
    if (!l.props[k].keys.length) m.target[i] = n;
  }
}
export function cancelPose() {
  editor().cancelEdit();
  paintPreview(true);
}
export function paintSurface(
  l: Layer,
  bone: Bone2,
  s: Surface,
  mesh: SkinMesh,
  event: PointerEvent,
  local: (e: PointerEvent) => Point,
  plane: Plane2,
  k: number
) {
  pause();
  const ui = readUI(),
    u = ui.puppet,
    r = l.skeleton!,
    f = poseTime(r.loop, ui.frame);
  if (u.factor) return say('Apply or cancel the factor preview first', 'Info');
  if (u.meshTool !== 'Paint' && u.draft) return say('Apply or discard the brush preview first', 'Info');
  const origin = local(event);
  const screen = (p: Point) => plane.screen(...p);
  const start = screen(origin),
    vertices = mesh.vertices.map(screen);
  if (
    s.rest.length !== vertices.length ||
    mesh.weights[0].length !== r.bones.length ||
    s.rest.some((p, i) => p[0] !== mesh.rest[i][0] || p[1] !== mesh.rest[i][1])
  )
    return say('This surface is built in the graph. Edit its mesh nodes.', 'Lock');
  if (u.meshTool !== 'Paint') {
    const pin = nearVertex(vertices, start, s.pins, (event.pointerType === 'touch' ? 22 : 11) / k);
    if (u.meshTool === 'Unpin' && pin === undefined)
      return say('Point directly at a pin to remove it', 'Info');
    const from = pin ?? nearVertex(vertices, start);
    if (from === undefined) return;
    const remove = u.meshTool === 'Unpin';
    // Until pointer-up, the hover ring marks the destination on the original
    // posed mesh. Moving an anchor must never chase its own deformation.
    gesture(
      event,
      () => {},
      (moved, ev) => {
        if (cur() !== l || readUI().frame !== ui.frame || readUI().puppet.meshTool !== u.meshTool) return;
        const to = moved ? nearVertex(vertices, screen(local(ev))) : from;
        if (to === undefined) return;
        if (
          remove &&
          moved &&
          nearVertex(vertices, screen(local(ev)), s.pins, (event.pointerType === 'touch' ? 22 : 11) / k) !==
            from
        )
          return;
        const sliding = !remove && moved && pin !== undefined;
        const next = sliding
          ? slidePin(s.pins, from, to)
          : setPin(s.pins, remove ? from : to, remove ? 0 : u.pinStrength);
        if (next === s.pins) {
          if (to !== from) say('There is already a pin here', 'Info');
          return;
        }
        mutate(
          () => {
            s.pins = next;
          },
          remove ? 'Pin removed' : sliding ? 'Pin moved' : 'Vertex pinned'
        );
      },
      'move',
      3,
      paintOverlay
    );
    return;
  }
  if (event.altKey) {
    const n = sampleInfluence(mesh, s, r.bones.indexOf(bone), origin);
    if (n === undefined) return say('Sample inside the painted surface', 'Info');
    settings({ operation: 'Replace', replace: rnd(n, 3) });
    return say(`${bone.name} · sampled ${Math.round(n * 100)}%`, 'Brush');
  }
  const draft = u.draft?.surface === s.id && u.draft.bone === bone.id ? u.draft : undefined;
  const rows = draft ? draft.rows.map((row) => [...row]) : sampleWeights(s, r.bones, f);
  const touched = new Set(draft?.touched);
  const radius = radiusAt(plane, origin, ui.brushRadius);
  const brush = brushIndex(s, r, bone, vertices, radius, [1, 1], u.hardness);
  const spacing = Math.min(radius * 0.22, 8 / k);
  let remaining = spacing;
  let last: Point | undefined;
  function stroke(ev: PointerEvent) {
    const latest = readUI();
    if (
      latest.rigLayer !== l.id ||
      latest.bone2 !== ui.bone2 ||
      latest.frame !== ui.frame ||
      latest.rigTool !== 'weights' ||
      latest.puppet.layer !== u.layer
    )
      return;
    const p = screen(local(ev));
    if (!p.every(Number.isFinite)) return;
    // Deposit at fixed intervals rather than once per browser event. This
    // keeps the same pressure on a high-rate stylus and a slower mouse.
    const d = last ? distance(last, p) : 0;
    const count = last ? Math.min(64, Math.max(0, Math.floor((d - remaining) / spacing) + 1)) : 1;
    for (let i = 0; i < count; i++) {
      const t = count === 64 ? (i + 1) / count : (remaining + i * spacing) / (d || 1);
      const at: Point = last ? [mix(last[0], p[0], t), mix(last[1], p[1], t)] : p;
      const rest = restAt(mesh, plane.local(...at));
      brush(
        rows,
        touched,
        at,
        rest,
        ev.shiftKey ? 'Subtract' : u.operation,
        u.paintStrength * (ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 1),
        u.replace
      );
    }
    if (last) remaining = count === 64 ? spacing : clamp(remaining + count * spacing - d, 1e-9, spacing);
    last = p;
    if (!count) return;
    if (touched.size) settings({ draft: { bone: bone.id, surface: s.id, rows, touched }, factor: undefined });
    paintPreview(true);
  }
  stroke(event);
  gesture(
    event,
    (_x, _y, e) => stroke(e),
    () => {
      if (!touched.size) say('No covered vertices here. Check bone, brush size or silhouette.', 'Info');
    },
    'weights',
    1,
    () => {
      if (readUI().rigLayer === l.id && readUI().frame === ui.frame && readUI().bone2 === ui.bone2)
        settings({ draft });
      paintPreview(true);
    }
  );
}
export function finishPaint(frame: boolean) {
  const l = cur(),
    ui = readUI(),
    draft = ui.puppet.draft;
  if (!draft || !assertEditable(l) || !l.skeleton) return;
  const r = l.skeleton,
    s = surfaceFor(l, scene(), ui.frame, ui.puppet.layer);
  if (!s || draft.surface !== s.id) return;
  mutate(
    () => {
      writeWeights(
        s,
        r.bones,
        draft.bone,
        frame ? poseTime(r.loop, ui.frame) : undefined,
        draft.rows,
        draft.touched,
        ui.puppet.hold
      );
      settings({ draft: undefined });
    },
    frame ? 'Weight key saved' : 'Rest weights updated'
  );
}
