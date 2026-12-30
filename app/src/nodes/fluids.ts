import { clamp, mix, mod, seedRand } from '@/model/math';
import type { Point } from '@/model/types';
import {
  circlePath,
  colorParts,
  objectSignal,
  positive,
  rasterImage,
  smooth,
  unit,
  vecPoint,
  type Collider,
  type DynamicsContext,
  type Fluid,
  type FlowRecipe,
} from './fields';
import { closedContour, contourCollider } from './contours';
import { bilinear, domain, flowAt, flowGrid } from './flowSolver';
import { geometry, line, TAU } from './geometry';
import { collisionShape, forceLimit } from './physics';
import type { Polyline, Signals } from './types';
import { liftFluid } from './volume';

function waterSurface(ctx: DynamicsContext): Signals {
  const { n, x, time, warn, fps } = ctx;
  const radius = positive(x('radius')),
    count = Math.round(clamp(x('count'), 1, 128)),
    rand = seedRand(x('seed'));
  const speed = x('speed'),
    paths: Polyline[] = [];
  switch (n.kind) {
    case 'ocean': {
      const w = positive(x('width')),
        length = positive(x('length')),
        a = x('amplitude'),
        chop = unit(x('chop'));
      const height = (u: number) => {
        const p = (u * TAU) / length,
          t = (time * speed * TAU) / length;
        return (
          a *
          (Math.sin(p - t) +
            chop *
              (0.63 * Math.sin(2.3 * p - 1.55 * t + 0.4) +
                0.33 * Math.sin(3.7 * p + t) +
                0.21 * Math.cos(6.8 * p - 2.7 * t)))
        );
      };
      const crest = Array.from({ length: 385 }, (_, i): Point => {
        const u = (i / 384 - 0.5) * w;
        return [u, height(u)];
      });
      const bottom = positive(x('depth')),
        px = x('x');
      return {
        geometry: line([...crest, [w / 2, bottom], [-w / 2, bottom]]),
        crest: line(crest, false),
        y: height(px),
        angle: (Math.atan(height(px + 0.5) - height(px - 0.5)) * 360) / TAU,
      };
    }
    case 'ripples': {
      const aspect = clamp(x('aspect'), 0.02, 4);
      for (let i = 0; i < count; i++) {
        const r = mod(time * speed + (i * radius) / count, radius);
        if (r < 0.15) continue;
        const ring = circlePath(0, 0, r, 64);
        for (const p of ring.points) p[1] *= aspect;
        paths.push(ring);
      }
      const d = Math.abs(x('distance'));
      return {
        geometry: geometry(paths),
        value: Math.cos(((d - speed * time) * TAU * count) / radius) * unit(1 - d / radius),
      };
    }
    case 'splash': {
      const period = clamp(x('duration'), 0.05, 60),
        t = mod(time, period),
        v = clamp(speed, 0, 8000),
        g = clamp(x('gravity'), 1, 24000);
      for (let i = 0; i < count; i++) {
        const a = rand() * 2 - 1,
          life = (0.5 + 0.5 * rand()) * v * (1 - 0.36 * Math.abs(a)),
          r = radius * (0.24 + 0.75 * rand());
        const h = life * t - 0.5 * g * t * t;
        if (h > 0) {
          const dx = a * v * t * 0.68;
          paths.push(circlePath(dx, -h, r * unit(h / r), 12));
        }
      }
      const rings: Polyline[] = [];
      for (let i = 0; i < 3; i++) {
        const r = t * v * 0.63 - i * 14;
        if (r < 0.5) continue;
        const ring = circlePath(0, 0, r, 72);
        for (const p of ring.points) p[1] *= 0.19;
        rings.push(ring);
      }
      return { geometry: geometry(paths), rings: geometry(rings), pulse: Number(t < 1 / fps) };
    }
    case 'foam': {
      const path = ctx.source?.paths[0];
      if (!path) return warn('Connect a water crest or path');
      const points = path.points,
        segments = points.length - Number(!path.closed);
      for (let i = 0; i < count; i++) {
        const u = mod(rand() + time * speed * 0.04, 1) * segments,
          j = Math.floor(u),
          v = u - j;
        const p = points[j],
          q = points[(j + 1) % points.length];
        const age = mod(rand() + time * speed * (0.6 + rand()), 1);
        const r = radius * (0.2 + 0.8 * rand()) * Math.sin(age * Math.PI);
        paths.push(circlePath(mix(p[0], q[0], v), mix(p[1], q[1], v) - age * x('rise') + rand() * radius, r));
      }
      return { geometry: geometry(paths) };
    }
    default:
      return {};
  }
}

function flowLines(f: Fluid, { x }: DynamicsContext) {
  const { width, height } = f.recipe,
    paths: Polyline[] = [],
    rand = seedRand(x('seed'));
  const count = clamp(Math.round(x('count')), 1, 128),
    steps = clamp(Math.round(x('steps')), 2, 63),
    step = clamp(x('step'), -100, 100);
  for (let i = 0; i < count; i++) {
    let u = (rand() - 0.5) * width,
      v = (rand() - 0.5) * height;
    const points: Point[] = [[u, v]];
    for (let j = 0; j < steps; j++) {
      const { vx, vy } = flowAt(f, u, v),
        speed = Math.hypot(vx, vy);
      if (speed < 1) break;
      u += (vx / speed) * step;
      v += (vy / speed) * step;
      points.push([u, v]);
    }
    if (points.length > 1) paths.push({ closed: false, points });
  }
  return geometry(paths);
}
function renderFluid(f: Fluid, ctx: DynamicsContext) {
  const { color, x, n } = ctx;
  const { width, height, rows: h, cols: w } = f.recipe;
  const cols = w * 3,
    rows = h * 3,
    opacity = unit(x('opacity') * 0.01),
    strength = clamp(x('strength'), 0, 10);
  const edge = colorParts(color('edge')),
    core = colorParts(color('core')),
    style = n.values.style;
  return rasterImage({
    x: 0,
    y: 0,
    width,
    height,
    cols,
    rows,
    pixels: () => {
      const { dye, u, v } = flowGrid(f);
      const pixels = new Uint8ClampedArray(cols * rows * 4);
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const px = (i - 1) / 3,
            py = (j - 1) / 3,
            k = (j * cols + i) * 4;
          let d = bilinear(dye, w, h, px, py) * strength,
            glint = 0;
          if (style === 'Velocity') {
            const vx = bilinear(u, w, h, px, py),
              vy = bilinear(v, w, h, px, py);
            d = Math.hypot(vx, vy) * strength * 0.012;
            glint = 0.12 * Math.sin(Math.atan2(vy, vx) * 2);
          }
          if (d < 0.001) continue;
          const mist = style === 'Mist',
            water = style === 'Water';
          let t = smooth(Math.sqrt(d) * 0.83),
            alpha = 1 - Math.exp(-d * (mist ? 1.4 : 4));
          if (water || style === 'Ink') {
            const dx = (bilinear(dye, w, h, px + 0.7, py) - bilinear(dye, w, h, px - 0.7, py)) * strength;
            const dy = (bilinear(dye, w, h, px, py + 0.7) - bilinear(dye, w, h, px, py - 0.7)) * strength;
            if (water) {
              const light = (dx * 0.4 + dy * 0.68 + 0.13) / Math.sqrt(dx * dx + dy * dy + 0.035);
              t = unit(0.25 + t * 0.28 + light * 0.54);
              glint = 0.9 * Math.pow(unit(light), 14);
              alpha = smooth((d - 0.05) * 6) * 0.89;
            } else {
              t = unit(t + 0.24 * (dx + dy));
              glint = Math.min(0.38, 0.55 * (Math.abs(dx) + Math.abs(dy)));
            }
          }
          for (let c = 0; c < 3; c++) pixels[k + c] = 255 * (mix(edge[c], core[c], t) + glint);
          pixels[k + 3] = 255 * opacity * alpha;
        }
      return pixels;
    },
  });
}

export function fluidNode(ctx: DynamicsContext): Signals {
  const { n, input, x, warn, time } = ctx;
  const pv = ctx.wired('position') ? vecPoint(ctx.input.position) : undefined,
    cx0 = pv ? pv.x : x('x'),
    cy0 = pv ? pv.y : x('y');
  if (n.kind === 'ocean' || n.kind === 'ripples' || n.kind === 'splash' || n.kind === 'foam')
    return waterSurface(ctx);
  if (n.kind === 'fluidDomain') {
    const recipe = domain(x('width'), x('height'), x('resolution'), n.values.boundary === 'Open');
    if (ctx.source) {
      if (!closedContour(ctx.source)) return warn('Use closed geometry for the fluid boundary');
      recipe.fields.push(contourCollider(ctx.source, true));
    }
    return { fluid: { type: 'fluid', time, recipe } };
  }
  const original =
    objectSignal(input.fluid, 'fluid') ??
    (n.kind === 'inflow' ? { type: 'fluid' as const, time, recipe: domain() } : null);
  if (!original) return warn('Connect a Fluid Domain or Fluid Inflow');
  if (ctx.colliders.length + original.recipe.fields.length > forceLimit)
    return warn(`Use at most ${forceLimit} forces per simulation`);
  const f = ctx.colliders.length
    ? { ...original, recipe: { ...original.recipe, fields: [...original.recipe.fields, ...ctx.colliders] } }
    : original;
  const r = f.recipe;
  const changed = (patch: Partial<FlowRecipe>): Signals => ({ fluid: { ...f, recipe: { ...r, ...patch } } });
  const added = (fields: FlowRecipe['fields']) =>
    fields.length + r.fields.length > forceLimit
      ? warn(`Use at most ${forceLimit} forces per simulation`)
      : changed({ fields: [...r.fields, ...fields] });
  switch (n.kind) {
    case 'inflow': {
      if (r.sources.length >= 8) return warn('Use up to eight inflows per domain');
      return changed({
        sources: [
          ...r.sources,
          {
            x: cx0,
            y: cy0,
            vx: clamp(x('vx'), -2500, 2500),
            vy: clamp(x('vy'), -2500, 2500),
            radius: positive(x('radius')),
            rate: clamp(x('rate'), 0, 100),
            mode: String(n.values.mode),
            contour: ctx.source,
            outline: n.values.emitFrom === 'Outline',
          },
        ],
      });
    }
    case 'fluidObstacle': {
      const bounds = n.values.shape === 'Bounds';
      if (bounds && ctx.source && !closedContour(ctx.source)) return warn('Bounds needs a closed contour');
      const obstacle: Collider = ctx.source
        ? contourCollider(ctx.source, bounds)
        : {
            kind: 'collider',
            x: cx0,
            y: cy0,
            width: positive(x('width')),
            height: positive(x('height')),
            shape: String(n.values.shape),
            bounce: 0,
            friction: 0,
          };
      return { ...added([obstacle]), geometry: collisionShape(obstacle) };
    }
    case 'fluidVortex':
      return added([
        {
          kind: 'current',
          x: cx0,
          y: cy0,
          radius: positive(x('radius')),
          spin: clamp(x('spin'), -8000, 8000),
        },
      ]);
    case 'buoyancy':
      return changed({ lift: clamp(x('lift'), -5000, 5000), drift: clamp(x('drift'), -5000, 5000) });
    case 'flowForce': {
      const field = objectSignal(input.force, 'force');
      return field ? added(field.fields) : warn('Connect Wind, Turbulence or another Physics force');
    }
    case 'fluidSolver':
      return changed({
        speed: clamp(x('speed'), 0, 10),
        duration: clamp(x('duration'), 0.1, 12),
        viscosity: unit(x('viscosity')),
        decay: clamp(x('decay'), 0, 12),
        swirl: clamp(x('swirl'), 0, 22),
        pressure: Math.round(clamp(x('pressure'), 2, 18)),
        mode: String(n.values.mode),
      });
    case 'flowSample': {
      const pv = ctx.wired('position') ? vecPoint(ctx.input.position) : undefined;
      const p = flowAt(f, pv ? pv.x : x('x'), pv ? pv.y : x('y'));
      return {
        ...p,
        speed: Math.hypot(p.vx, p.vy),
        angle: (Math.atan2(p.vy, p.vx) * 360) / TAU,
        velocity: { type: 'vec2' as const, x: p.vx, y: p.vy },
      };
    }
    case 'streamlines':
      return { geometry: flowLines(f, ctx) };
    case 'fluidWarp': {
      const picture = objectSignal(input.image, 'image');
      if (!picture?.parts.length) return warn('Connect an image or video');
      const warp = { fluid: f, amount: clamp(x('amount'), -10, 10) };
      if (picture.parts.some((p) => (p.warps?.length ?? 0) >= 4))
        return warn('Use up to four displacements per image');
      return {
        image: {
          type: 'image',
          parts: picture.parts.map((p) => ({ ...p, warps: [...(p.warps ?? []), warp] })),
        },
      };
    }
    case 'fluidVolume':
      return { volume: liftFluid(f, ctx) };
    case 'fluidOut':
      if (!r.sources.length && n.values.style !== 'Velocity') return warn('Add a Fluid Inflow to inject dye');
      return { image: renderFluid(f, ctx) };
    default:
      return {};
  }
}
