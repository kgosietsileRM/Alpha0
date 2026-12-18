import { color, number as n, option, socket, spec } from '@/nodes/schema';
const image = socket('image', 'Image', 'image');
const style = option('look', 'Shading', ['Soft', 'Cel', 'Unlit']);
export const surfaceNodes = {
  materialMaps: spec(
    'Materials',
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
    'Materials',
    'UV Transform',
    'Animate every map on the original vector surface. Offsets are percentages of the rest artwork.',
    [image, n('scale', 'Scale %', 100), n('angle', 'Rotation °'), n('u', 'Offset U %'), n('v', 'Offset V %')],
    [image],
    [],
    'Move'
  ),
  materialStyle: spec(
    'Materials',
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
  surfaceLamp: spec(
    'Materials',
    '2D Surface Light',
    'Override the lighting of a material stream, in local coordinates. Animate point position, direction, elevation and falloff with numeric sockets.',
    [
      image,
      color('color', 'Light color', '#ffe5c1'),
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
