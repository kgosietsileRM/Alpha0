import { makeLayer, makeScene, newProject } from '@/model/factory';
import { uid } from '@/model/math';
import { insertKey, prop } from '@/model/tracks';
import type { Bone2, Layer, Point, Project, Scene, Stroke } from '@/model/types';
import { installSpace, layerEntry, type Spatial } from '@/space/data';
import { frameOf, namedAngle } from '@/space/angles';
import { stagePose } from '@/space/pose';
import { rawValue } from '@/model/interpolate';
import { appendBone, channel as boneChannel, createRig, labelBone } from '@/flat/rig';
import { registerPart } from '@/puppet/author';
import { surface as makeMaterial } from '@/surface/model';
import { bindMaterial } from '@/surface/uv';
import { factory } from '@/studio/settings';
import { createNode } from '@/nodes/graph';
import type { GraphNode, NodeGraph, Wire } from '@/nodes/types';

/** Emberfall — the shipped showcase film. One continuous duel at a ruined
 * shrine at dusk, cut from five editable acts nested in the Finale root:
 * a standoff, a first exchange, a 3D spirit clash, a storm of blows with a
 * staff and afterimages, and a final strike into the end title. The
 * fighters are procedural bone rigs solved from authored joint targets;
 * impacts spawn sparks, camera shake and synthesized hits. No media files. */
export const SHOWCASE_NAME = 'Emberfall · Alpha0 Showcase';

const W = 1920,
  H = 1080,
  GY = 884,
  STAND_Y = 688;

const key = (l: Layer, k: string, at: [number, number][], e = 'Ease In Out') => {
  for (const [f, v] of at) insertKey(l, k, f, v, e);
};
const set = (l: Layer, v: Record<string, number>) => {
  for (const [k, n] of Object.entries(v)) prop(l, k).v = n;
  return l;
};
const add = (sc: Scene, l: Layer) => {
  sc.layers.push(l);
  return l;
};
const poly = (color: string, points: Point[], alpha?: number): Stroke => ({
  w: 0,
  color,
  alpha,
  pts: [],
  art: { kind: 'pen', fill: color, paths: [{ closed: true, knots: points.map((p) => ({ p })) }] },
});
const line = (color: string, w: number, ...pts: Point[]): Stroke => ({ color, w, pts });
function ellipsePts(cx: number, cy: number, rx: number, ry: number, turn = 0, steps = 26): Point[] {
  const a = (turn * Math.PI) / 180;
  return Array.from({ length: steps }, (_, i): Point => {
    const u = (2 * Math.PI * i) / steps,
      x = rx * Math.cos(u),
      y = ry * Math.sin(u);
    return [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)];
  });
}
function shape(sc: Scene, name: string, kind: string, fill: string, x: number, y: number, w: number, h: number) {
  const l = makeLayer('shape', name, '', sc, fill);
  l.shape = kind;
  l.fill = fill;
  set(l, { x, y, width: w, h: h });
  return l;
}
function textL(sc: Scene, name: string, body: string, x: number, y: number, size: number, fill: string) {
  const l = makeLayer('text', name, '', sc, fill);
  l.text = body;
  l.fill = fill;
  l.bold = true;
  l.align = 'center';
  set(l, { x, y, size });
  return l;
}
function marks(sc: Scene, list: [number, string, string][]) {
  sc.markers = list.map(([f, name, color], i) => ({ id: 'm' + i + '-' + f, f, name, color }));
}
function fx(l: Layer, id: string, type: string, v: number, color?: string) {
  l.fx.push(color ? { id, type, color } : { id, type });
  prop(l, id).v = v;
  return l;
}
const rnd = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
};

// ------------------------------------------------------------------ shrine bg
interface Shrine {
  shake: Layer;
  far: Layer;
  mid: Layer;
  sun: Layer;
  banner: { rig: Layer; bones: Bone2[]; segs: Layer[]; wave: (a: number, b: number, c: number) => void };
  leaves: Layer[];
}
function groupIn(sc: Scene, name: string, parent?: Layer, color = '#888888') {
  const g = makeLayer('group', name, '', sc, color);
  g.open = true;
  if (parent) {
    g.parent = parent.id;
    g.folder = parent.id;
  }
  add(sc, g);
  return g;
}
function inkInto(sc: Scene, name: string, strokes: Stroke[], parent: Layer, color: string) {
  const l = makeLayer('vector', name, '', sc, color);
  l.folder = parent.id;
  l.parent = parent.id;
  l.inkPath = true;
  set(l, { x: 0, y: 0 });
  l.drawings![1].strokes = strokes;
  add(sc, l);
  return l;
}

function makeShrine(sc: Scene, opts: { banner?: boolean; sunY?: number } = {}): Shrine {
  const shake = groupIn(sc, 'Camera shake', undefined, '#ffd76e');
  const far = groupIn(sc, 'BG · Far');
  const mid = groupIn(sc, 'BG · Mid');
  // Sky bands (deep indigo to ember horizon).
  const bandCols = ['#11162b', '#1b1e3c', '#352344', '#6e3a34'];
  const heights = [330, 270, 240, 262];
  let top = -2;
  bandCols.forEach((c, i) => {
    const h = heights[i];
    const b = shape(sc, 'Sky ' + (i + 1), 'Rectangle', c, W / 2, top + h / 2, W + 8, h + 4);
    b.folder = far.id;
    b.parent = far.id;
    add(sc, b);
    top += h;
  });
  // Low sun disc behind the torii.
  const sun = shape(sc, 'Sun', 'Ellipse', '#ffb35c', 960, opts.sunY ?? 700, 340, 340);
  fx(sun, 'sunGlow', 'glow', 40, '#ff9a4d');
  sun.folder = far.id;
  sun.parent = far.id;
  add(sc, sun);
  // Far ridge.
  inkInto(
    sc,
    'Far ridge',
    [
      poly('#252040', [
        [-60, 884], [-60, 720], [180, 668], [380, 706], [560, 652], [760, 712], [960, 664],
        [1180, 714], [1380, 658], [1580, 708], [1760, 672], [1980, 718], [1980, 884],
      ]),
    ],
    far,
    '#252040'
  );
  // Torii gate silhouette, centred on the sun.
  inkInto(
    sc,
    'Torii',
    [
      poly('#141726', [[706, 884], [732, 884], [738, 520], [712, 520]]),
      poly('#141726', [[1188, 884], [1214, 884], [1208, 520], [1182, 520]]),
      poly('#101322', [[648, 470], [1272, 470], [1258, 506], [662, 506]]),
      poly('#141726', [[700, 556], [1220, 556], [1220, 582], [700, 582]]),
      poly('#0d1019', [[748, 582], [772, 582], [772, 640], [748, 640]]),
      poly('#0d1019', [[1148, 582], [1172, 582], [1172, 640], [1148, 640]]),
    ],
    mid,
    '#141726'
  );
  // Broken stone pillars, mid ground.
  inkInto(
    sc,
    'Ruins',
    [
      poly('#1a1d2c', [[150, 884], [196, 884], [190, 640], [170, 600], [152, 640]]),
      poly('#1a1d2c', [[1720, 884], [1768, 884], [1760, 676], [1740, 650], [1724, 686]]),
      poly('#23263a', [[108, 884], [150, 884], [146, 800], [112, 800]]),
      poly('#23263a', [[1780, 884], [1830, 884], [1822, 812], [1786, 812]]),
    ],
    mid,
    '#1a1d2c'
  );
  // Ground plane with cracks and stones.
  inkInto(
    sc,
    'Ground',
    [
      poly('#0d0f18', [[-40, 884], [1960, 884], [1960, 1120], [-40, 1120]]),
      line('#05070c', 5, [300, 884], [420, 916], [520, 906], [640, 940]),
      line('#05070c', 4, [1240, 890], [1360, 918], [1500, 910]),
      line('#1c1f2e', 3, [760, 900], [900, 928], [1040, 918]),
      poly('#161926', ellipsePts(420, 930, 90, 26, 0, 14)),
      poly('#12141f', ellipsePts(1500, 944, 120, 30, 0, 14)),
      poly('#181b29', ellipsePts(960, 952, 150, 24, 0, 14)),
    ],
    mid,
    '#0d0f18'
  );
  // Foreground tufts at the corners (in front of the fighters later).
  const fg = groupIn(sc, 'BG · Foreground');
  const tuft = (x: number, s: number) =>
    line('#070912', 7 * s, [x, 1080], [x - 18 * s, 1010 - 26 * s], [x + 26 * s, 990 - 40 * s], [x + 44 * s, 1080]);
  inkInto(sc, 'Grass · L', [tuft(60, 1.2), tuft(190, 0.9), tuft(310, 1.05)], fg, '#070912');
  inkInto(sc, 'Grass · R', [tuft(1620, 1.1), tuft(1750, 1.3), tuft(1860, 0.95)], fg, '#070912');
  void fg;

  // Banner pole (left) with a three-segment streaming flag on its own rig.
  const bannerPole = shape(sc, 'Banner pole', 'Rectangle', '#101322', 308, 704, 14, 360);
  bannerPole.folder = mid.id;
  bannerPole.parent = mid.id;
  add(sc, bannerPole);
  const arm = shape(sc, 'Banner arm', 'Rectangle', '#101322', 430, 536, 260, 10);
  arm.folder = mid.id;
  arm.parent = mid.id;
  add(sc, arm);
  const rig = makeLayer('group', 'Banner rig', '', sc, '#c74b6d');
  rig.open = true;
  rig.folder = mid.id;
  rig.parent = mid.id;
  set(rig, { x: 330, y: 548 });
  createRig(rig);
  add(sc, rig);
  const b1 = appendBone(rig, [0, 0], [118, 0])!;
  b1.name = 'Cloth 1';
  labelBone(rig, b1);
  const b2 = appendBone(rig, [118, 0], [228, 0], b1.id)!;
  b2.name = 'Cloth 2';
  labelBone(rig, b2);
  const b3 = appendBone(rig, [228, 0], [322, 0], b2.id)!;
  b3.name = 'Cloth 3';
  labelBone(rig, b3);
  const segCols = ['#8c2f3e', '#a83a48', '#7e2a38'];
  const segStrokes = (bone: Bone2, i: number) => {
    const x0 = i === 0 ? 0 : i === 1 ? 118 : 228,
      x1 = i === 2 ? 322 : x0 + 118;
    const strokes = [
      poly(segCols[i], [[x0, -6], [x1, -2], [x1 - 4, 62], [x0 + 6, 58]]),
      line('#2b0d12', 4, [x0 + 4, 58], [x1 - 4, 62]),
    ];
    void bone;
    return strokes;
  };
  const segs = [b1, b2, b3].map((bone, i) => {
    const l = inkInto(sc, 'Banner ' + (i + 1), segStrokes(bone, i), rig, segCols[i]);
    l.socket2 = bone.id;
    registerPart(rig, l, bone.id, 'Cutout');
    return l;
  });
  // Circle emblem on the middle segment.
  segs[1].drawings![1].strokes.push(poly('#ffd76e', ellipsePts(172, 26, 17, 17, 0, 18), 0.95));
  const wave = (f0: number, f1: number, amp: number) => {
    for (let f = f0; f <= f1; f += 6) {
      const t = f / 24;
      insertKey(rig, boneChannel(b1), f, Math.round(amp * Math.sin(t * 3.1) * 10) / 10, 'Linear');
      insertKey(rig, boneChannel(b2), f, Math.round(amp * 1.5 * Math.sin(t * 3.1 - 0.9) * 10) / 10, 'Linear');
      insertKey(rig, boneChannel(b3), f, Math.round(amp * 1.8 * Math.sin(t * 3.1 - 1.8) * 10) / 10, 'Linear');
    }
  };
  wave(0, (sc.n ?? 144) - 1, 9);
  // Wind-blown leaves (small quads drifting on authored keys in each act).
  const leaves: Layer[] = [];
  const lr = rnd(1234);
  for (let i = 0; i < 10; i++) {
    const l = inkInto(
      sc,
      'Leaf ' + (i + 1),
      [poly(i % 3 ? '#7a4a2c' : '#a86a34', [[-9, 0], [2, -6], [10, 1], [0, 6]])],
      shake,
      '#7a4a2c'
    );
    leaves.push(l);
    const y0 = 420 + lr() * 380,
      x0 = -60 + lr() * 200,
      sp = 26 + lr() * 30,
      ph = lr() * 6.28;
    const n = sc.n ?? 144;
    for (let f = 0; f < n; f += 12) {
      insertKey(l, 'x', f, Math.round(x0 + sp * (f / 24) * 4.2 + Math.sin(f / 9 + ph) * 16), 'Linear');
      insertKey(l, 'y', f, Math.round(y0 + Math.sin(f / 14 + ph) * 22 + f * 0.12), 'Linear');
      insertKey(l, 'rot', f, Math.round(((f * 3 + ph * 40) % 360) - 180), 'Linear');
    }
  }
  return { shake, far, mid, sun, banner: { rig, bones: [b1, b2, b3], segs, wave }, leaves };
}

// ------------------------------------------------------------------- fighters
const TORSO = 112,
  UPPER = 76,
  FORE = 70,
  THIGH = 102,
  SHIN = 97;
interface PoseOff {
  lean: number;
  head: number;
  handF: Point;
  handB: Point;
  footF: Point;
  footB: Point;
}
const POSES: Record<string, PoseOff> = {
  stand: { lean: 2, head: -84, handF: [44, -104], handB: [26, -78], footF: [36, 160], footB: [-32, 160] },
  staffRest: { lean: 4, head: -80, handF: [38, -152], handB: [22, -72], footF: [36, 160], footB: [-32, 160] },
  guard: { lean: 10, head: -76, handF: [60, -94], handB: [18, -66], footF: [42, 158], footB: [-40, 154] },
  walk1: { lean: 6, head: -80, handF: [52, -100], handB: [18, -72], footF: [74, 150], footB: [-10, 162] },
  walk2: { lean: 6, head: -80, handF: [30, -86], handB: [44, -96], footF: [-6, 162], footB: [-70, 148] },
  run1: { lean: 20, head: -70, handF: [66, -92], handB: [-6, -70], footF: [96, 132], footB: [-30, 150] },
  run2: { lean: 20, head: -70, handF: [6, -76], handB: [52, -100], footF: [-24, 164], footB: [-92, 120] },
  punchF: { lean: 16, head: -72, handF: [132, -116], handB: [26, -70], footF: [46, 158], footB: [-44, 152] },
  punchB: { lean: 14, head: -74, handF: [30, -80], handB: [96, -100], footF: [40, 158], footB: [-38, 154] },
  blockHi: { lean: 8, head: -78, handF: [66, -148], handB: [22, -112], footF: [38, 158], footB: [-36, 156] },
  blockMid: { lean: 10, head: -76, handF: [86, -96], handB: [14, -74], footF: [40, 156], footB: [-38, 154] },
  kickF: { lean: -2, head: -80, handF: [18, -124], handB: [-30, -98], footF: [134, -108], footB: [-26, 160] },
  kickB: { lean: -4, head: -80, handF: [-30, -92], handB: [30, -118], footF: [36, 158], footB: [112, -92] },
  dodge: { lean: -16, head: -66, handF: [10, -52], handB: [-40, -44], footF: [30, 150], footB: [-52, 144] },
  crouch: { lean: 22, head: -68, handF: [58, -64], handB: [6, -44], footF: [56, 120], footB: [-52, 124] },
  hit: { lean: -18, head: -38, handF: [76, -52], handB: [-56, -36], footF: [30, 156], footB: [-46, 150] },
  leap: { lean: 12, head: -74, handF: [92, -158], handB: [-44, -118], footF: [52, 84], footB: [-36, 112] },
  airKick: { lean: 6, head: -76, handF: [40, -140], handB: [-52, -96], footF: [164, -48], footB: [-30, 66] },
  palmUp: { lean: 14, head: -72, handF: [118, -168], handB: [20, -60], footF: [48, 150], footB: [-30, 128] },
  staffHi: { lean: 8, head: -78, handF: [72, -162], handB: [30, -96], footF: [40, 158], footB: [-38, 154] },
  staffStrike: { lean: 18, head: -70, handF: [142, -66], handB: [20, -84], footF: [52, 156], footB: [-40, 152] },
  spin1: { lean: 6, head: -76, handF: [92, -158], handB: [-30, -110], footF: [42, 158], footB: [-38, 154] },
  spin2: { lean: 10, head: -74, handF: [134, -24], handB: [10, -90], footF: [46, 156], footB: [-42, 152] },
  spin3: { lean: 14, head: -72, handF: [64, 108], handB: [30, -80], footF: [48, 154], footB: [-40, 150] },
  power: { lean: 14, head: -70, handF: [34, 22], handB: [-30, 30], footF: [58, 160], footB: [-54, 160] },
  fall: { lean: -26, head: -30, handF: [64, -26], handB: [-74, -8], footF: [76, 128], footB: [-64, 118] },
  bow: { lean: 24, head: -40, handF: [38, 26], handB: [8, 40], footF: [28, 160], footB: [-28, 160] },
};
interface Beat {
  f: number;
  x: number;
  y?: number;
  p: string;
  ease?: string;
}
interface Fighter {
  rig: Layer;
  bones: Record<string, Bone2>;
  parts: Layer[];
  facing: 1 | -1;
  world: Record<number, { handF: Point; handB: Point; footF: Point; footB: Point }>;
}
interface FighterStyle {
  body: string;
  limb: string;
  rim: string;
  sash: string;
  hair: string;
  staff?: boolean;
  ghost?: boolean;
}
const D2R = Math.PI / 180;
const rot = (p: Point, deg: number): Point => {
  const t = deg * D2R,
    c = Math.cos(t),
    s = Math.sin(t);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};
const addP = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]];
const subP = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const ang180 = (p: Point) => (Math.atan2(p[1], p[0]) / D2R + 540) % 360 - 180;

function solve2(S: Point, T: Point, l1: number, l2: number, pole: Point, near?: Point): Point {
  const d = Math.hypot(T[0] - S[0], T[1] - S[1]);
  const cl = Math.min(Math.max(d, Math.abs(l1 - l2) + 1), l1 + l2 - 1);
  const ux = (T[0] - S[0]) / (d || 1),
    uy = (T[1] - S[1]) / (d || 1);
  const a = (l1 * l1 - l2 * l2 + cl * cl) / (2 * cl);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const mx = S[0] + ux * a,
    my = S[1] + uy * a;
  const c1: Point = [mx - uy * h, my + ux * h],
    c2: Point = [mx + uy * h, my - ux * h];
  if (near) {
    const d1 = (c1[0] - near[0]) ** 2 + (c1[1] - near[1]) ** 2;
    const d2 = (c2[0] - near[0]) ** 2 + (c2[1] - near[1]) ** 2;
    return d1 <= d2 ? c1 : c2;
  }
  const s1 = (c1[0] - mx) * pole[0] + (c1[1] - my) * pole[1];
  const s2 = (c2[0] - mx) * pole[0] + (c2[1] - my) * pole[1];
  return s1 >= s2 ? c1 : c2;
}

function makeFighter(sc: Scene, host: Layer, name: string, style: FighterStyle, facing: 1 | -1): Fighter {
  const rig = makeLayer('group', name + ' Rig', '', sc, style.body);
  rig.open = true;
  rig.folder = host.id;
  rig.parent = host.id;
  createRig(rig);
  add(sc, rig);
  const bone = (label: string, a: Point, b: Point, parent?: Bone2) => {
    const bn = appendBone(rig, a, b, parent?.id)!;
    bn.name = label;
    labelBone(rig, bn);
    return bn;
  };
  const pelvis = bone('Pelvis', [0, 0], [0, -TORSO]);
  const head = bone('Head', [0, -TORSO], [0, -TORSO - 30], pelvis);
  const shF = bone('Shoulder F', [24, -100], [24, -100 + UPPER], pelvis);
  const elF = bone('Elbow F', [24, -100 + UPPER], [24, -100 + UPPER + FORE], shF);
  const shB = bone('Shoulder B', [-24, -100], [-24, -100 + UPPER], pelvis);
  const elB = bone('Elbow B', [-24, -100 + UPPER], [-24, -100 + UPPER + FORE], shB);
  const hipF = bone('Hip F', [15, -2], [15, -2 + THIGH], pelvis);
  const kneeF = bone('Knee F', [15, -2 + THIGH], [15, -2 + THIGH + SHIN], hipF);
  const hipB = bone('Hip B', [-15, -2], [-15, -2 + THIGH], pelvis);
  const kneeB = bone('Knee B', [-14, -4 + THIGH], [-14, -4 + THIGH + SHIN], hipB);
  const bones: Record<string, Bone2> = {
    Pelvis: pelvis, Head: head, 'Shoulder F': shF, 'Elbow F': elF, 'Shoulder B': shB,
    'Elbow B': elB, 'Hip F': hipF, 'Knee F': kneeF, 'Hip B': hipB, 'Knee B': kneeB,
  };
  const part = (label: string, bn: Bone2, strokes: Stroke[]) => {
    const l = inkInto(sc, name + ' · ' + label, strokes, rig, style.body);
    l.socket2 = bn.id;
    registerPart(rig, l, bn.id, 'Cutout');
    return l;
  };
  const rim = (strokes: Stroke[], grow: number, dx = -3, dy = 2) => {
    const all = strokes.flatMap((s) => s.art?.paths.flatMap((p) => p.knots.map((k) => k.p)) ?? s.pts);
    const cx = all.reduce((a, q) => a + q[0], 0) / (all.length || 1),
      cy = all.reduce((a, q) => a + q[1], 0) / (all.length || 1);
    return strokes.map((s) => {
      if (s.art)
        return {
          ...s,
          art: {
            ...s.art,
            fill: style.rim,
            paths: s.art.paths.map((p) => ({
              ...p,
              knots: p.knots.map((k) => ({ p: [cx + (k.p[0] - cx) * 1.14 + dx, cy + (k.p[1] - cy) * 1.14 + dy] as Point })),
            })),
          },
        } as Stroke;
      return { ...s, color: style.rim, w: (s.w ?? 4) + grow, pts: s.pts.map(([x, y]) => [x + dx, y + dy] as Point) };
    });
  };
  const xform = (strokes: Stroke[], fn: (q: Point) => Point, wScale = 1): Stroke[] =>
    strokes.map((st) =>
      st.art
        ? {
            ...st,
            w: (st.w ?? 4) * wScale,
            art: {
              ...st.art,
              paths: st.art.paths.map((pth) => ({
                ...pth,
                knots: pth.knots.map((k) => ({ ...k, p: fn(k.p) })),
              })),
            },
          }
        : { ...st, w: (st.w ?? 4) * wScale, pts: st.pts.map(([x, y]) => fn([x, y])) }
    );
  const parts: Layer[] = [];
  // Back limbs first (added later = painted behind torso).
  const limb = (label: string, bn: Bone2, w1: number, joint: boolean) => {
    const a = bn.a,
      b = bn.b;
    const main = [line(style.limb, w1, a, b)];
    if (joint) main.push(poly(style.limb, ellipsePts(a[0], a[1], w1 * 0.55, w1 * 0.55, 0, 12)));
    parts.push(part(label, bn, [...rim(main, 6), ...main]));
  };
  limb('Thigh B', hipB, 27, true);
  limb('Shin B', kneeB, 20, false);
  limb('Upper arm B', shB, 22, true);
  limb('Forearm B', elB, 17, false);
  // Torso: tapered trunk + shoulder bar + sash.
  const torsoStrokes = [
    poly(style.body, [[-21, 8], [-27, -88], [-14, -100], [16, -100], [27, -88], [21, 8]]),
    line(style.body, 19, [-25, -86], [25, -86]),
    line(style.sash, 10, [-24, -34], [24, -44]),
    poly(style.sash, [[16, -40], [52, -16], [44, -2], [18, -24]]),
  ];
  const torsoFit = xform(torsoStrokes, (q) => [q[0] * 1.05, q[1] * 1.17], 1.1);
  parts.push(part('Torso', pelvis, [...rim(torsoFit, 7), ...torsoFit]));
  // Head with hair sweep, bandana tails and a lit eye.
  const headStrokes = [
    line(style.body, 20, [2, -142], [2, -96]),
    poly(style.hair, ellipsePts(0, -168, 29, 30, 0, 20)),
    poly(style.body, ellipsePts(4, -160, 24, 24, 0, 20)),
    poly(style.hair, [[-24, -176], [2, -202], [28, -184], [14, -164], [-12, -166]]),
    poly(style.sash, [[-20, -178], [-52, -158], [-46, -146], [-18, -160]]),
    poly(style.sash, [[-16, -170], [-44, -140], [-34, -132], [-12, -156]]),
    poly(style.rim, ellipsePts(15, -164, 4.5, 4.5, 0, 8)),
  ];
  const headFit = xform(headStrokes, (q) => [2 + (q[0] - 2) * 0.72, -158 + (q[1] + 158) * 0.72], 0.9);
  parts.push(part('Head', head, [...rim(headFit, 6), ...headFit]));
  // Front limbs.
  limb('Thigh F', hipF, 27, true);
  limb('Shin F', kneeF, 20, false);
  // Shoe tips pointing forward on both shins.
  for (const [bn, lbl] of [[kneeF, 'Shoe F'], [kneeB, 'Shoe B']] as [Bone2, string][]) {
    const b = bn.b;
    parts.push(part(lbl, bn, [poly('#0b0e18', [[b[0] - 4, b[1] - 8], [b[0] + 26, b[1] + 2], [b[0] + 2, b[1] + 10]])]));
  }
  limb('Upper arm F', shF, 22, true);
  const foreF = [line(style.limb, 17, elF.a, elF.b), poly(style.limb, ellipsePts(elF.b[0], elF.b[1], 14, 14, 0, 12))];
  if (style.staff) {
    foreF.push(line('#5a3a22', 10, [elF.b[0], elF.b[1] - 196], [elF.b[0], elF.b[1] + 150]));
    foreF.push(poly(style.rim, ellipsePts(elF.b[0], elF.b[1] - 196, 10, 10, 0, 10)));
    foreF.push(poly('#3d2817', ellipsePts(elF.b[0], elF.b[1] + 150, 8, 8, 0, 10)));
  }
  const foreFL = part('Forearm F', elF, [...rim(foreF, 6), ...foreF]);
  if (style.staff) fx(foreFL, 'staffGlow', 'glow', 26, style.rim);
  parts.push(foreFL);
  // Fists on both forearms.
  for (const bn of [elF, elB]) {
    parts.push(part(bn === elF ? 'Fist F' : 'Fist B', bn, [poly('#17110e', ellipsePts(bn.b[0], bn.b[1], 14, 14, 0, 12))]));
  }
  if (style.ghost) for (const p of parts) set(p, { opacity: 0 });
  // Named poses for the Pose panel (turn values solved at a neutral stance).
  rig.skeleton!.poses = (['guard', 'punchF', 'hit'] as const).map((pn) => {
    const solved = solvePose({ pelvis: [0, 0], off: POSES[pn], facing: 1 });
    return {
      id: uid(),
      name: pn,
      values: Object.fromEntries(
        Object.entries(BONE_KEY).map(([kk, boneName]) => [boneChannel(bones[boneName]), Math.round((solved.turns.get(kk) ?? 0) * 10) / 10])
      ),
    };
  });
  return { rig, bones, parts, facing, world: {} };
}

const turnOf = (absDeg: number, restDeg: number, ancestorSum: number) => {
  let t = (absDeg - restDeg - ancestorSum + 540) % 360 - 180;
  return t;
};
interface Solved {
  turns: Map<string, number>;
  world: Fighter['world'][number];
  mids: { elF: Point; elB: Point; knF: Point; knB: Point };
}
function solvePose(args: {
  pelvis: Point;
  off: PoseOff;
  facing: 1 | -1;
  prev?: { elF: Point; elB: Point; knF: Point; knB: Point };
}): Solved {
  const { pelvis, off, facing } = args;
  const T = (p: Point, sx: number, sy: number): Point => [
    pelvis[0] + p[0] * facing * sx,
    pelvis[1] + p[1] * sy,
  ];
  const turnPelvis = facing * off.lean;
  const shF = addP(pelvis, rot([24, -100], turnPelvis));
  const shB = addP(pelvis, rot([-24, -100], turnPelvis));
  const hipFp = addP(pelvis, rot([15, -2], turnPelvis));
  const hipBp = addP(pelvis, rot([-15, -2], turnPelvis));
  const handF = T(off.handF, 1.12, 1.1),
    handB = T(off.handB, 1.12, 1.1),
    footF = T(off.footF, 1.28, 1.24),
    footB = T(off.footB, 1.28, 1.24);
  const armPole: Point = [-facing * 0.65, 0.75];
  const legPole: Point = [facing * 0.9, 0.3];
  const nearP = (q?: Point): Point | undefined =>
    q ? [args.pelvis[0] + q[0], args.pelvis[1] + q[1]] : undefined;
  const elFp = solve2(shF, handF, UPPER, FORE, armPole, nearP(args.prev?.elF));
  const elBp = solve2(shB, handB, UPPER, FORE, armPole, nearP(args.prev?.elB));
  const knFp = solve2(hipFp, footF, THIGH, SHIN, legPole, nearP(args.prev?.knF));
  const knBp = solve2(hipBp, footB, THIGH, SHIN, legPole, nearP(args.prev?.knB));
  const turns = new Map<string, number>();
  const set2 = (up: string, fo: string, S: Point, E: Point, Tg: Point) => {
    const tUp = turnOf(ang180(subP(E, S)), 90, turnPelvis);
    const tFo = turnOf(ang180(subP(Tg, E)), 90, turnPelvis + tUp);
    turns.set(up, tUp);
    turns.set(fo, tFo);
  };
  set2('sf', 'ef', shF, elFp, handF);
  set2('sb', 'eb', shB, elBp, handB);
  set2('hf', 'kf', hipFp, knFp, footF);
  set2('hb', 'kb', hipBp, knBp, footB);
  turns.set('pelvis', turnPelvis);
  turns.set('head', turnOf(off.head, -90, turnPelvis));
  const rel = (q: Point): Point => [q[0] - args.pelvis[0], q[1] - args.pelvis[1]];
  return {
    turns,
    world: { handF, handB, footF, footB },
    mids: { elF: rel(elFp), elB: rel(elBp), knF: rel(knFp), knB: rel(knBp) },
  };
}

const BONE_KEY: Record<string, keyof Fighter['bones']> = {
  pelvis: 'Pelvis', head: 'Head', sf: 'Shoulder F', ef: 'Elbow F', sb: 'Shoulder B',
  eb: 'Elbow B', hf: 'Hip F', kf: 'Knee F', hb: 'Hip B', kb: 'Knee B',
};
function keyFighter(fig: Fighter, beats: Beat[], frameShift = 0) {
  const prev = new Map<string, number>();
  let prevMids: Solved['mids'] | undefined;
  for (const beat of beats) {
    const f = beat.f + frameShift;
    const pelvis: Point = [
      beat.x,
      beat.y !== undefined ? STAND_Y + (beat.y - 726) * 1.2 : STAND_Y,
    ];
    const solved = solvePose({ pelvis, off: POSES[beat.p], facing: fig.facing, prev: prevMids });
    prevMids = solved.mids;
    fig.world[f] = solved.world;
    insertKey(fig.rig, 'x', f, pelvis[0], beat.ease);
    insertKey(fig.rig, 'y', f, pelvis[1], beat.ease);
    for (const [k, boneName] of Object.entries(BONE_KEY)) {
      const bn = fig.bones[boneName];
      let v = solved.turns.get(k) ?? 0;
      const p = prev.get(bn.id);
      if (p !== undefined) {
        while (v - p > 180) v -= 360;
        while (v - p < -180) v += 360;
      }
      prev.set(bn.id, v);
      insertKey(fig.rig, boneChannel(bn), f, Math.round(v * 10) / 10, beat.ease);
    }
  }
}

interface Impact {
  f: number;
  by: 'hero' | 'rival';
  kind: 'punch' | 'kick' | 'staff' | 'clash';
  mag: number; // 1 normal, 2 heavy
}
const globalImpacts: { f: number; kind: Impact['kind']; mag: number }[] = [];

function sparks(sc: Scene, host: Layer, at: Point, color: string, f: number, mag: number, seed: number) {
  const r = rnd(seed);
  const star = shape(sc, 'Impact', 'Star', '#fff3d6', at[0], at[1], 122 * mag, 122 * mag);
  star.folder = host.id;
  star.parent = host.id;
  fx(star, 'sparkGlow', 'glow', 60 * mag, color);
  key(star, 'sx', [[f, 24], [f + 2, 150 * mag], [f + 7, 205 * mag]]);
  key(star, 'sy', [[f, 24], [f + 2, 150 * mag], [f + 7, 205 * mag]]);
  key(star, 'rot', [[f, Math.round(r() * 90)], [f + 8, Math.round(40 + r() * 60)]]);
  key(star, 'opacity', [[f, 100], [f + 8, 0]]);
  add(sc, star);
  const flash = shape(sc, 'Hit flash', 'Ellipse', '#ffffff', at[0], at[1], 190 * mag, 190 * mag);
  flash.blend = 'Screen';
  flash.folder = host.id;
  flash.parent = host.id;
  key(flash, 'opacity', [[f, 95], [f + 3, 55], [f + 6, 0]]);
  key(flash, 'sx', [[f, 60], [f + 5, 190]]);
  key(flash, 'sy', [[f, 60], [f + 5, 190]]);
  add(sc, flash);
  // Debris shards.
  for (let i = 0; i < 5; i++) {
    const sh = inkInto(sc, 'Shard', [poly(i % 2 ? color : '#ffd9a0', [[-7, 0], [0, -4], [8, 0], [0, 5]])], host, color);
    const a = r() * Math.PI * 2,
      d = (60 + r() * 130) * mag;
    set(sh, { x: at[0], y: at[1] });
    key(sh, 'x', [[f, at[0]], [f + 4, at[0] + Math.cos(a) * d * 0.7], [f + 10, at[0] + Math.cos(a) * d]]);
    key(sh, 'y', [[f, at[1]], [f + 4, at[1] + Math.sin(a) * d * 0.7 - 24], [f + 10, at[1] + Math.sin(a) * d + 30]]);
    key(sh, 'rot', [[f, 0], [f + 10, Math.round(r() * 260 - 130)]], 'Linear');
    key(sh, 'opacity', [[f, 100], [f + 10, 0]]);
  }
}

function cameraKeys(
  sc: Scene,
  layers: { shake: Layer; mid: Layer; far: Layer },
  beats: { f: number; mid: number }[],
  impacts: Impact[]
) {
  const shakeX = new Map<number, number>(),
    shakeY = new Map<number, number>();
  const put = (m: Map<number, number>, f: number, v: number) => m.set(f, (m.get(f) ?? 0) + v);
  for (const b of beats) put(shakeX, b.f, -(b.mid - 960) * 0.3);
  const r = rnd(777);
  for (const im of impacts) {
    const m = im.mag * (im.kind === 'clash' ? 16 : 9);
    put(shakeX, im.f + 1, (r() - 0.5) * 2 * m);
    put(shakeY, im.f + 1, (r() - 0.5) * m);
    put(shakeX, im.f + 3, -(r() - 0.5) * 2 * m * 0.7);
    put(shakeY, im.f + 3, (r() - 0.5) * m * 0.7);
    put(shakeX, im.f + 6, (r() - 0.5) * m * 0.4);
  }
  const sorted = (m: Map<number, number>) => [...m.entries()].sort((a, b) => a[0] - b[0]) as [number, number][];
  const sx = sorted(shakeX),
    sy = sorted(shakeY);
  key(layers.shake, 'x', sx.length ? sx : [[0, 0]], 'Linear');
  key(layers.shake, 'y', sy.length ? sy : [[0, 0]], 'Linear');
  key(layers.mid, 'x', sx.map(([f, v]) => [f, Math.round(v * 0.35)] as [number, number]), 'Linear');
  key(layers.far, 'x', sx.map(([f, v]) => [f, Math.round(v * 0.12)] as [number, number]), 'Linear');
  void sc;
}

function speedLines(sc: Scene, host: Layer, runs: [number, number][]) {
  const lines: Layer[] = [];
  const r = rnd(4242);
  for (let i = 0; i < 7; i++) {
    const y = 430 + i * 52 + r() * 20;
    const l = shape(sc, 'Speed line ' + (i + 1), 'Rectangle', '#cfe6ff', 780 + r() * 360, y, 620 + r() * 500, 4);
    l.blend = 'Screen';
    l.folder = host.id;
    l.parent = host.id;
    set(l, { opacity: 0 });
    add(sc, l);
    lines.push(l);
  }
  for (const [a, b] of runs) {
    for (const l of lines) {
      key(l, 'opacity', [[a, 0], [a + 3, 62], [b - 3, 62], [b, 0]], 'Linear');
      const x0 = (prop(l, 'x') as { v: number }).v;
      key(l, 'x', [[a, x0 - 260], [b, x0 + 260]], 'Linear');
    }
  }
  return lines;
}

const HERO_STYLE: FighterStyle = { body: '#121a2c', limb: '#0e1424', rim: '#ffab5e', sash: '#ff7847', hair: '#0a0e1a' };
const RIVAL_STYLE: FighterStyle = { body: '#1a0d15', limb: '#140a11', rim: '#8eeaff', sash: '#ff5a4d', hair: '#12070e', staff: true };

function fightScene(name: string, n: number): Scene {
  const sc = makeScene(name, W, H, 24, n);
  return sc;
}
/** Flat 2D camera: the fights are staged wide, so each act is reframed
 * through a zooming camera that pushes in on the clashes. */
function actCamera(
  sc: Scene,
  zoom: [number, number][],
  x: [number, number][],
  y: [number, number][],
  rot: [number, number][] = []
) {
  const cam = makeLayer('camera', 'Camera', '', sc, '#838eee');
  set(cam, { x: 960, y: 540, zoom: 100, rot: 0 });
  key(cam, 'x', x);
  key(cam, 'y', y);
  key(cam, 'zoom', zoom);
  if (rot.length) key(cam, 'rot', rot);
  add(sc, cam);
  return cam;
}
function addFighters(sc: Scene, shrine: Shrine) {
  const hero = makeFighter(sc, shrine.shake, 'Hero', HERO_STYLE, 1);
  const rival = makeFighter(sc, shrine.shake, 'Rival', RIVAL_STYLE, -1);
  return { hero, rival };
}
function midpoints(h: Beat[], r: Beat[]) {
  const map = new Map<number, number>();
  const series = (list: Beat[]) => {
    for (const b of list) map.set(b.f, (map.get(b.f) ?? 0) + b.x);
  };
  series(h);
  series(r);
  return [...map.entries()].map(([f, s]) => ({ f, mid: s / 2 })).sort((a, b) => a.f - b.f);
}
function resolveImpacts(
  sc: Scene,
  host: Layer,
  hero: Fighter,
  rival: Fighter,
  impacts: Impact[],
  actStart: number,
  seed: number
) {
  impacts.forEach((im, i) => {
    const atk = im.by === 'hero' ? hero : rival;
    const limbPos =
      im.kind === 'kick' ? atk.world[im.f]?.footF ?? atk.world[im.f]?.footB : atk.world[im.f]?.handF;
    if (!limbPos) return;
    const color = im.by === 'hero' ? '#ffab5e' : '#8eeaff';
    sparks(sc, host, limbPos, color, im.f, im.mag, seed + i * 131);
    globalImpacts.push({ f: actStart + im.f, kind: im.kind, mag: im.mag });
  });
}

// ------------------------------------------------------------------ Act 1
function actStandoff(): Scene {
  const sc = fightScene('01 · Dusk Standoff', 168);
  const shrine = makeShrine(sc);
  const { hero, rival } = addFighters(sc, shrine);
  actCamera(
    sc,
    [
      [0, 100],
      [63, 106],
      [64, 150],
      [120, 156],
      [167, 164],
    ],
    [
      [0, 960],
      [63, 960],
      [64, 978],
      [167, 988],
    ],
    [
      [0, 702],
      [64, 688],
      [167, 678],
    ],
    [
      [0, 0],
      [143, 0],
      [150, -2.5],
      [167, -2.5],
    ]
  );
  const hBeats: Beat[] = [
    { f: 0, x: 300, p: 'stand' },
    { f: 16, x: 402, y: 722, p: 'walk2' },
    { f: 32, x: 502, y: 730, p: 'walk1' },
    { f: 48, x: 598, y: 722, p: 'walk2' },
    { f: 64, x: 656, p: 'stand' },
    { f: 88, x: 660, y: 728, p: 'stand' },
    { f: 104, x: 662, y: 727, p: 'dodge' },
    { f: 126, x: 660, y: 728, p: 'stand' },
    { f: 144, x: 662, p: 'guard' },
    { f: 167, x: 662, y: 728, p: 'guard' },
  ];
  const rBeats: Beat[] = [
    { f: 0, x: 1620, p: 'staffRest' },
    { f: 16, x: 1518, y: 722, p: 'walk2' },
    { f: 32, x: 1418, y: 730, p: 'walk1' },
    { f: 48, x: 1322, y: 722, p: 'walk2' },
    { f: 64, x: 1264, p: 'staffRest' },
    { f: 88, x: 1260, y: 728, p: 'staffRest' },
    { f: 104, x: 1258, y: 727, p: 'staffRest', },
    { f: 126, x: 1260, y: 728, p: 'staffHi' },
    { f: 144, x: 1262, p: 'staffHi' },
    { f: 167, x: 1262, y: 728, p: 'staffHi' },
  ];
  keyFighter(hero, hBeats);
  keyFighter(rival, rBeats);
  cameraKeys(sc, shrine, midpoints(hBeats, rBeats), []);
  // A slow settle drift on the shake group independent of the follow keys.
  marks(sc, [
    [0, 'Wide', '#ffb35c'],
    [96, 'Wind gust', '#8eeaff'],
    [144, 'Face-off', '#ff5a4d'],
  ]);
  sc.notes = { 0: { action: 'Establish the shrine at dusk' }, 96: { action: 'Wind gust — banner snaps' }, 144: { action: 'Guard up' } };
  return sc;
}

// ------------------------------------------------------------------ Act 2
function actExchange(): Scene {
  const sc = fightScene('02 · First Exchange', 192);
  const shrine = makeShrine(sc);
  const { hero, rival } = addFighters(sc, shrine);
  actCamera(
    sc,
    [
      [0, 138],
      [6, 144],
      [10, 166],
      [14, 150],
      [28, 176],
      [36, 152],
      [52, 166],
      [62, 150],
      [76, 183],
      [86, 156],
      [102, 186],
      [112, 158],
      [146, 178],
      [158, 160],
      [191, 152],
    ],
    [
      [0, 972],
      [28, 998],
      [76, 1022],
      [102, 1042],
      [146, 1048],
      [191, 1038],
    ],
    [
      [0, 692],
      [28, 674],
      [76, 652],
      [102, 670],
      [191, 682],
    ],
    [
      [0, 0],
      [26, 0],
      [28, -3],
      [38, 0],
      [74, 0],
      [76, 3],
      [86, 0],
      [100, 0],
      [102, -3.5],
      [114, 0],
      [144, 0],
      [146, 2.5],
      [158, 0],
      [191, 0],
    ]
  );
  const hBeats: Beat[] = [
    { f: 0, x: 700, p: 'guard' },
    { f: 6, x: 762, y: 720, p: 'run1' },
    { f: 10, x: 802, p: 'punchF', ease: 'Linear' },
    { f: 12, x: 802, p: 'punchF' },
    { f: 16, x: 790, p: 'guard' },
    { f: 24, x: 832, y: 720, p: 'run2' },
    { f: 28, x: 852, y: 712, p: 'kickF', ease: 'Linear' },
    { f: 36, x: 820, p: 'guard' },
    { f: 44, x: 782, y: 722, p: 'dodge' },
    { f: 52, x: 812, p: 'punchB', ease: 'Linear' },
    { f: 62, x: 792, y: 758, p: 'crouch' },
    { f: 70, x: 852, y: 648, p: 'leap' },
    { f: 76, x: 902, y: 622, p: 'airKick', ease: 'Linear' },
    { f: 84, x: 882, p: 'guard' },
    { f: 96, x: 940, y: 720, p: 'run1' },
    { f: 102, x: 972, p: 'punchF', ease: 'Linear' },
    { f: 104, x: 972, p: 'punchF' },
    { f: 112, x: 950, p: 'guard' },
    { f: 124, x: 950, p: 'blockMid' },
    { f: 136, x: 932, y: 758, p: 'crouch' },
    { f: 146, x: 940, p: 'blockHi', ease: 'Linear' },
    { f: 148, x: 940, p: 'blockHi' },
    { f: 152, x: 962, p: 'punchF', ease: 'Linear' },
    { f: 164, x: 942, p: 'guard' },
    { f: 191, x: 942, y: 728, p: 'guard' },
  ];
  const rBeats: Beat[] = [
    { f: 0, x: 1220, p: 'staffHi' },
    { f: 8, x: 1210, p: 'blockHi' },
    { f: 16, x: 1200, p: 'guard' },
    { f: 26, x: 1252, y: 722, p: 'dodge' },
    { f: 36, x: 1222, p: 'guard' },
    { f: 42, x: 1182, p: 'punchF', ease: 'Linear' },
    { f: 52, x: 1242, y: 720, p: 'hit', ease: 'Ease Out' },
    { f: 62, x: 1222, p: 'guard' },
    { f: 76, x: 1202, p: 'blockMid' },
    { f: 86, x: 1212, p: 'staffHi' },
    { f: 100, x: 1192, p: 'blockHi' },
    { f: 112, x: 1242, y: 720, p: 'hit', ease: 'Ease Out' },
    { f: 124, x: 1222, p: 'spin1', ease: 'Linear' },
    { f: 134, x: 1226, p: 'spin2', ease: 'Linear' },
    { f: 144, x: 1220, p: 'staffStrike', ease: 'Linear' },
    { f: 152, x: 1252, y: 720, p: 'hit', ease: 'Ease Out' },
    { f: 166, x: 1242, p: 'guard' },
    { f: 191, x: 1244, y: 728, p: 'staffHi' },
  ];
  keyFighter(hero, hBeats);
  keyFighter(rival, rBeats);
  const impacts: Impact[] = [
    { f: 10, by: 'hero', kind: 'punch', mag: 1 },
    { f: 28, by: 'hero', kind: 'kick', mag: 1 },
    { f: 52, by: 'hero', kind: 'punch', mag: 1 },
    { f: 76, by: 'hero', kind: 'kick', mag: 1 },
    { f: 102, by: 'hero', kind: 'punch', mag: 2 },
    { f: 146, by: 'rival', kind: 'staff', mag: 1 },
    { f: 152, by: 'hero', kind: 'punch', mag: 1 },
  ];
  resolveImpacts(sc, shrine.shake, hero, rival, impacts, 144, 5000);
  cameraKeys(sc, shrine, midpoints(hBeats, rBeats), impacts);
  const fxRig = groupIn(sc, 'FX Rig', shrine.shake, '#41f2d5');
  const drift = groupIn(sc, 'Speed drift', fxRig, '#41f2d5');
  speedLines(sc, drift, [
    [3, 14],
    [21, 32],
    [66, 82],
    [93, 106],
  ]);
  // Graph: time→noise drift keeps the speed lines shimmering sideways.
  const nodes: GraphNode[] = [],
    links: Wire[] = [];
  const N = (kind: Parameters<typeof createNode>[0], x: number, y: number, values: GraphNode['values'] = {}) => {
    const n = createNode(kind, x, y);
    Object.assign(n.values, values);
    nodes.push(n);
    return n;
  };
  const link = (from: GraphNode, output: string, to: GraphNode, input: string) =>
    links.push({ from: from.id, output, to: to.id, input });
  const t = N('time', 60, 80);
  const nz = N('noise', 300, 80, { frequency: 0.9, amplitude: 1, seed: 3 });
  const mMul = N('math', 540, 80, { op: 'Multiply', b: 26 });
  const mAdd = N('math', 760, 80, { op: 'Add', a: 0 });
  // One Set per speed line (a Set on the group would drive only its first
  // leaf). Length shimmer rides the graph; the positional sweep stays keyed.
  const setXs = sc.layers
    .filter((l) => l.folder === drift.id)
    .map((l, i) =>
      N('set', 980, 80 + i * 64, { layer: l.id, key: 'sx', mode: 'Replace', influence: 100 })
    );
  const vBase = N('value', 540, 220, { number: 0 });
  link(t, 'time', nz, 'time');
  link(nz, 'value', mMul, 'a');
  link(mMul, 'value', mAdd, 'a');
  link(vBase, 'value', mAdd, 'b');
  for (const sn of setXs) link(mAdd, 'value', sn, 'value');
  const graph: NodeGraph = {
    version: 1,
    nodes,
    links,
    frames: [{ id: 'ember-speed', title: 'Speed shimmer', color: '#ffb35c', members: [t.id, nz.id, mMul.id, mAdd.id, ...setXs.map((n) => n.id)] }],
    notes: [
      {
        id: uid(),
        x: 60,
        y: 360,
        text: 'Noise shimmers each speed line\u2019s length while keyed sweeps carry it across frame. Impact bursts and camera follow are keyed on the timeline.',
        color: '#ffd166',
        width: 360,
      },
    ],
  };
  fxRig.nodeGraph = graph;
  marks(sc, [
    [0, 'Dash in', '#ffb35c'],
    [76, 'Flying kick', '#8eeaff'],
    [102, 'Heavy blow', '#ff5a4d'],
    [146, 'Staff clash', '#ffd76e'],
  ]);
  sc.notes = { 0: { action: 'Hero closes the distance' }, 76: { action: 'Flying kick' }, 146: { action: 'Staff meets guard' } };
  return sc;
}

// ------------------------------------------------------------------ Act 3 · 3D
function actSpirit(): Scene {
  const sc = makeScene('03 · Spirit Clash · 3D', W, H, 24, 144);
  const unit = H,
    origin = W / 2;
  sc.space = { mode: 'Cinematic', shadows: true, shadowSize: 1024 };
  const add3 = (type: Layer['type'], name: string, space: Spatial, v: Record<string, number>, color?: string) => {
    const l = installSpace(makeLayer(type, name, '', sc), sc, space, v, color);
    sc.layers.push(l);
    return l;
  };
  const block = (
    shp: Spatial['shape'],
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    values: Record<string, number> = {},
    parent?: Layer
  ) => {
    const l = add3(
      'model',
      name,
      { role: 'Block', shape: shp },
      { x: x * unit + (parent ? 0 : origin), y: y * unit, z: z * unit, wide3: w * unit, high3: h * unit, deep3: d * unit, ...values },
      color
    );
    if (parent) {
      l.parent = parent.id;
      l.space!.linked = true;
    }
    return l;
  };
  add3('environment', 'Night shrine', { role: 'World', sky: 'Night', ground: '#0a0c16' }, { ambient3: 0.5, exposure3: 1.05, reflect3: 0.7, bloom3: 80, fog3: 16, vignette3: 30 }, '#05070f');
  const cam = add3(
    'camera',
    'Camera 01',
    { role: 'Camera', projection: 'Perspective', targetMode: 'Target' },
    { x: origin - 1.55 * unit, y: 0.52 * unit, z: 0, lens: 40, ty3: 0.46 * unit, focus: 1.7 * unit, dof: 6 }
  );
  // Orbit the duel: camera circles the beacon, snapping tighter at clashes.
  const camX: [number, number][] = [],
    camZ: [number, number][] = [];
  const lensMap = new Map<number, number>([[0, 40]]);
  for (let f = 0; f <= 143; f += 12) {
    const a = (f / 144) * Math.PI * 1.5 - Math.PI / 2;
    camX.push([f, origin + Math.sin(a) * 1.55 * unit]);
    camZ.push([f, Math.cos(a) * 1.55 * unit]);
    lensMap.set(f, 40 + (f % 48 === 0 ? 6 : 0));
  }
  for (const cf of [36, 72, 108]) {
    lensMap.set(cf - 3, 40);
    lensMap.set(cf, 58);
    lensMap.set(cf + 5, 42);
  }
  const camLens = [...lensMap.entries()].sort((x, y) => x[0] - y[0]) as [number, number][];
  key(cam, 'x', camX);
  key(cam, 'z', camZ);
  key(cam, 'lens', camLens);
  key(cam, 'focus', [
    [0, 1.7 * unit],
    [143, 1.9 * unit],
  ]);
  // The beacon: a torii ring floating over the dais.
  const beacon = block('Torus', 'Gate ring', 0, 0.42, 0, 0.62, 0.62, 0.1, '#ffb35c', { glow: 130, metal: 70, rough: 22, rx: 78 });
  key(beacon, 'y', [
    [0, 0.42 * unit],
    [48, 0.38 * unit],
    [96, 0.44 * unit],
    [143, 0.4 * unit],
  ]);
  block('Cylinder', 'Dais', 0, 0.78, 0, 1.15, 0.06, 1.15, '#141926', { metal: 55, rough: 26 });
  block('Cylinder', 'Floor', 0, 0.815, 0, 6.5, 0.04, 6.5, '#0d1019', { metal: 60, rough: 24, reflect: 0.7 });
  // Two spirits spiral around the gate.
  const rig = add3('null', 'Spirit orbit', { role: 'Control' }, { x: origin, y: 0.42 * unit, z: 0 }, '#ffb35c');
  key(rig, 'rot', [
    [0, 0],
    [143, 540],
  ], 'Linear');
  const heroOrb = block('Sphere', 'Hero spirit', 0.66, 0, 0, 0.17, 0.17, 0.17, '#ffd76e', { glow: 190, metal: 20, rough: 15 }, rig);
  const rivalOrb = block('Sphere', 'Rival spirit', -0.66, 0, 0, 0.17, 0.17, 0.17, '#ff5a4d', { glow: 190, metal: 20, rough: 15 }, rig);
  const pulseKeys = (base: number, frames: number[]): [number, number][] => {
    const m = new Map<number, number>([[0, base]]);
    for (const cf of frames) {
      m.set(cf - 3, base);
      m.set(cf, base * 1.7);
      m.set(cf + 4, base);
    }
    m.set(143, base);
    return [...m.entries()].sort((x, y) => x[0] - y[0]) as [number, number][];
  };
  const base = 0.17 * unit;
  const pk = pulseKeys(base, [36, 72, 108]);
  const pk2 = pk;
  // Clash flashes at the gate centre.
  const sparkSizes: [number, number][] = [
    [0, 1], [33, 1], [36, base * 2.6], [42, 1], [69, 1], [72, base * 3.1], [78, 1], [105, 1], [108, base * 2.6], [114, 1], [143, 1],
  ];
  for (const k of ['wide3', 'high3', 'deep3']) {
    key(heroOrb, k, pk);
    key(rivalOrb, k, pk2);
  }
  const core = block('Sphere', 'Clash core', 0, 0.42, 0, 0.05, 0.05, 0.05, '#ffffff', { glow: 220 });
  for (const k of ['wide3', 'high3', 'deep3']) key(core, k, sparkSizes);
  // Orbiting shard rings.
  const ringA = block('Torus', 'Ember ring', 0, 0.42, 0, 0.95, 0.95, 0.05, '#ff9a4d', { glow: 90, metal: 65, rough: 25, rx: 62, ry: 20 });
  key(ringA, 'rot', [[0, -18], [143, 64]]);
  const ringB = block('Torus', 'Frost ring', 0, 0.42, 0.1, 0.8, 0.8, 0.05, '#8eeaff', { glow: 80, metal: 65, rough: 25, rx: 74, ry: -24 });
  key(ringB, 'rot', [[0, 26], [143, -52]]);
  // Broken pillars in a ring.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3,
      px = Math.sin(a) * 2.6,
      pz = Math.cos(a) * 2.3 - 0.4,
      ph = 0.5 + 0.45 * Math.abs(Math.sin(i * 2.3));
    block('Box', 'Pillar ' + (i + 1), px, 0.8 - ph / 2, pz, 0.22, ph, 0.22, '#1c2233', { ry: -a * 20, metal: 30, rough: 32 });
  }
  block('Cylinder', 'Moon disc', -1.1, 0.95, 2.2, 0.5, 0.03, 0.5, '#dfe9ff', { rx: 88, glow: 120 });
  add3('light', 'Key · ember', { role: 'Light', light: 'Directional', targetMode: 'Target' }, { x: origin - 0.9 * unit, y: -0.5 * unit, z: -0.4 * unit, power3: 2.2 }, '#ffb35c');
  add3('light', 'Rim · frost', { role: 'Light', light: 'Point', cast: false }, { x: origin + 0.5 * unit, y: 0.3 * unit, z: 0.35 * unit, power3: 0.8, range3: 1.4 * unit }, '#8eeaff');
  sc.views = [
    [0, 'Wide orbit'],
    [72, 'Clash close'],
    [143, 'Pullback'],
  ].map(([f, name]) => {
    const list = [cam].map((src) => layerEntry(src, sc, f as number, (k) => rawValue(src.props[k], f as number)));
    void beacon;
    return namedAngle(frameOf(sc, stagePose(sc, list, f as number)), name as string, f as number);
  });
  marks(sc, [
    [0, 'Orbit in', '#ffd76e'],
    [36, 'Clash', '#ffffff'],
    [72, 'Clash', '#ffffff'],
    [108, 'Clash', '#ffffff'],
    [143, 'Pullback', '#8eeaff'],
  ]);
  sc.notes = { 0: { action: 'Camera orbits the spirit duel' }, 36: { action: 'First clash at the gate' }, 108: { action: 'Final clash, pull back' } };
  globalImpacts.push({ f: 312 + 36, kind: 'clash', mag: 2 }, { f: 312 + 72, kind: 'clash', mag: 2 }, { f: 312 + 108, kind: 'clash', mag: 1 });
  return sc;
}

// ------------------------------------------------------------------ Act 4
function actStorm(): Scene {
  const sc = fightScene('04 · Storm of Blows', 192);
  const shrine = makeShrine(sc);
  // Afterimage ghosts of the hero for the aerial combo (built first so
  // they paint behind the real fighters).
  const ghostStyle1: FighterStyle = { ...HERO_STYLE, body: '#ffab5e', limb: '#ffab5e', rim: '#ffd76e', sash: '#ffd76e', hair: '#ffab5e', ghost: true };
  const ghostStyle2: FighterStyle = { ...ghostStyle1, body: '#ffd9a0', limb: '#ffd9a0' };
  actCamera(
    sc,
    [
      [0, 150],
      [44, 163],
      [54, 158],
      [62, 142],
      [70, 166],
      [78, 185],
      [92, 156],
      [106, 168],
      [124, 176],
      [136, 160],
      [150, 170],
      [166, 158],
      [191, 150],
    ],
    [
      [0, 988],
      [44, 1008],
      [70, 1042],
      [86, 1068],
      [124, 1058],
      [158, 1048],
      [191, 1032],
    ],
    [
      [0, 688],
      [62, 658],
      [78, 642],
      [124, 666],
      [191, 682],
    ],
    [
      [0, 0],
      [76, 0],
      [78, 3],
      [94, 0],
      [122, 0],
      [124, -3],
      [138, 0],
      [191, 0],
    ]
  );
  const ghost1 = makeFighter(sc, shrine.shake, 'Hero echo 1', ghostStyle1, 1);
  const ghost2 = makeFighter(sc, shrine.shake, 'Hero echo 2', ghostStyle2, 1);
  const { hero, rival } = addFighters(sc, shrine);
  const hBeats: Beat[] = [
    { f: 0, x: 720, p: 'guard' },
    { f: 10, x: 732, y: 758, p: 'crouch' },
    { f: 18, x: 726, p: 'blockMid' },
    { f: 26, x: 700, y: 720, p: 'hit', ease: 'Ease Out' },
    { f: 34, x: 762, y: 758, p: 'crouch' },
    { f: 44, x: 812, p: 'punchF', ease: 'Linear' },
    { f: 54, x: 800, p: 'guard' },
    { f: 62, x: 842, y: 650, p: 'leap' },
    { f: 70, x: 902, y: 618, p: 'airKick', ease: 'Linear' },
    { f: 78, x: 952, y: 626, p: 'airKick' },
    { f: 86, x: 992, y: 662, p: 'punchF', ease: 'Linear' },
    { f: 94, x: 952, y: 758, p: 'crouch' },
    { f: 102, x: 942, p: 'guard' },
    { f: 112, x: 982, y: 682, p: 'leap' },
    { f: 124, x: 1032, y: 642, p: 'airKick', ease: 'Linear' },
    { f: 134, x: 1002, p: 'guard' },
    { f: 150, x: 1032, y: 622, p: 'leap' },
    { f: 158, x: 1052, y: 630, p: 'airKick', ease: 'Linear' },
    { f: 166, x: 982, p: 'guard' },
    { f: 191, x: 982, y: 728, p: 'guard' },
  ];
  const rBeats: Beat[] = [
    { f: 0, x: 1200, p: 'staffHi' },
    { f: 12, x: 1192, p: 'staffStrike', ease: 'Linear' },
    { f: 18, x: 1204, p: 'staffStrike', ease: 'Linear' },
    { f: 26, x: 1218, p: 'staffHi' },
    { f: 36, x: 1210, p: 'staffStrike', ease: 'Linear' },
    { f: 44, x: 1244, y: 720, p: 'hit', ease: 'Ease Out' },
    { f: 54, x: 1222, p: 'staffHi' },
    { f: 70, x: 1202, p: 'blockMid' },
    { f: 78, x: 1262, y: 720, p: 'hit', ease: 'Ease Out' },
    { f: 86, x: 1292, y: 716, p: 'hit', ease: 'Ease Out' },
    { f: 96, x: 1242, p: 'spin1' },
    { f: 106, x: 1248, p: 'staffStrike', ease: 'Linear' },
    { f: 118, x: 1240, p: 'staffHi' },
    { f: 124, x: 1282, y: 720, p: 'hit', ease: 'Ease Out' },
    { f: 138, x: 1242, p: 'guard' },
    { f: 150, x: 1132, y: 632, p: 'leap' },
    { f: 158, x: 1108, y: 638, p: 'airKick', ease: 'Linear' },
    { f: 166, x: 1202, p: 'staffHi' },
    { f: 191, x: 1204, y: 728, p: 'staffHi' },
  ];
  keyFighter(hero, hBeats);
  keyFighter(rival, rBeats);
  // Ghosts replay the aerial slice a few frames late.
  const slice = hBeats.filter((b) => b.f >= 62 && b.f <= 94);
  keyFighter(ghost1, slice, 5);
  keyFighter(ghost2, slice, 10);
  for (const [g, shift] of [[ghost1, 5], [ghost2, 10]] as [Fighter, number][]) {
    for (const p of g.parts)
      key(p, 'opacity', [
        [60 + shift, 0],
        [74 + shift, 46],
        [96 + shift, 0],
      ]);
  }
  const impacts: Impact[] = [
    { f: 18, by: 'rival', kind: 'staff', mag: 1 },
    { f: 44, by: 'hero', kind: 'punch', mag: 1 },
    { f: 70, by: 'hero', kind: 'kick', mag: 1 },
    { f: 78, by: 'hero', kind: 'kick', mag: 1 },
    { f: 86, by: 'hero', kind: 'punch', mag: 1 },
    { f: 124, by: 'hero', kind: 'kick', mag: 2 },
    { f: 158, by: 'hero', kind: 'clash', mag: 2 },
  ];
  resolveImpacts(sc, shrine.shake, hero, rival, impacts, 432, 9000);
  cameraKeys(sc, shrine, midpoints(hBeats, rBeats), impacts);
  speedLines(sc, shrine.shake, [
    [58, 96],
    [108, 130],
    [146, 162],
  ]);
  // Banner gust at f100: wave harder, tear the last segment, drop scraps.
  shrine.banner.wave(96, 150, 26);
  const seg3 = shrine.banner.segs[2];
  key(seg3, 'opacity', [
    [99, 100],
    [101, 0],
  ]);
  const r2 = rnd(99);
  for (let i = 0; i < 3; i++) {
    const scrap = inkInto(
      sc,
      'Banner scrap ' + (i + 1),
      [poly('#8c2f3e', [[-16, 0], [18, 4], [10, 22], [-12, 18]])],
      shrine.shake,
      '#8c2f3e'
    );
    const x0 = 560 + i * 40,
      y0 = 590 + i * 14;
    set(scrap, { x: x0, y: y0 });
    key(scrap, 'opacity', [[98, 0], [100, 100], [150, 100]]);
    key(scrap, 'x', [[100, x0], [126, x0 + 90 + r2() * 80], [152, x0 + 150 + r2() * 60]], 'Linear');
    key(scrap, 'y', [[100, y0], [126, y0 + 60], [152, GY + 6]], 'Linear');
    key(scrap, 'rot', [[100, 0], [152, Math.round(160 + r2() * 120)]], 'Linear');
  }
  marks(sc, [
    [0, 'Staff storm', '#ff5a4d'],
    [62, 'Leap', '#ffb35c'],
    [150, 'Mid-air clash', '#ffffff'],
  ]);
  sc.notes = { 0: { action: 'Staff barrage' }, 62: { action: 'Hero takes the fight airborne' }, 150: { action: 'Mid-air clash — both fighters meet' } };
  return sc;
}

// ------------------------------------------------------------------ Act 5
function actFinal(): Scene {
  const sc = fightScene('05 · Final Light', 216);
  const shrine = makeShrine(sc);
  const sun = shrine.sun;
  key(sun, 'y', [
    [120, 700],
    [215, 664],
  ]);
  actCamera(
    sc,
    [
      [0, 148],
      [30, 158],
      [58, 171],
      [84, 180],
      [88, 192],
      [96, 192],
      [104, 168],
      [130, 152],
      [215, 130],
    ],
    [
      [0, 848],
      [58, 862],
      [84, 884],
      [88, 936],
      [96, 988],
      [120, 992],
      [215, 968],
    ],
    [
      [0, 668],
      [84, 642],
      [96, 652],
      [215, 678],
    ],
    [
      [0, 0],
      [86, 0],
      [88, -4],
      [102, -1],
      [122, 0],
      [215, 0],
    ]
  );
  // Aura rings around the hero (manual build-up scale over a graph pulse),
  // built before the fighters so the halo paints behind him.
  const auraOuter = groupIn(sc, 'Aura build', shrine.shake, '#ffb35c');
  const auraInner = groupIn(sc, 'Aura pulse', auraOuter, '#ff9a4d');
  const ringsHost = groupIn(sc, 'Aura rings', auraInner, '#ff9a4d');
  const rings: Layer[] = [];
  for (let i = 0; i < 3; i++) {
    const ring = inkInto(
      sc,
      'Aura ring ' + (i + 1),
      [line(i === 1 ? '#ffd76e' : '#ff9a4d', 7 - i, ...ellipsePts(0, 0, 130 + i * 46, 190 + i * 52, 0, 30), ellipsePts(0, 0, 130 + i * 46, 190 + i * 52, 0, 1)[0])],
      ringsHost,
      '#ff9a4d'
    );
    ring.blend = 'Screen';
    set(ring, { opacity: 66 - i * 16 });
    rings.push(ring);
  }
  set(auraOuter, { x: 800, y: 700 });
  set(auraOuter, { sx: 30, sy: 30, opacity: 0 });
  key(auraOuter, 'sx', [[0, 30], [26, 60], [58, 100], [84, 100], [96, 0]]);
  key(auraOuter, 'sy', [[0, 30], [26, 60], [58, 100], [84, 100], [96, 0]]);
  key(auraOuter, 'opacity', [[0, 0], [20, 100], [84, 100], [96, 0]]);
  key(auraOuter, 'x', [[0, 800], [58, 800], [84, 880], [96, 880]]);
  key(auraOuter, 'rot', [[0, 0], [96, 26]], 'Linear');
  const { hero, rival } = addFighters(sc, shrine);
  const heroTorso = hero.parts.find((p) => p.name === 'Hero · Torso')!;
  fx(heroTorso, 'heroAura', 'glow', 0, '#ff9a4d');
  key(heroTorso, 'heroAura', [
    [0, 0],
    [44, 34],
    [72, 68],
    [86, 96],
    [98, 0],
  ]);
  const hBeats: Beat[] = [
    { f: 0, x: 762, p: 'guard' },
    { f: 12, x: 786, y: 734, p: 'power' },
    { f: 36, x: 792, y: 738, p: 'power' },
    { f: 58, x: 798, y: 736, p: 'power' },
    { f: 66, x: 802, y: 732, p: 'guard' },
    { f: 78, x: 806, y: 760, p: 'crouch' },
    { f: 84, x: 852, y: 692, p: 'palmUp', ease: 'Linear' },
    { f: 88, x: 884, y: 680, p: 'palmUp', ease: 'Linear' },
    { f: 90, x: 884, y: 680, p: 'palmUp' },
    { f: 96, x: 902, p: 'guard' },
    { f: 112, x: 904, p: 'stand' },
    { f: 140, x: 904, y: 728, p: 'stand' },
    { f: 168, x: 904, y: 727, p: 'bow' },
    { f: 215, x: 904, y: 728, p: 'bow' },
  ];
  const rBeats: Beat[] = [
    { f: 0, x: 1180, p: 'staffHi' },
    { f: 20, x: 1176, y: 730, p: 'staffHi' },
    { f: 38, x: 1180, p: 'staffHi' },
    { f: 54, x: 1174, y: 730, p: 'staffHi' },
    { f: 60, x: 1102, y: 720, p: 'run1' },
    { f: 66, x: 1038, y: 722, p: 'run2' },
    { f: 72, x: 992, p: 'staffStrike', ease: 'Linear' },
    { f: 84, x: 982, y: 712, p: 'hit', ease: 'Ease Out' },
    { f: 88, x: 996, y: 700, p: 'hit', ease: 'Ease Out' },
    { f: 96, x: 1032, y: 742, p: 'hit' },
    { f: 108, x: 1086, y: 794, p: 'fall' },
    { f: 128, x: 1096, y: 798, p: 'fall' },
    { f: 215, x: 1096, y: 799, p: 'fall' },
  ];
  keyFighter(hero, hBeats);
  keyFighter(rival, rBeats);
  // Levitation debris that bursts outward at the final blow.
  const r3 = rnd(31337);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r3() * 0.5;
    const d0 = 150 + r3() * 130;
    const x0 = 800 + Math.cos(a) * d0,
      y0 = 700 + Math.sin(a) * d0 * 0.8;
    const rock = inkInto(sc, 'Debris ' + (i + 1), [poly('#23263a', [[-10, -6], [6, -10], [12, 4], [-4, 10]])], shrine.shake, '#23263a');
    set(rock, { x: x0, y: y0 + 120 });
    key(rock, 'y', [[0, y0 + 120], [70, y0 + 10], [86, y0 - 6]]);
    key(rock, 'opacity', [[0, 0], [14, 100]]);
    const dx = Math.cos(a) * (240 + r3() * 260),
      dy = Math.sin(a) * (200 + r3() * 200);
    key(rock, 'x', [[88, x0 + Math.cos(a) * 40], [104, x0 + dx * 0.7], [132, x0 + dx], [170, x0 + dx * 1.05]]);
    key(rock, 'y', [[88, y0 - 10], [104, y0 + dy * 0.5 - 60], [132, y0 + dy + 40], [170, GY + 4]]);
    key(rock, 'rot', [[86, 0], [170, Math.round(r3() * 240 - 120)]], 'Linear');
  }
  // Shockwave + white flash at f88.
  const shock = inkInto(
    sc,
    'Shockwave',
    [line('#ffffff', 10, ...ellipsePts(0, 0, 120, 120, 0, 36), ellipsePts(0, 0, 120, 120, 0, 1)[0])],
    shrine.shake,
    '#ffffff'
  );
  const hero88 = hero.world[88]?.handF ?? [1000, 560];
  set(shock, { x: hero88[0], y: hero88[1], opacity: 0 });
  key(shock, 'sx', [[86, 10], [88, 40], [104, 720]]);
  key(shock, 'sy', [[86, 10], [88, 40], [104, 720]]);
  key(shock, 'opacity', [[86, 0], [88, 95], [104, 0]], 'Linear');
  const flash = shape(sc, 'Final flash', 'Rectangle', '#ffffff', 960, 540, 1920, 1080);
  flash.folder = shrine.shake.id;
  flash.parent = shrine.shake.id;
  set(flash, { opacity: 0 });
  key(flash, 'opacity', [[86, 0], [88, 100], [90, 72], [95, 0]], 'Linear');
  add(sc, flash);
  const impacts: Impact[] = [{ f: 88, by: 'hero', kind: 'clash', mag: 3 }];
  resolveImpacts(sc, shrine.shake, hero, rival, impacts, 600, 20000);
  cameraKeys(sc, shrine, midpoints(hBeats, rBeats), impacts);
  speedLines(sc, shrine.shake, [
    [56, 76],
    [80, 92],
  ]);
  // Graph: noise pulse on the aura's inner group.
  const nodes: GraphNode[] = [],
    links: Wire[] = [];
  const N = (kind: Parameters<typeof createNode>[0], x: number, y: number, values: GraphNode['values'] = {}) => {
    const n = createNode(kind, x, y);
    Object.assign(n.values, values);
    nodes.push(n);
    return n;
  };
  const link = (from: GraphNode, output: string, to: GraphNode, input: string) =>
    links.push({ from: from.id, output, to: to.id, input });
  const t = N('time', 60, 80);
  const nz = N('noise', 300, 80, { frequency: 1.4, amplitude: 1, seed: 5 });
  const mMul = N('math', 540, 80, { op: 'Multiply', b: 16 });
  const mAdd = N('math', 760, 80, { op: 'Add' });
  const v100 = N('value', 540, 220, { number: 100 });
  // One Set per ring per axis: a Set on the group would drive only its first leaf.
  const ringSets: GraphNode[] = [];
  rings.forEach((ring, i) => {
    ringSets.push(
      N('set', 980, 80 + i * 140, { layer: ring.id, key: 'sx', mode: 'Replace', influence: 100 }),
      N('set', 980, 150 + i * 140, { layer: ring.id, key: 'sy', mode: 'Replace', influence: 100 })
    );
  });
  link(t, 'time', nz, 'time');
  link(nz, 'value', mMul, 'a');
  link(v100, 'value', mAdd, 'b');
  link(mMul, 'value', mAdd, 'a');
  for (const sn of ringSets) link(mAdd, 'value', sn, 'value');
  const graph: NodeGraph = {
    version: 1,
    nodes,
    links,
    frames: [{ id: 'ember-aura', title: 'Aura pulse', color: '#ff9a4d', members: [t.id, nz.id, mMul.id, mAdd.id, ...ringSets.map((n) => n.id)] }],
    notes: [
      {
        id: uid(),
        x: 60,
        y: 340,
        text: 'Noise breathing drives the inner aura ring scale (100 ± 16) while the outer group is keyed up frame by frame and vanishes at the strike.',
        color: '#ffb35c',
        width: 380,
      },
    ],
  };
  auraInner.nodeGraph = graph;
  marks(sc, [
    [0, 'Power gathers', '#ffb35c'],
    [72, 'Rival charges', '#ff5a4d'],
    [88, 'Final blow', '#ffffff'],
    [140, 'Aftermath', '#8eeaff'],
  ]);
  sc.notes = { 0: { action: 'Hero gathers the light' }, 72: { action: 'Rival commits to the overhead strike' }, 88: { action: 'Final blow' }, 140: { action: 'Dust settles, sun rises' } };
  return sc;
}

// ------------------------------------------------------------------- Finale
export function buildShowcase(): Project {
  globalImpacts.length = 0;
  const project = newProject();
  project.name = SHOWCASE_NAME;
  const root = project.scenes.main;
  root.name = 'Finale';
  root.w = W;
  root.h = H;
  root.n = 816;
  root.work = [0, 816];
  root.start = 0;
  const copper = makeMaterial('Copper', factory);
  copper.name = 'Emberfall copper';
  const neon = makeMaterial('Neon', factory);
  neon.name = 'Emberfall neon';
  project.materials = [copper, neon];
  const pad = { id: 'ember-pad', name: 'Quiet orbit (synth)', type: 'audio' as const, tone: { preset: 16, pitch: 0.6, seconds: 16 } };
  const whoosh = { id: 'ember-whoosh', name: 'Quick pass (synth)', type: 'audio' as const, tone: { preset: 12, pitch: 1.1, seconds: 0.55 } };
  const fabric = { id: 'ember-fabric', name: 'Fabric rush (synth)', type: 'audio' as const, tone: { preset: 13, pitch: 1, seconds: 0.8 } };
  const clang = { id: 'ember-clang', name: 'Tin roof (synth)', type: 'audio' as const, tone: { preset: 2, pitch: 1.25, seconds: 0.45 } };
  const boom = { id: 'ember-boom', name: 'Low impact (synth)', type: 'audio' as const, tone: { preset: 1, pitch: 0.7, seconds: 2.2 } };
  const chime = { id: 'ember-chime', name: 'Afterglow (synth)', type: 'audio' as const, tone: { preset: 8, pitch: 0.9, seconds: 2.6 } };
  const a1 = actStandoff();
  const a2 = actExchange();
  const a3 = actSpirit();
  const a4 = actStorm();
  const a5 = actFinal();
  // Copper skin on the standoff sun.
  const sunL = a1.layers.find((l) => l.name === 'Sun')!;
  bindMaterial(sunL, copper.id, a1, 0);
  sunL.surface!.n = 16;
  const acts = [
    { sc: a1, start: 0 },
    { sc: a2, start: 144 },
    { sc: a3, start: 312 },
    { sc: a4, start: 432 },
    { sc: a5, start: 600 },
  ];
  const actMedia = acts.map(({ sc }) => ({
    id: 'media-' + sc.id,
    name: sc.name,
    type: 'comp' as const,
    scene: sc.id,
    w: sc.w,
    h: sc.h,
  }));
  project.media = [pad, whoosh, fabric, clang, boom, chime, ...actMedia];
  for (const { sc } of acts) project.scenes[sc.id] = sc;
  project.favorites = [boom.id, pad.id];
  project.presets = { 'Emberfall bounce': [0.25, 1.35, 0.35, 1] };
  project.effectPresets = [{ id: 'ember-glow', name: 'Ember glow', type: 'glow', t: { v: 42, keys: [] } }];
  project.stylePresets = [
    {
      id: 'ember-palette',
      name: 'Emberfall',
      colors: ['#ffb35c', '#ff7847', '#ffd76e', '#26314e', '#3d1824', '#8eeaff'],
      source: 'project' as const,
    },
  ];
  project.story = {
    script:
      'EMBERFALL is a duel at a ruined shrine, cut as a black-grade anime fight edit: a dusk standoff, a first exchange, a clash of spirits in 3D, a storm of staff blows and a single final strike of light.',
    notes:
      'The Finale scene only nests the five acts as compositions. Open any act to inspect its bone rigs, graphs and keyframes; the sound is synthesized tone designs placed on the Finale timeline at every impact.',
    shots: [
      { id: 'shot-1', title: '01 · Dusk Standoff', description: 'Two fighters cross the ruined shrine and guard up as the wind rises.', sceneId: a1.id },
      { id: 'shot-2', title: '02 · First Exchange', description: 'Dashes, flying kicks and the first staff clash — sparks, shake and speed lines.', sceneId: a2.id },
      { id: 'shot-3', title: '03 · Spirit Clash · 3D', description: 'Their spirits spiral around the gate ring in a fog-lit 3D arena.', sceneId: a3.id },
      { id: 'shot-4', title: '04 · Storm of Blows', description: 'Staff barrage, aerial combo with afterimages, and a mid-air clash.', sceneId: a4.id },
      { id: 'shot-5', title: '05 · Final Light', description: 'The hero gathers the light and ends it with one strike; dawn.',
        sceneId: a5.id },
    ],
  };
  const black = makeLayer('solid', 'Black', '', root, '#05060a');
  black.fill = '#05060a';
  add(root, black);
  // Grade: ember glow, saturation that dies at the final flash, deep vignette.
  const grade = makeLayer('adjust', 'Final grade', '', root);
  fx(grade, 'finaleGlow', 'glow', 14, '#ff9a4d');
  fx(grade, 'finaleSat', 'saturation', 108);
  fx(grade, 'finaleVig', 'vignette', 54);
  key(grade, 'finaleSat', [
    [0, 108],
    [686, 108],
    [690, 42],
    [700, 112],
    [815, 118],
  ]);
  key(grade, 'finaleVig', [
    [0, 54],
    [780, 72],
  ]);
  // Act compositions with crossfades and a slow push-in.
  acts.forEach(({ sc, start }, i) => {
    const end = Math.min(start + sc.n, 816);
    const l = makeLayer('comp', sc.name, actMedia[i].id, root, '#838eee');
    l.child = sc.id;
    l.src = actMedia[i].id;
    l.in = start;
    l.out = end;
    l.offset = 0;
    set(l, { x: 960, y: 540 });
    const op: [number, number][] =
      i === 0
        ? [
            [0, 0],
            [16, 100],
          ]
        : [
            [start, 0],
            [start + 24, 100],
          ];
    if (i < acts.length - 1) op.push([end - 24, 100], [end, 0]);
    else op.push([786, 100], [808, 52]);
    key(l, 'opacity', op);
    key(l, 'sx', [
      [start, 104],
      [Math.min(end, 815), 100],
    ]);
    key(l, 'sy', [
      [start, 104],
      [Math.min(end, 815), 100],
    ]);
    add(root, l);
  });
  // End title over a neon bar.
  const bar = shape(root, 'Title bar', 'Rectangle', '#101322', 960, 452, 980, 26);
  bindMaterial(bar, neon.id, root, 0);
  bar.surface!.n = 16;
  key(bar, 'opacity', [
    [778, 0],
    [796, 100],
  ]);
  key(bar, 'sx', [
    [778, 20],
    [798, 100],
  ]);
  add(root, bar);
  const endBig = textL(root, 'End title', 'EMBERFALL', 960, 548, 168, '#ffe9c4');
  fx(endBig, 'titleGlow', 'glow', 34, '#ff9a4d');
  key(endBig, 'opacity', [
    [778, 0],
    [796, 100],
    [815, 100],
  ]);
  key(endBig, 'y', [
    [778, 584],
    [800, 548],
  ]);
  add(root, endBig);
  const endMid = textL(root, 'End line', 'A duel in five acts — made with Alpha0', 960, 650, 44, '#ffd9a0');
  endMid.bold = false;
  key(endMid, 'opacity', [
    [788, 0],
    [806, 100],
  ]);
  add(root, endMid);
  const endSmall = textL(root, 'End credits', 'Bone rigs · IK choreography · node graphs · 3D · materials · synthesized sound', 960, 706, 30, '#b8c4dd');
  endSmall.bold = false;
  key(endSmall, 'opacity', [
    [798, 0],
    [814, 100],
  ]);
  add(root, endSmall);
  // Sound: pad bed, a design per impact, boom and chime at the end.
  const padL = makeLayer('audio', 'Score · Quiet orbit', pad.id, root, '#55d5a0');
  padL.in = 0;
  padL.out = 816;
  padL.cycle = 'Loop';
  key(padL, 'level', [
    [0, 0],
    [48, 26],
    [680, 26],
    [700, 34],
    [815, 8],
  ], 'Linear');
  add(root, padL);
  const byKind = (kind: Impact['kind']) =>
    kind === 'staff' ? clang : kind === 'kick' ? fabric : kind === 'clash' ? boom : whoosh;
  const sorted = [...globalImpacts].sort((a, b) => a.f - b.f);
  sorted.forEach((im, i) => {
    const m = byKind(im.kind);
    const l = makeLayer('audio', 'Hit · ' + m.name.replace(' (synth)', '') + ' ' + (i + 1), m.id, root, '#55d5a0');
    const dur = im.kind === 'clash' ? 90 : im.kind === 'kick' ? 34 : im.kind === 'staff' ? 20 : 26;
    l.in = im.f;
    l.out = Math.min(im.f + dur, 816);
    key(l, 'level', [
      [im.f, 6],
      [im.f + 2, im.mag >= 3 ? 88 : im.mag === 2 ? 72 : 56],
      [l.out - 2, 4],
    ], 'Linear');
    add(root, l);
    if (im.kind === 'clash' && im.mag >= 2 && im.f < 680) {
      const w = makeLayer('audio', 'Whoosh · clash ' + (i + 1), whoosh.id, root, '#55d5a0');
      w.in = Math.max(0, im.f - 8);
      w.out = Math.min(im.f + 30, 816);
      key(w, 'level', [
        [w.in, 4],
        [im.f, 64],
        [w.out - 2, 4],
      ], 'Linear');
      add(root, w);
    }
  });
  const chimeL = makeLayer('audio', 'Chime · end title', chime.id, root, '#ffd76e');
  chimeL.in = 784;
  chimeL.out = 816;
  key(chimeL, 'level', [
    [784, 2],
    [798, 46],
    [815, 20],
  ], 'Linear');
  add(root, chimeL);
  add(root, grade);
  root.markers = [
    [0, 'Standoff', '#ffb35c'],
    [144, 'First Exchange', '#ff7847'],
    [312, 'Spirit Clash', '#8eeaff'],
    [432, 'Storm of Blows', '#ff5a4d'],
    [600, 'Final Light', '#ffd76e'],
    [688, 'Final blow', '#ffffff'],
    [782, 'End title', '#ffe9c4'],
  ].map(([f, name, color]) => ({ id: 'cut-' + f, f: f as number, name: name as string, color: color as string }));
  root.notes = {
    0: { action: 'Dusk Standoff' },
    144: { action: 'First Exchange' },
    312: { action: 'Spirit Clash · 3D' },
    432: { action: 'Storm of Blows' },
    600: { action: 'Final Light' },
    688: { action: 'Final blow' },
    782: { action: 'End title' },
  };
  root.guides = [
    { id: 'finale-v', axis: 'x', position: 960 },
    { id: 'finale-h', axis: 'y', position: 540 },
  ];
  // Builders push layers back-to-front (background first), but the stack
  // paints index 0 last (front). Reverse every scene so the authored
  // order — sky behind, fighters mid, sparks/title/grade in front — is
  // the painted order.
  for (const sc of new Set(Object.values(project.scenes))) sc.layers.reverse();
  return project;
}
