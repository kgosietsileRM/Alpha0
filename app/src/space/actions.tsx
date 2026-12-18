import { saveDivision, useDivisions } from './ViewportGrid';
import { lensMode } from './LensTools';
import { openDirector, saveView } from './Director';
import { cutList, readFraming } from './editorial';
import { scoutView } from './work';
import { linkStage, withStageLinks, linkIssue } from './stageLink';
import type { Look } from './lighting';
import { Vector3 } from 'three';
import { revealSection } from '@/app/inspector';
import { modal, pop, say } from '@/app/overlays';
import { closeDrawer, openDrawer, refresh } from '@/app/workspace';
import { addLayer } from '@/commands/edit';
import { at } from '@/commands/menus';
import { register, run } from '@/commands/registry';
import { field, help, numField, toggleField, two } from '@/components/Fields';
import { foregroundPass, spaceItems } from '@/engine/compositor';
import { go, pause } from '@/engine/transport';
import { val } from '@/model/interpolate';
import { copy, pad } from '@/model/math';
import { prop } from '@/model/tracks';
import type { Layer } from '@/model/types';
import { driven } from '@/nodes/runtime';
import { cur, editable, put, scene } from '@/state/access';
import { patchUI, readUI, selectLayer } from '@/state/editor';
import { mutate } from '@/state/history';
import { quickSelection } from '@/timeline/gestures';
import { scrollToLayer } from '@/timeline/viewport';
import { installSpace, type RenderMode } from './data';
import { cameraFraming, lightRig, rootSelection, transforms3 } from './editing';
import { location, stagePose } from './pose';
import { LookSetup, ShotBoard } from './StudioDialogs';
import { compositionGuides, navigate, update, useWork, type CompositionGuide } from './work';

function focus3D() {
  closeDrawer();
  if (!document.getElementById('space-panel')) {
    patchUI({ spaceOpen: true, tool: 'select' });
    refresh();
  }
}
function browse() {
  patchUI({ lib: 'scene', assetQ: '' });
  update({ filter: 'All objects' });
  openDrawer('library');
}
export function createShot(src?: Layer) {
  const sc = scene();
  let n = 1;
  while (sc.layers.some((l) => l.name === 'Shot ' + pad(n))) n++;
  const l = addLayer('camera', 'Shot ' + pad(n), '', '');
  if (src) {
    const { id, name } = l;
    Object.assign(l, copy(src), {
      id,
      name,
      folder: undefined,
      hidden: false,
      lock: false,
      solo: false,
      guide: false,
    });
  } else installSpace(l, sc, { role: 'Camera', targetMode: 'Free', projection: 'Perspective' });
  l.in = readUI().frame;
  l.out = sc.n;
  return l;
}
function shots() {
  const sc = scene(),
    cameras = sc.layers.filter((l) => l.space?.role === 'Camera').sort((a, b) => a.in - b.in);
  const pass = foregroundPass(sc, readUI().frame);
  if (!cameras.length && !pass) {
    modal(
      'Camera shots',
      help('This scene uses the default framing. Add an editable camera to start making shots and cuts.'),
      { icon: 'Camera', ok: 'Add camera', submit: () => run('space-add', 'Camera') }
    );
    return;
  }
  modal('Camera shots', <ShotBoard sc={sc} cameras={cameras} pass={pass} />, {
    keepPlaying: true,
    width: 700,
    footer: (
      <button type="button" className="link-button" onClick={() => openDirector('Shots')}>
        <span>Director…</span>
      </button>
    ),
    icon: 'Clapperboard',
    ok: 'Apply',
    submit: (v) => {
      if (v.action === 'render' && pass) {
        focus3D();
        run('open-nodes', pass.group.id);
        patchUI({ nodeInspect: { group: pass.group.id, node: pass.renderer.id } });
        return;
      }
      const src = cameras.find((x) => x.id === v.shot);
      const reason = pass && linkIssue(pass, 'camera');
      if (reason && (v.action === 'match' || v.action === 'duplicate')) {
        say(reason, 'Info');
        return false;
      }
      if (v.action === 'match' && pass && !pass.group.lock) {
        const frame = +v.frame,
          preview = foregroundPass(sc, frame);
        if (preview?.group.id !== pass.group.id || preview.renderer.id !== pass.renderer.id) {
          say('Choose a frame inside this render pass', 'Info');
          return false;
        }
        const sample = stagePose(sc, withStageLinks(preview.recipe, spaceItems(sc, frame)), frame);
        const { options, values } = cameraFraming(sc, sample);
        mutate(
          () => {
            installSpace(createShot(), sc, options, values);
            linkStage(pass, 'camera', readUI().frame);
          },
          'Matched frame ' + frame + ' · Cut at ' + readUI().frame
        );
      } else if (!src) return;
      else if (v.action === 'duplicate')
        mutate(() => {
          createShot(src);
          if (pass) linkStage(pass, 'camera', readUI().frame);
        }, 'Cut added at frame ' + readUI().frame);
      else {
        selectLayer(src.id);
        if (v.action === 'jump') go(+v.frame, false);
        quickSelection();
      }
      focus3D();
      scrollToLayer(cur()!.id);
    },
  });
}
function lightStudio() {
  const sc = scene();
  const pass = foregroundPass(sc, readUI().frame);
  modal('Lighting studio', <LookSetup sc={sc} pass={pass} />, {
    width: 562,
    icon: 'Lightbulb',
    keepPlaying: true,
    ok: 'Apply lighting',
    submit: (v) => {
      mutate(() => {
        if (pass && v.useGraph) linkStage(pass, 'lighting');
        const rig = lightRig(sc, v.look as Look, !!v.sky, !!v.mute, +v.angle, +v.power / 100);
        sc.space = { ...sc.space, mode: v.mode as RenderMode };
        selectLayer(rig[0].id);
        patchUI({ lib: 'scene', assetQ: '', spaceOpen: true, tool: 'select' });
        update({ filter: 'All objects' });
      }, v.look + ' · Editable lighting kit');
      closeDrawer();
    },
  });
}
function keyTransforms() {
  const sc = scene(),
    f = readUI().frame;
  const list = editable().filter((l) => l.space && l.space.role !== 'World');
  if (!list.length) return say('Select unlocked 3D layers first', 'Info');
  mutate(() => {
    for (const l of list) {
      const props = ['Camera', 'Light'].includes(l.space!.role) ? transforms3.slice(0, 6) : transforms3;
      for (const k of props) if (!driven(l, k, f, sc)) put(l, k, f, val(l, k));
    }
  }, `Transform keys · ${list.length} layers at frame ${f}`);
}
function groupController() {
  const sc = scene(),
    f = readUI().frame,
    roots = rootSelection(
      sc.layers,
      editable()
        .filter((l) => l.space && l.space.role !== 'World')
        .map((l) => l.id)
    );
  if (!roots.length) return say('Select one or more unlocked 3D objects', 'Info');
  if (
    roots.some(
      (l) =>
        l.parent ||
        ['x', 'y'].some(
          (k) => driven(l, k, f, sc) || l.props[k]?.expr || l.props[k]?.link || l.props[k]?.bake
        )
    )
  )
    return say('Use root objects with editable X and Y tracks', 'Info');
  const pose = stagePose(sc, spaceItems(sc, f), f),
    center = new Vector3();
  for (const l of roots) center.add(location(pose.actors.get(l.id)!.pivot));
  center.divideScalar(roots.length);
  mutate(() => {
    const g = addLayer('null', 'Rig · ' + roots[0].name, '', '');
    // Rotating about the selection centre must not move keyed children at any
    // other frame. Offset the controller's anchor to keep its initial basis identity.
    installSpace(
      g,
      sc,
      { role: 'Control' },
      {
        x: sc.w / 2 + center.x,
        y: sc.h / 2 - center.y,
        z: -center.z,
        ax: center.x,
        ay: -center.y,
        az: -center.z,
      },
      '#69ddc1'
    );
    for (const l of roots) {
      for (const key of ['x', 'y']) {
        const t = prop(l, key),
          m = (key === 'x' ? sc.w : sc.h) / 2;
        t.v -= m;
        for (const k of t.keys) k.v -= m;
      }
      l.parent = g.id;
      l.space!.linked = true;
      delete l.offsetMatrix;
    }
    update({ filter: 'All objects', isolate: [] });
    patchUI({ lib: 'scene', assetQ: '', spaceOpen: true, tool: 'select' });
  }, `Controller created · ${roots.length} attached`);
}
function snapDialog() {
  const w = useWork.getState();
  modal(
    '3D snapping',
    <>
      {toggleField('Enable snapping', 'snap', w.snap)}
      {two(
        numField('Move (px)', 'step', w.increment, 0.01, 10000),
        numField('Rotation (°)', 'angle', w.angle, 0.01, 360)
      )}
      {field('Move axes', 'local', w.local ? 'local' : 'world', [
        ['world', 'World'],
        ['local', 'Local'],
      ])}
      {help(
        'Shift temporarily toggles snapping during a drag. Scale snaps in 10% steps. Hold Alt after starting a drag for finer control.'
      )}
    </>,
    {
      keepPlaying: true,
      icon: 'Magnet',
      ok: 'Apply',
      submit: (v) =>
        update({ snap: !!v.snap, angle: +v.angle, increment: +v.step, local: v.local === 'local' }),
    }
  );
}
function isolate() {
  if (useWork.getState().isolate.length) return update({ isolate: [] });
  const sc = scene(),
    ids = new Set(readUI().sel);
  for (let i = 0; i < 64; i++) {
    const size = ids.size;
    for (const l of sc.layers) if (l.parent && ids.has(l.parent)) ids.add(l.id);
    if (size === ids.size) break;
  }
  if (
    !sc.layers.some(
      (l) =>
        ids.has(l.id) &&
        ((l.space && ['Model', 'Card', 'Block', 'Joint', 'Control'].includes(l.space.role)) ||
          l.nodeGraph?.nodes.some((n) => n.kind === 'render3D'))
    )
  )
    return say('Select geometry or a rig to isolate', 'Info');
  update({ isolate: [...ids] });
  run('space-frame');
}
register({
  'space-lens-cinema': () => {
    const pass = foregroundPass(scene(), readUI().frame);
    if (!pass?.recipe.mode) return run('space-cinema');
    if (pass.group.lock) return say('Unlock the 3D graph to change its render mode.', 'Lock');
    if (pass.recipe.mode === 'Cinematic') return;
    modal(
      'Cinematic rendering',
      help(
        `“${pass.group.name}” has its own render mode. Switch this Render 3D node to Cinematic for preview and export? Other passes keep their settings.`
      ),
      {
        icon: 'Aperture',
        keepPlaying: true,
        ok: 'Use Cinematic',
        submit: () =>
          mutate(() => {
            pass.renderer.values.mode = 'Cinematic';
          }, 'Cinematic · ' + pass.group.name),
      }
    );
  },
  'space-cinema': () =>
    mutate(() => {
      scene().space = { ...scene().space, mode: 'Cinematic' };
    }, 'Cinematic preview enabled'),
  'space-inspect': () => {
    if (cur()?.space) revealSection('spatial');
    else openDrawer('inspector');
  },
  'space-outliner': browse,
  'space-lighting': lightStudio,
  'space-shots': shots,
  'space-director': openDirector,
  'space-lens': (v) => {
    focus3D();
    lensMode(v, useWork.getState().optic === 'Off' ? readFraming(scene(), readUI().frame).v.dof : 0);
  },
  'space-save': (v) => {
    pause();
    const working = v === 'camera' ? undefined : scoutView();
    if (working) saveView(working.angle, working.title);
    else saveView(readFraming(scene(), readUI().frame), 'Camera');
  },
  'space-step-shot': (v) => {
    pause();
    const cuts = cutList(scene()),
      f = readUI().frame;
    if (!cuts) return say('Dynamic shot timing · scrub the timeline instead', 'Info');
    const target = v === '-1' ? cuts.filter((c) => c.a < f).at(-1) : cuts.find((c) => c.a > f);
    if (!target) return say(v === '-1' ? 'First shot' : 'Last shot', 'Info');
    go(target.a, true);
    say(`${target.name} · F ${target.a}–${target.b - 1}`, 'Film');
  },
  'space-key': keyTransforms,
  'space-control': groupController,
  'space-frame': (v) => {
    focus3D();
    const action = v === 'all' ? 'all' : 'focus';
    requestAnimationFrame(() => navigate(action));
  },
  'space-nav': (v) => {
    if (v === 'cutView' || v === 'match' || v === 'ground' || v === 'reset') navigate(v);
  },
  'space-isolate': isolate,
  'space-snap-settings': snapDialog,
  'space-overlay': (v) => {
    const w = useWork.getState();
    if (v === 'clean' && !w.clean) update({ optic: 'Off', scope: false });
    if (
      v === 'gate' ||
      v === 'clean' ||
      v === 'grid' ||
      v === 'rigs' ||
      v === 'paths' ||
      v === 'local' ||
      v === 'snap'
    )
      update({ [v]: !w[v] });
  },
  'space-guide': (v) => {
    if (compositionGuides.some((m) => v === m)) update({ guides: v as CompositionGuide });
  },
  'space-guides': (_, el) =>
    pop(
      at(el),
      [
        'Composition guides',
        ...compositionGuides.map((g) => [g, 'space-guide', 'Frame', '', g, g === useWork.getState().guides]),
      ],
      215
    ),
  'space-actions': (_, el) => {
    const l = cur();
    pop(
      at(el),
      [
        `${readUI().sel.length} selected`,
        ['Inspect selection', 'space-inspect', 'SlidersHorizontal'],
        ['Frame selection', 'space-frame', 'Focus', 'Shift F'],
        [
          useWork.getState().isolate.length ? 'Exit isolation' : 'Isolate in working views',
          'space-isolate',
          'Scan',
        ],
        ['Drop onto floor', 'space-nav', 'ArrowDown', '', 'ground'],
        ['Parent to new controller', 'space-control', 'Crosshair'],
        ['Key transforms', 'space-key', 'DiamondPlus', 'Shift K'],
        ['Build 3D node graph…', 'space-graph', 'Workflow'],
        l?.space?.role === 'Card' && ['Return to flat 2D', 'space-flat', 'Layers'],
        l && !l.space && ['Make 2.5D cards', 'space-card', 'SquareStack'],
        '-',
        ['Rename layer…', 'rename', 'Pencil'],
        ['Duplicate', 'duplicate', 'CopyPlus', 'Ctrl D'],
        l && ['More layer actions', 'layer-menu', 'Ellipsis', '›', l.id],
      ],
      238
    );
  },
  'space-arrange': (v) => {
    const w = useWork.getState();
    if (v === 'reset')
      return saveDivision(
        w.layout === 4
          ? { column: 0.5, row: 0.5 }
          : useDivisions.getState().stacked
            ? { stack: 0.5 }
            : { side: 0.5 }
      );
    saveDivision({ stacked: v === 'rows' });
    useWork.setState({ layout: 2, pane: null });
  },
  'space-views': (_, el) => {
    const w = useWork.getState();
    pop(
      at(el),
      [
        'View tools',
        [
          useDivisions.getState().stacked ? 'Side-by-side split' : 'Stacked split',
          'space-arrange',
          useDivisions.getState().stacked ? 'Columns2' : 'Rows2',
          '',
          useDivisions.getState().stacked ? 'cols' : 'rows',
        ],
        w.layout !== 1 && ['Equalize viewports', 'space-arrange', 'Grid2X2', '', 'reset'],
        ['Scene objects', 'space-outliner', 'Boxes'],
        ['Frame selection', 'space-frame', 'Focus', 'Shift F'],
        ['Frame all', 'space-frame', 'Scan', '', 'all'],
        ['Object actions', 'space-actions', 'Move3d', '›'],
        [
          w.isolate.length ? 'Exit isolation' : 'Isolate in working views',
          'space-isolate',
          'Eye',
          '',
          '',
          !!w.isolate.length,
        ],
        '-',
        ['Clean camera preview', 'space-overlay', 'EyeOff', 'Shift H', 'clean', w.clean],
        ['Composition guides', 'space-guides', 'Frame', '›'],
        ['Output gate on working views', 'space-overlay', 'Scan', '', 'gate', w.gate],
        ['Focus & depth', 'space-lens', 'Crosshair', 'Shift P', '', w.optic !== 'Off'],
        ['Selected motion path', 'space-overlay', 'Route', '', 'paths', w.paths],
        ['Working grid', 'space-overlay', 'Grid3X3', '', 'grid', w.grid],
        ['Rig and camera guides', 'space-overlay', 'Bone', '', 'rigs', w.rigs],
        ['Local move axes', 'space-overlay', 'Axis3d', '', 'local', w.local],
        ['3D snapping…', 'space-snap-settings', 'Magnet', '', '', w.snap],
        '-',
        ['Director…', 'space-director', 'Film', 'Shift D'],
        ['Save working view', 'space-save', 'BookmarkPlus', 'Shift V'],
        ['Camera shots…', 'space-shots', 'Clapperboard'],
        ['Cut to working view', 'space-nav', 'Camera', '', 'cutView'],
        ['Align camera to view', 'space-nav', 'ScanEye', '', 'match'],
        ['Lighting studio…', 'space-lighting', 'Lightbulb'],
      ],
      240
    );
  },
});
