import type { Layer, Scene } from '@/model/types';
import type { Strip, Cut } from './types';
import { clamp, uid } from '@/model/math';
export const isClip = (l?: Layer) => !!l && (l.type === 'video' || l.type === 'audio');
export const laneId = (l: Layer) => l.reel?.lane ?? l.id;
export const strip = (id: string, kind: Strip['kind'], name: string): Strip => ({
  id,
  kind,
  name,
  level: 0,
  pan: 0,
});
export const during = (l: Layer, f: number) => f >= l.in && f < l.out;
export function pair(l: Layer, sc: Scene) {
  return l.reel?.pair ? sc.layers.find((b) => b.id === l.reel!.pair && b.reel?.pair === l.id) : undefined;
}
export function team(l: Layer, sc: Scene) {
  const b = pair(l, sc);
  return b ? [l, b] : [l];
}
export function tracks(sc: Scene) {
  const map = new Map(
    (sc.mix ?? []).filter((s) => s.kind === 'audio' || s.kind === 'video').map((s) => [s.id, s])
  );
  for (const l of sc.layers)
    if (isClip(l) && !map.has(laneId(l)))
      map.set(laneId(l), strip(laneId(l), l.type === 'video' ? 'video' : 'audio', l.name));
  return [...map.values()].sort((a, b) => Number(b.kind === 'video') - Number(a.kind === 'video'));
}
export function addLane(sc: Scene, video: boolean, name?: string) {
  const kind = video ? 'video' : 'audio',
    n = tracks(sc).filter((t) => t.kind === kind).length + 1;
  const lane = strip(uid(), kind, name ?? `${video ? 'Video' : 'Audio'} ${String(n).padStart(2, '0')}`);
  (sc.mix ??= []).push(lane);
  return lane;
}
export const ordered = (sc: Scene, id: string) =>
  sc.layers.filter((l) => isClip(l) && laneId(l) === id).sort((a, b) => a.in - b.in || a.out - b.out);
export function previous(sc: Scene, l: Layer) {
  const list = ordered(sc, laneId(l));
  return list[list.findIndex((a) => a.id === l.id) - 1];
}
export function handles(l: Layer) {
  const rate = l.rate || 1;
  if (rate <= 0 || l.remap) return { before: 0, after: 0 };
  if (l.freeze != null || l.cycle === 'Loop' || l.cycle === 'Ping-pong') return { before: 3600, after: 3600 };
  return {
    before: Math.max(0, Math.floor((l.offset || 0) / rate + 1e-7)),
    after: Math.max(0, Math.floor(((l.srcLength || 0) - (l.offset || 0)) / rate + 1e-7) - (l.out - l.in)),
  };
}
export function available(a: Layer, b: Layer) {
  const overlap = a.out - b.in;
  const head = Math.min(handles(b).before, Math.max(0, a.out - a.in));
  const tail = Math.min(handles(a).after, Math.max(0, b.out - b.in));
  const common = Math.min(head, tail);
  return {
    overlap: overlap > 0 && a.in < b.in && a.out < b.out ? overlap : 0,
    handles: overlap === 0 ? common * 2 + (head !== tail ? 1 : 0) : 0,
    head,
    tail,
    gap: Math.max(0, -overlap),
  };
}
export interface Cross {
  start: number;
  end: number;
  first: string;
  last: string;
  cut: Cut;
  front: boolean;
}
/** Keep the cut and trim points intact. Extension frames exist only while
 * decoding a transition. Sound and picture can use different handles. */
export function crossing(sc: Scene, a: Layer, b: Layer, cut: Cut, sound = false): Cross | undefined {
  const ab = available(a, b),
    isOverlap = cut.via === 'Overlap',
    total = isOverlap ? ab.overlap : ab.handles;
  if (total < 1) return;
  const size = clamp(sound ? cut.sound : cut.picture, 0, total);
  const centre = isOverlap ? Math.floor((a.out + b.in) / 2) : b.in;
  const left = isOverlap
    ? Math.floor(size / 2)
    : Math.max(size - ab.tail, Math.min(ab.head, Math.floor(size / 2)));
  const start = centre - left;
  return {
    start,
    end: start + size,
    first: a.id,
    last: b.id,
    cut,
    front: sc.layers.findIndex((l) => l.id === b.id) < sc.layers.findIndex((l) => l.id === a.id),
  };
}
export function cutsFor(l: Layer, sc: Scene, audio = false) {
  const out: Cross[] = [];
  if (!isClip(l)) return out;
  const pic = audio && l.type === 'audio' ? pair(l, sc) : undefined;
  const who = pic ?? l;
  for (const b of sc.layers) {
    const c = b.reel?.cut;
    if (!c || (b.id !== who.id && c.from !== who.id)) continue;
    const a = sc.layers.find((t) => t.id === c.from);
    if (!a || laneId(a) !== laneId(b) || a.reel?.reference || b.reel?.reference) continue;
    const x = crossing(sc, a, b, c, audio);
    if (x) out.push(x);
  }
  return out;
}
export function mediaActive(l: Layer, f: number, sc: Scene, sound = false) {
  if (during(l, f)) return true;
  if (!isClip(l)) return false;
  return cutsFor(l, sc, sound).some((c) => c.cut.via === 'Handles' && f >= c.start && f < c.end);
}
export function progress(c: Cross, f: number) {
  return c.end === c.start ? +(f >= c.start) : clamp((f - c.start) / (c.end - c.start), 0, 1);
}
export function crossGain(sides: Cross[], id: string, f: number) {
  let gain = 1;
  for (const c of sides) {
    const p = progress(c, f),
      a = c.last === id ? p : 1 - p;
    gain *= c.cut.curve === 'Linear' ? a : Math.sin(a * Math.PI * 0.5);
  }
  return gain;
}
/** Request the chosen picture just inside its interval. WebM timestamps are
 * rounded to milliseconds, and seeking at n / fps (even plus 0.1 ms) can
 * return the previous picture. Never move the actual edit or audio clock. */
export function videoTime(frame: number, fps: number, duration: number) {
  const n = Math.round(frame);
  if (n <= 0) return 0;
  return clamp(n / fps + Math.min(0.002, 0.5 / fps), 0, Math.max(0, duration - 0.001));
}
/** Nominal cut frames and sub-frame audio samples use the same mapping. */
export function sourceAt(l: Layer, f: number) {
  return (f - l.in) * (l.rate ?? 1) + (l.offset ?? 0);
}
export function trimmed(l: Layer, edge: 'in' | 'out', f: number) {
  const avail = handles(l);
  if (edge === 'in') return clamp(Math.round(f), Math.max(0, l.in - avail.before), l.out - 1);
  return clamp(Math.round(f), l.in + 1, l.out + avail.after);
}
export function fitVideo(w: number, h: number, sc: Scene, how: 'Fit' | 'Fill' | 'Actual') {
  const sx = sc.w / w,
    sy = sc.h / h;
  return {
    x: sc.w / 2,
    y: sc.h / 2,
    sx: 100 * (how === 'Actual' ? 1 : how === 'Fit' ? Math.min(sx, sy) : Math.max(sx, sy)),
    sy: 100 * (how === 'Actual' ? 1 : how === 'Fit' ? Math.min(sx, sy) : Math.max(sx, sy)),
  };
}
