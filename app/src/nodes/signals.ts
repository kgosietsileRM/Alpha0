import { clamp, mix, mod, seedRand } from '@/model/math';
import type { Scene } from '@/model/types';
import { TAU, radians } from './geometry';
import { convertUnit } from './units';
import type { GraphNode, Signals } from './types';

export function waveform(wave: string, cycles: number) {
  const t = mod(cycles, 1);
  switch (wave) {
    case 'Sawtooth':
      return t * 2 - 1;
    case 'Square':
      return t < 0.5 ? 1 : -1;
    case 'Cosine':
      return Math.cos(t * TAU);
    case 'Triangle':
      return 1 - 4 * Math.abs(t - 0.5);
    default:
      return Math.sin(TAU * t);
  }
}
function math(op: string, a: number, b: number) {
  switch (op) {
    case 'Subtract':
      return a - b;
    case 'Multiply':
      return a * b;
    case 'Divide':
      return b ? a / b : 0;
    case 'Power':
      return a ** b;
    case 'Modulo':
      return b ? mod(a, Math.abs(b)) : 0;
    case 'Minimum':
      return Math.min(a, b);
    case 'Maximum':
      return Math.max(a, b);
    case 'Atan2':
      return Math.atan2(a, b);
    case 'Sine':
      return Math.sin(a);
    case 'Cosine':
      return Math.cos(a);
    case 'Tangent':
      return Math.tan(a);
    case 'Absolute':
      return Math.abs(a);
    case 'Square root':
      return Math.sqrt(Math.max(0, a));
    case 'Floor':
      return Math.floor(a);
    case 'Ceil':
      return Math.ceil(a);
    case 'Round':
      return Math.round(a);
    case 'Fraction':
      return a - Math.floor(a);
    case 'Degrees':
      return (a * 180) / Math.PI;
    case 'Radians':
      return radians(a);
    case 'Sign':
      return Math.sign(a);
    case 'Logarithm':
      return a > 0 ? Math.log(a) : 0;
    case 'Exponential':
      return Math.exp(a);
    default:
      return a + b;
  }
}
export type NumericInput = (key: string, otherwise?: number) => number;
/** Time-dependent functions are analytic or seeded. There is no hidden simulation
 * step, so seeking, reverse playback and out-of-order frame renders agree. */
export function scalarNode(
  n: GraphNode,
  x: NumericInput,
  sc: Scene,
  f: number,
  wired: (key: string) => boolean = () => false,
  input: Signals = {}
): Signals {
  const a = x('a'),
    b = x('b'),
    v = x('value'),
    min = x('min'),
    max = x('max'),
    op = String(n.values.op);
  const time = x('time', f / sc.fps),
    frame = x('frame', f),
    t = Math.max(0, time),
    length = Math.max(1, x('length')),
    frequency = x('frequency'),
    base = x('base'),
    phase = x('phase');
  switch (n.kind) {
    case 'value':
      return { value: x('number') };
    case 'viewer':
      return { value: v };
    case 'scene':
      return { width: sc.w, height: sc.h, aspect: sc.w / sc.h, length: sc.n };
    case 'format':
      return { text: String(n.values.prefix || '') + v.toFixed(Math.round(clamp(x('decimals'), 0, 6))) };
    case 'text':
    case 'constString':
      return { text: String(n.values.text ?? '') };
    case 'time':
      return {
        frame: f,
        time: f / sc.fps,
        progress: clamp(f / Math.max(1, sc.n - 1), 0, 1),
        fps: sc.fps,
        delta: 1 / sc.fps,
      };
    case 'work': {
      const [start, end] = sc.work;
      return {
        start,
        end: end - 1,
        progress: clamp((f - start) / Math.max(1, end - start - 1), 0, 1),
        active: Number(f >= start && f < end),
      };
    }
    case 'wave':
      return { value: base + x('amplitude') * waveform(String(n.values.wave), time * frequency + phase) };
    case 'remap': {
      const raw = frame * x('speed') + base,
        mode = n.values.mode,
        edge = Math.max(0, length - 1);
      return {
        frame:
          mode === 'Loop'
            ? mod(raw, length)
            : mode === 'Clamp'
              ? clamp(raw, 0, edge)
              : mode === 'Ping-pong'
                ? edge
                  ? edge - Math.abs(mod(raw, 2 * edge) - edge)
                  : 0
                : raw,
      };
    }
    case 'videoTime':
      return { frame: time * sc.fps * x('speed') + base };
    case 'beat': {
      const beats = (time * x('bpm')) / 60 + phase;
      return {
        beat: Math.floor(beats),
        phase: mod(beats, 1),
        pulse: Number(mod(beats, 1) < Math.abs(x('bpm')) / (60 * sc.fps)),
      };
    }
    case 'marker': {
      const past = sc.markers.filter((m) => m.f <= frame);
      const last = past.reduce((a, m) => Math.max(a, m.f), -Infinity);
      return {
        index: past.length - 1,
        elapsed: past.length ? frame - last : 0,
        pulse: Number(frame - last < x('duration')),
      };
    }
    case 'math':
      return { value: math(op, a, b) };
    case 'clamp':
      return { value: clamp(v, Math.min(min, max), Math.max(min, max)) };
    case 'mix':
      return { value: mix(a, b, x('factor')) };
    case 'map': {
      const u = (v - a) / (b - a || 1),
        k = n.values.mode === 'Linear' ? u : clamp(u, 0, 1);
      return { value: mix(x('c'), x('d'), n.values.mode === 'Smoothstep' ? k * k * (3 - 2 * k) : k) };
    }
    case 'random':
      return {
        value: mix(min, max, seedRand(x('seed') + Math.floor(frame / Math.max(1, x('hold'))) * 179)()),
      };
    case 'noise': {
      const p = time * frequency,
        j = Math.floor(p),
        u = p - j;
      const noise = (i: number) => 2 * seedRand(i * 5737 + x('seed'))() - 1;
      return { value: x('amplitude') * mix(noise(j), noise(j + 1), u * u * (3 - 2 * u)) };
    }
    case 'distance': {
      const dx = x('bx') - x('ax'),
        dy = x('by') - x('ay');
      return { distance: Math.hypot(dx, dy), angle: (Math.atan2(dy, dx) * 180) / Math.PI };
    }
    case 'compare': {
      const equal = Math.abs(a - b) <= Math.abs(x('epsilon'));
      return {
        value: Number(
          op === 'Greater than'
            ? a > b
            : op === 'Less than'
              ? a < b
              : op === 'Equal'
                ? equal
                : op === 'Not equal'
                  ? !equal
                  : op === 'At least'
                    ? a >= b
                    : a <= b
        ),
      };
    }
    case 'boolean':
      return {
        value: Number(
          op === 'AND'
            ? !!a && !!b
            : op === 'OR'
              ? !!a || !!b
              : op === 'NOT'
                ? !a
                : op === 'XOR'
                  ? !!a !== !!b
                  : op === 'NAND'
                    ? !(a && b)
                    : !(a || b)
        ),
      };
    case 'between':
      return { value: Number(v >= min && v <= max) };
    case 'switch':
      return { value: x('condition') ? b : a };
    case 'gate':
      return { yes: x('condition') ? v : 0, no: x('condition') ? 0 : v };
    case 'sequence': {
      const index = mod(Math.floor(frame / length), 4);
      return { index, value: [a, b, x('c'), x('d')][index] };
    }
    case 'repeat': {
      const count = Math.max(1, Math.floor(x('count'))),
        u = clamp(frame, 0, count * length - 1);
      return {
        index: Math.floor(u / length),
        frame: mod(u, length),
        progress: mod(u, length) / Math.max(1, length - 1),
        done: Number(frame >= count * length),
      };
    }
    case 'hold':
      return { value: base + Math.floor((frame - base) / (x('step') || 1)) * (x('step') || 1) };
    case 'gravity':
      return {
        value: x('start') + x('speed') * t + 0.5 * x('gravity') * t * t,
        speed: x('speed') + x('gravity') * t,
      };
    case 'spring': {
      const d = Math.max(0, x('damping')),
        w = frequency * TAU,
        amp = (x('start') - x('end')) * Math.exp(-d * t);
      return {
        value: x('end') + amp * Math.cos(w * t),
        speed: -amp * (w * Math.sin(w * t) + d * Math.cos(w * t)),
      };
    }
    case 'bounce': {
      const g = Math.max(0.01, Math.abs(x('gravity'))),
        height = Math.max(0, x('height')),
        bounce = clamp(x('bounce'), 0, 1),
        drop = Math.sqrt((2 * height) / g);
      if (t < drop) return { value: height - 0.5 * g * t * t, speed: -g * t };
      if (!bounce || !drop) return { value: 0, speed: 0 };
      const first = 2 * drop * bounce,
        elapsed = t - drop;
      if (bounce === 1) {
        const u = mod(elapsed, first);
        return { value: g * u * (drop - 0.5 * u), speed: g * (drop - u) };
      }
      const remaining = 1 - (elapsed * (1 - bounce)) / first;
      if (remaining <= 0) return { value: 0, speed: 0 };
      const scale = bounce ** Math.floor(Math.log(remaining) / Math.log(bounce));
      const u = elapsed - (first * (1 - scale)) / (1 - bounce),
        h = first * scale * 0.5;
      return { value: Math.max(0, g * u * (h - 0.5 * u)), speed: g * (h - u) };
    }
    case 'orbit': {
      const turn = frequency * time + phase;
      const pv = input.position as { type?: string; x?: number; y?: number } | undefined,
        hasVec = wired('position') && !!pv && (pv.type === 'vec2' || pv.type === 'vec3'),
        ox = (hasVec ? pv!.x ?? 0 : x('x')) + Math.cos(turn * TAU) * x('radius'),
        oy = (hasVec ? pv!.y ?? 0 : x('y')) + Math.sin(turn * TAU) * x('radius');
      return {
        x: ox,
        y: oy,
        angle: turn * 360,
        position: { type: 'vec2' as const, x: ox, y: oy },
      };
    }
    case 'pendulum': {
      const angle =
        x('angle') *
        Math.exp(-Math.max(0, x('damping')) * t) *
        Math.cos(t * Math.sqrt(Math.abs(x('gravity')) / length));
      const px2 = length * Math.sin(radians(angle)),
        py2 = length * Math.cos(radians(angle));
      return {
        x: px2,
        y: py2,
        angle,
        position: { type: 'vec2' as const, x: px2, y: py2 },
      };
    }
    case 'angleMath': {
      const wrapped = (v: number) => ((v % 360) + 360) % 360;
      const diff = wrapped(b - a + 180) - 180;
      const out =
        op === 'Shortest difference'
          ? diff
          : op === 'Wrap to ±180'
            ? diff === -180 && a > 0
              ? 180
              : wrapped(a + 180) - 180
            : op === 'Wrap to 0–360'
              ? wrapped(a)
              : op === 'Lerp shortest'
                ? a + diff * clamp(x('factor'), 0, 1)
                : a + diff / 2;
      return { value: out, wrapped: wrapped(out) };
    }
    case 'ease': {
      const u = clamp(v, 0, 1),
        p = Math.max(0.01, x('power'));
      const curve = String(n.values.curve);
      const out =
        curve === 'Smoothstep'
          ? u * u * (3 - 2 * u)
          : curve === 'Smootherstep'
            ? u * u * u * (u * (u * 6 - 15) + 10)
            : curve === 'Ease in quad'
              ? u ** 2
              : curve === 'Ease out quad'
                ? 1 - (1 - u) ** 2
                : curve === 'Ease in-out quad'
                  ? u < 0.5
                    ? 2 * u * u
                    : 1 - (-2 * u + 2) ** 2 / 2
                  : curve === 'Ease in cubic'
                    ? u ** 3
                    : curve === 'Ease out cubic'
                      ? 1 - (1 - u) ** 3
                      : curve === 'Ease in-out cubic'
                        ? u < 0.5
                          ? 4 * u * u * u
                          : 1 - (-2 * u + 2) ** 3 / 2
                        : u <= 0
                          ? 0
                          : u >= 1
                            ? 1
                            : 2 ** (10 * u - 10);
      void p;
      return { value: out };
    }
    case 'sCurve': {
      const u = clamp(v, 0, 1) * 2 - 1,
        k = Math.max(0.01, x('amount') / 100);
      return { value: 0.5 + 0.5 * Math.sign(u) * Math.abs(u) ** (1 / k) };
    }
    case 'quantize': {
      const step = x('step') || 1,
        q = v / step;
      const out =
        op === 'Floor' || String(n.values.mode) === 'Floor'
          ? Math.floor(q)
          : String(n.values.mode) === 'Ceil'
            ? Math.ceil(q)
            : String(n.values.mode) === 'Truncate'
              ? Math.trunc(q)
              : Math.round(q);
      return { value: out * step };
    }
    case 'wrapValue': {
      const lo = Math.min(min, max),
        span = Math.max(0, Math.abs(max - min)),
        raw = v + x('offset');
      if (!span) return { value: lo, cycle: 0 };
      const mode = String(n.values.mode);
      if (mode === 'Clamp') return { value: clamp(raw, lo, lo + span), cycle: 0 };
      if (mode === 'Ping-pong') {
        const u = mod(raw - lo, 2 * span);
        return { value: lo + (u <= span ? u : 2 * span - u), cycle: Math.floor((raw - lo) / span) };
      }
      const u = mod(raw - lo, span);
      return { value: lo + u, cycle: Math.floor((raw - lo) / span) };
    }
    case 'hash':
      return {
        value: mix(min, max, seedRand(Math.round(x('seed')) * 7919 + Math.round(x('index')) * 104729)()),
      };
    case 'combineValues': {
      const xs = [a, b, x('c'), x('d')];
      // Added inputs (in5, in6, … per the catalog) count only when wired,
      // so an unwired extra never changes the four base values.
      for (let i = 1; i <= (n.dyn ?? 0); i++) {
        const id = `in${4 + i}`;
        if (wired(id)) xs.push(x(id));
      }
      return {
        value:
          op === 'Multiply'
            ? xs.reduce((s, q) => s * q, 1)
            : op === 'Average'
              ? xs.reduce((s, q) => s + q, 0) / xs.length
              : op === 'Minimum'
                ? Math.min(...xs)
                : op === 'Maximum'
                  ? Math.max(...xs)
                  : xs.reduce((s, q) => s + q, 0),
      };
    }
    case 'stepRamp': {
      const steps = Math.max(1, Math.round(x('steps'))),
        step = clamp(Math.floor(clamp(v, 0, 1) * steps), 0, steps - 1);
      return { value: mix(x('from'), x('to'), steps === 1 ? 0 : step / (steps - 1)), step };
    }
    case 'toBoolean': {
      const th = x('threshold');
      return {
        result: Number(
          op === 'Greater than' ? v > th : op === 'Equal' ? v === th : op === 'Not equal' ? v !== th : v >= th
        ),
      };
    }
    case 'toValue':
      return { value: x('value') ? x('true') : x('false') };
    case 'angleUnit':
    case 'lengthUnit': {
      const table: Record<string, string> = {
        Degrees: 'deg',
        Radians: 'rad',
        Turns: 'turn',
        Gradians: 'grad',
      };
      const from = table[String(n.values.from)] ?? String(n.values.from);
      const to = table[String(n.values.to)] ?? String(n.values.to);
      return { value: convertUnit(v, from, to) };
    }
    case 'percentRatio': {
      const mode = String(n.values.mode);
      return {
        value:
          mode === 'Ratio to percent'
            ? v * 100
            : mode === 'Wrap percent'
              ? mod(v, 100)
              : v / 100,
      };
    }
    case 'frameSeconds': {
      const fps = x('fps') || sc.fps;
      return {
        value:
          String(n.values.mode) === 'Seconds to frames' ? v * fps + x('offset') : (v + x('offset')) / fps,
      };
    }
    case 'trigonometry': {
      const toRad = (d: number) => (d * Math.PI) / 180;
      const fn = String(n.values.op);
      const out =
        fn === 'Cos'
          ? Math.cos(toRad(a))
          : fn === 'Tan'
            ? Math.tan(toRad(a))
            : fn === 'Asin'
              ? (Math.asin(clamp(a, -1, 1)) * 180) / Math.PI
              : fn === 'Acos'
                ? (Math.acos(clamp(a, -1, 1)) * 180) / Math.PI
                : fn === 'Atan'
                  ? (Math.atan(a) * 180) / Math.PI
                  : fn === 'Atan2'
                    ? (Math.atan2(a, b) * 180) / Math.PI
                    : fn === 'Sinh'
                      ? Math.sinh(a)
                      : fn === 'Cosh'
                        ? Math.cosh(a)
                        : fn === 'Tanh'
                          ? Math.tanh(a)
                          : Math.sin(toRad(a));
      return { value: Number.isFinite(out) ? out : 0 };
    }
    case 'exponential': {
      const fn = String(n.values.op);
      const out =
        fn === 'Exp'
          ? Math.exp(a)
          : fn === 'Log'
            ? (a > 0 ? Math.log(a) : 0)
            : fn === 'Log2'
              ? (a > 0 ? Math.log2(a) : 0)
              : fn === 'Log10'
                ? (a > 0 ? Math.log10(a) : 0)
                : fn === 'Square root'
                  ? Math.sqrt(Math.max(0, a))
                  : fn === 'Cube root'
                    ? Math.cbrt(a)
                    : fn === 'Nth root'
                      ? (b > 0 ? Math.sign(a) * Math.abs(a) ** (1 / b) : 0)
                      : a ** b;
      return { value: Number.isFinite(out) ? out : 0 };
    }
    case 'bitwise': {
      const ia = Math.trunc(a),
        ib = Math.trunc(b),
        fn = String(n.values.op);
      return {
        value:
          fn === 'OR'
            ? ia | ib
            : fn === 'XOR'
              ? ia ^ ib
              : fn === 'Shift left'
                ? ia << (ib & 31)
                : fn === 'Shift right'
                  ? ia >> (ib & 31)
                  : ia & ib,
      };
    }
    case 'gaussian': {
      const w = Math.max(0.001, Math.abs(x('width'))),
        d = v - x('center');
      const out = Math.exp(-(d * d) / (2 * w * w));
      return { value: out, inside: out > 0.5 ? 1 : 0 };
    }
    case 'deadZone': {
      const th = Math.abs(x('threshold'));
      return {
        value: Math.abs(v) <= th ? 0 : v - Math.sign(v) * th,
        passed: Math.abs(v) > th ? 1 : 0,
      };
    }
    case 'remainder': {
      const d = x('divisor');
      return d
        ? { remainder: v - d * Math.trunc(v / d), quotient: Math.trunc(v / d) }
        : { remainder: 0, quotient: 0 };
    }
    case 'data': {
      const j = Math.floor(frame),
        count = n.samples?.length ?? 0;
      return {
        value: count ? n.samples![n.values.mode === 'Loop' ? mod(j, count) : clamp(j, 0, count - 1)] : 0,
      };
    }
    case 'constBool':
      return { value: n.values.value === 'False' ? 0 : 1 };
    case 'constCollection': {
      const items = String(n.values.collection ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return { collection: items.join(','), count: items.length };
    }
    case 'constVector': {
      const px = x('x'),
        py = x('y'),
        pz = x('z');
      return {
        xy: { type: 'vec2' as const, x: px, y: py },
        xyz: { type: 'vec3' as const, x: px, y: py, z: pz },
        length: Math.hypot(px, py, pz),
      };
    }
    case 'constRotation': {
      const px = x('x'),
        py = x('y'),
        pz = x('z');
      return {
        rotation: { type: 'vec3' as const, x: px, y: py, z: pz },
        x: px,
        y: py,
        z: pz,
      };
    }
    case 'constMaterial':
      return {
        surface: {
          type: 'surface' as const,
          color: String(n.values.color ?? '#cccccc'),
          rough: x('rough'),
          metal: x('metal'),
          glow: x('glow'),
          opacity: x('opacity'),
          unlit: false,
        },
      };
    case 'gizmoXY': {
      const px = x('x'),
        py = x('y');
      return { result: { type: 'vec2' as const, x: px, y: py }, x: px, y: py };
    }
    case 'gizmoXYZ': {
      const px = x('x'),
        py = x('y'),
        pz = x('z');
      return { result: { type: 'vec3' as const, x: px, y: py, z: pz }, x: px, y: py, z: pz };
    }
    case 'gizmoDial':
    case 'gizmoLinear':
      return {
        value: clamp(x('value'), Math.min(x('min'), x('max')), Math.max(x('min'), x('max'))),
      };
    case 'gizmoTransform':
      return {
        position: { type: 'vec2' as const, x: x('x'), y: x('y') },
        angle: x('angle'),
        scale: x('scale'),
      };
    default:
      return {};
  }
}
