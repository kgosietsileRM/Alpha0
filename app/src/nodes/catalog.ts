import { shaderNodes } from '@/surface/shaderNodes';
import { classicEffectNames } from './layerEffects';
import { fieldNodes } from './fieldCatalog';
import type { GraphNode, NodeSpec, Port, PortType } from './types';
import { surfaceNodes } from '@/surface/nodes';
import { mediaNodes } from '@/reel/nodes';
import { rigNodes } from './rigCatalog';
import { drawingNodes } from './draw/catalog';
import { spaceNodes } from './spaceCatalog';
import { blends } from '@/model/constants';
import { color, field, int, number, option, socket, spec } from './schema';
import { geometryOutput, geometryProperties, paintGeometry } from './appearance';
import { physicsNodes, fluidNodes, volumeNodes, audioNodes } from './dynamicsCatalog';
import { arrayNodes, convertNodes, mathExtNodes, vectorFxNodes } from './nodeExtCatalog';
import {
  arrayGenNodes,
  bundleNodes,
  zoneNodes,
  convert2Nodes,
  fieldExtNodes,
  flowNodes,
  mathExt2Nodes,
  measureNodes,
  vectorFx2Nodes,
} from './nodeExt2Catalog';
export { categories, portColors } from './schema';

const channel = field('key', 'Property', 'property');
const layer = socket('layer', 'Layer', 'layer'),
  image = socket('image', 'Image', 'image'),
  sound = socket('audio', 'Audio', 'audio'),
  path = socket('geometry', 'Geometry', 'geometry'),
  time = socket('time', 'Time (s)'),
  frame = socket('frame', 'Frame'),
  value = socket('value', 'Value'),
  result = socket('value', 'Result'),
  X = number('x', 'X'),
  Y = number('y', 'Y'),
  rot = number('rotation', 'Rotation °'),
  scale = number('scale', 'Scale', 1),
  count = number('count', 'Count', 5),
  A = number('a', 'A'),
  B = number('b', 'B'),
  t = number('factor', 'Factor', 0.5),
  min = number('min', 'Min'),
  max = number('max', 'Max', 1),
  condition = socket('condition', 'Condition', 'boolean'),
  flag = socket('value', 'Result', 'boolean'),
  col = color('color', 'Color'),
  paint = socket('color', 'Color', 'color'),
  hz = number('frequency', 'Frequency', 1),
  phase = number('phase', 'Phase'),
  amp = number('amplitude', 'Amplitude', 50),
  base = number('base', 'Offset'),
  opacity = number('opacity', 'Opacity %', 100),
  gain = number('gain', 'Gain (dB)'),
  pan = number('pan', 'Pan %'),
  routing = option('route', 'Routing', ['Replace sources', 'Add to scene']),
  blend = option('blend', 'Blend', Object.keys(blends));
/** The same typed catalog drives the add menu, editor fields, connection checks and file validation. */
const drawingKinds = new Set(Object.keys(drawingNodes));
const convertKinds = new Set([...Object.keys(convertNodes), ...Object.keys(convert2Nodes)]);
const fieldKinds = new Set([...Object.keys(fieldNodes), ...Object.keys(fieldExtNodes)]);
const physicsKinds = new Set(Object.keys(physicsNodes));
const fluidKinds = new Set(Object.keys(fluidNodes));
const volumeKinds = new Set(Object.keys(volumeNodes));
const audioFxKinds = new Set(Object.keys(audioNodes));
const rig2Kinds = new Set(Object.keys(rigNodes));
/** Second dropdown level in Add Node: the fine-grained family inside a
 * category. Explicit map first, then former-category kind sets, then General. */
export const subcategoryFor = (kind: string): string =>
  nodeSubcategory[kind as NodeKind] ??
  (drawingKinds.has(kind)
    ? 'Drawing Tools'
    : convertKinds.has(kind)
      ? 'Convert'
      : fieldKinds.has(kind)
        ? 'Fields'
        : physicsKinds.has(kind)
          ? 'Physics'
          : fluidKinds.has(kind)
            ? 'Fluids'
            : volumeKinds.has(kind)
              ? 'Volume'
              : audioFxKinds.has(kind)
                ? 'Audio FX'
                : rig2Kinds.has(kind)
                  ? '2D Rig'
                  : 'General');

export const catalog = {
  ref: spec(
    'Input',
    'Layer Ref',
    'Read a group member’s original animation, image and sound.',
    [{ ...layer, initial: '' }],
    [layer, value, image, sound],
    [channel],
    'Layers2'
  ),
  read: spec(
    'Input',
    'Get Property',
    'Sample any channel before node control, with an optional frame offset.',
    [layer, number('delay', 'Frame offset')],
    [value],
    [channel],
    'SlidersHorizontal'
  ),
  getColor: spec(
    'Input',
    'Get Color',
    'Read a member’s original fill, stroke or effect color.',
    [layer],
    [paint],
    [field('target', 'Source', 'colorTarget', 'fill')],
    'Palette'
  ),
  getText: spec(
    'Input',
    'Get Text',
    'Read the original text of a member layer.',
    [layer],
    [socket('text', 'Text', 'text')],
    [],
    'Type'
  ),
  value: spec(
    'Input',
    'Value',
    'An editable number. Drag the field label to fine-tune.',
    [number('number', 'Number', 1)],
    [value],
    [],
    'Hash'
  ),
  scene: spec(
    'Input',
    'Scene Info',
    'Resolution, aspect ratio and length of the current scene.',
    [],
    [
      socket('width', 'Width'),
      socket('height', 'Height'),
      socket('aspect', 'Aspect'),
      socket('length', 'Frames'),
    ],
    [],
    'Frame'
  ),
  info: spec(
    'Input',
    'Layer Info',
    'Clip bounds, local frame, active state and stack index.',
    [layer],
    [
      socket('in', 'In'),
      socket('out', 'Out'),
      socket('duration', 'Duration'),
      frame,
      socket('active', 'Active', 'boolean'),
      socket('index', 'Index'),
    ],
    [],
    'Info'
  ),
  text: spec(
    'Input',
    'Text',
    'Enter text or a prefix for a live label.',
    [],
    [socket('text', 'Text', 'text')],
    [field('text', 'Text', 'text', 'Alpha0')],
    'Type'
  ),
  format: spec(
    'Input',
    'Format Number',
    'Make a caption or counter from a number.',
    [number('value', 'Value'), number('decimals', 'Decimals')],
    [socket('text', 'Text', 'text')],
    [field('prefix', 'Prefix', 'text')],
    'Text'
  ),

  set: spec(
    'Output',
    'Set Property',
    'Connect a value to drive a member. Disconnect to restore the original animation.',
    [layer, value, number('influence', 'Influence %', 100)],
    [result],
    [channel, option('mode', 'Operation', ['Replace', 'Add', 'Multiply', 'Minimum', 'Maximum'])],
    'SlidersHorizontal'
  ),
  setColor: spec(
    'Output',
    'Set Color',
    'Drive a fill, stroke or effect color without changing the source.',
    [layer, paint],
    [],
    [field('target', 'Target', 'colorTarget', 'fill')],
    'PaintBucket'
  ),
  setText: spec(
    'Output',
    'Set Text',
    'Route a string into a text layer.',
    [layer, socket('text', 'Text', 'text')],
    [],
    [],
    'Type'
  ),
  setPath: spec(
    'Output',
    'Set Path',
    'Follow a path in local space or replace a shape outline.',
    [layer, path, number('progress', 'Progress %')],
    [],
    [option('mode', 'Mode', ['Motion path', 'Shape outline'])],
    'Route'
  ),
  imageOut: spec(
    'Output',
    'Image Output',
    'Composite the connected image at the graph layer’s position in the stack.',
    [image, opacity],
    [],
    [routing, blend],
    'Image'
  ),
  audioOut: spec(
    'Output',
    'Audio Output',
    'Send a bus to playback and the exported mix.',
    [sound, gain, pan],
    [],
    [routing],
    'Volume2'
  ),
  geometryOut: geometryOutput,
  viewer: spec(
    'Output',
    'Viewer',
    'Inspect an evaluated number at the playhead.',
    [value],
    [result],
    [],
    'Eye'
  ),

  time: spec(
    'Flow & Time',
    'Scene Time',
    'The shared timeline clock. Progress runs from 0 to 1.',
    [],
    [frame, time, socket('progress', 'Progress'), socket('fps', 'FPS'), socket('delta', 'Delta (s)')],
    [],
    'Timer'
  ),
  work: spec(
    'Flow & Time',
    'Work Area',
    'The work range, normalized progress and active state.',
    [],
    [
      socket('start', 'Start'),
      socket('end', 'Last frame'),
      socket('progress', 'Progress'),
      socket('active', 'Active', 'boolean'),
    ],
    [],
    'StretchHorizontal'
  ),
  wave: spec(
    'Flow & Time',
    'Oscillator',
    'Periodic motion. An empty Time socket follows the playhead.',
    [time, hz, amp, phase, base],
    [value],
    [option('wave', 'Waveform', ['Sine', 'Cosine', 'Triangle', 'Square', 'Sawtooth'])],
    'Waves'
  ),
  remap: spec(
    'Flow & Time',
    'Time Remap',
    'Scale, offset, reverse or loop a frame signal.',
    [frame, number('speed', 'Speed', 1), base, number('length', 'Length', 48)],
    [frame],
    [option('mode', 'Repeat', ['None', 'Loop', 'Ping-pong', 'Clamp'])],
    'TimerReset'
  ),
  beat: spec(
    'Flow & Time',
    'Beat Clock',
    'Count beats and create a rhythmic ramp or trigger.',
    [time, number('bpm', 'BPM', 120), phase],
    [socket('beat', 'Beat'), socket('phase', 'Phase'), socket('pulse', 'Pulse', 'boolean')],
    [],
    'Activity'
  ),
  marker: spec(
    'Flow & Time',
    'Marker',
    'Trigger at scene markers and measure time since the last one.',
    [frame, number('duration', 'Hold frames', 1)],
    [socket('index', 'Index'), socket('elapsed', 'Since marker'), socket('pulse', 'Pulse', 'boolean')],
    [],
    'Bookmark'
  ),

  math: spec(
    'Math',
    'Math',
    'Arithmetic, trigonometry in radians and rounding.',
    [A, B],
    [result],
    [
      option('op', 'Operation', [
        'Add',
        'Subtract',
        'Multiply',
        'Divide',
        'Power',
        'Modulo',
        'Minimum',
        'Maximum',
        'Atan2',
        'Sine',
        'Cosine',
        'Tangent',
        'Absolute',
        'Square root',
        'Floor',
        'Ceil',
        'Round',
        'Fraction',
        'Degrees',
        'Radians',
        'Sign',
        'Logarithm',
        'Exponential',
      ]),
    ]
  ),
  map: spec(
    'Math',
    'Map Range',
    'Remap one numeric interval to another.',
    [
      number('value', 'Value'),
      number('a', 'From min'),
      number('b', 'From max', 1),
      number('c', 'To min'),
      number('d', 'To max', 100),
    ],
    [result],
    [option('mode', 'Interpolation', ['Clamp', 'Linear', 'Smoothstep'])],
    'ArrowLeftRight'
  ),
  mix: spec(
    'Math',
    'Mix',
    'Interpolate between two numbers.',
    [A, number('b', 'B', 1), t],
    [result],
    [],
    'Blend'
  ),
  clamp: spec(
    'Math',
    'Clamp',
    'Limit a value to a minimum and maximum: below Min it rises to Min, above Max it falls to Max. Wire Min/Max to make the bounds dynamic.',
    [number('value', 'Value'), min, max],
    [result],
    [],
    'Brackets'
  ),
  random: spec(
    'Math',
    'Random Number',
    'Seeded randomness, held for a chosen number of frames.',
    [frame, min, max, number('seed', 'Seed', 1), number('hold', 'Hold frames', 1)],
    [value],
    [],
    'Dices'
  ),
  noise: spec(
    'Math',
    'Noise',
    'Smooth deterministic one-dimensional value noise.',
    [time, hz, amp, number('seed', 'Seed', 1)],
    [value],
    [],
    'ChartSpline'
  ),
  distance: spec(
    'Math',
    'Distance & Angle',
    'Distance and direction from A to B.',
    [number('ax', 'A · X'), number('ay', 'A · Y'), number('bx', 'B · X', 100), number('by', 'B · Y', 100)],
    [socket('distance', 'Distance'), socket('angle', 'Angle °')],
    [],
    'Ruler'
  ),
  ...mathExtNodes,
  ...mathExt2Nodes,

  compare: spec(
    'Math',
    'Compare',
    'Evaluate a comparison as a Boolean.',
    [A, B, number('epsilon', 'Tolerance', 0.001)],
    [flag],
    [option('op', 'Comparison', ['Greater than', 'Less than', 'Equal', 'Not equal', 'At least', 'At most'])],
    'Scale'
  ),
  boolean: spec(
    'Math',
    'Boolean Math',
    'Combine conditions. Zero is false.',
    [socket('a', 'A', 'boolean'), socket('b', 'B', 'boolean')],
    [flag],
    [option('op', 'Operation', ['AND', 'OR', 'NOT', 'XOR', 'NAND', 'NOR'])]
  ),
  between: spec(
    'Math',
    'In Range',
    'Test whether a value is inside the inclusive range.',
    [number('value', 'Value'), min, max],
    [flag],
    [],
    'StretchHorizontal'
  ),

  switch: spec(
    'Flow & Time',
    'Switch',
    'Choose one of two values with a condition.',
    [condition, number('a', 'False'), number('b', 'True', 1)],
    [value]
  ),
  gate: spec(
    'Flow & Time',
    'Gate',
    'Route a value to one of two branches.',
    [condition, number('value', 'Value', 1)],
    [socket('yes', 'True'), socket('no', 'False')],
    [],
    'Split'
  ),
  sequence: spec(
    'Flow & Time',
    'Sequence',
    'Cycle through a four-step value sequence.',
    [
      frame,
      number('length', 'Step frames', 6),
      A,
      number('b', 'B', 1),
      number('c', 'C', 2),
      number('d', 'D', 3),
    ],
    [value, socket('index', 'Index')],
    [],
    'Repeat'
  ),
  repeat: spec(
    'Flow & Time',
    'Repeat',
    'Produce a loop index, local frame and normalized progress.',
    [frame, number('length', 'Loop length', 24), count],
    [socket('index', 'Index'), frame, socket('progress', 'Progress'), socket('done', 'Done', 'boolean')],
    [],
    'Repeat2'
  ),
  hold: spec(
    'Flow & Time',
    'Step & Hold',
    'Quantize time or a signal to discrete steps.',
    [frame, number('step', 'Step', 4), base],
    [value],
    [],
    'ChartGantt'
  ),
  imageSwitch: spec(
    'Flow & Time',
    'Switch Image',
    'Choose one of two image streams.',
    [condition, socket('a', 'False', 'image'), socket('b', 'True', 'image')],
    [image]
  ),

  spring: spec(
    'Simulate',
    'Spring',
    'Analytic damped spring. Deterministic even when seeking backward.',
    [
      time,
      number('start', 'Start', 100),
      number('end', 'Target'),
      number('frequency', 'Frequency', 2),
      number('damping', 'Damping', 1.2),
    ],
    [socket('value', 'Position'), socket('speed', 'Velocity')],
    [],
    'Activity'
  ),
  gravity: spec(
    'Simulate',
    'Gravity',
    'Constant acceleration with an initial speed and offset.',
    [time, number('start', 'Start'), number('speed', 'Velocity'), number('gravity', 'Acceleration', 98.1)],
    [socket('value', 'Position'), socket('speed', 'Velocity')],
    [],
    'ArrowDown'
  ),
  bounce: spec(
    'Simulate',
    'Bounce',
    'Ballistic motion with an energy loss at each bounce.',
    [
      time,
      number('height', 'Height', 180),
      number('gravity', 'Gravity', 980),
      number('bounce', 'Restitution', 0.72),
    ],
    [socket('value', 'Height'), socket('speed', 'Velocity')],
    [],
    'CircleDot'
  ),
  orbit: spec(
    'Simulate',
    'Orbit',
    'Circular motion around a pivot, in pixels.',
    [
      time,
      number('radius', 'Radius', 120),
      number('frequency', 'Cycles / s', 0.5),
      phase,
      socket('position', 'Pivot', 'vec2'),
      X,
      Y,
    ],
    [socket('x', 'X'), socket('y', 'Y'), socket('angle', 'Angle °'), socket('position', 'Position', 'vec2')]
  ),
  pendulum: spec(
    'Simulate',
    'Pendulum',
    'Oscillating arm with damping and gravity.',
    [
      time,
      number('length', 'Length', 150),
      number('gravity', 'Gravity', 980),
      number('angle', 'Start angle °', 45),
      number('damping', 'Damping', 0.2),
    ],
    [
      socket('x', 'X'),
      socket('y', 'Y'),
      socket('angle', 'Angle °'),
      socket('position', 'Position', 'vec2'),
    ],
    [],
    'MoveDiagonal'
  ),

  ...spaceNodes,
  ...physicsNodes,
  ...fluidNodes,
  ...volumeNodes,

  ellipse: spec(
    'Create',
    'Ellipse Path',
    'Make a circle or an elliptical path around the origin.',
    [number('rx', 'Radius X', 90), number('ry', 'Radius Y', 90), number('segments', 'Segments', 64)],
    [path],
    [],
    'Circle'
  ),
  polygon: spec(
    'Create',
    'Polygon / Star',
    'Generate a polygon or star from two radii.',
    [number('sides', 'Sides', 5), number('radius', 'Radius', 100), number('inner', 'Inner %', 45), rot],
    [path],
    [],
    'Star'
  ),
  rectangle: spec(
    'Create',
    'Rectangle Path',
    'A closed rectangle path centered on the origin, sized by Width and Height in pixels. Both sizes can be wired to animate.',
    [number('width', 'Width', 240), number('height', 'Height', 120)],
    [path],
    [],
    'Square'
  ),
  spiral: spec(
    'Create',
    'Spiral Path',
    'Generate a spiral path in local coordinates.',
    [number('turns', 'Turns', 3), number('radius', 'Radius', 150), number('segments', 'Segments', 150), rot],
    [path],
    [],
    'Orbit'
  ),
  line: spec(
    'Create',
    'Line',
    'Connect two points with an open path.',
    [socket('position', 'Start', 'vec2'), X, Y, number('endX', 'End X', 200), number('endY', 'End Y')],
    [path],
    [],
    'MoveUpRight'
  ),
  drawCanvas: spec(
    'Create',
    'Drawable Canvas',
    'A dedicated sketch surface: draw free-hand strokes and wire them out as points (normalized 0..1) to curves, pens and paths — or take the ready-made geometry sized by Width and Height. Hold Shift while drawing for a straight segment; expand the pad for a full-size canvas.',
    [
      color('stroke', 'Stroke', '#ff8356'),
      { ...socket('strokes', 'Strokes', 'points'), initial: '' },
      number('width', 'Width px', 320),
      number('height', 'Height px', 220),
      number('weight', 'Stroke px', 4),
      number('opacity', 'Opacity %', 100),
      number('smooth', 'Smooth %', 60),
      socket('closed', 'Close shape', 'boolean'),
    ],
    [socket('points', 'Strokes', 'points'), path],
    [],
    'PenLine'
  ),
  curveGraph: spec(
    'Create',
    'Curve Graph',
    'A general-purpose curve: remap Input through the drawn shape to a value (math, adjustments, animated parameters), emit sampled points/geometry for paths, or a field that ramps along any geometry by its U coordinate (path shaping, ramps, textures). Draw the curve here or wire one in from Drawable Canvas.',
    [
      socket('input', 'Input'),
      number('inMin', 'In min'),
      number('inMax', 'In max', 1),
      number('outMin', 'Out min'),
      number('outMax', 'Out max', 1),
      { ...socket('curve', 'Curve points', 'points'), initial: '0,0 0.5,0.5 1,1' },
    ],
    [
      socket('value', 'Value'),
      socket('geometry', 'Curve', 'geometry'),
      socket('points', 'Curve points', 'points'),
      socket('field', 'Curve field', 'field'),
    ],
    [],
    'ChartSpline'
  ),
  pointFromStrokes: spec(
    'Create',
    'Point From Strokes',
    'Read one point from a points signal as a Vector XY. Stroke is 1-based; Index is 0-based within the stroke and clamps or loops. Wire Drawable Canvas or Curve Graph points here to place, aim or measure from drawn strokes.',
    [
      { ...socket('strokes', 'Strokes', 'points'), initial: '' },
      number('stroke', 'Stroke #', 1),
      number('index', 'Index'),
    ],
    [
      socket('position', 'Position', 'vec2'),
      socket('x', 'X'),
      socket('y', 'Y'),
      socket('count', 'Points'),
    ],
    [option('mode', 'Mode', ['Clamp', 'Loop'])],
    'Waypoints'
  ),
  tableCell: spec(
    'Create',
    'Table Cell',
    'Read one cell from a table signal by Row # and Series #, with the row label as text. Feed a chart’s Table output here to drive math, labels or other charts from the same data.',
    [
      { ...socket('table', 'Table', 'table'), initial: '' },
      number('row', 'Row #', 1),
      number('series', 'Series #', 1),
    ],
    [socket('value', 'Cell'), socket('name', 'Row name', 'text')],
    [],
    'Table'
  ),
  layerPath: spec(
    'Create',
    'Layer Path',
    'Read a member’s motion path, shape, mask or drawing strokes. As is preserves shape and brush colors, widths and opacity.',
    [layer],
    [path, socket('points', 'Points', 'points')],
    [option('source', 'Source', ['Motion path', 'Shape', 'First mask', 'Drawing'])],
    'PenTool'
  ),
  transform: spec(
    'Create',
    'Transform Geometry',
    'Move, rotate and scale every path in the stream about the origin, in one node. Combine several transforms without chaining nodes.',
    [path, socket('position', 'Position', 'vec2'), X, Y, rot, scale],
    [path],
    [],
    'Move'
  ),
  array: spec(
    'Create',
    'Array',
    'Instance a shape with incremental translation, rotation and scale.',
    [
      path,
      count,
      socket('step', 'Step', 'vec2'),
      number('x', 'Step X', 60),
      number('y', 'Step Y'),
      rot,
      scale,
    ],
    [path],
    [],
    'Copy'
  ),
  join: spec(
    'Create',
    'Join Geometry',
    'Combine paths into one geometry stream.',
    [socket('a', 'A', 'geometry'), socket('b', 'B', 'geometry')],
    [path],
    [],
    'Combine'
  ),
  sample: spec(
    'Create',
    'Sample Path',
    'Get a position and tangent at a fraction of the first path.',
    [path, t],
    [
      socket('x', 'X'),
      socket('y', 'Y'),
      socket('angle', 'Angle °'),
      socket('length', 'Length'),
      socket('position', 'Position', 'vec2'),
    ],
    [],
    'Spline'
  ),
  geometryProperties,
  paint: paintGeometry,
  ...vectorFxNodes,
  ...arrayNodes,
  ...convertNodes,
  ...vectorFx2Nodes,
  ...arrayGenNodes,
  ...measureNodes,
  ...convert2Nodes,
  ...flowNodes,
  ...bundleNodes,
  ...zoneNodes,
  ...fieldExtNodes,

  color: spec(
    'Video & Image',
    'Color',
    'Choose a color for image adjustments, paint and material inputs.',
    [],
    [paint],
    [field('color', 'Color', 'color', '#ff784b')],
    undefined,
    true
  ),
  combine: spec(
    'Video & Image',
    'Combine RGB',
    'Create a color from red, green and blue (0–255).',
    [number('r', 'Red', 255), number('g', 'Green', 132), number('b', 'Blue', 92)],
    [paint],
    [],
    'SlidersHorizontal'
  ),
  split: spec(
    'Video & Image',
    'Separate RGB',
    'Split a color into three 8-bit values.',
    [col],
    [socket('color', 'Color', 'color'), socket('r', 'Red'), socket('g', 'Green'), socket('b', 'Blue')],
    [],
    'Split'
  ),
  mixColor: spec(
    'Video & Image',
    'Mix Color',
    'Blend two colors: Factor 0 gives A, Factor 1 gives B, 0.5 mixes evenly. Wire Factor to animate the blend.',
    [color('a', 'A'), color('b', 'B', '#54d8cc'), t],
    [paint],
    [],
    'Blend'
  ),

  volume: spec(
    'Audio',
    'Gain & Pan',
    'Adjust stereo gain and pan of a sound bus.',
    [sound, gain, pan],
    [sound],
    [],
    'Volume2'
  ),
  ...audioNodes,
  mixer: spec(
    'Audio',
    'Mix Audio',
    'Crossfade or sum two sound buses.',
    [socket('a', 'A', 'audio'), socket('b', 'B', 'audio'), t],
    [sound],
    [option('mode', 'Mode', ['Crossfade', 'Sum'])],
    'SlidersHorizontal'
  ),
  envelope: spec(
    'Audio',
    'Audio Level',
    'Sample a bus’s peaks to drive animation.',
    [sound, number('window', 'Window (frames)', 1), gain],
    [socket('value', 'Amplitude'), socket('db', 'Decibels')],
    [],
    'Activity'
  ),
  tone: spec(
    'Audio',
    'Tone Generator',
    'Generate a phase-locked tone. Connect to Audio Output to hear it.',
    [number('frequency', 'Hertz', 220), number('gain', 'Gain (dB)', -24), pan],
    [sound],
    [option('wave', 'Waveform', ['Sine', 'Square', 'Sawtooth', 'Triangle'])],
    'Waves'
  ),

  composite: spec(
    'Video & Image',
    'Mix Images',
    'Blend image or video layers A and B in stack order.',
    [socket('a', 'Background', 'image'), socket('b', 'Foreground', 'image'), t],
    [image],
    [blend],
    'Blend'
  ),
  layerEffect: spec(
    'Video & Image',
    'Layer Effect',
    'Apply an older Artist layer effect to an image. Controls not used by the selected effect are ignored.',
    [
      image,
      number('amount', 'Amount', 8),
      number('mix', 'Mix %', 100),
      color('color', 'Color', '#fa7952'),
      number('direction', 'Direction °', 45),
      number('softness', 'Softness %', 100),
      number('frequency', 'Speed %', 100),
      number('period', 'Wavelength %', 100),
      number('phase', 'Phase °', 0),
      number('radius', 'Radius %', 100),
      socket('position', 'Centre', 'vec2'),
      number('centerX', 'Center X %', 50),
      number('centerY', 'Center Y %', 50),
      number('axisY', 'Vertical %', 100),
    ],
    [image],
    [
      option('effect', 'Effect', classicEffectNames),
      option('mirrorAxis', 'Mirror axis', ['Horizontal', 'Vertical']),
    ],
    'Sparkles'
  ),
  filter: spec(
    'Video & Image',
    'Image Filter',
    'Filter a frame using an animatable amount.',
    [image, number('amount', 'Amount', 8)],
    [image],
    [
      option('filter', 'Filter', [
        'Blur (px)',
        'Hue (°)',
        'Brightness (%)',
        'Contrast (%)',
        'Saturation (%)',
        'Grayscale (%)',
        'Invert (%)',
        'Sepia (%)',
      ]),
    ],
    'Filter'
  ),
  moveImage: spec(
    'Video & Image',
    'Transform Image',
    'Transform film or generated images around the frame center.',
    [image, socket('position', 'Position', 'vec2'), X, Y, rot, scale, opacity],
    [image],
    [],
    'Move'
  ),
  videoTime: spec(
    'Video & Image',
    'Video Time',
    'Convert seconds to a source frame for a Set Property time remap.',
    [time, number('speed', 'Speed', 1), base],
    [frame],
    [],
    'Clapperboard'
  ),

  media: spec(
    'Input',
    'Import Media',
    'Choose a local file or library item and add it to this graph group.',
    [{ ...layer, initial: '' }],
    [layer, image, sound],
    [],
    'FileInput'
  ),
  data: spec(
    'Input',
    'Import Data',
    'Load a CSV column or a JSON array of numbers, one sample per frame.',
    [frame],
    [value],
    [option('mode', 'Repeat', ['Clamp', 'Loop'])],
    'TableProperties'
  ),
  file: spec(
    'Input',
    'File Output',
    'Manually export the connected frame, audio or data. Scene export opens the full render dialog.',
    [image, sound, value],
    [],
    [option('format', 'Format', ['PNG frame', 'WAV work area', 'CSV values', 'Scene export…'])],
    'FileOutput'
  ),
  constBool: spec(
    'Input',
    'Boolean',
    'A true / false constant switch.',
    [],
    [socket('value', 'Value', 'boolean')],
    [option('value', 'Value', ['True', 'False'])],
    'ToggleLeft'
  ),
  constCollection: spec(
    'Input',
    'Collection',
    'A comma-separated list constant. Items flow out as a collection with a count.',
    [],
    [socket('collection', 'Collection', 'collection'), socket('count', 'Items')],
    [field('collection', 'Items', 'text', '1, 2, 3')],
    'ListOrdered'
  ),
  constLayer: spec(
    'Input',
    'Layer',
    'Reference a member layer’s original animation, image and sound.',
    [{ ...layer, initial: '' }],
    [layer, value, image, sound],
    [channel],
    'Layers2',
    true
  ),
  constColor: spec(
    'Input',
    'Color',
    'Store one color as a constant signal to reuse anywhere: paint, image effects and materials.',
    [],
    [paint],
    [field('color', 'Color', 'color', '#ff784b')],
    'SwatchBook'
  ),
  constImage: spec(
    'Input',
    'Image',
    'A member layer’s artwork as an image constant.',
    [{ ...layer, initial: '' }],
    [image, layer],
    [],
    'Image'
  ),
  constVector: spec(
    'Input',
    'Vector',
    'X, Y and Z numbers as Vector XY and Vector XYZ constants.',
    [number('x', 'X'), number('y', 'Y'), number('z', 'Z')],
    [
      socket('xy', 'Vector XY', 'vec2'),
      socket('xyz', 'Vector XYZ', 'vec3'),
      socket('length', 'Length'),
    ],
    [],
    'Spline'
  ),
  constMaterial: spec(
    'Input',
    'Material',
    'A surface material constant: color, roughness, metal, glow and opacity.',
    [
      number('rough', 'Roughness', 0.8),
      number('metal', 'Metal', 0),
      number('glow', 'Glow', 0),
      number('opacity', 'Opacity', 1),
    ],
    [socket('surface', 'Surface', 'surface')],
    [field('color', 'Color', 'color', '#cccccc')],
    'SwatchBook'
  ),
  constObject: spec(
    'Input',
    'Object',
    'A member layer as a 3D object constant.',
    [{ ...layer, initial: '' }],
    [socket('space', 'Object', 'space')],
    [],
    'Box',
    true
  ),
  constRotation: spec(
    'Input',
    'Rotation',
    'Euler rotation angles in degrees as a Vector XYZ plus pitch, yaw and roll.',
    [
      number('x', 'Pitch X', 0, 'deg'),
      number('y', 'Yaw Y', 0, 'deg'),
      number('z', 'Roll Z', 0, 'deg'),
    ],
    [
      socket('rotation', 'Rotation', 'vec3'),
      socket('x', 'Pitch'),
      socket('y', 'Yaw'),
      socket('z', 'Roll'),
    ],
    [],
    'Rotate3d'
  ),
  constString: spec(
    'Input',
    'String',
    'Enter text as a string constant.',
    [],
    [socket('text', 'Text', 'text')],
    [field('text', 'Text', 'text', 'Alpha0')],
    'Type',
    true
  ),
  gizmoXY: spec(
    'Input',
    'XY Gizmo',
    'Drag on the stage canvas to set X and Y by hand.',
    [number('x', 'X'), number('y', 'Y')],
    [socket('result', 'Vector XY', 'vec2'), socket('x', 'X'), socket('y', 'Y')],
    [field('pose', 'Pad', 'text', '')],
    'Move'
  ),
  gizmoXYZ: spec(
    'Input',
    'XYZ Gizmo',
    'Drag on the stage canvas for X and Y, slide Z, to pose a 3D point by hand.',
    [number('x', 'X'), number('y', 'Y'), number('z', 'Z')],
    [
      socket('result', 'Vector XYZ', 'vec3'),
      socket('x', 'X'),
      socket('y', 'Y'),
      socket('z', 'Z'),
    ],
    [field('pose', 'Pad', 'text', '')],
    'Axis3d'
  ),
  gizmoDial: spec(
    'Input',
    'Dial Gizmo',
    'Turn the dial on the stage canvas to set a value between Min and Max.',
    [number('value', 'Value', 50), number('min', 'Min', 0), number('max', 'Max', 100)],
    [socket('value', 'Value')],
    [field('pose', 'Dial', 'text', '')],
    'Gauge'
  ),
  gizmoTransform: spec(
    'Input',
    'Transform Gizmo',
    'Drag on the stage canvas for position, then set angle and scale by hand.',
    [
      number('x', 'X'),
      number('y', 'Y'),
      number('angle', 'Angle', 0, 'deg'),
      number('scale', 'Scale', 1),
    ],
    [
      socket('position', 'Position', 'vec2'),
      socket('angle', 'Angle'),
      socket('scale', 'Scale'),
    ],
    [field('pose', 'Pad', 'text', '')],
    'Move3d'
  ),
  gizmoLinear: spec(
    'Input',
    'Linear Gizmo',
    'Slide the handle on the stage canvas to set a value between Min and Max.',
    [number('value', 'Value', 50), number('min', 'Min', 0), number('max', 'Max', 100)],
    [socket('value', 'Value')],
    [field('pose', 'Slide', 'text', '')],
    'MoveHorizontal'
  ),
  ...surfaceNodes,
  ...shaderNodes,
  ...fieldNodes,
  ...mediaNodes,
  ...rigNodes,
  ...drawingNodes,
  groupInput: spec(
    'Custom',
    'Group Input',
    'The inputs of this group. Drag an input to the empty socket to expose it.',
    [],
    [],
    [],
    'ArrowRightToLine'
  ),
  groupOutput: spec(
    'Custom',
    'Group Output',
    'The outputs of this group. Drag an output to the empty socket to expose it.',
    [],
    [],
    [],
    'ArrowUpRight'
  ),
  component: spec(
    'Custom',
    'Custom node',
    'Linked project definition. Edit the network or make this instance unique.',
    [],
    [],
    [],
    'Component'
  ),
  assetInput: spec(
    'Input',
    'Node Asset Properties',
    'Every property of this node asset, as one socket per property. Values come from each linked instance.',
    [],
    [],
    [],
    'PackageOpen'
  ),
  assetOutput: spec(
    'Output',
    'Node Asset Output',
    'Publish the processed layer, image or audio. Wire the result onward, or leave it terminal to render it.',
    [
      { ...socket('image', 'Image', 'image'), optional: true },
      { ...socket('audio', 'Audio', 'audio'), optional: true },
      { ...socket('layer', 'Layer', 'layer'), optional: true },
    ],
    [socket('image', 'Image', 'image'), socket('audio', 'Audio', 'audio'), socket('layer', 'Layer', 'layer')],
    [],
    'SquareArrowOutUpRight'
  ),
  relay: spec(
    'Flow & Time',
    'Reroute',
    'Pass the incoming socket through unchanged. Insert from a cable to inherit its type.',
    [socket('in', 'In')],
    [socket('out', 'Out')],
    [],
    'Cable'
  ),
};
export type NodeKind = keyof typeof catalog;
/**
 * Divider/accordion sections for the busiest regular nodes whose specs are
 * authored elsewhere: consecutive ports sharing a section render under one
 * collapsible header on the card, and grouped under that header in the
 * inspector. Metadata only — values, wiring and evaluation are unchanged.
 */
const sectionGroups: Partial<Record<NodeKind, [string, string[]][]>> = {
  transform3D: [
    ['Source', ['space']],
    ['Position', ['position', 'x', 'y', 'z']],
    ['Rotation', ['rx', 'ry', 'rot']],
    ['Scale', ['sx', 'sy', 'sz']],
    ['Pivot', ['ax', 'ay', 'az']],
  ],
  camera3D: [
    ['Position', ['position', 'x', 'y', 'z']],
    ['Lens', ['lens', 'zoom']],
    ['Aim', ['target', 'tx3', 'ty3', 'tz3']],
    ['Rotation', ['rx', 'ry', 'rot']],
  ],
  orbitCam3D: [
    ['Orbit', ['time', 'radius', 'height', 'angle', 'speed']],
    ['Lens', ['lens']],
    ['Aim', ['target', 'tx3', 'ty3', 'tz3']],
    ['Focus', ['dof']],
  ],
  light3D: [
    ['Light', ['color', 'power3']],
    ['Position', ['position', 'x', 'y', 'z']],
    ['Reach', ['range3', 'spot3']],
    ['Aim', ['target', 'tx3', 'ty3', 'tz3']],
  ],
  effector3D: [
    ['Position', ['position', 'x', 'y', 'z']],
    ['Reach', ['radius']],
    ['Move', ['dx', 'dy', 'dz']],
    ['Effect', ['scale', 'turn', 'influence']],
  ],
  animate3D: [
    ['Timing', ['time', 'speed', 'phase', 'step']],
    ['Motion', ['position', 'x', 'y', 'z', 'spin', 'scale', 'stagger']],
  ],
  rack3D: [
    ['Source', ['space']],
    ['Timeline', ['frame', 'first', 'last', 'progress']],
    ['Focus', ['a', 'b']],
    ['Blur', ['near', 'far', 'dof']],
  ],
  rail3D: [
    ['Path', ['geometry']],
    ['Travel', ['time', 'speed', 'progress']],
    ['Position', ['position', 'x', 'y', 'z']],
    ['Aim', ['target', 'tx3', 'ty3', 'tz3']],
    ['Lens', ['lens']],
  ],
  particles: [
    ['Source', ['force', 'geometry', 'layer', 'collider']],
    ['Time', ['time']],
    ['Emission', ['count', 'life', 'angle', 'spread', 'speed', 'gravity']],
    ['Body', ['radius']],
  ],
  cloth: [
    ['Source', ['geometry', 'layer', 'image', 'collider', 'force']],
    ['Time', ['time']],
    ['Mesh', ['columns', 'rows', 'iterations', 'shear']],
    ['Tearing', ['strength', 'stiffness']],
    ['Forces', ['gravity', 'damping']],
  ],
  rigid: [
    ['Source', ['force', 'geometry', 'layer', 'collider']],
    ['Time', ['time']],
    ['Motion', ['position', 'x', 'y', 'vx', 'vy']],
    ['Body', ['gravity', 'mass', 'radius']],
  ],
  cloud: [
    ['Source', ['geometry', 'layer', 'collider']],
    ['Time', ['time']],
    ['Volume', ['width', 'height', 'depth']],
    ['Density', ['density', 'cover', 'rate']],
    ['Grid', ['seed', 'detail']],
  ],
  layerEffect: [
    ['Source', ['image']],
    ['Strength', ['amount', 'mix']],
    ['Color', ['color']],
    ['Pattern', ['direction', 'softness', 'frequency', 'period', 'phase']],
    ['Shape', ['radius', 'position', 'centerX', 'centerY', 'axisY']],
  ],
  geometryOut: [
    ['Source', ['geometry']],
    ['Fill', ['color', 'fillOpacity']],
    ['Stroke', ['stroke', 'width', 'strokeOpacity']],
    ['Finish', ['opacity', 'miter', 'dash', 'gap', 'dashOffset']],
  ],
  paint: [
    ['Source', ['geometry']],
    ['Fill', ['color', 'fillOpacity']],
    ['Stroke', ['stroke', 'width', 'strokeOpacity']],
    ['Finish', ['opacity', 'miter', 'dash', 'gap', 'dashOffset']],
  ],
  materialStyle: [
    ['Source', ['image']],
    ['Surface', ['normal', 'bump']],
    ['Shading', ['rough', 'metal', 'shine', 'rim', 'rimColor', 'shadow', 'bands', 'glow']],
  ],
  rope: [
    ['Source', ['force', 'geometry', 'layer', 'collider']],
    ['Time', ['time']],
    ['Chain', ['length', 'count', 'angle']],
    ['Forces', ['gravity', 'damping']],
  ],
  softBody: [
    ['Source', ['force', 'geometry', 'layer', 'collider']],
    ['Time', ['time']],
    ['Start', ['position', 'x', 'y']],
    ['Body', ['radius', 'stiffness']],
    ['Forces', ['gravity', 'damping']],
  ],
  collider: [
    ['Source', ['force', 'geometry', 'layer']],
    ['Place', ['position', 'x', 'y']],
    ['Size', ['width', 'height']],
    ['Bounce', ['bounce', 'friction']],
  ],
  inflow: [
    ['Source', ['fluid', 'geometry', 'layer', 'collider']],
    ['Nozzle', ['position', 'x', 'y', 'radius']],
    ['Jet', ['vx', 'vy', 'rate']],
  ],
  fluidSolver: [
    ['Source', ['fluid', 'collider']],
    ['Time', ['speed', 'duration']],
    ['Flow', ['viscosity', 'decay', 'swirl', 'pressure']],
  ],
  ocean: [
    ['Surface', ['width', 'depth']],
    ['Waves', ['amplitude', 'length', 'speed', 'chop']],
  ],
  foam: [
    ['Source', ['geometry', 'layer']],
    ['Foam', ['count', 'radius', 'rise', 'speed', 'seed']],
  ],
  volumeTransform: [
    ['Position', ['position', 'x', 'y', 'z']],
    ['Rotation', ['rx', 'ry', 'rz']],
  ],
  materialMaps: [
    ['Maps', ['base', 'alpha', 'normal', 'height', 'rough', 'metal', 'ao', 'emit']],
  ],
  surfaceLamp: [
    ['Position', ['position', 'x', 'y']],
    ['Light', ['power', 'angle', 'height']],
    ['Falloff', ['radius', 'decay']],
  ],
  object3D: [
    ['Size', ['wide3', 'high3', 'deep3']],
    ['Position', ['position', 'x', 'y', 'z']],
  ],
  handheld3D: [
    ['Drift', ['rate', 'pan', 'turn', 'roll']],
  ],
  world3D: [
    ['Sky', ['color', 'ground', 'ambient3', 'skyAngle']],
    ['Atmosphere', ['fog3', 'reflect3']],
    ['Finish', ['bloom3', 'exposure3']],
  ],
  rigLink2: [
    ['Start', ['position', 'x', 'y']],
    ['End', ['end', 'endX', 'endY']],
  ],
  checkerMap: [
    ['Coordinates', ['u', 'v']],
    ['Pattern', ['cells', 'soft', 'angle']],
  ],
  gradientMap: [
    ['Coordinates', ['u', 'v']],
    ['Gradient', ['position', 'x', 'y', 'angle', 'soft']],
  ],
  stripesMap: [
    ['Coordinates', ['u', 'v']],
    ['Bands', ['width', 'angle', 'soft']],
  ],
  noiseMap: [
    ['Coordinates', ['u', 'v']],
    ['Noise', ['scale', 'detail', 'seed']],
  ],
  brickMap: [
    ['Coordinates', ['u', 'v']],
    ['Brickwork', ['rows', 'mortar']],
  ],
  dotsMap: [
    ['Coordinates', ['u', 'v']],
    ['Dots', ['cells', 'seed']],
  ],
  marbleMap: [
    ['Coordinates', ['u', 'v']],
    ['Marble', ['scale', 'turbulence', 'seed']],
  ],
  voronoiMap: [
    ['Coordinates', ['u', 'v']],
    ['Cells', ['cells', 'seed', 'edge']],
  ],
  gradeMap: [
    ['Levels', ['low', 'high', 'gamma', 'contrast', 'gain']],
  ],
  orbit: [
    ['Orbit', ['time', 'radius', 'frequency', 'phase']],
    ['Centre', ['position', 'x', 'y']],
  ],
  grade3D: [
    ['Grade', ['contrast3', 'saturation3', 'warmth3']],
    ['Finish', ['vignette3', 'exposure3', 'bloom3']],
  ],
  render3D: [
    ['Source', ['space', 'camera', 'lights', 'world']],
    ['Frame', ['cameraFrom', 'cameraThrough']],
  ],
  control3D: [
    ['Position', ['position', 'x', 'y', 'z']],
    ['Rotation', ['rx', 'ry', 'rot']],
  ],
  chain3D: [
    ['Parts', ['upper', 'lower']],
    ['Position', ['position', 'x', 'y', 'z']],
    ['Lengths', ['a', 'b', 'bend']],
  ],
  fk3D: [
    ['Pose', ['rx', 'ry', 'rot']],
    ['Offset', ['position', 'x', 'y', 'z']],
  ],
  clip3D: [
    ['Timing', ['time', 'clipRate', 'clipOffset']],
    ['Clips', ['a', 'b', 'clipBlend']],
  ],
  instance3D: [
    ['Copies', ['count']],
    ['Step', ['position', 'x', 'y', 'z']],
    ['Turn & Scale', ['angle', 'scale']],
  ],
  grid3D: [
    ['Counts', ['nx', 'ny', 'nz']],
    ['Spacing', ['dx', 'dy', 'dz']],
  ],
  scatter3D: [
    ['Placement', ['count', 'seed', 'w', 'h', 'd']],
    ['Variation', ['jitter', 'turn']],
  ],
  gradient3D: [
    ['Gradient', ['start', 'end', 'bands', 'shift']],
    ['Finish', ['glow', 'seed']],
  ],
  sampleForce: [
    ['Source', ['force']],
    ['Point', ['time', 'position', 'x', 'y']],
    ['Velocity', ['vx', 'vy']],
  ],
  fluidObstacle: [
    ['Source', ['fluid', 'geometry', 'layer']],
    ['Centre', ['position', 'x', 'y']],
    ['Size', ['width', 'height']],
  ],
  splash: [
    ['Time', ['time']],
    ['Emission', ['count', 'speed', 'duration', 'radius', 'seed']],
    ['Gravity', ['gravity']],
  ],
  drawCanvas: [
    ['Stroke', ['stroke']],
    ['Canvas', ['strokes', 'width', 'height']],
    ['Style', ['weight', 'opacity', 'smooth', 'closed']],
  ],
  array: [
    ['Array', ['count', 'step', 'x', 'y']],
    ['Transform', ['rotation', 'scale']],
  ],
  moveImage: [
    ['Placement', ['position', 'x', 'y', 'rotation', 'scale']],
    ['Finish', ['opacity']],
  ],
  vectorField: [
    ['A', ['x', 'y', 'z']],
    ['B', ['bx', 'by', 'bz']],
    ['Scale', ['scale']],
  ],
  noiseField: [
    ['Position', ['x', 'y', 'z', 'w']],
    ['Noise', ['scale', 'detail', 'rough', 'seed']],
  ],
  mappingField: [
    ['Map', ['u', 'v']],
    ['Transform', ['sx', 'sy', 'angle', 'tx', 'ty']],
  ],
  objectField: [
    ['Source', ['space', 'selection']],
    ['Fields', ['x', 'y', 'z', 'roll', 'size']],
  ],
  vertexField: [
    ['Source', ['space', 'selection']],
    ['Fields', ['x', 'y', 'z', 'normal']],
    ['Amount', ['factor']],
  ],
  rampMap: [
    ['Ramp', ['field', 'low', 'mid', 'high']],
    ['Range', ['start', 'stop', 'end', 'alpha', 'resolution']],
  ],
  textureFill: [
    ['Source', ['geometry', 'image']],
    ['Colours', ['a', 'b']],
    ['Placement', ['scale', 'rotation', 'offsetU', 'offsetV']],
  ],
  avFlanger: [
    ['Input', ['audio']],
    ['Motion', ['rate', 'depth', 'time']],
    ['Feedback', ['feedback', 'spread', 'mix']],
  ],
  avPhaser: [
    ['Input', ['audio']],
    ['Motion', ['rate', 'hz', 'stages']],
    ['Feedback', ['feedback', 'spread', 'mix']],
  ],
  avRays: [
    ['Source', ['image']],
    ['Effect', ['intensity', 'reach', 'bright', 'mix']],
    ['Centre', ['position', 'lightX', 'lightY']],
  ],
  avFlare: [
    ['Source', ['image']],
    ['Glow', ['intensity', 'bloom', 'tintHue', 'ghosts', 'mix']],
    ['Centre', ['position', 'lightX', 'lightY']],
  ],
  avInnerShadow: [
    ['Source', ['image']],
    ['Shadow', ['opacity', 'distance', 'angle', 'feather', 'spread', 'mix']],
    ['Ink', ['inkHue', 'inkSat', 'inkLight']],
  ],
  avInk: [
    ['Source', ['image']],
    ['Ink', ['amount', 'weight', 'sensitivity', 'mix']],
    ['Colour', ['inkHue', 'inkSat', 'inkLight']],
  ],
  avKaleidoscope: [
    ['Source', ['image']],
    ['Pattern', ['sectors', 'rotate', 'zoom', 'mix']],
    ['Centre', ['position', 'centerX', 'centerY']],
  ],
  avGlitch: [
    ['Source', ['image']],
    ['Effect', ['amount', 'bands', 'chance', 'split', 'mix']],
    ['Timing', ['seed', 'hold']],
  ],
  rigMagnet2: [
    ['Rig', ['rig', 'joint']],
    ['Magnet', ['position', 'x', 'y', 'depth', 'follow', 'priority', 'gain']],
    ['Offset', ['dx', 'dy']],
  ],
  rigMesh2: [
    ['Source', ['rig', 'geometry', 'image']],
    ['Mesh', ['w', 'h', 'steps', 'volume']],
  ],
  rigWeight2: [
    ['Rig', ['rig', 'joint']],
    ['Weight', ['position', 'x', 'y', 'radius', 'gain', 'replace']],
  ],
  avTwirl: [
    ['Source', ['image']],
    ['Effect', ['twist', 'size', 'mix']],
    ['Centre', ['position', 'centerX', 'centerY']],
  ],
  avBulge: [
    ['Source', ['image']],
    ['Effect', ['strength', 'size', 'mix']],
    ['Centre', ['position', 'centerX', 'centerY']],
  ],
  avZoomBlur: [
    ['Source', ['image']],
    ['Effect', ['amount', 'mix']],
    ['Centre', ['position', 'centerX', 'centerY']],
  ],
  avRadialSmear: [
    ['Source', ['image']],
    ['Effect', ['length', 'trailOpacity', 'mix']],
    ['Centre', ['position', 'centerX', 'centerY']],
  ],
};
for (const [kind, groups] of Object.entries(sectionGroups)) {
  const target = (catalog as Partial<Record<NodeKind, NodeSpec>>)[kind as NodeKind];
  if (!target) continue;
  const byId = new Map(groups.flatMap(([name, ids]) => ids.map((id) => [id, name] as const)));
  target.inputs = target.inputs.map((port) =>
    byId.has(port.id) ? { ...port, section: byId.get(port.id) } : port
  );
}
const controlSectionGroups: Partial<Record<NodeKind, [string, string[]][]>> = {
  geometryOut: [
    ['Paint order', ['style', 'rule', 'order', 'open']],
    ['Caps & joins', ['cap', 'join']],
  ],
  paint: [
    ['Paint order', ['style', 'rule', 'order', 'open']],
    ['Caps & joins', ['cap', 'join']],
  ],
};
for (const [kind, groups] of Object.entries(controlSectionGroups)) {
  const target = (catalog as Partial<Record<NodeKind, NodeSpec>>)[kind as NodeKind];
  if (!target) continue;
  const byId = new Map(groups.flatMap(([name, ids]) => ids.map((id) => [id, name] as const)));
  target.controls = target.controls.map((control) =>
    byId.has(control.id) ? { ...control, section: byId.get(control.id) } : control
  );
}

/** Second hierarchy level inside Add Node categories (rendered as subheads). */
export const nodeSubcategory: Partial<Record<NodeKind, string>> = {
  drawCanvas: 'Sketch',
  curveGraph: 'Sketch',
  pointFromStrokes: 'Sketch',
  tableCell: 'Drawing Tools',
  constBool: 'Constants',
  constCollection: 'Constants',
  constLayer: 'Constants',
  constColor: 'Constants',
  constImage: 'Constants',
  constVector: 'Constants',
  constMaterial: 'Constants',
  constObject: 'Constants',
  constRotation: 'Constants',
  constString: 'Constants',
  gizmoXY: 'Gizmo',
  gizmoXYZ: 'Gizmo',
  gizmoDial: 'Gizmo',
  gizmoTransform: 'Gizmo',
  gizmoLinear: 'Gizmo',
  math: 'Arithmetic',
  map: 'Range & Remap',
  mix: 'Range & Remap',
  clamp: 'Range & Remap',
  random: 'Random & Noise',
  noise: 'Random & Noise',
  distance: 'Angles & Vectors',
  vecMath: 'Vectors',
  vec3Math: 'Vectors',
  angleMath: 'Angles & Vectors',
  ease: 'Curves',
  sCurve: 'Curves',
  quantize: 'Range & Remap',
  wrapValue: 'Range & Remap',
  stepRamp: 'Range & Remap',
  hash: 'Random & Noise',
  trigonometry: 'Angles & Vectors',
  exponential: 'Arithmetic',
  bitwise: 'Arithmetic',
  gaussian: 'Curves',
  deadZone: 'Range & Remap',
  remainder: 'Arithmetic',
  combineValues: 'Arithmetic',
  bundleIn: 'Bundles',
  bundleOut: 'Bundles',
  closureIn: 'Zones',
  closureOut: 'Zones',
  closureEval: 'Zones',
  repeatIn: 'Zones',
  repeatOut: 'Zones',
  forEachIn: 'Zones',
  forEachOut: 'Zones',
  ellipse: 'Create',
  polygon: 'Create',
  rectangle: 'Create',
  spiral: 'Create',
  line: 'Create',
  layerPath: 'Measure',
  transform: 'Transform & Combine',
  array: 'Arrays',
  arrayPolar: 'Arrays',
  arrayGrid: 'Arrays',
  arrayPath: 'Arrays',
  join: 'Transform & Combine',
  sample: 'Measure',
  pointsOfGeometry: 'Measure',
  geometryProperties: 'Style',
  paint: 'Style',
  instancesOnPoints: 'Instances',
  instancesOnFaces: 'Instances',
  geometryToMesh: 'Transform & Combine',
  rotatePaths: 'Transform',
  shearPaths: 'Transform',
  flipPaths: 'Transform',
  offsetPaths: 'Transform',
  roundCorners: 'Refine',
  dashSplit: 'Refine',
  hatchFill: 'Fill',
  scatterInside: 'Fill',
  arraySpiral: 'Arrays',
  arrayScatter: 'Arrays',
  arcGeo: 'Create',
  ringGeo: 'Create',
  blobGeo: 'Create',
  gridGeo: 'Create',
  areaOf: 'Measure',
  boundsOf: 'Measure',
  toBoolean: 'Logic',
  toValue: 'Logic',
  angleUnit: 'Units',
  lengthUnit: 'Units',
  percentRatio: 'Units',
  frameSeconds: 'Units',
  colorGray: 'Color',
  grayColor: 'Color',
  hsvSplit: 'Color',
  hsvCombine: 'Color',
  gradientColor: 'Color',
  vec2Split: 'Vectors',
  vec2Combine: 'Vectors',
  vec3Split: 'Vectors',
  vec3Combine: 'Vectors',
  textNumber: 'Text & Lists',
  textJoin: 'Text & Lists',
  listText: 'Text & Lists',
  textList: 'Text & Lists',
  enumText: 'Text & Lists',
  textCase: 'Text & Lists',
  numberText: 'Text & Lists',
  boolText: 'Text & Lists',
  colorText: 'Color',
  textColor: 'Color',
  vecText: 'Vectors',
  textVec: 'Vectors',
  polarCombine: 'Vectors',
  timecodeText: 'Text & Lists',
  listItem: 'Text & Lists',
  ifColor: 'Switches',
  ifText: 'Switches',
  ifGeometry: 'Switches',
  multiSwitch: 'Switches',
  loopBack: 'Loops & State',
  accumulate: 'Loops & State',
  gatedAccumulate: 'Loops & State',
  holdValue: 'Loops & State',
  toggle: 'Loops & State',
  edgeDetect: 'Loops & State',
  sineField: 'Generators',
  falloffField: 'Generators',
  spiralField: 'Generators',
  gradientField: 'Generators',
  warpField: 'Generators',
  collectLayers: 'Layers',
  firstLayer: 'Layers',
  pbrSurface: 'Surfaces',
  mixSurface: 'Surfaces',
  surfaceOut: 'Surfaces',
  textureFill: 'Textures',
  materialMaps: 'Vector Material',
  materialUV: 'Vector Material',
  materialStyle: 'Vector Material',
  surfaceLamp: 'Surfaces',
  libraryMap: 'Textures',
  imageMap: 'Textures',
  separateMap: 'Textures',
  layerMap: 'Textures',
  gradeMap: 'Textures',
  checkerMap: 'Textures',
  gradientMap: 'Textures',
  stripesMap: 'Textures',
  noiseMap: 'Textures',
  voronoiMap: 'Textures',
  brickMap: 'Textures',
  rampMap: 'Textures',
  packMap: 'Textures',
  monoMap: 'Textures',
  normalMap: 'Textures',
  dotsMap: 'Textures',
  marbleMap: 'Textures',
  materialWarp: 'Vector Material',
  materialReceive: 'Vector Material',
  materialMask: 'Vector Material',
  materialBlend: 'Vector Material',
  // Former Logic / Time kinds inside the merged Math and Flow & Time categories.
  compare: 'Logic',
  boolean: 'Logic',
  between: 'Logic',
  time: 'Time',
  work: 'Time',
  wave: 'Time',
  remap: 'Time',
  beat: 'Time',
  marker: 'Time',
  switch: 'Switches',
  gate: 'Switches',
  imageSwitch: 'Switches',
  sequence: 'Loops & State',
  repeat: 'Loops & State',
  hold: 'Loops & State',
  relay: 'Loops & State',
  // Former Physics kinds defined inline in the master catalog.
  spring: 'Physics',
  gravity: 'Physics',
  bounce: 'Physics',
  orbit: 'Physics',
  pendulum: 'Physics',
  // First-wave vector FX and 3D instance generators.
  twist: 'Effects',
  bend: 'Effects',
  taper: 'Effects',
  waveFx: 'Effects',
  noiseDisplace: 'Effects',
  jitter: 'Effects',
  mirror: 'Effects',
  scalePaths: 'Effects',
  smoothPath: 'Effects',
  simplifyPath: 'Effects',
  resamplePath: 'Effects',
  slicePathFx: 'Effects',
  reversePath: 'Effects',
  outlineScale: 'Effects',
  instance3D: 'Instances',
  grid3D: 'Instances',
  radial3D: 'Instances',
  scatter3D: 'Instances',
  path3D: 'Instances',
  sphere3D: 'Instances',
  gradient3D: 'Instances',
  effector3D: 'Instances',
  reveal3D: 'Instances',
  animate3D: 'Instances',
  // Former Color / Video kinds inside Video & Image.
  color: 'Color',
  combine: 'Color',
  split: 'Color',
  mixColor: 'Color',
  composite: 'Video',
  filter: 'Video',
  moveImage: 'Video',
  videoTime: 'Video',
  // Former Audio kinds defined inline.
  volume: 'Audio',
  mixer: 'Audio',
  envelope: 'Audio',
  tone: 'Audio',
  // 3D rig kinds inside the merged Rig category.
  control3D: '3D Rig',
  parent3D: '3D Rig',
  constrain3D: '3D Rig',
  chain3D: '3D Rig',
  ik3D: '3D Rig',
  fk3D: '3D Rig',
  pose3D: '3D Rig',
  clip3D: '3D Rig',
  readBone: '3D Rig',
  writeBone: '3D Rig',
  // Reel media kinds (former Video FX / Audio FX categories).
  clipInput: 'Video FX',
  avKey: 'Video FX',
  avGrade: 'Video FX',
  avTone: 'Video FX',
  avGrain: 'Video FX',
  avSplit: 'Video FX',
  avPoster: 'Video FX',
  avCrop: 'Video FX',
  avTint: 'Video FX',
  avInvert: 'Video FX',
  avSepia: 'Video FX',
  avHueShift: 'Video FX',
  avThreshold: 'Video FX',
  avPixelate: 'Video FX',
  avVignette: 'Video FX',
  avEmboss: 'Video FX',
  avSoften: 'Video FX',
  avChromaSplit: 'Video FX',
  avMirror: 'Video FX',
  avSketch: 'Video FX',
  avFade: 'Video FX',
  avSolarize: 'Video FX',
  avDirectionalBlur: 'Video FX',
  avZoomBlur: 'Video FX',
  avGaussianBlur: 'Video FX',
  avFrostGlass: 'Video FX',
  avSharpen: 'Video FX',
  avRays: 'Video FX',
  avFlare: 'Video FX',
  avOutline: 'Video FX',
  avInnerShadow: 'Video FX',
  avBevel: 'Video FX',
  avHalftone: 'Video FX',
  avInk: 'Video FX',
  avTwirl: 'Video FX',
  avBulge: 'Video FX',
  avKaleidoscope: 'Video FX',
  avScanlines: 'Video FX',
  avGlitch: 'Video FX',
  avBackdropBlur: 'Video FX',
  avBackdropSoften: 'Video FX',
  avGlassPane: 'Video FX',
  avBackdropTint: 'Video FX',
  avBackdropPixel: 'Video FX',
  avBackdropMono: 'Video FX',
  avBackdropWave: 'Video FX',
  avBackdropSharpen: 'Video FX',
  clipBands: 'Audio FX',
  avEQ: 'Audio FX',
  avHigh: 'Audio FX',
  avLow: 'Audio FX',
  avCompressor: 'Audio FX',
  avGate: 'Audio FX',
  avDelay: 'Audio FX',
  avEcho: 'Audio FX',
  avReverb: 'Audio FX',
  avDrive: 'Audio FX',
  avWidth: 'Audio FX',
  avLimit: 'Audio FX',
  avDeEsser: 'Audio FX',
  avHum: 'Audio FX',
  avDenoise: 'Audio FX',
  avPresence: 'Audio FX',
  avChorus: 'Audio FX',
  avFlanger: 'Audio FX',
  avPhaser: 'Audio FX',
  avTremolo: 'Audio FX',
  avPan: 'Audio FX',
  avPitch: 'Audio FX',
  avCrush: 'Audio FX',
  avRing: 'Audio FX',
  avOverdrive: 'Audio FX',
};
export const isBoundary = (n: GraphNode) => n.kind === 'groupInput' || n.kind === 'groupOutput';
export const nodeKinds: NodeKind[] = (Object.keys(catalog) as NodeKind[]).filter(
  (k) =>
    k !== 'component' &&
    k !== 'groupInput' &&
    k !== 'groupOutput' &&
    k !== 'assetInput' &&
    k !== 'assetOutput' &&
    !catalog[k].hidden
);
export const MAX_DYNAMIC_INPUTS = 12;
/** Nodes whose repeated inputs can grow at runtime. `at` is how many base
 * copy-ports precede the generated extras, so trailing parameters (Factor)
 * stay last. Extras are generated as in5/'Input 5', in6/'Input 6', … from the
 * node's `dyn` count, keeping links and validation declarative. */
export interface DynamicInputs {
  type: PortType;
  at: number;
  /** Generate extra outputs instead of inputs (Bundle Output). */
  outputs?: boolean;
}
export const dynamicInputs: Partial<Record<NodeKind, DynamicInputs>> = {
  join: { type: 'geometry', at: 2 },
  merge3D: { type: 'space', at: 4 },
  mixer: { type: 'audio', at: 2 },
  composite: { type: 'image', at: 2 },
  textJoin: { type: 'text', at: 2 },
  combineValues: { type: 'value', at: 4 },
  bundleIn: { type: 'any', at: 0 },
  bundleOut: { type: 'any', at: 0, outputs: true },
  closureIn: { type: 'any', at: 0, outputs: true },
  closureOut: { type: 'any', at: 0 },
  repeatIn: { type: 'any', at: 2 },
};
export const dynamicExtraId = (meta: DynamicInputs, i: number) =>
  meta.outputs ? `out${meta.at + i + 1}` : `in${meta.at + i + 1}`;
/** Shown for kinds this build does not know (e.g. a project saved by a newer
 * version or a removed plugin node). The node and its settings stay in the
 * document; evaluation warns instead of crashing (plan 3). */
export const unknownNodeSpec: NodeSpec = spec(
  'Custom',
  'Unknown Node',
  'This node kind is not available in this version of Alpha0. Its settings are preserved; reconnect or remove it to silence this warning.',
  [socket('value', 'Value')],
  [socket('value', 'Result')],
  [],
  'CircleHelp'
);
const dynExtraCount = (n: GraphNode) =>
  Math.max(0, Math.min(MAX_DYNAMIC_INPUTS, Math.floor(n.dyn ?? 0) || 0));
const zoneResultCount = (n: GraphNode) => {
  const r = Number(n.values.results);
  return Math.max(0, Math.min(MAX_DYNAMIC_INPUTS, Number.isFinite(r) ? Math.round(r) : 1));
};
const payloadType = (n: GraphNode): PortType => {
  const p = String(n.values.payload ?? 'Geometry').toLowerCase();
  return p === 'image' ? 'image' : p === 'volume' ? 'volume' : p === 'fluid' ? 'fluid' : p === 'field' ? 'field' : 'geometry';
};
const payloadTitle = (t: PortType) =>
  t === 'geometry' ? 'Geometry' : t === 'image' ? 'Image' : t === 'volume' ? 'Volume' : t === 'fluid' ? 'Fluid' : 'Field';
/** Parameter ports shared by encapsule inputs: two base inputs plus dyn extras. */
const zoneParamPorts = (n: GraphNode, kind: 'closureIn' | 'repeatIn') => {
  const meta = dynamicInputs[kind]!;
  const params = 2 + dynExtraCount(n);
  return Array.from({ length: params }, (_, i) =>
    i < 2
      ? socket(`in${i + 1}`, `Input ${i + 1}`, 'any')
      : socket(
          dynamicExtraId(meta, i - 2),
          n.dynTitles?.[i - 2] ?? `Input ${i + 1}`,
          n.dynTypes?.[i - 2] ?? 'any',
          n.dynShapes?.[i - 2]
        )
  );
};
const zoneEchoPorts = (params: Port[]) => params.map((p, i) => socket(`echo${i + 1}`, p.title, p.type, p.shape));
const zoneHeight = int('zoneH', 'Height', 260);
function closureInSpec(n: GraphNode): NodeSpec {
  // Outputs only, starting empty: enclosed nodes read the closure's
  // parameters from these sockets (grown from the open dotted socket or
  // by dragging a member input onto this card). They become inputs on
  // Evaluate Closure.
  return {
    ...catalog.closureIn,
    inputs: [zoneHeight],
    outputs: Array.from({ length: dynExtraCount(n) }, (_, i) =>
      socket(
        `out${i + 1}`,
        n.dynTitles?.[i] ?? `Input ${i + 1}`,
        n.dynTypes?.[i] ?? 'any',
        n.dynShapes?.[i]
      )
    ),
    controls: [field('name', 'Closure name', 'text')],
  };
}
function closureOutSpec(n: GraphNode): NodeSpec {
  // Inputs only, starting empty: enclosed nodes feed results into these
  // sockets (grown from the open dotted socket or by dragging a member
  // output onto this card). They become outputs on Evaluate Closure.
  return {
    ...catalog.closureOut,
    inputs: Array.from({ length: dynExtraCount(n) }, (_, i) =>
      socket(
        `in${i + 1}`,
        n.dynTitles?.[i] ?? `Result ${i + 1}`,
        n.dynTypes?.[i] ?? 'any',
        n.dynShapes?.[i]
      )
    ),
    outputs: [],
    controls: [],
  };
}
const evalResultCount = (n: GraphNode) => {
  const r = Number(n.values.results);
  return Math.max(0, Math.min(MAX_DYNAMIC_INPUTS, Number.isFinite(r) ? Math.round(r) : 0));
};
function closureEvalSpec(n: GraphNode): NodeSpec {
  // Sockets mirror the selected closure (synced into dyn/results by
  // syncClosureEvals): inputs are the closure's parameters, outputs its
  // results, all of any type.
  const base = catalog.closureEval;
  return {
    ...base,
    inputs: Array.from({ length: dynExtraCount(n) }, (_, i) =>
      socket(
        `in${i + 1}`,
        n.dynTitles?.[i] ?? `Input ${i + 1}`,
        n.dynTypes?.[i] ?? 'any',
        n.dynShapes?.[i]
      )
    ),
    outputs: Array.from({ length: evalResultCount(n) }, (_, i) =>
      socket(
        `res${i + 1}`,
        n.resTitles?.[i] ?? `Result ${i + 1}`,
        n.resTypes?.[i] ?? 'any',
        n.resShapes?.[i]
      )
    ),
    controls: [field('closureId', 'Closure', 'text')],
  };
}
function repeatInSpec(n: GraphNode): NodeSpec {
  const pt = payloadType(n),
    params = zoneParamPorts(n, 'repeatIn');
  return {
    ...catalog.repeatIn,
    inputs: [
      int('count', 'Iterations', 3),
      ...params,
      socket('main', payloadTitle(pt), pt),
      zoneHeight,
    ],
    outputs: [
      ...zoneEchoPorts(params),
      socket('main', payloadTitle(pt), pt),
      socket('iteration', 'Iteration'),
    ],
  };
}
function repeatOutSpec(n: GraphNode): NodeSpec {
  const pt = payloadType(n),
    results = zoneResultCount(n);
  return {
    ...catalog.repeatOut,
    inputs: [
      int('results', 'Results', 1),
      ...Array.from({ length: results }, (_, i) => socket(`to${i + 1}`, `Result ${i + 1}`, 'any')),
      socket('main', payloadTitle(pt), pt),
    ],
    outputs: [
      ...Array.from({ length: results }, (_, i) => socket(`res${i + 1}`, `Result ${i + 1}`, 'any')),
      socket('main', payloadTitle(pt), pt),
    ],
  };
}
function forEachInSpec(n: GraphNode): NodeSpec {
  const pt = payloadType(n);
  return {
    ...catalog.forEachIn,
    inputs: [
      socket('main', payloadTitle(pt), pt),
      socket('selection', 'Selection', 'boolean'),
      zoneHeight,
    ],
    outputs: [
      socket('index', 'Index'),
      socket('element', 'Element', pt === 'geometry' ? 'vec3' : pt),
      socket('main', payloadTitle(pt), pt),
    ],
  };
}
function forEachOutSpec(n: GraphNode): NodeSpec {
  const pt = payloadType(n);
  return {
    ...catalog.forEachOut,
    inputs: [socket('generated', 'Generated', pt)],
    outputs: [socket('main', payloadTitle(pt), pt)],
  };
}
/** The inputs the selected operation actually reads, per kind, or null
 * when every input is always live. Sockets outside the set are not part
 * of the spec: no widget on the card, no drop target. Their stored
 * values and keyframes survive (validation still knows the ports);
 * syncOperationInputs prunes wires into them. */
export function operationVisibleInputs(n: GraphNode): string[] | null {
  const op = (fallback: string) => String(n.values.op ?? fallback);
  switch (n.kind) {
    case 'math':
      return ['Add', 'Subtract', 'Multiply', 'Divide', 'Power', 'Modulo', 'Minimum', 'Maximum', 'Atan2'].includes(
        op('Add')
      )
        ? ['a', 'b']
        : ['a'];
    case 'boolean':
      return op('AND') === 'NOT' ? ['a'] : ['a', 'b'];
    case 'trigonometry':
      return op('Sin') === 'Atan2' ? ['a', 'b'] : ['a'];
    case 'exponential':
      return op('Power') === 'Power' || op('Power') === 'Nth root' ? ['a', 'b'] : ['a'];
    case 'angleMath': {
      const o = op('Shortest difference');
      return o === 'Lerp shortest'
        ? ['a', 'b', 'factor']
        : o === 'Wrap to ±180' || o === 'Wrap to 0–360'
          ? ['a']
          : ['a', 'b'];
    }
    case 'vecMath': {
      const o = op('Add');
      return o === 'Scale A'
        ? ['a', 'scale']
        : o === 'Length' || o === 'Angle' || o === 'Normalize'
          ? ['a']
          : o === 'Lerp'
            ? ['a', 'b', 'scale']
            : ['a', 'b'];
    }
    case 'vec3Math': {
      const o = op('Add');
      return o === 'Scale A' ? ['a', 'scale'] : o === 'Length' || o === 'Normalize' ? ['a'] : ['a', 'b'];
    }
    case 'ease':
      // No curve reads Power (the evaluator voids it).
      return ['value'];
    case 'calcField': {
      const o = op('Add');
      if (o === 'Multiply add' || o === 'Smooth min' || o === 'Wrap') return ['a', 'b', 'c'];
      if (
        ['Sine', 'Cosine', 'Tangent', 'Abs', 'Floor', 'Round', 'Fraction', 'Square root', 'Sign'].includes(o)
      )
        return ['a'];
      return ['a', 'b'];
    }
    case 'logicField':
      return op('And') === 'Not' ? ['a'] : ['a', 'b'];
    case 'compareField':
      return op('Greater than') === 'Equal' || op('Greater than') === 'Not equal'
        ? ['a', 'b', 'tolerance']
        : ['a', 'b'];
    case 'vectorField': {
      const o = op('Add');
      return o === 'Scale'
        ? ['x', 'y', 'z', 'scale']
        : o === 'Normalize'
          ? ['x', 'y', 'z']
          : ['x', 'y', 'z', 'bx', 'by', 'bz', 'scale'];
    }
    default:
      return null;
  }
}
export function specFor(n: GraphNode): NodeSpec {
  if (n.kind === 'component' && n.component) return { ...catalog.component, ...n.component };
  if (n.kind === 'assetInput') return { ...catalog.assetInput, outputs: n.slots ?? [] };
  if (n.kind === 'groupInput') return { ...catalog.groupInput, outputs: n.slots ?? [] };
  if (n.kind === 'groupOutput') return { ...catalog.groupOutput, inputs: n.slots ?? [] };
  if (n.kind === 'relay')
    return {
      ...catalog.relay,
      inputs: [socket('in', 'In', 'any')],
      outputs: [socket('out', 'Out', 'any')],
    };
  if (n.kind === 'closureIn') return closureInSpec(n);
  if (n.kind === 'closureOut') return closureOutSpec(n);
  if (n.kind === 'closureEval') return closureEvalSpec(n);
  const visible = operationVisibleInputs(n);
  if (visible) {
    const base = catalog[n.kind];
    if (base)
      return { ...base, inputs: base.inputs.filter((p) => visible.includes(p.id)) };
  }
  if (n.kind === 'repeatIn') return repeatInSpec(n);
  if (n.kind === 'repeatOut') return repeatOutSpec(n);
  if (n.kind === 'forEachIn') return forEachInSpec(n);
  if (n.kind === 'forEachOut') return forEachOutSpec(n);
  const dyn = dynamicInputs[n.kind];
  if (dyn) {
    const extra = Math.max(0, Math.min(MAX_DYNAMIC_INPUTS, Math.floor(n.dyn ?? 0) || 0));
    const base = catalog[n.kind];
    if (dyn.outputs) {
      const names = String(n.values.names ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      // Bundle Output has no add-socket operation: while wired, its
      // outputs are generated from the connected Bundle Input's inputs
      // (mirrored into dynTypes/dynShapes by syncBundleOuts); unwired it
      // falls back to the legacy dyn count of wildcard outputs.
      const count =
        n.kind === 'bundleOut' && n.dynTypes
          ? Math.min(MAX_DYNAMIC_INPUTS, n.dynTypes.length)
          : extra;
      const ports = Array.from({ length: count }, (_, i) =>
        socket(
          dynamicExtraId(dyn, i),
          names[dyn.at + i] || n.dynTitles?.[i] || `Value ${dyn.at + i + 1}`,
          n.dynTypes?.[i] ?? dyn.type,
          n.dynShapes?.[i]
        )
      );
      const outputs = [...base.outputs.slice(0, dyn.at), ...ports, ...base.outputs.slice(dyn.at)].map(
        (p, i) => (names[i] ? { ...p, title: names[i] } : p)
      );
      return { ...base, outputs };
    }
    const names = String(n.values.names ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const ports = Array.from({ length: extra }, (_, i) =>
      socket(
        dynamicExtraId(dyn, i),
        names[i] || n.dynTitles?.[i] || `Input ${dyn.at + i + 1}`,
        n.dynTypes?.[i] ?? dyn.type,
        n.dynShapes?.[i]
      )
    );
    return {
      ...base,
      inputs: [...base.inputs.slice(0, dyn.at), ...ports, ...base.inputs.slice(dyn.at)],
    };
  }
  return catalog[n.kind] ?? unknownNodeSpec;
}
