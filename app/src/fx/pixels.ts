import { clamp, mix, mod } from '@/model/math';
import type { Settings } from '@/reel/types';
import type { LensKind } from './catalog';

type Pixels = Uint8ClampedArray;
const rad = Math.PI / 180;
const unit = (v: number) => clamp(v, 0, 1);
function color(h: number, s: number, l: number) {
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - a * clamp(Math.min(k - 3, 9 - k), -1, 1));
  });
}
function luma(p: Pixels, i: number) {
  return 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
}

// Inputs/outputs use straight RGBA like ImageData, interpolation and fades
// are in associated color. RGB hidden under zero alpha cannot bleed into ink.
function read(
  src: Pixels,
  w: number,
  h: number,
  out: Pixels,
  i: number,
  x: number,
  y: number,
  average: boolean
) {
  x = clamp(x, 0, w - 1);
  y = clamp(y, 0, h - 1);
  const u = Math.floor(x),
    v = Math.floor(y),
    dx = x - u,
    dy = y - v;
  const a = 4 * (u + v * w),
    b = a + (u + 1 < w ? 4 : 0),
    c = a + (v + 1 < h ? w * 4 : 0),
    d = c + b - a;
  const wa = (1 - dx) * (1 - dy) * src[a + 3],
    wb = dx * (1 - dy) * src[b + 3],
    wc = (1 - dx) * dy * src[c + 3],
    wd = dx * dy * src[d + 3];
  const w0 = average ? out[i + 3] : 0,
    opacity = wa + wb + wc + wd + w0;
  if (opacity < 0.5) {
    out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0;
    return;
  }
  for (let j = 0; j < 3; j++)
    out[i + j] =
      (out[i + j] * w0 + src[a + j] * wa + src[b + j] * wb + src[c + j] * wc + src[d + j] * wd) / opacity;
  out[i + 3] = average ? opacity * 0.5 : opacity;
}
function crossfade(data: Pixels, before: Pixels, t: number) {
  for (let i = 0; i < data.length; i += 4) {
    const dry = before[i + 3] * (1 - t),
      wet = data[i + 3] * t,
      a = dry + wet;
    if (!a) continue;
    for (let j = 0; j < 3; j++) data[i + j] = (before[i + j] * dry + data[i + j] * wet) / a;
    data[i + 3] = a;
  }
}
function screen(data: Pixels, i: number, r: number, g: number, b: number) {
  const a = data[i + 3] / 255,
    l = unit(Math.max(r, g, b)),
    opacity = a + (1 - a) * l;
  if (!l || opacity < 1 / 510) return;
  data[i] = (data[i] * a * (1 - unit(r)) + 255 * unit(r)) / opacity;
  data[i + 1] = (data[i + 1] * a * (1 - unit(g)) + 255 * unit(g)) / opacity;
  data[i + 2] = (data[i + 2] * a * (1 - unit(b)) + 255 * unit(b)) / opacity;
  data[i + 3] = opacity * 255;
}

// A binary cascade doubles the effective sample count each pass. The zoom
// transform composes multiplicatively and the directional offsets add. Even
// long streaks use at most two working surfaces and eight passes.
function trails(
  input: Pixels,
  w: number,
  h: number,
  length: number,
  angle: number,
  cx: number,
  cy: number,
  zoom: boolean
) {
  if (!length) return;
  const distance = zoom ? length * Math.max(w, h) : length;
  const stages = clamp(Math.ceil(Math.log2(distance + 1)), 1, 8),
    divisor = (1 << stages) - 1;
  const dx = ((Math.cos(angle) * length) / divisor) * 0.5,
    dy = ((Math.sin(angle) * length) / divisor) * 0.5;
  let src = input,
    out: Pixels = new Uint8ClampedArray(input.length);
  for (let step = 1; step <= divisor; step *= 2) {
    const z = zoom ? 1 - (1 - length) ** (step / divisor) : 0;
    if (zoom) out.set(src);
    for (let y = 0, i = 0; y < h; y++) {
      const py = zoom ? mix(y, cy, z) : y + dy * step;
      for (let x = 0; x < w; x++, i += 4) {
        if (!zoom) read(src, w, h, out, i, x - dx * step, y - dy * step, false);
        read(src, w, h, out, i, zoom ? mix(x, cx, z) : x + dx * step, py, true);
      }
    }
    const tmp = src;
    src = out;
    out = tmp;
  }
  if (src !== input) input.set(src);
}
// Bilinear sample in associated alpha: writes [r*a, g*a, b*a, a] with a
// in 0..255, coordinates clamped to the edge (like read()).
function samplePremult(src: Pixels, w: number, h: number, x: number, y: number, out: Float32Array) {
  x = clamp(x, 0, w - 1);
  y = clamp(y, 0, h - 1);
  const u = Math.floor(x),
    v = Math.floor(y),
    dx = x - u,
    dy = y - v;
  const a = 4 * (u + v * w),
    b = a + (u + 1 < w ? 4 : 0),
    c = a + (v + 1 < h ? w * 4 : 0),
    d = c + b - a;
  let r = 0,
    g = 0,
    bl = 0,
    al = 0;
  const wa = (1 - dx) * (1 - dy),
    wb = dx * (1 - dy),
    wc = (1 - dx) * dy,
    wd = dx * dy;
  if (wa) {
    const alpha = src[a + 3] * wa;
    r += src[a] * alpha;
    g += src[a + 1] * alpha;
    bl += src[a + 2] * alpha;
    al += alpha;
  }
  if (wb) {
    const alpha = src[b + 3] * wb;
    r += src[b] * alpha;
    g += src[b + 1] * alpha;
    bl += src[b + 2] * alpha;
    al += alpha;
  }
  if (wc) {
    const alpha = src[c + 3] * wc;
    r += src[c] * alpha;
    g += src[c + 1] * alpha;
    bl += src[c + 2] * alpha;
    al += alpha;
  }
  if (wd) {
    const alpha = src[d + 3] * wd;
    r += src[d] * alpha;
    g += src[d + 1] * alpha;
    bl += src[d + 2] * alpha;
    al += alpha;
  }
  out[0] = r;
  out[1] = g;
  out[2] = bl;
  out[3] = al;
}
/** Weighted-tap streak blur: directional blur samples along a line,
 * zoom blur along the ray toward the centre. Falloff (0..100) shapes
 * the tap weights — 0 is the old uniform box streak with hard ends,
 * 50 a triangular taper, 100 a stronger gaussian-like falloff — so
 * streaks fade out instead of ending in a clipped edge. Sampling is
 * in associated alpha, so hidden RGB never bleeds into the streak. */
function streakBlur(
  input: Pixels,
  w: number,
  h: number,
  length: number,
  angle: number,
  cx: number,
  cy: number,
  zoom: boolean,
  falloff: number
) {
  if (!length) return;
  const exp = clamp(falloff, 0, 100) / 50,
    distance = zoom ? length * Math.max(w, h) : length,
    taps = Math.max(3, Math.min(21, Math.round(Math.abs(distance) * 0.75))),
    src: Pixels = new Uint8ClampedArray(input),
    cos = Math.cos(angle),
    sin = Math.sin(angle),
    base = 1 - clamp(length, 0, 0.95),
    sample = new Float32Array(4);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0,
        wsum = 0;
      for (let j = 0; j < taps; j++) {
        const u = -1 + (2 * j) / (taps - 1);
        let sx: number, sy: number, wt: number;
        if (zoom) {
          const f = (u + 1) / 2,
            s = Math.pow(base, f);
          sx = cx + (x - cx) * s;
          sy = cy + (y - cy) * s;
          wt = exp ? Math.pow(1 - f, exp) : 1;
        } else {
          sx = x + cos * length * 0.5 * u;
          sy = y + sin * length * 0.5 * u;
          wt = exp ? Math.pow(Math.max(0, 1 - Math.abs(u)), exp) : 1;
        }
        samplePremult(src, w, h, sx, sy, sample);
        r += sample[0] * wt;
        g += sample[1] * wt;
        b += sample[2] * wt;
        a += sample[3] * wt;
        wsum += wt;
      }
      if (a < 0.5 * wsum) {
        input[i] = input[i + 1] = input[i + 2] = input[i + 3] = 0;
        continue;
      }
      input[i] = r / a;
      input[i + 1] = g / a;
      input[i + 2] = b / a;
      input[i + 3] = a / wsum;
    }
  }
}
/** Separable box blur over associated-alpha float pixels, edges
 * replicated. One interchange direction per call set. */
function boxBlurF(src: Float32Array, dst: Float32Array, w: number, h: number, rb: number, horizontal: boolean) {
  const span = 2 * rb + 1;
  if (horizontal) {
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let ch = 0; ch < 4; ch++) {
        let acc = 0;
        for (let k = -rb; k <= rb; k++) acc += src[row + clamp(k, 0, w - 1) * 4 + ch];
        for (let x = 0; x < w; x++) {
          dst[row + x * 4 + ch] = acc / span;
          acc += src[row + clamp(x + rb + 1, 0, w - 1) * 4 + ch] - src[row + clamp(x - rb, 0, w - 1) * 4 + ch];
        }
      }
    }
  } else {
    for (let x = 0; x < w; x++) {
      for (let ch = 0; ch < 4; ch++) {
        let acc = 0;
        for (let k = -rb; k <= rb; k++) acc += src[(clamp(k, 0, h - 1) * w + x) * 4 + ch];
        for (let y = 0; y < h; y++) {
          dst[(y * w + x) * 4 + ch] = acc / span;
          acc +=
            src[(clamp(y + rb + 1, 0, h - 1) * w + x) * 4 + ch] - src[(clamp(y - rb, 0, h - 1) * w + x) * 4 + ch];
        }
      }
    }
  }
}
/** Gaussian blur approximating a bell kernel with three box passes
 * (σ ≈ radius). Works in associated alpha; pixels whose blurred alpha
 * falls under half a unit become fully transparent. */
export function gaussianBlur(
  data: Pixels,
  w: number,
  h: number,
  radius: number,
  stretch = 0,
  passes = 3
) {
  const r = Math.round(radius);
  if (r < 1 || !w || !h) return;
  // More box passes approximate the bell more closely; shrink the box so
  // the total variance (and therefore the visible blur) stays constant.
  const rb = clamp(Math.round(r * 0.58 * Math.sqrt(3 / passes)), 1, 64),
    // Stretch (-90..90%) widens the kernel one way and narrows it the
    // other, giving an elliptical blur; 0 is the round gaussian.
    st = clamp(stretch, -90, 90) / 100,
    rbX = clamp(Math.round(rb * (1 + st)), 0, 96),
    rbY = clamp(Math.round(rb * (1 - st)), 0, 96);
  let cur = new Float32Array(data.length),
    nxt = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    cur[i] = data[i] * a;
    cur[i + 1] = data[i + 1] * a;
    cur[i + 2] = data[i + 2] * a;
    cur[i + 3] = a;
  }
  for (let pass = 0; pass < passes; pass++) {
    boxBlurF(cur, nxt, w, h, rbX, true);
    boxBlurF(nxt, cur, w, h, rbY, false);
  }
  for (let i = 0; i < data.length; i += 4) {
    const a = cur[i + 3];
    if (a < 0.5) {
      data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
      continue;
    }
    data[i] = cur[i] / a;
    data[i + 1] = cur[i + 1] / a;
    data[i + 2] = cur[i + 2] / a;
    data[i + 3] = a;
  }
}
/** Frosted glass for pictures: gaussian-blur what is behind the pane,
 * lift its saturation, milk it toward a pale tint, then light the
 * inner edges with a bevel relief so the pane reads as thick glass. */
function frostGlass(data: Pixels, w: number, h: number, v: Settings, scale: number) {
  gaussianBlur(data, w, h, v.radius * scale, 0, 5);
  const tint = color(v.glassHue, v.glassSat / 100, v.glassLight / 100),
    milkT = clamp(v.milk, 0, 100) / 100,
    satF = 1 + clamp(v.saturation, -100, 100) / 100;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const lum = luma(data, i);
    for (let j = 0; j < 3; j++) data[i + j] = mix(mix(data[i + j], lum + (data[i + j] - lum) * satF, 1), tint[j], milkT);
  }
  if (v.edge > 0)
    relief(data, w, h, { width: 6, depth: clamp(v.edge * 2.2, 0, 200), angle: v.angle ?? 45, gloss: 70, feather: 0 }, scale, true, []);
}
/** Picture tools that sample the composite *behind* the layer (a CSS
 * backdrop-filter) instead of the layer's own pixels. `applyBackdrop`
 * refracts the backdrop through the shape's alpha. In single-buffer
 * contexts (rack modules, thumbnails) the backdrop is the buffer itself,
 * so the effect degrades to processing the shape's own picture. */
export const backdropKinds = [
  'avFrostGlass',
  'avBackdropBlur',
  'avBackdropSoften',
  'avGlassPane',
  'avBackdropTint',
  'avBackdropPixel',
  'avBackdropMono',
  'avBackdropWave',
  'avBackdropSharpen',
] as const;
export type BackdropKind = (typeof backdropKinds)[number];
export const isBackdropKind = (k: string): k is BackdropKind =>
  (backdropKinds as readonly string[]).includes(k);
/** Sliding-window minimum of one line over [x - r, x + r] (edges clamped):
 * the 1D erosion step behind strokeBand. */
function erodeLine(vals: ArrayLike<number>, r: number): number[] {
  const n = vals.length,
    out = new Array<number>(n),
    dq = new Array<number>(n);
  let lo = 0,
    hi = 0,
    added = -1;
  for (let x = 0; x < n; x++) {
    const right = Math.min(n - 1, x + r);
    while (added < right) {
      added++;
      while (hi > lo && vals[dq[hi - 1]!]! >= vals[added]!) hi--;
      dq[hi++] = added;
    }
    while (dq[lo]! < x - r) lo++;
    out[x] = vals[dq[lo]!];
  }
  return out;
}
/** The stroke band of a silhouette: every pixel within `radius` px of the
 * alpha edge, as an alpha-only buffer (255 in the band, scaled by the edge
 * coverage, 0 in the interior). A canvas stroke is centred on the path, so
 * the painted stroke spans the full stroke width inward from the silhouette
 * edge the stroke itself creates — eroding the alpha by the stroke width
 * isolates exactly the pixels the stroke colour owns. */
function strokeBand(shape: Pixels, w: number, h: number, radius: number): Pixels {
  const r = Math.max(1, Math.round(radius)),
    tmp = new Float32Array(w * h),
    line = new Float32Array(Math.max(w, h)),
    band = new Uint8ClampedArray(shape.length);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) line[x] = shape[(o + x) * 4 + 3];
    tmp.set(erodeLine(line.subarray(0, w), r), o);
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) line[y] = tmp[y * w + x];
    const m = erodeLine(line.subarray(0, h), r);
    for (let y = 0; y < h; y++) {
      const p = y * w + x;
      band[p * 4 + 3] = Math.max(0, shape[p * 4 + 3] - m[y]!);
    }
  }
  return band;
}
/** Composite a treated backdrop under the layer's own pixels — the CSS
 * `backdrop-filter` model: filter the backdrop, then paint the layer over
 * it. `filtered` is the treated backdrop (already edge-faded by
 * fadeTreatment where applicable); this is the only place treatment and
 * shape meet.
 *
 * Fill mix crossfades the colour between the layer standing over the
 * treatment (100, the plain CSS composite) and the pure treatment (0);
 * the default 0 makes the shape a window of treated backdrop, which is
 * the background-blur look. The alpha is always the
 * layer-over-treatment silhouette alpha: where no backdrop stands behind
 * the shape there is no treatment alpha to show, so the layer's own
 * pixels are left exactly as drawn — the effect can soften what shows
 * through the layer, never make the layer itself transparent.
 *
 * The stroke band (`band`, scaled by `strokeKeep`) is exempt from Fill
 * mix: there the layer always stands over the treatment, so the object's
 * own outline stays exactly as drawn while its fill shows the treated
 * backdrop. Backdrop effects refract what is behind the object; they do
 * not redraw the object. */
function compositeBackdrop(
  filtered: Pixels,
  shape: Pixels,
  fillMix = 0,
  band?: Pixels,
  strokeKeep = 1
): Pixels {
  const f = clamp(fillMix, 0, 100) / 100,
    keep = band ? clamp(strokeKeep, 0, 100) / 100 : 0,
    out = new Uint8ClampedArray(filtered.length);
  for (let i = 0; i < filtered.length; i += 4) {
    const sa = shape[i + 3] / 255,
      fa = filtered[i + 3] / 255,
      ga = fa * sa, // treatment gated by the silhouette
      oa = sa + ga * (1 - sa); // layer-over-treatment alpha
    if (oa <= 0) continue;
    // In the stroke band the shape stands over the treatment whatever the
    // Fill mix, so the outline is never redrawn by the effect.
    const ff = band ? f + (1 - f) * keep * (band[i + 3] / 255) : f;
    for (let j = 0; j < 3; j++) {
      const gated = filtered[i + j] * ga, // premultiplied treatment
        over = shape[i + j] * sa + gated * (1 - sa); // CSS: layer over treatment
      // Pure treatment rescaled to the silhouette alpha, so the colour
      // crossfade cannot thin the layer where the backdrop is faint.
      out[i + j] = ga > 0 ? (ff * over + (1 - ff) * gated * (oa / ga)) / oa : over / oa;
    }
    out[i + 3] = oa * 255;
  }
  return out;
}
/** The shape's alpha blurred by `radius` px: a soft-edged version of the
 * silhouette, used as the falloff mask for blur-like backdrop effects. */
function featheredAlpha(shape: Pixels, w: number, h: number, radius: number): Pixels {
  const a = new Uint8ClampedArray(shape.length);
  for (let i = 3; i < shape.length; i += 4) a[i] = shape[i];
  if (radius > 0) gaussianBlur(a, w, h, radius, 0, 5);
  return a;
}
/** Fade a treated backdrop back toward the sharp original near the shape
 * edge, by a feathered silhouette mask. Only the treatment strength falls
 * off — the object's own alpha/silhouette is left exactly as drawn, so the
 * blurred background settles into the surrounding sharp backdrop while the
 * object edge stays crisp. */
function fadeTreatment(
  fx: Pixels,
  back: Pixels,
  shape: Pixels,
  w: number,
  h: number,
  radius: number
): Pixels {
  if (radius <= 0) return fx;
  const mask = featheredAlpha(shape, w, h, radius);
  for (let i = 0; i < fx.length; i += 4) {
    const f = mask[i + 3] / 255;
    if (f >= 1) continue;
    for (let j = 0; j < 4; j++) fx[i + j] = back[i + j] * (1 - f) + fx[i + j] * f;
  }
  return fx;
}
function backdropCopy(src: Pixels, w: number, h: number, radius: number, stretch = 0): Pixels {
  const c = new Uint8ClampedArray(src);
  if (radius > 0) gaussianBlur(c, w, h, radius, stretch, 5);
  return c;
}
function saturateBy(data: Pixels, pct: number) {
  const f = 1 + clamp(pct, -100, 100) / 100;
  if (f === 1) return;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const lum = luma(data, i);
    for (let j = 0; j < 3; j++) data[i + j] = lum + (data[i + j] - lum) * f;
  }
}
function hueRotate(data: Pixels, deg: number) {
  if (!deg) return;
  const a = deg * rad,
    c = Math.cos(a),
    s = Math.sin(a);
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    data[i] =
      r * (0.213 + c * 0.787 - s * 0.213) +
      g * (0.715 - c * 0.715 - s * 0.715) +
      b * (0.072 - c * 0.072 + s * 0.928);
    data[i + 1] =
      r * (0.213 - c * 0.213 + s * 0.143) +
      g * (0.715 + c * 0.285 + s * 0.14) +
      b * (0.072 - c * 0.072 - s * 0.283);
    data[i + 2] =
      r * (0.213 - c * 0.213 - s * 0.787) +
      g * (0.715 - c * 0.715 + s * 0.715) +
      b * (0.072 + c * 0.928 + s * 0.072);
  }
}
function glassPane(
  back: Pixels,
  shape: Pixels,
  w: number,
  h: number,
  v: Settings,
  scale: number,
  band?: Pixels,
  keep = 1
): Pixels {
  const fx = backdropCopy(back, w, h, v.radius * scale);
  saturateBy(fx, v.paneSat);
  const tint = color(v.paneHue, v.paneTintSat / 100, v.paneTintLight / 100),
    milkT = clamp(v.paneMilk, 0, 100) / 100;
  for (let i = 0; i < fx.length; i += 4) {
    if (!fx[i + 3]) continue;
    for (let j = 0; j < 3; j++) fx[i + j] = mix(fx[i + j], tint[j], milkT);
  }
  const edgeAmt = clamp(v.paneEdge, 0, 100) / 100;
  if (edgeAmt) {
    const alphaAt = (x: number, y: number) =>
      shape[(clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)) * 4 + 3];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const grad =
          (Math.abs(alphaAt(x + 1, y) - alphaAt(x - 1, y)) +
            Math.abs(alphaAt(x, y + 1) - alphaAt(x, y - 1))) /
          510;
        if (!grad) continue;
        const i = (y * w + x) * 4,
          boost = grad * edgeAmt * 110;
        for (let j = 0; j < 3; j++) fx[i + j] += boost;
      }
  }
  const fr = v.radius * scale * (clamp(v.edgeFade ?? 0, 0, 100) / 100);
  return compositeBackdrop(fadeTreatment(fx, back, shape, w, h, fr), shape, v.fillMix, band, keep);
}
/** Refract `back` (the composite beneath a layer) through `shape` (the
 * layer's own RGBA) with a backdrop picture tool. The result carries the
 * shape's alpha: outside the shape nothing shows. Neither input is mutated. */
export function applyBackdrop(
  kind: BackdropKind,
  back: Pixels,
  shape: Pixels,
  w: number,
  h: number,
  v: Settings,
  frame = 0,
  scale = 1
): Pixels {
  const fm = clamp(v.fillMix ?? 0, 0, 100),
    ef = clamp(v.edgeFade ?? 0, 0, 100) / 100,
    fadeR = (rPx: number) => (rPx > 0 && ef > 0 ? rPx * ef : 0);
  // The object's own stroke (centred on the silhouette edge, spanning the
  // layer's stroke width inward from it) is exempt from the treatment
  // unless Keep stroke is dialled down. `strokeWidth` rides along in the
  // settings from the compositor; single-buffer contexts leave it unset.
  const keep = clamp(v.strokeKeep ?? 100, 0, 100),
    band =
      keep > 0 && (v.strokeWidth ?? 0) > 0
        ? strokeBand(shape, w, h, v.strokeWidth * scale)
        : undefined;
  switch (kind) {
    case 'avFrostGlass': {
      const fx = new Uint8ClampedArray(back);
      frostGlass(fx, w, h, v, scale);
      return compositeBackdrop(fadeTreatment(fx, back, shape, w, h, fadeR(v.radius * scale)), shape, fm, band, keep);
    }
    case 'avBackdropBlur':
      return compositeBackdrop(
        fadeTreatment(
          backdropCopy(back, w, h, v.radius * scale, v.stretch),
          back,
          shape,
          w,
          h,
          fadeR(v.radius * scale)
        ),
        shape,
        fm,
        band,
        keep
      );
    case 'avBackdropSoften': {
      // Soft focus rather than a straight blur: mix the backdrop toward its
      // blurred self by `soften`, so detail survives at large radii instead
      // of flattening into mud, and fade the treatment out across a
      // feathered silhouette edge instead of ending it in a hard cut.
      const soft = backdropCopy(back, w, h, v.radius * scale, v.stretch),
        t = clamp(v.soften ?? 75, 0, 100) / 100,
        detail = clamp(v.softDetail ?? 0, 0, 100) / 100,
        fx = new Uint8ClampedArray(back.length);
      // Blend in associated alpha: straight blending would let RGB hidden
      // under transparent backdrop pixels bleed into the result. `detail`
      // adds back a share of the original-vs-blurred residual, so texture
      // can be retained even at full Soften.
      for (let i = 0; i < back.length; i += 4) {
        const ba = back[i + 3] / 255,
          sa = soft[i + 3] / 255,
          a = ba * (1 - t) + sa * t;
        for (let j = 0; j < 3; j++) {
          const bp = back[i + j] * ba,
            sp = soft[i + j] * sa;
          fx[i + j] = a > 0 ? (bp * (1 - t) + sp * t + (bp - sp) * detail) / a : 0;
        }
        fx[i + 3] = a * 255;
      }
      return compositeBackdrop(fadeTreatment(fx, back, shape, w, h, fadeR(v.radius * scale)), shape, fm, band, keep);
    }
    case 'avGlassPane':
      return glassPane(back, shape, w, h, v, scale, band, keep);
    case 'avBackdropTint': {
      const fx = backdropCopy(back, w, h, v.tintRadius * scale);
      saturateBy(fx, v.tintSaturation);
      hueRotate(fx, v.tintHueShift);
      const tint = color(v.washHue, v.washSat / 100, v.washLight / 100),
        t = clamp(v.amount, 0, 100) / 100;
      if (t)
        for (let i = 0; i < fx.length; i += 4) {
          if (!fx[i + 3]) continue;
          for (let j = 0; j < 3; j++) fx[i + j] = mix(fx[i + j], tint[j], t);
        }
      return compositeBackdrop(fx, shape, fm, band, keep);
    }
    case 'avBackdropPixel': {
      const src = backdropCopy(back, w, h, v.pixelSoften * scale),
        cell = Math.max(1, Math.round(v.cells * scale)),
        fx = new Uint8ClampedArray(src.length);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const sx = clamp(Math.floor(x / cell) * cell + (cell >> 1), 0, w - 1),
            sy = clamp(Math.floor(y / cell) * cell + (cell >> 1), 0, h - 1),
            s24 = (sy * w + sx) * 4,
            d = (y * w + x) * 4;
          fx[d] = src[s24];
          fx[d + 1] = src[s24 + 1];
          fx[d + 2] = src[s24 + 2];
          fx[d + 3] = src[s24 + 3];
        }
      return compositeBackdrop(fx, shape, fm, band, keep);
    }
    case 'avBackdropMono': {
      const fx = backdropCopy(back, w, h, v.monoRadius * scale),
        t = clamp(v.amount, 0, 100) / 100,
        cf = 1 + clamp(v.monoContrast, -100, 100) / 100;
      for (let i = 0; i < fx.length; i += 4) {
        if (!fx[i + 3]) continue;
        const g = clamp((luma(fx, i) - 127.5) * cf + 127.5, 0, 255);
        for (let j = 0; j < 3; j++) fx[i + j] = mix(fx[i + j], g, t);
      }
      return compositeBackdrop(fx, shape, fm, band, keep);
    }
    case 'avBackdropWave': {
      const src = backdropCopy(back, w, h, v.waveSoften * scale),
        fx = new Uint8ClampedArray(src.length),
        amp = clamp(v.amount, 0, 90) * scale,
        periodPx = Math.max(4, (clamp(v.wavePeriod, 5, 400) / 100) * h),
        t0 = frame * 0.02 * (v.waveFrequency / 100);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4,
            dx = Math.sin((y / periodPx) * Math.PI * 2 + t0) * amp,
            dy = Math.cos((x / periodPx) * Math.PI * 2 - t0 * 0.7) * amp * 0.6;
          // Plain displacement sampling (like warp): average=true would
          // accumulate into fx and halve its alpha every sample.
          read(src, w, h, fx, i, x + dx, y + dy, false);
        }
      return compositeBackdrop(fx, shape, fm, band, keep);
    }
    case 'avBackdropSharpen': {
      const soft = backdropCopy(back, w, h, v.bgDetail * scale),
        fx = new Uint8ClampedArray(back.length),
        t = clamp(v.amount, 0, 300) / 100;
      for (let i = 0; i < back.length; i++)
        fx[i] = i % 4 === 3 ? back[i] : back[i] + (back[i] - soft[i]) * t;
      return compositeBackdrop(fx, shape, fm, band, keep);
    }
  }
}
/** One-sided, associated-alpha trail behind the unmodified current silhouette. */
function smartSmear(input: Pixels, w: number, h: number, v: Settings, scale: number) {
  const angle = v.smearAngle * rad;
  let dx = (Math.cos(angle) * v.length + ((v.motionX ?? 0) * v.autoMotion) / 100) * scale;
  let dy = (Math.sin(angle) * v.length + ((v.motionY ?? 0) * v.autoMotion) / 100) * scale;
  const distance = Math.hypot(dx, dy);
  if (!distance || !v.trailOpacity) return;
  const limit = Math.min(1, (256 * scale) / distance);
  dx *= limit;
  dy *= limit;
  const original = new Uint8ClampedArray(input);
  const stages = clamp(Math.ceil(Math.log2(Math.hypot(dx, dy) + 1)), 1, 8);
  const divisor = (1 << stages) - 1;
  let src = input,
    out: Pixels = new Uint8ClampedArray(input.length);
  for (let step = 1; step <= divisor; step *= 2) {
    out.set(src);
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i += 4) {
        const sx = x + (dx * step) / divisor,
          sy = y + (dy * step) / divisor;
        if (sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1) out[i + 3] = src[i + 3] * 0.5;
        else read(src, w, h, out, i, sx, sy, true);
      }
    const tmp = src;
    src = out;
    out = tmp;
  }
  const strength = clamp(v.trailOpacity / 100, 0, 1);
  for (let i = 0; i < input.length; i += 4) {
    const a = original[i + 3] / 255,
      b = (src[i + 3] / 255) * strength * (1 - a),
      sum = a + b;
    if (!sum) {
      input[i] = input[i + 1] = input[i + 2] = input[i + 3] = 0;
      continue;
    }
    for (let j = 0; j < 3; j++) input[i + j] = (original[i + j] * a + src[i + j] * b) / sum;
    input[i + 3] = 255 * sum;
  }
}

/** One-sided radial trail behind the unmodified silhouette: pixels streak
 * away from the centre (toward it with a negative distance), calm at the
 * middle and longest at the edges. Mirrors smartSmear's alpha composite. */
function radialSmear(input: Pixels, w: number, h: number, v: Settings, scale: number) {
  const len = v.length * scale;
  if (!len || !v.trailOpacity) return;
  const cx = (v.centerX * (w - 1)) / 100,
    cy = (v.centerY * (h - 1)) / 100,
    reach = Math.max(1, Math.hypot(w, h) / 2);
  const original = new Uint8ClampedArray(input);
  const stages = clamp(Math.ceil(Math.log2(Math.abs(len) + 1)), 1, 8);
  const divisor = (1 << stages) - 1;
  let src = input,
    out: Pixels = new Uint8ClampedArray(input.length);
  for (let step = 1; step <= divisor; step *= 2) {
    out.set(src);
    const f = step / divisor;
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i += 4) {
        const dx = x - cx,
          dy = y - cy,
          d = Math.hypot(dx, dy);
        if (!d) continue;
        const mag = (len * Math.min(1, d / reach) * f) / d;
        const sx = x - dx * mag,
          sy = y - dy * mag;
        if (sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1) out[i + 3] = src[i + 3] * 0.5;
        else read(src, w, h, out, i, sx, sy, true);
      }
    }
    const tmp = src;
    src = out;
    out = tmp;
  }
  const strength = clamp(v.trailOpacity / 100, 0, 1);
  for (let i = 0; i < input.length; i += 4) {
    const a = original[i + 3] / 255,
      b = (src[i + 3] / 255) * strength * (1 - a),
      sum = a + b;
    if (!sum) {
      input[i] = input[i + 1] = input[i + 2] = input[i + 3] = 0;
      continue;
    }
    for (let j = 0; j < 3; j++) input[i + j] = (original[i + j] * a + src[i + j] * b) / sum;
    input[i + 3] = 255 * sum;
  }
}

function rays(data: Pixels, w: number, h: number, v: Settings) {
  if (!v.intensity) return;
  const bright = new Uint8ClampedArray(data),
    threshold = v.bright / 100;
  for (let i = 0; i < data.length; i += 4) {
    const a = unit((luma(data, i) / 255 - threshold) / Math.max(0.1, 1 - threshold));
    bright[i + 3] *= a;
  }
  trails(bright, w, h, v.reach * 0.0094, 0, ((w - 1) * v.lightX) / 100, ((h - 1) * v.lightY) / 100, true);
  for (let i = 0; i < data.length; i += 4) {
    if (!bright[i + 3]) continue;
    const k = (v.intensity * 0.022 * bright[i + 3]) / 65025;
    screen(data, i, bright[i] * k, bright[i + 1] * k, bright[i + 2] * k);
  }
}
function flare(data: Pixels, w: number, h: number, v: Settings) {
  if (!v.intensity) return;
  const cx = ((w - 1) * v.lightX) / 100,
    cy = ((h - 1) * v.lightY) / 100,
    r = Math.max(1, Math.min(w, h) * 0.003 * v.bloom);
  const [a, b, c] = color(v.tintHue, 0.94, 0.69).map((n) => n / 255);
  const rx = ((w - 1) * 0.5 - cx) / r,
    ry = ((h - 1) * 0.5 - cy) / r;
  const power = v.intensity * 0.01,
    reflect = power * v.ghosts * 0.01;
  for (let y = 0, i = 0; y < h; y++) {
    const dy = (y - cy) / r,
      vertical = 1 + dy * dy * 3700;
    for (let x = 0; x < w; x++, i += 4) {
      const dx = (x - cx) / r,
        d = dx * dx + dy * dy;
      const sun = (power * 1.9) / (1 + 1100 * d),
        streak = 0.44 / (vertical + dx * dx * 1.9);
      const halo = Math.max(0, 1 - Math.abs(d - 0.62) * 21) * 0.089;
      const glow = power * (streak + halo + 1.06 / (1 + 38 * d));
      // Two soft colored aperture discs and a thin opposite-side halo.
      const a1 = (dx - 1.48 * rx) ** 2 + (dy - 1.48 * ry) ** 2,
        a2 = (dx - 2.32 * rx) ** 2 + (dy - 2.32 * ry) ** 2;
      const f1 = reflect * unit((0.024 - a1) * 220) * 0.38,
        f2 = reflect * (unit((0.116 - a2) * 70) * 0.16 + unit(1 - Math.abs(a2 - 0.11) * 105) * 0.18);
      if (glow + sun + f1 + f2 < 0.002) continue;
      screen(
        data,
        i,
        sun + glow * a + f1 * 0.5 + f2 * c,
        sun + glow * b + f1 + f2 * a,
        sun + glow * c + f1 * 0.82 + f2 * b
      );
    }
  }
}
function sharpen(data: Pixels, w: number, h: number, v: Settings, scale: number) {
  if (!v.amount) return;
  const src = new Uint8ClampedArray(data),
    r = Math.max(1, Math.round(v.detail * scale)),
    amount = v.amount * 0.01;
  for (let y = 0, i = 0; y < h; y++) {
    const up = 4 * w * Math.min(y, r),
      down = 4 * w * Math.min(h - 1 - y, r);
    for (let x = 0; x < w; x++, i += 4) {
      if (!src[i + 3]) continue;
      const a = i - up,
        b = i + down,
        c = i - 4 * Math.min(x, r),
        d = i + 4 * Math.min(w - 1 - x, r);
      const weight = src[a + 3] + src[b + 3] + src[c + 3] + src[d + 3];
      if (!weight) continue;
      for (let j = 0; j < 3; j++) {
        const avg =
          (src[a + j] * src[a + 3] +
            src[b + j] * src[b + 3] +
            src[c + j] * src[c + 3] +
            src[d + j] * src[d + 3]) /
          weight;
        const diff = src[i + j] - avg;
        data[i + j] += amount * Math.sign(diff) * Math.max(0, Math.abs(diff) - v.cutoff);
      }
    }
  }
}
// Two-pass distance to the silhouette. No loop grows with stroke width;
// the fractional seed preserves soft edge coverage at subpixel radii.
function outline(data: Pixels, w: number, h: number, radius: number, ink: number[]) {
  const dist = new Float32Array(w * h),
    d = Math.SQRT2,
    far = radius + 2;
  for (let y = 0, p = 0; y < h; y++)
    for (let x = 0; x < w; x++, p++) {
      const a = data[p * 4 + 3];
      let r = a ? 1 - a / 255 : far;
      if (x) r = Math.min(r, dist[p - 1] + 1);
      if (y) {
        r = Math.min(r, dist[p - w] + 1);
        if (x) r = Math.min(r, dist[p - w - 1] + d);
        if (x + 1 < w) r = Math.min(r, dist[p - w + 1] + d);
      }
      dist[p] = r;
    }
  for (let y = h - 1, p = w * h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--, p--) {
      let r = dist[p];
      if (x + 1 < w) r = Math.min(r, dist[p + 1] + 1);
      if (y + 1 < h) {
        r = Math.min(r, dist[p + w] + 1);
        if (x) r = Math.min(r, dist[p + w - 1] + d);
        if (x + 1 < w) r = Math.min(r, dist[p + w + 1] + d);
      }
      dist[p] = r;
      const i = p * 4,
        a = data[i + 3] / 255,
        b = Math.max(0, unit(radius + 1 - r) - a);
      if (!b) continue;
      for (let j = 0; j < 3; j++) data[i + j] = (data[i + j] * a + ink[j] * b) / (a + b);
      data[i + 3] = (a + b) * 255;
    }
}
function boxMatte(aIn: Uint8ClampedArray, w: number, h: number, r: number) {
  const a = aIn,
    b = new Uint8ClampedArray(w * h),
    span = 2 * r + 1;
  // Separable running sums on alpha, treating samples outside the image as air.
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) acc += a[y * w + x + r];
      if (x > r) acc -= a[y * w + x - r - 1];
      if (x >= 0) b[y * w + x] = acc / span;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h) acc += b[(y + r) * w + x];
      if (y > r) acc -= b[(y - r - 1) * w + x];
      if (y >= 0) a[y * w + x] = acc / span;
    }
  }
  return a;
}
/** Blurred alpha matte. Three smaller box passes approximate a gaussian
 * bell (σ matched to the old single box), so inner-shadow and bevel
 * feathers fall off smoothly instead of ending in a visible box edge. */
function matte(data: Pixels, w: number, h: number, r: number) {
  const a = new Uint8ClampedArray(w * h);
  for (let i = 0; i < a.length; i++) a[i] = data[i * 4 + 3];
  if (!r) return a;
  if (r < 2) return boxMatte(a, w, h, r);
  const rb = Math.max(1, Math.round(r * 0.58));
  return boxMatte(boxMatte(boxMatte(a, w, h, rb), w, h, rb), w, h, rb);
}
/** Dilate (spread > 0) or erode (spread < 0) an alpha matte by up to a
 * dozen 3x3 passes, treating samples outside the image as air. */
export function spreadMatte<T extends ArrayBufferLike>(aIn: Uint8ClampedArray<T>, w: number, h: number, spread: number) {
  const rounds = Math.min(12, Math.abs(Math.round(spread)));
  if (!rounds) return aIn;
  const grow = spread > 0;
  let cur: Uint8ClampedArray<T> = aIn;
  for (let i = 0; i < rounds; i++) {
    const next = new Uint8ClampedArray(w * h) as Uint8ClampedArray<T>;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = grow ? 0 : 255;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx,
              s = nx < 0 || ny < 0 || nx >= w || ny >= h ? 0 : cur[ny * w + nx];
            v = grow ? Math.max(v, s) : Math.min(v, s);
          }
        }
        next[y * w + x] = v;
      }
    }
    cur = next;
  }
  return cur;
}
function relief(
  data: Pixels,
  w: number,
  h: number,
  v: Settings,
  scale: number,
  bevel: boolean,
  ink: number[]
) {
  const distance = (bevel ? v.width : v.distance) * scale,
    angle = v.angle * rad;
  const r = Math.round(bevel ? distance * 0.52 : v.feather * scale);
  // Spread chokes (+) or erodes (−) the blurred matte before the shift,
  // tightening or loosening how far the shadow reaches into the shape.
  let a = matte(data, w, h, r);
  if (!bevel) a = spreadMatte(a, w, h, (v.spread || 0) * scale);
  let dx = Math.round(Math.cos(angle) * distance),
    dy = Math.round(Math.sin(angle) * distance);
  if (!dx && !dy && distance > 0) {
    if (Math.abs(Math.cos(angle)) > 0.707) dx = Math.sign(Math.cos(angle));
    else dy = Math.sign(Math.sin(angle));
  }
  const at = (x: number, y: number) => (x < 0 || x >= w || y < 0 || y >= h ? 0 : a[y * w + x]);
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      if (!data[i + 3]) continue;
      const s = at(x - dx, y - dy);
      if (bevel) {
        const light = ((at(x + dx, y + dy) - s) * v.depth) / 25500;
        for (let j = 0; j < 3; j++)
          data[i + j] =
            light < 0
              ? data[i + j] * Math.max(0, 1 + light * 0.82)
              : mix(data[i + j], 255, unit(light * v.gloss * 0.01));
      } else {
        const t = ((1 - s / 255) * v.opacity) / 100;
        for (let j = 0; j < 3; j++) data[i + j] = mix(data[i + j], ink[j], t);
      }
    }
}
function inkEdges(data: Pixels, w: number, h: number, v: Settings, scale: number, ink: number[]) {
  const r = Math.max(1, Math.round(v.weight * scale)),
    lum = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = (luma(data, i * 4) * data[i * 4 + 3]) / 255;
  const sensitivity = v.sensitivity / 100;
  const gradient = (a: number, b: number) =>
    Math.abs(lum[a] - lum[b]) + Math.abs(data[a * 4 + 3] - data[b * 4 + 3]);
  for (let y = 0, p = 0; y < h; y++)
    for (let x = 0; x < w; x++, p++) {
      const i = 4 * p;
      if (!data[i + 3]) continue;
      const contrast =
        gradient(p - Math.min(x, r), p + Math.min(r, w - x - 1)) +
        gradient(p - w * Math.min(y, r), p + w * Math.min(r, h - y - 1));
      const amount =
        (unit((contrast - 95 * (1 - sensitivity) ** 2) / (95 - 78 * sensitivity)) * v.amount) / 100;
      for (let j = 0; j < 3; j++) data[i + j] = mix(data[i + j], ink[j], amount);
    }
}
function print(data: Pixels, w: number, h: number, v: Settings, scale: number) {
  const cell = Math.max(1, v.cell * scale),
    a = Math.cos(v.angle * rad) / cell,
    b = Math.sin(v.angle * rad) / cell;
  const contrast = 1 + v.contrast / 100,
    original = v.chroma / 100;
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      if (!data[i + 3]) continue;
      const s = x * a + y * b,
        t = x * b - y * a,
        dist = Math.sqrt((s - Math.round(s)) ** 2 + (t - Math.round(t)) ** 2);
      const black = unit(0.5 + (0.5 - luma(data, i) / 255) * contrast);
      const dot = unit(0.5 + cell * (Math.sqrt(black) * (0.533 + 0.18 * black ** 3) - dist));
      for (let j = 0; j < 3; j++) {
        const c = data[i + j];
        data[i + j] = mix(mix(251, 13, dot), mix(0.6 * c + 102, 0.65 * c, dot), original);
      }
    }
}
const reflect = (v: number, n: number) => (n < 2 ? 0 : Math.abs(mod(v + n - 1, 2 * (n - 1)) - n + 1));
function warp(data: Pixels, w: number, h: number, k: LensKind, v: Settings) {
  if (v.strength === 0 || v.twist === 0) return;
  const src = new Uint8ClampedArray(data),
    cx = (v.centerX * (w - 1)) / 100,
    cy = (v.centerY * (h - 1)) / 100;
  const size = (Math.min(w, h) * (v.size ?? 100)) / 100,
    turn = (v.twist ?? 0) * rad,
    strength = (v.strength ?? 0) / 100;
  const section = (2 * Math.PI) / (v.sectors ?? 2),
    rotate = (v.rotate ?? 0) * rad,
    zoom = (v.zoom ?? 100) / 100;
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      const dx = x - cx,
        dy = y - cy,
        r = Math.sqrt(dx * dx + dy * dy);
      if (k === 'avKaleidoscope') {
        const angle =
          Math.abs(mod(Math.atan2(dy, dx) - rotate + 0.5 * section, section) - 0.5 * section) + rotate;
        read(
          src,
          w,
          h,
          data,
          i,
          reflect(cx + (r * Math.cos(angle)) / zoom, w),
          reflect(cy + (r * Math.sin(angle)) / zoom, h),
          false
        );
      } else if (r < size) {
        const falloff = (1 - r / size) ** 2;
        if (k === 'avBulge') {
          const z = 1 - strength * (strength < 0 ? 2.5 : 1) * falloff;
          read(src, w, h, data, i, cx + dx * z, cy + dy * z, false);
        } else {
          const a = turn * falloff,
            c = Math.cos(a),
            s = Math.sin(a);
          read(src, w, h, data, i, cx + dx * c + dy * s, cy + dy * c - dx * s, false);
        }
      }
    }
}
function raster(data: Pixels, w: number, h: number, v: Settings, frame: number, scale: number) {
  const pitch = Math.max(1e-3, v.pitch * scale),
    duty = v.duty / 100;
  // Area-average the periodic pattern over the pixel to avoid moiré in proxies.
  const area = (t: number) => Math.floor(t) * duty + Math.min(duty, t - Math.floor(t));
  for (let y = 0, i = 0; y < h; y++) {
    const pos = y / pitch - (frame * v.roll) / 100;
    const g = 1 - v.amount * 0.01 * unit((area(pos + 1 / pitch) - area(pos)) * pitch);
    for (let x = 0; x < w; x++, i += 4) for (let j = 0; j < 3; j++) data[i + j] *= g;
  }
}
function glitch(data: Pixels, w: number, h: number, v: Settings, frame: number, scale: number) {
  if (!v.amount) return;
  const src = new Uint8ClampedArray(data),
    phase = Math.floor(frame / v.hold);
  for (let y = 0; y < h; y++) {
    let seed =
      Math.imul(phase + 843, 413053) ^
      Math.imul(v.seed + 1, 109903) ^
      Math.imul(1 + Math.floor((y * v.bands) / h), 1013904223);
    function next() {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    }
    if (next() * 100 > v.chance) continue;
    const dx = Math.round(v.amount * scale * (next() * 2 - 1)),
      diff = Math.round(v.split * scale * (0.3 + next())),
      row = y * w;
    for (let x = 0; x < w; x++) {
      const p = x + dx,
        i = (row + x) * 4,
        q = (row + mod(p, w)) * 4,
        r = (row + mod(p + diff, w)) * 4,
        b = (row + mod(p - diff, w)) * 4;
      data[i] = src[r + 3] ? src[r] : 0;
      data[i + 1] = src[q + 1];
      data[i + 2] = src[b + 3] ? src[b + 2] : 0;
      data[i + 3] = src[q + 3];
    }
  }
}
/** Same CPU kernels for the canvas, video racks, image sockets and output.
 * Scene-space distances track proxy density; percentages are dimensionless. */
export function processLens(
  data: Pixels,
  w: number,
  h: number,
  k: LensKind,
  v: Settings,
  frame: number,
  scale: number
) {
  if (!w || !h || !v.mix) return;
  // Synchronous ownership (node-plan 1B): the kernels below are the result.
  // `data` is published to compositing/caches on return and must never be
  // mutated asynchronously afterwards. Awaited native jobs with revision
  // guards exist in the art tools (pixelEdits.run); this sync pipeline
  // stays TS-only until an async render-job contract replaces it.
  const before = v.mix < 100 ? new Uint8ClampedArray(data) : undefined;
  const ink = () => color(v.inkHue, v.inkSat / 100, v.inkLight / 100);
  switch (k) {
    case 'avSmartSmear':
      smartSmear(data, w, h, v, scale);
      break;
    case 'avRadialSmear':
      radialSmear(data, w, h, v, scale);
      break;
    case 'avDirectionalBlur':
      streakBlur(data, w, h, v.length * scale, v.angle * rad, 0, 0, false, v.falloff ?? 50);
      break;
    case 'avZoomBlur':
      streakBlur(
        data,
        w,
        h,
        v.amount * 0.0082,
        0,
        (v.centerX * (w - 1)) / 100,
        (v.centerY * (h - 1)) / 100,
        true,
        v.falloff ?? 50
      );
      break;
    case 'avGaussianBlur':
      gaussianBlur(data, w, h, v.radius * scale, v.stretch);
      break;
    case 'avFrostGlass':
      frostGlass(data, w, h, v, scale);
      break;
    case 'avBackdropBlur':
    case 'avBackdropSoften':
    case 'avGlassPane':
    case 'avBackdropTint':
    case 'avBackdropPixel':
    case 'avBackdropMono':
    case 'avBackdropWave':
    case 'avBackdropSharpen':
      // Single-buffer context: the backdrop is the picture itself.
      data.set(applyBackdrop(k as BackdropKind, data, data, w, h, v, frame, scale));
      break;
    case 'avSharpen':
      sharpen(data, w, h, v, scale);
      break;
    case 'avRays':
      rays(data, w, h, v);
      break;
    case 'avFlare':
      flare(data, w, h, v);
      break;
    case 'avOutline':
      outline(data, w, h, v.width * scale, ink());
      break;
    case 'avInnerShadow':
      relief(data, w, h, v, scale, false, ink());
      break;
    case 'avBevel':
      relief(data, w, h, v, scale, true, []);
      break;
    case 'avHalftone':
      print(data, w, h, v, scale);
      break;
    case 'avInk':
      inkEdges(data, w, h, v, scale, ink());
      break;
    case 'avTwirl':
    case 'avBulge':
    case 'avKaleidoscope':
      warp(data, w, h, k, v);
      break;
    case 'avScanlines':
      raster(data, w, h, v, frame, scale);
      break;
    case 'avGlitch':
      glitch(data, w, h, v, frame, scale);
      break;
  }
  if (before) crossfade(data, before, v.mix / 100);
}
