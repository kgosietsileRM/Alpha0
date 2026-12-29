/**
 * Enhanced color picker evidence: HSV<->HSL conversions behind the numeric
 * channel fields round-trip, recents dedupe/cap/validate, alpha round-trips
 * through #rrggbbaa without disturbing RGB parsing, and user swatches
 * append deduped. 6-digit emission stays canonical at full opacity.
 */
import { describe, expect, it } from 'vitest';
import { alphaOf, hslToHsv, hsvToHsl, pushRecent, pushUserSwatch, swatchGroups, withAlpha } from '@/components/FormControls';
import { channels } from '@/art/color';
import { isHexColor, PREDEFINED_PRESETS } from '@/fx/stylePresets';

const near = (a: number, b: number) => Math.abs(a - b) < 0.6;

describe('hsv/hsl conversion', () => {
  it('maps primaries and extremes', () => {
    expect(hsvToHsl({ h: 0, s: 1, v: 1 })).toEqual({ h: 0, s: 100, l: 50 });
    expect(hsvToHsl({ h: 240, s: 1, v: 1 })).toEqual({ h: 240, s: 100, l: 50 });
    expect(hsvToHsl({ h: 0, s: 0, v: 1 })).toEqual({ h: 0, s: 0, l: 100 });
    expect(hsvToHsl({ h: 0, s: 1, v: 0 })).toEqual({ h: 0, s: 0, l: 0 });
    expect(hslToHsv(120, 100, 50)).toEqual({ h: 120, s: 1, v: 1 });
  });

  it('round-trips across the wheel', () => {
    const samples = [
      { h: 20, s: 0.7, v: 0.9 },
      { h: 200, s: 0.35, v: 0.55 },
      { h: 320, s: 0.9, v: 0.4 },
      { h: 95, s: 0.12, v: 0.98 },
      { h: 0, s: 0, v: 0.5 },
    ];
    for (const hsv of samples) {
      const hsl = hsvToHsl(hsv);
      const back = hslToHsv(hsl.h, hsl.s, hsl.l);
      expect(near(back.h, hsv.h), JSON.stringify(hsv)).toBe(true);
      expect(near(back.s * 100, hsv.s * 100), JSON.stringify(hsv)).toBe(true);
      expect(near(back.v * 100, hsv.v * 100), JSON.stringify(hsv)).toBe(true);
    }
  });

  it('wraps hue and clamps percentages', () => {
    expect(hslToHsv(370, 100, 50).h).toBe(10);
    expect(hslToHsv(-20, 100, 50).h).toBe(340);
    expect(hslToHsv(0, 250, -10).v).toBe(0);
  });
});

describe('pushRecent', () => {
  it('prepends, dedupes case-insensitively and validates', () => {
    expect(pushRecent(['#112233'], '#AABBCC')).toEqual(['#aabbcc', '#112233']);
    expect(pushRecent(['#aabbcc', '#112233'], '#AABBCC')).toEqual(['#aabbcc', '#112233']);
    expect(pushRecent(['#112233'], 'not-a-color')).toEqual(['#112233']);
    expect(pushRecent(['#112233'], '#abc')).toEqual(['#112233']);
  });

  it('caps at 14 entries', () => {
    let list: string[] = [];
    for (let i = 0; i < 20; i++) list = pushRecent(list, '#' + i.toString(16).padStart(6, '0'));
    expect(list).toHaveLength(14);
    expect(list[0]).toBe('#000013');
    expect(list.at(-1)).toBe('#000006');
  });
});

describe('alpha (#rrggbbaa)', () => {
  it('parses opacity from the trailing byte, defaulting opaque', () => {
    expect(alphaOf('#ff8000')).toBe(1);
    expect(alphaOf('#ff8000ff')).toBe(1);
    expect(alphaOf('#ff800080')).toBeCloseTo(128 / 255, 5);
    expect(alphaOf('#ff800000')).toBe(0);
    expect(alphaOf('junk')).toBe(1);
  });

  it('withAlpha only appends a byte below full opacity', () => {
    expect(withAlpha('#FF8000', 1)).toBe('#ff8000');
    expect(withAlpha('#ff8000', 0.9999)).toBe('#ff8000');
    expect(withAlpha('#ff8000', 0)).toBe('#ff800000');
    expect(withAlpha('#ff8000', 0.5)).toBe('#ff800080');
    expect(alphaOf(withAlpha('#123456', 0.25))).toBeCloseTo(0.25, 1);
  });

  it('core parsing accepts 8-digit without corrupting RGB', () => {
    expect(isHexColor('#ff800040')).toBe(true);
    expect(isHexColor('#ff8000')).toBe(true);
    expect(isHexColor('#ff800')).toBe(false);
    expect(channels('#ff800040')).toEqual([255, 128, 0]);
    expect(channels('#ff8000')).toEqual([255, 128, 0]);
  });
});

describe('pushUserSwatch', () => {
  it('appends in palette order, dedupes and validates', () => {
    expect(pushUserSwatch([], '#AABBCC')).toEqual(['#aabbcc']);
    expect(pushUserSwatch(['#aabbcc'], '#112233')).toEqual(['#aabbcc', '#112233']);
    expect(pushUserSwatch(['#aabbcc'], '#AABBCC')).toEqual(['#aabbcc']);
    expect(pushUserSwatch(['#aabbcc'], 'nope')).toEqual(['#aabbcc']);
    expect(pushUserSwatch([], '#11223344')).toEqual(['#11223344']);
  });

  it('caps at 48 keeping the newest', () => {
    let list: string[] = [];
    for (let i = 0; i < 55; i++) list = pushUserSwatch(list, '#' + i.toString(16).padStart(6, '0'));
    expect(list).toHaveLength(48);
    expect(list[0]).toBe('#000007');
    expect(list.at(-1)).toBe('#000036');
  });
});

describe('swatchGroups', () => {
  it('omits Recent until there are recents, then puts it first', () => {
    expect(swatchGroups([], []).map((g) => g.id)).toEqual([
      'mine',
      ...PREDEFINED_PRESETS.map((p) => p.id),
    ]);
    const withRecents = swatchGroups(['#ff0000'], ['#00ff00']);
    expect(withRecents[0]).toEqual({ id: 'recent', title: 'Recent', colors: ['#ff0000'] });
    expect(withRecents[1]).toEqual({ id: 'mine', title: 'My colors', colors: ['#00ff00'] });
  });

  it('carries every preset palette after My colors', () => {
    const presets = swatchGroups([], []).slice(1);
    expect(presets.map((g) => g.title)).toEqual(PREDEFINED_PRESETS.map((p) => p.name));
    expect(presets.map((g) => g.colors)).toEqual(PREDEFINED_PRESETS.map((p) => p.colors));
  });
});
