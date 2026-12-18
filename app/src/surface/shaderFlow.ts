import { clamp, mix, mod } from '@/model/math';
import type { Scene, Layer } from '@/model/types';
import { fieldOf, reader, uvSample, type ElementSample } from '@/nodes/element';
import { colorParts, lazy, objectSignal, rasterImage, unit } from '@/nodes/fields';
import type { GraphNode, GraphResult, Picture, Signal, Signals, DrawingPass } from '@/nodes/types';
import type { Surface3 } from '@/space/data';
import { ids, blends, type MapID, type Blend } from './model';
export type MapRequest = {
  size: number;
  scene: Scene;
  frame: number;
  owner: Layer;
  picture?: Picture;
  asset?: string;
  map?: MapID;
  material?: string;
  layer?: Layer;
  mapped?: boolean;
};
export type TileReader = (params: MapRequest) => Uint8ClampedArray;
const asMat = (s: Signal | undefined) => (typeof s === 'object' && s.type === 'surface' ? s : undefined);
const drawing = (sources: Record<string, Picture>, render: DrawingPass['render']): Picture => ({
  type: 'image',
  parts: [{ drawing: { sources, render } }],
});
function blendColor(a: string, b: string, t: number) {
  const lo = colorParts(a),
    hi = colorParts(b);
  return (
    '#' +
    lo
      .map((v, k) =>
        Math.round(mix(v, hi[k], t) * 255)
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  );
}
export function mixMaterials(a: Surface3, b: Surface3, t: number): Surface3 {
  if (!t) return a;
  if (t === 1) return b;
  const mat: Surface3 = {
    ...a,
    color: blendColor(a.color, b.color, t),
    radiance: blendColor(a.radiance ?? a.color, b.radiance ?? b.color, t),
    maps: {},
    unlit: t < 0.5 ? a.unlit : b.unlit,
  };
  for (const k of [
    'metal',
    'rough',
    'glow',
    'opacity',
    'normalScale',
    'bump',
    'coat',
    'polish',
    'sheen',
    'ior',
    'transmit',
    'thickness',
    'occlusion',
  ] as const)
    mat[k] = mix(a[k] ?? (k === 'ior' ? 1.5 : 0), b[k] ?? (k === 'ior' ? 1.5 : 0), t);
  for (const k of ids) {
    const left = k === 'base' ? a.texture : a.maps?.[k],
      right = k === 'base' ? b.texture : b.maps?.[k];
    if (!left && !right) continue;
    const picture =
      left && right
        ? drawing({ left, right }, ({ canvas, read }) => {
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(read('left')!, 0, 0);
            ctx.globalAlpha = t;
            ctx.drawImage(read('right')!, 0, 0);
          })
        : (left ?? right);
    if (k === 'base') mat.texture = picture;
    else mat.maps![k] = picture;
  }
  return mat;
}
/** Sample linear RGBA in the requested UV space. Color images use alpha-weighted
 * filtering; the scalar outputs always refer to the unmodified source. */
function readPixel(
  bytes: Uint8ClampedArray,
  side: number,
  u: number,
  v: number,
  wrap: string,
  linear: boolean,
  out: number[]
) {
  const axis = (i: number) =>
    wrap === 'Clamp'
      ? clamp(i, 0, side - 1)
      : wrap === 'Mirror'
        ? Math.min(mod(i, side * 2), side * 2 - 1 - mod(i, side * 2))
        : mod(i, side);
  const x = u * side - 0.5,
    y = v * side - 0.5;
  if (!linear) {
    const k = 4 * (axis(Math.round(y)) * side + axis(Math.round(x)));
    for (let j = 0; j < 4; j++) out[j] = bytes[k + j] / 255;
    return;
  }
  const left = Math.floor(x),
    top = Math.floor(y),
    fx = x - left,
    fy = y - top;
  let alpha = 0;
  out.fill(0);
  for (let j = 0; j < 2; j++)
    for (let k = 0; k < 2; k++) {
      const o = 4 * (axis(top + j) * side + axis(left + k)),
        weight = (k ? fx : 1 - fx) * (j ? fy : 1 - fy) * bytes[o + 3];
      alpha += weight;
      for (let a = 0; a < 3; a++) out[a] += weight * bytes[o + a];
    }
  if (alpha) for (let m = 0; m < 3; m++) out[m] /= 255 * alpha;
  out[3] = alpha / 255;
}
export function shaderFlow(
  n: GraphNode,
  i: Signals,
  x: (key: string, otherwise?: number) => number,
  col: (k: string) => string,
  source: Layer | undefined,
  owner: Layer,
  scene: Scene,
  frame: number,
  result: GraphResult,
  warn: (s: string) => Signals,
  read?: TileReader
): Signals {
  const c = n.values,
    pic = (k: string) => objectSignal(i[k], 'image');
  const size = Math.round(clamp(x('resolution'), 16, 1024)),
    params = { size, owner, scene, frame };
  const tile = (pixels: () => Uint8ClampedArray) =>
    rasterImage({ cols: size, rows: size, width: scene.w, height: scene.h, x: 0, y: 0, pixels });
  switch (n.kind) {
    case 'pbrSurface': {
      const surface: Surface3 = {
        type: 'surface',
        color: col('color'),
        texture: pic('base'),
        rough: clamp(x('roughness'), 0, 100),
        metal: clamp(x('metallic'), 0, 100),
        opacity: clamp(x('opacity'), 0, 100),
        glow: clamp(x('glow'), 0, 2000),
        radiance: col('radiance'),
        unlit: c.shading === 'Unlit',
        normalScale: clamp(x('normalScale'), -1000, 1000),
        bump: clamp(x('bump'), -1000, 1000),
        occlusion: clamp(x('occlusion'), 0, 100),
        coat: clamp(x('coat'), 0, 100),
        polish: clamp(x('polish'), 0, 100),
        sheen: clamp(x('sheen'), 0, 100),
        ior: clamp(x('ior'), 1, 2.333),
        transmit: clamp(x('transmit'), 0, 100),
        thickness: clamp(x('thickness'), 0, 1e4),
        maps: {},
      };
      for (const k of ids) if (k !== 'base' && pic(k)) surface.maps![k] = pic(k);
      return { surface };
    }
    case 'mixSurface': {
      const a = asMat(i.a),
        b = asMat(i.b);
      if (!a || !b) return warn('Connect two surfaces');
      return { surface: mixMaterials(a, b, unit(x('factor'))) };
    }
    case 'surfaceOut': {
      const surface = asMat(i.surface);
      if (!source?.space || !['Block', 'Model', 'Card'].includes(source.space.role))
        return warn('Choose a 3D object, card or model');
      if (!surface) return warn('Connect a surface');
      if (c.route !== 'Original')
        (result.surfaces ??= new Map()).set(source.id, { ...surface, owner: owner.id });
      return { surface };
    }
    case 'libraryMap': {
      const material = String(c.material || source?.surface?.id || '');
      if (!material || !read) return warn('Choose a project material');
      return Object.fromEntries(
        ids.map((map) => [
          map,
          tile(() => read({ ...params, map, material, layer: source, mapped: c.uvmode === 'Use map UV' })),
        ])
      );
    }
    case 'imageMap':
    case 'separateMap': {
      const asset = String(c.asset || ''),
        picture = pic('image');
      if (!read || (!picture && !asset))
        return warn(n.kind === 'imageMap' ? 'Import or choose a texture' : 'Connect an image');
      const bytes = lazy(() => read({ ...params, asset, picture }));
      const U = reader(i.u, (p) => p.u),
        V = reader(i.v, (p) => p.v),
        rgba = [0, 0, 0, 0, 0];
      let last: ElementSample | undefined;
      const sample = (p: ElementSample) => {
        if (last === p) return rgba;
        readPixel(bytes(), size, U(p), V(p), String(c.wrap), c.filter !== 'Closest', rgba);
        last = p;
        rgba[4] = rgba[0] * 0.2126 + rgba[1] * 0.7152 + rgba[2] * 0.0722;
        return rgba;
      };
      const streams: Signals = {};
      for (const [j, key] of ['r', 'g', 'b', 'a', 'gray'].entries())
        streams[key] = fieldOf(key, (p) => sample(p)[j]);
      if (n.kind === 'imageMap')
        streams.image = tile(() => {
          if (i.u === undefined && i.v === undefined && c.channel === 'RGBA') return bytes();
          const out = new Uint8ClampedArray(size * size * 4),
            channel = ['Red', 'Green', 'Blue', 'Alpha', 'Luminance'].indexOf(String(c.channel));
          for (let k = 0; k < size ** 2; k++) {
            const pixel = sample(
              uvSample(((k % size) + 0.5) / size, (Math.floor(k / size) + 0.5) / size, k, size)
            );
            for (let j = 0; j < 3; j++)
              out[k * 4 + j] =
                255 *
                (channel >= 0
                  ? pixel[channel]
                  : c.channel === 'Invert' || (c.channel === 'Normal flip Y' && j === 1)
                    ? 1 - pixel[j]
                    : pixel[j]);
            out[k * 4 + 3] = channel >= 0 ? 255 : 255 * pixel[3];
          }
          return out;
        });
      return streams;
    }
    case 'layerMap': {
      const a = pic('a'),
        b = pic('b'),
        mask = pic('mask'),
        factor = unit(x('factor'));
      if (!a || !b) return warn('Connect a base and a top texture');
      const sources: Record<string, Picture> = { a, b };
      if (mask) sources.mask = mask;
      return {
        image: drawing(sources, ({ canvas, read }) => {
          const g = canvas.getContext('2d')!,
            w = canvas.width,
            h = canvas.height,
            top = read('b')!,
            mask = read('mask');
          g.drawImage(read('a')!, 0, 0);
          g.globalAlpha = factor;
          g.globalCompositeOperation = blends[c.blend as Blend] || 'source-over';
          if (!mask) {
            g.drawImage(top, 0, 0);
            return;
          }
          const pixels = top.getContext('2d')!.getImageData(0, 0, w, h),
            m = mask.getContext('2d')!.getImageData(0, 0, w, h).data;
          for (let j = 0; j < m.length; j += 4) {
            const t =
              (m[j + 3] / 255) *
              (c.mode === 'Alpha' ? 1 : (0.2126 * m[j] + 0.7152 * m[j + 1] + 0.0722 * m[j + 2]) / 255);
            pixels.data[j + 3] *= c.mode === 'Inverted' ? 1 - t : t;
          }
          const tmp = document.createElement('canvas');
          tmp.width = w;
          tmp.height = h;
          tmp.getContext('2d')!.putImageData(pixels, 0, 0);
          g.drawImage(tmp, 0, 0);
          tmp.width = 1;
        }),
      };
    }
    case 'gradeMap': {
      const image = pic('image');
      if (!image) return warn('Connect an image to adjust');
      const low = x('low'),
        range = x('high') - low || 1,
        gain = x('gain'),
        contrast = x('contrast') * 0.01,
        gamma = 1 / clamp(x('gamma'), 0.01, 100),
        tint = colorParts(col('tint'));
      const curve = (v: number) =>
        unit((unit((v / 255 - low) / range) ** gamma - 0.5) * contrast + 0.5) * gain * 255;
      return {
        image: drawing({ image }, ({ canvas, read }) => {
          const pixels = read('image')!.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height),
            data = pixels.data;
          for (let k = 0; k < data.length; k += 4) {
            const gray = 0.2126 * data[k] + 0.7152 * data[k + 1] + 0.0722 * data[k + 2];
            if (c.mode === 'Alpha') {
              data[k + 3] = curve(data[k + 3]);
              continue;
            }
            for (let j = 0; j < 3; j++)
              data[k + j] =
                curve(
                  c.mode === 'Grayscale'
                    ? gray
                    : c.mode === 'Invert' || (c.mode === 'Normal flip Y' && j === 1)
                      ? 255 - data[k + j]
                      : data[k + j]
                ) * tint[j];
          }
          canvas.getContext('2d')!.putImageData(pixels, 0, 0);
        }),
      };
    }
  }
  return {};
}
