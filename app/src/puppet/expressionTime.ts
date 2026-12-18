import type { PropertyTrack, Skeleton2 } from '@/model/types';
import { clamp } from '@/model/math';
import { easeAt } from '@/model/interpolate';
import { precedingIndex } from '@/model/tracks';

// Face points blend between expressions, not through intervening state IDs.
// Keep the sampling clock of a detached instance on the ephemeral track only.
const local = new WeakMap<PropertyTrack, { source: PropertyTrack; f: number }>();
export function parentClock(t: PropertyTrack, source: PropertyTrack, f: number) {
  local.set(t, { source, f });
}
export function faceSpan(
  r: Skeleton2,
  t: PropertyTrack | undefined,
  at: number
): [number, number, number] | undefined {
  if (!t) return;
  const clock = local.get(t),
    time = clock?.f ?? at,
    keys = (clock?.source ?? t).keys;
  const i = precedingIndex(keys, time);
  if (i < 0 || i + 1 >= keys.length) return;
  const a = keys[i],
    b = keys[i + 1];
  const blend = r.faceTiming === 'Blend' || r.faceTiming === 'Independent';
  return [a.v, b.v, blend ? clamp(easeAt(a, (time - a.f) / (b.f - a.f || 1)), 0, 1) : 0];
}
