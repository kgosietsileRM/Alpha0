import { maxBlend } from './time';
import type { Point, Project, Skeleton2 } from '@/model/types';
import { features, shapes, type Surface, type WeightKey } from './types';

/** Shared by the transactional store, import and portable file writer. */
const id = (s: string) =>
  typeof s === 'string' &&
  /^[-a-zA-Z0-9_]{1,64}$/.test(s) &&
  !['__proto__', 'constructor', 'prototype'].includes(s);
const named = (s: string) => typeof s === 'string' && s.length > 0 && s.length <= 256;
const bounded = (n: number, lo = -1e7, hi = 1e7) => Number.isFinite(n) && n >= lo && n <= hi;
const size = (n: number, lo = 0, hi = 1e7) => Number.isInteger(n) && bounded(n, lo, hi);
const point = (p: Point) => Array.isArray(p) && p.length === 2 && p.every((n) => bounded(n));
const unit = (n: number) => bounded(n, 0, 1);
const flag = (v: unknown) => v === undefined || typeof v === 'boolean';
const box = (b: number[]) =>
  Array.isArray(b) && b.length === 4 && b.every((n) => bounded(n)) && b[2] > 0 && b[3] > 0;
const span = (v: { start: number; end: number }) => size(v.start, -1e7) && size(v.end, v.start);
const unique = (a: string[]) => new Set(a).size === a.length;
function list<T>(a: T[] | undefined, max: number, key?: (t: T) => string) {
  return (
    a === undefined ||
    (Array.isArray(a) &&
      a.length <= max &&
      (!key || (a.every((t) => !!t && id(key(t))) && unique(a.map(key)))))
  );
}
function validWeights(keys: WeightKey[], ids: Set<string>, length: number) {
  let total = 0;
  const seen = new Set<string>();
  if (!Array.isArray(keys) || keys.length > 16000) return false;
  for (const k of keys) {
    if (
      !k ||
      !ids.has(k.bone) ||
      !size(k.f, -1e7) ||
      !Array.isArray(k.samples) ||
      k.samples.length > length ||
      !flag(k.hold)
    )
      return false;
    const key = k.bone + ':' + k.f;
    if (seen.has(key)) return false;
    seen.add(key);
    const touched = new Set<number>();
    if ((total += k.samples.length) > 250000) return false;
    for (const p of k.samples) {
      if (!point(p) || !size(p[0], 0, length - 1) || !unit(p[1]) || touched.has(p[0])) return false;
      touched.add(p[0]);
    }
  }
  return true;
}
function validSurface(s: Surface, ids: Set<string>) {
  if (
    !box(s.box) ||
    !['Grid', 'Silhouette'].includes(s.kind) ||
    !size(s.steps, 2, 32) ||
    (s.volume !== undefined && !unit(s.volume)) ||
    !Array.isArray(s.rest) ||
    s.rest.length < 3 ||
    s.rest.length > 4096 ||
    !s.rest.every(point) ||
    !Array.isArray(s.weights) ||
    s.weights.length !== s.rest.length
  )
    return false;
  const n = s.rest.length;
  if (
    !ids.size ||
    new Set(s.rest.map(([x, y]) => x.toFixed(7) + '/' + y.toFixed(7))).size !== n ||
    s.rest.some(
      ([x, y]) =>
        x < s.box[0] - 1e-6 ||
        y < s.box[1] - 1e-6 ||
        x > s.box[0] + s.box[2] + 1e-6 ||
        y > s.box[1] + s.box[3] + 1e-6
    )
  )
    return false;
  if (
    !Array.isArray(s.faces) ||
    !s.faces.length ||
    s.faces.length > n * 6 ||
    s.faces.length % 3 ||
    !s.faces.every((i) => size(i, 0, n - 1))
  )
    return false;
  for (let i = 0; i < s.faces.length; i += 3) {
    const a = s.rest[s.faces[i]],
      b = s.rest[s.faces[i + 1]],
      c = s.rest[s.faces[i + 2]];
    if ((b[0] - a[0]) * (c[1] - a[1]) === (c[0] - a[0]) * (b[1] - a[1])) return false;
  }
  for (const row of s.weights) {
    if (!Array.isArray(row) || row.length !== ids.size || !row.every(unit)) return false;
    const sum = row.reduce((a, b) => a + b, 0);
    if (sum && Math.abs(sum - 1) > 1e-6) return false;
  }
  if (
    !Array.isArray(s.pins) ||
    s.pins.length > n ||
    !s.pins.every((p) => p && size(p.index, 0, n - 1) && unit(p.strength) && p.strength > 0) ||
    new Set(s.pins.map((p) => p.index)).size !== s.pins.length
  )
    return false;
  if (s.mask !== undefined) {
    const m = s.mask;
    if (
      !m ||
      !size(m.w, 1, 512) ||
      !size(m.h, 1, 512) ||
      !Array.isArray(m.runs) ||
      m.runs.length < 2 ||
      m.runs.length > m.w * m.h + 1 ||
      !m.runs.every((v, i) => size(v, i ? 1 : 0, m.w * m.h)) ||
      m.runs.reduce((a, b) => a + b, 0) !== m.w * m.h
    )
      return false;
  } else if (s.kind === 'Silhouette') return false;
  if (s.factor !== undefined) {
    const f = s.factor;
    if (
      !f ||
      !shapes.includes(f.shape) ||
      !unit(f.strength) ||
      !bounded(f.power, 0.1, 8) ||
      !['Weights', 'Deformation'].includes(f.on)
    )
      return false;
  }
  return validWeights(s.keys, ids, n);
}
function rigChannels(r: Skeleton2) {
  const ids = new Set(['j2_face', 'j2_view', 'j2_blink', 'j2_skin']);
  for (const b of r.bones) for (const k of ['turn', 'x', 'y', 'trim']) ids.add(`j2_${b.id}_${k}`);
  for (const m of r.magnets ?? []) for (const k of ['x', 'y', 'gain', 'on']) ids.add(`j2_m_${m.id}_${k}`);
  return ids;
}
function channelValue(k: string, v: number, r: Skeleton2) {
  if (!bounded(v)) return false;
  if (k === 'j2_blink' || k.endsWith('_gain') || k.endsWith('_on')) return unit(v);
  if (k === 'j2_face') return bounded(v, 0, 5);
  if (k === 'j2_view') return bounded(v, 0, r.views?.length ?? 0);
  return true;
}
function check(r: Skeleton2) {
  if (!r || !Array.isArray(r.bones) || !list(r.bones, 64, (b) => b.id) || typeof r.skin !== 'boolean')
    return false;
  const ids = new Set(r.bones.map((b) => b.id));
  const controls = new Set(['j2_face', 'j2_view', 'j2_blink', 'j2_skin']);
  const ancestry = (start: string) => {
    const chain = new Set<string>();
    let next: string | undefined = start;
    while (next) {
      if (chain.has(next) || !ids.has(next)) throw Error('Invalid parent');
      chain.add(next);
      next = r.bones.find((b) => b.id === next)?.parent;
    }
    return chain;
  };
  for (const b of r.bones) {
    if (
      !named(b.name) ||
      b.id.length > 42 ||
      !point(b.a) ||
      !point(b.b) ||
      Math.hypot(b.a[0] - b.b[0], b.a[1] - b.b[1]) < 0.5 ||
      !bounded(b.radius, 0.000001, 1e7) ||
      (b.parent !== undefined && !ids.has(b.parent))
    )
      return false;
    ancestry(b.id);
    if (
      b.limits !== undefined &&
      (!point(b.limits) || b.limits[0] > b.limits[1] || !b.limits.every((n) => bounded(n, -3600, 3600)))
    )
      return false;
    if (
      (b.pivot !== undefined && !point(b.pivot)) ||
      (b.centre !== undefined && !point(b.centre)) ||
      (b.softness !== undefined && !unit(b.softness)) ||
      (b.swing !== undefined && !['Hard', 'Soft'].includes(b.swing)) ||
      (b.driver !== undefined && !['Protect', 'Offset'].includes(b.driver))
    )
      return false;
    for (const k of ['turn', 'x', 'y', 'trim']) controls.add(`j2_${b.id}_${k}`);
  }
  if (
    !list(r.weights, 768) ||
    r.weights?.some(
      (m) => !m || !ids.has(m.bone) || !point(m.point) || !bounded(m.radius, 1e-7, 1e7) || !unit(m.strength)
    )
  )
    return false;
  if (!list(r.magnets, 32, (m) => m.id) || !unique((r.magnets ?? []).map((m) => m.kind + ':' + m.bone)))
    return false;
  for (const m of r.magnets ?? []) {
    const line = ancestry(m.bone);
    if (
      m.id.length > 42 ||
      line.size < 2 ||
      !['Tip', 'Weld'].includes(m.kind) ||
      !['Hard', 'Soft'].includes(m.mode) ||
      !['Rig', 'Bone', 'Scene'].includes(m.space) ||
      !point(m.target) ||
      (m.plant !== undefined && (m.kind !== 'Tip' || !point(m.plant) || m.free)) ||
      !point(m.offset) ||
      !unit(m.strength) ||
      !size(m.priority, 0, 100) ||
      typeof m.enabled !== 'boolean' ||
      !flag(m.locked) ||
      !flag(m.free) ||
      !Array.isArray(m.group) ||
      !m.group.length ||
      !unique(m.group) ||
      !m.group.every((k) => line.has(k))
    )
      return false;
    if (m.bend !== undefined && !['Auto', 'Clockwise', 'Counterclockwise'].includes(m.bend)) return false;
    if ((m.space === 'Bone') !== (m.follow !== undefined) || ids.has('m_' + m.id)) return false;
    if (m.follow !== undefined && (!ids.has(m.follow) || ancestry(m.follow).has(m.bone))) return false;
    if (
      m.kind === 'Weld' &&
      (m.space !== 'Bone' || m.follow !== r.bones.find((b) => b.id === m.bone)?.parent)
    )
      return false;
    if (
      m.span !== undefined &&
      (!span(m.span) ||
        !size(m.span.release, 0, m.span.end - m.span.start) ||
        (m.span.attack !== undefined && !size(m.span.attack, 0, m.span.end - m.span.start - m.span.release)))
    )
      return false;
    for (const k of ['on', 'gain', 'x', 'y']) controls.add(`j2_m_${m.id}_${k}`);
  }
  if (
    r.loop !== undefined &&
    (!span(r.loop) ||
      !size(r.loop.cycles, 1, 1000) ||
      !size(r.loop.pause, 0, 1e6) ||
      (r.loop.blend !== undefined && !size(r.loop.blend, 0, maxBlend(r.loop))))
  )
    return false;
  if (r.faceTiming !== undefined && !['Blend', 'Independent', 'Stepped'].includes(r.faceTiming)) return false;
  if (
    !list(r.face, 64, (p) => p.bone) ||
    r.face?.some((p) => !ids.has(p.bone) || !features.includes(p.feature) || !bounded(p.amount, 0, 10000))
  )
    return false;
  if (
    !list(r.parts, 64, (p) => p.layer) ||
    !list(r.symbols, 64, (s) => s.id) ||
    !list(r.views, 32, (v) => v.id) ||
    !list(r.poses, 128, (v) => v.id) ||
    !list(r.surfaces, 64, (v) => v.id)
  )
    return false;
  const symbols = new Set(r.symbols?.map((s) => s.id)),
    parts = new Set(r.parts?.map((p) => p.layer));
  if (
    r.symbols?.some((s) => !named(s.name) || !id(s.layer) || !point(s.registration) || !size(s.frame, -1e7))
  )
    return false;
  for (const p of r.parts ?? []) {
    if (
      !ids.has(p.bone) ||
      !['Cutout', 'Mesh'].includes(p.kind) ||
      !point(p.registration) ||
      (p.symbol !== undefined && !symbols.has(p.symbol)) ||
      (p.opacity !== undefined && !unit(p.opacity)) ||
      !flag(p.hidden) ||
      (p.fill !== undefined && !/^#[0-9a-f]{6}$/i.test(p.fill))
    )
      return false;
    if (
      p.texture !== undefined &&
      (!p.texture || !id(p.texture.asset) || !box(p.texture.bounds) || !bounded(p.texture.rotation))
    )
      return false;
  }
  for (const p of [...(r.views ?? []), ...(r.poses ?? [])])
    if (
      !named(p.name) ||
      !p.values ||
      typeof p.values !== 'object' ||
      Array.isArray(p.values) ||
      Object.entries(p.values).some(([k, n]) => !controls.has(k) || !channelValue(k, n, r))
    )
      return false;
  for (const v of r.views ?? [])
    if (
      !Array.isArray(v.hidden) ||
      !v.hidden.every((k) => parts.has(k)) ||
      !unique(v.hidden) ||
      !v.swaps ||
      typeof v.swaps !== 'object' ||
      Array.isArray(v.swaps) ||
      Object.entries(v.swaps).some(([k, s]) => !parts.has(k) || !symbols.has(s))
    )
      return false;
  if (!unique((r.surfaces ?? []).map((s) => `${s.layer ?? ''}:${s.symbol ?? ''}`))) return false;
  let total = 0;
  for (const s of r.surfaces ?? [])
    if (
      (s.layer !== undefined && !r.parts?.some((p) => p.layer === s.layer && p.kind === 'Mesh')) ||
      (s.symbol !== undefined && (!s.layer || !symbols.has(s.symbol))) ||
      !validSurface(s, ids) ||
      (total += s.rest.length) > 32768
    )
      return false;
  return true;
}
export function validSkeleton(r: Skeleton2) {
  try {
    return check(r);
  } catch {
    return false;
  }
}
/** A compact prefix fingerprint permits subdivision but rejects a destructive
 * re-index under independently animated vertices. No art is copied. */
export function indexStamp(rest: Point[], count = rest.length) {
  let stamp = 2166136261;
  for (let i = 0; i < count; i++)
    for (const v of rest[i]) stamp = Math.imul(stamp ^ Math.round(v * 1e5), 16777619);
  return stamp >>> 0;
}
export function rigError(p: Project): string | undefined {
  try {
    for (const sc of Object.values(p.scenes)) {
      const layers = new Map(sc.layers.map((l) => [l.id, l]));
      if (layers.size !== sc.layers.length) return 'Duplicate layer ID';
      const owned = new Set<string>();
      for (const l of sc.layers) {
        if (l.skeleton || l.socket2) {
          const path = new Set<string>();
          let layer: typeof l | undefined = l;
          while (layer) {
            if (path.has(layer.id)) return `${l.name}: circular rig parenting`;
            path.add(layer.id);
            const parentID: string | undefined = layer.parent || layer.folder || undefined;
            layer = parentID ? layers.get(parentID) : undefined;
            if (parentID && !layer) return `${l.name}: missing parent of rig or cutout`;
          }
        }
        const r = l.skeleton,
          parent = l.parent ? layers.get(l.parent) : undefined;
        if (l.socket2 !== undefined && !parent?.skeleton?.bones.some((b) => b.id === l.socket2))
          return `${l.name}: missing cutout joint`;
        if (l.localMotion !== undefined) {
          const child = l.child ? p.scenes[l.child] : undefined;
          if (!child || !list(l.localMotion, 64, (m) => m.layer)) return 'Invalid instance motion';
          if (!unique(l.localMotion.flatMap((m) => Object.values(m.channels))))
            return 'Repeated instance channel';
          for (const m of l.localMotion) {
            const owner = child.layers.find((t) => t.id === m.layer),
              src = owner?.skeleton;
            const tracks = src && rigChannels(src);
            if (
              !src ||
              !m.channels ||
              typeof m.channels !== 'object' ||
              Array.isArray(m.channels) ||
              Object.entries(m.channels).some(
                ([k, v]) =>
                  !tracks?.has(k) ||
                  !owner?.props[k] ||
                  !id(k) ||
                  !id(v) ||
                  !v.startsWith('motion_') ||
                  !l.props[v] ||
                  !channelValue(k, l.props[v].v, src) ||
                  l.props[v].keys.some((t) => !channelValue(k, t.v, src) || !bounded(t.f))
              ) ||
              !unique(Object.values(m.channels)) ||
              (m.plants !== undefined &&
                (!list(m.plants, 32) ||
                  !unique(m.plants) ||
                  m.plants.some(
                    (key) =>
                      !src.magnets?.some((t) => t.id === key && t.kind === 'Tip') ||
                      !m.channels[`j2_m_${key}_x`] ||
                      !m.channels[`j2_m_${key}_y`]
                  ))) ||
              !Array.isArray(m.weights) ||
              !list(m.weights, 64, (w) => w.id)
            )
              return `${l.name}: invalid local channels. Relink motion before removing controls.`;
            for (const w of m.weights) {
              const s = src.surfaces?.find((o) => o.id === w.id);
              if (
                !s ||
                (w.mapping !== undefined &&
                  (!size(w.mapping.count, 3, s.rest.length) ||
                    indexStamp(s.rest, w.mapping.count) !== w.mapping.stamp)) ||
                !validWeights(w.keys, new Set(src.bones.map((b) => b.id)), s.rest.length)
              )
                return `${l.name}: relink motion before changing its mesh`;
            }
          }
        }
        if (!r) continue;
        if (!validSkeleton(r)) return `${l.name}: invalid rig hierarchy, constraint or skin`;
        const sockets = sc.layers.filter((t) => t.parent === l.id && t.socket2).map((t) => t.id);
        if (new Set([...sockets, ...(r.parts ?? []).map((t) => t.layer)]).size > 64)
          return 'This rig already has 64 parts';
        if (
          r.parts?.some((t) => !layers.has(t.layer) || t.layer === l.id) ||
          r.symbols?.some((s) => !layers.has(s.layer) || s.layer === l.id) ||
          r.parts?.some(
            (t) => t.texture && !p.media.some((m) => m.id === t.texture?.asset && m.type === 'image')
          )
        )
          return `${l.name}: missing artwork`;
        for (const part of r.parts ?? []) {
          const layer = layers.get(part.layer)!;
          if (owned.has(part.layer)) return `${layer.name}: already belongs to another rig`;
          if (part.kind === 'Cutout' ? layer.socket2 !== part.bone || layer.parent !== l.id : !!layer.socket2)
            return `${layer.name}: invalid part binding`;
          owned.add(part.layer);
        }
        const available = rigChannels(r);
        for (const [key, t] of Object.entries(l.props))
          if (key.startsWith('j2_')) {
            if (
              !available.has(key) ||
              !channelValue(key, t.v, r) ||
              !Array.isArray(t.keys) ||
              t.keys.some(
                (k) =>
                  !channelValue(key, k.v, r) ||
                  !bounded(k.f) ||
                  (k.arc !== undefined && (!bounded(k.arc.base) || !bounded(k.arc.applied)))
              )
            )
              return `${l.name}: invalid animation`;
          }
      }
    }
  } catch {
    return 'Invalid rig data';
  }
}
