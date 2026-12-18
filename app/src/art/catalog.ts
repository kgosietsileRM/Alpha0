/** One identity per interaction. Shared tools don't need copies in each workspace. */
const tool = (name: string, icon: string, hint: string, key = '', aliases = '') => ({
  name,
  icon,
  hint,
  key,
  aliases,
  label: name + ' Tool',
});
export const catalog = {
  select: tool(
    'Selection',
    'MousePointer2',
    'Select and move artwork. Shift adds to the selection; Alt-drag to resize.',
    'V',
    'Move'
  ),
  direct: tool(
    'Direct Selection',
    'MousePointer',
    'Drag an anchor, handle or path segment without changing the anchor type.',
    'Alt+A'
  ),
  pathSelect: tool(
    'Path Selection',
    'SplinePointer',
    'Drag one complete path inside a compound vector object.'
  ),
  groupPick: tool(
    'Group Selection',
    'Group',
    'Click a child. Click again to step out through its nested groups.'
  ),
  wand: tool(
    'Magic Wand',
    'WandSparkles',
    'Vector: match fill, stroke or opacity. Pixel: select similar pixels. Shift adds; Alt subtracts.',
    'Y'
  ),
  lasso: tool(
    'Lasso',
    'Lasso',
    'Draw a loop around objects or pixels. Shift adds and Alt subtracts.',
    'Alt+L',
    'Freehand selection'
  ),
  hand: tool('Hand', 'Hand', 'Drag to pan the canvas. Middle drag also pans.', 'H'),
  viewRotate: tool(
    'Rotate View',
    'Rotate3d',
    'Drag horizontally to turn the view. Shift snaps. Double-click to reset.',
    'Alt+H'
  ),
  zoomTool: tool('Zoom', 'ZoomIn', 'Click to zoom in; Alt-click to zoom out. Drag a box to zoom to it.', 'Z'),
  directColor: tool(
    'Eyedropper',
    'Pipette',
    'Sample the visible image. Shift also applies the color to the selected vector or type.',
    'I'
  ),
  sample: tool(
    'Color Sampler',
    'TestTubes',
    'Click to place up to four numbered samples. Drag a sample to move it.'
  ),
  measure: tool(
    'Measure',
    'Ruler',
    'Drag to measure length and angle. Click a path for area and perimeter.',
    '',
    'Ruler'
  ),
  dimension: tool(
    'Dimension',
    'DraftingCompass',
    'Drag to add an editable linear, angular or radial dimension to the artwork.'
  ),
  note: tool('Note', 'StickyNote', 'Click to write a canvas note. Click its numbered marker to edit it.'),
  count: tool('Count', 'ListOrdered', 'Click to add a numbered marker. Alt-click a marker to remove it.'),
  artboard: tool(
    'Artboard',
    'PanelsTopLeft',
    'Draw or drag an artboard. Pull a corner to resize it. Open Areas to export.',
    'Shift+O'
  ),
  slice: tool(
    'Slice',
    'Slice',
    'Drag to define a named PNG export region. Draw more to make a set.',
    'Alt+K'
  ),
  sliceSelect: tool(
    'Slice Selection',
    'MousePointerClick',
    'Move or resize a slice, print region or artboard. Double-click to edit.',
    '',
    'Slice Select'
  ),
  printTile: tool(
    'Print Tiling',
    'Printer',
    'Drag out the printable area or move its origin. Open Areas to preview or print.'
  ),
  perspGrid: tool(
    'Perspective Grid',
    'Grid3x3',
    'Drag the horizon, base or vanishing points. Use settings for spacing and visibility.',
    'Alt+P'
  ),
  perspSelect: tool(
    'Perspective Selection',
    'BoxSelect',
    'Drag artwork onto the active plane. Shift swaps sides. Alt-click releases perspective.',
    'Alt+V'
  ),
  custom: tool(
    'Custom Shape',
    'Heart',
    'Drag to draw the selected editable silhouette. Shift makes the bounds square.'
  ),
  spray: tool(
    'Symbol Sprayer',
    'SprayCan',
    'Pick a symbol in Symbols, then brush to scatter instances. Alt removes instances.',
    'Shift+S'
  ),
  shiftSymbols: tool('Symbol Shifter', 'Move', 'Drag to reposition instances inside the brush.'),
  scrunch: tool('Symbol Scruncher', 'Shrink', 'Pull symbols together. Hold Alt to spread them apart.'),
  sizeSymbols: tool('Symbol Sizer', 'Scaling', 'Grow nearby symbols. Alt makes them smaller.'),
  spinSymbols: tool('Symbol Spinner', 'RotateCw', 'Turn nearby symbols. Alt reverses the rotation.'),
  stain: tool(
    'Symbol Stainer',
    'Paintbrush',
    'Brush the foreground tint into symbol fills. Alt restores their original color.'
  ),
  screenSymbols: tool('Symbol Screener', 'Blend', 'Fade instances under the brush. Alt brings them back.'),
  styleSymbols: tool(
    'Symbol Styler',
    'SwatchBook',
    'Brush the selected Graphic Style onto instances. Alt clears the style.'
  ),
  columns: tool(
    'Column Graph',
    'ChartColumn',
    'Drag the chart bounds, then enter category names and values.',
    'J',
    'Chart vertical'
  ),
  stackColumns: tool(
    'Stacked Column Graph',
    'ChartColumnStacked',
    'Drag a chart box to stack several series in each column.'
  ),
  bars: tool('Bar Graph', 'ChartBar', 'Drag to create grouped horizontal bars.'),
  stackBars: tool('Stacked Bar Graph', 'ChartBarStacked', 'Drag to create horizontal stacked bars.'),
  linePlot: tool('Line Graph', 'ChartLine', 'Drag a chart box to connect your data points.'),
  areaPlot: tool('Area Graph', 'ChartArea', 'Drag to display filled areas between each series and zero.'),
  scatter: tool(
    'Scatter Graph',
    'ChartScatter',
    'Drag to plot numeric X and Y pairs. The first column is X.'
  ),
  pie: tool('Pie Graph', 'ChartPie', 'Drag to compare non-negative values of the first series as slices.'),
  radar: tool('Radar Graph', 'Radar', 'Drag to compare categories on axes radiating from the center.'),
  gradient: tool(
    'Gradient',
    'Blend',
    'Drag from the first color to the second. Choose the gradient shape in settings.',
    'Alt+G'
  ),
  mesh: tool(
    'Mesh',
    'Grid2x2Plus',
    'Click a filled shape to add a color node. Drag a node to contour the blend. Alt-click to remove.'
  ),
  builder: tool(
    'Shape Builder',
    'Combine',
    'Drag through overlapping shapes to merge. Alt subtracts. Click to use selected shapes.',
    'Alt+M'
  ),
  liveFill: tool(
    'Live Paint Bucket',
    'PaintBucket',
    'Click a bounded face to paint with a flat color, gradient or pattern.',
    'Alt+F'
  ),
  livePick: tool(
    'Live Paint Selection',
    'Scan',
    'Pick a face or line to adjust its color. Shift adds another element.',
    'Shift+L'
  ),
  text: tool(
    'Type',
    'Type',
    'Click for point text or drag an area. Change text later in Appearance.',
    'T',
    'Horizontal Type'
  ),
  areaText: tool(
    'Area Type',
    'TextSelect',
    'Click a closed shape to flow text inside it, or drag to create a text frame.'
  ),
  pathText: tool(
    'Type on a Path',
    'Spline',
    'Click a path to flow editable text along its contour.',
    '',
    'Type on path'
  ),
  verticalText: tool(
    'Vertical Type',
    'Columns2',
    'Click to place a vertical line of type, or drag a column.'
  ),
  verticalArea: tool(
    'Vertical Area Type',
    'PanelRight',
    'Click a shape or drag a box to set vertical text within it.'
  ),
  verticalPath: tool(
    'Vertical Type on a Path',
    'Route',
    'Click a path to place upright characters along its curve.'
  ),
  touchText: tool(
    'Touch Type',
    'CaseSensitive',
    'Drag a letter. Shift scales and Alt rotates it. Use Type settings to reset a letter.',
    'Shift+T'
  ),
  rotateArt: tool(
    'Rotate',
    'RotateCw',
    'Drag around the pivot. Click to place a new pivot. Shift snaps to 15°.',
    'Alt+R'
  ),
  reflect: tool(
    'Reflect',
    'FlipHorizontal2',
    'Drag a mirror axis from a reference point. Click for a horizontal flip.',
    'Alt+O'
  ),
  scaleArt: tool(
    'Scale',
    'Scaling',
    'Drag away from the pivot to enlarge. Shift keeps proportions; click sets the pivot.',
    'Alt+S'
  ),
  shear: tool(
    'Shear',
    'MoveDiagonal',
    'Drag horizontally to slant an object. Click to place a reference point.'
  ),
  reshape: tool(
    'Reshape',
    'GitPullRequest',
    'Drag part of a path. Nearby points follow with a smooth falloff.'
  ),
  width: tool(
    'Width',
    'PenLine',
    'Pull outward from a stroke to set width at that position. Alt clears width marks.',
    'Shift+W'
  ),
  puppet: tool(
    'Puppet Warp',
    'Waypoints',
    'Click or drag to place a pin. Drag its head to bend artwork. Alt-click removes a pin.'
  ),
  free: tool(
    'Free Transform',
    'Scan',
    'Move, drag a corner to scale, Shift for proportional, Alt for rotation, Ctrl to distort. Side handles shear.',
    'Alt+E'
  ),
  warp: tool(
    'Warp',
    'Waves',
    'Push a vector contour along your stroke. Adjust the brush radius in settings.',
    'Shift+R'
  ),
  twirl: tool('Twirl', 'Tornado', 'Twist a contour around the brush. Alt reverses.'),
  pucker: tool('Pucker', 'Minimize2', 'Draw nearby points inward.'),
  bloat: tool('Bloat', 'Maximize2', 'Push nearby points out from the brush.'),
  scallop: tool('Scallop', 'Cloud', 'Add rounded projections along the contour.'),
  crystal: tool('Crystallize', 'Sparkles', 'Brush faceted spikes onto a contour.'),
  wrinkle: tool('Wrinkle', 'Activity', 'Brush small, irregular ridges along a contour.'),
  blendArt: tool(
    'Blend',
    'Blend',
    'Click two vector shapes to add editable intermediate paths and colors.',
    'W'
  ),
  subtract: tool(
    'Vector Eraser',
    'Eraser',
    'Brush through vector fills and strokes to remove the parts under your brush.',
    'Shift+E'
  ),
  scissors: tool('Scissors', 'Scissors', 'Click a segment or an anchor to split a path.', 'Alt+C'),
  knife: tool('Knife', 'Slice', 'Draw through artwork or text to separate the pieces onto their own layers.'),
  along: tool(
    'Objects on Path',
    'Route',
    'Pick an object, then click a path to place aligned copies along it.'
  ),
  rectSelect: tool(
    'Rectangular Marquee',
    'SquareDashed',
    'Drag a pixel selection. Shift adds and Alt subtracts.',
    '',
    'Rectangle selection'
  ),
  ovalSelect: tool('Elliptical Marquee', 'CircleDashed', 'Drag an elliptical pixel selection.'),
  rowSelect: tool('Single Row Marquee', 'SeparatorHorizontal', 'Click to select one pixel row.'),
  colSelect: tool('Single Column Marquee', 'SeparatorVertical', 'Click to select one pixel column.'),
  polyLasso: tool(
    'Polygonal Lasso',
    'LassoSelect',
    'Click corners. Click the first point or press Enter to close. Escape cancels.'
  ),
  magnet: tool(
    'Magnetic Lasso',
    'Magnet',
    'Draw around an edge to snap the selection to nearby changes in color or alpha.'
  ),
  quick: tool(
    'Quick Selection',
    'Brush',
    'Brush inside a region to grow an edge-aware selection. Alt removes pixels.'
  ),
  objectSelect: tool(
    'Object Selection',
    'ScanSearch',
    'Box the subject to isolate it using local edges and background colors. Click a region for a color selection.'
  ),
  crop: tool(
    'Crop',
    'Crop',
    'Drag to crop the active image or painting. Content outside the box becomes transparent.'
  ),
  cropPlane: tool(
    'Perspective Crop',
    'ScanLine',
    'Drag a box and adjust its four corners. Choose Apply to straighten and crop.'
  ),
  frame: tool(
    'Frame',
    'ImagePlus',
    'Draw a rectangular or oval frame. Choose an image now or place one later.'
  ),
  spot: tool(
    'Spot Healing Brush',
    'Bandage',
    'Paint over a blemish to rebuild it from surrounding pixels.',
    'Alt+J'
  ),
  healing: tool(
    'Healing Brush',
    'HeartPulse',
    'Alt-click a sample, then brush to blend its texture with the destination.'
  ),
  patch: tool(
    'Patch',
    'BadgeCheck',
    'Select a repair area and drag it onto clean texture. Without a selection, drag from the blemish to a sample.'
  ),
  aware: tool(
    'Content-Aware Move',
    'MoveRight',
    'Select pixels first, then drag them. The source is filled from nearby edges.'
  ),
  redEye: tool('Red Eye', 'Eye', 'Paint over red pupils to neutralize the red reflection.'),
  clone: tool('Clone Stamp', 'Stamp', 'Alt-click a source or use Set source, then paint a copy.'),
  pattern: tool('Pattern Stamp', 'Grid2x2', 'Paint repeating dots, checks, stripes or a saved selection.'),
  history: tool(
    'History Brush',
    'History',
    'Brush from a saved snapshot or the surface before your last pixel edit.'
  ),
  artHistory: tool('Art History Brush', 'Palette', 'Repaint snapshot colors in short painterly dabs.'),
  pxBrush: tool(
    'Brush',
    'Brush',
    'Paint soft or hard strokes with the foreground color inside the selection.',
    '',
    'Pixel brush'
  ),
  pxPencil: tool('Pixel Pencil', 'Pencil', 'Paint hard-edged strokes on the pixel grid.'),
  replaceColor: tool(
    'Color Replacement',
    'Paintbrush',
    'Paint over the sampled color to replace it while preserving light and shade.'
  ),
  mixer: tool('Mixer Brush', 'PaintRoller', 'Drag to pick up, mix and lay down color.'),
  eraser: tool(
    'Eraser',
    'Eraser',
    'Erase pixels to transparency on the current paint exposure.',
    'E',
    'Pixel eraser'
  ),
  bgErase: tool(
    'Background Eraser',
    'Eraser',
    'Drag over a background color to erase similar pixels under the brush.'
  ),
  magicErase: tool(
    'Magic Eraser',
    'Sparkles',
    'Click an area to erase connected similar pixels to transparency.',
    ''
  ),
  bucket: tool(
    'Paint Bucket',
    'PaintBucket',
    'Click to flood a region with color or pattern. For a gradient, drag from the region to set its reach.'
  ),
  blurBrush: tool('Blur', 'Droplet', 'Brush across pixels to soften detail.'),
  sharpen: tool('Sharpen', 'Triangle', 'Paint local contrast back into soft edges.'),
  smudge: tool('Smudge', 'Fingerprint', 'Drag pixels in the direction of the brush.'),
  dodge: tool('Dodge', 'Sun', 'Lighten pixels under the brush.'),
  burn: tool('Burn', 'Moon', 'Darken pixels under the brush.'),
  sponge: tool('Sponge', 'Contrast', 'Reduce saturation or hold Alt to intensify color.'),
  textMask: tool(
    'Horizontal Type Mask',
    'TextCursorInput',
    'Click and enter text to create a text-shaped pixel selection.'
  ),
  verticalMask: tool(
    'Vertical Type Mask',
    'TextCursor',
    'Click to select pixels through a vertical text mask.'
  ),
} as const;
export type ArtTool = keyof typeof catalog;
export function isArt(v: string): v is ArtTool {
  return Object.hasOwn(catalog, v);
}
export const graphs: ArtTool[] = [
  'columns',
  'stackColumns',
  'bars',
  'stackBars',
  'linePlot',
  'areaPlot',
  'scatter',
  'pie',
  'radar',
];
export const symbols: ArtTool[] = [
  'spray',
  'shiftSymbols',
  'scrunch',
  'sizeSymbols',
  'spinSymbols',
  'stain',
  'screenSymbols',
  'styleSymbols',
];
export const liquids: ArtTool[] = ['warp', 'twirl', 'pucker', 'bloat', 'scallop', 'crystal', 'wrinkle'];
export const typeTools: ArtTool[] = [
  'text',
  'areaText',
  'pathText',
  'verticalText',
  'verticalArea',
  'verticalPath',
  'touchText',
];
export const areas: ArtTool[] = ['artboard', 'slice', 'sliceSelect', 'printTile'];
export const adjustments: ArtTool[] = ['blurBrush', 'sharpen', 'smudge', 'dodge', 'burn', 'sponge'];
export const heals: ArtTool[] = ['spot', 'healing', 'patch', 'aware', 'redEye'];
export const stamps: ArtTool[] = ['clone', 'pattern', 'history', 'artHistory'];
export const masks: ArtTool[] = [
  'rectSelect',
  'ovalSelect',
  'rowSelect',
  'colSelect',
  'polyLasso',
  'magnet',
  'quick',
  'objectSelect',
  'textMask',
  'verticalMask',
];
export const pixelBrushes: ArtTool[] = ['pxBrush', 'pxPencil', 'replaceColor', 'mixer'];
export const pixelOnly: ArtTool[] = [
  ...adjustments,
  ...heals,
  ...stamps,
  ...masks,
  ...pixelBrushes,
  'crop',
  'cropPlane',
  'bucket',
  'bgErase',
  'magicErase',
];
export const shared: ArtTool[] = [
  'select',
  'hand',
  'zoomTool',
  'viewRotate',
  'directColor',
  'sample',
  'measure',
  'note',
  'count',
  'dimension',
  ...areas,
  'frame',
  'lasso',
  'wand',
  'gradient',
  ...typeTools,
  'direct',
  'pathSelect',
  'groupPick',
  'eraser',
];
export const brushTools: ArtTool[] = [
  ...liquids,
  ...symbols,
  ...heals.filter((t) => t !== 'aware'),
  ...stamps,
  ...adjustments,
  ...pixelBrushes,
  'eraser',
  'bgErase',
  'reshape',
  'puppet',
  'quick',
  'subtract',
];
export type Family = { id: string; name: string; ids: ArtTool[]; extended: true };
const g = (id: string, name: string, ids: ArtTool[]): Family => ({ id, name, ids, extended: true });
export const selection = g('selectMore', 'Selection & move', [
  'select',
  'direct',
  'pathSelect',
  'groupPick',
  'wand',
  'lasso',
]);
export const navigate = g('navigate', 'Navigation', ['hand', 'zoomTool', 'viewRotate']);
const utils = g('sampleMore', 'Sample & measure', [
  'directColor',
  'sample',
  'measure',
  'dimension',
  'note',
  'count',
]);
const regions = g('regions', 'Artboards & export', [...areas, 'frame']);
export const vectorGroups = [
  selection,
  navigate,
  g('fills', 'Color & construction', ['gradient', 'mesh', 'builder', 'liveFill', 'livePick', 'custom']),
  g('typography', 'Typography', typeTools),
  g('transform', 'Transform', [
    'free',
    'rotateArt',
    'reflect',
    'scaleArt',
    'shear',
    'reshape',
    'width',
    'puppet',
  ]),
  g('liquify', 'Liquify', liquids),
  g('cut', 'Cut & arrange', ['scissors', 'knife', 'subtract', 'blendArt', 'along']),
  g('symbolism', 'Symbols', symbols),
  g('graphs', 'Graphs', graphs),
  g('perspective', 'Perspective', ['perspGrid', 'perspSelect']),
  regions,
  utils,
];
export const pixelGroups = [
  g('movePixels', 'Move & select', [
    'select',
    'objectSelect',
    'quick',
    'wand',
    'direct',
    'pathSelect',
    'groupPick',
  ]),
  navigate,
  g('marquee', 'Marquee', masks.slice(0, 4)),
  g('lassos', 'Lassos', ['lasso', 'polyLasso', 'magnet']),
  g('pixels', 'Pixel brushes', pixelBrushes),
  g('erasers', 'Erasers', ['eraser', 'bgErase', 'magicErase']),
  g('color', 'Color', ['gradient', 'bucket']),
  g('repair', 'Retouching', heals),
  g('stamps', 'Stamp & history', stamps),
  g('adjust', 'Local adjustments', adjustments),
  g('trimming', 'Crop & frames', ['crop', 'cropPlane', 'frame']),
  g('maskType', 'Text & masks', [
    'text',
    'verticalText',
    'textMask',
    'verticalMask',
    ...typeTools.filter((t) => t !== 'text' && t !== 'verticalText'),
  ]),
  g('areas', 'Artboards & export', areas),
  utils,
];
export const families = (mode: 'vector' | 'pixel') => (mode === 'pixel' ? pixelGroups : vectorGroups);
export const artKeys = () =>
  (Object.keys(catalog) as ArtTool[])
    .filter((t) => !['select', 'hand', 'text', 'eraser'].includes(t))
    .map((t) => [catalog[t].label, catalog[t].key, 'art-tool', t]);
