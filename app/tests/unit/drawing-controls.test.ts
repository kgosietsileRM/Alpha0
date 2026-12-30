import { describe, it, expect } from 'vitest';
import { dabs, pencilLine, layColor, rangeWeight, component } from '@/art/pixel/dabs';
import { intent, refineMask } from '@/art/pixel/edges';
import { applyEffect, type Operation } from '@/art/pixel/filters';
import { maskBox, combineMasks } from '@/art/pixel/regions';
import { defaults as art } from '@/art/types';
import { brushOutline } from '@/ink/render';
import { bounds, dist, line } from '@/ink/curves';
import { pressureOutline } from '@/ink/blob';
import { validInk } from '@/ink/validate';
import { variableWidth } from '@/art/paint';
import { Trail, inputDefaults, samples, widthFor, widthProfile, type Sample } from '@/draw/trail';
import { reflections } from '@/draw/symmetry';
import { constrainedBox, gridPoint, targetSize, useContact, releaseKeys, latch } from '@/draw/contact';
import { applyRecipe, recipe, saveRecipe, recipes } from '@/draw/recipes';
import { defaults } from '@/state/view';
import type { Point } from '@/model/types';

const pen = (x: number, y: number, p = 0.5, t = x, pointerType = 'pen') => ({
  clientX: x,
  clientY: y,
  pressure: p,
  pointerType,
  timeStamp: t,
});
const asEvent = (p: Sample) => p as PointerEvent;
const at = (e: PointerEvent): Point => [e.clientX, e.clientY];
const points: Point[] = [
  [10, 18],
  [70, 18],
];
const color = '#4810fe';
function render(overrides: Partial<Operation> = {}, opt: Partial<typeof art> = {}) {
  const img = { width: 80, height: 36, data: new Uint8ClampedArray(4 * 80 * 36) };
  const op: Operation = {
    tool: 'pxBrush',
    points,
    ink: color,
    opacity: 1,
    size: 14,
    alt: false,
    ...overrides,
    opt: { ...art, ...opt },
  };
  applyEffect(img, op);
  return img;
}
const alpha = ({ data }: ReturnType<typeof render>, x: number, y: number) => data[4 * (y * 80 + x) + 3];

describe('Drawing contacts', () => {
  it('uses real pen pressure but not the synthetic half-pressure of other devices', () => {
    const o = { ...inputDefaults, minimum: 20 };
    expect(widthFor(pen(0, 0, 0.5), o)).toBeCloseTo(0.6);
    for (const dev of ['mouse', 'touch', '']) expect(widthFor(pen(0, 0, 0.5, 0, dev), o)).toBe(1);
    expect(widthFor(pen(1, 1, 0.5), { ...o, response: 'Fixed' })).toBe(1);
  });
  it('keeps the full coalesced stream in order, including an omitted dispatch sample, exactly once', () => {
    const pts = [pen(1, 1), pen(2, 3), pen(3, 1)];
    expect(samples({ ...pts[2], getCoalescedEvents: () => pts })).toEqual(pts);
    expect(samples({ ...pen(4, 5), getCoalescedEvents: () => pts })).toHaveLength(4);
    expect(samples(pts[0])).toEqual([pts[0]]);
    const tr = new Trail(pen(0, 0), [0, 0], { ...inputDefaults, steady: 0 });
    tr.take({ ...pts[2], getCoalescedEvents: () => pts } as unknown as PointerEvent, at);
    expect(tr.points).toEqual([
      [0, 0],
      [1, 1],
      [2, 3],
      [3, 1],
    ]);
  });
  it('smooths dense hand jitter, lands on the exact end, and ignores zero pressure on lift', () => {
    const a = new Trail(pen(0, 0, 0.1), [0, 0], { ...inputDefaults, steady: 86 });
    for (let j = 1; j < 90; j++) a.take(asEvent(pen(j, j % 2 ? 1 : -1, 0.2, j * 4)), at);
    const prev = a.widths.at(-1);
    a.take(asEvent(pen(95, 0, 0)), at, true);
    expect(a.points.at(-1)).toEqual([95, 0]);
    expect(a.widths.at(-1)).toBe(prev);
    expect(a.points.filter((p) => Math.abs(p[1]) < 0.51).length).toBeGreaterThan(80);
  });
  it('retains the beginning and the final sample of very long strokes and serializes bounded stops', () => {
    const s = new Trail(pen(0, 0), [0, 0], inputDefaults);
    for (let i = 1; i <= 10500; i++) s.take(asEvent(pen(i, 0, ((i % 10) + 1) * 0.1)), at);
    s.take(asEvent(pen(10501, 0, 0)), at, true);
    expect(s.points.at(-1)).toEqual([10501, 0]);
    expect(s.points[0]).toEqual([0, 0]);
    expect(s.points.length).toBeLessThan(8193);
    expect(s.widths).toHaveLength(s.points.length);
    const widths = s.profile()!;
    expect(widths.length).toBeLessThanOrEqual(80);
    expect(widths[0].t).toBe(0);
    expect(widths.at(-1)!.t).toBe(1);
    expect(
      validInk({
        pts: [],
        w: 40,
        color,
        art: {
          kind: 'paintbrush',
          paths: [{ knots: [{ p: [0, 0] }, { p: [10501, 0] }], closed: false }],
          widths,
        },
      })
    ).toBe(true);
  });
  it('indexes pressure peaks by geometric distance instead of pointer count', () => {
    const a = widthProfile(
      [
        [0, 1],
        [8, 1],
        [10, 1],
      ],
      [0.3, 1, 0.1]
    )!;
    expect(a.map((p) => p.t)).toEqual([0, 0.8, 1]);
    expect(variableWidth(a, 0.9)).toBeCloseTo(0.55);
    expect(
      widthProfile(
        [
          [0, 1],
          [8, 1],
        ],
        [1, 1]
      )
    ).toBeUndefined();
  });
  it('uses full-strength tips on slow tracks and narrows quick mouse gestures on request', () => {
    const ev = (x: number, t: number) => pen(x, 0, 0.5, t, 'mouse');
    const a = new Trail(ev(0, 0), [0, 0], { ...inputDefaults, response: 'Speed' });
    a.take(asEvent(ev(80, 8)), at);
    a.take(asEvent(ev(83, 380)), at);
    expect(a.widths[1]).toBeLessThan(a.widths[2]);
    expect(a.widths[1]).toBeLessThan(0.5);
  });
  it('enlarges touch hit targets, keeps pen placement precise and clears latched modifiers', () => {
    useContact.setState({ device: 'touch', shift: true, alt: true });
    expect(targetSize(11)).toBeGreaterThan(16);
    useContact.setState({ device: 'pen' });
    expect(targetSize(11)).toBeLessThan(11);
    latch('ctrl');
    expect(useContact.getState()).toEqual({ device: 'pen', shift: false, alt: false, ctrl: true });
    latch('alt');
    expect(useContact.getState().ctrl).toBe(false);
    useContact.setState({ device: '' });
    releaseKeys();
    expect(useContact.getState()).toEqual({ device: '', shift: false, alt: false, ctrl: false });
  });
  it('keeps a variable blob solid and round at a pen tap and across changing radii', () => {
    const a = pressureOutline([[0, 0]], 12, [0.5]);
    expect(bounds(a)).toEqual([-6, -6, 12, 12]);
    const b = pressureOutline(
      [
        [0, 0],
        [45, 0],
        [60, -10],
      ],
      10,
      [0.3, 1, 0.5]
    );
    expect(b).toHaveLength(1);
    const [x, , w] = bounds(b);
    expect(x).toBeCloseTo(-3, 0);
    expect(x + w).toBeCloseTo(65, 0);
  });
});
describe('Placement and per-tool settings', () => {
  it('constrains both backwards and center drags and rounds in scene coordinates', () => {
    expect(gridPoint([18.1, -15.5], 10)).toEqual([20, -20]);
    expect(constrainedBox([20, 20], [4, 18], '16 : 9')).toEqual([
      [20, 20],
      [4, 11],
    ]);
    expect(constrainedBox([30, 30], [37, 25], 'Free', true, true)).toEqual([
      [23, 37],
      [37, 23],
    ]);
    expect(constrainedBox([30, 30], [32, 19], 'Free')).toEqual([
      [30, 30],
      [32, 19],
    ]);
  });
  it('creates independent center reflections without connecting stroke ends', () => {
    const tracks = reflections(
      [
        [20, 40],
        [10, 25],
      ],
      'Both',
      100,
      80
    );
    expect(tracks.map((t) => t[1])).toEqual([
      [10, 25],
      [90, 25],
      [10, 55],
      [90, 55],
    ]);
    for (const a of tracks) expect(dist(a[0], a[1])).toEqual(Math.hypot(10, 15));
  });
  it('isolates presets by tool/mode and excludes transient references, drawer, and other tool settings', () => {
    const u = {
      ...defaults,
      tool: 'pxBrush' as const,
      artMode: 'pixel' as const,
      pen: 45,
      ink: '#123abc',
      art: { ...art, source: true, pair: 'abc', hard: 20, minimum: 43, steps: 40 },
    };
    saveRecipe(u);
    const r = recipes(u)[0];
    expect(r).toMatchObject({ pen: 45, ink: '#123abc', art: { hard: 20, minimum: 43 } });
    expect(r.art).not.toHaveProperty('source');
    expect(r.art).not.toHaveProperty('steps');
    expect(r.art).not.toHaveProperty('pair');
    expect(recipes({ ...u, tool: 'pxPencil' })).toEqual([]);
    expect(recipes({ ...u, artMode: 'vector' })).toEqual([]);
    const restored = applyRecipe({ ...u, pen: 400, art: { ...u.art, pair: 'xyz', minimum: 30 } }, r);
    expect(restored.art.pair).toBe('xyz');
    expect(restored.art.minimum).toBe(43);
    expect(restored.pen).toBe(45);
    expect(recipe(u, true).pen).toBe(12);
    for (const pen of [10, 20, 30, 30]) saveRecipe({ ...u, pen });
    expect(recipes(u).map((a) => a.pen)).toEqual([30, 20, 10]);
  });
});
describe('Pixel paint and repairs', () => {
  it('spaces dabs independently of input density, even when one segment is extremely short', () => {
    const q = (pts: Point[]) => {
      const out: Point[] = [];
      dabs(pts, undefined, 4, (p) => out.push(p));
      return out;
    };
    expect(
      q([
        [10, 18],
        [11, 18],
        [53, 18],
        [70, 18],
      ])
    ).toEqual(q(points));
  });
  it('walks a clipped single-pixel diagonal without holes, anti-aliasing or wraparound', () => {
    const pixels: number[] = [];
    pencilLine(
      [
        [-30000, -30000],
        [30000, 30000],
      ],
      12,
      9,
      (x, y) => pixels.push(12 * y + x)
    );
    expect(pixels).toEqual(Array.from({ length: 9 }, (_, i) => 13 * i));
    const img = render({ tool: 'pxPencil', size: 1, opacity: 0.5, points: [...points, points[0]] });
    const alphas = img.data.filter((_, i) => i % 4 === 3 && img.data[i + 0] > 0);
    expect(alphas.length).toBe(61);
    expect(Math.max(...alphas)).toBe(128);
  });
  it('applies continuous pressure, spacing, angled nibs and reflection without doubling alpha', () => {
    const pressure = render({ widths: [0.2, 1] });
    expect(alpha(pressure, 10, 23)).toBe(0);
    expect(alpha(pressure, 70, 23)).toBeGreaterThan(200);
    const spaced = render({}, { dabGap: 200 });
    expect(alpha(spaced, 23, 18)).toBe(0);
    const img = render({ points: [[40, 18]] }, { nib: 'Chisel', tilt: 0 });
    expect(alpha(img, 40, 23)).toBe(0);
    expect(alpha(img, 45, 18)).toBeGreaterThan(200);
    const diamond = render({ points: [[40, 18]] }, { nib: 'Diamond' });
    expect(alpha(diamond, 40, 23)).toBeGreaterThan(200);
    expect(alpha(diamond, 44, 22)).toBe(0);
    const oval = render({ points: [[40, 18]] }, { nib: 'Oval' });
    expect(alpha(oval, 46, 18)).toBeGreaterThan(200);
    expect(alpha(oval, 40, 25)).toBe(0);
    const cross = render({ points: [[40, 18]] }, { nib: 'Cross' });
    expect(alpha(cross, 40, 23)).toBeGreaterThan(200);
    expect(alpha(cross, 44, 22)).toBe(0);
    const triangle = render({ points: [[40, 18]] }, { nib: 'Triangle' });
    expect(alpha(triangle, 40, 14)).toBeGreaterThan(200);
    expect(alpha(triangle, 44, 14)).toBe(0);
    expect(alpha(triangle, 44, 20)).toBeGreaterThan(40);
    const mirrored = render({ opacity: 0.6, copies: [[...points].reverse()] });
    expect(alpha(mirrored, 27, 18)).toBe(153);
  });
  it('composites blend modes against the visible fraction only, respects transparency lock', () => {
    expect(component(80, 70, 'Darken')).toBe(70);
    expect(component(80, 70, 'Lighten')).toBe(80);
    expect(component(0, 120, 'Screen')).toBe(120);
    expect(component(255, 120, 'Multiply')).toBe(120);
    const d = new Uint8ClampedArray([0, 0, 0, 0, 85, 170, 255, 96]);
    layColor(d, 0, 120, 80, 60, 1, { ...art, mixMode: 'Multiply' });
    expect([...d.slice(0, 4)]).toEqual([120, 80, 60, 255]);
    layColor(d, 4, 120, 60, 180, 1, { ...art, lockAlpha: true, mixMode: 'Multiply' });
    expect([...d.slice(4)]).toEqual([40, 40, 180, 96]);
    expect(render({}, { lockAlpha: true }).data.some(Boolean)).toBe(false);
  });
  it('weights retouch effects by tone', () => {
    expect(rangeWeight('Midtones', 127.5)).toEqual(1);
    expect(rangeWeight('Shadows', 255)).toEqual(0);
    expect(rangeWeight('Highlights', 255)).toEqual(1);
    expect(rangeWeight('Midtones', 0)).toEqual(0);
  });
  it('adds, subtracts and intersects masks with keyboard or touch intent', () => {
    expect(intent('Auto', true, true)).toBe('intersect');
    expect(intent('Auto', false, false, true)).toBe('add');
    expect(intent('Replace', false, false, true)).toBe('replace');
    expect(intent('Add', false, true)).toBe('remove');
    expect(
      combineMasks(Uint8Array.of(0, 88, 255), Uint8Array.of(255, 205, 15), intent('Intersect', false, false))
    ).toEqual(Uint8Array.of(0, 88, 15));
  });
  it('refines a real 8-bit mask, preserving fractional values through paint and avoiding input mutations', () => {
    const mask = new Uint8Array(80 * 36);
    for (let y = 8; y < 28; y++) mask.fill(255, 80 * y + 10, 80 * y + 40);
    const a = refineMask(mask, 80, 3, 'expand'),
      b = refineMask(a, 80, 3, 'contract');
    expect(maskBox(a, 80)).toEqual({ x: 7, y: 5, w: 36, h: 26 });
    expect(b).toEqual(mask);
    const soft = refineMask(mask, 80, 2, 'feather'),
      v = render({ mask: soft });
    expect(alpha(v, 9, 18)).toBe(102);
    expect(alpha(v, 11, 18)).toBe(204);
    expect(alpha(v, 70, 18)).toBe(0);
    expect(mask[9 + 18 * 80]).toBe(0);
  });
  it('matches a direct masked neighborhood calculation at corners and on a non-square image', () => {
    const w = 21,
      h = 9,
      m = Uint8Array.from({ length: w * h }, (_, i) => (i * 59 + 13) % 256);
    for (const [mode, reduce] of [
      ['expand', Math.max],
      ['contract', Math.min],
    ] as const) {
      const out = refineMask(m, w, 4, mode);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const values = [];
          for (let j = y - 4; j <= y + 4; j++)
            for (let i = x - 4; i <= x + 4; i++)
              values.push(i < 0 || j < 0 || i >= w || j >= h ? 0 : m[j * w + i]);
          expect(out[y * w + x]).toBe(reduce(...values));
        }
    }
  });
});

describe('Pressure outlines and paint regions', () => {
  it('keeps rounded end caps and accurate endpoint radii for pressure-varying round tips', () => {
    const hull = brushOutline(
      line([
        [0, 0],
        [80, 0],
      ]),
      20,
      'Round',
      [
        { t: 0, scale: 0.25 },
        { t: 1, scale: 1 },
      ]
    )[0];
    const left = Math.min(...hull.map((p) => p[0])),
      right = Math.max(...hull.map((p) => p[0]));
    expect(left).toBeCloseTo(-2.5, 1);
    expect(right).toBeCloseTo(90, 0);
  });
  it('never cuts off the tail of a very long or heavily subdivided brush trail', () => {
    const path = line(Array.from({ length: 850 }, (_, j) => [j * 300, 0]));
    const hull = brushOutline(path, 4, 'Bristle')[2];
    expect(hull.length).toBeLessThanOrEqual(48002);
    expect(hull.reduce((m, p) => Math.max(m, p[0]), 0)).toBe(849 * 300);
  });
  it('limits gradient floods to the starting color region, even if the drag leaves it', () => {
    const image = { width: 80, height: 36, data: new Uint8ClampedArray(80 * 36 * 4) };
    for (let i = 0; i < 36; i++) image.data.set([0, 127, 255, 255], (i * 80 + 40) * 4);
    const o: Operation = {
      tool: 'bucket',
      points: [
        [3, 14],
        [70, 14],
      ],
      ink: '#ff0000',
      opacity: 1,
      size: 12,
      alt: false,
      opt: { ...art, fill: 'Gradient', secondary: '#0000ff', contiguous: true },
    };
    applyEffect(image, o);
    expect(alpha(image, 20, 15)).toBe(255);
    expect(alpha(image, 55, 15)).toBe(0);
    expect([...image.data.slice(40 * 4, 41 * 4)]).toEqual([0, 127, 255, 255]);
    expect(image.data[35 * 4 + 2]).toBeGreaterThan(image.data[12 * 4 + 2]);
  });
});
