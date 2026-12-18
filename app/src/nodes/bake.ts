import { clamp, copy } from '@/model/math';
import { prop } from '@/model/tracks';
import type { Layer, Scene, Keyframe } from '@/model/types';
import { propertyName } from './channels';
import { motionAt } from './geometry';
import { members, type GraphLayer } from './graph';
import { clearNodeCache, sceneFrame } from './runtime';

export interface BakeTarget {
  layer: Layer;
  key: string;
  node: string;
  motion?: boolean;
}
export function bakeTargets(sc: Scene, group: GraphLayer, f: number) {
  const list: BakeTarget[] = [];
  if (group.nodeGraph.disabled || group.hidden) return list;
  const frame = sceneFrame(sc, clamp(f, group.in, group.out - 1));
  for (const driver of frame.graphs.get(group.id)?.drivers ?? []) {
    const layer = sc.layers.find((l) => l.id === driver.layer);
    if (!layer || layer.lock || frame.channels.get(layer.id)?.get(driver.key) !== driver) continue;
    const motion = !!driver.motion;
    list.push({ layer, key: driver.key, node: driver.node, motion });
  }
  return list;
}
function writeKeys(layer: Layer, key: string, points: Keyframe[]) {
  if (!points.length) return 0;
  const original = layer.props[key];
  const track = prop(layer, key);
  if (!track.bake) track.bake = { original: original ? copy(original) : null, ranges: [] };
  let start = points[0].f,
    end = points[points.length - 1].f;
  track.keys = [...track.keys.filter((k) => k.f < start || k.f > end), ...points].sort((a, b) => a.f - b.f);
  track.bake.ranges = track.bake.ranges.filter(([a, b]) => {
    if (a > end + 1 || b < start - 1) return true;
    start = Math.min(start, a);
    end = Math.max(end, b);
    return false;
  });
  track.bake.ranges.push([start, end]);
  if (!track.label && key.startsWith('node')) track.label = propertyName(layer, key);
  layer.open = true;
  if (layer.show && !layer.show.includes(key)) layer.show.push(key);
  return points.length;
}
/** Sample everything before writing. Motion paths become local X/Y offsets
 * and orientation rather than a progress curve dependent on a live spline. */
export function bakeRange(sc: Scene, targets: BakeTarget[], first: number, last: number, step = 1) {
  if (![first, last, step].every(Number.isInteger) || first < 0 || last < first || last >= sc.n || step < 1)
    throw Error('Invalid bake range');
  const samples = targets.map(() => new Map<string, Keyframe[]>());
  for (let f = first; f <= last; f = Math.min(last, f + step)) {
    const frame = sceneFrame(sc, f);
    targets.forEach(({ layer, key, node, motion }, i) => {
      const signal = frame.channels.get(layer.id)?.get(key);
      if (layer.lock || signal?.node !== node) return;
      const l = frame.layers.get(layer.id) ?? layer;
      const data = motion ? motionAt(l.path, signal.value, l.orient) : { [key]: signal.value };
      for (const [k, v] of Object.entries(data)) {
        let keys = samples[i].get(k);
        if (!keys) samples[i].set(k, (keys = []));
        keys.push({ f, v, e: 'Linear' });
      }
    });
    if (f === last) break;
  }
  let count = 0;
  targets.forEach(({ layer }, i) => {
    for (const [key, points] of samples[i]) count += writeKeys(layer, key, points);
  });
  clearNodeCache();
  return count;
}
export function bakedChannels(sc: Scene, group: GraphLayer) {
  return members(sc, group.id).flatMap((layer) =>
    Object.keys(layer.props)
      .filter((k) => layer.props[k].bake)
      .map((key) => ({ layer, key }))
  );
}
export function restoreChannel(l: Layer, k: string) {
  const t = l.props[k];
  if (!t?.bake) return;
  if (t.bake.original) l.props[k] = copy(t.bake.original);
  else {
    delete l.props[k];
    l.show = l.show?.filter((p) => p !== k);
  }
  clearNodeCache();
}
