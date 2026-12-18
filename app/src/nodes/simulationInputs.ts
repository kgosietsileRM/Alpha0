import type { Box, Layer, Point, Scene } from '@/model/types';
import type { Sampler } from './evaluate';
import { contourBounds, pointBounds } from './contours';
import { fromLayer, geometry, line, radians, rectangle, transformGeometry } from './geometry';
import { members } from './graph';
import type { Geometry, Picture } from './types';

export interface MemberSpace {
  bounds: Box;
  transform: { a: number; b: number; c: number; d: number; e: number; f: number };
  exposure: number;
}
export function shapeOfBox([l, t, w, h]: Box) {
  return line([
    [l, t],
    [l + w, t],
    [l + w, t + h],
    [l, t + h],
  ]);
}
const excluded = ['audio', 'camera', 'null', 'bone', 'adjust'];
export const canSupplyShape = (l: Layer) => !excluded.includes(l.type);
/** Layer paths are authored in object space. A simulation's paths, colliders
 * and samples instead live in the graph owner's local pixel coordinates. */
export function memberInputs(sc: Scene, group: Layer, sampler: Sampler, frame: number) {
  const cache = new Map<Layer, Geometry>();
  function leaf(l: Layer) {
    const read = (k: string) => sampler.read(l, k, frame, sc);
    const space = sampler.space?.(l, group, frame, sc);
    let g: Geometry | undefined;
    const mask = l.masks.find((m) => !m.off && !m.inverse && m.mode !== 'Subtract');
    if (mask) g = fromLayer({ ...l, masks: [mask] }, 'First mask', frame, read);
    else if (l.type === 'shape' || l.type === 'guide') g = fromLayer(l, 'Shape', frame, read);
    else if (l.cels) {
      const strokes = fromLayer(l, 'Drawing', space?.exposure ?? frame, read);
      if (strokes.paths.length) g = strokes;
    }
    if (!g) g = space ? shapeOfBox(space.bounds) : rectangle(sc.w, sc.h);
    const m = space?.transform;
    if (m)
      return geometry(
        g.paths.map((path) => ({
          ...path,
          points: path.points.map(([x, y]): Point => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]),
        }))
      );
    // Pure evaluators can supply original channel samples without a DOM.
    const u = read('sx') / 100,
      v = read('sy') / 100,
      k = Math.tan(radians(read('skew')));
    const scaled = geometry(
      g.paths.map((path) => ({
        ...path,
        points: path.points.map(([x, y]): Point => {
          const py = (y - read('ay')) * v;
          return [(x - read('ax')) * u + k * py, py];
        }),
      }))
    );
    return transformGeometry(scaled, read('x') - sc.w / 2, read('y') - sc.h / 2, read('rot'), 1);
  }
  const layers = (l: Layer) =>
    (l.type === 'group' ? members(sc, l.id) : [l])
      .filter((p) => p.type !== 'group' && canSupplyShape(p))
      .slice(0, 64);
  function shape(l: Layer) {
    const cached = cache.get(l);
    if (cached) return cached;
    const result = geometry(layers(l).flatMap((item) => leaf(item).paths));
    cache.set(l, result);
    return result;
  }
  function artwork(l: Layer): Picture {
    return {
      type: 'image',
      parts: layers(l)
        .reverse()
        .map(({ id }) => ({ id })),
    };
  }
  function imageShape(picture: Picture, byId: Map<string, Layer>) {
    const shapes: Geometry[] = [];
    for (const part of picture.parts) {
      const l = part.id && byId.get(part.id);
      if (l) shapes.push(shape(l));
      else if (part.geometry) shapes.push(part.geometry);
      else if (part.raster) {
        const { width: w, height: h, x, y } = part.raster;
        shapes.push(shapeOfBox([x - w / 2, y - h / 2, w, h]));
      }
    }
    if (!shapes.length) return;
    if (shapes.length === 1) return shapes[0];
    return shapeOfBox(
      pointBounds(
        shapes.flatMap((g) => {
          const [l, t, w, h] = contourBounds(g);
          return [
            [l, t],
            [l + w, t + h],
          ] as Point[];
        })
      )
    );
  }
  return { shape, artwork, imageShape };
}
