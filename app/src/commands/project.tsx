import { confirmProjectTransition } from '@/engine/projectGuard';
import { chooseDestination, writeProjectDestination, destinationMessage } from '@/engine/saveFile';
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
import { resetPanels } from '@/desk/prefs';
import { placeVideo } from '@/reel/Place';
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
  recovery,
  restoreWorkspace,
  saveProject,
  openProject,
  saveWorkspace,
  savedAt,
  setRelink,
  store,
} from '@/engine/io';
import { openNewProjectWizard } from '@/alpha/NewProjectWizard';
import { copy, last, uid } from '@/model/math';
import { L, cur, media, scene } from '@/state/access';
import { editor, patchUI, readUI, selectLayer, workingProject } from '@/state/editor';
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
      await writeProjectDestination(
        target,
        new Blob([JSON.stringify(bundle())], { type: 'application/json' })
      );
      say(
        (target.kind === 'download' ? 'Download started: ' : 'Export saved: ') + destinationMessage(target),
        'FileDown'
      );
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
  'save-status': (_, el) =>
    pop(
      at(el),
      [
        readUI().saveFailed
          ? 'Browser storage restricted'
          : editor().dirty
            ? 'Unsaved changes'
            : savedAt
              ? 'Local copy · ' + new Date(savedAt).toLocaleTimeString()
              : 'Local project',
        ['Save a project file', 'save', 'FileDown', 'Ctrl S'],
        ['Restore autosave…', 'restore', 'History'],
        ['Auto-recovery', 'toggle', 'HardDrive', '', 'autosave', readUI().autosave],
      ],
      230
    ),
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
  'timeline-options': (_, el) =>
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
    ),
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
