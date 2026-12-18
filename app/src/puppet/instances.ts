import { copy, uid, clamp } from '@/model/math';
import { val, rawValue, blendsPose, poseValue } from '@/model/interpolate';
import { precedingIndex } from '@/model/tracks';
import { indexStamp } from './check';
import { parentClock } from './expressionTime';
import type { Bone2, Layer, Scene, PropertyTrack } from '@/model/types';
import type { Surface, PoseLoop, WeightKey } from './types';
import { interpolateWeights, sampleWeights } from './weights';
import { contactAt, poseTime } from './time';
import { magnetKey, faceKey, viewKey } from './types';

function repeats(loop: PoseLoop | undefined, end: number) {
  return loop
    ? clamp(Math.ceil((end - loop.start) / (loop.end - loop.start + 1 + loop.pause)), 1, loop.cycles)
    : 1;
}
function until(instance: Layer, source: Scene, parent: Scene) {
  return (((instance.out - instance.in) * (instance.rate ?? 1) + instance.offset) * source.fps) / parent.fps;
}
// Only keyed vertices need boundary samples. A short pause must not tween
// toward the *next* repetition, even if a limb was first painted mid-cycle.
function loopWeights(s: Surface, bones: Bone2[], loop?: PoseLoop): WeightKey[] {
  if (!loop || !s.keys.length) return s.keys;
  const { start, end } = loop,
    sample = interpolateWeights(s, bones);
  const spans = new Map<string, Set<number>>(),
    keys = s.keys.filter((k) => k.f <= end && k.f !== start && k.f !== end);
  for (const k of s.keys) {
    const set = spans.get(k.bone) ?? new Set<number>();
    for (const [i] of k.samples) set.add(i);
    spans.set(k.bone, set);
  }
  for (const [bone, set] of spans) {
    const j = bones.findIndex((b) => b.id === bone),
      prior = s.keys.filter((k) => k.bone === bone && k.f <= start).sort((a, b) => b.f - a.f)[0];
    for (const f of new Set([start, end])) {
      keys.push({
        f,
        bone,
        hold: f === end || prior?.hold,
        samples: Array.from(set, (i) => [i, sample(i, j, f)]),
      });
    }
  }
  return keys.sort((a, b) => a.f - b.f);
}
// Reject impractical loop expansions before allocating the instance tracks.
export function localIssue(instance: Layer, source: Scene, parent: Scene) {
  if (instance.remap || instance.reverse || instance.freeze != null)
    return 'Disable time remapping, reverse or freeze before copying keys.';
  const rigs = source.layers.filter((l) => l.skeleton?.bones.length);
  if (rigs.length > 64) return 'At most 64 source rigs per instance.';
  let total = 0;
  const end = until(instance, source, parent);
  for (const l of rigs) {
    const r = l.skeleton!,
      loop = r.loop;
    const count = repeats(loop, end);
    for (const [k, t] of Object.entries(l.props))
      if (k.startsWith('j2_') && t.keys.length)
        total += count * (t.keys.length + 2 + (blendsPose(k, t, loop) ? 305 : 0));
    for (const m of r.magnets ?? [])
      if (m.span) total += count * (11 + Math.min(m.span.release, 256) + Math.min(m.span.attack ?? 0, 256));
    for (const s of r.surfaces ?? []) {
      let n = s.keys.reduce((a, k) => a + k.samples.length, 0) * count,
        m = s.keys.length * count;
      if (loop && (n * 3 > 250000 || m * 3 > 16000 || total + n * 3 > 500000)) {
        const bounds = loopWeights(s, r.bones, loop);
        n = bounds.reduce((a, k) => a + k.samples.length, 0) * count;
        m = bounds.length * count;
      } else if (loop) n *= 3;
      if (n > 250000 || m > 16000) return 'Shorten the clip or reduce the repeats before copying skin keys.';
      total += n;
    }
    if (total > 500000) return 'Shorten the clip or reduce the repeat count to copy motion.';
  }
}
/** Detach *motion*, not artwork. The copy owns ordinary parent-scene tracks
 * and sparse per-surface weight keys. No skeleton, textures or meshes copied. */
export function localize(instance: Layer, source: Scene, parent: Scene) {
  if (instance.localMotion) return;
  const issue = localIssue(instance, source, parent);
  if (issue) throw Error(issue);
  const ratio = parent.fps / source.fps,
    rate = instance.rate || 1;
  const convert = (f: number) => Math.round(instance.in + (f * ratio - instance.offset) / rate);
  instance.localMotion = source.layers
    .filter((l) => l.skeleton?.bones.length)
    .map((l) => {
      const r = l.skeleton!,
        channels: Record<string, string> = {},
        copies = repeats(r.loop, until(instance, source, parent));
      const add = (key: string, t: PropertyTrack) => {
        const id = 'motion_' + uid();
        channels[key] = id;
        const input = source.character?.controls.find(
          (d) => d.kind === 'Slider' && d.target?.id === l.id && d.target?.channel === key
        );
        const driver = input ? instance.props[input.key] : undefined;
        const track: PropertyTrack = {
          label: l.name + ' · ' + (t.label ?? key),
          v: driver?.v ?? t.v,
          keys: [],
        };
        if (driver) track.keys = copy(driver.keys);
        else {
          const loop = r.loop;
          const times = new Map<number, PropertyTrack['keys'][number]>();
          const seeds = [...t.keys];
          // Include the actual loop boundaries even when the animator has
          // keyed past the loop end, otherwise the pause would cross-fade.
          if (loop && seeds.length)
            for (const f of new Set([loop.start, loop.end]))
              if (!seeds.some((k) => k.f === f)) {
                const prior = t.keys[precedingIndex(t.keys, f)];
                seeds.push({ v: rawValue(t, f), f, e: prior?.e ?? 'Hold', b: prior?.b });
              }
          // Detachment removes the source loop. Preserve the seam as ordinary
          // editable values, sampling the intersected tween too so inserting
          // the seam boundary does not stretch a short eased approach.
          if (loop?.blend && blendsPose(key, t, loop)) {
            const from = loop.end - loop.blend;
            const prev = t.keys[precedingIndex(t.keys, from)];
            const a = Math.max(loop.start, prev?.f ?? from, from - 256);
            const byFrame = new Map(seeds.map((s) => [s.f, s]));
            for (let f = a; f <= loop.end; f++) {
              const current = t.keys[precedingIndex(t.keys, f)];
              byFrame.set(f, {
                f,
                v: poseValue(key, t, f, loop, r),
                e: current?.e === 'Hold' ? 'Hold' : 'Linear',
              });
            }
            seeds.length = 0;
            for (const s of byFrame.values()) seeds.push(s);
          }
          seeds.sort((a, b) => a.f - b.f);
          for (const k of seeds) {
            if (loop && k.f > loop.end) continue;
            const count = loop && k.f >= loop.start ? copies : 1;
            for (let c = 0; c < count; c++) {
              const when = convert(k.f + (loop ? c * (loop.end - loop.start + 1 + loop.pause) : 0));
              const keyframe = { ...k, f: when };
              if (
                (loop && k.f === loop.end) ||
                key === viewKey ||
                key.endsWith('_on') ||
                (key === faceKey && (r.faceTiming ?? 'Stepped') === 'Stepped')
              )
                keyframe.e = 'Hold';
              times.set(when, keyframe);
            }
          }
          track.keys = [...times.values()].sort((a, b) => a.f - b.f);
        }
        instance.props[id] = track;
      };
      for (const [key, t] of Object.entries(l.props)) if (key.startsWith('j2_')) add(key, t);
      const plants: string[] = [];
      for (const m of r.magnets ?? []) {
        if (!m.plant) continue;
        const slots = (['x', 'y'] as const).map((axis) => channels[magnetKey(m, axis)]);
        if (slots.some((slot) => !slot)) continue;
        plants.push(m.id);
        for (const [i, slot] of slots.entries()) {
          instance.props[slot].keys = [];
          instance.props[slot].v = m.plant[i];
        }
      }
      // A timed magnet stays in sync when the source clip is moved later. Bake
      // its envelope into the local strength track without changing the master.
      for (const m of r.magnets ?? []) {
        if (!m.span) continue;
        const k = magnetKey(m, 'gain'),
          id = channels[k];
        if (!id) continue;
        const frames = new Set(instance.props[id].keys.map((t) => t.f));
        const { start, end, release, attack = 0 } = m.span;
        const d = r.loop ? r.loop.end - r.loop.start + 1 + r.loop.pause : 0;
        for (let i = 0; i < copies; i++) {
          const off = i * d;
          if (r.loop) {
            const a = convert(r.loop.start + off);
            frames.add(a);
            frames.add(a - 1);
            frames.add(convert(r.loop.end + off));
          }
          frames.add(convert(start + off) - 1);
          frames.add(convert(end + 1 + off) - 1);
          for (const n of [start - 1, start, end - release, end + 1]) frames.add(convert(n + off));
          for (let j = 1; j <= Math.min(256, attack); j++)
            frames.add(convert(off + start + Math.round((attack * j) / Math.min(256, attack))));
          for (let j = 1; j <= Math.min(256, release); j++)
            frames.add(convert(off + end - release + Math.round((release * j) / Math.min(256, release))));
        }
        const track = instance.props[id];
        track.keys = [...frames]
          .sort((a, b) => a - b)
          .map((f) => {
            const at = poseTime(r.loop, ((f - instance.in) * rate + instance.offset) / ratio);
            const base = rawValue(track, f),
              key = track.keys[precedingIndex(track.keys, f)];
            return { f, v: clamp(base, 0, 1) * contactAt(m, at), e: key?.e === 'Hold' ? 'Hold' : 'Linear' };
          });
      }
      const weights = (r.surfaces ?? []).map((s) => {
        const keys = new Map<string, (typeof s.keys)[number]>();
        for (const k of loopWeights(s, r.bones, r.loop)) {
          if (r.loop && k.f > r.loop.end) continue;
          const count = r.loop && k.f >= r.loop.start ? copies : 1;
          for (let c = 0; c < count; c++) {
            const f = convert(k.f + (r.loop ? c * (r.loop.end - r.loop.start + 1 + r.loop.pause) : 0));
            keys.set(k.bone + ':' + f, { ...copy(k), f, hold: k.hold || k.f === r.loop?.end });
          }
        }
        return {
          id: s.id,
          keys: [...keys.values()].sort((a, b) => a.f - b.f),
          mapping: keys.size ? { count: s.rest.length, stamp: indexStamp(s.rest) } : undefined,
        };
      });
      return { layer: l.id, channels, weights, ...(plants.length ? { plants } : {}) };
    });
}
export function relink(instance: Layer) {
  for (const motion of instance.localMotion ?? [])
    for (const k of Object.values(motion.channels)) {
      delete instance.props[k];
      instance.show = instance.show?.filter((v) => v !== k);
      instance.favs = instance.favs?.filter((v) => v !== k);
    }
  delete instance.localMotion;
}
export function applyLocalMotion(source: Scene, instance: Layer, f: number, sc: Scene): Scene {
  if (!instance.localMotion) return source;
  const layers = source.layers.map((l) => {
    const motion = instance.localMotion!.find((m) => m.layer === l.id);
    if (!motion || !l.skeleton) return l;
    const props = { ...l.props };
    for (const [k, slot] of Object.entries(motion.channels)) {
      props[k] = { v: val(instance, slot, f, sc), keys: [] };
      if (k === faceKey) parentClock(props[k], instance.props[slot], f);
    }
    const r = l.skeleton;
    const surfaces = r.surfaces?.map((s) => {
      const data = motion.weights.find((skin) => skin.id === s.id);
      if (!data) return s;
      const weights = sampleWeights({ ...s, keys: data.keys }, r.bones, f);
      return { ...s, weights, keys: [] };
    });
    return {
      ...l,
      props,
      skeleton: {
        ...r,
        surfaces,
        loop: undefined,
        magnets: r.magnets?.map((m) =>
          motion.plants?.includes(m.id)
            ? {
                ...m,
                span: undefined,
                plant: undefined,
                space: 'Scene' as const,
                mode: 'Hard' as const,
                follow: undefined,
                free: false,
              }
            : { ...m, span: undefined, plant: undefined }
        ),
      },
    };
  });
  return { ...source, layers };
}
