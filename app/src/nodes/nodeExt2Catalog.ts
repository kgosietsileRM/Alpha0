import { color, field, int, number as num, option, sectioned, socket, spec, vec2 } from './schema';
import type { Port } from './types';

const result = socket('value', 'Result');
const geo = socket('geometry', 'Geometry', 'geometry');
const geoIn = socket('geometry', 'Geometry', 'geometry');
const textOut = socket('text', 'Text', 'text');
const vec2Out = socket('result', 'Vector XY', 'vec2');
const deg = (id: string, title: string, initial = 0): Port => num(id, title, initial, 'deg');

/** Second-wave math nodes: trigonometry, exponentials, bitwise, bell curve, dead zone, remainder. */
export const mathExt2Nodes = {
  trigonometry: spec(
    'Math',
    'Trigonometry',
    'Trigonometric functions. Sin/Cos/Tan take degrees; inverse functions return degrees. Atan2 uses A as y and B as x.',
    [num('a', 'A'), num('b', 'B')],
    [result],
    [
      option('op', 'Function', [
        'Sin',
        'Cos',
        'Tan',
        'Asin',
        'Acos',
        'Atan',
        'Atan2',
        'Sinh',
        'Cosh',
        'Tanh',
      ]),
    ],
    'Triangle'
  ),
  exponential: spec(
    'Math',
    'Exponential',
    'Powers and roots. Power is A raised to B; Nth root is the B-th root of A. Invalid results read as 0.',
    [num('a', 'A'), num('b', 'B', 2)],
    [result],
    [option('op', 'Function', ['Power', 'Exp', 'Log', 'Log2', 'Log10', 'Square root', 'Cube root', 'Nth root'])],
    'ChartLine'
  ),
  bitwise: spec(
    'Math',
    'Bitwise',
    'Integer bitwise operations on A and B (values are truncated to whole numbers).',
    [int('a', 'A'), int('b', 'B')],
    [result],
    [option('op', 'Operation', ['AND', 'OR', 'XOR', 'Shift left', 'Shift right'])],
    'Binary'
  ),
  gaussian: spec(
    'Math',
    'Gaussian',
    'Bell curve around a centre: 1 at the centre, falling smoothly to 0. Inside flags values past the half point.',
    sectioned([num('value', 'Value'), num('center', 'Center', 0), num('width', 'Width', 1)], 'Curve'),
    [result, socket('inside', 'Inside', 'boolean')],
    [],
    'Bell'
  ),
  deadZone: spec(
    'Math',
    'Dead Zone',
    'Values within ±threshold read as 0; beyond it the value is reduced by the threshold so motion starts smoothly.',
    [num('value', 'Value'), num('threshold', 'Threshold', 0.1)],
    [result, socket('passed', 'Passed', 'boolean')],
    [],
    'Ban'
  ),
  remainder: spec(
    'Math',
    'Remainder',
    'Division remainder (sign of the dividend) with the matching whole quotient.',
    [num('value', 'Value'), num('divisor', 'Divisor', 3)],
    [socket('remainder', 'Remainder'), socket('quotient', 'Quotient')],
    [],
    'Divide'
  ),
};

/** Second-wave vector effects. */
export const vectorFx2Nodes = {
  rotatePaths: spec(
    'Vector FX',
    'Rotate Paths',
    'Rotate the whole geometry around a pivot point.',
    [geoIn, ...sectioned([deg('angle', 'Angle °', 45), num('x', 'Pivot X'), num('y', 'Pivot Y')], 'Rotation')],
    [geo],
    [],
    'RotateCw'
  ),
  shearPaths: spec(
    'Vector FX',
    'Shear',
    'Skew the geometry: X shears along X by tan(angle)·Y, Y along Y by tan(angle)·X.',
    [geoIn, deg('angle', 'Angle °', 20)],
    [geo],
    [option('axis', 'Axis', ['X', 'Y'])],
    'Italic'
  ),
  flipPaths: spec(
    'Vector FX',
    'Flip Paths',
    'Mirror-scale the geometry across a vertical (X) or horizontal (Y) line through the offset.',
    [geoIn, num('offset', 'Offset')],
    [geo],
    [option('axis', 'Axis', ['X', 'Y'])],
    'Expand'
  ),
  offsetPaths: spec(
    'Vector FX',
    'Offset Path',
    'Inflate or deflate by moving each vertex along its averaged edge normal. Positive grows clockwise loops outward.',
    [geoIn, num('amount', 'Amount px', 4)],
    [geo],
    [],
    'Scaling'
  ),
  roundCorners: spec(
    'Vector FX',
    'Round Corners',
    'Replace sharp corners with quadratic arcs of the given radius.',
    [geoIn, num('radius', 'Radius px', 8), int('segments', 'Arc segments', 3)],
    [geo],
    [],
    'Squircle'
  ),
  dashSplit: spec(
    'Vector FX',
    'Dash Split',
    'Cut paths into separate dash subpaths following a dash/gap pattern along their length.',
    [
      geoIn,
      ...sectioned([num('dash', 'Dash px', 12), num('gap', 'Gap px', 8), num('offset', 'Offset px')], 'Pattern'),
    ],
    [geo],
    [],
    'Scissors'
  ),
  hatchFill: spec(
    'Vector FX',
    'Hatch Fill',
    'Fill closed paths with parallel hatch lines at the chosen spacing and angle.',
    [geoIn, ...sectioned([num('spacing', 'Spacing px', 8), deg('angle', 'Angle °', 45)], 'Hatch')],
    [geo],
    [],
    'Grip'
  ),
  scatterInside: spec(
    'Vector FX',
    'Scatter Inside',
    'Seeded plus marks scattered inside closed paths (rejection sampling).',
    [
      geoIn,
      ...sectioned([int('count', 'Count', 40), num('seed', 'Seed', 7), num('size', 'Mark size px', 6)], 'Scatter'),
    ],
    [geo],
    [],
    'ChartScatter'
  ),
};

/** Spiral/scatter arrays plus generator shapes. */
export const arrayGenNodes = {
  arraySpiral: spec(
    'Vector FX',
    'Spiral Array',
    'Copies step outward along a spiral, rotating with each step. 137.5° gives a golden-angle spiral.',
    [
      geoIn,
      ...sectioned(
        [int('count', 'Count', 12), num('growth', 'Growth px', 24), deg('angleStep', 'Angle step °', 137.5), num('x', 'Centre X'), num('y', 'Centre Y')],
        'Spiral'
      ),
    ],
    [geo],
    [],
    'Shell'
  ),
  arrayScatter: spec(
    'Vector FX',
    'Scatter Array',
    'Seeded copies scattered randomly inside a width × height box around the origin.',
    [
      geoIn,
      ...sectioned(
        [int('count', 'Count', 16), num('width', 'Width px', 400), num('height', 'Height px', 300), num('seed', 'Seed', 11)],
        'Scatter'
      ),
    ],
    [geo],
    [option('align', 'Rotation', ['Random rotation', 'Upright'])],
    'Dices'
  ),
  arcGeo: spec(
    'Geometry',
    'Arc',
    'Open arc path from a centre, radius and angular sweep.',
    sectioned(
      [num('x', 'Centre X'), num('y', 'Centre Y'), num('radius', 'Radius px', 80), deg('start', 'Start °'), deg('sweep', 'Sweep °', 180)],
      'Arc'
    ),
    [geo],
    [],
    'Rainbow'
  ),
  ringGeo: spec(
    'Geometry',
    'Ring',
    'Donut outline: outer and inner circles as two closed paths.',
    sectioned([num('x', 'Centre X'), num('y', 'Centre Y'), num('inner', 'Inner radius px', 40), num('outer', 'Outer radius px', 80)], 'Ring'),
    [geo],
    [],
    'Donut'
  ),
  blobGeo: spec(
    'Geometry',
    'Blob',
    'Organic closed blob from a seeded radius wobble, smoothed over neighbouring vertices.',
    sectioned(
      [num('x', 'Centre X'), num('y', 'Centre Y'), num('radius', 'Radius px', 80), num('irregularity', 'Irregularity %', 35), num('seed', 'Seed', 4), int('points', 'Points', 24)],
      'Blob'
    ),
    [geo],
    [],
    'Cloud'
  ),
  gridGeo: spec(
    'Geometry',
    'Grid Lines',
    'Rectangular line grid spanning width × height with the given columns and rows.',
    sectioned(
      [num('x', 'X'), num('y', 'Y'), num('width', 'Width px', 400), num('height', 'Height px', 300), int('cols', 'Columns', 8), int('rows', 'Rows', 6)],
      'Grid'
    ),
    [geo],
    [],
    'Grid3x3'
  ),
};

/** Geometry measurement. */
export const measureNodes = {
  areaOf: spec(
    'Geometry',
    'Area & Centroid',
    'Signed-area magnitude, total perimeter and area-weighted centroid of the geometry.',
    [geoIn],
    [
      socket('area', 'Area px²'),
      socket('perimeter', 'Perimeter px', 'value'),
      socket('centroidX', 'Centroid X'),
      socket('centroidY', 'Centroid Y'),
    ],
    [],
    'Square'
  ),
  boundsOf: spec(
    'Geometry',
    'Bounds',
    'Bounding box of the geometry: minimum corner, size and centre.',
    [geoIn],
    [
      socket('minX', 'Min X'),
      socket('minY', 'Min Y'),
      socket('width', 'Width px'),
      socket('height', 'Height px'),
      socket('centerX', 'Center X'),
      socket('centerY', 'Center Y'),
    ],
    [],
    'Maximize'
  ),
};

/** Second-wave converters: text, color, vectors, timecode and lists. */
export const convert2Nodes = {
  textCase: spec(
    'Convert',
    'Change Case',
    'Uppercase, lowercase or title-case a text value.',
    [socket('text', 'Text', 'text')],
    [textOut],
    [option('mode', 'Case', ['Uppercase', 'Lowercase', 'Title case'])],
    'CaseUpper'
  ),
  numberText: spec(
    'Convert',
    'Number to Text',
    'Format a number as text with decimals, optional thousands grouping, and prefix/suffix.',
    [num('value', 'Value'), int('decimals', 'Decimals', 2)],
    [textOut],
    [
      option('mode', 'Format', ['Plain', 'Grouped', 'Percent']),
      field('prefix', 'Prefix', 'text'),
      field('suffix', 'Suffix', 'text'),
    ],
    'ListOrdered'
  ),
  boolText: spec(
    'Convert',
    'Boolean to Text',
    'Text form of a boolean using your own true/false words.',
    [socket('value', 'Value', 'boolean')],
    [textOut],
    [field('trueText', 'When true', 'text', 'true'), field('falseText', 'When false', 'text', 'false')],
    'ToggleLeft'
  ),
  colorText: spec(
    'Convert',
    'Color to Text',
    'Hex text of a color, plus its red, green and blue channels.',
    [color('color', 'Color', '#ff784b')],
    [textOut, socket('r', 'Red'), socket('g', 'Green'), socket('b', 'Blue')],
    [],
    'Palette'
  ),
  textColor: spec(
    'Convert',
    'Text to Color',
    'Parse #rrggbb or #rgb text into a color. Unparsable text uses the fallback color and reports invalid.',
    [socket('text', 'Text', 'text'), color('fallback', 'Fallback', '#ff784b')],
    [socket('color', 'Color', 'color'), socket('valid', 'Valid', 'boolean')],
    [],
    'PaintBucket'
  ),
  vecText: spec(
    'Convert',
    'Vector to Text',
    'Format an XY vector as “(x, y)” text at the chosen precision.',
    [vec2('value', 'Vector'), int('decimals', 'Decimals', 2)],
    [textOut],
    [],
    'Braces'
  ),
  textVec: spec(
    'Convert',
    'Text to Vector',
    'Parse “x, y” (or “x;y”) text into an XY vector. Unparsable text reads 0,0 and reports invalid.',
    [socket('text', 'Text', 'text')],
    [vec2Out, socket('valid', 'Valid', 'boolean')],
    [],
    'Brackets'
  ),
  polarCombine: spec(
    'Convert',
    'Polar to Vector',
    'Length + angle (degrees) combined into an XY vector, with X/Y scalar outputs.',
    [num('length', 'Length', 100), deg('angle', 'Angle °', 45)],
    [vec2Out, socket('x', 'X'), socket('y', 'Y')],
    [],
    'Compass'
  ),
  timecodeText: spec(
    'Convert',
    'Timecode Text',
    'Seconds formatted as HH:MM:SS:FF at the given frame rate.',
    [num('value', 'Seconds (s)', 0, 's'), num('fps', 'Frames per second', 24)],
    [textOut],
    [],
    'Clapperboard'
  ),
  listItem: spec(
    'Convert',
    'List Item',
    'Pick one line out of a list by index (clamped to the list).',
    [socket('list', 'List', 'list'), int('index', 'Index', 0)],
    [textOut, socket('exists', 'Exists', 'boolean')],
    [],
    'List'
  ),
};
