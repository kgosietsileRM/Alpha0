import { makeCanvas } from '@/app/dom';
import { paintPicture, sources } from '@/engine/compositor';
import { workingProject } from '@/state/editor';
import { texture, transformTile } from './texture';
import type { TileReader } from './shaderFlow';
const reading = new Set<string>();
/** Live layers and swatches can reference a graph back through another scene.
 * Stop recursion at the renderer boundary as well as at the cable validator. */
export const readMap: TileReader = ({
  scene: sc,
  owner,
  frame,
  size,
  layer,
  asset,
  picture,
  material,
  map,
  mapped,
}) => {
  const key = [sc.id, owner.id, material, map].join(':');
  if (reading.size >= 8 || (material && reading.has(key))) return new Uint8ClampedArray(size * size * 4);
  const id = material ? key : key + ':' + reading.size;
  reading.add(id);
  let canvas = makeCanvas(size, size);
  try {
    const swatch = material && workingProject().materials?.find((t) => t.id === material);
    if (picture) paintPicture(canvas, picture, owner, sc, frame, { proof: true, depth: reading.size }, true);
    else if (map && swatch) {
      const source = layer ?? sc.layers.find((l) => l.surface?.id === material) ?? owner;
      canvas = texture(map, swatch, source, sc, frame, { proof: true, depth: reading.size }, size, true);
      if (mapped)
        transformTile(canvas, swatch.maps[map], swatch.smooth, source.surface, undefined, map === 'normal');
    } else if (asset && sources[asset]?.img)
      canvas.getContext('2d')!.drawImage(sources[asset].img!, 0, 0, size, size);
    return canvas.getContext('2d')!.getImageData(0, 0, size, size).data;
  } finally {
    canvas.width = 1;
    reading.delete(id);
  }
};
