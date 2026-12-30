import { faceSpan } from '@/puppet/expressionTime';
import { presetBones, type Preset } from '@/puppet/author';
import { apply, solve, lineage, tipGoal, type Posed } from '@/puppet/kinematics';
import { channel, distance } from '@/flat/rig';
import { jointLimit, poseTime, contactGain } from '@/puppet/time';
import {
  faceKey,
  blinkKey,
  viewKey,
  magnetKey,
  type Values,
  type BrushOp,
  type Factor,
  type Magnet,
  type Surface,
} from '@/puppet/types';
import { brushIndex, sampleWeights, setPin, seedBone } from '@/puppet/weights';
import { deformed, makeSurface } from '@/puppet/mesh';
import { warpSampler } from '@/puppet/warp';
import { packMask } from '@/puppet/coverage';
import { expressionOffsets } from '@/puppet/performance';
import { clamp, mix } from '@/model/math';
import type { Box, Layer, Point, Skeleton2 } from '@/model/types';
import type { Geometry, GraphNode, GraphResult, Picture, Polyline, Signals } from './types';
import { geometry } from './geometry';
import { objectSignal } from './fields';
import { pointBounds } from './contours';

export interface RigSignal {
  type: 'rig';
  skeleton: Skeleton2;
  source?: string;
  values: Values;
  written: string[];
  expression?: [number, number, number];
  plane?: number[];
  frame: number;
}
export function sceneProjection(signal: RigSignal) {
  const m = signal.plane;
  return m ? ([x, y]: Point): Point => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]] : undefined;
}
export function previewJoints(signal: RigSignal) {
  const { skeleton, values } = signal,
    expression = values[faceKey] ?? 0;
  const span = signal.written.includes(faceKey) ? undefined : signal.expression;
  const offsets = expressionOffsets(
    skeleton,
    span?.[0] ?? expression,
    span?.[1] ?? expression,
    span?.[2] ?? 0,
    values[blinkKey] ?? 0
  );

  const protectedIds = new Set<string>();
  for (const b of skeleton.bones)
    if (signal.written.includes(channel(b))) {
      if (b.driver === 'Offset')
        offsets[channel(b)] = (offsets[channel(b)] ?? 0) + (values[`j2_${b.id}_trim`] ?? 0);
      else protectedIds.add(b.id);
    }
  return solve(skeleton, (k) => (offsets[k] ? (values[k] ?? 0) + offsets[k] : values[k]), {
    frame: signal.frame,
    protected: protectedIds,
    sceneToRig: sceneProjection(signal),
  });
}
export function asRig(v: Signals[string]) {
  return typeof v === 'object' && v.type === 'rig' ? v : undefined;
}
function illustration(poses: Posed[], width: number, color: string, cap: string): Geometry {
  const paths: Polyline[] = [];
  for (const pose of poses) {
    const p = pose.a,
      q = pose.b;
    paths.push({ closed: false, points: [p, q], paint: { stroke: color, cap: 'round', width } });
    const points = Array.from({ length: 20 }, (_, i): Point => [
      p[0] + Math.cos((i * Math.PI) / 10) * width * 0.34,
      p[1] + Math.sin((i * Math.PI) / 10) * width * 0.34,
    ]);
    paths.push({ points, closed: true, paint: { fill: cap } });
  }
  return geometry(paths);
}
function silhouette(g: Geometry, box: Box) {
  const [x, y, w, h] = box,
    W = 200,
    H = 200,
    alpha = new Uint8Array(W * H);
  const closed = g.paths.filter((p) => p.closed).map((p) => p.points);
  for (let i = 0; i < H; i++) {
    const v = y + (h * (i + 0.5)) / H,
      crossings: number[] = [];
    for (const points of closed) {
      for (let j = 0; j < points.length; j++) {
        const a = points[j],
          b = points[(j + 1) % points.length];
        if (a[1] > v !== b[1] > v)
          crossings.push(((a[0] + ((b[0] - a[0]) * (v - a[1])) / (b[1] - a[1]) - x) * W) / w);
      }
    }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k < crossings.length - 1; k += 2)
      alpha.fill(
        255,
        i * W + clamp(Math.round(crossings[k]), 0, W),
        i * W + clamp(Math.round(crossings[k + 1]), 0, W)
      );
  }
  return packMask(W, H, alpha);
}
function subdivide(paths: Polyline[], warp: (p: Point) => Point, spacing: number) {
  let budget = 8192;
  return geometry(
    paths.map((p) => {
      const points: Point[] = [];
      for (let i = 0; i < p.points.length && budget > 0; i++) {
        const a = p.points[i],
          b = p.points[(i + 1) % p.points.length],
          n = i === p.points.length - 1 && !p.closed ? 1 : clamp(Math.ceil(distance(a, b) / spacing), 1, 64);
        for (let j = 0; j < n && budget > 0; j++, budget--)
          points.push(warp([mix(a[0], b[0], j / n), mix(a[1], b[1], j / n)]));
      }
      return { ...p, points };
    })
  );
}
export function rigFlow(
  n: GraphNode,
  input: Signals,
  x: (k: string, fb?: number) => number,
  source: Layer | undefined,
  read: (k: string) => number,
  f: number,
  out: GraphResult,
  owner: string,
  maskImage?: (img: Picture, box: Box) => ReturnType<typeof packMask>,
  plane?: number[]
): Signals {
  const c = n.values,
    k = n.kind,
    up = asRig(input.rig),
    gain = clamp(x('gain', 1), 0, 1);
  const pos = (a: string, b: string): Point => [x(a), x(b)];
  const make = (skeleton: Skeleton2, values: Values = {}, id?: string): RigSignal => ({
    type: 'rig',
    skeleton,
    values,
    source: id,
    written: [],
    frame: poseTime(skeleton.loop, f),
  });
  const w = clamp(x('w'), 16, 16000),
    h = clamp(x('h'), 16, 16000);
  const requireRig = () => {
    if (!up) throw Error('Connect a 2D rig');
    return up;
  };
  if (k === 'rigSource2') {
    if (!source?.skeleton?.bones.length) throw Error('Select a member with a 2D skeleton');
    const base = source.skeleton,
      values = Object.fromEntries(
        Object.keys(source.props)
          .filter((k) => k.startsWith('j2_'))
          .map((k) => [k, read(k)])
      );
    return {
      rig: {
        ...make(base, values, source.id),
        plane,
        expression: faceSpan(base, source.props[faceKey], poseTime(base.loop, f)),
      },
      layer: { type: 'layer', id: source.id, channel: 'x' },
      count: base.bones.length,
    };
  }
  if (k === 'rigPreset2') {
    const bones = presetBones(c.preset as Preset, [x('x') - w / 2, x('y') - h / 2, w, h], x('count'));
    if (bones.some((b) => distance(b.a, b.b) < 0.5))
      throw Error('Increase the skeleton size or use fewer links');
    return { rig: make({ bones, skin: true }), count: bones.length };
  }
  if (k === 'rigContact2') {
    if (x('end') < x('start')) throw Error('End must not precede start');
    return {
      value: contactGain(
        {
          start: x('start'),
          end: x('end'),
          attack: Math.max(0, x('attack')),
          release: Math.max(0, x('fade')),
        },
        x('frame')
      ),
    };
  }
  const src = k === 'rigLink2' && !up ? make({ bones: [], skin: true }) : requireRig();
  const r = { ...src.skeleton, bones: [...src.skeleton.bones] },
    values = { ...src.values },
    written = [...src.written],
    rig: RigSignal = { ...src, skeleton: r, values, written };
  const set = (key: string, v: number) => {
    if (!written.includes(key)) written.push(key);
    values[key] = v;
  };
  const id = Math.round(x('joint')),
    bone = () => {
      const b = r.bones[id];
      if (!b) throw Error('Choose a valid bone index (zero-based)');
      return b;
    };
  const posed = () => previewJoints(rig);
  if (k === 'rigLink2') {
    if (r.bones.length >= 64) throw Error('Maximum 64 bones');
    const j = Math.round(x('parent')),
      parent = r.bones[j];
    if (!parent && j !== -1) throw Error('Unknown parent. Use −1 for a root.');
    const a = x('join') && parent ? parent.b : pos('x', 'y'),
      b = pos('endX', 'endY');
    if (x('join')) {
      b[0] += a[0];
      b[1] += a[1];
    }
    if (distance(a, b) < 0.5) throw Error('Zero-length bone');
    const next = {
      id: 'g_' + n.id.slice(-32),
      name: n.label ?? 'Bone ' + r.bones.length,
      a,
      b,
      parent: parent?.id,
      radius: clamp(x('radius'), 0.1, 16000),
    };
    if (r.bones.some((b) => b.id === next.id)) throw Error('Duplicate bone ID');
    r.bones.push(next);
    r.surfaces = r.surfaces?.map((s) => {
      const t = { ...s };
      seedBone(t, r.bones, next);
      return t;
    });
    return { rig, joint: r.bones.length - 1 };
  }
  if (k === 'rigJoint2') {
    const limits: Point = [clamp(x('low'), -3600, 3600), clamp(x('high'), -3600, 3600)];
    if (limits[0] > limits[1]) throw Error('Minimum must not exceed maximum');
    r.bones[id] = { ...bone(), limits, softness: clamp(x('soft'), 0, 1) };
    return { rig };
  }
  if (k === 'rigPivot2') {
    const b = bone();
    r.bones[id] = {
      ...b,
      pivot: [b.a[0] + x('x'), b.a[1] + x('y')],
      centre: [b.a[0] + x('cx'), b.a[1] + x('cy')],
      swing: c.swing === 'Soft' ? 'Soft' : 'Hard',
    };
    return { rig };
  }
  if (k === 'rigTurn2') {
    const b = bone(),
      v = (key: string) => (c.mode === 'Add' ? (values[key] ?? 0) : 0);
    const angle = jointLimit(b, v(channel(b)) + x('rotation'));
    set(channel(b), angle);
    for (const ax of ['x', 'y'] as const)
      if (c.mode === 'Set' || x('d' + ax)) set(channel(b, ax), v(channel(b, ax)) + x('d' + ax));
    return { rig, angle };
  }
  if (k === 'rigIK2' || k === 'rigMagnet2' || k === 'rigWeld2') {
    const b = bone(),
      p = r.bones.find((t) => t.id === b.parent);
    if (!p) throw Error('Choose a child bone');
    const weld = k === 'rigWeld2',
      kind = weld ? 'Weld' : 'Tip';
    const old = r.magnets?.find((m) => m.bone === b.id && m.kind === kind);
    if (old?.locked) throw Error('Effector is locked');
    const follow = weld ? p : x('follow', -1) >= 0 ? r.bones[Math.round(x('follow'))] : undefined;
    if (!weld && x('follow', -1) >= 0 && (!follow || lineage(r, follow.id).includes(b.id)))
      throw Error('Invalid magnet target');
    const m: Magnet = {
      id: old?.id ?? 'm_' + n.id.slice(-32),
      bone: b.id,
      kind,
      space: follow ? 'Bone' : 'Rig',
      follow: follow?.id,
      mode: c.mode === 'Soft' ? 'Soft' : 'Hard',
      target: weld ? p.b : pos('x', 'y'),
      strength: gain,
      offset: pos('dx', 'dy'),
      priority: clamp(Math.round(x('priority', 50)), 0, 100),
      group: lineage(r, b.id).slice(0, clamp(Math.round(x('depth', 2)), 1, 64)),
      enabled: true,
      locked: !!x('lock'),
      bend: (c.bend ?? 'Auto') as Magnet['bend'],
    };
    r.magnets = [...(r.magnets ?? []).filter((t) => t !== old), m];
    if (r.magnets.length > 32) throw Error('Maximum 32 contacts');
    if (r.magnets.some((t) => t !== m && t.id === m.id)) throw Error('Duplicate contact ID');
    if (old) {
      set(magnetKey(m, 'x'), m.target[0]);
      set(magnetKey(m, 'y'), m.target[1]);
      set(magnetKey(m, 'gain'), gain);
      set(magnetKey(m, 'on'), 1);
    }
    const poses = posed(),
      target = tipGoal(
        m,
        (key) => values[key],
        {},
        poses.find((t) => t.bone.id === m.follow)
      );
    return { rig, ...(!weld ? { error: distance(poses[id].b, target) } : {}) };
  }
  if (k === 'rigPose2' || k === 'rigView2') {
    const index = Math.round(k === 'rigView2' ? x('view') : x('pose'));
    const state = k === 'rigView2' ? r.views?.[index - 1] : r.poses?.[index];
    if (!state && !(k === 'rigView2' && index === 0))
      throw Error('Capture this pose or view on your rig first');
    for (const [key, v] of Object.entries(state?.values ?? {})) set(key, mix(values[key] ?? 0, v, gain));
    if (k === 'rigView2') set(viewKey, index);
    return { rig };
  }
  if (k === 'rigFace2') {
    set(faceKey, clamp(Math.round(x('expression')), 0, 5));
    set(blinkKey, clamp(x('blink'), 0, 1));
    return { rig };
  }
  if (k === 'rigRead2') {
    bone();
    const q = posed()[id];
    return {
      x: q.b[0],
      y: q.b[1],
      ax: q.a[0],
      ay: q.a[1],
      angle: q.angle,
      position: { type: 'vec2' as const, x: q.b[0], y: q.b[1] },
      anchor: { type: 'vec2' as const, x: q.a[0], y: q.a[1] },
    };
  }
  const g = objectSignal(input.geometry, 'geometry'),
    img = objectSignal(input.image, 'image');
  const surface = () => {
    const s = r.surfaces?.find((s) => !s.layer);
    if (!s) throw Error('Connect a rig with a skin mesh');
    return s;
  };
  const bind = (s: Surface) => {
    r.skin = true;
    r.surfaces = [s, ...(r.surfaces ?? []).filter((t) => t.layer)];
  };
  if (k === 'rigMesh2') {
    const box: Box = g?.paths.length ? pointBounds(g.paths.flatMap((t) => t.points)) : [-w / 2, -h / 2, w, h];
    if (box[2] === 0) {
      box[0] -= w / 2;
      box[2] = w;
    }
    if (box[3] === 0) {
      box[1] -= h / 2;
      box[3] = h;
    }
    const kind = c.mode === 'Silhouette' ? 'Silhouette' : 'Grid';
    const mask =
      img && maskImage
        ? maskImage(img, box)
        : g?.paths.some((t) => t.closed)
          ? silhouette(g, box)
          : undefined;
    const s = makeSurface(r, box, kind, Math.round(x('steps')), mask);
    if (x('volume') > 0) s.volume = clamp(x('volume'), 0, 1);
    s.id = 'skin_' + n.id.slice(-32);
    bind(s);
    return { rig, vertices: s.rest.length };
  }
  if (k === 'rigPin2') {
    const s = surface(),
      p = pos('x', 'y'),
      index = s.rest.reduce((a, q, i) => (distance(q, p) < distance(s.rest[a], p) ? i : a), 0);
    bind({ ...s, pins: setPin(s.pins, index, gain) });
    return { rig, index };
  }
  if (k === 'rigWeight2') {
    const s = surface(),
      rows = sampleWeights(s, r.bones, src.frame),
      p = pos('x', 'y');
    const count = brushIndex(s, r, bone(), s.rest, clamp(x('radius'), 0.01, 16000))(
      rows,
      new Set(),
      p,
      p,
      c.op as BrushOp,
      gain,
      clamp(x('replace'), 0, 1)
    );
    bind({ ...s, weights: rows, keys: [] });
    return { rig, count };
  }
  if (k === 'rigFactor2') {
    bind({
      ...surface(),
      factor: {
        on: c.mode as Factor['on'],
        shape: c.shape as Factor['shape'],
        power: clamp(x('power'), 0.1, 8),
        strength: gain,
      },
    });
    return { rig };
  }
  if (k === 'rigCut2') {
    if (!g) throw Error('Connect part geometry');
    bone();
    const m = posed()[id].matrix;
    return {
      geometry: geometry(g.paths.map((path) => ({ ...path, points: path.points.map((q) => apply(m, q)) }))),
    };
  }
  if (k === 'rigSkin2') {
    if (!g && !img) throw Error('Connect geometry or pixels to skin');
    const s = surface(),
      mesh = deformed(s, posed(), gain, rig.frame),
      result: Signals = {};
    if (g)
      result.geometry = subdivide(
        g.paths,
        warpSampler(s, mesh),
        Math.max(1, Math.min(s.box[2], s.box[3]) / s.steps / 2)
      );
    if (img) {
      if (img.parts.some((p) => (p.warps?.length ?? 0) >= 4)) throw Error('Maximum four image deformations');
      const warp = {
        cloth: {
          ...mesh,
          box: s.box,
          contour: g ?? geometry(),
          fixed: s.pins.map((p) => p.index),
          ignored: [],
        },
        uv: mesh.rest,
      };
      result.image = {
        type: 'image',
        parts: img.parts.map((p) => ({ ...p, warps: [...(p.warps ?? []), warp] })),
      };
    }
    return result;
  }
  if (k === 'rigDraw2')
    return {
      geometry: illustration(posed(), clamp(x('width'), 1, 900), String(input.color), String(input.cap)),
    };
  if (k === 'rigOut2') {
    if (!source || !r.bones.length || ['audio', 'camera', 'adjust', 'model', 'null'].includes(source.type))
      throw Error('Select an artwork layer');
    if (out.rigs?.has(source.id)) throw Error('Use one Rig Output per member');
    if (src.source && src.source !== source.id) throw Error('Route the rig back to its source member');
    if (!src.source && source.skeleton?.bones.length) throw Error('Use Rig Input to edit an existing rig');
    (out.rigs ??= new Map()).set(source.id, r);
    for (const key of written)
      out.drivers.push({ owner, layer: source.id, key, node: n.id, value: values[key] });
    return { count: r.bones.length };
  }
  throw Error('Unsupported rig operation');
}
