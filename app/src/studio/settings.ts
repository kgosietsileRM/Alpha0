import { create } from 'zustand';

/** Only device preferences. No scene data or browser permissions are imported. */
type Value = string | number | boolean;
export type Settings = Record<string, Value>;
export interface Field {
  id: string;
  title: string;
  init: Value;
  info: string;
  options?: readonly Value[];
  min?: number;
  max?: number;
  step?: number;
  color?: boolean;
}
const flag = (id: string, title: string, init: boolean, info = ''): Field => ({ id, title, init, info });
const pick = (id: string, title: string, options: Value[], info = '', init = options[0]): Field => ({
  id,
  title,
  options,
  init,
  info,
});
const num = (
  id: string,
  title: string,
  init: number,
  min: number,
  max: number,
  step = 1,
  info = ''
): Field => ({ id, title, init, min, max, step, info });
const color = (id: string, title: string, init: string, info = ''): Field => ({
  id,
  title,
  init,
  color: true,
  info,
});
export interface SettingsPage {
  id: string;
  name: string;
  icon: string;
  info: string;
  fields: Field[];
}
export interface SettingsGroup {
  id: string;
  name: string;
  icon: string;
  pages: SettingsPage[];
}
const page = (id: string, name: string, icon: string, info: string, fields: Field[]): SettingsPage => ({
  id,
  name,
  icon,
  info,
  fields,
});

const generalPage = page('general', 'General', 'Settings', 'Startup behavior, ruler units and imports. Your current composition is not resized.', [
  pick('startup', 'On startup', ['Demo', 'Blank project', 'Offer recovery']),
  pick('units', 'Ruler units', ['time', 'frames', 'seconds']),
  pick(
    'assetImport',
    'When importing an Alpha0 asset',
    ['Library only', 'Place in scene'],
    'Choose whether imported assets are placed immediately.'
  ),
]);
const newScenePage = page(
  'newscene',
  'New scene defaults',
  'Clapperboard',
  'Size and timing applied when a new scene is created. Existing scenes keep their own settings.',
  [
    num('newW', 'Width · px', 1920, 16, 7680),
    num('newH', 'Height · px', 816, 16, 4320),
    num('newRate', 'Frame rate · fps', 24, 1, 240, 0.01),
    num('newFrames', 'Duration · frames', 144, 1, 36000),
  ]
);
const themePage = page(
  'theme',
  'Theme & Colors',
  'Palette',
  'Color and type across the application. Pick individual colors or start with a theme — these colors never change your artwork or exported files.',
  [
    pick('theme', 'Studio theme', ['Graphite', 'Midnight', 'Ash', 'Plum', 'Forest', 'Cobalt', 'Custom']),
    pick('accent', 'Accent color', ['Ember', 'Mint', 'Sky', 'Rose', 'Amber', 'Lime', 'Lilac', 'Custom'], '', 'Mint'),
    num(
      'scale',
      'Interface size · %',
      85,
      85,
      125,
      5,
      'Scales controls, type and toolbars. Canvas coordinates stay in scene units.'
    ),
    pick('font', 'UI font', ['Inter', 'System', 'Mono', 'Humanist', 'Rounded', 'Serif']),
    pick('monoFont', 'Timecode & number font', ['Mono', 'System mono', 'Inter']),
    num('typeWeight', 'Text weight', 475, 375, 650, 25),
    num('tracking', 'Letter spacing · 1/1000 em', -12, -35, 35),
    num('corner', 'Control corner radius · px', 5, 0, 16),
    num('glyph', 'Icon stroke', 1.8, 1, 2.8, 0.1),
    color('customAccent', 'Custom accent', '#ff8052', 'Editing this swatch switches the accent to Custom.'),
    color('panelColor', 'Panels', '#1c1d21'),
    color('barColor', 'Header & toolbars', '#18191d'),
    color('baseColor', 'Recesses', '#101114'),
    color('fieldColor', 'Fields & menus', '#282a30'),
    color('lineColor', 'Separators', '#343740'),
    color('copyColor', 'Main text', '#d1d2da'),
    color('mutedColor', 'Secondary text', '#999cad'),
    flag(
      'proofColors',
      'Override work surface colors',
      false,
      'Adds a distinct canvas surround and animation playhead to any theme.'
    ),
    color('matteColor', 'Canvas surround', '#111216'),
    color('cursorColor', 'Timeline playhead', '#ff8052'),
  ]
);
const interfacePage = page(
  'interface',
  'Interface',
  'PanelLeft',
  'Density of tools and panels, feedback timing, and readability options.',
  [
    pick('density', 'Panel spacing', ['Regular', 'Compact', 'Roomy'], '', 'Compact'),
    num('iconSize', 'Toolbar icon size · px', 14, 14, 21),
    num('toolGap', 'Toolbar spacing · px', 0, 0, 12),
    num(
      'railSize',
      'Side rail width · px',
      34,
      0,
      68,
      1,
      '0 for automatic. Narrow displays use touch rails.'
    ),
    num('topAdjust', 'Header height adjustment · px', -20, -20, 20),
    flag('hints', 'Show tooltips', true),
    num('tipDelay', 'Tooltip delay · ms', 510, 0, 1800, 10),
    num('toastTime', 'Notification length · s', 2.4, 1, 10, 0.1),
    flag('motion', 'Interface transitions', true),
    flag('showFPS', 'Playback FPS counter', false),
    flag('contrast', 'High contrast text', false),
    flag('large', 'Larger button targets', false),
    flag('reduced', 'Reduce motion', false),
    flag('focusRing', 'Strong keyboard focus', false),
  ]
);
const cursorsPage = page(
  'cursors',
  'Cursors',
  'MousePointer2',
  'Choose your mouse pointer and drawing tip. Hover over a sample to try it on light and dark surfaces.',
  [
    pick(
      'cursorStyle',
      'Cursor style',
      ['Precision', 'Reticle', 'System'],
      'Reticle keeps a clear center for drawing tools. System uses the browser’s built-in pointers.'
    ),
    num(
      'cursorSize',
      'Cursor size · px',
      32,
      20,
      48,
      2,
      'The click point stays on the tip or center at every size.'
    ),
    flag('cursorSync', 'Match interface accent', true),
    color(
      'cursorTint',
      'Cursor accent',
      '#62d7c2',
      'Set a separate highlight without changing the rest of the theme.'
    ),
    flag('cursorBold', 'Extra contrast', false, 'Strengthen the keyline over bright art and busy footage.'),
  ]
);
const windowsPage = page(
  'windows',
  'Windows & Dialogs',
  'PanelsTopLeft',
  'Move dialogs by their title bar. Double-click it to maximize or restore. Use the corner to resize.',
  [
    flag('moveDialogs', 'Move & resize dialogs', true),
    flag(
      'placeDialogs',
      'Remember positions and sizes',
      true,
      'Window locations stay on this device. A smaller display always keeps the title bar in reach.'
    ),
    pick('startDialog', 'New window size', ['Natural', 'Wide', 'Maximized']),
    num('dimDialog', 'Backdrop opacity · %', 58, 0, 90),
    num('blurDialog', 'Backdrop blur · px', 3, 0, 16),
    num('windowRadius', 'Window radius · px', 12, 0, 24),
    num('windowSpacing', 'Form spacing · px', 6, 6, 26),
    flag('outside', 'Click outside to dismiss', true),
    flag('escapeDialog', 'Escape to close', true),
    flag('enterDialog', 'Enter submits single-line fields', true),
    flag(
      'discardGuard',
      'Confirm before discarding form edits',
      false,
      'Protect fields in forms with a Submit button. Live editors save changes as you work.'
    ),
    flag('autoFocus', 'Focus the main input on open', true),
  ]
);
const workspacePage = page(
  'workspace',
  'Workspace',
  'PanelsTopLeft',
  'Arrange the tools around a fixed viewer and timeline.',
  [
    pick(
      'organization',
      'Layout behavior',
      ['Shared + overrides', 'Shared', 'Independent'],
      'Use Manage layouts to give a task its own arrangement.'
    ),
    flag('dock', 'Enable panel docking', true, 'Turn off to lock panel placement.'),
    flag('restore', 'Restore last arrangement', true),
    flag('floats', 'Remember floating positions', true),
    flag('targets', 'Show drop targets', true, 'Drop in the center to float. Alt bypasses snapping.'),
  ]
);
const toolbarsPage = page(
  'toolbars',
  'Toolbars & Menus',
  'Wrench',
  'Build a quick toolbar and a floating toolbox, change menus or customize directly in the workspace.',
  [
    pick('shelfStyle', 'Floating toolbox style', ['Icons', 'Icons & names', 'Text']),
    flag('showUndo', 'Undo & redo buttons', true),
    flag('showFind', 'Command search button', true),
    flag('showKeys', 'Keyboard shortcuts button', true),
    flag('showUser', 'Profile button', true),
    flag('showStatus', 'Project save indicator', true),
    flag('menuHints', 'Menu key hints', true),
    flag('menuGlyphs', 'Menu icons', true),
    flag('showLogo', 'Alpha0 wordmark', true, 'The main menu is always available.'),
  ]
);
const timelinePage = page('timeline', 'Timeline', 'Clapperboard', 'Snapping, navigation and clip display.', [
  flag('wheel', 'Zoom without a modifier', false, 'Otherwise use Ctrl/Cmd or Alt with the mouse wheel.'),
  pick('height', 'Animation row height · px', [0, 24, 32, 40, 55], '0 fits the available space.'),
  pick('editRow', 'Edit track height · px', [86, 64, 119]),
  flag('snap', 'Magnetic snapping', true),
  flag('snapMarkers', 'Snap to markers and beats', true),
  flag('snapEdges', 'Snap to clip edges', true),
  flag('snapPlayhead', 'Snap to playhead', true),
  flag('snapKeys', 'Snap to keys', true),
  flag('showWave', 'Audio waveforms', true),
  flag('showMini', 'Show navigator', true),
  flag('autoScroll', 'Follow playhead', true),
  flag('showThumbnails', 'Clip thumbnails', true),
]);
const performancePage = page(
  'performance',
  'Performance',
  'Gauge',
  'Playback budget. Final render resolution is independent.',
  [
    pick('prevQuality', 'Preview resolution', ['full', 'half', 'quarter']),
    flag('frameDrop', 'Drop frames to maintain speed', true),
    num('cacheMB', 'Frame cache · MB', 64, 8, 512, 8),
    flag('cacheEnabled', 'Cache playback frames', true),
    pick(
      'power',
      'WebGL power preference',
      ['default', 'high-performance', 'low-power'],
      'Used on the next graphics context creation. The browser controls hardware acceleration.'
    ),
  ]
);
const drawingPage = page('drawing', 'Drawing', 'PencilRuler', 'Pen input and editable vector paths.', [
  pick('response', 'Width input', ['Pen pressure', 'Speed', 'Fixed']),
  num('minimum', 'Minimum pressure width · %', 22, 1, 100),
  num('steady', 'Stabilizer', 30, 0, 100),
  num('smoothing', 'Vector smoothing', 42, 0, 100),
  num('pen', 'Brush diameter · px', 12, 1, 400),
  num('brushOpacity', 'Brush opacity · %', 100, 1, 100),
  flag('snapPoints', 'Snap to drawing grid', false),
  num('snapStep', 'Grid spacing · px', 10, 1, 250),
]);
const animationPage = page('animation', 'Animation', 'ChartSpline', 'New keys and drawing exposures.', [
  pick('ease', 'Default interpolation', ['Ease In Out', 'Ease In', 'Ease Out', 'Linear', 'Hold']),
  flag('auto', 'Auto-key changes', false),
  num('exposure', 'Exposure length · frames', 2, 1, 360),
  flag('onion', 'Onion skin', false),
  num('before', 'Previous frames', 2, 0, 16),
  num('after', 'Following frames', 2, 0, 16),
  num('fade', 'Onion opacity', 0.26, 0, 1, 0.01),
]);
const materialsPage = page(
  'materials',
  'Materials',
  'Layers',
  'Defaults for new vector materials. Existing surfaces keep their own maps.',
  [
    pick('mapMode', 'Texture mapping', ['Repeat', 'Clamp', 'Mirror']),
    pick('mapSize', 'Map resolution · px', [256, 128, 512, 1024]),
    pick('filter', 'Texture filtering', ['Smooth', 'Nearest']),
    pick('surfacePreview', 'First studio preview', ['Surface', 'Sphere', 'Tile']),
    num('dabSize', 'Studio brush diameter · %', 12, 1, 100),
    num('dabFlow', 'Studio brush opacity · %', 100, 1, 100),
    num('dabStep', 'Studio brush spacing · %', 22, 5, 120),
    num('dabSoft', 'Studio brush softness · %', 0, 0, 100),
    flag('surfaceGrid', 'Show map guides in the studio', false),
    pick(
      'meshQuality',
      'Binding quality',
      ['Balanced', 'Coarse', 'Fine'],
      'Higher mesh density follows tighter bends.'
    ),
  ]
);
const lightingPage = page(
  'lighting',
  'Lighting & 3D',
  'Sun',
  'Lighting defaults for new materials and new scenes.',
  [
    pick('lightStyle', 'Surface shading', ['Soft', 'Cel', 'Unlit']),
    num('bands', 'Cel bands', 4, 2, 10),
    pick('render3', '3D render mode', ['Lit', 'Unlit', 'Solid', 'Cinematic', 'Wireframe']),
    flag('shadows', 'Cast scene shadows', true),
    pick('quality3', 'Preview sampling', [1, 0.5, 0.75, 1.5]),
    pick('shadowSize', 'Shadow map · px', [0, 256, 512, 1024, 2048], '0 selects a size automatically.'),
  ]
);
const nodesPage = page('nodes', 'Nodes', 'Workflow', 'Mouse controls, grid and connections in all node graphs.', [
  pick(
    'nodeSelectButton',
    'Box selection button',
    ['Left', 'Right'],
    'Drag on empty space to select nodes. The other mouse button pans. Right-click still opens Add Node.'
  ),
  flag('nodeGrid', 'Show dot grid', true),
  pick('cables', 'Wire style', ['Curved', 'Straight']),
  num('wireSize', 'Connection width', 2.6, 1, 6, 0.2),
  flag('snapping', 'Snapping', true, 'Master switch; the snapping algorithms are chosen from the graph header magnet menu.'),
  num('nodeGridSize', 'Snap grid spacing', 20, 5, 100),
  flag('nodePreviews', 'Show node previews', true),
]);
const shortcutsPage = page(
  'shortcuts',
  'Keyboard Shortcuts',
  'Keyboard',
  'Select a shortcut and press a new combination. Conflicts are checked before assigning.',
  []
);
const audioPage = page('audio', 'Audio & MIDI', 'AudioLines', 'Monitoring changes do not affect exports.', [
  flag('mute', 'Mute monitor', false),
  num('volume', 'Monitor gain', 0.72, 0, 1, 0.01),
  flag('scrub', 'Audible scrubbing', true),
  flag('clean', 'Voice noise and echo reduction', true),
  {
    id: 'mic',
    title: 'Recording input',
    init: '',
    info: 'Used the next time you open Record. Names require device permission.',
  },
  pick(
    'midi',
    'MIDI transport',
    ['Off', 'Notes 60 / 62', 'Notes 36 / 38'],
    'First note plays or pauses. Second returns to the beginning. Permission is requested on Apply.'
  ),
]);
const mixerPage = page('mixer', 'Mixer & Effects', 'SlidersVertical', 'Rack defaults and hardware controls.', [
  num('slots', 'Initial insert slots', 10, 1, 32),
  pick(
    'knobs',
    'Knob sensitivity',
    ['Normal', 'Fine', 'Fast'],
    'Hold Shift for fine adjustment. Double-click to reset.'
  ),
  pick('meterMode', 'Strip density', ['Wide', 'Compact']),
  num('peakHold', 'Peak hold · seconds', 2, 0, 10, 0.1),
  pick('plugin', 'First editor position', ['Floating', 'Docked']),
]);
const filesPage = page('files', 'Files & Recovery', 'Save', 'Local recovery cannot replace a downloaded project file.', [
  flag('autosave', 'Save recovery copies', true),
  num('saveDelay', 'Idle time before autosave · s', 0.7, 0.5, 60, 0.1),
  flag(
    'backup',
    'Keep one earlier recovery copy',
    false,
    'Stores a second snapshot in this browser, subject to quota.'
  ),
]);
const assetsPage = page(
  'assets',
  'Asset folders',
  'FolderOpen',
  'Folders on this device that Alpha0 scans, read-only, for the asset browser. Files are imported into a project only when you insert them.',
  []
);
const profilesPage = page(
  'profiles',
  'Profiles',
  'CircleUserRound',
  'Save a setup for a task, preview it, then apply it. Profiles include your settings, shortcuts, toolbars, menus and panel arrangement, never project content or device IDs.',
  []
);
const licensePage = page(
  'license',
  'License',
  'BadgeCheck',
  'License status on this device, plans and device slots. The 3-month Personal & Studio trial starts the first time Alpha0 runs.',
  []
);
const advancedPage = page('advanced', 'Advanced', 'Wrench', 'Compatibility and diagnostics for this browser.', [
  flag(
    'safeCache',
    'Ignore cached work-area images',
    false,
    'Use if a device shows stale work-area frames.'
  ),
  flag('diagnostics', 'Show performance readout', false),
]);
/** Pseudo-page for the open scene. Rendered from the Project group in the
 * navigation tree; it carries no device fields. */
export const currentScenePage: SettingsPage = page(
  'current',
  'Current scene',
  'Clapperboard',
  'Project settings travel with your file.',
  []
);

const group = (id: string, name: string, icon: string, pages: SettingsPage[]): SettingsGroup => ({
  id,
  name,
  icon,
  pages,
});
export const navTree: ({ kind: 'page'; page: SettingsPage } | { kind: 'group'; group: SettingsGroup })[] = [
  { kind: 'page', page: generalPage },
  {
    kind: 'group',
    group: group('appearance', 'Appearance & Interface', 'Palette', [
      themePage,
      interfacePage,
      cursorsPage,
      windowsPage,
      workspacePage,
      toolbarsPage,
    ]),
  },
  {
    kind: 'group',
    group: group('project', 'Project', 'Clapperboard', [currentScenePage, newScenePage]),
  },
  {
    kind: 'group',
    group: group('timeline', 'Timeline & Playback', 'Clapperboard', [timelinePage, performancePage]),
  },
  {
    kind: 'group',
    group: group('creation', 'Drawing & Animation', 'PencilRuler', [drawingPage, animationPage]),
  },
  {
    kind: 'group',
    group: group('materials3d', 'Materials & 3D', 'Layers', [materialsPage, lightingPage]),
  },
  {
    kind: 'group',
    group: group('editing', 'Editing', 'Workflow', [nodesPage, shortcutsPage]),
  },
  {
    kind: 'group',
    group: group('audio', 'Audio', 'AudioLines', [audioPage, mixerPage]),
  },
  {
    kind: 'group',
    group: group('files', 'Files & Assets', 'FolderOpen', [filesPage, assetsPage]),
  },
  {
    kind: 'group',
    group: group('account', 'Account', 'CircleUserRound', [profilesPage, licensePage]),
  },
  { kind: 'page', page: advancedPage },
];
/** All device-setting pages in navigation order (the current-scene pseudo-page excluded). */
export const sections: SettingsPage[] = [
  generalPage,
  themePage,
  interfacePage,
  cursorsPage,
  windowsPage,
  workspacePage,
  toolbarsPage,
  newScenePage,
  timelinePage,
  performancePage,
  drawingPage,
  animationPage,
  materialsPage,
  lightingPage,
  nodesPage,
  shortcutsPage,
  audioPage,
  mixerPage,
  filesPage,
  assetsPage,
  profilesPage,
  licensePage,
  advancedPage,
];
/** Accept a page id or a legacy page name ('Profiles', 'Project', …). */
export function resolvePageId(page: string): string {
  if (page === 'Project' || page === 'current') return 'current';
  const all = [...sections, currentScenePage];
  return (
    all.find((p) => p.id === page)?.id ??
    all.find((p) => p.name.toLowerCase() === page.trim().toLowerCase())?.id ??
    'general'
  );
}
export const fields = sections.flatMap((t) => t.fields);
export const factory: Settings = {
  ...Object.fromEntries(fields.map((f) => [f.id, f.init])),
  // Legacy snapping-algorithm seed (comma-separated ids). The live
  // selection is owned by the graph header's dedicated store
  // (nodes/snapSelection.ts) so settings save round-trips cannot reset
  // it; this value only seeds that store on first load.
  snapAlgos: 'grid,edges,frames,rows,spacing,origin',
};
export const palette: Record<string, string> = {
  Ember: '#ff8052',
  Sky: '#72bdff',
  Mint: '#62d7c2',
  Rose: '#fc85ab',
  Amber: '#fbb95c',
  Lime: '#bcdf64',
  Lilac: '#be9aff',
};
export const settingsKey = 'kinetic.settings.2';
export function normalize(input: unknown) {
  const v = { ...factory };
  if (!input || typeof input !== 'object') return v;
  // Migrate the equivalent preference used by earlier versions.
  if (!(input as Settings).assetImport && (input as Settings).importAsset === 'Import and place in scene')
    v.assetImport = 'Place in scene';
  for (const f of fields) {
    const a = (input as Settings)[f.id];
    if (typeof a !== typeof f.init || (f.options && !f.options.includes(a))) continue;
    if (f.color && (typeof a !== 'string' || !/^#[a-f\d]{6}$/i.test(a))) continue;
    if (typeof a === 'number') {
      if (Number.isFinite(a))
        v[f.id] = Math.min(
          f.max ?? Infinity,
          Math.max(f.min ?? -Infinity, f.step !== undefined && f.step >= 1 ? Math.round(a) : a)
        );
    } else v[f.id] = typeof a === 'string' ? a.slice(0, 256) : a;
  }
  const raw = input as Settings;
  if (typeof raw.snapAlgos === 'string') v.snapAlgos = raw.snapAlgos.slice(0, 256);
  else if ('nodeSnap' in raw || 'nodeAlign' in raw) {
    // Migrate the old grid/alignment toggles: alignment used to cover
    // edges, frames and the origin as one switch.
    const algos: string[] = [];
    if (raw.nodeSnap) algos.push('grid');
    if (raw.nodeAlign) algos.push('edges', 'frames', 'origin');
    v.snapAlgos = algos.join(',');
    v.snapping = algos.length > 0;
  }
  return v;
}
export function readLocal(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
export function storeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export const useConfig = create<{ values: Settings; preview?: Settings }>(() => ({
  values: normalize(readLocal(settingsKey)),
}));
export const settings = () => useConfig.getState().values;

// A single setting keeps selection and pan on distinct buttons. Use the same
// bindings in the canvas, its help and the uncommitted preference preview.
const selectLeft = { select: 'Left', pan: 'Right' } as const;
const selectRight = { select: 'Right', pan: 'Left' } as const;
export const nodeButtons = (v = settings()) => (v.nodeSelectButton === 'Right' ? selectRight : selectLeft);

export const useLook = () => useConfig((s) => s.preview ?? s.values);
export function accent(v: Settings) {
  return palette[String(v.accent)] ?? String(v.customAccent);
}
