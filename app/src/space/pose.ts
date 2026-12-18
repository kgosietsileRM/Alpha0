import {
  Euler,
  Group,
  Matrix3,
  Matrix4,
  Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  Quaternion,
  Vector3,
} from 'three';
import type { Scene, Point } from '@/model/types';
import { clamp } from '@/model/math';
import { entry, focalDistance, toRad, toDeg, type Entry, type ViewName, type Triple } from './data';
import { assets, instance } from './assets';

export type Lens = PerspectiveCamera | OrthographicCamera;
export interface Actor {
  e: Entry;
  pivot: Group;
  body: Group;
  bones: Object3D[];
  model?: Group;
}
export interface Pose {
  root: Group;
  actors: Map<string, Actor>;
  camera: Lens;
  shot: Entry;
}
export interface Nav {
  focus: Triple;
  yaw: number;
  pitch: number;
  distance: number;
}
export const xyz = (x = 0, y = 0, z = 0) => new Vector3(x, -y, -z);
export const location = (o: Object3D) => o.getWorldPosition(new Vector3());
export const orientation = (o: Object3D) => o.getWorldQuaternion(new Quaternion());
export const angles = (q: Quaternion) => {
  const a = new Euler().setFromQuaternion(q, 'YXZ');
  return { rx: toDeg(a.x), ry: -toDeg(a.y), rot: -toDeg(a.z) };
};
function localRotation(o: Object3D, q: Quaternion) {
  return o.parent ? orientation(o.parent).invert().multiply(q) : q;
}
function aim(o: Object3D, at: Vector3, alongX: boolean, weight = 1) {
  const from = location(o),
    d = at.clone().sub(from);
  if (d.lengthSq() < 1e-10) return;
  const q = alongX
    ? new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), d.normalize())
    : new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(from, at, new Vector3(0, 1, 0)));
  o.quaternion.slerp(localRotation(o, q), weight);
}
function swing(p: Object3D, child: Object3D, to: Vector3, mix: number) {
  const start = location(p),
    a = location(child).sub(start),
    b = to.clone().sub(start);
  if (a.lengthSq() < 1e-12 || b.lengthSq() < 1e-12) return;
  const q = new Quaternion().setFromUnitVectors(a.normalize(), b.normalize()).multiply(orientation(p));
  p.quaternion.slerp(localRotation(p, q), mix);
}
/** Geometric two-link solve in the plane of the pole. Clamp unreachable and
 * singular poses to the reach annulus. Also used on imported, scaled skeletons. */
export function solveIK(
  a: Object3D,
  b: Object3D,
  end: Object3D,
  goal: Vector3,
  pole?: Vector3,
  weight = 1,
  twist = 0
) {
  const base = location(a),
    mid = location(b),
    tip = location(end),
    dir = goal.clone().sub(base);
  const l1 = mid.distanceTo(base),
    l2 = tip.distanceTo(mid);
  if (Math.min(l1, l2) < 1e-6 || weight <= 0) return;
  const d = clamp(dir.length(), Math.abs(l1 - l2) + 1e-7, l1 + l2);
  if (dir.length() < 1e-7) dir.copy(mid).sub(base);
  dir.normalize();
  const ortho = (pt: Vector3) => pt.addScaledVector(dir, -pt.dot(dir));
  let bend = ortho((pole || mid).clone().sub(base));
  if (bend.lengthSq() < 1e-10)
    bend = ortho(Math.abs(dir.y) < 0.95 ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1));
  const along = (d * d + l1 * l1 - l2 * l2) / (2 * d),
    high = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  bend.normalize().applyAxisAngle(dir, toRad(twist));
  const q1 = a.quaternion.clone(),
    q2 = b.quaternion.clone();
  swing(a, b, base.clone().addScaledVector(dir, along).addScaledVector(bend, high), 1);
  swing(b, end, base.clone().addScaledVector(dir, d), 1);
  if (weight < 1) {
    a.quaternion.slerp(q1, 1 - weight);
    b.quaternion.slerp(q2, 1 - weight);
  }
}
export function filmCamera(sc: Scene, shot: Entry): Lens {
  const v = shot.v,
    near = Math.max(0.1, sc.w / 8000),
    far = sc.w * 1000;
  const cam =
    shot.o.projection === 'Orthographic'
      ? new OrthographicCamera(-sc.w / 2, sc.w / 2, sc.h / 2, -sc.h / 2, near, far)
      : new PerspectiveCamera(
          toDeg(2 * Math.atan(sc.h / (2 * focalDistance(sc, clamp(v.lens, 1, 800))))),
          sc.w / sc.h,
          near,
          far
        );
  cam.zoom = clamp(v.zoom / 100, 0.001, 1000);
  cam.updateProjectionMatrix();
  return cam;
}
export function stagePose(sc: Scene, entries: Entry[], f: number): Pose {
  const actors = new Map<string, Actor>(),
    root = new Group();
  const shot =
    entries.find((e) => e.o.role === 'Camera' && !e.hidden) ?? entry(sc, '_framing', { role: 'Camera' });
  for (const e of [...entries, ...(entries.includes(shot) ? [] : [shot])]) {
    if (actors.has(e.id)) continue;
    const { o, v } = e,
      pivot = new Group(),
      body = new Group();
    pivot.name = e.name;
    pivot.userData.id = e.id;
    let x = v.x,
      y = v.y,
      z = v.z,
      m = 1;
    if (o.role === 'Card') {
      const k = clamp(v.parallax / 100, -10, 10);
      z *= k;
      if (o.keepSize && shot.o.projection !== 'Orthographic') {
        m = Math.max(0.01, 1 + z / focalDistance(sc));
        x *= m;
        y *= m;
      }
    }
    if (o.role === 'Camera') {
      x += Math.sin(f * 6.58) * v.shake;
      y += Math.cos(f * 14.2) * v.shake;
    }
    pivot.position.copy(xyz(x, y, z));
    pivot.rotation.set(toRad(v.rx || 0), toRad(-v.ry || 0), toRad(-v.rot || 0), 'YXZ');
    const scale = (n = 100) => (Math.abs(n) < 0.00001 ? 0.000001 : (n * m) / 100);
    pivot.scale.set(scale(v.sx), scale(v.sy), scale(v.sz));
    body.position.copy(xyz(v.ax, v.ay, v.az).negate());
    pivot.add(body);
    const actor: Actor = { e, pivot, body, bones: [] };
    actors.set(e.id, actor);
    const asset = e.src && o.role === 'Model' ? assets.get(e.src) : undefined;
    if (asset) {
      const { holder, bones } = instance(asset, e);
      actor.model = holder;
      actor.bones = bones;
      body.add(holder);
    }
  }
  // Parent links are arbitrary layer order. Resolve the forest, cutting malformed cycles.
  const resolving = new Set<Actor>();
  const sockets: Group[] = [];
  function place(a: Actor) {
    if (a.pivot.parent) return;
    const parent = actors.get(a.e.parent || '');
    resolving.add(a);
    if (parent && !resolving.has(parent) && resolving.size < 64) {
      place(parent);
      const b = parent.bones[a.e.o.socket ?? -1];
      if (b) {
        // Keep units in scene pixels, even on skeletons imported at a tiny scale.
        const mount = new Group(),
          s = b.getWorldScale(new Vector3());
        mount.scale.set(1 / Math.max(0.00001, s.x), 1 / Math.max(0.00001, s.y), 1 / Math.max(0.00001, s.z));
        b.add(mount);
        mount.add(a.pivot);
        sockets.push(mount);
      } else parent.body.add(a.pivot);
    } else root.add(a.pivot);
    resolving.delete(a);
  }
  for (const a of actors.values()) place(a);
  const at = (id?: string) => {
    const t = actors.get(id || '');
    return t ? location(t.pivot) : undefined;
  };
  function constrain(a: Actor) {
    const { e, pivot: p } = a,
      { o, v } = e;
    const target = actors.get(o.target || '');
    const w = clamp(v.weight3 / 100, 0, 1);
    if (o.targetMode === 'Target' && (o.role === 'Camera' || o.role === 'Light')) {
      aim(p, at(o.target) ?? xyz(v.tx3, v.ty3, v.tz3), false);
      p.rotateZ(toRad(-v.rot));
    } else if (target && o.constraint && o.constraint !== 'None') {
      if (o.constraint === 'Aim') aim(p, location(target.pivot), o.role === 'Joint', w);
      else {
        p.position.lerp(p.parent!.worldToLocal(location(target.pivot)), w);
        if (o.constraint === 'Copy transform') {
          p.quaternion.slerp(localRotation(p, orientation(target.pivot)), w);
          const s = target.pivot.getWorldScale(new Vector3()).divide(p.parent!.getWorldScale(new Vector3()));
          p.scale.lerp(s, w);
        }
      }
    }
  }
  const done = new Set<Actor>();
  function resolve(a: Actor) {
    if (done.has(a)) return;
    done.add(a);
    for (const id of [a.e.parent, a.e.o.target]) {
      const t = actors.get(id ?? '');
      if (t) resolve(t);
    }
    constrain(a);
  }
  for (const a of actors.values()) resolve(a);
  for (const a of actors.values()) {
    const { o, v } = a.e,
      w = clamp(v.ikMix / 100, 0, 1);
    const goal = at(o.ikTarget);
    if (o.role === 'Joint' && goal) {
      const lower = Array.from(actors.values()).find((t) => t.e.parent === a.e.id && t.e.o.role === 'Joint');
      if (lower) {
        const tip = new Group();
        tip.position.x = lower.e.v.tip;
        lower.body.add(tip);
        solveIK(a.pivot, lower.pivot, tip, goal, at(o.pole), w, v.twist);
      }
    }
    if (o.role === 'Model')
      for (const chain of o.chains ?? []) {
        const end = a.bones[chain.end],
          mid = end?.parent,
          base = mid?.parent,
          t = at(chain.target);
        if (mid && base && a.bones.includes(mid) && a.bones.includes(base) && t)
          solveIK(base, mid, end, t, at(chain.pole), w, v.twist);
      }
  }
  const camera = filmCamera(sc, shot),
    p = actors.get(shot.id)!.pivot;
  camera.position.copy(location(p));
  camera.quaternion.copy(orientation(p));
  camera.updateMatrixWorld();
  for (const { e, pivot } of actors.values())
    if (e.o.billboard && e.o.billboard !== 'Off') {
      let q = camera.quaternion.clone();
      if (e.o.billboard === 'Upright')
        q = new Quaternion().setFromEuler(new Euler(0, new Euler().setFromQuaternion(q, 'YXZ').y, 0));
      pivot.quaternion.copy(localRotation(pivot, q));
      pivot.rotateZ(toRad(-e.v.rot));
    }
  root.updateMatrixWorld(true);
  // A socket inherits the solved bone transform, but must remain an independent
  // drawable. Do not clone the attached prop's materials with its parent's skin,
  // or hide it when a flat layer separates their two depth passes.
  for (const mount of sockets) {
    mount.matrix.copy(mount.matrixWorld);
    mount.matrixAutoUpdate = false;
    root.add(mount);
  }
  // Focus tracks the optical depth of the solved object, not its raw Z or
  // Euclidean distance. Never mutate the original track or a graph signal.
  const subject = at(shot.o.focusTarget);
  if (subject) {
    const depth = -subject.applyMatrix4(camera.matrixWorldInverse).z;
    return {
      root,
      actors,
      camera,
      shot: { ...shot, v: { ...shot.v, focus: Math.max(camera.near, depth + (shot.v.focusBias || 0)) } },
    };
  }
  return { root, actors, camera, shot };
}
/** A card is a plane. Taking the X, Y and W rows of its clip transform gives
 * a projective mapping that operates directly in the original cel's coordinates.
 * Keep one pair of matrices per gesture, not one raycast/rig evaluation per point. */
export function cardProjection(sc: Scene, pose: Pose, id: string) {
  const actor = pose.actors.get(id);
  if (!actor || actor.e.o.role !== 'Card') return;
  const cam = pose.camera;
  const e = new Matrix4()
    .multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    .multiply(actor.body.matrixWorld).elements;
  const projection = new Matrix3()
    .set(sc.w / 2, 0, sc.w / 2, 0, -sc.h / 2, sc.h / 2, 0, 0, 1)
    .multiply(new Matrix3().set(e[0], -e[4], e[12], e[1], -e[5], e[13], e[3], -e[7], e[15]));
  if (Math.abs(projection.determinant()) < 1e-8) return;
  function map(matrix: Matrix3) {
    return (x: number, y: number): Point => {
      const p = new Vector3(x, y, 1).applyMatrix3(matrix);
      return Math.abs(p.z) > 1e-9 ? [clamp(p.x / p.z, -1e6, 1e6), clamp(p.y / p.z, -1e6, 1e6)] : [0, 0];
    };
  }
  return { local: map(projection.clone().invert()), screen: map(projection) };
}
export function navigation(sc: Scene): Nav {
  return { focus: [0, 0, 0], yaw: 32, pitch: 22, distance: Math.max(sc.w * 0.76, sc.h * 1.2) };
}
export function workCamera(sc: Scene, nav: Nav, view: ViewName, ratio: number): Lens {
  const at = new Vector3(...nav.focus),
    d = nav.distance,
    near = 0.1,
    far = Math.max(50000, sc.w * 2000);
  let cam: Lens;
  if (view === 'Perspective') {
    cam = new PerspectiveCamera(46, ratio, near, far);
    const pitch = toRad(nav.pitch),
      yaw = toRad(nav.yaw);
    cam.position
      .copy(at)
      .addScaledVector(
        new Vector3(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)),
        d
      );
  } else {
    const half = d * 0.43;
    cam = new OrthographicCamera(-half * ratio, half * ratio, half, -half, near, far);
    cam.position
      .copy(at)
      .addScaledVector(
        view === 'Right'
          ? new Vector3(1, 0, 0)
          : view === 'Left'
            ? new Vector3(-1, 0, 0)
            : view === 'Back'
              ? new Vector3(0, 0, -1)
              : view === 'Top'
                ? new Vector3(0, 1, 0)
                : new Vector3(0, 0, 1),
        far * 0.25
      );
    if (view === 'Top') cam.up.set(0, 0, -1);
  }
  cam.lookAt(at);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  return cam;
}
