import { color, field, number as num, option, socket, spec } from './schema';
import type { Control, Port } from './types';
const pin = (id: string, title: string, initial?: number): Port => ({
  ...socket(id, title, 'field'),
  initial,
});
const axes = ['x', 'y', 'z'].map((id) => pin(id, id.toUpperCase()));
const uv = [pin('u', 'U'), pin('v', 'V')];
const result = pin('field', 'Field'),
  value = pin('field', 'Value', 0),
  selection = pin('selection', 'Selection', 1);
const ab = [pin('a', 'A', 0), pin('b', 'B', 1)];
const geo = socket('geometry', 'Geometry', 'geometry'),
  set = socket('space', 'Scene', 'space'),
  image = socket('image', 'Image', 'image');
const math = [
  'Add',
  'Subtract',
  'Multiply',
  'Divide',
  'Multiply add',
  'Power',
  'Minimum',
  'Maximum',
  'Modulo',
  'Sine',
  'Cosine',
  'Tangent',
  'Arctan2',
  'Abs',
  'Floor',
  'Round',
  'Fraction',
  'Square root',
  'Sign',
  'Ping pong',
  'Smooth min',
  'Wrap',
  'Snap',
];
const texture = (
  title: string,
  description: string,
  inputs: Port[],
  controls: Control[] = [],
  icon = 'SwatchBook'
) =>
  spec(
    'Material',
    title,
    description,
    [...inputs, num('resolution', 'Resolution', 192)],
    [image],
    controls,
    icon
  );
const at = (id: string, name: string, description: string) =>
  spec(
    'Material',
    name,
    description,
    [],
    id === 'index'
      ? [pin('index', 'Index'), pin('count', 'Count'), pin('factor', 'Factor'), pin('path', 'Path / object')]
      : axes,
    [],
    id === 'index' ? 'ListOrdered' : 'Axis3D'
  );
const range = (name: string, id: string, a = 0, b = 1) => [
  pin(id + 'Lo', name + ' min', a),
  pin(id + 'Hi', name + ' max', b),
];
const noise = [
  num('scale', 'Scale', 5),
  num('detail', 'Detail', 3),
  num('rough', 'Roughness', 0.5),
  num('seed', 'Seed', 5),
];
const ramps = [
  color('low', 'Shadows', '#101b36'),
  color('mid', 'Midtones', '#2cac98'),
  color('high', 'Highlights', '#fff0bc'),
];
export const fieldNodes = {
  positionField: at(
    'position',
    'Position',
    'Local X, Y and Z per point, object, mesh vertex or texture sample. Textures use a centered unit plane.'
  ),
  indexField: at(
    'index',
    'Index',
    'Zero-based index, total count, normalized index and path or object number. Changes with the evaluation domain.'
  ),
  normalField: at(
    'normal',
    'Normal',
    'Read the normal at each contour point or mesh vertex. The normal of a flat UV tile is +Z.'
  ),
  uvField: spec(
    'Material',
    'Texture Coordinate',
    'Read point bounds, mesh UV or pixel coordinates in 0–1 texture space.',
    [],
    [...uv, pin('radius', 'Radius'), pin('angle', 'Angle')],
    [],
    'Grid2x2'
  ),
  numberField: spec(
    'Material',
    'Value to Field',
    'Broadcast a number, animation or audio reading to all elements.',
    [num('number', 'Value', 1)],
    [result],
    [],
    'Hash'
  ),
  vectorField: spec(
    'Material',
    'Vector Field Math',
    'Per-element vector math. Defaults to the current position. Separate XYZ and length / dot product.',
    [...axes, pin('bx', 'B X', 1), pin('by', 'B Y', 1), pin('bz', 'B Z', 1), pin('scale', 'Scale', 1)],
    [...axes, pin('length', 'Value')],
    [
      option('op', 'Operation', [
        'Add',
        'Subtract',
        'Multiply',
        'Scale',
        'Normalize',
        'Cross product',
        'Dot product',
        'Distance',
        'Reflect',
      ]),
    ],
    'Move3D'
  ),
  calcField: spec(
    'Material',
    'Field Math',
    'Calculate independently for every point, vertex or pixel. Trigonometry uses radians.',
    [...ab, pin('c', 'C', 0.1)],
    [result],
    [option('op', 'Operation', math)],
    'Calculator'
  ),
  rangeField: spec(
    'Material',
    'Map Range · Field',
    'Remap and clamp an attribute or texture. Reversed ranges invert the result.',
    [value, ...range('From', 'from'), ...range('To', 'to')],
    [result],
    [option('curve', 'Interpolation', ['Linear', 'Smooth', 'Unclamped'])],
    'ChartSpline'
  ),
  compareField: spec(
    'Material',
    'Compare · Field',
    'Create a selection from an inequality. Equal uses the tolerance.',
    [...ab, num('tolerance', 'Tolerance', 0.001)],
    [selection],
    [option('op', 'Compare', ['Greater than', 'Less than', 'Equal', 'Not equal', 'At least', 'At most'])],
    'Binary'
  ),
  logicField: spec(
    'Material',
    'Boolean Math · Field',
    'Combine selections using 0.5 as the boundary.',
    ab,
    [selection],
    [option('op', 'Operation', ['And', 'Or', 'Not', 'Xor', 'And not'])],
    'GitBranch'
  ),
  mixField: spec(
    'Material',
    'Mix Fields',
    'Interpolate per element, or switch A to B with a selection.',
    [...ab, pin('factor', 'Factor', 0.5)],
    [result],
    [option('curve', 'Mode', ['Mix', 'Switch', 'Smooth'])],
    'Blend'
  ),
  randomField: spec(
    'Material',
    'Random Field',
    'Stable random value for each index or integer ID. The seed and range accept ordinary animation.',
    [pin('index', 'ID'), num('min', 'Min'), num('max', 'Max', 1), num('seed', 'Seed', 42)],
    [result],
    [],
    'Sparkles'
  ),
  noiseField: spec(
    'Material',
    'Noise Field',
    'Fractal 3D noise at each XYZ position. Animate W or feed the Texture Coordinate and Mapping nodes.',
    [...axes, ...noise, num('w', 'W')],
    [result],
    [],
    'Waves'
  ),
  mappingField: spec(
    'Material',
    'Mapping',
    'Scale, rotate and offset UVs before a procedural texture or an image texture.',
    [
      ...uv,
      num('sx', 'Scale U', 1),
      num('sy', 'Scale V', 1),
      num('angle', 'Rotation °'),
      num('tx', 'Offset U'),
      num('ty', 'Offset V'),
    ],
    uv,
    [option('wrap', 'Wrap', ['Repeat', 'Mirror', 'Clamp', 'Extend'])],
    'Move'
  ),
  tileField: spec(
    'Material',
    'Pattern Texture',
    'Periodic patterns with UV and seed. Cells use Voronoi boundaries. Output a height or mask field.',
    [...uv, num('density', 'Density', 7), num('seed', 'Seed', 31)],
    [result],
    [
      option('pattern', 'Pattern', [
        'Checks',
        'Stripes',
        'Dots',
        'Weave',
        'Grain',
        'Marble',
        'Tiles',
        'Gradient',
        'Radial',
        'Clouds',
        'Wood',
        'Bricks',
        'Waves',
        'Cells',
        'Rings',
      ]),
    ],
    'Grid2x2'
  ),
  distanceField: spec(
    'Material',
    'Distance Field',
    'Signed distance to a sphere, box or plane. Use Compare for selections or Map Range for falloff.',
    [...axes, num('size', 'Radius', 0.3)],
    [pin('field', 'Distance'), pin('inside', 'Inside')],
    [option('shape', 'Shape', ['Sphere', 'Box', 'Plane'])],
    'Crosshair'
  ),
  captureField: spec(
    'Material',
    'Capture Attribute',
    'Freeze a named numeric value on the chosen domain — per point, per edge or per shape. Read it downstream after moving or separating geometry.',
    [geo, value],
    [geo, result],
    [field('name', 'Name', 'text', 'weight'), option('domain', 'Domain', ['Points', 'Edges', 'Shapes'])],
    'BookMarked'
  ),
  attributeField: spec(
    'Material',
    'Named Attribute',
    'Read a previously captured attribute by name. Points read per point; Edges and Shapes read from the wired geometry’s edge/shape fields (same geometry the field will sample). Missing entries use the fallback.',
    [{ ...geo, optional: true }, num('fallback', 'Fallback')],
    [result, pin('exists', 'Exists')],
    [field('name', 'Name', 'text', 'weight'), option('domain', 'Domain', ['Points', 'Edges', 'Shapes'])],
    'BookOpenText'
  ),
  setPosition: spec(
    'Material',
    'Set Position',
    'Displace path vertices using fields. Selection is a continuous 0–1 weight. Use Normal × distance for inflation.',
    [
      geo,
      selection,
      pin('x', 'X', 0),
      pin('y', 'Y', 0),
      pin('normal', 'Along normal', 0),
      num('factor', 'Strength', 1),
    ],
    [geo],
    [option('mode', 'Mode', ['Offset', 'Absolute'])],
    'Move'
  ),
  separateField: spec(
    'Material',
    'Separate Geometry',
    'Split a path stream by a selection. Keep complete paths or selected points in their original order.',
    [geo, selection],
    [geo, socket('rest', 'Inverted', 'geometry')],
    [option('domain', 'Domain', ['Points', 'Paths'])],
    'Split'
  ),
  paintField: spec(
    'Material',
    'Color by Field',
    'Tint each path by its average point value and selection. Existing strokes and shape metadata stay intact.',
    [geo, value, selection, color('a', 'Color A', '#1aaea7'), color('b', 'Color B', '#ff8f56')],
    [geo],
    [option('part', 'Paint', ['Fill', 'Stroke', 'Both'])],
    'Palette'
  ),
  sampleField: spec(
    'Material',
    'Sample Index',
    'Read a field and point coordinates at one index as ordinary values. Use these for object properties, audio or materials.',
    [geo, value, num('index', 'Index')],
    [
      socket('value', 'Value'),
      socket('x', 'X'),
      socket('y', 'Y'),
      socket('count', 'Count'),
      socket('position', 'Position', 'vec2'),
    ],
    [option('mode', 'Mode', ['Clamp', 'Loop'])],
    'ScanEye'
  ),
  shredGeometry: spec(
    'Material',
    'Shred Geometry',
    'Break geometry down to its smallest unit: every point, edge or shape becomes its own path, stamped with a unit point field. Domain is explicit: Points, Edges or Shapes.',
    [geo],
    [geo, socket('count', 'Units')],
    [option('domain', 'Domain', ['Points', 'Edges', 'Shapes'])],
    'Scissors'
  ),
  pointAt: spec(
    'Material',
    'Point At',
    'Reference one point of the geometry by index: its single-point path, position and place. Index clamps or loops over all points.',
    [geo, num('index', 'Index', 0)],
    [
      geo,
      socket('position', 'Position', 'vec3'),
      socket('x', 'X'),
      socket('y', 'Y'),
      socket('index', 'Index'),
      socket('count', 'Points'),
    ],
    [option('mode', 'Mode', ['Clamp', 'Loop'])],
    'CircleDot'
  ),
  edgeAt: spec(
    'Material',
    'Edge At',
    'Reference one edge of the geometry by index: its two-point path, length and midpoint. Closed shapes contribute their closing edge. Index clamps or loops.',
    [geo, num('index', 'Index', 0)],
    [
      geo,
      socket('length', 'Length'),
      socket('x', 'Mid X'),
      socket('y', 'Mid Y'),
      socket('midpoint', 'Midpoint', 'vec2'),
      socket('index', 'Index'),
      socket('count', 'Edges'),
    ],
    [option('mode', 'Mode', ['Clamp', 'Loop'])],
    'Spline'
  ),
  shapeAt: spec(
    'Material',
    'Shape At',
    'Reference one shape (path) of the geometry by index: the shape alone, its point count and place. Index clamps or loops over all shapes.',
    [geo, num('index', 'Index', 0)],
    [geo, socket('points', 'Points'), socket('index', 'Index'), socket('count', 'Shapes')],
    [option('mode', 'Mode', ['Clamp', 'Loop'])],
    'Shapes'
  ),
  toParticles: spec(
    'Material',
    'To Particles',
    'Turn every point of the geometry into a particle disc with the point’s fields attached — ready for viewers and colliders.',
    [geo, num('radius', 'Radius', 4)],
    [geo, socket('count', 'Particles')],
    [],
    'Atom'
  ),
  statsField: spec(
    'Material',
    'Attribute Statistic',
    'Reduce a field over the selected points to ordinary numbers.',
    [geo, value, selection],
    [
      socket('mean', 'Mean'),
      socket('sum', 'Sum'),
      socket('min', 'Minimum'),
      socket('max', 'Maximum'),
      socket('count', 'Count'),
      socket('sd', 'Std. deviation'),
    ],
    [],
    'BarChart3'
  ),
  evaluateField: spec(
    'Material',
    'Evaluate at Position',
    'Sample a field on the unit texture plane at U, V, with optional depth and index. Converts a field to a single number.',
    [value, num('u', 'U', 0.5), num('v', 'V', 0.5), num('z', 'Z'), num('index', 'Index')],
    [socket('value', 'Value')],
    [],
    'LocateFixed'
  ),
  objectField: spec(
    'Material',
    'Set Instance Fields',
    'Modify the position, rotation and scale of every 3D object in a scene or instance array. X/Y/Z read object origins.',
    [
      set,
      selection,
      pin('x', 'Offset X', 0),
      pin('y', 'Offset Y', 0),
      pin('z', 'Offset Z', 0),
      pin('roll', 'Z angle °', 0),
      pin('size', 'Scale', 1),
    ],
    [set],
    [],
    'Boxes'
  ),
  vertexField: spec(
    'Material',
    'Set Mesh Position',
    'Displace each mesh vertex along its local normal or XYZ. Position is in local geometry units, before object scale.',
    [
      set,
      selection,
      pin('x', 'Offset X', 0),
      pin('y', 'Offset Y', 0),
      pin('z', 'Offset Z', 0),
      pin('normal', 'Along normal', 0),
      num('factor', 'Strength', 1),
    ],
    [set],
    [],
    'Box'
  ),
  rampMap: texture(
    'Color Ramp',
    'Turn a field into a color texture or mask. Choose three stops and interpolation. Feed any image or material input.',
    [
      pin('field', 'Factor'),
      ...ramps,
      num('start', 'Start'),
      num('stop', 'Midpoint', 0.5),
      num('end', 'End', 1),
      pin('alpha', 'Alpha', 1),
    ],
    [option('curve', 'Interpolation', ['Smooth', 'Linear', 'Constant', 'Two colors'])],
    'Palette'
  ),
  packMap: texture(
    'Combine Channels',
    'Pack numeric fields as RGBA. For ORM maps: occlusion → red, roughness → green, metallic → blue.',
    [
      pin('r', 'Red / AO', 1),
      pin('g', 'Green / rough', 0.5),
      pin('b', 'Blue / metal', 0),
      pin('a', 'Alpha', 1),
    ],
    [],
    'Layers'
  ),
  monoMap: texture(
    'Field to Texture',
    'Bake a grayscale field into a live image socket for masks, height, roughness or emission.',
    [pin('field', 'Value'), num('gain', 'Gain', 1), num('bias', 'Bias')],
    [option('mode', 'Mode', ['Grayscale', 'Alpha', 'Invert'])],
    'SwatchBook'
  ),
  normalMap: texture(
    'Bump to Normal',
    'Convert a height field to tangent space normals. Edges wrap for seamless tiling.',
    [pin('field', 'Height'), num('strength', 'Strength', 2)],
    [option('format', 'Format', ['OpenGL', 'DirectX'])],
    'Orbit'
  ),
  generateUV: spec(
    'Material',
    'Generate UVs',
    'Write stored texture coordinates onto the geometry: per shape, over the whole stream, or planar world units (100 units per tile). Stored UVs stick to points under later transforms; Texture Coordinate reads them.',
    [geo, num('scale', 'UV Scale', 1)],
    [geo],
    [
      option('projection', 'Projection', ['Per Shape', 'Whole Geometry', 'World Planar']),
      option('flip', 'Flip V', ['Off', 'On']),
    ],
    'Grid2x2'
  ),
  textureFill: spec(
    'Material',
    'Texture Fill',
    'Sample a texture inside the geometry in UV space: wire an image for a picture texture, or leave it unwired for the procedural pattern between Color A and B. UV projection uses Generate UVs (bounds per shape otherwise); World re-derives bounds at render. Scale, rotation and offset shape the mapping; wrap sets tiling outside 0–1.',
    [
      geo,
      { ...image, optional: true },
      color('a', 'Color A', '#1aaea7'),
      color('b', 'Color B', '#ff8f56'),
      num('scale', 'Scale', 1),
      num('rotation', 'Rotation °'),
      num('offsetU', 'Offset U'),
      num('offsetV', 'Offset V'),
    ],
    [geo],
    [
      option('pattern', 'Pattern', ['Linear', 'Radial', 'Angular', 'Diamond', 'Reflected', 'Dots', 'Stripes', 'Checks']),
      option('on', 'Texture On', ['Fill', 'Stroke', 'Both']),
      option('projection', 'Projection', ['UV', 'World']),
      option('wrap', 'Wrap', ['Repeat', 'Mirror', 'Clamp']),
      option('flip', 'Flip V', ['Off', 'On']),
    ],
    'Palette'
  ),
};
