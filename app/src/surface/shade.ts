import { expose, rigLamps, softbox, type Rig } from './lighting';
import { factory } from '@/studio/settings';
import { makeCanvas } from '@/app/dom';
import { clamp, mix } from '@/model/math';
import { val } from '@/model/interpolate';
import type { Box, Layer, Scene, Point } from '@/model/types';
import type { Ctx, PaintOptions } from '@/engine/types';
import { world, live, skinBox } from '@/engine/compositor';
import { workingProject } from '@/state/editor';
import {
  surface,
  definitions,
  overrides,
  localKeys,
  type Material,
  type Binding,
  type Channel,
  type Dab,
  type MapID,
  type LightType,
} from './model';
import { sampleAnchors, posed, rasterUV } from './uv';
import { mapping, rgb, sampler, type Values } from './texture';
// A gesture may preview a light, paint stroke or UV mesh without committing
// project state. It exists only for the duration of this synchronous render.
type Audition = {
  id: string;
  location?: Point;
  angle?: number;
  grid?: Point[];
  paint?: { key: MapID; dab: Dab };
};
let gesture: Audition | undefined;
export function audition(a: Audition, draw: () => void) {
  try {
    gesture = a;
    draw();
  } finally {
    gesture = undefined;
  }
}
export function values(l: Layer, sc: Scene, f: number, opt?: PaintOptions) {
  const out: Values = {};
  const params = opt?.surf?.target === l.id ? opt.surf.params : undefined;
  for (const key of Object.keys({ ...overrides, ...localKeys }) as Channel[])
    out[key] = params?.[key] ?? (l.props[key] ? val(l, key, f, sc) : definitions[key][1]);
  return out;
}
export function lamp(kind: LightType, x: number, y: number, v: Values, rgb?: number[]) {
  const turn = (v.lt_angle * Math.PI) / 180,
    h = (clamp(v.lt_height, 1, 90) * Math.PI) / 180,
    power = clamp(v.lt_power * 0.01, 0, 100),
    radius = Math.max(v.lt_radius, 1);
  return {
    kind,
    x,
    y,
    z: Math.max(1, Math.tan(h) * radius * 0.33),
    dx: Math.cos(turn) * Math.cos(h),
    dy: Math.sin(turn) * Math.cos(h),
    dz: Math.sin(h),
    range: 1 / (radius * radius),
    exponent: clamp(v.lt_falloff * 0.01, 0, 10),
    r: ((rgb?.[0] ?? v.lt_r) / 255) * power,
    g: ((rgb?.[1] ?? v.lt_g) / 255) * power,
    b: ((rgb?.[2] ?? v.lt_b) / 255) * power,
  };
}
function lights(l: Layer, b: Binding, sc: Scene, f: number, v: Values, opt: PaintOptions) {
  const a = world(l, f, sc),
    p = opt.surf?.target === l.id ? opt.surf.light : undefined,
    plan: ReturnType<typeof lamp>[] = [];
  if (!p && (b.receiver === 'Scene' || b.receiver === 'Scene + local' || b.receiver === 'Only')) {
    const all = sc.layers.filter((q) => q.light2);
    for (const q of all) {
      if ((b.receiver === 'Only' && b.light !== q.id) || !live(q, f, sc, false, false)) continue;
      const m = world(q, f, sc);
      const u = values(q, sc, f);
      u.lt_power *= clamp(val(q, 'opacity', f, sc) / 100, 0, 1);
      const preview = gesture?.id === q.id ? gesture : undefined;
      if (preview?.angle !== undefined) u.lt_angle = preview.angle;
      plan.push(lamp(q.light2!.kind, preview?.location?.[0] ?? m.e, preview?.location?.[1] ?? m.f, u));
      if (plan.length >= 24) break;
    }
    if (!all.length && b.receiver === 'Scene')
      plan.push(
        lamp('Directional', 0, 0, { ...v, lt_angle: -130, lt_height: 48, lt_power: 100 }, [255, 249, 236])
      );
  }
  if (p || b.receiver === 'Local' || b.receiver === 'Scene + local') {
    const x = b.box[0] + (0.5 + v.lt_x * 0.01) * b.box[2],
      y = b.box[1] + (0.5 + v.lt_y * 0.01) * b.box[3];
    plan.push(
      lamp(
        (p ?? b.local).kind,
        a.a * x + a.c * y + a.e,
        a.b * x + a.d * y + a.f,
        { ...v, lt_angle: v.lt_angle + (Math.atan2(a.b, a.a) * 180) / Math.PI },
        p ? rgb(p.color) : undefined
      )
    );
  }
  return plan;
}
const gray = (a: number[] | undefined, def: number) =>
  !a ? def : mix(def, (a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722) / 255, a[3]);
let implicit: Material | undefined;
const unbound = () => {
  if (implicit) return implicit;
  const m = surface('Ink', factory);
  return (implicit = m);
};
function shade(
  g: Ctx,
  rect: Box,
  m: Material,
  b: Binding,
  l: Layer,
  sc: Scene,
  f: number,
  opt: PaintOptions,
  vertices?: Point[],
  proof = false,
  rig: Rig = softbox
) {
  const w = g.canvas.width,
    h = g.canvas.height,
    im = g.getImageData(0, 0, w, h),
    d = im.data;
  const v = values(l, sc, f, opt),
    scaling = v.mt_scale;
  const pass = opt.captureMap?.layer === l.id ? opt.captureMap.map : undefined;
  const kind = b.receiver === 'Off' ? 'Unlit' : (opt.surf?.flags?.style ?? b.style ?? m.style);
  const map = (k: MapID) => {
    // Card capture needs one map family per pass, not every texture four times.
    if (k !== 'alpha') {
      if (pass === 'normal' && k !== 'normal' && k !== 'height') return;
      if (pass === 'albedo' && k !== 'base') return;
      if (pass === 'orm' && k !== 'ao' && k !== 'rough' && k !== 'metal') return;
      if (pass === 'emit' && k !== 'emit') return;
      if (!pass && kind === 'Unlit' && k !== 'base' && k !== 'emit') return;
    }
    return sampler(k, m, b, v, l, sc, f, opt);
  };
  const albedo = map('base'),
    alpha = map('alpha'),
    normal = map('normal'),
    height = map('height'),
    metal = map('metal'),
    rough = map('rough'),
    ao = map('ao'),
    emit = map('emit');
  const matrix = world(l, f, sc),
    theta = Math.atan2(matrix.b, matrix.a),
    cos = Math.cos(theta),
    sin = Math.sin(theta),
    flip = matrix.a * matrix.d - matrix.b * matrix.c < 0 ? -1 : 1;
  const plan = proof
    ? rigLamps(rig).map(({ color, power, angle, height }) =>
        lamp(
          'Directional',
          0,
          0,
          { ...v, lt_power: power * 100, lt_angle: angle, lt_height: height },
          rgb(color)
        )
      )
    : pass || kind === 'Unlit'
      ? []
      : lights(l, b, sc, f, v, opt);
  const shadow = rgb(m.shadow),
    rim = rgb(m.rimColor),
    soft = kind === 'Soft',
    bands = Math.max(1, m.bands - 1),
    amount = clamp(v.mt_mix * 0.01, 0, 1),
    curvature = proof ? 0.95 : m.curvature * 0.0085,
    ambient = m.ambient * 0.01;
  const inc = Math.max(0.00001, (scaling * 0.01 * m.maps.height.scale * 0.01) / m.size),
    strength = v.mt_normal * 0.01,
    bump = m.emboss * 0.04 * strength,
    shine = m.spec * 0.01,
    edging = m.edge * 0.01 * v.mt_rim * 0.01,
    glow = m.glow * 0.01 * v.mt_glow * 0.01,
    response = v.mt_receive * 0.01;
  const nAngle = ((v.mt_turn + m.maps.normal.angle) * Math.PI) / 180,
    nxCos = Math.cos(nAngle),
    nySin = Math.sin(nAngle),
    mirrored = normal && m.maps.normal.tiling === 'Mirror' ? mapping(m.maps.normal, b, v) : undefined;
  const grid = vertices && rasterUV(b, vertices, rect, w, h);
  const [left, top, bw, bh] = b.box;
  const [x0, y0, rw, rh] = rect;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const o = (w * j + i) * 4;
      if (d[o + 3] === 0) continue;
      const px = x0 + ((i + 0.5) * rw) / w,
        py = y0 + ((j + 0.5) * rh) / h;
      const has = grid && !Number.isNaN(grid[o / 2]);
      const u = has ? grid![o / 2] : (px - left) / bw,
        t = has ? grid![o / 2 + 1] : (py - top) / bh;
      const color = albedo?.(u, t);
      const r = color ? mix(d[o], color[0], color[3]) : d[o],
        green = color ? mix(d[o + 1], color[1], color[3]) : d[o + 1],
        blue = color ? mix(d[o + 2], color[2], color[3]) : d[o + 2];
      if (alpha) {
        const a = alpha(u, t);
        const opaque =
          m.maps.alpha.src === 'Image' ||
          m.maps.alpha.src === 'Composition' ||
          m.maps.alpha.src === 'Layer' ||
          !!opt.surf?.images?.alpha;
        const strength = opt.surf?.images?.alpha ? 1 : m.maps.alpha.strength * 0.01;
        d[o + 3] *= mix(1, opaque ? 1 - strength + gray(a, 0) : gray(a, 1), amount);
      }
      const light = emit?.(u, t),
        power = (light?.[3] ?? 0) * glow,
        er = (light?.[0] ?? 0) * power,
        eg = (light?.[1] ?? 0) * power,
        eb = (light?.[2] ?? 0) * power;
      if (pass === 'albedo' || pass === 'emit' || (!pass && kind === 'Unlit')) {
        const e = pass === 'albedo' ? 0 : 1,
          s = pass === 'emit' ? 0 : 1;
        d[o] = mix(d[o] * s, r * s + er * e, amount);
        d[o + 1] = mix(d[o + 1] * s, green * s + eg * e, amount);
        d[o + 2] = mix(d[o + 2] * s, blue * s + eb * e, amount);
        continue;
      }
      const occlusion = gray(ao?.(u, t), 1),
        mt = clamp(gray(metal?.(u, t), 0) + v.mt_metal * 0.01, 0, 1),
        rg = clamp(gray(rough?.(u, t), 0.55) + v.mt_rough * 0.01, 0.03, 1);
      if (pass === 'orm') {
        d[o] = occlusion * 255;
        d[o + 1] = rg * 255;
        d[o + 2] = mt * 255;
        continue;
      }
      let x = (2 * u - 1) * curvature,
        y = (2 * t - 1) * curvature,
        z = Math.sqrt(Math.max(0.05, 1 - x * x - y * y));
      if (normal) {
        const n = normal(u, t),
          blend = n[3] * strength;
        // A mirrored repeat reflects the tangent basis on every odd tile.
        // Include this on the lit surface, sphere and baked normals, not only
        // in the mapped PNG. Reflections of the underlying mesh follow below.
        const mx = mirrored && Math.floor(u * mirrored.x - t * mirrored.y + mirrored.a) & 1 ? -1 : 1,
          my = mirrored && Math.floor(u * mirrored.c + t * mirrored.d + mirrored.b) & 1 ? -1 : 1;
        const u1 = (mx * (n[0] - 128)) / (m.maps.normal.flipX ? -127 : 127),
          v1 = (my * (128 - n[1])) / (m.maps.normal.flipY ? -127 : 127);
        x += (u1 * nxCos - v1 * nySin) * blend;
        y += (u1 * nySin + v1 * nxCos) * blend;
        z += blend * (n[2] / 127.5 - 2);
      }
      if (height) {
        x += bump * (gray(height(u - inc, t), 0.5) - gray(height(u + inc, t), 0.5));
        y += bump * (gray(height(u, t - inc), 0.5) - gray(height(u, t + inc), 0.5));
      }
      // Rotate tangent normals with the deformed lattice, including reflections.
      if (grid && has && i + 1 < w && j + 1 < h) {
        const p = o / 2,
          ix = p + 2,
          iy = p + 2 * w;
        const ax = ((grid[ix] - u) * bw * w) / rw,
          ay = ((grid[iy] - u) * bw * h) / rh,
          bx = ((grid[ix + 1] - t) * bh * w) / rw,
          by = ((grid[iy + 1] - t) * bh * h) / rh;
        const det = ax * by - ay * bx;
        if (Number.isFinite(det) && Math.abs(det) > 1e-6) {
          const sign = det < 0 ? -1 : 1;
          const len = sign / Math.max(0.00001, Math.sqrt(by * by + bx * bx));
          const cx = by * len,
            cy = -bx * len;
          const temp = x * cx - y * cy * sign;
          y = x * cy + y * cx * sign;
          x = temp;
        }
      }
      const length = 1 / Math.sqrt(x * x + y * y + z * z + 0.0000001);
      x *= length;
      y *= length;
      z *= length;
      if (pass === 'normal') {
        d[o] = 128 + 127 * x;
        d[o + 1] = 128 - 127 * y;
        d[o + 2] = 128 + 127 * z;
        continue;
      }
      const vx = x * cos - y * flip * sin,
        vy = x * sin + y * flip * cos,
        wx = matrix.a * px + matrix.c * py + matrix.e,
        wy = matrix.b * px + matrix.d * py + matrix.f;
      let dr = 0,
        dg = 0,
        db = 0,
        sr = 0,
        sg = 0,
        sb = 0;
      for (let k = 0; k < plan.length; k++) {
        const lamp = plan[k];
        let dx = lamp.dx,
          dy = lamp.dy,
          dz = lamp.dz,
          attenuation = response;
        if (lamp.kind === 'Point') {
          dx = lamp.x - wx;
          dy = lamp.y - wy;
          dz = lamp.z;
          const dd = dx * dx + dy * dy,
            iv = 1 / Math.sqrt(dd + dz * dz);
          dx *= iv;
          dy *= iv;
          dz *= iv;
          attenuation *= Math.pow(1 + dd * lamp.range, -lamp.exponent);
        }
        const diffuse = lamp.kind === 'Ambient' ? 1 : Math.max(0, dx * vx + dy * vy + dz * z);
        const diff = attenuation * (soft ? diffuse : Math.round(diffuse * bands) / bands);
        dr += lamp.r * diff;
        dg += lamp.g * diff;
        db += lamp.b * diff;
        if (diffuse > 0 && lamp.kind !== 'Ambient' && shine) {
          const h = (diffuse + z) / Math.sqrt(2 + dz * 2),
            s = Math.max(0, Math.min(1, h)) ** (3 + 110 * (1 - rg) ** 3);
          const spec = (soft ? s : s > 0.55 ? 1 : 0) * attenuation * shine * (1.08 - rg * 0.9 + mt * 0.6);
          sr += lamp.r * spec;
          sg += lamp.g * spec;
          sb += lamp.b * spec;
        }
      }
      const face = (1 - mt * 0.58) * occlusion * (1 - ambient * 0.49),
        edge = edging * Math.pow(Math.max(0, 1 - z), 1.45) * Math.min(1, dr + dg + db);
      const sky = ambient * occlusion * (1 - mt * 0.42),
        pale = Math.max(0, 1 - (dr + dg + db) / 3) * 0.59 * occlusion;
      d[o] = mix(
        d[o],
        r * (sky + dr * face) + shadow[0] * pale + sr * mix(255, r, mt) + edge * rim[0] + er,
        amount
      );
      d[o + 1] = mix(
        d[o + 1],
        green * (sky + dg * face) + shadow[1] * pale + sg * mix(255, green, mt) + edge * rim[1] + eg,
        amount
      );
      d[o + 2] = mix(
        d[o + 2],
        blue * (sky + db * face) + shadow[2] * pale + sb * mix(255, blue, mt) + edge * rim[2] + eb,
        amount
      );
    }
  g.putImageData(im, 0, 0);
}
export function surfacePaint(
  ctx: Ctx,
  l: Layer,
  sc: Scene,
  f: number,
  opt: PaintOptions,
  draw: (c: Ctx) => void
) {
  const config = opt.surf?.target === l.id ? opt.surf : undefined,
    stack = opt.textureStack ?? [];
  if (stack.length >= 4 || stack.includes(sc.id + '/' + l.id) || (!l.surface && !config)) return draw(ctx);
  const src =
    workingProject().materials?.find((a) => a.id === l.surface?.id) ?? (config ? unbound() : undefined);
  if (!src) return draw(ctx);
  let m = config?.flags ? { ...src, ...config.flags } : src;
  const draft = gesture?.id === l.id ? gesture : undefined;
  if (draft?.paint) {
    const { key, dab } = draft.paint;
    const a = m.maps[key];
    m = { ...m, maps: { ...m.maps, [key]: { ...a, enabled: true, paint: [...(a.paint ?? []), dab] } } };
  }
  // The perspective transform consumes this canvas in the plane's rest space.
  const box = l.plane?.box ?? skinBox(l, sc, f),
    b =
      l.surface ??
      ({
        id: m.id,
        box,
        n: 12,
        anchors: [],
        local: { kind: 'Point', color: '#ffffff' },
        receiver: 'Scene',
      } as Binding);
  const [x, y, w, h] = box;
  if (!(w > 0 && h > 0)) return;
  const matrix = ctx.getTransform(),
    scale = Math.min(
      3,
      Math.max(0.04, Math.hypot(matrix.a, matrix.b), Math.hypot(matrix.c, matrix.d)),
      4096 / Math.max(w, h),
      Math.sqrt((opt.output ? 7500000 : 2600000) / (w * h))
    );
  const canvas = makeCanvas(Math.max(1, Math.ceil(w * scale)), Math.max(1, Math.ceil(h * scale))),
    g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.save();
  g.scale(canvas.width / w, canvas.height / h);
  g.translate(-x, -y);
  draw(g);
  g.restore();
  const amount = b.warp && l.props.mt_warp ? val(l, 'mt_warp', f, sc) : 100;
  shade(g, box, m, b, l, sc, f, opt, draft?.grid ?? posed(b, sampleAnchors(l, sc, f), amount));
  ctx.drawImage(canvas, x, y, w, h);
  canvas.width = 1;
}
export function materialPreview(
  c: HTMLCanvasElement,
  m: Material,
  l: Layer,
  sc: Scene,
  f: number,
  light: Rig = softbox
) {
  const w = c.width,
    h = c.height,
    g = c.getContext('2d', { willReadFrequently: true })!;
  g.clearRect(0, 0, w, h);
  g.fillStyle = l.fill || '#ffa974';
  g.beginPath();
  g.arc(w / 2, h / 2, 0.49 * w, 0, Math.PI * 2);
  g.fill();
  const b: Binding = {
    id: m.id,
    box: [0, 0, w, h],
    n: 8,
    anchors: [],
    receiver: 'Scene',
    local: { kind: 'Point', color: '#ffffff' },
  };
  shade(
    g,
    b.box,
    { ...m, size: Math.min(w > 310 ? 512 : 256, m.size) },
    b,
    l,
    sc,
    f,
    { proof: true },
    undefined,
    true,
    light
  );
  expose(c, light.exposure);
}
