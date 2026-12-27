import { color, field, number as num, option, socket, spec } from '@/nodes/schema';
import { channels, ids, blends } from './model';
const image = socket('image', 'Image', 'image'),
  mat = socket('surface', 'Surface', 'surface'),
  layer = socket('layer', 'Object', 'layer');
const maps = ids.map((k) => socket(k, channels[k], 'image'));
const size = num('resolution', 'Resolution', 384),
  channel = (id: string, title: string) => socket(id, title, 'field');
export const shaderNodes = {
  pbrSurface: spec(
    'Materials',
    'Principled Surface',
    'A physically based 3D surface. The eight image inputs use the same map names as Vector Material. Connect a surface to Material Output or Apply Material. Use Lit or Cinematic to see lighting.',
    [
      ...maps,
      color('color', 'Base tint', '#ffffff'),
      num('roughness', 'Roughness %', 52),
      num('metallic', 'Metallic %'),
      num('opacity', 'Opacity %', 100),
      color('radiance', 'Glow color', '#ffffff'),
      num('glow', 'Emission %'),
      num('normalScale', 'Normal %', 100),
      num('bump', 'Bump %', 32),
      num('occlusion', 'AO %', 100),
      num('coat', 'Clearcoat %'),
      num('polish', 'Coat rough %', 10),
      num('sheen', 'Sheen %'),
      num('ior', 'IOR', 1.5),
      num('transmit', 'Transmission %'),
      num('thickness', 'Thickness', 0.5),
    ],
    [mat],
    [option('shading', 'Shading', ['Standard', 'Unlit'])],
    'Orbit'
  ),
  mixSurface: spec(
    'Materials',
    'Mix Surfaces',
    'Interpolate surface parameters and texture maps. Use Mix Texture with a mask for local blends.',
    [socket('a', 'Surface A', 'surface'), socket('b', 'Surface B', 'surface'), num('factor', 'Factor', 0.5)],
    [mat],
    [],
    'Blend'
  ),
  surfaceOut: spec(
    'Materials',
    'Material Output',
    'Apply a surface directly to a member’s 3D primitive, card or model. Preserves camera, transforms, armature and animation. Original passes through without overriding the scene.',
    [layer, mat],
    [mat],
    [option('route', 'Routing', ['Apply to object', 'Original'])],
    'ArrowRightToLine'
  ),
  libraryMap: spec(
    'Materials',
    'Material Library',
    'Sample all eight composited channels from a Material Studio swatch. Choose artwork for materials based on layer pixels.',
    [{ ...socket('layer', 'Artwork', 'layer'), optional: true }, size],
    maps,
    [field('material', 'Material', 'text'), option('uvmode', 'Coordinates', ['Tile', 'Use map UV'])],
    'SwatchBook'
  ),
  imageMap: spec(
    'Materials',
    'Image Texture',
    'Import or pick an image. Connect U and V fields for animated projections. Outputs the full tile plus individual channels as fields.',
    [channel('u', 'U'), channel('v', 'V'), num('scaleU', 'Scale U %', 100), num('scaleV', 'Scale V %', 100), size],
    [
      image,
      channel('gray', 'Luminance'),
      channel('r', 'Red'),
      channel('g', 'Green'),
      channel('b', 'Blue'),
      channel('a', 'Alpha'),
    ],
    [
      field('asset', 'Image', 'text'),
      option('wrap', 'Wrap', ['Repeat', 'Clamp', 'Mirror']),
      option('filter', 'Filtering', ['Linear', 'Closest']),
      option('channel', 'Read', [
        'RGBA',
        'Red',
        'Green',
        'Blue',
        'Alpha',
        'Luminance',
        'Invert',
        'Normal flip Y',
      ]),
    ],
    'FileImage'
  ),
  separateMap: spec(
    'Materials',
    'Separate Channels',
    'Read a live image stream into per-sample fields, including packed occlusion, roughness and metallic maps.',
    [image, channel('u', 'U'), channel('v', 'V'), size],
    [
      channel('gray', 'Luminance'),
      channel('r', 'Red / AO'),
      channel('g', 'Green / rough'),
      channel('b', 'Blue / metal'),
      channel('a', 'Alpha'),
    ],
    [
      option('wrap', 'Wrap', ['Repeat', 'Clamp', 'Mirror']),
      option('filter', 'Filtering', ['Linear', 'Closest']),
    ],
    'Split'
  ),
  layerMap: spec(
    'Materials',
    'Mix Texture',
    'Blend two image maps with an optional mask. Factor controls blend strength, including when the mask is connected.',
    [
      socket('a', 'Base', 'image'),
      socket('b', 'Top', 'image'),
      socket('mask', 'Mask', 'image'),
      num('factor', 'Factor', 1),
    ],
    [image],
    [
      option('blend', 'Blend', Object.keys(blends)),
      option('mode', 'Mask', ['Luminance', 'Alpha', 'Inverted']),
    ],
    'Layers'
  ),
  gradeMap: spec(
    'Materials',
    'Texture Levels',
    'Remap texture intensity and alpha with shadows, highlights, gamma, contrast and invert. Useful for tuning PBR textures.',
    [
      image,
      num('low', 'Black point'),
      num('high', 'White point', 1),
      num('gamma', 'Gamma', 1),
      num('contrast', 'Contrast %', 100),
      num('gain', 'Gain', 1),
      color('tint', 'Tint', '#ffffff'),
    ],
    [image],
    [option('mode', 'Mode', ['Color', 'Invert', 'Grayscale', 'Normal flip Y', 'Alpha'])],
    'SlidersHorizontal'
  ),
  checkerMap: spec(
    'Materials',
    'Checker Texture',
    'Procedural two-color checker. Scale is cells across the tile; softness feathers the edges.',
    [
      channel('u', 'U'),
      channel('v', 'V'),
      color('a', 'Color A', '#20242e'),
      color('b', 'Color B', '#ff784b'),
      num('cells', 'Cells', 8),
      num('soft', 'Softness %', 0),
      num('angle', 'Rotation °'),
      size,
    ],
    [image, channel('gray', 'Luminance')],
    [option('wrap', 'Wrap', ['Repeat', 'Clamp', 'Mirror'])],
    'Grid2x2'
  ),
  gradientMap: spec(
    'Materials',
    'Gradient Texture',
    'Linear or radial two-color gradient with centre, rotation and softness.',
    [
      channel('u', 'U'),
      channel('v', 'V'),
      color('a', 'Color A', '#101b36'),
      color('b', 'Color B', '#54d8cc'),
      num('x', 'Centre X %', 50),
      num('y', 'Centre Y %', 50),
      num('angle', 'Rotation °'),
      num('soft', 'Softness %', 0),
      size,
    ],
    [image, channel('gray', 'Luminance')],
    [option('mode', 'Shape', ['Linear', 'Radial'])],
    'Blend'
  ),
  stripesMap: spec(
    'Materials',
    'Stripe Texture',
    'Procedural bands with width, rotation and feathered edges.',
    [
      channel('u', 'U'),
      channel('v', 'V'),
      color('a', 'Color A', '#20242e'),
      color('b', 'Color B', '#ff784b'),
      num('width', 'Band width %', 20),
      num('angle', 'Rotation °'),
      num('soft', 'Softness %', 10),
      size,
    ],
    [image, channel('gray', 'Luminance')],
    [option('wrap', 'Wrap', ['Repeat', 'Clamp', 'Mirror'])],
    'Rows3'
  ),
  noiseMap: spec(
    'Materials',
    'Noise Texture',
    'Seeded fractal noise tinted between two colors, with luminance field output.',
    [
      channel('u', 'U'),
      channel('v', 'V'),
      color('a', 'Color A', '#101b36'),
      color('b', 'Color B', '#ffcf9c'),
      num('scale', 'Scale', 4),
      num('detail', 'Detail', 3),
      num('seed', 'Seed', 5),
      size,
    ],
    [image, channel('gray', 'Luminance')],
    [option('wrap', 'Wrap', ['Repeat', 'Clamp', 'Mirror'])],
    'ChartSpline'
  ),
  voronoiMap: spec(
    'Materials',
    'Voronoi Texture',
    'Seeded cellular texture. Edge width highlights cell borders; outputs luminance field.',
    [
      channel('u', 'U'),
      channel('v', 'V'),
      color('a', 'Color A', '#1c2436'),
      color('b', 'Color B', '#65bdda'),
      num('cells', 'Cells', 6),
      num('seed', 'Seed', 3),
      num('edge', 'Edge %', 12),
      size,
    ],
    [image, channel('gray', 'Luminance')],
    [option('wrap', 'Wrap', ['Repeat', 'Clamp', 'Mirror'])],
    'Hexagon'
  ),
};
