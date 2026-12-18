import { cameraMove } from './CameraMoves';
import { SceneSetup, DepthSetup, RenderSetup } from './StudioDialogs';
import { applyDepth } from './editing';
import { update } from './work';
import { closeDrawer } from '@/app/workspace';
import { modal, pop, say } from '@/app/overlays';
import { refresh } from '@/app/workspace';
import { addLayer } from '@/commands/edit';
import { addCompAsset, enterScene, draftForm } from '@/commands/forms';
import { at, spaceMenuRows } from '@/commands/menus';
import { register, run } from '@/commands/registry';
import { field, help, numField, toggleField, two } from '@/components/Fields';
import { setParent, spaceItems } from '@/engine/compositor';
import { val } from '@/model/interpolate';
import { clamp, pad } from '@/model/math';
import type { Layer, LayerType, Scene } from '@/model/types';
import { scene, put, setValue } from '@/state/access';
import { patchUI, readUI, selectLayer, workingProject } from '@/state/editor';
import { editLayer, mutate } from '@/state/history';
import { assets } from './assets';
import {
  canCard,
  flattenCard,
  focalDistance,
  installSpace,
  lights,
  settings,
  shapes,
  type Spatial,
} from './data';
import { location, stagePose } from './pose';
import { starter } from './starter';

export function enabled(sc: Scene, open?: boolean) {
  return open ?? sc.layers.some((l) => l.space);
}
function focusSpace(browse = false) {
  if (browse) {
    update({ filter: 'All objects', isolate: [], pane: null });
    patchUI({ lib: 'scene', assetQ: '' });
    closeDrawer();
  }
  patchUI({
    spaceOpen: true,
    rigLayer: undefined,
    tool: 'select',
    section: 'spatial',
    rightOpen: true,
  });
}
function add(type: LayerType, name: string, o: Spatial, values: Record<string, number> = {}, color?: string) {
  let label = name,
    n = 1;
  while (scene().layers.some((l) => l.name === label)) label = name + ' ' + pad(++n);
  const l = addLayer(type, label, '', '');
  installSpace(l, scene(), o, values, color);
  focusSpace();
  return l;
}
function camera() {
  return add('camera', '3D Camera', { role: 'Camera', projection: 'Perspective', targetMode: 'Free' });
}
function control(name: string, x: number, y: number, z = 0) {
  return add('null', name, { role: 'Control' }, { x, y, z }, '#61daac');
}
function addShape(shape: Spatial['shape']) {
  const sc = scene(),
    h = sc.h;
  const v: Record<string, number> = {};
  if (shape === 'Floor') v.y = h * 0.5 + Math.round(h * 0.26) / 2 + 6;
  if (shape === 'Wall') v.z = h * 0.45;
  if (shape === 'Plane') v.z = h * 0.26;
  const count = sc.layers.filter(
    (l) => l.space?.role === 'Block' && l.space.shape !== 'Floor' && l.space.shape !== 'Wall'
  ).length;
  if (!Object.keys(v).length && count) {
    const span = Math.max(1, Math.floor(sc.w / (h * 0.285)) | 1),
      slot = count % span;
    v.x = sc.w / 2 + (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * 0.285 * h;
    v.z = Math.floor(count / span) * 0.32 * h;
  }
  const color =
    shape === 'Floor'
      ? '#647488'
      : shape === 'Wall'
        ? '#8496a7'
        : ['#ff844c', '#4bbee1', '#ffbc5a', '#97c098', '#a69afb'][count % 5];
  return add('model', shape!, { role: 'Block', shape }, v, color);
}
function newScene(value?: string) {
  const count = Object.keys(workingProject().scenes).length;
  const name =
    value === 'demo'
      ? 'Sky courier' +
        (Object.values(workingProject().scenes).some((s) => s.name === 'Sky courier') ? ' ' + pad(count) : '')
      : '3D Scene ' + pad(count);
  modal('New 3D scene', <SceneSetup sc={scene()} name={name} demo={value === 'demo'} />, {
    width: 500,
    icon: 'Box',
    ok: 'Create scene',
    submit: (v) =>
      mutate(() => {
        const child = starter(scene(), v.name, v.start);
        workingProject().scenes[child.id] = child;
        addCompAsset(child);
        if (v.nest) {
          const l = addLayer('comp', child.name, '', '');
          l.child = child.id;
          l.cycle = 'Loop';
        }
        enterScene(child.id);
        focusSpace(true);
        if (v.start === 'Signal arm') selectLayer(child.layers.find((l) => l.name === 'Signal · Target')!.id);
      }, 'Opened ' + v.name),
  });
}
function cameraKeys(l: Layer, start: number, length: number, truck: number, crane: number, push: number) {
  if (length <= 0) return;
  for (const [k, d] of [
    ['x', truck],
    ['y', crane],
    ['z', push],
  ] as const) {
    if (!d) continue;
    const v = val(l, k, start, scene());
    put(l, k, start, v, 'Ease In Out');
    put(l, k, Math.min(scene().n - 1, start + length), v + d, 'Ease In Out');
  }
  l.open = true;
  l.show = undefined;
  selectLayer(l.id);
}
function multiplane() {
  const sc = scene(),
    all = sc.layers.filter((l) => canCard(l) && !l.lock && !l.guide),
    selected = all.filter((l) => readUI().sel.includes(l.id));
  if (!all.length) return say('Add an image, drawing, shape, video or nested composition first', 'Info');
  modal('Multiplane setup', <DepthSetup sc={sc} all={all} selected={selected} />, {
    width: 740,
    keepPlaying: true,
    ok: 'Build multiplane',
    icon: 'Layers',
    submit: (v) => {
      const items = all.filter((l) => v['use_' + l.id] && Number.isFinite(+v['depth_' + l.id]));
      if (!items.length) {
        say('Include at least one layer', 'Info');
        return false;
      }
      mutate(() => {
        for (const l of items) applyDepth(l, sc, +v['depth_' + l.id], !!v.keep, !!v.face);
        if (v.camera) {
          const cam = camera();
          cameraKeys(cam, sc.work[0], sc.work[1] - sc.work[0] - 1, +v.truck || 0, 0, +v.push || 0);
        } else selectLayer(items[0].id);
        focusSpace(true);
      }, `Multiplane · ${items.length} cards`);
    },
  });
}
function chain() {
  const sc = scene();
  modal(
    'New bone chain',
    <>
      {field('Name', 'name', 'Arm', 'text', { required: true })}
      {two(
        numField('Bones', 'count', 2, 2, 24, 1),
        numField('Length per bone', 'len', Math.round(sc.h * 0.19), 1, 1e5)
      )}
      {toggleField('Add IK target and pole for the last two bones', 'ik', true)}
      {help(
        'Parent blocks or artwork to joints. Key local rotations for FK and animate the two controls for IK.'
      )}
    </>,
    {
      icon: 'Bone',
      ok: 'Create rig',
      submit: (v) =>
        mutate(() => {
          const n = +v.count,
            d = +v.len,
            x = (sc.w - d * n) / 2;
          const bones: Layer[] = [];
          for (let i = 0; i < n; i++) {
            const bone = add(
              'bone',
              v.name + ' · ' + pad(i + 1),
              { role: 'Joint', linked: true },
              { x: i ? d : x, y: i ? 0 : sc.h / 2, tip: d }
            );
            if (i) bone.parent = bones[i - 1].id;
            bones.push(bone);
          }
          if (v.ik) {
            const pole = control(v.name + ' · Pole', x + (n - 1) * d, sc.h / 2 - d),
              goal = control(v.name + ' · Target', x + (n - 0.35) * d, sc.h / 2 + 0.4 * d);
            bones[n - 2].space!.ikTarget = goal.id;
            bones[n - 2].space!.pole = pole.id;
            selectLayer(goal.id);
          } else selectLayer(bones[0].id);
        }, 'Rig created · Move the controls in a working view'),
    }
  );
}
export function addIK(l: Layer, end: number) {
  const sc = scene(),
    f = readUI().frame,
    a = stagePose(sc, spaceItems(sc, f), f).actors.get(l.id);
  const asset = assets.get(l.src),
    mid = asset?.parents[end] ?? -1,
    base = asset?.parents[mid] ?? -1;
  if (!a || base < 0 || !asset || !a.bones[end])
    return say('Choose an end bone with a parent and grandparent', 'Info');
  if ((l.space!.chains?.length ?? 0) >= 64) return say('Use up to 64 IK chains per model', 'Info');
  if (l.space!.chains?.some((c) => c.end === end)) return say('This chain already has IK', 'Info');
  const root = location(a.bones[base]),
    knee = location(a.bones[mid]),
    tip = location(a.bones[end]);
  const bend = knee.clone().sub(root.clone().lerp(tip, 0.5));
  if (bend.length() < 0.01) bend.set(0, 0, 1);
  const pole = knee.clone().addScaledVector(bend.normalize(), Math.max(sc.h * 0.14, knee.distanceTo(tip)));
  const name = asset.bones[end];
  const target = control(name + ' · IK', sc.w / 2 + tip.x, sc.h / 2 - tip.y, -tip.z);
  const pv = control(name + ' · Pole', sc.w / 2 + pole.x, sc.h / 2 - pole.y, -pole.z);
  (l.space!.chains ??= []).push({ end, target: target.id, pole: pv.id });
  selectLayer(target.id);
}
function renderSettings() {
  const sc = scene(),
    s = settings(sc);
  modal('3D render settings', <RenderSetup sc={sc} />, {
    width: 666,
    ok: 'Apply',
    icon: 'Aperture',
    ...draftForm((v) =>
      mutate(() => {
        scene().space = {
          mode: v.mode as typeof s.mode,
          output: v.output as typeof s.output,
          quality: +v.quality,
          shadowSize: +v.shadowSize,
          aa: !!v.aa,
          shadows: !!v.shadows,
        };
      })
    ),
  });
}
register({
  'space-toggle': () => {
    const open = !enabled(scene(), readUI().spaceOpen);
    patchUI({
      spaceOpen: open,
      rigLayer: undefined,
      tool: 'select',
      ...(!open && readUI().lib === 'scene' ? { lib: 'assets' as const, assetQ: '' } : {}),
    });
    refresh();
  },
  'space-menu': (_, el) =>
    pop(
      at(el),
      [
        ...spaceMenuRows(),
        [
          enabled(scene(), readUI().spaceOpen) ? 'Return to 2D tools' : 'Open 3D views',
          'space-toggle',
          'PanelsTopLeft',
        ],
      ],
      225
    ),
  'block-menu': (_, el) =>
    pop(
      at(el),
      [
        'Blocking objects',
        ...shapes.map((s, i) => [
          s,
          'space-block',
          [
            'Box',
            'Circle',
            'Cylinder',
            'Cone',
            'Square',
            'Grid2X2',
            'PanelTop',
            'CircleDot',
            'Torus',
            'Pyramid',
          ][i],
          '',
          s,
        ]),
      ],
      205
    ),
  'light-menu': (_, el) =>
    pop(at(el), ['3D lighting', ...lights.map((s) => [s + ' light', 'space-light', 'Sun', '', s])], 210),
  'space-new': newScene,
  'space-import': () => {
    say('Choose GLB, glTF, OBJ or FBX with its local sidecars and textures', 'Import');
    run('import');
  },
  'space-render': renderSettings,
  'space-block': (v) => {
    if (shapes.some((s) => s === v)) mutate(() => addShape(v as Spatial['shape']));
  },
  'space-light': (v) =>
    mutate(() =>
      add(
        'light',
        v + ' light',
        { role: 'Light', light: v as Spatial['light'], targetMode: 'Target' },
        {},
        '#fff3db'
      )
    ),
  'space-add': (v) =>
    mutate(() => {
      if (v === 'Camera') camera();
      if (v === 'Control') control('Controller', scene().w / 2, scene().h / 2);
      if (v === 'World')
        add('environment', 'Environment', { role: 'World', sky: 'Sky', ground: '#adbccc' }, {}, '#3b6093');
    }),
  'space-card': (preset) => {
    const layers = scene().layers.filter((l) => readUI().sel.includes(l.id) && canCard(l) && !l.lock);
    if (layers.some((l) => l.socket2 || scene().layers.some((c) => c.socket2 && c.parent === l.id)))
      return say('Detach rigid cutouts before enabling 2.5D', 'Link');
    if (!layers.length) return say('Select unlocked artwork first', 'Info');
    mutate(() => {
      layers.forEach((l) => {
        if (!l.space) {
          installSpace(l, scene(), {
            role: 'Card',
            keepSize: true,
            shading: l.surface ? 'Standard' : 'Unlit',
          });
          if (['near', 'plane', 'far'].includes(preset)) {
            // installSpace already parked the complete original 2D Z track.
            const scale = preset === 'near' ? -0.2 : preset === 'far' ? 0.35 : 0;
            l.props.z = { v: Math.round(focalDistance(scene()) * scale), keys: [] };
            setValue(l, 'parallax', 100);
          }
        }
      });
      focusSpace();
    }, '2.5D · Adjust Z for depth');
  },
  'space-flat': () =>
    editLayer((l) => {
      if (l.space?.role === 'Card') {
        if (l.space.linked && l.parent) setParent(l, '', true);
        flattenCard(l);
      }
    }),
  'space-animate': () => cameraMove('move'),
  'space-orbit': () => cameraMove('orbit'),
  'space-dolly': () => cameraMove('zoom'),
  'space-upgrade': () =>
    editLayer((l) => {
      if (l.type === 'camera') {
        installSpace(
          l,
          scene(),
          { role: 'Camera', targetMode: 'Free' },
          { z: -focalDistance(scene()), focus: focalDistance(scene()) }
        );
        focusSpace();
      }
      if (l.type === 'null') {
        installSpace(l, scene(), { role: 'Control' });
        focusSpace();
      }
      if (l.type === 'bone') {
        installSpace(l, scene(), { role: 'Joint' });
        focusSpace();
      }
    }),
  multiplane: multiplane,
  'space-chain': chain,
  'space-extend': () =>
    editLayer((l) => {
      const b = add(
        'bone',
        'Joint',
        { role: 'Joint', linked: true },
        { x: clamp(val(l, 'tip'), 1, 1e6), y: 0, tip: val(l, 'tip') }
      );
      b.parent = l.id;
    }),
  'space-snap': () =>
    editLayer((l) => {
      for (const k of ['x', 'y', 'z', 'rx', 'ry', 'rot']) setValue(l, k, 0);
    }),
});
