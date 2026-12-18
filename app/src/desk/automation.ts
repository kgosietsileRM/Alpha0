import { create } from 'zustand';
import { clamp, rnd } from '@/model/math';
import { insertKey, prop } from '@/model/tracks';
import type { Layer, Scene } from '@/model/types';
import { fxKey, processors } from '@/reel/specs';
import type { Unit } from '@/reel/types';
import { laneId, ordered } from '@/reel/timing';
export interface Envelope {
  key: string;
  title: string;
  short: string;
  color: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  initial: number;
  effect?: string;
  param?: string;
}
export function controls(u: Unit): Envelope[] {
  const spec = processors[u.kind];
  return Object.entries(spec.params).map(([k, [short, min, max, initial, unit, step]]) => ({
    key: fxKey(u, k),
    title: spec.title + ' · ' + short,
    short,
    color: spec.type === 'audio' ? '#67c9fa' : '#c3a2ff',
    min,
    max,
    initial,
    step: step ?? 1,
    unit: unit ?? '',
    effect: u.id,
    param: k,
  }));
}
export function channelsFor(l: Layer): Envelope[] {
  const list: Envelope[] = [];
  if (!l.reel?.silent)
    list.push(
      {
        key: 'level',
        title: 'Volume',
        short: 'Volume',
        min: -60,
        max: 12,
        step: 0.5,
        initial: 0,
        unit: 'dB',
        color: '#6de0c2',
      },
      {
        key: 'pan',
        title: 'Pan',
        short: 'Pan',
        min: -100,
        max: 100,
        step: 1,
        initial: 0,
        unit: '%',
        color: '#f3bd70',
      }
    );
  if (l.type === 'video')
    list.push({
      key: 'opacity',
      title: 'Opacity',
      short: 'Opacity',
      min: 0,
      max: 100,
      step: 1,
      initial: 100,
      unit: '%',
      color: '#94bbff',
    });
  return [...list, ...(l.reel?.rack ?? []).flatMap(controls)];
}
export function quantize(c: Envelope, value: number) {
  return rnd(clamp(c.min + Math.round((value - c.min) / c.step) * c.step, c.min, c.max), 5);
}
/** Source offsets never enter automation. One value per *scene* frame. */
export function movePoint(
  l: Layer,
  c: Envelope,
  old: number | undefined,
  f: number,
  v: number,
  limit: number
) {
  const t = prop(l, c.key),
    to = clamp(Math.round(f), l.in, Math.min(l.out, limit) - 1);
  if (to < l.in) return;
  const key = old === undefined ? undefined : t.keys.find((a) => a.f === old);
  if (key) {
    t.keys = t.keys.filter((a) => a === key || a.f !== to);
    key.f = to;
    key.v = quantize(c, v);
    t.keys.sort((a, b) => a.f - b.f);
  } else insertKey(l, c.key, to, quantize(c, v), 'Linear');
  return to;
}
export function ticks(sc: Pick<Scene, 'n' | 'fps'>, bpm: number, start: number) {
  if (!Number.isFinite(bpm) || bpm < 20 || bpm > 500 || !Number.isFinite(start)) return [];
  const step = (60 * sc.fps) / bpm,
    offset = ((start % step) + step) % step;
  if (step <= 0 || !Number.isFinite(step)) return [];
  const skip = Math.max(1, Math.ceil(sc.n / step / 4096));
  const hits = new Set<number>();
  for (let i = 0; offset + i * step < sc.n; i += skip) {
    const f = Math.round(offset + i * step);
    if (f < sc.n) hits.add(f);
  }
  return [...hits];
}
export function nearestBeat(sc: Pick<Scene, 'fps'>, bpm: number, origin: number, f: number) {
  if (bpm < 20 || bpm > 500) return;
  const unit = (60 * sc.fps) / bpm;
  return Math.round(origin + Math.round((f - origin) / unit) * unit);
}
interface Auto {
  channels: Record<string, string[]>;
  property: string;
  tempo: number;
  origin: number;
}
export const useAuto = create<Auto>(() => ({ channels: {}, property: '', tempo: 0, origin: 0 }));
export const automate = useAuto.setState;
export const HEIGHT = 100;
export function shown(sc: Scene, id: string, selected: Layer | undefined, a: Auto) {
  const keys = a.channels[id] ?? [],
    layers = ordered(sc, id),
    clip = selected && laneId(selected) === id ? selected : layers[0];
  if (!clip || !layers.length) return;
  const list = channelsFor(clip);
  const rows = keys.map((k) => list.find((c) => c.key === k)).filter((t): t is Envelope => !!t);
  if (!rows.length && keys.length && list.length) rows.push(list[0]);
  return { clip, list, rows };
}
export function setRows(id: string, keys: string[]) {
  automate((s) => ({ channels: { ...s.channels, [id]: [...new Set(keys)] } }));
}
