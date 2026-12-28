import { isLens } from '@/fx/catalog';
import { processLens } from '@/fx/pixels';
import { nativeGradePixels } from '@/engine/nativeGrade';
import type { Pass } from './types';
import type { Cross } from './timing';
import { progress } from './timing';
import { clamp, mix } from '@/model/math';
function hue(h: number) {
  const f = (k: number) => 1 - clamp(Math.min(((k + h / 30) % 12) - 3, 9 - ((k + h / 30) % 12)), 0, 1);
  return [f(0), f(8), f(4)];
}
/** Operates on an isolated RGBA buffer. Transparent holes remain clear. */
export function processPixels(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  e: Pass,
  frame: number,
  scale = 1
) {
  const k = e.kind,
    v = e.values;
  if (isLens(k)) return processLens(data, w, h, k, v, frame, scale);
  // Native Rust path with a TypeScript fallback. The TypeScript implementation
  // below runs synchronously as the frame result; on Tauri the native command
  // snapshots the buffer below and overwrites it with parity-equivalent pixels
  // when it resolves.
  void nativeGradePixels(data, w, h, k, v, frame, scale).then((result) => {
    if (result) data.set(result);
  });
  const px =
    k === 'avSplit' || k === 'avPixelate' || k === 'avEmboss' || k === 'avSoften' || k === 'avChromaSplit' || k === 'avMirror'
      ? new Uint8ClampedArray(data)
      : undefined;
  const light = 2 ** v.exposure,
    co = 1 + v.contrast / 100,
    sat = 1 + v.sat / 100,
    temp = v.warm * 0.62,
    tint = v.tint * 0.45;
  const step = Math.max(1, Math.round(v.size * scale)),
    shift = Math.round(v.offset * scale),
    strength = v.mix / 100;
  const levels = 255 / (v.steps - 1),
    a = hue(v.a),
    b = hue(v.b);
  const table =
    k === 'avTone'
      ? Array.from({ length: 256 }, (_, i) => {
          const x = i / 255;
          return (
            255 *
            clamp(x ** (1 / v.gamma) + v.shadows * 0.004 * (1 - x) ** 3 + v.highlights * 0.004 * x ** 3, 0, 1)
          );
        })
      : [];
  const blurLum =
    k === 'avSketch'
      ? (() => {
          const arr = new Float32Array(w * h),
            lumAt = (x: number, y: number) => {
              const o = (clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)) * 4;
              return data[o] * 0.2126 + data[o + 1] * 0.7152 + data[o + 2] * 0.0722;
            };
          for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
              let s = 0;
              for (let j = -2; j <= 2; j++) for (let i2 = -2; i2 <= 2; i2++) s += lumAt(x + i2, y + j);
              arr[y * w + x] = s / 25;
            }
          return arr;
        })()
      : undefined;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    if (!data[i + 3]) continue;
    const r = data[i],
      g = data[i + 1],
      b0 = data[i + 2],
      lum = r * 0.2126 + g * 0.7152 + b0 * 0.0722;
    if (k === 'avGrade') {
      const base = (lum * light - 127.5) * co + 127.5,
        slope = sat * light * co;
      data[i] = base + (r - lum) * slope + temp + tint * 0.4;
      data[i + 1] = base + (g - lum) * slope - tint;
      data[i + 2] = base + (b0 - lum) * slope - temp + tint * 0.4;
    } else if (k === 'avKey') {
      const top = Math.max(r, g, b0),
        diff = top - Math.min(r, g, b0);
      if (!diff || diff / top < v.floor / 100) continue;
      const h0 = 60 * (top === r ? (g - b0) / diff : top === g ? 2 + (b0 - r) / diff : 4 + (r - g) / diff);
      const distance = Math.abs(((h0 - v.hue + 540) % 360) - 180),
        x = clamp((distance - v.tolerance) / v.soft, 0, 1),
        alpha = x * x * (3 - 2 * x);
      data[i + 3] *= alpha;
      const clip = ((1 - alpha) * v.spill) / 100;
      for (let j = 0; j < 3; j++) data[i + j] = mix(data[i + j], lum, clip);
    } else if (k === 'avTone') {
      data[i] = table[r];
      data[i + 1] = table[g];
      data[i + 2] = table[b0];
    } else if (k === 'avGrain') {
      let n =
        Math.imul(((p % w) / step) | 0, 374761393) ^
        Math.imul((p / w / step) | 0, 668265263) ^
        Math.imul(Math.floor(frame) + v.seed * 7919, 1274126177);
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      const noise = (((n ^ (n >>> 16)) >>> 0) / 4294967296 - 0.5) * v.amount * 1.75;
      for (let j = 0; j < 3; j++) data[i + j] += noise;
    } else if (k === 'avInvert') {
      const s = (v.mix ?? 100) / 100;
      for (let j = 0; j < 3; j++) data[i + j] = mix(data[i + j], 255 - data[i + j], s);
    } else if (k === 'avSepia') {
      const s = (v.mix ?? 85) / 100;
      data[i] = mix(r, (r * 393 + g * 769 + b0 * 189) / 1000, s);
      data[i + 1] = mix(g, (r * 349 + g * 686 + b0 * 168) / 1000, s);
      data[i + 2] = mix(b0, (r * 272 + g * 534 + b0 * 131) / 1000, s);
    } else if (k === 'avHueShift') {
      const s = (v.mix ?? 100) / 100,
        ang = ((v.angle ?? 0) * Math.PI) / 180,
        cos = Math.cos(ang),
        sin = Math.sin(ang);
      data[i] = mix(r, (0.213 + cos * 0.787 - sin * 0.213) * r + (0.715 - cos * 0.715 - sin * 0.715) * g + (0.072 - cos * 0.072 + sin * 0.928) * b0, s);
      data[i + 1] = mix(g, (0.213 - cos * 0.213 + sin * 0.143) * r + (0.715 + cos * 0.285 + sin * 0.14) * g + (0.072 - cos * 0.072 - sin * 0.283) * b0, s);
      data[i + 2] = mix(b0, (0.213 - cos * 0.213 - sin * 0.787) * r + (0.715 - cos * 0.715 + sin * 0.715) * g + (0.072 + cos * 0.928 + sin * 0.072) * b0, s);
    } else if (k === 'avThreshold') {
      const s = (v.mix ?? 100) / 100,
        level = v.level ?? 128,
        soft = Math.max(1, v.soft ?? 8),
        t = clamp((lum - (level - soft / 2)) / soft, 0, 1) * 255;
      for (let j = 0; j < 3; j++) data[i + j] = mix(data[i + j], t, s);
    } else if (k === 'avPixelate' && px) {
      const block = Math.max(1, Math.round((v.block ?? 8) * scale)),
        bx = Math.min(w - 1, Math.floor((p % w) / block) * block + (block >> 1)),
        by = Math.min(h - 1, Math.floor(Math.floor(p / w) / block) * block + (block >> 1)),
        src = (by * w + bx) * 4,
        s = (v.mix ?? 100) / 100;
      for (let j = 0; j < 3; j++) data[i + j] = mix(data[i + j], px[src + j], s);
    } else if (k === 'avVignette') {
      const s = (v.mix ?? 100) / 100,
        nx = ((p % w) / Math.max(1, w - 1) - 0.5) * 2,
        ny = (Math.floor(p / w) / Math.max(1, h - 1) - 0.5) * 2,
        dist = Math.hypot(nx, ny) / Math.SQRT2,
        start = clamp((v.radius ?? 45) / 100, 0.05, 0.95),
        t = clamp((dist - start) / (1 - start), 0, 1),
        f = 1 - ((v.amount ?? 65) / 100) * (t * t * (3 - 2 * t));
      data[i] = mix(r, r * f, s);
      data[i + 1] = mix(g, g * f, s);
      data[i + 2] = mix(b0, b0 * f, s);
    } else if (k === 'avEmboss' && px) {
      const x = p % w,
        y = Math.floor(p / w),
        at = (qx: number, qy: number) => {
          const o = (clamp(qy, 0, h - 1) * w + clamp(qx, 0, w - 1)) * 4;
          return px[o] * 0.2126 + px[o + 1] * 0.7152 + px[o + 2] * 0.0722;
        },
        ang = ((v.angle ?? 135) * Math.PI) / 180,
        dx = at(x + 1, y) - at(x - 1, y),
        dy = at(x, y + 1) - at(x, y - 1),
        grey = clamp(128 + (dx * Math.cos(ang) + dy * Math.sin(ang)) * ((v.strength ?? 120) / 200), 0, 255),
        s = (v.mix ?? 100) / 100;
      for (let j = 0; j < 3; j++) data[i + j] = mix(data[i + j], grey, s);
    } else if (k === 'avSoften' && px) {
      const rad = Math.max(1, Math.round(v.radius ?? 1)),
        s2 = (v.mix ?? 70) / 100,
        x = p % w,
        y = Math.floor(p / w);
      let sr = 0,
        sg = 0,
        sb = 0,
        cnt = 0;
      for (let j = -rad; j <= rad; j++)
        for (let ii = -rad; ii <= rad; ii++) {
          const o = (clamp(y + j, 0, h - 1) * w + clamp(x + ii, 0, w - 1)) * 4;
          sr += px[o];
          sg += px[o + 1];
          sb += px[o + 2];
          cnt++;
        }
      data[i] = mix(r, sr / cnt, s2);
      data[i + 1] = mix(g, sg / cnt, s2);
      data[i + 2] = mix(b0, sb / cnt, s2);
    } else if (k === 'avChromaSplit' && px) {
      const off = Math.round((v.shift ?? 6) * scale),
        s2 = (v.mix ?? 100) / 100,
        x = p % w,
        y = Math.floor(p / w),
        at = (qx: number, ch: number) => px[(y * w + clamp(qx, 0, w - 1)) * 4 + ch];
      data[i] = mix(r, at(x + off, 0), s2);
      data[i + 2] = mix(b0, at(x - off, 2), s2);
    } else if (k === 'avMirror' && px) {
      const x = p % w,
        mx = w - 1 - x < x ? w - 1 - x : x,
        o = (Math.floor(p / w) * w + mx) * 4,
        s2 = (v.mix ?? 100) / 100;
      for (let j = 0; j < 3; j++) data[i + j] = mix(data[i + j], px[o + j], s2);
    } else if (k === 'avSketch' && blurLum) {
      const s2 = (v.mix ?? 100) / 100,
        grey = clamp(255 - Math.abs(lum - blurLum[p]) * ((v.strength ?? 140) / 100) * 2, 0, 255);
      for (let j = 0; j < 3; j++) data[i + j] = mix(data[i + j], grey, s2);
    } else if (k === 'avFade') {
      const s2 = (v.mix ?? 100) / 100,
        lift = (v.lift ?? 18) * 2.55;
      for (let j = 0; j < 3; j++) data[i + j] = mix(data[i + j], lift + (data[i + j] * (255 - lift)) / 255, s2);
    } else if (k === 'avSolarize') {
      const s2 = (v.mix ?? 100) / 100;
      if (lum > (v.level ?? 128))
        for (let j = 0; j < 3; j++) data[i + j] = mix(data[i + j], 255 - data[i + j], s2);
    } else if (k === 'avSplit' && px) {
      const x = p % w;
      data[i] = mix(r, px[i + 4 * clamp(shift, -x, w - 1 - x)], strength);
      data[i + 2] = mix(b0, px[i + 2 + 4 * clamp(-shift, -x, w - 1 - x)], strength);
    } else if (k === 'avCrop') {
      const x = ((p % w) * 100) / w,
        y = (Math.floor(p / w) * 100) / h;
      if (x < v.left || x >= 100 - v.right || y < v.top || y >= 100 - v.bottom) data[i + 3] = 0;
    } else if (k === 'avPoster') {
      for (let j = 0; j < 3; j++) data[i + j] = Math.round(data[i + j] / levels) * levels;
    } else if (k === 'avTint') {
      for (let j = 0; j < 3; j++)
        data[i + j] = mix(data[i + j], mix(8 + 36 * a[j], 152 + 103 * b[j], lum / 255), strength);
    }
  }
}
export function colorPass(c: HTMLCanvasElement, rack: Pass[], frame: number, scale: number) {
  if (!rack.length) return;
  const ctx = c.getContext('2d')!,
    image = ctx.getImageData(0, 0, c.width, c.height);
  for (const unit of rack) processPixels(image.data, c.width, c.height, unit, frame, scale);
  ctx.putImageData(image, 0, 0);
}
export function reveal(c: HTMLCanvasElement, sides: Cross[], id: string, f: number) {
  const ctx = c.getContext('2d')!,
    w = c.width,
    h = c.height;
  for (const cross of sides) {
    const t = progress(cross, f),
      last = cross.last === id;
    // Keep the underlying shot opaque. Fading both source-over layers
    // through half alpha would expose the background at the midpoint.
    const above = last === cross.front;
    const { kind } = cross.cut;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (kind === 'Dip to black') {
      if (last ? t < 0.5 : t >= 0.5) ctx.clearRect(0, 0, w, h);
      else {
        ctx.globalAlpha = 1 - Math.abs(2 * t - 1);
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);
      }
    } else if ((last && t === 0) || (!last && t === 1)) ctx.clearRect(0, 0, w, h);
    else if (above && t > 0 && t < 1) {
      ctx.fillStyle = '#fff';
      ctx.globalCompositeOperation = last ? 'destination-in' : 'destination-out';
      if (kind === 'Dissolve') {
        ctx.globalAlpha = t;
        ctx.fillRect(0, 0, w, h);
      } else if (kind === 'Iris') {
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, Math.hypot(w, h) * 0.5 * t, 0, Math.PI * 2);
        ctx.fill();
      } else ctx.fillRect(kind === 'Wipe left' ? w * (1 - t) : 0, 0, w * t, h);
    }
    ctx.restore();
  }
}
