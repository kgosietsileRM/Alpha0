import { motionTrail } from './trails';
import { lightingPlan, type Look } from './lighting';
import { Box3, Vector3 } from 'three';
import { makeLayer } from '@/model/factory';
import { insertKey } from '@/model/tracks';
import { copy, mix, rnd } from '@/model/math';
import type { Layer, Scene } from '@/model/types';
import { focalDistance, installSpace, type FKPose, type Spatial, toRad } from './data';
import type { Asset3 } from './assets';
import type { Stage } from './scene';
import { angles, location, type Nav, type Pose } from './pose';

export const transforms3 = ['x', 'y', 'z', 'rx', 'ry', 'rot', 'sx', 'sy', 'sz'];
export const axes3 = ['rx', 'ry', 'rot', 'x', 'y', 'z'];
export const boneChannel = /^bone(\d+)_(rx|ry|rot|x|y|z)$/;
export function takePose(name: string, l: Layer, read: (key: string) => number): FKPose {
  const offsets: Record<string, number> = {};
  for (const key of Object.keys(l.props))
    if (boneChannel.test(key)) {
      const v = read(key);
      if (Number.isFinite(v)) offsets[key] = rnd(v, 5);
    }
  return { name: name.trim().slice(0, 60) || 'Pose', offsets };
}
/** Include channels introduced since capturing this pose: those must return to neutral. */
export function poseEdits(l: Layer, asset: Asset3, pose: FKPose, mirror = false) {
  const map: Record<string, number> = {};
  const pair = (name: string) => {
    const other = name.replace(/left|right|([._ -])[lr]$/i, (a, sep: string) => {
      if (sep) return sep + (a.toLowerCase().endsWith('l') ? 'r' : 'l');
      return a.toLowerCase() === 'left' ? 'right' : 'left';
    });
    return other === name ? -1 : (names.get(other.toLowerCase()) ?? -1);
  };
  const names = new Map(asset.bones.map((n, i) => [n.toLowerCase(), i]));
  for (const k of Object.keys(l.props)) if (boneChannel.test(k)) map[k] = 0;
  for (const [k, v] of Object.entries(pose.offsets)) {
    const parts = k.match(boneChannel);
    if (!parts) continue;
    const i = +parts[1],
      channel = parts[2];
    if (i >= asset.bones.length) continue;
    const other = mirror ? pair(asset.bones[i]) : -1;
    map[`bone${other < 0 ? i : other}_${channel}`] = mirror && ['x', 'ry', 'rot'].includes(channel) ? -v : v;
  }
  return map;
}
export type DepthSpacing = 'Even' | 'Near' | 'Far';
export function planDepth(
  n: number,
  front: number,
  gap: number,
  spacing: DepthSpacing = 'Even',
  reverse = false
) {
  return Array.from({ length: n }, (_, index) => {
    const t = (reverse ? n - 1 - index : index) / Math.max(n - 1, 1);
    const s = spacing === 'Near' ? t * t : spacing === 'Far' ? 1 - (1 - t) ** 2 : t;
    return rnd(front + Math.max(0, n - 1) * gap * s, 2);
  });
}
export type CardPlan = { id: string; z: number };
export function applyDepth(l: Layer, sc: Scene, z: number, keep: boolean, face: boolean) {
  installSpace(l, sc, {
    ...l.space,
    role: 'Card',
    billboard: face ? 'Full' : 'Off',
    keepSize: keep,
    shading: l.space?.shading || 'Unlit',
  });
  l.props.z = { v: z, keys: [] };
}
export function depthPreview(
  sc: Scene,
  plans: CardPlan[],
  keep: boolean,
  face: boolean,
  dx: number,
  dz: number,
  add = true
) {
  const depths = new Map(plans.map((x) => [x.id, x.z]));
  const camera = installSpace(
    makeLayer('camera', 'Preview camera', '', sc),
    sc,
    { role: 'Camera' },
    { x: sc.w / 2 + dx, z: -focalDistance(sc) + dz }
  );
  const layers = sc.layers.map((l) => {
    if (!depths.has(l.id)) return l;
    const clone = copy(l);
    applyDepth(clone, sc, depths.get(l.id)!, keep, face);
    return clone;
  });
  return { ...sc, layers: add ? [camera, ...layers] : layers };
}
/** Selecting a graph or one instanced member addresses its generated actors,
 * not only the (often hidden) input layer. Used by framing and isolation. */
export function visibleSelection(stage: Stage, ids: string[]) {
  const selected = new Set(ids),
    expanded = new Set(ids);
  for (const { e } of stage.actors.values()) {
    if ((e.layer && selected.has(e.layer.id)) || (e.generated && selected.has(e.generated.group)))
      expanded.add(e.id);
  }
  return expanded;
}
export function fitNav(
  stage: Stage,
  ids: string[],
  aspect: number,
  paths = false
): Pick<Nav, 'distance' | 'focus'> | undefined {
  const b = new Box3(),
    matched = visibleSelection(stage, ids);
  for (const a of stage.actors.values()) {
    const { e } = a;
    if (e.hidden || e.o.role === 'World' || e.id === '_framing') continue;
    if (ids.length && !matched.has(e.id)) continue;
    if (!ids.includes(e.id) && (['Light', 'Camera', 'Control'].includes(e.o.role) || e.o.shape === 'Floor'))
      continue;
    if (paths && ids.length && e.layer && !e.generated) {
      for (const t of motionTrail(stage.sc, e.layer, stage.shot.o.projection === 'Orthographic'))
        b.expandByPoint(t.point);
    }
    const mesh = stage.drawables.get(e.id);
    if (mesh) b.expandByObject(mesh);
    else {
      b.expandByPoint(location(a.pivot));
      if (e.o.role === 'Joint') b.expandByPoint(a.body.localToWorld(new Vector3(e.v.tip, 0, 0)));
    }
  }
  if (b.isEmpty()) return;
  const size = b.getSize(new Vector3());
  const width = Math.sqrt(size.x ** 2 + size.z ** 2);
  return {
    focus: b.getCenter(new Vector3()).toArray(),
    distance: Math.max(
      stage.sc.h * (size.length() < 0.01 ? 0.9 : 0.28),
      size.z * 1.48,
      Math.max(width / Math.max(0.2, aspect), size.y) * 1.58 + width * 0.42
    ),
  };
}
/** Moving a selected parent already moves its children. Ignore them when applying a group delta. */
export function rootSelection<T extends { id: string; parent?: string }>(all: T[], ids: string[]) {
  const byId = new Map(all.map((x) => [x.id, x])),
    set = new Set(ids);
  return all.filter((l) => {
    if (!set.has(l.id)) return false;
    let p = l.parent;
    for (let i = 0; p && i < 64; i++) {
      if (set.has(p)) return false;
      p = byId.get(p)?.parent;
    }
    return true;
  });
}
/** Freeze a solved node camera into an independent timeline shot. The world
 * transform is sampled after its target, animation, roll and shake are applied. */
export function cameraFraming(sc: Scene, { camera, shot }: Pose) {
  const { x, y, z } = camera.position;
  const options: Spatial = {
    role: 'Camera',
    projection: shot.o.projection || 'Perspective',
    targetMode: 'Free',
  };
  const values = {
    x: sc.w / 2 + x,
    y: sc.h / 2 - y,
    z: -z,
    ...angles(camera.quaternion),
    lens: shot.v.lens,
    zoom: shot.v.zoom,
    focus: shot.v.focus,
    dof: shot.v.dof,
  };
  return { options, values };
}
export function orbitPoint(x: number, z: number, tx: number, tz: number, degrees: number) {
  const angle = toRad(degrees),
    cs = Math.cos(angle),
    sn = Math.sin(angle);
  return { x: tx + (x - tx) * cs - (z - tz) * sn, z: tz + (x - tx) * sn + (z - tz) * cs };
}
/** Bake a circular camera arc to ordinary editable XYZ keys. Preserve keys outside the move. */
export function arcKeys(
  camera: Layer,
  start: number,
  end: number,
  target: { x: number; z: number },
  base: { x: number; y: number; z: number },
  turn: number,
  crane: number,
  ease: boolean
) {
  const length = end - start;
  if (length < 1) return;
  const count = Math.min(Math.max(2, Math.ceil(Math.abs(turn) / 7.5)), length);
  for (const key of ['x', 'z', ...(crane ? ['y'] : [])]) {
    const track = camera.props[key];
    track.keys = track.keys.filter((k) => k.f < start || k.f > end);
  }
  for (let i = 0; i <= count; i++) {
    const frame = Math.round(mix(start, end, i / count)),
      t = (frame - start) / length,
      u = ease ? t * t * (3 - 2 * t) : t;
    const { x, z } = orbitPoint(base.x, base.z, target.x, target.z, u * turn);
    insertKey(camera, 'x', frame, rnd(x, 4), 'Linear');
    insertKey(camera, 'z', frame, rnd(z, 4), 'Linear');
    if (crane) insertKey(camera, 'y', frame, rnd(base.y + crane * u, 4), 'Linear');
  }
}
/** Generate a key, fill and rim in editable scene units. Existing user-created
 * items are not deleted. A subsequent application updates just the managed rig. */
export function lightRig(sc: Scene, id: Look, sky: boolean, mute: boolean, angle: number, power: number) {
  const parts: Layer[] = [];
  const managed = sc.layers.filter((l) => l.space?.lighting && !l.lock);
  if (!sky) for (const l of managed) if (l.space?.lighting === 'Sky') l.hidden = true;
  if (mute)
    for (const l of sc.layers)
      if (l.space?.role === 'Light' && !l.lock && !managed.includes(l)) l.hidden = true;
  function build(label: Spatial['lighting'], o: Spatial, values: Record<string, number>, color: string) {
    const old = managed.find((l) => l.space?.lighting === label);
    const l = old || makeLayer(o.role === 'Light' ? 'light' : 'environment', id + ' · ' + label, '', sc);
    if (old) {
      sc.layers = sc.layers.filter((x) => x !== old);
      l.name = id + ' · ' + label;
      l.hidden = false;
      // An imported panorama or a manually assigned aim would silently
      // override the new sky or direction, even with a new preset selected.
      if (label === 'Sky') l.src = '';
      else delete l.space!.target;
    }
    installSpace(l, sc, { ...l.space, ...o, lighting: label }, values, color);
    parts.push(l);
    return l;
  }
  for (const { label, o, v, color } of lightingPlan(sc.h, id, sky, angle, power)) {
    if (o.role === 'Light') {
      v.x += sc.w / 2;
      v.y += sc.h / 2;
    }
    build(label, o, v, color);
  }
  sc.layers.unshift(...parts);
  return parts;
}

export const objectFilters = [
  'All objects',
  '3D & cards',
  'Cameras',
  'Lights & skies',
  'Rigs',
  'Flat artwork',
  'Node graphs',
  'Hidden',
  'Locked',
] as const;
export type ObjectFilter = (typeof objectFilters)[number];
export function activeShot(sc: Scene, frame: number, output = false) {
  return sc.layers.find((l) => {
    if (l.space?.role !== 'Camera' || l.hidden || l.in > frame || frame >= l.out || (output && l.guide))
      return false;
    let folder = l.folder;
    for (let i = 0; folder && i < 64; i++) {
      const owner = sc.layers.find((t) => t.id === folder);
      if (owner?.hidden) return false;
      folder = owner?.folder;
    }
    return true;
  });
}
/** Tree rows use the same ids as the timeline. Filtering is deliberately flat,
 * so a folded parent never hides a search result or a disconnected cyclic link. */
export function objectTree(sc: Scene, filter: ObjectFilter, search: string, collapsed: string[]) {
  const result: { layer: Layer; depth: number; children: boolean; open: boolean }[] = [];
  const flat = !!search || filter !== 'All objects',
    byId = new Map(sc.layers.map((l) => [l.id, l])),
    branches = new Map<string, Layer[]>(),
    seen = new Set<string>();
  function matches(l: Layer) {
    const o = l.space,
      r = o?.role || '';
    if (
      search &&
      ![l.name, r, o?.light, o?.shape, l.type, l.nodeGraph ? 'node graph' : '']
        .join(' ')
        .toLowerCase()
        .includes(search)
    )
      return false;
    switch (filter) {
      case '3D & cards':
        return ['Model', 'Card', 'Block'].includes(r);
      case 'Cameras':
        return l.type === 'camera';
      case 'Lights & skies':
        return r === 'Light' || r === 'World';
      case 'Rigs':
        return ['Control', 'Joint', 'Model'].includes(r) || !!l.parent;
      case 'Flat artwork':
        return (
          !r && ['image', 'drawing', 'shape', 'vector', 'text', 'solid', 'video', 'comp'].includes(l.type)
        );
      case 'Node graphs':
        return !!l.nodeGraph;
      case 'Hidden':
        return !!l.hidden;
      case 'Locked':
        return !!l.lock;
      default:
        return true;
    }
  }
  for (const l of sc.layers) {
    if (!matches(l)) continue;
    const key = !flat && (l.parent || l.folder),
      p = key && byId.has(key) ? key : '';
    const nodes = branches.get(p) || [];
    nodes.push(l);
    branches.set(p, nodes);
  }
  const visit = (l: Layer, depth: number, visible: boolean) => {
    if (seen.has(l.id) || depth > 128) return;
    seen.add(l.id);
    const subs = branches.get(l.id) || [],
      open = !collapsed.includes(l.id);
    if (visible) result.push({ layer: l, depth, children: !!subs.length, open });
    for (const item of subs) visit(item, depth + 1, visible && open);
  };
  for (const l of branches.get('') || []) visit(l, 0, true);
  if (!flat) for (const l of sc.layers) if (!seen.has(l.id)) visit(l, 0, true);
  return result;
}
