import { maximized } from '@/timeline/maximized';
import { desk, useDesk, showEdit, showSounds, rooms, type Room } from '@/reel/desk';
import { isArt } from '@/art/catalog';
import { memory } from '@/art/memory';
import { leaveRig } from '@/flat/rigActions';
import { $ } from '@/app/dom';
import { closeDialog, pop, say } from '@/app/overlays';
import { setTimelineOpen, setWorkspace } from '@/app/workspace';
import { markerDialog, workDialog } from '@/commands/forms';
import { register, run } from '@/commands/registry';
import { inputDialog } from '@/components/Fields';
import { audioGain } from '@/engine/audio';
import { invalidate, paintOverlay, paintPreview, sceneSize } from '@/engine/compositor';
import { db, scheduleSave, store } from '@/engine/io';
import { go, jump, pause, play, syncTransport } from '@/engine/transport';
import { modes } from '@/model/constants';
import { kit } from '@/studio/personal';
import { type Tool } from '@/model/types';
import { clock, cur, parseFrame, scene } from '@/state/access';
import { editor, patchUI, readUI, resetSelection } from '@/state/editor';
import { mutate } from '@/state/history';
import { timelineVisible, type EditorUI } from '@/state/view';
import { measureTimeline, pxAt, setMode, viewport, zoomTo } from '@/timeline/viewport';
import { at } from './menus';

const inCut = () => readUI().mode === 'edit' && timelineVisible(readUI()) && useDesk.getState().tab === 'Cut';
register({
  'timeline-preview': () => {
    const u = readUI();
    patchUI(
      maximized(u)
        ? { timelinePreview: !u.timelinePreview }
        : { timelinePreview: true, uiMode: 'time', drawer: null }
    );
  },
  'reel-room': (v) => {
    if (v === 'Sounds') return showSounds();
    if (Object.hasOwn(rooms, v)) showEdit(v as Room);
  },
  tool: (v) => {
    if (v === 'select' && inCut()) {
      desk({ tool: 'Move' });
      patchUI({ range: null, tool: 'select', clipTool: 'select' });
      paintOverlay();
      return;
    }
    if (v === 'eraser' || v === 'text') return run('art-tool', v);
    if (v !== 'hand' && readUI().rigLayer && cur()?.skeleton) leaveRig();
    patchUI({
      ...(v === 'brush' ? { drawAs: 'pixel' as const, artMode: 'pixel' as const } : {}),
      ...(isArt(v) ? memory(v, readUI().artMode) : {}),
      ...(v === 'hand' ? {} : { rigLayer: undefined }),
      tool: v as Tool,
      clipTool: 'select',
      ...(v === 'select' ? {} : { spaceOpen: false }),
    });
    paintOverlay();
    if (readUI().uiMode === 'time') {
      setWorkspace('studio');
    }
  },
  'clip-tool': (v) => {
    if (inCut()) {
      const next = v === 'razor' ? 'Blade' : v === 'range' ? 'Range' : 'Move';
      const tool = useDesk.getState().tool === next ? 'Move' : next;
      desk({ tool });
      if (tool !== 'Range') patchUI({ range: null });
      return;
    }
    patchUI({
      clipTool: (v === 'razor' || v === 'range') && v !== readUI().clipTool ? v : 'select',
      tool: 'select',
    });
  },
  'view-fit': () => {
    patchUI({ canvasZoom: 1, panX: 0, panY: 0, viewAngle: 0, fitNonce: (readUI().fitNonce ?? 0) + 1 });
    sceneSize();
    paintPreview();
  },
  viewzoom: (_, el) =>
    pop(
      at(el),
      [
        ['Fit to panel', 'view-fit', 'Scan', '', '', readUI().canvasZoom === 1],
        ...[25, 50, 75, 100, 150, 200].map((k) => [
          k + '%',
          'monitor-zoom',
          'ZoomIn',
          '',
          k,
          readUI().canvasZoom !== 1 && Math.round(readUI().fitScale * readUI().canvasZoom * 100) === k,
        ]),
        '-',
        ['View options', 'view-options', 'Settings2', '›'],
      ],
      185
    ),
  'monitor-zoom': (v) => {
    patchUI({ panX: 0, panY: 0, canvasZoom: +v / 100 / readUI().fitScale });
    sceneSize();
    paintPreview();
  },
  'view-options': (_, el) =>
    pop(
      at(el),
      [
        ['Rulers and guides', 'toggle', 'Ruler', '', 'rulers', readUI().rulers],
        ['Snap to objects and guides', 'canvas-snap', 'Magnet', '', '', readUI().art.snapNearby],
        ['Grid', 'toggle', 'Grid3X3', '', 'grid', readUI().grid],
        ['Safe margins', 'toggle', 'Scan', '', 'safe', readUI().safe],
        ['Transparency grid', 'toggle', 'Grid2X2', '', 'bg', readUI().bg],
        ['Motion path & pivot', 'toggle', 'Move', '', 'handles', readUI().handles],
        readUI().roi
          ? ['Clear preview region', 'clear-roi', 'X']
          : ['Region guide', 'tool', 'SquareDashed', '', 'roi'],
        ['Fit to panel', 'view-fit', 'Focus'],
        ['Resolution…', 'options', 'Settings2', '', 'prefs'],
        '-',
        ['Cache work area', 'cache-work', 'Film'],
        ['Restore cached preview', 'cache-work', 'HardDrive', '', 'load'],
        ['Clear frame cache', 'clear-cache', 'Trash2'],
      ],
      237
    ),
  'canvas-snap': () => {
    patchUI({ art: { ...readUI().art, snapNearby: !readUI().art.snapNearby } });
    say('Canvas snapping ' + (readUI().art.snapNearby ? 'on' : 'off'));
  },
  'clear-roi': () => {
    patchUI({ roi: null });
    paintOverlay();
  },
  'clear-cache': () => {
    invalidate();
    if (db) store('preview', null).catch(() => {});
    say('Preview cache cleared');
  },
  play: () => (editor().playing ? pause() : play()),
  reverse: () => play(-1),
  step: (v) => {
    pause();
    go(readUI().frame + (+v || 1), true, true);
  },
  jump: (v) => {
    let [k, d] = v.split(':');
    jump(+d, k);
  },
  first: () => {
    pause();
    go(scene().work[0]);
  },
  last: () => {
    pause();
    go(scene().work[1] - 1);
  },
  'play-menu': (_, el) =>
    pop(at(el), [
      ['Play / pause', 'play', 'Play', 'Space'],
      ['Play backwards', 'reverse', 'Rewind', 'Shift Space'],
      ['Loop mode', 'loop', 'Repeat2', '›'],
      ['Speed', 'speed', 'Gauge', '›'],
      ['Audio preview…', 'options', 'Volume2', '', 'audio'],
      ['Go to frame…', 'goto', 'Timer', 'G'],
      ['Scene duration…', 'scene-duration', 'Timer'],
    ]),
  goto: () =>
    inputDialog(
      'Go to frame',
      'Frame number or HH:MM:SS:FF',
      readUI().frame + scene().start,
      (v) => {
        let f = parseFrame(v);
        if (!Number.isFinite(f)) {
          say('Enter a frame or timecode', 'Info');
          return false;
        }
        go(f);
      },
      { icon: 'Timer', ok: 'Go', keepPlaying: false }
    ),
  loop: (_, el) =>
    pop(
      at(el),
      [
        ['Loop', 'set-loop', 'Repeat2', '', 'loop', readUI().loop === 'loop'],
        ['Play once', 'set-loop', 'ArrowRight', '', 'once', readUI().loop === 'once'],
        ['Ping-pong', 'set-loop', 'ArrowLeftRight', '', 'ping', readUI().loop === 'ping'],
        '-',
        ['Reverse playback', 'reverse', 'Rewind', 'Shift Space'],
        ['Playback speed', 'speed', 'Gauge', '›'],
      ],
      211
    ),
  'set-loop': (v) => {
    patchUI({ loop: v === 'once' || v === 'ping' ? v : 'loop' });
    syncTransport();
  },
  speed: (_, el) =>
    pop(
      at(el),
      [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4].map((x) => [
        x + '×',
        'set-speed',
        'Gauge',
        '',
        x,
        readUI().speed === x,
      ]),
      150
    ),
  'set-speed': (v) => {
    patchUI({ speed: +v });
    syncTransport();
  },
  fps: (_, el) =>
    pop(
      at(el),
      [
        ...[12, 15, 23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60].map((f) => [
          f + ' fps',
          'set-fps',
          'Film',
          '',
          f,
          f === scene().fps,
        ]),
        ['Custom…', 'scene-settings', 'Settings2'],
      ],
      172
    ),
  'set-fps': (v) => mutate(() => (scene().fps = +v)),
  mute: () => {
    patchUI({ mute: !readUI().mute });
    if (audioGain) audioGain.gain.value = readUI().mute ? 0 : readUI().volume;
  },
  'work-area': () => workDialog(),
  'work-reset': () => mutate(() => (scene().work = [0, scene().n])),
  'work-edge': (v) =>
    mutate(() => {
      let a = scene().work;
      if (v === 'a') a[0] = Math.min(readUI().frame, a[1] - 1);
      else a[1] = Math.max(readUI().frame + 1, a[0] + 1);
    }),
  marker: () => markerDialog(),
  'edit-marker': (v) => markerDialog(v || readUI().mark || ''),
  'marker-delete': (v) => {
    closeDialog();
    mutate(() => {
      scene().markers = scene().markers.filter((m) => m.id !== v);
      patchUI({ mark: null });
    });
  },
  markers: (_, el) =>
    pop(at(el), [
      ...scene()
        .markers.filter((m) => m.f >= 0 && m.f < scene().n)
        .sort((a, b) => a.f - b.f)
        .map((m) => [m.name, 'go-marker', 'Bookmark', clock(m.f).slice(6), m.id]),
      '-',
      ['Add marker…', 'marker', 'BookmarkPlus', '*'],
      ['Previous marker', 'jump', 'ChevronLeft', '', 'marker:-1'],
      ['Next marker', 'jump', 'ChevronRight', '', 'marker:1'],
    ]),
  'go-marker': (v) => {
    let m = scene().markers.find((m) => m.id === v);
    if (m) {
      go(m.f);
      resetSelection('marker');
      patchUI({ mark: v });
      measureTimeline();
    }
  },
  'timeline-views': (_, el) =>
    pop(
      at(el),
      kit()
        .views.filter((id) => Object.hasOwn(modes, id))
        .map((id) => {
          const [name, icon] = modes[id as keyof typeof modes];
          return [name, 'mode', icon, '', id, readUI().mode === id];
        }),
      220
    ),
  mode: (v) => {
    // Only an explicit view choice should reveal the panel. Drawing commands
    // can change modes internally without interrupting the larger canvas.
    setTimelineOpen(true);
    setMode(v);
  },
  zoom: (v) => {
    if (inCut()) {
      const z = useDesk.getState().zoom,
        x = v === 'in' ? z * 1.4 : v === 'out' ? z / 1.4 : 1;
      desk({ zoom: Math.min(16, Math.max(1, Math.round(x * 4) / 4)) });
      return;
    }
    let z = readUI().mode === 'sheet' ? readUI().xZoom : readUI().zoom;
    if (v === 'selection') {
      let a =
          readUI().range?.a ??
          (readUI().keys.length ? Math.min(...readUI().keys.map((k) => k.f)) : (cur()?.in ?? 0)),
        b =
          readUI().range?.b ??
          (readUI().keys.length ? Math.max(...readUI().keys.map((k) => k.f)) + 1 : (cur()?.out ?? scene().n));
      zoomTo((scene().n / Math.max(4, b - a)) * 0.94);
      $('lanes').scrollLeft = pxAt(a) - viewport().avail * 0.03;
      return;
    }
    zoomTo(v === 'in' ? z * 1.4 : v === 'out' ? z / 1.4 : 1);
  },
  toggle: (v) => {
    if (!Object.hasOwn(readUI(), v)) return;
    const field = v as keyof EditorUI;
    if (typeof readUI()[field] !== 'boolean') return;
    patchUI({ [field]: !readUI()[field] });
    if (v === 'autosave') scheduleSave();
    let labels: Record<string, string> = {
      auto: 'Auto-keyframe',
      onion: 'Onion skin',
      snap: 'Snapping',
      ripple: 'Ripple edit',
      autosave: 'Auto-recovery',
    };
    if (labels[v]) say(labels[v] + (readUI()[field] ? ' on' : ' off'));
    measureTimeline();
    paintPreview();
  },
});
