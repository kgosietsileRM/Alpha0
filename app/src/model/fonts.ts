/**
 * Text-layer fonts. The first five values are the historical choices and
 * their order is load-bearing: node channels store the font as an index
 * into this list, so new fonts are only ever appended.
 */
export const textFonts = [
  'Inter',
  'Mono',
  'serif',
  'cursive',
  'monospace',
  'Georgia',
  'Palatino Linotype',
  'Times New Roman',
  'Trebuchet MS',
  'Verdana',
  'Arial',
  'Courier New',
  'Arial Black',
  'Impact',
  'Comic Sans MS',
  'Brush Script MT',
  'Segoe UI',
  'Tahoma',
  'Calibri',
  'Helvetica Neue',
  'Garamond',
  'Futura',
  'Century Gothic',
  'Consolas',
  'Menlo',
  'Segoe Print',
] as const;
export type TextFont = (typeof textFonts)[number];

const stacks: Record<string, string> = {
  Inter: 'Inter, sans-serif',
  Mono: 'Mono, monospace',
  serif: 'serif',
  cursive: 'cursive',
  monospace: 'monospace',
  Georgia: 'Georgia, "Times New Roman", serif',
  'Palatino Linotype': '"Palatino Linotype", Palatino, Georgia, serif',
  'Times New Roman': '"Times New Roman", Times, serif',
  'Trebuchet MS': '"Trebuchet MS", Verdana, sans-serif',
  Verdana: 'Verdana, Geneva, sans-serif',
  Arial: 'Arial, Helvetica, sans-serif',
  'Courier New': '"Courier New", Courier, monospace',
  'Arial Black': '"Arial Black", Arial, sans-serif',
  Impact: 'Impact, "Arial Black", sans-serif',
  'Comic Sans MS': '"Comic Sans MS", "Comic Neue", cursive',
  'Brush Script MT': '"Brush Script MT", cursive',
  'Segoe UI': '"Segoe UI", Arial, sans-serif',
  Tahoma: 'Tahoma, Geneva, sans-serif',
  Calibri: 'Calibri, Carlito, sans-serif',
  'Helvetica Neue': '"Helvetica Neue", Helvetica, Arial, sans-serif',
  Garamond: 'Garamond, "Times New Roman", serif',
  Futura: 'Futura, "Century Gothic", sans-serif',
  'Century Gothic': '"Century Gothic", Futura, sans-serif',
  Consolas: 'Consolas, "Lucida Console", monospace',
  Menlo: 'Menlo, Monaco, monospace',
  'Segoe Print': '"Segoe Print", "Bradley Hand", cursive',
};

/** Full CSS font stack for a stored font value, tolerant of legacy
 * spellings ('Serif' from drawing nodes) and unknown saved names. */
export function fontStack(font?: string | null): string {
  const name = font?.trim();
  if (!name) return stacks.Inter;
  const lower = name.toLowerCase();
  const key = lower === 'serif' ? 'serif' : lower === 'mono' ? 'Mono' : stacks[name] ? name : null;
  if (key) return stacks[key];
  return `"${name.replace(/["\\]/g, '')}", sans-serif`;
}

/** Coarse family kind, used as a hint in the font picker. */
export function fontKind(font?: string | null): string {
  const generic = fontStack(font).split(',').pop()?.trim();
  if (generic === 'monospace') return 'Mono';
  if (generic === 'cursive') return 'Hand';
  if (generic === 'serif') return 'Serif';
  return 'Sans';
}
