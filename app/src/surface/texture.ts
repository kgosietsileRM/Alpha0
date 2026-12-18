import { pattern } from './patterns';
import { blends, type TextureSource, type LayerMask } from './model';
import { makeCanvas } from '@/app/dom';
import { clamp, mix, mod, seedRand } from '@/model/math';
import { workingProject } from '@/state/editor';
import { boxFor, paintObject, paintPicture, paintSkinned, renderScene, sources } from '@/engine/compositor';
import type { Ctx, PaintOptions } from '@/engine/types';
import type { Layer, Scene, Point } from '@/model/types';
import type { Dab, MapLayer, MapID, Material, Binding } from './model';
export const rgb = (color: string) => [1, 3, 5].map((j) => parseInt(color.slice(j, j + 2), 16));
export type Values = Record<string, number>;
const cache = new Map<string, HTMLCanvasElement>();
function tile(a: TextureSource, size: number) {
  const key = [a.src, a.color, a.other, a.density, a.seed ?? 743, size].join(':');
  const ready = cache.get(key);
  if (ready) return ready;
  const canvas = makeCanvas(size, size),
    g = canvas.getContext('2d')!;
  const first = rgb(a.color),
    last = rgb(a.other),
    out = g.createImageData(size, size),
    pixels = out.data,
    r = seedRand(a.seed ?? 743);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = (i * a.density) / size,
        y = (j * a.density) / size,
        u = x % 1,
        v = y % 1,
        odd = (Math.floor(x) + Math.floor(y)) % 2;
      let t = 0;
      switch (a.src) {
        default:
          t = pattern(a.src, i / size, j / size, a.density, a.seed ?? 743);
          break;
        case 'Grain':
          t = (r() + r()) * 0.5;
          break;
        case 'Dots':
          t = clamp(((Math.hypot(u - 0.5, v - 0.5) - 0.31) * size) / a.density + 0.5, 0, 1);
          break;
        case 'Stripes':
          t = u < 0.5 ? 0 : 1;
          break;
        case 'Checks':
          t = odd;
          break;
        case 'Gradient':
          t = i / size;
          break;
        case 'Marble': {
          const q = 2 * Math.PI;
          const vein = Math.sin(
            q *
              (x * 0.49 +
                Math.sin(y * q * 0.25) * 0.42 +
                Math.sin((y + x * 0.35) * q) * 0.05 +
                Math.sin((y - x) * 32) * 0.01)
          );
          t = 0.12 + 0.81 * Math.exp(-Math.abs(vein) * 7) + r() * 0.06;
          break;
        }
        case 'Tiles':
          t = clamp(((0.042 - Math.min(u, v, 1 - u, 1 - v)) * size) / a.density + 0.5, 0, 1);
          break;
        case 'Weave': {
          const band = 1 - Math.abs((odd ? u : v) * 2 - 1);
          t = clamp(1 - band * 0.68 - 0.27 * Math.sin((odd ? y : x) * Math.PI) ** 2 + r() * 0.1, 0, 1);
          break;
        }
      }
      const o = (i + j * size) * 4;
      for (let k = 0; k < 3; k++) pixels[o + k] = mix(first[k], last[k], t);
      pixels[o + 3] = 255;
    }
  g.putImageData(out, 0, 0);
  cache.set(key, canvas);
  if (cache.size > 12) cache.delete(cache.keys().next().value!);
  return canvas;
}
export function stamp(g: Ctx, d: Dab) {
  const dim = g.canvas.width;
  const b = d.size * dim * 0.005;
  g.save();
  g.globalAlpha = clamp(d.opacity / 100, 0, 1);
  g.fillStyle = d.color;
  g.strokeStyle = d.color;
  g.lineWidth = b * 0.22;
  const stamp = d.ref ? sources[d.ref]?.img : undefined;
  if (d.tip === 'Erase') g.globalCompositeOperation = 'destination-out';
  const points = d.mirror
    ? d.points.flatMap(([x, y]) =>
        d.mirror === 'Both'
          ? [
              [x, y],
              [1 - x, y],
              [x, 1 - y],
              [1 - x, 1 - y],
            ]
          : d.mirror === 'X'
            ? [
                [x, y],
                [1 - x, y],
              ]
            : [
                [x, y],
                [x, 1 - y],
              ]
      )
    : d.points;
  for (const [u, v] of points) {
    const x = u * dim,
      y = v * dim;
    if (d.softness && (d.tip === 'Round' || d.tip === 'Erase')) {
      const grad = g.createRadialGradient(x, y, 0, x, y, b);
      grad.addColorStop(0, d.color);
      grad.addColorStop(1 - 0.01 * d.softness, d.color);
      grad.addColorStop(1, d.color + '00');
      g.fillStyle = grad;
      g.fillRect(x - b, y - b, 2 * b, 2 * b);
    } else if (d.tip === 'Image' && stamp) g.drawImage(stamp, x - b, y - b, b * 2, b * 2);
    else if (d.tip === 'Square') g.fillRect(x - b, y - b, 2 * b, 2 * b);
    else {
      g.beginPath();
      if (d.tip === 'Star') {
        for (let j = 0; j < 10; j++) {
          const t = (j * Math.PI) / 5,
            r = (j % 2 ? 0.46 : 1) * b;
          g.lineTo(x + Math.sin(t) * r, y - Math.cos(t) * r);
        }
        g.closePath();
      } else g.arc(x, y, d.tip === 'Ring' ? b * 0.87 : b, 0, Math.PI * 2);
      if (d.tip === 'Ring') g.stroke();
      else g.fill();
    }
  }
  g.restore();
}
/** Resolve sources at the requested frame, including on isolated movie renders.
 * Pass a visited stack to bound cycles through live layers, nodes or sub-scenes. */
export function sourceTile(
  a: TextureSource,
  l: Layer,
  sc: Scene,
  f: number,
  opt: PaintOptions,
  sz: number,
  channel?: MapID,
  original = false
) {
  const canvas = makeCanvas(sz, sz),
    g = canvas.getContext('2d', { willReadFrequently: true })!;
  const ref = a.ref ?? '',
    stack = opt.textureStack ?? [],
    next: PaintOptions = {
      ...opt,
      surf: undefined,
      captureMap: undefined,
      textureStack: [...stack, sc.id + '/' + l.id],
      depth: (opt.depth ?? 0) + 1,
      only: null,
      proof: true,
      capture3: undefined,
    };
  const node = opt.surf?.target === l.id ? opt.surf : undefined;
  const picture = channel && node?.images?.[channel];
  const image = sources[ref]?.img,
    object = sc.layers.find((q) => q.id === ref),
    scene = workingProject().scenes[ref];
  if (picture && node?.owner && stack.length < 4)
    paintPicture(canvas, picture, node.owner, sc, f, next, true);
  else if (a.src === 'Artwork' && original && stack.length < 4) {
    const [x, y, w, h] = l.surface?.box ?? boxFor(l, f, sc);
    g.save();
    g.scale(sz / Math.max(1, w), sz / Math.max(1, h));
    g.translate(-x, -y);
    paintObject(g, l, f, sc, next);
    g.restore();
  } else if (a.src === 'Image' && image) g.drawImage(image, 0, 0, sz, sz);
  else if (
    a.src === 'Layer' &&
    object &&
    object.id !== l.id &&
    stack.length < 4 &&
    !stack.includes(sc.id + '/' + object.id)
  ) {
    const [x, y, w, h] = boxFor(object, f, sc);
    g.save();
    g.scale(sz / Math.max(1, w), sz / Math.max(1, h));
    g.translate(-x, -y);
    paintSkinned(g, object, f, sc, next);
    g.restore();
  } else if (a.src === 'Composition' && scene && scene.id !== sc.id && stack.length < 4)
    renderScene(canvas, scene, mod(Math.floor((f * scene.fps) / sc.fps), scene.n), next);
  else if (a.src === 'Color' || ['Layer', 'Composition', 'Image'].includes(a.src)) {
    g.fillStyle = a.color;
    g.fillRect(0, 0, sz, sz);
  } else if (a.src !== 'Artwork') g.drawImage(tile(a, sz), 0, 0);
  if (a.paint?.some((d) => d.tip === 'Erase')) {
    const overlay = makeCanvas(sz, sz),
      context = overlay.getContext('2d')!;
    for (const d of a.paint) stamp(context, d);
    g.drawImage(overlay, 0, 0);
    overlay.width = 1;
  } else for (const d of a.paint ?? []) stamp(g, d);
  if ((a.contrast ?? 100) !== 100 || a.brightness) {
    const image = g.getImageData(0, 0, sz, sz),
      p = image.data;
    const k = (a.contrast ?? 100) * 0.01,
      offset = (a.brightness ?? 0) * 2.55 + 127.5 * (1 - k);
    for (let i = 0; i < p.length; i += 4) {
      p[i] = p[i] * k + offset;
      p[i + 1] = p[i + 1] * k + offset;
      p[i + 2] = p[i + 2] * k + offset;
    }
    g.putImageData(image, 0, 0);
  }
  return canvas;
}
const unit = { mt_scale: 100, mt_turn: 0, mt_u: 0, mt_v: 0 };
export function mapping(a: TextureSource, b: Pick<Binding, 'origin'> = {}, v: Values = unit) {
  const r = (-(a.angle + v.mt_turn) * Math.PI) / 180,
    s = 10000 / (Math.max(0.01, a.scale) * Math.max(0.01, v.mt_scale));
  const x = Math.cos(r) * s,
    y = Math.sin(r) * s,
    o = b.origin === 'Top left' ? 0 : 0.5;
  const u = (a.u + v.mt_u) * 0.01 + o,
    vv = (a.v + v.mt_v) * 0.01 + o;
  const m = a.flipX ? -1 : 1,
    n = ((a.flipY ? -1 : 1) * 100) / (a.stretch ?? 100);
  return {
    x: x * m,
    y: y * m,
    c: y * n,
    d: x * n,
    a: o - u * x * m + vv * y * m,
    b: o - u * y * n - vv * x * n,
    mode: a.tiling,
  };
}
export function wrap(value: number, mode: MapLayer['tiling']) {
  if (mode === 'Clamp') return clamp(value, 0, 0.999999);
  const t = value - Math.floor(value);
  return mode === 'Mirror' && Math.floor(value) & 1 ? 1 - t : t;
}
export function mapUV([u, v]: Point, m: ReturnType<typeof mapping>): Point {
  return [wrap(u * m.x - v * m.y + m.a, m.mode), wrap(u * m.c + v * m.d + m.b, m.mode)];
}
export function sampler(
  id: MapID,
  m: Material,
  b: Binding,
  values: Values,
  l: Layer,
  sc: Scene,
  f: number,
  opt: PaintOptions
) {
  const a = m.maps[id];
  const node = opt.surf?.target === l.id && !!opt.surf.images?.[id];
  if (!a.enabled && !node) return;
  const strength = node ? 1 : clamp(a.strength * 0.01, 0, 1),
    art = a.src === 'Artwork' && !node,
    constant = a.src === 'Color' && !node;
  const color = rgb(a.color);
  const o = [...color, strength],
    s = m.size;
  if (
    !a.paint?.length &&
    !a.mask?.enabled &&
    !a.hidden &&
    !a.brightness &&
    (a.contrast ?? 100) === 100 &&
    !a.layers?.some((t) => t.enabled && t.strength) &&
    (constant || art)
  )
    return art ? undefined : () => o;
  const tile = texture(id, m, l, sc, f, opt),
    d = tile.getContext('2d')!.getImageData(0, 0, s, s).data;
  tile.width = 1;
  const tr = mapping(a, b, values),
    smooth = m.smooth,
    // Classic maps keep their sampling convention. On the new stacks, filter
    // at texel centers, weighting by coverage so soft masks have no dark rim.
    composite = !!(a.layers?.length || a.mask?.enabled);
  const repeat = tr.mode === 'Repeat';
  return (u: number, v: number) => {
    const xx = wrap(u * tr.x - v * tr.y + tr.a, tr.mode) * s,
      yy = wrap(u * tr.c + v * tr.d + tr.b, tr.mode) * s;
    if (smooth && composite) {
      filtered(o, 0, d, s, xx - 0.5, yy - 0.5, repeat);
      o[3] *= strength / 255;
      return o;
    }
    const x = Math.min(s - 1, xx | 0),
      y = Math.min(s - 1, yy | 0),
      i = (y * s + x) * 4;
    if (smooth) {
      const j = x === s - 1 ? (tr.mode === 'Repeat' ? i - 4 * x : i) : i + 4,
        k = y === s - 1 ? (tr.mode === 'Repeat' ? i - s * y * 4 : i) : i + s * 4,
        z = k + j - i;
      const fx = xx - x,
        fy = yy - y;
      for (let c = 0; c < 4; c++) o[c] = mix(mix(d[i + c], d[j + c], fx), mix(d[k + c], d[z + c], fx), fy);
    } else {
      o[0] = d[i];
      o[1] = d[i + 1];
      o[2] = d[i + 2];
      o[3] = d[i + 3];
    }
    o[3] = (o[3] * strength) / 255;
    return o;
  };
}
function filtered(
  out: number[] | Uint8ClampedArray,
  o: number,
  input: Uint8ClampedArray,
  size: number,
  xx: number,
  yy: number,
  repeat: boolean
) {
  const x = Math.floor(xx),
    y = Math.floor(yy),
    left = repeat ? mod(x, size) : clamp(x, 0, size - 1),
    top = repeat ? mod(y, size) : clamp(y, 0, size - 1),
    start = 4 * (top * size + left),
    right = repeat ? mod(x + 1, size) : clamp(x + 1, 0, size - 1),
    bottom = repeat ? mod(y + 1, size) : clamp(y + 1, 0, size - 1),
    p = 4 * (top * size + right),
    q = 4 * (bottom * size + left),
    r = 4 * (bottom * size + right),
    sx = xx - x,
    sy = yy - y;
  const w0 = input[start + 3] * (1 - sx) * (1 - sy),
    w1 = input[p + 3] * sx * (1 - sy),
    w2 = input[q + 3] * (1 - sx) * sy,
    w3 = input[r + 3] * sx * sy;
  const alpha = w0 + w1 + w2 + w3;
  out[o + 3] = alpha;
  for (let c = 0; c < 3; c++)
    out[o + c] = alpha
      ? (w0 * input[start + c] + w1 * input[p + c] + w2 * input[q + c] + w3 * input[r + c]) / alpha
      : 0;
}
/** A drag is in the display's UV coordinates. Offsets live in the parent
 * domain: a small patch rotated 90 degrees should still follow the pointer. */
export function localOffset([dx, dy]: Point, parent: ReturnType<typeof mapping>): Point {
  return [dx * parent.x - dy * parent.y, dx * parent.c + dy * parent.d];
}
/** Apply an extra UV transform to a single coat before compositing, or to a
 * tile for the map proof. Identity never incurs a resampling pass. */
export function transformTile(
  canvas: HTMLCanvasElement,
  a: TextureSource,
  smooth: boolean,
  b?: Pick<Binding, 'origin'>,
  values?: Values,
  normal = false
) {
  const tr = mapping(a, b, values),
    size = canvas.width;
  if (tr.x === 1 && tr.y === 0 && tr.c === 0 && tr.d === 1 && !tr.a && !tr.b) return canvas;
  const g = canvas.getContext('2d')!,
    input = g.getImageData(0, 0, size, size).data,
    image = g.createImageData(size, size),
    out = image.data;
  const angle = ((a.angle + (values?.mt_turn ?? 0)) * Math.PI) / 180,
    co = Math.cos(angle),
    sn = Math.sin(angle),
    mirror = tr.mode === 'Mirror';
  const tangent = normal && (angle || a.flipX || a.flipY || mirror);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size,
        v = (j + 0.5) / size,
        tx = u * tr.x - v * tr.y + tr.a,
        ty = u * tr.c + v * tr.d + tr.b,
        xx = wrap(tx, tr.mode) * size,
        yy = wrap(ty, tr.mode) * size,
        o = 4 * (j * size + i);
      if (smooth) filtered(out, o, input, size, xx - 0.5, yy - 0.5, tr.mode === 'Repeat');
      else {
        const start = 4 * (Math.min(size - 1, yy | 0) * size + Math.min(size - 1, xx | 0));
        for (let c = 0; c < 4; c++) out[o + c] = input[start + c];
      }
      // Normal maps are directions, not just colors. Reorient the local XY
      // components with this layer before compositing in the channel domain.
      if (tangent && out[o + 3]) {
        const x = (out[o] - 128) * (a.flipX ? -1 : 1) * (mirror && Math.floor(tx) & 1 ? -1 : 1),
          y = (128 - out[o + 1]) * (a.flipY ? -1 : 1) * (mirror && Math.floor(ty) & 1 ? -1 : 1);
        out[o] = 128 + x * co - y * sn;
        out[o + 1] = 128 - x * sn - y * co;
      }
    }
  g.putImageData(image, 0, 0);
  return canvas;
}
export function maskWeight(mask: LayerMask, r: number, g: number, b: number, a: number) {
  const channel =
    mask.mode === 'Alpha'
      ? 255
      : mask.mode === 'Red'
        ? r
        : mask.mode === 'Blue'
          ? b
          : mask.mode === 'Green'
            ? g
            : r * 0.2126 + g * 0.7152 + b * 0.0722;
  const weight = (channel * a) / 65025;
  return mask.enabled ? mix(1, mask.invert ? 1 - weight : weight, mask.strength * 0.01) : 1;
}
function applyMask(
  canvas: HTMLCanvasElement,
  mask: LayerMask | undefined,
  smooth: boolean,
  l: Layer,
  sc: Scene,
  f: number,
  opt: PaintOptions
) {
  if (!mask?.enabled || !mask.strength) return;
  const size = canvas.width;
  const tile = transformTile(sourceTile(mask, l, sc, f, opt, size), mask, smooth);
  const context = canvas.getContext('2d')!,
    out = context.getImageData(0, 0, size, size),
    alpha = tile.getContext('2d')!.getImageData(0, 0, size, size).data;
  const pixels = out.data;
  for (let i = 0; i < pixels.length; i += 4)
    pixels[i + 3] *= maskWeight(mask, alpha[i], alpha[i + 1], alpha[i + 2], alpha[i + 3]);
  context.putImageData(out, 0, 0);
  tile.width = 1;
}
/** The composited tile is the single source of truth for sampling, inspector
 * thumbnails, PNG output, node materials, and the lit-card pass bundle. */
export function texture(
  id: MapID,
  m: Material,
  l: Layer,
  sc: Scene,
  f: number,
  opt: PaintOptions = {},
  sampleSize = m.size,
  showArtwork = false
) {
  const a = m.maps[id],
    layers = a.layers?.filter((t) => t.enabled && t.strength) ?? [];
  const original =
    id === 'base' &&
    (showArtwork ||
      !!a.brightness ||
      (a.contrast ?? 100) !== 100 ||
      layers.some((t) => t.blend !== 'Normal' || t.clip));
  const result = a.hidden
    ? makeCanvas(sampleSize, sampleSize)
    : sourceTile(a, l, sc, f, opt, sampleSize, id, original);
  if (!a.hidden) applyMask(result, a.mask, m.smooth, l, sc, f, opt);
  if (!layers.length) return result;
  const g = result.getContext('2d', { willReadFrequently: true })!;
  for (const t of layers) {
    const top = sourceTile(t, l, sc, f, opt, sampleSize);
    applyMask(top, t.mask, m.smooth, l, sc, f, opt);
    transformTile(top, t, m.smooth, undefined, undefined, id === 'normal');
    // Preserve coverage, including partially transparent pixels: multiplying
    // source alpha by backdrop alpha and drawing source-over grows the edges.
    g.globalAlpha = t.strength * 0.01;
    const clip = t.clip && t.blend !== 'Erase';
    if (clip && t.blend !== 'Normal') {
      const base = g.getImageData(0, 0, sampleSize, sampleSize);
      const alpha = new Uint8ClampedArray(sampleSize * sampleSize);
      for (let i = 3; i < base.data.length; i += 4) {
        alpha[i >> 2] = base.data[i];
        base.data[i] = 255;
      }
      g.putImageData(base, 0, 0);
      g.globalCompositeOperation = blends[t.blend];
      g.drawImage(top, 0, 0);
      const composed = g.getImageData(0, 0, sampleSize, sampleSize);
      for (let i = 3; i < composed.data.length; i += 4) composed.data[i] = alpha[i >> 2];
      g.putImageData(composed, 0, 0);
    } else {
      g.globalCompositeOperation = clip ? 'source-atop' : blends[t.blend];
      g.drawImage(top, 0, 0);
    }
    top.width = 1;
  }
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  return result;
}
