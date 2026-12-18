import { clamp, mod } from '@/model/math';
import { type Effector, type FlowRecipe, type Fluid, type Inlet, unit } from './fields';
import { covers, fieldKey } from './contours';
import { blocked, forces } from './physics';

/** A cell holds dye concentration and two velocity components in scene px/s.
 * The discretization is independent of playback speed, timeline FPS, zoom and
 * export resolution. Solved grids are immutable, including checkpoints. */
export interface FluidGrid {
  u: Float32Array;
  v: Float32Array;
  dye: Float32Array;
}
const hz = 20,
  dt = 1 / hz;
const floats = (count: number) => new Float32Array(count);
const grid = (count: number): FluidGrid => ({ u: floats(count), v: floats(count), dye: floats(count) });
export function domain(width = 720, height = 432, resolution = 88, open = false): FlowRecipe {
  const w = clamp(width, 24, 12000),
    h = clamp(height, 24, 12000),
    k = clamp(resolution, 24, 128) / Math.max(w, h);
  return {
    width: w,
    height: h,
    cols: Math.max(12, Math.round(k * w)),
    rows: Math.max(12, Math.round(k * h)),
    open,
    sources: [],
    fields: [],
    lift: 0,
    drift: 0,
    viscosity: 0.09,
    decay: 0.45,
    swirl: 14,
    pressure: 8,
    mode: 'Loop',
    duration: 8,
    speed: 1,
  };
}
/** Bilinear sampling with the outermost cell extended to its boundary. */
export function bilinear(a: Float32Array, w: number, h: number, x: number, y: number) {
  const u = clamp(x, 0, w - 1.000001),
    v = clamp(y, 0, h - 1.000001),
    i = u | 0,
    j = v | 0;
  const k = i + j * w,
    tx = u - i,
    ty = v - j;
  return (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - ty) + (a[k + w] * (1 - tx) + a[k + w + 1] * tx) * ty;
}
export function flowTime({ recipe: { mode, speed, duration: d }, time }: Fluid) {
  const t = Math.max(0, time * speed);
  return mode === 'Loop'
    ? mod(t, d)
    : mode === 'Ping-pong'
      ? d - Math.abs(mod(t, 2 * d) - d)
      : Math.min(t, d);
}
interface Nozzle {
  inlet: Inlet;
  indices: number[];
  weights: number[];
}
interface Sample {
  i: number;
  grid: FluidGrid;
}
class Solver {
  private readonly r: FlowRecipe;
  private readonly cells: number;
  private readonly solid: Uint8Array;
  private readonly jets: Nozzle[];
  private readonly dynamic: Effector[];
  private readonly ax: Float32Array;
  private readonly ay: Float32Array;
  private readonly currentX: Float32Array;
  private readonly currentY: Float32Array;
  private readonly tmp: FluidGrid;
  private readonly divergence: Float32Array;
  private readonly p: Float32Array;
  private readonly q: Float32Array;
  private readonly checkpoints: Sample[] = [];
  private readonly recent: Sample[] = [];
  constructor(r: FlowRecipe) {
    this.r = r;
    const { cols: w, rows: h, width, height } = r;
    this.cells = w * h;
    this.solid = new Uint8Array(this.cells);
    this.jets = r.sources.map((inlet) => ({ inlet, indices: [], weights: [] }));
    this.ax = floats(this.cells);
    this.ay = floats(this.cells);
    this.currentX = floats(this.cells);
    this.currentY = floats(this.cells);
    this.tmp = grid(this.cells);
    this.divergence = floats(this.cells);
    this.p = floats(this.cells);
    this.q = floats(this.cells);
    const cell = 0.62 * Math.max(width / w, height / h);
    const currents = r.fields.filter((a) => a.kind === 'current');
    const physics = r.fields.filter((a) => a.kind !== 'current');
    const constant = physics.filter((a) => a.kind === 'radial' || (a.kind === 'wind' && !a.gust));
    this.dynamic = physics.filter((a) => a.kind !== 'collider' && !constant.includes(a));
    const acc = { x: 0, y: 0 };
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const k = i + w * j,
          x = ((i + 0.5) / w - 0.5) * width,
          y = ((j + 0.5) / h - 0.5) * height;
        if (
          (!r.open && (i === 0 || j === 0 || i === w - 1 || j === h - 1)) ||
          r.fields.some((c) => c.kind === 'collider' && blocked(c, x, y, cell))
        ) {
          this.solid[k] = 1;
          continue;
        }
        if (i === 0 || j === 0 || i === w - 1 || j === h - 1) continue;
        forces(constant, x, y, 0, 0, 0, acc);
        this.ax[k] = acc.x;
        this.ay[k] = acc.y;
        // A prescribed, divergence-free background current, not an endlessly
        // accelerating force. Angular speed tapers continuously at the perimeter.
        for (const c of currents) {
          const dx = x - c.x,
            dy = y - c.y,
            u = Math.hypot(dx, dy) / c.radius;
          if (u >= 1) continue;
          const amount = (c.spin * 3.375 * (1 - u) ** 2) / c.radius;
          this.currentX[k] -= dy * amount;
          this.currentY[k] += dx * amount;
        }
        for (const { inlet: a, indices, weights } of this.jets) {
          if (a.contour) {
            if (covers(a.contour, x, y, cell, a.outline)) {
              indices.push(k);
              weights.push(1);
            }
            continue;
          }
          const radius = Math.max(a.radius, Math.max(width / w, height / h) * 0.88);
          const d = ((x - a.x) ** 2 + (y - a.y) ** 2) / (radius * radius);
          if (d < 1) {
            indices.push(k);
            weights.push((1 - d) ** 2);
          }
        }
      }
    const initial = grid(this.cells);
    this.inject(initial, 0, true);
    this.inject(initial, 0, false);
    for (let i = 0; i < this.cells; i++) {
      initial.u[i] += this.currentX[i];
      initial.v[i] += this.currentY[i];
    }
    this.checkpoints.push({ i: 0, grid: initial });
  }
  private inject(data: FluidGrid, t: number, velocity: boolean) {
    const { u, v, dye } = data;
    for (const { inlet: s, indices, weights } of this.jets) {
      if (s.mode === 'Burst' && t !== 0) continue;
      const amount = s.mode === 'Pulse' ? Math.max(0, Math.cos(t * 5)) : s.mode === 'Burst' ? 5 : 1;
      for (let j = 0; j < indices.length; j++) {
        const k = indices[j],
          weight = weights[j] * amount;
        if (s.mode === 'Drain') {
          const f = 1 - unit(weight * s.rate * dt);
          if (velocity) {
            u[k] *= f;
            v[k] *= f;
          } else dye[k] *= f;
        } else if (velocity) {
          const a = Math.min(0.97, weight * 0.88);
          u[k] += (s.vx - u[k]) * a;
          v[k] += (s.vy - v[k]) * a;
        } else {
          dye[k] = Math.min(2.8, dye[k] + weight * s.rate * dt);
        }
      }
    }
  }
  private step(last: FluidGrid, index: number) {
    const { cols: w, rows: h, width, height, viscosity, decay, swirl, pressure, drift, lift } = this.r;
    const { solid, tmp, ax, ay, dynamic, currentX, currentY } = this,
      t = index * dt;
    const sx = (dt * w) / width,
      sy = (dt * h) / height,
      boundX = 3.5 / sx,
      boundY = 3.5 / sy;
    const next = grid(this.cells),
      { u, v, dye } = next;
    const oldU = last.u,
      oldV = last.v,
      oldD = last.dye,
      nu = 0.21 * viscosity,
      fade = Math.exp(-dt * decay);
    const a = { x: 0, y: 0 };
    // External forces, viscosity (a bounded explicit Laplacian), sources.
    for (let j = 1; j < h - 1; j++)
      for (let k = j * w + 1; k < (j + 1) * w - 1; k++) {
        if (solid[k]) continue;
        if (dynamic.length)
          forces(
            dynamic,
            ((k - j * w + 0.5) / w - 0.5) * width,
            ((j + 0.5) / h - 0.5) * height,
            oldU[k],
            oldV[k],
            t,
            a
          );
        const x = oldU[k] + nu * (oldU[k - 1] + oldU[k + 1] + oldU[k - w] + oldU[k + w] - 4 * oldU[k]);
        const y = oldV[k] + nu * (oldV[k - 1] + oldV[k + 1] + oldV[k - w] + oldV[k + w] - 4 * oldV[k]);
        tmp.u[k] = (x - currentX[k]) * 0.994 + (ax[k] + a.x + drift * oldD[k]) * dt;
        tmp.v[k] = (y - currentY[k]) * 0.994 + (ay[k] + a.y - lift * oldD[k]) * dt;
        tmp.dye[k] =
          oldD[k] + nu * 0.55 * (oldD[k - 1] + oldD[k + 1] + oldD[k - w] + oldD[k + w] - 4 * oldD[k]);
      }
    this.inject(tmp, t, true);
    // Semi-Lagrangian velocity advection. A short backtrace limits tunnelling
    // through small obstacles even with extreme user-supplied forces.
    for (let j = 1; j < h - 1; j++)
      for (let i = 1; i < w - 1; i++) {
        const k = j * w + i;
        if (solid[k]) continue;
        const x = i - clamp((tmp.u[k] + currentX[k]) * sx, -3.5, 3.5),
          y = j - clamp((tmp.v[k] + currentY[k]) * sy, -3.5, 3.5);
        u[k] = bilinear(tmp.u, w, h, x, y) + currentX[k];
        v[k] = bilinear(tmp.v, w, h, x, y) + currentY[k];
      }
    // Add vorticity confinement to bring small eddies back after advection.
    const curl = this.divergence;
    if (swirl) {
      for (let j = 1; j < h - 1; j++)
        for (let k = j * w + 1; k < (j + 1) * w - 1; k++)
          curl[k] = 0.5 * (v[k + 1] - v[k - 1] - u[k + w] + u[k - w]);
      for (let j = 1; j < h - 1; j++)
        for (let k = j * w + 1; k < (j + 1) * w - 1; k++) {
          if (solid[k]) continue;
          const dx = Math.abs(curl[k + 1]) - Math.abs(curl[k - 1]),
            dy = Math.abs(curl[k + w]) - Math.abs(curl[k - w]);
          const boost = (dt * swirl * 0.34 * curl[k]) / (Math.sqrt(dx * dx + dy * dy) + 1e-4);
          u[k] += dy * boost;
          v[k] -= dx * boost;
        }
    }
    // Poisson pressure projection. Solid neighbors use the current pressure
    // (zero normal derivative); open borders have zero ambient pressure.
    const div = this.divergence;
    let p = this.p,
      q = this.q;
    p.fill(0);
    q.fill(0);
    for (let j = 1; j < h - 1; j++)
      for (let k = j * w + 1; k < (j + 1) * w - 1; k++)
        div[k] = -0.5 * (u[k + 1] - u[k - 1] + v[k + w] - v[k - w]);
    for (let iter = 0; iter < pressure; iter++) {
      for (let j = 1; j < h - 1; j++)
        for (let k = j * w + 1; k < (j + 1) * w - 1; k++) {
          if (solid[k]) continue;
          const left = solid[k - 1] ? p[k] : p[k - 1],
            right = solid[k + 1] ? p[k] : p[k + 1];
          const top = solid[k - w] ? p[k] : p[k - w],
            bottom = solid[k + w] ? p[k] : p[k + w];
          q[k] = (left + right + top + bottom + div[k]) * 0.25;
        }
      const swap = p;
      p = q;
      q = swap;
    }
    for (let j = 1; j < h - 1; j++)
      for (let i = 1; i < w - 1; i++) {
        const k = j * w + i;
        if (solid[k]) continue;
        const left = solid[k - 1] ? p[k] : p[k - 1],
          right = solid[k + 1] ? p[k] : p[k + 1];
        const top = solid[k - w] ? p[k] : p[k - w],
          bottom = solid[k + w] ? p[k] : p[k + w];
        let vx = clamp(u[k] - (right - left) * 0.5, -boundX, boundX),
          vy = clamp(v[k] - (bottom - top) * 0.5, -boundY, boundY);
        if (solid[k + (vx > 0 ? 1 : -1)]) vx = 0;
        if (solid[k + (vy > 0 ? w : -w)]) vy = 0;
        u[k] = vx;
        v[k] = vy;
      }
    // Backtrace dye through the projected velocity using a midpoint step.
    // First-order backtraces would quickly push dye out of a rotating field.
    for (let j = 1; j < h - 1; j++)
      for (let i = 1; i < w - 1; i++) {
        const k = j * w + i;
        if (solid[k]) continue;
        const mx = i - 0.5 * u[k] * sx,
          my = j - 0.5 * v[k] * sy;
        if (mx < 0 || my < 0 || mx > w - 1 || my > h - 1 || solid[Math.round(my) * w + Math.round(mx)])
          continue;
        const x = i - sx * bilinear(u, w, h, mx, my),
          y = j - sy * bilinear(v, w, h, mx, my);
        dye[k] = bilinear(tmp.dye, w, h, x, y) * fade;
      }
    this.inject(next, t, false);
    return next;
  }
  private at(index: number): FluidGrid {
    const found = this.recent.find((s) => s.i === index);
    if (found) return found.grid;
    let start = this.checkpoints[0];
    for (const s of this.checkpoints) if (s.i <= index && s.i > start.i) start = s;
    for (const s of this.recent) if (s.i <= index && s.i > start.i) start = s;
    let current = start.grid;
    for (let i = start.i + 1; i <= index; i++) {
      current = this.step(current, i);
      if (i % 12 === 0) this.checkpoints.push({ i, grid: current });
    }
    this.recent.push({ i: index, grid: current });
    if (this.recent.length > 4) this.recent.shift();
    return current;
  }
  sample(time: number) {
    const step = hz * time;
    const i = Math.floor(step + 1e-7),
      a = this.at(i),
      f = step - i;
    if (f <= 1e-7) return a;
    const b = this.at(i + 1),
      out = grid(this.cells);
    for (const k of ['u', 'v', 'dye'] as const)
      for (let j = 0; j < this.cells; j++) out[k][j] = a[k][j] + f * (b[k][j] - a[k][j]);
    return out;
  }
}

// Only four distinct configurations survive. Cache keys do not include time:
// backward seeks restore an earlier checkpoint, never the last displayed frame.
const solvers = new Map<string, Solver>();
const solved = new WeakMap<Fluid, FluidGrid>();
export function flowGrid(fluid: Fluid) {
  const hit = solved.get(fluid);
  if (hit) return hit;
  const { sources, fields } = fluid.recipe;
  const key = JSON.stringify({
    ...fluid.recipe,
    fields: fields.map(fieldKey),
    sources: sources.map(fieldKey),
  });
  const solver = solvers.get(key) ?? new Solver(fluid.recipe);
  solvers.delete(key);
  solvers.set(key, solver);
  if (solvers.size > 4) solvers.delete(solvers.keys().next().value!);
  const result = solver.sample(flowTime(fluid));
  solved.set(fluid, result);
  return result;
}
export function flowAt(f: Fluid, x: number, y: number) {
  const { width, height, cols, rows } = f.recipe;
  if (Math.abs(x) > width * 0.5 || Math.abs(y) > height * 0.5) return { vx: 0, vy: 0, density: 0 };
  const data = flowGrid(f),
    i = (x / width + 0.5) * cols - 0.5,
    j = (y / height + 0.5) * rows - 0.5;
  return {
    vx: bilinear(data.u, cols, rows, i, j),
    vy: bilinear(data.v, cols, rows, i, j),
    density: bilinear(data.dye, cols, rows, i, j),
  };
}
