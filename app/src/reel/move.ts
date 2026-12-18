import { useLayout } from '@/desk/prefs';
import { nearestBeat, useAuto } from '@/desk/automation';
import type { PointerEvent as ReactPointer } from 'react';
import { gesture } from '@/app/gesture';
import { refresh } from '@/app/workspace';
import { say } from '@/app/overlays';
import { clamp, copy } from '@/model/math';
import { val } from '@/model/interpolate';
import { insertKey, prop } from '@/model/tracks';
import type { Layer, Scene } from '@/model/types';
import { editor, readUI, selectLayer, patchUI } from '@/state/editor';
import { scene, L } from '@/state/access';
import { begin, commit, mutate } from '@/state/history';
import { pause, go } from '@/engine/transport';
import { paintPreview } from '@/engine/compositor';
import { split } from '@/commands/edit';
import { dbAt } from './Frames';
import { laneId, isClip, team } from './timing';
import { keepOverlap, shiftTeam, squeeze, editableTeam } from './ops';
import { desk, useDesk } from './desk';

export function snapClip(sc: Scene, f: number, px: number, l?: Layer, length = 0) {
  const ui = readUI();
  let hit = Math.round(f),
    gap = Math.min(8, 8 / px);
  if (!ui.snap) return hit;
  const compare = (n: number) => {
    for (const offset of length ? [0, length] : [0]) {
      const dist = Math.abs(n - f - offset);
      if (dist < gap) {
        gap = dist;
        hit = n - offset;
      }
    }
  };
  if (ui.snapMarkers) {
    const { guides } = useLayout.getState();
    for (const m of sc.markers) if (guides || !m.sync) compare(m.f);
    if (guides) {
      const { tempo, origin } = useAuto.getState();
      for (const at of length ? [f, f + length] : [f]) {
        const tick = nearestBeat(sc, tempo, origin, at);
        if (tick !== undefined && tick >= 0 && tick < sc.n) compare(tick);
      }
    }
  }
  if (ui.snapPlayhead) compare(ui.frame);
  const ids = l ? new Set(team(l, sc).map((t) => t.id)) : undefined;
  for (const t of sc.layers) {
    if (ids?.has(t.id)) continue;
    if (ui.snapEdges && isClip(t)) {
      compare(t.in);
      compare(t.out);
    }
    if (ui.snapKeys) for (const track of Object.values(t.props)) for (const key of track.keys) compare(key.f);
  }
  return hit;
}
export function scrub(e: ReactPointer, px: number, range = false) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  pause();
  const el = e.currentTarget as HTMLElement;
  const at = (x: number) => clamp(Math.floor((x - el.getBoundingClientRect().left) / px), 0, scene().n - 1);
  const a = at(e.clientX),
    select = range || e.shiftKey;
  if (!select) {
    patchUI({ range: null });
    go(a, false, true);
  }
  const move = (b: number) => {
    if (select) patchUI({ range: { a: Math.min(a, b), b: Math.max(a, b) + 1, ids: readUI().sel } });
    go(b, false, !select);
  };
  gesture(
    e.nativeEvent,
    (_dx, _dy, ev) => move(at(ev.clientX)),
    (did) => {
      if (select && !did) move(a);
    },
    select ? 'crosshair' : 'ew-resize',
    1
  );
}
export function drawVolume(l: Layer, a: number, x: number, b: number, y: number) {
  const t = prop(l, 'level'),
    lo = Math.min(a, b),
    hi = Math.max(a, b);
  if (!t.keys.length) {
    insertKey(l, 'level', l.in, t.v, 'Linear');
    insertKey(l, 'level', l.out - 1, t.v, 'Linear');
  }
  t.keys = t.keys.filter((k) => k.f < lo || k.f > hi);
  insertKey(l, 'level', a, x, 'Linear');
  insertKey(l, 'level', b, y, 'Linear');
}
export type Drag = 'in' | 'out' | 'fadeIn' | 'fadeOut' | 'body';
export function moveDown(e: ReactPointer, id: string, px: number, handle: Drag) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const sc = scene(),
    l = L(id);
  if (!l) return;
  const { tool } = useDesk.getState();
  if (tool === 'Range' || tool === 'Blade') pause();
  const block = e.currentTarget.closest<HTMLElement>('[data-clip-id]')!,
    rect = block.getBoundingClientRect();
  if (tool === 'Range' && handle === 'body') {
    const base = block.parentElement!.getBoundingClientRect();
    const start = clamp(Math.floor((e.clientX - base.left) / px), 0, sc.n - 1);
    const move = (f: number) => {
      const end = clamp(f, 0, sc.n - 1);
      patchUI({ range: { a: Math.min(start, end), b: Math.max(start, end) + 1, ids: [id] } });
      go(end, false);
    };
    move(start);
    gesture(e.nativeEvent, (dx) => move(start + Math.round(dx / px)), undefined, 'crosshair');
    return;
  }
  const orig = copy(l);
  const at = (x: number) => clamp(orig.in + Math.floor((x - rect.left) / px), orig.in, orig.out - 1);
  selectLayer(id);
  patchUI({ section: 'sound', tool: 'select' });
  desk({ lane: laneId(l), strip: laneId(l) });
  if (!editableTeam(sc, l)) {
    if (!editor().playing) go(at(e.clientX));
    return;
  }
  const wave = block.querySelector('canvas[aria-label="Clip waveform"]')?.getBoundingClientRect();
  if (handle === 'body' && tool === 'Blade') {
    const f = e.altKey ? at(e.clientX) : snapClip(sc, at(e.clientX), px, l);
    if (f <= l.in || f >= l.out) return say('Cut inside a clip · hold Alt to ignore snapping', 'Info');
    go(f, false);
    mutate(() => split(l, f), 'Clip split');
    return;
  }
  if (handle === 'body' && tool === 'Volume') {
    if (!wave) return say('Draw on a sound row or combined clip', 'Info');
    const db = (y: number) => dbAt((y - wave.top) / Math.max(1, wave.height));
    let a = at(e.clientX),
      x = db(e.clientY);
    begin();
    drawVolume(l, a, x, a, x);
    editor().publishDraft();
    gesture(
      e.nativeEvent,
      (_dx, _dy, ev) => {
        const b = at(ev.clientX),
          y = db(ev.clientY);
        drawVolume(l, a, x, b, y);
        a = b;
        x = y;
      },
      () => commit('Volume keys drawn'),
      'crosshair',
      1,
      abort
    );
    return;
  }
  const ripple = readUI().ripple && ['in', 'out'].includes(handle);
  const all = ripple ? sc.layers.filter(isClip) : team(l, sc);
  const saved = all.map((t) => copy(t)),
    work = copy(sc.work),
    n = sc.n,
    markers = copy(sc.markers);
  function abort() {
    editor().cancelEdit();
    refresh();
  }
  function restore() {
    sc.n = n;
    sc.work = copy(work);
    sc.markers = copy(markers);
    for (const [i, t] of all.entries()) Object.assign(t, copy(saved[i]));
  }
  gesture(
    e.nativeEvent,
    (dx, _dy, ev, first) => {
      if (first) begin();
      else restore();
      const dt = dx / px,
        span = orig.out - orig.in;
      if (handle === 'fadeIn' || handle === 'fadeOut') {
        l[handle] = clamp(Math.round((orig[handle] ?? 0) + dt * (handle === 'fadeIn' ? 1 : -1)), 0, span);
      } else if (handle === 'in' || handle === 'out') {
        const f = orig[handle] + dt;
        squeeze(sc, l, handle, ev.altKey ? Math.round(f) : snapClip(sc, f, px, l), ripple);
      } else {
        const f = orig.in + dt;
        shiftTeam(sc, l, (ev.altKey ? Math.round(f) : snapClip(sc, f, px, l, span)) - orig.in);
        const dest = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-lane]');
        if (dest?.dataset.kind === l.type && dest.dataset.lane) (l.reel ??= {}).lane = dest.dataset.lane;
      }
      paintPreview(true);
    },
    (did) => {
      if (!did) {
        if (!editor().playing) go(at(e.clientX), false, true);
        return;
      }
      if (!handle.startsWith('fade')) keepOverlap(sc, l);
      commit();
    },
    handle === 'body' ? 'grabbing' : 'ew-resize',
    3,
    abort
  );
}
export function volumeKey(id: string) {
  const l = L(id);
  if (!l || l.lock) return;
  const f = readUI().frame;
  if (f < l.in || f >= l.out) return say('Move the playhead inside the audio clip', 'Info');
  mutate(() => insertKey(l, 'level', f, val(l, 'level', f, scene()), 'Linear'), 'Volume key added');
}
