import { describe, expect, it } from 'vitest';
import { catalog, graphs, liquids, pixelGroups, vectorGroups, type ArtTool } from '@/art/catalog';
import { hotList, keyName } from '@/commands/shortcuts';
import { resolvedKey } from '@/commands/keymap';
import { plot, parseRows } from '@/art/charts';
import { convex, projector, signedArea, corners } from '@/art/geometry';
import { paintSpec, sampler, tint } from '@/art/color';
import { variableWidth } from '@/art/paint';
import { shapeOf } from '@/art/shapes';
import { distort } from '@/art/transform';
import { splitPath, islands } from '@/art/cuts';
import { faceAt } from '@/art/faces';
import { line, dist, flatten, bounds } from '@/ink/curves';
import { ellipse } from '@/ink/figures';
import { validInk } from '@/ink/validate';
import { defaults, gradients, patterns, silhouettes } from '@/art/types';
import { region, subject, maskBox, combineMasks, magnetic, type Plane } from '@/art/pixel/regions';
import { applyEffect, type Operation } from '@/art/pixel/filters';
import { decode, tileOf } from '@/art/pixel/tile';
import { healHole } from '@/art/pixel/repair';
import { validDrawing, validObject, validStyle } from '@/art/validate';
import type { Layer, Point } from '@/model/types';
import { makeLayer, makeScene } from '@/model/factory';

const square = (left: number, top: number, w: number) => line(corners([left, top, w, w]), true);
const quad: Point[] = [
  [1, 5],
  [42, 2],
  [75, 65],
  [8, 80],
];
describe('Combined drawing tools', () => {
  it('makes every tool reachable without duplicate commands or overriding existing keys', () => {
    const rows = hotList(),
      keys = rows.map((r) => r[1]).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
    for (const [id, t] of Object.entries(catalog)) {
      const all = [vectorGroups, pixelGroups].map(
        (groups) => groups.flatMap((g) => g.ids).filter((v) => v === id).length
      );
      expect(Math.max(...all), t.name).toBe(1);
      expect(
        rows.filter((r) => r[3] === id && ['tool', 'art-tool'].includes(r[2])),
        id
      ).toHaveLength(1);
    }
    expect(rows.find((r) => r[1] === 'Shift+M')?.[2]).toBe('mute');
    expect(rows.find((r) => r[1] === 'A')?.[3]).toBe('auto');
  });
  it('preserves pre-existing shortcut overrides and recognizes Option-produced non-Latin characters', () => {
    const prior = { 'Add keyframe': 'Alt+G' };
    expect(resolvedKey(prior, 'Add keyframe', 'K')).toBe('Alt+G');
    expect(resolvedKey(prior, 'Gradient Tool', 'Alt+G')).toBe('');
    expect(resolvedKey(prior, 'Artboard Tool', 'Shift+O')).toBe('Shift+O');
    expect(keyName({ key: '©', code: 'KeyG', altKey: true } as KeyboardEvent)).toBe('Alt+G');
    expect(keyName({ key: 'Dead', code: 'KeyE', altKey: true } as KeyboardEvent)).toBe('Alt+E');
  });
  it.each(graphs)('lays out editable %s strokes from the table, not a thumbnail', (kind) => {
    const chart = {
      kind,
      table: '1, 1, 7\n2, 4, 3\n3, 2, 9\n5, 8, 8',
      w: 380,
      h: 220,
      labels: true,
      palette: 'Studio',
      accent: '#135790',
    };
    const a = plot(chart),
      b = plot({ ...chart, table: chart.table.replace('5, 8', '5, 40') });
    expect(a.texts.length).toBeGreaterThanOrEqual(4);
    expect(a.strokes.length).toBeGreaterThanOrEqual(4);
    expect(a.strokes.every(validInk)).toBeTruthy();
    expect(a.strokes).not.toEqual(b.strokes);
  });
  it('accepts spreadsheet pastes, handles negative stacks and rejects ragged rows', () => {
    expect(parseRows('Q1\t-1\t2\nQ2\t2\t-4')).toEqual([
      { name: 'Q1', v: [-1, 2] },
      { name: 'Q2', v: [2, -4] },
    ]);
    expect(() => parseRows('A,2,4\nB,3')).toThrow();
    expect(() => parseRows('Err,1', true)).toThrow();
    expect(() => parseRows('Name,1e100')).toThrow();
  });
  it('normalizes every preset to a valid, nondegenerate editable path', () => {
    for (const kind of silhouettes) {
      const paths = shapeOf(kind);
      expect(Math.max(...bounds(paths).slice(2))).toBeCloseTo(1);
      expect(Math.abs(signedArea(flatten(paths[0])))).toBeGreaterThan(0.01);
    }
  });
  it('perspective maps each corner exactly and preserves straight lines', () => {
    expect(convex(quad)).toBeTruthy();
    const proj = projector(quad);
    for (const [i, [u, v]] of corners([0, 0, 1, 1]).entries())
      expect(dist(quad[i], proj(u, v))).toBeLessThan(1e-8);
    expect(signedArea([proj(0.05, 0.5), proj(0.5, 0.5), proj(0.9, 0.5)])).toBeCloseTo(0, 6);
    expect(convex([quad[0], quad[2], quad[1], quad[3]])).toBeFalsy();
  });
  it('finds precise paint faces cut by open lines and keeps enclosed holes', () => {
    const box = square(0, 0, 100),
      a = line([
        [40, -20],
        [40, 120],
      ]),
      b = line([
        [-10, 60],
        [130, 60],
      ]);
    const cell = faceAt([box, a, b], [12, 12]);
    expect(bounds(cell)).toEqual([0, 0, 40, 60]);
    expect(faceAt([a, b], [12, 12])).toHaveLength(0);
    const nested = faceAt([box, square(10, 10, 60), square(20, 20, 10)], [5, 5]);
    expect(nested).toHaveLength(2);
    expect(islands(nested)).toHaveLength(1);
  });
  it('splits a closed contour and an open segment without changing their cubic geometry', () => {
    const e = ellipse(22),
      [opened] = splitPath(e, 0, 0.37);
    expect(opened.closed).toBe(false);
    expect(opened.knots.length).toBe(6);
    expect(opened.knots[0].p).toEqual(opened.knots.at(-1)!.p);
    const parts = splitPath(opened, 1, 0.5);
    expect(parts).toHaveLength(2);
    expect(parts[0].knots.at(-1)!.p).toEqual(parts[1].knots[0].p);
    expect(parts[0].knots.at(-1)!.i).toBeTruthy();
  });
  it.each(liquids)('%s deforms the interior of a straight edge, not just the corners', (kind) => {
    const p = square(10, 10, 180),
      b = distort(
        p,
        kind,
        [
          [100, 9],
          [100, 17],
        ],
        32,
        0.88,
        false
      );
    expect(b).not.toEqual(p);
    expect(b.closed).toBe(true);
    expect(b.knots.every((k) => Number.isFinite(k.p[0] + k.p[1]))).toBeTruthy();
    expect(dist(b.knots[0].p, p.knots[0].p)).toBeLessThan(0.01);
  });
  it('two color fields, independent mesh nodes and position-based width stops', () => {
    for (const type of [...gradients, ...patterns]) {
      const field = paintSpec(type, [0, 0], [8, 0], '#00dd77', '#dddd22');
      const sample = sampler(field);
      const seen = new Set(Array.from({ length: 121 }, (_, j) => sample(j % 11, Math.floor(j / 11)).join()));
      expect(seen.size, type).toBeGreaterThan(1);
    }
    const field = paintSpec('Linear', [0, 0], [50, 0], '#000000', '#ffffff');
    field.nodes = [{ p: [40, 16], color: '#ff0000' }];
    expect(sampler(field)(40, 16)[1]).toBeLessThan(1);
    expect(tint('#000000', '#ffffff', 0.5)).toEqual('#808080');
    expect(variableWidth([{ t: 0.5, scale: 3 }], 0.25)).toBeCloseTo(2);
  });
});

function sample(w = 48, h = 32): Plane {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < w * h; j++) data.set([((j % w) * 7) % 255, (j * 19) % 252, (j * 51) % 253, 255], j * 4);
  return { width: w, height: h, data };
}
const op = (tool: Operation['tool'], extras: Partial<Operation> = {}): Operation => ({
  tool,
  ink: '#63debc',
  opacity: 1,
  points: [
    [12, 10],
    [20, 18],
  ],
  size: 10,
  alt: false,
  opt: defaults,
  ...extras,
});
function rectData() {
  const img = sample();
  for (let i = 0; i < img.data.length; i += 4) {
    const x = (i / 4) % 48,
      y = Math.floor(i / 4 / 48);
    img.data.set(x >= 10 && x < 20 && y >= 10 && y < 20 ? [220, 10, 20, 255] : [28, 40, 80, 255], i);
  }
  return img;
}
const regionOf = (img: Plane) => region(img, [[13, 13]], 15);
describe('Pixel selections, paint, local reconstruction & portable data', () => {
  it('preserves lossless alpha, origin, bounds and rejects truncated data', () => {
    const img = rectData(),
      mask = regionOf(img);
    applyEffect(img, op('clear', { mask: mask.map((v) => 255 - v) }));
    const tile = tileOf(img.data, 48, 32, -24, -16)!;
    expect(tile).toMatchObject({ x: -14, y: -6, w: 10, h: 10 });
    expect([...decode(tile).subarray(0, 4)]).toEqual([220, 10, 20, 255]);
    const l = makeLayer('drawing', 'p', '', makeScene());
    l.pixelPlane = true;
    expect(validDrawing({ pixels: tile, strokes: [] }, l)).toBeTruthy();
    expect(validDrawing({ pixels: { ...tile, w: 5000000 }, strokes: [] }, l)).toBeFalsy();
    expect(validDrawing({ pixels: { ...tile, data: '?' }, strokes: [] }, l)).toBeFalsy();
    expect(validObject({ plane: { box: [0, 0, 30, 90], corners: [] } } as unknown as Layer)).toBe(false);
    expect(validStyle({ kind: 'pen', paths: [], widths: [{ t: 2, scale: 0 }] })).toBeFalsy();
  });
  it('extracts the subject, follows contrast boundaries, and grows separate/connected colors', () => {
    const img = rectData(),
      m = regionOf(img),
      bounds = { x: 10, y: 10, w: 10, h: 10 };
    expect(maskBox(m, 48)).toEqual(bounds);
    expect(subject(img, [4, 5], [34, 27], 22)).toEqual(m);
    expect(region(img, [[15, 15]], 20, true, true)).toEqual(m);
    const a = magnetic(
      img,
      [
        [7, 12],
        [7, 17],
      ],
      5
    );
    expect(a.every((p) => p[0] === 9 || p[0] === 10)).toBe(true);
    img.data.set([220, 10, 20, 255], 0);
    expect(regionOf(img)[0]).toBe(0);
    expect(region(img, [[13, 13]], 10, false)[0]).toBe(255);
    const diff = combineMasks(m, region(img, [[13, 13]], 10, false), 'remove');
    expect(diff.some(Boolean)).toBe(false);
  });
  it('fills a hole from its boundary, moves the cutout and shifts its mask', () => {
    const a = rectData(),
      m = regionOf(a);
    healHole(a, m);
    expect([...a.data.slice((14 + 14 * 48) * 4, (14 + 14 * 48) * 4 + 4)]).toEqual([28, 40, 80, 255]);
    const img = rectData(),
      moved = applyEffect(
        img,
        op('aware', {
          points: [
            [14, 16],
            [32, 16],
          ],
          mask: m,
        })
      );
    expect(maskBox(moved!, 48)).toEqual({ x: 28, y: 10, w: 10, h: 10 });
    expect(regionOf(img)[14 * 48 + 14]).toBe(255);
    expect(img.data[(14 * 48 + 14) * 4]).toBe(28);
    expect(img.data[(14 * 48 + 32) * 4]).toBe(220);
  });
  it('single-pixel erasure and adjustments cannot cross the alpha mask', () => {
    const img = rectData(),
      d = img.data.slice(),
      m = new Uint8Array(48 * 32);
    m.fill(255, 48 * 12, 48 * 13);
    applyEffect(img, op('eraser', { mask: m }));
    expect(img.data).not.toEqual(d);
    for (let i = 0; i < d.length; i++) if (!m[i >> 2]) expect(img.data[i]).toBe(d[i]);
  });
  it.each([
    'pxBrush',
    'pxPencil',
    'replaceColor',
    'mixer',
    'clone',
    'pattern',
    'spot',
    'healing',
    'patch',
    'redEye',
    'history',
    'artHistory',
    'eraser',
    'bgErase',
    'magicErase',
    'gradient',
    'bucket',
    'blurBrush',
    'sharpen',
    'smudge',
    'dodge',
    'burn',
    'sponge',
    'crop',
    'cropPlane',
  ] as ArtTool[])('%s changes actual pixels on nonuniform content', (t) => {
    const img = sample(),
      before = img.data.slice(),
      old = sample();
    old.data.fill(25);
    let points: Point[] = [
      [20, 13],
      [11, 15],
      [19, 18],
    ];
    if (t === 'cropPlane')
      points = [
        [3, 2],
        [31, 7],
        [42, 28],
        [8, 23],
      ];
    const o = op(t, { points, source: [5, 10], old });
    applyEffect(img, o);
    expect(img.data).not.toEqual(before);
    expect(img.data).toHaveLength(48 * 32 * 4);
  });
  it('synchronizes five gradient shapes and crops with a quadrilateral, not a bounding rectangle', () => {
    const fields = new Set<string>();
    for (const gradient of gradients) {
      const img = sample();
      applyEffect(img, op('gradient', { opt: { ...defaults, gradient } }));
      fields.add([...img.data].join(','));
    }
    expect(fields.size).toBe(5);
    const a = sample(),
      b = sample();
    applyEffect(
      a,
      op('crop', {
        points: [
          [4, 4],
          [36, 27],
        ],
      })
    );
    applyEffect(
      b,
      op('cropPlane', {
        points: [
          [4, 4],
          [32, 6],
          [36, 24],
          [5, 27],
        ],
      })
    );
    expect(a.data).not.toEqual(b.data);
    expect(b.data[3]).toBe(0);
  });
});
