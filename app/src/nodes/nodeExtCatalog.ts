import { color, enumPort, int, number as num, option, sectioned, socket, spec, vec2, vec3 } from './schema';
import type { Port } from './types';

const result = socket('value', 'Result');
const geo = socket('geometry', 'Geometry', 'geometry');
const vec2Out = socket('result', 'Vector XY', 'vec2');
const vec3Out = socket('result', 'Vector XYZ', 'vec3');
const deg = (id: string, title: string, initial = 0): Port => num(id, title, initial, 'deg');

/** Additional math nodes: vectors, angles, easing, quantization and hashing. */
export const mathExtNodes = {
  vecMath: spec(
    'Math',
    'Vector Math',
    'Two-dimensional vector arithmetic. Dot and Length report in X; Angle reports degrees in Y.',
    [vec2('a', 'A'), vec2('b', 'B'), num('scale', 'Scale', 1)],
    [vec2Out, socket('length', 'Length'), socket('angle', 'Angle °')],
    [
      option('op', 'Operation', [
        'Add',
        'Subtract',
        'Scale A',
        'Dot',
        'Cross',
        'Length',
        'Angle',
        'Normalize',
        'Rotate A by B',
        'Lerp',
      ]),
    ],
    'MoveDiagonal'
  ),
  vec3Math: spec(
    'Math',
    'Vector 3D Math',
    'Three-dimensional vector arithmetic. Dot and Length report in X.',
    [vec3('a', 'A'), vec3('b', 'B'), num('scale', 'Scale', 1)],
    [vec3Out, socket('length', 'Length'), socket('dot', 'Dot')],
    [option('op', 'Operation', ['Add', 'Subtract', 'Scale A', 'Dot', 'Cross', 'Length', 'Normalize'])],
    'Axis3D'
  ),
  angleMath: spec(
    'Math',
    'Angle Math',
    'Shortest-path angle arithmetic in degrees.',
    [deg('a', 'A °'), deg('b', 'B °'), num('factor', 'Factor', 0.5)],
    [result, socket('wrapped', 'Wrapped °', 'value')],
    [option('op', 'Operation', ['Shortest difference', 'Wrap to ±180', 'Wrap to 0–360', 'Lerp shortest', 'Mid angle'])],
    'RotateCw'
  ),
  ease: spec(
    'Math',
    'Ease Curve',
    'Shape a 0–1 value with classic easing curves.',
    [num('value', 'Value', 0.5), num('power', 'Power', 2)],
    [result],
    [
      option('curve', 'Curve', [
        'Smoothstep',
        'Smootherstep',
        'Ease in quad',
        'Ease out quad',
        'Ease in-out quad',
        'Ease in cubic',
        'Ease out cubic',
        'Ease in-out cubic',
        'Exponential',
      ]),
    ],
    'ChartSpline'
  ),
  sCurve: spec(
    'Math',
    'S-Curve',
    'Contrast curve around the midpoint. Amount 100 is neutral.',
    [num('value', 'Value', 0.5), num('amount', 'Amount %', 150, '%')],
    [result],
    [],
    'ChartLine'
  ),
  quantize: spec(
    'Math',
    'Quantize',
    'Snap a value to step multiples.',
    [num('value', 'Value'), num('step', 'Step', 1)],
    [result],
    [option('mode', 'Mode', ['Round', 'Floor', 'Ceil', 'Truncate'])],
    'Magnet'
  ),
  wrapValue: spec(
    'Math',
    'Wrap Values',
    'Wrap, clamp or ping-pong a value inside a range.',
    [num('value', 'Value', 120), num('min', 'Min'), num('max', 'Max', 100), num('offset', 'Offset')],
    [result, socket('cycle', 'Cycle')],
    [option('mode', 'Mode', ['Wrap', 'Clamp', 'Ping-pong'])],
    'Repeat'
  ),
  hash: spec(
    'Math',
    'Hash',
    'Deterministic pseudo-random value from seed and index. Stable at every frame.',
    [num('index', 'Index'), num('seed', 'Seed', 1), num('min', 'Min'), num('max', 'Max', 1)],
    [result],
    [],
    'Hash'
  ),
  combineValues: spec(
    'Math',
    'Combine Values',
    'Add, multiply, average or bound four values.',
    [num('a', 'A'), num('b', 'B', 1), num('c', 'C', 2), num('d', 'D', 3)],
    [result],
    [option('op', 'Operation', ['Add', 'Multiply', 'Average', 'Minimum', 'Maximum'])],
    'Sigma'
  ),
  stepRamp: spec(
    'Math',
    'Step Ramp',
    'Staircase through a count of equal steps between two values.',
    [num('value', 'Value', 0.5), num('steps', 'Steps', 8), num('from', 'From'), num('to', 'To', 1)],
    [result, socket('step', 'Step index')],
    [],
    'ChartGantt'
  ),
};

/** Converters between the wire families: units, colors, vectors, text and lists. */
export const convertNodes = {
  toBoolean: spec(
    'Convert',
    'Value to Boolean',
    'Threshold a number into a Boolean result.',
    [num('value', 'Value'), num('threshold', 'Threshold')],
    [socket('result', 'Result', 'boolean')],
    [option('op', 'Comparison', ['At least', 'Greater than', 'Equal', 'Not equal'])],
    'Binary'
  ),
  toValue: spec(
    'Convert',
    'Boolean to Value',
    'Boolean as 1 or 0, with custom true/false levels.',
    [socket('value', 'Value', 'boolean'), num('true', 'True', 1), num('false', 'False')],
    [result],
    [],
    'ToggleLeft'
  ),
  angleUnit: spec(
    'Convert',
    'Angle Unit',
    'Convert an angle between degrees, radians, turns and gradians.',
    [deg('value', 'Value °')],
    [result],
    [option('from', 'From', ['Degrees', 'Radians', 'Turns', 'Gradians']), option('to', 'To', ['Degrees', 'Radians', 'Turns', 'Gradians'])],
    'RotateCw'
  ),
  lengthUnit: spec(
    'Convert',
    'Distance Unit',
    'Convert a length between px, mm, cm, m, inches, feet and points (display is in the To unit).',
    [num('value', 'Value', 96, 'px')],
    [result],
    [
      option('from', 'From', ['px', 'mm', 'cm', 'm', 'in', 'ft', 'pt']),
      option('to', 'To', ['px', 'mm', 'cm', 'm', 'in', 'ft', 'pt']),
    ],
    'Ruler'
  ),
  percentRatio: spec(
    'Convert',
    'Percent / Ratio',
    'Convert between percent (0–100) and ratio (0–1).',
    [num('value', 'Value', 50, '%')],
    [result],
    [option('mode', 'Mode', ['Percent to ratio', 'Ratio to percent', 'Wrap percent'])],
    'Percent'
  ),
  frameSeconds: spec(
    'Convert',
    'Frames / Seconds',
    'Convert between frames and seconds. FPS 0 uses the scene frame rate.',
    [num('value', 'Value'), num('fps', 'FPS', 0), num('offset', 'Offset')],
    [result],
    [option('mode', 'Mode', ['Frames to seconds', 'Seconds to frames'])],
    'Timer'
  ),
  colorGray: spec(
    'Convert',
    'Color to Luminance',
    'Luminance (0–255), a grayscale color and the strongest channel of a color.',
    [color('color', 'Color')],
    [socket('gray', 'Luminance'), socket('mono', 'Grayscale', 'color'), socket('peak', 'Peak channel')],
    [],
    'Palette'
  ),
  grayColor: spec(
    'Convert',
    'Value to Color',
    'Turn a 0–255 value into a grayscale color, optionally tinted.',
    [num('value', 'Value', 128), color('tint', 'Tint', '#ffffff')],
    [socket('color', 'Color', 'color')],
    [],
    'Palette'
  ),
  hsvSplit: spec(
    'Convert',
    'Separate HSV',
    'Color channels as Hue (degrees), Saturation and Value (0–1).',
    [color('color', 'Color')],
    [socket('h', 'Hue °'), socket('s', 'Saturation'), socket('v', 'Value')],
    [],
    'Split'
  ),
  hsvCombine: spec(
    'Convert',
    'Combine HSV',
    'Build a color from Hue (degrees), Saturation and Value (0–1).',
    [deg('h', 'Hue °', 20), num('s', 'Saturation', 0.8), num('v', 'Value', 0.9)],
    [socket('color', 'Color', 'color')],
    [],
    'Blend'
  ),
  gradientColor: spec(
    'Convert',
    'Gradient Color',
    'Two-stop gradient sampled by a 0–1 value.',
    [num('value', 'Value', 0.5), color('a', 'From', '#ff784b'), color('b', 'To', '#54d8cc')],
    [socket('color', 'Color', 'color')],
    [],
    'Blend'
  ),
  vec2Split: spec(
    'Convert',
    'Separate XY',
    'Vector XY as X and Y values.',
    [vec2('value', 'Vector')],
    [socket('x', 'X'), socket('y', 'Y'), socket('length', 'Length'), socket('angle', 'Angle °')],
    [],
    'Split'
  ),
  vec2Combine: spec(
    'Convert',
    'Combine XY',
    'X and Y values as a Vector XY.',
    [num('x', 'X'), num('y', 'Y')],
    [socket('result', 'Vector XY', 'vec2')],
    [],
    'Combine'
  ),
  vec3Split: spec(
    'Convert',
    'Separate XYZ',
    'Vector XYZ as X, Y and Z values.',
    [vec3('value', 'Vector')],
    [socket('x', 'X'), socket('y', 'Y'), socket('z', 'Z'), socket('length', 'Length')],
    [],
    'Split'
  ),
  vec3Combine: spec(
    'Convert',
    'Combine XYZ',
    'X, Y and Z values as a Vector XYZ.',
    [num('x', 'X'), num('y', 'Y'), num('z', 'Z')],
    [socket('result', 'Vector XYZ', 'vec3')],
    [],
    'Combine'
  ),
  textNumber: spec(
    'Convert',
    'Text to Number',
    'Parse a number from text, with a fallback when parsing fails.',
    [socket('text', 'Text', 'text'), num('fallback', 'Fallback')],
    [result, socket('valid', 'Valid', 'boolean')],
    [option('mode', 'Mode', ['Plain', 'Percent strips %', 'Frames strips f'])],
    'ALargeSmall'
  ),
  textJoin: spec(
    'Convert',
    'Join Text',
    'Concatenate two texts with a separator.',
    [socket('a', 'A', 'text'), socket('b', 'B', 'text')],
    [socket('text', 'Text', 'text')],
    [option('separator', 'Separator', ['', ' ', ' · ', '-', '_', '/', ': '])],
    'Combine'
  ),
  listText: spec(
    'Convert',
    'List to Text',
    'Join a list slot into one text with a separator.',
    [socket('list', 'List', 'list')],
    [socket('text', 'Text', 'text'), socket('count', 'Count')],
    [option('separator', 'Separator', [', ', '; ', ' · ', '\n', ' '])],
    'ListOrdered'
  ),
  textList: spec(
    'Convert',
    'Text to List',
    'Split text into a list slot on a separator.',
    [socket('text', 'Text', 'text')],
    [socket('list', 'List', 'list'), socket('count', 'Count')],
    [option('separator', 'Separator', [',', ';', '·', '/', ' '])],
    'ListOrdered'
  ),
  collectLayers: spec(
    'Convert',
    'Layer to Collection',
    'Wrap a linked layer (group included) as a one-item Collection of its leaves.',
    [{ ...socket('layer', 'Layer', 'layer'), initial: '' }],
    [socket('collection', 'Collection', 'collection'), socket('count', 'Count')],
    [],
    'Layers2'
  ),
  firstLayer: spec(
    'Convert',
    'Collection to Layer',
    'First member of a Collection as a layer link; Index chooses another.',
    [socket('collection', 'Collection', 'collection'), int('index', 'Index')],
    [socket('layer', 'Layer', 'layer')],
    [],
    'Layers'
  ),
  enumText: spec(
    'Convert',
    'Enum to Index',
    'Index and text of an enum/menu value among its choices.',
    [enumPort('value', 'Choice', ['Low', 'Medium', 'High'])],
    [socket('index', 'Index'), socket('text', 'Text', 'text')],
    [],
    'ListOrdered'
  ),
};

/** Two-dimensional vector effects on geometry streams. */
const fxPorts = (extra: Port[]) => [...sectioned([geo], 'Source'), ...sectioned(extra, 'Effect')];
const fxOut = [socket('geometry', 'Geometry', 'geometry')];
export const vectorFxNodes = {
  twist: spec(
    'Vector FX',
    'Twist',
    'Rotate points around a centre, falling off with distance. Radius 0 twists the whole stream.',
    fxPorts([deg('angle', 'Angle °', 90), num('x', 'Centre X'), num('y', 'Centre Y'), num('radius', 'Radius', 220, 'px')]),
    fxOut,
    [],
    'RotateCw'
  ),
  bend: spec(
    'Vector FX',
    'Bend',
    'Bend the stream progressively along its width around a centre.',
    fxPorts([deg('angle', 'Bend °', 45), num('x', 'Centre X'), num('y', 'Centre Y', 200)]),
    fxOut,
    [],
    'Spline'
  ),
  taper: spec(
    'Vector FX',
    'Taper',
    'Scale vertically from one end of the stream to the other.',
    fxPorts([num('from', 'Start scale %', 100, '%'), num('to', 'End scale %', 20, '%')]),
    fxOut,
    [],
    'Triangle'
  ),
  waveFx: spec(
    'Vector FX',
    'Wave',
    'Displace points with a sine wave across the stream.',
    fxPorts([
      num('amplitude', 'Amplitude', 18, 'px'),
      num('wavelength', 'Wavelength', 120, 'px'),
      deg('angle', 'Direction °'),
      num('phase', 'Phase'),
    ]),
    fxOut,
    [],
    'Waves'
  ),
  noiseDisplace: spec(
    'Vector FX',
    'Noise Displace',
    'Feathered deterministic noise displacement, stable under seeking.',
    fxPorts([num('amount', 'Amount', 14, 'px'), num('scale', 'Scale', 3), num('seed', 'Seed', 1)]),
    fxOut,
    [],
    'ChartSpline'
  ),
  jitter: spec(
    'Vector FX',
    'Jitter Points',
    'Seeded per-point jitter for hand-drawn energy.',
    fxPorts([num('amount', 'Amount', 3, 'px'), num('seed', 'Seed', 1)]),
    fxOut,
    [option('mode', 'Mode', ['Seeded', 'Frame-seeded'])],
    'Sparkles'
  ),
  mirror: spec(
    'Vector FX',
    'Mirror Geometry',
    'Mirror the stream across the X or Y axis line, optionally keeping the original.',
    fxPorts([num('offset', 'Axis offset')]),
    fxOut,
    [option('axis', 'Axis', ['X', 'Y']), option('mode', 'Mode', ['Mirror only', 'Mirror + original'])],
    'FlipHorizontal2'
  ),
  scalePaths: spec(
    'Vector FX',
    'Scale Paths',
    'Scale each path about its own centroid and offset the result.',
    fxPorts([num('scale', 'Scale %', 110, '%'), num('x', 'Offset X'), num('y', 'Offset Y')]),
    fxOut,
    [],
    'Scaling'
  ),
  smoothPath: spec(
    'Vector FX',
    'Smooth Path',
    'Chaikin corner-cutting smoothing, one pass at a time.',
    fxPorts([int('passes', 'Passes', 1)]),
    fxOut,
    [],
    'Spline'
  ),
  simplifyPath: spec(
    'Vector FX',
    'Simplify Path',
    'Douglas–Peucker simplification within a tolerance in pixels.',
    fxPorts([num('tolerance', 'Tolerance', 2, 'px')]),
    fxOut,
    [],
    'ChartLine'
  ),
  resamplePath: spec(
    'Vector FX',
    'Resample Path',
    'Evenly resample every path to a fixed point count.',
    fxPorts([int('count', 'Points', 64)]),
    fxOut,
    [],
    'Waypoints'
  ),
  slicePathFx: spec(
    'Vector FX',
    'Trim Path',
    'Keep the fraction of each path between Start and End.',
    fxPorts([num('start', 'Start %', 0, '%'), num('end', 'End %', 100, '%')]),
    fxOut,
    [],
    'Scissors'
  ),
  reversePath: spec(
    'Vector FX',
    'Reverse Path',
    'Reverse the point order of every path.',
    fxPorts([]),
    fxOut,
    [],
    'ArrowLeftRight'
  ),
  outlineScale: spec(
    'Vector FX',
    'Inset / Outset',
    'Grow or shrink each closed outline about its centroid by pixels.',
    fxPorts([num('amount', 'Amount', 8, 'px')]),
    fxOut,
    [],
    'Frame'
  ),
};

/** Array and instance placement for vector geometry. */
export const arrayNodes = {
  arrayPolar: spec(
    'Geometry',
    'Polar Array',
    'Copies rotated around a centre at a radius, spanning an angle.',
    [
      ...sectioned([geo], 'Source'),
      ...sectioned(
        [
          int('count', 'Count', 8),
          deg('span', 'Span °', 360),
          num('radius', 'Radius', 160, 'px'),
          num('x', 'Centre X'),
          num('y', 'Centre Y'),
        ],
        'Array'
      ),
    ],
    fxOut,
    [],
    'LoaderPinwheel'
  ),
  arrayGrid: spec(
    'Geometry',
    'Rectangular Array',
    'Copies in a rows × columns grid with fixed steps.',
    [
      ...sectioned([geo], 'Source'),
      ...sectioned(
        [int('cols', 'Columns', 3), int('rows', 'Rows', 3), num('stepX', 'Step X', 120, 'px'), num('stepY', 'Step Y', 120, 'px')],
        'Array'
      ),
    ],
    fxOut,
    [],
    'Grid2x2'
  ),
  arrayPath: spec(
    'Geometry',
    'Array on Path',
    'Copies along a guide path Geometry, aligned to its tangent when asked.',
    [
      ...sectioned([geo, socket('along', 'Guide path', 'geometry')], 'Source'),
      ...sectioned([int('count', 'Count', 6)], 'Array'),
    ],
    fxOut,
    [option('align', 'Align', ['Align to path', 'Keep rotation'])],
    'Route'
  ),
  instancesOnPoints: spec(
    'Geometry',
    'Instances on Points',
    'Place the source geometry at the points of another geometry stream.',
    [
      ...sectioned([geo, socket('points', 'Points', 'geometry')], 'Source'),
      ...sectioned([int('every', 'Every Nth', 1), num('scale', 'Scale %', 100, '%')], 'Placement'),
    ],
    fxOut,
    [option('align', 'Rotation', ['Align to segment', 'Keep rotation'])],
    'Boxes'
  ),
  instancesOnFaces: spec(
    'Geometry',
    'Instances on Faces',
    'Place instances at the midpoint of every edge (face) of a geometry stream.',
    [
      ...sectioned([geo, socket('faces', 'Faces', 'geometry')], 'Source'),
      ...sectioned([int('every', 'Every Nth', 1), num('scale', 'Scale %', 100, '%')], 'Placement'),
    ],
    fxOut,
    [option('align', 'Rotation', ['Align to edge', 'Keep rotation'])],
    'Boxes'
  ),
  geometryToMesh: spec(
    'Geometry',
    'Geometry to Vector Mesh',
    'Fan-triangulate closed outlines into a triangle-soup vector mesh. Open paths pass through as edges.',
    [geo],
    [socket('mesh', 'Mesh', 'geometry'), socket('triangles', 'Triangles')],
    [],
    'Triangle'
  ),
  pointsOfGeometry: spec(
    'Geometry',
    'Geometry Points',
    'Read the vertices of a geometry stream as XY positions with headings.',
    sectioned([geo], 'Source'),
    [socket('count', 'Points'), socket('x', 'First X'), socket('y', 'First Y'), socket('angle', 'First heading °')],
    [option('which', 'Read', ['First point', 'Last point', 'Middle point'])],
    'Waypoints'
  ),
};
