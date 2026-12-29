import { confirmProjectTransition } from '@/engine/projectGuard';
import { chooseDestination, writeProjectDestination, destinationResultMessage } from '@/engine/saveFile';
import { uses as graphDocuments } from '@/nodes/modules';
import { mapStudio } from '@/surface/MapStudio';
import { createPatch } from '@/surface/Materials';
import { materialInputs } from '@/surface/model';
import { preferences } from '@/studio/Preferences';
import { kit, menuFor, customize } from '@/studio/personal';
import { brush } from '@/surface/tools';
import { tideglass } from '@/surface/tideglass';
import { showSurface, showManager } from '@/studio/Workbench';
import {
  resetStudio,
  usePanes,
  restore,
  changeLayout,
  layout,
  layouts,
  preset,
  activeLayout,
  putPanes,
} from '@/studio/arrangement';
import { editLayout, pref, resetPanels, useLayout } from '@/desk/prefs';
import { placeVideo } from '@/reel/Place';
import { desk, useDesk } from '@/reel/desk';
import { replaceClip } from '@/reel/ops';
import { setMode } from '@/timeline/viewport';
import { $, q } from '@/app/dom';
import { closeDialog, modal, pop, say } from '@/app/overlays';
import { closeDrawer, openDrawer, refresh, setTimelineOpen, setWorkspace, workLayout } from '@/app/workspace';
import { insertAsset } from '@/commands/edit';
import {
  addCompAsset,
  enterScene,
  overrideDialog,
  precompose,
  showSceneSettings,
  uiOptions,
} from '@/commands/forms';
import { register, run } from '@/commands/registry';
import { confirmDialog, field, help, inputDialog } from '@/components/Fields';
import { openUserManager } from '@/components/UserManager';
import { renameActiveUser } from '@/state/userProfiles';
import { localTime } from '@/engine/compositor';
import { exportDialog } from '@/engine/export';
import { buildPreview, footageSettings } from '@/engine/footage';
import {
  bundle,
  exportSelectedAsset,
  exportLibraryAsset,
  rememberDemoProject,
  safeName,
  renderProjectThumbnail,
  recovery,
  restoreWorkspace,
  saveProject,
  openProject,
  saveWorkspace,
  setRelink,
  store,
} from '@/engine/io';
import { openNewProjectWizard } from '@/alpha/NewProjectWizard';
import { savedTimeText } from '@/components/saveStatus';
import { copy, last, uid } from '@/model/math';
import { L, cur, media, scene } from '@/state/access';
import { editor, patchUI, readUI, selectLayer, workingProject } from '@/state/editor';
import { rememberProjectTemplate } from '@/state/projectTemplates';
import { assertEditable, historyStep, mutate } from '@/state/history';
import { defaults, timelineVisible, type EditorUI } from '@/state/view';
import { at, mainMenu } from './menus';
import { hotDialog, searchCommands, showGuide } from './shortcuts';

register({
  profile: (_, el) =>
    pop(at(el), [
      readUI().profile || 'Local artist',
      ['Edit local profile…', 'edit-profile', 'CircleUserRound'],
      ['Switch user…', 'users', 'CircleUserRound'],
      ['Personal profiles…', 'profiles', 'SwatchBook'],
      ['Customize workspace…', 'personalize', 'Wrench'],
      ['Manage layouts…', 'manager', 'LayoutTemplate'],
      ['Materials', 'materials', 'Palette'],
      '-',
      ['Save workspace', 'save-workspace', 'Save'],
      ['Load workspace', 'load-workspace', 'FolderOpen'],
      ['Reset layout', 'reset-layout', 'PanelsTopLeft'],
      '-',
      ['Keyboard shortcuts', 'shortcuts', 'Keyboard', '?'],
      ['About Alpha0', 'about', 'Info'],
    ]),
  users: () => openUserManager(),
  'edit-profile': () =>
    inputDialog(
      'Local profile',
      'Display name on this device',
      readUI().profile || 'Local artist',
      (v) => {
        const name = v.trim().slice(0, 42) || 'Local artist';
        patchUI({ profile: name });
        renameActiveUser(name);
        store('artist', name)
          .then(() => say('Local profile saved'))
          .catch(() => say('Name set for this session', 'Info'));
      },
      { attrs: { maxLength: 42 } }
    ),
  profiles: () => preferences('Profiles'),
  'asset-folders': () => preferences('Asset folders'),
  'node-preferences': () => preferences('Nodes'),
  personalize: () => customize(),
  brand: (_, el) => pop(at(el), menuFor(kit(), 'Main', mainMenu('Main')), 244, 'main:Main'),
  menu: (v, el) => pop(at(el), menuFor(kit(), v, mainMenu(v)), v === 'Help' ? 226 : 246, 'main:' + v),
  'close-dialog': () => closeDialog(),
  undo: () => historyStep(),
  redo: () => historyStep(false),
  new: () => void openNewProjectWizard(),
  'scene-settings': (v) => showSceneSettings(v || 'edit'),
  dimensions: (v) => {
    let [w, ht] = v.split(' × ');
    q<HTMLInputElement>('[name=w]', $('modal'))!.value = w;
    q<HTMLInputElement>('[name=h]', $('modal'))!.value = ht;
  },
  'rename-project': () =>
    inputDialog(
      'Rename project',
      'Project name',
      workingProject().name,
      (v) => mutate(() => (workingProject().name = v)),
      {
        ok: 'Rename',
        attrs: { maxLength: 42 },
      }
    ),
  save: () => saveProject(),
  'save-as': () => saveProject(true),
  'export-asset': () => void exportSelectedAsset(),
  'import-asset': () => $('assetInput').click(),
  'save-template': async () => {
    try {
      const projectId = workingProject().uid,
        revision = editor().revision;
      const name = safeName(workingProject().name) + '.a0t';
      const target = await chooseDestination(name, 'a0t', 'application/json', 'Alpha0 template');
      if (!target) return;
      if (workingProject().uid !== projectId || editor().revision !== revision || editor().pending) {
        say('The project changed while choosing a destination. Please export again.', 'Info');
        return;
      }
      const doc = bundle();
      const result = await writeProjectDestination(
        target,
        new Blob([JSON.stringify(doc)], { type: 'application/json' }),
        {
          keepInAppLabel: 'Save to Templates',
          keepInApp: async () => {
            if (workingProject().uid !== projectId || editor().revision !== revision || editor().pending)
              throw Error('The project changed before its template copy could be saved.');
            const saved = await rememberProjectTemplate(doc, renderProjectThumbnail());
            if (!saved) throw Error('Could not save the template to Alpha0 on this device.');
          },
        }
      );
      if (result !== 'cancelled')
        say(destinationResultMessage(target, result, 'Template exported'), 'FileDown');
    } catch (error) {
      say('Could not save template: ' + String(error), 'CircleAlert');
    }
  },
  open: () => void openProject(),
  restore: () => recovery(true),
  import: () => {
    setRelink(null);
    $('mediaInput').click();
  },
  export: () => exportDialog(),
  'save-status': (_, el) => {
    const failed = readUI().saveFailed,
      dirty = editor().dirty && !failed,
      savedAt = editor().savedAt;
    return pop(
      at(el),
      [
        failed
          ? 'Storage unavailable — in memory only'
          : dirty
            ? 'Unsaved changes'
            : savedAt
              ? 'Saved · ' + savedTimeText(savedAt)
              : 'All changes saved',
        ...(dirty && !failed
          ? [readUI().autosave ? 'A recovery copy is kept automatically' : 'Auto-recovery is off']
          : []),
        ['Save a project file', 'save', 'FileDown', 'Ctrl S'],
        ['Restore autosave…', 'restore', 'History'],
        ['Auto-recovery', 'toggle', 'HardDrive', '', 'autosave', readUI().autosave],
      ],
      230
    );
  },
  demo: () =>
    confirmDialog(
      'Load Sunset Run',
      'This replaces your open project with the original example.',
      'Load demo',
      () => {
        void confirmProjectTransition(saveProject).then((proceed) => {
          if (proceed) rememberDemoProject();
        });
      }
    ),
  palette: () => hotDialog(true),
  shortcuts: () => hotDialog(false),
  guide: () => showGuide(),
  about: () =>
    modal(
      'About Alpha0',
      <>
        <p>
          <b>Alpha0</b> is a standalone, local-first timeline editor. No account, network connection or
          plug-ins required.
        </p>
        {help(
          'This is a browser prototype. Canvas 2D compositing, audio-driven mouth cues, two-bone IK and pin deformations are simplified. Video codec availability depends on your browser. Use PNG sequences for frame-accurate output.'
        )}
        {help(
          'Built with React, Zustand and TypeScript. Sunset Run combines original artwork with a synthesized loop. Fonts: Inter and IBM Plex Mono. Icons: Lucide.'
        )}
      </>,
      { nocancel: true, ok: 'Close', icon: 'Info' }
    ),
  'search-command': (v) => {
    let a = searchCommands[+v];
    closeDialog();
    run(a[2], a[3]);
  },
  rebind: (v) => patchUI({ shortcutCapture: searchCommands[+v][0] }),
  'keys-default': () => {
    patchUI({ shortcutMap: {} });
    store('shortcuts', {}).catch(() => {});
    hotDialog();
  },
  options: (v) => uiOptions(v),
  'timeline-options': (_, el) => {
    const ui = readUI();
    if (
      el instanceof Element &&
      el.matches('[data-cut-timeline-options]') &&
      ui.mode === 'edit' &&
      timelineVisible(ui) &&
      useDesk.getState().tab === 'Cut'
    ) {
      const { size, tool } = useDesk.getState();
      pop(
        at(el),
        [
          'Video & Audio timeline',
          'Timeline tools',
          ['Volume envelope tool', 'cut-tool', 'PenLine', '', 'Volume', tool === 'Volume'],
          ['Range selection tool', 'cut-tool', 'SquareDashed', '', 'Range', tool === 'Range'],
          ['Snap to edits, markers and playhead', 'toggle', 'Magnet', '', 'snap', ui.snap],
          ['Previous edit or cue', 'cut-navigation', 'ChevronLeft', '', '-1'],
          ['Next edit or cue', 'cut-navigation', 'ChevronRight', '', '1'],
          ['Beat guides…', 'cut-beat-options', 'ListMusic'],
          '-',
          ['Ripple later clips on this track', 'toggle', 'ArrowRightToLine', '', 'ripple', ui.ripple],
          ['Show clip thumbnails', 'toggle', 'Film', '', 'showThumbnails', ui.showThumbnails],
          '-',
          'Track height',
          ['Compact · 64 px', 'cut-track-size', 'Rows2', '', '64', size === 64],
          ['Standard · 86 px', 'cut-track-size', 'Rows2', '', '86', size === 86],
          ['Comfortable · 119 px', 'cut-track-size', 'Rows2', '', '119', size === 119],
          '-',
          ['Fit tracks to time', 'zoom', 'Scan', '', 'fit'],
          ['Timeline settings…', 'options', 'Settings2', '', 'timeline'],
        ],
        264
      );
      return;
    }
    pop(
      at(el),
      [
        ['Timeline settings…', 'options', 'Settings2', '', 'timeline'],
        ['Snapping…', 'options', 'Magnet', '', 'snap'],
        ['Onion skin…', 'options', 'Blend', '', 'onion'],
        ['Audio preview…', 'options', 'Volume2', '', 'audio'],
        ['Preferences…', 'options', 'Settings', '', 'prefs'],
        '-',
        ['Columns & switches', 'columns', 'ListFilter', '›'],
        ['Scene duration…', 'scene-duration', 'Timer'],
        ['Edit work area…', 'work-area', 'StretchHorizontal'],
        ['Reset work area', 'work-reset', 'RotateCcw'],
        ['Fit timeline', 'zoom', 'Scan', 'Shift Z', 'fit'],
        ['Reset layout', 'reset-layout', 'PanelsTopLeft'],
      ],
      231
    );
  },
  'cut-clip-settings': () => {
    pref({ phone: 'clip' });
    const current = useLayout.getState().rooms.Cut;
    editLayout('Cut', {
      pos: { ...current.pos, clip: 'right' },
      hide: { ...current.hide, right: false },
      active: { ...current.active, right: 'clip' },
    });
  },
  'cut-track-size': (v) => {
    const size = +v;
    if ([64, 86, 119].includes(size)) desk({ size });
  },
  'mobile-timeline-options': (_, el) => {
    const ui = readUI();
    const modeTools =
      ui.mode === 'graph'
        ? [
            ['Speed graph', 'graph-setting', 'Activity', '', 'speed', ui.graph.speed],
            ['Normalize channels', 'graph-setting', 'Scaling', '', 'normalized', ui.graph.normalized],
            ['Show tangents', 'graph-setting', 'Tangent', '', 'handle', ui.graph.handle],
            ['Interpolation', 'ease-menu', 'Spline', '›'],
          ]
        : ui.mode === 'sheet'
          ? [
              ['Drawing options', 'cel-menu', 'Pencil', '›'],
              ['Show notes', 'toggle', 'Text', '', 'showNotes', ui.showNotes],
            ]
          : [
              ['Selection tool', 'clip-tool', 'MousePointer2', 'V', 'select', ui.clipTool === 'select'],
              ['Razor tool', 'clip-tool', 'Scissors', 'C', 'razor', ui.clipTool === 'razor'],
              ['Time range tool', 'clip-tool', 'StretchHorizontal', 'R', 'range', ui.clipTool === 'range'],
            ];
    pop(
      at(el),
      [
        'Timeline tools',
        ...modeTools,
        ['Add keyframe', 'add-key', 'DiamondPlus', 'K'],
        ['Insert drawing', 'cel', 'SquarePlus', 'F7', 'new'],
        ['Add marker', 'marker', 'BookmarkPlus', '*'],
        ['Snapping', 'toggle', 'Magnet', 'S', 'snap', ui.snap],
        ['Onion skin', 'toggle', 'Blend', 'O', 'onion', ui.onion],
        ['Auto-keyframe', 'toggle', 'DiamondPlus', 'A', 'auto', ui.auto],
        '-',
        'Playback & view',
        ['Playback options', 'play-menu', 'Play', '›'],
        ['Preview window', 'timeline-preview', 'PictureInPicture2', '', '', ui.timelinePreview],
        ['Maximize timeline', 'maximize', ui.uiMode === 'time' ? 'Minimize2' : 'Maximize2', 'Tab', 'time'],
        '-',
        ['Timeline settings…', 'options', 'Settings2', '', 'timeline'],
        ['Snapping settings…', 'options', 'Magnet', '', 'snap'],
        ['Onion skin settings…', 'options', 'Blend', '', 'onion'],
        ['Audio preview settings…', 'options', 'Volume2', '', 'audio'],
        ['Preferences…', 'options', 'Settings', '', 'prefs'],
        ['Columns & switches', 'columns', 'ListFilter', '›'],
        ['Scene duration…', 'scene-duration', 'Timer'],
        ['Edit work area…', 'work-area', 'StretchHorizontal'],
        ['Reset work area', 'work-reset', 'RotateCcw'],
        ['Fit timeline', 'zoom', 'Scan', 'Shift Z', 'fit'],
        ['Reset layout', 'reset-layout', 'PanelsTopLeft'],
      ],
      250
    );
  },
  workspaces: (_, el) => {
    const st = usePanes.getState(),
      names = st.named;
    const u = readUI();
    const chosen =
      u.uiMode === 'studio' && u.leftOpen && u.rightOpen ? activeLayout(st, timelineVisible(u)) : undefined;
    pop(
      at(el),
      [
        'Layout presets',
        ...layouts.map(([id, title, icon]) => [title, 'preset-layout', icon, '', id, chosen?.preset === id]),
        ...(names.length
          ? [
              'Saved layouts',
              ...names.map((p) => [
                p.name,
                'named-layout',
                'LayoutTemplate',
                '',
                p.name,
                chosen?.name === p.name,
              ]),
            ]
          : []),
        '-',
        ['Manage layouts…', 'manager', 'Settings2'],
        ['Customize workspace…', 'personalize', 'Wrench'],
        ['Settings & profiles…', 'profiles', 'CircleUserRound'],
        '-',
        ['Save workspace', 'save-workspace', 'Save'],
        ['Load workspace', 'load-workspace', 'Folder'],
        ['Reset layout', 'reset-layout', 'RotateCcw'],
      ],
      252,
      'layouts'
    );
  },
  'named-layout': (name) => {
    const p = usePanes.getState().named.find((t) => t.name === name);
    if (!p) return;
    patchUI({
      leftOpen: true,
      rightOpen: true,
      uiMode: 'studio',
      drawer: null,
      timelineOpen: p.timeline ?? readUI().timelineOpen,
    });
    const { left, right, split } = restore(p);
    patchUI({ left, right, split });
    workLayout();
    refresh();
    say('Layout loaded · ' + p.name, 'PanelsTopLeft');
  },
  'preset-layout': (id) => {
    if (readUI().mode === 'edit') setMode('timeline');
    const { a, timeline } = preset(id);
    patchUI({ uiMode: 'studio', leftOpen: true, rightOpen: true, drawer: null, timelineOpen: timeline });
    changeLayout(a);
    putPanes({ mobile: readUI().mobile && id === 'Paint' ? 'materials' : undefined, raised: undefined });
    const { left, right, split } = layout();
    patchUI({ left, right, split });
    workLayout();
    refresh();
  },
  'save-workspace': () => saveWorkspace(),
  'load-workspace': () => restoreWorkspace(),
  manager: () => showManager(),
  materials: () => showSurface(),
  'map-studio': () => mapStudio(createPatch),
  tideglass: () => {
    if ((workingProject().materials?.length ?? 0) > 253)
      return say('This example needs space for three more materials');
    mutate(() => {
      const { scenes, main, lead } = tideglass();
      for (const sc of scenes) addCompAsset(sc);
      enterScene(main.id, 0);
      setMode('timeline');
      selectLayer(lead.id);
      patchUI({
        lib: 'assets',
        timelineOpen: true,
        leftOpen: true,
        rightOpen: true,
        section: 'transform',
        assetQ: '',
        asset: '',
        spaceOpen: false,
        uiMode: 'studio',
        tool: 'select',
        rigLayer: undefined,
      });
      closeDrawer();
    }, 'Tideglass · 4 scenes added. Press Space to play.');
    brush({ tab: 'Maps', map: 'base', active: undefined, showLights: true });
    if (!readUI().mobile) showSurface();
  },
  'reset-layout': () => {
    resetStudio();
    resetPanels();
    const fields = [
      'drawer',
      'left',
      'right',
      'split',
      'col',
      'height',
      'layerHeights',
      'uiMode',
      'timelineOpen',
      'layout',
      'panX',
      'panY',
      'canvasZoom',
      'zoom',
      'mode',
      'section',
      'rightOpen',
      'leftOpen',
      'showWave',
      'showMini',
      'showMarkers',
      'showLabels',
      'showLayerIcons',
      'showSolo',
      'units',
    ] as const satisfies readonly (keyof EditorUI)[];
    patchUI(Object.fromEntries(fields.map((k) => [k, copy(defaults[k])])));
    workLayout();
    refresh();
  },
  'toggle-timeline': () => setTimelineOpen(!timelineVisible(readUI())),
  maximize: (v) => setWorkspace(v),
  drawer: (v) => openDrawer(v),
  'drawer-close': () => closeDrawer(),
  'dock-close': (v) => {
    closeDrawer();
    if (readUI().mobile) return;
    patchUI(v === 'library' ? { leftOpen: false } : { rightOpen: false });
  },
  shelf: (v, el) => {
    if (el instanceof HTMLElement && el.getAttribute('aria-pressed') === 'true')
      return run('dock-close', 'library');
    patchUI({ assetQ: '', lib: v === 'fx' || v === 'scene' || v === 'tools' ? v : 'assets' });
    $('assets').scrollTop = 0;
    openDrawer('library');
  },
  'asset-layout': () => {
    patchUI({ layout: readUI().layout === 'grid' ? 'list' : 'grid' });
  },
  asset: (v) => {
    patchUI({ asset: v });
  },
  'asset-more': (v, el) => {
    let m = media(v);
    if (!m) return;
    pop(
      at(el),
      [
        m.name,
        ['Insert at playhead', 'insert', 'Plus', '', v],
        ['Insert at start', 'insert-start', 'ArrowLeftToLine', '', v],
        m.scene && [
          workingProject().scenes[m.scene]?.character ? 'Edit source' : 'Open scene',
          'scene',
          'Clapperboard',
          '',
          m.scene,
        ],
        m.scene && ['Export asset…', 'asset-export', 'FileDown', '', v],
        ['Rename…', 'asset-rename', 'Pencil', '', v],
        !m.scene && !m.builtin && m.w && ['Footage settings…', 'footage-settings', 'Film', '', v],
        !m.scene && ['Relink media…', 'relink', 'Link', '', v],
        ['Remove from assets', 'asset-remove', 'Trash2', '', v],
      ],
      211
    );
  },
  insert: (v) => insertAsset(v),
  'insert-start': (v) => insertAsset(v, 0),
  'asset-export': (v) => void exportLibraryAsset(v),
  'asset-rename': (v) => {
    const asset = media(v);
    if (asset) inputDialog('Rename asset', 'Name', asset.name, (n) => mutate(() => (asset.name = n)));
  },
  'asset-remove': (v) => {
    if (
      graphDocuments(workingProject()).some((g) =>
        g.nodes.some((n) => n.kind === 'imageMap' && n.values.asset === v)
      )
    )
      return say('Still used by an Image Texture node', 'Info');
    const mat = workingProject().materials?.find((m) =>
      materialInputs(m).some(
        (a) =>
          (a.src === 'Image' && a.ref === v) ||
          (a.src === 'Composition' && !!a.ref && a.ref === media(v)?.scene) ||
          a.paint?.some((d) => d.tip === 'Image' && d.ref === v)
      )
    );
    if (mat) return say('Still used by material · ' + mat.name, 'Info');
    if (
      Object.values(workingProject().scenes).some((sc) =>
        sc.layers.some(
          (l) =>
            l.reel?.takes?.includes(v) ||
            l.src === v ||
            l.photo?.asset === v ||
            (l.child && l.child === media(v)?.scene)
        )
      )
    ) {
      say('Remove this asset’s layers first', 'Info');
      return;
    }
    mutate(() => (workingProject().media = workingProject().media.filter((m) => m.id !== v)));
  },
  relink: (v) => {
    setRelink(v);
    $('mediaInput').click();
  },
  replace: () => {
    let l = cur();
    if (!assertEditable(l)) return;
    if (l.type === 'video') return placeVideo({ asset: l.src, replace: l.id });
    const texture = l.space?.role === 'World' || l.space?.role === 'Block';
    modal(
      'Replace source',
      field(
        'Source',
        'id',
        l.src,
        workingProject()
          .media.filter((m) => (texture ? m.type === 'image' && !m.builtin : m.type === l.type))
          .map((m) => [m.id, m.name])
      ),
      {
        ok: 'Replace',
        submit: (v) =>
          mutate(() => {
            if (l.type === 'audio' && l.reel?.pair) return say('Unlink this row first', 'Info');
            if (l.type === 'audio' && media(v.id)) replaceClip(scene(), l, media(v.id)!);
            else l.src = v.id;
          }),
      }
    );
  },
  scenes: (_, el) =>
    pop(
      at(el),
      [
        readUI().stack.length && [
          'Back to ' + workingProject().scenes[last(readUI().stack).id]?.name,
          'scene-back',
          'CornerUpLeft',
        ],
        ...Object.values(workingProject().scenes).map((s) => [
          s.name,
          'scene',
          'Clapperboard',
          '',
          s.id,
          readUI().scene === s.id,
        ]),
        '-',
        ['Scene duration…', 'scene-duration', 'Timer'],
        ['Scene settings…', 'scene-settings', 'Settings2'],
        ['New scene…', 'scene-settings', 'Plus', '', 'scene'],
      ],
      230
    ),
  scene: (v) => {
    if (readUI().scene !== v) enterScene(v);
  },
  'scene-back': () => {
    const obj = readUI().stack.at(-1);
    patchUI({ stack: readUI().stack.slice(0, -1) });
    if (obj) {
      enterScene(obj.id, obj.frame, false);
      if (L(obj.sel[0])) selectLayer(obj.sel[0]);
      patchUI({ sel: obj.sel });
      if (obj.mode && obj.mode !== readUI().mode) setMode(obj.mode);
      refresh();
    }
  },
  'open-comp': () => {
    let l = cur();
    if (!l?.child) {
      say('Choose a nested composition', 'Info');
      return;
    }
    closeDrawer();
    enterScene(
      l.child,
      Math.round((localTime(l, readUI().frame) / scene().fps) * workingProject().scenes[l.child].fps)
    );
  },
  'unique-comp': () => {
    let l = cur();
    if (!l?.child) return;
    mutate(() => {
      let c = copy(workingProject().scenes[l.child!]);
      c.id = uid();
      c.name += ' copy';
      workingProject().scenes[c.id] = c;
      addCompAsset(c);
      l.child = c.id;
      if (c.character) l.src = workingProject().media.find((m) => m.scene === c.id)?.id || '';
      l.name = c.name;
    }, 'Instance made unique');
  },
  override: () => overrideDialog(),
  precompose: () => precompose(),
  'footage-settings': (v) => footageSettings(v),
  'cache-work': (v) => {
    if (scene().layers.some((l) => l.type === 'video' || l.type === 'comp')) {
      say('This cache is for still and drawing scenes', 'Info');
      return;
    }
    buildPreview(v === 'load');
  },
});
