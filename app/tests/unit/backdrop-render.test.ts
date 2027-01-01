// Render-level integration tests for backdrop effects: real scenes through
// the real compositor, against a minimal spec-faithful canvas shim
// (premultiplied storage, spec compositing, scanline path fill; no AA, no
// ctx.filter/clip — the scenes here avoid those). Kernel tests alone cannot
// catch wiring regressions (values, layer order, picture path), so the
// composited pixels are asserted directly.
import { describe, it, expect } from 'vitest';

/* ---------------- minimal DOMMatrix ---------------- */
class ShimMatrix {
  a: number; b: number; c: number; d: number; e: number; f: number;
  constructor(init?: number[] | ShimMatrix) {
    const v = Array.isArray(init) ? init : init ? [init.a, init.b, init.c, init.d, init.e, init.f] : [1, 0, 0, 1, 0, 0];
    [this.a, this.b, this.c, this.d, this.e, this.f] = v;
  }
  multiply(m: ShimMatrix) {
    return new ShimMatrix([
      this.a * m.a + this.c * m.b,
      this.b * m.a + this.d * m.b,
      this.a * m.c + this.c * m.d,
      this.b * m.c + this.d * m.d,
      this.a * m.e + this.c * m.f + this.e,
      this.b * m.e + this.d * m.f + this.f,
    ]);
  }
  inverse() {
    const det = this.a * this.d - this.b * this.c;
    if (!det || !Number.isFinite(det)) throw new Error('non-invertible matrix');
    const { a, b, c, d, e, f } = this;
    return new ShimMatrix([
      d / det, -b / det, -c / det, a / det,
      (c * f - d * e) / det, (b * e - a * f) / det,
    ]);
  }
  translate(tx: number, ty = 0) { return this.multiply(new ShimMatrix([1, 0, 0, 1, tx, ty])); }
  scale(sx: number, sy = sx) { return this.multiply(new ShimMatrix([sx, 0, 0, sy, 0, 0])); }
  rotate(deg: number) {
    const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    return this.multiply(new ShimMatrix([c, s, -s, c, 0, 0]));
  }
  skewX(deg: number) { return this.multiply(new ShimMatrix([1, 0, Math.tan((deg * Math.PI) / 180), 1, 0, 0])); }
  skewY(deg: number) { return this.multiply(new ShimMatrix([1, Math.tan((deg * Math.PI) / 180), 0, 1, 0, 0])); }
  transformPoint(p: { x: number; y: number }) {
    return { x: this.a * p.x + this.c * p.y + this.e, y: this.b * p.x + this.d * p.y + this.f };
  }
}

/* ---------------- color parsing ---------------- */
function parseColor(style: unknown): [number, number, number, number] {
  if (typeof style !== 'string') {
    if (style && typeof style === 'object') console.warn('SHIM: non-string fillStyle', style);
    return [0, 0, 0, 255];
  }
  const s = style.trim().toLowerCase();
  if (s === 'transparent') return [0, 0, 0, 0];
  const named: Record<string, [number, number, number]> = {
    black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], green: [0, 128, 0],
    blue: [0, 0, 255], yellow: [255, 255, 0], cyan: [0, 255, 255], magenta: [255, 0, 255],
  };
  if (named[s]) return [...named[s], 255];
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    const h = m[1];
    if (h.length === 3) return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), 255];
    if (h.length === 4) return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), parseInt(h[3] + h[3], 16)];
    if (h.length === 6) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 255];
    if (h.length === 8) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16)];
  }
  m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map((p) => (p.endsWith('%') ? (parseFloat(p) * 2.55) : parseFloat(p)));
    return [parts[0] | 0, parts[1] | 0, parts[2] | 0, parts.length > 3 ? Math.round(parts[3] * 255) : 255];
  }
  console.warn('SHIM: unparsed color', style);
  return [0, 0, 0, 255];
}

/* ---------------- canvas shim (premultiplied storage) ---------------- */
type Pt = [number, number];
class ShimCtx {
  canvas!: ShimCanvas;
  _m = new ShimMatrix();
  globalAlpha = 1;
  globalCompositeOperation = 'source-over';
  fillStyle: unknown = '#000000';
  strokeStyle: unknown = '#000000';
  lineWidth = 1;
  lineCap = 'butt'; lineJoin = 'miter'; miterLimit = 10;
  font = '10px sans-serif'; textAlign = 'start'; textBaseline = 'alphabetic';
  imageSmoothingEnabled = true; imageSmoothingQuality = 'low';
  shadowBlur = 0; shadowColor = 'rgba(0,0,0,0)'; shadowOffsetX = 0; shadowOffsetY = 0;
  _filter = '';
  _stack: unknown[] = [];
  _path: Pt[][] = [];
  _warned = new Set<string>();
  constructor() {
    Object.defineProperty(this, 'filter', {
      get() { return this._filter; },
      set(v: string) {
        this._filter = v;
        if (v && v !== 'none') this._warnOnce('filter=' + v);
      },
      enumerable: true, configurable: true,
    });
  }
  _warnOnce(k: string) {
    if (this._warned.has(k)) return;
    this._warned.add(k);
    console.warn('SHIM-STUB:', k);
  }
  _px() { return this.canvas._data; }
  _composite(idx: number, sr: number, sg: number, sb: number, sa: number) {
    // sr,sg,sb premultiplied 0..1, sa 0..1 (globalAlpha already applied)
    const d = this._px(), mode = this.globalCompositeOperation;
    const dr = d[idx] / 255, dg = d[idx + 1] / 255, db = d[idx + 2] / 255, da = d[idx + 3] / 255;
    let r = 0, g = 0, b = 0, a = 0;
    switch (mode) {
      case 'source-over': r = sr + dr * (1 - sa); g = sg + dg * (1 - sa); b = sb + db * (1 - sa); a = sa + da * (1 - sa); break;
      case 'lighter': r = Math.min(1, sr + dr); g = Math.min(1, sg + dg); b = Math.min(1, sb + db); a = Math.min(1, sa + da); break;
      case 'destination-in': r = dr * sa; g = dg * sa; b = db * sa; a = da * sa; break;
      case 'destination-out': r = dr * (1 - sa); g = dg * (1 - sa); b = db * (1 - sa); a = da * (1 - sa); break;
      case 'copy': r = sr; g = sg; b = sb; a = sa; break;
      case 'destination-over': r = dr + sr * (1 - da); g = dg + sg * (1 - da); b = db + sb * (1 - da); a = da + sa * (1 - da); break;
      default:
        this._warnOnce('gco=' + mode);
        r = sr + dr * (1 - sa); g = sg + dg * (1 - sa); b = sb + db * (1 - sa); a = sa + da * (1 - sa);
    }
    d[idx] = r * 255; d[idx + 1] = g * 255; d[idx + 2] = b * 255; d[idx + 3] = a * 255;
  }
  _fillSpan(x0: number, x1: number, y: number, rgba: [number, number, number, number]) {
    const w = this.canvas.width, d = this._px();
    const sa = (rgba[3] / 255) * this.globalAlpha;
    if (sa <= 0) return;
    const sr = (rgba[0] / 255) * sa, sg = (rgba[1] / 255) * sa, sb = (rgba[2] / 255) * sa;
    const xa = Math.max(0, x0), xb = Math.min(w - 1, x1);
    if (y < 0 || xa > xb) return;
    for (let x = xa; x <= xb; x++) this._composite((y * w + x) * 4, sr, sg, sb, sa);
    void d;
  }
  save() {
    this._stack.push({
      m: new ShimMatrix(this._m), ga: this.globalAlpha, gco: this.globalCompositeOperation,
      fs: this.fillStyle, ss: this.strokeStyle, lw: this.lineWidth,
      se: this.imageSmoothingEnabled, f: this._filter,
    });
  }
  restore() {
    const s = this._stack.pop() as Record<string, unknown> | undefined;
    if (!s) return;
    this._m = s.m as ShimMatrix; this.globalAlpha = s.ga as number;
    this.globalCompositeOperation = s.gco as string; this.fillStyle = s.fs;
    this.strokeStyle = s.ss; this.lineWidth = s.lw as number;
    this.imageSmoothingEnabled = s.se as boolean; this._filter = s.f as string;
  }
  resetTransform() { this._m = new ShimMatrix(); }
  setTransform(...args: [ShimMatrix] | [number, number, number, number, number, number]) {
    this._m = args.length === 1 ? new ShimMatrix(args[0] as ShimMatrix) : new ShimMatrix(args as number[]);
  }
  getTransform() { return new ShimMatrix(this._m); }
  transform(a: number, b: number, c: number, d: number, e: number, f: number) {
    this._m = this._m.multiply(new ShimMatrix([a, b, c, d, e, f]));
  }
  translate(x: number, y: number) { this.transform(1, 0, 0, 1, x, y); }
  scale(x: number, y: number) { this.transform(x, 0, 0, y, 0, 0); }
  rotate(rad: number) { const c = Math.cos(rad), s = Math.sin(rad); this.transform(c, s, -s, c, 0, 0); }
  _tp(x: number, y: number): Pt { const m = this._m; return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]; }
  clearRect(x: number, y: number, w: number, h: number) {
    const pts = [this._tp(x, y), this._tp(x + w, y), this._tp(x, y + h), this._tp(x + w, y + h)];
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const xa = Math.max(0, Math.floor(Math.min(...xs))), xb = Math.min(this.canvas.width - 1, Math.ceil(Math.max(...xs)) - 1);
    const ya = Math.max(0, Math.floor(Math.min(...ys))), yb = Math.min(this.canvas.height - 1, Math.ceil(Math.max(...ys)) - 1);
    const d = this._px(), W = this.canvas.width;
    for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) {
      const i = (yy * W + xx) * 4;
      d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0;
    }
    void x; void y; void w; void h;
  }
  fillRect(x: number, y: number, w: number, h: number) {
    const rgba = parseColor(this.fillStyle);
    const poly = [this._tp(x, y), this._tp(x + w, y), this._tp(x + w, y + h), this._tp(x, y + h)];
    this._scanfill([poly], rgba);
  }
  strokeRect(x: number, y: number, w: number, h: number) { void x; void y; void w; void h; this._warnOnce('strokeRect'); }
  beginPath() { this._path = []; }
  _sub() { const s: Pt[] = []; this._path.push(s); return s; }
  moveTo(x: number, y: number) { this._sub().push([x, y]); }
  lineTo(x: number, y: number) {
    if (!this._path.length) this.moveTo(x, y);
    else this._path[this._path.length - 1].push([x, y]);
  }
  closePath() {
    const s = this._path[this._path.length - 1];
    if (s && s.length > 1) s.push([...s[0]]);
  }
  rect(x: number, y: number, w: number, h: number) {
    const s = this._sub();
    s.push([x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]);
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    const s = this._path[this._path.length - 1];
    if (!s || !s.length) return this.moveTo(x, y);
    const [px, py] = s[s.length - 1];
    for (let i = 1; i <= 10; i++) {
      const t = i / 10, u = 1 - t;
      s.push([u * u * px + 2 * u * t * cx + t * t * x, u * u * py + 2 * u * t * cy + t * t * y]);
    }
  }
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) {
    const s = this._path[this._path.length - 1];
    if (!s || !s.length) return this.moveTo(x, y);
    const [px, py] = s[s.length - 1];
    for (let i = 1; i <= 16; i++) {
      const t = i / 16, u = 1 - t;
      s.push([
        u * u * u * px + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x,
        u * u * u * py + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y,
      ]);
    }
  }
  roundRect(x: number, y: number, w: number, h: number, radii?: unknown) {
    let r: [number, number, number, number] = [0, 0, 0, 0];
    const rr = (v: unknown) => {
      if (typeof v === 'number') return v;
      if (v && typeof v === 'object') return (v as { x?: number }).x ?? 0;
      return 0;
    };
    if (typeof radii === 'number') r = [radii, radii, radii, radii];
    else if (Array.isArray(radii)) r = [rr(radii[0]), rr(radii[1]), rr(radii[2]), rr(radii[3])];
    else if (radii && typeof radii === 'object') { const v = rr(radii); r = [v, v, v, v]; }
    const cap = Math.min(w, h) / 2;
    r = r.map((v) => Math.max(0, Math.min(v, cap))) as typeof r;
    const s = this._sub();
    const arc = (cx: number, cy: number, rad: number, a0: number) => {
      const n = rad > 0 ? 5 : 1;
      for (let i = 0; i <= n; i++) {
        const a = a0 + (i / n) * (Math.PI / 2);
        s.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
      }
    };
    s.push([x + r[0], y]);
    arc(x + w - r[1], y + r[1], r[1], -Math.PI / 2);
    arc(x + w - r[2], y + h - r[2], r[2], 0);
    arc(x + r[3], y + h - r[3], r[3], Math.PI / 2);
    arc(x + r[0], y + r[0], r[0], Math.PI);
    s.push([x + r[0], y]);
  }
  ellipse(x: number, y: number, rx: number, ry: number, rot = 0, start = 0, end = Math.PI * 2, ccw = false) {
    const s = this._sub();
    let sweep = end - start;
    if (!ccw) { while (sweep <= 0) sweep += Math.PI * 2; } else { while (sweep >= 0) sweep -= Math.PI * 2; }
    const n = 64, cos = Math.cos(rot), sin = Math.sin(rot);
    for (let i = 0; i <= n; i++) {
      const a = start + (i / n) * sweep;
      const ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
      s.push([x + ex * cos - ey * sin, y + ex * sin + ey * cos]);
    }
  }
  arc(x: number, y: number, r: number, start: number, end: number, ccw = false) {
    this.ellipse(x, y, r, r, 0, start, end, ccw);
  }
  _scanfill(subs: Pt[][], rgba: [number, number, number, number]) {
    const polys = subs.map((s) => s.map((p) => this._tp(p[0], p[1])));
    const allY = polys.flat().map((p) => p[1]);
    if (!allY.length) return;
    const y0 = Math.max(0, Math.floor(Math.min(...allY))), y1 = Math.min(this.canvas.height - 1, Math.ceil(Math.max(...allY)));
    for (let y = y0; y <= y1; y++) {
      const yc = y + 0.5, xs: number[] = [];
      for (const poly of polys)
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [x1, y1p] = poly[i], [x2, y2p] = poly[j];
          if ((y1p <= yc && y2p > yc) || (y2p <= yc && y1p > yc)) xs.push(x1 + ((yc - y1p) / (y2p - y1p)) * (x2 - x1));
        }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const xa = Math.ceil(xs[i] - 0.5), xb = Math.floor(xs[i + 1] - 0.5);
        this._fillSpan(xa, xb, y, rgba);
      }
    }
  }
  fill(_rule?: unknown) { this._scanfill(this._path, parseColor(this.fillStyle)); }
  stroke() {
    const rgba = parseColor(this.strokeStyle), half = this.lineWidth / 2;
    const sa = (rgba[3] / 255) * this.globalAlpha;
    if (sa <= 0) return;
    const sr = (rgba[0] / 255) * sa, sg = (rgba[1] / 255) * sa, sb = (rgba[2] / 255) * sa;
    const W = this.canvas.width;
    for (const sub of this._path) {
      const pts = sub.map((p) => this._tp(p[0], p[1]));
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[j];
        const xa = Math.max(0, Math.floor(Math.min(ax, bx) - half)), xb = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + half));
        const ya = Math.max(0, Math.floor(Math.min(ay, by) - half)), yb = Math.min(this.canvas.height - 1, Math.ceil(Math.max(ay, by) + half));
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1e-9;
        for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) {
          const px = xx + 0.5, py = yy + 0.5;
          const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
          const ex = ax + t * dx - px, ey = ay + t * dy - py;
          if (ex * ex + ey * ey <= half * half) this._composite((yy * W + xx) * 4, sr, sg, sb, sa);
        }
      }
    }
  }
  clip() { this._warnOnce('clip'); }
  setLineDash() {}
  getLineDash() { return []; }
  fillText() { this._warnOnce('fillText'); }
  strokeText() { this._warnOnce('strokeText'); }
  measureText() { return { width: 0, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 0, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0, fontBoundingBoxAscent: 0, fontBoundingBoxDescent: 0 }; }
  createLinearGradient() { this._warnOnce('gradient'); return { addColorStop() {} }; }
  createRadialGradient() { this._warnOnce('gradient'); return { addColorStop() {} }; }
  createPattern() { this._warnOnce('pattern'); return null; }
  createImageData(w: number | { width: number; height: number }, h?: number) {
    if (typeof w === 'object') return { width: w.width, height: w.height, data: new Uint8ClampedArray(w.width * w.height * 4) };
    return { width: w, height: h as number, data: new Uint8ClampedArray(w * (h as number) * 4) };
  }
  getImageData(x: number, y: number, w: number, h: number) {
    x = Math.trunc(x); y = Math.trunc(y); w = Math.trunc(w); h = Math.trunc(h);
    const out = new Uint8ClampedArray(Math.max(0, w) * Math.max(0, h) * 4);
    const d = this._px(), W = this.canvas.width, H = this.canvas.height;
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
      const sx = x + xx, sy = y + yy;
      if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
      const si = (sy * W + sx) * 4, di = (yy * w + xx) * 4, a = d[si + 3];
      if (!a) continue;
      out[di] = Math.min(255, Math.round((d[si] * 255) / a));
      out[di + 1] = Math.min(255, Math.round((d[si + 1] * 255) / a));
      out[di + 2] = Math.min(255, Math.round((d[si + 2] * 255) / a));
      out[di + 3] = a;
    }
    return { width: w, height: h, data: out };
  }
  putImageData(img: { data: Uint8ClampedArray; width: number; height: number }, dx: number, dy: number) {
    dx = Math.trunc(dx); dy = Math.trunc(dy);
    const d = this._px(), W = this.canvas.width, H = this.canvas.height, s = img.data;
    for (let yy = 0; yy < img.height; yy++) for (let xx = 0; xx < img.width; xx++) {
      const tx = dx + xx, ty = dy + yy;
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
      const si = (yy * img.width + xx) * 4, di = (ty * W + tx) * 4, a = s[si + 3];
      d[di] = (s[si] * a) / 255; d[di + 1] = (s[si + 1] * a) / 255; d[di + 2] = (s[si + 2] * a) / 255; d[di + 3] = a;
    }
  }
  drawImage(src: unknown, ...args: number[]) {
    let sx = 0, sy = 0, sw = 0, sh = 0, dx = args[0], dy = args[1], dw = 0, dh = 0;
    const isCanvas = src instanceof ShimCanvas;
    const isImg = src instanceof ShimImage;
    if (!isCanvas && !isImg) { this._warnOnce('drawImage non-canvas'); return; }
    const iw = src.width, ih = src.height;
    if (args.length === 2) { sw = iw; sh = ih; dw = iw; dh = ih; }
    else if (args.length === 4) { sw = iw; sh = ih; dw = args[2]; dh = args[3]; }
    else { sx = args[0]; sy = args[1]; sw = args[2]; sh = args[3]; dw = args[4]; dh = args[5]; }
    if (!(dw > 0) || !(dh > 0) || !(sw > 0) || !(sh > 0)) return;
    const data: Uint8ClampedArray = isCanvas ? (src === this.canvas ? new Uint8ClampedArray(src._data) : src._data) : src._data;
    const corners = [this._tp(dx, dy), this._tp(dx + dw, dy), this._tp(dx, dy + dh), this._tp(dx + dw, dy + dh)];
    const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
    const xa = Math.max(0, Math.floor(Math.min(...xs))), xb = Math.min(this.canvas.width - 1, Math.ceil(Math.max(...xs)) - 1);
    const ya = Math.max(0, Math.floor(Math.min(...ys))), yb = Math.min(this.canvas.height - 1, Math.ceil(Math.max(...ys)) - 1);
    let inv: ShimMatrix;
    try { inv = this._m.inverse(); } catch { return; }
    const ga = this.globalAlpha;
    for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) {
      const px = xx + 0.5, py = yy + 0.5;
      const ux = inv.a * px + inv.c * py + inv.e, uy = inv.b * px + inv.d * py + inv.f;
      const rx = (ux - dx) / dw, ry = (uy - dy) / dh;
      if (rx < 0 || ry < 0 || rx >= 1 || ry >= 1) continue;
      const texX = Math.floor(sx + rx * sw), texY = Math.floor(sy + ry * sh);
      if (texX < 0 || texY < 0 || texX >= iw || texY >= ih) continue;
      const si = (texY * iw + texX) * 4;
      const sa = (data[si + 3] / 255) * ga;
      if (sa <= 0 && this.globalCompositeOperation === 'source-over') continue;
      this._composite((yy * this.canvas.width + xx) * 4, (data[si] / 255) * ga, (data[si + 1] / 255) * ga, (data[si + 2] / 255) * ga, sa);
    }
  }
}
class ShimImage {
  width: number; height: number; _data: Uint8ClampedArray;
  constructor(w: number, h: number) { this.width = w; this.height = h; this._data = new Uint8ClampedArray(w * h * 4); }
}
class ShimCanvas {
  _w = 0; _h = 0; _data = new Uint8ClampedArray(0); _ctx = new ShimCtx();
  constructor() { this._ctx.canvas = this; }
  get width() { return this._w; }
  set width(v: number) { this._w = v | 0; this._data = new Uint8ClampedArray(Math.max(0, this._w) * Math.max(0, this._h) * 4); this._ctx = new ShimCtx(); this._ctx.canvas = this; }
  get height() { return this._h; }
  set height(v: number) { this._h = v | 0; this._data = new Uint8ClampedArray(Math.max(0, this._w) * Math.max(0, this._h) * 4); this._ctx = new ShimCtx(); this._ctx.canvas = this; }
  getContext(kind: string) { return kind === '2d' ? this._ctx : null; }
  toDataURL() { return ''; }
}

/* ---------------- install globals ---------------- */
const g = globalThis as Record<string, unknown>;
g.document = {
  createElement: (tag: string) => (tag === 'canvas' ? new ShimCanvas() : { style: {}, getContext: () => null }),
  createElementNS: (_ns: string, tag: string) => (tag === 'canvas' ? new ShimCanvas() : { style: {} }),
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  removeEventListener: () => {},
  body: { appendChild: () => {} },
};
g.DOMMatrix = ShimMatrix;
g.OffscreenCanvas = ShimCanvas;
g.Path2D = class { constructor() { (this as unknown as { _p: unknown[] })._p = []; } addPath() {} };
g.window = globalThis;
try {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node-shim', appVersion: '5.0' }, configurable: true });
} catch { /* node navigator is fine */ }
g.addEventListener = () => {};
g.removeEventListener = () => {};
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0);
g.cancelAnimationFrame = (id: number) => clearTimeout(id);
/* ---------------- tests ---------------- */
describe('backdrop effects through the compositor', () => {
  it('blurs the backdrop through shapes, pictures and ink without thinning the object', async () => {
    const factory = await import('@/model/factory');
    const comp = await import('@/engine/compositor');
    const finishing = await import('@/model/finishing');
    const interp = await import('@/model/interpolate');
    const tracks = await import('@/model/tracks');
    const math = await import('@/model/math');
    const catalog = await import('@/fx/catalog');
    const constants = await import('@/model/constants');
    const { val } = interp,
      { fxKey } = finishing,
      { prop } = tracks,
      { pictureTools } = catalog,
      { FX } = constants;

    const shapeLayer = (sc: ReturnType<typeof factory.makeScene>, name: string, fill: string, x: number, y: number, w: number, h: number) => {
      const l = factory.makeLayer('shape', name, '', sc);
      l.fill = fill;
      l.shape = 'Rectangle';
      prop(l, 'x').v = x;
      prop(l, 'y').v = y;
      prop(l, 'width').v = w;
      prop(l, 'height').v = h;
      prop(l, 'round').v = 0;
      prop(l, 'stroke').v = 0;
      prop(l, 'opacity').v = 100;
      return l;
    };
    // Faithful replica of commands/forms.tsx createEffect seeding.
    const addFx = (l: ReturnType<typeof shapeLayer>, type: string) => {
      const id = math.uid();
      l.fx.push({ id, type });
      const fx = FX[type];
      l.props[id] = { label: fx[0] + ' · ' + fx[1], v: fx[4], keys: [] };
      return id;
    };
    const drive = (fg: ReturnType<typeof shapeLayer>, id: string, k: string, v: number) => {
      fg.props[fxKey(id, k)] = { label: k, v, keys: [] };
    };
    function render(sc: ReturnType<typeof factory.makeScene>) {
      const c = new ShimCanvas();
      c.width = sc.w;
      c.height = sc.h;
      comp.renderScene(c as unknown as HTMLCanvasElement, sc, 0);
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      return (x: number, y: number) => {
        const i = (y * c.width + x) * 4;
        return [d[i], d[i + 1], d[i + 2], d[i + 3]];
      };
    }
    // Black left / white right backdrop, red 120x90 rect centred on the seam.
    function build(kind: string | null, details: Record<string, number> | null, withBg = true, primaryOverride?: number, strokeW = 0) {
      const sc = factory.makeScene('T', 200, 150, 24, 48);
      const fg = shapeLayer(sc, 'FG', '#ff0000', 100, 75, 120, 90);
      if (strokeW) {
        prop(fg, 'stroke').v = strokeW;
        fg.strokeColor = '#0000ff';
      }
      sc.layers.push(fg);
      if (withBg) {
        sc.layers.push(shapeLayer(sc, 'BG white', '#ffffff', 150, 75, 100, 150));
        sc.layers.push(shapeLayer(sc, 'BG black', '#000000', 50, 75, 100, 150));
      }
      let vals: Record<string, unknown> | null = null;
      if (kind) {
        const tool = pictureTools[kind as keyof typeof pictureTools];
        const id = addFx(fg, tool.layer);
        if (primaryOverride !== undefined) fg.props[id].v = primaryOverride;
        if (details) for (const [k, v] of Object.entries(details)) drive(fg, id, k, v);
        vals = {
          primary: val(fg, id, 0, sc),
          mix: val(fg, fxKey(id, 'mix'), 0, sc),
          fillMix: val(fg, fxKey(id, 'fillMix'), 0, sc),
          edgeFade: val(fg, fxKey(id, 'edgeFade'), 0, sc),
        };
      }
      const at = render(sc);
      return { vals, center: at(100, 75), at };
    }
    const inkVariant = (details: Record<string, number> | null, withBg = true, primaryOverride?: number) => {
      const sc = factory.makeScene('T', 200, 150, 24, 48);
      const ink = factory.makeLayer('drawing', 'Ink', '', sc);
      ink.drawings = { 1: { strokes: [{ pts: [[-60, 0], [60, 0]], color: '#00ff00', w: 24, alpha: 1 }] as never } };
      sc.layers.push(ink);
      if (withBg) {
        sc.layers.push(shapeLayer(sc, 'BG white', '#ffffff', 150, 75, 100, 150));
        sc.layers.push(shapeLayer(sc, 'BG black', '#000000', 50, 75, 100, 150));
      }
      const tool = pictureTools.avBackdropBlur;
      const id = addFx(ink, tool.layer);
      if (primaryOverride !== undefined) ink.props[id].v = primaryOverride;
      if (details) for (const [k, v] of Object.entries(details)) drive(ink, id, k, v);
      return { center: render(sc)(100, 75) };
    };
    const pictureVariant = (opKind: string) => {
      const sc = factory.makeScene('T', 200, 150, 24, 48);
      const group = factory.makeLayer('group', 'G', '', sc);
      const fg = shapeLayer(sc, 'FG', '#ff0000', 100, 75, 120, 90);
      sc.layers.push(fg, group);
      const dest = new ShimCanvas();
      dest.width = 200;
      dest.height = 150;
      const dctx = dest.getContext('2d')!;
      dctx.fillStyle = '#000000';
      dctx.fillRect(0, 0, 100, 150);
      dctx.fillStyle = '#ffffff';
      dctx.fillRect(100, 0, 100, 150);
      const part: Record<string, unknown> = { id: fg.id };
      if (opKind === 'processor')
        part.operations = [{ kind: 'processor', pass: { id: 'p1', kind: 'avBackdropBlur', values: { radius: 24, stretch: 0, fillMix: 0, edgeFade: 0, mix: 100 } } }];
      else
        part.operations = [{ kind: 'layerEffect', effect: { id: 'e1', type: 'backdropBlur' }, amount: 24, details: { fillMix: 0, edgeFade: 0, stretch: 0 }, mix: 1 }];
      comp.paintPicture(dest as unknown as HTMLCanvasElement, { parts: [part] } as never, group, sc, 0, {}, false);
      const d = dest.getContext('2d')!.getImageData(0, 0, 200, 150).data;
      const i = (75 * 200 + 100) * 4;
      return { center: [d[i], d[i + 1], d[i + 2], d[i + 3]] };
    };
    const grey = (px: number[]) => Math.abs(px[0] - px[1]) <= 2 && Math.abs(px[1] - px[2]) <= 2;

    // Implicit defaults reach the effect through the real value chain.
    const def = build('avBackdropBlur', null);
    expect(def.vals?.primary).toBe(16);
    expect(def.vals?.mix).toBe(100);
    expect(def.vals?.fillMix).toBe(0);
    expect(def.vals?.edgeFade).toBe(50);
    // Default over an opaque backdrop is the pure treatment (Fill mix 0):
    // mid-grey at the seam, fully opaque.
    expect(def.center[3]).toBe(255);
    expect(grey(def.center)).toBe(true);

    // Pure blur at the seam: mid-grey, fully opaque.
    const pure = build('avBackdropBlur', { fillMix: 0, edgeFade: 0 }, true, 24);
    expect(pure.center[3]).toBe(255);
    expect(grey(pure.center)).toBe(true);
    expect(pure.center[0]).toBeGreaterThan(100);
    expect(pure.center[0]).toBeLessThan(170);

    // The object's own stroke is not redrawn by the effect: with an 8px
    // blue stroke the ring stays pure blue (outer and inner halves) while
    // the interior still shows the treated backdrop at Fill mix 0.
    const stroked = build('avBackdropBlur', { fillMix: 0, edgeFade: 0 }, true, 24, 8);
    expect(stroked.at(38, 75)).toEqual([0, 0, 255, 255]);
    expect(stroked.at(42, 75)).toEqual([0, 0, 255, 255]);
    expect(stroked.at(100, 75)[3]).toBe(255);
    expect(grey(stroked.at(100, 75))).toBe(true);
    // Keep stroke dialled to 0 puts the ring back into the treatment.
    const treated = build('avBackdropBlur', { fillMix: 0, edgeFade: 0, strokeKeep: 0 }, true, 24, 8);
    expect(treated.at(38, 75)).not.toEqual([0, 0, 255, 255]);
    expect(treated.at(38, 75)[3]).toBe(255);

    // Regression: over a clear backdrop the object is left exactly as drawn,
    // at the default Fill mix and with the dial turned to pure alike.
    expect(build('avBackdropBlur', null, false).center).toEqual([255, 0, 0, 255]);
    expect(build('avBackdropBlur', { fillMix: 0, edgeFade: 0 }, false, 24).center).toEqual([255, 0, 0, 255]);
    expect(build('avFrostGlass', null, false).center[3]).toBe(255);

    // Ink layer: the drawn strokes are the object's outline, so the
    // backdrop effect leaves them exactly as drawn — over clear air and
    // over an opaque backdrop alike, even at Fill mix 0.
    expect(inkVariant(null, false).center).toEqual([0, 255, 0, 255]);
    expect(inkVariant({ fillMix: 0, edgeFade: 0 }, true, 24).center).toEqual([0, 255, 0, 255]);
    // Keep stroke dialled to 0 puts the ink back into the treatment.
    const inkTreated = inkVariant({ fillMix: 0, edgeFade: 0, strokeKeep: 0 }, true, 24).center;
    expect(inkTreated).not.toEqual([0, 255, 0, 255]);
    expect(inkTreated[3]).toBe(255);

    // Group-owner FX: Background blur on the group refracts the composite
    // beneath the whole subtree through the subtree's combined silhouette.
    {
      const sc = factory.makeScene('T', 200, 150, 24, 48);
      const group = factory.makeLayer('group', 'G', '', sc);
      const fg = shapeLayer(sc, 'FG', '#ff0000', 100, 75, 120, 90);
      fg.folder = group.id;
      sc.layers.push(group, fg);
      sc.layers.push(shapeLayer(sc, 'BG white', '#ffffff', 150, 75, 100, 150));
      sc.layers.push(shapeLayer(sc, 'BG black', '#000000', 50, 75, 100, 150));
      const tool = pictureTools.avBackdropBlur;
      const id = addFx(group, tool.layer);
      group.props[id].v = 24;
      drive(group, id, 'fillMix', 0);
      drive(group, id, 'edgeFade', 0);
      const c = render(sc)(100, 75);
      expect(c[3]).toBe(255);
      expect(grey(c)).toBe(true);
      expect(c[0]).toBeGreaterThan(100);
      expect(c[0]).toBeLessThan(170);
    }

    // Group-owner FX: a member's stroke at the subtree edge stays as drawn
    // while the group interior still refracts.
    {
      const sc = factory.makeScene('T', 200, 150, 24, 48);
      const group = factory.makeLayer('group', 'G', '', sc);
      const fg = shapeLayer(sc, 'FG', '#ff0000', 100, 75, 120, 90);
      prop(fg, 'stroke').v = 8;
      fg.strokeColor = '#0000ff';
      fg.folder = group.id;
      sc.layers.push(group, fg);
      sc.layers.push(shapeLayer(sc, 'BG white', '#ffffff', 150, 75, 100, 150));
      sc.layers.push(shapeLayer(sc, 'BG black', '#000000', 50, 75, 100, 150));
      const tool = pictureTools.avBackdropBlur;
      const id = addFx(group, tool.layer);
      group.props[id].v = 24;
      drive(group, id, 'fillMix', 0);
      drive(group, id, 'edgeFade', 0);
      const at = render(sc);
      expect(at(38, 75)).toEqual([0, 0, 255, 255]);
      expect(at(42, 75)).toEqual([0, 0, 255, 255]);
      const c = at(100, 75);
      expect(c[3]).toBe(255);
      expect(grey(c)).toBe(true);
    }

    // Picture path (Video FX processor and layer-effect ops) refracts too.
    for (const op of ['processor', 'layerEffect']) {
      const pic = pictureVariant(op).center;
      expect(pic[3], op).toBe(255);
      expect(grey(pic), op).toBe(true);
      expect(pic[0], op).toBeGreaterThan(100);
      expect(pic[0], op).toBeLessThan(170);
    }
  }, 120000);
});
