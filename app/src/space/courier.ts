import { makeLayer } from '@/model/factory';
import { insertKey } from '@/model/tracks';
import type { Layer, LayerType, Scene } from '@/model/types';
import { installSpace, layerEntry, type Spatial } from './data';
import { frameOf, namedAngle } from './angles';
import { stagePose } from './pose';
import { rawValue } from '@/model/interpolate';

/** A three-shot miniature, assembled entirely from editable blocking layers.
 * The lift, cabin and beacons travel on one animated control. Dimensions
 * below are relative to frame height, not a particular screen resolution. */
export function courier(sc: Scene) {
  const { w, h, n } = sc;
  const unit = h,
    origin = w / 2;
  const navy = '#183450',
    coral = '#f66035',
    cream = '#fff1c8',
    brass = '#ffa44b',
    sea = '#1d98a5',
    aqua = '#89fffc';
  const add = (type: LayerType, name: string, space: Spatial, v: Record<string, number>, color?: string) => {
    const l = installSpace(makeLayer(type, name, '', sc), sc, space, v, color);
    sc.layers.push(l);
    return l;
  };
  const block = (
    shape: Spatial['shape'],
    name: string,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    color: string,
    values: Record<string, number> = {},
    parent?: Layer
  ) => {
    const l = add(
      'model',
      name,
      { role: 'Block', shape },
      {
        x: x * unit + (parent ? 0 : origin),
        y: y * unit,
        z: z * unit,
        wide3: width * unit,
        high3: height * unit,
        deep3: depth * unit,
        ...values,
      },
      color
    );
    if (parent) {
      l.parent = parent.id;
      l.space!.linked = true;
    }
    return l;
  };
  const arc = (l: Layer, k: string, values: number[], ease = 'Ease In Out') => {
    values.forEach((v, i) => insertKey(l, k, Math.round((i * (n - 1)) / (values.length - 1)), v, ease));
  };
  sc.space = { mode: 'Cinematic', shadows: true, shadowSize: 512 };
  const rig = add('null', 'Courier · Flight', { role: 'Control' }, { x: origin, y: 0.42 * h, z: 0 }, sea);
  const x = (u: number) => origin + (0.94 * u - 0.49) * h;
  arc(rig, 'x', [x(0), x(1)], 'Linear');
  arc(
    rig,
    'y',
    [0.465, 0.36, 0.438, 0.385].map((y) => h * y)
  );
  arc(rig, 'rot', [-5, 3, -3, 1]);
  arc(rig, 'ry', [-8, -20, -6]);
  const pod = (
    shape: Spatial['shape'],
    name: string,
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    c: number,
    tint: string,
    values: Record<string, number> = {}
  ) => block(shape, name, x, y, z, a, b, c, tint, values, rig);
  pod('Sphere', 'Lift · Hull', 0, 0, 0, 0.615, 0.272, 0.28, coral, { rough: 29, metal: 14 });
  pod('Sphere', 'Lift · Belt', 0, 0.018, 0, 0.623, 0.064, 0.29, cream, { metal: 14 });
  pod('Sphere', 'Lift · Belly', 0, 0.036, 0, 0.57, 0.209, 0.258, sea, { rough: 29 });
  pod('Sphere', 'Nose cap', 0.292, 0, 0, 0.048, 0.094, 0.094, navy);
  pod('Sphere', 'Beacon', 0.314, 0, 0, 0.022, 0.032, 0.032, aqua, { glow: 180 });
  for (const side of [-1, 1]) {
    pod('Torus', 'Lift · Band', 0.155 * side, 0, 0, 0.254, 0.26, 0.035, navy, {
      ry: 90,
      metal: 49,
      rough: 24,
    });
    pod('Box', 'Tail fin', -0.263, side * 0.079, 0, 0.121, 0.096, 0.02, sea, { rot: -side * 31 });
    pod('Box', 'Tail stripe', -0.278, side * 0.091, -0.001, 0.019, 0.094, 0.024, brass, { rot: -side * 31 });
    pod('Box', 'Support', 0.068 * side, 0.142, 0, 0.011, 0.094, 0.022, navy, { rot: side * 12 });
  }
  pod('Capsule', 'Cabin', 0.014, 0.19, 0, 0.078, 0.236, 0.103, navy, { rot: 90 });
  pod('Box', 'Cabin · Sill', 0.014, 0.22, 0, 0.15, 0.022, 0.082, coral);
  for (let i = 0; i < 4; i++)
    pod(
      'Sphere',
      'Port ' + (i + 1),
      -0.048 + 0.042 * i,
      0.184,
      -0.048,
      0.024,
      0.024,
      0.018,
      i === 3 ? brass : aqua,
      { glow: 139 }
    );
  pod('Sphere', 'Cabin · Tail light', -0.101, 0.19, 0, 0.027, 0.026, 0.026, '#ff6033', { glow: 170 });
  const prop = pod('Box', 'Propeller', -0.33, 0.006, 0, 0.013, 0.127, 0.019, navy);
  pod('Cylinder', 'Propeller · Hub', -0.316, 0, 0, 0.036, 0.067, 0.036, brass, { rot: 90, metal: 50 });
  arc(prop, 'rx', [0, 2100], 'Linear');
  add(
    'light',
    'Sun · Key',
    { role: 'Light', light: 'Directional', targetMode: 'Target' },
    { x: origin - h * 0.8, y: -0.78 * h, z: -0.58 * h, power3: 2.5 },
    '#ffdfc7'
  );
  add(
    'light',
    'Bounce',
    { role: 'Light', light: 'Directional', targetMode: 'Target', cast: false },
    { x: origin + h * 0.85, y: 0.21 * h, z: 0.95 * h, power3: 2.7 },
    '#ffd298'
  );
  block('Cylinder', 'Evening sun', 1.44, -0.075, 2.98, 1.32, 0.034, 1.32, '#ffce72', { rx: 90, glow: 153 });
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const r = 0.27 + (i % 2) * 0.22,
        dx = sign * (0.44 + i * 0.62),
        y = 0.91 + Math.sin(i * 5 + sign) * 0.17;
      block(
        'Cone',
        'Distant peak',
        dx,
        y,
        1.76 - 0.18 * (i % 3),
        r * 2.2,
        r * 2.65,
        r * 2.2,
        i % 2 ? '#6a638b' : '#8f7093'
      );
    }
  }
  for (const [i, [dx, y, d, sz]] of [
    [-0.95, 0.58, 0.58, 0.52],
    [0.87, 0.71, 0.69, 0.46],
    [-0.16, 0.74, 1.15, 0.38],
    [-1.43, 0.26, 1.46, 0.42],
    [1.92, 0.435, 1.21, 0.38],
    [0.35, 0.035, 0.63, 0.35],
    [-0.98, 0.87, -0.78, 0.43],
    [1.16, 0.83, -0.78, 0.65],
  ].entries()) {
    for (let j = 0; j < 3; j++) {
      const side = j - 1;
      const cloud = block(
        'Sphere',
        'Cloud ' + (i + 1),
        dx + sz * 0.39 * side,
        y + Math.abs(side) * sz * 0.06,
        d + side * 0.023,
        sz * (side ? 0.61 : 0.79),
        sz * (side ? 0.23 : 0.38),
        sz * 0.62,
        i > 5 ? '#6a7698' : '#ffd2c4',
        { rough: 94 }
      );
      arc(cloud, 'x', [cloud.props.x.v, cloud.props.x.v - h * 0.22], 'Linear');
    }
  }
  block('Floor', 'Cloud sea', 0, 1.06, 0, 11, 0.08, 10, '#9b88ab', { rough: 73 });
  add(
    'environment',
    'Twilight',
    { role: 'World', sky: 'Gradient', ground: '#ffad74' },
    { exposure3: 0.88, ambient3: 0.74, bloom3: 28, fog3: 17, reflect3: 0.33, contrast3: 110, vignette3: 22 },
    '#6c5cad'
  );
  const cams: Layer[] = [];
  for (const [i, [name, dx, dy, dz, lens, blur]] of (
    [
      ['Departure', 0.32, 0.59, -1.46, 64, 9],
      ['Alongside', 0.57, 0.45, -0.685, 49, 21],
      ['Above the clouds', -0.61, 0.05, -1.36, 59, 11],
    ] as const
  ).entries()) {
    const a = Math.round((n * i) / 3),
      b = Math.round((n * (i + 1)) / 3);
    if (b <= a) continue;
    const l = installSpace(
      makeLayer('camera', name, '', sc, ['#77c5ef', '#ffaa72', '#b999ff'][i]),
      sc,
      {
        role: 'Camera',
        projection: 'Perspective',
        targetMode: 'Target',
        target: rig.id,
        focusTarget: rig.id,
      },
      {
        y: dy * h,
        z: dz * h,
        lens: Math.min(i === 1 ? 31 : 56, lens, (lens * 0.84 * h) / w),
        focusBias: -0.1 * h,
        dof: blur,
      }
    );
    l.in = a;
    l.out = b;
    for (const f of [a, b - 1]) {
      const end = f === b - 1;
      insertKey(
        l,
        'x',
        f,
        x(f / Math.max(n - 1, 1)) + h * (dx + (end ? (i === 1 ? -0.48 : 0.26) : 0)),
        'Linear'
      );
      insertKey(l, 'y', f, h * (dy + (end ? (i === 0 ? -0.26 : 0.16) : 0)), 'Linear');
      insertKey(l, 'z', f, h * (dz + (end ? (i === 2 ? -0.49 : i === 1 ? 0.025 : 0.1) : 0)), 'Linear');
    }
    cams.push(l);
  }
  sc.layers.unshift(...cams);
  sc.views = cams.map((l) => {
    const f = Math.floor((l.in + l.out - 1) / 2);
    const list = [l, rig].map((src) => layerEntry(src, sc, f, (k) => rawValue(src.props[k], f)));
    return namedAngle(frameOf(sc, stagePose(sc, list, f)), l.name, f);
  });
  return sc;
}
