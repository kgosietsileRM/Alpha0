import { clamp, mix, seedRand } from '@/model/math';
import {
  circlePath,
  colorParts,
  fractal,
  gridSide,
  lazy,
  noise3,
  objectSignal,
  positive,
  smooth,
  vecPoint,
  unit,
  type Bounds3,
  type DynamicsContext,
  type Fluid,
  type Material,
  type RGB,
  type Volume,
} from './fields';
import { blocked } from './physics';
import { bilinear, domain, flowGrid, flowTime } from './flowSolver';
import { geometry, radians } from './geometry';
import type { Geometry, Polyline, Signals } from './types';
import { renderVolume, sliceVolume } from './volumeRender';

const material: Material = {
  light: [1, 0.96, 0.88],
  shadow: [0.28, 0.32, 0.5],
  angle: -130,
  power: 1.15,
  absorption: [0, 0, 0],
  emission: [0, 0, 0],
  threshold: 0,
};
const bounds = (w: number, h: number, d: number, x = 0, y = 0, z = 0): Bounds3 => ({
  width: positive(w),
  height: positive(h),
  depth: positive(d),
  x,
  y,
  z,
});
function field(b: Bounds3, size: number, create: () => Float32Array, m = material): Volume {
  return {
    type: 'volume',
    x: b.x,
    y: b.y,
    z: b.z,
    width: b.width,
    height: b.height,
    depth: b.depth,
    size,
    grid: lazy(create),
    material: m,
  };
}
/** Coordinates of the first and last voxels lie on the volume's local bounds.
 * Uniform voxel counts do not require the three physical extents to match. */
function fill(size: number, density: (u: number, v: number, w: number, index: number) => number) {
  const grid = new Float32Array(size ** 3),
    step = 2 / (size - 1);
  let index = 0;
  for (let k = 0; k < size; k++)
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        grid[index] = clamp(density(i * step - 1, j * step - 1, k * step - 1, index), 0, 16);
        index++;
      }
  return grid;
}
export function densityAt(v: Volume, x: number, y: number, z: number) {
  const n = v.size,
    s = n - 1;
  const u = (0.5 + (x - v.x) / v.width) * s,
    b = (0.5 + (y - v.y) / v.height) * s,
    c = (0.5 + (z - v.z) / v.depth) * s;
  if (u < 0 || u > s || b < 0 || b > s || c < 0 || c > s) return 0;
  const i = Math.min(s - 1, u | 0),
    j = Math.min(s - 1, b | 0),
    k = Math.min(s - 1, c | 0);
  const f = u - i,
    g = b - j,
    h = c - k,
    q = n * n,
    a = i + j * n + k * q,
    t = v.grid();
  return mix(
    mix(mix(t[a], t[a + 1], f), mix(t[a + n], t[a + n + 1], f), g),
    mix(mix(t[a + q], t[a + q + 1], f), mix(t[a + q + n], t[a + q + n + 1], f), g),
    h
  );
}

function source(ctx: DynamicsContext) {
  const { x, n, time, colliders } = ctx;
  const kind = n.kind,
    size = gridSide(x('detail')),
    density = clamp(x('density'), 0, 12),
    soft = clamp(x('soft'), 0.001, 1);
  const diameter = 2 * positive(x('radius'));
  const b =
    kind === 'volumeSphere'
      ? bounds(diameter, diameter, diameter)
      : bounds(x('width'), x('height'), x('depth'));
  const t = time * x('rate'),
    seed = x('seed'),
    cover = unit(x('cover')),
    mode = n.values.mode;
  // Shape-fed profiles use real dye advection, including obstacle pressure,
  // rather than merely cutting a moving noise texture to the source bounds.
  if (kind === 'cloud' && (ctx.source || (colliders.length && mode === 'Smoke plume'))) {
    const smoke = mode === 'Smoke plume',
      fog = mode === 'Fog bank';
    const recipe = domain(b.width, b.height, size * 2, true);
    recipe.fields = [
      ...colliders,
      {
        kind: 'turbulence',
        size: Math.max(12, b.height * 0.21),
        strength: smoke ? 105 : 58,
        rate: 0.7,
        seed,
      },
    ];
    recipe.sources = [
      {
        contour: ctx.source,
        outline: n.values.emitFrom === 'Outline',
        x: 0,
        y: b.height * 0.39,
        vx: fog ? 64 : 0,
        vy: smoke ? -92 : fog ? 0 : -30,
        radius: Math.max(12, b.width * 0.075),
        mode: 'Continuous',
        rate: 6,
      },
    ];
    recipe.lift = smoke ? 180 : fog ? 0 : 22;
    recipe.drift = fog ? 40 : 9;
    recipe.swirl = 16;
    recipe.decay = smoke ? 0.78 : 0.55;
    recipe.speed = clamp(Math.abs(x('rate')) / 0.3, 0, 5);
    if (x('rate') < 0) {
      recipe.drift *= -1;
      recipe.sources[0].vx *= -1;
    }
    const plume = liftFluid({ type: 'fluid', time, recipe }, ctx, smoke ? 0.82 : 0.5);
    return field(plume, size, () => plume.grid().map((value) => clamp(value * density * cover * 1.7, 0, 16)));
  }
  return field(b, size, () => {
    const solid = colliders.length ? new Uint8Array(size * size) : undefined;
    if (solid)
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const px = (x / (size - 1) - 0.5) * b.width,
            py = (y / (size - 1) - 0.5) * b.height;
          if (colliders.some((c) => blocked(c, px, py))) solid[y * size + x] = 1;
        }
    return fill(size, (u, v, w, i) => {
      if (solid?.[i % (size * size)]) return 0;
      if (kind === 'volumeSphere') return smooth((1 - Math.sqrt(u * u + v * v + w * w)) / soft) * density;
      if (kind === 'volumeBox')
        return smooth((1 - Math.max(Math.abs(u), Math.abs(v), Math.abs(w))) / soft) * density;
      // A drifting noise domain and a separately moving envelope keep the fog
      // inside the box while the internal structures travel across the frame.
      let a = u * 2.4 - t,
        b = v * 1.8 + 3,
        c = w * 1.7 + 0.22 * t;
      let r = u * u + v * v + w * w;
      if (mode === 'Smoke plume') {
        a = u * 2.8 + 2;
        b = v * 2 + 2 * t;
        c = w * 2.15;
        const radius = 0.22 + 0.39 * (1 - v);
        const center = (noise3(b, 0.3, t, seed) - 0.5) * 0.47;
        r = ((u - center) ** 2 + w * w) / radius ** 2 + Math.abs(v) ** 7;
      } else if (mode === 'Fog bank') {
        a = u * 1.7 - t;
        b = v * 3.1 + 3;
        const height = v - 0.36 + 0.09 * Math.sin(a * 1.4);
        r = u ** 6 + height ** 2 * 4 + w * w;
      } else {
        const ground = v + 0.08 < 0 ? (v + 0.08) / 0.92 : (v + 0.08) * 1.44;
        r = u * u + ground * ground + w * w;
      }
      if (r >= 1 || cover === 0) return 0;
      const s = fractal(a, b, c, seed);
      const mask = smooth((1 - r) * 6);
      return density * mask * unit((s + cover - 0.83 - 0.4 * r) * 5.2);
    });
  });
}

export function liftFluid(fluid: Fluid, { x }: DynamicsContext, roughness?: number) {
  const { width, height, cols, rows } = fluid.recipe;
  const size = gridSide(x('detail')),
    rough = roughness ?? unit(x('rough')),
    seed = x('seed');
  return field(bounds(width, height, x('depth')), size, () => {
    const { dye } = flowGrid(fluid),
      time = flowTime(fluid);
    const plane = new Float32Array(size * size);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        plane[x + size * y] = bilinear(
          dye,
          cols,
          rows,
          (x / (size - 1)) * (cols - 1),
          (y / (size - 1)) * (rows - 1)
        );
    return fill(size, (u, v, w, i) => {
      const d = plane[i % (size * size)];
      if (d < 0.002) return 0;
      const core = smooth((0.94 - w * w - 0.29 / (d + 1)) * 2);
      if (!core) return 0;
      const texture = rough ? (fractal(u * 3, v * 3 + time * 0.33, w * 2, seed) - 0.5) * 3 : 0;
      const fade = smooth((1 - Math.max(Math.abs(u), Math.abs(v))) * 6.5);
      return d * core * fade * (1 + texture * rough);
    });
  });
}

/** Scan convert each closed polygon once in XY; Z falloff then costs one
 * multiplication per occupied voxel. Open paths are handled by the point mode. */
function fromGeometry(g: Geometry, { x, n }: DynamicsContext) {
  const isPoints = n.kind === 'pointsVolume',
    radius = positive(x('radius')),
    size = gridSide(x('detail')),
    amount = clamp(x('density'), 0, 15),
    soft = clamp(x('soft'), 0.001, 1);
  const paths = g.paths.filter((p) => isPoints || p.closed);
  const points = paths.flatMap((p) => p.points);
  if (points.length < 2) return;
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const [u, v] of points) {
    x0 = Math.min(x0, u);
    x1 = Math.max(x1, u);
    y0 = Math.min(y0, v);
    y1 = Math.max(y1, v);
  }
  const pad = isPoints ? radius : Math.max(2, Math.max(x1 - x0, y1 - y0) * 0.06);
  const b = bounds(
    x1 - x0 + 2 * pad,
    y1 - y0 + 2 * pad,
    isPoints ? 2 * radius : x('depth'),
    (x1 + x0) / 2,
    (y1 + y0) / 2
  );
  return field(b, size, () => {
    const plane = new Float32Array(size ** 2);
    const step = Math.max(1, Math.ceil(points.length / 1024));
    for (let j = 0; j < size; j++) {
      const y = b.y + (j / (size - 1) - 0.5) * b.height;
      if (isPoints) {
        for (let k = 0; k < points.length; k += step) {
          const [u, v] = points[k],
            dy = (y - v) / radius;
          if (Math.abs(dy) >= 1) continue;
          for (let i = 0; i < size; i++) {
            const dx = (b.x + (i / (size - 1) - 0.5) * b.width - u) / radius;
            plane[j * size + i] = Math.max(plane[j * size + i], 1 - dy * dy - dx * dx);
          }
        }
      } else
        for (const { points: p } of paths) {
          const crossings: number[] = [];
          for (let a = 0; a < p.length; a++) {
            const [ax, ay] = p[a],
              [bx, by] = p[(a + 1) % p.length];
            if (ay > y !== by > y)
              crossings.push((0.5 + (ax + ((bx - ax) * (y - ay)) / (by - ay) - b.x) / b.width) * (size - 1));
          }
          crossings.sort((a, b) => a - b);
          for (let k = 0; k < crossings.length - 1; k += 2) {
            const begin = clamp(Math.ceil(crossings[k]), 0, size),
              end = clamp(Math.floor(crossings[k + 1]) + 1, 0, size);
            plane.fill(1, j * size + begin, j * size + end);
          }
        }
    }
    return fill(size, (_u, _v, w, i) => {
      const v = plane[i % (size * size)];
      return amount * (isPoints ? smooth(v - w * w) : v * smooth((1 - Math.abs(w)) / soft));
    });
  });
}

function transform(v: Volume, ctx: DynamicsContext) {
  const { x } = ctx;
  const pv = ctx.wired('position') ? vecPoint(ctx.input.position) : undefined,
    rawPos = ctx.input.position as { type?: string; z?: number } | undefined,
    ox = pv ? pv.x : x('x'),
    oy = pv ? pv.y : x('y'),
    oz = pv && rawPos?.type === 'vec3' ? (rawPos.z ?? 0) : x('z');
  const a = radians(x('rx')),
    b = radians(x('ry')),
    c = radians(x('rz')),
    scale = clamp(x('scale'), -50, 50);
  const ca = Math.cos(a),
    sa = Math.sin(a),
    cb = Math.cos(b),
    sb = Math.sin(b),
    cc = Math.cos(c),
    sc = Math.sin(c);
  const matrix = [
    cc * cb,
    cc * sb * sa - sc * ca,
    cc * sb * ca + sc * sa,
    sc * cb,
    sc * sb * sa + cc * ca,
    sc * sb * ca - cc * sa,
    -sb,
    cb * sa,
    cb * ca,
  ];
  const dim = (i: number) =>
    (v.width * Math.abs(matrix[i]) + v.height * Math.abs(matrix[i + 1]) + v.depth * Math.abs(matrix[i + 2])) *
    Math.abs(scale);
  const box = bounds(dim(0), dim(3), dim(6), v.x + ox, v.y + oy, v.z + oz);
  return field(
    box,
    v.size,
    () =>
      fill(v.size, (u, w, h) => {
        if (Math.abs(scale) < 1e-6) return 0;
        const px = (u * box.width) / (2 * scale),
          py = (w * box.height) / (2 * scale),
          pz = (h * box.depth) / (2 * scale);
        return densityAt(
          v,
          v.x + px * matrix[0] + py * matrix[3] + pz * matrix[6],
          v.y + px * matrix[1] + py * matrix[4] + pz * matrix[7],
          v.z + px * matrix[2] + py * matrix[5] + pz * matrix[8]
        );
      }),
    v.material
  );
}
function combine(a: Volume, b: Volume, f: number, op: string) {
  const span = (x: number, w: number, y: number, h: number) => {
    const l = Math.min(x - w / 2, y - h / 2),
      r = Math.max(x + w / 2, y + h / 2);
    return [(l + r) / 2, r - l];
  };
  const [x, width] = span(a.x, a.width, b.x, b.width),
    [y, height] = span(a.y, a.height, b.y, b.height),
    [z, depth] = span(a.z, a.depth, b.z, b.depth);
  const box = { x, y, z, width, height, depth },
    size = Math.max(a.size, b.size);
  return field(
    box,
    size,
    () =>
      fill(size, (u, v, w) => {
        const px = x + (u * width) / 2,
          py = y + (v * height) / 2,
          pz = z + (w * depth) / 2;
        const A = densityAt(a, px, py, pz),
          B = densityAt(b, px, py, pz);
        const value =
          op === 'Mix'
            ? B
            : op === 'Subtract'
              ? A - B
              : op === 'Maximum'
                ? Math.max(A, B)
                : op === 'Minimum'
                  ? Math.min(A, B)
                  : op === 'Multiply'
                    ? A * B
                    : A + B;
        return mix(A, value, f);
      }),
    a.material
  );
}
function blur(v: Volume, r: number) {
  const n = v.size;
  return field(
    v,
    n,
    () => {
      let src = v.grid();
      for (const stride of [1, n, n * n]) {
        const out = new Float32Array(src.length);
        for (let k = 0; k < src.length; k++) {
          const at = Math.floor(k / stride) % n;
          let sum = 0;
          for (let i = Math.max(-r, -at); i <= Math.min(r, n - at - 1); i++) sum += src[k + i * stride];
          out[k] = sum / (2 * r + 1);
        }
        src = out;
      }
      return src;
    },
    v.material
  );
}
function distort(v: Volume, { x, n, time }: DynamicsContext) {
  const t = time * x('rate'),
    size = positive(x('size')),
    amount = clamp(x('strength'), 0, 3),
    seed = x('seed');
  return field(
    v,
    v.size,
    () => {
      const data = v.grid();
      return fill(v.size, (a, b, c, i) => {
        const px = (a * v.width) / 2,
          py = (b * v.height) / 2,
          pz = (c * v.depth) / 2;
        const u = px / size,
          vv = py / size + t,
          w = pz / size;
        if (n.values.mode === 'Displace') {
          const s = size * amount;
          return densityAt(
            v,
            v.x + px + (noise3(u, vv, w, seed) - 0.5) * s,
            v.y + py + (noise3(vv, w, u, seed + 4) - 0.5) * s,
            v.z + pz + (noise3(w, u, vv, seed + 7) - 0.5) * s
          );
        }
        return data[i] ? data[i] * unit(1 - amount * (1 - fractal(u, vv, w, seed)) * 1.8) : 0;
      });
    },
    v.material
  );
}
function points(v: Volume, { x }: DynamicsContext) {
  const rand = seedRand(x('seed')),
    count = Math.round(clamp(x('count'), 0, 128)),
    r = positive(x('radius')),
    threshold = x('threshold');
  const paths: Polyline[] = [];
  for (let i = 0; i < count * 60 && paths.length < count; i++) {
    const x = v.x + (rand() - 0.5) * v.width,
      y = v.y + (rand() - 0.5) * v.height,
      z = v.z + (rand() - 0.5) * v.depth;
    if (densityAt(v, x, y, z) > threshold) paths.push(circlePath(x, y, r));
  }
  return geometry(paths);
}
export function volumeNode(ctx: DynamicsContext): Signals {
  const { n, x, input, color, warn, wired } = ctx;
  switch (n.kind) {
    case 'volumeSphere':
    case 'volumeBox':
    case 'cloud':
      return { volume: source(ctx) };
    case 'pointsVolume':
    case 'extrudeVolume': {
      const g = ctx.source;
      const v = g && fromGeometry(g, ctx);
      return v
        ? { volume: v }
        : warn(n.kind === 'extrudeVolume' ? 'Connect a closed shape or mask' : 'Connect geometry vertices');
    }
    case 'volumeMix': {
      const a = objectSignal(input.a, 'volume'),
        b = objectSignal(input.b, 'volume');
      return a && b
        ? { volume: combine(a, b, unit(x('factor')), String(n.values.op)) }
        : warn('Connect both volumes to mix');
    }
  }
  const v = objectSignal(input.volume, 'volume');
  if (!v) return warn('Connect a volume or convert geometry or fluid to volume');
  const shade = (change: Partial<Material>): Signals => ({
    volume: { ...v, material: { ...v.material, ...change } },
  });
  switch (n.kind) {
    case 'volumeTransform':
      return { volume: transform(v, ctx) };
    case 'volumeBlur':
      return { volume: blur(v, Math.round(clamp(x('radius'), 0, 8))) };
    case 'volumeNoise':
      return { volume: distort(v, ctx) };
    case 'volumeDensity': {
      const gain = clamp(x('gain'), 0, 24),
        power = clamp(x('power'), 0.05, 10),
        cutoff = clamp(x('cutoff'), 0, 16);
      return {
        volume: field(
          v,
          v.size,
          () => v.grid().map((q) => Math.min(16, Math.max(q - cutoff, 0) ** power * gain)),
          v.material
        ),
      };
    }
    case 'sampleVolume': {
      const pv = wired('position') ? vecPoint(input.position) : undefined,
        raw = input.position as { type?: string; z?: number } | undefined,
        u = pv ? pv.x : x('x'),
        b = pv ? pv.y : x('y'),
        c = pv && raw?.type === 'vec3' ? raw.z ?? 0 : x('z'),
        dx = v.width / (v.size - 1),
        dy = v.height / (v.size - 1),
        dz = v.depth / (v.size - 1);
      const gx = (densityAt(v, u + dx, b, c) - densityAt(v, u - dx, b, c)) / (dx * 2),
        gy = (densityAt(v, u, b + dy, c) - densityAt(v, u, b - dy, c)) / (dy * 2),
        gz = (densityAt(v, u, b, c + dz) - densityAt(v, u, b, c - dz)) / (dz * 2);
      return {
        density: densityAt(v, u, b, c),
        dx: gx,
        dy: gy,
        dz: gz,
        gradient: { type: 'vec3' as const, x: gx, y: gy, z: gz },
      };
    }
    case 'volumePoints':
      return { geometry: points(v, ctx) };
    case 'volumeSlice':
      return sliceVolume(v, ctx);
    case 'scatter':
      return shade({
        light: colorParts(color('light')),
        shadow: colorParts(color('shadow')),
        angle: x('angle'),
        power: clamp(x('strength'), 0, 8),
      });
    case 'emission':
      return shade({
        emission: colorParts(color('color')).map((c) => c * clamp(x('strength'), 0, 16)) as RGB,
        threshold: clamp(x('threshold'), 0, 12),
      });
    case 'absorption':
      return shade({
        absorption: colorParts(color('tint')).map((c) => (1 - c) * clamp(x('strength'), 0, 8)) as RGB,
      });
    case 'volumeOut':
      return { image: renderVolume(v, ctx) };
    default:
      return {};
  }
}
