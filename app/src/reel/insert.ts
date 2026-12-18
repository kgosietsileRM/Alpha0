import { clamp } from '@/model/math';
import { newUnit, processors, pass, type Kind, type Dial } from './specs';
import type { Settings, Pass, Unit, Strip } from './types';

export const descriptions: Partial<Record<Kind, string>> = { avEQ: 'Parametric EQ', avDelay: 'Stereo delay' };
export const title = (k: Kind) => descriptions[k] ?? processors[k].title;
const advanced: Partial<Record<Kind, Record<string, Dial>>> = {
  avEQ: {
    lowHz: ['Low shelf', 40, 900, 190, 'Hz'],
    center: ['Center', 100, 11000, 1050, 'Hz'],
    highHz: ['High shelf', 1500, 15000, 5100, 'Hz'],
    q: ['Mid Q', 0.2, 10, 1, '', 0.05],
  },
  avReverb: { spread: ['Width', 0, 200, 100, '%'] },
  avDelay: { offset: ['R offset', -85, 85, 0, '%'] },
};
export const dials = (k: Kind) => ({ ...processors[k].params, ...advanced[k] });
export function stripPass(unit: Unit): Pass {
  const v = unit.settings ?? {};
  const result = pass(unit.id, unit.kind, (k) => v[k]);
  if (unit.kind !== 'avEQ' || v.center !== undefined)
    for (const [key, [, min, max, init]] of Object.entries(advanced[unit.kind] ?? {}))
      result.values[key] = clamp(v[key] ?? init, min, max);
  if (unit.sync && unit.bpm) {
    const d = processors[unit.kind].params.ms;
    if (d) result.values.ms = clamp((60000 * unit.sync) / unit.bpm, d[1], d[2]);
  }
  result.wet = clamp(unit.wet ?? 100, 0, 100);
  return result;
}
export function insert(kind: Kind, slot: number, overrides?: Partial<Unit>) {
  const u = newUnit(kind);
  const v = Object.fromEntries(Object.entries(dials(kind)).map(([k, d]) => [k, d[3]]));
  // Copying a legacy crossover EQ must not change its transfer function.
  const legacy = kind === 'avEQ' && overrides?.kind === kind && overrides.settings?.center === undefined;
  const settings = legacy ? { ...u.settings, ...overrides?.settings } : { ...v, ...overrides?.settings };
  return { ...u, ...overrides, id: u.id, kind, settings, slot };
}
export function slots(t: Strip) {
  const bank: (Unit | undefined)[] = Array(32).fill(undefined);
  for (const u of t.rack ?? []) {
    const n = u.slot ?? bank.findIndex((v) => !v);
    if (n >= 0 && n < 32) bank[n] = u;
  }
  return bank;
}
export function writeBank(t: Strip, b: (Unit | undefined)[]) {
  t.rack = b.slice(0, 32).flatMap((u, i) => (u ? [{ ...u, slot: i }] : []));
}
export function reorderSlot(t: Strip, from: number, to: number) {
  if (from === to || from < 0 || to < 0 || to > 31 || from > 31) return;
  const bank = slots(t);
  if (!bank[from]) return;
  if (bank[to]) bank.splice(to, 0, ...bank.splice(from, 1));
  else {
    bank[to] = bank[from];
    bank[from] = undefined;
  }
  writeBank(t, bank);
}
export const firstFree = (t: Strip) => slots(t).findIndex((u) => !u);
export function countSlots(t: Strip, n: number) {
  return Math.min(32, Math.max(t.capacity ?? n, ...(t.rack ?? []).map((u, i) => (u.slot ?? i) + 1)));
}
export function createChain(entries: [Kind, Settings][]) {
  return entries.map(([k, settings], i) => insert(k, i, { settings }));
}
// Transposed direct form II. Use the exact same coefficients to draw the editor response.
export function coefficients(sr: number, v: Settings) {
  return [0, 1, 2].map((i) => {
    const A = 10 ** ([v.bass, v.mid, v.treble][i] / 40),
      w = (2 * Math.PI * clamp([v.lowHz, v.center, v.highHz][i], 5, sr * 0.48)) / sr,
      C = Math.cos(w),
      alpha = Math.sin(w) / (2 * (i === 1 ? v.q : Math.SQRT1_2)),
      B = 2 * Math.sqrt(A) * alpha,
      u = A + 1,
      t = A - 1;
    const [b0, b1, b2, a0, a1, a2] =
      i === 1
        ? [1 + alpha * A, -2 * C, 1 - alpha * A, 1 + alpha / A, -2 * C, 1 - alpha / A]
        : i === 0
          ? [
              A * (u - t * C + B),
              2 * A * (t - u * C),
              A * (u - t * C - B),
              u + t * C + B,
              -2 * (t + u * C),
              u + t * C - B,
            ]
          : [
              A * (u + t * C + B),
              -2 * A * (t + u * C),
              A * (u + t * C - B),
              u - t * C + B,
              2 * (t - u * C),
              u - t * C - B,
            ];
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  });
}
export function response(kind: Kind, v: Settings, sr = 32000) {
  const sections = kind === 'avEQ' ? coefficients(sr, v) : [];
  const alpha = 1 - Math.exp((-2 * Math.PI * v.hz) / sr);
  return (hz: number) => {
    const w = (2 * Math.PI * hz) / sr,
      c = Math.cos(w),
      s = Math.sin(w);
    const amp = (p: number, q: number, r: number) =>
      Math.hypot(p + q * c + r * (c * c - s * s), q * s + 2 * r * c * s);
    const val =
      kind === 'avEQ'
        ? sections.reduce((val, [p, q, r, x, y]) => (val * amp(p, q, r)) / amp(1, x, y), 1)
        : (kind === 'avHigh' ? amp(1 - alpha, alpha - 1, 0) : alpha) / amp(1, alpha - 1, 0);
    return 20 * Math.log10(Math.max(1e-7, val));
  };
}
