import {
  baseColor,
  coat,
  layerMask,
  surface,
  type Material,
  type MapLayer,
  type Coat,
  type MapID,
  type Swatch,
  type TextureSource,
} from './model';
import { copy, uid } from '@/model/math';

/** Stable layer keys survive a reorder. An empty key is the fixed foundation. */
export function level(a: MapLayer, id: string): MapLayer | Coat {
  return a.layers?.find((t) => t.key === id) ?? a;
}
export function copyCoat(a: Coat): Coat {
  return { ...copy(a), key: uid(), name: (a.name.slice(0, 58) + ' copy').trim() };
}
export function moveCoat(map: MapLayer, from: number, to: number) {
  const list = map.layers;
  if (!list || from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return;
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item);
}
export function resetUV(a: TextureSource) {
  Object.assign(a, {
    scale: 100,
    angle: 0,
    u: 0,
    v: 0,
    stretch: 100,
    flipX: false,
    flipY: false,
    tiling: 'Repeat',
  });
}
export function createCoat(id: MapID, source: TextureSource['src'], count: number) {
  const paint = source === 'Artwork',
    a = coat(id, source, (paint ? 'Paint' : source) + ' ' + (count + 1));
  if (id === 'base') {
    a.color = ['#f9d697', '#2d978d', '#eb765e', '#6b5c92', '#f4ebd6'][count % 5];
    a.other = ['#264d63', '#e8ad52', '#862b4a', '#4fa0ad', '#492f24'][count % 5];
  } else {
    a.color = baseColor[id];
    a.other = id === 'normal' ? '#4a7df3' : id === 'alpha' || id === 'ao' ? '#000000' : '#ffffff';
  }
  if (!paint) {
    a.strength = 70;
    a.blend = 'Normal';
  }
  return a;
}
// Correlated layers keep structure, relief and finish registered when the
// user resizes a tile, while every source stays editable in the inspector.
const studies = {
  Rosewood: [
    'Wood',
    '#4e1d21',
    '#e89e5c',
    9,
    'Wood',
    '#955028',
    '#401926',
    12,
    'Soft light',
    66,
    '#724941',
    52,
  ],
  'Sea glass': [
    'Clouds',
    '#086376',
    '#91efd6',
    7,
    'Cells',
    '#146c7a',
    '#d9fff5',
    6,
    'Screen',
    34,
    '#237481',
    76,
  ],
  'Ember brick': [
    'Bricks',
    '#be5140',
    '#ffe3bb',
    5,
    'Clouds',
    '#4e2828',
    '#ffce90',
    12,
    'Multiply',
    53,
    '#e9ac70',
    23,
  ],
  Linen: [
    'Weave',
    '#f2d6a4',
    '#866951',
    44,
    'Stripes',
    '#635043',
    '#fff5df',
    16,
    'Soft light',
    33,
    '#f2d6b3',
    24,
  ],
  'Gilt carbon': [
    'Checks',
    '#313544',
    '#151926',
    24,
    'Weave',
    '#deb267',
    '#0e1217',
    24,
    'Screen',
    44,
    '#ffde97',
    57,
  ],
  Aurora: [
    'Waves',
    '#472a7f',
    '#26edac',
    4,
    'Gradient',
    '#e095ed',
    '#2f60f5',
    1,
    'Overlay',
    83,
    '#80f1ff',
    63,
  ],
} as const;
export const recipes = [
  'Patina',
  'Porcelain',
  'Solar silk',
  ...(Object.keys(studies) as (keyof typeof studies)[]),
] as const;
export type Recipe = (typeof recipes)[number];
export function layered(name: Swatch | Recipe): Material {
  if (name === 'Patina') {
    const m = surface('Copper');
    m.name = name;
    const oxide = coat('base', 'Clouds', 'Sea green oxide');
    oxide.color = '#073f43';
    oxide.other = '#6acca7';
    oxide.density = 13;
    oxide.mask = { ...layerMask('base'), src: 'Clouds', density: 6, contrast: 265, seed: 319 };
    const flecks = coat('base', 'Grain', 'Gold flecks');
    Object.assign(flecks, { color: '#ffe287', other: '#161420', blend: 'Overlay', strength: 38 });
    m.maps.base.layers = [oxide, flecks];
    m.maps.rough.layers = [{ ...copyCoat(oxide), name: 'Weathered finish', src: 'Color', color: '#d4d4d4' }];
    m.maps.metal.layers = [{ ...copyCoat(oxide), name: 'Mineral deposit', src: 'Color', color: '#121212' }];
    Object.assign(m.maps.height, {
      src: 'Clouds',
      density: 17,
      enabled: true,
      other: '#434343',
      color: '#c0c0c0',
    });
    m.emboss = 27;
    m.edge = 20;
    return m;
  }
  if (name === 'Porcelain') {
    const m = surface('Ceramic');
    m.name = name;
    Object.assign(m.maps.base, { src: 'Color', color: '#f0f2e5' });
    const ink = coat('base', 'Waves', 'Cobalt wash');
    ink.color = '#0f2764';
    ink.other = '#38799d';
    ink.density = 6;
    ink.angle = -22;
    ink.scale = 108;
    ink.mask = { ...layerMask('base'), src: 'Radial', contrast: 310, brightness: -35, invert: true };
    const vein = coat('base', 'Cells', 'Fine gold lines');
    vein.color = '#cc8847';
    vein.other = '#fff7da';
    vein.mask = { ...layerMask('base', false), src: 'Cells', density: 7, contrast: 187 };
    vein.density = 7;
    m.maps.base.layers = [ink, vein];
    Object.assign(m.maps.height, { src: 'Cells', density: 7, color: '#7f7f7f', other: '#cdcdcd' });
    m.spec = 74;
    m.emboss = 16;
    return m;
  }
  if (name === 'Solar silk') {
    const m = surface('Denim');
    m.name = name;
    m.style = 'Soft';
    m.glow = 106;
    Object.assign(m.maps.base, { color: '#5f4163', other: '#241533', density: 46 });
    const pattern = coat('base', 'Rings', 'Solar threads');
    pattern.color = '#ff9850';
    pattern.other = '#ffd292';
    pattern.density = 15;
    pattern.blend = 'Screen';
    pattern.mask = { ...layerMask('base'), src: 'Waves', angle: 16, density: 10, contrast: 320 };
    const shade = coat('base', 'Gradient', 'Silk sheen');
    shade.angle = 34;
    shade.color = '#29042c';
    shade.other = '#ff98ad';
    shade.blend = 'Overlay';
    m.maps.base.layers = [pattern, shade];
    m.maps.emit.layers = [{ ...copyCoat(pattern), strength: 29, blend: 'Normal' }];
    m.maps.emit.enabled = true;
    Object.assign(m.maps.height, { density: 46 });
    m.emboss = 18;
    m.edge = 25;
    return m;
  }
  if (Object.hasOwn(studies, name)) {
    const [base, lo, hi, n, extra, first, second, count, blend, strength, rim, spec] =
      studies[name as keyof typeof studies];
    const m = surface('Ink');
    m.name = name;
    m.style = 'Soft';
    m.rimColor = rim;
    m.spec = spec;
    m.edge = 23;
    const silk = name === 'Linen',
      metal = name === 'Gilt carbon',
      glass = name === 'Sea glass',
      fire = name === 'Aurora';
    m.emboss = silk ? 12 : metal ? 16 : fire ? 5 : 26;
    const finish = coat(
      'base',
      extra,
      ['Grain wash', 'Cell highlights', 'Fired clay', 'Warp thread', 'Gold weft', 'Polar light'][
        Object.keys(studies).indexOf(name)
      ]
    );
    Object.assign(finish, {
      color: first,
      other: second,
      density: count,
      blend,
      strength,
      angle: fire ? -24 : silk ? 90 : 0,
    });
    Object.assign(m.maps.base, { src: base, color: lo, other: hi, density: n, layers: [finish] });
    Object.assign(m.maps.height, {
      src: base,
      color: '#adadad',
      other: '#444444',
      density: n,
      enabled: true,
    });
    m.maps.rough.color = glass
      ? '#202020'
      : silk
        ? '#d6d6d6'
        : metal
          ? '#414141'
          : fire
            ? '#4e4e4e'
            : '#909090';
    if (metal) {
      m.maps.metal.color = '#dbdbdb';
      m.maps.rough.layers = [
        { ...copyCoat(finish), name: 'Weft polish', color: '#323232', other: '#818181' },
      ];
    }
    if (glass) {
      Object.assign(m.maps.alpha, { src: 'Radial', color: '#bcbcbc', other: '#fcfcfc', enabled: true });
      m.edge = 54;
    }
    if (fire) {
      Object.assign(m.maps.emit, { src: base, color: lo, other: hi, density: n, enabled: true });
      m.glow = 42;
    }
    return m;
  }
  return surface(name as Swatch);
}
