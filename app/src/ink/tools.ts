/** One catalog drives the grouped rail, full dock, shortcuts, search, hints and cursors. */
const describe = (name: string, short: string, key: string, hint: string, glyph: string) => ({
  name,
  label: name + ' Tool',
  short,
  key,
  hint,
  glyph,
});
export const tools = {
  pen: describe(
    'Pen',
    'Pen',
    'P',
    'Click for corners, drag for curves. Click the first point to close or Enter to finish.',
    'M3 21 7 7 17 3 21 7 17 17 3 21Z M3 21 11 13 M13 5 19 11 M13 11a2 2 0 1 0-4 0 2 2 0 1 0 4 0'
  ),
  pencil: describe(
    'Pencil',
    'Pencil',
    'N',
    'Sketch a freehand path. Adjust smoothing in tool settings. Each stroke stays editable.',
    'M3 21 5 15 17 3Q18 2 19 3L21 5Q22 6 21 7L9 19Z M5 15 9 19 M14 6 18 10 M3 21 6 20'
  ),
  curvature: describe(
    'Curvature',
    'Curve',
    'Shift+~',
    'Place or drag points for curves. Shift-click for a corner. Enter finishes.',
    'M4 18C4 4 14 3 20 8 M2 16H6V20H2Z M18 6H22V10H18Z M8 3 12 6 9 10 5 7Z'
  ),
  anchor: describe(
    'Anchor Point',
    'Anchor',
    'Shift+C',
    'Click for smooth or corner. Drag to reshape. Alt-drag to separate handles.',
    'M3 19 11 6 M13 6 21 19 M10 3H14V7H10Z M3 5H10 M14 5H21 M2 4V6 M22 4V6'
  ),
  insert: describe(
    'Add Anchor Point',
    'Add',
    '+',
    'Click a path where you want another point. The curve keeps its exact shape.',
    'M2 20C3 9 9 9 12 12S18 14 22 8 M9 10H13V14H9Z M7 2V8 M4 5H10'
  ),
  remove: describe(
    'Delete Anchor Point',
    'Delete',
    '-',
    'Click a point to remove it. Leave two points on an open path.',
    'M2 20C3 9 9 9 12 12S18 14 22 8 M9 10H13V14H9Z M4 5H10'
  ),
  line: describe(
    'Line Segment',
    'Line',
    '\\',
    'Drag between endpoints. Hold Shift to snap to 45° steps or Alt to draw from the center.',
    'M4 20 20 4 M2 18H6V22H2Z M18 2H22V6H18Z'
  ),
  arc: describe(
    'Arc',
    'Arc',
    '',
    'Drag between endpoints. Set the bend in tool settings or drag the arc with Anchor Point.',
    'M3 20Q3 4 21 4 M2 18H5V21H2Z M19 2H22V5H19Z'
  ),
  spiral: describe(
    'Spiral',
    'Spiral',
    '',
    'Drag to set radius and rotation. Adjust turns, spacing and direction.',
    'M21 17A10 10 0 1 0 4 17A8 8 0 1 0 17 8A6 6 0 1 0 9 16A4 4 0 1 0 13 10A2 2 0 1 0 12 13'
  ),
  grid: describe(
    'Rectangular Grid',
    'Grid',
    '',
    'Drag across opposite corners. Set the number of rows and columns. Shift makes a square.',
    'M2.5 4H21.5V20H2.5Z M9 4V20 M15 4V20 M3 9.3H21 M3 14.7H21'
  ),
  polar: describe(
    'Polar Grid',
    'Polar',
    '',
    'Drag from the center. Set the rings and radial dividers independently.',
    'M2 12A10 10 0 1 0 22 12A10 10 0 1 0 2 12 M7 12A5 5 0 1 0 17 12A5 5 0 1 0 7 12 M12 2V22 M2 12H22 M5 5 19 19 M5 19 19 5'
  ),
  rectangle: describe(
    'Rectangle',
    'Rect',
    'M',
    'Drag a rectangle. Shift constrains it to a square. Alt draws from the center.',
    'M2 5H22V19H2Z'
  ),
  rounded: describe(
    'Rounded Rectangle',
    'Round',
    '',
    'Drag a box, then change its corner radius. Shift makes a rounded square.',
    'M7 5H17Q22 5 22 10V14Q22 19 17 19H7Q2 19 2 14V10Q2 5 7 5Z'
  ),
  ellipse: describe(
    'Ellipse',
    'Ellipse',
    'L',
    'Drag an ellipse. Shift makes a perfect circle. Alt draws from the center.',
    'M2 12A10 7.7 0 1 0 22 12A10 7.7 0 1 0 2 12Z'
  ),
  polygon: describe(
    'Polygon',
    'Polygon',
    '',
    'Drag from center to a corner. Set 3 to 1,000 sides. Hold Shift to snap rotation.',
    'M12 2 21 7V17L12 22 3 17V7Z'
  ),
  star: describe(
    'Star',
    'Star',
    '',
    'Drag from center to a tip. Change the number of points and the inner radius.',
    'M12 2 15 8.4 22 9.4 17 14.5 18.2 21.4 12 18 5.8 21.4 7 14.5 2 9.4 9 8.4Z'
  ),
  flare: describe(
    'Flare',
    'Flare',
    '',
    'Drag from the light source to aim the reflections. Adjust glow, rays and rings in Drawing.',
    'M8 2 9 7 15 8 9 9 8 15 7 9 1 8 7 7Z M15 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M12 12 15 15 M19 3V8 M16.5 5.5H21.5'
  ),
  paintbrush: describe(
    'Paintbrush',
    'Brush',
    'B',
    'Paint an editable stroke. Choose a brush tip or switch to pixel paint in settings.',
    'M9 14C7 14 6 11 12 7L20 2Q22 1 21 4L15 12Q13 16 11 16 M11 16Q12 22 2 21Q5 20 5 16Q6 12 11 16Z'
  ),
  blob: describe(
    'Blob Brush',
    'Blob',
    'Shift+B',
    'Paint a filled silhouette. Overlapping fills of the same color merge inside the draw group.',
    'M5 8C1 5 6 1 10 4S17 2 20 6 17 10 21 14 17 23 13 20 11 18 7 20 0 16 4 13Q7 11 5 8Z M9 7Q6 7 8 10'
  ),
  smooth: describe(
    'Smooth',
    'Smooth',
    '',
    'Brush over a rough section to soften the curve, without moving open endpoints.',
    'M2 16C7 3 14 4 22 14 M3 11 6 6 8 7 12 3 14 6 18 5 21 9 M14 19H22 M16 16H20'
  ),
  pathEraser: describe(
    'Path Eraser',
    'Erase',
    '',
    'Drag across a vector path to cut out sections. The remaining pieces are editable paths.',
    'M2 17Q6 4 13 10 M18 13 22 9 M9 18 14 12 18 16 14 21H12Z M13 14 16 18 M16 21H22'
  ),
  join: describe(
    'Join',
    'Join',
    '',
    'Pick two open ends in one group. Select both ends of one path to close it.',
    'M2 17Q3 7 8 10 M16 14Q21 17 22 7 M6 8H10V12H6Z M14 12H18V16H14Z M10 11 14 13'
  ),
  shaper: describe(
    'Shaper',
    'Shaper',
    'Shift+N',
    'Sketch a rough box, oval, triangle or line. Lift to turn it into a precise shape.',
    'M2 11 4 5 11 3 19 4 21 9 20 14 17 19 10 20 4 18Z M5 12A7 7 0 1 0 19 12A7 7 0 1 0 5 12Z'
  ),
};
export type InkTool = keyof typeof tools;
export const toolIds = Object.keys(tools) as InkTool[];
export function isInk(id: string): id is InkTool {
  return Object.hasOwn(tools, id);
}
/** Stable group IDs are also the keys for this workspace's four remembered tools. */
export interface InkGroup {
  id: 'paths' | 'lines' | 'shapes' | 'brushes';
  name: string;
  ids: InkTool[];
}
export const sections: InkGroup[] = [
  { id: 'paths', name: 'Paths & anchors', ids: ['pen', 'pencil', 'curvature', 'anchor', 'insert', 'remove'] },
  { id: 'lines', name: 'Lines & grids', ids: ['line', 'arc', 'spiral', 'grid', 'polar'] },
  {
    id: 'shapes',
    name: 'Shapes & light',
    ids: ['rectangle', 'rounded', 'ellipse', 'polygon', 'star', 'flare'],
  },
  {
    id: 'brushes',
    name: 'Brushes & edits',
    ids: ['paintbrush', 'blob', 'smooth', 'pathEraser', 'join', 'shaper'],
  },
];
export type ToolPicks = Partial<Record<InkGroup['id'], InkTool>>;
export function rememberTool(picks: ToolPicks, tool: InkTool): ToolPicks {
  const group = sections.find(({ ids }) => ids.includes(tool))!;
  return picks[group.id] === tool ? picks : { ...picks, [group.id]: tool };
}
export function railTool(group: InkGroup, picks: ToolPicks) {
  const last = picks[group.id];
  return last && group.ids.includes(last) ? last : group.ids[0];
}
export const editTools = new Set<InkTool>(['anchor', 'insert', 'remove', 'smooth', 'pathEraser', 'join']);
export const drawingKeys = () => toolIds.map((id) => [tools[id].label, tools[id].key, 'ink-tool', id]);
export const brushTips = [
  'Round',
  'Taper',
  'Chisel',
  'Bristle',
  'Calligraphy',
  'Dry Brush',
  'Grain',
  'Marker',
  'Filbert',
  'Flat',
  'Charcoal',
  'Sponge',
  'Pointed',
  'Wet Ink',
  'Chalk',
  'Fan',
  'Twin Line',
  'Stipple',
  'Airbrush',
] as const;
export type Tip = (typeof brushTips)[number];
export const initial = {
  sides: 6,
  tips: 5,
  inner: 44,
  round: 36,
  rows: 4,
  cols: 6,
  rings: 4,
  spokes: 12,
  turns: 3.5,
  spacing: 100,
  clockwise: true,
  bend: 36,
  rays: 18,
  halo: 100,
  ghosts: 5,
  weight: 5,
  smoothing: 42,
  autoClose: true,
  tapWidth: 0,
  tapHeight: 0,
  stepAngle: 45,
  mergeBlob: true,
  profile: 'Taper' as Tip,
  reach: 18,
  intensity: 60,
  solid: true,
  outline: false,
  edge: '#ffe4bb',
  quickList: false,
};
export type Preferences = typeof initial;
export const liveKinds = [
  'line',
  'arc',
  'spiral',
  'grid',
  'polar',
  'rectangle',
  'rounded',
  'ellipse',
  'polygon',
  'star',
  'flare',
] as const;
export type Figure = (typeof liveKinds)[number];
export function isFigure(t: InkTool): t is Figure {
  return liveKinds.includes(t as Figure);
}
export const isSolid = (t: InkTool) => ['rectangle', 'rounded', 'ellipse', 'polygon', 'star'].includes(t);
export const isBrush = (t: InkTool) => ['paintbrush', 'blob'].includes(t);
export const isPen = (t: string): t is 'pen' | 'curvature' => t === 'pen' || t === 'curvature';
export const isSweep = (t: InkTool) => t === 'smooth' || t === 'pathEraser';
export const penCursor = (id: InkTool) => 'ink-' + id;
