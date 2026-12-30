import { color, number as n, option, socket, spec } from '@/nodes/schema';
const image = socket('image', 'Image', 'image');
const style = option('look', 'Shading', ['Soft', 'Cel', 'Unlit']);
export const surfaceNodes = {
  materialMaps: spec(
    'Material',
    'Vector Material',
    'Use the member’s bound coordinates and library material. Connect any live image to replace its corresponding map. Connect the result to Image Output or Cloth.',
    [
      socket('layer', 'Artwork', 'layer'),
      ...[
        'Base color',
        'Opacity',
        'Normal',
        'Height / bump',
        'Roughness',
        'Metalness',
        'Occlusion',
        'Emission',
      ].map((name, i) =>
        socket(['base', 'alpha', 'normal', 'height', 'rough', 'metal', 'ao', 'emit'][i], name, 'image')
      ),
      n('amount', 'Mix %', 100),
    ],
    [image],
    [],
    'SwatchBook'
  ),
  materialUV: spec(
    'Material',
    'UV Transform',
    'Animate every map on the original vector surface. Offsets are percentages of the rest artwork.',
    [image, n('scale', 'Scale %', 100), n('angle', 'Rotation °'), n('u', 'Offset U %'), n('v', 'Offset V %')],
    [image],
    [],
    'Move'
  ),
  materialStyle: spec(
    'Material',
    'Surface Finish',
    'Control bump, normal strength, reflectance, highlights, rim and shadow colors without editing the shared swatch.',
    [
      image,
      n('normal', 'Normal %', 100),
      n('bump', 'Bump %', 48),
      n('rough', 'Roughness bias'),
      n('metal', 'Metalness bias'),
      n('shine', 'Highlights %', 42),
      n('rim', 'Rim %', 17),
      color('rimColor', 'Edge tint', '#ffcf9c'),
      color('shadow', 'Shadow tint', '#211932'),
      n('bands', 'Cel bands', 4),
      n('glow', 'Emission gain', 100),
    ],
    [image],
    [style],
    'Palette'
  ),
  materialWarp: spec(
    'Material',
    'UV Warp',
    'Warp the surface UVs by a percentage before shading (0 is straight, 100 is the authored warp).',
    [image, n('warp', 'UV warp %', 100)],
    [image],
    [],
    'Wind'
  ),
  materialReceive: spec(
    'Material',
    'Light Response',
    'How strongly the surface receives 2D lights, as a percentage of the authored response.',
    [image, n('response', 'Light response %', 100)],
    [image],
    [],
    'Sun'
  ),
  materialMask: spec(
    'Material',
    'Material Mask',
    'Multiply the surface alpha by a mask image. Amount blends between unmasked and masked.',
    [image, socket('mask', 'Mask', 'image'), n('amount', 'Mask %', 100)],
    [image],
    [],
    'Layers'
  ),
  materialBlend: spec(
    'Material',
    'Blend Materials',
    'Merge a second material stream’s maps over the first per map slot (base, normal, roughness…). Mix sets the surface mix amount.',
    [image, socket('over', 'Over', 'image'), n('amount', 'Mix %', 100)],
    [image],
    [],
    'Blend'
  ),
  surfaceLamp: spec(
    'Material',
    '2D Surface Light',
    'Override the lighting of a material stream, in local coordinates. Animate point position, direction, elevation and falloff with numeric sockets.',
    [
      image,
      color('color', 'Light color', '#ffe5c1'),
      socket('position', 'Position', 'vec2'),
      n('x', 'Position X %', -35),
      n('y', 'Position Y %', -35),
      n('power', 'Intensity %', 115),
      n('angle', 'Direction °', -132),
      n('height', 'Elevation °', 48),
      n('radius', 'Radius', 720),
      n('decay', 'Falloff %', 120),
    ],
    [image],
    [option('lamp', 'Type', ['Point', 'Directional', 'Ambient'])],
    'Sun'
  ),
};
