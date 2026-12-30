import { describe, expect, it } from 'vitest';
import { fontStack, textFonts } from '@/model/fonts';
import { optionLabels } from '@/nodes/channels';

describe('Text fonts', () => {
  it('keeps the historical five first and appends the new families', () => {
    expect(textFonts.slice(0, 5)).toEqual(['Inter', 'Mono', 'serif', 'cursive', 'monospace']);
    expect(textFonts).toContain('Georgia');
    expect(textFonts).toContain('Palatino Linotype');
    expect(textFonts).toContain('Times New Roman');
    expect(textFonts).toContain('Trebuchet MS');
    expect(textFonts).toContain('Courier New');
    expect(textFonts).toContain('Impact');
    expect(optionLabels('nodeFont')).toEqual([...textFonts]);
  });
  it('resolves legacy and named values to usable stacks', () => {
    expect(fontStack()).toContain('Inter');
    expect(fontStack('Serif')).toBe('serif');
    expect(fontStack('Mono')).toBe('Mono, monospace');
    expect(fontStack('Georgia')).toContain('Georgia');
    expect(fontStack('Times New Roman')).toContain('"Times New Roman"');
    expect(fontStack('Brush Script MT')).toContain('cursive');
    expect(fontStack('Unknown Font')).toBe('"Unknown Font", sans-serif');
  });
});
