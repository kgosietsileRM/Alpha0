import { gesture } from '@/app/gesture';
import { paintPreview } from '@/engine/compositor';
import { baseValue, curve } from '@/model/interpolate';
import { clamp, mix, rnd } from '@/model/math';
import { type Layer, type Point, type Scene } from '@/model/types';
import { cur } from '@/state/access';
import { editor } from '@/state/editor';
import { assertEditable, begin, commit } from '@/state/history';
import { type GraphOptions } from '@/state/view';
import { viewport } from '@/timeline/viewport';
interface Domain {
  min: number;
  max: number;
  y: (value: number) => number;
  v: (py: number) => number;
}
interface GraphGeometry {
  l: string;
  low: number;
  high: number;
  normalized: boolean;
  domains: Record<string, Domain>;
}
export const graphColors = ['#ff8053', '#5bcbb4', '#b69bff', '#f5c568', '#6ba8f9', '#e883cc'];
export const graphDrag: { geometry: GraphGeometry | null; locked: boolean } = {
  geometry: null,
  locked: false,
};
export function graphData(
  l: Layer,
  channels: string[],
  height: number,
  options: GraphOptions,
  sc: Scene,
  width: number
) {
  const scale = options.speed,
    normalize = options.normalized;
  let graphGeometry = graphDrag.geometry;
  let data = [],
    low = Infinity,
    high = -Infinity;
  for (let k of channels) {
    let track = l.props[k];
    let samples: Point[] = [],
      mn = Infinity,
      mx = -Infinity,
      n = sc.n,
      max = Math.max(300, Math.min(2800, Math.floor(width / 3)));
    for (let i = 0; i <= max; i++) {
      let f = (i * n) / max,
        v = baseValue(l, k, f, sc);
      if (scale) v = ((v - baseValue(l, k, f - 0.04, sc)) * sc.fps) / 0.04;
      mn = Math.min(mn, v);
      mx = Math.max(mx, v);
      samples.push([f, v]);
    }
    if (mx === mn) {
      mn -= 10;
      mx += 10;
    }
    if (scale) {
      mn = Math.min(0, mn);
      mx = Math.max(0, mx);
    }
    low = Math.min(low, mn);
    high = Math.max(high, mx);
    data.push({ k, track, mn, mx, samples });
  }
  if (!data.length) {
    low = 0;
    high = 1;
  }
  let ymin = height - 30,
    ymax = 27;
  if (!graphDrag.locked || !graphGeometry || graphGeometry.l !== l.id) {
    graphGeometry = { l: l.id, low, high, normalized: normalize, domains: {} };
    for (let { k, mn, mx } of data) {
      let a = normalize ? mn : low,
        b = normalize ? mx : high;
      graphGeometry.domains[k] = {
        min: a,
        max: b,
        y: (v) => rnd(mix(ymin, ymax, (v - a) / (b - a))),
        v: (y) => a + ((ymin - y) * (b - a)) / (ymin - ymax),
      };
    }
  }
  return { data, geometry: graphGeometry };
}
export function dragTangent(e: PointerEvent, handle: HTMLElement) {
  const [k, ki, kj] = handle.dataset.tangent!.split(':');
  const i = +ki,
    j = +kj,
    l = cur();
  if (!assertEditable(l)) return;
  let t = l.props[k].keys,
    a = t[i],
    b = t[i + 1],
    orig = curve(a).slice(),
    geom = graphDrag.geometry!.domains[k];
  gesture(
    e,
    (dx, dy, ev, first) => {
      if (first) {
        graphDrag.locked = true;
        begin();
      }
      let bez = orig.slice();
      bez[j * 2] = rnd(clamp(orig[j * 2] + dx / viewport().px / (b.f - a.f), 0, 1), 3);
      bez[2 * j + 1] = rnd(clamp(orig[2 * j + 1] + dy / (geom.y(b.v) - geom.y(a.v) || -100), -3, 4), 3);
      a.b = bez;
      a.e = 'Custom';
      if (!ev.altKey && l.continuous) {
        let z = t[j ? i + 1 : i - 1];
        if (z) {
          let bb = curve(z).slice();
          bb[j ? 0 : 2] = 1 - bez[j * 2];
          bb[j ? 1 : 3] = 1 - bez[2 * j + 1];
          z.b = bb;
          z.e = 'Custom';
        }
      }
      paintPreview(true);
    },
    (did) => {
      graphDrag.locked = false;
      if (did) commit();
    },
    'move',
    3,
    () => {
      graphDrag.locked = false;
      editor().cancelEdit();
      paintPreview(true);
    }
  );
}
