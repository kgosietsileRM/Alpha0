import { copy } from '@/model/math';
import type { Layer, Project, Scene } from '@/model/types';
import type { Unit } from './types';
import { bands, wipes } from './types';
import { isClip, pair } from './timing';
import { isProcessor, fxKey, processors } from './specs';
const code = (x: unknown) =>
  typeof x === 'string' &&
  /^[a-zA-Z0-9_-]{1,64}$/.test(x) &&
  !['constructor', 'prototype', '__proto__'].includes(x);
const ok = (x: number, a: number, b: number) => Number.isFinite(x) && x >= a && x <= b;
const bool = (...arr: unknown[]) => arr.every((a) => a === undefined || typeof a === 'boolean');
const amount = (v: number) => Number.isInteger(v) && ok(v, 0, 3600);
export function validRack(rack: Unit[] | undefined, layer?: Layer) {
  if (rack === undefined) return true;
  // Mixer strips have 32 slots; a layer rack may hold every processor kind.
  if (!Array.isArray(rack) || rack.length > (layer ? 64 : 32)) return false;
  const ids = new Set<string>();
  let last = -1;
  for (const u of rack) {
    if (!u || !code(u.id) || ids.has(u.id) || !isProcessor(u.kind) || !bool(u.off)) return false;
    if (!layer) {
      const ix = u.slot ?? last + 1;
      if (
        !Number.isInteger(ix) ||
        ix <= last ||
        ix >= 32 ||
        (u.wet !== undefined && !ok(u.wet, 0, 100)) ||
        (u.bpm !== undefined && !ok(u.bpm, 30, 300)) ||
        (u.sync !== undefined && !ok(u.sync, 0, 4))
      )
        return false;
      last = ix;
    }
    ids.add(u.id);
    if (layer) {
      for (const key of Object.keys(processors[u.kind].params)) {
        const t = layer.props[fxKey(u, key)];
        if (
          !t ||
          !Number.isFinite(t.v) ||
          !Array.isArray(t.keys) ||
          !t.keys.every((k) => Number.isFinite(k.f) && Number.isFinite(k.v))
        )
          return false;
      }
    } else if (
      processors[u.kind].type !== 'audio' ||
      !u.settings ||
      typeof u.settings !== 'object' ||
      Array.isArray(u.settings) ||
      !Object.values(u.settings).every(Number.isFinite)
    )
      return false;
  }
  return true;
}
export function reelIssue(p: Project) {
  try {
    for (const m of p.media) {
      if (
        m.tone &&
        (!Number.isInteger(m.tone.preset) ||
          !ok(m.tone.preset, 0, 17) ||
          !ok(m.tone.seconds, 0.04, 16) ||
          !ok(m.tone.pitch, -24, 24))
      )
        return 'Invalid sound recipe';
      if (
        m.linked &&
        (!['video', 'audio'].includes(m.type) ||
          !ok(m.linked.bytes, 1, 2 ** 34) ||
          typeof m.linked.mime !== 'string' ||
          m.linked.mime.length > 128)
      )
        return 'Invalid linked media';
      if (m.soundTags !== undefined && typeof m.soundTags !== 'string') return 'Invalid sound tag';
    }
    for (const sc of Object.values(p.scenes)) {
      if (sc.mix !== undefined) {
        if (!Array.isArray(sc.mix) || sc.mix.length > 1024) return 'Invalid mixer';
        const ids = new Set<string>();
        for (const s of sc.mix) {
          if (
            !s ||
            !code(s.id) ||
            ids.has(s.id) ||
            !['video', 'audio', 'bus', 'master', 'return'].includes(s.kind) ||
            (s.kind === 'master') !== (s.id === 'master') ||
            typeof s.name !== 'string' ||
            !ok(s.level, -100, 30) ||
            !ok(s.pan, -100, 100) ||
            !bool(s.mute, s.solo, s.bypassRack) ||
            (s.capacity !== undefined && (!Number.isInteger(s.capacity) || !ok(s.capacity, 1, 32))) ||
            !validRack(s.rack)
          )
            return 'Invalid mixer channel';
          ids.add(s.id);
          if (s.route && (!code(s.route) || !['audio', 'video'].includes(s.kind)))
            return 'Invalid group route';
          if (s.duck && (s.duck.source === s.id || !code(s.duck.source) || !ok(s.duck.depth, 0, 60)))
            return 'Invalid sidechain';
          if (
            s.sends &&
            (Array.isArray(s.sends) ||
              typeof s.sends !== 'object' ||
              Object.entries(s.sends).some(([k, v]) => !code(k) || !ok(v, 0, 1)))
          )
            return 'Invalid effect send';
        }
      }
      for (const l of sc.layers) {
        for (const n of l.nodeGraph?.nodes ?? []) {
          const a = n.av;
          if (
            a &&
            (!code(a.clip) ||
              !code(a.path) ||
              !['audio', 'image'].includes(a.domain) ||
              typeof a.linked !== 'boolean' ||
              !Number.isInteger(a.pos) ||
              !ok(a.pos, -1, 32))
          )
            return 'Invalid effect path';
          if (n.clipFx && (!isProcessor(n.kind) || !code(n.clipFx.layer) || !code(n.clipFx.unit)))
            return 'Invalid effect link';
        }
        const r = l.reel;
        if (r === undefined) continue;
        if (
          !r ||
          typeof r !== 'object' ||
          Array.isArray(r) ||
          !bool(r.silent, r.reference) ||
          !validRack(r.rack, l) ||
          (r.lane !== undefined && !code(r.lane))
        )
          return 'Invalid clip properties';
        if (r.pair && (!isClip(l) || !code(r.pair) || !pair(l, sc) || pair(l, sc)?.type === l.type))
          return 'Invalid picture/sound link';
        if (r.takes && (!Array.isArray(r.takes) || !r.takes.every(code) || r.takes.length > 128))
          return 'Invalid recording takes';
        if (
          r.takeStarts &&
          (!r.takes ||
            Array.isArray(r.takeStarts) ||
            typeof r.takeStarts !== 'object' ||
            Object.entries(r.takeStarts).some(([id, v]) => !r.takes!.includes(id) || !ok(v, -1e7, 1e7)))
        )
          return 'Invalid voice alignment';
        const c = r.cut;
        if (
          c &&
          (!code(c.from) ||
            c.from === l.id ||
            !sc.layers.some((t) => t.id === c.from && t.type === l.type) ||
            !['Handles', 'Overlap'].includes(c.via) ||
            !wipes.includes(c.kind) ||
            !['Linear', 'Equal power'].includes(c.curve) ||
            !amount(c.picture) ||
            !amount(c.sound))
        )
          return 'Invalid transition';
        const a = r.react;
        if (
          a &&
          (!code(a.source) ||
            !code(a.key) ||
            !bands.includes(a.band) ||
            !ok(a.low, -1e7, 1e7) ||
            !ok(a.high, -1e7, 1e7) ||
            !ok(a.smooth, 0, 48) ||
            !ok(a.gain, 0, 100) ||
            !bool(a.off))
        )
          return 'Invalid audio response';
      }
    }
  } catch {
    return 'Invalid media edit data';
  }
}
const timingFields = ['in', 'out', 'offset', 'rate', 'reverse', 'cycle', 'freeze', 'remap'] as const;
const changed = (l: Layer, p?: Layer) =>
  !!p &&
  (timingFields.some((k) => l[k] !== p[k]) ||
    (l.remap && JSON.stringify(l.props.source) !== JSON.stringify(p.props.source))) === true;
function reflect(src: Layer, other: Layer, orig: Layer) {
  if (other.lock) return 'Unlock linked clips before changing their timing';
  const delta = src.in - orig.in;
  if (delta && src.out - orig.out === delta) {
    for (const track of Object.values(other.props)) {
      for (const key of track.keys) key.f += delta;
      if (track.bake) {
        for (const range of track.bake.ranges) {
          range[0] += delta;
          range[1] += delta;
        }
        for (const k of track.bake.original?.keys ?? []) k.f += delta;
      }
    }
  }
  for (const k of timingFields) Object.assign(other, { [k]: src[k] });
  if (src.remap && src.props.source) other.props.source = copy(src.props.source);
}
/** Keep paired layers synchronized when a change comes from one of the other
 * six views. Compare with the transaction checkpoint so a two-row move is
 * applied once. Relationships are by stable IDs, not mutable row numbers. */
export function syncEdits(p: Project, checkpoint?: string) {
  let old: Project | undefined;
  for (const sc of Object.values(p.scenes)) {
    const beats = sc.markers.some((m) => m.sync === 'Beat' && m.layer);
    if (!beats && !sc.layers.some((l) => l.reel)) continue;
    const map = new Map(sc.layers.map((l) => [l.id, l]));

    let prev: Map<string, Layer> | undefined;
    function originals() {
      if (!prev) {
        if (!old && checkpoint) old = JSON.parse(checkpoint) as Project;
        prev = new Map(old?.scenes[sc.id]?.layers.map((l) => [l.id, l]));
      }
      return prev;
    }
    for (const l of sc.layers) {
      const r = l.reel;
      if (!r) continue;
      if (r.cut && !map.has(r.cut.from)) delete r.cut;
      if (r.react && !map.has(r.react.source)) delete r.react;
      if (!r.pair) continue;
      const other = map.get(r.pair);
      if (!other || other.reel?.pair !== l.id) {
        delete r.pair;
        continue;
      }
      if (l.type !== 'video') continue;
      const a = originals().get(l.id),
        b = originals().get(other.id);
      if (!a || !b || a.reel?.pair !== b.id || b.reel?.pair !== a.id) continue;
      const va = changed(l, a),
        vb = changed(other, b);
      if (va !== vb) {
        const msg = va ? reflect(l, other, a) : reflect(other, l, b);
        if (msg) return msg;
      }
    }
    if (beats) {
      // A beat belongs to its source. Follow moves made outside Cut too,
      // without moving a beat twice if a ripple or range edit already did so.
      const prior = originals(),
        marks = new Map(old?.scenes[sc.id]?.markers.map((m) => [m.id, m]));
      sc.markers = sc.markers.filter((m) => {
        if (m.sync !== 'Beat' || !m.layer) return true;
        const clip = map.get(m.layer),
          prev = prior.get(m.layer),
          before = marks.get(m.id);
        if (!clip) return false;
        if (
          prev &&
          before?.layer === m.layer &&
          before.f === m.f &&
          prev.in !== clip.in &&
          clip.out - prev.out === clip.in - prev.in
        )
          m.f += clip.in - prev.in;
        return m.f >= clip.in && m.f < clip.out;
      });
    }
    const links = sc.layers.some((l) => l.nodeGraph?.nodes.some((n) => n.clipFx));
    if (links) {
      const issue = syncNodes(sc, originals());
      if (issue) return issue;
    }
  }
  return reelIssue(p);
}
export function routed(sc: Scene, owner: string, node: string) {
  const group = sc.layers.find((l) => l.id === owner),
    graph = group?.nodeGraph;
  if (!graph || graph.disabled || group?.hidden) return false;
  const queue = [node],
    seen = new Set<string>();
  for (const id of queue) {
    if (seen.has(id)) continue;
    seen.add(id);
    const n = graph.nodes.find((t) => t.id === id);
    if (!n || n.muted) continue;
    if (n.kind === 'audioOut' || n.kind === 'imageOut') return true;
    for (const w of graph.links) if (w.from === id) queue.push(w.to);
  }
  return false;
}
function syncNodes(sc: Scene, prev: Map<string, Layer>) {
  for (const g of sc.layers)
    for (const n of g.nodeGraph?.nodes ?? []) {
      if (!n.clipFx || !isProcessor(n.kind)) continue;
      const binding = n.clipFx,
        l = sc.layers.find((t) => t.id === binding.layer),
        u = l?.reel?.rack?.find((u) => u.id === binding.unit && u.kind === n.kind);
      if (!l || !u || l.folder !== g.id) {
        delete n.clipFx;
        continue;
      }
      const live = routed(sc, g.id, n.id),
        previous = prev.get(g.id);
      const newlyRouted = live && previous && !routed({ ...sc, layers: [previous] }, g.id, n.id);
      const old = prev.get(g.id)?.nodeGraph?.nodes.find((v) => v.id === n.id);
      for (const k of Object.keys(processors[n.kind].params)) {
        if (g.nodeGraph!.links.some((w) => w.to === n.id && w.input === k)) continue;
        const track = l.props[fxKey(u, k)];
        if (!track) continue;
        if (!live) {
          if (prev.get(l.id)?.props[fxKey(u, k)]?.v !== track.v) n.values[k] = track.v;
          continue;
        }
        if (
          old &&
          (old.values[k] !== n.values[k] || newlyRouted) &&
          !track.keys.length &&
          typeof n.values[k] === 'number'
        ) {
          if (l.lock) return 'Unlock the clip to change linked effects';
          track.v = Number(n.values[k]);
        } else n.values[k] = track.v;
      }
    }
}
