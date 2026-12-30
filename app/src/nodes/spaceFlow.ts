import { viewPath, viewTiming, type PathMode, type Speed } from '@/space/angles';
import { location } from '@/space/pose';
import { stageAt, type StageLink } from '@/space/stageLink';
import { Euler, Quaternion, Vector3 } from 'three';
import { angles, stagePose } from '@/space/pose';
import { planDepth, poseEdits, type DepthSpacing } from '@/space/editing';
import { lightingPlan, type Look } from '@/space/lighting';
import { assets } from '@/space/assets';
import { clamp, mix, mod, seedRand } from '@/model/math';
import { isIn } from '@/model/tracks';
import type { Layer, Scene } from '@/model/types';
import {
  boneKey,
  canCard,
  entry,
  isVisual3,
  layerEntry,
  toRad,
  type Entry,
  type RenderMode,
  type Set3,
  type Spatial,
  applySurface as coat,
} from '@/space/data';
import { samplePath } from './geometry';
import { specFor } from './catalog';
import type { NumericInput } from './signals';
import type { GraphNode, Signals } from './types';

interface Context {
  n: GraphNode;
  sc: Scene;
  source?: Layer;
  matrix?: import('./simulationInputs').MemberSpace['transform'];
  f: number;
  read: (k: string, at?: number) => number;
  x: NumericInput;
  input: Signals;
  color: (k: string) => string;
  warn: (message: string) => Signals;
}
const maxItems = 512;
const subjects = (list: Entry[]) => list.filter((e) => !['Camera', 'Light', 'World'].includes(e.o.role));
/** Bounded continuous camera-space noise: sample by absolute time so seeking,
 * recording and exporting give the same pose regardless of playback order. */
function sway(t: number, seed: number) {
  const rand = seedRand(Math.trunc(seed));
  const frequencies = Array.from({ length: 6 }, () => [
    0.75 + rand() * 0.65,
    2 + rand(),
    4 + rand() * 3,
    rand() * 17,
    rand() * 23,
    rand() * 29,
  ]);
  return (i: number) => {
    const [a, b, c, x, y, z] = frequencies[i];
    return 0.59 * Math.sin(t * a + x) + 0.27 * Math.sin(t * b + y) + 0.14 * Math.sin(t * c + z);
  };
}
function gradient(a: string, b: string, t: number) {
  const component = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16);
  return (
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(mix(component(a, i), component(b, i), t))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  );
}
function clone(e: Entry): Entry {
  return { ...e, o: { ...e.o }, v: { ...e.v } };
}
function merge(...groups: Entry[][]) {
  const seen = new Set<string>();
  const items: Entry[] = [];
  for (const group of groups)
    for (const e of group)
      if (!seen.has(e.id) && items.length < maxItems) {
        seen.add(e.id);
        items.push(e);
      }
  return items;
}
function remap(items: Entry[], id: string) {
  const ids = new Map(items.map((e, i) => [e.id, `${id}.${i}`]));
  const ref = (k?: string) => (k && ids.get(k)) || k;
  return items.map((src) => {
    const e = clone(src);
    e.id = ids.get(src.id)!;
    e.parent = ref(src.parent);
    e.o.target = ref(src.o.target);
    e.o.focusTarget = ref(src.o.focusTarget);
    e.o.pole = ref(src.o.pole);
    e.o.ikTarget = ref(src.o.ikTarget);
    if (src.o.chains)
      e.o.chains = src.o.chains.map((c) => ({ ...c, target: ref(c.target)!, pole: ref(c.pole) }));
    return e;
  });
}
function multiply(e: Entry, scale: number) {
  for (const k of ['sx', 'sy', 'sz']) e.v[k] *= scale;
}
function distribute({ n, x, input, warn }: Context, items: Entry[]): Signals {
  const config = n.values,
    mode = n.kind,
    random = seedRand(Math.trunc(x('seed'))),
    range = () => random() * 2 - 1;
  const count = (k: string) => clamp(Math.round(x(k)), 1, maxItems);
  const nx = count('nx'),
    ny = count('ny'),
    nz = count('nz'),
    path = input.geometry;
  const limit = items.some((e) => e.o.role === 'Model')
    ? 48
    : items.some((e) => e.o.role === 'Card')
      ? 32
      : maxItems;
  if (
    mode === 'path3D' &&
    (!path ||
      typeof path !== 'object' ||
      path.type !== 'geometry' ||
      !path.paths[0] ||
      path.paths[0].points.length < 2)
  )
    return warn('Connect a path with two or more points');
  const triangles = items.reduce(
    (n, e) => n + (e.o.role === 'Model' ? (assets.get(e.src ?? '')?.triangles ?? 0) : 0),
    0
  );
  const copies = Math.min(
    mode === 'grid3D' ? nx * ny * nz : count('count'),
    Math.max(1, Math.floor(limit / items.length)),
    Math.max(1, Math.floor(3000000 / Math.max(1, triangles)))
  );
  const placed: Entry[] = [];
  for (let i = 0; i < copies; i++) {
    const batch = remap(items, n.id + '-' + i);
    const t = i / Math.max(1, copies - 1);
    let dx = 0,
      dy = 0,
      dz = 0,
      angle = 0,
      yaw = 0,
      pitch = 0,
      scale = 1;
    if (mode === 'grid3D') {
      dx = ((i % nx) - (nx - 1) / 2) * x('dx');
      dy = ((Math.floor(i / nx) % ny) - (ny - 1) / 2) * x('dy');
      dz = (Math.floor(i / (nx * ny)) - (nz - 1) / 2) * x('dz');
    } else if (mode === 'instance3D') {
      dx = x('x') * i;
      dy = x('y') * i;
      dz = x('z') * i;
      angle = x('angle') * i;
      scale = Math.max(0.01, 1 + x('scale') * 0.01 * i);
    } else if (mode === 'sphere3D') {
      const y = 1 - (2 * (i + 0.5)) / copies,
        r = Math.sqrt(1 - y * y),
        a = x('angle') + x('speed') * x('time') + i * 137.50776405,
        d = Math.max(0.01, x('radius'));
      dx = d * r * Math.cos(toRad(a));
      dy = d * y;
      dz = d * r * Math.sin(toRad(a));
      if (config.align === 'Radial') {
        yaw = 90 - a;
        pitch = (-Math.asin(y) * 180) / Math.PI;
      }
    } else if (mode === 'scatter3D') {
      dx = (range() * x('w')) / 2;
      dy = (range() * x('h')) / 2;
      dz = (range() * x('d')) / 2;
      yaw = range() * x('turn');
      scale = Math.max(0.01, 1 + range() * x('jitter') * 0.01);
    } else {
      let u = 0,
        v = 0,
        turn = 0;
      const rise = t * x('rise');
      if (mode === 'radial3D') {
        const a = x('angle') + x('arc') * (Math.abs(x('arc')) === 360 ? i / copies : t);
        u = x('radius') * Math.cos(toRad(a));
        v = x('radius') * Math.sin(toRad(a));
        turn = a;
      } else if (typeof path === 'object' && path.type === 'geometry') {
        const progress = (path.paths[0].closed ? i / copies : t) + x('progress') / 100;
        const sample = samplePath(path, progress === 1 ? 1 : mod(progress, 1));
        u = sample.x;
        v = sample.y;
        turn = sample.angle;
      }
      if (config.align === 'Fixed') turn = 0;
      if (config.plane === 'XZ') {
        dx = u;
        dz = v;
        dy = rise;
        yaw = -turn;
      } else if (config.plane === 'YZ') {
        dy = u;
        dz = v;
        dx = rise;
        pitch = turn;
      } else {
        dx = u;
        dy = v;
        dz = rise;
        angle = turn;
      }
    }
    for (const e of batch) {
      if (!e.parent) {
        e.v.x += dx;
        e.v.y += dy;
        e.v.z += dz;
        e.v.ry += yaw;
        e.v.rx += pitch;
        e.v.rot += angle;
        multiply(e, scale);
      }
      placed.push(e);
    }
  }
  return { space: { type: 'space', items: placed }, count: copies };
}
/** No device, DOM or scene mutation is involved here. An RGBA output is a lazy
 * recipe so it can be rendered at the preview, export or nested instance size. */
export function spaceFlow(ctx: Context): Signals {
  const { n, x, source, input, sc, f, read, color, warn } = ctx,
    c = n.values;
  const get = (k: string) => {
    const b = input[k];
    return typeof b === 'object' && b.type === 'space' ? b.items : [];
  };
  const items = get('space'),
    first = items[0],
    mat = typeof input.surface === 'object' && input.surface.type === 'surface' ? input.surface : undefined;
  const texture = typeof input.image === 'object' && input.image.type === 'image' ? input.image : undefined;
  const values = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, x(k)]));
  const pos = ['x', 'y', 'z'],
    rot = ['rx', 'ry', 'rot'],
    at = ['tx3', 'ty3', 'tz3'];
  const result = (list: Entry[]): Signals => ({ space: { type: 'space', items: list }, count: list.length });
  const one = (o: Spatial, v: Record<string, number>, col?: string) => {
    const e = coat(entry(sc, n.id, o, v, col), mat);
    if (n.label) e.name = n.label;
    return result([e]);
  };
  switch (n.kind) {
    case 'object3D':
      return one(
        { role: 'Block', shape: c.shape as Spatial['shape'] },
        values(...pos, 'wide3', 'high3', 'deep3'),
        color('color')
      );
    case 'card3D':
    case 'constObject':
    case 'member3D': {
      if (!source) return warn('Choose a member');
      if ((!source.space || n.kind === 'card3D') && !canCard(source))
        return warn('Choose a 3D layer or artwork');
      const card = n.kind === 'card3D' || !source.space;
      const e = layerEntry(source, sc, f, read, card ? 'Card' : undefined);
      const m = ctx.matrix;
      if (e.o.role === 'Card' && !e.o.linked && m) {
        const sx = Math.hypot(m.a, m.b) || 0.00001;
        const { ax, ay } = e.v;
        const flat = {
          x: m.e + m.a * ax + m.c * ay,
          y: m.f + m.b * ax + m.d * ay,
          sx: sx * 100,
          sy: ((m.a * m.d - m.b * m.c) * 100) / sx,
          rot: (Math.atan2(m.b, m.a) * 180) / Math.PI,
        };
        if (Object.values(flat).every(Number.isFinite)) {
          e.parent = undefined;
          Object.assign(e.v, flat);
        }
      }
      if (n.kind === 'card3D') {
        e.o = {
          role: 'Card',
          keepSize: c.size === 'Preserve',
          billboard: c.billboard as Spatial['billboard'],
          shading: c.shading as Spatial['shading'],
        };
        Object.assign(e.v, values('z', 'parallax'));
      }
      e.hidden = !!source.hidden || !isIn(source, f);
      return result([e]);
    }
    case 'image3D': {
      if (!texture) return warn('Connect an image');
      const e = entry(
        sc,
        n.id,
        {
          role: 'Card',
          billboard: c.billboard as Spatial['billboard'],
          keepSize: c.size === 'Preserve',
          shading: 'Unlit',
        },
        values(...pos, 'opacity')
      );
      e.texture = texture;
      return result([e]);
    }
    case 'material3D':
      return {
        surface: {
          type: 'surface',
          texture,
          color: color('color'),
          rough: x('rough'),
          metal: x('metal'),
          glow: x('glow'),
          opacity: x('opacity'),
          unlit: c.shading === 'Unlit',
        },
      };
    case 'camera3D':
      return one(
        {
          role: 'Camera',
          projection: c.projection as Spatial['projection'],
          targetMode: c.aim as Spatial['targetMode'],
        },
        values(...pos, ...rot, ...at, 'lens', 'zoom')
      );
    case 'savedCam3D': {
      const views = c.order === 'Reverse' ? sc.views?.slice().reverse() : sc.views;
      if (!views?.length) return warn('Open Director → Saved views to save a camera or a working angle.');
      const mode = (c.path ?? 'Smooth') as PathMode,
        speed = (c.speed ?? 'Continuous') as Speed;
      if (mode !== 'Cuts' && views.some((v) => v.projection !== views[0].projection))
        return warn('Use Cuts for mixed projections');
      const start = Math.round(x('first')),
        end = x('last', -1) < 0 ? sc.n : Math.round(x('last')) + 1;
      if (c.timing !== 'Progress' && end - start < views.length)
        return warn('Allow at least one frame per saved view');
      const t =
        c.timing === 'Progress'
          ? clamp(x('progress'), 0, 1)
          : viewTiming(start, end, views.length, mode, speed).progress(x('frame'));
      const item = viewPath(views, mode, speed)(t),
        stop = views[Math.min(views.length - 1, Math.floor(t * views.length))];
      const e = entry(
        sc,
        mode === 'Cuts' ? n.id + '-v-' + stop.id : n.id,
        { role: 'Camera', targetMode: 'Free', projection: item.projection },
        { ...item.v, x: item.v.x - sc.w / 2, y: item.v.y - sc.h / 2 }
      );
      e.name = mode === 'Cuts' ? stop.name : 'Saved views';
      return result([e]);
    }
    case 'meter3D': {
      const targets = get('target'),
        pool = targets.length ? targets : subjects(items);
      const t = pool[Math.round(x('index'))];
      if (!t) return warn('Connect an object or choose a subject in the scene');
      const pose = stagePose(sc, merge(items, targets), f),
        actor = pose.actors.get(t.id);
      if (!actor) return warn('Subject is outside the scene limit');
      const p = location(actor.pivot).applyMatrix4(pose.camera.matrixWorldInverse);
      const depth = -p.z,
        focus = pose.shot.v.focus;
      p.applyMatrix4(pose.camera.projectionMatrix);
      const sx = Number.isFinite(p.x) ? (p.x + 1) * 0.5 * sc.w : 0,
        sy = Number.isFinite(p.y) ? (1 - p.y) * 0.5 * sc.h : 0;
      return {
        x: sx,
        y: sy,
        position: { type: 'vec2' as const, x: sx, y: sy },
        depth,
        focus,
        delta: depth - focus,
        lens: pose.shot.v.lens,
        inside: Number(depth > 0 && Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1),
      };
    }
    case 'orbitCam3D': {
      const a = toRad(x('angle') + x('time') * x('speed')),
        r = Math.max(0.01, x('radius')),
        h = x('height');
      return one(
        { role: 'Camera', projection: 'Perspective', targetMode: 'Target' },
        {
          ...values(...at, 'lens', 'dof'),
          x: x('tx3') + r * Math.sin(a),
          y: x('ty3') - h,
          z: x('tz3') - r * Math.cos(a),
          focus: Math.hypot(r, h),
        }
      );
    }
    case 'rail3D': {
      const path = input.geometry;
      if (
        !path ||
        typeof path !== 'object' ||
        path.type !== 'geometry' ||
        !path.paths.length ||
        path.paths[0].points.length < 2
      )
        return warn('Connect a rail path with two or more points');
      const t = (x('progress') + x('speed') * x('time')) / 100,
        reverse = c.loop === 'Ping-pong' && mod(t, 2) > 1;
      const u =
        c.loop === 'Once' ? clamp(t, 0, 1) : c.loop === 'Ping-pong' ? 1 - Math.abs(mod(t, 2) - 1) : mod(t, 1);
      const { x: px, y: py, angle, length } = samplePath(path, u);
      if (!length) return warn('Use a path with nonzero length');
      const axes = (a: number, b: number) =>
        c.plane === 'XZ' ? [a, 0, b] : c.plane === 'YZ' ? [0, a, b] : [a, b, 0];
      const offset = axes(px, py),
        step = axes(Math.cos(toRad(angle)), Math.sin(toRad(angle)));
      const v = values(...pos, ...at, 'lens');
      for (let i = 0; i < 3; i++) {
        v[pos[i]] += offset[i];
        if (c.aim === 'Along rail')
          v[at[i]] = v[pos[i]] + step[i] * sc.h * (reverse ? -1 : 1) * (x('speed') < 0 ? -1 : 1);
      }
      v.focus = Math.hypot(...at.map((k, i) => v[k] - v[pos[i]]));
      return one({ role: 'Camera', targetMode: 'Target' }, v);
    }
    case 'mixCameras3D': {
      const aa = get('a'),
        bb = get('b');
      if ([aa, bb].some((es) => !es.some((e) => !e.hidden && e.o.role === 'Camera')))
        return warn('Supply two visible shots');
      const a = stagePose(sc, aa, f),
        b = stagePose(sc, bb, f),
        t = clamp(x('factor'), 0, 1);
      const p = a.camera.position.clone().lerp(b.camera.position, t),
        q = a.camera.quaternion.clone().slerp(b.camera.quaternion, t);
      const v: Record<string, number> = { x: p.x, y: -p.y, z: -p.z, ...angles(q) };
      for (const k of ['lens', 'zoom', 'focus', 'dof']) v[k] = mix(a.shot.v[k], b.shot.v[k], t);
      return one({ role: 'Camera', targetMode: 'Free', projection: (t < 0.5 ? a : b).shot.o.projection }, v);
    }
    case 'kit3D': {
      const plan = lightingPlan(
        sc.h,
        c.look as Look,
        c.world !== 'Lights only',
        x('angle'),
        x('power') / 100
      );
      return result(
        plan.map(({ label, o, v, color }) => ({ ...entry(sc, n.id + '-' + label, o, v, color), name: label }))
      );
    }
    case 'grade3D': {
      const list = items.map(clone),
        sky =
          list.find((e) => e.o.role === 'World' && !e.hidden) ??
          entry(sc, n.id, { role: 'World', sky: 'Transparent' });
      if (!list.includes(sky)) list.unshift(sky);
      Object.assign(sky.v, values('contrast3', 'saturation3', 'warmth3', 'vignette3', 'exposure3', 'bloom3'));
      return result(list.slice(0, maxItems));
    }
    case 'cut3D': {
      const list = get(x('frame') < x('cut') ? 'a' : 'b');
      return list.length ? result(list) : warn('Connect both shots');
    }
    case 'light3D':
      return one(
        { role: 'Light', light: c.light as Spatial['light'], targetMode: 'Target', cast: c.shadow !== 'Off' },
        values(...pos, ...at, 'power3', 'range3', 'spot3'),
        color('color')
      );
    case 'world3D':
      return one(
        { role: 'World', sky: c.sky as Spatial['sky'], ground: color('ground') },
        values('ambient3', 'skyAngle', 'fog3', 'reflect3', 'bloom3', 'exposure3'),
        color('color')
      );
    case 'control3D':
      return one({ role: 'Control' }, values(...pos, ...rot), '#69e1bc');
    case 'chain3D': {
      const a = entry(sc, n.id + '-a', { role: 'Joint' }, { ...values(...pos), tip: x('a') }),
        b = entry(sc, n.id + '-b', { role: 'Joint' }, { x: x('a'), tip: x('b'), rot: x('bend') });
      b.parent = a.id;
      const parts = (key: string, id: string) =>
        remap(get(key), n.id + '-' + key).map((t) => {
          if (!t.parent) t.parent = id;
          return t;
        });
      return result(merge([a, b], parts('upper', a.id), parts('lower', b.id)));
    }
    case 'merge3D': {
      const list = merge(...specFor(n).inputs.filter((p) => p.type === 'space').map((p) => get(p.id)));
      return list.length ? result(list) : warn('Connect a 3D branch');
    }
    case 'render3D': {
      const objects = merge(get('camera'), get('lights'), get('world'), items);
      if (!objects.length) return warn('Connect a scene or object');
      const space: Set3 = {
        type: 'space',
        items: objects,
        stage: stageAt((c.stage ?? 'Independent') as StageLink, x('cameraFrom'), f, x('cameraThrough', -1)),
        renderer: n.id,
        mode: c.mode === 'Scene settings' ? undefined : (c.mode as RenderMode),
      };
      return { image: { type: 'image', parts: [{ space, opacity: clamp(x('opacity') / 100, 0, 1) }] } };
    }
  }
  if (!first) return warn('Connect a 3D object or scene');
  const changed = items.map(clone);
  switch (n.kind) {
    case 'rack3D': {
      const cam = changed.find((e) => e.o.role === 'Camera' && !e.hidden);
      if (!cam) return warn('Connect a camera');
      let a = x('near'),
        b = x('far');
      if (c.source !== 'Manual') {
        const list = subjects(items),
          aa = list[Math.round(x('a'))],
          bb = list[Math.round(x('b'))];
        if (!aa || !bb) return warn('Include two subjects in Scene, or choose Manual');
        const pose = stagePose(sc, items, f);
        const distance = (item: Entry) =>
          -location(pose.actors.get(item.id)!.pivot).applyMatrix4(pose.camera.matrixWorldInverse).z;
        a = distance(aa);
        b = distance(bb);
      }
      let t = clamp(
        c.timing === 'Progress'
          ? x('progress')
          : (x('frame') - x('first')) / Math.max(1, x('last') - x('first')),
        0,
        1
      );
      if (c.curve !== 'Linear') t = t * t * (3 - 2 * t);
      delete cam.o.focusTarget;
      cam.v.focus = Math.max(0.1, mix(a, b, t));
      cam.v.dof = clamp(x('dof'), 0, 60);
      break;
    }
    case 'handheld3D': {
      const cam = changed.find((e) => e.o.role === 'Camera' && !e.hidden);
      if (!cam) return warn('Connect a camera');
      const w = clamp(x('influence') / 100, 0, 1);
      if (w === 0) break;
      const noise = sway(x('time') * x('rate') * Math.PI * 2, x('seed'));
      const { camera } = stagePose(sc, items, f),
        turn = toRad(x('turn')) * w;
      const p = new Vector3(noise(0), noise(1), noise(2) * 0.45)
        .multiplyScalar(x('pan') * w)
        .applyQuaternion(camera.quaternion)
        .add(camera.position);
      const q = camera.quaternion
        .clone()
        .multiply(
          new Quaternion().setFromEuler(
            new Euler(noise(3) * turn, noise(4) * turn, noise(5) * toRad(x('roll')) * w, 'YXZ')
          )
        );
      cam.parent = undefined;
      cam.o = {
        role: 'Camera',
        targetMode: 'Free',
        projection: cam.o.projection,
        focusTarget: cam.o.focusTarget,
      };
      Object.assign(cam.v, { x: p.x, y: -p.y, z: -p.z, ...angles(q), shake: 0 });
      break;
    }
    case 'dollyZoom3D': {
      const cam = changed.find((e) => e.o.role === 'Camera' && !e.hidden);
      if (!cam || cam.o.projection === 'Orthographic') return warn('Connect an active perspective camera');
      const { camera, shot } = stagePose(sc, items, f);
      const depth = Math.max(0.01, x('distance') > 0 ? x('distance') : shot.v.focus),
        next = clamp(x('lens'), 1, 800),
        factor = next / clamp(cam.v.lens, 1, 800),
        d = depth * (1 - factor);
      const p = camera.position.clone().add(new Vector3(0, 0, -d).applyQuaternion(camera.quaternion));
      cam.parent = undefined;
      cam.o = { role: 'Camera', projection: 'Perspective', targetMode: 'Free' };
      Object.assign(cam.v, {
        x: p.x,
        y: -p.y,
        z: -p.z,
        ...angles(camera.quaternion),
        focus: depth * factor,
        lens: next,
        shake: 0,
      });
      break;
    }
    case 'focus3D': {
      const cam = changed.find((e) => e.o.role === 'Camera' && !e.hidden),
        targets = get('target');
      const ref = targets.length
        ? targets
        : changed.filter((e) => !['World', 'Camera', 'Light'].includes(e.o.role));
      const t = ref[Math.max(0, Math.round(x('index')))];
      if (!cam || !t || cam.id === t.id) return warn('Connect a camera and choose a valid subject');
      cam.o.focusTarget = t.id;
      if (c.aim === 'Follow') {
        cam.o.targetMode = 'Target';
        cam.o.target = t.id;
      }
      Object.assign(cam.v, values('focusBias', 'dof'));
      return result(merge(changed, targets));
    }
    case 'stack3D': {
      const cards = changed.filter((e) => e.o.role === 'Card');
      if (!cards.length) return warn('Connect artwork cards or 3D Layers');
      const depths = planDepth(
        cards.length,
        x('front'),
        x('gap'),
        c.spacing as DepthSpacing,
        c.order === 'Back to front'
      );
      cards.forEach((e, i) => {
        e.o.keepSize = c.size === 'Preserve';
        e.v.z = depths[i];
        e.v.parallax = x('parallax');
      });
      break;
    }
    case 'slot3D': {
      const index = Math.round(x('slot'));
      const models = changed.filter(
        (e) => e.o.role === 'Model' && index >= 0 && index < (assets.get(e.src || '')?.surfaces.length ?? 0)
      );
      if (!models.length) return warn('Choose a material slot on an imported 3D Layer');
      for (const e of models) {
        const swatch = mat ? { color: mat.color, metal: mat.metal, rough: mat.rough, glow: mat.glow } : {};
        e.o.slots = { ...e.o.slots, [index]: { ...e.o.slots?.[index], ...swatch, mute: c.state === 'Hide' } };
      }
      break;
    }
    case 'pose3D': {
      const index = Math.round(x('pose')),
        t = clamp(x('influence') / 100, 0, 1);
      let hit = false;
      for (const e of changed) {
        const pose = e.o.poses?.[index],
          asset = assets.get(e.src || '');
        if (e.o.role !== 'Model' || !pose || !asset || !e.layer) continue;
        const edits = poseEdits(e.layer, asset, pose, c.mirror === 'Mirror X');
        for (const k of Object.keys(e.v)) if (/^bone\d+_/.test(k) && edits[k] === undefined) edits[k] = 0;
        for (const [k, v] of Object.entries(edits)) e.v[k] = mix(e.v[k] || 0, v, t);
        hit = true;
      }
      if (!hit) return warn('Choose a saved model pose by zero-based index');
      break;
    }
    case 'gradient3D': {
      const list = changed.filter(
        (e) => e.o.role === 'Block' || e.o.role === 'Model' || e.o.role === 'Light'
      );
      if (!list.length) return warn('Connect blocks, models or lights');
      const key = String(c.order).toLowerCase(),
        random = seedRand(Math.trunc(x('seed')));
      const bands = clamp(Math.round(x('bands')), 2, 512) - 1;
      const coords = list.map((e, i) => (key === 'random' ? random() : pos.includes(key) ? e.v[key] : i));
      const min = Math.min(...coords),
        span = Math.max(...coords) - min || 1;
      list.forEach((e, i) => {
        const p = (coords[i] - min) / span + x('shift') / 100;
        const t = Math.round((p === 1 ? 1 : mod(p, 1)) * bands) / bands;
        e.color = gradient(color('start'), color('end'), t);
        if (e.o.role === 'Model') e.o.shading = 'Standard';
        if (e.o.role !== 'Light') e.v.glow = (e.v.glow || 0) + x('glow');
      });
      break;
    }
    case 'effector3D': {
      const t = get('target')[0],
        r = Math.max(0.01, x('radius')),
        weight = clamp(x('influence') / 100, 0, 1);
      for (const e of changed) {
        if (e.parent || e.id === t?.id || e.o.role === 'World') continue;
        const distance = Math.hypot(...pos.map((k) => e.v[k] - (t?.v[k] ?? x(k))));
        const u = clamp(1 - distance / r, 0, 1),
          k = weight * (c.falloff === 'Smooth' ? u * u * (3 - 2 * u) : c.falloff === 'Sharp' ? u * u : u);
        for (const axis of pos) e.v[axis] += x('d' + axis) * k;
        e.v.ry += x('turn') * k;
        multiply(e, Math.max(0.001, 1 + x('scale') * 0.01 * k));
      }
      break;
    }
    case 'reveal3D': {
      const list = changed.filter((e) => !e.parent && isVisual3(e)),
        random = seedRand(Math.trunc(x('seed')));
      if (c.order === 'Reverse') list.reverse();
      if (c.order === 'Random')
        for (let i = list.length - 1; i > 0; i--) {
          const j = Math.floor(random() * (i + 1));
          [list[i], list[j]] = [list[j], list[i]];
        }
      const duration = clamp(x('soft') / 100, 0.001, 1),
        progress = clamp(x('progress'), 0, 1);
      list.forEach((e, i) => {
        const t = clamp((progress - ((1 - duration) * i) / Math.max(1, list.length - 1)) / duration, 0, 1),
          k = t * t * (3 - 2 * t);
        if (!t) e.hidden = true;
        if (c.effect === 'Opacity') e.v.opacity *= k;
        else multiply(e, k);
      });
      break;
    }
    case 'shade3D':
      if (!mat) return warn('Connect a material');
      return result(changed.map((e) => coat(e, mat)));
    case 'lens3D': {
      const camera = changed.find((e) => e.o.role === 'Camera');
      if (!camera) return warn('Connect a camera');
      Object.assign(camera.v, values('lens', 'zoom', 'focus', 'dof', 'shake'));
      break;
    }
    case 'transform3D': {
      for (const e of changed)
        if (!e.parent) {
          for (const k of [...pos, ...rot, 'ax', 'ay', 'az'])
            e.v[k] = (c.apply === 'Absolute' ? 0 : e.v[k] || 0) + x(k);
          for (const k of ['sx', 'sy', 'sz']) e.v[k] = (c.apply === 'Absolute' ? 1 : e.v[k] / 100) * x(k);
        }
      break;
    }
    case 'measure3D': {
      const val = items[clamp(Math.round(x('index')), 0, items.length - 1)].v;
      return {
        ...Object.fromEntries(
          [...pos, ...rot, 'sx', 'sy', 'sz', 'count'].map((k) => [
            k,
            k === 'count' ? items.length : (val[k] ?? 0),
          ])
        ),
        position: { type: 'vec3' as const, x: val.x ?? 0, y: val.y ?? 0, z: val.z ?? 0 },
        rotation: { type: 'vec3' as const, x: val.rx ?? 0, y: val.ry ?? 0, z: val.rot ?? 0 },
        scale: { type: 'vec3' as const, x: val.sx ?? 0, y: val.sy ?? 0, z: val.sz ?? 0 },
      };
    }
    case 'parent3D': {
      const parents = get('parent'),
        parent = parents[clamp(Math.round(x('index')), 0, parents.length - 1)];
      if (!parent || items.some((e) => e.id === parent.id)) return warn('Connect a different parent');
      for (const e of changed)
        if (!e.parent) {
          e.parent = parent.id;
          e.o.socket = Math.round(x('bone'));
          if (c.place === 'Snap') Object.assign(e.v, { x: 0, y: 0, z: 0 });
        }
      return result(merge(parents, changed));
    }
    case 'constrain3D': {
      const targets = get('target'),
        t = targets[0];
      if (!t) return warn('Connect a target');
      for (const e of changed)
        if (e.id !== t.id) {
          e.o.target = t.id;
          e.o.targetMode = 'Free';
          e.o.constraint = c.constraint as Spatial['constraint'];
          e.v.weight3 = x('influence');
        }
      return result(merge(changed, targets));
    }
    case 'ik3D': {
      const targets = get('target'),
        poles = get('pole'),
        root = changed.find((e) => e.o.role === 'Joint' || e.o.role === 'Model');
      if (!targets[0] || !root) return warn('Connect a bone chain or skinned model and a target');
      root.v.ikMix = x('ikMix');
      root.v.twist = x('twist');
      if (root.o.role === 'Joint') {
        root.o.ikTarget = targets[0].id;
        root.o.pole = poles[0]?.id;
      } else
        root.o.chains = [
          ...(root.o.chains || []),
          { target: targets[0].id, pole: poles[0]?.id, end: Math.round(x('end')) },
        ];
      return result(merge(changed, targets, poles));
    }
    case 'fk3D': {
      const index = clamp(Math.round(x('bone')), 0, 4095),
        joint = changed.filter((e) => e.o.role === 'Joint')[index],
        model = changed.find((e) => e.o.role === 'Model');
      if (!joint && !model) return warn('Connect a chain or imported model');
      for (const k of [...pos, ...rot]) {
        const v = (model || joint)!.v,
          key = model ? boneKey(index, k) : k;
        v[key] = (v[key] || 0) + x(k);
      }
      break;
    }
    case 'clip3D': {
      if (!changed.some((e) => e.o.role === 'Model')) return warn('Connect an imported model via 3D Layer');
      for (const e of changed)
        if (e.o.role === 'Model') {
          Object.assign(e.o, { clip: Math.round(x('a')), clipB: Math.round(x('b')), loop: c.loop });
          Object.assign(e.v, values('clipRate', 'clipOffset', 'clipBlend'), {
            clipTime: x('time') * x('clipRate') + x('clipOffset'),
          });
        }
      break;
    }
    case 'animate3D': {
      const angle = x('time') * 360 * x('speed') + x('phase');
      let i = 0;
      for (const e of changed)
        if (!e.parent) {
          const t = Math.sin(toRad(angle + i * x('step')));
          for (const k of pos) e.v[k] += t * x(k);
          e.v[c.axis === 'Y' ? 'ry' : c.axis === 'X' ? 'rx' : 'rot'] += x('time') * x('spin');
          multiply(e, Math.max(0.001, 1 + t * 0.01 * x('scale')));
          if (e.o.role === 'Model') e.v.clipTime -= i * x('stagger');
          i++;
        }
      break;
    }
    default:
      return distribute(ctx, items);
  }
  return result(changed);
}
