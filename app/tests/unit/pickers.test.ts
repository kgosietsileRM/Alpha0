import { describe, expect, it } from 'vitest';
import { brushOptions, fontOptions } from '@/components/Pickers';
import { brushTips } from '@/ink/tools';
import { tips as nibTips } from '@/art/types';
import { nibOptions } from '@/components/Pickers';

describe('Dedicated pickers', () => {
  it('brush options cover the full profile catalog with previews and hints', () => {
    const options = brushOptions();
    expect(options.map((o) => o.value)).toEqual([...brushTips]);
    expect(options.every((o) => o.label === o.value && o.hint && o.icon)).toBe(true);
  });
  it('nib options cover every pixel tip shape', () => {
    expect(nibOptions().map((o) => o.value)).toEqual([...nibTips]);
  });
  it('font options render each face in itself and keep an unknown current value', () => {
    const options = fontOptions(['Georgia', 'Unknown Font'], 'Missing Font');
    expect(options.map((o) => o.value)).toEqual(['Georgia', 'Unknown Font', 'Missing Font']);
    expect(options[0].style?.fontFamily).toContain('Georgia');
    expect(options[0].hint).toBe('Serif');
    expect(options[2].style?.fontFamily).toBe('"Missing Font", sans-serif');
  });
});
