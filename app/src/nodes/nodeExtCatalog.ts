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
    'Math',
    'Value to Boolean',
    'Threshold a number into a Boolean result.',
    [num('value', 'Value'), num('threshold', 'Threshold')],
    [socket('result', 'Result', 'boolean')],
    [option('op', 'Comparison', ['At least', 'Greater than', 'Equal', 'Not equal'])],
    'Binary'
  ),
  toValue: spec(
    'Math',
    'Boolean to Value',
    'Boolean as 1 or 0, with custom true/false levels.',
    [socket('value', 'Value', 'boolean'), num('true', 'True', 1), num('false', 'False')],
    [result],
    [],
    'ToggleLeft'
  ),
  angleUnit: spec(
    'Math',
    'Angle Unit',
    'Convert an angle between degrees, radians, turns and gradians.',
    [deg('value', 'Value °')],
    [result],
    [option('from', 'From', ['Degrees', 'Radians', 'Turns', 'Gradians']), option('to', 'To', ['Degrees', 'Radians', 'Turns', 'Gradians'])],
    'RotateCw'
  ),
  lengthUnit: spec(
    'Math',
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
    'Math',
    'Percent / Ratio',
    'Convert between percent (0–100) and ratio (0–1).',
    [num('value', 'Value', 50, '%')],
    [result],
    [option('mode', 'Mode', ['Percent to ratio', 'Ratio to percent', 'Wrap percent'])],
    'Percent'
  ),
  frameSeconds: spec(
    'Math',
    'Frames / Seconds',
    'Convert between frames and seconds. FPS 0 uses the scene frame rate.',
    [num('value', 'Value'), num('fps', 'FPS', 0), num('offset', 'Offset')],
    [result],
    [option('mode', 'Mode', ['Frames to seconds', 'Seconds to frames'])],
    'Timer'
  ),
  colorGray: spec(
    'Math',
    'Color to Luminance',
    'Luminance (0–255), a grayscale color and the strongest channel of a color.',
    [color('color', 'Color')],
    [socket('gray', 'Luminance'), socket('mono', 'Grayscale', 'color'), socket('peak', 'Peak channel')],
    [],
    'Palette'
  ),
  grayColor: spec(
    'Math',
    'Value to Color',
    'Turn a 0–255 value into a grayscale color, optionally tinted.',
    [num('value', 'Value', 128), color('tint', 'Tint', '#ffffff')],
    [socket('color', 'Color', 'color')],
    [],
    'Palette'
  ),
  hsvSplit: spec(
    'Math',
    'Separate HSV',
    'Color channels as Hue (degrees), Saturation and Value (0–1).',
    [color('color', 'Color')],
    [socket('h', 'Hue °'), socket('s', 'Saturation'), socket('v', 'Value')],
    [],
    'Split'
  ),
  hsvCombine: spec(
    'Math',
    'Combine HSV',
    'Build a color from Hue (degrees), Saturation and Value (0–1).',
    [deg('h', 'Hue °', 20), num('s', 'Saturation', 0.8), num('v', 'Value', 0.9)],
    [socket('color', 'Color', 'color')],
    [],
    'Blend'
  ),
  gradientColor: spec(
    'Math',
    'Gradient Color',
    'Two-stop gradient sampled by a 0–1 value.',
    [num('value', 'Value', 0.5), color('a', 'From', '#ff784b'), color('b', 'To', '#54d8cc')],
    [socket('color', 'Color', 'color')],
    [],
    'Blend'
  ),
  vec2Split: spec(
    'Math',
    'Separate XY',
    'Split a Vector XY into separate X and Y values for per-axis wiring. Length and Angle ° are included.',
    [vec2('value', 'Vector')],
    [socket('x', 'X'), socket('y', 'Y'), socket('length', 'Length'), socket('angle', 'Angle °')],
    [],
    'Split'
  ),
  vec2Combine: spec(
    'Math',
    'Combine XY',
    'X and Y values as a Vector XY.',
    [num('x', 'X'), num('y', 'Y')],
    [socket('result', 'Vector XY', 'vec2')],
    [],
    'Combine'
  ),
  vec3Split: spec(
    'Math',
    'Separate XYZ',
    'Vector XYZ as X, Y and Z values.',
    [vec3('value', 'Vector')],
    [socket('x', 'X'), socket('y', 'Y'), socket('z', 'Z'), socket('length', 'Length')],
    [],
    'Split'
  ),
  vec3Combine: spec(
    'Math',
    'Combine XYZ',
    'X, Y and Z values as a Vector XYZ.',
    [num('x', 'X'), num('y', 'Y'), num('z', 'Z')],
    [socket('result', 'Vector XYZ', 'vec3')],
    [],
    'Combine'
  ),
  textNumber: spec(
    'Math',
    'Text to Number',
    'Parse a number from text, with a fallback when parsing fails.',
    [socket('text', 'Text', 'text'), num('fallback', 'Fallback')],
    [result, socket('valid', 'Valid', 'boolean')],
    [option('mode', 'Mode', ['Plain', 'Percent strips %', 'Frames strips f'])],
    'ALargeSmall'
  ),
  textJoin: spec(
    'Math',
    'Join Text',
    'Concatenate two texts with a separator.',
    [socket('a', 'A', 'text'), socket('b', 'B', 'text')],
    [socket('text', 'Text', 'text')],
    [option('separator', 'Separator', ['', ' ', ' · ', '-', '_', '/', ': '])],
    'Combine'
  ),
  listText: spec(
    'Math',
    'List to Text',
    'Join a list slot into one text with a separator.',
    [socket('list', 'List', 'list')],
    [socket('text', 'Text', 'text'), socket('count', 'Count')],
    [option('separator', 'Separator', [', ', '; ', ' · ', '\n', ' '])],
    'ListOrdered'
  ),
  textList: spec(
    'Math',
    'Text to List',
    'Split text into a list slot on a separator.',
    [socket('text', 'Text', 'text')],
    [socket('list', 'List', 'list'), socket('count', 'Count')],
    [option('separator', 'Separator', [',', ';', '·', '/', ' '])],
    'ListOrdered'
  ),
  collectLayers: spec(
    'Math',
    'Layer to Collection',
    'Wrap a linked layer (group included) as a one-item Collection of its leaves.',
    [{ ...socket('layer', 'Layer', 'layer'), initial: '' }],
    [socket('collection', 'Collection', 'collection'), socket('count', 'Count')],
    [],
    'Layers2'
  ),
  firstLayer: spec(
    'Math',
    'Collection to Layer',
    'First member of a Collection as a layer link; Index chooses another.',
    [socket('collection', 'Collection', 'collection'), int('index', 'Index')],
    [socket('layer', 'Layer', 'layer')],
    [],
    'Layers'
  ),
  enumText: spec(
    'Math',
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
    fxPorts([deg('angle', 'Angle °', 90), socket('position', 'Centre', 'vec2'), num('x', 'Centre X'), num('y', 'Centre Y'), num('radius', 'Radius', 220, 'px')]),
    fxOut,
    [],
    'RotateCw'
  ),
  bend: spec(
    'Vector FX',
    'Bend',
    'Bend the stream progressively along its width around a centre.',
    fxPorts([deg('angle', 'Bend °', 45), socket('position', 'Centre', 'vec2'), num('x', 'Centre X'), num('y', 'Centre Y', 200)]),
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
    fxPorts([num('scale', 'Scale %', 110, '%'), socket('position', 'Centre', 'vec2'), num('x', 'Offset X'), num('y', 'Offset Y')]),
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
  chamferCorners: spec(
    'Vector FX',
    'Chamfer Corners',
    'Cut every corner flat along both edges by a distance in pixels.',
    fxPorts([num('distance', 'Cut', 12, 'px')]),
    fxOut,
    [],
    'Slice'
  ),
  explodePaths: spec(
    'Vector FX',
    'Explode Paths',
    'Push each path away from the stream centre; a negative amount pulls paths inward.',
    fxPorts([num('amount', 'Spread', 14, 'px')]),
    fxOut,
    [],
    'Expand'
  ),
  sortPaths: spec(
    'Vector FX',
    'Sort Paths',
    'Order the paths by centre position, area or length.',
    fxPorts([]),
    fxOut,
    [option('by', 'By', ['Centre X', 'Centre Y', 'Area', 'Length']), option('order', 'Order', ['Ascending', 'Descending'])],
    'ListOrdered'
  ),
  weldPoints: spec(
    'Vector FX',
    'Weld Points',
    'Snap points closer than the tolerance onto shared positions so loose ends meet.',
    fxPorts([num('tolerance', 'Tolerance', 2, 'px')]),
    fxOut,
    [],
    'Magnet'
  ),
  splitCorners: spec(
    'Vector FX',
    'Split at Corners',
    'Break paths wherever the direction turns beyond the angle.',
    fxPorts([num('turn', 'Min turn', 60, '°')]),
    fxOut,
    [],
    'Scissors'
  ),
  pointsToPath: spec(
    'Vector FX',
    'Points to Path',
    'Connect every point of the stream, in order, into one open path.',
    fxPorts([]),
    fxOut,
    [],
    'Route'
  ),
  softenPaths: spec(
    'Vector FX',
    'Soften Paths',
    'Blur the stream: every point is pulled toward its neighbours, pass by pass. Tension sets how far each pass pulls; Keep corners spares sharp turns from melting.',
    fxPorts([num('amount', 'Blur', 6), num('tension', 'Tension', 50, '%'), num('corners', 'Keep corners', 100, '%')]),
    fxOut,
    [],
    'Wind'
  ),
  dropShadow: spec(
    'Vector FX',
    'Drop Shadow',
    'A softened coloured copy offset behind the stream, with a layered penumbra falloff.',
    fxPorts([socket('position', 'Offset', 'vec2'), num('x', 'Offset X', 10, 'px'), num('y', 'Offset Y', 12, 'px'), color('color', 'Color', '#000000'), num('spread', 'Spread', 0, 'px'), int('blur', 'Blur', 4), num('opacity', 'Opacity', 40, '%')]),
    fxOut,
    [],
    'Layers3'
  ),
  glassFx: spec(
    'Vector FX',
    'Glassmorphism',
    'Frosted glass: a tinted halo toward the light, a dark shade away from it, rim strokes on both edges, and a translucent face wash over the artwork.',
    fxPorts([num('size', 'Halo', 26, 'px'), num('offset', 'Offset', 6, 'px'), deg('angle', 'Light angle °', 45), num('strength', 'Strength', 100, '%'), int('softness', 'Softness', 2), color('tint', 'Tint', '#ffffff'), num('face', 'Face wash', 12, '%'), num('rim', 'Rim', 2, 'px')]),
    fxOut,
    [],
    'Aperture'
  ),
  glowPaths: spec(
    'Vector FX',
    'Glow',
    'Layered translucent expansions behind the stream for a soft halo, optionally tinted.',
    fxPorts([num('spread', 'Spread', 18, 'px'), num('strength', 'Strength', 80, '%'), color('color', 'Tint', '#ffb37a'), num('mix', 'Tint mix', 0, '%'), int('soften', 'Soften', 2)]),
    fxOut,
    [],
    'Sun'
  ),
  contourPaths: spec(
    'Vector FX',
    'Contour Rings',
    'Concentric copies stepping inward by the spacing, like a contour map, each ring fainter when Fade is below 100%.',
    fxPorts([int('count', 'Rings', 6), num('spacing', 'Spacing', 10, 'px'), num('fade', 'Fade', 100, '%')]),
    fxOut,
    [],
    'Rows3'
  ),
  snapGrid: spec(
    'Vector FX',
    'Snap to Grid',
    'Snap every point onto a coarse grid for a chunky, stepped look.',
    fxPorts([num('grid', 'Grid', 8, 'px')]),
    fxOut,
    [],
    'LayoutGrid'
  ),
  gradientScale: spec(
    'Vector FX',
    'Gradient Scale',
    'Scale by a factor that grades from Start to End across the stream along a direction.',
    fxPorts([deg('angle', 'Direction °'), num('from', 'Start scale %', 60, '%'), num('to', 'End scale %', 140, '%'), socket('position', 'Centre', 'vec2'), num('x', 'Centre X'), num('y', 'Centre Y')]),
    fxOut,
    [],
    'ArrowUpRight'
  ),
  variableStroke: spec(
    'Vector FX',
    'Variable Stroke',
    'Split paths into segments whose stroke width grades from Start to End.',
    fxPorts([num('from', 'Start width', 1, 'px'), num('to', 'End width', 8, 'px'), int('segments', 'Segments', 16)]),
    fxOut,
    [],
    'PenLine'
  ),
  echoPaths: spec(
    'Vector FX',
    'Echo Trail',
    'Trailing copies stepping away and fading behind the original, optionally growing and softening along the trail.',
    fxPorts([int('copies', 'Copies', 3), socket('position', 'Offset', 'vec2'), num('x', 'Offset X', 18, 'px'), num('y', 'Offset Y'), num('fade', 'Fade', 70, '%'), num('size', 'Growth', 0, '%'), int('blur', 'Blur', 0)]),
    fxOut,
    [],
    'Copy'
  ),
  bevelFx: spec(
    'Vector FX',
    'Bevel Paths',
    'Light and shade copies offset to either side for a chiselled edge. The light angle steers the pair.',
    fxPorts([num('depth', 'Depth', 2, 'px'), deg('angle', 'Light angle °', 45), num('strength', 'Strength', 80, '%')]),
    fxOut,
    [],
    'Layers'
  ),
  gradientTrail: spec(
    'Vector FX',
    'Gradient Trail',
    'Copies stepping away while their colour grades from one stop to the other, fading and softening along the trail.',
    fxPorts([int('copies', 'Copies', 5), socket('position', 'Step', 'vec2'), num('x', 'Step X', 14, 'px'), num('y', 'Step Y', 6, 'px'), color('from', 'From', '#7aa2ff'), color('to', 'To', '#ff7aa2'), num('fade', 'Fade', 100, '%'), int('blur', 'Blur', 0)]),
    fxOut,
    [],
    'Rainbow'
  ),
  motionBlur: spec(
    'Vector FX',
    'Motion Blur',
    'Smeared, softening copies trailing along a direction. Fade blends a uniform trail with the classic falloff.',
    fxPorts([deg('angle', 'Direction °'), num('distance', 'Distance', 60, 'px'), int('copies', 'Copies', 6), int('blur', 'Blur', 4), num('fade', 'Fade', 100, '%')]),
    fxOut,
    [],
    'Wind'
  ),
  zoomBurst: spec(
    'Vector FX',
    'Zoom Burst',
    'Copies scaling up from a centre and fading behind the original, optionally softening with distance.',
    fxPorts([int('copies', 'Copies', 5), num('growth', 'Growth', 12, '%'), num('fade', 'Fade', 70, '%'), socket('position', 'Centre', 'vec2'), num('x', 'Centre X'), num('y', 'Centre Y'), int('blur', 'Blur', 0)]),
    fxOut,
    [],
    'Focus'
  ),
  strokeToFill: spec(
    'Vector FX',
    'Stroke to Fill',
    'Convert strokes into filled outline bands by a width in pixels.',
    fxPorts([num('width', 'Width', 6, 'px')]),
    fxOut,
    [],
    'PenLine'
  ),
  bulge: spec(
    'Vector FX',
    'Bulge',
    'Radial magnification falloff around a centre; negative pinches inward.',
    fxPorts([num('amount', 'Amount', 60, '%'), num('radius', 'Radius', 180, 'px'), socket('position', 'Centre', 'vec2'), num('x', 'Centre X'), num('y', 'Centre Y')]),
    fxOut,
    [],
    'Expand'
  ),
  ripple: spec(
    'Vector FX',
    'Ripple',
    'Concentric sine displacement radiating from a centre.',
    fxPorts([num('amplitude', 'Amplitude', 8, 'px'), num('wavelength', 'Wavelength', 90, 'px'), deg('phase', 'Phase °'), socket('position', 'Centre', 'vec2'), num('x', 'Centre X'), num('y', 'Centre Y')]),
    fxOut,
    [],
    'Waves'
  ),
  halftoneDots: spec(
    'Vector FX',
    'Halftone Dots',
    'Replace closed outlines with a grid of dots on a rotated lattice.',
    fxPorts([num('spacing', 'Spacing', 14, 'px'), num('radius', 'Dot radius', 4, 'px'), deg('angle', 'Angle °', 15)]),
    fxOut,
    [],
    'Grid2X2'
  ),
  gradientStroke: spec(
    'Vector FX',
    'Gradient Stroke',
    'Split paths into segments whose stroke colour grades from one stop to the other.',
    fxPorts([color('from', 'From', '#3b82f6'), color('to', 'To', '#f59e0b'), int('segments', 'Segments', 16)]),
    fxOut,
    [],
    'Blend'
  ),
  longShadow: spec(
    'Vector FX',
    'Long Shadow',
    'A long extruded shadow reaching from the stream to the offset, fading along its length.',
    fxPorts([socket('position', 'Offset', 'vec2'), num('x', 'Offset X', 60, 'px'), num('y', 'Offset Y', 30, 'px'), color('color', 'Color', '#000000'), int('steps', 'Steps', 24), int('blur', 'Blur', 1), num('fade', 'End fade', 0, '%'), num('opacity', 'Opacity', 30, '%')]),
    fxOut,
    [],
    'Copy'
  ),
  convexHull: spec(
    'Vector FX',
    'Convex Hull',
    'The convex hull outline of the stream, or of each path on its own.',
    fxPorts([]),
    fxOut,
    [option('scope', 'Scope', ['Whole stream', 'Each path'])],
    'Hexagon'
  ),
  surfaceFill: spec(
    'Vector FX',
    'Surface Fill',
    'Force a flat fill surface colour and opacity over the whole stream.',
    fxPorts([color('fill', 'Fill', '#000000'), num('opacity', 'Opacity', 100, '%')]),
    fxOut,
    [],
    'Layers'
  ),
  gradientBands: spec(
    'Vector FX',
    'Gradient Bands',
    'Slice closed outlines into bands coloured along a gradient surface.',
    fxPorts([color('from', 'From', '#1d4ed8'), color('to', 'To', '#f59e0b'), int('bands', 'Bands', 8), deg('angle', 'Angle °')]),
    fxOut,
    [],
    'Rows3'
  ),
  delaunayMesh: spec(
    'Vector FX',
    'Delaunay Mesh',
    'Delaunay triangulation of every point in the stream.',
    fxPorts([]),
    fxOut,
    [],
    'Triangle'
  ),
  meshEdges: spec(
    'Vector FX',
    'Mesh Wireframe',
    'Every unique mesh edge once, as line paths.',
    fxPorts([]),
    fxOut,
    [],
    'Component'
  ),
  meshOutline: spec(
    'Vector FX',
    'Mesh Outline',
    'Only edges belonging to a single face: the mesh boundary.',
    fxPorts([]),
    fxOut,
    [],
    'Shapes'
  ),
  subdivideMesh: spec(
    'Vector FX',
    'Subdivide Mesh',
    'Split every triangle into four by edge midpoints, pass by pass.',
    fxPorts([int('passes', 'Passes', 1)]),
    fxOut,
    [],
    'Grid2X2'
  ),
  smoothMesh: spec(
    'Vector FX',
    'Smooth Mesh',
    'Laplacian smoothing over shared mesh vertices.',
    fxPorts([int('passes', 'Passes', 4)]),
    fxOut,
    [],
    'Waves'
  ),
  displaceMesh: spec(
    'Vector FX',
    'Displace Mesh',
    'Seeded jitter per shared vertex, so the mesh stays watertight.',
    fxPorts([num('amount', 'Amount', 6, 'px'), num('seed', 'Seed', 1)]),
    fxOut,
    [],
    'Sparkles'
  ),
  meshGradient: spec(
    'Vector FX',
    'Mesh Gradient',
    'Colour every triangle by a gradient across the mesh; Bands posterizes it (0 is smooth).',
    fxPorts([color('from', 'From', '#312e81'), color('to', 'To', '#f59e0b'), deg('angle', 'Angle °'), int('bands', 'Bands', 0)]),
    fxOut,
    [],
    'Blend'
  ),
  instanceFill: spec(
    'Vector FX',
    'Instance Fill',
    'Stamp the source in a regular lattice inside closed area outlines. Scale 100 fills the cell.',
    [
      ...sectioned([geo, socket('area', 'Area', 'geometry')], 'Source'),
      ...sectioned([num('spacing', 'Spacing', 28, 'px'), num('scale', 'Scale %', 100, '%')], 'Fill'),
    ],
    fxOut,
    [],
    'LayoutGrid'
  ),
  instancesInShape: spec(
    'Vector FX',
    'Instances in Shape',
    'Seeded scatter of instances inside closed area outlines.',
    [
      ...sectioned([geo, socket('area', 'Area', 'geometry')], 'Source'),
      ...sectioned([int('count', 'Count', 24), num('seed', 'Seed', 1), num('scale', 'Scale %', 100, '%')], 'Scatter'),
    ],
    fxOut,
    [option('align', 'Rotation', ['Upright', 'Random rotation'])],
    'Boxes'
  ),
  instanceMirrorGrid: spec(
    'Vector FX',
    'Mirrored Instance Grid',
    'A grid of copies where alternate columns are mirrored.',
    fxPorts([int('cols', 'Columns', 4), int('rows', 'Rows', 3), num('stepX', 'Step X', 90, 'px'), num('stepY', 'Step Y', 90, 'px')]),
    fxOut,
    [],
    'Columns2'
  ),
  joinPaths: spec(
    'Vector FX',
    'Join Paths',
    'Chain open paths whose endpoints meet within the tolerance.',
    fxPorts([num('tolerance', 'Tolerance', 2, 'px')]),
    fxOut,
    [],
    'Spline'
  ),
  breakPaths: spec(
    'Vector FX',
    'Break into Segments',
    'Split every path into single-segment paths.',
    fxPorts([]),
    fxOut,
    [],
    'Scissors'
  ),
  splineThrough: spec(
    'Vector FX',
    'Spline Through Points',
    'Catmull-Rom spline interpolating every point of each path.',
    fxPorts([int('samples', 'Samples per span', 8)]),
    fxOut,
    [],
    'Waypoints'
  ),
  closePaths: spec(
    'Vector FX',
    'Close Paths',
    'Join the first and last point of every open path with a straight closing segment, turning outlines into closed shapes.',
    fxPorts([]),
    fxOut,
    [],
    'Square'
  ),
  crosshatch: spec(
    'Vector FX',
    'Crosshatch Fill',
    'The hatch pattern in two perpendicular directions inside closed outlines.',
    fxPorts([num('spacing', 'Spacing', 12, 'px'), deg('angle', 'Angle °', 45)]),
    fxOut,
    [],
    'Grid3x3'
  ),
  layeredFill: spec(
    'Vector FX',
    'Layered Fill',
    'Concentric filled surfaces stepping inward, faintest at the deepest step.',
    fxPorts([color('fill', 'Fill', '#3b82f6'), int('count', 'Layers', 6), num('spacing', 'Spacing', 8, 'px')]),
    fxOut,
    [],
    'Layers'
  ),
  voronoiCells: spec(
    'Vector FX',
    'Voronoi Cells',
    'Voronoi cells of every point in the stream, clipped to the stream bounds.',
    fxPorts([num('pad', 'Bounds pad', 0, 'px')]),
    fxOut,
    [],
    'Hexagon'
  ),
  meshDual: spec(
    'Vector FX',
    'Mesh Dual',
    'Lines joining neighbouring triangle centroids, out to boundary midpoints.',
    fxPorts([]),
    fxOut,
    [],
    'Component'
  ),
  polygonTriangulate: spec(
    'Vector FX',
    'Polygon Triangulate',
    'Triangulate possibly concave outlines, keeping faces inside the ring.',
    fxPorts([]),
    fxOut,
    [],
    'Triangle'
  ),
  meshCentroids: spec(
    'Vector FX',
    'Mesh Centroids',
    'A small cross marker at every triangle centroid.',
    fxPorts([num('size', 'Marker size', 8, 'px')]),
    fxOut,
    [],
    'Focus'
  ),
  instancesAlternating: spec(
    'Vector FX',
    'Alternating Instances',
    'Instances along a path, flipping every other stamp.',
    [
      ...sectioned([geo, socket('along', 'Along', 'geometry')], 'Source'),
      ...sectioned([int('count', 'Count', 8)], 'Placement'),
    ],
    fxOut,
    [option('align', 'Rotation', ['Align to path', 'Keep rotation'])],
    'Boxes'
  ),
  mirroredRing: spec(
    'Vector FX',
    'Mirrored Ring',
    'Instances orbiting a centre, alternate stamps mirrored.',
    fxPorts([int('count', 'Count', 8), num('radius', 'Radius', 120, 'px'), socket('position', 'Centre', 'vec2'), num('x', 'Centre X'), num('y', 'Centre Y')]),
    fxOut,
    [],
    'Columns2'
  ),
  instanceExtrude: spec(
    'Vector FX',
    'Instance Extrude',
    'Copies stepping away while shrinking toward the source centre: a tapered stack.',
    fxPorts([int('copies', 'Copies', 5), socket('position', 'Step', 'vec2'), num('x', 'Step X', 12, 'px'), num('y', 'Step Y', 12, 'px'), num('shrink', 'Shrink', 12, '%')]),
    fxOut,
    [],
    'Copy'
  ),
  bridgePaths: spec(
    'Vector FX',
    'Bridge Paths',
    'One continuous line through every path, bridging between them as drawn.',
    fxPorts([]),
    fxOut,
    [],
    'Route'
  ),
  extendPaths: spec(
    'Vector FX',
    'Extend Paths',
    'Extend open path ends along their tangents; a negative amount trims inward.',
    fxPorts([num('amount', 'Extend', 20, 'px')]),
    fxOut,
    [],
    'ArrowUpRight'
  ),
  clipBox: spec(
    'Vector FX',
    'Clip to Box',
    'Clip every path to a rectangle; runs outside are cut away.',
    fxPorts([socket('position', 'Position', 'vec2'), num('x', 'X'), num('y', 'Y'), num('width', 'Width', 300, 'px'), num('height', 'Height', 200, 'px')]),
    fxOut,
    [],
    'Crop'
  ),
  boundsPath: spec(
    'Vector FX',
    'Bounding Box Path',
    'Replace the stream with its padded bounding rectangle outline.',
    fxPorts([num('pad', 'Padding', 0, 'px')]),
    fxOut,
    [],
    'Frame'
  ),
};

/** Array and instance placement for vector geometry. */
export const arrayNodes = {
  arrayPolar: spec(
    'Create',
    'Polar Array',
    'Copies rotated around a centre at a radius, spanning an angle.',
    [
      ...sectioned([geo], 'Source'),
      ...sectioned(
        [
          int('count', 'Count', 8),
          deg('span', 'Span °', 360),
          num('radius', 'Radius', 160, 'px'),
          socket('position', 'Centre', 'vec2'),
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
    'Create',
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
    'Create',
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
    'Create',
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
    'Create',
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
    'Create',
    'Geometry to Vector Mesh',
    'Fan-triangulate closed outlines into a triangle-soup vector mesh. Open paths pass through as edges.',
    [geo],
    [socket('mesh', 'Mesh', 'geometry'), socket('triangles', 'Triangles')],
    [],
    'Triangle'
  ),
  pointsOfGeometry: spec(
    'Create',
    'Geometry Points',
    'Read the vertices of a geometry stream as XY positions with headings.',
    sectioned([geo], 'Source'),
    [
      socket('count', 'Points'),
      socket('x', 'First X'),
      socket('y', 'First Y'),
      socket('angle', 'First heading °'),
      socket('position', 'Position', 'vec2'),
      socket('points', 'All points', 'points'),
    ],
    [option('which', 'Read', ['First point', 'Last point', 'Middle point'])],
    'Waypoints'
  ),
};
