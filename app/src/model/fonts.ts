import { useEffect, useState } from 'react';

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
 * spellings ('Serif' from drawing nodes), of fonts present on the
 * machine but absent from the built-in catalog (`systemKinds` knows
 * their generic family from the Font Access scan), and of arbitrary
 * unknown saved names. */
export function fontStack(font?: string | null): string {
  const name = font?.trim();
  if (!name) return stacks.Inter;
  const lower = name.toLowerCase();
  const key = lower === 'serif' ? 'serif' : lower === 'mono' ? 'Mono' : stacks[name] ? name : null;
  if (key) return stacks[key];
  const kind = systemKinds.get(name) ?? systemKinds.get(lower);
  const generic = kind === 'serif' || kind === 'serifs' ? 'serif' : kind === 'monospace' || kind === 'mies' ? 'monospace' : kind === 'cursive' || kind === 'scripts' ? 'cursive' : 'sans-serif';
  return `"${name.replace(/["\\]/g, '')}", ${generic}`;
}



/** Coarse family kind, used as a hint in the font picker. */
export function fontKind(font?: string | null): string {
  const generic = fontStack(font).split(',').pop()?.trim();
  if (generic === 'monospace') return 'Mono';
  if (generic === 'cursive') return 'Hand';
  if (generic === 'serif') return 'Serif';
  return 'Sans';
}

/*
 * System font discovery. `document.fonts` knows every @font-face and
 * loaded web font passively; installed system faces need the Local
 * Font Access API (`queryLocalFonts`), which may prompt for permission
 * — so that scan only runs when a font picker opens
 * (`refreshSystemFonts`), never on load. Discovered families merge
 * after the built-in catalog (preserving the historical indices node
 * channels rely on), and each family's generic kind is remembered so
 * `fontStack` falls back correctly.
 */
type LocalFont = {
  family: string;
  genericFamily?: string;
};
type FontAccessWindow = Window & {
  queryLocalFonts?: () => Promise<LocalFont[]>;
};
const systemKinds = new Map<string, string>();
let loadedNames: string[] = [];
let localNames: string[] = [];
let loadedScan: Promise<void> | null = null;
let localScan: Promise<void> | null = null;
const systemSubscribers = new Set<(fonts: string[]) => void>();
const systemKnown = new Set(textFonts.map((f) => f.toLowerCase()));
const byName = (a: string, b: string) => a.toLowerCase().localeCompare(b.toLowerCase());

function mergedSystemFonts(): string[] {
  return [
    ...textFonts,
    ...[...new Set([...loadedNames, ...localNames])].filter(
      (f) => !systemKnown.has(f.toLowerCase()),
    ),
  ];
}

function publishSystemFonts() {
  const merged = mergedSystemFonts();
  for (const cb of [...systemSubscribers]) cb(merged);
}

function scanLoadedFonts() {
  if (loadedScan) return loadedScan;
  loadedScan = (async () => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts) return;
    await fonts.ready?.catch(() => undefined);
    const names = new Set<string>();
    try {
      for (const face of fonts as unknown as Iterable<{ family?: string }>) {
        const family = face?.family?.replace(/["']/g, '').trim();
        if (family) names.add(family);
      }
    } catch {
      /* iteration varies between engines; the local scan still runs */
    }
    loadedNames = [...names].sort(byName);
    publishSystemFonts();
    fonts.addEventListener?.('loadingdone', () => {
      loadedScan = null;
      scanLoadedFonts();
    });
  })();
  return loadedScan;
}

function scanLocalFonts() {
  if (localScan) return localScan;
  localScan = (async () => {
    await scanLoadedFonts();
    const w = typeof window !== 'undefined' ? (window as FontAccessWindow) : undefined;
    if (!w?.queryLocalFonts) return;
    try {
      const faces = await w.queryLocalFonts();
      const names = new Set<string>();
      for (const face of faces) {
        const family = face?.family?.trim();
        if (!family) continue;
        if (face.genericFamily && !systemKinds.has(family))
          systemKinds.set(family, face.genericFamily);
        names.add(family);
      }
      localNames = [...names].sort(byName);
      publishSystemFonts();
    } catch {
      /* permission denied or unsupported — catalog still applies */
    }
  })();
  return localScan;
}

/** Built-in catalog plus any discovered system families (catalogue
 * first, so historical indices never move). Starts the passive scan. */
export function availableFonts(): string[] {
  void scanLoadedFonts();
  return mergedSystemFonts();
}

/** Subscribe to catalog changes (discovery finishing). */
export function onFontsChanged(cb: (fonts: string[]) => void): () => void {
  systemSubscribers.add(cb);
  return () => {
    systemSubscribers.delete(cb);
  };
}

/** Run the (possibly permission-prompting) local font scan; resolves
 * to the merged catalog. Called when a font picker opens. */
export function refreshSystemFonts(): Promise<string[]> {
  return scanLocalFonts().then(() => mergedSystemFonts());
}

export function useSystemFonts(): string[] {
  const [fonts, setFonts] = useState<string[]>(() => availableFonts());
  useEffect(() => {
    const off = onFontsChanged(setFonts);
    void scanLoadedFonts();
    return off;
  }, []);
  return fonts;
}
