import { say } from '@/app/overlays';
import { layerFromMedia, moveClip, shiftLayer, trim } from '@/commands/edit';
import { sources } from '@/engine/compositor';
import type { Layer, MediaItem, Scene } from '@/model/types';
import { clamp, copy, uid } from '@/model/math';
import { prop } from '@/model/tracks';
import { L, cur, scene } from '@/state/access';
import { readUI, selectLayer, patchUI } from '@/state/editor';
import { mutate } from '@/state/history';
import { growScene, MAX_FRAMES } from '@/timeline/duration';
import {
  addLane,
  available,
  fitVideo,
  isClip,
  laneId,
  ordered,
  pair,
  previous,
  team,
  tracks,
  trimmed,
} from './timing';
import { fxKey, processors } from './specs';
import type { Cut, Place } from './types';

export function companions(sc: Scene, clips: Layer[]) {
  return [...new Set(clips.flatMap((l) => team(l, sc)))];
}
export function editableTeam(sc: Scene, l?: Layer): l is Layer {
  if (!l) return false;
  if (team(l, sc).some((t) => t.lock)) {
    say('Unlock both picture and sound before editing their timing', 'Lock');
    return false;
  }
  return true;
}
export function patchClip(id: string, apply: (layer: Layer, sc: Scene) => void, info?: string) {
  const l = L(id),
    sc = scene();
  if (!editableTeam(sc, l)) return;
  mutate(() => apply(l, sc), info);
}
function join(a: Layer, b: Layer) {
  (a.reel ??= {}).pair = b.id;
  (b.reel ??= {}).pair = a.id;
}
export function unlink(sc: Scene, l: Layer) {
  const b = pair(l, sc);
  if (l.reel) delete l.reel.pair;
  if (b?.reel) delete b.reel.pair;
}
// Rejoin only an unambiguous matching pair. Matching file names alone are
// unsafe when different edits of the same asset share a scene.
export function partner(sc: Scene, clip: Layer) {
  if (!isClip(clip) || clip.reel?.pair) return;
  const candidates = sc.layers.filter(
    (t) =>
      isClip(t) &&
      !t.reel?.pair &&
      t.type !== clip.type &&
      (t.type === 'video' ? t : clip).reel?.silent &&
      t.src === clip.src &&
      t.in === clip.in &&
      t.out === clip.out &&
      (t.offset ?? 0) === (clip.offset ?? 0) &&
      (t.rate ?? 1) === (clip.rate ?? 1) &&
      !!t.reverse === !!clip.reverse &&
      t.freeze == clip.freeze &&
      (t.cycle ?? 'None') === (clip.cycle ?? 'None') &&
      !!t.remap === !!clip.remap &&
      (!t.remap || JSON.stringify(t.props.source) === JSON.stringify(clip.props.source))
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}
export function linkMatched(sc: Scene, l: Layer) {
  const p = partner(sc, l);
  if (!p || l.lock || p.lock) return;
  join(l, p);
  setReference(l, sc, !!(l.type === 'video' ? l : p).reel?.reference);
}
export function setReference(l: Layer, sc: Scene, on: boolean) {
  for (const a of team(l, sc)) (a.reel ??= {}).reference = on;
}
export function findSoundLane(sc: Scene, pictureLane: string) {
  const mate = ordered(sc, pictureLane)
    .map((t) => pair(t, sc))
    .find((x) => x?.type === 'audio');
  return mate ? laneId(mate) : undefined;
}
export function detach(sc: Scene, l: Layer, linked = false, lane?: string) {
  if (l.type !== 'video' || !sources[l.src]?.channels || pair(l, sc)) return;
  const dest = lane ?? (linked ? findSoundLane(sc, laneId(l)) : undefined) ?? addLane(sc, false).id;
  const audio = layerFromMedia({ type: 'audio', id: l.src, name: l.name + ' · Sound' }, l.in, l.id);
  for (const field of [
    'in',
    'out',
    'offset',
    'srcLength',
    'rate',
    'reverse',
    'cycle',
    'freeze',
    'remap',
    'fadeIn',
    'fadeOut',
    'muted',
  ] as const)
    Object.assign(audio, { [field]: l[field] });
  audio.reel = { lane: dest, reference: l.reel?.reference };
  for (const key of ['level', 'pan', 'source'])
    if (l.props[key]) {
      audio.props[key] = copy(l.props[key]);
      if (key !== 'source') delete l.props[key];
    }
  const effects = l.reel?.rack?.filter((x) => processors[x.kind].type === 'audio') ?? [];
  if (effects.length) {
    audio.reel.rack = effects;
    l.reel!.rack = l.reel!.rack!.filter((u) => !effects.includes(u));
    for (const u of effects)
      for (const k of Object.keys(processors[u.kind].params)) {
        const key = fxKey(u, k);
        audio.props[key] = l.props[key];
        delete l.props[key];
      }
  }
  (l.reel ??= {}).silent = true;
  l.fadeIn = l.fadeOut = 0;
  if (linked) join(l, audio);
  selectLayer(l.id);
  return audio;
}
export function sourceLength(m: MediaItem, sc: Scene) {
  return Math.max(1, Math.ceil((m.duration || 1 / sc.fps) * sc.fps - 1e-6));
}
export function replaceClip(sc: Scene, l: Layer, m: MediaItem) {
  const length = sourceLength(m, sc);
  for (const t of team(l, sc)) {
    if (t.reel?.takes && !t.reel.takes.includes(m.id)) {
      delete t.reel.takes;
      delete t.reel.takeStarts;
    }
    t.src = m.id;
    t.srcLength = length;
    const rate = t.rate || 1;
    t.offset = clamp(t.offset || 0, 0, Math.max(0, length - rate * (t.out - t.in)));
    if (!t.remap && t.freeze == null && (!t.cycle || t.cycle === 'None'))
      t.out = Math.min(t.out, t.in + Math.max(1, Math.ceil((length - t.offset) / rate)));
  }
}
export function applyFit(l: Layer, sc: Scene, choice: 'Fit' | 'Fill' | 'Actual') {
  const src = sources[l.src];
  if (!src?.w || !src.h) return;
  const fit = fitVideo(src.w, src.h, sc, choice);
  for (const [k, v] of Object.entries(fit)) {
    const p = prop(l, k);
    if (p.keys.length) continue;
    p.v = v;
  }
}
export function insertClip(m: MediaItem, options: Place) {
  const sc = scene(),
    sound = options.mode === 'Sound only' || m.type === 'audio';
  const lane =
    tracks(sc).find((t) => t.id === options.lane && t.kind === (sound ? 'audio' : 'video')) ??
    addLane(sc, !sound);
  const length = sourceLength(m, sc),
    start = clamp(Math.round(options.start || 0), 0, length - 1),
    end = clamp(Math.round(options.end ?? length), start + 1, length);
  const f = clamp(Math.round(options.frame), 0, MAX_FRAMES - 1);
  const target = options.at ?? ordered(sc, lane.id)[0]?.id;
  const l = layerFromMedia(
    { ...m, type: sound ? 'audio' : 'video', duration: (end - start) / sc.fps },
    f,
    target
  );
  l.srcLength = length;
  l.offset = start;
  l.reel = {
    lane: lane.id,
    reference: !!options.reference,
    silent: !sound && options.mode === 'Picture only',
  };
  if (!sound && options.mode === 'Linked rows') detach(sc, l, true);
  if (!sound) applyFit(l, sc, 'Fit');
  keepOverlap(sc, l);
  selectLayer(l.id);
  patchUI({ section: 'sound', tool: 'select' });
  return l;
}
export function splitMedia(l: Layer, f: number, cut: (layer: Layer, f: number) => Layer | undefined) {
  const sc = scene(),
    a = pair(l, sc);
  if (!editableTeam(sc, l) || (a && !(f > a.in && f < a.out))) return;
  const piece = (t: Layer) => {
    (t.reel ??= {}).lane = laneId(t);
    const tail = cut(t, f);
    if (!tail) return;
    if (tail.reel) {
      delete tail.reel.cut;
      delete tail.reel.pair;
    }
    for (const v of sc.layers) if (v.reel?.cut?.from === t.id) v.reel.cut.from = tail.id;
    for (const m of sc.markers) if (m.sync === 'Beat' && m.layer === t.id && m.f >= f) m.layer = tail.id;
    t.fadeOut = 0;
    tail.fadeIn = 0;
    return tail;
  };
  const b = piece(l);
  if (!b) return;
  const c = a && piece(a);
  if (c) join(b, c);
  selectLayer(b.id);
  return b;
}
export function makeCut(a: Layer, b: Layer, via: Cut['via'], picture = 12, sound = 8): Cut {
  const limits = available(a, b),
    max = Math.min(3600, via === 'Overlap' ? limits.overlap : limits.handles);
  return {
    from: a.id,
    via,
    kind: 'Dissolve',
    picture: clamp(picture, 0, max),
    sound: clamp(sound, 0, max),
    curve: 'Equal power',
  };
}
/** Overlap gestures create a transition at the boundary without inserting
 * time. Dragging it apart retires only that transition. */
export function keepOverlap(sc: Scene, l: Layer) {
  const main = l.type === 'audio' ? (pair(l, sc) ?? l) : l;
  const list = ordered(sc, laneId(main));
  for (const [i, b] of list.entries()) {
    const a = list[i - 1],
      c = b.reel?.cut;
    if (c && c.from !== a?.id) delete b.reel!.cut;
    if (!a || (a !== main && b !== main) || b.lock) continue;
    const { overlap, handles } = available(a, b);
    if (overlap) {
      const cap = Math.min(overlap, 3600);
      const cut = makeCut(a, b, 'Overlap', cap, cap);
      if (c && c.from === a.id) {
        if (c.via === 'Overlap') {
          cut.picture = Math.min(c.picture, cap);
          cut.sound = Math.min(c.sound, cap);
        }
        cut.kind = c.kind;
        cut.curve = c.curve;
      }
      (b.reel ??= {}).cut = cut;
    } else if (c) {
      if (!handles || c.via === 'Overlap') delete b.reel!.cut;
      else {
        c.picture = Math.min(handles, c.picture);
        c.sound = Math.min(handles, c.sound);
      }
    }
  }
}
export function cutTarget(sc: Scene, l: Layer) {
  const pic = l.type === 'audio' ? (pair(l, sc) ?? l) : l;
  const left = previous(sc, pic);
  if (left) return { a: left, b: pic };
  const next = ordered(sc, laneId(pic))[1];
  return { a: pic, b: next };
}
export function shiftTeam(sc: Scene, l: Layer, delta: number) {
  const all = team(l, sc);
  const d = clamp(
    Math.round(delta),
    Math.max(...all.map((t) => -t.in)),
    Math.min(...all.map((t) => MAX_FRAMES - t.out))
  );
  for (const t of all) moveClip(t, d);
  for (const m of sc.markers) if (all.some((t) => m.layer === t.id)) m.f += d;
  // Dragging past the current end grows the timeline instead of stranding
  // the clip outside the visible board.
  growScene(sc, Math.max(...all.map((t) => t.out)));
}
/** Last frame occupied by any clip (picture or sound), or the scene length
 * when the timeline is empty. The anchor for end-of-timeline actions. */
export function roomEnd(sc: Scene) {
  let end = 0;
  for (const t of sc.layers) if (isClip(t)) end = Math.max(end, t.out);
  return end || sc.n;
}
function following(sc: Scene, l: Layer, edge: number) {
  const rows = new Set(team(l, sc).map(laneId));
  const list = companions(
    sc,
    sc.layers.filter((t) => isClip(t) && rows.has(laneId(t)) && t.in >= edge)
  );
  return list.filter((t) => !team(l, sc).includes(t));
}
function nudgeAfter(sc: Scene, list: Layer[], delta: number) {
  if (!delta || !list.length) return;
  if (list.some((t) => t.lock || t.in + delta < 0 || t.out + delta > MAX_FRAMES)) return false;
  for (const t of list) {
    shiftLayer(t, delta);
    growScene(sc, t.out);
  }
  for (const m of sc.markers) if (list.some((t) => m.layer === t.id)) m.f += delta;
  return true;
}
export function squeeze(sc: Scene, l: Layer, edge: 'in' | 'out', f: number, ripple = readUI().ripple) {
  const t = trimmed(l, edge, f),
    delta = t - l[edge];
  if (!delta) return;
  if (ripple && nudgeAfter(sc, following(sc, l, l.out), edge === 'out' ? delta : -delta) === false) return;
  for (const b of team(l, sc)) {
    trim(b, edge === 'in' ? 'l' : 'r', t);
    if (ripple && edge === 'in') {
      shiftLayer(b, -delta);
      for (const m of sc.markers) if (m.layer === b.id && m.sync === 'Beat') m.f -= delta;
    }
  }
}
export function closeRemoved(sc: Scene, ids: string[]) {
  const remove = sc.layers.filter((t) => ids.includes(t.id) && isClip(t)).sort((a, b) => b.in - a.in);
  const seen = new Set<string>();
  for (const t of remove) {
    if (seen.has(t.id)) continue;
    team(t, sc).forEach((v) => seen.add(v.id));
    const list = following(sc, t, t.out).filter((v) => !ids.includes(v.id));
    nudgeAfter(sc, list, t.in - t.out);
  }
}
export function reorder(id: string, dir: number) {
  const l = L(id),
    sc = scene();
  if (!editableTeam(sc, l)) return;
  const ls = ordered(sc, laneId(l)),
    other = ls[ls.indexOf(l) + dir];
  if (!editableTeam(sc, other)) return;
  const [a, b] = dir > 0 ? [l, other] : [other, l];
  if (a.out > b.in) return say('Separate overlapping clips before swapping', 'Info');
  const at = a.in,
    before = b.out - (a.out - a.in);
  mutate(() => {
    shiftTeam(sc, b, at - b.in);
    shiftTeam(sc, a, before - a.in);
    keepOverlap(sc, a);
    keepOverlap(sc, b);
  }, 'Clips reordered');
}
export function newTrack(video: boolean) {
  let id = '';
  mutate(() => {
    id = addLane(scene(), video).id;
  });
  return id;
}
export function newGroup() {
  let id = '';
  mutate(() => {
    const sc = scene();
    id = uid();
    (sc.mix ??= []).push({
      id,
      kind: 'bus',
      name: 'Group ' + (1 + sc.mix.filter((t) => t.kind === 'bus').length),
      level: 0,
      pan: 0,
    });
  });
  return id;
}
/** Add a shared effect return without modifying the built-in Room or Echo channels. */
export function newReturn() {
  let id = '';
  mutate(() => {
    const sc = scene();
    id = uid();
    (sc.mix ??= []).push({
      id,
      kind: 'return',
      name:
        'Return ' +
        (1 + sc.mix.filter((t) => t.kind === 'return' && t.id !== 'room' && t.id !== 'echo').length),
      level: 0,
      pan: 0,
    });
  });
  return id;
}
/** Remove a user-created channel and clear references to it in the same edit. */
export function removeMixerChannel(sc: Scene, id: string) {
  const channel = sc.mix?.find((row) => row.id === id);
  if (
    !channel ||
    id === 'master' ||
    id === 'room' ||
    id === 'echo' ||
    (channel.kind === 'bus' && ['dialogue', 'music', 'sfx'].includes(id)) ||
    ((channel.kind === 'audio' || channel.kind === 'video') && ordered(sc, id).length)
  )
    return false;
  sc.mix = sc.mix!.filter((row) => row.id !== id);
  for (const row of sc.mix) {
    if (row.route === id) delete row.route;
    if (row.duck?.source === id) delete row.duck;
    if (row.sends) delete row.sends[id];
  }
  return true;
}
export function clipHere() {
  const l = cur();
  return isClip(l) ? l : undefined;
}
/** Switch representation only on explicit request. The exterior span and
 * source sample at every scene time remain unchanged. */
export function convertCut(sc: Scene, b: Layer) {
  const c = b.reel?.cut,
    a = c && sc.layers.find((t) => t.id === c.from);
  if (!a || !c || !editableTeam(sc, a) || !editableTeam(sc, b)) return;
  const limits = available(a, b);
  if (c.via === 'Overlap' && limits.overlap) {
    const mid = Math.floor((a.out + b.in) * 0.5);
    squeeze(sc, a, 'out', mid, false);
    squeeze(sc, b, 'in', mid, false);
    c.via = 'Handles';
  } else if (c.via === 'Handles' && limits.handles) {
    const n = Math.min(limits.handles, Math.max(c.picture, c.sound, 1));
    const head = Math.max(n - limits.tail, Math.min(limits.head, Math.floor(n * 0.5)));
    if (b.in - head <= a.in || a.out + n - head >= b.out)
      return say('Not enough material outside this transition', 'Info');
    squeeze(sc, a, 'out', a.out + (n - head), false);
    squeeze(sc, b, 'in', b.in - head, false);
    c.via = 'Overlap';
  }
  const room = available(a, b),
    cap = room.overlap || room.handles;
  c.picture = Math.min(c.picture, cap);
  c.sound = Math.min(c.sound, cap);
}
