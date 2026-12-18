export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const mod = (n: number, d: number) => ((n % d) + d) % d;
export const num = (x: unknown, fallback = 0) => (Number.isFinite(Number(x)) ? Number(x) : fallback);
export const rnd = (v: number, n = 2) => +Number(v).toFixed(n);
export const pad = (v: number | string, n = 2) => String(v).padStart(n, '0');
export const last = <T>(xs: T[]): T => xs[xs.length - 1];
/** Copy JSON data only; buffers and media are kept in the renderer. */
export const copy = <T>(x: T): T => (x == null ? x : JSON.parse(JSON.stringify(x)));
export const uid = () => Math.random().toString(36).slice(2, 10);
export const rgb = (c: string, a = 1) => {
  c = /^#[0-9a-f]{6}$/i.test(c) ? c : '#ffffff';
  return `rgba(${parseInt(c.slice(1, 3), 16)},${parseInt(c.slice(3, 5), 16)},${parseInt(c.slice(5, 7), 16)},${a})`;
};
export function seedRand(s: number) {
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) | 0;
    s ^= s + Math.imul(s ^ (s >>> 7), 61 | s);
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  };
}
