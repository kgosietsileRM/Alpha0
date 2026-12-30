import { describe, expect, it } from 'vitest';
import { fontKind, fontStack, textFonts } from '@/model/fonts';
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
    expect(textFonts).toContain('Segoe UI');
    expect(textFonts).toContain('Helvetica Neue');
    expect(textFonts).toContain('Futura');
    expect(textFonts).toContain('Consolas');
    expect(textFonts).toContain('Segoe Print');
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
    expect(fontKind('Georgia')).toBe('Serif');
    expect(fontKind('Consolas')).toBe('Mono');
    expect(fontKind('Segoe Print')).toBe('Hand');
    expect(fontKind('Arial')).toBe('Sans');
  });
});
