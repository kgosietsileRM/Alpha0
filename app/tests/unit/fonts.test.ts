import { describe, expect, it } from 'vitest';
import { availableFonts, fontKind, fontStack, refreshSystemFonts, textFonts } from '@/model/fonts';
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
    // The node channel keeps the catalog as its prefix; discovered
    // system families (if the test environment exposes any) append.
    expect(optionLabels('nodeFont')?.slice(0, textFonts.length)).toEqual([...textFonts]);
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
  it('merges discovered system fonts after the catalog without duplicates', async () => {
    const merged = availableFonts();
    expect(merged.slice(0, textFonts.length)).toEqual([...textFonts]);
    const lowered = merged.map((f) => f.toLowerCase());
    expect(new Set(lowered).size).toBe(lowered.length);
    const refreshed = await refreshSystemFonts();
    expect(refreshed.slice(0, textFonts.length)).toEqual([...textFonts]);
    expect(fontStack('A Made-Up Family')).toBe('"A Made-Up Family", sans-serif');
  });
});
