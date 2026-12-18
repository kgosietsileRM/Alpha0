import { describe, it, expect } from 'vitest';
import { catalog, pixelOnly, isArt } from '@/art/catalog';
import { fieldSpec, oldTools, quickFields, setQuick } from '@/draw/quick';
import { constrainedBox } from '@/draw/contact';
import { gripScale, grips, oppositeGrip } from '@/draw/box';
import { magnet } from '@/draw/magnet';
import { inputDefaults, Trail, widthFor } from '@/draw/trail';
import { tools } from '@/ink/tools';
import { formAt } from '@/ink/figures';
import { defaults } from '@/state/view';
import type { Point, Tool } from '@/model/types';

const samples = (x: number, p: number, y = 0) =>
  ({
    timeStamp: 10 + x,
    pressure: p,
    clientX: x,
    clientY: y,
    pointerType: 'pen',
    type: 'pointermove',
  }) as PointerEvent;
const at = (e: PointerEvent): Point => [e.clientX, e.clientY];

describe('canvas properties', () => {
  it('resolves live fields and usable ranges for all 130 tools and legacy canvas commands', () => {
    const ids = Object.keys({ ...catalog, ...tools }) as Tool[];
    expect(ids).toHaveLength(130);
    for (const tool of [...ids, ...(Object.keys(oldTools) as Tool[])]) {
      const ui = {
        ...defaults,
        tool,
        artMode: isArt(tool) && pixelOnly.includes(tool) ? ('pixel' as const) : ('vector' as const),
      };
      const fields = quickFields(ui);
      expect(
        fields.map((f) => f.key),
        tool
      ).toContain('feedback');
      expect(new Set(fields.map((f) => f.key)).size).toBe(fields.length);
      for (const { key, value } of fields) {
        expect(value, tool + ':' + key).toBeDefined();
        const { short, label, min, max, choices } = fieldSpec(key, tool);
        expect(short && label, tool + ':' + key).toBeTruthy();
        if (typeof value === 'number') {
          expect(value).toBeGreaterThanOrEqual(min);
          expect(value).toBeLessThanOrEqual(max);
        }
        if (typeof value === 'string' && !['ink', 'symbol', 'secondary', 'edge'].includes(key))
          expect(choices, tool + ':' + key).toContain(value);
        const copy = setQuick(ui, key, value!);
        expect(copy).not.toHaveProperty('sel');
        expect(copy).not.toHaveProperty('scene');
      }
    }
  });
  it('leads with controls that change the chosen operation and hides inapplicable settings', () => {
    const list = (tool: Tool, art = defaults.art) =>
      quickFields({ ...defaults, art, artMode: 'pixel', tool }).map((f) => f.key);
    expect(list('select')).toContain('snapNearby');
    expect(list('pathText')).toContain('pickRange');
    expect(list('touchText')).not.toContain('fontSize');
    expect(list('star').slice(0, 3)).toEqual(['ink', 'tips', 'inner']);
    expect(list('warp').slice(0, 2)).toEqual(['radius', 'flow']);
    expect(list('pxBrush').slice(0, 4)).toEqual(['ink', 'pen', 'brushOpacity', 'hard']);
    expect(list('pxPencil')).not.toContain('steady');
    expect(list('pxBrush', { ...defaults.art, nib: 'Chisel' })).toContain('tilt');
    expect(list('pxBrush', { ...defaults.art, response: 'Fixed' })).not.toContain('pressureCurve');
    expect(list('bucket')).not.toContain('pattern');
    expect(list('bucket', { ...defaults.art, fill: 'Pattern' })).toContain('pattern');
    expect(list('rectSelect')).toContain('maskMode');
    expect(list('rectangle')).toContain('aspect');
    expect(list('dodge')).toContain('tone');
    expect(list('gradient')).toContain('gradient');
    expect(list('pie')).toContain('labels');
    const a = { ...defaults, ...setQuick(defaults, 'solid', false) };
    expect(quickFields({ ...a, tool: 'ellipse' }).find((f) => f.key === 'outline')?.value).toBe(true);
    expect(setQuick(a, 'outline', false).options2?.solid).toBe(true);
  });
});

describe('precision drawing', () => {
  it('chooses the nearest real anchor, excludes the active knot and avoids phantom intersections', () => {
    const targets = [
      { point: [100, 200] as Point, kind: 'Anchor' as const },
      { point: [80, 60] as Point, kind: 'Bounds' as const },
    ];
    expect(magnet([103, 197], targets, 7, 480, 320)?.kind).toBe('Anchor');
    expect(magnet([103, 197], targets, 7, 480, 320, [100, 200])).toBeUndefined();
    expect(magnet([103, 197], targets, 7, 480, 320, undefined, 1)).toBeUndefined();
    expect(magnet([103, 200], targets, 7, 480, 320, undefined, 1)?.kind).toBe('Anchor');
    expect(magnet([100, 60], targets, 7, 480, 320)).toBeUndefined();
    expect(magnet([239, 163], targets, 7, 480, 320)).toMatchObject({
      point: [240, 160],
      vertical: true,
      horizontal: true,
    });
    expect(magnet([479, 186], targets, 7, 480, 320)?.point).toEqual([480, 186]);
    expect(magnet([103, 197], targets, 7 / 2, 480, 320)).toBeUndefined();
  });
  it('keeps centered, reversed and Shift-constrained box shapes geometrically consistent', () => {
    const a: Point = [150, 140];
    const [, end] = constrainedBox(a, [10, 85], '16 : 9');
    const f = formAt('rounded', a, end, defaults.options2, false, true);
    expect(f.at).toEqual(a);
    expect(f.form.width).toBe(280);
    expect(f.form.height).toBe(157.5);
    const r = formAt('grid', a, end, defaults.options2, true);
    expect(r.form.width).toBe(r.form.height);
  });
  it('has adjustable pressure, accepts pressure-only events and restores the original samples when the ruler is released', () => {
    const e = samples(1, 0.45),
      k = widthFor(e, inputDefaults);
    expect(widthFor(e, { ...inputDefaults, pressureCurve: 'Soft' })).toBeGreaterThan(k);
    expect(widthFor(e, { ...inputDefaults, pressureCurve: 'Firm' })).toBeLessThan(k);
    const t = new Trail(e, at(e), { ...inputDefaults, steady: 0 });
    t.take(samples(1, 0.83), at);
    expect(t.points).toHaveLength(1);
    expect(t.widths[0]).toBeGreaterThan(k);
    t.take(samples(25, 0.95, 30), at);
    t.take(samples(62, 0.35, 4), at);
    t.take(samples(74, 0, 5), at, true);
    const ruler = t.stroke(true);
    expect(ruler.points).toEqual([
      [1, 0],
      [74, 5],
    ]);
    expect(ruler.widths).toEqual([t.widths[0], t.widths.at(-1)]);
    expect(t.stroke(false).points).toContainEqual([25, 30]);
  });
});

describe('selection box geometry', () => {
  it('keeps a 24-screen-pixel outward rotation stem under flips and zoom', () => {
    for (const k of [-2, 1, 3]) {
      const g = grips(
        [
          [0, 0],
          [100 * k, 0],
          [100 * k, 70],
          [0, 70],
        ],
        3
      );
      expect(g[8]).toEqual([50 * k, -8]);
      for (let j = 0; j < 8; j++) expect(oppositeGrip(oppositeGrip(j))).toBe(j);
    }
  });
  it('scales along the diagonal or one axis and never creates a singular matrix', () => {
    expect(gripScale([100, 50], [20, 10], 2, true)).toEqual([1.2, 1.2]);
    expect(gripScale([100, 0], [-125, 90], 5, false)).toEqual([-0.25, 1]);
    expect(gripScale([0, 100], [12, -100], 6, false)).toEqual([1, 0.002]);
  });
});
