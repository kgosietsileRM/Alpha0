import type { Point } from '@/model/types';
import { clamp, mix, mod } from '@/model/math';
import { pattern, noise } from '@/surface/patterns';
import type { TextureSource } from '@/surface/model';
import type { FieldOp, Geometry, GraphNode, Polyline, Signals, Signal } from './types';
import { colorParts, noise3, objectSignal, rasterImage, smooth, unit, type Volume } from './fields';
import { geometry, TAU } from './geometry';
import { generateUVs } from './uv';
import type { TexturePaint } from './types';

/** A field is a scalar expression waiting for a domain. A single cable can be
 * evaluated on points, a UV tile, instances and mesh vertices in the same frame. */
export interface ElementSample {
  x: number;
  y: number;
  z: number;
  u: number;
  v: number;
  nx: number;
  ny: number;
  nz: number;
  index: number;
  count: number;
  part: number;
  local: number;
  attributes?: Map<string, number>;
  /** Edge samples only: the edge's length. */
  length?: number;
}
export type Reader = (p: ElementSample) => number;
export interface ElementField {
  type: 'field';
  label: string;
  read: Reader;
}
export type OffsetField = (p: ElementSample) => [number, number, number];
const limit = (a: number) => (Number.isFinite(a) ? clamp(a, -1e7, 1e7) : 0);
export const uvSample = (u: number, v: number, index = 0, count = 1): ElementSample => ({
  u,
  v,
  x: u - 0.5,
  y: v - 0.5,
  z: 0,
  nx: 0,
  ny: 0,
  nz: 1,
  index,
  part: 0,
  count,
  local: index,
});
/** Memoize only one point. Reconvergent math branches cost O(nodes), not O(paths).
 * The consumer creates a new sample object for each point. */
export function fieldOf(label: string, read: Reader): ElementField {
  let last: ElementSample | undefined,
    result = 0;
  return {
    type: 'field',
    label,
    read(p) {
      if (p !== last) {
        result = limit(read(p));
        last = p;
      }
      return result;
    },
  };
}
export function reader(v?: Signal, otherwise: Reader = () => 0): Reader {
  if (typeof v === 'object' && v.type === 'field') return v.read;
  return typeof v === 'number' ? () => v : otherwise;
}
export function pointDomain(g: Geometry) {
  const points = g.paths.flatMap((p) => p.points);
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  let index = 0;
  return g.paths.map((line, part) => {
    const ps = line.points,
      last = ps.length - 1;
    const orientation =
      line.closed &&
      ps.reduce((a, [x, y], i) => {
        const [xx, yy] = ps[i === last ? 0 : i + 1];
        return a + x * yy - y * xx;
      }, 0) < 0
        ? -1
        : 1;
    return ps.map(([x, y], local): ElementSample => {
      const a = ps[local - 1] ?? ps[line.closed ? last : 0],
        b = ps[local + 1] ?? ps[line.closed ? 0 : last];
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        d = Math.hypot(dx, dy) || 1;
      return {
        x,
        y,
        z: 0,
        nx: (orientation * dy) / d,
        ny: (-orientation * dx) / d,
        nz: 0,
        // Stored UVs (Generate UVs) stick to points; the global-bounds
        // mapping remains the fallback for geometry without them.
        u: line.uv?.[local]?.[0] ?? (x0 === x1 ? 0.5 : (x - x0) / (x1 - x0)),
        v: line.uv?.[local]?.[1] ?? (y0 === y1 ? 0.5 : (y - y0) / (y1 - y0)),
        index: index++,
        count: points.length,
        part,
        local,
        attributes: line.attributes?.[local],
      };
    });
  });
}
function random(i: number, seed: number) {
  let s = Math.imul(Math.floor(i) ^ 0x9e37, 0x5bd1e995) ^ Math.imul(seed, 0x2c1b3c6d);
  s = Math.imul(s ^ (s >>> 16), 0x7feb352d);
  s = Math.imul(s ^ (s >>> 15), 0x846ca68b);
  return ((s ^ (s >>> 16)) >>> 0) / 4294967296;
}
function calculate(op: string | number, a: number, b: number, c: number) {
  switch (op) {
    case 'Subtract':
      return a - b;
    case 'Multiply':
      return a * b;
    case 'Divide':
      return b ? a / b : 0;
    case 'Multiply add':
      return a * b + c;
    case 'Power':
      return a ** b;
    case 'Minimum':
      return Math.min(a, b);
    case 'Maximum':
      return Math.max(a, b);
    case 'Modulo':
      return b ? mod(a, Math.abs(b)) : 0;
    case 'Sine':
      return Math.sin(a);
    case 'Cosine':
      return Math.cos(a);
    case 'Tangent':
      return Math.tan(a);
    case 'Arctan2':
      return Math.atan2(a, b);
    case 'Abs':
      return Math.abs(a);
    case 'Floor':
      return Math.floor(a);
    case 'Round':
      return Math.round(a);
    case 'Fraction':
      return a - Math.floor(a);
    case 'Square root':
      return Math.sqrt(Math.max(0, a));
    case 'Sign':
      return Math.sign(a);
    case 'Ping pong':
      return b ? Math.abs(mod(a + Math.abs(b), 2 * Math.abs(b)) - Math.abs(b)) : 0;
    case 'Smooth min':
      return c > 0 ? Math.min(a, b) - Math.max(c - Math.abs(a - b), 0) ** 2 / (4 * c) : Math.min(a, b);
    case 'Wrap':
      return b === c ? b : Math.min(b, c) + mod(a - Math.min(b, c), Math.abs(c - b));
    case 'Snap':
      return b ? Math.round(a / b) * b : a;
    default:
      return a + b;
  }
}
export function fieldFlow(
  n: GraphNode,
  i: Signals,
  x: (k: string, otherwise?: number) => number,
  col: (k: string) => string,
  sc: { w: number; h: number },
  warn: (s: string) => Signals
): Signals {
  const c = n.values,
    r = (k: string, defaultValue?: Reader) => reader(i[k], defaultValue),
    fn = (read: Reader, label = 'Field') => ({ field: fieldOf(label, read) });
  const A = r('a'),
    B = r('b'),
    C = r('c'),
    F = r('field'),
    select = r('selection', () => 1);
  const X = r('x', (p) => p.x),
    Y = r('y', (p) => p.y),
    Z = r('z', (p) => p.z),
    U = r('u', (p) => p.u),
    V = r('v', (p) => p.v);
  const name = String(c.name || 'weight');
  const axes = (a: Reader, b: Reader, d: Reader) => ({
    x: fieldOf('X', a),
    y: fieldOf('Y', b),
    z: fieldOf('Z', d),
  });
  switch (n.kind) {
    case 'positionField':
      return axes(
        (p) => p.x,
        (p) => p.y,
        (p) => p.z
      );
    case 'normalField':
      return axes(
        (p) => p.nx,
        (p) => p.ny,
        (p) => p.nz
      );
    case 'indexField':
      return {
        index: fieldOf('Index', (p) => p.index),
        count: fieldOf('Count', (p) => p.count),
        factor: fieldOf('Factor', (p) => p.index / Math.max(1, p.count - 1)),
        path: fieldOf('Part', (p) => p.part),
      };
    case 'uvField':
      return {
        u: fieldOf('U', (p) => p.u),
        v: fieldOf('V', (p) => p.v),
        radius: fieldOf('Radius', (p) => Math.hypot(p.u - 0.5, p.v - 0.5)),
        angle: fieldOf('Radians', (p) => Math.atan2(p.v - 0.5, p.u - 0.5)),
      };
    case 'numberField':
      return fn(() => x('number'), 'Constant');
    case 'vectorField': {
      const H = r('bx'),
        J = r('by'),
        K = r('bz'),
        scale = r('scale');
      let prev: ElementSample | undefined;
      let result: number[];
      const vector = (p: ElementSample) => {
        if (p === prev) return result;
        prev = p;
        const a = [X(p), Y(p), Z(p)],
          b = [H(p), J(p), K(p)],
          dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
          len = Math.hypot(...a) || 1;
        const v = a.map((f, j) => {
          switch (c.op) {
            case 'Subtract':
            case 'Distance':
              return f - b[j];
            case 'Multiply':
              return f * b[j];
            case 'Scale':
              return f * scale(p);
            case 'Normalize':
              return f / len;
            case 'Cross product':
              return a[(j + 1) % 3] * b[(j + 2) % 3] - a[(j + 2) % 3] * b[(j + 1) % 3];
            case 'Reflect':
              return f - (2 * dot * b[j]) / (Math.hypot(...b) ** 2 || 1);
            case 'Dot product':
              return f;
            default:
              return f + b[j];
          }
        });
        result = [...v, c.op === 'Dot product' ? dot : Math.hypot(...v)];
        return result;
      };
      return {
        ...axes(
          (p) => vector(p)[0],
          (p) => vector(p)[1],
          (p) => vector(p)[2]
        ),
        length: fieldOf('Value', (p) => vector(p)[3]),
      };
    }
    case 'calcField':
      return fn((p) => calculate(c.op, A(p), B(p), C(p)), String(c.op));
    case 'rangeField': {
      const a = r('fromLo'),
        b = r('fromHi'),
        d = r('toLo'),
        e = r('toHi');
      return fn((p) => {
        const span = b(p) - a(p);
        const t = span ? (F(p) - a(p)) / span : 0;
        return mix(d(p), e(p), c.curve === 'Unclamped' ? t : c.curve === 'Smooth' ? smooth(t) : unit(t));
      }, 'Range');
    }
    case 'compareField': {
      const tol = Math.abs(x('tolerance'));
      return {
        selection: fieldOf('Selection', (p) => {
          const a = A(p),
            b = B(p);
          return +(c.op === 'Less than'
            ? a < b
            : c.op === 'Equal'
              ? Math.abs(a - b) <= tol
              : c.op === 'Not equal'
                ? Math.abs(a - b) > tol
                : c.op === 'At least'
                  ? a >= b
                  : c.op === 'At most'
                    ? a <= b
                    : a > b);
        }),
      };
    }
    case 'logicField':
      return {
        selection: fieldOf('Selection', (p) => {
          const a = A(p) >= 0.5,
            b = B(p) >= 0.5;
          return +(c.op === 'Or'
            ? a || b
            : c.op === 'Not'
              ? !a
              : c.op === 'Xor'
                ? a !== b
                : c.op === 'And not'
                  ? a && !b
                  : a && b);
        }),
      };
    case 'mixField': {
      const f = r('factor');
      return fn(
        (p) =>
          mix(
            A(p),
            B(p),
            c.curve === 'Switch' ? +(f(p) >= 0.5) : c.curve === 'Smooth' ? smooth(f(p)) : unit(f(p))
          ),
        'Mix'
      );
    }
    case 'randomField': {
      const id = r('index', (p) => p.index),
        seed = x('seed'),
        min = x('min'),
        max = x('max');
      return fn((p) => mix(min, max, random(id(p), seed)), 'Random');
    }
    case 'noiseField': {
      const oct = Math.round(clamp(x('detail'), 1, 7)),
        gain = unit(x('rough')),
        scale = x('scale'),
        seed = Math.round(x('seed')),
        w = x('w');
      return fn((p) => {
        let f = scale,
          g = 1,
          t = 0,
          sum = 0;
        const a = X(p),
          b = Y(p),
          d = Z(p) + w;
        for (let j = 0; j < oct; j++) {
          t += g * noise3(f * a, f * b, f * d, seed + j * 71);
          sum += g;
          g *= gain;
          f *= 2;
        }
        return unit(t / sum);
      }, 'Noise');
    }
    case 'mappingField': {
      const a = (x('angle') * TAU) / 360,
        co = Math.cos(a),
        si = Math.sin(a),
        sx = x('sx'),
        sy = x('sy'),
        tx = x('tx'),
        ty = x('ty');
      const wrap = (v: number) =>
        c.wrap === 'Mirror'
          ? 1 - Math.abs(mod(v, 2) - 1)
          : c.wrap === 'Clamp'
            ? unit(v)
            : c.wrap === 'Extend'
              ? v
              : mod(v, 1);
      return {
        u: fieldOf('U', (p) => wrap((U(p) - 0.5) * sx * co - (V(p) - 0.5) * sy * si + 0.5 + tx)),
        v: fieldOf('V', (p) => wrap((U(p) - 0.5) * sx * si + (V(p) - 0.5) * sy * co + 0.5 + ty)),
      };
    }
    case 'tileField': {
      const d = Math.round(clamp(x('density'), 1, 512)),
        seed = Math.round(x('seed'));
      return fn((p) => {
        const u = U(p),
          v = V(p),
          s = u * d,
          t = v * d,
          fx = mod(s, 1),
          fy = mod(t, 1);
        switch (c.pattern) {
          case 'Checks':
            return mod(Math.floor(s) + Math.floor(t), 2);
          case 'Dots':
            return smooth((0.38 - Math.hypot(fx - 0.5, fy - 0.5)) * 16);
          case 'Stripes':
            return +(fx > 0.5);
          case 'Gradient':
            return unit(u);
          case 'Tiles':
            return smooth(Math.min(fx, fy, 1 - fx, 1 - fy) * 15);
          case 'Grain':
            return noise(u, v, d * 12, seed);
          case 'Marble':
            return (
              0.5 + 0.5 * Math.sin(TAU * (s + 2 * noise(u, v, d, seed) + 0.32 * noise(u, v, d * 6, seed)))
            );
          case 'Weave':
            return (
              Math.sin(Math.PI * (mod(Math.floor(s) + Math.floor(t), 2) ? fx : fy)) * 0.9 +
              0.1 * noise(u, v, d * 7, seed)
            );
          default:
            return pattern(c.pattern as TextureSource['src'], u, v, d, seed);
        }
      }, String(c.pattern));
    }
    case 'sineField': {
      const freq = x('frequency'),
        a = (x('angle') * TAU) / 360,
        co = Math.cos(a),
        si = Math.sin(a),
        phase = x('phase');
      return fn((p) => 0.5 + 0.5 * Math.sin(TAU * ((co * U(p) + si * V(p)) * freq) + phase), 'Wave');
    }
    case 'falloffField': {
      const cx = x('cx'),
        cy = x('cy'),
        radius = Math.max(0.001, Math.abs(x('radius'))),
        soft = Math.max(0.001, unit(x('softness') / 100));
      return fn(
        (p) => {
          const d = Math.hypot(U(p) - cx, V(p) - cy);
          if (c.mode === 'Ring') return smooth(1 - unit(Math.abs(d - radius) / (radius * soft)));
          if (c.mode === 'Pulse')
            return unit(0.5 + 0.5 * Math.sin(TAU * (d / radius) * 3)) * smooth(unit((radius - d) / (radius * soft)));
          return smooth(unit((radius - d) / (radius * soft)));
        },
        'Falloff'
      );
    }
    case 'spiralField': {
      const arms = x('arms'),
        freq = x('freq'),
        phase = x('phase');
      return fn(
        (p) => {
          const dx = U(p) - 0.5,
            dy = V(p) - 0.5;
          return 0.5 + 0.5 * Math.sin(TAU * ((Math.atan2(dy, dx) / TAU) * arms + Math.hypot(dx, dy) * freq) + phase);
        },
        'Spiral'
      );
    }
    case 'gradientField': {
      const a = (x('angle') * TAU) / 360,
        co = Math.cos(a),
        si = Math.sin(a),
        soft = Math.max(0.05, unit(x('softness') / 100));
      return fn(
        (p) => {
          const t = unit(0.5 + (co * (U(p) - 0.5) + si * (V(p) - 0.5)) / soft);
          return c.mode === 'Smooth' ? smooth(t) : t;
        },
        'Gradient'
      );
    }
    case 'warpField': {
      const scale = Math.max(0.05, x('scale')),
        amount = x('amount'),
        seed = Math.round(x('seed'));
      return fn(
        (p) => {
          const u = U(p),
            v = V(p),
            wu = (noise(u * scale * 0.5, v * scale * 0.5, scale, seed) - 0.5) * amount,
            wv = (noise(u * scale * 0.5 + 31.7, v * scale * 0.5 + 11.3, scale, seed + 3) - 0.5) * amount;
          return unit(noise(u + wu / scale, v + wv / scale, scale, seed));
        },
        'Warped noise'
      );
    }
    case 'distanceField': {
      const size = Math.abs(x('size'));
      const field = fieldOf(
        'Distance',
        (p) =>
          (c.shape === 'Box'
            ? Math.max(Math.abs(X(p)), Math.abs(Y(p)), Math.abs(Z(p)))
            : c.shape === 'Plane'
              ? Y(p)
              : Math.hypot(X(p), Y(p), Z(p))) - size
      );
      return { field, inside: fieldOf('Inside', (p) => +(field.read(p) <= 0)) };
    }
    case 'attributeField': {
      const dom = String(c.domain ?? 'Points');
      if (dom === 'Edges' || dom === 'Shapes') {
        const geoIn = objectSignal(i.geometry, 'geometry');
        if (!geoIn)
          return { ...fn(() => x('fallback'), name), exists: fieldOf('Exists', () => 0) };
        if (dom === 'Edges') {
          const edges = geoIn.paths.map((line, j) => edgeSamples(line, j));
          return {
            ...fn((p) => edges[p.part]?.[p.local]?.attributes?.get(name) ?? x('fallback'), name),
            exists: fieldOf('Exists', (p) => +!!edges[p.part]?.[p.local]?.attributes?.has(name)),
          };
        }
        const shapes = geoIn.paths.map((line) => line.shapeAttributes);
        return {
          ...fn((p) => shapes[p.part]?.get(name) ?? x('fallback'), name),
          exists: fieldOf('Exists', (p) => +!!shapes[p.part]?.has(name)),
        };
      }
      return {
        ...fn((p) => p.attributes?.get(name) ?? x('fallback'), name),
        exists: fieldOf('Exists', (p) => +!!p.attributes?.has(name)),
      };
    }
    case 'evaluateField':
      return { value: F({ ...uvSample(x('u'), x('v'), Math.round(x('index'))), z: x('z') }) };
    case 'objectField':
    case 'vertexField': {
      const src = i.space;
      if (typeof src !== 'object' || src.type !== 'space') return warn('Connect a 3D scene or objects');
      const normal = r('normal'),
        strength = x('factor'),
        roll = r('roll'),
        size = r('size');
      const offset: OffsetField = (p) => {
        const f = unit(select(p)) * strength,
          t = normal(p);
        return [limit((X(p) + p.nx * t) * f), limit((Y(p) + p.ny * t) * f), limit((Z(p) + p.nz * t) * f)];
      };
      const items = src.items.map((e, j) => {
        if (n.kind === 'vertexField') return { ...e, offsets: [...(e.offsets ?? []), offset].slice(-12) };
        const v = { ...e.v },
          count = src.items.length;
        const p = {
          ...uvSample(j / Math.max(count - 1, 1), 0.5, j, count),
          part: j,
          x: v.x || 0,
          y: v.y || 0,
          z: v.z || 0,
        };
        const weight = unit(select(p));
        v.x = limit(p.x + weight * X(p));
        v.y = limit(p.y + weight * Y(p));
        v.z = limit(p.z + weight * Z(p));
        v.rot = (v.rot || 0) + roll(p) * weight;
        for (const k of ['sx', 'sy', 'sz']) v[k] = limit((v[k] ?? 100) * mix(1, size(p), weight));
        return { ...e, v };
      });
      return { space: { ...src, items } };
    }
    case 'rampMap':
    case 'monoMap':
    case 'packMap':
    case 'normalMap': {
      const side = Math.round(clamp(x('resolution'), 16, 1024)),
        size = side ** 2;
      const field = r('field', (p) => p.u),
        a = colorParts(col('low')),
        mid = colorParts(col('mid')),
        b = colorParts(col('high'));
      const start = x('start'),
        end = x('end'),
        stop = clamp((x('stop') - start) / (end - start || 1), 0.00001, 0.99999),
        alpha = r('alpha'),
        gain = x('gain'),
        bias = x('bias'),
        strength = x('strength');
      const pack = ['r', 'g', 'b', 'a'].map((k) => r(k));
      const pixels = () => {
        const out = new Uint8ClampedArray(size * 4);
        const height = n.kind === 'normalMap' ? new Float32Array(size) : undefined;
        for (let k = 0; k < size; k++) {
          const p = uvSample(((k % side) + 0.5) / side, (Math.floor(k / side) + 0.5) / side, k, size),
            j = k * 4;
          if (height) {
            height[k] = field(p);
            continue;
          }
          if (n.kind === 'packMap') {
            for (let m = 0; m < 4; m++) out[j + m] = 255 * pack[m](p);
            continue;
          }
          if (n.kind === 'monoMap') {
            const t = unit(field(p) * gain + bias);
            out[j] =
              out[j + 1] =
              out[j + 2] =
                c.mode === 'Alpha' ? 255 : c.mode === 'Invert' ? 255 * (1 - t) : 255 * t;
            out[j + 3] = c.mode === 'Alpha' ? 255 * t : 255;
            continue;
          }
          const t = unit((field(p) - start) / (end - start || 1)),
            two = c.curve === 'Two colors',
            lo = two || t < stop ? a : mid,
            hi = two || t >= stop ? b : mid;
          const v = two ? t : t < stop ? t / stop : (t - stop) / (1 - stop),
            q = c.curve === 'Smooth' ? smooth(v) : c.curve === 'Constant' ? +(v >= 0.5) : v;
          for (let m = 0; m < 3; m++) out[j + m] = 255 * mix(lo[m], hi[m], q);
          out[j + 3] = 255 * alpha(p);
        }
        if (height)
          for (let k = 0; k < size; k++) {
            const u = k % side,
              dx =
                strength * (height[u ? k - 1 : k + side - 1] - height[u < side - 1 ? k + 1 : k - side + 1]),
              dy =
                strength *
                (height[(k + size - side) % size] - height[(k + side) % size]) *
                (c.format === 'DirectX' ? -1 : 1),
              s = 127.5 / Math.hypot(dx, dy, 1);
            out[k * 4] = 127.5 + dx * s;
            out[k * 4 + 1] = 127.5 + dy * s;
            out[k * 4 + 2] = 127.5 + s;
            out[k * 4 + 3] = 255;
          }
        return out;
      };
      return {
        image: rasterImage({ cols: side, rows: side, width: sc.w, height: sc.h, x: 0, y: 0, pixels }),
      };
    }
  }
  const g = objectSignal(i.geometry, 'geometry');
  if (!g) return warn('Connect a geometry stream');
  const domain = pointDomain(g);
  // Smallest-unit picking shared by Point At / Edge At / Shape At: the raw
  // Index setting, clamped or looped over the unit count.
  const pickAt = (total: number) => {
    const raw = Math.round(x('index'));
    return total < 1 ? 0 : c.mode === 'Loop' ? mod(raw, total) : clamp(raw, 0, total - 1);
  };
  switch (n.kind) {
    case 'captureField': {
      const dom = String(c.domain ?? 'Points');
      if (dom === 'Edges') {
        const edges = g.paths.map((line, j) => edgeSamples(line, j));
        return {
          geometry: geometry(
            g.paths.map((line, j) => ({
              ...line,
              edgeAttributes: edges[j]!.map((e) => new Map(e.attributes).set(name, F(e))),
            }))
          ),
          field: fieldOf(name, (p) => edges[p.part]?.[p.local]?.attributes?.get(name) ?? 0),
        };
      }
      if (dom === 'Shapes') {
        const shapes = g.paths.map((line, j) => shapeSample(line, j, g.paths.length));
        return {
          geometry: geometry(
            g.paths.map((line, j) => ({
              ...line,
              shapeAttributes: new Map(line.shapeAttributes).set(name, F(shapes[j]!)),
            }))
          ),
          field: fieldOf(name, (p) => shapes[p.part]?.attributes?.get(name) ?? 0),
        };
      }
      return {
        geometry: geometry(
          g.paths.map((line, j) => ({
            ...line,
            attributes: domain[j].map((p) => new Map(p.attributes).set(name, F(p))),
          }))
        ),
        field: fieldOf(name, (p) => p.attributes?.get(name) ?? 0),
      };
    }
    case 'setPosition': {
      const D = r('normal'),
        strength = x('factor'),
        absolute = c.mode === 'Absolute';
      return {
        geometry: geometry(
          g.paths.map((line, j) => ({
            ...line,
            points: domain[j].map((p): Point => {
              const amount = unit(select(p)) * strength,
                normal = D(p);
              return [
                limit(p.x + amount * (X(p) + p.nx * normal - (absolute ? p.x : 0))),
                limit(p.y + amount * (Y(p) + p.ny * normal - (absolute ? p.y : 0))),
              ];
            }),
          }))
        ),
      };
    }
    case 'separateField': {
      const part = (keep: boolean) =>
        geometry(
          g.paths.flatMap((line, j): Polyline[] => {
            if (c.domain === 'Paths') return select(domain[j][0]) >= 0.5 === keep ? [line] : [];
            const ps = domain[j].filter((p) => select(p) >= 0.5 === keep);
            return [
              {
                ...line,
                points: ps.map((p) => line.points[p.local]),
                attributes: line.attributes && ps.map((p) => p.attributes!),
                // VectorFX-style spreads keep the full UV list; geometry()
                // would drop a misaligned list entirely, so filter here.
                ...(line.uv ? { uv: ps.map((p) => line.uv![p.local]!) } : {}),
              },
            ];
          })
        );
      return { geometry: part(true), rest: part(false) };
    }
    case 'paintField': {
      const a = colorParts(col('a')),
        b = colorParts(col('b'));
      return {
        geometry: geometry(
          g.paths.map((line, j) => {
            const ps = domain[j].filter((p) => select(p) >= 0.5);
            if (!ps.length) return line;
            const t = unit(ps.reduce((s, p) => s + F(p), 0) / ps.length),
              ink =
                '#' +
                a
                  .map((v, k) =>
                    Math.round(255 * mix(v, b[k], t))
                      .toString(16)
                      .padStart(2, '0')
                  )
                  .join('');
            return {
              ...line,
              paint: {
                ...line.paint,
                ...(c.part !== 'Stroke' ? { fill: ink, pigment: undefined } : {}),
                ...(c.part !== 'Fill' ? { stroke: ink, width: line.paint?.width ?? 2 } : {}),
              },
            };
          })
        ),
      };
    }
    case 'sampleField': {
      const ps = domain.flat(),
        k = Math.round(x('index'));
      const p = ps[c.mode === 'Loop' ? mod(k, ps.length) : clamp(k, 0, ps.length - 1)];
      return p
        ? {
            value: F(p),
            x: p.x,
            y: p.y,
            count: ps.length,
            position: { type: 'vec2' as const, x: p.x, y: p.y },
          }
        : warn('Geometry has no points');
    }
    case 'statsField': {
      const vals = domain
          .flat()
          .filter((p) => select(p) >= 0.5)
          .map(F),
        count = vals.length;
      const sum = vals.reduce((a, b) => a + b, 0),
        mean = sum / (count || 1);
      return {
        count,
        sum,
        mean,
        min: count ? Math.min(...vals) : 0,
        max: count ? Math.max(...vals) : 0,
        sd: Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (count || 1)),
      };
    }
    case 'shredGeometry': {
      // Geometry down to its smallest unit: every point, edge or shape
      // becomes its own path, stamped with a 'unit' point field.
      const mode = String(c.domain ?? 'Points');
      const paths: Polyline[] = [];
      let units = 0;
      if (mode === 'Shapes') {
        g.paths.forEach((line, j) => {
          paths.push({
            ...line,
            attributes: line.points.map((_, i) => {
              const m = new Map(line.attributes?.[i]);
              for (const [k2, v2] of line.shapeAttributes ?? []) m.set(k2, v2);
              m.set('unit', j);
              return m;
            }),
          });
          units++;
        });
      } else if (mode === 'Edges') {
        g.paths.forEach((line, j) => {
          const count = line.closed ? line.points.length : Math.max(0, line.points.length - 1);
          for (let i = 0; i < count; i++) {
            const a = line.points[i]!,
              b = line.points[(i + 1) % line.points.length]!;
            const stamp = (at: number) => {
              const m = new Map(domain[j]![at]!.attributes);
              for (const [k2, v2] of line.edgeAttributes?.[i] ?? []) m.set(k2, v2);
              m.set('unit', units);
              return m;
            };
            paths.push({
              points: [a, b],
              closed: false,
              paint: line.paint,
              ...(line.uv
                ? { uv: [line.uv[i]!, line.uv[(i + 1) % line.points.length]!] as [Point, Point] }
                : {}),
              attributes: [stamp(i), stamp((i + 1) % line.points.length)],
            });
            units++;
          }
        });
      } else {
        g.paths.forEach((line, j) => {
          line.points.forEach((pt, i) => {
            paths.push({
              points: [pt],
              closed: false,
              paint: line.paint,
              ...(line.uv ? { uv: [line.uv[i]!] } : {}),
              shapeAttributes: line.shapeAttributes,
              attributes: [new Map(domain[j]![i]!.attributes).set('unit', units)],
            });
            units++;
          });
        });
      }
      return { geometry: geometry(paths), count: units };
    }
    case 'pointAt': {
      const flat = domain.flat();
      if (!flat.length) return warn('Geometry has no points');
      const k = pickAt(flat.length),
        p = flat[k]!,
        line = g.paths[p.part]!,
        pt = line.points[p.local]!;
      return {
        geometry: geometry([
          {
            ...line,
            points: [pt],
            ...(line.uv ? { uv: [line.uv[p.local]!] } : {}),
            attributes: [new Map(p.attributes)],
          },
        ]),
        position: { type: 'vec3' as const, x: p.x, y: p.y, z: p.z },
        x: p.x,
        y: p.y,
        index: k,
        count: flat.length,
      };
    }
    case 'edgeAt': {
      const edges: { j: number; i: number }[] = [];
      g.paths.forEach((line, j) => {
        const count = line.closed ? line.points.length : Math.max(0, line.points.length - 1);
        for (let i = 0; i < count; i++) edges.push({ j, i });
      });
      if (!edges.length) return warn('Geometry has no edges');
      const k = pickAt(edges.length),
        { j, i } = edges[k]!,
        line = g.paths[j]!,
        a = line.points[i]!,
        b = line.points[(i + 1) % line.points.length]!;
      return {
        geometry: geometry([
          {
            points: [a, b],
            closed: false,
            paint: line.paint,
            ...(line.uv
              ? { uv: [line.uv[i]!, line.uv[(i + 1) % line.points.length]!] as [Point, Point] }
              : {}),
            attributes: [
              new Map(domain[j]![i]!.attributes),
              new Map(domain[j]![(i + 1) % line.points.length]!.attributes),
            ],
            edgeAttributes: [new Map(line.edgeAttributes?.[i])],
          },
        ]),
        length: Math.hypot(b[0] - a[0], b[1] - a[1]),
        x: (a[0] + b[0]) / 2,
        y: (a[1] + b[1]) / 2,
        midpoint: { type: 'vec2' as const, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 },
        index: k,
        count: edges.length,
      };
    }
    case 'shapeAt': {
      if (!g.paths.length) return warn('Geometry has no shapes');
      const k = pickAt(g.paths.length),
        line = g.paths[k]!;
      return {
        geometry: geometry([line]),
        points: line.points.length,
        index: k,
        count: g.paths.length,
      };
    }
    case 'toParticles': {
      // Each point becomes a small disc — geometry in particle form, ready
      // for viewers, colliders and the Particle Emitter's shape input.
      const radius = Math.max(0.1, x('radius', 4));
      const paths: Polyline[] = [];
      g.paths.forEach((line, j) => {
        line.points.forEach((pt, i) => {
          const disc: Point[] = [];
          for (let s = 0; s < 10; s++) {
            const a = (s / 10) * TAU;
            disc.push([pt[0] + Math.cos(a) * radius, pt[1] + Math.sin(a) * radius]);
          }
          paths.push({
            points: disc,
            closed: true,
            paint: line.paint,
            // The disc samples its centre point's UV uniformly.
            ...(line.uv ? { uv: disc.map(() => line.uv![i]!) } : {}),
            attributes: disc.map(() => new Map(domain[j]![i]!.attributes)),
          });
        });
      });
      return { geometry: geometry(paths), count: paths.length };
    }
    case 'generateUV':
      return {
        geometry: generateUVs(
          g,
          (String(c.projection ?? 'Per Shape') as 'Per Shape' | 'Whole Geometry' | 'World Planar'),
          x('scale', 1),
          c.flip === 'On'
        ),
      };
    case 'textureFill': {
      // One shared descriptor for the whole stream keeps paint runs grouped;
      // the renderer fits each path's own UV affine at draw time. An image
      // socket wins over the procedural pattern controls.
      const pic = objectSignal(i.image, 'image');
      const on = String(c.on ?? 'Fill');
      const texOnFill = on !== 'Stroke',
        texOnStroke = on !== 'Fill';
      const texture: TexturePaint = {
        source:
          pic ??
          ({
            type: String(c.pattern ?? 'Linear'),
            a: [0.5, 0.5],
            b: [1.5, 0.5],
            first: col('a'),
            last: col('b'),
          } as TexturePaint['source']),
        on: on as TexturePaint['on'],
        projection: String(c.projection ?? 'UV') === 'World' ? 'World' : 'UV',
        scale: x('scale', 1),
        rotation: x('rotation'),
        offsetU: x('offsetU'),
        offsetV: x('offsetV'),
        flipV: c.flip === 'On',
        wrap: (String(c.wrap ?? 'Repeat') as TexturePaint['wrap']),
      };
      return {
        geometry: geometry(
          g.paths.map((line) => ({
            ...line,
            paint: {
              ...line.paint,
              ...(texOnFill
                ? {
                    fill: line.paint?.fill ?? (pic ? '#ffffff' : col('a')),
                    // The texture replaces any world-space pigment on fills.
                    ...(line.paint?.pigment ? { pigment: undefined } : {}),
                  }
                : {}),
              ...(texOnStroke
                ? { stroke: line.paint?.stroke ?? col('b'), width: line.paint?.width ?? 2 }
                : {}),
              texture,
            },
          }))
        ),
      };
    }
    default:
      return warn('Choose a field node');
  }
}
const isGeometry = (v: Signal | undefined): v is Geometry =>
  typeof v === 'object' && !!v && v.type === 'geometry';
const isVolume = (v: Signal | undefined): v is Volume =>
  typeof v === 'object' && !!v && v.type === 'volume';
const directValue = (op: FieldOp, p: ElementSample) => {
  switch (op.expr) {
    case 'constant':
      return op.value ?? 0;
    case 'x':
      return p.x;
    case 'y':
      return p.y;
    case 'z':
      return p.z;
    case 'nx':
      return p.nx;
    case 'ny':
      return p.ny;
    case 'index':
      return p.index;
    case 'count':
      return p.count;
    case 'factor':
      return p.count > 1 ? p.index / (p.count - 1) : 0;
    case 'part':
      return p.part;
    case 'local':
      return p.local;
    case 'u':
      return p.u;
    case 'v':
      return p.v;
    case 'radius':
      return Math.hypot(p.u - 0.5, p.v - 0.5);
    case 'angle':
      return Math.atan2(p.v - 0.5, p.u - 0.5);
    case 'length':
      return p.length ?? 0;
    case 'noise': {
      const s = op.value ?? 0.05;
      return noise3(p.x * s, p.y * s, p.z * s, 0);
    }
    default:
      return 0;
  }
};
/** Per-edge samples for one path: midpoint, direction normal and length. */
const edgeSamples = (line: Polyline, part: number): ElementSample[] => {
  const n = line.points.length;
  const count = line.closed ? n : Math.max(0, n - 1);
  return Array.from({ length: count }, (_, i) => {
    const a = line.points[i]!,
      b = line.points[(i + 1) % n]!;
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      d = Math.hypot(dx, dy) || 1;
    return {
      x: (a[0] + b[0]) / 2,
      y: (a[1] + b[1]) / 2,
      z: 0,
      nx: dy / d,
      ny: -dx / d,
      nz: 0,
      u: line.uv?.[i] && line.uv[(i + 1) % n] ? (line.uv[i]![0] + line.uv[(i + 1) % n]![0]) / 2 : 0.5,
      v: line.uv?.[i] && line.uv[(i + 1) % n] ? (line.uv[i]![1] + line.uv[(i + 1) % n]![1]) / 2 : 0.5,
      index: 0,
      count: 0,
      part,
      local: i,
      attributes: line.edgeAttributes?.[i],
      length: Math.hypot(dx, dy),
    };
  });
};
/** Whole-shape sample (centroid) for shape-domain fields. */
const shapeSample = (line: Polyline, part: number, count: number): ElementSample => {
  const n = line.points.length;
  return {
    x: n ? line.points.reduce((s, p) => s + p[0], 0) / n : 0,
    y: n ? line.points.reduce((s, p) => s + p[1], 0) / n : 0,
    z: 0,
    nx: 0,
    ny: 0,
    nz: 0,
    u: line.uv?.length === n && n ? line.uv.reduce((s2, p) => s2 + p[0], 0) / n : 0.5,
    v: line.uv?.length === n && n ? line.uv.reduce((s2, p) => s2 + p[1], 0) / n : 0.5,
    index: part,
    count,
    part,
    local: 0,
    attributes: line.shapeAttributes,
  };
};
/** Apply a node's field operations to its geometry output (per point, edge
 * or shape) or, failing that, its volume output (per voxel). Direct ops
 * compute a value from the unit sample; indirect ops copy a field already
 * on the data (the output's own fields first, then the matching input
 * unit's); delete removes the field. Runs after every node computes, so it
 * works on any main-data kind. */
export function applyFieldOps(n: GraphNode, values: Signals, inputs?: Signals): Signals {
  const ops = n.fieldOps;
  if (!ops?.length) return values;
  const geoKey = Object.keys(values).find((k) => isGeometry(values[k]));
  if (!geoKey) {
    const vKey = Object.keys(values).find((k) => isVolume(values[k]));
    if (!vKey) return values;
    const vol = values[vKey] as Volume;
    const grid = vol.grid();
    const side = Math.max(1, Math.round(Math.cbrt(grid.length)));
    const total = side * side * side;
    const inVol = inputs ? Object.values(inputs).find(isVolume) : undefined;
    const inGrid = inVol && inVol !== vol ? inVol.grid() : undefined;
    const out = new Float32Array(grid);
    for (const op of ops) {
      if (!op.name?.trim()) continue;
      for (let idx = 0; idx < Math.min(total, out.length); idx++) {
        const i = idx % side,
          jj = Math.floor(idx / side) % side,
          kk = Math.floor(idx / (side * side));
        const frac = (c: number) => (side > 1 ? c / (side - 1) : 0.5);
        const sample: ElementSample = {
          x: vol.x + frac(i) * vol.width,
          y: vol.y + frac(jj) * vol.height,
          z: vol.z + frac(kk) * vol.depth,
          nx: 0,
          ny: 0,
          nz: 0,
          u: frac(i),
          v: frac(jj),
          index: idx,
          count: total,
          part: 0,
          local: idx,
        };
        let v: number | undefined;
        if (op.mode === 'direct') v = directValue(op, sample);
        else if (op.mode === 'indirect') v = inGrid?.[idx];
        else v = 0;
        out[idx] = v === undefined ? 0 : limit(v);
      }
    }
    return { ...values, [vKey]: { ...vol, grid: () => out } };
  }
  const src = values[geoKey] as Geometry;
  const inGeo = inputs ? (Object.values(inputs).find(isGeometry) as Geometry | undefined) : undefined;
  const domain = pointDomain(src);
  const totalEdges = src.paths.reduce(
    (s, line) => s + (line.closed ? line.points.length : Math.max(0, line.points.length - 1)),
    0
  );
  let edgeBase = 0;
  const paths = src.paths.map((line, j) => {
    let attributes = line.attributes?.map((a) => new Map(a));
    let edgeAttributes = line.edgeAttributes?.map((a) => new Map(a));
    let shapeAttributes = line.shapeAttributes ? new Map(line.shapeAttributes) : undefined;
    const edges = edgeSamples(line, j);
    edges.forEach((e) => {
      e.index = edgeBase + e.local;
      e.count = totalEdges;
    });
    edgeBase += edges.length;
    const shape = shapeSample(line, j, src.paths.length);
    const inLine = inGeo?.paths[j];
    const sameTopology = !!inLine && inLine.points.length === line.points.length;
    for (const op of ops) {
      const name = op.name?.trim();
      if (!name) continue;
      const dom = op.domain ?? 'points';
      const from = op.mode === 'indirect' ? op.source?.trim() || name : name;
      if (dom === 'shapes') {
        if (op.mode === 'delete') {
          shapeAttributes?.delete(name);
          continue;
        }
        shapeAttributes ??= new Map();
        let v: number | undefined;
        if (op.mode === 'direct') v = directValue(op, shape);
        else v = shapeAttributes.get(from) ?? inLine?.shapeAttributes?.get(from);
        if (v === undefined) shapeAttributes.delete(name);
        else shapeAttributes.set(name, limit(v));
        continue;
      }
      if (dom === 'edges') {
        if (op.mode === 'delete') {
          edgeAttributes?.forEach((a) => a.delete(name));
          continue;
        }
        edgeAttributes ??= edges.map(() => new Map<string, number>());
        for (let i = 0; i < edges.length; i++) {
          let v: number | undefined;
          if (op.mode === 'direct') v = directValue(op, edges[i]!);
          else {
            v = edgeAttributes[i]!.get(from);
            if (v === undefined && sameTopology) v = inLine.edgeAttributes?.[i]?.get(from);
          }
          if (v === undefined) edgeAttributes[i]!.delete(name);
          else edgeAttributes[i]!.set(name, limit(v));
        }
        continue;
      }
      // Point domain.
      if (op.mode === 'delete') {
        attributes?.forEach((a) => a.delete(name));
        continue;
      }
      attributes ??= line.points.map(() => new Map<string, number>());
      for (let i = 0; i < line.points.length; i++) {
        let v: number | undefined;
        if (op.mode === 'direct') v = directValue(op, domain[j]![i]!);
        else {
          v = attributes[i]!.get(from);
          if (v === undefined && sameTopology) v = inLine.attributes?.[i]?.get(from);
        }
        if (v === undefined) attributes[i]!.delete(name);
        else attributes[i]!.set(name, limit(v));
      }
    }
    const out: Polyline = { ...line };
    if (attributes) out.attributes = attributes;
    if (edgeAttributes) out.edgeAttributes = edgeAttributes;
    if (shapeAttributes) out.shapeAttributes = shapeAttributes;
    return out;
  });
  return { ...values, [geoKey]: geometry(paths) };
}
