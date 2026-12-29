/**
 * Enhanced color picker evidence: HSV<->HSL conversions behind the numeric
 * channel fields round-trip, and the recents history dedupes/caps/validates.
 * (Alpha stays a separate opacity control app-wide: the color model is
 * strict #rrggbb, and 8-digit hex would corrupt channels() parsing.)
 */
import { describe, expect, it } from 'vitest';
import { hslToHsv, hsvToHsl, pushRecent } from '@/components/FormControls';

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
