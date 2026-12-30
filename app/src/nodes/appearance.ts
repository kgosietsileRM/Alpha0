import { clamp } from '@/model/math';
import { pointLimit } from './geometry';
import { color, number as num, option, socket, spec } from './schema';
import type { NumericInput } from './signals';
import type { Geometry, GraphNode, NodeGraph, PathPaint, Polyline } from './types';

// Keep the original v1 names color/width/opacity and the serialized spelling
// "Fill & stroke". New output cards explicitly start in pass-through mode.
const shape = socket('geometry', 'Geometry', 'geometry');
const paintPorts = [
  shape,
  color('color', 'Fill color'),
  num('fillOpacity', 'Fill opacity %', 100),
  color('stroke', 'Stroke color', '#ffedba'),
  num('width', 'Stroke px', 2),
  num('strokeOpacity', 'Stroke opacity %', 100),
  num('opacity', 'Opacity %', 100),
  num('miter', 'Miter limit', 10),
  num('dash', 'Dash px'),
  num('gap', 'Gap px', 8),
  num('dashOffset', 'Dash offset px'),
];
const paintControls = (output = false) => [
  option(
    'style',
    'Style',
    output ? ['As is', 'Fill', 'Stroke', 'Fill & stroke'] : ['Fill & stroke', 'Fill', 'Stroke', 'As is']
  ),
  option('rule', 'Fill rule', ['Per path', 'Nonzero', 'Even-odd']),
  option('order', 'Paint order', ['Fill first', 'Stroke first']),
  option('open', 'Open paths', ['Skip', 'Outline']),
  option('cap', 'Line cap', ['Round', 'Butt', 'Square']),
  option('join', 'Line join', ['Round', 'Bevel', 'Miter']),
];
export const geometryOutput = spec(
  'Output',
  'Geometry Output',
  'Draw paths on the timeline. As is keeps all incoming colors, stroke widths and opacity. Choose a paint mode to override them.',
  paintPorts,
  [],
  paintControls(true),
  'Pentagon'
);
export const paintGeometry = spec(
  'Create',
  'Fill & Stroke',
  'Paint paths with independent fill and stroke. Use Image for filters and files or Geometry to keep editing paths.',
  paintPorts,
  [socket('image', 'Image', 'image'), shape],
  paintControls(),
  'PaintBucket'
);
/** Attach a card section to a Geometry Properties port so its long control
 * list reads as grouped transforms instead of one flat column. */
const sect = (section: string, port: ReturnType<typeof num>) => ({ ...port, section });

export const geometryProperties = spec(
  'Create',
  'Geometry Properties',
  'Set appearance, dimensions, position, pivot, rotation, corners, trim and resampling. Connect Geometry Output in As is mode.',
  [
    ...paintPorts,
    sect('Position & Size', socket('centre', 'Centre', 'vec2')),
    sect('Position & Size', num('x', 'X px')),
    sect('Position & Size', num('y', 'Y px')),
    sect('Position & Size', num('sizeX', 'Width px')),
    sect('Position & Size', num('sizeY', 'Height px')),
    sect('Scale', num('scale', 'Scale %', 100)),
    sect('Scale', num('scaleX', 'Scale X %', 100)),
    sect('Scale', num('scaleY', 'Scale Y %', 100)),
    sect('Rotation & Pivot', num('rotation', 'Rotation °')),
    sect('Rotation & Pivot', num('pivotX', 'Pivot X %', 50)),
    sect('Rotation & Pivot', num('pivotY', 'Pivot Y %', 50)),
    sect('Corners', num('round', 'Corner radius px')),
    sect('Corners', num('steps', 'Corner steps', 6)),
    sect('Trim', num('start', 'Trim start %')),
    sect('Trim', num('end', 'Trim end %', 100)),
    sect('Trim', num('offset', 'Trim offset %')),
    num('resample', 'Resample pts'),
  ],
  [shape],
  [
    ...paintControls().map((p) => ({ ...p, section: 'Paint' })),
    { ...option('position', 'Position', ['Offset', 'Place pivot']), section: 'Path' },
    { ...option('closure', 'Path', ['Keep', 'Open', 'Closed']), section: 'Path' },
    { ...option('direction', 'Direction', ['Forward', 'Reverse']), section: 'Path' },
  ],
  'SlidersHorizontal'
);

export type PaintPage =
  | 'Finish'
  | 'Maps'
  | 'Coat'
  | 'Quick'
  | 'Details'
  | 'Transform'
  | 'Path'
  | 'Paint'
  | 'Brush'
  | 'Mask'
  | 'Layout';
export type PageMap = ReadonlyMap<string, PaintPage>;
export interface PropertyPage {
  name: PaintPage;
  keys: string[];
}
export const hasPaint = (n: GraphNode) =>
  n.kind === 'geometryOut' || n.kind === 'paint' || n.kind === 'geometryProperties';

const paintStyle = (n: GraphNode) => n.values.style ?? (n.kind === 'geometryOut' ? 'As is' : 'Fill & stroke');

/** Limit saved manual entries to the same useful ranges as incoming signals.
 * Scale and pivot can be negative. Zero is a useful value, not a missing input. */
export function paintNumber(id: string, value: number) {
  switch (id) {
    case 'fillOpacity':
    case 'strokeOpacity':
    case 'opacity':
    case 'start':
    case 'end':
      return clamp(value, 0, 100);
    case 'width':
      return clamp(value, 0, 4096);
    case 'miter':
      return clamp(value, 1, 100);
    case 'dash':
    case 'gap':
      return clamp(value, 0, 1e5);
    case 'sizeX':
    case 'sizeY':
      return clamp(value, 0, 1e7);
    case 'steps':
      return clamp(Math.round(value), 1, 24);
    case 'round':
      return clamp(value, 0, 1e6);
    case 'resample':
      return clamp(Math.round(value), 0, pointLimit);
    default:
      return clamp(value, -1e7, 1e7);
  }
}

/** Only the mode gates evaluation. Switching a page is a local viewing action:
 * every connected input on the other pages continues to run. */
export function propertyPages(n: GraphNode) {
  const pages: PropertyPage[] = [];
  const { open, join } = n.values,
    style = paintStyle(n);
  if (style !== 'As is') {
    const fill = style !== 'Stroke',
      stroke = style !== 'Fill';
    const quick = [],
      details = [];
    if (fill) {
      quick.push('color', 'fillOpacity');
      details.push('rule');
    }
    if (fill && stroke) details.push('order');
    if (!stroke) {
      details.push('open');
      if (open === 'Outline') details.push('width');
    }
    if (stroke) {
      quick.push('stroke', 'width', 'strokeOpacity');
      details.push('cap', 'join');
      if (join === 'Miter') details.push('miter');
      details.push('dash', 'gap', 'dashOffset');
    }
    quick.push('opacity');
    pages.push({ name: 'Quick', keys: quick }, { name: 'Details', keys: details });
  }
  if (n.kind === 'geometryProperties') {
    pages.push({
      name: 'Transform',
      keys: [
        'position',
        'x',
        'y',
        'sizeX',
        'sizeY',
        'scale',
        'scaleX',
        'scaleY',
        'rotation',
        'pivotX',
        'pivotY',
      ],
    });
    pages.push({
      name: 'Path',
      keys: ['closure', 'direction', 'round', 'steps', 'start', 'end', 'offset', 'resample'],
    });
  }
  return pages;
}
export function activePaintPort(n: GraphNode, id: string) {
  return id === 'geometry' || !hasPaint(n) || propertyPages(n).some((p) => p.keys.includes(id));
}

/** Old outputs had one swatch feeding both paints. Split *on import*, including
 * animated color cables. A later switch to As is and back is non-destructive. */
export function upgradePaint(g: NodeGraph) {
  for (const n of g.nodes) {
    const v = n.values;
    if (n.kind === 'geometryOut' && v.stroke === undefined && v.style !== 'As is') {
      v.style ??= 'Fill';
      v.stroke = v.color ?? '#ff8356';
      v.width ??= 3;
      const wire = g.links.find((l) => l.to === n.id && l.input === 'color');
      if (wire && !g.links.some((l) => l.to === n.id && l.input === 'stroke')) {
        if (v.style === 'Stroke') wire.input = 'stroke';
        else if (v.style === 'Fill & stroke') g.links.push({ ...wire, input: 'stroke' });
      }
    }
    if ((n.kind === 'geometryOut' || n.kind === 'paint') && v.open === undefined && v.style === 'Fill')
      v.open = 'Outline'; // Before separate paints, Fill also drew open paths.
  }
}

// Only an unstyled generator needs a default. An explicit empty paint, zero
// stroke width, transparent fill or transparent stroke must stay invisible.
const plainShape: PathPaint = { fill: '#ff8356' };
const plainLine: PathPaint = { stroke: '#ff8356', width: 2 };
export const pathPaint = (p: Polyline) => p.paint ?? (p.closed ? plainShape : plainLine);

export function applyPaint(
  src: Geometry,
  n: GraphNode,
  x: NumericInput,
  color: (key: string) => string
): Geometry {
  const { rule, order, cap, join, open } = n.values,
    style = paintStyle(n);
  if (style === 'As is') return src;
  const alpha = (key: string) => paintNumber(key, x(key, 100)) / 100;
  const paint: PathPaint = {
    fill: style === 'Stroke' ? undefined : color('color'),
    fillOpacity: alpha('fillOpacity'),
    fillRule: rule === 'Even-odd' ? 'evenodd' : rule === 'Nonzero' ? 'nonzero' : undefined,
    stroke: style === 'Fill' ? undefined : color('stroke'),
    width: paintNumber('width', x('width', 2)),
    strokeOpacity: alpha('strokeOpacity'),
    cap: cap === 'Butt' ? 'butt' : cap === 'Square' ? 'square' : 'round',
    join: join === 'Miter' ? 'miter' : join === 'Bevel' ? 'bevel' : 'round',
    miter: paintNumber('miter', x('miter', 10)),
    dash: paintNumber('dash', x('dash')),
    gap: paintNumber('gap', x('gap', 8)),
    dashOffset: x('dashOffset'),
    strokeFirst: order === 'Stroke first',
    opacity: alpha('opacity'),
  };
  const outline: PathPaint =
    style === 'Fill' && open === 'Outline'
      ? { stroke: paint.fill, strokeOpacity: paint.fillOpacity, width: paint.width, opacity: paint.opacity }
      : paint;
  return { type: 'geometry', paths: src.paths.map((p) => ({ ...p, paint: p.closed ? paint : outline })) };
}
