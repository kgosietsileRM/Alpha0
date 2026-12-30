/** The Add Node library uses the same names, families, icons and aliases as
 * the two drawing shelves. A saved kind identifies one operation; it never
 * consults the active tool, current selection, pointer or workspace presets. */
import {
  catalog as toolbox,
  type ArtTool,
  vectorGroups,
  pixelGroups,
  graphs,
  symbols,
  typeTools,
  liquids,
  adjustments,
  pixelBrushes,
} from '@/art/catalog';
import { silhouettes, patterns, gradients, styles, tips, blends } from '@/art/types';
import {
  tools,
  toolIds,
  isInk,
  type InkTool,
  sections,
  liveKinds,
  initial,
  isSolid,
  brushTips,
} from '@/ink/tools';
import { textFonts } from '@/model/fonts';
import { isBox, isRadial, measures, options as formOptions } from '@/ink/figures';
import { clamp } from '@/model/math';
import { color, number, option, socket, spec } from '../schema';
import type { PropertyPage, PaintPage } from '../appearance';
import type { NodeSpec, Control, Port } from '../types';

export type DrawTool = InkTool | ArtTool;
export type DrawKind = `draw${Capitalize<DrawTool>}`;
export const drawKind = (t: DrawTool) => ('draw' + t[0].toUpperCase() + t.slice(1)) as DrawKind;
export const drawingTools: DrawTool[] = [...toolIds, ...(Object.keys(toolbox) as ArtTool[])];
const icon: Record<InkTool, string> = {
  pen: 'PenTool',
  pencil: 'Pencil',
  curvature: 'Spline',
  anchor: 'PenTool',
  insert: 'Plus',
  remove: 'Minus',
  line: 'Minus',
  arc: 'Spline',
  spiral: 'Orbit',
  grid: 'Grid2X2',
  polar: 'Target',
  rectangle: 'Square',
  rounded: 'Square',
  ellipse: 'Circle',
  polygon: 'Pentagon',
  star: 'Star',
  flare: 'Sparkles',
  paintbrush: 'Brush',
  blob: 'Paintbrush',
  smooth: 'Spline',
  pathEraser: 'Eraser',
  join: 'Link2',
  shaper: 'Shapes',
};
export type DrawSpec = NodeSpec & {
  tool: DrawTool;
  vector: boolean;
  pixel: boolean;
  family: string;
  pixelFamily?: string;
  alias: string;
  keywords: string;
  pages: PropertyPage[];
};
const table = new Map<DrawTool, DrawSpec>();
type Row = Control | Port;
type Page = Partial<Record<PaintPage, Row[]>>;
const n = (id: string, title: string, v = 0, min = -32000, max = 32000, round = false): Port => ({
  ...number(id, title, v),
  range: [min, max, round],
});
const int = (id: string, title: string, v: number, lo = 1, hi = 128) => n(id, title, v, lo, hi, true);
const pct = (id: string, title: string, v = 100) => n(id, title, v, 0, 100);
const check = (id: string, title: string, yes = false): Port => ({
  ...socket(id, title, 'boolean'),
  initial: +yes,
});
const text = (id: string, title: string, initial: string): Port => ({
  ...socket(id, title, 'text'),
  initial,
});
const select = (id: string, title: string, choices: readonly string[]) => option(id, title, [...choices]);
const path = (id = 'geometry', title = 'Geometry') => socket(id, title, 'geometry');
const img = (id = 'image', title = 'Image') => socket(id, title, 'image');
const alpha = img('mask', 'Mask');
const geo = path(),
  image = img(),
  vector = [geo, image];
const xy = [n('x', 'X'), n('y', 'Y')];
const offset = [n('dx', 'Move X', 48), n('dy', 'Move Y', 0)];
const size = (w = 320, h = 220) => [n('width', 'Width px', w, 1), n('height', 'Height px', h, 1)];
const radius = n('radius', 'Radius px', 148, 0.1, 16000);
const rotation = n('rotation', 'Rotation °');
const position = [...xy, rotation];
const origin = [n('pivotX', 'Pivot X'), n('pivotY', 'Pivot Y')];
const endpoints = [
  n('x', 'Start X', -160),
  n('y', 'Start Y', 65),
  n('endX', 'End X', 160),
  n('endY', 'End Y', -65),
];
const colorA = color('color', 'Color', '#ff8053'),
  colorB = color('secondary', 'Second', '#6c62e7');
const opacity = pct('opacity', 'Opacity %');
const uniform = [colorA, n('weight', 'Stroke px', 6, 0, 2048), opacity];
const fill = [
  select('style', 'Paint', ['Fill', 'Fill & stroke', 'Stroke']),
  colorA,
  color('stroke', 'Outline', '#ffe7c1'),
  n('weight', 'Stroke px', 4, 0, 2048),
  opacity,
];
const mirror = select('mirror', 'Mirror', ['Off', 'Left / right', 'Top / bottom', 'Both']);
const widthPair = [pct('pressure', 'Start size %'), pct('endPressure', 'End size %')];
const guide = path('guide', 'Guide path');
const idx = int('index', 'Path #', 1),
  knot = int('point', 'Anchor #', 2, 1, 8192);
const seed = int('seed', 'Seed', 37, 0, 1000000),
  count = int('count', 'Count', 12);
const falloff = n('radius', 'Radius px', 236, 1, 8000),
  power = n('power', 'Strength %', 75, -250, 250);
const closed = check('closed', 'Close path');
/** Structured point-list socket; the stored literal stays "x,y" text. */
const pointList = (title: string, initial: string): Port => ({
  ...socket('points', title, 'points'),
  initial,
});
const rowsPort = (initial: string): Port => ({ ...socket('table', 'Rows', 'table'), initial });
const curvePoints = pointList('X,Y pairs', '-170,50 -83,-75 38,42 170,-48');
/** Pen point list: empty keeps the classic single-cubic Bézier behaviour. */
const penPoints = pointList('Point list', '');
const shape = select('shape', 'Silhouette', silhouettes);
const gradient = select('gradient', 'Gradient', gradients);
const pattern = select('pattern', 'Pattern', patterns);
const grow = n('grow', 'Expand px', 0, -100, 100),
  feather = n('feather', 'Feather px', 0, 0, 100);
const mixMask = select('maskMode', 'Combine', ['Intersect', 'Add', 'Subtract', 'Replace']);
const maskPage = [alpha, mixMask, grow, feather, check('invert', 'Invert mask')];
const tol = n('tolerance', 'Tolerance', 32, 0, 255, true),
  contiguous = check('contiguous', 'Contiguous', true);
const edge = select('face', 'Frame', ['Rectangle', 'Ellipse']);
const has = (row: Row): row is Control =>
  'options' in row || row.type === 'property' || row.type === 'colorTarget' || row.type === 'select';
function add(tool: DrawTool, description: string, pages: Page, outputs = vector) {
  const controls: Control[] = [],
    inputs: Port[] = [],
    groups: PropertyPage[] = [];
  for (const [name, fields] of Object.entries(pages)) {
    if (!fields.length) continue;
    groups.push({ name: name as PaintPage, keys: fields.map((f) => f.id) });
    for (const row of fields)
      if (has(row)) controls.push(row);
      else inputs.push(row);
  }
  const ink = isInk(tool),
    v = ink ? sections.find((g) => g.ids.includes(tool)) : vectorGroups.find((g) => g.ids.includes(tool)),
    p = ink ? undefined : pixelGroups.find((g) => g.ids.includes(tool));
  const info = ink ? tools[tool] : toolbox[tool];
  const alias = ink ? (tool === 'pencil' ? 'Freeform Pen' : tools[tool].short) : toolbox[tool].aliases;
  const keywords = [
    'draw',
    'drawing',
    'tool',
    v ? 'vector' : '',
    p ? 'pixel raster' : '',
    v?.name,
    p?.name,
    alias,
    ink ? tools[tool].short : '',
    tool,
  ]
    .filter(Boolean)
    .join(' ');
  table.set(tool, {
    ...spec(
      'Create',
      info.name,
      description,
      inputs,
      outputs,
      controls,
      ink ? icon[tool] : toolbox[tool].icon
    ),
    tool,
    family: (v ?? p)!.name,
    pixelFamily: p?.name,
    alias,
    vector: !!v,
    pixel: !!p,
    keywords,
    pages: groups,
  });
}

// Procedural sources. Numeric sockets on each parameter, including the handles,
// can be driven independently by Scene Time, Math, a layer channel, etc.
for (const t of liveKinds) {
  const params: Row[] = formOptions[t].map((k) => {
    const [name, lo, hi] = measures[k];
    return n(k, name, initial[k], lo, hi, k !== 'turns');
  });
  if (t === 'spiral') params.push(check('clockwise', 'Clockwise', true));
  const points = !isBox(t) && !isRadial(t);
  const dimensions = points ? endpoints : isBox(t) ? size() : [radius];
  add(
    t,
    t === 'flare'
      ? 'Generate a lens flare. Image includes the light bloom; Geometry carries the rays and rings.'
      : `Build a ${tools[t].name.toLowerCase()} from numbers. Wire Geometry to edit its paths or Image to filter it.`,
    {
      Quick: [...dimensions, ...params],
      Paint: t === 'flare' ? [colorA, opacity] : isSolid(t) ? fill : uniform,
      Transform: points
        ? []
        : [...xy, t === 'star' || t === 'polygon' ? n('rotation', 'Rotation °', -90) : rotation],
    }
  );
}
add('custom', 'Generate a fitted shape from the silhouette library.', {
  Quick: [shape, ...size(290, 285)],
  Paint: fill,
  Transform: position,
});
add(
    'pen',
    'Place points on the sketch pad to draw a smooth shape through them, or leave the point list empty for a cubic Bézier from start, end and both handles.',
    {
      Quick: [...endpoints, closed, penPoints],
      Path: [
        n('ax', 'Handle 1 X', -76),
        n('ay', 'Handle 1 Y', -215),
        n('bx', 'Handle 2 X', 65),
        n('by', 'Handle 2 Y', 220),
      ],
      Paint: uniform,
    }
  );
for (const t of ['pencil', 'curvature'] as const)
  add(
    t,
    t === 'pencil'
      ? 'Smooth a connected path, or draw one from points on the sketch pad (space-separated x,y pairs).'
      : 'Pass a smooth curve through points on the sketch pad or the vertices of connected Geometry.',
    {
      Quick: [
        geo,
        curvePoints,
        pct('smooth', t === 'pencil' ? 'Smoothing %' : 'Tension %', t === 'pencil' ? 40 : 88),
        closed,
      ],
      Paint: [...uniform, mirror],
      Transform: position,
    }
  );
for (const t of ['paintbrush', 'blob'] as const)
  add(
    t,
    t === 'blob'
      ? 'Sweep round discs along Geometry and return a solid, editable silhouette.'
      : 'Stroke a path with a shaped nib. With no path connected, generate a wave. Size sockets define the pressure ramp.',
    {
      Quick: [
        path('geometry', 'Path'),
        n('size', 'Diameter px', 42, 0.1, 1024),
        ...(t === 'blob' ? [] : [select('profile', 'Tip', brushTips)]),
        colorA,
        opacity,
      ],
      Brush: [...widthPair, mirror, ...(t === 'blob' ? [check('merge', 'Merge overlaps', true)] : [])],
      Path: [n('length', 'Wave length', 380, 1), n('bend', 'Amplitude', 58), ...position],
    }
  );
add('shaper', 'Recognize a sketched contour or fit a precise primitive to its bounds.', {
  Quick: [
    geo,
    select('mode', 'Fit', ['Auto', 'Rectangle', 'Ellipse', 'Triangle', 'Line']),
    n('round', 'Corners px', 12, 0),
  ],
});
add('smooth', 'Fair the vertices of a path while keeping open endpoints fixed.', {
  Quick: [geo, pct('smooth', 'Smoothing %', 60), int('passes', 'Passes', 3, 1, 16)],
});
add('anchor', 'Change the tangent and roundness of one indexed corner.', {
  Quick: [geo, idx, knot, pct('smooth', 'Tension %', 100), n('angle', 'Turn °')],
});
add('insert', 'Insert a vertex at a fraction of an edge, then offset it.', {
  Quick: [
    geo,
    idx,
    int('point', 'Edge #', 1, 1, 8192),
    pct('amount', 'Along %', 50),
    n('dx', 'Offset X'),
    n('dy', 'Offset Y'),
  ],
});
add('remove', 'Remove one vertex, keeping the remaining contour valid.', { Quick: [geo, idx, knot] });
add('direct', 'Move an indexed anchor on one path without moving the other vertices.', {
  Quick: [geo, idx, knot, ...offset],
});
add('pathSelect', 'Extract a contour or move it independently inside a compound path.', {
  Quick: [
    geo,
    idx,
    select('mode', 'Result', ['Isolate', 'Move in place']),
    n('dx', 'Offset X'),
    n('dy', 'Offset Y'),
  ],
});
add('groupPick', 'Take a range of paths from a group or exclude the range.', {
  Quick: [geo, int('index', 'First path', 1), int('count', 'Paths', 2), check('exclude', 'Exclude range')],
});
add('join', 'Join open paths end to end, optionally reversing the second path.', {
  Quick: [
    path('geometry', 'First path'),
    path('other', 'Next path'),
    check('reverse', 'Reverse next'),
    closed,
  ],
});
add(
  'scissors',
  'Cut a path at a percentage of its length. Use the pieces individually or together.',
  { Quick: [geo, idx, pct('amount', 'Cut at %', 48), n('gap', 'Gap px', 10, 0, 1000)] },
  [...vector, path('first', 'First piece'), path('last', 'Last piece')]
);
for (const t of ['knife', 'subtract', 'pathEraser'] as const)
  add(
    t,
    t === 'knife'
      ? 'Slice filled shapes along a guide and separate the two sides.'
      : t === 'subtract'
        ? 'Sweep the eraser across a filled silhouette to remove area.'
        : 'Cut open the lines crossed by an eraser path.',
    {
      Quick: [
        geo,
        guide,
        n('size', t === 'knife' ? 'Cut width px' : 'Diameter px', t === 'knife' ? 3 : 58, 0.1, 2048),
        ...(t === 'knife' ? [n('gap', 'Separate px', 14, 0, 2000)] : []),
      ],
      Path: [
        n('x', 'Start X', -40),
        n('y', 'Start Y', -240),
        n('endX', 'End X', 40),
        n('endY', 'End Y', 240),
      ],
    }
  );
add('builder', 'Combine two sets of closed paths with a boolean operation. Holes are preserved.', {
  Quick: [
    path('geometry', 'Shape A'),
    path('other', 'Shape B'),
    select('mode', 'Operation', ['Union', 'Subtract', 'Intersect', 'Exclude']),
  ],
});
add('blendArt', 'Interpolate two paths, including their colors, with an adjustable number of copies.', {
  Quick: [
    path('geometry', 'Start'),
    path('other', 'End'),
    int('count', 'Steps', 7, 2, 64),
    int('samples', 'Samples', 64, 3, 256),
    check('reverse', 'Reverse end'),
  ],
});
add('along', 'Repeat a motif along a guide. Connect a second path as the motif or use a built-in shape.', {
  Quick: [guide, path('geometry', 'Motif'), shape, count, n('size', 'Size px', 32, 1, 4000), colorA],
  Transform: [
    pct('start', 'Start %', 0),
    pct('end', 'End %'),
    rotation,
    check('align', 'Follow tangent', true),
  ],
});

// Transformation, selection, and distortion are local to this branch. Even
// navigation never moves the editor camera behind the user's back.
add('select', 'Offset geometry or move masked pixels. Copy keeps the original in place.', {
  Quick: [geo, image, alpha, ...offset, check('copy', 'Make a copy')],
});
add(
  'hand',
  'Pan an image or paths inside the branch. Also outputs X and Y for other controls.',
  { Quick: [geo, image, socket('position', 'Pan', 'vec2'), ...offset] },
  [...vector, socket('x', 'Pan X'), socket('y', 'Pan Y'), socket('position', 'Pan', 'vec2')]
);
add(
  'viewRotate',
  'Rotate this branch about a point, without changing the canvas view.',
  { Quick: [geo, image, n('rotation', 'View angle °', 15), ...origin] },
  [...vector, socket('angle', 'Angle °')]
);
add(
  'zoomTool',
  'Magnify a branch about a focus point; Zoom % also outputs a scale factor.',
  { Quick: [geo, image, n('scale', 'Zoom %', 150, 0.1, 16000), ...origin] },
  [...vector, socket('factor', 'Scale')]
);
add('free', 'Transform an image or paths with independent scale, rotation, shear, pivot and translation.', {
  Quick: [geo, image, ...offset, rotation],
  Transform: [
    ...origin,
    n('sx', 'Scale X %', 100),
    n('sy', 'Scale Y %', 100),
    n('shear', 'Shear °', 0, -85, 85),
  ],
});
add('rotateArt', 'Rotate geometry about an explicit pivot in graph coordinates.', {
  Quick: [geo, n('rotation', 'Rotation °', 30), ...origin],
});
add('scaleArt', 'Resize paths about a pivot. Negative percentages mirror an axis.', {
  Quick: [geo, n('sx', 'Scale X %', 125), n('sy', 'Scale Y %', 125), ...origin],
});
add('reflect', 'Reflect paths across an angled axis through the pivot. Optionally keep the originals.', {
  Quick: [geo, n('rotation', 'Axis °', 90), ...origin, check('copy', 'Keep original')],
});
add('shear', 'Skew paths along the selected axis, relative to the pivot.', {
  Quick: [geo, n('shear', 'Shear °', 24, -85, 85), select('axis', 'Axis', ['X', 'Y']), ...origin],
});
add('width', 'Vary the width of a stroke around an adjustable peak; output the contour.', {
  Quick: [
    geo,
    n('size', 'Base px', 9, 0.1, 1024),
    pct('amount', 'Along %', 50),
    n('peak', 'Peak %', 310, 0.1, 1600),
    colorA,
  ],
  Brush: widthPair,
});
for (const t of ['reshape', 'puppet', ...liquids] as ArtTool[])
  add(
    t,
    t === 'puppet'
      ? 'Pull a region from a pin toward its target, with a fixed second pin.'
      : t === 'reshape'
        ? 'Reshape the neighborhood around X/Y with a smooth falloff.'
        : `Apply ${toolbox[t].name} inside a radius. A negative strength reverses the distortion.`,
    {
      Quick: [geo, ...xy, falloff, power],
      Transform: ['warp', 'puppet', 'reshape'].includes(t)
        ? [...offset, ...(t === 'puppet' ? [n('holdX', 'Fixed X', -104), n('holdY', 'Fixed Y', 60)] : [])]
        : [],
    }
  );
const perspective = [
  n('left', 'Left vanishing X', -550),
  n('right', 'Right vanishing X', 550),
  n('horizon', 'Horizon Y', -110),
  ...xy,
];
add(
  'perspGrid',
  'Construct a two-point perspective lattice. Choose a plane to receive artwork.',
  {
    Quick: [
      n('height', 'Height', 246, 1),
      int('lines', 'Divisions', 8, 2, 30),
      pct('reach', 'Reach %', 58),
      colorA,
    ],
    Layout: perspective,
  },
  [...vector, path('leftFace', 'Left plane'), path('rightFace', 'Right plane')]
);
add('perspSelect', 'Map geometry into the four corners of a connected plane or a built-in trapezoid.', {
  Quick: [
    geo,
    path('plane', 'Plane'),
    select('side', 'Direction', ['Right', 'Left']),
    pct('depth', 'Depth %', 44),
  ],
});

// Fill fields are carried with the vector contours and can also feed Image.
add(
  'gradient',
  'Fill paths or paint an image through a mask. Without a source, generate a full-frame gradient.',
  { Quick: [geo, image, alpha, gradient, colorA, colorB], Transform: [...endpoints, opacity] }
);
add('mesh', 'Interpolate colors from the ends and two interior color pins of a shape.', {
  Quick: [geo, colorA, colorB, color('middle', 'Center', '#ffe570'), color('corner', 'Edge', '#4fe2c1')],
  Layout: [...xy, n('cx', 'Edge X', 90), n('cy', 'Edge Y', -55), opacity],
});
add('liveFill', 'Color one enclosed face of an arrangement, or every closed path. X and Y pick the face.', {
  Quick: [geo, select('mode', 'Region', ['At point', 'All closed']), ...xy, colorA, opacity],
  Paint: [select('fill', 'Fill', ['Color', 'Gradient', 'Pattern']), gradient, pattern, colorB],
});
add(
  'livePick',
  'Pick one painted face or edge by index and expose its color and width.',
  { Quick: [geo, idx, select('mode', 'Pick', ['Face', 'Edge'])] },
  [...vector, socket('color', 'Color', 'color'), socket('width', 'Width px')]
);
add(
  'spray',
  'Scatter a reproducible set of symbols about a point or along a guide. Wire Seed for new arrangements.',
  {
    Quick: [guide, path('geometry', 'Motif'), shape, count, n('size', 'Size px', 54, 1, 4000), colorA],
    Layout: [
      ...xy,
      rotation,
      n('radius', 'Spread px', 160, 0, 12000),
      pct('jitter', 'Variation %', 32),
      seed,
    ],
  }
);
for (const t of symbols.slice(1)) {
  const special: Row[] =
    t === 'shiftSymbols'
      ? offset
      : t === 'spinSymbols'
        ? [n('rotation', 'Turn °', 60)]
        : t === 'stain'
          ? [colorA]
          : t === 'styleSymbols'
            ? [select('style', 'Style', styles)]
            : [];
  add(
    t,
    (
      {
        shiftSymbols: 'Shift nearby symbols by a weighted offset.',
        scrunch: 'Pull symbols toward the center or push them apart.',
        sizeSymbols: 'Resize each symbol around its own center.',
        spinSymbols: 'Rotate each symbol about its center.',
        stain: 'Tint symbol fills and strokes with the input color.',
        screenSymbols: 'Fade nearby symbols without changing the original paint.',
        styleSymbols: 'Restyle nearby symbols with outlines or a contrasting border.',
      } as Record<string, string>
    )[t],
    { Quick: [geo, power, ...special], Layout: [...xy, falloff] }
  );
}
for (const t of graphs)
  add(
    t,
    `${toolbox[t].name} from rows of CSV separated by |. Wire a value to animate one cell. Image includes labels.`,
    {
      Quick: [
        rowsPort(
          t === 'scatter'
            ? '1,15,31 | 2,43,16 | 3,25,28 | 4,48,60 | 5,59,38'
            : 'A,20,36 | B,49,24 | C,32,57 | D,40,28 | E,65,48'
        ),
        ...size(420, 290),
        select('palette', 'Palette', ['Studio', 'Ink', 'Ocean', 'Orchard']),
        colorA,
        check('labels', 'Labels', true),
      ],
      Layout: [
        ...xy,
        int('row', 'Row #', 1, 1, 100),
        int('column', 'Series #', 1, 1, 12),
        n('delta', 'Add to cell'),
      ],
    },
    [...vector, socket('value', 'Cell'), socket('rows', 'Rows'), socket('table', 'Table', 'table')]
  );

// Annotation and typography. Text sockets accept direct strings as well as
// Get Text, formatted numbers and the outputs of other drawing nodes.
const typography = [
  n('size', 'Type size px', 74, 1, 2000),
  select('font', 'Font', [
    'Inter',
    'Serif',
    'Mono',
    ...textFonts.filter((f) => !['Inter', 'Mono', 'serif', 'cursive', 'monospace'].includes(f)),
  ]),
  select('weight', 'Weight', ['Bold', 'Regular', 'Black']),
  n('tracking', 'Tracking', 0, -1000, 1200),
];
const textOut = socket('text', 'Text', 'text');
for (const t of [...typeTools, 'textMask', 'verticalMask'] as ArtTool[]) {
  const area = t === 'areaText' || t === 'verticalArea',
    onPath = t === 'pathText' || t === 'verticalPath',
    mask = t === 'textMask' || t === 'verticalMask',
    touch = t === 'touchText';
  add(
    t,
    mask
      ? 'Use type as an alpha mask. Feed Mask to a drawing node or send the cutout to Image Output.'
      : onPath
        ? 'Lay out individual glyphs on a connected path or a generated curve.'
        : touch
          ? 'Offset, rotate or scale one character without changing the text.'
          : area
            ? 'Fit and wrap the text inside a rectangular area.'
            : 'Set text, font, size and spacing. Feed the text or rendered image into another node.',
    {
      Quick: [
        text('text', 'Text', 'Alpha0'),
        ...(onPath ? [geo] : mask ? [image] : []),
        ...(mask ? [] : [colorA]),
        ...typography.slice(0, 3),
      ],
      Layout: [
        ...position,
        typography[3],
        ...(area ? size(410, 284) : onPath ? [pct('amount', 'Start %', 0)] : []),
      ],
      Details: touch
        ? [
            int('glyph', 'Letter #', 2, 1, 512),
            n('dx', 'Move X'),
            n('dy', 'Move Y', -28),
            n('angle', 'Turn °', -16),
            n('scale', 'Scale %', 145, 0, 3000),
          ]
        : mask
          ? [grow, feather, check('invert', 'Invert mask')]
          : [opacity],
    },
    [image, ...(mask ? [alpha] : []), textOut]
  );
}
for (const t of ['sample', 'directColor'] as const)
  add(
    t,
    t === 'sample'
      ? 'Read an alpha-weighted color sample with separate RGB outputs.'
      : 'Read a color from an image or vector shape at X/Y. Reuse its color socket as paint.',
    {
      Quick: [
        image,
        geo,
        socket('position', 'Position', 'vec2'),
        ...xy,
        int('size', 'Sample px', t === 'sample' ? 9 : 1, 1, 63),
      ],
    },
    [
      socket('color', 'Color', 'color'),
      socket('alpha', 'Alpha %'),
      ...(t === 'sample' ? [socket('r', 'Red'), socket('g', 'Green'), socket('b', 'Blue')] : []),
    ]
  );
add(
  'measure',
  'Return perimeter, area and angle of the first path. With no path, measure the line between two points.',
  {
    Quick: [
      geo,
      socket('position', 'Start', 'vec2'),
      socket('end', 'End', 'vec2'),
      ...endpoints,
    ],
  },
  [
    socket('length', 'Length px'),
    socket('area', 'Area px²'),
    socket('angle', 'Angle °'),
    socket('width', 'Width'),
    socket('height', 'Height'),
    socket('position', 'Start', 'vec2'),
    socket('end', 'End', 'vec2'),
    textOut,
  ]
);
add(
  'dimension',
  'Build a dimension line and numeric label. Image includes text, Geometry has editable ticks.',
  {
    Quick: [
      socket('position', 'Start', 'vec2'),
      socket('end', 'End', 'vec2'),
      ...endpoints,
      select('mode', 'Measure', ['Distance', 'Angle', 'Radius']),
    ],
    Paint: [colorA, n('size', 'Type size px', 28, 1, 1000), n('weight', 'Line px', 3, 0, 100)],
  },
  [...vector, socket('value', 'Measure'), textOut]
);
add(
  'note',
  'Pass a note as text, or deliberately route its labeled marker as an image.',
  { Quick: [text('text', 'Note', 'Focus here'), ...xy, colorA, n('size', 'Type size px', 35, 1, 500)] },
  [image, textOut]
);
add(
  'count',
  'Count paths or vertices. The image socket labels their positions; the count can drive another node.',
  {
    Quick: [
      geo,
      select('mode', 'Count', ['Paths', 'Vertices']),
      int('start', 'Start at', 1, 0, 9999),
      colorA,
      n('size', 'Type size px', 25, 1, 300),
    ],
  },
  [image, socket('count', 'Count'), textOut]
);

// Alpha is transported as an ordinary Image. This lets an arbitrary image
// branch, a shaped path, or a chain of masks drive the exact same tool.
for (const t of ['artboard', 'slice', 'sliceSelect', 'printTile', 'frame', 'crop', 'cropPlane'] as const) {
  const tiles = t === 'printTile',
    quad = t === 'cropPlane',
    index = t === 'sliceSelect';
  add(
    t,
    quad
      ? 'Rectify an ordered four-corner path or four x,y pairs. Image is the corrected crop.'
      : tiles
        ? 'Divide the frame into tiles. Select the numbered tile to isolate in Image.'
        : index
          ? 'Isolate one slice of a geometry stream, using its bounds as a mask.'
          : t === 'frame'
            ? 'Clip the incoming image to a rectangle, ellipse or closed path.'
            : `Define a ${toolbox[t].name.toLowerCase()} in graph pixels. Mask and frame paths are reusable; Image clips the source.`,
    {
      Quick: [
        image,
        ...(quad || index || t === 'frame' ? [geo] : []),
        ...(tiles
          ? [
              int('cols', 'Columns', 3, 1, 10),
              int('rows', 'Rows', 2, 1, 10),
              int('index', 'Tile #', 1, 1, 100),
            ]
          : index
            ? [idx]
            : quad
              ? [pointList('Corners', '-106,-105 146,-72 177,103 -168,103')]
              : [
                  ...size(),
                  ...(t === 'frame'
                    ? [edge]
                    : t === 'artboard'
                      ? [color('color', 'Paper', '#fff6e4'), opacity]
                      : t === 'crop'
                        ? [check('center', 'Recenter', true)]
                        : []),
                ]),
      ],
      Layout: quad || tiles ? [] : index ? [n('margin', 'Margin px', 0, -10000, 10000)] : xy,
    },
    [image, alpha, geo, socket('width', 'Width px'), socket('height', 'Height px')]
  );
}
for (const t of [
  'rectSelect',
  'ovalSelect',
  'rowSelect',
  'colSelect',
  'lasso',
  'polyLasso',
  'magnet',
  'objectSelect',
  'quick',
  'wand',
] as const) {
  const wand = t === 'wand',
    quick = t === 'quick',
    obj = t === 'objectSelect',
    area = ['rectSelect', 'ovalSelect', 'objectSelect'].includes(t),
    loop = ['lasso', 'polyLasso', 'magnet'].includes(t);
  const fields: Row[] = loop
    ? [
        geo,
        pointList('X,Y pairs', '-180,24 -60,-94 110,-78 165,85 0,126'),
        ...(t === 'magnet' ? [int('radius', 'Edge radius', 10, 1, 30)] : []),
      ]
    : area
      ? [...xy, ...size(265, 180), ...(obj ? [tol] : [])]
      : wand
        ? [geo, ...xy, tol, contiguous]
        : quick
          ? [geo, ...xy, tol]
          : t === 'rowSelect'
            ? [xy[1]]
            : [xy[0]];
  add(
    t,
    wand
      ? 'Select a contiguous color or all similar pixels. With paths, isolate matching fills.'
      : obj
        ? 'Detect the subject against the colors on the edges of the selection box.'
        : quick
          ? 'Grow an adaptive selection from a point or a path of seed points.'
          : t === 'magnet'
            ? 'Snap a connected contour or x,y list to high-contrast edges.'
            : `Build a ${toolbox[t].name.toLowerCase()} mask. Route Mask to paint or Image to use the cutout.`,
    { Quick: [image, ...fields], Mask: maskPage },
    [
      alpha,
      image,
      ...(quick || obj
        ? []
        : t === 'magnet'
          ? [path('geometry', 'Guide')]
          : wand
            ? [path('geometry', 'Matched paths')]
            : [geo]),
    ]
  );
}
const blend = [select('blend', 'Blend', blends), check('lock', 'Lock alpha')];
add(
  'bucket',
  'Flood matching pixels with color, gradient or pattern. No image creates a new field.',
  {
    Quick: [image, alpha, select('fill', 'Fill', ['Color', 'Gradient', 'Pattern']), colorA, tol, contiguous],
    Paint: [colorB, gradient, pattern, opacity, ...blend],
    Path: [n('x', 'Seed X'), n('y', 'Seed Y'), n('endX', 'End X', 200), n('endY', 'End Y', 100)],
  },
  [image]
);
add(
  'magicErase',
  'Erase pixels matching the seed color within the optional mask.',
  { Quick: [image, alpha, ...xy, tol, contiguous], Details: [opacity] },
  [image]
);
for (const t of ['patch', 'aware'] as const)
  add(
    t,
    t === 'aware'
      ? 'Move selected pixels and repair the hole beneath them. A box is used when Mask is empty.'
      : 'Repair a masked area with texture from an offset in the source or with a pattern.',
    {
      Quick: [
        image,
        alpha,
        ...offset,
        ...(t === 'aware'
          ? [check('copy', 'Copy only')]
          : [select('patch', 'Source', ['Sample', 'Pattern']), pattern]),
      ],
      Layout: [...xy, ...size(102, 90)],
      Paint: t === 'patch' ? [colorA, colorB] : [],
    },
    [image]
  );
const brushNotes: Partial<Record<ArtTool, string>> = {
  pxBrush: 'Paint a pressure ramp along Geometry or between two endpoints. Mask accepts any alpha image.',
  pxPencil: 'Draw a hard pixel line. Diameter 1 uses a connected one-pixel grid walk.',
  replaceColor: 'Recolor pixels similar to the start sample while retaining light and shade.',
  mixer: 'Pick up and blend color from the image while moving along a path.',
  eraser: 'Erase along Geometry or an endpoint stroke, restricted by Mask.',
  bgErase: 'Erase the sampled background along the stroke and protect contrasting edges.',
  spot: 'Find nearby texture and repair the painted area.',
  healing: 'Clone texture from an offset, matching local light and color.',
  redEye: 'Neutralize excess red within the brush stroke.',
  clone: 'Duplicate pixels from a fixed offset along a path.',
  pattern: 'Stamp a repeating two-color motif or a wired texture along a path.',
  history: 'Restore from the Reference image along a stroke. Wire the unedited source as Reference.',
  artHistory: 'Restore painterly dabs of a Reference image into this branch.',
  blurBrush: 'Soften a local area. Drive the blur radius, strength or stroke with wires.',
  sharpen: 'Enhance local contrast inside the brush footprint.',
  smudge: 'Drag neighboring pixels along a path.',
  dodge: 'Lighten a selected tonal range along a path.',
  burn: 'Darken a selected tonal range along a path.',
  sponge: 'Increase or decrease saturation in a tonal range.',
};
export const rasterTools = Object.keys(brushNotes) as ArtTool[];
for (const t of rasterTools) {
  const pencil = t === 'pxPencil',
    paint = pixelBrushes.includes(t) || t === 'pattern',
    tone = ['dodge', 'burn', 'sponge'].includes(t),
    history = ['history', 'artHistory'].includes(t),
    filter = ['blurBrush', 'sharpen'].includes(t);
  const particular: Row[] = [
    ...(t === 'pattern' ? [colorB, pattern, img('tile', 'Tile image')] : []),
    ...(['clone', 'healing'].includes(t)
      ? [n('sourceX', 'Sample ΔX', -64), n('sourceY', 'Sample ΔY', 32)]
      : []),
    ...(['bgErase', 'replaceColor'].includes(t) ? [tol] : []),
    ...(filter ? [int('blurSize', 'Filter px', 3, 1, 32)] : []),
    ...(tone ? [select('tone', 'Tones', ['All', 'Highlights', 'Midtones', 'Shadows'])] : []),
    ...(t === 'sponge' ? [check('reverse', 'Saturate')] : []),
    ...(adjustments.includes(t) || t === 'mixer' ? [pct('flow', 'Strength %', 70)] : []),
    ...(['pxBrush', 'pxPencil', 'pattern'].includes(t) ? blend : []),
  ];
  add(
    t,
    brushNotes[t]!,
    {
      Quick: [
        image,
        ...(history ? [img('old', 'Reference')] : []),
        path('geometry', 'Path'),
        alpha,
        n('size', 'Diameter px', pencil ? 1 : 52, 1, 500),
        ...(paint ? [colorA] : []),
        opacity,
      ],
      Details: particular,
      Brush: [
        ...(pencil
          ? []
          : [
              pct('hard', 'Hardness %', 74),
              select('nib', 'Tip', tips),
              n('tilt', 'Angle °', -35, -180, 180),
              n('gap', 'Spacing %', 16, 1, 200),
            ]),
        ...widthPair,
      ],
      Path: [...endpoints, mirror],
    },
    [image]
  );
}

export const drawingNodes = Object.fromEntries(
  drawingTools.map((t) => {
    const def = table.get(t);
    if (!def) throw new Error(`Drawing node not registered: ${t}`);
    return [drawKind(t), def];
  })
) as Record<DrawKind, DrawSpec>;
export const isDrawing = (kind: string): kind is DrawKind => Object.hasOwn(drawingNodes, kind);
export const drawingSpec = (kind: string) => (isDrawing(kind) ? drawingNodes[kind] : undefined);
export function drawNumber(p: Port, v: number) {
  const [lo, hi, whole] = p.range ?? [-1e7, 1e7, false];
  const x = clamp(Number.isFinite(v) ? v : Number(p.initial) || 0, lo, hi);
  return whole ? Math.round(x) : x;
}
