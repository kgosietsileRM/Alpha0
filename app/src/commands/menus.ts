import { maximized } from '@/timeline/maximized';
import { canRig, drawingOwner } from '@/flat/context';
import { ownerOf } from '@/nodes/graph';
import { easeKey } from '@/app/inspector';
import { pop, type MenuEntries } from '@/app/overlays';
import { type Anchor } from '@/commands/registry';
import { EASE, modes, types } from '@/model/constants';
import { trackLabel } from '@/model/tracks';
import { L, cur, scene } from '@/state/access';
import { editor, patchUI, readUI, resetSelection, selectLayer, workingProject } from '@/state/editor';
import { timelineVisible } from '@/state/view';
import { quickSelection } from '@/timeline/gestures';
import { useDesk } from '@/reel/desk';

/* Commands are shared by toolbars, context menus, search and shortcuts. */
export const at = (e: Anchor = null) =>
  (e && 'savedRect' in e ? e.savedRect : undefined) || e || { x: innerWidth / 2 - 115, y: innerHeight / 3 };
export const newItems = () => [
  ['Draw layer · group', 'new-layer', 'PencilRuler', '', 'drawing'],
  ['Vector stroke', 'new-layer', 'PenTool', '', 'vector'],
  ['Shape', 'new-layer', 'Shapes', 'Q', 'shape'],
  ['Text', 'new-layer', 'Type', 'T', 'text'],
  ['Solid', 'new-layer', 'Square', '', 'solid'],
  ['Video…', 'new-layer', 'Clapperboard', '', 'video'],
  '-',
  ['Adjustment layer', 'new-layer', 'Blend', '', 'adjust'],
  ['Null object', 'new-layer', 'SquareDashed', '', 'null'],
  ['3D & Parallax', 'space-menu', 'Box', '›'],
  ['Camera', 'new-layer', 'Video', '', 'camera'],
  ['Bone', 'new-layer', 'Bone', '', 'bone'],
  ['Guide layer', 'new-layer', 'Scan', '', 'guide'],
  ['Group', 'new-layer', 'FolderPlus', '', 'group'],
  ['Add Node Graph Layer', 'new-layer', 'Workflow', '', 'nodes'],
  ['Composition…', 'scene-settings', 'Clapperboard', '', 'scene'],
  '-',
  ['Media or 3D model…', 'import', 'Import', 'Ctrl I'],
];
export const spaceMenuRows = () => [
  'Scene tools',
  ['New 3D scene…', 'space-new', 'Clapperboard'],
  ['Import 3D model…', 'space-import', 'Import'],
  ['Block primitive', 'block-menu', 'Box', '›'],
  ['Lighting studio…', 'space-lighting', 'Sun'],
  ['Light', 'light-menu', 'Lightbulb', '›'],
  ['Environment', 'space-add', 'Sunset', '', 'World'],
  '-',
  ['Director…', 'space-director', 'Film', 'Shift D'],
  ['Camera shots…', 'space-shots', 'Clapperboard'],
  ['Focus & depth', 'space-lens', 'Crosshair', 'Shift P'],
  ['3D Camera', 'space-add', 'Camera', '', 'Camera'],
  ['Multiplane setup…', 'multiplane', 'Layers'],
  ['Make 2.5D cards', 'space-card', 'SquareStack'],
  ['Controller', 'space-add', 'Crosshair', '', 'Control'],
  ['Bone chain & IK…', 'space-chain', 'Bone'],
  '-',
  ['Build 3D node graph…', 'space-graph', 'Workflow'],
  ['3D render settings…', 'space-render', 'Aperture'],
];
const layerItems = () => [
  ['Drawing tools', 'ink-shelf', 'PenTool'],
  ['New layer', 'add-menu', 'Plus', '›'],
  ['3D & Parallax', 'space-menu', 'Box', '›'],
  canRig(cur()) && [cur()?.skeleton ? 'Toggle bone rig' : 'Add bone rig', 'rig-toggle', 'Bone'],
  !scene().character &&
    !!drawingOwner(scene(), cur()) && ['Convert draw group to asset…', 'asset-create', 'PackageOpen'],
  !scene().character &&
    !!cur()?.nodeGraph && ['Convert node graph to asset…', 'node-asset-create', 'Workflow'],
  scene().character && ['New asset property…', 'source-control', 'SlidersHorizontal'],
  workingProject().scenes[cur()?.child || '']?.character && [
    'Asset controls',
    'panel',
    'ScanFace',
    '',
    'character',
  ],
  cur()?.space && ['3D object actions', 'space-actions', 'Move3d', '›'],
  !!ownerOf(scene(), cur()?.id) && ['Open Node Graph', 'open-nodes', 'Workflow', '6', cur()?.id],
  cur()?.nodeGraph && [
    'Add layers to graph…',
    'node-members',
    'FolderInput',
    '',
    cur()?.id,
    false,
    cur()?.lock,
  ],
  !cur()?.nodeGraph &&
    !!ownerOf(scene(), cur()?.id) && [
      'Remove from graph',
      'node-detach',
      'FolderOutput',
      '',
      ownerOf(scene(), cur()?.id)?.id + ':' + cur()?.id,
    ],
  ['Export selected layers as asset…', 'export-asset', 'FileDown'],
  ['Rename…', 'rename', 'Pencil', 'Enter'],
  ['Layer color', 'label-color', 'Palette', '›'],
  ['Duplicate', 'duplicate', 'CopyPlus', 'Ctrl D'],
  ['Delete', 'delete', 'Trash2', 'Del'],
  '-',
  ['Timing & speed…', 'timing', 'Timer'],
  ['Trim & split', 'trim-menu', 'Scissors', '›'],
  ['Arrange', 'arrange-menu', 'Layers', '›'],
  ['Layer switches', 'layer-switches', 'Settings2', '›'],
  ['Link timing', 'time-link', 'Link2', '', null, !!cur()?.timeLink],
  ['Group selection', 'group', 'Group', 'Ctrl G'],
  ['Ungroup', 'ungroup', 'Ungroup'],
  ['Merge to still', 'merge', 'Combine'],
  ['Pre-compose…', 'precompose', 'Clapperboard', 'Ctrl Shift C'],
  cur()?.child && ['Open composition', 'open-comp', 'FolderOpen'],
  cur()?.src && ['Replace source…', 'replace', 'Replace'],
  '-',
  ['Effects', 'add-effect', 'Sparkles', '›'],
  ['Masks', 'add-mask', 'SquareDashed', '›'],
  ['Parent & rig', 'panel', 'Bone', '', 'rig'],
  ['Blend & matte', 'panel', 'Blend', '', 'composite'],
];
export const celItems = () => [
  ['New drawing', 'cel', 'Pencil', 'F7', 'new'],
  ['Blank exposure', 'cel', 'SquareDashed', '', 'blank'],
  ['Duplicate drawing', 'cel', 'CopyPlus', 'F6', 'copy'],
  ['Hold previous', 'cel', 'Layers', '', 'hold'],
  ['Drawing substitution…', 'substitute', 'Repeat2'],
  ['Make unique', 'cel', 'Unlink', '', 'unique'],
  '-',
  ['Extend exposure', 'cel', 'Plus', 'F5', 'more'],
  ['Shorten exposure', 'cel', 'Minus', 'Shift F5', 'less'],
  ['Set hold length…', 'expose', 'Timer'],
  ['Reverse order', 'cel', 'ArrowLeftRight', '', 'reverse'],
  ['Loop drawings', 'cel', 'Repeat2', '', 'loop'],
  ['Ripple edits', 'toggle', 'MoveHorizontal', '', 'ripple', readUI().ripple],
  '-',
  ['Previous drawing', 'jump', 'ChevronLeft', ',', 'cel:-1'],
  ['Next drawing', 'jump', 'ChevronRight', '.', 'cel:1'],
  ['Select all cels', 'select-all', 'SquareDashed', '', 'cels'],
  ['Clear exposure', 'cel', 'Eraser', '', 'clear'],
  ['Delete drawing', 'cel', 'Trash2', '', 'remove'],
];
export const keyItems = () => [
  ['Add keyframe', 'add-key', 'DiamondPlus', 'K'],
  ['Keyframe details…', 'edit-key', 'Diamond'],
  ['Interpolation', 'ease-menu', 'Spline', '›'],
  ['Copy easing', 'copy-ease', 'Copy'],
  ['Paste easing', 'paste-ease', 'ClipboardPaste'],
  '-',
  ['Select all keys', 'select-all', 'SquareDashed', '', 'keys'],
  ['Time & value tools', 'key-tools', 'Wand2', '›'],
  ['Previous keyframe', 'jump', 'ChevronLeft', 'Shift ←', 'key:-1'],
  ['Next keyframe', 'jump', 'ChevronRight', 'Shift →', 'key:1'],
  ['Bake animation', 'bake', 'Layers2'],
  ['Expression…', 'expression', 'Braces'],
  ['Link property…', 'link-property', 'Link'],
  '-',
  ['Copy', 'copy', 'Copy', 'Ctrl C'],
  ['Paste here', 'paste', 'ClipboardPaste', 'Ctrl V'],
  readUI().keys.length && ['Delete keyframes', 'delete', 'Trash2', 'Del'],
];
const viewItems = () => [
  ...Object.entries(modes).map(([k, a], i) => [a[0], 'mode', a[1], '' + (i + 1), k, readUI().mode === k]),
  '-',
  timelineVisible(readUI())
    ? ['Hide timeline', 'toggle-timeline', 'PanelBottomClose']
    : ['Show timeline', 'toggle-timeline', 'PanelBottomOpen'],
  ['Maximize preview', 'maximize', 'Maximize', '`', 'monitor'],
  ['Maximize timeline', 'maximize', 'PanelBottom', 'Tab', 'time'],
  [
    'Timeline preview window',
    'timeline-preview',
    'PictureInPicture2',
    '',
    '',
    maximized(readUI()) && readUI().timelinePreview,
  ],
  ['Viewer options', 'view-options', 'Scan', '›'],
  ['Scene duration…', 'scene-duration', 'Timer'],
  ['Work area…', 'work-area', 'StretchHorizontal'],
  ['Fit timeline', 'zoom', 'Scan', 'Shift Z', 'fit'],
  ['Fit selection', 'zoom', 'Focus', '', 'selection'],
  ['Timeline settings…', 'timeline-options', 'Settings2'],
  ['Materials', 'materials', 'Palette'],
  ['Workspace', 'workspaces', 'PanelsTopLeft', '›'],
  ['Settings & Preferences…', 'options', 'Settings', 'Ctrl ,', 'prefs'],
];
export function mainMenu(kind: string): MenuEntries {
  let projectItems = [
    ['Rename project…', 'rename-project', 'Pencil'],
    ['Scene settings…', 'scene-settings', 'Settings2'],
    ['Scene duration…', 'scene-duration', 'Timer'],
    ['Scenes', 'scenes', 'Clapperboard', '›'],
  ];
  switch (kind) {
    case 'Project':
      return [
        ...projectItems,
        '-',
        ['Save project', 'save', 'Save', 'Ctrl S'],
        ['Save project as…', 'save-as', 'FileDown'],
        ['Save as template…', 'save-template', 'FileDown'],
        ['Export selected layers as asset…', 'export-asset', 'FileDown'],
        ['Import asset…', 'import-asset', 'Import'],
        ['Open project…', 'open', 'FolderOpen', 'Ctrl O'],
        ['New project…', 'new', 'FilePlus'],
      ];
    case 'File':
      return [
        ['New project…', 'new', 'FilePlus', 'Ctrl N'],
        ['Open project…', 'open', 'FolderOpen', 'Ctrl O'],
        ['Save project', 'save', 'Save', 'Ctrl S'],
        ['Save project as…', 'save-as', 'FileDown'],
        ['Save as template…', 'save-template', 'FileDown'],
        ['Export selected layers as asset…', 'export-asset', 'FileDown'],
        ['Import asset…', 'import-asset', 'Import'],
        ['Restore autosave…', 'restore', 'History'],
        ['Import media or asset…', 'import', 'Import', 'Ctrl I'],
        '-',
        ...projectItems,
        '-',
        ['Export…', 'export', 'ArrowUpFromLine', 'Ctrl M'],
        ['Rig examples', 'rig-examples', 'Bone', '›'],
        ['Try Tideglass · Materials', 'tideglass', 'SwatchBook'],
        ['Try Orbit garden · Drawing', 'orbit-garden', 'PenTool'],
        ['Try Pocket pals · 2D characters', 'pocket-pals', 'ScanFace'],
        ['Load demo scene…', 'demo', 'Clapperboard'],
      ];
    case 'Edit':
      return [
        ['Undo', 'undo', 'Undo2', 'Ctrl Z', '', false, !editor().undoStack.length],
        ['Redo', 'redo', 'Redo2', 'Ctrl Shift Z', '', false, !editor().redoStack.length],
        '-',
        ['Cut', 'cut', 'Scissors', 'Ctrl X'],
        ['Copy', 'copy', 'Copy', 'Ctrl C'],
        ['Paste', 'paste', 'ClipboardPaste', 'Ctrl V'],
        ['Duplicate', 'duplicate', 'CopyPlus', 'Ctrl D'],
        ['Delete', 'delete', 'Trash2', 'Del'],
        '-',
        ['Select all', 'select-all', 'SquareDashed', 'Ctrl A', 'auto'],
        ['Invert layer selection', 'invert-selection', 'Contrast'],
        ['Deselect', 'deselect', 'X', 'Esc'],
        ['Extend timeline…', 'extend-time', 'StretchHorizontal'],
        ['Edit time…', 'range-edit', 'StretchHorizontal'],
        ['Batch edit…', 'batch', 'Code'],
        ['Export…', 'export', 'ArrowUpFromLine', 'Ctrl M'],
        ['Search commands…', 'palette', 'Search', 'Ctrl K'],
        ['Keyboard shortcuts…', 'shortcuts', 'Keyboard', '?'],
        ['Preferences…', 'options', 'Settings', '', 'prefs'],
      ];
    case 'Layer':
      return layerItems();
    case 'Animation':
      return [
        ['Playback', 'play-menu', 'Play', '›'],
        ['Keyframes', 'key-menu', 'Diamond', '›'],
        ['Drawings & holds', 'cel-menu', 'Pencil', '›'],
        ['Easing', 'ease-menu', 'Spline', '›'],
        ['Auto-keyframe', 'toggle', 'DiamondPlus', 'A', 'auto', readUI().auto],
        ['Onion skin…', 'options', 'Blend', 'O', 'onion'],
        ['Snapping…', 'options', 'Magnet', 'S', 'snap'],
        '-',
        ['Add marker…', 'marker', 'BookmarkPlus', '*'],
        ['Markers', 'markers', 'Bookmark', '›'],
        ['Expression editor…', 'expression', 'Braces'],
        ['Pose library…', 'pose', 'PersonStanding'],
        ['Lip sync…', 'lip-sync', 'AudioLines'],
        ['Audio to keyframes…', 'to-keys', 'Activity'],
        '-',
        ['Reveal animated', 'reveal', 'Diamond', 'U', 'animated'],
        ['Reveal modified', 'reveal', 'ListFilter', '', 'modified'],
        ['Extend timeline…', 'extend-time', 'StretchHorizontal'],
        ['Edit time…', 'range-edit', 'Timer'],
      ];
    case 'View':
      return viewItems();
    case 'Help':
      return [
        ['Quick guide', 'guide', 'BookOpen'],
        ['Keyboard shortcuts', 'shortcuts', 'Keyboard', '?'],
        ['Search commands', 'palette', 'Search', 'Ctrl K'],
        ['License & plans…', 'license', 'BadgeCheck'],
        ['About Alpha0', 'about', 'Info'],
      ];
    default:
      return [
        ...['File', 'Edit', 'Layer', 'Animation', 'View', 'Help'].map((a, i) => [
          a,
          'menu',
          ['File', 'Pencil', 'Layers', 'Clapperboard', 'Eye', 'CircleHelp'][i],
          '›',
          a,
        ]),
        '-',
        ['Export…', 'export', 'ArrowUpFromLine', 'Ctrl M'],
        ['Search commands…', 'palette', 'Search', 'Ctrl K'],
        ['License & plans…', 'license', 'BadgeCheck'],
        ['Settings & Preferences…', 'options', 'Settings', 'Ctrl ,', 'prefs'],
        ['Workspace layouts…', 'manager', 'LayoutTemplate'],
        ['Customize workspace…', 'personalize', 'Wrench'],
        ['Material Studio…', 'map-studio', 'SwatchBook'],
        ['Rig examples', 'rig-examples', 'Bone', '›'],
        ['Try Tideglass · Materials', 'tideglass', 'SwatchBook'],
        ['Try Orbit garden · Drawing', 'orbit-garden', 'PenTool'],
        ['Try Pocket pals · 2D', 'pocket-pals', 'ScanFace'],
        ['Quick guide', 'guide', 'BookOpen'],
      ];
  }
}

export function showLayerMenu(id: string, src: Anchor) {
  let l = L(id) || cur();
  const ui = readUI();
  const nested = src instanceof HTMLElement && src.closest('#popover');
  if (!nested && ui.focus !== 'layers') resetSelection();
  if (!nested && l && !ui.sel.includes(l.id)) {
    selectLayer(l.id);
    quickSelection();
  }
  const mobileTimelineMenu = src instanceof HTMLElement && src.hasAttribute('data-main-layer-menu');
  const cutClip =
    mobileTimelineMenu &&
    ui.mode === 'edit' &&
    timelineVisible(ui) &&
    useDesk.getState().tab === 'Cut' &&
    (l?.type === 'audio' || l?.type === 'video');
  pop(
    src,
    [
      l?.name || 'Layers',
      ...(cutClip ? [['Open clip settings', 'cut-clip-settings', 'PanelRight'], '-'] : []),
      ...(l ? layerItems() : newItems()),
    ],
    240
  );
}

export function showPropertyMenu(k: string, where: Anchor) {
  let l = cur();
  if (!l) return;
  patchUI({ prop: k });
  let t = l.props[k];
  pop(
    where,
    [
      trackLabel(l, k, true),
      ['Add keyframe', 'add-key', 'DiamondPlus', 'K'],
      ['Animate property', 'stopwatch', 'Timer', '', l.id + ':' + k, t?.keys.length],
      ['Select matching keys', 'select-property', 'SquareDashed', '', k],
      ['Edit on graph', 'mode', 'ChartSpline', '4', 'graph'],
      ['Easing', 'ease-menu', 'Spline', '›'],
      ['Edit expression…', 'expression', 'Braces'],
      ['Link property…', 'link-property', 'Link'],
      ['Bake property', 'bake', 'Layers'],
      ['Pin property', 'pin-prop', 'Pin', '', k, l.favs?.includes(k)],
      ['Reset property', 'reset-prop', 'RotateCcw', '', k],
    ],
    220
  );
}

export function showAddMenu(el: Anchor) {
  pop(el, newItems(), 217);
}

export function chooseKeyTools(el: Anchor) {
  pop(el, [
    ['Distribute evenly', 'key-fx', 'AlignHorizontalDistributeCenter', '', 'distribute'],
    ['Align to playhead', 'key-fx', 'AlignCenterVertical', '', 'align'],
    ['Scale time…', 'key-fx', 'StretchHorizontal', '', 'scale'],
    ['Stagger…', 'key-fx', 'ChartGantt', '', 'stagger'],
    ['Randomize…', 'key-fx', 'Shuffle', '', 'random'],
    ['Quantize…', 'key-fx', 'Grid2X2', '', 'quantize'],
    ['Rove by value', 'key-fx', 'Route', '', 'rove'],
    ['Reverse timing', 'key-fx', 'ArrowLeftRight', '', 'reverse'],
    ['Mirror values', 'key-fx', 'FlipVertical', '', 'mirror'],
    ['Simplify…', 'simplify', 'ChartLine'],
    ['Smooth values', 'smooth', 'ChartSpline'],
  ]);
}

export function chooseEasing(el: Anchor) {
  let k = easeKey();
  pop(
    el,
    [
      ...Object.keys(EASE).map((x) => [
        x,
        'ease',
        x === 'Linear'
          ? 'MoveUpRight'
          : x === 'Hold'
            ? 'Square'
            : x === 'Bounce' || x === 'Spring'
              ? 'Waves'
              : 'Spline',
        '',
        x,
        !k.b && k.e === x,
      ]),
      ...Object.keys(workingProject().presets).map((x) => [x, 'preset', 'Star', '', x]),
      '-',
      ['Custom handles…', 'edit-key', 'SlidersHorizontal'],
      ['Save preset…', 'save-ease', 'Save'],
    ],
    215
  );
}

export function pickL(el: Anchor) {
  pop(
    el,
    [
      'Inspect layer',
      ...scene().layers.map((l) => [l.name, 'pick-layer', types[l.type][1], '', l.id, cur()?.id === l.id]),
      ['New layer', 'add-menu', 'Plus', '›'],
    ],
    215
  );
}
