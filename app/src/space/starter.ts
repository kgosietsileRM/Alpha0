import { courier } from './courier';
import { makeLayer, makeScene } from '@/model/factory';
import type { LayerType, Scene } from '@/model/types';
import { insertKey } from '@/model/tracks';
import { installSpace, type Spatial } from './data';

/** All parts are regular, individually editable layers. No baked mesh or movie. */
export function starter(parent: Scene, name: string, kind: string) {
  const sc = makeScene(name, parent.w, parent.h, parent.fps, parent.n),
    h = sc.h,
    w = sc.w;
  function add(type: LayerType, name: string, o: Spatial, v: Record<string, number>, color?: string) {
    const l = installSpace(makeLayer(type, name, '', sc), sc, o, v, color);
    sc.layers.push(l);
    return l;
  }
  if (kind === 'Sky courier') return courier(sc);
  const plaza = kind === 'Orbit plaza';
  sc.space = { mode: plaza ? 'Cinematic' : 'Lit' };
  const cam = add(
    'camera',
    'Camera 01',
    { role: 'Camera', projection: 'Perspective', targetMode: plaza ? 'Target' : 'Free' },
    plaza
      ? {
          x: w * 0.5 - h * 0.44,
          y: h * 0.28,
          z: -h * 1.6,
          lens: Math.min(39, (84 * h) / w),
          ty3: h * 0.48,
          focus: h * 1.65,
          dof: 4,
        }
      : {}
  );
  if (kind === 'Camera only') return sc;
  if (plaza) {
    insertKey(cam, 'x', 0, w * 0.5 - h * 0.44, 'Ease In Out');
    insertKey(cam, 'x', sc.n - 1, w * 0.5 + h * 0.46, 'Ease In Out');
  }
  add(
    'light',
    'Key · warm',
    { role: 'Light', light: 'Directional', targetMode: 'Target' },
    { x: w * 0.5 - h * 0.9, y: -h * 0.5, z: -h * 0.45, power3: 2.3 },
    '#fff1dc'
  );
  add(
    'light',
    'Rim · cool',
    { role: 'Light', light: 'Point', cast: false },
    { x: w * 0.5 + h * 0.33, y: h * 0.35, z: h * 0.28, power3: 0.65, range3: h * 1.15 },
    '#69baff'
  );
  function block(
    shape: Spatial['shape'],
    name: string,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    color: string,
    values: Record<string, number> = {}
  ) {
    return add(
      'model',
      name,
      { role: 'Block', shape },
      {
        x: w * 0.5 + x * h,
        y: h * y,
        z: h * z,
        wide3: h * width,
        high3: h * height,
        deep3: h * depth,
        ...values,
      },
      color
    );
  }
  // An editable example rig: two hinged parts, a pole, a tracked light
  // and a glowing payload. Its animation is made entirely of ordinary keys.
  if (kind === 'Signal arm') {
    const blue = '#253455',
      teal = '#57c5d8',
      orange = '#fd7936',
      ice = '#cff8ff';
    const bone = 0.335 * h;
    const target = add(
      'null',
      'Signal · Target',
      { role: 'Control' },
      { x: w / 2 + h * 0.19, y: h * 0.4, z: 0 },
      '#65edc4'
    );
    const pole = add(
      'null',
      'Signal · Pole',
      { role: 'Control' },
      { x: w / 2 - h * 0.26, y: 0.06 * h, z: h * 0.16 },
      '#b7adff'
    );
    const root = add(
      'bone',
      'Shoulder',
      { role: 'Joint', ikTarget: target.id, pole: pole.id },
      { x: w / 2 - h * 0.26, y: h * 0.635, tip: bone }
    );
    const elbow = add('bone', 'Elbow', { role: 'Joint', linked: true }, { x: bone, y: 0, tip: bone });
    elbow.parent = root.id;
    for (const [i, poses] of [
      [0.23, 0.47, -0.05],
      [0.11, 0.315, 0.09],
      [0.34, 0.495, 0.04],
      [0.24, 0.36, -0.13],
      [0.23, 0.47, -0.05],
    ].entries()) {
      const f = Math.round(((sc.n - 1) * i) / 4);
      insertKey(target, 'x', f, w / 2 + poses[0] * h, 'Ease In Out');
      insertKey(target, 'y', f, poses[1] * h, 'Ease In Out');
      insertKey(target, 'z', f, poses[2] * h, 'Ease In Out');
    }
    function mount(
      joint: typeof root,
      shape: Spatial['shape'],
      name: string,
      x: number,
      z: number,
      width: number,
      height: number,
      depth: number,
      tint: string,
      glow = 0
    ) {
      const l = block(shape, name, 0, 0, z, width, height, depth, tint, {
        x: x * h,
        y: 0,
        rough: 29,
        metal: 38,
        glow,
      });
      l.parent = joint.id;
      l.space!.linked = true;
    }
    for (const joint of [root, elbow]) {
      mount(joint, 'Box', joint.name + ' · Arm', 0.1675, 0, 0.31, 0.075, 0.08, orange);
      mount(joint, 'Box', joint.name + ' · Strip', 0.1675, -0.043, 0.23, 0.015, 0.012, ice, 80);
      mount(joint, 'Sphere', joint.name + ' · Pivot', 0, 0, 0.132, 0.132, 0.132, blue);
      mount(joint, 'Sphere', joint.name + ' · Hub', 0, -0.065, 0.061, 0.061, 0.022, teal, 25);
    }
    mount(elbow, 'Torus', 'Beacon ring', 0.335, 0, 0.21, 0.21, 0.085, blue);
    mount(elbow, 'Sphere', 'Payload', 0.335, 0, 0.116, 0.116, 0.116, '#82ffff', 145);
    const lamp = add(
      'light',
      'Inside beacon',
      { role: 'Light', light: 'Point', constraint: 'Follow', target: target.id },
      { power3: 0.026, range3: 0.54 * h },
      teal
    );
    lamp.space!.cast = false;
    for (const [i, d] of [0.27, 0.25, 0.23].entries())
      block(
        'Cylinder',
        'Pedestal ' + (i + 1),
        -0.26,
        0.769 - i * 0.052,
        0,
        d,
        0.052,
        d,
        [blue, teal, orange][i],
        { glow: i === 1 ? 55 : 0 }
      );
    block('Floor', 'Stage', 0, 0.82, 0, 6, 0.05, 4, blue, { rough: 32, metal: 50 });
    for (const side of [-1, 1])
      for (let i = 0; i < 4; i++) {
        const x = side * (0.58 + i * 0.15),
          y = 0.25 + 0.08 * i;
        block('Cylinder', 'Relay', x, 0.8 - y / 2, 0.35, 0.125, y, 0.125, blue);
        block('Cylinder', 'Relay light', x, 0.845 - y, 0.35, 0.13, 0.015, 0.13, i % 2 ? teal : orange, {
          glow: 95,
        });
      }
    block('Cylinder', 'Halo', 0.065, 0.36, 1.06, 0.84, 0.01, 0.84, '#ff9474', { rx: 90, glow: 21 });
    add(
      'environment',
      'Dusk',
      { role: 'World', sky: 'Gradient', ground: '#7363a7' },
      { ambient3: 0.51, exposure3: 0.9, reflect3: 0.45, bloom3: 37, fog3: 14, vignette3: 28 },
      '#101930'
    );
    cam.space!.targetMode = 'Target';
    cam.space!.focusTarget = target.id;
    cam.props.z.v = -1.8 * h;
    cam.props.y.v = 0.21 * h;
    cam.props.lens.v = Math.min(56, (69 * h) / w);
    cam.props.ty3.v = 0.452 * h;
    cam.props.dof.v = 9;
    for (const [i, pos] of [-0.44, 0.42, -0.44].entries())
      insertKey(cam, 'x', Math.round(((sc.n - 1) * i) / 2), w / 2 + h * pos, 'Ease In Out');
    sc.space.mode = 'Cinematic';
    return sc;
  }
  if (plaza) {
    const black = '#172534',
      gold = '#ff925f',
      blue = '#487a97';
    const ball = block('Sphere', 'Beacon', 0, 0.43, 0, 0.25, 0.25, 0.25, gold, {
      metal: 65,
      rough: 23,
      glow: 38,
    });
    for (const [i, y] of [0.43, 0.38, 0.43].entries())
      insertKey(ball, 'y', Math.round(((sc.n - 1) * i) / 2), h * y, 'Ease In Out');
    const ring = block('Torus', 'Orbit', 0, 0.42, 0, 0.64, 0.64, 0.13, '#ffa55d', {
      glow: 125,
      metal: 70,
      rough: 24,
      rx: 52,
      ry: 32,
    });
    insertKey(ring, 'rot', 0, -28, 'Ease In Out');
    insertKey(ring, 'rot', sc.n - 1, 38, 'Ease In Out');
    for (let i = 0; i < 4; i++)
      block(
        'Cylinder',
        'Dais ' + (i + 1),
        0,
        0.62 + i * 0.048,
        0,
        0.36 + i * 0.095,
        0.048,
        0.36 + i * 0.095,
        i === 1 ? gold : black,
        { metal: 50, rough: 32, glow: i === 1 ? 55 : 0 }
      );
    for (const sign of [-1, 1])
      for (let i = 0; i < 5; i++) {
        const x = sign * (0.57 + 0.085 * i),
          height = 0.38 + i * 0.13 + (sign > 0 ? 0.1 : 0),
          z = 0.55 - i * 0.26;
        block(
          'Box',
          'Pillar ' + (sign > 0 ? 'R' : 'L') + (i + 1),
          x,
          0.79 - height / 2,
          z,
          0.18,
          height,
          0.2,
          i % 2 ? blue : '#284b64',
          { ry: sign * 18, metal: 26, rough: 30 }
        );
        block('Box', 'Edge light', x, 0.78 - height, z, 0.181, 0.014, 0.201, i % 2 ? '#8eeaff' : gold, {
          ry: sign * 18,
          glow: 185,
        });
      }
    block('Cylinder', 'Sun disc', -0.38, 0.22, 1.4, 0.62, 0.02, 0.62, '#ffe2a3', { rx: 90, glow: 135 });
    block('Floor', 'Plaza', 0, 0.81, 0, 7, 0.05, 5, '#203c51', { metal: 56, rough: 28 });
  } else block('Floor', 'Floor', 0, 0.68, 0, 3, 0.04, 2, '#77849a');
  const env = add(
    'environment',
    'Environment',
    { role: 'World', sky: plaza ? 'Sunset' : 'Gradient', ground: plaza ? '#f7a57f' : '#a2bbce' },
    plaza ? { exposure3: 0.98, ambient3: 0.83, bloom3: 53, fog3: 16, reflect3: 0.85 } : {},
    '#36435e'
  );
  if (!plaza) env.space!.ground = '#a8b5cc';
  return sc;
}
