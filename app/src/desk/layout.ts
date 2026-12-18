import type { Room } from '@/reel/desk';
import { clamp } from '@/model/math';

/** Layouts are per artist, never part of the project or its undo log. */
export const panels = {
  media: ['Media pool', 'FolderOpen'],
  layers: ['Layers', 'Layers3'],
  clip: ['Inspector', 'SlidersHorizontal'],
  timeline: ['Timeline', 'Clapperboard'],
  catalog: ['Effects', 'Sparkles'],
  parameters: ['Inspector', 'SlidersHorizontal'],
  rack: ['Clip effects', 'Workflow'],
  meters: ['Levels', 'AudioLines'],
  mixer: ['Mixer', 'SlidersVertical'],
  strip: ['Channel', 'SlidersHorizontal'],
  shelves: ['Collections', 'Folder'],
  sounds: ['Sound library', 'AudioWaveform'],
  design: ['Sound design', 'Activity'],
  input: ['Input', 'Mic'],
  recording: ['Recorder', 'Disc'],
  takes: ['Takes', 'Layers'],
  detect: ['Analysis', 'AudioWaveform'],
  cues: ['Cue sheet', 'Bookmark'],
  response: ['Response', 'Activity'],
} as const;
export type Panel = keyof typeof panels;
export const docks = ['left', 'right', 'lower'] as const;
export type Dock = (typeof docks)[number];
export type Place = Dock | 'float';
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Size = Pick<Box, 'w' | 'h'>;
interface Profile {
  left: Panel[];
  right: Panel[];
  lower: Panel[];
  split: number;
  wide?: number;
}
export const profiles: Record<Room, Profile> = {
  Cut: { left: ['media', 'layers'], right: ['clip'], lower: ['timeline'], split: 0.439 },
  Effects: { left: ['catalog', 'media'], right: ['parameters'], lower: ['rack'], split: 0.367, wide: 336 },
  Mixer: { left: ['meters'], right: ['strip'], lower: ['mixer'], split: 0.583, wide: 315 },
  Sounds: { left: ['shelves', 'media'], right: ['design'], lower: ['sounds'], split: 0.487 },
  Record: { left: ['input'], right: ['takes'], lower: ['recording'], split: 0.407 },
  Sync: { left: ['detect'], right: ['response'], lower: ['cues'], split: 0.41, wide: 345 },
};
export const names = Object.keys(profiles) as Room[];
export function choices(tab: Room) {
  return docks.flatMap((d) => profiles[tab][d]);
}
export interface RoomLayout {
  pos: Partial<Record<Panel, Place>>;
  free: Partial<Record<Panel, Box>>;
  active: Partial<Record<Dock, Panel>>;
  hide: Partial<Record<Dock, boolean>>;
  left: number;
  right: number;
  split: number;
  rail: number;
  expanded: boolean;
}
export type Workspace = Record<Room, RoomLayout>;
export function fresh(tab: Room): RoomLayout {
  const pos: RoomLayout['pos'] = {};
  for (const d of docks) for (const p of profiles[tab][d]) pos[p] = d;
  return {
    pos,
    free: {},
    active: {},
    hide: {},
    left: 0,
    right: 0,
    split: profiles[tab].split,
    rail: 232,
    expanded: false,
  };
}
export function cleanWorkspace(value: unknown): Workspace {
  const obj = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const number = (v: unknown, init: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : init;
  const all = {} as Workspace;
  for (const tab of names) {
    const saved = obj(obj(value)[tab]),
      defaults = fresh(tab);
    const next: RoomLayout = {
      ...defaults,
      left: number(saved.left, 0, 0, 950),
      right: number(saved.right, 0, 0, 950),
      split: number(saved.split, defaults.split, 0.12, 0.82),
      rail: number(saved.rail, 232, 96, 520),
      expanded: saved.expanded === true,
    };
    for (const p of choices(tab)) {
      const d = obj(saved.pos)[p];
      if (p !== 'timeline' && (d === 'float' || d === 'left' || d === 'right' || d === 'lower'))
        next.pos[p] = d;
      const rect = obj(obj(saved.free)[p]);
      if (Object.keys(rect).length)
        next.free[p] = {
          x: number(rect.x, 80, 0, 24000),
          y: number(rect.y, 30, 0, 24000),
          w: number(rect.w, 360, 240, 6000),
          h: number(rect.h, 360, 145, 5000),
        };
    }
    for (const d of docks) {
      const p = obj(saved.active)[d];
      if (choices(tab).some((t) => p === t && next.pos[t] === d)) next.active[d] = p as Panel;
      if (obj(saved.hide)[d] === true) next.hide[d] = true;
    }
    all[tab] = next;
  }
  return all;
}
export function docked(tab: Room, l: RoomLayout, d: Dock) {
  return choices(tab).filter((p) => l.pos[p] === d);
}
export function front(tab: Room, l: RoomLayout, d: Dock) {
  const match = docked(tab, l, d);
  return match.find((p) => l.active[d] === p) ?? match[0];
}
export function bounded(b: Box, s: Size) {
  const w = clamp(b.w, Math.min(270, s.w), s.w),
    h = clamp(b.h, Math.min(170, s.h), s.h);
  return { w, h, x: clamp(b.x, 0, s.w - w), y: clamp(b.y, 0, s.h - h) };
}
export function standardFloat(p: Panel, s: Size, index: number): Box {
  const wide = ['timeline', 'mixer', 'rack', 'sounds', 'recording', 'cues'].includes(p);
  const w = wide ? Math.min(s.w * 0.77, 945) : Math.min(s.w * 0.4, 370),
    h = wide ? Math.min(s.h * 0.63, 525) : Math.min(s.h * 0.83, 625);
  return bounded({ x: (s.w - w) * 0.56 + index * 21, y: 40 + index * 18, w, h }, s);
}
export const asPosition = (b: Box) => ({
  left: Math.round(b.x),
  top: Math.round(b.y),
  width: Math.round(b.w),
  height: Math.round(b.h),
});
export function dropTarget(x: number, y: number, { w, h }: Size): Place {
  if (y > h * 0.755) return 'lower';
  if (x < Math.min(w * 0.235, 310)) return 'left';
  if (x > w - Math.min(w * 0.235, 310)) return 'right';
  return 'float';
}
export function arrange(
  tab: Room,
  l: RoomLayout,
  s: Size,
  solo?: Panel,
  mobileTab?: Panel,
  large = false,
  bar = 0,
  split?: number,
  collapsedMobile = false
) {
  const { w } = s,
    h = Math.max(1, s.h - bar),
    mobile = w < 880 || h < 370;
  const deck = profiles[tab];
  const phone: Panel[] = [...deck.lower, ...deck.left, ...deck.right];
  const phoneTabs = tab === 'Effects' ? phone.filter((p) => p !== 'parameters') : phone;
  const chosen = phoneTabs.find((p) => p === mobileTab) ?? phoneTabs[0];
  const focus = solo || (large ? (mobile ? chosen : (front(tab, l, 'lower') ?? deck.lower[0])) : undefined);
  const active = (d: Dock) => !mobile && !focus && !l.hide[d] && front(tab, l, d);
  const center = Math.min(w * 0.43, 424),
    gap = 4;
  const maxSide = Math.min(w * 0.42, w - center - 232);
  let left = active('left') ? Math.round(clamp(l.left || clamp(w * 0.19, 227, 331), 212, maxSide)) : 0;
  let right = active('right')
    ? Math.round(
        clamp(
          l.right || clamp(w * 0.224, 261, deck.wide ?? 329),
          243,
          Math.max(243, Math.min(w * 0.44, w - center - 212))
        )
      )
    : 0;
  if (left + right > w - center) {
    const extra = left + right - w + center;
    left -= Math.min(left - 210, Math.ceil(extra * 0.55));
    right = Math.floor(w - center - left);
  }
  const adaptive = tab !== 'Cut' && !focus;
  const collapsed = mobile ? 43 : h < 580 ? 48 : 61;
  const rail = adaptive
    ? l.expanded
      ? Math.round(clamp(l.rail, Math.min(h * 0.29, 166), h * 0.43))
      : collapsed
    : 0;
  const area = Math.max(1, h - rail);
  const minViewer = Math.min((mobile ? 0.36 : 0.38) * area, mobile ? 220 : 204);
  const lower = focus
    ? h
    : mobile && collapsedMobile
      ? 0
      : mobile
        ? Math.round(Math.min(area - minViewer, area * (w > h ? 0.55 : 0.605)))
        : active('lower')
          ? Math.round(
              clamp(
                split === undefined ? l.split * area : area - Math.floor(s.h * split) - 2,
                Math.min(167, area * 0.44),
                area - minViewer
              )
            )
          : 0;
  const vh = Math.max(0, area - lower);
  const boxes: Record<Dock, Box> = {
    left: { x: 0, y: 0, w: Math.max(0, left - gap), h: Math.max(0, vh - (lower ? gap : 0)) },
    right: { x: w - right + gap, y: 0, w: Math.max(0, right - gap), h: Math.max(0, vh - (lower ? gap : 0)) },
    lower: { x: 0, y: vh, w, h: lower },
  };
  const viewer = { x: left, y: 0, w: w - right - left, h: Math.max(0, vh - (lower ? gap : 0)) };
  // A landscape phone cannot stack a usable picture, tool row and timeline.
  // Share the available height between a left monitor and the active panel.
  const sideBySide = mobile && !collapsedMobile && !focus && w >= 568 && h < 432 && w > 1.4 * h;
  if (sideBySide) {
    viewer.w = Math.round(clamp(0.44 * w, 264, w - 291));
    viewer.h = area;
    const x = viewer.w + gap;
    boxes.lower = { x, y: 0, w: w - x, h: area };
  }
  const navY = sideBySide || focus ? 0 : vh;
  if (sideBySide || focus) viewer.y += bar;
  boxes.lower.y += bar;
  const strip = { x: 0, y: h + bar - rail, w, h: rail };
  function get(p: Panel) {
    if (focus) return focus === p ? { x: 0, y: bar, w, h } : undefined;
    if (mobile) return !collapsedMobile && chosen === p ? boxes.lower : undefined;
    const d = l.pos[p];
    if (d === 'float') return bounded(l.free[p] ?? standardFloat(p, s, 0), s);
    return d && active(d) === p ? boxes[d] : undefined;
  }
  return {
    viewer,
    boxes,
    get,
    strip,
    area,
    phoneTabs,
    mobile,
    focus,
    chosen,
    left,
    right,
    lower,
    sideBySide,
    navY,
  };
}
