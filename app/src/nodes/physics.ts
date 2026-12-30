import { fracture } from './fracture';
import { clamp, mix, mod, seedRand } from '@/model/math';
import type { Point } from '@/model/types';
import {
  circlePath,
  noise3,
  objectSignal,
  positive,
  vecPoint,
  unit,
  type Collider,
  type DynamicsContext,
  type Effector,
  type Force,
} from './fields';
import { atPin, clothTopology, passes } from './clothMesh';
import {
  closedContour,
  contact,
  contourBounds,
  contourCollider,
  covers,
  emitPoint,
  fieldKey,
} from './contours';
import { geometry, line, radians, samplePath, transformGeometry, TAU } from './geometry';
import type { ClothSurface, Picture, Polyline, Signals } from './types';

interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}
interface Push {
  x: number;
  y: number;
}
export const forceLimit = 12;
/** Accumulate in the supplied vector: the same fields drive particles, cloth
 * vertices and fluid cells without allocating a vector per force per step. */
export function forces(
  fields: Effector[],
  x: number,
  y: number,
  vx: number,
  vy: number,
  t: number,
  out: Push
) {
  let ax = 0,
    ay = 0;
  for (const field of fields) {
    switch (field.kind) {
      case 'wind': {
        const strength = 1 + field.gust * Math.sin(field.frequency * t * TAU);
        ax += field.x * strength;
        ay += field.y * strength;
        break;
      }
      case 'drag': {
        const k = field.drag + field.friction / Math.max(1, Math.sqrt(vx * vx + vy * vy));
        ax -= k * vx;
        ay -= k * vy;
        break;
      }
      case 'radial': {
        const dx = x - field.x,
          dy = y - field.y,
          rr = dx * dx + dy * dy;
        if (rr >= field.radius ** 2) break;
        const r = Math.sqrt(rr),
          k = (1 - r / field.radius) / Math.max(r, field.radius * 0.23);
        ax += (-field.pull * dx - field.spin * dy) * k;
        ay += (-field.pull * dy + field.spin * dx) * k;
        break;
      }
      case 'turbulence': {
        const u = x / field.size,
          v = y / field.size,
          w = field.rate * t;
        ax += (noise3(u, v, w, field.seed) * 2 - 1) * field.strength;
        ay += (noise3(v, w, u, field.seed + 7) * 2 - 1) * field.strength;
        break;
      }
    }
  }
  out.x = clamp(ax, -50000, 50000);
  out.y = clamp(ay, -50000, 50000);
}
export function collisionShape(c: Collider) {
  if (c.contour) return c.contour;
  const { x, y, width: w, height: h } = c;
  if (c.shape === 'Floor')
    return line(
      [
        [x - w / 2, y],
        [x + w / 2, y],
      ],
      false
    );
  if (c.shape === 'Circle') return geometry([circlePath(x, y, w / 2, 72)]);
  return line([
    [x - w / 2, y - h / 2],
    [x + w / 2, y - h / 2],
    [x + w / 2, y + h / 2],
    [x - w / 2, y + h / 2],
  ]);
}
export function blocked(c: Collider, x: number, y: number, cell = 0) {
  if (c.contour) return covers(c.contour, x, y, cell) !== (c.shape === 'Bounds');
  const dx = Math.abs(x - c.x),
    dy = Math.abs(y - c.y);
  if (c.shape === 'Floor') return y >= c.y;
  if (c.shape === 'Circle') return dx * dx + dy * dy <= (c.width * c.width) / 4;
  const box = dx <= c.width / 2 && dy <= c.height / 2;
  return c.shape === 'Bounds' ? !box : box;
}
/** Project a circular body out of the collider, then resolve the normal and
 * tangent separately so friction never adds energy to a collision. */
function collide(p: Body, c: Collider, r: number, ox: number, oy: number) {
  function resolve(nx: number, ny: number, depth: number) {
    p.x += nx * depth;
    p.y += ny * depth;
    const vn = p.vx * nx + p.vy * ny;
    if (vn < 0) {
      const tx = p.vx - vn * nx,
        ty = p.vy - vn * ny;
      const normal = -vn * (vn < -8 ? c.bounce : 0);
      p.vx = normal * nx + tx * (1 - c.friction);
      p.vy = normal * ny + ty * (1 - c.friction);
    }
    return true;
  }
  if (c.contour) return contact(c, p.x, p.y, r, ox, oy, resolve);
  const dx = p.x - c.x,
    dy = p.y - c.y;
  if (c.shape === 'Floor') return dy + r >= 0 && resolve(0, -1, dy + r);
  if (c.shape === 'Circle') {
    const d = Math.hypot(dx, dy),
      depth = c.width / 2 + r - d;
    return depth >= 0 && resolve(d ? dx / d : 0, d ? dy / d : -1, depth);
  }
  const sx = dx < 0 ? -1 : 1,
    sy = dy < 0 ? -1 : 1;
  if (c.shape === 'Bounds') {
    const u = Math.abs(dx) - Math.max(0, c.width / 2 - r),
      v = Math.abs(dy) - Math.max(0, c.height / 2 - r);
    if (u >= 0) resolve(-sx, 0, u);
    if (v >= 0) resolve(0, -sy, v);
    return u >= 0 || v >= 0;
  }
  const u = c.width / 2 + r - Math.abs(dx),
    v = c.height / 2 + r - Math.abs(dy);
  return u >= 0 && v >= 0 && (u < v ? resolve(sx, 0, u) : resolve(0, sy, v));
}
function advance(p: Body, fields: Effector[], t: number, dt: number, g: number, r: number, mass = 1) {
  const a = { x: 0, y: 0 };
  forces(fields, p.x, p.y, p.vx, p.vy, t, a);
  p.vx = clamp(p.vx + (a.x * dt) / mass, -6000, 6000);
  p.vy = clamp(p.vy + (g + a.y / mass) * dt, -6000, 6000);
  const ox = p.x,
    oy = p.y;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  let hit = false;
  for (const f of fields) if (f.kind === 'collider' && collide(p, f, r, ox, oy)) hit = true;
  return hit;
}

function particles({ x, time, n, source }: DynamicsContext, fields: Effector[]) {
  const origins = seedRand(x('seed') ^ 0x55ac);
  const paths: Polyline[] = [],
    trails: Polyline[] = [];
  const count = Math.round(clamp(x('count'), 0, 128)),
    life = clamp(x('life'), 0.02, 8),
    rand = seedRand(x('seed'));
  const spread = radians(x('spread')),
    heading = radians(x('angle')),
    speed = x('speed'),
    g = x('gravity');
  for (let i = 0; i < count; i++) {
    const seed = rand(),
      age = n.values.mode === 'Burst' ? time : mod(time + seed * life, life);
    if (time < 0 || age >= life) continue;
    const a = heading + (rand() - 0.5) * spread,
      v = speed * (0.58 + 0.52 * rand());
    const r = clamp(x('radius'), 0.1, 500) * (0.4 + 0.75 * rand()) * (1 - (age / life) ** 3);
    const [px, py] = source ? emitPoint(source, n.values.emitFrom === 'Outline', origins) : [0, 0];
    const p: Body = { x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v };
    const tail: Point[] = [];
    const steps = Math.ceil(age * 48);
    for (let j = 0; j < steps; j++) {
      if (j >= steps - 4) tail.push([p.x, p.y]);
      advance(p, fields, time - age + j / 48, Math.min(1 / 48, age - j / 48), g, r);
    }
    tail.push([p.x, p.y]);
    trails.push({ closed: false, points: tail });
    paths.push(circlePath(p.x, p.y, r));
  }
  return { geometry: geometry(paths), trails: geometry(trails), count: paths.length };
}

interface Vertex extends Body {
  pin: boolean;
  ox: number;
  oy: number;
}
interface Link {
  a: Vertex;
  b: Vertex;
  length: number;
  k: number;
}
/** Retain at most four cloth configurations, each with half-second
 * checkpoints and one recent state for playback. Only whole, constant-size
 * integration steps are reusable; the final fractional tick is always local
 * to the requested frame. No returned geometry aliases the solver buffers. */
const clothStates = new Map<string, Map<number, Float64Array>>();
function replay(key: string, last: number, vertices: Vertex[], tears?: Uint8Array) {
  const saved = clothStates.get(key) ?? new Map<number, Float64Array>();
  clothStates.delete(key);
  clothStates.set(key, saved);
  if (clothStates.size > 4) clothStates.delete(clothStates.keys().next().value!);
  let start = 0;
  for (const tick of saved.keys()) if (tick <= last && tick > start) start = tick;
  const previous = saved.get(start);
  if (previous) {
    let i = 0;
    for (const v of vertices) {
      v.x = previous[i++];
      v.y = previous[i++];
      v.vx = previous[i++];
      v.vy = previous[i++];
    }
    if (tears) tears.set(previous.subarray(i));
  }
  return {
    start,
    after(tick: number) {
      if (tick > last || (tick !== last && tick % 24)) return;
      const state = new Float64Array(vertices.length * 4 + (tears?.length ?? 0));
      let i = 0;
      for (const v of vertices) {
        state[i++] = v.x;
        state[i++] = v.y;
        state[i++] = v.vx;
        state[i++] = v.vy;
      }
      if (tears) state.set(tears, i);
      if (tick === last) for (const k of saved.keys()) if (k % 24) saved.delete(k);
      saved.set(tick, state);
    },
  };
}
/** Position-based constraints, replayed from rest on a fixed clock. A rope,
 * fabric and soft ring use different rest shapes and connection patterns. */
function mesh(ctx: DynamicsContext, fields: Effector[]): Signals {
  const { x, n, time, source, artwork, artBox, warn } = ctx;
  const pv = ctx.wired('position') ? vecPoint(ctx.input.position) : undefined;
  const rope = n.kind === 'rope',
    cloth = n.kind === 'cloth';
  const original = cloth ? clothTopology(ctx) : undefined;
  if (typeof original === 'string') return warn(original);
  const limit = n.values.tearing === 'Tear' ? clamp(x('strength'), 0.01, 5000) * 0.01 : 0;
  const seams = original && limit ? fracture(original, limit) : undefined;
  const fabric = seams?.topology ?? original;
  const cols = rope ? Math.round(clamp(x('count'), 2, 56)) + 1 : 24;
  const iterations = rope ? 8 : cloth ? passes(x('iterations')) : 3;
  const pins = n.values.pin;
  const verts: Vertex[] = [],
    links: Link[] = [];
  const add = (px: number, py: number, pin: boolean) =>
    verts.push({ x: px, y: py, vx: 0, vy: 0, pin, ox: px, oy: py });
  function join(i: number, j: number, k = 1, rest?: number) {
    const a = verts[i],
      b = verts[j];
    links.push({ a, b, k, length: rest ?? Math.hypot(a.x - b.x, a.y - b.y) });
  }
  const g = clamp(x('gravity'), -8000, 8000),
    damping = clamp(x('damping'), 0, 30);
  const stiff = rope ? 1 : clamp(x('stiffness'), 0.01, 1);
  const perimeter: number[] = [];
  if (rope) {
    const length = positive(x('length')),
      a = radians(x('angle')),
      both = pins === 'Both ends';
    for (let i = 0; i < cols; i++) {
      const u = i / (cols - 1);
      const point = source && samplePath(source, u);
      const pin = i === 0 || (both && i === cols - 1);
      if (point) add(point.x, point.y, pin);
      else
        add(
          both ? (u - 0.5) * length * 0.75 : Math.sin(a) * length * u,
          both ? length * 0.23 * Math.sin(u * Math.PI) : Math.cos(a) * length * u,
          pin
        );
      if (i) join(i - 1, i, 1, point ? undefined : length / (cols - 1));
      perimeter.push(i);
    }
  } else if (fabric) {
    for (const [i, [px, py]] of fabric.rest.entries()) add(px, py, fabric.fixed.has(i));
    for (const [a, b, k] of fabric.links) join(a, b, k);
  } else {
    if (source && !source.paths[0]?.closed) return warn('Use a closed contour for Soft Body');
    const r = positive(x('radius'));
    for (let i = 0; i < cols; i++) {
      const point = source && samplePath(source, i / cols);
      if (point) add(point.x, point.y, false);
      else
        add(
          (pv ? pv.x : x('x')) + Math.cos((i * TAU) / cols) * r,
          (pv ? pv.y : x('y')) + Math.sin((i * TAU) / cols) * r,
          false
        );
      perimeter.push(i);
    }
    for (let i = 0; i < cols; i++) {
      join(i, (i + 1) % cols);
      join(i, (i + 3) % cols, 0.7);
      join(i, (i + 8) % cols, 0.35);
      if (i < cols / 2) join(i, i + cols / 2, 0.3);
    }
  }
  const t = clamp(time, 0, 20),
    step = 1 / 48,
    colliders = fields.filter((e): e is Collider => e.kind === 'collider');
  const a = { x: 0, y: 0 };
  const steps = Math.ceil(t / step - 1e-7);
  const history =
    fabric && steps > 2
      ? replay(
          JSON.stringify([
            original!.rest,
            original!.links,
            limit,
            [...fabric.fixed],
            g,
            damping,
            stiff,
            iterations,
            fields.map(fieldKey),
          ]),
          steps - 1,
          verts,
          seams?.broken
        )
      : undefined;
  seams?.weld();
  for (let k = history?.start ?? 0; k < steps; k++) {
    const dt = Math.min(step, t - k * step),
      decay = Math.exp(-damping * dt);
    for (const p of verts) {
      if (p.pin) continue;
      forces(fields, p.x, p.y, p.vx, p.vy, k * step, a);
      p.ox = p.x;
      p.oy = p.y;
      p.x += clamp((p.vx * decay + a.x * dt) * dt, -80, 80);
      p.y += clamp((p.vy * decay + (a.y + g) * dt) * dt, -80, 80);
    }
    for (let iter = 0; iter < iterations; iter++) {
      for (const { a, b, k, length } of links) {
        const dx = b.x - a.x,
          dy = b.y - a.y,
          d = Math.sqrt(dx * dx + dy * dy) || 0.001;
        const bias = ((stiff * k * (d - length)) / d) * (a.pin || b.pin ? 1 : 0.5);
        if (!a.pin) {
          a.x += bias * dx;
          a.y += bias * dy;
        }
        if (!b.pin) {
          b.x -= bias * dx;
          b.y -= bias * dy;
        }
      }
      if (seams) {
        if (iter === 0) seams.stress(verts);
        seams.stitch(verts);
      }
    }
    for (const p of verts) {
      if (p.pin) continue;
      p.vx = (p.x - p.ox) / dt;
      p.vy = (p.y - p.oy) / dt;
      for (const c of colliders) collide(p, c, 1, p.ox, p.oy);
    }
    history?.after(k + 1);
  }
  const at = (i: number): Point => [verts[i].x, verts[i].y];
  if (fabric) {
    const { rest, faces, contour, box, fixed, ignored } = fabric;
    const { outlines, lines, tears } = seams?.edges() ?? {
      outlines: fabric.outlines,
      lines: fabric.lines,
      tears: 0,
    };
    const surface: ClothSurface = {
      rest,
      vertices: verts.map((_, i) => at(i)),
      tears,
      contour,
      box,
      faces,
      fixed: [...fixed],
      ignored,
    };
    ctx.onCloth(surface);
    if (ignored.length)
      warn(
        `${ignored.length} pin${ignored.length === 1 ? ' is' : 's are'} outside the current contour and inactive`
      );
    // Surface UV by rest vertex: simulated points move (stretch/tear) but
    // keep the UV of the material point they came from, so a Texture Fill
    // downstream conforms to the deformed cloth instead of its bounds.
    const [bx, by, bw, bh] = box;
    const uvOf = (i: number): Point => {
      const r = rest[i] ?? [bx, by];
      return [bw > 0 ? (r[0] - bx) / bw : 0.5, bh > 0 ? (r[1] - by) / bh : 0.5];
    };
    const outline = geometry(
      outlines.map((indices, i) => ({
        ...contour.paths[i],
        closed: true,
        points: indices.map(at),
        uv: indices.map(uvOf),
      }))
    );
    let image: Picture = { type: 'image', parts: [{ geometry: outline }] };
    if (artwork) {
      if (artwork.parts.some((p) => (p.warps?.length ?? 0) >= 4))
        return warn('Use up to four displacements per image');
      const [l, t, w, h] = box;
      const uv =
        n.values.mapping === 'In place' ||
        !artBox ||
        !artBox[2] ||
        !artBox[3] ||
        artBox.every((value, i) => value === box[i])
          ? rest
          : rest.map(([x, y]) => atPin(artBox, [(x - l) / w, (y - t) / h]));
      const warp = { cloth: surface, uv };
      image = {
        type: 'image',
        parts: artwork.parts.map((p) => ({ ...p, warps: [...(p.warps ?? []), warp] })),
      };
    }
    // Preserve the old bottom-right probe, including for non-rectangular cuts.
    const [u, v] = atPin(box, [1, 1]);
    let best = Infinity,
      probe = 0;
    for (const loop of outlines)
      for (const i of loop) {
        const d = (rest[i][0] - u) ** 2 + (rest[i][1] - v) ** 2;
        if (d < best) {
          best = d;
          probe = i;
        }
      }
    return {
      tears,
      geometry: geometry(
        lines.map((indices) => ({ closed: false, points: indices.map(at), uv: indices.map(uvOf) }))
      ),
      outline,
      image,
      x: verts[probe].x,
      y: verts[probe].y,
      position: { type: 'vec2' as const, x: verts[probe].x, y: verts[probe].y },
    };
  }
  const contour = line(perimeter.map(at), !rope),
    last = verts[verts.length - 1];
  if (rope)
    return {
      geometry: contour,
      x: last.x,
      y: last.y,
      position: { type: 'vec2' as const, x: last.x, y: last.y },
    };
  const cx = verts.reduce((v, p) => v + p.x, 0) / cols,
    cy = verts.reduce((v, p) => v + p.y, 0) / cols;
  return {
    geometry: contour,
    x: cx,
    y: cy,
    position: { type: 'vec2' as const, x: cx, y: cy },
  };
}

/** Follow samples the member's original animation, never its own output. A
 * backward-Euler spring remains stable even at very low project frame rates. */
function tracked({ n, read, x, frame, fps }: DynamicsContext) {
  if (n.kind === 'velocity') {
    const h = clamp(Math.abs(x('window')), 0.1, 90),
      dt = h / fps;
    function axis(k: string) {
      const a = read(k, frame - h),
        b = read(k, frame),
        c = read(k, frame + h);
      return [(c - a) / (2 * dt), (c - 2 * b + a) / (dt * dt)];
    }
    const [vx, ax] = axis('x'),
      [vy, ay] = axis('y');
    return {
      vx,
      vy,
      speed: Math.hypot(vx, vy),
      angle: (Math.atan2(vy, vx) * 360) / TAU,
      ax,
      ay,
      velocity: { type: 'vec2' as const, x: vx, y: vy },
      acceleration: { type: 'vec2' as const, x: ax, y: ay },
    };
  }
  const w = clamp(x('frequency'), 0.05, 24) * TAU,
    limit = frame - clamp(x('delay'), 0, 3600);
  const dt = 1 / (fps * 3),
    d = 2 * clamp(x('damping'), 0, 10) * w,
    span = Math.min(240, Math.ceil(4 * fps));
  function follow(k: string) {
    let a = read(k, limit - span),
      p = a,
      v = 0;
    for (let i = 1; i <= span; i++) {
      const b = read(k, limit - span + i);
      for (let j = 1; j <= 3; j++) {
        const target = mix(a, b, j / 3);
        v = (v + dt * w * w * (target - p)) / (1 + dt * d + dt * dt * w * w);
        p += v * dt;
      }
      a = b;
    }
    return p;
  }
  const px = follow('x'),
    py = follow('y');
  const ox = px - read('x', frame),
    oy = py - read('y', frame);
  return {
    x: px,
    y: py,
    dx: ox,
    dy: oy,
    position: { type: 'vec2' as const, x: px, y: py },
    offset: { type: 'vec2' as const, x: ox, y: oy },
  };
}
export function physicsNode(ctx: DynamicsContext): Signals {
  const { n, x, input, time, warn } = ctx;
  const chain = objectSignal(input.force, 'force')?.fields ?? [];
  const fields = ctx.colliders.length ? [...chain, ...ctx.colliders] : chain;
  if (fields.length > forceLimit) return warn(`Use at most ${forceLimit} forces per simulation`);
  function add(field: Effector): Signals {
    if (fields.length >= forceLimit) return warn(`Use at most ${forceLimit} forces per chain`);
    const force: Force = { type: 'force', fields: [...fields, field] };
    return field.kind === 'collider' ? { force, geometry: collisionShape(field) } : { force };
  }
  const pv = ctx.wired('position') ? vecPoint(input.position) : undefined;
  const px = pv ? pv.x : x('x'),
    py = pv ? pv.y : x('y'),
    strength = x('strength');
  switch (n.kind) {
    case 'wind': {
      const a = radians(x('angle'));
      return add({
        kind: 'wind',
        x: Math.cos(a) * strength,
        y: Math.sin(a) * strength,
        gust: x('gust') * 0.01,
        frequency: x('frequency'),
      });
    }
    case 'dragField':
      return add({ kind: 'drag', drag: clamp(x('drag'), 0, 40), friction: clamp(x('friction'), 0, 10000) });
    case 'attractor':
    case 'vortex':
      return add({
        kind: 'radial',
        x: px,
        y: py,
        radius: positive(x('radius')),
        pull: n.kind === 'attractor' ? strength : x('pull'),
        spin: n.kind === 'vortex' ? strength : 0,
      });
    case 'turbulence':
      return add({
        kind: 'turbulence',
        strength,
        size: positive(x('size')),
        rate: x('rate'),
        seed: x('seed'),
      });
    case 'collider':
      if (ctx.source) {
        const bounds = n.values.shape === 'Bounds';
        if (bounds && !closedContour(ctx.source)) return warn('Bounds needs a closed contour');
        return add(contourCollider(ctx.source, bounds, unit(x('bounce')), unit(x('friction'))));
      }
      return add({
        kind: 'collider',
        shape: String(n.values.shape),
        x: px,
        y: py,
        width: positive(x('width')),
        height: positive(x('height')),
        bounce: unit(x('bounce')),
        friction: unit(x('friction')),
      });
    case 'sampleForce': {
      if (!fields.length) return warn('Connect a force field');
      const a = { x: 0, y: 0 };
      forces(fields, px, py, x('vx'), x('vy'), time, a);
      return {
        ax: a.x,
        ay: a.y,
        acceleration: { type: 'vec2' as const, x: a.x, y: a.y },
        value: Math.hypot(a.x, a.y),
        angle: (Math.atan2(a.y, a.x) * 360) / TAU,
        hit: Number(fields.some((c) => c.kind === 'collider' && blocked(c, px, py))),
      };
    }
    case 'rigid': {
      const [left, top, w, h] = ctx.source ? contourBounds(ctx.source) : [px, py, 0, 0];
      const originX = left + w / 2,
        originY = top + h / 2;
      const p: Body = { x: originX, y: originY, vx: x('vx'), vy: x('vy') },
        r = positive(x('radius')),
        g = x('gravity'),
        mass = clamp(x('mass'), 0.05, 10000);
      const t = clamp(time, 0, 60);
      let hit = false;
      for (let i = 0; i < Math.ceil(t * 96 - 1e-7); i++) {
        const u = i / 96;
        if (advance(p, fields, u, Math.min(t - u, 1 / 96), g, r, mass) && t - u <= 1 / ctx.fps + 1e-8)
          hit = true;
      }
      return {
        ...p,
        position: { type: 'vec2' as const, x: p.x, y: p.y },
        velocity: { type: 'vec2' as const, x: p.vx, y: p.vy },
        geometry: ctx.source
          ? transformGeometry(ctx.source, p.x - originX, p.y - originY, 0, 1)
          : geometry([circlePath(p.x, p.y, r, 48)]),
        hit: Number(hit),
        speed: Math.hypot(p.vx, p.vy),
      };
    }
    case 'particles':
      return particles(ctx, fields);
    case 'rope':
    case 'cloth':
    case 'softBody':
      return mesh(ctx, fields);
    case 'follow':
    case 'velocity':
      return tracked(ctx);
    default:
      return {};
  }
}
